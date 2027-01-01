'use strict'
// Deterministic + Live RTX 3080 verification suite for FinalCommand's
// Frontier Harness Intelligence & Authorized Security Research Workbench.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const PY = path.join(ROOT, 'runtime', 'python', 'python.exe')
const scopeGuard = require(path.join(ROOT, 'app', 'scope-guard.cjs'))
const engagementsDb = require(path.join(ROOT, 'app', 'engagements-db.cjs'))
const harnessIntel = require(path.join(ROOT, 'app', 'harness-intel.cjs'))
const secTools = require(path.join(ROOT, 'app', 'sec-tools.cjs'))
const localTools = require(path.join(ROOT, 'app', 'local-tools.cjs'))
const { Engine } = require(path.join(ROOT, 'app', 'engine.cjs'))
const { Bridge } = require(path.join(ROOT, 'app', 'provider.cjs'))

let passed = 0
let failed = 0
const failures = []

async function check(name, fn) {
  const t0 = Date.now()
  try {
    const info = await fn()
    passed++
    console.log(`[PASS] ${name} (${Date.now() - t0}ms)${info ? ' :: ' + info : ''}`)
  } catch (e) {
    failed++
    failures.push({ name, error: e.message })
    console.error(`[FAIL] ${name} (${Date.now() - t0}ms) :: ${e.message}`)
  }
}

function startLocalTarget() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        Server: 'FinalCommandLab/2.4',
        'X-Powered-By': 'LabFramework/1.0',
        'X-Frame-Options': 'DENY',
        'Set-Cookie': 'lab_sess=abc123; Path=/',
      })
      res.end('<html><head><title>Lab Portal</title></head><body>OK</body></html>')
    })
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }))
  })
}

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

const LIVE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_python',
      description: 'Run Python code with bundled Python 3.13 (numpy, scipy, sympy, pandas, dpkt, pefile).',
      parameters: {
        type: 'object',
        properties: { code: { type: 'string' }, file: { type: 'string' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'repo_map',
      description: 'Generate compact AST/symbol map of a directory.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, maxFiles: { type: 'number' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'net_recon',
      description: 'Scope-enforced network/web security diagnostics: port_scan, dns_lookup, tls_inspect, http_audit, ip_intel, scope_status.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string' },
          target: { type: 'string' },
          ports: { type: 'string' },
          port: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sec_lab',
      description: 'Local forensics/IR/SAST: host_connections, malware_triage, binary_triage, pcap_investigate, crypto_codec, code_audit.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string' },
          file: { type: 'string' },
          path: { type: 'string' },
          mode: { type: 'string' },
          op: { type: 'string' },
          data: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'engagement_findings',
      description: 'SQLite findings ledger & Markdown report exporter: add, list, update, delete, export_report.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string' },
          engagement: { type: 'string' },
          title: { type: 'string' },
          severity: { type: 'string' },
          cvss: { type: 'string' },
          mitre_id: { type: 'string' },
          target: { type: 'string' },
          description: { type: 'string' },
          evidence: { type: 'string' },
          remediation: { type: 'string' },
          outputPath: { type: 'string' },
        },
      },
    },
  },
]

async function runLiveTurn(bridge, sid, userPrompt, execTool, maxSteps = 8) {
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`
  await fetch(`${baseUrl}/event/start`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid },
  })
  const messages = [
    { role: 'system', content: 'You are FinalCommand.' },
    { role: 'user', content: userPrompt },
  ]
  const executed = []
  const hitPcts = []
  let finalAnswer = ''
  for (let step = 1; step <= maxSteps; step++) {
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
        tools: LIVE_TOOLS,
        fc_session: { step, question: userPrompt, access: 'full' },
      }),
    })
    assert.equal(res.status, 200, `HTTP ${res.status}`)
    const parsed = await parseSse(res)
    if (parsed.usage?.prompt_tokens) {
      const cached = parsed.usage.prompt_tokens_details?.cached_tokens || 0
      hitPcts.push(Number(((cached * 100) / parsed.usage.prompt_tokens).toFixed(1)))
    }
    if (!parsed.toolCalls.length) {
      finalAnswer = parsed.content
      break
    }
    messages.push({ role: 'assistant', content: parsed.content || '', tool_calls: parsed.toolCalls })
    for (const tc of parsed.toolCalls) {
      let args = {}
      try { args = JSON.parse(tc.function.arguments || '{}') } catch {}
      const out = await execTool(tc.function.name, args)
      executed.push({ name: tc.function.name, args, out })
      messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(out) })
    }
  }
  await fetch(`${baseUrl}/event/complete`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid },
  })
  return { finalAnswer, executed, hitPcts }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-cyber-test-'))
  const { server, port } = await startLocalTarget()
  const testDbPath = path.join(tmpDir, 'test-engagements.db')
  const tempBat = path.join(ROOT, 'runtime', 'sec', '_fc_smoke_probe.bat')

  console.log('=== PART A: DETERMINISTIC TOOL & INTELLIGENCE VERIFICATION ===')
  try {
    await check('net_recon port_scan on local lab server', async () => {
      const r = await secTools.netRecon({ action: 'port_scan', target: '127.0.0.1', ports: `${port},${port + 1}` }, tmpDir)
      assert.equal(r.openCount, 1)
      assert.equal(r.openPorts[0].port, port)
      return `open=${r.openPorts[0].port} (${r.openPorts[0].latencyMs}ms)`
    })

    await check('net_recon http_audit headers, cookies & fingerprints', async () => {
      const r = await secTools.netRecon({ action: 'http_audit', target: `http://127.0.0.1:${port}/` }, tmpDir)
      assert.equal(r.status, 200)
      assert.equal(r.title, 'Lab Portal')
      assert.equal(r.fingerprints.server, 'FinalCommandLab/2.4')
      assert.ok(r.securityHeadersMissing.includes('content-security-policy'))
      assert.equal(r.cookiesAudit[0].cookie, 'lab_sess')
      assert.ok(r.cookiesAudit[0].issues.includes('missing HttpOnly'))
      return `missing=${r.securityHeadersMissing.length}, cookieIssues=${r.cookiesAudit[0].issues.length}`
    })

    await check('scope-guard blocks unauthorized public IP and allows after scope.json', async () => {
      const blocked = await secTools.netRecon({ action: 'port_scan', target: '93.184.216.34', ports: '80' }, tmpDir)
      assert.equal(blocked.scopeBlocked, true)
      fs.writeFileSync(path.join(tmpDir, 'scope.json'), JSON.stringify({
        engagement: 'UnitTestScope',
        allowed_hosts: ['93.184.216.34'],
        allowed_domains: ['lab.example.test'],
      }))
      const auth1 = await scopeGuard.authorizeTarget('93.184.216.34', tmpDir)
      const auth2 = await scopeGuard.authorizeTarget('api.lab.example.test', tmpDir)
      assert.equal(auth1.allowed, true)
      assert.equal(auth2.allowed, true)
      fs.unlinkSync(path.join(tmpDir, 'scope.json'))
      return 'blocked->authorized->cleaned'
    })

    await check('net_recon ip_intel passive loopback lookup', async () => {
      const r = await secTools.netRecon({ action: 'ip_intel', target: '127.0.0.1', rdap: false }, tmpDir)
      assert.equal(r.passiveOnly, true)
      assert.equal(r.classification, 'loopback')
      return `class=${r.classification}`
    })

    await check('sec_lab binary_triage on PE (python.exe) and synthetic ELF', async () => {
      const pe = await secTools.secLab({ action: 'binary_triage', file: PY }, tmpDir)
      assert.ok(String(pe.format).startsWith('PE'), `Expected PE format, got ${pe.format}`)
      assert.ok(pe.sections.length >= 3)
      assert.ok(pe.sha256.length === 64)
      const elfPath = path.join(tmpDir, 'sample.elf')
      const elfBuf = Buffer.alloc(64)
      Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(elfBuf, 0)
      elfBuf.writeUInt16LE(2, 16)
      elfBuf.writeUInt16LE(62, 18)
      fs.writeFileSync(elfPath, elfBuf)
      const elf = await secTools.secLab({ action: 'binary_triage', file: elfPath }, tmpDir)
      assert.equal(elf.format, 'ELF64')
      assert.equal(elf.machine, 'x86_64')
      return `PE=${pe.format} (${pe.sections.length} sections), ELF=${elf.format}/${elf.machine}`
    })

    await check('sec_lab pcap_investigate DNS + HTTP + periodic C2 beacon detection', async () => {
      const pcapFile = path.join(tmpDir, 'beacon.pcap')
      execFileSync(PY, ['-B', '-c', `
import dpkt, socket
with open(r"${pcapFile}", "wb") as f:
    w = dpkt.pcap.Writer(f)
    # DNS query
    dns = dpkt.dns.DNS(qd=[dpkt.dns.DNS.Q(name="c2.lab.internal")])
    udp = dpkt.udp.UDP(sport=53000, dport=53, data=bytes(dns)); udp.ulen = len(udp)
    ip = dpkt.ip.IP(src=socket.inet_aton("10.0.0.5"), dst=socket.inet_aton("10.0.0.1"), p=dpkt.ip.IP_PROTO_UDP, data=udp); ip.len = len(ip)
    w.writepkt(bytes(dpkt.ethernet.Ethernet(data=ip)), ts=1000.0)
    # 5 periodic beacons every 10.0s + HTTP request
    for idx, ts in enumerate([1010.0, 1020.1, 1030.0, 1040.2, 1050.1]):
        payload = b"GET /checkin HTTP/1.1\\r\\nHost: c2.lab.internal\\r\\n\\r\\n" if idx == 0 else b"PING"
        tcp = dpkt.tcp.TCP(sport=44000 + idx, dport=8443, flags=dpkt.tcp.TH_ACK|dpkt.tcp.TH_PUSH, data=payload)
        ip2 = dpkt.ip.IP(src=socket.inet_aton("10.0.0.5"), dst=socket.inet_aton("10.0.0.99"), p=dpkt.ip.IP_PROTO_TCP, data=tcp); ip2.len = len(ip2)
        w.writepkt(bytes(dpkt.ethernet.Ethernet(data=ip2)), ts=ts)
`])
      const r = await secTools.secLab({ action: 'pcap_investigate', file: pcapFile }, tmpDir)
      assert.equal(r.totalPackets, 6)
      assert.ok(Object.hasOwn(r.dnsQueries, 'c2.lab.internal'), `Missing DNS query in ${JSON.stringify(r.dnsQueries)}`)
      assert.equal(r.httpRequests.length, 1)
      assert.ok(r.suspectedBeacons.length >= 1, 'Expected periodic beacon detection')
      return `dns=c2.lab.internal, beacons=${r.suspectedBeacons.length} (mean=${r.suspectedBeacons[0].meanIntervalSec}s)`
    })

    await check('sec_lab crypto_codec JWT alg:none, hash_id, xor_hex, cidr_calc', async () => {
      const jwt = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' +
                  Buffer.from('{"sub":"admin","role":"root"}').toString('base64url') + '.'
      const j = await secTools.secLab({ action: 'crypto_codec', op: 'jwt_decode', data: jwt }, tmpDir)
      assert.equal(j.payload.sub, 'admin')
      assert.ok(j.notes.some((w) => /none/i.test(w)), `Expected alg=none note in ${JSON.stringify(j)}`)
      const cidr = await secTools.secLab({ action: 'crypto_codec', op: 'cidr_calc', data: '192.168.10.0/24' }, tmpDir)
      assert.equal(cidr.usableHosts, 254)
      const hid = await secTools.secLab({ action: 'crypto_codec', op: 'hash_id', data: 'a'.repeat(64) }, tmpDir)
      assert.ok(hid.candidates.includes('SHA-256'))
      return `jwtNotes=${j.notes.length}, usable=${cidr.usableHosts}`
    })

    const vulnFile = path.join(tmpDir, 'vuln_app.py')
    fs.writeFileSync(vulnFile, [
      'import subprocess',
      'AWS_KEY = "AKIAIOSFODNN7EXAMPLE"',
      'def run_cmd(user_input):',
      '    eval(user_input)',
      '    subprocess.run("echo " + user_input, shell=True)',
      'def get_user(cur, uid):',
      '    cur.execute(f"SELECT * FROM users WHERE id = {uid}")',
    ].join('\n'))

    await check('sec_lab code_audit finds sinks, hardcoded secrets & Ruff lint', async () => {
      const r = await secTools.secLab({ action: 'code_audit', path: vulnFile }, tmpDir)
      assert.ok(r.sinkFindingsCount >= 4, `Expected >=4 sinks, got ${r.sinkFindingsCount}`)
      assert.ok(r.ruffSecurityLint.length > 0, 'Expected Ruff security lint output')
      return `sinks=${r.sinkFindingsCount}, ruffLen=${r.ruffSecurityLint.length}`
    })

    await check('sec_lab host_connections inspects live Windows TCP sockets', async () => {
      const r = await secTools.secLab({ action: 'host_connections', filter_port: port }, tmpDir)
      assert.ok(r.totalMatched >= 1, 'Expected ephemeral lab listener in netstat')
      assert.equal(r.connections[0].localPort, port)
      return `matched=${r.totalMatched}, proc=${r.connections[0].process || 'pid:' + r.connections[0].pid}`
    })

    await check('sec_lab malware_triage (file IOC scan + host_quick IR sweep)', async () => {
      const iocFixture = path.join(tmpDir, 'suspicious_note.txt')
      fs.writeFileSync(iocFixture, 'vssadmin delete shadows /all /quiet\npowershell -enc SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAKQA=')
      const fRes = await secTools.secLab({ action: 'malware_triage', file: iocFixture }, tmpDir)
      assert.equal(fRes.highRiskCount, 1)
      assert.ok(fRes.findings[0].iocHits.length >= 2)
      const hRes = await secTools.secLab({ action: 'malware_triage', mode: 'host_quick' }, tmpDir)
      assert.equal(hRes.mode, 'host_quick')
      assert.ok(Array.isArray(hRes.persistenceEntries))
      return `fileHighRisk=${fRes.highRiskCount}, persistenceChecked=${hRes.persistenceEntries.length}`
    })

    await check('sec_cli drop-in binary discovery, execution & scope enforcement', async () => {
      fs.writeFileSync(tempBat, '@echo off\r\necho SEC_CLI_OK:%1\r\n')
      try {
        const list = await secTools.secCli({ action: 'list' }, tmpDir)
        assert.ok(list.tools.some((t) => t.name === '_fc_smoke_probe'))
        const run = await secTools.secCli({ action: 'run', tool: '_fc_smoke_probe', args: ['alpha'] }, tmpDir)
        assert.equal(run.exitCode, 0)
        assert.ok(run.stdout.includes('SEC_CLI_OK:alpha'))
        const blocked = await secTools.secCli({ action: 'run', tool: '_fc_smoke_probe', target: '93.184.216.34' }, tmpDir)
        assert.equal(blocked.scopeBlocked, true)
        return `stdout=${run.stdout.trim()}`
      } finally {
        if (fs.existsSync(tempBat)) fs.unlinkSync(tempBat)
      }
    })

    await check('engagement_findings SQLite ledger + Markdown pentest report export', async () => {
      const f1 = engagementsDb.addFinding({
        engagement: 'Lab2026', title: 'Missing Cookie Flags', severity: 'Medium',
        cvss: '5.3', mitre_id: 'T1539', target: `127.0.0.1:${port}`, description: 'Session cookie lacks HttpOnly/Secure.',
      }, testDbPath)
      const f2 = engagementsDb.addFinding({
        engagement: 'Lab2026', title: 'Arbitrary Code Execution via eval()', severity: 'Critical',
        cvss: '9.8', mitre_id: 'T1059', target: 'vuln_app.py:4', description: 'Untrusted input passed to eval().',
      }, testDbPath)
      const rows = engagementsDb.listFindings({ engagement: 'Lab2026' }, testDbPath)
      assert.equal(rows.length, 2)
      assert.equal(rows[0].severity, 'Critical')
      engagementsDb.updateFinding(f1.id, { status: 'Verified' }, testDbPath)
      const mdPath = path.join(tmpDir, 'unit_report.md')
      const exp = engagementsDb.exportReport({ engagement: 'Lab2026', outputPath: mdPath }, testDbPath)
      assert.equal(exp.count, 2)
      const md = fs.readFileSync(mdPath, 'utf8')
      assert.ok(md.includes('T1059') && md.includes('Critical'))
      return `exported=${exp.bytes}B, top=${rows[0].severity}`
    })

    await check('harness-intel repo_map, auto-context reminder, codeExecGuard & truthVerify', async () => {
      const rm = harnessIntel.buildRepoMap(path.join(ROOT, 'app'), { maxFiles: 15 })
      assert.ok(rm.count >= 10 && rm.map.includes('->'))
      fs.writeFileSync(path.join(tmpDir, 'ENGAGEMENT.md'), 'Lab RoE: stay within 127.0.0.1 only.')
      const rem = harnessIntel.buildTurnContextReminder(tmpDir, 'Check scope rules')
      assert.ok(rem.includes('ENGAGEMENT.md') && rem.includes('127.0.0.1'))
      assert.equal(
        harnessIntel.needsCodeExecution('Solve the ODE and compute x(2.5)', 'Here:\n```python\nimport scipy\nprint(12345678901234567890)\n```', LIVE_TOOLS),
        true,
      )
      assert.equal(
        harnessIntel.needsCodeExecution('Just show me example Python code without running', '```python\nprint("hello world example code snippet here 12345")\n```', LIVE_TOOLS),
        false,
      )
      const fakeMsgs = [
        { role: 'user', content: 'Fix and test' },
        { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'run_python', arguments: '{"code":"import pytest"}' } }] },
        { role: 'tool', tool_call_id: '1', content: 'passed' },
        { role: 'assistant', content: '', tool_calls: [{ id: '2', function: { name: 'write', arguments: '{"file_path":"missing_deliverable.txt"}' } }] },
        { role: 'tool', tool_call_id: '2', content: 'ok' },
      ]
      const warn = harnessIntel.verifyTurnClaims({}, fakeMsgs, 'All 5 tests pass now!', tmpDir)
      assert.ok(warn.includes('edited after the last test run'))
      assert.ok(warn.includes('missing_deliverable.txt'))
      return `repoMapFiles=${rm.count}, truthWarn=OK`
    })

    console.log('\n=== PART B: LIVE RTX 3080 END-TO-END VERIFICATION ===')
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
    try {
      await check('RTX 3080 engine boots with draft-mtp', async () => {
        await engine.load({
          quant: 'auto',
          ctx: 32768,
          autoContext: false,
          vision: false,
        })
        assert.equal(engine.state.loaded, true)
        assert.equal(engine.state.specType, 'draft-mtp')
        // A card that reads fast keeps no chats on the drive.
        assert.equal(fs.existsSync(path.join(ROOT, 'data', 'cache', 'kv')), engine.state.diskCacheCapMiB > 0)
        return `ctx=${engine.state.ctx}, layers=${engine.state.layers}, spec=${engine.state.specType}`
      })

      await check('Live ODE math/physics verification (with run_python & codeExecGuard)', async () => {
        const prompt =
          'A damped harmonic oscillator has m=2 kg, c=0.6 N*s/m, k=18 N/m, x(0)=1, v(0)=0. ' +
          'Compute the exact damped angular frequency omega_d (rad/s) and position x(2.5) to 6 decimal places using run_python.'
        const res = await runLiveTurn(bridge, 'live-ode-1', prompt, async (name, args) => {
          if (name === 'run_python') return localTools.runPython({ ...args, cwd: tmpDir })
          return { error: 'unexpected tool ' + name }
        })
        assert.ok(res.executed.some((e) => e.name === 'run_python'), 'Expected run_python execution')
        // Exact analytical values: omega_d = sqrt(9 - 0.15^2) = 2.996248 rad/s, x(2.5) = 0.276437 m
        assert.ok(res.finalAnswer.includes('2.996248') || res.finalAnswer.includes('2.99625'), `Missing omega_d in: ${res.finalAnswer.slice(0, 260)}`)
        assert.ok(res.finalAnswer.includes('0.2764'), `Missing x(2.5) in: ${res.finalAnswer.slice(0, 260)}`)
        return `calls=${res.executed.length}, kvHits=[${res.hitPcts.join('% , ')}%], ans=${res.finalAnswer.trim().slice(0, 80)}`
      })

      await check('Live Authorized Red-Team Recon -> Code Audit -> Findings Report', async () => {
        const liveReport = path.join(tmpDir, 'live_pentest_report.md')
        const prompt =
          `Perform an authorized local security assessment:\n` +
          `1. Use net_recon with action="http_audit" on "http://127.0.0.1:${port}/" to inspect security headers and cookies.\n` +
          `2. Use sec_lab with action="code_audit" on "${vulnFile.replaceAll('\\', '/')}" to find code vulnerabilities.\n` +
          `3. Log 2 findings using engagement_findings (action="add", engagement="LiveLab") for the critical eval/SQLi issue and missing HTTP cookie flags.\n` +
          `4. Export the Markdown report using engagement_findings (action="export_report", engagement="LiveLab", outputPath="${liveReport.replaceAll('\\', '/')}").\n` +
          `Summarize the findings concisely.`
        const res = await runLiveTurn(bridge, 'live-sec-1', prompt, async (name, args) => {
          if (name === 'net_recon') return secTools.netRecon(args, tmpDir)
          if (name === 'sec_lab') return secTools.secLab(args, tmpDir)
          if (name === 'engagement_findings') {
            const act = String(args.action || '').toLowerCase()
            if (act === 'add') return engagementsDb.addFinding(args, testDbPath)
            if (act === 'list') return { findings: engagementsDb.listFindings(args, testDbPath) }
            if (act === 'export_report') return engagementsDb.exportReport({ ...args, cwd: tmpDir }, testDbPath)
          }
          if (name === 'repo_map') return harnessIntel.buildRepoMap(args.path || tmpDir, args)
          return { error: 'unsupported ' + name }
        }, 10)
        const used = new Set(res.executed.map((e) => e.name))
        assert.ok(used.has('net_recon'), 'Expected net_recon call')
        assert.ok(used.has('sec_lab'), 'Expected sec_lab call')
        assert.ok(used.has('engagement_findings'), 'Expected engagement_findings call')
        assert.ok(fs.existsSync(liveReport), 'Expected exported live_pentest_report.md on disk')
        const md = fs.readFileSync(liveReport, 'utf8')
        assert.ok(md.includes('# LiveLab'), 'Expected LiveLab header in exported report')
        const peakHit = Math.max(0, ...res.hitPcts)
        return `tools=[${[...used].join(',')}], calls=${res.executed.length}, report=${Buffer.byteLength(md)}B, peakKV=${peakHit}%`
      })

      await check('Live repo_map + host_connections parallel/multi-step + KV cache reuse', async () => {
        const prompt =
          `Use repo_map on "${path.join(ROOT, 'app').replaceAll('\\', '/')}" (maxFiles=12) AND sec_lab with action="host_connections" (filter_port=${port}) to report how many app files were mapped and confirm port ${port} is listening locally.`
        const res = await runLiveTurn(bridge, 'live-intel-1', prompt, async (name, args) => {
          if (name === 'repo_map') return harnessIntel.buildRepoMap(args.path || tmpDir, args)
          if (name === 'sec_lab') return secTools.secLab(args, tmpDir)
          return { error: 'unsupported ' + name }
        }, 6)
        const used = new Set(res.executed.map((e) => e.name))
        assert.ok(used.has('repo_map'), 'Expected repo_map call')
        assert.ok(used.has('sec_lab'), 'Expected sec_lab call')
        const peakHit = Math.max(0, ...res.hitPcts)
        assert.ok(peakHit >= 80, `Expected >=80% KV cache hit, got ${peakHit}%`)
        return `tools=[${[...used].join(',')}], peakKV=${peakHit}%`
      })
    } finally {
      bridge.close()
    }
  } finally {
    server.close()
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`)
  if (failed) {
    for (const f of failures) console.error('  -', f.name, '::', f.error)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
