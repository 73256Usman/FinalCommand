"""The text of any document, for scripts: PDF, Word, Excel, PowerPoint, mail, e-book, archive, database, scan or plain text.

from read_any import text, parts
text("lease.docx")            all of it as one string
parts("report.pdf")           [("page 1", "..."), ("page 2", "...")]
table("sales.xlsx")           [{"Name": "Ann", "Amount": 12.5}, ...]  one dict per row, by column name, also for csv
find("rules.pdf", "pets")     [("page 9", "Dogs are welcome ...")]  the sentences that say it, also in other words
"""
import os
import re
import sys

_PACKED = {".gz": "gzip", ".bz2": "bz2", ".xz": "lzma"}
_APP = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "app")


def parts(path):
    from fc_files import way

    path = os.fspath(way(path))
    if not os.path.isfile(path):
        raise FileNotFoundError(f"There is no file {path} (looked in {os.getcwd()})")
    if _APP not in sys.path:
        sys.path.append(_APP)
    import document_search as search

    ext = os.path.splitext(path)[1].lower()
    if path.lower().endswith((".tar", ".tgz", *(".tar" + x for x in _PACKED))):
        raise ValueError(f"{os.path.basename(path)} holds several files. Read them with tarfile.open(path)")
    if ext in _PACKED:
        import importlib
        import shutil
        import tempfile

        with tempfile.TemporaryDirectory() as folder:
            inner = os.path.join(folder, os.path.basename(path)[: -len(ext)])
            with importlib.import_module(_PACKED[ext]).open(path) as packed, open(inner, "wb") as out:
                shutil.copyfileobj(packed, out)
            return parts(inner)
    if ext in search.KINDS or ext in search.PICTURES or ext in getattr(search.more, "READ", {}) or ext in getattr(search.more, "FRESH", ()):
        # A script that nobody was asked about writes nothing, also no copy of the text for the next time.
        cache = "" if os.environ.get("FC_QUIET") == "1" else os.path.join(os.environ.get("TEMP") or os.path.dirname(path), "read-any")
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
    # A picture that was not read is named, so that a script does not take the text for all there is.
    return "\n\n".join(f"[{place}]" if re.match(r"picture.*, not read$", place) else body for place, body in parts(path))


def find(path, words):
    import fc_meaning

    # Each line of a .csv is a row. Joined to one text, the first row stood behind the headings and a script lost it.
    table = os.path.splitext(str(path))[1].lower() in (".csv", ".tsv")
    rows = [(place, x) for place, body in parts(path) for x in body.splitlines() if x.strip()] if table else fc_meaning.sentences(parts(path))
    exact = [(place, line) for place, line in rows if str(words).lower() in line.lower()]
    if table and exact and exact[0] == rows[0]:
        # Whoever looks for the line of headings wants the table below it.
        return rows
    return exact[:20] or [(place, line) for _, place, line in fc_meaning.nearest([str(words)], rows, 3).get(str(words), [])]


def _names(rows, i, first):
    """Could this row hold the column names? Different words. The first full row may also repeat a name, or hold dates and
    whole numbers when none of their kind stand below them."""
    import datetime

    def kind(c):
        return "date" if isinstance(c, datetime.date) else "" if type(c) is not int else "year" if 1900 <= c <= 2100 else "number"

    cells = [(j, c) for j, c in enumerate(rows[i]) if c not in (None, "")]
    words = [str(c).strip() for _, c in cells]
    if not first or i + 1 == len(rows):
        return all(isinstance(c, str) for _, c in cells) and len(set(words)) == len(words)
    if not words:
        return False
    # Words and their values over a row of names: "Today's Date, 2025-07-04, Month End, 2025-07-31" says something about the table below it.
    if len(cells) % 2 == 0 and all(_word(c) == (n % 2 == 0) for n, (_, c) in enumerate(cells)) and i + 2 < len(rows):
        below = [str(c).strip() for c in rows[i + 1] if c not in (None, "")]
        if _wordy(rows[i + 1]) and not _wordy(rows[i + 2]) and len(set(below)) == len(below) and len(below) >= (len(cells) + 1 if len(cells) < 4 else 2):
            return None
    # A row that starts with a date or a number, repeats a word or leaves its corner empty can stand above the row of names.
    # None says so: the next full row is then looked at like a first one.
    if not _word(cells[0][1]) or len(set(words)) < len(words) or cells[0][0] > 0:
        below = rows[i + 1]
        # One word in every cell is a line above the table: "Team A, Team A, Team A".
        if len(words) > 2 and len(set(words)) == 1:
            return None
        # Every word twice over a row of words: groups above the names, "Q1, Q1, Q2, Q2 / Plan, Actual, Plan, Actual".
        if all(words.count(w) > 1 for w in words) and _wordy(below):
            return None
        # A date or a number and then words, over a row of words: a title, "2026-12-01, Report, Team Blue".
        if not _word(cells[0][1]) and len(cells) > 1 and all(_word(c) for _, c in cells[1:]) and _wordy(below):
            return None
        # The row below holds only different words and the one below that holds something else: again a title, and then the names.
        if i + 2 < len(rows) and _wordy(below) and len(set(map(str, below))) == len(below) and not _wordy(rows[i + 2]):
            return None
    return all(isinstance(c, str) or kind(c) and not any(kind(r[j]) == kind(c) for r in rows[i + 1 : i + 50] if j < len(r)) for j, c in cells)


def _word(c):
    """A word, no number and no date, also not one written as text: "12,50", "2026-05-01"."""
    return isinstance(c, str) and not re.fullmatch(r"[\s\d.,:/+\-€$£%]*\d[\s\d.,:/+\-€$£%]*[A-Za-z]{0,3}", c.strip())


def _wordy(row):
    cells = [c for c in row if c not in (None, "")]
    return bool(cells) and all(map(_word, cells))


def _columns(rows):
    """The row with the column names: the first full one that can be that. Titles above it are skipped."""
    wide = max((sum(c not in (None, "") for c in r) for r in rows[:50]), default=0)
    first = True
    for i, r in enumerate(rows[:50]):
        names = [str(c).strip() for c in r if c not in (None, "")]
        # An empty corner belongs to the row: ", Points" over "Anna, 12".
        lead = next((k for k, c in enumerate(r) if c not in (None, "")), 0)
        full = len(names) + (lead if len(names) >= wide - lead else 0)
        if names and full >= max(1, wide * 0.6) and (wide < 2 or full > 1):
            fits = _names(rows, i, first)
            if fits:
                return i
            first = fits is None
    return None


def table(path, sheet=None):
    """The rows of a workbook or a csv as dicts by column name. Without a sheet name: the rows of all its sheets.
    A second column of one name is "Phone 2". A column of words without a name is "Column 1", by its place."""
    import csv
    import datetime
    import io

    path = os.fspath(path)
    kind = os.path.splitext(path)[1].lower()
    if kind in _PACKED:
        kind = os.path.splitext(path[: -len(kind)])[1].lower()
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
        # A heading that holds only a blank is no heading.
        rows[:50] = [[None if isinstance(c, str) and not c.strip() else c for c in r] for r in rows[:50]]
        at = _columns(rows)
        if at is None:
            if rows and len(sheets) == 1:
                raise ValueError(f"No row with column names was found in {os.path.basename(path)}{' ' + name if name else ''}. The first row is {rows[0]!r}. Use openpyxl or csv for it")
            continue
        head, names = [], [str(clean(c)) for c in rows[at]]
        for c in rows[at]:
            first = name = str(clean(c)) if c not in (None, "") else ""
            n = 1
            while name and (name in head or n > 1 and name in names):
                n += 1
                name = f"{first} {n}"
            head.append(name)
        # A column of names has no heading in many attendance sheets. Its people stay, a column of bare row numbers does not.
        # The first thousand rows tell, and a real heading "Column 1" keeps its name.
        for i, h in enumerate(head):
            if not h and any(isinstance(r[i], str) and any(map(str.isalpha, r[i])) for r in rows[at + 1 : at + 1001] if i < len(r)):
                n, name = 1, f"Column {i + 1}"
                while name in head:
                    n += 1
                    name = f"Column {i + 1} ({n})"
                head[i] = name
        for r in rows[at + 1 :]:
            out.append({h: clean(r[i]) if i < len(r) else None for i, h in enumerate(head) if h})
    return out
