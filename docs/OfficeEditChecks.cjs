'use strict'
// Word, Excel and PowerPoint files changed by their text: what was asked for is there, and nothing else moved.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-office-')), at = (f) => path.join(dir, f)
process.env.DSH_HOME = at('home')
const office = require('../app/office-edit.cjs'), docs = require('../app/document-search.cjs')
const py = (code) => execFileSync(path.join(root, 'runtime', 'python', process.platform === 'win32' ? 'python.exe' : 'python3'), ['-B', '-c', code], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
let checks = 0
const ok = (v, why) => { checks++; assert.ok(v, why) }, is = (a, b, why) => { checks++; assert.deepEqual(a, b, why) }
const edit = (f, old, now, all) => office.apply(at(f), { old, new: now, all })
const no = async (f, job, want) => { const was = fs.readFileSync(at(f)); await assert.rejects(office.apply(at(f), job), (e) => { assert.match(e.message, want); return true }); checks++; ok(was.equals(fs.readFileSync(at(f))), f + ' stayed as it was') }
const line = async (f, sheet, start) => docs.whole((await docs.parts(at(f))).list).split(`[sheet ${sheet}]`)[1].split('\n').find((x) => x.includes(': ' + start))
const cells = (f, sheet) => JSON.parse(py(`import openpyxl,json; w=openpyxl.load_workbook("${f}"); print(json.dumps([[str(c) if c is not None and not isinstance(c,(int,float,str)) else c for c in r] for r in w["${sheet}"].iter_rows(values_only=True)]))`))

async function sheets() {
  py(`import openpyxl
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule
from openpyxl.workbook.defined_name import DefinedName
w=openpyxl.Workbook(); o=w.active; o.title="Overview"
for r in (["Part","Cost"],["Works","=Works!B5"],["Plant","='Plant hire'!C4"],["All","=SUM(B2:B3)"]): o.append(r)
s=w.create_sheet("Works")
for r in (["Item","Cost","Share","Running"],["Walls",300000,"=B2/B$5","=SUM(B$2:B2)"],["Roofing",210000,"=B3/B$5","=SUM(B$2:B3)"],["Doors",40000,"=B4/B$5","=SUM(B$2:B4)"],["Total","=SUM(B2:B4)"],[None],["Note","row 5 holds the total"]): s.append(r)
s["B3"].font=Font(bold=True); s["B4"].number_format="#,##0"; s["B4"].fill=PatternFill("solid",fgColor="FFFF00"); s.merge_cells("B7:C7")
c=BarChart(); c.add_data(Reference(s,min_col=2,min_row=1,max_row=4),titles_from_data=True); c.set_categories(Reference(s,min_col=1,min_row=2,max_row=4)); s.add_chart(c,"F9")
v=DataValidation(type="whole",operator="greaterThan",formula1="0"); v.add("B2:B4"); s.add_data_validation(v)
s.conditional_formatting.add("B2:B4",CellIsRule(operator="greaterThan",formula=["$B$5/2"],font=Font(color="FF0000")))
w.defined_names["AllCosts"]=DefinedName("AllCosts",attr_text="Works!$B$2:$B$4")
p=w.create_sheet("Plant hire")
for r in (["Item","Days","Cost"],["Pumps",3,90000],["Crane",5,"=B3*1000"],["Total",None,"=SUM(C2:C3)"]): p.append(r)
import datetime; d=w.create_sheet("Dates"); d.append(["Step","When","Code"]); d.append(["Start",datetime.date(2026,3,1),"007"]); d["B2"].number_format="yyyy-mm-dd"
w.save("budget.xlsx")`)
  const text = docs.whole((await docs.parts(at('budget.xlsx'))).list)
  ok(/row 5: Total \| =SUM\(B2:B4\)/.test(text) && /formulas: B2 =Works!B5/.test(text), text)
  fs.copyFileSync(at('budget.xlsx'), at('whole.xlsx')); fs.copyFileSync(at('budget.xlsx'), at('first.xlsx'))
  // One line changed and one added, with the lines as they are shown.
  const r = await edit('budget.xlsx', 'row 3: Roofing | 210000', 'row 3: Roofing | 236000')
  ok(/B3 210000 is now 236000/.test(r.note), r.note)
  const add = await edit('budget.xlsx', /row 5: Total \|.*/.exec(r.after)[0], 'row 5: Insulation | 18000\nrow 6: Total')
    .catch((e) => e)
  ok(/filled cells|formula/.test(add.message || add.note), 'a cell that went missing is told: ' + (add.message || add.note))
  const door = await line('budget.xlsx', 'Works', 'Doors'), b = await edit('budget.xlsx', door, door + '\nInsulation | 18000')
  const works = cells('budget.xlsx', 'Works')
  is(works.slice(0, 6).map((x) => x.slice(0, 2)), [['Item', 'Cost'], ['Walls', 300000], ['Roofing', 236000], ['Doors', 40000], ['Insulation', 18000], ['Total', '=SUM(B2:B5)']], b.note)
  is(works.map((x) => x[2]).slice(1, 4), ['=B2/B$6', '=B3/B$6', '=B4/B$6']); is(works.map((x) => x[3]).slice(1, 4), ['=SUM(B$2:B2)', '=SUM(B$2:B3)', '=SUM(B$2:B4)'], 'a running sum stays one')
  is(cells('budget.xlsx', 'Overview').map((x) => x[1]), ['Cost', '=Works!B6', "='Plant hire'!C4", '=SUM(B2:B3)'], 'another sheet follows')
  ok(/B5 =SUM\(B2:B4\) is now =SUM\(B2:B5\)|B6 =SUM\(B2:B4\) is now =SUM\(B2:B5\)/.test(b.note) && /Total \| 594000/.test(b.after), b.note)
  const kept = JSON.parse(py(`import openpyxl,json,zipfile,re
w=openpyxl.load_workbook("budget.xlsx"); s=w["Works"]; z=zipfile.ZipFile("budget.xlsx")
print(json.dumps(dict(bold=s["B3"].font.b,like=s["B5"].number_format,fill=s["B5"].fill.fgColor.rgb,merged=str(s.merged_cells.ranges[0] if isinstance(s.merged_cells.ranges,list) else list(s.merged_cells.ranges)[0]),check=str(s.data_validations.dataValidation[0].sqref),cf=[str(x.sqref) for x in s.conditional_formatting],cff=[x.rules[0].formula for x in s.conditional_formatting],name=w.defined_names["AllCosts"].attr_text,chart=re.findall(r"<(?:c:)?f>([^<]*)",z.read("xl/charts/chart1.xml").decode()),place=re.findall(r"<(?:xdr:)?row>(\\d+)",z.read("xl/drawings/drawing1.xml").decode())[0],bad=z.testzip())))`))
  is(kept, { bold: true, like: '#,##0', fill: '00FFFF00', merged: 'B8:C8', check: 'B2:B5', cf: ['B2:B5'], cff: [['$B$6/2']], name: 'Works!$B$2:$B$5', chart: ["'Works'!B1", "'Works'!$A$2:$A$5", "'Works'!$B$2:$B$5"], place: '9', bad: null })
  // The whole text sent back, renumbered or not, with a number in place of a formula.
  const one = text.replace('Roofing | 210000', 'Roofing | 236000').replace(/row 5: Total \| =SUM\(B2:B4\)/, 'row 5: Insulation | 18000\nrow 6: Total | 594000'), w = await office.apply(at('whole.xlsx'), { content: one })
  is(cells('whole.xlsx', 'Works').slice(2, 6).map((x) => x.slice(0, 2)), [['Roofing', 236000], ['Doors', 40000], ['Insulation', 18000], ['Total', '=SUM(B2:B5)']], w.note); ok(/Kept as formulas.*=SUM/.test(w.note), w.note)
  // A calculated column goes on in a new row, a date stays a date, a code stays a text.
  const p = await edit('first.xlsx', /row 3: Crane.*/.exec(text)[0], (x) => x).catch(() => 0); ok(!p, 'no text to put in')
  const crane = /row 3: Crane.*/.exec(text)[0]; await edit('first.xlsx', crane, crane + '\nLift | 2 | 1')
  is(cells('first.xlsx', 'Plant hire').slice(2), [['Crane', 5, '=B3*1000'], ['Lift', 2, '=B4*1000'], ['Total', null, '=SUM(C2:C4)']])
  const day = /row 2: Start.*/.exec(text)[0]; await edit('first.xlsx', day, day + '\nEnd | 2026-04-15 | 008'); is(cells('first.xlsx', 'Dates')[2], ['End', '2026-04-15 00:00:00', '008'])
  // A row taken out, and one that a formula needs.
  await edit('first.xlsx', (await line('first.xlsx', 'Works', 'Doors')) + '\n', ''); is(cells('first.xlsx', 'Works')[3].slice(0, 2), ['Total', '=SUM(B2:B3)'])
  await no('first.xlsx', { old: (await line('first.xlsx', 'Works', 'Total')) + '\n', new: '' }, /uses row 4, which would be gone/)
  await no('first.xlsx', { old: 'Walls | 300000 |', new: 'Walls | 300000 | 5 | 6 | 7 | 8 |' }, /one value per cell/); await no('first.xlsx', { old: 'Total', new: 'Sum' }, /stands \d+ times/); await no('first.xlsx', { old: 'Windows | 5', new: 'Windows | 6' }, /does not stand in it/)
  await no('first.xlsx', { content: '# Something else\n\nA new text.' }, /most of the file would be lost|another text/); await no('first.xlsx', { content: text + '\n[sheet New]\nrow 1: a | b\n' }, /no sheet New/)
  const formula = await edit('first.xlsx', 'Walls | 300000', 'Walls | =100*3'); ok(cells('first.xlsx', 'Works')[1][1] === '=100*3' && /Walls \| 300/.test(formula.after), formula.note)
}
// Values the way people type them, article numbers, and the results of formulas in every kind of workbook.
async function typed() {
  py(`import openpyxl, datetime, zipfile
w=openpyxl.Workbook(); s=w.active; s.title="Parts"
for r in (["No","Name","Price","Since"],["20417","Bolt",12,datetime.date(2026,2,1)],["20418","Nut",7.5,datetime.date(2026,2,2)],["n/a","Free",1,None],["Total",None,"=SUM(C2:C4)",None]): s.append(r)
for r in (2,3): s.cell(r,4).number_format="yyyy-mm-dd"
w.save("parts.xlsx")
a=zipfile.ZipFile("parts.xlsx"); b=zipfile.ZipFile("parts.xlsm","w",zipfile.ZIP_DEFLATED)
for n in a.namelist(): b.writestr(n,a.read(n).replace(b"spreadsheetml.sheet.main+xml",b"@").replace(b"application/vnd.openxmlformats-officedocument.@",b"application/vnd.ms-excel.sheet.macroEnabled.main+xml"))
b.close()`)
  const bolt = await line('parts.xlsx', 'Parts', '20417'), nut = await line('parts.xlsx', 'Parts', '20418')
  for (const price of ['12,50', '1.237,50 €', '1 237,50', '-3,5 %', '1.237 €', '100 EUR']) await no('parts.xlsx', { old: bolt, new: bolt.replace('| 12 |', `| ${price} |`) }, /C2[^]*plain number[^]*1237\.5/)
  for (const day of ['06.02.2026', '2/6/2026', '6 February 2026', 'Feb 6, 2026', '2026-2-6']) await no('parts.xlsx', { old: bolt, new: bolt.replace(/2026-02-01\S*(?: 00:00:00)?/, day) }, /D2[^]*2026-03-05/)
  await edit('parts.xlsx', bolt, bolt.replace('| 12 |', '| 1,250.50 € |')); is(cells('parts.xlsx', 'Parts')[1][2], 1250.5); await edit('parts.xlsx', nut, nut.replace('| 7.5 |', '| open |')); is(cells('parts.xlsx', 'Parts')[2][2], 'open', 'a word in a column of numbers is wanted')
  await edit('parts.xlsx', await line('parts.xlsx', 'Parts', '20418'), (await line('parts.xlsx', 'Parts', '20418')) + '\n20420 | Washer | 2 | 2026-02-03'); is(cells('parts.xlsx', 'Parts')[3].slice(0, 3), ['20420', 'Washer', 2], 'an article number stays text')
  // A post code or a long number would lose digits as a number, so it stays as it was typed.
  for (const code of ['01067', '1234567890123456', '+4917012345']) { await edit('parts.xlsx', '| Washer | 2 |', `| Washer | ${code} |`); is(cells('parts.xlsx', 'Parts')[3][2], code); for (const [a, b] of [[code, 'x'], ['x', 2]]) await edit('parts.xlsx', `| Washer | ${a} |`, `| Washer | ${b} |`) }
  const free = await line('parts.xlsx', 'Parts', 'n/a'); await edit('parts.xlsx', free, free + '\n5 | Gift | 3'); is(cells('parts.xlsx', 'Parts')[5][0], 5, 'beside a word a number stays a number')
  // A workbook with macros keeps its results. One that is too large says that they are missing.
  const shown = () => JSON.parse(py('import openpyxl,json; print(json.dumps(openpyxl.load_workbook("parts.xlsm",data_only=True)["Parts"]["C5"].value))'))
  const m = await edit('parts.xlsm', 'Bolt', 'Bolts'); is(shown(), 20.5); ok(!/Excel works them out/.test(m.note), m.note); ok(/macroEnabled/.test(py('import zipfile; print(zipfile.ZipFile("parts.xlsm").read("[Content_Types].xml").decode())')))
  py('import zipfile, os; z=zipfile.ZipFile("parts.xlsm","a"); z.writestr("xl/media/big.bin",os.urandom(21000000)); z.close()'); ok(/results of its formulas are missing until Excel opens it/.test((await edit('parts.xlsm', 'Bolts', 'Bolt')).note))
}
// A sum over the rows above is a total, whatever it is called. Without one the note still comes.
function totals() {
  py(`import openpyxl
for name,last in (("all",["All","=SUM(B2:B4)"]),("without",None),("beside",None)):
    w=openpyxl.Workbook(); s=w.active; s.append(["Part","Cost","Twice"]); [s.append(["p%d"%i,i*10,"=SUM(B%d:B%d)"%(i+1,i+1) if name=="beside" else i]) for i in (1,2,3)]
    if last: s.append(last+["=SUM(C2:C4)"])
    w.save(name+".xlsx")`)
  const { grids } = require('../app/defects.cjs'), { lacking } = require('../app/sheet-sums.cjs'), of = (f) => lacking(grids(at(f))[0].rows, 'any')
  ok(!of('all.xlsx'), 'All is a total'); ok(of('without.xlsx')?.row === 5, 'one is missing'); ok(of('beside.xlsx'), 'a sum of another column is no total')
}
// #165, #148, #144: the app shows a formula in several ways, and each of them may be sent back to change the file.
// Issue 165: "Car Insurance | 165 (2026-07-25)" went into the column of amounts as words, so the totals left the 165 out.
async function behind() {
  py(`import openpyxl
from openpyxl.styles import Font
from openpyxl.worksheet.table import Table
w=openpyxl.Workbook(); s=w.active; s.title="Q3 Budget"
for r in (["Category","Amount"],["Salary",5400],["Rent",1950],["Utilities",185],["Total","=SUM(B2:B4)"]): s.append(r)
s["A1"].font=s["B1"].font=Font(bold=True)
o=w.create_sheet("Summary")
for r in (["Metric","Value"],["Total Expenses","=SUM('Q3 Budget'!B3:B4)"]): o.append(r)
d=w.create_sheet("Log")
for r in (["Item","Paid on","Amount","Notes"],["Fuel","","40",""],["Taxi",None,25,None],["Bus",None,3,"line 7"]): d.append(r)
d["C2"]=40
t=w.create_sheet("Table")
for r in (["Item","Cost"],["Desk",300],["Lamp",40]): t.append(r)
t.add_table(Table(displayName="Costs",ref="A1:B3"))
w.save("behind.xlsx")`)
  let r = await edit('behind.xlsx', 'row 4: Utilities | 185', 'row 4: Utilities | 185\nrow 5: Car Insurance | 165 (2026-07-25)')
  is(cells('behind.xlsx', 'Q3 Budget').slice(0, 6), [['Category', 'Amount', 'Date'], ['Salary', 5400, null], ['Rent', 1950, null], ['Utilities', 185, null], ['Car Insurance', 165, '2026-07-25 00:00:00'], ['Total', '=SUM(B2:B5)', null]], 'the amount counts and the day has its own cell')
  ok(/B5 is an amount that has to count/.test(r.note) && /new heading "Date"/.test(r.note) && /Total Expenses \| 2300/.test(r.after), r.note + r.after)
  is(JSON.parse(py('import openpyxl,json; s=openpyxl.load_workbook("behind.xlsx")["Q3 Budget"]; print(json.dumps([s["C5"].number_format, s["C1"].font.b, s["B5"].number_format]))')), ['yyyy-mm-dd', true, 'General'], 'the day looks like one')
  // A column for it that is there already is used, also for words.
  await edit('behind.xlsx', 'row 3: Taxi | 25', 'row 3: Taxi | 25 - shared with Ann')
  r = await edit('behind.xlsx', 'row 2: Fuel | 40', 'row 2: Fuel | 45 (paid in cash)')
  is(cells('behind.xlsx', 'Log'), [['Item', 'Paid on', 'Amount', 'Notes'], ['Fuel', null, 45, 'paid in cash'], ['Taxi', null, 25, 'shared with Ann'], ['Bus', null, 3, 'line 7']], 'words go into the notes')
  await no('behind.xlsx', { old: 'row 3: Lamp | 40', new: 'row 3: Lamp | 40\nrow 4: Chair | 120 (2026-08-01)' }, /no sum counts/)
  // Ranges, units and article numbers are what they are.
  await edit('behind.xlsx', 'row 2: Desk | 300', 'row 2: Desk | 300 - 320')
  is(cells('behind.xlsx', 'Table')[1], ['Desk', '300 - 320'], 'a range stays words')
}
async function asShown() {
  const results = require('../app/sheet-results.cjs'), make = async () => {
    py(`import openpyxl
w=openpyxl.Workbook(); s=w.active; s.title="Budget"
for r in (["Category","Plan","Real"],["Rent",900,950],["Food",300,280],["Fun",50,None],["Total","=SUM(B2:B3)","=SUM(C2:C3)"]): s.append(r)
t=w.create_sheet("Summary"); t.append(["Metric","Value"]); t.append(["Spent","=Budget!C5"])
w.save("shown.xlsx")`); await results.fill(at('shown.xlsx'))
  }
  const rows = (sheet = 'Budget') => cells('shown.xlsx', sheet), wide = ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)'], row = 'row 5: Total | 1200 (=SUM(B2:B3)) | 1230 (=SUM(C2:C3))'
  await make(); ok(results.table(at('shown.xlsx')).includes(row), 'the row is shown this way after writing: ' + results.table(at('shown.xlsx')))
  for (const [old, now, want] of [
    [row, 'row 5: Total | =SUM(B2:B4) | =SUM(C2:C4)', wide],
    [row, 'row 5: Total | 1250 (=SUM(B2:B4)) | 1230 (=SUM(C2:C4))', wide],
    ['Total | =SUM(B2:B3) | =SUM(C2:C3)', 'Total | =SUM(B2:B4) | =SUM(C2:C4)', wide],
    ['row 5: Total | 1200 | 1230 // formulas: B5 =SUM(B2:B3), C5 =SUM(C2:C3)', 'row 5: Total | 1200 | 1230 // formulas: B5 =SUM(B2:B4), C5 =SUM(C2:C4)', wide],
    ['formulas: B5 =SUM(B2:B3), C5 =SUM(C2:C3)', 'formulas: B5 =SUM(B2:B4), C5 =SUM(C2:C4)', wide],
    ['B5 =SUM(B2:B3)', 'B5 =SUM(B2:B4)', ['Total', '=SUM(B2:B4)', '=SUM(C2:C3)']],
    ['Budget!B5: =SUM(B2:B3)', 'Budget!B5: =SUM(B2:B4)', ['Total', '=SUM(B2:B4)', '=SUM(C2:C3)']],
    ['=SUM(B2:B3)', '=SUM(B2:B4)', ['Total', '=SUM(B2:B4)', '=SUM(C2:C3)']],
    [row, row.replace('Total', 'All'), ['All', '=SUM(B2:B3)', '=SUM(C2:C3)']],
  ]) { await make(); const r = await edit('shown.xlsx', old, now); is(rows()[4], want, old + ': ' + r.note); is(rows().slice(0, 4), [['Category', 'Plan', 'Real'], ['Rent', 900, 950], ['Food', 300, 280], ['Fun', 50, null]], old); is(rows('Summary')[1], ['Spent', '=Budget!C5'], old) }
  // A row put in before the total: the total moves down and takes it in, and the other sheet follows.
  await make(); await edit('shown.xlsx', row, 'row 5: Gym | 40 | 40\nrow 6: Total | 1290 (=SUM(B2:B5)) | 1270 (=SUM(C2:C5))')
  is(rows().slice(4), [['Gym', 40, 40], ['Total', '=SUM(B2:B5)', '=SUM(C2:C5)']]); is(rows('Summary')[1], ['Spent', '=Budget!C6'])
  await make(); await edit('shown.xlsx', 'row 2: Spent | 1230 (=Budget!C5)', 'row 2: Spent | =Budget!C5\nrow 3: Planned | =Budget!B5'); is(rows('Summary').slice(1), [['Spent', '=Budget!C5'], ['Planned', '=Budget!B5']])
  // What does not stand there, stands twice, changes nothing or is cut off stays out.
  await make()
  for (const [old, new_, want] of [
    [row.replace('1230', '9999').replace('C2:C3', 'C2:C9'), 'row 5: Total | 1 | 2', /does not stand in it/], ['=SUM(B2:B9)', '=SUM(B2:B4)', /does not stand in it/], ['D5 =SUM(B2:B3)', 'D5 =SUM(B2:B4)', /does not stand in it/],
    [row, row, /would change|same/], ['=SUM(B2:B3)', '=SUM(B2:B4', /cut off/], ['Rent (=SUM(B2:B3))', 'x', /does not stand in it/],
    // "Change Food to 420" put the number over the word, and the answer said done.
    ['Food', '420', /A3 holds the name "Food".*"Budget!B3" is 300 \(Plan\), "Budget!C3" is 280 \(Real\)\. Only if the name itself is to become 420, old_string is "Budget!A3"/], ['row 3: Food | 300 | 280', 'row 3: 420 | 300 | 280', /A3 holds the name "Food"/],
  ]) await no('shown.xlsx', { old, new: new_ }, want)
  await edit('shown.xlsx', 'Budget!A3: Food\nBudget!B3: 300', 'Budget!A3: 7\nBudget!B3: 310'); is(rows()[2], ['7', 310, 280], 'named by its place, the name becomes a number, and one edit changes two cells'); await make()
  await edit('shown.xlsx', 'Category', 'Price'); await edit('shown.xlsx', 'Food', '420'); is(String(rows()[2][0]), '420', 'a word below "Price" waits for its number'); await make()
  await edit('shown.xlsx', 'Plan', '2027'); await edit('shown.xlsx', 'row 2: Rent | 900 | 950\nrow 3: Food | 300 | 280', 'row 2: 1 | 900 | 950\nrow 3: 2 | 300 | 280')
  is(rows().slice(0, 3).map((x) => x.map(String)), [['Category', '2027', 'Real'], ['1', '900', '950'], ['2', '300', '280']], 'a heading may be a year, and rows may get numbers for names')
}
// "A19: 1 | F19: 0" became "A19: 1 | D19: 0", and the 0 stood in both cells afterwards (issue 424).
async function moved() {
  const make = () => py(`import openpyxl
w=openpyxl.Workbook(); s=w.active; s.title="Report"
for r in (["Data"],[],[],["Criteria","Category","Material","Value","Note"],[1,"Category 1","Steel",10.5,"a"],[2,"Category 2","Wood",25.43,"b"],[],[],[],[],["Report"],["Item","Region","Price"],[1,"North",12],[2,"South",None,99.5],[3,"West",5]): s.append(r)
s["A19"]=1; s["B19"]="Category 3"; s["C19"]="Steel"; s["F19"]=0; s["G19"]="=A19*2"
w.save("moved.xlsx")`)
  const row = (n) => cells('moved.xlsx', 'Report')[n - 1], old = 'A19: 1 | B19: Category 3 | C19: Steel | F19: 0'
  make(); let r = await edit('moved.xlsx', old, 'A19: 1 | B19: Category 3 | C19: Steel | D19: 0')
  is(row(19), [1, 'Category 3', 'Steel', 0, null, null, '=A19*2'], 'the cell it came from is empty'); ok(/: D19 \(empty\) is now 0; F19 0 is now empty\./.test(r.note), 'and only what is new is told: ' + r.note)
  make(); await edit('moved.xlsx', old, 'A19: 1 | B19: Category 3 | C19: Steel'); is(row(19), [1, 'Category 3', 'Steel', null, null, null, '=A19*2'], 'a cell that is only left out is emptied')
  make(); await edit('moved.xlsx', 'A19: 1 | B19: Category 3\nA13: 1 | B13: North | C13: 12', 'A19: 1 | B19: Category 4\nA13: 1 | B13: North | D13: 12')
  is([row(19), row(13)], [[1, 'Category 4', 'Steel', null, null, 0, '=A19*2'], [1, 'North', null, 12, null, null, null]], 'each row for itself')
  // Only the cell that changes is given: the rest of the row stays. So does a formula that a shorter row does not repeat.
  make(); await edit('moved.xlsx', old, 'C19: Wood'); is(row(19), [1, 'Category 3', 'Wood', null, null, 0, '=A19*2'])
  make(); await edit('moved.xlsx', old + ' | G19: =A19*2', 'A19: 1 | B19: Category 3 | C19: Steel | F19: 3'); is(row(19), [1, 'Category 3', 'Steel', null, null, 3, '=A19*2'])
  // A value beside the lower table stands in the row as if it were in place, so the answer names both cells.
  make(); r = await edit('moved.xlsx', 'Report!B13: North', 'Report!B13: Nord'); ok(/\nC14 under "Price" on the sheet "Report" is empty, and 99\.5 stands in D14, where no heading is\. /.test(r.note), r.note)
  ok(!/under "Region"|C15|D5/.test(r.note), 'rows in place are not named: ' + r.note)
  await edit('moved.xlsx', 'D14: 99.5', 'C14: 99.5\nD14: '); r = await edit('moved.xlsx', 'Report!B13: Nord', 'Report!B13: North'); ok(!/C14/.test(r.note), r.note)
  // The ways to say so: every one of them moves the value, and none writes "A14: 2" into a cell.
  for (const [from, to] of [
    ['D14: 99.5', 'C14: 99.5'], ['Report!D14: 99.5', 'Report!C14: 99.5\nReport!D14:'], ['D14: 99.5', 'C14: 99.5\nD14: (empty)'], ['row 14: 2 | South | 99.5', 'A14: 2 | B14: South | C14: 99.5'], ['2 | South | 99.5', 'A14: 2 | B14: South | C14: 99.5'],
  ]) { make(); await edit('moved.xlsx', from, to); is(row(14), [2, 'South', 99.5, null, null, null, null], from + ' to ' + to) }
  make(); r = await edit('moved.xlsx', 'D14: 99.5', 'C14: 99.5\nD14: 99.5'); ok(/\n99\.5 stands in C14 under "Price" on the sheet "Report" and again in D14/.test(r.note), r.note)
  // The same value in another row is a copy, and a formula that goes to another cell stays where it was too.
  make(); await edit('moved.xlsx', 'C13: 12', 'C14: 12'); is([row(13)[2], row(14)[2]], [12, 12]); await edit('moved.xlsx', 'G19: =A19*2', 'E19: =A19*2'); is([row(19)[4], row(19)[6]], ['=A19*2', '=A19*2'])
}
// Words beside a photo in a cell leave the photo where it is.
async function photo() {
  py(`import docx
from PIL import Image
Image.new("RGB",(20,20),"red").save("p.png"); d=docx.Document(); t=d.add_table(1,2); t.cell(0,0).paragraphs[0].add_run().add_picture("p.png"); t.cell(0,1).text="Anna"; d.save("photo.docx")`)
  const r = await edit('photo.docx', '| Anna', 'Portrait | Anna Berg'); ok(/Portrait \| Anna Berg/.test(r.after), r.after); is(JSON.parse(py('import docx,json; d=docx.Document("photo.docx"); print(json.dumps([len(d.inline_shapes),d.tables[0].cell(0,0).text]))')), [1, 'Portrait'])
}
async function words() {
  py(`import docx
d=docx.Document(); d.add_heading("Terms",1); d.add_heading("Notice",2); p=d.add_paragraph("Either side may end this with "); p.add_run("30 days").bold=True; p.add_run(" notice in writing."); d.add_paragraph("First point",style="List Bullet"); d.add_paragraph("Second point",style="List Bullet"); d.add_heading("Contacts",2)
t=d.add_table(2,2); t.style="Table Grid"; [setattr(t.cell(i,j),"text",x) for i,r in enumerate([["Name","Role"],["Lee Park","Buyer"]]) for j,x in enumerate(r)]
t.cell(1,1).paragraphs[0].runs[0].italic=True; d.sections[0].header.paragraphs[0].text="Draft 1"; d.save("terms.docx")`)
  fs.copyFileSync(at('terms.docx'), at('full.docx'))
  const a = await edit('terms.docx', 'with 30 days notice', 'with 45 days notice'), b = await edit('terms.docx', 'Lee Park | Buyer', 'Lee Park | Buyer\nDana Ortiz | Counsel')
  await edit('terms.docx', 'Second point', 'Second point\nThird point'); await edit('terms.docx', '# Contacts', '# Payment\nPay within 14 days.\n## Contacts'.replace('# Payment', '# Payment')).catch(() => {})
  await edit('terms.docx', 'Draft 1', 'Draft 2')
  const look = JSON.parse(py(`import docx,json; d=docx.Document("terms.docx"); print(json.dumps(dict(runs=[[r.text,bool(r.bold)] for p in d.paragraphs if "Either" in p.text for r in p.runs],rows=[[c.text for c in r.cells] for r in d.tables[0].rows],italic=bool(d.tables[0].cell(2,1).paragraphs[0].runs[0].italic),list=[p.text for p in d.paragraphs if p.style.name=="List Bullet"],heads=[[p.text,p.style.name] for p in d.paragraphs if p.style.name.startswith("Heading")],pay=[p.style.name for p in d.paragraphs if p.text.startswith("Pay within")],top=d.sections[0].header.paragraphs[0].text)))`))
  is(look.runs, [['Either side may end this with ', false], ['45 days', true], [' notice in writing.', false]], a.note); is(look.rows, [['Name', 'Role'], ['Lee Park', 'Buyer'], ['Dana Ortiz', 'Counsel']], b.note)
  ok(look.italic && look.top === 'Draft 2', 'the look of the row above'); is(look.list, ['First point', 'Second point', 'Third point']); ok(look.heads.some(([t, s]) => t === 'Payment' && /Heading/.test(s)) && look.pay.length === 1 && !/Heading/.test(look.pay[0]), JSON.stringify(look))
  // The whole document sent back with changes, and what cannot be done.
  const text = docs.whole((await docs.parts(at('full.docx'))).list), w = await office.apply(at('full.docx'), { content: text.replace('First point\n', '').replace('Buyer', 'Head of buying') }); ok(/took out "First point"/.test(w.note) && /Lee Park \| Head of buying/.test(w.after) && !/First point/.test(w.after), w.note)
  await no('full.docx', { old: 'Lee Park | Head of buying', new: 'Lee Park | Head | of buying' }, /has 2 cells/); await no('full.docx', { old: 'Second point', new: 'Second point' }, /same/); await no('full.docx', { content: 'Only this.' }, /most of the file would be lost/)
}
async function slides() {
  py(`from pptx import Presentation
p=Presentation(); s=p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text="Plan"; f=s.placeholders[1].text_frame; f.text="Cost 5 M"; f.add_paragraph().text="Start in May"; f.paragraphs[0].runs[0].font.bold=True
q=p.slides.add_slide(p.slide_layouts[1]); q.shapes.title.text="Risks"; q.placeholders[1].text_frame.text="Rain"; p.save("deck.pptx")`)
  await edit('deck.pptx', 'Cost 5 M', 'Cost 6 M'); const r = await edit('deck.pptx', 'Rain', 'Rain\nLate steel')
  is(JSON.parse(py('from pptx import Presentation\nimport json; p=Presentation("deck.pptx"); print(json.dumps([[x.text for sh in s.shapes for x in sh.text_frame.paragraphs] for s in p.slides]+[p.slides[0].placeholders[1].text_frame.paragraphs[0].runs[0].font.bold]))')), [['Plan', 'Cost 6 M', 'Start in May'], ['Risks', 'Rain', 'Late steel'], true], r.note)
  await no('deck.pptx', { content: docs.whole((await docs.parts(at('deck.pptx'))).list) + '\n[slide 3]\nMore\n' }, /no slide 3/)
  // Issue 171: the line under the title stood behind the list, so nobody who gave the lines of a slide in their order found them.
  const pro = require('../app/pro-workbench.cjs'), made = await pro.docAnalytics({ action: 'build_slides', outputPath: 'sun.pptx', slides: [{ title: 'Sun for all', subtitle: 'Power', bullets: ['One', 'Two'] }, { title: 'The answer', subtitle: 'Shared grids', bullets: ['Fifty homes on one grid', 'Batteries in every street', 'An app for all'] }, { title: 'The ask', bullets: ['One', 'Money'] }] }, dir)
  ok(made.created, JSON.stringify(made)); const said = async () => docs.whole((await docs.parts(at('sun.pptx'))).list).split('[slide 2]')[1].split('[slide 3]')[0].trim().split('\n')
  is(await said(), ['The answer', 'Shared grids', 'Fifty homes on one grid', 'Batteries in every street', 'An app for all'], 'the order in which a slide is read')
  await edit('sun.pptx', 'An app for all\n- Fifty homes on one grid\nThe answer', 'An app for you\n- Sixty homes on one grid\nOur answer')
  is(await said(), ['Our answer', 'Shared grids', 'Sixty homes on one grid', 'Batteries in every street', 'An app for you'], 'lines in another order, with dots of their own')
  await edit('sun.pptx', '[slide 2]\nOur answer\nShared grids\nSixty homes on one grid\nBatteries in every street\nAn app for you', '[slide 2]\nUnit economics\nPayback in 4.2 years\n• A system costs $18,500\n• It saves $4,400 a year')
  is(await said(), ['Unit economics', 'Payback in 4.2 years', 'A system costs $18,500', 'It saves $4,400 a year'], 'fewer lines')
  await edit('sun.pptx', 'It saves $4,400 a year\nA system costs $18,500', 'It saves $4,500 a year\nA system costs $18,000\nThe loan costs $300')
  ok((await said()).includes('The loan costs $300') && (await said()).length === 5, 'one line more')
  await no('sun.pptx', { old: 'Unit economics\nSomething else\nThe loan costs $300', new: 'a\nb\nc' }, /Slide 2 holds these lines[^]*Unit economics\nPayback in 4\.2 years/)
  // A slide in the form that build_slides takes is the same slide.
  const spec = (title, subtitle, ...bullets) => JSON.stringify({ title, subtitle, bullets, image: '' })
  const third = async (o, n) => { const r = await pro.docAnalytics({ action: 'build_slides', outputPath: 'grid.pptx', overwrite: true, slides: [{ title: 'Grid', bullets: ['One', 'Two'] }, { title: 'Our Solution', subtitle: 'Solar and storage', bullets: ['Ready in 6 months', 'An app for all'] }] }, dir); ok(r.created, JSON.stringify(r)); await edit('grid.pptx', o, n); return docs.whole((await docs.parts(at('grid.pptx'))).list).split('[slide 2]')[1].trim().split('\n') }
  is(await third(spec('Our Solution', 'Solar and storage', 'Ready in 6 months', 'An app for all'), spec('Our Solution', 'Solar and storage', 'Ready in 6 months', 'Payback in 4.2 years')), ['Our Solution', 'Solar and storage', 'Ready in 6 months', 'Payback in 4.2 years'], 'a slide as JSON')
  is(await third('"bullets": ["Ready in 6 months", "An app for all"]', '"bullets": ["Ready in 6 months", "An app for all", "Payback in 4.2 years"]'), ['Our Solution', 'Solar and storage', 'Ready in 6 months', 'An app for all', 'Payback in 4.2 years'], 'a part of it with one line more')
  is(await third(spec('Our Solution', 'A line that is not there', 'Ready in 6 months', 'An app for all'), spec('Unit economics', 'A line that is not there', 'Payback in 4.2 years', 'An app for all')), ['Unit economics', 'Solar and storage', 'Payback in 4.2 years', 'An app for all'], 'a line that the slide does not have is left out')
  await no('grid.pptx', { old: JSON.stringify({ title: 'Unit economics', bullets: ['Payback in 4.2 years'] }), new: spec('Unit economics', '', 'Payback in 4.2 years') }, /hold the same lines[^]*Slide 2 holds these lines:\nUnit economics\nSolar and storage/)
  // Issue 171: a slide with all new words and one line more than before. Every line has to stand in the box of the one that it replaces: once all six
  // stood in the title. The table of another slide came as a list in a list, and its cells showed the code.
  const table = [{ headers: ['Stream', 'Year 1'], rows: [['Setup', '$1.2M'], ['Service', '$0.3M']] }], boxes = (n) => JSON.parse(py(`from pptx import Presentation
import json; s=Presentation("solar.pptx").slides[${n}]; print(json.dumps([[p.text for p in x.text_frame.paragraphs if p.text] for x in s.shapes if x.has_text_frame and x.text_frame.text]+[[c.text for c in r.cells] for x in s.shapes if x.has_table for r in x.table.rows]))`))
  const solar = async (o, n) => { const r = await pro.docAnalytics({ action: 'build_slides', outputPath: 'solar.pptx', overwrite: true, slides: [{ title: 'Solar', bullets: ['One', 'Two'] }, { title: 'Our Solution', subtitle: 'Resilient grids', bullets: ['Batteries for 12 hours', 'Smart balancing', 'An app for residents'] }, { title: 'Business', subtitle: 'Streams', bullets: ['Fees'], table }] }, dir); ok(r.created, JSON.stringify(r)); if (o) await edit('solar.pptx', o, n); return boxes(1) }
  const were = ['Our Solution', 'Resilient grids', ['Batteries for 12 hours', 'Smart balancing', 'An app for residents']], fresh = ['Unit Economics', 'Payback in 4.2 years', 'Costs: $0.12 for each kWh', 'Return: 138% in 20 years', 'Break even at 2,100 kWh', 'No debt'], full = [['Unit Economics'], ['Payback in 4.2 years'], fresh.slice(2)]
  is(await solar(spec(were[0], were[1], ...were[2]), spec(...fresh)), full, 'a slide in the form of build_slides'); is(boxes(2).slice(-3), [['Stream', 'Year 1'], ['Setup', '$1.2M'], ['Service', '$0.3M']], 'a table in a list')
  is(await solar(were.flat().join('\n'), fresh.join('\n')), full, 'the lines of a slide'); is(await solar('[slide 2]\n' + were.flat().join('\n'), '[slide 2]\n' + fresh.join('\n')), full, 'with the name of the slide')
  is(await solar('Batteries for 12 hours', 'Costs are low\nThe sun is free'), [['Our Solution'], ['Resilient grids'], ['Costs are low', 'The sun is free', 'Smart balancing', 'An app for residents']], 'one line by two others')
  is(await solar(were.flat().join('\n'), fresh.slice(0, 3).join('\n')), [['Unit Economics'], ['Payback in 4.2 years'], ['Costs: $0.12 for each kWh']], 'fewer lines')
  is(await solar('Resilient grids\nBatteries for 12 hours', 'Batteries for 12 hours'), [['Our Solution'], ['Batteries for 12 hours', 'Smart balancing', 'An app for residents']], 'a line less')
  // A deck that a script left like that is named, and an ordinary one is not.
  const faults = (f, code) => { py(`from pptx import Presentation\nfrom pptx.util import Inches\np=Presentation(); s=p.slides.add_slide(p.slide_layouts[1]); t=s.shapes.title.text_frame; b=s.placeholders[1].text_frame; g=lambda *r: [setattr(c, "text", str(v)) for q in [s.shapes.add_table(len(r), len(r[0]), Inches(1), Inches(4), Inches(6), Inches(1)).table] for a, row in zip(q.rows, r) for c, v in zip(a.cells, row)]\n${code}\np.save("${f}")`); return require('../app/defects.cjs').defects(at(f), { asked: 'a deck' }).join('; ') }
  ok(/whole list inside of a title.*slide 1 \("Unit" and 3 more lines\)/.test(faults('t1.pptx', 't.text="Unit\\nPayback\\nCost\\nReturn"')), 'a list in the title'); is(faults('t2.pptx', 't.text="A long title\\nand its second line"; b.text="One\\nTwo\\nThree\\nFour"; g(["A","B"],["[draft]","1, 2"])'), '', 'two lines in a title')
  ok(/shows the code of a list in 2 cells/.test(faults('t3.pptx', 't.text="T"; g([["Stream","Year 1"], [["Setup","$1"],["Fee",2]]],["x","y"])')), 'code in a table')
  ok(/says "4\.2 years \(54 months\)", but 4\.2 times 12 is 50\.4/.test(faults('t4.pptx', 't.text="T"; b.text="Payback: 4.2 years (54 months) at current rates"')), 'one time said in two ways')
  for (const said of ['4.2 years (50 months)', '4.2 years (about 51 months)', '1.5 hours (90 minutes)', '2 years (24 months)', '3 years (30 months of it paid)', '2 years (6 months free)', '1 to 2 years (18 months)', '2.5 hours, 30 minutes']) is(faults('t5.pptx', `t.text="T"; b.text="Payback in ${said}."`), '', said)
  // The same words in every box, as a script leaves them that goes through all shapes.
  const own = require('../app/as-asked.cjs'), wrong = require('../app/defects.cjs'), code = (all) => `from pptx import Presentation\np=Presentation("sun.pptx")\nfor sh in p.slides[1].shapes:\n    if ${all ? 'hasattr(sh, "text_frame")' : 'sh.has_text_frame and "4.2" in sh.text_frame.text'}:\n        sh.text_frame.text = "Payback in 4.2 years for every single home"\np.save("sun.pptx")`
  const since = Date.now(), look = (all) => { py(code(all)); own.note(at('sun.pptx'), code(all), 'put the payback of 4.2 years on slide 2', since); return wrong.defects(at('sun.pptx'), { asked: 'put the payback of 4.2 years on slide 2' }).join('; ') }
  is(look(false), '', 'one box is changed'); ok(/shows the same words in \d boxes of slide 2/.test(look(true)), 'every box is changed')
}
// 165: "Category | Type | Amount" came back as "Category | Type | Date | Amount". Written cell by cell the amounts stood under "Date", and later
// every sum was 0. A new heading between the old ones is a new column.
async function columns() {
  py(`import openpyxl, datetime
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Font, PatternFill
from openpyxl.worksheet.table import Table
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.workbook.defined_name import DefinedName
def budget(name, title=False, table=False):
    w=openpyxl.Workbook(); s=w.active; s.title="Q3 Budget"
    if title: s.append(["Third quarter"]); s.merge_cells("A1:C1")
    for r in (["Category","Type","Amount"],["Salary","Income",5400],["Contract","Income",950],["Rent","Expense",1850],["Groceries","Expense",705]): s.append(r)
    n=1+title
    for c in s[n]: c.font=Font(bold=True); c.fill=PatternFill("solid",fgColor="1F3A5F")
    for r in range(n+1,n+5): s.cell(r,3).number_format="$#,##0.00"
    s.column_dimensions["A"].width=20; s.column_dimensions["C"].width=17
    c=BarChart(); c.add_data(Reference(s,min_col=3,min_row=n,max_row=n+4),titles_from_data=True); c.set_categories(Reference(s,min_col=1,min_row=n+1,max_row=n+4)); s.add_chart(c,"F2")
    v=DataValidation(type="decimal",operator="greaterThan",formula1="0"); v.add(f"C{n+1}:C{n+4}"); s.add_data_validation(v)
    w.defined_names["Spent"]=DefinedName("Spent",attr_text=f"'Q3 Budget'!$C\${n+1}:$C\${n+4}")
    if table: s.add_table(Table(displayName="Plan",ref=f"A{n}:C{n+4}"))
    o=w.create_sheet("Summary")
    for r in (["Metric","Total"],["Income","=SUMIF('Q3 Budget'!B:B,\\"Income\\",'Q3 Budget'!C:C)"],["Expenses",f"=SUMIF('Q3 Budget'!$B\${n+1}:$B\${n+4},\\"Expense\\",'Q3 Budget'!$C\${n+1}:$C\${n+4})"],["Net","=B2-B3"],["Note",'="see C:C and C2"&LEFT(C1,0)']): o.append(r)
    w.save(name)
budget("q3.xlsx"); budget("title.xlsx", True); budget("table.xlsx", False, True); budget("all.xlsx"); budget("last.xlsx"); budget("words.xlsx"); budget("list.xlsx"); budget("list2.xlsx")
w=openpyxl.Workbook(); s=w.active; s.title="Costs"
for r in (["Item","Price"],["Desk","2026-01-02",300],["Chair","2026-01-05",120],["Lamp","2026-01-06",40]): s.append(r)
w.save("short.xlsx")
def two(name, second):
    w=openpyxl.Workbook(); s=w.active; s.title="Both"
    for r in (["Income","Amount"],["Salary",5400],["Total","=SUM(B2:B2)"],[None],second,["Rent",1850],["Food",700],["Total","=SUM(B6:B7)"],[None],["Note","paid in cash"]): s.append(r)
    w.save(name)
two("other.xlsx",["Costs","Budget"]); two("same.xlsx",["Income","Amount"])`)
  const old = 'row 1: Category | Type | Amount', now = 'row 1: Category | Type | Date | Amount', q3 = (f) => cells(f, 'Q3 Budget'), sums = (f) => cells(f, 'Summary').slice(1).map((r) => r[1])
  const r = await edit('q3.xlsx', old, now)
  is(q3('q3.xlsx').slice(0, 3), [['Category', 'Type', 'Date', 'Amount'], ['Salary', 'Income', null, 5400], ['Contract', 'Income', null, 950]], r.note)
  is(sums('q3.xlsx'), ["=SUMIF('Q3 Budget'!B:B,\"Income\",'Q3 Budget'!D:D)", "=SUMIF('Q3 Budget'!$B$2:$B$5,\"Expense\",'Q3 Budget'!$D$2:$D$5)", '=B2-B3', '="see C:C and C2"&LEFT(C1,0)'], 'the sums go along, and other sheets and texts stay')
  ok(/new column "Date" \(column C\)\. "Amount" with all its values is column D/.test(r.note) && /"Date" is still empty in C2 to C5/.test(r.note) && /Income \| 6350/.test(r.after) && /Net \| 3795/.test(r.after), r.note + r.after)
  is(JSON.parse(py(`import openpyxl,json,zipfile,re
w=openpyxl.load_workbook("q3.xlsx"); s=w["Q3 Budget"]; z=zipfile.ZipFile("q3.xlsx"); x=z.read("xl/charts/chart1.xml").decode()
print(json.dumps([sorted(set(re.findall(r"<(?:c:)?f>([^<]+)<",x))), str(s.data_validations.dataValidation[0].sqref), w.defined_names["Spent"].attr_text, s["C1"].fill.fgColor.rgb, s["D2"].number_format, s.column_dimensions["D"].width, z.testzip()]))`)), [["'Q3 Budget'!$A$2:$A$5", "'Q3 Budget'!$D$2:$D$5", "'Q3 Budget'!D1"], 'D2:D5', "'Q3 Budget'!$D$2:$D$5", '001F3A5F', '$#,##0.00', 17, null], 'chart, checks, names and looks go along')
  // The next steps of that job: a row with a day, and the days of the others.
  const add = await edit('q3.xlsx', 'row 5: Groceries | Expense | 705', 'row 5: Groceries | Expense | 2026-07-08 | 705\nrow 6: Car insurance | Expense | 2026-07-25 | 165')
  is(q3('q3.xlsx').slice(4), [['Groceries', 'Expense', '2026-07-08 00:00:00', 705], ['Car insurance', 'Expense', '2026-07-25 00:00:00', 165]], add.note); ok(/Expenses \| 2720/.test(add.after) && /Net \| 3630/.test(add.after), add.after)
  // All in one edit, under a title, and in a table of Excel.
  const all = await edit('all.xlsx', old + '\nrow 2: Salary | Income | 5400', now + '\nrow 2: Salary | Income | 2026-07-01 | 5400'); is(q3('all.xlsx')[1], ['Salary', 'Income', '2026-07-01 00:00:00', 5400], all.note); ok(/still empty in C3 to C5/.test(all.note), all.note)
  await edit('title.xlsx', 'row 2: Category | Type | Amount', 'row 2: Category | Date | Type | Note | Amount'); is(q3('title.xlsx').slice(0, 3), [['Third quarter', null, null, null, null], ['Category', 'Date', 'Type', 'Note', 'Amount'], ['Salary', null, 'Income', null, 5400]]); is(sums('title.xlsx')[0], "=SUMIF('Q3 Budget'!C:C,\"Income\",'Q3 Budget'!E:E)")
  is(py('import openpyxl; w=openpyxl.load_workbook("title.xlsx"); print(w["Q3 Budget"].merged_cells.ranges)').includes('A1:E1'), true, 'the title still spans the table')
  await edit('table.xlsx', old, now); is(JSON.parse(py('import openpyxl,json; t=openpyxl.load_workbook("table.xlsx")["Q3 Budget"].tables["Plan"]; print(json.dumps([t.ref,[c.name for c in t.tableColumns],t.autoFilter.ref if t.autoFilter else t.ref]))')), ['A1:D5', ['Category', 'Type', 'Date', 'Amount'], 'A1:D5'])
  // The headings and a row as a list, the way build_spreadsheet takes them.
  await edit('list.xlsx', 'headers: ["Category", "Type", "Amount"]', 'headers: ["Category", "Type", "Date", "Amount"]'); is(q3('list.xlsx').slice(0, 2), [['Category', 'Type', 'Date', 'Amount'], ['Salary', 'Income', null, 5400]])
  await edit('list2.xlsx', '["Groceries", "Expense", 705]', '["Groceries", "Expense", 705],\n["Phone", "Expense", 40]'); is(q3('list2.xlsx').slice(4, 6), [['Groceries', 'Expense', 705], ['Phone', 'Expense', 40]])
  await no('list2.xlsx', { old: 'headers: ["Category", "Colour"]', new: 'headers: ["Category", "Size"]' }, /does not stand in it/)
  // The same amounts with the sign of the money: they stay numbers and get the look. The whole file as the app tells it is no text of the file.
  const form = (f) => JSON.parse(py(`import openpyxl,json; w=openpyxl.load_workbook("${f}"); print(json.dumps([[c.value, c.number_format] for s in w for r in s for c in r if c.column_letter in "BC" and c.row > 1 and not (isinstance(c.value, str) and c.value[0] != "=")]))`))
  py('import openpyxl; w=openpyxl.load_workbook("list2.xlsx")\nfor s in w:\n  for r in s:\n    for c in r: c.number_format="#,##0.00"\nw.save("signs.xlsx")')
  const paid = await edit('signs.xlsx', 'sheet "Q3 Budget", 6 rows: Category | Type | Amount / Salary | Income | 5400 / Contract | Income | 950', 'sheet "Q3 Budget", 6 rows: Category | Type | Amount (currency $#,##0.00) / Salary | Income | $5,400.00 / Contract | Income | $950.00')
  ok(/have a currency format with \$ now/.test(paid.note) && q3('signs.xlsx')[1][2] === 5400 && form('signs.xlsx').filter(([v]) => typeof v === 'number').every(([, f]) => /\$/.test(f)), JSON.stringify(form('signs.xlsx')))
  await no('signs.xlsx', { old: 'sheet "Q3 Budget", 6 rows: Category / Salary | Income | 5400', new: 'sheet "Q3 Budget", 6 rows: Category / Salary | Income | $5,400.00' }, /show the sign \$ already/)
  for (const [a, b] of [['5400', '$5,400.50'], ['7777', '$7,777.00'], ['1234567', '$1,234,568.00']]) await no('signs.xlsx', { old: 'sheet "Q3 Budget", 6 rows: Category / Salary | Income | ' + a, new: 'sheet "Q3 Budget", 6 rows: Category / Salary | Income | ' + b }, /does not stand in it/)
  await edit('signs.xlsx', 'Salary | Income | 5400', 'Salary | Income | $5,600.00'); is(q3('signs.xlsx')[1], ['Salary', 'Income', 5600], 'another amount is a new value')
  // No new column: a new name, one more at the end, and a heading that was missing above values that are there.
  await edit('last.xlsx', old, 'row 1: Category | Type | Amount | Date'); is(q3('last.xlsx').slice(0, 2), [['Category', 'Type', 'Amount', 'Date'], ['Salary', 'Income', 5400, null]])
  await edit('words.xlsx', old, 'row 1: Category | Kind | Amount'); is(q3('words.xlsx')[0], ['Category', 'Kind', 'Amount'])
  await edit('short.xlsx', 'row 1: Item | Price', 'row 1: Item | Bought | Price').catch((e) => e); is(cells('short.xlsx', 'Costs').slice(1, 3), [['Desk', '2026-01-02', 300], ['Chair', '2026-01-05', 120]], 'values under a missing heading stay where they are')
  // Another table below.
  await no('other.xlsx', { old: 'row 1: Income | Amount', new: 'row 1: Income | Date | Amount' }, /other table from row 5 on \(Costs \| Budget\).*Income \| Amount \| Date/)
  await edit('same.xlsx', 'row 1: Income | Amount\nrow 2: Salary | 5400', 'row 1: Income | Date | Amount\nrow 2: Salary | 2026-07-01 | 5400'); is(cells('same.xlsx', 'Both').filter((x) => x[0]), [['Income', 'Date', 'Amount'], ['Salary', '2026-07-01 00:00:00', 5400], ['Total', null, '=SUM(C2:C2)'], ['Income', 'Date', 'Amount'], ['Rent', null, 1850], ['Food', null, 700], ['Total', null, '=SUM(C6:C7)'], ['Note', null, 'paid in cash']])
}
// Income in rows 2 and 3, expenses from row 4 on, each with a sum of its own: a new row between them belongs to the side that its words name.
async function between() {
  const make = () => py(`import openpyxl
w=openpyxl.Workbook(); s=w.active; s.title="T"
for r in [["Type","Category","Amount"],["Income","Salary",5400],["Income","Consulting",950],["Expense","Rent",1950],["Expense","Groceries",420]]: s.append(r)
t=w.create_sheet("Summary")
for r in [["Metric","Value"],["Total Income","=SUM(T!C2:C3)"],["Total Expenses","=SUM(T!C4:C5)"]]: t.append(r)
w.save("between.xlsx")`)
  const sums = () => JSON.parse(py('import openpyxl,json; print(json.dumps([c.value for c in openpyxl.load_workbook("between.xlsx")["Summary"]["B"]][1:]))'))
  for (const [old, added, want] of [
    ['row 4: Expense | Rent | 1950', 'row 4: Expense | Car insurance | 165\nrow 5: Expense | Rent | 1950', ['=SUM(T!C2:C3)', '=SUM(T!C4:C6)']],
    ['row 3: Income | Consulting | 950', 'row 3: Income | Consulting | 950\nrow 4: Expense | Car insurance | 165', ['=SUM(T!C2:C3)', '=SUM(T!C4:C6)']],
    ['row 3: Income | Consulting | 950', 'row 3: Income | Consulting | 950\nrow 4: Income | Tips | 40', ['=SUM(T!C2:C4)', '=SUM(T!C5:C6)']],
    ['row 5: Expense | Groceries | 420', 'row 5: Expense | Groceries | 420\nrow 6: Expense | Phone | 40', ['=SUM(T!C2:C3)', '=SUM(T!C4:C6)']],
  ]) { make(); const r = await edit('between.xlsx', old, added); is(sums(), want, r.note) }
}
// Borders and colors can carry the meaning, and the text has none of them. The reader says so and names the way that shows them.
async function looks() {
  py(`import openpyxl, docx, pptx
from openpyxl.styles import Border, Side
w=openpyxl.Workbook(); s=w.active; s.title="Runs"; s.append(["8:30","JOB-1","JOB-2"])
s["B1"].border=Border(top=Side(style="double",color="1F3864")); s["C1"].border=Border(right=Side(style="dashDot",color="1F3864")); w.save("ink.xlsx"); w.save("ink.xlsm")
for i in range(5000): s.append([i,"some words here"])
w.save("ink-long.xlsx")
d=docx.Document(); d.add_paragraph().add_run("late").font.color.rgb=docx.shared.RGBColor(255,0,0); d.save("ink.docx")
p=pptx.Presentation(); p.slides.add_slide(p.slide_layouts[5]).shapes.title.text="Hi"; p.save("ink.pptx")`)
  fs.writeFileSync(at('ink.rtf'), '{\\rtf1 plain}')
  const first = async (f) => (await docs.text(at(f))).split('\n')[0]
  for (const [f, by] of [['ink.xlsx', 'openpyxl'], ['ink.xlsm', 'openpyxl'], ['ink-long.xlsx', 'openpyxl'], ['ink.docx', 'python-docx'], ['ink.pptx', 'python-pptx']]) {
    const top = await first(f)
    const told = (s) => /Bold, italic, underline, borders, colors, fonts[^.]* are not in this text, and read_any does not give them either\./.test(s) && s.includes(`in run_python with ${by} and look at `)
    ok(told(top) && top.endsWith(']'), f + ': ' + top)
    // 317: doc_analytics gave the same text without a word about it, and values that hung on bold and underlined cells were guessed.
    for (const how of [{}, { find: 'late, Hi, JOB-1' }, { pages: '1' }, { pages: '99' }]) { const line = (await docs.view(at(f), how)).split('\n')[0]; ok(told(line) && line.endsWith('.'), `317: ${f} ${JSON.stringify(how)}: ${line}`) }
  }
  ok(!/borders/.test(await first('ink.rtf') + await docs.view(at('ink.rtf'))), 'only where one of the three opens the file')
  for (const said of [await first('ink.docx'), await docs.view(at('ink.docx'))]) ok(/look at run\.text with run\.bold, run\.italic, run\.underline,.* row of doc\.tables/.test(said), '317: a Word file names bold, italic, underline and the cells of tables')
  // Where the text itself names such a look, the words with a look are listed behind it. Measured: no note made the model look them up without fail.
  py(`import docx
from docx.enum.text import WD_COLOR_INDEX, WD_UNDERLINE
def save(name, rule):
    d=docx.Document(); d.add_paragraph("Menu"); d.add_paragraph(rule); g=d.add_table(rows=2,cols=3); t=g.rows[0].cells
    t[0].paragraphs[0].add_run("Stew"); r=t[1].paragraphs[0]; r.add_run("Mush").underline=True; r.add_run("room pie").underline=True; r.add_run(" big"); t[2].paragraphs[0].add_run("Cod").underline=WD_UNDERLINE.NONE
    n=g.rows[1].cells[2].add_table(rows=1,cols=2).rows[0].cells; n[0].paragraphs[0].add_run("Rice").bold=True; n[1].text="Peas"
    p=d.add_paragraph("Then "); p.add_run("late ",style="Strong"); r=p.add_run("not",style="Strong"); r.bold=False; r=p.add_run(" gone"); r.font.strike=True; r.font.double_strike=False; r.italic=True; p.add_run(" new").font.highlight_color=WD_COLOR_INDEX.YELLOW
    d.save(name+".docx")
save("rule","Take the underlined item."); save("plan","A bold new plan, as highlighted last year."); save("rule-long","Take the item in bold. "+"Some more words. "*6000)
d=docx.Document(); d.add_paragraph("Take the item in bold."); [d.add_paragraph().add_run("x"*90) for i in range(3)]; d.save("none.docx")
d.add_paragraph().add_run("y"*9000).italic=True
for i in range(200): d.add_paragraph().add_run("Line %d "%i+"x"*90).bold=True
d.save("many.docx")`)
  const LONG = ('Take the item in bold. ' + 'Some more words. '.repeat(6)).slice(0, 80) + '…', drawn = ['Table under "Take the underlined item.", each look from the left column to the right:', '- underlined: Mushroom pie (in "Mushroom pie big", upper row, column 2)', 'Table 2 under "Take the underlined item.", each look from the left column to the right:', '- bold: Rice (row 1, column 1)', '- bold: late (in "Then late not gone new")', '- italic, struck out: gone (in "Then late not gone new")', '- highlighted: new (in "Then late not gone new")']
  for (const [f, word] of [['rule.docx', 'underlined'], ['rule-long.docx', 'in bold']]) for (const how of [null, {}, { find: 'menu' }, { pages: '1' }]) {
    const said = (await (how ? docs.view(at(f), how) : docs.text(at(f)))).trimEnd(), [, tail] = said.split(`[This text speaks of "${word}". `)
    is(tail?.split('\n').slice(1), drawn.map((l) => (f === 'rule.docx' ? l : l.replace(/under "[^"]*"/, 'under "' + LONG + '"'))), `317: ${f} ${JSON.stringify(how)}`)
  }
  for (const f of ['plan.docx', 'none.docx', 'ink.docx']) for (const said of [await docs.text(at(f)), await docs.view(at(f))]) ok(!/This text speaks/.test(said), '317: not where no look is meant or none is there: ' + f)
  // Five cards with a table each, and a rule that names a look and a row: one line for each cell held the same, and the 4B took the other row in 4 of 5 cards.
  py(`import docx
d=docx.Document()
for k,(title,rows) in enumerate([("Card A",[["QF/i","508/u","9/b"],["LM/i","382/u","6/b"]]),("Card B",[["Ash/u","Society/i","288/bi"],["Wych/i","Fellow/u","731/u"]])]):
    d.add_heading(title,2); d.add_paragraph("Parts of the name."); g=d.add_table(rows=2,cols=3)
    for r,row in enumerate(rows):
        for c,v in enumerate(row):
            t,look=v.split("/"); run=g.cell(r,c).paragraphs[0].add_run(t); run.bold="b" in look or None; run.italic="i" in look or None; run.underline="u" in look or None
g=d.add_table(rows=3,cols=2)
for c,col in enumerate([["Prefix","HV","KP"],["File","14","22"]]):
    for r,v in enumerate(col): g.cell(r,c).paragraphs[0].add_run(v)
g.cell(0,0).paragraphs[0].runs[0].underline=True; g.cell(0,1).paragraphs[0].runs[0].italic=True
g=d.add_table(rows=1,cols=2); g.cell(0,0).paragraphs[0].add_run("Sum").bold=True
g=d.add_table(rows=300,cols=1)
for i in range(300): g.cell(i,0).paragraphs[0].add_run("Value %d"%i).bold=True
d.add_paragraph("Take the ITALIC item in each column."); d.save("cards.docx")`)
  is((await docs.view(at('cards.docx'))).split('The words with such a look are:]\n')[1]?.trimEnd().split('\n').map((l) => l.replace(/(Value 1 .*?), Value 2 .* and (\d+) more/, '$1 and more')), ['Table under "Card A", each look from the left column to the right:', '- bold: 9 (upper row, column 3), 6 (lower row, column 3)', '- italic: QF (upper row, column 1), LM (lower row, column 1)', '- underlined: 508 (upper row, column 2), 382 (lower row, column 2)',
    'Table under "Card B", each look from the left column to the right:', '- bold: 288 (upper row, column 3)', '- italic: Wych (lower row, column 1), Society (upper row, column 2), 288 (upper row, column 3)', '- underlined: Ash (upper row, column 1), Fellow (lower row, column 2), 731 (lower row, column 3)',
    'Table 2 under "Card B", each look from the left column to the right:', '- italic: File (row 1, column 2, below it 14 (upper) and 22 (lower))', '- underlined: Prefix (row 1, column 1, below it HV (upper) and KP (lower))',
    'Table 3 under "Card B", each look from the left column to the right:', '- bold: Sum (row 1, column 1)', 'Table 4 under "Card B", each look from the left column to the right:', '- bold: Value 0 (row 1, column 1), Value 1 (row 2, column 1) and more in this table'], '317: the looks of a table stand together, by column')
  for (const said of [await docs.view(at('cards.docx')), await docs.text(at('cards.docx'))]) ok(/words are listed at the end\. Borders, colors, fonts and other looks are not in this text/.test(said.split('\n')[0]), '317: nobody is sent to look up what is listed')
  // The model had this list and wrote all values in one go, with the other row in 3 of 5 runs. So the change says what the new lines have taken, beside the rule.
  const taken = (old, now) => edit('cards.docx', old, now).then((r) => /\nThe edit is saved\. What (?:this line takes|these lines take) from[^]*$/.exec(r.note)?.[0] || '')
  py(`import docx
d=docx.Document("cards.docx")
for t in ["Code: none","Name: none","Report: none","Plain: none","Card A, my decision. Some words before. The first part is the ITALIC item in the UPPER row. The second is the underlined item in the LOWER row. Write them with a space.","Card B, take the italic item in each column."]: d.add_paragraph(t)
d.save("cards.docx")`)
  is(await taken('Code: none', 'Code: QF 508/9'), `
The edit is saved. What this line takes from the table, with the look and the row that each item really has:
- Code: QF 508/9
  508 DOES NOT FIT: it is underlined in the upper row. The rule says: The second is the underlined item in the LOWER row. That is 382 (lower row), so 382 belongs where 508 stands.
  How it is written, says the note: Write them with a space. The line has QF, then " ", then 508, then "/", then 9.
Correct the line that does not fit with edit now, before anything else.`, '317: what a line has taken, beside the rule')
  // One right line of five was taken for a refused edit, and the other four were never written.
  ok(/\nThe edit is saved\. What [^]*\n- Code: QF 382\/6\n {2}It has QF [^]*\n {2}The rule: The first part is the ITALIC item in the UPPER row\. [^]*\nCompare the look/.test((await edit('cards.docx', 'Code: QF 508/9', 'Code: QF 382/6')).note), '317: an item without a rule stays for the model')
  const both = await taken('Name: none\nReport: none', 'Name: Wych Society No 288\nReport: HV/22')
  ok(/^- Name: Wych Society No 288\n {2}It fits its rule: Wych \(italic, lower row\), Society \(italic, upper row\), 288 \((?:bold and italic|italic and bold), upper row\)\.$/m.test(both), '317: ' + both)
  ok(/^- Report: HV\/22\n {2}It has HV \(upper row, under the underlined heading Prefix; the lower row has KP\), 22 \(lower row, under the italic heading File; the upper row has 14\)\./m.test(both), '317: a heading with a look ' + both)
  // "QF 508/382": both numbers of one column. And a line that stays wrong is told again behind the next edit, whatever that one changes.
  const two_ = await taken('Code: QF 382/6', 'Code: QF 508/382 6'), later = await taken('Plain: none', 'Plain: nothing'), mended = await taken('Code: QF 508/382 6', 'Code: QF 382/6'), after = await taken('Plain: nothing', 'Plain: none')
  ok(/That is 382 \(lower row\), which the line has too, so 508 is one too many: take it out\.\n {2}How it is written, says the note: Write them with a space\. The line has QF, [^\n]*\nCorrect the line/.test(two_), '317: an item too many ' + two_)
  ok(/\n- Code: QF 508\/382 6\n {2}508 DOES NOT FIT[^]*\nCorrect the line that does not fit/.test(later), '317: a wrong line stays open ' + later)
  ok(!/DOES NOT FIT/.test(mended) && after === '', '317: until it is right ' + mended + after)
  const all = await taken('Name: Wych Society No 288', 'Name: Wych Society No. 288'); ok(/\nNothing is to be corrected here\. Go on with what is still to do\.$/.test(all), '317: a right line is no refusal ' + all)
  // The app judges only what is plain. An exception, or a rule that leaves two items, is for the model.
  const { read, fits } = require('../app/by-looks.cjs'), cell = (text, row, col, look, by = '') => ({ text, row, col, by, looks: [look] }), two = (rows) => rows.flatMap(([a, b, c, d], i) => [cell(a, 'upper row', i + 1, b), cell(c, 'lower row', i + 1, d)])
  const marked = two([['QF', 'italic', 'LM', 'italic'], ['508', 'underlined', '382', 'underlined'], ['9', 'bold', '6', 'bold']]), dates = two([['17', 'italic', '9', 'bold'], ['March', 'italic', 'May', 'underlined'], ['2054', 'italic', '2063', 'underlined']])
  const headed = [['HV', 'KP', 'underlined'], ['2031', '2027', 'bold'], ['14', '22', 'italic']].flatMap(([a, b, l], i) => [cell(a, 'upper row', i + 1, l, 'h' + i), cell(b, 'lower row', i + 1, l, 'h' + i)])
  const struck = [...two([['31', 'struck out', '30', 'bold'], ['March', 'struck out', 'June', 'bold']]), cell('2031', 'upper row', 3, 'bold'), cell('2028', 'lower row', 3, 'struck out')]
  const picks = (items, note) => { const s = note.split(/(?<=[.!?])\s+/), parts = read({ all: s, says: s.filter((x) => /bold|italic|underlined|struck/i.test(x)) }); return items.filter((x) => fits(x, items, parts) === true).map((x) => x.text).join(' ') }
  for (const [items, want, note] of [[marked, 'QF 382 6', 'Take the italic one from the top row, the underlined one from the bottom row, and the bold one from the bottom row.'], [dates, '9 March 2063', 'Neither row is the date. The day is the BOLD item in the FIRST column, the month is the ITALIC item in the SECOND column, and the year is the UNDERLINED item in the THIRD column.'],
    [dates, '17 March 2054', 'For Card B, take the one ITALIC item in each column, working from the left column to the right.'], [headed, 'HV 2031 22', 'The printing of each column heading chooses a row. An UNDERLINED or BOLD heading means take the UPPER cell in that column. An ITALIC heading means take the LOWER cell.'],
    [headed, 'HV 2031 22', 'Where the header is italic use the second row, and where the header is bold or underlined use the first row.'], [dates, '', 'Take the italic item in each column, except in the third column.'], [dates, '', 'Take the italic item in each column. In the third column take the lower cell.'],
    [headed, 'KP 2027 14', 'Bold heading: lower cell. Underlined heading: lower cell. Italic heading: upper cell.'], [headed, 'KP 2031 22', 'Take the top cell if its title is bold, otherwise the bottom one.'], [headed, 'KP 2031 22', 'If the heading is bold, take the upper cell. Otherwise the lower cell.'],
    [dates, '9 March 2054', 'In the lower row, take the bold item in column 1; in the upper row, take the italic item in column 2 and the italic item in column 3.'], [dates, '', 'Take the italic item in each column, otherwise the lower one.'],
    [dates, '', 'Do not take the italic item. Take the other one.'], [headed, '', 'Take the italic item.'], [headed, '', 'A bold and underlined heading means the upper cell.'], [headed, 'HV 2031 22', 'If the heading is italic we go with the second line below it, if it is bold or underlined with the first.'], [marked, '', 'Whatever is underlined was wrong, so take the other one in that column.'],
    [struck, '', 'Slip 4: whatever is struck out was wrong, so take the other one in that column.'], [struck, '', 'The struck out ones are the ones in the first row.'], [struck, '31 March 2028', 'Take the item that is struck out in each column.'], [dates, '', 'The day is bold, the month is italic and the year is underlined.']]) is(picks(items, note), want, '317: ' + note)
  // How a line is written. What is not plain in every word gives nothing: a wrong line that the app dictates is worse than none.
  const { written } = require('../app/written-form.cjs'), line_ = (...all) => all.map(([text, by = ''], i) => ({ text, by, col: i + 1 })), code = line_(['RN'], ['2086'], ['B']), key = line_(['W', 'House'], ['2', 'Floor'], ['68', 'Hook']), words_ = line_(['Raku'], ['Firing'], ['3']), date_ = line_(['4'], ['October'], ['2027'])
  const said_ = new Map([[words_, [['The first word is the underlined one', 0], ['the second word is the bold one', 1], ['and the number is the one in italics', 2]]], [date_, [['The day and the year are the ones in italics', 0, 2], ['the month is the one in bold', 1]]]])
  const put = (items, note) => { const parts = (said_.get(items) || []).map(([own, ...at]) => ({ own, at })); return written(note, items, parts, (x) => parts.find((p) => p.at.includes(items.indexOf(x)))) }
  for (const [items, want, note] of [[code, 'RN-2086-B', 'Hyphens between the three.'], [code, 'RN/2086/B', 'Join them with a slash.'], [code, 'RN2086B', 'Write them together.'], [code, '', 'Write them with a space.'], [code, '', 'Write the letters, a hyphen and the number.'], [code, 'RN 2086/B', 'Write the first item, one space, the second item, a slash, then the third item.'],
    [code, '', 'Put a hyphen between the first two parts.'], [code, '', 'Put hyphens between the letters and the number only.'], [code, '', 'Put a slash between each part and a full stop at the end.'], [code, '', 'Write the number, a slash, then the letters in brackets.'], [code, 'RN2086-B', 'The first two items are written together, then a hyphen and the last item.'], [code, '', 'The department mark comes first, then a space, the series number, a slash and the piece number.'],
    [words_, 'Raku Firing, session 3', 'Write the two words, then a comma, the word session and the number.'], [words_, '3: Raku Firing', 'First the number, then a colon, then the two words.'], [words_, 'Firing-Raku 3', 'Write the second word, a hyphen and the first word, then the number.'], [words_, '', 'The number goes first.'], [words_, '', 'Write the first word, the second word, a comma, one space and the number.'],
    [key, 'W2/68', 'House and floor are written together, then a slash and the hook.'], [key, 'W.2.68', 'Write house, floor and hook with a dot between them.'], [key, '', 'Hook first, then house and floor, all with hyphens.'],
    [date_, '4 October 2027', 'Day, month and year with a space between them, nothing else.'], [date_, 'October 4, 2027', 'Write the month, the day, a comma and the year.'], [date_, '4 October 2027', 'Write the day, the month and the year in that order. Put one space between them.'], [date_, '', 'Write the day, the month and the year in that order.'], [date_, '', 'Write the month as a number.']]) is(put(items, note), want, '317: written as ' + note)
  // Two items by one look, names that tell which one is meant, and what stands behind the rule: the whole way from a note to its line.
  const { due } = require('../app/by-looks.cjs'), note_ = (rows, note) => { const looks = {}; rows.forEach((r, i) => r.forEach(([t, l], c) => l && (looks[l] ??= []).push(`${t} (${i ? 'lower' : 'upper'} row, column ${c + 1})`))); return /So the line reads "Code: (.*?)"\./.exec(due(['Table under "Card 1 - Code", each look from the left column to the right:', ...Object.entries(looks).map(([l, x]) => `- ${l}: ${x.join(', ')}`)], ['Code: none', 'Card 1 - Code', ...rows.map((r) => r.map((x) => x[0]).join(' | ')), note, 'The end'].join('\n')))?.[1] || '' }
  const plot = [[['K', 'italic'], ['17', 'bold'], ['north', 'underlined']], [['M', 'bold'], ['23', 'italic'], ['south', 'bold']]], open = [[['Saturday', 'bold'], ['12', 'italic'], ['June', 'italic']], [['Sunday', 'underlined'], ['21', 'underlined'], ['July', 'bold']]], pair = [[['A', 'bold'], ['7', 'italic']], [['B', 'italic'], ['9', 'bold']]]
  for (const [rows, want, note] of [[plot, 'K23 south', 'For the letter take the italic one, for the number take the italic one as well, and for the side of the garden take the bold word. Letter and number are written together, then a space and the side.'],
    [open, 'Saturday, 21 June', 'The weekday is the bold one, the day is the underlined one and the month is the one in italics. Write the weekday, a comma, the day and the month.'], [open, 'Sunday, 12 July', 'The day is the italic one, the month is the bold one and the weekday is the underlined one. Write the weekday, a comma, the day and the month.'],
    [pair, 'A-9', 'Take whatever is bold, with a hyphen between them.'], [pair, '7-B', 'Take the italic one in each column. Write the number, a dash and the letter.'], [pair, 'B/7', 'Take the italic one in each column. Put a slash between them. Do not add a full stop.'], [pair, '', 'Take the italic one in each column. Put a slash between them. Then the year 2026.'],
    [pair, '', 'Take the italic one in each column. Put a slash between them. The number has three digits.'], [pair, '', 'Take the italic one in each column. Put a slash between them.\nThen add the year at the end.'], [pair, 'B/7', 'Take the italic one in each column. Put a slash between them.\nThank you for your help.'],
    [pair, '', 'Take the italic one in each column and write them the other way round, with a slash.'], [pair, '', 'Take the italic one in each column. Write the letter twice, then the number.'], [pair, '', 'Take the italic one in each column. Write them in small letters with a slash between them.']]) is(note_(rows, note), want, '317: the line of ' + note)
  // Another sheet of cards: 1 of 4 lines was right in both runs. One comment names no card, "an underlined one" is a heading too, W2 are two items, and right items stood in a wrong form.
  py(`import docx
d = docx.Document(); d.add_heading("Member sheet", 1)
for l in ["Workshop: open", "Room key: none", "Next inspection: soon"]: d.add_paragraph(l)
def table(rows):
    t = d.add_table(rows=len(rows), cols=3)
    for r, row in enumerate(rows):
        for c, (x, k) in enumerate(row):
            run = t.cell(r, c).paragraphs[0].add_run(x); run.bold = "b" in k or None; run.italic = "i" in k or None; run.underline = "u" in k or None
d.add_heading("Card 1 - Next inspection", 2); p = d.add_paragraph("When the inspector is due."); table([[("4", "i"), ("June", "u"), ("2029", "b")], [("21", "u"), ("October", "b"), ("2027", "i")]])
d.add_heading("Card 2 - Workshop", 2); table([[("Raku", "u"), ("Glazing", "b"), ("5", "b")], [("Coil", "b"), ("Firing", "b"), ("3", "i")]])
d.add_paragraph("The first word is the underlined one, the second word is the bold one in the bottom row, and the number is the one in italics. Write the two words, then a comma, the word session and the number.")
d.add_heading("Card 3 - Room key", 2); table([[("House", "b"), ("Floor", "u"), ("Hook", "b")], [("E", ""), ("2", ""), ("41", "")], [("W", ""), ("5", ""), ("68", "")]])
d.add_paragraph("Look at the headings: a bold heading stands for the bottom value, an underlined one for the top value. House and floor are written together, then a slash and the hook.")
d.add_comment(p.runs, "The day and the year are the ones in italics, the month is the one in bold. Day, month and year with a space between them.", author="A"); d.save("hall.docx")`)
  const hall = async (old, now) => (await edit('hall.docx', old, now)).note.split('\nThe edit is saved.')[1] || '', bad = (t) => [...t.matchAll(/^ {2}(\S+) DOES NOT FIT[^]*?That is (\S+)/gm)].map((m) => m[1] + '>' + m[2]).join(' ')
  ok(/\nThe comment "The day and the year are the ones in italics, [^"]*…" stands under "Card 1 - Next inspection"/.test(await docs.view(at('hall.docx'))), '317: where a comment belongs')
  // With the list of looks alone the 4B had 9 of 32 lines right, also where the app could read every note. Now the text itself says what they take. What is not plain stays for the model.
  ok((await docs.view(at('hall.docx'))).endsWith(`
[Read by the app: what the notes take from these tables, from the left column to the right. The tables are the source and stay as they are]
- "Card 1 - Next inspection", for the line "Next inspection: soon": 4 (italic, upper row), October (bold, lower row), 2027 (italic, lower row). How it is written, says the note: Day, month and year with a space between them. So the line reads "Next inspection: 4 October 2027".
- "Card 2 - Workshop", for the line "Workshop: open": Raku (underlined, upper row), Firing (bold, lower row), 3 (italic, lower row). How it is written, says the note: Write the two words, then a comma, the word session and the number. So the line reads "Workshop: Raku Firing, session 3".
- "Card 3 - Room key", for the line "Room key: none": W (lower row, under the bold heading House), 2 (upper row, under the underlined heading Floor), 68 (lower row, under the bold heading Hook). How it is written, says the note: House and floor are written together, then a slash and the hook. So the line reads "Room key: W2/68".`), '317: what the notes take ' + (await docs.view(at('hall.docx'))).slice(-1500))
  is((await docs.view(at('cards.docx'))).split('[Read by the app')[1] || '', '', '317: only what is plain')
  const one = await hall('Workshop: open\nRoom key: none\nNext inspection: soon', 'Workshop: Raku, Glazing session, 3\nRoom key: E/2/41\nNext inspection: 4 June 2029'); is(bad(one), 'Glazing>Firing E>W 41>68 June>October 2029>2027', '317: ' + one)
  const next = await hall('Workshop: Raku, Glazing session, 3\nRoom key: E/2/41\nNext inspection: 4 June 2029', 'Workshop: Raku Firing, session 3\nRoom key: W5/68\nNext inspection: October 4, 2027'); is(bad(next), '5>2', '317: ' + next)
  // The right items with a comma in the wrong place passed four of four times beside "How it is written, says the note". So the app says how the whole line reads.
  ok(/\n- Next inspection: October 4, 2027\n {2}NOT AS ITS NOTE SAYS: the items are right, what stands between them or their order is not\.\n {2}The line should read "Next inspection: 4 October 2027", as the note says: Day, month and year with a space between them\.\n/.test(next) && /\nCorrect the lines that do not fit with edit now, before anything else: write what the line should read, unless the request itself asks for another form\. Leave/.test(next), '317: right items in a wrong form ' + next)
  const last = await hall('Room key: W5/68\nNext inspection: October 4, 2027', 'Room key: W2/68\nNext inspection: 4 October'); ok(!bad(last) && /\n- Room key: W2\/68\n {2}It fits its rule: W \(/.test(last) && /\n {2}NOT AS ITS NOTE SAYS: it lacks 2027 \(italic, lower row\)\.\n {2}The line should read "Next inspection: 4 October 2027"/.test(last), '317: ' + last)
  // "One too many: take it out" stood at the only item of its column. What is missing is named, and told again behind the next edit.
  const odd = await hall('Workshop: Raku Firing, session 3', 'Workshop: Raku, Coil session, 3'); ok(/\n {2}Coil DOES NOT FIT: [^\n]*That is Raku \(upper row\), which the line has too\.\n {2}The line should read "Workshop: Raku Firing, session 3", as the note says: /.test(odd), '317: ' + odd)
  const again = await hall('Next inspection: 4 October', 'Next inspection: 4 October.'); ok(/Workshop: Raku, Coil session, 3\n {2}Coil DOES NOT FIT/.test(again) && /\n {2}The line should read "Workshop: Raku Firing, session 3"[^]*\nCorrect the lines that do not fit with edit now, before anything else: /.test(again), '317: ' + again)
  // "All four lines are now correct" over such a line: the app asks once for the correction, and the answer does not stand alone.
  const check_ = require('../app/final-check.cjs'), step = (note) => [{ role: 'user', content: 'Fill in the four lines of the member sheet in hall.docx from the cards.' }, { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'hall.docx' }) } }] }, { role: 'tool', tool_call_id: 'c1', content: note }]
  const over = (await edit('hall.docx', 'Next inspection: 4 October.', 'Next inspection: 4 June 2029')).note, turn = { at: 0 }, asked = check_.question(step(over), dir, turn, 'All four lines are now correct.')
  ok(/^Not done yet\. hall\.docx still holds lines with items [^]*\n- Workshop: Raku, Coil session, 3\n {2}Coil DOES NOT FIT[^]*\n- Next inspection: 4 June 2029\n[^]*Correct this now with one call of edit/.test(asked) && turn.looksAsked, '317: ' + asked)
  ok(/still open:\*\* in hall\.docx "Workshop: Raku, Coil session, 3" holds Coil, and "Next inspection: 4 June 2029" holds June and 2029, which the rules/.test(check_.notice(step(over), dir, 'All four lines are now correct.', turn)), '317: the answer does not stand alone')
  const fine = (await edit('hall.docx', 'Workshop: Raku, Coil session, 3\nRoom key: W2/68\nNext inspection: 4 June 2029', 'Workshop: Raku Firing, session 3\nRoom key: W2/68\nNext inspection: 4 October 2027')).note
  ok(!/DOES NOT FIT/.test(fine) && !/do not take/.test(check_.question(step(fine), dir, { at: 0 }, 'Done.') + check_.notice(step(over), dir, 'Done.', { at: 0 })), '317: right lines are left in peace ' + fine)
  // A row of a card is no line of the sheet. With "3" in both rows of a column, the one that fits is meant.
  is([await hall('Raku | Glazing | 5', 'Raku | Firing | 3'), bad(await hall('Workshop: Raku Firing, session 3', 'Workshop: Raku, Firing, session 3'))], ['', ''], '317: a number that stands twice')
  // The model wrote its results into the cards that it was to read from, with a script, and the answer said nothing of it. "tables: 2x3, 2x3" was all that the app told.
  const script = (code) => require('../app/local-tools.cjs').runPython({ code: 'import docx\nd = docx.Document("hall.docx")\n' + code + '\nd.save("hall.docx")', cwd: dir, root: dir, chat: 'cards' }), rowOf = 'd.tables[1].rows[0].cells[1].text'
  process.env.FC_KEEP ||= at('keep'); await hall('Raku | Firing | 3', 'Raku | Glazing | 5')
  const ran = await script(`${rowOf} = "Raku, Firing session"\nfor p in d.paragraphs:\n    if p.text.startswith("Room key:"): p.text = "Room key: W/5/68"`), said = ran.fileChanges?.join('\n') || ''
  ok(/Changed in it: "Room key: W2\/68" is now "Room key: W\/5\/68"; row 1 of table 2 under "Card 2 - Workshop": "Raku \| Glazing \| 5" is now "Raku \| Raku, Firing session \| 5" and lost its bold marks\n/.test(said), '317: what a script changed in a Word file ' + JSON.stringify(ran))
  ok(/\nTHE CARDS THEMSELVES WERE CHANGED in hall\.docx\.[^]*\n- "Card 2 - Workshop": row 1 was "Raku \| Glazing \| 5" and is "Raku \| Raku, Firing session \| 5"\. The result belongs in the line "Workshop: Raku, Firing, session 3"\n[^]*shutil\.copyfile\(r"[^"]+\.bak", r"[^"]+hall\.docx"\)/.test(said), '317: a card is no place to fill in ' + said)
  ok(/\nhall\.docx is saved\. What [^]*\n- Room key: W\/5\/68\n {2}5 DOES NOT FIT/.test(said), '317: the lines are judged behind a script too ' + said)
  const job = [{ role: 'user', content: 'Fill in the four lines of the member sheet in hall.docx from the cards.' }, { role: 'assistant', content: null, tool_calls: [{ id: 's1', type: 'function', function: { name: 'run_python', arguments: '{"code":"x"}' } }] }, { role: 'tool', tool_call_id: 's1', content: JSON.stringify(ran) }], own = { at: 0 }
  const first_ = check_.question(job, dir, own, 'Done.'), second = check_.question(job, dir, own, 'Done.')
  ok(/^In hall\.docx the job has changed the table under "Card 2 - Workshop", [^]*"Raku \| Glazing \| 5"\. Correct this now/.test(first_) && /^Not done yet\. hall\.docx still holds lines that its own notes want otherwise:\n- Workshop: Raku, Firing, session 3\n[^]*5 DOES NOT FIT[^]*new_string what it should read\.$/.test(second) && /still open:\*\* in hall\.docx "Workshop: Raku, Firing, session 3" should read "Workshop: Raku Firing, session 3", and "Room key: W\/5\/68" should read "Room key: W2\/68", as the notes of the file say\./.test(check_.notice(job, dir, 'Done.', own)), '317: both are asked for once ' + first_ + second)
  ok(/\*\*Changed as well:\*\* the table under "Card 2 - Workshop" in hall\.docx no longer holds what it did\. It had: Raku \| Glazing \| 5\./.test(check_.notice(job, dir, 'Done.', own)), '317: the person hears of it')
  const undone = (await script(`${rowOf} = "Glazing"`)).fileChanges.join('\n'); ok(!/THE CARDS/.test(undone) && !/Changed as well/.test(check_.notice(job, dir, 'Done.', own)), '317: a card that was put back ' + undone)
  await hall('Workshop: Raku, Firing, session 3\nRoom key: W/5/68', 'Workshop: Raku Firing, session 3\nRoom key: W2/68')
  for (const [what, code] of [['a line without cards', 'd.add_paragraph("Thank you.")'], ['nothing of the cards', 'd.paragraphs[0].text = "Members"']]) ok(!/THE CARDS|is saved\. What/.test((await script(code)).fileChanges.join('\n')), '317: ' + what)
  is([await taken('Plain: none', 'Plain: 508 of them'), await taken('Plain: 508 of them', 'Plain: QFX 15082')], ['', ''], '317: one word alone, or a part of a word, is nothing that was taken from a table')
  const many = await docs.view(at('many.docx')); ok(/\n- italic: y{300}…\n- bold: Line 0 x+\n/.test(many) && /\nand \d+ more, not shown here\. To see them use run_python with python-docx$/.test(many) && many.length < 30000, '317: a long list says what it leaves out')
  // What the note names for a workbook does give the ink.
  is(JSON.parse(py('import openpyxl,json; r=openpyxl.load_workbook("ink.xlsx")["Runs"][1]; print(json.dumps([r[1].border.top.style,r[1].border.top.color.rgb,r[2].border.right.style,r[2].border.left and r[2].border.left.style]))')), ['double', '001F3864', 'dashDot', null])
}
// Who may do it, and what is left to other tools.
function rules() {
  const access = require('../app/file-access.cjs'), key = process.env.FINALCOMMAND_KEY; process.env.FINALCOMMAND_KEY = 'x'
  fs.writeFileSync(at('a.pdf'), '%PDF-1.4'); fs.writeFileSync(at('x.docx'), 'PK')
  const ask = (level, name, args) => access.gate({ get: () => ({ current: () => level }) }, { name, arguments: args, agent: { session: { id: 's', header: { cwd: dir } } } }, { kind: 'allow' })
  try {
    ok(ask('full-files', 'edit', { file_path: 'x.docx', old_string: 'a', new_string: 'b' }).kind === 'allow', 'full access'); ok(ask('ask', 'edit', { file_path: 'x.docx', old_string: 'a', new_string: 'b' }).kind === 'ask', 'asks first')
    ok(/only saves plain text/.test(ask('full-files', 'write', { file_path: 'new.docx', content: 'a' }).reason), 'a new one is made another way'); ok(/not on \.pdf/.test(ask('full-files', 'edit', { file_path: 'a.pdf', old_string: 'a', new_string: 'b' }).reason), 'no PDF')
    // A copy put together from the text of the file had lost its table.
    const wish = require('../app/wish.cjs'), copy = (said) => { wish.save(process.env.DSH_HOME, 's', said); return ask('full-files', 'write', { file_path: 'x2.docx', content: 'a' }).reason }
    ok(/Copy-Item -LiteralPath 'x\.docx' 'x2\.docx'/.test(copy('Edit x.docx in a new copy')) && !/Copy-Item/.test(copy('Write the ad copy from x.docx as x2.docx')) && !/Copy-Item/.test(copy('Write a letter as x2.docx')) && !/Copy-Item/.test(copy('Edit gone.docx in a new copy')), 'a copy is made of the file itself')
    // "Rename budget.csv to costs.csv": the model wrote costs.csv with the same text, budget.csv stayed, and the answer said that it was renamed.
    const rows = 'month,rent,food\nOctober,1200,410\n', note = 'Dentist on Thursday at 3 PM.'; fs.writeFileSync(at('budget.csv'), rows.replace(/\n/g, '\r\n')); fs.writeFileSync(at('notes.txt'), note + '\n'); fs.writeFileSync(at('app.js'), 'function a() {}\nfunction b() {}\n')
    const step = (said, file_path, content, id = 's') => { for (const x of [said].flat()) wish.save(process.env.DSH_HOME, id, x); return ask('full-files', 'write', { file_path, content }).reason || '' }
    is(step('Rename budget.csv to costs.csv.', 'costs.csv', rows), "That would make a second file, and budget.csv would stay. The request wants the file itself to have the new name. Nothing was created. Use pwsh: Rename-Item -LiteralPath 'budget.csv' -NewName 'costs.csv'")
    for (const [said, file, text] of [['Rename budget dot csv to costs dot csv.', 'costs.csv', rows], [['Rename the file.', 'costs.csv'], 'costs.csv', rows], ['please rename budget.csv to costs and fix the typos', 'costs.csv', 'another text'], ['Rename notes.txt to my new list.txt, please', 'my new list.txt', 'another text'], ['Rename my notes to something better', 'reminders.txt', note], ['Change the name of budget.csv to costs.csv', 'costs.csv', rows], ['Benenne budget.csv in kosten.csv um', 'kosten.csv', rows]]) ok(/pwsh: Rename-Item -LiteralPath '(?:budget\.csv|notes\.txt)' -NewName '/.test(step(said, file, text)), 'a rename: ' + said)
    ok(step('Move budget.csv to the folder old', 'old/budget.csv', rows).endsWith("have the new place. Nothing was created. Use pwsh: mkdir -Force 'old'; Move-Item -LiteralPath 'budget.csv' -Destination 'old/budget.csv'"), 'a move')
    // Or it opened the file in a program first, and Acrobat came up with an error.
    const opens = (said, name = 'budget.csv', action = 'open') => { wish.save(process.env.DSH_HOME, 's', said); return ask('full-files', 'desktop_ide', { action, name }).reason || '' }
    for (const said of ['Rename budget dot csv to costs dot csv.', 'Rename the file.', 'Move budget.csv to the folder old']) ok(/^Nothing was opened\..*pwsh with Rename-Item/.test(opens(said)), 'no program for this: ' + said)
    for (const said of ['Open budget.csv', 'Rename budget.csv to costs.csv and open it', 'Move on and show me the table']) is(opens(said), '', 'a program for this: ' + said); is(opens('Rename the file.', '', 'detect_ides'), '')
    for (const action of ['', 'launch', ' Open ']) ok(/^Nothing was opened\./.test(opens('Rename the file.', 'budget.csv', action)), 'no program for this, however the step is named: ' + JSON.stringify(action))
    // The first try was edit, with the two names as its texts. Where the old name really stands in a file, edit is right.
    fs.writeFileSync(at('readme.md'), 'The table is in budget.csv.\n')
    const edits = (said, file_path, old_string, new_string) => { wish.save(process.env.DSH_HOME, 's', said); return ask('full-files', 'edit', { file_path, old_string, new_string }).reason || '' }, both = 'Rename budget.csv to costs.csv and change its name in readme.md'
    is(edits('Rename budget.csv to costs.csv.', 'budget.csv', 'budget.csv', 'costs.csv'), "edit changes the text inside a file. The request wants the file itself to have the new name. Nothing was changed. Use pwsh: Rename-Item -LiteralPath 'budget.csv' -NewName 'costs.csv'")
    for (const [said, ...x] of [['Rename budget.csv to costs', 'budget.csv', 'budget', 'costs'], ['Rename budget.csv to costs.csv.', 'costs.csv', 'budget', 'costs'], [both, 'budget.csv', 'budget.csv', 'costs.csv']]) ok(/^edit changes the text inside a file\..*Rename-Item -LiteralPath 'budget\.csv' -NewName 'costs\.csv'$/.test(edits(said, ...x)), 'edit renames no file: ' + x)
    ok(/Move-Item -LiteralPath 'budget\.csv' -Destination 'old\/budget\.csv'$/.test(edits('Move budget.csv to the folder old', 'budget.csv', 'budget.csv', 'old/budget.csv')), 'and it moves none')
    is(edits(both, 'readme.md', 'budget.csv', 'costs.csv'), '', 'the name in a text'); for (const said of ['Rename the column rent to costs in budget.csv', 'Fix the typo in budget.csv']) ok(!/Rename-Item/.test(edits(said, 'budget.csv', 'Rent', 'costs')), 'no rename: ' + said)
    for (const [said, file, text] of [['Make a copy of budget.csv and rename it to costs.csv', 'costs.csv', rows], ['Rename budget.csv to costs.csv, but keep the old one', 'costs.csv', rows], ['Save budget.csv as costs.csv', 'costs.csv', rows], ['Rename the columns in budget.csv and save it as costs.csv', 'costs.csv', 'Monat,Miete,Essen\n'], ['Move to the next step: make costs.csv like budget.csv', 'costs.csv', rows], ['Move function b from app.js into util.js', 'util.js', 'function b() {}'],
      ['Rename budget.csv to costs.csv, and write a summary of it to summary.md', 'summary.md', 'Rent is the biggest part of it.'], ['Write a letter to Ben', 'letter.txt', 'Dear Ben, how are you?']]) is(step(said, file, text), '', 'no rename: ' + said)
  } finally { if (key === undefined) delete process.env.FINALCOMMAND_KEY; else process.env.FINALCOMMAND_KEY = key }
}
;(async () => {
  try { rules(); totals(); const all = await Promise.allSettled([sheets(), typed(), behind(), asShown(), moved(), photo(), words(), slides(), columns(), between(), looks()]); for (const r of all) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1 } } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch {} }
  console.log(`Office edits: ${checks} checks ${process.exitCode ? 'done, with faults' : 'passed'}.`)
  process.exit(process.exitCode || 0)
})().catch((e) => { console.error(e); process.exit(1) })
