'use strict'
// Issue 225: "modify this spreadsheet, rename the tab, add one tab with the totals by brand and one by store for each brand". In 18 runs with a small model no
// workbook came out right. Here stand the step that writes such tabs, the requests it is read from, and the ones that it is not for.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-summary-tabs-')), home = path.join(dir, 'home')
process.env.DSH_HOME = home
const app = (f) => require(path.join(root, 'app', f)), at = (n) => path.join(dir, n)
const S = app('summary-tabs.cjs'), T = app('table-copy.cjs'), D = app('defects.cjs'), R = app('sheet-results.cjs'), { runPython } = app('local-tools.cjs')
let passed = 0
const failed = [], check = (ok, what, got) => { ok ? passed++ : failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 900))) }, is = (what, got, want) => check(JSON.stringify(got) === JSON.stringify(want), what, got)
const run = async (code) => { // Python ends its lines with \r\n on Windows.
  const r = await runPython({ code, cwd: dir }); r.stdout = r.stdout.replaceAll("\r\n", "\n"); return { ...r, all: `${r.stdout}\n${r.stderr}` } }
// The finished cells of a sheet, worked out by the office program of the app.
const cells = (file, name) => [...D.grids(at(file)).find((s) => s.name === name).rows.values()].map((r) => Array.from({ length: Math.max(...r.keys()) }, (_, i) => { const v = r.get(i + 1)?.v ?? ''; return v !== '' && !isNaN(v) ? Math.round(v * 1e6) / 1e6 : v }))
const MAKE = `import openpyxl, datetime
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Shop Report"
ws.append(["Shop Number", "Label Name", "Department", "Week to Date Units Sold", "Week to Date Sold $", "Week to Date Units in Stock", "Year to Date Units Sold", "Year to Date Sold $", "Year to Date Units in Stock", "Unit Cost"])
for i in range(36):
    ws.append([f"Shop {i % 12 + 1}", ["Otter", "Heron", "Lynx"][i % 3], ["Bags", "Belts"][i % 2], i + 1, (i + 1) * 2.5, 0 if i % 3 == 2 else i + 40, i * 7 + 3, (i * 7 + 3) * 2.5, i + 400, 1.25])
o = wb.create_sheet("Cover"); o["A1"] = "Sold this week"; o["B1"] = "=SUM('Shop Report'!D2:D37)"
wb.save("shops.xlsx")
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Orders"
ws.append(["Printed", datetime.date(2026, 5, 1)]); ws.append([]); ws.append(["Order Date", "Region", "SKU", "Units", "Price (each", "Amount ", "Due"])
for i in range(24):
    ws.append([datetime.datetime(2026, 1 + i % 3, 1 + i), ["North", "South ", "N*", None, ">5", "O'Neil"][i % 6], ["00123", "123", 124][i % 3], i + 1, 1.5, (i + 1) * 1.5, datetime.datetime(2026, 4, 1) if i % 2 else "2026-04-03"])
ws.append(["Total", None, None, None, None, 450])
wb.save("orders.xlsx")`
const ASK = `Using the attached shop report, modify this spreadsheet and rename it the "Data" tab. Create a new tab "Sold by Label". It should only show the totals by label, with the following column headers: Label, WTD Units Sold, WTD Sold $, WTD Units in Stock, WTD SR%, YTD Units Sold, YTD Sold $, YTD Units in Stock, and YTD SR%.

For the second tab, please title it "Sold by Shop". The "Sold by Shop" tab should total by shop for each label and include the following column headers, Shop, Label Name, WTD Units Sold, WTD Total Sold $, WTD Units in Stock, and WTD SR%.

The formula for the sell rate is SR% = Sold/Units in Stock. Please include grand totals.`
async function tabs() {
  const made = await run(MAKE); check(made.exitCode === 0, 'The workbooks are there', made.all)
  const it = S.step(at('shops.xlsx'), ASK, 'shops.xlsx')
  check(it && it.code.includes('"Label": "by Label Name", "WTD Units Sold": "sum Week to Date Units Sold"') && it.code.includes('"Shop": "by Shop Number", "Label Name": "by Label Name"') && it.code.includes('"WTD SR%": "WTD Units Sold / WTD Units in Stock"') && it.code.includes('"YTD SR%": "YTD Units Sold / YTD Units in Stock"') && it.code.includes('rename={"Shop Report": "Data"}'), 'Every column of both tabs is read from the request', it)
  check(/"SR%" is calculated from Units Sold and not from Sold \$/.test(it?.notes.join()), 'What was decided for the person is told', it?.notes)
  const r = await run(it.code); check(r.exitCode === 0 && /^Saved shops\.xlsx\. "Data" keeps its 36 rows as they were\./.test(r.stdout) && /"Sold by Label": one row for each Label[^\n]* 3 in all: [^\n…]*"Grand Total" in row 5/.test(r.stdout) && !/PivotTable/.test(r.stdout) && /The person asked for a pivot table\. [^\n]*no PivotTable object/.test((await run(`import os; os.environ["FC_ASK"] = "insert a pivot table"\n${it.code}`)).stdout), 'The step says what it made', r.all); if (r.exitCode) return
  is('The sheets', D.grids(at('shops.xlsx')).map((s) => s.name), ['Data', 'Cover', 'Sold by Label', 'Sold by Shop'])
  const label = D.grids(at('shops.xlsx'))[2].rows
  check([...label.get(2).values()].slice(1).every((o) => o.f) && /^SUMIFS\('Data'!/.test(label.get(2).get(2).x) && /^IFERROR\(B2\/D2,""\)/.test(label.get(2).get(5).x), 'The totals are live formulas', [...label.get(2).values()])
  await R.fill(at('shops.xlsx'))
  const sum = (k, f) => Array.from({ length: 36 }, (_, i) => i).filter((i) => k(i)).reduce((n, i) => n + f(i), 0), six = (n) => Math.round(n * 1e6) / 1e6
  const line = (name, k, all) => { const a = sum(k, (i) => i + 1), s = sum(k, (i) => (i % 3 === 2 ? 0 : i + 40)), y = sum(k, (i) => i * 7 + 3), z = sum(k, (i) => i + 400); return [...name, a, a * 2.5, s, s ? six(a / s) : '', ...(all ? [y, y * 2.5, z, six(y / z)] : [])] }
  const got = cells('shops.xlsx', 'Sold by Label')
  is('One row for each label, in order, and the sums are right', got, [['Label', 'WTD Units Sold', 'WTD Sold $', 'WTD Units in Stock', 'WTD SR%', 'YTD Units Sold', 'YTD Sold $', 'YTD Units in Stock', 'YTD SR%'], line(['Heron'], (i) => i % 3 === 1, true), line(['Lynx'], (i) => i % 3 === 2, true), line(['Otter'], (i) => i % 3 === 0, true), line(['Grand Total'], () => true, true)])
  const shop = cells('shops.xlsx', 'Sold by Shop')
  is('Shop 2 comes before Shop 10', [shop.length, shop[1], shop[2][0], shop.at(-2)[0]], [14, line(['Shop 1', 'Otter'], (i) => i % 12 === 0), 'Shop 2', 'Shop 12'])
  is('A formula of another sheet follows the new name of the sheet', cells('shops.xlsx', 'Cover'), [['Sold this week', 666]])
  // What a name, a date or a blank does to SUMIFS.
  const odd = await run(`from fc_tabs import tabs
tabs("orders.xlsx", {"Regions": {"Region": "Region", "Units": "sum Units", "Revenue": "Units * Price (each", "Mean": "average Amount", "Orders": "count rows", "Largest": "max Amount", "Per unit": "Amount / Units"},
  "SKUs": {"SKU": "by SKU", "Amount": ""}, "Months": {"Month": "by month of Order Date", "Amount": "total Amount"}}, out="odd.xlsx")`)
  check(odd.exitCode === 0 && /"Months": one row for each Month \(Month = month of Order Date\), 3 in all: Jan 2026, Feb 2026, Mar 2026, and/.test(odd.stdout), 'Groups of all kinds', odd.all); if (odd.exitCode) return
  await R.fill(at('odd.xlsx'))
  const ids = Array.from({ length: 24 }, (_, i) => i), part = (i) => ids.filter((n) => n % 6 === i), row = (name, i) => { const mine = part(i), u = mine.reduce((n, x) => n + x + 1, 0); return [name, u, u * 1.5, six(u * 1.5 / mine.length), mine.length, (mine.at(-1) + 1) * 1.5, 1.5] }
  is('Names with a star, a sign, a blank behind them, and none at all', cells('odd.xlsx', 'Regions').slice(1), [row('>5', 4), row('N*', 2), row('North', 0), row("O'Neil", 5), row('South', 1), row('(blank)', 3), ['Grand Total', 300, 450, 18.75, 24, 36, 1.5]])
  is('00123 and 123 are two articles', cells('odd.xlsx', 'SKUs').slice(1).map((r) => r[1]), [138, 150, 162, 450])
  is('The months', cells('odd.xlsx', 'Months').slice(1).map((r) => r[1]), [138, 150, 162, 450])
  for (const [what, code, want] of [
    ['a heading that is not there', '{"T": {"Region": "by Region", "X": "sum Quantum"}}', /has no column "Quantum"\. Its headings in row 3 are: Order Date, Region/], ['nothing to group by', '{"T": {"Units": "sum Units"}}', /needs a column to group by/], ['a list', '{"T": ["Region", "Units"]}', /Give the columns of "T" as/],
    ['the sheet with the rows itself', '{"Orders": {"Region": "by Region", "Units": "sum Units"}}', /is the sheet with the rows themselves/], ['a product beside other steps', '{"T": {"Region": "by Region", "X": "Units * Price (each / 2"}}', /Give the product a column of its own/], ['months of a text', '{"T": {"Month": "by month of Due", "Units": "sum Units"}}', /"Due" holds dates as text/],
  ]) { const r = await run(`from fc_tabs import tabs\ntabs("orders.xlsx", ${code}, out="bad.xlsx")`); check(r.exitCode !== 0 && want.test(r.all) && !fs.existsSync(at('bad.xlsx')), 'The step refuses ' + what, r.all.slice(-500)) }
}
function requests() {
  const one = (ask, file = 'orders.xlsx') => S.likely(at(file), ask, file).split('\n')[2]?.trim() || ''
  is('One tab in everyday words', ['add a new sheet with the total amount per region', 'add a second tab called "Months" with amount by month', 'make a tab with the number of orders by region and SKU please', 'insert a pivot table of units and amount by region', 'create a new tab with the average price per region'].map((a) => one(a)), [
    '"By Region": {"Region": "by Region", "Total Amount": "sum Amount"},', '"Months": {"Month": "by month of Order Date", "Total Amount": "sum Amount"},', '"By Region and SKU": {"Region": "by Region", "SKU": "by SKU", "Count": "count rows"},', '"By Region": {"Region": "by Region", "Total Units": "sum Units", "Total Amount": "sum Amount"},', '"By Region": {"Region": "by Region", "Average Price (each": "average Price (each"},'])
  for (const ask of ["what's the total by region?", 'add a new sheet with totals by customer', 'add a tab with the top 5 orders', 'sort the sheet by region', 'make the header row bold', 'make a chart of the amount by region']) is('Nothing for: ' + ask, one(ask), '')
  const listed = (ask) => S.step(at('orders.xlsx'), ask, 'orders.xlsx')?.code.split('\n')[2].trim() || ''
  is('A name without quotes, and a list with a line for each column', [listed('Add a tab called Region Totals with the totals per region and these columns: Region, Units, Amount.'), listed('Please create a new sheet named "Overview" that sums up the orders. Columns:\n- Region\n- SKU\n- Amount\n\nThanks!'), listed('Add a tab called Region Totals with the totals per region and these columns: Region, Units, Profit.')],
    ['"Region Totals": {"Region": "by Region", "Units": "sum Units", "Amount": "sum Amount"},', '"Overview": {"Region": "by Region", "SKU": "by SKU", "Amount": "sum Amount"},', ''])
  const books = [{ name: 'shops.xlsx', opens: 'shops.xlsx' }], first = (ask, b = books) => S.first(ask, b, at('shops.xlsx'))
  const full = S.first(ASK.replaceAll('"Data"', '"Rows"'), [{ name: 'shops.xlsx', opens: at('shops.xlsx') }], at('shops.xlsx'))
  check(/out="shops updated\.xlsx"\)$/.test(full?.page?.input.code), 'Another file of that name in the project is left alone', full)
  check(first(ASK.replaceAll('"Data"', '"Rows"'))?.page && !first(ASK + ' But ask me first.')?.page, 'The app starts it, unless the person wants to be asked first')
  check(!first(ASK.replace('WTD Units in Stock, WTD SR%, YTD Units Sold', 'WTD Returns, WTD SR%, YTD Units Sold'))?.page, 'One column that is not plain, and the app does not start it')
  check(!first('Fix the typo in B3 of this sheet') && !first(ASK, [...books, ...books]), 'Nothing for other changes, and nothing for two workbooks')
}
async function names() {
  const said = T.about([{ name: 'orders.xlsx', file: at('orders.xlsx') }], () => '')
  is('The line that reads each sheet, with the names as they are written', said.split('\n'), ['pandas.read_excel("orders.xlsx", sheet_name="Orders", header=2) gives its 25 rows. Its columns, written exactly so: "Order Date", "Region", "SKU", "Units", "Price (each", "Amount ", "Due". In "SKU" 16 of 24 values are text, such as "00123": turn all of them into one kind first. In "Due" 12 of 24 values are text, such as "2026-04-03": turn all of them into one kind first, with pandas.to_datetime(column, format="mixed").'])
  const r = await run(`import pandas as pd\nd = pd.read_excel("orders.xlsx", sheet_name="Orders", header=2)\nprint(list(d.columns), len(d), pd.to_datetime(d["Due"], format="mixed").max())`)
  check(r.stdout.startsWith("['Order Date', 'Region', 'SKU', 'Units', 'Price (each', 'Amount ', 'Due'] 25 2026-04-03"), 'And it does', r.all)
  check(T.layout(at('orders.xlsx')) === 'Sheet "Orders": the names stand in row 3: A "Order Date", B "Region", C "SKU", D "Units", E "Price (each", F "Amount ", G "Due". The rows below go from 4 to 28.', 'The same by cells', T.layout(at('orders.xlsx')))
  // 116 stores stood over 267 rows, and the rows between them held a space in the column of the stores.
  const gaps = await run(`import openpyxl, pandas as pd
for name, gap in (("gaps.xlsx", [None, None]), ("spaces.xlsx", [" ", None])):
    b = openpyxl.Workbook(); s = b.active
    for r in [["Store ID#", "TY"], ["ID1", 5], gap, ["ID2", 6], gap, gap, ["ID3", 7]]: s.append(r)
    b.save(name)
for name, clean in (("gaps.xlsx", lambda d: d.dropna(how="all")), ("spaces.xlsx", lambda d: d.replace(r"^\\s*$", float("nan"), regex=True).dropna(how="all"))): print(len(pd.read_excel(name)), len(clean(pd.read_excel(name))))`), line = (n) => T.about([{ name: n, file: at(n) }], () => '').split('. Its')[0].split('gives ')[1]
  is('Empty rows between the others are told', [gaps.stdout.trim().split('\n'), line('gaps.xlsx'), line('spaces.xlsx')], [['6 3', '6 3'], 'its 3 rows and empty ones between them, which .dropna(how="all") takes out', 'its 3 rows and empty ones between them, which .replace(r"^\\s*$", float("nan"), regex=True).dropna(how="all") takes out'])
  // An empty row closes itself in the file, and the rows after it were counted one too low.
  await run('import openpyxl\nwb = openpyxl.Workbook(); ws = wb.active; ws.row_dimensions[2].height = 30; ws["A1"] = "x"; ws["A4"] = "Name"; ws["B4"] = "Sum"; ws["A5"] = "a"; ws["B5"] = 1; wb.save("gap.xlsx")')
  is('The rows after an empty one keep their numbers', [...D.grids(at('gap.xlsx'))[0].rows.keys()], [1, 4, 5])
}
async function scripts() {
  // "Year to Date" is no day. Looking for days in every column for each of 3,800 sums took 17 seconds, and 31000 pieces were taken for the day in 1984.
  const pieces = await run('import openpyxl\nwb = openpyxl.Workbook(); ws = wb.active\nfor r in (["Shop", "Year to Date Units", "Due"], ["A", 31000, 46100], ["B", 42000, 46200], ["C", 45500, 46300], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]): ws.append(r)\nwb.save("pieces.xlsx")'), wrong = D.defects(at('pieces.xlsx'), { asked: 'add a total', about: '', fresh: true, folder: dir, sources: [] }).join('\n')
  check(pieces.exitCode === 0 && !/Year to Date Units/.test(wrong) && /"Due", which holds days/.test(wrong), 'Units up to a date are no days, and a column of days still is', wrong)
  const r = await run(`import openpyxl
from openpyxl.chart import BarChart, Reference
wb = openpyxl.Workbook(); a = wb.active; a.title = "Q1"; a["A1"] = 5; a["A2"] = 6
b = wb.create_sheet("My Q1"); b["A1"] = "='Q1'!A1+Q1!A2+'My Q1'!C1"; b["A2"] = '=IF(Q1!A1>1,"Q1!",Q1)'
c = BarChart(); c.add_data(Reference(a, min_col=1, min_row=1, max_row=2)); b.add_chart(c, "E2")
a.title = "Data '26"
print(b["A1"].value, b["A2"].value, c.series[0].val.numRef.f)
b.name = "Sum"; print(wb.sheetnames)`)
  is('A new name of a sheet goes into every formula and chart', r.stdout.trim().split('\n'), [`='Data ''26'!A1+'Data ''26'!A2+'My Q1'!C1 =IF('Data ''26'!A1>1,"Q1!",Q1) 'Data ''26'!$A$1:$A$2`, `["Data '26", 'Sum']`])
  const sent = path.join(home, 'attachments', 'v1', 'files', 'ab'), up = path.join(sent, 'sent.xlsx'); fs.mkdirSync(sent, { recursive: true }); fs.copyFileSync(at('orders.xlsx'), up)
  const again = await run(`import openpyxl\np = ${JSON.stringify(up)}\nwb = openpyxl.load_workbook(p); wb["Orders"].title = "Data"; wb.save(p)\nwb = openpyxl.load_workbook(p); print(wb.sheetnames); wb["Data"]["J1"] = 1; wb.save(p)`)
  check(again.exitCode === 0 && /\['Data'\]/.test(again.stdout) && D.grids(at('sent.xlsx'))[0].name === 'Data' && D.grids(up)[0].name === 'Orders', 'A script that saved and opens the same path again goes on with what it saved', again.all)
}
async function step() {
  const { prepare } = app('truth.cjs'), tools = ['run_python', 'read', 'doc_analytics', 'write', 'glob'].map((name) => ({ function: { name } })), engine = { state: {}, json: async () => ({}) }, kept = path.join(home, 'kept'); fs.mkdirSync(kept, { recursive: true })
  await run(MAKE.replaceAll('"shops.xlsx"', '"new.xlsx"')); fs.renameSync(at('new.xlsx'), path.join(kept, 'report.xlsx'))
  const go = async (ask) => { const turn = {}, body = { messages: [{ role: 'system', content: '' }, { role: 'user', content: ask }], tools }, file = path.join(kept, 'report.xlsx'); await prepare({ engine, body, turn, ask, folder: dir, mode: 'work', used: 0, selected: { question: '' }, attached: ['report.xlsx'], tables: [{ name: 'report.xlsx', file }] }); return { truth: turn.truth, choice: body.tool_choice } }
  const a = await go(ASK), b = await go('Please add a new tab to this workbook with the total WTD Sold $ by department')
  check(/^from fc_tabs import tabs\ntabs\("report\.xlsx"/.test(a.truth?.page?.input.code) && a.choice === 'required' && a.truth.books && /Do not write them again/.test(a.truth.note), 'The app makes the tabs of a full request by itself', a)
  // A workbook of the project, in a folder of its own. It is changed where it lies.
  fs.mkdirSync(at('shop files'), { recursive: true }); fs.copyFileSync(at('orders.xlsx'), at('shop files/orders 26.xlsx'))
  const turn = {}, said = 'add a tab to shop files/orders 26.xlsx with the total amount per region', body = { messages: [{ role: 'system', content: '' }, { role: 'user', content: said }], tools }
  await prepare({ engine, body, turn, ask: said, folder: dir, mode: 'work', used: 0 })
  const code = /from fc_tabs[^]*?\n\}\)/.exec(turn.truth?.note)?.[0] || '', r = await run(code)
  check(/tabs\("shop files\/orders 26\.xlsx"/.test(code) && r.exitCode === 0 && D.grids(at('shop files/orders 26.xlsx')).map((s) => s.name).join() === 'Orders,By Region' && !fs.existsSync(at('orders 26.xlsx')), 'A workbook of the project is changed where it lies', [turn.truth?.note, r.all])
  // The stock job: a date over the table brought an empty column along, eight headings stood over nine values, and no row had a color although the request asks for it twice.
  const made = await run(`import openpyxl, pandas as pd
b = openpyxl.Workbook(); s = b.active; s.title = "Stock"
for r in [["Today's Date", 45842, "Month End", 45869], [], ["Product SKU", "In Stock", "Rate"]] + [[f"PRD-00{i}", 100 + i, 10 + i] for i in range(1, 7)]: s.append(r)
b.save("stock.xlsx")
d = pd.read_excel("stock.xlsx", sheet_name="Stock", header=2); print(list(d.columns))
def book(name, rows, color=None):
    b = openpyxl.Workbook(); s = b.active; s.append(["Product SKU", "In Stock", "Rate", "Days", "Out of Stock", "Pallets"])
    for c in s[1]: c.fill = openpyxl.styles.PatternFill("solid", fgColor="DDEBF7")
    for r in rows: s.append(r)
    if color:
        for c in s[3]: c.fill = openpyxl.styles.PatternFill("solid", fgColor=color)
    b.save(name)
day = [[*r, 9.5, "2026-07-13", i] for i, r in enumerate(d[["Product SKU", "In Stock", "Rate"]].values.tolist())]
book("shifted.xlsx", [[*r[:3], None, *r[3:]] for r in day]); book("right.xlsx", day); book("marked.xlsx", day, "FFF2CC"); book("white.xlsx", day, "FFFFFF")
b = openpyxl.load_workbook("right.xlsx"); b.active["D3"].font = openpyxl.styles.Font(color="FFC00000"); b.save("ink.xlsx")`)
  const about = require('../app/table-copy.cjs').about([{ name: 'stock.xlsx', file: at('stock.xlsx') }], () => ''), rows = 'Work out the days of stock. Round up the pallets and clearly highlight those rows.'
  check(/'Unnamed: 3'/.test(made.stdout) && /^pandas\.read_excel\("stock\.xlsx", sheet_name="Stock", header=2, usecols="A:C"\) gives its 6 rows\. Its columns, written exactly so: "Product SKU", "In Stock", "Rate"\./.test(about), 'An empty column is not read along', [about, made.all])
  // A new name for the sheet and new tabs in one step: the old sheet counted as lost, and the finished file was to be put back.
  fs.copyFileSync(at('right.xlsx'), at('own.xlsx'))
  const keep = process.env.FC_KEEP; process.env.FC_KEEP = at('keep')
  const told = (await runPython({ code: 'from fc_tabs import tabs\ntabs("own.xlsx", {"By Day": {"Day": "by Out of Stock", "Pallets": "sum Pallets"}}, rename={"Sheet": "Data"})', cwd: dir, root: dir, chat: 'tabs' })).fileChanges?.join('\n') || ''
  if (keep === undefined) delete process.env.FC_KEEP; else process.env.FC_KEEP = keep
  check(/the sheet Sheet is now called Data/.test(told) && !/LOST/.test(told), 'A sheet with a new name beside new tabs is not lost', told)
  // The heading was missed, so each key was empty. A later loop used the same name, and the note showed that value, with which the condition is true.
  const loop = (await run('rows = [["", 5], [None, 6], [None, 7]]\nsales, plan = {}, {}\nfor r in rows:\n    store_id = r[0]\n    if store_id is not None and str(store_id).strip() != "":\n        sales[store_id] = r[1]\nfor store_id in ["ID0001", "ID0002"]:\n    plan[store_id] = 1\nprint(len(sales), len(plan))')).stderr
  check(/sales stayed empty: the condition in line 5 was never true in 3 rounds: .*Last values: store_id = None\. /.test(loop) && !/ID0002/.test(loop), 'A condition that was never true is told with the values of its own loop', loop)
  const wrong = (file, asked = rows) => D.defects(at(file), { asked, fresh: true }).join('\n')
  check(/has numbers without a heading in the column G \(G2 is 0\), because its values stand one column too far to the right: D, "Days", is empty, and E2, under "Out of Stock", holds 9\.5\./.test(wrong('shifted.xlsx')) && !/Write what they are/.test(wrong('shifted.xlsx')), 'Values beside their headings are told as such', wrong('shifted.xlsx'))
  const color = /has no highlighted row or cell, though the request says "clearly highlight those rows"/, red = 'Work out the days of stock and color the low values red.'
  check(!/no highlighted/.test(wrong('ink.xlsx', red)) && /no highlighted/.test(wrong('right.xlsx', red)) && color.test(wrong('ink.xlsx')), 'Red letters are a color too, and no highlight', [wrong('ink.xlsx', red), wrong('ink.xlsx')])
  check(color.test(wrong('right.xlsx')) && color.test(wrong('white.xlsx')) && !color.test(wrong('marked.xlsx')) && !color.test(wrong('right.xlsx', 'Work out the days of stock and highlight the main problems in your answer.')) && !color.test(wrong('right.xlsx', 'No colors please, do not highlight any rows.')), 'Rows that are to be highlighted', [wrong('right.xlsx'), wrong('marked.xlsx')])
  check(!b.truth?.page && /"By Department": \{"Department": "by Department", "Total Week to Date Sold \$": "sum Week to Date Sold \$"\}/.test(b.truth?.note) && /Sheet "Shop Report": the names stand in row 1: A "Shop Number"/.test(b.truth.note), 'A short one gets the line for it', b.truth?.note)
}
async function main() {
  await tabs(); requests(); await names(); await scripts(); await step()
  fs.rmSync(dir, { recursive: true, force: true })
  if (failed.length) { for (const f of failed) console.log('FAIL ' + f); process.exitCode = 1; return }
  console.log(`Summary tab checks passed: ${passed}`)
}
main().catch((e) => { console.log('FAIL ' + e.stack); process.exitCode = 1 })
