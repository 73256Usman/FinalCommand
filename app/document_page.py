"""Shows an Excel, Word or other document as a web page, for the browser beside the chat.

Arguments: the file. Prints one HTML page. The file itself is only read.
"""
import csv
import datetime
import html
import io
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROWS, COLS, CELLS = 3000, 120, 150000
LOOK = """<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#1b1d22;font:14px/1.45 "Segoe UI",system-ui,sans-serif}
header{position:sticky;top:0;left:0;z-index:3;background:#fff;border-bottom:1px solid #d9dce2;padding:10px 16px}
h1.file{font-size:15px;font-weight:600;margin:0;overflow-wrap:anywhere}.tab{display:none}.note{color:#5b616e;font-size:12.5px;margin:2px 0 0}
nav{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}nav button{font:inherit;font-size:13px;padding:4px 12px;border:1px solid #cfd3da;border-radius:7px;background:#f7f8fa;color:inherit;cursor:pointer}
nav button[aria-pressed=true]{background:#1f6f43;border-color:#1f6f43;color:#fff}
.sheet{overflow:auto;padding:16px}.sheet[hidden]{display:none}table.grid{border-collapse:collapse;background:#fff;box-shadow:0 1px 3px #0002}
.grid td,.grid th{border:1px solid #dfe2e7;padding:4px 9px;vertical-align:top;max-width:460px;overflow-wrap:break-word;white-space:pre-wrap;min-width:44px}
.grid .at{background:#f0f2f5;color:#7a808c;font-weight:400;font-size:12px;text-align:center;min-width:34px;user-select:none}.grid .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
main.doc{max-width:820px;margin:20px auto;background:#fff;padding:48px 56px;box-shadow:0 1px 4px #0002;border-radius:3px;overflow-wrap:break-word}
main.doc img{max-width:100%;height:auto}main.doc table{border-collapse:collapse;max-width:100%}main.doc td,main.doc th{border:1px solid #cfd3da;padding:5px 9px;text-align:left}
main.doc pre{white-space:pre-wrap;font:inherit;margin:0}main.doc h2.part{font-size:13px;color:#5b616e;border-top:1px solid #dfe2e7;padding-top:14px;margin-top:22px}
@media(max-width:640px){main.doc{margin:0;padding:22px 18px}.sheet{padding:8px}}@media print{.tab{display:block;font-size:15px;margin:18px 0 6px}header{position:static}nav,.at{display:none}.sheet{padding:0;overflow:visible}.sheet[hidden]{display:block}body{background:#fff}main.doc,table.grid{box-shadow:none}main.doc{margin:0;padding:0;max-width:none}}
</style>"""
TURN = """<script>for(const b of document.querySelectorAll('nav button'))b.onclick=()=>{for(const x of document.querySelectorAll('nav button'))x.setAttribute('aria-pressed',x===b);document.querySelectorAll('.sheet').forEach((s,i)=>s.hidden=i!=b.dataset.n)}</script>"""
esc = html.escape


def frame(name, note, body, tabs=""):
    return (
        f"<!DOCTYPE html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>{esc(name)}</title>{LOOK}</head>"
        f"<body><header><h1 class='file'>{esc(name)}</h1>{f'<p class=note>{esc(note)}</p>' if note else ''}{tabs}</header>{body}{TURN if tabs else ''}</body></html>"
    )


def letters(n):
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def shown(v, form="General"):
    """A value the way Excel writes it, for the formats that people really use."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, datetime.datetime):
        return v.strftime("%Y-%m-%d" if not (v.hour or v.minute or v.second) else "%Y-%m-%d %H:%M")
    if isinstance(v, datetime.date):
        return v.isoformat()
    if isinstance(v, datetime.time):
        return v.strftime("%H:%M")
    if isinstance(v, datetime.timedelta):
        m = round(v.total_seconds() / 60)
        return f"{m // 60}:{m % 60:02d}"
    if not isinstance(v, (int, float)):
        return str(v)
    form = (form or "General").split(";")[0]
    bare = re.sub(r"\[[^\]]*\]", lambda m: (re.match(r"\[\$([^\-\]]*)", m[0]) or ["", ""])[1], form)
    if not re.search(r"[0#]", bare):
        s = f"{v:.10g}" if isinstance(v, float) else str(v)
        return s if "e" not in s else f"{v:,.0f}".replace(",", "")
    places = len((re.search(r"[0#]\.([0#]+)", bare) or ["", ""])[1])
    if "%" in bare:
        return f"{v * 100:.{places}f}%"
    if re.search(r"E[+-]", bare):
        return f"{v:.{places}E}"
    s = f"{abs(v):{',' if re.search(r'[0#],[0#]', bare) else ''}.{places}f}"
    before, after = (re.sub(r'["\\_*]', "", x) for x in (re.match(r"[^0#]*", bare)[0], re.search(r"[^0#.,]*$", bare)[0]))
    return ("-" if v < 0 and float(s.replace(",", "")) else "") + before.replace("(", "").strip() + s + (" " + after.strip() if after.replace(")", "").strip() else "").replace(")", "")


def colour(c):
    s = getattr(c, "rgb", None)
    return "#" + s[2:] if isinstance(s, str) and re.fullmatch(r"[0-9A-Fa-f]{8}", s) and s[:2] != "00" else "#" + s[2:] if isinstance(s, str) and re.fullmatch(r"00[0-9A-Fa-f]{6}", s) and s != "00000000" else ""


def workbook(path):
    import openpyxl

    large = os.path.getsize(path) > 4_000_000
    book = openpyxl.load_workbook(path, data_only=True, read_only=large)
    raw, out, cut, bare = None, [], False, False
    left = CELLS
    for s in [x for x in book.worksheets if x.sheet_state == "visible"] or book.worksheets:
        joined, inside = {}, set()
        for r in [] if large else s.merged_cells.ranges:
            joined[(r.min_row, r.min_col)] = (r.max_row - r.min_row + 1, r.max_col - r.min_col + 1)
            if r.size["rows"] * r.size["columns"] < 5000:
                inside |= {(y, x) for y in range(r.min_row, r.max_row + 1) for x in range(r.min_col, r.max_col + 1)} - {(r.min_row, r.min_col)}
        rows, wide = [], 0
        for y, r in enumerate(s.iter_rows(max_col=COLS), 1):
            if y > ROWS or left <= 0:
                cut = True
                break
            rows.append(r)
            left -= len(r)
            wide = max([wide, *(x for x, c in enumerate(r, 1) if c.value is not None)])
        while rows and not any(c.value is not None for c in rows[-1]):
            rows.pop()
        cut |= (s.max_column or 0) > COLS and wide >= COLS
        lines = []
        for y, r in enumerate(rows, 1):
            cells = [f"<th class='at'>{y}</th>"]
            for x, c in enumerate(r[:wide], 1):
                if (y, x) in inside:
                    continue
                v, css, a = c.value, [], ""
                if v is None and not large:
                    if raw is None:
                        raw = openpyxl.load_workbook(path)
                    f = raw[s.title].cell(y, x).value
                    if isinstance(f, str) and f.startswith("="):
                        v, bare = f, True
                if getattr(c, "has_style", False):
                    font, fill, line = c.font, c.fill, c.alignment
                    if font and font.b:
                        css.append("font-weight:600")
                    if font and font.i:
                        css.append("font-style:italic")
                    back = colour(fill.fgColor) if fill and fill.fill_type == "solid" else ""
                    ink = colour(font.color) if font and font.color else ""
                    if back:
                        css.append("background:" + back)
                    if ink and (back or ink.upper() != "#FFFFFF"):
                        css.append("color:" + ink)
                    if line and line.horizontal in ("left", "center", "right"):
                        css.append("text-align:" + line.horizontal)
                if (y, x) in joined:
                    h, w = joined[(y, x)]
                    a = f" rowspan={min(h, len(rows) - y + 1)} colspan={min(w, wide - x + 1)}"
                number = isinstance(v, (int, float)) and not isinstance(v, bool)
                cells.append(f"<td{a}{' class=n' if number else ''}{f' style={chr(34)}{chr(59).join(css)}{chr(34)}' if css else ''}>{esc(shown(v, getattr(c, 'number_format', 'General')))}</td>")
            lines.append("<tr>" + "".join(cells) + "</tr>")
        out.append((s.title, wide, lines))
    book.close()
    note = " ".join(x for x in ("Only the first part of this file is shown here." if cut else "", "Cells that begin with = are formulas. Excel works them out when it opens the file." if bare else "") if x)
    return grids(os.path.basename(path), note, out)


def grids(name, note, sheets):
    parts = []
    for i, (title, wide, lines) in enumerate(sheets):
        top = "<tr><th class='at'></th>" + "".join(f"<th class='at'>{letters(x)}</th>" for x in range(1, wide + 1)) + "</tr>"
        parts.append(f"<section class='sheet' aria-label='{esc(title, quote=True)}'{' hidden' if i else ''}>" + (f"<h2 class='tab'>{esc(title)}</h2>" if len(sheets) > 1 else "") + (f"<table class='grid'><thead>{top}</thead><tbody>{''.join(lines)}</tbody></table>" if lines else "<p>This sheet is empty.</p>") + "</section>")
    tabs = "<nav>" + "".join(f"<button data-n='{i}' aria-pressed='{'false' if i else 'true'}'>{esc(t)}</button>" for i, (t, _, _) in enumerate(sheets)) + "</nav>" if len(sheets) > 1 else ""
    return frame(name, note, "".join(parts), tabs)


def table(path):
    data = open(path, "rb").read(20_000_000)
    for code in ("utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", "cp1252", "latin-1"):
        try:
            said = data.decode(code)
            break
        except UnicodeDecodeError:
            pass
    first = said.split("\n", 1)[0]
    mark = "\t" if path.lower().endswith(".tsv") else max(",;\t|", key=first.count)
    rows = []
    for r in csv.reader(io.StringIO(said, newline=""), delimiter=mark):
        rows.append(r[:COLS])
        if len(rows) > ROWS:
            break
    wide = max((len(r) for r in rows), default=0)
    number = re.compile(r"\s*[-+]?[\d.,]*\d%?\s*")
    lines = [f"<tr><th class='at'>{y}</th>" + "".join(f"<td{' class=n' if y > 1 and number.fullmatch(v) else ''}{' style=font-weight:600' if y == 1 else ''}>{esc(v)}</td>" for v in r + [""] * (wide - len(r))) + "</tr>" for y, r in enumerate(rows[:ROWS], 1)]
    return grids(os.path.basename(path), "Only the first part of this file is shown here." if len(rows) > ROWS else "", [("Table", wide, lines)])


def document(path):
    exe = os.path.join(ROOT, "runtime", "tools", "pandoc.exe" if os.name == "nt" else "pandoc")
    if not os.path.isfile(exe):
        return None
    # Nothing is fetched from the web and nothing in the document may run.
    p = subprocess.run([exe, path, "--sandbox", "-t", "html5", "--embed-resources", "--mathml"], capture_output=True, timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    said = p.stdout.decode("utf-8", "replace")
    if p.returncode or not said.strip():
        return None
    said = re.sub(r"(?is)<(script|iframe|object|embed|style|link|meta|base|form)\b.*?(?:</\1>|/?>)", "", said)
    said = re.sub(r"(?i)\son\w+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", said)
    said = re.sub(r"(?i)(href|src)\s*=\s*([\"'])\s*(?:javascript|vbscript|data:text)[^\"']*\2", "", said)
    return frame(os.path.basename(path), "", f"<main class='doc'>{said}</main>")


def words(path):
    import document_search

    parts = document_search.text(path, document_search.os.environ.get("FC_PAGE_CACHE") or os.path.join(ROOT, "data", "harness", "cache", "documents"))
    body = "".join((f"<h2 class='part'>{esc(place)}</h2>" if place != "text" else "") + f"<pre>{esc(t.strip())}</pre>" for place, t in parts)
    return frame(os.path.basename(path), "Only the words of this file are shown here, without its design.", f"<main class='doc'>{body}</main>")


def page(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm"):
        return workbook(path)
    if ext in (".csv", ".tsv"):
        return table(path)
    return (ext in (".docx", ".docm", ".odt", ".rtf", ".epub") and document(path)) or words(path)


if __name__ == "__main__":
    sys.stdout.buffer.write(page(sys.argv[1]).encode("utf-8", "replace"))
