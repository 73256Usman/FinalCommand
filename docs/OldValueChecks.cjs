'use strict'
// A value from before a change is found, and everything that is still right is left alone.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { find, again } = require('../app/old-value.cjs')
const py = (code, stdout, more = {}) => ({ name: 'run_python', args: JSON.stringify({ code }), said: JSON.stringify({ exitCode: 0, stdout, stderr: '', durationMs: 71, ...more }), ok: true })
const edit = (file, add) => ({ name: 'edit', args: JSON.stringify({ file_path: file, old_string: 'x', new_string: add }), said: 'updated', ok: true })
const sum = (file, out) => py(`import csv\nprint(sum(float(r["h"]) for r in csv.DictReader(open("${file}"))))`, out)
test('A value from before the change is found', () => {
  const ask = 'Add 45 minutes for Lee and tell me the total'
  assert.equal(find('Done. Total: **310**.', [sum('data/hours.csv', '310\r\n'), edit('data/hours.csv', 'Lee,45')], ask).value, '310')
  assert.equal(find('The mean is 1,204.5 kg.', [sum('load.csv', '1204.50\n'), py('fix()', 'ok', { fileChanges: ['changed load.csv'] })], '').value, '1204.5')
  assert.equal(find('Total: 310', [sum('my hours.csv', '310\n'), edit('C:\\work\\my hours.csv', 'Lee,45')], ask).file, 'my hours.csv')
})
test('What is right or says that it is old is left alone', () => {
  const a = sum('hours.csv', '310\n'), b = edit('hours.csv', 'Lee,45')
  for (const [said, steps] of [
    ['Total: 355', [a, b, sum('hours.csv', '355\n')]], ['Total: 310', [a, b, sum('hours.csv', '310\n')]], ['Total: 310', [b, a]], ['It was 310 before, now 355.', [a, b]],
    ['Total: 310', [a, edit('rates.csv', 'x')]], ['Total: 310', [a, { ...b, ok: false }]], ['Total: 310', [a, edit('hours.csv', 'total,310')]],
    ['Total: 310', [py('print(1)', '310', { fileChanges: ['changed hours.csv'] }), b]], ['I added 1 row.', [sum('hours.csv', '1\n'), b]], ['Total: 71', [a, b]], ['Total: 310', [sum('old_hours.csv', '310\n'), b]],
  ]) assert.equal(find(said, steps, ''), null, said + ' ' + JSON.stringify(steps.map((s) => s.name)))
  assert.equal(find('The limit is 310.', [a, b], 'Is the limit of 310 kept?'), null)
})
test('An attached file is not the file of the same name in the project', () => {
  const sha = 'ab'.repeat(32), saved = py('save()', 'ok', { fileChanges: ['created Projects/Office/290-1.xlsx'] })
  const look = (code) => py(`import openpyxl\n${code}\nprint(ws["B2"].value)`, '25213\n')
  for (const place of [`r"C:\\FC\\data\\harness\\attachments\\v1\\files\\ab\\${sha}\\290-1.xlsx"`, `"C:\\\\FC\\\\attachments\\\\v1\\\\files\\\\ab\\\\${sha}\\\\290-1.xlsx"`, `"C:/FC/attachments/v1/files/ab/${sha}/290-1.xlsx"`]) {
    const open = `ws = openpyxl.load_workbook(${place}).active`
    assert.equal(find('B2 is 25213.', [look(open), saved], ''), null, place)
    assert.equal(find('B2 is 25213.', [look('# Read 290-1.xlsx\n' + open), saved], ''), null, 'comment ' + place)
    // A script that also opens the project's own file of that name still counts.
    assert.equal(find('B2 is 25213.', [look(open + '\nws = openpyxl.load_workbook("290-1.xlsx").active'), saved], '').file, '290-1.xlsx')
  }
  const table = { name: 'inspect_table', args: JSON.stringify({ file: `C:\\FC\\attachments\\v1\\files\\ab\\${sha}\\290-1.xlsx` }), said: '25213', ok: true }
  assert.equal(find('B2 is 25213.', [table, saved], ''), null)
  assert.equal(find('B2 is 25213.', [{ ...table, args: '{"file":"Projects/Office/290-1.xlsx"}' }, saved], '').file, '290-1.xlsx')
})
test('Only a script that just looks runs again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-old-'))
  try {
    const call = again({ file: 'hours.csv', step: sum('hours.csv', '310') }, dir).choices[0].message.tool_calls[0]
    assert.match(JSON.parse(call.function.arguments).code, /^# hours\.csv was changed after this ran.*\nimport csv\n/)
    // The file is changed once more: the script runs again, with one such line and not two.
    const more = find('Total: 355', [{ name: 'run_python', args: call.function.arguments, said: '355', ok: true }, edit('hours.csv', 'Kim,20')], '')
    assert.equal(again(more, dir).choices[0].message.tool_calls[0].function.arguments, call.function.arguments)
    assert.equal(again({ file: 'a.csv', step: py('open("a.csv","w").write("x")', '1') }, dir), null)
    assert.equal(again({ file: 'a.csv', step: { name: 'pwsh', args: '{"command":"gc a.csv"}' } }, dir), null)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
