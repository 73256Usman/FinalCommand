'use strict'
// Facts next to results: unproven numbers, files that were left out, what a script made, how a failed call works,
// pictures that cannot be shown, result files of long requests, and passages of long uploads.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-steps-')))
process.env.DSH_HOME = path.join(home, 'home')
const { annotate } = require('../app/step-notes.cjs')
const { requestedFiles } = require('../app/harness-intel.cjs')
const long = require('../app/long-check.cjs')
const { pick, room } = require('../app/document-pick.cjs')
const vision = require('../app/vision.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const chat = (ask, ...steps) => [{ role: 'user', content: ask }, ...steps.flatMap(([name, input, result], i) => [
  { role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name, arguments: JSON.stringify(input) } }] },
  { role: 'tool', tool_call_id: 'c' + i, content: result },
])]
const last = (m, turn) => annotate(m, turn).at(-1).content

async function main() {
  // Numbers
  const table = ['read', { file_path: 'a.csv' }, 'x,1.5\ny,2.25\nz,4096502.274\nshare,0.153\n14.11.2026']
  const wrote = (content, file = 'r.json') => last(chat('Sum it up', table, ['write', { file_path: file, content }, 'Created file']))
  assert.match(wrote('{"average": 1.88}'), /Not proven: 1\.88 in r\.json/)
  for (const fine of ['{"a": 1.5, "b": 2.3}', 'Total: 4,096,502.27 in 2026', '15.3% on 14.11.2026', '{"count": 3}', '4.1 million'])
    assert.doesNotMatch(wrote(fine, 'r.md'), /Not proven/, fine)
  assert.doesNotMatch(wrote('width = 7.77', 'r.py'), /Not proven/, 'code is not a statement')
  assert.doesNotMatch(last(chat('Sum', table, ['run_python', { code: 'print(3.75/2)' }, '{"exitCode":0,"stdout":"1.875"}'], ['write', { file_path: 'r.json', content: '{"average": 1.88}' }, 'Created file'])), /Not proven/, 'a calculated value is proven')
  assert.match(last(chat('Sum', table, ['run_python', { code: 'x = 7.77' }, '{"exitCode":0,"stdout":""}'], ['write', { file_path: 'r.json', content: '7.77' }, 'Created file'])), /Not proven/, 'typing a number into a script proves nothing')
  assert.doesNotMatch(last(chat('Write a sample config', ['write', { file_path: 'c.json', content: '{"port": 8081}' }, 'Created file'])), /Not proven/, 'without any source a number is free')
  const turn = {}
  const first = last(chat('Sum it up', table, ['write', { file_path: 'r.json', content: '9.99' }, 'Created file']), turn)
  assert.equal(last(chat('Sum it up', table, ['write', { file_path: 'r.json', content: '9.99' }, 'Created file']), turn), first, 'a notice never changes later')
  pass('a number without a source or calculation is named at once')

  // Files of a list
  const names = Array.from({ length: 12 }, (_, i) => `reports\\r${i}.md`)
  const opened = (k) => names.slice(0, k).map((f) => ['read', { file_path: f.replace('\\', '/') }, 'text'])
  const end = ['write', { file_path: 'o.csv', content: 'a,b' }, 'Created file']
  assert.match(last(chat('Read all', ['glob', { pattern: 'reports/*' }, names.join('\n')], ...opened(10), end)), /Left out: 10 of the 12 listed files were read\. Not read yet: reports\\r10\.md, reports\\r11\.md/)
  assert.doesNotMatch(last(chat('Read all', ['glob', {}, names.join('\n')], ...opened(12), end)), /Left out/)
  assert.doesNotMatch(last(chat('Look', ['glob', {}, names.join('\n')], ...opened(2), end)), /Left out/, 'a look at two files is no review of all')
  pass('files left out of a list are named before the result counts')

  // Asked files
  assert.deepEqual(requestedFiles('Do not stop to ask me.\nWrite out/a.json with x.\nTurn it into out/b.pdf. Never write c.txt.'), ['out/a.json', 'out/b.pdf'])
  assert.deepEqual(requestedFiles('How do I write a.json?'), [])
  const ask = Array.from({ length: 80 }, (_, i) => `Task ${i + 1}. Write out/f${i}.csv with the header name,bytes and one row for each of the ${i + 2} files. ` + 'More words. '.repeat(6)).join('\n\n')
  assert.ok(long.isLong(ask) && requestedFiles(ask).length === 60)
  fs.mkdirSync(path.join(home, 'out'))
  fs.writeFileSync(path.join(home, 'out/f3.csv'), 'name,bytes\na,1.7\n')
  const state = {}, open = async () => { const q = []; for await (const x of long.questions({ ask, folder: home, turn: state })) q.push(x); return q }
  const [q, more] = await open()
  assert.ok(q && !more && q.file === 'out/f3.csv' && q.parts.length === 1 && /5 files/.test(q.parts[0]) && /1 rows/.test(q.facts))
  assert.equal((await open()).length, 0, 'an unchanged file is not checked twice')
  pass('every result file of a long request is compared with its own part of the request')

  // Pictures
  const L = require('../app/local-tools.cjs')
  fs.mkdirSync(path.join(home, 'work'))
  process.env.FC_KEEP = path.join(home, 'home', 'keep')
  const made = await L.runPython({ cwd: path.join(home, 'work'), code: `from PIL import Image, ImageDraw, ImageFont
i = Image.new('RGB', (900, 300), 'white'); ImageDraw.Draw(i).text((40, 90), 'Invoice total 1244.50', fill='black', font=ImageFont.truetype('arial.ttf', 60)); i.save('p.png')
Image.new('RGB', (300, 200), 'white').save('empty.png')
import openpyxl
w = openpyxl.Workbook(); [w.active.append(r) for r in [['Region', 'Revenue'], ['North', 5], ['Total', '=SUM(B2:B2)']]]; w.save('s.xlsx')
from docx import Document
d = Document(); d.add_heading('Summary', 1); d.add_heading('Sales', 1); d.add_paragraph('Good.'); d.save('d.docx')` })
  const facts = (made.fileChanges || []).join('\n')
  assert.match(facts, /empty\.png \(300x200 pixels, only one colour, so it is EMPTY\)/, made.stderr)
  assert.match(facts, /s\.xlsx \(sheet "Sheet", 3 rows: Region \| Revenue \/ North \| 5 \/ Total \| =SUM\(B2:B2\)\)/)
  assert.match(facts, /d\.docx \(headings: Summary, Sales;.*NOTHING stands under: Summary/)
  pass('a script reports what its files really contain')
  for (const [code, want] of [["from docx import Document\nt = Document().add_table(1, 2)\nt.add_row(['a'])", /called like this: add_row\(\)/], ['import openpyxl\nopenpyxl.Workbook().active.addrow([1])', /has no addrow\. It has: [^\n]*\bappend\b/], ["import pandas as pd\nd = pd.DataFrame({'Price': [1]})\nprint(d['price'])", /columns of d are: \['Price'\]/]])
    assert.match((await L.runPython({ code, cwd: path.join(home, 'work') })).stderr, want)
  pass('a failed call shows how the function is really used')
  for (const [code, want] of [
    ["import csv, io\nrows = [{'item': 'A', 'price': '5'}, {'item': 'B', 'price': '7'}]\nrows.append({'Item': 'C', 'Price': 9})\nw = csv.DictWriter(io.StringIO(), fieldnames=['Item', 'Price'])\nw.writerows(rows)", /fieldnames=\['Item', 'Price'\], but the rows have \['item', 'price'\]\.\r?\n  Row 3 has other names: \['Item', 'Price'\]/],
    ["import csv, io\nr = {'a': 1, 'b': 2}\nw = csv.DictWriter(io.StringIO(), fieldnames=['a'])\nw.writerow(r)", /fieldnames=\['a'\], but the rows have \['a', 'b'\]/],
    ["row = {'net amount': 5, 'id': 1}\nprint(row['Net_Amount'])", /'Net_Amount' is written 'net amount' there/],
    ["import pandas as pd\nd = pd.DataFrame({'price': [1]})\nprint(d['Price'])", /'Price' is written 'price' there/],
  ]) assert.match((await L.runPython({ code, cwd: path.join(home, 'work') })).stderr, want)
  assert.doesNotMatch((await L.runPython({ code: "row = {'a': 5}\nprint(row['zzz'])", cwd: path.join(home, 'work') })).stderr, /is written/)
  pass('a guessed column name is shown beside the real one')
  const mode = /open\([^\n]*\) without a mode only reads\. To write the file: open\([^\n]*, "w"/
  for (const code of ["import json\njson.dump({'a': 1}, open('new.json'), indent=2)", "import json\nwith open('new.json') as f:\n    json.dump({'a': 1}, f)", "open('new.txt').write('x')", "import csv\nf = open('new.csv', newline='')\ncsv.writer(f).writerow([1])", "from pathlib import Path\nopen('old.txt', 'w').close()\nwith open(Path('old.txt')) as f:\n    f.write('x')"])
    assert.match((await L.runPython({ code, cwd: path.join(home, 'work') })).stderr, mode, code)
  for (const code of ["print(open('none.csv').read())", "import json\nd = json.load(open('none.json'))\njson.dump(d, open('out.json', 'w'))", "with open('no/such/out.txt', 'w') as f:\n    f.write('x')"])
    assert.doesNotMatch((await L.runPython({ code, cwd: path.join(home, 'work') })).stderr, /only reads/, code)
  pass('a file opened only for reading is named as the reason')
  const seen = [{ role: 'user', content: [{ type: 'text', text: 'What does it say?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + fs.readFileSync(path.join(home, 'work/p.png')).toString('base64') } }] }]
  await vision.inWords(seen, 'the computer has too little free memory for it right now')
  assert.ok(seen[0].content.every((p) => p.type === 'text'))
  assert.match(seen[0].content[1].text, /could not be looked at: the computer has too little free memory[\s\S]*1244\.50/)
  pass('a picture that cannot be shown is read as text, and the model is told so')

  // Uploads
  const pages = Array.from({ length: 90 }, (_, i) => ({ place: `page ${i + 1}`, text: `Page ${i + 1}\n` + 'The team moved the meeting and nobody raised an objection. '.repeat(20) + (i === 61 ? '\n\nThe deposit for the hall is 340 euros.' : '') }))
  const part = pick(pages, 'how much is the deposit?', 8000)
  assert.ok(!part.full && part.text.length <= 8200 && /\[page 62\][\s\S]*340 euros/.test(part.text))
  const all = pick(pages, 'summarize this', 30000)
  assert.ok(all.shown > 25 && /\[page 8[5-9]\]|\[page 90\]/.test(all.text), 'a summary sees the whole length')
  assert.ok(pick(pages.slice(0, 3), 'anything', 9000).full)
  assert.ok(room('which department is the lowest?', 32000, 9000) > room('what is the deposit?', 32000, 9000))
  pass('a long upload gives the passages that belong to the question')

  // Names that the model fills in by feeling after it saw only the first ones
  const seenFive = ['doc_analytics', { action: 'extract_doc', file: 'deals.pdf' }, 'Contract 1 with Northgate Ltd. Contract 2 with Papermill Ltd. Contract 3 with Quillon Ltd.']
  const typedTable = (names) => ['write', { file_path: 'out/deals.csv', content: 'contract,supplier,state\n' + names.map((x, i) => `${i + 1},${x},Open`).join('\n') }, 'Created file']
  const wish = 'Write out/deals.csv with every contract of deals.pdf and its supplier.'
  assert.match(last(chat(wish, seenFive, typedTable(['Northgate', 'Papermill', 'Quillon', 'Redfern', 'Silverline', 'Timberco']))), /Invented\? Redfern, Silverline, Timberco in deals\.csv/)
  assert.doesNotMatch(last(chat(wish, seenFive, typedTable(['Northgate', 'Papermill', 'Quillon']))), /Invented/)
  assert.doesNotMatch(last(chat('Write out/deals.csv with sample suppliers.', seenFive, typedTable(['Redfern', 'Silverline', 'Timberco']))), /Invented/)
  assert.match(last(chat(wish, seenFive, ['write', { file_path: 'out/deals.json', content: JSON.stringify([{ s: 'Northgate' }, { s: 'Redfern' }, { s: 'Tamarack' }, { s: 'Upland' }]) }, 'Created file'])), /Invented\? Redfern, Tamarack, Upland/)
  assert.doesNotMatch(last(chat(wish, seenFive, ['write', { file_path: 'out/plan.md', content: '| Step | State |\n|---|---|\n| Read | Done |\n| Check | Done |\n| Send | Done |' }, 'Created file'])), /Invented/)
  pass('names in a typed table that no source has shown are pointed out')

  // Long jobs: nothing saved, a file read piece by piece, a commit without a name
  const goalsAsk = 'Read the papers and write out/a.csv, out/b.json and out/c.md.'
  const looks = Array.from({ length: 15 }, (_, i) => ['read', { file_path: `papers/${i}.txt` }, 'some words'])
  assert.match(last(chat(goalsAsk, ...looks)), /Still not saved: 15 steps have passed without the first of the 3 result files\. Open are: out\/a\.csv, out\/b\.json, out\/c\.md/)
  const oneDone = last(chat(goalsAsk, ['write', { file_path: 'out/a.csv', content: 'x' }, 'Created file'], ...looks))
  assert.match(oneDone, /without another of the 3.*Open are: out\/b\.json, out\/c\.md/)
  assert.doesNotMatch(last(chat('Read the papers and tell me what they say', ...looks)), /Still not saved/)
  assert.doesNotMatch(last(chat(goalsAsk, ...looks.slice(0, 14), ['run_python', { code: "open('out/b.json','w')" }, 'ok'])), /Still not saved/)
  const piece = (offset) => ['read', { file_path: 'rules.pdf', offset, limit: 100 }, 'text']
  assert.match(last(chat('What is the fee?', piece(101), piece(201), piece(301))), /read in 3 pieces.*grep.*extract_doc/)
  assert.doesNotMatch(last(chat('What is the fee?', piece(1), piece(101), piece(201))), /pieces/)
  assert.match(last(chat('Commit it', ['pwsh', { command: 'git commit -m x' }, 'Author identity unknown\n*** Please tell me who you are.'])), /Do not make one up.*git config user\.name/)
  pass('unsaved work, piece by piece reading and a missing commit name are pointed out')

  // A real PDF through the whole upload path, and a short question about it later
  await L.runPython({ cwd: path.join(home, 'work'), code: `from fpdf import FPDF
d = FPDF(); d.set_font('Helvetica', size=12)
for i in range(40):
    d.add_page(); d.cell(0, 10, f'House rules, page {i + 1}'); d.ln(); d.cell(0, 10, 'The hotline is 0800 5512, open from 7 to 19.' if i == 30 else 'Bicycles stay in the cellar. ' * 3)
d.output('rules.pdf')` })
  const uploads = require('../app/attachment-context.cjs')
  const bytes = fs.readFileSync(path.join(home, 'work/rules.pdf'))
  const ref = { name: 'rules.pdf', bytes: bytes.length, attachmentId: 'sha256:' + require('node:crypto').createHash('sha256').update(bytes).digest('hex') }
  const stored = uploads.address(process.env.DSH_HOME, ref)
  fs.mkdirSync(path.dirname(stored), { recursive: true })
  fs.writeFileSync(stored, bytes)
  const now = { current: true, question: 'which number do i call?', files: [ref], count: 1 }
  const got = await uploads.gather(process.env.DSH_HOME, now, uploads.select(now), 32768)
  assert.match(got.rows[0].document, /^40 pages$/)
  assert.match(got.rows[0].text, /\[page 31\]\s+[^[]*0800 5512/)
  const later = (question, distance = 2) => uploads.follow(process.env.DSH_HOME, { current: false, distance, question, files: [ref], count: 1 })
  assert.ok(await later("and what's the hotline?"))
  assert.equal(await later('what is the weather in Oslo tomorrow?'), undefined)
  assert.equal(await later("and what's the hotline?", 30), undefined, 'an old upload is not opened again')
  pass('an uploaded PDF is read with its pages, also for a short question later')
  console.log(`${n} checks passed.`)
}
main().finally(() => fs.rmSync(home, { recursive: true, force: true })).catch((e) => { console.error('FAIL', e); process.exitCode = 1 })
