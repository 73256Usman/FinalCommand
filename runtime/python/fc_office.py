"""Word, PDF and PowerPoint files with their tables, pictures and design. Used by fc_pro.py."""
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path

INK, ACCENT, SOFT = "1F2A37", "1F4E78", "F3F6FA"
# Pandoc brings a style for websites, a narrow column with wide edges. On paper that leaves a third of the page empty.
CSS = """@page{size:A4;margin:20mm 18mm}
body{font:10.5pt/1.5 'Segoe UI',Calibri,Arial,sans-serif;color:#1f2a37;margin:0;padding:0;max-width:none}
h1,h2,h3,h4{color:#1f4e78;line-height:1.25;break-after:avoid}h1{font-size:20pt;margin:0 0 10pt}h2{font-size:14.5pt;margin:18pt 0 6pt}h3{font-size:12pt;margin:14pt 0 4pt}
p{margin:0 0 7pt}table{display:table;border-collapse:collapse;width:100%;margin:6pt 0 12pt;font-size:9.5pt}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:1px solid #cbd5e1;padding:4pt 6pt;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#1f4e78;color:#fff}tbody tr:nth-child(even){background:#f3f6fa}
img{max-width:100%;max-height:220mm}figure{margin:8pt 0;break-inside:avoid}figcaption{font-size:9pt;color:#64748b}
pre{background:#f3f6fa;padding:8pt;white-space:pre-wrap;overflow-wrap:anywhere;font-size:9pt}code{font-family:Consolas,monospace}blockquote{border-left:3px solid #cbd5e1;margin:0 0 8pt;padding-left:10pt;color:#475569}"""


def counts(path):
    """What a finished file really holds, so that nobody has to believe that a picture is in it."""
    ext, got = Path(path).suffix.lower(), {}
    try:
        if ext == ".docx":
            import docx

            d = docx.Document(str(path))
            got = {"pictures": len(d.inline_shapes), "tables": len(d.tables), "headings": [p.text for p in d.paragraphs if p.style.name.startswith(("Heading", "Title"))][:40]}
        elif ext == ".pptx":
            from pptx import Presentation

            shapes = [x for s in Presentation(str(path)).slides for x in s.shapes]
            got = {"pictures": sum(1 for x in shapes if x.shape_type == 13 or getattr(x, "has_chart", False)), "tables": sum(1 for x in shapes if getattr(x, "has_table", False))}
        elif ext == ".pdf":
            from pypdf import PdfReader

            r = PdfReader(str(path))
            got = {"pages": len(r.pages), "pictures": sum(len(p.images) for p in r.pages[:60])}
        elif ext == ".xlsx":
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
            got = {"charts": sum(1 for n in names if re.search(r"charts/chart\d*\.xml$", n)), "pictures": sum(1 for n in names if n.startswith("xl/media/"))}
    except Exception:
        pass
    return got


def _keep(out):
    """Pandoc writes in a process of its own, where nobody keeps the old file for undo. Opened for writing here, it is kept."""
    if out.is_file():
        open(out, "r+b").close()


# A picture on a website would tell its owner that somebody reads the file. An address that Windows refuses at once saves the wait.
OFFLINE = {**os.environ, "HTTP_PROXY": "http://0.0.0.0:9", "HTTPS_PROXY": "http://0.0.0.0:9", "NO_PROXY": ""}


# These kinds carry their pictures inside the file. Every other kind names them by address.
_INSIDE = (".docx", ".odt", ".rtf", ".epub", ".ipynb")
# A text file names its pictures and holds none, so nothing has to be handed over for it.
_NAMES = (".md", ".markdown", ".txt", ".rst", ".org", ".adoc", ".tex", ".ipynb")
_PICTURE = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".jfif": "image/jpeg", ".gif": "image/gif", ".bmp": "image/bmp", ".webp": "image/webp", ".svg": "image/svg+xml", ".tif": "image/tiff", ".tiff": "image/tiff"}


def _picture(address, folders):
    """A picture that lies in one of these folders, as part of the text. Nothing for every other address:
    another computer, another place on this PC, a file that is no picture."""
    import base64
    from urllib.parse import unquote

    name = re.sub(r"(?i)^file:///(?=[a-z]:)", "", unquote(address))
    if re.match(r"(?i)[a-z][a-z0-9+.-]+:|[\\/]{2}", name):
        return None
    for folder in folders:
        try:
            p = (folder / name).resolve()
            if p.suffix.lower() in _PICTURE and any(f == p.parent or f in p.parents for f in folders) and p.is_file() and p.stat().st_size <= 30 << 20:
                return f"data:{_PICTURE[p.suffix.lower()]};base64," + base64.b64encode(p.read_bytes()).decode()
        except (OSError, ValueError):
            pass
    return None


def _inline(node, folders, lost, titled=False):
    if isinstance(node, list):
        for x in node:
            _inline(x, folders, lost, titled)
    elif isinstance(node, dict):
        kind, c = node.get("t"), node.get("c")
        if kind == "Image" and not c[2][0].startswith("data:"):
            got = _picture(c[2][0], folders)
            if got:
                c[2][0] = got
            else:
                # Its words stand in its place, or already below it. A picture that cannot be had ends the making of a presentation.
                lost.append(c[2][0])
                node["t"], node["c"] = "Span", [["", [], []], [] if titled else c[1]]
        elif kind in ("RawInline", "RawBlock") and c[0] == "html":
            def tag(m):
                got = m.group(3) if m.group(3).startswith("data:") else _picture(m.group(3), folders)
                if not got:
                    lost.append(m.group(3))
                return m.group(1) + m.group(2) + (got or m.group(3)) + m.group(2)

            c[1] = re.sub(r"""(?is)(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2""", tag, c[1])
        else:
            for v in node.values():
                _inline(v, folders, lost, titled or kind == "Figure")


def _shown(blocks, folders):
    """A line of its own that is only a link to a picture of the project: "[Both diameters](chart.png)". The "!" was forgotten, and on paper
    nobody can follow it, so the picture itself stands there."""
    if isinstance(blocks, dict):
        c = blocks.get("c")
        if blocks.get("t") in ("Para", "Plain") and isinstance(c, list):
            only = [x for x in c if x.get("t") not in ("Space", "SoftBreak")]
            while len(only) == 1 and only[0]["t"] in ("Strong", "Emph"):
                only = only[0]["c"]
            if len(only) == 1 and only[0]["t"] == "Link" and _picture(only[0]["c"][2][0], folders):
                image = {"t": "Image", "c": only[0]["c"]}
                words = {"t": "Plain", "c": only[0]["c"][1]}
                if blocks["t"] == "Para" and words["c"]:
                    blocks["t"], blocks["c"] = "Figure", [["", [], []], [None, [words]], [{"t": "Plain", "c": [image]}]]
                else:
                    blocks["c"] = [image]
                return
        for v in blocks.values():
            _shown(v, folders)
    elif isinstance(blocks, list):
        for x in blocks:
            _shown(x, folders)


def _pandoc(exe, source, args, files, out):
    """pandoc opens the given files and nothing else. A document can name any address and any other file of this PC,
    and a conversion is no reason to fetch either. Pictures beside a source, beside the result or in the project are
    handed over with the text. Returns the run, the pictures that are missing, and the files it was asked to pull in."""
    def run(given, text=None):
        return subprocess.run([str(exe), "--sandbox", *given], input=text, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90)

    names, left = [str(f) for f in files], lambda p: re.findall(r"Could not load include file\s+(\S+)", p.stderr or "")
    if files[0].suffix.lower() in _INSIDE or out.suffix.lower() in _NAMES:
        p = run([*names, *source, *args])
        return p, re.findall(r"Could not fetch resource\s+'?([^\s':]+)", p.stderr or ""), left(p)
    p = run([*names, *source, "-t", "json"])
    if p.returncode:
        return p, [], []
    doc, lost = json.loads(p.stdout), []
    folders = list(dict.fromkeys([*(f.resolve().parent for f in files), out.resolve().parent, Path.cwd().resolve()]))
    if out.suffix.lower() in (".docx", ".pdf", ".odt", ".rtf"):
        _shown(doc["blocks"], folders)
    _inline(doc, folders, lost)
    return run(["-f", "json", *args], json.dumps(doc)), list(dict.fromkeys(lost)), left(p)


def _told(got, lost, left=()):
    """What is not in the result is said, with the way to get it there."""
    notes = [got.get("note")]
    if lost:
        got["missingPictures"] = lost
        web = [x for x in lost if re.match(r"(?i)(?:https?:)?//", x)]
        notes.append("These pictures are not in the file.")
        if web:
            notes.append("Pictures from websites are never fetched. Save them in the project first if they are needed.")
        if len(web) < len(lost):
            notes.append("A picture has to lie in the folder of the source file or in the project. Correct the path of the others in the source, relative to the source file, and convert again.")
    if left:
        got["notIncluded"] = left
        notes.append("The source asks for the text of these other files. They were not read, so their text is not in the result. Put it into the source itself and convert again.")
    if lost or left:
        got["note"] = " ".join(n for n in notes if n)
    return got


def _near(html):
    """Without the pictures of websites, which would stand there as broken ones or be fetched after all."""
    return re.sub(r"(?i)<img\b[^>]*?\ssrc\s*=\s*[\"']?\s*(?:https?:)?//[^>]*>", "", html)


def _browser():
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        for name in ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"):
            if base and (Path(base) / name).is_file():
                return str(Path(base) / name)


def _print(page, out, folder):
    exe = _browser()
    if not exe:
        return False
    made = Path(folder) / "out.pdf"
    try:
        subprocess.run([exe, "--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--disable-sync", "--no-pdf-header-footer", "--host-resolver-rules=MAP * ~NOTFOUND", f"--user-data-dir={Path(folder) / 'profile'}", f"--print-to-pdf={made}", page.as_uri()], capture_output=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return False
    # On Windows this program only starts the real one and is gone at once.
    data, end = b"", time.monotonic() + 40
    while time.monotonic() < end:
        try:
            data = made.read_bytes()
        except OSError:
            data = b""
        if data.rstrip().endswith(b"%%EOF"):
            break
        time.sleep(0.1)
    else:
        return False
    out.write_bytes(data)
    for _ in range(30):
        shutil.rmtree(Path(folder) / "profile", ignore_errors=True)
        if not (Path(folder) / "profile").exists():
            break
        time.sleep(0.1)
    return True


def _shrink(page, out, folder):
    """The same text printed smaller until it stands on one page. Below about 8 points nobody can read it."""
    from pypdf import PdfReader

    html, texts = page.read_text(encoding="utf-8", errors="replace"), []
    for size in (90, 82, 75):
        place = Path(folder) / f"small{size}"
        place.mkdir()
        small, paper = place / "page.html", place / "paper.pdf"
        small.write_text(html.replace("</head>", f"<style>@page{{margin:12mm 14mm}}body{{zoom:{size}%;line-height:1.35}}h2{{margin-top:11pt}}h3{{margin-top:9pt}}th,td{{padding:2.5pt 6pt}}ul,ol{{margin:4pt 0 6pt}}</style></head>", 1), encoding="utf-8")
        if not _print(small, paper, place):
            return ""
        texts = [len(p.extract_text() or "") for p in PdfReader(str(paper)).pages]
        if len(texts) == 1:
            shutil.copyfile(paper, out)
            return f"Printed at {size}% of the usual size, so that all of it stands on one page as the request wants."
    # A long document is not meant, whatever the request says about one page.
    return f"The request wants one page, but this text needs {len(texts)} pages even in small print. Shorten it to about {max(10, 95 * texts[0] // max(1, sum(texts)))}% of its length and call convert_doc again. No fact and no row of a table may get lost for that: if they need the room, keep them and say in the answer that it takes {len(texts)} pages." if len(texts) < 4 else ""


def _width(src):
    import base64
    import io

    from PIL import Image

    try:
        return min(520, Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])) if src.startswith("data:") else src).width)
    except Exception:
        return 520


def _plain_pdf(html, out):
    """Without a browser: the same page with simpler design."""
    from fpdf import FPDF
    from fpdf.enums import ResourceAccessPolicy

    pdf = FPDF()
    pdf.resource_access_policy = ResourceAccessPolicy.LOCAL_FILES
    pdf.set_auto_page_break(auto=True, margin=15)
    fonts = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    family = "Helvetica"
    if (fonts / "arial.ttf").is_file():
        family = "Arial_"
        for style, name in (("", "arial.ttf"), ("B", "arialbd.ttf"), ("I", "ariali.ttf"), ("BI", "arialbi.ttf")):
            pdf.add_font(family, style, str(fonts / name))
    pdf.add_page()
    pdf.set_font(family, size=11)
    body = re.search(r"(?is)<body[^>]*>(.*)</body>", html)
    body = re.sub(r"(?is)<(style|script)\b.*?</\1>|</?(?:figure|figcaption|colgroup|col|div|span|section|header)\b[^>]*>", "", body[1] if body else html)
    body = _near(body)
    # A picture without a width would run over the edge of the page.
    body = re.sub(r"(?i)<img\b[^>]*?\bsrc=(\"[^\"]*\"|'[^']*')[^>]*>", lambda m: f"<img src={m[1]} width='{_width(m[1][1:-1])}'>", body)
    if family == "Helvetica":
        body = body.encode("latin-1", "replace").decode("latin-1")
    pdf.write_html(body, font_family=family)
    pdf.output(str(out))


BREAK = "FCPAGEBREAK"
_BREAKS = re.compile(r"(?im)^[ \t]*(?:\\\\?(?:newpage|pagebreak|clearpage)\b(?:\{\})?|<!--\s*(?:new[ -]?page|page[ -]?break)\s*-->|<div[^>\n]*(?:page-)?break-(?:after|before)\s*:\s*(?:always|page)[^>\n]*>\s*(?:</div>)?|\f|\[?page ?break\]?)[ \t\r]*$")


def _level(said):
    m = re.search(r"[1-6]", str(said or ""))
    return int(m[0]) if m else 0


def _pages(path, level):
    """Page breaks in a Word file: where the text asks for one, and before every heading of this level."""
    import docx
    from docx.enum.text import WD_BREAK

    d, first = docx.Document(str(path)), True
    for p in d.paragraphs:
        if p.text.strip() == BREAK:
            for r in p.runs:
                r.text = ""
            (p.runs[0] if p.runs else p.add_run()).add_break(WD_BREAK.PAGE)
        elif level and p.style is not None and p.style.name == f"Heading {level}":
            if not first:
                p.paragraph_format.page_break_before = True
            first = False
    d.save(str(path))


PICTURES = (".png", ".jpg", ".jpeg", ".webp")
WRITES = (".pdf", ".docx", ".odt", ".rtf", ".html", ".htm", ".epub", ".md", ".markdown", ".txt", ".tex", ".pptx", ".rst", ".adoc", ".ipynb", ".org", ".csv", *PICTURES)


PLAIN, TEXT = (".txt", ".text", ""), ["-f", "markdown+lists_without_preceding_blankline+pipe_tables-tex_math_dollars-yaml_metadata_block-smart"]
_ITEM = re.compile(r"[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]")


def _said(f):
    """The words of a plain text file, also of one that an older Windows program wrote."""
    raw = f.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", "replace")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _wrapped(rows):
    """A paragraph that an editor has broken at its edge: no first word would have had room in the line before, and a sentence goes on."""
    edge = max(map(len, rows))
    return 60 <= edge <= 120 and any(x.lstrip()[:1].islower() for x in rows[1:]) and all(len(a.rstrip()) + 1 + len((b.split() or [""])[0]) > edge for a, b in zip(rows, rows[1:]))


def _columns(text):
    """Text whose look hangs on letters of one width: columns made with spaces, a drawing, a piece of code."""
    rows = [x for x in text.split("\n") if x.strip()]
    wide = sum(bool(re.search(r"\S(?: {3,}|\t+)\S", x)) for x in rows)
    return wide >= 2 or bool(re.search(r"[\u2500-\u259f]|\+--|^[ \t]*\|.*\|[ \t]*$", text, re.M)) or sum(bool(re.search(r"[{};]\s*$|^\s*(?:def|import|function|const|#include)\b", x)) for x in rows) >= 3


_CALL = re.compile(r"(?i)(?:dear|hi|hello|hey|to|from|cc|re|subject|date|note|ps|p\.s\.|e\.g\.|i\.e\.|warning|important|please)\b|.*\b(?:said|says|asked|asks|wrote|writes|replied|answered|told|following|follows|below|here|these|this|that|you|we|i|is|are|was|were|do|does|can|should|must|will)\b")


def _sections(rows):
    """The lines that name a part of a plain text: "Highlights:" or "EXPERIENCE" alone on a line, after an empty line, with
    something below. One such line may be anything. Two or more are how people build a resume or a report without Markdown."""
    found = {}
    for i, x in enumerate(rows):
        name = x.strip()
        below = next((r for r in rows[i + 1:i + 3] if r.strip()), "")
        if x[:1].isspace() or not below or (i and rows[i - 1].strip()) or not 3 <= len(name) <= 48 or len(name.split()) > 6 or _ITEM.match(x) or _CALL.match(name):
            continue
        loud = name.isupper() and sum(c.isalpha() for c in name) >= 4 and not re.search(r"\d{3}|[.!?,;]$", name)
        if loud or re.fullmatch(r"[^\W\d_][^:.!?;\"“”]*:", name):
            found[i] = name.rstrip(":").rstrip()
    if len(found) < 2:
        return {}
    first = next(i for i, x in enumerate(rows) if x.strip())
    top = rows[first].strip()
    # A name or a title above the first part.
    if first not in found and 3 <= len(top) <= 60 and len(top.split()) <= 7 and not re.search(r"[:.!?,;@]|\d{3}", top) and not _CALL.match(top) and not _ITEM.match(rows[first]):
        found[first] = top
        return {i: ("# " if i == first else "## ") + v for i, v in found.items()}
    return {i: "## " + v for i, v in found.items()}


def _lines(files, tmp):
    """Plain text as pandoc has to read it: every line stays a line, and "•" begins a point of a list. Read as Markdown, a page of
    notes became one single paragraph."""
    made = []
    for n, f in enumerate(files):
        out = []
        text, last = re.sub(r"(?m)^([ \t]*)[•●▪◦‣∙][ \t]*", r"\1- ", _said(f).strip("\n")), {}
        # One paragraph or point that was broken at the edge shows where the edge of the whole text is.
        edge = max((max(map(len, p.split("\n"))) for p in re.split(r"\n(?=[ \t]*\n|[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t])", text) if _wrapped(p.strip("\n").split("\n"))), default=0)
        parts = text.split("\n")
        for i, name in _sections(parts).items():
            parts[i] = f"\n{name}\n"
        text = "\n".join(parts)
        for block in re.split(r"\n(?:[ \t]*\n)+", text):
            rows = block.split("\n")
            for i, x in enumerate(rows):
                # Word counts on from the first number of a list. "3. March" and "12. March" are dates and keep theirs.
                if m := re.match(r"([ \t]*)(\d{1,3})(?=[.)][ \t])", x):
                    if int(m[2]) in (1, last.get(m[1], 0) + 1):
                        last[m[1]] = int(m[2])
                    else:
                        rows[i] = m[0] + "\\" + x[m.end():]
            for x, next_ in zip(rows, [*rows[1:], ""]):
                # Two spaces at the end keep the line. After the last point of a list a new paragraph begins.
                point, more, whole = _ITEM.match(x), _ITEM.match(next_), len(x.rstrip()) <= edge < len(x.rstrip()) + 1 + len((next_.split() or [""])[0])
                out.append(x + ("\n" if whole or more or not next_ else "\n\n" if point and not next_[:1].isspace() else "  \n"))
            out.append("\n")
        made.append(Path(tmp) / f"{n}.md")
        made[-1].write_text("".join(out), encoding="utf-8")
    return made


def _paper(src, tmp):
    """An Excel or PowerPoint file as a page, the way the browser beside the chat shows it."""
    import sys

    helper = Path(__file__).resolve().parents[2] / "app" / "document_page.py"
    p = subprocess.run([sys.executable, "-I", str(helper), str(src)], capture_output=True, timeout=90)
    if p.returncode or not p.stdout:
        return None
    page = Path(tmp) / (src.stem + ".html")
    page.write_bytes(p.stdout)
    return page


def _pictures(pdf, out):
    """The pages of a PDF as pictures. One page keeps the name, more get a number."""
    import pypdfium2
    from PIL import Image, ImageChops

    doc, made = pypdfium2.PdfDocument(str(pdf)), []
    try:
        for i in range(min(len(doc), 60)):
            im = doc[i].render(scale=2).to_pil().convert("RGB")
            if len(doc) == 1:
                # A small table on a large empty sheet: only the table is wanted.
                box = ImageChops.difference(im, Image.new("RGB", im.size, im.getpixel((0, 0)))).getbbox()
                if box:
                    im = im.crop((max(0, box[0] - 40), max(0, box[1] - 40), min(im.width, box[2] + 40), min(im.height, box[3] + 40)))
            name = out if len(doc) == 1 else out.with_name(f"{out.stem}-{i + 1}{out.suffix}")
            im.save(str(name))
            made.append(str(name))
    finally:
        doc.close()
    return made


def _holds(src):
    """What a short text says. Whoever is to write it better has often not opened it, and then makes up another one."""
    text = "\n".join(_said(src).split("\n")).strip()
    return f"Use only what it says and add nothing: {text}" if len(text) <= 4000 else f"Read {src.name} first and use only what it says."


def convert(src, out, exe, level=0, one=False):
    kind, to = src.suffix.lower(), out.suffix.lower()
    if to not in WRITES:
        return {"error": f"convert_doc cannot write a {to or 'file without an ending'}. It writes .pdf, .docx, .odt, .rtf, .html, .epub, .md, .txt, .png and .jpg. Nothing was written."}
    if to in PICTURES or (kind in (".xlsx", ".xlsm", ".csv", ".tsv", ".pptx") and to in (".pdf", ".html", ".htm")):
        if kind in (*PICTURES, ".gif", ".bmp"):
            from PIL import Image

            out.parent.mkdir(parents=True, exist_ok=True)
            Image.open(src).convert("RGB" if to in (".jpg", ".jpeg") else "RGBA").save(str(out))
            return {"converted": str(out), "engine": "picture", "bytes": out.stat().st_size}
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="fc-page-", ignore_cleanup_errors=True) as tmp:
            page = _paper(src, tmp) if kind in (".xlsx", ".xlsm", ".csv", ".tsv", ".pptx") else src
            if not page:
                return {"error": f"{src.name} could not be read. Nothing was written."}
            if to in (".html", ".htm"):
                shutil.copyfile(page, out)
                return {"converted": str(out), "engine": "page", "bytes": out.stat().st_size}
            paper = out if to == ".pdf" else Path(tmp) / "paper.pdf"
            if page == src and kind == ".pdf":
                paper = src
            elif page != src:
                if not _print(page, paper, tmp):
                    _plain_pdf(page.read_text(encoding="utf-8", errors="replace"), paper)
            else:
                got = convert(src, paper, exe, level)
                if "error" in got:
                    return got
            if to == ".pdf":
                return {"converted": str(out), "engine": "browser", "bytes": out.stat().st_size, **counts(out)}
            made = _pictures(paper, out)
        return {"converted": made[0] if len(made) == 1 else made, "engine": "picture", "bytes": sum(Path(m).stat().st_size for m in made)}
    if not Path(exe).is_file():
        return {"error": f"pandoc.exe not found at {exe}"}
    raw = src.read_bytes()[:8000]
    known = (".docx", ".odt", ".rtf", ".html", ".htm", ".epub")
    if kind not in known and (b"\0" in raw or raw[:4] in (b"PK\x03\x04", b"%PDF")):
        return {"error": f"Cannot convert a {kind or 'binary'} file. Supported: .docx, .odt, .rtf, .html, .epub, .md and plain text. Nothing was written."}
    out.parent.mkdir(parents=True, exist_ok=True)
    source = ["-f", "gfm+tex_math_dollars+implicit_figures"] if kind in (".md", ".markdown") and not re.match(rb"\xef?\xbb?\xbf?---\r?\n", raw) else []
    if kind in (".md", ".markdown") and not source:
        source = ["-f", "markdown+lists_without_preceding_blankline+pipe_tables"]
    engine, breaks = "pandoc", 0
    given = src
    if kind in PLAIN and to not in _NAMES:
        with tempfile.TemporaryDirectory(prefix="fc-text-", ignore_cleanup_errors=True) as tmp:
            got = _convert(src, _lines([src], tmp)[0], out, exe, level, kind, to, TEXT, engine, one)
        rows = _said(src).split("\n")
        names = [re.sub(r"^#+ ", "", x) for _, x in sorted(_sections(rows).items())]
        if names and "error" not in got and not (to == ".pdf" and _columns("\n".join(rows))):
            got["note"] = " ".join(x for x in (got.get("note"), f"{src.name} is plain text. These lines became headings: {', '.join(names[:12])}.") if x)
        elif "error" not in got and not re.search(rb"(?m)^#{1,6} \S|^[=-]{3,}\s*$", src.read_bytes()):
            got["note"] = " ".join(x for x in (got.get("note"), f"{src.name} is plain text without headings, so the new file shows its lines as they are and has no design. If the request wants more than that, such as a resume or a report that looks professional, write the content to a .md file with # headings, lists and tables and convert that one to the same outputPath. " + _holds(src)) if x)
        return got
    if kind in (".md", ".markdown"):
        text = src.read_bytes().decode("utf-8-sig", "replace")
        marked, breaks = _BREAKS.subn(f"\n{BREAK}\n", text)
        if breaks and to in (".pdf", ".docx"):
            # Beside the original, so that its pictures are still found.
            given = src.with_name(f"~{src.stem}-{os.getpid()}.md")
            given.write_text(marked, encoding="utf-8")
    try:
        got = _convert(src, given, out, exe, level, kind, to, source, engine, one and not breaks)
    finally:
        if given != src:
            given.unlink(missing_ok=True)
    if one and to == ".docx" and "error" not in got and not level and not breaks:
        note = _tighten(out)
        got = {**got, "bytes": out.stat().st_size, **({"note": " ".join(x for x in (got.get("note"), note) if x)} if note else {})}
    if "error" in got or to != ".pdf" or level or breaks or one or kind not in (".md", ".markdown"):
        return got
    # Seven name badges on two pages: nobody asked for a new page, so there is none.
    bare = re.sub(r"(?ms)^```.*?^```", "", src.read_bytes().decode("utf-8-sig", "replace"))
    for n in (1, 2, 3):
        count = len(re.findall(rf"(?m)^#{{{n}}} \S", bare))
        if count >= 4 and got.get("pages", count) < count:
            got["note"] = " ".join(x for x in (got.get("note"), f"{count} headings of level {n} share {got['pages']} pages. If each of them is to have its own page, call convert_doc again with newPageAt: {n}.") if x)
            break
    return got


def _convert(src, given, out, exe, level, kind, to, source, engine, one=False):
    note = ""
    if to == ".pdf":
        with tempfile.TemporaryDirectory(prefix="fc-pdf-", ignore_cleanup_errors=True) as tmp:
            page, style = Path(tmp) / "page.html", Path(tmp) / "style.html"
            css = CSS + (f"h{level}{{break-before:page}}body>h{level}:first-child,header+h{level}{{break-before:auto}}" if level else "")
            style.write_text(f"<style>{css}</style>", encoding="utf-8")
            if kind in (".log", ".csv", ".tsv", ".json", ".py", ".js", ".sql", ".ini", ".yaml", ".yml", ".xml") or (kind == ".txt" and _columns(_said(src))):
                import html

                # With the line ends of Windows every line was followed by an empty one.
                text = _said(src)
                page.write_text(f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{CSS}</style></head><body><pre style='background:none;padding:0'>{html.escape(text)}</pre></body></html>", encoding="utf-8")
                lost, left = [], []
            else:
                # Pages of the person keep their own design.
                own = kind in (".html", ".htm") and re.search(rb"(?i)<style|stylesheet", src.read_bytes())
                if own:
                    page, lost, left = src.resolve(), [], []
                else:
                    p, lost, left = _pandoc(exe, source, ["-t", "html5", "-s", "--embed-resources", "--metadata", "pagetitle=" + src.stem, "-H", str(style), "-o", str(page)], [given], out)
                    if p.returncode:
                        return {"error": (p.stderr or f"pandoc failed ({p.returncode})")[:800]}
                    if given != src and kind not in PLAIN or lost:
                        page.write_text(re.sub(rf"<p>\s*{BREAK}\s*</p>", "<div style='break-after:page'></div>", _near(page.read_text(encoding="utf-8"))), encoding="utf-8")
            engine = "browser"
            if not _print(page, out, tmp):
                engine = "fpdf2"
                _plain_pdf(page.read_text(encoding="utf-8", errors="replace"), out)
            elif one and not level and page.parent == Path(tmp) and counts(out).get("pages", 1) > 1:
                note = _shrink(page, out, tmp)
    else:
        extra = ["-s"] if to in (".html", ".htm", ".tex", ".rtf") else []
        if to in (".html", ".htm"):
            extra += ["--embed-resources", "--metadata", "pagetitle=" + src.stem]
        _keep(out)
        p, lost, left = _pandoc(exe, source, [*extra, "-o", str(out)], [given], out)
        if p.returncode:
            return {"error": (p.stderr or p.stdout or f"pandoc failed ({p.returncode})")[:800]}
        if to == ".docx":
            _dress(out)
            if level or given != src:
                _pages(out, level)
    return _told({"converted": str(out), "engine": engine, "bytes": out.stat().st_size, **counts(out), **({"note": note} if note else {})}, lost, left)


def merge(files, out, exe):
    """Several files become one. Each one starts on a new page in a PDF."""
    to = out.suffix.lower()
    if to != ".pdf":
        kinds = {f.suffix.lower() for f in files}
        if len(kinds) > 1 or not kinds <= {".md", ".markdown", ".docx", ".html", ".htm", ".odt", ".rtf", ".txt"}:
            return {"error": "Several files become one .docx, .md or .html only when all of them are of the same kind of text file. A .pdf can be made from any mix. Nothing was written."}
        out.parent.mkdir(parents=True, exist_ok=True)
        _keep(out)
        with tempfile.TemporaryDirectory(prefix="fc-text-", ignore_cleanup_errors=True) as tmp:
            plain = kinds <= {".txt"} and to not in _NAMES
            p, lost, left = _pandoc(exe, [*(TEXT if plain else []), "--file-scope"], ["-s", "-o", str(out)], _lines(files, tmp) if plain else files, out)
        if p.returncode:
            return {"error": (p.stderr or "pandoc failed")[:800]}
        if to == ".docx":
            _dress(out)
        return _told({"converted": str(out), "files": [f.name for f in files], "bytes": out.stat().st_size, **counts(out)}, lost, left)
    from concurrent.futures import ThreadPoolExecutor

    from pypdf import PdfWriter

    with tempfile.TemporaryDirectory(prefix="fc-pdf-", ignore_cleanup_errors=True) as tmp:
        def one(item):
            n, f = item
            if f.suffix.lower() == ".pdf":
                return {"converted": str(f)}
            return convert(f, Path(tmp) / f"{n}.pdf", exe)

        with ThreadPoolExecutor(3) as pool:
            made = list(pool.map(one, enumerate(files)))
        bad = [f"{f.name}: {m['error']}" for f, m in zip(files, made) if m.get("error")]
        if bad:
            return {"error": "Nothing was written. " + " ".join(bad)[:800]}
        writer, starts = PdfWriter(), {}
        for f, m in zip(files, made):
            starts[f.name] = len(writer.pages) + 1
            writer.append(m["converted"], outline_item=f.stem)
        out.parent.mkdir(parents=True, exist_ok=True)
        writer.write(str(out))
        writer.close()
    lost = [x for m in made for x in m.get("missingPictures", [])]
    left = [x for m in made for x in m.get("notIncluded", [])]
    return _told({"converted": str(out), "firstPageOf": starts, "bytes": out.stat().st_size, **counts(out)}, lost, left)


def _dress(path):
    """Tables with lines and a header, as a person would make them. Pandoc leaves them bare."""
    import docx
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import RGBColor

    d, long = docx.Document(str(path)), False
    # Pandoc writes the picture itself once more, as letters, where its name belongs.
    for x in d.element.iter(qn("pic:cNvPr"), qn("wp:docPr")):
        if (x.get("descr") or "").startswith("data:"):
            long = True
            x.set("descr", "")
    if not d.tables:
        if long:
            d.save(str(path))
        return
    for t in d.tables:
        pr = t._tbl.tblPr
        for old in pr.findall(qn("w:tblBorders")):
            pr.remove(old)
        box = OxmlElement("w:tblBorders")
        for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
            line = OxmlElement(f"w:{side}")
            for k, v in (("val", "single"), ("sz", "4"), ("space", "0"), ("color", "BFC9D6")):
                line.set(qn(f"w:{k}"), v)
            box.append(line)
        # The order of these entries is fixed in the file format.
        after = next((e for e in pr if e.tag in {qn(f"w:{x}") for x in ("shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription")}), None)
        after.addprevious(box) if after is not None else pr.append(box)
        for cell in t.rows[0].cells if t.rows else []:
            cp = cell._tc.get_or_add_tcPr()
            for old in cp.findall(qn("w:shd")):
                cp.remove(old)
            shade = OxmlElement("w:shd")
            for k, v in (("val", "clear"), ("color", "auto"), ("fill", ACCENT)):
                shade.set(qn(f"w:{k}"), v)
            later = next((e for e in cp if e.tag in {qn(f"w:{x}") for x in ("noWrap", "tcMar", "textDirection", "tcFitText", "vAlign", "hideMark")}), None)
            later.addprevious(shade) if later is not None else cp.append(shade)
            for p in cell.paragraphs:
                for r in p.runs:
                    r.font.bold, r.font.color.rgb = True, RGBColor(255, 255, 255)
    d.save(str(path))


def _leaves(path):
    """How many pages a Word file has, by the office engine of the app. 0 when nobody can say."""
    import json

    home = Path(__file__).resolve().parents[1] / "harness"
    # With the fonts of the PC, as document_page.py shows such a file.
    fonts = [x for d in (os.path.expandvars(r"%SystemRoot%\Fonts"), os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Fonts")) if os.path.isdir(d) for x in ("--font-directory", d)]
    with tempfile.TemporaryDirectory(prefix="fc-leaf-", ignore_cleanup_errors=True) as tmp:
        try:
            p = subprocess.run([str(home / ("node.exe" if os.name == "nt" else "node")), str(home / "node_modules/@deepseek-ai/libreoffice-kit/lib/cli.js"), "render", "--input", str(path), "--output-dir", str(Path(tmp) / "out"), *fonts, "--dpi", "36", "--max-pages", "60", "--pages", "1"], capture_output=True, timeout=40, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            return int(json.loads(p.stdout)["pageCount"]) if not p.returncode else 0
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
            return 0


def _tighten(path):
    """A Word file that is a little too long for the one page that is wanted: narrower edges, smaller letters and less air."""
    import docx
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt

    pages, was = _leaves(path), Path(path).read_bytes()
    # A long document is not meant, whatever the request says about one page.
    if not 1 < pages < 4:
        return ""
    for size, edge, air in ((11, 2, 0.6), (10.5, 1.8, 0.5), (10, 1.6, 0.4), (9.5, 1.4, 0.35)):
        Path(path).write_bytes(was)
        d = docx.Document(str(path))
        for s in d.sections:
            s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Cm(edge)
        first = d.styles.element.find(qn("w:docDefaults"))
        plain = next((x for x in (first.iter(qn("w:sz")) if first is not None else [])), None)
        small = size * 2 / int(plain.get(qn("w:val")) if plain is not None else 20)
        for x in first.iter(qn("w:sz"), qn("w:szCs")) if first is not None else []:
            x.set(qn("w:val"), str(round(int(x.get(qn("w:val"))) * small)))
        for st in d.styles:
            if getattr(st, "font", None) is not None and st.font.size:
                st.font.size = Pt(max(8, round(st.font.size.pt * small * 2) / 2))
            form = getattr(st, "paragraph_format", None)
            for k in ("space_before", "space_after") if form is not None else ():
                if getattr(form, k):
                    setattr(form, k, Pt(round(getattr(form, k).pt * air)))
        d.save(str(path))
        if _leaves(path) == 1:
            return f"Set in {size} pt with narrower edges, so that all of it stands on one page as the request wants."
    Path(path).write_bytes(was)
    return f"The request wants one page, but this text needs {pages} pages, and more than one even in small letters. Shorten it and call convert_doc again."


def _list(v):
    if isinstance(v, str):
        return [re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", x) for x in v.splitlines() if x.strip()]
    return [x for x in v or [] if x not in (None, "")] if isinstance(v, (list, tuple)) else [v] if v else []


def _hollow(table):
    """The headings of a table that has no data below them (issue 423). One row alone can also be a band of figures, such as "42% | 7 regions", or longer texts."""
    heads = [str(c).strip() for c in table[0]] if table else []
    if len([h for h in heads if h]) < 2 or any(str(c).strip() for row in table[1:] for c in row):
        return []
    figure = lambda h: re.fullmatch(r"[~<>\u2248+\u00b1\u2212-]?\s*[$\u20ac\u00a3\u00a5]?\s*\d[\d.,]*\s*(?:%|[^\W\d_]{1,12})?\+?", h) and not re.fullmatch(r"(?:19|20)\d\d", h)
    return [] if len(table) == 1 and any(len(h) > 40 or figure(h) for h in heads) else [h for h in heads if h]


def _table(v):
    """The rows of a table on a slide, the headings first, in whatever form a call gives it: rows of cells, {"headers", "rows"}, the same inside of a list,
    one record for each row, or lines with | between the cells."""
    said = lambda c: "" if c is None else str(c.get("text", c.get("value", ", ".join(str(x) for x in c.values())))) if isinstance(c, dict) else ", ".join(map(said, c)) if isinstance(c, (list, tuple)) else str(c)
    low = lambda d: {str(k).lower(): x for k, x in d.items()}
    body = lambda d: next((low(d)[k] for k in ("rows", "data", "body", "values", "cells") if isinstance(low(d).get(k), (list, tuple))), None)
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            v = v.splitlines()
    if isinstance(v, dict):
        if body(v) is None and not isinstance(low(v).get("headers"), (list, tuple)):
            return [[str(k), said(x)] for k, x in v.items() if x not in (None, "")]
        head, rows = next((low(v)[k] for k in ("headers", "header", "columns", "head") if low(v).get(k)), None), list(body(v) or [])
        records = rows and all(isinstance(r, dict) and body(r) is None for r in rows)
        return ([list(map(said, head))] if head and not (records and isinstance(head[0], dict)) else []) + (_table(rows)[1 if head else 0 :] if records else _table(rows))
    v = [r for r in v if r not in (None, "", [], {})] if isinstance(v, (list, tuple)) else []
    if v and all(isinstance(r, dict) for r in v):
        if all(body(r) is not None for r in v):
            return [row for r in v for row in _table(r)]
        # One record for each row: the names of its values are the headings.
        names = list(dict.fromkeys(k for r in v for k in r))
        return [[str(k) for k in names]] + [[said(r.get(k)) for k in names] for r in v]
    out = []
    for r in v:
        if isinstance(r, str):
            cells = [c.strip() for c in r.strip().strip("|").split("|")]
            if len(cells) > 1 and not all(re.fullmatch(r":?-+:?", c) for c in cells):
                out.append(cells)
        elif isinstance(r, dict):
            row = next((low(r)[k] for k in ("cells", "values") if isinstance(low(r).get(k), (list, tuple))), None)
            out += [[said(c) for c in row]] if row is not None else _table(r) if body(r) is not None else [[said(c) for c in r.values()]]
        elif isinstance(r, (list, tuple)):
            # A whole table that lies one list deeper.
            out += _table(r) if r and all(isinstance(c, (list, tuple)) for c in r) else [[said(c) for c in r]]
    return [r for r in out if any(r)]


# The looks of a deck: a color for its bar, titles and tables on white, and "dark" on a dark page with light text. The first
# six are calm. Whoever only wants other colors gets the next one of those.
# app/deck-wish.cjs reads from the request which one is wanted, or that it should be another one than before.
LOOKS = {"navy": ACCENT, "teal": "0F5E5A", "burgundy": "7A1F3D", "dark gray": "374151", "dark green": "2F5D3A", "purple": "553C8B", "brown": "6B4423", "red": "B91C1C", "orange": "C2410C", "pink": "BE185D", "dark": "2F6FDE"}


def _look(deck, n=1):
    """The look of a deck, when it was built here: a name of LOOKS or a color of its own such as "#0B3D2E". With 2 its second color."""
    try:
        with zipfile.ZipFile(deck) as z:
            color = re.search(rb'<a:accent%d>\s*<a:srgbClr val="(\w{6})' % n, z.read("ppt/theme/theme1.xml"))[1].decode()
            # A deck that nothing gave a color has the ones of python-pptx.
            if color in ("4F81BD", "C0504D"):
                return ""
            own = b">FinalCommand</cp:lastModifiedBy>" in z.read("docProps/core.xml")
        return (color if own else "") if n > 1 else next((k for k, v in LOOKS.items() if v == color), "#" + color if own else "")
    except Exception:
        return ""


def _ours(deck):
    """Whether build_slides made the deck and would lose nothing in it. PowerPoint puts in another name when it saves."""
    try:
        with zipfile.ZipFile(deck) as z:
            more = any(re.match(r"ppt/(?:charts|diagrams|embeddings)/|ppt/media/.+\.(?:mp4|m4v|mov|avi|wmv|mp3|m4a|wav)$", n, re.I) for n in z.namelist())
            return bool(_look(deck)) and b">FinalCommand</cp:lastModifiedBy>" in z.read("docProps/core.xml") and not more
    except Exception:
        return False


def _again(specs, deck):
    """Whether half of the titles stand in an older deck, also when "Key Missions & Discoveries" is only "Key Missions" now."""
    try:
        from pptx import Presentation
        old = [s.shapes.title.text_frame.text.lower() for s in Presentation(str(deck)).slides if s.shapes.title is not None]
    except Exception:
        return False
    new = [str(s.get("title") or s.get("heading") or "").lower() for s in specs]
    return 2 * sum(any(o and n and (n in o or o in n) for o in old) for n in new) >= len(new)


def slides(req, base):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    from pptx.oxml import parse_xml
    from pptx.util import Emu, Inches, Pt

    raw = str(req.get("outputPath") or req.get("output") or req.get("file") or req.get("path") or "").strip()
    specs = req.get("slides")
    if isinstance(specs, str):
        try:
            specs = json.loads(specs)
        except ValueError:
            pass
    if not raw or not isinstance(specs, list) or not specs:
        return {"error": 'outputPath and non-empty slides array are required. Example: slides=[{"title":"Summary","bullets":["Point 1","Point 2"],"image":"chart.png"}]'}
    specs = [s if isinstance(s, dict) else {"title": str(s)} for s in specs]
    out = Path(raw)
    if out.suffix.lower() == ".pdf":
        return {"error": f"build_slides makes PowerPoint files, so {out.name} was not written. For a PDF write the text as .md or .docx and use convert_doc, which also joins several files into one PDF."}
    if out.suffix.lower() != ".pptx":
        out = out.with_name(out.name + ".pptx") if out.suffix.lower() not in (".ppt", ".odp", ".key") else out.with_suffix(".pptx")
    since = float(req.get("since") or 0)
    # Nobody could put back what a person made in PowerPoint, so only a deck from here is built over. D0 CF is one with a password.
    if not req.get("over") and out.is_file() and out.read_bytes()[:2] in (b"PK", b"\xd0\xcf") and not _ours(out):
        return {"error": f"{out.name} has a design, charts or changes by hand that build_slides would lose, so nothing was written. Change it with run_python and python-pptx, or give the new deck another name."}
    find = lambda f: next((p for p in (Path(str(f)), Path(base) / str(f), out.parent / str(f)) if p.is_file()), None)
    pictures = []
    for i, s in enumerate(specs):
        names = [x.get("path") or x.get("file") if isinstance(x, dict) else x for k in ("image", "images", "picture", "chart") for x in _list(s.get(k) if not isinstance(s.get(k), dict) else [s.get(k)])]
        files = [(n, find(n)) for n in names if isinstance(n, str)]
        lost = [n for n, p in files if not p]
        if lost:
            return {"error": f"Slide {i + 1} asks for the picture {lost[0]}, which does not exist. Nothing was written. Make the picture first or correct its path."}
        pictures.append([p for _, p in files][:4])
    out.parent.mkdir(parents=True, exist_ok=True)
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    W, H, M = prs.slide_width, prs.slide_height, Inches(0.7)
    said = str(req.get("look") or "")
    # The deck before this one, also under another name: "mars_v2" after "mars". General titles alone fit any topic.
    topic = lambda p: next((w for w in re.findall(r"[^\W\d_]{2,}", p.stem.lower()) if w not in ("presentation", "deck", "slides", "powerpoint", "overview", "about", "my", "the", "new", "final")), "")
    fits = lambda p: p != out and topic(p) == topic(out) and _again(specs, p)
    decks = sorted(out.parent.glob("[!~]*.pptx"), key=lambda p: -p.stat().st_mtime)
    tried = bool(decks) and decks[0].stat().st_mtime >= since > 0
    old = out if _look(out) else next(filter(fits, decks), None)
    before = _look(old)
    look = before or "navy"
    # shortcut: a deck that another tool changed in this job counts as a first try, too. Keep the job in the deck if that happens.
    second = bool(old) and old.stat().st_mtime >= since > 0
    tint = _look(old, 2)
    if said in LOOKS or re.fullmatch(r"#[0-9A-F]{6}", said):
        look, tint = said, str(req.get("second") or "")
    # A second try of the same job keeps the colors of the first one.
    elif said and not second:
        calm = list(LOOKS)[:6]
        look, tint = calm[(calm.index(look) + 1) % 6] if look in calm else "navy", ""
    tint = tint if re.fullmatch(r"[0-9A-F]{6}", tint) else ""
    accent, paper, ink, soft = map(RGBColor.from_string, (LOOKS.get(look, look[1:]), *(("14213D", "F1F5F9", "A9B8CC") if look == "dark" else ("FFFFFF", INK, "64748B"))))
    head = ink if look == "dark" else accent
    # The tables of PowerPoint take their color from the design.
    design = prs.slide_master.part.part_related_by(RT.THEME)
    design._blob = re.sub(rb'(<a:accent1>\s*<a:srgbClr val=")\w{6}', rb"\g<1>" + str(accent).encode(), design.blob)
    if tint:
        design._blob = re.sub(rb'(<a:accent2>\s*<a:srgbClr val=")\w{6}', rb"\g<1>" + tint.encode(), design.blob)
    # The second color is for the small things: the line under a title, the edge of the bar and the dots of a list.
    extra = RGBColor.from_string(tint) if tint else accent

    def place(shape, x, y, w, h):
        shape.left, shape.top, shape.width, shape.height = Emu(int(x)), Emu(int(y)), Emu(int(w)), Emu(int(h))

    def block(s, color, x, y, w, h):
        b = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, *(Emu(int(v)) for v in (x, y, w, h)))
        b.fill.solid()
        b.fill.fore_color.rgb = color
        b.line.fill.background()
        b.shadow.inherit = False
        b.name = "Color"

    def say(shape, lines, size, color, bold=False, dots=None):
        tf = shape.text_frame
        tf.word_wrap = True
        for i, line in enumerate(lines):
            level = 0
            if isinstance(line, dict):
                level, line = int(line.get("level") or 0), line.get("text") or next(iter(line.values()), "")
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.level = min(4, max(0, level))
            # **Bold** is bold, not two stars.
            for n, part in enumerate(re.split(r"\*\*(.+?)\*\*", str(line))):
                if part:
                    r = p.add_run()
                    r.text, r.font.size, r.font.color.rgb, r.font.bold = part, Pt(size), color, bold or n % 2 == 1
            p.space_after = Pt(size * 0.4)
            if dots:
                p._p.get_or_add_pPr().append(parse_xml(f'<a:buClr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:srgbClr val="{dots}"/></a:buClr>'))

    made, full, hollow = 0, [], []
    for i, (spec, files) in enumerate(zip(specs, pictures)):
        points, sub, table = _list(spec.get("bullets") or spec.get("points") or spec.get("content") or spec.get("text") or spec.get("body")), str(spec.get("subtitle") or ""), _table(spec.get("table") or spec.get("tables"))
        words = sum(len(re.findall(r"[^\W_][\w'’-]*", str(p))) for p in [sub, *(p.get("text") or next(iter(p.values()), "") if isinstance(p, dict) else p for p in points)])
        if len(points) > 8 or words > 80:
            full.append(f"slide {i + 1} has {len(points)} bullet{'' if len(points) == 1 else 's'} and {words} words")
        if _hollow(table):
            hollow.append((i + 1, _hollow(table)))
        cover = i == 0 and not (points or files or table)
        s = prs.slides.add_slide(prs.slide_layouts[0 if cover else 1 if points else 5])
        made += 1
        # The first page carries the color itself, with light letters on it.
        if look == "dark" or cover:
            s.background.fill.solid()
            s.background.fill.fore_color.rgb = paper if look == "dark" else accent
        bright = RGBColor.from_string("FFFFFF") if cover else ink
        block(s, extra if cover or look == "dark" else accent, 0, 0, Inches(0.22), H)
        if tint and not cover and look != "dark":
            block(s, extra, Inches(0.22), 0, Inches(0.07), H)
        title = s.shapes.title
        text = str(spec.get("title") or spec.get("heading") or "")
        if cover:
            place(title, M, H * 0.3, W - 2 * M, H * 0.24)
            title.text_frame.vertical_anchor = MSO_ANCHOR.BOTTOM
            say(title, [text], 44, bright, True)
            title.text_frame.paragraphs[0].alignment = 1
            block(s, extra if tint or look == "dark" else bright, M + Inches(0.1), H * 0.55, Inches(1.6), Inches(0.07))
            place(s.placeholders[1], M, H * 0.58, W - 2 * M, H * 0.18)
            if sub:
                say(s.placeholders[1], [sub], 22, bright)
                s.placeholders[1].text_frame.paragraphs[0].alignment = 1
        else:
            place(title, M, Inches(0.4), W - 2 * M, Inches(0.95))
            title.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE
            say(title, [text], 30 if len(text) < 55 else 24, head, True)
            title.text_frame.paragraphs[0].alignment = 1
            block(s, extra, M + Inches(0.1), Inches(1.33), Inches(1.1), Inches(0.05))
            top = Inches(1.45)
            if sub:
                box = s.shapes.add_textbox(M, top, W - 2 * M, Inches(0.5))
                say(box, [sub], 18, soft)
                # A reader takes the parts of a slide in their order in the file: the line under the title comes before the list.
                title._element.addnext(box._element)
                top += Inches(0.55)
            room, side = H - top - Inches(0.5), bool(files or table)
            left = (W - 2 * M) * (0.42 if side else 1)
            if points:
                size = 22 if len(points) <= 6 and not side else 18 if len(points) <= 9 else 14
                place(s.placeholders[1], M, top, left, room)
                say(s.placeholders[1], points, size, ink, dots=tint or str(accent))
            x = M + (left + Inches(0.3) if points else 0)
            wide = W - M - x
            blocks = len(files) + bool(table)
            for n in range(blocks):
                h = room / blocks - Inches(0.1)
                y = top + n * room / blocks
                if n < len(files):
                    pic = s.shapes.add_picture(str(files[n]), 0, 0)
                    f = min(wide / pic.width, h / pic.height)
                    place(pic, x + (wide - pic.width * f) / 2, y + (h - pic.height * f) / 2, pic.width * f, pic.height * f)
                    pic._element.nvPicPr.cNvPr.set("descr", text or files[n].stem)
                else:
                    rows, cols = min(len(table), 16), max(len(r) for r in table)
                    t = s.shapes.add_table(rows, cols, int(x), int(y), int(wide), int(min(h, Inches(0.42) * rows))).table
                    for a in range(rows):
                        for b in range(cols):
                            cell = t.cell(a, b)
                            cell.text = str(table[a][b]) if b < len(table[a]) else ""
                            for p in cell.text_frame.paragraphs:
                                for r in p.runs:
                                    r.font.size = Pt(14 if rows <= 8 else 11)
                    if len(table) > rows:
                        spec["notes"] = (str(spec.get("notes") or "") + f"\nThe table on this slide shows {rows - 1} of {len(table) - 1} rows.").strip()
        if spec.get("notes"):
            s.notes_slide.notes_text_frame.text = str(spec["notes"])
    had = counts(old).get("pictures", 0) if old else 0
    prs.core_properties.last_modified_by = "FinalCommand"
    prs.save(str(out))
    got = counts(out)
    lost = {"lost": f"The deck had {had} picture{'s' * (had > 1)} before, and now it has {got.get('pictures') or 'none'}. Unless the request wants that, build it again with image."} if had > got.get("pictures", 0) else {}
    note = {"note": f"Too much to read on a screen: {', '.join(full[:6])}{f' and {len(full) - 6} more' if len(full) > 6 else ''}. Unless the request wants every word of it there, keep at most 6 short bullets on a slide, put the rest into its notes or on one more slide, and build the deck again."} if full else {}
    want = int(req.get("count") or 0)
    # Only the first try is sent back. A model that cannot do it would build the same deck again and again.
    missing = {"missing": f"The request asks for {want} slides, and this deck has {made}. " + ("Say so in the answer." if tried else f"Build it again with all {want}.")} if made < want else {}
    # "All 4 regions are in the table", said the answer about a table that had only its headings.
    empty = {"empty": f"The table on slide {hollow[0][0]} has only its headings ({', '.join(hollow[0][1][:6])}) and no rows below them" + (f", and so {'has' if len(hollow) == 2 else 'have'} {len(hollow) - 1} more" if len(hollow) > 1 else "") + ". " + ("Say so in the answer." if tried else "Unless the request wants an empty table, build the deck again with every row of the data in it, each row as a list of its cells.")} if hollow else {}
    colors = {"colors": f"The deck is {look} now" + (f" with #{tint} as the second color" if tint else "") + (f", it was {before} before." if before not in ("", look) else ".")} if said else {}
    # The same list on two slides is a slide that nobody wrote.
    lists = [json.dumps(_list(x.get("bullets") or x.get("points") or x.get("content") or x.get("text") or x.get("body")), sort_keys=True) for x in specs]
    twice = next(((lists.index(v) + 1, i + 1) for i, v in enumerate(lists) if len(v) > 12 and lists.index(v) < i), None)
    same = {"same": f"Slides {twice[0]} and {twice[1]} have the same points. " + ("Say so in the answer." if tried else f"Give slide {twice[1]} its own.")} if twice else {}
    return {"created": str(out), "slideCount": made, "bytes": out.stat().st_size, **got, **colors, **empty, **same, **missing, **lost, **note}
