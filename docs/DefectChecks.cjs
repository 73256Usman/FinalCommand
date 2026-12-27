'use strict'
// Results that look finished and are not: a presentation called .pdf, empty cells, a workbook that lost
// its formulas, numbers that were typed into a script, a value for something that no search has found.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-defects-')))
process.env.DSH_HOME = path.join(home, 'home'); process.env.FC_KEEP = path.join(home, 'keep')
const D = require('../app/defects.cjs'), pro = require('../app/pro-workbench.cjs'), dev = require('../app/dev-workbench.cjs'), check = require('../app/final-check.cjs'), dashes = require('../app/dashes.cjs'), safety = require('../app/tool-safety.cjs')
const { annotate } = require('../app/step-notes.cjs')
const python = path.resolve(__dirname, '../runtime/python/python.exe')
const env = { ...process.env, PYTHONIOENCODING: 'utf8', PYTHONUTF8: '1', TEMP: path.join(home, 'temp') }
const py = (code, ...args) => execFileSync(python, ['-I', '-c', code, ...args], { cwd: home, encoding: 'utf8', env })
const at = (f) => path.join(home, f), put = (f, s) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), s) }
const pass = (name) => console.log('PASS ' + name)
let id = 0
const step = (name, args, result) => { const i = 'c' + ++id; return [{ role: 'assistant', tool_calls: [{ id: i, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: i, content: typeof result === 'string' ? result : JSON.stringify(result) }] }
const fresh = () => ({ ids: new Set(['x']), at: Date.now() - 60000 })
async function main() {
  fs.mkdirSync(at('home')); fs.mkdirSync(at('temp')); fs.mkdirSync(at('out'))
  py('import openpyxl\nw=openpyxl.Workbook();s=w.active;s.title="Units"\nfor r in [["unit","rent"],["A1",950],["A2",870],["Total","=SUM(B2:B3)"]]: s.append(r)\nw.create_sheet("Notes")["A1"]="keep";w.save("units.xlsx")\nimport pandas as p;p.read_excel("units.xlsx").to_excel("out/units.xlsx",index=False)')
  py('from pptx import Presentation as P;d=P();d.slides.add_slide(d.slide_layouts[6]);d.save("out/letters.pdf")')
  assert.match(D.defects(at('out/letters.pdf'))[0], /really a PowerPoint file/)
  const lost = D.defects(at('out/units.xlsx'), { twin: D.twin(at('out/units.xlsx'), 'Update units.xlsx and save it as out/units.xlsx.', home) }).join()
  assert.match(lost, /lost the sheet/); assert.match(lost, /has no formulas, the original has 1/)
  assert.deepEqual(D.defects(at('units.xlsx')), [])
  put('out/t.csv', 'unit,tenant,end\nA,"Lee, Ann",2027\nB,Roy,\nC,Kim,\nD,Poe,2028\n')
  assert.match(D.defects(at('out/t.csv')).join(), /"end" has no value in 2 of 4 rows \(B, C\)/)
  assert.deepEqual(D.defects(at('out/t.csv'), { about: 'Leave the end blank where it is unknown.' }), [])
  put('out/t2.csv', 'a;b\r\n1,5;2\r\n3;4,5\r\n5;6\r\n'); assert.deepEqual(D.defects(at('out/t2.csv')), [])
  put('out/b.json', '{"a": 1,}'); assert.match(D.defects(at('out/b.json'))[0], /not valid JSON/)
  put('out/n.json', JSON.stringify([{ a: 1, b: 0 }, { a: 2, b: false }, { a: 3, b: 0 }])); assert.deepEqual(D.defects(at('out/n.json')), [])
  pass('wrong kinds of file, empty cells, lost formulas and broken JSON are seen, good files are left alone')

  // 137: a page whose script no browser can read, or that asks for elements it does not have. Nobody hears of it before a person opens the page.
  const page = (script, body = '<h1 id="title">Runway</h1><input id="cash" type="range"><b id="left"></b>', kind = '') => { put('out/page.html', '<!DOCTYPE html>\n<html><head><style>p{color:red}</style></head>\n<body>' + body + '\n<script' + kind + '>\n' + script + '\n</script>\n</body></html>'); return D.defects(at('out/page.html')).join('; ') }
  const helper = 'const el = (id) => document.getElementById(id);\n'
  assert.match(page(helper + 'function draw() {\n  chart = new Chart(box, {\n    data: { a: [1] },\n    options: { scales: { y: { beginAtZero: true } } });\n}\ndraw()'), /has a script that no browser can read.*Unexpected token '\)' in line 9 .*the "\)" there comes while the "\{" of line 7 is still open \(chart = new Chart\(box, \{\), so a "\}" is missing before it/)
  assert.match(page('function draw() {\n  if (a) {\n    go()\n}\nlet a = 1'), /Unexpected end of input.*of line 5 is never closed \(function draw\(\) \{\)/)
  assert.match(page(helper + 'el("cash").oninput = () => { el("left").textContent = 5; el("months").textContent = 3 }'), /asks for "months", and no element of the page has this id/)
  assert.match(page('const out = document.querySelector("#result")\nout.innerHTML = "x"'), /asks for "result"/)
  assert.match(page('function calc() {}', '<button onclick="calculate(1)">Go</button>'), /calls calculate\(\), and no script of the page has such a function/)
  put('out/page.html', '<html><body><p>x</p><script>\nlet a = 1;\nfunction b() {'); assert.match(D.defects(at('out/page.html')).join(), /<script> in line 1 that is never closed/)
  for (const [what, ...given] of [
    ['a page that works', helper + 'el("cash").oninput = (e) => { el("left").textContent = "$" + e.target.value }'],
    ['quotes, slashes and brackets inside texts and patterns', 'const s = "a ) b", r = /[/)}"]+/g, t = `x \${s.replace(r, (m) => `{\${m}`)} }`; // ) fine\nconst n = 6 / 2 / 1, u = "https://example.com/a"; /* } */'],
    ['a name that is only looked for', helper + 'if (el("extra")) el("extra").hidden = true; el("other")?.remove(); const m = document.getElementById("menu"); if (m) m.remove()', '<p id="x"></p>'.replace('x', 'extra')],
    ['elements that the script makes itself', helper + 'document.body.innerHTML += ' + "'<i id=\"late\"></i>'" + '; el("late").textContent = 1; const d = document.createElement("p"); d.id = "made"; document.body.append(d); el("made").textContent = 2'],
    ['names that are put together', helper + 'for (const k of ["a", "b"]) { document.body.innerHTML += `<i id="box-\${k}"></i>`; el("box-" + k).textContent = k }; el("box-a").textContent = 1'],
    ['a module', 'import { a } from "./a.js"\nimport b, {\n  c\n} from "https://example.com/b.js"\nexport const d = await a(b, c)\nexport default function go() { return import("./x.js") }', undefined, ' type="module"'],
    ['data in a script', '{"@context": "https://schema.org", "name": "x"}', undefined, ' type="application/ld+json"'],
    ['a template that a program fills in', 'const rows = {{ rows }}'],
    ['a function in a file of its own', '', '<script src="app.js"></script><button onclick="start()">Go</button>'],
  ]) assert.equal(page(...given), '', what + ': ' + page(...given))
  pass('a page with a broken script, a missing element or a missing function is seen, and pages that work are left alone')

  // The new value takes the name of the old one, and the script stops there.
  assert.match(page('const mrr = 5;\nfor (let m = 0; m < 3; m++) {\n  const mrr = mrr * 1.05;\n}'), /stops in line 7 \(const mrr = mrr \* 1\.05;\).*it uses "mrr" to work out the new "mrr"/)
  for (const fine of ['const a = 1, b = a', 'const o = { mrr: 2 }, mrr = +o.mrr, o2 = { mrr: 1 }', 'const f = (n) => n ? f(n - 1) : 0', 'const t = setTimeout(() => clearTimeout(t), 5)', 'let n = "n of n"', 'const n = \x60n of \${1}\x60', 'const list = [1].map((list) => list + 1)', 'const cb = function () { return cb }', 'const rows = [1, 2]\nconst total = rows.reduce(\n  (total, r) => total + r, 0)', '// const x = x + 1', 'let n = 1\nn = n + 1', 'const a2 = 1, b = { a: 2 }\nconst a = a2 + b.a']) assert.equal(page(fine), '', fine)
  pass('a value that is worked out from itself is seen')

  // The app puts a missing bracket in by itself where its place is certain, before the page is saved.
  const P = require('../app/page-script.cjs'), html = (code) => '<body><canvas id="box"></canvas>\n<script>\n' + code + '\n</script>\n<p>after</p></body>'
  const mended = (code) => { const m = P.mend(html(code), 'a.html'); return m && { code: m.text.slice(m.text.indexOf('<script>\n') + 9, m.text.indexOf('\n</script>')), put: m.put.map((p) => (p.out ? '-' : '+') + p.ch + p.line).join(' '), rest: m.text.endsWith('</script>\n<p>after</p></body>') } }
  assert.deepEqual(mended('new Chart(box, {\n  data: { a: [1] },\n  options: { scales: { y: { min: 0 } } });\nstart()'), { code: 'new Chart(box, {\n  data: { a: [1] },\n  options: { scales: { y: { min: 0 } } }});\nstart()', put: '+}5', rest: true })
  assert.equal(mended('box.addEventListener("click", () => {\n  if (a) {\n    go()\n  }\n);').code, 'box.addEventListener("click", () => {\n  if (a) {\n    go()\n  }\n});')
  assert.equal(mended('const s = Math.round(a * (b + 1);\nshow({ v: [1, 2 })'), null, 'one of the two has no certain place')
  assert.equal(mended('show({ v: [1, 2 })').code, 'show({ v: [1, 2 ]})')
  assert.deepEqual(mended('function a() {\n  go()\n}\n}\na()'), { code: 'function a() {\n  go()\n}\n\na()', put: '-}6', rest: true })
  // The block that is not closed is an inner one here. A bracket at the end would hide that nothing starts.
  assert.equal(mended('(function () {\n  function a() {\n    if (x) {\n      go()\n    }\n  function b() {}\n  a()\n})()'), null)
  assert.equal(mended('function a() {\n  go()\n'), null)
  assert.equal(mended('const a = 1\ngo(a)'), null)
  assert.equal(P.mend('go({ a: 1 )', 'app.js').text, 'go({ a: 1 })')
  assert.equal(P.mend('import x from "./x.js"\ngo({ a: 1 )', 'app.mjs').put.length, 1)
  assert.equal(P.mend(html('go({ a: 1 )'), 'notes.md'), null)
  const call = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } }), told = {}, w = call('write', { file_path: 'out/calc.html', content: html('new Chart(box, { a: { b: 1 });') })
  P.before(w, home, told)
  assert.equal(JSON.parse(w.function.arguments).content, html('new Chart(box, { a: { b: 1 }});')); assert.equal(told.mended.size, 1)
  put('out/calc.html', html('let a = 1\ngo()\nrun()'))
  const e = call('edit', { file_path: 'out/calc.html', old_string: 'go()', new_string: 'go({ a: [1, 2] )' }); P.before(e, home, {}); assert.equal(JSON.parse(e.function.arguments).new_string, 'go({ a: [1, 2] })')
  put('out/calc.html', html('let a = 1\ngo({ a: 1 )\nrun()'))
  const far = call('edit', { file_path: 'out/calc.html', old_string: 'run()', new_string: 'run(2)' }), was = far.function.arguments; P.before(far, home, {}); assert.equal(far.function.arguments, was, 'a fault in another line stays for the model to see')
  pass('a missing bracket goes in where its place is certain, one too many comes out, and nothing else is touched')

  put('ledger.csv', 'id,amount\n' + Array.from({ length: 90 }, (_, i) => `${i},${i * 3}`).join('\n'))
  const about = 'Add up ledger.csv and write out/sum.json', saw = step('read', { file_path: 'ledger.csv' }, 'id,amount'), ran = step('run_python', { code: 'import pandas as p;print(p.read_csv("ledger.csv").amount.sum())' }, { exitCode: 0, stdout: '1' })
  assert.equal(D.byEye(saw, about, at('out/sum.json'), home).length, 1); assert.equal(D.byEye(ran, about, at('out/sum.json'), home).length, 0)
  pass('a long table that only was looked at does not count as calculated')

  // The model works out a total in its head, types it into a script and prints it.
  const ask = { role: 'user', content: 'Read ledger.csv and write the total to out/sum.json.' }
  const job = (code, file, more = {}) => { put('out/sum.json', file); return [ask, ...step('read', { file_path: 'ledger.csv' }, 'id,amount\n1,300\n2,512'), ...step('run_python', { code }, { exitCode: 0, stdout: 'Total 48213.55\n', fileChanges: ['created out\\sum.json'], ...more })] }
  let turn = fresh(), said = annotate(job('import json\ntotal=48213.55\njson.dump({"total":total},open("out/sum.json","w"));print("Total",total)', '{"total": 48213.55}'), turn, home).at(-1).content
  assert.match(said, /Not proven: 48213\.55 in sum\.json was typed into the script/)
  const again = [...job('import json\ntotal=48213.55\nprint("Total",total)', '{"total": 48213.55}')]
  assert.match(check.notice(again, home, 'All done.', turn), /still open:\*\* out\/sum\.json holds a number that was not calculated/)
  turn = fresh(); said = annotate(job('import pandas as p,json\nt=float(p.read_csv("ledger.csv").amount.sum())\njson.dump({"total":t},open("out/sum.json","w"));print("Total",t)', '{"total": 48213.55}'), turn, home).at(-1).content
  assert.doesNotMatch(said, /Not proven/); assert.equal(check.notice([ask], home, 'All done.', turn), '')
  pass('a number that was typed into a script is no result, a calculated one is')

  turn = fresh()
  const find = [{ role: 'user', content: 'Write out/h.json with vacation_days and expense_limit from h.pdf.' }, ...step('doc_analytics', { action: 'extract_doc', file: 'h.pdf', find: 'vacation_days, expense_limit, 125000' }, 'h.pdf: 60 pages\n"vacation days": 1 place\n- page 9: 27 vacation days\n\n"expense limit": not found. Other words may be used for it.\n\n"125000": not found.')]
  const wrote = (v) => annotate([...find, ...step('write', { file_path: 'out/h.json', content: v }, 'Created file')], turn = fresh(), home).at(-1).content
  assert.match(wrote('{"vacation_days": {"value": 27, "page": 9}, "expense_limit": {"value": 500, "page": 9}}'), /Without a source\? The last search for "expense limit" found nothing/)
  assert.doesNotMatch(wrote('{"vacation_days": 27, "expense_limit": null}'), /Without a source/)
  assert.match(wrote('{"vacation_days": 27, "value": 125000}'), /Not proven: 125000/)
  pass('searching for a guess does not prove it, and a field without a source is named')

  const typed = 'rows = [\n' + Array.from({ length: 10 }, (_, i) => `    ("Team ${i}", ${i}.5),`).join('\n') + '\n]\nprint(sum(r[1] for r in rows))'
  assert.match(annotate([{ role: 'user', content: 'What is the average score in survey.pdf?' }, ...step('read_document', { file_path: 'survey.pdf' }, 'Team 0 0.5'), ...step('run_python', { code: typed }, { exitCode: 0, stdout: '50.0' })], fresh(), home).at(-1).content, /Typed by hand: this script holds 10 rows/)
  pass('a copied table is pointed out')

  for (const a of ['write', 'edit_docx', 'create']) assert.match((await pro.docAnalytics({ action: a, file: 'units.xlsx' }, home)).error, /nothing was written/)
  assert.match((await pro.docAnalytics({ action: 'build_slides', outputPath: 'out/x.pdf', slides: [{ title: 'a' }] }, home)).error, /makes PowerPoint files/); assert.ok(!fs.existsSync(at('out/x.pdf')))
  put('letters/a2.md', '# Second\n\nHello Two'); put('letters/a10.md', '# Tenth\n\nHello Ten'); py('import docx;d=docx.Document();d.add_paragraph("Hello One");d.save("letters/a1.docx")')
  const one = await pro.docAnalytics({ action: 'convert_doc', file: 'letters/a*.*', outputPath: 'out/all.pdf' }, home)
  assert.deepEqual(one.firstPageOf, { 'a1.docx': 1, 'a2.md': 2, 'a10.md': 3 }, JSON.stringify(one)); assert.equal(one.pages, 3)
  const word = await pro.docAnalytics({ action: 'convert_doc', file: 'letters/a2.md|letters/a10.md', outputPath: 'out/all.docx' }, home)
  assert.deepEqual(word.headings, ['Second', 'Tenth'], JSON.stringify(word))
  assert.match((await pro.docAnalytics({ action: 'convert_doc', file: 'letters/z*.md', outputPath: 'out/none.pdf' }, home)).error, /No file fits/)
  pass('several files become one, unknown actions say so, slides never hide under another name')

  assert.match(py('from read_any import text,parts\nprint(text("letters/a1.docx"),parts("out/all.pdf")[1],text("units.xlsx"),text("letters/a2.md"))'), /Hello One[\s\S]*page 2[\s\S]*Hello Two[\s\S]*A1[\s\S]*# Second/)
  const seen = py('import sys,fc_seen\ntry: open("letters/a1.docx",encoding="utf-8").read()\nexcept Exception as e: print(fc_seen.help_for(e,\'open("letters/a1.docx")\',{}))\nprint(fc_seen.lost("units.xlsx","out/units.xlsx"));print("same",fc_seen.lost("units.xlsx","units.xlsx"))')
  assert.match(seen, /from read_any import text/); assert.match(seen, /LOST the sheet Units, Notes and 1 of its 1 formulas/); assert.match(seen, /same\s*$/)
  pass('scripts can read every document, and a workbook that lost something is named')

  const where = at('repo'); fs.mkdirSync(where); put('repo/a.txt', 'x')
  const none = { GIT_CONFIG_GLOBAL: at('none'), GIT_CONFIG_NOSYSTEM: '1' }; Object.assign(process.env, none)
  await dev.gitOps({ action: 'init', folder: 'repo' }, home); const commit = await dev.gitOps({ action: 'commit', message: 'First', folder: 'repo' }, home)
  assert.equal(commit.exitCode, 0, JSON.stringify(commit))
  const state = { ids: new Set(), counts: new Map(), mutations: new Set(), limited: false, at: 0 }, fail = () => step('git_ops', { action: 'commit', message: 'x' }, { exitCode: 128, durationMs: ++id, stderr: 'fatal' })
  const run = [ask, ...fail()]; assert.ok(!safety.track(state, run)); assert.ok(safety.track(state, [...run, ...fail()]))
  const old = spawnSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `. '${path.resolve(__dirname, '../app/keep.ps1')}'; pwsh -Command "'hello ' + 'there'"`], { encoding: 'utf8', env: { ...process.env, FC_KEEP: at('keep') } })
  assert.match(old.stdout, /hello there/, old.stderr)
  pass('a commit works without a name, pwsh exists, and the same error three times is enough')

  // Names of columns among the data, unreadable text and fields without a value.
  const defects = require('../app/defects.cjs').defects, faults = (f, s) => { put(f, s); return defects(at(f)).join('; ') }
  assert.match(faults('g1.csv', 'mail,person,seat\na@x.org,Ann,4\nMail,Person,row\nb@x.org,Bo,7\n'), /row of column names among its data \(row 2/)
  assert.equal(faults('g2.csv', 'mail,person,seat\na@x.org,Mail,4\nb@x.org,Bo,7\n'), '')
  assert.match(faults('g3.csv', 'id,title\n1,{\\rtf1\\ansi\n2,Good \\par}\n3,\\pard Fine\n'), /unreadable characters.*read_any import text/)
  assert.match(faults('g4.json', '{"rent":{"value":12,"page":3},"notice":{"value":null,"page":null},"pets":null}'), /no value in 2 of 3 entries \(notice(?:,| and) pets\)/)
  assert.match(faults('g5.json', '{}'), /no entry at all/); assert.equal(faults('g6.json', '[]'), ''); assert.equal(faults('g7.json', '{"rent":0,"pets":false,"note":""}'), '')
  pass('column names read as data, unreadable text and empty fields are named')

  // A pattern that finds nothing is shown the text it should have found, and a step without news is named at once.
  put('lease.txt', 'Tenant: Birch Foods\nBase rent: EUR 4,250.00 per month\n')
  const script = "import re,csv\nt=open('lease.txt',encoding='utf-8').read()\nr=[m.group(1) for m in [re.search(r'Base rent of EUR ([0-9]+)',t)] if m]\nw=csv.writer(open('out/rents.csv','w',newline=''));w.writerow(['rent'])\nw.writerows([x] for x in r)"
  const tried = await require('../app/local-tools.cjs').runPython({ code: script, cwd: home })
  assert.match(tried.stderr, /matched nothing[^]*Base rent: EUR 4,250\.00/); assert.match(JSON.stringify(tried.fileChanges), /ONLY the header/)
  const { repeats } = require('../app/file-feedback.cjs'), empty = () => step('run_python', { code: script }, { exitCode: 0, stdout: '', durationMs: ++id }), notes = (m) => [...repeats(m).values()]
  assert.equal(notes([ask, ...empty()]).length, 0); assert.match(notes([ask, ...empty(), ...empty()])[0], /same step as before/)
  assert.equal(notes([ask, ...empty(), ...step('edit', { file_path: 'lease.txt' }, 'ok'), ...empty()]).length, 0)
  pass('an empty match shows the real text, and an identical step is named unless a file was changed')

  // A pattern that fits only some texts, a lookup that never hits, None in a result, and other words for the same thing.
  const script2 = async (code) => { const r = await require('../app/local-tools.cjs').runPython({ code, cwd: home }); assert.equal(r.exitCode, 0, r.stderr); return r }
  const gap = await script2("import re\ntexts=['Ana Berg. Notice period: 30 days.','Bo Lind. Notice period: 60 days.','Cy Moe. Either side gives notice 90 days before.','Di Roy. Notice period: 14 days.']\nout=[]\nfor t in texts:\n    m=re.search(r'Notice period: (\\d+) days',t)\n    out.append((t[:6],m.group(1) if m else None))\nopen('out/notice.csv','w').write('name,days\\n'+'\\n'.join(f'{a},{b}' for a,b in out))")
  assert.match(gap.stderr, /stayed empty or 0[^]*gives notice 90 days/); assert.match(JSON.stringify(gap.fileChanges), /days has NO value in 1 rows \(Cy Moe\)/)
  const lookup = await script2("staff={'E-01':5,'E-02':6,'E-03':7}\npaid={'e01':1,'e02':2}\nprint(sum(paid.get(k,0) for k in staff))")
  assert.match(lookup.stderr, /found nothing for any of the 3 entries of staff[^]*written differently/)
  const quiet = await script2("import re\nstaff={'a':5,'b':6}\npaid={'a':1}\nskip={'x','y'}\nprint(sum(paid.get(k,0) for k in staff if k not in skip))\nfound=[re.search('zz(\\\\d)',t) for t in ['zz1','zz2']]\nprint(len(found))")
  assert.equal(quiet.stderr.trim(), '')
  py("import docx;d=docx.Document();[d.add_paragraph(x) for x in ['Employees receive their salary on the last Friday.','Bicycles may be left in the cellar.','Charcoal grills are allowed in the garden on Sundays.','The lift is serviced every March.','Parcels are kept at the front desk.','Windows are cleaned twice a year.']];d.save('rules.docx')")
  const other = require('../app/document-search.cjs')
  const meant = await other.view(at('rules.docx'), { find: 'bbq, submarine licence' }); assert.match(meant, /do not stand there[^]*Charcoal grills/); assert.match(meant, /"submarine licence": not found/)
  assert.match(await other.search({ pattern: 'barbecue', path: at('rules.docx') }, home), /In other words[^]*Charcoal grills/)
  pass('partly fitting patterns, lookups without a hit, None as a value and other words are all named')

  // Dashes: the stream cut into single letters gives the same as the whole answer.
  const text = 'The plan — a good one — works.\n\n```\na — b\n```\nPages 3–5 stay. "She said — no" is quoted.'
  const whole = dashes.clean(text, []); assert.doesNotMatch(whole.split('```')[0], /—/); assert.match(whole, /a — b/); assert.match(whole, /3–5/)
  const { Readable } = require('node:stream'), wire = Readable.from([...text].map((c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] }) + '\n\n').concat('data: [DONE]\n\n'))
  let got = ''; for await (const c of dashes.guard(wire, [ask])) got += c
  assert.equal([...got.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta?.content || '').join(''), whole)
  pass('long dashes leave the prose and stay in code and quotes')

  // From one value to the next the dash means "to". Between two thoughts it is a pause.
  for (const [said, reads] of [['- **Weekdays:** 9:00 a.m. – 6:00 p.m.', '- **Weekdays:** 9:00 a.m. to 6:00 p.m.'], ['**9am** — **noon**', '**9am** to **noon**'], ['Costs $5 – $10 per head', 'Costs $5 to $10 per head'], ['Rent is 900 € – 1200 €', 'Rent is 900 € to 1200 €'], ['about 10% – 20% more', 'about 10% to 20% more'], ['Monday – Friday: closed', 'Monday to Friday: closed'], ['March 3 – April 5, 2027', 'March 3 to April 5, 2027'],
    ['It costs $5 — 3 people came', 'It costs $5, 3 people came'], ['We met in May — June was too hot', 'We met in May, June was too hot'], ['It took 5 min — 3 of them wasted', 'It took 5 min, 3 of them wasted'],
    // A minus, a period and a pair of names keep their meaning.
    ['Profit = Revenue – Cost', 'Profit = Revenue - Cost'], ['Revenue – Cost of all goods sold = Profit', 'Revenue - Cost of all goods sold = Profit'], ['x² – 4 = (x – 2)(x + 2)', 'x² - 4 = (x - 2)(x + 2)'], ['The slope is (y₂ – y₁) / (x₂ – x₁).', 'The slope is (y₂ - y₁) / (x₂ - x₁).'], ['F = 50 N – 20 N = 30 N', 'F = 50 N - 20 N = 30 N'],
    ['**Engineer**, Acme, Jan 2020 – Present', '**Engineer**, Acme, Jan 2020 to Present'], ['2019 – present', '2019 to present'], ['From 5 January – 10 February.', 'From 5 January to 10 February.'], ['He ruled 1990 — 1995.', 'He ruled 1990 to 1995.'], ['Read pages 12 — 15.', 'Read pages 12 to 15.'], ['It opened in 2019 – now a distant memory', 'It opened in 2019, now a distant memory'], ['Expect -15 °C – -5 °C.', 'Expect -15 °C to -5 °C.'],
    ['The train Oslo – Bergen takes 7 hours.', 'The train Oslo – Bergen takes 7 hours.'], ['Sizes S – XL are in stock.', 'Sizes S – XL are in stock.'], ['It is late – we go home', 'It is late, we go home'], ['It took 3 weeks – today.', 'It took 3 weeks, today.'], ['We are 5 people – 10 May is the day', 'We are 5 people, 10 May is the day'], ['5. mars – 10. mai', '5. mars to 10. mai'], ['- Oslo – The capital of Norway', '- Oslo: The capital of Norway'], ['See [this](http://a.example/?b=c) – it is good', 'See [this](http://a.example/?b=c), it is good']]) {
    assert.equal(dashes.clean(said, ''), reads)
    const c = dashes.cleaner(''); assert.equal([...said].map((x) => c.push(x)).join('') + c.end(), reads)
  }
  // A long dash in front of an option is the trick of the attacker. Only what a source shows stays.
  const trick = '08:14:12 nb-204 cmd="powershell —enc SQBFAFgA"\n08:14:15 nb-204 cmd="powershell ―w hidden"'
  for (const said of ['The command was powershell —enc SQBFAFgA.', '| 08:14:12 | powershell —enc SQBFAFgA |', '| Command |\n|---|\n| powershell ―w hidden |']) {
    assert.equal(dashes.clean(said, trick), said); const c = dashes.cleaner(trick); assert.equal([...said].map((x) => c.push(x)).join('') + c.end(), said)
  }
  assert.equal(dashes.clean('The command —enc hides it — so look.', trick), 'The command, enc hides it, so look.')
  pass('a dash between two times, prices, days or months reads as "to"')
}
main().then(() => console.log('DefectChecks passed'), (e) => { console.error(e); process.exitCode = 1 }).finally(() => { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} })
