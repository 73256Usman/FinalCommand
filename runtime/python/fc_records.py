"""Offline profile of a project JSONL file. Only bounded, quoted evidence is printed."""

import argparse
import heapq
import json
import math
import re
import stat
import sys
from pathlib import Path

SAFE = re.compile(r"^[@a-zA-Z_][a-zA-Z_0-9.-]{0,127}$")
# Keep all cybersecurity/log/telemetry fields (session, token, command, payload, message, headers, hashes) visible.
HIDE = re.compile(r"^$")
VALUE = re.compile(r"^[\s\S]{1,240}$", re.UNICODE)


def checked_file(name):
    base = Path.cwd().resolve()
    p = Path(name)
    if p.is_absolute() or p.drive or ".." in p.parts or ":" in name or not p.parts:
        raise ValueError
    for part in p.parts:
        if part.startswith("."):
            raise ValueError
        base = base / part
        if base.is_symlink() or base.is_junction():
            raise ValueError
    s = base.stat()
    if (
        not stat.S_ISREG(s.st_mode)
        or s.st_size > 1024**3
        or s.st_nlink != 1
        or base.suffix.lower() not in {".jsonl", ".ndjson"}
    ):
        raise ValueError
    return base, s


def safe(k, v, key_ok=False):
    if not key_ok and not SAFE.fullmatch(k):
        return False
    if type(v) in (int, float):
        return -1e25 < v < 1e25 and math.isfinite(v)
    return isinstance(v, (str, bool)) and len(str(v)) <= 240


def unique(items):
    row = dict(items)
    if len(row) != len(items):
        raise ValueError
    return row


def flat(data, top="", deep=0):
    """Events of most tools are nested. Their values get names such as event.code."""
    out = {}
    for k, v in data.items():
        if isinstance(v, dict) and v and deep < 4:
            out.update(flat(v, top + k + ".", deep + 1))
        else:
            out[top + k] = v
    return out


def same(value, wanted):
    if isinstance(value, list):
        return any(same(x, wanted) for x in value)
    return str(value) == wanted or isinstance(value, bool) and str(value).lower() == wanted.lower()


def profile(argv=None):
    p = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    p.add_argument("file")
    p.add_argument("--where", metavar="FIELD=VALUE", action="append", default=[])
    p.add_argument("--top", metavar="NUMBER_FIELD")
    p.add_argument("--limit", type=int, default=12)
    args = p.parse_args(argv)
    if not 1 <= args.limit <= 25 or len(args.where) > 6:
        raise ValueError
    filters = []
    for pair in args.where:
        key, sep, value = pair.partition("=")
        if not sep or not safe(key, value):
            raise ValueError
        filters.append((key, value))
    if args.top and not safe(args.top, 1):
        raise ValueError
    src, before = checked_file(args.file)
    cache = {}

    def accepted(k):
        if k not in cache and len(cache) < 1000:
            cache[k] = bool(SAFE.fullmatch(k))
        return cache.get(k, False)

    seen = valid = selected = bad = 0
    rows = []
    info = {}
    examples = {}
    ranges = {}
    left, unknown = {}, {k for k, _ in filters}
    with src.open("rb") as stream:
        while True:
            line = stream.readline(1024 * 1024 + 1)
            if not line:
                break
            if len(line) > 1024 * 1024:
                raise ValueError
            seen += 1
            if not line.strip():
                continue
            try:
                data = json.loads(line, object_pairs_hook=unique)
                if not isinstance(data, dict):
                    raise ValueError
                data = flat(data)
                if len(data) > 1000:
                    raise ValueError
            except (ValueError, RecursionError, UnicodeError):
                bad += 1
                continue
            valid += 1
            unknown -= data.keys()
            if filters and not all(same(data.get(k, ""), v) for k, v in filters):
                continue
            selected += 1
            small = {}
            for k, v in data.items():
                if not accepted(k) or not safe(k, v, True):
                    if v is not None and len(left) < 1000:
                        left[k] = 1
                    continue
                if k not in info:
                    if len(info) >= 36:
                        if len(left) < 1000:
                            left[k] = 1
                        continue
                    info[k] = [{}, False, None]
                if isinstance(v, str) and re.fullmatch(
                    r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z", v
                ):
                    t = v[:19] + "." + v[20:-1].ljust(6, "0") + "Z"
                    seen_range = ranges.setdefault(k, [t, t, 0])
                    seen_range[0] = min(t, seen_range[0])
                    seen_range[1] = max(t, seen_range[1])
                    seen_range[2] += 1
                bucket = info[k]
                if type(v) in (int, float) and (bucket[2] is None or v > bucket[2][0]):
                    bucket[2] = (v, seen)
                if not bucket[1]:
                    values = bucket[0]
                    key = str(v)
                    if key not in values and isinstance(v, str):
                        examples.setdefault(k, {})[key] = (seen, small)
                    values[key] = values.get(key, 0) + 1
                    if len(values) > 24:
                        bucket[1] = True
                        values.clear()
                        examples.pop(k, None)
                    elif key in examples.get(k, {}) and values[key] > 2:
                        examples[k].pop(key, None)
                if len(small) < 14:
                    small[k] = v
            if args.top:
                score = small.get(args.top, data.get(args.top))
                if type(score) not in (int, float) or not safe(args.top, score):
                    continue
            else:
                score = -seen
            item = (score, -seen, small)
            if len(rows) < args.limit:
                heapq.heappush(rows, item)
            elif item > rows[0]:
                heapq.heapreplace(rows, item)
    now = src.stat()
    if (before.st_ino, before.st_size, before.st_mtime_ns) != (
        now.st_ino,
        now.st_size,
        now.st_mtime_ns,
    ):
        raise ValueError
    summary = {
        k: {
            "values": "many" if varied else dict(list(values.items())[:12]),
            "partial": varied or len(values) > 12,
            "maximumAndLine": peak,
        }
        for k, (values, varied, peak) in info.items()
    }
    report = {
        "valid": valid,
        "invalid": bad,
        "matched": selected,
        "utcTextRanges": ranges,
        "fields": summary,
        "sample": [],
    }
    # Said and not dropped, or a field looks as if the log did not have it.
    left = [k for k in left if k not in info]
    if left:
        report["fieldsNotShown"] = [k[:80] for k in left[:40]] + ([f"and {len(left) - 40} more"] if len(left) > 40 else [])
    if unknown:
        report["noSuchField"] = sorted(unknown)
    for _, minus, row in sorted(rows, reverse=True):
        report["sample"].append({"line": -minus, "data": row})
        if len(json.dumps(report)) > 12500:
            report["sample"].pop()
            break
    # Select a few rare categories for follow-up. No assumptions about event names.
    if selected >= 100 and not args.top and not filters:
        rare = {}
        for k, values in examples.items():
            for value, (num, row) in values.items():
                if len(info[k][0]) > 1 and info[k][0][value] <= 2:
                    rare[num] = row
        report["rareExamples"] = []
        for num, row in sorted(rare.items())[:4]:
            report["rareExamples"].append({"line": num, "data": row})
            if len(json.dumps(report)) > 14000:
                report["rareExamples"].pop()
                break
    return report


if __name__ == "__main__":
    try:
        print(json.dumps(profile(), ensure_ascii=True, separators=(",", ":")))
    except (OSError, ValueError, OverflowError):
        sys.exit(
            "Cannot inspect this file or filter. Use a stable project-relative JSONL file and simple field names."
        )
