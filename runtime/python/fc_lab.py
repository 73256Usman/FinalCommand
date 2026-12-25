"""Read a single reviewed snapshot with fixed local operations. No user SQL or scripts."""

import collections
import csv
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

import fc_records

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "research"))


def read_json(path):
    def invalid(*_):
        raise ValueError

    return json.loads(
        path.read_text(encoding="utf-8-sig"),
        object_pairs_hook=fc_records.unique,
        parse_constant=invalid,
    )


def short(text):
    return re.sub(r"[^a-zA-Z0-9._/ @+-]", "_", str(text))[:85]


def profile(path, req):
    args = [str(path), "--limit", "2"]
    if req.get("top"):
        args.extend(["--top", req["top"]])
    if req.get("where"):
        args.extend(["--where", req["where"]])
    data = fc_records.profile(args)
    rows = [
        f"{data['valid']:,} valid records · {data['invalid']:,} invalid · {data['matched']:,} matched"
    ]
    rows += [
        "Selected fields only. Counts cover valid records. Examples are partial and may omit sensitive fields."
    ]
    for key, (lo, hi, n) in data["utcTextRanges"].items():
        rows.append(f"{key} · {lo} to {hi} · {n:,} UTC timestamps")
    for k, v in list(data["fields"].items())[:18]:
        count = (
            "many values"
            if v["values"] == "many"
            else ", ".join(f"{name} ({n:,})" for name, n in v["values"].items())
        )
        if v["partial"]:
            count += " …"
        if v["maximumAndLine"] is not None:
            value, line = v["maximumAndLine"]
            count += f" · max {value} on line {line}"
        rows.append(k + " · " + count[:195])
    data["fieldsNotShown"] = [*list(data["fields"])[18:], *data.get("fieldsNotShown", [])]
    for key, said in (("fieldsNotShown", "Fields not shown here"), ("noSuchField", "No record has the field")):
        if data.get(key):
            rows.append(said + " · " + ", ".join(data[key])[:600])
    examples = data.get("rareExamples", []) + data["sample"]
    if examples:
        rows.append("\nExamples by source line")
        for v in examples:
            rows.append(
                str(v["line"]) + "  " + json.dumps(v["data"], ensure_ascii=False)[:430]
            )
    return rows


def table(path, req):
    import duckdb

    # Fixed SQL. Never construct a query by concatenating source headers or input.
    db = duckdb.connect(
        config={
            "autoinstall_known_extensions": "false",
            "autoload_known_extensions": "false",
            "threads": 1,
            "memory_limit": "128MB",
            "max_temp_directory_size": "0B",
        }
    )
    try:
        sep = "\t" if path.suffix.lower() == ".tsv" else ","
        with path.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f, delimiter=sep, strict=True)
            head = next(reader)
            if not 1 <= len(head) <= 96 or len(set(k.lower() for k in head)) != len(
                head
            ):
                raise ValueError
            count = 0
            for row in reader:
                if not row:
                    continue
                if len(row) != len(head):
                    raise ValueError
                count += 1
        if not count:
            raise ValueError
        # The Node host copies to a new private folder. No source path/glob is used in the query.
        db.execute(
            "CREATE TEMP TABLE records AS SELECT * FROM read_csv(?, header=true, delim=?,sample_size=-1, parallel=false, strict_mode=true, compression='none')",
            [str(path), sep],
        )
        db.execute("SET enable_external_access = false")
        db.execute("SET lock_configuration = true")
        if db.execute("SELECT count(*) FROM records").fetchone()[0] != count:
            raise ValueError
        rows = [f"{count:,} rows · {len(head)} columns · DuckDB"]
        for item in db.execute("SUMMARIZE records").fetchall()[:48]:
            key, dtype, lo, hi, unique = item[:5]
            values = ""
            if re.fullmatch(
                r"(?:U?BIGINT|DOUBLE|INTEGER|DECIMAL.*|DATE|TIMESTAMP)", dtype
            ):
                values = f" · {lo} to {hi}"
            rows.append(
                f"{short(key)} · {dtype} · ≈{unique} distinct · {item[-1]}% null{values}"
            )
        if len(head) > 48:
            rows.append("Only the first 48 columns were reviewed.")
        return rows
    finally:
        db.close()


def capture(path, req):
    import dpkt
    import socket

    packets = total = 0
    start = end = None
    lengths = collections.Counter()
    protos = collections.Counter()
    src_ips = collections.Counter()
    dst_ips = collections.Counter()
    dst_ports = collections.Counter()
    dns_queries = collections.Counter()
    http_hosts = collections.Counter()
    with path.open("rb") as f:
        pre = f.read(4)
        f.seek(0)
        source = (
            dpkt.pcapng.Reader(f) if pre == b"\x0a\x0d\x0d\x0a" else dpkt.pcap.Reader(f)
        )
        for timestamp, buf in source:
            t = float(timestamp)
            if not 0 <= t <= 1e12:
                raise ValueError
            start = t if start is None else min(start, t)
            end = t if end is None else max(end, t)
            packets += 1
            total += len(buf)
            lengths[
                "Under 128"
                if len(buf) < 128
                else "128–1,023"
                if len(buf) < 1024
                else "1,024+"
            ] += 1
            try:
                eth = dpkt.ethernet.Ethernet(buf)
                ip = eth.data
                if isinstance(ip, dpkt.ip.IP):
                    src_ips[socket.inet_ntoa(ip.src)] += 1
                    dst_ips[socket.inet_ntoa(ip.dst)] += 1
                    l4 = ip.data
                    if isinstance(l4, dpkt.tcp.TCP):
                        protos["TCP"] += 1
                        dst_ports[f"TCP/{l4.dport}"] += 1
                        if l4.data and (l4.dport in (80, 8080, 8000) or l4.data.startswith((b"GET ", b"POST ", b"PUT ", b"HEAD "))):
                            try:
                                h = dpkt.http.Request(l4.data)
                                host = h.headers.get("host", "")
                                http_hosts[f"{h.method} {host}{h.uri[:48]}"] += 1
                            except Exception:
                                pass
                    elif isinstance(l4, dpkt.udp.UDP):
                        protos["UDP"] += 1
                        dst_ports[f"UDP/{l4.dport}"] += 1
                        if l4.dport == 53 or l4.sport == 53:
                            try:
                                dns = dpkt.dns.DNS(l4.data)
                                for q in dns.qd:
                                    dns_queries[q.name] += 1
                            except Exception:
                                pass
                    elif isinstance(l4, dpkt.icmp.ICMP):
                        protos["ICMP"] += 1
                    else:
                        protos[f"IP/{ip.p}"] += 1
                elif isinstance(ip, dpkt.ip6.IP6):
                    src_ips[socket.inet_ntop(socket.AF_INET6, ip.src)] += 1
                    dst_ips[socket.inet_ntop(socket.AF_INET6, ip.dst)] += 1
                    protos["IPv6"] += 1
                elif isinstance(ip, dpkt.arp.ARP):
                    protos["ARP"] += 1
                else:
                    protos[f"ETH/0x{eth.type:04x}"] += 1
            except Exception:
                protos["Other"] += 1
    if not packets:
        raise ValueError
    out = [
        f"{packets:,} packets read · {total:,} captured bytes · {end - start:.6f} seconds",
        "Protocols · " + (", ".join(f"{k} ({v:,})" for k, v in protos.most_common(10)) or "unknown"),
        "Frame lengths · " + ", ".join(f"{k}: {v:,}" for k, v in lengths.items()),
    ]
    if src_ips:
        out.append("Top sources · " + ", ".join(f"{k} ({v:,})" for k, v in src_ips.most_common(8)))
    if dst_ips:
        out.append("Top destinations · " + ", ".join(f"{k} ({v:,})" for k, v in dst_ips.most_common(8)))
    if dst_ports:
        out.append("Top dst ports · " + ", ".join(f"{k} ({v:,})" for k, v in dst_ports.most_common(10)))
    if dns_queries:
        out.append("DNS queries · " + ", ".join(f"{k} ({v:,})" for k, v in dns_queries.most_common(10)))
    if http_hosts:
        out.append("HTTP requests · " + ", ".join(f"{k} ({v:,})" for k, v in http_hosts.most_common(8)))
    return out


def _shannon_entropy(data):
    import math
    if not data:
        return 0.0
    counts = collections.Counter(data)
    n = len(data)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def identity(path, req):
    import hashlib
    import struct
    import datetime

    raw = path.read_bytes()
    sha256 = hashlib.sha256(raw).hexdigest()
    # Support ELF binaries as well as PE binaries.
    if raw[:4] == b"\x7fELF" and len(raw) >= 52:
        ei_class = raw[4]
        bits = "ELF64" if ei_class == 2 else "ELF32"
        endian = "<" if raw[5] == 1 else ">"
        e_type, e_machine = struct.unpack(endian + "HH", raw[16:20])
        machines = {3: "x86", 40: "ARM", 62: "x86_64", 183: "AArch64", 243: "RISC-V"}
        types = {1: "REL", 2: "EXEC", 3: "DYN/PIE", 4: "CORE"}
        return [
            f"{bits} · {types.get(e_type, str(e_type))} · {machines.get(e_machine, str(e_machine))}",
            f"Length · {len(raw):,} bytes · Overall entropy {_shannon_entropy(raw):.2f} bits/byte",
            f"SHA-256 · {sha256}",
        ]

    import pefile

    pe = pefile.PE(data=raw, fast_load=True)
    try:
        pe.parse_data_directories(
            directories=[
                pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"],
                pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_EXPORT"],
            ]
        )
        machine = pefile.MACHINE_TYPE.get(pe.FILE_HEADER.Machine, "Unknown").replace(
            "IMAGE_FILE_MACHINE_", ""
        )
        fmt = {0x10B: "PE32", 0x20B: "PE32+"}.get(pe.OPTIONAL_HEADER.Magic, "PE")
        ts = pe.FILE_HEADER.TimeDateStamp
        ts_str = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%SZ") if ts else "0"
        ep = pe.OPTIONAL_HEADER.AddressOfEntryPoint
        out = [
            f"{fmt} · {machine} · {pe.FILE_HEADER.NumberOfSections} sections · Entry 0x{ep:x} · Compiled {ts_str}",
            f"Length · {len(raw):,} bytes · Overall entropy {_shannon_entropy(raw):.2f} bits/byte",
            f"SHA-256 · {sha256}",
        ]
        sec_parts = []
        for s in pe.sections[:12]:
            sname = s.Name.rstrip(b"\x00").decode("ascii", "replace")
            ent = s.get_entropy()
            sec_parts.append(f"{sname}(raw={s.SizeOfRawData}, virt={s.Misc_VirtualSize}, H={ent:.2f})")
        if sec_parts:
            out.append("Sections · " + ", ".join(sec_parts))
        if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
            imps = []
            for entry in pe.DIRECTORY_ENTRY_IMPORT[:15]:
                dll = entry.dll.decode("ascii", "replace")
                imps.append(f"{dll}({len(entry.imports)})")
            out.append("Imports · " + ", ".join(imps))
        if hasattr(pe, "DIRECTORY_ENTRY_EXPORT") and pe.DIRECTORY_ENTRY_EXPORT:
            syms = pe.DIRECTORY_ENTRY_EXPORT.symbols or []
            names = [s.name.decode("ascii", "replace") for s in syms[:10] if s.name]
            out.append(f"Exports ({len(syms)}) · " + ", ".join(names))
        return out
    finally:
        pe.close()


def coverage_summary(path, req):
    import coverage

    data = read_json(path)
    stats = data["files"]
    if not isinstance(stats, dict) or len(stats) > 10000:
        raise ValueError
    skipped = []
    total = hit = 0
    for name, v in stats.items():
        missing = v["missing_lines"]
        s = v["summary"]
        n, c = s["num_statements"], s["covered_lines"]
        if not (
            type(c) is type(n) is int
            and 0 <= c <= n <= 10**8
            and len(missing) == n - c
            and all(type(x) is int and 0 < x < 10**8 for x in missing)
        ):
            raise ValueError
        total += n
        hit += c
        if missing:
            skipped.append((n - c, short(Path(name).name), missing[:15]))
    if (
        data["totals"]["num_statements"] != total
        or data["totals"]["covered_lines"] != hit
    ):
        raise ValueError
    percent = f"{100 * hit / total:.1f}%" if total else "No statements"
    return [
        f"{hit:,} of {total:,} statements covered · {percent}",
        f"Coverage.py JSON · {len(stats)} files reviewed · local reader {coverage.__version__}",
        "Largest gaps by file, up to 15 missing lines each",
    ] + [
        f"{name} · {n} missing · {', '.join(map(str, lines))}"
        for n, name, lines in sorted(skipped, reverse=True)[:12]
    ]


def inventory(path, req):
    import jq

    data = read_json(path)
    if not isinstance(data, dict):
        raise ValueError
    if data.get("bomFormat") == "CycloneDX":
        src, fmt = data["components"], "CycloneDX"
    elif "spdxVersion" in data:
        src, fmt = data["packages"], "SPDX"
    elif "lockfileVersion" in data:
        if not isinstance(data["packages"], dict):
            raise ValueError
        src, fmt = [v for k, v in data["packages"].items() if k], "npm lockfile"
    elif isinstance(data.get("artifacts"), list) and "descriptor" in data:
        src, fmt = data["artifacts"], "Syft"
    else:
        raise ValueError
    if (
        not isinstance(src, list)
        or len(src) > 50000
        or not all(isinstance(x, dict) for x in src)
    ):
        raise ValueError
    # jq receives a list of booleans, never an expression from the file.
    flags = [bool(x.get("version") or x.get("versionInfo")) for x in src]
    missing = jq.compile("map(select(. == false)) | length").input_value(flags).first()
    return [
        f"{fmt} · {len(src):,} entries · {missing:,} missing version information",
        "Counted top-level component records. This is an inventory check, not a vulnerability scan.",
    ]


def find(path, req):
    phrase = req["query"]
    if not re.fullmatch(r"[\w .+-]{2,80}", phrase) or not re.search(r"\w", phrase):
        raise ValueError
    db = sqlite3.connect(":memory:")
    try:
        db.execute("create virtual table docs using fts5(body,tokenize='unicode61')")
        with path.open(encoding="utf-8-sig") as f:
            for num, line in enumerate(f, 1):
                if num > 100000 or len(line) > 32000 or "\x00" in line:
                    raise ValueError
                db.execute(
                    "insert into docs(rowid,body) values(?,?)", (num, line.strip())
                )
        needle = '"' + phrase + '"'
        count = db.execute(
            "select count(*) from docs where docs match ?", (needle,)
        ).fetchone()[0]
        rows = db.execute(
            "select rowid,snippet(docs,0,'[',']','…',22) from docs where docs match ? order by rank,rowid limit 8",
            (needle,),
        )
        return [f"{count:,} matching lines · SQLite FTS5 · up to eight excerpts"] + [
            f"Line {n} · {s[:310]}" for n, s in rows
        ]
    finally:
        db.close()


def main():
    req = json.loads(sys.stdin.buffer.read(12000))
    path = Path(req["snapshot"])
    if (
        path.is_absolute()
        or len(path.parts) != 2
        or path.parts[0] != "reviewed"
        or not path.is_file()
        or path.is_symlink()
    ):
        raise ValueError
    action = {
        "log_profile": profile,
        "data_profile": table,
        "capture_summary": capture,
        "file_identity": identity,
        "test_coverage": coverage_summary,
        "inventory_summary": inventory,
        "reference_search": find,
    }[req["name"]]
    rows = action(path, req)
    print(json.dumps({"lines": rows}, ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print(
            json.dumps(
                {
                    "error": "This file could not be verified. Check its format, size, and contents."
                }
            )
        )
