"""Reads the text of a photo or scan. A photo is often tilted, noisy, unevenly lit or lies on its side.
A clean picture is read as it is and costs nothing more. Only when that goes badly is it put right first."""
import re
import time

GOOD = 86  # Average certainty of the text recognition from which a result is taken at once.


def _sure(api, im, until=None):
    """The text, how certain it is, and the weight of the words that are likely to be real."""
    api.SetImage(im)
    if until and not api.Recognize(max(1, int((until - time.monotonic()) * 1000))):
        raise TimeoutError
    text = (api.GetUTF8Text() or "").strip()
    sure = api.AllWordConfidences() if text else []
    words = text.split()
    real = sum(len(w) for w, c in zip(words, sure) if c >= 60 and re.search(r"\w", w))
    return text, (sum(sure) / len(sure) if sure else 0), real


def _ink(im, wide):
    """Where the writing is: darker than its surroundings, whatever the light."""
    import numpy as np
    from PIL import ImageFilter

    small = im.convert("L")
    small.thumbnail((wide, wide))
    small = small.filter(ImageFilter.MedianFilter(3))
    a = np.asarray(small, dtype=np.int16)
    b = np.asarray(small.filter(ImageFilter.BoxBlur(max(6, wide // 60))), dtype=np.int16)
    return a, b


def _tilt(im):
    """By how many degrees the lines are off. Straight lines of writing give rows with much ink and rows with none."""
    import numpy as np
    from PIL import Image

    a, b = _ink(im, 900)
    ink = Image.fromarray(((b - a > 14) * 255).astype("uint8"))

    def score(angle):
        rows = np.asarray(ink.rotate(angle, resample=Image.Resampling.NEAREST, expand=False), dtype=np.float32)
        h, w = rows.shape
        sums = rows[h // 12 : h - h // 12, w // 12 : w - w // 12].sum(axis=1)
        return float(((sums[1:] - sums[:-1]) ** 2).sum())

    best = max(range(-15, 16), key=score)
    return max((best + k / 4 for k in range(-3, 4)), key=score)


def _paper(im):
    """Only the sheet, without the table it lies on."""
    import numpy as np

    small = im.convert("L")
    small.thumbnail((400, 400))
    a = np.asarray(small, dtype=np.float32)
    top = np.percentile(a, 90)
    if top < 120:
        return im
    k = im.width / small.width
    cols, rows = (np.flatnonzero(np.median(a, axis=x) > top * 0.62) for x in (0, 1))
    if len(cols) < a.shape[1] * 0.3 or len(rows) < a.shape[0] * 0.3:
        return im
    box = [int(cols[0] * k), int(rows[0] * k), int((cols[-1] + 1) * k), int((rows[-1] + 1) * k)]
    return im.crop(box) if box != [0, 0, im.width, im.height] else im


def _flat(im):
    """Even light, no specks, black on white."""
    import numpy as np
    from PIL import Image, ImageFilter

    g = im.convert("L")
    calm = g.filter(ImageFilter.MedianFilter(5))
    # Specks are taken out one by one, so that thin strokes of clean writing stay as they are.
    a, m = np.asarray(g, dtype=np.float32), np.asarray(calm, dtype=np.float32)
    paper = np.asarray(calm.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.BoxBlur(max(12, max(g.size) // 40))), dtype=np.float32)
    specks = float(((np.abs(a - m) > 40) & (m > paper * 0.85)).mean())
    if specks > 0.002:
        a = np.asarray(g.filter(ImageFilter.MedianFilter(3)), dtype=np.float32)
        a = np.where((np.abs(a - m) > 25) & (m > paper * 0.88), m, a)
    if np.median(a) < 90:  # Light writing on a dark ground.
        out = 255 - a
    else:
        out = np.clip(a / np.maximum(paper, 1) * 255, 0, 255)
    lo, hi = np.percentile(out, 1), np.percentile(out, 70)
    return Image.fromarray(np.clip((out - lo) / max(hi - lo, 1) * 255, 0, 255).astype("uint8"))


def _by_row(api, im, one, until=None):
    """What was read in columns, or the same picture read row by row when that went as well. A price stays beside its thing there."""
    import tesserocr

    old = api.GetPageSegMode()
    try:
        api.SetPageSegMode(tesserocr.PSM.SINGLE_BLOCK)
        two = _sure(api, im, until)
    finally:
        api.SetPageSegMode(old)
    near = 0.96 if _apart(one[0]) else 1.08
    return two if two[2] > one[2] * near and two[1] > one[1] - 12 else one


def _apart(text):
    """Lines with nothing but a number: a table that was read column by column."""
    return sum(1 for x in text.splitlines() if re.fullmatch(r"[\s\d.,:~€$£-]*\d[\s\d.,:~€$£-]*", x)) > 1


def _upright(api, im, until=None):
    """The same picture with straight lines, read in columns or row by row."""
    from PIL import Image, ImageOps

    angle = _tilt(im)
    if abs(angle) >= 0.5:
        # The corners that come in by turning look like the table, so that they are cut away with it.
        im = _paper(im.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(60, 60, 60)))
    else:
        im = _paper(im)
    flat = ImageOps.expand(_flat(im), 20, 255)
    return _by_row(api, flat, _sure(api, flat, until), until)


def read(api, im, until=None, table=False):
    """until: when to stop, by time.monotonic(). TimeoutError: nothing was read by then. table: a clean one is read row by row too."""
    im = im.convert("RGB")
    first = _sure(api, im, until)
    tried, late = [first], False
    try:
        if first[1] >= GOOD and first[2] >= 12:
            return _by_row(api, im, first, until)[0] if table and _apart(first[0]) else first[0]
        tried.append(_upright(api, im, until))
        # On its side or upside down nearly nothing can be read.
        if tried[1][1] < 70 or tried[1][2] < 12:
            for turn in (90, 270, 180):
                tried.append(_upright(api, im.rotate(turn, expand=True), until))
                if tried[-1][1] >= 80 and tried[-1][2] >= 12:
                    break
    except TimeoutError:
        late = True
    except (ImportError, ValueError, MemoryError):
        return first[0]
    best = max(tried, key=lambda t: (t[2] * (t[1] / 100) ** 2, t[1]))
    # Leaves and clouds give letters too, but none that is certain.
    if best[1] >= 58 or best[2] >= 30:
        return best[0]
    if late:
        raise TimeoutError
    return ""
