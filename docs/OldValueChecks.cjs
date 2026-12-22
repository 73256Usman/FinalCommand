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
test('Only a script that just looks runs again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-old-'))
  try {
    const call = again({ file: 'hours.csv', step: sum('hours.csv', '310') }, dir).choices[0].message.tool_calls[0]
    assert.match(JSON.parse(call.function.arguments).code, /^# hours\.csv was changed after this ran.*\nimport csv\n/)
    assert.equal(again({ file: 'a.csv', step: py('open("a.csv","w").write("x")', '1') }, dir), null)
    assert.equal(again({ file: 'a.csv', step: { name: 'pwsh', args: '{"command":"gc a.csv"}' } }, dir), null)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
