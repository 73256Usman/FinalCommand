'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict')
const { scratch } = require('../app/pro-bridge.cjs')
const work = require('../app/work-connectors.cjs')
const { handler } = require('../app/work-actions.cjs')
const { route } = require('../app/routing.cjs')
// The unified tools replace these older routes whenever both are present.
const unified = ['research_web', 'doc_analytics', 'git_ops']
const root = path.resolve(__dirname, '..')
const python = path.join(root, 'runtime/python/python.exe')
const marks = []
function check(v, name) {
  assert.ok(v, name)
  marks.push(name)
  console.log('PASS  ' + name)
}
async function test(folder) {
  const put = (name, data) => fs.writeFileSync(path.join(folder, name), data)
  const d = '2026-12-20'
  put(
    'events.jsonl',
    [
      { action: 'open', bytes: 6 },
      { action: 'close', bytes: 507, token: 'EXCLUDEME', agent: 'UNCHECKED' },
      { action: 'open', bytes: 4 },
    ]
      .map((v) => JSON.stringify(v))
      .join('\n') + '\n{oops}\n',
  )
  put('costs.csv', 'name,amount,day\nA,5,' + d + '\nB,,2026-12-21\nC,10,2026-12-22\n')
  put('costs.tsv', 'name\tamount\nA\t6\nB\t3\n')
  put('bad.csv', 'name,amount\nA,6,7\n')
  put('empty.csv', 'name,amount\n')
  put('app.exe', fs.readFileSync(python))
  put('bad.exe', 'bad')
  const header = Buffer.from('d4c3b2a1020004000000000000000000ffff000001000000', 'hex')
  const packet = (t, n) => {
    const b = Buffer.alloc(16 + n)
    b.writeUInt32LE(t)
    b.writeUInt32LE(n, 8)
    b.writeUInt32LE(n, 12)
    return b
  }
  put('sample.pcap', Buffer.concat([header, packet(16, 89), packet(17, 1024)]))
  put('bad.pcap', 'not a packet capture')
  put(
    'sbom.json',
    JSON.stringify({ bomFormat: 'CycloneDX', components: [{ name: 'a', version: '2' }, { name: 'b' }] }),
  )
  put('spdx.json', JSON.stringify({ spdxVersion: 'SPDX-2.3', packages: [{ name: 'd', versionInfo: '1' }] }))
  put('syft.json', JSON.stringify({ descriptor: { name: 'syft' }, artifacts: [{ name: 'free' }] }))
  put('unknown.json', '{}')
  put('notes.md', 'Intro\nError budget is 12 minutes\nAnother line\nAn error budget is a limit.\n')
  put('notes with spaces.txt', 'Intro\nError budget is 40.\n')
  put('example.py', 'n=2\nif n:\n    n+=1\nelse:\n    n-=1\n')
  const cov = cp.spawnSync(
    python,
    [
      '-I',
      '-B',
      '-c',
      'import sys,runpy;sys.path.insert(0,sys.argv[1]);import coverage;c=coverage.Coverage(config_file=False,data_file=None,include=["*example.py"]);c.start();runpy.run_path("example.py");c.stop();c.json_report(outfile="coverage.json")',
      path.join(root, 'runtime/research'),
    ],
    { cwd: folder, windowsHide: true, encoding: 'utf8', timeout: 18000 },
  )
  if (cov.status !== 0) throw Error(cov.stderr.slice(-350))
  check(fs.existsSync(path.join(folder, 'coverage.json')), 'Coverage.py exercised an isolated Python fixture')
  const base = { active: async () => 'QA', available: () => true, project: () => ({ folder }) }
  const run = async (q, opts = {}) => {
    const intent = work.intent(q)
    return handler({ ...base, confirm: async () => true, ...opts })({
      sid: 'QA',
      name: intent.select,
      args: { file: 'wrong.txt' },
      intent,
      current: () => true,
    })
  }
  const routeFor = (q, mode = 'work') => {
    const body = {
      messages: [
        { role: 'system', content: 'system' },
        { role: 'user', content: q },
      ],
      tools: [...work.names.filter((n) => !unified.includes(n)), 'read', 'write', 'pwsh'].map((name) => ({ function: { name } })),
    }
    const turn = require('../app/tool-safety.cjs').turn()
    route(body, mode, '', turn)
    return { turn, body }
  }
  const requests = [
    ['hey can u profile events.jsonl', 'log_profile', /3 valid records.*1 invalid.*3 matched/],
    ['profile events.jsonl top bytes', 'log_profile', /507 on line 2/],
    ['profile events.jsonl where action=open', 'log_profile', /2 matched/],
    ['profile costs.csv with DuckDB', 'data_profile', /3 rows.*3 columns/],
    ['check missing values in costs.tsv', 'data_profile', /2 rows.*2 columns/],
    ['inspect sample.pcap', 'capture_summary', /2 packets read.*1,113 captured bytes.*1\.000000/],
    ['check app.exe metadata', 'file_identity', /SHA-256 .*[\da-f]{64}[\s\S]*PE32/],
    ['review coverage.json', 'test_coverage', /3 of 4[\s\S]*example\.py.*1 missing.*5/],
    ['summarize sbom.json', 'inventory_summary', /2 entries.*1 missing/],
    ['show spdx.json inventory', 'inventory_summary', /SPDX.*1 entries.*0 missing/],
    ['show syft.json inventory', 'inventory_summary', /Syft.*1 entries.*1 missing/],
    ['can u find "error budget" in notes.md', 'reference_search', /2 matching lines[\s\S]*Line 2/],
    ['find "error budget" in "notes with spaces.txt"', 'reference_search', /1 matching lines[\s\S]*Line 2/],
  ]
  for (const [q, name, expect] of requests) {
    const { body, turn } = routeFor(q)
    check(
      turn.integrationIntent?.select === name &&
        body.tools?.length === 1 &&
        body.tools[0].function.name === name &&
        body.tool_choice === 'required',
      'Scoped Work route for ' + q,
    )
    let asks = 0
    const r = await run(q, {
      confirm: async () => {
        asks++
        return true
      },
    })
    if (!expect.test(r.evidence)) throw Error('Review ' + q + ' ' + r.evidence?.slice(0, 245))
    check(
      asks === 1 && r.source?.sha256?.length === 64,
      'Verified evidence and file selection for ' + q,
    )
  }
  check(!routeFor('profile events.jsonl', 'chat').body.tools, 'No tool access in Chat')
  const helper = require('../app/research.cjs')
  for (const q of [
    'do not inspect sample.pcap',
    'can u just explain how to profile events.jsonl',
    'profile ../events.jsonl',
    'profile txt.jsonl and write a report',
    'profile a.csv b.csv',
    'inspect https://example.com/sample.pcap',
    'run app.exe and check metadata',
    'profile private.jsonl',
    'profile events.jsonl where key=x;run',
    'search "hello" in ../notes.md',
    'check c:\\windows\\file.exe metadata',
    'review coverage.json then send it',
  ]) {
    check(!helper.parse(q), 'No automatic file action for ' + q)
  }
  for (const q of [
    'profile bad.csv',
    'profile empty.csv',
    'check bad.exe metadata',
    'inspect bad.pcap',
    'show inventory unknown.json',
  ]) {
    await assert.rejects(() => run(q), /could not be verified|could not complete/)
    check(true, 'Unreadable or inconsistent input rejected for ' + q)
  }
  let ok = false
  await assert.rejects(() => run('profile events.jsonl', { confirm: async () => false }), /Cancelled/)
  check(true, 'Decline prevents processing')
  await assert.rejects(
    () =>
      run('profile events.jsonl', {
        confirm: async () => {
          ok = true
          return true
        },
        project: () => ({ folder: ok ? path.dirname(folder) : folder }),
      }),
    /Project changed/,
  )
  check(true, 'A project change during confirmation cancels the tool')
  const src = path.join(folder, 'notes.md'),
    ev = require('../app/evidence.cjs')
  await scratch(async (tmp) => {
    const saved = await ev.boundedCopy(tmp, src, 'notes.md', 1024)
    put('notes.md', 'modified')
    check(!(await ev.sameFile(src, saved.record)), 'Change while reading invalidates verification')
  })
  const home = path.join(folder, 'home')
  fs.mkdirSync(path.join(home, 'storages'), { recursive: true })
  let projectId = 'A'
  const journal = { home, project: () => ({ id: projectId, folder }) }
  const save = 'save finding retry as open "Confirm the retry interval"'
  check(
    routeFor(save).turn.integrationIntent?.select === 'case_record',
    'A named finding has a dedicated route',
  )
  await assert.rejects(() => run(save, { ...journal, confirm: async () => false }), /Cancelled/)
  check(
    !fs.existsSync(path.join(home, 'storages', 'casebooks.json')),
    'Rejecting a finding leaves no journal',
  )
  const saved = await run(save, journal)
  check(saved.evidence.includes('Confirm the retry interval'), 'Confirmed entry saved and reread')
  const linked = await run('save finding summary as confirmed "Check the draft" linked to retry', journal)
  check(linked.evidence.includes('→ retry'), 'Link one finding to another')
  await assert.rejects(() => run('forget finding retry', journal), /links to this/)
  check(true, 'A referenced record cannot be removed accidentally')
  const list = await run('show findings', journal)
  check(
    list.evidence.includes('Check the draft') && list.evidence.includes('retry interval'),
    'Fresh request reads both findings',
  )
  const filter = await run('show open findings', journal)
  check(
    !filter.evidence.includes('draft') && filter.evidence.includes('retry interval'),
    'Status filter excludes confirmed records',
  )
  projectId = 'B'
  check(
    (await run('show findings', journal)).evidence.includes('No entries'),
    'Findings stay separate across projects',
  )
  projectId = 'A'
  check(
    (await run('update finding retry as confirmed "Checked the interval"', journal)).evidence.includes(
      'Checked the interval',
    ),
    'Replace a finding after review',
  )
  await assert.rejects(
    () =>
      run('remove finding summary', {
        ...journal,
        confirm: async () => {
          projectId = 'B'
          return true
        },
      }),
    /project or journal changed/,
  )
  projectId = 'A'
  check(
    (await run('show finding summary', journal)).evidence.includes('draft'),
    'Project change between review and save cancels the change',
  )
  await run('remove finding summary', journal)
  await run('remove finding retry', journal)
  check(
    (await run('show findings', journal)).evidence.includes('No entries'),
    'Explicit removal verified on disk',
  )
  check(
    !require('../app/casebook.cjs').parse('save finding x as open "api key example"'),
    'Refuse sensitive labels in finding text',
  )
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'docs/Research packages.json'), 'utf8'))
  for (const [file, sha] of Object.entries(pkg.files)) {
    const p = path.resolve(root, 'runtime/research', file)
    assert(p.startsWith(path.resolve(root, 'runtime/research') + path.sep))
    assert.equal(
      require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex'),
      sha,
      file,
    )
  }
  check(true, 'Research package checksums match all ' + Object.keys(pkg.files).length + ' installed files')
}
scratch(test)
  .then(() => console.log(marks.length + ' research lab checks passed.'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
