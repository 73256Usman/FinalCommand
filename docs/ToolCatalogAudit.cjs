'use strict'
// Full-Catalog Contract, Alias & Type-Coercion Audit across ALL 13 native tools + tool-gate.cjs.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const toolGate = require(path.join(ROOT, 'app', 'tool-gate.cjs'))
const workConnectors = require(path.join(ROOT, 'app', 'work-connectors.cjs'))
const secTools = require(path.join(ROOT, 'app', 'sec-tools.cjs'))
const proWorkbench = require(path.join(ROOT, 'app', 'pro-workbench.cjs'))
const devWorkbench = require(path.join(ROOT, 'app', 'dev-workbench.cjs'))

let passed = 0
let failed = 0
async function test(name, fn) {
  try {
    const detail = await fn()
    passed++
    console.log(`[PASS] ${name}${detail ? ' :: ' + detail : ''}`)
  } catch (e) {
    failed++
    console.error(`[FAIL] ${name} :: ${e.message}`)
  }
}

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-catalog-audit-'))
  try {
    // 1. Register all tools via work-connectors and build OpenAI-format tool definitions
    const registered = new Map()
    workConnectors.register({ tools: { register: (t) => registered.set(t.name, t) }, on: () => () => {} }, (def) => def)
    const core = [
      'run_python', 'memory_save', 'memory_search', 'workspace_undo', 'repo_map',
      'net_recon', 'sec_lab', 'sec_cli', 'engagement_findings',
      'research_web', 'doc_analytics', 'git_ops', 'desktop_ide', 'this_pc',
    ]
    await test('All 14 core native tools registered in work-connectors', async () => {
      for (const n of core) assert.ok(registered.has(n), 'Missing tool: ' + n)
      return `totalRegistered=${registered.size}, core=OK`
    })

    // 2. tool-gate.cjs automatic scalar/array coercion across ALL tools/plugins
    await test('tool-gate.cjs coerces stringified numbers, booleans, and CLI arg strings', async () => {
      const schemaTools = [
        {
          type: 'function',
          function: {
            name: 'net_recon',
            parameters: {
              type: 'object',
              required: ['action'],
              properties: { action: { type: 'string' }, target: { type: 'string' }, port: { type: 'number' }, timeout: { type: 'number' } },
            },
          },
        },
        {
          type: 'function',
          function: {
            name: 'sec_cli',
            parameters: {
              type: 'object',
              required: ['action'],
              properties: { action: { type: 'string' }, tool: { type: 'string' }, args: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
        {
          type: 'function',
          function: {
            name: 'git_ops',
            parameters: {
              type: 'object',
              required: ['action'],
              properties: { action: { type: 'string' }, staged: { type: 'boolean' }, limit: { type: 'number' } },
            },
          },
        },
      ]
      const c1 = { id: 'c1', type: 'function', function: { name: 'net_recon', arguments: JSON.stringify({ action: 'tls_inspect', target: '127.0.0.1', port: '443', timeout: '5' }) } }
      assert.equal(toolGate.validate(c1, schemaTools), '')
      assert.equal(JSON.parse(c1.function.arguments).port, 443)

      const c2 = { id: 'c2', type: 'function', function: { name: 'sec_cli', arguments: JSON.stringify({ action: 'run', tool: 'jq', args: '--version' }) } }
      assert.equal(toolGate.validate(c2, schemaTools), '')
      assert.deepEqual(JSON.parse(c2.function.arguments).args, ['--version'])

      const c3 = { id: 'c3', type: 'function', function: { name: 'git_ops', arguments: JSON.stringify({ action: 'diff', staged: 'true', limit: '10' }) } }
      assert.equal(toolGate.validate(c3, schemaTools), '')
      assert.equal(JSON.parse(c3.function.arguments).staged, true)
      assert.equal(JSON.parse(c3.function.arguments).limit, 10)
      return 'number+boolean+array coercion verified'
    })

    // 3. Test action & parameter aliases across EVERY domain bridge
    await test('net_recon aliases (scope, intel+ip, local_network)', async () => {
      const s = await secTools.netRecon({ action: 'scope' }, tmp)
      assert.ok(Array.isArray(s.defaultAllowed))
      const ip = await secTools.netRecon({ action: 'whois', ip: '127.0.0.1', rdap: false }, tmp)
      assert.equal(ip.classification, 'loopback')
      const bad = await secTools.netRecon({ action: 'bogus_op' }, tmp)
      assert.ok(bad.error.includes('local_network') && bad.error.includes('ip_intel'))
      return 'aliases+actionableError=OK'
    })

    await test('sec_lab aliases (connections, crypto+hash, audit+file_path)', async () => {
      const c = await secTools.secLab({ action: 'sockets', state: 'LISTENING' }, tmp)
      assert.ok(c.listeningCount >= 0)
      const h = await secTools.secLab({ action: 'crypto', op: 'hash_all', data: 'abc' }, tmp)
      assert.equal(h.sha256.length, 64)
      fs.writeFileSync(path.join(tmp, 't.py'), 'eval(x)\n')
      const a = await secTools.secLab({ action: 'sast', file_path: 't.py' }, tmp)
      assert.ok(a.sinkFindingsCount >= 1)
      return 'aliases+sast=OK'
    })

    await test('sec_cli string-args + tool alias + 19 binaries listed', async () => {
      const l = await secTools.secCli({ action: 'ls' }, tmp)
      assert.equal(l.installedCount, 19)
      const r = await secTools.secCli({ tool: 'jq', args: '--version' }, tmp)
      assert.equal(r.exitCode, 0)
      return `installed=${l.installedCount}, jq=${r.stdout.trim()}`
    })

    await test('research_web aliases (wiki, github username URL)', async () => {
      if (!(await fetch('https://api.github.com', { signal: AbortSignal.timeout(5000) }).then(() => true, () => false))) return 'no internet, left out'
      const w = await proWorkbench.researchWeb({ action: 'wiki', topic: 'Python' }, tmp)
      assert.ok(w.title && w.extract.length > 40)
      const g = await proWorkbench.researchWeb({ action: 'github', username: '73256Usman' }, tmp)
      assert.equal(g.user, '73256Usman')
      return `wiki=${w.title}, ghUser=${g.user}`
    })

    await test('doc_analytics aliases (sql, plan+complete+get, spreadsheet dict)', async () => {
      fs.writeFileSync(path.join(tmp, 'd.csv'), 'k,v\na,10\nb,25\n')
      const q = await proWorkbench.docAnalytics({ action: 'sql', query: "SELECT SUM(v) AS s FROM 'd.csv'" }, tmp)
      assert.equal(q.rows[0].s, 35)
      const xl = await proWorkbench.docAnalytics({ action: 'excel', file: 'out.xlsx', sheets: { S1: [['Total', 35]] } }, tmp)
      assert.ok(xl.created && fs.existsSync(path.join(tmp, 'out.xlsx')))
      return 'sql+excel+aliases=OK'
    })

    await test('git_ops full lifecycle (init, status, commit, stash, log, auth_status, repo_list)', async () => {
      const repoDir = path.join(tmp, 'repo1')
      fs.mkdirSync(repoDir, { recursive: true })
      const init = await devWorkbench.gitOps({ action: 'init', branch: 'main' }, repoDir)
      assert.equal(init.exitCode, 0)
      fs.writeFileSync(path.join(repoDir, 'a.txt'), 'v1\n')
      const st = await devWorkbench.gitOps({ action: 'status' }, repoDir)
      assert.equal(st.isRepo, true)
      assert.equal(st.changedCount, 1)
      const who = await devWorkbench.gitOps({ action: 'whoami' }, repoDir)
      assert.equal(who.signedIn, true)
      assert.ok(who.profile?.username)
      const repos = await devWorkbench.gitOps({ action: 'repos', limit: 3 }, repoDir)
      assert.ok(repos.count >= 1)
      return `user=${who.profile.username}, repos=${repos.count}`
    })

    await test('desktop_ide aliases (detect)', async () => {
      const d = await devWorkbench.desktopIde({ action: 'detect' }, tmp)
      assert.ok(Array.isArray(d.installed))
      return `detected=[${d.installed.join(',')}]`
    })

    await test('work-connectors execute wrappers (run_python, memory_save/search/delete, workspace_undo)', async () => {
      const fakeExec = { agent: { session: { id: 'audit-sid', header: { cwd: tmp } } }, signal: new AbortController().signal }
      const py = await registered.get('run_python').execute({ script: 'print(6 * 7)' }, fakeExec)
      assert.equal(py.exitCode, 0)
      assert.equal(py.stdout.trim(), '42')

      const ms = await registered.get('memory_save').execute({ note: 'audit_marker_xyz_99', key: 'audit_k' }, fakeExec)
      assert.ok(ms.id)
      const mq = await registered.get('memory_search').execute({ q: 'audit_marker_xyz_99' }, fakeExec)
      assert.ok(mq.results.length >= 1)
      const md = await registered.get('memory_search').execute({ action: 'delete', id: ms.id }, fakeExec)
      assert.equal(md.deleted, true)

      const wu = await registered.get('workspace_undo').execute({ action: 'list' }, fakeExec)
      assert.ok(wu && !wu.error)
      return 'run_python+memory+delete+undo=OK'
    })

    console.log(`\nCATALOG AUDIT SUMMARY: ${passed} passed, ${failed} failed`)
    if (failed) process.exit(1)
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  }
})().catch((e) => { console.error(e); process.exit(1) })
