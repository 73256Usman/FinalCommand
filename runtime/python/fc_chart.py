"""Charts inside a workbook. "Add a chart" was the most common wish after a budget, and a small model did not get one drawn: it took the total
into it, pointed at the headings, or made none at all. add("budget.xlsx") finds the table by itself; sheet, labels and values can be named."""
import re

TOTAL = re.compile(r"\b(?:(?:sub|grand )?-?totals?|sums?|net|balance|profit|loss|surplus|deficit|remaining|left ?over|average|mean|summe|gesamt\w*|saldo)\b", re.I)
REST = re.compile(r"\b(?:remaining|left|difference|variance|balance|saldo|status|notes?|percent\w*|share|rank|id|no|nr|year|date|due|day)\b|%|^#", re.I)
MONEY = re.compile(r"\b(?:amount|budget\w*|planned|plan|actual|spent|cost|costs|price|value|total|sales|revenue|income|expenses?|hours|count|quantity|qty|units|betrag|kosten|umsatz|wert|menge)\b", re.I)
PIECES = re.compile(r"\b(?:hours|count|quantity|qty|units|menge|anzahl|stunden)\b", re.I)
COST = re.compile(r"\b(?:expenses?|costs?|spending|bills|ausgaben|kosten|budget)\b", re.I)
TIME = re.compile(r"^(?:jan|feb|mar|mär|apr|may|mai|jun|jul|aug|sep|oct|okt|nov|dec|dez)\w*\b|^\d{4}(?:-\d\d)?(?:-\d\d)?$|^q[1-4]\b|^week\b|^kw\b", re.I)
COLORS = ["1F4E78", "ED7D31", "70AD47", "FFC000", "7F7F7F", "5B9BD5", "A64D79", "2E75B6"]


def _text(v):
    return isinstance(v, str) and not v.startswith("=") and bool(re.search(r"[^\W\d_]", v))


def _amount(v):
    return (isinstance(v, (int, float)) and not isinstance(v, bool)) or (isinstance(v, str) and v.startswith("="))


def _heads(ws):
    """The rows with headings: two or more texts and no amount, over a row that is no such one."""
    found = [r for r in range(1, min(ws.max_row, 200)) if sum(_text(c.value) for c in ws[r]) >= 2 and not any(_amount(c.value) for c in ws[r])]
    return [r for r in found if r - 1 not in found][:12]


def _column(ws, top, said):
    """A column by its heading, by its letter or as part of a range."""
    from openpyxl.utils import column_index_from_string

    s = str(said or "").strip()
    if isinstance(said, int):
        return said if 1 <= said <= ws.max_column else 0
    names = {str(c.value).strip().lower(): c.column for c in ws[top] if c.value not in (None, "")}
    if s.lower() in names:
        return names[s.lower()]
    m = re.fullmatch(r"(?:.*!)?\$?([A-Za-z]{1,2})\$?\d*(?::\$?[A-Za-z]{1,2}\$?\d*)?", s)
    if m and column_index_from_string(m[1].upper()) <= ws.max_column:
        return column_index_from_string(m[1].upper())
    return next((c for n, c in names.items() if s and (s.lower() in n or n in s.lower())), 0)


def _table(ws, labels=None, values=None):
    """The longest run of rows with a name and an amount, without totals: (heading row, first, last, column of names, columns of amounts)."""
    heads = _heads(ws)
    said = str(labels or "").strip().lower()
    named = [r for r in heads if said and any(str(c.value).strip().lower() == said for c in ws[r])]
    found = [t for i, r in enumerate(heads) if not named or r in named for t in [_part(ws, r, next((n for n in heads if n > r), ws.max_row + 1), labels, values)] if t]
    return max(found, key=lambda t: t[2] - t[1], default=None)


def _part(ws, top, end, labels, values):
    cols = [c.column for c in ws[top] if c.value not in (None, "")]
    title = {c: str(ws.cell(top, c).value).strip() for c in cols}
    body = range(top + 1, end)
    name = _column(ws, top, labels) if labels else 0
    if not name:
        words = {c: sum(_text(ws.cell(r, c).value) or hasattr(ws.cell(r, c).value, "year") for r in body) for c in cols}
        name = next((c for c in cols if words[c] and re.search(r"categor|item|name|month|product|region|type|kategorie|posten", title[c], re.I)), 0) or next((c for c in cols if words[c] * 2 > len(body)), 0) or (max(cols, key=lambda c: words[c]) if any(words.values()) else 0)
    if not name:
        return None
    runs, run = [], []
    for r in body:
        said, others = ws.cell(r, name).value, [ws.cell(r, c).value for c in cols if c != name]
        # "Income" over its own rows, with nothing beside it in a table that is otherwise filled in, is a heading and no amount.
        if said in (None, "") or (isinstance(said, str) and TOTAL.search(said)):
            runs.append(run)
            run = []
        else:
            run.append((r, any(_amount(v) for v in others)))
    runs.append(run)
    filled = any(ok for one in runs for _, ok in one)
    if filled:
        cut = []
        for one in runs:
            now = []
            for r, ok in one:
                if ok:
                    now.append((r, ok))
                else:
                    cut.append(now)
                    now = []
            cut.append(now)
        runs = cut
    best = max(runs, key=len, default=[])
    if len(best) < 2:
        return None
    first, last = best[0][0], best[-1][0]
    picks = [_column(ws, top, v) for v in (values if isinstance(values, (list, tuple)) else [values] if values else [])]
    picks = [c for c in dict.fromkeys(picks) if c and c != name]
    if not picks:
        def fits(c):
            cells = [ws.cell(r, c).value for r in range(first, last + 1)]
            return c != name and not REST.search(title[c]) and (sum(map(_amount, cells)) * 2 > len(cells) or (all(v in (None, "") for v in cells) and MONEY.search(title[c])))

        picks = [c for c in cols if fits(c)]
        picks = [c for c in picks if MONEY.search(title[c])] or picks
        # Beside 45,000 in money nobody sees a bar of 400 pieces.
        picks = ([c for c in picks if not PIECES.search(title[c])] or picks)[:4]
    return (top, first, last, name, picks) if picks else None


def _best(wb):
    found = []
    for ws in wb.worksheets:
        t = _table(ws)
        if t:
            typed = sum(_amount(ws.cell(r, c).value) for r in range(t[1], t[2] + 1) for c in t[4])
            names = [str(ws.cell(r, t[3]).value).strip().lower() for r in range(t[1], t[2] + 1)]
            # A list of single payments with the same category again and again shows less than the summary of them.
            single = len(set(names)) < len(names) or any(re.search(r"\bdate\b|datum", str(c.value or ""), re.I) for c in ws[t[0]])
            found.append((bool(typed), not single, min(len(names), 12) + (4 if COST.search(ws.title) else 0) - (6 if re.search(r"goal|note|instruction|setting", ws.title, re.I) else 0), -wb.index(ws), ws, t))
    return max(found, key=lambda f: f[:4])[4:] if found else (None, None)


def draw(wb, sheet=None, type=None, labels=None, values=None, title=None, at=None, **_):
    """Puts one chart beside its table. Gives back what it shows, or "" when there is nothing to show."""
    from openpyxl.chart import BarChart, LineChart, PieChart, Reference
    from openpyxl.chart.label import DataLabelList
    from openpyxl.chart.series import DataPoint
    from openpyxl.utils import get_column_letter

    ws = next((w for w in wb.worksheets if str(sheet or "").strip().strip("'").lower() == w.title.lower()), None) if sheet else None
    t = _table(ws, labels, values) if ws else None
    if not t:
        ws, t = _best(wb)
    if not t:
        return ""
    top, first, last, name, cols = t
    kind = str(type or "").lower()
    dated = sum(bool(hasattr(v, "year") or TIME.search(str(v))) for v in (ws.cell(r, name).value for r in range(first, last + 1))) * 2 > last - first + 1
    kind = "pie" if re.search(r"pie|donut|doughnut|kreis|torte", kind) else "line" if re.search(r"line|trend|area", kind) or (not kind and dated and last - first >= 5) else "bar"
    if kind == "pie":
        cols = cols[:1]
    chart = {"pie": PieChart, "line": LineChart, "bar": BarChart}[kind]()
    for c in cols:
        chart.add_data(Reference(ws, min_col=c, min_row=top if first == top + 1 else first, max_row=last), titles_from_data=first == top + 1)
        if first != top + 1:
            from openpyxl.chart.series import SeriesLabel
            from openpyxl.chart.data_source import StrRef

            chart.series[-1].tx = SeriesLabel(strRef=StrRef(f"'{ws.title.replace(chr(39), chr(39) * 2)}'!${get_column_letter(c)}${top}"))
    chart.set_categories(Reference(ws, min_col=name, min_row=first, max_row=last))
    heads = [str(ws.cell(top, c).value).strip() for c in cols]
    # "Expenses" stands above its rows with nothing beside it: the chart is about these.
    over = ws.cell(first - 1, name).value if first - 1 > top else None
    part = f"{over.strip().rstrip(':')}: " if _text(over) and not TOTAL.search(over) and not any(_amount(ws.cell(first - 1, c).value) for c in cols) else ""
    chart.title = str(title or f"{part}{' and '.join(heads[:2]) if len(heads) < 3 else ws.title} by {str(ws.cell(top, name).value).strip()}")
    chart.height, chart.width = max(8, min(16, 6 + 0.35 * (last - first + 1))), 18
    if kind == "pie":
        chart.dataLabels = DataLabelList()
        chart.dataLabels.showPercent = True
        chart.dataLabels.position = "outEnd"
        chart.dataLabels.showVal = chart.dataLabels.showSerName = chart.dataLabels.showCatName = chart.dataLabels.showLegendKey = False
        for i in range(last - first + 1):
            p = DataPoint(idx=i)
            p.graphicalProperties.solidFill = COLORS[i % len(COLORS)]
            chart.series[0].dPt.append(p)
    else:
        # Without this, newer versions of Excel show no axis at all.
        chart.x_axis.delete = chart.y_axis.delete = False
        form = next((ws.cell(r, cols[0]).number_format for r in range(first, last + 1) if ws.cell(r, cols[0]).number_format != "General"), "#,##0")
        chart.y_axis.number_format = form
        from openpyxl.chart.shapes import GraphicalProperties
        from openpyxl.drawing.line import LineProperties

        chart.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill="D9D9D9"))
        if len(cols) == 1:
            chart.legend = None
        for i, s in enumerate(chart.series):
            if kind == "bar":
                s.graphicalProperties.solidFill = COLORS[i % len(COLORS)]
            else:
                s.graphicalProperties.line.solidFill, s.smooth = COLORS[i % len(COLORS)], False
        if kind == "bar":
            chart.gapWidth = 60
    place = str(at or "").strip().upper()
    # Beside the table and below the charts that are there, never over the numbers.
    if not re.fullmatch(r"[A-Z]{1,2}\d{1,4}", place) or ws[place].column <= max(c.column for row in ws.iter_rows() for c in row if c.value not in (None, "")):
        place = f"{get_column_letter(max(c.column for row in ws.iter_rows() for c in row if c.value not in (None, '')) + 2)}{2 + 24 * len(ws._charts)}"
    ws.add_chart(chart, place)
    # On paper the chart stands beside its table and is not cut in two.
    if not ws.sheet_properties.pageSetUpPr or not ws.sheet_properties.pageSetUpPr.fitToPage:
        from openpyxl.worksheet.properties import PageSetupProperties

        ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
        ws.page_setup.orientation, ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = "landscape", 1, 0
    return f'a {kind} chart on the sheet "{ws.title}" at {place}: {", ".join(heads)} by {str(ws.cell(top, name).value).strip()}, rows {first} to {last}'


def add(file, sheet=None, type=None, labels=None, values=None, title=None, at=None):
    """add("budget.xlsx"), add("budget.xlsx", sheet="Expenses", type="pie", labels="Category", values=["Amount"])"""
    import openpyxl

    wb = openpyxl.load_workbook(file)
    said = draw(wb, sheet, type, labels, values, title, at)
    if not said:
        raise ValueError("No table with names and amounts was found, so no chart was added. Name sheet, labels and values.")
    wb.save(file)
    print(f"Added {said}.")
    return said
