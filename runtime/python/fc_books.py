"""openpyxl for the scripts of a small model. Excel moves every formula along when a row or a column comes in or goes.
openpyxl leaves them all where they were, so a title above a budget made every total wrong. And what small models write
again and again works here: cell.font = {"bold": True}, ws["A1:F1"].fill = …, ws["B2:B4"].value, colors with a "#"."""
import os
import re

REF = re.compile(r"(?<![\w.!$'\"\]#])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?(?![\w(.!])")
ROWS = re.compile(r"(?<![\w.!$'\"\]:])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)(\d+):(\$?)(\d+)(?![\w(.!:])")
COLS = re.compile(r"(?<![\w.!$'\"\]:#])((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![\w(.!:])")
_moved, _open, _saved, _lifted, _put, _over, _own, _gone = [], [], [], {}, set(), [], [], []
_beside = {}


def number(letters):
    n = 0
    for c in letters:
        n = n * 26 + ord(c) - 64
    return n


def letter(n):
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


class Move:
    """Some rows or columns more (by > 0) or less (by < 0) from one place of one sheet on."""

    def __init__(self, sheet, axis, at, by):
        self.sheet, self.axis, self.at, self.by, self.ends = sheet, axis, at, by, False

    def span(self, lo, hi, grow=False):
        at, by = self.at, self.by
        if by > 0:
            more = by if grow and hi == at - 1 else 0
            self.ends = self.ends or hi == at - 1
            return lo + by * (lo >= at), hi + by * (hi >= at) + more
        end = at - by
        lo, hi = (at if at <= lo < end else lo + by * (lo >= end)), (at - 1 if at <= hi < end else hi + by * (hi >= end))
        return (lo, hi) if lo <= hi else None

    def text(self, formula, own="", grow=False):
        mine = lambda s: (s[:-1].strip("'").replace("''", "'") if s else own).lower() == self.sheet.lower()
        limit = 1048576 if self.axis == "row" else 16384

        def cell(m):
            if not mine(m[1]):
                return m[0]
            a, b = (int(m[5]), int(m[9] or m[5])) if self.axis == "row" else (number(m[3]), number(m[7] or m[3]))
            to = self.span(min(a, b), max(a, b), grow and bool(m[9]))
            if not to or to[1] > limit:
                return "#REF!"
            one, two = ((m[3], to[0]), (m[7], to[1])) if self.axis == "row" else ((letter(to[0]), m[5]), (letter(to[1]), m[9]))
            return f"{m[1] or ''}{m[2]}{one[0]}{m[4]}{one[1]}" + (f":{m[6]}{two[0]}{m[8]}{two[1]}" if m[9] else "")

        def lines(m):
            if not mine(m[1]):
                return m[0]
            pair = (int(m[3]), int(m[5])) if self.axis == "row" else (number(m[3]), number(m[5]))
            to = self.span(*pair)
            name = str if self.axis == "row" else letter
            return "#REF!" if not to else f"{m[1] or ''}{m[2]}{name(to[0])}:{m[4]}{name(to[1])}"

        whole = ROWS if self.axis == "row" else COLS
        # A text inside a formula is no reference.
        return "".join(x if x.startswith('"') else whole.sub(lines, REF.sub(cell, x)) for x in re.split(r'("(?:[^"]|"")*")', formula))


def _places(book):
    """Everything that holds a formula or a reference: the thing, its field and the sheet it stands on."""
    for ws in book.worksheets:
        for c in list(getattr(ws, "_cells", {}).values()):
            v = getattr(c, "value", None)
            if isinstance(v, str) and v.startswith("="):
                yield c, "value", ws.title
            elif v is not None and hasattr(v, "text") and hasattr(v, "ref"):
                yield v, "text", ws.title
        for chart in getattr(ws, "_charts", []):
            for one in {id(x): x for x in [chart, *(getattr(chart, "_charts", None) or [])]}.values():
                for s in getattr(one, "ser", None) or []:
                    for part in ("tx", "cat", "val", "xVal", "yVal", "bubbleSize"):
                        source = getattr(s, part, None)
                        for kind in ("numRef", "strRef", "multiLvlStrRef"):
                            ref = getattr(source, kind, None)
                            if ref is not None and getattr(ref, "f", None):
                                yield ref, "f", ws.title
        for names in (getattr(ws, "defined_names", None) or {}).values():
            yield names, "attr_text", ws.title
    for name in (getattr(book, "defined_names", None) or {}).values():
        yield name, "attr_text", ""


def _frame(ws, move):
    """Widths, heights, merged cells, filters, tables and colored ranges stand on the sheet and move as well."""
    from openpyxl.formatting.formatting import ConditionalFormattingList
    from openpyxl.worksheet.cell_range import CellRange, MultiCellRange

    keep = lambda ref: " ".join(x for x in (move.text(p, ws.title) for p in str(ref).split()) if "#REF!" not in x)
    for r in list(ws.merged_cells.ranges):
        to = keep(r.coord)
        ws.merged_cells.ranges.remove(r)
        if to and ":" in to:
            new = CellRange(to)
            r.min_row, r.max_row, r.min_col, r.max_col = 1, 1048576, 1, 16384
            r.min_row, r.max_row, r.min_col, r.max_col = new.min_row, new.max_row, new.min_col, new.max_col
            ws.merged_cells.ranges.add(r)
    if ws.auto_filter.ref:
        ws.auto_filter.ref = keep(ws.auto_filter.ref) or None
    for t in ws.tables.values():
        t.ref = keep(t.ref) or t.ref
        if t.autoFilter is not None and t.autoFilter.ref:
            t.autoFilter.ref = keep(t.autoFilter.ref) or t.autoFilter.ref
    for v in ws.data_validations.dataValidation:
        to = keep(v.sqref)
        if to:
            v.sqref = MultiCellRange(to)
    rules = ConditionalFormattingList()
    for cf in list(ws.conditional_formatting):
        to = keep(cf.sqref)
        for rule in cf.rules if to else []:
            rule.formula = [move.text(str(f), ws.title) for f in rule.formula or []]
            rules.add(to, rule)
    ws.conditional_formatting = rules
    if move.axis == "row":
        old = dict(ws.row_dimensions)
        ws.row_dimensions.clear()
        for n, d in old.items():
            to = move.span(n, n)
            if to:
                d.index = to[0]
                ws.row_dimensions[to[0]] = d
    else:
        from copy import copy

        old = [(k, copy(d)) for k, d in ws.column_dimensions.items()]
        ws.column_dimensions.clear()
        for k, d in old:
            for n in range(d.min or number(k), min(d.max or number(k), (d.min or number(k)) + 60) + 1):
                to = move.span(n, n)
                if to:
                    one = copy(d)
                    one.index, one.min, one.max = letter(to[0]), to[0], to[0]
                    ws.column_dimensions[letter(to[0])] = one


TERM = re.compile(r"([+-]?)((?:'(?:[^']|'')+'|[^\W\d][\w.]*)!)?\$?([A-Z]{1,3})\$?(\d+)")


def chain(formula, own, move):
    """=B2+B3-B4-B5-B6 names every row. A new one behind the last of its kind is named as well."""
    if move.by < 1 or move.axis != "row" or not re.fullmatch(rf"=(?:{TERM.pattern}){{3,}}", formula):
        return ""
    terms = [(m[1] or "+", m[2] or "", m[3], int(m[4])) for m in TERM.finditer(formula)]
    if len({t[1:3] for t in terms}) > 1 or (terms[0][1][:-1].strip("'").replace("''", "'") or own).lower() != move.sheet.lower():
        return ""
    last = next((i for i, t in enumerate(terms) if t[3] == move.at - 1), -1)
    if last < 1 or terms[last - 1][0] != terms[last][0] or terms[last - 1][3] != move.at - 2 or any(t[3] == move.at for t in terms):
        return ""
    sign, sheet, col, _ = terms[last]
    out = [f"{t[0]}{t[1]}{t[2]}{t[3] + move.by * (t[3] >= move.at)}" for t in terms]
    out[last] += "".join(f"{sign}{sheet}{col}{move.at + i}" for i in range(move.by))
    return "=" + "".join(out).lstrip("+")


def shift(ws, axis, at, by):
    book = ws.parent
    for o in _open:
        if o["book"] is book:
            step = Move(ws.title, axis, at, by)
            o["now"], o["grown"] = step.text(o["now"], o["own"]), step.text(o["grown"], o["own"])
            if o["ws"] is ws and o["axis"] == axis:
                o["at"] = step.span(o["at"], o["at"])
                o["at"] = o["at"] and o["at"][0]
    fresh, starts = [], False
    for thing, field, own in _places(book):
        old = getattr(thing, field)
        move = Move(ws.title, axis, at, by)
        new = move.text(old, own)
        starts = starts or by > 0 and any(at == (int(m[5]) if axis == "row" else number(m[3])) and m[9] and ((m[1] or own + "!")[:-1].strip("'").lower() == ws.title.lower()) for m in REF.finditer(old))
        named = chain(old, own, move)
        if move.ends or named:
            fresh.append({"thing": thing, "field": field, "now": new, "grown": named or Move(ws.title, axis, at, by).text(old, own, True), "own": own, "book": book, "ws": ws, "axis": axis, "at": at, "by": by})
        if new != old:
            setattr(thing, field, new)
            if field == "value":
                _moved.append((own, thing, new))
    # A new row between two sums can belong to either of them.
    if not starts:
        _open.extend(o for o in fresh if o["grown"] != o["now"])
    try:
        _frame(ws, Move(ws.title, axis, at, by))
    except Exception:
        pass


def settle(book):
    """A number in a new row right below a sum belongs to the sum, as in Excel when somebody types it there."""
    for o in [o for o in _open if o["book"] is book]:
        _open.remove(o)
        if not o["at"] or getattr(o["thing"], o["field"], None) != o["now"]:
            continue
        ws, lines = o["ws"], range(o["at"], o["at"] + o["by"])
        known = {m[0] for m in REF.finditer(o["now"])}
        ranges = [m for m in REF.finditer(o["grown"]) if m[0] not in known]
        across = {n for m in ranges for n in (range(number(m[3]), number(m[7] or m[3]) + 1) if o["axis"] == "row" else range(int(m[5]), int(m[9] or m[5]) + 1))}
        cells = [ws._cells.get((i, n) if o["axis"] == "row" else (n, i)) for i in lines for n in across]
        chart = o["field"] == "f"
        if len(across) > 200 or not cells or any(c is None or isinstance(c.value, bool) or not isinstance(c.value, (int, float, str) if chart else (int, float)) for c in cells) or any(isinstance(c.value, str) and re.match(r"\W*(?:grand |sub)?-?(?:totals?|sum)\b", c.value, re.I) for c in ws[o["at"]] if o["axis"] == "row"):
            continue
        setattr(o["thing"], o["field"], o["grown"])
        if not chart:
            _moved.append((o["own"], o["thing"], o["grown"]))


def renamed(book, old, new):
    """A sheet got another name. Excel writes it into every formula, openpyxl into none, and each of them then showed #REF!."""
    one = re.compile(r"(?<![\w.'\]!:])(?:" + re.escape("'" + old.replace("'", "''") + "'") + "|" + re.escape(old) + r")!", re.I)
    name = "'" + new.replace("'", "''") + "'!"
    change = lambda f: "".join(x if x.startswith('"') else one.sub(lambda m: name, x) for x in re.split(r'("(?:[^"]|"")*")', f))
    rules = [(rule, "formula", ws.title) for ws in book.worksheets for group in ws.conditional_formatting for rule in group.rules if rule.formula]
    lists = [(d, field, ws.title) for ws in book.worksheets for d in getattr(ws.data_validations, "dataValidation", []) for field in ("formula1", "formula2")]
    for thing, field, _ in [*_places(book), *rules, *lists]:
        now = getattr(thing, field, None)
        if isinstance(now, list):
            setattr(thing, field, [change(str(f)) for f in now])
        elif isinstance(now, str) and "!" in now:
            setattr(thing, field, change(now))


NAMES = {"red": "FF0000", "green": "008000", "blue": "0000FF", "white": "FFFFFF", "black": "000000", "yellow": "FFFF00", "orange": "FFA500", "gray": "808080", "grey": "808080", "purple": "800080", "lightblue": "ADD8E6", "lightgray": "D3D3D3", "lightgrey": "D3D3D3", "lightgreen": "90EE90", "darkblue": "00008B", "darkgreen": "006400", "navy": "000080", "gold": "FFD700"}


def color(value):
    if not isinstance(value, str):
        return value
    v = value.strip().lstrip("#")
    if re.fullmatch(r"[0-9A-Fa-f]{3}", v) and value.strip().startswith("#"):
        v = "".join(c * 2 for c in v)
    return NAMES.get(v.lower().replace(" ", ""), v)


def styled(kind, value):
    """What {"bold": True} means as the font, fill, border or alignment of a cell."""
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Protection, Side

    if kind == "_fills" and isinstance(value, PatternFill) and not value.fill_type and (value.fgColor.type != "rgb" or value.fgColor.rgb != "00000000"):
        # A color without a pattern is no color at all in Excel.
        return PatternFill("solid", fgColor=value.fgColor, bgColor=value.bgColor)
    if kind == "_fills" and isinstance(value, str) and re.fullmatch(r"[0-9A-Fa-f]{6}", color(value)):
        return PatternFill("solid", fgColor=color(value))
    if value is None:
        # "cell.fill = header if r == 1 else None": no fill of its own.
        plain = {"_fonts": Font, "_fills": PatternFill, "_borders": Border, "_alignments": Alignment, "_protections": Protection}.get(kind)
        return plain() if plain else value
    if not isinstance(value, dict):
        return value
    pick = lambda allowed, d: {allowed[k]: v for k, v in ((str(k).lower().replace("-", "").replace("_", ""), v) for k, v in d.items()) if k in allowed}
    if kind == "_fonts":
        d = pick({**{k: k for k in ("name", "size", "bold", "italic", "strike", "color", "underline")}, "sz": "size", "b": "bold", "i": "italic", "u": "underline", "fontname": "name", "fontsize": "size"}, value)
        if isinstance(d.get("underline"), bool):
            d["underline"] = "single" if d["underline"] else None
        return Font(**d)
    if kind == "_fills":
        d = pick({"startcolor": "c", "fgcolor": "c", "color": "c", "bgcolor": "c", "endcolor": "e", "filltype": "t", "patterntype": "t"}, value)
        c = d.get("c") or d.get("e")
        c = c.get("rgb") if isinstance(c, dict) else c
        return PatternFill(d.get("t") or "solid", fgColor=color(c)) if c else PatternFill()
    if kind == "_borders":
        side = lambda s: Side(style=s.get("style") or s.get("border_style") or "thin", color=color(s.get("color")) if s.get("color") else None) if isinstance(s, dict) else Side(style=s) if isinstance(s, str) else s
        if "style" in value:
            value = {k: value for k in ("left", "right", "top", "bottom")}
        return Border(**{k: side(v) for k, v in value.items() if k in ("left", "right", "top", "bottom") and v})
    if kind == "_alignments":
        return Alignment(**pick({"horizontal": "horizontal", "vertical": "vertical", "wraptext": "wrap_text", "indent": "indent", "textrotation": "text_rotation", "shrinktofit": "shrink_to_fit"}, value))
    return Protection(**pick({"locked": "locked", "hidden": "hidden"}, value)) if kind == "_protections" else value


class Cells(tuple):
    """ws["A1:F1"]: a tuple of cells as always, and what is said of all of them holds for all of them."""

    def _all(self):
        for x in self:
            if isinstance(x, tuple):
                yield from Cells._all(x)
            else:
                yield x

    @property
    def value(self):
        out = [[c.value for c in x] if isinstance(x, tuple) else x.value for x in self]
        return [x[0] for x in out] if all(isinstance(x, list) and len(x) == 1 for x in out) else out

    @property
    def row(self):
        """"for row in ws.iter_rows(): ws.cell(row=row.row_number, column=3)" asks for the number of this row."""
        rows = {c.row for c in self._all()}
        if len(rows) != 1:
            raise AttributeError("this range has more than one row: use cell.row of one of its cells")
        return rows.pop()

    row_number = row_index = row

    def __setattr__(self, name, value):
        # "for row in ws.iter_rows(): row.height = 25" means the height of these rows, and a width the one of the columns.
        if name in ("height", "width"):
            for c in self._all():
                if name == "height":
                    c.parent.row_dimensions[c.row].height = value
                else:
                    c.parent.column_dimensions[c.column_letter].width = value
            return
        if name not in ("font", "fill", "border", "alignment", "number_format", "protection", "style", "value"):
            raise AttributeError(f"a range of cells has no '{name}'")
        for c in self._all():
            setattr(c, name, value)


def _free(ws, own):
    """The last row that holds something, where "own" is the last one that append() wrote."""
    last, low = own, ws._current_row
    for (r, _), c in ws._cells.items():
        if r > last and c.value is not None:
            last = r
    # One coloured line right below the last row is a line between two parts, and it stays free.
    if low == last + 1 and last and sum(1 for (r, _), c in ws._cells.items() if r == low and c.has_style and c.fill.fill_type) > 1:
        return low
    return last


def _emptied(source):
    """The lines that write value=None into a cell. openpyxl takes None there for "no value given" and leaves the cell as it is, without a word."""
    import ast

    try:
        calls = [x for x in ast.walk(ast.parse(source)) if isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute) and x.func.attr == "cell"]
    except (SyntaxError, ValueError, RecursionError):
        return set()
    none = lambda v: isinstance(v, ast.Constant) and v.value is None
    return {n for x in calls if (len(x.args) > 2 and none(x.args[2])) or any(k.arg == "value" and none(k.value) for k in x.keywords) for n in range(x.lineno, (x.end_lineno or x.lineno) + 1)}


def ready(moving=True, emptied=()):
    import sys

    from openpyxl.cell.cell import Cell
    from openpyxl.chart._chart import ChartBase
    from openpyxl.chart.bar_chart import BarChart
    from openpyxl.chart.series import SeriesLabel
    from openpyxl.styles.colors import RGB
    from openpyxl.styles.styleable import StyleDescriptor
    from openpyxl.utils import column_index_from_string
    from openpyxl.workbook.workbook import Workbook
    from openpyxl.worksheet.worksheet import Worksheet

    def wrap(owner, name, made):
        real = getattr(owner, name)
        new = made(real)
        new.__name__, new.__doc__ = real.__name__, real.__doc__
        setattr(owner, name, new)

    if moving:
        from openpyxl.workbook.child import _WorkbookChild

        title = _WorkbookChild.title

        def naming(self, value):
            old = title.fget(self)
            title.fset(self, value)
            try:
                if old and old != self.title and any(ws is self for ws in self.parent.worksheets):
                    renamed(self.parent, old, self.title)
            except Exception:
                pass

        _WorkbookChild.title = property(title.fget, naming, doc=title.__doc__)
        # ws.name = "Data" is how Excel's own scripts say it. Here it changed nothing, and nothing said so.
        Worksheet.name = property(lambda self: self.title, lambda self, value: setattr(self, "title", value))

        def mover(axis, sign):
            def made(real):
                def move(self, idx=None, amount=1, **said):
                    # "insert_cols(col="E", shifts=1)" and a letter for the column say clearly what is meant.
                    for k in list(said):
                        if idx is None and k in ("col", "column", "row", "index", "idx", "before", "position"):
                            idx = said.pop(k)
                        elif amount == 1 and k in ("count", "n", "num", "number", "shift", "shifts", "cols", "columns", "rows", "how_many"):
                            amount = said.pop(k)
                    # "insert_cols(2, title="Date")": the new column and its heading in one.
                    title = next((said.pop(k) for k in list(said) if k in ("title", "header", "heading", "name", "value")), None) if axis == "column" and sign > 0 and len(said) == 1 else None
                    if axis == "column" and isinstance(idx, str) and idx.isalpha():
                        idx = column_index_from_string(idx)
                    if said or idx is None:
                        raise TypeError(f"{real.__name__}() is called as {real.__name__}(place, amount), such as {real.__name__}(3, 1)")
                    out = real(self, idx, amount)
                    if amount > 0 and self.parent is not None:
                        shift(self, axis, idx, sign * amount)
                    if isinstance(title, str) and title:
                        first = next((r for r in range(1, min(self.max_row, 20) + 1) if sum(c.value is not None for c in self[r]) > 1), 1)
                        self.cell(first, idx).value = title
                    return out
                return move
            return made

        for name, axis, sign in (("insert_rows", "row", 1), ("insert_cols", "column", 1), ("delete_rows", "row", -1), ("delete_cols", "column", -1)):
            wrap(Worksheet, name, mover(axis, sign))

    def widths(ws):
        """ws.column_dimensions["Price (USD)"].width: the column with this heading. A name that is no column made the whole workbook impossible to save."""
        from openpyxl.utils import get_column_letter

        own = ws.column_dimensions
        for key in [k for k in own if not (isinstance(k, str) and re.fullmatch(r"[A-Z]{1,3}", k))]:
            one, want = own.pop(key), " ".join(str(key).split()).lower()
            at = next((c.column for row in ws.iter_rows(max_row=min(ws.max_row, 10)) for c in row if c.value is not None and " ".join(str(c.value).split()).lower() == want), int(want) if want.isdigit() and 0 < int(want) < 16385 else 0)
            if at and one.width and get_column_letter(at) not in own:
                own[get_column_letter(at)].width = one.width

    def saving(real):
        def save(self, filename):
            try:
                for ws in self.worksheets:
                    widths(ws)
            except Exception:
                pass
            try:
                settle(self)
                # Without this Excel draws a chart of this version of openpyxl without its axes.
                for ws in self.worksheets:
                    for chart in getattr(ws, "_charts", []):
                        for axis in ("x_axis", "y_axis"):
                            a = getattr(chart, axis, None)
                            if a is not None and a.delete is None:
                                a.delete = False
            except Exception:
                pass
            filename = _own_copy(filename)
            out = real(self, filename)
            _saved.append(self)
            return out
        return save

    wrap(Workbook, "save", saving)

    def removing(real):
        def remove(self, worksheet):
            if len(_gone) < 20 and getattr(worksheet, "_cells", None):
                rows = {}
                for (r, _), c in worksheet._cells.items():
                    if c.value is not None:
                        rows.setdefault(r, set()).add(c.value)
                _gone.append((self, worksheet.title, rows, _line()))
            return real(self, worksheet)
        return remove

    wrap(Workbook, "remove", removing)

    # A script that saved to the path of the upload and opened that path again went on with the original, and its next save threw the work before away (issue 225).
    def opening(real):
        def load_workbook(filename, *a, **k):
            if _beside and isinstance(filename, (str, os.PathLike)) and os.path.abspath(sys._getframe(1).f_code.co_filename) == (os.path.abspath(sys.argv[0]) if sys.argv else ""):
                filename = _beside.get(os.path.normcase(os.path.abspath(os.fspath(filename))), filename)
            return real(filename, *a, **k)
        return load_workbook

    wrap(sys.modules["openpyxl"], "load_workbook", opening)

    # append() writes below the lowest cell that was ever touched, also when that one only got a border. Rows that were
    # made pretty first pushed the numbers down, and the next lines of the script then wrote over them.
    def adding_rows(real):
        def append(self, iterable):
            try:
                was, own = self._current_row, getattr(self, "_fc_row", 0)
                if was > own and len(self._cells) < 200000:
                    free = _free(self, own)
                    if free < was:
                        self._current_row = free
                        _lifted[self.title] = _lifted.get(self.title, (free + 1, was + 1))
                # What lands inside of a merged title is gone in the saved file.
                if self.merged_cells.ranges and isinstance(iterable, (list, tuple)):
                    put = [c for c, v in enumerate(iterable, 1) if v not in (None, "")]
                    for m in sorted(self.merged_cells.ranges, key=lambda m: m.min_row):
                        if m.min_row <= self._current_row + 1 <= m.max_row and any(m.min_col <= c <= m.max_col for c in put):
                            self._current_row = m.max_row
            except Exception:
                pass
            out = real(self, iterable)
            self._fc_row = self._current_row
            return out
        return append

    # A cell that the script filled itself and fills again with something else.
    def binding(real):
        def bind(self, value):
            old = self._value
            real(self, value)
            try:
                if old is None:
                    if value not in (None, "") and len(_put) < 300000:
                        _put.add((id(self.parent), self.row, self.column))
                elif old != value and value not in (None, "") and len(_over) < 5000 and (id(self.parent), self.row, self.column) in _put:
                    _over.append((self.parent, self.row, self.column, old, _line()))
            except Exception:
                pass
        return bind

    def lettered(real):
        def cell(self, row, column, *value, **more):
            # column="H" says what is meant. It was a TypeError in each second run of one job (issue 379).
            if isinstance(column, str) and re.fullmatch(r"[A-Za-z]{1,3}|\d{1,5}", column):
                column = int(column) if column.isdigit() else column_index_from_string(column.upper())
            return real(self, row, column, *value, **more)
        return cell

    wrap(Worksheet, "cell", lettered)
    # get_column_letter("A") is asked with the letter that cell.column_letter gave.
    from openpyxl import utils

    plainly = utils.get_column_letter
    utils.get_column_letter = utils.cell.get_column_letter = lambda col_idx: col_idx.upper() if isinstance(col_idx, str) and re.fullmatch(r"[A-Za-z]{1,3}", col_idx) else plainly(col_idx)
    if emptied:
        def clearing(real):
            def cell(self, row, column, *value, **more):
                out = real(self, row, column, *value, **more)
                if (value or more) and (value[0] if value else more.get("value")) is None and isinstance(out, Cell) and out.value is not None and _line() in emptied:
                    out.value = None
                return out
            return cell

        wrap(Worksheet, "cell", clearing)
    def beginning(real):
        def init(self, *rest, **more):
            real(self, *rest, **more)
            # A workbook that the script itself begins. load_workbook and pandas make theirs the same way.
            at = sys._getframe(1)
            if len(_own) < 20 and sys.argv and os.path.abspath(at.f_code.co_filename) == os.path.abspath(sys.argv[0]):
                _own.append((self, at.f_lineno))
        return init

    wrap(Workbook, "__init__", beginning)
    wrap(Cell, "_bind_value", binding)
    wrap(Worksheet, "append", adding_rows)
    wrap(StyleDescriptor, "__set__", lambda real: lambda self, instance, value: real(self, instance, styled(self.collection, value)))
    wrap(RGB, "__set__", lambda real: lambda self, instance, value: real(self, instance, color(value)))

    def getting(real):
        def item(self, key):
            # "ws[cell]" with a cell that the loop has in its hand is this cell.
            if isinstance(key, Cell) and key.parent is self:
                return key
            out = real(self, key)
            return Cells(Cells(x) if isinstance(x, tuple) else x for x in out) if isinstance(out, tuple) else out
        return item

    wrap(Worksheet, "__getitem__", getting)

    def going(real):
        def walk(self, *rest, **more):
            out = real(self, *rest, **more)
            return out if more.get("values_only") or len(rest) > 4 and rest[4] else (Cells(x) for x in out)
        return walk

    wrap(Worksheet, "iter_rows", going)
    wrap(Worksheet, "iter_cols", going)

    def adding(real):
        def add_data(self, data, from_rows=False, titles_from_data=False, **more):
            before = len(self.series)
            name = more.pop("title", None) or more.pop("titles", None)
            real(self, data, from_rows=from_rows, titles_from_data=titles_from_data, **more)
            names = [name] if isinstance(name, str) else list(name or [])
            for s, n in zip(self.series[before:], names):
                s.tx = SeriesLabel(v=str(n))
        return add_data

    wrap(ChartBase, "add_data", adding)
    plain = BarChart.__setattr__

    def setting(self, name, value):
        if name in ("type", "barDir") and isinstance(value, str) and value not in ("col", "bar"):
            low = value.lower().replace("_", "").replace(" ", "")
            if re.match(r"col|bar", low):
                if "stacked" in low:
                    plain(self, "grouping", "percentStacked" if "percent" in low or "100" in low else "stacked")
                    plain(self, "overlap", 100)
                value = "col" if low.startswith("col") else "bar"
        plain(self, name, value)

    BarChart.__setattr__ = setting


def watch(source=""):
    """openpyxl is only touched when the script itself loads it. A script that moves the formulas on its own keeps doing that."""
    import importlib.abc
    import importlib.util
    import sys

    class Finder(importlib.abc.MetaPathFinder):
        def find_spec(self, name, path, target=None):
            if name != "openpyxl":
                return None
            sys.meta_path.remove(self)
            spec = importlib.util.find_spec(name)
            if spec and spec.loader:
                run = spec.loader.exec_module

                def exec_module(module):
                    run(module)
                    try:
                        ready(not re.search(r"\bTranslator\b|translate_formula|\binsert_rows\b[\s\S]*\bre\.sub\(|\binsert_cols\b[\s\S]*\bre\.sub\(", source), _emptied(source) if ".cell(" in source and "None" in source else ())
                    except Exception:
                        pass

                spec.loader.exec_module = exec_module
            return spec

    sys.meta_path.insert(0, Finder())


def _line():
    """The line of the script that is at work."""
    import sys

    own, f = os.path.abspath(sys.argv[0]) if sys.argv else "", sys._getframe(2)
    while f and os.path.abspath(f.f_code.co_filename) != own:
        f = f.f_back
    return f.f_lineno if f else 0


def beside(source, scope):
    """ws.cell(row=r, column=7).value  # Week to Date Sales Quantity: the script says itself which column it means, and that heading stands in column 6. Nine columns were
    read one too far that way, without any error (issue 225)."""
    from openpyxl.worksheet.worksheet import Worksheet

    # Where columns move, the heading stands elsewhere at the end than when it was read.
    if re.search(r"\b(?:insert_cols|delete_cols|move_range)\b", source):
        return []
    flat = lambda v: re.sub(r"[\W_]+", " ", str(v)).strip().lower()
    asked = {}
    for n, line in enumerate(source.split("\n"), 1):
        m = re.search(r"\b(\w+)\.cell\([^()#]*(?:column\s*=\s*|,\s*)(\d+)\s*\)\.value\b(?!\s*=[^=])[^#\"']*#\s*(\S.*)$", line)
        if m and isinstance(scope.get(m[1]), Worksheet):
            asked.setdefault(m[1], []).append((n, int(m[2]), flat(re.sub(r"\(.*?\)", " ", m[3]))))
    out = []
    for name, rows in asked.items():
        ws, best = scope[name], []
        for row in ws.iter_rows(min_row=1, max_row=min(ws.max_row, 12)):
            heads = {}
            for c in row:
                if isinstance(c.value, str) and len(flat(c.value)) > 2:
                    heads.setdefault(flat(c.value), []).append(c)
            hits = [(n, col, heads[t][0]) for n, col, said in rows for t in [re.sub(r" col(?:umn)?$", "", said)] if len(heads.get(t, ())) == 1]
            best = max(best, hits, key=len)
        wrong = [x for x in best if x[1] != x[2].column]
        if len(wrong) > 1:
            out.append(f'Look again at the columns of "{ws.title}": ' + ", ".join(f'line {n} reads column {col}, but "{str(c.value)[:40]}" is column {c.column} ({c.column_letter})' for n, col, c in wrong[:10]) + (f" and {len(wrong) - 10} more" if len(wrong) > 10 else "") + ".")
    return out


def _own_copy(name):
    """The path of an uploaded workbook was taken over into save(). That copy is write-protected, so a whole script of 40 seconds failed at its last line, in a third of the runs (issue 225)."""
    try:
        full, sent = os.path.normcase(os.path.abspath(os.fspath(name))), os.path.normcase(os.sep + os.path.join("attachments", "v1") + os.sep)
        if sent not in full or sent in os.path.normcase(os.path.join(os.getcwd(), "")):
            return name
        here = os.path.basename(os.fspath(name))
        print(f"Saved as {here} in the project folder, because the uploaded file itself always stays as it is. Open {here} for the next changes.")
        _beside[full] = os.path.join(os.getcwd(), here)
        return _beside[full]
    except TypeError:
        return name


def lost():
    """Workbook().create_sheet("Sales") makes the sheet in a workbook of its own. The script saved the one that it had opened, seven times, and wondered that nothing came (issue 225)."""
    out = []
    for book, line in _own:
        names = [f'"{ws.title}"' for ws in book.worksheets if getattr(ws, "_cells", None)]
        if names and _saved and not any(book is b for b in _saved):
            out.append(f"{', '.join(names[:6])} (line {line})")
    return f"Not saved: what the script wrote into the sheet {' and '.join(out[:6])} stands in another workbook, which Workbook() made there and which was never saved. Make such a sheet in the workbook that the script opens and saves: wb.create_sheet(\"Name\"), and not Workbook().create_sheet(\"Name\")." if out else ""


def emptied():
    """wb.remove(ws) and create_sheet("Data") for "rename it to Data": 936 rows were gone, seven times in one job, and nothing said so (issue 225)."""
    for book, title, rows, line in _gone:
        names = [ws.title for ws in book.worksheets]
        if len(rows) < 5 or title in names or not any(book is b for b in _saved):
            continue
        there = {c.value for ws in book.worksheets for c in getattr(ws, "_cells", {}).values() if c.value is not None}
        few = [rows[r] for r in sorted(rows)[1 :: max(1, len(rows) // 12)]]
        if sum(len(v & there) * 2 >= len(v) for v in few) * 3 < len(few):
            return f'Gone: line {line} removed the sheet "{title}", and its {len(rows)} rows stand nowhere in the saved workbook. If the request only wants another name for it, open the file with these rows again and write wb["{title}"].title = "New name". Then they stay.'
    return ""


def _again(ws, here, flat):
    """A table for each store and brand whose row number went up once for each store: seven of eight brands were written over by the next one, and nobody noticed (issue 225)."""
    rows, times = {}, {}
    for own, r, c, old, line in _over:
        if own is ws and not str(old).startswith("="):
            times[(r, c, line)] = times.get((r, c, line), 0) + 1
            rows.setdefault(r, []).append((c, old, line))
    text = lambda r: [(c, old, line) for c, old, line in rows[r] if isinstance(old, str) and flat(old) and flat(old) not in here]
    loop = {r: t for r in rows for t in [[x for x in text(r) if times[(r, x[0], x[2])] > 1]] if t and len({c for c, _, _ in rows[r]}) > 1}
    if len(loop) > 2:
        r = min(loop)
        c, old, line = loop[r][0]
        return f'Written over: line {line} writes into the same row again and again. Row {r} of the sheet "{ws.title}" held "{str(old)[:40]}" and now holds "{str(ws.cell(r, c).value)[:40]}", and so it is in {len(loop)} rows, so most of the table is gone. Let the row number go up by one after every row that is written, inside the innermost loop, and run the whole script again.'
    for r in sorted(rows):
        t, now = text(r), [str(x.value) for x in ws[r] if isinstance(x.value, str)]
        total = next((x for x in now if re.match(r"\W*(?:grand |sub)?(?:total|sum)\b", x, re.I)), "")
        if t and total and len({c for c, _, _ in rows[r]}) > 2:
            return f'Written over: the row "{total[:40]}" stands in row {r} of the sheet "{ws.title}", where "{str(t[0][1])[:40]}" and its numbers had been, so that row is missing now. Write the total one row further down (ws.max_row + 1) and run the whole script again.'
    return ""


def covered():
    """A summary that was written from row 1 on, over the headings and the first rows of the table that the script had put there."""
    from openpyxl.utils import get_column_letter

    flat = lambda v: re.sub(r"\W+", "", str(v)).lower()
    out = []
    for ws in dict.fromkeys(o[0] for o in _over):
        if not any(ws.parent is b for b in _saved):
            continue
        left = {flat(c.value) for s in ws.parent.worksheets for row in s.iter_rows() for c in row if c.value is not None}
        first = {}
        for own, r, c, old, line in _over:
            if own is ws and not (isinstance(old, str) and old.startswith("=")):
                first.setdefault((r, c), (old, line))
        # What still stands somewhere was moved, and "elm" that became "Elm" was only cleaned.
        gone = {at: x for at, x in first.items() if flat(x[0]) and flat(x[0]) not in left}
        top = min((r for i, r, c in _put if i == id(ws)), default=0)
        heads = [at for at, x in gone.items() if at[0] == top and isinstance(x[0], str)]
        # The headings went into row 1 with append(), and then the first row of the data was written into row 1 as well.
        number = lambda v: isinstance(v, (int, float)) or str(v).startswith("=")
        here = {flat(c.value) for row in ws.iter_rows() for c in row if c.value is not None}
        lost = _again(ws, here, flat)
        if lost:
            out.append(lost)
            continue
        names = [at for at, x in first.items() if at[0] == top and isinstance(x[0], str) and flat(x[0]) and flat(x[0]) not in here]
        data = len(names) > 2 and sum(number(ws.cell(*at).value) for at in names) > 1 and any(number(ws.cell(top + 1, c).value) for _, c in names) and not {r for r, _ in gone} - {top}
        if data:
            gone = {at: first[at] for at in names}
        if not data and (len(gone) < 4 or len(heads) < 2 or len({r for r, _ in gone}) < 2 or len({c for _, c in gone}) < 2):
            continue
        some = [f'{get_column_letter(c)}{r} was "{str(gone[(r, c)][0])[:30]}" and is "{str(ws.cell(r, c).value)[:30]}"' for r, c in sorted(gone)[:4]]
        line = min(x[1] for x in gone.values() if x[1]) if any(x[1] for x in gone.values()) else 0
        begin = f"Written over: {'line ' + str(line) if line else 'the script'} writes into cells of the sheet \"{ws.title}\" that this script had filled before, so {len(gone)} values are gone: {', '.join(some)}. "
        if data:
            out.append(begin + f"These were the headings in row {top}, and the first row of the data took their place. Let the data begin in row {top + 1} and run the whole script again.")
            continue
        out.append(begin + "Two tables lie over each other there. Let the second one begin below the first (start = ws.max_row + 2, then row=start + i) or on a sheet of its own, and run the whole script again.")
    return out[:2]


def report():
    """What follows a new row by itself is said once, so that nobody corrects it a second time."""
    last = {}
    for own, cell, text in _moved:
        if cell.value == text and any(cell.parent.parent is b for b in _saved):
            last[(own, cell.coordinate)] = text
    up = [f"{name}: row {a} on, not row {b}" for name, (a, b) in list(_lifted.items())[:4]]
    said = []
    try:
        said = covered() if len(_over) > 2 else []
    except Exception:
        pass
    said += ["append() went on right below the last filled row, and not below cells that only have a format (" + "; ".join(up) + ")."] if up and _saved else []
    try:
        said += [x for x in (lost(), emptied()) if x]
    except Exception:
        pass
    if not last:
        return said
    shown = [f"{own}!{at} is {text}" for (own, at), text in list(last.items())[:8]]
    return said + ["The formulas moved along with the rows and columns, as in Excel, so do not change them again: " + ", ".join(shown) + (f" and {len(last) - 8} more" if len(last) > 8 else "") + "."]
