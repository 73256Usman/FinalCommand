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


if __name__ == "sitecustomize":
    _allow_local_imports()
