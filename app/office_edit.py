"""Changes a Word, Excel or PowerPoint file by its text, the way a plain text file is changed.

The reader shows such a file as lines. A model that wants to change something sends back the lines as they should be.
Here the difference between both texts is carried over to the file itself: only the parts that changed are touched, and
everything else (look, charts, pictures, macros, other sheets) stays byte for byte as it was. When a row of a sheet is
added or taken out, the formulas, charts, names and ranges of the whole workbook move along.
"""
import copy
import difflib
import json
import os
import posixpath
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import document_search as reader  # noqa: E402
from lxml import etree  # noqa: E402

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
SPACE = "{http://www.w3.org/XML/1998/namespace}space"
MARK = re.compile(r"^\[((?:sheet|slide) .+|text)\]$")
SEEN = re.compile(r"(?m)^\[pictures? [^\]\n]+, (?:read from the picture|not read|without text)\]$")


class No(Exception):
    """Why nothing was changed."""


def local(e):
    return etree.QName(e).localname if isinstance(e.tag, str) else ""


def flat(s):
    return re.sub(r"\s+", " ", s).strip()


class Package:
    """The parts of the file. A part that was not opened is written back exactly as it was."""

    def __init__(self, path):
        self.path = path
        with zipfile.ZipFile(path) as z:
            self.items = [(i, z.read(i.filename)) for i in z.infolist()]
        self.names = {i.filename: n for n, (i, _) in enumerate(self.items)}
        self.trees, self.gone = {}, set()

    def raw(self, name):
        return self.items[self.names[name]][1]

    def tree(self, name):
        if name not in self.trees:
            self.trees[name] = etree.fromstring(self.raw(name), etree.XMLParser(resolve_entities=False, huge_tree=True))
        return self.trees[name]

    def rels(self, name):
        """[(id, kind, part)] of one part."""
        at = posixpath.join(posixpath.dirname(name), "_rels", posixpath.basename(name) + ".rels")
        if at not in self.names:
            return []
        return [(r.get("Id"), r.get("Type", "").rsplit("/", 1)[-1], posixpath.normpath(posixpath.join(posixpath.dirname(name), r.get("Target"))) if not r.get("Target").startswith("/") else r.get("Target")[1:]) for r in self.tree(at) if r.get("TargetMode") != "External"]

    def save(self):
        kept = f"{self.path}.{os.getpid()}.tmp"
        try:
            with zipfile.ZipFile(kept, "w", zipfile.ZIP_DEFLATED) as z:
                for info, data in self.items:
                    if info.filename in self.gone:
                        continue
                    tree = self.trees.get(info.filename)
                    z.writestr(info, data if tree is None else etree.tostring(tree, xml_declaration=True, encoding="UTF-8", standalone=True))
            os.replace(kept, self.path)
        except PermissionError:
            raise No(f"{os.path.basename(self.path)} is open in another program, so it cannot be saved. Nothing was changed. Ask the person to close it there.")
        finally:
            if os.path.exists(kept):
                os.remove(kept)


# ---------------------------------------------------------------- which line became which


def alike(a, b):
    a, b = re.sub(r"^#+ ", "", a), re.sub(r"^#+ ", "", b)
    first = lambda s: s.split(" | ")[0].strip().lower()
    if " | " in a + b and first(a) and first(a) == first(b):
        return 1.0
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def pairs(old, new):
    """[(place in old or None, place in new or None)] in order. A line that only changed keeps its partner."""
    out = []
    for kind, a, b, c, d in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if kind == "equal":
            out += zip(range(a, b), range(c, d))
        elif b - a == d - c:
            out += zip(range(a, b), range(c, d))
        elif (b - a) * (d - c) > 40000:
            raise No("Too many lines changed at once. Change one part after the other.")
        else:
            n, m = b - a, d - c
            best = [[0.0] * (m + 1) for _ in range(n + 1)]
            like = [[alike(old[a + i], new[c + j]) for j in range(m)] for i in range(n)]
            for i in range(n - 1, -1, -1):
                for j in range(m - 1, -1, -1):
                    best[i][j] = max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + like[i][j] if like[i][j] >= 0.45 else 0)
            i = j = 0
            while i < n or j < m:
                if i < n and j < m and like[i][j] >= 0.45 and best[i][j] == best[i + 1][j + 1] + like[i][j]:
                    out.append((a + i, c + j))
                    i, j = i + 1, j + 1
                elif j < m and (i == n or best[i][j] == best[i][j + 1]):
                    out.append((None, c + j))
                    j += 1
                else:
                    out.append((a + i, None))
                    i += 1
    return out


IN_PICTURE = "This text stands in a picture of the file, and edit cannot change a picture. Nothing was changed. New lines belong above the first line that begins with [picture."


def apart(text):
    """The text of a Word file, and what was read from its pictures."""
    m = SEEN.search(text)
    return (text[: m.start()].rstrip(), text[m.start() :]) if m else (text, "")


def split(text):
    """{part of the document: its lines}. Notes of the reader itself are no content."""
    out, at = {}, "text"
    for line in text.replace("\r\n", "\n").split("\n"):
        m = MARK.match(line.strip())
        if m:
            at = m[1]
            out.setdefault(at, [])
        elif line.strip() and not re.match(r"\s*\[(?:This is the text taken out of|Careful: these sheets)|\s*formulas: [A-Z]+\d+ =", line):
            out.setdefault(at, []).append(line.strip())
    return out


def bare(line):
    return flat(re.sub(r"^\s*(?:\d+: )?row \d+: ", "", line)).lower()


DOT = re.compile(r"^\s*(?:[-*•‣▪–]|\d+[.)])\s+")


def slides_of(lines):
    """[(slide 3, places of its lines)]. What is said beside a slide belongs to it, too."""
    out = []
    for i, x in enumerate(lines):
        m = re.fullmatch(r"\s*\[(slide \d+)\]\s*", x)
        if m:
            out.append((m[1], []))
        elif out and x.strip():
            out[-1][1].append(i)
    return out


# Marks before a line of a slide: it came in behind the one above, and here one went out.
MORE, GONE = "\x01", "\x02"


def partners(old, new):
    """pairs() for paragraphs. A paragraph with all new words still takes the place, and the look, of the one that it replaces."""
    if any(x[:1] in (MORE, GONE) for x in new):
        out, i = [], 0
        for j, x in enumerate(new):
            out.append((None, j) if x.startswith(MORE) else (i, None) if x == GONE else (i, j))
            i += not x.startswith(MORE)
        return out
    kind = lambda x: (len(re.match(r"#*(?= )|", x)[0]), x.count(" | "))
    out, run = [], []
    for step in pairs(old, new) + [(0, 0)]:
        if None in step:
            run.append(step)
            continue
        gone, came = [i for i, j in run if j is None], [j for i, j in run if i is None]
        n = next((k for k, (i, j) in enumerate(zip(gone, came)) if kind(old[i]) != kind(new[j])), min(len(gone), len(came)))
        out += (list(zip(gone[:n], came[:n])) + [x for x in run if x[0] not in gone[:n] and x[1] not in came[:n]] if n else run) + [step]
        run = []
    return out[:-1]


def on_slide(lines, old, new):
    """The boxes of a slide have no fixed order, so its lines may come in any. Each new line takes the place of the old one at the same place in the call."""
    cut = lambda s: [x for x in s.split("\n") if x.strip()]
    head = re.compile(r"\s*\[slide \d+\]\s*")
    a, b = cut(old), cut(new)
    name = a[0].strip() if a and head.fullmatch(a[0]) else ""
    a, b = [x for x in a if not head.fullmatch(x)], [x for x in b if not head.fullmatch(x)]
    if not a:
        return None
    fits = []
    for title, at in slides_of(lines):
        left, places = list(at), []
        for w in a:
            i = next((i for i in left if bare(lines[i]) == bare(w)), None)
            if i is None:
                i = next((i for i in left if bare(DOT.sub("", lines[i])) == bare(DOT.sub("", w))), None)
            if i is None:
                break
            left.remove(i)
            places.append(i)
        else:
            if not name or name == f"[{title}]":
                fits.append(places)
    if len(fits) != 1:
        return None
    lines, places = list(lines), fits[0]
    # A list keeps its own dots, so the ones of the call are not written.
    put = [x if DOT.match(lines[places[min(k, len(places) - 1)]]) else DOT.sub("", x) for k, x in enumerate(b)]
    for k, i in enumerate(places):
        lines[i] = put[k] if k < len(put) else GONE
    # Which line became which one is known here, and no longer once the lines are only compared by their words.
    lines[places[-1]] = "\n".join([lines[places[-1]]] + [MORE + x for x in put[len(places) :]])
    return "\n".join(lines)


def as_slide(said):
    """The lines of a slide that was given in the form build_slides takes: {"title": …, "bullets": […]}. None for any other text."""
    said = said.strip().rstrip(",")
    if not re.match(r"[\[{]|\"\w+\"\s*:", said):
        return None
    for whole in (said, "{" + said + "}"):
        try:
            data = json.loads(whole, strict=False)
            break
        except ValueError:
            continue
    else:
        return None
    lines = []

    def walk(v, name=""):
        if isinstance(v, dict):
            for k, x in v.items():
                walk(x, str(k).lower())
        elif isinstance(v, list):
            for x in v:
                walk(x, name)
        elif v is not None and not isinstance(v, bool) and str(v).strip() and not re.search(r"image|picture|icon|layout|style|theme|colou?r|background|notes?$|chart|type|^id$", name):
            lines.extend(x.strip() for x in str(v).split("\n") if x.strip())

    walk(data)
    return lines or None


def by_slide(text, a, b):
    """The same for two slides in that form. What only one of them holds is changed, and every other line stays."""
    lines = text.split("\n")
    parts, clean = slides_of(lines), lambda x: bare(DOT.sub("", x))
    hits = [sum(clean(lines[i]) in map(clean, a) for i in at) for _, at in parts]
    if not hits or not max(hits) or hits.count(max(hits)) > 1:
        return None
    title, at = parts[hits.index(max(hits))]
    there = {clean(lines[i]) for i in at}
    if a == b:
        raise No(f"old_string and new_string hold the same lines, so nothing would change. {title.capitalize()} holds these lines:\n" + "\n".join(lines[i] for i in at)[:1500] + "\nGive one of them as old_string, and as new_string that line with what the request asks for, or with a new line below it.\n")
    return on_slide(lines, "\n".join([f"[{title}]"] + [x for x in a if clean(x) in there]), "\n".join(x for x in b if clean(x) in there or clean(x) not in map(clean, a)))


# "...; sheet "Summary", 4 rows: Metric | Value / ..." is how the app tells what a file holds now. No line of a file looks like that.
NOTE = re.compile(r'\s*(?:; sheet "[^"\n]*", \d+ rows?: .*| If it cannot be done with edit, .*)$', re.M)


def there_now(text, old, new):
    """What is to be added stands in the file already. Told only that the old text is missing, a model tries the same again."""
    noted = NOTE.search(old)
    if noted:
        old, new = NOTE.sub("", old), NOTE.sub("", new)
    plain = lambda s: bare(s).replace(" 00:00:00", "").strip(" .")
    have = {plain(x): x.strip() for x in text.split("\n") if x.strip()}
    known = {plain(x) for x in re.split(r"\n| / ", old)}
    more = [x for x in dict.fromkeys(re.split(r"\n| / ", new)) if x.strip() and (noted or plain(x) not in known)]
    found = [have.get(plain(x)) for x in more]
    said = "old_string is a note of the app about this file and no line of it, so nothing was changed. " if noted else "old_string does not stand in it. Nothing was changed. "
    if more and all(found) and all(len(plain(x)) > 3 for x in more):
        few = list(dict.fromkeys(found))
        raise No(f"{said}What new_string adds is in the file already: {' // '.join(few[:4])[:500]}. Do not add it a second time. If the request asks for nothing else, the work is done: give the answer now.\n")
    if noted:
        raise No(said + "Read the file and copy one line as it is shown there.\n")


def replaced(text, old, new, every):
    """The text with old replaced. Small slips in the old text (line numbers, spaces) do not matter while the place is clear."""
    old, new = old.replace("\r\n", "\n"), new.replace("\r\n", "\n")
    if re.search(r"(?m)^\s*\[slide \d+\]\s*$", text) and not any(DOT.match(x) for x in old.split("\n")):
        # The list of a slide has its own dots, and one typed before a new line would stand there twice.
        new = "\n".join(re.sub(r"^\s*[-*•‣▪]\s+", "", x) for x in new.split("\n"))
    if old not in text and " 00:00:00" in text:
        # A day is read as "2026-07-15 00:00:00", and a person or a model writes 2026-07-15.
        whole = lambda s: re.sub(r"(?<![\d-])(\d{4}-\d\d-\d\d)(?=[ \t]*(?:\||$))", r"\1 00:00:00", s, flags=re.M)
        if whole(old) in text:
            old, new = whole(old), whole(new)
    count = text.count(old)
    if count > 1 and not every:
        lines = [x for x in text.split("\n") if old.split("\n")[0] in x][:5]
        raise No(f"old_string stands {count} times in it. Nothing was changed. Give the whole line, or a line more before it, so that only one place fits. It stands in: " + " // ".join(lines))
    if count:
        return text.replace(old, new)
    there_now(text, old, new)
    lines, want = text.split("\n"), [bare(x) for x in re.split(r"\n| / ", old) if x.strip()]
    shown = [i for i, x in enumerate(lines) if x.strip()]
    found = [n for n in range(len(shown) - len(want) + 1) if want and all(bare(lines[shown[n + k]]) == w for k, w in enumerate(want))]
    if len(found) == 1 or (found and every):
        put = [x for x in re.split(r"\n| / ", new)] if "\n" not in old and " / " in old else new.split("\n")
        for n in reversed(found):
            lines[shown[n] : shown[n + len(want) - 1] + 1] = put
        return "\n".join(lines)
    slide = on_slide(lines, old, new)
    if slide:
        return slide
    a, b = as_slide(old), as_slide(new)
    if a and b and slides_of(lines):
        slide = by_slide(text, a, b)
        if slide:
            return slide
        old, want = "\n".join(a), [bare(x) for x in a]
    # The slide that is meant, with its lines in the order of the file.
    parts = slides_of(lines)
    said = [bare(DOT.sub("", x)) for x in want]
    best = max(parts, key=lambda p: sum(bare(DOT.sub("", lines[i])) in said for i in p[1]), default=None)
    if best and any(bare(DOT.sub("", lines[i])) in said for i in best[1]):
        raise No(f"old_string does not stand in it. Nothing was changed. {best[0].capitalize()} holds these lines, each of them can be changed by itself:\n" + "\n".join(lines[i] for i in best[1])[:1500] + "\n")
    near = difflib.get_close_matches(want[0] if want else "", [bare(x) for x in lines if x.strip()], 3, 0.5)
    raise No("old_string does not stand in it. Nothing was changed. " + ("The closest lines are: " + " // ".join(x for x in lines if bare(x) in near)[:600] if near else "Read the file again and copy the line as it is shown."))


# ---------------------------------------------------------------- Word and PowerPoint


class Words:
    """Every paragraph and every table row of the document, beside the line that the reader shows for it."""

    def __init__(self, pack, slides):
        self.pack, self.slides, self.p = pack, slides, (A if slides else W) + "p"
        self.t, self.r = (A + "t", A + "r") if slides else (W + "t", W + "r")

    def rows_of(self, root):
        if self.slides:
            return list(root.iter(self.p))
        out = []

        def walk(e):
            for c in e:
                if c.tag == W + "tr":
                    out.append(c)
                elif c.tag == self.p:
                    out.append(c)
                elif isinstance(c.tag, str):
                    walk(c)

        walk(root)
        return out

    def nodes(self, e):
        """[(element, text)]. An element that is no text itself, such as a tab, counts as one space."""
        out = []
        for c in e.iter():
            if c.tag == self.t:
                out.append((c, c.text or ""))
            elif not self.slides and c.tag in (W + "tab", W + "br") and local(c.getparent()) == "r":
                out.append((c, " "))
            elif c.tag in (W + "delText", W + "instrText"):
                out.append((None, c.text or ""))
        return out

    def said(self, e):
        if e.tag == W + "tr":
            return " | ".join(self.cell(c) for c in e.iterfind(W + "tc"))
        return "".join(t for _, t in self.nodes(e))

    def cell(self, c):
        return flat(" ".join(self.said(p) for p in c.iter(self.p)))

    def beside(self, lines, root):
        rows = [e for e in self.rows_of(root) if self.said(e).strip()]
        clean = [flat(re.sub(r"^#+ ", "", x)) for x in lines]
        out = [None] * len(lines)
        for a, b, n in difflib.SequenceMatcher(None, clean, [flat(self.said(e)) for e in rows], autojunk=False).get_matching_blocks():
            out[a : a + n] = rows[b : b + n]
        return out

    def rewrite(self, paragraphs, new):
        """Puts a new text into place word by word, so that bold words and links around it keep their look."""
        nodes = []
        for i, p in enumerate(paragraphs):
            nodes += ([(None, " ")] if i else []) + self.nodes(p)
        raw = "".join(t for _, t in nodes)
        cut = lambda s: re.findall(r"\s+|\w+|[^\w\s]", s)
        start, body = len(raw) - len(raw.lstrip()), raw.strip()
        a, b = cut(body), cut(new.strip())
        same = lambda x: [" " if not t.strip() else t for t in x]
        if not any(e is not None and e.tag == self.t for e, _ in nodes):
            if any(local(x) in ("drawing", "pict", "object") for x in paragraphs[0].iter()):
                # A picture stands here without words. They go behind it.
                run = etree.SubElement(paragraphs[0], self.r)
                etree.SubElement(run, self.t).text = new.strip()
            else:
                self.fill(paragraphs[0], new.strip())
            return
        at = [start]
        for t in a:
            at.append(at[-1] + len(t))
        values = {id(e): t for e, t in nodes if e is not None}
        ops = [o for o in difflib.SequenceMatcher(None, same(a), same(b), autojunk=False).get_opcodes() if o[0] != "equal"]
        for _, i, j, k, m in reversed(ops):
            lo, hi, put, pos, done = at[i], at[j], "".join(b[k:m]), 0, False
            touched = []
            for e, t in nodes:
                end = pos + len(t)
                if pos < hi and end > lo:
                    if e is None and t.strip():
                        raise No("This paragraph holds tracked changes or a field, so its text cannot be changed this way.")
                    touched.append((e, max(lo - pos, 0), min(hi - pos, len(t))))
                pos = end
            texts = [x for x in touched if x[0] is not None and x[0].tag == self.t]
            if put and not texts:
                pos = 0
                for e, t in nodes:
                    if e is not None and e.tag == self.t and pos <= lo <= pos + len(t):
                        texts = [(e, lo - pos, lo - pos)]
                        break
                    pos += len(t)
                if not texts:
                    raise No("The place for the new words could not be found in this paragraph.")
            for e, x, y in touched:
                if e is not None and e.tag != self.t and hi > lo:
                    e.getparent().remove(e)
            for n, (e, x, y) in enumerate(texts):
                now = values[id(e)]
                values[id(e)] = now[:x] + (put if n == 0 and not done else "") + now[y:]
                done = True
        for e, _ in nodes:
            if e is not None and e.tag == self.t and (e.text or "") != values[id(e)]:
                e.text = values[id(e)]
                if not self.slides:
                    e.set(SPACE, "preserve")

    def fill(self, p, text):
        """One text for a whole paragraph, in the look of its first words."""
        runs = [r for r in p.iter(self.r)]
        keep = next((r for r in runs if r.find(self.t) is not None), None)
        look = None if keep is None else keep.find((A if self.slides else W) + "rPr")
        for c in list(p):
            if local(c) not in ("pPr", "endParaRPr"):
                p.remove(c)
        run = etree.Element(self.r)
        if look is not None:
            run.append(copy.deepcopy(look))
        t = etree.SubElement(run, self.t)
        t.text = text
        if not self.slides:
            t.set(SPACE, "preserve")
        end = p.find(A + "endParaRPr")
        p.insert(p.index(end), run) if end is not None else p.append(run)

    def change(self, e, old, new):
        if e is None:
            raise No(f'The line "{old[:80]}" stands in a part that cannot be changed this way (a note, a comment, a text box or a field).')
        new = re.sub(r"^#+ ", "", re.sub(r"\*\*(.+?)\*\*", r"\1", new))
        if e.tag != W + "tr":
            return self.rewrite([e], new)
        cells, parts = list(e.iterfind(W + "tc")), [x.strip() for x in new.strip().strip("|").split("|")] if " | " in new else [new.strip()]
        if len(parts) != len(cells):
            raise No(f'The table row "{old[:80]}" has {len(cells)} cells and the new line has {len(parts)}. Keep the number of cells, divided by " | ".')
        for c, now in zip(cells, parts):
            if self.cell(c) != flat(now):
                self.rewrite([p for p in c.iter(self.p)], now)

    def add(self, line, before, after, levels):
        """A new line behind the element 'before', or ahead of 'after' where nothing stands before it."""
        text, depth = re.sub(r"^#+ ", "", re.sub(r"\*\*(.+?)\*\*", r"\1", line)), len(re.match(r"#*", line)[0])
        cells = [x.strip() for x in line.strip().strip("|").split("|")] if " | " in line else []
        rows = [e for e in (before, after) if e is not None and e.tag == W + "tr" and len(e.findall(W + "tc")) == len(cells)]
        if cells and rows:
            # The look comes from a row of the body, not from the row with the names.
            body = [r for r in rows[0].getparent().iterfind(W + "tr") if len(r.findall(W + "tc")) == len(cells)]
            at = rows[0]
            model = at if at is not body[0] or len(body) == 1 else body[1]
            row = copy.deepcopy(model)
            for x in list(row.iter(W + "tblHeader")):
                x.getparent().remove(x)
            for c, value in zip(row.iterfind(W + "tc"), cells):
                ps = c.findall(self.p)
                for extra in ps[1:]:
                    c.remove(extra)
                self.fill(ps[0], value)
            at.addnext(row) if at is before else at.addprevious(row)
            return row
        if cells and not self.slides:
            raise No(f'There is no table row with {len(cells)} cells beside the new line "{line[:80]}". Put it directly under a row of its table and keep the same number of cells.')
        near = [e for e in (before, after) if e is not None]
        if not near:
            raise No("There is no place for the new line. Put it beside a line that exists.")
        whole = lambda e: e.getparent() if e.tag == W + "tr" else e
        same = next((e for e, d in levels if d == depth and e.tag == self.p), None)
        style = next((e for e in near if e.tag == self.p and not depth and dict((id(x), d) for x, d in levels).get(id(e)) == 0), None)
        model = style if style is not None else same
        p = copy.deepcopy(model) if model is not None else etree.Element(self.p)
        for x in list(p.iter(W + "sectPr")):
            x.getparent().remove(x)
        if model is None and depth and not self.slides:
            etree.SubElement(etree.SubElement(p, W + "pPr"), W + "pStyle").set(W + "val", f"Heading{depth}")
        self.fill(p, text)
        for name in list(p.attrib):
            if local_name(name) in ("paraId", "textId"):
                del p.attrib[name]
        whole(before).addnext(p) if before is not None else whole(after).addprevious(p)
        return p

    def drop(self, e, line):
        if e is None or any(local(x) in ("sectPr", "drawing", "pict", "object") for x in e.iter()):
            raise No(f'The line "{line[:80]}" cannot be taken out this way, because a picture or the page layout hangs on it.')
        up = e.getparent()
        if e.tag == W + "tr" and len(up.findall(W + "tr")) == 1:
            up.getparent().remove(up)
        elif len(up.findall(e.tag)) == 1 and local(up) in ("tc", "txBody"):
            for t in e.iter(self.t):
                t.text = ""
        else:
            up.remove(e)


def local_name(name):
    return name.rsplit("}", 1)[-1]


def edit_words(pack, was, now, slides):
    doc, said = Words(pack, slides), []
    for part, lines in was.items():
        new = now.get(part)
        if new is None or new == lines:
            continue
        if slides:
            roots = [pack.tree(n) for i, n in enumerate(reader.deck(pack.names, pack.raw), 1) if f"slide {i}" == part]
        else:
            roots = [pack.tree(n) for n in pack.names if re.fullmatch(r"word/(?:document|header\d*|footer\d*)\.xml", n)]
        beside = [None] * len(lines)
        for root in roots:
            for i, e in enumerate(doc.beside(lines, root)):
                if e is not None and beside[i] is None:
                    beside[i] = e
        levels = [(e, len(re.match(r"#*(?= )|", lines[i])[0])) for i, e in enumerate(beside) if e is not None]
        steps, last = partners(lines, new), None
        new = [x.lstrip(MORE) for x in new]
        # Old elements stay in place until the end, so that every new line finds its neighbour.
        drops = []
        for n, (i, j) in enumerate(steps):
            if i is None:
                follow = next((beside[x] for x, _ in steps[n + 1 :] if x is not None and beside[x] is not None), None)
                last = doc.add(new[j], last, follow, levels)
                said.append(f'added "{new[j][:80]}"')
            elif j is None:
                drops.append((beside[i], lines[i]))
                last = beside[i] if beside[i] is not None else last
                said.append(f'took out "{lines[i][:80]}"')
            else:
                if lines[i] != new[j]:
                    doc.change(beside[i], lines[i], new[j])
                    said.append(f'"{lines[i][:70]}" is now "{new[j][:70]}"')
                last = beside[i] if beside[i] is not None else last
        for e, line in drops:
            doc.drop(e, line)
    return said


# ---------------------------------------------------------------- Excel

REF = re.compile(r"(?<![\w.!$'\"\]])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?(?![\w(.!])")
COLS = re.compile(r"(?<![\w.!$'\"\]:])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![\w(.!:])")
LINES = re.compile(r"(?<![\w.!$'\"\]:])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)(\d+):(\$?)(\d+)(?![\w(.!:])")


def number(letters):
    n = 0
    for c in letters:
        n = n * 26 + ord(c) - 64
    return n


def letter(n):
    return (letter((n - 1) // 26) if n > 26 else "") + chr(65 + (n - 1) % 26)


class Shift:
    """A row more or a row less at one place of one sheet, for every reference in the workbook."""

    def __init__(self, sheet, row, by):
        self.sheet, self.row, self.by, self.grown, self.broken, self.below = sheet, row, by, 0, False, False

    def ends(self, lo, hi, grow):
        if self.by > 0:
            if self.below and hi > lo and (hi == self.row - 1 or lo == self.row):
                # The new row is one of the rows below it: their sum begins one row earlier now, and the sum of the rows above stays as it is.
                more = grow and lo == self.row
                self.grown += more
                return lo + (lo >= self.row and not more), hi + (hi >= self.row)
            more = grow and hi == self.row - 1
            self.grown += more
            return lo + (lo >= self.row), hi + (hi >= self.row or more)
        if lo == hi == self.row:
            self.broken = True
            return None
        return lo - (lo > self.row), hi - (hi >= self.row)

    def text(self, formula, own="", grow=lambda lo, hi: False):
        mine = lambda s: (s[:-1].strip("'").replace("''", "'") if s else own).lower() == self.sheet.lower()

        def cell(m):
            if not mine(m[1]):
                return m[0]
            lo, hi = int(m[5]), int(m[9] or m[5])
            to = self.ends(lo, hi, bool(m[9]) and grow(lo, hi))
            if not to:
                return "#REF!"
            return f"{m[1] or ''}{m[2]}{m[3]}{m[4]}{to[0]}" + (f":{m[6]}{m[7]}{m[8]}{to[1]}" if m[9] else "")

        def rows(m):
            if not mine(m[1]):
                return m[0]
            to = self.ends(int(m[3]), int(m[5]), False)
            return "#REF!" if not to else f"{m[1] or ''}{m[2]}{to[0]}:{m[4]}{to[1]}"

        # A text inside a formula is no reference.
        return "".join(x if x.startswith('"') else LINES.sub(rows, REF.sub(cell, x)) for x in re.split(r'("(?:[^"]|"")*")', formula))


class Beside:
    """A column more at one place of one sheet, for every reference in the workbook. A range that holds this place grows with it."""

    def __init__(self, sheet, col):
        self.sheet, self.col = sheet, col

    def text(self, formula, own=""):
        mine = lambda s: (s[:-1].strip("'").replace("''", "'") if s else own).lower() == self.sheet.lower()
        on = lambda c: letter(number(c) + (number(c) >= self.col))
        cell = lambda m: m[0] if not mine(m[1]) else f"{m[1] or ''}{m[2]}{on(m[3])}{m[4]}{m[5]}" + (f":{m[6]}{on(m[7])}{m[8]}{m[9]}" if m[9] else "")
        cols = lambda m: m[0] if not mine(m[1]) else f"{m[1] or ''}{m[2]}{on(m[3])}:{m[4]}{on(m[5])}"
        return "".join(x if x.startswith('"') else COLS.sub(cols, REF.sub(cell, x)) for x in re.split(r'("(?:[^"]|"")*")', formula))


class Book:
    def __init__(self, pack):
        import openpyxl

        self.pack, self.said, self.aside, self.fresh, self.over = pack, [], [], [], []
        self.main = next(p for _, kind, p in Package.rels(pack, "") if kind == "officeDocument") if "_rels/.rels" in pack.names else "xl/workbook.xml"
        parts = {i: p for i, _, p in pack.rels(self.main)}
        self.sheets = {s.get("name"): parts[s.get(R + "id")] for s in pack.tree(self.main).iter(S + "sheet") if "worksheets/" in parts.get(s.get(R + "id"), "")}
        self.values, own = {}, reader.formulas(pack.path)
        book = openpyxl.load_workbook(pack.path, read_only=True, data_only=True)
        try:
            for s in book.worksheets:
                rows, sums = [], own.get(s.title, {})
                for n, r in enumerate(s.iter_rows(), 1):
                    cells = {i: (str(sums.get((n, i), "") if c.value is None else c.value), getattr(c, "is_date", False)) for i, c in enumerate(r, 1) if c.value is not None or (n, i) in sums}
                    if cells:
                        rows.append((n, cells))
                    if len(rows) >= 20000 or n >= 300000:
                        break
                self.values[s.title] = rows
        finally:
            book.close()

    def cells(self, sheet):
        return {(int(r.get("r")), number(re.match(r"[A-Z]+", c.get("r"))[0])): c for r in self.pack.tree(self.sheets[sheet]).iter(S + "row") for c in r.iterfind(S + "c")}

    def plain_formulas(self):
        """Formulas that lean on a neighbour are written out, so that each one can move alone."""
        from openpyxl.formula.translate import Translator

        for part in self.sheets.values():
            heads = {}
            for f in self.pack.tree(part).iter(S + "f"):
                if f.get("t") != "shared":
                    continue
                at = f.getparent().get("r")
                if f.text:
                    heads[f.get("si")] = (f.text, at)
                elif f.get("si") in heads:
                    text, origin = heads[f.get("si")]
                    f.text = Translator("=" + text, origin).translate_formula(at)[1:]
                for name in ("t", "si", "ref"):
                    f.attrib.pop(name, None)
        # The formulas as they stand before anything moves.
        self.first = {(sheet, r, c): e.findtext(S + "f") for sheet in self.sheets for (r, c), e in self.cells(sheet).items() if e.find(S + "f") is not None}

    def put(self, c, text, like=None):
        """like: what stands in the same column: number, date or text."""
        text = text.strip()
        for x in list(c):
            c.remove(x)
        c.attrib.pop("t", None)
        c.attrib.pop("cm", None)
        plain = re.sub(r"^[$€£]\s?|\s?[$€£]$|(?<=\d),(?=\d{3}(?!\d))", "", text)
        if text.startswith("=") and len(text) > 1:
            etree.SubElement(c, S + "f").text = text[1:]
            return
        if like == "date" and (m := re.fullmatch(r"(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?", text)):
            import datetime

            from openpyxl.utils.datetime import to_excel

            etree.SubElement(c, S + "v").text = repr(to_excel(datetime.datetime(*[int(x or 0) for x in m.groups()]))).removesuffix(".0")
            return
        # "1.234 €" is more than a thousand for one person and a little over one for another.
        unsure = like == "number" and re.search(r"[$€£]", text) and re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+", plain)
        if like != "text" and not unsure and re.fullmatch(r"-?(?:0|[1-9]\d{0,14})(?:\.\d+)?|-?\.\d+", plain if like == "number" else text):
            etree.SubElement(c, S + "v").text = plain
        elif like == "number" and re.fullmatch(r"-?\d+(?:\.\d+)?\s?%", text):
            etree.SubElement(c, S + "v").text = repr(round(float(text.rstrip("% ")) / 100, 12))
        elif like == "date" and re.fullmatch(r"\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}\.? [^\W\d]{3,9}\.? \d{4}|[^\W\d]{3,9}\.? \d{1,2},? \d{4}", text):
            # Stored as words, a date or an amount would silently be missing in every sum.
            raise No(f'{c.get("r")} holds a date. Write "{text}" with the year first, such as 2026-03-05.')
        elif like == "number" and not re.fullmatch(r"\+?\d+", text) and re.fullmatch(r"[+-]?(?!0\d)(?:\d{1,3}(?:[.,'’\s]\d{3})+|\d+)(?:[.,]\d+)?(?:\s?%)?", re.sub(r"^[$€£]\s?|\s?(?:[$€£]|EUR|USD|GBP|CHF)$", "", text)):
            raise No(f'{c.get("r")} holds a number. Write "{text}" as a plain number with a point and without other signs, such as 1237.5.')
        elif text in ("TRUE", "FALSE", "True", "False"):
            c.set("t", "b")
            etree.SubElement(c, S + "v").text = str(int(text.upper() == "TRUE"))
        elif text:
            c.set("t", "inlineStr")
            t = etree.SubElement(etree.SubElement(c, S + "is"), S + "t")
            t.text = text
            t.set(SPACE, "preserve")

    def kind(self, c, date=False):
        if c is None:
            return None
        if date:
            return "date"
        if c.find(S + "f") is not None:
            return "formula"
        return "text" if c.get("t") in ("s", "inlineStr", "str") else "number" if c.find(S + "v") is not None else None

    def cell(self, sheet, row, col):
        """The cell at this place, made where there is none yet."""
        data = self.pack.tree(self.sheets[sheet]).find(S + "sheetData")
        line = next((r for r in data if int(r.get("r")) == row), None)
        if line is None:
            line = etree.Element(S + "row", r=str(row))
            data.insert(next((i for i, r in enumerate(data) if int(r.get("r")) > row), len(data)), line)
        at = lambda c: number(re.match(r"[A-Z]+", c.get("r"))[0])
        found = next((c for c in line if at(c) == col), None)
        if found is None:
            found = etree.Element(S + "c", r=f"{letter(col)}{row}")
            line.insert(next((i for i, c in enumerate(line) if at(c) > col), len(line)), found)
            line.attrib.pop("spans", None)
        return found

    def nearer(self, sheet, row, new, prev, follow):
        """Income in rows 2 and 3, expenses from row 4 on, each with a sum of its own, and a new expense between them: does it belong to the rows below?"""
        if not prev or not follow or prev[0] != row - 1 or follow[0] != row:
            return False
        said = lambda v: str(v).strip().lower() if re.search(r"[^\W\d_]", str(v)) else None
        above, below = (sum(said(v[0]) is not None and said(v[0]) == said(new.get(c, "")) for c, v in x[1].items()) for x in (prev, follow))
        if below <= above:
            return False
        ends, starts = set(), set()
        for name, part in self.sheets.items():
            for f in self.pack.tree(part).iter(S + "f"):
                for m in REF.finditer(f.text or ""):
                    if m[9] and (m[1][:-1].strip("'").replace("''", "'") if m[1] else name).lower() == sheet.lower():
                        ends |= {m[3]} if int(m[9]) == row - 1 else set()
                        starts |= {m[3]} if int(m[5]) == row else set()
        return bool(ends & starts)

    def move(self, sheet, row, by, amounts=(), below=False):
        """Makes room for a row, or closes the gap of one that was taken out."""
        move = Shift(sheet, row, by)
        move.below = below
        for name, part in self.sheets.items():
            tree, own = self.pack.tree(part), name.lower() == sheet.lower()
            for f in tree.iter(S + "f"):
                if not f.text:
                    continue
                at = int(re.search(r"\d+", f.getparent().get("r"))[0])
                if own and by < 0 and at == row:
                    continue
                before, col = f.text, re.match(r"[A-Z]+", f.getparent().get("r"))[0]
                # A sum that ends right above the new row is meant to hold it. One in or above that row is a running sum.
                grow = lambda lo, hi: not own or at >= row
                move.grown = 0
                f.text = move.text(f.text, name, grow)
                if move.broken:
                    raise No(f'The formula ={before} in {col}{at} on the sheet "{name}" uses row {row}, which would be gone. Nothing was changed. Change that formula first or keep the row.')
                if move.grown:
                    self.said.append(f'{col}{at + (own and at >= row)}{"" if own else f" on {name}"} ={before} is now ={f.text}')
                    move.grown = 0
            for e in tree.iter():
                tag = local(e)
                if own and e.tag not in (S + "c", S + "row", S + "f"):
                    for a in ("ref", "sqref", "activeCell"):
                        if e.get(a):
                            got = [move.text(x, name, lambda lo, hi: a == "sqref" and hi > lo and tag != "selection") for x in e.get(a).split()]
                            got = [x for x in got if x != "#REF!"]
                            if got:
                                e.set(a, " ".join(got))
                            elif tag in ("mergeCell", "hyperlink", "conditionalFormatting", "dataValidation"):
                                e.set("gone", "1")
                if tag in ("formula", "formula1", "formula2") or (tag in ("f", "sqref") and e.tag != S + "f"):
                    if e.text:
                        e.text = move.text(e.text, name, lambda lo, hi: hi > lo)
            for e in [x for x in tree.iter() if x.get("gone")]:
                e.getparent().remove(e)
            if not own:
                continue
            data = tree.find(S + "sheetData")
            for r in list(data):
                n = int(r.get("r"))
                if by < 0 and n == row:
                    data.remove(r)
                elif n >= row:
                    r.set("r", str(n + by))
                    for c in r.iterfind(S + "c"):
                        c.set("r", re.match(r"[A-Z]+", c.get("r"))[0] + str(n + by))
            for _, kind, p in self.pack.rels(part):
                if p not in self.pack.names:
                    continue
                if kind == "table":
                    for e in self.pack.tree(p).iter():
                        if e.get("ref"):
                            e.set("ref", move.text(e.get("ref"), name, lambda lo, hi: hi > lo))
                elif kind in ("comments", "threadedComment"):
                    for e in self.pack.tree(p).iter():
                        if e.get("ref"):
                            e.set("ref", move.text(e.get("ref"), name))
                elif kind == "drawing":
                    for e in self.pack.tree(p).iter():
                        if local(e) == "row" and e.text and int(e.text) >= row - 1:
                            e.text = str(max(int(e.text) + by, 0))
        move.grown = 0
        for p in self.pack.names:
            if re.search(r"/charts/[^/]+\.xml$", p):
                for e in self.pack.tree(p).iter():
                    if local(e) == "f" and e.text and (now := move.text(e.text, "", lambda lo, hi: hi > lo)) != e.text:
                        e.text = now
                        for x in list(e.getparent()):
                            if local(x).endswith("Cache"):
                                e.getparent().remove(x)
            elif re.search(r"/pivotCache/pivotCacheDefinition\d*\.xml$", p):
                for e in self.pack.tree(p).iter():
                    if local(e) == "worksheetSource" and (e.get("sheet") or "").lower() == sheet.lower() and e.get("ref"):
                        e.set("ref", move.text(e.get("ref"), sheet, lambda lo, hi: hi > lo))
        if move.grown:
            self.said.append("the chart now holds the new row too")
        for e in self.pack.tree(self.main).iter(S + "definedName"):
            if e.text:
                e.text = move.text(e.text, "", lambda lo, hi: hi > lo)

    def widen(self, sheet, col, name, top):
        """Puts a whole new column in, as Excel does: what stands from there on moves one to the right, and every formula, chart and range goes along."""
        move, at = Beside(sheet, col), lambda c: number(re.match(r"[A-Z]+", c.get("r"))[0])
        for own, part in self.sheets.items():
            tree, here = self.pack.tree(part), own.lower() == sheet.lower()
            for f in tree.iter(S + "f"):
                if f.text:
                    f.text = move.text(f.text, own)
            for e in tree.iter():
                tag = local(e)
                if here and e.tag not in (S + "c", S + "row", S + "f"):
                    for a in ("ref", "sqref", "activeCell", "topLeftCell"):
                        if e.get(a):
                            e.set(a, " ".join(move.text(x, own) for x in e.get(a).split()))
                if e.text and (tag in ("formula", "formula1", "formula2") or (tag in ("f", "sqref") and e.tag != S + "f")):
                    e.text = move.text(e.text, own)
            if not here:
                continue
            for r in tree.iter(S + "row"):
                r.attrib.pop("spans", None)
                looks = {at(c): c.get("s") for c in r.iterfind(S + "c")}
                for c in r.iterfind(S + "c"):
                    if at(c) >= col:
                        c.set("r", letter(at(c) + 1) + r.get("r"))
                # The new cells look like the ones beside them. A row that holds nothing there, such as a title, gets none.
                look = looks.get(col - 1) if looks.get(col - 1) and any(k >= col for k in looks) else looks.get(col) if col == 1 else None
                if look:
                    self.cell(sheet, int(r.get("r")), col).set("s", look)
            wide = tree.find(S + "cols")
            if wide is not None:
                for e in list(wide):
                    lo, hi = int(e.get("min")), int(e.get("max"))
                    if lo >= col:
                        e.set("min", str(lo + 1))
                    if hi >= col:
                        e.set("max", str(min(hi + 1, 16384)))
                if not any(int(e.get("min")) <= col <= int(e.get("max")) for e in wide):
                    one = etree.Element(S + "col", min=str(col), max=str(col), width="14", customWidth="1")
                    wide.insert(next((i for i, e in enumerate(wide) if int(e.get("min")) > col), len(wide)), one)
            for _, kind, p in self.pack.rels(part):
                if p not in self.pack.names:
                    continue
                if kind == "table":
                    t = self.pack.tree(p)
                    lo, hi = [number(x) for x in re.findall(r"[A-Z]+", t.get("ref"))][:2]
                    for e in t.iter():
                        if e.get("ref"):
                            e.set("ref", move.text(e.get("ref"), own))
                        if local(e) in ("calculatedColumnFormula", "totalsRowFormula") and e.text:
                            e.text = move.text(e.text, own)
                    if lo < col <= hi:
                        heads = t.find(S + "tableColumns")
                        one = etree.Element(S + "tableColumn", id=str(max(int(x.get("id")) for x in heads) + 1), name=name)
                        heads.insert(col - lo, one)
                        heads.set("count", str(len(heads)))
                        for e in t.iter(S + "filterColumn"):
                            if int(e.get("colId")) >= col - lo:
                                e.set("colId", str(int(e.get("colId")) + 1))
                elif kind in ("comments", "threadedComment"):
                    for e in self.pack.tree(p).iter():
                        if e.get("ref"):
                            e.set("ref", move.text(e.get("ref"), own))
                elif kind == "drawing":
                    for e in self.pack.tree(p).iter():
                        if local(e) == "col" and e.text and int(e.text) >= col - 1:
                            e.text = str(int(e.text) + 1)
        for p in self.pack.names:
            if re.search(r"/charts/[^/]+\.xml$", p):
                for e in self.pack.tree(p).iter():
                    if local(e) == "f" and e.text:
                        e.text = move.text(e.text, "")
            elif re.search(r"/pivotCache/pivotCacheDefinition\d*\.xml$", p):
                for e in self.pack.tree(p).iter():
                    if local(e) == "worksheetSource" and (e.get("sheet") or "").lower() == sheet.lower() and e.get("ref"):
                        e.set("ref", move.text(e.get("ref"), sheet))
        for e in self.pack.tree(self.main).iter(S + "definedName"):
            if e.text:
                e.text = move.text(e.text, "")
        # What the rest of this edit knows about the sheet moves along as well.
        self.values[sheet] = [(r, {k + (k >= col): v for k, v in cells.items()}) for r, cells in self.values[sheet]]
        self.first = {(s, r, c + (s == sheet and c >= col)): f for (s, r, c), f in self.first.items()}
        self.put(self.cell(sheet, top, col), name, "text")
        for r, cells in self.values[sheet]:
            if r == top:
                cells[col] = (name, False)

    def inserted(self, sheet, was, now):
        """The heading row came back with a new heading between the old ones: "Type | Amount" is "Type | Date | Amount" now. Written cell by cell,
        the amounts below would stand under "Date". Gives the lines of the sheet with these headings in place."""
        rows, plain = self.values.get(sheet, []), lambda s: re.sub(r"\([^)]*\)|[^\w]+", " ", s.lower()).strip()
        counts = lambda cells: any(re.search(r"^[$€£-]?\d|^=", v) or d for v, d in cells.values())
        heads = lambda cells: len(cells) > 1 and not counts(cells)
        for n, (i, j) in enumerate(pairs([" | ".join(cut(x)) for x in was], [" | ".join(cut(x)) for x in now])):
            if i is None or j is None or i >= len(rows) or not heads(rows[i][1]):
                continue
            (top, cells), new = rows[i], cut(now[j])
            cols = sorted(cells)
            if len(new) <= len(cols) or not all(new) or cols != list(range(cols[0], cols[-1] + 1)):
                continue
            # Every old heading is still there, in the same order.
            found, k = [], 0
            for c in cols:
                k = next((x for x in range(k, len(new)) if plain(new[x]) == plain(cells[c][0])), None)
                if k is None:
                    break
                found.append(k)
                k += 1
            if len(found) < len(cols) or found[-1] == len(cols) - 1:
                continue
            below = []
            for r, line in rows[i + 1 :]:
                if r != (below[-1][0] if below else top) + 1:
                    break
                below.append((r, line))
            # Rows that hold more than the headings say: the heading was what was missing, and the cells stand right.
            if not below or sum(any(c > cols[-1] and c <= cols[-1] + len(new) - len(cols) for c in line) for _, line in below) * 2 > len(below):
                continue
            rest = [(r, line) for r, line in rows[i + 1 + len(below) :] if len(line) > 1 and max(line) > cols[0] + found[0] and min(line) <= cols[-1]]
            # A line of words with values right below it.
            tables = [(r, line) for r, line in rest if heads(line) and any(n == r + 1 and counts(x) for n, x in rows)]
            other = next(iter(tables), None)
            spots = [x for x in range(found[-1]) if x not in found]
            # Another table below with headings of its own would be torn apart. When it has the same ones, it gets the new column too.
            if other and any([plain(v) for _, (v, _) in sorted(line.items())] != [plain(cells[c][0]) for c in cols] for _, line in tables):
                raise No(f'A new column "{new[spots[0]]}" on the sheet "{sheet}" would also go through the other table from row {other[0]} on ({" | ".join(v for v, _ in other[1].values())[:80]}). Nothing was changed. Add the new column behind the last one instead, as "{" | ".join([cells[c][0] for c in cols] + [new[x] for x in spots])}".')
            tops = [top] + [r for r, _ in tables]
            for x in spots:
                self.widen(sheet, cols[0] + x, new[x], top)
                for r in tops[1:]:
                    self.put(self.cell(sheet, r, cols[0] + x), new[x], "text")
                    next(line for n, line in self.values[sheet] if n == r)[cols[0] + x] = (new[x], False)
            last = cols[0] + found[-1]
            names = " and ".join(f'"{new[x]}" (column {letter(cols[0] + x)})' for x in spots)
            self.said.append(f'the sheet "{sheet}" has the new column{"s" if len(spots) > 1 else ""} {names}. "{new[found[-1]]}" with all its values is column {letter(last)} now, and every formula that uses it went along')
            self.fresh += [(sheet, cols[0] + x, new[x], below[0][0]) for x in spots]
            keep = " | ".join(new[: found[-1] + 1])
            return [keep if n == i else x for n, x in enumerate(was)]
        return was

    def spot(self, a):
        m = re.match(r"([A-Z]+)(\d+)$", a)
        return int(m[2]), number(m[1])

    def value(self, sheet, row, col):
        return next((cells[col][0] for r, cells in self.values.get(sheet, []) if r == row and col in cells), "")

    def sound(self, value):
        text = re.sub(r'"[^"]*"', "", value)
        if value.startswith("=") and text.count("(") != text.count(")"):
            raise No(f"The formula {value[:80]} is cut off: its brackets do not close. Nothing was changed. Write it whole.")

    def change(self, sheet, row, cells, new, head, first=None):
        parts, cols, kept = new, sorted(cells), []
        shown = [cells[c][0] for c in cols]
        if len(parts) != len(cols):
            # "Salary | 5400" stands under "Category" and "Amount", with nothing under "Date", and comes back as "Salary | 5400 | Income". What was there
            # keeps its place. The new value goes under the heading behind it, and without one into the only cell that is still empty.
            more, tops = len(parts) - len(cols), {c for _, line in self.values.get(sheet, [])[:5] for c in line}
            if cols and cols[0] > 1 and more > 0 and all(parts) and [flat(p) for p in parts[: len(cols)]] == [flat(s) for s in shown] and set(cols) < set(head):
                after, gaps = list(range(cols[-1] + 1, cols[-1] + 1 + more)), [c for c in head if c not in cols]
                if not set(after) <= tops and len(gaps) != more:
                    raise No(f'Row {row} on the sheet "{sheet}" has empty cells in {", ".join(letter(c) + str(row) for c in gaps)}, and it is not clear where "{parts[-1][:40]}" belongs. Nothing was changed. Write the row with all its cells, an empty one as nothing between two |.')
                cols += after if set(after) <= tops else gaps
            elif len(parts) == len(head) and set(cols) < set(head):
                cols = list(head)
            elif len(parts) > len(cols) and parts[: len(cols) - 1] == shown[:-1] and all(p for p in parts):
                cols += [c for c in range(cols[-1] + 1, cols[-1] + 1 + len(parts) - len(cols))]
            elif len(parts) == len(head):
                cols = list(head)
            else:
                raise No(f'Row {row} on the sheet "{sheet}" has {len(cells)} filled cells ({" | ".join(shown)[:120]}) and the new line has {len(parts)}. Keep one value per cell, divided by " | ".')
        self.named(sheet, row, cells, dict(zip(cols, parts)), first or row)
        there = self.cells(sheet)
        for col, value in zip(cols, parts):
            was, date = cells.get(col, ("", False))
            if flat(value) == flat(was) or not date and self.signed(sheet, row, col, value, was):
                continue
            at, c = f"{letter(col)}{row}", there.get((row, col))
            f = c.find(S + "f") if c is not None else None
            # "1200 (=SUM(B2:B3))", as the app shows it: the formula counts. The one that stood there before a row moved is no change.
            if formula := as_shown(value)[1]:
                if same(formula, self.first.get((sheet, first or row, col))) or f is not None and same(formula, f.text):
                    continue
                value = "=" + self.followed(sheet, formula, f.text if f is not None else "")
                self.sound(value)
                if f is not None and same(value[1:], f.text):
                    continue
            if f is not None and not value.startswith("="):
                # A formula that counts itself or shows an error was put over a number by mistake, and the number may come back.
                if not (re.fullmatch(r"[$€£]?-?\d[\d.,]*", value) and (was.startswith("#") or self.own(sheet, row, col, f.text or ""))):
                    kept.append(f"{at} ={f.text}")
                    continue
                c.remove(f)
                like = "number"
            else:
                like = None
            if c is None:
                c = self.cell(sheet, row, col)
            like = like or self.kind(c, date)
            value = self.parted(sheet, row, col, value, like, cells)
            like = like or self.day(sheet, col, c, value)
            # A row that is added next to this one takes its kinds from here.
            cells.setdefault(col, (value, like == "date"))
            # Text that looks like a number stays text, such as an article number.
            self.put(c, value, None if like == "formula" or like == "text" and not re.fullmatch(r"[\d.,-]+", was) else like)
            self.said.append(f"{at} {was or '(empty)'} is now {value or '(empty)'}")
            self.said += self.aside
            self.aside = []
        return kept

    def named(self, sheet, row, cells, new, first):
        """"Change Food to 420" put 420 over the word "Food", and the answer said done. The name of a row that has numbers does not become a number."""
        number, lines = r"[$€£]?\s?-?\d[\d.,]*\s?[%€$£]?", self.values.get(sheet, [])
        figure = lambda v: bool(re.fullmatch(number + r"|=.*", v, re.S))
        col, beside = next((c for c in sorted(cells) if re.search(r"[^\W\d_]{2}", cells[c][0]) and not figure(cells[c][0])), 0), [c for c in sorted(cells) if figure(cells[c][0]) and not cells[c][1]]
        was, value = cells.get(col, ("",))[0], new.get(col, "")
        # "Week 15" may become 16 and "Last year" 2025, and "TBD" waits for a number.
        if not beside or re.search(r"['!,;|]|^\s|\s$", sheet) or not re.fullmatch(number, value) or re.search(r"(?i)\d|\byears?\b", was) or re.fullmatch(r"(?i)\W*(?:tb[acd]|n/?a|none|open|unknown|pending|missing|empty|later|to ?do|xx+|to be .+|not .+ yet|offen|fehlt|unbekannt)\W*", was):
            return
        # A column that holds numbers too, or is called "Price", waits for a number as well. In "1 | waiting | 20" a word that comes again is no name.
        top = next((line for n, line in reversed(lines) if n < first and any(c in line and not figure(line[c][0]) for c in beside)), {})
        if any(n != first and col in line and (figure(line[col][0]) or beside[0] < col and flat(line[col][0]) == flat(was)) for n, line in lines) or re.search(r"(?i)\b(?:price|amount|points|score|hours|days|qty|quantity|pieces|count)\W*(?:\(.*\))?\W*$", top.get(col, ("",))[0]):
            return
        head = lambda c: next((f" ({line[c][0][:40]})" for n, line in lines if n < first and c in line and not figure(line[c][0])), "")
        held = ", ".join(f'"{sheet}!{letter(c)}{first}" is {cells[c][0]}{head(c)}' for c in ([c for c in beside if c > col] or beside)[:6])
        self.over.append(f'{letter(col)}{first} holds the name "{was[:60]}", and {value} would take its place. Nothing was changed. Give the place of the cell that is meant as old_string, and only {value} as new_string: {held}. Only if the name itself is to become {value}, old_string is "{sheet}!{letter(col)}{first}".')

    def signed(self, sheet, row, col, value, was):
        """"$5,400.00" over 5400 is the same amount, and it is meant to show as money. Gives True when only the look of the cell was asked for."""
        said, own = as_shown(value)
        there, c = as_shown(was)[0] or "", self.cells(sheet).get((row, col))
        m = re.fullmatch(r"(-?)([$€£]?)\s?(-?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?)\s?([$€£]?)", (said or "").strip())
        if c is None or not m or bool(m[2]) == bool(m[6]) or not re.fullmatch(r"-?\d+(?:\.\d+)?", there.strip()):
            return False
        f = c.find(S + "f")
        if self.kind(c) not in ("number", "formula") or own and (f is None or not same(own, f.text)):
            return False
        # The result of a formula may be written rounded. A typed number that is another one is a new number.
        amount = float((m[1] or m[3]) + m[4].replace(",", ""))
        if abs(amount - float(there)) > (0.5 * 10 ** -len(m[5] or "") if f is not None else 0) + 1e-9:
            return False
        digits = "#,##0" + ("." + "0" * len(m[5]) if m[5] else "")
        code = m[2] + digits if m[2] else f'{digits} "{m[6]}"'
        # A cell that shows a sign of money already keeps its look.
        if not re.search(r"[$€£¥₹]", self.look(c)):
            c.set("s", self.dated(c.get("s"), code))
            self.said.append(f"{letter(col)}{row} {there} now shows as {said.strip()}")
        return True

    def look(self, c):
        """The number format of a cell."""
        tree = self.pack.tree(next(p for _, kind, p in self.pack.rels(self.main) if kind == "styles"))
        n = tree.find(S + "cellXfs")[int(c.get("s") or 0)].get("numFmtId") or "0"
        return "$" if n in ("5", "6", "7", "8", "42", "44") else next((f.get("formatCode") or "" for f in tree.iter(S + "numFmt") if f.get("numFmtId") == n), "")

    def followed(self, sheet, formula, was):
        """The same edit put a new column in front of the amounts and wrote the total with their old letter: =SUM(B2:B7) means C2:C7 now."""
        ref, places = r"(?<![\w!'.$])(\$?)([A-Z]{1,3})(?=\$?\d)", [col for name, col, _, _ in self.fresh if name == sheet]
        used = lambda x: {m[1] for m in re.findall(ref, x)}
        now = formula
        for col in places:
            now = re.sub(ref, lambda m: m[1] + (letter(number(m[2]) + 1) if number(m[2]) >= col else m[2]), now)
        return now if places and '"' not in formula and used(was) and used(formula) != used(was) == used(now) else formula

    def own(self, sheet, row, col, formula):
        """Whether a formula reads the cell that it stands in."""
        for name, a, b in re.findall(r"((?:'(?:[^']|'')+'|[\w.]+)!)?\$?([A-Z]{1,3}\$?\d*)(?::\$?([A-Z]{1,3}\$?\d*))?(?![\w(])", re.sub(r'"[^"]*"', "", formula)):
            if name and name[:-1].strip("'").replace("''", "'").lower() != sheet.lower():
                continue
            (c1, r1), (c2, r2) = [re.fullmatch(r"([A-Z]+)\$?(\d*)", x).groups() for x in (a, b or a)]
            if (r1 or b) and number(c1) <= col <= number(c2) and int(r1 or 1) <= row <= int(r2 or 1 << 20):
                return True
        return False

    def parted(self, sheet, row, col, value, like, cells=None):
        """"165 (2026-07-25)" in a column of amounts would be words, and no sum counts words. The amount stays in the cell, and what stands
        behind it goes into the column for it, or into a new one beside the table."""
        m = like == "number" and BEHIND.fullmatch(value.strip())
        if not m:
            return value
        amount, rest, at = m[1].strip(), (m[2] or m[3]).strip(), f"{letter(col)}{row}"
        day = re.fullmatch(r"(?:(?:on|due|dated?|paid|from)(?: on)?:?\s+)?(\d{4}-\d\d-\d\d)", rest, re.I)
        # The headings: the last row above with words in this column and in another one.
        rows = self.values.get(sheet, [])
        top = next((r for r in reversed(rows) if r[0] < row and col in r[1] and len(r[1]) > 1 and not any(re.search(r"^[$€£=-]?\d", v) for v, _ in r[1].values())), None)
        goal = next((c for c, (v, _) in sorted(top[1].items()) if c != col and re.search(r"\b(?:date|day|when|due)\b" if day else r"\b(?:notes?|comments?|remarks?|details)\b", v, re.I)), None) if top else None
        if goal and ((cells or {}).get(goal, ("",))[0] or self.cells(sheet).get((row, goal)) is not None and len(self.cells(sheet)[(row, goal)])):
            return amount
        beyond = max((c for _, r in rows for c in r), default=0) + 1
        if not goal and (not top or any(kind == "table" for _, kind, _ in self.pack.rels(self.sheets[sheet]))):
            raise No(f'{at} is in a column of amounts, and "{value}" would be words that no sum counts. Nothing was changed. Write {amount} there, and leave "{rest}" out or give it a cell of its own.')
        made = "" if goal else "Date" if day else "Note"
        if made:
            goal, above = beyond, self.cells(sheet).get((top[0], max(top[1])))
            c = self.cell(sheet, top[0], goal)
            self.put(c, made)
            if above is not None and above.get("s"):
                c.set("s", above.get("s"))
        c, beside = self.cell(sheet, row, goal), self.cells(sheet).get((row, min(top[1])))
        self.put(c, day[1] if day else rest, "date" if day else "text")
        if day and (made or not c.get("s")):
            c.set("s", self.dated(beside.get("s") if beside is not None else None))
        self.aside.append(f"{letter(goal)}{row} holds {day[1] if day else rest}" + (f' under the new heading "{made}"' if made else "") + f", because {at} is an amount that has to count")
        return amount

    def day(self, sheet, col, c, value):
        """A day in a cell that was empty is a real date, so that it can be sorted and counted. Where the column holds its days as words, it stays one of them."""
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", value.strip()):
            return None
        there = self.cells(sheet)
        if any(self.kind(there.get((r, col))) == "text" and re.fullmatch(r"\d{4}-\d\d-\d\d", cells[col][0]) for r, cells in self.values.get(sheet, []) if col in cells):
            return None
        c.set("s", self.dated(c.get("s")))
        return "date"

    def dated(self, base, code="yyyy-mm-dd"):
        """The look of a cell with the form of a day, or with another number format."""
        tree = self.pack.tree(next(p for _, kind, p in self.pack.rels(self.main) if kind == "styles"))
        forms, looks = tree.find(S + "numFmts"), tree.find(S + "cellXfs")
        if forms is None:
            forms = etree.Element(S + "numFmts")
            tree.insert(0, forms)
        one = next((f.get("numFmtId") for f in forms if f.get("formatCode") == code), None)
        if one is None:
            one = str(max([163, *(int(f.get("numFmtId")) for f in forms)]) + 1)
            etree.SubElement(forms, S + "numFmt", numFmtId=one, formatCode=code)
            forms.set("count", str(len(forms)))
        look = copy.deepcopy(looks[int(base or 0)])
        look.set("numFmtId", one)
        look.set("applyNumberFormat", "1")
        looks.append(look)
        looks.set("count", str(len(looks)))
        return str(len(looks) - 1)

    def arranged(self, sheet, new, cols, looks, model, head):
        """"Expense | 2026-07-25 | Car Insurance | 165" for a table of Category, Date and Amount: a word for the kind of the row that has no column, and the
        rest in another order. Put down as it came, the name stood under Amount and the 165 beside the table, where no sum counts it."""
        day, amount = r"\d{4}-\d\d-\d\d(?: 00:00:00)?", r"\(?-?\s?[$€£¥₹]?\s?-?\d[\d.,' ]*\s?(?:[$€£¥₹%]|USD|EUR|GBP)?\)?"
        rows = [cells for r, cells in self.values.get(sheet, []) if r != model[0]] + [model[1]]
        want = []
        for c in cols:
            like = looks.get(c, (None, None, None))[1]
            held = [cells[c][0] for cells in rows if c in cells]
            want.append("date" if like == "date" or like == "text" and sum(bool(re.fullmatch(day, v)) for v in held) * 2 > len(held) else like)
        sort = lambda v: "" if not v.strip() or as_shown(v)[1] else "date" if re.fullmatch(day, v.strip()) else "number" if re.fullmatch(amount, v.strip()) or BEHIND.fullmatch(v.strip()) else "text"
        fits = lambda v, k: not sort(v) or k in (None, "formula") or sort(v) == k or k == "text" and sort(v) == "number"
        said = [{cells[c][0].strip().lower() for cells in rows if c in cells} for c in cols]
        few = [k == "text" and len(said[i]) * 2 <= sum(1 for cells in rows if c in cells) + 1 for i, (c, k) in enumerate(zip(cols, want))]

        def swapped(line):
            # "Expense" stands in the column of kinds in every row, and the name of the new entry was put there.
            for i in range(len(cols)):
                for j in range(len(cols)):
                    a, b = line[i].strip().lower(), line[j].strip().lower()
                    if i != j and few[j] and want[i] == "text" and a in said[j] and a not in said[i] and b and b not in said[j]:
                        return [line[j] if k == i else line[i] if k == j else v for k, v in enumerate(line)]
            return line
        if len(new) < len(cols):
            return new, ""
        if all(fits(v, k) for v, k in zip(new, want)) and len(new) == len(cols):
            return swapped(new), ""
        if len(new) > len(cols) and all(fits(v, k) for v, k in zip(new, want)):
            return new, ""
        known, left = {cells[c][0].strip().lower() for cells in rows for c in cols if c in cells}, ""
        if len(new) == len(cols) + 1:
            spare = [v for v in new if re.fullmatch(r"\W*(?:expenses?|incomes?|payments?|transactions?|items?|entry|costs?|purchases?|deposits?|bills?|new(?: \w+)?)\W*", v, re.I) and v.strip().lower() not in known]
            if len(spare) == 1:
                left, new = spare[0], [v for v in new if v is not spare[0]]
        if len(new) == len(cols) and not all(fits(v, k) for v, k in zip(new, want)):
            # The days into the column of days, the amounts into that of amounts. Two values of one kind keep their order.
            rest, put = list(new), []
            for k in want:
                put.append(next((v for v in rest if sort(v) and sort(v) == (k if k in ("date", "number") else "text")), None) if k != "formula" else "")
                if put[-1] in rest:
                    rest.remove(put[-1])
            if None not in put and not [v for v in rest if v.strip()]:
                new = put
        if len(new) == len(cols) and all(fits(v, k) for v, k in zip(new, want)):
            return swapped(new), f'"{left}" was left out of it, since the table has no column for it' if left else ""
        if len(new) > len(cols):
            top = next((cells for _, cells in self.values.get(sheet, []) if len(cells) > 1 and set(cols) <= set(cells) and not any(re.match(r"[$€£=-]?\d", v) for v, _ in cells.values())), None)
            raise No(f'The new row has {len(new)} values and the table on the sheet "{sheet}" has {len(cols)} columns' + (f": {' | '.join(top[c][0] for c in cols)}" if top else "") + f'. Nothing was changed. Write one value for each column in this order, such as in the row {" | ".join(model[1][c][0] for c in cols)}.')
        return new, ""

    def add(self, sheet, row, new, prev, follow, head):
        """prev and follow: the rows around it as they stand now, (number, cells) or None."""
        if m := re.match(r"(?:number[ _])?format(?:s|ting)?\s*:\s*(?:(?:'?[^'!]+'?!)?([A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?))?", " ".join(new), re.I):
            raise No(f'"{" | ".join(new)[:80]}" says how cells look and is no row, so nothing was changed. Set the look with run_python: from openpyxl import load_workbook; wb = load_workbook(...); ws = wb["{sheet}"]; for row in ws["{m[1] or "B2:B9"}"]: then for c in row: c.number_format = "$#,##0.00", or "yyyy-mm-dd" for days; wb.save(...)')
        numeric = lambda x: x and any(self.kind(there.get((x[0], c)), d) in ("number", "date", "formula") for c, (_, d) in x[1].items())
        there = self.cells(sheet)
        total = lambda x: x and re.match(r"(?:grand |sub)?\s*-?\s*(?:total|sum)\b", next(iter(x[1].values()))[0], re.I)
        near = [x for x in (prev, follow) if x]
        model = next((x for x in near if numeric(x) and not total(x)), next((x for x in near if len(x[1]) == len(new)), near[0] if near else None))
        cols, looks, note = sorted(model[1]) if model else [], {}, ""
        if model:
            line = next(r for r in self.pack.tree(self.sheets[sheet]).iter(S + "row") if int(r.get("r")) == model[0])
            looks = {number(re.match(r"[A-Z]+", c.get("r"))[0]): (c.get("s"), self.kind(c, model[1].get(number(re.match(r"[A-Z]+", c.get("r"))[0]), ("", False))[1]), c.findtext(S + "f")) for c in line.iterfind(S + "c")}
        # The row around it has an empty cell, such as the day under a heading that is new, and this row fills all columns.
        if len(cols) < len(new) == len(head) and set(cols) < set(head):
            cols = list(head)
        if len(cols) > 1 and numeric(model) and not total(model) and not re.match(r"(?:grand |sub)?\s*(?:total|sum)\b", new[0], re.I):
            new, note = self.arranged(sheet, new, cols, looks, model, head)
        if len(cols) != len(new):
            cols = list(head) if len(head) == len(new) else cols[: len(new)] if len(new) < len(cols) else list(range(cols[0] if cols else 1, (cols[0] if cols else 1) + len(new)))
        self.move(sheet, row, 1, below=self.nearer(sheet, row, dict(zip(cols, new)), prev, follow))
        from openpyxl.formula.translate import Translator

        shown, source = [], model and model[0] + (model[0] >= row)
        for col, (style, _, _) in looks.items():
            if style:
                self.cell(sheet, row, col).set("s", style)
        for col, value in zip(cols, new):
            _, like, f = looks.get(col, (None, None, None))
            if formula := as_shown(value)[1]:
                value = "=" + formula
                self.sound(value)
            # A column that is worked out in the rows around it is worked out here too.
            if f and like == "formula" and not value.startswith("=") and re.search(rf"\$?[A-Z]{{1,3}}\$?{model[0]}\b", f):
                value = Translator("=" + Shift(sheet, row, 1).text(f, sheet), f"{letter(col)}{source}").translate_formula(f"{letter(col)}{row}")
            if value.strip():
                value, c = self.parted(sheet, row, col, value, like), self.cell(sheet, row, col)
                like = like or self.day(sheet, col, c, value)
                self.put(c, value, None if like == "formula" or like == "text" and not re.fullmatch(r"[\d.,-]+", model[1].get(col, ("",))[0]) else like)
            shown.append(value)
        self.said.append(f"row {row} is new: {' | '.join(shown)}" + (f". {note}" if note else ""))
        self.said += self.aside
        self.aside = []
        return {c: (v, False) for c, v in zip(cols, new) if v.strip()}

    def finish(self):
        # Old results are no longer true. They are worked out anew.
        for part in self.sheets.values():
            for f in self.pack.tree(part).iter(S + "f"):
                c = f.getparent()
                for v in c.findall(S + "v"):
                    c.remove(v)
                c.attrib.pop("t", None)
            for e in self.pack.tree(part).iter(S + "dimension"):
                e.getparent().remove(e)
                break
        main = self.pack.tree(self.main)
        calc = main.find(S + "calcPr")
        if calc is not None:
            calc.set("fullCalcOnLoad", "1")
        chain = next((p for _, kind, p in self.pack.rels(self.main) if kind == "calcChain"), None)
        if chain:
            self.pack.gone.add(chain)
            for name, key in (("[Content_Types].xml", "PartName"), (posixpath.join(posixpath.dirname(self.main), "_rels", posixpath.basename(self.main) + ".rels"), "Target")):
                tree = self.pack.tree(name)
                for e in list(tree):
                    if (e.get(key) or "").endswith("calcChain.xml"):
                        tree.remove(e)


# An amount, and behind it a day or some words: "165 (2026-07-25)", "$40 - paid in cash". "10 - 12" and "40 h" are none.
BEHIND = re.compile(r"([$€£]?\s?-?\d[\d.,]*(?:\s?(?:[$€£]|USD|EUR|GBP))?)\s*(?:\(([^()]{2,80})\)|(?:[-–—,;:]\s+|\s+on\s+)(\d{4}-\d\d-\d\d|[^\W\d_][^|]{2,80}))")
cut = lambda line: [x.strip() for x in re.split(r"(?:^|(?<=\s))\|(?=\s|$)", re.sub(r"^\s*row \d+:\s*", "", line).strip())]
PLACE = re.compile(r"^(?:'?([^'!|]+)'?!)?([A-Z]{1,3}[1-9]\d*)\s*(?::|(?==)|\s)\s*(.+)$")
SUMS = re.compile(r"([A-Z]{1,3}\d+) =(.+?)(?=, [A-Z]{1,3}\d+ =| and \d+ more$|$)")
tight = lambda f: re.sub(r"\s+", "", f).lower()


def same(said, real):
    """Is this the formula that stands there? A long one is shown cut off, so its beginning is enough."""
    said, real = tight(said), tight(real or "")
    return bool(real) and (said == real or len(said) >= 45 and real.startswith(said))


def as_shown(cell):
    """The value and the formula of a cell as the app shows it: "1200 (=SUM(B2:B3))", "=SUM(B2:B3)" or "1200"."""
    m = re.match(r"^(.{0,80}?)\s*\((=[^|]+)\)$", cell)
    if m and re.search(r"[A-Z]{1,3}\$?\d|[A-Z]\(|^=[\d(]", m[2]):
        return m[1].strip(), m[2][1:].strip()
    return (None, cell[1:].strip()) if len(cell) > 1 and cell[0] == "=" else (cell, None)


def taken_apart(text):
    """The sheet, the rows and the single cells that a text about a workbook speaks of, in any way that the app itself shows them."""
    sheet, rows, cells = None, [], []
    for line in re.split(r"\n| // (?=formulas: |row \d+: |\[sheet )| / (?=row \d+: )", text.replace("\r\n", "\n")):
        line = line.strip()
        if m := MARK.match(line) or re.match(r'^Sheet "(.+)"$', line):
            sheet = m[1].removeprefix("sheet ")
        elif line.startswith("formulas: "):
            cells += [(sheet, a, "=" + f.strip()) for a, f in SUMS.findall(line[10:])]
        elif (m := re.match(r"^([A-Z]{1,3}\d+) \((=.+)\)$", line)):
            cells.append((sheet, m[1], m[2]))
        elif m := re.match(r"^(?:'?([^'!|]+)'?!)?([A-Z]{1,3}[1-9]\d*):$", line):
            cells.append((m[1] or sheet, m[2], ""))
        elif " | " not in line and (m := PLACE.match(re.sub(r"^(?:row|cell) (?=[A-Z]+\d)", "", line))):
            cells.append((m[1] or sheet, m[2], m[3].strip()))
        elif " | " in line and all(re.match(r"^[A-Z]{1,3}\d+: ?", x.strip()) for x in line.split(" | ")):
            # "A3: Total Expenses | B3: =SUM(C2:C9)": the cells of a row, each with its place, as the look before a correction shows them.
            cells += [(sheet, *re.match(r"^([A-Z]{1,3}\d+): ?(.*)$", x.strip()).groups()) for x in line.split(" | ")]
        elif re.match(r"^=.", line) and " | " not in line:
            cells.append((sheet, None, line))
        elif line and not line.startswith("... "):
            n = re.match(r"^(?:\d+: )?row (\d+):", line)
            rows.append((sheet, int(n[1]) if n else None, cut(re.sub(r"^\d+: (?=row )", "", line))))
    return rows, cells


SPOTS = re.compile(r"^(?:cells? )?(?:'?([^'!|\n]+)'?!)?([A-Z]{1,3}[1-9]\d*)(?::([A-Z]{1,3}[1-9]\d*))?$")


def spots(book, old, new):
    """"Budget!A2:A6" as the old text and nothing as the new one: these cells are to be emptied. One cell alone may also get a value."""
    new, sheet, out = new.strip(), None, []
    for x in re.split(r"\s*[,;\n]\s*|\s+and\s+", old.strip()):
        m = SPOTS.match(x)
        if not m:
            return None
        sheet = m[1] or sheet or (next(iter(book.sheets)) if len(book.sheets) == 1 else None)
        name = next((s for s in book.sheets if sheet and s.lower() == sheet.lower()), None)
        if not name:
            return None
        (r, c), (r2, c2) = book.spot(m[2]), book.spot(m[3] or m[2])
        if r2 < r or c2 < c or (r2 - r + 1) * (c2 - c + 1) > 200:
            return None
        out += [(name, f"{letter(k)}{n}") for n in range(r, r2 + 1) for k in range(c, c2 + 1)]
    # "Budget!A2: 5" repeats the place before the value.
    if m := re.match(r"^(?:'?[^'!|\n]+'?!)?([A-Z]{1,3}[1-9]\d*):\s*(.*)$", new):
        if [m[1]] != [a for _, a in out]:
            return None
        new = m[2]
    if re.fullmatch(r"[\s,;|]*|\(?(?:empty|blank|none|null)\)?|\"\"|''", new, re.I):
        new = ""
    elif len(out) != 1 or "\n" in new or " | " in new:
        return None
    return [(s, a, new) for s, a in out if new or book.first.get((s, *book.spot(a))) or book.value(s, *book.spot(a))]


def loose(book, text, old, new, every):
    """The new text and the cells to set, when the old text does not stand there word for word. None when the place is not clear."""
    # "Salary||5400": the same rows without the spaces around their lines.
    if (only := spots(book, old, new)) is not None:
        return text, only
    if all(" | " not in x for x in (old, new)) and re.search(r"\S\|\S|\|\|", old):
        old, new = (re.sub(r"[ \t]*\|[ \t]*", " | ", x) for x in (old, new))
    (rows, cells), (now, sets) = taken_apart(old), taken_apart(new)
    real = lambda sheet, a: book.first.get((sheet, *book.spot(a)))
    if rows:
        lines, at, places, nth = text.split("\n"), None, [], 0
        for i, line in enumerate(lines):
            if m := MARK.match(line.strip()):
                at, nth = m[1].removeprefix("sheet "), 0
            elif re.match(r"^\s*row \d+: ", line) and at in book.values and nth < len(book.values[at]):
                places.append((i, at, *book.values[at][nth]))
                nth += 1

        def fits(want, there):
            (sheet, _, parts), (_, name, n, filled) = want, there
            if sheet and sheet.lower() != name.lower():
                return False
            for cols in (sorted(filled), range(1, max(filled) + 1)):
                got = parts[: len(parts) - next((k for k, x in enumerate(reversed(parts)) if x), 0)]
                if len(got) == len(cols) and all(same(f, book.first.get((name, n, c))) if f else flat(v or "").lower() == flat(filled.get(c, ("",))[0]).lower() for c, (v, f) in zip(cols, map(as_shown, got))):
                    return True
            return False

        found = [k for k in range(len(places) - len(rows) + 1) if all(fits(w, places[k + n]) and places[k + n][1] == places[k][1] for n, w in enumerate(rows))]
        if len(found) > 1:
            found = [k for k in found if all(w[1] is None or w[1] == places[k + n][2] for n, w in enumerate(rows))] or found
        if not found or len(found) > 1 and not every:
            return None
        for k in reversed(found):
            lines[places[k][0] : places[k + len(rows) - 1][0] + 1] = [f"row {n or 0}: " + " | ".join(parts) for _, n, parts in now]
        name = places[found[0]][1]
        text = "\n".join(lines)
        cells = [(s or name, a, v) for s, a, v in cells]
        sets = [(s or name, a, v) for s, a, v in sets]
    elif now or not cells or not sets:
        return None
    out = []
    if not rows and any(a is None for _, a, _ in cells + sets):
        # A formula alone, without its cell: it has to stand in one place, or all of them are meant.
        if len(cells) != 1 or len(sets) != 1 or cells[0][1] or sets[0][1]:
            return None
        found = [(s, r, c) for (s, r, c), f in book.first.items() if same(cells[0][2][1:], f) and (not cells[0][0] or s.lower() == cells[0][0].lower())]
        if not found or len(found) > 1 and not every:
            return None
        return text, [(s, f"{letter(c)}{r}", sets[0][2]) for s, r, c in found]
    known = {}
    for sheet, a, value in [] if rows else cells:
        r, c = book.spot(a)
        there = [s for s in book.sheets if (not sheet or s.lower() == sheet.lower()) and (same(value.lstrip("= "), book.first.get((s, r, c))) if (s, r, c) in book.first else flat(value).lower() == flat(book.value(s, r, c)).lower())]
        if len(there) != 1:
            return None
        known[a] = there[0]
    for sheet, a, value in sets:
        name = next((s for s in book.sheets if sheet and s.lower() == sheet.lower()), known.get(a) or (len(set(known.values())) == 1 and next(iter(known.values()))) or None)
        if not name or a is None:
            return None
        if re.match(r"^=\s*=|^[A-Z]+\(", value):
            value = "=" + value.lstrip("= ")
        if re.fullmatch(r"\((?:empty|blank)\)", value, re.I):
            value = ""
        # What the text only repeats is no change.
        if not (real(name, a) and same(value.lstrip("= "), real(name, a))) and not (rows and any(x[1] == a and x[2] == value for x in cells)):
            out.append((name, a, value))
    return text, out + (left_out(book, cells, sets, known) if known else [])


def by_place(book, old, new):
    """"row 14: 2 | South | 99.5" became "A14: 2 | B14: South | C14: 99.5", and the cells held the words "A14: 2" afterwards. The old rows with the place
    of each cell, when the new text names places and the rows are found in one place."""
    (rows, cells), (now, sets) = taken_apart(old), taken_apart(new)
    if cells or not rows or now or not sets or any(a is None for _, a, _ in sets):
        return old
    numbers, out = {int(re.sub(r"\D", "", a)) for _, a, _ in sets}, []
    for sheet, n, parts in rows:
        n = n or (min(numbers) if len(rows) == len(numbers) == 1 else 0)
        found = [(s, filled) for s in book.sheets if not sheet or s.lower() == sheet.lower() for at, filled in book.values[s] if at == n and len(filled) == len(parts) and all(
            same(f, book.first.get((s, n, c))) if f else flat(v or "").lower() == flat(filled[c][0]).lower() for c, (v, f) in zip(sorted(filled), map(as_shown, parts)))]
        if len(found) != 1:
            return old
        name, filled = found[0]
        out += [f"[sheet {name}]"] + [f"{letter(c)}{n}: " + (f"={f.lstrip('= ')}" if (f := book.first.get((name, n, c))) else flat(filled[c][0])) for c in sorted(filled)]
    return "\n".join(out) if numbers <= {n or min(numbers) for _, n, _ in rows} else old


def left_out(book, cells, sets, known):
    """"A19: 1 | C19: Steel | F19: 0" became "A19: 1 | C19: Steel | D19: 0", and the 0 stood in F19 as well afterwards (issue 424). The cells of a row that
    the new text leaves out are emptied: when their value moved to another cell, when nothing else changes, or when the new text still gives most of the row.
    "C19: Wood" alone for a row of three cells only says what changes, so the others stay."""
    number, word, out = lambda a: re.sub(r"\D", "", a), lambda v: flat(v.strip().lstrip("= ")).lower(), []
    was, new = ({a: word(v) for _, a, v in x} for x in (cells, sets))
    changes = any(was.get(a) != v for a, v in new.items())
    for n in dict.fromkeys(number(a) for _, a, _ in cells):
        old = {a: v for _, a, v in cells if number(a) == n}
        stays = [a for a in old if a in new]
        gone = {a: v for a, v in old.items() if a not in new and v.strip()}
        # "D14: 99.5" became "C14: 99.5": as many cells as before, all of them others.
        whole = not stays and len(old) == sum(number(a) == n for a in new)
        if not gone or not stays and not whole:
            continue
        came = [v for a, v in new.items() if number(a) == n and a not in old and v]
        most = len(stays) > len(gone) and next(iter(old)) in new
        for a, v in gone.items():
            moved = word(v) in came and (bool(stays) or (known[a], *book.spot(a)) not in book.first)
            # A formula is not lost over a row that was only written shorter.
            if moved or not changes or most and (known[a], *book.spot(a)) not in book.first:
                out.append((known[a], a, ""))
            if moved:
                came.remove(word(v))
    return out


def longer(text, old, new):
    """Old: rows 1 and 2. New: rows 1 to 7, and 3 to 6 are the ones that stand below already. They are the same rows, so the old text takes them in."""
    number = lambda line: int(m[1]) if (m := re.match(r"^\s*(?:\d+: )?row (\d+): ", line)) else None
    was, now = ([x for x in t.replace("\r\n", "\n").split("\n") if x.strip()] for t in (old, new))
    if len(was) < 1 or len(now) <= len(was) or any(number(x) is None for x in was + now) or number(was[0]) != number(now[0]):
        return old
    if any(b != a + 1 for t in (was, now) for a, b in zip(map(number, t), list(map(number, t))[1:])):
        return old
    cells = lambda line: [flat(x).lower() for x in cut(line) if x]
    name = lambda line: (cells(line) or [""])[0]
    lines = text.split("\n")
    tidy = [bare(x) for x in was]
    found = [i for i in range(len(lines)) if [bare(x) for x in lines[i : i + len(was)]] == tidy and number(lines[i]) == number(was[0])]
    if len(found) != 1:
        return old
    end, rest, more = found[0] + len(was), now[len(was) :], []
    names = [name(x) for x in lines if number(x) is not None]
    # "Expense" stands in front of many rows. There all the words of the row have to be the same ones.
    alike = lambda a, b: bool(name(a)) and name(a) == name(b) and (names.count(name(a)) == 1 or all(x in cells(b) for x in cells(a) if re.search(r"[^\W\d]", x)) and len([x for x in cells(a) if re.search(r"[^\W\d]", x)]) > 1)
    # Only rows that follow at once, each with its own number and its own name.
    while end < len(lines) and rest and number(lines[end]) == number(rest[0]) and alike(lines[end], rest[0]):
        more.append(lines[end])
        end, rest = end + 1, rest[1:]
    # A total that comes later in the new text is still the one of the file.
    if more and rest and end < len(lines) and number(lines[end]) is not None and any(alike(lines[end], x) for x in rest[1:]):
        more.append(lines[end])
    return "\n".join(lines[found[0] : found[0] + len(was)] + more) if more else old


# A line of a Python script.
CODE = re.compile(r"(?:import [\w., ]+$|from [\w.]+ import .|(?:for .+ in .+|with .+|if .+|def \w+\(.*\)):$|[A-Za-z_]\w* = [\w.]+[(\[]|[A-Za-z_]\w*\.[\w.]+\(.*\)(?:\.\w+)*(?: = .+)?$|\w+\[.+\](?:\.\w+)* = .)")


LISTED = re.compile(r'^\s*(?:["\']?(?:headers?|headings?|columns?|rows?|row \d+)["\']?\s*:\s*)?(\[.*\])\s*,?\s*$')


def as_lines(text):
    """'headers: ["Category", "Amount"]' is the way build_spreadsheet takes a row, and here it is "Category | Amount"."""
    out = []
    for line in text.replace("\r\n", "\n").split("\n"):
        if not line.strip():
            continue
        m = LISTED.match(line)
        try:
            row = json.loads(m[1]) if m else None
        except ValueError:
            return None
        rows = row if row and all(isinstance(x, list) for x in row) else [row]
        if not row or any(not r or any(isinstance(x, (list, dict)) for x in r) for r in rows):
            return None
        out += [" | ".join("" if x is None else str(x) for x in r) for r in rows]
    return "\n".join(out) or None


def only_signs(old, new, text):
    """The sign of the money where a new text says "$5,400.00" for 5400 of the file and nothing else is different, or ""."""
    form = r"(?<![\w.,])[$€£¥₹]\s?-?\d[\d,]*(?:\.\d+)?(?![\w.])|(?<![\w.,$€£¥₹])-?\d[\d,]*(?:\.\d+)?(?![\w.])"
    def level(s):
        s = re.sub(r"\s*\((?:in |as )?(?:currency|dollars?|euros?)?\s*(?:[$€£¥₹]?#,##0(?:\.0+)?)?\)", "", s)
        s = re.sub(form, lambda m: str(float(re.sub(r"[^0-9.-]", "", m[0]))) if len(m[0]) < 16 else m[0], s)
        return re.sub(r"\s+", " ", s).strip()
    a, b = re.findall(r"[$€£¥₹]\s?-?\d", old), re.findall(r"[$€£¥₹]\s?-?\d", new)
    # Amounts that the file does not hold are a mistake of another kind, and the text says that.
    there = set(re.findall(r"-?\d+\.\d+", level(text)))
    return b[0][0] if len(b) > len(a) and level(old) == level(new) and all(level(x).lstrip("$€£¥₹ ") in there for x in re.findall(r"[$€£¥₹]\s?-?\d[\d,]*(?:\.\d+)?", new)) else ""


def signed(path, text, sign):
    """The amounts stay the same numbers and get the look that the text shows."""
    import contextlib
    import io

    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime", "python"))
    import fc_look

    try:
        with contextlib.redirect_stdout(io.StringIO()):
            new = fc_look.money(path, sign)
    except ValueError as e:
        raise No(str(e))
    if not new:
        raise No(f"The amounts show the sign {sign} already, and their values are the same in both texts. Nothing was changed.")
    return {"before": text, "said": [f"{len(new)} amounts have a currency format with {sign} now ({', '.join(new[:6])}{' and more' if len(new) > 6 else ''}), and their values stay the same numbers"], "kept": []}


def told(text):
    """{(sheet, cell): formula} of the lines that begin with "formulas:"."""
    return {(s, a): v for s, a, v in taken_apart("\n".join(x for x in text.replace("\r\n", "\n").split("\n") if MARK.match(x.strip()) or x.strip().startswith("formulas: ")))[1]}


def edit_book(book, was, now, sets=()):
    kept = []
    for part, lines in was.items():
        new, name = now.get(part), part.removeprefix("sheet ")
        if new is None or [cut(x) for x in new] == [cut(x) for x in lines]:
            continue
        if name not in book.sheets or len(book.values.get(name, [])) != len(lines):
            raise No(f'The sheet "{name}" cannot be changed this way.')
        # "Apply formatting:" and the lines of a script came as new rows below the totals.
        fresh = [x for x in ([flat(" ".join(cut(x))) for x in new]) if CODE.match(x)]
        if len(fresh) > 1 and not any(CODE.match(flat(" ".join(cut(x)))) for x in lines):
            raise No(f'"{fresh[0][:80]}" and the lines with it are a script and no rows, so nothing was changed. Run them with run_python instead, and give edit only the rows of the sheet.')
        lines = book.inserted(name, lines, new)
        rows = book.values[name]
        head = sorted(max((r[1] for r in rows[:5]), key=len, default={}))
        steps, off, last = pairs([" | ".join(cut(x)) for x in lines], [" | ".join(cut(x)) for x in new]), 0, None
        for n, (i, j) in enumerate(steps):
            if i is None:
                ahead = next((rows[x] for x, _ in steps[n + 1 :] if x is not None), None)
                ahead = ahead and (ahead[0] + off, ahead[1])
                at = last[0] + 1 if last else ahead[0] if ahead else 1
                last = (at, book.add(name, at, cut(new[j]), last, ahead, head))
                off += 1
                continue
            row, cells = rows[i][0] + off, rows[i][1]
            if j is None:
                book.move(name, row, -1)
                book.said.append(f"row {row} is gone: {' | '.join(v for v, _ in cells.values())[:100]}")
                off -= 1
                continue
            if cut(lines[i]) != cut(new[j]):
                kept += book.change(name, row, cells, cut(new[j]), head, rows[i][0])
            last = (row, cells)
    # Names that become numbers in several rows at once are meant that way.
    if len(book.over) == 1:
        raise No(book.over[0])
    for name, a, value in sets:
        c = book.cell(name, *book.spot(a))
        f, date = c.find(S + "f"), next((d for r, cells in book.values.get(name, []) for k, (_, d) in cells.items() if (r, k) == book.spot(a)), False)
        if f is not None and (same(value[1:], f.text) if value.startswith("=") else True):
            if not value.startswith("="):
                kept.append(f"{a} ={f.text}")
            continue
        book.sound(value)
        was_there = f"={f.text}" if f is not None else book.value(name, *book.spot(a)) or "(empty)"
        book.put(c, value, None if f is not None else book.kind(c, date))
        book.said.append(f"{a} {was_there} is now {value or 'empty'}")
    for sheet, col, name, r in book.fresh:
        lines, none = {}, []
        for (n, k), c in book.cells(sheet).items():
            if len(c):
                lines.setdefault(n, {})[k] = c
        while r in lines:
            # A row of totals needs no day and no name.
            if col not in lines[r] and not any(re.match(r"\s*(?:SUM|SUBTOTAL)\(", c.findtext(S + "f") or "") for c in lines[r].values()):
                none.append(r)
            r += 1
        if none:
            book.said.append(f'"{name}" is still empty in {letter(col)}{none[0]}' + (f" to {letter(col)}{none[-1]}" if len(none) > 1 else "") + ": fill in what is known, one value for each row")
    if kept and not book.said:
        raise No(f"{', '.join(kept[:4])} {'are formulas' if len(kept) > 1 else 'is a formula'}, so the number comes from the cells it uses. Nothing was changed. Change those cells, or give a new formula that begins with =.")
    book.finish()
    return book.said, [k for k in kept]


def run(job):
    path, ext = job["path"], os.path.splitext(job["path"])[1].lower()
    book = ext in (".xlsx", ".xlsm")
    parts = reader.text(path, job["cache"])
    whole = text = "\n\n".join(("" if place == "text" else f"[{place}]\n") + body.replace("\r\n", "\n").strip() for place, body in parts)
    if ext in (".docx", ".docm"):
        # What is read from the pictures of a Word file stands behind its text. It is shown, but it cannot be changed.
        text, seen = apart(text)
        if "content" in job:
            job["content"], given = apart(job["content"])
            # Which pictures were not read yet may have changed since the file was shown.
            if any(x.strip() not in seen and not SEEN.match(x.strip()) for x in given.split("\n")):
                raise No(IN_PICTURE)
        elif job["old"].strip() and job["old"].strip() in seen and job["old"] not in text:
            raise No(IN_PICTURE)
    pack, data, sets = Package(path), None, []
    if book and "old" in job and job["old"] not in text and (rows := as_lines(job["old"])) and (more := as_lines(job["new"]) or " | " in job["new"] and job["new"]):
        job["old"], job["new"] = rows, more
    if book and "old" in job:
        job["old"] = longer(text, job["old"], job["new"])
    if book:
        data = Book(pack)
        data.plain_formulas()
        if "old" in job and not job.get("all"):
            job["old"] = by_place(data, job["old"], job["new"])
    try:
        now = job["content"] if "content" in job else replaced(text, job["old"], job["new"], job.get("all"))
        if book:
            before = told(text)
            sets = [(s, a, v) for (s, a), v in told(now).items() if s in data.sheets and not (before.get((s, a)) and same(v[1:], before[s, a][1:]))]
    except No:
        found = loose(data, text, job["old"], job["new"], job.get("all")) if book else None
        if not found and book and (sign := only_signs(job["old"], job["new"], text)):
            return signed(path, text, sign)
        if not found:
            raise
        now, sets = found
    a, b = split(text), split(now)
    if "content" in job:
        size, left = sum(map(len, a.values())), sum(1 for k, v in a.items() for i, j in pairs(v, b.get(k, v)) if i is not None and j is not None)
        if "text" in b and "text" not in a or left < size * 0.5:
            raise No("The new content is another text than the one in the file, and most of the file would be lost. Nothing was changed. To change single places use edit with the lines as read shows them.")
    extra = [k for k in b if k not in a and k != "text"]
    if extra:
        raise No(f"There is no {extra[0]} in the file. Nothing was changed. A new {extra[0].split()[0]} is added with run_python ({'openpyxl' if book else 'python-pptx'}).")
    if a == b and not sets:
        raise No("Both texts are the same for this file. Nothing was changed.")
    said, kept = edit_book(data, a, b, sets) if book else (edit_words(pack, a, b, ext in (".pptx", ".pptm")), [])
    if not said:
        raise No("Nothing in the file would change. Nothing was changed.")
    pack.save()
    return {"before": whole, "said": said, "kept": kept}


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        out = run(json.load(sys.stdin))
    except No as e:
        out = {"error": str(e)}
    except Exception as e:
        out = {"error": f"The file could not be changed this way ({type(e).__name__}: {str(e)[:200]}). Nothing was changed."}
    print(json.dumps(out))
