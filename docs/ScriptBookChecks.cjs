'use strict'
// Issues 134, 144, 148 and 165: scripts of a small model that change a workbook with openpyxl. Excel moves every formula when a row or a column
// comes in or goes, openpyxl does not, so each such script broke the totals. And the same few wrong lines about fonts and ranges ended whole jobs.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert')
const root = path.resolve(process.env.FC_ROOT || path.join(__dirname, '..')), app = (f) => require(path.join(root, 'app', f)), { runPython } = app('local-tools.cjs')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-script-book-')); let n = 0
const check = (ok, what, got) => { assert.ok(ok, `${what}: ${JSON.stringify(got)}`); n++ }, is = (what, got, want) => { assert.equal(JSON.stringify(got), JSON.stringify(want), what); n++ }
const py = async (code) => { const r = await runPython({ code, cwd: dir }); assert.equal(r.exitCode, 0, r.stderr); return r }
// What stands in the file afterwards, read by plain openpyxl in the same way for every case.
const read = async (file, more = '') => JSON.parse((await py(`import json, openpyxl\nwb = openpyxl.load_workbook(${JSON.stringify(file)})\nout = {w.title: [[c for c in r] for r in w.iter_rows(values_only=True)] for w in wb}\n${more}\nprint(json.dumps(out, default=str))`)).stdout)
const START = `import openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Q3 Tx"
for r in [["Category", "Amount"], ["Salary", 5400], ["Consulting", 950], ["Rent", 1950], ["Groceries", 420], ["Utilities", 185], ["Total", "=SUM(B2:B6)"]]: ws.append(r)
s = wb.create_sheet("Summary")
for r in [["Metric", "Value"], ["Income", "=SUM('Q3 Tx'!B2:B3)"], ["Expenses", "=SUM('Q3 Tx'!B4:B6)"], ["Net", "='Q3 Tx'!B2+'Q3 Tx'!B3-'Q3 Tx'!B4-'Q3 Tx'!B5-'Q3 Tx'!B6"], ["Note", '="see B4:B6"&B2'], ["All", "=SUM('Q3 Tx'!B:B)"]]: s.append(r)
`
const OPEN = 'import openpyxl\nwb = openpyxl.load_workbook("a.xlsx"); ws = wb["Q3 Tx"]; s = wb["Summary"]\n'
const second = (book) => book.Summary.slice(1).map((r) => r[1])
async function main() {
  await py(START + 'wb.save("a.xlsx")')
  // The very steps of issue 165: a date column in front, and a new cost above the total.
  const r = await py(OPEN + 'ws.insert_cols(1); ws["A1"] = "Date"\nws.insert_rows(7)\nfor i, v in enumerate(["2026-07-25", "Car Insurance", 165], 1): ws.cell(row=7, column=i).value = v\nwb.save("b.xlsx")')
  let b = await read('b.xlsx')
  is('165: every formula follows', [...second(b), b['Q3 Tx'][7][2]], ["=SUM('Q3 Tx'!C2:C3)", "=SUM('Q3 Tx'!C4:C7)", "='Q3 Tx'!C2+'Q3 Tx'!C3-'Q3 Tx'!C4-'Q3 Tx'!C5-'Q3 Tx'!C6-'Q3 Tx'!C7", '="see B4:B6"&B2', "=SUM('Q3 Tx'!C:C)", '=SUM(C2:C7)'])
  check(/moved along with the rows and columns.*do not change them again: .*Summary!B3 is =SUM\('Q3 Tx'!C4:C7\)/.test(r.stderr), '165: and the model hears it', r.stderr)
  check(!/moved along/.test((await py(OPEN + 'ws.insert_rows(1)')).stderr), 'a workbook that was not saved has nothing to tell', '')
  // A title above everything, with all that stands on a sheet.
  await py(START + `from openpyxl.chart import BarChart, Reference
from openpyxl.worksheet.table import Table
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import PatternFill
c = BarChart(); c.add_data(Reference(ws, min_col=2, min_row=1, max_row=6), titles_from_data=True); c.set_categories(Reference(ws, min_col=1, min_row=2, max_row=6)); s.add_chart(c, "D2")
ws.add_table(Table(displayName="Tx", ref="A1:B6")); ws.merge_cells("A9:B9"); ws.column_dimensions["A"].width = 31; ws.row_dimensions[7].height = 40
d = DataValidation(type="whole", operator="greaterThan", formula1="0"); d.add("B2:B6"); ws.add_data_validation(d)
ws.conditional_formatting.add("B2:B6", CellIsRule(operator="greaterThan", formula=["$B$7"], fill=PatternFill("solid", bgColor="FFC7CE")))
wb.save("full.xlsx")
wb = openpyxl.load_workbook("full.xlsx"); ws = wb["Q3 Tx"]; ws.insert_rows(1, 2); ws["A1"] = "Q3 budget"; ws.insert_cols(1); wb.save("title.xlsx")`)
  b = await read('title.xlsx', 'w = wb["Q3 Tx"]; c = wb["Summary"]._charts[0].ser[0]; f = list(w.conditional_formatting)[0]\nout["x"] = [c.val.numRef.f, (c.cat.numRef or c.cat.strRef).f, c.tx.strRef.f, w.tables["Tx"].ref, str(w.merged_cells), w.column_dimensions["B"].width, w.row_dimensions[9].height, str(w.data_validations.dataValidation[0].sqref), str(f.sqref), f.rules[0].formula]')
  is('a title above: the sums', [...second(b).slice(0, 2), b['Q3 Tx'][8][2]], ["=SUM('Q3 Tx'!C4:C5)", "=SUM('Q3 Tx'!C6:C8)", '=SUM(C4:C8)'])
  is('a title above: chart, table, merged cells, sizes and rules', b.x, ["'Q3 Tx'!$C$4:$C$8", "'Q3 Tx'!$B$4:$B$8", "'Q3 Tx'!C3", 'B3:C8', 'B11:C11', 31, 40, 'C4:C8', 'C4:C8', ['$C$9']])
  // What goes, and what no longer has a place.
  await py(OPEN + 'ws.delete_rows(5); s["C1"] = "=\'Q3 Tx\'!B6"; wb.save("less.xlsx")'); b = await read('less.xlsx')
  is('a row less', [second(b)[1], b['Q3 Tx'][5][1]], ["=SUM('Q3 Tx'!B4:B5)", '=SUM(B2:B5)'])
  // Only a number right below a sum belongs to it, and only where no other sum begins.
  const added = async (code) => { await py(OPEN + code + '\nwb.save("c.xlsx")'); return second(await read('c.xlsx')).slice(0, 2) }
  is('between two sums nobody knows whose it is', await added('ws.insert_rows(4); ws["A4"] = "Bonus"; ws["B4"] = 300'), ["=SUM('Q3 Tx'!B2:B3)", "=SUM('Q3 Tx'!B5:B7)"])
  is('a sum in the new row is no cost', await added('ws.insert_rows(7); ws["A7"] = "Total costs"; ws["B7"] = 2555'), ["=SUM('Q3 Tx'!B2:B3)", "=SUM('Q3 Tx'!B4:B6)"])
  is('an empty new row changes nothing', await added('ws.insert_rows(7)'), ["=SUM('Q3 Tx'!B2:B3)", "=SUM('Q3 Tx'!B4:B6)"])
  is('what the script writes itself stays', await added('ws.insert_rows(7); ws["A7"] = "Car"; ws["B7"] = 165; s["B3"] = "=SUM(\'Q3 Tx\'!B4:B7)"'), ["=SUM('Q3 Tx'!B2:B3)", "=SUM('Q3 Tx'!B4:B7)"])
  is('a script that moves the formulas itself keeps doing it', await added('from openpyxl.formula.translate import Translator\nws.insert_rows(1)\nfor row in range(2, 4): s.cell(row, 2).value = Translator(s.cell(row, 2).value, "B1").translate_formula("B2")'), ["=SUM('Q3 Tx'!B3:B4)", "=SUM('Q3 Tx'!B5:B7)"])
  // 153: rows that were made pretty before they were written. openpyxl put the numbers below them, and the script wrote over them later.
  const START2 = 'import openpyxl\nfrom openpyxl.styles import Font, PatternFill, Border, Side\nwb = openpyxl.Workbook(); ws = wb.active; ws.title = "S"\n', put = async (code) => { const r = await py(START2 + code + '\nwb.save("p.xlsx")'); return [(await read('p.xlsx')).S.map((r) => r.filter((c) => c !== null).join(' ')).join(' / '), r.stderr] }
  const pretty = await put('heads = ["Name", "Price", "Rent"]; ws.append(heads)\nfor i, h in enumerate(heads, 1): ws.cell(row=i, column=i + 1).font = Font(bold=True)\nfor r in [["Cedar", 420, 36], ["Elm", 380, 34]]: ws.append(r)\nfor row in range(2, 9): ws.cell(row=row, column=1).border = Border(top=Side(style="thin"))\nws.append(["Best", "Elm"])')
  is('153: rows go right below the last filled one', pretty[0], 'Name Price Rent / Cedar 420 36 / Elm 380 34 / Best Elm /  /  /  / ')
  check(/append\(\) went on right below the last filled row.*S: row 2 on, not row 4/.test(pretty[1]), '153: and the script hears it', pretty[1])
  for (const [what, code, want] of [
    ['an empty row that was asked for', 'ws.append(["a"]); ws.append([]); ws.append(["b"])', 'a /  / b'], ['a row of empty texts', 'ws.append(["a"]); ws.append(["", ""]); ws.append(["b"])', 'a /  / b'],
    ['a title over two rows', 'ws["A1"] = "Title"; ws.merge_cells("A1:C2"); ws.append(["b"])', 'Title /  / b'], ['a merged name beside its rows', 'ws.append(["a", 1]); ws.append([None, 2]); ws.merge_cells("A1:A3"); ws.append([None, 3])', 'a 1 / 2 / 3'], ['cells that were written one by one', 'ws["A3"] = "x"; ws.append(["b"])', ' /  / x / b'],
    ['a coloured line between two parts', 'ws.append(["a", 1])\nfor c in (1, 2): ws.cell(row=2, column=c).fill = PatternFill("solid", fgColor="CCCCCC")\nws.append(["b", 2])', 'a 1 /  / b 2'],
  ]) { const [got, said] = await put(code); is('as it was: ' + what, got, want); check(!/append\(\)/.test(said), 'and nothing is said: ' + what, said) }
  await put('ws.append(["Item", "Cost"]); ws.append(["Rent", 900])\nfor r in range(3, 400): ws.cell(row=r, column=2).number_format = "0.00"')
  await py('import openpyxl\nwb = openpyxl.load_workbook("p.xlsx"); ws = wb.active; ws.append(["Food", 300]); wb.save("p2.xlsx")')
  is('a form with formats far down', (await read('p2.xlsx')).S.slice(1, 4).map((r) => r.join(' ')), ['Rent 900', 'Food 300', ' '])
  // Rows that landed far below their headings are named, and a title or a form above a table is not.
  const { hollow } = app('sheet-below.cjs'), { numbered } = app('sheet-sums.cjs'), one = (rows) => hollow([{ name: 'S', rows: new Map([...numbered(rows)].filter(([, r]) => [...r.values()].some((o) => o.v !== ''))) }])
  check(/nothing in rows 2 to 5 of the sheet "S", right below its headings/.test(one([['Property', 'Price', 'Rent'], [], [], [], [], ['Best', 'Elm'], ['Pine', '510000', '4100'], ['Oak', '380000', '3400']])), '153: rows that landed too low', '')
  for (const [what, rows] of [['a table as it should be', [['Name', 'Price', 'Rent'], ['Elm', '380', '34'], ['Oak', '400', '36'], ['Pine', '510', '41']]], ['a title and room below it', [['Report 2026'], [], [], [], ['Name', 'Price', 'Rent'], ['Elm', '380', '34'], ['Oak', '400', '36']]],
    ['a head with facts, then a table', [['Client', 'Acme', 'Berlin'], [], [], [], ['Item', 'Hours', 'Rate'], ['Design', '10', '90'], ['Build', '20', '90']]], ['one line for a gap', [['Name', 'Price', 'Rent'], [], ['Elm', '380', '34'], ['Oak', '400', '36'], ['Pine', '510', '41']]]]) is('no word about ' + what, one(rows), '')
  // The rows a script calculated are shown to the model, unless it printed them itself.
  await put('for r in [["Property", "Income", "Rate"], ["Cedar", 29400, 7.01], ["Elm", 27600, 7.26], ["Pine", 31800, 6.24]]: ws.append(r)')
  const { unsaid } = app('sheet-results.cjs'), made = path.join(dir, 'p.xlsx')
  check(/Cedar \| 29400 \| 7\.01/.test(unsaid(made, 'Saved p.xlsx')), '153: the finished rows are shown', unsaid(made, 'Saved p.xlsx'))
  is('what was printed is not shown twice', unsaid(made, 'Cedar $29,400 7.01%\nElm $27,600 7.26%\nPine $31,800 6.24%'), '')
  // 134: the script that was sent three times and failed three times.
  await py(OPEN + `from openpyxl.chart import BarChart, Reference
from openpyxl.styles import PatternFill, Font
have = ws["B2:B4"].value
chart = BarChart(); chart.type = "colStacked"; chart.title = "Overview"
chart.add_data(Reference(ws, min_col=2, min_row=2, max_row=4), title="Income"); ws.add_chart(chart, "D2")
for row in ws.iter_rows(min_row=1, max_row=1): row.font = {"bold": True, "color": "#1F3864", "size": 12}
ws["A2"].fill = {"start_color": "D9E2F3"}; ws["A3"].fill = PatternFill(start_color="E8F0E9"); ws["A4"].border = {"left": {"color": "000000", "style": "thin"}}; ws["A1:B1"].alignment = {"horizontal": "center", "wrapText": True}
ws["B2:B7"].number_format = "$#,##0.00"; ws["A5"].fill = PatternFill("solid", fgColor="FF00FF00"); ws["A6"].font = Font(bold=True, color="C00000"); ws["C1"] = str(have)
assert isinstance(ws["A1:B2"], tuple) and len(ws["A1:B2"]) == 2 and ws["A1:B2"][0][1].value == "Amount" and [c.value for c in ws[2]][:2] == ["Salary", 5400]
wb.save("look.xlsx")`)
  b = await read('look.xlsx', `w = wb["Q3 Tx"]; c = w._charts[0]
out["x"] = [w["C1"].value, w["B1"].font.b, w["A1"].font.color.rgb, w["A2"].fill.fill_type, w["A2"].fill.fgColor.rgb, w["A3"].fill.fill_type, w["A3"].fill.fgColor.rgb, w["A4"].border.left.style, w["B1"].alignment.horizontal, w["B1"].alignment.wrap_text, w["B4"].number_format, w["A5"].fill.fgColor.rgb, w["A6"].font.color.rgb, c.type, c.grouping, c.ser[0].tx.v, c.x_axis.delete, w["A7"].fill.fill_type]`)
  is('134: fonts, fills, borders and charts as they were meant', b.x, ['[5400, 950, 1950]', true, '001F3864', 'solid', '00D9E2F3', 'solid', '00E8F0E9', 'thin', 'center', true, '$#,##0.00', 'FF00FF00', '00C00000', 'col', 'stacked', 'Income', false, null])
  const bad = await runPython({ code: OPEN + 'ws["A1:B2"].colour_of_it.x = 1\nwb.save("no.xlsx")', cwd: dir })
  check(bad.exitCode === 1 && !fs.existsSync(path.join(dir, 'no.xlsx')), 'what means nothing is still an error', bad)
  console.log(`ScriptBookChecks: ${n} checks passed`)
}
main().then(() => fs.rmSync(dir, { recursive: true, force: true }), (e) => { console.error(e); fs.rmSync(dir, { recursive: true, force: true }); process.exitCode = 1 })
