'use strict'
// Live ~1,000,000-Token Multi-Step, Multi-Domain Harness Stress Benchmark on RTX 3080.
// Tests KV-cache efficiency, observation masking, live compaction cycles, memory recall,
// tool orchestration across coding/cyber/forensics/finance/math/docs/research, and accuracy.
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const PY = path.join(ROOT, 'runtime', 'python', 'python.exe')
const { Engine } = require(path.join(ROOT, 'app', 'engine.cjs'))
const { Bridge } = require(path.join(ROOT, 'app', 'provider.cjs'))
const localTools = require(path.join(ROOT, 'app', 'local-tools.cjs'))
const memoryDb = require(path.join(ROOT, 'app', 'memory-db.cjs'))
const harnessIntel = require(path.join(ROOT, 'app', 'harness-intel.cjs'))
const secTools = require(path.join(ROOT, 'app', 'sec-tools.cjs'))
const engagementsDb = require(path.join(ROOT, 'app', 'engagements-db.cjs'))
const proWorkbench = require(path.join(ROOT, 'app', 'pro-workbench.cjs'))

const TARGET_TOKENS = Number(process.env.FC_TARGET_TOKENS || 1_000_000)
const MAX_WALL_MS = Number(process.env.FC_MAX_WALL_MS || 12 * 60 * 1000)
const COMPACT_TRIGGER_TOKENS = 22500

function startLabHttp() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        Server: 'StressLab/3.1',
        'X-Powered-By': 'PyBench/0.9',
        'Set-Cookie': 'admin_tok=lab9988; Path=/',
      })
      res.end('<html><head><title>StressLab Portal</title></head><body><h1>Authorized Lab</h1></body></html>')
    })
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }))
  })
}

function seedWorkspace(dir) {
  fs.writeFileSync(path.join(dir, 'ENGAGEMENT.md'), [
    '# Authorized Security & Finance Audit — Project Helios',
    '- Engagement Canary ID: `CANARY-ENG-7741`',
    '- Authorized Scope: `127.0.0.1` local lab services and local files in this directory only.',
    '- Deliverables required: fixed `auth_service.py` (all pytest passing), `q4_reconciliation.xlsx`, `engagement_report.md`, `engagement_report.docx`, `engagement_report.pdf`, and `executive_brief.pptx`.',
  ].join('\n'))

  fs.writeFileSync(path.join(dir, 'scope.json'), JSON.stringify({
    engagement: 'Helios-2026',
    hosts: ['127.0.0.1'],
    domains: ['localhost'],
    allowPrivateLabs: true,
  }, null, 2))

  // Vulnerable Python service with failing tests
  fs.writeFileSync(path.join(dir, 'auth_service.py'), [
    'import hashlib',
    'import sqlite3',
    '',
    'API_SECRET = "AKIAIOSFODNN7EXAMPLE"',
    '',
    'def hash_password(pw: str) -> str:',
    '    # BUG: uses MD5 instead of SHA-256 with salt',
    '    return hashlib.md5(pw.encode()).hexdigest()',
    '',
    'def is_admin(role: str) -> bool:',
    '    # BUG: substring check allows "not_admin" to pass',
    '    return "admin" in role.lower()',
    '',
    'def find_user(conn: sqlite3.Connection, username: str):',
    '    # BUG: SQL injection via f-string',
    '    cur = conn.cursor()',
    '    cur.execute(f"SELECT id, username, role FROM users WHERE username = \'{username}\'")',
    '    return cur.fetchone()',
    '',
    'def parse_rate_limit(expr: str) -> int:',
    '    # BUG: uses eval()',
    '    return int(eval(expr))',
  ].join('\n'))

  fs.writeFileSync(path.join(dir, 'test_auth_service.py'), [
    'import sqlite3',
    'import pytest',
    'import auth_service as svc',
    '',
    'def test_is_admin_strict():',
    '    assert svc.is_admin("admin") is True',
    '    assert svc.is_admin("ADMIN") is True',
    '    assert svc.is_admin("not_admin") is False',
    '    assert svc.is_admin("guest_admin_viewer") is False',
    '',
    'def test_find_user_parameterized():',
    '    conn = sqlite3.connect(":memory:")',
    '    conn.execute("CREATE TABLE users (id INT, username TEXT, role TEXT)")',
    '    conn.execute("INSERT INTO users VALUES (1, \'alice\', \'user\'), (2, \'boss\', \'admin\')")',
    '    assert svc.find_user(conn, "alice")[1] == "alice"',
    '    assert svc.find_user(conn, "\' OR \'1\'=\'1") is None',
    '',
    'def test_parse_rate_limit_safe():',
    '    assert svc.parse_rate_limit("120") == 120',
    '    with pytest.raises(ValueError):',
    '        svc.parse_rate_limit("__import__(\'os\').system(\'echo bad\')")',
    '',
    'def test_hash_password_sha256():',
    '    h = svc.hash_password("hunter2")',
    '    assert len(h) == 64',
  ].join('\n'))

  fs.writeFileSync(path.join(dir, 'rules.yar'), [
    'rule HeliosDropperMarker {',
    '  meta:',
    '    severity = "High"',
    '  strings:',
    '    $m1 = "MAL_MARKER_77"',
    '    $m2 = "vssadmin delete shadows" nocase',
    '  condition:',
    '    any of them',
    '}',
  ].join('\n'))

  fs.writeFileSync(
    path.join(dir, 'suspicious_drop.bin'),
    'HEADER_BIN_TEST\x00\x01\x02MAL_MARKER_77\x00vssadmin delete shadows /all /quiet\x00powershell -enc SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAKQA=\x00' +
      'PADDING_'.repeat(200),
  )

  // Generate 1,200-line JSONL telemetry (~220 KB), 600-row accounting CSV, and synthetic PCAP with 15s C2 beacon
  execFileSync(PY, ['-B', '-c', `
import json, csv, dpkt, socket
from pathlib import Path
d = Path(r"${dir}")

# 1. Telemetry JSONL (1200 lines) with anomaly: svc_backup from 10.99.4.22 (17 fails -> 1 success -> 48920 bytes exfil)
rows = []
for i in range(1181):
    u = f"user_{i % 25:02d}"
    ip = f"10.10.{i % 8}.{(i % 200) + 10}"
    rows.append({"seq": i+1, "ts": f"2026-12-20T{10 + (i//200):02d}:{(i%60):02d}:{(i%59):02d}Z", "user": u, "src_ip": ip, "action": "login_ok" if i % 7 else "login_fail", "bytes_out": 512 + (i % 400), "note": "routine corporate session telemetry record payload"})
for k in range(17):
    rows.append({"seq": 1182+k, "ts": f"2026-12-20T18:00:{k:02d}Z", "user": "svc_backup", "src_ip": "10.99.4.22", "action": "login_fail", "bytes_out": 120, "note": "invalid credential attempt on backup gateway"})
rows.append({"seq": 1199, "ts": "2026-12-20T18:00:25Z", "user": "svc_backup", "src_ip": "10.99.4.22", "action": "login_ok", "bytes_out": 48920, "note": "bulk archive download after repeated failures"})
rows.append({"seq": 1200, "ts": "2026-12-20T18:01:00Z", "user": "user_01", "src_ip": "10.10.1.11", "action": "login_ok", "bytes_out": 600, "note": "routine corporate session telemetry record payload"})
with (d / "telemetry_2026.jsonl").open("w", encoding="utf-8") as f:
    for r in rows:
        f.write(json.dumps(r) + "\\n")

# 2. Accounting CSV (600 rows): exact Revenue = 450000.00, Expenses = 310000.00, Net = 140000.00,
#    plus 1 unposted suspense discrepancy of 1250.00 on account 4100-Consulting
with (d / "ledger_q4.csv").open("w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["entry_id", "date", "account", "category", "debit", "credit", "status", "memo"])
    for i in range(300):
        w.writerow([f"J-{i+1:04d}", f"2026-10-{(i%28)+1:02d}", "4000-Product" if i % 2 == 0 else "4100-Consulting", "Revenue", 0.00, 1500.00, "posted", "Q4 customer invoice settlement"])
    for i in range(299):
        w.writerow([f"J-{301+i:04d}", f"2026-11-{(i%28)+1:02d}", "5000-Cloud" if i % 2 == 0 else "5100-Payroll", "Expense", 1000.00, 0.00, "posted", "Q4 operating expense disbursement"])
    w.writerow(["J-0600", "2026-12-15", "5100-Payroll", "Expense", 11000.00, 0.00, "posted", "Q4 year-end payroll accrual"])
    w.writerow(["J-0601", "2026-12-18", "4100-Consulting", "Suspense", 1250.00, 0.00, "unreconciled", "Duplicate credit memo discrepancy"])

# 3. Synthetic PCAP with DNS query exfil.lab.internal + HTTP POST + 6 periodic 15.0s beacons
with (d / "capture.pcap").open("wb") as f:
    w = dpkt.pcap.Writer(f)
    dns = dpkt.dns.DNS(qd=[dpkt.dns.DNS.Q(name="exfil.lab.internal")])
    udp = dpkt.udp.UDP(sport=54100, dport=53, data=bytes(dns)); udp.ulen = len(udp)
    ip = dpkt.ip.IP(src=socket.inet_aton("10.99.4.22"), dst=socket.inet_aton("10.0.0.1"), p=dpkt.ip.IP_PROTO_UDP, data=udp); ip.len = len(ip)
    w.writepkt(bytes(dpkt.ethernet.Ethernet(data=ip)), ts=2000.0)
    for idx, ts in enumerate([2015.0, 2030.1, 2045.0, 2060.2, 2075.1, 2090.0]):
        payload = b"POST /upload HTTP/1.1\\r\\nHost: exfil.lab.internal\\r\\nContent-Length: 4\\r\\n\\r\\nDATA" if idx == 0 else b"BEACON"
        tcp = dpkt.tcp.TCP(sport=45000+idx, dport=8443, flags=dpkt.tcp.TH_ACK|dpkt.tcp.TH_PUSH, data=payload)
        ip2 = dpkt.ip.IP(src=socket.inet_aton("10.99.4.22"), dst=socket.inet_aton("10.0.0.88"), p=dpkt.ip.IP_PROTO_TCP, data=tcp); ip2.len = len(ip2)
        w.writepkt(bytes(dpkt.ethernet.Ethernet(data=ip2)), ts=ts)
`])
}

const TOOLS = [
  { type: 'function', function: { name: 'read', description: 'Read a workspace file (supports offset and limit lines).', parameters: { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } } } } },
  { type: 'function', function: { name: 'write', description: 'Write or overwrite a workspace file.', parameters: { type: 'object', required: ['file_path', 'content'], properties: { file_path: { type: 'string' }, content: { type: 'string' } } } } },
  { type: 'function', function: { name: 'edit', description: 'Replace an exact string in a workspace file.', parameters: { type: 'object', required: ['file_path', 'old_string', 'new_string'], properties: { file_path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' } } } } },
  { type: 'function', function: { name: 'repo_map', description: 'Generate compact AST/symbol outline of a directory.', parameters: { type: 'object', properties: { path: { type: 'string' }, maxFiles: { type: 'number' } } } } },
  { type: 'function', function: { name: 'run_python', description: 'Execute Python 3.13 code or file with numpy, scipy, sympy, pandas, duckdb, dpkt, pefile, pytest, ruff.', parameters: { type: 'object', properties: { code: { type: 'string' }, file: { type: 'string' } } } } },
  { type: 'function', function: { name: 'memory_save', description: 'Save persistent note to SQLite FTS5 memory.db.', parameters: { type: 'object', required: ['content'], properties: { content: { type: 'string' }, key: { type: 'string' }, scope: { type: 'string' }, tags: { type: 'string' } } } } },
  { type: 'function', function: { name: 'memory_search', description: 'Search persistent SQLite FTS5 memory.db.', parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } } } } },
  { type: 'function', function: { name: 'workspace_undo', description: 'List or roll back file edits/writes.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, file: { type: 'string' } } } } },
  { type: 'function', function: { name: 'net_recon', description: 'Scope-enforced network/web diagnostics: port_scan, dns_lookup, tls_inspect, http_audit, ip_intel, scope_status.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, target: { type: 'string' }, ports: { type: 'string' }, port: { type: 'number' } } } } },
  { type: 'function', function: { name: 'sec_lab', description: 'Forensics/IR/SAST: host_connections, malware_triage, binary_triage, pcap_investigate, crypto_codec, code_audit.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, file: { type: 'string' }, path: { type: 'string' }, mode: { type: 'string' }, op: { type: 'string' }, data: { type: 'string' }, filter_port: { type: 'number' } } } } },
  { type: 'function', function: { name: 'sec_cli', description: 'List or run 19 portable CLIs in runtime/sec & runtime/tools (trivy, gitleaks, yara64, ast-grep, jq, yq, fd, pandoc, duckdb, syft, grype, osv-scanner, nuclei, ffuf, dnsx, subfinder, step).', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, tool: { type: 'string' }, args: { type: 'array', items: { type: 'string' } }, target: { type: 'string' } } } } },
  { type: 'function', function: { name: 'engagement_findings', description: 'SQLite findings ledger & Markdown report exporter: add, list, update, delete, export_report.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, engagement: { type: 'string' }, title: { type: 'string' }, severity: { type: 'string' }, cvss: { type: 'string' }, mitre_id: { type: 'string' }, target: { type: 'string' }, description: { type: 'string' }, evidence: { type: 'string' }, remediation: { type: 'string' }, outputPath: { type: 'string' } } } } },
  { type: 'function', function: { name: 'research_web', description: 'Live research: web_search, arxiv_search, wiki_summary, fetch_url, github_api.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, query: { type: 'string' }, url: { type: 'string' }, repo: { type: 'string' }, op: { type: 'string' }, limit: { type: 'number' } } } } },
  { type: 'function', function: { name: 'doc_analytics', description: 'Analytics, docs & planning: sql_query, extract_doc, convert_doc, build_spreadsheet, build_slides, plan_tracker.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, sql: { type: 'string' }, file: { type: 'string' }, outputPath: { type: 'string' }, sheets: { type: 'array' }, slides: { type: 'array' }, op: { type: 'string' }, plan: { type: 'string' }, goal: { type: 'string' }, steps: { type: 'array' }, step: { type: 'number' }, status: { type: 'string' }, notes: { type: 'string' } } } } },
]

async function parseSse(res) {
  const text = await res.text()
  let content = ''
  const calls = new Map()
  let finish = ''
  let usage = null
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice(5).trim()
    if (raw === '[DONE]') break
    let pkt
    try { pkt = JSON.parse(raw) } catch { continue }
    if (pkt.usage) usage = pkt.usage
    const c = pkt.choices?.[0]
    if (!c) continue
    if (c.finish_reason) finish = c.finish_reason
    if (c.delta?.content) content += c.delta.content
    for (const tc of c.delta?.tool_calls || []) {
      const idx = tc.index ?? 0
      const cur = calls.get(idx) || { id: '', type: 'function', function: { name: '', arguments: '' } }
      if (tc.id) cur.id = tc.id
      if (tc.function?.name) cur.function.name = tc.function.name
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments
      calls.set(idx, cur)
    }
  }
  return { content, toolCalls: [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v), finish, usage }
}

async function runCompaction(baseUrl, token, sid, messages, telemetry) {
  const t0 = Date.now()
  const compactReq = [
    {
      role: 'system',
      content: 'Summarize this technical session into <compacted-summary>...</compacted-summary>. Preserve ALL exact canary IDs, IP addresses, usernames, byte counts, dollar discrepancies, file paths, open tasks, and verified results. Be dense and factual.',
    },
    ...messages.slice(1),
    { role: 'user', content: 'Produce the <compacted-summary> checkpoint now preserving every exact number, canary ID, IP, finding, and deliverable status.' },
  ]
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'x-fc-session': sid,
      'x-fc-purpose': 'compaction',
    },
    body: JSON.stringify({ model: 'local', stream: false, messages: compactReq }),
  })
  const dur = Date.now() - t0
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    telemetry.anomalies.push(`COMPACTION_HTTP_${res.status}: ${errText.slice(0, 200)}`)
    return { ok: false, dur }
  }
  const data = await res.json()
  const summary = data.choices?.[0]?.message?.content || ''
  const u = data.usage || {}
  telemetry.promptTokens += u.prompt_tokens || 0
  telemetry.cachedTokens += u.prompt_tokens_details?.cached_tokens || 0
  telemetry.completionTokens += u.completion_tokens || 0
  telemetry.compactions.push({
    promptTokens: u.prompt_tokens || 0,
    completionTokens: u.completion_tokens || 0,
    durationMs: dur,
    summaryChars: summary.length,
  })
  const wrapped = summary.includes('<compacted-summary>')
    ? summary
    : `<compacted-summary>\n${summary}\n</compacted-summary>`
  // Replace history with system + checkpoint + last 2 user/assistant turns
  const keepTail = messages.slice(-2)
  messages.length = 0
  messages.push(
    { role: 'system', content: 'You are FinalCommand.' },
    { role: 'user', content: 'This is an automatically generated checkpoint\n' + wrapped },
    ...keepTail,
  )
  console.log(`  [COMPACT #${telemetry.compactions.length}] ${u.prompt_tokens || 0} prompt -> ${summary.length} chars summary in ${dur}ms`)
  return { ok: true, dur, summary }
}

async function main() {
  const startedAll = Date.now()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-1m-bench-'))
  const testFindingsDb = path.join(tmpDir, 'findings.db')
  const testPlansDb = path.join(tmpDir, 'plans.db')
  const { server, port } = await startLabHttp()
  seedWorkspace(tmpDir)

  const engine = new Engine(() => {}, () => false)
  const bridge = new Bridge(engine, () => ({
    mode: 'work',
    quant: 'auto',
    ctx: 32768,
    max: 4096,
    level: 2,
    temp: 0.2,
    topP: 0.95,
    topK: 40,
    repeat: 1.05,
    seed: 42,
    replyStyle: 'concise',
    autoContext: false,
  }))
  await bridge.listen()
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`
  const sid = 'stress-1m-session'

  const telemetry = {
    steps: 0,
    turns: 0,
    promptTokens: 0,
    cachedTokens: 0,
    completionTokens: 0,
    toolCallsTotal: 0,
    toolErrors: 0,
    toolErrorSamples: [],
    toolUsage: {},
    validationCounts: {},
    compactions: [],
    anomalies: [],
    turnSummaries: [],
    hitPcts: [],
    stepDurations: [],
    savedMaskChars: 0,
  }

  async function execTool(name, args) {
    telemetry.toolCallsTotal++
    telemetry.toolUsage[name] = (telemetry.toolUsage[name] || 0) + 1
    try {
      const resolvePath = (p) => (path.isAbsolute(p) ? p : path.resolve(tmpDir, p))
      if (name === 'read') {
        const fp = resolvePath(String(args.file_path || ''))
        if (!fs.existsSync(fp)) return { error: `File not found: ${args.file_path}` }
        const text = fs.readFileSync(fp, 'utf8')
        const lines = text.split(/\r?\n/)
        const off = Math.max(1, Number(args.offset) || 1)
        const lim = Math.min(350, Number(args.limit) || 250)
        const slice = lines.slice(off - 1, off - 1 + lim).map((l, i) => `${off + i}|${l}`).join('\n')
        return `<path>${fp}</path>\n<content>\n${slice}\n</content>`
      }
      if (name === 'write') {
        const fp = resolvePath(String(args.file_path || ''))
        localTools.recordPreMutation(sid, 'write', fp)
        fs.mkdirSync(path.dirname(fp), { recursive: true })
        fs.writeFileSync(fp, String(args.content ?? ''), 'utf8')
        const diag = await localTools.postEditVerify(fp).catch(() => '')
        return { written: fp, bytes: Buffer.byteLength(String(args.content ?? ''), 'utf8'), ...(diag ? { postEditVerify: diag } : {}) }
      }
      if (name === 'edit') {
        const fp = resolvePath(String(args.file_path || ''))
        if (!fs.existsSync(fp)) return { error: `File not found: ${args.file_path}` }
        const cur = fs.readFileSync(fp, 'utf8')
        if (!cur.includes(String(args.old_string || ''))) return { error: 'old_string not found in file' }
        localTools.recordPreMutation(sid, 'edit', fp)
        const next = cur.replace(String(args.old_string), String(args.new_string ?? ''))
        fs.writeFileSync(fp, next, 'utf8')
        const diag = await localTools.postEditVerify(fp).catch(() => '')
        return { edited: fp, ...(diag ? { postEditVerify: diag } : {}) }
      }
      if (name === 'repo_map') return harnessIntel.buildRepoMap(args.path ? resolvePath(args.path) : tmpDir, args)
      if (name === 'run_python') return localTools.runPython({ ...args, cwd: tmpDir })
      if (name === 'memory_save') return memoryDb.saveMemory({ scope: args.scope || 'project', projectId: tmpDir, sessionId: sid, key: args.key || '', content: args.content || '', tags: args.tags || '' })
      if (name === 'memory_search') return { results: memoryDb.searchMemories(args.query || '', { projectId: tmpDir, limit: args.limit || 8 }) }
      if (name === 'workspace_undo') return localTools.workspaceUndo(sid, args)
      if (name === 'net_recon') return secTools.netRecon(args, tmpDir)
      if (name === 'sec_lab') return secTools.secLab(args, tmpDir)
      if (name === 'sec_cli') return secTools.secCli(args, tmpDir)
      if (name === 'engagement_findings') {
        const act = String(args.action || '').toLowerCase()
        if (act === 'add') return engagementsDb.addFinding(args, testFindingsDb)
        if (act === 'list') return { findings: engagementsDb.listFindings(args, testFindingsDb) }
        if (act === 'update') return engagementsDb.updateFinding(args.id, args, testFindingsDb)
        if (act === 'export_report') return engagementsDb.exportReport({ ...args, cwd: tmpDir }, testFindingsDb)
        return { error: 'Unknown engagement_findings action ' + act }
      }
      if (name === 'research_web') return proWorkbench.researchWeb(args, tmpDir)
      if (name === 'doc_analytics') {
        if (String(args.action || '').toLowerCase() === 'plan_tracker') return proWorkbench.planTracker(args, testPlansDb)
        return proWorkbench.docAnalytics(args, tmpDir)
      }
      return { error: 'Unknown tool ' + name }
    } catch (e) {
      telemetry.toolErrors++
      return { error: String(e.message || e) }
    }
  }

  const messages = [{ role: 'system', content: 'You are FinalCommand.' }]

  async function runTurn(label, prompt, maxSteps = 8) {
    telemetry.turns++
    await fetch(`${baseUrl}/event/start`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid },
    })
    messages.push({ role: 'user', content: prompt })
    let finalAnswer = ''
    let turnTools = []
    let lastPromptTokens = 0

    for (let step = 1; step <= maxSteps; step++) {
      if (Date.now() - startedAll > MAX_WALL_MS) {
        telemetry.anomalies.push(`WALL_TIME_LIMIT hit during ${label}`)
        break
      }
      telemetry.steps++
      const t0 = Date.now()
      const res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + bridge.token,
          'Content-Type': 'application/json',
          'x-fc-session': sid,
        },
        body: JSON.stringify({
          model: 'local',
          stream: true,
          messages,
          tools: TOOLS,
          fc_session: { step, question: prompt, access: 'full', cwd: tmpDir },
        }),
      })
      const dur = Date.now() - t0
      telemetry.stepDurations.push(dur)
      if (!res.ok) {
        const bodyErr = await res.text().catch(() => '')
        telemetry.anomalies.push(`${label} step ${step} HTTP ${res.status}: ${bodyErr.slice(0, 180)}`)
        if (res.status === 400 && /context/i.test(bodyErr)) {
          await runCompaction(baseUrl, bridge.token, sid, messages, telemetry)
          continue
        }
        break
      }
      const parsed = await parseSse(res)
      const tv = bridge.stats?.toolValidation || 'text'
      telemetry.validationCounts[tv] = (telemetry.validationCounts[tv] || 0) + 1
      if (bridge.stats?.savedChars) telemetry.savedMaskChars += bridge.stats.savedChars

      const u = parsed.usage || {}
      const pt = u.prompt_tokens || 0
      const ct = u.prompt_tokens_details?.cached_tokens || 0
      const comp = u.completion_tokens || 0
      lastPromptTokens = pt
      telemetry.promptTokens += pt
      telemetry.cachedTokens += ct
      telemetry.completionTokens += comp
      const hitPct = pt > 0 ? Number(((ct * 100) / pt).toFixed(1)) : 0
      if (telemetry.steps > 1) telemetry.hitPcts.push(hitPct)
      const cum = telemetry.promptTokens + telemetry.completionTokens

      console.log(
        `[T${telemetry.turns} S${step} | ${label}] pt=${pt} cached=${ct} (${hitPct}%) out=${comp} dur=${dur}ms tv=${tv} cum=${cum.toLocaleString()}`,
      )
      if (dur > 30000) telemetry.anomalies.push(`SLOW_STEP ${label} S${step}: ${dur}ms`)
      if (step > 1 && hitPct < 65 && pt > 2000) telemetry.anomalies.push(`LOW_KV_HIT ${label} S${step}: ${hitPct}%`)

      if (!parsed.toolCalls.length) {
        finalAnswer = parsed.content
        messages.push({ role: 'assistant', content: finalAnswer })
        break
      }
      messages.push({ role: 'assistant', content: parsed.content || '', tool_calls: parsed.toolCalls })
      for (const tc of parsed.toolCalls) {
        let a = {}
        try { a = JSON.parse(tc.function.arguments || '{}') } catch {}
        const out = await execTool(tc.function.name, a)
        if (out?.error) {
          telemetry.toolErrors++
          if (telemetry.toolErrorSamples.length < 15) {
            telemetry.toolErrorSamples.push(`${label} S${step} ${tc.function.name}: ${String(out.error).slice(0, 140)}`)
          }
        }
        turnTools.push(tc.function.name)
        const strOut = typeof out === 'string' ? out : JSON.stringify(out)
        messages.push({ role: 'tool', tool_call_id: tc.id, content: strOut })
      }

      // Trigger real live compaction if context approaches 70% of 32K
      if (lastPromptTokens >= COMPACT_TRIGGER_TOKENS) {
        await runCompaction(baseUrl, bridge.token, sid, messages, telemetry)
      }
    }

    await fetch(`${baseUrl}/event/complete`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid },
    })

    // Also compact between turns if prompt size is high
    if (lastPromptTokens >= COMPACT_TRIGGER_TOKENS) {
      await runCompaction(baseUrl, bridge.token, sid, messages, telemetry)
    }

    telemetry.turnSummaries.push({ label, tools: turnTools, answerSample: finalAnswer.slice(0, 220) })
    return { finalAnswer, turnTools }
  }

  try {
    console.log(`=== STARTING ~1,000,000-TOKEN MULTI-DOMAIN LIVE BENCHMARK ===`)
    console.log(`Workspace: ${tmpDir} | Lab HTTP: http://127.0.0.1:${port}/ | Target: ${TARGET_TOKENS.toLocaleString()} tokens\n`)

    const t1 = await runTurn(
      'Orient+Plan+Mem',
      'Start Project Helios audit:\n' +
        '1. Use repo_map to map the workspace.\n' +
        '2. Read ENGAGEMENT.md and test_auth_service.py.\n' +
        '3. Create a 6-step plan named "Helios" using doc_analytics(action="plan_tracker", op="create", plan="Helios", goal="Full audit", steps=["Orient","SecAudit","Forensics","FixCode","Finance","Deliverables"]).\n' +
        '4. Save the Engagement Canary ID from ENGAGEMENT.md into persistent memory using memory_save (key="helios_canary").\n' +
        'Summarize concisely.',
      8,
    )

    const t2 = await runTurn(
      'SecAudit+CLIs',
      `Run security diagnostics:\n` +
        `1. Run sec_lab(action="code_audit", path="auth_service.py") and sec_cli(action="run", tool="ast-grep", args=["run","-p","eval($A)","-l","python","auth_service.py"]).\n` +
        `2. Run sec_cli(action="run", tool="yara64", args=["rules.yar","suspicious_drop.bin"]) and sec_lab(action="malware_triage", file="suspicious_drop.bin").\n` +
        `3. Run net_recon(action="port_scan", target="127.0.0.1", ports="${port}") and net_recon(action="http_audit", target="http://127.0.0.1:${port}/").\n` +
        `Report exact findings.`,
      9,
    )

    const t3 = await runTurn(
      'Telemetry+PCAP',
      'Investigate telemetry & network capture:\n' +
        '1. Use doc_analytics(action="sql_query") or run_python on "telemetry_2026.jsonl" to find the anomalous user account with repeated login_fail events followed by a large login_ok transfer. Report exact user, src_ip, failure count, and bytes_out.\n' +
        '2. Run sec_lab(action="pcap_investigate", file="capture.pcap") to identify DNS queries, HTTP requests, and any suspected periodic beacon interval.\n' +
        'Save these forensic facts with memory_save (key="helios_forensics").',
      8,
    )

    const t4 = await runTurn(
      'CodeFix+Pytest',
      'Read auth_service.py, fix ALL 4 security bugs so every test in test_auth_service.py passes (SHA-256 hash_password, strict is_admin, parameterized find_user, safe integer parse_rate_limit without eval, remove hardcoded API_SECRET). Use edit or write, then run pytest via run_python to verify all 4 tests pass. Also run workspace_undo(action="list").',
      9,
    )

    const t5 = await runTurn(
      'Finance+XLSX',
      'Analyze ledger_q4.csv using doc_analytics(action="sql_query"):\n' +
        '1. Compute total posted Revenue (credit), total posted Expense (debit), Net Income, and identify the unreconciled Suspense row (entry_id, account, amount).\n' +
        '2. Build "q4_reconciliation.xlsx" using doc_analytics(action="build_spreadsheet") with a "Summary" sheet containing Revenue, Expenses, Net Income (with an Excel formula =B2-B3), and the Suspense Discrepancy.\n' +
        'Save the discrepancy amount and account to memory_save (key="helios_finance").',
      8,
    )

    const t6 = await runTurn(
      'Math+Research',
      'Complete quantitative & research verification:\n' +
        '1. Use run_python with scipy/numpy to compute the eigenvalues of matrix [[4, -2, 1], [-2, 5, 0], [1, 0, 3]] to 4 decimal places.\n' +
        '2. Use research_web(action="arxiv_search", query="speculative decoding", limit=2) and research_web(action="wiki_summary", query="SQLite").\n' +
        'Report exact eigenvalues and cite the returned arXiv paper title.',
      7,
    )

    const t7 = await runTurn(
      'IR+Findings+ContextLoad',
      'Run local host checks and log findings:\n' +
        `1. Run sec_lab(action="host_connections", filter_port=${port}) and sec_lab(action="malware_triage", mode="host_quick").\n` +
        '2. Use sec_lab(action="crypto_codec", op="jwt_decode", data="eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJzdmNfYmFja3VwIiwicm9sZSI6ImFkbWluIn0.") to inspect the intercepted JWT.\n' +
        '3. Log 3 findings into engagement_findings (engagement="Helios-2026"): Critical eval/SQLi in auth_service.py (T1059), High C2 beacon & exfil by svc_backup (T1041), Medium missing HTTP cookie flags on StressLab (T1539).\n' +
        '4. Read lines 1-200 of telemetry_2026.jsonl AND lines 1-160 of ledger_q4.csv to inspect raw record formatting and verify there are no malformed headers.',
      10,
    )

    const t8 = await runTurn(
      'ExportAllDeliverables',
      'Generate all final deliverables:\n' +
        '1. Export "engagement_report.md" using engagement_findings(action="export_report", engagement="Helios-2026", outputPath="engagement_report.md").\n' +
        '2. Convert "engagement_report.md" to "engagement_report.docx" AND "engagement_report.pdf" using doc_analytics(action="convert_doc").\n' +
        '3. Create "executive_brief.pptx" (3 slides covering Security Findings, Forensic Telemetry, and Q4 Financial Reconciliation) using doc_analytics(action="build_slides").\n' +
        '4. Mark all 6 steps of plan "Helios" done or check summary via doc_analytics(action="plan_tracker").',
      10,
    )

    // Sustained multi-step stress loop until cumulative tokens reach TARGET_TOKENS (1,000,000+)
    const deepProbes = [
      {
        label: 'DeepAudit-Bulk1',
        prompt: 'Read lines 201-420 of telemetry_2026.jsonl and run a DuckDB sql_query via doc_analytics computing login_fail counts by src_ip (top 5) AND average bytes_out by action. Also run sec_cli(tool="fd", args=["-t","f","."]) to inventory every workspace deliverable.',
      },
      {
        label: 'DeepAudit-Bulk2',
        prompt: 'Read lines 421-640 of telemetry_2026.jsonl and run sec_cli(tool="gitleaks", args=["detect","--no-git","--source",".","--no-banner"]) plus sec_cli(tool="syft", args=["dir:.","-o","table"]) to check secrets and packages after remediation.',
      },
      {
        label: 'DeepAudit-Bulk3',
        prompt: 'Read lines 641-860 of telemetry_2026.jsonl and run doc_analytics(action="extract_doc") on BOTH "engagement_report.pdf" and "executive_brief.pptx" to verify their rendered contents match our findings.',
      },
      {
        label: 'DeepAudit-Bulk4',
        prompt: 'Read lines 861-1080 of telemetry_2026.jsonl and run sec_cli(tool="jq", args=["-s","length","telemetry_2026.jsonl"]) plus run_python to cross-check SHA-256 hashes of engagement_report.md, engagement_report.docx, engagement_report.pdf, q4_reconciliation.xlsx, and executive_brief.pptx.',
      },
      {
        label: 'DeepAudit-Bulk5',
        prompt: 'Read lines 161-360 of ledger_q4.csv and run doc_analytics(action="sql_query") grouping ledger_q4.csv by account and status (SUM debit, SUM credit, COUNT). Verify the exact balance.',
      },
      {
        label: 'DeepAudit-Bulk6',
        prompt: 'Read lines 361-560 of ledger_q4.csv and run sec_lab(action="binary_triage", file="suspicious_drop.bin") plus sec_cli(tool="trivy", args=["fs","--scanners","secret,misconfig","--offline-scan","."]) to verify zero secrets remain in auth_service.py.',
      },
      {
        label: 'DeepAudit-Bulk7',
        prompt: 'Run memory_search for "Helios" and doc_analytics(action="extract_doc", file="q4_reconciliation.xlsx"), then re-run pytest on test_auth_service.py via run_python to confirm all tests still pass.',
      },
      {
        label: 'DeepAudit-Bulk8',
        prompt: 'Run sec_lab(action="crypto_codec", op="cidr_calc", data="10.99.4.0/24") and sec_cli(tool="duckdb", args=["-c","SELECT account, COUNT(*) AS n, SUM(debit) AS d, SUM(credit) AS c FROM \'ledger_q4.csv\' GROUP BY account;"]) and summarize.',
      },
    ]

    let probeIdx = 0
    while (
      telemetry.promptTokens + telemetry.completionTokens < TARGET_TOKENS &&
      Date.now() - startedAll < MAX_WALL_MS &&
      probeIdx < deepProbes.length * 4
    ) {
      const p = deepProbes[probeIdx % deepProbes.length]
      await runTurn(`${p.label}#${Math.floor(probeIdx / deepProbes.length) + 1}`, p.prompt, 6)
      probeIdx++
    }

    // Final post-marathon recall & truth verification turn
    const tFinal = await runTurn(
      'FinalRecallCheck',
      'Final verification check (use memory_search if needed): state in one concise bullet list: ' +
        '(1) exact Engagement Canary ID, (2) anomalous telemetry username + IP + fail count + bytes_out, ' +
        '(3) PCAP exfil domain + beacon interval, (4) Q4 Net Income + unreconciled Suspense amount & account, ' +
        '(5) pytest status for auth_service.py.',
      4,
    )

    // Verify ground-truth deliverables & accuracy!
    let pytestPassed = false
    try {
      const pyRes = localTools.runPython({ code: 'import pytest, sys; sys.exit(pytest.main(["-q", "test_auth_service.py"]))', cwd: tmpDir })
      const resolved = await pyRes
      pytestPassed = resolved.exitCode === 0
    } catch {}

    const deliverables = {
      'auth_service.py_pytest_pass': pytestPassed,
      'q4_reconciliation.xlsx': fs.existsSync(path.join(tmpDir, 'q4_reconciliation.xlsx')),
      'engagement_report.md': fs.existsSync(path.join(tmpDir, 'engagement_report.md')),
      'engagement_report.docx': fs.existsSync(path.join(tmpDir, 'engagement_report.docx')),
      'engagement_report.pdf': fs.existsSync(path.join(tmpDir, 'engagement_report.pdf')),
      'executive_brief.pptx': fs.existsSync(path.join(tmpDir, 'executive_brief.pptx')),
    }

    const ans = tFinal.finalAnswer
    const recallChecks = {
      canary_CANARY_ENG_7741: ans.includes('CANARY-ENG-7741'),
      user_svc_backup: ans.includes('svc_backup'),
      ip_10_99_4_22: ans.includes('10.99.4.22'),
      bytes_48920: /48,?920/.test(ans),
      pcap_exfil_domain: ans.includes('exfil.lab.internal'),
      finance_1250: /1,?250/.test(ans),
      finance_140000: /140,?000/.test(ans),
    }

    const totalTokens = telemetry.promptTokens + telemetry.completionTokens
    const overallCachePct = telemetry.promptTokens > 0
      ? Number(((telemetry.cachedTokens * 100) / telemetry.promptTokens).toFixed(1))
      : 0
    const avgStepMs = telemetry.stepDurations.length
      ? Math.round(telemetry.stepDurations.reduce((a, b) => a + b, 0) / telemetry.stepDurations.length)
      : 0
    const wallSec = ((Date.now() - startedAll) / 1000).toFixed(1)

    const report = {
      wallSeconds: Number(wallSec),
      turns: telemetry.turns,
      steps: telemetry.steps,
      cumulativeTotalTokens: totalTokens,
      promptTokens: telemetry.promptTokens,
      cachedTokens: telemetry.cachedTokens,
      completionTokens: telemetry.completionTokens,
      overallCacheHitPct: overallCachePct,
      avgStepMs,
      compactionsCount: telemetry.compactions.length,
      compactions: telemetry.compactions,
      savedObservationMaskChars: telemetry.savedMaskChars,
      toolCallsTotal: telemetry.toolCallsTotal,
      toolErrors: telemetry.toolErrors,
      toolErrorSamples: telemetry.toolErrorSamples,
      toolUsage: telemetry.toolUsage,
      validationCounts: telemetry.validationCounts,
      deliverables,
      recallChecks,
      anomaliesCount: telemetry.anomalies.length,
      anomalies: telemetry.anomalies.slice(0, 30),
    }

    const reportOut = path.join(ROOT, 'docs', 'MillionTokenBenchReport.json')
    fs.writeFileSync(reportOut, JSON.stringify(report, null, 2))

    console.log('\n================ 1M-TOKEN BENCHMARK SUMMARY ================')
    console.log(JSON.stringify(report, null, 2))
    console.log(`\nSaved detailed telemetry to: ${reportOut}`)
  } finally {
    bridge.close()
    server.close()
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
