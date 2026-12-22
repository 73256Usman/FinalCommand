'use strict'
// Uses every everyday tool for real, once per action, and checks the result by a second way.
// Needs the internet for the web part. Prints works, broken or not tested for each line.
//   runtime/harness/node.exe docs/EveryTool.cjs [part of a name]
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const ROOT = path.resolve(__dirname, '..')
const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-every-'))
process.env.FINALCOMMAND_STATE = path.join(dir, 'state')
fs.mkdirSync(process.env.FINALCOMMAND_STATE)
const cwd = path.join(dir, 'project')
fs.mkdirSync(cwd)
const app = (f) => require(path.join(ROOT, 'app', f))
const pro = app('pro-workbench.cjs'), dev = app('dev-workbench.cjs'), local = app('local-tools.cjs'), memory = app('memory-db.cjs'), intel = app('harness-intel.cjs')
const at = (f) => path.join(cwd, f)
const python = (code) => execFileSync(path.join(ROOT, 'runtime', 'python', 'python.exe'), ['-I', '-X', 'utf8', '-c', code], { cwd, encoding: 'utf8' }).trim()
const doc = (a) => pro.docAnalytics(a, cwd, AbortSignal.timeout(90000))
const web = (a) => pro.researchWeb(a, cwd, AbortSignal.timeout(45000))
const git = (a) => dev.gitOps(a, cwd, AbortSignal.timeout(45000))
const say = (v) => JSON.stringify(v)
const need = (ok, v) => { if (!ok) throw Error(say(v).slice(0, 400)) }
const rows = []
const only = process.argv[2]
async function use(name, fn) {
  if (only && !only.split('|').some((x) => name.includes(x))) return
  const t = Date.now()
  try { await fn(); rows.push([name, 'works', '']) } catch (e) { rows.push([name, 'BROKEN', String(e.message).replaceAll(cwd, '').slice(0, 420)]) }
  const r = rows.at(-1)
  console.log(r[1].padEnd(7), name, `${Date.now() - t} ms`, r[2])
}
// Tests that do not touch each other's files run three at a time.
let running = 0
const queue = [], together = []
const alongside = (name, fn) => together.push((async () => {
  if (running >= 3) await new Promise((go) => queue.push(go))
  else running++
  try { await use(name, fn) } finally { if (queue.length) queue.shift()(); else running-- }
})())
const skip = (name, why) => { if (!only) { rows.push([name, 'not tested', why]); console.log('not tested', name, why) } }

;(async () => {
  fs.writeFileSync(at('sales.csv'), 'region,product,qty,price\nNorth,Äpfel,10,1.50\nSouth,"Pears, red",4,2.25\nNorth,Plums,7,3.00\n')
  fs.writeFileSync(at('Ümlaut notes.md'), '# Title\n\nHello **world** and café.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
  // ---- Python ----
  await use('python: runs, umlauts, exit code', async () => { const r = await local.runPython({ code: 'print("Äß€", 2**100)', cwd }); need(say(r).includes('Äß€') && say(r).includes('1267650600228229401496703205376'), r) })
  await use('python: an error is reported as an error', async () => { const r = await local.runPython({ code: 'print(undefined_name)', cwd }); need(r.exitCode !== 0 && /NameError/.test(say(r)), r) })
  await use('python: a script that hangs is stopped', async () => { const r = await local.runPython({ code: 'while True: pass', cwd, timeoutMs: 2000 }); need(/timed|timeout/i.test(say(r)), r) })
  await use('python: very long output stays readable', async () => { const r = await local.runPython({ code: 'for i in range(60000): print("line", i)', cwd }); need(say(r).length < 60000 && /line 59999/.test(say(r)), { size: say(r).length, end: say(r).slice(-300) }) })
  await use('python: libraries for data, documents, charts', async () => { const r = await local.runPython({ code: 'import pandas, numpy, scipy, sympy, duckdb, openpyxl, docx, pptx, pypdf, PIL, matplotlib\nprint("all")', cwd }); need(/all/.test(r.stdout || ''), r) })
  await use('python: chart saved as picture', async () => { const r = await local.runPython({ code: 'import matplotlib.pyplot as p\np.plot([1,2,3]); p.savefig("chart.png")', cwd }); need(fs.existsSync(at('chart.png')) && fs.statSync(at('chart.png')).size > 3000, r) })
  // ---- Documents ----
  await use('sql: sum over csv', async () => { const r = await doc({ action: 'sql_query', sql: "SELECT region, sum(qty*price) AS t FROM 'sales.csv' GROUP BY region ORDER BY region" }); need(/36/.test(say(r)) && /9/.test(say(r)) && !r.error, r) })
  await use('sql: a mistake gives a clear error', async () => { const r = await doc({ action: 'sql_query', sql: "SELECT nope FROM 'sales.csv'" }); need(/nope/.test(r.error || say(r)), r) })
  await use('excel: build with a formula', async () => { const r = await doc({ action: 'build_spreadsheet', outputPath: 'book.xlsx', sheets: [{ name: 'Data', headers: ['Item', 'Qty', 'Price', 'Total'], rows: [['Bolt', 3, 1.5, '=B2*C2'], ['Nut', 10, 0.2, '=B3*C3']] }, { name: 'Zwei', headers: ['x'], rows: [['ä']] }] }); need(!r.error && python('import openpyxl;w=openpyxl.load_workbook("book.xlsx");print(w.sheetnames,w["Data"]["D2"].value,type(w["Data"]["B2"].value).__name__)') === "['Data', 'Zwei'] =B2*C2 int", r) })
  await use('sql: over an excel file', async () => { const r = await doc({ action: 'sql_query', sql: "SELECT sum(Qty) AS q FROM 'book.xlsx'" }); need(/13/.test(say(r)) && !r.error, r) })
  await use('slides: build a deck', async () => { const r = await doc({ action: 'build_slides', outputPath: 'deck.pptx', slides: [{ title: 'Größe', subtitle: 'Sub' }, { title: 'Plan', bullets: ['One', 'Two'], notes: 'Say hi' }] }); need(!r.error && python('import pptx;p=pptx.Presentation("deck.pptx");print(len(p.slides),p.slides[1].has_notes_slide,"|".join(s.text_frame.text for q in p.slides for s in q.shapes if s.has_text_frame))').startsWith('2 True'), r) })
  for (const [from, to] of [['Ümlaut notes.md', 'n.docx'], ['Ümlaut notes.md', 'n.html'], ['Ümlaut notes.md', 'n.pdf'], ['Ümlaut notes.md', 'n.epub'], ['n.docx', 'back.md']])
    await use(`convert: ${from.split('.').pop()} to ${to.split('.').pop()}`, async () => { const r = await doc({ action: 'convert_doc', file: from, outputPath: to }); need(!r.error && fs.existsSync(at(to)) && fs.statSync(at(to)).size > 60, r); if (to === 'back.md') need(/café/.test(fs.readFileSync(at(to), 'utf8')), fs.readFileSync(at(to), 'utf8')) })
  for (const f of ['n.pdf', 'n.docx', 'deck.pptx', 'book.xlsx'])
    await use(`read text: ${f.split('.').pop()}`, async () => { const r = await doc({ action: 'extract_doc', file: f }); need(!r.error && { 'n.pdf': /caf/, 'n.docx': /café/, 'deck.pptx': /Größe/, 'book.xlsx': /Bolt/ }[f].test(say(r)), r) })
  await use('read text: missing file', async () => { const r = await doc({ action: 'extract_doc', file: 'nope.pdf' }); need(/not|no such|exist/i.test(r.error || ''), r) })
  await use('plans: create, step done, list, survives', async () => {
    need(!(await doc({ action: 'plan_tracker', op: 'create', plan: 'Move', goal: 'New flat', steps: ['Pack', 'Drive'] })).error, 'create')
    need(!(await doc({ action: 'plan_tracker', op: 'update_step', plan: 'Move', step: 1, status: 'done' })).error, 'update')
    need(!(await doc({ action: 'plan_tracker', op: 'add_step', plan: 'Move', title: 'Unpack' })).error, 'add')
    const r = await doc({ action: 'plan_tracker', op: 'summary', plan: 'Move' })
    need(/Pack/.test(say(r)) && /done/.test(say(r)) && /Unpack/.test(say(r)), r)
  })
  // ---- Memory, undo, code map ----
  await use('memory: save, find, update, delete', async () => {
    const a = memory.saveMemory({ scope: 'project', projectId: cwd, key: 'port', content: 'The test server uses port 8123' })
    need(/8123/.test(say(memory.searchMemories('server port', { projectId: cwd }))), a)
    memory.saveMemory({ scope: 'project', projectId: cwd, key: 'port', content: 'The test server uses port 9001' })
    const found = memory.searchMemories('server port', { projectId: cwd })
    need(/9001/.test(say(found)) && !/8123/.test(found[0].content) && /8123/.test(say(found[0].no_longer_true)), found)
    need(!/9001/.test(say(memory.searchMemories('server port', { projectId: 'C:\\other' }))), 'seen from another project')
    memory.deleteMemory(found[0].id)
    need(!/9001/.test(say(memory.searchMemories('server port', { projectId: cwd }))), 'still there')
  })
  await use('code map: finds functions', async () => { fs.writeFileSync(at('tool.py'), 'class Box:\n    def open(self):\n        pass\ndef main():\n    pass\n'); fs.writeFileSync(at('a.ts'), 'export function hello(n: number) { return n }\n'); const r = await intel.buildRepoMap(cwd, { maxFiles: 60, maxDepth: 4 }); need(/Box/.test(say(r)) && /main/.test(say(r)) && /hello/.test(say(r)), r) })
  // ---- Git, in the test folder only ----
  await use('git: init, stage, commit, log, diff, branch, stash', async () => {
    for (const a of [{ action: 'init' }, { action: 'status' }, { action: 'stage' }]) { const r = await git(a); need(!r.error, { a, r }) }
    execFileSync(path.join(ROOT, 'runtime', 'git', 'cmd', 'git.exe'), ['-C', cwd, 'config', 'user.name', 'Test']); execFileSync(path.join(ROOT, 'runtime', 'git', 'cmd', 'git.exe'), ['-C', cwd, 'config', 'user.email', 'test@example.invalid'])
    let r = await git({ action: 'commit', message: 'First "quoted" änderung' }); need(!r.error, r)
    r = await git({ action: 'log' }); need(/änderung/.test(say(r)), r)
    fs.appendFileSync(at('tool.py'), 'x = 1\n')
    r = await git({ action: 'diff' }); need(/x = 1/.test(say(r)), r)
    r = await git({ action: 'stash' }); need(!r.error && !fs.readFileSync(at('tool.py'), 'utf8').includes('x = 1'), r)
    r = await git({ action: 'branch', name: 'feature/one' }); need(!r.error, r)
    r = await git({ action: 'checkout', name: 'feature/one' }); need(!r.error, r)
    r = await git({ action: 'status' }); need(/feature\/one/.test(say(r)), r)
  })
  await use('git: status in a folder without git', async () => { const other = path.join(dir, 'plain'); fs.mkdirSync(other); const r = await dev.gitOps({ action: 'status' }, other, AbortSignal.timeout(20000)); need(/not a git|init/i.test(say(r)), r) })
  await use('git: clone a public repository', async () => { const r = await git({ action: 'clone', repo: 'octocat/Hello-World', dest: 'cloned' }); need(fs.existsSync(at('cloned/README')), r) })
  await use('desktop: finds installed editors', async () => { const r = await dev.desktopIde({ action: 'detect_ides' }, cwd); need(!r.error, r) })
  skip('desktop: open editor, terminal, folder', 'would open windows on the screen')
  // ---- Undo ----
  await use('undo: change, new file and deleted file come back', async () => {
    const sid = 'every-tool', f = at('letter.txt'), n = at('new.txt')
    fs.writeFileSync(f, 'first'); const a = local.captureOriginal('edit', f); fs.writeFileSync(f, 'second'); need(local.saveUndo(sid, a), 'change not kept')
    const b = local.captureOriginal('write', n); fs.writeFileSync(n, 'made'); local.saveUndo(sid, b)
    need(!local.saveUndo(sid, local.captureOriginal('edit', f)), 'kept although nothing changed')
    local.workspaceUndo(sid, { action: 'undo_last', cwd }); need(!fs.existsSync(n), 'new file still there')
    local.workspaceUndo(sid, { action: 'undo_file', file: 'letter.txt', cwd }); need(fs.readFileSync(f, 'utf8') === 'first', 'old text not back')
    need(local.workspaceUndo(sid, { action: 'undo_last', cwd }).error, 'empty list must say so')
  })
  // ---- Add-ons, asked for in plain words like in the app ----
  const addon = async (text) => {
    const x = app('pro-intent.cjs').parse(text)
    if (!x) throw Error('The app did not understand: ' + text)
    const r = await app('pro-tools.cjs').execute(x, { folder: cwd, signal: AbortSignal.timeout(90000), check: async () => {}, ask: async () => {} })
    return { tool: x.name, ...r }
  }
  const looks = (name, text, want, before) => alongside(name, async () => { await before?.(); const r = await addon(text); need(want.test(say(r)), r) })
  looks('scan: text in a picture', 'read the text in invoice.png', /Invoice 4471/i, () => python('from PIL import Image,ImageDraw,ImageFont\ni=Image.new("RGB",(1100,320),"white");d=ImageDraw.Draw(i);f=ImageFont.truetype("arial.ttf",48);d.text((40,40),"Invoice 4471",font=f,fill="black");d.text((40,140),"Total due: 318.50 EUR",font=f,fill="black");i.save("invoice.png")'))
  looks('scan: pdf without text', 'ocr scan.pdf', /318[.,]50/, () => python('from PIL import Image,ImageDraw,ImageFont\ni=Image.new("RGB",(1100,320),"white");ImageDraw.Draw(i).text((40,140),"Total due: 318.50 EUR",font=ImageFont.truetype("arial.ttf",48),fill="black");i.save("scan.pdf")'))
  looks('slides: read a deck', 'summarize deck.pptx', /Größe/)
  looks('code: security review of a script', 'run a security review of risky.py', /shell|B60\d/i, () => fs.writeFileSync(at('risky.py'), 'import subprocess\ndef go(x):\n    subprocess.call(x, shell=True)\n'))
  looks('code: outline of a script', 'show the classes in tool.py', /Box/)
  looks('page: opens, button is clicked', 'browser test page.html and click "Show total"', /Total is 42/, () => fs.writeFileSync(at('page.html'), '<!doctype html><title>Shop</title><button onclick="document.getElementById(\'o\').textContent=\'Total is \'+6*7">Show total</button><p id=o></p>'))
  looks('page: developer view', 'devtools page.html', /Show total/)
  looks('packages: known weak versions', 'check dependencies in requirements.txt', /GHSA|PYSEC|CVE/, () => fs.writeFileSync(at('requirements.txt'), 'jinja2==2.10\n'))
  looks('library documentation', 'context7 react useState', /useState/)
  looks('exact: calculation', 'calculate 0.1 + 0.2', /0\.3(?!0000000000)/)
  looks('exact: equation', 'solve x^2 - 5*x + 6 = 0', /2[^]*3/)
  looks('exact: units', 'convert 10 km to m', /10[,.]?000/)
  looks('exact: cash flows', 'npv at 10% for -100, 60, 60', /4\.13/)
  looks('exact: statistics', 'stats for 2, 4, 9', /5/)
  looks('table: profile of a csv', 'profile sales.csv', /3/)
  // ---- Reading, export, speech ----
  alongside('python check finds an unused import', async () => { fs.writeFileSync(at('lint.py'), 'import os\nprint(1)\n'); const r = await app('desk-tools.cjs').inspect(cwd, 'check_python', 'lint.py'); need(!r.passed && /F401/.test(r.findings), r) })
  alongside('read: word file and csv in the app', async () => { const d = app('desk-tools.cjs'); const a = await d.inspect(cwd, 'read_document', 'n.docx'), b = await d.inspect(cwd, 'inspect_table', 'sales.csv'); need(/café/.test(say(a)) && /Äpfel/.test(say(b)), { a, b }) })
  alongside('save as: excel, chart, mail, calendar', async () => {
    const make = (o) => app('file-export.cjs').generate({ title: 'Test', ...o })
    const x = await make({ format: 'xlsx', body: 'a,b\n1,2\n' }), c = await make({ format: 'chart', body: 'month,sales\nJan,3\nFeb,5\n' }), e = await make({ format: 'eml', body: 'Hello Jörg', to: 'a@example.com' }), i = await make({ format: 'ics', body: 'Note, with comma', start: '2027-01-05T09:00', minutes: 30 })
    need(x.subarray(0, 2).toString() === 'PK' && c.subarray(1, 4).toString() === 'PNG' && /To: a@example\.com/.test(e.toString()) && /DTSTART:2027/.test(i.toString()), { x: x.length, c: c.length })
  })
  alongside('save as: word report', async () => { const r = app('reports.cjs'); fs.writeFileSync(at('report.docx'), await r.docx(r.parse('Quarter', '# Results\n\nSales rose by **4%**.\n\n- One\n- Two'))); const t = await doc({ action: 'extract_doc', file: 'report.docx' }); need(/Sales rose by 4%/.test(say(t).replaceAll('*', '')), t) })
  alongside('speech: a recording to text', async () => {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('" + at('talk.wav').replaceAll("'", "''") + "'); $s.Speak('The meeting starts on Monday at nine. Please bring the budget report.'); $s.Dispose()"], { windowsHide: true })
    const r = await app('desk-tools.cjs').inspect(cwd, 'transcribe_audio', 'talk.wav'); need(/monday/i.test(r.text) && /budget report/i.test(r.text), r)
  })
  skip('github: issues, pull requests, runs', 'uses the GitHub account of this PC')
  skip('save as: pdf report', 'needs the open app window')
  // ---- Web ----
  alongside('web: search', async () => { const r = await web({ action: 'web_search', query: 'capital of Australia Canberra' }); need(/https?:/.test(say(r)) && /canberra/i.test(say(r)), r) })
  alongside('web: search for something that does not exist', async () => { const r = await web({ action: 'web_search', query: '"zqvfx blorptane 88123"' }); need(!/"error"/.test(say(r)) || /no|nothing/i.test(say(r)), r) })
  alongside('web: papers', async () => { const r = await web({ action: 'arxiv_search', query: 'attention is all you need' }); need(/attention is all you need/i.test(say(r.papers?.[0])), r) })
  alongside('web: papers in medicine and law', async () => { for (const [query, want] of [['low dose aspirin primary prevention cardiovascular', /aspirin/i], ['data protection regulation right to erasure', /erasure|forgotten|data protection/i]]) { const r = await web({ action: 'arxiv_search', query }); need(want.test(r.papers?.[0]?.title || ''), r) } })
  alongside('web: wikipedia', async () => { const r = await web({ action: 'wiki_summary', query: 'Alan Turing' }); need(/mathematician/i.test(say(r)), r) })
  alongside('web: read a page', async () => { const r = await web({ action: 'fetch_url', url: 'https://example.com' }); need(/Example Domain/.test(say(r)), r) })
  alongside('web: page that does not exist', async () => { const r = await web({ action: 'fetch_url', url: 'https://example.com/nope-404' }); need(/404|not found|error/i.test(say(r)), r) })
  alongside('web: public GitHub project', async () => { const r = await web({ action: 'github_api', repo: 'octocat/Hello-World', op: 'overview' }); need(/Hello-World/.test(say(r)), r) })
  alongside('web: address inside the home network is refused', async () => { const r = await web({ action: 'fetch_url', url: 'http://127.0.0.1:1/' }); need(!!r.error, r) })
  await Promise.all(together)
  const count = (s) => rows.filter((r) => r[1] === s).length
  console.log(`\n${count('works')} work, ${count('BROKEN')} broken, ${count('not tested')} not tested`)
})().finally(() => {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 }) } catch {}
  process.exit(rows.some((r) => r[1] === 'BROKEN') ? 1 : 0)
})
