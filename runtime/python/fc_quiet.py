"""Scripts that only calculate and read run in Ask mode without a question.

check() reads the text of a script and says yes only if everything in it is known to be harmless.
guard() stays on while such a script runs. The first attempt to change, send or start something, or to
read outside the project, ends the script before it happens. Then the person is asked.
Text that turns into a program only while the script runs is read by check() at that moment.

Both look at one process from the inside. They are no wall: what Windows itself would have to refuse is not refused here.
"""
import os
import re
import sys
from ast import AST, Attribute, Call, Constant, Import, ImportFrom, Load, Name, PyCF_ONLY_AST, Starred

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
    "testing test tests weave memmap DataSource open_memmap fromfile etree parse_xml write_c14n getroottree pypdfium2 read_parquet read_feather read_orc read_hdf read_xml read_html read_stata read_sas read_spss datasets plotting plot codegen autowrap interactive download unsafe_load full_load UnsafeLoader FullLoader Loader request requests eval query pipe "
    # What turns text or a name into a program, a module or a look into the running program.
    "exec getattr setattr delattr globals locals vars get_type_hints Formatter get_field import_module import_optional_dependency expandvars "
    "unsafe_load_all full_load_all CLoader CUnsafeLoader CFullLoader UnsafeConstructor FullConstructor Constructor "
    "gi_frame cr_frame ag_frame tb_frame tb_next f_back f_locals f_globals f_builtins f_code gi_code cr_code "
    # What decides where a module comes from.
    "ast marshal source_to_code find_spec load_module exec_module get_code meta_path path_hooks path_importer_cache".split()
)
READING = {"r", "rb", "rt", "br", "tr"}
_DUNDER = re.compile(r"__\w+__").search
_ADDRESS = re.compile(r"\s*(?:https?|ftp|file)://|\s*[\\/]{2}\w").match
# A place in a text that is filled in later, as in "{0.name}", and the steps it takes from one thing to the next.
_FIELD = re.compile(r"\{([^{}!:]*)").finditer
_STEP = re.compile(r"\.([^.\[\]]*)").findall


def _opens(call, first):
    """The way a file is opened: only for reading, and that has to stand in the text itself."""
    mode = call.args[first] if len(call.args) > first else None
    for k in call.keywords:
        if k.arg == "mode":
            mode = k.value
        elif k.arg not in ("encoding", "errors", "newline", "buffering", "file"):
            return False
    if any(isinstance(a, Starred) for a in call.args):
        return False
    return mode is None or (isinstance(mode, Constant) and mode.value in READING)


# The nodes of a tree. ast.walk would do, but a running script can put something else in its place.
def _below(node):
    for name in node._fields:
        value = getattr(node, name, None)
        if isinstance(value, AST):
            yield value
        elif isinstance(value, list):
            for x in value:
                if isinstance(x, AST):
                    yield x


def _all(tree):
    todo = [tree]
    while todo:
        node = todo.pop()
        yield node
        todo.extend(_below(node))


def check(source, inner=False):
    """inner: text that a running script hands to something that turns it into a program. Its os and sys are the modules."""
    try:
        tree = compile(source, "<unknown>", "exec", PyCF_ONLY_AST)
    except (SyntaxError, ValueError, TypeError, RecursionError, MemoryError):
        return False
    up = {child: node for node in _all(tree) for child in _below(node)}
    names = {"os": "os", "sys": "sys"} if inner else {}
    for node in _all(tree):
        if isinstance(node, Import):
            for a in node.names:
                top = a.name.split(".")[0]
                if top not in MODULES and a.name not in ("os", "os.path", "sys"):
                    return False
                if any(part in DOORS or part.startswith("_") for part in a.name.split(".")[1:]):
                    return False
                if top in ("os", "sys"):
                    # Under another name, text that is read later would not know the module for what it is.
                    if a.asname and a.name != "os.path":
                        return False
                    names[a.asname or top] = "path" if a.name == "os.path" and a.asname else top
        elif isinstance(node, ImportFrom):
            top = (node.module or "").split(".")[0]
            known = {"os": OS, "sys": SYS}.get(top)
            if node.level or (top not in MODULES and known is None) or any(p in DOORS or p.startswith("_") for p in (node.module or "").split(".")[1:]):
                return False
            for a in node.names:
                if a.name == "*" or a.name == "open" or (node.module != "os.path" and known is not None and a.name not in known) or (node.module != "__future__" and (a.name in DOORS or a.name.startswith("_"))):
                    return False
                if top == "os" and (node.module == "os.path" or a.name == "path"):
                    names[a.asname or a.name] = "path"
    for node in _all(tree):
        if isinstance(node, Name):
            if node.id in NAMES or (node.id.startswith("__") and node.id not in ("__name__", "__file__")):
                return False
            if node.id == "open":
                call = up.get(node)
                if not (isinstance(call, Call) and call.func is node and _opens(call, 1)):
                    return False
            if node.id in names and names[node.id] != "path":
                # The module itself is used only with a dot behind it. Handed on, nobody sees what happens with it.
                if not isinstance(up.get(node), Attribute):
                    return False
        elif isinstance(node, Attribute):
            owner = names.get(node.value.id) if isinstance(node.value, Name) else None
            base = node.value
            while isinstance(base, Attribute):
                base = base.value
            # What Python itself works with is not replaced by something of the script.
            if not isinstance(node.ctx, Load) and isinstance(base, Name) and base.id in names:
                return False
            if owner in ("os", "sys"):
                if node.attr not in (OS if owner == "os" else SYS):
                    return False
                continue
            if node.attr.startswith("_") or node.attr in DOORS:
                return False
            if node.attr == "open":
                call = up.get(node)
                if not (isinstance(call, Call) and call.func is node and _opens(call, 0 if not (isinstance(node.value, Name) and node.value.id in ("pdfplumber", "Image")) else 1)):
                    return False
            if node.attr == "write":
                own = node.value
                if not (isinstance(own, Attribute) and own.attr in ("stdout", "stderr")):
                    return False
        elif isinstance(node, Call):
            for k in node.keywords:
                if k.arg == "allow_pickle" and not (isinstance(k.value, Constant) and k.value.value is False):
                    return False
            name = node.func.attr if isinstance(node.func, Attribute) else ""
            # Without a place these only give text back. With one they write a file.
            if name in ("to_csv", "to_json", "to_excel", "to_html", "to_markdown", "to_latex", "to_string", "to_xml") and (name == "to_excel" or node.args or any(k.arg in (None, "path_or_buf", "buf", "path_or_buffer", "excel_writer") for k in node.keywords)):
                return False
        elif isinstance(node, Constant) and isinstance(node.value, str):
            if "__" in node.value and node.value.strip("_") != "main" and _DUNDER(node.value):
                return False
            if _ADDRESS(node.value) and node.value.strip().count(" ") == 0:
                return False
            # Such a place walks along dots like the script itself does, and the same doors stay shut.
            if "{" in node.value and any(a.startswith("_") or a in DOORS for m in _FIELD(node.value) for a in _STEP(m.group(1))):
                return False
    return True


_SECRET = re.compile(
    r"(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)[^\\/]*"
    r"|[^\\/]*\.(?:pem|key|pfx|p12|kdbx|ppk|jks|keystore)|[^\\/]*(?:password|passwd|credential|secret)[^\\/]*|\.(?:ssh|aws|gnupg|azure|kube)(?:[\\/].*)?)$",
    re.I,
)
_CHANGES = re.compile(
    r"^(?:os\.(?!listdir|scandir|walk|fwalk|getxattr|listxattr|add_dll_directory|putenv|unsetenv)|shutil\.|subprocess\.|_winapi\.(?!CloseHandle|OpenProcess)|socket\.(?!__new__|gethostname)|"
    r"winreg\.(?!OpenKey|QueryValue|EnumKey|EnumValue|ConnectRegistry|PyHKEY)|sqlite3\.|urllib\.|http\.|ftplib\.|smtplib\.|imaplib\.|poplib\.|telnetlib\.|webbrowser\.|"
    r"msvcrt\.|mmap\.|pickle\.find_class|pty\.|signal\.|syslog\.|fcntl\.|tempfile\.|ensurepip\.|code\.__new__|sys\.(?:addaudithook|setprofile|settrace)$|ctypes\.(?:call_function|cdata|string_at|create_|set_|dlsym/handle))"
)


# Library code that writes small programs from its own fixed text: the module, then its functions. Every other text
# that turns into a program while a script runs is read by check(). The app's own helpers look at the script once
# more to explain a wrong result or an error: they are named without a function and count only from the app's folder.
_WRITERS = {
    "fc_branches": (),
    "fc_joins": (),
    "fc_loops": (),
    "fc_marks": (),
    "fc_names": (),
    "fc_seen": (),
    "fc_sums": (),
    "fc_typed": (),
    "collections": ("namedtuple",),
    "dataclasses": ("add_fns_to_class",),
    "mpmath.ctx_mp_python": ("binary_op",),
    "scipy._external.array_api_compat._internal": ("clone_module",),
    "scipy._lib._bunch": ("_make_tuple_bunch",),
    "scipy.stats._distn_infrastructure": ("_attach_argparser_methods",),
    "sympy.parsing.sympy_parser": ("parse_expr",),
    "sympy.utilities.lambdify": ("_import",),
}
# A line in the first two that says in which letters the text is written. Python would then read other words than check().
_TWO = re.compile(rb"[^\r\n]*(?:\r\n?|\n)?[^\r\n]*").match
_COOKIE = re.compile(rb"#[^\r\n]*coding[:=]").search


def _rules():
    """Where a script may read. Nothing in here calls anything of the script: no text of one of its objects, no method
    of them, and no function that it could have put in the place of another. Otherwise the script would run inside
    the guard. Each caller gets rules of its own: what stands around os.stat can be reached by a script, what the
    guard holds cannot."""
    try:
        from nt import _getfinalpathname as final, _getfullpathname as full
    except ImportError:
        # shortcut: outside Windows the places come from Python's own path functions and are compared without case.
        # The app is shipped for Windows only; give this a look of its own before it goes anywhere else.
        final = full = os.path.realpath
    windows = final is not full
    lower, starts, ends, strip, swap, encode, decode = str.lower, str.startswith, str.endswith, str.rstrip, str.replace, str.encode, bytes.decode
    kind, child, text_of, bytes_of, write, leave, secret = type, issubclass, str.__str__, bytes.__bytes__, os.write, os._exit, _SECRET.search
    # Also the plainest names: when Python closes down they are gone, and the guard still has to tell one event from another.
    words, raw, number, missing, broken, wrong = str, bytes, int, FileNotFoundError, OSError, Exception
    coding, errors = sys.getfilesystemencoding(), sys.getfilesystemencodeerrors()

    def norm(p):
        p = lower(swap(p, "/", "\\"))
        if starts(p, "\\\\?\\unc\\"):
            return "\\\\" + p[8:]
        return p[4:] if starts(p, "\\\\?\\") else p

    def real(p):
        try:
            return norm(final(p))
        except wrong:
            return norm(full(p))

    tops = (*sys.path, sys.prefix, os.path.join(os.path.dirname(os.path.dirname(sys.prefix)), "app"), os.path.join(os.path.dirname(sys.prefix), "research"), os.path.join(os.path.dirname(sys.prefix), "science"), os.path.join(os.environ.get("WINDIR") or "C:\\Windows", "Fonts"))
    here = real(os.environ.get("FC_ROOT") or os.getcwd())
    # Both the name as it is written and the place it leads to: the app may lie behind a link.
    own = tuple({x for p in tops if p for x in (real(p), norm(full(p)))})
    entry = real(sys.argv[0]) if sys.argv and sys.argv[0] else ""
    more = tuple(real(p) for p in (os.environ.get("FC_ATTACHED") or "").split("|") if p)

    def stop(what, name):
        write(2, encode("\nFC_QUIET " + what + ": " + name + "\n", "utf-8", "replace"))
        leave(87)

    def within(low, top):
        return low == top or starts(low, strip(top, "\\") + "\\")

    def mine(low):
        if low == entry or ends(low, "\\nul"):
            return True
        for top in own:
            if within(low, top):
                return True
        return False

    def ours(path):
        """A file of the app or of Python itself."""
        return mine(norm(full(path))) or mine(real(path))

    def open_to(low):
        if within(low, here):
            return True
        for top in more:
            if within(low, top):
                return True
        return False

    def plain(name):
        """The place as plain text, as the system itself reads it. None for a file that is open already."""
        if name is None:
            return "."
        t = kind(name)
        if t is words:
            return name
        if child(t, number):
            return None
        if child(t, raw):
            return decode(bytes_of(name), coding, errors)
        if child(t, words):
            return text_of(name)
        # An object says where it lies only when it is asked, and could say something else the second time.
        stop("reads", "a place that only the script knows")

    def far(path):
        """Another computer or a device. Asking it for a file already tells it something, so the words alone decide."""
        if not windows:
            return False
        low = norm(full(path))
        return starts(low, "\\\\") and not ends(low, "\\nul") and not mine(low) and not open_to(low)

    def place(name):
        path = plain(name)
        if path is None:
            return
        if far(path):
            stop("reads", path)
        try:
            low = norm(final(path))
        except missing:
            # A place that does not exist tells nothing. Libraries look for such ones.
            return
        except broken:
            low = norm(full(path))
        if not mine(low) and (not open_to(low) or secret(low)):
            stop("reads", path)

    return stop, plain, far, place, ours, real, entry


def _watch():
    """What asks the system about a place without telling anybody gets a look in front of it. And every place is asked
    from its object once, here, so that nothing can give the guard a second answer later."""
    stop, plain, far, place, ours, real, entry = _rules()
    kind, child, fspath, decode, text_of, bytes_of, words, raw, number = type, issubclass, os.fspath, bytes.decode, str.__str__, bytes.__bytes__, str, bytes, int
    coding, errors = sys.getfilesystemencoding(), sys.getfilesystemencodeerrors()

    def sure(value):
        t = kind(value)
        if value is None or t is words or t is raw or child(t, number):
            return value
        value = fspath(value)
        t = kind(value)
        if t is words or t is raw:
            return value
        return bytes_of(value) if child(t, raw) else text_of(value)

    def watch(owner, name, asks):
        inner = getattr(owner, name, None)
        if inner is None:
            return

        def outer(*rest, **more):
            first = None
            if rest:
                first = sure(rest[0])
                rest = (first, *rest[1:])
            else:
                for key in ("path", "top"):
                    if key in more:
                        first = more[key] = sure(more[key])
            # Asking whether a file is there is no reading. Asking another computer for it is.
            if asks and (kind(first) is words or kind(first) is raw):
                text = first if kind(first) is words else decode(first, coding, errors)
                if far(text):
                    stop("reads", text)
            return inner(*rest, **more)

        setattr(owner, name, outer)
        for group in (os.supports_dir_fd, os.supports_fd, os.supports_follow_symlinks, os.supports_effective_ids):
            if inner in group:
                group.add(outer)

    for name in ("listdir", "scandir", "walk", "chdir"):
        watch(os, name, False)
    for name in ("stat", "lstat", "access", "readlink"):
        watch(os, name, True)
    for name in ("exists", "lexists", "isdir", "isfile", "islink", "isjunction", "isdevdrive", "_getfinalpathname", "_getvolumepathname"):
        watch(os.path, name, True)


def guard():
    stop, plain, far, place, ours, real, entry = _rules()
    starts, decode, kind, frame, get, space = str.startswith, bytes.decode, type, sys._getframe, dict.get, vars
    matches, parse, two, cookie, module, modules, writers = _CHANGES.match, check, _TWO, _COOKIE, type(sys), sys.modules, _WRITERS
    words, raw, number, anything = str, bytes, int, BaseException
    import _imp

    built_in = _imp.get_frozen_object
    ways = os.O_WRONLY | os.O_RDWR | os.O_TRUNC | os.O_CREAT | os.O_APPEND | getattr(os, "O_TEMPORARY", 0)
    spying = ("gc.get_objects", "gc.get_referrers", "gc.get_referents", "sys.monitoring.register_callback")
    vetting = [False]

    def where(made):
        """The module a running function belongs to, if it really is the module of that name."""
        spot = get(made.f_globals, "__name__")
        if kind(spot) is words:
            home = get(modules, spot)
            if kind(home) is module and space(home) is made.f_globals:
                return spot
        return "?"

    def hook(event, args):
        try:
            if kind(event) is not words:
                stop("does", "something without a name")
            if event == "open":
                mode, flags = args[1], args[2]
                if (mode is not None and kind(mode) is not words) or (kind(flags) is number and flags & ways):
                    stop("changes", plain(args[0]) or "a file")
                if mode is not None:
                    for c in "wax+":
                        if c in mode:
                            stop("changes", plain(args[0]) or "a file")
                place(args[0])
            elif event == "os.listdir" or event == "os.scandir" or event == "os.walk" or event == "os.chdir":
                place(args[0] if args else None)
            elif event == "import":
                name, file = args[0], args[1]
                if kind(name) is not words:
                    stop("does", "import")
                # These work on files by themselves, or run a program where no guard stands.
                for no in ("duckdb", "psutil", "win32api", "win32file", "win32com", "pythoncom", "cffi", "docx2pdf", "_interpreters"):
                    if name == no or starts(name, no + "."):
                        stop("does", "import " + name)
                # A module that is a program of its own comes from the app. One written in Python is read below, wherever it lies.
                if file is not None and not (kind(file) is words and ours(file)):
                    stop("does", "import " + name)
            elif event == "compile":
                if vetting[0]:
                    return
                source, name = args[0], args[1]
                if source is None:
                    # Python reads the script itself. The app has read its text before it started it.
                    if kind(name) is words and real(name) == entry:
                        return
                    stop("does", "compile")
                made = frame(1)
                code = made.f_code
                # A module of a library, read by Python itself.
                if starts(code.co_filename, "<frozen ") and kind(name) is words and ours(name):
                    return
                spot = where(made)
                if spot == "ast" and code.co_name == "parse":
                    # ast.parse only hands a text on. Who asked for it is what counts.
                    made = frame(2)
                    code = made.f_code
                    spot = where(made)
                fixed = get(writers, spot)
                if fixed is not None and (code.co_name in fixed if fixed else ours(code.co_filename)):
                    return
                if kind(source) is raw:
                    if cookie(two(source).group()):
                        stop("does", "compile in " + spot)
                    source = decode(source, "utf-8")
                elif kind(source) is not words:
                    stop("does", "compile in " + spot)
                vetting[0] = True
                fine = parse(source, True)
                vetting[0] = False
                if not fine:
                    stop("does", "compile in " + spot)
            elif event == "marshal.loads":
                # A program that was stored ready-made: only Python itself takes one, and only from the app's own files.
                made = frame(1)
                code = made.f_code
                file = None
                if code.co_filename == "<frozen importlib._bootstrap_external>" and code.co_name == "_compile_bytecode":
                    file = made.f_locals["bytecode_path"]
                elif code.co_filename == "<frozen zipimport>" and code.co_name == "_unmarshal_code":
                    file = made.f_locals["pathname"]
                elif code.co_filename == "<frozen importlib._bootstrap>" and made.f_locals["f"] is built_in:
                    # A module that is part of Python itself.
                    return
                if not (kind(file) is words and ours(file)):
                    stop("does", event)
            elif event == "winreg.ConnectRegistry":
                if args[0] is not None:
                    stop("does", event)
            elif event in spying or matches(event):
                stop("does", event)
        except anything:
            stop("does", "something the guard could not look at")

    # Python asks Windows which version it is and, when Windows is too busy to answer, starts the program "ver" for
    # it. No program starts without a question, so here that step gives nothing and Python takes what it knows itself.
    import platform

    platform._syscmd_ver = lambda system="", release="", version="", *rest, **more: (system, release, version)
    _watch()
    sys.addaudithook(hook)


if __name__ == "__main__":
    text = sys.stdin.buffer.read().decode("utf-8", "replace")
    print("harmless" if check(text) else "ask")
