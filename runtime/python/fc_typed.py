"""Data typed into a script that a file of the project holds with another value."""
import ast
import csv
import datetime
import json
import os
import re

_SKIP = {"node_modules", ".git", "__pycache__", ".venv"}


def _plain(node):
    """A value that was typed: a word, a number, a date. None for everything else."""
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        value = _plain(node.operand)
        return -value if isinstance(value, float) else None
    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool) or node.value is None:
            return None
        return float(node.value) if isinstance(node.value, (int, float)) else _cell(node.value) if isinstance(node.value, str) else None
    if isinstance(node, ast.Call):
        name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
        if name in ("date", "datetime") and 3 <= len(node.args) <= 7 and all(isinstance(a, ast.Constant) and isinstance(a.value, int) for a in node.args):
            try:
                return datetime.date(*[a.value for a in node.args[:3]])
            except ValueError:
                return None
        if name in ("Decimal", "float", "int", "Timestamp", "fromisoformat") and len(node.args) == 1:
            return _plain(node.args[0])
    return None


def _cell(text):
    """The same value in one form, whether it was typed or read."""
    if isinstance(text, bool) or text is None:
        return None
    if isinstance(text, (int, float)):
        return float(text)
    text = str(text).strip()
    if re.fullmatch(r"-?\d+(?:\.\d+)?|-?\d{1,3}(?:,\d{3})+(?:\.\d+)?", text):
        return float(text.replace(",", ""))
    if re.fullmatch(r"\d{4}-\d\d-\d\d(?:[T ][\d:.]+)?", text):
        try:
            return datetime.date.fromisoformat(text[:10])
        except ValueError:
            pass
    return text


def _tables(tree):
    """Typed tables as (name, line, {row: {field: value}}). A field is a name or a position."""
    out = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.Assign, ast.AnnAssign)) or not isinstance(node.value, (ast.Dict, ast.List, ast.Tuple)):
            continue
        to = node.targets[0] if isinstance(node, ast.Assign) else node.target
        name = getattr(to, "id", "") or getattr(to, "attr", "")
        rows = {}
        if isinstance(node.value, ast.Dict):
            pairs = [(k.value, v) for k, v in zip(node.value.keys, node.value.values) if isinstance(k, ast.Constant) and isinstance(k.value, str)]
        else:
            pairs = []
            for row in node.value.elts:
                if isinstance(row, (ast.Tuple, ast.List)) and len(row.elts) > 1 and isinstance(row.elts[0], ast.Constant) and isinstance(row.elts[0].value, str):
                    pairs.append((row.elts[0].value, ast.Tuple(row.elts[1:], ast.Load())))
                elif isinstance(row, ast.Dict) and row.values and isinstance(row.values[0], ast.Constant) and isinstance(row.values[0].value, str):
                    pairs.append((row.values[0].value, ast.Dict(row.keys[1:], row.values[1:])))
        for key, value in pairs:
            if isinstance(value, ast.Dict):
                fields = {k.value: _plain(v) for k, v in zip(value.keys, value.values) if isinstance(k, ast.Constant)}
            elif isinstance(value, (ast.Tuple, ast.List)):
                fields = {i: _plain(v) for i, v in enumerate(value.elts)}
            else:
                fields = {name: _plain(value)}
            fields = {k: v for k, v in fields.items() if v is not None}
            if fields:
                rows[key.strip().lower()] = (key, fields)
        if len(rows) >= 3:
            out.append((name, node.lineno, rows))
    return out


def _records(path):
    if path.lower().endswith(".json"):
        with open(path, encoding="utf-8-sig") as f:
            data = json.load(f)
        if isinstance(data, dict) and data and all(not isinstance(v, (dict, list)) for v in data.values()):
            stem = os.path.splitext(os.path.basename(path))[0]
            return [{"": k, stem: v} for k, v in data.items()]
        if isinstance(data, dict) and data and all(isinstance(v, dict) for v in data.values()):
            return [{"": k, **v} for k, v in data.items()]
        if isinstance(data, dict):
            data = next((v for v in data.values() if isinstance(v, list) and v and isinstance(v[0], dict)), [])
        return [r for r in data if isinstance(r, dict)] if isinstance(data, list) else []
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        head = f.readline()
        f.seek(0)
        mark = max(",;\t", key=head.count)
        return list(csv.DictReader(f, delimiter=mark))


def _files(root, made):
    from fc_seen import may_look, walk

    looked, out = 0, []
    for top, folders, files in walk(root):
        folders[:] = [f for f in folders if f not in _SKIP]
        looked += len(files) + 1
        if looked > 4000 or len(out) >= 60:
            break
        for f in files:
            path = os.path.join(top, f)
            if f.lower().endswith((".csv", ".tsv", ".json")) and os.path.normcase(path) not in made and may_look(path) and os.path.getsize(path) < 1 << 20:
                out.append(path)
    return out[:60]


def _stem(word):
    return re.sub(r"[^a-z]", "", str(word).lower()).rstrip("s")


_CHANGE = re.compile(r"(?i)(?:^|_)(?:new|old|updat|target|chang|correct|fix|adjust|goal|forecast|expected_?new|raise|discount)")


def _alike(field, column):
    a, b = _stem(field), _stem(column)
    return len(a) > 2 and len(b) > 2 and (a == b or a.endswith(b) or a.startswith(b) or b.startswith(a) or b.endswith(a))


def _said(value):
    return value.isoformat() if isinstance(value, datetime.date) else f"{value:g}" if isinstance(value, float) and abs(value) < 1e6 else f"{value:.2f}".rstrip("0").rstrip(".") if isinstance(value, float) else str(value)[:40]


def _against(table, records, name):
    """The rows of one table that a file knows with another value."""
    title, line, rows = table
    if _CHANGE.search(title):
        return ""
    if len(records) > 20000 or not records:
        return ""
    for column in list(records[0])[:4]:
        known = {}
        for r in records:
            known.setdefault(str(r.get(column) or "").strip().lower(), []).append(r)
        both = [k for k in rows if len(known.get(k, ())) == 1]
        # Rows that stand in the file more than once are bookings, not facts about a thing.
        if len(both) < 3 or len(both) < 0.6 * len(rows):
            continue
        for field in dict.fromkeys(f for k in both for f in rows[k][1]):
            typed = {k: rows[k][1][field] for k in both if field in rows[k][1]}
            for other in records[0]:
                if other == column:
                    continue
                pairs = [(k, v, _cell(known[k][0].get(other))) for k, v in typed.items()]
                pairs = [p for p in pairs if p[2] not in (None, "") and type(p[1]) is type(p[2])]
                if len(pairs) < 3:
                    continue
                wrong = [p for p in pairs if (abs(p[1] - p[2]) > 0.006 if isinstance(p[1], float) else p[1] != p[2])]
                right = len(pairs) - len(wrong)
                named = _alike(field, other)
                # Another wording of a text is no other fact. A number or a date is.
                if not wrong or isinstance(pairs[0][1], str) and right < 0.6 * len(pairs) or not (right >= max(2, 0.4 * len(pairs)) or named):
                    continue
                shown = "; ".join(f"{rows[k][0]}: typed {_said(v)}, the file says {_said(w)}" for k, v, w in wrong[:4])
                return (
                    f"Typed values that a file contradicts: {title or 'the table'} in line {line} holds {len(wrong)} of {len(pairs)} values that differ from {other} in {name}. {shown}."
                    f" Do not type data from memory. Let the script read {name} and use its values, then write every result of this script again. If the request itself gives these values, they are right, go on."
                )
    return ""


def report(source, made=(), read=()):
    """Remarks for a finished script. Costs nothing unless a table was typed into it."""
    if len(re.findall(r"[\"'][^\"'\n]{1,80}[\"']\s*[:,]", source)) < 3:
        return []
    try:
        tables = _tables(ast.parse(source))
    except (SyntaxError, ValueError):
        return []
    if not tables:
        return []
    root, out = os.environ.get("FC_ROOT") or os.getcwd(), []
    # Who reads the old values and types others beside them means new values.
    made = {os.path.normcase(os.path.abspath(p)) for p in (*made, *read)}
    for path in _files(root, made):
        try:
            records = _records(path)
        except Exception:
            continue
        for table in list(tables):
            said = _against(table, records, os.path.relpath(path, root).replace(os.sep, "/"))
            if said:
                out.append(said)
                tables.remove(table)
        if not tables or len(out) > 1:
            break
    return out[:2]
