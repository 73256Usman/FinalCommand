'use strict'
// Run with runtime\harness\node.exe docs\ScenarioChecks.cjs from an installed directory.
// No model calls. Only test-owned code runs. No network or personal projects.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const cp = require('node:child_process'),
  crypto = require('node:crypto')
const { scratch } = require('../app/pro-bridge.cjs')
const { inspect } = require('../app/desk-tools.cjs')
const { generate } = require('../app/file-export.cjs')
const { merge } = require('../app/record-view.cjs')
const { inputs } = require('../app/file-scope.cjs')
const runtime = path.resolve(__dirname, '../runtime')
let n = 0,
  used
function check(v, name) {
  assert.ok(v, name)
  n++
  console.log('PASS  ' + name)
}
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex')
async function run(dir) {
  used = dir
  const abs = (f) => path.join(dir, f)
  const put = (f, t) => fs.writeFileSync(abs(f), t)
  const get = (f) => fs.readFileSync(abs(f), 'utf8')
  const mkdir = (f) => fs.mkdirSync(abs(f), { recursive: true })
  mkdir('empty')
  const env = {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.SystemRoot + '\\System32',
    TEMP: dir,
    TMP: dir,
    USERPROFILE: dir,
    HOME: dir,
    LOCALAPPDATA: dir,
    APPDATA: dir,
    GIT_CONFIG_GLOBAL: abs('empty/config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  }
  const call = (exe, args) => {
    const r = cp.spawnSync(path.join(runtime, exe), args, {
      env,
      cwd: dir,
      timeout: 30000,
      windowsHide: true,
      encoding: 'utf8',
    })
    if (r.status !== 0)
      throw (
        r.error || new Error(exe + ' failed. ' + String(r.stderr).replaceAll(dir, '[fixture]').slice(0, 250))
      )
    return r.stdout.trim()
  }
  const git = (...args) =>
    call('git/cmd/git.exe', [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=qa@example.invalid',
      '-c',
      'core.hooksPath=' + abs('empty'),
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args,
    ])
  const py = (...args) => call('python/python.exe', ['-I', '-B', ...args])
  git('init', '-q', '--template=' + abs('empty'))
  mkdir('archive')
  for (let i = 0; i < 40; i++)
    put(
      'archive/t' + i + (i % 2 ? '.ts' : '.py'),
      Array.from({ length: 5000 }, (_, j) => (i % 2 ? '//' : '#') + ' reference ' + i + '_' + j + '\n').join(
        '',
      ),
    )
  const ok = 'def pages(size):\n    return (size + 4) // 5\n'
  const bad = 'def pages(size):\n    return size // 5 + 1\n'
  put('paging.py', ok)
  const callers = ['catalog', 'records', 'search']
  for (const name of callers)
    put(name + '.py', 'from paging import pages\n\ndef total(n):\n    return pages(n)\n')
  const exercise =
    'import os, sys, json, math\nsys.path.insert(0,os.getcwd())\nimport catalog, records, search\nprint(json.dumps([[m.total(i) for i in range(1,101)] for m in (catalog,records,search)]))'
  const probe = () => JSON.parse(py('-c', exercise))
  git('add', '--', 'paging.py', 'catalog.py', 'records.py', 'search.py', 'archive')
  git('commit', '-qm', 'Original page count')
  put('paging.py', bad)
  git('commit', '-qam', 'Change rounding')
  const suspect = git('rev-parse', 'HEAD')
  const missed = probe().map((arr) => arr.filter((x, i) => x !== Math.ceil((i + 1) / 5)).length)
  check(
    missed.every((x) => x === 20),
    'Shared regression reproduces on every fifth input in three callers',
  )
  const sources = git('grep', '-l', 'from paging import pages', '--', '*.py', '*.ts').split(/\r?\n/)
  check(
    sources.join() === callers.map((s) => s + '.py').join(),
    'Git search across 200,000 lines of synthetic padding finds exactly three importers',
  )
  check(
    git('blame', '--porcelain', '-L', '2,2', 'paging.py').startsWith(suspect) &&
      git('show', 'HEAD^:paging.py') === ok.trimEnd(),
    'Git blame and the parent revision isolate the changed line',
  )
  check(
    (await inspect(dir, 'check_python', 'paging.py')).passed,
    'The faulty formula passes lint, so a behavior test is necessary',
  )
  put('paging.py', git('show', 'HEAD^:paging.py') + '\n')
  let passed = 0
  for (let i = 0; i < 20; i++)
    if (probe().every((row) => row.length === 100 && row.every((v, k) => v === Math.ceil((k + 1) / 5))))
      passed++
  check(
    passed === 20 && git('diff', '--name-only') === 'paging.py',
    '20 fresh Python processes verify 6,000 outputs and only the intended tracked file changed',
  )
  check(
    (await inspect(dir, 'check_python', 'paging.py')).passed,
    'FinalCommand runs Ruff on the corrected file',
  )

  mkdir('packages')
  const names = Array.from({ length: 40 }, (_, i) => 'unit-' + ((i * 13 + 8) % 40))
  const config = (s) => 'packages/' + s + '.json'
  const lookup = (f) => JSON.parse(get(config(f)))
  const save = (name, o) => put(config(name), JSON.stringify(o))
  const ids = names.map((name, i) => ({
    name,
    parents: [...new Set([i - 1, i - 4].filter((k) => k >= 0).map((k) => names[k]))],
    v: 1,
    field: 'rows',
    type: i === 16 ? 'legacy' : 'standard',
  }))
  for (const u of ids) save(u.name, u)
  put('upgrade.md', 'v2 uses items. A legacy reader uses entries instead.')
  const order = [],
    active = new Set(),
    seen = new Set()
  function visit(name) {
    if (active.has(name)) throw Error('Cycle')
    if (seen.has(name)) return
    active.add(name)
    for (const parent of lookup(name).parents) visit(parent)
    active.delete(name)
    order.push(name)
    seen.add(name)
  }
  fs.readdirSync(abs('packages'))
    .sort()
    .forEach((f) => visit(f.slice(0, -5)))
  check(
    order.length === 40 && order.every((s, i) => lookup(s).parents.every((p) => order.indexOf(p) < i)),
    'Inventory and dependency-first traversal of 40 manifests',
  )
  const validate = String.raw`import json, sys, pathlib
def load(n):
    return json.loads((pathlib.Path("packages")/(n+".json")).read_text())
def valid(n):
    src=load(n)
    fixture={"entries": [4,7,9]} if src["type"]=="legacy" else {"items":[4,7,9]}
    return src["v"]==2 and sum(fixture.get(src["field"],[]))==20 and all(load(p)["v"]==2 for p in src["parents"])
print(json.dumps([n for n in sys.argv[1:] if not valid(n)]))`
  const errors = (...ids) => JSON.parse(py('-c', validate, ...ids))
  const original = order.map((s) => hash(get(config(s))))
  function migrate(unit, k) {
    save(unit, { ...lookup(unit), v: 2, field: k })
  }
  let recovered = 0
  for (let i = 0; i < order.length; i++) {
    const name = order[i],
      prior = get(config(name))
    migrate(name, 'items')
    if (!errors(name).length) continue
    const snapshots = order.slice(0, i).map((s) => hash(get(config(s))))
    put(config(name), prior)
    put('progress.json', JSON.stringify({ next: i, order, snapshots }))
    const restart = JSON.parse(get('progress.json'))
    check(
      restart.next === 16 && hash(get(config(name))) === original[i],
      'Incompatible reader at package 17 rolls back to the original bytes',
    )
    check(
      restart.order.every((u, k) => hash(get(config(u))) === (k < i ? restart.snapshots[k] : original[k])),
      'On checkpoint reload all earlier changes survive and later files remain untouched',
    )
    const fix = get('upgrade.md').match(/legacy reader uses (\w+)/)[1]
    migrate(restart.order[restart.next], fix)
    assert.deepEqual(errors(name), [])
    recovered++
  }
  check(
    recovered === 1 && errors(...order).length === 0,
    'All 40 manifests pass independent Python contract checks after one recovery',
  )
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(
      "CREATE TABLE customers(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE invoices(id INTEGER PRIMARY KEY,customer_id INTEGER,amount INTEGER); INSERT INTO customers VALUES(1,'East'),(2,'West'); INSERT INTO invoices VALUES(1,2,75),(2,1,13),(3,1,17);",
    )
    const sql =
      'SELECT c.name, SUM(i.amount) AS total FROM invoices i JOIN customers c ON i.customer_id = c.id GROUP BY c.name ORDER BY c.name;'
    const totals = (query) =>
      db
        .prepare(query)
        .all()
        .map((row) => [row.name, row.total])
    check(
      JSON.stringify(totals(sql.replace('i.customer_id', 'i.id'))) ===
        JSON.stringify([
          ['East', 75],
          ['West', 13],
        ]),
      'Incorrect join yields plausible groups and loses 17 units',
    )
    check(
      JSON.stringify(totals(sql)) ===
        JSON.stringify([
          ['East', 30],
          ['West', 75],
        ]),
      'Customer key restores correct group totals and reconciles all 105 units',
    )
    db.exec(
      'CREATE TABLE readings(tag INTEGER,value INTEGER); WITH RECURSIVE i(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM i WHERE n<30000) INSERT INTO readings SELECT n%1200,n FROM i',
    )
    const q = 'SELECT SUM(value) AS s FROM readings WHERE tag=?'
    function time() {
      const plan = db.prepare('EXPLAIN QUERY PLAN ' + q).all(1)[0].detail
      const query = db.prepare(q),
        times = [],
        values = []
      for (let i = 1; i <= 120; i++) {
        const start = performance.now()
        values.push(query.get(i).s)
        if (i > 20) times.push(performance.now() - start)
      }
      return { plan, p95: times.sort((a, b) => a - b)[94], values }
    }
    const before = time()
    db.exec('CREATE INDEX by_tag ON readings(tag)')
    const after = time()
    check(
      /SCAN readings/.test(before.plan) && /SEARCH readings USING INDEX by_tag/.test(after.plan),
      'SQLite query plan moves from a scan to an indexed lookup',
    )
    check(
      after.values.every((v, i) => before.values[i] === v && v === 25 * (i + 1) + 1200 * 300),
      'All 120 before/after query results match independent arithmetic',
    )
    console.log(
      'INFO  SQLite microbenchmark p95 in milliseconds across 100 warm calls, scan ' +
        before.p95.toFixed(4) +
        ', indexed ' +
        after.p95.toFixed(4),
    )
  } finally {
    db.close()
  }

  const old = { file: 'ops_2026-10-01.csv', rows: ['id,status,units', 'r1,open,31', 'r2,open,44'] }
  const newer = { file: 'ops_2026-10-02.csv', rows: ['units,id,status', '32,r1,closed', '30,r3,open'] }
  const status = merge([newer, old])
  check(
    status.total === 3 &&
      status.groups[0].values.get('open').sort().join() === 'r2,r3' &&
      status.groups[0].values.get('closed').join() === 'r1',
    'Reconcile out-of-order CSV revisions with reordered columns and a superseded status',
  )
  check(
    !merge([newer, { ...old, file: newer.file }]) &&
      !merge([old, { ...newer, rows: [...newer.rows, '31,r3,closed'] }]),
    'Conflicting ranks and duplicate identifiers are not merged',
  )
  const book = 'id,units\nr1,32\nr2,44\nr3,30'
  put('handoff.xlsx', await generate({ format: 'xlsx', title: 'Inventory review', body: book }))
  const table = await inspect(dir, 'inspect_table', 'handoff.xlsx')
  check(
    table.data_rows === 3 &&
      table.sample_including_header.slice(1).reduce((s, r) => s + Number(r[1]), 0) === 106,
    'Spreadsheet round trip verifies row count and independently computed total',
  )
  const action = {
    title: 'Inventory review',
    body: 'Confirm the corrected total of 106 units.\nSend the notes after review.',
  }
  const event = await generate({ ...action, format: 'ics', start: '2027-04-08T11:00', minutes: 45 })
  put('meeting.ics', event)
  put('followup.eml', await generate({ ...action, format: 'eml', to: 'team@example.invalid' }))
  const msg = JSON.parse(
    py(
      '-c',
      'from email import policy, message_from_binary_file\nimport json\nwith open("followup.eml","rb") as f:\n m=message_from_binary_file(f,policy=policy.default)\n print(json.dumps([str(m["To"]),str(m["Subject"]),m.get_body(preferencelist=("plain",)).get_content()]))',
    ),
  )
  check(
    msg[0] === 'team@example.invalid' && msg[1] === action.title && msg[2].includes('106 units'),
    'Python email parser verifies the local recipient, subject and corrected value without delivery',
  )
  const ical = get('meeting.ics'),
    times = ical.match(/DT(?:START|END):\d{8}T\d{6}Z/g)
  const utc = (v) =>
    Date.parse(v.split(':')[1].replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'))
  check(
    (ical.match(/^BEGIN:VEVENT/gm) || []).length === 1 &&
      times.length === 2 &&
      utc(times[1]) - utc(times[0]) === 45 * 60000 &&
      ical.includes('106 units'),
    'A single calendar draft preserves the requested duration and value',
  )
  await assert.rejects(generate({ ...action, format: 'ics', start: '2027-02-29T11:00', minutes: 45 }))
  check(true, 'Impossible meeting dates fail before export')
  check(
    inputs('hey compare image.json n rules.json and keep rules.json the same').join() ===
      'image.json,rules.json',
    'Deduplicate file references while retaining the policy input',
  )
  const services = [
    { id: 's1', public: true, logs: true },
    { id: 's2', public: false, logs: true },
    { id: 's3', public: false, logs: false },
  ]
  put('rules.json', JSON.stringify({ public: false, logs: true }))
  put('image.json', JSON.stringify(services))
  const policy = JSON.parse(get('rules.json'))
  const findings = (rows) =>
    rows.flatMap((x) =>
      Object.entries(policy)
        .filter(([k, v]) => x[k] !== v)
        .map(([k]) => x.id + '.' + k),
    )
  check(
    findings(JSON.parse(get('image.json'))).join() === 's1.public,s3.logs',
    'Synthetic two-rule policy identifies exact violations without flagging the compliant record',
  )
  put('revised.json', JSON.stringify(services.map((v) => ({ ...v, ...policy }))))
  const revised = JSON.parse(get('revised.json'))
  check(
    !findings(revised).length &&
      JSON.stringify(revised[1]) === JSON.stringify(services[1]) &&
      JSON.stringify(services) === get('image.json'),
    'Reparse a corrected disposable manifest, preserving its clean record and original input',
  )

  // Simulated drive movement and checks on two real disposable directories.
  const search = require('../app/project-sources.cjs')
  const portable = require('../app/portable.cjs')
  const projectPath = (root, title) => path.join(root, 'workspace', 'Projects', title)
  const indexKey = (root, id) =>
    path.basename(
      search.location(path.join(root, 'data', 'harness'), { folder: projectPath(root, 'Alpha'), id }).file,
    )
  check(
    indexKey('G:/FinalCommand', 'sample') === indexKey('X:/Relocated Suite', 'sample') &&
      indexKey('G:/FinalCommand', 'other') !== indexKey('G:/FinalCommand', 'sample'),
    'Project search key survives simulated SSD relocation and isolates other project IDs',
  )
  const usb = abs('portableA'),
    next = abs('portableB')
  const homeFor = (d) => path.join(d, 'data', 'harness')
  const home = homeFor(usb)
  const alpha = { id: 'alpha', title: 'Alpha', folder: projectPath(usb, 'Alpha') }
  for (const f of [home, alpha.folder, path.join(alpha.folder, 'Lab', 'Nested'), projectPath(usb, 'General')])
    fs.mkdirSync(f, { recursive: true })
  const source = (f, s) => fs.writeFileSync(path.join(alpha.folder, f), s)
  const find = (mode = 'search', query = 'Atlasmark') => search.run(home, alpha, { mode, query })
  source('public.md', 'Atlasmark one')
  source('Report.log', 'Atlasmark local copy')
  source('Hidden.txt', 'Atlasmark internal')
  source('Lab/Nested/Hidden.txt', 'Atlasmark public')
  source('Lab/Nested/temp01.py', 'def AtlasmarkEntry():\n    return 1\n')
  source('Lab/Nested/report.LOG', 'Atlasmark old copy')
  source('Lab/Nested/ignored.md', 'Atlasmark draft')
  source('.gitignore', 'public.md')
  source('secrets.txt', 'Atlasmark restricted')
  const start = await find()
  check(
    start.stats.count === 7 && start.items.every((z) => !z.cite.includes('secrets.txt')),
    'Default exclusions remain active in an optional search index',
  )
  await find('enable')
  const rules = '# trusted project exclusions\n/Hidden.txt\n*.LoG\nLab/**/temp??.py\n**/ignored.md\n'
  source('.harnessignore', rules)
  const filtered = await find()
  check(
    filtered.stats.excluded === 5 &&
      filtered.stats.count === 2 &&
      filtered.items.length === 2 &&
      filtered.items.some((x) => x.cite.includes('Nested/Hidden.txt')),
    'Search evicts five previously indexed sources with root, name, case and recursive rules',
  )
  check(
    !(await find('map', 'AtlasmarkEntry')).items.length,
    'Excluded functions disappear from the project code map',
  )
  check((await find('auto')).items.length === 2, 'Automatic retrieval omits newly excluded files')
  const protectedRules = require('../app/search-exclusions.cjs').read(alpha.folder)
  source('.harnessignore', 'lab/\n*.log\nHidden.txt\n')
  assert.throws(() => protectedRules.validate(), /harnessignore/)
  check(
    (await find('auto')).items.length === 1,
    'Detect edits to exclusions during refresh and skip excluded subtrees',
  )
  source('.harnessignore', '!secrets.txt')
  await assert.rejects(find('auto'), /harnessignore/)
  source('.harnessignore', '../another-folder')
  await assert.rejects(find('search'), /harnessignore/)
  source('.harnessignore', 'x'.repeat(16385))
  await assert.rejects(find('map'), /harnessignore/)
  check(true, 'Invalid, parent and over-limit rules stop search instead of serving the old index')
  source('.harnessignore', rules)
  check((await find()).items.length === 2, 'A corrected ignore file restores normal project search')
  const stor = path.join(home, 'storages')
  fs.mkdirSync(stor, { recursive: true })
  fs.writeFileSync(
    path.join(stor, 'workspace.json'),
    JSON.stringify({
      global: { defaultWorkspaceId: 'gen' },
      tables: {
        workspaces: {
          gen: { path: projectPath(usb, 'General') },
          alpha: { path: alpha.folder, sessionIds: ['live-qa'] },
          external: { path: abs('external'), sessionIds: ['outside'] },
        },
      },
    }),
  )
  fs.writeFileSync(
    path.join(stor, 'project-notes.json'),
    JSON.stringify({ alpha: { text: 'Verified on the test drive' } }),
  )
  portable.prepare(home, projectPath(usb, 'General'))
  const fixtureGuard = (p) => path.dirname(p) === dir && ['portableA', 'portableB'].includes(path.basename(p))
  assert.ok(fixtureGuard(usb) && fixtureGuard(next) && !fs.existsSync(next))
  fs.renameSync(usb, next)
  const afterHome = homeFor(next)
  check(
    portable.prepare(afterHome, projectPath(next, 'General')) === 2,
    'Moving the disposable app tree rebases its two internal project paths',
  )
  const project = require('../app/projects.cjs')
  const restored = project.lookup(afterHome, 'live-qa')
  check(
    restored.folder === projectPath(next, 'Alpha') &&
      restored.note === 'Verified on the test drive' &&
      project.lookup(afterHome, 'outside').folder === abs('external'),
    'Session association and project note survive relocation without rewriting external paths',
  )
  const relocated = await search.run(afterHome, restored, { mode: 'auto', query: 'Atlasmark' })
  check(
    relocated.items.length === 2 && relocated.stats.changed === 0 && relocated.auto,
    'The relocated index resumes automatic search without rebuilding unchanged files',
  )
  await search.run(afterHome, restored, { mode: 'clear' })
  check(
    !search.state(afterHome, restored).enabled &&
      fs.readdirSync(restored.folder).sort().join() ===
        '.gitignore,.harnessignore,Hidden.txt,Lab,Report.log,public.md,secrets.txt',
    'Clear index removes cached search state and leaves the source folder unchanged',
  )
}
scratch(run)
  .then(() => {
    check(used && !fs.existsSync(used), 'No temporary repository remains after the run')
    console.log(n + ' scenario checks passed.')
  })
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
