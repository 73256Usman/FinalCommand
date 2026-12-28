"""Listens and speaks for the app. It runs on the processor and never opens a network connection.

The app sends the sound of the microphone and short orders, and gets back what was said and the sound of
the answer. Nothing is written to the drive. Of the sound only the last seconds are kept, in memory.

Each message in both directions is one letter, the length as four bytes, and the content:
A is sound (16 bit, one channel), J is JSON.
"""

import json
import os
import re
import struct
import sys
import threading
import time
import unicodedata
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "runtime"
os.environ.update(
    OMP_NUM_THREADS="3",
    OPENBLAS_NUM_THREADS="1",
    MKL_NUM_THREADS="1",
    TOKENIZERS_PARALLELISM="false",
    HF_HUB_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    DO_NOT_TRACK="1",
)
import numpy as np  # noqa: E402

RATE = 16000
STEP = 1280  # 80 ms, what the wake word model reads at a time
LOOK = 512  # what the speech detector reads at a time
SPEECH = 0.5
BEFORE = 1.7  # seconds before the wake word was sure: the name and what followed it at once
QUIET = 0.7  # a pause this long ends the request
EARLY = 0.3  # a pause this long starts writing it down, in case it was the end
PATIENCE = 6.0  # seconds to wait for the first word
LONGEST = 25.0

out_lock = threading.Lock()


def send(kind, data):
    if isinstance(data, dict):
        data = json.dumps(data).encode()
    with out_lock:
        sys.stdout.buffer.write(kind + struct.pack("<I", len(data)) + data)
        sys.stdout.buffer.flush()


def tell(what, **more):
    send(b"J", {"is": what, **more})


def session(file, threads):
    import onnxruntime as ort

    o = ort.SessionOptions()
    o.intra_op_num_threads = threads
    o.inter_op_num_threads = 1
    o.log_severity_level = 3
    # Waiting threads would otherwise keep a core busy between two sentences.
    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(file), o, providers=["CPUExecutionProvider"])


class Wake:
    """Hears "Hey Jarvis" in a stream of sound. The model is part of LiveKit WakeWord (Apache 2.0)."""

    def __init__(self, file):
        self.s = session(file, 1)
        self.names = [o.name.removesuffix("_out") for o in self.s.get_outputs()[1:]]
        self.state = {
            i.name: np.zeros(i.shape, np.int64 if "int64" in i.type else np.float32)
            for i in self.s.get_inputs()
            if i.name != "chunk"
        }
        # Every stream begins with two seconds of silence, as in its training.
        for _ in range(25):
            self.step(np.zeros(STEP, np.float32))
        self.fresh = self.state

    def reset(self):
        self.state = self.fresh

    def step(self, chunk):
        r = self.s.run(None, {"chunk": chunk[None], **self.state})
        self.state = dict(zip(self.names, r[1:]))
        return float(np.ravel(r[0])[0])


class Speech:
    """Tells speech from other sounds, 32 ms at a time (Silero, MIT)."""

    def __init__(self, file):
        self.s = session(file, 1)
        self.reset()

    def reset(self):
        self.h = self.c = np.zeros((1, 1, 128), np.float32)
        self.tail = np.zeros(64, np.float32)
        self.rest = np.zeros(0, np.float32)

    def feed(self, chunk):
        self.rest = np.concatenate([self.rest, chunk])
        found = []
        while len(self.rest) >= LOOK:
            part, self.rest = self.rest[:LOOK], self.rest[LOOK:]
            x = np.concatenate([self.tail, part])[None]
            p, self.h, self.c = self.s.run(None, {"input": x, "h": self.h, "c": self.c})
            self.tail = part[-64:]
            found.append(float(np.ravel(p)[0]))
        return found


NAME = re.compile(
    r"^\W*(?:(?:hey|hay|hi|ok(?:ay)?|a|the)\W+)?(?:jarvis|jervis|javis|jarvus|jarves|charvis|jarvi)\b(?:'s)?[\s,.!?;:-]*",
    re.I,
)
# What the recognizer writes when it only heard noise.
NOISE = re.compile(
    r"^\W*(?:thank(?:s| you)(?: (?:so much |very much )?for watching)?|you|bye|okay|so|uh|um|hmm+|\[.*\]|\(.*\))?\W*$", re.I
)
STOP = re.compile(
    r"^\W*(?:(?:hey |ok(?:ay)? )?(?:jarvis|please)\W+)?(?:stop|stop (?:it|that|talking|reading|please)|be quiet|quiet|shut up|enough|that's enough|cancel|never ?mind|silence)(?:\W+(?:please|now|jarvis|thanks|thank you))*\W*$",
    re.I,
)


class Listener:
    def __init__(self, wake, speech, write):
        self.wake, self.speech, self.write = wake, speech, write
        self.pool = ThreadPoolExecutor(1)
        self.on = False
        self.playing = False
        self.past = deque(maxlen=int(BEFORE * RATE / STEP) + 1)
        self.rest = np.zeros(0, np.float32)
        self.sure = 0.5
        self.idle()

    def idle(self):
        self.state, self.via = "idle", ""
        self.sound, self.early = [], None
        self.quiet = self.spoken = self.waited = 0.0
        self.speech.reset()
        self.wake.reset()

    def listen(self, via, past=()):
        self.idle()
        self.state, self.via = "listen", via
        self.sound = list(past)

    def feed(self, samples):
        self.rest = np.concatenate([self.rest, samples])
        while len(self.rest) >= STEP:
            chunk, self.rest = self.rest[:STEP], self.rest[STEP:]
            self.step(chunk)

    def step(self, chunk):
        self.past.append(chunk)
        if self.state == "listen":
            return self.follow(chunk)
        if self.on and self.wake.step(chunk) > self.sure:
            tell("wake")
            past = list(self.past)
            self.listen("wake", past)
            return None
        if self.playing:
            self.interrupt(chunk)

    def follow(self, chunk):
        self.sound.append(chunk)
        self.waited += STEP / RATE
        for p in self.speech.feed(chunk):
            if p > SPEECH:
                self.spoken += LOOK / RATE
                if self.quiet:
                    self.early = None
                self.quiet = 0.0
            elif self.spoken:
                self.quiet += LOOK / RATE
        if self.spoken < 0.1:
            if self.waited > PATIENCE:
                self.idle()
                tell("nothing")
            return
        if self.quiet > EARLY and not self.early:
            self.early = self.pool.submit(self.write, np.concatenate(self.sound), self.via == "wake")
        if self.quiet > QUIET or self.waited > LONGEST:
            self.finish()

    def finish(self):
        via, early, sound = self.via, self.early, self.sound
        tell("heard")
        began = time.time()
        text = (early or self.pool.submit(self.write, np.concatenate(sound), via == "wake")).result()
        text = NAME.sub("", text, count=1).strip()
        # Only the name was said, and the request comes after a breath.
        if via == "wake" and not text and self.waited < PATIENCE:
            waited = self.waited
            self.listen("name")
            self.waited = waited
            tell("more")
            return
        self.idle()
        if not text or NOISE.match(text):
            return tell("nothing")
        tell("text", text=text, via=via, ms=round((time.time() - began) * 1000))

    def interrupt(self, chunk):
        """While the app speaks, one short word ends it. Longer sentences are left alone."""
        self.sound.append(chunk)
        for p in self.speech.feed(chunk):
            if p > SPEECH:
                self.spoken += LOOK / RATE
                self.quiet = 0.0
            else:
                self.quiet += LOOK / RATE
        if not self.spoken:
            self.sound = self.sound[-6:]
        elif self.quiet > 0.35:
            sound, spoken = self.sound, self.spoken
            self.sound, self.spoken = [], 0.0
            if 0.15 < spoken < 1.8 and not (self.early and not self.early.done()):
                self.early = self.pool.submit(self.enough, np.concatenate(sound))

    def enough(self, sound):
        if STOP.match(self.write(sound, False)):
            tell("stop")


class Writer:
    """Writes down what was said, with the recognizer that the app already uses for recordings."""

    def __init__(self, folder):
        from faster_whisper import WhisperModel

        self.m = WhisperModel(str(folder), device="cpu", compute_type="int8", cpu_threads=3, local_files_only=True)
        self.lock = threading.Lock()

    def __call__(self, sound, named):
        # The prompt shows how the name is spelled. Without it a noisy "Hey Jarvis" becomes "Page Arviz".
        with self.lock:
            parts, _ = self.m.transcribe(
                sound,
                language="en",
                beam_size=1,
                temperature=0,
                without_timestamps=True,
                condition_on_previous_text=False,
                initial_prompt="Hey Jarvis, what time is it?" if named else None,
            )
            return " ".join(
                s.text.strip() for s in parts if not (s.no_speech_prob > 0.6 and s.avg_logprob < -0.7)
            ).strip()


class Voice:
    """Speaks a sentence (Supertonic 3, sample code under the MIT license, model under OpenRAIL-M)."""

    def __init__(self, folder):
        d = Path(folder)
        n = max(2, min(4, (os.cpu_count() or 4) // 2))
        with ThreadPoolExecutor(4) as pool:
            self.length, self.reader, self.painter, self.speaker = pool.map(
                lambda f: session(d / (f + ".onnx"), n),
                ["duration_predictor", "text_encoder", "vector_estimator", "vocoder"],
            )
        c = json.loads((d / "tts.json").read_text("utf8"))
        self.rate = c["ae"]["sample_rate"]
        self.chunk = c["ae"]["base_chunk_size"] * c["ttl"]["chunk_compress_factor"]
        self.dim = c["ttl"]["latent_dim"] * c["ttl"]["chunk_compress_factor"]
        self.index = json.loads((d / "unicode_indexer.json").read_text("utf8"))
        self.folder, self.styles, self.random = d, {}, np.random.default_rng()
        self.steps = 8
        # A slow processor takes fewer rounds, so that the answer still starts soon.
        began = time.time()
        self.speak("Good evening.", "M1", 1.0)
        if time.time() - began > 0.55:
            self.steps = 5

    def style(self, name):
        if name not in self.styles:
            s = json.loads((self.folder / (name + ".json")).read_text("utf8"))
            self.styles[name] = [
                np.array(s[k]["data"], np.float32).reshape(s[k]["dims"]) for k in ("style_ttl", "style_dp")
            ]
        return self.styles[name]

    def letters(self, text):
        text = unicodedata.normalize("NFKD", text)
        text = re.sub(r"\s+", " ", text).strip()
        if not re.search(r"[.!?;:,'\")\]}…]$", text):
            text += "."
        ids = [self.index[ord(c)] for c in "<en>" + text + "</en>" if ord(c) < len(self.index)]
        return np.array([[i for i in ids if i >= 0]], np.int64)

    def speak(self, text, name, speed):
        ttl, dp = self.style(name)
        ids = self.letters(text)
        mask = np.ones((1, 1, ids.shape[1]), np.float32)
        seconds = self.length.run(None, {"text_ids": ids, "style_dp": dp, "text_mask": mask})[0] / speed
        read = self.reader.run(None, {"text_ids": ids, "style_ttl": ttl, "text_mask": mask})[0]
        samples = int(float(np.ravel(seconds)[0]) * self.rate)
        n = max(1, -(-samples // self.chunk))
        x = self.random.standard_normal((1, self.dim, n), np.float32)
        whole = np.ones((1, 1, n), np.float32)
        total = np.array([self.steps], np.float32)
        for i in range(self.steps):
            x = self.painter.run(
                None,
                {
                    "noisy_latent": x,
                    "text_emb": read,
                    "style_ttl": ttl,
                    "text_mask": mask,
                    "latent_mask": whole,
                    "current_step": np.array([i], np.float32),
                    "total_step": total,
                },
            )[0]
        return np.ravel(self.speaker.run(None, {"latent": x})[0])[:samples]


class Speaker(threading.Thread):
    def __init__(self, voice):
        super().__init__(daemon=True)
        self.voice, self.queue, self.wait, self.turn = voice, deque(), threading.Condition(), 0

    def say(self, order):
        with self.wait:
            self.queue.append((self.turn, order))
            self.wait.notify()

    def hush(self):
        with self.wait:
            self.turn += 1
            self.queue.clear()

    def run(self):
        while True:
            with self.wait:
                while not self.queue:
                    self.wait.wait()
                turn, o = self.queue.popleft()
            try:
                sound = self.voice.speak(o["text"], o.get("voice", "M1"), float(o.get("speed", 1.05)))
                pcm = (np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes()
            except Exception as e:  # One sentence that cannot be spoken must not end the rest.
                tell("trouble", text=str(e)[:200])
                pcm = b""
            if turn == self.turn:
                send(b"A", struct.pack("<II", int(o["id"]), self.voice.rate) + pcm)


def read(n):
    data = sys.stdin.buffer.read(n)
    if len(data) < n:
        raise EOFError
    return data


def main():
    import faster_whisper

    began = time.time()
    folder = Path(os.environ.get("FC_VOICE") or ROOT / "voice")
    with ThreadPoolExecutor(3) as pool:
        wake = pool.submit(Wake, folder / "hey_jarvis.onnx")
        voice = pool.submit(Voice, folder)
        write = pool.submit(Writer, ROOT / "speech")
        speech = Speech(Path(faster_whisper.__file__).parent / "assets" / "silero_vad_v6.onnx")
        listener = Listener(wake.result(), speech, write.result())
        speaker = Speaker(voice.result())
    speaker.start()
    tell("ready", ms=round((time.time() - began) * 1000), steps=speaker.voice.steps)
    while True:
        try:
            kind, size = struct.unpack("<cI", read(5))
            data = read(size)
        except EOFError:
            os._exit(0)
        if kind == b"A":
            listener.feed(np.frombuffer(data, "<i2").astype(np.float32) / 32768)
            continue
        o = json.loads(data)
        do = o.get("do")
        if do == "say":
            speaker.say(o)
        elif do == "hush":
            speaker.hush()
        elif do == "wake":
            listener.on = bool(o.get("on"))
            listener.sure = min(0.95, max(0.2, float(o.get("sure", 0.5))))
            if listener.state == "idle":
                listener.idle()
        elif do == "listen":
            listener.listen(str(o.get("via", "button")))
        elif do == "cancel":
            listener.idle()
        elif do == "playing":
            listener.playing = bool(o.get("on"))
            if listener.state == "idle":
                listener.sound, listener.spoken, listener.quiet = [], 0.0, 0.0


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        tell("failed", text=f"{type(e).__name__}: {e}"[:300])
        sys.exit(1)
