"""Files that are what their name says, and the converters that scripts reach for. For run_python and the terminal."""
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PANDOC = HERE.parent / "tools" / "pandoc.exe"
KINDS = {".docx": "Word file", ".pdf": "PDF", ".xlsx": "Excel file", ".pptx": "PowerPoint file"}
COMMANDS = ("pandoc", "soffice", "libreoffice", "docx2pdf")


def _head(path):
    with open(path, "rb") as f:
        return f.read(8)


def _is_word(path):
    import zipfile

    try:
        with zipfile.ZipFile(path) as z:
            return "word/document.xml" in z.namelist()
    except Exception:
        return False


def _source(text, folder):
    """The written text as a file that pandoc reads line by line, the way it was written."""
    page = bool(re.match(r"\s*(?:<!doctype html|<html|<body|<h1|<p>)", text, re.I))
    src = Path(folder) / ("text.html" if page else "text.md")
    src.write_text(text, encoding="utf-8")
    return src, "html" if page else "markdown+hard_line_breaks+pipe_tables+lists_without_preceding_blankline-tex_math_dollars-yaml_metadata_block-smart"


def mend(path):
    """A script wrote plain text, or a Word file, under the name of another kind. The person gets the kind they asked for."""
    path = Path(path)
    kind = path.suffix.lower()
    if kind not in KINDS or not path.is_file() or not 0 < path.stat().st_size < 20 << 20:
        return ""
    head = _head(path)
    if head.startswith(b"%PDF") if kind == ".pdf" else head.startswith(b"PK\x03\x04"):
        return ""
    import subprocess
    import tempfile

    import fc_office

    with tempfile.TemporaryDirectory(prefix="fc-mend-", ignore_cleanup_errors=True) as tmp:
        out = Path(tmp) / ("made" + kind)
        if kind == ".pdf" and head.startswith(b"PK\x03\x04"):
            if not _is_word(path):
                return ""
            src = Path(tmp) / "source.docx"
            src.write_bytes(path.read_bytes())
            if fc_office.convert(src, out, PANDOC).get("error"):
                return ""
            path.write_bytes(out.read_bytes())
            return "the script saved a Word file under this name, the app made a real PDF of it"
        try:
            text = path.read_bytes().decode("utf-8-sig")
        except UnicodeDecodeError:
            return ""
        if "\0" in text or not text.strip():
            return ""
        if kind == ".xlsx":
            if not _workbook(text, out):
                return ""
        else:
            src, form = _source(text, tmp)
            middle = out if kind in (".docx", ".pptx") else Path(tmp) / "page.html"
            p = subprocess.run([str(PANDOC), str(src), "-f", form, "--resource-path", os.pathsep.join([str(path.parent), os.getcwd()]), *(["-s", "--metadata", "pagetitle=" + path.stem] if kind == ".pdf" else []), "-o", str(middle)], capture_output=True, timeout=60, env=fc_office.OFFLINE)
            if p.returncode:
                return ""
            if kind == ".docx":
                fc_office._dress(out)
            elif kind == ".pdf" and fc_office.convert(middle, out, PANDOC).get("error"):
                return ""
        path.write_bytes(out.read_bytes())
    return f"the script wrote plain text under this name, the app made a real {KINDS[kind]} of it"


def _odd(path):
    kind = os.path.splitext(path)[1].lower()
    try:
        head = _head(path) if kind in KINDS else b""
    except OSError:
        return False
    return bool(head) and not (head.startswith(b"%PDF") if kind == ".pdf" else head.startswith(b"PK\x03\x04"))


def mend_all(paths):
    """Called when a script ends. Python starts no threads any more then, so a second process does the work."""
    paths = [p for p in paths if _odd(p)][:200]
    if not paths:
        return {}
    import json
    import subprocess

    env = {k: v for k, v in os.environ.items() if k not in ("FC_CHANGES", "FC_KEEP", "FC_SHOW_VALUES")}
    p = subprocess.Popen([str(HERE / "python.exe"), "-I", str(HERE / "fc_files.py"), "mend"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    p.stdin.write(json.dumps(paths).encode())
    p.stdin.close()
    return json.loads(p.stdout.read() or b"{}")


def _mend_these(paths):
    from concurrent.futures import ThreadPoolExecutor

    def one(path):
        try:
            return path, mend(path)
        except Exception:
            return path, ""

    with ThreadPoolExecutor(4) as pool:
        return {p: said for p, said in pool.map(one, paths) if said}


def _workbook(text, out):
    import csv

    lines = text.strip().splitlines()
    mark = max(",;\t", key=lines[0].count)
    rows = list(csv.reader(lines, delimiter=mark))
    if len(rows) < 2 or len(rows[0]) < 2 or any(len(r) != len(rows[0]) for r in rows):
        return False
    import openpyxl

    book = openpyxl.Workbook()
    for r in rows:
        book.active.append([float(c) if re.fullmatch(r"-?(?:0|[1-9]\d{0,14})(?:\.\d+)?", c.strip()) else c for c in r])
    book.save(out)
    return True


def _files(names):
    out = []
    for n in names:
        p = Path(n)
        if any(c in n for c in "*?"):
            out += sorted(x for x in p.parent.glob(p.name) if x.is_file())
        elif p.is_file():
            out.append(p)
        else:
            raise SystemExit(f"File not found: {n}. A path with spaces needs quotes around it.")
    return out


def command(name, args):
    """pandoc, soffice, libreoffice and docx2pdf, done by the app's own converter."""
    import subprocess

    import fc_office

    def done(got):
        if got.get("error"):
            print(got["error"], file=sys.stderr)
            return 1
        print(f"written: {got['converted']}")
        return 0

    if name == "pandoc":
        taken = {"-o", "--output", "-t", "--to", "-w", "--write", "-f", "--from", "-r", "--read"}
        values, files, rest, i = {}, [], False, 0
        while i < len(args):
            a = args[i]
            key, eq, value = a.partition("=")
            if a in taken and i + 1 < len(args):
                values[{"--output": "-o", "--to": "-t", "-w": "-t", "--write": "-t"}.get(a, a)] = args[i + 1]
                i += 1
            elif eq and key in taken:
                values[{"--output": "-o", "--to": "-t", "--write": "-t"}.get(key, key)] = value
            elif a.startswith("-"):
                rest = True
                if not eq and i + 1 < len(args) and a in ("-V", "-M", "-H", "-B", "-A", "-c", "--metadata", "--variable", "--resource-path", "--reference-doc", "--pdf-engine", "--css"):
                    i += 1
            else:
                files.append(a)
            i += 1
        out = values.get("-o", "")
        if files and (values.get("-t") == "pdf" or out.lower().endswith(".pdf")):
            if not out:
                raise SystemExit("Name the PDF with -o name.pdf")
            found = _files(files)
            return done(fc_office.convert(found[0], Path(out), PANDOC) if len(found) == 1 else fc_office.merge(found, Path(out), PANDOC))
        # Only an address that is given as the source itself is read from the web.
        return subprocess.run([str(PANDOC), *args], env=None if any(re.match(r"https?:", f) for f in files) else fc_office.OFFLINE).returncode
    if name == "docx2pdf":
        names = [a for a in args if not a.startswith("-")]
        if not names:
            print("docx2pdf <file or folder> [output]")
            return 0
        import docx2pdf

        return 0 if docx2pdf.convert(*names[:2]) else 1
    # soffice --headless --convert-to pdf[:filter] --outdir folder file...
    to, folder, names, i = "", ".", [], 0
    while i < len(args):
        a = args[i]
        if a in ("--convert-to", "-convert-to") and i + 1 < len(args):
            to, i = args[i + 1].split(":")[0].lower(), i + 1
        elif a in ("--outdir", "-outdir") and i + 1 < len(args):
            folder, i = args[i + 1], i + 1
        elif not a.startswith("-"):
            names.append(a)
        i += 1
    if not to or not names:
        print("LibreOffice is not installed. The app answers only to: soffice --headless --convert-to pdf --outdir folder file", file=sys.stderr)
        return 1
    bad = 0
    for f in _files(names):
        bad |= done(fc_office.convert(f, Path(folder) / (f.stem + "." + to), PANDOC))
    return bad


def _commands():
    """subprocess finds only .exe files by a bare name, so these names are led to the converter here."""
    import shutil
    import subprocess

    real = subprocess.Popen.__init__

    def start(self, args, *more, **named):
        try:
            if isinstance(args, (list, tuple)) and args and isinstance(args[0], (str, os.PathLike)):
                name = re.sub(r"\.(?:exe|com|cmd|bat)$", "", os.fsdecode(args[0]).lower())
                if name in COMMANDS and not shutil.which(name + ".exe") and not named.get("executable"):
                    args = [str(HERE / "python.exe"), "-I", str(HERE / "fc_files.py"), name, *map(str, args[1:])]
        except Exception:
            pass
        return real(self, args, *more, **named)

    subprocess.Popen.__init__ = start


FONTS = {"helvetica": "arial", "arial": "arial", "times": "times", "courier": "cour"}


def _letters(module):
    """The built in fonts of fpdf know only western letters and no euro sign. Then the same font of Windows takes over."""
    pdf = module.FPDF
    real = pdf.normalize_text
    folder = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"

    def normal(self, text):
        try:
            return real(self, text)
        except Exception as error:
            if not isinstance(error, UnicodeError) and "Unicode" not in type(error).__name__:
                raise
            name = FONTS.get(str(self.font_family).lower())
            style = "".join(x for x in "BI" if x in self.font_style)
            file = folder / (str(name) + {"": "", "B": "bd", "I": "i", "BI": "bi"}[style] + ".ttf")
            if not name or not file.is_file():
                raise
            if f"{name}_all{style}" not in {k.lower() if not style else k[: -len(style)].lower() + style for k in self.fonts}:
                self.add_font(name + "_all", style, str(file))
            under = "U" if getattr(self, "underline", False) else ""
            self.set_font(name + "_all", style + under, self.font_size_pt)
            return real(self, text)

    pdf.normalize_text = normal
    write, cell = pdf.output, pdf.cell

    def one(self, *args, **more):
        # A table whose cells each end their line stands in one column. Cells that follow each other directly and whose sides (left, right) change back and forth tell it from a list or a letterhead.
        wide, ln, side = (more.get(k, args[i] if len(args) > i else None) for k, i in (("w", 0), ("ln", 4), ("align", 5)))
        ends = ln in (True, 1) or str(more.get("new_y", "")).upper().endswith("NEXT")
        row = getattr(self, "_fc_row", []) if (self.x, self.y) == getattr(self, "_fc_at", None) else []
        row = row[-7:] + [str(side or "L").rsplit(".", 1)[-1][:1].upper()] if ends and isinstance(wide, (int, float)) and 0 < wide < self.epw / 2 else []
        out = cell(self, *args, **more)
        self._fc_row, self._fc_at = row, (self.x, self.y)
        self._fc_stacked = getattr(self, "_fc_stacked", False) or sum(a != b for a, b in zip(row, row[1:])) > 2
        return out

    pdf.cell = one

    def output(self, name="", *args, **more):
        # The pages of a PDF under the name of a Word file cannot be opened by any program.
        end = Path(str(name)).suffix.lower() if isinstance(name, (str, os.PathLike)) else ""
        if end in (".docx", ".xlsx", ".pptx"):
            import fc_seen

            kind, how = fc_seen._TOOLS[end]
            raise ValueError(f"fpdf makes a PDF and no {kind}, so {Path(str(name)).name} was not written. Make it with: {how}")
        if getattr(self, '_fc_stacked', False):
            print(f'In {Path(str(name)).name} the columns of a table stand below each other, because every pdf.cell(...) ends its line. Only the last cell of a row may have ln=True. Easier: with pdf.table() as t: [t.row([str(v) for v in r]) for r in rows]', file=sys.stderr)
        return write(self, name, *args, **more)

    pdf.output = output


def _below(module):
    """heading.add_paragraph("...") is what small models write. It can only mean: a new paragraph below this one."""
    part = module.Paragraph
    if hasattr(part, "add_paragraph"):
        return
    from docx.oxml import OxmlElement

    after = {}

    def add_paragraph(self, text="", style=None):
        last = self._p
        while last in after and after[last].getparent() is not None:
            last = after[last]
        new = OxmlElement("w:p")
        last.addnext(new)
        after[last] = new
        made = part(new, self._parent)
        if text:
            made.add_run(text)
        if style is not None:
            made.style = style
        return made

    part.add_paragraph = add_paragraph


MONEY = re.compile(r"^\s*(-|\()?\s*(?:([$€£])\s?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s?([€£$])?\s*\)?\s*$")


def _amounts(module):
    """"$475.00" written as text cannot be added up. It is saved as the number 475 that looks the same."""
    book = module.Workbook
    real = book.save

    def save(self, filename):
        texts = []
        try:
            if not self.write_only and not self.read_only:
                for sheet in self.worksheets:
                    if sheet.max_row * sheet.max_column > 100000:
                        continue
                    for row in sheet.iter_rows():
                        for cell in row:
                            got = MONEY.match(cell.value) if isinstance(cell.value, str) and len(cell.value) < 24 else None
                            if not got or bool(got[2]) == bool(got[5]):
                                continue
                            number = float(got[3].replace(",", "") + (got[4] or ""))
                            look = "#,##0" + (".00" if got[4] else "")
                            texts.append((cell, cell.value, cell.number_format))
                            cell.value = -number if got[1] else number
                            cell.number_format = f'"{got[2]}"{look}' if got[2] else f'{look} "{got[5]}"'
        except Exception:
            pass
        try:
            return real(self, filename)
        finally:
            # The script goes on with the cells as it wrote them.
            for cell, value, look in texts:
                cell.value, cell.number_format = value, look

    book.save = save


def _leftovers(module):
    """A save that fails halfway still holds its temporary file. openpyxl cannot delete that at the end, and its complaint
    with a new file name each time would stand below the error that counts."""
    import atexit
    import gc

    def quiet():
        # Windows deletes no file that is still open. In a sheet that is written row by row the rows end first, or lxml
        # complains about them at the very end, below the error that counts.
        for writer in [x for x in gc.get_objects() if type(x) is module.WorksheetWriter] if module.ALL_TEMP_FILES else ():
            for part in (getattr(writer.ws, "_rows", None), writer):
                try:
                    part.close()
                except Exception:
                    pass
        for path in module.ALL_TEMP_FILES:
            try:
                os.remove(path)
            except OSError:
                pass

    atexit.unregister(module._openpyxl_shutdown)
    atexit.register(quiet)


ADDED = {"fpdf.fpdf": _letters, "docx.text.paragraph": _below, "subprocess": lambda module: _commands(), "openpyxl.workbook.workbook": _amounts, "openpyxl.worksheet._writer": _leftovers}


class _After:
    """Runs a small addition right after a module was loaded for the first time."""

    def find_spec(self, name, path=None, target=None):
        if name not in ADDED:
            return None
        for finder in sys.meta_path:
            if finder is self or not hasattr(finder, "find_spec"):
                continue
            spec = finder.find_spec(name, path, target)
            if spec and spec.loader:
                load = spec.loader.exec_module

                def run(module):
                    load(module)
                    try:
                        ADDED[name](module)
                    except Exception:
                        pass

                spec.loader.exec_module = run
                return spec
        return None


# What the person attached lies in a folder of the app, and a script calls it by the name that the person sees.
_GIVEN = {os.path.basename(p).lower(): p for p in os.environ.get("FC_GIVEN", "").split("|") if p}


def way(name):
    """The place of an attached file. A file that is there, and a name with a folder in it, stays as it is."""
    text = os.fspath(name) if _GIVEN and isinstance(name, (str, os.PathLike)) else b""
    lies = isinstance(text, str) and _GIVEN.get(re.sub(r"^\.[\\/]", "", text).lower())
    return lies if lies and not os.path.lexists(text) else name


def given():
    """Only for reading. What a script writes under such a name lands in the project."""
    if not _GIVEN:
        return
    import builtins
    import io

    real = io.open

    def open(file, mode="r", *rest, **more):
        return real(way(file) if isinstance(mode, str) and not set(mode) & set("wax+") else file, mode, *rest, **more)

    builtins.open = io.open = open
    for owner, name in ((os, "stat"), (os.path, "exists"), (os.path, "isfile")):
        setattr(owner, name, lambda path, *rest, there=getattr(owner, name), **more: there(way(path), *rest, **more))


def ready():
    sys.meta_path.insert(0, _After())
    if "subprocess" in sys.modules:
        _commands()


if __name__ == "__main__":
    if sys.argv[1:] == ["mend"]:
        import json

        print(json.dumps(_mend_these(json.load(sys.stdin))))
        sys.exit(0)
    sys.exit(command(sys.argv[1], sys.argv[2:]))
