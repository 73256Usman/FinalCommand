"""Looks for a pattern in the text inside PDF, Word, Excel and PowerPoint files.

Arguments: folder or file, regular expression, glob for names ("" for all), cache folder, seconds, and a pattern for names that are not opened (optional).
Prints JSON: found = [{file, place, line}], looked, left (not reached in time), unread (no text or locked).
The text of a file is kept in the cache folder until the file changes.
"""
import fnmatch
import hashlib
import html
import json
import os
import posixpath
import re
import sys
import time
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import clear_picture  # noqa: E402
import document_kinds as more  # noqa: E402

KINDS = (".pdf", ".docx", ".docm", ".xlsx", ".xlsm", ".pptx", ".pptm", *more.SEARCHED)
PICTURES = (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff")
SKIP = {"node_modules", ".git", "appdata", "$recycle.bin", "windows", "program files", "program files (x86)", "programdata", "system volume information"}


SHOWN, SLOW = "shown: ", "\0"
TESS = os.environ.get("TESSDATA_PREFIX") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime", "integrations", "tessdata")


def plain(xml):
    return html.unescape(re.sub(r"<[^>]+>", "", xml))


def _pdf(path):
    import pypdfium2

    # For a script, Python reads the file, like every other document. The app itself opens a large one without loading all of it.
    return pypdfium2.PdfDocument(open(path, "rb").read() if os.environ.get("FC_QUIET") else path)


def forms(doc):
    """Without this a filled form is drawn as if it were empty. It has to come before the first page is opened."""
    try:
        if doc.get_formtype():
            doc.init_forms()
    except Exception:
        pass
    return getattr(doc, "formenv", None)


def filled(path, parts):
    """What was filled into a form is no part of the text of a page, so it is told behind it."""
    import ctypes

    import pypdfium2.raw as raw

    doc = _pdf(path)
    try:
        env = forms(doc)
        for i in range(min(len(doc), len(parts), 500)) if env else ():
            rows, one = [], doc[i]
            for n in range(min(raw.FPDFPage_GetAnnotCount(one), 1000)):
                a = raw.FPDFPage_GetAnnot(one, n)

                def said(get):
                    size = get(env, a, None, 0)
                    if size <= 2:
                        return ""
                    room = ctypes.create_string_buffer(size)
                    get(env, a, ctypes.cast(room, ctypes.POINTER(raw.FPDF_WCHAR)), size)
                    return re.sub(r"\s+", " ", room.raw[: size - 2].decode("utf-16-le", "replace")).strip()

                try:
                    kind = raw.FPDFAnnot_GetFormFieldType(env, a) if raw.FPDFAnnot_GetSubtype(a) == raw.FPDF_ANNOT_WIDGET else -1
                    if kind in (raw.FPDF_FORMFIELD_CHECKBOX, raw.FPDF_FORMFIELD_RADIOBUTTON):
                        value = (said(raw.FPDFAnnot_GetFormFieldExportValue) or "yes") if raw.FPDFAnnot_IsChecked(env, a) else ""
                    else:
                        value = said(raw.FPDFAnnot_GetFormFieldValue) if kind in (raw.FPDF_FORMFIELD_TEXTFIELD, raw.FPDF_FORMFIELD_COMBOBOX, raw.FPDF_FORMFIELD_LISTBOX) else ""
                    # A list keeps a short sign and shows a word: "NO" for Norway.
                    if kind in (raw.FPDF_FORMFIELD_COMBOBOX, raw.FPDF_FORMFIELD_LISTBOX):
                        value = ", ".join(said(lambda e, x, room, size, k=k: raw.FPDFAnnot_GetOptionLabel(e, x, k, room, size)) for k in range(min(raw.FPDFAnnot_GetOptionCount(env, a), 2000)) if raw.FPDFAnnot_IsOptionSelected(env, a, k)) or value
                    if value:
                        rows.append(f"{said(raw.FPDFAnnot_GetFormFieldAlternateName) or said(raw.FPDFAnnot_GetFormFieldName)}: {value}")
                finally:
                    raw.FPDFPage_CloseAnnot(a)
            told = "Filled into the form on this page:\n" + "\n".join(dict.fromkeys(rows))
            if rows and told not in parts[i][1]:
                parts[i] = [parts[i][0], parts[i][1].rstrip() + "\n\n" + told]
    except Exception:
        # The text of the pages is there all the same.
        pass
    finally:
        doc.close()


def pdf(path):
    doc = _pdf(path)
    try:
        return [[f"page {i + 1}", doc[i].get_textpage().get_text_range()] for i in range(min(len(doc), 5000))]
    finally:
        doc.close()


def letters():
    """The text recognition. It lives beside the integrations, which use the same Python version."""
    sys.path.append(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime", "integrations", "py", "Lib", "site-packages"))
    import tesserocr

    return tesserocr.PyTessBaseAPI(path=TESS, lang="eng", psm=tesserocr.PSM.AUTO)


def sized(im):
    """A picture in the size that is read best, on white as a page shows it."""
    from PIL import Image, ImageOps

    im = ImageOps.exif_transpose(im)
    if im.has_transparency_data:
        im = im.convert("RGBA")
        im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im)
    im = im.convert("RGB")
    if max(im.size) < 1600:
        im = im.resize((im.width * 2, im.height * 2))
    im.thumbnail((5000, 5000))
    return im


def scanned(path, parts, seconds):
    """Reads the pages that are only pictures. Returns how many were left when the time was over."""
    empty = [i for i, (_, t) in enumerate(parts) if len(t.strip()) < 12]
    if not empty:
        return 0
    end = time.monotonic() + seconds
    doc = _pdf(path)
    left = 0
    try:
        with letters() as api:
            for i in empty:
                if time.monotonic() > end:
                    left += 1
                    continue
                page = doc[i]
                # A page that is really blank has nothing drawn on it.
                if not any(True for _ in page.get_objects(max_depth=2)):
                    continue
                width, height = page.get_size()
                said = clear_picture.read(api, page.render(scale=min(2.5, 4200 / max(width, height, 1))).to_pil())
                if said:
                    parts[i] = [parts[i][0] + ", read from the picture", said]
    except (ImportError, KeyError, RuntimeError):
        return len(empty)
    finally:
        doc.close()
    return left


def picture(path):
    from PIL import Image

    im = Image.open(path)
    out = []
    with letters() as api:
        for i in range(min(getattr(im, "n_frames", 1), 200)):
            im.seek(i)
            out.append([f"page {i + 1}, read from the picture", clear_picture.read(api, sized(im))])
    return out


def placed(z, part, xml):
    """The pictures that a part of a Word file shows, in their order. One that was taken out can still lie in the file."""
    folder, name = part.rsplit("/", 1)
    try:
        links = [dict(re.findall(r'\b(Id|Target)="([^"]*)"', r)) for r in re.findall(r"<Relationship\b[^>]*>", z.read(f"{folder}/_rels/{name}.rels").decode("utf-8", "replace"))]
    except KeyError:
        return []
    at = {r.get("Id"): posixpath.normpath(posixpath.join("/" + folder, html.unescape(r.get("Target", "")))).lstrip("/") for r in links}
    shown = [at.get(i) for i in re.findall(r'<(?:a:blip|v:imagedata)\b[^>]*?\br:(?:embed|id)="([^"]+)"', xml)]
    return [n for n in shown if n in z.NameToInfo]


def pictures(path, parts, cache, seconds):
    """Reads the pictures of a Word file, such as a pasted table. Those that were not read are named. What was read is kept by
    picture, so that a change of the text or the next file with the same logo costs no time. A picture gets 10 seconds, and all files of a script together 20."""
    global LEFT, SPENT
    names = [p[len(SHOWN):] for p, _ in parts if p.startswith(SHOWN)]
    out = [p for p in parts if not p[0].startswith(SHOWN)]
    if not names:
        return out
    start, api, late, unread, blank = time.monotonic() - SPENT, None, 0, [], []
    with zipfile.ZipFile(path) as z:
        for name in names:
            info, now, said = z.getinfo(name), time.monotonic(), None
            end = min(start + min(seconds, 20), now + 10)
            kept = os.path.join(cache, f"picture-{info.CRC:08x}-{info.file_size}.txt")
            if cache and os.path.exists(kept):
                with open(kept, encoding="utf-8") as f:
                    said = f.read()
            elif seconds and now >= end:
                late += 1
            elif seconds and info.file_size <= 64 << 20:
                try:
                    from PIL import Image

                    im = Image.open(z.open(name), formats=("PNG", "JPEG", "GIF", "BMP", "TIFF", "WEBP"))
                    if im.width * im.height <= 60_000_000:
                        api = api or letters()
                        said = clear_picture.read(api, sized(im), end, True).strip()
                        # One or two letters are what a logo or an icon looks like to the text recognition.
                        said = said if len(re.findall(r"\w", said)) > 2 else ""
                except TimeoutError:
                    # Another try is only worth it when the time of all pictures was over, and not that of this one.
                    late += end < now + 10
                    said = None if end < now + 10 else SLOW
                except Exception:
                    # A drawing (EMF), a damaged picture or no text recognition. The text of the file is there all the same.
                    pass
                if cache and said is not None:
                    os.makedirs(cache, exist_ok=True)
                    with open(kept + str(os.getpid()), "w", encoding="utf-8") as f:
                        f.write(said)
                    os.replace(kept + str(os.getpid()), kept)
            # The name comes from the file and stands between brackets.
            own = re.sub(r"[^\w.-]", "_", posixpath.basename(name))[:80]
            if said and said != SLOW:
                out.append([f"picture {own}, read from the picture", said])
            else:
                (blank if said == "" else unread).append(own)
    if api:
        api.End()
    SPENT = time.monotonic() - start
    LEFT = late or LEFT
    for some, what in ((unread, "not read"), (blank, "without text")):
        if some:
            out.append([f"picture{'s' if len(some) > 1 else ''} {', '.join(some[:20])}{f' and {len(some) - 20} more' if len(some) > 20 else ''}, {what}", ""])
    return out


def word(path):
    with zipfile.ZipFile(path) as z:
        parts = [n for n in z.namelist() if re.fullmatch(r"word/(?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml", n)]
        rows, shown = [], []
        levels, usual = {}, 22
        if "word/styles.xml" in z.namelist():
            styles = z.read("word/styles.xml").decode("utf-8", "replace")
            for s in re.findall(r'<w:style\b[^>]*w:type="paragraph".*?</w:style>', styles, re.S):
                name, depth = re.search(r'w:styleId="([^"]+)"', s), re.search(r'<w:outlineLvl w:val="(\d)"', s)
                if name and depth and int(depth[1]) < 9:
                    levels[name[1]] = int(depth[1]) + 1
                elif name and re.search(r'<w:name w:val="title"', s, re.I):
                    levels[name[1]] = 1
        for n in parts:
            looks = []
            xml = z.read(n).decode("utf-8", "replace")
            shown += placed(z, n, xml)
            xml = re.sub(r"<w:(?:tab|br)\b[^>]*>", " ", xml)
            # A table row is one line, so that a value stays beside its name.
            xml = re.sub(
                r"<w:tr\b(?:(?!<w:tr\b).)*?</w:tr>",
                lambda m: "<w:p>" + html.escape(" | ".join(re.sub(r"\s+", " ", plain(c.replace("</w:p>", " "))).strip() for c in re.split(r"</w:tc>", m[0])[:-1])) + "</w:p>",
                xml,
                flags=re.S,
            )
            if n.endswith("comments.xml") and "</w:comment>" in xml:
                rows.append("Comments in the document:")
            for p in re.split(r"</w:p>", xml):
                style = re.search(r'<w:pStyle w:val="([^"]+)"', p)
                head = style and re.fullmatch(r"(?:Heading|berschrift|Titre)(\d)", style[1])
                own = re.search(r'<w:outlineLvl w:val="(\d)"', p)
                level = int(head[1]) if head else int(own[1]) + 1 if own and int(own[1]) < 9 else levels.get(style[1], 0) if style else 0
                runs = [r for r in re.findall(r"<w:r\b.*?</w:r>", p, re.S) if plain(r).strip()]
                sizes = [int(m[1]) if (m := re.search(r'<w:sz w:val="(\d+)"', r)) else usual for r in runs]
                bold = bool(runs) and all(re.search(r'<w:b(?: w:val="(?:1|true)")?/>', r) for r in runs)
                looks.append([plain(p).strip(), level, min(sizes, default=usual), bold and n == "word/document.xml"])
            rows += more.headed(looks)
        return [["text", "\n".join(r for r in rows if r.strip())]] + [[SHOWN + n, ""] for n in dict.fromkeys(shown)]


def deck(names, read):
    """The slides as they are shown. A slide that is moved keeps its file, and one that was taken out can still lie there."""
    files = sorted((n for n in names if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=lambda n: int(re.findall(r"\d+", n)[0]))
    try:
        links = [dict(re.findall(r'\b(Id|Target)="([^"]+)"', r)) for r in re.findall(r"<Relationship\b[^>]*>", read("ppt/_rels/presentation.xml.rels").decode())]
        at = {r["Id"]: "ppt/slides/" + r["Target"].rsplit("/", 1)[-1] for r in links}
        shown = [at.get(i) for i in re.findall(r'<p:sldId\b[^>]*\br:id="([^"]+)"', read("ppt/presentation.xml").decode())]
    except KeyError:
        shown = []
    return [n for n in shown if n in files] or files


def slides(path):
    with zipfile.ZipFile(path) as z:
        names = deck(z.namelist(), z.read)

        def said(n):
            text = re.sub(r"<a:tableStyleId>[^<]*", "", z.read(n).decode("utf-8", "replace"))
            return "\n".join(plain(p) for p in re.split(r"</a:p>", text) if plain(p).strip())

        out = []
        for i, n in enumerate(names, 1):
            body = said(n)
            try:
                notes = re.search(r'Target="\.\./(notesSlides/[^"]+)"', z.read(n.replace("slides/", "slides/_rels/") + ".rels").decode())
                spoken = said("ppt/" + notes[1]) if notes else ""
            except KeyError:
                spoken = ""
            out.append([f"slide {i}", body + ("\nSpeaker notes: " + spoken if re.search(r"[^\d\s]", spoken) else "")])
        return out


def formulas(path):
    """The formulas of every sheet by place. Only for a workbook that has some and is not too large to read twice."""
    import openpyxl

    out = {}
    try:
        with zipfile.ZipFile(path) as z:
            parts = [n for n in z.namelist() if re.match(r"xl/worksheets/[^/]+\.xml$", n)]
            if sum(z.getinfo(n).file_size for n in parts) > 8 << 20 or not any(re.search(rb"<f[\s>/]", z.read(n)) for n in parts):
                return out
        book = openpyxl.load_workbook(path, read_only=True)
        try:
            for s in book.worksheets:
                for n, r in enumerate(s.iter_rows(values_only=True), 1):
                    for i, c in enumerate(r, 1):
                        if isinstance(c, str) and c.startswith("="):
                            out.setdefault(s.title, {})[(n, i)] = c
        finally:
            book.close()
    except Exception:
        pass
    return out


def columns(rows, most=12):
    """Where the values stand, as "rows 3 to 18: H". rows: [(row, [the numbers of its columns with a value])].
    Nothing for a table that leaves no column empty: there the headings say it."""
    from openpyxl.utils import get_column_letter as letter

    used = {c for _, own in rows for c in own}
    if len(used) == max(used, default=0):
        return ""
    runs = []
    for n, own in rows:
        if runs and runs[-1][2] == own:
            runs[-1][1] = n
        else:
            runs.append([n, n, own])
    said = [(f"row {a}: " if a == b else f"rows {a} to {b}: ") + ", ".join(map(letter, own[:30])) + (" and more" if len(own) > 30 else "") for a, b, own in runs[:most]]
    return "; ".join(said) + (f"; from row {runs[most][0]} on see cell.coordinate in openpyxl" if len(runs) > most else "")


def sheets(path):
    import openpyxl

    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sums = formulas(path)
    try:
        out = []
        for s in book.worksheets:
            rows, own, at = [], sums.get(s.title, {}), []
            for n, r in enumerate(s.iter_rows(values_only=True), 1):
                # A formula whose result was never stored would look like an empty cell.
                cells = {i: str(own.get((n, i), "") if c is None else c) for i, c in enumerate(r, 1) if c is not None or (n, i) in own}
                if cells:
                    rows.append(f"row {n}: " + " | ".join(cells.values()))
                    at.append((n, list(cells)))
                if len(rows) >= 20000 or n >= 300000:
                    break
            if own:
                from openpyxl.utils import get_column_letter as letter

                some = [f"{letter(c)}{r} {f}" for (r, c), f in list(own.items())[:20]]
                rows.append("formulas: " + ", ".join(some) + (f" and {len(own) - 20} more" if len(own) > 20 else ""))
            out.append([f"sheet {s.title}", "\n".join(rows), columns(at)])
        return out
    finally:
        book.close()


def hue(rgb):
    """The everyday name of a color such as "FFFF00"."""
    import colorsys

    h, l, s = colorsys.rgb_to_hls(*(int(rgb[i : i + 2], 16) / 255 for i in (0, 2, 4)))
    if l > 0.97 or l < 0.06 or s < 0.12:
        return "white" if l > 0.97 else "black" if l < 0.06 else "gray"
    if 15 <= h * 360 < 45 and l < 0.4:
        return "brown"
    name = next(n for n, end in (("red", 15), ("orange", 44), ("yellow", 70), ("green", 165), ("turquoise", 195), ("blue", 255), ("purple", 290), ("pink", 345), ("red", 361)) if h * 360 < end)
    return ("light " if l > 0.8 else "dark " if l < 0.25 else "") + name


def painted(path, most=3000):
    """The cells of a workbook with a fill or a font color, as "- fill yellow (rgb "00FFFF00"): H2:H18".
    The code is the one that openpyxl gives: a small model that compares with "FFFF00" finds no cell."""
    import openpyxl
    from openpyxl.styles.colors import COLOR_INDEX
    from openpyxl.utils import get_column_letter as letter

    with zipfile.ZipFile(path) as z:
        pages = [n for n in z.namelist() if re.match(r"xl/worksheets/[^/]+\.xml$", n)]
        if sum(z.getinfo(n).file_size for n in pages) > 8 << 20:
            return []
        rules = any(b"<conditionalFormatting" in z.read(n) for n in pages)
    book = openpyxl.load_workbook(path, read_only=True)
    theme = re.search(rb"<a:clrScheme.*?</a:clrScheme>", book.loaded_theme or b"", re.S)
    theme = [x.decode() for x in re.findall(rb'(?:lastClr|srgbClr val)="(\w{6})"', theme[0])] if theme else []
    theme[:4] = [theme[i] for i in (1, 0, 3, 2)] if len(theme) > 3 else theme[:4]

    def exact(c):
        return str(c.rgb) if c.type == "rgb" else ""

    def code(c):
        if c is None:
            return ""
        if c.type == "rgb":
            return str(c.rgb)[-6:].upper()
        if c.type == "indexed":
            return COLOR_INDEX[c.indexed][-6:] if c.indexed < 64 else ""
        if c.type != "theme" or c.theme >= len(theme):
            return ""
        # Excel makes a color of the theme lighter or darker by its tint.
        return "".join(f"{round(v + (255 - v) * c.tint if c.tint > 0 else v * (1 + c.tint)):02X}" for v in bytes.fromhex(theme[c.theme]))

    out = []
    try:
        for s in book.worksheets:
            found = {}
            for row in s.iter_rows():
                for c in row:
                    if not getattr(c, "has_style", False):
                        continue
                    fill, ink = c.fill, code(c.font.color) if c.value is not None else ""
                    if fill.fill_type and (rgb := code(getattr(fill, "fgColor", None))) and hue(rgb) != "white":
                        found.setdefault(("fill", rgb, exact(fill.fgColor)), []).append((c.row, c.column))
                    if ink and hue(ink) != "black":
                        found.setdefault(("text", ink, exact(c.font.color)), []).append((c.row, c.column))
            for (what, rgb, full), cells in found.items():
                blocks = []
                for r, c in cells:
                    # Cells of a row are joined first, then rows that reach from the same column to the same column.
                    if blocks and blocks[-1][0] == r and blocks[-1][3] == c - 1:
                        blocks[-1][3] = c
                    else:
                        blocks.append([r, c, r, c])
                whole = {}
                for r, a, _, b in blocks:
                    runs = whole.setdefault((a, b), [])
                    if runs and runs[-1][1] == r - 1:
                        runs[-1][1] = r
                    else:
                        runs.append([r, r])
                places = [f"{letter(a)}{r}" + (f":{letter(b)}{e}" if (a, r) != (b, e) else "") for (a, b), runs in whole.items() for r, e in runs]
                out.append(f"- [sheet {s.title}] {what} {hue(rgb)}{f' (rgb "{full}")' if full else ''}: {', '.join(places[:60])}" + (f" and {len(places) - 60} more places" if len(places) > 60 else ""))
    finally:
        book.close()
    for i, x in enumerate(out):
        most -= len(x)
        if most < 0:
            out[i:] = [f"and {len(out) - i} more, not shown here"]
            break
    return out + (["Colors that come from conditional formatting are not in this list."] if rules else [])


def bare(parts):
    """The parts as [place, text]. Where the values of a sheet stand is kept beside them."""
    COLUMNS.clear()
    COLUMNS.update({p[0]: p[2] for p in parts if len(p) > 2 and p[2]})
    return [p[:2] for p in parts]


def text(path, cache, seconds=0):
    parts = _text(path, cache, seconds)
    return pictures(path, parts, cache, seconds) if path.lower().endswith((".docx", ".docm")) else parts


def _text(path, cache, seconds):
    info = os.stat(path)
    key = hashlib.sha256(f"10|{os.path.abspath(path).lower()}|{info.st_size}|{info.st_mtime_ns}".encode()).hexdigest()[:32]
    kept = os.path.join(cache, key + ".json")
    ext = os.path.splitext(path)[1].lower()
    if ext in more.FRESH:
        return more.READ[ext](path)
    parts = None
    try:
        with open(kept, encoding="utf-8") as f:
            parts = json.load(f)
        # Pictures of pages are only read when somebody opens the file, not in a search over many files.
        if ext != ".pdf" or not seconds or all(len(t.strip()) >= 12 for _, t in parts):
            return bare(parts)
    except (OSError, ValueError):
        pass
    parts = parts or (picture if ext in PICTURES else more.READ[ext] if ext in more.READ else pdf if ext == ".pdf" else word if ext in (".docx", ".docm") else slides if ext in (".pptx", ".pptm") else sheets)(path)
    if ext == ".pdf" and seconds:
        left = scanned(path, parts, seconds)
        if left:
            global LEFT
            LEFT = left
    if ext == ".pdf":
        filled(path, parts)
    if not cache:
        return bare(parts)
    os.makedirs(cache, exist_ok=True)
    with open(kept + str(os.getpid()), "w", encoding="utf-8") as f:
        json.dump(parts, f)
    os.replace(kept + str(os.getpid()), kept)
    return bare(parts)


def hidden(path, most=100):
    """The links of a PDF or Word file whose address does not stand in their text. They are no part of the text itself."""
    ext, rows, late = os.path.splitext(path)[1].lower(), [], []
    if ext == ".pdf":
        import ctypes

        import pypdfium2

        raw, doc = pypdfium2.raw, pypdfium2.PdfDocument(path)
        end = time.monotonic() + 5
        try:
            for i in range(len(doc)):
                if time.monotonic() > end:
                    late = [f"The links from page {i + 1} on were not looked at."]
                    break
                page, at, link = doc[i], ctypes.c_int(0), raw.FPDF_LINK()
                words = None
                while raw.FPDFLink_Enumerate(page, at, link):
                    action = raw.FPDFLink_GetAction(link)
                    size = raw.FPDFAction_GetURIPath(doc, action, None, 0) if action else 0
                    if size < 2:
                        continue
                    url, box = ctypes.create_string_buffer(size), raw.FS_RECTF()
                    raw.FPDFAction_GetURIPath(doc, action, url, size)
                    words = words or page.get_textpage()
                    shown = words.get_text_bounded(box.left, box.bottom, box.right, box.top) if raw.FPDFLink_GetAnnotRect(link, box) else ""
                    rows.append([shown, url.value.decode("utf-8", "replace")])
        finally:
            doc.close()
    elif ext in (".docx", ".docm"):
        with zipfile.ZipFile(path) as z:
            for n in z.namelist():
                m = re.fullmatch(r"word/_rels/((?:document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml)\.rels", n)
                if not m or "word/" + m[1] not in z.namelist():
                    continue
                to = {}
                for tag in re.findall(r"<Relationship\b[^>]*>", z.read(n).decode("utf-8", "replace")):
                    a = dict(re.findall(r'(\w+)="([^"]*)"', tag))
                    to[a.get("Id")] = html.unescape(a.get("Target", "")) if a.get("TargetMode") == "External" else ""
                xml = z.read("word/" + m[1]).decode("utf-8", "replace")
                rows += [[plain(x[2]), to[x[1]]] for x in re.finditer(r'<w:hyperlink\b[^>]*?r:id="([^"]+)"[^>]*>(.*?)</w:hyperlink>', xml, re.S) if to.get(x[1])]
                rows += [["", x] for x in re.findall(r'\bHYPERLINK\s+"([^"]+)"', plain("".join(re.findall(r"<w:instrText\b[^>]*>.*?</w:instrText>", xml, re.S))))]
    bare = lambda t: re.sub(r"\s+|/$", "", t).lower()
    found = list(dict.fromkeys(more.led(*x) for x in rows if bare(x[1]) not in bare(x[0])))
    # The false ones come first, so that none of them is cut off.
    found.sort(key=lambda x: "  [shows " not in x)
    return found[:most] + ([f"and {len(found) - most} more, not shown here"] if len(found) > most else []) + late


def marked(path, most=4000):
    """The bold, italic, underlined, struck and highlighted words of a Word file, each with the place where it stands. Those of a table stand together by
    their look and go from the left column to the right. One line for each cell held the same, and a small model took the other row in 4 of 5 cards (#317)."""
    if not path.lower().endswith((".docx", ".docm")):
        return []
    from xml.etree import ElementTree

    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    names = {"b": "bold", "i": "italic", "u": "underlined", "strike": "struck out", "highlight": "highlighted"}

    def tidy(t):
        return re.sub(r"\s+", " ", t).strip()

    def own(node):
        return {say: e.get(w + "val", "1") not in ("0", "false", "off", "none") for tag, say in names.items() if (e := node.find(f"{w}rPr/{w}{tag}")) is not None}

    def runs(node):
        # Word cuts a word into several runs. Those that look the same are joined.
        found = []
        for e in node.iter():
            if e.tag == w + "p":
                found.append(["", " "])
            elif e.tag == w + "r":
                text = "".join(x.text or "" if x.tag == w + "t" else " " for x in e if x.tag in (w + "t", w + "tab", w + "br"))
                style = e.find(f"{w}rPr/{w}rStyle")
                look = {**(styles.get(style.get(w + "val"), {}) if style is not None else {}), **own(e)}
                look = ", ".join(k for k, v in look.items() if v)
                if text and found and found[-1][0] == look:
                    found[-1][1] += text
                elif text:
                    found.append([look, text])
        return found

    def short(t, n):
        return t[:n] + ("…" if len(t) > n else "")

    def table(rows):
        """{"italic": ["Wychmere (row 2, column 1)", "Society (row 1, column 2)"]}"""
        found, two = {}, len(rows) == 2
        # "An italic heading means the lower cell": what stands below a heading. A small model took the upper one.
        heads = len(rows) in (3, 4) and not any(look and tidy(t) for r in rows[1:] for c in r for look, t in c)
        for n, r in enumerate(rows, 1):
            for i, c in enumerate(r, 1):
                whole = tidy("".join(t for _, t in c))
                under = [short(tidy("".join(t for _, t in x[i - 1])), 60) for x in rows[1:] if len(x) >= i] if heads else []
                below = f", below it {under[0]} (upper) and {under[1]} (lower)" if len(under) == 2 else f", below it from the top down {', '.join(under)}" if under else ""
                for look, t in c:
                    t = tidy(t)
                    for one in look.split(", ") if look and t else []:
                        found.setdefault(one, []).append((i, n, f"{short(t, 100)} ({'' if t == whole else f'in {chr(34)}{short(whole, 60)}{chr(34)}, '}{('upper row', 'lower row')[n - 1] if two else f'row {n}'}, column {i}{below})"))
        for look in names.values():
            items = [x for _, _, x in sorted(found.get(look, []))]
            shown = items[: max(3, next((k for k in range(len(items)) if sum(map(len, items[: k + 1])) > 1200), len(items)))]
            if items:
                yield f"- {look}: {', '.join(shown)}" + (f" and {len(items) - len(shown)} more in this table" if len(items) > len(shown) else "")

    def note(e, above):
        for x in e.iter(w + "commentReference"):
            at.setdefault(x.get(w + "id"), above["head"] or above["text"])

    def places(node, above):
        for e in node:
            if e.tag == w + "tbl":
                note(e, above)
                # A row that holds a table of its own is a frame. What stands in it comes by itself.
                deeper = {r for t in e.iter(w + "tbl") if t is not e for r in t.iter(w + "tr")}
                rows = [r for r in e.iter(w + "tr") if r not in deeper]
                cells = [[runs(c) for c in r.iter(w + "tc")] if r.find(f".//{w}tr") is None else [] for r in rows]
                if sum(map(len, cells)) > 1:
                    above["tables"] += 1
                    lines, name = list(table(cells)), above["head"] or above["text"]
                    if lines:
                        under = f' under "{short(name, 80)}"' if name else ""
                        yield f"Table {above['tables'] if above['tables'] > 1 else ''}".rstrip() + f"{under}, each look from the left column to the right:"
                        yield from lines
                    for r, c in zip(rows, cells):
                        if not c:
                            yield from places(r, above)
                    continue
            if e.tag != w + "p":
                yield from places(e, above)
                continue
            line = tidy("".join(t for _, t in runs(e)))
            style = e.find(f"{w}pPr/{w}pStyle")
            if line:
                head = e.find(f"{w}pPr/{w}outlineLvl") is not None or style is not None and (style.get(w + "val") in levels or re.fullmatch(r"(?:Heading|berschrift|Titre)\d", style.get(w + "val", "")))
                above.update({"head": line, "tables": 0} if head else {"text": line})
            note(e, above)
            for look, t in runs(e):
                t = tidy(t)
                if look and t:
                    yield f"- {look}: {short(t, 300)}" + ("" if t == line else f' (in "{line[:100]}")')

    def remarks(root):
        # The comments stand behind the whole text. "The day is the one in italics" does not say of which table it speaks, only its place does.
        for c in root.iter(w + "comment"):
            for p in c.iter(w + "p"):
                line = tidy("".join(t for _, t in runs(p)))
                if at.get(c.get(w + "id")) and re.search(r"\b(?:bold|itali|underlin|highlight|struck)", line, re.I):
                    yield f'The comment "{short(line, 80)}" stands under "{short(at[c.get(w + "id")], 80)}"'

    at = {}
    with zipfile.ZipFile(path) as z:
        styles, levels = {}, set()
        if "word/styles.xml" in z.namelist():
            known = list(ElementTree.fromstring(z.read("word/styles.xml")).iter(w + "style"))
            styles = {s.get(w + "styleId"): own(s) for s in known if s.get(w + "type") == "character"}
            levels = {s.get(w + "styleId") for s in known if s.get(w + "type") == "paragraph" and s.find(f"{w}pPr/{w}outlineLvl") is not None}
        out = [x for n in z.namelist() if re.fullmatch(r"word/(?:document|footnotes|endnotes|comments)\.xml", n) for x in places(ElementTree.fromstring(z.read(n)), {"head": "", "text": "", "tables": 0})]
        if at and "word/comments.xml" in z.namelist():
            out += remarks(ElementTree.fromstring(z.read("word/comments.xml")))
    for i, x in enumerate(out):
        most -= len(x)
        if most < 0:
            return out[:i] + [f"and {len(out) - i} more, not shown here. To see them use run_python with python-docx"]
    return out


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


def near(terms, docs, seconds=6):
    """For words that stand nowhere: the sentences that mean the same. docs: [(path, parts)]."""
    try:
        import fc_meaning

        rows = fc_meaning.sentences([((path, place), body) for path, parts in docs for place, body in parts])
        return {t: [[*where, line] for _, where, line in found] for t, found in fc_meaning.nearest(terms, rows, 2, seconds).items()}
    except Exception:
        return {}


def member(path, name, cache):
    """The text of one file inside an archive, named the way a path is written: bundle.zip/policy.json."""
    import hashlib

    with zipfile.ZipFile(path) as z:
        names, flat = [i for i in z.infolist() if not i.is_dir()], lambda s: s.replace("\\", "/").strip("/").lower()
        same = [i for i in names if flat(i.filename) == flat(name)] or [i for i in names if flat(i.filename).rsplit("/", 1)[-1] == flat(name).rsplit("/", 1)[-1]]
        if len(same) != 1:
            shown = ", ".join(i.filename for i in (same or names)[:40])
            raise ValueError(f"{'has more than one' if same else 'holds no'} {name}. It holds: {shown}{' and more' if len(same or names) > 40 else ''}")
        one = same[0]
        if one.flag_bits & 1:
            raise ValueError(f"needs a password for {one.filename}")
        if one.file_size > 64 << 20:
            raise ValueError(f"holds {one.filename} with {one.file_size >> 20} MB, which is too much to read at once. Work on it with run_python: zipfile.ZipFile(path).open({one.filename!r})")
        data = z.read(one)
    kind = os.path.splitext(one.filename)[1].lower()
    if re.fullmatch(r"\.(?:pdf|doc[xm]|xls[xm]?|ppt[xm]|eml|msg|od[tsp]|epub|rtf|zip)", kind):
        os.makedirs(cache, exist_ok=True)
        # Its own name never becomes a path here.
        kept = os.path.join(cache, "zip-" + hashlib.sha256(data).hexdigest()[:24] + kind)
        try:
            with open(kept, "wb") as f:
                f.write(data)
            return one.filename, text(kept, cache, 60)
        finally:
            if os.path.exists(kept):
                os.unlink(kept)
    if b"\0" in data[:8000] and not data.startswith((b"\xff\xfe", b"\xfe\xff")):
        raise ValueError(f"holds {one.filename} with {len(data)} bytes, and that is no text. To use it, take it out with run_python: zipfile.ZipFile(path).extract({one.filename!r}, folder)")
    for code in ("utf-16",) if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return one.filename, [["text", data.decode(code)]]
        except UnicodeDecodeError:
            pass


def page(path, number, out):
    """One page of a PDF as a picture, to look at it."""
    import pypdfium2

    doc = pypdfium2.PdfDocument(path)
    forms(doc)
    try:
        if not 1 <= number <= len(doc):
            raise ValueError(f"has {len(doc)} page{'s' if len(doc) != 1 else ''}, so there is no page {number}")
        one = doc[number - 1]
        wide, high = one.get_size()
        one.render(scale=min(2, 2000 / max(wide, high, 1))).to_pil().convert("RGB").save(out, "PNG")
        return len(doc)
    finally:
        doc.close()


LEFT, END, SPENT, COLUMNS = 0, 0, 0, {}
if __name__ == "__main__":
    if sys.argv[1] in ("--page", "--member", "--colors"):
        try:
            if sys.argv[1] == "--colors":
                print(json.dumps({"colors": painted(sys.argv[2])}))
            elif sys.argv[1] == "--page":
                print(json.dumps({"pages": page(sys.argv[2], int(sys.argv[3]), sys.argv[4])}))
            else:
                name, parts = member(sys.argv[2], sys.argv[3], sys.argv[4])
                print(json.dumps({"name": name, "parts": parts}))
        except Exception as e:
            print(json.dumps({"error": (str(e) if type(e) is ValueError else f"could not be opened: {type(e).__name__}: {e}")[:1500]}))
        sys.exit()
    if sys.argv[1] == "--near":
        # file, cache, words: where a document says this in other words.
        print(json.dumps(near(sys.argv[4:16], [(sys.argv[2], text(sys.argv[2], sys.argv[3]))])))
        sys.exit()
    if sys.argv[1] == "--text":
        # The whole text of one file, for the read tool.
        try:
            LEFT = 0
            parts = text(sys.argv[2], sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 0)
            try:
                links = hidden(sys.argv[2])
            except Exception:
                links = []
            try:
                looks = marked(sys.argv[2])
            except Exception:
                looks = []
            print(json.dumps({"parts": parts, "left": LEFT, "links": links, "marked": looks, "columns": COLUMNS}))
        except Exception as e:
            print(json.dumps({"error": f"{type(e).__name__}: {e}"[:300]}))
        sys.exit()
    root, pattern, name, cache, seconds = sys.argv[1:6]
    END = time.monotonic() + float(seconds)
    try:
        want = re.compile(pattern, 0 if re.search(r"[A-Z]", re.sub(r"\\.", "", pattern)) else re.I)
    except re.error:
        want = re.compile(re.escape(pattern), re.I)
    out = {"found": [], "looked": 0, "left": 0, "unread": [], "more": {}, "words": {}}
    # The words of a pattern such as "notice_months|key_fee", for the case that it is found nowhere.
    single = [w for w in dict.fromkeys(re.findall(r"[^\W\d_]{3,}", re.sub(r"\\[a-zA-Z]", " ", pattern).lower())) if w not in ("the", "and", "for")][:12]
    EACH = 60 if os.path.isfile(root) else 5
    # "bike|bbq|key" are three questions. A hit for one says nothing about the others.
    asked = [w for w in re.split(r"\|", re.sub(r"^\(\??:?|\)$", "", pattern)) if re.search(r"[^\W\d_]{3,}", w)][:8] if not re.search(r"\([^)]*\|", pattern[1:]) else [pattern]
    each = {}
    for w in asked:
        try:
            each[w] = re.compile(w, want.flags & re.I)
        except re.error:
            pass
    docs, size = [], 0
    todo = [f for f in files(root, name) if not re.search(sys.argv[6], f, re.I)] if len(sys.argv) > 6 else files(root, name)
    for i, path in enumerate(todo):
        if time.monotonic() > END or len(out["found"]) >= 60:
            out["left"] = len(todo) - i
            break
        try:
            # The normal search already sees the words of a plain mail.
            if path.lower().endswith((".eml", ".mbox", ".msg")) and not more.encoded(path):
                continue
            parts = text(path, cache)
        except Exception:
            out["unread"].append(path)
            continue
        out["looked"] += 1
        size += sum(len(t) for _, t in parts)
        if size < 1_500_000:
            docs.append((path, parts))
        for w in [w for w, one in each.items() if any(one.search(t) for _, t in parts)]:
            del each[w]
        if not any(t.strip() for _, t in parts):
            out["unread"].append(path)
        hits = 0
        for place, body in parts:
            lines = [x.strip() for x in body.splitlines()]
            for at, line in enumerate(lines):
                if want.search(line):
                    hits += 1
                    if hits <= EACH:
                        out["found"].append({"file": path, "place": place, "line": line[:300]})
                elif not out["found"]:
                    low = line.lower()
                    for w in single:
                        if w in low:
                            seen = out["words"].setdefault(w, {"n": 0, "at": []})
                            seen["n"] += 1
                            if len(seen["at"]) < 2:
                                seen["at"].append([path, place, line[:200]])
        if hits > EACH:
            out["more"][path] = hits - EACH
    if not docs and os.path.isfile(root) and root.lower().endswith((".txt", ".md", ".eml")):
        docs = [(root, more.READ[".eml"](root) if root.lower().endswith(".eml") and ".eml" in more.READ else [["text", open(root, encoding="utf-8", errors="replace").read(1_500_000)]])]
        each = {w: one for w, one in each.items() if not any(one.search(t) for _, t in docs[0][1])}
    # Never for code: only words that a person would use, and only while there is time.
    if each and docs and time.monotonic() < END - 4:
        out["near"] = near([w for w in each if not re.search(r"[=;{}<>]|\(\)|\b(?:def|import|function|class|const)\b", w)], docs)
        out["none"] = [w for w in each if w not in out["near"]] if len(asked) > 1 or not out["found"] else []
    print(json.dumps(out))
