"""Text of mails, OpenDocument files, e-books, rich text, old Excel files, and what is inside archives and databases."""
import hashlib
import html
import os
import re
import zipfile
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit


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


def _host(url):
    """The computer that an address leads to."""
    url = re.sub(r"(?i)^mailto:", "", url.strip())
    try:
        host = (urlsplit(url if "//" in url else "//" + url).hostname or "").removeprefix("www.").rstrip(".,;:!?")
    except ValueError:
        return ""
    try:
        # A name with umlauts is shown one way and stands in the address in another.
        return host.encode("idna").decode()
    except UnicodeError:
        return host


def led(shown, url):
    """One line for a link: the text that people see and the address behind it."""
    shown = re.sub(r"\s+", " ", re.sub("[\u00ad\u200b-\u200d\u2060\ufeff]", "", shown)).strip()
    url = re.sub(r"\s+", "", url)
    # Outlook in companies puts its own address before every link. The real one stands inside.
    safe = re.match(r"(?i)https://[\w.-]+\.safelinks\.protection\.outlook\.com/[^#]*?[?&]url=([^&#]+)", url)
    url = unquote(safe[1]) if safe else url
    at = re.search(r"(?i)(?:https?://|mailto:|\bwww\.)[^\s<>()\"']+", shown) or re.match(r"[\w.@-]+\.[^\W\d_]{2,}(?:[/:?#]\S*)?$", shown)
    # "invoice.pdf" is the name of a file and no address.
    says = _host(at[0]) if at and not re.fullmatch(r"(?i)[^/@]+\.(?:pdf|docx?|xlsx?|pptx?|html?|txt|csv|zip|exe|png|jpe?g|eml|js|md|py|sh|ts|json|ya?ml|xml|css|log|rtf|od[tsp])", at[0]) else ""
    real = _host(url)
    false = says and says != real and not says.endswith("." + real) and not real.endswith("." + says)
    cut = lambda t, n: t if len(t) <= n else f"{t[:n]}... ({len(t) - n} more characters)"
    return f"{cut(shown, 200) or '(no text)'} -> {cut(url, 500)}" + (f"  [shows {says}, leads to {real or 'something else'}]" if false else "") + ("  [through Microsoft Safe Links]" if safe else "")


class _Targets(HTMLParser):
    """Where a page leads to, sends to and loads from. Nothing of it is opened."""

    def __init__(self):
        super().__init__()
        self.links, self.forms, self.loads, self.base, self.at = [], [], [], "", None

    def to(self, url):
        try:
            return urljoin(self.base, url.strip())
        except ValueError:
            return url

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "base":
            self.base = a.get("href", "")
        if tag in ("a", "area") and a.get("href") and not a["href"].startswith("#"):
            row = ["", self.to(a["href"])]
            self.links.append(row)
            self.at = row if tag == "a" else None
        if tag == "meta" and (url := re.search(r"(?i)\burl\s*=\s*['\"]?([^'\"]+)", a.get("content", ""))):
            self.links.append(["(opens by itself)", self.to(url[1])])
        if a.get("action") or a.get("formaction"):
            self.forms.append(self.to(a.get("formaction") or a["action"]))
        src = self.to(a.get("src") or a.get("background") or "")
        if re.match(r"(?i)(?:https?:)?//", src):
            self.loads.append(src)
        if tag == "img" and self.at:
            self.at[0] += f" [picture {a.get('alt', '')}".rstrip() + "] "

    def handle_endtag(self, tag):
        if tag == "a":
            self.at = None

    def handle_data(self, data):
        if self.at:
            self.at[0] += data


def _targets(text, name, most):
    """The links, forms and outside pictures of an HTML part as lines, and how many links show a false address."""
    seen = _Targets()
    try:
        seen.feed(text)
        seen.close()
        rows = []
    except Exception:
        rows = ["This HTML is damaged, so there may be more links than these."]
    of = f" in {name}" if name else ""
    links = list(dict.fromkeys(led(*x) for x in seen.links))
    for head, found in ((f"Links{of} (shown text -> real address):", links), (f"The form{of} sends what is typed to: ", list(dict.fromkeys(seen.forms))), (f"Loaded from outside{of}: ", list(dict.fromkeys(seen.loads)))):
        # The ones with a false address come first, so that none of them is cut off.
        found.sort(key=lambda x: "  [shows " not in x)
        if found:
            rest = [f"and {len(found) - most} more, not shown here"] if len(found) > most else []
            rows.append(head + ("\n" if head.endswith(":") else "") + ("\n" if head.endswith(":") else ", ").join(found[:most] + rest))
    return rows, sum("  [shows " in x for x in links)


# First who wrote to whom, then what shows where a mail really came from.
WHO = ("From", "Sender", "To", "Cc", "Bcc", "Date", "Subject", "Reply-To")
WAY = ("Return-Path", "Message-ID", "Authentication-Results", "Received-SPF", "X-Originating-IP", "Received")


# Up to so many mails of an archive are shown with their way and checksums. In a large one that would bury the mails.
SMALL_BOX = 25


def _heads(m, keys):
    rows = []
    for k in keys:
        try:
            values = [str(v) for v in m.get_all(k, [])]
        except Exception:
            # Python fails on some broken headers. Then the raw one is shown.
            values = [str(v) for n, v in m.raw_items() if n.lower() == k.lower()]
        rows += [f"{k}: " + re.sub(r"\s+", " ", v).strip() for v in values if v]
    return rows


def _leaves(m):
    if m.is_multipart() and m.get_content_maintype() != "message":
        for p in m.get_payload():
            yield from _leaves(p)
    else:
        yield m


def _words(part):
    try:
        said = part.get_content()
        return said if isinstance(said, str) else said.decode("utf-8", "replace")
    except (LookupError, UnicodeError):
        return (part.get_payload(decode=True) or b"").decode("utf-8", "replace")


def _outlook(data):
    """An Outlook mail that is attached to another mail. None when it is something else or damaged: then it is only named."""
    import outlook_mail

    try:
        return outlook_mail.parse(data)
    except outlook_mail.Damaged:
        return None


def _message(m, full=True, deep=0):
    known = (*WHO, *WAY) if full else WHO
    rows = _heads(m, known)
    rest = {}
    for k, _ in m.raw_items():
        if k.lower() not in {x.lower() for x in known} and not re.match(r"(?i)content-|mime-version$", k):
            rest[k] = rest.get(k, 0) + 1
    if rest:
        rows.append("Other headers, not shown here: " + ", ".join(k + (f" ({n})" if n > 1 else "") for k, n in rest.items()))
    body = m.get_body(preferencelist=("plain", "html"))
    said, more, below, false = "", [], [], 0
    if body is not None:
        said = _words(body)
        if body.get_content_type() == "text/html":
            said = page(said)
    elif m.get_content_maintype() == "multipart" and not m.is_multipart():
        said = str(m.get_payload() or "")
    added, sums = [], []
    for p in _leaves(m):
        kind, name = p.get_content_type(), p.get_filename()
        if kind == "text/html" or (name or "").lower().endswith((".htm", ".html")):
            raw = _words(p)
            found, n = _targets(raw, name, 100 if full else 10)
            more += found
            false += n
            if p is not body and not name and not p.is_attachment():
                # Most mail programs show the HTML part, so a harmless plain text must not hide it.
                own, plain = page(raw), set(re.findall(r"\w+", said.lower()))
                new = dict.fromkeys(re.findall(r"\w+", own.lower()))
                only = [w for w in new if w not in plain]
                if len(only) > max(3, len(new) * 0.2):
                    below.append("The HTML part of this mail, which most mail programs show, says something else:\n" + own)
                else:
                    rows.append("This mail also has an HTML version with nearly the same words." + (f" Only there: {', '.join(only[:60])}" + (f" and {len(only) - 60} more" if len(only) > 60 else "") if only else ""))
                continue
        if p is body or p.get_content_maintype() == "multipart":
            continue
        data = p.get_payload(decode=True)
        inner = p.get_payload(0) if kind == "message/rfc822" and p.is_multipart() else BytesParser(policy=policy.default).parsebytes(data) if data and (name or "").lower().endswith(".eml") else _outlook(data) if data and (name or "").lower().endswith(".msg") else None
        if inner is not None and not inner.keys() and p["Content-Transfer-Encoding"]:
            # Some mail programs pack an attached mail as base64, which Python leaves as it is.
            inner["Content-Transfer-Encoding"] = p["Content-Transfer-Encoding"]
            inner = BytesParser(policy=policy.default).parsebytes(inner.get_payload(decode=True) or b"")
        about = [kind] + ([_size(len(data))] if data is not None else []) + ([] if inner is None else ["shown below" if deep < 3 else "not opened, too many mails inside each other"])
        added.append(f"{name or 'without a name'} ({', '.join(about)})")
        if data:
            sums.append(f"{name or 'without a name'} {hashlib.sha256(data).hexdigest()}")
        if inner is not None and deep < 3:
            below.append(f"--- Mail inside this mail{': ' + name if name else ''} ---\n" + _message(inner, full, deep + 1))
    if added:
        rows.append("Attachments: " + ", ".join(added))
    if sums and full:
        rows.append("SHA-256: " + ", ".join(sums))
    if false:
        rows.append(f"Careful: {false} link{'s show' if false > 1 else ' shows'} one address and lead{'' if false > 1 else 's'} to another. That is a common sign of a fake mail, but newsletters that count clicks do it too. See Links below.")
    return "\n\n".join(x for x in ["\n".join(rows), said.strip(), *more, *below] if x)


def mail(path):
    with open(path, "rb") as f:
        return [["text", _message(BytesParser(policy=policy.default).parse(f))]]


def outlook(path):
    with open(path, "rb") as f:
        raw = f.read()
    # Robots and other programs call plain text files .msg too.
    if raw[:4] != b"\xd0\xcf\x11\xe0":
        return [["text", raw.decode("utf-8-sig", "replace")]]
    import outlook_mail

    try:
        m = outlook_mail.parse(raw)
    except outlook_mail.Damaged as e:
        raise ValueError(f"{e} If Outlook can still open it, choose File, Save as there and save it once more. Nothing in this mail was checked.") from e
    # Outlook keeps the way of a mail only when it came from outside. Without it, nobody can tell a fake sender from the file.
    said = "" if m["Received"] else "This Outlook file holds no record of the way the mail took. That is normal for sent, internal and unsent mails. It also means that the sender cannot be checked here.\n\n"
    return [["text", said + _message(m)]]


def mails(path):
    import mailbox

    parse = BytesParser(policy=policy.default)
    box = mailbox.mbox(path, create=False)
    try:
        return [[f"mail {i}", _message(parse.parsebytes(box.get_bytes(k)), len(box) <= SMALL_BOX)] for i, k in enumerate(box.keys(), 1) if i <= 5000]
    finally:
        box.close()


def encoded(path):
    """True when the words of a mail cannot be seen in the raw file."""
    with open(path, "rb") as f:
        if path.lower().endswith(".msg"):
            return f.read(4) == b"\xd0\xcf\x11\xe0"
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
        # Small texts are shown at once, notes before tables, calendars and settings. Of the others only the name is known, and that is said.
        room, names = 6000, []
        note = lambda i: re.search(r"(?i)(?:^|/)readme[^/]*$|\.(?:txt|md)$", i.filename)
        for i in sorted(files, key=lambda i: not note(i)):
            said = b"\0"
            if not locked and i.file_size <= min(room, 3000) and (note(i) or re.search(r"(?i)\.(?:csv|tsv|jsonl?|ndjson|ics|vcf|eml|log|xml|ya?ml|ini|toml|html?)$", i.filename)):
                try:
                    said = z.read(i)
                except Exception:  # One broken file does not hide the others.
                    pass
            if b"\0" in said:
                names.append(i.filename)
                continue
            out.append([i.filename, said.decode("utf-8-sig", "replace").strip()])
            room -= len(said)
        if names:
            more = f" and {len(names) - 12} more" if len(names) > 12 else ""
            out[0][1] += f" Only the names of these are shown, and nobody has looked into them yet: {', '.join(names[:12])}{more}. Do that before you say what stands in them, or that something is not in this archive."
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


READ = {".eml": mail, ".mbox": mails, ".msg": outlook, ".odt": opened, ".ods": opened, ".odp": opened, ".epub": book, ".rtf": rich, ".xls": old_sheets,
        ".zip": archive, ".db": database, ".sqlite": database, ".sqlite3": database, ".db3": database, ".parquet": columns}
# A database changes while its file looks the same for a moment, and opening these is fast.
FRESH = {".db", ".sqlite", ".sqlite3", ".db3", ".zip", ".parquet"}
SEARCHED = (".eml", ".mbox", ".msg", ".odt", ".ods", ".odp", ".epub", ".rtf", ".xls")
