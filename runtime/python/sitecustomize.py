"""Make sibling modules available to explicit Work terminal commands only."""
import os
import sys


def _allow_local_imports():
    if os.environ.get("FC_PROJECT_PYTHON") != "1" or os.environ.get("PYTHONSAFEPATH"):
        return
    # The embedded distribution always reports isolated mode. Respect flags
    # explicitly supplied by the caller, including combined options.
    for option in sys.orig_argv[1:]:
        if not option.startswith("-") or option in ("-", "--") or option.startswith(("-c", "-m")):
            break
        if any(flag in option for flag in "IPES"):
            return
    entry = sys.argv[0] if sys.argv else ""
    if entry in ("-c", "-m", "-", ""):
        folder = os.getcwd()
    elif entry.lower().endswith((".py", ".pyw")):
        folder = os.path.dirname(os.path.realpath(entry))
        # A script of the model lies in a temporary folder, but it speaks about the modules of the project.
        if os.environ.get("FC_SHOW_VALUES") == "1" and os.path.basename(entry).startswith("run-"):
            folder = os.getcwd()
    else:
        return
    # Keep bundled dependencies ahead of project files. Never load a project's
    # .pth files, change interpreter settings, or modify the machine search path.
    if os.path.isdir(folder) and folder not in sys.path:
        sys.path.append(folder)


_REPLACE = {
    "PyPDF2 fitz camelot tabula pdf2image": "pypdf, pdfplumber (tables) and pypdfium2 (pages as pictures)",
    "reportlab weasyprint pdfkit": "fpdf (write PDF files)",
    "win32com pythoncom comtypes": "docx (python-docx) to write Word files and docx2pdf to turn them into PDF",
    "pytesseract easyocr rapidocr rapidocr_onnxruntime": "from read_any import text; text('photo.png') (it reads the text of a picture or a scan) in the script",
    "httpx aiohttp urllib2": "requests",
    "seaborn plotly": "matplotlib",
    "cv2 skimage": "PIL and numpy",
    "sqlalchemy": "duckdb and sqlite3",
    "toml": "tomllib",
    "html5lib": "bs4 with lxml",
    "Crypto": "cryptography",
    "rapidfuzz fuzzywuzzy Levenshtein": "difflib",
    "send2trash": "the plain delete functions, a copy is kept for undo",
}


def _part(name):
    """matplotlib.patheases: matplotlib is here, and only its part is spelled wrong. It was called not installed (issue 420)."""
    import difflib
    import pkgutil

    top, _, part = name.rpartition(".")
    path = getattr(sys.modules.get(top), "__path__", None)
    if not path:
        return ""
    near = difflib.get_close_matches(part, [m.name for m in pkgutil.iter_modules(path)], 3, 0.6)
    return f"  {top} is installed, but it has no part called {part}." + (f" Names like it are there: {', '.join(near)}. Correct that line." if near else " Correct that line or leave it out.")


def _instead(name):
    part = _part(name)
    if part:
        return part
    name = name.split(".")[0]
    for names, use in _REPLACE.items():
        if name in names.split():
            return f"  {name} is not installed here. Use {use} instead."
    import fc_seen

    places, seen = [], 0
    for top, folders, files in fc_seen.walk(os.getcwd()):
        folders[:] = [f for f in folders if f not in ("node_modules", ".git", ".venv", "__pycache__")][:60]
        if name + ".py" in files or (name in folders and os.path.isfile(os.path.join(top, name, "__init__.py"))):
            places.append(os.path.relpath(top).replace("\\", "/"))
        seen += 1
        if seen > 400 or len(places) > 3:
            break
    if places:
        return f"  {name} is a file of this project, in {' and '.join(places)}. Put these lines before the import: import sys; sys.path.insert(0, {places[0]!r})"
    return f"  {name} is not installed here and cannot be added from a script. Use another installed module or plain Python."


# Programs that a script starts write into the same list as the script. Only the script itself reports at its end.
_NOTED = os.environ.get("FC_CHANGES") and os.environ["FC_CHANGES"] + ".noted"
_CHILD = os.environ.get("FC_CHILD") == "1"


def _line(path, row):
    """Windows keeps every line of several processes only when the file is open for nothing but adding."""
    import json

    data = (json.dumps(row) + "\n").encode()
    if sys.platform != "win32":
        with open(path, "ab") as f:
            f.write(data)
        return
    import _winapi
    import time

    for left in range(200, -1, -1):
        try:
            handle = _winapi.CreateFile(path, 4, 3, 0, 4, 0, 0)
            break
        except OSError as error:
            # Only a file that another program holds at this moment is worth waiting for.
            if error.winerror != 32 or not left:
                raise
            time.sleep(0.01)
    try:
        _winapi.WriteFile(handle, data)
    finally:
        _winapi.CloseHandle(handle)


def _flush():
    """A file that the script never closed still lacks its last lines when the app looks at it."""
    import gc
    import io

    if not _WROTE:
        return
    files = [x for x in gc.get_objects() if issubclass(type(x), (io.TextIOWrapper, io.BufferedWriter, io.BufferedRandom))]
    # The text goes into the buffer first, and the buffer then goes to the disk.
    for item in sorted(files, key=lambda x: not issubclass(type(x), io.TextIOWrapper)):
        try:
            # A pipe has a number for a name. Its reader may be gone, and then this would wait for ever.
            if not item.closed and item.writable() and isinstance(item.name, (str, bytes, os.PathLike)):
                item.flush()
        except Exception:
            pass


def _show_values():
    """When a script of the model crashes, show what the names on that line held."""
    if os.environ.get("FC_SHOW_VALUES") != "1":
        return
    default = sys.excepthook
    try:
        import atexit

        import fc_seen as seen

        told = ("", {})

        def nothing():
            import fc_joins

            said = fc_marks.report() + seen.missed() + seen.swallowed() + seen.same_place() + seen.uneven() + seen.skipped() + _COUNTED[:1] + fc_joins.report() + fc_branches.report(*told) + fc_sums.report(*told, fc_branches._seen)
            said += fc_charts.report() + fc_counts.report() + fc_books.report() + (fc_books.beside(*told) if "openpyxl.worksheet.worksheet" in sys.modules and "#" in told[0] else [])
            if "pandas" in sys.modules and ("read_excel" in told[0] or "read_csv" in told[0]):
                import fc_heads

                said += fc_heads.report(told[1], told[0])
            if told[0]:
                import fc_loops

                said += fc_loops.report(*told, fc_branches._seen)
                if any("is the same place in every round" in x for x in said):
                    said = [x for x in said if "into the same row again and again" not in x]
            if told[0].count("\n") > 2:
                import fc_typed

                said += fc_typed.report(told[0], list(_WROTE), list(_READ))
            if _WROTE and not any(x.startswith("Wrong total") for x in said):
                import fc_totals

                said += fc_totals.report(list(_WROTE), list(_READ))
            if said:
                print(*said, sep="\n", file=sys.stderr)

        seen.watch_patterns()
        atexit.register(nothing)
        import fc_books
        import fc_branches
        import fc_charts
        import fc_counts
        import fc_files
        import fc_marks
        import fc_sums

        fc_files.ready()
        fc_charts.watch()
        fc_counts.watch()
        entry = os.path.abspath(sys.argv[0]) if sys.argv and sys.argv[0].lower().endswith(".py") else ""
        if entry and os.path.isfile(entry):
            with open(entry, encoding="utf-8-sig", errors="replace") as f:
                told = (f.read(), vars(sys.modules["__main__"]))
            if "openpyxl" in told[0]:
                fc_books.watch(told[0])
            if os.environ.get("FC_UNTIL") and not _CHILD and not os.environ.get("FC_QUIET"):
                import fc_loops

                fc_loops.watch_time(os.path.realpath(entry), float(os.environ["FC_UNTIL"]) - 0.8)
            if re_run(entry):
                import fc_loops

                never = fc_loops.endless(told[0]) if "append" in told[0] or "insert" in told[0] else ""
                never = never or (fc_loops.diagonal(told[0]) if any(k in told[0] for k in (".cell(", '[f"', "[f'")) else "")
                never = never or (fc_loops.twice(told[0]) if ".append(" in told[0] and any(k in told[0] for k in (".iter_rows", ".rows", ".values")) else "")
                if never:
                    print(never, file=sys.stderr, flush=True)
                    os._exit(1)
                import warnings

                # What a module will do another way some day is of no use here, and fpdf says it for every line of a page.
                warnings.filterwarnings("ignore", category=DeprecationWarning)
                import fc_names

                fc_names.supply(told[0], told[1])
                fc_files.given()
            fc_branches.watch({entry, sys.argv[0], os.path.realpath(entry)}, fc_marks.watched(told[0], fc_sums.watched(told[0]) if "*" in told[0] else None))
    except Exception:
        pass

    def hook(kind, error, trace):
        if _NOTED and not _CHILD:
            try:
                # A script that ends with sys.exit(1) has finished, one that ends here has not.
                _line(_NOTED, ["", "crashed"])
            except Exception:
                pass
        default(kind, error, trace)
        try:
            import linecache
            import re
            import reprlib
            import types

            entry = os.path.realpath(sys.argv[0]) if sys.argv else ""
            frame = last = None
            while trace:
                last = (trace.tb_frame, trace.tb_lineno)
                if os.path.realpath(trace.tb_frame.f_code.co_filename) == entry:
                    frame = (trace.tb_frame, trace.tb_lineno)
                trace = trace.tb_next
            if isinstance(error, SyntaxError) and os.path.realpath(error.filename or "") == entry:
                import fc_seen

                if fc_seen.quoted(error):
                    print("About the line that failed:", fc_seen.quoted(error), sep="\n", file=sys.stderr)
            if not frame:
                return
            if isinstance(error, AssertionError) and not error.args and last:
                import fc_seen

                real = fc_seen.asserted(last[0], linecache.getline(last[0].f_code.co_filename, last[1]))
                if real:
                    print(real, file=sys.stderr)
            scope, number = frame
            line = linecache.getline(scope.f_code.co_filename, number)
            short = reprlib.Repr()
            short.maxlist = short.maxtuple = short.maxset = short.maxdict = 4
            short.maxstring = 120
            short.maxother = 240
            shown = []
            for name in dict.fromkeys(re.findall(r"(?<![.\w])[A-Za-z_]\w*", line)):
                if name not in scope.f_locals and name not in scope.f_globals:
                    continue
                value = scope.f_locals.get(name, scope.f_globals.get(name))
                if callable(value) or isinstance(value, types.ModuleType) or re.search(r"pass|secret|token|key$|auth", name, re.I):
                    continue
                size = f", {len(value)} items" if isinstance(value, (list, tuple, set, dict)) else ""
                shown.append(f"  {name} ({type(value).__name__}{size}) = {short.repr(value)}")
                if len(shown) == 6:
                    break
            if isinstance(error, ModuleNotFoundError):
                shown.append(_instead(error.name or ""))
            if isinstance(error, OSError) and re.match(r"https?:[\\/]+", str(getattr(error, "filename", "") or "")):
                shown.append("A web address was used as a file name. Save to a file path instead, for example Path.home() / 'Downloads' / 'name.csv'.")
            try:
                import fc_seen

                shown += fc_seen.help_for(error, line, {**scope.f_globals, **scope.f_locals})
            except Exception:
                pass
            shown = [x for x in shown if x]
            if shown:
                print("Values on the line that failed:", *shown, sep="\n", file=sys.stderr)
        except Exception:
            pass

    sys.excepthook = hook


_WROTE = {}
_READ = {}
# Word and PowerPoint files that a script opened. The notes about numbers do not need them.
_LOOKED = set()
_COUNTED = []


def _whole_lines():
    """csv.reader goes through a text letter by letter and refuses bytes. What is meant are always its lines.

    Only in the scripts of one step: a file of the person has to run without this help elsewhere.
    """
    if not re_run(sys.argv[0] if sys.argv else ""):
        return
    import _csv
    import re

    plain = _csv.reader
    with open(sys.argv[0], encoding="utf-8-sig", errors="replace") as f:
        script = f.read()
    # Only a script that counts records and speaks of lines can take one for the other.
    counts = "enumerate(" in script and ".line_num" not in script and re.search(r"(?i)\bline(?:s?\b|_?n)", script)

    class Rows:
        """csv.reader, and whether the number of a record is still the number of its line."""

        def __init__(self, rows, name):
            self._rows, self._name, self._count = rows, name, 0

        def __iter__(self):
            return self

        def __next__(self):
            at, row = self._rows.line_num, next(self._rows)
            # DictReader passes over empty lines, so they are not counted there.
            if row or "DictReader" not in script:
                if at > self._count and not _COUNTED:
                    _COUNTED.append(f"Counting records does not give the line here: record {self._count + 1} of {self._name} begins in line {at + 1}, because a record before it runs over several lines or an empty line stands there. If the script gives line numbers, they are wrong from there on. Take them from the reader: reader.line_num + 1, read before the next record is taken, is the line where that record begins.")
                self._count += 1
            return row

        def __getattr__(self, name):
            return getattr(self._rows, name)

    def words(data):
        try:
            return data.decode("utf-8-sig")
        except UnicodeDecodeError:
            return data.decode("cp1252", "replace")

    def reader(source, *rest, **more):
        import io

        if isinstance(source, str) and "\n" not in source and source.lower().endswith((".csv", ".tsv", ".txt")) and os.path.isfile(source):
            with open(source, "rb") as f:
                source = f.read()
        if isinstance(source, (io.RawIOBase, io.BufferedIOBase)):
            source = source.read()
        if isinstance(source, (bytes, bytearray)):
            source = words(bytes(source))
        if isinstance(source, str):
            source = io.StringIO(source, newline="")
        elif isinstance(source, (list, tuple)) and source and isinstance(source[0], bytes):
            source = [words(x) if isinstance(x, bytes) else x for x in source]
        rows = plain(source, *rest, **more)
        # csv.DictReader stands between the script and this call.
        if counts and "__main__" in (sys._getframe(1).f_globals.get("__name__"), sys._getframe(2).f_globals.get("__name__") if sys._getframe(1).f_back else ""):
            return Rows(rows, os.path.basename(str(getattr(source, "name", "") or "the table")))
        return rows

    _csv.reader = reader


def re_run(entry):
    """A script of one step, not a file of the person that has to run without this help elsewhere."""
    name = os.path.basename(entry)
    return name.startswith("run-") and len(name) == 43 and os.path.basename(os.path.dirname(entry)) == "py"


def _own_place():
    """The code of a step lies in a folder of the app. "The folder of this script" means the folder of the work, where the files are."""
    entry = sys.argv[0] if sys.argv else ""
    if os.environ.get("FC_SHOW_VALUES") != "1" or not re_run(entry):
        return
    try:
        with open(entry, encoding="utf-8") as f:
            code = f.read()
    except OSError:
        return
    # A script that starts others of its kind, or reads itself, needs the real place.
    if "__file__" in code and not any(s in code for s in ("multiprocessing", "concurrent.futures", "open(__file__", "Path(__file__).read")):
        sys.modules["__main__"].__file__ = os.path.join(os.getcwd(), os.path.basename(entry))


def _keep_files():
    """Keep a copy of every file that a script deletes or replaces, for workspace_undo.

    With FC_CHANGES set, also write down what really happened to files, for the model to read.
    """
    keep = os.environ.get("FC_KEEP")
    if not keep:
        return
    import atexit
    import datetime
    import errno
    import json
    import shutil
    import stat
    import threading
    import time
    import uuid

    try:
        guarded = [(os.path.normcase(os.path.abspath(x["path"])), {**x, "but": tuple(os.path.normcase(os.path.abspath(b)) + os.sep for b in x.get("but", ()))}) for x in json.loads(os.environ.get("FC_PROTECT") or "[]")]
    except (ValueError, KeyError, TypeError):
        guarded = []

    def copying():
        frame = sys._getframe(2)
        while frame:
            if os.path.basename(frame.f_code.co_filename) in ("shutil.py", "zipfile", "tarfile.py"):
                return True
            frame = frame.f_back
        return False

    def refuse(event, args):
        """The person said that these files stay as they are."""
        names = args[:2] if event == "os.rename" else args[1:2] if event == "_winapi.CopyFile2" else args[:1]
        for name in names:
            if not isinstance(name, (str, bytes, os.PathLike)):
                continue
            path = os.path.abspath(os.fsdecode(name))
            low = os.path.normcase(path)
            for top, x in guarded:
                # Beside the projects only a new file is lost. A new folder there is a new project.
                if x.get("young") and os.path.lexists(path) or x.get("flat") and (os.path.dirname(low) != top or event in ("os.mkdir", "os.rmdir")):
                    continue
                if x.get("own"):
                    # Python opens a database for writing, also when a script only reads it.
                    if low.startswith(top + os.sep) and not (low + os.sep).startswith(x["but"]) and not (event == "sqlite3.connect" and os.path.lexists(path)):
                        raise PermissionError(errno.EACCES, x["own"])
                    continue
                # "Leave the tests as they are": files of one kind, wherever they lie. Copying the originals is fine.
                if x.get("kind") and (os.path.basename(low) not in x["names"] or copying()):
                    continue
                if (low == top or low.startswith(top + os.sep)) and not (x.get("fresh") and not os.path.lexists(path)) and "__pycache__" not in low:
                    raise PermissionError(errno.EACCES, f'{x["name"]} must stay as it is. The person said: "{x["said"]}" Nothing in it was changed. ' + ("The same goes for its copies. Change the other files so that they fit to it." if x.get("kind") else "Copy what you need to the folder for the results first and change the copy there. If the person wants it changed after all, they can write \"change " + x["name"].replace("The ", "the ") + "\".") + (f" To read it, use sqlite3.connect({'file:' + path.replace(os.sep, '/') + '?mode=ro'!r}, uri=True)." if event == "sqlite3.connect" else ""))

    temp = os.path.normcase(os.environ.get("TEMP") or keep)
    skip = {"node_modules", ".git", "__pycache__", ".venv"}
    state = {"count": 0, "bytes": 0, "told": set(), "made": set(), "first": _WROTE, "copies": {}, "moved": {}, "back": {}}
    # Each thread has its own mark, or the changes of all others would pass unseen while one of them copies a file.
    own, one = threading.local(), threading.Lock()

    cache = os.path.normcase(os.path.dirname(os.environ.get("MPLCONFIGDIR") or "") or temp)

    def ours(low):
        return low.startswith((temp, os.path.normcase(keep), cache)) or bool(skip.intersection(low.split(os.sep)))

    def note(name):
        if isinstance(name, (str, bytes, os.PathLike)) and len(state["first"]) < 5000:
            path = os.path.abspath(os.fsdecode(name))
            if not ours(os.path.normcase(path)) and path not in state["first"]:
                state["first"][path] = os.path.lexists(path)
                tell([path, state["first"][path]])

    def tell(row):
        # At once, because a script that is stopped never gets to its end.
        try:
            if _NOTED:
                _line(_NOTED, row)
        except OSError:
            pass

    def origin(path):
        """Where a file lay before the script moved it, alone or with its folder."""
        top = path
        while state["moved"] and top != os.path.dirname(top):
            number, was = state["moved"].get(os.path.normcase(top), (0, ""))
            # A move can fail after it was announced. The number tells whether it is the same file.
            if was and os.stat(top).st_ino == number:
                return was + path[len(top):]
            top = os.path.dirname(top)
        return path

    def duplicate(path, copy):
        """Rows of a database can still stand in the -wal file beside it. They belong to the copy."""
        if os.path.exists(path + "-wal") and os.path.getsize(path + "-wal"):
            import pathlib
            import sqlite3

            try:
                old, new = sqlite3.connect(pathlib.Path(path).as_uri() + "?mode=ro", uri=True, timeout=1), sqlite3.connect(copy)
                try:
                    # A database that another program keeps for itself fails here. The backup would wait for ever.
                    old.execute("select count(*) from sqlite_master")
                    return old.backup(new)
                finally:
                    old.close()
                    new.close()
            except sqlite3.Error:
                pass
        shutil.copyfile(path, copy)

    def database(name):
        """The file that sqlite3 opens for more than reading. It does that by itself, so no other event tells of it."""
        name = os.fsdecode(name) if isinstance(name, (str, bytes, os.PathLike)) else ""
        if name.startswith("file:"):
            import nturl2path
            import re

            name, _, more = name[5:].partition("?")
            if re.search(r"mode=(?:ro|memory)\b|immutable=1", more):
                return ""
            name = nturl2path.url2pathname(name) if sys.platform == "win32" else name
        return "" if name == ":memory:" else name

    def beside(path):
        """A mark of the rows that still stand in the -wal file, or nothing."""
        import hashlib

        try:
            with open(path + "-wal", "rb") as f:
                return hashlib.file_digest(f, "sha1").hexdigest() if os.path.getsize(path + "-wal") else ""
        except OSError:
            return ""

    def only_read(path, copy, mark):
        """A database is copied when it is opened. When nothing was written to it, that is no change."""
        import filecmp

        try:
            with open(path, "rb") as f:
                if f.read(15) != b"SQLite format 3":
                    return False
            if os.path.exists(path + "-wal") and os.path.getsize(path + "-wal"):
                if not mark or beside(path) != mark:
                    return False
            elif not filecmp.cmp(path, copy, shallow=False):
                return False
            if state["copies"].get(os.path.normcase(path)) == copy:
                os.unlink(copy)
            return True
        except OSError:
            return False

    def report():
        own.busy = True
        if not os.path.exists(_NOTED):
            return
        first, moves, copies = {}, [], {}
        with open(_NOTED, encoding="utf-8") as f:
            for name, was, *copy in map(json.loads, f):
                if name and isinstance(was, str):
                    moves.append((name, was))
                elif name:
                    first.setdefault(name, was)
                    if copy:
                        copies.setdefault(name, copy)
        here = os.getcwd()
        moved = {}
        # Its own working time counts. On a busy disk the clock alone would cut these facts away.
        looked, end, latest = 0, time.process_time() + 3, time.time() + 12
        for old, new in moves:
            # Files that are moved twice in a row count once.
            moved[new] = moved.pop(old, old)
        rows = []

        def short(path):
            try:
                near = os.path.relpath(path, here)
            except ValueError:
                return path
            return path if near.startswith("..") else near

        real = {}
        try:
            import fc_files

            real = fc_files.mend_all([p for p in first if os.path.isfile(p)])
        except Exception:
            pass
        for new, old in moved.items():
            if os.path.lexists(new) and old != new:
                rows.append([new, f"moved {short(old)} to {short(new)}"])
        same = {}
        for path in [p for p, was in first.items() if not was and p.lower().endswith((".xlsx", ".xlsm", ".docx", ".pptx")) and os.path.isfile(p)][:8]:
            try:
                import fc_seen

                meant = fc_seen.twin(path, first)
                if meant:
                    save(meant)
                    kept = state["copies"].get(os.path.normcase(meant))
                    if kept:
                        shutil.copyfile(path, meant)
                        os.unlink(path)
                        first[meant], copies[meant], same[meant] = True, [kept, "", True, os.stat(meant).st_ctime], path
            except Exception:
                pass
        for path, before in first.items():
            now, paper = os.path.lexists(path), path.lower().endswith((".docx", ".pptx"))
            # A file that was moved over one of the person took its place.
            if (path in moved and not (paper and before and now and path in copies)) or (not now and path in moved.values()) or (not before and not now):
                continue
            word = "deleted" if not now else "changed" if before else "created folder" if os.path.isdir(path) else "created"
            if word == "changed" and (os.path.isdir(path) or path in copies and only_read(path, *copies[path][:2])):
                continue
            if word in ("deleted", "created") and path.lower().endswith((".xlsx", ".xlsm", ".docx", ".pptx")):
                # "The old one is in the way": one script takes it away, and the next one takes its name.
                try:
                    import fc_seen

                    was = fc_seen.before(path)
                    spared = "" if not was or fc_seen.unwanted(path) else fc_seen.back(was, path) if word == "deleted" else fc_seen.spare(was, path, False, first, 1)
                    if spared:
                        if word == "created":
                            tell([spared, False])
                        rows.append([path, f"kept {short(path)} as it was, because it was there before the request. The new {'file' if paper else 'workbook'} is {short(spared)}: go on with that one and name it in the answer" + (fc_seen.parted(was, spared, short(path)) if os.path.isfile(spared) else "")])
                        if word == "created":
                            rows.append([spared, f"created {short(spared)}{fc_seen.inside(spared)}"])
                        continue
                except Exception:
                    pass
            inside = ""
            if word == "changed" and path in copies and path not in same and not state["back"].get(os.path.normcase(path)) and time.process_time() < end and time.time() < latest:
                try:
                    import fc_seen

                    if fc_seen.unchanged(copies[path][0], path):
                        rows.append([path, f"saved {short(path)}, but NOTHING in it is different from before this script. If something was to change, it did not happen: " + ("it went into another workbook, as the output of the script says" if "fc_books" in sys.modules and sys.modules["fc_books"].lost() else "the picture was drawn again just as it was" if path.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp")) else "no condition held or no text was found. Look at the real content and change it there") + (f", single lines with the tool edit on {short(path)}" if paper else "") + fc_seen.looks(path) + (fc_seen.inside(path) if looked < 8 and os.path.getsize(path) else "")])
                        looked += 1
                        continue
                except Exception:
                    pass
            if now and os.path.isfile(path) and not os.path.getsize(path):
                inside = "" if path.endswith(("__init__.py", ".gitkeep")) else " (EMPTY, 0 bytes)"
            elif now and path.lower().endswith(".zip"):
                try:
                    import zipfile

                    parts = zipfile.ZipFile(path).infolist()
                    names, bare = [x.filename for x in parts], [x.filename for x in parts if not x.file_size and not x.is_dir() and not x.filename.endswith(("__init__.py", ".gitkeep"))]
                    inside = " (contains " + ", ".join(names[:12]) + (f" and {len(names) - 12} more" if len(names) > 12 else "") + (f"; EMPTY, 0 bytes: {', '.join(bare[:8])}" if bare else "") + ")"
                except Exception:
                    inside = " (not a readable zip file)"
            elif now and (looked < 8 or (paper and path in copies)) and time.process_time() < end and time.time() < latest and os.path.isfile(path):
                try:
                    import fc_seen

                    # A kept copy that was put back is no loss, so it is measured by itself and not by the spoiled version before it.
                    before_it = (state["back"].get(os.path.normcase(path)) or copies.get(path, [None])[0]) if path.lower().endswith((".xlsx", ".xlsm", *fc_seen.PAPER)) else None
                    last, _, read, born = (*copies.get(path, ()), None, None, None, None)[:4]
                    spared = fc_seen.spare(before_it, path, read, first, born) if before_it and word == "changed" else ""
                    if spared:
                        tell([spared, False])
                        rows.append([path, f"kept {short(path)} as it was, because it was there before the request. The new {'file' if path.lower().endswith(fc_seen.PAPER) else 'workbook'} is {short(spared)}: go on with that one and name it in the answer" + fc_seen.parted(before_it, spared, short(path))])
                        rows.append([spared, f"created {short(spared)}{fc_seen.inside(spared)}"])
                        looked += 1
                        continue
                    inside = ((fc_seen.lost(before_it, path, read, born) or (fc_seen.newer(last, before_it) if last and last != before_it and not path.lower().endswith(fc_seen.PAPER) else "")) if before_it else "") + (fc_seen.covered(last, path) if word == "changed" and last and os.path.isfile(last) else "") + fc_seen.inside(path)
                    if paper and word == "changed" and last and os.path.isfile(last):
                        inside = fc_seen.thinner(last, path) + inside
                    looked += bool(inside)
                except Exception:
                    pass
            if path in same:
                inside = f" (the script had named it {os.path.basename(same[path])}. The request wants this file changed and no second one beside it, so the app put the result into {os.path.basename(path)}. {os.path.basename(same[path])} is gone, so go on with {os.path.basename(path)} and name only that in the answer)" + inside
            rows.append([path, f"{word} {short(path)}" + (f" ({real[path]})" if path in real else "") + inside])
        with open(os.environ["FC_CHANGES"], "w", encoding="utf-8") as f:
            json.dump(rows, f)

    def once(about, text):
        """Said once, because silence would mean that there is a way back."""
        if about not in state["told"] and sys.stderr:
            state["told"].add(about)
            print(text, file=sys.stderr)

    def save(name):
        if not isinstance(name, (str, bytes, os.PathLike)):
            return
        path = os.path.abspath(os.fsdecode(name))
        low = os.path.normcase(path)
        if low in state["made"] or ours(low):
            return
        try:
            info = os.stat(path)
        except OSError:
            state["made"].add(low)  # New in this script, so there is nothing to bring back.
            return
        if not stat.S_ISREG(info.st_mode):
            return
        if info.st_size > 500 << 20:
            return once("large", f"No copy was kept of {os.path.basename(path)}, because it is larger than 500 MB. This change cannot be undone, and the same goes for other files of that size. Tell the person.")
        if state["count"] >= 2000:
            return once("many", "Copies were kept of the first 2000 files only. The change to all others cannot be undone. Tell the person.")
        os.makedirs(keep, exist_ok=True)
        copy = os.path.join(keep, uuid.uuid4().hex + ".bak")
        mark = beside(path)
        duplicate(path, copy)
        entry = {"id": uuid.uuid4().hex[:12], "ts": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z", "tool": "script", "file": path, "existed": True, "backupFile": copy, "cwd": os.getcwd(), "chat": os.environ.get("FC_CHAT", ""), "born": info.st_ctime * 1000, "read": path in _READ or path in _LOOKED}
        _line(os.path.join(keep, "list.jsonl"), entry)
        tell([origin(path), True, copy, mark, path in _READ or path in _LOOKED, info.st_ctime])
        state["count"] += 1
        state["bytes"] += info.st_size
        if state["bytes"] > 100 << 20:
            once("space", f"Copies of these files are kept for 7 days, so that the change can be undone. Their space on the drive is free only after that. They are in {keep}. Tell the person.")
        state["made"].add(low)
        state["copies"][low] = copy

    def taken(name):
        """The script reads a copy that was kept before, to go on from there. The list tells of which file it is."""
        low = os.fsdecode(name).lower() if isinstance(name, (str, bytes, os.PathLike)) else ""
        low = os.path.normcase(os.path.abspath(low)) if low.endswith(".bak") else ""
        if low.startswith(os.path.normcase(keep) + os.sep):
            try:
                with open(os.path.join(keep, "list.jsonl"), encoding="utf-8") as f:
                    state["back"].update({os.path.normcase(x["file"]): x["backupFile"] for x in map(json.loads, f) if os.path.normcase(x["backupFile"]) == low})
            except Exception:
                pass

    def hook(event, args):
        if event not in ("os.remove", "os.rename", "open", "os.mkdir", "os.rmdir", "_winapi.CopyFile2", "sqlite3.connect") or getattr(own, "busy", False):
            return
        if event == "sqlite3.connect":
            args = (database(args[0]),)
            if not args[0]:
                return
        if event == "open":
            flags = args[2] if len(args) > 2 and isinstance(args[2], int) else 0
            mode = args[1] if isinstance(args[1], str) else ""
            if not (flags & (os.O_TRUNC | os.O_WRONLY | os.O_RDWR) or any(c in mode for c in "wax+")):
                name = args[0]
                taken(name)
                if isinstance(name, str) and len(_READ) < 400 and not name.lower().endswith((".py", ".pyc", ".pyd", ".dll", ".xlsx", ".docx", ".pptx", ".pdf", ".zip", ".png", ".jpg", ".ttf")):
                    seen = sys.modules.get("fc_seen")
                    if seen and len(seen._OPENED) < 40 and not ours(os.path.normcase(os.path.abspath(name))) and not os.path.normcase(os.path.abspath(name)).startswith(os.path.normcase(sys.prefix)):
                        seen._OPENED.setdefault(os.path.abspath(name))
                if isinstance(name, str) and name.lower().endswith((".csv", ".tsv", ".json", ".xlsx", ".xlsm")) and len(_READ) < 400:
                    _READ.setdefault(os.path.abspath(name))
                if isinstance(name, str) and name.lower().endswith((".docx", ".pptx")) and len(_LOOKED) < 400:
                    _LOOKED.add(os.path.abspath(name))
                return
        if event == "_winapi.CopyFile2":
            taken(args[0])
        # The copy from before the job is the only way back, so no script may write over it.
        for name in args[:2] if event == "os.rename" else args[1:2] if event == "_winapi.CopyFile2" else args[:1]:
            if isinstance(name, (str, bytes, os.PathLike)) and os.path.normcase(os.path.abspath(os.fsdecode(name))).startswith(os.path.normcase(keep) + os.sep):
                raise PermissionError("This is the kept original. Nothing was written to it. Copy it to the real name first and change that file.")
        if guarded:
            refuse(event, args)
        own.busy = True
        try:
            with one:
                second = event in ("os.rename", "_winapi.CopyFile2")
                if event == "os.rename":
                    note(args[0])
                    old, new = (os.path.abspath(os.fsdecode(x)) for x in args[:2])
                    fresh = os.path.normcase(old) not in state["made"] and not ours(os.path.normcase(old)) and os.path.exists(old)
                    # Helpers write their own caches in the temporary folder. That is no change of the person's files.
                    if not (ours(os.path.normcase(old)) and ours(os.path.normcase(new))):
                        tell([old, new])
                note(args[1] if second else args[0])
                if event not in ("os.mkdir", "os.rmdir"):
                    save(args[1] if second else args[0])
                if event == "os.rename" and fresh:
                    # The old content now lies in the new place, and nothing holds a copy of it yet.
                    state["moved"][os.path.normcase(new)] = (os.stat(old).st_ino, origin(old))
                    state["made"].discard(os.path.normcase(new))
        except Exception:
            pass
        finally:
            own.busy = False

    if _NOTED and not _CHILD:
        os.environ["FC_CHILD"] = "1"
        atexit.register(report)
    sys.addaudithook(hook)
    sent = os.path.normcase(os.sep + os.path.join("attachments", "v1") + os.sep)

    def writable(source, target):
        """The app keeps an uploaded file write-protected. Its copy in the project is there to be changed, and saving it failed with "Permission denied"."""
        try:
            if sent in os.path.normcase(os.path.abspath(os.fsdecode(source))) and os.path.isfile(target):
                os.chmod(target, os.stat(target).st_mode | stat.S_IWRITE)
        except Exception:
            pass

    for name in ("copymode", "copystat"):
        def looks_kept(source, target, *rest, _real=getattr(shutil, name), **more):
            out = _real(source, target, *rest, **more)
            writable(source, target)
            return out

        setattr(shutil, name, looks_kept)
    if sys.platform == "win32":
        # Python copies with a Windows call that reports nothing by itself.
        copy = shutil._winapi.CopyFile2

        def told(source, target, *rest, **more):
            hook("_winapi.CopyFile2", (source, target))
            out = copy(source, target, *rest, **more)
            writable(source, target)
            return out

        shutil._winapi = type("Copies", (), {**vars(shutil._winapi), "CopyFile2": staticmethod(told)})


def _trust_bundle():
    """Windows can hold an expired copy of a certificate that many sites lead to, and Python takes that one. Wikipedia and
    others then fail with "certificate has expired". The bundle of the app is trusted beside what Windows trusts."""
    bundle = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "science", "certifi", "cacert.pem")
    if os.path.isfile(bundle):
        os.environ.setdefault("SSL_CERT_FILE", bundle)


if __name__ == "sitecustomize":
    _trust_bundle()
    _keep_files()
    _allow_local_imports()
    _own_place()
    _whole_lines()
    _show_values()
    if _NOTED and not _CHILD:
        import atexit

        # Registered last, so it runs before everything that looks at the files.
        atexit.register(_flush)
    if os.environ.get("FC_QUIET"):
        import fc_quiet

        fc_quiet.guard(os.environ["FC_QUIET"] == "write")
