'use strict'
// A new workbook shows its results everywhere, also before Excel ever opened it, and a sum that forgets a cell is noticed.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-sheets-')))
const W = require('../app/sheet-results.cjs'), D = require('../app/defects.cjs')
const python = path.resolve(__dirname, '../runtime/python/python.exe'), at = (f) => path.join(home, f)
const py = (code, ...args) => execFileSync(python, ['-I', '-c', code, ...args], { cwd: home, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
const make = (name, rows) => { fs.writeFileSync(at('in.json'), JSON.stringify(rows)); py('import json,sys,openpyxl\nw=openpyxl.Workbook();s=w.active\nfor r in json.load(open("in.json",encoding="utf8")): s.append(r)\nw.save(sys.argv[1])', name); return at(name) }
const read = (name) => JSON.parse(py('import json,sys,openpyxl\nout=[]\nfor d in (False,True):\n  w=openpyxl.load_workbook(sys.argv[1],data_only=d);out.append({s.title:[[c.value for c in r] for r in s.iter_rows()] for s in w})\nw=openpyxl.load_workbook(sys.argv[1]);out.append([w.worksheets[0]["A1"].font.bold,w.worksheets[0].column_dimensions["A"].width])\nprint(json.dumps(out,default=str))', name))
const pass = (name) => console.log('PASS ' + name)
async function main() {
  py(`import openpyxl
from openpyxl.styles import Font
w=openpyxl.Workbook();s=w.active;s.title="Übersicht & mehr"
for r in [["Kunde","Netto","Steuer","Brutto","Hinweis"],["Müller & Söhne",100,"=B2*0.19","=B2+C2",'=IF(D2>110,"hoch","niedrig")'],["Çelik <GmbH>",50,"=B3*0.19","=B3+C3",'=IF(D3>110,"hoch","niedrig")'],["Total","=SUM(B2:B3)","=SUM(C2:C3)","=SUM(D2:D3)","=D4>100"]]: s.append(r)
s["A1"].font=Font(bold=True);s.column_dimensions["A"].width=31
t=w.create_sheet("Zwei");t["A1"]="='Übersicht & mehr'!D4*2";t["A2"]="=1/0";t["A3"]="=NOTAFUNCTION(1)"
w.save("a.xlsx")`)
  const before = read('a.xlsx')
  assert.equal(await W.fill(at('a.xlsx')), 12)
  const [formulas, values, look] = read('a.xlsx')
  assert.deepEqual(formulas, before[0]); assert.deepEqual(look, [true, 31])
  assert.deepEqual(values['Übersicht & mehr'].map((r) => r.slice(1).map((v) => (typeof v === 'number' ? +v.toFixed(4) : v))), [['Netto', 'Steuer', 'Brutto', 'Hinweis'], [100, 19, 119, 'hoch'], [50, 9.5, 59.5, 'niedrig'], [150, 28.5, 178.5, true]])
  assert.deepEqual(values.Zwei.flat(), [357, '#DIV/0!', null])
  assert.match(D.defects(at('a.xlsx')).join(), /shows an error: A2 on the sheet "Zwei" \(#DIV\/0!\)/)
  pass('results stand beside the formulas, with text, true and false, other sheets and names in any language')
  assert.equal(await W.fill(at('a.xlsx')), 0)
  py('import openpyxl\nw=openpyxl.load_workbook("a.xlsx");w.active["B2"]=200;w.save("a.xlsx")')
  assert.ok((await W.fill(at('a.xlsx'))) > 0); assert.equal(read('a.xlsx')[1]['Übersicht & mehr'][3][1], 250)
  fs.writeFileSync(at('no.xlsx'), 'not a workbook'); assert.equal(await W.fill(at('no.xlsx')), 0); assert.equal(fs.readFileSync(at('no.xlsx'), 'utf8'), 'not a workbook')
  pass('a changed workbook is worked out again, a broken one stays as it is')
  const step = [{ role: 'user', content: 'make it' }, { role: 'assistant', tool_calls: [{ id: '1', function: { name: 'doc_analytics', arguments: '{"action":"build_spreadsheet"}' } }] }, { role: 'tool', tool_call_id: '1', content: JSON.stringify({ created: make('step.xlsx', [['a', 'b'], [2, '=A2*4']]) }) }]
  await W.settle(step, home); assert.equal(read('step.xlsx')[1].Sheet[1][1], 8)
  await W.settle([...step.slice(0, 2), { ...step[2], content: JSON.stringify({ created: path.join(home, '..', 'elsewhere.xlsx') }) }], home)
  pass('the results are there before the next step, only in the open project')
  const wrong = [
    [/E2 is =SUM\(B2:C2\) without D2 \("Transport"\)/, [['Month', 'Rent', 'Food', 'Transport', 'Total'], ['Jan', 900, 350, 80, '=SUM(B2:C2)']]],
    [/B6 is =SUM\(B2:B4\) without B5/, [['Item', 'Cost'], ['a', 1], ['b', 2], ['c', 3], ['d', 4], ['Total', '=SUM(B2:B4)']]],
    [/adds up only empty cells: C4 \(=SUM\(D2:D3\)\)\. The right formula is: C4 =SUM\(C2:C3\)/, [['Order', 'Date', 'Amount'], ['101', '2026-06-01', 120.5], ['102', '2026-06-03', 80], ['', '', '=SUM(D2:D3)']]],
    [/adds up only empty cells: B4 \(=SUM\(B5:B9\)\)\. The right formula is: B4 =SUM\(B2:B3\)/, [['Item', 'Cost'], ['a', 1], ['b', 2], ['Total', '=SUM(B5:B9)']]],
    [/adds up itself: B4 \(=SUM\(B2:B4\)\)\. The right formula is: B4 =SUM\(B2:B3\)/, [['Item', 'Cost'], ['a', 1], ['b', 2], ['Total', '=SUM(B2:B4)']]],
  ]
  for (const [i, [re, rows]] of wrong.entries()) assert.match(D.defects(make(`w${i}.xlsx`, rows)).join(), re)
  const right = [
    [['Month', 'Rent', 'Food', 'Total'], ['Jan', 900, 350, '=SUM(B2:C2)'], ['Feb', 900, 350, '=SUM(B3:C3)'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)']],
    [['Item', 'Jan', 'Feb', 'Q1', 'Apr', 'May', 'Q2', 'Year'], ['a', 1, 2, '=SUM(B2:C2)', 3, 4, '=SUM(E2:F2)', '=D2+G2']],
    [['Item', 'Cost'], ['a', 1], ['b', 2], ['Subtotal', '=SUM(B2:B3)'], ['c', 3], ['d', 4], ['Subtotal', '=SUM(B5:B6)'], ['All', '=B4+B7']],
    [['Student', 'Test 1', 'Test 2', 'Average', 'Points'], ['Ann', 7, 9, '=AVERAGE(B2:C2)', '=SUM(B2:C2)']],
    [['Item', 'Cost', 'Note'], ['a', 1, 'x'], ['b', 2, ''], ['Average', '=AVERAGE(B2:B3)', ''], ['Total', '=SUM(B2:B3)', '']],
    [['Year', 'North', 'South', 'Both'], [2025, 4, 5, '=SUM(B2:C2)'], [2026, 6, 7, '=SUM(B3:C3)']],
  ]
  for (const [i, rows] of right.entries()) assert.deepEqual(D.defects(make(`r${i}.xlsx`, rows)).filter((x) => /formula/.test(x)), [], JSON.stringify(rows[0]))
  pass('forgotten neighbours, empty sums and circles are named, quarters, subtotals and averages are not')
  // The words instead of counted cells, in every layout a person asks for.
  const { settle } = require('../app/sheet-sums.cjs'), { docAnalytics } = require('../app/pro-workbench.cjs')
  const words = (headers, rows) => { const o = settle([{ name: 'S', headers, rows }]); assert.deepEqual(o.fixed, []); assert.deepEqual(o.lost, []); return o.sheets[0].rows.map((r) => r.filter((v) => /^=/.test(String(v)))).filter((r) => r.length) }
  assert.deepEqual(words(['Month', 'Rent', 'Food', 'Transport', 'Total'], [['Jan', 9, 3, 1, '=SUM(LEFT)'], ['Feb', 9, 3, 1, '=sum(left)'], ['Total', '=SUM(ABOVE)', '=SUM(ABOVE)', '=SUM(ABOVE)', '=SUM(ABOVE)']]), [['=SUM(B2:D2)'], ['=SUM(B3:D3)'], ['=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)', '=SUM(E2:E3)']])
  assert.deepEqual(words(['Month', 'What', 'Amount'], [['Jan', 'Rent', 9], ['Jan', 'Food', 3], ['Jan total', '', '=SUM(ABOVE)'], ['Feb', 'Rent', 9], ['Feb', 'Food', 3], ['Feb total', '', '=SUM(ABOVE)'], ['Grand total', '', '=SUM(ABOVE)'], ['Average', '', '=AVERAGE(ABOVE)']]), [['=SUM(C2:C3)'], ['=SUM(C5:C6)'], ['=SUM(C2:C3,C5:C6)'], ['=AVERAGE(C2:C3,C5:C6)']])
  assert.deepEqual(words(['Posten', 'Betrag'], [['Miete', 9], ['Essen', 3], ['Gesamt', '=SUM(ABOVE)'], ['mit Steuer', '=SUM(ABOVE)*1.19']])[0], ['=SUM(B2:B3)'])
  assert.deepEqual(words([], [['Item', 'Cost'], ['a', 1], ['b', 2], ['', ''], ['Total', '=SUM(ABOVE)']]), [['=SUM(B2:B3)']])
  assert.match(settle([{ name: 'S', headers: ['a', 'b'], rows: [['x', 'y'], ['Total', '=SUM(ABOVE)']] }]).lost[0], /B3/)
  pass('=SUM(ABOVE) and =SUM(LEFT) become the right cells, with groups, a grand total, averages and other languages')
  // What a small model really sent: every total points at the column with the words.
  const rows = [], months = ['January', 'February', 'March', 'April', 'May', 'June']
  months.forEach((m, i) => rows.push([m, 'Rent', 900], [m, 'Food', 350], [m, 'Transport', 80], [m, 'Total', `=SUM(B${2 + i * 3}:B${4 + i * 3})`]))
  rows.push(['Grand Total', '', '=SUM(B2:B17)'])
  const made = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'made.xlsx', sheets: JSON.stringify([{ name: 'Budget', headers: ['Month', 'Category', 'Amount'], rows }]) }, home)
  assert.match(made.corrected, /C5 =SUM\(C2:C4\)/)
  await W.fill(at('made.xlsx')); const shown = read('made.xlsx')[1].Budget
  assert.deepEqual(shown.filter((r) => /Total/.test(r[1])).map((r) => r[2]), Array(6).fill(1330)); assert.equal(shown.at(-1)[2], 7980)
  assert.deepEqual(D.defects(at('made.xlsx')), [])
  // Every sheet is written, and what a new file no longer holds is named.
  // The app read "Ausfl&#252;ge" and "&#8364;" in its own workbooks and told the person that the Ausflüge are missing.
  const trip = 'Erstelle urlaub.xlsx: Flug 420, Hotel 610, Essen 280, Ausflüge 150', german = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'urlaub.xlsx', sheets: [{ name: 'Übersicht', headers: ['Position', 'Kosten (€)'], rows: [['Flug', 420], ['Hotel', 610], ['Essen', 280], ['Ausflüge', 150], ['Summe 😀 & mehr', '=SUM(ABOVE)']] }] }, home, undefined, { ask: trip })
  assert.match(german.nowHolds, /Kosten \(€\)[^]*Ausflüge \| 150[^]*Summe 😀 & mehr/); assert.doesNotMatch(JSON.stringify(german), /&#|&amp;/)
  assert.deepEqual([D.grids(at('urlaub.xlsx'))[0].name, require('../app/given.cjs').person(D.grids(at('urlaub.xlsx')), trip)], ['Übersicht', ''])
  assert.match(require('../app/step-notes.cjs').content(at('urlaub.xlsx'), 'urlaub.xlsx'), /Ausflüge/)
  pass('umlauts, the euro sign and emojis of a workbook are read as such')
  const many = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'many.xlsx', sheets: Array.from({ length: 25 }, (_, i) => ({ name: 'Client ' + (i + 1) + (i === 24 ? ' with a very long name indeed' : ''), rows: [[i]] })) }, home)
  assert.equal(Object.keys(read('many.xlsx')[0]).length, 25); assert.deepEqual(many.sheets, Object.keys(read('many.xlsx')[0]))
  const fewer = await docAnalytics({ action: 'build_spreadsheet', path: 'many.xlsx', sheets: [{ name: 'Client 1', rows: [[1]] }, { name: 'Auto', rows: [[2]] }] }, home)
  assert.equal(fewer.oldSheetsGone.length, 24); assert.ok(fewer.oldSheetsGone.includes('Client 2')); assert.match(fewer.replaced, /many\.xlsx was there before/)
  const slid = settle([{ name: 'S', headers: ['Month', 'What', 'Amount'], rows: months.slice(0, 2).flatMap((m, i) => [[m, 'Rent', 9], [m, 'Food', 3], [m, 'Total', `=SUM(C${2 + i * 2}:C${3 + i * 2})`]]) }])
  assert.deepEqual(slid.sheets[0].rows.map((r) => r[2]), [9, 3, '=SUM(C2:C3)', 9, 3, '=SUM(C5:C6)'])
  for (const r of right) assert.deepEqual(settle([{ name: 'S', headers: r[0], rows: r.slice(1) }]).fixed, [])
  const plain = [{ name: 'A', headers: ['x', 'y'], rows: [['Net', 5], ['Tax', '=B2*0.2'], ['Gross', '=B2+B3'], ['Rate', '=B3/B2']] }]
  assert.deepEqual(settle(plain).sheets[0].rows, plain[0].rows)
  // A shop called Total and a column that looks back a month are no mistakes. A typed subtotal and a forgotten heading still count.
  const fixed = (headers, rows) => settle([{ name: 'S', headers, rows }]).fixed.map((x) => x.replace(/ \(it was.*/, '')).join('; ')
  for (const [rows, want] of [
    [[['Rent', 900], ['Total Wine & More', 45.5], ['Food', 300], ['Total', '=SUM(B2:B4)']], ''], [[['Shell', 50], ['Total', 60], ['Jet', 45], ['Sum', '=SUM(B2:B4)']], ''], [[['Shell', 50], ["Average Joe's Gym", 60], ['Jet', 45], ['Total', '=SUM(B2:B4)']], ''],
    [[['a', 1], ['b', 2], ['Subtotal', 3], ['c', 4], ['Total', '=SUM(B2:B5)']], 'B6 =SUM(B4:B5)'], [[['a', 1], ['b', 2], ['Total food', 3], ['c', 4], ['d', 4], ['Grand total', '=SUM(B2:B6)']], 'B7 =SUM(B2:B3,B5:B6)'], [[['a', '=1+1'], ['b', 2], ['Total food', 4], ['c', 4], ['d', 4], ['Grand total', '=SUM(B2:B6)']], 'B7 =SUM(B2:B3,B5:B6)'],
    [[['a', 900], ['Total rent', 900], ['b', 5], ['Total food', 5], ['Grand total', '=SUM(B2:B5)']], 'B6 =SUM(B2,B4)'], [[['Shell', 50], ['Total', 50], ['Sum', '=SUM(B2:B3)']], ''],
  ]) assert.equal(fixed(['Where', 'Amount'], rows), want, JSON.stringify(rows))
  // Nor is the model told that such a shop is a wrong total. A total that is miscounted is still named.
  const { typed: told } = require('../app/sheet-sums.cjs'), shops = (end, shop = 'Total Wine & More', much = 45.5) => told([{ name: 'S', headers: ['Where', 'Amount'], rows: [['Rent', 900], ['Food', 300], [shop, much], ['Gas', 60], ...end] }])
  for (const end of [[['Total', '=SUM(B2:B5)']], [['Total', 1305.5]], [['Total', '=SUM(ABOVE)']]]) for (const shop of ['Total Wine & More', 'Total']) assert.equal(shops(end, shop), '', JSON.stringify([shop, end]))
  assert.match(shops([['Grand total', '=SUM(B2:B5)']], 'Total food', 1100), /B4 holds 1100/); assert.match(shops([], 'Total', 1100), /B4 holds 1100/); assert.match(shops([['Grand total', 1260]], 'Total', 45.5), /B4 holds 45\.5/)
  assert.deepEqual(words(['Where', 'Amount'], [['Shell', 50], ['Total', 60], ['Jet', 45], ['Sum', '=SUM(ABOVE)']]).flat(), ['=SUM(B2:B4)']); assert.deepEqual(words(['Who', 'Points'], [['a', 1], ['b', 2], ['Average', 1.5], ['Total', '=SUM(ABOVE)']]).flat(), ['=SUM(B2:B3)'])
  const months3 = (a, b, c) => [['Jan', 2000, 1500, a], ['Feb', 2100, 1900, b], ['Mar', 2000, 1700, c]], back = ['Month', 'Income', 'Expenses', 'Left from last month']
  assert.equal(fixed(back, months3(0, '=B2-C2', '=B3-C3')), ''); assert.equal(fixed(back, months3('', '=B2-C2', '=B3-C3')), ''); assert.equal(fixed(back, months3('=B1-C1', '=B2-C2', '=B3-C3')), 'D2 =B2-C2; D3 =B3-C3; D4 =B4-C4')
  pass('totals of a new workbook that point at the wrong cells are put right, all other formulas stay as they are')
  // The person never named the file. A fault that stays is asked about once and is said at the end.
  const { annotate } = require('../app/step-notes.cjs'), check = require('../app/final-check.cjs')
  const job = (rows, code) => { fs.rmSync(at('mine.xlsx'), { force: true }); make('mine.xlsx', rows); return [{ role: 'user', content: 'Make me a budget spreadsheet with totals' }, { role: 'assistant', tool_calls: [{ id: 'j', type: 'function', function: { name: 'run_python', arguments: JSON.stringify({ code }) } }] }, { role: 'tool', tool_call_id: 'j', content: JSON.stringify({ exitCode: 0, stdout: 'Done', fileChanges: ['created mine.xlsx (sheet "Sheet", 4 rows: Item | Cost)'] }) }] }
  let turn = { ids: new Set(['x']), at: Date.now() }, ms = job([['Item', 'Cost'], ['a', 1], ['b', 2], ['Total', '=SUM(A2:A3)']], 'print(1)')
  assert.match(annotate(ms, turn, home).at(-1).content, /B4 =SUM\(B2:B3\)/)
  assert.match(check.question(ms, home, turn, 'All done.'), /mine\.xlsx has a cell where the formula adds up only empty cells/)
  assert.match(check.notice(ms, home, 'The spreadsheet is ready.', turn), /still open:\*\* mine\.xlsx has a cell/)
  // The person reads what is wrong. How to repair it is meant for the model.
  assert.doesNotMatch(check.notice(ms, home, 'The spreadsheet is ready.', turn), /The right formula|run_python|Put |Add /)
  turn = { ids: new Set(['x']), at: Date.now() }; ms = job([['Item', 'Cost'], ['a', 1], ['b', 2], ['Total', '=SUM(B2:B3)']], 'print(2)')
  await W.fill(at('mine.xlsx')); assert.doesNotMatch(annotate(ms, turn, home).at(-1).content, /Look at/); assert.equal(check.notice(ms, home, 'The spreadsheet is ready.', turn), '')
  pass('a fault in a file that the request never named is not covered by a cheerful answer')
  // Totals that a request wants and the model leaves out.
  const wish = require('../app/wish.cjs'), add = (ask, headers, rows) => settle([{ name: 'S', headers, rows }], wish.totals(ask)).added
  assert.deepEqual(add('my hours this week, i get 18 an hour, with totals', ['Day', 'Hours', 'Hourly Rate', 'Total'], [['Mon', 7.5, 18, '=B2*C2'], ['Tue', 8, 18, '=B3*C3']]), ['row 4, Total | =SUM(B2:B3) | =SUM(D2:D3)'])
  assert.deepEqual(add('Totals per person and per season', ['Person', 'Spring', 'Autumn', 'Total'], [['Anna', 45, 45, 90], ['Ben', 45, 0, 45]]), ['row 4, Total | =SUM(B2:B3) | =SUM(C2:C3) | =SUM(D2:D3)'])
  for (const [ask, headers, rows] of [
    ['the total per month please', ['Month', 'Total'], [['Jan', 5], ['Feb', 6]]],
    ['a price list', ['Item', 'Cost'], [['a', 5], ['b', 6]]],
    ['a list with totals', ['Item', 'Price', 'Year'], [['a', 5, 2026], ['b', 6, 2027]]],
    ['a list with totals', ['Item', 'Cost'], [['a', 5], ['b', 6], ['Total', 11]]],
    ['a list without totals', ['Item', 'Cost'], [['a', 5], ['b', 6]]],
    ['contacts with totals', ['Name', 'Phone'], [['a', 5551], ['b', 5552]]],
  ]) assert.deepEqual(add(ask, headers, rows), [], ask)
  const bill = settle([{ name: 'Invoice', headers: ['What', 'Quantity', 'Rate', 'Amount'], rows: [['Design', 3, 60, '=B2*C2'], ['Print', 2, 45, '=B3*C3'], ['Flyers', 500, 0.12, '=B4*C4'], ['', '', '', '=SUM(D2:D4)'], ['Subtotal', '', '', 'D5'], ['Tax (19%)', '', '', '=D5*0.19'], ['Total', '', '', '=D5+E5']] }])
  assert.deepEqual(bill.sheets[0].rows.slice(4).map((r) => r[3]), ['=D5', '=D5*0.19', '=SUM(D6:D7)'])
  assert.deepEqual(words(['What', 'Amount'], [['a', 5], ['b', 6], ['Subtotal', '=SUM(ABOVE)'], ['Tax', '=B4*0.2'], ['Total', '=SUM(ABOVE)']]).flat(), ['=SUM(B2:B3)', '=B4*0.2', '=SUM(B4:B5)'])
  for (const x of ['=IF(C2="",0,B2)', '=B2*0.2', "='Other'!A9*2", '=B2+SUM(B2:B3)', '=ROUND(B2*1.19,2)', '=LOG10(B2)']) assert.deepEqual(settle([{ name: 'S', headers: ['a', 'b', 'c', 'd'], rows: [['x', 1, '', x], ['y', 2, '', 5]] }]).fixed, [], x)
  assert.match(D.defects(make('hollow.xlsx', [['Item', 'Cost', 'Fee'], ['a', 1, '=B2+D2'], ['b', 2, 3]])).join(), /holds no number \(D2\)/)
  pass('totals that were asked for are added, an invoice adds up, and formulas do not reach into nothing')
  fs.writeFileSync(at('orders.csv'), 'date,product,pieces,price\n2026-10-02,Lamp,3,40\n2026-10-09,Chair,2,85\n2026-11-03,Chair,4,85\n'); await new Promise((r) => setTimeout(r, 60))
  const given = { fresh: true, folder: home, asked: 'the total per month' }
  assert.match(D.defects(make('months.xlsx', [['Month', 'Total Revenue'], ['Oct', 125], ['Nov', 85]]), given).join(), /price × pieces, together 630/)
  assert.deepEqual(D.defects(make('months2.xlsx', [['Month', 'Total Revenue'], ['Oct', 290], ['Nov', 340]]), given), [])
  assert.deepEqual(D.defects(make('months3.xlsx', [['Product', 'Price'], ['Lamp', 40], ['Chair', 85], ['Chair', 85]]), given), [])
  assert.match(D.defects(make('months4.xlsx', [['Month', 'Total Pieces', 'Total Amount'], ['Oct', 3, 40], ['Nov', 2, 85], ['TOTAL', 9, 210]]), given).join(), /add up to 125.*price × pieces/)
  assert.match(D.defects(make('money.xlsx', [['Item', 'Amount'], ['a', '$36.00'], ['b', '$20.00']]), {}).join(), /money as text in B2, B3/)
  assert.deepEqual(D.defects(make('money2.xlsx', [['Item', 'Note'], ['a', 'costs $36.00'], ['b', 20]]), {}), [])
  pass('the price of one piece is not taken for the amount, and money is no text')
  // An empty amount column, and a second call that means to add rows.
  const fill = (headers, rows, ask = '') => settle([{ name: 'S', headers, rows }], wish.totals(ask)).sheets[0].rows
  assert.deepEqual(fill(['Day', 'Hours', 'Rate ($)', 'Pay ($)'], [['Mon', 7.5, 18], ['Tue', 8, 18]], 'with totals'), [['Mon', 7.5, 18, '=B2*C2'], ['Tue', 8, 18, '=B3*C3'], ['Total', '=SUM(B2:B3)', '', '=SUM(D2:D3)']])
  assert.deepEqual(fill(['What', 'Quantity', 'Unit Price', 'Amount'], [['a', 3, 60], ['b', 2, 45], ['Total']]), [['a', 3, 60, '=B2*C2'], ['b', 2, 45, '=B3*C3'], ['Total', '', '', '=SUM(D2:D3)']])
  assert.deepEqual(fill(['What', 'Quantity', 'Unit Price', 'Amount'], [['a', 3, 60], ['b', 2, 45], ['Subtotal', '', '', '=SUM(D2:D3)'], ['Tax', '', '', '=D4*0.19'], ['Total', '', '', '=D4+D5']]).map((r) => r[3]), ['=B2*C2', '=B3*C3', '=SUM(D2:D3)', '=D4*0.19', '=D4+D5'])
  assert.deepEqual(fill(['Month', 'Rent', 'Food', 'Total'], [['Jan', 900, 350], ['Feb', 900, 350], ['TOTAL', '=SUM(ABOVE)', '=SUM(ABOVE)']]).map((r) => r[3]), ['=SUM(B2:C2)', '=SUM(B3:C3)', '=SUM(B4:C4)'])
  assert.deepEqual(fill(['Month', 'Year', 'Rent', 'Total'], [['Jan', 2026, 350], ['Feb', 2026, 350]]), [['Jan', 2026, 350], ['Feb', 2026, 350]])
  assert.match(D.defects(make('open.xlsx', [['What', 'Quantity', 'Unit Price', 'Amount'], ['a', 3, 60], ['b', 2, 45], ['Total', null, null, 270]]), { fresh: true }).join(), /empty column "Amount".*D2 =B2\*C2, D3 =B3\*C3/)
  for (const [h, r] of [[['What', 'Quantity', 'Price', 'Note'], [['a', 3, 60]]], [['What', 'Quantity', 'Price', 'Amount'], [['a', 3, 60, 100], ['b', 2, 5]]], [['What', 'Price', 'Total'], [['a', 3]]], [['What', 'Quantity', 'Price', 'Tax Amount'], [['a', 3, 60]]]]) assert.deepEqual(fill(h, r), r)
  const again = require('../app/sheet-again.cjs'), club = make('club.xlsx', [['x', 'y'], ['a', 1]]), H = ['Member', 'Spring', 'Autumn', 'Total'], three = [['Anna', 45, 45, '=SUM(B2:C2)'], ['Ben', 45, 0, '=SUM(B3:C3)'], ['Cleo', 30, 30, '=SUM(B4:C4)']]
  again.keep(club, [{ name: 'S', headers: H, rows: three }])
  assert.deepEqual(again.merge(club, [{ name: 'S', headers: H, rows: [['Dan', 0, 45, '=SUM(B5:C5)']] }]).sheets[0].rows.map((r) => r[0]), ['Anna', 'Ben', 'Cleo', 'Dan'])
  const rest = [{ name: 'S', headers: ['Category', 'Amount'], rows: [['Costs', 38], ['Profit', '=SUM(D2:D4)-B5']] }]
  assert.match(again.merge(club, rest).error, /would be gone[\s\S]*Anna/); assert.equal(again.merge(club, rest).sheets, rest)
  for (const rows of [[['Eva', 1, 2, 3]], [['Anna', 45, 45, 90], ['Dan', 0, 45, 45]], [['Eva', 1, 2, '=SUM(B2:C2)']]]) assert.equal(again.merge(club, [{ name: 'S', headers: H, rows }]).sheets[0].rows, rows)
  // The tool answers with what the file holds now, results included.
  const built = await require('../app/pro-workbench.cjs').docAnalytics({ action: 'build_spreadsheet', outputPath: 'bake.xlsx', sheets: [{ name: 'Bake', headers: ['Item', 'Sold', 'Price', 'Total Revenue'], rows: [['Muffins', 24, 2.5], ['Cookies', 30, 1.2], ['Left', '', '', '=SUM(D2:D3)-38']] }] }, home, undefined, {})
  assert.match(built.nowHolds, /row 2: Muffins \| 24 \| 2\.5 \| 60 \(=B2\*C2\)[\s\S]*row 4: Left \|  \|  \| 58 \(=SUM\(D2:D3\)-38\)/)
  assert.match(require('../app/sheet-results.cjs').worked(path.join(home, 'bake.xlsx')), /D4 is 58 \(=SUM\(D2:D3\)-38\)$/)
  const S2 = require('../app/sheet-sums.cjs'), blocks = S2.settle([{ name: 'B', headers: ['Month', 'Item', 'Amount'], rows: ['May', 'June'].flatMap((m) => [[m, 'Rent', 900], [m, 'Food', 350]]) }], 'all').sheets[0].rows
  assert.deepEqual(blocks.slice(4), [['Total', '', '=SUM(C2:C5)'], ['Total May', '', '=SUM(C2:C3)'], ['Total June', '', '=SUM(C4:C5)']])
  assert.ok(!S2.settle([{ headers: ['Item', 'Sold', 'Price', 'Revenue', 'Cost'], rows: [['A', 2, 3, '=B2*C2', ''], ['B', 4, 5, '=B3*C3', '']] }], '').added.length, 'an empty cost column is no second revenue')
  pass('an empty amount column is filled, and rows from before are not lost by a second call')
  // A question that the request already answers.
  const kinds = require('../app/wanted-kind.cjs'), q = (question, ...labels) => [{ question, options: labels.map((label) => ({ label })) }]
  for (const a of ['Excel sheet for our trip please, 4 people: hotel 620, train 188', 'Word document about bees please', 'please a budget spreadsheet for January', 'invoice pdf please', 'compare two phone plans in a spreadsheet for 50 and 100 minutes: plan A is 15, B is 29', 'please put these addresses into an excel table: Ana, Main St 5', 'list the planets as a pdf']) assert.equal(kinds.wanted(a).length, 1, a)
  for (const a of ['excel file is broken, please help', 'please open the excel file', 'spreadsheet for the club: what does column B mean?', 'please summarize this pdf', 'Excel tips please', 'compare these two in the spreadsheet', 'how do I compare two columns in a spreadsheet?', 'list the pages in the pdf', 'the presentation from monday please']) assert.equal(kinds.wanted(a).length, 0, a)
  const want = { kinds: ['.xlsx'] }
  for (const x of [q('Would you like me to create an Excel file with these costs?', 'Create Excel file', 'Just show the numbers'), q('Should I save it as a file?', 'Yes, create the file', 'No')]) assert.ok(wish.answered(x, want) && !wish.answered(x, { kinds: [] }), x[0].question)
  assert.ok(wish.answered(q('A new sheet, or add it to an existing file?', 'Create new Excel sheet', 'Add to orders.csv', 'Add to budget.xlsx'), want) && !wish.answered(q('Where to?', 'Create new Excel sheet', 'Add to orders.csv'), { ...want, files: true }))
  assert.ok(wish.answered(q('Would you like this as an Excel file or CSV?', 'Excel File (.xlsx)', 'CSV File'), want) && !wish.answered(q('Which one?', 'Word', 'PDF'), want))
  for (const x of [q('Which currency should the file use?', 'Euro', 'Dollar'), q('What should the sheet hold?', 'Only the totals', 'Every day'), q('Two files have this name. Which one?', 'Create a new file', 'Replace the old file'), q('How should it be saved?', 'Create one file', 'Create one file per month')]) assert.ok(!wish.answered(x, want), x[0].question)
  pass('"Excel sheet for our trip please" is a clear wish, and nobody is asked again whether to make it')
  const grid = (rows) => [{ name: '', rows: new Map(rows.map((r, i) => [i + 1, new Map(r.map((v, c) => [c + 1, { v: String(v) }]))])) }]
  const orders = [['date', 'customer', 'total'], ['2026-10-02', 'Bell', 120], ['2026-10-09', 'Kaya', 170], ['46329', 'Bell', 340], ['2026-11-20', 'Moss', 200]], group = require('../app/per-group.cjs').missing
  assert.match(group(grid(orders), 'the amount of each order and the total per month at the end'), /2026-10 is 290, 2026-11 is 540/)
  assert.match(group(grid(orders), 'sales by customer'), /Bell is 460/)
  assert.equal(group(grid([...orders, ['October', '', 290], ['November', '', 540]]), 'the total per month'), '')
  assert.equal(group(grid(orders), 'put the orders into excel'), '')
  // 225: "analyze sales performance by week, month, and year" over columns such as "Week to Date Sales $". Each amount in such a column was taken for a week of its own.
  const weekly = [['Store', 'Week to Date Sales Quantity', 'Week to Date Sales $'], ['Store 1', 84, 3914.63], ['Store 1', 84, 1682.43], ['Store 2', 62, 2459.33], ['Store 2', 24, 4740.71]]
  assert.equal(group(grid(weekly), 'We want to analyze sales performance by week, month, and year.'), '')
  assert.match(group(grid([['Week', 'Sales'], ['W1', 5], ['W1', 7], ['W2', 9]]), 'sales by week'), /W1 is 12/)
  // All sums per brand were there, and the unit cost per brand was demanded too. The small model wrote it over a right column. "By store for each brand" is one row for each of both.
  const ware = [['Store', 'Brand', 'Last Year Sales $', 'Sales $', 'Unit Cost'], ['S1', 'Lan', 10, 100, 3], ['S1', 'Lan', 20, 150, 4], ['S1', 'Dio', 30, 70, 5], ['S2', 'Lan', 40, 80, 3], ['S2', 'Dio', 50, 60, 5]]
  const brands = [['Brand', 'Sales $'], ['Lan', 330], ['Dio', 130], ['Grand Total', 460]], stores = [['Store', 'Brand', 'Sales $'], ['S1', 'Lan', 250], ['', 'Dio', 70], ['S2', 'Lan', 80], ['S2', 'Dio', 60], ['Grand Total', '', 460]], tabs = (...s) => s.flatMap(grid)
  const both = 'Only show the sales totals by brand. The second tab should total the sales by store for each brand.'
  assert.equal(group(tabs(ware, brands, stores), both), '')
  assert.match(group(tabs(ware, stores), both), /per brand .*, Sales \$ gives: Lan is 330, Dio is 130\./)
  assert.match(group(tabs(ware, brands), both), /per store .* S1 is 320, S2 is 140\./)
  assert.match(group(tabs(ware, brands, stores), 'sales by brand and sales by store'), /per store/)
  assert.match(group(tabs(ware, brands, stores), 'total sales per brand and per store'), /^$/)
  // The same with the headings of the real job: "Week to Date Sales $" is no week, and a cost per unit is never added up.
  const shop = [['Store Number', 'Brand Name', 'Week to Date Sales $', 'Year to Date Sales $', 'Unit Cost', 'Retail Price'], ['Store 1', 'Alder', 103.5, 7029.75, 11.5, 31], ['Store 1', 'Alder', 204, 14030.5, 23.25, 47], ['Store 1', 'Birch', 304.5, 21031.25, 8.75, 19.5], ['Store 2', 'Alder', 505.5, 35032.75, 11.5, 31], ['Store 2', 'Birch', 706.5, 49034.25, 8.75, 19.5], ['Store 2', 'Birch', 807, 56035, 40, 88]]
  const byBrand = [['Brand', 'WTD Sales $', 'YTD Sales $'], ['Alder', 813, 56093], ['Birch', 1818, 126100.5], ['Grand Total', 2631, 182193.5]], byStore = [['Store', 'Brand Name', 'WTD Total Sales $', 'YTD Total Sales $'], ['Store 1', 'Alder', 307.5, 21060.25], ['Store 1', 'Birch', 304.5, 21031.25], ['Store 2', 'Alder', 505.5, 35032.75], ['Store 2', 'Birch', 1513.5, 105069.25], ['Grand Total', '', 2631, 182193.5]]
  assert.equal(group(tabs(byBrand, shop, byStore), both), '')
  assert.match(group(tabs(shop), both), /^does not show the total per brand .* Year to Date Sales \$ gives: Alder is 56093, Birch is 126100\.5\./)
  const money = path.join(home, 'money.xlsx'), script = path.join(home, 'money.py')
  fs.writeFileSync(script, `import sys\nsys.path.insert(0, r"${path.join(__dirname, '../runtime/python')}")\nimport fc_files\nfc_files.ready()\nimport openpyxl\nb = openpyxl.Workbook()\nfor r in [["Ana", 200], ["TOTAL", "$1,475.00"], ["Note", "$5 off"]]: b.active.append(r)\nb.save(r"${money}")\nprint([c.value for c in openpyxl.load_workbook(r"${money}").active["B"]])\n`)
  assert.equal(require('node:child_process').execFileSync(path.join(__dirname, '../runtime/python/python.exe'), ['-I', '-B', script], { encoding: 'utf8' }).trim(), "[200, 1475, '$5 off']")
  const answered = require('../app/plain-results.cjs').view([{ role: 'assistant', tool_calls: [{ id: '1', function: { arguments: '{"questions":[{"id":"trip"}]}' } }] }, { role: 'tool', tool_call_id: '1', content: 'Error: The answer to this question is: "Create a file". That stands in the request, so nobody was asked again.' }])[1]
  assert.deepEqual(JSON.parse(answered.content), { answers: [{ id: 'trip', selected: ['Create a file'] }] })
  pass('totals per month and per person are looked for, money is saved as a number, a settled question reads as answered')
  // The total written into the row of the last entry, a sheet inside a sheet, and numbers of the request that are nowhere.
  const place = path.join(home, 'shifts')
  fs.mkdirSync(place)
  fs.writeFileSync(path.join(place, 'shifts.csv'), 'day,name,hours,rate\nMon,Ana,6,20\nMon,Tom,8,15\nTue,Ana,4,20\nThu,Tom,3,15\n')
  await new Promise((done) => setTimeout(done, 60))
  const paid = path.join(place, 'paid.csv')
  fs.writeFileSync(paid, 'Day,Name,Hours,Rate,Pay\nMon,Ana,6,20,120\nMon,Tom,8,15,120\nTue,Ana,4,20,80\nTotal,,,,365\n')
  assert.match(require('../app/defects.cjs').defects(paid, { fresh: true, folder: place, asked: 'what each person gets paid' }).join(), /because the row "Thu, Tom, 3, 15" of shifts\.csv is not in the file/)
  assert.deepEqual(S2.settle([{ name: 'a', headers: ['x'], rows: [[1]], sheets: [{ name: 'b', headers: ['y'], rows: [[2]] }] }], '').sheets.map((s) => s.name), ['a', 'b'])
  const typed = require('../app/given.cjs').missing, sale = 'sold 24 muffins at 2.50, 18 brownies at 3, 30 cookies at 1.20, ingredients cost 38'
  assert.match(typed(grid([['Item', 'Sold', 'Price'], ['Muffins', 24, 2.5]]), sale), /18, 3, 30, 1\.20, 38/)
  assert.equal(typed(grid([['Item', 'Sold', 'Price'], ['Muffins', 24, 2.5], ['Brownies', 18, 3], ['Cookies', 30, 1.2]]), sale), '')
  assert.equal(typed(grid([['a', 'b'], ['x', 1]]), 'make a budget for 2027 with 3 rooms'), '')
  assert.equal(typed(grid([['Item', 'Cost'], ['Rent', 900]]), 'a trip budget for 2 adults and 3 kids for 5 days, 12 columns at most, font size 11, rent is 900'), '')
  // A running balance, a best score, a growth and a row of possible points are right as they are.
  const book = (name, text) => { const f = path.join(place, name); fs.writeFileSync(f, text); return require('../app/defects.cjs').defects(f, { fresh: true, folder: path.join(place, 'none'), asked: 'a csv' }) }
  for (const [name, text] of [
    ['bank.csv', 'date,text,amount,balance\n2026-01-02,Opening,500,500\n2026-01-05,Rent,-300,200\n2026-01-09,Salary,1000,1200\nTotal,,1200,1200\n'], ['league.csv', 'team,played,highest score\nLions,3,41\nBears,3,38\nFoxes,3,22\nTotal,9,41\n'],
    ['growth.csv', 'year,users\n2021,1000\n2022,1500\n2023,2100\nTotal growth,1100\n'], ['marks.csv', 'name,test 1\nAnn,80\nBo,70\nCy,90\nTotal points possible,100\n'], ['stock.csv', 'item,stock,least\nPen,40,10\nBook,12,5\nBag,3,4\nTotal items,3,\n'], ['hours.csv', 'day,start,end,hours\nMon,9,17,8\nTue,9,17,8\nWed,10,16,6\nTotal,,,22\n'],
  ]) assert.deepEqual(book(name, text), [], name)
  for (const label of ['Total', 'Grand total:', 'Total costs', 'Total (EUR)']) assert.match(book('bad.csv', `item,amount\nRent,30\nFood,20\nFun,10\n${label},70\n`).join(), /says 70 as the total in B5, but B2 to B4 add up to 60/, label)
  // "Minutes" is no minimum, and Frank is no rank.
  assert.match(book('minutes.csv', 'task,minutes,frank\nA,30,1\nB,20,2\nC,10,3\nTotal,70,9\n').join(), /says 70 as the total in B5.*says 9 as the total in C5/)
  assert.match(book('open.csv', 'item,amount,shop\nRent,30,a\nFood,20,b\nFun,10,\nTotal,60,\n').join(), /"shop" has no value in 1 of 4 rows \(Fun\)/)
  // After a settled question the engine may not begin the same call again.
  const engine = { url: 'x', json: async (_, { content }) => { const at = content.length - 'ask_user_question'.length; return { tokens: [...(at ? [{ id: 1, piece: content.slice(0, at) }] : []), { id: 7, piece: 'ask' }, { id: 8, piece: '_user_question' }] } } }
  const { ANSWERED } = require('../app/file-access.cjs'), body = { tools: [{ function: { name: 'ask_user_question' } }] }, talk = [{ role: 'user', content: 'make it' }, { role: 'tool', content: `Error: ${ANSWERED}: "Yes"` }, { role: 'user', content: '<system-reminder>again</system-reminder>' }]
  await require('../app/asked-enough.cjs').stop(engine, body, talk)
  assert.deepEqual(body.logit_bias, [[7, false]])
  const next = { tools: body.tools }
  await require('../app/asked-enough.cjs').stop(engine, next, [...talk, { role: 'assistant', content: 'done' }, { role: 'user', content: 'something else' }])
  assert.equal(next.logit_bias, undefined)
  pass('a total written over the last entry is named with its row, and a settled question cannot come again')
  // The rows counted wrongly, a person left out, an amount column with nothing in it.
  const counted = S2.settle([{ headers: ['Name', 'Spring', 'Autumn', 'Total'], rows: [['Ben', 45, 0, '=SUM(B5:C5)'], ['Cleo', 30, 30, '=B6+C6']] }], '').sheets[0].rows
  assert.deepEqual(counted.map((r) => r[3]), ['=SUM(B2:C2)', '=B3+C3'])
  assert.deepEqual(S2.settle([{ headers: ['Month', 'In', 'Out', 'Left'], rows: [['May', 9, 4, '=B2-C2'], ['June', 8, 3, '=D2+B3-C3']] }], '').fixed, [])
  assert.match(require('../app/given.cjs').person(grid([['Name', 'Paid'], ['Ben', 45], ['Cleo', 30], ['Dan', 0]]), 'our club: Anna paid 45, Ben 45, Cleo 30 and Dan 0'), /leaves out Anna/)
  assert.equal(require('../app/given.cjs').person(grid([['Name', 'Paid'], ['Ben', 45], ['Cleo', 30]]), 'our club: Ben 45, Cleo 30. In May please'), '')
  // 363: the first word of a sentence is no person, and a list that begins on a line of its own still is one.
  {
    const { person } = require('../app/given.cjs'), club = grid([['Name', 'Paid'], ['Ben', 45], ['Cleo', 30], ['Dan', 0]]), audit = grid([['citation_id', 'location', 'recommended_fix'], ['S4', 'Claim C', 'use the active id'], ['S5', 'References', 'do remove it']])
    const review = 'The report is at publication review. Read `review_context.md` first, then reconcile `report.md`,\n`appendix.md`, and every file under `sources/`.\n\nThe registry controls active citation IDs; a plausible title is not enough.\n\nCreate:\n\n- `citation_audit.csv` with one row for each defect.\n\nDo not rewrite source evidence, or use the network.\n\nEverything is in my folder.'
    assert.deepEqual([review, review.replaceAll('\n', '\r\n')].map((q) => person(audit, q)), ['', ''])
    for (const q of ['Ben 45, Cleo 30 and Dan 0\n\nEverything is in my folder.', 'Note: Use this list. Ben 45, Cleo 30, Dan 0', 'Hi Tom,\n\nKindly list Ben 45, Cleo 30 and Dan 0', 'who paid: Ben 45, Cleo 30, Dan 0. That is all; Nothing else', 'who paid, Ben 45, Cleo 30, Dan 0\n\nReplace the old list', 'The list:\nSort it by name, Ben 45, Cleo 30, Dan 0', 'paid.csv: Record who paid, also Ben 45, Cleo 30, Dan 0', 'Ben 45, Cleo 30, Dan 0\n\nEllerby Row Press, a small shop']) assert.equal(person(club, q), '', q)
    for (const q of ['who paid:\nAnna 45, Ben 45, Cleo 30 and Dan 0', 'Our club.\n\nAnna paid 45\n\nBen paid 45\n\nCleo paid 30', 'who paid: Ben 45, Cleo 30, Anna 45', 'our club: Anna for the pizza 45.50, Ben 45, Cleo 30', 'our club: Anna who pays in May, Ben 45, Cleo 30', 'The list.\n\nAnna Miller paid $45, Ben 45, Cleo 30', 'Ben 45, Cleo 30, Dan 0 and Anna 45. Everything is in my folder.']) assert.match(person(club, q), /leaves out Anna from/, q)
  }
  assert.match(require('../app/given.cjs').hint(grid([['Item', 'Sold', 'Price'], ['Muffins', 24, 2.5], ['Brownies', 18, 3], ['Cookies', 30, 1.2]]), sale), /^38 from the request is nowhere/)
  const fuel = path.join(place, 'fuel.csv')
  fs.writeFileSync(fuel, 'Date,Litres,Price per Litre,Total Cost\n2026-03-03,42,71.4,\n2026-03-17,38,66.5,\n')
  assert.match(require('../app/defects.cjs').defects(fuel, { fresh: true, folder: place, asked: 'a spreadsheet of my fuel' }).join(), /has nothing under "Total Cost"/)
  assert.deepEqual(S2.settle([{ headers: ['Item', 'Cost', 'Share per Flatmate'], rows: [['Rent', 1200, '=1200/3'], ['Power', 95, '=95/3']] }], 'all').sheets[0].rows[2], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)'])
  assert.deepEqual([require('../app/wanted-kind.cjs').wanted('Excel list of books to order: 12 atlas at 34').length, wish.totals('how much is that for the whole year')], [1, 'all'])
  pass('sums that point at the wrong row are put right, and a person or an amount left out is named')
  // Rows that name other things than the headings, a table torn into sheets, and no looking around first.
  const askBudget = 'Make me a budget spreadsheet for January to June: rent 900, food 350, transport 80, with totals'
  const torn = S2.settle([{ headers: ['Month', 'Category', 'Amount'], rows: [...['January', 'February', 'March'].map((category) => ({ category, rent: 900, food: 350, transport: 80 })), { category: 'TOTALS', rent: '=SUM(A2:A4)', food: '=SUM(B2:B4)', transport: '=SUM(C2:C4)' }] }], 'all', askBudget).sheets[0]
  assert.deepEqual([torn.headers, torn.rows[0], torn.rows[3]], [['Category', 'Rent', 'Food', 'Transport', 'Total'], ['January', 900, 350, 80, '=SUM(B2:D2)'], ['TOTALS', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(B5:D5)']])
  const parts = [['Membership', 45, '=45*12'], ['Shoes', 120, '=120*1']].map((r, k) => ({ name: 'S' + k, headers: ['Item', 'Cost', 'Annual Cost'], rows: [r] }))
  assert.deepEqual([S2.settle(parts, 'all', 'gym costs').sheets.map((s) => s.rows.length), S2.settle(parts, 'all', 'one sheet per item').sheets.length, S2.settle(parts, '', '').sheets.length], [[3], 2, 2])
  // Litres and money do not add up to anything, and a sum of another column is left as it is.
  assert.equal(S2.settle([{ headers: ['Date', 'Litres', 'Money'], rows: [['3 March', 42, 71.4], ['17 March', 38, 66.5], ['2 April', 45, 81]] }], 'all', 'fuel: 3 March 42 litres 71.40, 17 March 38 litres 66.50').sheets[0].headers.length, 3)
  assert.deepEqual(S2.settle([{ headers: ['Item', 'Pieces', 'Amount'], rows: [['A', 2, 5], ['B', 3, 6], ['Total amount', '=SUM(C2:C3)', '']] }], '').sheets[0].rows[2][1], '=SUM(C2:C3)')
  const full = (q, ...more) => require('../app/asked-enough.cjs').whole([{ role: 'user', content: 'You are in the folder General.' }, { role: 'user', content: 'hi' }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: q }, { role: 'user', content: '<system-reminder>x</system-reminder>' }, ...more], q)
  assert.deepEqual([full(askBudget), full('a spreadsheet from my notes: 1 2 3 4'), full('make a budget spreadsheet'), full('make a spreadsheet from sales.csv for 1, 2, 3 and 4'), full(askBudget, { role: 'assistant', tool_calls: [{ function: { name: 'run_python' } }] })], [true, false, false, false, false])
  pass('rows are kept whatever they are called, one small table stays one, and a full request is not searched for first')
  // A request for a new file keeps every tool, a question about files that are there needs only a few.
  const names = ['read', 'glob', 'grep', 'ask_user_question', 'write', 'edit', 'pwsh', 'run_python', 'doc_analytics']
  const offered = (q) => { const body = { tools: names.map((name) => ({ type: 'function', function: { name } })), messages: [{ role: 'system', content: '' }, { role: 'user', content: q }] }; require('../app/task-guard.cjs').narrow(body, { fileAccess: 'ask', integrationIntent: { text: q } }, place); return body.tools.length }
  assert.deepEqual(['compare two phone plans in a spreadsheet: plan A is 15 a month, plan B is 29', 'Excel sheet for our trip please, hotel 620, train 188. show what each person pays', 'which files are here?'].map((q) => offered(q) === names.length), [true, true, false])
  pass('a request for a new file keeps all its tools')
  const { wanted: kindsOf } = require('../app/wanted-kind.cjs')
  assert.deepEqual([kindsOf('spreadsheet of my tips, friday 64, saturday 92, sunday 51. what is the total').length, kindsOf('spreadsheet 1 is broken').length, wish.totals('profit per product and overall')], [1, 0, 'all'])
  assert.deepEqual(S2.settle([{ headers: ['Distance', 'Cost'], rows: [[100, '=40 + 0.20*100 = 60'], [300, '=IF(A3=300,1,2)']] }], '').sheets[0].rows, [[100, '=40 + 0.20*100'], [300, '=IF(A3=300,1,2)']])
  pass('a request without a verb, "overall", and a formula with its result behind it')
  // The income at the top of a budget is no part of "Total expenses". "Salaries" are a cost for a company, so only a formula can tell there.
  const cell = (rows, r, c = 1, heads = ['Item', 'Amount']) => S2.settle([{ headers: heads, rows }], '').sheets[0].rows[r][c], costs = [['Rent', 1200], ['Food', 400], ['Transport', 300]]
  assert.deepEqual([
    cell([['Income', 5000], ...costs, ['Total Expenses', '=SUM(ABOVE)']], 4), cell([['Einnahmen', 5000], ...costs, ['Ausgaben gesamt', '=SUM(ABOVE)']], 4), cell([['Income', 5000], ...costs, ['Total Expenses', '=SUM(B2:B5)']], 4),
    cell([['Salary', 5000], ...costs, ['Total Expenses', '=SUM(ABOVE)'], ['Left', '=B2-B6']], 4), cell([['Rent', 1200], ['Income', 5000], ['Food', 400], ['Total costs', '=SUM(ABOVE)']], 3),
    cell([['Salaries', 5000], ...costs, ['Total Expenses', '=SUM(ABOVE)']], 4), cell([['Income tax', 500], ...costs, ['Total Expenses', '=SUM(ABOVE)']], 4), cell([['Income', 5000], ...costs, ['Total', '=SUM(ABOVE)']], 4),
  ], ['=SUM(B3:B5)', '=SUM(B3:B5)', '=SUM(B3:B5)', '=SUM(B3:B5)', '=SUM(B2,B4)', '=SUM(B2:B5)', '=SUM(B2:B5)', '=SUM(B2:B5)'])
  const quarter = ['Category', 'January', 'February', 'March', 'Total'], q1 = (n) => [['Income', 5000, 5000, 5000, '=SUM(B2:E2)'], ['Housing', 1200, 1200, 1200, '=SUM(B3:E3)'], ['Food', 1550, 1550, 1550, '=SUM(B4:E4)'], ['Total Expenses', n, n, n, '=SUM(B5:E5)']]
  assert.equal(cell(q1(2750), 3, 4, quarter), '=SUM(B5:D5)')
  assert.match(D.defects(make('typed.xlsx', [quarter.slice(0, 2), ['Income', 5000], ['Housing', 1200], ['Food', 1550], ['Total Expenses', 3650]])).join(), /says 3650 as the total in B5, but B3 to B4 add up to 2750/)
  assert.deepEqual(D.defects(make('typed2.xlsx', [quarter.slice(0, 2), ['Income', 5000], ['Housing', 1200], ['Food', 1550], ['Total Expenses', 2750]])), [])
  // The same budget on its side, with one row for each month.
  const perMonth = ['Month', 'Income', 'Rent', 'Groceries', 'Transport', 'Total Expenses', 'Remaining'], wide = (x) => [['January', 3200, 1200, 450, 90, x, '=B2-F2'], ['February', 3200, 1200, 450, 90, x.replace(/2/g, 3), '=B3-F3']]
  const side = (x, heads = perMonth) => S2.settle([{ headers: heads, rows: wide(x) }], '').sheets[0].rows.map((r) => r[5]).join(' ')
  assert.deepEqual([side('=SUM(B2:E2)'), side('=SUM(LEFT)'), side('=SUM(C2:E2)'), side('=SUM(B2:E2)', perMonth.with(5, 'Total')), side('=SUM(B2:E2)', perMonth.with(1, 'Income tax'))],
    ['=SUM(C2:E2) =SUM(C3:E3)', '=SUM(C2:E2) =SUM(C3:E3)', '=SUM(C2:E2) =SUM(C3:E3)', '=SUM(B2:E2) =SUM(B3:E3)', '=SUM(B2:E2) =SUM(B3:E3)'])
  // The model forgot that the headings are row 1, so every formula was one row too high. It took three questions to put that right.
  const month = (...x) => [['Income', 3200], ['Rent', 1200], ['Groceries', 450], ['Transport', 90], ['Total Expenses', x[0]], ['Leftover', x[1]]], ends = (rows, heads = ['Item', 'Amount']) => S2.settle([{ headers: heads, rows }], '').sheets[0].rows.map((r) => r.at(-1)).filter((v) => /^=/.test(v)).join(' ')
  assert.equal(ends(month('=SUM(B2:B4)', '=B1-B5')), '=SUM(B3:B5) =B2-B6')
  assert.equal(ends(month('=SUM(B3:B5)', '=B2-B6')), '=SUM(B3:B5) =B2-B6')
  assert.equal(ends([['Pen', 2, 3, '=B1*C1'], ['Ink', 4, 5, '=B2*C2'], ['Total', '', '', '=SUM(D1:D2)']], ['Item', 'Pieces', 'Price', 'Cost']), '=B2*C2 =B3*C3 =SUM(D2:D3)')
  assert.equal(ends([['Pen', 5], ['Ink', 7], ['Total', '=SUM(B1:B3)']]), '=SUM(B1:B3)', 'a heading inside a sum does no harm')
  assert.equal(ends([['Pen', 5], ['Ink', 7], ['Label', '=B1']]), '=B1', 'a formula may want the heading')
  // =SUM(LEFT) in the row of the totals took the total beside it: 1460 "per person" instead of 486.67.
  assert.equal(S2.settle([{ headers: ['Position', 'Gesamt', 'Pro Person'], rows: [['Flug', 420, '=B2/3'], ['Hotel', 610, '=B3/3'], ['Total', '=SUM(ABOVE)', '=SUM(LEFT)']] }], '').sheets[0].rows[2].join(), 'Total,=SUM(B2:B3),=SUM(C2:C3)')
  assert.equal(S2.settle([{ headers: ['Item', 'Jan', 'Feb', 'Total'], rows: [['Rent', 5, 6, '=SUM(LEFT)'], ['Food', 7, 8, '=SUM(LEFT)'], ['Total', '=SUM(ABOVE)', '=SUM(ABOVE)', '=SUM(LEFT)']] }], '').sheets[0].rows[2].at(-1), '=SUM(B4:C4)')
  // In a payroll the earnings are a cost of the company, and a lost income is one as well.
  for (const heads of [['Employee', 'Earnings', 'Employer contributions', 'Total cost'], ['Name', 'Einkommen', 'Arbeitgeberanteil', 'Kosten gesamt'], ['Name', 'Gross income', 'Employer tax', 'Total cost'], ['Case', 'Lost revenue', 'Repair', 'Total cost']])
    assert.equal(S2.settle([{ headers: heads, rows: [['A', 5000, 1000, '=SUM(B2:C2)'], ['B', 800, 160, '=SUM(B3:C3)']] }], '').sheets[0].rows[0][3], '=SUM(B2:C2)', heads.join())
  assert.equal(cell([['Gross income', 5000], ['Employer contributions', 1000], ['Total cost', '=SUM(B2:B3)']], 2), '=SUM(B2:B3)')
  assert.match(D.defects(make('side.xlsx', [perMonth, ...wide('=SUM(B2:E2)')])).join(), /income in the costs: F2 .*The right formulas are: F2 =SUM\(C2:E2\), F3 =SUM\(C3:E3\)/)
  pass('the income is no part of the total of the costs, and a sum across a row stays in its row')
  // The row for the total adds up another column, and the months above it got no total at all.
  const monthly = (...last) => [['Housing', 800, 800, 800, '=SUM(B2:D2)'], ['Food', 400, 400, 400, '=SUM(B3:D3)'], last], end = (rows, want, heads = quarter) => { const r = S2.settle([{ headers: heads, rows }], want, ''); return [r.sheets[0].rows.at(-1), r.added.length] }
  assert.deepEqual(end(monthly('Total Expenses', '', '', '', '=SUM(B2:B3)'), 'all'), [['Total Expenses', '=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)', '=SUM(E2:E3)'], 1])
  assert.deepEqual(end(monthly('Total', '', '', '', '=SUM(B2:B3)'), ''), [['Total', '', '', '', '=SUM(E2:E3)'], 0])
  assert.deepEqual(end([['Pen', 2, 1.5, '=B2*C2'], ['Ink', 3, 4, '=B3*C3'], ['Total', '', '', '=SUM(D2:D3)']], 'all', ['Item', 'Quantity', 'Unit price', 'Amount']), [['Total', '', '', '=SUM(D2:D3)'], 0])
  assert.deepEqual(end([['Pen', 2, 5], ['Ink', 3, 7], ['Average', '', '=AVERAGE(C2:C3)']], 'all', ['Item', 'Sold', 'Earned']), [['Average', '', '=AVERAGE(C2:C3)'], 0])
  pass('a total stands under every column of amounts, and each adds up its own column')
  // "January!Income" is no cell. Excel shows #NAME? there, and nobody was told.
  const said = (x, more = []) => S2.typed([{ name: 'January', headers: ['Item', 'Income'], rows: [['Pay', 5000]] }, { name: 'Totals', headers: ['Item', 'Sum'], rows: [['Pay', x], ...more] }], '', '')
  for (const bad of ['=SUM(January!Income,February!Income)', '=SUM(Income)', "='January'!Income*2", '=Pay+1']) assert.match(said(bad), /B2 on the sheet "Totals" .* is no cell/, bad)
  for (const good of ['=SUM(January!B2)', "=SUM('January'!B:B)", '=IF(B1="Income",TRUE,FALSE)', '=TEXT(TODAY(),"yyyy")', '=SUM(B$2:B3)', '=January!$B$2*1.5E3', '=XLOOKUP(A2,January!A:A,January!B:B)', '=SUM(Table1[Income])', '=PI()*2']) assert.equal(said(good), '', good)
  pass('a formula that names a column by its heading is caught before the file is written')
}
main().then(() => console.log('SheetChecks passed'), (e) => { console.error(e); process.exitCode = 1 }).finally(() => { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} })
