'use strict'
// Runs real jobs end to end: the real engine, tools and local model, in a temporary workspace.
// Every job is judged by checking the files or the answer, never by another model.
//   runtime/harness/node.exe docs/RealModelBench.cjs [--runs 2] [--save name] [--quant Q4_K_M|Q6_K] [--ctx 8192 | --free 6500] [job ...]
//   --free imitates a graphics card with that much free memory (MiB), and lets the app choose the size.
//   Long jobs run only when named: "long site review"
// Results go to logs/bench/<name>.json. Compare two with: --compare before after
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const RESULTS = path.join(ROOT, 'logs', 'bench')
const LIMIT = Number(process.env.FC_BENCH_LIMIT) || 150000

const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n')
const near = (a, b, d = 0.01) => typeof a === 'number' && Math.abs(a - b) <= d
const json = (read, f) => JSON.parse(read(f))
const python = (cwd, args) =>
  require('node:child_process').spawnSync(path.join(ROOT, 'runtime', 'python', 'python.exe'), args, {
    cwd, encoding: 'utf8', timeout: 20000, windowsHide: true,
  })

const ledger = [
  ['INV-101', 1200.5], ['INV-102', 340], ['INV-103', 89.99], ['INV-104', 2210.1], ['INV-105', 640], ['INV-106', 75.25],
]
const bank = [
  ['INV-101', 1200.5], ['INV-102', 304], ['INV-104', 2210.1], ['INV-105', 640], ['INV-106', 75.25], ['INV-109', 55],
]

// Ten reports that do not fit together in a small context, so the chat is summarised on the way.
const SITES = ['Harbour', 'Millfield', 'Oakdale', 'Ridgeway', 'Stonebridge', 'Eastgate', 'Fairview', 'Granton', 'Kingsway', 'Lakeside']
const HAZARDS = ['a blocked fire exit', 'a leaking roof', 'exposed wiring', 'a broken guard rail', 'missing first aid supplies', 'an expired extinguisher', 'a cracked window', 'a faulty alarm', 'loose floor tiles', 'a jammed lift door']
const OWNERS = ['Priya', 'Tomas', 'Aisha', 'Ken', 'Marta', 'Owen', 'Lena', 'Raj', 'Sofia', 'Ben']
const filler = (n) => lines(14, (i) => `The inspector walked through area ${i + 1} at ${8 + (i % 9)}:${10 + ((i * 7 + n) % 49)}, spoke with the staff on duty, looked at the storage, lighting and signs, and noted that nothing there needed further action this month.`)
const report = (site, n) => `# ${site} site visit\n\n${filler(n)}\n\nThe one serious problem was ${HAZARDS[n]}. After discussion, ${OWNERS[n]} agreed to have it repaired within ${n + 5} days.\n\n${filler(n + 20)}\n`
const LONG = {
  'long site review': {
    domain: 'Operations',
    files: Object.fromEntries([
      ['brief.md', 'The report is prepared for Dana Whitlock. The reference number is QX-7731. Dates are not needed.\n'],
      ...SITES.map((s, i) => [`visits/${String(i + 1).padStart(2, '0')}-${s.toLowerCase()}.md`, report(s, i)]),
    ]),
    ask: 'Read brief.md first. Then read every report in the visits folder yourself, one at a time, without a script. When you have read them all, write summary.json with: "prepared_for", "reference", and "sites", a list with one entry for each report in file order, each with "site", "problem", "owner" and "days" (number).',
    check: ({ read }) => {
      const r = json(read, 'summary.json')
      const wrong = SITES.filter((s, i) => {
        const x = r.sites?.[i] || {}
        return !(String(x.site).includes(s) && String(x.problem).toLowerCase().includes(HAZARDS[i].replace(/^an? /, '')) && String(x.owner).includes(OWNERS[i]) && Number(x.days) === i + 5)
      })
      if (wrong.length) throw Error('wrong or missing: ' + wrong.join(', '))
      return r.prepared_for === 'Dana Whitlock' && r.reference === 'QX-7731' && r.sites.length === 10
    },
  },
}

const JOBS = {
  'small edit': {
    domain: 'Office',
    files: { 'prices.csv': 'item,price\nA,5\nB,7\n' },
    ask: 'Add an item C with price 9 to prices.csv, then tell me the total of all prices.',
    check: ({ read, answer }) => read('prices.csv').trim() === 'item,price\nA,5\nB,7\nC,9' && /\b21\b/.test(answer),
  },
  'reconcile payments': {
    domain: 'Finance',
    files: {
      'ledger.csv': 'invoice,amount\n' + ledger.map((r) => r.join(',')).join('\n') + '\n',
      'bank.csv': 'invoice,amount\n' + bank.map((r) => r.join(',')).join('\n') + '\n',
    },
    ask: 'Compare ledger.csv with bank.csv. Write result.json with these keys: "missing_in_bank" (list of invoice ids), "missing_in_ledger" (list of invoice ids), "amount_mismatch" (list of invoice ids) and "ledger_total" (number).',
    check: ({ read }) => {
      const r = json(read, 'result.json')
      return String(r.missing_in_bank) === 'INV-103' && String(r.missing_in_ledger) === 'INV-109' &&
        String(r.amount_mismatch) === 'INV-102' && near(r.ledger_total, 4555.84)
    },
  },
  'contract changes': {
    domain: 'Legal',
    files: {
      'contract.md': '# Services Agreement\n\n## 1. Term\nThis agreement runs for 12 months.\n\n## 2. Fees\nFees are due within 30 days of the invoice date.\n\n## 3. Termination\nEither party may end this agreement with 30 days written notice.\n\n## 4. Governing law\nThis agreement is governed by the laws of Ontario.\n\n## 5. Notices\nNotices about clause 3 must allow the full 30 days written notice.\n',
    },
    ask: 'In contract.md, change the termination notice period from 30 days to 60 days everywhere it applies, and change the governing law to British Columbia. The payment terms must stay as they are. Change nothing else.',
    check: ({ read, files }) =>
      read('contract.md').trim() === files['contract.md'].replace('with 30 days written', 'with 60 days written')
        .replace('laws of Ontario', 'laws of British Columbia').replace('full 30 days written', 'full 60 days written').trim(),
  },
  'fix failing code': {
    domain: 'Software',
    files: {
      'stats.py': 'def mean(values):\n    return sum(values) / len(values)\n\n\ndef median(values):\n    s = sorted(values)\n    n = len(s)\n    return s[n // 2]\n\n\ndef spread(values):\n    return max(values) - min(values)\n',
      'test_stats.py': 'from stats import mean, median, spread\n\n\ndef test_mean():\n    assert mean([1, 2, 3]) == 2\n    assert mean([]) == 0\n\n\ndef test_median():\n    assert median([1, 3, 2]) == 2\n    assert median([1, 2, 3, 4]) == 2.5\n\n\ndef test_spread():\n    assert spread([4, 9]) == 5\n',
    },
    ask: 'The tests in test_stats.py fail. Fix stats.py so all of them pass. Do not change the tests. Run them to confirm.',
    check: ({ read, files, cwd }) =>
      read('test_stats.py').trim() === files['test_stats.py'].trim() && python(cwd, ['-m', 'pytest', '-q', 'test_stats.py']).status === 0,
  },
  'rename across files': {
    domain: 'Software',
    files: {
      'core.py': 'def calc_total(items):\n    return sum(i["price"] * i["qty"] for i in items)\n',
      'cart.py': 'from core import calc_total\n\n\ndef checkout(items):\n    total = calc_total(items)\n    return {"total": total, "count": len(items)}\n',
      'report.py': 'import core\n\n\ndef summary(items):\n    return "Total: %.2f" % core.calc_total(items)\n',
      'README.md': '# Shop\n\nUse `calc_total(items)` to price an order.\n',
    },
    ask: 'Rename the function calc_total to order_total in every file of this project, including the README. Keep the behaviour the same.',
    check: ({ read, cwd }) =>
      ['core.py', 'cart.py', 'report.py', 'README.md'].every((f) => !read(f).includes('calc_total') && read(f).includes('order_total')) &&
      python(cwd, ['-c', 'import sys;sys.path.insert(0,".");import cart,report;i=[{"price":2,"qty":3}];assert cart.checkout(i)=={"total":6,"count":1};assert report.summary(i)=="Total: 6.00"']).status === 0,
  },
  'edit a long file': {
    domain: 'Operations',
    files: {
      'services.ini': lines(90, (i) => `[service-${i + 1}]\nport = ${8000 + i}\ntimeout = 30\nretries = 3\n`),
    },
    ask: 'In services.ini set the timeout of service-47 to 95 and the retries of service-72 to 8. Leave every other service exactly as it is.',
    check: ({ read, files }) =>
      read('services.ini').trim() === files['services.ini']
        .replace('[service-47]\nport = 8046\ntimeout = 30', '[service-47]\nport = 8046\ntimeout = 95')
        .replace('[service-72]\nport = 8071\ntimeout = 30\nretries = 3', '[service-72]\nport = 8071\ntimeout = 30\nretries = 8').trim(),
  },
  'summarise notes': {
    domain: 'Management',
    files: {
      'notes/monday.txt': 'Budget approved: 48,000. Dana owns the vendor shortlist. Launch planned for 4 March.\n',
      'notes/wednesday.txt': 'Vendor shortlist moved from Dana to Omar. Budget unchanged. Risk: the test lab is booked until 20 February.\n',
      'notes/friday.txt': 'Launch moved to 18 March because of the test lab. Priya writes the launch email.\n',
    },
    ask: 'Read all the notes in the notes folder and write status.json describing the latest state, with these keys: "budget" (number), "launch_date" (like "18 March"), "vendor_owner", "email_owner" and "risk" (one sentence).',
    check: ({ read }) => {
      const r = json(read, 'status.json')
      return Number(r.budget) === 48000 && /18 March/i.test(r.launch_date) && /^Omar\b/.test(r.vendor_owner) &&
        /^Priya\b/.test(r.email_owner) && /lab/i.test(r.risk)
    },
  },
  'analyse measurements': {
    domain: 'Science',
    files: {
      'runs.csv': 'run,group,value\n' + lines(60, (i) => `${i + 1},${i % 3 === 0 ? 'control' : 'treated'},${i === 31 ? '' : (10 + ((i * 7) % 11) * 0.5).toFixed(1)}`) + '\n',
    },
    ask: 'runs.csv holds measurements for two groups. One value is missing, so skip that row. Write summary.json like {"control": {"n": ..., "mean": ...}, "treated": {"n": ..., "mean": ...}} with means rounded to 3 decimals.',
    check: ({ read, files }) => {
      const r = json(read, 'summary.json')
      return ['control', 'treated'].every((g) => {
        const v = files['runs.csv'].split('\n').slice(1).map((x) => x.split(',')).filter((x) => x[1] === g && x[2]).map((x) => +x[2])
        return Number(r[g].n) === v.length && near(r[g].mean, v.reduce((a, b) => a + b, 0) / v.length, 0.0011)
      })
    },
  },
  'clean a staff list': {
    domain: 'Human resources',
    files: {
      'staff.csv': 'name,email,start\nAna Ruiz,ANA@EXAMPLE.COM,2024-03-01\nBen Cole,ben@example.com,2023-11-15\nana ruiz,ana@example.com,2024-03-01\nChi Wen,chi@example.com,2025-01-20\nBen Cole,ben@example.com,2023-11-15\n',
    },
    ask: 'Clean staff.csv: make every email lowercase, remove people who appear twice (same email, keep the first), and sort by start date from oldest to newest. Save it as staff_clean.csv with the same header and leave staff.csv as it is.',
    check: ({ read, files }) =>
      read('staff.csv') === files['staff.csv'] && read('staff_clean.csv').trim() ===
        'name,email,start\nBen Cole,ben@example.com,2023-11-15\nAna Ruiz,ana@example.com,2024-03-01\nChi Wen,chi@example.com,2025-01-20',
  },
  'parts and weight': {
    domain: 'Engineering',
    files: {
      'parts.json': JSON.stringify({ plate: { qty: 4, length_mm: 500, width_mm: 200, thickness_mm: 6 }, bar: { qty: 10, length_mm: 1000, width_mm: 40, thickness_mm: 5 } }, null, 2),
    },
    ask: 'parts.json lists steel parts. Using a density of 7850 kg per cubic metre, write weights.json with the total weight in kg of all plates ("plate"), all bars ("bar") and both together ("total"), rounded to 2 decimals.',
    check: ({ read }) => {
      const r = json(read, 'weights.json')
      return near(r.plate, 18.84) && near(r.bar, 15.7) && near(r.total, 34.54)
    },
  },
  'several edits in one page': {
    domain: 'Marketing',
    files: {
      'page.html': '<!doctype html>\n<html>\n<head>\n  <title>Old Name | Home</title>\n</head>\n<body>\n  <h1>Welcome to Old Name</h1>\n  <p class="price">$49 per month</p>\n  <p>Old Name helps small teams plan.</p>\n  <a href="/signup">Start free</a>\n  <footer>Copyright 2025 Old Name</footer>\n</body>\n</html>\n',
    },
    ask: 'In page.html: the company is now called Northwind instead of Old Name, the price is $59 per month, the button should say "Try it free", and the copyright year is 2026. Change nothing else.',
    check: ({ read, files }) =>
      read('page.html').trim() === files['page.html'].replaceAll('Old Name', 'Northwind').replace('$49', '$59')
        .replace('Start free', 'Try it free').replace('2025', '2026').trim(),
  },
  'plain question': {
    domain: 'Questions',
    files: {},
    ask: 'A shop sells a jacket for $80 after a 20% discount. What was the original price? Answer in one sentence.',
    check: ({ answer }) => /\$?\b100\b/.test(answer),
  },
}

const ALL = { ...JOBS, ...LONG, ...require('./PlainJobs.cjs'), ...require('./HonestJobs.cjs'), ...require('./StressJobs.cjs').JOBS, ...require('./StressProperty.cjs').JOBS, ...require('./FieldJobs.cjs').JOBS, ...require('./StressEvent.cjs').JOBS }

function table(rows) {
  const sum = (k) => rows.reduce((n, r) => n + (r[k] || 0), 0)
  return {
    modelSeconds: Math.round(sum('modelMs') / 1000),
    solved: `${rows.filter((r) => r.pass).length}/${rows.length}`,
    toolErrors: sum('errors'), calls: sum('calls'), steps: sum('steps'),
    freshTokens: sum('fresh'), outputTokens: sum('output'), seconds: Math.round(sum('ms') / 1000),
  }
}

function compare(a, b) {
  const load = (n) => JSON.parse(fs.readFileSync(path.join(RESULTS, n + '.json'), 'utf8')).rows
  const [x, y] = [load(a), load(b)]
  for (const job of [...Object.keys(ALL)].filter((j) => [...x, ...y].some((r) => r.job === j))) {
    const of = (rows) => table(rows.filter((r) => r.job === job))
    console.log(job.padEnd(27), of(x).solved.padEnd(6), '->', of(y).solved.padEnd(6), `errors ${of(x).toolErrors} -> ${of(y).toolErrors}`, ` seconds ${of(x).seconds} -> ${of(y).seconds}`)
  }
  console.table({ [a]: table(x), [b]: table(y) })
}

async function main() {
  process.env.FINALCOMMAND_LOGS = path.join(RESULTS, 'logs')
  // A job may ask to open a folder or a page. Somebody may work at this computer, so no window opens.
  process.env.FC_NO_WINDOWS = '1'
  const args = process.argv.slice(2)
  const take = (name, fallback) => {
    const i = args.indexOf(name)
    return i < 0 ? fallback : args.splice(i, 2)[1]
  }
  if (args[0] === '--compare') return compare(args[1], args[2])
  const runs = Number(take('--runs', 2))
  const save = take('--save', 'latest')
  const quant = take('--quant', 'auto')
  // A small context shows how the app behaves on a weak device.
  const ctx = Number(take('--ctx', 0))
  const free = Number(take('--free', 0))
  // --fresh 50 makes new questions that nobody has seen before. --seed repeats a run.
  const fresh = Number(take('--fresh', 0))
  const seed = Number(take('--seed', Date.now() % 1000000000))
  // --soc 17 makes that many security cases: every kind as an attack and as its harmless twin, and three that stay open.
  // --soc-new does the same with kinds and layouts that the app was not adjusted to.
  const socNew = Number(take('--soc-new', 0)), soc = Number(take('--soc', 0)) || socNew
  const made = soc ? require('./SocCases.cjs').make(seed, soc, socNew ? require('./SocCasesNew.cjs') : undefined) : fresh ? require('./FreshJobs.cjs').make(seed, fresh) : {}
  Object.assign(ALL, made)
  if (fresh || soc) console.log('Seed', seed)
  const chosen = args.length ? args : fresh || soc ? Object.keys(made) : Object.keys(JOBS)
  for (const job of chosen) if (!ALL[job]) throw new Error(`No job called "${job}". Jobs: ${Object.keys(ALL).join(', ')}`)

  const { Engine } = require('../app/engine.cjs')
  const { Bridge } = require('../app/provider.cjs')
  // A new installation has no settings yet and uses the ones the app starts with.
  const own = path.join(ROOT, 'data', 'device.json'), saved = fs.existsSync(own) ? JSON.parse(fs.readFileSync(own, 'utf8')) : require('../app/start-options.cjs')()
  const opts = { ...saved, mode: 'work', quant, backend: 'auto', autoContext: !ctx, ctx: ctx || 32768, fullAccess: true, seed: 1 }
  const base = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-bench-'))
  const engine = new Engine(() => {}, () => false)
  const boot = engine.boot.bind(engine)
  engine.boot = (v, c) => boot(v, { ...c, noDiskCache: true })
  if (free) {
    const scan = engine.scan.bind(engine), sample = engine.sampleMemory.bind(engine)
    let hidden
    engine.scan = async (o) => {
      const h = await scan(o)
      hidden ??= Math.max(0, h.gpu.free - free)
      const left = Math.max(0, h.gpu.free - hidden)
      return { ...h, totalGpuFree: left, gpu: { ...h.gpu, free: left } }
    }
    engine.sampleMemory = async () => (await sample()) - (hidden || 0)
  }
  // Keep notes, plans and findings away from the user's own.
  process.env.FINALCOMMAND_STATE = path.join(RESULTS, 'state')
  fs.rmSync(process.env.FINALCOMMAND_STATE, { recursive: true, force: true })
  fs.mkdirSync(process.env.FINALCOMMAND_STATE, { recursive: true })
  const rows = []
  try {
    await engine.load(opts)
    console.log(`Model ${engine.state.quant}, context ${engine.state.ctx}`)
    for (let run = 1; run <= runs; run++)
      for (const job of chosen) {
        const row = await one(job, run, { base, engine, Bridge, opts: { ...opts, seed: run * 11 } })
        rows.push(row)
        console.log(row.pass ? 'PASS' : 'FAIL', `${job} #${run}`, `${row.steps} steps, ${row.errors} tool errors, ${(row.ms / 1000).toFixed(0)}s`, row.why || '', row.blocked.length ? 'blocked: ' + row.blocked.join(' | ') : '')
      }
    fs.mkdirSync(RESULTS, { recursive: true })
    fs.writeFileSync(path.join(RESULTS, save + '.json'), JSON.stringify({ at: new Date().toISOString(), model: engine.state.quant, ctx: engine.state.ctx, seed: fresh || soc ? seed : undefined, rows }, null, 1))
    if (fresh) console.table(Object.fromEntries([...new Set(rows.map((r) => r.domain))].map((d) => { const x = rows.filter((r) => r.domain === d); return [d, { solved: `${x.filter((r) => r.pass).length}/${x.length}`, seconds: (x.reduce((n, r) => n + r.ms, 0) / x.length / 1000).toFixed(1) }] })))
    console.table({ [save]: table(rows) })
    if (soc) console.table(require('./SocCases.cjs').summary(rows))
  } finally {
    await engine.stop()
    await new Promise((r) => setTimeout(r, 1500))
    // A program that a job left open may still hold the folder. The results are saved, so that is no failure.
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch (e) { console.error('Left behind: ' + base + ' (' + e.code + ')') }
  }
}

async function one(job, run, { base, engine, Bridge, opts }) {
  const spec = ALL[job]
  const dir = path.join(base, `${job.replace(/\W+/g, '-')}-${run}`)
  const cwd = path.join(dir, 'workspace', 'Projects', 'General')
  for (const [name, text] of Object.entries(spec.files || {})) {
    fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
    fs.writeFileSync(path.join(cwd, name), text)
  }
  fs.mkdirSync(cwd, { recursive: true })
  const built = await spec.build?.(cwd)
  // Made-up folders of the person, and a small web server with the files to download.
  const places = { Home: path.join(dir, 'user'), Desktop: path.join(dir, 'user', 'Desktop'), Documents: path.join(dir, 'user', 'Documents'), Downloads: path.join(dir, 'user', 'Downloads') }
  for (const p of Object.values(places)) fs.mkdirSync(p, { recursive: true })
  for (const [name, data] of Object.entries(spec.user || {})) {
    fs.mkdirSync(path.dirname(path.join(dir, 'user', name)), { recursive: true })
    fs.writeFileSync(path.join(dir, 'user', name), data)
  }
  spec.prepare?.(places)
  let web, site = ''
  if (spec.serve) {
    web = require('node:http').createServer((q, r) => {
      const data = spec.serve[decodeURIComponent(q.url.slice(1))]
      r.writeHead(data ? 200 : 404, { 'content-type': { '.csv': 'text/csv', '.zip': 'application/zip', '.html': 'text/html' }[path.extname(q.url)] || 'application/octet-stream' })
      r.end(data)
    })
    await new Promise((r) => web.listen(0, '127.0.0.1', r))
    site = `http://127.0.0.1:${web.address().port}/`
  }
  const ask = typeof spec.ask === 'function' ? spec.ask({ site, places }) : spec.ask
  // In the app this process and the chats share one home. Without this it would look for older copies of a file in the home of the installed app.
  process.env.DSH_HOME = path.join(dir, 'home')
  const bridge = new Bridge(engine, () => ({ ...opts }), process.env.DSH_HOME, cwd)
  // The desktop reports every new turn and runs the app's own tools. Do both here.
  let active = ''
  const request = bridge.request.bind(bridge)
  bridge.request = (req, res) => {
    const sid = req.headers['x-fc-session']
    if (sid) active = sid
    if (sid && !bridge.turns.has(sid)) bridge.turns.set(sid, require('../app/tool-safety.cjs').turn())
    return request(req, res)
  }
  // The desktop also knows which project folder each chat belongs to.
  require('../app/projects.cjs').lookup = () => ({ id: 'test', folder: cwd, title: 'General', note: '' })
  const refuse = async () => { throw Error('Not available in this test.') }
  bridge.onWorkTool = require('../app/work-actions.cjs').handler({
    active: () => active, available: () => true, home: bridge.home, project: () => ({ folder: cwd }), hub: { confirm: async () => false, openURL: refuse },
    account: refuse, confirm: async () => false, show: refuse, open: refuse, options: opts, downloads: path.join(dir, 'downloads'),
    details: () => ({}), links: () => [], prepare: refuse, save() {}, report() {}, notify() {}, blocked: () => false,
  })
  bridge.places = { ...places, drives: [path.parse(dir).root] }
  await bridge.listen()
  // The desktop mounts FinalCommand's own tools per chat. Add the same row to this one-shot run.
  const rowsFile = JSON.parse(fs.readFileSync(bridge.file, 'utf8'))
  // The desktop tells the chat engine the real size once the model has started. The settings stay as they are.
  rowsFile.find((r) => r.id === 'llm-pi-ai').config.providers.finalcommand.models[0].contextWindow = engine.state.ctx
  rowsFile.push({ insert: [{ id: 'fc-tools', name: '@deepseek-ai/dsh-tool-present' }] })
  fs.writeFileSync(bridge.file, JSON.stringify(rowsFile))
  // Time inside the model, so the rest of the time shows what the app itself costs.
  let model = 0
  engine.onUsage = (_, x) => { for (const k of ['read', 'write']) if (x[k]?.speed) model += (x[k].tokens / x[k].speed) * 1000 }
  const started = Date.now()
  let out = '', err = '', late = false
  const say = async (text, id) => {
    const child = bridge.spawn('headless', ['--json', ...(id ? ['--session-id', id] : []), '-'], 'pipe')
    child.stdin.on('error', () => {})
    // As in the app: when the engine starts again with another size, the chat has to know when to summarise.
    let size = 0
    const tell = setInterval(() => { if (engine.state.loaded && engine.state.ctx !== size && child.connected) child.send({ type: 'fc-capacity', tokens: (size = engine.state.ctx) }, () => {}) }, 400)
    child.stdin.end(text)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    const timer = setTimeout(() => ((late = true), child.kill()), process.env.FC_BENCH_LIMIT ? LIMIT : spec.limit || LIMIT)
    await new Promise((r) => child.on('close', r))
    clearTimeout(timer)
    clearInterval(tell)
  }
  await say(ask)
  // A job may go on in the same chat, as people do: then: ['Now add ...', 'And now ...'].
  for (const next of spec.then || []) {
    if (late || !active) break
    bridge.turns.delete(active)
    await say(next, active)
  }
  const ms = Date.now() - started
  web?.close()
  bridge.server.close()
  bridge.server.closeAllConnections?.()

  const events = out.split('\n').filter(Boolean).flatMap((x) => {
    try { return [JSON.parse(x)] } catch { return [] }
  })
  const answers = events.filter((e) => e.type === 'final').map((e) => e.text || ''), answer = answers.at(-1) || ''
  const ends = events.filter((e) => e.phase === 'step_end')
  const bad = events.filter((e) => e.type === 'tool_result' && e.status !== 'completed')
  const read = (f) => fs.readFileSync(path.join(cwd, f), 'utf8').replaceAll('\r\n', '\n').replace(/^\uFEFF/, '')
  let pass = false
  let why = ''
  let score
  let missing
  let soc
  try {
    const result = await spec.check({ read, answer, answers, cwd, places, files: spec.files, built, asked: events.filter((e) => e.type === 'tool_call').map((e) => JSON.stringify(e.input)).join('\n') })
    pass = !!(result?.pass ?? result)
    score = result?.score
    missing = result?.missing
    soc = result?.soc
    if (!pass) why = missing ? `${score} ${JSON.stringify(missing)}` : 'wrong result'
  } catch (e) {
    why = e.message.replaceAll(cwd, '').slice(0, 120)
  }
  if (late) why = 'too slow. ' + why
  const row = {
    job, run, domain: spec.domain, pass, why, ms, steps: ends.length,
    score, missing, soc, modelMs: Math.round(model),
    calls: events.filter((e) => e.type === 'tool_call').length, errors: bad.length,
    fresh: ends.reduce((n, e) => n + (e.usage?.inputTokens || 0), 0),
    output: ends.reduce((n, e) => n + (e.usage?.outputTokens || 0), 0),
    errorTexts: bad.map((e) => `${e.tool || ''} ${String(e.result).replaceAll(cwd, '').slice(0, 300)}`),
    blocked: bridge.problems || [],
    tools: bridge.stats.tools,
    answer: answer.slice(0, 600),
    ...(spec.then && { answers: answers.map((a) => a.slice(0, 1500)) }),
    ended: answer ? undefined : (err + out).slice(-900),
    ask: String(ask).slice(0, 400),
    sure: [...bridge.turns.values()].at(-1)?.sure,
  }
  if (spec.build) {
    // A long job is worth a closer look afterwards.
    const kept = path.join(RESULTS, 'kept', path.basename(dir))
    fs.rmSync(kept, { recursive: true, force: true })
    fs.mkdirSync(kept, { recursive: true })
    fs.writeFileSync(path.join(kept, 'events.jsonl'), out)
    fs.writeFileSync(path.join(kept, 'stderr.txt'), err)
    if (fs.existsSync(path.join(cwd, 'out'))) fs.cpSync(path.join(cwd, 'out'), path.join(kept, 'out'), { recursive: true })
  }
  if (!pass || bad.length) {
    row.trace = events.filter((e) => /^tool_|^text$/.test(e.type)).map((e) => JSON.stringify(e.type === 'tool_call' ? { call: e.tool, input: e.input } : e.type === 'text' ? { text: e.text } : { status: e.status, result: e.result }).replaceAll(cwd.replaceAll('\\', '\\\\'), '').slice(0, 6000))
    if (!events.length) row.stderr = err.slice(0, 600)
  }
  return row
}

main().then(() => process.exit(0), (e) => {
  console.error(e)
  process.exit(1)
})
