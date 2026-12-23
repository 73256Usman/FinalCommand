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


def _instead(name):
    name = name.split(".")[0]
    for names, use in _REPLACE.items():
        if name in names.split():
            return f"  {name} is not installed here. Use {use} instead."
    places, seen = [], 0
    for top, folders, files in os.walk(os.getcwd()):
        folders[:] = [f for f in folders if f not in ("node_modules", ".git", ".venv", "__pycache__")][:60]
        if name + ".py" in files or (name in folders and os.path.isfile(os.path.join(top, name, "__init__.py"))):
            places.append(os.path.relpath(top).replace("\\", "/"))
        seen += 1
        if seen > 400 or len(places) > 3:
            break
    if places:
        return f"  {name} is a file of this project, in {' and '.join(places)}. Put these lines before the import: import sys; sys.path.insert(0, {places[0]!r})"
    return f"  {name} is not installed here and cannot be added from a script. Use another installed module or plain Python."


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

            said = fc_marks.report() + seen.missed() + seen.swallowed() + seen.same_place() + seen.uneven() + seen.skipped() + fc_joins.report() + fc_branches.report(*told) + fc_sums.report(*told, fc_branches._seen)
            if told[0]:
                import fc_loops

                said += fc_loops.report(*told, fc_branches._seen)
            if told[0].count("\n") > 2:
                import fc_typed

                said += fc_typed.report(told[0], list(_WROTE))
            if _WROTE and not any(x.startswith("Wrong total") for x in said):
                import fc_totals

                said += fc_totals.report(list(_WROTE), list(_READ))
            if said:
                print(*said, sep="\n", file=sys.stderr)

        seen.watch_patterns()
        atexit.register(nothing)
        import fc_branches
        import fc_files
        import fc_marks
        import fc_sums

        fc_files.ready()
        entry = os.path.abspath(sys.argv[0]) if sys.argv and sys.argv[0].lower().endswith(".py") else ""
        if entry and os.path.isfile(entry):
            with open(entry, encoding="utf-8-sig", errors="replace") as f:
                told = (f.read(), vars(sys.modules["__main__"]))
            if re_run(entry):
                import fc_names

                fc_names.supply(told[0], told[1])
            fc_branches.watch({entry, sys.argv[0], os.path.realpath(entry)}, fc_marks.watched(told[0], fc_sums.watched(told[0]) if "*" in told[0] else None))
    except Exception:
        pass

    def hook(kind, error, trace):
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


def _whole_lines():
    """csv.reader goes through a text letter by letter and refuses bytes. What is meant are always its lines.

    Only in the scripts of one step: a file of the person has to run without this help elsewhere.
    """
    if not re_run(sys.argv[0] if sys.argv else ""):
        return
    import _csv

    plain = _csv.reader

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
        return plain(source, *rest, **more)

    _csv.reader = reader


def re_run(entry):
    """A script of one step, not a file of the person that has to run without this help elsewhere."""
    name = os.path.basename(entry)
    return name.startswith("run-") and len(name) == 43 and os.path.basename(os.path.dirname(entry)) == "py"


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
    import time
    import uuid

    try:
        guarded = [(os.path.normcase(os.path.abspath(x["path"])), x) for x in json.loads(os.environ.get("FC_PROTECT") or "[]")]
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
                # "Leave the tests as they are": files of one kind, wherever they lie. Copying the originals is fine.
                if x.get("kind") and (os.path.basename(low) not in x["names"] or copying()):
                    continue
                if (low == top or low.startswith(top + os.sep)) and not (x.get("fresh") and not os.path.lexists(path)) and "__pycache__" not in low:
                    raise PermissionError(errno.EACCES, f'{x["name"]} must stay as it is. The person said: "{x["said"]}" Nothing in it was changed. ' + ("The same goes for its copies. Change the other files so that they fit to it." if x.get("kind") else "Copy what you need to the folder for the results first and change the copy there."))

    temp = os.path.normcase(os.environ.get("TEMP") or keep)
    skip = {"node_modules", ".git", "__pycache__", ".venv"}
    state = {"busy": False, "count": 0, "made": set(), "first": _WROTE, "moves": [], "copies": {}}

    cache = os.path.normcase(os.path.dirname(os.environ.get("MPLCONFIGDIR") or "") or temp)

    def ours(low):
        return low.startswith((temp, os.path.normcase(keep), cache)) or bool(skip.intersection(low.split(os.sep)))

    def note(name):
        if isinstance(name, (str, bytes, os.PathLike)) and len(state["first"]) < 5000:
            path = os.path.abspath(os.fsdecode(name))
            if not ours(os.path.normcase(path)):
                state["first"].setdefault(path, os.path.lexists(path))

    def report():
        state["busy"] = True
        here = os.getcwd()
        moved = {}
        # Its own working time counts. On a busy disk the clock alone would cut these facts away.
        looked, end, latest = 0, time.process_time() + 3, time.time() + 12
        for old, new in state["moves"]:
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

            real = fc_files.mend_all([p for p in state["first"] if os.path.isfile(p)])
        except Exception:
            pass
        for new, old in moved.items():
            if os.path.lexists(new) and old != new:
                rows.append(f"moved {short(old)} to {short(new)}")
        for path, before in state["first"].items():
            now = os.path.lexists(path)
            if path in moved or (not now and path in moved.values()) or (not before and not now):
                continue
            word = "deleted" if not now else "changed" if before else "created folder" if os.path.isdir(path) else "created"
            if word == "changed" and os.path.isdir(path):
                continue
            inside = ""
            if now and path.lower().endswith(".zip"):
                try:
                    import zipfile

                    parts = zipfile.ZipFile(path).infolist()
                    names, bare = [x.filename for x in parts], [x.filename for x in parts if not x.file_size and not x.is_dir() and not x.filename.endswith(("__init__.py", ".gitkeep"))]
                    inside = " (contains " + ", ".join(names[:12]) + (f" and {len(names) - 12} more" if len(names) > 12 else "") + (f"; EMPTY, 0 bytes: {', '.join(bare[:8])}" if bare else "") + ")"
                except Exception:
                    inside = " (not a readable zip file)"
            elif now and looked < 8 and time.process_time() < end and time.time() < latest and os.path.isfile(path):
                try:
                    import fc_seen

                    before_it = state["copies"].get(os.path.normcase(path)) if path.lower().endswith((".xlsx", ".xlsm")) else None
                    inside = (fc_seen.lost(before_it, path) if before_it else "") + fc_seen.inside(path)
                    looked += bool(inside)
                except Exception:
                    pass
            rows.append(f"{word} {short(path)}" + (f" ({real[path]})" if path in real else "") + inside)
        with open(os.environ["FC_CHANGES"], "w", encoding="utf-8") as f:
            json.dump(rows[:40] + ([f"and {len(rows) - 40} more"] if len(rows) > 40 else []), f)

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
        if not stat.S_ISREG(info.st_mode) or info.st_size > 500 << 20 or state["count"] >= 2000:
            return
        os.makedirs(keep, exist_ok=True)
        copy = os.path.join(keep, uuid.uuid4().hex + ".bak")
        shutil.copyfile(path, copy)
        entry = {"id": uuid.uuid4().hex[:12], "ts": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z", "tool": "script", "file": path, "existed": True, "backupFile": copy, "cwd": os.getcwd()}
        with open(os.path.join(keep, "list.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
        state["count"] += 1
        state["made"].add(low)
        state["copies"][low] = copy

    def hook(event, args):
        if event not in ("os.remove", "os.rename", "open", "os.mkdir", "os.rmdir", "_winapi.CopyFile2") or state["busy"]:
            return
        if event == "open":
            flags = args[2] if len(args) > 2 and isinstance(args[2], int) else 0
            mode = args[1] if isinstance(args[1], str) else ""
            if not (flags & (os.O_TRUNC | os.O_WRONLY | os.O_RDWR) or any(c in mode for c in "wax+")):
                name = args[0]
                if isinstance(name, str) and len(_READ) < 400 and not name.lower().endswith((".py", ".pyc", ".pyd", ".dll", ".xlsx", ".docx", ".pptx", ".pdf", ".zip", ".png", ".jpg", ".ttf")):
                    seen = sys.modules.get("fc_seen")
                    if seen and len(seen._OPENED) < 40 and not ours(os.path.normcase(os.path.abspath(name))) and not os.path.normcase(os.path.abspath(name)).startswith(os.path.normcase(sys.prefix)):
                        seen._OPENED.setdefault(os.path.abspath(name))
                if isinstance(name, str) and name.lower().endswith((".csv", ".tsv", ".json", ".xlsx")) and len(_READ) < 400:
                    _READ.setdefault(os.path.abspath(name))
                return
        # The copy from before the job is the only way back, so no script may write over it.
        for name in args[:2] if event == "os.rename" else args[1:2] if event == "_winapi.CopyFile2" else args[:1]:
            if isinstance(name, (str, bytes, os.PathLike)) and os.path.normcase(os.path.abspath(os.fsdecode(name))).startswith(os.path.normcase(keep) + os.sep):
                raise PermissionError("This is the kept original. Nothing was written to it. Copy it to the real name first and change that file.")
        if guarded:
            refuse(event, args)
        state["busy"] = True
        try:
            second = event in ("os.rename", "_winapi.CopyFile2")
            if event == "os.rename":
                note(args[0])
                old, new = (os.path.abspath(os.fsdecode(x)) for x in args[:2])
                # Helpers write their own caches in the temporary folder. That is no change of the person's files.
                if not (ours(os.path.normcase(old)) and ours(os.path.normcase(new))):
                    state["moves"].append((old, new))
            note(args[1] if second else args[0])
            if event not in ("os.mkdir", "os.rmdir"):
                save(args[1] if second else args[0])
        except Exception:
            pass
        finally:
            state["busy"] = False

    if os.environ.get("FC_CHANGES"):
        atexit.register(report)
    sys.addaudithook(hook)
    if sys.platform == "win32":
        # Python copies with a Windows call that reports nothing by itself.
        copy = shutil._winapi.CopyFile2

        def told(source, target, *rest, **more):
            hook("_winapi.CopyFile2", (source, target))
            return copy(source, target, *rest, **more)

        shutil._winapi = type("Copies", (), {**vars(shutil._winapi), "CopyFile2": staticmethod(told)})


if __name__ == "sitecustomize":
    _keep_files()
    _allow_local_imports()
    _whole_lines()
    _show_values()
    if os.environ.get("FC_QUIET") == "1":
        import fc_quiet

        fc_quiet.guard()
