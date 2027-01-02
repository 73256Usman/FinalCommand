"""Slips in a loop that give a result without any error: counting on top of numbers that mean something else,
and a value of the last round that is reported as the one that belongs to the best round."""
import ast
import re


def _name(node):
    return node.id if isinstance(node, ast.Name) else ""


def _number(node):
    return isinstance(node, ast.Constant) and type(node.value) in (int, float) and node.value != 0


def _bodies(tree):
    yield tree.body
    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            yield n.body


def _flat(body):
    """All statements of one level of a program, with those in ifs, tries and loops, but not in other functions."""
    for s in body:
        yield s
        if isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        for part in ("body", "orelse", "finalbody"):
            yield from _flat(getattr(s, part, []) or [])
        for h in getattr(s, "handlers", []) or []:
            yield from _flat(h.body)


def _counted(body, seen, scope):
    """prices = {"A": 265}, and later prices[x] += 1. The number of things now starts at 265."""
    full = {}
    for s in _flat(body):
        if isinstance(s, ast.Assign) and len(s.targets) == 1 and _name(s.targets[0]) and isinstance(s.value, ast.Dict):
            first = [(k, v) for k, v in zip(s.value.keys, s.value.values) if isinstance(k, ast.Constant) and _number(v)]
            if first and len(first) == len(s.value.values):
                full[s.targets[0].id] = (s, first)
    out = []
    for s in _flat(body):
        if not isinstance(s, (ast.For, ast.AsyncFor, ast.While)):
            continue
        for n in _flat(s.body):
            if isinstance(n, ast.AugAssign) and isinstance(n.op, ast.Add) and isinstance(n.target, ast.Subscript) and isinstance(n.value, ast.Constant) and n.value.value == 1 and _name(n.target.value) in full and n.lineno in seen:
                name = n.target.value.id
                made, first = full.pop(name)
                key, start = first[0]
                now = scope.get(name)
                now = now.get(key.value) if isinstance(now, dict) else None
                out.append(f"{name}[...] += 1 in line {n.lineno} counts on top of the numbers in line {made.lineno}: {key.value!r} began at {start.value}, not at 0" + (f", and is now {now}" if isinstance(now, (int, float)) and now != start.value else "") + f". If this should count how often something occurs, both the count and {name} are wrong now: count into a new dict that starts empty and leave {name} as it is. If the start value belongs to it, go on.")
    return out


def _uses(node):
    return {n.id for n in ast.walk(node) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}


def _sets(statement):
    return {n.id for n in ast.walk(statement) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}


def _last(body, seen):
    """when = row[0] in every round, "if n > most: most = n", and at the end both are reported together."""
    level, out = list(_flat(body)), []
    for loop in level:
        if not isinstance(loop, ast.For):
            continue
        every = {t.id: s for s in loop.body if isinstance(s, ast.Assign) for t in s.targets if isinstance(t, ast.Name)}
        for t in ast.walk(loop.target):
            if isinstance(t, ast.Name):
                every[t.id] = loop
        best = []
        for s in _flat(loop.body):
            if not isinstance(s, ast.If) or not isinstance(s.test, ast.Compare) or len(s.test.ops) != 1 or not isinstance(s.test.ops[0], (ast.Gt, ast.GtE, ast.Lt, ast.LtE)):
                continue
            sides = {_name(s.test.left), _name(s.test.comparators[0])} - {""}
            for a in s.body:
                if isinstance(a, ast.Assign) and _name(a.targets[0]) in sides and _uses(a.value) & sides:
                    kept = set().union(*(_sets(x) for x in s.body))
                    best.append((a.targets[0].id, kept, s, sides))
        if not best:
            continue
        end = loop.end_lineno
        after = [s for s in body if s.lineno > end] or [s for s in level if s.lineno > end]
        for name, kept, where, sides in best:
            if where.body[0].lineno not in seen:
                continue
            for s in after:
                # Together in one dict, list, print or line of text.
                for n in ast.walk(s):
                    if not isinstance(n, (ast.Dict, ast.Tuple, ast.List, ast.Call, ast.JoinedStr)):
                        continue
                    used = _uses(n)
                    late = sorted(v for v in used & set(every) - kept - sides if name in used and v != name and not any(v in _sets(x) and end < x.lineno <= n.lineno for x in level if not isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))))
                    if late:
                        v = late[0]
                        out.append(f"{v} is set anew in every round of the loop in line {loop.lineno}, so after the loop it holds the value of the LAST round, not the one at which {name} was found. Keep it in the same if as {name} (line {where.lineno}), for example best_{v} = {v}, and report that. If the last one is meant, go on.")
                        break
                if out:
                    break
            if out:
                break
    return out[:1]


# What gives the same place back when it is asked for the same thing.
_SAME = {"cell", "row_cells", "column_cells", "get"}
# A form that is filled and saved for each person is written into the same places on purpose, and so is a calculator that is asked again and again.
_OUT = re.compile(r"save|write|export|render|print|copy|calc|send|show|refresh|update|output|build|pdf|run|sleep|wait|display", re.I)


def _over(body, seen):
    """for item, amount in items: row = table.rows[0]; row.cells[0].text = item. Every round writes over the one before."""
    out = []
    for loop in _flat(body):
        if not isinstance(loop, ast.For):
            continue
        inside = list(_flat(loop.body))
        calls = [n for s in loop.body for n in ast.walk(s) if isinstance(n, ast.Call)]
        said = lambda c: c.func.attr if isinstance(c.func, ast.Attribute) else _name(c.func)
        if any(isinstance(n, (ast.Break, ast.Return)) for n in inside) or any(_OUT.search(said(c)) for c in calls):
            continue
        varies, more = _sets(loop.target), True

        def moves(node):
            return bool(_uses(node) & varies) or any(isinstance(n, (ast.Call, ast.Await, ast.NamedExpr)) and not (isinstance(n, ast.Call) and said(n) in _SAME) or isinstance(n, ast.USub) for n in ast.walk(node))

        while more:
            more = False
            for s in inside:
                new = _sets(s) - varies
                if new and (not isinstance(s, ast.Assign) or moves(s.value)):
                    varies |= new
                    more = True
        grown = {_name(s.target) for s in inside if isinstance(s, ast.AugAssign)} | {n for s in inside if isinstance(s, ast.Assign) for n in _sets(s) & _uses(s.value)}
        for s in loop.body:
            if not isinstance(s, ast.Assign) or len(s.targets) != 1 or seen.get(s.lineno, 0) < 2:
                continue
            to = s.targets[0]
            cell = isinstance(to, ast.Subscript) and isinstance(to.slice, ast.Constant) and re.fullmatch(r"[A-Z]{1,3}[1-9]\d*", str(to.slice.value))
            if not (isinstance(to, ast.Attribute) and to.attr in ("text", "value")) and not cell:
                continue
            # A sum that grows is right after the last round.
            if moves(to.value) or not _uses(s.value) & varies or _uses(s.value) & grown:
                continue
            place, held = ast.unparse(to), {n.id for n in ast.walk(to) if isinstance(n, ast.Name)}
            # Read again in the same round, or handed on to something else: then the value was used before it was written over.
            if any(isinstance(n, (ast.Attribute, ast.Subscript)) and isinstance(n.ctx, ast.Load) and ast.unparse(n) == place for x in loop.body for n in ast.walk(x)):
                continue
            if any(_name(a) in held for c in calls for a in c.args):
                continue
            out.append(f"{place} in line {s.lineno} is the same place in every round of the loop in line {loop.lineno}, so each round wrote over the one before and only the LAST one stays. Give each round a place of its own, such as a new row (table.add_row() in Word, a row number that grows in Excel)")
            break
    return out[:1]


def _left(tree, scope, seen):
    """lines[3:6] and lines[7:10]: nothing takes lines[6]. And range(1, len(data)) leaves out the first row, where data has no heading any more."""
    uses, parent = {}, {c: n for n in ast.walk(tree) for c in ast.iter_child_nodes(n)}
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and isinstance(scope.get(n.id), list) and 3 <= len(scope[n.id]) <= 400:
            uses.setdefault(n.id, []).append(n)
    fixed = lambda x: x is None or isinstance(ast.unparse(x), str) and re.fullmatch(r"-?\d+", ast.unparse(x))
    whole = lambda x: None if x is None else int(ast.unparse(x))
    for name, places in uses.items():
        items, took, sure = scope[name], set(), True
        loops, subs = [], []
        for n in places:
            up = parent.get(n)
            if isinstance(up, ast.Subscript) and up.value is n:
                subs.append(up)
            elif isinstance(up, ast.Call) and _name(up.func) == "len":
                over = parent.get(up)
                if isinstance(over, ast.Call) and _name(over.func) == "range" and len(over.args) == 2 and ast.unparse(over.args[0]) == "1" and over.args[1] is up:
                    loops.append(over)
            else:
                sure = False
        # Every place is a fixed one: what none of them takes is lost.
        if sure and subs and not loops and all(isinstance(items[i], str) for i in range(len(items))):
            for s in subs:
                k = s.slice
                if isinstance(k, ast.Slice) and k.step is None and fixed(k.lower) and fixed(k.upper):
                    took |= set(range(len(items))[whole(k.lower) : whole(k.upper)])
                elif fixed(k) and -len(items) <= whole(k) < len(items):
                    took.add(range(len(items))[whole(k)])
                else:
                    took = None
                    break
            if took and any(isinstance(s.slice, ast.Slice) and s.lineno in seen for s in subs):
                rest = [i for i, x in enumerate(items) if i not in took and re.search(r"\w", x) and not re.match(r"\s*#|.{0,40}:\s*$", x)]
                if rest and len(rest) <= 3 and len(took) >= 2 * len(rest) + 2:
                    shown = ", ".join(f"{name}[{i}] ({items[i].strip()[:80]!r})" for i in rest)
                    return [f"{shown} is taken by no part of this script, so it is missing in the result. The end of a slice is not counted: {name}[3:6] holds the places 3, 4 and 5. Take the lines by what they say, or correct the numbers."]
        # "for i in range(1, len(data))" is right as long as the first one is the heading.
        asked = {ast.unparse(s.slice) for s in subs}
        if not loops or any(re.search(r"(?<!\w)0(?!\w)|[-+]\s*1", k) for k in asked) or loops[0].lineno not in seen or not all(isinstance(x, (list, tuple, dict)) for x in items):
            continue
        rows = [list(x.values()) if isinstance(x, dict) else list(x) for x in items]
        number = lambda v: isinstance(v, (int, float)) or isinstance(v, str) and bool(re.fullmatch(r"\s*-?[$€£]?\d[\d,]*(?:\.\d+)?\s*%?\s*", v))
        like = [number(v) for v in rows[0]]
        if any(like) and all(len(r) == len(rows[0]) and [number(v) for v in r] == like for r in rows[1:4]):
            return [f"The loop over range(1, len({name})) in line {loops[0].lineno} leaves out the first row of {name}: {str(items[0])[:120]}. That is no heading but data like the others, so it is missing in the result. Use: for row in {name}"]
    return []


def _grown(loop):
    """The list of a loop, when every round puts one more thing into that same list. Such a loop never ends."""
    if not isinstance(loop, (ast.For, ast.AsyncFor)):
        return None
    over = loop.iter
    if isinstance(over, ast.Call) and _name(over.func) == "enumerate" and over.args:
        over = over.args[0]
    name = _name(over)
    # A way out of the loop, or a list that is made anew, may bring it to an end. So may a round that is cut short.
    if not name or any(isinstance(n, (ast.Break, ast.Return, ast.Raise, ast.Continue, ast.Assert)) for n in ast.walk(loop)):
        return None
    if any(isinstance(n, ast.Name) and n.id == name and not isinstance(n.ctx, ast.Load) for s in loop.body for n in ast.walk(s) if not isinstance(s, ast.AugAssign)):
        return None
    if any(isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in ("pop", "remove", "clear", "popleft", "exit", "_exit") for n in ast.walk(loop)):
        return None
    for s in loop.body:
        call = s.value if isinstance(s, ast.Expr) and isinstance(s.value, ast.Call) else None
        if call and isinstance(call.func, ast.Attribute) and call.func.attr in ("append", "insert") and _name(call.func.value) == name:
            return name, s.lineno
    return None


def endless(source):
    """for name, amount in items: ... items.append(...) runs until the time is up. Said before the script starts."""
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        return ""
    lists = {n.targets[0].id for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and _name(n.targets[0]) and isinstance(n.value, (ast.List, ast.ListComp))}
    lists |= {n.targets[0].id for n in ast.walk(tree) if isinstance(n, ast.Assign) and len(n.targets) == 1 and _name(n.targets[0]) and isinstance(n.value, ast.Call) and _name(n.value.func) in ("list", "sorted")}
    for n in ast.walk(tree):
        found = _grown(n)
        if found and found[0] in lists:
            name, line = found
            return (
                f"The script was not started, because it would never end: the loop in line {n.lineno} goes through {name}, and line {line} adds to {name} in every round. "
                f"Nothing was changed. Put the results into a new list: write new_{name} = [] before the loop, new_{name}.append(...) in it, and use new_{name} after it."
            )
    return ""


def diagonal(source):
    """for i, h in enumerate(headers, 1): ws.cell(row=i, column=i, value=h). The headings run down a slope, and the rows of data land on top of them.
    The same with values: row=2 + i, column=17 + i put 11, 22, 33 into Q2, R3 and S4 instead of Q2 to S2, in 3 of 5 runs and again after each look at it."""
    if re.search(r"diagonal|matrix", source, re.I):
        return ""
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        return ""
    names = lambda e: {x.id for x in ast.walk(e) if isinstance(x, ast.Name)}
    # columns = [17, 18, 19] or ["Q", "R", "S"], one after the other.
    rising = set()
    for x in ast.walk(tree):
        if isinstance(x, ast.Assign) and len(x.targets) == 1 and isinstance(x.value, (ast.List, ast.Tuple)) and len(x.value.elts) > 1 and all(isinstance(v, ast.Constant) for v in x.value.elts):
            row = [v.value for v in x.value.elts]
            row = [ord(v.upper()) if isinstance(v, str) and len(v) == 1 else v for v in row]
            if all(type(v) is int for v in row) and all(b - a == 1 for a, b in zip(row, row[1:])):
                rising.add(_name(x.targets[0]))
    for loop in ast.walk(tree):
        over = loop.iter if isinstance(loop, ast.For) else None
        kind = _name(over.func) if isinstance(over, ast.Call) else ""
        pair = isinstance(loop, ast.For) and isinstance(loop.target, ast.Tuple) and len(loop.target.elts) == 2 and all(_name(t) for t in loop.target.elts)
        if kind == "enumerate" and pair:
            n, item = (t.id for t in loop.target.elts)
        elif kind == "range" and _name(loop.target):
            n, item = loop.target.id, ""
        else:
            continue
        # r = 2 + i in the loop, and then row=r.
        local = {}
        for x in ast.walk(loop):
            if isinstance(x, (ast.Assign, ast.AugAssign, ast.For)) and x is not loop:
                for t in ast.walk(x.target) if not isinstance(x, ast.Assign) else (y for t in x.targets for y in ast.walk(t)):
                    if isinstance(t, ast.Name) and isinstance(t.ctx, ast.Store):
                        local[t.id] = None if t.id in local or not isinstance(x, ast.Assign) or len(x.targets) != 1 or x.targets[0] is not t else x.value

        def steps(e):
            """Whether a place goes on by one with each round: i, 2 + i, start + i, or the next of [17, 18, 19]."""
            e = local.get(_name(e)) or e if _name(e) != n else e
            if isinstance(e, ast.Subscript) and _name(e.slice) == n:
                return _name(e.value) in rising and e
            parts = _added(e)
            return sum(_name(x) == n for x in parts) == 1 and all(_name(x) == n or isinstance(x, ast.Constant) or _name(x) and _name(x) not in local for x in parts) and e

        # The value has to come from the list of the loop. A dash on the slope of a table that compares each with each is meant so.
        own = lambda v: v is not None and (item in names(v) if item else any(isinstance(x, ast.Subscript) and steps(x.slice) for x in ast.walk(v)))
        for x in ast.walk(loop):
            call, value, to = x, None, None
            if isinstance(x, ast.Assign) and isinstance(x.targets[0], ast.Attribute) and x.targets[0].attr == "value":
                call, value = local.get(_name(x.targets[0].value)) or x.targets[0].value, x.value
                to = x.targets[0].value
            elif isinstance(x, ast.Assign):
                to = x.targets[0]
            if isinstance(to, ast.Subscript) and isinstance(to.slice, ast.JoinedStr):
                # ws[f"{get_column_letter(17 + i)}{2 + i}"] = v
                at = [p.value for p in to.slice.values if isinstance(p, ast.FormattedValue)]
                if len(at) == 2 == len(to.slice.values):
                    inner = at[0].args[0] if isinstance(at[0], ast.Call) and len(at[0].args) == 1 and (_name(at[0].func) or getattr(at[0].func, "attr", "")) in ("chr", "get_column_letter") else at[0]
                    if steps(inner) is not False and steps(at[1]) is not False and own(x.value):
                        return (f"The script was not started: line {x.lineno} writes into {ast.unparse(to)}, where the column and the row both go on with {n}, so each value would stand one row lower and one column further than the one before, on a slope. "
                                f"Nothing was changed. For values side by side in one row keep the row the same, and only let the column go on. For values below each other keep the column the same. Then run the whole script again.")
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr == "cell"):
                continue
            said = {k.arg: k.value for k in call.keywords} | dict(zip(("row", "column", "value"), call.args))
            row, column = said.get("row"), said.get("column") or said.get("col")
            if row is None or column is None or not own(value or said.get("value")):
                continue
            down, right = steps(row), steps(column)
            if down is False or right is False:
                continue
            write, fixed = ast.unparse, lambda e: f"{ast.unparse(e.value)}[0]" if isinstance(e, ast.Subscript) else " + ".join(ast.unparse(y) for y in _added(e) if _name(y) != n)
            one = f"each {item}" if item else "each value"
            first = fixed(down) or "1"
            return (
                f"The script was not started: line {call.lineno} gives .cell() row={write(row)} and column={write(column)}, so {one} would stand one row lower and one column further than the one before, on a slope, and not side by side. "
                + (f"Nothing was changed. Headings stand in one row: write row=1, column={write(column)} there (and in every line that formats these cells) and run the whole script again."
                   if write(row) == write(column) == n else
                   f"Nothing was changed. For values side by side in one row write row={first}, column={write(column)}. For values below each other write row={write(row)}, column={fixed(right) or '1'}. Then run the whole script again.")
            )
    return ""


def _added(e):
    """The parts of 2 + start + i."""
    return [*_added(e.left), *_added(e.right)] if isinstance(e, ast.BinOp) and isinstance(e.op, ast.Add) else [e]


def twice(source):
    """for row in ws.iter_rows(...): ws.append(list(row)). Each row is meant to be changed, and all of them stand there a second time."""
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        return ""
    for loop in ast.walk(tree):
        over = loop.iter if isinstance(loop, ast.For) else None
        while isinstance(over, ast.Call) and _name(over.func) in ("list", "tuple", "enumerate") and over.args:
            over = over.args[0]
        read = over.func if isinstance(over, ast.Call) else over
        if not (isinstance(read, ast.Attribute) and read.attr in ("iter_rows", "rows", "values")):
            continue
        sheet, names = ast.dump(read.value), {t.id for t in ast.walk(loop.target) if isinstance(t, ast.Name)}
        # What is made out of the row: r = list(row).
        for _ in range(3):
            names |= {t.id for s in ast.walk(loop) if isinstance(s, ast.Assign) and any(isinstance(n, ast.Name) and n.id in names for n in ast.walk(s.value)) for t in s.targets if isinstance(t, ast.Name)}
        for call in ast.walk(loop):
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr == "append" and len(call.args) == 1 and ast.dump(call.func.value) == sheet):
                continue
            whole = call.args[0]
            if isinstance(whole, ast.Call) and _name(whole.func) in ("list", "tuple") and whole.args:
                whole = whole.args[0]
            if _name(whole) not in names:
                continue
            return (
                f"The script was not started: line {call.lineno} adds each row that the loop in line {loop.lineno} reads to the end of the same sheet, so every row would stand there twice, and every total would count it twice. Nothing was changed. "
                "To change a row, set its cells where they are: for row in ws.iter_rows(min_row=2): row[3].number_format = '$#,##0.00' (without values_only=True). If the copies are really wanted, gather them in a list first and append them after the loop."
            )
    return ""


def _biggest(frame):
    """A list that has grown without end, in the function where the script stands."""
    big = [(len(v), k) for k, v in frame.f_locals.items() if isinstance(v, (list, dict, set)) and len(v) > 200000]
    return "".join(f" {k} holds {n:,} entries by now." for n, k in sorted(big, reverse=True)[:1])


def watch_time(entry, until):
    """Shortly before the time is up, say in which line the script is. The app shows that only when it really stopped it."""
    import os
    import sys
    import threading
    import time

    main = threading.main_thread().ident

    def tell():
        time.sleep(max(0, until - time.time()))
        try:
            frame = sys._current_frames().get(main)
            while frame and os.path.realpath(frame.f_code.co_filename) != entry:
                frame = frame.f_back
            if not frame:
                return
            with open(entry, encoding="utf-8-sig", errors="replace") as f:
                line = f.read().splitlines()[frame.f_lineno - 1].strip()
            sys.stderr.write(f"\nFC_TIME: The script was in line {frame.f_lineno} then: {line[:160]}.{_biggest(frame)}\n")
            sys.stderr.flush()
        except Exception:
            pass

    if until - time.time() > 0.2:
        threading.Thread(target=tell, daemon=True).start()


def report(source, scope, seen):
    if not source or not seen:
        return []
    try:
        tree = ast.parse(source)
        out = []
        for body in _bodies(tree):
            out += _counted(body, seen, scope) + _last(body, seen) + _over(body, seen)
        return (_left(tree, scope, seen) + out)[:2]
    except (SyntaxError, ValueError, RecursionError, AttributeError):
        return []
