"""Two versions of a file side by side: Excel and CSV by cell, everything else by its words.

compare({"file": "offer_v1.docx", "other": "offer_v2.docx", "outputPath": "changes.html"}, folder)

The differences come from here and not from the model: a model that reads two long files misses a changed number."""
import collections
import datetime
import difflib
import functools
import html
import os
import re
import sys
from pathlib import Path

BOOKS = (".xlsx", ".xlsm")
TABLES = (*BOOKS, ".csv", ".tsv")
# So many differences are told in the answer. The page shows all of them.
TOLD = 60
MOST_ROWS = 60_000


class Refused(ValueError):
    pass


def compare(req, folder):
    old, new = _file(req.get("file"), folder, "file"), _file(req.get("other"), folder, "other")
    to = str(req.get("outputPath") or "").strip()
    if to:
        to = Path(folder, to)
        if to.suffix.lower() not in (".html", ".htm"):
            raise Refused(f"The two versions are shown side by side in a web page, so outputPath has to end in .html and not in {to.suffix or 'nothing'}. Without outputPath the differences are only told.")
        if any(to.resolve() == f.resolve() for f in (old, new)):
            raise Refused("outputPath is one of the two files. Give the page a name of its own.")
    if old.resolve() == new.resolve():
        raise Refused(f"file and other are the same file, {old.name}. Give the two versions.")
    names = [old.name, new.name] if old.name != new.name else [os.path.relpath(f, folder) for f in (old, new)]
    for f in (old, new):
        if f.suffix.lower() in (".db", ".sqlite", ".sqlite3", ".db3", ".parquet", ".zip", ".mbox"):
            raise Refused(f"{f.name} is not compared here, because only a part of it can be read as text. " + ("Unpack it and compare the files in it." if f.suffix.lower() == ".zip" else "Compare its rows with sql_query, with EXCEPT between the two." if f.suffix.lower() != ".mbox" else ""))
    done = {"older": names[0], "newer": names[1]}
    if old.stat().st_size == new.stat().st_size and old.read_bytes() == new.read_bytes():
        return {**done, "same": True, "result": "The two files are exactly the same, byte by byte." + (" So no page was made." if to else "")}
    both = [f.suffix.lower() in TABLES for f in (old, new)]
    if all(both):
        said, parts, notes = tables(old, new)
    else:
        said, parts, notes = words(old, new)
    done["same"] = not said
    if not said:
        done["result"] = ("All cells hold the same values and formulas." if all(both) else "The words are the same.") + " The files still differ in something that is not compared here, such as fonts, colours, pictures or when they were saved."
    else:
        done["result"] = _sum(said)
        # A list in a new order is one difference and not one for every row.
        turned = [x for x in said if x[0] == "moved"]
        if len(turned) > 5:
            first = turned[0][1]
            said = [x for x in said if x[0] != "moved"] + [("moved", f"{len(turned)} rows or paragraphs stand in another place, with the same content. The first one: {first}")]
        done["differences"] = [s for _, s in said[:TOLD]]
        if len(said) > TOLD:
            done["notShown"] = f"{len(said) - TOLD} more differences" + ("" if to else ". Give an outputPath that ends in .html for a page with all of them") + "."
    if notes:
        done["note"] = " ".join(dict.fromkeys(notes))
    if to and said:
        to.parent.mkdir(parents=True, exist_ok=True)
        to.write_text(page(names, done["result"], parts, done.get("note", "")), encoding="utf-8")
        done["created"] = str(to)
    elif to:
        done["result"] += " So no page was made."
    return done


def _file(name, folder, key):
    if not isinstance(name, str) or not name.strip():
        raise Refused("compare_files needs two files: file is the older version and other the newer one.")
    f = Path(folder, name.strip())
    if f.is_dir():
        raise Refused(f"{name} is a folder. Give two files.")
    if not f.is_file():
        raise Refused(f"File not found: {f}")
    return f


def _sum(said):
    count = {}
    for kind, _ in said:
        count[kind] = count.get(kind, 0) + 1
    return ", ".join(f"{count[k]} {k}" for k in ("changed", "added", "removed", "moved") if k in count)


# ---- Tables, cell by cell ----
def _plain(v):
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return f"{v:.15g}"
    if isinstance(v, datetime.datetime):
        return v.isoformat(" ") if v.time() != datetime.time() else v.date().isoformat()
    return "" if v is None else str(v).replace("\r\n", "\n").strip()


def _cells(file):
    """{sheet: rows of (what is shown, what stands in the cell)}, and what has to be said about it."""
    if file.suffix.lower() not in BOOKS:
        import csv

        raw = file.read_bytes()
        for code in ("utf-8-sig", "utf-16", "cp1252", "latin-1") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252", "latin-1"):
            try:
                said = raw.decode(code)
                break
            except UnicodeDecodeError:
                pass
        csv.field_size_limit(1 << 30)
        first = said[:20000].split("\n", 1)[0]
        mark = "\t" if file.suffix.lower() == ".tsv" else max(",;\t|", key=first.count)
        return {"": [[(c.strip(), c.strip()) for c in r] for r in csv.reader(said.splitlines(True), delimiter=mark)]}, []
    import openpyxl

    try:
        shown, inside = (openpyxl.load_workbook(file, data_only=d) for d in (True, False))
    except Exception as e:
        raise Refused(f"{file.name} could not be opened as a workbook. It may be locked with a password or damaged ({type(e).__name__}).") from e
    out, notes, blind = {}, [], False
    for ws in inside.worksheets:
        twin, rows = shown[ws.title], []
        if ws.max_row > MOST_ROWS:
            notes.append(f"Of the sheet {ws.title} in {file.name} only the first {MOST_ROWS} rows were compared.")
        for a, b in zip(ws.iter_rows(max_row=MOST_ROWS, values_only=True), twin.iter_rows(max_row=MOST_ROWS, values_only=True)):
            row = []
            for formula, value in zip(a, b):
                formula = getattr(formula, "text", formula)
                blind = blind or (value is None and isinstance(formula, str) and formula.startswith("="))
                row.append((_plain(value), _plain(formula)))
            rows.append(row)
        out[ws.title] = rows
    if blind:
        notes.append(f"{file.name} holds formulas whose results were never worked out, because no Excel has saved it yet. There only the formulas are compared.")
    return out, notes


def _trim(rows):
    rows = [r[: max((i + 1 for i, c in enumerate(r) if c[1]), default=0)] for r in rows]
    while rows and not rows[-1]:
        rows.pop()
    return rows


def _letter(n):
    out = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        out = chr(65 + r) + out
    return out


def _columns(a, b):
    """[(column before, column now)]: a column that was put in shall not make every cell behind it a difference."""
    wide = [max(map(len, r), default=0) for r in (a, b)]
    if not all(wide):
        return [(i, i) for i in range(max(wide))]
    keys = []
    for rows, w in ((a, wide[0]), (b, wide[1])):
        # The row with the names of the columns: the first one that is filled at least half.
        head = next((r for r in rows[:15] if sum(1 for c in r if c[1]) > max(1, w // 2)), [])
        keys.append([(head[i][1].lower() if i < len(head) else "") or f"\0{i}" for i in range(w)])
    if keys[0] == keys[1] or len(set(keys[0]) & set(keys[1])) < 0.5 * min(wide):
        return [(i if i < wide[0] else None, i if i < wide[1] else None) for i in range(max(wide))]
    pairs = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, *keys, autojunk=False).get_opcodes():
        # A column with another name in the same place is the same column with a new name.
        n = min(i2 - i1, j2 - j1) if op in ("equal", "replace") else 0
        pairs += [(i1 + k, j1 + k) for k in range(n)] + [(i, None) for i in range(i1 + n, i2)] + [(None, j) for j in range(j1 + n, j2)]
    return pairs


def _ops(a, b):
    """What difflib finds between two lists. The same beginning and end are taken off first, and in a long list the lines that come again and again lead nowhere."""
    n = min(len(a), len(b))
    front = next((k for k in range(n) if a[k] != b[k]), n)
    back = next((k for k in range(n - front) if a[-1 - k] != b[-1 - k]), n - front)
    x, y = a[front : len(a) - back], b[front : len(b) - back]
    found = [("equal", 0, front, 0, front)] if front else []
    found += [(op, i1 + front, i2 + front, j1 + front, j2 + front) for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, x, y, autojunk=len(y) > 3000).get_opcodes()] if x or y else []
    return found + ([("equal", len(a) - back, len(a), len(b) - back, len(b))] if back else [])


def _match(a, b, like):
    """Rows or paragraphs of one changed place, paired by how much they have in common: [(before, now)], either may be None."""
    if not a or not b:
        return [(i, None) for i in range(len(a))] + [(None, j) for j in range(len(b))]
    if len(a) * len(b) > 20_000:
        # A long place is cut where one of its middle rows is found again.
        i, j, sure = len(a) // 2, len(b) * (len(a) // 2) // len(a), False
        for k in range(i, min(len(a), i + 12)):
            score, at = max((like(a[k], y), -n) for n, y in enumerate(b))
            if score >= 0.6:
                i, j, sure = k, -at, True
                break
        skip = 1 if sure else 0
        if len(a) == 1 or (not sure and not i and not j):
            return [(None, n) for n in range(len(b))] + [(n, None) for n in range(len(a))]
        behind = _match(a[i + skip :], b[j + skip :], like)
        return _match(a[:i], b[:j], like) + ([(i, j)] if sure else []) + [(None if x is None else x + i + skip, None if y is None else y + j + skip) for x, y in behind]
    best = [[0.0] * (len(b) + 1) for _ in range(len(a) + 1)]
    near = [[like(x, y) for y in b] for x in a]
    for i in range(len(a) - 1, -1, -1):
        for j in range(len(b) - 1, -1, -1):
            best[i][j] = max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + near[i][j] if near[i][j] >= 0.34 else 0)
    out, i, j = [], 0, 0
    while i < len(a) or j < len(b):
        if i < len(a) and j < len(b) and near[i][j] >= 0.34 and best[i][j] == best[i + 1][j + 1] + near[i][j]:
            out.append((i, j))
            i, j = i + 1, j + 1
        elif i < len(a) and best[i][j] == best[i + 1][j]:
            out.append((i, None))
            i += 1
        else:
            out.append((None, j))
            j += 1
    return out


def _alike_rows(x, y):
    full = [(p, q) for p, q in zip(x, y) if p[1] or q[1]]
    if not full:
        return 0
    same = sum(p == q for p, q in full) / len(full)
    # The name in front tells which row it is, also when most of the numbers are new.
    first = next(((p, q) for p, q in full if p[1] and q[1]), None)
    return max(same, 0.6 if first and first[0][1] == first[1][1] and not re.fullmatch(r"[\d.,\s-]*", first[0][1]) else 0)


def _key(left, right):
    """The column that names each row, such as a number or a name that comes only once in both tables. None when there is none."""
    for k in range(min(3, len(left[0]) if left else 0, len(right[0]) if right else 0)):
        both = [[r[k][1] for r in rows if r[k][1]] for rows in (left, right)]
        if any(len(x) < 3 or len(set(x)) < len(x) or len(x) < 0.8 * len(rows) or any(c.startswith("=") or re.fullmatch(r"-?\d+[.,]\d+", c) for c in x) for x, rows in zip(both, (left, right))):
            continue
        # 1, 2, 3 only counts the rows. When one is put in, every number behind it stands for another row.
        if all([c for c in x if c.isdigit()] == [str(n + 1) for n in range(sum(c.isdigit() for c in x))] and sum(c.isdigit() for c in x) >= len(x) - 2 for x in both):
            continue
        if len(set(both[0]) & set(both[1])) >= 0.5 * min(map(len, both)):
            return k
    return None


def _told(cell):
    shown, inside = cell
    if inside.startswith("="):
        return f"{shown or 'no result yet'} ({inside})"
    return _short(shown) if shown else "empty"


def _short(s, most=160):
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= most else s[: most - 40].rstrip() + " ... " + s[-30:].lstrip()


def tables(old, new):
    (a, notes), (b, more) = _cells(old), _cells(new)
    notes = notes + more
    said, parts, gone, come = [], [], [n for n in a if n not in b], [n for n in b if n not in a]
    pairs = [(n, n) for n in a if n in b]
    if len(a) == len(b) == 1:
        pairs, gone, come = [(next(iter(a)), next(iter(b)))], [], []
    # A sheet with a new name and the same rows is the same sheet.
    for g in list(gone):
        twin = next((c for c in come if _trim(a[g]) == _trim(b[c]) or (_trim(a[g])[:1] and _trim(a[g])[:1] == _trim(b[c])[:1] and abs(len(a[g]) - len(b[c])) <= max(3, len(a[g]) // 5))), None)
        if twin:
            pairs.append((g, twin))
            gone.remove(g)
            come.remove(twin)
    for g, c in pairs:
        if g and c and g != c:
            said.append(("changed", f"The sheet {g} is now called {c}."))
        rows, found = _sheet(_trim(a[g]), _trim(b[c]), c if len(b) > 1 else "")
        said += found
        if found or (g and c and g != c):
            parts.append((c or g, rows))
    for g in gone:
        said.append(("removed", f"The sheet {g} with {len(_trim(a[g]))} row{"s" if len(_trim(a[g])) != 1 else ""} is gone."))
        parts.append((g, [("removed", str(i + 1), "", [c[0] or c[1] for c in r], None) for i, r in enumerate(_trim(a[g]))]))
    for c in come:
        said.append(("added", f"The sheet {c} with {len(_trim(b[c]))} row{"s" if len(_trim(b[c])) != 1 else ""} is new."))
        parts.append((c, [("added", "", str(i + 1), None, [x[0] or x[1] for x in r]) for i, r in enumerate(_trim(b[c]))]))
    return said, parts, notes


def _sheet(a, b, name):
    columns, said, rows = _columns(a, b), [], []
    gone, come = {i for i, j in columns if j is None}, {j for i, j in columns if i is None}
    at = f"{name}!" if name else ""
    none = ("", "")
    get = lambda row, i: row[i] if i is not None and i < len(row) else none
    for i, j in columns:
        title = lambda all, k: next((r[k][1] for r in all[:15] if k < len(r) and r[k][1]), "")
        if i is None and any(get(r, j)[1] for r in b):
            said.append(("added", f"Column {at}{_letter(j)} is new: {_short(title(b, j), 60)}"))
        if j is None and any(get(r, i)[1] for r in a):
            said.append(("removed", f"Column {at}{_letter(i)} is gone: {_short(title(a, i), 60)}"))
    shared = [(i, j) for i, j in columns if i is not None and j is not None]
    shift = {j: i for i, j in shared}
    left, right = ([tuple(get(r, k) for k in side) for r in all] for all, side in ((a, [i for i, _ in shared]), (b, [j for _, j in shared])))
    # A formula that only moved along with its row is no change, so rows are paired by what they show.
    bare = lambda all: [tuple((c[0] or c[1]) for c in r) for r in all]
    out, bares, k = [], [bare(left), bare(right)], _key(left, right)
    keys = bares if k is None else [[r[k][1] or b for r, b in zip(rows, bb)] for rows, bb in zip((left, right), bares)]
    known = [set(), set()] if k is None else [{r[k][1] for r in rows if r[k][1]} for rows in (left, right)]

    def like(x, y):
        if k is not None and (x[k][1] in known[1] or y[k][1] in known[0]):
            return x[k][1] == y[k][1]
        near = _alike_rows(x, y)
        # With a name in every row, another name is another row, unless nearly everything else is the same.
        return near if k is None or near >= 0.6 else 0

    for op, i1, i2, j1, j2 in _ops(*keys):
        if op == "equal":
            out += [(i1 + k, j1 + k) for k in range(i2 - i1)]
        else:
            out += [(None if i is None else i1 + i, None if j is None else j1 + j) for i, j in _match(left[i1:i2], right[j1:j2], like)]
    lost, won = [i for i, j in out if j is None], [j for i, j in out if i is None]
    where, moved = {}, {}
    for j in won:
        where.setdefault(keys[1][j], []).append(j)
    for i in lost:
        if any(bares[0][i]) and where.get(keys[0][i]):
            moved[i] = where[keys[0][i]].pop(0)
    # A row that moved and changed is told by its cells.
    both = {j: i for i, j in moved.items() if bares[0][i] != bares[1][j]}
    out = [(both.get(j), j) if i is None else (i, j) for i, j in out if j is not None or i not in both.values()]
    moved = {i: j for i, j in moved.items() if j not in both}
    here = [{i: j for i, j in out if i is not None and j is not None}, dict(shared)]
    came = {j: i for i, j in moved.items()}
    text = lambda r: _short(" | ".join(c[0] or c[1] for c in r if c[1]), 200)
    shown = lambda r: [c[0] or c[1] for c in r]
    for i, j in out:
        if j is None:
            if i in moved:
                said.append(("moved", f"Row {at}{i + 1} is now row {moved[i] + 1}: {text(left[i])}"))
            elif any(c[1] for c in left[i]):
                said.append(("removed", f"Row {at}{i + 1} is gone: {text(left[i])}"))
            rows.append(("moved" if i in moved else "removed", str(i + 1), "", shown(a[i]), None))
        elif i is None:
            if j not in came and any(c[1] for c in right[j]):
                said.append(("added", f"Row {at}{j + 1} is new: {text(b[j])}"))
            rows.append(("moved" if j in came else "added", "", str(j + 1), None, shown(b[j])))
        else:
            marks = set()
            for x, y in shared:
                p, q = get(a[i], x), get(b[j], y)
                if p == q or (p[1].startswith("=") and q[1].startswith("=") and p[0] == q[0] and _still(p[1], q[1], *here)):
                    continue
                if p[0] == q[0] and p[0] and p[1].startswith("=") and not q[1].startswith("="):
                    what = f"the formula {p[1]} is now the typed value {q[0]}"
                elif not p[0] and q[0] and p[1].startswith("=") and not q[1].startswith("="):
                    # No Excel worked the old one out, so nobody knows whether the number is the same as before.
                    what = f"the formula {p[1]}, never worked out in the old file, is now the typed value {q[0]}"
                elif p[0] == q[0] and p[1].startswith("=") and q[1].startswith("="):
                    what = f"the formula {p[1]} is now {q[1]}" + (f", and the result is still {q[0]}" if q[0] else "")
                elif p[1].startswith("=") and q[1].startswith("=") and _still(p[1], q[1], *here):
                    what = f"{p[0] or 'no result yet'} -> {q[0] or 'no result yet'} (the formula is still {q[1]})"
                else:
                    what = f"{_told(p)} -> {_told(q)}"
                was = f" (was {_letter(x)}{i + 1})" if (i, x) != (j, y) else ""
                label = next((c[0] for c in right[j] if c[0] and not re.fullmatch(r"[\d.,\s%-]*", c[0])), "")
                said.append(("changed", f"{at}{_letter(y)}{j + 1}{was}" + (f", {_short(label, 50)}" if label and label not in (p[0], q[0]) else "") + f": {what}"))
                marks.add(y)
            # A cell that shows the same as before and holds another formula shows that formula too.
            cells = [[_told(c) if n in own and c[0] == get(other, to.get(n))[0] else c[0] or c[1] for n, c in enumerate(row)] for row, other, own, to in ((a[i], b[j], {shift[y] for y in marks}, dict(shared)), (b[j], a[i], marks, shift))]
            # A new column is a difference in every row. The first ones are enough to show it.
            rows.append(("changed" if marks or (gone or come) and len(rows) < 4 else "same", str(i + 1), str(j + 1), *cells, {shift[y] for y in marks} | gone, marks | come))
    return rows, said


def _still(f, g, rows, columns):
    """Whether two formulas mean the same cells: a row that was put in above moves what they point to."""
    if f == g:
        return True

    def one(m):
        if m[6]:
            return m[0]
        col = 0
        for c in m[3].upper():
            col = col * 26 + ord(c) - 64
        return f"{m[2]}{_letter(columns.get(col - 1, col - 1))}{m[4]}{rows.get(int(m[5]) - 1, int(m[5]) - 1) + 1}"

    # Text in quotes, other sheets and names of functions such as LOG10( stay as they are.
    ref = r"(\"[^\"]*\"|(?:'[^']*'|\w+)!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)|(\$?)\b([A-Za-z]{1,3})(\$?)(\d{1,7})\b(\()?"
    return re.sub(ref, lambda m: m[0] if m[1] else one(m), f) == g


# ---- Everything else, by its words ----
def _split(file, flowing, notes):
    """[(place, paragraph)]. flowing: lines end where the page ends and not where the sentence does, as in a PDF."""
    import read_any

    with open(file, "rb") as f:
        head = f.read(8000)
    try:
        raw = read_any.parts(str(file))
    except Exception as e:
        raise Refused(f"{file.name} could not be opened. It may be locked with a password or damaged ({type(e).__name__}).") from e
    search = sys.modules.get("document_search")
    kind = file.suffix.lower()
    if b"\0" in head and head[:2] not in (b"\xff\xfe", b"\xfe\xff") and search and not (kind in search.KINDS or kind in search.PICTURES or kind in getattr(search.more, "READ", {})):
        raise Refused(f"{file.name} holds no text that can be compared.")
    if getattr(search, "LEFT", 0):
        notes.append(f"{search.LEFT} pages of {file.name} are empty or pictures that could not be read. What differs there is not known.")
        search.LEFT = 0
    if not any(t.strip() for _, t in raw):
        raise Refused(f"{file.name} holds no text that can be compared. It may be a scan or a picture.")
    if not flowing:
        return [(place, line.rstrip()) for place, body in raw for line in body.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    pages = [(place, [x.strip() for x in re.split(r"[\r\n]+", body) if x.strip()]) for place, body in raw]
    # What stands on nearly every page, apart from its number, is the head or foot of the page and belongs to no sentence.
    seen = {}
    bare = lambda x: re.sub(r"\d+", "#", x)
    for _, rows in pages:
        for x in {bare(x) for x in rows[:2] + rows[-2:]}:
            seen[x] = seen.get(x, 0) + 1
    often = {x for x, n in seen.items() if len(pages) > 2 and n > len(pages) * 0.6}
    out, held, where = [], "", ""
    for place, rows in pages:
        for k, x in enumerate(rows):
            if (k < 2 or k >= len(rows) - 2) and (bare(x) in often or re.fullmatch(r"(?i)(?:page|seite|-)?\s*\d{1,4}(?:\s*(?:of|von|/|-)\s*\d{0,4})?\s*", x)):
                continue
            if not held:
                where = place
            held = held[:-1] + x if re.search(r"[a-z\u00df-\u00ff]-$", held) and x[:1].islower() else f"{held} {x}".strip()
            pieces = re.split(r"(?<=[.!?:;])\s+(?=[\"'(\u201c\u201e]?[A-Z0-9\u00c0-\u00de])", held)
            for p in pieces[:-1]:
                out.append((where, p))
                where = place
            held = pieces[-1]
    if held:
        out.append((where, held))
    return out


_WORD = re.compile(r"\s+|[\w\u00c0-\uffff]+(?:[.,:/'\u2019-][\w\u00c0-\uffff]+)*|.", re.S)
_same = lambda s: re.sub(r"\s+", " ", s.translate({0x2018: "'", 0x2019: "'", 0x201C: '"', 0x201D: '"', 0xA0: " ", 0xAD: None, 0x200B: None})).strip()


@functools.lru_cache(20_000)
def _bag(s):
    return collections.Counter(re.findall(r"\w+", _same(s).lower()))


def _alike_lines(x, y):
    """The share of the words that two paragraphs have in common."""
    p, q = _bag(x[1]), _bag(y[1])
    return 2 * sum((p & q).values()) / (p.total() + q.total() or 1)


def _pieces(x, y):
    """The words of two paragraphs: [(kind, before, now)], kind is same or changed."""
    a, b = _WORD.findall(x), _WORD.findall(y)
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, [_same(w) for w in a], [_same(w) for w in b], autojunk=False).get_opcodes():
        before, now, kind = "".join(a[i1:i2]), "".join(b[j1:j2]), "same" if op == "equal" else "changed"
        # One word that stayed between two that changed makes a line hard to read.
        if kind == "changed" and len(out) > 1 and out[-1][0] == "same" and not re.search(r"\w", out[-1][1]) and out[-2][0] == "changed":
            mid, last = out.pop(), out.pop()
            out.append(("changed", last[1] + mid[1] + before, last[2] + mid[2] + now))
        else:
            out.append((kind, before, now))
    return out


def _around(pieces, k):
    """A few words before and behind a change, so that its place can be found."""
    before = "".join(p[2] for p in pieces[:k] if p[0] == "same" or p[2])[-60:]
    behind = "".join(p[2] for p in pieces[k + 1 :])[:40]
    before = re.sub(r"^\S*\s", "", before) if len(before) == 60 else before
    return re.sub(r"\s+", " ", before).strip(), re.sub(r"\s+", " ", re.sub(r"\s\S*$", "", behind) if len(behind) == 40 else behind).strip()


def words(old, new):
    kinds = [f.suffix.lower() for f in (old, new)]
    flowing = ".pdf" in kinds
    notes = ["Only the words were compared, not the look, the pictures or the layout."]
    a, b = _split(old, flowing, notes), _split(new, flowing, notes)
    if any(k in TABLES for k in kinds):
        notes.append("Only one of the two is a table, so both were compared as text and not by cell.")
    if any(k in (".xls", ".ods") for k in kinds):
        notes.append("These tables were compared row by row as text. Saved as .xlsx they are compared cell by cell.")
    lines = all(place == "text" for place, _ in a + b) and not any(k in (".docx", ".docm", ".odt", ".rtf", ".eml", ".msg") for k in kinds)
    keys = [[_same(t) for _, t in side] for side in (a, b)]
    out = []
    for op, i1, i2, j1, j2 in _ops(*keys):
        if op == "equal":
            out += [(i1 + k, j1 + k) for k in range(i2 - i1)]
        else:
            out += [(None if i is None else i1 + i, None if j is None else j1 + j) for i, j in _match(a[i1:i2], b[j1:j2], _alike_lines)]
    where, moved = {}, {}
    for i, j in out:
        if i is None and len(keys[1][j]) > 15:
            where.setdefault(keys[1][j], []).append(j)
    for i, j in out:
        if j is None and where.get(keys[0][i]):
            moved[i] = where[keys[0][i]].pop(0)
    # A paragraph that moved and changed as well: what changed in it is told, a new price must not hide in a paragraph that is only called new.
    lost, won = [i for i, j in out if j is None and i not in moved and len(keys[0][i]) > 15], [j for i, j in out if i is None and j not in moved.values() and len(keys[1][j]) > 15]
    both = {}
    if len(lost) * len(won) <= 250_000:
        for score, i, j in sorted(((_alike_lines(a[i], b[j]), -i, -j) for i in lost for j in won), reverse=True):
            if score < 0.6:
                break
            if -i not in both.values() and -j not in both:
                both[-j] = -i
    out = [(both.get(j), j) if i is None else (i, j) for i, j in out if j is not None or i not in both.values()]
    came = set(moved.values())
    spot = lambda side, k: f"Line {k + 1}" if lines else side[k][0][:1].upper() + side[k][0][1:] if side[k][0] != "text" else ""
    say = lambda place, s: f"{place}: {s}" if place else s[:1].upper() + s[1:]
    said, rows = [], []
    for i, j in out:
        if j is None:
            if keys[0][i]:
                place = spot(a, i)
                said.append(("moved", say(place, f'moved to another place{" (" + spot(b, moved[i]).lower() + ")" if spot(b, moved[i]) else ""}: "{_short(a[i][1])}"')) if i in moved else ("removed", say(place, f'removed: "{_short(a[i][1], 300)}"')))
                rows.append(("moved" if i in moved else "removed", place, "", [("changed", a[i][1])], None))
        elif i is None:
            if keys[1][j]:
                if j not in came:
                    said.append(("added", say(spot(b, j), f'added: "{_short(b[j][1], 300)}"')))
                rows.append(("moved" if j in came else "added", "", spot(b, j), None, [("changed", b[j][1])]))
        elif keys[0][i] == keys[1][j]:
            if keys[0][i]:
                rows.append(("same", spot(a, i), spot(b, j), [("same", a[i][1])], [("same", b[j][1])]))
        else:
            pieces = _pieces(a[i][1], b[j][1])
            for k, (kind, before, now) in enumerate(pieces):
                if kind == "same" or _same(before) == _same(now):
                    continue
                front, behind = _around(pieces, k)
                x, y = _short(before), _short(now)
                what = f'"{x}" -> "{y}"' if x and y else f'added "{y}"' if y else f'removed "{x}"'
                if j in both:
                    what = f"(moved here from {spot(a, i).lower() or 'another place'}) {what}"
                said.append(("changed", say(spot(b, j), what + (f'  in: "{" ".join(filter(None, (front, "[" + (y or "...") + "]", behind)))}"' if front or behind else ""))))
            rows.append(("changed", spot(a, i), spot(b, j), [(kind, x) for kind, x, _ in pieces if x], [(kind, y) for kind, _, y in pieces if y]))
    return said, [("", rows)], notes


# ---- The page ----
STYLE = """:root{color-scheme:light dark;--back:#fff;--text:#1f2328;--soft:#656d76;--line:#d8dee4;--head:#f6f8fa;--out:#ffebe9;--outword:#ffc1ba;--in:#e6ffec;--inword:#a6ecb5;--move:#eef2ff}
@media(prefers-color-scheme:dark){:root{--back:#0d1117;--text:#e6edf3;--soft:#8d96a0;--line:#30363d;--head:#161b22;--out:#3b1518;--outword:#8e2a2f;--in:#12301b;--inword:#1f6f36;--move:#1c2340}}
body{margin:0;background:var(--back);color:var(--text);font:15px/1.5 system-ui,"Segoe UI",sans-serif}header{padding:20px 24px 12px}h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:24px 24px 8px}p{margin:4px 0;color:var(--soft)}
.wide{overflow-x:auto;margin:0 24px 32px;border:1px solid var(--line);border-radius:8px}table{border-collapse:collapse;width:100%}table.text{table-layout:fixed}th{background:var(--head);text-align:left;font-weight:600;position:sticky;top:0}td,th{padding:5px 10px;border-bottom:1px solid var(--line);vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}
td.at,th.at{color:var(--soft);font-size:12px;width:64px;white-space:normal}td.mid{border-left:2px solid var(--line)}.gone{background:var(--out)}.new{background:var(--in)}.moved{background:var(--move)}del{background:var(--outword);text-decoration:line-through}ins{background:var(--inword);text-decoration:underline}
.bare .at{display:none}.bare td:last-child{border-left:2px solid var(--line)}
tr.skip td{color:var(--soft);background:var(--head);text-align:center;font-size:13px}.sheet td,.sheet th{white-space:nowrap;overflow-wrap:normal}"""


def page(names, summary, parts, note):
    esc = lambda s: html.escape(str(s))
    out = [f"<!DOCTYPE html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width'><title>{esc(names[0])} and {esc(names[1])}</title><style>{STYLE}</style>",
           f"<header><h1>{esc(names[0])} and {esc(names[1])}</h1><p>{esc(summary)}. Crossed out: only in the older one. Underlined: only in the newer one.</p>{f'<p>{esc(note)}</p>' if note else ''}</header>"]
    for title, rows in parts:
        # Three rows around a change are shown, the others only counted.
        near, last = set(), len(rows)
        for k, r in enumerate(rows):
            if r[0] != "same":
                near.update(range(max(0, k - 3), min(last, k + 4)))
        table = bool(rows) and any(r[3] is not None and r[3] and isinstance(r[3][0], str) or r[4] is not None and r[4] and isinstance(r[4][0], str) for r in rows)
        wide = [max((len(r[s]) for r in rows if r[s]), default=1) for s in (3, 4)] if table else [1, 1]
        out.append((f"<h2>{esc(title)}</h2>" if title else "") + f"<div class='wide'><table class='{'sheet' if table else 'text' if any(r[1] or r[2] for r in rows) else 'text bare'}'><tr><th class='at'></th>" + (
            "".join(f"<th>{_letter(k)}</th>" for k in range(wide[0])) + "<th class='at mid'></th>" + "".join(f"<th>{_letter(k)}</th>" for k in range(wide[1])) if table else f"<th>{esc(names[0])}</th><th class='at mid'></th><th>{esc(names[1])}</th>") + "</tr>")
        skipped = 0
        for k, r in enumerate([*rows, None]):
            if r is not None and k not in near:
                skipped += 1
                continue
            if skipped:
                out.append(f"<tr class='skip'><td colspan='{sum(wide) + 2}'>{skipped} {'row' if table else 'line'}{'s' if skipped > 1 else ''} without a difference</td></tr>")
                skipped = 0
            if r is None:
                break
            kind, cells = r[0], []
            for s, (side, tag, tint) in enumerate(((r[3], "del", "gone"), (r[4], "ins", "new"))):
                look = f" class='{'moved' if kind == 'moved' else tint}'" if kind != "same" and side is not None else ""
                cells.append(f"<td class='at{' mid' if s else ''}'>{esc(r[1 + s])}</td>")
                if table:
                    marks = r[5 + s] if len(r) > 5 else set(range(wide[s])) if kind != "same" else set()
                    cells += [f"<td{(f" class='{tint}'" if len(r) > 5 and c in marks else look if len(r) < 6 else '')}>" + (f"<{tag}>{esc(side[c])}</{tag}>" if len(r) > 5 and c in marks and side[c] else esc(side[c]) if side and c < len(side) else "") + "</td>" for c in range(wide[s])] if side is not None else [f"<td colspan='{wide[s]}'></td>"]
                else:
                    cells.append(f"<td{look}>" + "".join(f"<{tag}>{esc(t)}</{tag}>" if what == "changed" and kind == "changed" else esc(t) for what, t in side or []) + "</td>")
            out.append("<tr>" + "".join(cells) + "</tr>")
        out.append("</table></div>")
    return "\n".join(out) + "</html>\n"
