"""Whether somebody has finished talking, judged by how it sounds: the fall of the voice, the speed, the last word drawn out.
Smart Turn v3.2 of the Pipecat project (BSD 2-Clause). One request per line comes in, one answer per line goes out."""
import base64, json, sys
import numpy as np, onnxruntime

RATE, LONG, SIZE, HOP, MELS = 16000, 8 * 16000, 400, 160, 80


def mels():
    # The filters of Whisper: even steps up to 1000 Hz, and steps of the same ratio above it.
    ratio, knee, high = 200 / 3, 1000.0, np.log(6.4) / 27
    top = knee / ratio + np.log(RATE / 2 / knee) / high
    m = np.linspace(0, top, MELS + 2)
    f = np.where(m < knee / ratio, m * ratio, knee * np.exp(high * (m - knee / ratio)))
    bins = np.linspace(0, RATE / 2, SIZE // 2 + 1)
    up = (bins[:, None] - f[:-2]) / np.diff(f)[:-1]
    down = (f[2:] - bins[:, None]) / np.diff(f)[1:]
    return (np.maximum(0, np.minimum(up, down)) * 2 / (f[2:] - f[:-2])).T.astype(np.float32)


FILTERS, WINDOW = mels(), (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(SIZE) / SIZE)).astype(np.float32)


def picture(x):
    x = x[-LONG:].astype(np.float32)
    x = np.pad(x, (LONG - len(x), 0))
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    x = np.pad(x, SIZE // 2, mode="reflect")
    parts = np.lib.stride_tricks.sliding_window_view(x, SIZE)[::HOP][:-1]
    power = np.abs(np.fft.rfft(parts * WINDOW, axis=1)) ** 2
    m = np.log10(np.maximum(FILTERS @ power.T, 1e-10))
    return ((np.maximum(m, m.max() - 8) + 4) / 4).astype(np.float32)[None]


def load(file):
    o = onnxruntime.SessionOptions()
    o.inter_op_num_threads, o.intra_op_num_threads = 1, 2
    o.execution_mode = onnxruntime.ExecutionMode.ORT_SEQUENTIAL
    # Between two questions it must not keep the processor busy.
    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
    s = onnxruntime.InferenceSession(file, o, providers=["CPUExecutionProvider"])
    return lambda x: float(s.run(None, {"input_features": picture(x)})[0].reshape(-1)[0])


if __name__ == "__main__":
    ask = load(sys.argv[1])
    ask(np.zeros(RATE))

    def tell(m):
        sys.stdout.write(json.dumps(m) + "\n")
        sys.stdout.flush()

    tell({"ready": True})
    for line in sys.stdin:
        m = json.loads(line)
        try:
            tell({"id": m["id"], "over": ask(np.frombuffer(base64.b64decode(m["sound"]), "<i2") / 32768)})
        except Exception as e:
            tell({"id": m["id"], "error": str(e)})
