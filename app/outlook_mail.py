"""Mails in Outlook's own format (.msg), turned into the same kind of message as an .eml file. Everything that looks at mails then
works for both: who wrote it, false links, attachments and their checksums.

A .msg file is a small file system (Compound File) with one stream for each property of the mail. Nothing in it is run or loaded."""
import datetime
import re
import struct
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser, Parser
from email.utils import format_datetime

MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
LARGEST = 200 << 20
DEEPEST = 5
MOST = 2000


class Damaged(ValueError):
    pass


# ---- The file system inside the file ----
class Store:
    """Folders and streams by name. A damaged or hostile file ends in Damaged and never in an endless loop."""

    def __init__(self, raw):
        if raw[:8] != MAGIC or len(raw) < 512:
            raise Damaged("This is no Outlook file.")
        self.raw = raw
        shift, small = struct.unpack_from("<HH", raw, 30)
        if shift not in (9, 12) or small != 6:
            raise Damaged("This Outlook file is damaged at its beginning.")
        self.size = 1 << shift
        self.sectors = len(raw) // self.size + 1
        first, _, self.least, mini, _, more, _ = struct.unpack_from("<7I", raw, 48)
        # Where the table of sectors itself lies: 109 places in the head, the rest in a chain.
        places, seen = list(struct.unpack_from("<109I", raw, 76)), set()
        while more < 0xFFFFFFFA and more not in seen:
            seen.add(more)
            row = struct.unpack(f"<{self.size // 4}I", self.sector(more).ljust(self.size, b"\xff"))
            places += row[:-1]
            more = row[-1]
        self.next = []
        for p in places:
            if p < 0xFFFFFFFA and len(self.next) <= self.sectors + self.size:
                self.next += struct.unpack(f"<{self.size // 4}I", self.sector(p).ljust(self.size, b"\xff"))
        self.small = struct.unpack(f"<{len(m) // 4}I", m) if (m := self.chain(mini)) else ()
        table = self.chain(first)
        self.rows = []
        for at in range(0, len(table) - 127, 128):
            long = struct.unpack_from("<H", table, at + 64)[0]
            kind = table[at + 66]
            left, right, child = struct.unpack_from("<3I", table, at + 68)
            start, size = struct.unpack_from("<II", table, at + 116)
            self.rows.append((table[at : at + max(0, min(long, 64) - 2)].decode("utf-16-le", "replace"), kind, left, right, child, start, size))
        if not self.rows or self.rows[0][1] != 5:
            raise Damaged("This Outlook file has no list of its parts, so it is damaged.")
        self.minis = self.chain(self.rows[0][5])

    def sector(self, n):
        at = (n + 1) * self.size
        return self.raw[at : at + self.size]

    def chain(self, n):
        out, count = [], 0
        while n < 0xFFFFFFFA:
            count += 1
            if n >= len(self.next) or count > self.sectors:
                raise Damaged("This Outlook file is damaged: one of its parts leads nowhere.")
            out.append(self.sector(n))
            n = self.next[n]
        return b"".join(out)

    def read(self, row):
        _, _, _, _, _, start, size = self.rows[row]
        if size >= self.least:
            return self.chain(start)[:size]
        out, n, count = [], start, 0
        while n < 0xFFFFFFFA and len(out) * 64 < size:
            count += 1
            if n >= len(self.small) or count > len(self.small):
                raise Damaged("This Outlook file is damaged: one of its parts leads nowhere.")
            out.append(self.minis[n * 64 : n * 64 + 64])
            n = self.small[n]
        return b"".join(out)[:size]

    def inside(self, folder):
        """Name and row of everything directly in a folder."""
        out, todo, seen = {}, [self.rows[folder][4]], set()
        while todo:
            n = todo.pop()
            if n >= len(self.rows) or n in seen:
                continue
            seen.add(n)
            name, kind, left, right = self.rows[n][:4]
            if kind in (1, 2):
                out[name.lower()] = n
            todo += [left, right]
        return out


# ---- The properties of a mail, a person or an attachment ----
def _codec(number):
    name = {65001: "utf-8", 1200: "utf-16-le", 20127: "cp1252", 28591: "cp1252", 28605: "iso8859-15", 50220: "iso2022_jp", 50221: "iso2022_jp", 51932: "euc_jp", 51949: "euc_kr", 54936: "gb18030", 20866: "koi8-r", 21866: "koi8-u"}.get(number, f"iso8859-{number - 28590}" if 28591 <= number <= 28605 else f"cp{number}")
    try:
        "".encode(name)
        return name
    except LookupError:
        return "cp1252"


class Things:
    def __init__(self, store, folder, head, codec=""):
        self.store, self.names, self.fixed = store, store.inside(folder), {}
        at = self.names.get("__properties_version1.0")
        body = store.read(at)[head:] if at is not None else b""
        for i in range(0, len(body) - 15, 16):
            kind, number = struct.unpack_from("<HH", body, i)
            self.fixed[number] = (kind, body[i + 8 : i + 16])
        page = self.number(0x3FFD) or self.number(0x3FDE)
        self.codec = codec or _codec(page or 1252)

    def number(self, key):
        kind, raw = self.fixed.get(key, (0, b""))
        return struct.unpack("<i", raw[:4])[0] if kind == 3 else (raw[0] != 0) if kind == 11 else None

    def time(self, key):
        kind, raw = self.fixed.get(key, (0, b""))
        ticks = struct.unpack("<Q", raw)[0] if kind == 0x40 else 0
        try:
            return datetime.datetime(1601, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(microseconds=ticks // 10) if ticks else None
        except OverflowError:
            return None

    def bytes(self, key):
        at = self.names.get(f"__substg1.0_{key:04x}0102")
        return self.store.read(at) if at is not None else None

    def text(self, *keys):
        for key in keys:
            at = self.names.get(f"__substg1.0_{key:04x}001f")
            if at is not None:
                said = self.store.read(at).decode("utf-16-le", "replace")
            else:
                at = self.names.get(f"__substg1.0_{key:04x}001e")
                said = self.store.read(at).decode(self.codec, "replace") if at is not None else ""
            said = said.rstrip("\0")
            if said.strip():
                return said
        return ""

    def folders(self, start):
        return [n for name, n in sorted(self.names.items()) if name.startswith(start) and self.store.rows[n][1] == 1][:MOST]


def _named(store, top):
    """Fields such as the place of a meeting have numbers that differ from file to file. This list tells them."""
    at, out = top.names.get("__nameid_version1.0"), {}
    if at is None:
        return out
    row = store.inside(at).get("__substg1.0_00030102")
    body = store.read(row) if row is not None else b""
    for i in range(0, len(body) - 7, 8):
        name, kind, number = struct.unpack_from("<IHH", body, i)
        if not kind & 1:
            out.setdefault(name, 0x8000 + number)
    return out


# ---- Text that Outlook keeps as packed rich text ----
PACKED = (b"{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0"
          b"\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx")


def unpacked(raw):
    """The rich text behind the property 1009 (MS-OXRTFCP)."""
    if len(raw) < 16:
        return b""
    size, full, kind = struct.unpack_from("<III", raw, 0)
    if kind == 0x414C454D:
        return raw[16 : 16 + full]
    if kind != 0x75465A4C:
        return b""
    ring, write = bytearray(PACKED.ljust(4096, b"\0")), len(PACKED)
    out, at, end = bytearray(), 16, min(len(raw), size + 4)
    while at < end and len(out) < min(full, 64 << 20):
        flags = raw[at]
        at += 1
        for bit in range(8):
            if flags >> bit & 1:
                if at + 1 >= end:
                    return bytes(out)
                pair = raw[at] << 8 | raw[at + 1]
                at += 2
                start, long = pair >> 4, (pair & 15) + 2
                if start == write:
                    return bytes(out[:full])
                part = []
                for i in range(long):
                    c = ring[(start + i) & 4095]
                    part.append(c)
                    ring[write] = c
                    write = write + 1 & 4095
                out += bytes(part)
            else:
                if at >= end:
                    return bytes(out)
                c = raw[at]
                at += 1
                out.append(c)
                ring[write] = c
                write = write + 1 & 4095
    return bytes(out[:full])


STEP = re.compile(rb"\\([a-zA-Z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|[\r\n]+|([^\\{}\r\n]+)")
APART = {b"fonttbl", b"colortbl", b"stylesheet", b"info", b"pict", b"header", b"footer", b"object", b"themedata", b"datastore"}


def written(rtf):
    """("html" or "plain", text) of rich text. Outlook hides the whole HTML of a mail in there (MS-OXRTFEX)."""
    page = b"\\fromhtml1" in rtf[:4000]
    code = re.search(rb"\\ansicpg(\d+)", rtf[:4000])
    codec, fonts, font = _codec(int(code[1]) if code else 1252), {}, None
    for m in re.finditer(rb"\{\\f(\d+)\b[^{}]*?\\fcharset(\d+)", rtf[:200000]):
        fonts[int(m[1])] = {128: "cp932", 129: "cp949", 134: "gb18030", 136: "cp950", 161: "cp1253", 162: "cp1254", 163: "cp1258", 177: "cp1255", 178: "cp1256", 186: "cp1257", 204: "cp1251", 222: "cp874", 238: "cp1250"}.get(int(m[2]))
    out, held, stack = [], bytearray(), []
    # quiet: a list of fonts and the like. tag: a piece of HTML. twin: what only programs without HTML show.
    quiet, tag, twin, star, skip, wide = False, False, False, False, 0, 1

    def flush():
        if held:
            out.append(held.decode(fonts.get(font) or codec, "replace"))
            held.clear()

    for m in STEP.finditer(rtf):
        word, number, hexed, sign, brace, plain = m.groups()
        if brace == b"{":
            flush()
            stack.append((quiet, tag, twin, font, wide))
            star = False
            continue
        if brace == b"}":
            flush()
            if stack:
                quiet, tag, twin, font, wide = stack.pop()
            star = False
            continue
        if sign == b"*":
            star = True
            continue
        if word:
            value = int(number) if number else None
            if star:
                star = False
                tag, quiet = (True, False) if word == b"htmltag" and page else (tag, True)
                continue
            if word in APART:
                quiet = True
            elif word == b"htmlrtf" and page:
                flush()
                twin = value != 0
            elif word == b"f":
                flush()
                font = value
            elif word == b"uc":
                wide = value or 0
            elif quiet or twin and not tag:
                pass
            elif word == b"u" and value is not None:
                flush()
                out.append(chr(value % 65536))
                skip = wide
            elif word in (b"par", b"line", b"row", b"sect", b"page"):
                flush()
                out.append("\n")
            elif word in (b"tab", b"cell"):
                flush()
                out.append(" | " if word == b"cell" else "\t")
            elif word in (b"lquote", b"rquote", b"ldblquote", b"rdblquote", b"bullet", b"endash", b"emdash", b"nbsp"):
                flush()
                out.append({b"lquote": "\u2018", b"rquote": "\u2019", b"ldblquote": "\u201c", b"rdblquote": "\u201d", b"bullet": "\u2022", b"endash": "\u2013", b"emdash": "\u2014"}.get(word, "\u00a0"))
            continue
        star = False
        if quiet or twin and not tag:
            continue
        if hexed:
            if skip:
                skip -= 1
            else:
                held.append(int(hexed, 16))
        elif sign:
            if sign in b"\\{}":
                held += sign
            elif sign == b"~":
                flush()
                out.append("\u00a0")
            elif sign == b"_":
                held += b"-"
        elif plain:
            held += plain[skip:]
            skip = max(0, skip - len(plain))
    flush()
    # Letters outside the first 65536, such as emoji, come as two halves.
    said = "".join(out).encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
    return "html" if page else "plain", said


# ---- One mail ----
def _line(s):
    return re.sub(r"[\s\x00-\x1f]+", " ", s).strip()


def _person(name, address):
    name, address = _line(name).strip("'\""), _line(address)
    # Inside a company Outlook writes the place in its own directory instead of an address.
    address = "" if address.startswith("/") else address
    if not address or address.lower() == name.lower():
        return address or name
    return ('"' + re.sub(r'(["\\])', r"\\\1", name) + '" ' if name else "") + f"<{address}>"


def _address(t, smtp, plain):
    return t.text(smtp) or t.text(plain)


KINDS = {"ipm.appointment": "appointment", "ipm.schedule.meeting.request": "invitation to a meeting", "ipm.schedule.meeting.canceled": "cancelled meeting", "ipm.schedule.meeting.resp.pos": "yes to a meeting",
         "ipm.schedule.meeting.resp.neg": "no to a meeting", "ipm.schedule.meeting.resp.tent": "maybe to a meeting", "ipm.contact": "contact", "ipm.task": "task", "ipm.stickynote": "note", "ipm.activity": "journal entry"}


def _facts(t, named, kind):
    """What a meeting or a contact holds beside its text."""
    rows = []

    def add(label, value):
        if value:
            rows.append(f"{label}: {value}")

    when = lambda v: v and v.strftime("%Y-%m-%d %H:%M UTC")
    if "meeting" in kind or "appointment" in kind:
        add("Begins", when(t.time(named.get(0x820D, 0)) or t.time(0x60)))
        add("Ends", when(t.time(named.get(0x820E, 0)) or t.time(0x61)))
        add("Place", _line(t.text(named.get(0x8208, 0))))
    if kind == "contact":
        for label, key in (("Name", 0x3001), ("Company", 0x3A16), ("Job", 0x3A17), ("Phone at work", 0x3A08), ("Mobile phone", 0x3A1C), ("Phone at home", 0x3A09), ("Birthday", 0x3A42)):
            add(label, when(t.time(key)) if key == 0x3A42 else _line(t.text(key)))
        for key in (0x8083, 0x8093, 0x80A3):
            add("Mail address", _line(t.text(named.get(key, 0))))
    if kind == "task":
        add("Due", when(t.time(named.get(0x8105, 0))))
    return rows


def _build(store, folder, head, named, deep, budget):
    budget[1] -= 1
    if budget[1] < 0:
        raise Damaged("This mail holds more than 500 other mails inside each other, so it is damaged or made to do harm.")
    t = Things(store, folder, head)
    sort = t.text(0x1A).lower()
    kind = next((KINDS[k] for k in sorted(KINDS, key=len, reverse=True) if sort.startswith(k)), "")
    way = t.text(0x7D)
    # The lines of the way the mail took are kept as they are. Only what describes the body is made anew.
    m = Parser(policy=policy.default, _class=EmailMessage).parsestr(re.sub(r"\r\n?", "\n", way).strip() + "\n\n", headersonly=True) if way else EmailMessage(policy=policy.default)
    m.set_payload(None)
    for k in {k for k, _ in m.raw_items() if k.lower().startswith("content-") or k.lower() == "mime-version"}:
        del m[k]
    head_lines, has = [], {k.lower() for k, _ in m.raw_items()}
    people = {1: [], 2: [], 3: []}
    for at in t.folders("__recip_version1.0"):
        p = Things(store, at, 8, t.codec)
        people.setdefault((p.number(0x0C15) or 1) & 15, []).append(_person(p.text(0x3001), _address(p, 0x39FE, 0x3003)))
    writer, sender = _person(t.text(0x42, 0x0C1A), _address(t, 0x5D02, 0x65) or _address(t, 0x5D01, 0x0C1F)), _person(t.text(0x0C1A), _address(t, 0x5D01, 0x0C1F))
    sent = t.time(0x39) or t.time(0x0E06)
    for key, value in (("From", writer), ("Sender", sender if sender != writer else ""), ("To", ", ".join(x for x in people[1] if x) or _line(t.text(0x0E04))), ("Cc", ", ".join(x for x in people[2] if x) or _line(t.text(0x0E03))), ("Bcc", ", ".join(x for x in people[3] if x) or _line(t.text(0x0E02))),
                       ("Date", format_datetime(sent) if sent else ""), ("Subject", _line(t.text(0x37))), ("Reply-To", _line(t.text(0x50)) if not way else ""), ("Message-ID", _line(t.text(0x1035)))):
        if value and key.lower() not in has:
            head_lines.append((key, value))
    for key, value in Parser(policy=policy.default).parsestr("".join(f"{k}: {v}\n" for k, v in head_lines) + "\n").raw_items():
        m._headers.append((key, value))

    plain, page = t.text(0x1000), None
    raw = t.bytes(0x1013)
    if raw:
        net = _codec(t.number(0x3FDE) or t.number(0x3FFD) or 0) if t.number(0x3FDE) or t.number(0x3FFD) else ""
        said = re.search(rb"(?i)<meta[^>]+charset\s*=\s*[\"']?([\w-]+)", raw[:4000])
        for name in (net, said[1].decode() if said else "", "utf-8", "cp1252"):
            try:
                page = raw.decode(name) if name else None
            except (LookupError, UnicodeDecodeError):
                page = None
            if page is not None:
                break
        else:
            page = raw.decode("cp1252", "replace")
    else:
        page = t.text(0x1013) or None
    if not page or not plain:
        what, said = written(unpacked(t.bytes(0x1009) or b"")) if t.bytes(0x1009) else ("", "")
        page = page or (said if what == "html" and said.strip() else None)
        plain = plain or (said.strip() if what == "plain" else "")
    facts = ([f"This is not a normal mail but: {kind}"] if kind else []) + _facts(t, named, kind)
    if facts:
        plain = "\n".join(facts) + ("\n\n" + plain if plain else "")
    clean = lambda s: s.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace").replace("\0", "")
    if plain or not page:
        m.set_content(clean(plain))
        if page:
            m.add_alternative(clean(page), subtype="html")
    else:
        m.set_content(clean(page), subtype="html")

    for at in t.folders("__attach_version1.0"):
        a = Things(store, at, 8, t.codec)
        name = _line(a.text(0x3707, 0x3704, 0x3001))
        inner, data = a.names.get("__substg1.0_3701000d"), a.bytes(0x3701)
        how = a.number(0x3705)
        if inner is not None and "__properties_version1.0" in store.inside(inner):
            if deep >= DEEPEST:
                m.add_attachment(b"", maintype="application", subtype="vnd.ms-outlook", filename=name or "mail.msg")
                continue
            m.add_attachment(_build(store, inner, 24, named, deep + 1, budget), filename=name or None)
            continue
        if inner is not None:
            # A drawing or a table of another program that lies in the mail as an object.
            parts = store.inside(inner)
            data = next((store.read(parts[k]) for k in ("contents", "package", "\x01ole10native") if k in parts), b"")
        if data is None:
            # Only a link to a file elsewhere came along.
            m.add_attachment(b"", maintype="application", subtype="octet-stream", filename=(name or _line(a.text(0x370D, 0x3708)) or "a file") + (" (only a link, not in this mail)" if how in (2, 4, 7) else " (empty)"))
            continue
        budget[0] -= len(data)
        if budget[0] < 0:
            raise Damaged("The attachments of this mail are larger than the file itself, so it is damaged or made to do harm.")
        if "smime" in sort and len(t.folders("__attach_version1.0")) == 1:
            signed = _signed(m, data, "multipartsigned" in sort)
            if signed is not None:
                return signed
        main, _, sub = (a.text(0x370E).strip().lower() if re.fullmatch(r"\s*[\w.+-]+/[\w.+-]+\s*", a.text(0x370E)) else "application/octet-stream").partition("/")
        if main in ("multipart", "message"):
            main, sub = "application", "octet-stream"
        m.add_attachment(data, maintype=main, subtype=sub, filename=name or None, cid=f"<{_line(a.text(0x3712))}>" if re.fullmatch(r"[^\s<>]{1,200}", _line(a.text(0x3712))) else None)
    return m


def _signed(m, data, opened):
    """A signed mail lies in Outlook's file as one attachment that holds the whole mail."""
    if not opened or not re.match(rb"(?i)\s*(?:content-type|mime-version|content-)", data[:200]):
        return None
    whole = BytesParser(policy=policy.default).parsebytes(data)
    if not whole.is_multipart():
        return None
    for k, v in m.raw_items():
        if not k.lower().startswith("content-") and k.lower() != "mime-version":
            whole._headers.insert(0, (k, v))
    return whole


def parse(raw):
    """An EmailMessage for the bytes of a .msg file."""
    if len(raw) > LARGEST:
        raise Damaged("This mail is larger than 200 MB, which is too much to open here.")
    try:
        store = Store(raw)
        top = Things(store, 0, 32)
        if not any(n.startswith(("__substg1.0_", "__properties")) for n in top.names):
            raise Damaged("This file has the form of an old Office file but holds no mail.")
        return _build(store, 0, 32, _named(store, top), 0, [2 * len(raw) + (1 << 20), 501])
    except (struct.error, IndexError, RecursionError) as e:
        raise Damaged("This Outlook file is damaged and cannot be read.") from e
