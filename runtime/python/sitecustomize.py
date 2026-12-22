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
    else:
        return
    # Keep bundled dependencies ahead of project files. Never load a project's
    # .pth files, change interpreter settings, or modify the machine search path.
    if os.path.isdir(folder) and folder not in sys.path:
        sys.path.append(folder)


def _show_values():
    """When a script of the model crashes, show what the names on that line held."""
    if os.environ.get("FC_SHOW_VALUES") != "1":
        return
    default = sys.excepthook

    def hook(kind, error, trace):
        default(kind, error, trace)
        try:
            import linecache
            import re
            import reprlib
            import types

            entry = os.path.realpath(sys.argv[0]) if sys.argv else ""
            frame = None
            while trace:
                if os.path.realpath(trace.tb_frame.f_code.co_filename) == entry:
                    frame = (trace.tb_frame, trace.tb_lineno)
                trace = trace.tb_next
            if not frame:
                return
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
            if shown:
                print("Values on the line that failed:", *shown, sep="\n", file=sys.stderr)
        except Exception:
            pass

    sys.excepthook = hook


if __name__ == "sitecustomize":
    _allow_local_imports()
    _show_values()
