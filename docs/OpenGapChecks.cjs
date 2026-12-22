'use strict'
// Remarks of the app that must not get lost in a long job, and scripts that end without an error and still did not work.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-gaps-')))
process.env.DSH_HOME = path.join(home, 'state')
process.env.FC_KEEP = path.join(home, 'keep')
const app = path.resolve(process.env.FC_APP || path.join(__dirname, '..', 'app'))
const { annotate } = require('../app/step-notes.cjs'), { runPython } = require('../app/local-tools.cjs')
const pass = (s) => console.log('PASS ' + s), work = path.join(home, 'work')
fs.mkdirSync(work, { recursive: true })
let id = 0
const user = (s) => ({ role: 'user', content: s })
const step = (name, input, said = 'ok') => { const c = 'c' + ++id; return [{ role: 'assistant', content: '', tool_calls: [{ id: c, function: { name, arguments: JSON.stringify(input) } }] }, { role: 'tool', tool_call_id: c, content: said }] }
const put = (f, s) => fs.writeFileSync(path.join(work, f), s)
const last = (m, t) => annotate(m, t, work).at(-1).content
const py = (code) => runPython({ code, cwd: work, timeoutMs: 60000 })
async function main() {
  // The checks at the end cost tokens but do not fill the chat.
  const { totals, inChat } = require('../app/answer-boundary.cjs')
  const chat = { prompt_tokens: 18000, completion_tokens: 100, total_tokens: 18100 }, look = { prompt_tokens: 14000, completion_tokens: 50, total_tokens: 14050 }
  const all = totals(totals(chat, look), look)
  assert.equal(all.prompt_tokens, 46000); assert.deepEqual(inChat(all), { prompt_tokens: 18000, completion_tokens: 200, total_tokens: 18200 }); assert.equal(inChat(chat), chat)
  pass('the harness hears how full the chat is, not what the checks beside it cost')

  // A hole in a result stays open.
  const table = 'flat,rent,end\nA,1,2027-01-01\nB,2,\nC,3,2028-01-01\nD,4,\n'
  put('ends.csv', table)
  const turn = {}, m = [user('Read the contracts and write ends.csv with flat, rent and end.'), ...step('write', { file_path: 'ends.csv', content: table }, 'The file was created')]
  assert.match(last(m, turn), /"end" has no value in 2 of 4 rows \(B, D\)/)
  m.push(...step('todo_write', { todos: [{ content: 'ends.csv', status: 'completed' }] }))
  assert.match(last(m, turn), /Not done yet: ends\.csv "end" has no value in 2 of 4 rows/)
  const before = JSON.stringify(annotate(m, turn, work))
  assert.equal(JSON.stringify(annotate(m, turn, work)), before)
  put('ends.csv', table.replace('B,2,', 'B,2,2029-01-01').replace('D,4,', 'D,4,2030-01-01'))
  m.push(...step('todo_write', { todos: [{ content: 'ends.csv', status: 'completed' }, { content: 'next', status: 'completed' }] }))
  assert.doesNotMatch(last(m, turn), /Not done yet/)
  assert.equal(JSON.stringify(annotate(m, turn, work).slice(0, -2)), before)
  pass('a hole in a result is said again when the job calls it done, and never after it was filled')

  // A command that printed nothing.
  const t2 = {}, q = [user('Turn letters.docx into letters.pdf')]
  await new Promise((r) => setTimeout(r, 120))
  annotate(q, t2, work)
  await new Promise((r) => setTimeout(r, 120))
  q.push(...step('pwsh', { command: 'convert letters.docx letters.pdf' }, '(no output)'))
  assert.match(last(q, t2), /no file in the project was created or changed/)
  await new Promise((r) => setTimeout(r, 120))
  put('made.txt', 'x')
  q.push(...step('pwsh', { command: 'Copy-Item a made.txt' }, '(no output)'))
  assert.equal(last(q, t2), '(no output)')
  await new Promise((r) => setTimeout(r, 120))
  q.push(...step('pwsh', { command: 'git add -A' }, '(no output)'))
  assert.equal(last(q, t2), '(no output)')
  pass('a command that printed nothing and changed nothing is not taken for done')

  // The same missing program, with other steps in between.
  const t3 = {}, z = [user('Make a PDF')]
  z.push(...step('pwsh', { command: 'wkhtmltopdf a b' }, "The term 'wkhtmltopdf' is not recognized as a name of a cmdlet"))
  assert.doesNotMatch(last(z, t3), /already missing/)
  z.push(...step('run_python', { code: 'import fitz' }, "ModuleNotFoundError: No module named 'fitz'"), ...step('pwsh', { command: 'wkhtmltopdf c d' }, "The term 'wkhtmltopdf' is not recognized as a name of a cmdlet"))
  assert.match(last(z, t3), /wkhtmltopdf was already missing before.*wkhtmltopdf, fitz/)
  pass('a program that is not there is not tried in circles')

  // Several scripts at once, each in its own folder part.
  put('bank.csv', 'Date,Text,Amount\n14.11.2026,Rent Elm 5,900\n02.11.2026,Rent Oak 1,800\n09.10.2026,Rent Oak 1,800\n')
  for (let i = 1; i < 7; i++) put(`l${i}.txt`, i < 6 ? `Lease ${i} runs until 2027-0${i}-15 as agreed.` : 'The last day of this lease is 2029-03-27.')
  const [never, quiet, words, office, letters, tools] = await Promise.all([
    py("import csv\nrent = {}\nfor r in csv.DictReader(open('bank.csv')):\n    if r['Date'].startswith('11.'):\n        rent[r['Text']] = r['Amount']\nprint(len(rent))"),
    py("import csv\nerrors, rent = [], {}\nfor r in csv.DictReader(open('bank.csv')):\n    if not r['Amount']:\n        errors.append(r)\n    if '.11.' in r['Date']:\n        rent[r['Text']] = r['Amount']\nprint(len(rent), len(errors))"),
    py("import re, glob\nfound = {}\nfor f in sorted(glob.glob('l*.txt')):\n    m = re.search(r'(?:ends on|runs until)\\s+(\\d{4}-\\d{2}-\\d{2})', open(f).read())\n    found[f] = m.group(1) if m else ''\nprint(found)"),
    py("for n in (1, 2):\n    with open(f'letter{n}.docx', 'w', encoding='utf-8') as f:\n        f.write(f'Dear {n},\\n\\nYou owe €{n}.\\n')\nopen('t.xlsx', 'w').write('a,b\\nx,1\\n')"),
    py("from fpdf import FPDF\np = FPDF()\np.add_page()\np.set_font('Helvetica', 'B', 12)\np.cell(0, 10, '€ 5 for Żółw')\np.output('euro.pdf')\nimport pypdf\nprint(pypdf.PdfReader('euro.pdf').pages[0].extract_text())"),
    py("import subprocess\nopen('n.md', 'w').write('# Hi\\n\\ntext')\nprint(subprocess.run(['pandoc', 'n.md', '-o', 'n.docx'], capture_output=True, text=True).returncode)\nimport docx2pdf\ndocx2pdf.convert('n.docx', 'n.pdf')"),
  ])
  assert.match(never.stderr, /rent stayed empty: the condition in line 4 was never true in 3 rounds: if r\['Date'\]\.startswith\('11\.'\)\. Last values: r = .*09\.10\.2026/)
  assert.equal(quiet.stderr.trim(), '')
  pass('a condition that never came true is named with the real value, and a list of errors may stay empty')
  assert.match(words.stderr, /the same kind of value stands there in other words: 'The last day of this lease is 2029-03-27\.'/)
  pass('a value in other words is found by its form')
  const kinds = ['letter1.docx', 'letter2.docx', 't.xlsx'].map((f) => require('../app/defects.cjs').kind(path.join(work, f)))
  assert.deepEqual(kinds, ['docx', 'docx', 'xlsx']); assert.match(office.fileChanges.join('\n'), /letter1\.docx \(the script wrote plain text under this name, the app made a real Word file of it\)/)
  pass('text under the name of a Word or Excel file becomes a real one')
  assert.equal(letters.exitCode, 0, letters.stderr); assert.match(letters.stdout, /€ 5 for Żółw/)
  assert.equal(tools.exitCode, 0, tools.stderr); assert.equal(require('../app/defects.cjs').kind(path.join(work, 'n.pdf')), 'pdf')
  process.env.PATH += ';' + path.join(app, 'commands')
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'soffice --headless --convert-to pdf --outdir out n.docx'], { cwd: work, windowsHide: true })
  assert.equal(require('../app/defects.cjs').kind(path.join(work, 'out', 'n.pdf')), 'pdf')
  pass('the usual converters and letters of every language work')
}
main().catch((e) => { console.error('FAIL', e); process.exitCode = 1 }).finally(() => { try { fs.rmSync(home, { recursive: true, force: true }) } catch {} })
