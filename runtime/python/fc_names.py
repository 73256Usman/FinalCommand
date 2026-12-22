"""Imports that a script forgot. "re" can only mean one thing, so a missing line costs no failed step."""
import ast
import builtins
import importlib

_MODULES = {"re": "re", "os": "os", "sys": "sys", "json": "json", "csv": "csv", "math": "math", "glob": "glob", "shutil": "shutil", "random": "random", "time": "time", "string": "string", "textwrap": "textwrap", "itertools": "itertools", "functools": "functools", "collections": "collections", "statistics": "statistics", "io": "io", "zipfile": "zipfile", "sqlite3": "sqlite3", "subprocess": "subprocess", "hashlib": "hashlib", "base64": "base64", "calendar": "calendar", "html": "html", "uuid": "uuid", "tempfile": "tempfile", "openpyxl": "openpyxl", "docx": "docx", "np": "numpy", "pd": "pandas", "plt": "matplotlib.pyplot", "duckdb": "duckdb", "pypdf": "pypdf", "pdfplumber": "pdfplumber"}
_NAMES = {"Path": "pathlib", "Counter": "collections", "defaultdict": "collections", "OrderedDict": "collections", "namedtuple": "collections", "Decimal": "decimal", "ROUND_HALF_UP": "decimal", "timedelta": "datetime", "Fraction": "fractions", "dataclass": "dataclasses", "BytesIO": "io", "StringIO": "io", "combinations": "itertools", "product": "itertools", "groupby": "itertools", "Image": "PIL", "Document": "docx", "Presentation": "pptx", "FPDF": "fpdf", "PdfReader": "pypdf", "PdfWriter": "pypdf", "load_workbook": "openpyxl", "Workbook": "openpyxl"}
_CLASS = {"now", "strptime", "today", "fromisoformat", "combine", "fromtimestamp", "utcnow", "min", "max"}


def missing(source):
    """The names that the script uses as a module or a well known class and never makes itself."""
    tree = ast.parse(source)
    made, used, part = set(dir(builtins)), set(), {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Name):
            (used if isinstance(n.ctx, ast.Load) else made).add(n.id)
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            made.add(n.name)
        elif isinstance(n, ast.arg):
            made.add(n.arg)
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            for a in n.names:
                if a.name == "*":
                    return {}
                made.add(a.asname or a.name.split(".")[0])
        elif isinstance(n, ast.ExceptHandler) and n.name:
            made.add(n.name)
        elif isinstance(n, (ast.MatchAs, ast.MatchStar)) and n.name:
            made.add(n.name)
        elif isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name):
            part.setdefault(n.value.id, set()).add(n.attr)
    out = {}
    for name in used - made:
        if name in _MODULES and name in part:
            out[name] = (_MODULES[name], None)
        elif name in _NAMES:
            out[name] = (_NAMES[name], name)
        elif name in ("datetime", "date"):
            out[name] = ("datetime", None if name == "datetime" and part.get(name) and not part[name] & _CLASS else name)
    return out


def supply(source, scope):
    """Puts them where the script looks for them. Gives the lines that were missing."""
    said = []
    try:
        found = missing(source)
    except (SyntaxError, ValueError):
        return said
    for name, (module, part) in found.items():
        try:
            got = importlib.import_module(module)
            if name == "plt":
                import matplotlib

                matplotlib.use("Agg")
            scope[name] = getattr(got, part) if part else got
            said.append(f"from {module} import {part}" if part else f"import {module}" + (f" as {name}" if name != module else ""))
        except Exception:
            pass
    return said
