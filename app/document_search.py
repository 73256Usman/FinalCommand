"""Looks for a pattern in the text inside PDF, Word, Excel and PowerPoint files.

Arguments: folder or file, regular expression, glob for names ("" for all), cache folder, seconds.
Prints JSON: found = [{file, place, line}], looked, left (not reached in time), unread (no text or locked).
The text of a file is kept in the cache folder until the file changes.
"""
import fnmatch
import hashlib
import html
import json
import os
import re
import sys
import time
import zipfile

KINDS = (".pdf", ".docx", ".xlsx", ".xlsm", ".pptx")
SKIP = {"node_modules", ".git", "appdata", "$recycle.bin", "windows", "program files", "program files (x86)", "programdata", "system volume information"}


def plain(xml):
    return html.unescape(re.sub(r"<[^>]+>", "", xml))


def pdf(path):
    import pypdfium2

    doc = pypdfium2.PdfDocument(path)
    try:
        return [[f"page {i + 1}", doc[i].get_textpage().get_text_range()] for i in range(min(len(doc), 2000))]
    finally:
        doc.close()


def word(path):
    with zipfile.ZipFile(path) as z:
        parts = [n for n in z.namelist() if re.fullmatch(r"word/(?:document|header\d*|footer\d*|footnotes)\.xml", n)]
        rows = []
        for n in parts:
            xml = z.read(n).decode("utf-8", "replace")
            rows += [plain(re.sub(r"<w:(?:tab|br)\b[^>]*>", " ", p)) for p in re.split(r"</w:p>", xml)]
        return [["text", "\n".join(r for r in rows if r.strip())]]


def slides(path):
    with zipfile.ZipFile(path) as z:
        names = sorted((int(m[1]), n) for n in z.namelist() if (m := re.fullmatch(r"ppt/slides/slide(\d+)\.xml", n)))
        return [[f"slide {i}", "\n".join(plain(p) for p in re.split(r"</a:p>", z.read(n).decode("utf-8", "replace")) if plain(p).strip())] for i, n in names]


def sheets(path):
    import openpyxl

    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        out = []
        for s in book.worksheets:
            rows = []
            for n, r in enumerate(s.iter_rows(values_only=True), 1):
                cells = [str(c) for c in r if c is not None]
                if cells:
                    rows.append(f"row {n}: " + " | ".join(cells))
                if n >= 20000:
                    break
            out.append([f"sheet {s.title}", "\n".join(rows)])
        return out
    finally:
        book.close()


def text(path, cache):
    info = os.stat(path)
    key = hashlib.sha256(f"1|{os.path.abspath(path).lower()}|{info.st_size}|{info.st_mtime_ns}".encode()).hexdigest()[:32]
    kept = os.path.join(cache, key + ".json")
    try:
        with open(kept, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        pass
    ext = os.path.splitext(path)[1].lower()
    parts = (pdf if ext == ".pdf" else word if ext == ".docx" else slides if ext == ".pptx" else sheets)(path)
    os.makedirs(cache, exist_ok=True)
    with open(kept + str(os.getpid()), "w", encoding="utf-8") as f:
        json.dump(parts, f)
    os.replace(kept + str(os.getpid()), kept)
    return parts


def files(root, name):
    if os.path.isfile(root):
        return [root] if root.lower().endswith(KINDS) else []
    found = []
    for folder, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d.lower() not in SKIP and not d.startswith(".")]
        for n in names:
            if n.lower().endswith(KINDS) and not n.startswith("~$") and (not name or fnmatch.fnmatch(n.lower(), name.lower())):
                found.append(os.path.join(folder, n))
        if len(found) > 5000 or time.monotonic() > END:
            break
    # The newest files are the likeliest ones.
    return sorted(found, key=lambda f: -os.path.getmtime(f))


if sys.argv[1] == "--text":
    # The whole text of one file, for the read tool.
    try:
        print(json.dumps(text(sys.argv[2], sys.argv[3])))
    except Exception as e:
        print(json.dumps({"error": f"{type(e).__name__}: {e}"[:300]}))
    sys.exit()
root, pattern, name, cache, seconds = sys.argv[1:6]
END = time.monotonic() + float(seconds)
try:
    want = re.compile(pattern, 0 if re.search(r"[A-Z]", re.sub(r"\\.", "", pattern)) else re.I)
except re.error:
    want = re.compile(re.escape(pattern), re.I)
out = {"found": [], "looked": 0, "left": 0, "unread": []}
todo = files(root, name)
for i, path in enumerate(todo):
    if time.monotonic() > END or len(out["found"]) >= 60:
        out["left"] = len(todo) - i
        break
    try:
        parts = text(path, cache)
    except Exception:
        out["unread"].append(path)
        continue
    out["looked"] += 1
    if not any(t.strip() for _, t in parts):
        out["unread"].append(path)
    hits = 0
    for place, body in parts:
        lines = [x.strip() for x in body.splitlines()]
        for at, line in enumerate(lines):
            if hits < 5 and want.search(line):
                out["found"].append({"file": path, "place": place, "line": line[:300]})
                hits += 1
print(json.dumps(out))
