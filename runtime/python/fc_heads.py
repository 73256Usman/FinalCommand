"""Where the names of a table stand, and which column is which number. A sheet with a date above its table cost 11 scripts of one job, and nine others
went wrong over row[18] in a row of 18 cells, row.column and get_column_letter("A") (issue 225)."""
import re
import sys


_crashed = []


def _frames(scope):
    for name, value in list(scope.items())[:400]:
        if name.startswith("_"):
            continue
        kind = type(value).__name__
        if kind == "DataFrame":
            yield name, value
        elif isinstance(value, dict) and 0 < len(value) < 40:
            for k, v in list(value.items()):
                if type(v).__name__ == "DataFrame":
                    yield f"{name}[{k!r}]", v


def _words(row):
    return ["" if c is None or c != c else " ".join(str(c).split()) for c in row]


def _code(script):
    """The script without its comments and texts. "# read it with header=2" stood above a line that did not, and the note said that header=2 does not fit."""
    import io
    import tokenize

    lines, spans = script.splitlines(True), []
    try:
        for t in tokenize.generate_tokens(io.StringIO(script).readline):
            if tokenize.tok_name[t.type] in ("COMMENT", "STRING", "FSTRING_MIDDLE") and t.start[0] == t.end[0]:
                spans.append((t.start[0] - 1, t.start[1], t.end[1]))
    except (tokenize.TokenError, SyntaxError):
        pass
    for n, a, b in reversed(spans):
        lines[n] = lines[n][:a] + " " * (b - a) + lines[n][b:]
    return "".join(lines)


def heads(scope, script=""):
    """Tables whose names are no names: a date or a number of the first row stands for them, and the real ones come below. Or the script took one header= for all sheets."""
    script = _code(script)
    out, given = [], re.search(r"\bheader\s*=\s*([1-9])\b", script)
    # t = sheets["Stock"].iloc[1:].reset_index(drop=True): its rows are counted anew, so only the sheet itself tells the number.
    cut = re.search(r"\.iloc\[\s*\d+\s*:", script) and "reset_index" in script
    if re.search(r"\bheader\s*=\s*(?:None|\[)|\bnames\s*=|\.columns\s*=|\.T\b|pivot|unstack|crosstab", script):
        return out
    for name, table in _frames(scope):
        cols = list(table.columns)
        odd = [c for c in cols if not isinstance(c, str) or c.startswith("Unnamed:") or re.fullmatch(r"-?[\d.,:\s-]+", c)]
        if len(cols) < 2 or len(odd) * 3 < len(cols) or cols == list(range(len(cols))):
            continue
        if given:
            if len(table) < 30 and len(odd) * 2 > len(cols):
                out.append(f"header={given[1]} does not fit to {name}: its names would be {[str(c) for c in cols][:8]}, and these are values. Each sheet has its names in a row of its own, so read each one alone with the header= that is right for it, such as header=0 when they stand in the first row.")
            continue
        if cut and not name.endswith("]") or type(table.index).__name__ != "RangeIndex" or not len(table) or table.index[0] != 0:
            continue
        rows = [_words(table.iloc[i].tolist()) for i in range(min(len(table), 12))]
        full = max(sum(map(bool, r)) for r in rows)
        for i, row in enumerate(rows[:-1]):
            words = [c for c in row if c and not re.fullmatch(r"-?[\d.,:\s-]+", c)]
            if len(words) >= max(2, full * 0.6) and len(set(words)) == sum(map(bool, row)) and any(re.fullmatch(r"-?[\d.,]+", c) for c in rows[i + 1]):
                out.append(f"The names of the columns of {name} stand in row {i + 2} of the sheet and not in the first one: {[c for c in row if c][:30]}. Read THIS sheet with header={i + 1}. Another sheet of the file may have its names in another row.")
                break
    return out[:4]


def report(scope, script):
    """At the end of a script that went well. Behind an error the same stands already."""
    return [] if _crashed else heads(scope, script)


def _named(row, scope):
    """The headings of the sheet that a row comes from, each with its number."""
    for value in list(scope.values())[:400]:
        if type(value).__name__ in ("Worksheet", "ReadOnlyWorksheet") and value.max_column == len(row):
            for line in value.iter_rows(min_row=1, max_row=8, values_only=True):
                words = [c for c in line if isinstance(c, str) and c.strip()]
                if len(words) > 2 and len(words) * 2 > len(line):
                    return ", ".join(f"[{i}] {' '.join(str(c).split())[:30]}" for i, c in enumerate(line) if c is not None)
    return ""


def hint(error, line, scope):
    said = str(error)
    _crashed.append(said)
    if isinstance(error, IndexError) and re.search(r"(?:tuple|list) index out of range", said):
        for name, n in re.findall(r"(?<![\w.])([A-Za-z_]\w*)\[(\d+)\]", line):
            row = scope.get(name)
            if isinstance(row, (tuple, list)) and row and int(n) >= len(row):
                names = _named(row, scope)
                return [f"  {name} has {len(row)} values: {name}[0] to {name}[{len(row) - 1}], so there is no {name}[{n}]." + (f" They are: {names}." if names else "") + " What is no column of the table, such as a share or a total, has to be worked out from the others."]
    if isinstance(error, AttributeError) and type(getattr(error, "obj", None)).__name__ == "Cells":
        return ["  This is a whole row of cells and not one cell. Write: for cell in row: cell.row and cell.column are numbers, cell.column_letter is the letter. len(row) is the number of its columns."]
    if isinstance(error, AttributeError) and type(getattr(error, "obj", None)).__name__ in ("Workbook", "Worksheet") and re.search(r"(?i)renam|^(?:set|change|update)_?(?:sheet_?)?(?:title|name)", error.name or ""):
        return ['  A sheet gets another name with ws.title = "New name", such as wb["Old name"].title = "New name". Its rows stay. Never remove it and make a new one for that: the new one is empty.']
    if isinstance(error, ValueError) and "column_letter" in line and re.match(r"invalid literal for int\(\) with base 10: '[A-Z]{1,3}'", said):
        return ["  cell.column_letter is a letter. The number of the column is cell.column."]
    if isinstance(error, KeyError) and re.match(r"['\"]?Worksheet .+ does not exist", said):
        import linecache
        import os

        # The script began again with the uploaded original, and the sheets of the step before were not there.
        script = "".join(linecache.getlines(sys.argv[0])) if sys.argv else ""
        for path in re.findall(r"[\"']([^\"'\n]*attachments[\\/]+v1[\\/][^\"'\n]+\.xls[xm])[\"']", script):
            own = re.split(r"[\\/]+", path)[-1]
            if os.path.isfile(own):
                return [f"  This script opened the uploaded original again. What the steps before made stands in {own} in the project folder: load_workbook({own!r})."]
    short = re.search(r"Passed header=.*but only (\d+) lines in file(?: \(sheet: (.+)\))?", said)
    if short:
        return [f"  {'The sheet ' + repr(short[2]) if short[2] else 'This sheet'} has only {short[1]} rows, so its names stand further up, most likely in the first row: header=0. Read each sheet alone with the header= that is right for it, and not all of them with the same one."]
    if isinstance(error, KeyError) and "pandas" in sys.modules:
        import linecache

        # The frame on this line is told by the names that it has. Here the sheets that were read with the number of another one.
        script = "".join(linecache.getlines(sys.argv[0])) if sys.argv else ""
        if re.search(r"\bheader\s*=\s*[1-9]\b", _code(script)):
            used = set(re.findall(r"[A-Za-z_]\w*", line))
            return ["  " + x for x in heads({k: v for k, v in scope.items() if k in used}, script)[:2]]
    return []
