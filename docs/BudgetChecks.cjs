'use strict'
// The issues 134, 144, 148, 153 and 165: a small model fills an empty budget with sums that add up themselves, counts the rows of its totals
// wrongly, and sends the same call again when it is told so. Every case here is one that a real model wrote, beside an honest one that stays.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), python = path.join(root, 'runtime', 'python', 'python.exe')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-budget-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home'), tmp = path.join(home, 'temp')
for (const d of [dir, tmp, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
// The temporary folder is the one that the app gives to its scripts. In the common one, workbooks of other suites come and go while this one looks for forgotten files.
Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_KEY: 'test', FC_KEEP: path.join(tmp, 'undo', 'commands'), TEMP: tmp, TMP: tmp })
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
  // 134: a 0 in every cell, and the totals are typed zeros as well.
  const zeros = [sheet('Budget', ['Category', 'Planned', 'Actual', 'Remaining'], [['Salary', 0, 0, '=B2-C2'], ['Side job', 0, '0.00', '=B3-C3'], ['Total Income', 0, 0, 0], ['Rent', 0, '$0.00', '=B5-C5'], ['Food', 0, 0, '=B6-C6'], ['Total Expenses', 0, 0, 0]])]
  is('134: zeros in every cell are cells to fill in', rows(zeros), ['Salary|||=B2-C2', 'Side job|||=B3-C3', 'Total Income|=SUM(B2:B3)|=SUM(C2:C3)|=B4-C4', 'Rent|||=B5-C5', 'Food|||=B6-C6', 'Total Expenses|=SUM(B5:B6)|=SUM(C5:C6)|=B7-C7'])
  check(JSON.stringify(rows(zeros, 0, ASK + ' and start with zeros in all cells')).includes('Salary|0|0'), 'Zeros that the person wants stay', rows(zeros, 0, ASK + ' and start with zeros in all cells'))
  check(rows([sheet('Budget', ['Item', 'Planned', 'Actual'], [['Rent', 900, 0], ['Food', 300, 0], ['Gym', 40, 0], ['Total', 1240, 0]])], 0, 'make me a budget with rent 900, food 300 and gym 40 in excel')[0] === 'Rent|900|0', 'A 0 beside real amounts stays')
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
// 148 and 153: the totals and the currency stood beside the rows, in fields that the tool did not know, and were lost without a word.
async function beside() {
  const { docAnalytics } = app('pro-workbench.cjs'), { defects } = app('defects.cjs'), pretty = 'can you make it look better with proper currency formatting'
  const list = [['Housing', 1500, 1420, ''], ['Food', 600, 580, ''], ['Fun', 200, 180, ''], ['', '', '', '']], heads = ['Category', 'Monthly Budget', 'Actual Spending', 'Remaining'], sums = { B18: '=SUM(B2:B17)', C18: '=SUM(C2:C17)', D18: '=SUM(D2:D17)' }
  const call = [{ ...sheet('Budget', heads, list), formulas: sums, styles: { 'B2:D17': { numberFormat: '$#,##0.00' }, B18: { numberFormat: '$#,##0.00', fontColor: 'red', bold: true }, C18: { fill: '#1F4E78' } } }]
  is('148: the sums stand right below the table, and "Remaining" is worked out', rows(call, 0, pretty), ['Housing|1500|1420|=B2-C2', 'Food|600|580|=B3-C3', 'Fun|200|180|=B4-C4', 'Total|=SUM(B2:B4)|=SUM(C2:C4)|=SUM(D2:D4)'])
  is('148: the look goes with the cell', [made(call, pretty)[0].looks.D3, made(call, pretty)[0].looks.B5, made(call, pretty)[0].marks], ['$#,##0.00', '$#,##0.00', { B5: { bold: true, color: 'C00000' }, C5: { fill: '1F4E78', color: 'FFFFFF' } }])
  fine('148: such a call', call, pretty)
  const done = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'look.xlsx', sheets: call }, dir, undefined, { ask: pretty })
  const seen = spawnSync(python, ['-X', 'utf8', '-c', `import openpyxl;w=openpyxl.load_workbook(r"${path.join(dir, 'look.xlsx')}").active;print(w["B2"].number_format, w["B5"].font.bold, w["B5"].font.color.rgb, w["C5"].fill.start_color.rgb, w["A1"].font.color.rgb)`], { encoding: 'utf8' }).stdout.trim()
  check(done.created && seen === '$#,##0.00 True 00C00000 001F4E78 00FFFFFF', '148: the finished file shows it', [seen, done])
  check(!done.notMade, 'nothing is missing in this file', done.notMade)
  const drawn = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'drawn.xlsx', sheets: [{ ...sheet('S', ['Item', 'Cost'], [['Bus', 12]]), charts: [{ type: 'bar' }], sparklines: ['B2'], notes: '' }] }, dir, undefined, { ask: 'costs with a bar chart' })
  check(/^sparklines: this tool does not make that/.test(drawn.notMade) && /no table with names and amounts to draw/.test(drawn.noChart), 'what was not made is named, also a chart over one single row', drawn)
  // One set of fields beside the list of sheets, and names in place of cells.
  const X = app('sheet-extras.cjs'), flat = X.inside({ sheets: [sheet('Log', ['Item', 'Cost'], [['Bus', 12], ['Food', 30]])], formulas: { grand_total: '=SUM(B:B)' }, styles: { Cost: { numberFormat: 'currency' } } })
  is('fields beside the sheets', [rows(flat, 0, 'list my costs'), made(flat, 'list my costs')[0].looks], [['Bus|12', 'Food|30', 'Total|=SUM(B2:B3)'], { B2: '$#,##0.00', B3: '$#,##0.00', B4: '$#,##0.00' }])
  is('a field for another sheet stays with it', X.inside({ sheets: [{ name: 'A' }, { name: 'B' }], formulas: { 'B!B9': '=SUM(B2:B8)', C9: '=1' } }), [{ name: 'A' }, { name: 'B', formulas: { 'B!B9': '=SUM(B2:B8)' } }])
  // 153: a sum of words, a number under no heading, and a cell that is taken.
  const bank = [{ ...sheet('April', ['Date', 'Description', 'Amount'], [['2026-04-01', 'Paycheck', 4200], ['2026-04-02', 'Rent', -1650]]), formulas: { B4: '=SUM(B2:B3)', C4: '=SUM(C2:C3)', D4: '=SUM(C2:C3)+ABS(C3)', C3: '=C2' } }], put = S.settle(bank, '', 'clean this bank export')
  is('153: only the sum that means something is written', put.sheets[0].rows.at(-1).join('|'), 'Total||=SUM(C2:C3)')
  check(['B4 =SUM(B2:B3) was left out, because that column holds words', 'D4 =SUM(C2:C3)+ABS(C3) was left out, because that column has no heading', 'C3 =C2 was left out, because that cell holds -1650'].every((t) => put.fixed.join().includes(t)), '153: and the rest is named', put.fixed)
  // 144: every row came as a formula and its result, with two kinds of marks around the sheet.
  const data = sheet('March Budget', ['Description', 'Category', 'Amount'], [['Pay', 'Income', 3200], ['Rent', 'Housing', -1450], ['Shop', 'Food', -96]]), one = (w, v) => ({ formula: `=SUMIF('March Budget'!B2:B4,"${w}","March Budget'!C2:C4)`, value: v })
  const odd = [data, sheet('Totals', ['Category', 'Total'], [one('Income', 3200), one('Housing', -1450), one('Food', -96), { formula: '=SUM(ABOVE)', value: 1654 }])], want = 'clean bank_march.csv into a real monthly budget spreadsheet with totals'
  is('144: rows that hold a formula and its result', rows(odd, 1, want), [...['Income', 'Housing', 'Food'].map((w) => `${w}|=SUMIF('March Budget'!B2:B4,"${w}",'March Budget'!C2:C4)`), 'Total|=SUM(B2:B4)'])
  is('144: and the headings stay', made(odd, want)[1].headers, ['Category', 'Total'])
  const plainRows = [sheet('Stock', ['Name', 'Value'], [{ name: 'Bolt', value: 4 }, { name: 'Nut', value: 9 }])]
  is('ordinary rows with these names stay', rows(plainRows, 0, 'list the stock'), ['Bolt|4', 'Nut|9'])
  // The currency that a request asks for stands on the amounts, and only then.
  const budget = () => [sheet('Budget', ['Category', 'Budget', 'Actual', '% used', 'Quantity'], [['Rent', 900, 850, 0.9, 1], ['Savings rate %', 20, 25, '', ''], ['Total', '=SUM(B2:B2)', '=SUM(C2:C2)', '', '']])]
  for (const [q, look] of [[pretty, '$'], ['format the amounts as currency', '$'], ['show all amounts in euros', '€'], ['a budget with pound signs please', '£']]) check(look === '$' ? /^[$€£₹]#,##0\.00$/.test(made(budget(), q)[0].looks?.B2) : made(budget(), q)[0].looks?.B2 === look + '#,##0.00', 'the currency is there: ' + q, made(budget(), q)[0].looks)
  is('percent, pieces and rates get none', Object.keys(made(budget(), 'format it in dollars')[0].looks), ['B2', 'C2', 'B4', 'C4'])
  for (const q of ['make me a budget', 'make a sheet of currency exchange rates', 'remove the currency symbols', 'without currency formatting', 'list the currencies of ten countries', 'show me how much money I spend']) check(!made(budget(), q)[0].looks, 'no currency is put in: ' + q, made(budget(), q)[0].looks)
  // A script that changes the file is told when the format is still missing.
  await docAnalytics({ action: 'build_spreadsheet', outputPath: 'bare.xlsx', sheets: budget() }, dir, undefined, { ask: 'make me a budget' })
  const tells = (file, asked) => defects(path.join(dir, file), { about: asked, asked, fresh: true }).filter((s) => /currency format/.test(s)).join()
  check(/without a currency format.*column B \(Budget\), column C \(Actual\)/.test(tells('bare.xlsx', pretty)), 'a file without the format is named', tells('bare.xlsx', pretty))
  // 148: the second turn changes the file of the first one, so it is not new, and a copy of how it was is there.
  const again = (twin) => defects(path.join(dir, 'bare.xlsx'), { about: pretty, asked: pretty, twin }).filter((s) => /currency format/.test(s)).length
  is('148: also when this turn only changed the file', [again(path.join(dir, 'bare.xlsx.bak')), again('')], [1, 0])
  check(!tells('look.xlsx', pretty) && !tells('bare.xlsx', 'make me a budget'), 'a file with the format, and a request without it, are fine', [tells('look.xlsx', pretty), tells('bare.xlsx', 'make me a budget')])
}
// 144 and 153: workbooks that a script wrote out of a bank export. Text in place of numbers, costs added to the income, and totals that are typed.
async function bank() {
  const { defects } = app('defects.cjs'), ask = 'clean this bank export into a real monthly budget spreadsheet with totals', py = (code) => { const r = spawnSync(python, ['-X', 'utf8', '-c', 'import openpyxl\nwb=openpyxl.Workbook();ws=wb.active\n' + code], { cwd: dir, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr) }
  const sees = (file, asked = ask) => defects(path.join(dir, file), { asked, fresh: true }).join('\n')
  py(`ws.append(["Month","Credits","Debits","Balance"]);ws.append(["2026-03",6850,2055.6,8905.6]);t=wb.create_sheet("Log");t.append(["Date","Text","Amount"])
for d,x,a in [("2026-03-01","Pay","3200.00"),("2026-03-02","Rent","-1450.00"),("2026-03-04","Shop","-142.18")]: t.append([d,x,a])
wb.save("typed.xlsx")`)
  const one = sees('typed.xlsx')
  check(/holds no formula, so no total follows/.test(one) && /the numbers under "Amount" as text \(C2, C3, C4 on the sheet "Log"\)/.test(one) && /D2 is 8905\.6, but 6850 minus 2055\.6 is 4794\.4\. Take them away: =B2-C2/.test(one), '144: all three faults are named', one)
  check(!/holds no formula/.test(sees('typed.xlsx', 'compare budget.csv with actual.csv')) && !/holds no formula/.test(sees('typed.xlsx', 'a budget spreadsheet with values only, no formulas')) && !/holds no formula/.test(sees('typed.xlsx', 'a budget spreadsheet, and write the results as values')), '144: typed totals are fine where nobody wants a budget', [sees('typed.xlsx', 'compare budget.csv with actual.csv')])
  py(`ws.append(["Item","Value"]);[ws.append(r) for r in [["Total Income",5000],["Total Expenses",2075],["Net","=B2+B3"]]];wb.save("below.xlsx")`)
  check(/adds the costs to the income under "Net": B4 is 7075, but 5000 minus 2075 is 2925\. Take them away: =B2-B3/.test(sees('below.xlsx')), '153: the same below each other', sees('below.xlsx'))
  py(`ws.append(["Item","Value"]);[ws.append(r) for r in [["Total Income",5000],["Total Expenses",-2075],["Net","=B2+B3"]]]
t=wb.create_sheet("Log");t.append(["Room no.","Credits","Debits","Balance"]);t.append(["101",500,200,300]);t.append(["102",0,200,100]);wb.save("fine.xlsx")`)
  check(!sees('fine.xlsx'), 'costs with a minus are added, and room numbers may be text', sees('fine.xlsx'))
  // One total over signed amounts, in the call of the tool.
  const list = [sheet('April', ['Date', 'Description', 'Amount'], [['2026-04-01', 'Paycheck', 4200], ['2026-04-02', 'Rent', -1650], ['2026-04-15', 'Freelance', 800], ['Total', '', '=SUM(C2:C4)']])], ends = (l, a) => rows(l, 0, a).slice(4)
  is('153: what came in and what went out', ends(list, ask), ['Total Income||=SUMIF(C2:C4,">0")', 'Total Expenses||=SUMIF(C2:C4,"<0")'])
  fine('153: these lines', list, ask)
  is('no budget, no such lines', ends(list, 'put my transactions into a sheet'), [])
  is('only costs, no such lines', ends([sheet('April', ['Date', 'Description', 'Amount'], [['2026-04-02', 'Rent', 1650], ['2026-04-03', 'Food', 80], ['Total', '', '=SUM(C2:C3)']])], ask), [])
}
// 134: the report about the temporary file of openpyxl stood below the real error, and the model took the workbook for locked.
async function hidden() {
  const { quieted } = app('exit-noise.cjs'), { runPython } = app('local-tools.cjs'), left = () => fs.readdirSync(os.tmpdir()).filter((f) => /^openpyxl\.\w+$/.test(f)), before = left()
  const out = await runPython({ code: 'import openpyxl\nwb=openpyxl.Workbook();ws=wb.active\nws.append(["a",1])\nws._cells[(2,1)]="no cell"\nwb.save("t.xlsx")\n', cwd: dir })
  check(/AttributeError: 'str' object has no attribute '_comment'/.test(out.stderr) && !/PermissionError|atexit/.test(out.stderr), '134: only the real error is shown', out)
  // A workbook that is written row by row has its file open from the first row on, also when the script ends before it is saved.
  const row = await runPython({ code: 'import openpyxl\nwb=openpyxl.Workbook(write_only=True);ws=wb.create_sheet("A")\nws.append(["a",1])\n{}["x"]\n', cwd: dir })
  check(/KeyError: 'x'/.test(row.stderr) && !/ignored|lxml/i.test(row.stderr), '134: the same for a workbook that is written row by row', row)
  is('134: and the temporary file is gone', left().filter((f) => !before.includes(f)), [])
  const other = 'Traceback (most recent call last):\n  File "a.py", line 1\nPermissionError: [WinError 32] \'C:\\\\x\\\\budget.xlsx\'\n', own = 'Exception ignored in atexit callback <function bye at 0x1>:\nTraceback (most recent call last):\n  File "a.py", line 3, in bye\nValueError: own fault\n'
  is('134: a workbook that is really open, and a fault of the script itself, stay', [quieted(other), quieted(own)], [other, own])
}
// 165 and 171: the answer gave other totals than the file that was made for it.
async function apart() {
  const { resume } = app('final-check.cjs'), { docAnalytics } = app('pro-workbench.cjs'), ask = 'create q3.xlsx with my budget: salary 5400, consulting 950, rent 1950, groceries 770, and total income, total expenses and net'
  const made = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'q3.xlsx', sheets: [sheet('Q3', ['Item', 'Amount'], [['Salary', 5400], ['Consulting', 950], ['Total Income', '=SUM(B2:B3)'], ['Rent', 1950], ['Groceries', 770], ['Total Expenses', '=SUM(B5:B6)'], ['Net', '=B4-B7']])] }, dir, undefined, { ask })
  const messages = [{ role: 'user', content: ask }, { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'doc_analytics', arguments: '{"action":"build_spreadsheet"}' } }] }, { role: 'tool', tool_call_id: 'a', content: JSON.stringify(made) }]
  const told = async (said) => { let seen = ''; await resume({ json: async (_u, b) => { const m = /does not fit the file: ([^<]*?)\. Work out/.exec(JSON.stringify(b.messages)); if (m) seen = m[1]; return {} } }, { messages, tools: [{ function: { name: 'doc_analytics' } }] }, { messages }, { folder: dir, turn: {}, said, room: 9000 }); return seen }
  check(/Total Expenses: you were going to say 2,555, and q3\.xlsx has 2,720; Net: you were going to say 3,795, and q3\.xlsx has 3,630/.test(await told('**Total Income:** $6,350\n**Total Expenses:** $2,555\n**Net:** $3,795')), '165: other totals than in the file', await told('**Total Income:** $6,350\n**Total Expenses:** $2,555\n**Net:** $3,795'))
  for (const said of ['**Total Income:** $6,350\n**Total Expenses:** $2,720\n**Net:** $3,630', 'I made q3.xlsx with your budget.', 'Total expenses were $2,555 before the change.', 'Net: about $3,600', 'Total Expenses: -$2,720.00']) check(!(await told(said)), '165: this answer fits: ' + said.slice(0, 50), await told(said))
  // 165: "keep the summary accurate", and the answer worked the new totals out by itself. The file did not have them.
  for (const [said, want] of [['Added Car Insurance as a new row. Total Expenses now includes it, so Net is $3,465 ($6,350 − $2,885).', 'Net: you were going to say 3,465, and q3.xlsx has 3,630'], ['Net is $3,630 ($6,350 - $2,720), so that you can save more.', '']]) is('165: a calculation behind the amount: ' + said.slice(-60), await told(said), want)
  const only = async (ask, said, name = 'read', args = { file_path: 'q3.xlsx' }) => (await app('file-totals.cjs').find(said, [{ name, args: JSON.stringify(args), said: 'row 1', ok: true }], dir, undefined, ask)).map((d) => [d.name, d.said, d.holds].join(' '))
  const wrong = '- **Total Expenses:** $2,885\n- **Net:** $3,465', both = ['Total Expenses 2885 2720', 'Net 3465 3630']
  is('165: a file that was only read, and its totals are to be confirmed', [await only('Confirm the final totals', wrong), await only('double check the totals please', wrong, 'run_python', { code: 'from read_any import table\nprint(table("q3.xlsx", "Q3"))' }), await only('Confirm the final totals', '- **Total Expenses:** $2,720\n- **Net:** $3,630')], [both, both, []])
  is('165: another question may have another answer', [await only('What are the total expenses in March?', wrong), await only('Confirm what net would be if rent went up by 165', wrong)], [[], []])
  // 153: income and net balance changed places, all in one sentence.
  const A = app('file-totals.cjs'), text = 'row 1: Category | Total\nrow 2: Income | 2925\nrow 3: Expenses | -2075\nrow 4: Net Balance | 5000', other = (said) => A.differs(said, [{ file: path.join(dir, 'b.xlsx'), text }]).map((d) => [d.name, d.said, d.holds].join(' '))
  is('153: a list in one sentence', [other('Done. Income = 5000, Expenses = -2075, Net Balance = 2925.'), other('**Totals:** Income: $5,000, Expenses: $2,075 and Net Balance: $2,925'), other('Income $2925, Expenses $2075, and Net Balance $5000')], [['Income 5000 2925', 'Net Balance 2925 5000'], ['Income 5000 2925', 'Net Balance 2925 5000'], []])
  is('counts are no totals', A.lines('Your file has 12 rows, 3 sheets and 2 charts.'), [])
  // 153: figures of a comparison that the workbook does not hold.
  const grid = (rows) => [{ name: 'S', rows: new Map(rows.map((r, i) => [i + 1, new Map(r.map((v, c) => [c + 1, { v: String(v) }]))])) }]
  const sheets = grid([['Property', 'Price (USD)', 'Monthly Rent', 'Annual Net Income', 'Cap Rate (%)'], ['Cedar Duplex', 420000, 3600, 29400, 7], ['Elm Duplex', 380000, 3400, 27600, 7.263], ['Pine Duplex', 510000, 4100, 31800, 6.24]]), cross = (said) => A.crossed(said, sheets, 'd.xlsx').map((d) => d.head + ' ' + d.said + ' ' + d.holds)
  is('153: figures beside a name', [cross('Cedar Duplex: $31,200 annual net income, 7.43% cap rate; Elm Duplex: $27,600 annual net income'), cross('Elm Duplex wins with a cap rate of 7.6%.'), cross('| Property | Annual Net Income | Cap Rate |\n|---|---|---|\n| Cedar Duplex | $31,200 | 7.0% |\n| **Elm Duplex** | $27,600 | 7.26% |')], [['annual net income 31200 29400', 'cap rate 7.43 7'], ['cap rate 7.6 7.26'], ['annual net income 31200 29400']])
  for (const said of ['Cedar Duplex: $29,400 annual net income, 7.0% cap rate; Elm Duplex: 7.26% cap rate', 'Elm Duplex has the best cap rate of 7.3%.', 'Elm Duplex pays back in about 14 years and beats Pine Duplex by 1.0 points of cap rate.', 'Cedar Duplex would have a cap rate of 9% if the rent were $4,500.', 'Cedar Duplex rents for $3,600 a month.', 'The average cap rate is 6.83%.']) is('153: this fits: ' + said, cross(said), [])
  // 376: what a row is compared with is not its own figure, and a wrong own figure beside a comparison is still told.
  const paid = grid([['ID', 'Department', 'Amount'], [88, 'Exec', 48500], [12, 'Sales', 1200]]), median = (said) => [...A.crossed(said, paid, 'p.xlsx'), ...A.crossed(said, sheets, 'd.xlsx')].map((d) => d.said)
  for (const said of ['The outlier is clearly the Exec department transaction at €48,500, which is 3.7x higher than the median amount of €1,115.', 'Exec stands out against a typical amount of €1,115.', 'The average amount is €1,115, and Exec is far above it.', 'Exec has €48,500, far above the rest, whose amount is €1,115.', 'Exec is above the baseline amount: €1,115.', 'Pine Duplex beats the average $29,600 annual net income.', 'Cedar Duplex stays below $31,200 annual net income.']) is('376: only compared with it: ' + said, median(said), [])
  for (const [said, n] of [['Exec amount is €1,115.', 1115], ['The Exec transaction is far above the rest with an amount of €1,115.', 1115], ['Compared to the Exec amount of €1,115, the others are small.', 1115], ['Exec is far above all others: amount €1,115.', 1115], ['Exec is the outlier with an amount of €1,115, which is above the median amount of €980.', 1115], ['Cedar Duplex has an above-average monthly rent of $3,900.', 3900], ['Cedar Duplex beats the market at $31,200 annual net income.', 31200]]) is('376: still wrong: ' + said, median(said), [n])
  // The figure is right, and the winner is another one.
  const first = (said) => A.ranked(said, sheets, 'd.xlsx').map((d) => d.words)
  is('153: a winner that is none', [first('Cedar Duplex wins annual net income at $29,400; Elm Duplex leads cap rate at 7.26%; Pine Duplex trails both at $31,800 and 6.24%.'), first('- **Highest cap rate:** Cedar Duplex (7.00%)'), first('Pine Duplex has the lowest cap rate, while Cedar Duplex has the lowest net income.')], [['the highest annual net income is pine duplex with 31,800, and not cedar duplex with 29,400'], ['the highest cap rate is elm duplex with 7.26, and not cedar duplex with 7'], ['the lowest annual net income is elm duplex with 27,600, and not cedar duplex with 29,400']])
  for (const said of ['Elm Duplex has the best cap rate at 7.26%, but Pine Duplex generates the most annual net income.', 'Cedar Duplex has the second highest cap rate.', 'Cedar Duplex is the best balance of cap rate and price (USD).', 'Cedar Duplex has a higher cap rate than Pine Duplex.', 'Which one has the highest cap rate? Elm Duplex.', 'Pine Duplex wins on monthly rent.', 'Elm Duplex has the best monthly rent.']) is('153: this winner is fine: ' + said, first(said), [])
  const hint = A.ranked('Cedar Duplex wins annual net income at $29,400.', sheets, 'd.xlsx')
  check(/^the highest annual net income is pine duplex with 31,800, and not cedar duplex with 29,400, as d\.xlsx shows/.test(A.told(hint)), '153: and the model hears it', A.told(hint))
  // What still differs in the last answer is told to the person, as long as the file was not changed after it was compared.
  const file = path.join(dir, 'q3.xlsx'), turn = { apart: { at: Date.now() + 1000, list: [{ name: 'Net', said: 3795, holds: 3630, file: 'q3.xlsx', path: file }] } }
  is('165: the person hears it', [A.warn(turn, 'Net: $3,795', dir), A.warn(turn, 'Net: $3,630', dir), A.warn({ apart: { ...turn.apart, at: 1 } }, 'Net: $3,795', dir), A.warn({}, 'Net: $3,795', dir)], ['\n\n> **Look again:** Net is 3,630 in q3.xlsx, and this answer says 3,795.', '', '', ''])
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
// 165: the summary named the other sheet without quotes, and the list of income and costs got one total over both of them.
function unquoted() {
  const { settle } = app('sheet-sums.cjs'), ask = 'Create a Q3 budget with a transactions sheet and a Summary with Total Income, Total Expenses and Net Savings', rows = [['Salary', 5400], ['Consulting', 950], ['Rent', 1950], ['Groceries', 420]]
  const list = (name, tab, more = [['Total Income', `=SUM(${tab}!B2:B3)`], ['Total Expenses', `=SUM(${tab}!B4:B5)`], ['Net Savings', '=B2-B3']]) => settle([sheet(name, ['Category', 'Amount'], rows.map((r) => [...r])), sheet('Summary', ['Metric', 'Value'], more)], 'all', ask)
  for (const [name, tab] of [['Q3 Budget', 'Q3 Budget'], ['Q3 Budget', "'Q3 Budget'"], ['Q3', 'Q3'], ['Q3 Budget', '"Q3 Budget"']]) {
    const r = list(name, tab), own = /^\w+$/.test(name) && !/[A-Z]\d/.test(name) ? name : `'${name}'`
    is('165: no total over income and costs together: ' + tab, [r.sheets[0].rows.length, r.sheets[1].rows.map((x) => x[1].replaceAll("'", ''))], [4, [`=SUM(${name}!B2:B3)`, `=SUM(${name}!B4:B5)`, '=B2-B3']])
    check(r.fixed.filter((f) => f.includes('(it was')).length === (tab === name && name.includes(' ') ? 2 : tab[0] === '"' ? 2 : 0), '165: what was put right is told once: ' + tab + own, r.fixed)
  }
  is('165: costs alone still get their total', list('Q3 Budget', 'Q3 Budget', [['All costs', '=SUM(Q3 Budget!B2:B5)']]).sheets[0].rows.at(-1), ['Total', '=SUM(B2:B5)'])
}
// 134, 144, 148, 165: a last line that reads single rows and not the totals, and a summary beside the sheets it is about.
function lastLine() {
  const { settle, numbered } = app('sheet-sums.cjs'), { net } = app('sheet-net.cjs'), H = ['Category', 'Amount'], M = ['Metric', 'Value'], ask = 'make me a monthly budget spreadsheet'
  const found = (o) => net(new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), Object.assign(numbered(v), { sheet: k })]))).map((x) => [x.key, x.r, x.x, x.same].join(' ')).join('; ')
  const one = (last) => ({ Budget: [H, ['Income', ''], ['Salary', ''], ['Freelance', ''], ['Total Income', '=SUM(B3:B4)'], ['', ''], ['Expenses', ''], ['Rent', ''], ['Food', ''], ['Savings', ''], ['Total Expenses', '=SUM(B8:B9)'], last] })
  for (const [last, want] of [[['Remaining Balance', '=B4-B8'], 'budget 12 B5-B11 false'], [['Net', '=B5-B8-B9'], 'budget 12 B5-B11 true'], [['Net', '=SUM(B5)-SUM(B9)'], 'budget 12 B5-B11 false'], [['Net', '=B5-B11'], ''], [['Net', '=B5-B11-B10'], ''], [['Left after rent', '=B5-B8'], ''], [['Net', '=B5+B11'], ''], [['Net', '=(B5-B11)*2'], ''], [['Savings rate', '=B10/B5'], '']]) is('134: ' + last, found(one(last)), want)
  const Income = [H, ['Salary', ''], ['Other', ''], ['Total', '=SUM(B2:B3)']], Expenses = [H, ['Rent', ''], ['Food', ''], ['Total', '=SUM(B2:B3)']]
  for (const [rows, want] of [[[['Monthly Income', '=SUM(Income!B3)'], ['Monthly Expenses', '=Expenses!B4'], ['Monthly Savings', '=Income!B3-Expenses!B4']], 'summary 2 Income!B4 false; summary 4 B2-B3 false'], [[['Net', '=Income!B3-Expenses!B4']], 'summary 2 Income!B4-Expenses!B4 false'], [[['Other income', '=Income!B3'], ['Food costs', '=Expenses!B3']], ''], [[['Total Income', '=Income!B4'], ['Total Expenses', '=Expenses!B4'], ['Net', '=B2-B3']], '']]) is('148: ' + JSON.stringify(rows), found({ Income, Expenses, Summary: [M, ...rows] }), want)
  // The form that gave no file at all, three times: rows and cells as objects among ordinary rows.
  const S2 = (name, headers, rows) => ({ name, headers, rows }), all = settle([S2('Income', H, [['Salary', ''], ['Freelance', ''], { name: 'Total Income', formula: '=SUM(ABOVE)' }]), S2('Expenses', H, [['Rent', ''], ['Food', ''], { name: 'Total Expenses', formula: '=SUM(ABOVE)' }]), S2('Summary', M, [['Income', ''], ['Expenses', ''], ['Remaining', { formula: '=B2-B3' }], ['% Spent on Expenses', { formula: '=B3/B2*100' }], [{ name: 'Notes', formula: 'Fill in your numbers.' }]])], '', ask)
  is('144: rows and cells as objects', all.sheets.map((s) => s.rows.map((r) => r.join('|')).join(' ')), ['Salary| Freelance| Total Income|=SUM(B2:B3)', 'Rent| Food| Total Expenses|=SUM(B2:B3)', "Income|='Income'!B4 Expenses|='Expenses'!B4 Remaining|=B2-B3 % Spent on Expenses|=B3/B2*100 Notes|Fill in your numbers."])
  is('144: a row as an object under several amounts', settle([S2('Budget', ['Item', 'Plan', 'Actual', 'Notes'], [['Rent', 900, 900, ''], ['Food', 300, 280, ''], { name: 'Total', formula: '=SUM(ABOVE)' }])], '', '').sheets[0].rows[2].join('|'), 'Total|=SUM(B2:B3)|=SUM(C2:C3)|')
  is('a line that nothing reads stays for the person', settle([S2('Income', H, [['Salary', ''], ['Total Income', '=SUM(B2:B2)']]), S2('Goals', M, [['Income', ''], ['Trip', '']])], '', ask).sheets[1].rows.map((r) => r.join('|')), ['Income|', 'Trip|'])
}
// 144: "Clean this bank export into a budget spreadsheet" gave three totals and no transaction, or a list of transactions that the bank never had.
function source() {
  const { rowless } = app('sheet-source.cjs'), { numbered } = app('sheet-sums.cjs'), file = path.join(temp, 'bank_march.csv'), euro = path.join(temp, 'konto.csv')
  const rows = [['2026-03-01', 'Acme Payroll', '3200.00'], ['2026-03-02', 'Rent', '-1450.00'], ['2026-03-04', 'Whole Foods', '-142.18'], ['2026-03-06', 'Internet', '-79.99'], ['2026-03-09', 'Gas', '-48.60'], ['2026-03-15', 'Freelance', '650.00']]
  fs.writeFileSync(file, 'Date,Description,Amount\n' + rows.map((r) => r.join(',')).join('\n') + '\n')
  fs.writeFileSync(euro, 'Datum;Text;Betrag\n' + rows.map((r) => [r[0], r[1], r[2].replace('.', ',')].join(';')).join('\n') + '\n')
  const book = (...sheets) => sheets.map((s, i) => ({ name: 'S' + i, rows: numbered(s) })), ask = 'clean this bank export into a real monthly budget spreadsheet with totals'
  const totals = [['Category', 'Amount'], ['Income', '3850'], ['Expenses', '1720.77'], ['Net', '2129.23']], full = [['Date', 'Description', 'Amount'], ...rows], split = [['Date', 'Text', 'Income', 'Expense'], ...rows.map((r) => [r[0], r[1], +r[2] > 0 ? r[2] : '', +r[2] < 0 ? String(-r[2]) : ''])]
  const madeUp = [['Date', 'Description', 'Amount'], ...[4500, 127.5, 200, 15.99, 48, 62.3].map((n, i) => ['2025-03-0' + i, 'Shop ' + i, String(n)])]
  // The account and the period stand above the headings.
  const intro = path.join(temp, 'auszug.csv'); fs.writeFileSync(intro, 'Konto;12345\nZeitraum;Mai 2026\n\n' + fs.readFileSync(euro, 'utf8'))
  check(/holds none of the 6 rows of auszug\.csv.*\(Datum, Text, Betrag\).*!C2:C7/.test(rowless(book(totals), [intro], ask)), '144: a file with lines above its headings', rowless(book(totals), [intro], ask))
  for (const f of [file, euro]) check(/holds none of the 6 rows of (?:bank_march|konto)\.csv, only what was worked out/.test(rowless(book(totals), [f], ask)), '144: totals without the rows of ' + path.basename(f), rowless(book(totals), [f], ask))
  check(/amounts in its own rows do not stand in that file/.test(rowless(book(madeUp), [file], ask)), '144: rows that the file does not hold', rowless(book(madeUp), [file], ask))
  for (const [what, b, f, q] of [['the rows are there', [totals, full], file, ask], ['income and costs in columns of their own', [split], file, ask], ['the rows of a European file', [full], euro, ask], ['a summary was asked for', [totals], file, 'summarize this bank export in an excel sheet with totals'], ['totals per category', [totals], file, 'make a spreadsheet with the totals per category'], ['no source', [totals], '', ask], ['a blank budget', [totals], file, 'what is in it?']])
    check(rowless(book(...b), f ? [f] : [], q) === '', '144: no word when ' + what, rowless(book(...b), f ? [f] : [], q))
}
// 165: "add a row for Car Insurance", and the row stands below the total, where nothing counts it.
function belowTotal() {
  const { below } = app('sheet-below.cjs'), { numbered } = app('sheet-sums.cjs'), sum = (x) => ({ f: x })
  const book = (...lines) => { const rows = new Map(); lines.forEach((l, i) => { if (l.length) rows.set(i + 1, new Map(l.map((v, c) => [c + 1, v?.f ? { v: '1', f: true, x: v.f } : { v: String(v), f: false }]).filter(([, o]) => o.v !== ''))) }); return [{ name: 'Q3 Tx', rows }] }
  const dated = [['Date', 'Category', 'Amount'], ['2026-07-01', 'Salary', 5400], ['2026-07-02', 'Rent', 1950], ['2026-07-03', 'Food', 420]], total = ['Total', '', sum('SUM(C2:C4)')], ask = 'Add a date column and a row for Car Insurance 165 on 2026-07-25'
  check(/has the row "Car Insurance" \(row 6 of the sheet "Q3 Tx"\) below the line "Total" in row 5.*ws\.delete_rows\(6\), then ws\.insert_rows\(5\)/.test(below(book(...dated, total, ['2026-07-25', 'Car Insurance', 165]), ask)), '165: a new row below the total', below(book(...dated, total, ['2026-07-25', 'Car Insurance', 165]), ask))
  const two = [['Item', 'Cost'], ['Rent', 1950], ['Food', 420]], end = ['Total', sum('SUM(B2:B3)')]
  check(/"Gym"/.test(below(book(...two, end, ['Gym', 45]), 'add Gym for 45')), '165: also with two columns, when the request adds it', below(book(...two, end, ['Gym', 45]), 'add Gym for 45'))
  for (const [what, b, q] of [
    ['above the total', book(...dated.slice(0, 3), ['2026-07-25', 'Car Insurance', 165], ['Total', '', sum('SUM(C2:C4)')]), ask], ['a tax line', book(...two, end, ['Tax', 90], ['Net', 2280]), 'add tax'], ['a budget line', book(...two, end, ['Budget', 3000]), 'add my budget'],
    ['a line of its own', book(...two, end, ['Rooms', 4]), 'make a cost sheet'], ['a second block', book(...dated, total, ['2026-07-04', 'Fuel', 60], ['2026-07-05', 'Car', 165], ['Total', '', sum('SUM(C6:C7)')]), ask], ['a total that counts it', book(...two, ['Total', sum('SUM(B2:B6)')], ['Gym', 45]), 'add Gym for 45'],
    ['a note', book(...dated, total, ['', 'as told by the bank']), ask]]) check(below(b, q) === '', '165: no word about ' + what, below(b, q))
}
// 153, 165: a bank export with a minus before every cost, and a summary that takes no notice of it or skips a row.
function signs() {
  const { settle } = app('sheet-sums.cjs'), { value } = app('sheet-signs.cjs'), ask = 'clean this bank export into a monthly budget spreadsheet with real totals'
  const bank = { name: 'Transactions', headers: ['Date', 'Description', 'Amount'], rows: [['2026-04-01', 'Paycheck', 4200], ['2026-04-02', 'Rent', -1650], ['2026-04-05', 'Groceries', -280], ['2026-04-15', 'Freelance', 800]] }
  const plan = { name: 'Q3 Budget', headers: ['Category', 'Amount'], rows: [['Salary', 5400], ['Consulting', 950], ['Rent', 1950], ['Groceries', 420], ['Utilities', 185]] }
  const run = (data, rows, q = ask) => { const s = JSON.parse(JSON.stringify([data, { name: 'Summary', headers: ['What', 'Total'], rows }])); return settle(s, 'xlsx', q).sheets.at(-1).rows.map((r) => r[1]) }
  const up = '=SUMIF(Transactions!C2:C5,">0")', down = '=SUMIF(Transactions!C2:C5,"<0")', every = '=SUM(Transactions!C2:C5)'
  for (const [what, data, rows, want] of [
    ['income over a whole list is the income alone', bank, [['Total Income', every], ['Total Expenses', every], ['Net', '=B2-B3']], [up, '=SUM(Transactions!C3:C4)', '=B2+B3']],
    ['costs that do not stand together', { ...bank, rows: [...bank.rows, ['2026-04-20', 'Gas', -50]] }, [['Total Income', '=SUM(Transactions!C2:C6)'], ['Total Expenses', '=SUM(Transactions!C2:C6)'], ['Net', '=B2-B3']], ['=SUMIF(Transactions!C2:C6,">0")', '=-SUMIF(Transactions!C2:C6,"<0")', '=B2-B3']],
    ['a column where nothing stands, and a net of two single payments', bank, [['Income', '=SUM(Transactions!G:G)'], ['Expenses', '=SUMIF(Transactions!B:B,"Rent",Transactions!G:G)+SUMIF(Transactions!B:B,"Groceries",Transactions!G:G)'], ['Net Balance', '=Transactions!G5-Transactions!G6']], [up, '=SUMIF(Transactions!B:B,"Rent",Transactions!C:C)+SUMIF(Transactions!B:B,"Groceries",Transactions!C:C)', '=B2+B3']],
    ['costs below zero are not taken away twice', bank, [['Total Income', up], ['Total Expenses', down], ['Net', '=B2-B3']], [up, down, '=B2+B3']],
    ['right with a plus', bank, [['Total Income', up], ['Total Expenses', down], ['Net', '=B2+B3']], [up, down, '=B2+B3']],
    ['right with the costs made positive', bank, [['Total Income', up], ['Total Expenses', '=ABS(SUMIF(Transactions!C2:C5,"<0"))'], ['Net', '=B2-B3']], [up, '=ABS(SUMIF(Transactions!C2:C5,"<0"))', '=B2-B3']],
    ['one line for everything', bank, [['Balance of the month', every]], [every]],
    ['a cost that no line counts', plan, [['Total Income', "=SUM('Q3 Budget'!$B$2:$B$3)"], ['Total Expenses', "=SUM('Q3 Budget'!$B$4:$B$5)"], ['Net Savings', "=SUM('Q3 Budget'!$B$2:$B$3)-SUM('Q3 Budget'!$B$4:$B$5)"]], ["=SUM('Q3 Budget'!$B$2:$B$3)", "=SUM('Q3 Budget'!B4:B6)", "=SUM('Q3 Budget'!$B$2:$B$3)-SUM('Q3 Budget'!B4:B6)"]],
    ['savings left out on purpose', { ...plan, rows: [...plan.rows, ['Emergency Fund', 300]] }, [['Total Income', "=SUM('Q3 Budget'!B2:B3)"], ['Total Expenses', "=SUM('Q3 Budget'!B4:B6)"], ['Net', '=B2-B3']], ["=SUM('Q3 Budget'!B2:B3)", "=SUM('Q3 Budget'!B4:B6)", '=B2-B3']],
    ['a row that has a line of its own', plan, [['Total Income', "=SUM('Q3 Budget'!B2:B3)"], ['Living Expenses', "=SUM('Q3 Budget'!B4:B5)"], ['Utilities', "='Q3 Budget'!B6"]], ["=SUM('Q3 Budget'!B2:B3)", "=SUM('Q3 Budget'!B4:B5)", "='Q3 Budget'!B6"]],
  ]) is('153, 165: ' + what, run(data, rows), want)
  is('a stock list with plus and minus is no budget', run({ name: 'Moves', headers: ['Item', 'Change'], rows: [['Bolts', 40], ['Nuts', -12], ['Nails', 7]] }, [['Net change', '=SUM(Moves!B2:B4)']], 'make a stock sheet'), ['=SUM(Moves!B2:B4)'])
  is('153: a condition over an empty column is no amount', run(bank, [['Paychecks', '=COUNTIF(Transactions!G:G,"Income")'], ['Rent paid', '=SUMIF(Transactions!G2:G5,"Rent",Transactions!C2:C5)']], 'make a sheet').slice(0, 2), ['=COUNTIF(Transactions!G:G,"Income")', '=SUMIF(Transactions!G2:G5,"Rent",Transactions!C2:C5)'])
  // What a cell comes to is only told where it is certain.
  const own = new Map([[1, new Map([[2, { v: '10', f: false, x: '' }]])], [2, new Map([[2, { v: '', f: true, x: 'B1-4' }]])], [3, new Map([[2, { v: '', f: true, x: 'B3' }]])]])
  is('the value of simple formulas', ['B1+B2', 'SUM(B1:B2)', 'ABS(B1-20)', 'B1*2', 'VLOOKUP(B1,B1:B2,1)', 'B3', 'SUMIF(B1:B2,">0")'].map((x) => value(x, new Map(), own)), [16, 16, 10, null, null, null, 10])
}
// 134: "add a chart to it". The tool had none, so the same rows were sent eight times, and the answer said that the chart was there.
async function charts() {
  const C = app('sheet-charts.cjs'), D = app('defects.cjs'), { docAnalytics } = app('pro-workbench.cjs'), { runPython } = app('local-tools.cjs')
  for (const [want, ask] of [['pie', 'Make a budget spreadsheet with a pie chart'], ['any', 'now add a chart to it'], ['bar line', 'add a bar chart and a line chart'], ['pie', 'Mach mir ein Budget in Excel mit einem Kreisdiagramm'], ['any', 'Can you add a chart?'], ['any', 'a budget workbook with a dashboard tab that has charts'], ['any', 'Make budget.xlsx and add a chart into the workbook, then a pdf report'],
    ['', 'make a spreadsheet of my chart of accounts'], ['', 'build an org chart in excel'], ['', 'make me an excel budget, no charts'], ['', 'Make a budget excel. Do not add any charts.'], ['', 'Create sales.xlsx and a slide deck with a chart of the revenue'], ['', 'plot this data as a png image'], ['', 'what does this chart show?'], ['', 'how do i make a chart in excel?'], ['', 'remove the chart from budget.xlsx'], ['', 'put a chart of it on slide 3 of the deck'], ['', 'chore chart spreadsheet for my kids'], ['', 'write an html page with chart.js']]) is('134: a chart in the workbook: ' + ask, C.wish(ask), want)
  is('134: the ways a call names its chart', [C.one(true, 'S'), C.one({ chartType: 'column', categories: "'Q3'!A2:A6", series: [{ name: 'Amt', values: "='Q3'!B2:B6" }], anchor: 'D2' }, 'S'), C.one({ type: 'bar', x: 'Month', y: ['Income', 'Costs'], position: 'right' }, 'S'), C.one(false, 'S'), C.one('none', 'S')], [{ sheet: 'S' }, { sheet: 'Q3', type: 'bar', labels: "'Q3'!A2:A6", values: ['Amt'], at: 'D2' }, { sheet: 'S', type: 'bar', labels: 'Month', values: ['Income', 'Costs'] }, null, null])
  const cost = [['Rent', 1950], ['Groceries', 420], ['Utilities', 185]], go = async (file, ask, more = {}, rows = cost) => { const r = await docAnalytics({ action: 'build_spreadsheet', outputPath: file, sheets: [{ name: 'Budget', headers: ['Item', 'Amount'], rows: [...rows, ['Total', '=SUM(ABOVE)']], ...more }] }, dir, undefined, { ask }); return [r.charts || [], D.book(path.join(dir, file))?.charts, r.notMade || ''] }
  is('134: the request wants one, and the call forgot it', await go('c1.xlsx', 'make a budget excel with a pie chart'), [['a pie chart on the sheet "Budget" at D2: Amount by Item, rows 2 to 4'], 1, ''])
  is('134: a chart of the call', await go('c2.xlsx', 'make a budget excel', { chart: { type: 'bar', labels: 'Item', values: 'Amount' } }), [['a bar chart on the sheet "Budget" at D2: Amount by Item, rows 2 to 4'], 1, ''])
  is('134: a file that is built again keeps its chart', await go('c2.xlsx', 'add gym 40', {}, [...cost, ['Gym', 40]]), [['a bar chart on the sheet "Budget" at D2: Amount by Item, rows 2 to 5'], 1, ''])
  is('134: without the wish there is none', await go('c3.xlsx', 'make a budget excel'), [[], 0, ''])
  const file = path.join(dir, 'c3.xlsx'), found = (ask) => D.defects(file, { asked: ask, about: ask, fresh: true }).filter((s) => /chart/.test(s)).join()
  check(/holds no chart.*from fc_chart import add; add\("c3\.xlsx", type="pie"\)/.test(found('make a budget excel with a pie chart')), '134: a workbook without the chart that was asked for', found('make a budget excel with a pie chart'))
  is('134: and nothing when none was asked for', found('make a budget excel'), '')
  const r = await runPython({ code: 'from fc_chart import add\nadd("c3.xlsx", type="pie")', cwd: dir })
  check(r.exitCode === 0 && /Added a pie chart on the sheet "Budget"/.test(r.stdout) && D.book(file).charts === 1 && !found('make a budget excel with a pie chart'), '134: the line it names draws it', [r.stdout, r.stderr])
  // Income and costs stand under one heading: the chart shows the costs, never a total.
  const two = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'c4.xlsx', sheets: [{ name: 'Budget', headers: ['Category', 'Amount'], rows: [['Income', ''], ['Salary', 5400], ['Total Income', '=SUM(B3:B3)'], ['Expenses', ''], ...cost, ['Total Expenses', '=SUM(B6:B8)'], ['Net', '=B4-B9']] }] }, dir, undefined, { ask: 'make a budget excel with a chart' })
  check(/Amount by Category, rows 6 to 8/.test(two.charts?.[0]), '134: no total in the chart', two)
}
async function main() {
  lastLine(); unquoted(); source(); belowTotal(); signs(); await charts()
  wishes(); empties(); parts(); summaries(); await beside(); await bank(); await hidden(); await apart(); await stubborn()
  fs.rmSync(temp, { recursive: true, force: true })
  // Node cuts a list that it prints, and then the first long line hides all the others.
  for (const f of failed) console.log('FAILED ' + f)
  assert.deepEqual(failed, [])
  console.log(`BudgetChecks: ${count} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
