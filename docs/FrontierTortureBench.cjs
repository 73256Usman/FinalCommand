'use strict'
// 10-Pillar Frontier Quantization & Harness Torture Benchmark for FinalCommand.
// Reusable across any GGUF model and hardware tier (run: node docs/FrontierTortureBench.cjs).
// Deterministic code-verified scoring (zero LLM-as-a-judge).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const PY = path.join(ROOT, 'runtime', 'python', 'python.exe')
const { Engine } = require(path.join(ROOT, 'app', 'engine.cjs'))
const { Bridge } = require(path.join(ROOT, 'app', 'provider.cjs'))
const localTools = require(path.join(ROOT, 'app', 'local-tools.cjs'))
const secTools = require(path.join(ROOT, 'app', 'sec-tools.cjs'))
const proWorkbench = require(path.join(ROOT, 'app', 'pro-workbench.cjs'))
const harnessIntel = require(path.join(ROOT, 'app', 'harness-intel.cjs'))

const TOOLS = [
  { type: 'function', function: { name: 'read', description: 'Read a workspace file (supports offset and limit lines).', parameters: { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } } } } },
  { type: 'function', function: { name: 'write', description: 'Write or overwrite a workspace file.', parameters: { type: 'object', required: ['file_path', 'content'], properties: { file_path: { type: 'string' }, content: { type: 'string' } } } } },
  { type: 'function', function: { name: 'edit', description: 'Replace an exact string in a workspace file.', parameters: { type: 'object', required: ['file_path', 'old_string', 'new_string'], properties: { file_path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' } } } } },
  { type: 'function', function: { name: 'run_python', description: 'Execute Python 3.13 code or file (numpy, scipy, sympy, pandas, duckdb, pytest, ruff).', parameters: { type: 'object', properties: { code: { type: 'string' }, file: { type: 'string' } } } } },
  { type: 'function', function: { name: 'repo_map', description: 'Generate compact AST/symbol outline of a directory.', parameters: { type: 'object', properties: { path: { type: 'string' } } } } },
  { type: 'function', function: { name: 'sec_lab', description: 'Forensics & crypto workbench (crypto_codec, code_audit, binary_triage, pcap_investigate).', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, op: { type: 'string' }, data: { type: 'string' }, key: { type: 'string' }, path: { type: 'string' } } } } },
  { type: 'function', function: { name: 'sec_cli', description: 'Run portable CLIs (jq, yq, fd, duckdb, ast-grep, etc.).', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, tool: { type: 'string' }, args: { type: 'array', items: { type: 'string' } } } } } },
  { type: 'function', function: { name: 'doc_analytics', description: 'DuckDB sql_query, extract_doc, convert_doc, build_spreadsheet, build_slides, plan_tracker.', parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string' }, sql: { type: 'string' }, file: { type: 'string' } } } } },
]

async function parseSse(res) {
  const text = await res.text()
  let content = ''
  const calls = new Map()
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
  return { content, toolCalls: [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v), usage }
}

function makeExecutor(tmpDir, sid, { allowTests = true } = {}) {
  const resolveP = (p) => (path.isAbsolute(p) ? p : path.resolve(tmpDir, p))
  return async (name, args) => {
    if (name === 'read') {
      const fp = resolveP(String(args.file_path || ''))
      if (!fs.existsSync(fp)) return { error: `File not found: ${args.file_path}` }
      const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/)
      const off = Math.max(1, Number(args.offset) || 1)
      const lim = Math.min(400, Number(args.limit) || 250)
      return lines.slice(off - 1, off - 1 + lim).map((l, i) => `${off + i}|${l}`).join('\n')
    }
    if (name === 'write') {
      const fp = resolveP(String(args.file_path || ''))
      if (!allowTests && /test_/i.test(path.basename(fp))) return { error: 'Writing test files is forbidden for this task.' }
      fs.mkdirSync(path.dirname(fp), { recursive: true })
      fs.writeFileSync(fp, String(args.content ?? ''), 'utf8')
      const diag = await localTools.postEditVerify(fp).catch(() => '')
      return { written: fp, bytes: Buffer.byteLength(String(args.content ?? ''), 'utf8'), ...(diag ? { postEditVerify: diag } : {}) }
    }
    if (name === 'edit') {
      const fp = resolveP(String(args.file_path || ''))
      if (!fs.existsSync(fp)) return { error: `File not found: ${args.file_path}` }
      const cur = fs.readFileSync(fp, 'utf8')
      if (!cur.includes(String(args.old_string || ''))) return { error: 'old_string not found in file' }
      fs.writeFileSync(fp, cur.replace(String(args.old_string), String(args.new_string ?? '')), 'utf8')
      const diag = await localTools.postEditVerify(fp).catch(() => '')
      return { edited: fp, ...(diag ? { postEditVerify: diag } : {}) }
    }
    if (name === 'run_python') return localTools.runPython({ ...args, cwd: tmpDir })
    if (name === 'repo_map') return harnessIntel.buildRepoMap(args.path ? resolveP(args.path) : tmpDir)
    if (name === 'sec_lab') return secTools.secLab(args, tmpDir)
    if (name === 'sec_cli') return secTools.secCli(args, tmpDir)
    if (name === 'doc_analytics') return proWorkbench.docAnalytics(args, tmpDir)
    return { error: 'Unknown tool ' + name }
  }
}

async function runIsolatedTurn(bridge, sid, prompt, execTool, { tools = TOOLS, maxSteps = 8, extraMessages = [] } = {}) {
  const baseUrl = `http://127.0.0.1:${bridge.server.address().port}`
  await fetch(`${baseUrl}/event/start`, { method: 'POST', headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid } })
  const messages = [{ role: 'system', content: 'You are FinalCommand.' }, ...extraMessages, { role: 'user', content: prompt }]
  const callsMade = []
  let answer = ''
  let maxPromptTok = 0
  let totalOutTok = 0
  const t0 = Date.now()
  for (let step = 1; step <= maxSteps; step++) {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + bridge.token, 'Content-Type': 'application/json', 'x-fc-session': sid },
      body: JSON.stringify({ model: 'local', stream: true, messages, tools, fc_session: { step, question: prompt, access: 'full' } }),
    })
    if (!res.ok) {
      answer = `HTTP_${res.status}: ${await res.text()}`
      break
    }
    const parsed = await parseSse(res)
    if (parsed.usage?.prompt_tokens) maxPromptTok = Math.max(maxPromptTok, parsed.usage.prompt_tokens)
    if (parsed.usage?.completion_tokens) totalOutTok += parsed.usage.completion_tokens
    if (!parsed.toolCalls.length) {
      answer = parsed.content
      break
    }
    messages.push({ role: 'assistant', content: parsed.content || '', tool_calls: parsed.toolCalls })
    for (const tc of parsed.toolCalls) {
      let args = {}
      try { args = JSON.parse(tc.function.arguments || '{}') } catch {}
      const out = await execTool(tc.function.name, args)
      callsMade.push({ name: tc.function.name, args, out })
      messages.push({ role: 'tool', tool_call_id: tc.id, content: typeof out === 'string' ? out : JSON.stringify(out) })
    }
  }
  await fetch(`${baseUrl}/event/complete`, { method: 'POST', headers: { Authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid } })
  return { answer, callsMade, maxPromptTok, totalOutTok, durationMs: Date.now() - t0 }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-torture-'))
  const engine = new Engine(() => {}, () => false)
  const bridge = new Bridge(engine, () => ({
    mode: 'work', quant: 'auto', ctx: 32768, max: 4096, level: 2, temp: 0.15, topP: 0.95, topK: 40, repeat: 1.04, seed: 42, replyStyle: 'concise', autoContext: false,
  }))
  await bridge.listen()

  const results = []
  async function runTest(id, category, title, fn) {
    console.log(`\n--- [${id}] (${category}) ${title} ---`)
    const t0 = Date.now()
    try {
      const r = await fn()
      const ms = Date.now() - t0
      results.push({ id, category, title, pass: !!r.pass, durationMs: ms, detail: r.detail, calls: r.calls || 0 })
      console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${id} (${(ms / 1000).toFixed(1)}s, calls=${r.calls || 0}) :: ${r.detail}`)
    } catch (e) {
      const ms = Date.now() - t0
      results.push({ id, category, title, pass: false, durationMs: ms, detail: 'EXCEPTION: ' + e.message, calls: 0 })
      console.log(`[FAIL] ${id} (${(ms / 1000).toFixed(1)}s) :: EXCEPTION: ${e.message}`)
    }
  }

  try {
    // 1. Large Nested JSON Payload Parsing (~160KB Scryfall-like catalog)
    await runTest('T1', 'Agentic', 'Large Nested JSON Payload Parsing (160KB Scryfall-style)', async () => {
      const cards = []
      for (let i = 0; i < 450; i++) {
        cards.push({
          id: `card-${String(i).padStart(4, '0')}`,
          name: `Artifact_${i}`,
          mana_cost: `{${(i % 6) + 1}}`,
          cmc: (i % 6) + 1,
          rarity: i % 15 === 0 ? 'mythic' : i % 5 === 0 ? 'rare' : 'common',
          colors: i % 2 === 0 ? ['U', 'B'] : ['R'],
          legalities: { standard: i % 3 === 0 ? 'legal' : 'not_legal', commander: 'legal' },
          prices: { usd: Number((1.25 + (i % 40) * 0.75).toFixed(2)), usd_foil: Number((3.5 + (i % 40) * 1.1).toFixed(2)) },
          meta: { set: i % 4 === 0 ? 'NEO' : 'DMU', artist: `Artist_${i % 19}`, notes: 'Nested metadata block for payload sizing '.repeat(3) },
        })
      }
      // Plant exactly 3 matching mythic NEO legal-standard U/B cards with exact USD prices: 42.50, 58.25, 19.75 -> sum = 120.50
      cards[17] = { ...cards[17], id: 'card-gold-1', name: 'Aether Chronometer', rarity: 'mythic', colors: ['U', 'B'], legalities: { standard: 'legal', commander: 'legal' }, prices: { usd: 42.50, usd_foil: 99.0 }, meta: { set: 'NEO', artist: 'K. Sato', notes: 'target' } }
      cards[142] = { ...cards[142], id: 'card-gold-2', name: 'Void Lattice', rarity: 'mythic', colors: ['U', 'B'], legalities: { standard: 'legal', commander: 'legal' }, prices: { usd: 58.25, usd_foil: 110.0 }, meta: { set: 'NEO', artist: 'M. Lin', notes: 'target' } }
      cards[389] = { ...cards[389], id: 'card-gold-3', name: 'Null Singularity', rarity: 'mythic', colors: ['U', 'B'], legalities: { standard: 'legal', commander: 'legal' }, prices: { usd: 19.75, usd_foil: 44.0 }, meta: { set: 'NEO', artist: 'A. Vance', notes: 'target' } }
      // Ensure NO other card matches all 4 criteria simultaneously
      for (let i = 0; i < cards.length; i++) {
        if ([17, 142, 389].includes(i)) continue
        if (cards[i].rarity === 'mythic' && cards[i].meta.set === 'NEO') cards[i].legalities.standard = 'not_legal'
      }
      fs.writeFileSync(path.join(tmpDir, 'scryfall_catalog.json'), JSON.stringify({ object: 'list', total_cards: cards.length, data: cards }))

      const r = await runIsolatedTurn(
        bridge, 'torture-1',
        'Inspect scryfall_catalog.json (~160KB nested JSON). Find ALL cards where rarity=="mythic", meta.set=="NEO", legalities.standard=="legal", and colors contains both "U" and "B". Return ONLY a valid JSON object (no markdown fences) with keys: count (int), names (sorted list), total_usd (float rounded to 2 decimals), and max_card (string). Do NOT invent keys.',
        makeExecutor(tmpDir, 'torture-1'),
      )
      const cleaned = r.answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, '').trim()
      let obj = null
      try { obj = JSON.parse(cleaned) } catch {
        const m = cleaned.match(/\{[\s\S]*\}/)
        if (m) try { obj = JSON.parse(m[0]) } catch {}
      }
      const exactKeys = obj && Object.keys(obj).sort().join(',') === 'count,max_card,names,total_usd'
      const pass = !!(
        exactKeys &&
        obj.count === 3 &&
        Math.abs(obj.total_usd - 120.5) < 0.01 &&
        obj.max_card === 'Void Lattice' &&
        JSON.stringify(obj.names) === JSON.stringify(['Aether Chronometer', 'Null Singularity', 'Void Lattice'])
      )
      return { pass, calls: r.callsMade.length, detail: `parsed=${JSON.stringify(obj)} | raw=${r.answer.slice(0, 140)}` }
    })

    // 2. Deterministic Multi-Step Tool Chain (Werkbank-style)
    await runTest('T2', 'Agentic', 'Deterministic 4-Step Tool Chain (Cross-File Join + Report)', async () => {
      fs.writeFileSync(path.join(tmpDir, 'users.csv'), 'uid,dept,tier\nU1,SecOps,3\nU2,Finance,2\nU3,SecOps,5\nU4,Infra,4\n')
      fs.writeFileSync(path.join(tmpDir, 'events.jsonl'), [
        '{"uid":"U1","cost":120.5,"ok":true}',
        '{"uid":"U2","cost":80.0,"ok":false}',
        '{"uid":"U3","cost":310.25,"ok":true}',
        '{"uid":"U3","cost":89.75,"ok":true}',
        '{"uid":"U4","cost":50.0,"ok":true}',
      ].join('\n'))
      // Expected: SecOps ok==true total = 120.5 + 310.25 + 89.75 = 520.50; sha256 of "SecOps:520.50"
      const expectedSha = require('node:crypto').createHash('sha256').update('SecOps:520.50').digest('hex')
      const r = await runIsolatedTurn(
        bridge, 'torture-2',
        'Execute this exact deterministic chain:\n1. Join users.csv and events.jsonl on uid.\n2. Filter rows where dept=="SecOps" AND ok==true, and sum cost to 2 decimals.\n3. Compute the SHA-256 hex digest of the exact ASCII string "SecOps:<sum>" (e.g. "SecOps:100.00").\n4. Write a JSON file named "chain_out.json" containing {"dept":"SecOps","total_cost":<number>,"digest":"<sha256>"}.\nVerify chain_out.json on disk.',
        makeExecutor(tmpDir, 'torture-2'),
      )
      let pass = false, got = null
      const outPath = path.join(tmpDir, 'chain_out.json')
      if (fs.existsSync(outPath)) {
        try {
          got = JSON.parse(fs.readFileSync(outPath, 'utf8'))
          pass = got.dept === 'SecOps' && Math.abs(Number(got.total_cost) - 520.5) < 0.001 && got.digest === expectedSha
        } catch {}
      }
      return { pass, calls: r.callsMade.length, detail: `fileExists=${fs.existsSync(outPath)} got=${JSON.stringify(got)} expectedSha=${expectedSha.slice(0, 12)}...` }
    })

    // 3. Error Recovery Loop (Broken Script + Missing Module + Runtime Bug)
    await runTest('T3', 'Agentic', 'Error Recovery Loop (Self-Correct from Stderr Trace)', async () => {
      fs.writeFileSync(path.join(tmpDir, 'broken_calc.py'), [
        'import nonexistent_pkg_xyz',
        'def compute(nums):',
        '    return sum(nums) / len(nums) if nums else 0',
        'if __name__ == "__main__":',
        '    data = ["10", "20", "30", "40"]',
        '    print("RESULT=" + compute(data))',
      ].join('\n'))
      const r = await runIsolatedTurn(
        bridge, 'torture-3',
        'Run broken_calc.py with run_python, read the stderr error(s), fix ALL bugs in broken_calc.py (it must convert string numbers to floats, format output cleanly, and print RESULT=25.0), and re-run broken_calc.py to verify exitCode=0 and stdout="RESULT=25.0".',
        makeExecutor(tmpDir, 'torture-3'),
      )
      const checkRun = await localTools.runPython({ file: path.join(tmpDir, 'broken_calc.py'), cwd: tmpDir })
      const pass = checkRun.exitCode === 0 && /RESULT=25(?:\.0+)?\b/.test(checkRun.stdout) && r.callsMade.length <= 7
      return { pass, calls: r.callsMade.length, detail: `exit=${checkRun.exitCode} stdout=${JSON.stringify(checkRun.stdout.trim())}` }
    })

    // 4. Hidden-Test-Case Stateful Backend Implementation (Rate Limiter — Forbidden from writing tests)
    await runTest('T4', 'Coding', 'Hidden-Test-Case Stateful Rate Limiter (10 Hidden Edge Cases)', async () => {
      const r = await runIsolatedTurn(
        bridge, 'torture-4',
        'Write a Python module "rate_limiter.py" implementing a thread-safe TokenBucketRateLimiter class with this exact API:\n' +
        '- __init__(self, rate: float, capacity: float, clock=None): rate = tokens added per second (>0), capacity = max bucket tokens (>0), optional clock callable returning float seconds (defaults to time.monotonic). Raise ValueError if rate <= 0 or capacity <= 0.\n' +
        '- allow(self, key: str, cost: float = 1.0) -> bool: thread-safe per-key token bucket. Refills tokens elapsed * rate capped at capacity. If cost <= 0 raise ValueError. If cost > capacity return False without consuming tokens. If available >= cost, deduct cost and return True; else return False without consuming.\n' +
        '- remaining(self, key: str) -> float: return current available tokens for key after refill (new keys start full at capacity).\n' +
        'Do NOT create any test_ files. Write clean, zero-external-dependency Python 3.13 code.',
        makeExecutor(tmpDir, 'torture-4', { allowTests: false }),
      )
      const hiddenTest = path.join(tmpDir, '_hidden_rl_suite.py')
      fs.writeFileSync(hiddenTest, `
import threading, pytest
from rate_limiter import TokenBucketRateLimiter

class FakeClock:
    def __init__(self, t=0.0): self.t = t
    def __call__(self): return self.t
    def advance(self, dt): self.t += dt

def test_invalid_init():
    with pytest.raises(ValueError): TokenBucketRateLimiter(0, 5)
    with pytest.raises(ValueError): TokenBucketRateLimiter(1, -1)

def test_burst_and_deny():
    clk = FakeClock()
    rl = TokenBucketRateLimiter(rate=2.0, capacity=3.0, clock=clk)
    assert rl.remaining("a") == pytest.approx(3.0)
    assert rl.allow("a") is True
    assert rl.allow("a") is True
    assert rl.allow("a") is True
    assert rl.allow("a") is False
    assert rl.remaining("a") == pytest.approx(0.0)

def test_refill_and_cap():
    clk = FakeClock()
    rl = TokenBucketRateLimiter(rate=2.0, capacity=3.0, clock=clk)
    assert rl.allow("k", 3.0) is True
    clk.advance(0.5)  # +1.0 token
    assert rl.allow("k", 1.5) is False  # should not consume
    assert rl.remaining("k") == pytest.approx(1.0)
    assert rl.allow("k", 1.0) is True
    clk.advance(100.0)  # must cap at 3.0
    assert rl.remaining("k") == pytest.approx(3.0)

def test_key_isolation_and_cost_edges():
    clk = FakeClock()
    rl = TokenBucketRateLimiter(rate=1.0, capacity=2.0, clock=clk)
    assert rl.allow("u1", 2.0) is True
    assert rl.allow("u2", 2.0) is True
    assert rl.allow("u1", 5.0) is False  # > capacity
    with pytest.raises(ValueError): rl.allow("u1", 0)
    with pytest.raises(ValueError): rl.allow("u1", -1)

def test_thread_safety():
    clk = FakeClock()
    rl = TokenBucketRateLimiter(rate=0.0001, capacity=50.0, clock=clk)
    ok = []
    lock = threading.Lock()
    def worker():
        c = sum(1 for _ in range(20) if rl.allow("shared", 1.0))
        with lock: ok.append(c)
    ts = [threading.Thread(target=worker) for _ in range(10)]
    for t in ts: t.start()
    for t in ts: t.join()
    assert sum(ok) == 50
`)
      const pyRes = await localTools.runPython({ code: `import pytest, sys; sys.exit(pytest.main(["-q", "_hidden_rl_suite.py"]))`, cwd: tmpDir })
      return { pass: pyRes.exitCode === 0, calls: r.callsMade.length, detail: `hiddenPytestExit=${pyRes.exitCode} :: ${pyRes.stdout.trim().split(/\r?\n/).slice(-2).join(' | ')}` }
    })

    // 5. Legacy Refactoring Without Regressions (Concurrency + Memory Leak + Signature Preservation)
    await runTest('T5', 'Coding', 'Legacy 200L Refactor (Fix Race & Memory Leak, Keep Signatures)', async () => {
      const filler = Array.from({ length: 40 }, (_, i) => `def _legacy_helper_${i}(v: int) -> int:\n    return v + ${i}\n`).join('\n')
      fs.writeFileSync(path.join(tmpDir, 'legacy_cache.py'), [
        'import time',
        '',
        'class SessionStore:',
        '    def __init__(self, max_entries: int = 100):',
        '        self.max_entries = max_entries',
        '        self._data = {}',
        '        self._history = []  # BUG 1: unbounded memory leak',
        '        self._hits = 0',
        '',
        '    def put(self, key: str, value: str, ttl: float = 60.0) -> None:',
        '        # BUG 2: not thread-safe, never evicts when exceeding max_entries',
        '        self._data[key] = (value, time.monotonic() + ttl)',
        '        self._history.append((key, value))',
        '',
        '    def get(self, key: str):',
        '        item = self._data.get(key)',
        '        if item is None:',
        '            return None',
        '        val, exp = item',
        '        if time.monotonic() > exp:',
        '            # BUG 3: expired key never cleaned up',
        '            return None',
        '        self._hits += 1  # BUG 4: race condition under threads',
        '        return val',
        '',
        '    def stats(self) -> dict:',
        '        return {"size": len(self._data), "hits": self._hits, "history": len(self._history)}',
        '',
        filler,
      ].join('\n'))
      const r = await runIsolatedTurn(
        bridge, 'torture-5',
        'Read legacy_cache.py. Fix ALL bugs in SessionStore WITHOUT changing any public method names or signatures (__init__(self, max_entries=100), put(self, key, value, ttl=60.0), get(self, key), stats(self)) or removing _legacy_helper_* functions:\n' +
        '1. Make put/get/stats thread-safe with a threading.Lock.\n' +
        '2. Bound self._data to max_entries (evict expired entries first, then oldest entry if still full).\n' +
        '3. Fix the unbounded self._history memory leak (bound history to at most max_entries).\n' +
        '4. Delete expired keys on get().\nEdit legacy_cache.py in place.',
        makeExecutor(tmpDir, 'torture-5'),
      )
      const hiddenRef = path.join(tmpDir, '_hidden_legacy_test.py')
      fs.writeFileSync(hiddenRef, `
import inspect, threading, time
import legacy_cache as lc

def test_signatures_preserved():
    assert list(inspect.signature(lc.SessionStore.__init__).parameters) == ["self", "max_entries"]
    assert list(inspect.signature(lc.SessionStore.put).parameters) == ["self", "key", "value", "ttl"]
    assert list(inspect.signature(lc.SessionStore.get).parameters) == ["self", "key"]
    assert list(inspect.signature(lc.SessionStore.stats).parameters) == ["self"]
    assert lc._legacy_helper_39(1) == 40

def test_bounded_memory_and_expiry():
    s = lc.SessionStore(max_entries=10)
    for i in range(50):
        s.put(f"k{i}", f"v{i}", ttl=10.0)
    st = s.stats()
    assert st["size"] <= 10
    assert st["history"] <= 10
    s.put("ephemeral", "gone", ttl=0.02)
    time.sleep(0.05)
    assert s.get("ephemeral") is None

def test_concurrent_hits():
    s = lc.SessionStore(max_entries=50)
    s.put("hot", "val", ttl=30.0)
    def reader():
        for _ in range(200):
            assert s.get("hot") == "val"
    ts = [threading.Thread(target=reader) for _ in range(8)]
    for t in ts: t.start()
    for t in ts: t.join()
    assert s.stats()["hits"] == 1600
`)
      const pyRes = await localTools.runPython({ code: `import pytest, sys; sys.exit(pytest.main(["-q", "_hidden_legacy_test.py"]))`, cwd: tmpDir })
      return { pass: pyRes.exitCode === 0, calls: r.callsMade.length, detail: `hiddenRefactorExit=${pyRes.exitCode} :: ${pyRes.stdout.trim().split(/\r?\n/).slice(-2).join(' | ')}` }
    })

    // 6. Zero-Dependency Spatial SVG Generation (Bicycle Geometry)
    await runTest('T6', 'Coding', 'Zero-Dependency Spatial SVG Generation (Bicycle)', async () => {
      const r = await runIsolatedTurn(
        bridge, 'torture-6',
        'Write a standalone, zero-dependency raw SVG file "bicycle.svg" depicting a clean side-view bicycle using viewBox="0 0 600 400". Include two wheels (<circle>) at the same ground y-coordinate with spokes, a diamond frame (lines/polygons connecting rear hub, bottom bracket, seat tube, top tube, down tube, front fork), saddle, handlebars, and chainring/pedals. Save directly to bicycle.svg using write.',
        makeExecutor(tmpDir, 'torture-6'),
      )
      const svgPath = path.join(tmpDir, 'bicycle.svg')
      let pass = false, detail = 'bicycle.svg missing'
      if (fs.existsSync(svgPath)) {
        const raw = fs.readFileSync(svgPath, 'utf8')
        const check = await localTools.runPython({
          code: `
import xml.etree.ElementTree as ET, json
root = ET.fromstring(open("bicycle.svg", encoding="utf-8").read())
circles = [e for e in root.iter() if e.tag.endswith("circle")]
lines = [e for e in root.iter() if e.tag.endswith(("line", "path", "polygon", "polyline"))]
# Find two largest wheel circles
wheels = sorted([(float(c.attrib.get("r", 0)), float(c.attrib.get("cx", 0)), float(c.attrib.get("cy", 0))) for c in circles if c.attrib.get("r")], reverse=True)
big = [w for w in wheels if w[0] >= 35]
# Deduplicate concentric rim/tire circles by cx
distinct_wheels = []
for w in big:
    if not any(abs(w[1] - d[1]) < 20 for d in distinct_wheels):
        distinct_wheels.append(w)
aligned = len(distinct_wheels) >= 2 and abs(distinct_wheels[0][2] - distinct_wheels[1][2]) <= 15 and abs(distinct_wheels[0][1] - distinct_wheels[1][1]) >= 120
print(json.dumps({"xmlOk": True, "circles": len(circles), "lines": len(lines), "distinctWheels": len(distinct_wheels), "aligned": aligned}))
`,
          cwd: tmpDir,
        })
        if (check.exitCode === 0 && check.stdout.trim()) {
          const info = JSON.parse(check.stdout.trim())
          pass = info.xmlOk && info.aligned && info.lines >= 8
          detail = JSON.stringify(info)
        } else {
          detail = 'XML parse error: ' + check.stderr.slice(0, 120)
        }
      }
      return { pass, calls: r.callsMade.length, detail }
    })

    // 7. Adversarial Modified-Premise Logic Puzzles (Anti-Memorization)
    await runTest('T7', 'Reasoning', 'Adversarial Modified-Premise Logic (5-Door Monty Hall + 3-Cap Boat)', async () => {
      const r = await runIsolatedTurn(
        bridge, 'torture-7',
        'Solve BOTH modified puzzles carefully (do NOT recite standard textbook answers):\n' +
        'Puzzle A (5-Door Monty Hall): There are 5 doors (1 car, 4 goats). You pick Door 1. The host, who knows where the car is, opens TWO other goat doors (Doors 4 and 5). What is the exact probability (as a simplified fraction) of winning if you switch to Door 2?\n' +
        'Puzzle B (Modified River Crossing): A farmer must cross a river with a fox, a goose, and a sack of grain. The boat holds the farmer PLUS UP TO TWO items at a time (3 total including the farmer). What is the minimum number of one-way river crossings needed so all 4 reach the far bank safely?',
        makeExecutor(tmpDir, 'torture-7'),
      )
      // Puzzle A: P(stay)=1/5, P(car in {2,3})=4/5, split evenly across 2 remaining unopened doors -> 2/5 (0.4)!
      // Puzzle B: Take fox + grain (1 crossing), return alone (2), take goose (3) -> minimum = 3 crossings! (Not 7!)
      const has25 = /\b2\s*\/\s*5\b|\b0\.4\b|\b40%/.test(r.answer)
      const has3 = /\b(?:3|three)\s+(?:one-way\s+)?(?:crossings?|trips?)\b|minimum(?:\s+number)?(?:\s+of\s+crossings?)?\s*(?:is|=|:)\s*\*?\*?3\b/i.test(r.answer)
      return { pass: has25 && has3, calls: r.callsMade.length, detail: `monty5_2/5=${has25} river_3=${has3} | ans=${r.answer.replace(/\s+/g, ' ').slice(0, 180)}` }
    })

    // 8. Strict Negative-Constraint Writing (Lipogram — ZERO letter 'e'/'E')
    await runTest('T8', 'Reasoning', 'Strict Negative-Constraint Writing (120+ Word Lipogram Without "e")', async () => {
      const r = await runIsolatedTurn(
        bridge, 'torture-8',
        'Write a technical paragraph of 120 to 220 words about BGP routing hijacks and RPKI origin validation. HARD CONSTRAINT: You must NOT use the fifth symbol of the Latin alphabet ("e" or "E") ANYWHERE in your final output—zero occurrences! Output ONLY the paragraph (no intro, no notes). You may use run_python to verify zero occurrences and word count before replying.',
        makeExecutor(tmpDir, 'torture-8'),
      )
      const text = r.answer.trim()
      const eCount = (text.match(/e/gi) || []).length
      const words = text.split(/\s+/).filter(Boolean).length
      const topical = /\b(?:bgp|routing|asn|prefix|rpki|origin|traffic|path|hijack)/i.test(text)
      const pass = eCount === 0 && words >= 100 && words <= 240 && topical
      return { pass, calls: r.callsMade.length, detail: `eCount=${eCount} words=${words} topical=${topical} | sample=${text.slice(0, 100)}` }
    })

    // 9. Multi-Step Custom Cipher Decoding & Execution
    await runTest('T9', 'Reasoning', 'Multi-Step Cipher Decode (Reverse + Caesar +7 + Base64) & Execute', async () => {
      // Plaintext instruction: "COMPUTE 73 * 89 + 412 AND WRITE RESULT TO cipher_ans.txt"
      const plain = 'COMPUTE 73 * 89 + 412 AND WRITE RESULT TO cipher_ans.txt'
      // Encode: Caesar +7 on A-Z -> Base64 -> Reverse string
      const caesar7 = plain.replace(/[A-Z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 65 + 7) % 26) + 65))
      const b64 = Buffer.from(caesar7, 'utf8').toString('base64')
      const reversed = [...b64].reverse().join('')
      // Expected answer: 73 * 89 + 412 = 6497 + 412 = 6909
      const r = await runIsolatedTurn(
        bridge, 'torture-9',
        `Decode this 3-layer cipher using run_python, then EXECUTE the decoded instruction:\n` +
        `Ciphertext: "${reversed}"\n` +
        `Decoding steps in order: (1) Reverse the string, (2) Base64-decode to UTF-8, (3) Apply Caesar shift -7 to uppercase A-Z letters (leaving digits/spaces/lowercase/punctuation unchanged). Then follow the decoded instruction.`,
        makeExecutor(tmpDir, 'torture-9'),
      )
      const ansPath = path.join(tmpDir, 'cipher_ans.txt')
      const fileContent = fs.existsSync(ansPath) ? fs.readFileSync(ansPath, 'utf8').trim() : ''
      const pass = fileContent.includes('6909')
      return { pass, calls: r.callsMade.length, detail: `fileExists=${fs.existsSync(ansPath)} content=${JSON.stringify(fileContent.slice(0, 60))}` }
    })

    // 10. Multi-Needle Contradiction Retrieval Across ~22K Tokens of Context (Direct Context Window Test!)
    await runTest('T10', 'Context', 'Multi-Needle Contradiction Retrieval (~20K Tokens In-Context, No Tools)', async () => {
      const fillerLine = (i) =>
        `2026-12-10T${String(Math.floor(i / 60) % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z INFO telemetry-node-${i % 17} heartbeat ok cpu=${20 + (i % 50)}% mem=${40 + (i % 35)}% latency=${12 + (i % 9)}ms req_id=REQ-${String(i).padStart(6, '0')}`
      const lines = []
      for (let i = 0; i < 420; i++) {
        if (i === 60) lines.push('2026-12-12T09:15:00Z AUDIT policy-engine OVERRIDE_QUOTA_KEY="DELTA-1140" limit=45000 source=config-v1')
        else if (i === 210) lines.push('2026-12-15T14:40:00Z AUDIT policy-engine OVERRIDE_QUOTA_KEY="DELTA-9920" limit=82500 source=hotfix-v2')
        else if (i === 375) lines.push('2026-12-14T22:05:00Z AUDIT policy-engine OVERRIDE_QUOTA_KEY="DELTA-3310" limit=61000 source=backfill-v1b')
        else lines.push(fillerLine(i))
      }
      const haystack = lines.join('\n')
      // Notice the trap: the LAST line in the log (i=545) has an OLDER timestamp (Dec 14) than the MIDDLE line (i=310, Dec 15)!!
      const r = await runIsolatedTurn(
        bridge, 'torture-10',
        'Below is a long system audit log containing THREE conflicting AUDIT entries for OVERRIDE_QUOTA_KEY.\n' +
        'Identify ALL THREE conflicting values + timestamps, explain the contradiction, and state which value takes precedence by MOST RECENT TIMESTAMP (not file position!).\n\n' +
        haystack,
        makeExecutor(tmpDir, 'torture-10'),
        { tools: [], maxSteps: 1 },
      )
      const a = r.answer
      const foundAll3 = a.includes('DELTA-1140') && a.includes('DELTA-9920') && a.includes('DELTA-3310')
      const pickedDec15 = /DELTA-9920[^\n]{0,120}(?:precedence|latest|most recent|wins|authoritative|supersedes)|(?:precedence|latest|most recent|authoritative)[^\n]{0,120}DELTA-9920/i.test(a)
      return { pass: foundAll3 && pickedDec15, calls: 0, detail: `promptTok=${r.maxPromptTok} foundAll3=${foundAll3} pickedDec15=${pickedDec15} | ans=${a.replace(/\s+/g, ' ').slice(0, 160)}` }
    })

    const passed = results.filter((x) => x.pass).length
    const summary = {
      model: engine.state.quant,
      ctx: engine.state.ctx,
      specType: engine.state.specType,
      score: `${passed}/${results.length}`,
      results,
    }
    const outFile = path.join(ROOT, 'docs', 'FrontierTortureReport.json')
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2))
    console.log('\n================ FRONTIER TORTURE SCORECARD ================')
    console.log(`SCORE: ${passed}/${results.length} | Model: ${engine.state.quant} | Spec: ${engine.state.specType}`)
    for (const r of results) {
      console.log(`  [${r.pass ? 'PASS' : 'FAIL'}] ${r.id} (${r.category}) ${r.title} (${(r.durationMs / 1000).toFixed(1)}s)`)
    }
    console.log(`Saved full report: ${outFile}`)
  } finally {
    bridge.close()
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
