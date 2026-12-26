"""Shows an Excel, Word or other document as a web page, for the browser beside the chat.

Arguments: the file. Prints one HTML page. The file itself is only read.
"""
import base64
import csv
import datetime
import html
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROWS, COLS, CELLS = 3000, 120, 150000
# So many slides or pages are drawn, and a document with more letters than this is only read.
LEAVES, LONG = 60, 60000
LOOK = """<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#1b1d22;font:14px/1.45 "Segoe UI",system-ui,sans-serif}
header{position:sticky;top:0;left:0;z-index:3;background:#fff;border-bottom:1px solid #d9dce2;padding:10px 16px}
h1.file{font-size:15px;font-weight:600;margin:0;overflow-wrap:anywhere}.tab{display:none}.note{color:#5b616e;font-size:12.5px;margin:2px 0 0}
nav{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}nav button{font:inherit;font-size:13px;padding:4px 12px;border:1px solid #cfd3da;border-radius:7px;background:#f7f8fa;color:inherit;cursor:pointer}
nav button[aria-pressed=true]{background:#1f6f43;border-color:#1f6f43;color:#fff}
.find{display:flex;align-items:center;gap:8px;margin-top:8px}.find[hidden]{display:none}.find :is(input,select){font:inherit;font-size:13px;height:30px;padding:0 9px;border:1px solid #cfd3da;border-radius:7px;background:#fff;color:inherit;min-width:0}.find input{flex:0 1 240px}.find select{flex:0 1 190px}.find span{color:#5b616e;font-size:12.5px;white-space:nowrap}
.sheet{overflow:auto;padding:16px}.sheet[hidden]{display:none}table.grid{border-collapse:collapse;background:#fff;box-shadow:0 1px 3px #0002}
.grid td,.grid th{border:1px solid #dfe2e7;padding:4px 9px;vertical-align:top;max-width:460px;overflow-wrap:break-word;white-space:pre-wrap;min-width:44px}
.grid .at{background:#f0f2f5;color:#7a808c;font-weight:400;font-size:12px;text-align:center;min-width:34px;user-select:none}.grid .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
main.doc{max-width:820px;margin:20px auto;background:#fff;padding:48px 56px;box-shadow:0 1px 4px #0002;border-radius:3px;overflow-wrap:break-word}
main.doc img{max-width:100%;height:auto}main.doc table{border-collapse:collapse;max-width:100%}main.doc td,main.doc th{border:1px solid #cfd3da;padding:5px 9px;text-align:left}
main.doc pre{white-space:pre-wrap;font:inherit;margin:0}main.doc h2.part{font-size:13px;color:#5b616e;border-top:1px solid #dfe2e7;padding-top:14px;margin-top:22px}
header:has(.step){padding-right:136px}nav.step{position:absolute;top:50%;right:16px;transform:translateY(-50%);align-items:center;margin:0;font-variant-numeric:tabular-nums}.step button:disabled{opacity:.4;cursor:default}
main.leaves{padding:16px}.leaf{margin:0 auto 20px;max-width:1280px;scroll-margin-top:72px;overflow-wrap:break-word}.leaf img{display:block;margin:0 auto;max-width:100%;height:auto;background:#fff;box-shadow:0 1px 4px #0002;border-radius:3px}
.leaf h2{margin:0 0 6px;font-size:13px;font-weight:600;color:#5b616e}.leaf .note{margin:6px 0 0;white-space:pre-line}.leaf pre{white-space:pre-wrap;font:inherit;margin:0}
.said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:640px){main.doc{margin:0;padding:22px 18px}.sheet{padding:8px}}@media print{.tab{display:block;font-size:15px;margin:18px 0 6px}header{position:static}nav,.find,.at{display:none}.sheet{padding:0;overflow:visible}.sheet[hidden]{display:block}body{background:#fff}main.doc,table.grid{box-shadow:none}main.doc{margin:0;padding:0;max-width:none}
/* A deck on paper is one slide on each page, with its words behind the picture, so that they can be searched and copied. */
body:has(.leaves) header,.leaf :is(h2,.note){display:none}main.leaves{padding:0}.leaf{position:relative;margin:0;max-width:none;break-after:page}.leaf:last-child{break-after:auto}.leaf img{width:100%;height:99.8vh;border-radius:0;box-shadow:none}.leaf .said{inset:0;width:auto;height:auto;clip-path:none;z-index:-1;font-size:8px}}
</style>"""
# One sheet at a time, its rows searched and sorted. Only the picture on the screen changes, never the file.
GRID = r"""<script>(()=>{
const sheets=[...document.querySelectorAll('.sheet')],tabs=[...document.querySelectorAll('nav button')],bar=document.querySelector('.find'),[find,order,said]=bar.children
const text=(c)=>(c?.textContent||'').trim(),full=(r)=>[...r.cells].slice(1).filter(text),abc=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
// "$1,234.50", "(12)", "4,5 %", "USD 300" and "7 kg" are numbers. "10.0.0.5" and "2026-03-01" are none.
const split=(t)=>/^[^\p{L}\p{N}.,]*(USD|EUR|GBP|CHF|CAD|AUD|JPY|INR|CNY|SEK|NOK|DKK|PLN|Rs\.?|[A-Z]{1,3}\$)?[^\p{L}\p{N}.,]*(?:((?!0)\d{1,3}(?:[,'’\s]\d{3})+(?:\.\d+)?)|((?!0)\d{1,3}(?:[.'’\s]\d{3})+,\d+)|(\d*[.,]?\d+(?:e[-+]?\d+)?))\s*\)?\s*(%|[$€£¥₹]|[a-zµ°/]{1,5}\d?)?\s*\)?$/iu.exec(t)
const num=(t)=>{const m=split(t);return m?(/^\D*[-−–(]/.test(t)?-1:1)*(m[2]?m[2].replace(/[,'’\s]/g,''):m[3]?m[3].replace(/[.'’\s]/g,'').replace(',','.'):m[4].replace(',','.')):NaN}
const unit=(t)=>{const m=split(t);return m?(m[1]||/[$€£¥₹%]/.exec(t)?.[0]||m[5]||'').toLowerCase().replace(/^(?:st|nd|rd|th)$|\.$|(?<=\w\w)s$/,''):''}
// With a slash the month stands first, unless a number there is too large for one.
const day=(t,late)=>{const m=/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d\d)(?!\d)(.*)$/.exec(t);return m?Date.parse((m[2]==='.'||late?[m[3],m[1]]:[m[1],m[3]]).join('/')+'/'+m[4]+m[5]):NaN}
const clock=(t)=>/^\d{1,2}:\d\d(?::\d\d)? ?[ap]m$/i.test(t)?Date.parse('1/1/2000 '+t):NaN
const month=(t)=>/^(?:\d{1,2} )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: \d{1,2})?(?:,? \d{4})?$/i.test(t)?Date.parse(/\d/.test(t)?t:t+' 1'):NaN
// How a column is put in order: a function that gives the value of an entry. Nobody could trust the order of "5 kg" beside "300 g", so there is none.
const reads=(all)=>{
  if(all.some((t)=>/\d\.\d{3}(?![\d.])/.test(t))&&all.some((t)=>/^\D*\d+\D*$/.test(t))&&!all.some((t)=>/[.,]\d{1,2}(?!\d)/.test(t)))return null
  const late=all.some((t)=>/^(\d+)[/-]/.exec(t)?.[1]>12),days=(t)=>day(t,late)
  if(all.every((t)=>!isNaN(month(t))))return month
  for(const f of[clock,days,num])if(all.some((t)=>!isNaN(f(t))))return all.every((t)=>!isNaN(f(t))||!/^\P{L}*\d/u.test(t))&&(f!==num||new Set(all.map(unit).filter(Boolean)).size<2)?f:null
  return()=>NaN}
const TOTAL=/^(?:(?:grand |sub-? ?)?totals?|sums?|gesamt|summe) *:?$/i,LAST=/^(?:(?:grand |sub-? ?)?totals?|sums?|gesamt\w*|summe|average|avg|mean|median|durchschnitt|mittelwert)\b/i
const parts=sheets.map((s)=>{
  const all=[...s.querySelectorAll('tbody tr')],letters=[...(s.querySelector('thead tr')?.cells||[])],value=(t)=>!isNaN(num(t))||!isNaN(day(t))
  // The names of the columns stand in the first row with more than one entry. A year can be a name too.
  const named=(r)=>r&&full(r).length>1&&full(r).every((c)=>!value(text(c))||c.style.fontWeight==='600'||/^(?:19|20)\d\d$/.test(text(c)))
  // A title can stand above them, and a second row of names below. Columns of numbers show where the data begins.
  const still=(i)=>{
    const cols=letters.map((_,x)=>x).filter((x)=>{const t=x?all.slice(i+1,i+60).map((r)=>text(r.cells[x])).filter(Boolean):[];return t.filter(value).length>t.length/2}).map((x)=>text(all[i].cells[x]))
    return cols.some(Boolean)&&cols.every((t)=>!t||!value(t)&&/\p{L}{2}/u.test(t)&&!/^(?:n\/?a|tbd|none|null|nan)$/i.test(t))}
  let top=all.findIndex((r)=>full(r).length>1)
  while(top>=0&&top<9&&named(all[top])&&named(all[top+1])&&still(top+1))top++
  const head=top>=0&&named(all[top])&&all[top],under=top<0?[]:all.slice(top+!!head)
  // What is sorted ends before an empty row and before the totals. Joined cells cannot be taken apart.
  let end=under.findIndex((r)=>!full(r).length||TOTAL.test(text(full(r)[0])))
  if(end<0)end=under.length
  while(end&&LAST.test(text(full(under[end-1])[0])))end--
  const rows=under.slice(0,end),joined=rows.some((r)=>[...r.cells].some((c)=>c.rowSpan>1||c.colSpan>1))
  return{rows,after:rows.at(-1)?.nextSibling,under:under.map((r)=>[r,[...r.cells].slice(1).map(text).join('\n').trim().toLowerCase()]),
    cols:rows.length<2||joined?[]:letters.map((c,i)=>{const t=i?rows.map((r)=>text(r.cells[i])).filter(Boolean):[];return t.length&&{name:(text(head&&head.cells[i])||text(c)).slice(0,40),read:reads(t)}})}})
let now=0,kept={}
try{kept=JSON.parse(sessionStorage[location.pathname]||'{}')}catch{}
const keep=()=>{try{sessionStorage[location.pathname]=JSON.stringify({now,find:find.value,order:order.value})}catch{}}
const sift=()=>{
  const w=find.value.trim().toLowerCase(),rows=parts[now].under.filter(([,t])=>t)
  // A row that only folds up keeps the columns of the others in their place.
  for(const[r,t]of parts[now].under)r.style.visibility=!w||t.includes(w)?'':'collapse'
  said.textContent=w?`${rows.filter(([,t])=>t.includes(w)).length} of ${rows.length} rows`:''
  keep()}
const sort=()=>{
  const{rows,after,cols}=parts[now],at=+order.value.slice(1),up=order.value[0]==='-'?-1:1,list=[...rows]
  if(at)list.sort((a,b)=>{
    const x=text(a.cells[at]),y=text(b.cells[at]),m=cols[at].read(x),n=cols[at].read(y)
    // Numbers come before words, and what is empty stays at the end both ways.
    return !x-!y||isNaN(m)-isNaN(n)||up*(isNaN(m)?abc.compare(x,y):m-n)})
  for(const r of list)r.parentNode.insertBefore(r,after)
  keep()}
const turn=(i,by='')=>{
  now=sheets[i]?i:0
  sheets.forEach((s,n)=>s.hidden=n!==now);tabs.forEach((b,n)=>b.setAttribute('aria-pressed',n===now))
  const{under,cols}=parts[now],ways=cols.flatMap((c,i)=>c&&c.read?[new Option(c.name+' ↑','+'+i),new Option(c.name+' ↓','-'+i)]:[])
  bar.hidden=under.length<2;order.hidden=!ways.length
  order.replaceChildren(new Option('Original order',''),...ways)
  order.value=by;if(order.selectedIndex<0)order.selectedIndex=0
  sort();sift()}
tabs.forEach((b,i)=>b.onclick=()=>turn(i));find.oninput=sift;order.onchange=sort
find.value=kept.find||'';turn(kept.now||0,kept.order)})()</script>"""
# The arrows beside the name go from slide to slide or from page to page. A button "Next" would tell the model that there is more to read.
STEP = """<script>(()=>{const l=[...document.querySelectorAll('.leaf')],n=document.querySelector('.step span'),[p,q]=document.querySelectorAll('.step button')
const at=()=>scrollY+innerHeight>document.documentElement.scrollHeight-3?l.length-1:Math.max(0,l.findLastIndex(x=>x.getBoundingClientRect().top<innerHeight/2))
const say=()=>{const i=at();n.textContent=`${i+1} / ${l.length}`;p.disabled=!scrollY;q.disabled=i===l.length-1},go=(d)=>l[at()+d]?.scrollIntoView()
p.onclick=()=>go(-1);q.onclick=()=>go(1);onkeydown=(e)=>{if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)};onscroll=onresize=say;say()})()</script>"""
esc = html.escape


def frame(name, note, body, tabs="", script=""):
    return (
        f"<!DOCTYPE html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>{esc(name)}</title>{LOOK}</head>"
        f"<body><header><h1 class='file'>{esc(name)}</h1>{f'<p class=note>{esc(note)}</p>' if note else ''}{tabs}</header>{body}{script}</body></html>"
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
    with zipfile.ZipFile(path) as z:
        charts = sum(bool(re.fullmatch(r"xl/charts/chart(?:Ex)?\d*\.xml", n)) for n in z.namelist())
    left_out = f"{charts} charts of this file are" if charts > 1 else "The chart of this file is" if charts else ""
    note = " ".join(x for x in ("Only the first part of this file is shown here." if cut else "", left_out and left_out + " not shown here, only in Excel.", "Cells that begin with = are formulas. Excel works them out when it opens the file." if bare else "") if x)
    return grids(os.path.basename(path), note, out)


def grids(name, note, sheets):
    parts = []
    for i, (title, wide, lines) in enumerate(sheets):
        top = "<tr><th class='at'></th>" + "".join(f"<th class='at'>{letters(x)}</th>" for x in range(1, wide + 1)) + "</tr>"
        parts.append(f"<section class='sheet' aria-label='{esc(title, quote=True)}'{' hidden' if i else ''}>" + (f"<h2 class='tab'>{esc(title)}</h2>" if len(sheets) > 1 else "") + (f"<table class='grid'><thead>{top}</thead><tbody>{''.join(lines)}</tbody></table>" if lines else "<p>This sheet is empty.</p>") + "</section>")
    tabs = "<nav>" + "".join(f"<button data-n='{i}' aria-pressed='{'false' if i else 'true'}'>{esc(t)}</button>" for i, (t, _, _) in enumerate(sheets)) + "</nav>" if len(sheets) > 1 else ""
    return frame(name, note, "".join(parts), tabs + "<div class='find'><input type='search' placeholder='Search rows' aria-label='Search rows'><select aria-label='Sort rows'></select><span role='status'></span></div>", GRID)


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


def said(path):
    import document_search

    return document_search.text(path, os.environ.get("FC_PAGE_CACHE") or os.path.join(ROOT, "data", "harness", "cache", "documents"))


def words(path):
    body = "".join((f"<h2 class='part'>{esc(place)}</h2>" if place != "text" else "") + f"<pre>{esc(t.strip())}</pre>" for place, t in said(path))
    return frame(os.path.basename(path), "Only the words of this file are shown here, without its design.", f"<main class='doc'>{body}</main>")


def first(n):
    return ",".join(str(i + 1) for i in range(n))


def named(path, folder):
    """A copy that also names the fonts of its design where the engine looks for them. Without that a missing one, such as Aptos in new Word files, becomes Times with bold words in a font for posters."""
    copy = os.path.join(folder, "file" + os.path.splitext(path)[1])
    try:
        shutil.copyfile(path, copy)
        with zipfile.ZipFile(copy, "a") as z:
            fonts = {f for n in z.namelist() if "/theme/" in n for f in re.findall(rb'<a:latin typeface=("[^"]+")', z.read(n))}
            if fonts:
                z.writestr("word/design.xml", b"<a:p xmlns:a='http://schemas.openxmlformats.org/drawingml/2006/main'>" + b"".join(b"<a:latin typeface=%s/>" % f for f in sorted(fonts)) + b"</a:p>")
    except (zipfile.BadZipFile, zlib.error, OSError):
        pass
    return copy


def drawn(path, pages="all"):
    """A picture of every slide or page from the office engine of the app, which fetches nothing from the web. [] when it cannot."""
    home = os.path.join(ROOT, "runtime", "harness")
    tool = [os.path.join(home, "node.exe" if os.name == "nt" else "node"), os.path.join(home, "node_modules", "@deepseek-ai", "libreoffice-kit", "lib", "cli.js")]
    # With these folders the engine leaves out the fonts that Office keeps for itself, which it finds and cannot use.
    fonts = [x for d in (os.path.expandvars(r"%SystemRoot%\Fonts"), os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Fonts")) if os.path.isdir(d) for x in ("--font-directory", d)]
    out = []
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        to = os.path.join(tmp, "out")
        try:
            p = subprocess.run([*tool, "render", "--input", named(path, tmp), "--output-dir", to, *fonts, "--dpi", "120", "--max-pages", str(LEAVES), "--pages", pages], capture_output=True, timeout=50, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            return out
        if p.returncode:
            return drawn(path, first(LEAVES)) if pages == "all" and b"output-too-large" in p.stdout + p.stderr else out
        with open(os.path.join(to, "manifest.json"), encoding="utf-8") as f:
            found = json.load(f)["images"]
        for x in found:
            kind = "png"
            with open(x["path"], "rb") as f:
                data = f.read()
            # A photo is many times smaller as a JPEG.
            if len(data) > 400_000:
                from PIL import Image

                small = io.BytesIO()
                Image.open(io.BytesIO(data)).convert("RGB").save(small, "JPEG", quality=88)
                kind, data = "jpeg", small.getvalue()
            size = x["rectangle"]
            out.append(f"<img src='data:image/{kind};base64,{base64.b64encode(data).decode()}' width={round(size['width'])} height={round(size['height'])} alt=''>")
    return out


def looks(path):
    """Slides and pages with their real design. Their words stay in the page for everybody who cannot see a picture."""
    parts = said(path)
    deck = bool(parts) and parts[0][0].startswith("slide")
    letters = sum(len(t.strip()) for _, t in parts)
    if not letters or (letters > LONG and not deck):
        return None
    pictures = drawn(path, first(min(len(parts), LEAVES)) if deck else "all")
    if not pictures:
        return None

    def line(x):
        # The text of a Word file marks its headings with #.
        m = None if deck else re.match(r"(#{1,6}) (.+)", x)
        return f"<h{len(m[1])}>{esc(m[2])}</h{len(m[1])}>" if m else f"<p>{esc(x)}</p>"

    def unseen(t):
        return "<div class='said'>" + "".join(line(x) for x in t.splitlines() if x.strip()) + "</div>"

    leaf = "<section class='leaf'>{}</section>".format
    if deck:
        wide, high = re.search(r"width=(\d+) height=(\d+)", pictures[0]).groups()
        body = f"<style>@page{{size:{wide}px {high}px;margin:0}}</style>"
        for i, (place, t) in enumerate(parts):
            t, _, spoken = t.strip().partition("\nSpeaker notes: ")
            body += leaf(f"<h2>{esc(place.capitalize())}</h2>" + (pictures[i] + unseen(t) if i < len(pictures) else f"<pre>{esc(t)}</pre>") + (f"<p class='note'>Speaker notes: {esc(spoken.strip())}</p>" if spoken else ""))
    else:
        body = "".join(unseen(t) for _, t in parts) + "".join(leaf(x) for x in pictures)
    count = len(parts) if deck else len(pictures)
    step = f"<nav class='step'><button aria-label='Scroll back'>&#8249;</button><span>1 / {count}</span><button aria-label='Scroll forward'>&#8250;</button></nav>" if count > 1 else ""
    note = f"From slide {len(pictures) + 1} on, only the words are shown here." if count > len(pictures) else f"No more than {LEAVES} pages are shown here." if len(pictures) == LEAVES and not deck else ""
    return frame(os.path.basename(path), note, f"<main class='leaves'>{body}</main>", step, step and STEP)


def page(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm"):
        return workbook(path)
    if ext in (".csv", ".tsv"):
        return table(path)
    return (ext in (".pptx", ".odp", ".docx", ".odt") and looks(path)) or (ext in (".docx", ".docm", ".odt", ".rtf", ".epub") and document(path)) or words(path)


if __name__ == "__main__":
    sys.stdout.buffer.write(page(sys.argv[1]).encode("utf-8", "replace"))
