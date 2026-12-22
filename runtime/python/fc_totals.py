"""The numbers of a finished table against the rows they came from, however the script was written."""
import os
import re
import time

import fc_typed

_KINDS = (".csv", ".tsv", ".json")
_LIMIT = 1.0


def _book(path):
    """Rows of the first sheet."""
    import openpyxl

    rows = list(openpyxl.load_workbook(path, data_only=True).active.iter_rows(max_row=2000, values_only=True))
    head = [str(h) for h in rows[0]] if rows else []
    return [dict(zip(head, r)) for r in rows[1:] if any(c is not None for c in r)]


def _numbers(records, column):
    """The column as numbers, or None when it holds anything else."""
    out = []
    for r in records:
        v = r.get(column)
        if isinstance(v, str):
            v = re.sub(r"^\s*(?:EUR|USD|GBP|[€$£])\s*|\s*(?:EUR|USD|GBP|[€$£])\s*$", "", v)
        v = fc_typed._cell(v) if v not in (None, "") else None
        if not isinstance(v, float):
            return None
        out.append(v)
    return out


def _name(value):
    return " ".join(str(value or "").split()).lower()


def _groups(records):
    """For each column that repeats its words: {word: [row numbers]}."""
    for column in list(records[0])[:8]:
        rows = {}
        for i, r in enumerate(records):
            rows.setdefault(_name(r.get(column)), []).append(i)
        if 2 <= len(rows) < len(records) and not all(isinstance(fc_typed._cell(k), float) for k in rows):
            yield rows


def _judge(result, sources, name):
    keys = [[_name(r.get(c)) for r in result] for c in list(result[0])[:4]]
    wanted = {c: _numbers(result, c) for c in result[0]}
    for records, where in sources:
        numbers = {c: v for c in list(records[0])[:14] if c is not None and (v := _numbers(records, c))}
        if len(numbers) < 2:
            continue
        for rows in _groups(records):
            for key in keys:
                at = [i for i, k in enumerate(key) if k in rows]
                if len(at) < 3 or len(at) < 0.6 * len(key):
                    continue
                names = list(numbers)
                for n, a in enumerate(names):
                    for b in names[n + 1:]:
                        x, y = numbers[a], numbers[b]
                        both = [(i, sum(x[j] for j in rows[key[i]]), sum(y[j] for j in rows[key[i]]), sum(x[j] * y[j] for j in rows[key[i]]), len(rows[key[i]])) for i in at]
                        for column, got in wanted.items():
                            if not got:
                                continue
                            near = lambda i, v: abs(got[i] - v) <= max(0.011, abs(v) * 1e-6)
                            for made, said in ((lambda p, q, c: p * q, f"the sum of {a} times the sum of {b}"), (lambda p, q, c: p * q / c, f"the sum of one and the average of the other of {a} and {b}")):
                                hit = [t for t in both if near(t[0], made(t[1], t[2], t[4])) and not near(t[0], t[3])]
                                if len(hit) >= 3 and len(hit) >= 0.6 * len(both):
                                    i, _, _, true, _ = hit[0]
                                    return (
                                        f"Wrong total in {name}: {column} is {said}. The sum of the products is not the product of the sums. For {result[i].get(next(iter(result[0])))} it says {fc_typed._said(got[i])}, but {a} times {b}, row by row, added up over {where}, is {fc_typed._said(true)}."
                                        " Multiply in every single row and add up the products, then write the result again."
                                    )
    return ""


def report(made, seen=()):
    """made: files that the script wrote. seen: files that it opened to read."""
    root = os.environ.get("FC_ROOT") or os.getcwd()
    low = {os.path.normcase(os.path.abspath(p)) for p in made}
    short = lambda p: os.path.relpath(p, root).replace(os.sep, "/")
    results = []
    for path in list(low)[:12]:
        try:
            if path.endswith(_KINDS) and os.path.getsize(path) < 1 << 20:
                results.append((path, fc_typed._records(path)))
            elif path.endswith(".xlsx") and os.path.getsize(path) < 1 << 20:
                results.append((path, _book(path)))
        except Exception:
            pass
    results = [(p, r) for p, r in results if 3 <= len(r) <= 2000]
    if not results:
        return []
    # Files with the same columns are one table in several parts, such as one for each week.
    parts, end = {}, time.time() + _LIMIT
    # The files that were read come first. An earlier script may have added them up, so the others of the project follow.
    for path in dict.fromkeys(os.path.normcase(os.path.abspath(p)) for p in [*seen, *fc_typed._files(root, low)]):
        if time.time() > end:
            break
        try:
            if path in low or os.path.getsize(path) > 4 << 20:
                continue
            records = _book(path) if path.endswith(".xlsx") else fc_typed._records(path) if path.endswith(_KINDS) else []
        except Exception:
            continue
        if records:
            parts.setdefault(tuple(map(str, records[0])), []).append((path, records))
    sources = []
    for files in parts.values():
        records = [r for _, rows in files for r in rows]
        if len(records) <= 50000:
            sources.append((records, short(files[0][0]) + (f" and {len(files) - 1} more files" if len(files) > 1 else "")))
    out = []
    for path, records in results:
        try:
            said = sources and _judge(records, sources, short(path))
        except Exception:
            said = ""
        if said:
            out.append(said)
    return out[:2]
