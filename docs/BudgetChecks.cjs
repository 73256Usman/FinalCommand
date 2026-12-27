'use strict'
// The issues 134, 144, 148, 153 and 165: a small model fills an empty budget with sums that add up themselves, counts the rows of its totals
// wrongly, and sends the same call again when it is told so. Every case here is one that a real model wrote, beside an honest one that stays.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), python = path.join(root, 'runtime', 'python', 'python.exe')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-budget-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home')
for (const d of [dir, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_KEY: 'test', FC_KEEP: path.join(home, 'temp', 'undo', 'commands') })
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 600))) }
const S = app('sheet-sums.cjs'), F = app('sheet-form.cjs'), W = app('wanted-kind.cjs'), sheet = (name, headers, rows) => ({ name, headers, rows })
const ASK = 'make me a monthly personal budget excel sheet'
const made = (sheets, ask = ASK) => S.settle(sheets, '', ask).sheets, rows = (sheets, i = 0, ask = ASK) => made(sheets, ask)[i].rows.map((r) => r.join('|').replace(/\|+$/, ''))
const says = (sheets, ask = ASK, again) => S.typed(sheets, '', ask, again) || S.broken(sheets, '', ask, again)
const is = (what, got, want) => check(JSON.stringify(got) === JSON.stringify(want), what, got)
const fine = (what, sheets, ask) => check(!says(sheets, ask), what + ' goes through at the first try', says(sheets, ask))

// Which requests are for a table that nobody has numbers for.
function wishes() {
  for (const q of ['i need a personal budget template in excel', 'make a household budget spreadsheet for a family of four', 'create a simple budget sheet for a college student, i will fill in the numbers', 'can you make a wedding budget excel with estimated and actual costs', 'budget spreadsheet for my small coffee shop with revenue, costs and profit', 'travel budget template, planned vs actual, excel please', 'budget spreadsheet with all 12 months across the top and totals', 'spreadsheet to plan my income, bills, savings and debt every month', '50/30/20 budget spreadsheet in excel', 'make a shared expenses sheet for 3 roommates to split bills', 'can you make me a budgeting spreedsheet'])
    check(W.blank(q) && W.wanted(q)[0]?.ext[0] === '.xlsx', 'an empty budget is wanted: ' + q, [W.blank(q), W.wanted(q).map((k) => k.name)])
  // Here the numbers are given, or stand in a file.
  for (const q of ['make me a budget with rent 900 and food 350 in excel', 'make a budget spreadsheet from bank.csv', 'make me a budget spreadsheet, i earn 3000 a month', 'create an expense report in excel for the trip to Berlin', 'budget sheet with 30% savings', 'make a budget excel with example numbers', 'create an excel with realistic data for a family budget', 'make a spreadsheet of the prices of the last 5 iphones', 'make a budget excel from the attached statement', 'compare our budget with last year in a spreadsheet'])
    check(!W.blank(q), 'no empty budget: ' + q)
  // And here nobody wants a new file.
  for (const q of ['excel spreadsheet for march is broken', 'excel shortcuts', 'spreadsheet formulas for vlookup', 'budget template or app, what is better', 'excel tips for beginners', 'excel vs google sheets', 'the budget spreadsheet for my shop', 'my budget sheet', 'balance sheet of apple', 'make a budget tracker app'])
    check(!W.wanted(q).some((k) => k.ext[0] === '.xlsx'), 'no workbook is wanted: ' + q, W.wanted(q).map((k) => k.name))
}
// Sums in the cells that the person fills in.
function empties() {
  // 148: "Housing | =SUM(B2:B10)" in the first row, and a balance only there.
  const one = [sheet('Budget', ['Category', 'Income', 'Expense', 'Balance'], [['Salary', '=SUM(B2:B5)', '=SUM(C2:C5)', '=B6-C6'], ['Freelance', '', '', ''], ['Total Income', '', '', ''], ['Rent', '', '', ''], ['Food', '', '', ''], ['Total Expenses', '', '', ''], ['Remaining Balance', '=B6-C6', '', '']])]
  is('134: the budget of the report', rows(one), ['Salary|||=B2-C2', 'Freelance|||=B3-C3', 'Total Income|=SUM(B2:B3)', 'Rent|||=B5-C5', 'Food|||=B6-C6', 'Total Expenses||=SUM(C5:C6)', 'Remaining Balance|||=B4-C7'])
  fine('134: the budget of the report', one)
  const each = [sheet('Shared', ['Expense', 'Roommate 1', 'Roommate 2', 'Total'], [['Rent', '=SUM(ABOVE)', '=SUM(ABOVE)'], ['Power', '=SUM(B2)', '=SUM(C2)'], ['Food', '=SUM(B2:B3)', '=SUM(C2:C3)'], ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)']])], ask = 'make a shared expenses sheet for 2 roommates to split bills'
  is('a sum in every cell', rows(each, 0, ask), ['Rent|||=SUM(B2:C2)', 'Power|||=SUM(B3:C3)', 'Food|||=SUM(B4:C4)', 'Total|=SUM(B2:B4)|=SUM(C2:C4)'])
  fine('a sum in every cell', each, ask)
  const shop = [sheet('Revenue', ['Item', 'Unit Price', 'Units Sold', 'Total Revenue'], [['Latte', 4, '=SUM(C2:C4)', '=B2*C2'], ['Mocha', 5, '=SUM(C3:C4)', '=B3*C3'], ['Tea', 3, '=SUM(C4:C4)', '=B4*C4']]), sheet('Costs', ['Category', 'Monthly Cost'], [['Beans', ''], ['Milk', ''], ['Rent', '']]), sheet('Profit', ['Category', 'Value'], [['Total Revenue', "=SUM('Revenue'!E2:E4)"], ['Total Costs', "=SUM('Costs'!B2:B4)"], ['Net Profit', '=B2-B3'], ['Profit Margin %', '=B3/B2*100']])], coffee = 'budget spreadsheet for my small coffee shop with revenue, costs and profit'
  is('prices are typed, and the pieces wait for the person', rows(shop, 0, coffee), ['Latte|4||=B2*C2', 'Mocha|5||=B3*C3', 'Tea|3||=B4*C4'])
  is('a column one too far, and a margin that is made of the costs', rows(shop, 2, coffee), ["Total Revenue|=SUM('Revenue'!D2:D4)", "Total Costs|=SUM('Costs'!B2:B4)", 'Net Profit|=B2-B3', 'Profit Margin %|=B4/B2*100'])
  fine('the coffee shop', shop, coffee)
  // Formulas that work with their own row stay in an empty budget.
  const good = [sheet('Budget', ['Category', 'Planned', 'Actual', 'Difference'], [['Rent', '', '', '=B2-C2'], ['Food', '', '', '=B3-C3'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=B4-C4']])]
  is('a good empty budget stays', rows(good), good[0].rows.map((r) => r.join('|')))
  // The same call for a request with numbers: nothing is emptied there.
  check(/adds up itself/.test(says([sheet('B', ['Category', 'Amount'], [['Rent', '=SUM(B2:B3)'], ['Food', 300]])], 'make a budget with rent 900 and food 300 in excel')), 'numbers that the person gave are not emptied')
}
// Headings such as "Income" above their rows, and the line "Net".
function parts() {
  const year = [sheet('Budget', ['Category', 'Jan', 'Feb', 'Total'], [['Income', '=SUM(B2:B4)', '=SUM(C2:C4)', ''], ['Salary', 5000, 5000, '=SUM(D3:D9)'], ['Other', 100, 150, '=SUM(D4:D9)'], ['', '', '', ''], ['Expenses', '=SUM(B6:B9)', '=SUM(C6:C9)', ''], ['Rent', 1200, 1200, ''], ['Food', 400, 450, ''], ['', '', '', ''], ['Net', '=SUM(B10:B12)', '=SUM(C10:C12)', '']])]
  is('the twelve months', rows(year, 0, 'budget spreadsheet with all 12 months across the top and totals').filter((r) => !/^$/.test(r)), ['Income|=SUM(B3:B4)|=SUM(C3:C4)|=SUM(B2:C2)', 'Salary|5000|5000|=SUM(B3:C3)', 'Other|100|150|=SUM(B4:C4)', 'Expenses|=SUM(B7:B8)|=SUM(C7:C8)|=SUM(B6:C6)', 'Rent|1200|1200|=SUM(B7:C7)', 'Food|400|450|=SUM(B8:C8)', 'Net|=B2-B6|=C2-C6|=SUM(B10:C10)'])
  const word = [sheet('Budget', ['Category', 'Amount'], [['Income', 'Salary', 0], ['Income', 'Other', 0], ['', 'Total Income', '=SUM(C2:C3)'], ['Expenses', 'Rent', 0], ['Expenses', 'Food', 0], ['', 'Total Expenses', '=SUM(C5:C6)'], ['', 'Remaining', '=B4-B7']])]
  is('144: the amounts stand one column further than their heading', [made(word)[0].headers, rows(word).at(-1)], [['Category', 'Item', 'Amount'], '|Remaining|=C4-C7'])
  fine('144: the amounts stand one column further than their heading', word)
  const left = [sheet('Income', ['Category', 'Amount', 'Notes'], [['Salary', '', ''], ['Other', '', ''], ['Total', '=SUM(LEFT)', '']])]
  is('LEFT in the first column of amounts means the rows above', rows(left), ['Salary', 'Other', 'Total|=SUM(B2:B3)'])
  const short = [sheet('Budget', ['Category', 'Planned', 'Actual', 'Remaining'], [['Rent', '', '', ''], ['Food', '', '', ''], ['Other', '', '', ''], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)']])]
  is('148: totals that forget the last row', rows(short).at(-1), 'Total|=SUM(B2:B4)|=SUM(C2:C4)|=SUM(D2:D4)')
  const kept = [sheet('Budget', ['Category', 'Planned'], [['Rent', ''], ['Food', ''], ['Savings', ''], ['Total expenses', '=SUM(B2:B3)']])]
  is('savings that are left out on purpose', rows(kept).at(-1), 'Total expenses|=SUM(B2:B3)')
}
// A summary over other sheets.
function summaries() {
  const list = [['Salary', 5400], ['Consulting', 950], ['Rent', 1950], ['Groceries', 420], ['Utilities', 185]], ask = 'create a Q3 budget excel: salary 5400, consulting 950, rent 1950, groceries 420, utilities 185, and a summary with total income, total expenses and net'
  const q3 = (...lines) => [sheet('Q3 Budget', ['Category', 'Amount'], list), sheet('Summary', ['Metric', 'Value'], lines)], two = (...lines) => rows(q3(...lines), 1, ask)
  is('165: the line Net says which rows are income', two(['Total Income', '=SUM(Q3 Budget!B:B)'], ['Total Expenses', '=SUMIF(Q3 Budget!A:A,"Expense",Q3 Budget!B:B)'], ['Net', '=Q3 Budget!B2+Q3 Budget!B3-Q3 Budget!B4-Q3 Budget!B5-Q3 Budget!B6']).slice(0, 2), ["Total Income|=SUM('Q3 Budget'!B2:B3)", "Total Expenses|=SUM('Q3 Budget'!B4:B6)"])
  const vague = q3(['Total Income', "=SUM('Q3 Budget'!B2:B6)"], ['Total Expenses', '=SUMIF(\'Q3 Budget\'!A:A,"Expense",\'Q3 Budget\'!B:B)'], ['Net', '=B2-B3'])
  check(/also adds up "Rent": nothing on that sheet says which rows are income.*looks for a word that stands nowhere/.test(says(vague, ask)), '165: rent is no income, and the word stands nowhere', says(vague, ask))
  const right = q3(['Total Income', "=SUM('Q3 Budget'!B2:B3)"], ['Total Expenses', "=SUM('Q3 Budget'!B4:B6)"], ['Net', '=B2-B3'])
  is('165: the right summary stays', rows(right, 1, ask), right[1].rows.map((r) => r.join('|')))
  fine('165: the right summary', right, ask)
  fine('165: a whole column of a sheet with a number in its name', [sheet('Q3 Costs', ['Category', 'Amount'], list.slice(2)), sheet('Summary', ['Metric', 'Value'], [['Total Expenses', "=SUM('Q3 Costs'!B:B)"]])], ask)
  const rule = [sheet('Overview', ['Category', 'Amount', '% of Income'], [['Fixed Expenses', '=B2', '=C2/B1*100'], ['Variable Expenses', '=B3', '=C3/B1*100']]), sheet('Fixed Expenses', ['Item', 'Monthly Amount'], [['Rent', 1500], ['Car', 300]]), sheet('Variable Expenses', ['Item', 'Monthly Amount'], [['Food', 400], ['Fun', 100]])]
  is('a line that names its own cell is the sheet of that name', rows(rule, 0, '50/30/20 budget spreadsheet in excel'), ["Fixed Expenses|=SUM('Fixed Expenses'!B2:B3)", "Variable Expenses|=SUM('Variable Expenses'!B2:B3)"])
  const log = [sheet('Expenses', ['Date', 'Category', 'Amount'], [['2026-01-05', 'Food', 40], ['2026-01-06', 'Bus', 12], ['2026-01-07', 'Food', 30]]), sheet('Summary', ['Category', 'Total'], [['Food', '=SUM(Expenses!G:G)'], ['Bus', '=SUM(Expenses!I:I)']])]
  is('a column where nothing stands', rows(log, 1, 'make an expense tracker spreadsheet for me'), [`Food|=SUMIF('Expenses'!B2:B4,"Food",'Expenses'!C2:C4)`, `Bus|=SUMIF('Expenses'!B2:B4,"Bus",'Expenses'!C2:C4)`])
}
// The same broken call again and again: in the end there is a file, it has no broken formula, and the model hears which cells are empty.
async function stubborn() {
  const access = app('file-access.cjs'), wish = app('wish.cjs'), { docAnalytics } = app('pro-workbench.cjs'), ask = 'make a budget with rent 900 and food 300 in excel'
  const call = (file) => ({ action: 'build_spreadsheet', outputPath: file, sheets: [sheet('Budget', ['Category', 'Planned', 'Actual', 'Left'], [['Rent', 900, '=SUM(C2:C3)', '=B2-C2'], ['Food', 300, 250, '=B3-C3'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=B4-C4']])] })
  const send = (file) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: call(file), agent: { session: { id: 'chat1', header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  wish.save(home, 'chat1', ask)
  const [one, two] = [send('budget.xlsx'), send('budget.xlsx')]
  check(one.kind === 'deny' && /C2 =SUM\(C2:C3\) adds up itself/.test(one.reason) && two.kind === 'allow', '134: turned down once, and made the second time', [one, two])
  for (const file of ['budget.xlsx', 'other.xlsx']) {
    const done = await docAnalytics(call(file), dir, undefined, { ask })
    check(done.created && /C2 for "Rent" \(it was =SUM\(C2:C3\)\)/.test(done.emptied), '134: the file is there, and the empty cell is named: ' + file, done)
    const r = spawnSync(python, ['-X', 'utf8', '-c', `import openpyxl;print([[c.value for c in r] for r in openpyxl.load_workbook(r"${path.join(dir, file)}").active.iter_rows()])`], { encoding: 'utf8' })
    check(/'Rent', 900, None, '=B2-C2'/.test(r.stdout) && !/=SUM\(C2:C3\)', '=B2/.test(r.stdout), '134: no formula in it adds up itself: ' + file, r.stdout + r.stderr)
  }
  // A workbook in which nothing would be left is turned down once more.
  const bare = () => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: { action: 'build_spreadsheet', outputPath: 'bare.xlsx', sheets: [sheet('Income', ['Category', 'Amount'], [['Salary', '=SUM(B2:B3)'], ['Freelance', 100]])] }, agent: { session: { id: 'chat1', header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  is('134: nothing but the broken formula', [bare(), bare(), bare()].map((r) => r.kind), ['deny', 'deny', 'allow'])
}
async function main() {
  wishes(); empties(); parts(); summaries(); await stubborn()
  fs.rmSync(temp, { recursive: true, force: true })
  assert.deepEqual(failed, [])
  console.log(`BudgetChecks: ${count} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
