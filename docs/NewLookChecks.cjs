'use strict'
// Issues 134 and 148: "add a chart and make the headers and numbers look way cleaner" and "make it look better with proper currency formatting".
// The model wrote long scripts for the look. They failed one after another, or they took the "$" away. Now one line does it, and the app takes that
// step by itself. Here stand the requests that mean the look of a workbook and those that do not, and that nothing but the look is different afterwards.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = path.join(__dirname, '..'), dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-new-look-')))
process.env.DSH_HOME = path.join(dir, 'home')
const app = (f) => require(path.join(root, 'app', f)), at = (n) => path.join(dir, n)
const L = app('new-look.cjs'), D = app('defects.cjs'), { runPython } = app('local-tools.cjs')
let passed = 0
const failed = [], check = (ok, what, got) => { ok ? passed++ : failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 900))) }
const run = (code) => runPython({ code, cwd: dir }), tools = new Set(['run_python', 'write', 'web_browser'])
const said = (ask, name) => [{ role: 'user', content: 'make it' }, { role: 'assistant', content: `Done, it is in ${name}.` }]
const code = (ask, name = 'Plan.xlsx') => L.first(ask, said(ask, name), dir, tools)?.page?.input.code || ''
function requests() {
  for (const f of ['copy-1.xlsx', 'Plan.xlsx', 'Other.xlsx', 'Trip report.docx', 'page.html']) fs.writeFileSync(at(f), 'x')
  for (const ask of ['make it look better', 'can you make it look better with proper currency formatting', 'add a chart and make the headers and numbers look way cleaner', 'make it prettier pls', 'make the sheet look more professional', 'I want it to look cleaner', 'beautify the spreadsheet',
    'format it nicely', 'improve the layout', 'spruce it up', 'clean up the formatting of the sheet', 'give the budget a better look', 'mach die Tabelle schöner', 'could it look a bit more modern?', 'make the headings nicer', 'the numbers should look good too'])
    check(code(ask).startsWith('from fc_look import tidy\ntidy("Plan.xlsx"'), 'the look is meant: ' + ask, L.first(ask, said(ask, 'Plan.xlsx'), dir, tools))
  for (const ask of ['it looks good, thanks', 'looks great now', 'clean up the data', 'clean it up and remove duplicates', 'make it better', 'why does it look so bad?', 'how do I make a sheet look better', 'keep the look', 'dont change the formatting', 'format it as a pdf', 'add a row for gym',
    'what would make it look better?', 'make a clean copy', 'polish the wording', 'make a powerpoint about it that looks professional', 'write a nicer email about it', 'make the website look better', 'sort it by date'])
    check(!L.first(ask, said(ask, 'Plan.xlsx'), dir, tools), 'something else is meant: ' + ask, L.first(ask, said(ask, 'Plan.xlsx'), dir, tools))
  check(!L.first('make it look better', said('', 'Trip report.docx'), dir, tools) && !L.first('make it look better', said('', 'page.html'), dir, tools) && !L.first('make it look better', [], dir, tools), 'a document, a page and a chat without a file are left to the model')
  check(code('make Other.xlsx look better').includes('"Other.xlsx"') && !code('make Missing.xlsx look better'), 'a file that is named is the one that is meant')
  check(/currency="€"/.test(code('make it look better, amounts in euros')) && /color="green"/.test(code('make it look nicer with a green theme')) && /chart="pie"/.test(code('add a pie chart and make it look better')) && /chart=True/.test(code('add a chart and make it look cleaner')) && !/chart|color|currency/.test(code('make it look better')), 'sign, color and chart come from the request')
  const both = L.first('add a row for gym 40 and make it look better', said('', 'Plan.xlsx'), dir, tools)
  check(both && !both.page && /changes in the rows and cells first/.test(both.note) && /tidy\("Plan\.xlsx"\)/.test(both.note), 'a change of the rows comes first, and the model has the line for the look', both)
  const given = L.first('make this look better', [], dir, tools, [{ name: 'Plan.xlsx', file: at('copy-1.xlsx') }])
  check(/tidy\("[^"]+\/copy-1\.xlsx", out="Plan new look\.xlsx"\)/.test(given?.page.input.code || ''), 'an attached workbook gets its new look in the folder of the project', given)
}
const see = async (f) => {
  const r = await run(`import openpyxl, json\nwb = openpyxl.load_workbook(${JSON.stringify(f)})\nprint(json.dumps({ws.title: {"cells": {c.coordinate: [str(c.value), c.number_format, bool(c.font.b), c.fill.start_color.rgb if c.fill.fill_type else "", c.alignment.horizontal] for row in ws.iter_rows() for c in row if c.value is not None or c.fill.fill_type}, "charts": len(ws._charts), "widths": {k: v.width for k, v in ws.column_dimensions.items()}, "grid": ws.sheet_view.showGridLines, "merged": [str(m) for m in ws.merged_cells.ranges], "frozen": ws.freeze_panes, "rules": len(ws.conditional_formatting), "lists": len(ws.data_validations.dataValidation)} for ws in wb}))`)
  try { return JSON.parse(r.stdout) } catch { return { error: r.stderr } }
}
const values = (seen) => JSON.stringify(Object.entries(seen).map(([n, s]) => [n, Object.entries(s.cells).filter(([, c]) => c[0] !== 'None').map(([k, c]) => [k, c[0]])]))
async function looks() {
  // A plain workbook as people have it: a title, a table with units, money, a share and dates, totals, and a second sheet with words.
  let r = await run(`import openpyxl, datetime
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import PatternFill, Font
from openpyxl.worksheet.datavalidation import DataValidation
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Sales"
ws.append(["Regional sales 2026"]); ws.append([]); ws.append(["Region", "Units", "Revenue", "Margin %", "Order ID", "Date", "Status"])
for i, (n, u, v, m) in enumerate([("North", 1200, 45120.5, .31), ("South", 800, 22100, .25), ("West", 430, -980.75, .4)]): ws.append([n, u, v, m, 10023 + i, datetime.datetime(2026, 1, i + 1), "open"])
ws["F4"].number_format = "yyyy-mm-dd h:mm:ss"; ws["G5"].fill = PatternFill("solid", start_color="FFFFC7CE")
ws.append(["Total", "=SUM(B4:B6)", "=SUM(C4:C6)", "=C7/B7"]); ws.merge_cells("A1:G1")
ws.conditional_formatting.add("C4:C6", CellIsRule(operator="lessThan", formula=["0"], font=Font(color="FF0000")))
v = DataValidation(type="list", formula1='"open,done"'); ws.add_data_validation(v); v.add("G4:G6")
o = wb.create_sheet("Tasks"); o.append(["Task", "Owner", "Hours", "Notes"]); o.append(["Paint", "Sam", 4, "a long remark " * 8]); o.append(["Floor", "Ann"]); o.append(["Roof", "Kim", 12.5])
wb.save("a.xlsx")`)
  const was = await see('a.xlsx')
  // Only the sign of the money: nothing else of the look is different, and pieces, shares and order numbers have none.
  await run('import shutil; shutil.copyfile("a.xlsx", "m.xlsx")')
  r = await run('from fc_look import money; money("m.xlsx", "€")')
  const paid = await see('m.xlsx'), rest = (s) => JSON.stringify(Object.entries(s.Sales.cells).filter(([k]) => !/^C[4-7]$/.test(k)))
  check(!r.exitCode && /shows 4 amounts as €1,234\.50 now: Sales!C4, Sales!C5, Sales!C6, Sales!C7/.test(r.stdout), '165: the amounts got their sign', r)
  check(values(was) === values(paid) && rest(was) === rest(paid) && ['C4', 'C7'].every((k) => /€/.test(paid.Sales.cells[k][1])), '165: and everything else is as it was', [paid.Sales.cells, was.Sales.cells])
  r = await run('from fc_look import money; money("m.xlsx", "€")')
  check(/no amount that needs a sign/.test(r.stdout), '165: a second time there is nothing to do', r)
  // A range and a number format in the places of the money and the color.
  for (const args of ['"C4:C7", "$#,##0.00"', '["C4:C7"], "currency"', '"$#,##0.00"', '"$C$4:$C$7", "[$$-409]#,##0.00"', '"Sales!C4:C7", "USD"']) {
    await run('import shutil; shutil.copyfile("a.xlsx", "n.xlsx")'); r = await run(`from fc_look import tidy; tidy("n.xlsx", "Sales", ${args})`)
    const form = (await see('n.xlsx')).Sales.cells.C4[1]; check(!r.exitCode && form === '"$"#,##0.00;[Red]-"$"#,##0.00', '165: a range is no sign of money: ' + args, [form, r.stderr])
  }
  r = await run('from fc_look import tidy; tidy("a.xlsx", currency="€", color="green", chart=True)')
  const now = await see('a.xlsx'), c = now.Sales?.cells || {}
  check(!r.exitCode && /new look on the sheets Sales, Tasks/.test(r.stdout) && /Shown as money \(as €1,234\.50\): Revenue\./.test(r.stdout) && /Added a bar chart/.test(r.stdout), 'the result says what was done', r)
  check(values(was) === values(now), 'no value and no formula is different', [values(was), values(now)])
  check(['A3', 'C3', 'G3'].every((k) => c[k][2] && /2E6B4F$/.test(c[k][3])) && c.C3[4] === 'right' && c.A3[4] === 'left', 'headings are bold on the color that was asked for, over numbers to the right', [c.A3, c.C3])
  check(/"€"#,##0\.00/.test(c.C4[1]) && /€/.test(c.C7[1]) && !/€/.test(c.B4[1] + c.B7[1] + c.D4[1] + c.E4[1]), 'money has the sign, and pieces, shares and numbers of orders have none', [c.C4, c.B4, c.D4, c.E4])
  check(c.B4[1] === '#,##0' && c.D4[1] === '0.0%' && c.E4[1] === 'General' && c.F4[1] === 'yyyy-mm-dd', 'pieces, shares, order numbers and days each have their form', [c.B4, c.D4, c.E4, c.F4])
  check(c.A7[2] && c.A7[3] && c.A1[2] && /FFC7CE$/.test(c.G5[3]), 'the total stands out, and a color that means something stays', [c.A7, c.A1, c.G5])
  check(now.Sales.merged.length === 1 && now.Sales.rules === 1 && now.Sales.lists === 1 && now.Sales.charts === 1 && !now.Tasks.charts && now.Sales.grid === false, 'joined cells, rules and lists stay, and there is one chart', now.Sales)
  check(now.Tasks.widths.D <= 63 && now.Tasks.widths.A >= 10 && !/€/.test(now.Tasks.cells.C2[1]), 'a long remark does not make a column endless, and hours are no money', [now.Tasks.widths, now.Tasks.cells.C2])
  await run('from fc_look import tidy; tidy("a.xlsx")')
  const twice = await see('a.xlsx')
  check(JSON.stringify(twice) === JSON.stringify(now), 'a second time changes nothing, and the sign and the color stay')

  // The budgets that the app makes: they had the sign before, and a plain wish takes nothing away.
  await run('from fc_budget import plan; plan("Plan.xlsx", income=["Salary"], costs={"Housing": ["Rent", "Power"], "Food": ["Groceries"]})')
  const plan = await see('Plan.xlsx')
  r = await run(code('add a chart and make the headers and numbers look way cleaner'))
  const nicer = await see('Plan.xlsx'), b = nicer.Budget.cells
  check(!r.exitCode && values(plan) === values(nicer) && /\$/.test(b.C3[1]) && /\$/.test(b.E3[1]) && b.C3[3] && !b.E3[3], 'the amounts keep the "$", and what is to be filled in is marked', [r.stderr, b.C3, b.E3])
  check(/It fills once there are amounts/.test(r.stdout) && nicer.Budget.charts + nicer['By category'].charts === 1, 'the chart is there and says why it is empty', r.stdout)
  // What a small model guesses instead of the name.
  for (const guess of ['from fc_budget import style_sheet\nstyle_sheet("Plan.xlsx", "Budget")', 'import fc_look\nfc_look.beautify("Plan.xlsx")', 'from openpyxl import load_workbook\nfrom fc_look import tidy\nwb = load_workbook("Plan.xlsx")\ntidy(wb)\nwb.save("Plan.xlsx")', 'from openpyxl import load_workbook\nfrom fc_look import tidy\nwb = load_workbook("Plan.xlsx")\ntidy(wb["Budget"])\nwb.save("Plan.xlsx")']) { const g = await run(guess); check(!g.exitCode, 'this works as well: ' + guess, g.stderr) }
  check(/no_such/.test((await run('from fc_budget import no_such')).stderr), 'a name that means nothing is still an error')
  // Another table without any word for money, although the request names a currency.
  await run('import openpyxl\nwb = openpyxl.Workbook(); ws = wb.active; ws.append(["Month", "North", "South", "Visitors count"])\nfor r in [["Jan", 10.5, 20, 300], ["Feb", 11, 21, 310]]: ws.append(r)\nwb.save("c.xlsx")\nfrom fc_look import tidy; tidy("c.xlsx", currency="$")')
  const plain = (await see('c.xlsx')).Sheet?.cells
  check(/\$/.test(plain.B2[1]) && /\$/.test(plain.C3[1]) && !/\$/.test(plain.D2[1]), 'the sign that is asked for finds the amounts, and not the visitors', plain)
  // What cannot be written back stays in the original.
  const zip = `import zipfile\nwith zipfile.ZipFile("Plan.xlsx") as a, zipfile.ZipFile("d.xlsx", "w") as b:\n    for n in a.namelist(): b.writestr(n, a.read(n))\n    b.writestr("xl/slicers/slicer1.xml", "<slicers/>")\n`
  r = await run(zip + 'from fc_look import tidy; tidy("d.xlsx")')
  check(/d\.xlsx holds slicers.*d new look\.xlsx.*stays as it was/s.test(r.stdout) && fs.existsSync(at('d new look.xlsx')) && D.unzip(at('d.xlsx')).names.includes('xl/slicers/slicer1.xml'), 'a workbook with more in it than can be written back is not touched', r)

  // The sign that a script took away from some of the amounts, and the ordinary case beside it.
  const ask = 'can you make it look better with proper currency formatting', tells = (f, asked = ask) => D.defects(at(f), { about: asked, asked, fresh: true }).filter((s) => /sign of the money|currency format/.test(s)).join()
  await run('from openpyxl import load_workbook\nwb = load_workbook("Plan.xlsx")\nfor row in range(3, 14):\n    for c in "CD": wb["Budget"][f"{c}{row}"].number_format = "#,##0.00"\nwb.save("e.xlsx")')
  check(/column C \(Planned\), column D \(Actual\) on the sheet "Budget" without the sign.*money\("e\.xlsx"\)/.test(tells('e.xlsx')) && !tells('Plan.xlsx') && !tells('e.xlsx', 'make it look better'), 'amounts that lost their sign are seen', [tells('e.xlsx'), tells('Plan.xlsx')])
  await run('from fc_look import tidy; tidy("e.xlsx")')
  check(!tells('e.xlsx'), 'and the line that is named sets it right', tells('e.xlsx'))
}
async function main() {
  try { requests(); await looks() } catch (e) { failed.push(e.stack) }
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch {}
  for (const f of failed) console.error('FAIL ' + f)
  console.log(`${passed} checks passed.`)
  process.exitCode = failed.length ? 1 : 0
}
main()
