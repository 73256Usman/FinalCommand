"""Finds the sentence that means what was looked for, when the words themselves stand nowhere.

A small sentence model that ships with FinalCommand compares meanings on the processor, without the internet.
"""
import os
import re
import time

_HOME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "embeddings")
_KEPT = {}
# A sentence has to be this close, and this much closer than the crowd. Without both it is only the least wrong one.
NEAR, AHEAD = 0.3, 0.08


def _model():
    if "model" not in _KEPT:
        import onnxruntime as ort
        from tokenizers import Tokenizer

        how = ort.SessionOptions()
        how.intra_op_num_threads = max(1, min(4, (os.cpu_count() or 2) // 2))
        words = Tokenizer.from_file(os.path.join(_HOME, "tokenizer.json"))
        words.enable_truncation(128)
        words.enable_padding()
        _KEPT["model"] = (ort.InferenceSession(os.path.join(_HOME, "model.onnx"), how, providers=["CPUExecutionProvider"]), words)
    return _KEPT["model"]


def vectors(texts, seconds=30):
    """One row for each text. Texts that were not reached in time get zeros."""
    import numpy as np

    net, words = _model()
    out = np.zeros((len(texts), 384), dtype=np.float32)
    end = time.monotonic() + seconds
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    for at in range(0, len(order), 64):
        if time.monotonic() > end:
            break
        some = order[at : at + 64]
        ids = words.encode_batch([texts[i] for i in some])
        mask = np.array([x.attention_mask for x in ids], dtype=np.int64)
        got = net.run(None, {"input_ids": np.array([x.ids for x in ids], dtype=np.int64), "attention_mask": mask, "token_type_ids": np.zeros_like(mask)})[0]
        mean = (got * mask[:, :, None]).sum(axis=1)
        out[some] = mean / np.maximum(np.linalg.norm(mean, axis=1)[:, None], 1e-8)
    return out


def sentences(parts, most=12000):
    """[(place, sentence)] of a document. Table rows stay whole, lines of one sentence are joined."""
    out = []
    for place, body in parts:
        for block in re.split(r"\n{2,}|\n(?=[^\n]* \| )|(?<=[.!?:])\s+(?=[^\W\d_]?[A-ZÄÖÜ\d\"“])", body.replace("\r\n", "\n")):
            line = " ".join(block.split())
            while line:
                cut = line if len(line) <= 400 else line[:400]
                if len(cut) > 5:
                    out.append((place, cut))
                line = line[len(cut) :]
            if len(out) >= most:
                return out
    return out


def plain(term):
    """"bbq_days" and "(?:quiet|night)\\s*hours" as words."""
    text = re.sub(r"\\[a-zA-Z]|\(\?[:=!<P]\w*>?|\[[^\]]*\]|\{[\d,]*\}", " ", term)
    text = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text)
    return " ".join(re.sub(r"[^\w\s]|_", " ", text).split())


def nearest(terms, rows, most=2, seconds=8):
    """{term: [(score, place, sentence)]} with only those sentences that stand out clearly."""
    asked = {t: plain(t) for t in terms}
    asked = {t: w for t, w in asked.items() if re.search(r"[^\W\d_]{3,}", w)}
    if not asked or not rows:
        return {}
    first = {}
    for i, (_, line) in enumerate(rows):
        first.setdefault(line, i)
    lines = list(first)
    seen, want = vectors(lines, seconds), vectors(list(asked.values()))
    out = {}
    for term, value in zip(asked, want):
        score = seen @ value
        order = score.argsort()[::-1][:12]
        # The crowd begins behind the few places that may all be right.
        crowd = float(score[order[min(3, len(order) - 1)]]) if len(order) > 4 else 0.0
        best = [i for i in order[:most] if score[i] >= NEAR and (len(order) <= 4 or score[i] - crowd >= AHEAD)]
        if best:
            out[term] = [(round(float(score[i]), 2), *rows[first[lines[i]]]) for i in best]
    return out
