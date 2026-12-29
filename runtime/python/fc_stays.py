"""Does a script stay in the project, and is all that it makes a table, a text or a picture?

fc_quiet.py has said before that a script only calculates, reads and writes files. In Auto its guard also watches where.
With full access nothing watches, so a script that the app makes the model run has to show it in its own text.
Everything that is written has to stand there as a plain name. What cannot be worked out here counts as "no".

Input: JSON with "code" and "given", the paths of the attached copies as the app named them. They may be read.
Output: JSON with the names that the script writes, or null.
"""
import ast
import itertools
import json
import re
import sys

DATA = set("csv tsv txt json jsonl ndjson xlsx png jpg jpeg gif bmp webp tif tiff".split())
# A name that ends like these is a file. Any other one than a data file ends the look, wherever it stands.
ENDING = re.compile(r"\.([A-Za-z]\w{0,9})(?=[\s.]*$|:)")
OUTSIDE = re.compile(r"^\s*(?:[\\/~]|[A-Za-z]:(?!\s)|file:)|(?:^|[\\/])\s*\.\.[\s.]*(?:[\\/]|$)|^\s*:[\\/]|%[A-Za-z_]{3,}%|\$\{?[A-Za-z_]")
# Ways to a place that does not stand in the text, and to letters that are only put together while the script runs.
WAYS = set(
    "home expanduser expandvars environ environb getenv parent parents pardir curdir sep altsep dirname with_name with_stem with_suffix joinpath drive root anchor "
    "argv executable prefix gettempdir chdir fchdir relpath decode fromhex b64decode unhexlify translate maketrans swapcase tobytes".split()
)
LETTERS = set("chr bytes bytearray getattr __file__".split())
MAKES = {"to_csv": 0, "to_json": 0, "to_excel": 0, "to_html": 0, "to_markdown": 0, "to_latex": 0, "to_string": 0, "to_xml": 0, "save": 0, "savefig": 0, "savetxt": 0, "ExcelWriter": 0, "write_text": -1, "write_bytes": -1, "touch": -1, "mkdir": -1, "makedirs": 0}
GOALS = {"path_or_buf", "path_or_buffer", "excel_writer", "buf", "fname", "file", "filename", "path", "fp", "name"}
# Other ways to make a file. Nobody needs them for a table.
NEVER = set("savez savez_compressed plot tofile FileIO TextIOWrapper BufferedWriter BufferedRandom open_code imsave PdfPages PdfWriter PdfMerger writestr HDFStore symlink link".split())
MOST = 60


class No(Exception):
    pass


def outside(text, given):
    return bool(OUTSIDE.search(text)) and text.strip().replace("\\", "/").lower() not in given


def wrong(text, given):
    if outside(text, given):
        return True
    end = ENDING.search(text)
    return bool(end) and end.group(1).lower() not in DATA


def look(code, given):
    tree = ast.parse(code)
    up = {c: n for n in ast.walk(tree) for c in ast.iter_child_nodes(n)}
    values, unknown, handles, later = {}, set(), set(), []

    def bind(target, source):
        if isinstance(target, ast.Name):
            if source is None:
                unknown.add(target.id)
            else:
                values.setdefault(target.id, []).append(source)
        elif isinstance(target, ast.Starred):
            bind(target.value, None)
        elif isinstance(target, (ast.Tuple, ast.List)):
            rows = source if isinstance(source, list) else [source]
            for i, t in enumerate(target.elts):
                for r in rows:
                    bind(t, r.elts[i] if isinstance(r, (ast.Tuple, ast.List)) and len(r.elts) == len(target.elts) and not any(isinstance(x, ast.Starred) for x in r.elts) else None)

    def opens(node):
        return isinstance(node, ast.Call) and (isinstance(node.func, ast.Name) and node.func.id == "open" or isinstance(node.func, ast.Attribute) and node.func.attr in ("open", "ExcelWriter"))

    def loop(target, over, seen=()):
        if isinstance(over, (ast.List, ast.Tuple, ast.Set)) and not any(isinstance(e, ast.Starred) for e in over.elts):
            for e in over.elts:
                bind(target, e)
        elif isinstance(over, ast.Call) and isinstance(over.func, ast.Name) and over.func.id == "range":
            bind(target, ast.Constant("0"))
        elif isinstance(over, ast.Name) and over.id not in seen:
            later.append((target, over))
        else:
            for n in ast.walk(target):
                if isinstance(n, ast.Name):
                    unknown.add(n.id)

    for n in ast.walk(tree):
        if isinstance(n, ast.Assign):
            for t in n.targets:
                if isinstance(t, ast.Name) and opens(n.value):
                    handles.add(t.id)
                else:
                    bind(t, n.value)
        elif isinstance(n, (ast.AnnAssign, ast.NamedExpr)):
            bind(n.target, n.value)
        elif isinstance(n, ast.AugAssign):
            bind(n.target, None)
        elif isinstance(n, (ast.For, ast.AsyncFor, ast.comprehension)):
            loop(n.target, n.iter)
        elif isinstance(n, ast.withitem) and n.optional_vars is not None:
            if isinstance(n.optional_vars, ast.Name) and opens(n.context_expr):
                handles.add(n.optional_vars.id)
            else:
                bind(n.optional_vars, None)
        elif isinstance(n, ast.arg):
            unknown.add(n.arg)
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            unknown.add(n.name)
        elif isinstance(n, ast.ExceptHandler) and n.name:
            unknown.add(n.name)
        elif isinstance(n, (ast.Global, ast.Nonlocal, ast.Match)):
            raise No
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            for a in n.names:
                # Under another name, or without its module, a way to write would not be seen for what it is.
                last = a.name.split(".")[-1]
                if last in NEVER or last in WAYS or last in LETTERS or isinstance(n, ast.ImportFrom) and (last in MAKES and last != "ExcelWriter" or last == "dump" or last in ("Path", "ExcelWriter") and a.asname):
                    raise No
                unknown.add(a.asname or a.name.split(".")[0])
    # "cols = ['Income', 'Balance']" and then a loop over it: fine as long as nothing changes the list.
    for target, over in later:
        rows, plain = values.get(over.id, []), over.id not in unknown and over.id not in handles
        for n in ast.walk(tree):
            if isinstance(n, ast.Name) and n.id == over.id:
                above = up.get(n)
                if isinstance(above, ast.Attribute) or isinstance(above, ast.Subscript) and above.value is n and not isinstance(above.ctx, ast.Load) or isinstance(above, ast.Assign) and above.value is n or isinstance(above, ast.Call) and not (isinstance(above.func, ast.Name) and above.func.id in ("len", "print", "list", "sorted", "enumerate", "zip")):
                    plain = False
        loop(target, rows[0] if plain and len(rows) == 1 and isinstance(rows[0], (ast.List, ast.Tuple)) else over, (over.id,))
    unknown |= {h for h in handles if h in values}
    paths = "Path" not in values and "Path" in unknown

    def text(node, deep=0):
        """Every text that this can be. Raises No where that is not plain."""
        if deep > 12:
            raise No
        out = None
        if isinstance(node, ast.Constant) and isinstance(node.value, (str, int)) and not isinstance(node.value, bool):
            out = [str(node.value)]
        elif isinstance(node, ast.Name) and node.id in values and node.id not in unknown:
            out = [t for v in values[node.id] for t in text(v, deep + 1)]
        elif isinstance(node, ast.JoinedStr):
            parts = []
            for v in node.values:
                if isinstance(v, ast.FormattedValue):
                    if v.format_spec is not None or v.conversion not in (-1, 115):
                        raise No
                    v = v.value
                parts.append(text(v, deep + 1))
            out = joined(parts, "")
        elif isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Div)):
            out = joined([text(node.left, deep + 1), text(node.right, deep + 1)], "" if isinstance(node.op, ast.Add) else "/")
        elif isinstance(node, ast.Call) and not node.keywords:
            f, args = node.func, node.args
            if (isinstance(f, ast.Name) and f.id == "Path" and paths or isinstance(f, ast.Attribute) and f.attr == "Path" or isinstance(f, ast.Attribute) and f.attr == "join" and isinstance(f.value, ast.Attribute) and f.value.attr == "path") and args:
                out = joined([text(a, deep + 1) for a in args], "/")
            elif isinstance(f, ast.Name) and f.id == "str" and "str" not in values and "str" not in unknown and len(args) == 1:
                out = text(args[0], deep + 1)
            elif isinstance(f, ast.Attribute) and (f.attr in ("lower", "upper", "title", "strip") and not args or f.attr == "replace" and len(args) == 2):
                out = [getattr(t, f.attr)(*a) for t in text(f.value, deep + 1) for a in itertools.product(*(text(x, deep + 1) for x in args))]
        if out is None or not out or len(out) > MOST:
            raise No
        return out

    def joined(parts, by):
        n = 1
        for p in parts:
            n *= len(p)
        if n > MOST:
            raise No
        return [by.join(p) for p in itertools.product(*parts)]

    made = []

    def goal(node, folder=False):
        if isinstance(node, ast.Name) and node.id in handles and node.id not in unknown:
            return
        if isinstance(node, ast.Attribute) and node.attr in ("stdout", "stderr") and isinstance(node.value, ast.Name) and node.value.id == "sys":
            return
        for t in text(node):
            end = re.search(r"[^\\/.\s][^\\/]*\.(\w+)$", t)
            # A hidden folder or file mostly holds settings, and a colon names a hidden stream.
            if OUTSIDE.search(t) or ":" in t or re.search(r"(?:^|[\\/])\.(?=[^\\/])", t) or not folder and not (end and end.group(1).lower() in DATA):
                raise No
            made.append(t)

    # What is only printed names no place.
    prints = "print" not in values and "print" not in unknown

    def shown(node):
        while node in up:
            above = up[node]
            if isinstance(above, ast.Call):
                return prints and isinstance(above.func, ast.Name) and above.func.id == "print" and (node in above.args or isinstance(node, ast.keyword) and node.arg in ("sep", "end"))
            if isinstance(above, (ast.stmt, ast.NamedExpr, ast.comprehension)):
                return False
            node = above
        return False

    def piece(node):
        """A later part of a text that is known as a whole. The whole is looked at by itself."""
        above = up.get(node)
        if not (isinstance(above, ast.JoinedStr) and above.values[0] is not node or isinstance(above, ast.BinOp) and above.right is node):
            return False
        try:
            return bool(text(above))
        except No:
            return False

    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and (n.id in LETTERS or n.id in NEVER) or isinstance(n, ast.Attribute) and (n.attr in WAYS or n.attr in NEVER):
            raise No
        if isinstance(n, ast.Constant) and isinstance(n.value, bytes) or isinstance(n, ast.BinOp) and isinstance(n.op, ast.Mod) and isinstance(n.left, (ast.Constant, ast.JoinedStr)) and isinstance(getattr(n.left, "value", ""), str) and not shown(n):
            raise No
        if isinstance(n, (ast.Constant, ast.JoinedStr, ast.BinOp, ast.Call)) and not shown(n):
            if isinstance(n, ast.Constant):
                if isinstance(n.value, str) and not piece(n) and wrong(n.value, given):
                    raise No
            else:
                try:
                    whole = text(n)
                except No:
                    whole = []
                if any(wrong(t, given) for t in whole):
                    raise No
        if isinstance(n, ast.Attribute) and (n.attr in MAKES or n.attr in ("open", "write", "writelines", "dump")):
            call = up.get(n)
            if not (isinstance(call, ast.Call) and call.func is n):
                raise No
        if not isinstance(n, ast.Call):
            continue
        f = n.func
        # "{}/{}".format(...): what comes out of it is not known here.
        if isinstance(f, ast.Attribute) and f.attr in ("format", "format_map") and not shown(n) and not (isinstance(f.value, ast.Constant) and isinstance(f.value.value, str) and not re.search(r"[\\/]", f.value.value)):
            raise No
        name = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else ""
        if any(k.arg is None for k in n.keywords) and (name in MAKES or name in ("open", "dump")):
            raise No
        named = [k.value for k in n.keywords if k.arg in GOALS]
        if name == "open":
            on_path = isinstance(f, ast.Attribute) and not (isinstance(f.value, ast.Name) and f.value.id in ("io", "Image", "pdfplumber"))
            mode = next((k.value for k in n.keywords if k.arg == "mode"), None) or (n.args[0 if on_path else 1] if len(n.args) > (0 if on_path else 1) else None)
            if mode is not None and not (isinstance(mode, ast.Constant) and isinstance(mode.value, str) and re.fullmatch(r"[rwaxbt+]{1,4}", mode.value)) or on_path and len(n.args) > 1:
                raise No
            if mode is not None and set(mode.value) & set("wax+"):
                goal(f.value if on_path else n.args[0] if n.args else named[0] if named else None)
        elif name in MAKES:
            at = MAKES[name]
            if at < 0:
                if not isinstance(f, ast.Attribute):
                    raise No
                goal(n.args[0] if name == "mkdir" and isinstance(f.value, ast.Name) and f.value.id == "os" and n.args else f.value, name == "mkdir")
            elif n.args or named:
                goal(n.args[0] if n.args else named[0], name == "makedirs")
                if n.args and named:
                    raise No
            elif name in ("save", "savefig", "savetxt", "ExcelWriter", "to_excel", "makedirs"):
                raise No
        elif isinstance(f, ast.Attribute) and name in ("write", "writelines"):
            own = f.value
            if not (isinstance(own, ast.Name) and own.id in handles and own.id not in unknown or isinstance(own, ast.Attribute) and own.attr in ("stdout", "stderr")):
                raise No
        elif name == "dump":
            to = n.args[1] if len(n.args) > 1 else named[0] if named else None
            if not (isinstance(to, ast.Name) and to.id in handles and to.id not in unknown):
                raise No
        elif name == "print":
            for k in n.keywords:
                if k.arg == "file":
                    goal(k.value)
    return made


if __name__ == "__main__":
    asked = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    try:
        answer = look(asked["code"], {str(p).strip().replace("\\", "/").lower() for p in asked.get("given") or []})
    except (No, SyntaxError, ValueError, RecursionError, MemoryError):
        answer = None
    sys.stdout.write(json.dumps(answer))
