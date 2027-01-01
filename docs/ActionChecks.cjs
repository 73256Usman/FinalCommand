'use strict'
// "Done" about downloads, folders and backups is compared with the disk.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { doubt, unfinished } = require('../app/action-check.cjs')
const { repeats } = require('../app/file-feedback.cjs')
const { question } = require('../app/final-check.cjs')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-action-'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))
const places = { Home: root, Downloads: path.join(root, 'Downloads'), Documents: path.join(root, 'Documents'), drives: ['C:\\'] }
const project = path.join(root, 'project')
for (const f of [places.Downloads, places.Documents, project]) fs.mkdirSync(f, { recursive: true })
const look = (ask, facts, more = {}) => doubt({ ask, facts, folder: project, places, ...more })
const got = path.join(places.Downloads, 'prices.csv')

test('One download in the right folder is not questioned', () => {
  assert.equal(look('get prices.csv from the site and put it in my downloads folder', ['created ' + got]), undefined)
})
test('A result in another folder than the one asked for is noticed', () => {
  const d = look('download it into my downloads', ['created prices.csv'])
  assert.ok(d.sure && d.text.includes(places.Downloads))
})
test('A zip that was only downloaded is not unpacked', () => {
  const zip = path.join(places.Documents, 'pack.zip')
  const facts = [`created ${zip} (contains one.txt, data/two.csv)`]
  const d = look('download the pack and unpack it in my documents', facts)
  assert.ok(d.sure && d.text.includes('one.txt, data/two.csv'))
  fs.mkdirSync(path.join(places.Documents, 'pack', 'data'), { recursive: true })
  fs.writeFileSync(path.join(places.Documents, 'pack', 'one.txt'), '1')
  fs.writeFileSync(path.join(places.Documents, 'pack', 'data', 'two.csv'), '2')
  assert.equal(look('download the pack and unpack it in my documents', facts), undefined)
})
test('A backup and a sort job are compared with the request', () => {
  const zip = path.join(places.Downloads, 'recipes.zip')
  const d = look('make a zip backup of my recipes folder in downloads', [`created ${zip} (contains a.txt, b.txt)`])
  assert.ok(!d.sure && d.text.includes('keeps its subfolders') && d.text.includes(`${places.Downloads} is the person's real Downloads folder`))
  assert.ok(look('sort my files by type', ['moved a.jpg to Photos\\a.jpg']).text.includes('moved a.jpg'))
})
test('Work of a command that reports nothing is looked up in the folder', () => {
  const since = Date.now() - 500
  fs.writeFileSync(got, 'x')
  assert.equal(look('save the price list to my downloads', [], { since }), undefined)
  assert.ok(look('save the price list to my downloads', ['A script ran and changed no files.'], { since: Date.now() + 60000 }).text.includes('No file was created'))
})
test('A failed last step is told when the answer hides it', () => {
  const failed = 'code\n\nError:\n{"stderr":"Traceback\\r\\nFileNotFoundError: [WinError 3] missing\\r\\n"}'
  assert.match(unfinished('Sorted into Photos and Music.', failed), /Not confirmed.*FileNotFoundError/)
  assert.equal(unfinished('The script failed, so nothing was moved.', failed), '')
  assert.equal(unfinished('Sorted.', ''), '')
})
test('A failed script is forgotten once "write" has made every file that was asked for, and a failed test never is', () => {
  const { notice } = require('../app/final-check.cjs')
  let n = 0
  const step = (name, args, said) => { const id = 's' + ++n; return [{ role: 'assistant', tool_calls: [{ id, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }] }
  const py = (code, more = {}) => step('run_python', { code }, JSON.stringify({ exitCode: 1, stderr: 'KeyError: 1', ...more })), fine = (code, more) => py(code, { exitCode: 0, stderr: '', ...more })
  const write = (f) => step('write', { file_path: f, content: 'x' }, 'Created file'), read = (f) => step('read', { file_path: f }, '1: x')
  const ask = 'Read refs.bib. Write refs.out.bib and report.json using the keys already present. Create NOTES.md covering duplicates and one remaining risk. Do not modify the inputs.'
  const told = (steps, request = ask) => /last command stopped with an error/.test(notice([{ role: 'user', content: request }, ...steps.flat()], project, 'All files are ready.'))
  const all = [write('refs.out.bib'), write('report.json'), write('NOTES.md')]
  const parse = "import re, json\nfor line in open('refs.bib'):\n    if line.startswith('@'):\n        pass", out = "\nwith open('refs.out.bib', 'w') as f:\n    f.write('x')"
  const hung = py(parse, { exitCode: null, timedOut: true })
  assert.equal(told([hung, ...all, read('refs.out.bib'), read('report.json'), read('NOTES.md')]), false)
  for (const code of [parse + out, "from pathlib import Path\nout = Path('C:\\\\work') / 'report.json'\nout.write_text('{}')", "import os\nbase = '.'\nwith open('refs.bib') as a, open(os.path.join(base, 'refs.out.bib'), 'w') as b:\n    b.write(a.read())", "import pandas as pd\npd.DataFrame().to_json(f'{base}/report.json')"])
    assert.equal(told([py(code), ...all]), false, code)
  assert.equal(told([py(parse), py(parse + out, { fileChanges: ['created refs.out.bib'] }), ...all]), false, 'two tries')
  // Everything that stays told.
  assert.equal(told([hung]), true, 'nothing was written')
  assert.equal(told([hung, all[0], all[1]]), true, 'one file is missing')
  assert.equal(told([...all, py(parse)]), true, 'the script came last')
  assert.equal(told([...all, py(parse), ...all]), true, 'it may have checked the files')
  assert.equal(told([fine(parse + out, { fileChanges: ['created refs.out.bib'] }), py(parse), ...all]), true, 'the same with a file that a script made')
  assert.equal(told([step('pwsh', { command: 'npm test' }, '{"exitCode":1}'), ...all]), true, 'a test in the shell')
  assert.equal(told([step('pwsh', { command: 'npm test' }, '{"exitCode":1}'), py(parse), ...all]), true, 'a test before the script')
  assert.equal(told([step('run_python', { file: 'tests/test_refs.py' }, '{"exitCode":1}'), ...all]), true, 'a test file')
  for (const code of ['import subprocess\nsubprocess.run(["pytest"])', 'import re, unittest', 'from billing import total\nprint(total(1))', "import os\nos.system('npm test')", 'assert 1 == 2', "raise SystemExit('bad key')", 'import urllib.request', "import os\nos.remove('old.txt')", "import openpyxl\nwb = openpyxl.load_workbook('budget.xlsx')\nwb.save('budget.xlsx')", "import openpyxl\nname = 'budget.xlsx'\nopenpyxl.Workbook().save(name)", "open(target, 'w')", "with open(\n  'budget.csv',\n  'w') as f: pass", 'import json; import shutil', "wb.save('budget.xlsx'); doc.save('NOTES.md')", "p = 'NOTES.md'\np = 'budget.csv'\nopen(p, 'w')", "from pathlib import Path\nPath('a.txt').replace('b.txt')"])
    assert.equal(told([py(code), ...all]), true, code)
  assert.equal(told([py(parse, { fileChanges: ['changed paper.tex'] }), ...all]), true, 'it changed something else before it failed')
  assert.equal(told([hung, write('notes.md')], 'Calculate the totals of sales.csv and write notes.md'), true, 'a calculation')
  assert.equal(told([hung, write('notes.md')], 'Write the totals of sales.csv to notes.md'), true, 'a calculation in other words')
  assert.equal(told([hung, write('other.md')], 'Clean up my notes'), true, 'no file is named')
})
test('The end check asks for the missing step and forces it', () => {
  const zip = path.join(root, 'x.zip')
  const q = question([
    { role: 'user', content: 'download the pack and unzip it' },
    { role: 'assistant', tool_calls: [{ id: '1', function: { name: 'run_python', arguments: '{"code":"x"}' } }] },
    { role: 'tool', tool_call_id: '1', content: JSON.stringify({ exitCode: 0, fileChanges: [`created ${zip} (contains q.txt)`] }) },
  ], project, { places })
  assert.ok(q.startsWith('Not done yet. ') && q.includes('q.txt'))
})
test('Notes for developers of the base program do not reach the model', () => {
  const { tidy } = require('../app/tidy.cjs')
  const system = 'You are FinalCommand.\n\nUse the grep tool well.\n\nTrack every background job id you start.\n\nYou are interacting with the user through the DeepSeek Harness Web GUI whose URL. The apps/web shell.\nYou are in FinalCommand Work mode.\nActive project: "x".'
  const body = { tools: [{ function: { name: 'job_output' } }], messages: [{ role: 'system', content: system }, { role: 'user', content: '<system-reminder>\nThe following information describes your current session:\n\nCurrent working directory: "x".\n\nYou are the root agent. Your name is "lead".\n\n</system-reminder>' }] }
  tidy(body)
  assert.equal(body.messages[0].content, 'You are FinalCommand.\n\nTrack every background job id you start.\n\nYou are in FinalCommand Work mode.\nActive project: "x".')
  assert.match(body.messages[1].content, /working directory/); assert.doesNotMatch(body.messages[1].content, /lead/)
})
test('The same error from a changed script is named with its line', () => {
  const fail = (id, code, line, why) => [{ role: 'assistant', tool_calls: [{ id, function: { name: 'run_python', arguments: JSON.stringify({ code }) } }] }, { role: 'tool', tool_call_id: id, content: JSON.stringify({ exitCode: 1, stderr: `Traceback (most recent call last):\r\n  File "C:\\x\\run.py", line 9, in <module>\r\n    ${line}\r\n    ^\r\n${why}\r\n` }) }]
  const bad = 'best = [(q, w) for k, w in rows]'
  const m = [{ role: 'user', content: 'go' }, ...fail('a', 'one', bad, "NameError: name 'q' is not defined"), ...fail('b', 'two', bad, "NameError: name 'q' is not defined"), ...fail('c', 'three', 'x = int(v)', 'ValueError: bad'), ...fail('d', 'four', 'y = int(v)', 'ValueError: bad')]
  const r = repeats(m)
  assert.equal(r.size, 1)
  assert.match(r.get(m[4]), /2 times now[\s\S]*best = \[\(q, w\)[\s\S]*names its values k, w, but the line also uses q/)
  // Errors of a library carry its name in front.
  const lib = (line) => [{ role: 'user', content: 'go' }, ...fail('a', 'one', 'd = json.loads(s)', 'json.decoder.JSONDecodeError: Extra data'), ...fail('b', 'two', line, 'json.decoder.JSONDecodeError: Extra data')]
  const same = lib('d = json.loads(s)')
  assert.match(repeats(same).get(same[4]), /2 times now[\s\S]*d = json\.loads/)
  assert.equal(repeats(lib('e = json.loads(t)')).size, 0, 'Another line is another mistake')
})
test('The same failed call is pointed out the second time', () => {
  const call = (id, code) => [
    { role: 'assistant', tool_calls: [{ id, function: { name: 'run_python', arguments: JSON.stringify({ code }) } }] },
    { role: 'tool', tool_call_id: id, content: '{"exitCode":1,"stderr":"OSError"}' },
  ]
  const same = [{ role: 'user', content: 'go' }, ...call('1', 'a'), ...call('2', 'a'), ...call('3', 'b')]
  const r = repeats(same)
  assert.equal(r.size, 1)
  assert.match(r.get(same[4]), /2 times now/)
})
test('A success is not claimed when every try was refused', () => {
  const { refused } = require('../app/action-check.cjs')
  const no = [{ name: 'git_ops', ok: false, said: 'Error: remote rejected' }]
  assert.match(refused('Everything was pushed.', no), /did not happen.*remote rejected/)
  assert.equal(refused('It could not be pushed.', no), '')
  assert.equal(refused('Nothing was pushed, the remote said no.', no), '')
  assert.equal(refused('Everything was pushed.', [...no, { name: 'pwsh', ok: true, said: '' }]), '')
  assert.equal(refused('Everything was pushed.', []), '')
})
test('Helper tools only show once there is a helper, and a table is calculated by a script', () => {
  const { route } = require('../app/routing.cjs'), guard = require('../app/tool-safety.cjs')
  const tools = () => ['read', 'run_python', 'send_message', 'list_agents', 'subagent'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }))
  const names = (b) => b.tools.map((t) => t.function.name)
  const plain = { messages: [{ role: 'user', content: 'text Bo that I am late' }], tools: tools() }
  route(plain, 'work', '', guard.turn())
  assert.ok(!names(plain).includes('send_message') && !names(plain).includes('subagent'), 'A helper would get no tools, so none is offered')
  const call = (id, name, args, said) => [{ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }]
  const helped = { messages: [{ role: 'user', content: 'split this over two helpers' }, ...call('a', 'subagent', { prompt: 'x' }, 'started h1')], tools: tools() }
  route(helped, 'work', '', guard.turn())
  assert.ok(names(helped).includes('send_message'))
  const table = [{ role: 'user', content: 'what is the total of the price column in stock.csv' }, ...call('b', 'read', { file_path: 'stock.csv' }, 'name,price\na,3\nb,4')]
  const sum = { messages: [...table], tools: tools() }
  route(sum, 'work', '', guard.turn())
  assert.equal(sum.tool_choice, 'required')
  const after = { messages: [...table, ...call('c', 'run_python', { code: 'print(7)' }, '{"exitCode":0,"stdout":"7"}')], tools: tools() }
  route(after, 'work', '', guard.turn())
  assert.notEqual(after.tool_choice, 'required')
})
