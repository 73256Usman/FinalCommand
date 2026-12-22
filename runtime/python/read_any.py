"""The text of any document, for scripts: PDF, Word, Excel, PowerPoint, mail, e-book, archive, database, scan or plain text.

from read_any import text, parts
text("lease.docx")            all of it as one string
parts("report.pdf")           [("page 1", "..."), ("page 2", "...")]
find("rules.pdf", "pets")     [("page 9", "Dogs are welcome ...")]  the sentences that say it, also in other words
"""
import os
import sys

_APP = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "app")


def parts(path):
    path = os.fspath(path)
    if not os.path.isfile(path):
        raise FileNotFoundError(f"There is no file {path} (looked in {os.getcwd()})")
    if _APP not in sys.path:
        sys.path.append(_APP)
    import document_search as search

    ext = os.path.splitext(path)[1].lower()
    if ext in search.KINDS or ext in search.PICTURES or ext in getattr(search.more, "READ", {}) or ext in getattr(search.more, "FRESH", ()):
        cache = os.path.join(os.environ.get("TEMP") or os.path.dirname(path), "read-any")
        return [(place, body.replace("\r\n", "\n")) for place, body in search.text(path, cache, 60)]
    with open(path, "rb") as f:
        raw = f.read()
    for code in ("utf-8-sig", "utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig",):
        try:
            return [("text", raw.decode(code).replace("\r\n", "\n"))]
        except UnicodeDecodeError:
            pass
    return [("text", raw.decode("cp1252", "replace").replace("\r\n", "\n"))]


def text(path):
    return "\n\n".join(body for _, body in parts(path))


def find(path, words):
    import fc_meaning

    rows = fc_meaning.sentences(parts(path))
    exact = [(place, line) for place, line in rows if str(words).lower() in line.lower()]
    return exact[:20] or [(place, line) for _, place, line in fc_meaning.nearest([str(words)], rows, 3).get(str(words), [])]
