'use strict'
// Faults that people reported, each checked in more forms than the reported one.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), app = (f) => require(path.join(root, 'app', f))
const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-reported-')), at = (...p) => path.join(dir, ...p)
const put = (f, s) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), s) }
const py = (code) => execFileSync(path.join(root, 'runtime', 'python', process.platform === 'win32' ? 'python.exe' : 'python3'), ['-B', '-c', code], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
let checks = 0
const ok = (v, why) => { checks++; assert.ok(v, why) }

async function documents() {
  const { docAnalytics, planTracker } = app('pro-workbench.cjs'), doc = (a) => docAnalytics(a, dir)
  put('grants.json', JSON.stringify([{ org: 'A', sum: 10 }, { org: 'B', sum: 5 }]))
  put('Q3 sales-2026.csv', 'region,qty\nnorth,3\nsouth,4\n')
  put('sub/plain.csv', 'x\n1\n2\n')
  // A file is a table under its own name, whether it was given or lies in the folder.
  const sql = await Promise.all([
    doc({ action: 'sql_query', path: 'grants.json', sql: 'SELECT sum("sum") AS t FROM grants' }),
    doc({ action: 'sql_query', sql: 'SELECT sum(qty) AS t FROM q3_sales_2026' }),
    doc({ action: 'sql_query', file: 'sub/plain.csv', sql: 'SELECT sum(x) AS t FROM data' }),
    doc({ action: 'sql_query', sql: 'SELECT count(*) AS t FROM grants g JOIN q3_sales_2026 s ON true' }),
    doc({ action: 'sql_query', sql: "SELECT sum(qty) AS t FROM 'Q3 sales-2026.csv'" }),
    doc({ action: 'sql_query', sql: 'SELECT * FROM nowhere' }),
  ])
  assert.deepEqual(sql.slice(0, 5).map((r) => Number(r.rows?.[0]?.t)), [15, 7, 3, 4, 7], JSON.stringify(sql)); checks++
  ok(/no table nowhere/.test(sql[5].error) && /grants\.json/.test(sql[5].error), sql[5].error)
  // The source under every usual name, and never a dot as the name of a file.
  put('note.md', '# Plan\n\nText of the plan.\n')
  const made = await Promise.all([['path', 'output_path'], ['sourcePath', 'destination'], ['source', 'output'], ['file', 'path'], ['input_path', 'out']].map(async ([a, b], i) => [await doc({ action: 'convert_doc', [a]: 'note.md', [b]: `n${i}.docx` }), fs.existsSync(at(`n${i}.docx`))]))
  ok(made.every((x) => x[1] && !x[0].error), JSON.stringify(made))
  for (const key of ['path', 'sourcePath', 'document', 'filename']) { const r = await doc({ action: 'extract_doc', [key]: 'n0.docx' }); ok(/Text of the plan/.test(JSON.stringify(r)), key + JSON.stringify(r)) }
  for (const action of ['extract_doc', 'convert_doc']) { const r = await doc({ action }); ok(/Give its path as file/.test(r.error), r.error) }
  // Plans in the words that models use.
  const plan = (a) => planTracker(a, at('plans.db'))
  ok(plan({ op: 'create', title: 'Move', tasks: ['Pack', { name: 'Drive' }, 'Unpack boxes'] }).steps.length === 3, 'title and tasks')
  ok(plan({ op: 'done', title: 'pack' }).seq === 1, 'a whole title wins over a part of another')
  ok(plan({ op: 'complete_step', plan: 'Move', id: 2 }).updated, 'id')
  ok(plan({ op: 'update', task: 'boxes', status: 'completed' }).seq === 3, 'words of a step')
  ok(plan({ op: 'status' }).done === 3, 'all three are done')
  const wrong = plan({ op: 'update_step', plan: 'Move', step: 9 })
  ok(/no step of plan/.test(wrong.error) && /1 Pack/.test(wrong.error), 'a wrong step names the real ones')
  ok(/"Move"/.test(plan({ op: 'add_step', plan: 'Trip', task: 'Book' }).error), 'a wrong plan names the real ones')
  ok(plan({ op: 'add_step', plan: 'Move', task: 'Rest' }).seq === 4, 'task as the title of a new step')
  planTracker({ op: 'list' }, ':memory:')
}
const run = (code) => JSON.parse(py(`import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))}); import fc_pro\n${code}`))
async function web() {
  // The network is played by a small stand in, so this holds without internet.
  const wiki = run(`
PAGES = {"Jaguar": {"title": "Jaguar", "extract": "The jaguar is a large cat and the only living member of the genus Panthera in the Americas.", "type": "standard"},
  "Jaguaricatu River": {"title": "Jaguaricatu River", "extract": "The Jaguaricatu River is a river in Brazil with a big fall.", "type": "standard"}, "Jaguar Cars": {"title": "Jaguar Cars", "extract": "Jaguar Cars is the maker of a big car, with a cat as its sign.", "type": "standard"},
  "Apple Inc.": {"title": "Apple Inc.", "extract": "Apple Inc. is an American technology company.", "type": "standard"}, "Apple": {"title": "Apple", "extract": "An apple is a round, edible fruit.", "type": "standard"},
  "The World Is Not Enough": {"title": "The World Is Not Enough", "extract": "The World Is Not Enough is a spy film in the James Bond series.", "type": "standard"}, "The World Is Flat": {"title": "The World Is Flat", "extract": "The World Is Flat is a book.", "type": "standard"}}
def get(url, **k):
    import urllib.parse as u
    if "/page/summary/" in url:
        t = u.unquote(url.rsplit("/", 1)[1]).replace("_", " ")
        return (200, {}, json.dumps(PAGES[t]).encode()) if t in PAGES else (404, {}, b"")
    if "opensearch" in url: return 200, {}, b'["x", ["Jaguaricatu River", "Jaguar Cars"], [], []]' if "big" in url and "onca" not in url else b'["x", [], [], []]'
    if "Apple" in url: return 200, {}, b'{"query": {"search": [{"title": "Apple Inc."}]}}'
    if "World" in url: return 200, {}, json.dumps({"query": {"search": [{"title": "The World Is Not Enough"}] if "Enough" in url else [{"title": "The World Is Flat"}]}}).encode()
    return 200, {}, json.dumps({"query": {"search": [{"title": "Jaguar"}] if "Panthera" in url else []}}).encode()
fc_pro._http_get = get
print(json.dumps([fc_pro.action_wiki_summary({"query": "Jaguar Panthera onca big cat"}), fc_pro.action_wiki_summary({"query": "qzx nothing"}), fc_pro.action_wiki_summary({"query": "jaguar big cat"}), fc_pro.action_wiki_summary({"query": "Jaguar the big cat (not the car brand)"}), fc_pro.action_wiki_summary({"query": "Apple company CEO"}), fc_pro.action_wiki_summary({"query": "The World Is Not Enough James Bond film"})]))`)
  // Issue 39: a river and a car maker came first, because their names begin the same way.
  ok(wiki[2].title === 'Jaguar' && wiki[3].title === 'Jaguar', JSON.stringify(wiki.slice(2)))
  ok(wiki[4].title === 'Apple Inc.' && wiki[5].title === 'The World Is Not Enough', JSON.stringify(wiki.slice(4)))
  ok(wiki[0].title === 'Jaguar' && wiki[0].searchedFor, JSON.stringify(wiki))
  ok(/no article/.test(wiki[1].error), JSON.stringify(wiki))
  // 170: spaces between the words let arXiv answer with papers on any one of them, and papers of a journal were given as arXiv papers.
  const papers = run(`
import urllib.parse
asked, busy = [], False
def entry(i, title): return f"<entry><id>http://arxiv.org/abs/{i}</id><title>{title}</title><summary>s</summary><published>2024-01-02</published><author><name>A</name></author></entry>"
def work(title, doi, arxiv=None): return {"id": "W1", "display_name": title, "publication_date": "2018-03-30", "doi": doi, "cited_by_count": 7, "locations": [{"landing_page_url": "http://arxiv.org/abs/" + arxiv}] if arxiv else []}
def get(url, **k):
    q = {a: b[0] for a, b in urllib.parse.parse_qs(url.split("?", 1)[1]).items()}
    asked.append(q)
    if "export.arxiv" in url:
        if busy: return 429, {}, b"Rate exceeded."
        return 200, {}, ('<feed xmlns="http://www.w3.org/2005/Atom">' + entry("2404.18021v2", "CRISPR agents for gene editing") + "</feed>").encode()
    on = [work("CRISPR agents for gene editing", "https://doi.org/10.1/a", "2404.18021"), work("Gene editing with CRISPR guides", "https://doi.org/10.48550/arxiv.2305.06769")]
    return 200, {}, json.dumps({"results": on if "locations.source" in q.get("filter", "") or q.get("filter", "").startswith("doi:") else [work("CRISPR Gene Editing in the Kidney", "https://doi.org/10.1053/k")]}).encode()
fc_pro._http_get = get
find = lambda q: fc_pro.action_arxiv_search({"query": q, "limit": 2})
out = {"both": find("Find two real arXiv papers on CRISPR gene editing")}
busy = True
out["busy"], out["id"], out["title"] = find("CRISPR gene editing"), find("arXiv:2404.18021v2"), find("CRISPR Gene Editing in the Kidney")
print(json.dumps({**out, "asked": asked}))`)
  const first = papers.asked.find((q) => q.search_query)?.search_query
  ok(/^all:CRISPR AND all:gene AND all:editing\b/.test(first), 'arXiv has to hold every word: ' + first)
  ok(papers.both.papers.filter((p) => p.source === 'arXiv').length === 2 && papers.both.papers[0].url.includes('arxiv.org/abs/2404.18021') && papers.both.papers[0].citedBy === 7, 'the papers on arXiv come first, each once: ' + JSON.stringify(papers.both))
  ok(papers.both.papers.at(-1).source === 'journal, not on arXiv' && /2 of these 3 are on arXiv/.test(papers.both.note), 'the others are named as what they are')
  ok(papers.busy.papers.slice(0, 2).every((p) => p.url.startsWith('https://arxiv.org/abs/')), 'arXiv is busy and its papers are found all the same: ' + JSON.stringify(papers.busy))
  ok(papers.asked.some((q) => q.filter === 'doi:https://doi.org/10.48550/arxiv.2404.18021'), 'a number of arXiv is looked up as one')
  ok(papers.title.papers[0].title === 'CRISPR Gene Editing in the Kidney', 'a full title comes first, wherever it stands')
  const page = run(`
html = "<html><head><title>T</title></head><body><header><h1>Prices 2026</h1></header><main><section><h2>Plan <b>Pro</b></h2><p>" + "It costs 20 a month and holds all functions of the app for one person. " * 6 + "</p></section></main></body></html>"
fc_pro._http_get = lambda url, **k: (200, {"Content-Type": "text/html"}, html.encode())
print(json.dumps(fc_pro.action_fetch_url({"url": "https://example.com"})))`)
  ok(['Prices 2026', 'Plan Pro'].every((h) => JSON.stringify([page.headings, page.text]).includes(h)), JSON.stringify(page))
}
// research_web reads the public web. An address on this PC or in the home network is not opened, however it is written
// and wherever a redirect leads, and the answer names the tool that is meant for it. Public pages are read as before.
async function publicWeb() {
  // As the app calls it. The listener is a page of this PC, and it must never be asked.
  const { researchWeb, docAnalytics } = app('pro-workbench.cjs'), came = [], mine = require('node:http').createServer((q, r) => { came.push(q.url); r.end('<p>A page of this PC.</p>') }), port = await app('ports.cjs').listen(mine)
  // The name of a patient stays out of a search, and one that holds nothing else is not sent at all. Stopped at once, so nothing is sent.
  for (const [query, ask, want] of [['metformin dose Anna Schulz', 'the metformin dose for my patient Anna Schulz', /^{"error":"[^"]*abort/i], ['Anna Schulz', 'the dose for my patient Anna Schulz', /only the name of a private person/], ['metformin dose', 'metformin?', /^{"error":"[^"]*abort/i]]) { const r = JSON.stringify(await researchWeb({ action: 'web_search', query }, dir, AbortSignal.abort(), ask)); ok(want.test(r), query + ' ' + r) }
  for (const host of ['127.0.0.1', 'localhost']) { const r = await researchWeb({ action: 'fetch_url', url: `http://${host}:${port}/` }, dir); ok(/^research_web reads the public web only/.test(r.error) && /web_browser/.test(r.error), host + ' ' + JSON.stringify(r)) }
  // A query of doc_analytics works on files. It fetches no address and takes nothing from one, and it changes no setting, since one of them says
  // through which address DuckDB fetches for itself. HTTP_PROXY leads such a fetch to the listener, so these rows ask nobody else whatever the code under test does.
  const here = `http://127.0.0.1:${port}`, was = process.env.HTTP_PROXY
  process.env.HTTP_PROXY = `127.0.0.1:${port}`
  for (const sql of [`INSTALL fc_check FROM '${here}'`, `SELECT * FROM read_text('${here}/x')`, `SET http_proxy = '127.0.0.1:${port}'; SELECT 1 AS one`]) { const r = await docAnalytics({ action: 'sql_query', sql }, dir); ok(r.error && !came.length, sql + ' -> ' + JSON.stringify(r)) }
  // Nor does a query fetch an add-on of DuckDB: not by using something that lives in one, and not by saying INSTALL, LOAD or UPDATE EXTENSIONS,
  // also where the statement sits inside another one or comes from a file.
  put('imp/schema.sql', 'INSTALL httpfs;'); put('imp/load.sql', '')
  // The folder of the user is led to the test folder, so a fetch that the code under test makes after all leaves nothing in the real one.
  const home = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME }
  process.env.USERPROFILE = process.env.HOME = dir
  for (const sql of [`ATTACH '${here}/x.duckdb' AS far`, "SELECT * FROM sqlite_scan('x.db', 't')", "SELECT '10.0.0.1'::INET AS a", "SELECT text(1234.5, '0.00') AS t", 'INSTALL httpfs', 'EXPLAIN ANALYZE INSTALL httpfs', `IMPORT DATABASE '${at('imp').replace(/\\/g, '/')}'`, 'SELECT 1 AS one; FORCE INSTALL fc_check FROM community', '/* a */ LOAD httpfs', 'UPDATE EXTENSIONS', 'SELECT 1 AS one; UPDATE EXTENSIONS', "SET threads = 2; SET autoinstall_known_extensions = true; SELECT * FROM sqlite_scan('x.db', 't')", "SET threads = 2 /* and */; SET extension_directory = 'C:/x'; SELECT 1 AS one"]) { const r = await docAnalytics({ action: 'sql_query', sql }, dir); ok(r.error && !came.length, sql + ' -> ' + JSON.stringify(r) + ' asked: ' + came) }
  ok(!fs.existsSync(at('.duckdb')), 'an add-on was written into the folder of the user')
  // The place where DuckDB would keep an add-on is not among the places a query may touch, so no query can make it. (Not Windows: every place is allowed.)
  const place = (await docAnalytics({ action: 'sql_query', sql: "SELECT current_setting('extension_directory') AS place" }, dir)).rows?.[0]?.place
  const kept = await docAnalytics({ action: 'sql_query', sql: `COPY (SELECT 1 AS a) TO '${place}/x.csv'` }, dir)
  ok(place && (process.platform !== 'win32' || /disabled by configuration/.test(kept.error)), place + ' -> ' + JSON.stringify(kept))
  // What reaches nothing outside the query may still be set at its start, as people and models write it.
  for (const [sql, h] of [["SET TimeZone = 'Asia/Kolkata'; SET threads = 2; SELECT extract(hour FROM TIMESTAMPTZ '2026-01-01 00:00:00+00') AS h", 5], ["SET TIME ZONE 'UTC';\nPRAGMA threads=2; -- note\nSELECT extract(hour FROM TIMESTAMPTZ '2026-01-01 07:00:00+00') AS h", 7]]) { const r = await docAnalytics({ action: 'sql_query', sql }, dir); ok(r.rows?.[0]?.h === h, sql + ' -> ' + JSON.stringify(r)) }
  for (const [k, v] of Object.entries(home)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  if (was === undefined) delete process.env.HTTP_PROXY; else process.env.HTTP_PROXY = was
  mine.close(); ok(!came.length, 'a page of this PC was asked for ' + came)
  // The rest runs on a stand in: 8.8.8.8 means "a site of the public web" and is played by a listener of this PC. Names are
  // answered by the test, and no other address is dialled for real, so nothing leaves this PC whatever the code under test does.
  const net = (proxy) => run(`
import os, socket, socketserver, threading, ipaddress, http.server
WEB, PROXY = "8.8.8.8", ${proxy ? 'True' : 'False'}
PAGE = "<html><head><title>News</title></head><body><p>" + "The public page says that the fee is 25. " * 8 + "</p></body></html>"
seen, port, asked, dialled = {}, {}, [], []
def listen(name, answer):
    class Site(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen[name].append(self.path if self.command == "GET" else self.command + " " + self.path)
            status, head, body = answer(self)
            self.send_response(status)
            for k, v in {"Content-Type": "text/html", **head}.items(): self.send_header(k, v)
            self.end_headers(); self.wfile.write(body.encode())
        do_CONNECT = do_GET
        def log_message(self, *a): pass
    seen[name], s = [], socketserver.TCPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    port[name] = s.server_address[1]
def web(q):
    kind, _, n = q.path.strip("/").partition("/")
    to = {"moved": f"http://www.news.test:{port['web']}/page", "to-home": f"http://127.0.0.1:{port['home']}/secret", "to-name": f"http://localhost:{port['home']}/secret", "to-ftp": f"ftp://127.0.0.1:{port['home']}/secret"}.get(kind)
    if n.isdigit() and int(n) < 7: to = f"/{kind}/{int(n) + 1}"
    if to: return 302, {"Location": to}, ""
    if kind == "picky" and "Mozilla" not in q.headers["User-Agent"]: return 403, {}, "no"
    return (200, {"Content-Type": "application/json"}, '{"fee": 25}') if kind == "data" else (200, {}, PAGE)
listen("web", web); listen("home", lambda q: (200, {}, "<p>SECRET of this PC</p>"))
def proxy(q):
    to = {"to-home": f"http://localhost:{port['home']}/secret", "to-ftp": f"ftp://{WEB}/file", "to-six": "https://fd00::1:8443/x"}.get(q.path.rsplit("/", 1)[-1])
    return (302, {"Location": to}, "") if to else (200, {}, "<p>" + "Through the proxy. " * 20 + "</p>")
listen("proxy", proxy)
# 127.0.0.1 in other spellings. One kind of resolver reads them whenever it is asked, another only when it is asked for a number
# and never with a dot at the end. The first kind is played without a proxy, the second with one.
ODD = ("2130706433", "0x7f.0.0.1", "0177.0.0.1", "127.1")
# HERE stands for a public address that this PC itself has. BACK is a name that not every reader ends at the same place,
# 127.0.0.257 a number that this PC does not read as one, 0127.0.0.1 one that not every reader counts alike. SIX is an IPv6 address
# without its brackets and PORT a name with more than a port behind it, which not every reader splits alike. TEXT has words where
# the name belongs. None of them is opened, and none is for a proxy to make sense of.
HERE, BACK, SIX, PORT, TEXT = "9.9.9.9", "127.0.0.1" + chr(92) + ".news.test", "fd00::1", "news.test:80%40127.0.0.1", "NOTE%0Afor%20the%20reader"
# With IPv6 the devices of a home have public addresses. MINE is the one that this PC has here, and NEAR a device beside it in
# the same network, a printer or the router: it is the home network all the same.
MINE, NEAR = "2620:fe::fe", "2620:fe::9"
NAMES = {"news.test": [WEB], "www.news.test": [WEB], "printer.home.test": ["192.168.1.20"], "both.test": [WEB, "10.0.0.5"], "127.0.0.1.": [] if PROXY else ["127.0.0.1"], "127.0.0.257": [], BACK: [WEB], socket.gethostname(): [MINE]}
look, dial = socket.getaddrinfo, socket.socket.connect
def lookup(host, port, family=0, type=0, proto=0, flags=0):
    number = flags & socket.AI_NUMERICHOST
    if host == "turning.test" and not number: asked.append(host)
    if host in ODD: ips = ["127.0.0.1"] if number or not PROXY else []
    elif host == "turning.test": ips = [] if number else [WEB if len(asked) == 1 else "127.0.0.1"]
    elif host in NAMES: ips = [] if number else NAMES[host]
    else: return look(host, port, family, type, proto, flags if str(host).lower() == "localhost" else flags | socket.AI_NUMERICHOST)
    if not ips: raise socket.gaierror(11001, "getaddrinfo failed")
    return [a for ip in ips for a in look(ip, port, family, type, proto, flags | socket.AI_NUMERICHOST)]
def connect(self, address):
    dialled.append(address[0])
    if address[0] != WEB and not ipaddress.ip_address(address[0]).is_loopback: raise OSError(address[0] + " is not dialled in a test")
    return dial(self, ("127.0.0.1", address[1]) if address[0] == WEB else address)
taken = []  # 179: a program that takes a port makes the Windows Firewall ask the person
def bind(self, address): ipaddress.ip_address(address[0]).is_loopback or taken.append(address)  # urllib3 tries ::1 when it is loaded, which no firewall asks about
socket.getaddrinfo, socket.socket.connect, socket.socket.bind = lookup, connect, bind
mine = fc_pro._mine()
fc_pro._mine = lambda: mine | {ipaddress.ip_address(HERE)}
def said(url):
    try: return fc_pro._http_get(url, timeout=3)[2].decode()
    except Exception as e: return "not read: " + str(e)
w, h = port["web"], port["home"]
if PROXY:
    os.environ.pop("NO_PROXY", None); os.environ["HTTP_PROXY"] = os.environ["HTTPS_PROXY"] = os.environ["FTP_PROXY"] = f"http://127.0.0.1:{port['proxy']}"
    out = {"page": said(f"http://{WEB}/page"), "unknown": said("http://only-the-proxy-knows.test/page"), "long": said("http://[2606:4700:4700:0:0:0:0:1111]/page"), "part": said(f"http://{WEB}#@127.0.0.1:{h}/x"), "ftp": said(f"http://{WEB}/to-ftp")}
    out["no"] = {u: said(u) for u in [f"http://{x}:{h}/x" for x in ("127.0.0.1", "localhost", "%31%32%37.0.0.1", f"[{SIX}]", HERE, f"[{NEAR}]")] + ["http://printer.home.test/x", f"http://{WEB}/to-home"]}
    out["odd"] = {u: said(u) for u in [f"http://{x}:{h}/x" for x in ("127.0.0.1.", *ODD, "127.0.0.257", "0127.0.0.1", "[fe80::1%25eth0]", BACK, SIX, PORT, TEXT)] + [f"http://{SIX}/x", f"https://{SIX}:8443/x", "http://news.test:x/y", f"http://{WEB}/to-six"]}
else:
    os.environ["NO_PROXY"] = "*"
    read = lambda path, host=WEB: fc_pro.action_fetch_url({"url": f"http://{host}:{w}/{path}"})
    out = {"page": read("page"), "moved": read("moved", "news.test"), "picky": read("picky"), "data": read("data"), "seven": said(f"http://{WEB}:{w}/seven/0"), "mail": said(f"http://news.test:{w}?mail=someone@example.test"), "ftp": said(f"http://{WEB}:{w}/to-ftp"), "turning": said(f"http://turning.test:{w}/page")}
    hosts = "127.0.0.1 localhost LOCALHOST [::1] 0.0.0.0 [::] %31%32%37.0.0.1 10.0.0.5 172.16.0.1 192.168.1.1 169.254.169.254 100.64.0.1 224.0.0.1 240.0.0.1 [fe80::1] [fc00::1] [fec0::1] [ff02::1] [::ffff:127.0.0.1] [::ffff:192.168.1.1] [::127.0.0.1] [64:ff9b::7f00:1] [2002:7f00:1::1] printer.home.test both.test " + HERE + " [" + NEAR + "]"
    out["no"] = {u: said(u) for u in [f"http://{x}:{h}/secret" for x in hosts.split()] + [f"http://{WEB}:{w}/to-home", f"http://{WEB}:{w}/to-name", f"http://{WEB}:{w}/to-home/1"]}
    out["odd"] = {u: said(u) for u in [f"http://{x}:{h}/secret" for x in ("", "127.0.0.1.", *ODD, "user:pw@" + WEB, SIX, PORT, "news.test:x")]}
    out["dialled"] = sorted(set(dialled))
    out["yes"] = {x: said(f"http://{x}:{h}/") for x in ("[2606:4700:4700::1111]", "[2606:4700:4700:0:0:0:0:1111]", "[::ffff:8.8.8.8]", "[64:ff9b::808:808]", "198.18.0.1")}
print(json.dumps({**out, "seen": seen, "turned": len(asked), "taken": taken, "mine": [str(a) for a in mine]}))`)
  const fee = /fee is 25/, d = net(false)
  ok(!d.taken.length, '179: no port is taken to look at an address: ' + d.taken)
  ok(d.mine.includes('127.0.0.1') && Object.values(os.networkInterfaces()).flat().every((a) => d.mine.includes(a.address.split('%')[0])), '179: the addresses of this PC are read from Windows: ' + d.mine.length)
  ok(d.page.status === 200 && fee.test(d.page.text) && d.page.title === 'News', 'a public page: ' + JSON.stringify(d.page)); ok(fee.test(d.moved.text), 'moved to www: ' + JSON.stringify(d.moved))
  ok(d.picky.status === 200 && fee.test(d.picky.text), 'a page that wants a browser: ' + JSON.stringify(d.picky)); ok(d.data.text === '{"fee": 25}', 'JSON: ' + JSON.stringify(d.data))
  // A long row of redirects between public pages arrives as it did, and an @ behind the ? is no name and password.
  ok(fee.test(d.seven) && d.seen.web.includes('/seven/7'), 'seven redirects arrive: ' + d.seven); ok(fee.test(d.mail), 'an @ in the question part: ' + d.mail)
  for (const [url, said] of Object.entries(d.no)) ok(/^not read: research_web reads the public web only.*web_browser/.test(said), url + ' -> ' + said)
  // An address without a site in it, or with one that not everybody reads alike, is not opened.
  for (const [url, said] of Object.entries(d.odd)) ok(/^not read: This address is not opened/.test(said), url + ' -> ' + said)
  ok(/unknown url type/.test(d.ftp), 'only http and https are followed: ' + d.ftp)
  ok(!d.seen.home.length && d.dialled.join() === '8.8.8.8', 'only the public web was dialled, not ' + d.dialled + ', and this PC was asked for ' + d.seen.home)
  // A name is looked up once, and the address that was checked is the one that is dialled.
  ok(fee.test(d.turning) && d.turned === 1, 'looked up ' + d.turned + ' times: ' + d.turning)
  // Public addresses in other forms stay open: IPv6 in any usual spelling, an IPv4 address inside an IPv6 one, and the addresses a tunnel hands out.
  for (const [host, said] of Object.entries(d.yes)) ok(/is not dialled in a test/.test(said), host + ' -> ' + said)
  // Behind a proxy pages are read as before, also one whose name only the proxy knows. The proxy is not asked for an address of this PC,
  // nor for one that it could read in another way than this PC does, nor for anything but http and https.
  const p = net(true)
  ok([p.page, p.unknown, p.long, p.part].every((s) => /Through the proxy/.test(s)), JSON.stringify(p))
  for (const [url, said] of Object.entries(p.no)) ok(/^not read: research_web reads the public web only.*web_browser/.test(said), 'proxy: ' + url + ' -> ' + said)
  // The answer to such an address carries nothing of it.
  for (const [url, said] of Object.entries(p.odd)) ok(/^not read: This address is not opened/.test(said) && !/note/i.test(said), 'proxy: ' + url + ' -> ' + said)
  ok(/unknown url type/.test(p.ftp), 'proxy: only http and https are followed: ' + p.ftp)
  // What the proxy is asked for is the address that was judged, in its usual spelling and with nothing behind a #.
  ok(!p.seen.home.length && p.seen.proxy.join() === 'http://8.8.8.8/page,http://only-the-proxy-knows.test/page,http://[2606:4700:4700::1111]/page,http://8.8.8.8/,http://8.8.8.8/to-ftp,http://8.8.8.8/to-home,http://8.8.8.8/to-six', 'the proxy was asked for ' + p.seen.proxy)
}
// The map of a project names methods as well, in every language that it knows.
function map() {
  const { buildRepoMap } = app('harness-intel.cjs')
  const code = {
    'a.py': 'class Shop(Base):\n    rate = 2\n\n    @property\n    def total(self):\n        def inner():\n            pass\n        return 1\n\n    async def pay(self,\n                  a):\n        pass\n\ndef main():\n    pass\n',
    'b.ts': 'export class Cart<T> {\n  constructor(x: number) {\n    if (x) {\n    }\n  }\n  async add(item: T): Promise<void> {\n    for (const a of b) {\n    }\n  }\n}\nexport const run = async (a: string) => {\n}\nconst n = (1 + 2) * 3\n',
    'c.rs': 'pub struct P { x: i32 }\nimpl<T> Draw for P {\n    pub fn draw(&self) {\n    }\n}\n',
    'D.cs': 'namespace A\n{\n    public class Bill\n    {\n        public async Task<List<int>> Load(string s)\n        {\n            Run(s);\n            return new List<int>();\n        }\n    }\n}\n',
    'E.java': 'public class E {\n    @Override\n    public String name() {\n        return foo(1);\n    }\n}\n',
  }
  for (const [f, s] of Object.entries(code)) put('map/' + f, s)
  const names = Object.fromEntries(buildRepoMap(at('map')).map.split('\n').map((l) => [l.split(' ')[0], (l.split(' -> ')[1] || '').replace(/:\d+/g, '')]))
  assert.deepEqual(names, { 'a.py': 'Shop, Shop.total, Shop.pay, main', 'b.ts': 'Cart, Cart.constructor, Cart.add, run', 'c.rs': 'P, P.draw', 'D.cs': 'Bill, Bill.Load', 'E.java': 'E, E.name' }); checks++
}
// After a change only the program or page that the changed file belongs to is shown.
function shown() {
  const whole = app('whole-project.cjs'), tools = [{ function: { name: 'run_app' } }, { function: { name: 'web_browser' } }]
  const home = at('web'), after = (...files) => {
    const m = [{ role: 'user', content: 'fix it' }]
    files.forEach((f, i) => m.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name: 'edit', arguments: JSON.stringify({ file_path: f }) } }] }, { role: 'tool', tool_call_id: 'c' + i, content: 'ok' }))
    return whole.start({ messages: m, folder: home, turn: {}, tools })?.choices[0].message.tool_calls[0].function.arguments
  }
  put('web/index.html', '<script src="js/main.js"></script><link href="look.css">'); put('web/js/main.js', "import { a } from './part.js'"); put('web/js/part.js', 'export const a = 1'); put('web/look.css', '')
  put('web/calc.py', 'print(1)'); put('web/tools/clean.py', 'print(1)'); put('web/tools/node-sum.js', 'console.log(1)'); put('web/tools/other.css', '')
  put('web/api/app.py', "from flask import Flask\nfrom prices import total\napp = Flask(__name__)\napp.run(port=1)"); put('web/api/prices.py', 'def total(): pass'); put('web/api/report.py', 'print(2)'); put('web/api/test_prices.py', ''); put('web/api/static/site.css', '')
  for (const f of ['calc.py', 'tools/clean.py', 'tools/node-sum.js', 'tools/other.css', 'api/report.py', 'api/test_prices.py']) ok(after(f) === undefined, f + ' opened ' + after(f))
  for (const f of ['js/main.js', 'js/part.js', 'look.css']) ok(after(f) === '{"folder":"."}', f + ' ' + after(f))
  for (const f of ['api/app.py', 'api/prices.py', 'api/static/site.css']) ok(after(f) === '{"folder":"api"}', f + ' ' + after(f))
  ok(/index\.html/.test(after('calc.py', 'index.html')), 'the page itself was changed')
}
// Nothing in the window calls a function that does not exist.
function menus() {
  const mods = path.join(root, 'runtime', 'harness', 'node_modules'), acorn = require(path.join(mods, 'acorn')), walk = require(path.join(mods, 'acorn-walk'))
  for (const page of fs.readdirSync(path.join(root, 'app')).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(root, 'app', page), 'utf8'), known = new Set(), used = []
    const own = [...html.matchAll(/<script src="((?!vendor\/)[^"]+)"/g)].map((m) => m[1]), lent = [...html.matchAll(/<script src="(vendor\/[^"]+)"/g)].map((m) => { try { return fs.readFileSync(path.join(root, 'app', m[1]), 'utf8') } catch { return '' } }).join('\n')
    const name = (p) => { if (!p) return; if (p.type === 'Identifier') known.add(p.name); else if (p.type === 'ObjectPattern') p.properties.forEach((x) => name(x.value || x.argument)); else if (p.type === 'ArrayPattern') p.elements.forEach(name); else if (p.type === 'AssignmentPattern') name(p.left); else if (p.type === 'RestElement') name(p.argument) }
    for (const f of own) {
      const tree = acorn.parse(fs.readFileSync(path.join(root, 'app', f), 'utf8'), { ecmaVersion: 'latest', sourceType: 'script', allowAwaitOutsideFunction: true })
      const fn = (n) => { name(n.id); n.params.forEach(name) }
      walk.simple(tree, { VariableDeclarator: (n) => name(n.id), FunctionDeclaration: fn, FunctionExpression: fn, ArrowFunctionExpression: fn, ClassDeclaration: (n) => name(n.id), CatchClause: (n) => name(n.param), AssignmentExpression: (n) => { if (n.left.type === 'MemberExpression' && n.left.object.name === 'window') known.add(n.left.property.name); else name(n.left) }, CallExpression: (n) => n.callee.type === 'Identifier' && used.push([n.callee.name, f]) })
    }
    const lost = used.filter(([n]) => !known.has(n) && !(n in globalThis) && !/^(?:requestAnimationFrame|cancelAnimationFrame|addEventListener|removeEventListener|getComputedStyle|matchMedia|confirm|alert|getSelection|requestIdleCallback|scrollTo|open|close|focus|api)$/.test(n) && !new RegExp('\\b' + n.replace(/\$/g, '\\$') + '\\b').test(lent))
    ok(!lost.length, page + ' calls what does not exist: ' + lost.map((x) => x.join(' in ')).join(', '))
  }
}
// Stopping an app finds the one that is meant, says what it did, and the port is free afterwards.
async function stopping() {
  const { Apps, meant } = app('live-app.cjs'), home = at('apps')
  put('apps/site/index.html', '<h1>One</h1>'); put('apps/other/index.html', '<h1>Two</h1>'); put('apps/deep/public/index.html', '<h1>Three</h1>')
  const apps = new Apps({ first: 26000 + (process.pid % 60) * 50, changed: () => {} }), up = (u) => fetch(u, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)
  try {
    const one = await apps.start({ folder: at('apps/site') }), two = await apps.start({ folder: at('apps/other') })
    ok(await up(one.url) && await up(two.url), 'both run')
    let r = await apps.halt(home); ok(!r.stopped.length && r.left.length === 2, 'two run below: neither is guessed')
    r = await apps.halt(at('apps/site')); ok(r.stopped[0] === one.url && r.left.length === 1 && !(await up(one.url)) && (await up(two.url)), 'only the named one')
    r = await apps.halt(home); ok(r.stopped[0] === two.url && !(await up(two.url)), 'the only one below the project folder')
  } finally { apps.close() }
  ok(meant(home, home, 'start the web app inside the site folder') === at('apps/site'), 'the named folder is started')
  ok(meant(home, home, 'compare site and other') === home && meant(home, at('apps/other'), 'start site') === at('apps/other') && meant(home, home, 'start it') === home, 'nothing else is changed')
}
// The clock, however the parts of the question are put together.
function clock() {
  const { answer } = app('clock.cjs')
  for (const s of ['what is the current date and local time right now?', "what's today's date and the exact time", 'current time, date and time zone', 'tell me the day of the week and the date', 'time & date please']) ok(/clock of this PC/.test(answer(s)), s)
  for (const s of ['what date and time format does the report use', 'what is the date and the total in the invoice', 'time and materials']) ok(!answer(s), s)
}
// The same look at the same page ends early, also when only a number in the answer changes.
function circles() {
  const { track, turn } = app('tool-safety.cjs')
  const run = (args, say, name = 'web_browser') => { const s = turn(), m = [{ role: 'user', content: 'open both pages' }]; for (let i = 1; i < 30; i++) { m.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: 'c' + i, content: say(i) }); if (track(s, m)) return i } return 99 }
  ok(run({ action: 'pdf', file: 'a.xlsx' }, (i) => `Saved a.xlsx${i > 1 ? ' ' + i : ''}.pdf (${40 + i} KB) of http://127.0.0.1:1/`) <= 4, 'numbered copies')
  ok(run({ action: 'read', part: 1 }, () => 'South wing 38 psf') === 3, 'the same page read again')
  ok(run({ action: 'click', ref: 3 }, (i) => 'Count ' + i) === 99, 'a click that changes something is work')
}
// A question that needs no person is not shown to one.
function questions() {
  const { needless } = app('wish.cjs'), { unseen, settled } = app('asked-enough.cjs'), { NEEDLESS } = app('file-access.cjs')
  const q = (ask, question, ...options) => needless([{ question, options: options.map((label) => ({ label })) }], { ask })
  ok(q('open summary.xlsx in the browser panel, and tell me which region missed its target and by how much', 'Which region missed its target and by how much?'), 'the own question')
  ok(q('open the csv in the browser panel', 'Preview the csv in the browser panel?', 'Preview CSV (Recommended)'), 'one choice')
  ok(q('read lab.csv and tell me the purity of batch C', 'What do you want next?', 'Summarize the file', 'Filter by batch', 'Something else'), 'a menu')
  for (const [ask, question, ...o] of [['delete the old file', 'Which old file should I delete?', 'a.txt', 'b.txt'], ['make a logo for my shop', 'What colours do you like?'], ['plan my trip', 'Where do you want to go?', 'Rome', 'Oslo'], ['book a table', 'For how many people?', 'Other']]) ok(!q(ask, question, ...o), question)
  // 420: the request ordered a Word file and named no file of its own, and the work stopped at this question.
  const scratch = (ask, kinds = ['.docx']) => needless([{ question: 'Do you have any existing project files, photos from your experiment, or data measurements that I should include in the report? If not, I can create a complete project from scratch.', options: [{ label: 'Create new project from scratch' }, { label: 'Include existing files' }] }], { ask, kinds })
  ok(/begin from scratch[^]*marked place/.test(scratch('I have to do a project. Write a report and submit it as a Word file. Include photos or charts.')) && !scratch('write a report with my photos as a Word file') && !scratch('write a report from the attached notes') && !scratch('what do you think of this?', []), 'nobody has to say that there are no files')
  ok(!needless([{ question: 'Do you have a template that I should use?', options: [{ label: 'Yes' }, { label: 'No' }] }], { ask: 'write a letter as a Word file', kinds: ['.docx'] }), 'another question stays one')
  put('ask/invoices.csv', 'a,b\n1,2\n')
  const m = [{ role: 'user', content: 'profile invoices.csv' }], look = { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'read', arguments: '{"file_path":"invoices.csv"}' } }] }
  ok(unseen(m, 'profile invoices.csv in this folder', at('ask')) && !unseen([...m, look], 'profile invoices.csv in this folder', at('ask')) && !unseen(m, 'profile my invoices', at('ask')), 'first look, then ask')
  ok(settled([...m, look, { role: 'tool', tool_call_id: '1', content: 'Error: ' + NEEDLESS }]), 'not a second time')
}
// Opening a named file in the browser needs no thought, also when more is asked in the same sentence.
async function opening() {
  put('open/sales.xlsx', 'x'); put('open/notes.txt', 'hello'); const truth = app('truth.cjs')
  const first = async (ask) => { const turn = {}, body = { tools: ['read', 'web_browser', 'write'].map((name) => ({ function: { name } })), messages: [{ role: 'system', content: '' }, { role: 'user', content: ask }] }; await truth.prepare({ engine: { json: async () => ({}) }, body, turn, ask, folder: at('open'), mode: 'work', signal: new AbortController().signal, used: 100 }); return turn.truth }
  for (let i = 0; i < 3; i++) { const t = await first('open notes.txt in the browser panel'); ok(t.page?.input.url === at('open/notes.txt'), 'every time') }
  const more = await first('open sales.xlsx in the browser panel so i can look at it, and tell me which region is ahead'); ok(more.page?.input.action === 'open' && /rest of the request/.test(more.note), 'the rest is not forgotten')
  ok(!(await first('read notes.txt and tell me what it says'))?.page, 'reading is reading')
}
// On a roomy device the list of tools and the rules never change inside a chat. On a small one they keep what the job needs.
function steady() {
  const guard = app('task-guard.cjs'), { wanted } = app('wanted-kind.cjs'), names = ['read', 'glob', 'grep', 'ask_user_question', 'run_python', 'write', 'edit', 'run_app', 'web_browser', 'doc_analytics']
  put('steady/base.csv', 'a,b\n1,2\n'); put('steady/kv.md', 'x'); put('steady/kv.csv', 'a\n1\n')
  const go = (how, text, before = []) => { const body = { tools: names.map((name) => ({ function: { name } })), messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: text }, ...before] }, tools = body.tools; const step = guard[how](body, { integrationIntent: { text, crossFiles: true } }, at('steady')); return { body, step, same: body.tools === tools && body.messages[0].content === 'rules' } }
  const read = (f, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'r' + i, function: { name: 'read', arguments: JSON.stringify({ file_path: f }) } }] }, { role: 'tool', tool_call_id: 'r' + i, content: `<path>${at('steady/' + f)}</path>\n<type>file</type>\n<content>\n1: x\n</content>` }]
  for (const s of ['check the records here and tell me who is missing', 'which of the reports here is the newest, look at the files']) { const r = go('steady', s, read('kv.md', 1)); ok(r.same, 'fixed: ' + s); ok(!go('narrow', s, read('kv.md', 1)).same, 'small: ' + s) }
  for (const s of ['read base.csv in this folder and build both forecast.xlsx (with Revenue formula) and forecast_note.md', 'start the Node server inside the portal folder so it previews live in the browser panel, and check what version string is displayed', 'look at the files here and tell me the total of all invoices']) ok(go('narrow', s).body.tools.some((t) => t.function.name === 'run_python'), s)
  const kinds = (s) => wanted(s).map((k) => k.ext[0]).join()
  ok(kinds('read base.csv and build both forecast.xlsx (with Revenue formula) and note.md') === '.xlsx', 'a named file'); ok(kinds('convert data.csv to report.pdf') === '.pdf', 'to')
  for (const s of ['fix the totals in budget.xlsx', 'read a.csv and tell me the sum', 'write an excel formula that adds column A', 'make the chart in sales.xlsx bigger']) ok(!kinds(s), s + ' ' + kinds(s))
}
// Asking again for a tool sends the same list, so the engine reads nothing twice.
async function insisting() {
  const http = require('node:http'), seen = [], { insist } = app('required-call.cjs')
  const server = http.createServer((q, r) => { let s = ''; q.on('data', (d) => (s += d)).on('end', () => { const b = JSON.parse(s); seen.push([q.url, b]); r.end(q.url.endsWith('completions') ? 'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'x', function: { name: 'read', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }) + '\n\n' : '{}') }) })
  await app('ports.cjs').listen(server)
  const url = 'http://127.0.0.1:' + server.address().port, tools = ['read', 'run_python', 'glob'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: { code: { type: 'string' } } } } })), asked = []
  const engine = { url, key: 'k', json: async (p, b) => { asked.push([p, b]); return p === '/apply-template' ? { prompt: 'P' } : { content: '{"tool":"run_python","arguments":{"code":"print(1)"}}', tokens_predicted: 3 } } }
  const r = await insist(engine, { messages: [{ role: 'user', content: 'x' }], tools }, new AbortController().signal, { prefer: 'run_python' }); server.close()
  ok(r.choices[0].message.tool_calls[0].function.name === 'run_python', 'the tool that is meant'); ok(seen[0][1].tools.length === 3 && asked[0][1].tools.length === 3, 'the whole list')
  ok(/run_python/.test(seen[0][1].messages.at(-1).content), 'named in words')
}
// What a script says about a file it just wrote has to be true, or the model "repairs" what is right.
async function slides() {
  const code = `import sys; sys.path.insert(0, r"${root}/runtime/python")
import fc_seen, pptx
from pptx.util import Inches
p = pptx.Presentation(); blank = p.slide_layouts[6]
def box(text):
    s = p.slides.add_slide(blank); s.shapes.add_textbox(Inches(1), Inches(1), Inches(6), Inches(4)).text_frame.text = text
box("Start"); box("Q3 results\\nSales up 4 percent\\nCosts flat"); box("Only a title")
s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = "Plan"; s.placeholders[1].text_frame.text = "One point"
s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = "Two\\nlines"
p.save("deck.pptx"); print(fc_seen.inside("deck.pptx"))`
  put('slides/run.py', code)
  const said = require('node:child_process').execFileSync(path.join(root, 'runtime/python/python.exe'), ['run.py'], { cwd: at('slides'), encoding: 'utf8' })
  ok(/NOTHING but a title on slide 3, 5\)/.test(said), said)
}
// A workbook that is changed in its place is compared with what it was before the job, not before the last step.
async function workbooks() {
  const wrong = app('defects.cjs'), local = app('local-tools.cjs')
  py('import openpyxl\nfrom openpyxl.chart import BarChart, Reference\nw=openpyxl.Workbook(); s=w.active; s.title="Sum"; s.append(["Part","Cost"]); s["A2"]="Steel"; s["B2"]="=Data!B4"; d=w.create_sheet("Data"); [d.append(r) for r in (["Item","Cost"],["a",1],["b",2],["Total","=SUM(B2:B3)"])]; c=BarChart(); c.add_data(Reference(s,min_col=2,min_row=1,max_row=2)); s.add_chart(c,"D2"); w.save("tower.xlsx")')
  const since = Date.now(), old = at('first.bak'), last = at('second.bak'); fs.copyFileSync(at('tower.xlsx'), old)
  py('import pandas as pd\nb=pd.read_excel("tower.xlsx",sheet_name=None)\nwith pd.ExcelWriter("tower.xlsx") as x:\n  [f.to_excel(x,sheet_name=n,index=False) for n,f in b.items()]'); fs.copyFileSync(at('tower.xlsx'), last)
  const look = (asked, twin = old) => wrong.defects(at('tower.xlsx'), { twin, asked }).join('; ')
  ok(/no formulas, the original has 2/.test(look('change the cost of a to 5')) && /no charts, the original has 1/.test(look('change the cost of a to 5')) && look('change it').includes(old), look('change the cost of a to 5'))
  ok(!/formulas/.test(look('replace all formulas with values and remove the chart')) && !/chart/.test(look('replace all formulas with values and remove the chart')), 'wanted')
  // Starting again from the kept file works as the note says, chart included.
  py(`import openpyxl\nw=openpyxl.load_workbook(open(r"${old}","rb")); w["Data"]["B2"]=5; w.save("tower.xlsx")`); ok(!look('change it'), look('change it'))
  const was = local.keptBefore; try { local.keptBefore = (f, t) => (t === since && f === at('tower.xlsx') ? old : ''); ok(wrong.twin(at('tower.xlsx'), 'update tower.xlsx in place', dir, since) === old && !wrong.twin(at('tower.xlsx'), 'x', dir), 'since the job began') } finally { local.keptBefore = was }
  const home = process.env.DSH_HOME; process.env.DSH_HOME = at('home')
  try {
    for (const [i, t] of [-60000, 1000, 5000].entries()) { put(`home/temp/undo/commands/${i}.bak`, 'x'); fs.appendFileSync(at('home/temp/undo/commands/list.jsonl'), JSON.stringify({ ts: new Date(since + t).toISOString(), file: at('tower.xlsx'), backupFile: at(`home/temp/undo/commands/${i}.bak`), existed: true }) + '\n') }
    ok(path.basename(local.keptBefore(at('tower.xlsx'), since)) === '1.bak' && !local.keptBefore(at('other.xlsx'), since), 'the oldest copy of this job')
  } finally { if (home === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = home }
}
// "Done" about an Office file that nobody touched.
function untouched() {
  const final = app('final-check.cjs')
  for (const f of ['msa_template.docx', 'plan b.xlsx', 'deck.pptx', 'rates.xlsx']) { put('paper/' + f, 'PK'); fs.utimesSync(at('paper/' + f), 1e9, 1e9) }
  const look = (ask, facts, turn = { at: Date.now() - 5000 }, how = 'question') => final[how]([{ role: 'user', content: ask }, { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'run_python', arguments: '{"code":"x"}' } }] }, { role: 'tool', tool_call_id: '1', content: JSON.stringify({ exitCode: 0, stdout: 'Done', ...(facts && { fileChanges: facts }) }) }], at('paper'), turn)
  const a = look('edit the existing msa_template.docx file in place: change the cap from $250,000 to $400,000', ['created msa_template_edited.docx (0 words)'])
  ok(/^No file was changed/.test(a) && /msa_template_edited\.docx instead/.test(a), a)
  ok(/plan b\.xlsx/.test(look('please update the totals in plan b.xlsx')), 'a name with a space'); ok(/deck\.pptx/.test(look('add a slide about costs to deck.pptx')), 'slides')
  for (const [ask, facts] of [['summarize msa_template.docx', null], ['how can I change the logo in deck.pptx', null], ['add the numbers of rates.xlsx to notes.md', ['changed notes.md']], ['read rates.xlsx and write out.csv with the sums added', ['created out.csv']], ['do not change deck.pptx, only tell me the title', null]]) ok(!/^No file was changed in this turn that/.test(look(ask, facts)), ask)
  // Looking does not use up the reminder.
  const turn = { at: Date.now() - 5000 }; ok(look('update deck.pptx with the new date', null, turn, 'peek') && look('update deck.pptx with the new date', null, turn) && !look('update deck.pptx with the new date', null, turn), 'told once, looked at as often as needed')
  fs.utimesSync(at('paper/deck.pptx'), new Date(), new Date()); ok(!look('update deck.pptx from rates.xlsx', ['changed deck.pptx']), 'the source stays as it is')
}
// A script that brings nothing new for the second time is a loop, whatever its report calls the files. The answer after it is checked too.
async function repeating() {
  const { stuck } = app('file-feedback.cjs'), { gate } = app('tool-gate.cjs')
  const call = (id) => ({ id, type: 'function', function: { name: 'run_python', arguments: '{"code":"make()"}' } })
  const run = (id, word) => [{ role: 'assistant', content: '', tool_calls: [call(id)] }, { role: 'tool', tool_call_id: id, content: JSON.stringify({ exitCode: 0, durationMs: Number(id) * 7, stdout: 'Records: 0', fileChanges: [`${word} sum.xlsx (sheet "S", 1 rows: a)`] }) }]
  const ask = { role: 'user', content: 'reconcile the ledger' }
  ok(!stuck([ask, ...run('1', 'created')], call('2')) && stuck([ask, ...run('1', 'created'), ...run('2', 'changed')], call('3')), 'created, changed is twice the same')
  const tools = [{ type: 'function', function: { name: 'run_python', parameters: { type: 'object', properties: { code: { type: 'string' } } } } }], pack = (x) => Buffer.from('data: ' + JSON.stringify(x) + '\n\n')
  const answer = async (guard) => { let out = ''; const input = [pack({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...call('9') }] }, finish_reason: null }] }), pack({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }), Buffer.from('data: [DONE]\n\n')]
    for await (const x of gate(input, { tools, current: () => true, stalled: (c) => c.function.arguments.includes('make'), permits: () => true, retry: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'All is right, here is the script to run.' } }] }), codeExecGuard: guard, truthVerify: () => ' NOTE' })) out += x
    return out }
  const plain = await answer(async () => null), fixed = await answer(async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'n1', type: 'function', function: { name: 'run_python', arguments: '{"code":"other()"}' } }] } }] }))
  ok(/here is the script/.test(plain) && / NOTE/.test(plain), 'an answer with its check'); ok(/other\(\)/.test(fixed) && !/here is the script/.test(fixed), 'the check can go on with the work')
}
// A port that browsers refuse is passed over, whatever the computer hands out.
async function portsOpen() {
  const http = require('node:http'), { REFUSED, listen, free } = app('ports.cjs')
  for (const p of REFUSED) await assert.rejects(fetch('http://127.0.0.1:' + p), (e) => /bad port/.test(e.cause?.message)), checks++
  // The first number is refused here, so another one has to come.
  const s = http.createServer((q, r) => r.end('yes')); let first; const port = await listen(s, '127.0.0.1', { has: (n) => (first ??= n) === n })
  ok(port !== first && (await (await fetch('http://127.0.0.1:' + port)).text()) === 'yes', 'answers on the next one'); s.close()
  ok(!REFUSED.has(await free()), 'free')
  const { steadyPort, lastStart } = app('portable.cjs'); fs.mkdirSync(at('steady-home')); lastStart(at('steady-home'), { port: 6000 }); const kept = await steadyPort(at('steady-home'))
  ok(kept && kept !== 6000 && (await steadyPort(at('steady-home'))) === kept, 'a bad number is not kept')
}
// A number the person has seen before, or that stood in the edited line already, is no guess. And the calculation goes to the attached file.
function provenNumbers() {
  const { annotate, attached } = app('step-notes.cjs')
  const file = at('board/minutes.md'); put('board/minutes.md', 'Total: 73,918.25\nRent 9,417.33 paid\nRent 5,521.75\n')
  const chat = (before, input, name = 'edit') => [{ role: 'user', content: 'What is the total?' }, { role: 'assistant', content: before }, { role: 'user', content: 'Write it into minutes.md' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'n0', type: 'function', function: { name: 'read', arguments: '{"file_path":"costs.csv"}' } }] }, { role: 'tool', tool_call_id: 'n0', content: '1\titem,cost\n2\trent,311.20\n3\tpower,87.45' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'n1', type: 'function', function: { name, arguments: JSON.stringify({ file_path: file, ...input }) } }] }, { role: 'tool', tool_call_id: 'n1', content: 'The file was updated.' }]
  const note = (...x) => String(annotate(chat(...x), {}, at('board')).at(-1).content)
  ok(!/Not proven/.test(note('It is 73,918.25.', { content: 'Total: 73,918.25' }, 'write')), 'from the last answer')
  ok(!/Not proven/.test(note('Yes.', { old_string: 'Rent 9,417.33 open', new_string: 'Rent 9,417.33 paid' })), 'stood there before')
  ok(/Not proven: 5521.75/.test(note('Yes.', { old_string: 'Rent 9,417.33', new_string: 'Rent 5,521.75' })), 'a new one is still asked about')
  // The check at the end keeps to the same rule.
  const end = (before, input) => { const m = chat(before, input).filter((x) => !/^n0$/.test(x.tool_call_id || x.tool_calls?.[0].id || '')); m[0].content = 'What is the total of the rents?'; m[2].content = 'Put the total into minutes.md'; return String(app('final-check.cjs').question(m, at('board'), { at: 0, defectsAsked: true }, 'Done.')) }
  ok(!/not proven/.test(end('It is 73,918.25.', { old_string: 'Total: 1', new_string: 'Total: 73,918.25' })), 'end: from the last answer')
  ok(/5521.75 were written without/.test(end('Yes.', { old_string: 'Rent 9,417.33', new_string: 'Rent 5,521.75' })), 'end: a new one is asked about')
  ok(attached([{ role: 'user', content: '{"path":"a.csv","readOnlyCopy":"C:\\\\data\\\\a.csv"}' }]).includes('C:/data/a.csv') && !/attached/.test(attached([])), 'the attached file is named')
}
// The Python check is there whatever words ask for it, and stays inside the project.
async function linting() {
  const w = app('work-connectors.cjs'), folder = at('lint')
  put('lint/tool.py', 'import os\nprint(1)\n')
  for (const q of ['lint tool.py', 'fix the bug in tool.py', 'use check_python on every file here']) {
    const tools = [...w.names, 'read', 'write'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } })), body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: q }], tools }
    w.route(body, { integrationIntent: w.intent(q) }, q, []); ok(body.tools.some((t) => t.function.name === 'check_python'), q)
  }
  ok(/F401/.test((await app('desk-tools.cjs').inspect(folder, 'check_python', 'tool.py')).findings), 'finds the unused import')
  await assert.rejects(app('desk-tools.cjs').inspect(folder, 'check_python', '..\\tool.py')); checks++
  const intent = { text: 'is anything wrong in this project', fileTool: '' }
  const act = app('work-actions.cjs').handler({ home: dir, available: () => true, project: () => ({ id: 'p', folder }), confirm: async () => true })
  const use = (file, name = 'check_python') => act({ sid: 's', name, args: { file }, intent, current: () => true })
  for (const file of ['tool.py', './tool.py', at('lint/tool.py')]) ok(/F401/.test((await use(file)).findings), 'runs for ' + file)
  await assert.rejects(use(at('tool.py'))); await assert.rejects(use('tool.py', 'review_skill')); checks += 2
}
// What was said in a chat is found by any of its words, in any order, the last one half typed.
function saidInChat() {
  const file = path.join(root, 'runtime/harness/node_modules/@deepseek-ai/dsh-session-query-sqlite/lib/index.js')
  const words = eval('(' + fs.readFileSync(file, 'utf8').match(/^function quoteFtsData[\s\S]*?^}/m)[0] + ')')
  const db = new (require('node:sqlite').DatabaseSync)(':memory:'); db.exec("CREATE VIRTUAL TABLE t USING fts5(x, tokenize = 'unicode61')")
  db.prepare('INSERT INTO t VALUES (?)').run('Acknowledged, project reference code ORBITAL-QUARTZ-991 received. Größe und "Preis" passen.')
  const hit = (q) => db.prepare('SELECT count(*) n FROM t WHERE t MATCH ?').get(words(q)).n
  for (const q of ['ORBITAL', 'quartz orbit', '991', 'orbital-quartz-991', 'größ', '"preis"', 'code - refer', 'proj']) ok(hit(q) === 1, 'finds ' + q)
  for (const q of ['zebra', 'orbital zebra', 'x OR orbital', 'NOT orbital', '*', '"', '-']) ok(hit(q) === 0, 'does not find ' + q)
  // Instructions that the app adds are stored as messages, but nobody said them.
  const note = (seq, kind, x) => ({ seq, type: 'user/message', data: { source: { kind }, content: x } })
  const seen = new Function('structuredClone', 'createHash', 'buildSessionEventSearchDocuments', 'return ' + fs.readFileSync(file, 'utf8').match(/^function observeSession[\s\S]*?^}/m)[0])(structuredClone, require('node:crypto').createHash, (id, list) => list.map((e) => ({ seq: e.seq, text: e.data.content })))
  ok(seen({ id: 'a' }, 0, [note(1, 'skill-catalog', 'available_skills'), note(2, 'user', 'the wedding'), { seq: 3, type: 'assistant/message', data: { content: 'lovely' } }, note(4, 'user-question-reply', 'in May')]).documents.map((d) => d.text).join() === 'the wedding,lovely,in May', 'only what was said is searched')
  ok(/id: 'session-query-sqlite', config: \{[^}]*openAt: 'first-search'/.test(fs.readFileSync(path.join(root, 'app/provider.cjs'), 'utf8')), 'switched on')
}
// A step that failed says what is there and how to go on, so that no extra step is needed to find out.
async function nextStep() {
  const { closest } = app('file-feedback.cjs'), git = app('dev-workbench.cjs')
  ok(/whole file reads:\n# Demo/.test(closest('# Demo\n', '# General')), 'a short file is shown'); ok(/it is empty/.test(closest('', '# General')), 'an empty one too')
  ok(/Read the file again/.test(closest('SELECT 1\n'.repeat(60), 'zebra')), 'a long one is not')
  fs.mkdirSync(at('repo')); put('repo/a.txt', 'x\n'); const go = (a) => git.gitOps(a, at('repo'))
  await go({ action: 'init' }); await go({ action: 'stage', file: 'a.txt' }); await go({ action: 'commit', message: 'first' })
  const gone = await go({ action: 'checkout', name: 'notes' }); ok(gone.exitCode && /no branch notes.*action "branch" with name "notes"/.test(gone.note), 'how to make the branch')
  await go({ action: 'branch', name: 'notes' }); ok(!(await go({ action: 'checkout', name: 'notes' })).note, 'an existing one opens as before')
}
// A script that skipped its own work, took a value for a row, or ran twice on its own result says "done" all the same.
function asAsked() {
  const wrong = app('defects.cjs'), local = app('local-tools.cjs'), own = app('as-asked.cjs'), notes = app('step-notes.cjs'), was = local.keptBefore
  let since = Date.now(); const kept = new Map(); local.keptBefore = (f) => kept.get(path.basename(f)) || ''
  // One step as the app sees it: the script runs, then its report is looked at.
  const step = (file, ask, code) => { if (!kept.has(file)) { fs.copyFileSync(at(file), at(file + '.bak')); kept.set(file, at(file + '.bak')) } py(code); own.begin(since); own.note(at(file), code, ask, since); return wrong.defects(at(file), { asked: ask }).join('; ') }
  try {
    const make = () => py('import docx,openpyxl\nd=docx.Document(); d.add_paragraph("Pay within 14 days."); t=d.add_table(1,2); t.rows[0].cells[0].text="Site"; t.rows[0].cells[1].text="Lead"; d.save("crew.docx")\nw=openpyxl.Workbook(); s=w.active; s.title="Stock"; [s.append(r) for r in (["Part","Pieces"],["Bolts",1200],["Nuts",3400],["Total","=SUM(B2:B3)"])]; w.save("bins.xlsx")')
    make()
    const crew = 'edit crew.docx in place: change 14 days to 21 days and add a row with the site Harbour East and the lead Ines Vogt'
    const word = (test) => `from docx import Document\nd=Document("crew.docx")\nfor p in d.paragraphs:\n    p.text = p.text.replace("14 days", "21 days")\nfor t in d.tables:\n    if ${test} in t.rows[0].cells[0].text:\n        r = t.add_row()\n        r.cells[0].text = "Harbour East"\n        r.cells[1].text = "Ines Vogt"\nd.save("crew.docx")\nprint("Done.")`
    const skipped = step('crew.docx', crew, word('"Site | Lead"')); ok(/does not hold "Harbour East", "Ines Vogt"/.test(skipped), skipped)
    const joined = 'from docx import Document\nd=Document("crew.docx")\nfor p in d.paragraphs:\n    if "Site | Lead" in p.text:\n        d.add_paragraph("Harbour East | Ines Vogt")\nd.save("crew.docx")'; since++; const one = step('crew.docx', crew, joined); ok(/does not hold "Harbour East \| Ines Vogt"/.test(one) && /with edit on this file/.test(one), one); since++
    const right = step('crew.docx', crew, word('"Site"')); ok(!right, right)
    const again = step('crew.docx', crew, word('"Site"')); ok(/holds "Harbour East" 2 times/.test(again) && again.includes('crew.docx.bak'), again)
    const fresh = step('crew.docx', crew, word('"Site"').replace('Document("crew.docx")', `Document(open(r"${at('crew.docx.bak')}","rb"))`)); ok(!fresh, fresh)
    const bins = 'in bins.xlsx change Bolts from 1200 to 1500 and add a row Washers 800 before the total'
    const sheet = (set) => `import openpyxl\nw=openpyxl.load_workbook("bins.xlsx"); s=w["Stock"]\nfor r in s.iter_rows(min_row=2):\n    if r[0].value == "Bolts":\n        ${set}\ns.insert_rows(4)\ns.cell(row=4, column=1).value = "Washers"\ns.cell(row=4, column=2).value = 800\ns["B5"] = "=SUM(B2:B4)"\nw.save("bins.xlsx")`
    const far = step('bins.xlsx', bins, sheet('s.cell(row=r[1].value, column=2).value = 1500')); ok(/B1201 \(1500\)|B1200 \(1500\)/.test(far) && /still holds 1200/.test(far), far)
    const twice = step('bins.xlsx', bins, sheet('r[1].value = 1500')); ok(/holds "Washers" 2 times/.test(twice), twice)
    fs.copyFileSync(at('bins.xlsx.bak'), at('bins.xlsx')); since++; const good = step('bins.xlsx', bins, sheet('r[1].value = 1500')); ok(!good, good)
    // A script that makes the whole document anew ran twice, and its heading also stands inside the title.
    fs.copyFileSync(at('crew.docx'), at('crew.docx.bak')); since++; const whole = 'from docx import Document\nd=Document(); d.add_heading("Cedar Closing Summary"); d.add_heading("Closing Summary", 2); d.add_paragraph("Total closing costs"); d.save("crew.docx")'
    step('crew.docx', 'write the closing summary with the total closing costs', whole); const anew = step('crew.docx', 'write the closing summary with the total closing costs', whole); ok(!/ran again/.test(anew), anew)
    // Not a word about what was asked to be there twice, was there before, or belongs to an earlier request.
    fs.copyFileSync(at('bins.xlsx.bak'), at('bins.xlsx')); since++; const two = 'import openpyxl\nw=openpyxl.load_workbook("bins.xlsx"); s=w["Stock"]\ns.insert_rows(4); s["A4"] = "Nuts"; s["B4"] = 5; s["B5"] = "=SUM(B2:B4)"\nw.save("bins.xlsx")'
    // The same row below the total is no second word about "twice", but no sum counts it there.
    const under = step('bins.xlsx', 'add another row Nuts 5 to bins.xlsx', two.replace('s.insert_rows(4); s["A4"] = "Nuts"; s["B4"] = 5; s["B5"] = "=SUM(B2:B4)"', 's.append(["Nuts", 5])')); ok(/^has the row "Nuts" \(row 5 [^;]*below the line "Total" in row 4[^;]*$/.test(under), under)
    fs.copyFileSync(at('bins.xlsx.bak'), at('bins.xlsx')); since++
    { const s = step('bins.xlsx', 'add another row Nuts 5 to bins.xlsx', two); ok(!s, 'once more on purpose: ' + s) }; since++; own.begin(since); ok(!own.faults(at('bins.xlsx')).length, 'an earlier request')
    ok(!/below the table/.test(wrong.defects(at('bins.xlsx')).join()), 'a normal sheet')
    // The reader shows a formula whose result was never stored, and where it stands.
    fs.copyFileSync(at("bins.xlsx.bak"), at("read.xlsx")); const read = py(`import sys; sys.path.insert(0, r"${path.join(root, 'app')}"); import document_search as s; print(s.sheets("read.xlsx")[0][1])`); ok(/row 4: Total \| =SUM\(B2:B3\)/.test(read) && /formulas: B4 =SUM/.test(read), read)
  } finally { local.keptBefore = was }
}
// What a script says has to come out is compared with what came out. Nothing is said where it is not sure.
function expected() {
  const same = (a, b, why) => ok(JSON.stringify(a) === JSON.stringify(b), why || JSON.stringify(a)), { differs } = app('expected.cjs'), bad = (code, out) => differs(code, out).map((x) => x.want)
  const code = 'from m import f\n# first\nprint(f("b a"))  # ["a", "b"]\nprint(f(""))  # -> []\nprint(rate(3))  # 0.33\nprint(name(1))  # expected: \'Ann\'\nprint(ok(2))  # True, because it is even\n'
  same(bad(code, "['a', 'b']\r\n[]\r\n0.3333333\r\nAnn\r\nTrue\r\n"), []); same(bad(code, "['b', 'a']\n[]\n0.35\nBob\nFalse\n"), ['["a", "b"]', '0.33', 'Ann', 'True'])
  same(bad(code, "['a', 'b']\n[1]\n"), ['[]'], 'the lines before an error'); same(bad('print(f(1))  # 5', '7'), ['5'])
  for (const [c, o] of [['for x in a:\n    print(x)  # 5', '1\n2'], ['print(f(1))  # five', '7'], ['print(f(1))  # 5 rows are right', '7'], ['print(a, end="")  # 5', '7'], ['print(f(1))  # [x for x in a]', '[1]'], ['print(f(1))  # [1, 2, ...]', '[1, 2, 3]'], ['print(f(1))  # 5\nshow()', '7\n8'], ['print(f(1))  # (see above)', '7'], ['print(f(1))  # 2. second case', '7'], ['print(f(7))  # 7 / 3 -> [3]*1 + [2]*2', '[3, 2, 2]'], ['print(f(7))  # 7 by 3 -> [3, 2, 2]', '[3, 2, 2]']]) same(bad(c, o), [], c)
  same(bad('print(f(7))  # 7 by 3, so 2.33... -> [3, 2, 2]', '[7]'), ['[3, 2, 2]'], 'behind the arrow')
  // What the answer says a call gives, next to what the last run of that call printed.
  const { claims } = app('expected.cjs'), run = (code, stdout, id = 'a') => [{ role: 'assistant', content: '', tool_calls: [{ id, function: { name: 'run_python', arguments: JSON.stringify({ code }) } }] }, { role: 'tool', tool_call_id: id, content: JSON.stringify({ exitCode: 0, stdout }) + '\nA note.' }]
  const chat = [...run('from w import grams\nprint(grams("2 kg"))\nprint(grams("5 g"))  # five', '2\r\n5\r\n')], told = (s, c = chat) => claims(s, c).map((x) => x.want + '/' + x.got)
  same(told('Works: `grams("2 kg")` → `2000`, `grams(\'5 g\')` → `5`.'), ['2000/2']); same(told('grams("2 kg") returns 2 and grams("5 g") gives 5'), []); same(told('grams("3 kg") → 3000'), [], 'never run'); same(told('grams("2 kg") gives the weight'), [])
  same(told('grams("2 kg") → 2000', [...chat, ...run('from w import grams\nprint(grams("2 kg"))', '2000\n', 'b')]), [], 'the last run counts')
}
// Only what was asked: a page that is just to be shown stays as it is, a missing file is called missing, and written functions are tried once.
function plainAsk() {
  const { onlyShow } = app('enough.cjs')
  for (const s of ['start the flask server in tools/fix_board and show me the page', 'open the garden site in the browser', 'run the api folder and tell me the port']) ok(onlyShow(s), s)
  for (const s of ['start the site and fix what is broken', 'build a tip calculator and open it', 'open the page and check it on a phone', 'make the header blue, then run it', 'go on', '']) ok(!onlyShow(s), s)
  const { noFile } = app('file-feedback.cjs')
  put('site/server.py', 'PAGE = """<h1>Harbour times</h1>"""'); put('site/a.html', 'x')
  ok(/no such file, so nothing was changed\. The text "<h1>Harbour times<\/h1>" stands in server\.py/.test(noFile(at('site/index.html'), '<body>\n<h1>Harbour times</h1>')), 'says where the text is'); ok(noFile(at('site/a.html'), 'x') === '' && /Look with glob/.test(noFile(at('site/b.html'), 'zz')), 'only for a missing file')
  const final = app('final-check.cjs'), dirOf = at('code'), done = (ask, file, code, more = [], turn = { at: 0 }) => final.question([{ role: 'user', content: ask }, { role: 'assistant', content: '', tool_calls: [{ id: 'w', function: { name: 'write', arguments: JSON.stringify({ file_path: file, content: code }) } }, ...more] }, { role: 'tool', tool_call_id: 'w', content: 'Created file' }, ...more.map((c) => ({ role: 'tool', tool_call_id: c.id, content: '{"exitCode":0,"stdout":"ok"}' }))], dirOf, turn)
  const code = 'def spread(xs):\n    return max(xs) - min(xs)\n', ask = 'write spread.py with a function that gives the spread of a list, 0 for an empty one'; put('code/spread.py', code); put('code/notes.md', '# def of terms\n')
  const turn = { at: 0 }; ok(/^Not done yet\. [^]*Nothing has run spread\.py yet/.test(done(ask, 'spread.py', code, [], turn)), 'tried once'); ok(!/Nothing has run/.test(done(ask, 'spread.py', code, [], turn)), 'and only once')
  ok(!/Nothing has run/.test(done(ask, 'spread.py', code, [{ id: 'r', function: { name: 'run_python', arguments: '{"code":"from spread import spread as s\\nprint(s([1,5]))\\nprint(s([]))\\nprint(s([3]))\\nprint(s([2,2]))\\nprint(s([-1,4]))"}' } }])), 'it was run already'); ok(/So far only this was tried:[^]*spread\(\[1,5\]\)/.test(done(ask, 'spread.py', code, [{ id: 'r', function: { name: 'run_python', arguments: '{"code":"import spread\\nprint(spread.spread([1,5]))"}' } }])), 'one example is not enough'); ok(!/Nothing has run/.test(done(ask + ', do not run it', 'spread.py', code)), 'the person wants no run'); ok(!/Nothing has run/.test(done('write notes.md with the terms, and a title', 'notes.md', '# def of terms\n')), 'a text')
}
// A table that a script takes out of a zip or a download is read by its lines, not by its letters. A file of the person gets no such help.
function tables() {
  const code = String.raw`import csv, io, zipfile, sys
with zipfile.ZipFile('t.zip', 'w') as z: z.writestr('a.csv', '\ufeffcity,note\r\nOslo,"two\r\nlines"\r\nRiga,x\r\n')
open('plain.csv', 'w').write('city,note\nBern,y\n')
def go(f):
    try: return [r['city'] for r in csv.DictReader(f)]
    except Exception as e: return type(e).__name__
with zipfile.ZipFile('t.zip') as z:
    raw = z.read('a.csv')
    print([go(raw), go(raw.decode('utf-8-sig')), go(z.open('a.csv')), go(raw.splitlines()), go('plain.csv'), go(open('plain.csv')), go(['city,note', 'Bonn,z']), next(csv.reader('city;note', delimiter=';'))])
`
  const folder = at('tables'), step = path.join(folder, 'py', `run-${require('node:crypto').randomUUID()}.py`), own = path.join(folder, 'own.py')
  fs.mkdirSync(path.dirname(step), { recursive: true }); for (const f of [step, own]) fs.writeFileSync(f, code)
  const go = (f) => require('node:child_process').execFileSync(path.join(root, 'runtime', 'python', 'python.exe'), [f], { cwd: folder, encoding: 'utf8' }).trim()
  const two = "['Oslo', 'Riga']", got = go(step); ok(got === `[${two}, ${two}, ${two}, ${two}, ['Bern'], ['Bern'], ['Bonn'], ['city', 'note']]`, got)
  ok(/KeyError|Error/.test(go(own)), 'a file of the person behaves as it does everywhere')
}
// Numbers out of tables arrive as they stand there, and what was not read is said.
async function asked() {
  const { docAnalytics } = app('pro-workbench.cjs'), q = (sql, file) => docAnalytics({ action: 'sql_query', sql, ...(file && { file }) }, at('sql'))
  put('sql/ids.csv', 'id,name\n340434161094021501,a\n9007199254740993,b\n9007199254740992,c\n12,d\n')
  py("import openpyxl\ndef book(name,**sheets):\n  w=openpyxl.Workbook(); w.remove(w.active)\n  for n,rows in sheets.items():\n    s=w.create_sheet(n.replace('_',' '))\n    for r in rows: s.append(r)\n  w.save('sql/'+name)\nH=['Client','Amount']\nbook('sales.xlsx',January=[H,['A',10],['C',5]],February=[H,['A',100],['D',200]])\nbook('one.xlsx',Data=[H,['A',7]])\nbook('ru.xlsx',Январь=[H,['A',1]],Февраль=[H,['A',2]])\nbook('title.xlsx',List=[['Sales list 2026'],[],H,['A',10],['C',5]])\nbook('column.xlsx',List=[['Name'],['A'],['B']])\nbook('both.xlsx',First_page=[['Sales'],H,['A',10]],Second=[H,['B',3]])")
  const ids = await q('SELECT id FROM ids'); assert.deepEqual(ids.rows.map((r) => String(r.id)), ['340434161094021501', '9007199254740993', '9007199254740992', '12']); ok(ids.rows[3].id === 12, 'a short one stays a number')
  assert.deepEqual((await q("SELECT 5/0 AS a, -5/0 AS b, 'nan'::DOUBLE AS c, 1.5::DOUBLE AS d")).rows, [{ a: 'infinite', b: '-infinite', c: 'not a number', d: 1.5 }]); checks++
  for (const t of ['March', 'Febuary']) { const r = await q('SELECT sum(Amount) AS t FROM ' + t, 'sales.xlsx'); ok(/no sheet/.test(r.error) && /January, February/.test(r.error), JSON.stringify(r)) }
  ok(Number((await q('SELECT sum(Amount) AS t FROM February', 'sales.xlsx')).rows[0].t) === 300, 'the sheet that was named'); ok(!(await q('SELECT * FROM February', 'sales.xlsx')).note, 'and nothing to add')
  for (const [sql, file] of [['SELECT sum(Amount) AS t FROM sales'], ["SELECT sum(Amount) AS t FROM 'sales.xlsx'"]]) { const r = await q(sql, file); ok(Number(r.rows[0].t) === 15 && /January.*February/.test(r.note), JSON.stringify(r)) }
  const one = await q('SELECT sum(Amount) AS t FROM whatever', 'one.xlsx'); ok(Number(one.rows[0].t) === 7 && !one.note, JSON.stringify(one))
  for (const sql of ["SELECT count(*) AS t FROM 'title.xlsx'", 'SELECT * FROM title']) { const r = await q(sql), better = /read_xlsx\('[^)]*\)/.exec(r.note)?.[0]; ok(/title.*row 3/.test(r.note) && Number((await q('SELECT sum(Amount) AS t, count(*) AS n FROM ' + better)).rows[0].t) === 15, JSON.stringify(r)) }
  const both = await q("SELECT * FROM 'both.xlsx'"), way = /read_xlsx\('[^)]*range[^)]*\)/.exec(both.note)?.[0]; ok(Number((await q('SELECT sum(Amount) AS t FROM ' + way)).rows[0].t) === 10, JSON.stringify(both))
  ok(Number((await q('SELECT sum(Amount) AS t FROM Февраль', 'ru.xlsx')).rows[0].t) === 2 && /no sheet/.test((await q('SELECT * FROM Март', 'ru.xlsx')).error), 'names in other letters are told apart too')
  ok(!(await q("SELECT * FROM 'column.xlsx'")).note, 'a list with one column has no title')
  // A guessed column: DuckDB names only a few that sound like it, and "month, rent, gym" became the costs of a month without the food.
  put('sql/budget.csv', 'month,rent,food,gym\nOctober,1200,410,30\nNovember,1200,385,30\n'); put('sql/wide.csv', Array.from({ length: 90 }, (_, i) => 'c' + i).join() + '\n' + '1,'.repeat(89) + '1\n')
  for (const from of ["'budget.csv'", 'budget', "'budget.csv' b", "read_csv_auto('budget.csv', header=true)", "'budget.csv' JOIN ids ON true"]) { const r = await q(`SELECT sum(amount) AS t FROM ${from} WHERE month = 'November'`); ok(/"amount" not found/.test(r.error) && /: "month", "rent", "food", "gym"/.test(r.error) && !/Candidate/.test(r.error), JSON.stringify(r)) }
  ok(/"Client", "Amount"/.test((await q("SELECT sum(cost) AS t FROM 'one.xlsx'")).error), 'the columns of a workbook too')
  // The columns of a query inside this one stand nowhere else, and of a very wide table the ones that sound like it are worth more than the first ones.
  for (const [sql, want] of [["SELECT total FROM (SELECT rent + food AS x FROM 'budget.csv')", /Candidate bindings: "x"/], ['SELECT c890 FROM wide', /Candidate bindings: .*"c89"[^]*All 90 columns of wide.* and 10 more/]]) { const r = await q(sql); ok(want.test(r.error), JSON.stringify(r)) }
}
// 376: DuckDB cannot read SQLite here. The file was taken for broken JSON, and SHOW TABLES found an empty database, so the model went in circles.
async function databases() {
  const { docAnalytics } = app('pro-workbench.cjs'), q = (sql, more) => docAnalytics({ action: 'sql_query', sql, ...more }, at('bases')), way = /cannot read\. Use run_python: .*sqlite3\.connect\('[^']*shop\.sqlite'\)/
  put('bases/visits.csv', 'page,n\nhome,3\nshop.sqlite,4\n'); put('bases/old.db', 'no database'); py("import sqlite3\nc=sqlite3.connect('bases/shop.sqlite'); c.execute('create table orders(id,total)'); c.execute('insert into orders values (1,20)'); c.commit(); c.close()")
  const base = { file: 'shop.sqlite' }, both = { files: ['shop.sqlite', 'visits.csv'] }
  for (const [sql, more] of [['SELECT * FROM orders', base], ['SHOW TABLES', base], ['SHOW TABLES'], ['SELECT name FROM sqlite_master'], ['SELECT * FROM orders'], ['SELECT * FROM shop.orders'], ["SELECT * FROM 'shop.sqlite'"], ["SELECT * FROM 'shop.sqlite'.orders"], ["SELECT * FROM sqlite_scan('shop.sqlite', 'orders')"], ["ATTACH 'shop.sqlite' AS s (TYPE sqlite); SELECT * FROM s.orders"], ['SELECT count(*) AS n FROM orders', both]]) { const r = await q(sql, more); ok(way.test(r.error), sql + JSON.stringify(r)) }
  fs.mkdirSync(at('bases/in')); fs.renameSync(at('bases/shop.sqlite'), at('bases/in/shop.sqlite')) // named by its path only
  for (const sql of ["SELECT * FROM 'in/shop.sqlite'", `SELECT * FROM sqlite_scan('${at('bases/in/shop.sqlite').replace(/\\/g, '/')}', 'orders')`]) { const r = await q(sql); ok(way.test(r.error), sql + JSON.stringify(r)) }
  fs.renameSync(at('bases/in/shop.sqlite'), at('bases/shop.sqlite'))
  // What is no question about the database stays as it was.
  for (const [sql, want, more] of [['SELECT sum(n) AS n FROM visits', 7], ['SELECT sum(n) AS n FROM visits', 7, both], ['SELECT sum(n) AS n FROM data', 7, { file: 'visits.csv' }], ["SELECT sum(n) AS n FROM 'visits.csv' WHERE page = 'shop.sqlite'", 4]]) { const r = await q(sql, more); ok(Number(r.rows?.[0].n) === want, sql + JSON.stringify(r)) }
  const none = await q("SELECT * FROM visits WHERE page = 'show' OR page = 'sqlite_master'"); ok(none.rows?.length === 0, JSON.stringify(none))
  for (const sql of ["SELECT nope FROM visits WHERE page = 'shop.sqlite'", "SELECT * FROM 'old.db'"]) { const r = await q(sql); ok(r.error && !/SQLite, which/.test(r.error), JSON.stringify(r)) }
  const auto = (files) => docAnalytics({ action: 'sql_query', sql: 'SHOW TABLES' }, at('bases'), undefined, { only: { files, folders: [] } })
  const shut = await auto([at('bases/visits.csv')]); ok(!/shop/.test(JSON.stringify(shut)), 'Auto names no file that it may not read: ' + JSON.stringify(shut)); ok(way.test((await auto([at('bases/shop.sqlite')])).error), 'and names one that it may read')
  const doc = (more) => docAnalytics({ action: 'extract_doc', ...more }, at('bases'))
  ok(/one document at a time/.test((await doc(both)).error), 'two documents'); ok(/gone\.txt/.test((await doc({ files: ['gone.txt'] })).error), 'a list with a file that is not there')
  for (const files of [['shop.sqlite'], 'shop.sqlite']) { const r = await doc({ files }); ok(/orders/.test(r.document), JSON.stringify(r)) }
}
// SQL on logs: the times of the file, no guessed dates without a word, fields that come late, and packed files.
async function logs() {
  const { docAnalytics } = app('pro-workbench.cjs'), q = (sql, file) => docAnalytics({ action: 'sql_query', sql, ...(file && { file }) }, at('logs')), two = (n) => String(n).padStart(2, '0'), gz = require('node:zlib').gzipSync
  const hours = [1, 2].flatMap((d) => Array.from({ length: 24 }, (_, h) => `2026-03-0${d}T${two(h)}:06:27Z`))
  put('logs/day.csv', 'time,n\n' + hours.map((t, i) => t + ',' + i).join('\n')); put('logs/dayj.jsonl', hours.map((time) => JSON.stringify({ time })).join('\n'))
  for (const from of ['day', 'dayj', "'day.csv'"]) { const r = await q(`SELECT cast(time AS date) AS day, count(*) AS n, min(time) AS a FROM ${from} GROUP BY 1 ORDER BY 1`); assert.deepEqual(r.rows, [1, 2].map((d) => ({ day: `2026-03-0${d}`, n: 24, a: `2026-03-0${d} 00:06:27+00:00` })), JSON.stringify(r)); ok(/given in UTC/.test(r.note), JSON.stringify(r)) }
  ok(!(await q('SELECT sum(n) AS n FROM day')).note, 'no word about times that were not asked for')
  const dates = (f, days) => put(`logs/${f}.csv`, 'time,n\n' + days.map((d) => `03/${two(d)}/2026 10:00:00,1`).join('\n')); dates('us', [1, 2, 11]); dates('sure', [1, 2, 25]); put('logs/eu.csv', 'time,n\n25/03/2026 10:00:00,1\n01/03/2026 10:00:00,1\n')
  for (const from of ['us', "'us.csv'"]) { const r = await q('SELECT max(time) AS t FROM ' + from), way = /strptime\(.*?'\)/.exec(r.note)?.[0], better = /read_csv\('us\.csv', all_varchar=true\)/.exec(r.note)?.[0]; ok(/day or the month/.test(r.note), JSON.stringify(r)); const b = await q(`SELECT max(${way}) AS t FROM ${better}`); ok(b.rows[0].t === '2026-03-11 10:00:00' && !b.note, JSON.stringify(b)) }
  put('logs/ampm.csv', 'time,n\n03/01/2026 11:00:00 PM,1\n03/02/2026 11:00:00 PM,1\n'); put('logs/brief.csv', 'time,n\n03/01/26,1\n03/02/26,1\n'); put('logs/kurz.csv', 'time,n\n25/03/26,1\n')
  for (const [f, read, other] of [['ampm', '2026-03-02 23:00:00', '2026-02-03 23:00:00'], ['brief', '2003-02-26', '2026-03-02 00:00:00'], ['kurz', '2025-03-26', '2026-03-25 00:00:00']]) { const r = await q('SELECT max(time) AS t FROM ' + f), way = /strptime\(.*?'\)/.exec(r.note)?.[0]; ok(r.rows[0].t === read && r.note.includes({ ampm: 'read as month/day. If the day', brief: 'read as year/month/day. If the month', kurz: 'read as year/month/day. If the day' }[f]), JSON.stringify(r)); const b = await q(`SELECT max(${way}) AS t FROM read_csv('${f}.csv', all_varchar=true)`); ok(b.rows?.[0].t === other, JSON.stringify(b)) }
  for (const f of ['sure', 'eu']) { const r = await q('SELECT max(time) AS t FROM ' + f); ok(!r.note && /25/.test(r.rows[0].t), JSON.stringify(r)) }
  put('logs/edr.jsonl', Array.from({ length: 40000 }, (_, i) => JSON.stringify({ host: 'pc-' + (i % 9), ...(i === 30000 && { threat: 'Stealer' }) })).join('\n')); put('logs/mixed.csv', 'host,id\n' + 'a,4625\n'.repeat(40000) + 'b,n/a\n')
  assert.deepEqual((await q('SELECT host, threat FROM edr WHERE threat IS NOT NULL')).rows, [{ host: 'pc-3', threat: 'Stealer' }]); checks++
  ok((await q("SELECT count(*) AS n FROM mixed WHERE id = '4625'")).rows?.[0].n === 40000, 'a value of another kind that comes late')
  put('logs/ragged.csv', 'a,b\n' + '1,2\n'.repeat(50000) + '1,2,3,4\n'); ok(/Line: 50002/.test((await q('SELECT sum(b) FROM ragged')).error), 'a broken line is still named')
  const late = await q("SELECT threat FROM 'edr.jsonl' WHERE threat IS NOT NULL"), way = /read_json_auto\(.*?-1\)/.exec(late.error)?.[0]; ok(way && (await q(`SELECT threat FROM ${way} WHERE threat IS NOT NULL`)).rows.length === 1, JSON.stringify(late))
  ok(/"nope" not found/.test((await q('SELECT nope FROM edr')).error), 'a field that is nowhere stays an error')
  put('logs/web.csv.gz', gz('ip,n\n192.0.2.1,4\n')); put('logs/ev.jsonl.gz', gz('{"n":1}\n{"n":2}\n'))
  assert.deepEqual((await Promise.all([q('SELECT sum(n) AS n FROM data', 'web.csv.gz'), q('SELECT sum(n) AS n FROM web'), q('SELECT sum(n) AS n FROM ev')])).map((r) => Number(r.rows?.[0].n)), [4, 4, 3]); checks++
}
// A page in an old character set and a PDF from the web are read as what they are.
function fetched() {
  fs.mkdirSync(at('web'), { recursive: true })
  py("from fpdf import FPDF\nimport os\nfor name,text in (('c','Rent contract: the notice period is 3 months.'),('empty','')):\n  p=FPDF()\n  for i in range(2):\n    p.add_page(); p.set_font('Helvetica',size=14); text and p.cell(0,10,text+' Page %d'%(i+1))\n  if name=='c': p.set_compression(False); p.embed_file(bytes=os.urandom(1500000),basename='x.bin')\n  p.output('web/'+name+'.pdf')")
  const old = '<html><head>META<title>Öffnungszeiten</title></head><body><p>Das Café in Köln öffnet täglich um 9 Uhr für Gäste – 5 €.</p></body></html>', cp1252 = (s) => Buffer.from([...s].map((c) => ({ '–': 0x96, '€': 0x80 })[c] || c.charCodeAt(0)))
  const pages = {
    '/c.pdf': ['application/pdf', fs.readFileSync(at('web/c.pdf'))], '/d': ['application/octet-stream', fs.readFileSync(at('web/c.pdf'))], '/empty.pdf': ['application/pdf', fs.readFileSync(at('web/empty.pdf'))], '/broken.pdf': ['application/pdf', Buffer.from('%PDF-1.7\nnothing')],
    '/header': ['text/html; charset=iso-8859-1', cp1252(old.replace('META', ''))], '/meta': ['text/html', cp1252(old.replace('META', '<meta charset="windows-1252">'))], '/utf8': ['text/html; charset=iso-8859-1', Buffer.from(old.replace('META', ''))], '/odd': ['text/html; charset=nonsense', Buffer.from(old.replace('META', ''))],
    '/flaw': ['text/html; charset=utf-8', Buffer.concat([Buffer.from(old.replace('META', '')), Buffer.from([0xff])])], '/plain': ['text/plain; charset=windows-1252', cp1252('Größe 5 €')],
  }
  put('web/pages.json', JSON.stringify(Object.entries(pages).map(([p, [type, data]]) => [p, type, data.toString('base64')])))
  const got = JSON.parse(py(`import base64, json, sys
sys.path.insert(0, r"${path.join(root, 'runtime', 'python')}")
import fc_pro
pages = {"https://example.com" + p: (t, base64.b64decode(d)) for p, t, d in json.load(open("web/pages.json"))}
fc_pro._http_get = lambda url, headers=None, timeout=0, max_bytes=0: (200, {"Content-Type": pages[url][0]}, pages[url][1][:max_bytes])
print(json.dumps({u[19:]: fc_pro.action_fetch_url({"url": u}) for u in pages}))`)), get = (p) => got[p]
  for (const p of ['/c.pdf', '/d']) { const r = get(p); ok(/notice period is 3 months\. Page 1[\s\S]*Page 2/.test(r.text) && r.pages === 2 && !/%PDF/.test(r.text), JSON.stringify(r).slice(0, 300)) }
  for (const p of ['/empty.pdf', '/broken.pdf']) { const r = get(p); ok(/could not be read|no text/.test(r.error) && !r.text, JSON.stringify(r)) }
  for (const p of ['/header', '/meta', '/utf8', '/odd', '/flaw']) { const r = get(p); ok(r.title === 'Öffnungszeiten' && /Café in Köln öffnet täglich um 9 Uhr für Gäste – 5 €/.test(r.text), p + JSON.stringify(r).slice(0, 300)) }
  ok(/Größe 5 €/.test((get('/plain')).text), 'plain text too')
}
// A rating in other words is kept, and one that nobody knows is no silent "Medium".
function ratings() {
  const db = app('engagements-db.cjs'), file = at('findings.db'), add = (more) => db.addFinding({ title: 'x', ...more }, file)
  for (const [said, want] of [['informational', 'Info'], ['crit', 'Critical'], ['HIGH (7.5)', 'High'], ['moderate', 'Medium'], ['', 'Medium'], [undefined, 'Medium']]) ok(add({ severity: said }).severity === want, String(said))
  const f = add({ severity: 'Critical', status: 'Mitigated' }); ok(f.status === 'Mitigated', JSON.stringify(f))
  assert.throws(() => db.updateFinding(f.id, { severity: 'severe' }, file), /Critical, High, Medium, Low, Info/); checks++
  assert.throws(() => db.listFindings({ severity: 'critical, high' }, file), /one of/); checks++
  ok(db.updateFinding(f.id, { severity: '' }, file).severity === 'Critical', 'an empty one changes nothing'); ok(db.listFindings({ severity: 'crit' }, file).length === 2, 'the list knows the words too')
}
const all = { asked, databases, logs, fetched, ratings, tables, expected, plainAsk, asAsked, nextStep, saidInChat, linting, provenNumbers, portsOpen, repeating, untouched, workbooks, slides, documents, web, publicWeb, map, shown, menus, stopping, clock, circles, questions, opening, steady, insisting }
;(async () => {
  const only = process.env.FC_ONLY
  try { for (const [name, f] of Object.entries(all)) if (!only || only === name) await f() } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch {} }
  console.log(`Reported faults: ${checks} checks passed.`)
  process.exit(process.exitCode || 0)
})().catch((e) => { console.error(e); process.exit(1) })
