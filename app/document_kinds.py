"""Text of mails, OpenDocument files, e-books, rich text, old Excel files, and what is inside archives and databases."""
import html
import os
import re
import zipfile
from email import policy
from email.parser import BytesParser


def _size(n):
    return f"{n} bytes" if n < 1024 else f"{n / 1024:.0f} KB" if n < 1 << 20 else f"{n / (1 << 20):.1f} MB"


def page(text):
    """The words of an HTML page, with table rows as lines."""
    text = re.sub(r"(?is)<(script|style|head)\b.*?</\1>", " ", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"(?i)</t[dh]>\s*(?=<t[dh])", " | ", text)
    text = re.sub(r"(?i)<br\s*/?>|</(?:p|div|tr|li|h[1-6]|table|section|title|blockquote)>", "\n", text)
    lines = [re.sub(r"[ \t]+", " ", x).strip() for x in html.unescape(re.sub(r"<[^>]+>", "", text)).splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _message(m):
    rows = [f"{k}: {m[k]}" for k in ("From", "To", "Cc", "Date", "Subject", "Reply-To") if m[k]]
    body = m.get_body(preferencelist=("plain", "html"))
    said = ""
    if body is not None:
        try:
            said = body.get_content()
        except (LookupError, UnicodeError):
            said = (body.get_payload(decode=True) or b"").decode("utf-8", "replace")
        if body.get_content_type() == "text/html":
            said = page(said)
    added = []
    for a in m.iter_attachments():
        data = a.get_payload(decode=True) or b""
        added.append(f"{a.get_filename() or 'without a name'} ({a.get_content_type()}, {_size(len(data))})")
    if added:
        rows.append("Attachments: " + ", ".join(added))
    return "\n".join(rows) + "\n\n" + said.strip()


def mail(path):
    with open(path, "rb") as f:
        return [["text", _message(BytesParser(policy=policy.default).parse(f))]]


def mails(path):
    import mailbox

    parse = BytesParser(policy=policy.default)
    box = mailbox.mbox(path, create=False)
    try:
        return [[f"mail {i}", _message(parse.parsebytes(box.get_bytes(k)))] for i, k in enumerate(box.keys(), 1) if i <= 5000]
    finally:
        box.close()


def encoded(path):
    """True when the words of a mail cannot be seen in the raw file."""
    with open(path, "rb") as f:
        return bool(re.search(rb"(?im)^content-transfer-encoding:\s*(?:base64|quoted-printable)", f.read(1 << 20)))


def _open_text(xml):
    """Paragraphs, headings and table rows of an OpenDocument part."""
    def cells(m):
        out = []
        for c in re.finditer(r"<table:(?:covered-)?table-cell\b([^>]*?)(?:/>|>(.*?)</table:(?:covered-)?table-cell>)", m[1], re.S):
            times = re.search(r'number-columns-repeated="(\d+)"', c[1])
            value = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"</text:p>", " ", c[2] or "")))).strip()
            out += [value] * min(int(times[1]) if times else 1, 200 if value else 40)
        while out and not out[-1]:
            out.pop()
        return "\n" + " | ".join(out) + "\n" if out else "\n"

    xml = re.sub(r"<office:annotation\b.*?</office:annotation>", "", xml, flags=re.S)
    xml = re.sub(r"<text:(?:tab|s|line-break)\b[^>]*/>", " ", xml)
    xml = re.sub(r"<table:table-row\b[^>]*?(?<!/)>(.*?)</table:table-row>", cells, xml, flags=re.S)
    xml = re.sub(r'<text:h\b[^>]*outline-level="(\d)"[^>]*>', lambda m: "\n" + "#" * int(m[1]) + " ", xml)
    text = html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"</text:(?:p|h)>", "\n", xml)))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(x.strip() for x in text.splitlines())).strip()


def opened(path):
    with zipfile.ZipFile(path) as z:
        xml = z.read("content.xml").decode("utf-8", "replace")
    body = xml[xml.find("<office:body") :]
    named = {".ods": ("table:table", "sheet"), ".odp": ("draw:page", "slide")}.get(os.path.splitext(path)[1].lower())
    if not named:
        return [["text", _open_text(body)]]
    tag, word = named
    out = []
    for i, m in enumerate(re.finditer(rf"<{tag}\b([^>]*)>(.*?)</{tag}>", body, re.S), 1):
        name = re.search(r'table:name="([^"]*)"', m[1])
        out.append([f"sheet {html.unescape(name[1])}" if word == "sheet" and name else f"{word} {i}", _open_text(m[2])])
    return out or [["text", _open_text(body)]]


def book(path):
    import posixpath
    from urllib.parse import unquote

    with zipfile.ZipFile(path) as z:
        root = re.search(r'full-path="([^"]+)"', z.read("META-INF/container.xml").decode("utf-8", "replace"))[1]
        opf = z.read(root).decode("utf-8", "replace")
        items = {}
        for tag in re.findall(r"<(?:\w+:)?item\b[^>]*>", opf):
            a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
            items[a.get("id")] = a.get("href", "")
        out = []
        for ref in re.findall(r'<(?:\w+:)?itemref\b[^>]*idref="([^"]+)"', opf):
            name = posixpath.normpath(posixpath.join(posixpath.dirname(root), unquote(items.get(ref, ""))))
            if name in z.namelist():
                said = page(z.read(name).decode("utf-8", "replace"))
                if said:
                    out.append([f"part {len(out) + 1}", said])
        return out


def headed(rows):
    """Marks the headings of a text whose author only made them bigger or bold. rows: [text, level or 0, size, bold]"""
    weight = {}
    for said, _, size, _ in rows:
        weight[size] = weight.get(size, 0) + len(said)
    usual = max(weight, key=weight.get) if weight else 0
    thick = sum(len(r[0]) for r in rows if r[3]) > sum(len(r[0]) for r in rows) / 2
    big = sorted({r[2] for r in rows if usual and r[2] >= usual * 1.15}, reverse=True)
    out = []
    for said, level, size, bold in rows:
        short = 1 < len(said) <= 120 and "\n" not in said and " | " not in said and re.search(r"[^\W_]", said)
        if not level and short and size in big:
            level = big.index(size) + 1
        elif not level and short and bold and not thick and said[-1] not in ".,;:" and len(rows) > 2:
            level = len(big) + 1
        out.append("#" * min(level, 6) + " " + said if level and said and not said.startswith("#") else said)
    return out


def rich(path):
    with open(path, "rb") as f:
        raw = f.read().decode("latin-1")
    code = re.search(r"\\ansicpg(\d+)", raw)
    code = "cp" + (code[1] if code and code[1] != "0" else "1252")
    out, stack, quiet, skip = [], [], False, 0
    # What the text looks like now: heading level of the paragraph, size and bold. Each paragraph is kept with it.
    look, rows, first = {"level": 0, "size": 24, "bold": False}, [], None

    def close():
        nonlocal first
        said = re.sub(r"(?: \| )+$", "", "".join(out)).strip()
        seen = first or look
        rows.append([said, seen["level"], seen["size"], seen["bold"]])
        out.clear()
        first = None

    for m in re.finditer(r"\\([a-z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|[\r\n]+|([^\\{}\r\n]+)", raw):
        word, number, hexed, sign, brace, plain = m[1], m[2], m[3], m[4], m[5], m[6]
        if brace == "{":
            stack.append((quiet, dict(look)))
        elif brace == "}":
            quiet, look = stack.pop() if stack else (False, look)
        elif sign == "*" or word in ("fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "object", "themedata", "datastore"):
            quiet = True
        elif quiet:
            continue
        elif word in ("par", "row", "sect", "page"):
            close()
        elif word == "line":
            out.append("\n")
        elif word == "pard":
            look["level"] = 0
        elif word == "plain":
            look.update(size=24, bold=False)
        elif word == "outlinelevel":
            look["level"] = int(number or 0) + 1 if int(number or 0) < 9 else 0
        elif word == "fs":
            look["size"] = int(number or 24)
        elif word == "b":
            look["bold"] = number != "0"
        elif word in ("tab", "cell"):
            out.append(" | " if word == "cell" else "\t")
        elif word == "u":
            out.append(chr(int(number) % 65536))
            skip = 1
        elif hexed:
            if skip:
                skip -= 1
            else:
                try:
                    out.append(bytes([int(hexed, 16)]).decode(code, "replace"))
                except LookupError:
                    out.append(chr(int(hexed, 16)))
        elif sign in ("~", "{", "}", "\\"):
            out.append(" " if sign == "~" else sign)
        elif plain:
            if plain.strip():
                first = dict(first, bold=first["bold"] and look["bold"], size=min(first["size"], look["size"])) if first else dict(look)
            out.append(plain[skip:])
            skip = 0
    close()
    text = "\n".join(headed(rows)).encode("utf-16", "surrogatepass").decode("utf-16", "replace")
    return [["text", re.sub(r"\n{3,}", "\n\n", re.sub(r"(?: \| )+\n", "\n", text)).strip()]]


def old_sheets(path):
    import xlrd

    book = xlrd.open_workbook(path)
    out = []
    for s in book.sheets():
        rows = []
        for n in range(min(s.nrows, 20000)):
            cells = []
            for c in s.row(n):
                if c.ctype == xlrd.XL_CELL_DATE:
                    cells.append(str(xlrd.xldate_as_datetime(c.value, book.datemode)).replace(" 00:00:00", ""))
                elif c.ctype == xlrd.XL_CELL_NUMBER:
                    cells.append(f"{c.value:.15g}")
                elif str(c.value).strip():
                    cells.append(str(c.value))
            if cells:
                rows.append(f"row {n + 1}: " + " | ".join(cells))
        out.append([f"sheet {s.name}", "\n".join(rows)])
    return out


def archive(path):
    with zipfile.ZipFile(path) as z:
        files = [i for i in z.infolist() if not i.is_dir()]
        rows = [f"{i.filename} ({_size(i.file_size)})" for i in files[:1000]]
        if len(files) > 1000:
            rows.append(f"and {len(files) - 1000} more")
        locked = any(i.flag_bits & 1 for i in files)
        head = f"Archive with {len(files)} file{'s' if len(files) != 1 else ''}" + (", locked with a password" if locked else "") + ":"
        how = "To use what is inside, extract it with run_python (zipfile, extractall) into a work or result folder, not beside the archive. Databases and Office files inside can only be opened after that."
        out = [["contents", "\n".join([head, *rows, "", how])]]
        room = 6000
        for i in files:
            if locked or i.file_size > min(room, 3000) or not re.search(r"(?i)(?:^|/)readme[^/]*$|\.(?:txt|md)$", i.filename):
                continue
            said = z.read(i)
            if b"\0" not in said:
                out.append([i.filename, said.decode("utf-8-sig", "replace").strip()])
                room -= len(said)
        return out


def _rows(names, rows):
    cut = lambda v: "NULL" if v is None else f"({len(v)} bytes)" if isinstance(v, bytes) else re.sub(r"\s+", " ", str(v))[:80]
    return " | ".join(names) + "".join("\n" + " | ".join(cut(v) for v in r) for r in rows)


def database(path):
    import sqlite3
    from pathlib import Path

    db = sqlite3.connect(Path(os.path.abspath(path)).as_uri() + "?mode=ro", uri=True, timeout=3)
    try:
        names = db.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name").fetchall()
        how = f"To calculate with it use run_python with sqlite3.connect(r'{path}')."
        out = [["contents", f"SQLite database with {len(names)} table{'s' if len(names) != 1 else ''}: {', '.join(n for n, _ in names) or 'none'}. The first rows of each are below. {how}"]]
        for name, kind in names[:60]:
            quoted = '"' + name.replace('"', '""') + '"'
            try:
                cols = [f"{c[1]} {c[2]}".strip() for c in db.execute(f"PRAGMA table_info({quoted})")]
                count = db.execute(f"SELECT count(*) FROM {quoted}").fetchone()[0]
                out.append([f"{kind} {name}", f"{count} rows. Columns: {', '.join(cols)}\n" + _rows([c.split(' ')[0] for c in cols], db.execute(f"SELECT * FROM {quoted} LIMIT 5"))])
            except sqlite3.Error as e:
                out.append([f"{kind} {name}", f"cannot be read: {e}"])
        return out
    finally:
        db.close()


def columns(path):
    import duckdb

    q = "read_parquet('" + path.replace("'", "''") + "')"
    db = duckdb.connect()
    try:
        cols = [(r[0], r[1]) for r in db.execute(f"DESCRIBE SELECT * FROM {q}").fetchall()]
        count = db.execute(f"SELECT count(*) FROM {q}").fetchone()[0]
        return [["contents", f"Parquet table with {count} rows. Columns: {', '.join(f'{a} {b}' for a, b in cols)}. To calculate with it use doc_analytics sql_query or duckdb.\nThe first rows:\n" + _rows([c[0] for c in cols], db.execute(f"SELECT * FROM {q} LIMIT 8").fetchall())]]
    finally:
        db.close()


READ = {".eml": mail, ".mbox": mails, ".odt": opened, ".ods": opened, ".odp": opened, ".epub": book, ".rtf": rich, ".xls": old_sheets,
        ".zip": archive, ".db": database, ".sqlite": database, ".sqlite3": database, ".db3": database, ".parquet": columns}
# A database changes while its file looks the same for a moment, and opening these is fast.
FRESH = {".db", ".sqlite", ".sqlite3", ".db3", ".zip", ".parquet"}
SEARCHED = (".eml", ".mbox", ".odt", ".ods", ".odp", ".epub", ".rtf", ".xls")
