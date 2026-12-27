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
  ]) await no('shown.xlsx', { old, new: new_ }, want)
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
  // The same words in every box, as a script leaves them that goes through all shapes.
  const own = require('../app/as-asked.cjs'), wrong = require('../app/defects.cjs'), code = (all) => `from pptx import Presentation\np=Presentation("sun.pptx")\nfor sh in p.slides[1].shapes:\n    if ${all ? 'hasattr(sh, "text_frame")' : 'sh.has_text_frame and "4.2" in sh.text_frame.text'}:\n        sh.text_frame.text = "Payback in 4.2 years for every single home"\np.save("sun.pptx")`
  const since = Date.now(), look = (all) => { py(code(all)); own.note(at('sun.pptx'), code(all), 'put the payback of 4.2 years on slide 2', since); return wrong.defects(at('sun.pptx'), { asked: 'put the payback of 4.2 years on slide 2' }).join('; ') }
  is(look(false), '', 'one box is changed'); ok(/shows the same words in \d boxes of slide 2/.test(look(true)), 'every box is changed')
}
// Who may do it, and what is left to other tools.
function rules() {
  const access = require('../app/file-access.cjs'), key = process.env.FINALCOMMAND_KEY; process.env.FINALCOMMAND_KEY = 'x'
  fs.writeFileSync(at('a.pdf'), '%PDF-1.4'); fs.writeFileSync(at('x.docx'), 'PK')
  const ask = (level, name, args) => access.gate({ get: () => ({ current: () => level }) }, { name, arguments: args, agent: { session: { id: 's', header: { cwd: dir } } } }, { kind: 'allow' })
  try {
    ok(ask('full-files', 'edit', { file_path: 'x.docx', old_string: 'a', new_string: 'b' }).kind === 'allow', 'full access'); ok(ask('ask', 'edit', { file_path: 'x.docx', old_string: 'a', new_string: 'b' }).kind === 'ask', 'asks first')
    ok(/only saves plain text/.test(ask('full-files', 'write', { file_path: 'new.docx', content: 'a' }).reason), 'a new one is made another way'); ok(/not on \.pdf/.test(ask('full-files', 'edit', { file_path: 'a.pdf', old_string: 'a', new_string: 'b' }).reason), 'no PDF')
  } finally { if (key === undefined) delete process.env.FINALCOMMAND_KEY; else process.env.FINALCOMMAND_KEY = key }
}
;(async () => {
  try { rules(); totals(); const all = await Promise.allSettled([sheets(), typed(), behind(), asShown(), photo(), words(), slides()]); for (const r of all) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1 } } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch {} }
  console.log(`Office edits: ${checks} checks ${process.exitCode ? 'done, with faults' : 'passed'}.`)
  process.exit(process.exitCode || 0)
})().catch((e) => { console.error(e); process.exit(1) })
