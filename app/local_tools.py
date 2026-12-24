"""Offline helpers. Inputs arrive as JSON from the host and never become commands."""

import csv
import io
import json
import os
import sys
import zipfile
from pathlib import Path

RUNTIME = Path(__file__).resolve().parent.parent / "runtime"
os.environ.update(
    OMP_NUM_THREADS="2",
    OPENBLAS_NUM_THREADS="1",
    MKL_NUM_THREADS="1",
    TOKENIZERS_PARALLELISM="false",
    HF_HUB_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    DO_NOT_TRACK="1",
    MPLBACKEND="Agg",
)


def rank(q):
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    d = RUNTIME / "embeddings"
    tok = Tokenizer.from_file(str(d / "tokenizer.json"))
    tok.enable_truncation(max_length=192)
    tok.enable_padding()
    so = ort.SessionOptions()
    so.intra_op_num_threads = 2
    so.inter_op_num_threads = 1
    sess = ort.InferenceSession(
        str(d / "model.onnx"), sess_options=so, providers=["CPUExecutionProvider"]
    )

    def embed(texts):
        ids = tok.encode_batch(texts)
        mask = np.array([v.attention_mask for v in ids], dtype=np.int64)
        arrays = {
            "input_ids": np.array([v.ids for v in ids], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.zeros_like(mask),
        }
        out = sess.run(None, {i.name: arrays[i.name] for i in sess.get_inputs()})[0]
        x = (out * mask[:, :, None]).sum(axis=1)
        return x / np.maximum(np.linalg.norm(x, axis=1)[:, None], 1e-8)

    query = embed([q["query"]])[0]
    rows = q["rows"]
    scores = []
    for i in range(0, len(rows), 12):
        scores.extend((embed(rows[i : i + 12]) @ query).tolist())
    return scores


def check_archive(p):
    with zipfile.ZipFile(p) as archive:
        files = archive.infolist()
        if len(files) > 2500 or sum(f.file_size for f in files) > 64000000:
            raise ValueError("The expanded document is too large.")


def table(p):
    sheet = None
    if p.suffix.lower() == ".xlsx":
        check_archive(p)
        from openpyxl import load_workbook

        book = load_workbook(p, data_only=True, read_only=True, keep_links=False)
        sheet = book.worksheets[0]
        source = sheet.iter_rows(
            max_col=min(50, sheet.max_column or 50), values_only=True
        )
    else:
        # Excel saves with semicolons in many countries, and often in the letters of Windows.
        raw = p.read_bytes()
        try:
            text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1252", "replace")
        first = text.partition("\n")[0]
        source = csv.reader(
            io.StringIO(text, newline=""),
            delimiter="\t" if p.suffix.lower() == ".tsv" else ";" if first.count(";") > first.count(",") else ",",
        )
    rows = []
    count = 0
    missing = []
    examples = []
    identity = None
    width = 0
    partial = False
    for i, row in enumerate(source):
        if i >= 10001:
            partial = True
            break
        count = i
        width = max(width, len(row))
        if len(rows) < 7:
            rows.append([str(x)[:100] if x is not None else "" for x in row[:20]])
        if i == 0:
            missing = [0] * min(len(row), 50)
            examples = [[] for _ in missing]
            known_ids = {"id", "ticket", "ticket id", "case", "case id", "record id", "issue", "issue id", "key", "asset id", "item id", "order id"}
            identity = next((index for index, field in enumerate(row[:50])
                             if str(field).strip().lower().replace("_", " ") in known_ids), None)
            if identity is None and row and str(row[0]).strip().lower() == "name":
                identity = 0
        else:
            for j in range(len(missing)):
                if j >= len(row) or row[j] is None or not str(row[j]).strip():
                    missing[j] += 1
                    if len(examples[j]) < 6:
                        tag = ""
                        if identity is not None and identity < len(row) and row[identity] is not None:
                            raw_id = str(row[identity]).strip()
                            if len(raw_id) <= 48 and raw_id.replace("-", "").replace("_", "").replace(".", "").isalnum():
                                tag = raw_id
                        examples[j].append([i + 1, tag])
    report = {
        "worksheet": sheet.title if sheet is not None else None,
        "data_rows": count,
        "columns_seen": width,
        "missing_by_column": missing,
        "missing_examples": examples,
        "sample_including_header": rows,
        "truncated": partial
        or width > 50
        or bool(sheet is not None and (sheet.max_column or 0) > 50),
        "note": "First row assumed to be headers. The sample shows up to 20 columns. Excel uses the first sheet and stored values only.",
    }
    if sheet is not None:
        book.close()
    return report


def document(p, page):
    if p.suffix.lower() == ".pdf":
        from pypdf import PdfReader

        reader = PdfReader(p)
        if reader.is_encrypted:
            raise ValueError("Use an unlocked PDF.")
        total = len(reader.pages)
        if page > total:
            raise ValueError("The selected PDF page does not exist.")
        text = reader.pages[page - 1].extract_text() or ""
        return {
            "page": page,
            "pages": total,
            "text": text[:6900],
            "truncated": len(text) > 6900,
            "note": "No extractable text. Attach this page as an image."
            if not text.strip()
            else "Verify the original layout.",
        }
    check_archive(p)
    from docx import Document

    doc = Document(p)
    parts = [para.text for para in doc.paragraphs if para.text.strip()]
    for t in doc.tables[:40]:
        parts.extend(" | ".join(c.text for c in row.cells) for row in t.rows[:100])
    text = "\n".join(parts)
    offset = (page - 1) * 6500
    return {
        "section": page,
        "sections": max(1, (len(text) + 6499) // 6500),
        "text": text[offset : offset + 6500],
        "note": "Body paragraphs followed by table excerpts. Section numbers are not printed page numbers.",
    }


def transcribe(p):
    import av
    import numpy as np
    from faster_whisper import WhisperModel

    # Decode only a local file object. Reject playlists and nested network inputs.
    samples = []
    length = 0
    with (
        p.open("rb") as fp,
        av.open(fp, options={"protocol_whitelist": "pipe"}) as infile,
    ):
        if not set(infile.format.name.split(",")) & {
            "wav",
            "mp3",
            "flac",
            "mov",
            "ogg",
            "mp4",
            "m4a",
            "webm",
            "matroska",
        }:
            raise ValueError("Select a supported audio file.")
        resampler = av.audio.resampler.AudioResampler(
            format="s16", layout="mono", rate=16000
        )
        for frame in infile.decode(audio=0):
            for chunk in resampler.resample(frame):
                length += chunk.samples
                if length > 16000 * 1800:
                    raise ValueError(
                        "Split recordings into clips of 30 minutes or less."
                    )
                samples.append(chunk.to_ndarray().reshape(-1))
        for chunk in resampler.resample(None):
            samples.append(chunk.to_ndarray().reshape(-1))
    if not samples or length < 4000:
        raise ValueError("Select a longer recording with speech.")
    model = WhisperModel(
        str(RUNTIME / "speech"),
        device="cpu",
        compute_type="int8",
        cpu_threads=3,
        num_workers=1,
        local_files_only=True,
    )
    segments, info = model.transcribe(
        np.concatenate(samples).astype("float32") / 32768.0,
        beam_size=3,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    text = "\n".join(
        f"[{int(s.start) // 60}:{int(s.start) % 60:02}] {s.text.strip()}"
        for s in segments
    )
    return {
        "seconds": round(info.duration),
        "language": info.language,
        "text": text[:100000],
        "truncated": len(text) > 100000,
        "note": "Automatic transcript. Verify names and quotations against the recording.",
    }


def spreadsheet(q):
    import base64
    import re

    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    text = q["body"].strip()
    lines = text.splitlines()
    if not lines:
        raise ValueError("Provide a table first.")
    if "|" in lines[0] and len(lines) > 1 and re.match(r"^[|:\s-]+$", lines[1]):
        rows = [
            [x.strip() for x in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
            for i, line in enumerate(lines)
            if i != 1 and line.strip()
        ]
    else:
        rows = list(
            csv.reader(io.StringIO(text), delimiter="\t" if "\t" in lines[0] else ",")
        )
    if (
        len(rows) > 5000
        or len(rows) < 2
        or not 2 <= len(rows[0]) <= 80
        or any(len(r) != len(rows[0]) for r in rows)
    ):
        raise ValueError(
            "Use one rectangular CSV, tab-separated or Markdown table with a header row and between 2 and 80 columns."
        )
    if q["action"] == "chart":
        import math

        from matplotlib.figure import Figure

        points = [float(r[1]) for r in rows[1:]]
        if len(points) > 24 or not all(math.isfinite(v) for v in points):
            raise ValueError("Use up to 24 rows with numbers in the second column.")
        fig = Figure(figsize=(9, max(3, 1 + len(points) * 0.4)), layout="constrained")
        ax = fig.subplots()
        ax.barh(range(len(points)), points, color="#425e81")
        ax.set_yticks(
            range(len(points)), [r[0][:42] for r in rows[1:]], parse_math=False
        )
        ax.invert_yaxis()
        ax.set_title(q["title"][:80], parse_math=False)
        ax.set_xlabel(rows[0][1][:60], parse_math=False)
        data = io.BytesIO()
        fig.savefig(data, format="png", dpi=150)
    else:
        w = Workbook()
        sh = w.active
        sh.title = "Records"
        sh.freeze_panes = "A2"
        for i, row in enumerate(rows, 1):
            for j, v in enumerate(row, 1):
                if len(v) > 32767:
                    raise ValueError("A cell is too long.")
                # Preserve identifiers, disable formula interpretation and never link external workbooks.
                c = sh.cell(i, j, v)
                c.data_type = "s"
                if i == 1:
                    c.font = Font(name="Calibri", size=11, color="FFFFFF", bold=True)
                    c.fill = PatternFill("solid", fgColor="34495E")
        for j, col in enumerate(zip(*rows), 1):
            sh.column_dimensions[get_column_letter(j)].width = max(
                12, min(54, max(map(len, col)) + 3)
            )
        sh.auto_filter.ref = sh.dimensions
        data = io.BytesIO()
        w.save(data)
    return {"content": base64.b64encode(data.getvalue()).decode("ascii")}


def run(req):
    action = req["action"]
    if action == "rank":
        return rank(req)
    if action in ("xlsx", "chart"):
        return spreadsheet(req)
    if action == "eml":
        import base64
        from email.message import EmailMessage
        from email.policy import SMTP

        msg = EmailMessage(policy=SMTP)
        msg["X-Unsent"] = "1"
        msg["To"] = req["to"]
        msg["Subject"] = req["title"]
        msg.set_content(req["body"])
        return {"content": base64.b64encode(msg.as_bytes()).decode("ascii")}
    p = Path(req["file"])
    if action == "table":
        return table(p)
    if action == "document":
        return document(p, req["page"])
    if action == "audio":
        return transcribe(p)
    raise ValueError("Unsupported action.")


if __name__ == "__main__":
    try:
        result = run(json.loads(sys.stdin.buffer.read()))
        print(json.dumps(result, ensure_ascii=True, allow_nan=False))
    except Exception as exc:  # noqa: BLE001 - Keep tracebacks and local paths out of model responses.
        print(
            json.dumps(
                {
                    "error": str(exc)[:160]
                    if isinstance(exc, ValueError)
                    else "Could not process this file. Check its size and format."
                }
            )
        )
        sys.exit(1)
