'use strict'
// Issues 134 and 148: "make me a monthly budget sheet" came out with one row, with zeros in every cell, or with totals that added up themselves.
// The app has one line that makes such a workbook, and the model names its rows. Here stand the requests that this is for and those that it is not
// for, the ways a model writes the call, and what the formulas say once somebody has typed numbers in.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-budget-plans-'))
process.env.DSH_HOME = path.join(dir, 'home')
const app = (f) => require(path.join(root, 'app', f)), at = (n) => path.join(dir, n)
const B = app('budget-plan.cjs'), D = app('defects.cjs'), R = app('sheet-results.cjs'), S = app('sheet-sums.cjs'), { runPython } = app('local-tools.cjs')
let passed = 0
const failed = [], check = (ok, what, got) => { ok ? passed++ : failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 700))) }, is = (what, got, want) => check(JSON.stringify(got) === JSON.stringify(want), what, got)
const run = (code) => runPython({ code, cwd: dir }), line = (ask) => /The line is: (.*)/.exec(B.first(ask, dir)?.note || '')?.[1] || ''
function requests() {
  for (const [ask, want] of [
    ['make me a monthly personal budget excel sheet', 'plan("Monthly_Personal_Budget.xlsx", income='], ['can you make me a budgeting spreedsheet', 'plan("Budget.xlsx", income='], ['create a simple budget sheet for a college student, i will fill in the numbers', 'income='],
    ['make a wedding budget excel with estimated and actual costs', 'plan("Wedding_Budget.xlsx", costs='], ['excel sheet to plan the budget of a school event', 'plan("Budget.xlsx", costs='], ['budget spreadsheet with all 12 months across the top and totals', 'months=12)'],
    ['make me an annual household budget in excel', 'months=12)'], ['budget spreadsheet for my small coffee shop with revenue, costs and profit', 'words=["Revenue", "Costs", "Profit"])'], ['a family budget excel in euros with a pie chart', 'currency="€", chart="pie")'], ['make an expense tracker spreadsheet for me', 'tracker("Expense_tracker.xlsx", categories='],
    ['track my daily expenses in an excel sheet', 'tracker('], ['make me a budget spreadsheet: salary 4200, rent 1300, food 450 and gym 35', 'income={"…": 0}, costs={"…": 0, "…": 0})'], ['make me a wedding budget spreadsheet for $15,000', 'costs={"…": ["…", "…"], "…": ["…", "…"]}, total=15000)'], ['make a budget spreadsheet for our trip to rome with 2000 euros', 'total=2000, currency="€")'], ['wedding budget excel with a limit of 20k', 'total=20000)'], ['make a club budget called club_2027.xlsx in excel', 'plan("club_2027.xlsx"'],
  ]) check(line(ask).startsWith('from fc_budget import ') && line(ask).includes(want), 'this budget is made in one line: ' + ask, line(ask))
  // Another layout is wanted, or the numbers have to come from somewhere, or no new budget at all.
  for (const ask of ['make me a yearly budget workbook with a sheet for income, a sheet for expenses and a summary sheet', '50/30/20 budget spreadsheet in excel', 'make a shared expenses sheet for 3 roommates to split bills', 'budget template for a renovation with a 10% contingency', 'budget excel with columns for owner, item and due date',
    'make a budget spreadsheet from bank.csv', 'make a spreadsheet for my youtube videos', 'whats a good budget for a family of four', 'explain budgeting in excel', 'open budget.xlsx', 'add a total row to my budget spreadsheet', 'make a word document about our budget', 'compare the budget of 2024 and 2025 in excel', 'make me an invoice in excel', 'make me a budget as pdf and excel', 'make a budget spreadsheet, i earn 3000 a month'])
    is('this is no such budget: ' + ask, B.first(ask, dir), null)
  fs.writeFileSync(at('Family_Budget.xlsx'), 'x'); check(line('make a family budget spreadsheet').includes('"Family_Budget_2.xlsx"'), 'A file that is there keeps its name for itself', line('make a family budget spreadsheet')); fs.rmSync(at('Family_Budget.xlsx'))
  const empty = B.first('make a family budget spreadsheet', dir), known = B.first('budget spreadsheet: salary 4200, rent 1300, food 450', dir)
  check(empty.tool === 'run_python' && empty.act && /Leave out all amounts/.test(empty.note) && !/Leave out/.test(known.note) && /with its amount/.test(known.note), 'Amounts are named only where the person gave them', [empty.note, known.note])
}
const cells = (f, sheet) => { const s = D.grids(at(f)).find((s) => s.name === sheet) || { rows: new Map() }; return [...s.rows.values()].map((r) => [...r.values()].map((o) => (o.f ? '=' + o.x : o.v))) }
// Types numbers into cells and gives back what the named ones show then.
async function typed(f, values, look) {
  const r = await run(`import openpyxl, datetime\nwb = openpyxl.load_workbook("${f}")\nfor k, v in ${JSON.stringify(Object.entries(values))}:\n    s, c = k.rsplit("!", 1)\n    wb[s][c] = datetime.date.fromisoformat(v) if isinstance(v, str) and v[:2] == "20" else v\nwb.save("typed.xlsx")`)
  if (r.exitCode) return r.stderr
  await R.fill(at('typed.xlsx'))
  const got = await run(`import openpyxl, json\nwb = openpyxl.load_workbook("typed.xlsx", data_only=True)\nprint(json.dumps([wb[k.rsplit("!", 1)[0]][k.rsplit("!", 1)[1]].value for k in ${JSON.stringify(look)}]))`)
  try { return JSON.parse(got.stdout) } catch { return got.stderr || got.stdout }
}
async function plans() {
  // The names of the rows come in many forms, and all of them mean the same.
  for (const [i, costs] of ['{"Housing": ["Rent", "Power"], "Food": ["Groceries"]}', '[("Housing", ["Rent", "Power"]), ("Food", ["Groceries"])]', '{"Housing": {"Rent": None, "Power": None}, "Food": {"Groceries": None}}', '{"Housing": [{"name": "Rent"}, {"name": "Power"}], "Food": "Groceries"}'].entries()) {
    const r = await run(`from fc_budget import plan; plan("p${i}.xlsx", income=["Salary", "Net bonus"], costs=${costs})`)
    if (r.exitCode) { check(false, 'the call runs: ' + costs, r.stderr.slice(-300)); continue }
    is('the rows are the same: ' + costs, cells(`p${i}.xlsx`, 'Budget').map((r) => r[1]).filter((v) => /^(?:Salary|Net bonus|Rent|Power|Groceries)$/.test(v)), ['Salary', 'Net bonus', 'Rent', 'Power', 'Groceries'])
  }
  const ask = 'make me a monthly personal budget excel sheet', good = (f, ask) => is(f + ': nothing to correct', D.defects(at(f), { asked: ask, about: ask, fresh: true, folder: dir, sources: [] }), [])
  good('p0.xlsx', ask)
  check(!cells('p0.xlsx', 'Budget').flat().some((v) => /^0(?:\.0+)?$/.test(v)), 'No zeros where the person is to write', cells('p0.xlsx', 'Budget'))
  // Rows: 1 headings, 2 Income, 3 and 4 its rows, 5 total, 7 Expenses, 8 to 10, 11 total, 13 net.
  is('Typed amounts are added up', await typed('p0.xlsx', { 'Budget!C3': 3000, 'Budget!C4': 200, 'Budget!C8': 1200, 'Budget!C9': 90, 'Budget!C10': 400, 'Budget!D3': 3100, 'Budget!D8': 1200, 'Budget!D10': 450 }, ['Budget!C5', 'Budget!C11', 'Budget!C13', 'Budget!D13', 'Budget!E3', 'Budget!E10', 'Budget!E13', 'By category!B2', 'By category!C3', 'By category!B4']), [3200, 1690, 1510, 1450, 100, -50, 50, 1290, 450, 1690])
  await run('from fc_budget import plan; plan("given.xlsx", income={"Salary": 4200}, costs={"Rent": "$1,300", "Food": 450, "Gym": 35}, chart="pie")')
  good('given.xlsx', 'make me a budget spreadsheet: salary 4200, rent 1300, food 450 and gym 35, with a pie chart')
  is('Given amounts and their sums', [await typed('given.xlsx', {}, ['Budget!B4', 'Budget!B10', 'Budget!B12']), D.book(at('given.xlsx')).charts], [[4200, 1785, 2415], 1])
  await run('from fc_budget import plan; plan("year.xlsx", income=["Sales"], costs={"Staff": ["Wages"], "Goods": ["Beans", "Milk"]}, months=12, words=["Revenue", "Costs", "Profit"], currency="EUR")')
  good('year.xlsx', 'budget spreadsheet for my cafe with all 12 months, revenue, costs and profit in euros')
  is('Twelve months with their totals', await typed('year.xlsx', { 'Budget!C3': 900, 'Budget!D3': 1000, 'Budget!C7': 300, 'Budget!D8': 50, 'Budget!N9': 20 }, ['Budget!C1', 'Budget!N1', 'Budget!O3', 'Budget!C12', 'Budget!D12', 'Budget!O12', 'By category!B3']), ['Jan', 'Dec', 1900, 600, 950, 1530, 70])
  check(['Total Revenue', 'Total Costs', 'Profit'].every((w) => cells('year.xlsx', 'Budget').some((r) => r[0] === w)), 'The words of the business', cells('year.xlsx', 'Budget').map((r) => r[0]))
  await run('from fc_budget import plan; plan("wedding.xlsx", costs={"Venue": ["Hall", "Decor"], "Food": ["Catering"]}, total=20000)')
  good('wedding.xlsx', 'make a wedding budget excel for $20,000 with estimated and actual costs')
  is('One sum for an event, and what is left of it', await typed('wedding.xlsx', { 'Budget!C3': 5000, 'Budget!C5': 7000, 'Budget!D3': 5500 }, ['Budget!C6', 'Budget!C8', 'Budget!C9', 'Budget!D9']), [12000, 20000, 8000, 14500])
  const none = await run('from fc_budget import plan; plan("none.xlsx", income=["…"], costs={"…": ["…"]})')
  check(none.exitCode !== 0 && /Name the rows/.test(none.stderr) && !fs.existsSync(at('none.xlsx')), 'The example itself makes no file', none.stderr)
}
async function trackers() {
  const r = await run('from fc_budget import tracker; tracker("t.xlsx", categories=["Groceries", "Rent"], income=["Salary"], year=2026, chart=True)')
  check(r.exitCode === 0 && D.book(at('t.xlsx')).charts === 1, 'A list to write payments into', r.stderr || r.stdout)
  is('t.xlsx: nothing to correct', D.defects(at('t.xlsx'), { asked: 'make an expense tracker spreadsheet for me with a chart', about: 'make an expense tracker spreadsheet for me with a chart', fresh: true, folder: dir, sources: [] }), [])
  is('Its entries are added up by category and by month', await typed('t.xlsx', { 'Entries!A2': '2026-01-03', 'Entries!C2': 'Rent', 'Entries!E2': 900, 'Entries!A3': '2026-01-31', 'Entries!C3': 'Groceries', 'Entries!E3': 60.5, 'Entries!A4': '2026-02-01', 'Entries!C4': 'Groceries', 'Entries!E4': 40, 'Entries!A5': '2026-02-01', 'Entries!C5': 'Salary', 'Entries!D5': 2500 },
    ['Summary!B2', 'Summary!B3', 'Summary!B4', 'Summary!B7', 'Summary!B8', 'Summary!B9', 'Months!C2', 'Months!C3', 'Months!D3', 'Months!D14']), [2500, 1000.5, 1499.5, 100.5, 900, 1000.5, 960.5, 40, 2460, 1499.5])
}
// Planned amounts were given, and what is really spent is not known yet. An empty column of the numbers that were given is still a fault.
function waiting() {
  const rows = (list) => new Map(list.map((r, i) => [i + 1, new Map(r.flatMap((v, k) => (v === '' ? [] : [[k + 1, String(v)[0] === '=' ? { v: '0', f: true, x: v.slice(1) } : { v: String(v), f: false, x: '' }]])))])), says = (list, ask) => S.check(rows(list), '', null, S.sourced(ask)).map((b) => b.what)
  const ask = 'budget spreadsheet: salary 4200, rent 1300, food 450', plan = [['Item', 'Planned', 'Actual'], ['Rent', 1300, ''], ['Food', 450, ''], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)']]
  check(says([['Item', 'Planned'], ['Hall', ''], ['Food', ''], ['Total', '=SUM(B2:B3)'], ['Whole budget', 20000], ['Hall and food', 900]], 'make a wedding budget excel').some((s) => /only empty cells/.test(s)), 'An amount beside empty cells is still a fault')
  is('The sum to stay within is no such amount', says([['Item', 'Planned'], ['Hall', ''], ['Food', ''], ['Total', '=SUM(B2:B3)'], ['Whole budget', 20000]], 'make a wedding budget excel for $20,000'), [])
  is('The column for what was spent waits', says(plan, ask), [])
  check(says(plan, ask + ', and i actually spent 1300 and 470').some((s) => /only empty cells/.test(s)), 'But not when the request says what was spent', says(plan, ask + ', and i actually spent 1300 and 470'))
  check(says([['Item', 'Amount', 'Notes'], ['Rent', '', ''], ['Food', '', ''], ['Total', '=SUM(B2:B3)', '']], ask).some((s) => /only empty cells/.test(s)), 'And an amount that was given may not be missing')
}
;(async () => {
  requests(); waiting(); await plans(); await trackers()
  if (failed.length) { console.log(`${failed.length} failed, ${passed} passed\n` + failed.join('\n')); process.exitCode = 1; return }
  console.log(`BudgetPlanChecks: ${passed} passed`)
  fs.rmSync(dir, { recursive: true, force: true })
})()
