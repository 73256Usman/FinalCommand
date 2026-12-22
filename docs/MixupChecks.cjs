'use strict'
// Values that end up in the wrong place or come from nowhere, replies that break off, and help for scripts that says what is really wrong.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-mixup-')))
process.env.DSH_HOME = path.join(home, 'home')
process.env.FC_KEEP = path.join(home, 'keep')
const work = path.join(home, 'work')
for (const d of ['in', 'out']) fs.mkdirSync(path.join(work, d), { recursive: true })
fs.mkdirSync(path.join(process.env.DSH_HOME, 'temp'), { recursive: true })
const { defects } = require('../app/defects.cjs')
const { annotate } = require('../app/step-notes.cjs')
const { gate } = require('../app/tool-gate.cjs')
const { runPython } = require('../app/local-tools.cjs')
const feedback = require('../app/file-feedback.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const put = (name, value) => { const f = path.join(work, name); fs.writeFileSync(f, value); return f }
const of = (name, value, given) => defects(put(name, value), given).join('; ')
const py = (code, more = {}) => runPython({ code, cwd: work, timeoutMs: 60000, ...more })

async function main() {
  const good = Array.from({ length: 9 }, (_, i) => `pump ${i},2026-03-0${i + 1},https://parts.test/${i},yes`)
  assert.equal(of('out/a.csv', 'part,bought,link,checked\n' + good.join('\n')), '')
  assert.match(of('out/a.csv', 'part,bought,link,checked\n' + [...good, 'https://parts.test/x,valve 1,no,2026-04-01', 'https://parts.test/y,valve 2,no,2026-04-02'].join('\n')), /2 rows with values under the wrong names \(row 10: "bought" holds 'valve 1' and a date stands under "checked"\).*column name/)
  // A note with a date in it, an empty cell or one odd entry is no mix up.
  assert.equal(of('out/a.csv', 'part,bought,note,checked\n' + good.map((r, i) => r.replace(/https\S+?(?=,)/, i === 3 ? '2026-05-01' : 'n' + i)).join('\n') + '\npump x,unknown,2026-05-05,yes'), '')
  pass('values under the wrong column names are found and odd entries are left alone')
  assert.match(of('out/b.csv', 'code,title,room\nK1.rtf,# Kites,4\nK2.docx,# Boats,5\nK3.rtf,# Trains,6'), /ending of the file in every "code".*heading mark "# " before every title|heading mark "# " before every title.*ending of the file in every "code"/)
  assert.equal(of('out/b.csv', 'file,title,room\nK1.rtf,Kites,4\nK2.docx,Boats,5\nK3.rtf,Trains,6'), '')
  const rows = 'boat,berth,insurer\nAda,4,\nBea,5,\nCleo,6,'
  assert.match(of('out/c.csv', rows, { asked: 'List each boat with its berth and insurer in out/c.csv.' }), /"insurer" has no value in any of the 3 rows/)
  assert.equal(of('out/c.csv', rows, { asked: 'List each boat with its berth.' }), '')
  pass('marks of a page or file name in the values and a wanted column without any value')

  // The harness repeats a script of the model. That is no source for what the model typed into it.
  put('in/tariff.pdf', 'x'); put('out/fees.json', JSON.stringify({ Berth: 437 }, null, 2))
  const code = "# Berth fee from tariff.pdf (page 3)\nfees = {'Berth': 437}\nimport json\njson.dump(fees, open('out/fees.json', 'w'))"
  const call = (id, name, input) => ({ role: 'assistant', content: '', tool_calls: [{ id, function: { name, arguments: JSON.stringify(input) } }] })
  const told = (id, content) => ({ role: 'tool', tool_call_id: id, content })
  const start = [{ role: 'user', content: 'Take the berth fee from in/tariff.pdf and write out/fees.json.' }, call('a', 'glob', { pattern: 'in/*' }), told('a', 'in\\tariff.pdf')]
  const done = told('c', JSON.stringify({ exitCode: 0, stdout: "{'Berth': 437}", stderr: '', fileChanges: ['created out\\fees.json (1 keys)'], durationMs: 437 }))
  for (const said of ['Repeated tool call detected:\n- tool: run_python\n- arguments: ' + JSON.stringify({ code }), '<system-reminder>Repeated tool call detected:\n- arguments: ' + JSON.stringify({ code }) + '</system-reminder>']) {
    const last = annotate([...start, call('b', 'run_python', { code }), told('b', '{"exitCode":1,"stdout":"","stderr":"NameError: x","durationMs":437}'), { role: 'user', content: said }, call('c', 'run_python', { code }), done], {}, work)
    assert.match(last.at(-1).content, /Not proven: 437 in fees\.json/)
    assert.match(last.find((m) => m.tool_call_id === 'b').content, /Made up\? .*tariff\.pdf, but no step of this job has read that file/)
    assert.doesNotMatch(last.at(-1).content, /Made up\?/)
  }
  pass('a typed value stays unproven when the harness repeats the script or a duration has the same number')
  const quiet = (before, script) => assert.doesNotMatch(annotate([...start, ...before, call('z', 'run_python', { code: script }), told('z', '{"exitCode":1,"stdout":"","stderr":"NameError: x"}')], {}, work).at(-1).content, /Made up\?/)
  quiet([call('r', 'doc_analytics', { action: 'extract_doc', path: 'in/tariff.pdf', find: 'berth' }), told('r', 'Berth 437')], code)
  quiet([call('r', 'run_python', { code: "import glob\nfor f in glob.glob('in/*.pdf'): print(open(f,'rb').read())" }), told('r', '{"exitCode":0,"stdout":"437"}')], code)
  quiet([], "# from tariff.pdf\ntext = read('in/tariff.pdf')\nlimit = 437")
  quiet([], '# from tariff.pdf\nprint(name)')
  pass('a script that reads the file it names, or a job that has read it, is left alone')

  // A reply that breaks off in the middle of a job.
  const tools = [{ type: 'function', function: { name: 'read', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } } }]
  const frame = (delta, finish_reason = null) => 'data: ' + JSON.stringify({ id: 'x', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n', end = frame({}, 'stop') + 'data: [DONE]\n\n'
  const ask = (id = 'n1') => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id, type: 'function', function: { name: 'read', arguments: '{"file_path":"in/k.txt"}' } }] } }] })
  const run = async (body, more) => { let out = ''; const marks = []; for await (const x of gate((async function* () { yield body })(), { tools, current: () => true, record: (k) => marks.push(k), ...more })) out += x; return { out, marks: marks.join() } }
  for (const body of [frame({ reasoning_content: 'read it </function> </tool_call>' }) + end, frame({ content: '<tool_call><function=read>' }) + end, frame({ content: 'Now the next one.\n' }) + frame({ content: '<tool_call><function=read>' }) + end, frame({ reasoning_content: 'so' }) + frame({}, 'length') + 'data: [DONE]\n\n']) {
    const r = await run(body, { again: async () => ask() })
    assert.equal(r.marks, 'blocked,resumed', r.out); assert.match(r.out, /in\/k\.txt/); assert.doesNotMatch(r.out, /invalid response|token limit/)
  }
  pass('a broken reply is followed by the next step and does not end the job')
  let checked = ''
  const late = await run(frame({}, 'stop') + 'data: [DONE]\n\n', { again: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'Half of it is done.' } }] }), codeExecGuard: async (s) => ((checked = s), ask('n2')) })
  assert.equal(checked, 'Half of it is done.'); assert.equal(late.marks, 'blocked,code_exec_guarded'); assert.doesNotMatch(late.out, /Half of it/)
  const over = await run(frame({}, 'stop') + 'data: [DONE]\n\n', { again: async () => { throw Error('gone') }, rescue: async () => ({ text: 'All of it is done.' }), codeExecGuard: async () => null })
  assert.match(over.out, /All of it is done/)
  const replayed = await run(frame({}, 'stop') + 'data: [DONE]\n\n', { again: async () => ask('old'), seen: new Set(['old']) })
  assert.match(replayed.out, /invalid response/)
  pass('an answer after a broken reply still passes the check at the end of a job')

  // Mail boxes, pictures and scans in a folder that nobody may change can still be read.
  execFileSync(path.join(__dirname, '..', 'runtime', 'python', 'python.exe'), ['-I', '-c', `
import mailbox, os, sys
from PIL import Image, ImageDraw, ImageFont
os.chdir(sys.argv[1])
b = mailbox.mbox('in/post.mbox')
for i in range(3):
    m = mailbox.mboxMessage(); m['Subject'] = f'Kite {i}'; m.set_payload(f'The wind was {i + 4} of 9.'); b.add(m)
b.flush(); b.close()
p = Image.new('RGB', (900, 200), 'white'); ImageDraw.Draw(p).text((30, 60), 'HARBOUR MASTER', fill='black', font=ImageFont.truetype('arial.ttf', 70)); p.save('in/sign.png')
import openpyxl
w = openpyxl.Workbook(); s = w.active; s.title = 'East'; s.append(['Boat', 'Owner', 'Berth']); s.append(['Ada', 'Li', 4])
t = w.create_sheet('West'); t.append(['Boats of the west side']); t.append(['Berth', 'Boat', 'Owner']); t.append([7, 'Bea', 'Mo'])
w.save('in/boats.xlsx'); w.remove(t); u = w.create_sheet('North'); u.append(['Boat', 'Owner', 'Berth']); u.append(['Cy', 'Al', 9]); w.save('in/same.xlsx')`, work])
  const protect = [{ path: path.join(work, 'in'), name: 'The folder in', said: 'Leave in alone.' }]
  const mail = await py("from read_any import parts, text\nimport mailbox\nprint(len(parts('in/post.mbox')), len(mailbox.mbox('in/post.mbox')), 'HARBOUR' in text('in/sign.png'))\ntry: open('in/post.mbox', 'a')\nexcept PermissionError as e: print('must stay as it is' in str(e))", { protect })
  assert.equal(mail.stdout.trim().replace(/\r/g, ''), '3 3 True\nTrue', mail.stderr)
  pass('a protected mail box can be read, and a script reads the text of a picture')
  assert.match((await py('import pytesseract')).stderr, /from read_any import text/)
  const docs = require('../app/document-search.cjs')
  assert.match(await docs.text(path.join(work, 'in', 'boats.xlsx')), /Careful: these sheets hold the same columns, but not at the same places\. \[sheet East\] row 1: Boat \| Owner \| Berth\. \[sheet West\] row 2: Berth \| Boat \| Owner\./)
  assert.doesNotMatch(await docs.text(path.join(work, 'in', 'same.xlsx')), /Careful/)
  pass('sheets with the same columns at other places are named when a workbook is read')

  const few = await py("seen = {'ada': ('Li', 4), 'bea': ('Mo', 7)}\nboats = sorted(seen.values())\nfor boat, owner, berth in boats:\n    print(boat)")
  assert.match(few.stderr, /takes 3 values \(boat, owner, berth\), but an item of boats holds 2: \('Li', 4\).*boats was made from seen\.values\(\), and that leaves out the keys/)
  assert.match((await py("seen = {'ada': ('Li', 4)}\nfor boat, owner, berth in seen.values():\n    print(boat)")).stderr, /write for boat, \(owner, berth\) in seen\.items\(\):/)
  assert.match((await py("rows = [('a', 1), ('b', 2, 3)]\nfor k, v in rows:\n    pass")).stderr, /takes 2 values \(k, v\), but an item of rows holds 3: \('b', 2, 3\)/)
  assert.match(feedback.repeats([1, 2].flatMap((i) => [call('u' + i, 'run_python', { code: 'x' + i }), told('u' + i, JSON.stringify({ exitCode: 1, stdout: '', stderr: few.stderr }))])).values().next().value, /the line that makes those values/)
  pass('a line that takes too many or too few values is told what it gets and why')
  const wind = await py(String.raw`import re
for t in ('Wind: 4 of 9 today', 'I measured 5 of 9 here', '6 of 9 says the mast'):
    print(re.search(r'(?:Wind:|I measured|(\d) of 9 says the mast)\s*/9', t))`)
  assert.match(wind.stderr, /fits only as far as '[^']+'.*Other places go on like this: .*Write one pattern for each wording/)
  pass('a pattern for several wordings shows how each of them goes on')
}
main().then(() => console.log(n + ' checks')).catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
