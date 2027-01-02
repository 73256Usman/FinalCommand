"""Tabs with totals for each group, as a pivot table shows them: one row per brand, per store and brand, per month, with live formulas and a grand total.
Of 18 runs in which a small model wrote that by hand, none came out right: another slip each time, in headings, in ratios, in row numbers (issue 225)."""
import datetime
import os
import re

_TOTAL = re.compile(r"^\W*(?:(?:grand|sub|overall)[ -]?)?(?:totals?|sum|summe|gesamt)\b", re.I)
_HOW = re.compile(r"^(by|sum|total|average|avg|mean|count|number|min|minimum|max|maximum|month|year)(?: of)?[ :]+(.+)$", re.I)
_KIND = {"total": "sum", "avg": "average", "mean": "average", "number": "count", "minimum": "min", "maximum": "max"}
_SHORT = {"wtd": "week to date", "mtd": "month to date", "qtd": "quarter to date", "ytd": "year to date", "qty": "quantity", "amt": "amount", "avg": "average", "no": "number", "pct": "%"}
_FILL = {"total", "sum", "of", "the", "in", "all"}


def words(name):
    """WTD Sales Qty and "Week to Date Sales Quantity" are the same words."""
    flat = re.sub(r"[^\w$€£%#]+", " ", re.sub(r"([$€£%#])", r" \1 ", str(name).replace("_", " "))).lower()
    out = []
    for w in flat.split():
        out += _SHORT.get(w, "number" if w == "#" else re.sub(r"(?<=[^s])s$", "", w)).split()
    return out


def match(name, heads):
    """The heading that a name means, or None when it can be two."""
    for same in (lambda h: str(h).strip() == str(name).strip(), lambda h: words(h) == words(name), lambda h: sorted(set(words(h)) - _FILL) == sorted(set(words(name)) - _FILL)):
        hits = [h for h in heads if h not in (None, "") and same(h)]
        if hits:
            return hits[0] if len(hits) == 1 else None
    mine = set(words(name)) - _FILL
    hits = [h for h in heads if h not in (None, "") and mine and (mine <= set(words(h)) or len(set(words(h)) - _FILL) > 1 and set(words(h)) - _FILL <= mine)]
    return hits[0] if len(hits) == 1 else None


def _quoted(title):
    return "'" + title.replace("'", "''") + "'"


def _find(book, wanted, sheet):
    """The sheet and the row that hold most of the names."""
    best = (0, None, 0)
    for ws in book.worksheets if sheet is None else [book[sheet]]:
        for r, row in enumerate(ws.iter_rows(min_row=1, max_row=min(ws.max_row, 30), values_only=True), 1):
            heads = [v for v in row if isinstance(v, str) and v.strip()]
            n = len(heads) > 1 and sum(match(w, heads) is not None for w in wanted)
            if n and n > best[0]:
                best = (n, ws, r)
    return best[1], best[2]


def _natural(v):
    """Shop 2 before Shop 10, and the article 00123 beside 123."""
    text = "" if v is None else str(v).strip().lower()
    if isinstance(v, (int, float)) and not isinstance(v, bool) or re.fullmatch(r"\d{1,300}", text):
        return (0, float(text), (), text)
    if isinstance(v, datetime.date):
        return (1, v.toordinal(), (), text)
    return (3 if v is None else 2, 0, tuple((0, int(x), "") if x.isdecimal() else (1, 0, x) for x in re.split(r"(\d+)", text) if x), str(v))


def _plain(keys):
    """The keys that SUMIFS would mix up with others: 00123 and 123, a*, >5, 1-2, a number of 16 digits."""
    flat, odd = {}, set()
    for k in keys:
        s = str(k).strip() if isinstance(k, str) else k
        try:
            f = float(s)
        except (TypeError, ValueError):
            f = str(s).lower()
        flat.setdefault(f, []).append(k)
        if k is None or isinstance(k, bool) or isinstance(k, str) and (k != k.strip() or len(k) > 250 or re.search(r"^[<>=]|[*?~]|^\d+\s*[-/:.]\s*\d+|^\d{16,}$|^(?:true|false)$", k, re.I)):
            odd.add(k)
    return odd | {k for same in flat.values() if len(same) > 1 for k in same}


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _shown(v):
    return v.strftime("%b %Y") if isinstance(v, datetime.date) else str(v)


class _Data:
    def __init__(self, ws, values, row, given):
        self.ws, self.top, self.given = ws, row, given
        self.heads = {}
        for c in ws[row]:
            if c.value not in (None, "") and str(c.value).strip() not in self.heads:
                self.heads[str(c.value).strip()] = c.column
        self.values = values
        end = row
        for r, line in enumerate(values.iter_rows(min_row=row + 1, values_only=True), row + 1):
            first = next((v for v in line if v not in (None, "")), None)
            if isinstance(first, str) and _TOTAL.match(first) and sum(v not in (None, "") for v in line) < len(self.heads):
                break
            if first is not None:
                end = r
        self.end = end

    def head(self, name):
        h = match(name, list(self.heads))
        if h is None:
            raise ValueError(f'The table on "{self.ws.title}" has no column "{name}". Its headings in row {self.top} are: {", ".join(self.heads)}. Write the heading as it stands there.')
        return h

    def column(self, name):
        col = self.heads[name]
        return [r[0] for r in self.values.iter_rows(min_row=self.top + 1, max_row=self.end, min_col=col, max_col=col, values_only=True)]

    def range(self, name):
        from openpyxl.utils import get_column_letter

        x = get_column_letter(self.heads[name])
        return f"{_quoted(self.ws.title)}!${x}${self.top + 1}:${x}${self.end}"

    def format(self, name):
        for r in range(self.top + 1, min(self.top + 6, self.end + 1)):
            f = self.ws.cell(r, self.heads[name]).number_format
            if f and f != "General":
                return f
        return "#,##0.00" if any(isinstance(v, float) and v % 1 for v in self.column(name)) else "#,##0"


def _parts(expression, names):
    """A / B as the pieces between the names, or None where more than names, numbers and signs stands in it."""
    out, rest = [], str(expression)
    known = sorted(names, key=len, reverse=True)
    while rest:
        hit = next((n for n in known if rest.lower().startswith(n.lower()) and not re.match(r"\w", rest[len(n) :])), None) if not out or not re.search(r"\w$", out[-1] if isinstance(out[-1], str) else "") else None
        if hit:
            out.append((hit,))
            rest = rest[len(hit) :]
        else:
            out.append(rest[0])
            rest = rest[1:]
    return out if re.fullmatch(r"[\d.+\-*/()%\s]*", "".join(x for x in out if isinstance(x, str))) and any(isinstance(x, tuple) for x in out) else None


def _what(data, heads, head, what):
    """What a column holds, as its call says it: ("sum", a heading of the rows), ("by", …), ("month", …), ("rows", None) or ("calc", the pieces)."""
    own = list(data.heads)
    exact = next((h for h in own if h == what), None) or next((h for h in own if words(h) == words(what)), None)
    m = None if exact else _HOW.match(what)
    how, source = (_KIND.get(m[1].lower(), m[1].lower()), m[2]) if m else ("", what)
    n = re.match(r"(month|year)(?: of)? (.+)$", source, re.I) if how == "by" and source not in own else None
    how, source = (n[1].lower(), n[2]) if n else (how, source)
    if not exact and (re.fullmatch(r"(?:count|number)(?: of)?(?: (?:the )?(?:rows|orders|entries|items|lines))?", what, re.I)):
        return "rows", None
    found = exact or (source if source in own else None)
    if found is None and how not in ("by", "month", "year"):
        inside = _parts(source, [h for h in heads if h != head] + own)
        if inside:
            return "calc", inside
        if re.search(r"[*/+]|\s-\s", source):
            for p in re.split(r"[*/+]|\s-\s", source):
                p = p.strip(" ()")
                if p and not re.fullmatch(r"[\d.%]+", p) and not any(p.lower() == h.lower() for h in heads + own):
                    raise ValueError(f'"{head}": "{p}" is no column of this tab and no heading of the rows. The headings of the rows are: {", ".join(own)}.')
    found = found or data.head(source)
    values = [v for v in data.column(found) if v not in (None, "")]
    if how in ("month", "year"):
        text = next((v for v in values if not isinstance(v, datetime.date)), None)
        if text is not None:
            raise ValueError(f'"{found}" holds dates as text, such as {text!r}. Turn them into dates first, then a {how} can be taken from them.')
        return how, found
    return ("by", found) if how == "by" or not how and not any(_number(v) for v in values) else (how or "sum", found)


def _tab(book, data, name, columns, total):
    """Writes one tab. Gives what it holds, for the script's output."""
    from openpyxl.utils import get_column_letter
    from fc_budget import _finish, _paint

    heads, cols, groups = list(columns), {}, []
    for head, what in columns.items():
        kind, found = cols[head] = _what(data, heads, head, " ".join(str(what if what not in (None, "") else head).split()))
        if kind in ("by", "month", "year"):
            groups.append(head)
    if not groups:
        raise ValueError(f'"{name}" needs a column to group by, such as "Brand": "by {next(iter(data.heads))}".')
    lists = {g: [_part(v, cols[g][0]) for v in data.column(cols[g][1])] for g in groups}
    used = [i for i, line in enumerate(data.values.iter_rows(min_row=data.top + 1, max_row=data.end, values_only=True)) if any(v not in (None, "") for v in line)]
    keys = sorted({tuple(lists[g][i] for g in groups) for i in used}, key=lambda k: [_natural(v) for v in k])
    odd = {g: _plain({k[n] for k in keys}) if cols[g][0] == "by" else {k[n] for k in keys if k[n] is None} for n, g in enumerate(groups)}
    if name in book.sheetnames:
        old = book[name]
        if old is data.ws:
            raise ValueError(f'"{name}" is the sheet with the rows themselves. Take another name for the new tab.')
        if old.max_row > 1 and [c.value for c in old[1]][: len(heads)] != heads:
            raise ValueError(f'The workbook already has a sheet "{name}" with {old.max_row} rows of its own. Take another name for the new tab.')
        at = book.worksheets.index(old)
        book.remove(old)
        ws = book.create_sheet(name, at)
    else:
        ws = book.create_sheet(name)
    ws.append(heads)
    place = {h: get_column_letter(i) for i, h in enumerate(heads, 1)}
    last, notes, typed = len(keys) + 1, [], {}

    def numbers(found):
        """A column with numbers typed as text, which no formula would add."""
        if found not in typed:
            texts = [v for v in data.column(found) if isinstance(v, str) and v.strip()]
            typed[found] = bool(texts) and sum(bool(re.search(r"\d", v)) for v in texts) * 2 > len(texts)
            if texts:
                notes.append(f'"{found}" holds {len(texts)} texts among its numbers, such as {texts[0]!r}. They count as nothing in the totals' + (", so these totals are too small. Turn them into numbers first and run this again." if typed[found] else "."))
        return found

    def when(r, key):
        """What picks the rows of a group, for SUMIFS and for SUMPRODUCT."""
        fast, slow, safe = [], [], True
        for g, k in zip(groups, key):
            kind, found = cols[g]
            zone, cell = data.range(found), f"${place[g]}{r}"
            if kind == "month" and k is not None:
                fast += [zone, f'">="&{cell}', zone, f'"<"&EDATE({cell},1)']
                slow += [f"({zone}>={cell})*({zone}<EDATE({cell},1))"]
            elif kind == "year" and k is not None:
                fast += [zone, f'">="&DATE({cell},1,1)', zone, f'"<"&DATE({cell}+1,1,1)']
                slow += [f"({zone}>=DATE({cell},1,1))*({zone}<DATE({cell}+1,1,1))"]
            elif k is None:
                safe = False
                slow += [f'({zone}="")']
            else:
                safe = safe and k not in odd[g]
                fast += [zone, cell]
                slow += [f"EXACT({zone},{cell})" if k in odd[g] else f"({zone}={cell})"]
        return (fast if safe else None), "*".join(slow) + ("*1" if len(slow) == 1 else "")

    def amount(kind, found, r, key=None):
        """The formula of one cell without its "=". r is its row, and without a key it stands for the whole table."""
        if kind == "calc":
            out = []
            # Units * Price is meant for each row. The sum of the units times the sum of the prices is no revenue.
            rows = [cols[x[0]][1] if x[0] in heads and cols[x[0]][0] == "sum" else x[0] if x[0] not in heads else None for x in found if isinstance(x, tuple)]
            if re.search("#[*]#", "".join("#" if isinstance(x, tuple) else x.strip() for x in found)) and None not in rows:
                if not all(isinstance(x, tuple) or x in "* " for x in found):
                    raise ValueError(f'"{head}" mixes a product with other steps. Give the product a column of its own, such as "Revenue": "Units * Price", and calculate with that column.')
                zones = [data.range(numbers(data.head(x))) for x in rows]
                return f"SUMPRODUCT({','.join(([when(r, key)[1]] if key else []) + zones)})"
            for x in found:
                if isinstance(x, str):
                    out.append(x.strip())
                elif x[0] in heads:
                    out.append(f"{place[x[0]]}{r}")
                else:
                    out.append(amount("sum", data.head(x[0]), r, key))
            return "".join(out)
        fast, slow = when(r, key) if key else (None, "")
        if kind == "rows":
            zone = data.range(cols[groups[0]][1])
            return f"COUNTIFS({','.join(fast)})" if fast else f"SUMPRODUCT({slow})" if key else f"ROWS({zone})"
        zone = data.range(numbers(found))
        if kind == "sum":
            return f"SUMIFS({','.join([zone, *fast])})" if fast else f"SUMPRODUCT({slow},{zone})" if key else f"SUM({zone})"
        if kind == "count":
            return f"COUNTIFS({','.join([*fast, zone, chr(34) + '<>' + chr(34)])})" if fast else f'SUMPRODUCT({slow},({zone}<>"")*1)' if key else f"COUNTA({zone})"
        if kind == "average":
            return f"AVERAGEIFS({','.join([zone, *fast])})" if fast else f"SUMPRODUCT({slow},{zone})/SUMPRODUCT({slow},ISNUMBER({zone})*1)" if key else f"AVERAGE({zone})"
        if key and not fast:
            picked = [v for i, v in enumerate(data.column(found)) if _number(v) and tuple(lists[g][i] for g in groups) == key]
            return repr((max if kind == "max" else min)(picked)) if picked else '""'
        return f"_xlfn.{kind.upper()}IFS({','.join([zone, *fast])})" if fast else f"{kind.upper()}({zone})"

    share = {h: bool(re.search(r"%|\b(?:percent\w*|share|rate|margin|ratio)\b", h, re.I)) for h in heads}
    shape = {h: "mmm yyyy" if k == "month" else "0" if k == "year" else None if k == "by" else "0.0%" if k == "calc" and share[h] else "#,##0" if k in ("rows", "count") else data.format(f) if k != "calc" else "#,##0.00" for h, (k, f) in cols.items()}
    for g in groups:
        if cols[g][0] == "by" and any(isinstance(k, datetime.date) for k in lists[g]):
            shape[g] = data.format(cols[g][1])
    plus = total and [c for c in heads if c not in groups]
    for r, key in [*enumerate(keys, 2), *([(last + 1, None)] if plus else [])]:
        for c, head in enumerate(heads, 1):
            kind, found = cols[head]
            cell = ws.cell(r, c)
            if head in groups:
                cell.value = (total if head == groups[0] else None) if key is None else "(blank)" if key[groups.index(head)] is None else key[groups.index(head)]
                if key is None:
                    continue
            else:
                # The totals of a tab add up its own column, so everybody sees where they come from.
                text = f"SUM({place[head]}2:{place[head]}{last})" if key is None and kind in ("sum", "rows", "count") else amount(kind, found, r, key)
                cell.value = f'=IFERROR({text},"")' if kind == "average" or kind == "calc" and "/" in found else "=" + text
            if shape[head]:
                cell.number_format = shape[head]
    _finish(ws, len(heads))
    _paint(ws, 1, len(heads), "head")
    if plus:
        _paint(ws, last + 1, len(heads), "total")
    ws.freeze_panes, ws.auto_filter.ref = "A2", f"A1:{get_column_letter(len(heads))}{last}"
    made = ", ".join(f'{h} = {f}' if k == "by" else f"{h} = {k} of {f}" for h, (k, f) in cols.items() if h in groups)
    some = ", ".join(" / ".join(_shown(v) if v is not None else "(blank)" for v in k) for k in keys[: 3 if len(keys) > 12 else 12])
    # "10 rows" of the whole sheet became "10 brands" in the answer, and of eight brands seven were named.
    return f'"{name}": one row for each {" and ".join(groups)} ({made}), {len(keys)} in all: {some}{" …" if len(keys) > 12 else ""}' + (f', and "{total}" in row {last + 1}' if plus else "") + ".", notes, (ws, last + bool(plus), cols, groups)


def _part(v, kind):
    if isinstance(v, str):
        v = v if v.strip() else None
    if kind == "month" and isinstance(v, datetime.date):
        return datetime.date(v.year, v.month, 1)
    return v.year if kind == "year" and isinstance(v, datetime.date) else v


def tabs(source, tabs, rename=None, sheet=None, out=None, total="Grand Total"):
    """Adds tabs with totals to a workbook: tabs("sales.xlsx", {"Sales by Brand": {"Brand": "by Brand Name", "Sales $": "sum Week to Date Sales $",
    "ST%": "Sales $ / Stock"}}, rename={"Sheet1": "Data"}). Each column says what it holds: "by X" makes one row for each X ("by month of X" for dates), "sum X",
    "average X", "count X", "count rows", or a calculation with other columns of the tab. The rows themselves stay as they are."""
    import openpyxl

    import fc_books

    source = os.fspath(source)
    if not source.lower().endswith((".xlsx", ".xlsm")):
        raise ValueError(f"{os.path.basename(source)} is no Excel workbook. Save its table as .xlsx first.")
    for name, columns in tabs.items():
        if not isinstance(columns, dict):
            raise ValueError(f'Give the columns of "{name}" as {{"heading": "what stands in it"}}, such as {{"Brand": "by Brand Name", "Sales": "sum Sales $"}}.')
        if len(name) > 31 or re.search(r"[\\/*?:\[\]]", name):
            raise ValueError(f'Excel takes no sheet name such as "{name}": at most 31 letters and none of \\ / * ? : [ ].')
    macros = {"keep_vba": True} if source.lower().endswith(".xlsm") else {}
    book, values = openpyxl.load_workbook(source, **macros), openpyxl.load_workbook(source, data_only=True)
    if sheet is not None and sheet not in book.sheetnames:
        sheet = next((a for a, b in (rename or {}).items() if b == sheet and a in book.sheetnames), None)
    wanted = [h for columns in tabs.values() for pair in columns.items() for h in pair]
    wanted += [m[2] for w in wanted if (m := _HOW.match(str(w)))]
    ws, row = _find(book, wanted, sheet)
    if ws is None:
        raise ValueError(f"No table with these headings was found in {os.path.basename(source)}. Its sheets: {', '.join(book.sheetnames)}.")
    seen, told, notes = values[ws.title], [], []
    for old, new in (rename or {}).items():
        if old not in book.sheetnames:
            if new in book.sheetnames:
                continue
            raise ValueError(f'There is no sheet "{old}". The sheets are: {", ".join(book.sheetnames)}.')
        book[old].title = new
        fc_books.renamed(book, old, new)
        told.append(f'The sheet "{old}" is now "{new}".')
    data = _Data(ws, seen, row, wanted)
    if data.end == row:
        raise ValueError(f'Below the headings in row {row} of "{ws.title}" stand no rows.')
    if any(v is None and isinstance(c.value, str) and c.value.startswith("=") for c, v in zip(ws[row + 1], next(seen.iter_rows(min_row=row + 1, max_row=row + 1, values_only=True)))):
        raise ValueError(f'"{ws.title}" holds formulas whose results are not in the file yet. Open and save it once in Excel, or write the values first.')
    for name, columns in tabs.items():
        said, more, _ = _tab(book, data, name, columns, total)
        told.append(said)
        notes += [n for n in more if n not in notes]
    # An upload always stays as it is. A workbook of the project is changed where it lies.
    full, sent = os.path.normcase(os.path.abspath(source)), os.path.normcase(os.path.join("attachments", "v1") + os.sep)
    out = out or (source if full.startswith(os.path.normcase(os.path.join(os.getcwd(), ""))) and sent not in full else os.path.basename(source))
    book.save(out)
    print(f'Saved {os.path.basename(out)}. "{ws.title}" keeps its {data.end - data.top} rows as they were.')
    print("\n".join(told + notes))
    pivot = "pivot" in os.environ.get("FC_ASK", "").lower()
    print("All totals are live formulas: they follow when the rows change." + (" The person asked for a pivot table. These tabs are normal cells and no PivotTable object of Excel: say this in one sentence of the answer." if pivot else ""))
    return out
