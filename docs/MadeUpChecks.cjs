'use strict'
// Made up values stay made up until a script has really worked them out, and scripts are told when a search or a sheet was read wrongly.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-madeup-')))
process.env.DSH_HOME = path.join(home, 'home')
const work = path.join(home, 'work')
fs.mkdirSync(path.join(work, 'out'), { recursive: true })
fs.mkdirSync(path.join(home, 'home', 'temp'), { recursive: true })
const { annotate, readsBack, stopped } = require('../app/step-notes.cjs')
const check = require('../app/final-check.cjs')
const { runPython } = require('../app/local-tools.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const put = (name, value) => fs.writeFileSync(path.join(work, name), value)
const py = async (code) => runPython({ code, cwd: work, timeoutMs: 60000 })
const ran = (more = {}) => JSON.stringify({ exitCode: 0, stdout: '', stderr: '', ...more })
const chat = (ask, ...steps) => [{ role: 'user', content: ask }, ...steps.flatMap(([name, input, result], i) => [
  { role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name, arguments: JSON.stringify(input) } }] },
  { role: 'tool', tool_call_id: 'c' + i, content: result },
])]

async function main() {
  const ask = 'Read logs/pumps.txt and write out/hours.json with the average hours of each pump.'
  const source = ['read', { file_path: 'logs/pumps.txt' }, 'P1 ran 3 hours\nP1 ran 4 hours\nP2 ran 9 hours']
  const made = '{"P1": 6.25, "P2": 7.75, "P3": 5.35, "P4": 8.15}'
  const typed = ['write', { file_path: 'out/hours.json', content: made }, 'Created file']
  put('out/hours.json', made)
  // Step by step with one turn, the way a real job runs.
  const walk = (steps, words = ask) => { const turn = {}; let said = []; for (let i = 1; i <= steps.length; i++) said = annotate(chat(words, ...steps.slice(0, i)), turn, work); return { turn, last: said.at(-1).content } }
  const first = walk([source, typed])
  assert.match(first.last, /Made up: 6\.25, 7\.75, 5\.35, 8\.15 in hours\.json/)
  assert.doesNotMatch(first.last, /go on\./, 'no way out is offered')
  pass('several made up values in an asked file are named without a way out')
  assert.doesNotMatch(walk([source, typed], 'Read logs/pumps.txt and write out/hours.json with made up sample values in the same form.').last, /Made up:/)
  assert.doesNotMatch(walk([typed]).last, /Made up:/, 'nothing was read, so nothing can be compared')
  assert.doesNotMatch(walk([source, ['write', { file_path: 'out/hours.json', content: '{"P1": 3, "P2": 9}' }, 'Created file']]).last, /Made up:|Not proven/)
  pass('samples, first drafts and values from the source are left alone')

  const open = (turn) => check.notice(chat(ask), work, 'All done.', turn)
  assert.match(open(first.turn), /still open/)
  const code = "import json\nprint(json.load(open('out/hours.json')))\nprint(open('logs/pumps.txt').read())"
  assert.match(open(walk([source, typed, ['run_python', { code }, ran({ stdout: made })]]).turn), /still open/, 'reading it back proves nothing')
  pass('a script that reads made up values back does not prove them')
  const real = "import json\nr = work_out(open('logs/pumps.txt').read())\njson.dump(r, open('out/hours.json', 'w'))"
  assert.equal(open(walk([source, typed, ['run_python', { code: real }, ran({ fileChanges: ['changed out/hours.json'] })]]).turn), '')
  pass('values that a script works out from the source count, printed or not')
  put('fill.py', "import json\njson.dump({'P1': 6.25, 'P2': 7.75, 'P3': 5.35, 'P4': 8.15}, open('out/hours.json', 'w'))\n")
  assert.match(open(walk([source, typed, ['pwsh', { command: 'python fill.py' }, ran({ fileChanges: ['changed out/hours.json'] })]]).turn), /still open/)
  const later = ['run_python', { change: [{ old: 'P1', new: 'P1' }] }, ran({ fileChanges: ['changed out/hours.json'] })]
  assert.match(open(walk([source, typed, ['run_python', { code: "import json\nd = json.load(open('out/hours.json'))\njson.dump(d, open('out/hours.json', 'w'))" }, ran({ exitCode: 1 })], later]).turn), /still open/)
  assert.equal(open(walk([source, typed, ['run_python', { code: real }, ran({ exitCode: 1 })], later]).turn), '')
  pass('a corrected script is judged as a whole')
  pass('typing them into a script file instead changes nothing')

  for (const c of ["json.load(open('out/r.json'))", "p = 'out/r.json'\nd = json.load(open(p))", "pd.read_json('out/r.json')", "Path('out/r.json').read_text()"]) assert.equal(readsBack(c, 'r.json'), true, c)
  for (const c of ["json.dump(x, open('out/r.json', 'w'))", "p = 'out/r.json'\nwith open(p, 'w') as f:\n    f.write(x)", "df.to_csv('out/r.json')", "Path('out/r.json').write_text(x)", "open('out/other_r.json')", 'print(1)']) assert.equal(readsBack(c, 'r.json'), false, c)
  pass('reading a file and writing it are told apart')

  const err = 'Traceback (most recent call last):\r\n  File "a.py", line 4, in <module>\r\n    mean = total[k] / total[k][1]\r\n           ~~~~~~~~~^~~~~~~~~~~\r\nTypeError: unsupported operand type(s)\r\n'
  assert.deepEqual(stopped(ran({ exitCode: 1, stderr: err })), { line: 'mean = total[k] / total[k][1]', why: 'TypeError: unsupported operand type(s)' })
  assert.equal(stopped(ran()), null)
  const same = (file) => walk([source, ['run_python', { file: 'a.py' }, ran({ exitCode: 1, stderr: err })], ['edit', { file_path: file, old_string: 'x = 1', new_string: 'x = 1' }, 'Error: old_string and new_string must differ']]).last
  put('a.py', 'for k in total:\n    mean = total[k] / total[k][1]\n'); put('b.py', 'x = 1\n')
  assert.match(same('a.py'), /last script stopped at this line: mean = total\[k\] \/ total\[k\]\[1\]/)
  assert.doesNotMatch(same('b.py'), /last script stopped/)
  pass('an edit that changes nothing is told which line has to change')

  // Searches that swallow what lies between
  put('notes.txt', Array.from({ length: 20 }, (_, i) => `Machine: M${i}\nHours\nIt ran ${i + 3} hours today\n`).join('\n'))
  const find = async (pattern, flags = 're.S') => (await py(`import re\nprint(len(re.findall(r'${pattern}', open('notes.txt').read(), ${flags})))`))
  let r = await find('Machine: (.+)\\n.*?ran (\\d+) hours')
  assert.match(r.stdout, /^1\s*$/); assert.match(r.stderr, /found only 1 place, but .* finds 20/)
  for (const fine of [['Machine: (.+?)\\n.*?ran (\\d+) hours'], ['Machine: (.+)', '0'], ['Machine: M0(.*)'], ['Machine: ([^\\n]+)\\n.*?ran (\\d+) hours']]) assert.equal((await find(...fine)).stderr.trim(), '', fine[0])
  pass('a greedy pattern that swallows the entries between is named, others are not')

  // Rows of sheets by the names of their columns
  r = await py("import openpyxl, datetime\nw = openpyxl.Workbook(); a = w.active; a.title = 'North'; b = w.create_sheet('South')\nfor x in (['Part', 'Bought', 'Price'], ['pump', datetime.date(2026, 3, 1), 12.5], ['valve', '2026-04-02', 3]): a.append(x)\nfor x in (['List of the south store'], ['Bought', 'Part', 'Price'], ['2026-05-01', 'hose', 7]): b.append(x)\nw.save('stock.xlsx')\nopen('s.csv', 'w').write('Part;Price\\npump;3\\n')")
  assert.equal(r.exitCode, 0, r.stderr)
  r = await py("import json\nfrom read_any import table\nprint(json.dumps([table('stock.xlsx'), table('stock.xlsx', 'south'), table('s.csv')]))")
  const hose = { Bought: '2026-05-01', Part: 'hose', Price: 7 }
  assert.deepEqual(JSON.parse(r.stdout), [[{ Part: 'pump', Bought: '2026-03-01', Price: 12.5 }, { Part: 'valve', Bought: '2026-04-02', Price: 3 }, hose], [hose], [{ Part: 'pump', Price: '3' }]])
  assert.match((await py("from read_any import table\ntable('stock.xlsx', 'East')")).stderr, /no sheet 'East'.*It has: North, South/)
  assert.match((await py("from read_any import parts\nfor r in parts('stock.xlsx'):\n    print(r['Part'])")).stderr, /from read_any import table/)
  assert.match(await require('../app/document-search.cjs').text(path.join(work, 'stock.xlsx')), /table\(path, "North"\)/)
  pass('rows come by column name from every sheet, whatever their order or title')
  // Two columns of one name, and dates or years as names.
  r = await py("import openpyxl, datetime\nw = openpyxl.Workbook(); a = w.active\nfor x in (['Attendance of May', None, None], ['Name', datetime.date(2026, 5, 1), datetime.date(2026, 5, 2)], ['Ann', 'yes', 'no'], ['Bob', 'no', 'sick']): a.append(x)\nb = w.create_sheet('Years')\nfor x in (['Name', 2023, 2024], ['Ann', 'good', 'bad']): b.append(x)\nc = w.create_sheet('Bare')\nfor x in (['Ann', 5], ['Bo', 7]): c.append(x)\nw.save('days.xlsx')\nopen('two.csv', 'w').write('Name,Phone,Phone\\nAnn,111,222\\nBob,333,444\\n')\nimport json\nfrom read_any import table\nprint(json.dumps([table('two.csv'), table('days.xlsx', 'Sheet'), table('days.xlsx', 'Years')]))\ntable('days.xlsx', 'Bare')")
  assert.deepEqual(JSON.parse(r.stdout), [[{ Name: 'Ann', Phone: '111', 'Phone 2': '222' }, { Name: 'Bob', Phone: '333', 'Phone 2': '444' }], [{ Name: 'Ann', '2026-05-01': 'yes', '2026-05-02': 'no' }, { Name: 'Bob', '2026-05-01': 'no', '2026-05-02': 'sick' }], [{ Name: 'Ann', 2023: 'good', 2024: 'bad' }]])
  assert.match(r.stderr, /No row with column names was found/)
  assert.equal((await py("open('three.csv', 'w').write('Name,Phone,Phone,Phone 2\\nAnn,1,2,3\\n')\nfrom read_any import table\nprint(table('three.csv')[0])")).stdout.trim(), "{'Name': 'Ann', 'Phone': '1', 'Phone 3': '2', 'Phone 2': '3'}")
  // The first name is used twice, the first heading is empty or a date: the first person stays a person, and a column of names keeps them.
  r = await py("import openpyxl, datetime, json\nd1, d2 = datetime.date(2026, 5, 1), datetime.date(2026, 5, 2)\nw = openpyxl.Workbook(); a = w.active\nfor x in ([None, d1, d2], ['Ann', 'yes', 'no'], ['Bob', 'no', 'sick']): a.append(x)\nb = w.create_sheet('Days')\nfor x in ([d1, d2], ['yes', 'no'], ['no', 'sick']): b.append(x)\nc = w.create_sheet('Log')\nfor x in ([d1, 'Ann', 'yes'], [d2, 'Bob', 'no']): c.append(x)\nw.save('corner.xlsx')\nopen('first.csv', 'w').write('Phone,Phone,Name\\n111,222,Ann\\n333,444,Bob\\n')\nopen('corner.csv', 'w', encoding='utf-8').write(';2026-05-01;2026-05-02\\nÄnne;ja;nein\\nBob;nein;krank\\n')\nopen('index.csv', 'w').write(',Name,Phone\\n0,Ann,111\\n1,Bob,222\\n')\nfrom read_any import table\nprint(json.dumps([table('first.csv'), table('corner.xlsx', 'Sheet'), table('corner.csv'), table('corner.xlsx', 'Days'), table('index.csv')]))\ntable('corner.xlsx', 'Log')")
  assert.deepEqual(JSON.parse(r.stdout), [[{ Phone: '111', 'Phone 2': '222', Name: 'Ann' }, { Phone: '333', 'Phone 2': '444', Name: 'Bob' }], [{ 'Column 1': 'Ann', '2026-05-01': 'yes', '2026-05-02': 'no' }, { 'Column 1': 'Bob', '2026-05-01': 'no', '2026-05-02': 'sick' }], [{ 'Column 1': 'Änne', '2026-05-01': 'ja', '2026-05-02': 'nein' }, { 'Column 1': 'Bob', '2026-05-01': 'nein', '2026-05-02': 'krank' }], [{ '2026-05-01': 'yes', '2026-05-02': 'no' }, { '2026-05-01': 'no', '2026-05-02': 'sick' }], [{ Name: 'Ann', Phone: '111' }, { Name: 'Bob', Phone: '222' }]])
  assert.match(r.stderr, /No row with column names was found/)
  assert.equal((await py("import openpyxl\nw = openpyxl.Workbook(); a = w.active\nfor x in ([None, 'Q1', 'Q1'], ['Name', 'Plan', 'Actual'], ['Ann', 1, 2]): a.append(x)\nw.save('groups.xlsx')\nfrom read_any import table\nprint(table('groups.xlsx'))")).stdout.trim(), "[{'Name': 'Ann', 'Plan': 1, 'Actual': 2}]", 'names of groups above the real names are no row of names')
  // A title, a line of one word or a row of groups above the names is no row of names, and the names below it are found.
  r = await py("import openpyxl, datetime, json\nd = [datetime.date(2026, 12, n) for n in (1, 2, 3)]\nw = openpyxl.Workbook(); w.remove(w.active)\nfor name, rows in {'title': [[d[0], 'Monatsbericht', 'Team Blau'], ['Name', 'Stunden', 'Satz'], ['Anna', 5, 20]], 'two': [[None, *d], ['Name', 'Di', 'Mi', 'Do'], ['Anna', 5, 3, 8]], 'groups': [['Q1', 'Q1', 'Q2', 'Q2'], ['Plan', 'Actual', 'Plan', 'Actual'], [1, 2, 3, 4]], 'dup': [[d[0], 'Liste', 'Nord'], ['Phone', 'Phone', 'Name'], [111, 222, 'Ann']]}.items():\n    s = w.create_sheet(name)\n    for x in rows: s.append(x)\nw.save('above.xlsx')\nout = [table_ for table_ in []]\nfrom read_any import table\nout = [table('above.xlsx', n) for n in ('title', 'two', 'groups', 'dup')]\nfor name, body in (('banner', 'Team A,Team A,Team A\\nName,Phone,City\\nAnn,111,Berlin\\n'), ('small', ',Punkte\\nAnna,12\\nBen,15\\n'), ('numbered', ',Phone,Phone,Name\\n1,111,222,Ann\\n'), ('blank', ' ,Mo,Di\\nAnna,x,k\\n'), ('weeks', ',Mo,Di,Mo,Di\\nAnna,8,7,8,6\\n'), ('named', ',Column 1\\nAnn,5\\n')):\n    open(name + '.csv', 'w', encoding='utf-8').write(body); out.append(table(name + '.csv'))\nprint(json.dumps(out))")
  assert.deepEqual(JSON.parse(r.stdout), [[{ Name: 'Anna', Stunden: 5, Satz: 20 }], [{ Name: 'Anna', Di: 5, Mi: 3, Do: 8 }], [{ Plan: 1, Actual: 2, 'Plan 2': 3, 'Actual 2': 4 }], [{ Phone: 111, 'Phone 2': 222, Name: 'Ann' }], [{ Name: 'Ann', Phone: '111', City: 'Berlin' }], [{ 'Column 1': 'Anna', Punkte: '12' }, { 'Column 1': 'Ben', Punkte: '15' }], [{ Phone: '111', 'Phone 2': '222', Name: 'Ann' }], [{ 'Column 1': 'Anna', Mo: 'x', Di: 'k' }], [{ 'Column 1': 'Anna', Mo: '8', Di: '7', 'Mo 2': '8', 'Di 2': '6' }], [{ 'Column 1 (2)': 'Ann', 'Column 1': '5' }]], r.stderr.slice(0, 300))
  pass('the real header is used, also with two columns of one name or with dates')
  console.log(`MadeUpChecks: ${n} passed`)
}
main().finally(() => fs.rmSync(home, { recursive: true, force: true })).catch((e) => { console.error(e); process.exit(1) })
