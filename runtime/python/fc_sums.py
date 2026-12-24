"""Totals that look right and are wrong: the product of two sums where the sum of the products is meant."""
import ast
import sys

_PURE = {"float", "int", "Decimal", "str", "round", "abs"}
_watch, _changed = {}, {}


def _key(node):
    """The place where a value is kept: total, pay[...], person[...]['hours'], self.total."""
    if isinstance(node, ast.Name):
        return (node.id,)
    if isinstance(node, ast.Attribute):
        base = _key(node.value)
        return base and (*base, "." + node.attr)
    if isinstance(node, ast.Subscript):
        base = _key(node.value)
        part = node.slice
        return base and (*base, repr(part.value) if isinstance(part, ast.Constant) else "[]")
    return None


def _pure(node):
    """True when looking at it a second time does nothing."""
    if isinstance(node, (ast.Name, ast.Constant)):
        return True
    if isinstance(node, ast.Subscript):
        return _pure(node.value) and _pure(node.slice)
    if isinstance(node, ast.Tuple):
        return all(map(_pure, node.elts))
    if isinstance(node, ast.Call):
        return isinstance(node.func, ast.Name) and node.func.id in _PURE and not node.keywords and all(map(_pure, node.args))
    return False


def _label(key):
    return next((k.strip("'.") for k in reversed(key) if k != "[]"), key[0])


def _summand(n):
    """x += v and x = x + v and x = d.get(k, 0) + v. Gives (where, v)."""
    if isinstance(n, ast.AugAssign) and isinstance(n.op, ast.Add):
        return _key(n.target), n.value
    if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.value, ast.BinOp) and isinstance(n.value.op, ast.Add):
        to, left = _key(n.targets[0]), n.value.left
        if isinstance(left, ast.Call) and isinstance(left.func, ast.Attribute) and left.func.attr == "get":
            base = _key(left.func.value)
            if base and to and to[: len(base)] == base:
                return to, n.value.right
        if to and _key(left) == to:
            return to, n.value.right
    return None, None


def _number(v):
    return isinstance(v, ast.Constant) and isinstance(v.value, (int, float))


class _Look(ast.NodeVisitor):
    def __init__(self, source):
        self.source = source
        self.sums, self.last, self.counts, self.products = {}, {}, set(), []
        self.loops, self.depth, self.tables = [], 0, {}
        self.rows, self.part = set(), 0
        self.other = {}

    def same(self, key):
        """p of "for n, p in person.items()" is person[n]."""
        for _ in range(3):
            real = self.other.get(key[0]) if key else None
            if not real or len(real) != 1:
                break
            key = (*next(iter(real)), *key[1:])
        return key

    def through(self, target, over):
        if isinstance(over, ast.Call) and isinstance(over.func, ast.Name) and over.func.id in ("sorted", "list", "reversed") and over.args:
            over = over.args[0]
        if not isinstance(over, ast.Call) or not isinstance(over.func, ast.Attribute) or over.func.attr not in ("items", "values"):
            return
        base = _key(over.func.value)
        if over.func.attr == "items":
            target = target.elts[1] if isinstance(target, ast.Tuple) and len(target.elts) == 2 else None
        if base and isinstance(target, ast.Name) and base[0] != target.id:
            self.other.setdefault(target.id, set()).add((*base, "[]"))

    def visit_comprehension(self, n):
        self.through(n.target, n.iter)
        self.generic_visit(n)

    def text(self, node):
        return " ".join((ast.get_source_segment(self.source, node) or "").split())[:120]

    def visit_FunctionDef(self, n):
        # Names of a function are its own.
        keep, self.loops = self.loops, []
        self.depth += 1
        self.generic_visit(n)
        self.depth -= 1
        self.loops = keep

    def loop(self, n):
        if isinstance(n, ast.For):
            self.through(n.target, n.iter)
        self.loops.append(n)
        self.generic_visit(n)
        self.loops.pop()

    visit_For = visit_While = loop

    def visit_AugAssign(self, n):
        self.kept(n)
        self.generic_visit(n)

    def visit_Assign(self, n):
        self.kept(n)
        self.generic_visit(n)

    def kept(self, n):
        where, value = _summand(n)
        if where:
            self.row(value)
            if _number(value):
                self.counts.add(where)
            elif self.loops and not (isinstance(value, ast.BinOp) and isinstance(value.op, ast.Mult)):
                self.sums.setdefault(where, []).append((self.loops[-1], self.text(value)))
            return
        if not isinstance(n, ast.Assign) or len(n.targets) != 1:
            return
        to = _key(n.targets[0])
        if not to:
            return
        over, what = _whole(n.value)
        if over:
            self.sums.setdefault(to, []).append((self.text(over), self.text(what)))
        elif isinstance(n.value, ast.BinOp) and isinstance(n.value.op, ast.Div):
            # A plain average: a sum by the number of rows.
            top, low = _key(n.value.left), n.value.right
            rows = isinstance(low, ast.Call) and isinstance(low.func, ast.Name) and low.func.id == "len" or _key(low) in self.counts
            if top in self.sums and rows:
                self.sums.setdefault(to, []).extend(self.sums[top])
        elif self.loops and _pure(n.targets[0]) and _pure(n.value) and not isinstance(n.value, ast.Constant):
            # Kept for each row, so only the last one stays. A bare name inside two loops starts anew each time.
            if len(to) > 1 or len(self.loops) == 1:
                self.last.setdefault(to, []).append((self.loops[-1], n))
        elif "groupby" in self.text(n.value):
            self.tables[to] = n.value

    def row(self, value):
        """Two values that the script does multiply in every row and add up."""
        if isinstance(value, ast.BinOp) and isinstance(value.op, ast.Mult):
            self.rows.add(frozenset((self.text(value.left), self.text(value.right))))

    def visit_BinOp(self, n):
        # In n * sxy - sx * sy or sqrt(a * b) the product of the sums is a part of a formula, and right.
        if isinstance(n.op, ast.Mult) and not self.part:
            self.products.append((n, list(self.loops)))
        # hours * rate - tax and minutes * rate / 60 are still totals.
        left = isinstance(n.op, ast.Pow) or isinstance(n.op, ast.Div) and not _number(n.right)
        for side, part in ((n.left, left), (n.right, isinstance(n.op, (ast.Sub, ast.Div)))):
            self.part += part
            self.visit(side)
            self.part -= part

    def visit_Call(self, n):
        for k in n.keywords:
            self.visit(k)
        name = getattr(n.func, "attr", None) or getattr(n.func, "id", None)
        if name in ("sum", "fsum") and n.args and isinstance(n.args[0], (ast.GeneratorExp, ast.ListComp)):
            self.row(n.args[0].elt)
        self.part += name == "sqrt"
        self.generic_visit(n)
        self.part -= name == "sqrt"


def _whole(v):
    """sum(r['x'] for r in rows) and table['x'].sum(). Gives (rows, 'x')."""
    if isinstance(v, ast.Call) and isinstance(v.func, ast.Name) and v.func.id in ("round", "float", "int") and v.args:
        v = v.args[0]
    if isinstance(v, ast.Call) and isinstance(v.func, ast.Name) and v.func.id in ("sum", "fsum") and v.args:
        g = v.args[0]
        if isinstance(g, (ast.GeneratorExp, ast.ListComp)) and len(g.generators) == 1 and not g.generators[0].ifs:
            if not (isinstance(g.elt, ast.BinOp) and isinstance(g.elt.op, ast.Mult)) and not _number(g.elt):
                return g.generators[0].iter, g.elt
    if isinstance(v, ast.Call) and isinstance(v.func, ast.Attribute) and v.func.attr == "sum" and not v.args:
        t = v.func.value
        if isinstance(t, ast.Subscript) and isinstance(t.slice, ast.Constant) and isinstance(t.value, ast.Name):
            return t.value, t.slice
    return None, None


def _inside(node, loop):
    return isinstance(loop, ast.AST) and loop.lineno <= node.lineno <= (loop.end_lineno or loop.lineno)


def _look(source):
    look = _Look(source)
    look.visit(ast.parse(source))
    return look


def watched(source):
    """Lines that keep only the last value of a row, for the line watcher: {line: function}."""
    try:
        look = _look(source)
    except (SyntaxError, ValueError, RecursionError):
        return {}
    used = {look.same(_key(s)) for n, _ in look.products for s in (n.left, n.right)}
    names = {k[0] for k in used if k}
    for to, rows in look.last.items():
        if to[0] not in names:
            continue
        for _, n in rows:
            try:
                old, new = (compile(ast.Expression(x), "<fc>", "eval") for x in (_load(n.targets[0]), n.value))
            except (SyntaxError, ValueError):
                continue
            _watch[n.lineno] = _compare(n.lineno, old, new)
    return _watch


def _load(node):
    copy = ast.parse(ast.unparse(node), mode="eval").body
    return ast.fix_missing_locations(copy)


def _compare(line, old, new):
    def look(frame):
        if line in _changed:
            return
        try:
            if isinstance(frame.f_locals.get("__class__"), type):
                return
            was, now = eval(old, frame.f_globals, frame.f_locals), eval(new, frame.f_globals, frame.f_locals)
            # A fresh entry of a defaultdict is no value yet.
            if was and now and float(was) != float(now):
                _changed[line] = (was, now)
        except Exception:
            pass

    return look


def report(source, scope, seen):
    if not source or "*" not in source:
        return []
    try:
        look = _look(source)
    except (SyntaxError, ValueError, RecursionError):
        return []
    out, told = [], set()
    for n, loops in look.products:
        if n.lineno in told or (seen and n.lineno not in seen):
            continue
        said = _judge(look, n, scope)
        if said:
            told.add(n.lineno)
            out.append(said)
    return out[:2]


def _judge(look, n, scope):
    a, b = n.left, n.right
    ka, kb = look.same(_key(a)), look.same(_key(b))
    fix = "If the sum of the products is meant: Multiply in every single row and add up the products, then write the result again. If not, go on."
    pair = [(s, look.sums.get(k) or ([(look.text(w[0]), look.text(w[1]))] if (w := _whole(s))[0] else [])) for s, k in ((a, ka), (b, kb))]
    for over, x in pair[0][1]:
        for other, y in pair[1][1]:
            if over == other and x != y and not _inside(n, over) and frozenset((x, y)) not in look.rows:
                return f"Wrong total in line {n.lineno}: {look.text(n)} multiplies two sums over the same rows ({x} and {y}). The sum of the products is not the product of the sums. {fix}"
    for s, k, t, m in ((a, ka, b, kb), (b, kb, a, ka)):
        for loop, x in look.sums.get(k) or []:
            for other, kept in look.last.get(m) or []:
                if loop is other and not _inside(n, loop) and kept.lineno in _changed and not {frozenset((x, look.text(t))), frozenset((x, look.text(kept.value)))} & look.rows:
                    was, now = _changed[kept.lineno]
                    # Hours and their rates, or all shares at the price of today: the code does not say which one this is.
                    return f"{look.text(n)} in line {n.lineno} multiplies the sum of {x} with only the last {_label(m)}. That value is not the same in every row (it went from {was} to {now}). If each row has its own {_label(m)}, like the hours of each day and their rate: Multiply in every single row and add up the products, then write the result again. If the last {_label(m)} counts for all of it, like the price of today for the value of a holding, the line is right: go on."
    return _table(look, n, scope, fix)


def _table(look, n, scope, fix):
    """g = table.groupby(...) with sums, and then g['hours'] * g['rate']."""
    sides = []
    for s in (n.left, n.right):
        if isinstance(s, ast.Attribute):
            s = ast.Subscript(s.value, ast.Constant(s.attr), ast.Load())
        if not (isinstance(s, ast.Subscript) and isinstance(s.value, ast.Name) and isinstance(s.slice, ast.Constant)):
            return None
        sides.append((s.value.id, s.slice.value))
    (g, x), (h, y) = sides
    made = look.tables.get((g,))
    if g != h or x == y or made is None:
        return None
    how, table, by = {}, None, None
    for c in ast.walk(made):
        if not isinstance(c, ast.Call) or not isinstance(c.func, ast.Attribute):
            continue
        if c.func.attr == "groupby" and isinstance(c.func.value, ast.Name) and c.args:
            table = scope.get(c.func.value.id)
            try:
                by = ast.literal_eval(c.args[0])
            except ValueError:
                return None
        elif c.func.attr in ("agg", "aggregate"):
            for a in c.args:
                if isinstance(a, ast.Dict):
                    for k, v in zip(a.keys, a.values):
                        if isinstance(k, ast.Constant) and isinstance(v, ast.Constant):
                            how[k.value] = (k.value, v.value)
                elif isinstance(a, ast.Constant):
                    how[x], how[y] = (x, a.value), (y, a.value)
            for k in c.keywords:
                if isinstance(k.value, ast.Tuple) and len(k.value.elts) == 2 and all(isinstance(e, ast.Constant) for e in k.value.elts):
                    how[k.arg] = tuple(e.value for e in k.value.elts)
        elif c.func.attr in ("sum", "mean", "first", "last"):
            how.setdefault(x, (x, c.func.attr))
            how.setdefault(y, (y, c.func.attr))
    if table is None or by is None or x not in how or y not in how or type(table).__name__ != "DataFrame":
        return None
    (cx, fx), (cy, fy) = how[x], how[y]
    if "sum" not in (fx, fy) or not {fx, fy} <= {"sum", "mean", "first", "last", "max", "min"}:
        return None
    try:
        for c, f in ((cx, fx), (cy, fy)):
            if f == "sum" and {fx, fy} != {"sum"}:
                continue
            groups = table.groupby(by)[c]
            if (groups.nunique() > 1).any() or (f == "sum" and (groups.size() > 1).any()):
                # The sum of one column times the last value of the other: all shares at the price of today, or hours at the rate of the last day.
                if "last" in (fx, fy):
                    last = cy if fy == "last" else cx
                    return f"{look.text(n)} in line {n.lineno} multiplies the {fx} of {cx} with the {fy} of {cy} in each group, and {last} is not the same in every row of a group. If each row has its own {last}, like the hours of each day and their rate: Multiply in every single row and add up the products, then write the result again. If the last {last} counts for all of it, like the price of today for the value of a holding, the line is right: go on."
                return f"Wrong total in line {n.lineno}: {look.text(n)} multiplies the {fx} of {cx} with the {fy} of {cy} in each group. That is not the sum of {cx} times {cy}, because the rows of a group differ. {fix}"
    except Exception:
        pass
    return None
