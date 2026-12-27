"""A new look for a workbook that is there: "make it look better", "clean up the headers and numbers", "proper currency formatting".
A small model wrote a hundred lines for that, gave cells colors that do not exist, and took the sign of the money away. tidy("Budget.xlsx") does
it in one line: headings, totals, amounts, dates, widths and lines. It changes no value and no formula."""
import os
import re

COIN = re.compile(r"[$€£¥₹]|\[\$")
# Headings that can only stand above money, those that may also stand above a number of people, and those that never do.
PURE = re.compile(r"(?<![^\W_])(?:amounts?|budget(?:ed)?|plan(?:ned)?|actuals?|costs?|prices?|spen[dt](?:ing)?|income|expenses?|revenue|sales|balance|savings?|saved|paid|due|fees?|salar(?:y|ies)|wages?|rent|deposits?|payments?|invoiced?|debits?|credits?|profit|cash|mrr|arr|betrag|kosten|einnahmen|ausgaben|umsatz|preis)(?![^\W_])", re.I)
MAYBE = re.compile(r"(?<![^\W_])(?:totals?|sum|remaining|left|difference|variance|net|goal|target|value|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|june?|july?|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|q[1-4]|summe|soll|ist|differenz|gesamt)(?![^\W_])", re.I)
COUNT = re.compile(r"%|percent|share\b|\brate\b|ratio|margin|quantit|\bqty\b|count|\bnumber\b|\bno\b|#|\bdate\b|\bdays?\b|\bunits?\b(?! (?:price|cost))|\bhours?\b|\bstatus\b|\bnotes?\b|\btype\b|people|persons?|staff|heads?\b|customers|users|weeks?\b|months? (?:left|to)|years?\b|\bage\b|score|rank|menge|anzahl|stunden|tage", re.I)
# Numbers that are names.
NAMES = re.compile(r"\b(?:id|no|nr|number|code|zip|plz|phone|tel\w*|mobile|fax|account|iban|sku|year|jahr|invoice|order|ticket|port|ref\w*|serial|version|cve|case)\b|#", re.I)
SHARE = re.compile(r"%|percent|share\b|\brate\b|ratio|margin|anteil|quote", re.I)
VALUE = re.compile(r"\s*(?:value|amount|total|figure|result|wert|betrag)s?\s*$", re.I)
WORLD = re.compile(r"budget|cost|expens|sales|revenue|income|price|invoice|payment|spend|salar|financ|cash|money|profit|kosten|ausgaben|umsatz", re.I)
TOTAL = re.compile(r"^\W*(?:(?:grand |sub[- ]?|overall )?totals?\b|sum\b|net\b|balance\b|remaining\b|left\b|profit\b|surplus\b|summe\b|gesamt|saldo\b)|\btotals?\W*$", re.I)
COLORS = {"blue": "1F4E78", "navy": "1F3864", "green": "2E6B4F", "teal": "0F6B6B", "purple": "5B3A8C", "red": "9C2B2B", "orange": "B45F06", "brown": "6B4A2B", "pink": "A23B72", "grey": "404040", "gray": "404040", "black": "262626", "dark": "262626",
          "blau": "1F4E78", "grün": "2E6B4F", "rot": "9C2B2B", "lila": "5B3A8C", "grau": "404040"}
LOST = {"xl/slicers/": "slicers", "xl/ctrlProps/": "form controls", "xl/threadedComments/": "comment threads", "xl/pivotTables/": "a pivot table", "xl/embeddings/": "embedded files", "xl/activeX/": "form controls"}


def _shade(color, white):
    """The same color with some white in it: 0.85 is a pale one."""
    return "".join(f"{round(int(color[i:i + 2], 16) + (255 - int(color[i:i + 2], 16)) * white):02X}" for i in (0, 2, 4))


def _dark(color):
    return sum(int(color[i:i + 2], 16) * w for i, w in ((0, 0.299), (2, 0.587), (4, 0.114))) < 130


def _filled(cell):
    """The color behind a cell, or ""."""
    f = cell.fill
    s = f.start_color.rgb if f is not None and f.fill_type == "solid" and f.start_color is not None and f.start_color.type == "rgb" else ""
    return s[-6:].upper() if isinstance(s, str) else ""


def _form(currency, whole=False):
    s = str(currency).strip()
    s = {"USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥", "INR": "₹", "DOLLAR": "$", "DOLLARS": "$", "EURO": "€", "EUROS": "€", "TRUE": "$"}.get(s.upper(), s)
    n = "#,##0" if whole else "#,##0.00"
    return f'"{s}"{n};[Red]-"{s}"{n}' if len(s) == 1 else f'{n} "{s}";[Red]-{n} "{s}"'


def _meant(currency, color):
    """tidy("B.xlsx", "Summary", "B2:B4", "$#,##0.00") puts a range and a number format where the money and the color belong. The range stood
    in every amount as its sign. Gives back what is a sign, and what is a color."""
    sign = shade = None
    for v in (currency, color):
        v = v[0] if isinstance(v, (list, tuple)) and v else v
        s = str(v or "").strip()
        if not s or re.fullmatch(r"'?[^'!]*'?!?\$?[A-Za-z]{1,3}\$?\d*:\$?[A-Za-z]{1,3}\$?\d*|\$?[A-Za-z]{1,3}\$?\d+", s):
            continue
        found = COIN.search(s)
        if s.lower() in COLORS or re.fullmatch(r"#?(?:[0-9A-Fa-f]{2})?[0-9A-Fa-f]{6}", s):
            shade = shade or s
        elif found:
            local = re.search(r"\[\$([^\]-]+)", s)
            sign = sign or (local[1] if local else found[0] if found[0] != "[$" else None)
        elif re.fullmatch(r"(?:currency|money|accounting|dollars?)", s, re.I):
            sign = sign or "$"
        elif re.fullmatch(r"[^\W\d_]{1,8}\.?", s):
            sign = sign or s
    return sign, shade


def _held(path):
    """What openpyxl does not write back. Then the original stays as it is."""
    import zipfile

    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        found = [said for start, said in LOST.items() if any(n.startswith(start) for n in names)]
        for n in names:
            if re.match(r"xl/drawings/drawing\d+\.xml$", n) and re.search(rb"<(?:xdr:)?(?:sp|cxnSp|grpSp)[ >]", z.read(n)):
                found.append("shapes or text boxes")
            elif re.match(r"xl/worksheets/sheet\d+\.xml$", n) and z.getinfo(n).file_size < 3e7 and b"<x14:sparkline" in z.read(n):
                found.append("sparklines")
    return list(dict.fromkeys(found))


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _formula(v):
    return isinstance(v, str) and v.startswith("=")


def _word(v):
    return isinstance(v, str) and not v.startswith("=") and bool(re.search(r"[^\W\d_]", v))


def _rows(ws):
    """What each row is: "title", "head", "part" (a name over its rows), "total", "note" or "item". Empty rows have none."""
    full = {}
    for row in ws.iter_rows():
        some = [c for c in row if c.value not in (None, "")]
        if some:
            full[some[0].row] = some
    kinds, head, last = {}, 0, 0
    for r, some in full.items():
        texts, amounts = [c for c in some if _word(c.value)], [c for c in some if _number(c.value) or _formula(c.value) or hasattr(c.value, "year")]
        above, below = full.get(r - 1), full.get(r + 1)
        if len(texts) >= 2 and not amounts and below and (not above or (kinds.get(r - 1) in ("title", "note", "part") and not head)) and (len(texts) == len(some) or not head):
            kinds[r], head = "head", r
        elif len(some) == 1 and texts:
            long = len(str(some[0].value)) > 60
            if not head:
                kinds[r] = "note" if long or (above and kinds.get(r - 1) == "title") else "title"
            else:
                kinds[r] = "part" if below and not long and some[0].column == full[head][0].column else "note"
        elif texts and TOTAL.search(str(texts[0].value)) and texts[0] is some[0] and amounts and (last := r):
            typed = not any(_formula(c.value) for c in amounts)
            kinds[r] = "item" if typed and any(_formula(c.value) for x in full.values() for c in x) else "total"
        else:
            kinds[r] = "item"
    return full, kinds


def _sign(wb):
    """The money that the workbook itself uses already."""
    seen = {}
    for ws in wb.worksheets:
        for row in ws.iter_rows(max_row=min(ws.max_row, 400)):
            for c in row:
                if COIN.search(c.number_format or ""):
                    s = re.search(r"\[\$([^\]-]*)", c.number_format)
                    s = (s[1] if s else "") or COIN.search(c.number_format)[0]
                    seen[s] = seen.get(s, 0) + 1
    return max(seen, key=seen.get) if seen else None


def _paid(label):
    return _word(label) and bool(PURE.search(label)) and not COUNT.search(label) and not SHARE.search(label)


def _money(ws, head, cols, asked, items):
    """The columns that hold money."""
    title = {c: str(ws.cell(head, c).value or "").strip() for c in cols} if head else {}
    signed = {c for c in cols if any(COIN.search(ws.cell(r, c).number_format or "") for r in items)}
    pure = {c for c in cols if PURE.search(title.get(c, "")) and not COUNT.search(title.get(c, ""))}
    near = f"{ws.title} {' '.join(str(c.value) for c in ws[1] if _word(c.value))}" if ws.max_row else ""
    if pure or signed or WORLD.search(near) or (asked and not COUNT.search(near)):
        pure |= {c for c in cols if MAYBE.search(title.get(c, "")) and not COUNT.search(title.get(c, ""))}
    if not pure | signed and asked:
        # "North, South, West" over amounts: only a heading that means something else speaks against it.
        pure = {c for c in cols if not COUNT.search(title.get(c, "")) and not NAMES.search(title.get(c, "")) and any(_number(ws.cell(r, c).value) or _formula(ws.cell(r, c).value) for r in items)}
    return pure | signed


def dress(ws, currency=None, color=None, keep=None, plain=False):
    """One sheet. Gives back the names of the columns with money. plain=True gives the amounts their sign and leaves everything else."""
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.properties import PageSetupProperties

    full, kinds = _rows(ws)
    if not full:
        return []
    heads = [r for r in kinds if kinds[r] == "head"]
    if not color:
        own = [_filled(c) for r in heads[:1] for c in full[r]]
        color = own[0] if own and own[0] and _dark(own[0]) else "1F4E78"
    tables = [t.ref for t in ws.tables.values()]
    inside = set()
    for ref in tables:
        inside |= {c.row for row in ws[ref] for c in (row if isinstance(row, tuple) else (row,))}
    line, strong = Side(style="thin", color="E3E6EA"), Side(style="thin", color="7F7F7F")
    fill = lambda c: PatternFill("solid", start_color=c)

    def letters(cell, **new):
        f = cell.font
        old = {"name": f.name, "size": f.size, "bold": f.bold, "italic": f.italic, "underline": f.underline, "strike": f.strike, "color": f.color}
        cell.font = Font(**{**old, **new})

    spans = [(h, next((n for n in heads if n > h), ws.max_row + 1)) for h in heads] or [(0, ws.max_row + 1)]
    named, need = [], {}
    for head, end in spans:
        rows = [r for r in kinds if head < r < end]
        cols = sorted({c.column for r in rows if kinds[r] in ("item", "total") for c in full[r]} | ({c.column for c in full[head]} if head else set()))
        if not cols:
            continue
        first, last, items = cols[0], cols[-1], [r for r in rows if kinds[r] in ("item", "total")]
        money = _money(ws, head, cols[1:] if len(cols) > 1 else cols, keep, items)
        numeric = {c for c in cols if c in money or sum(_number(ws.cell(r, c).value) or _formula(ws.cell(r, c).value) for r in items) * 2 > sum(ws.cell(r, c).value not in (None, "") for r in items) > 0}
        dates = {c for c in cols if any(hasattr(ws.cell(r, c).value, "year") for r in items)}
        # Words right beside a number would be glued to it.
        beside = {c for c in cols if c not in numeric | dates and c - 1 in numeric | dates}
        # "Planned" over nothing but totals is still a column to fill in.
        blank = {c for c in money if head and any(ws.cell(r, c).value in (None, "") for r in items) and not any(_word(ws.cell(r, c).value) for r in items)}
        for c in cols:
            title, cells = str(ws.cell(head, c).value or "") if head else "", [ws.cell(r, c) for r in items]
            typed = [x.value for x in cells if _number(x.value)]
            if c in money:
                named.append(title or get_column_letter(c))
            for x in cells:
                said = " ".join(str(y.value) for y in full.get(x.row, ()) if _word(y.value))[:80] if not head or c in money else ""
                old = x.number_format or "General"
                if hasattr(x.value, "year"):
                    if not plain and "h" in old.lower() and not any(getattr(x.value, k, 0) for k in ("hour", "minute", "second")):
                        x.number_format = "yyyy-mm-dd"
                elif c in money and "%" not in old and not (_word(x.value)) and not (COUNT.search(said) and not PURE.search(said)):
                    # A sign that is there stays, unless another one is asked for.
                    if currency and (keep or not COIN.search(old)):
                        x.number_format = _form(currency)
                    elif not currency and old == "General":
                        x.number_format = "#,##0.00"
                elif currency and old == "General" and head and (_number(x.value) or _formula(x.value)) and VALUE.match(title) and _paid(ws.cell(x.row, first).value):
                    # "Metric | Value": the name of the row says that it is money.
                    x.number_format = _form(currency)
                elif plain:
                    continue
                elif old == "General" and (_number(x.value) or _formula(x.value)) and not NAMES.search(title):
                    if SHARE.search(title or said) and typed and all(-1.5 <= v <= 1.5 for v in typed):
                        x.number_format = "0.0%"
                    elif SHARE.search(title or said) and _formula(x.value) and "/" in x.value and not re.search(r"\*\s*100\b", x.value):
                        x.number_format = "0.0%"
                    elif typed and any(abs(v) >= 1000 or v != int(v) for v in typed):
                        x.number_format = "#,##0" if all(v == int(v) for v in typed) else "#,##0.00"
        if plain:
            # "$5,400.00" is wider than "5400", and a column that is too narrow shows ####.
            for c in cols:
                d, long = ws.column_dimensions[get_column_letter(c)], [len(f"{x.value:,.2f}") + 3 if _number(x.value) else 13 for x in (ws.cell(r, c) for r in items) if COIN.search(x.number_format or "") and (_number(x.value) or _formula(x.value))]
                if long and not d.hidden and d.width < max(long):
                    d.width = max(long)
            continue
        for r in ([head] if head else []) + rows:
            kind, tall = kinds[r], any(isinstance(x.value, str) and not _formula(x.value) and len(x.value) > 60 for x in full[r])
            if r in inside or kind in ("title", "note"):
                continue
            for c in range(first, last + 1):
                x = ws.cell(r, c)
                if kind == "head":
                    x.fill = fill(color)
                    letters(x, bold=True, color="FFFFFF", italic=False)
                    x.alignment = Alignment(horizontal="right" if c in numeric | dates else "left", vertical="center", wrap_text=True, indent=int(c in beside))
                elif kind == "part":
                    x.fill = fill(_shade(color, 0.86))
                    letters(x, bold=True, color=color)
                elif kind == "total":
                    x.fill, x.border = fill("F2F4F7"), Border(top=strong, bottom=x.border.bottom)
                    letters(x, bold=True)
                else:
                    x.border = Border(left=x.border.left, right=x.border.right, top=x.border.top, bottom=line)
                    if c in blank and x.value in (None, "") and not _filled(x):
                        x.fill = fill("FFFBEB")
                    a, deep = x.alignment, c in beside or (c == first and any(kinds[k] == "part" for k in rows if k < r))
                    if tall or (deep and a.horizontal in (None, "general", "left")):
                        x.alignment = Alignment(horizontal="left" if deep else a.horizontal, indent=1 if deep else a.indent, vertical="top" if tall else a.vertical, wrap_text=(tall and _word(x.value)) or a.wrap_text)
            if kind == "head":
                ws.row_dimensions[r].height = max(24, 15 * max(1 + len(str(x.value)) // 32 for x in full[r]) + 9)
        for c in cols:
            sizes = [10]
            for r in ([head] if head else []) + rows:
                v = ws.cell(r, c).value
                if v in (None, "") or kinds[r] in ("title", "note"):
                    continue
                if kinds[r] == "part":
                    continue
                size = 10 if hasattr(v, "year") else len(f"{v:,.2f}") + 2 * (c in money) if _number(v) else 12 if _formula(v) else max(map(len, str(v).split("\n")))
                sizes.append(min(size, 34) if kinds[r] == "head" else size)
            need[c] = max(need.get(c, 0), min(60, max(sizes) + 3))
    if plain:
        return list(dict.fromkeys(named))
    for r, kind in kinds.items():
        x = full[r][0]
        if kind == "title" and r not in inside:
            letters(x, bold=True, size=max(16 if r == min(kinds) else 12, x.font.size or 11), color="FFFFFF" if _filled(x) and _dark(_filled(x)) else color)
            ws.row_dimensions[r].height = max(ws.row_dimensions[r].height or 0, 26 if r == min(kinds) else 18)
    for c, size in need.items():
        d = ws.column_dimensions[get_column_letter(c)]
        if not d.hidden:
            d.width = size
    ws.sheet_view.showGridLines = False
    if len(heads) == 1 and not ws.freeze_panes and ws.max_row - heads[0] > 12 and heads[0] < 12:
        ws.freeze_panes = ws.cell(heads[0] + 1, 1)
    if not (ws.sheet_properties.pageSetUpPr and ws.sheet_properties.pageSetUpPr.fitToPage):
        ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
        ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
        if sum(need.values()) > 95:
            ws.page_setup.orientation = "landscape"
    return list(dict.fromkeys(named))


def tidy(file, sheet=None, currency=None, color=None, chart=None, out=None, **_):
    """tidy("Budget.xlsx"), tidy("Budget.xlsx", currency="$", color="green", chart=True). A workbook that is open in the script works as well.
    out="New.xlsx" leaves the file as it is and saves the new look there."""
    import openpyxl

    currency, color = _meant(currency, color)
    if hasattr(file, "cell"):
        dress(file, currency or _sign(file.parent), COLORS.get(str(color).lower()) if color else None, currency)
        return file
    opened, held = hasattr(file, "worksheets"), []
    if opened:
        wb = file
    else:
        own, held = str(file), _held(file)
        wb = openpyxl.load_workbook(own, keep_vba=own.lower().endswith(".xlsm"))
    shade = str(color or "").strip().lstrip("#")
    shade = COLORS.get(shade.lower()) or (shade[-6:].upper() if re.fullmatch(r"(?:[0-9A-Fa-f]{2})?[0-9A-Fa-f]{6}", shade) and _dark(shade[-6:]) else None)
    coin, done = currency or _sign(wb), []
    named = next((w for w in wb.worksheets if sheet and w.title.lower() == str(sheet).strip().lower()), None)
    for ws in [named] if named else wb.worksheets:
        if ws.sheet_state == "visible" and ws.max_row * ws.max_column < 600000:
            done.append((ws.title, dress(ws, coin, shade, currency)))
    drawn = ""
    if chart and not any(getattr(ws, "_charts", []) for ws in wb.worksheets):
        import fc_chart

        drawn = fc_chart.draw(wb, sheet if named else None, chart if isinstance(chart, str) else None)
    if opened:
        return wb
    if held and not out:
        name, end = os.path.splitext(own)
        out = f"{name} new look{end}"
    out = str(out or own)
    wb.save(out)
    paid = list(dict.fromkeys(c for _, some in done for c in some))
    print(f"{os.path.basename(out)} has a new look on {'the sheets ' if len(done) > 1 else 'the sheet '}{', '.join(n for n, _ in done)}: clear headings, totals with a line, widths that fit, no grid."
          + (f" Shown as money ({'as ' + _form(coin).split(';')[0].replace(chr(34), '').replace('#,##0.00', '1,234.50') if coin else 'as 1,234.50'}): {', '.join(paid[:12])}." if paid else "") + " No value and no formula was changed.")
    if held:
        print(f"{os.path.basename(str(file))} holds {' and '.join(held)}, and the copy with the new look, {os.path.basename(out)}, does not. {os.path.basename(str(file))} itself stays as it was. Tell the person that.")
    if chart:
        empty = not any(_number(c.value) for ws in wb.worksheets for row in ws.iter_rows() for c in row)
        print(f"Added {drawn}." + (" It fills once there are amounts." if empty else "") if drawn else "No chart was added: " + ("the workbook has one already." if any(getattr(ws, "_charts", []) for ws in wb.worksheets) else "no table with names and amounts was found."))
    return out


def money(file, currency=None, sheet=None, **_):
    """money("Budget.xlsx", "$") shows every amount with the sign of the money. No other look, no value and no formula is changed."""
    import openpyxl

    own, held = str(file), _held(file)
    if held:
        raise ValueError(f"{os.path.basename(own)} holds {' and '.join(held)}, and that would be lost here. Nothing was changed.")
    wb = openpyxl.load_workbook(own, keep_vba=own.lower().endswith(".xlsm"))
    coin = _meant(currency, None)[0] or _sign(wb) or "$"
    named = next((w for w in wb.worksheets if sheet and w.title.lower() == str(sheet).strip().lower()), None)
    form, had = _form(coin), {(ws.title, c.coordinate): c.number_format for ws in wb.worksheets for row in ws.iter_rows() for c in row}
    for ws in [named] if named else wb.worksheets:
        if ws.sheet_state == "visible" and ws.max_row * ws.max_column < 600000:
            dress(ws, coin, None, coin, True)
    new = [f"{ws.title}!{c.coordinate}" for ws in wb.worksheets for row in ws.iter_rows() for c in row if c.value is not None and c.number_format != had.get((ws.title, c.coordinate), "General")]
    if not new:
        print(f"{os.path.basename(own)} has no amount that needs a sign. Nothing was changed.")
        return new
    wb.save(own)
    print(f"{os.path.basename(own)} shows {len(new)} amount{'s' * (len(new) > 1)} as {form.split(';')[0].replace(chr(34), '').replace('#,##0.00', '1,234.50')} now: {', '.join(new[:8])}{' and more' if len(new) > 8 else ''}. No value and no formula was changed.")
    return new


def __getattr__(name):
    if re.match(r"(?:apply_|make_|set_|add_|format_)?(?:currency|money|dollar|euro)", name, re.I):
        return money
    # style_sheet, format_workbook, beautify: small models guess a name that fits.
    if re.match(r"(?:apply_|make_|set_)?(?:style|format|beaut|pretty|polish|clean|look|restyle|theme|design)", name, re.I) and not name.startswith("__"):
        return tidy
    raise AttributeError(f"fc_look has tidy(file, sheet=None, currency=None, color=None, chart=None, out=None) and no {name}")
