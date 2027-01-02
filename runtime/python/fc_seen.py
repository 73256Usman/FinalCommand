"""What a script really left behind, and what a failed call would have needed. For the model to read."""
import functools
import os
import re
import sys


def _cut(value, size=28):
    # A day without a time is a day. "2026-04-01 00:00:00" ended up in answers as something to be put right.
    text = "" if value is None else re.sub(r"^(\d{4}-\d\d-\d\d) 00:00:00$", r"\1", " ".join(str(value).split()))
    return text if len(text) <= size else text[: size - 1] + "…"


def _row(cells):
    return " | ".join(_cut(c) for c in cells[:8]) + (" | …" if len(cells) > 8 else "")


def _ends(rows):
    return rows if len(rows) <= 8 else rows[:4] + ["…"] + rows[-3:]


def _spread(rows, first=1):
    """Rows of a sheet with empty columns between the filled ones, as "H2: 22 | Q2: 11". Values that stood in Q to V were cut off behind seven empty columns."""
    from openpyxl.utils import get_column_letter

    return [" | ".join(f"{get_column_letter(c)}{n}: {_cut(v)}" for c, v in [(c, v) for c, v in enumerate(r, 1) if v is not None][:10]) + (" | …" if sum(v is not None for v in r) > 10 else "") for n, r in enumerate(rows, first)]


def _sheet(path):
    # Loading a large workbook takes longer than writing it, and the time of the script is still running.
    if os.path.getsize(path) > 1 << 20:
        return f"large, with the sheets: {', '.join(_content(path)[0])}"
    import openpyxl

    book = openpyxl.load_workbook(path)
    out = []
    for sheet in book.worksheets[:5]:
        top = [list(r) for r in sheet.iter_rows(max_row=min(sheet.max_row, 4 if sheet.max_row > 8 else 8), values_only=True)]
        end = [list(r) for r in sheet.iter_rows(min_row=sheet.max_row - 2, values_only=True)] if sheet.max_row > 8 else []
        used = [any(r[c] is not None for r in top + end) for c in range(sheet.max_column)]
        # An empty column on the left or between the filled ones, and more columns than are shown.
        wide = len(used) > 8 and any(used) and not all(used[: len(used) - used[::-1].index(True)])
        rows = _spread(top) if wide else [_row(r) for r in top]
        if end:
            rows += ["…"] + (_spread(end, sheet.max_row - 2) if wide else [_row(r) for r in end])
        extra = f", {len(sheet._charts)} chart" if getattr(sheet, "_charts", None) else ""
        out.append(f'sheet "{sheet.title}", {sheet.max_row} rows{extra}: ' + " / ".join(rows))
    return "; ".join(out)


def looks(path):
    """The number formats that the cells of a workbook already have. A script that sets them once more changes nothing, and it looked as if they would not stay."""
    if not path.lower().endswith((".xlsx", ".xlsm")) or os.path.getsize(path) > 1 << 20:
        return ""
    import openpyxl

    said = []
    for sheet in openpyxl.load_workbook(path).worksheets[:5]:
        for col in sheet.iter_cols(max_col=min(sheet.max_column, 12), max_row=min(sheet.max_row, 2000)):
            forms = {}
            for c in col:
                if c.value is not None and c.number_format not in ("General", "@"):
                    forms.setdefault(c.number_format, []).append(c.row)
            said += [f"{sheet.title}!{col[0].column_letter}{rows[0]}" + (f":{col[0].column_letter}{rows[-1]}" if len(rows) > 1 else "") + f" as {form}" for form, rows in forms.items()]
    return f". These cells already have a number format, and it stands: {'; '.join(said[:10])}. If only that was wanted, it is done and needs no further script" if said else ""


def _word(path):
    import docx

    doc = docx.Document(path)
    parts, empty, last = [], [], None
    for item in doc.element.body:
        kind = item.tag.rsplit("}", 1)[-1]
        if kind == "p":
            from docx.text.paragraph import Paragraph

            p = Paragraph(item, doc)
            level = re.match(r"(?:Heading|Title)\s*(\d*)", p.style.name or "") if p.style is not None else None
            if level and p.text.strip():
                depth = int(level[1] or 0)
                if last and depth <= last[1] and depth:
                    empty.append(last[0])
                last = (_cut(p.text, 40), depth) if depth else None
                parts.append(_cut(p.text, 40))
            elif p.text.strip() or item.xpath(".//*[local-name()='drawing']"):
                last = None
        elif kind == "tbl":
            last = None
    if last:
        empty.append(last[0])
    said = [f"headings: {', '.join(parts[:14])}" if parts else "no headings", f"{sum(len(p.text.split()) for p in doc.paragraphs)} words"]
    if doc.tables:
        said.append("tables: " + ", ".join(f"{len(t.rows)}x{len(t.columns)}" for t in doc.tables[:6]))
    said.append(f"{len(doc.inline_shapes)} pictures")
    if empty:
        said.append("NOTHING stands under: " + ", ".join(empty[:8]))
    return "; ".join(said)


def _slides(path):
    import pptx

    show, bare = pptx.Presentation(path), []
    said = []
    for number, slide in enumerate(show.slides, 1):
        head = slide.shapes.title
        title = head.text_frame.text if head is not None else ""
        words = [s.text_frame.text for s in slide.shapes if s.has_text_frame and s.text_frame.text.strip()]
        # One text box may hold the title and all points, so lines count and not boxes.
        lines = [x for s in slide.shapes if s.has_text_frame and (head is None or s.shape_id != head.shape_id) for x in s.text_frame.text.splitlines() if x.strip()]
        full = len(lines) > (0 if title.strip() else 1) or any(len(x) > 120 for x in lines)
        more = [n for n, k in (("picture", 13), ("table", 19), ("chart", 3)) if any(s.shape_type == k for s in slide.shapes)]
        said.append(f"{number} {_cut(title or (words[0] if words else '(no text)'), 34)}" + (f" [{', '.join(more)}]" if more else ""))
        if number > 1 and not full and not more:
            bare.append(str(number))
    return f"{len(said)} slides: " + "; ".join(said[:14]) + (f"; NOTHING but a title on slide {', '.join(bare[:8])}" if bare else "")


def _pages(path):
    import pypdf

    pages = pypdf.PdfReader(path).pages
    text = pages[0].extract_text() if len(pages) else ""
    return f"{len(pages)} pages, starts with: {_cut(text, 90)}" if text.strip() else f"{len(pages)} pages, no text on the first one"


# "## Risks", "**Goal**" and "|---|---|" printed as they are: marks of a text file, which fpdf and reportlab do not turn into a look.
MARKS = re.compile(r"(?m)^[ \t]*(#{2,6} \S.*)$|(?<![\w*])(\*\*(?=\S)[^*\n]{0,200}(?:\n[^*\n]{1,200})?[^\s*]\*\*)(?![\w*])|^[ \t]*(\|(?: ?:?-{2,}:? ?\|)+)[ \t]*$")


def crossed(path):
    """What nobody can read on the first pages of a PDF: words beyond the edge, and words that are printed over each other. And raw marks."""
    import ctypes
    import functools
    import itertools
    import time

    import pypdfium2 as pdfium
    import pypdfium2.raw as raw

    @functools.cache
    def pale(text):
        r, g, b, a = (ctypes.c_uint() for _ in range(4))
        raw.FPDFPageObj_GetFillColor(ctypes.cast(text, raw.FPDF_PAGEOBJECT), r, g, b, a)
        return a.value < 128 or 170 < min(r.value, g.value, b.value) < 250

    def pairs(boxes):
        """Two texts of about the same size at one place. A large pale word behind the page is a watermark."""
        boxes = sorted(boxes, key=lambda b: b[1])
        for k, a in enumerate(boxes):
            if time.process_time() > end:
                return
            for b in itertools.islice(boxes, k + 1, None):
                if b[1] >= a[3]:
                    break
                wide, high = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - b[1]
                if wide > 0.5 * min(a[2] - a[0], b[2] - b[0], 6) and high > 0.5 * min(a[3] - a[1], b[3] - b[1]) and 0.4 < (a[3] - a[1]) / (b[3] - b[1]) < 2.5:
                    yield a, b

    doc, got, end = pdfium.PdfDocument(path), {"cut": [], "over": [], "marks": []}, time.process_time() + 1.5
    try:
        # Only what scripts and tools of this app make a PDF with (fpdf gives no name). The pages of other programs are the person's own.
        by = got["by"] = f"{doc.get_metadata_value('Producer')} {doc.get_metadata_value('Creator')}".strip()
        if not re.search(r"(?i)^$|fpdf|HeadlessChrome|matplotlib|reportlab", by):
            return got
        for n in range(min(len(doc), 30)):
            text, (left, low, right, high) = doc[n].get_textpage(), doc[n].get_bbox()
            # A page that Chrome printed was made from a formatted text, and its marks belong to an example in it.
            if "HeadlessChrome" not in by and "matplotlib" not in by:
                raws = [" ".join(next(filter(None, m.groups())).split()) for m in MARKS.finditer(text.get_text_range().replace("\r", "")[:60000])]
                if raws:
                    got["marks"].append([n + 1, raws[0][:60], len(raws)])
            runs = [r for r in (text.get_rect(i) for i in range(text.count_rects())) if r[2] > r[0] and r[3] > r[1]]
            # Nearly every page is in order, and this shows it at once.
            if not any(r[0] < left or r[1] < low or r[2] > right or r[3] > high for r in runs) and not next(pairs(runs), None):
                continue
            chars, box = {}, raw.FS_RECTF()
            for i in range(text.count_chars()):
                sign, of = chr(raw.FPDFText_GetUnicode(text, i)), ctypes.cast(raw.FPDFText_GetTextObject(text, i), ctypes.c_void_p).value
                if sign.strip() and raw.FPDFText_GetLooseCharBox(text, i, box) and box.right > box.left and box.top > box.bottom:
                    chars[i] = (box.left, box.bottom, box.right, box.top, i, sign, of)

            def word(i):
                """The whole word around a letter. Some programs write a word in several pieces, close together."""
                joined = lambda a, b: a in chars and b in chars and (chars[a][6] == chars[b][6] or (abs(chars[b][0] - chars[a][2]) < 0.2 * (chars[a][3] - chars[a][1]) and abs(chars[b][1] - chars[a][1]) < 1))
                a = b = i
                while joined(a - 1, a):
                    a -= 1
                while joined(b, b + 1):
                    b += 1
                return a, "".join(chars[k][5] for k in range(a, b + 1))

            letters = [c for c in chars.values() if c[5].isalnum()]
            out, last = [], None
            for a, w in dict.fromkeys(word(c[4]) for c in letters if not (left <= (c[0] + c[2]) / 2 <= right and low <= (c[1] + c[3]) / 2 <= high)):
                # Words that were written in one go are said in one go.
                out[-1:] = [f"{out[-1]} {w}"] if last == (a, chars[a][6]) else [*out[-1:], w]
                last = (a + len(w) + 1, chars[a][6])
            if sum(map(len, out)) > 2:
                got["cut"].append([n + 1, list(dict.fromkeys(out))])
            over = {}
            for a, b in pairs(letters):
                # The same letter twice is a shadow or an outline, and a pale one behind a dark one a watermark.
                if a[6] != b[6] and a[5] != b[5] and pale(a[6]) == pale(b[6]):
                    two = tuple(sorted((word(a[4]), word(b[4]))))
                    over[two] = over.get(two, 0) + 1
            # A single letter in another one is a sign, such as in the logo of LaTeX.
            if over := dict.fromkeys((a[1], b[1]) for (a, b), times in over.items() if times > 1 and a != b):
                got["over"].append([n + 1, list(over)])
            if time.process_time() > end:
                break
    finally:
        doc.close()
    return got


def _json(path):
    import json

    if os.path.getsize(path) > 8 << 20:
        return ""
    with open(path, encoding="utf-8-sig") as f:
        data = json.load(f)
    if not isinstance(data, (dict, list)):
        return ""
    said = "an empty list" if data == [] else "an empty object" if data == {} else f"{len(data)} {'entries' if isinstance(data, list) else 'keys'}"
    # What the entries are called shows at once whether the file has the form that was asked for.
    if isinstance(data, dict) and data:
        said += f": {', '.join(_cut(k) for k in list(data)[:6])}" + (", …" if len(data) > 6 else "")
        first = next(iter(data.values()))
        if isinstance(first, dict) and first:
            said += f"; in the first: {', '.join(_cut(k) for k in list(first)[:6])}"
    elif data and isinstance(data[0], dict):
        said += f", each with {', '.join(_cut(k) for k in list(data[0])[:8])}"
    gaps = _hollow(data)
    return said + (f"; {gaps} of the values {'is' if gaps == 1 else 'are'} null, so check whether they are really unknown" if gaps else "")


def _bare(rows):
    """Columns in which some rows hold nothing, or only the word None that a script writes for nothing."""
    out = []
    for i, name in enumerate(rows[0]):
        gone = [r for r in rows[1:] if len(r) > i and r[i].strip() in ("", "None", "nan", "NaN", "NaT", "null", "undefined")]
        if gone and len(rows) > 3 and len(gone) <= 0.7 * len(rows):
            out.append(f"{_cut(name)} has NO value in {len(gone)} rows ({', '.join(_cut(r[0]) for r in gone[:4])})")
    return "; " + "; ".join(out[:3]) if out else ""


def _table(path):
    import csv

    if os.path.getsize(path) > 30 << 20:
        return ""
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        mark = "\t" if path.lower().endswith(".tsv") else ";" if sample.split("\n")[0].count(";") > sample.split("\n")[0].count(",") else ","
        rows = [r for r in csv.reader(f, delimiter=mark) if r]
    if not rows:
        return "empty"
    if len(rows) == 1:
        return f"ONLY the header {_row(rows[0])}, NO rows. The script found nothing to write"
    odd = sum(len(r) != len(rows[0]) for r in rows)
    return f"{len(rows) - 1} rows under the header: " + " / ".join(_ends([_row(r) for r in rows])) + _bare(rows) + (f"; {odd} rows have another number of columns than the header" if odd else "")


def _picture(path):
    from PIL import Image

    with Image.open(path) as image:
        size = f"{image.width}x{image.height} pixels"
        if image.width * image.height < 40_000_000 and len(image.convert("RGB").resize((64, 64)).getcolors(4096) or []) == 1:
            return size + ", only one colour, so it is EMPTY"
        return size


def _calendar(path):
    with open(path, encoding="utf-8-sig", errors="replace") as f:
        text = re.sub(r"\r?\n[ \t]", "", f.read(4 << 20))
    said = []
    for part in text.split("BEGIN:VEVENT")[1:]:
        day, title = re.search(r"(?m)^DTSTART[^:\n]*:(\S+)", part), re.search(r"(?m)^SUMMARY[^:\n]*:(.*)", part)
        said.append(f"{day[1] if day else 'NO start'} {_cut(title[1].strip() if title else 'NO title', 40)}")
    if not said:
        return "NO entries"
    odd = [k for k in ("BEGIN:VCALENDAR", "VERSION:", "PRODID:", "UID:", "DTSTAMP:", "END:VCALENDAR") if k not in text]
    return f"{len(said)} {'entry' if len(said) == 1 else 'entries'}: " + "; ".join(said[:14]) + (f" and {len(said) - 14} more" if len(said) > 14 else "") + (f"; {', '.join(odd)} is missing, so many calendars refuse it" if odd else "")


def _page(path):
    with open(path, encoding="utf-8-sig", errors="replace") as f:
        text = f.read(8 << 20)
    bare = re.sub(r"(?s)<(script|style)\b.*?</\1>|<!--.*?-->", " ", text)
    tables = [len(re.findall(r"<tr\b", t)) for t in re.findall(r"(?is)<table\b.*?</table>", bare)]
    lost = []
    for link in dict.fromkeys(re.findall(r"(?i)<(?:img|script|link|source|video|audio|iframe)\b[^>]*?\b(?:src|href)\s*=\s*[\"']([^\"'#?]+)", text)):
        from urllib.parse import unquote

        if not re.match(r"(?i)[a-z][a-z0-9+.-]*:|//|/", link) and "{" not in link and not os.path.exists(os.path.join(os.path.dirname(os.path.abspath(path)), unquote(link))):
            lost.append(link)
    if "\0" in text:
        return "holds the bytes of a picture or program in the middle of the text, so no browser and no tool can read it. Show a picture with <img src='name.png'> and leave its bytes out"
    said = [f"{len(tables)} table{'s' if len(tables) != 1 else ''}" + (f" with {', '.join(map(str, tables[:6]))} rows" if tables else ""), f"{len(re.findall(r'(?i)<(?:img|svg|canvas)', bare))} pictures"]
    if lost:
        said.append(f"NOT there: {', '.join(lost[:5])}, which the page needs beside it")
    return "; ".join(said)


_TOOLS = {
    ".pptx": ("PowerPoint file", "from pptx import Presentation; p = Presentation(); s = p.slides.add_slide(p.slide_layouts[5]); s.shapes.title.text = '…'; s.shapes.add_picture(…); p.save(path)"),
    ".docx": ("Word file", "from docx import Document; d = Document(); d.add_heading('…'); d.add_paragraph('…'); d.save(path)"),
    ".xlsx": ("Excel file", "import openpyxl; wb = openpyxl.Workbook(); wb.active.append([…]); wb.save(path)"),
    ".pdf": ("PDF", "from fpdf import FPDF; p = FPDF(); p.add_page(); p.set_font('Helvetica', size=12); p.multi_cell(0, 6, '…'); p.output(path)"),
    ".png": ("picture", "from PIL import Image, or plt.savefig(path)"),
    ".jpg": ("picture", "from PIL import Image, or plt.savefig(path)"),
}


def what_is(data):
    """What the first bytes of a file say about it."""
    if data[:15] == b"SQLite format 3":
        return "an SQLite database"
    for head, name in ((b"%PDF", "a PDF"), (b"PK\x03\x04", "a zip or Office file"), (b"\x89PNG", "a PNG picture"), (b"\xff\xd8\xff", "a JPG picture"), (b"GIF8", "a GIF picture"), (b"\x1f\x8b", "a gzip file"), (b"Rar!", "a RAR archive"), (b"7z\xbc\xaf", "a 7z archive"), (b"MZ", "a Windows program"), (b"PAR1", "a parquet table"), (b"\xd0\xcf\x11\xe0", "an old Office file")):
        if data.startswith(head):
            return name
    if re.match(rb"(?is)\s*(?:<!doctype html|<html|<body|<h1|<div)", data):
        return "a web page (HTML text)"
    if b"\0" in data[:2000]:
        return ""
    return "plain text" if data.strip() else "empty"


def _really(path, error):
    """The reason in plain words why a new file cannot be opened, and how such a file is made."""
    kind = os.path.splitext(path)[1].lower().replace(".jpeg", ".jpg")
    with open(path, "rb") as f:
        real = what_is(f.read(2048))
    want, how = _TOOLS.get(kind, ("", ""))
    if want and real:
        own = {".pdf": "a PDF", ".png": "a PNG picture", ".jpg": "a JPG picture"}.get(kind, "a zip or Office file")
        if real != own:
            return f"NOT a {want} but {real}, so nobody can open it. The library for it is installed: {how}"
        return f"a damaged {want}: {_cut(error, 120)}"
    return f"cannot be opened: {_cut(error, 120)}"


_LOOK = {".ics": _calendar, ".html": _page, ".htm": _page, ".xlsx": _sheet, ".docx": _word, ".pptx": _slides, ".pdf": _pages, ".csv": _table, ".tsv": _table, ".json": _json, ".png": _picture, ".jpg": _picture, ".jpeg": _picture}


def inside(path):
    """A line about the content of a file that the script just wrote. Empty when there is nothing to say."""
    look = _LOOK.get(os.path.splitext(path)[1].lower())
    if not look:
        return ""
    try:
        said = look(path)
    except Exception as error:
        return f" ({_really(path, error)})"
    return f" ({said[:900]})" if said else ""


def _content(path):
    """Sheets and formulas of a workbook, without the time that openpyxl needs for a large one."""
    import zipfile

    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        sheets = re.findall(r'<sheet\b[^>]*\bname="([^"]*)"', z.read("xl/workbook.xml").decode("utf-8", "replace"))
        formulas = sum(len(re.findall(rb"<f[\s>/]", z.read(n))) for n in names if re.match(r"xl/worksheets/[^/]+\.xml$", n) and z.getinfo(n).file_size < 60 << 20)
        charts = sum(1 for n in names if re.search(r"charts/chart\d*\.xml$", n))
    return sheets, formulas, charts


def _renamed(old, new):
    """Sheets that only got another name, and which: what stood in them is still there. A library that writes the whole file
    anew takes its own name and fewer formats, and that is no new name for the old sheet."""
    import zipfile
    from collections import Counter

    import openpyxl

    books, looks = [], []
    for path in (old, new):
        with zipfile.ZipFile(path) as z:
            looks.append(z.read("xl/styles.xml").count(b"<xf "))
        # The kept copy ends in .bak, and openpyxl only takes such a name as an open file.
        with open(path, "rb") as f:
            books.append([(s.title, Counter(str(v) for row in s.iter_rows(values_only=True) for v in row if v is not None and not str(v).startswith("="))) for s in openpyxl.load_workbook(f).worksheets])
    if len(books[0]) > len(books[1]) or looks[1] < looks[0]:
        return {}
    if len(books[0]) < len(books[1]):
        # "Rename it Data and add a tab Sales by Brand" in one step: the old sheet was told as lost, and the finished file was to be put back.
        names, out = {x for x, _ in books[0]}, {}
        for a, was in books[0]:
            b = a not in {x for x, _ in books[1]} and next((b for b, has in books[1] if b not in names and b not in out.values() and was and (was & has).total() >= was.total() * 0.95), None)
            if b:
                out[a] = b
        return out
    return {a: b for (a, was), (b, has) in zip(*books) if b not in ("Sheet", "Sheet1", *(x for x, _ in books[0])) and (was & has).total() >= max(1, was.total() * 0.95)}


def _cells(path):
    """The values of every sheet."""
    import openpyxl

    with open(path, "rb") as f:
        return {s.title: {str(v) for row in s.iter_rows(values_only=True) for v in row if v is not None} for s in openpyxl.load_workbook(f).worksheets}


_NUMBER = re.compile(r"-?(?:0|[1-9]\d*)(?:\.\d+)?")


def _slipped(was, now):
    """The heading was taken along with the numbers of its column, and str() on all of them let the sorting go on: then numbers stand there as text, and
    often one of them where a heading was."""
    told = []
    known = {float(c.value) for s in was.worksheets for c in getattr(s, "_cells", {}).values() if isinstance(c.value, (int, float)) and not isinstance(c.value, bool)}
    for s in now.worksheets:
        if s.title not in was.sheetnames or not hasattr(was[s.title], "_cells"):
            continue
        before = {at: c.value for at, c in was[s.title]._cells.items() if c.value is not None}
        fresh = [c for at, c in sorted(s._cells.items()) if isinstance(c.value, str) and _NUMBER.fullmatch(c.value) and before.get(at) != c.value]
        if len(fresh) > 2 and all(float(c.value) in known for c in fresh):
            told.append(f'on "{s.title}" ' + ", ".join(f'{c.coordinate} is the text "{c.value}"' for c in fresh[:4]) + (f" and {len(fresh) - 4} more" if len(fresh) > 4 else "") + ", and in the rest of the file these are numbers. Write the numbers and not str(...) of them")
        top = min((r for r, _ in before), default=0)
        heads = {at: v for at, v in before.items() if at[0] == top and isinstance(v, str) and not v.startswith("=") and not _NUMBER.fullmatch(v)}
        gone = [(at, s._cells[at]) for at in heads if at in s._cells and (isinstance(s._cells[at].value, (int, float)) or _NUMBER.fullmatch(str(s._cells[at].value)))]
        if len(heads) > 1 and 0 < len(gone) <= 2 and len(gone) < len(heads):
            told.append(f'on "{s.title}" ' + " and ".join(f'the heading {c.coordinate} was "{heads[at]}" and is {c.value} now' for at, c in gone) + ". If nobody asked for that, put it back")
    return f" (LOOK AGAIN: {'; '.join(told[:3])})" if told else ""


def covered(old, new):
    """Typed amounts that the script wrote over with formulas that read their own cell. Such a formula was meant for another sheet, and the
    amounts are gone: told with their numbers, so that they can go back."""
    if not new.lower().endswith((".xlsx", ".xlsm")) or max(os.path.getsize(old), os.path.getsize(new)) > 1 << 20:
        return ""
    import openpyxl
    from openpyxl.utils import range_boundaries

    # The kept copy is called .bak, and openpyxl takes such a name only as an open file.
    with open(old, "rb") as a, open(new, "rb") as b:
        was, now, out = openpyxl.load_workbook(a), openpyxl.load_workbook(b), []
    for s in now.worksheets:
        if s.title not in was.sheetnames or not hasattr(was[s.title], "_cells"):
            continue
        gone, own = [], False
        for (r, c), cell in s._cells.items():
            before = was[s.title]._cells.get((r, c))
            if cell.data_type != "f" or not isinstance(cell.value, str) or before is None or isinstance(before.value, bool) or not isinstance(before.value, (int, float)):
                continue
            gone.append(f"{cell.coordinate} was {before.value:.10g}")
            for name, area in re.findall(r"((?:'(?:[^']|'')+'|[\w.]+)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3})(?![\w(])", re.sub(r'"[^"]*"', "", cell.value)):
                if name and name[:-1].strip("'").replace("''", "'").lower() != s.title.lower():
                    continue
                a, b, x, y = range_boundaries(area.replace("$", ""))
                own = own or a <= c <= x and (b or 1) <= r <= (y or r)
        if own:
            out.append(f'on "{s.title}" {", ".join(gone[:8])}' + (f" and {len(gone) - 8} more" if len(gone) > 8 else ""))
    return _slipped(was, now) + f" (OVERWRITTEN amounts: formulas stand now where typed numbers were, and they count themselves: {'; '.join(out)}. Put these numbers back into their cells first, and write the formulas to the sheet or row where the total belongs: wb[\"name of that sheet\"][\"B3\"])" if out else _slipped(was, now)


def newer(was, back):
    """Sheets that were made after the kept copy. Putting it back takes them away."""
    now, then = _cells(was), _cells(back)
    # Two workbooks that only share the name: to call each the better one would send a model back and forth for ever.
    if not set(then) <= set(now):
        return ""
    have = set().union(*then.values())
    gone = [n for n, v in now.items() if n not in then and len(v - have) * 2 > len(v)]
    return f" (this copy is older than the sheet {', '.join(gone[:4])}, so that is gone now. The version with it: {was})" if gone else ""


PAPER = (".docx", ".pptx")
# What no text can give back, with the element that holds it and the words of a request for it.
HELD = {"chart": ("chart", "chart|graph|diagram"), "picture": ("pic", "picture|image|photo|logo|bild"), "table": ("tbl", "table|tabelle"), "diagram": ("relIds", "diagram|smartart"), "comment": ("comment", "comment|kommentar"), "note": ("", "note|notiz")}


@functools.lru_cache(8)
def unchanged(old, new):
    """Whether a script saved a file and nothing in it is different. A loop whose conditions held for no slide still ends with save(), and "changed" was believed."""
    import filecmp

    if not old or not os.path.isfile(old) or max(os.path.getsize(old), os.path.getsize(new)) > 60 << 20:
        return False
    if filecmp.cmp(old, new, shallow=False):
        return True
    if not new.lower().endswith((".xlsx", ".xlsm", ".docx", ".pptx")):
        return False
    import zipfile

    from lxml import etree

    def plain(data, name):
        root = etree.fromstring(data)
        # A new title or author is a change, the time of saving and the place of the cursor are none.
        etree.strip_elements(root, "{*}modified", "{*}lastModifiedBy", "{*}revision", "{*}selection", with_tail=False)
        # The app works out the results of formulas and puts them beside, openpyxl leaves them out.
        for c in root.iter("{*}c") if name.startswith("xl/worksheets/") else ():
            if c.find("{*}f") is not None:
                etree.strip_elements(c, "{*}v", with_tail=False)
                c.attrib.pop("t", None)
        if name.endswith((".rels", "[Content_Types].xml")):
            return sorted(etree.tostring(e, method="c14n") for e in root)
        return etree.tostring(root, method="c14n")

    try:
        with zipfile.ZipFile(old) as a, zipfile.ZipFile(new) as b:
            # The name of the program and a small picture of the first page tell nothing about the content.
            names = [sorted(n for n in z.namelist() if not re.match(r"docProps/(?:app\.xml|thumbnail)|.*/$", n)) for z in (a, b)]
            if names[0] != names[1]:
                return False
            for n in names[0]:
                x, y = a.read(n), b.read(n)
                if x != y and not (n.endswith((".xml", ".rels")) and plain(x, n) == plain(y, n)):
                    return False
        return True
    except Exception:
        return False


def _paper(path):
    """The lines of a Word or PowerPoint file, those in its tables, and how much it holds that no text can give back. Read from its parts: python-docx
    takes seconds for a book, and sees no text box, no logo in the header and no picture that floats. A file that cannot be opened has no lines."""
    import zipfile

    from lxml import etree

    lines, cells, holds = {}, {}, dict.fromkeys(HELD, 0)
    said = lambda root: {" ".join("".join(p.itertext("{*}t")).split()).lower(): 0 for p in root.iter("{*}p")}
    try:
        with zipfile.ZipFile(path) as z:
            for name in z.namelist():
                if not re.match(r"(?:word/(?:document|header\d*|footer\d*|footnotes|comments)|ppt/(?:slides/slide|notesSlides/notesSlide)\d+)\.xml$", name):
                    continue
                root = etree.fromstring(z.read(name))
                # The same once more for older programs.
                etree.strip_elements(root, "{*}Fallback", with_tail=False)
                words = said(root)
                # Long speaker notes would make a deck that lost them look like another one.
                if not re.search("notesSlide|comments", name):
                    lines |= words
                for table in root.iter("{*}tbl"):
                    cells |= said(table)
                for k, (tag, _) in HELD.items():
                    holds[k] += sum(1 for _ in root.iter("{*}" + tag)) if tag else name.startswith("ppt/notes") and any(re.search(r"[^\W\d]", v) for v in words)
    except Exception:
        pass
    return lines, cells, holds


def _torn(old, new, read):
    """What a Word or PowerPoint file had and does not have any more. Words can be written again, a chart cannot."""
    (_, cells, had), (lines, _, has), ask = _paper(old), _paper(new), os.environ.get("FC_ASK", "")
    # A table whose words stand in the text now has only another form.
    formed = sum(map(len, cells.keys() & lines.keys())) * 2 >= sum(map(len, cells))
    # "Do not remove the chart" is no wish to lose it.
    way = r"(?i)(?<!not )(?<!n.t )(?<!never )\b(?:remove|delete|drop|cut|clear|strip|take out|get rid of|leave out|entfern\w*|lösch\w*|streich\w*"
    if read and re.search(way + r"|take|keep only|only keep|turn|convert|nimm|nehm\w*)\b(?:[^.\n]|\.(?=\w)){0,60}\b(?:slide|page|section|appendix|folie|seite|abschnitt|anhang)|\b(?:don.t|no longer) need\b|\b(?:raus|weg)\b", ask):
        return []
    # A file that was made anew without the chart is only right when the request names the chart itself.
    near, far = way + r"|without|no|ohne|keine?)\s+(?:(?:the|all|any|every|my|its|more|die|das|den|alle)\s+){0,3}(?:(?!\w+ing\b)\w+\s+)?(?:", way + r"|take|turn|convert|nimm|nehm\w*)\b(?:[^.\n]|\.(?=\w)){0,60}\b(?:"
    gone = lambda words: re.search(near + words + ")", ask) or (read and re.search(far + words + ")", ask))
    return [f"{had[k] - has[k]} {k}{'s' if had[k] - has[k] > 1 else ''}" for k, (_, words) in HELD.items() if has[k] < had[k] and not (k == "table" and formed) and not gone(words)]


def _another(old, new):
    """Whether a whole new workbook took the name, and not the old one with a change."""
    if new.lower().endswith(PAPER):
        was, has = _paper(old)[0], _paper(new)[0]
        # "Make it shorter" means the file that this chat made, and it still begins with the same line. "Write the minutes of today" is a new one with the old title.
        same = re.search(r"(?i)\b(?:it|this|that|again|rewrite|shorten|change|improve|fix|correct|add|remove|shorter|longer|more|less|make the|es|das|nochmal|kürz\w*|änder\w*)\b", os.environ.get("FC_ASK", ""))
        if same and os.path.getctime(new) >= (float(os.environ.get("FC_BEGAN") or 0) or float("inf")) and next(iter(filter(None, was)), "") in has:
            return False
        # The minutes of each week have the same headings, so long lines count for more. A photo album and a file with a password have no lines.
        size = lambda some: sum(map(len, some))
        return size(was.keys() & has.keys()) * 2 < size(was) or (not size(was) and size(has) > 0)
    if max(os.path.getsize(old), os.path.getsize(new)) >= 1 << 20:
        return False
    import openpyxl

    def read(path):
        with open(path, "rb") as f:
            book = openpyxl.load_workbook(f).worksheets
            rows = [[[str(v).strip().lower() for v in row if v is not None] for row in s.iter_rows(values_only=True)] for s in book]
        word = re.compile(r"(?s)(?!=).*[^\W\d_]").match
        every, heads = {v for sheet in rows for row in sheet for v in row}, {v for sheet in rows for v in next((row for row in sheet if sum(bool(word(v)) for v in row) > 1), [])}
        return every, heads, {v for v in every if word(v)} - heads, {s.title.lower() for s in book}

    # New numbers beside the same names are the old workbook brought up to date, as long as one of its sheets is still there.
    every, heads, names, sheets = ((len(a & b) * 2, len(a)) for a, b in zip(read(old), read(new)))
    return every[0] < every[1] and (heads[0] <= heads[1] or names[0] < names[1] or not sheets[0])


def _near(path):
    """The path as a script in this folder needs it. A bare name would mean another file when this one lies in a folder below."""
    try:
        near = os.path.relpath(path)
    except ValueError:
        near = path
    return path if near.startswith("..") else near


def _said(path):
    """The same as it is written in Python, also for "Anna's plan.xlsx"."""
    near = _near(path)
    return f'r"{near}"' if "'" in near else f"r'{near}'"


def _aside(old, new):
    """A name beside the new file that nothing has yet, for the older one. Empty when that lies there already."""
    import filecmp

    stem, ext = os.path.splitext(new)
    for f in (f"{stem}_old{n}{ext}" for n in ("", *(f"_{i}" for i in range(2, 99)))):
        if not os.path.exists(f):
            return f
        if filecmp.cmp(f, old, shallow=False):
            return ""


def _first(old, new, since):
    """What the person had: the first copy since the request. A later one may hold a draft of this job."""
    import json
    from datetime import datetime

    try:
        with open(os.path.join(os.path.dirname(old), "list.jsonl"), encoding="utf-8") as f:
            return next((x["backupFile"] for x in map(json.loads, f) if os.path.normcase(x["file"]) == os.path.normcase(os.path.abspath(new)) and datetime.fromisoformat(x["ts"]).timestamp() >= since and os.path.isfile(x["backupFile"])), old)
    except (OSError, ValueError, KeyError):
        return old


def _both(old, new):
    """How the person gets the new workbook and still has the old one."""
    stem, ext = os.path.splitext(new)
    free = next((f for f in (f"{stem}_{n}{ext}" for n in range(2, 99)) if not os.path.exists(f)), f"{stem}_new{ext}")
    return f"import shutil; shutil.copyfile({_said(new)}, {_said(free)}); shutil.copyfile({_said(old)}, {_said(new)})", _near(free)


def spare(old, new, read=False, wrote=(), born=0):
    """What was there before the request keeps its name, unless the request names it. A new workbook that a script wrote over it gets a free
    name, as build_spreadsheet gives it one. A model that only hears about this writes over the file once more. Gives the name of the new one."""
    import shutil

    # A script that read the workbook before it wrote it changed that one.
    since, (stem, ext) = float(os.environ.get("FC_SINCE") or 0), os.path.splitext(new)
    # The name that the new one got from a script before this one.
    mine = dict(x.split(">") for x in os.environ.get("FC_SPARED", "").split("|") if ">" in x).get(os.path.normcase(os.path.abspath(new)), "")
    mine = mine and os.path.join(os.path.dirname(new), os.path.basename(mine))
    named = os.path.basename(new).lower() in os.environ.get("FC_ASK", "").lower()
    if mine and read and not named:
        # It was put back once already in this job, so a change of it was meant for the new one.
        import filecmp

        if filecmp.cmp(old, new, shallow=False):
            return ""
        shutil.copy2(old, new)
        return mine if os.path.lexists(mine) else ""
    if read or not since or (not mine and (born or os.path.getctime(new)) >= since):
        return ""
    # "Rebuild my pitch.pptx in green": a deck that was made anew without its chart and notes does not take the place of the old one, named or not.
    if not (new.lower().endswith(PAPER) and _torn(old, new, False)) and (named or not _another(old, new)):
        return ""
    # The draft that the script before this one made gives way to the newer one. Any other file of this job keeps its name: "report_2" may be the second of three.
    free = mine if mine and os.path.abspath(mine) not in wrote else next((f for f in (f"{stem}_{n}{ext}" for n in range(2, 99)) if not os.path.lexists(f)), "")
    if free:
        shutil.copyfile(new, free)
        shutil.copy2(old, new)
    return free


def before(path):
    """The copy of a file that was there before the request and that a script of this job took away or wrote over."""
    import json
    from datetime import datetime

    since, own = float(os.environ.get("FC_SINCE") or 0), os.path.normcase(os.path.abspath(path))
    if not since or not os.environ.get("FC_KEEP"):
        return ""
    try:
        with open(os.path.join(os.environ["FC_KEEP"], "list.jsonl"), encoding="utf-8") as f:
            x = next((x for x in map(json.loads, f) if os.path.normcase(x["file"]) == own and datetime.fromisoformat(x["ts"]).timestamp() >= since), None)
    except (OSError, ValueError, KeyError):
        return ""
    return x["backupFile"] if x and x.get("born", 0) / 1000 < since and os.path.isfile(x["backupFile"]) else ""


def unwanted(path):
    """Whether the request wants this file to go or to make room: "delete it and start over", "replace the old budget", "clean up this folder".
    "Remove the duplicates" and "clean up this export" mean what stands in a file."""
    base = os.path.basename(path)
    stem = os.path.splitext(base)[0]
    words = "|".join(map(re.escape, filter(None, re.split(r"[\W_\d]+", stem)))) or "file"
    way = r"(?<!not )(?<!n.t )(?<!never )\b(?:delete|remove|erase|trash|get rid of|throw away|replace|overwrite|move|archive|rename|lösch\w*|entfern\w*|ersetz\w*|überschreib\w*|verschieb\w*|umbenenn\w*|archivier\w*|wirf|weg mit)\b"
    what = rf"(?:files?|folders?|workbooks?|spreadsheets?|documents?|decks?|presentations?|datei(?:en)?|mappen?|{re.escape(base)}|{re.escape(stem)}|(?:old|existing|previous|earlier|alte\w*|bestehende\w*|vorige\w*) (?:\w+ ){{0,2}}(?:ones?|versions?|{words}))"
    tidy = r"\b(?:clean(?:ing)? ?up|tidy(?: up)?|clear out|aufräum\w*|räum\w*)\b[^.\n]{0,40}\b(?:files|folders?|desktop|downloads|dateien|ordner)\b"
    return bool(re.search(rf"(?i){way}(?:[^.\n]|\.(?=\w)){{0,40}}?\b{what}\b|{way} (?:it|them|everything|es|sie|alles)\b|{tidy}", os.environ.get("FC_ASK", "")))


# The endings that a script gives a workbook or a deck when it only changed it.
_AGAIN = r"formatt?ed|formatiert|styled|pretty|clean(?:ed)?|improved|better|updated?|new|neu|final|polished|enhanced|fixed|corrected|korrigiert|edited|modified|changed|revised|redesigned|überarbeitet|aktualisiert|with[_ -]?charts?|charts?|currency|professional|pro|v?\d{1,2}|out(?:put)?|result|tmp|temp"
# The words of somebody who wants both, or a file under another name.
_BOTH = r"(?i)\b(?:cop(?:y|ies)|duplicate\w*|versions?|variants?|separate\w*|another|second|both|original|side by side|export\w*|save\w* (?:it |this |that )?(?:as|under|to)|(?:as|in|into) an?(?:other)? new|new (?:file|one|workbook|spread ?sheet|document|deck|presentation)|keep (?:the|my|this|it)|kopie|fassung|variante|beide|zweite\w*|weitere\w*|neue (?:datei|mappe)|behalt\w*)\b"


def twin(path, first):
    """ "Make it look better" about a file of this chat, and the script saved the result beside it as Budget_formatted.xlsx. The person then has two
    of them and opens the old one. Gives the file that was meant, or nothing."""
    began, ask = float(os.environ.get("FC_BEGAN") or 0), os.environ.get("FC_ASK", "")
    stem, ext = os.path.splitext(os.path.basename(path))
    if not began or not ask or re.search(_BOTH, ask) or os.path.basename(path).lower() in ask.lower() or re.search(rf"(?i)(?<!\w){re.escape(stem)}(?!\w)", ask):
        return ""
    m = re.fullmatch(rf"(?i)(.+?)(?:[ _-]+(?:{_AGAIN}))+", stem)
    while m:
        # Its name as it stands on the disk: "budget_new" was made from "Budget".
        there = next((f for f in os.listdir(os.path.dirname(path)) if f.lower() == (m[1] + ext).lower()), "")
        old = os.path.join(os.path.dirname(path), there)
        # Only what this chat made itself. A file of the person is never changed because of a guess, and one that the script changed too is a second result.
        if there and os.path.isfile(old):
            return "" if old in first or os.path.getctime(old) < began or _another(old, path) else old
        m = re.fullmatch(rf"(?i)(.+?)[ _-]+(?:{_AGAIN})", m[1])
    return ""


def back(kept, path):
    """A script took away the file that was put back in this job, to make room for its own. Gives the name of the new one."""
    import shutil

    mine = dict(x.split(">") for x in os.environ.get("FC_SPARED", "").split("|") if ">" in x).get(os.path.normcase(os.path.abspath(path)), "")
    if not mine:
        return ""
    shutil.copy2(kept, path)
    return os.path.join(os.path.dirname(path), os.path.basename(mine))


def parted(old, new, name):
    """What the new file does not have of the one that was put back, and how to change that one instead."""
    gone = _torn(old, new, False) if new.lower().endswith(PAPER) else []
    return f". It has lost {' and '.join(gone)} of the old one. To keep them, open {name} with {'python-pptx' if new.lower().endswith('.pptx') else 'python-docx'}, change in it what the request names, such as colors or words, and save it" if gone else ""


_LESS = r"(?i)(?:\b(?:delet|remov|drop|clear|clean|dedup|duplicat|filter|only|merg|combin|replac|summar|group|consolidat|condens|shorten|trim|reduc|take|get rid|without|strip|empt|reset|anew|scratch|keep|mov|archiv|exclud|left|leav|instead|in place of|swap|correct|typo|spell|translat|renam|split|convert|turn|fill|template|roll|refresh|sync|cut|omit|eras|wip|throw|no longer|any ?more|n.t need|not need)|(?<!\w)(?:lösch|entfern|ohne|nur|verschieb|übersetz|korrigier|ausfüll))\w*"
# "Keep the rest as it is" and "without losing a row" take nothing out.
_REST = r"(?i)\bempty (?:rows?|lines?)\b|\b(?:keep|leave)\s+(?:the (?:rest|others?)|every\s?thing(?: else)?|all else)\b|\b(?:without|not|never|don.t)\s+(?:chang|touch|los|delet|remov|dropp?)\w*"
# Only a job that adds something or changes the look has to leave every row where it is.
_ADDS = r"(?i)\b(?:add|insert|append|blank|empty (?:row|line)|spac(?:e|ing)|format|colou?r|highlight|bold|border|chart|graph|column|sort)\w*|(?<!\w)(?:füg|einfüg|hinzu|leerzeile|farb|spalte|sortier|diagramm)\w*"


def _rows_gone(old, new):
    """Rows of the person, a name with typed numbers or formulas, that stand nowhere in the workbook any more. A script had put blank rows between them and written over one."""
    ask = os.environ.get("FC_ASK", "").lower()
    # "summary.xlsx" is a name and no wish.
    wish = re.sub(r"\S+\.\w{2,5}\b", " ", ask)
    if re.search(_LESS, re.sub(_REST, "", wish)) or not re.search(_ADDS, wish) or max(os.path.getsize(old), os.path.getsize(new)) >= 1 << 20:
        return []
    import openpyxl

    def rows(path):
        with open(path, "rb") as f:
            book = openpyxl.load_workbook(f)
        for s in book.worksheets:
            lines = {}
            # Only the cells that are there: one stray cell at the bottom made a million rows.
            for (r, c), cell in s._cells.items():
                if cell.value is not None:
                    lines.setdefault(r, {})[c] = cell.value
            for r, line in lines.items():
                row = [line[c] for c in sorted(line)]
                yield s.title, r, row, [v.strip() for v in row if isinstance(v, str) and v[:1] != "=" and re.search(r"[^\W\d_]", v)], frozenset(v for v in row if isinstance(v, (int, float)) and not isinstance(v, bool))

    had, has = [x for x in rows(old) if x[3] and (x[4] or any(isinstance(v, str) and v[:1] == "=" for v in x[2]))], list(rows(new))
    names, sets = {w.lower() for x in has for w in x[3]}, {x[4] for x in has}
    gone = [x for x in had if x[3][0].lower() not in names and (not x[4] or (x[3][0].lower() not in ask and x[4] not in sets))]
    # Where most rows are other ones, the table was filled anew.
    if len(gone) * 2 > len(had) or len(gone) > 200:
        return []
    # A total has no numbers of its own. "Total" may be the "Grand total" now, and the same functions under a name that was not there before are a new name.
    # A total that was overwritten by "Orders | =SUM(Orders!C2:C5)" is none: that one reads another sheet.
    before = {w.lower() for x in had for w in x[3]}

    def uses(x):
        said = [v for v in x[2] if isinstance(v, str) and v[:1] == "="]
        return {f for v in said for f in re.findall(r"[A-Z]+(?=\()", v)}, any("!" in v for v in said), bool(said)

    fresh = [uses(x) for x in has if x[3] and x[3][0].lower() not in before]

    def renamed(x):
        name, (mine, away, _) = x[3][0].lower(), uses(x)
        return any(name in w for w in names) or any(own and mine <= f and away == a for f, a, own in fresh)

    gone = [x for x in gone if x[4] or not renamed(x)]
    # The same numbers under another name are a new name.
    return [f'{sheet} row {r}: {" | ".join(map(str, row[:6]))}' for sheet, r, row, _, n in gone if not n or not any(n <= m for m in sets)]


def _stripped(old, new):
    """Notes and colors of a workbook that are gone. A script wrote it anew with the same sheets and formulas, and nobody said so."""
    import zipfile

    # "new look.xlsx" is a name and no wish.
    ask, out = re.sub(r"\S+\.\w{2,5}\b", " ", os.environ.get("FC_ASK", "")), []
    if re.search(_LESS, re.sub(_REST, "", ask)):
        return out

    # Only the fills of cells: a workbook from an older Excel names thirty colors of cell styles that no cell uses.
    def colors(z):
        cells = re.search(rb"(?s)<cellXfs.*?</cellXfs>", z.read("xl/styles.xml")) if "xl/styles.xml" in z.namelist() else None
        return len({x for x in re.findall(rb'fillId="(\d+)"', cells.group())} - {b"0", b"1"}) if cells else 0

    def has(path):
        with zipfile.ZipFile(path) as z:
            return sum(len(re.findall(rb"<comment[\s>]", z.read(n))) for n in z.namelist() if re.match(r"xl/(?:comments/)?comments?\d*\.xml$", n)), colors(z)

    (notes, fills), (left, now) = has(old), has(new)
    if left < notes and not re.search(r"(?i)\b(?:notes?|comments?|notiz\w*|kommentar\w*)\b", ask):
        out.append(f"{notes - left} note{'s' if notes - left > 1 else ''}")
    if fills and not now and not re.search(r"(?i)colou?r|farb|format|styl|look|plain|design", ask):
        out.append("all its colors")
    return out


def _each(path):
    """Formulas and charts of every sheet. Counted for the whole workbook, eight new ones on a sheet of their own hid that the six of the person were gone."""
    import openpyxl

    with open(path, "rb") as f:
        return {s.title: (sum(c.data_type == "f" for c in s._cells.values()), len(s._charts)) for s in openpyxl.load_workbook(f).worksheets}


# "Write the results as values" is about the results, "turn the formulas into values" and "values only" about all there is.
# So is "i just need the results in there": the draft had formulas, and the warning sent the model back from the right values to them (issue 408).
_VALUES = r"(?i)\bas (?:plain |fixed |static )?values\b(?! (?:of|for|between)\b)|\b(?:just|only) (?:really )?(?:need|want) (?:the )?(?:results?|values|numbers)\b(?! (?:of|from|for)\b)|\b(?:need|want) (?:just|only) (?:the )?(?:results?|values|numbers)\b(?! (?:of|from|for)\b)|\b(?:results|numbers) only\b"
_ALL_VALUES = r"(?i)\bvalues only\b|\bformulas?(?: (?:in|on|of|from) [^.,;\n]{1,40}?)? (?:to|into|with) (?:their |plain |fixed |static )?values\b(?! (?:of|for|from|between)\b)|\b(?:everything|workbook|sheet|file) as (?:plain |fixed |static )?values\b"
# "Write formulas, not as values."
_NOT_SO = r"(?i)(?:\b(?:not|never|rather than|instead of)|n[\u2019']t)\s(?:(?!formula)[^.,;\n]){0,30}$"


def _as_values(first, new, own):
    """Whether the request wants values and only such formulas are gone that it means: those of a draft, and those in the cells that it names."""
    import zipfile

    from openpyxl.utils import column_index_from_string as number

    # "formulas to values.xlsx" is a name and no wish.
    ask = re.sub(r"\S+\.[A-Za-z]{2,5}\b", "it", os.environ.get("FC_ASK", ""))
    wants = lambda what: any(not re.search(_NOT_SO, ask[: m.start()]) for m in re.finditer(what, ask))
    every = wants(_ALL_VALUES)
    if not every and not wants(_VALUES):
        return False
    # left, top, right, bottom
    cells = [(number(a), int(b), number(c or a), int(d or b)) for a, b, c, d in re.findall(r"(?<![\w$])\$?([A-Za-z]{1,3})\$?(\d{1,7})(?:(?: ?[:-] ?| to )\$?([A-Za-z]{1,3})\$?(\d{1,7}))?\b", ask)]
    cells += [(number(a), 1, number(a), 1 << 20) for a in re.findall(r"\b[Cc]olumn ([A-Z]{1,3})\b", ask)]
    # In a file of this job nothing stood before the request.
    if not cells and (every or own):
        return True

    def others(path):
        """Formulas outside of these cells. Read as text, because openpyxl needs long for a large workbook."""
        count = 0
        with zipfile.ZipFile(path) as z:
            for n in z.namelist():
                if re.match(r"xl/worksheets/[^/]+\.xml$", n) and z.getinfo(n).file_size < 60 << 20:
                    for about in re.findall(rb"<c\b([^>]*)>\s*<f[\s>/]", z.read(n)):
                        at = re.search(rb'\br="([A-Z]+)(\d+)"', about)
                        col, row = (number(at[1].decode()), int(at[2])) if at else (0, 0)
                        count += not any(l <= col <= r and t <= row <= b for l, t, r, b in cells)
        return count

    return others(new) >= others(first)


def lost(old, new, read=False, born=0):
    """What a workbook had before the script changed it and does not have any more."""
    if new.lower().endswith(PAPER):
        return _worn(old, new, read, born)
    try:
        (sheets, formulas, charts), (now, left, shown) = _content(old), _content(new)
    except Exception:
        return ""
    gone, names = [s for s in sheets if s not in now], {}
    if gone and len(sheets) <= len(now) and max(os.path.getsize(old), os.path.getsize(new)) < 1 << 20:
        try:
            import html

            names = _renamed(old, new)
            gone = [s for s in gone if html.unescape(s) not in names]
        except Exception:
            pass
    said = [f"the sheet {', '.join(gone[:4])}"] if gone else []
    # What was there before the request belongs to the person. A draft of the same job may have been wrong, so nobody is sent back to it.
    since = float(os.environ.get("FC_SINCE") or 0) or float("inf")
    own, first = os.path.getctime(new) >= since, _first(old, new, since)
    flat = left < formulas and _as_values(first, new, own)
    if left < formulas and not flat:
        said.append(f"{formulas - left} of its {formulas} formulas")
    if shown < charts:
        said.append(f"{charts - shown} chart")
    rows, bare = [], []
    try:
        bare = [] if own else _stripped(old, new)
        rows = [] if own else _rows_gone(first, new)
        if rows and not said and not bare:
            # Only these rows go back. The whole first copy would take the good work of the scripts before with it.
            return f" (the row{'s' if len(rows) > 1 else ''} {'; '.join(rows[:4])} stood in the workbook before the request and stands nowhere in it any more. If the request did not want that, a script wrote over it: put it back into its place with its values{', its formulas with the ranges that fit the rows as they stand now' if any('| =' in r for r in rows) else ''}, and leave the rest of the file as it is.)"
    except Exception:
        pass
    try:
        # A script that read the workbook before it wrote it has most likely changed that one: what got lost is told below, and a doubt here.
        if not (read and said) and _another(first, new):
            aside = _aside(first, new)
            if own or not aside:
                return ""
            both, free = _both(first, new)
            if read:
                return f" (little of what stood in it before the request is left. If the request wants it changed like that, go on. If this is a new workbook, the person gets both with: {both})"
            name = os.path.basename(new)
            if name.lower() in os.environ.get("FC_ASK", "").lower():
                return f" (another workbook named {name} stood here before the request. If the request wants this file anew, keep the old one beside it: import shutil; shutil.copyfile({_said(first)}, {_said(aside)}), and say so in the answer. If the request is to change the old one, put it back: import shutil; shutil.copyfile({_said(first)}, {_said(new)}), and make the changes with the edit tool.)"
            return f" ({'LOST ' + ' and '.join(said) if said and first == old else 'OVERWRITTEN'}: another workbook had this name before the request. Run this, then the person has both: {both}. After that go on with {free} and name it in the answer. Only if the request is to change the old workbook itself, put just that one back and make the changes with the edit tool.)"
    except Exception:
        pass
    if bare and not said:
        return f" (LOST {' and '.join(bare)}, because the script wrote the workbook anew. If the request wants it like that, go on. If not, put the kept original back: import shutil; shutil.copyfile({_said(old)}, {_said(new)}). Then open it with openpyxl.load_workbook, change only the cells of the request and save it: that keeps notes and colors. pandas cannot change a workbook, it writes a new one.)"
    said += bare
    if not said:
        return f" (the sheet {', '.join(f'{a} is now called {b}' for a, b in list(names.items())[:4])}: ws.title is the name of the tab, a heading goes into a cell)" if names else ""
    if not own and first != old and not rows and not bare and max(os.path.getsize(first), os.path.getsize(new)) < 1 << 20:
        # A second script of this job spoiled what the first one had made. The copy between them is a draft, and nothing of the person is missing.
        try:
            here = _each(new)
            own = all(t in here and here[t][0] >= n and here[t][1] >= c for t, (n, c) in _each(first).items())
        except Exception:
            pass
    if own:
        return f" (gone since your own draft: {' and '.join(said)}. If the draft was wrong, stay with this file{'' if flat else ' and write the right formulas into its cells instead of fixed numbers'}. Only if it was right, take it back: import shutil; shutil.copyfile({_said(old)}, {_said(new)}))"
    return f" (LOST {' and '.join(said)}. The file on disk no longer has them, so do not go on with it. Put the kept original back: import shutil; shutil.copyfile({_said(old)}, {_said(new)}). Then make the changes with the edit tool on that file, line by line as read shows it: formulas and totals move along by themselves. pandas cannot change a workbook, it writes a new one.)"


def _worn(old, new, read, born):
    """The same for a Word or PowerPoint file. It is measured by what the person had, so a second script does not hide what the first one lost."""
    since, name = float(os.environ.get("FC_SINCE") or 0) or float("inf"), os.path.basename(new)
    if (born or os.path.getctime(new)) >= since:
        return ""
    first = _first(old, new, since)
    if _another(first, new):
        aside = _aside(first, new)
        if not aside:
            return ""
        if read or name.lower() not in os.environ.get("FC_ASK", "").lower():
            return f" (little of what stood in it before the request is left. If the request wants it changed like that, go on. If this is a new file, the person gets both with: {_both(first, new)[0]})"
        return f" (another file named {name} stood here before the request. If the request wants this file anew, keep the old one beside it: import shutil; shutil.copyfile({_said(first)}, {_said(aside)}), and say so in the answer. If the request is to change the old one, put it back: import shutil; shutil.copyfile({_said(first)}, {_said(new)}), and make the changes with the edit tool.)"
    said, back = " and ".join(_torn(first, new, read)), f"import shutil; shutil.copyfile({_said(first)}, {_said(new)})"
    if said and read:
        return f" (has {said} less than before the request. If the request wants that, go on. If not, put the kept original back: {back}. Then make the change once more and leave that in{': paragraph.text = ... deletes a picture in the paragraph, run.text = ... does not' if new.lower().endswith('.docx') else ''}.)"
    return said and f" (LOST {said} of the file from before. A file that is made anew cannot give that back. Put the kept original back: {back}. Then open it with {'python-pptx' if new.lower().endswith('.pptx') else 'python-docx'}, change in it what the request names, such as colors or words, and save it.)"


def thinner(old, new):
    """A document that a second script made anew and left with less than half of its words. The better one is still there."""
    if re.search(r"(?i)\b(?:short\w*|summar\w*|condens\w*|brief\w*|trim\w*|cut (?:it|this|the|down|out)|remov\w*|delet\w*|drop\w*|take \w+ out|only the|simpl\w*|start over|from scratch|kürz\w*|entfern\w*|lösch\w*)\b", os.environ.get("FC_ASK", "")):
        return ""
    was, now = _paper(old)[0], _paper(new)[0]
    size = lambda some: sum(len(x.split()) for x in some)
    has, all_of_it = size(now), " ".join(now)
    gone = [x for x in was if x and x not in all_of_it]
    if size(was) < 20 or has * 2 > size(was) or size(gone) * 2 < size(was):
        return ""
    return f" (it held {size(was)} words before this script and holds {has} now. Gone: " + "; ".join(f'"{_cut(x, 60)}"' for x in gone[:8]) + (f" and {len(gone) - 8} more lines" if len(gone) > 8 else "") + f". If that was not meant, put the fuller one back and change only what is wrong in it: import shutil; shutil.copyfile({_said(old)}, {_said(new)}))"


def _rows(path):
    """The paragraphs of a Word file and the rows of its tables in their order: [place, text, looks]."""
    import zipfile

    from lxml import etree

    with zipfile.ZipFile(path) as z:
        root = etree.fromstring(z.read("word/document.xml"))
    etree.strip_elements(root, "{*}Fallback", with_tail=False)
    words = lambda node: " ".join("".join(t.text or "" if t.tag.endswith("}t") else " " for t in node.iter("{*}t", "{*}tab", "{*}br")).split())
    name = lambda node: node.tag.rsplit("}", 1)[-1]
    off = ("0", "false", "off", "none")
    out, above, tables = [], "", 0
    for p in root.iter("{*}p", "{*}tbl"):
        if name(p) == "tbl":
            tables += 1
            for i, r in enumerate(p.iterchildren("{*}tr"), 1):
                marks = lambda c: {name(e) for e in c.iter("{*}b", "{*}i", "{*}u", "{*}strike", "{*}highlight") if name(e.getparent()) == "rPr" and name(e.getparent().getparent()) == "r" and e.get(e.tag.rsplit("}", 1)[0] + "}val", "1") not in off}
                looks = [marks(c) for c in r.iterchildren("{*}tc")]
                out.append((f"row {i} of table {tables}" + (f' under "{_cut(above, 60)}"' if above else ""), " | ".join(words(c) for c in r.iterchildren("{*}tc")), looks))
        elif not any(name(x) == "tc" for x in p.iterancestors()):
            text = words(p)
            if text:
                above = text
                out.append(("", text, []))
    return out


def altered(old, new):
    """What a script changed in a Word file, line by line as edit says it. "Nothing else should change", and a script had written its results over three tables. Its
    result said "tables: 2x3, 2x3", and the answer said nothing of it (issue 317)."""
    import difflib

    if not new.lower().endswith(".docx"):
        return ""
    try:
        was, now = _rows(old), _rows(new)
    except Exception:
        return ""
    lack = lambda x, y: set().union(*(p - q for p, q in zip(x[2], y[2]))) if len(x[2]) == len(y[2]) else set()
    said, count, looks = [], 0, {"b": "bold", "i": "italic", "u": "underlined", "strike": "struck out", "highlight": "highlighted"}
    for what, a, b, c, d in difflib.SequenceMatcher(None, [x[1] for x in was], [x[1] for x in now], autojunk=False).get_opcodes():
        if what == "equal":
            pairs = [(x, y) for x, y in zip(was[a:b], now[c:d]) if lack(x, y)]
            said += [f'{x[0]} lost its {" and ".join(looks[k] for k in looks if k in lack(x, y))} marks' for x, y in pairs]
            continue
        count += max(b - a, d - c)
        for i in range(max(b - a, d - c)):
            x, y = was[a + i] if a + i < b else None, now[c + i] if c + i < d else None
            place = (x or y)[0] and (x or y)[0] + ": "
            lost = [looks[k] for k in looks if x and y and k in lack(x, y)]
            said.append(place + (f'"{_cut(x[1], 100)}" is now "{_cut(y[1], 100)}"' if x and y else f'"{_cut(x[1], 100)}" is gone' if x else f'new is "{_cut(y[1], 100)}"') + (f' and lost its {" and ".join(lost)} marks' if lost else ""))
    # A document that was written anew is nothing to be told line by line.
    if not said or count * 2 > len(was) and count > 12:
        return ""
    return ". Changed in it: " + "; ".join(said[:12]) + (f"; and {len(said) - 12} more places" if len(said) > 12 else "")


_TRIED, _AMOUNTS, _PLACES = {}, {}, {}


_SWALLOWED = {}


def _greedy(pattern, flags, string, count):
    """With re.S a greedy .+ runs over the line ends, so one match can swallow all the entries between."""
    if pattern in _SWALLOWED or not isinstance(string, str) or not 200 < len(string) < 300_000:
        return
    if not (int(flags or 0) & re.S or "(?s" in pattern) or re.search(r"\[[^\]]*\.[+*]", pattern):
        return
    end = re.search(r"\.[+*]\)*$", pattern)
    head = pattern[: end.start()] if end else pattern
    lazy = re.sub(r"(?<!\\)\.([+*])(?![?+])", r".\1?", head) + pattern[len(head) :]
    _SWALLOWED[pattern] = None
    if lazy != pattern:
        few, many = count(pattern, string, flags), count(lazy, string, flags)
        if few and many >= max(3, 3 * few):
            _SWALLOWED[pattern] = (few, many, lazy)


def swallowed():
    return [f"The pattern {_shown(p)} found only {few} place{'s' if few > 1 else ''}, but {_shown(lazy)} finds {many}. With re.S a greedy .+ or .* runs over line ends and swallows the entries between, so the result is far too small. Write .+? there and run it again." for p, (few, many, lazy) in ((p, x) for p, x in _SWALLOWED.items() if x)][:2]


def _place(pattern, string, found):
    """Where in the text a match stands, seen from its end, so that text[100:] and text[200:] give the same place."""
    if len(string) < 40 or not found or not found[0]:
        return
    it = _PLACES.setdefault(pattern, [0, {}])
    it[0] += 1
    if len(it[1]) < 3000:
        groups = it[1].setdefault((len(string) - found.start(), found[0][:80], string[-40:]), [])
        for group in groups:
            # Two lines can end alike. It is one place only when the shorter text is the end of the longer one.
            size = min(len(string), len(group[0]))
            if string[-size:] == group[0][-size:]:
                group[0] = max(group[0], string[-2000:], key=len)
                group[1].add(len(string))
                return
        if len(groups) < 50:
            groups.append([string[-2000:], {len(string)}])


def same_place():
    """text[m.end():] runs to the end of everything, so an entry without the value gets that of a later one."""
    out = []
    for pattern, (times, places) in _PLACES.items():
        again = {(*k, i): len(g[1]) for k, groups in places.items() for i, g in enumerate(groups) if len(g[1]) > 1}
        more = sum(again.values()) - len(again)
        if more >= 2 or (more and times <= 8):
            what = max(again, key=again.get)[1]
            out.append(f"{more} of {times} searches with {_shown(pattern)} found the very same place in the text as another one, for example {what!r}. The text that was searched runs on to the end, so an entry without this value gets the value of a later entry. Cut the text where the next entry begins, and search only in that part.")
    return out[:1]


def re_amount(pattern):
    """A pattern without a group that is meant for numbers with separators."""
    return ("\\d" in pattern or "0-9" in pattern) and ("." in pattern.replace("\\.", ".") or "," in pattern) and "{4}" not in pattern


def watch_patterns():
    """Remember which searches of the script never matched anything. An empty result says nothing about its reason."""
    import fc_marks

    def wrap(name):
        real = getattr(re, name)

        def call(pattern, *args, **more):
            out = real(pattern, *args, **more)
            try:
                got = bool(out)
                if name == "finditer":
                    got, out = fc_marks.first(out)
                if got and name == "search" and isinstance(pattern, str) and sys._getframe(1).f_globals.get("__name__") == "__main__":
                    _place(pattern, args[0] if args else more.get("string"), out)
                at = args[1] if len(args) > 1 else more.get("flags", 0)
                if isinstance(pattern, str) and at and name != "split":
                    fc_marks._FLAGS[pattern] = at
                if got and name in ("findall", "finditer") and isinstance(pattern, str) and sys._getframe(1).f_globals.get("__name__") == "__main__":
                    _greedy(pattern, at, args[0] if args else more.get("string"), lambda p, t, f: sum(1 for _ in re.compile(p, f).finditer(t)))
                bare = isinstance(pattern, str) and "(" not in pattern
                if bare and (name == "fullmatch" or not re_amount(pattern)):
                    return out
                if isinstance(pattern, str) and sys._getframe(1).f_globals.get("__name__") == "__main__":
                    string = args[0] if args else more.get("string")
                    it = (_AMOUNTS if bare else _TRIED).setdefault(pattern, [0, False, []])
                    it[0] += 1
                    if got:
                        it[1] = True
                        if string and len(it) < 204:
                            it.append(string[:2000])
                    elif string and len(it[2]) < 400:
                        it[2].append(string[:200_000])
            except Exception:
                pass
            return out

        call.__name__ = name
        call.__doc__ = real.__doc__
        setattr(re, name, call)

    for name in ("search", "match", "fullmatch", "findall", "finditer"):
        wrap(name)


def _ways(pattern):
    """The words of which a pattern takes one: "(in|out)" gives in and out."""
    from re import _constants as c
    from re import _parser

    out = []

    def walk(tree):
        for op, v in tree.data:
            if op is c.BRANCH:
                words = []
                for one in v[1]:
                    word = "".join(chr(x) if o is c.LITERAL else " " for o, x in one.data).strip()
                    words.append(word if re.fullmatch(r"[^\W\d_][\w ]*", word) and len(word) > 1 else "")
                if len(words) > 1 and all(words):
                    out.append(words)
                for one in v[1]:
                    walk(one)
            elif op is c.SUBPATTERN:
                walk(v[3])

    walk(_parser.parse(pattern))
    return out


def uneven():
    """A pattern that names several words and never found one of them, although the text has it."""
    import fc_marks

    out = []
    for pattern, (times, hit, texts, *found) in _TRIED.items():
        if not hit or len(texts) < 5 or not found or "|" not in pattern:
            continue
        try:
            for words in _ways(pattern):
                has = lambda w, t: re.search(rf"(?<!\w){re.escape(w)}(?!\w)", t)
                for w in words:
                    lost = [t for t in texts if has(w, t) and not any(has(x, t) for x in words if x != w)]
                    if len(lost) < 5 or any(has(w, t) for t in found):
                        continue
                    exact = fc_marks.breaks(pattern, lost, fc_marks._FLAGS.get(pattern, 0))
                    out.append(f"The pattern {_shown(pattern)} names {w!r} but never matched a line with it, for example {lost[0].strip()[:160]!r}. {exact + '. ' if exact else ''}All these lines are missing from every number of this script. Fit the pattern to both forms and run it again.")
        except Exception:
            continue
    return out[:2]


def _hollow(value, depth=0, left=None, blank=False):
    """How many None stand among the values that the script has collected."""
    left = left if left is not None else [4000]
    left[0] -= 1
    if value is None or (blank and value == "" and depth):
        return 1
    if left[0] < 0 or depth > 3 or not isinstance(value, (list, tuple, dict)):
        return 0
    return sum(_hollow(x, depth + 1, left, blank) for x in (value.values() if isinstance(value, dict) else value))


def skipped():
    """Numbers that a pattern could not read while it read others. The rows behind them are gone without a word."""
    out = []
    for pattern, (times, hit, texts, *_) in [*_TRIED.items(), *_AMOUNTS.items()]:
        bare = re.sub(r"\\[a-zA-Z]|\(\?P?<\w+>|\[[^\]]*\]", " ", pattern)
        if not hit or not texts or re.search(r"[^\W\d_]{2,}", bare) or not ("\\d" in pattern or "0-9" in pattern):
            continue
        cells = [t.strip() for t in texts if len(t) < 40 and re.fullmatch(r"[^\w\d]*\d[\d.,' \u00a0\u202f]*[^\w\d]*\w{0,3}", t.strip())]
        if cells and len(cells) < times:
            out.append(f"The pattern {_shown(pattern)} could not read {len(cells)} of {times} values, for example {', '.join(map(repr, list(dict.fromkeys(cells))[:3]))}. Unless the script reads them in another way, such rows are missing from every sum and list. Then read all of them the same way and run it again.")
    return out[:2]


def _shown(pattern):
    """The pattern as it is written in a script: one backslash is one backslash."""
    text = pattern if isinstance(pattern, str) else pattern.decode("latin-1")
    return "'" + text.replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t") + "'"


def _defaults(some):
    """Rows that kept their 0 because the pattern did not fit that text. They look like real values."""
    missed = max((len(set(it[2])) for p, it in some.items() if "\\d" in p or "0-9" in p), default=0)
    if not missed:
        return False
    for name, rows in list(vars(sys.modules["__main__"]).items()):
        if name.startswith("_") or not isinstance(rows, (list, dict)) or not 4 <= len(rows) <= 5000:
            continue
        rows = list(rows.values()) if isinstance(rows, dict) else rows
        rows = [list(r.values()) if isinstance(r, dict) else r for r in rows]
        if not all(isinstance(r, (list, tuple)) and len(r) == len(rows[0]) for r in rows):
            continue
        for column in zip(*rows):
            if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in column) and 0 < sum(v == 0 for v in column) <= missed and sum(v == 0 for v in column) < len(column):
                return True
    return False


def _partly():
    """Searches that worked for some texts and not for others, when the gaps ended up in the result as None."""
    some = {p: it for p, it in _TRIED.items() if it[1] and it[2]}
    if not some:
        return []
    scope = vars(sys.modules["__main__"])
    if not any(_hollow(v, blank=True) for k, v in list(scope.items()) if not k.startswith("_") and isinstance(v, (list, dict))) and not _defaults(some):
        return _few_missed(some)
    # The text in which most of these searches failed shows best what the script has not thought of.
    count = {}
    for pattern, (_, _, texts, *_) in some.items():
        for text in set(texts):
            count.setdefault(text, []).append(pattern)
    text, patterns = max(count.items(), key=lambda x: len(x[1]))
    near = [(_closest(p, [text]), p) for p in patterns]
    (score, line), pattern = max(near)
    alike = _alike(pattern, some[pattern][2]) if score < 4 else []
    if alike:
        n = len(set(some[pattern][2]))
        return [f"Some values stayed empty or 0. {_shown(pattern)} found nothing in {n} text{'s' if n > 1 else ''}, but the same kind of value stands there in other words: {' / '.join(map(repr, alike))}. Make the pattern fit these lines too, so that no value is missing."]
    if score < 2:
        return []
    texts = len(set.intersection(*(set(some[p][2]) for p in patterns)))
    return [f"Some values stayed empty or 0. {_shown(pattern)} found nothing in {texts} text{"s" if texts > 1 else ""}. The closest line in one of them is: {line!r}. Fit the pattern to that form too, so that no value is missing."]


def _few_missed(some):
    """The pattern fits most of the documents. Those that it does not fit are missing from the result without a word."""
    for pattern, (times, _, texts, *_) in some.items():
        whole = [t for t in dict.fromkeys(texts) if t.count("\n") >= 3]
        if times < 4 or not whole or len(whole) < len(set(texts)) or len(whole) > times * 0.4:
            continue
        alike = _alike(pattern, whole)
        if alike:
            return [f"{_shown(pattern)} found nothing in {len(whole)} of {times} texts, so they are missing from the result. The same kind of value stands there in other words: {' / '.join(map(repr, alike))}. Make the pattern fit these too, and print how many texts gave a value."]
    return []


def _group(pattern):
    """The part in brackets that the script wants to have."""
    for m in re.finditer(r"(?<!\\)\((?!\?[:=!<])|(?<!\\)\(\?P<\w+>", pattern):
        depth, i = 1, m.end()
        while i < len(pattern) and depth:
            if pattern[i] == "\\":
                i += 1
            elif pattern[i] in "()":
                depth += 1 if pattern[i] == "(" else -1
            i += 1
        inner = pattern[m.end() : i - 1]
        if "\\d" in inner or "[0-9]" in inner:
            return inner
    return ""


def _alike(pattern, texts):
    """Lines with a value of the same form, a date or an amount, where the words around it did not fit."""
    want, out = _group(pattern), {}
    if not want:
        return []
    try:
        find = re.compile(r"(?<![\w.,-])(?:" + want + r")(?![\w-])")
        for text in dict.fromkeys(texts):
            lines = [x.strip() for x in text[:200_000].splitlines() if any(len(m[0]) > 3 for m in find.finditer(x))]
            # Several lines with such a value leave open which one is meant.
            if len(lines) == 1:
                out[re.sub(r"\d", "0", lines[0])] = lines[0][:200]
    except re.error:
        return []
    return list(out.values())[:3]


def _closest(pattern, texts):
    bare = re.sub(r"\\[a-zA-Z]|\(\?P?<\w+>|\[[^\]]*\]", " ", pattern)
    words = [w.lower() for w in dict.fromkeys(re.findall(r"[^\W\d_]{3,}", bare))][:8]
    number = "\\d" in pattern or "0-9" in pattern
    best = (0, "")
    for text in texts:
        for line in text[:200_000].splitlines():
            low = line.lower()
            score = 2 * sum(w in low for w in words) + (1 if number and re.search(r"\d", line) else 0)
            # Of two lines with the same words the shorter one is about it.
            if (score, -len(line)) > (best[0], -len(best[1]) if best[1] else -10**9):
                best = (score, line.strip()[:300])
    return best


def _by_meaning(patterns):
    """For searches whose words stand nowhere: the sentence that means it."""
    texts = {t for p in patterns for t in _TRIED[p][2]}
    if not patterns or sum(map(len, texts)) > 600_000:
        return {}
    try:
        import fc_meaning

        rows = fc_meaning.sentences([("", t) for t in texts], 4000)
        return {p: found[0][2] for p, found in fc_meaning.nearest(patterns, rows, 1, 4).items()}
    except Exception:
        return {}


def _sources():
    """The texts the script works on as a whole: its own long texts and the text files it opened."""
    main = vars(sys.modules["__main__"])
    out = [(k, v) for k, v in list(main.items()) if isinstance(v, str) and len(v) > 200 and not k.startswith("__")]
    held = {v for _, v in out}
    for path in list(_OPENED)[:12]:
        try:
            if os.path.getsize(path) <= 2_000_000:
                with open(path, encoding="utf-8-sig") as f:
                    text = f.read()
                if text not in held and "\0" not in text[:2000]:
                    out.append((os.path.basename(path), text))
        except (OSError, UnicodeError):
            pass
    return out[:12]


_OPENED = {}


def _cut_apart(pattern, texts, flags=0):
    """The pattern is right, but the text was cut so that its value lies in a piece that was never searched."""
    longest = max(map(len, texts), default=0)
    for name, whole in _sources():
        if len(whole) <= longest or whole in texts:
            continue
        hits = []
        for m in re.compile(pattern, flags).finditer(whole[:600_000]):
            if m[0].strip():
                hits.append(m)
            if len(hits) > 999:
                break
        if not hits:
            continue
        m = hits[0]
        # What stands before the value and was cut off from it: the last piece that was searched.
        ends = [(whole.rfind(t[-60:], 0, m.start()), t) for t in dict.fromkeys(texts) if len(t) > 7]
        at, piece = max(ends, key=lambda x: x[0], default=(-1, ""))
        between = whole[at + len(piece[-60:]) : m.start()] if at >= 0 else ""
        gap = f" Between the searched piece, which ends with {piece[-50:]!r}, and this value stands {between[:80]!r}{' and more' if len(between) > 80 else ''}." if piece and between and len(between) < 2000 else ""
        # The word every entry begins with, if the text itself begins with one.
        head = re.match(r"\s*(\S{3,30})(?=\s)", whole)
        rows = len(re.findall("(?m)^" + re.escape(head[1]) + r"(?=\s)", whole)) if head else 0
        way = f" Here every entry begins with {head[1]!r}: entries = re.split({'(?m)^(?=' + re.escape(head[1]) + ' )'!r}, text)[1:]." if rows > 1 and rows >= len(hits) and head[1] + " " in whole else ""
        many = f"{len(hits)} place{'s' if len(hits) > 1 else ''}"
        return f"The pattern {_shown(pattern)} is right: it fits {many} in {name}, the first is {m[0][:80]!r}. But no piece that was searched holds one, so the text is cut in the wrong place.{gap} Do not change the pattern. Cut {name} only where a new entry begins, at the line that every entry starts with, so that all parts of an entry stay in one piece.{way}"
    return ""


def missed():
    """For every search that never matched, the place in the text that comes closest to it."""
    import fc_marks

    out = _partly()
    never = [p for p, (_, hit, texts, *_) in _TRIED.items() if not hit and texts][:4]
    meant = _by_meaning([p for p in never if _closest(p, _TRIED[p][2])[0] < 4])
    for pattern in never:
        times, _, texts, *_ = _TRIED[pattern]
        try:
            cut = _cut_apart(pattern, texts, fc_marks._FLAGS.get(pattern, 0))
        except Exception:
            cut = ""
        if cut:
            out.append(cut)
            continue
        exact = fc_marks.breaks(pattern, texts, fc_marks._FLAGS.get(pattern, 0))
        if exact or fc_marks.shown(pattern):
            out.append(f"The pattern {_shown(pattern)} matched nothing in {times} tries. {exact + '.' if exact else ''}{(fc_marks.shown(pattern) if exact else fc_marks.shown(pattern).strip()) or ' Write the pattern to fit that.'}")
            continue
        if pattern in meant:
            out.append(f"The pattern {_shown(pattern)} matched nothing in {times} tries. Closest in meaning is: {meant[pattern][:240]!r}. Write the pattern to fit it.")
            continue
        bare = re.sub(r"\\[a-zA-Z]|\(\?P?<\w+>|\[[^\]]*\]", " ", pattern)
        words = [w.lower() for w in dict.fromkeys(re.findall(r"[^\W\d_]{3,}", bare))][:8]
        number = "\\d" in pattern or "0-9" in pattern
        best, seen = (0, ""), 0
        for text in texts:
            for line in text.splitlines():
                seen += len(line)
                if seen > 400_000:
                    break
                low = line.lower()
                score = 2 * sum(w in low for w in words) + (1 if number and re.search(r"\d", line) else 0)
                if score > best[0]:
                    best = (score, line.strip())
        if not best[0]:
            out.append(f"The pattern {_shown(pattern)} matched nothing in {times} tries.")
            continue
        line, low = best[1], best[1].lower()
        at = min([low.find(w) for w in words if w in low] or [m.start() for m in [re.search(r"\d", line)] if m] or [0])
        start = max(0, at - 60)
        out.append(f"The pattern {_shown(pattern)} matched nothing in {times} tries. The closest text is: {line[start:start + 200]!r}. Write the pattern to fit it.")
    return out


def _called(line, name, scope):
    """The function that the line wanted to call, found without calling anything."""
    for chain in re.findall(r"([A-Za-z_][\w.]*)\s*\(", line):
        steps = chain.split(".")
        if steps[-1] != name and not (len(steps) == 1 and name == "__init__"):
            continue
        value = scope.get(steps[0])
        try:
            for step in steps[1:]:
                value = getattr(value, step)
        except Exception:
            continue
        if callable(value):
            return value
    return None


def _by_name(full):
    owner, _, name = full.rpartition(".")
    if not owner:
        return None
    for module in list(sys.modules.values()):
        kind = getattr(module, "__dict__", {}).get(owner.split(".")[-1])
        if isinstance(kind, type) and callable(getattr(kind, name, None)):
            return getattr(kind, name)
    return None


def may_look(path):
    """In Ask the guard ends a script at the first look outside the project, also when it is one of these helpers that looks."""
    if not os.environ.get("FC_QUIET"):
        return True
    from fc_quiet import _SECRET

    place = os.path.normcase(os.path.realpath(path))
    tops = [os.environ.get("FC_ROOT") or os.getcwd(), *(os.environ.get("FC_ATTACHED") or "").split("|")]
    return not _SECRET.search(place) and any((place + os.sep).startswith(os.path.normcase(os.path.realpath(t)) + os.sep) for t in tops if t)


def walk(root):
    """os.walk goes through a junction to wherever it leads."""
    for top, folders, files in os.walk(root):
        folders[:] = [f for f in folders if may_look(os.path.join(top, f))]
        yield top, folders, files


def _elsewhere(name):
    """Where a file really is, or what lies in the folder instead."""
    import difflib

    if re.match(r"https?:", name):
        return []
    hole = re.search(r"\{[A-Za-z_][^{}]*\}", name)
    if hole:
        return [f"  {hole[0]} stands in the name as plain text. The string needs an f before its quotes: f'…{hole[0]}…'"]
    here, root = os.getcwd(), os.environ.get("FC_ROOT") or os.getcwd()
    want = os.path.basename(name.rstrip("\\/")).lower()
    found, looked = [], 0
    for top, folders, files in walk(root):
        folders[:] = [f for f in folders if f not in ("node_modules", ".git", "__pycache__", ".venv")]
        looked += len(files) + len(folders)
        found += [os.path.join(top, f) for f in files + folders if f.lower() == want]
        if len(found) > 3 or looked > 8000:
            break
    if found:
        return [f"  It is not there, but here: {', '.join(os.path.relpath(f, here).replace(os.sep, '/') for f in found[:3])}   (the script runs in {here})"]
    folder = os.path.dirname(os.path.abspath(name))
    if not may_look(folder):
        return ["  There is no file of that name in the project."]
    if os.path.isdir(folder):
        names = sorted(os.listdir(folder))
        near = difflib.get_close_matches(want, names, 4, 0.6)
        rest = [n for n in names if n not in near]
        shown = (near + rest)[:12]
        return [f"  In {folder} there is: {', '.join(shown)}{f' and {len(names) - len(shown)} more' if len(names) > len(shown) else ''}"] if names else [f"  The folder {folder} is empty."]
    return [f"  There is no folder {folder} and no file of that name in the project."]


_BYTES = "  A database that came as bytes, for example out of a zip: con = sqlite3.connect(':memory:'); con.deserialize(data)   Then con.execute('SELECT name, sql FROM sqlite_master').fetchall() lists its tables."


def _tables(scope):
    """The tables and columns that the open database really has."""
    for value in list(scope.values()):
        link = getattr(value, "connection", value)
        if type(link).__name__ != "Connection" or type(link).__module__ != "sqlite3":
            continue
        try:
            names = [r[0] for r in link.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'").fetchall()]
            shown = ["%s(%s)" % (n, ", ".join(str(c[1]) for c in link.execute('PRAGMA table_info("%s")' % n.replace('"', '""')).fetchall()[:30])) for n in names[:12]]
        except Exception:
            continue
        return ["  The database really has: " + "; ".join(shown)] if shown else ["  This database is empty: it has no table at all. Is the path right? sqlite3.connect makes a new empty file when there is none."]
    return []


def _database(error, line, scope):
    """sqlite3 or duckdb was given the content of a file, or something else than a path. Or a name in the query is wrong."""
    if type(error).__module__ == "sqlite3" and re.search(r"no such (?:column|table)|has no column", str(error)):
        return _tables(scope)
    # DuckDB itself offers ANY_VALUE here. A small model took it, and the ID beside the highest value was that of some other row.
    if "must appear in the GROUP BY clause" in str(error) and re.search(r"(?i)\b(?:max|min)\s*\(", str(error)):
        return ["  MAX(x) or MIN(x) is one value, and the other column has one in every row. For the row with the highest x write SELECT other, x FROM t ORDER BY x DESC LIMIT 1, for the lowest ORDER BY x LIMIT 1. For one row in each group keep the GROUP BY and write arg_max(other, x) or arg_min(other, x). ANY_VALUE(other) would be the value of some other row."]
    if not re.search(r"(?i)sqlite|connect|execut|duckdb", line):
        return []
    for name in dict.fromkeys(re.findall(r"[A-Za-z_]\w*", line)):
        value = scope.get(name)
        if hasattr(value, "getvalue"):
            value = value.getvalue()
        if isinstance(value, str) and value.startswith("SQLite format 3") or isinstance(value, (bytes, bytearray, memoryview)) and bytes(value[:15]) == b"SQLite format 3":
            return [_BYTES]
        if type(value).__name__ == "ZipExtFile":
            return [_BYTES.replace("con = ", f"data = {name}.read(); con = ", 1)]
    return []


def _unpacked(error, line, scope):
    """"expected 5, got 4": which names, which item, and where the missing value went."""
    import ast
    import reprlib

    if not isinstance(error, ValueError) or "values to unpack" not in str(error):
        return []
    code = line.strip()
    try:
        tree = ast.parse(code + " pass" if code.endswith(":") else code).body[0]
    except SyntaxError:
        return []
    if isinstance(tree, ast.For):
        names, source, each = tree.target, tree.iter, True
    elif isinstance(tree, ast.Assign):
        names, source, each = tree.targets[0], tree.value, False
    else:
        return []
    if not isinstance(names, (ast.Tuple, ast.List)):
        return []
    way = ""
    if isinstance(source, ast.Call) and isinstance(source.func, ast.Attribute) and isinstance(source.func.value, ast.Name) and source.func.attr in ("values", "items") and not source.args:
        held, way = scope.get(source.func.value.id), source.func.attr
        name = source.func.value.id
        if not isinstance(held, dict):
            return []
        held = list(held.values() if way == "values" else held.items())
    elif isinstance(source, ast.Name):
        held, name = scope.get(source.id), source.id
    else:
        return []
    want = len(names.elts)
    if any(isinstance(n, ast.Starred) for n in names.elts):
        return []
    bad = next((x for x in held if isinstance(x, (tuple, list)) and len(x) != want), None) if each and isinstance(held, (list, tuple, set, dict)) else held
    if not isinstance(bad, (tuple, list)):
        return []
    short = reprlib.Repr()
    short.maxtuple = short.maxlist = 12
    told = ", ".join(ast.unparse(n) for n in names.elts)
    out = f"  This line takes {want} values ({told}), but {'an item of ' if each else ''}{name} holds {len(bad)}: {short.repr(bad)}. Take exactly those, in this order, or change the line that fills {name}."
    if way == "values" and len(bad) == want - 1:
        first = ast.unparse(names.elts[0])
        rest = ", ".join(ast.unparse(n) for n in names.elts[1:])
        out += f" The keys are not in .values(): write for {first}, ({rest}) in {name}.items():"
    elif not way and len(bad) < want:
        made = _made_from(name, scope)
        if made:
            out += f" {name} was made from {made}.values(), and that leaves out the keys of {made}. {made}.items() gives both."
    return [out]


def _made_from(name, scope):
    """The dict whose values went into this name without their keys."""
    try:
        with open(os.path.abspath(sys.argv[0]), encoding="utf-8", errors="replace") as f:
            found = re.findall(r"(?m)^\s*" + re.escape(name) + r"\s*=.*?\b([A-Za-z_]\w*)\.values\(\)", f.read())
    except OSError:
        return ""
    return found[-1] if found and isinstance(scope.get(found[-1]), dict) else ""


def _rows_wanted(error, line, scope):
    """The text of a sheet was used as if it were a table."""
    if not isinstance(error, (TypeError, AttributeError, KeyError, IndexError, ValueError)):
        return []
    values = [scope.get(n) for n in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line))]
    pairs = [v[0] if isinstance(v, list) and v else v for v in values]
    sheet = next((v[0] for v in pairs if isinstance(v, tuple) and len(v) == 2 and isinstance(v[0], str) and v[0].startswith("sheet ") and isinstance(v[1], str)), "")
    if sheet or re.search(r"\bparts\([^)]*sheet", line):
        return [f"  parts() gives text, not rows. For the rows of a sheet by column name: from read_any import table; for r in table(path, {(sheet[6:] or 'the sheet')!r}): r['column name']. Without a sheet name it gives the rows of all sheets."]
    return []


def _list_as_text(error, line, scope):
    """A list was used where a text is needed, mostly the parts of a document."""
    said = str(error)
    if not (isinstance(error, TypeError) and re.search(r"(?:string|str|bytes)\b.*(?:got|not) '?list'?", said) or isinstance(error, AttributeError) and re.match(r"'list' object has no attribute '(?:split|splitlines|find|index|lower|upper|replace|strip|startswith|partition)'", said)):
        return []
    for name in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)):
        value = scope.get(name)
        if not isinstance(value, list) or not value:
            continue
        if all(isinstance(x, tuple) and len(x) == 2 and isinstance(x[1], str) for x in value[:50]):
            return [f"  {name} is no text but a list of {len(value)} pairs (place, text), such as {value[0][0]!r}. For one text of all: '\\n'.join(t for _, t in {name}). For one part at a time: for place, t in {name}. The same goes for every other use of it in this script."]
        if all(isinstance(x, str) for x in value[:50]):
            return [f"  {name} is no text but a list of {len(value)} texts. For one text of all: '\\n'.join({name}). For one at a time: for t in {name}."]
    if re.search(r"\bparts\(", line):
        return ["  parts(path) gives a list of pairs (place, text). For the whole text of a file: from read_any import text; text(path). This goes for every use of parts in this script."]
    return []


def _one_word(error, line, scope):
    """sorted() and sum() over a column that still has its heading in it. str() on all of them lets the script go on, and then the numbers are texts."""
    if not isinstance(error, TypeError) or not re.match(r"'[<>]=?' not supported between instances of '(?:str' and '(?:int|float)|(?:int|float)' and 'str)'|unsupported operand type\(s\) for \+=?: '(?:int|float)' and 'str'", str(error)):
        return []
    for name in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)):
        value = scope.get(name)
        if type(value).__name__ == "Series":
            value = value.tolist()
        if not isinstance(value, (list, tuple, set, frozenset)) or len(value) > 200000:
            continue
        texts, count = list(dict.fromkeys(x for x in value if isinstance(x, str))), sum(isinstance(x, (int, float)) and not isinstance(x, bool) for x in value)
        if not texts or count < 2:
            continue
        if all(re.fullmatch(r"\s*[^\w\s.-]?\s*-?[\d.,]*\d\s*[^\w\s]?\s*", x) for x in texts):
            return [f"  {name} has {count} numbers and {len(texts)} written as text, such as {texts[0]!r}. Make numbers of those first, and keep the others as they are."]
        if len(texts) > 2 or len(texts) >= count:
            return []
        first = isinstance(value, (list, tuple)) and value[0] == texts[0]
        return [f"  {name} has {count} numbers and the text {' and '.join(repr(x[:60]) for x in texts)}. " + ("It comes first, so it is the heading of the column: begin one row lower." if first else "That is most likely the heading of the column: begin one row lower.") + f" Don't make text of the numbers: [x for x in {name} if not isinstance(x, str)] leaves it out."]
    return []


def _reads_only(error, line):
    """json.dump(x, open("new.json")) opens for reading. "No such file" sends the model looking for a file that it should make."""
    if not (isinstance(error, FileNotFoundError) or "not writable" in str(error)):
        return []
    try:
        with open(sys.argv[0], encoding="utf-8") as script:
            source = script.read()
    except (OSError, IndexError, ValueError):
        return []
    opened = r"\bopen\(((?:[^()\n]|\([^()\n]*\))*)\)"
    for found in re.finditer(opened, line if "open(" in line else source):
        inner = found[1]
        if re.search(r"""(?:,\s*|mode\s*=\s*)[rbf]*["'][rbt]*[wax+]""", inner):
            continue
        before, after = found.string[: found.start()].rsplit("\n", 1)[-1], found.string[found.end():]
        name = re.match(r"\s*as\s+(\w+)", after) or re.search(r"(\w+)\s*=\s*$", before)
        uses = rf"\bdump\([^\n]*,\s*{name[1]}\b|\b{name[1]}\.write|\b[wW]riter\(\s*{name[1]}\b|\bfile\s*=\s*{name[1]}\b" if name else ""
        if re.search(r"\bdump\([^\n]*,\s*$|[wW]riter\(\s*$|\bfile\s*=\s*$", before) or re.match(r"\.write", after) or (uses and re.search(uses, source)):
            first = re.split(r",(?![^(]*\))", inner)[0].strip()
            return [f'  open({first}) without a mode only reads. To write the file: open({first}, "w", encoding="utf-8")']
    return []


def _names(error, line, scope):
    """Which column names differ, in one sentence. A guessed 'Price' for 'price' is mostly corrected in one place only."""
    if not isinstance(error, ValueError) or "not in fieldnames" not in str(error):
        return []
    used = [scope[n] for n in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)) if n in scope]
    writer = next((v for v in used if type(v).__name__ == "DictWriter"), None)
    fields = [str(x) for x in getattr(writer, "fieldnames", None) or []]
    rows = [v for v in used if isinstance(v, dict)] or next(([r for r in v if isinstance(r, dict)] for v in used if isinstance(v, (list, tuple))), [])
    if not fields or not rows:
        return []
    kinds = {}
    for number, row in enumerate(rows, 1):
        kinds.setdefault(tuple(str(k) for k in row), []).append(number)
    most = max(kinds, key=lambda k: len(kinds[k]))
    out = [f"  The writer has fieldnames={fields[:40]}, but the rows have {list(most)[:40]}." if set(most) - set(fields) else f"  fieldnames={fields[:40]} fits most rows."]
    for keys, numbers in kinds.items():
        if set(keys) != set(most):
            out.append(f"  Row {numbers[0]}{f' and {len(numbers) - 1} more' if len(numbers) > 1 else ''} has other names: {list(keys)[:40]}.")
    out.append("  Correct every place: the fieldnames, the rows you add and every later use must have the same names, best list(rows[0]) of the rows that were read.")
    return out


def _spelled(error, names):
    """'Price' was asked for and 'price' is there."""
    import difflib

    wanted = error.args[0] if error.args else None
    if not isinstance(wanted, str):
        return ""
    names = [n for n in names if isinstance(n, str)]
    plain = lambda s: re.sub(r"[\W_]+", "", s).lower()
    same = [n for n in names if plain(n) == plain(wanted)] or difflib.get_close_matches(wanted, names, 1, 0.75)
    if not same or same[0] == wanted:
        return ""
    # A name without its closing bracket stood in four lines. One was corrected at a time, and five scripts ended at the next one.
    import linecache

    at = [str(i) for i, x in enumerate(linecache.getlines(sys.argv[0]) if sys.argv else [], 1) if any(q + wanted + q in x for q in "'\"")]
    return f" {wanted!r} is written {same[0]!r} there, exactly so." + (f" The script has it wrong in the lines {', '.join(at[:20])}: correct all of them at once." if len(at) > 1 else "")


def quoted(error):
    """row['Today's Date']: the apostrophe of a name ends the text. "unterminated string literal" did not say so, and the same line came back in the next script."""
    m = re.search(r"""(?:^|[\[(,={:\s])'([^'\n]*[^\W\d_])'((?:s|t|re|ve|ll|d|m)\b[^'\n]*)'""", error.text or "")
    if not m:
        return ""
    name = f"{m[1]}'{m[2]}"
    inside = re.search(r"""\bf(?:"|\"\"\")""", error.text[: m.start()])
    return f'  The apostrophe in {name} ends the text there. Write it between double quotes: "{name}".' + (f' Inside of f"..." take the value out first, such as value = row["{name}"], and then write {{value}}.' if inside else "")


def _summed(error, line, scope):
    """A row of totals below a table. A list with one value too few or a text in a column of numbers failed 20 times in one job, each time in another way."""
    m = re.match(r"\s*(\w+)\.(?:i?loc)\[(?:[^\[\]]|\[[^\[\]]*\])*\](?:\.\w+(?:\(\))?)?\s*=(?!=)", line)
    table = scope.get(m[1]) if m else None
    said = str(error)
    if type(table).__name__ != "DataFrame" or not re.search(r"mismatched columns|equal len keys|Invalid value .* for dtype|did not contain a loop|has no setter|could not broadcast|setting an array element", said):
        return ""
    names, numbers = list(table.columns), [c for c in table.columns if table[c].dtype.kind in "iuf"]
    words = [c for c in names if c not in numbers]
    if not numbers:
        return ""
    shares = [c for c in numbers if re.search(r"%|rate|ratio|share|margin|avg|average|mean|percent", str(c), re.I)]
    label = f", {words[0]!r}: 'Grand Total'" if words else ""
    return (f"  A row of {m[1]} needs one value for each of its {len(names)} columns: {names[:40]}. A row of totals below it is one line: {m[1]}.loc['Grand Total'] = {{**{m[1]}.sum(numeric_only=True){label}}}."
            + (f" {shares[0]!r} is no sum: work it out from the totals afterwards, such as {m[1]}.loc['Grand Total', {shares[0]!r}] = ..." if shares else ""))


def _headings(error, scope, name):
    """A sheet often begins with a title or a date, and the names of its columns stand below that. pandas takes the first row for them, so each script failed
    at the next name, up to 15 times in one job. Gives the row where the names really stand."""
    import linecache

    value = scope.get(name)
    table = value
    if type(value).__name__ == "Series":
        # One row of a table. The table itself mostly stands beside it.
        table = next((v for v in reversed(scope.values()) if type(v).__name__ == "DataFrame" and len(v.columns) == len(value.index) and list(map(str, v.columns)) == list(map(str, value.index))), None)
        if table is None:
            return ""
    asked = str(error.args[0]) if error.args else ""
    wanted = {" ".join(w.split()).lower() for w in ([asked] + re.findall(r"'([^'\n]+)'", asked)) if w.strip()}
    rows = [["" if c is None or c != c else " ".join(str(c).split()) for c in table.iloc[at].tolist()] for at in range(min(len(table), 30))]
    names = [[c for c in row if c and not re.fullmatch(r"-?[\d.,:\s-]+", c)] for row in rows]
    spots = [at for at, row in enumerate(rows) if len(names[at]) >= min(2, len(row)) and wanted & {c.lower() for c in row}]
    if not spots and sum(str(c).startswith("Unnamed:") for c in table.columns) * 2 >= len(table.columns) > 1:
        # The script did not know the names, and the first row has none: the first row of different words that fills as many columns as the rows below it.
        full = max((sum(map(bool, row)) for row in rows), default=0)
        spots = [at for at, row in enumerate(rows) if len(set(names[at])) == sum(map(bool, row)) >= max(2, full * 0.6)]
    for at in spots[:1]:
        row = rows[at]
        # The number counts from the first row that was read. Where the script gave one already, or took rows away, it is not known.
        bare = list(table.columns) == list(range(len(table.columns)))
        script = "".join(linecache.getlines(sys.argv[0])) if sys.argv else ""
        plain = type(table.index).__name__ == "RangeIndex" and table.index[0] == 0 and not re.search(r"header\s*=\s*(?:[1-9]|\[)|\bnames\s*=|\.reset_index\(", script)
        fix = f"Read this sheet with header={at if bare else at + 1} in pd.read_excel or pd.read_csv" if plain else "Read this sheet with the header= of that row"
        return f"  The names of the columns do not stand in the first row of the sheet behind {name}, but below it: {[c for c in row if c][:30]}. {fix}, and do so in every script that reads it. The other sheets have rows of their own, so look at each of them first."
    return ""


def _boxes(error, scope):
    """What stands in the boxes of the slide that a failed line worked with. python-pptx names a box by a number, and "the subtitle" was guessed in five ways."""
    if "pptx" not in sys.modules or not isinstance(error, (AttributeError, KeyError, IndexError, TypeError)):
        return []
    try:
        slide = next((v for v in reversed(scope.values()) if type(v).__name__ == "Slide" and type(v).__module__.startswith("pptx.")), None)
        shape = next((v for v in reversed(scope.values()) if type(v).__module__.startswith("pptx.shapes.") and hasattr(v, "shape_id")), None)
        slide = getattr(shape.part, "slide", slide) if shape is not None else slide
        if slide is None:
            return []
        out = []
        for s in list(slide.shapes)[:12]:
            place = f"placeholder {s.placeholder_format.idx} ({str(s.placeholder_format.type).split(' ')[0].split('.')[-1]})" if s.is_placeholder else s.name
            words = [p.text for p in s.text_frame.paragraphs if p.text.strip()] if s.has_text_frame else []
            out.append(place + (f': "{_cut(words[0], 60)}"' + (f" and {len(words) - 1} more lines" if len(words) > 1 else "") if words else " without text"))
        body = next((s.placeholder_format.idx for s in slide.placeholders if s.placeholder_format.idx and s.has_text_frame), None)
        return ["  The boxes of this slide: " + "; ".join(out) + ". Use " + ("slide.shapes.title.text and " if slide.shapes.title is not None else "") + (f"slide.placeholders[{body}].text_frame" if body is not None else "shape.text_frame") + ", or change single lines with the tool edit on the .pptx file, as read shows them."]
    except Exception:
        return []


def _no_room(error):
    """fpdf says only that one letter does not fit. Mostly the text before this one ended at the right edge and no new line was begun."""
    if "Not enough horizontal space" not in str(error):
        return []
    spot, trace = None, error.__traceback__
    while trace:
        here = trace.tb_frame.f_locals
        if trace.tb_frame.f_code.co_name == "multi_cell" and "prev_x" in here:
            spot = here
        trace = trace.tb_next
    narrow = "The column"
    if spot:
        pdf, wide, x = spot["self"], spot["w"], spot["prev_x"]
        if x > pdf.l_margin + 0.01 and abs(pdf.w - pdf.r_margin - x - wide) < 0.01:
            return ["  The text before this one ended at the right edge, so multi_cell(0, ...) has no room left on that line. Begin a new line first: give the last cell() of each row, and each multi_cell() with nothing beside it, new_x='LMARGIN', new_y='NEXT'. set_x() alone is not enough after a cell(): the new text would stand on top of the old one."]
        narrow = f"A width of {wide:.1f}"
    return [f"  {narrow} is too narrow for one letter. Use fewer or wider columns, smaller text, or a page in landscape: FPDF(orientation='L')."]


def help_for(error, line, scope):
    """How the failed function is really called, or which names the object really has."""
    import difflib
    import inspect

    out = []
    if isinstance(error, TypeError):
        found = re.match(r"([\w.<>]+)\(\) (?:takes|got|missing)", str(error))
        if found:
            full = found[1].replace("<locals>.", "")
            name = full.rsplit(".", 1)[-1]
            call = _called(line, name, scope) or _by_name(full)
            if call:
                try:
                    says = " ".join((inspect.getdoc(call) or "").split())[:220]
                    shown = str(inspect.signature(call))
                    out.append(f"  It is called like this: {name if name != '__init__' else full.split('.')[-2]}{shown if len(shown) < 500 else shown[:500] + '…'}" + (f"  {says}" if says else ""))
                except (TypeError, ValueError):
                    pass
    if isinstance(error, ValueError):
        found = re.match(r"(?:could not convert string to float|invalid literal for int\(\) with base 10): (.*)", str(error))
        euro = found and re.search(r"-?\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![\d.])|-?\d+,\d{1,2}(?!\d)", found[1])
        if euro and "," in euro[0]:
            # 12.500,50: here the comma is the decimal point, so the usual advice would make 12.50050 of it.
            out.append(f"  The comma is the decimal point here: {euro[0]} means {euro[0].replace('.', '').replace(',', '.')}. Write float(re.sub(r'[^0-9,-]', '', text).replace(',', '.'))")
        elif found and re.search(r"\d", found[1]):
            out.append("  The text holds a number with separators or words around it. Clean it first, for example: float(re.search(r'-?\\d[\\d,]*\\.?\\d*', text)[0].replace(',', ''))   (for 1.234,50 remove the points and turn the comma into a point)")
    out += _rows_wanted(error, line, scope) or _list_as_text(error, line, scope) or _one_word(error, line, scope)
    out += _unpacked(error, line, scope)
    out += _database(error, line, scope)
    out += _names(error, line, scope)
    out += _boxes(error, scope)
    out += _no_room(error)
    if isinstance(error, (TypeError, ValueError)) and re.search(r"\bdict\(\s*zip\(", line):
        out.append("  dict(zip(rows)) needs two lists. For rows of pairs write dict(rows).")
    reads = _reads_only(error, line)
    out += reads
    if isinstance(error, FileNotFoundError) and error.filename and not reads:
        out += _elsewhere(os.fsdecode(error.filename))
    wanted, where = None, None
    if isinstance(error, AttributeError) and getattr(error, "name", None):
        wanted, where = error.name, error.obj
    elif isinstance(error, ImportError) and not isinstance(error, ModuleNotFoundError):
        found = re.match(r"cannot import name '(\w+)'", str(error))
        if found:
            wanted, where = found[1], sys.modules.get(error.name or "")
    if wanted and where is not None:
        # Constants and borrowed names only hide the useful ones.
        names = [n for n in dir(where) if not n.startswith("_") and not n.isupper()]
        near = difflib.get_close_matches(wanted, names, 5, 0.5)
        rest = [n for n in names if n not in near]
        what = getattr(where, "__name__", None) or type(where).__name__
        if names:
            out.append(f"  {what} has no {wanted}. It has: " + ", ".join((near + rest)[:40]) + (f" and {len(names) - 40} more" if len(names) > 40 else ""))
    kinds = r"(?i)\.(?:docx|pdf|xlsx|pptx|eml|msg|odt|ods|odp|epub|rtf|xls|png|jpe?g)\b"
    if isinstance(error, (UnicodeDecodeError, SyntaxError)) or type(error).__name__ in ("ParserError", "BadZipFile", "PackageNotFoundError", "InvalidFileException"):
        near = line + " ".join(str(v) for k, v in scope.items() if k in line and isinstance(v, (str, os.PathLike)))
        if isinstance(error, UnicodeDecodeError) and (re.search(kinds, near) or error.object[:4] in (b"PK\x03\x04", b"%PDF")):
            out.append("  This file is no plain text. from read_any import text; text(path) gives the text of any PDF, Word, Excel, slides or mail file.")
        elif isinstance(error, UnicodeDecodeError) and what_is(error.object[:4096]) not in ("plain text", "a web page (HTML text)"):
            real = what_is(error.object[:4096])
            out.append(f"  These bytes are {real or 'a program format'} and no text, so no encoding helps." + (_BYTES if real == "an SQLite database" else ""))
        elif isinstance(error, UnicodeDecodeError):
            out.append("  This file has another encoding. from read_any import text; text(path) reads it, or open it with encoding='cp1252'.")
    import fc_marks

    out += fc_marks.groups(error, line, scope)
    import fc_heads

    out += fc_heads.hint(error, line, scope)
    out += filter(None, [_summed(error, line, scope)])
    below = ""
    if isinstance(error, (KeyError, IndexError)):
        for name in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)):
            value = scope.get(name)
            if type(value).__name__ == "DataFrame":
                out.append(f"  The columns of {name} are: {list(value.columns)[:40]}, {len(value)} rows.{_spelled(error, list(value.columns)) if isinstance(error, KeyError) else ''}")
                below = below or (_headings(error, scope, name) if isinstance(error, KeyError) else "")
            elif type(value).__name__ == "Series" and isinstance(error, KeyError) and len(value) and not any(isinstance(k, int) for k in value.index):
                found = _headings(error, scope, name)
                below = below or found
                if not found:
                    out.append(f"  The names in {name} are: {list(value.index)[:40]}.{_spelled(error, list(value.index))}")
            elif isinstance(value, dict) and len([k for k in value if k is not None]) == 1 and isinstance(next(iter(value)), str) and re.search(r"\w[;\t|]\w", next(iter(value))):
                mark = re.search(r"\w([;\t|])\w", next(iter(value)))[1]
                out.append(f"  The columns of this file are parted by {mark!r} and not by a comma: csv.DictReader(f, delimiter={mark!r}) or pd.read_csv(path, sep={mark!r}).")
            elif isinstance(value, dict) and isinstance(error, KeyError):
                out.append(f"  The keys of {name} are: {[k for k in list(value)[:30]]}" + (f" and {len(value) - 30} more" if len(value) > 30 else "") + ("." + _spelled(error, list(value)) if _spelled(error, list(value)) else ""))
    if below:
        out.append(below)
    return out


_CALM = {"len", "sum", "round", "sorted", "abs", "min", "max", "str", "int", "float", "bool", "list", "dict", "set", "tuple", "range", "enumerate", "zip", "any", "all", "ord", "chr", "divmod", "reversed", "map", "filter", "isinstance", "repr"}
_CALM |= {"split", "splitlines", "strip", "lstrip", "rstrip", "lower", "upper", "title", "capitalize", "replace", "join", "startswith", "endswith", "find", "count", "index", "isdigit", "isalpha", "isalnum", "isupper", "islower", "isspace", "zfill", "format", "get", "items", "keys", "values", "removeprefix", "removesuffix", "partition"}


def _calm(f, known=()):
    """True for a function that only calculates, so that calling it once more changes nothing."""
    import dis
    import math
    import re
    import types

    if f in known:
        return True
    if f.__closure__:
        return False
    todo = [f.__code__]
    while todo:
        code = todo.pop()
        todo += [c for c in code.co_consts if isinstance(c, types.CodeType)]
        # A value can come from outside, so putting something into it is no calculation.
        if any(x.opname.startswith(("STORE_GLOBAL", "DELETE_GLOBAL", "STORE_ATTR", "STORE_SUBSCR", "DELETE_SUBSCR", "IMPORT")) for x in dis.get_instructions(code)):
            return False
        for name in code.co_names:
            value = f.__globals__.get(name)
            if isinstance(value, types.FunctionType):
                if not _calm(value, (*known, f)):
                    return False
            elif value in (math, re) or value is None and (hasattr(math, name) or hasattr(re, name)):
                continue
            elif name not in _CALM and not (name in f.__globals__ and isinstance(value, (int, float, str, tuple, list, dict, set))) and not (isinstance(getattr(__import__("builtins"), name, None), type) and issubclass(getattr(__import__("builtins"), name), BaseException)):
                return False
    return True


def asserted(frame, line):
    """'assert f(2) == 5' says only that it is wrong. This says what f(2) gives."""
    import ast
    import types

    try:
        node = ast.parse(line.strip()).body[0].test
        if not isinstance(node, ast.Compare) or len(node.ops) != 1:
            return ""
        known = {**frame.f_globals, **frame.f_locals}

        def plain(x):
            if isinstance(x, ast.Constant):
                return True
            if isinstance(x, ast.Name):
                return isinstance(known.get(x.id), (int, float, str, bytes, bool, tuple, list, dict, set, type(None)))
            if isinstance(x, (ast.Tuple, ast.List)):
                return all(map(plain, x.elts))
            if isinstance(x, ast.UnaryOp):
                return plain(x.operand)
            # Only functions of the project itself that calculate, with values that cannot be changed.
            if isinstance(x, ast.Call) and not x.keywords and isinstance(x.func, ast.Name):
                f = known.get(x.func.id)
                fixed = all(isinstance(a, ast.Constant) or (isinstance(a, ast.UnaryOp) and isinstance(a.operand, ast.Constant)) for a in x.args)
                if f in (len, sum, round, sorted, abs, min, max, str, int):
                    return all(map(plain, x.args))
                return isinstance(f, types.FunctionType) and "site-packages" not in f.__code__.co_filename and fixed and _calm(f)
            return False

        said = []
        for side, name in ((node.left, "left"), (node.comparators[0], "right")):
            if isinstance(side, ast.Constant):
                continue
            if not plain(side):
                return ""
            value = eval(compile(ast.Expression(side), "<check>", "eval"), known)
            said.append(f"{ast.unparse(side)} gives {_cut(repr(value), 160)}")
        return "Really: " + "; ".join(said) + f". The test wants: {ast.unparse(node)}" if said else ""
    except BaseException:
        return ""
