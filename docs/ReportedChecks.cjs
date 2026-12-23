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
async function web() {
  // The network is played by a small stand in, so this holds without internet.
  const run = (code) => JSON.parse(py(`import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))}); import fc_pro\n${code}`))
  const wiki = run(`
PAGES = {"Jaguar": {"title": "Jaguar", "extract": "The jaguar is a large cat and the only living member of the genus Panthera in the Americas.", "type": "standard"}}
def get(url, **k):
    import urllib.parse as u
    if "/page/summary/" in url:
        t = u.unquote(url.rsplit("/", 1)[1]).replace("_", " ")
        return (200, {}, json.dumps(PAGES[t]).encode()) if t in PAGES else (404, {}, b"")
    if "opensearch" in url: return 200, {}, b'["x", [], [], []]'
    return 200, {}, json.dumps({"query": {"search": [{"title": "Jaguar"}] if "Panthera" in url else []}}).encode()
fc_pro._http_get = get
print(json.dumps([fc_pro.action_wiki_summary({"query": "Jaguar Panthera onca big cat"}), fc_pro.action_wiki_summary({"query": "qzx nothing"})]))`)
  ok(wiki[0].title === 'Jaguar' && wiki[0].searchedFor, JSON.stringify(wiki))
  ok(/no article/.test(wiki[1].error), JSON.stringify(wiki))
  const page = run(`
html = "<html><head><title>T</title></head><body><header><h1>Prices 2026</h1></header><main><section><h2>Plan <b>Pro</b></h2><p>" + "It costs 20 a month and holds all functions of the app for one person. " * 6 + "</p></section></main></body></html>"
fc_pro._http_get = lambda url, **k: (200, {"Content-Type": "text/html"}, html.encode())
print(json.dumps(fc_pro.action_fetch_url({"url": "https://example.com"})))`)
  ok(['Prices 2026', 'Plan Pro'].every((h) => JSON.stringify([page.headings, page.text]).includes(h)), JSON.stringify(page))
}
const all = { documents, web }
;(async () => {
  const only = process.env.FC_ONLY
  try { for (const [name, f] of Object.entries(all)) if (!only || only === name) await f() } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch {} }
  console.log(`Reported faults: ${checks} checks passed.`)
  process.exit(process.exitCode || 0)
})().catch((e) => { console.error(e); process.exit(1) })
