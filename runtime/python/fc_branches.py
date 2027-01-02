"""Results of a script that stayed empty because a condition never came true. Nothing else tells the model about them."""
import ast
import re
import reprlib
import sys

_TOOL, _MOST = 3, 5000
_seen = {}
_rounds, _values = {}, {}
# A list of problems is meant to stay empty.
_FINE = re.compile(r"err|miss|problem|issue|invalid|bad|wrong|dup|skip|fail|warn|unmatch|mismatch|conflict|unknown|leftover|remain|gap|broken|differ|orphan|reject|lost|over|exceed|violat", re.I)
_MAYBE = "If the data really has none, the result is right. Otherwise correct the condition."
_MUTATE = {"append", "add", "extend", "update", "write", "writerow", "insert", "setdefault", "appendleft"}


def _conditions(source):
    """Line of each condition in a loop of the script: the names it looks at, and the line that it guards."""
    out = {}

    def visit(node, chain, looped):
        for n in ast.iter_child_nodes(node):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                continue
            if isinstance(n, ast.If):
                if looped and n.body[0].lineno != n.lineno:
                    out[n.lineno] = ({x.id for t in [n.test, *chain] for x in ast.walk(t) if isinstance(x, ast.Name)}, n.body[0].lineno)
                visit(ast.Module(n.body, []), [*chain, n.test], looped)
                visit(ast.Module(n.orelse, []), chain, looped)
            else:
                visit(n, chain, looped or isinstance(n, (ast.For, ast.While)))

    try:
        visit(ast.parse(source or ""), [], False)
    except (SyntaxError, ValueError, RecursionError):
        return {}
    return out


def _keep(number, frame):
    """What a condition saw in its last round. At the end of the script the same names may hold something else."""
    names, guarded = _rounds[number]
    if guarded in _seen:
        _values.pop(number, None)
    else:
        _values[number] = {x: frame.f_globals[x] for x in names if x in frame.f_globals}


def watch(entry, also=None, source=""):
    """Count the lines of the script itself. Lines of modules are looked at once and then left alone."""
    _rounds.update(_conditions(source))
    mon = sys.monitoring
    try:
        mon.use_tool_id(_TOOL, "fc")
    except ValueError:
        return False
    event, also = mon.events, also or {}

    def line(code, number):
        n = _seen[number] = _seen.get(number, 0) + 1
        if number in also:
            also[number](sys._getframe(1))
        if number in _rounds:
            _keep(number, sys._getframe(1))
        return mon.DISABLE if n >= _MOST else None

    def start(code, offset):
        if code.co_filename not in entry:
            return mon.DISABLE
        todo = [code]
        while todo:
            one = todo.pop()
            mon.set_local_events(_TOOL, one, event.LINE)
            todo += [c for c in one.co_consts if hasattr(c, "co_code")]
        mon.set_events(_TOOL, 0)
        return mon.DISABLE

    mon.register_callback(_TOOL, event.LINE, line)
    mon.register_callback(_TOOL, event.PY_START, start)
    mon.set_events(_TOOL, event.PY_START)
    return True


def _filled(body):
    """Names of what these lines collect or count."""
    out = set()
    for top in body:
        for n in ast.walk(top):
            if isinstance(n, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
                for t in n.targets if isinstance(n, ast.Assign) else [n.target]:
                    if isinstance(t, ast.Subscript) and isinstance(t.value, ast.Name):
                        out.add(t.value.id)
                    elif isinstance(n, ast.AugAssign) and isinstance(t, ast.Name):
                        out.add(t.id)
            elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in _MUTATE:
                v = n.func.value
                while isinstance(v, (ast.Subscript, ast.Call, ast.Attribute)):
                    v = v.func if isinstance(v, ast.Call) else v.value
                if isinstance(v, ast.Name):
                    out.add(v.id)
    return out


def _empty(v):
    return (isinstance(v, (list, dict, set)) and not v) or (type(v) in (int, float) and v == 0)


def _shown(tests, scope):
    short = reprlib.Repr()
    short.maxstring, short.maxother, short.maxdict, short.maxlist, short.maxset, short.maxtuple = 90, 90, 3, 3, 3, 3
    out, inner = [], {n.id for t in tests for n in ast.walk(t) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
    for t in tests:
        for n in ast.walk(t):
            if isinstance(n, ast.Name) and n.id in scope and n.id not in inner:
                v = scope[n.id]
                said = f"{n.id} = {short.repr(v)}"
                if not callable(v) and not hasattr(v, "__path__") and type(v).__name__ != "module" and said not in out and not any(w in n.id.lower() for w in ("pass", "secret", "token", "key")):
                    out.append(said)
    return out[:4]


def report(source, scope):
    if not source or not _seen:
        return []
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError):
        return []
    lines = source.splitlines()
    out, told = [], set()

    def text(node):
        return " ".join((ast.get_source_segment(source, node) or "").split())[:140]

    def visit(node, chain, looped):
        for n in ast.iter_child_nodes(node):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                continue
            if isinstance(n, ast.If) and looped and n.lineno in _seen:
                if n.body[0].lineno not in _seen and n.body[0].lineno != n.lineno:
                    names = [x for x in sorted(_filled(n.body)) if x in scope and _empty(scope[x]) and x not in told and not _FINE.search(x)]
                    if names:
                        told.update(names)
                        said = f"{' and '.join(names)} stayed empty: the condition in line {n.lineno} was never true in {_times(n.lineno)}: if {text(n.test)}"
                        for test, body in chain:
                            said += f" (reached only when {text(test)}, which was true in {_times(body)})"
                        shown = _shown([n.test, *(t for t, _ in chain)], {**scope, **_values.get(n.lineno, {})})
                        out.append(said + (". Last values: " + "; ".join(shown) if shown else "") + ". Compare them with the real data. " + _MAYBE)
                visit(ast.Module(n.body, []), [*chain, (n.test, n.body[0].lineno)], looped)
                visit(ast.Module(n.orelse, []), chain, looped)
                continue
            if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.lineno in _seen:
                _chosen(n, scope, text, out, told)
            visit(n, chain, looped or isinstance(n, (ast.For, ast.While)))

    visit(tree, [], False)
    return out[:3]


def _times(line):
    n = _seen.get(line, 0)
    return f"{n}{' or more' if n >= _MOST else ''} round{'s' if n != 1 else ''}"


def _chosen(n, scope, text, out, told):
    """name = [x for x in rows if …] and name = table[table.a == …] with nothing left."""
    name, value = n.targets[0].id, scope.get(n.targets[0].id)
    if name in told or _FINE.search(name):
        return
    v = n.value
    while isinstance(v, ast.Call) and not isinstance(v.func, ast.Name) and isinstance(v.func, ast.Attribute):
        v = v.func.value
    if isinstance(n.value, ast.Call) and isinstance(n.value.func, ast.Name) and n.value.func.id in ("sum", "list", "set", "dict", "sorted", "len") and n.value.args:
        v = n.value.args[0]
    if isinstance(v, (ast.ListComp, ast.DictComp, ast.SetComp, ast.GeneratorExp)) and _empty(value):
        g = v.generators[0]
        if g.ifs and isinstance(g.iter, ast.Name) and hasattr(scope.get(g.iter.id), "__len__") and len(scope[g.iter.id]):
            rows = scope[g.iter.id]
            short = reprlib.Repr()
            short.maxstring, short.maxdict, short.maxlist, short.maxtuple = 90, 8, 6, 8
            first = next(iter(rows.items() if isinstance(rows, dict) else rows))
            told.add(name)
            out.append(f"{name} stayed empty: none of the {len(rows)} entries of {g.iter.id} passed: if {' if '.join(text(i) for i in g.ifs)}. The first entry is {short.repr(first)}. Compare it with the condition. {_MAYBE}")
    elif type(value).__name__ == "DataFrame" and len(value) == 0 and isinstance(v, ast.Subscript) and isinstance(v.value, ast.Name):
        rows = scope.get(v.value.id)
        if type(rows).__name__ == "DataFrame" and len(rows):
            told.add(name)
            used = [c for c in rows.columns if isinstance(c, str) and c in text(n)][:4]
            some = "; ".join(f"{c}: {', '.join(map(str, list(rows[c].unique()[:4])))}" for c in used)
            out.append(f"{name} has no rows: none of the {len(rows)} rows of {v.value.id} passed: {text(v.slice)}." + (f" Real values are {some[:300]}." if some else "") + " Compare them with the condition. " + _MAYBE)
