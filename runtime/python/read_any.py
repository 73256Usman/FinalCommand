"""The text of any document, for scripts: PDF, Word, Excel, PowerPoint, mail, e-book, archive, database, scan or plain text.

from read_any import text, parts
text("lease.docx")            all of it as one string
parts("report.pdf")           [("page 1", "..."), ("page 2", "...")]
table("sales.xlsx")           [{"Name": "Ann", "Amount": 12.5}, ...]  one dict per row, by column name, also for csv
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


def _columns(rows):
    """The row with the column names: the first full one that holds only different words. Titles above it are skipped."""
    wide = max((sum(c not in (None, "") for c in r) for r in rows[:50]), default=0)
    for i, r in enumerate(rows[:50]):
        names = [str(c).strip() for c in r if c not in (None, "")]
        if len(names) >= max(1, wide * 0.6) and all(isinstance(c, str) for c in r if c not in (None, "")) and len(set(names)) == len(names):
            if wide < 2 or len(names) > 1:
                return i
    return None


def table(path, sheet=None):
    """The rows of a workbook or a csv as dicts by column name. Without a sheet name: the rows of all its sheets."""
    import csv
    import datetime
    import io

    path = os.fspath(path)
    kind = os.path.splitext(path)[1].lower()
    if kind in (".csv", ".tsv", ".txt"):
        body = text(path)
        try:
            cut = "\t" if kind == ".tsv" else csv.Sniffer().sniff(body[:20000], ",;\t|").delimiter
        except csv.Error:
            cut = ","
        sheets = {"": [r for r in csv.reader(io.StringIO(body), delimiter=cut)]}
    elif kind in (".xlsx", ".xlsm"):
        import openpyxl

        if not os.path.isfile(path):
            raise FileNotFoundError(f"There is no file {path} (looked in {os.getcwd()})")
        book = openpyxl.load_workbook(path, data_only=True)
        sheets = {s.title: [list(r) for r in s.iter_rows(values_only=True)] for s in book.worksheets}
    else:
        raise ValueError(f"table() reads xlsx, xlsm, csv and tsv. For {kind or 'this file'} use text(path) or parts(path)")
    if sheet is not None and kind in (".xlsx", ".xlsm"):
        names = list(sheets)
        found = [n for n in names if n.strip().lower() == str(sheet).strip().lower()] or ([names[sheet]] if isinstance(sheet, int) and -len(names) <= sheet < len(names) else [])
        if not found:
            raise KeyError(f"There is no sheet {sheet!r} in {os.path.basename(path)}. It has: {', '.join(names)}")
        sheets = {found[0]: sheets[found[0]]}

    def clean(v):
        if isinstance(v, str):
            return v.strip()
        # Dates as text in one form, so that they can be compared and sorted.
        if isinstance(v, datetime.datetime):
            return v.date().isoformat() if v.time() == datetime.time() else v.isoformat(" ")
        return v.isoformat() if isinstance(v, (datetime.date, datetime.time)) else v

    out = []
    for name, rows in sheets.items():
        rows = [r for r in rows if any(c not in (None, "") for c in r)]
        at = _columns(rows)
        if at is None:
            if rows and len(sheets) == 1:
                raise ValueError(f"No row with column names was found in {os.path.basename(path)}{' ' + name if name else ''}. The first row is {rows[0]!r}. Use openpyxl or csv for it")
            continue
        head = [str(c).strip() if c not in (None, "") else "" for c in rows[at]]
        for r in rows[at + 1 :]:
            out.append({h: clean(r[i]) if i < len(r) else None for i, h in enumerate(head) if h})
    return out
