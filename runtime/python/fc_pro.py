"""Universal cross-domain research, document, spreadsheet, slides, and SQL analytics helper.
Uses bundled Python 3.13 + duckdb, openpyxl, python-docx, python-pptx, pdfplumber, pypdf, fpdf2,
trafilatura, beautifulsoup4, and portable pandoc.exe. Invoked via JSON on stdin.
"""
from __future__ import annotations

import base64
import codecs
import functools
import html
import ipaddress
import json
import math
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PANDOC_EXE = ROOT / "runtime" / "tools" / ("pandoc.exe" if sys.platform == "win32" else "pandoc")
UA = "FinalCommand-Research/1.0 (+https://localhost)"
# The public web in IPv6, the place where an IPv4 address stands inside an IPv6 one, and the addresses that a tunnel for all traffic
# of the PC answers every public name with. These last ones stay open: with such a tunnel no page could be read otherwise, and no home network uses them.
_WEB6, _NAT64, _TUNNEL = (ipaddress.ip_network(n) for n in ("2000::/3", "64:ff9b::/96", "198.18.0.0/15"))
# The name of a site in plain letters. Its last part begins with no digit, so nobody reads a number address out of it.
_SITE = re.compile(r"([a-z0-9_-]+\.)*[a-z_][a-z0-9_-]*\.?")


class NotPublic(Exception):
    """An address that research_web does not open. What it says is the whole answer for the model."""


def _plain(url: str) -> str:
    """The address written again from what is judged in it: the site as a plain name or as a number address in its one usual spelling, and the port.
    Everybody after this, http.client and a proxy too, finds the site in this text and not in the one that came, so nobody finds another site than the check."""
    try:
        at = urllib.parse.urlsplit(url)
        host, port = urllib.parse.unquote(at.hostname or ""), at.port
        if "@" in at.netloc or "%" in host:
            raise ValueError
        try:
            host = ipaddress.ip_address(host).compressed
            host = f"[{host}]" if ":" in host else host
        except ValueError:
            host = host.encode("idna").decode()
            if not _SITE.fullmatch(host):
                raise
    except ValueError:  # also a port that is no number, and a name that cannot be written in plain letters
        raise NotPublic("This address is not opened: the site in it has to be a plain name or a number address in its usual spelling, with at most a port in digits behind it and no name and password in front.") from None
    return urllib.parse.urlunsplit((at.scheme, host if port is None else f"{host}:{port}", at.path or "/", at.query, ""))


@functools.cache
@functools.cache
def _mine() -> frozenset:
    """The addresses that this PC has, read from the list that Windows keeps. No port is taken for it: a program that does that makes the Windows Firewall ask the person."""
    found = set()
    try:
        import ctypes
        call, size = ctypes.WinDLL("iphlpapi").GetAdaptersAddresses, ctypes.c_ulong(0)
        # All families, without the lists of multicast, anycast and name servers. The first call only says how much room the list needs.
        for _ in range(4):
            room = ctypes.create_string_buffer(size.value or 1)
            code = call(0, 0x0E, None, room, ctypes.byref(size))
            if code != 111:
                break
        word, step = ctypes.c_void_p, ctypes.sizeof(ctypes.c_void_p)
        at = ctypes.addressof(room) if code == 0 and size.value else None
        while at:  # each network card: its size and number, the next card, its name, its first address
            one = word.from_address(at + 8 + 2 * step).value
            while one:  # each address: its size and flags, the next address, where it stands
                where = word.from_address(one + 8 + step).value
                kind = ctypes.c_ushort.from_address(where).value
                if kind in (2, 23):
                    found.add(ipaddress.ip_address(ctypes.string_at(where + (4 if kind == 2 else 8), 4 if kind == 2 else 16)))
                one = word.from_address(one + 8).value
            at = word.from_address(at + 8).value
    except (AttributeError, OSError, ValueError):  # not Windows
        pass
    try:
        found.update(ipaddress.ip_address(f[4][0].partition("%")[0]) for f in socket.getaddrinfo(socket.gethostname(), None))
    except (OSError, UnicodeError, ValueError):  # a name of this PC that cannot be looked up
        pass
    return frozenset(found)


def _near() -> list:
    """The IPv6 networks that this PC has an address in. With IPv6 the devices of a home have public addresses, and the printer or the router beside this PC is the home network all the same."""
    # shortcut: the network is the first 64 bits of an address of this PC, so a neighbour under a public IPv4 address or in another part of the same site
    # counts as the public web, upgrade by asking Windows for the routes of its network cards when such a network is met.
    return [ipaddress.ip_network(f"{a}/64", strict=False) for a in _mine() if a.version == 6]


def _own(ip: str) -> bool:
    """A number address on this PC or in a private network: loopback, home and company ranges, link-local, shared, multicast, unspecified, reserved, a public address that this PC itself has, and in IPv6 one of a device beside it."""
    a = ipaddress.ip_address(ip)
    if a.version == 6:  # an IPv4 address written inside an IPv6 one is judged as that IPv4 address
        a = a.ipv4_mapped or (ipaddress.ip_address(int(a) & 0xFFFFFFFF) if a in _NAT64 else a)
    if a not in _TUNNEL and (not a.is_global or a.is_multicast or (a.version == 6 and (a not in _WEB6 or any(a in n for n in _near())))):
        return True
    return a in _mine()  # IPv6 gives a PC public addresses of its own


def _addresses(host: str, port: int) -> list:
    """The number addresses that a name stands for. They decide, not the way the name is written: one that is not on the public web refuses the name."""
    found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if any(_own(f[4][0]) for f in found):
        raise NotPublic(f"research_web reads the public web only and {host} leads to this PC or into a private network, so use web_browser to look at a page or app that runs here (run_app starts one of this project).")
    return found


def _connect(address, *how):
    """In the place of socket.create_connection: dials one of the addresses that were just checked, so a name cannot lead elsewhere between the check and the connection."""
    last = OSError(f"{address[0]} has no address")
    for found in _addresses(*address):
        try:
            return socket.create_connection(found[4][:2], *how)
        except OSError as e:
            last = e
    raise last


class _Web(urllib.request.HTTPHandler, urllib.request.HTTPSHandler):
    """Opens http and https for _http_get. Every address passes here, the first one and each redirect, and none is dialled unchecked."""

    def http_request(self, req):
        if not req.has_proxy():  # one that comes round again with its proxy set was written again the first time
            req.full_url = _plain(req.full_url)
        return self.do_request_(req)

    https_request = http_request

    def do_open(self, kind, req, **more):
        if req.has_proxy() or req._tunnel_host:
            # shortcut: a proxy dials for us and looks the name up itself, so only what this PC knows about a name is checked and the name could lead
            # elsewhere at the proxy, upgrade by handing the proxy the checked number address when a proxy is seen to answer for addresses of its own network.
            try:
                _addresses(urllib.parse.urlsplit(req.full_url).hostname, 0)
            except socket.gaierror:
                pass  # a name that only the proxy knows is left to it
            return super().do_open(kind, req, **more)

        def straight(*a, **k):
            conn = kind(*a, **k)
            conn._create_connection = _connect  # http.client dials through this, for https as well
            return conn
        return super().do_open(straight, req, **more)


@functools.cache
def _web() -> urllib.request.OpenerDirector:
    """What _http_get opens with, made with the first request so that work on documents does not wait for it. Nothing but http and https, with a proxy as well: a redirect to ftp:// or to a file finds nobody who follows it.
    As many redirects are followed as before (ten): each one is checked like a first address, so a smaller number would protect nothing."""
    made = urllib.request.OpenerDirector()
    proxy = urllib.request.ProxyHandler({kind: at for kind, at in urllib.request.getproxies().items() if kind in ("http", "https")})
    for part in (proxy, urllib.request.UnknownHandler(), _Web(), urllib.request.HTTPDefaultErrorHandler(), urllib.request.HTTPRedirectHandler(), urllib.request.HTTPErrorProcessor()):
        made.add_handler(part)
    return made


def _http_get(url: str, headers: dict | None = None, timeout: float = 12.0, max_bytes: int = 512 * 1024) -> tuple[int, dict, bytes]:
    hdrs = {"User-Agent": UA, **(headers or {})}
    req = urllib.request.Request(url, headers=hdrs)
    try:
        with _web().open(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers.items()), resp.read(max_bytes)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers.items()), (e.read(65536) if e.fp else b"")


BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def action_web_search(req: dict) -> dict:
    query = str(req.get("query", "")).strip()
    limit = max(1, min(12, int(req.get("limit", 8) or 8)))
    if not query:
        return {"error": "query is required."}
    # Asked for by the app itself, where a wrong step can hurt somebody.
    if req.get("careful"):
        import fc_steps
        return fc_steps.look(query, str(req.get("country") or ""), _found, action_fetch_url, req["careful"] == "alarm")
    return _found(query, limit)


def _found(query: str, limit: int, second: bool = False) -> dict:
    """What the web finds. "second": the next page of results."""
    from bs4 import BeautifulSoup
    results = []
    provider = ""

    # Provider 1: Startpage (fast, Google-indexed results + snippets, zero API key)
    try:
        sp_url = "https://www.startpage.com/do/dsearch?" + urllib.parse.urlencode({"query": query, **({"page": "2"} if second else {})})
        st, _, raw = _http_get(sp_url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}, timeout=7.0)
        if st == 200 and raw:
            soup = BeautifulSoup(raw.decode("utf-8", "replace"), "html.parser")
            seen_urls = set()
            for card in soup.select(".result, .w-gl__result"):
                a = card.select_one("a.result-title, a.w-gl__result-title, a.result-link")
                if not a:
                    for cand in card.select("a[href]"):
                        h = cand.get("href", "")
                        if h.startswith("http") and "startpage.com" not in h:
                            a = cand
                            break
                if not a:
                    continue
                href = a.get("href", "").strip()
                if not href.startswith("http") or "startpage.com" in href or href in seen_urls:
                    continue
                title = a.get_text(" ", strip=True)
                if not title or title.startswith("http"):
                    h3 = card.select_one("h2, h3")
                    if h3:
                        title = h3.get_text(" ", strip=True)
                p = card.select_one("p.description, p.w-gl__description, p")
                snippet = p.get_text(" ", strip=True) if p else ""
                if title:
                    seen_urls.add(href)
                    results.append({"title": title[:180], "url": href, "snippet": snippet[:320]})
                    if len(results) >= limit:
                        break
            if results:
                provider = "startpage"
    except Exception:
        pass

    # Provider 2: DuckDuckGo HTML fallback (short 5s timeout)
    if not results:
        try:
            url = "https://html.duckduckgo.com/html/?" + urllib.parse.urlencode({"q": query})
            status, _, raw = _http_get(url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}, timeout=5.0)
            if status == 200:
                soup = BeautifulSoup(raw.decode("utf-8", "replace"), "html.parser")
                for res in soup.select(".result")[:limit]:
                    a = res.select_one("a.result__a")
                    snip = res.select_one(".result__snippet")
                    if not a:
                        continue
                    href = a.get("href", "")
                    m = re.search(r"uddg=([^&]+)", href)
                    clean_url = urllib.parse.unquote(m.group(1)) if m else href
                    results.append({
                        "title": a.get_text(" ", strip=True)[:180],
                        "url": clean_url,
                        "snippet": snip.get_text(" ", strip=True)[:320] if snip else "",
                    })
                if results:
                    provider = "duckduckgo_html"
        except Exception:
            pass

    # Provider 3: DuckDuckGo Lite fallback (short 5s timeout)
    if not results:
        try:
            lite_url = "https://lite.duckduckgo.com/lite/?" + urllib.parse.urlencode({"q": query})
            st2, _, raw2 = _http_get(lite_url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}, timeout=5.0)
            if st2 == 200:
                soup2 = BeautifulSoup(raw2.decode("utf-8", "replace"), "html.parser")
                anchors = soup2.select("a.result-link")
                snips = soup2.select("td.result-snippet")
                for idx, a in enumerate(anchors[:limit]):
                    href = a.get("href", "")
                    m = re.search(r"uddg=([^&]+)", href)
                    clean_url = urllib.parse.unquote(m.group(1)) if m else href
                    results.append({
                        "title": a.get_text(" ", strip=True)[:180],
                        "url": clean_url,
                        "snippet": snips[idx].get_text(" ", strip=True)[:320] if idx < len(snips) else "",
                    })
                if results:
                    provider = "duckduckgo_lite"
        except Exception:
            pass

    if not results:
        return {
            "query": query,
            "count": 0,
            "results": [],
            "error": "Live web search returned no results or timed out across all providers. Do NOT repeat web_search with similar queries; inform the user clearly or try wiki_summary / arxiv_search.",
        }
    return {"query": query, "provider": provider, "count": len(results), "results": results}


_ARXIV_ID = re.compile(r"(?<![\w.])(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?(?![\w.])")


def _openalex(query: str, limit: int, arxiv: bool = False) -> list[dict]:
    # Papers of every field: medicine, law, economics, engineering and more. With arxiv only those that are on arXiv too, which is there when arXiv itself is busy.
    _, title, newest = _terms(query)
    ids, only = _ARXIV_ID.findall(query), []
    if ids:
        only.append("doi:" + "|".join("https://doi.org/10.48550/arxiv." + re.sub(r"v\d+$", "", i) for i in ids[:limit]))
    elif arxiv:
        only.append("locations.source.id:S4306400194")
    if newest:
        only.append(f"from_publication_date:{time.strftime('%Y-%m-%d', time.gmtime(time.time() - 540 * 86400))}")
    status, _, raw = _http_get("https://api.openalex.org/works?" + urllib.parse.urlencode({
        **({} if ids else {"search": title}), **({"filter": ",".join(only)} if only else {}), "per-page": limit,
        "select": "id,display_name,publication_date,doi,authorships,abstract_inverted_index,cited_by_count,primary_location,open_access,locations",
    }), timeout=10.0, max_bytes=4 * 1024 * 1024)
    if status != 200:
        raise RuntimeError(f"OpenAlex HTTP {status}")
    papers = []
    for w in json.loads(raw.decode("utf-8", "replace")).get("results", []):
        words = {i: t for t, places in (w.get("abstract_inverted_index") or {}).items() for i in places}
        source = ((w.get("primary_location") or {}).get("source") or {}).get("display_name") or ""
        on = next((m for m in (re.search(r"arxiv(?:\.org/abs/|\.)([a-z.-]*/?\d[\w./]*)", str(u), re.I) for u in [w.get("doi"), *((p or {}).get("landing_page_url") for p in w.get("locations") or [])]) if m), None)
        papers.append({
            "id": on.group(1) if on else w.get("doi") or w.get("id"),
            "title": re.sub(r"<[^>]+>|\s+", " ", w.get("display_name") or "").strip(),
            "authors": [(a.get("author") or {}).get("display_name") for a in (w.get("authorships") or [])[:6]],
            "published": w.get("publication_date") or "",
            "journal": source,
            "citedBy": w.get("cited_by_count"),
            "url": f"https://arxiv.org/abs/{on.group(1)}" if on else w.get("doi") or w.get("id"),
            "pdfUrl": f"https://arxiv.org/pdf/{on.group(1)}" if on else (w.get("open_access") or {}).get("oa_url") or "",
            "summary": " ".join(words[i] for i in sorted(words))[:500],
        })
    return papers


def action_arxiv_search(req: dict) -> dict:
    query = str(req.get("query", "")).strip()
    limit = max(1, min(12, int(req.get("limit", 6) or 6)))
    if not query:
        return {"error": "query is required."}
    # All sources at once. One that is down or slow must not cost the answer.
    from concurrent.futures import ThreadPoolExecutor, wait
    pool = ThreadPoolExecutor(3)
    jobs = {"arXiv": pool.submit(_arxiv, query, limit), "OpenAlex": pool.submit(_openalex, query, limit), "OpenAlex on arXiv": pool.submit(_openalex, query, limit, True)}
    index = [jobs["OpenAlex"], jobs["OpenAlex on arXiv"]]
    wait(index, timeout=11)
    good = all(j.done() and not j.exception() for j in index) and jobs["OpenAlex on arXiv"].result()
    # arXiv itself is often busy. It gets a few seconds more, and longer when nobody else has its papers.
    wait([jobs["arXiv"]], timeout=3 if good else 11)
    papers, seen, failed = [], {}, []
    for name, job in jobs.items():
        if not job.done() or job.exception():
            failed.append(name)
            continue
        for p in job.result():
            key = re.sub(r"\W+", "", p["title"].lower())
            if key and key not in seen:
                seen[key] = {**p, "source": "arXiv" if "arxiv.org/" in p["url"] else "journal, not on arXiv"}
                papers.append(seen[key])
            elif key:  # the same paper with more known about it
                seen[key].update({k: v for k, v in p.items() if v and not seen[key].get(k)})
    pool.shutdown(wait=False, cancel_futures=True)
    if len(failed) == 3:
        return {"query": query, "error": "The paper databases OpenAlex and arXiv could not be reached. Try web_search, or say that this could not be checked."}
    asked = [_stem(w) for w in _terms(query)[0]]

    def held(text: str) -> float:
        words = {_stem(w) for w in re.findall(r"\w+", text.lower())}
        return sum(w in words for w in asked) / max(1, len(asked))

    # A title that was typed in full comes first, wherever the paper stands. After it what is on arXiv and holds all the words, then the other titles that hold most of them.
    papers.sort(key=lambda p: (-(re.sub(r"\W+", "", p["title"].lower()) == re.sub(r"\W+", "", query.lower())), -(len(asked) > 3 and held(p["title"]) > 0.9), -(p["source"] == "arXiv" and held(p["title"] + " " + p["summary"]) > 0.9), -held(p["title"])))
    papers = papers[:limit + 2]
    out = {"query": query, "count": len(papers), "papers": papers}
    on = sum(p["source"] == "arXiv" for p in papers)
    out["note"] = "Search results can be about something else. Only a paper whose title really matches is the one that was asked for." + (
        "" if on == len(papers) else f" {on} of these {len(papers)} are on arXiv, as source says. Do not call one of the others an arXiv paper.")
    return out


def _stem(word: str) -> str:
    """"Networks" and "network", "editing" and "edit" are one word for a search."""
    word = word.lower()
    for end in ("ings", "ing", "ies", "es", "s", "ed"):
        if word.endswith(end) and len(word) - len(end) > 3:
            return word[:-len(end)]
    return word


def _terms(query: str) -> tuple[list[str], str, bool]:
    """The words of a query that say what the paper is about, the same with the little words between them, as in a title, and whether the newest ones are wanted."""
    title = re.sub(r"^\W*(?:(?:please|find|search|get|show|me|some|two|three|the|a|real|good|arxiv|latest|newest|recent|new|scientific)\s+)*(?:papers?|preprints?|articles?|studies)\s+(?:on|about|of|for)\s+|\b(?:on|from|in)?\s*arxiv\b|^\W*(?:latest|newest|recent)\b", " ", query, flags=re.I).strip() or query
    words = re.findall(r"[^\W_]+(?:[-'][^\W_]+)*", title)
    small = set("a an the of in on at to for with from by and or as is are was be its their this that about into how what which do does".split())
    return ([w for w in words if w.lower() not in small] or words)[:10], " ".join(words), bool(re.search(r"\b(?:latest|newest|recent)\b", query, re.I))


def _arxiv(query: str, limit: int) -> list[dict]:
    words, title, newest = _terms(query)
    ids = _ARXIV_ID.findall(query)
    # With plain spaces between the words arXiv looks for any of them, so "CRISPR gene editing" found papers on the names of genes. Every word has to be there.
    # Somebody who writes ti: or au: knows how arXiv searches.
    said = query if re.search(r"\b(?:ti|au|abs|cat|all|id):\S", query) else " AND ".join(f'all:"{w}"' if "-" in w else f"all:{w}" for w in words) + (f' OR ti:"{title}"' if len(words) > 2 else "")
    ask = {"id_list": ",".join(ids[:limit])} if ids else {"search_query": said, "sortBy": "submittedDate" if newest else "relevance"}
    status, _, raw = _http_get("https://export.arxiv.org/api/query?" + urllib.parse.urlencode({**ask, "start": 0, "max_results": limit}), timeout=10.0)
    if status != 200:
        raise RuntimeError(f"arXiv HTTP {status}")
    root = ET.fromstring(raw.decode("utf-8", "replace"))
    ns = {"a": "http://www.w3.org/2005/Atom"}
    papers = []
    for entry in root.findall("a:entry", ns):
        pid = (entry.findtext("a:id", "", ns) or "").strip()
        title = re.sub(r"\s+", " ", (entry.findtext("a:title", "", ns) or "").strip())
        summary = re.sub(r"\s+", " ", (entry.findtext("a:summary", "", ns) or "").strip())[:500]
        published = (entry.findtext("a:published", "", ns) or "")[:10]
        authors = [a.findtext("a:name", "", ns) for a in entry.findall("a:author", ns)][:6]
        papers.append({
            "id": pid.rsplit("/", 1)[-1],
            "title": title,
            "authors": authors,
            "published": published,
            "url": pid,
            "pdfUrl": pid.replace("/abs/", "/pdf/") if "/abs/" in pid else "",
            "summary": summary,
        })
    return papers


def action_wiki_summary(req: dict) -> dict:
    topic = str(req.get("query") or req.get("topic") or "").strip()
    if not topic:
        return {"error": "query/topic is required."}

    def _opensearch(term: str, limit: int = 6) -> list[dict]:
        st_os, _, raw_os = _http_get(
            "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
                "action": "opensearch", "search": term, "limit": limit, "format": "json"
            }),
            timeout=10.0,
        )
        if st_os != 200:
            return []
        arr = json.loads(raw_os.decode("utf-8", "replace"))
        titles = arr[1] if len(arr) >= 2 and isinstance(arr[1], list) else []
        urls = arr[3] if len(arr) >= 4 and isinstance(arr[3], list) else []
        return [{"title": t, "url": urls[i] if i < len(urls) else ""} for i, t in enumerate(titles)]

    def _search(term: str, limit: int = 5) -> list[dict]:
        """By all words of the request. The list above only knows how a title begins."""
        st, _, raw_s = _http_get(
            "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
                "action": "query", "list": "search", "srsearch": term, "srlimit": limit, "format": "json"
            }),
            timeout=10.0,
        )
        if st != 200:
            return []
        hits = (json.loads(raw_s.decode("utf-8", "replace")).get("query") or {}).get("search") or []
        return [{"title": h["title"], "url": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(h["title"].replace(" ", "_"))} for h in hits if h.get("title")]

    slug = urllib.parse.quote(topic.replace(" ", "_"))
    status, _, raw = _http_get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}", timeout=10.0)
    alternatives = []
    if status == 404:
        # "jaguar big cat (not the car)": the words beside the name say which thing is meant, and what stands behind "not" is not it.
        plain = re.sub(r"[(,;]\s*not\b.*", " ", topic, flags=re.I).strip(" (,-") or topic
        small = {"the", "a", "an", "of", "in", "and"}
        words = [w for w in re.findall(r"\w+", plain.lower()) if w not in small]
        alternatives = _opensearch(plain, 5) or _search(plain)
        best = None
        for cand in alternatives[:3] + [{"title": " ".join(words[:k]).capitalize()} for k in range(len(words) - 1, 0, -1)][-2:]:
            slug2 = urllib.parse.quote(cand["title"].replace(" ", "_"))
            st2, _, raw2 = _http_get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug2}", timeout=10.0)
            if st2 != 200:
                continue
            page = json.loads(raw2.decode("utf-8", "replace"))
            about = set(re.findall(r"\w+", f"{page.get('title', '')} {page.get('description', '')} {page.get('extract', '')[:900]}".lower()))
            title = [w for w in re.findall(r"\w+", page.get("title", "").lower()) if w not in small | {"inc", "corporation", "corp", "company", "group", "plc", "ltd", "ag", "se", "gmbh", "f", "c", "fc"}]
            # The thing itself is asked for: its title begins like the request and holds no foreign words.
            fits = sum(w in about for w in words) + 2 * (title[:1] == words[:1]) - 2 * sum(w not in words for w in title) - 9 * (page.get("type") == "disambiguation")
            if best is None or fits > best:
                best, status, raw = fits, st2, raw2
        if best is None:
            return {"topic": topic, "error": f'Wikipedia has no article about "{topic}". Try the plain name of the thing, or web_search.'}
    if status != 200:
        return {"topic": topic, "error": f"Wikipedia HTTP {status}"}
    data = json.loads(raw.decode("utf-8", "replace"))

    # Handle Wikipedia disambiguation pages (e.g. "Python" -> "Python may refer to:")
    disambiguated_from = ""
    searched = bool(alternatives)
    if data.get("type") == "disambiguation" or len(data.get("extract", "").strip()) < 60:
        orig_title = data.get("title", topic)
        alternatives = _opensearch(topic, 6)
        alternatives += [a for a in _search(topic) if a["title"] not in {x["title"] for x in alternatives}]
        for cand in alternatives:
            ct = cand["title"]
            if ct.lower() == orig_title.lower() or "disambiguation" in ct.lower():
                continue
            slug_c = urllib.parse.quote(ct.replace(" ", "_"))
            st_c, _, raw_c = _http_get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug_c}", timeout=10.0)
            if st_c == 200:
                cand_data = json.loads(raw_c.decode("utf-8", "replace"))
                if cand_data.get("type") != "disambiguation" and len(cand_data.get("extract", "").strip()) >= 60:
                    disambiguated_from = orig_title
                    data = cand_data
                    break

    out = {
        "title": data.get("title", ""),
        "description": data.get("description", ""),
        "extract": data.get("extract", "")[:3500],
        "url": data.get("content_urls", {}).get("desktop", {}).get("page", ""),
    }
    if disambiguated_from:
        out["disambiguatedFrom"] = disambiguated_from
        out["alternatives"] = alternatives[:5]
    elif searched:
        out["searchedFor"] = topic
        out["alternatives"] = [a for a in alternatives if a["title"] != out["title"]][:4]
    return out


def _pdf_text(raw: bytes) -> dict:
    from io import BytesIO

    from pypdf import PdfReader
    parts, size = [], 0
    try:
        pages = PdfReader(BytesIO(raw)).pages
        for n, page in enumerate(pages, 1):
            said = (page.extract_text() or "").strip()
            parts.append(f"[page {n}]\n{said}")
            size += len(said)
            if size > 60000:
                break
    except Exception:
        return {"error": "This PDF could not be read. It may be protected, damaged or larger than 20 MB. Its content is not known."}
    if not size:
        return {"error": "This PDF holds no text, its pages are probably pictures. Its content is not known."}
    left = len(parts) < len(pages)
    return {"pages": len(pages), "chars": size, "text": "\n\n".join(parts), "truncated": left, **({"note": f"Only the pages 1 to {len(parts)} were read."} if left else {})}


def _as_text(raw: bytes, ctype: str) -> str:
    """UTF-8 when it is that, whatever the server says. Otherwise the character set that the server or the page names."""
    try:
        return codecs.getincrementaldecoder("utf-8-sig")().decode(raw)
    except UnicodeDecodeError:
        named = re.search(rb"charset\s*=\s*[\"']?([\w-]+)", ctype.encode() + b" " + raw[:4096], re.I)
        name = named.group(1).decode().lower() if named else "utf-8"
        try:
            # Browsers take this name for the Windows set as well, which has the euro sign.
            return raw.decode("cp1252" if name in ("iso-8859-1", "latin1", "latin-1") else name, "replace")
        except LookupError:
            return raw.decode("utf-8", "replace")


def action_fetch_url(req: dict) -> dict:
    url = str(req.get("url") or req.get("query") or "").strip()
    if url and not re.match(r"^https?://", url, re.I) and re.match(r"^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:/.*)?$", url):
        url = "https://" + url
    if not re.match(r"^https?://", url, re.I):
        return {"error": "url must start with http:// or https://"}
    if req.get("careful"):
        import fc_steps
        if not fc_steps.answers(url):
            return {"url": url, "error": fc_steps.OTHERS}
    status, hdrs, raw = _http_get(url, timeout=15.0, max_bytes=1024 * 1024)
    if status in (403, 406):
        status, hdrs, raw = _http_get(
            url,
            headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"},
            timeout=15.0,
            max_bytes=1024 * 1024,
        )
    ctype = next((v for k, v in hdrs.items() if k.lower() == "content-type"), "")
    if raw[:1024].lstrip().startswith(b"%PDF"):
        if len(raw) >= 1024 * 1024:
            status, hdrs, raw = _http_get(url, headers={"User-Agent": BROWSER_UA}, timeout=20.0, max_bytes=20 * 1024 * 1024)
        return {"url": url, "status": status, "contentType": ctype, **_pdf_text(raw)}
    text = _as_text(raw, ctype)
    if "application/json" in ctype.lower():
        return {"url": url, "status": status, "contentType": ctype, "text": text[:16000]}
    extracted = ""
    title = ""
    links = []
    headings = []
    try:
        import trafilatura
        extracted = trafilatura.extract(text, include_links=False, include_tables=True) or ""
    except Exception:
        pass
    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(text, "html.parser")
        if soup.title:
            title = soup.title.get_text(" ", strip=True)[:200]
        # The reader of the main text leaves headings out that stand in the head of a page or of a card.
        for h in soup.find_all(["h1", "h2", "h3"]):
            said = re.sub(r"\s+", " ", h.get_text(" ", strip=True))[:160]
            if said and len(headings) < 40:
                headings.append(f"{h.name}: {said}")
        for a in soup.find_all("a", href=True):
            href = urllib.parse.urljoin(url, a["href"])
            if href.startswith(("http://", "https://")):
                lbl = a.get_text(" ", strip=True)[:80]
                if lbl:
                    links.append({"text": lbl, "url": href})
            if len(links) >= 25:
                break
        if not extracted:
            for tag in soup(["script", "style", "noscript"]):
                tag.decompose()
            extracted = re.sub(r"\n{3,}", "\n\n", soup.get_text("\n", strip=True))
    except Exception:
        if not extracted:
            extracted = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return {
        "url": url,
        "status": status,
        "title": title,
        "contentType": ctype,
        "chars": len(extracted),
        **({"headings": headings} if any(h[4:] not in re.sub(r"\s+", " ", extracted) for h in headings) else {}),
        "text": extracted[:16000],
        "truncated": len(extracted) > 16000,
        "links": links[:20],
    }


def action_github_api(req: dict) -> dict:
    raw_ref = str(req.get("repo") or req.get("repository") or req.get("user") or req.get("username") or req.get("url") or "").strip()
    raw_ref = re.sub(r"^https?://(?:www\.)?github\.com/", "", raw_ref, flags=re.I).strip("/")
    raw_ref = re.sub(r"\.git$", "", raw_ref, flags=re.I)
    sub = str(req.get("op") or "overview").strip().lower()
    subpath = str(req.get("path") or "").strip().lstrip("/")
    # Handle pasted deep GitHub URLs like owner/repo/blob/main/path or owner/repo/issues
    parts = raw_ref.split("/")
    if len(parts) >= 3:
        kind = parts[2].lower()
        raw_ref = f"{parts[0]}/{parts[1]}"
        if kind == "blob" and len(parts) >= 5 and sub == "overview":
            sub = "file"
            subpath = subpath or "/".join(parts[4:])
        elif kind == "tree" and len(parts) >= 5 and sub == "overview":
            sub = "tree"
            subpath = subpath or "/".join(parts[4:])
        elif kind == "issues" and sub == "overview":
            sub = "issues"
        elif kind == "releases" and sub == "overview":
            sub = "releases"
    hdrs = {"Accept": "application/vnd.github+json"}

    # Support username-only profile & repository listing (e.g. "73256Usman" or "https://github.com/73256Usman")
    if re.match(r"^[A-Za-z0-9-]+$", raw_ref):
        st_u, _, raw_u = _http_get(f"https://api.github.com/users/{raw_ref}", headers=hdrs)
        if st_u != 200:
            return {"user": raw_ref, "error": f"GitHub user lookup HTTP {st_u}"}
        u = json.loads(raw_u.decode("utf-8", "replace"))
        st_r, _, raw_r = _http_get(f"https://api.github.com/users/{raw_ref}/repos?sort=updated&per_page=25", headers=hdrs)
        repos = []
        if st_r == 200:
            for x in json.loads(raw_r.decode("utf-8", "replace")):
                repos.append({
                    "repo": x.get("full_name"),
                    "description": (x.get("description") or "")[:120],
                    "language": x.get("language") or "",
                    "stars": x.get("stargazers_count", 0),
                    "updatedAt": x.get("updated_at", ""),
                    "url": x.get("html_url", ""),
                })
        return {
            "user": u.get("login"),
            "name": u.get("name") or "",
            "bio": u.get("bio") or "",
            "publicRepos": u.get("public_repos", 0),
            "followers": u.get("followers", 0),
            "url": u.get("html_url", ""),
            "repos": repos,
        }

    repo = raw_ref
    if not re.match(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", repo):
        return {"error": "Provide a GitHub username (e.g. 'octocat') or owner/repo (e.g. 'owner/name')."}
    base = f"https://api.github.com/repos/{repo}"
    if sub == "overview":
        st, _, raw = _http_get(base, headers=hdrs)
        if st != 200:
            return {"repo": repo, "error": f"GitHub HTTP {st}"}
        d = json.loads(raw.decode("utf-8", "replace"))
        st_r, _, raw_r = _http_get(f"{base}/readme", headers=hdrs)
        readme = ""
        if st_r == 200:
            rd = json.loads(raw_r.decode("utf-8", "replace"))
            if rd.get("content"):
                readme = base64.b64decode(rd["content"]).decode("utf-8", "replace")[:4500]
        return {
            "repo": d.get("full_name"),
            "description": d.get("description"),
            "stars": d.get("stargazers_count"),
            "forks": d.get("forks_count"),
            "language": d.get("language"),
            "defaultBranch": d.get("default_branch"),
            "license": (d.get("license") or {}).get("spdx_id"),
            "updatedAt": d.get("updated_at"),
            "readmeExcerpt": readme,
        }
    if sub == "file":
        if not subpath:
            return {"error": "path is required for op='file'."}
        st, _, raw = _http_get(f"{base}/contents/{urllib.parse.quote(subpath)}", headers=hdrs)
        if st != 200:
            return {"repo": repo, "path": subpath, "error": f"GitHub HTTP {st}"}
        d = json.loads(raw.decode("utf-8", "replace"))
        content = base64.b64decode(d["content"]).decode("utf-8", "replace") if d.get("content") else ""
        return {"repo": repo, "path": subpath, "size": d.get("size"), "content": content[:14000], "truncated": len(content) > 14000}
    if sub == "releases":
        st, _, raw = _http_get(f"{base}/releases?per_page=8", headers=hdrs)
        if st != 200:
            return {"repo": repo, "error": f"GitHub HTTP {st}"}
        arr = json.loads(raw.decode("utf-8", "replace"))
        return {"repo": repo, "releases": [{"tag": r.get("tag_name"), "name": r.get("name"), "published": r.get("published_at"), "url": r.get("html_url")} for r in arr]}
    if sub == "issues":
        st, _, raw = _http_get(f"{base}/issues?per_page=10&state=open", headers=hdrs)
        if st != 200:
            return {"repo": repo, "error": f"GitHub HTTP {st}"}
        arr = json.loads(raw.decode("utf-8", "replace"))
        return {"repo": repo, "issues": [{"number": i.get("number"), "title": i.get("title"), "isPR": "pull_request" in i, "url": i.get("html_url")} for i in arr]}
    if sub == "tree":
        st, _, raw = _http_get(f"{base}/contents/{urllib.parse.quote(subpath)}" if subpath else f"{base}/contents", headers=hdrs)
        if st != 200:
            return {"repo": repo, "error": f"GitHub HTTP {st}"}
        arr = json.loads(raw.decode("utf-8", "replace"))
        if isinstance(arr, dict):
            arr = [arr]
        return {"repo": repo, "path": subpath or "/", "entries": [{"name": e.get("name"), "type": e.get("type"), "size": e.get("size")} for e in arr[:80]]}
    return {"error": f"Unknown github_api op '{sub}'. Use overview, tree, file, releases, or issues."}


_TABLES = (".csv", ".tsv", ".json", ".jsonl", ".ndjson", ".parquet", ".xlsx", ".xlsm")
# Settings that reach nothing outside the query: how a result is counted, ordered or shown, and how much of the PC the query may use.
_CALM = re.compile(
    r"\s*(?:SET\s+(?:(?:SESSION|LOCAL|GLOBAL)\s+)?|PRAGMA\s+)(?:TIME\s+ZONE\s+|(?:timezone|threads|worker_threads|memory_limit|max_memory|default_null_order|null_order|"
    r"default_order|integer_division|preserve_insertion_order|calendar)\s*(?:=|TO)\s*)(?:'[^'\\]*'|[\w.+-]+)\s*;?\s*",
    re.I,
).fullmatch


def _bare(name) -> str:
    return re.sub(r"[\W_]+", "_", str(name).lower()).strip("_")


def _unpacked(file: Path) -> Path:
    """The name without .gz, which DuckDB opens by itself."""
    return file.with_suffix("") if file.suffix.lower() == ".gz" else file


def _about_book(file: Path, sheet: str = "") -> str:
    """What a query on a workbook does not show: its other sheets, and a title that hides the columns below it."""
    import openpyxl
    from openpyxl.utils import get_column_letter
    book, said = openpyxl.load_workbook(str(file), read_only=True, data_only=True), []
    try:
        ws, rest = book[sheet or book.sheetnames[0]], [n for n in book.sheetnames[1:] if not sheet]
        path = str(os.path.relpath(file) if file.resolve().is_relative_to(Path.cwd().resolve()) else file).replace("\\", "/").replace("'", "''")
        read = lambda name, more="": f"read_xlsx('{path}', sheet = '{name.replace(chr(39), chr(39) * 2)}'{more})"
        if rest:
            said.append(f'Only the sheet "{ws.title}" was read. Other sheets: {", ".join(rest[:12])}. To read one use {read(rest[0])}.')
        filled = lambda r: [i for i, v in enumerate(r, 1) if v not in (None, "")]
        top = [filled(r) for r in ws.iter_rows(max_row=12, values_only=True)]
        head = next((i for i, r in enumerate(top, 1) if len(r) > 1), 0)
        if head > 1 and len(top[0]) == 1:
            last = max(i for i, r in enumerate(ws.iter_rows(values_only=True), 1) if filled(r))
            where = f"{get_column_letter(top[head - 1][0])}{head}:{get_column_letter(top[head - 1][-1])}{last}"
            said.append(f"The first row of \"{ws.title}\" looks like a title and the table seems to start in row {head}, so this result may be wrong. Use {read(ws.title, f', range = {chr(39)}{where}{chr(39)}, header = true')}.")
    finally:
        book.close()
    return " ".join(said)


def _note_book(notes: list, file: Path, sheet: str = "") -> None:
    # The query itself worked, so a workbook that cannot be looked at this way only gets no note.
    try:
        notes.append(_about_book(file, sheet))
    except Exception:
        pass


def _from(file: Path, more: str = "") -> str:
    how = {".parquet": "read_parquet", ".csv": "read_csv_auto", ".tsv": "read_csv_auto"}.get(_unpacked(file).suffix.lower(), "read_json_auto")
    where = str(file).replace("'", "''")
    return f"{how}('{where}'{more})"


def _note_times(con, notes: list, file: Path, sql: str) -> None:
    """The zone that times are shown in, and dates whose order of day and month was only guessed."""
    if _unpacked(file).suffix.lower() in (".xlsx", ".xlsm"):
        return
    try:
        for col, kind, *_ in con.execute(f"DESCRIBE SELECT * FROM {_from(file)}").fetchall():
            if col.lower() not in sql.lower() and not re.search(r"select\s+\*", sql, re.I):
                continue
            if kind == "TIMESTAMP WITH TIME ZONE":
                notes.append("Times with a zone are given in UTC, and so are the days and hours taken from them.")
            if kind not in ("DATE", "TIMESTAMP") or "read_csv" not in _from(file):
                continue
            form = con.execute("SELECT DateFormat, TimestampFormat FROM sniff_csv(?)", [str(file)]).fetchone()[kind == "TIMESTAMP"]
            order = re.fullmatch(r"%([dmy])([/-])%[dm]\2%([dyY])(.*)", form or "")
            quoted = '"' + col.replace('"', '""') + '"'
            if not order:
                continue
            top = con.execute(f"SELECT max(list_max(regexp_extract_all({quoted}, '\\d+')[1:2]::INT[])) FROM {_from(file, ', all_varchar=true')}").fetchone()[0]
            if top > (31 if order[1] == "y" else 12):
                continue
            read = {"d": "day/month", "m": "month/day", "y": "year/month/day"}[order[1]]
            other, way = ("day", "%d{0}%m{0}") if order[1] == "m" or top > 12 else ("month", "%m{0}%d{0}")
            way = way.format(order[2]) + ("%Y" if order[3] == "Y" else "%y") + order[4]
            notes.append(f"In {file.name} no date in {col} tells whether the day or the month comes first, and they were read as {read}. If the {other} comes first, use strptime({quoted}, '{way}') on read_csv('{file.name}', all_varchar=true).")
    except Exception:
        pass


def _as_table(con, name: str, file: Path, notes: list, more: str = "") -> None:
    """The content of a file under the name that the query uses for it."""
    ext, label = _unpacked(file).suffix.lower(), '"' + name.replace('"', '""') + '"'
    if ext in (".xlsx", ".xlsm"):
        import pandas as pd
        book = pd.read_excel(file, sheet_name=None)
        sheet = next((k for k in book if _bare(k) == _bare(name)), "")
        # The first sheet stands for the file, not for a sheet whose name is mistyped.
        if not sheet and len(book) > 1 and _bare(name) not in (_bare(file.stem), _bare(file.name)):
            raise ValueError(f"{file.name} has no sheet {name}, so nothing was read. Its sheets: {', '.join(book)}.")
        con.register("_fc_" + _bare(name), book[sheet or next(iter(book))])
        con.execute(f'CREATE VIEW {label} AS SELECT * FROM "_fc_{_bare(name)}"')
        _note_book(notes, file, sheet)
        return
    con.execute(f"CREATE OR REPLACE VIEW {label} AS SELECT * FROM {_from(file, more)}")


class _Beyond(Exception):
    """A query that runs without a question wants more than the data files it may read."""


def _open_to(req: dict, file) -> bool:
    """Whether this query may read the file. Without a list the person has said yes to the query, and then it may."""
    if req.get("only") is None:
        return True
    at = os.path.normcase(os.path.realpath(file))
    return at in {os.path.normcase(os.path.realpath(f)) for f in req["only"]["files"]} or any(Path(at).is_relative_to(os.path.normcase(os.path.realpath(d))) for d in req["only"]["folders"])


def _databases(req: dict, sql: str) -> list:
    """The SQLite files that were given, that the query names, or that lie in this folder. DuckDB reads them only with an add-on that the app does not have."""
    out = []
    named = [Path(f) for f in re.findall(r"""['"]([^'"\n]+)['"]""", sql) if not re.match(r"[\\/]{2}", f)]  # a share is not looked for: a query reaches none
    for f in [*_given(req), *(f for f in [*named, *sorted(Path.cwd().iterdir())] if f.suffix.lower() in (".db", ".db3", ".sqlite", ".sqlite3"))]:
        try:
            if f.resolve() not in [o.resolve() for o in out] and _open_to(req, f) and f.open("rb").read(15) == b"SQLite format 3":
                out.append(f)
        except OSError:
            pass
    return out


def _no_sql(bases: list) -> str:
    """Names the step that works instead. A file taken for JSON, or an empty list of tables, sent the model round in circles."""
    return (f"{', '.join(f.name for f in bases[:4])}: SQLite, which sql_query cannot read. Use run_python: import sqlite3, pandas as pd; con = sqlite3.connect({bases[0].as_posix()!r}); "
            "print(pd.read_sql('SELECT name, sql FROM sqlite_master', con)) shows the tables with their columns, and pd.read_sql runs the query.")


def _given(req: dict) -> list:
    values = [req.get("file"), req.get("path"), *(req.get("files") if isinstance(req.get("files"), list) else [req.get("files")])]
    return [f for f in dict.fromkeys(Path(str(v)) for v in values if v) if f.is_file()]


def _run_sql(con, sql: str, req: dict, notes: list, made: dict, limit: int):
    """Runs the query and takes the rows. A table that is not there yet is a file: the one that was given, or one of this folder with that name."""
    import duckdb
    given, only = _given(req), req.get("only")
    if not all(_open_to(req, f) for f in given):
        raise _Beyond
    bases = _databases(req, sql)
    alone = len(given) == 1  # with a database beside it, a table without a file is a table of the database
    given = [f for f in given if f not in bases]
    whole = False
    # A query works on the files of this PC and reaches nothing else. Left open, DuckDB fetches any address that a query names, and it fetches add-ons
    # from its stores: by itself for a query that uses something of one, and when a query says so, then also from a share that the query names.
    # A setting says through which address it fetches for itself, so the settings are locked too. Its reader for workbooks is loaded first.
    try:
        parts = duckdb.extract_statements(sql)
        fetches = any(p.type == duckdb.StatementType.LOAD for p in parts)
    except ValueError:
        fetches = True  # UPDATE EXTENSIONS: a kind of statement that this client cannot name
    except duckdb.Error:
        parts, fetches = [], False  # no query: DuckDB says below what is wrong with it
    if fetches:  # said in plain words here, and stopped for good below
        raise ValueError("A query cannot install, load or update add-ons of DuckDB. Files of the kinds csv, json, parquet and xlsx are read as they are.")
    con.execute("SET autoinstall_known_extensions = false; SET autoload_known_extensions = false")
    # The app itself fetches the reader once, from DuckDB's own store, for a query that names a workbook and finds no reader on this PC.
    for take in ("LOAD excel", *(["INSTALL excel; LOAD excel"] if only is None and re.search(r"xls[xm]", sql, re.I) else [])):
        try:
            con.execute(take)
            break
        except duckdb.Error:
            pass
    folders = [Path.cwd(), *(f.parent for f in given)]  # named beside the drives for a project on a share, which no drive covers
    drives = getattr(os, "listdrives", list)()
    if only is None:
        con.execute("SET allowed_directories = ?", [[*(drives or ["/"]), *{str(p) for d in folders for p in (d.absolute(), d.resolve())}]])
    else:  # In Auto nobody was asked, so the engine itself opens the data files of the project and nothing else.
        con.execute("SET allowed_directories = ?", [list(only["folders"])])
        con.execute("SET allowed_paths = ?", [list(only["files"])])
    con.execute("SET enable_external_access = false")
    # An install also runs where the kinds of the statements do not show it: inside EXPLAIN ANALYZE, and from the files of IMPORT DATABASE.
    # DuckDB looks at the place for add-ons before it fetches one. So that place lies on a drive that is not there: it is not among the allowed
    # places, and no query can make it. (A folder inside a file would not do: a query can turn a file into a folder.)
    # shortcut: a PC that uses all 26 drive letters gets an error for every query, upgrade when one is reported. Not Windows: inside /dev/null.
    con.execute("SET extension_directory = ?", [next(f"{c}:/none" for c in "ZYXWVUTSRQPONMLKJIHGFEDCBA" if f"{c}:\\" not in drives) if drives else "/dev/null/none"])
    # At its start a query may still set what reaches nothing outside it, as people and models write it: a time zone, the number of threads.
    while len(parts) > 1 and parts[0].type == duckdb.StatementType.SET and _CALM(parts[0].query):
        con.execute(parts.pop(0))
        sql = "".join(p.query for p in parts)
    con.execute("SET lock_configuration = true")
    # Whatever is no plain look may write: COPY, EXPORT, ATTACH, and EXPLAIN ANALYZE of one of them.
    if only is not None and any(p.type != duckdb.StatementType.SELECT for p in parts):
        raise _Beyond
    for _ in range(12):
        try:
            rel = con.execute(sql)
            return rel, rel.fetchmany(limit + 1)
        except (duckdb.BinderException, duckdb.ConversionException, duckdb.InvalidInputException) as error:
            # DuckDB looks at the first part of a file for its fields. The rarest one can come late in a log.
            texts = {k: f for k, f in made.items() if _unpacked(f).suffix.lower() in _TABLES[:5]}
            if whole or not texts or not re.search(r"not found in FROM clause|JSON transform error|CSV Error", str(error)):
                raise
            whole = True
            try:
                for name, file in texts.items():
                    _as_table(con, name, file, notes, ", sample_size=-1")
            except duckdb.Error:
                raise error from None  # this one names the broken line
        except duckdb.CatalogException as error:
            name = re.search(r"Table with name (.+?) does not exist", str(error))
            if not name:
                raise
            name = name.group(1).strip('"')
            here = sorted(f for f in Path.cwd().iterdir() if f.is_file() and _unpacked(f).suffix.lower() in _TABLES and not f.name.startswith("~$") and _open_to(req, f))
            fits = [f for f in given + here if _bare(name) in (_bare(_unpacked(f).stem), _bare(_unpacked(f).name), _bare(f.name))]
            if not fits and alone:
                fits = given
            if not fits:
                files = ", ".join(f.name for f in (given or here)[:12])
                raise ValueError(f"There is no table {name}." + (f" Files that can be queried by their name, without the ending: {files}." if files else "" if bases else " Give the path of the data file as file.") + (" " + _no_sql(bases) if bases else "")) from None
            made[name] = fits[0].resolve()
            _as_table(con, name, made[name], notes, ", sample_size=-1" if whole and _unpacked(made[name]).suffix.lower() in _TABLES[:5] else "")
    rel = con.execute(sql)
    return rel, rel.fetchmany(limit + 1)


# What stands behind FROM and JOIN: a file, a table, or a reader such as read_csv('x.csv', header=true).
_SOURCE = re.compile(r"""\b(?:from|join)\s+(read_\w+\s*\((?:[^()']|'[^']*')*\)|(?:'[^']*')+|(?:"[^"]*")+|\w[\w.]*)""", re.I)


def _all_columns(con, sql: str, said: str) -> str:
    """For a column that is not there DuckDB names only the few that sound like it. "month, rent, gym" was taken for the whole table, and the costs of that
    month came without the food. So every column of what the query reads is named."""
    import duckdb
    near = re.search(r"Candidate bindings:[: ]*([^\n]*)\n?", said)
    lists, known, cut = [], set(), False
    for source in list(dict.fromkeys(_SOURCE.findall(sql)))[:4] if near else []:
        try:
            cols = [d[0] for d in con.execute(f"SELECT * FROM {source} LIMIT 0").description]
        except duckdb.Error:
            continue  # a name that only this query knows
        known |= {c.lower() for c in cols}
        cut = cut or len(cols) > 80
        lists.append(f"All {len(cols)} columns of {source}: " + ", ".join('"' + c.replace('"', '""') + '"' for c in cols[:80]) + (f" and {len(cols) - 80} more" if len(cols) > 80 else ""))
    if not lists:
        return ""
    # The short list stays only where it says more, as for the columns of a query inside this one.
    if not cut and all(n.lower() in known for n in re.findall(r'"([^"]+)"', near[1])):
        said = said.replace(near[0], "")
    return said.rstrip() + "\n" + "\n".join(lists)


def _cell(v):
    """JSON knows no endless number, and the app rounds whole numbers beyond 2**53. As text both arrive as they are."""
    if isinstance(v, float) and not math.isfinite(v):
        return "not a number" if math.isnan(v) else "infinite" if v > 0 else "-infinite"
    if isinstance(v, int) and abs(v) >= 2**53:
        return str(v)
    return v if isinstance(v, (str, int, float, type(None))) else str(v)


def action_sql_query(req: dict) -> dict:
    import duckdb
    sql = str(req.get("sql") or req.get("query") or "").strip()
    limit = max(1, min(500, int(req.get("limit", 100) or 100)))
    if not sql:
        return {"error": "sql query is required."}
    con = duckdb.connect(database=":memory:")
    # In the zone of this PC an event of a log would move to another day, and its time stands nowhere in the file.
    con.execute("SET TimeZone='UTC'")
    notes, made = [], {}
    named = [Path(f) for f in dict.fromkeys(re.findall(r"['\"]([^'\"\n]+\.(?:csv|tsv|jsonl?|ndjson)(?:\.gz)?)['\"]", sql, re.I)) if _open_to(req, f)]
    try:
        try:
            rel, rows = _run_sql(con, sql, req, notes, made, limit)
        except (_Beyond, duckdb.PermissionException) as error:
            if req.get("only") is None:
                raise
            # For a file that is not there DuckDB looks for a folder of that name, and that is closed.
            gone = re.search(r'Cannot access file "([^"\n]+?)[\\/]\*\*', str(error))
            if gone and _open_to(req, gone[1]) and not os.path.exists(gone[1]):
                return {"error": f"File not found: {gone[1]}"}
            return {"beyond": True}
        except duckdb.BinderException as error:
            late = [f for f in named if "read_json" in _from(f) and "sample_size" not in sql and "not found in FROM clause" in str(error)]
            if not late:
                all_of_them = _all_columns(con, sql, str(error))
                if all_of_them:
                    raise ValueError(all_of_them) from None
                raise
            raise ValueError(f"{error}\nThe fields of {late[0].name} were taken from its first 20480 rows. For a field that comes later write FROM {_from(late[0], ', sample_size=-1')}.") from None
        if not rows and re.search(r"^\s*show\b|\bfrom\s+(?:sqlite_(?:master|schema)|information_schema)\b", sql, re.I) and (bases := _databases(req, sql)):
            raise ValueError(_no_sql(bases))
        cols = [d[0] for d in (rel.description or [])]
        truncated = len(rows) > limit
        rows = rows[:limit]
        records = [
            {cols[i]: _cell(v) for i, v in enumerate(r)}
            for r in rows
        ]
        # DuckDB opens a workbook that stands in the query by itself.
        for name in {} if re.search(r"\b(?:sheet|range)\s*:?=", sql) else dict.fromkeys(re.findall(r"['\"]([^'\"\n]+\.xls[xm])['\"]", sql, re.I)):
            if _open_to(req, name):
                _note_book(notes, Path(name))
        for file in dict.fromkeys([*made.values(), *([] if re.search(r"\b(?:all_varchar|types|columns|dateformat|timestampformat)\s*:?=", sql) else named)]):
            _note_times(con, notes, file, sql)
        if not truncated:
            import fc_counts
            notes.append(fc_counts.ones(sql, cols, rows))
        note = " ".join(dict.fromkeys(filter(None, notes)))
        return {"columns": cols, "rowCount": len(records), "truncated": truncated, **({"note": note} if note else {}), "rows": records}
    except duckdb.Error:
        # 'shop.sqlite'.orders, sqlite_scan('shop.sqlite', 'orders') and ATTACH 'shop.sqlite'
        named = [f for f in _databases(req, sql) if re.search(rf"(?:\b(?:from|join|attach|database)\s+|scan\s*\(\s*)['\"]?(?:[^'\"\n]*[\\/])?{re.escape(f.name)}(?![\w.]*\w)", sql, re.I)]
        if named:
            raise ValueError(_no_sql(named)) from None
        raise
    finally:
        con.close()


def action_extract_doc(req: dict) -> dict:
    fp = Path(str(req.get("file", "")))
    if not fp.is_file():
        return {"error": f"File not found: {fp}"}
    ext = fp.suffix.lower()
    if ext == ".pdf":
        pages = []
        tables = []
        try:
            import pdfplumber
            with pdfplumber.open(str(fp)) as pdf:
                total = len(pdf.pages)
                for idx, p in enumerate(pdf.pages[:25], 1):
                    txt = (p.extract_text() or "").strip()
                    pages.append({"page": idx, "text": txt[:2500]})
                    for t in (p.extract_tables() or [])[:3]:
                        tables.append({"page": idx, "rows": t[:20]})
            return {"file": str(fp), "type": "pdf", "totalPages": total, "pages": pages, "tablesCount": len(tables), "tables": tables[:6]}
        except Exception:
            from pypdf import PdfReader
            r = PdfReader(str(fp))
            for idx, p in enumerate(r.pages[:25], 1):
                pages.append({"page": idx, "text": (p.extract_text() or "")[:2500]})
            return {"file": str(fp), "type": "pdf", "totalPages": len(r.pages), "pages": pages}
    if ext == ".docx":
        import docx
        d = docx.Document(str(fp))
        paras = [p.text.strip() for p in d.paragraphs if p.text.strip()]
        tbls = [[[c.text.strip() for c in row.cells] for row in t.rows[:25]] for t in d.tables[:8]]
        return {"file": str(fp), "type": "docx", "paragraphs": len(paras), "text": "\n".join(paras)[:14000], "tables": tbls}
    if ext == ".pptx":
        from pptx import Presentation
        prs = Presentation(str(fp))
        slides = []
        for idx, s in enumerate(prs.slides, 1):
            texts = [sh.text.strip() for sh in s.shapes if getattr(sh, "has_text_frame", False) and sh.text.strip()]
            slides.append({"slide": idx, "text": texts})
        return {"file": str(fp), "type": "pptx", "slideCount": len(slides), "slides": slides[:40]}
    if ext in (".xlsx", ".xlsm"):
        import openpyxl
        wb = openpyxl.load_workbook(str(fp), data_only=True, read_only=True)
        sheets = {}
        for name in wb.sheetnames[:10]:
            ws = wb[name]
            rows = []
            for r in ws.iter_rows(max_row=35, values_only=True):
                if any(v is not None for v in r):
                    rows.append([v if isinstance(v, (str, int, float, bool, type(None))) else str(v) for v in r[:20]])
            sheets[name] = {"sampleRows": rows, "maxRow": ws.max_row, "maxCol": ws.max_column}
        wb.close()
        return {"file": str(fp), "type": "xlsx", "sheetNames": list(sheets.keys()), "sheets": sheets}
    return {"error": f"extract_doc cannot open '{ext}' files. It opens PDF, Word (.docx), Excel, PowerPoint (.pptx), OpenDocument, mails (.eml, .msg, .mbox), .epub, .rtf, .zip, SQLite, Parquet and pictures. For a plain text file use read."}


def action_convert_doc(req: dict) -> dict:
    src = Path(str(req.get("file") or req.get("inputPath") or req.get("input") or ""))
    out = Path(str(req.get("outputPath") or req.get("output") or ""))
    files = [Path(str(f)) for f in req.get("files") or []]
    if not files and not src.is_file():
        return {"error": f"Input file not found: {src}"}
    if not str(req.get("outputPath") or req.get("output") or "").strip():
        return {"error": "outputPath is required."}
    import fc_office
    if len(files) > 1:
        return fc_office.merge(files, out, PANDOC_EXE)
    return fc_office.convert(src, out, PANDOC_EXE, fc_office._level(req.get("newPageAt") or req.get("new_page_at") or req.get("pageBreak") or req.get("page_break")), req.get("onePage") is True)


def action_build_spreadsheet(req: dict) -> dict:
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    out_raw = str(req.get("outputPath") or req.get("output") or req.get("file") or req.get("path") or "").strip()
    sheets = req.get("sheets")
    if isinstance(sheets, str):
        try:
            sheets = json.loads(sheets)
        except Exception:
            pass
    if isinstance(sheets, dict):
        sheets = [{"name": k, "rows": v if isinstance(v, list) else [[v]]} for k, v in sheets.items()]
    if not out_raw or not isinstance(sheets, list) or not sheets:
        return {"error": 'outputPath and non-empty sheets array are required. Example: sheets=[{"name":"Summary","headers":["Metric","Value"],"rows":[["Revenue",450000],["Net","=B2-B3"]]}]'}
    valid_sheets = [s for s in sheets if isinstance(s, dict)]
    if not valid_sheets:
        return {"error": 'Each item in sheets must be an object {name, headers, rows}. Example: sheets=[{"name":"Summary","headers":["Metric","Value"],"rows":[["Revenue",450000]]}]'}
    out = Path(out_raw)
    # Excel in a file that is called .docx opens nowhere.
    ways = {**dict.fromkeys((".docx", ".doc", ".pdf", ".odt", ".rtf", ".html", ".htm"), "write its text to a .md file with # headings, lists and tables, and turn that one into {0} with convert_doc"), **dict.fromkeys((".pptx", ".ppt"), "use build_slides"), **dict.fromkeys((".md", ".txt", ".json"), "use write")}
    if out.suffix.lower() in ways:
        return {"error": f"build_spreadsheet makes Excel files (.xlsx), so {out.name} was not written. For {out.name} {ways[out.suffix.lower()].format(out.name)}."}
    out.parent.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    # The sheets that the call leaves out stay as they are, with their look.
    keep = {str(k).lower() for k in req.get("keepSheets") or []}
    if keep:
        wb = openpyxl.load_workbook(str(out), keep_vba=out.suffix.lower() == ".xlsm")
        for name in wb.sheetnames:
            if name.lower() not in keep and name.lower() not in {str(s.get("name", "Sheet"))[:31].lower() for s in valid_sheets}:
                del wb[name]
        for one in req.get("patch") or []:
            wb[one["sheet"]][one["cell"]] = one["formula"]
    hdr_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    hdr_fill = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
    gone = []
    try:
        old = openpyxl.load_workbook(str(out), read_only=True)
        gone = old.sheetnames
        old.close()
    except Exception:
        pass
    for s in valid_sheets:
        title = str(s.get("name", "Sheet"))[:31]
        place = next((i for i, n in enumerate(wb.sheetnames) if keep and n.lower() == title.lower()), None)
        if place is not None:
            del wb[wb.sheetnames[place]]
        ws = wb.create_sheet(title=title, index=place)
        headers = s.get("headers") or []
        raw_rows = s.get("rows") or []
        if not headers and raw_rows and isinstance(raw_rows[0], dict):
            headers = list(raw_rows[0].keys())
        if headers:
            ws.append(headers)
            for cell in ws[1]:
                cell.font = hdr_font
                cell.fill = hdr_fill
        for row in raw_rows:
            if isinstance(row, dict):
                ws.append([row.get(h, "") for h in headers] if headers else list(row.values()))
            elif isinstance(row, (list, tuple)):
                ws.append(list(row))
            else:
                ws.append([row])
        # "$1,250.00" came as text and is a number now, which looks the same.
        for place, look in (s.get("looks") or {}).items():
            ws[place].number_format = look
        for place, mark in (s.get("marks") or {}).items():
            cell = ws[place]
            cell.font = Font(name="Calibri", size=11, bold=bool(mark.get("bold") or cell.font.bold), color=mark.get("color") or cell.font.color)
            if mark.get("fill"):
                cell.fill = PatternFill(start_color=mark["fill"], end_color=mark["fill"], fill_type="solid")
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) + (5 if c.number_format != "General" else 0) for c in col), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(48, max(10, max_len + 3))
    drawn, bare = [], 0
    for c in req.get("charts") or []:
        import fc_chart
        try:
            said = fc_chart.draw(wb, **c)
        except Exception:
            said = ""
        drawn += [said] if said else []
        bare += not said
    wb.save(str(out))
    gone = [n for n in gone if n not in wb.sheetnames]
    more = {**({"charts": drawn} if drawn else {}), **({"noChart": "There is no table with names and amounts to draw, so no chart is in the file."} if bare and not drawn else {})}
    return {"created": str(out), "sheets": wb.sheetnames, "bytes": out.stat().st_size, **({"oldSheetsGone": gone} if gone else {}), **more}


def action_build_slides(req: dict) -> dict:
    import fc_office
    return fc_office.slides(req, os.getcwd())


def _replacing(make):
    """A file that was there before may hold the work of the person, so the result says that it was replaced."""
    def run(req: dict) -> dict:
        folder = Path(str(req.get("outputPath") or req.get("output") or "")).parent
        old = {os.path.normcase(p.absolute()) for p in folder.iterdir()} if folder.is_dir() else set()

        def formulas():
            try:
                import fc_seen

                return fc_seen._content(str(req.get("outputPath") or req.get("output") or ""))[1]
            except Exception:
                return 0

        had = formulas()
        got = make(req)
        made = got.get("converted") or got.get("created") or []
        over = [Path(m).name for m in ([made] if isinstance(made, str) else made) if os.path.normcase(Path(m).absolute()) in old]
        if over:
            got["replaced"] = f"{', '.join(over[:8])} was there before and is replaced." + (" The old one is kept, workspace_undo with undo_file brings it back." if os.environ.get("FC_KEEP") else "")
            now = formulas()
            if now < had:
                got["replaced"] += f" It held {had} formulas and holds {now or 'none'} now. If a total got lost that way, send the call again with it."
        return got
    return run


def action_change_pdf(req: dict) -> dict:
    import fc_pdf

    return fc_pdf.change(req, os.getcwd())


def action_compare_files(req: dict) -> dict:
    import fc_compare

    try:
        return fc_compare.compare(req, os.getcwd())
    except fc_compare.Refused as e:
        return {"error": f"{e} Nothing was compared."}


DISPATCH = {
    "web_search": action_web_search,
    "arxiv_search": action_arxiv_search,
    "wiki_summary": action_wiki_summary,
    "fetch_url": action_fetch_url,
    "github_api": action_github_api,
    "sql_query": action_sql_query,
    "extract_doc": action_extract_doc,
    "convert_doc": _replacing(action_convert_doc),
    "change_pdf": _replacing(action_change_pdf),
    "compare_files": _replacing(action_compare_files),
    "build_spreadsheet": _replacing(action_build_spreadsheet),
    "build_slides": _replacing(action_build_slides),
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
    except NotPublic as e:  # said as it is, without the name of an error in front
        res = {"error": str(e)}
    except Exception as e:
        res = {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps(res, ensure_ascii=False), flush=True)
    # A source that still hangs must not hold the finished answer back.
    os._exit(0)


if __name__ == "__main__":
    main()
