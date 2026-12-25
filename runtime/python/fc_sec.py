"""Portable authorized security research & red-team toolkit for FinalCommand.
Pure Python 3.13 + bundled dpkt/pefile/bandit/ruff. Invoked with JSON request on stdin.
"""
from __future__ import annotations

import asyncio
import base64
import collections
import datetime
import hashlib
import io
import ipaddress
import json
import math
import os
import re
import socket
import ssl
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
RUFF_EXE = Path(__file__).resolve().parent / ("ruff.exe" if sys.platform == "win32" else "ruff")
if not RUFF_EXE.is_file() and sys.platform != "win32":
    alt_ruff = ROOT / "runtime" / "python" / "bin" / "ruff"
    if alt_ruff.is_file():
        RUFF_EXE = alt_ruff

PORT_PRESETS = {
    "quick": [21, 22, 23, 25, 53, 80, 88, 110, 111, 135, 139, 143, 389, 443, 445, 465, 587, 636, 993, 995, 1433, 1521, 2049, 3306, 3389, 5432, 5900, 5985, 6379, 8000, 8080, 8443, 9000, 9200, 27017],
    "web": [80, 81, 3000, 443, 4443, 5000, 5001, 7001, 8000, 8008, 8080, 8081, 8443, 8888, 9000, 9090, 9443],
    "infra": [22, 53, 88, 123, 135, 139, 161, 389, 445, 636, 1433, 2049, 2375, 2376, 3268, 3306, 3389, 5432, 5985, 5986, 6379, 6443, 9200, 11211, 27017],
    "common": [20, 21, 22, 23, 25, 53, 67, 68, 69, 80, 81, 88, 110, 111, 119, 123, 135, 137, 138, 139, 143, 161, 179, 389, 443, 445, 465, 500, 514, 515, 548, 554, 587, 631, 636, 873, 902, 990, 993, 995, 1080, 1194, 1433, 1434, 1521, 1723, 2049, 2082, 2083, 2181, 2375, 2376, 3000, 3128, 3268, 3306, 3389, 3690, 4443, 4444, 4848, 5000, 5060, 5432, 5601, 5672, 5900, 5984, 5985, 5986, 6379, 6443, 6667, 7001, 7077, 8000, 8008, 8080, 8081, 8088, 8161, 8443, 8888, 9000, 9042, 9090, 9092, 9200, 9300, 9443, 10000, 11211, 15672, 27017, 50000],
}

WELL_KNOWN_SERVICES = {
    21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 80: "http", 88: "kerberos",
    110: "pop3", 111: "rpcbind", 135: "msrpc", 139: "netbios-ssn", 143: "imap", 389: "ldap",
    443: "https", 445: "smb", 465: "smtps", 587: "submission", 636: "ldaps", 993: "imaps",
    995: "pop3s", 1433: "mssql", 1521: "oracle", 2049: "nfs", 2375: "docker", 3000: "http-dev",
    3306: "mysql", 3389: "rdp", 5000: "http-alt", 5432: "postgres", 5900: "vnc", 5985: "winrm",
    5986: "winrm-ssl", 6379: "redis", 6443: "k8s-api", 8000: "http-alt", 8080: "http-proxy",
    8443: "https-alt", 9000: "http-alt", 9200: "elasticsearch", 11211: "memcached", 27017: "mongodb",
}

SUSPICIOUS_APIS = {
    "VirtualAlloc", "VirtualAllocEx", "VirtualProtect", "VirtualProtectEx",
    "WriteProcessMemory", "ReadProcessMemory", "CreateRemoteThread", "NtCreateThreadEx",
    "NtUnmapViewOfSection", "SetWindowsHookExA", "SetWindowsHookExW", "GetAsyncKeyState",
    "IsDebuggerPresent", "CheckRemoteDebuggerPresent", "WinExec", "ShellExecuteA",
    "ShellExecuteW", "CreateProcessA", "CreateProcessW", "URLDownloadToFileA",
    "URLDownloadToFileW", "InternetOpenA", "InternetOpenW", "HttpSendRequestA",
    "CryptEncrypt", "CryptDecrypt", "BCryptEncrypt", "OpenProcessToken",
    "AdjustTokenPrivileges", "LookupPrivilegeValueA", "LoadLibraryA", "LoadLibraryW",
    "GetProcAddress", "RegSetValueExA", "RegSetValueExW",
}


def _shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = collections.Counter(data)
    n = len(data)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def _until(req: dict) -> float:
    """When a long look has to stop, so that what was found is told before the caller gives up."""
    return time.monotonic() + 0.65 * max(2.0, min(120.0, float(req.get("timeoutMs") or 45000) / 1000))


def _parse_ports(spec) -> list[int]:
    if not spec:
        return list(PORT_PRESETS["quick"])
    if isinstance(spec, list):
        return sorted({int(p) for p in spec if 1 <= int(p) <= 65535})[:1024]
    s = str(spec).strip().lower()
    if s in PORT_PRESETS:
        return list(PORT_PRESETS[s])
    ports: set[int] = set()
    for part in s.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            lo, hi = max(1, int(a)), min(65535, int(b))
            for p in range(lo, min(hi + 1, lo + 2048)):
                ports.add(p)
        else:
            p = int(part)
            if 1 <= p <= 65535:
                ports.add(p)
    return sorted(ports)[:2048]


def _expand_targets(target: str) -> list[str]:
    t = target.strip()
    if "/" in t:
        net = ipaddress.ip_network(t, strict=False)
        hosts = [str(ip) for ip in net.hosts()] if net.num_addresses > 2 else [str(ip) for ip in net]
        return hosts[:256]
    return [t]


async def _probe_port(host: str, port: int, timeout: float, grab_banner: bool, sem: asyncio.Semaphore):
    async with sem:
        t0 = time.perf_counter()
        try:
            reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=timeout)
        except Exception:
            return None
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        banner = ""
        if grab_banner:
            try:
                if port in (80, 81, 3000, 5000, 8000, 8008, 8080, 8081, 8888, 9000, 9200):
                    writer.write(f"HEAD / HTTP/1.0\r\nHost: {host}\r\n\r\n".encode("ascii", "ignore"))
                    await writer.drain()
                elif port == 6379:
                    writer.write(b"PING\r\n")
                    await writer.drain()
                data = await asyncio.wait_for(reader.read(512), timeout=min(0.6, timeout))
                banner = data.decode("utf-8", "replace").strip().replace("\r\n", " | ").replace("\n", " | ")[:220]
            except Exception:
                pass
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass
        service = WELL_KNOWN_SERVICES.get(port, "unknown")
        if banner.startswith("SSH-"):
            service = "ssh"
        elif banner.startswith("HTTP/"):
            service = "http"
        elif banner.startswith("220 ") and "FTP" in banner.upper():
            service = "ftp"
        elif banner.startswith("220 ") and ("SMTP" in banner.upper() or "ESMTP" in banner.upper()):
            service = "smtp"
        elif banner.startswith("+PONG"):
            service = "redis"
        return {"host": host, "port": port, "state": "open", "service": service, "latencyMs": latency_ms, "banner": banner}


def action_port_scan(req: dict) -> dict:
    target = str(req.get("target", "")).strip()
    if not target:
        return {"error": "target is required (IP, hostname, or CIDR up to /24)."}
    ports = _parse_ports(req.get("ports"))
    hosts = _expand_targets(target)
    timeout = max(0.15, min(5.0, float(req.get("timeout", 0.7))))
    concurrency = max(1, min(250, int(req.get("concurrency", 100))))
    grab_banner = req.get("banner", True) is not False

    async def runner():
        sem = asyncio.Semaphore(concurrency)
        tasks = [_probe_port(h, p, timeout, grab_banner, sem) for h in hosts for p in ports]
        found = await asyncio.gather(*tasks)
        return [r for r in found if r is not None]

    t0 = time.perf_counter()
    open_ports = asyncio.run(runner())
    open_ports.sort(key=lambda r: (r["host"], r["port"]))
    return {
        "target": target,
        "hostsScanned": len(hosts),
        "portsPerHost": len(ports),
        "openCount": len(open_ports),
        "durationMs": round((time.perf_counter() - t0) * 1000, 1),
        "openPorts": open_ports,
    }


def _dns_encode_name(name: str) -> bytes:
    out = b""
    for label in name.strip(".").split("."):
        b = label.encode("idna")
        out += bytes([len(b)]) + b
    return out + b"\x00"


def _dns_decode_name(buf: bytes, off: int) -> tuple[str, int]:
    labels = []
    jumped = False
    orig_off = off
    seen = set()
    while off < len(buf):
        if off in seen:
            break
        seen.add(off)
        ln = buf[off]
        if ln == 0:
            off += 1
            break
        if (ln & 0xC0) == 0xC0:
            ptr = ((ln & 0x3F) << 8) | buf[off + 1]
            if not jumped:
                orig_off = off + 2
                jumped = True
            off = ptr
        else:
            off += 1
            labels.append(buf[off : off + ln].decode("utf-8", "replace"))
            off += ln
    return ".".join(labels), (orig_off if jumped else off)


def _dns_query_udp(name: str, qtype: int, server: str = "1.1.1.1", timeout: float = 2.0) -> list[str]:
    tid = int.from_bytes(os.urandom(2), "big")
    pkt = struct.pack("!HHHHHH", tid, 0x0100, 1, 0, 0, 0) + _dns_encode_name(name) + struct.pack("!HH", qtype, 1)
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(timeout)
    try:
        sock.sendto(pkt, (server, 53))
        resp, _ = sock.recvfrom(4096)
    except Exception:
        return []
    finally:
        sock.close()
    if len(resp) < 12:
        return []
    _, _, qdcount, ancount, _, _ = struct.unpack("!HHHHHH", resp[:12])
    off = 12
    for _ in range(qdcount):
        _, off = _dns_decode_name(resp, off)
        off += 4
    answers = []
    for _ in range(ancount):
        if off >= len(resp):
            break
        _, off = _dns_decode_name(resp, off)
        if off + 10 > len(resp):
            break
        rtype, _, _, rdlen = struct.unpack("!HHIH", resp[off : off + 10])
        off += 10
        rdata = resp[off : off + rdlen]
        if rtype == 1 and rdlen == 4:
            answers.append(socket.inet_ntoa(rdata))
        elif rtype == 28 and rdlen == 16:
            answers.append(socket.inet_ntop(socket.AF_INET6, rdata))
        elif rtype in (2, 5, 12):
            nm, _ = _dns_decode_name(resp, off)
            answers.append(nm)
        elif rtype == 15 and rdlen >= 3:
            pref = struct.unpack("!H", rdata[:2])[0]
            exch, _ = _dns_decode_name(resp, off + 2)
            answers.append(f"{pref} {exch}")
        elif rtype == 16:
            parts = []
            i = 0
            while i < len(rdata):
                l = rdata[i]
                i += 1
                parts.append(rdata[i : i + l].decode("utf-8", "replace"))
                i += l
            answers.append("".join(parts))
        elif rtype == 6:
            mname, o2 = _dns_decode_name(resp, off)
            rname, _ = _dns_decode_name(resp, o2)
            answers.append(f"{mname} {rname}")
        off += rdlen
    return answers


def action_dns_lookup(req: dict) -> dict:
    target = str(req.get("target", "")).strip()
    server = str(req.get("dnsServer", "1.1.1.1")).strip() or "1.1.1.1"
    if not target:
        return {"error": "target hostname or IP is required."}
    out: dict = {"target": target, "records": {}}
    # System resolver for A/AAAA + reverse PTR
    try:
        infos = socket.getaddrinfo(target, None)
        out["records"]["A"] = sorted({i[4][0] for i in infos if i[0] == socket.AF_INET})
        out["records"]["AAAA"] = sorted({i[4][0] for i in infos if i[0] == socket.AF_INET6})
    except Exception as e:
        out["systemResolverError"] = str(e)
    try:
        ipaddress.ip_address(target)
        try:
            host, aliases, _ = socket.gethostbyaddr(target)
            out["records"]["PTR"] = [host, *aliases]
        except Exception:
            out["records"]["PTR"] = []
        return out
    except ValueError:
        pass
    for rname, code in [("CNAME", 5), ("MX", 15), ("TXT", 16), ("NS", 2), ("SOA", 6)]:
        vals = _dns_query_udp(target, code, server=server)
        if vals:
            out["records"][rname] = vals
    return out


def action_tls_inspect(req: dict) -> dict:
    target = str(req.get("target", "")).strip()
    port = int(req.get("port", 443) or 443)
    timeout = max(1.0, min(15.0, float(req.get("timeout", 5.0))))
    if not target:
        return {"error": "target hostname or IP is required."}
    verified = True
    verify_error = ""
    der = b""
    cert_dict = {}
    proto = ""
    cipher = ()
    for verify_mode in (True, False):
        ctx = ssl.create_default_context()
        if not verify_mode:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            verified = False
        try:
            with socket.create_connection((target, port), timeout=timeout) as sock:
                with ctx.wrap_socket(sock, server_hostname=target) as ssock:
                    proto = ssock.version() or ""
                    cipher = ssock.cipher() or ()
                    der = ssock.getpeercert(binary_form=True) or b""
                    cert_dict = ssock.getpeercert() or {}
                    break
        except ssl.SSLCertVerificationError as e:
            verify_error = str(e)
            continue
        except Exception as e:
            return {"target": target, "port": port, "error": str(e)}
    fp = hashlib.sha256(der).hexdigest() if der else ""
    sans = [f"{k}:{v}" for k, v in cert_dict.get("subjectAltName", [])] if cert_dict else []
    not_after = cert_dict.get("notAfter", "")
    days_left = None
    if not_after:
        try:
            exp = datetime.datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=datetime.timezone.utc)
            days_left = (exp - datetime.datetime.now(datetime.timezone.utc)).days
        except Exception:
            pass
    return {
        "target": target,
        "port": port,
        "tlsVersion": proto,
        "cipher": cipher[0] if cipher else "",
        "cipherBits": cipher[2] if len(cipher) > 2 else None,
        "chainVerified": verified,
        **({"verifyError": verify_error} if verify_error else {}),
        "subject": dict(x[0] for x in cert_dict.get("subject", [])) if cert_dict else {},
        "issuer": dict(x[0] for x in cert_dict.get("issuer", [])) if cert_dict else {},
        "notBefore": cert_dict.get("notBefore", ""),
        "notAfter": not_after,
        "daysUntilExpiry": days_left,
        "sans": sans[:30],
        "sha256Fingerprint": fp,
    }


def action_http_audit(req: dict) -> dict:
    url = str(req.get("target", "")).strip()
    if not url:
        return {"error": "target URL is required."}
    if not re.match(r"^https?://", url, re.I):
        url = "http://" + url
    timeout = max(1.0, min(20.0, float(req.get("timeout", 8.0))))
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx), _NoRedirect())
    cur = url
    chain = []
    status = 0
    headers_map: dict[str, list[str]] = {}
    body = b""
    t0 = time.perf_counter()
    for _ in range(6):
        r = urllib.request.Request(cur, headers={"User-Agent": "FinalCommand-SecAudit/1.0"})
        try:
            with opener.open(r, timeout=timeout) as resp:
                status = resp.status
                headers_map = {}
                for k, v in resp.headers.items():
                    headers_map.setdefault(k.lower(), []).append(v)
                body = resp.read(262144)
                chain.append({"url": cur, "status": status})
                break
        except urllib.error.HTTPError as e:
            status = e.code
            headers_map = {}
            for k, v in e.headers.items():
                headers_map.setdefault(k.lower(), []).append(v)
            chain.append({"url": cur, "status": status})
            loc = e.headers.get("Location")
            if status in (301, 302, 303, 307, 308) and loc:
                cur = urllib.parse.urljoin(cur, loc)
                continue
            body = e.read(65536) if e.fp else b""
            break
        except Exception as e:
            return {"url": url, "error": str(e)}

    sec_headers = [
        "strict-transport-security", "content-security-policy", "x-frame-options",
        "x-content-type-options", "referrer-policy", "permissions-policy",
        "access-control-allow-origin", "access-control-allow-credentials",
    ]
    present = {h: headers_map[h][0] for h in sec_headers if h in headers_map}
    missing = [h for h in sec_headers[:6] if h not in headers_map]
    cookies_audit = []
    for raw_c in headers_map.get("set-cookie", []):
        cname = raw_c.split("=", 1)[0].strip()
        flags = raw_c.lower()
        issues = []
        if "httponly" not in flags:
            issues.append("missing HttpOnly")
        if "secure" not in flags:
            issues.append("missing Secure")
        if "samesite" not in flags:
            issues.append("missing SameSite")
        cookies_audit.append({"cookie": cname, "issues": issues})
    text = body.decode("utf-8", "replace")
    title_m = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
    fingerprints = {k: headers_map[k][0] for k in ("server", "x-powered-by", "x-aspnet-version", "via") if k in headers_map}
    return {
        "finalUrl": cur,
        "status": status,
        "durationMs": round((time.perf_counter() - t0) * 1000, 1),
        "redirectChain": chain,
        "title": re.sub(r"\s+", " ", title_m.group(1)).strip()[:140] if title_m else "",
        "fingerprints": fingerprints,
        "securityHeadersPresent": present,
        "securityHeadersMissing": missing,
        "cookiesAudit": cookies_audit,
        "bodyBytes": len(body),
        "bodySha256": hashlib.sha256(body).hexdigest(),
    }


# Endings that make a word with dots an address and not a file or a piece of code such as System.IO.
ADDRESS_ENDS = "com|net|org|info|biz|io|co|me|cc|tv|ws|to|top|xyz|site|online|shop|club|live|icu|pw|su|app|dev|cloud|link|click|work|space|website|store|tech|pro|gov|edu|mil|int|eu|ru|cn|uk|de|fr|nl|it|es|pl|ua|br|in|jp|kr|ir|kp|tr|us|ca|au|ch|at|se|no|be|cz|ro|onion|bit|local|internal|test|invalid|example"
DOMAIN = re.compile(r"((?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+(?:" + ADDRESS_ENDS + r"))(?::\d{1,5})?(?:/\S*)?", re.I)
# Names that programs use to notice that they run already. The Windows functions for it are no such names.
MUTEX = re.compile(r"(?:Global|Local|Session\\\d+)\\[^\\]+$|^(?!.*(?:(?:Create|Open|Release)Mut|pthread_|_Py|PyMutex|_(?:un|try)?lock\b|_init\b|_destroy\b))[\w.{}:\\-]*(?:mutex|mutant)[\w.{}:\\-]*$", re.I)
LISTED = 100


def _readable(s: str) -> bool:
    # Machine code gives short runs such as "D$ H9" or "WATAVH" that say nothing.
    if re.fullmatch(r"[^A-Za-z]*x? ?[ATUVWSH_^\[\] ]+", s) or not any(re.search("[aeiouy]", w, re.I) for w in re.findall(r"[A-Z]?[a-z]{3,}|[A-Z]{4,}", s)):
        return False
    return sum(c.isalnum() or c in " ._-/\\:" for c in s) >= 0.8 * len(s)


def action_binary_triage(req: dict) -> dict:
    fp = Path(str(req.get("file", "")))
    if not fp.is_file():
        return {"error": f"File not found: {fp}"}
    raw = fp.read_bytes()
    entropy = _shannon_entropy(raw)
    out: dict = {
        "file": str(fp),
        "sizeBytes": len(raw),
        "md5": hashlib.md5(raw).hexdigest(),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "entropy": round(entropy, 3),
        "packedLikely": entropy >= 7.2,
    }
    if raw[:2] == b"MZ":
        try:
            import pefile
            pe = pefile.PE(data=raw, fast_load=True)
            try:
                pe.parse_data_directories(directories=[
                    pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"],
                    pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_EXPORT"],
                ])
                ts = pe.FILE_HEADER.TimeDateStamp
                out["format"] = {0x10B: "PE32", 0x20B: "PE32+"}.get(pe.OPTIONAL_HEADER.Magic, "PE")
                out["machine"] = pefile.MACHINE_TYPE.get(pe.FILE_HEADER.Machine, "Unknown").replace("IMAGE_FILE_MACHINE_", "")
                out["entryPoint"] = hex(pe.OPTIONAL_HEADER.AddressOfEntryPoint)
                out["compiledUtc"] = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).isoformat() if ts else ""
                sections = []
                for s in pe.sections[:16]:
                    ch = s.Characteristics
                    perms = ("R" if ch & 0x40000000 else "-") + ("W" if ch & 0x80000000 else "-") + ("X" if ch & 0x20000000 else "-")
                    sections.append({
                        "name": s.Name.rstrip(b"\x00").decode("ascii", "replace"),
                        "rawSize": s.SizeOfRawData,
                        "virtualSize": s.Misc_VirtualSize,
                        "entropy": round(s.get_entropy(), 2),
                        "perms": perms,
                    })
                out["sections"] = sections
                imports = {}
                suspicious = []
                if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
                    for e in pe.DIRECTORY_ENTRY_IMPORT[:25]:
                        dll = e.dll.decode("ascii", "replace")
                        funcs = []
                        for imp in e.imports:
                            fn = imp.name.decode("ascii", "replace") if imp.name else f"ord_{imp.ordinal}"
                            funcs.append(fn)
                            if fn in SUSPICIOUS_APIS:
                                suspicious.append(f"{dll}!{fn}")
                        imports[dll] = len(funcs)
                out["importsSummary"] = imports
                out["suspiciousApis"] = sorted(set(suspicious))[:40]
            finally:
                pe.close()
        except Exception as e:
            out["peError"] = str(e)
    elif raw[:4] == b"\x7fELF" and len(raw) >= 52:
        endian = "<" if raw[5] == 1 else ">"
        e_type, e_machine = struct.unpack(endian + "HH", raw[16:20])
        out["format"] = "ELF64" if raw[4] == 2 else "ELF32"
        out["elfType"] = {1: "REL", 2: "EXEC", 3: "DYN/PIE", 4: "CORE"}.get(e_type, str(e_type))
        out["machine"] = {3: "x86", 40: "ARM", 62: "x86_64", 183: "AArch64", 243: "RISC-V"}.get(e_machine, str(e_machine))

    # ASCII + UTF-16LE string extraction & categorization
    part = 16 * 1024 * 1024
    look = raw if len(raw) <= 2 * part else raw[:part] + b"\n" + raw[-part:]
    ascii_strs = [m.group(0).decode("ascii", "ignore") for m in re.finditer(rb"[ -~]{5,180}", look)]
    utf16_strs = [m.group(0).decode("utf-16le", "ignore") for m in re.finditer(rb"(?:[ -~]\x00){5,120}", look)]
    all_strs = list(dict.fromkeys(ascii_strs + utf16_strs))
    out["stringCounts"] = {"ascii": len(ascii_strs), "utf16": len(utf16_strs)}
    out["searchedBytes"] = min(len(raw), 2 * part)
    found = {
        "urls": [s for s in all_strs if re.search(r"https?://\S+", s, re.I)],
        "ips": sorted(set(m.group(0) for s in all_strs for m in re.finditer(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", s))),
        "registryKeys": [s for s in all_strs if re.search(r"(?:HKLM|HKCU|HKEY_|Software\\Microsoft\\Windows)", s, re.I)],
        "commands": [s for s in all_strs if re.search(r"(?:powershell|cmd\.exe|/bin/sh|certutil|whoami|net user|schtasks|curl |wget )", s, re.I)],
        # Only a string that is an address, or a list of them. "System.IO" is code.
        "domains": sorted({m.group(1).lower() for s in all_strs if "." in s for parts in [[p for p in re.split(r"[\s,;|]+", s) if p]] if all(DOMAIN.fullmatch(p) for p in parts) for m in map(DOMAIN.fullmatch, parts) if m.group(1) in (m.group(1).lower(), m.group(1).upper())}),
        "mutexNames": [m.group(0) for s in all_strs if (m := MUTEX.search(s))],
        "debugPaths": [s for s in all_strs if re.search(r"\.pdb$", s, re.I)],
    }
    out["indicatorCounts"] = {k: len(v) for k, v in found.items()}
    out["indicators"] = {k: v[:25] for k, v in found.items()}
    # The lists above know only some kinds. Whatever else stands in the file has to be visible too, or it counts as not there.
    named = {s for v in found.values() for s in v}
    rest = [s for s in all_strs if s not in named]
    shown, room = [], 6000
    for s in rest if len(rest) <= LISTED else filter(_readable, rest):
        room -= len(s)
        if len(shown) == LISTED or room < 0:
            break
        shown.append(s)
    out["otherStrings"] = shown
    if len(rest) > len(shown):
        out["stringsNotShown"] = len(rest) - len(shown)
        out["stringsNote"] = f"{len(rest) - len(shown)} more strings are not shown here, so this list is no proof that something is missing. Look for a word with pattern."
    if len(raw) > 2 * part:
        out["note"] = f"Only the first and last {part >> 20} MB of this file were searched for addresses, keys and commands. The middle was not looked at, so an empty list is no proof."
    pattern = req.get("pattern")
    if pattern:
        try:
            rx = re.compile(str(pattern).encode("utf-8"), re.I)
            matches = [m.start() for m in rx.finditer(raw)]
            out["patternMatches"] = {"pattern": str(pattern), "count": len(matches), "offsets": matches[:20]}
            said = re.compile(str(pattern), re.I)
            out["patternMatches"]["strings"] = [s for s in all_strs if said.search(s)][:25]
        except Exception as e:
            out["patternError"] = str(e)
    return out


def _extract_tls_sni(payload: bytes) -> str:
    # Parse TLS ClientHello SNI extension (type 0x0000) without external deps.
    if len(payload) < 43 or payload[0] != 0x16 or payload[5] != 0x01:
        return ""
    try:
        pos = 43
        sid_len = payload[pos]
        pos += 1 + sid_len
        cs_len = struct.unpack("!H", payload[pos : pos + 2])[0]
        pos += 2 + cs_len
        cm_len = payload[pos]
        pos += 1 + cm_len
        if pos + 2 > len(payload):
            return ""
        ext_end = pos + 2 + struct.unpack("!H", payload[pos : pos + 2])[0]
        pos += 2
        while pos + 4 <= min(ext_end, len(payload)):
            etype, elen = struct.unpack("!HH", payload[pos : pos + 4])
            pos += 4
            if etype == 0 and elen >= 5 and pos + elen <= len(payload):
                nlen = struct.unpack("!H", payload[pos + 3 : pos + 5])[0]
                return payload[pos + 5 : pos + 5 + nlen].decode("ascii", "replace")
            pos += elen
    except Exception:
        pass
    return ""


class _Reads:
    """A file that knows whether it ended in the middle of something. dpkt gives a half packet without a word."""

    def __init__(self, f):
        self.f, self.short, self.cut = f, 0, False

    def read(self, n):
        got = self.f.read(n)
        if len(got) < n:
            self.short += 1
            # Only the very last read of a whole file comes back empty.
            self.cut = self.cut or bool(got) or self.short > 1
        return got


def _frames(link: int):
    """How the packets of this kind of capture are opened, or None."""
    import dpkt

    def raw(b):
        return dpkt.ip6.IP6(b) if b[0] >> 4 == 6 else dpkt.ip.IP(b)

    same = {1: dpkt.ethernet.Ethernet, 0: dpkt.loopback.Loopback, 108: dpkt.loopback.Loopback, 113: dpkt.sll.SLL, 276: dpkt.sll2.SLL2}
    if link in same:
        return lambda b: same[link](b).data
    return raw if link in (12, 14, 101, 228, 229) else None


def action_pcap_investigate(req: dict) -> dict:
    import dpkt
    fp = Path(str(req.get("file", "")))
    if not fp.is_file():
        return {"error": f"PCAP file not found: {fp}"}
    flt_ip = str(req.get("filter_ip") or req.get("ip") or "").strip()
    flt_port = int(req.get("filter_port") or req.get("port") or 0)
    flt_proto = str(req.get("protocol", "")).strip().upper()
    # A name also comes as a whole address, as *.name, as name[.]example or with umlauts.
    flt_name = re.sub(r"^\w+://", "", str(req.get("filter_name") or req.get("name") or req.get("domain") or "").strip().lower().replace("[.]", "."))
    flt_name = re.sub(r"^([^/:?]+\.[^/:?]+)[/:?].*$", r"\1", flt_name).strip("*. ")
    try:
        flt_name = flt_name.encode("idna").decode()
    except UnicodeError:
        pass

    total_pkts = matched_pkts = total_bytes = no_ip = 0
    protos = collections.Counter()
    talkers = collections.Counter()
    dst_ports = collections.Counter()
    dns_q = collections.Counter()
    uploads, others, http_count = [], [], 0
    tls_snis = collections.Counter()
    hellos: dict[tuple, dict[int, bytes]] = {}
    tls_unnamed = 0
    flows: dict[str, dict] = {}
    incomplete = ""

    end = _until(req)
    with fp.open("rb") as f:
        magic = f.read(4)
        f.seek(0)
        source = _Reads(f)
        try:
            reader = dpkt.pcapng.Reader(source) if magic == b"\x0a\x0d\x0d\x0a" else dpkt.pcap.Reader(source)
        except Exception:
            return {"error": f"{fp.name} is not a capture that can be read here (.pcap or .pcapng), or it breaks off before the first packet."}
        opened = _frames(reader.datalink())
        if not opened:
            return {"error": f"This capture is of link type {reader.datalink()}, which cannot be read here. Nothing was looked at. Ethernet, Linux 'any', VPN and loopback captures work."}
        packets = iter(reader)
        while True:
            try:
                ts, buf = next(packets)
            except StopIteration:
                break
            except Exception:
                source.cut = True
                break
            total_pkts += 1
            if not total_pkts % 1000 and time.monotonic() > end:
                incomplete = f"The time was over after {f.tell() * 100 // max(1, fp.stat().st_size)}% of the file ({total_pkts} packets). The rest was not looked at, so a name or address that is missing here may still be in it. Split the capture and check the parts."
                break
            try:
                ip = opened(buf)
                if not isinstance(ip, (dpkt.ip.IP, dpkt.ip6.IP6)):
                    no_ip += 1
                    continue
                src = socket.inet_ntop(socket.AF_INET if isinstance(ip, dpkt.ip.IP) else socket.AF_INET6, ip.src)
                dst = socket.inet_ntop(socket.AF_INET if isinstance(ip, dpkt.ip.IP) else socket.AF_INET6, ip.dst)
                l4 = ip.data
                sport = dport = 0
                proto = "OTHER"
                if isinstance(l4, dpkt.tcp.TCP):
                    proto, sport, dport = "TCP", l4.sport, l4.dport
                elif isinstance(l4, dpkt.udp.UDP):
                    proto, sport, dport = "UDP", l4.sport, l4.dport
                elif isinstance(l4, dpkt.icmp.ICMP):
                    proto = "ICMP"
            except Exception:
                no_ip += 1
                continue
            if flt_ip and flt_ip not in (src, dst):
                continue
            if flt_port and flt_port not in (sport, dport):
                continue
            if flt_proto and flt_proto != proto:
                continue
            matched_pkts += 1
            total_bytes += len(buf)
            protos[proto] += 1
            talkers[f"{src} -> {dst}"] += 1
            if dport:
                dst_ports[f"{proto}/{dport}"] += 1
                now = float(ts)
                flow = flows.setdefault(f"{src}->{dst}:{proto}/{dport}", {"packets": 0, "bytes": 0, "last": -math.inf, "ports": set(), "opened": [], "starts": []})
                flow["packets"] += 1
                flow["bytes"] += len(buf)
                # One contact is many packets. It begins with a new port or after a pause.
                if (sport not in flow["ports"] or now - flow["last"] > 1) and (not flow["starts"] or now - flow["starts"][-1] > 1):
                    flow["starts"].append(now)
                if sport not in flow["ports"] and (not flow["opened"] or now - flow["opened"][-1] > 1):
                    flow["opened"].append(now)
                flow["ports"].add(sport)
                flow["last"] = max(flow["last"], now)
            if proto == "UDP" and (dport == 53 or sport == 53) and l4.data:
                try:
                    for q in dpkt.dns.DNS(l4.data).qd:
                        if dport == 53:
                            dns_q[q.name.lower()] += 1
                        else:
                            dns_q.setdefault(q.name.lower(), 1)
                except Exception:
                    pass
            if proto == "TCP" and l4.data:
                data = bytes(l4.data)
                conn = (src, sport, dst, dport)
                # The first message of a TLS connection often needs two packets, and the name may stand in the second.
                if conn in hellos or (data[:2] == b"\x16\x03" and data[5:6] == b"\x01"):
                    said = hellos.setdefault(conn, {})
                    said[l4.seq] = data
                    joined = b"".join(said[k] for k in sorted(said))
                    sni = _extract_tls_sni(joined)
                    if sni:
                        tls_snis[sni.lower()] += 1
                        del hellos[conn]
                    elif len(joined) >= min(8192, 5 + int.from_bytes(joined[3:5], "big")):
                        tls_unnamed += 1
                        del hellos[conn]
                elif data.startswith((b"GET ", b"POST ", b"PUT ", b"DELETE ", b"HEAD ", b"PATCH ", b"CONNECT ")):
                    # Only the head is read. The body of an upload is nearly never complete in one packet.
                    lines = data.partition(b"\r\n\r\n")[0].decode("latin-1").split("\r\n")
                    method, _, uri = lines[0].partition(" ")
                    if len(lines) > 1 and " HTTP/" not in uri:
                        continue
                    heads = {k.strip().lower(): v.strip() for k, _, v in (x.partition(":") for x in lines[1:])}
                    row = {
                        "src": src, "dst": f"{dst}:{dport}", "method": method,
                        "host": heads.get("host", ""), "uri": uri.rsplit(" HTTP/", 1)[0][:140],
                        "ua": heads.get("user-agent", "")[:80],
                        **({"contentLength": heads["content-length"]} if "content-length" in heads else {}),
                    }
                    if flt_name and flt_name not in (row["host"] + uri).lower():
                        continue
                    http_count += 1
                    kept = uploads if method in ("POST", "PUT", "PATCH") else others
                    if len(kept) < 25:
                        kept.append(row)
    if source.cut and not incomplete:
        incomplete = f"The file breaks off in the middle of a packet, so the recording is not complete. {total_pkts} packets were read, and nothing after them is known."
    tls_unnamed += len(hellos)

    beacons = []
    for fkey, flow in flows.items():
        # New ports come first: the late goodbye of a connection looks like one more contact after a pause.
        for starts in (flow["opened"], flow["starts"]):
            deltas = [b - a for a, b in zip(starts, starts[1:])]
            if len(deltas) < 3:
                continue
            mean = sum(deltas) / len(deltas)
            cv = math.sqrt(sum((d - mean) ** 2 for d in deltas) / len(deltas)) / mean
            if mean >= 3 and cv <= 0.25:
                beacons.append({"flow": fkey, "contacts": len(starts), "packets": flow["packets"], "meanIntervalSec": round(mean, 3), "jitterCv": round(cv, 3)})
                break
    beacons.sort(key=lambda x: -x["contacts"])

    if flt_name:
        dns_q = collections.Counter({k: v for k, v in dns_q.items() if flt_name in k})
        tls_snis = collections.Counter({k: v for k, v in tls_snis.items() if flt_name in k})
    top_flows = sorted(({"flow": k, "packets": v["packets"], "bytes": v["bytes"]} for k, v in flows.items()), key=lambda x: -x["bytes"])[:15]
    http_reqs = uploads + others
    dns_top = dict(dns_q.most_common(20))
    dns_rare = {k: v for k, v in dns_q.most_common()[:-31:-1] if k not in dns_top}
    lists = [(len(dns_top), len(dns_q), "DNS names"), (min(20, len(tls_snis)), len(tls_snis), "TLS names"), (len(http_reqs), http_count, "web requests"),
             (min(10, len(talkers)), len(talkers), "talkers"), (min(10, len(dst_ports)), len(dst_ports), "ports"), (len(top_flows), len(flows), "flows"), (min(10, len(beacons)), len(beacons), "suspected beacons")]
    left_out = [f"{shown} of {n} {what}" for shown, n, what in lists if shown < n]
    return {
        "file": str(fp),
        **({"incomplete": incomplete} if incomplete else {}),
        **({"notAllShown": "Only " + ", ".join(left_out) + " are listed. To find out whether one name was contacted, ask again with filter_name."} if left_out else {}),
        **({"filterName": flt_name, "nameMatches": sum(dns_q.values()) + sum(tls_snis.values()) + http_count} if flt_name else {}),
        "totalPackets": total_pkts,
        "matchedPackets": matched_pkts,
        "matchedBytes": total_bytes,
        "packetsWithoutIp": no_ip,
        **({"note": "Most of these packets hold no IP traffic that can be read here (for example ARP or another kind of network), so the lists say little about them."} if no_ip * 2 > total_pkts else {}),
        "protocols": dict(protos.most_common(10)),
        "topTalkers": dict(talkers.most_common(10)),
        "topDstPorts": dict(dst_ports.most_common(10)),
        "dnsNameCount": len(dns_q),
        "dnsQueries": dns_top,
        **({"dnsRarest": dns_rare} if dns_rare else {}),
        "tlsSnis": dict(tls_snis.most_common(20)),
        "tlsWithoutName": tls_unnamed,
        "httpRequestCount": http_count,
        "httpRequests": http_reqs,
        "topFlows": top_flows,
        "suspectedBeacons": beacons[:10],
    }


def _said(raw: bytes) -> dict:
    """The text in decoded bytes. PowerShell writes its encoded commands as UTF-16, never as UTF-8."""
    if len(raw) >= 4 and not len(raw) % 2 and any(raw[:40:2]) and not any(raw[1:40:2]):
        return {"text": raw.decode("utf-16-le", "replace"), "encoding": "utf-16"}
    return {"text": raw.decode("utf-8", "replace")}


def action_crypto_codec(req: dict) -> dict:
    op = str(req.get("op", "")).strip().lower()
    data = str(req.get("data", ""))
    key = str(req.get("key", ""))
    if op == "jwt_decode":
        parts = data.strip().split(".")
        if len(parts) < 2:
            return {"error": "Invalid JWT (expected header.payload[.signature])."}
        def _b64j(s):
            s += "=" * ((4 - len(s) % 4) % 4)
            return json.loads(base64.urlsafe_b64decode(s).decode("utf-8", "replace"))
        hdr, pay = _b64j(parts[0]), _b64j(parts[1])
        notes = []
        if str(hdr.get("alg", "")).lower() == "none":
            notes.append("CRITICAL: alg=none unsigned JWT")
        if "exp" in pay and isinstance(pay["exp"], (int, float)):
            if pay["exp"] < time.time():
                notes.append("Token is expired")
        return {"header": hdr, "payload": pay, "hasSignature": len(parts) == 3 and bool(parts[2]), "notes": notes}
    if op == "hash_all":
        b = data.encode("utf-8")
        return {
            "md5": hashlib.md5(b).hexdigest(),
            "sha1": hashlib.sha1(b).hexdigest(),
            "sha256": hashlib.sha256(b).hexdigest(),
            "sha512": hashlib.sha512(b).hexdigest(),
            "blake2b": hashlib.blake2b(b).hexdigest(),
        }
    if op == "hash_id":
        s = data.strip()
        cands = []
        if re.match(r"^\$2[aby]\$\d{2}\$", s):
            cands.append("bcrypt")
        elif s.startswith("$argon2"):
            cands.append("Argon2")
        elif s.startswith("$6$"):
            cands.append("SHA-512 crypt (Linux shadow)")
        elif s.startswith("$krb5tgs$"):
            cands.append("Kerberos 5 TGS-REP (Kerberoast)")
        elif s.startswith("$krb5asrep$"):
            cands.append("Kerberos 5 AS-REP (ASREPRoast)")
        elif re.fullmatch(r"[0-9a-fA-F]+", s):
            by_len = {32: ["MD5", "NTLM"], 40: ["SHA-1", "RIPEMD-160"], 56: ["SHA-224"], 64: ["SHA-256", "SHA3-256", "BLAKE2s"], 96: ["SHA-384"], 128: ["SHA-512", "BLAKE2b"]}
            cands.extend(by_len.get(len(s), [f"Hex string ({len(s)*4} bits)"]))
        return {"inputLength": len(s), "candidates": cands or ["Unknown format"]}
    if op == "b64_encode":
        return {"result": base64.b64encode(data.encode("utf-8")).decode("ascii")}
    if op == "b64_decode":
        s = data.strip()
        s += "=" * ((4 - len(s) % 4) % 4)
        raw = base64.urlsafe_b64decode(s) if ("-" in s or "_" in s) else base64.b64decode(s)
        return {**_said(raw), "hex": raw.hex(), "bytes": len(raw)}
    if op == "hex_encode":
        return {"result": data.encode("utf-8").hex()}
    if op == "hex_decode":
        raw = bytes.fromhex(re.sub(r"\s+", "", data))
        return {**_said(raw), "bytes": len(raw)}
    if op == "url_encode":
        return {"result": urllib.parse.quote(data, safe="")}
    if op == "url_decode":
        return {"result": urllib.parse.unquote(data)}
    if op == "xor_hex":
        raw = bytes.fromhex(re.sub(r"\s+", "", data))
        k = bytes.fromhex(re.sub(r"\s+", "", key)) if re.fullmatch(r"[0-9a-fA-F\s]+", key) and len(key.strip()) % 2 == 0 and key.strip() else key.encode("utf-8")
        if not k:
            return {"error": "key is required for xor_hex"}
        out = bytes(b ^ k[i % len(k)] for i, b in enumerate(raw))
        return {"hex": out.hex(), **_said(out)}
    if op == "cidr_calc":
        net = ipaddress.ip_network(data.strip(), strict=False)
        hosts = list(net.hosts()) if net.num_addresses <= 65536 else []
        return {
            "cidr": str(net),
            "version": net.version,
            "network": str(net.network_address),
            "broadcast": str(net.broadcast_address) if net.version == 4 else "",
            "netmask": str(net.netmask),
            "prefixLen": net.prefixlen,
            "totalAddresses": net.num_addresses,
            "usableHosts": len(hosts) if hosts else max(0, net.num_addresses - (2 if net.version == 4 and net.prefixlen < 31 else 0)),
            "firstHost": str(hosts[0]) if hosts else str(net.network_address + 1),
            "lastHost": str(hosts[-1]) if hosts else str(net.broadcast_address - 1),
        }
    if op == "entropy":
        b = data.encode("utf-8")
        return {"bytes": len(b), "entropy": round(_shannon_entropy(b), 4)}
    return {"error": f"Unknown crypto_codec op '{op}'. Supported: jwt_decode, hash_all, hash_id, b64_encode, b64_decode, hex_encode, hex_decode, url_encode, url_decode, xor_hex, cidr_calc, entropy."}


SINK_RULES = [
    ("HIGH", "code-exec", re.compile(r"\b(?:eval|exec)\s*\(")),
    ("HIGH", "cmd-injection", re.compile(r"subprocess\.\w+\([^)]*shell\s*=\s*True|os\.system\s*\(|child_process\.exec\s*\(")),
    ("HIGH", "unsafe-deserialization", re.compile(r"\b(?:pickle\.loads?|marshal\.loads?|yaml\.load\s*\([^)]*(?!SafeLoader))")),
    ("HIGH", "sql-injection", re.compile(r"(?:execute|query)\s*\(\s*(?:f['\"]|['\"][^'\"]*(?:SELECT|INSERT|UPDATE|DELETE)[^'\"]*['\"]\s*[+%])", re.I)),
    ("MEDIUM", "tls-verify-disabled", re.compile(r"verify\s*=\s*False|CERT_NONE|rejectUnauthorized\s*:\s*false")),
    ("MEDIUM", "weak-crypto", re.compile(r"\b(?:hashlib\.(?:md5|sha1)|DES|ARC4|MODE_ECB)\b")),
    ("MEDIUM", "dom-xss", re.compile(r"\.innerHTML\s*=|dangerouslySetInnerHTML|document\.write\s*\(")),
    ("HIGH", "hardcoded-secret", re.compile(r"(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{24,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|secret|api_key)\s*=\s*['\"][^'\"]{6,}['\"])", re.I)),
]


def action_code_audit(req: dict) -> dict:
    target = Path(str(req.get("path", ".")))
    if not target.exists():
        return {"error": f"Path not found: {target}"}
    files = [target] if target.is_file() else [
        p for p in target.rglob("*")
        if p.is_file() and not any(part in {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"} for part in p.parts)
        and p.suffix.lower() in {".py", ".js", ".cjs", ".mjs", ".ts", ".tsx", ".jsx", ".php", ".go", ".rb", ".sh", ".ps1", ".sql", ".c", ".cpp", ".java", ".cs", ".yml", ".yaml", ".json"}
    ][:250]

    sink_findings = []
    for f in files:
        if f.stat().st_size > 512 * 1024:
            continue
        try:
            lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
        except Exception:
            continue
        for lineno, line in enumerate(lines, 1):
            for sev, rule, rx in SINK_RULES:
                if rx.search(line):
                    sink_findings.append({
                        "severity": sev, "rule": rule,
                        "file": str(f.relative_to(target)) if target.is_dir() else f.name,
                        "line": lineno, "snippet": line.strip()[:160],
                    })
                    if len(sink_findings) >= 120:
                        break

    ruff_out = ""
    py_files = [f for f in files if f.suffix.lower() in {".py", ".pyi"}]
    if py_files and RUFF_EXE.is_file():
        try:
            proc = subprocess.run(
                [str(RUFF_EXE), "check", "--no-cache", "--isolated", "--select", "S,E9,F82", "--output-format=concise", str(target)],
                capture_output=True, text=True, timeout=20,
            )
            ruff_out = (proc.stdout or "").strip()[:4000]
        except Exception:
            pass

    return {
        "path": str(target),
        "filesScanned": len(files),
        "sinkFindingsCount": len(sink_findings),
        "sinkFindings": sink_findings[:60],
        "ruffSecurityLint": ruff_out,
    }


def action_ip_intel(req: dict) -> dict:
    """Read-only IP classification, reverse DNS, and optional RDAP metadata. Never sends probe packets to the target host.
    sec-tools.cjs lets only addresses and allowed names through: the name server of a name's owner sees who asks."""
    target = str(req.get("target", "")).strip()
    if not target:
        return {"error": "target IP or hostname is required."}
    out: dict = {"target": target, "passiveOnly": True}
    ip_str = target
    try:
        ip_obj = ipaddress.ip_address(target)
    except ValueError:
        try:
            ip_str = socket.gethostbyname(target)
            ip_obj = ipaddress.ip_address(ip_str)
            out["resolvedIp"] = ip_str
        except Exception as e:
            return {"target": target, "error": f"Could not resolve target: {e}"}
    out["ip"] = str(ip_obj)
    out["version"] = ip_obj.version
    out["classification"] = (
        "loopback" if ip_obj.is_loopback else
        "private" if ip_obj.is_private else
        "link_local" if ip_obj.is_link_local else
        "multicast" if ip_obj.is_multicast else
        "reserved" if ip_obj.is_reserved else
        "public"
    )
    asked = [] if ip_obj.is_loopback else ["the name server of this PC, for the name of the address"]
    try:
        host, aliases, _ = socket.gethostbyaddr(str(ip_obj))
        out["reverseDns"] = [host, *aliases]
    except Exception:
        out["reverseDns"] = []
    if out["classification"] == "public" and req.get("rdap", True) is not False:
        asked.append("rdap.arin.net, for the owner of the address")
        try:
            r = urllib.request.Request(
                f"https://rdap.arin.net/registry/ip/{ip_obj}",
                headers={"User-Agent": "FinalCommand-SecAudit/1.0", "Accept": "application/rdap+json,application/json"},
            )
            with urllib.request.urlopen(r, timeout=5) as resp:
                data = json.loads(resp.read(131072).decode("utf-8", "replace"))
            out["rdap"] = {
                "name": data.get("name", ""),
                "handle": data.get("handle", ""),
                "country": data.get("country", ""),
                "startAddress": data.get("startAddress", ""),
                "endAddress": data.get("endAddress", ""),
                "type": data.get("type", ""),
            }
        except Exception as e:
            out["rdapError"] = str(e)[:160]
    if asked:
        out.update(passiveOnly=False, asked=asked)
    return out


def action_host_connections(req: dict) -> dict:
    """Cross-platform read-only inspection of active local TCP connections & listeners mapped to PID/process."""
    filter_ip = str(req.get("filter_ip", "")).strip()
    filter_port = req.get("filter_port")
    filter_state = str(req.get("state", "")).strip().upper()

    def _split_ep(ep: str) -> tuple[str, int]:
        if ep.startswith("["):
            m = re.match(r"^\[([^\]]+)\]:(\d+)$", ep)
            return (m.group(1), int(m.group(2))) if m else (ep, 0)
        if ":" in ep:
            h, p = ep.rsplit(":", 1)
            return h, int(p) if p.isdigit() else 0
        return ep, 0

    def _classify(ip: str) -> str:
        if ip in ("*", "0.0.0.0", "::", ""):
            return "any"
        try:
            obj = ipaddress.ip_address(ip)
            if obj.is_unspecified:
                return "any"
            if obj.is_loopback:
                return "loopback"
            if obj.is_private or obj.is_link_local:
                return "private"
            return "public"
        except ValueError:
            return "unknown"

    conns = []
    public_peers: dict[str, set[str]] = collections.defaultdict(set)

    if sys.platform != "win32":
        # macOS / Linux path via lsof -nP -iTCP
        try:
            proc = subprocess.run(["lsof", "-nP", "-iTCP"], capture_output=True, text=True, timeout=10)
            for line in proc.stdout.splitlines()[1:]:
                parts = line.split()
                if len(parts) < 9:
                    continue
                pname = parts[0]
                pid = int(parts[1]) if parts[1].isdigit() else 0
                tail = " ".join(parts[8:])
                st_m = re.search(r"\(([A-Z_]+)\)", tail)
                state = st_m.group(1).upper() if st_m else "UNKNOWN"
                if state == "LISTEN":
                    state = "LISTENING"
                ep_str = re.sub(r"\s*\([^)]+\)\s*$", "", tail).strip()
                if "->" in ep_str:
                    l_raw, r_raw = ep_str.split("->", 1)
                else:
                    l_raw, r_raw = ep_str, "0.0.0.0:0"
                l_ip, l_port = _split_ep(l_raw.strip())
                r_ip, r_port = _split_ep(r_raw.strip())
                if filter_state and state != filter_state:
                    continue
                if filter_ip and filter_ip not in (l_ip, r_ip):
                    continue
                if filter_port is not None and int(filter_port) not in (l_port, r_port):
                    continue
                r_class = _classify(r_ip)
                if r_class == "public" and state == "ESTABLISHED":
                    public_peers[r_ip].add(f"{pname}:{r_port}")
                conns.append({
                    "localIp": l_ip, "localPort": l_port,
                    "remoteIp": r_ip, "remotePort": r_port, "remoteScope": r_class,
                    "state": state, "pid": pid, "process": pname, "exe": "",
                })
        except Exception as e:
            return {"error": f"lsof failed: {e}"}
        return {
            "platform": sys.platform,
            "totalMatched": len(conns),
            "establishedCount": sum(1 for c in conns if c["state"] == "ESTABLISHED"),
            "listeningCount": sum(1 for c in conns if c["state"] == "LISTENING"),
            "activePublicPeers": [{"ip": ip, "processes": sorted(ps)} for ip, ps in sorted(public_peers.items())][:50],
            "connections": conns[:120],
        }

    try:
        net = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, timeout=10)
        lines = net.stdout.splitlines()
    except Exception as e:
        return {"error": f"netstat failed: {e}"}

    proc_map: dict[int, dict] = {}
    try:
        ps_cmd = (
            "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath,ParentProcessId "
            "| ConvertTo-Json -Compress"
        )
        ps = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps_cmd],
            capture_output=True, text=True, timeout=12,
        )
        if ps.stdout.strip():
            items = json.loads(ps.stdout)
            if isinstance(items, dict):
                items = [items]
            for it in items:
                pid = int(it.get("ProcessId") or 0)
                proc_map[pid] = {
                    "name": it.get("Name") or "",
                    "exe": it.get("ExecutablePath") or "",
                    "ppid": it.get("ParentProcessId"),
                }
    except Exception:
        pass

    for line in lines:
        parts = line.split()
        if len(parts) < 5 or parts[0].upper() != "TCP":
            continue
        l_ip, l_port = _split_ep(parts[1])
        r_ip, r_port = _split_ep(parts[2])
        state = parts[3].upper()
        pid = int(parts[4]) if parts[4].isdigit() else 0
        if filter_state and state != filter_state:
            continue
        if filter_ip and filter_ip not in (l_ip, r_ip):
            continue
        if filter_port is not None and int(filter_port) not in (l_port, r_port):
            continue
        r_class = _classify(r_ip)
        pinfo = proc_map.get(pid, {})
        pname = pinfo.get("name", "")
        if r_class == "public" and state == "ESTABLISHED":
            public_peers[r_ip].add(f"{pname or 'pid:' + str(pid)}:{r_port}")
        conns.append({
            "localIp": l_ip, "localPort": l_port,
            "remoteIp": r_ip, "remotePort": r_port, "remoteScope": r_class,
            "state": state, "pid": pid, "process": pname, "exe": pinfo.get("exe", ""),
        })

    return {
        "platform": sys.platform,
        "totalMatched": len(conns),
        "establishedCount": sum(1 for c in conns if c["state"] == "ESTABLISHED"),
        "listeningCount": sum(1 for c in conns if c["state"] == "LISTENING"),
        "activePublicPeers": [{"ip": ip, "processes": sorted(ps)} for ip, ps in sorted(public_peers.items())][:50],
        "connections": conns[:120],
    }


MALWARE_IOC_RULES = [
    ("HIGH", "shadow-copy-delete", re.compile(rb"vssadmin\s+delete\s+shadows|wmic\s+shadowcopy\s+delete|bcdedit[^\r\n]{0,200}recoveryenabled\s+no", re.I)),
    ("HIGH", "encoded-powershell", re.compile(rb"powershell(?:\.exe)?[^\r\n]{0,80}(?:-e(?:nc(?:odedcommand)?)?\s+[A-Za-z0-9+/=]{24,}|Invoke-Expression|IEX\s*\(|DownloadString)", re.I)),
    ("HIGH", "lolbin-download", re.compile(rb"certutil[^\r\n]{0,60}-urlcache|mshta(?:\.exe)?\s+https?://|bitsadmin[^\r\n]{0,60}/transfer|regsvr32[^\r\n]{0,60}/i:https?://", re.I)),
    ("MEDIUM", "run-key-persistence", re.compile(rb"CurrentVersion\\Run(?:Once)?", re.I)),
    ("MEDIUM", "defender-tamper", re.compile(rb"Set-MpPreference[^\r\n]{0,80}DisableRealtimeMonitoring|Add-MpPreference[^\r\n]{0,80}ExclusionPath", re.I)),
]


PART = 20 * 1024 * 1024
# Programs, scripts and documents are looked at first when there are too many files.
RISKY = re.compile(r"\.(?:exe|dll|sys|scr|com|pif|cpl|ocx|msi|msix|bat|cmd|ps1|psm1|vb[se]|jse?|ws[fh]|hta|lnk|url|reg|inf|jar|iso|img|vhdx?|zip|7z|rar|gz|cab|do[ct][mx]?|xl[sta][bmx]?|pp[ta][mx]?|rtf|pdf|one|html?|svg|eml|msg|py|sh)$", re.I)
PROGRAM = re.compile(r"\.(?:exe|dll|scr|com|pif|msi|bat|cmd|ps1|vb[se]|jse?|wsf|hta|lnk|jar|iso|img)$", re.I)
PACKED = {b"PK\x03\x04": "zip", b"7z\xbc\xaf": "7z", b"Rar!": "rar", b"MSCF": "cab", b"\xfd7zX": "xz", b"\x28\xb5\x2f\xfd": "zst"}


def _look_inside(source, raw: bytes, room: int = 2 * PART, deep: int = 0) -> tuple[bytes, list, str]:
    """What a packed file holds: its content for the rules, hits by its parts, and what could not be looked at. Nothing is written or run."""
    hits, out, left = [], [], ""
    kind = PACKED.get(raw[:4]) or ("gz" if raw[:3] == b"\x1f\x8b\x08" else "bz2" if raw[:3] == b"BZh" else "")
    if kind == "zip" and deep < 3:
        try:
            with zipfile.ZipFile(source) as z:
                names = z.namelist()
                if any(n.lower().endswith("vbaproject.bin") for n in names):
                    hits.append({"severity": "MEDIUM", "rule": "office-macro"})
                programs = [n for n in names if PROGRAM.search(n)]
                if programs:
                    hits.append({"severity": "MEDIUM", "rule": "program-inside", "count": len(programs), "names": programs[:10]})
                for i in z.infolist():
                    if i.flag_bits & 1:
                        left = "It is locked with a password, so what is inside was not checked."
                        break
                    with z.open(i) as part:
                        data = part.read(room)
                    room -= len(data)
                    if i.filename.lower().endswith(".rels"):
                        for tag in re.findall(rb"<Relationship\b[^>]+>", data):
                            to = re.search(rb"Target=\"((?:https?:|\\\\)[^\"]*)", tag, re.I)
                            if to and re.search(rb"/(?:attachedTemplate|oleObject|frame)\"", tag):
                                hits.append({"severity": "MEDIUM", "rule": "outside-template", "names": [to[1].decode("utf-8", "replace")[:300]]})
                    more, found, missed = _look_inside(io.BytesIO(data), data, room, deep + 1)
                    out += [data, more]
                    hits += found
                    room -= len(more)
                    left = left or (missed and f"{i.filename}: {missed}")
                    if room <= 0:
                        left = f"Only the first {2 * PART >> 20} MB of what is inside were checked."
                        break
        except Exception as e:
            left = f"What is inside could not be opened ({type(e).__name__}), so it was not checked."
    elif kind == "gz" and deep < 3:
        try:
            opened = zlib.decompressobj(31)
            data = opened.decompress(raw, max(1, room))
            more, hits, left = _look_inside(io.BytesIO(data), data, room - len(data), deep + 1)
            out += [data, more]
            if not opened.eof or opened.unused_data.strip(b"\0"):
                left = "Only the beginning of what is inside was checked."
        except zlib.error:
            left = "What is inside could not be opened, so it was not checked."
    elif kind:
        left = f"What is inside this {kind} archive was not checked."
    elif raw[257:262] == b"ustar" or raw[0x8001:0x8006] == b"CD001":
        left = "The files in this archive or disk image were only searched as one piece, not one by one."
    elif b"%PDF" in raw[:1024]:
        for m in re.finditer(rb"/ObjStm.{0,400}?stream\r?\n", raw, re.S):
            if room <= 0:
                left = "Only the first part of what is packed in this PDF was checked."
                break
            try:
                out.append(zlib.decompressobj().decompress(memoryview(raw)[m.end() : m.end() + PART], room))
                room -= len(out[-1])
            except zlib.error:
                left = "Part of this PDF is packed in a way that was not opened."
        if b"/Encrypt" in raw:
            left = "This PDF is locked, so its content was not checked."
        said = b"\n".join([raw, *out])
        for sev, rule, word in (("MEDIUM", "pdf-script", rb"/JavaScript\b"), ("MEDIUM", "pdf-starts-program", rb"/Launch\b"), ("INFO", "pdf-open-action", rb"/OpenAction\b"), ("INFO", "pdf-embedded-file", rb"/EmbeddedFile\b")):
            if re.search(word, said):
                hits.append({"severity": sev, "rule": rule})
    elif raw[:4] == b"\xd0\xcf\x11\xe0":
        if "_VBA_PROJECT".encode("utf-16-le") in raw:
            hits.append({"severity": "MEDIUM", "rule": "office-macro"})
        if "EncryptedPackage".encode("utf-16-le") in raw:
            left = "This Office file is locked with a password, so its content was not checked."
        elif b"MSCF" in raw:
            left = "The files packed in this installer were not checked."
    return b"\n".join(out), hits, left


def _utf16(raw: bytes) -> bytes:
    """The UTF-16 text in a file as plain bytes. Windows writes .reg exports and many scripts that way."""
    if raw[:2] == b"\xfe\xff":
        return raw.decode("utf-16", "replace").encode("utf-8", "replace")
    return b"\n".join(m[0][::2] for m in re.finditer(rb"(?:[\t\n\r -~]\x00){6,}", raw))


def _check_authenticode(fp: Path) -> str:
    if sys.platform == "darwin":
        try:
            r = subprocess.run(["codesign", "-dv", str(fp)], capture_output=True, text=True, timeout=6)
            return "Valid" if r.returncode == 0 else "Unsigned"
        except Exception:
            return "Unavailable"
    if sys.platform != "win32":
        return ""
    try:
        ps = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
             "(Get-AuthenticodeSignature -LiteralPath $env:FC_FILE).Status.ToString()"],
            # As data and never as part of the command: PowerShell also takes curly quotes in a name as quotes.
            capture_output=True, text=True, timeout=6, env={**os.environ, "FC_FILE": str(fp)},
        )
        return ps.stdout.strip() or "Unknown"
    except Exception:
        return "Unavailable"


def action_malware_triage(req: dict) -> dict:
    """Cross-platform defensive local malware triage: file/dir static IOC + entropy + signature scan, or host_quick sweep."""
    target_str = str(req.get("file") or req.get("path") or "").strip()
    mode = str(req.get("mode") or ("file" if target_str else "host_quick")).strip().lower()

    if mode == "host_quick" or not target_str:
        persistence = []
        startup_files = []
        suspicious_procs = []
        if sys.platform == "darwin":
            for d in [Path.home() / "Library/LaunchAgents", Path("/Library/LaunchAgents"), Path("/Library/LaunchDaemons")]:
                if d.is_dir():
                    for p in list(d.glob("*.plist"))[:40]:
                        txt = ""
                        try:
                            txt = p.read_text(encoding="utf-8", errors="ignore")[:1000]
                        except Exception:
                            pass
                        flagged = bool(re.search(r"/tmp/|/Users/Shared/|curl |bash -c|python.*-c", txt, re.I))
                        persistence.append({"location": str(d), "name": p.name, "value": str(p), "flagged": flagged})
            try:
                ps = subprocess.run(["ps", "-axo", "pid,comm,args"], capture_output=True, text=True, timeout=8)
                for line in ps.stdout.splitlines()[1:]:
                    if re.search(r"/tmp/|/private/tmp/|/Users/Shared/", line, re.I):
                        parts = line.strip().split(None, 2)
                        suspicious_procs.append({"pid": parts[0], "name": parts[1] if len(parts) > 1 else "", "exe": parts[2][:220] if len(parts) > 2 else ""})
            except Exception:
                pass
            return {
                "platform": "darwin",
                "mode": "host_quick",
                "persistenceEntries": persistence[:60],
                "flaggedPersistenceCount": sum(1 for x in persistence if x["flagged"]),
                "startupFolderFiles": startup_files,
                "tempOrDownloadRunningProcesses": suspicious_procs[:30],
            }
        if sys.platform != "win32":
            for d in [Path.home() / ".config/autostart", Path("/etc/cron.d")]:
                if d.is_dir():
                    for p in list(d.iterdir())[:30]:
                        if p.is_file():
                            persistence.append({"location": str(d), "name": p.name, "value": str(p), "flagged": False})
            return {
                "platform": sys.platform,
                "mode": "host_quick",
                "persistenceEntries": persistence[:60],
                "flaggedPersistenceCount": 0,
                "startupFolderFiles": [],
                "tempOrDownloadRunningProcesses": [],
            }
        try:
            import winreg
            reg_paths = [
                (winreg.HKEY_CURRENT_USER, "HKCU", r"Software\Microsoft\Windows\CurrentVersion\Run"),
                (winreg.HKEY_CURRENT_USER, "HKCU", r"Software\Microsoft\Windows\CurrentVersion\RunOnce"),
                (winreg.HKEY_LOCAL_MACHINE, "HKLM", r"Software\Microsoft\Windows\CurrentVersion\Run"),
            ]
            for hive, hname, sub in reg_paths:
                try:
                    with winreg.OpenKey(hive, sub) as k:
                        idx = 0
                        while True:
                            try:
                                name, val, _ = winreg.EnumValue(k, idx)
                                idx += 1
                                s_val = str(val)
                                flagged = bool(re.search(r"\\temp\\|\\appdata\\|\\downloads\\|powershell|wscript|mshta|cmd\.exe", s_val, re.I))
                                persistence.append({"location": f"{hname}\\{sub}", "name": name, "value": s_val[:260], "flagged": flagged})
                            except OSError:
                                break
                except OSError:
                    pass
        except Exception:
            pass

        startup_dir = Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs\Startup"
        startup_files = []
        if startup_dir.is_dir():
            for p in startup_dir.iterdir():
                if p.is_file() and p.name.lower() != "desktop.ini":
                    startup_files.append({"name": p.name, "path": str(p), "sizeBytes": p.stat().st_size})

        suspicious_procs = []
        try:
            ps_cmd = (
                "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | "
                "Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress"
            )
            ps = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps_cmd],
                capture_output=True, text=True, timeout=12,
            )
            if ps.stdout.strip():
                items = json.loads(ps.stdout)
                if isinstance(items, dict):
                    items = [items]
                for it in items:
                    exe = str(it.get("ExecutablePath") or "")
                    if re.search(r"\\temp\\|\\downloads\\|\\users\\public\\|\\appdata\\roaming\\[^\\]+\.exe$", exe, re.I):
                        suspicious_procs.append({"pid": it.get("ProcessId"), "name": it.get("Name"), "exe": exe})
        except Exception:
            pass

        return {
            "mode": "host_quick",
            "persistenceEntries": persistence[:60],
            "flaggedPersistenceCount": sum(1 for x in persistence if x["flagged"]),
            "startupFolderFiles": startup_files[:30],
            "tempOrDownloadRunningProcesses": suspicious_procs[:30],
        }

    target = Path(target_str)
    if not target.exists():
        return {"error": f"Path not found: {target}"}
    end, listed = _until(req), time.monotonic() + 8
    files, skipped, notes = [], [], []
    for p in [target] if target.is_file() else target.rglob("*"):
        if any(part in {".git", "node_modules", "__pycache__"} for part in p.relative_to(target).parts):
            notes = ["The folders .git, node_modules and __pycache__ were left out."]
        elif p.is_file():
            files.append(p)
        if time.monotonic() > listed:
            notes.append("The folder is so large that not even all its files were counted.")
            break
    files.sort(key=lambda p: not RISKY.search(p.name))

    results = []
    for n, f in enumerate(files):
        if n >= 80 or time.monotonic() > end:
            why = "more than 80 files" if n >= 80 else "the time was over"
            skipped += [{"file": str(x), "reason": why} for x in files[n:]]
            break
        try:
            st = f.stat()
            digest = hashlib.sha256()
            with f.open("rb") as h:
                raw = h.read(2 * PART)
                digest.update(raw)
                # Reading a disk image of many GB would use up the time for everything else.
                stop = min(end, time.monotonic() + 10)
                while digest and (chunk := h.read(8 << 20)):
                    digest.update(chunk)
                    digest = digest if time.monotonic() < stop else None
                if st.st_size > 2 * PART:
                    h.seek(-PART, 2)
                    raw = raw[:PART] + b"\n" + h.read()
        except Exception as e:
            skipped.append({"file": str(f), "reason": f"cannot be read: {getattr(e, 'strerror', '') or type(e).__name__}"})
            continue
        ent = round(_shannon_entropy(raw), 3)
        inside, hits, left = _look_inside(f, raw)
        if st.st_size > 2 * PART:
            left = f"Only the first and last {PART >> 20} MB of {st.st_size >> 20} MB were checked. {'' if digest else 'It is too large to calculate its hash in time. '}{left}".strip()
        said = [raw, inside, _utf16(raw), _utf16(inside)]
        for sev, rule, rx in MALWARE_IOC_RULES:
            if any(rx.search(x) for x in said):
                hits.append({"severity": sev, "rule": rule})
        sig = _check_authenticode(f) if f.suffix.lower() in {".exe", ".dll", ".ps1", ".sys"} else ""
        is_pe = raw[:2] == b"MZ"
        suspicious_apis = []
        if is_pe:
            try:
                import pefile
                pe = pefile.PE(data=raw, fast_load=True)
                pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"]])
                if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
                    for entry in pe.DIRECTORY_ENTRY_IMPORT:
                        for imp in entry.imports:
                            if imp.name:
                                n = imp.name.decode("utf-8", "replace")
                                if n in SUSPICIOUS_APIS:
                                    suspicious_apis.append(n)
            except Exception:
                pass
        risk = "HIGH" if any(h["severity"] == "HIGH" for h in hits) or (is_pe and ent >= 7.2 and len(suspicious_apis) >= 3) else (
            "MEDIUM" if any(h["severity"] == "MEDIUM" for h in hits) or (is_pe and ent >= 7.2) or (sig and sig not in ("Valid", "Unavailable")) else "NOT CHECKED" if left else "LOW"
        )
        results.append({
            "file": str(f),
            "sizeBytes": st.st_size,
            "sha256": digest and digest.hexdigest(),
            "entropy": ent,
            "isPE": is_pe,
            **({"signatureStatus": sig} if sig else {}),
            "risk": risk,
            **({"notLookedAt": left} if left else {}),
            "iocHits": hits,
            "suspiciousApis": sorted(set(suspicious_apis))[:20],
        })

    results.sort(key=lambda r: {"HIGH": 0, "MEDIUM": 1, "NOT CHECKED": 2, "LOW": 3}[r["risk"]])
    if skipped:
        notes.insert(0, f"Only {len(results)} of {len(files)} files were checked. The others are not known to be clean. Check a smaller folder or single files for the rest.")
    return {
        "mode": "file_triage",
        "path": str(target),
        **({"note": " ".join(notes)} if notes else {}),
        "filesFound": len(files),
        "filesScanned": len(results),
        "filesSkippedCount": len(skipped),
        "highRiskCount": sum(1 for r in results if r["risk"] == "HIGH"),
        "mediumRiskCount": sum(1 for r in results if r["risk"] == "MEDIUM"),
        "notCheckedCount": sum(1 for r in results if r["risk"] == "NOT CHECKED"),
        "findings": results[:40],
        "findingsNotListed": max(0, len(results) - 40),
        **({"filesSkipped": skipped[:20]} if skipped else {}),
    }


def _detect_local_ipv4_subnets() -> list[dict]:
    """Detect the real active local IPv4 address(es) and /24 LAN subnet(s) on this machine."""
    nets = []
    seen = set()
    # Fast cross-platform primary route IP detection (no packet sent over wire)
    primary_ip = ""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("1.1.1.1", 80))
        primary_ip = s.getsockname()[0]
        s.close()
    except Exception:
        pass
    if primary_ip and not primary_ip.startswith("127."):
        net24 = str(ipaddress.ip_network(f"{primary_ip}/24", strict=False))
        seen.add(net24)
        nets.append({"ip": primary_ip, "subnet": net24, "primary": True})
    if sys.platform == "win32":
        try:
            out = subprocess.run(["ipconfig"], capture_output=True, text=True, timeout=6).stdout
            for m in re.finditer(r"IPv4 Address[^:\r\n]*:\s*(\d+\.\d+\.\d+\.\d+)", out):
                ip = m.group(1)
                if ip.startswith(("127.", "169.254.")):
                    continue
                net24 = str(ipaddress.ip_network(f"{ip}/24", strict=False))
                if net24 not in seen:
                    seen.add(net24)
                    nets.append({"ip": ip, "subnet": net24, "primary": False})
        except Exception:
            pass
    return nets


def action_local_network(req: dict) -> dict:
    """Auto-detect this computer's real active LAN subnet, scan localhost + active LAN hosts & open ports (TCP connect)."""
    detected = _detect_local_ipv4_subnets()
    ports = _parse_ports(req.get("ports") or "quick")
    timeout = max(0.15, min(2.0, float(req.get("timeout", 0.35))))
    concurrency = max(50, min(300, int(req.get("concurrency", 200))))
    local_listeners = action_host_connections({"state": "LISTENING"})
    if not detected:
        # Fallback to loopback scan if offline/no LAN adapter
        loop = action_port_scan({"target": "127.0.0.1", "ports": ports, "timeout": 0.4})
        return {
            "scanType": "TCP connect (auto-detected loopback; no active LAN interface)",
            "detectedInterfaces": [],
            "localListeningSockets": local_listeners.get("connections", [])[:40],
            "openPorts": loop.get("openPorts", []),
        }
    primary = detected[0]
    hosts = _expand_targets(primary["subnet"])
    # For fast whole-LAN sweep, probe key discovery/service ports unless user gave explicit port list
    scan_ports = _parse_ports(req.get("ports")) if req.get("ports") else [22, 53, 80, 135, 139, 443, 445, 3389, 5000, 5432, 5900, 8000, 8080, 8443]

    async def runner():
        sem = asyncio.Semaphore(concurrency)
        tasks = [_probe_port(h, p, timeout, True, sem) for h in hosts for p in scan_ports]
        found = await asyncio.gather(*tasks)
        return [r for r in found if r is not None]

    t0 = time.perf_counter()
    open_ports = asyncio.run(runner())
    open_ports.sort(key=lambda r: (tuple(int(x) for x in r["host"].split(".")) if r["host"].count(".") == 3 else (0,), r["port"]))
    live_hosts = sorted({r["host"] for r in open_ports})
    return {
        "scanType": "TCP connect (non-privileged; not raw SYN)",
        "localIp": primary["ip"],
        "detectedSubnet": primary["subnet"],
        "detectedInterfaces": detected,
        "hostsScanned": len(hosts),
        "portsPerHost": len(scan_ports),
        "liveHostsFound": len(live_hosts),
        "liveHosts": live_hosts,
        "openCount": len(open_ports),
        "durationMs": round((time.perf_counter() - t0) * 1000, 1),
        "openPorts": open_ports[:120],
        "localListeningPortsCount": local_listeners.get("listeningCount", 0),
    }


DISPATCH = {
    "port_scan": action_port_scan,
    "local_network": action_local_network,
    "dns_lookup": action_dns_lookup,
    "tls_inspect": action_tls_inspect,
    "http_audit": action_http_audit,
    "ip_intel": action_ip_intel,
    "binary_triage": action_binary_triage,
    "pcap_investigate": action_pcap_investigate,
    "crypto_codec": action_crypto_codec,
    "code_audit": action_code_audit,
    "host_connections": action_host_connections,
    "malware_triage": action_malware_triage,
}


def main():
    raw = sys.stdin.read()
    req = json.loads(raw) if raw.strip() else {}
    action = str(req.get("action", "")).strip().lower()
    fn = DISPATCH.get(action)
    if not fn:
        print(json.dumps({"error": f"Unknown action '{action}'. Available: {', '.join(DISPATCH)}"}))
        return
    try:
        res = fn(req)
    except Exception as e:
        res = {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
