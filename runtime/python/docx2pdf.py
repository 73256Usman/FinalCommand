"""Word to PDF with the app's own converter, under the name that scripts expect. No Word needed."""
from pathlib import Path


def convert(input_path, output_path=None, keep_active=False):
    import fc_files
    import fc_office

    src = Path(input_path)
    if not src.exists():
        raise FileNotFoundError(f"{src} does not exist")
    files = sorted(src.glob("*.docx")) if src.is_dir() else [src]
    if not files:
        raise FileNotFoundError(f"No .docx file in {src}")
    made = []
    for f in files:
        to = Path(output_path) if output_path else f.parent
        if to.suffix.lower() != ".pdf":
            to = to / (f.stem + ".pdf")
        got = fc_office.convert(f, to, fc_files.PANDOC)
        if got.get("error"):
            raise RuntimeError(f"{f}: {got['error']}")
        made.append(str(to))
        print(f"written: {to}")
    return made
