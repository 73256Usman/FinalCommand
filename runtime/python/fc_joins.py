"""Lookups of a script that never found anything.

paid.get(unit, 0) gives 0 for every unit when the names in paid are written in another way. Nothing crashes,
and the result looks right. After the script has ended, its own names show whether that happened.
"""
import ast
import re
import sys


def _keys(value, field=None):
    """The things that a loop over this value gives, or that a lookup in it can find."""
    kind = type(value).__name__
    if kind == "DataFrame":
        return set(value[field].dropna().tolist()) if field is not None and field in value.columns else set()
    if kind == "Series":
        return set(value.index.tolist()) if field is None else set()
    if isinstance(value, dict) and field is None:
        return set(value)
    if isinstance(value, (list, tuple, set, frozenset)):
        if field is None:
            return {x for x in value if isinstance(x, (str, int, float))}
        return {x[field] for x in value if isinstance(x, dict) and isinstance(x.get(field), (str, int, float))}
    return set()


def _alike(a, b):
    """True when many things of one side stand in the other, only written differently."""
    flat = lambda x: re.sub(r"[\W_]+", "", str(x)).casefold()
    left, right = list(a)[:300], {flat(x) for x in list(b)[:300]}
    right.discard("")
    whole = "\n".join(right)
    # "A-1" and "a1", "Smith" and "Ana Smith", "Cedar 7" and "7".
    same = sum(1 for x in left if (y := flat(x)) and (y in right or (len(y) > 3 and y in whole) or right.intersection(re.split(r"[\W_]+", str(x).casefold()))))
    return same >= max(2, len(left) * 0.4)


def _show(keys):
    return ", ".join(repr(k)[:40] for k in sorted(keys, key=str)[:3])


def _text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, (str, int)) else None


def never(source, scope):
    tree, said, comes = ast.parse(source), [], {}
    values, again = {}, {}

    def loop(target, over):
        names = target.elts if isinstance(target, ast.Tuple) else [target]
        if isinstance(over, ast.Call) and isinstance(over.func, ast.Name) and over.func.id in ("sorted", "list", "set", "reversed") and over.args:
            over = over.args[0]
        if isinstance(over, ast.Call) and isinstance(over.func, ast.Attribute) and over.func.attr in ("items", "keys", "iterrows") and isinstance(over.func.value, ast.Name):
            name, first = over.func.value.id, names[0]
            if over.func.attr == "iterrows" and len(names) == 2 and isinstance(names[1], ast.Name):
                comes.setdefault(names[1].id, []).append((name, True))
            elif isinstance(first, ast.Name):
                comes.setdefault(first.id, []).append((name, False))
                if over.func.attr == "items" and len(names) == 2 and isinstance(names[1], ast.Name):
                    values.setdefault(names[1].id, set()).add(name)
        elif isinstance(over, ast.Name) and isinstance(target, ast.Name):
            comes.setdefault(target.id, []).append((over.id, True))

    def source_of(node):
        """The name and the keys that this expression runs through."""
        field = None
        # tenant = data["tenant"] and then paid.get(tenant): the name in between is the same thing.
        for _ in range(3):
            if isinstance(node, ast.Name) and len(again.get(node.id, [])) == 1 and node.id not in comes:
                node = again[node.id][0]
        if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and len(values.get(node.value.id, ())) == 1:
            name, field = next(iter(values[node.value.id])), _text(node.slice)
            inner = scope.get(name)
            if field is None or not isinstance(inner, dict):
                return None
            return f"{name}[…][{field!r}]", {v[field] for v in inner.values() if isinstance(v, dict) and isinstance(v.get(field), (str, int, float))}
        if isinstance(node, ast.Subscript):
            node, field = node.value, _text(node.slice)
            if field is None:
                return None
        if not isinstance(node, ast.Name) or len(comes.get(node.id, [])) != 1:
            return None
        name, rows = comes[node.id][0]
        if name not in scope or (field is not None and not rows):
            return None
        return (f"{name}[{field!r}]" if field is not None else name), _keys(scope[name], field)

    def compare(left, right, how, sure):
        (a, one), (b, two) = left, right
        if len(one) < 2 or len(two) < 2 or one & two or not (sure or _alike(one, two) or _alike(two, one)):
            return
        hint = " They are the same things written differently, so bring both to one form first." if _alike(one, two) or _alike(two, one) else " If that is not meant, compare the two."
        line = f"{how} found nothing for any of the {len(one)} entries of {a}: {a} holds {_show(one)}, {b} holds {_show(two)}.{hint}"
        if line not in said:
            said.append(line)

    for node in ast.walk(tree):
        if isinstance(node, (ast.For, ast.comprehension)):
            loop(node.target, node.iter)
        elif isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            again.setdefault(node.targets[0].id, []).append(node.value)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            owner = node.func.value.id if isinstance(node.func.value, ast.Name) else None
            if node.func.attr == "get" and owner in scope and isinstance(scope[owner], dict) and node.args:
                got = source_of(node.args[0])
                if got and got[0] != owner:
                    compare(got, (owner, _keys(scope[owner])), f"{owner}.get({ast.unparse(node.args[0])})", True)
            elif node.func.attr == "map" and isinstance(node.func.value, ast.Subscript) and len(node.args) == 1 and isinstance(node.args[0], ast.Name):
                frame, field, table = node.func.value.value, _text(node.func.value.slice), node.args[0].id
                if isinstance(frame, ast.Name) and frame.id in scope and field is not None and isinstance(scope.get(table), dict):
                    compare((f"{frame.id}[{field!r}]", _keys(scope[frame.id], field)), (table, _keys(scope[table])), f"map({table})", True)
            elif node.func.attr == "merge":
                names = ([owner] if owner in scope and type(scope[owner]).__name__ == "DataFrame" else []) + [x.id for x in node.args if isinstance(x, ast.Name)]
                more = {k.arg: k.value for k in node.keywords}
                left, right = (_text(more.get(k) or more.get("on")) for k in ("left_on", "right_on"))
                if len(names) >= 2 and names[0] in scope and names[1] in scope and left is not None and right is not None:
                    compare((f"{names[0]}[{left!r}]", _keys(scope[names[0]], left)), (f"{names[1]}[{right!r}]", _keys(scope[names[1]], right)), "merge", True)
        elif isinstance(node, ast.Compare) and len(node.ops) == 1 and isinstance(node.ops[0], (ast.In, ast.NotIn)) and isinstance(node.comparators[0], ast.Name):
            # A list of exceptions may well match nothing. It only counts when both sides look alike.
            table, got = node.comparators[0].id, source_of(node.left)
            if got and table in scope and got[0] != table:
                compare(got, (table, _keys(scope[table])), f"{ast.unparse(node)[:60]}: the search", False)
    return said[:3]


def report():
    main = sys.modules.get("__main__")
    try:
        # Python has already taken __file__ away at this moment.
        with open(sys.argv[0], encoding="utf-8-sig") as f:
            source = f.read()
        return never(source, vars(main)) if len(source) < 200_000 else []
    except Exception:
        return []
