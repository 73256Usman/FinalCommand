"""The voices of Phonon, in a process of their own. One request per line comes in, one answer per line goes out."""
import base64, json, sys, time
sys.path.insert(0, sys.argv[1])
import numpy as np, ptts
folder = sys.argv[2]
voice = ptts.TTS(folder, lang="en", quant="q8")
for name in sys.argv[3].split(","):
    voice.add_voice(name, f"{folder}/{name}.safetensors")
voice.synth("Hello.", voice=name)
out = sys.stdout
def tell(m): out.write(json.dumps(m) + "\n"); out.flush()
tell({"ready": True})
for line in sys.stdin:
    m = json.loads(line)
    start = time.perf_counter()
    try:
        with voice.stream(m["text"], voice=m["voice"]) as s:
            sound = np.concatenate(list(s))
        tell({"id": m["id"], "rate": voice.sample_rate, "ms": (time.perf_counter() - start) * 1000, "pcm": base64.b64encode((np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes()).decode()})
    except Exception as e:
        tell({"id": m["id"], "error": str(e)})
