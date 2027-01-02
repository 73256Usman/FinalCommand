"""COUNT(*) with GROUP BY on the number of each row is 1 in every row. A small model reads the first row as the whole count."""
import re

_said = []


def ones(sql, columns, rows):
    """A sentence about such a result, or nothing."""
    group = re.search(r"\bgroup\s+by\s+(.+?)(?=\border\b|\bhaving\b|\blimit\b|[;)]|$)", sql, re.I | re.S)
    if len(rows) < 2 or not group:
        return ""
    found = {}
    by = " ".join(group.group(1).split())
    parts = [p.strip().lower() for p in by.split(",")]
    for kind, what, name in re.findall(r"\b(count|sum)\s*\(([^()]*)\)\s+(?:as\s+)?[\"\[`]?(?!from\b)(\w+)", sql, re.I):
        # COUNT(DISTINCT status) and COUNT(note) are 1 for a group of many rows as well.
        if kind.lower() == "sum" or re.fullmatch(r"\s*(?:\*|\d+)\s*", what) or what.strip().lower() in parts:
            found.setdefault(kind.lower(), []).append(name)
    at = {str(c).lower(): i for i, c in enumerate(columns)}
    whole = r"count(?:_star)?\s*\(\s*(?:\*|\d+|" + "|".join(map(re.escape, parts)) + r")?\s*\)"
    counts = [at[n.lower()] for n in found.get("count", []) if n.lower() in at] or [i for i, c in enumerate(columns) if re.fullmatch(whole, str(c), re.I)]
    if not counts or any(row[counts[0]] != 1 for row in rows):
        return ""
    said = f"GROUP BY {by} puts each row into a group of its own, so the count is 1 in every line. All {len(rows)} lines together are {len(rows)}"
    for name in found.get("sum", []):
        i = at.get(name.lower())
        if i is not None and all(isinstance(row[i], (int, float)) for row in rows):
            total = sum(row[i] for row in rows)
            said += f", and {name} is " + (str(total) if isinstance(total, int) else f"{round(total, 6 if abs(total) < 1e6 else 2):.15g}")
    return said + ". Leave GROUP BY out to get the whole."


def moved(was, now):
    """df.columns = [...] gives new names from left to right and moves no column. With names that stood somewhere else before, each of them says what another
    column holds: "WTD ST%" was added at the end, and its name then stood over the quantities of the month."""
    was, now = list(was), list(now)
    if len(was) != len(now) or len(set(map(str, was))) < len(was) or len(set(map(str, now))) < len(now):
        return ""
    wrong = [(n, was.index(n), i) for i, n in enumerate(now) if isinstance(n, str) and n in was and was.index(n) != i]
    if not wrong or len(wrong) == 1 and len(now) < 3:
        return ""
    some = "; ".join(f'"{n[:40]}" was column {a + 1} and is now the name of column {b + 1}, which was "{str(was[b])[:40]}"' for n, a, b in wrong[:3])
    return f"The new names went over other values, because df.columns = [...] only renames from left to right and moves nothing: {some}{f'; and {len(wrong) - 3} more' if len(wrong) > 3 else ''}. To rename, use df.rename(columns={{'old': 'new'}}). To bring the columns into another order, use df = df[['first', 'second']] with the names they have."


def watch():
    """pandas is only touched when the script itself loads it."""
    import importlib.abc
    import importlib.util
    import os
    import sys

    todo = ["pandas.core.frame", "pandas.io.sql"]

    class Finder(importlib.abc.MetaPathFinder):
        def find_spec(self, name, path, target=None):
            if name not in todo:
                return None
            todo.remove(name)
            if not todo:
                sys.meta_path.remove(self)
            # It asks the others and not itself again: the name is off the list already.
            spec = importlib.util.find_spec(name)
            if spec and spec.loader:
                run = spec.loader.exec_module

                def exec_module(module):
                    run(module)
                    if name == "pandas.core.frame":
                        return naming(module.DataFrame)
                    for which in ("read_sql_query", "read_sql"):
                        setattr(module, which, wrap(getattr(module, which)))

                spec.loader.exec_module = exec_module
            return spec

    def naming(table):
        real, own = getattr(table, "_set_axis", None), os.path.abspath(sys.argv[0]) if sys.argv else ""

        if real is None:
            return

        def _set_axis(self, axis, labels):
            try:
                frame = sys._getframe(1)
                frame = frame.f_back if frame.f_code.co_name == "__setattr__" else frame
                # Only what the script itself writes. pandas names its own tables this way all the time.
                if axis == 0 and frame and os.path.abspath(frame.f_code.co_filename) == own:
                    said = moved(self.columns, labels)
                    if said and said not in _said:
                        _said.append(said)
            except Exception:
                pass
            return real(self, axis, labels)

        table._set_axis = _set_axis

    def wrap(read):
        import functools

        @functools.wraps(read)
        def reading(sql, *rest, **more):
            out = read(sql, *rest, **more)
            try:
                if isinstance(sql, str) and hasattr(out, "columns") and len(out) < 500:
                    said = ones(sql, list(out.columns), out.values.tolist())
                    if said and said not in _said:
                        _said.append(said)
            except Exception:
                pass
            return out

        return reading

    sys.meta_path.insert(0, Finder())


def report():
    return _said[:2]
