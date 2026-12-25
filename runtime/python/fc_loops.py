"""Slips in a loop that give a result without any error: counting on top of numbers that mean something else,
and a value of the last round that is reported as the one that belongs to the best round."""
import ast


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


def report(source, scope, seen):
    if not source or not seen:
        return []
    try:
        tree = ast.parse(source)
        out = []
        for body in _bodies(tree):
            out += _counted(body, seen, scope) + _last(body, seen)
        return out[:2]
    except (SyntaxError, ValueError, RecursionError, AttributeError):
        return []
