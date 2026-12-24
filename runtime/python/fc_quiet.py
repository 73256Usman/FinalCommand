"""Scripts that only calculate and read run in Ask mode without a question.

check() reads the text of a script and says yes only if everything in it is known to be harmless.
guard() stays on while such a script runs. The first attempt to change, send or start something, or to
read outside the project, ends the script before it happens. Then the person is asked.

In Auto a script may also make and change files in the project ("writes"). Deleting, moving, sending, starting
programs and every place outside the project still end it.
"""
import ast
import os
import re
import sys

MODULES = set(
    "__future__ math cmath statistics datetime time decimal fractions itertools functools collections re json csv random pathlib string "
    "textwrap calendar operator heapq bisect typing dataclasses enum unicodedata difflib hashlib base64 glob fnmatch zoneinfo numbers array copy "
    "pprint html struct abc contextlib tomllib locale secrets uuid "
    "numpy pandas scipy sympy openpyxl pdfplumber pypdf docx pptx read_any bs4 yaml dateutil tabulate".split()
)
OS = set("path listdir walk scandir getcwd sep linesep stat fspath PathLike cpu_count altsep curdir pardir extsep SEEK_SET SEEK_END".split())
SYS = set("stdout stderr stdin argv exit maxsize version version_info platform float_info int_info byteorder setrecursionlimit getsizeof set_int_max_str_digits".split())
NAMES = set("exec eval compile __import__ getattr setattr delattr globals locals vars breakpoint __builtins__ __loader__ __spec__ help memoryview".split())
# What changes, sends or starts something, or leads to a module that can.
DOORS = set(
    "system popen remove unlink rmdir removedirs mkdir makedirs write_text write_bytes writelines touch chmod symlink_to hardlink_to "
    "save savefig savetxt savez savez_compressed tofile dump to_pickle read_pickle to_sql read_sql to_parquet to_feather to_hdf to_clipboard read_clipboard "
    "os sys io builtins subprocess shutil socket ctypes ctypeslib importlib codecs inspect types threading multiprocessing urllib http mmap winreg pickle "
    "modules f2py distutils load_library attrgetter methodcaller environ putenv startfile spawn fork kill sympify parse_expr lambdify preview "
    "testing test tests weave memmap DataSource open_memmap fromfile etree parse_xml write_c14n getroottree pypdfium2 read_parquet read_feather read_orc read_hdf read_xml read_html read_stata read_sas read_spss datasets plotting plot codegen autowrap interactive download unsafe_load full_load UnsafeLoader FullLoader Loader request requests eval query pipe".split()
)
READING = {"r", "rb", "rt", "br", "tr"}
# What Auto allows on top. The guard sees each of these as an opened file or a new folder, and judges its place.
WRITES = set("write_text write_bytes writelines touch mkdir makedirs save savefig savetxt savez savez_compressed dump plot".split())
WRITE_MODULES = {"matplotlib", "PIL", "io"}


def _opens(call, first, writes=False):
    """The way a file is opened: only for reading, or in Auto also for writing, and that has to stand in the text itself."""
    mode = call.args[first] if len(call.args) > first else None
    for k in call.keywords:
        if k.arg == "mode":
            mode = k.value
        elif k.arg not in ("encoding", "errors", "newline", "buffering", "file"):
            return False
    if any(isinstance(a, ast.Starred) for a in call.args):
        return False
    return mode is None or (isinstance(mode, ast.Constant) and (mode.value in READING or (writes and isinstance(mode.value, str) and re.fullmatch(r"[rwaxbt+]{1,4}", mode.value) is not None)))


def check(source, writes=False):
    modules, doors, system = (MODULES | WRITE_MODULES, DOORS - WRITES, OS | {"mkdir", "makedirs"}) if writes else (MODULES, DOORS, OS)
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return False
    up = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    names = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                top = a.name.split(".")[0]
                if top not in modules and a.name not in ("os", "os.path", "sys"):
                    return False
                if any(part in doors or part.startswith("_") for part in a.name.split(".")[1:]):
                    return False
                if top in ("os", "sys"):
                    names[a.asname or top] = "path" if a.name == "os.path" and a.asname else top
        elif isinstance(node, ast.ImportFrom):
            top = (node.module or "").split(".")[0]
            known = {"os": system, "sys": SYS}.get(top)
            if node.level or (top not in modules and known is None) or any(p in doors or p.startswith("_") for p in (node.module or "").split(".")[1:]):
                return False
            for a in node.names:
                if a.name == "*" or a.name == "open" or (node.module != "os.path" and known is not None and a.name not in known) or (known is None and node.module != "__future__" and (a.name in doors or a.name.startswith("_"))):
                    return False
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            if node.id in NAMES or (node.id.startswith("__") and node.id not in ("__name__", "__file__")):
                return False
            if node.id == "open":
                call = up.get(node)
                if not (isinstance(call, ast.Call) and call.func is node and _opens(call, 1, writes)):
                    return False
            if node.id in names and names[node.id] != "path":
                # The module itself is used only with a dot behind it. Handed on, nobody sees what happens with it.
                if not isinstance(up.get(node), ast.Attribute):
                    return False
        elif isinstance(node, ast.Attribute):
            owner = names.get(node.value.id) if isinstance(node.value, ast.Name) else None
            if owner in ("os", "sys"):
                if node.attr not in (system if owner == "os" else SYS):
                    return False
                continue
            if node.attr.startswith("_") or node.attr in doors:
                return False
            if node.attr == "open":
                call = up.get(node)
                if not (isinstance(call, ast.Call) and call.func is node and _opens(call, 0 if not (isinstance(node.value, ast.Name) and node.value.id in ("pdfplumber", "Image", "io")) else 1, writes)):
                    return False
            if node.attr == "write" and not writes:
                own = node.value
                if not (isinstance(own, ast.Attribute) and own.attr in ("stdout", "stderr")):
                    return False
        elif isinstance(node, ast.Call):
            for k in node.keywords:
                if k.arg == "allow_pickle" and not (isinstance(k.value, ast.Constant) and k.value.value is False):
                    return False
            name = node.func.attr if isinstance(node.func, ast.Attribute) else ""
            # Without a place these only give text back. With one they write a file.
            if not writes and name in ("to_csv", "to_json", "to_excel", "to_html", "to_markdown", "to_latex", "to_string", "to_xml") and (name == "to_excel" or node.args or any(k.arg in (None, "path_or_buf", "buf", "path_or_buffer", "excel_writer") for k in node.keywords)):
                return False
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if "__" in node.value and node.value.strip("_") != "main" and re.search(r"__\w+__", node.value):
                return False
            if re.match(r"\s*(?:https?|ftp|file)://|\s*[\\/]{2}\w", node.value) and node.value.strip().count(" ") == 0:
                return False
    return True


_SECRET = re.compile(
    r"(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)[^\\/]*"
    r"|[^\\/]*\.(?:pem|key|pfx|p12|kdbx|ppk|jks|keystore)|[^\\/]*(?:password|passwd|credential|secret)[^\\/]*|\.(?:ssh|aws|gnupg|azure|kube)(?:[\\/].*)?)$",
    re.I,
)
# Fonts that a person installed for themselves. Windows names their real place, also to a script with a private AppData.
_FONTS = re.compile(r"\\appdata\\local\\microsoft\\windows\\fonts(?:\\[^\\]+\.(?:ttf|otf|ttc|fon))?$", re.I)
_CHANGES = re.compile(
    r"^(?:os\.(?!listdir|scandir|walk|fwalk|getxattr|listxattr|add_dll_directory|putenv|unsetenv)|shutil\.|subprocess\.|_winapi\.(?!CloseHandle|OpenProcess)|socket\.(?!__new__|gethostname)|"
    r"winreg\.(?!OpenKey|QueryValue|QueryInfoKey|EnumKey|EnumValue|ConnectRegistry|PyHKEY)|sqlite3\.|urllib\.|http\.|ftplib\.|smtplib\.|imaplib\.|poplib\.|telnetlib\.|webbrowser\.|"
    r"msvcrt\.|mmap\.|pickle\.find_class|pty\.|signal\.|syslog\.|fcntl\.|tempfile\.|ensurepip\.|code\.__new__|sys\.(?:addaudithook|setprofile|settrace)$|ctypes\.(?:call_function|cdata|string_at|create_|set_|dlsym/handle))"
)


def guard(writes=False):
    here = os.path.normcase(os.path.realpath(os.environ.get("FC_ROOT") or os.getcwd()))
    own = [os.path.normcase(os.path.realpath(p)) for p in (*sys.path, sys.prefix, os.path.join(os.path.dirname(os.path.dirname(sys.prefix)), "app"), os.path.join(os.path.dirname(sys.prefix), "research"), os.path.join(os.path.dirname(sys.prefix), "science"), os.path.join(os.environ.get("WINDIR") or "C:\\Windows", "Fonts")) if p]
    entry = os.path.normcase(os.path.realpath(sys.argv[0])) if sys.argv and sys.argv[0] else ""
    more = [os.path.normcase(os.path.realpath(p)) for p in (os.environ.get("FC_ATTACHED") or "").split("|") if p]
    real, normal, split, write, leave, matches = os.path.realpath, os.path.normcase, os.path.splitdrive, os.write, os._exit, _CHANGES.match
    secret = _SECRET.search
    state = {"busy": False}
    ways = os.O_WRONLY | os.O_RDWR | os.O_TRUNC | os.O_CREAT | os.O_APPEND

    def stop(what, name):
        write(2, f"\nFC_QUIET {what}: {name}\n".encode("utf-8", "replace"))
        leave(87)

    def within(low, top):
        return low == top or low.startswith(top.rstrip("\\") + "\\")

    env = lambda name: normal(real(os.environ[name])) if writes and os.environ.get(name) else ""
    # The app itself keeps the old version of a changed file and notes what happened. Everything temporary has a folder of its own.
    scratch, keep, notes, charts = env("TEMP"), env("FC_KEEP"), env("FC_CHANGES"), env("MPLCONFIGDIR")
    copies = set()

    def low_of(name):
        state["busy"] = True
        try:
            return normal(real(os.fsdecode(name)))
        finally:
            state["busy"] = False

    def allowed(name, making=True):
        """Whether Auto may write there. making is False for what takes a file away."""
        if not writes or not isinstance(name, (str, bytes, os.PathLike)):
            # A number is a file that was opened, and judged, before.
            return writes and isinstance(name, int)
        low = low_of(name)
        if scratch and within(low, scratch) or charts and (low == charts or within(low, charts) and re.match(r"fontlist|\.matplotlib-lock", os.path.basename(low))):
            return True
        if notes and low.startswith(notes):
            return True
        if keep and within(low, keep):
            copies.add(low)
            return making
        if not making or low == here or not within(low, here) or secret(low):
            return False
        if any(p.startswith(".") or p == "node_modules" for p in low[len(here):].strip("\\").split("\\")):
            return False
        try:
            # Undo keeps no copy of a larger file, see sitecustomize.py.
            return os.stat(low).st_size <= 500 << 20
        except OSError:
            return True

    def place(name):
        if name is None:
            name = "."
        if isinstance(name, int):
            return
        path = os.fsdecode(name)
        state["busy"] = True
        try:
            low = normal(real(path))
            # A place that does not exist tells nothing. Libraries look for such ones.
            if not os.path.lexists(path):
                return
        finally:
            state["busy"] = False
        if low == entry or low in copies or notes and low.startswith(notes) or scratch and within(low, scratch) or any(within(low, top) for top in own) or _FONTS.search(low) or low.endswith("\\nul"):
            return
        if not (within(low, here) or any(within(low, top) for top in more)):
            stop("reads", path)
        if secret(low):
            stop("reads", path)

    def hook(event, args):
        if state["busy"]:
            return
        if event == "open":
            mode, flags = args[1], args[2]
            if (isinstance(mode, str) and any(c in mode for c in "wax+")) or (isinstance(flags, int) and flags & ways):
                if not allowed(args[0]):
                    stop("changes", args[0])
                if low_of(args[0]) in copies or notes and low_of(args[0]).startswith(notes):
                    return
            place(args[0])
        elif event in ("os.listdir", "os.scandir", "os.walk"):
            place(args[0] if args else ".")
        elif event == "import":
            # These work on files by themselves, where nobody could stop them.
            if args[0].split(".")[0] in ("duckdb", "psutil", "win32api", "win32file", "win32com", "pythoncom", "cffi", "docx2pdf"):
                stop("does", "import " + args[0])
        elif event == "os.chdir":
            place(args[0])
        elif event == "os.mkdir" and allowed(args[0]):
            return
        elif event in ("os.remove", "os.rmdir", "os.utime") and allowed(args[0], False):
            return
        elif event == "os.rename" and allowed(args[0], False) and allowed(args[1], False):
            return
        elif event in ("tempfile.mkstemp", "tempfile.mkdtemp") and allowed(args[0], False):
            return
        elif event in ("shutil.copyfile", "_winapi.CopyFile2") and allowed(args[1]) and low_of(args[1]) in copies:
            return
        elif event == "_winapi.CreateFile" and allowed(args[0]) and (low_of(args[0]) in copies or notes and low_of(args[0]).startswith(notes)):
            return
        elif matches(event):
            stop("does", event + " " + " ".join(str(a)[:200] for a in args[:2]))

    sys.dont_write_bytecode = True
    sys.addaudithook(hook)


if __name__ == "__main__":
    text = sys.stdin.buffer.read().decode("utf-8", "replace")
    print("harmless" if check(text) else "writes" if check(text, True) else "ask")
