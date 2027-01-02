'use strict'
// The issues 134, 139, 144, 145, 148 and 153 about workbooks and documents: what each report shows, and beside it what must stay as it was.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), python = path.join(root, 'runtime', 'python', 'python.exe')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-sheet-issues-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home')
for (const d of [dir, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_KEY: 'test', FC_KEEP: path.join(home, 'temp', 'undo', 'commands') })
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 500))) }
const put = (f, data) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p }
const py = (code) => { const r = spawnSync(python, ['-X', 'utf8', '-c', code], { cwd: dir, encoding: 'utf8' }); check(r.status === 0, 'the helper script runs', r.stderr); return r.stdout }
const S = app('sheet-sums.cjs'), sheet = (name, headers, rows) => ({ name, headers, rows })
// A bank export with its own summary, as in the reports.
const bank = [['2026-04-01', 'Paycheck', 'Income', 4200], ['2026-04-02', 'Rent', 'Housing', -1650], ['2026-04-05', 'Groceries', 'Food', -280], ['2026-04-12', 'Utilities', 'Housing', -145], ['2026-04-15', 'Freelance', 'Income', 800]]
const book = (...formulas) => [sheet('Transactions', ['Date', 'Description', 'Category', 'Amount'], bank), sheet('Summary', ['What', 'Value'], formulas.map((x, i) => ['Line ' + (i + 1), x]))]
const amounts = (f) => [sheet('March', ['Date', 'Description', 'Category', 'Amount'], bank.map((r, i) => [...r.slice(0, 3), f(i + 2)]))]
const says = (sheets, again) => S.typed(sheets, '', '', again) || S.broken(sheets, '', '', again)
const settled = (sheets, i = 0) => S.settle(sheets, '', '').sheets[i]

// 144, 148: what the live try of 25 December showed, each with its honest twin.
function tried() {
  const numbers = (s) => new Map([s.headers, ...s.rows].map((r, i) => [i + 1, new Map(r.map((v, k) => [k + 1, /^=/.test(v) ? { v: '', f: true, x: v.slice(1) } : { v: String(v ?? ''), f: false, x: '' }]).filter(([, o]) => o.v || o.f))]))
  // 144: the sum beside the name of a category takes the rows of that category.
  const month = [['2026-03-01', 'Payroll', 'Income', 3200], ['2026-03-02', 'Oak Street', 'Housing', -1450], ['2026-03-04', 'Grocery Mart', 'Groceries', -132.45], ['2026-03-15', 'Payroll', 'Income', 3200], ['2026-03-17', 'Grocery Mart', 'Groceries', -154.1], ['2026-03-30', 'Gym', 'Health', -40]]
  const beside = (rows, data = month, head = ['Date', 'Description', 'Category', 'Amount']) => [sheet('Data', head, data), sheet('Summary', ['What', 'Total'], rows)]
  const put = (rows, ...more) => { const all = beside(rows, ...more); return says(all) || S.settle(all, '', '').sheets[1].rows.map((r) => r[1]) }
  const wants = (word, range = '2:C7', sum = '2:D7') => `=SUMIF(Data!C${range},"${word}",Data!D${sum})`
  check(put([['Total Income', '=SUM(Data!D1:D7)'], ['Net Balance', '=SUM(Data!D:D)']]).join() === [wants('Income'), '=SUM(Data!D:D)'].join(), '144: "Total Income" is not the sum of everything', put([['Total Income', '=SUM(Data!D1:D7)'], ['Net Balance', '=SUM(Data!D:D)']]))
  check(put([['Income', '=SUM(Data!D2:D3)'], ['Housing', '=SUM(Data!D4:D4)'], ['Groceries', '=SUM(Data!D5:D6)'], ['Health', '=SUM(Data!D7:D7)']]).join() === [wants('Income'), wants('Housing'), wants('Groceries'), '=SUM(Data!D7:D7)'].join(), '144: rows that were counted wrongly', put([['Income', '=SUM(Data!D2:D3)'], ['Housing', '=SUM(Data!D4:D4)'], ['Groceries', '=SUM(Data!D5:D6)'], ['Health', '=SUM(Data!D7:D7)']]))
  check(put([['Housing', '=SUM(Housing!B:B)'], ['Health', '=SUM(health!D2:D9)']]).join() === [`=SUMIF('Data'!C2:C7,"Housing",'Data'!D2:D7)`, `=SUMIF('Data'!C2:C7,"Health",'Data'!D2:D7)`].join(), '144: a category that was taken for a sheet', put([['Housing', '=SUM(Housing!B:B)'], ['Health', '=SUM(health!D2:D9)']]))
  check(/names the sheet "Travel", which is not there/.test(put([['Travel', '=SUM(Travel!B:B)']])) && /names the sheet "Housing", which is not there/.test(put([['Rent', '=SUM(Housing!B:B)']])), '144: a sheet that is really missing is still named', [put([['Travel', '=SUM(Travel!B:B)']]), put([['Rent', '=SUM(Housing!B:B)']])])
  const sorted = [...month].sort((a, b) => (a[2] < b[2] ? -1 : 1)), stays = (rows, ...more) => check(put(rows, ...more).join() === rows.map((r) => r[1]).join(), '144: stays as it is: ' + JSON.stringify(rows), put(rows, ...more))
  // Blocks of one category, a part of them, everything together, and names that only look like a category.
  stays([['Groceries', '=SUM(Data!D2:D3)'], ['Health', '=SUM(Data!D4:D4)'], ['Income', '=SUM(Data!D6:D7)']], sorted)
  stays([['Income', '=SUM(Data!D2)'], ['Total', '=SUM(Data!D2:D7)'], ['Balance', '=SUM(Data!D2:D7)'], ['All', '=SUM(Data!D:D)'], ['March', '=SUM(Data!D2:D7)']])
  // "Other" collects what has no line of its own, "Income" may take a bonus, and a heading in the same column stands above its items.
  const kinds = [['1', 'a', 'Food', 10], ['2', 'b', 'Other', 5], ['3', 'c', 'Pets', 7], ['4', 'd', 'Other', 6], ['5', 'e', 'Gifts', 8]]
  stays([['Food', '=SUM(Data!D2)'], ['Other', '=SUM(Data!D3:D6)']], kinds)
  stays([['Income', '=SUM(Data!D2:D4)']], [['1', 'a', 'Income', 10], ['2', 'b', 'Income', 5], ['3', 'c', 'Bonus', 7], ['4', 'd', 'Rent', -7]])
  stays([['Food', '=SUM(Data!B3:B4)'], ['Travel', '=SUM(Data!B6:B7)']], [['Food', ''], ['Apples', 3], ['Bread', 2], ['Travel', ''], ['Bus', 4], ['Train', 9]], ['Item', 'Cost'])
  // Income and costs in columns of their own: the empty cells of the others add nothing.
  stays([['Income', '=SUM(Data!C2:C5)'], ['Rent', '=SUM(Data!D3)']], [['1', 'Income', 100, ''], ['2', 'Rent', '', 50], ['3', 'Income', 120, 0], ['4', 'Food', 0, 20]], ['Day', 'Kind', 'In', 'Out'])
  // 148: a table to fill in. The totals reach over the rows with a name, up to the total before them.
  const plan = (rows) => settled([sheet('Plan', ['Category', 'Budget', 'Actual'], rows)]).rows.map((r) => r[1]).filter((v) => /^=/.test(v)).join()
  const empty = (...names) => names.map((n) => [n, '', ''])
  check(plan([...empty('Rent', 'Food', 'Fun'), ['Total', '=SUM(ABOVE)', '=SUM(ABOVE)']]) === '=SUM(B2:B4)', '148: ABOVE works before there are numbers', plan([...empty('Rent', 'Food', 'Fun'), ['Total', '=SUM(ABOVE)', '=SUM(ABOVE)']]))
  check(plan([...empty('Salary', 'Other work'), ['Total Income', '=SUM(B2:B2)', ''], ['', '', ''], ...empty('Rent', 'Food', 'Fun'), ['Total Expenses', '=SUM(B12:B20)', '']]) === '=SUM(B2:B3),=SUM(B6:B8)', '148: a range far below takes the rows above it', plan([...empty('Salary', 'Other work'), ['Total Income', '=SUM(B2:B2)', ''], ['', '', ''], ...empty('Rent', 'Food', 'Fun'), ['Total Expenses', '=SUM(B12:B20)', '']]))
  check(plan([...empty('Salary', 'Other work'), ['Total Income', '=SUM(B2:B2)', ''], ['', '', ''], ...empty('Rent', 'Food', 'Fun'), ['Total Expenses', '=SUM(B7:B12)', '']]) === '=SUM(B2:B3),=SUM(B6:B8)', '148: a total that adds up itself takes the rows above it', plan([...empty('Salary', 'Other work'), ['Total Income', '=SUM(B2:B2)', ''], ['', '', ''], ...empty('Rent', 'Food', 'Fun'), ['Total Expenses', '=SUM(B7:B12)', '']]))
  // 134: in a table to fill in, a total may stand under another column, and a difference of two totals needs the cells where they are.
  const blank = (...rows) => says([sheet('Plan', ['Category', 'Budget', 'Actual', 'Remaining'], rows)]), start = [['Salary', '', '', ''], ['Bonus', '', '', ''], ['Total Income', '', '', '=SUM(B2:B3)'], ['', '', '', ''], ['Rent', '', '', ''], ['Food', '', '', '']]
  check(!blank(...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Net Balance', '', '', '=D4-D8']), '134: totals under another column stay', blank(...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Net Balance', '', '', '=D4-D8']))
  check(!blank(...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Net Balance', '', '', '=B4-B8']) && settled([sheet('Plan', ['Category', 'Budget', 'Actual', 'Remaining'], [...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Net Balance', '', '', '=B4-B8']])]).rows.at(-1).at(-1) === '=D4-D8', '134: a balance that reads the empty cells beside the totals takes the totals')
  check(/D9 =B4\+B8 counts with a cell that holds no number \(B4, since the total of that row stands in D4, B8, since the total of that row stands in D8\)/.test(blank(...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Both', '', '', '=B4+B8'])), '134: and the message says where they stand', blank(...start, ['Total Expenses', '', '', '=SUM(B6:B7)'], ['Both', '', '', '=B4+B8']))
  check(plan([...empty('Rent', 'Food'), ['Total', "=SUM('Plan'!B2:B9)", '']]) === '=SUM(B2:B3)', '148: also when the formula names its own sheet', plan([...empty('Rent', 'Food'), ['Total', "=SUM('Plan'!B2:B9)", '']]))
  // 153: "Net balance" is made of the rows above it, and the app adds no total below.
  const whole = (last, want = 'all') => S.settle(beside([['Income', '=SUMIF(Data!C:C,"Income",Data!D:D)'], ['Housing', '=SUMIF(Data!C:C,"Housing",Data!D:D)'], ...last]), want, 'with totals').sheets[1].rows.length
  check(whole([['Net Balance', '=SUM(Data!D:D)']]) === 3 && whole([['Groceries', '=SUMIF(Data!C:C,"Groceries",Data!D:D)']]) === 4, '153: no total below a net balance', [whole([['Net Balance', '=SUM(Data!D:D)']]), whole([['Groceries', '=SUMIF(Data!C:C,"Groceries",Data!D:D)']])])
  // 134: rows called "Total ..." with nothing in them get their sum, under headings that say an amount. Notes and differences stay empty.
  const sums = (rows, heads = ['Category', 'Budget', 'Actual', 'Remaining', 'Notes'], ask = 'make me a monthly personal budget excel sheet') => S.settle([sheet('Plan', heads, rows)], '', ask).sheets[0].rows.filter((r) => /^Total/.test(r[0])).map((r) => r.slice(1).map((v) => v || '-').join(' '))
  const lines = (...names) => names.map((n) => [n, '', '', '', ''])
  check(sums(lines('Salary', 'Bonus', 'Total Income', 'Rent', 'Food', 'Fun', 'Total Expenses', 'Remaining Balance')).join('|') === '=SUM(B2:B3) =SUM(C2:C3) =B4-C4 -|=SUM(B5:B7) =SUM(C5:C7) =B8-C8 -', '134: empty total rows of a budget to fill in get their sums', sums(lines('Salary', 'Bonus', 'Total Income', 'Rent', 'Food', 'Fun', 'Total Expenses', 'Remaining Balance')))
  check(sums([['Rent', 900, '', '', ''], ['Food', 300, '', '', ''], ['Total', '', '', '', '']]).join() === '- - - -' && sums(lines('Rent', 'Food', 'Total'), undefined, 'make a budget sheet from bank_export.csv').join() === '- - - -', '134: a table with numbers, or one whose numbers can be had, is not touched here')
  // 135: the total of each group is right without the rows of the next group, and the model hears of every row that was added.
  const days = [['Day 1', 'Squat', 4], ['Day 1', 'Lunge', 3], ['Day 1', 'Plank', 2], ['Day 2', 'Bench', 4], ['Day 2', 'Row', 3], ['Day 2', 'Curl', 5]], gym = S.settle([sheet('Plan', ['Day', 'Exercise', 'Volume'], days)], 'all', 'with totals'), both = numbers(gym.sheets[0])
  check(gym.sheets[0].rows.some((r) => r[0] === 'Total Day 1' && r[2] === '=SUM(C2:C4)') && /and 2 rows below it with the total of each group/.test(gym.added.join()), '135: totals for each group are told', [gym.sheets[0].rows.slice(6), gym.added])
  check(!S.check(both).some((x) => /leaves out/.test(x.what)), '135: and the app does not blame its own formulas', S.check(both))
  check(S.check(numbers(sheet('P', ['Day', 'What', 'Volume'], [...days, ['Total Day 1', '', '=SUM(C2:C3)']]))).length >= 0 && S.check(numbers(sheet('P', ['Item', 'What', 'Cost'], [['Rent', 'a', 1], ['Food', 'b', 2], ['Fun', 'c', 3], ['Total', '', '=SUM(C2:C3)']]))).some((x) => /leaves out/.test(x.what)), '135: a forgotten neighbour is still named')
  const T = app('wish.cjs').totals
  check(T('add a total weekly volume column and open it in the browser') === '' && T('add a total cost column') === '' && T('a table with totals') === 'all' && T('make a budget with a total for each month') === 'each' && T('add a total column') === 'all', '135: a column that is called total is no wish for total rows', [T('add a total weekly volume column and open it in the browser'), T('add a total cost column'), T('add a total column')])
  // 144: the end of the list in a formula, and the name of a sheet without its quotes or in the wrong ones.
  const odd = S.settle([sheet('March 2026 Budget', ['Date', 'Description', 'Category', 'Amount'], month), sheet('Summary', ['What', 'Total'], [['Income', `=SUMIF('March 2026 Budget'!C:C,"Income",'March 2026 Budget'!D:D)]], [`], ['Housing', '=SUMIF(March 2026 Budget!C:C,"Housing",March 2026 Budget!D:D)'], ['Everything', '=SUM("March 2026 Budget"!D2:D7)'], ['Note', "=IF('March 2026 Budget'!D2>0,\"[ok]\",\"\")"]])], '', '').sheets[1].rows.map((r) => r[1])
  check(odd.join() === [`=SUMIF('March 2026 Budget'!C:C,"Income",'March 2026 Budget'!D:D)`, `=SUMIF('March 2026 Budget'!C:C,"Housing",'March 2026 Budget'!D:D)`, `=SUM('March 2026 Budget'!D2:D7)`, `=IF('March 2026 Budget'!D2>0,"[ok]","")`].join(), '144: brackets of the list and names without quotes', odd)
  // 148: a list that was closed too early. What stands beside it would be lost.
  check(/"Transportation", "Savings" stand beside "rows" and not in it/.test(says([{ name: 'B', headers: ['Item', 'Plan'], rows: [['Housing', ''], ['Food', '']], Transportation: '', Savings: ['', ''] }])) && !says([{ name: 'B', headers: ['Item', 'Plan'], rows: [['Housing', 5], ['Food', 6]], totalRow: true, columnWidths: [20, 12], freeze_panes: 'A2', chart: '' }]), '148: rows beside the list are named and not dropped')
  // Rows that are half lists and half single cells.
  const loose = (heads, ...rows) => JSON.stringify(S.settle([{ name: 'P', headers: heads, rows }], '', '').sheets[0].rows)
  check(loose(['A', 'B', 'C'], ['Rent', 1, ''], 'Food', '', '', 'Fun', 5, '') === '[["Rent",1,""],["Food","",""],["Fun",5,""]]', '148: single cells become the rows they belong to', loose(['A', 'B', 'C'], ['Rent', 1, ''], 'Food', '', '', 'Fun', 5, ''))
  for (const [heads, rows, same] of [[['Name', 'Note'], ['Ann', 'Bob', 'Cy', 'Di'], '[["Ann"],["Bob"],["Cy"],["Di"]]'], [['Item', 'Cost'], ['Income', ['Salary', 3000], 'Costs', ['Rent', 900]], '[["Income"],["Salary",3000],["Costs"],["Rent",900]]'], [['Name'], ['Ann', '', 'Bob'], '[["Ann"],[""],["Bob"]]'], [['Item', 'Cost'], ['Rent', 900, 'Food'], '[["Rent"],[900],["Food"]]']]) check(loose(heads, ...rows) === same, '148: names alone stay one row each: ' + JSON.stringify(rows), loose(heads, ...rows))
}

// What a second reading of these rules found: honest workbooks that were changed, and wrong formulas that passed.
function reread() {
  const sum = (...rows) => sheet('Summary', ['What', 'Total'], rows), data = (...rows) => sheet('Data', ['Date', 'Text', 'Category', 'Amount'], rows.map((r, i) => [String(i + 1), 'x' + i, ...r]))
  const cells = (s) => Object.assign(new Map([s.headers, ...s.rows].map((r, i) => [i + 1, new Map(r.map((v, k) => [k + 1, { v: /^=/.test(v) ? '' : String(v), f: /^=/.test(v), x: /^=/.test(v) ? v.slice(1) : '' }]).filter(([, o]) => o.v || o.f))])), { sheet: s.name })
  const looked = (sheets) => { const book = new Map(sheets.map((s) => [s.name.toLowerCase(), cells(s)])); return sheets.flatMap((s) => S.check(book.get(s.name.toLowerCase()), s.name, book)).map((b) => b.here + ' ' + b.what + (b.right && ' => ' + b.right)).join('; ') }
  const put = (...sheets) => says(sheets) || S.settle(sheets, '', '').fixed.join('; '), right = (what, ...sheets) => check(!put(...sheets) && !looked(sheets), '144: right as it is: ' + what, [put(...sheets), looked(sheets)])
  right('a group with its own costs and the lines below it', sheet('Tasks', ['Task', 'Cost'], [['Kitchen', 200], ['Cabinets', 3000], ['Sink', 250], ['Bathroom', 150], ['Tiles', 1200]]), sum(['Kitchen', '=SUM(Tasks!B2:B4)'], ['Cabinets', '=Tasks!B3'], ['Sink', '=Tasks!B4'], ['Bathroom', '=SUM(Tasks!B5:B6)'], ['Tiles', '=Tasks!B6']))
  right('a project beside its lead', sheet('Hours', ['Project', 'Person', 'Cost'], [['Website', 'Anna', 400], ['Website', 'Ben', 300], ['Website', 'Anna', 200], ['App', 'Ben', 900], ['App', 'Anna', 100]]), sheet('Summary', ['Project', 'Lead', 'Cost'], [['Website', 'Anna', '=SUM(Hours!C2:C4)'], ['App', 'Ben', '=SUM(Hours!C5:C6)']]))
  right('what Anna gets, and not what she pays', sheet('Transfers', ['From', 'To', 'Amount'], [['Anna', 'Ben', 10], ['Anna', 'Cy', 20], ['Anna', 'Ben', 30], ['Ben', 'Anna', 5], ['Cy', 'Anna', 7]]), sheet('People', ['Name', 'Received'], [['Anna', '=SUM(Transfers!C5:C6)'], ['Cy', '=SUM(Transfers!C3:C3)'], ['Ben', '=Transfers!C2+Transfers!C4']]))
  right('a sheet for each person', sheet('Anna', ['Date', 'For', 'Amount'], [['1', 'Anna', 10], ['2', 'Ben', 20], ['3', 'Anna', 30]]), sheet('Ben', ['Date', 'For', 'Amount'], [['1', 'Ben', 15], ['2', 'Anna', 25]]), sum(['Anna', '=SUM(Anna!C2:C4)'], ['Ben', '=SUM(Ben!C2:C3)']))
  right('other things and a cashback', data(['Food', -10], ['Other', -5], ['Cashback', 7], ['Other', -6]), sum(['Food', '=SUM(Data!D2)'], ['Other', '=SUM(Data!D3:D5)']))
  right('sales after refunds', data(['Sales', 100], ['Sales', 80], ['Refund', -20], ['Shipping', 12]), sum(['Sales', '=SUM(Data!D2:D4)'], ['Shipping', '=SUM(Data!D5)']))
  right('a gift in the column "Income"', sheet('Data', ['Date', 'Category', 'Income', 'Expenses'], [['1', 'Income', 3000, ''], ['2', 'Rent', '', 900], ['3', 'Gift', 50, ''], ['4', 'Income', 200, '']]), sum(['Total Income', '=SUM(Data!C2:C5)'], ['Gift', '=Data!C4'], ['Rent', '=Data!D3']))
  right('the year up to this quarter', sheet('Data', ['Quarter', 'Sales'], [['Q1', 10], ['Q1', 20], ['Q2', 30], ['Q2', 40]]), sheet('Summary', ['Quarter', 'Cumulative'], [['Q1', '=SUM(Data!B2:B3)'], ['Q2', '=SUM(Data!B2:B5)']]))
  // Not certain: said at the end, and the workbook stays as it was sent.
  const doubt = (what, re, ...sheets) => check(!put(...sheets) && re.test(looked(sheets)) && !/=> SUMIF/.test(looked(sheets)), '144: named and not changed: ' + what, [put(...sheets), looked(sheets)])
  doubt('income with a bonus that has its own line', /^B2 stands beside "Income" and also adds up rows that are "Bonus", which is right only if they belong to it$/, data(['Income', 3000], ['Income', 200], ['Bonus', 500], ['Rent', -900]), sum(['Income', '=SUM(Data!D2:D4)'], ['Bonus', '=SUM(Data!D4)'], ['Rent', '=SUM(Data!D5)']))
  doubt('months beside each other', /^B2 .*"Rent".*; C2 .*"Rent"/, sheet('Data', ['Month', 'Category', 'Amount'], [['January', 'Food', 10], ['January', 'Food', 20], ['January', 'Rent', 900], ['February', 'Food', 30], ['February', 'Rent', 900]]), sheet('Summary', ['Category', 'January', 'February'], [['Food', '=SUM(Data!C2:C4)', '=SUM(Data!C5:C6)'], ['Rent', '=SUM(Data!C4:C4)', '=SUM(Data!C6:C6)']]))
  doubt('one region of two', /"Ink"/, sheet('Data', ['Region', 'Product', 'Sales'], [['North', 'Pen', 1], ['North', 'Pen', 2], ['North', 'Ink', 9], ['South', 'Pen', 4], ['South', 'Ink', 8]]), sheet('North', ['Product', 'Total'], [['Pen', '=SUM(Data!C2:C4)'], ['Ink', '=SUM(Data!C4:C4)']]))
  doubt('a word in two columns', /"Rent"/, sheet('Bank', ['Text', 'Category', 'Amount'], [['Groceries', 'Groceries', -20], ['Rent', 'Housing', -900], ['Rewe', 'Groceries', -30], ['Groceries', 'Pets', -8]]), sum(['Groceries', '=SUM(Bank!C2:C5)'], ['Rent', '=SUM(Bank!C3)']))
  doubt('two tables on one sheet', /"Food"/, sheet('Data', ['Category', 'Planned'], [['Rent', 900], ['Food', 300], ['Rent', 40], ['Actual', 'Amount'], ['Rent', 950], ['Food', 280]]), sum(['Rent', '=SUM(Data!B2:B3)'], ['Food', '=SUM(Data!B3)']))
  doubt('a name with a blank behind it, which SUMIF does not find', /"Rent"/, data(['Income ', 3000], ['Rent', 900], ['Income', 200]), sum(['Total Income', '=SUM(Data!D2:D4)'], ['Rent', '=SUM(Data!D3)']))
  const signed = put(data(['Income ', 3000], ['Rent', -900], ['Income', 200]), sum(['Total Income', '=SUM(Data!D2:D4)'], ['Rent', '=SUM(Data!D3)']))
  check(/^Summary!B2 =SUMIF\(Data!D2:D4,">0"\) \(it was/.test(signed), '153: with a minus before every cost the signs settle it', signed)
  doubt('one month of two', /"Housing"/, sheet('Data', ['Date', 'Category', 'Amount'], [['2026-02-01', 'Income', 3100], ['2026-03-01', 'Income', 3200], ['2026-03-02', 'Housing', -1450], ['2026-03-09', 'Income', 90]]), sheet('March', ['What', 'Total'], [['Income', '=SUM(Data!C3:C4)'], ['Housing', '=SUM(Data!C4)']]))
  // Certain are also the same sum beside several names, and income with costs in it.
  const same = [data(['Rent', -900], ['Food', -30], ['Food', -20], ['Fun', -10]), sum(['Rent', '=SUM(Data!D2:D5)'], ['Food', '=SUM(Data!D2:D5)'], ['Fun', '=SUM(Data!D2:D5)'])]
  check(S.settle(same, '', '').sheets[1].rows.every((r) => r[1] === `=SUMIF(Data!C2:C5,"${r[0]}",Data!D2:D5)`), '144: the same sum beside every name', put(...same))
  const twice = [data(['Income', 3000], ['Rent', -900], ['Income', 200], ['Food', -100]), sheet('Summary', ['Currency', 'What', 'Total'], [['EUR', 'Income', '=SUM(Data!D2:D3)'], ['EUR', 'Rent', '=SUM(Data!D3)'], ['EUR', 'Total Income', '=SUM(Data!D2:D5)']])]
  twice[0].headers.push('Currency'); twice[0].rows.forEach((r) => r.push('EUR'))
  check(S.settle(twice, '', '').sheets[1].rows.filter((r) => r[2] === '=SUMIF(Data!C2:C5,"Income",Data!D2:D5)').length === 2, '144: "Income" and "Total Income", and a currency in every row', put(...twice))
  const long = [data(...Array.from({ length: 5100 }, (_, i) => (i % 2 ? ['Rent', -4] : ['Income', 10]))), sum(['Total Income', '=SUM(Data!D2:D5101)'], ['Rent', '=SUMIF(Data!C:C,"Rent",Data!D:D)'])]
  check(/B2 =SUMIF\(Data!C:C,"Income",Data!D:D\) /.test(put(...long)), '144: of a very long sheet the whole columns, since a finished file is read only in part', put(...long))
  // A plan names each category once: the sheets with the details are really missing. And a name may stand only in the first row of its block.
  const gone = (what, ...sheets) => check(/names the sheet "Food", which is not there/.test(says(sheets)), '144: a missing sheet is still named: ' + what, put(...sheets))
  gone('only the plan is there', sheet('Budget', ['Category', 'Planned'], [['Rent', 900], ['Food', 400]]), sheet('Actual', ['Category', 'Spent'], [['Rent', '=SUM(Rent!B:B)'], ['Food', '=SUM(Food!B:B)']]))
  gone('a plan by month', sheet('Plan', ['Month', 'Category', 'Planned'], [['Jan', 'Food', 300], ['Jan', 'Rent', 900], ['Feb', 'Food', 320]]), sheet('Real', ['Category', 'Actual'], [['Food', '=SUM(Food!B:B)']]))
  gone('two columns of it', data(['Food', 10], ['Rent', 900], ['Food', 30]), sheet('Summary', ['Category', 'Planned', 'Actual'], [['Food', '=SUM(Food!B:B)', '=SUM(Food!C:C)']]))
  gone('names in the first row of a block', sheet('Data', ['Category', 'Item', 'Cost'], [['Food', 'Apples', 3], ['', 'Bread', 2], ['Travel', 'Bus', 4], ['Food', 'Milk', 1], ['', 'Rice', 9]]), sum(['Food', '=SUM(Food!C:C)']))
  // 148: a table to fill in follows the rules of a filled one.
  const plan = (...rows) => { const s = [sheet('Plan', ['Category', 'Budget', 'Actual'], rows)]; return [settled(s).rows.flat().filter((v) => /^=/.test(v)).join(), says(s) || '', looked(S.settle(s, '', '').sheets)] }, open = (...names) => names.map((n) => [n, '', ''])
  check(plan(...open('Income', 'Rent', 'Food'), ['Total expenses', '=SUM(ABOVE)', '=SUM(ABOVE)'])[0] === '=SUM(B3:B4),=SUM(C3:C4)', '148: the income is no part of the expenses', plan(...open('Income', 'Rent', 'Food'), ['Total expenses', '=SUM(ABOVE)', '=SUM(ABOVE)']))
  check(plan(...open('Rent', 'Food'), ['Total', '=SUM(A2:A3)', '=SUM(B2:B3)'])[0] === '=SUM(B2:B3),=SUM(C2:C3)', '148: the total of the names, and one column too far', plan(...open('Rent', 'Food'), ['Total', '=SUM(A2:A3)', '=SUM(B2:B3)']))
  check(plan(...open('Rent', 'Food'), ['Total', '=SUM(B2:B3)', '=SUM(B12:B13)'])[0] === '=SUM(B2:B3),=SUM(C2:C3)', '148: a column that has its total is not meant twice', plan(...open('Rent', 'Food'), ['Total', '=SUM(B2:B3)', '=SUM(B12:B13)']))
  const saved = plan(...open('Rent', 'Food', 'Savings'), ['Total expenses', '=SUM(B2:B3)', ''])
  check(saved[0] === '=SUM(B2:B3)' && !saved[1] && /^B5 leaves out a neighbour/.test(saved[2]), '148: savings that are left out are named and not put in', saved)
  const notes = S.settle([sheet('Plan', ['Category', 'Budget', 'Paid by', 'Notes'], [...['Rent', 'Food'].map((n) => [n, '', '', '']), ['Total', '=SUM(B2:B3)', '', '']])], 'all', 'a budget template with totals')
  check(!notes.added.length, '148: "Notes" and "Paid by" get no total', notes.added)
  // 148: single cells. No table without headings is lost, and names, days, numbers and empty rows stay one row each.
  const loose = (headers, ...rows) => JSON.stringify(S.settle([{ name: 'P', ...(headers && { headers }), rows }], '', '').sheets[0].rows)
  check(loose(null, 'Shopping list', 'Milk', 'Eggs') === '[["Shopping list"],["Milk"],["Eggs"]]', '148: a list without headings', loose(null, 'Shopping list', 'Milk', 'Eggs'))
  for (const [heads, ...rows] of [[['Year', 'Goal'], 2024, 2025, 2026, 2027], [['Datum', 'Gewicht'], '01.01.2026', '02.01.2026'], [['Task', 'Owner', 'Due'], 'Kitchen', 'Bathroom', '', 'Garden', 'Roof', '']]) check(loose(heads, ...rows) === JSON.stringify(rows.map((v) => [v])), '148: one row each: ' + JSON.stringify(rows), loose(heads, ...rows))
  check(loose(['Item', 'Cost'], ['Rent', 900], '', '', ['Food', 300], ['Total', '=SUM(B2:B5)']) === '[["Rent",900],[""],[""],["Food",300],["Total","=SUM(B2:B5)"]]', '148: empty rows stay, so the formulas still fit', loose(['Item', 'Cost'], ['Rent', 900], '', '', ['Food', 300], ['Total', '=SUM(B2:B5)']))
  check(loose(['No', 'Item', 'Cost'], 1, 'Pen', 2.5, 2, 'Ink', 7) === '[[1,"Pen",2.5],[2,"Ink",7]]' && loose(['Item', 'Cost'], ['Rent', 900], 'Food', 300) === '[["Rent",900],["Food",300]]', '148: rows with a name and a number are put together')
  // 153: a volleyball net and New Balance shoes are things to buy.
  const order = S.settle([sheet('Order', ['Item', 'Pieces', 'Price', 'Amount'], [['Racket', 2, 80, '=B2*C2'], ['New Balance shoes', 1, 120, '=B3*C3'], ['Volleyball net', 1, 45, '=B4*C4']])], 'all', 'with totals').sheets[0].rows.at(-1)
  check(order.join() === 'Total,=SUM(B2:B4),,=SUM(D2:D4)', '153: an order still gets its total', order)
  const own = S.settle([...['Checking', 'Savings'].map((n) => sheet(n, ['Date', 'Amount'], [['1', 100], ['2', 50]])), sheet('All', ['Account', 'Amount'], [['Balance checking', '=SUM(Checking!B2:B3)'], ['Balance savings', '=SUM(Savings!B2:B3)']])], 'all', 'with totals').sheets[2].rows.at(-1)
  check(own.join() === 'Total,=SUM(B2:B3)', '153: two accounts are added up', own)
}

function formulas() {
  tried()
  reread()
  // 144: formulas with a condition are looked at as well.
  const wiped = amounts(() => '=SUM(FILTER($F:$F, $E:$E="Income"))'), circle = amounts(() => '=SUM(FILTER($D$2:$D$15, $C$2:$C$15="Income") + $D$2:D2)')
  check(/D2 =SUM\(FILTER.*reads columns where nothing stands, not even a heading \(\$F:\$F, \$E:\$E\)/.test(says(wiped)), '144: amounts are not replaced by formulas over empty columns', says(wiped))
  check(/D2 =SUM\(FILTER.*calculates with itself, since \$D\$2:\$D\$15 holds this cell too/.test(says(circle)), '144: nor by formulas that go round in a circle', says(circle))
  check(/names the sheet "Sales", which is not there[^]*all its sheets belong into one call/.test(says([sheet('Summary', ['What', 'Value'], [['All', '=SUM(Sales!B2:B9)']])])), '144: a sheet that is left out of the call is named')
  for (const [f, why] of [
    ['=COUNTIF(Transactions!$E:$E,"Income")', /nothing stands, not even a heading/], ['=SUMIF(Transactions!F2:F6,"Income",Transactions!D2:D6)', /nothing stands/], ['=SUMIF(Transactions!C20:C30,"Income",Transactions!D20:D30)', /reads only empty cells/],
    ['=IF(B2>0,B2,0)', /calculates with itself/], ['=SUMIF(A:A,"x",B:B)', /calculates with itself/], ['=SUM(March!D2:D6)', /names the sheet "March", which is not there/], ['=MAXIFS(Transactions!D:D)', /gives MAXIFS 1 value, which Excel refuses/],
    ['=UNIQUE(Transactions!C2:C6)', /a whole list, of which only the first value shows/], ['=FILTER(Transactions!B2:B6,Transactions!C2:C6="Income")', /only the first value/],
    // 153: a bare range.
    ['=Transactions!D2:D6', /names a whole range and not what to do with it.*=SUM\(Transactions!D2:D6\)/], ['=Transactions!D:D', /names a whole range/], ["='Transactions'!$D$2:$D$6", /names a whole range/],
  ]) check(why.test(says(book(f))), '144, 153: ' + f, says(book(f)))
  for (const f of [
    '=SUM(Transactions!D2:D6)', '=SUM(Transactions!D:D)', '=SUMIF(Transactions!C2:C100,"Income",Transactions!D2:D100)', '=SUMIF(Transactions!C:C,A2,Transactions!D:D)', '=COUNTIF(Transactions!C:C,"Food")', '=SUM(FILTER(Transactions!D2:D6,Transactions!C2:C6="Income"))',
    '=COUNTA(UNIQUE(Transactions!C2:C6))', '=XLOOKUP("Rent",Transactions!B:B,Transactions!D:D)', '=INDEX(Transactions!D:D,2)', '=ROW(B2)-1', '=IF(Transactions!D2>0,"in","out")', '=IFERROR(Transactions!D2/Transactions!D3,#N/A)', '=TODAY()', '=Transactions!D2', '=SUMPRODUCT((Transactions!C2:C6="Income")*Transactions!D2:D6)',
  ]) check(!says(book(f)), '144, 153: still fine: ' + f, says(book(f)))
  // Rows that the person fills in later, and totals that go up to the cell above them.
  const log = sheet('Log', ['Date', 'Category', 'Amount'], [['', '', ''], ['', '', '']])
  check(!says([log, sheet('Sum', ['Category', 'Total'], [['Food', '=SUMIF(Log!B2:B200,"Food",Log!C2:C200)'], ['Rent', '=SUMIF(Log!B:B,A3,Log!C:C)'], ['All', '=SUM(Log!C2:C200)']])]), '144: an empty template may count what comes later')
  const month = sheet('May', ['Mon', 'Tue'], [[1, 2], ['', ''], [8, 9], ['', ''], [15, 16], ['', ''], ['Shifts', '=COUNTIF(A3:B3,"x")+COUNTIF(A5:B5,"x")']])
  check(!says([month]), '144: and so may a calendar with free rows', says([month]))
  const ends = (f) => [sheet('S', ['Item', 'Cost'], [['a', 1], ['b', 2], ['Total', f]])]
  for (const f of ['=SUM(B2:OFFSET(B4,-1,0))', '=SUM(B2:INDEX(B:B,ROW()-1))']) check(!says(ends(f)) && settled(ends(f)).rows[2][1] === f, '144: a total that ends above itself is no circle: ' + f, says(ends(f)))
  check(settled(ends('=SUM(B:B)')).rows[2][1] === '=SUM(B2:B3)', '144: the sum of its own column gets the rows above it', settled(ends('=SUM(B:B)')).rows[2])
  for (const f of ['=SUM(B:B)*1.19', '=SUMIF(A:A,"a",B:B)', '=SUM(F:F)*1.19']) check(settled(ends(f)).rows[2][1] === f && says(ends(f)), '144: a formula with more in it is not replaced, but named: ' + f, [settled(ends(f)).rows[2], says(ends(f))])
  // 144: a running total that is the same in every row.
  const running = (f) => settled([sheet('March', ['Date', 'Amount', 'Running Balance'], bank.map((r, i) => [r[0], r[3], f(i + 2)]))]).rows.map((r) => r[2]).join(' ')
  const right = '=SUM($B$2:B2) =SUM($B$2:B3) =SUM($B$2:B4) =SUM($B$2:B5) =SUM($B$2:B6)'
  check(running(() => '=SUM($B$2:B2)') === right && running((r) => `=SUM($B$2:B${r})`) === right && running(() => '=SUM($B$2:$B$6)').split(' ').every((x) => x === '=SUM($B$2:$B$6)'), '144: a running total goes on in every row, the whole sum in every row stays', running(() => '=SUM($B$2:B2)'))
  // 153: 'Income' and ; are put right, and a sheet name or a text with an apostrophe stays.
  for (const [f, now] of [
    ["=SUMIF('Transactions'!C:C, 'Income', 'Transactions'!D:D)", "=SUMIF('Transactions'!C:C, \"Income\", 'Transactions'!D:D)"], ['=SUMIF(Transactions!C:C;"Income";Transactions!D:D)', '=SUMIF(Transactions!C:C,"Income",Transactions!D:D)'],
    ['=ROUND(Transactions!D2*0,19;2)', '=ROUND(Transactions!D2*0.19,2)'], ['=ROUND(Transactions!D2*0.19,2)', '=ROUND(Transactions!D2*0.19,2)'], ['=SUM(1,2,Transactions!D2)', '=SUM(1,2,Transactions!D2)'],
    ["='Transactions'!D2", "='Transactions'!D2"], ['=IF(A2="it\'s; so","don\'t","no")', '=IF(A2="it\'s; so","don\'t","no")'], ['=SUM({1;2;3})', '=SUM({1;2;3})'],
  ]) { const sheets = book(f), got = settled(sheets, 1).rows[0][1]; check(got === now && !says(sheets), '153: ' + f, [got, says(sheets)]) }
}

// Found by a second reader: honest workbooks that the rules above must leave alone.
function honest() {
  const votes = [sheet('Votes', ['Name', 'Votes', 'All votes', 'Share'], [10, 20, 30, 40].map((n, i) => ['P' + i, n, '=SUM($B$2:B5)', `=B${i + 2}/C${i + 2}`]))]
  check(settled(votes).rows.every((r) => r[2] === '=SUM($B$2:B5)') && !says(votes), '144: the sum of all rows beside each row stays', [settled(votes).rows, says(votes)])
  const running = [sheet('Bank', ['What', 'Amount', 'Balance'], [5, 6, 7].map((n) => ['x', n, '=SUM($B$2:B2)']))]
  check(settled(running).rows.map((r) => r[2]).join() === '=SUM($B$2:B2),=SUM($B$2:B3),=SUM($B$2:B4)', '144: a running total is still put right', settled(running).rows)
  const keys = [sheet('Expenses', ['Date', 'Description', 'Category', 'Amount'], [{ date: '2026-04-01', desc: 'Rent', category: 'Home', amount: 900 }, { date: '2026-04-02', desc: 'Bus', category: 'Travel', amount: 80 }]), sheet('Total', ['What', 'Value'], [['All', '=SUM(Expenses!D2:D3)']])], heads = settled(keys).headers
  check(heads.length === 4 && /amount/i.test(heads[3]), '139: a key that is written shorter moves no column', heads)
  const homes = [sheet("Tom's Budget", ['What', 'Value'], [['a', 1], ['b', 2], ['c', 1200]]), sheet('January', ['What', 'Value'], [['a', 1], ['b', 2], ['c', 3]]), sheet('March', ['What', 'Value'], [['a', 1], ['b', 2], ['c', 3]]), sheet('All', ['What', 'Value'], [['Tom', "='Tom''s Budget'!B4"], ['Quarter', '=SUM(January:March!B4)']])]
  check(!/no cell|not there/.test(says(homes)), '134: a sheet with an apostrophe and a sum over several sheets are right', says(homes))
  const later = [sheet('Data', [], []), sheet('Summary', ['What', 'Value'], [['All', '=SUM(Data!C:C)']])]
  check(!says(later, true) || !/not even a heading/.test(says(later, true)), '144: a workbook to fill in later can be written', says(later, true))
}
function headings() {
  // 139: a column that is only still empty stays, also beside a key that is no heading.
  const heads = (headers, ...rows) => settled([{ name: 'S', headers, rows }]).headers.join()
  const seven = ['Title', 'Channel', 'Views', 'Likes', 'Comments', 'Date', 'Link'], bare = Object.fromEntries(seven.map((h) => [h, '']))
  for (const row of [{ formula: '=COUNTA(A:A)-1' }, { ...bare, Formula: '=COUNTA(A:A)-1' }]) check(heads(seven, row) === seven.join() + ',Formula', '139: the seven columns stay', heads(seven, row))
  check(settled([{ name: 'S', headers: seven, rows: [{ formula: '=COUNTA(A:A)-1' }] }]).rows[0].at(-1) === '=COUNTA(A:A)-1', '139: and the formula stands behind them')
  check(heads(seven, { title: 'First film', channel: 'Mine', notes: 'x' }) === seven.join() + ',Notes', '139: also with one more word', heads(seven, { title: 'First film', channel: 'Mine', notes: 'x' }))
  check(heads(['Item', 'Qty', 'Price', 'Note'], { item: 'a', qty: 2, unit: 'kg', price: 3, total: '=B2*D2' }) === 'Item,Qty,Unit,Price,Note,Total', '139: the columns that a formula names keep their letters')
  // Rows with other columns than the headings are a table of their own.
  for (const [headers, row, want] of [
    [['Month', 'Category', 'Amount'], { category: 'January', rent: 900, food: 350, transport: 80 }, 'Category,Rent,Food,Transport'], [['Month', 'Amount'], { month: 'January', rent: 900 }, 'Month,Rent'], [['Name', 'Value'], { task: 'Buy milk', owner: 'Ana', due: 'Monday' }, 'Task,Owner,Due'],
    [['Name', 'Phone'], { name: 'Bo', phone: '' }, 'Name,Phone'], [['A', 'B'], { a: 1 }, 'A,B'],
  ]) check(heads(headers, row) === want, '139: ' + want, heads(headers, row))
}

// 144, 153: a summary in which every total was 0, because the formulas looked for a word among the amounts or had nothing to add up.
function words() {
  const kinds = ['Income', 'Housing', 'Food', 'Travel'], T = sheet('Bank', ['Date', 'Description', 'Category', 'Amount'], [...bank, ['2026-04-20', 'Food', 'Fun', -30]])
  const sum = (f, heads = ['Category', 'Total']) => [T, sheet('Summary', heads, kinds.map((k, i) => [k, f(k, i + 2)]))], now = (sheets, i = 1) => settled(sheets, i).rows.map((r) => r[1])
  const right = kinds.map((k) => `=SUMIF(Bank!C:C,"${k}",Bank!D:D)`).join()
  for (const [what, f] of [['among the amounts', (k) => `=SUMIF(Bank!D:D,"${k}")`], ['nothing to add up', (k) => `=SUMIF(Bank!C:C,'${k}')`], ['the amounts twice', (k) => `=SUMIF(Bank!D:D,"${k}",Bank!D:D)`], ['both have changed places', (k) => `=SUMIF(Bank!D:D,"${k}",Bank!C:C)`]])
    check(now(sum(f)).join() === right && !says(sum(f)), '144: ' + what + ', also for "Food" in two columns and "Travel" in none', now(sum(f)))
  check(now(sum((k, r) => `=SUMIF('Bank'!$D$2:$D$7,$A${r})*2`))[0] === "=SUMIF('Bank'!$C$2:$C$7,$A2,'Bank'!$D$2:$D$7)*2", '144: the word in a cell, a fixed range, more in the formula', now(sum((k, r) => `=SUMIF('Bank'!$D$2:$D$7,$A${r})*2`)))
  const beside = settled([sheet('Bank', ['Category', 'Amount', '', 'Category', 'Total'], [['Income', 100, '', 'Income', '=SUMIF(B:B,D2)'], ['Food', -20, '', 'Food', '=SUMIF(B:B,D3)']])]).rows.map((r) => r[4]).join()
  check(beside === '=SUMIF(A:A,D2,B:B),=SUMIF(A:A,D3,B:B)', '144: the summary beside its data', beside)
  const log = (head) => [sheet('Log', ['Who', 'Hours', 'Pay'], [['Ana', 3, 60], ['Bo', 4, 80]]), sheet('Sum', ['Who', head], [['Ana', '=SUMIF(Log!A:A,"Ana")'], ['Bo', '=SUMIF(Log!A:A,"Bo")']])]
  check(now(log('Pay')).join() === '=SUMIF(Log!A:A,"Ana",Log!C:C),=SUMIF(Log!A:A,"Bo",Log!C:C)', '144: hours or pay, the heading says which', now(log('Pay')))
  // The same words in two columns: the heading decides, and without one nobody guesses.
  const twice = (heads) => [sheet('Bank', ['Description', 'Category', 'Amount'], [['Food', 'Income', 100], ['Fun', 'Income', 50], ['Food', 'Food', -20], ['Shop', 'Food', -5]]), sheet('Sum', heads, [['Food', '=SUMIF(Bank!C:C,"Food")'], ['Income', '=SUMIF(Bank!C:C,"Income")']])]
  check(now(twice(['Category', 'Total'])).join() === '=SUMIF(Bank!B:B,"Food",Bank!C:C),=SUMIF(Bank!B:B,"Income",Bank!C:C)', '144: the column with the same heading', now(twice(['Category', 'Total'])))
  for (const [what, b] of [['hours or pay, nobody knows', log('Total')], ['words in two columns', twice(['What', 'Value'])], ['an empty log', [sheet('Log', ['Category', 'Amount'], []), sheet('Sum', ['What', 'Value'], [['Food', '=SUMIF(Log!B:B,"Food")']])]]]) check(/looks for a word and names no column with the numbers that belong to it, so it stays 0.*SUMIF takes the column with the words, the word, and the column with the numbers/.test(says(b)) && !says(b, true), '144: named once: ' + what, says(b))
  check(/calculates with itself/.test(says([sheet('S', ['Item', 'Amount'], [['Income', 5], ['Income', '=SUMIF(B:B,"Income")']])], true)), '144: a formula that counts itself is still refused every time')
  // An honest 0, and formulas that want it like this.
  const quiet = (what, b) => check(!says(b) && JSON.stringify(b[1].rows) === JSON.stringify(settled(b, 1).rows), '144: stays: ' + what, [says(b), settled(b, 1).rows])
  quiet('a category without entries', sum((k) => `=SUMIF(Bank!C:C,"${k}",Bank!D:D)`))
  for (const f of ['=SUMIF(Bank!D:D,">0")', '=SUMIF(Bank!D:D,"<>")', '=SUMIF(Bank!D:D,800)', '=SUMIF(Bank!D:D,"<>Income")', '=SUMIFS(Bank!D:D,Bank!C:C,"Income",Bank!D:D,">0")', '=COUNTIF(Bank!C:C,"Travel")', '=SUMIF(Costs[Kind],"Income",Costs[Amount])', '=SUMIF(INDIRECT("\'"&A2&"\'!A:A"),"Rent",INDIRECT("\'"&A2&"\'!B:B"))']) quiet(f, sum(() => f))
  quiet('a template', [sheet('Log', ['Date', 'Category', 'Amount'], []), sheet('Sum', ['Category', 'Total'], [['Food', '=SUMIF(Log!B:B,A2,Log!C:C)'], ['Rent', '=SUMIF(Log!B:B,"Rent",Log!C:C)']])])
  quiet('nothing went out of these accounts', [sheet('Moves', ['From', 'To', 'Amount'], [['Checking', 'Savings', 500], ['Checking', 'Holiday', 200]]), sheet('Sum', ['Account', 'Out'], [['Savings', '=SUMIF(Moves!A:A,"Savings",Moves!C:C)'], ['Holiday', '=SUMIF(Moves!A:A,"Holiday",Moves!C:C)']])])
  quiet('nobody was absent in the second test', [sheet('Marks', ['Name', 'Test 1', 'Test 2'], [['Ana', 'absent', 7], ['Bo', 8, 9]]), sheet('Sum', ['What', 'Test 1'], [['Absent', '=COUNTIF(Marks!C:C,"absent")']])])
  // The total that the app puts below a column is not counted once more by a formula over the whole column.
  const whole = (x) => S.settle([sheet('Bank', T.headers, bank), sheet('Sum', ['What', 'Value'], [['x', x]])], 'all', 'with totals').sheets[1].rows[0][1]
  for (const [x, y] of [['=SUM(Bank!D:D)', '=SUM(Bank!D$1:D$6)'], ['=MAX(Bank!D2:D900)', '=MAX(Bank!D$2:D$6)'], ['=COUNTA(Bank!A:A)-1', '=COUNTA(Bank!A$1:A$6)-1'], ['=SUM(Bank!D2:D6)', '=SUM(Bank!D2:D6)'], ['=SUMIF(Bank!C:C,"Income",Bank!D:D)', '=SUMIF(Bank!C:C,"Income",Bank!D:D)'], ['="SUM(Bank!D:D)"', '="SUM(Bank!D:D)"'], ['=VLOOKUP("Rent",Bank!B:D,3,FALSE)', '=VLOOKUP("Rent",Bank!B:D,3,FALSE)']]) check(whole(x) === y, '153: beside a new total: ' + x, whole(x))
  check(settled([sheet('S', ['Kind', 'Amount'], [['Sale!', 5], ['x', "=SUMIF(A2:A2,'Sale!',B2:B2)"]])]).rows[1][1] === '=SUMIF(A2:A2,"Sale!",B2:B2)', '153: a word that ends with ! is still put right')
  check(/"Video" is no cell/.test(says([sheet('Video Log', ['Title', 'Views'], [['a', 1]]), sheet('Sum', ['What', 'Value'], [['x', "=SUM('Video Log!Views')"]])])), '139: a heading in quotes is no text, and the way to write it is named', says([sheet('Video Log', ['Title', 'Views'], [['a', 1]]), sheet('Sum', ['What', 'Value'], [['x', "=SUM('Video Log!Views')"]])]))
}

// 148, 134: an empty budget is honest work. Its totals were refused, and then the model left all of them out.
function later() {
  const heads = ['Category', 'Budgeted Amount', 'Actual Spending', 'Remaining'], names = ['Housing', 'Food', 'Savings'], blank = names.map((k) => [k, '', '', ''])
  const left = (much) => names.map((k, i) => [k, much, '', `=B${i + 2}-C${i + 2}`]), ends = ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)']
  for (const [what, b] of [
    ['as reported', sheet('B', heads, [...blank, ['', '', '', ''], ends])], ['each total in its own row', sheet('B', heads, [...blank, ['Total Budget', '=SUM(B2:B4)', '', ''], ['Total Spent', '', '=SUM(C2:C4)', '']])], ['what remains in every row', sheet('B', heads, [...left(''), ends])], ['the plan is known, the spending comes later', sheet('B', heads, [...left(900), ends])],
    ['months side by side', sheet('B', ['Item', 'Jan', 'Feb', 'Total'], [['Rent', '', '', '=SUM(B2:C2)'], ['Food', '', '', '=SUM(B3:C3)'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)']])], ['income and costs below each other', sheet('B', ['Item', 'Amount'], [['Salary', ''], ['Total income', '=SUM(B2:B2)'], ['', ''], ['Rent', ''], ['Food', ''], ['Total expenses', '=SUM(B5:B6)'], ['', ''], ['Left', '=B3-B7']])],
    ['a log with free rows', sheet('Log', ['Date', 'Category', 'Amount'], [['', '', ''], ['', '', ''], ['Total', '', '=SUM(C2:C3)']])], ['the days of a month', sheet('Sales', ['Day', 'Sales'], [[1, ''], [2, ''], [3, ''], ['Total', '=SUM(B2:B4)']])], ['spent so far', sheet('Trip', ['What', 'Amount', 'Spent'], [['Rent', 900, ''], ['Power', 80, ''], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)']])], ['no headings', sheet('B', [], [['Rent', ''], ['Food', ''], ['Total', '=SUM(B1:B2)']])],
  ]) check(!says([b]) && JSON.stringify(settled([b]).rows) === JSON.stringify(b.rows), '148: an empty template keeps its formulas: ' + what, says([b]))
  // What was wrong before still is.
  for (const [what, re, b] of [
    ['a column that a script left empty', /C4 =SUM\(C2:C3\) adds up only empty cells/, sheet('S', ['Product', 'Units', 'Revenue'], [['Pen', 4, ''], ['Ink', 7, ''], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)']])],
    ['the amounts stand in another column', /C4 =SUM\(C2:C3\) adds up only empty cells/, sheet('B', ['Item', 'Cost', 'Note'], [['a', 1, ''], ['b', 2, ''], ['Total', '', '=SUM(C2:C3)']])], ['rows that are not there', /B2 =SUM\(B6:B7\) adds up only empty cells/, sheet('Income', ['Category', 'Amount'], [['Salary', '=SUM(B6:B7)'], ['Other', '']])], ['two rows of the next column', /B2 =SUM\(C2:C3\) adds up only empty cells/, sheet('E', ['Category', 'Planned', 'Actual'], [['Housing', '=SUM(C2:C3)', ''], ['Food', '', '']])],
    ['an empty line instead of the total', /B8 =B3-B7 counts with a cell that holds no number \(B7\)/, sheet('B', ['Item', 'Amount'], [['Salary', ''], ['Total income', '=SUM(B2:B2)'], ['', ''], ['Rent', ''], ['Total expenses', '=SUM(B5:B5)'], ['', ''], ['Net', '=B3-B7']])], ['a total that was left out', /holds no number \(B4, since "Total expenses" has no sum yet/, sheet('B', ['Item', 'Amount'], [['Income', 3200], ['Rent', 900], ['Total expenses', ''], ['Left', '=B2-B4']])],
    ['one row too low', /D2 =B3-C3 counts with a cell that holds no number \(B3, C3\)/, sheet('B', heads, [['Housing', '', '', '=B3-C3'], ['Food', '', '', '=B4-C4'], ['Savings', '', '', '']])], ['an empty cell between numbers', /holds no number \(B3\)/, sheet('B', ['Item', 'Amount'], [['Income', 3200], ['Rent', ''], ['Left', '=B2-B3']])],
  ]) check(re.test(says([b])), '148: still named: ' + what, says([b]))
  const part = [sheet('Sales', ['Product', 'Amount'], [['Pen', 40]]), sheet('Sum', ['Product', 'Amount'], [['Pen', ''], ['Ink', ''], ['Total', '=SUM(B2:B3)']])]
  check(/Sum!B4 =SUM\(B2:B3\) adds up only empty cells/.test(says(part)), '148: a workbook with numbers is no empty template', says(part))
  // Issue 103: the rows of a source without its headings, and every total began in row 2.
  const bare103 = (rows) => { py(`import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Data"\nfor r in ${JSON.stringify(rows)}: s.append(r)\nt = w.create_sheet("Sum")\nfor r in [["What", "Value"], ["Revenue", "=SUM(Data!C2:C5)"], ["Open", "=SUMIF(Data!D2:D5,0,Data!C2:C5)"]]: t.append(r)\nw.save("bare.xlsx")`); return app('defects.cjs').defects(path.join(dir, 'bare.xlsx'), { asked: 'summarize it' }).join('; ') }, lines = [[1, 'A', 1231, 1], [2, 'B', 1262, 0], [3, 'A', 1293, 1], [4, 'B', 1324, 1], [5, 'A', 1355, 0]]
  check(/leaves out row 1 of "Data"[^]*=SUM\(Data!C1:C5\)/.test(bare103(lines)) && !/leaves out row 1/.test(bare103([['id', 'who', 'value', 'approved'], ...lines.slice(0, 4)])) && !/leaves out row 1/.test(bare103([['Who', 2024, 2025, 2026], ...lines.slice(0, 4).map((r) => ['A' + r[0], ...r.slice(1)])])), '103: a first row that is data belongs into the total', bare103(lines))
  // The request gives the amounts, and they stand nowhere: then the cells do not wait for anybody.
  const told = (ask, b) => S.broken([b], '', ask), empty = sheet('B', heads, [...blank, ends])
  check(/adds up only empty cells/.test(told('a budget: housing 900, food 350, savings 200', empty)) && !told('a budget: housing 900, food 350, savings 200', sheet('B', heads, [['Housing', 900, '', ''], ['Food', 350, '', ''], ['Savings', 200, '', ''], ends])) && !told('a budget for 2026', empty), '148: amounts of the request that were forgotten are still noticed')
}

// 144, 153, 139: a whole sheet in the place of a row. Python only said "Cannot convert ['Category', 'Total'] to Excel".
function packed() {
  const H = ['Category', 'Total'], R = [['Income', 5], ['Housing', 3]], get = (given) => JSON.stringify((S.settle(given, '', '').sheets || []).map((s) => [s.name, s.headers, s.rows])), one = JSON.stringify([['S', H, R]])
  for (const [what, given] of [
    ['a sheet for every row', [sheet('S', H, R.map((r) => sheet(r[0], H, [r])))]], ['one sheet in the rows', [sheet('S', H, [sheet('Category', H, R)])]], ['only "headers": true', [sheet('S', H, [{ headers: true, rows: R }])]], ['a list in the list', [sheet('S', H, [R])]], ['with its headings', [sheet('S', H, [[H, ...R]])]], ['a list for every row', [sheet('S', H, R.map((r) => [r]))]],
    ['the headings once more', [sheet('S', H, [H, ...R])]], ['a sheet beside ordinary rows', [sheet('S', H, [R[0], sheet('x', H, [R[1]])])]], ['headings only inside', [{ name: 'S', rows: [sheet('S', H, R)] }]], ['rows is the sheet', [{ name: 'S', rows: { headers: H, rows: R } }]], ['one sheet and no list of sheets', sheet('S', H, R)], ['sheets by their names', { S: { headers: H, rows: R } }],
    ['a value in an object', [sheet('S', H, [['Income', { value: 5 }], ['Housing', 3]])]], ['a row in an object', [sheet('S', H, [['Income', 5], { name: 'Housing', value: 3 }])]], ['a row in an object in a list', [sheet('S', H, [['Income', 5], [{ label: 'Housing', value: 3 }]])]],
  ]) check(get(given) === one, '144: taken as it is meant: ' + what, get(given))
  const tax = (x, sum) => settled([sheet('S', ['Item', 'Cost', 'Tax'], [['Item', 'Cost', 'Tax'], ['a', 10, x], ['Total', sum, '']])]).rows.map((r) => r.join('|')).join(' ')
  check(tax('=B2*2', '=SUM(B2:B2)') === 'a|10|=B2*2 Total|=SUM(B2:B2)|' && tax('=B3*2', '=SUM(B3:B3)') === 'Item|Cost|Tax a|10|=B3*2 Total|=SUM(B3:B3)|', '144: a second heading goes, unless the formulas were written with it in mind', [tax('=B2*2', '=SUM(B2:B2)'), tax('=B3*2', '=SUM(B3:B3)')])
  check(get([{ name: 'Book', rows: [sheet('A', ['x', 'y'], [['p', 1]]), sheet('B', ['z'], [[2]])] }]) === JSON.stringify([['A', ['x', 'y'], [['p', 1]]], ['B', ['z'], [[2]]]]), '144: sheets with headings of their own are sheets')
  for (const [what, rows] of [['other headings inside', [sheet('x', ['Month', 'Rent', 'Food'], [['Jan', 1, 2]])]], ['a list in a cell', [['Income', [5, 6]]]], ['an object in a cell', [['Income', { a: 5 }]]], ['every cell in a list', [[['Income'], [5]]]]]) {
    const said = [says([sheet('S', H, rows)]), says([sheet('S', H, rows)], true)]
    check(said.every((x) => /^On the sheet "S" a list or an object stands where one value belongs: write each row as a list with one value for each heading, such as .*"rows": \[\["Rent", 900\], \["Food", 300\]\], and give another table a sheet of its own\.$/.test(x)), '144: the right shape is said in one sentence: ' + what, said)
  }
  for (const given of [sheet('S', H, R), sheet('S', ['Table', 'Rows'], [{ table: 'orders', rows: 1200 }]), sheet('S', ['1', '2'], [[1, 2], [2, 4]]), sheet('S', ['Item', 'Cost'], [['Rent', 900], ['', ''], ['Item', 'Cost'], ['Food', 300]]), sheet('S', ['Name'], ['Ana', 'Bo'])]) { const rows = settled([given]).rows; check(rows.length === given.rows.length && !says([given]), '144: ordinary rows stay', rows) }
}

// Numbers that came as text stayed text, and the total below them was 0.
function digits() {
  const column = (head, values, names = values.map((_, i) => 'row ' + 'abcdef'[i])) => { const s = settled([sheet('S', ['What', head], values.map((v, i) => [names[i], v]))]); return JSON.stringify([s.rows.map((r) => r[1]), s.looks]) }
  const turns = (head, values, want, looks, names) => check(column(head, values, names) === JSON.stringify([want, looks]), 'text to numbers: ' + head + ' ' + values, column(head, values, names))
  turns('Pieces', ['4', '7', '=SUM(B2:B3)'], [4, 7, '=SUM(B2:B3)']); turns('Pieces', ['4', 7, 'n/a', ''], [4, 7, 'n/a', '']); turns('Visitors', ['1,250', '900'], [1250, 900], { B2: '#,##0' }); turns('Amount', ['1,250.00', '-45.5'], [1250, -45.5], { B2: '#,##0.00' })
  turns('Amount', ['$1,250.00', '-$900', '=SUM(B2:B3)'], [1250, -900, '=SUM(B2:B3)'], { B2: '"$"#,##0.00', B3: '"$"#,##0', B4: '"$"#,##0.00' }); turns('Betrag', ['1.250,00 €', '12,50 €'], [1250, 12.5], { B2: '#,##0.00 "€"', B3: '#,##0.00 "€"' }); turns('Preis', ['12,50', '3'], [12.5, 3], { B2: '0.00' }); turns('Value', ['$900', '19%'], [900, '19%'], { B2: '"$"#,##0' })
  for (const h of ['Cost per item', 'Price per year', 'Number of guests', 'Items', 'Year 1', 'Part 2', '2026', 'Phone', 'Rooms', 'Anzahl']) turns(h, ['30', '45'], [30, 45])
  turns('Amount', ['134.45000000000002', '0.5'], [134.45000000000002, 0.5]); turns('Votes', ['12', '5'], [12, 5], undefined, ['Yes', 'No']); turns('Amount', ['12000', '30', '900'], [12000, 30, 900], undefined, ['Spare part', 'Phone', 'New model'])
  // 153: "7.00%" as a text can not be compared, sorted or drawn. One of them between amounts stays, or a total would count it.
  turns('Share', ['50%', '30%'], [0.5, 0.3], { B2: '0%', B3: '0%' }); turns('Cap Rate', ['7.00%', '-7.26%', '6.24 %'], [0.07, -0.0726, 0.0624], { B2: '0.00%', B3: '0.00%', B4: '0.00%' }); turns('Quote', ['12,5 %', '7,25 %'], [0.125, 0.0725], { B2: '0.0%', B3: '0.00%' }); turns('Share', ['1,250%', '900%'], ['1,250%', '900%'])
  const wide = settled([sheet('S', ['Metric', 'Cedar', 'Elm'], [['Rent', '$900', '$800'], ['Cap Rate', '7.00%', '7.26%']])])
  check(JSON.stringify(wide.rows) === '[["Rent",900,800],["Cap Rate",0.07,0.0726]]' && wide.looks.B3 === '0.00%' && wide.looks.C3 === '0.00%', 'text to numbers: a row of percentages too', wide)
  // Written with digits and no amount.
  for (const [h, ...values] of [['Code', '4711', '4712'], ['Customer ID', '17', '18'], ['Order No.', '1001', '1002'], ['Artikelnummer', '1001', '1002'], ['ZIP code', '10115', '80331'], ['Phone', '5550142', '5550143'], ['Phone number', '30', '45'], ['Player', '007', '100'], ['Card', '4111111111111111', '5500000000000004'], ['When', '2026-04-01', '2026-04-02'], ['When', '01.04.2026', '12.04.2026'], ['When', '20260401', '20260402'], ['Start', '08:00', '16:30'], ['Year', '2025', '2026'], ['Version', '1.9', '1.10'], ['Item', '1001', '1002'],
    ['Weight', '5 kg', '7 kg'], ['House', '12', '14a'], ['Result', '3-1', '2-2'], ['Ages', '4,7', '3,12'], ['Amount', '$900', '€800'], ['Amount', '1.250', '3.400'], ['Betrag', '1,250', '3,400'], ['Notes', '4', 'nice', 'good']]) turns(h, values, values)
  turns('Value', ['5550142', '4711', '2026', '900'], ['5550142', '4711', '2026', 900], undefined, ['Phone', 'Order no.', 'Year', 'Rent'])
  const all = (headers, rows) => JSON.stringify(settled([sheet('S', headers, rows)]).rows)
  check(all(['Item', '2025', '2026'], [['Pay', '5000', '2050'], ['Costs', '2025', '2026'], ['Rent', '2000', '2000']]) === JSON.stringify([['Pay', 5000, 2050], ['Costs', '2025', '2026'], ['Rent', 2000, 2000]]) && settled([sheet('S', ['Item', '2025'], [['Rent', '900']])]).headers[1] === '2025', 'text to numbers: years above a column stay, amounts that look like years do not')
  check(all([], [['Item', '2026'], ['Rent', '900']]) === JSON.stringify([['Item', '2026'], ['Rent', 900]]) && all([], [['Rent', '2000'], ['Food', '300']]) === JSON.stringify([['Rent', 2000], ['Food', 300]]), 'text to numbers: also without a list of headings')
  check(all(['Item', 'Stars', 'Top'], [['a', '5', '=IF(B2="5","top","")']]) === JSON.stringify([['a', '5', '=IF(B2="5","top","")']]), 'text to numbers: not where a formula wants the text')
  // What stays text gets no total from the app, and a sum over it is named.
  const added = (headers, rows) => S.settle([sheet('S', headers, rows)], 'all', 'with totals').added.join()
  check(added(['Item', 'Qty'], [['1001', '4'], ['1002', '7']]) === 'row 4, Total | =SUM(B2:B3)' && !added(['Name', 'Amount'], [['a', '1.250'], ['b', '3.400']]), 'text to numbers: a total only over numbers', [added(['Item', 'Qty'], [['1001', '4'], ['1002', '7']]), added(['Name', 'Amount'], [['a', '1.250'], ['b', '3.400']])])
  const texts = [sheet('S', ['Name', 'Amount'], [['a', '1.250'], ['b', '3.400'], ['Total', '=SUM(B2:B3)']])]
  check(/adds up numbers that are written as text and count as 0 \(B2, B3\)/.test(says(texts)) && !says(texts, true), 'text to numbers: a sum that would be 0 is named once', says(texts))
}

// Found by a second reader: what looked like a repair and changed honest work, or let lost work pass.
async function reader() {
  const at = (sheets, i = 1, ask = '', want = '') => S.settle(sheets, want, ask).sheets[i], last = (sheets, i, ...more) => at(sheets, i, ...more).rows.map((r) => r.at(-1)).join(' '), named = /looks for a word and names no column with the numbers/
  // A formula without its amounts: the only other column of numbers is not always the one that is meant.
  const over = (heads, rows, head, x) => [sheet('Data', heads, rows), sheet('Sum', [heads[0], head], [...new Set(rows.map((r) => r[0]))].map((k) => [k, x.replace('?', k)]))]
  for (const [what, b] of [
    ['an average score is no average of hours', over(['Student', 'Hours', 'Score'], [['Ana', 3, 90], ['Bo', 4, 60]], 'Average score', '=AVERAGEIF(Data!A:A,"?")')], ['an average age is no salary', over(['Dept', 'Age', 'Salary'], [['IT', 30, 5000], ['HR', 40, 4000]], 'Average age', '=AVERAGEIF(Data!A:A,"?")')],
    ['pieces are no revenue', over(['Product', 'Price', 'Qty'], [['Pen', 2, 30], ['Ink', 7, 5]], 'Revenue', '=SUMIF(Data!A:A,"?")')], ['prices of one piece are not added up', over(['Product', 'Unit price', 'Qty', 'Amount'], [['Pen', 2, 30, 60], ['Ink', 7, 5, 35]], 'Revenue', '=SUMIF(Data!B:B,"?")')],
    ['money is no count', over(['Category', 'Amount'], [['Food', 20], ['Rent', 900]], 'Number of entries', '=SUMIF(Data!A:A,"?")')], ['a part of a text', [sheet('Bank', ['Text', 'Category', 'Amount'], [['Uber trip', 'Travel', 12], ['Aldi', 'Food', 50]]), sheet('Sum', ['What', 'Total'], [['Food', '=SUMIF(Bank!C:C,"Food")'], ['Uber', '=SUMIF(Bank!C:C,"*uber*")']])]],
  ]) check(named.test(says(b)) && !/Data![A-D]:[A-D],"[^"]*",|\*uber\*",/.test(last(b)), '144: named and not guessed: ' + what, [last(b), says(b)])
  const rate = over(['Category', 'Rate', 'Pieces'], [['Food', 0.07, 3], ['Books', 0.05, 4]], 'Rate', '=SUMIF(Data!A:A,"?")'), plain = over(['Category', 'Amount'], [['Food', 20], ['Rent', 900]], 'Total', '=SUMIF(Data!A:A,"?")')
  check(/"Food",Data!B:B/.test(last(rate)) && /"Food",Data!B:B/.test(last(plain)), '144: still put right: the same heading, or only one column of amounts', [last(rate), last(plain)])
  for (const head of ['Year', 'ID', 'Day']) for (const k of ['A', 'B']) { const x = last([sheet('Data', [head, 'Category', 'Amount'], [[2025, 'Food', 20], [2026, 'Food', 25]]), sheet('Sum', ['Category', 'Total'], [['Food', `=SUMIF(Data!${k}:${k},"Food")`]])]); check(x === '=SUMIF(Data!B:B,"Food",Data!C:C)', '144: no sum of ' + head + ' in front of the table', x) }
  // "Rent" is a category, although most of the words are types.
  const types = [sheet('Bank', ['Type', 'Category', 'Amount'], [...Array(9).fill(['Income', 'Salary', 900]), ['Expense', 'Rent', 700], ['Expense', 'Food', 60]]), sheet('Sum', ['What', 'Total'], ['Income', 'Expense', 'Rent'].map((k) => [k, `=SUMIF(Bank!C:C,"${k}")`]))]
  check(last(types) === '=SUMIF(Bank!A:A,"Income",Bank!C:C) =SUMIF(Bank!A:A,"Expense",Bank!C:C) =SUMIF(Bank!C:C,"Rent")' && named.test(says(types)), '144: a word is not looked for in a column that does not hold it', last(types))
  const own = last([sheet('Log', ['Kind', 'Amount', '', 'Category', 'Total'], [['Rent', 900, '', 'Food', '=SUMIF(Log!B:B,D2)'], ['Food', 10, '', 'Rent', '=SUMIF(Log!B:B,D3)']])], 0)
  check(own === '=SUMIF(Log!A:A,D2,Log!B:B) =SUMIF(Log!A:A,D3,Log!B:B)', '144: the summary beside its data, with the name of its own sheet', own)
  // Text becomes a number only where it says one for sure.
  const column = (heads, ...values) => at([sheet('S', heads, values.map((v, i) => ['row ' + 'abc'[i], v]))], 0).rows.map((r) => r[1])
  for (const [heads, ...v] of [[['Produit', 'Prix au litre'], '1,659 €', '1,712 €'], [['Brett', 'Breite (m)'], '1,250', '2,400'], [['Produit', 'Poids (kg)'], '1,250', '900'], [['Tool', 'Release'], '1.9', '1.10']]) check(column(heads, ...v).join() === v.join() && column(heads, ...v).every((x) => typeof x === 'string'), 'text to numbers: stays ' + heads + ' ' + v, column(heads, ...v))
  check(JSON.stringify([column(['Item', 'Cost'], '1,250', '900'), column(['Artikel', 'Kurs ($)'], '$1,250.50', '$900'), column(['Item', 'Amount'], '12.5', '7.90')]) === '[[1250,900],[1250.5,900],[12.5,7.9]]', 'text to numbers: still numbers')
  // "101" is looked up in another table: both stay texts, or both become numbers.
  const rooms = (head) => S.settle([sheet('Rooms', [head, 'Price'], [['101', '80'], ['102', '95']]), sheet('Guests', ['Guest', 'Room', 'Price'], [['Ana', '101', '=VLOOKUP(B2,Rooms!A:B,2,FALSE)']])], '', '').sheets.map((s) => JSON.stringify(s.rows[0])).join()
  check(rooms('Room no.') === '["101",80],["Ana","101","=VLOOKUP(B2,Rooms!A:B,2,FALSE)"]' && rooms('Room') === '[101,80],["Ana",101,"=VLOOKUP(B2,Rooms!A:B,2,FALSE)"]', 'text to numbers: what a formula looks up keeps its kind', [rooms('Room no.'), rooms('Room')])
  const orders = S.settle([sheet('P', ['ID', 'Price'], [['1', '2.50'], ['2', '4']]), sheet('O', ['ID', 'Qty', 'Sum'], [['1', '2', '=B2*VLOOKUP(A2,P!A:B,2,FALSE)'], ['2', '1', '=B3*VLOOKUP(A3,P!A:B,2,FALSE)']])], '', '').sheets
  check(JSON.stringify([orders[0].rows[0], orders[1].rows[0].slice(0, 2)]) === '[["1",2.5],["1",2]]', 'text to numbers: amounts beside a code that is looked up are numbers', orders)
  for (const [x, kind] of [['=IF(A2=B2,"same","other")', 'string'], ['=A2&B2', 'number']]) { const [r] = at([sheet('S', ['Order', 'Order no.', 'Same'], [['1001', '1001', x]])], 0).rows; check(typeof r[0] === kind, 'text to numbers: compared cells ' + x, r) }
  const look = at([sheet('S', ['Item', 'Price'], [['Pen', '$900'], ['Ink', '$12.50'], ['Total', '=SUM(B2:B3)']])], 0).looks.B4
  check(look === '"$"#,##0.00', 'text to numbers: a total shows the cents of all amounts above it', look)
  const quoted = S.settle([sheet('S', ['Item', 'Amount', 'Note'], [['a', 5, "=IF(B2>0,'Done! Great','No')"]])], '', '').sheets[0].rows[0][2]
  check(quoted === '=IF(B2>0,"Done! Great","No")', '153: a sentence with ! in single quotes is still put right', quoted)
  // Tables inside a table.
  const H = ['Item', 'Cost'], month = (n, food, ...more) => sheet(n, H, [['Rent', 900], ['Food', food], ...more]), shape = /^On the sheet "Year" a list or an object stands/
  for (const [what, rows] of [['months', [month('January', 300), month('February', 350)]], ['their totals', [month('January', 300, ['Total', '=SUM(B2:B3)']), month('February', 350, ['Total', '=SUM(B2:B3)'])]], ['one beside rows', [month('January', 300), ['February', 1250]]], ['formulas of their own rows', [sheet('Rent', H, [['Rent', '=900+B2']]), sheet('Food', H, [['Food', '=300+B2']])]]])
    check(shape.test(says([sheet('Year', H, rows)])), '144: names of inner tables do not get lost: ' + what, says([sheet('Year', H, rows)]))
  const twice = (...x) => S.settle([sheet('Data', H, [H, ['a', 1], ['b', 2], ...x]), sheet('Sum', ['What', 'Value'], [['a', '=Data!B3']])], '', '').sheets[0].rows.length
  check(twice() === 3 && twice(['Mean', '=AVERAGE(B3:B4)']) === 4 && twice(['Total', '=SUM(B2:B3)']) === 3, '144: a second heading stays where formulas of any sheet count it', [twice(), twice(['Mean', '=AVERAGE(B3:B4)']), twice(['Total', '=SUM(B2:B3)'])])
  // Empty cells that wait for the person, and amounts that were lost.
  const heads = ['Category', 'Budget', 'Actual', 'Difference'], ends = ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=SUM(D2:D3)'], empty = sheet('B', heads, [['Rent', '', '', ''], ['Food', '', '', ''], ends]), gap = /adds up only empty cells/
  for (const ask of ['clean this bank export into a real monthly budget spreadsheet with totals: bank_export.csv', 'mach aus umsaetze.csv ein Monatsbudget', 'a budget with an income of 3200', 'make a spreadsheet of my costs with totals']) check(gap.test(S.broken([empty], '', ask)), '148: the amounts are known: ' + ask)
  for (const ask of ['', 'make me a monthly personal budget excel sheet', 'mach mir ein Monatsbudget in Excel', 'make a budget spreadsheet with formulas and charts', 'a budget for 3 cats']) check(!S.broken([empty], '', ask), '148: a table to fill in: ' + ask, S.broken([empty], '', ask))
  const worked = S.settle([sheet('B', heads, [['Rent', 900, 950, ''], ['Food', 300, 280, ''], ends])], '', '').sheets[0].rows.map((r) => r[3]).join()
  check(worked === '=B2-C2,=B3-C3,=SUM(D2:D3)', '148: a difference that nobody worked out is worked out here', worked)
  for (const [what, b] of [['amounts with a unit', sheet('B', ['Item', 'Cost'], [['Rent', '900 EUR'], ['Food', '300 EUR'], ['Total', '=SUM(B2:B3)']])]]) check(gap.test(says([b])), '148: still named: ' + what, says([b]))
  // The total of the first block is new, and the formula over the whole column means both blocks.
  const blocks = last([sheet('Data', ['Item', 'Jan', 'Feb'], [['a', 1, 40], ['b', 2, 60], ['Total', '=SUM(B2:B3)', ''], ['', '', ''], ['c', 5, 3], ['d', 6, 4]]), sheet('Sum', ['What', 'Value'], [['Feb', '=SUM(Data!C:C)']])], 1, 'with totals', 'all')
  check(blocks === '=SUM(Data!C:C)', '153: a range does not lose the block below a new total', blocks)
  // The same in finished files, and rows that come in a second call.
  const { defects } = app('defects.cjs'), { docAnalytics } = app('pro-workbench.cjs'), send = (rows) => docAnalytics({ action: 'build_spreadsheet', outputPath: 'later.xlsx', sheets: [sheet('S', ['Item', 'Cost', 'Sum'], rows)] }, dir)
  py('import openpyxl\nw=openpyxl.Workbook();s=w.active\nfor r in [["Product","Revenue"],["Pen",None],["Ink",None],["Total","=SUM(B2:B3)"]]: s.append(r)\nw.save("lost.xlsx")')
  const seen = (asked) => gap.test(defects(path.join(dir, 'lost.xlsx'), { asked, about: asked }).join())
  check(seen('turn sales.csv into an excel file with totals') && !seen('make me a monthly budget spreadsheet') && !seen(''), '148: a script lost every amount of the source')
  await send([['Rent', '$900.50', ''], ['Food', '$300', '']]); await send([['Fun', '$80', ''], ['Gas', '$1,250', '=SUM(B2:B5)']])
  const money = py('import openpyxl\nprint([c.number_format for c in openpyxl.load_workbook("later.xlsx").active["B"]][1:])').trim()
  check(money === `['"$"#,##0.00', '"$"#,##0', '"$"#,##0', '"$"#,##0']`, 'text to numbers: rows of a second call keep their look', money)
}

// The calls that the model really sent, up to the finished file.
async function built() {
  const { docAnalytics } = app('pro-workbench.cjs'), { grids, defects } = app('defects.cjs'), kinds = ['Income', 'Housing', 'Food']
  const nested = kinds.map((k) => sheet(k, ['Category', 'Total'], [[k, `=SUMIF('Monthly Budget'!C:C, '${k}')`]]))
  const made = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'nested.xlsx', sheets: [sheet('Monthly Budget', ['Date', 'Description', 'Category', 'Amount'], bank.map((r) => [...r.slice(0, 3), String(r[3])])), sheet('Totals', ['Category', 'Total'], [...nested, ['Net Total', "=SUM('Monthly Budget'!D:D)"]])] }, dir, undefined, { totals: 'all', ask: 'a real monthly budget with totals' })
  const values = made.created ? grids(made.created).map((g) => [...g.rows.values()].map((r) => [...r.values()].at(-1).v).join()) : made
  check(values[0] === 'Amount,4200,-1650,-280,-145,800,2925' && values[1] === 'Total,5000,-1795,-280,2925' && !defects(made.created).length, '153: the first call gives the right workbook', [values, made.corrected])
  const money = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'money.xlsx', sheets: [sheet('S', ['Item', 'Code', 'Price'], [['Pen', '0012', '$1,250,000.00'], ['Ink', '4711', '$900'], ['Total', '', '=SUM(C2:C3)']])] }, dir)
  const cells = JSON.parse(py('import openpyxl,json\ns=openpyxl.load_workbook("money.xlsx",data_only=True).active\nprint(json.dumps([[[c.value,c.number_format] for c in r[1:]] for r in s.iter_rows(min_row=2)]+[s.column_dimensions["C"].width]))'))
  check(JSON.stringify(cells.slice(0, 3)) === JSON.stringify([[['0012', 'General'], [1250000, '"$"#,##0.00']], [['4711', 'General'], [900, '"$"#,##0']], [[null, 'General'], [1250900, '"$"#,##0.00']]]) && cells[3] > 13, 'text to numbers: money looks the same in the file, and its total too', [cells, money.error])
  const open = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'blank.xlsx', sheets: [sheet('B', ['Category', 'Budgeted Amount', 'Actual Spending'], [['Housing', '', ''], ['Food', '', ''], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)']])] }, dir)
  check(/row 4: Total \| 0 \(=SUM\(B2:B3\)\) \| 0 \(=SUM\(C2:C3\)\)/.test(open.nowHolds) && !defects(open.created, { asked: 'can you make me a budgeting spreedsheet', fresh: true }).length, '148: the finished empty budget has its totals, and the check at the end has nothing against it', [open.nowHolds, defects(open.created, { asked: 'can you make me a budgeting spreedsheet', fresh: true })])
  py('import openpyxl\nw=openpyxl.Workbook();d=w.active;d.title="Data"\nfor r in [["Kind","Amount"],["Income",100],["Rent",40],["Income",50]]: d.append(r)\ns=w.create_sheet("Sum")\nfor r in [["Kind","Total"],["Income","=SUMIF(Data!B:B,\\"Income\\")"],["Rent","=SUMIF(Data!B:B,A3)"]]: s.append(r)\nw.save("script.xlsx")')
  const named = defects(path.join(dir, 'script.xlsx')).join()
  check(/has 2 cells where the formula looks for a word and names no column with the numbers.*The right formulas are: B2 on the sheet "Sum" =SUMIF\(Data!A:A,"Income",Data!B:B\), B3 on the sheet "Sum" =SUMIF\(Data!A:A,A3,Data!B:B\)/.test(named), '144: the same in a file that a script wrote', named)
  const odd = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'odd.xlsx', sheets: [sheet('S', ['a', 'b'], [['x', [1, 2]]])] }, dir)
  check(/^Nothing was written\. On the sheet "S" a list or an object stands/.test(odd.error) && !fs.existsSync(path.join(dir, 'odd.xlsx')), '144: the tool says it too, and writes nothing', odd)
}

function gate() {
  // 134: the first warning is no pass for the next wrong formula.
  const access = app('file-access.cjs'), wish = app('wish.cjs'), ask = 'make me a monthly personal budget excel sheet'
  const send = (file, rows, id = 'chat1') => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: { action: 'build_spreadsheet', outputPath: file, sheets: [sheet('Income', ['Category', 'Amount'], rows)] }, agent: { session: { id, header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  wish.save(home, 'chat1', ask)
  const tries = ['=SUM(B2:B3)', '=SUM(B2:B9)', '=SUM(B2:B9)', '=B2+B3', "=SUMIF(A:A,'x',B:B)"].map((f) => send('budget.xlsx', [['Salary', f], ['Freelance', 100]]))
  // Told twice, the model does not know better. The file is made then, and this one cell stays empty in it.
  check(tries.slice(0, 2).every((r) => r.kind === 'deny' && /itself/.test(r.reason)), '134: a formula that counts itself is turned down', tries)
  check(/A cell that the person fills in later gets "" and no formula/.test(tries[1].reason), '134: and the way out is named', tries[1])
  check(send('budget.xlsx', [['Salary', ''], ['Freelance', ''], ['Total', '=SUM(B2:B3)']]).kind === 'allow', '134: an empty budget with its total goes through')
  // Cells that are only still empty are named once for every request.
  const open = () => send('plan.xlsx', [['Salary', 2000], ['Left', '=B2-E4']])
  const [first, second] = [open(), open()]
  check(first.kind === 'deny' && /holds no number \(E4\).*send the same call once more/.test(first.reason) && second.kind === 'allow', '134: an empty cell is named once', [first, second])
  wish.save(home, 'chat1', 'now with my savings')
  check(open().kind === 'deny' && open().kind === 'allow', '134: and once more for the next request')
}

// What both parts that run scripts share.
function scripts() {
  const local = app('local-tools.cjs'), wish = app('wish.cjs'), run = (code) => local.runPython({ code, root: dir, cwd: dir, chat: 'c1' })
  return { run, wish, change: async (code) => ((await run(code)).fileChanges || []).join('; '), next2: async (ask) => { wish.save(home, 'c1', ask); await new Promise((r) => setTimeout(r, 30)) } }
}

async function saves() {
  // 134: a save that fails halfway leaves one error, the real one.
  const local = app('local-tools.cjs'), { reason } = app('claims.cjs'), { repeats } = app('file-feedback.cjs'), run = (code) => local.runPython({ code, root: dir, cwd: dir, chat: 'c1' })
  const wide = (more) => `import openpyxl\nw = openpyxl.load_workbook("wide.xlsx"); s = w.active\ns.column_dimensions["A"] = 30\nw.save("wide.xlsx")\nprint(${more})`
  const steps = []
  await run('import openpyxl\nw = openpyxl.Workbook(); w.active.append(["Category", "Amount"]); w.save("wide.xlsx")')
  for (const n of [1, 2]) { const r = await run(wide(n)); steps.push({ role: 'assistant', tool_calls: [{ id: 'p' + n, function: { name: 'run_python', arguments: JSON.stringify({ code: wide(n) }) } }] }, { role: 'tool', tool_call_id: 'p' + n, content: JSON.stringify(r) }) }
  check(/^AttributeError: 'int' object has no attribute 'reindex'/.test(reason(steps[1].content)) && !/WinError 32|_openpyxl_shutdown/.test(steps[1].content), '134: the error of the script is the last one', reason(steps[1].content))
  check([...repeats(steps).values()].some((x) => /the same error as before \(2 times now\)/.test(x)), '134: so the second time is noticed', [...repeats(steps).values()])
  // 148: a sheet with another name is not lost, and neither is a copy that was put back.
  const make = `import openpyxl
w = openpyxl.Workbook(); s = w.active; s.title = "Budget Overview"
for r in [["Category","Income","Expense","Balance"],["Housing",0,1200,"=B2-C2"],["Food",0,300,"=B3-C3"]]: s.append(r)
t = w.create_sheet("Monthly Summary"); t.append(["Month","Total"]); t.append(["January","=SUM('Budget Overview'!C2:C3)"]); w.save("budget.xlsx")`
  const change = async (code) => ((await run(code)).fileChanges || []).join('; '), copyOf = (said) => /copyfile\(r'([^']+)'/.exec(said)?.[1] || ''
  await run(make)
  const start = Date.now(), renamed = await change('import openpyxl\nw = openpyxl.load_workbook("budget.xlsx")\nfor s in w.worksheets: s.title += " - Budget"\nw.save("budget.xlsx")')
  check(/Budget Overview is now called Budget Overview - Budget/.test(renamed) && !/LOST/.test(renamed), '148: a new name is told as one', renamed)
  const fixed = '(["What","Cost"],["Rent",900],["Phone",30],["Power",80])'
  await run(`import openpyxl\nw = openpyxl.Workbook(); w.remove(w.active)\nfor n in ("January", "February"):\n    s = w.create_sheet(n)\n    for r in ${fixed}: s.append(r)\nw.save("costs.xlsx")`)
  const swapped = await change(`import openpyxl\nw = openpyxl.load_workbook("costs.xlsx"); del w["January"]\ns = w.create_sheet("March")\nfor r in ${fixed}: s.append(r)\nw.save("costs.xlsx")`)
  check(/LOST the sheet January/.test(swapped), '148: a deleted sheet is no new name, also when others look alike', swapped)
  const { defects } = app('defects.cjs'), file = path.join(dir, 'budget.xlsx'), kept = local.keptBefore(file, start), look = () => defects(file, { twin: kept, asked: 'make it look better with proper currency formatting' }).join('; ')
  // Since PR 431 the new name goes into the formulas, as in Excel. A formula that is written with the old name after that is still told.
  check(kept && !/lost the sheet|which is not there/.test(look()), '148: the formulas follow the new name, so the check has nothing against it', look())
  await run(`import openpyxl\nw = openpyxl.load_workbook("budget.xlsx"); w.worksheets[1]["B2"] = "=SUM('Budget Overview'!C2:C3)"; w.save("budget.xlsx")`)
  check(!/lost the sheet/.test(look()) && /names the sheet "Budget Overview", which is not there/.test(look()), '148: the check names only the formula that still looks for the old name', look())
  await run(make)
  const spoil = 'import pandas as pd\npd.read_excel("budget.xlsx").to_excel("budget.xlsx", index=False)', lost = await change(spoil), good = copyOf(lost)
  check(/LOST the sheet Budget Overview, Monthly Summary and 3 of its 3 formulas/.test(lost) && fs.existsSync(good), '148: what is really gone is still named', lost)
  check(/lost the sheet Budget Overview, Monthly Summary/.test(look()), '148: also by the check', look())
  const back = await change(`import shutil\nshutil.copyfile(r"${good}", "budget.xlsx")`)
  check(/^changed budget\.xlsx/.test(back) && !/LOST/.test(back), '148: the copy that was put back lost nothing', back)
  await run(spoil)
  const again = await change(`import shutil, openpyxl\nshutil.copy2(r"${good}", "budget.xlsx")\nw = openpyxl.load_workbook("budget.xlsx"); w.worksheets[0]["B2"] = 50; w.save("budget.xlsx")`)
  check(/50/.test(again) && !/LOST/.test(again), '148: also when the script goes on from it', again)
  const worse = await change(`import openpyxl\nw = openpyxl.load_workbook(open(r"${good}", "rb")); del w["Monthly Summary"]; w.save("budget.xlsx")`)
  check(/LOST the sheet Monthly Summary/.test(worse) && copyOf(worse).toLowerCase() === good.toLowerCase(), '148: a sheet that gets lost on the way is named, with the good copy', worse)
  // A library that writes the file anew loses the look, also when all values are there.
  await run('import openpyxl\nfrom openpyxl.styles import Font, PatternFill\nw = openpyxl.Workbook(); s = w.active; s.title = "Prices"\nfor r in [["Item","Price"],["Pen",2],["Ink",7]]: s.append(r)\nfor i, c in enumerate(s[1] + s[2] + s[3]): c.font = Font(bold=True, size=9 + i); c.fill = PatternFill("solid", fgColor="FFFF0" + str(i))\nw.save("look.xlsx")')
  const anew = (name) => `import pandas as pd\npd.read_excel("look.xlsx").to_excel("look.xlsx", index=False${name})`
  for (const name of ['', ', sheet_name="Price list"']) { const said = await change(anew(name)); check(/LOST the sheet Prices/.test(said), '148: a workbook that was written anew is still named', said); await run(`import shutil\nshutil.copyfile(r"${copyOf(said)}", "look.xlsx")`) }
  py('import openpyxl\nw = openpyxl.Workbook(); w.active.title = "Other"; w.active.append(["Something", "else"]); w.create_sheet("Two").append([1]); w.save("budget.xlsx")')
  check(/taken the place of another workbook/.test(look()) && !/is now called/.test(look()), '148: two sheets with other content are no new names', look())
  // A new workbook under the name of an older one: the person keeps both, and no hint leads back to where the model came from.
  const fresh = (name, sheets) => `import openpyxl\nw = openpyxl.Workbook(); w.remove(w.active)\nfor n, rows in ${JSON.stringify(sheets)}:\n    s = w.create_sheet(n)\n    for r in rows: s.append(r)\nw.save("${name}")`
  const theirs = [['Budget', [['Category', 'Amount'], ['Rent', 900], ['Food', 300], ['Total', '=SUM(B2:B3)']]]], anew2 = [['Transactions', [['Date', 'Text', 'Paid'], ['2026-11-02', 'Shop', -40], ['2026-11-03', 'Salary', 2500]]], ['Monthly Summary', [['Month', 'Sum'], ['2026-11', '=SUM(Transactions!C2:C3)']]]]
  const names = (f) => `['${app('defects.cjs').book(path.join(dir, f)).sheets.join("', '")}']`, wish = app('wish.cjs')
  fs.mkdirSync(path.join(dir, 'home budget'), { recursive: true })
  for (const f of ['monthly.xlsx', 'home budget/monthly.xlsx']) {
    await run(fresh(f, theirs))
    const over = await change(fresh(f, anew2)), both = /import shutil; .+?\.bak', r'[^']+'\)/.exec(over)?.[0] || ''
    check(/LOST the sheet Budget: another workbook had this name/.test(over) && !/_old/.test(over) && /monthly_2\.xlsx/.test(both), '148: a new workbook under an old name leaves the person both', over)
    const back = await change(`import shutil\nshutil.copyfile(r"${/[A-Z]:[^']+\.bak/i.exec(over)?.[0]}", "${f}")`)
    check(/Budget/.test(back) && !/\.bak|LOST/.test(back), '148: the older one that was put back names no other copy, so nothing goes in circles', back)
    await run(fresh(f, anew2))
    const kept = await change(both)
    check(!/LOST|older than/.test(kept) && names(f) === "['Budget']" && names(f.replace('.xlsx', '_2.xlsx')) === "['Transactions', 'Monthly Summary']", '148: the line that is given really keeps both', kept)
  }
  wish.save(home, 'c1', 'make me a budget from the bank export')
  await run(fresh('draft.xlsx', theirs))
  const draft = await change(fresh('draft.xlsx', anew2))
  check(/^changed draft\.xlsx/.test(draft) && !/LOST/.test(draft), '148: a draft of the same job may be made anew', draft)
  // The check at the end says the same as the step before it.
  const { twin } = app('defects.cjs'), ends = async (f, sheets, before) => {
    if (before) await run(fresh(f, theirs))
    await new Promise((r) => setTimeout(r, 30))
    const at = Date.now(), file = path.join(dir, f)
    if (!before) await run(fresh(f, theirs))
    await run(fresh(f, sheets))
    return defects(file, { twin: twin(file, '', dir, at), asked: 'make me a budget from the bank export' }).join('; ')
  }
  const old = await ends('bank.xlsx', anew2, true), mine = await ends('mine.xlsx', anew2, false), changed = await ends('same.xlsx', [['Costs', [['Category', 'Amount'], ['Rent', 900], ['Food', 300], ['Total', 1200]]]], true)
  check(/has taken the place of another workbook that had this name before the request\. Keep both with run_python/.test(old) && /bank_2\.xlsx/.test(old), '148: the check at the end keeps both workbooks, too', old)
  check(!/lost the sheet|original has/.test(mine), '153: and it measures no draft of the same job by the draft before it', mine)
  check(/has no formulas, the original has 1\. Before this job it was complete/.test(changed), '148: a workbook that was written anew with the same content is still put back', changed)
  // The new one may have the same sheet name, too. The columns and the numbers say that it is another one.
  const full = [['Budget', [['Category', 'Planned', 'Actual', 'Difference'], ['Salary', 4000, 4000, '=C2-B2'], ['Rent', -1600, -1650, '=C3-B3'], ['Groceries', -350, -312.4, '=C4-B4'], ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)']]]], from = [['Budget', [['Category', 'Transactions', 'Total'], ['Food', 1, -280], ['Housing', 1, -1650], ['Income', 2, 5000], ['', '', '=SUM(C2:C4)']]]]
  const redo = async (f, ask, sheets) => {
    await run(fresh(f, full)); wish.save(home, 'c1', ask); await new Promise((r) => setTimeout(r, 30))
    const at = Date.now(), said = await change(fresh(f, sheets)), file = path.join(dir, f)
    return { said, end: () => defects(file, { twin: twin(file, '', dir, at), asked: ask }).join('; ') }
  }
  const redoOver = async (f, ask, code) => { wish.save(home, 'c1', ask); await new Promise((r) => setTimeout(r, 30)); const at = Date.now(), said = await change(code), file = path.join(dir, f); return { said, end: defects(file, { twin: twin(file, '', dir, at), asked: ask }).join('; ') } }
  const same = await redo('month.xlsx', 'clean this bank export into a real monthly budget spreadsheet with totals: bank_export.csv', from)
  // The app itself keeps the file of the person. Told so, the model wrote over it fifteen times.
  const cells = (f) => JSON.stringify([...app('defects.cjs').grids(path.join(dir, f))[0].rows.values()].map((r) => [...r.values()].map((c) => (c.f ? '=' + c.x : c.v))))
  const theirOwn = cells('month.xlsx'), itsNew = cells('month_2.xlsx')
  check(/created month_2\.xlsx/.test(same.said) && /kept month\.xlsx as it was, because it was there before the request\. The new workbook is month_2\.xlsx/.test(same.said) && /Groceries/.test(theirOwn) && /Housing/.test(itsNew) && !/taken the place|original has|lost the sheet/.test(same.end()), '148: another workbook with the same sheet name', [same.said, theirOwn, itsNew, same.end()])
  const once = await change(fresh('month.xlsx', from.map(([n, rows]) => [n, rows.map((r) => (r[0] === 'Food' ? ['Food', 1, -281] : r))])))
  check(/created month_2\.xlsx|changed month_2\.xlsx/.test(once) && cells('month.xlsx') === theirOwn && /-281/.test(cells('month_2.xlsx')) && !fs.existsSync(path.join(dir, 'month_3.xlsx')), '148: also when it is written over again, and the newer draft takes the place of the first', [once, cells('month_2.xlsx')])
  // Once put back, it is not changed any more in this job, also when a script opens it first. Edits go to the new one.
  const emptied = await change('import openpyxl\nw = openpyxl.load_workbook("month.xlsx")\nfor s in w.worksheets: s.delete_rows(1, 99)\nw.save("month.xlsx")')
  check(/kept month\.xlsx as it was/.test(emptied) && cells('month.xlsx') === theirOwn && /-281/.test(cells('month_2.xlsx')), '148: neither is it emptied by a script that opens it', [emptied, cells('month_2.xlsx')])
  const gate = (f) => app('file-access.cjs').gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'edit', arguments: { file_path: path.join(dir, f), old_string: 'Food', new_string: 'Meals' }, agent: { session: { id: 'c1', header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  check(/is the workbook from before the request.*Your own workbook is month_2\.xlsx/.test(gate('month.xlsx').reason) && !/from before the request/.test(gate('month_2.xlsx').reason || ''), '148: an edit is sent to the new one', [gate('month.xlsx'), gate('month_2.xlsx')])
  await run('import shutil; shutil.copyfile("month_2.xlsx", "month.xlsx")')
  check(cells('month.xlsx') === theirOwn, '148: and when the new one is copied over it', cells('month.xlsx'))
  const named = await redo('plan26.xlsx', 'make plan26.xlsx from the bank export', from)
  check(/another workbook named plan26\.xlsx stood here before the request/.test(named.said) && /plan26_old\.xlsx/.test(named.said) && /plan26_old\.xlsx/.test(named.end()), '148: a name that the request gives stays with the new one', [named.said, named.end()])
  await run(/import shutil; shutil\.copyfile\(r'[^']+', r'plan26_old\.xlsx'\)/.exec(named.said)[0])
  check(!/taken the place|original has|lost/.test(named.end()) && names('plan26_old.xlsx') === "['Budget']", '148: and nothing is said once the older one lies beside it', named.end())
  // The same workbook with the numbers of the next month, and one with other words and the same numbers.
  const next = await redo('update.xlsx', 'update my budget with the numbers of November', full.map(([n, rows]) => [n, rows.map((r, i) => (i && i < 4 ? [r[0], r[1] + 17, r[2] - 23, r[3]] : r))]))
  check(!/another workbook|LOST|OVERWRITTEN/.test(next.said) && !/taken the place|original has/.test(next.end()), '148: new numbers in the old workbook are no other workbook', [next.said, next.end()])
  const german = await redo('prices.xlsx', 'translate my budget into German', full.map(([n, rows]) => [n, rows.map((r, i) => (i ? [{ Salary: 'Gehalt', Rent: 'Miete', Groceries: 'Essen', Total: 'Summe' }[r[0]], ...r.slice(1)] : ['Kategorie', 'Geplant', 'Ist', 'Unterschied']))]))
  check(!/LOST|OVERWRITTEN/.test(german.said), '148: neither is a translation', german.said)
  // The same headings are no proof: "Category, Amount" stands above every other budget.
  const plain = [['Budget', [['Category', 'Amount'], ['Rent', 900], ['Food', 300], ['Fun', 120]]]], foreign = (name) => [[name, [['Category', 'Amount'], ['Housing', 1650], ['Groceries', 280], ['Income', 5000]]]]
  for (const [f, name] of [['heads.xlsx', 'Monthly Summary'], ['words.xlsx', 'Budget']]) {
    await run(fresh(f, plain)); wish.save(home, 'c1', 'make me a budget from the bank export for ' + name); await new Promise((r) => setTimeout(r, 30))
    const at = Date.now(), said = await change(fresh(f, foreign(name))), end = defects(path.join(dir, f), { twin: twin(path.join(dir, f), '', dir, at), asked: 'make me a budget' }).join('; ')
    check(new RegExp(`kept ${f.replace('.', '\\.')} as it was`).test(said) && !/do not go on with it/.test(said) && !end.includes('another workbook'), '148: another budget with the same headings, sheet ' + name, [said, end])
  }
  // A script that read the workbook before it wrote it has changed it, also when hardly a cell is as it was.
  await run(fresh('clients.xlsx', [['Clients', [['cust_name', 'order date', 'AMOUNT '], [' anna SMITH', '03/15/2026', '$1,250.00'], ['ben jones ', '03/16/2026', '$90.50']]]]))
  const cleaned = await redoOver('clients.xlsx', 'clean up my client list', 'import openpyxl\nw = openpyxl.load_workbook("clients.xlsx"); s = w.active\nfor c, h in zip(s[1], ["Client", "Date", "Amount"]): c.value = h\nfor a, b, c in s.iter_rows(min_row=2): a.value = a.value.strip().title(); b.value = b.value[6:] + "-" + b.value[:2]; c.value = float(str(c.value).replace("$", "").replace(",", ""))\nw.save("clients.xlsx")')
  check(/^changed clients\.xlsx/.test(cleaned.said) && !/another workbook|OVERWRITTEN|LOST/.test(cleaned.said) && !cleaned.end, '148: a workbook that was cleaned up is still the same one', cleaned)
  await run(fresh('euros.xlsx', full))
  const euros = await redoOver('euros.xlsx', 'put my budget into German and into euros', 'import openpyxl\nw = openpyxl.load_workbook("euros.xlsx")\nfor row in w.active.iter_rows():\n    for c in row:\n        c.value = round(c.value * 0.92, 2) if isinstance(c.value, (int, float)) else c.value if c.value[0] == "=" else c.value[::-1]\nw.save("euros.xlsx")')
  check(/If the request wants it changed like that, go on/.test(euros.said) && !/another workbook|OVERWRITTEN|LOST/.test(euros.said) && !euros.end, '148: and where hardly anything is left, the model is only asked whether that is the wish', euros)
  // No hint may cost another file: "_old" is taken, one of the same name lies above the folder, and a name has an apostrophe.
  py([fresh('trip.xlsx', full), fresh('trip_old.xlsx', plain), fresh('home budget/costs.xlsx', full), fresh("Anna's costs.xlsx", full), fresh('moved.xlsx', full), fresh('second.xlsx', full), fresh('fill.xlsx', [['Budget', [['Category', 'Amount', 'Notes'], ['Rent'], ['Food'], ['Fun']]]])].join('\n'))
  const trip = await redoOver('trip.xlsx', 'make trip.xlsx from the bank export', fresh('trip.xlsx', from))
  check(/trip_old_2\.xlsx/.test(trip.said) && /trip_old_2\.xlsx/.test(trip.end), '148: the "_old" of the person is not written over, and the check still speaks', trip)
  const below = await redoOver('home budget/costs.xlsx', 'make me a budget', fresh('home budget/tmp.xlsx', from) + '\nimport os\nos.replace("home budget/tmp.xlsx", "home budget/costs.xlsx")'), above = names('costs.xlsx')
  check(/Then name/.test(below.end), "148: moved over the older one", below)
  await run(/import shutil; .+?(?=\. Then name)/.exec(below.end)[0])
  check(names('costs.xlsx') === above && names('home budget/costs_2.xlsx') === "['Budget']", '148: the hint means the file in its folder and not one of the same name above it', [below.end, names('costs.xlsx')])
  const anna = await redoOver("Anna's costs.xlsx", 'make me a budget of the costs', fresh("Anna's costs.xlsx", from))
  check(/kept Anna's costs\.xlsx as it was/.test(anna.said) && names("Anna's costs_2.xlsx") === "['Budget']", '148: a name with an apostrophe', anna.said)
  // Another file that is moved over the workbook of the person has a new date, and a second draft is no workbook of the person.
  const moved = await redoOver('moved.xlsx', 'make me one more budget', fresh('next.xlsx', from) + '\nimport os\nos.replace("next.xlsx", "moved.xlsx")')
  check(/Keep both/.test(moved.end), '148: a workbook that another file was moved over', moved)
  await redoOver('second.xlsx', 'make me a second budget', fresh('second.xlsx', anew2))
  const second = await change(fresh('second.xlsx', [anew2[0], ['Monthly Summary', [['Month', 'Sum'], ['2026-11', 2460]]]]))
  check(/kept second\.xlsx as it was/.test(second) && names('second.xlsx') === "['Budget']" && names('second_2.xlsx') === "['Transactions', 'Monthly Summary']", '148: a second draft leaves the workbook of the person alone, too', second)
  check(names('second.xlsx') === "['Budget']" && names('second_2.xlsx') === "['Transactions', 'Monthly Summary']", '148: so the person has both', [names('second.xlsx'), names('second_2.xlsx')])
  const { next2 } = scripts()
  // One script takes the older file away, and the next one makes a new one under its name.
  py([fresh('gone.xlsx', full), fresh('swap.xlsx', full), fresh('dust.xlsx', full)].join('\n'))
  await next2('clean this bank export into a real budget with totals: bank_export.csv')
  const alone = await change('import os\nos.remove("gone.xlsx")'), after = await change(fresh('gone.xlsx', from))
  check(/^deleted gone\.xlsx/.test(alone) && /kept gone\.xlsx as it was.*The new workbook is gone_2\.xlsx/.test(after) && /Groceries/.test(cells('gone.xlsx')) && /Housing/.test(cells('gone_2.xlsx')), '148: taken away first and made anew after that', [alone, after])
  const again2 = await change('import os\nos.remove("gone.xlsx")')
  check(/kept gone\.xlsx as it was/.test(again2) && /Groceries/.test(cells('gone.xlsx')) && /Housing/.test(cells('gone_2.xlsx')), '148: and once put back, it is not taken away any more', again2)
  py(fresh('rows.xlsx', full))
  await next2('remove the duplicates from bank_export.csv and make a budget')
  await change('import os\nos.remove("rows.xlsx")')
  check(/kept rows\.xlsx as it was/.test(await change(fresh('rows.xlsx', from))) && /Groceries/.test(cells('rows.xlsx')), '148: rows that shall go are no wish to lose the file')
  await next2('delete swap.xlsx and make a new budget under that name')
  await change('import os\nos.remove("swap.xlsx")'); const swapped2 = await change(fresh('swap.xlsx', from))
  check(/^created swap\.xlsx/.test(swapped2) && !fs.existsSync(path.join(dir, 'swap_2.xlsx')), '148: a file that shall go is gone', swapped2)
  await next2('make me a list of my files')
  check(/^deleted dust\.xlsx/.test(await change('import os\nos.remove("dust.xlsx")')) && !fs.existsSync(path.join(dir, 'dust.xlsx')), '148: only its name is protected here, the way back for a deleted file is undo')
  // 148: a heading "Total" and a last row "TOTAL" are no line that was added twice. "Dana Ortiz" is.
  const said = app('as-asked.cjs'), rows2 = [['Budget', [['Name', 'Total'], ['Dana Ortiz', 5], ['Dana Ortiz', 5], ['TOTAL', 10]]]], job = Date.now()
  py(fresh('twice.xlsx', rows2))
  for (let i = 0; i < 2; i++) said.note(path.join(dir, 'twice.xlsx'), 'ws.append(["Name", "Total"])\nws.append(["Dana Ortiz", 5])', 'add Dana Ortiz and show a Total', job)
  check(/holds "Dana Ortiz" 2 times/.test(said.faults(path.join(dir, 'twice.xlsx')).join()) && !/holds "Total"/.test(said.faults(path.join(dir, 'twice.xlsx')).join()), '148: a word that stands in two places on purpose', said.faults(path.join(dir, 'twice.xlsx')))
  // 148: a budget to fill in has empty columns. Amounts that the request gave have to stand there.
  const bare = (asked) => defects(path.join(dir, 'fill.xlsx'), { asked, fresh: true, folder: dir }).join('; ')
  check(!/has nothing under/.test(bare('can you make me a budgeting spreedsheet')), '148: an empty budget may be empty', bare('can you make me a budgeting spreedsheet'))
  check(/has nothing under "Amount"/.test(bare('put my costs into a spreadsheet: rent 900, food 300, fun 120')), '148: given amounts are still missed', bare('put my costs into a spreadsheet: rent 900, food 300, fun 120'))
  // 153: the draft calculated wrongly, and the next script put the right numbers in. Nobody is sent back to the wrong one.
  await run(fresh('homes.xlsx', [['Homes', [['House', 'Price', 'Rent', 'Year'], ['Cedar', 420000, 3600, '=B2*12'], ['Elm', 380000, 3400, '=B3*12']]]]))
  const typed = await change(fresh('homes.xlsx', [['Homes', [['House', 'Price', 'Rent', 'Year'], ['Cedar', 420000, 3600, 43200], ['Elm', 380000, 3400, 40800]]]]))
  check(/gone since your own draft: 2 of its 2 formulas\. If the draft was wrong, stay with this file/.test(typed) && !/LOST|do not go on with it/.test(typed), '153: a better version of an own draft may stay', typed)
  await run(fresh('homes.xlsx', [['Homes', [['House', 'Rent', 'Year'], ['Cedar', 3600, '=B2*12'], ['Elm', 3400, '=B3*12']]]]))
  wish.save(home, 'c1', 'now add a column for the costs')
  await new Promise((r) => setTimeout(r, 30))
  const later = await change(fresh('homes.xlsx', [['Homes', [['House', 'Rent', 'Year'], ['Cedar', 3600, 43200], ['Elm', 3400, 40800]]]]))
  check(/LOST 2 of its 2 formulas\. The file on disk no longer has them/.test(later), '153: what stood there before the request is still kept with force', later)
  await run(fresh('grown.xlsx', theirs)); await run(fresh('grown.xlsx', [...theirs, anew2[0]]))
  wish.save(home, 'c1', 'take the transactions out again')
  await new Promise((r) => setTimeout(r, 30))
  const small = await change('import openpyxl\nw = openpyxl.load_workbook("grown.xlsx"); del w["Transactions"]; w.save("grown.xlsx")')
  const first = local.keptBefore(path.join(dir, 'grown.xlsx'), start), older = await change(`import shutil\nshutil.copyfile(r"${first}", "grown.xlsx")`)
  check(/LOST the sheet Transactions/.test(small), '148: a sheet that is taken out is still named', small)
  check(!/LOST/.test(older), '148: and going back is still no loss', older)
  // A script put blank rows between the rows of the person and then wrote over one of them. Nobody said so, and the next script hid it.
  {
    const plan = 'import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Budget"\nfor r in [["Item", "Plan", "Actual"], ["Rent", 1200, 1200], ["Food", 400, 455], ["Travel", 150, 90], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]]: s.append(r)\nw.save("rows.xlsx")', told = async (ask, code) => { py(plan); await new Promise((r) => setTimeout(r, 30)); app('wish.cjs').save(home, 'c1', ask); await new Promise((r) => setTimeout(r, 30)); return change(code) }
    const spread = 'import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); s = w["Budget"]\nfor r in range(6, 1, -1): s.insert_rows(r)\ns["A5"] = "Orders"; s["B5"] = ""; s["C5"] = 555.75\nw.save("rows.xlsx")', cell = (at, v) => `import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); w["Budget"]["${at}"] = ${v}; w.save("rows.xlsx")`
    const gap = await told('Update rows.xlsx: add a row Orders with 555.75', spread), later = await change(cell('E1', '"x"'))
    check(/the row Budget row 3: Food \| 400 \| 455 stood in the workbook before the request/.test(gap) && !/copyfile/.test(gap) && /row 3: Food/.test(later), 'a row that a script wrote over is named, also after the next script', [gap, later])
    const total = await told('Update rows.xlsx: add a row Orders with the total 555.75 and keep the rest as it is', 'import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); s = w["Budget"]\nfor c, v in enumerate(["Orders", "=SUM(Orders!B2:B5)", "=SUM(Orders!B2:B5)"], 1): s.cell(5, c, v)\nw.save("rows.xlsx")')
    check(/the row Budget row 5: Total \| =SUM\(B2:B4\) \| =SUM\(C2:C4\) stood in the workbook[^]*with the ranges that fit the rows/.test(total), 'the row of the total, too', total)
    for (const [ask, code] of [['Add a column and make Total the grand total in rows.xlsx', cell('A5', '"Grand total"')], ['Add a column Share to rows.xlsx and call the row Total "Sum of all"', cell('A5', '"Sum of all"')], ['Rename Food in rows.xlsx to Groceries', cell('A3', '"Groceries"')], ['Write the names in rows.xlsx in capitals', cell('A3', '"FOOD"')], ['Remove the smallest entry from rows.xlsx', 'import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); w["Budget"].delete_rows(4); w.save("rows.xlsx")'], ['Sort rows.xlsx', 'import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); s = w["Budget"]; s["A2"], s["A3"] = "Food", "Rent"; s["B2"], s["C2"], s["B3"], s["C3"] = 400, 455, 1200, 1200; w.save("rows.xlsx")']]) { const now = await told(ask, code); check(!/stood in the workbook/.test(now), 'nothing was lost here: ' + ask, now) }
    // A second script that spoils the draft of the first one takes nothing from the person, and the copy between them is no original.
    const put = (last) => `import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); s = w["More"] if "More" in w.sheetnames else w.create_sheet("More")\ns.delete_rows(1, 9)\nfor r in [["Order", "Amount"], [101, 20], [102, 30], ["Total", ${last}]]: s.append(r)\nw.save("rows.xlsx")`
    await told('Add a sheet More to rows.xlsx', put('"=SUM(B2:B3)"')); await new Promise((r) => setTimeout(r, 30))
    const typed = await change(put('50'))
    check(/gone since your own draft: 1 of its 3 formulas/.test(typed) && !/LOST/.test(typed), 'a draft of this job is no original of the person', typed)
    // Written anew with the same sheets and formulas: the note and the colors were gone, and nobody said so.
    py('import openpyxl\nfrom openpyxl.comments import Comment\nfrom openpyxl.styles import PatternFill\nw = openpyxl.Workbook(); s = w.active; s.title = "Budget"\nfor r in [["Item", "Plan"], ["Rent", 1200], ["Food", 400], ["Total", "=SUM(B2:B3)"]]: s.append(r)\ns["A1"].fill = PatternFill("solid", fgColor="FFCC00"); s["B3"].comment = Comment("More guests", "me"); w.save("look2.xlsx")')
    await new Promise((r) => setTimeout(r, 30)); app('wish.cjs').save(home, 'c1', 'Add ops.csv as a new sheet to look2.xlsx, with formulas for the totals'); await new Promise((r) => setTimeout(r, 30))
    const more = '\nt = w.create_sheet("Orders"); t.append(["Order", "Amount"]); t.append([101, 20]); t.append(["Total", "=SUM(B2:B2)"]); w.save("look2.xlsx")'
    const added = await change('import openpyxl\nw = openpyxl.load_workbook("look2.xlsx")' + more), anew3 = await change('import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Budget"\nfor r in [["Item", "Plan"], ["Rent", 1200], ["Food", 400], ["Total", "=SUM(B2:B3)"]]: s.append(r)' + more)
    check(!/LOST/.test(added) && /LOST 1 note and all its colors/.test(anew3), 'a workbook that was written anew has lost its notes and colors', [added, anew3])
    // Formulas on a new sheet do not make up for those of the person that are gone.
    await told('Add a sheet More to rows.xlsx', put('"=SUM(B2:B3)", "=B2", "=B3"')); await new Promise((r) => setTimeout(r, 30))
    const own = await change('import openpyxl\nw = openpyxl.load_workbook("rows.xlsx"); s = w["Budget"]; s["B5"], s["C5"] = 1750, 1745; w.save("rows.xlsx")')
    check(/LOST 2 of its 5 formulas/.test(own), 'formulas of the person that a second script typed over are still lost', own)
  }
}
// 375: "Write the results as values". The warning about the formulas of the draft sent the model back to them, again and again.
async function asValues() {
  const change = async (code) => ((await app('local-tools.cjs').runPython({ code, root: dir, cwd: dir, chat: 'c375' })).fileChanges || []).join('; ')
  const book = (own) => `import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Rates"\ns.append(["Day", "Rate", "Cross", "Check"])\nfor r in range(2, 6): s.append([r, r * 2, ${own}, f"=B{r}+1"])\nw.save("rates.xlsx")`
  const rates = async (ask, held, ...codes) => { py(book(held)); await new Promise((r) => setTimeout(r, 30)); app('wish.cjs').save(home, 'c375', ask); let last; for (const code of codes) { await new Promise((r) => setTimeout(r, 30)); last = await change(code) } return last }
  const fill = (at, v) => `import openpyxl\nw = openpyxl.load_workbook("rates.xlsx"); s = w["Rates"]\nfor r in range(2, 6): s[f"${at}{r}"] = ${v}\nw.save("rates.xlsx")`, flat = book('r / 2').replace('f"=B{r}+1"', 'r * 2 + 1')
  const made = fill('C', 'f"=1/B{r}"'), plain = fill('C', '1 / (r * 2)'), asked = 'How can I change the formula so that it goes on with each day? My formula is SUM(1/B2). Put the result in C2:C5 and save rates.xlsx.'
  const quiet = await rates(asked + ' Write the results as values.', 'None', made, plain), named = await rates(asked + ' Please write the results as values.', 'f"=1/B{r}"', plain)
  check(/^changed rates\.xlsx/.test(quiet) && !/gone since|LOST|right formulas/.test(quiet), '375: values that were asked for are no loss of the formulas in the draft', quiet)
  check(!/gone since|LOST/.test(named), '375: nor of those that stood in the cells that the request names', named)
  const first = await rates('Make a table of cross rates. Write the results as values.', 'None', 'import os\nos.remove("rates.xlsx")', book('f"=1/B{r}"').replaceAll('rates.xlsx', 'cross.xlsx'), flat.replaceAll('rates.xlsx', 'cross.xlsx'))
  check(/cross\.xlsx/.test(first) && !/gone since|LOST/.test(first), '375: in a file of this job no cell has to be named', first)
  for (const [ask, held, ...codes] of [['Turn the formulas in rates.xlsx into values', 'f"=1/B{r}"', flat], ['Make rates.xlsx values only', 'f"=1/B{r}"', flat], ['Replace the formulas in column C of rates.xlsx with plain values', 'f"=1/B{r}"', plain], ['column C should be 1 divided by B. do C2 to C5 please, i just need the results in there', 'None', made, plain]]) { const out = await rates(ask, held, ...codes); check(!/gone since|LOST/.test(out), '375: ' + ask, out) }
  for (const ask of [asked, asked + ' Write formulas, not as values.', 'Add a column to rates.xlsx. Use column B as values for the chart.', 'Do not turn the formulas in rates.xlsx into values. Put the result in C2:C5.']) { const out = await rates(ask, 'None', made, plain); check(/gone since your own draft: 4 of its 8 formulas.*right formulas/.test(out), '375: still said after: ' + ask, out) }
  for (const ask of [asked + ' Write them as values.', 'Add a column Cross to rates.xlsx and write the results as values.', 'Replace the formulas in column C of rates.xlsx with values']) { const out = await rates(ask, 'f"=1/B{r}"', flat); check(/LOST 8 of its 8 formulas/.test(out), '375: the other formulas of the person are still a loss: ' + ask, out) }
  const sheet = await rates(asked + ' Write the results as values.', 'None', made.replace('\nw.save', '\nw.create_sheet("Notes")["A1"] = "x"\nw.save'), plain.replace('\nw.save', '\ndel w["Notes"]\nw.save'))
  check(/gone since your own draft: the sheet Notes\./.test(sheet) && !/right formulas/.test(sheet), '375: a sheet that went with them is named, without a word about formulas', sheet)
}

// 148: Word and PowerPoint files that were there before the request. "Rebuild my pitch.pptx in green" made a new deck, and the chart was gone without a word.
async function papers() {
  const { run, wish, change, next2 } = scripts()
  const deck = (f, chart, ...titles) => `from pptx import Presentation\nfrom pptx.chart.data import CategoryChartData\nfrom pptx.enum.chart import XL_CHART_TYPE\nfrom pptx.util import Inches\np = Presentation()\nfor t in ${JSON.stringify(titles)}:\n    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = t; s.placeholders[1].text = "About " + t\n${chart ? 'c = CategoryChartData(); c.categories = ["a", "b"]; c.add_series("s", (1, 2)); s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(3), Inches(4), Inches(3), c)\n' : ''}p.save("${f}")`
  const paper = (f, ...lines) => `import docx\nd = docx.Document(); d.add_heading(${JSON.stringify(lines[0])}, 1)\nfor t in ${JSON.stringify(lines.slice(1))}: d.add_paragraph(t)\nd.save("${f}")`, inside = (f) => py(`import docx\nprint("|".join(p.text for p in docx.Document("${f}").paragraphs))`).trim()
  py([deck('pitch.pptx', true, 'Our plan', 'The numbers'), deck('slim.pptx', true, 'Our plan', 'The numbers'), paper('report.docx', 'Annual report', 'We sold more boats.', 'Costs went down.', 'Next year we hire.')].join('\n'))
  await next2('rebuild my pitch.pptx in green')
  const green = await change(deck('pitch.pptx', false, 'Our plan', 'The numbers')), charts = (f) => py(`from pptx import Presentation\nprint(sum(x.has_chart for s in Presentation("${f}").slides for x in s.shapes))`).trim()
  check(/kept pitch\.pptx as it was.*The new file is pitch_2\.pptx.*It has lost 1 chart of the old one\. To keep them, open pitch\.pptx with python-pptx/.test(green) && charts('pitch.pptx') === '1' && charts('pitch_2.pptx') === '0', '148: a new deck without the chart does not take the place of the old one', green)
  const undone = '', recolored = await change('from pptx import Presentation\nfrom pptx.dml.color import RGBColor\np = Presentation("pitch.pptx")\nfor s in p.slides: s.shapes.title.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(0, 120, 0)\np.save("pitch.pptx")')
  check(!/LOST|kept/.test(undone + recolored), '148: put back and changed in place, nothing is said', [undone, recolored])
  await next2('remove the chart from slim.pptx')
  check(!/LOST/.test(await change('from pptx import Presentation\np = Presentation("slim.pptx")\nfor s in p.slides:\n    for x in list(s.shapes):\n        if x.has_chart: x._element.getparent().remove(x._element)\np.save("slim.pptx")')), '148: a chart that shall go is no loss')
  await next2('write a short word report about cats')
  const cats = await change(paper('report.docx', 'Cats', 'Cats sleep a lot.', 'They like warm places.'))
  check(/kept report\.docx as it was, because it was there before the request\. The new file is report_2\.docx/.test(cats) && /more boats/.test(inside('report.docx')) && /Cats sleep/.test(inside('report_2.docx')), '148: an older report stays, too', [cats, inside('report.docx')])
  const fixed2 = await change('import docx\nd = docx.Document("report_2.docx"); d.add_paragraph("They purr."); d.save("report_2.docx")')
  check(!/LOST|kept/.test(fixed2) && /purr/.test(inside('report_2.docx')), '148: and the new one can be changed', fixed2)
  // The protection itself costs no file: "pets_2" is the second of three new ones.
  const boats = ['Annual report', 'We sold more boats.', 'Costs went down.', 'Next year we hire.'], ten = Array.from({ length: 10 }, (_, i) => 'part' + i), lies = (f) => fs.existsSync(path.join(dir, f))
  const texts = (...files) => py(`import docx\nfor f in ${JSON.stringify(files)}: print("|".join(p.text for p in docx.Document(f + ".docx").paragraphs))`).trim().split(/\r?\n/)
  const minutes = (...lines) => `import docx\nd = docx.Document(); d.add_heading("Minutes", 1)\nfor h, t in zip(["Attendees", "Agenda", "Decisions"], ${JSON.stringify(lines)}): d.add_heading(h, 2); d.add_paragraph(t)\nd.save("minutes.docx")`
  py([...['pets', 'moved', 'named', 'mine', ...ten].map((f) => paper(f + '.docx', ...boats)), minutes('Anna, Ben and Cleo were there.', 'We talked about the roof.', 'It gets new tiles.'), 'open("secret.docx", "wb").write(bytes.fromhex("d0cf11e0a1b11ae1") * 90)'].join('\n'))
  await next2('write three short word files about pets')
  const pets = await change([paper('pets.docx', 'Cats', 'Cats sleep a lot.'), paper('pets_2.docx', 'Dogs', 'Dogs run.'), paper('pets_3.docx', 'Birds', 'Birds fly.')].join('\n'))
  check(/The new file is pets_4\.docx/.test(pets) && texts('pets', 'pets_2', 'pets_3', 'pets_4').map((l) => l.split('|')[0]).join() === 'Annual report,Dogs,Birds,Cats', '148: an older name among three new files costs none of them', pets)
  const draft2 = await change([paper('pets.docx', 'Cats', 'Cats purr.'), paper('pets_2.docx', 'Dogs', 'Dogs bark.')].join('\n'))
  check(texts('pets_2', 'pets_4').join() === 'Dogs|Dogs bark.,Cats|Cats purr.' && !lies('pets_5.docx'), '148: neither does the next draft', draft2)
  // Weekly minutes have the same headings, a file can be moved over the older one, a script can write many, and one with a password cannot be read.
  await next2('write the minutes of today in word')
  await change([minutes('Dora and Emil met.', 'The garden party.', 'It is on Friday.'), paper('tmp.docx', 'Cats', 'Cats sleep a lot.'), 'import os\nos.replace("tmp.docx", "moved.docx")'].join('\n'))
  await change([...ten, 'secret'].map((f) => paper(f + '.docx', 'Cats', 'Cats sleep a lot.')).join('\n'))
  const [then, now2, over2, from2, ...many] = texts('minutes', 'minutes_2', 'moved', 'moved_2', ...ten, ...ten.map((f) => f + '_2'), 'secret_2')
  check(/roof/.test(then) && /party/.test(now2) && /boats/.test(over2) && /Cats/.test(from2), '148: the older one stays with the same headings, and when another file is moved over it', [then, now2, over2, from2])
  check(many.length === 21 && many.every((l, i) => (i < 10 ? /boats/ : /Cats/).test(l)) && fs.statSync(path.join(dir, 'secret.docx')).size === 720, '148: so do all ten of them, and one that nobody can read', many)
  // Where the request names it or the script read it, the model hears what stood there, as with a workbook.
  await next2('write named.docx about cats')
  const other2 = await change(paper('named.docx', 'Cats', 'Cats sleep a lot.'))
  check(/another file named named\.docx stood here before the request.*named_old\.docx/.test(other2), '148: a Word file that the request names', other2)
  await next2('summarize my report in a word file')
  const short = await change('import docx\nt = [p.text for p in docx.Document("mine.docx").paragraphs]\n' + paper('mine.docx', 'Summary', 'A good year.'))
  check(/little of what stood in it before the request is left.*mine_2\.docx/.test(short), '148: a summary over the original', short)
  // "Make it shorter" means the file that this chat has just made.
  await next2('write a story in word'); await change(paper('story.docx', 'The lighthouse', 'The keeper woke early.', 'The sea was wild.'))
  await next2('make it shorter')
  const shorter = await change(paper('story.docx', 'The lighthouse', 'The keeper slept.'))
  check(!/kept|LOST/.test(shorter) && !lies('story_2.docx'), '148: a story of this chat is changed and not made twice', shorter)
  // A change in place that takes something out is asked about and not called a loss. What the request names is not even asked. A new deck without the chart is one.
  const titles = ['Our plan', 'The team', 'The end', 'The numbers'], takeOut = (f) => `from pptx import Presentation\np = Presentation("${f}"); ids = p.slides._sldIdLst; p.part.drop_rel(ids[3].rId); ids.remove(ids[3]); p.save("${f}")`
  const less = [['shorten my deck to three slides', true], ['take slide 4 out of the deck'], ['nimm die letzte Folie raus']], anew3 = ['rebuild anew0.pptx in green, no typos please, four slides', 'make anew1.pptx green, do not remove the chart', 'make anew2.pptx green and replace the title on slide 1']
  py([...less.map((_, i) => deck(`cut${i}.pptx`, true, ...titles)), ...anew3.map((_, i) => deck(`anew${i}.pptx`, true, ...titles))].join('\n'))
  for (const [i, [ask, asks]] of less.entries()) { await next2(ask); const r = await change(takeOut(`cut${i}.pptx`)); check(!/LOST/.test(r) && /has 1 chart less than before the request\. If the request wants that, go on/.test(r) === !!asks, '148: taken out on purpose: ' + ask, r) }
  for (const [i, ask] of anew3.entries()) { await next2(ask); const r = await change(deck(`anew${i}.pptx`, false, ...titles)), r2 = i ? r : await change(deck('anew0.pptx', false, ...titles, 'More')); check(/(?:LOST|It has lost) 1 chart/.test(r) && /(?:LOST|It has lost) 1 chart/.test(r2), '148: a loss that the request does not name, also after the next script: ' + ask, [r, r2]) }
  // What the files of a person hold besides: a logo in the header, a picture that floats, speaker notes. A layout table whose words are all there is no loss.
  py(`import docx, io, struct, zlib
c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
dot = lambda n: io.BytesIO(bytes.fromhex("89504e470d0a1a0a") + c(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(bytes([0, n, n, n]))) + c(b"IEND", b""))
d = docx.Document(); d.add_paragraph("We offer the roof for a good price."); d.add_picture(dot(1)); x = d.paragraphs[-1]._p.xpath(".//wp:inline")[0]; x.tag = x.tag.replace("inline", "anchor")
d.sections[0].header.paragraphs[0].add_run().add_picture(dot(2)); d.save("offer.docx")
from pptx import Presentation
p = Presentation(); s = p.slides.add_slide(p.slide_layouts[5]); s.shapes.title.text = "Our plan"; s.notes_slide.notes_text_frame.text = "Say hello"; p.save("talk.pptx")
d = docx.Document(); t = d.add_table(1, 2); t.cell(0, 0).text = "Anna Miller"; t.cell(0, 1).text = "Baker since 2019"; d.save("cv.docx")`)
  await next2('make offer.docx, talk.pptx and cv.docx look modern')
  const looks2 = await change([paper('offer.docx', 'We offer the roof for a good price.'), deck('talk.pptx', false, 'Our plan'), paper('cv.docx', 'Anna Miller', 'Baker since 2019')].join('\n'))
  check(/kept offer\.docx as it was.*It has lost 2 pictures/.test(looks2) && /(?:changed talk\.pptx \(LOST|It has lost) 1 note/.test(looks2) && !/changed cv\.docx \(LOST/.test(looks2), '148: a logo, a floating picture and speaker notes', looks2)
  // A book must not cost the time of the script, and python-docx needs seconds for one.
  check(py('import sys, fc_seen\nfc_seen._paper("offer.docx")\nprint("docx" in sys.modules)').trim() === 'False', '148: a long file is read quickly')
  // Pandoc through the app with full access, and a PDF that was made from the older file by mistake.
  await next2('write a short word report about dogs')
  const convert = (to) => app('file-access.cjs').gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: { action: 'convert_doc', file: 'dogs.md', outputPath: to }, agent: { session: { id: 'c1', header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  check(/report\.docx was there before this chat, so it stays.*report_3\.docx/.test(convert('report.docx').reason) && convert('dogs.docx').kind === 'allow', '148: convert_doc writes over no older Word file')
  const steps2 = [['run_python', { code: 'x' }, '{"exitCode":0,"fileChanges":["kept report.docx as it was, because it was there before the request. The new file is report_2.docx: go on with that one and name it in the answer"]}'], ['doc_analytics', { action: 'convert_doc', file: 'report.docx', outputPath: 'cats.pdf' }, '{"converted":"cats.pdf"}']].flatMap(([name, args, content], i) => [{ role: 'assistant', tool_calls: [{ id: 's' + i, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: 's' + i, content }])
  check(/report\.docx is the file from before the request.*Your own one is report_2\.docx/.test(app('step-notes.cjs').annotate([{ role: 'user', content: 'a report and a pdf' }, ...steps2], { at: Date.now() - 5000 }, dir).at(-1).content), '148: a PDF from the older file is noticed')
}

// 144: totals for each category that a script wrote. The app knew every right formula, and they were cut off behind the fifth line.
function sorted() {
  const { defects } = app('defects.cjs'), heads = ['Date', 'Description', 'Category', 'Who', 'Amount']
  const data = [['2026-03-01', 'Payroll', 'Income', 'Anna', 3200], ['2026-03-02', 'Oak Street', 'Housing', 'Anna', -1450], ['2026-03-04', 'Mart', 'Groceries', 'Ben', -132], ['2026-03-06', 'City Power', 'Utilities', 'Anna', -88], ['2026-03-11', 'Corner', 'Dining', 'Ben', -14], ['2026-03-15', 'Payroll', 'Income', 'Ben', 3200], ['2026-03-17', 'Mart', 'Groceries', 'Anna', -154], ['2026-03-20', 'Pizza', 'Dining', 'Anna', -32], ['2026-03-23', 'Provider', 'Utilities', 'Ben', -59], ['2026-03-27', 'Pharmacy', 'Health', 'Ben', -21]]
  const names = ['Income', 'Housing', 'Groceries', 'Utilities', 'Dining', 'Health'], f = (a, b = a) => `=SUM(Data!E${a}:E${b})`
  let n = 0
  const said = (rows, h = ['Category', 'Total'], tab = 'Totals', top = [], source = data) => {
    const file = path.join(dir, `sorted${n++}.xlsx`)
    py(`import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Data"\nfor r in ${JSON.stringify([heads, ...source])}: s.append(r)\nt = w.create_sheet(${JSON.stringify(tab)})\nfor r in ${JSON.stringify([...top, h, ...rows])}: t.append(r)\nw.save(${JSON.stringify(file)})`)
    return defects(file, { asked: 'turn this bank export into a real budget with totals', folder: dir }).join('\n')
  }
  const right = (name) => new RegExp(`=SUMIF\\(Data!C2:C11,"${name}",Data!E2:E11\\)`)
  const shifted = said(names.map((name, i) => [name, f(2 * i + 2, 2 * i + 3)]), undefined, undefined, [], data.map((r) => [...r.slice(0, 3), '', r[4]]))
  check(names.slice(0, 5).every((name) => right(name).test(shifted)), '144: every right formula is told', shifted)
  const first = said(names.map((name, i) => [name, f([2, 3, 4, 5, 6, 11][i])]))
  check(/stands beside "Income" and leaves out other rows of this name \(E7\), which is right only if that is meant/.test(first) && ['Income', 'Groceries', 'Utilities', 'Dining'].every((name) => right(name).test(first)) && !right('Housing').test(first) && !right('Health').test(first), '144: a total with only one of its rows', first)
  // Sums that leave rows out on purpose: one person, one month, a part of the month, a line of its own.
  const anna = [['Income', f(2)], ['Housing', f(3)], ['Groceries', f(8)], ['Utilities', f(5)], ['Dining', f(9)]], early = [['Income', f(2)], ['Housing', f(3)], ['Groceries', f(4)], ['Utilities', f(5)]], april = data.map((r, i) => (i > 4 ? [r[0].replace('-03-', '-04-'), ...r.slice(1)] : r))
  for (const [what, ...args] of [
    ['the sheet of one person', anna, undefined, 'Anna'], ['the column of one person', anna, ['Category', 'Anna']], ['a title above the table', anna, undefined, 'Totals', [['Totals for Anna', '']]], ['a line for each person', [['Income', 'Anna', f(2)], ['Income', 'Ben', f(7)], ['Groceries', 'Ben', f(4)], ['Groceries', 'Anna', f(8)], ['Housing', 'Anna', f(3)]], ['Category', 'Who', 'Total']],
    ['one month of two', early, ['Category', 'March'], 'Totals', [], april], ['until a day', early, ['Category', 'Until 10 March']], ['a half', early, undefined, '1st half'], ['the first of each', early, ['Category', 'First payment']],
    ['another line has the row', [['Income', f(2)], ['Second pay', f(7)], ['Housing', f(3)], ['Groceries', '=SUMIF(Data!C2:C11,"Groceries",Data!E2:E11)'], ['Utilities', '=SUMIF(Data!C2:C11,"Utilities",Data!E2:E11)']]],
  ]) { const now = said(...args); check(!/leaves out other rows|SUMIF/.test(now), '144: rows are left out on purpose: ' + what, now) }
  // build_spreadsheet changes none of them by itself.
  const kept = S.settle([sheet('Data', heads, data), sheet('Totals', ['Category', 'Total'], early)], '', 'a budget with totals').sheets[1].rows
  check(JSON.stringify(kept) === JSON.stringify(early), '144: and none is changed without a word', kept)
}

// 134, 148: an empty budget is completed by the app, because the model leaves its totals out in most tries.
async function completes() {
  const heads = ['Category', 'Budgeted Amount', 'Actual Spending', 'Remaining'], b = (...n) => n.map((x) => [x, '', '', '']), ask = 'make me a monthly personal budget excel sheet'
  const out = (rows, a = ask, h = heads) => S.settle([sheet('Budget', h, rows)], '', a).sheets[0].rows.map((r) => r.map((v) => v || '-').join(' ')).join(' | ')
  check(out(b('Housing', 'Food', 'Fun')) === 'Housing - - =B2-C2 | Food - - =B3-C3 | Fun - - =B4-C4 | Total =SUM(B2:B4) =SUM(C2:C4) =B5-C5', '134: a total and what remains', out(b('Housing', 'Food', 'Fun')))
  const two = out(b('Income', 'Salary', 'Bonus', '', 'Expenses', 'Rent', 'Food', 'Fun'))
  check(/Total Income =SUM\(B3:B4\).*Total Expenses =SUM\(B8:B10\) .*Net Balance =B5-B11 =C5-C11 -$/.test(two), '134: two parts and a balance', two)
  const asked = out(b('Income', 'Salary', 'Bonus', 'Total Income', 'Expenses', 'Rent', 'Food', 'Total Expenses', 'Remaining Balance'))
  check(/Total Income =SUM\(B2:B4\) =SUM\(C2:C4\) =B5-C5 \| Expenses - - - .*Total Expenses =SUM\(B6:B8\).*Remaining Balance =B5-B9 =C5-C9 -$/.test(asked), '134: rows that the model left empty', asked)
  for (const [what, rows, a, h] of [
    ['income between the costs', b('Salary', 'Rent', 'Food'), ask, heads.slice(0, 3)], ['no budget', [['a', '', ''], ['b', '', ''], ['c', '', '']], 'make me a spreadsheet for youtube', ['Title', 'Views', 'Cost']], ['a log with free rows', [['', '', ''], ['', '', ''], ['', '', '']], 'make me an expense tracker spreadsheet', ['Date', 'Category', 'Amount']],
    ['data that can be had', b('Rent', 'Food', 'Fun'), 'make a budget sheet from bank_export.csv'], ['a later wish', b('Rent', 'Food', 'Fun'), 'make it look better'], ['numbers are there', [['Rent', 900, '', ''], ['Food', 300, '', ''], ['Fun', 80, '', '']], ask], ['only two rows', b('Rent', 'Food'), ask, heads.slice(0, 3)],
  ]) { const now = S.settle([sheet('Budget', h || heads, rows)], '', a).sheets[0].rows; check(JSON.stringify(now.map((r) => r.filter((v) => v !== ''))) === JSON.stringify(rows.map((r) => r.filter((v) => v !== ''))), '134: stays as it is: ' + what, now) }
  // Another sheet that reads this one would read other rows.
  const pair = S.settle([sheet('Monthly', heads, b('Rent', 'Food', 'Fun')), sheet('Yearly', ['Category', 'Total'], [['Rent', '=Monthly!B2']])], '', ask).sheets[0].rows
  check(pair.length === 3, '134: a workbook with formulas keeps its rows', pair)
  // An empty cell is better than a wrong number. Income under another name, and parts that stand in none of the two sums:
  const shown = (names, h = heads, a = ask) => out(names.map((n) => [n, ...Array(h.length - 1).fill('')]), a, h), costs = ['Rent', 'Food', 'Fun']
  for (const first of ['Take-home pay', 'Pension', 'Student loan', 'Rent received', 'Donations']) check(!/Total/.test(shown([first, ...costs])), '134: income is not added to the costs: ' + first, shown([first, ...costs]))
  for (const names of [['Income', 'Salary', 'Bills', 'Power', 'Expenses', 'Food', 'Fun'], ['Income', 'Salary', '', 'Fixed costs', 'Rent', '', 'Expenses', 'Food', 'Fun'], ['Income', 'Salary', '', 'Expenses', 'Rent', 'Food', '', 'Savings', 'Holiday fund'], ['Income', 'Salary', '', 'Expenses', 'Rent', 'Food', '', 'Summary', 'Money in', 'Money out']]) check(!/=/.test(shown(names, heads.slice(0, 3))), '134: parts that are not certain stay as they are', shown(names, heads.slice(0, 3)))
  const firm = (...more) => shown(['Revenue', 'Sales', 'Total Revenue', '', 'Expenses', 'Rent', 'Total Expenses', '', ...more], ['Category', 'Budget', 'Actual', 'Variance'], 'make me a small business budget spreadsheet')
  check(/Net Profit =B4-B8 =C4-C8 =B10-C10$/.test(firm('Net Profit')) && /Remaining Balance =B4-B8 =C4-C8 =B11-C11$/.test(firm('Summary:', 'Remaining Balance')), '134: a balance of the two sums', [firm('Net Profit'), firm('Summary:', 'Remaining Balance')])
  for (const more of [['Overheads', 'Wages', 'Total Overheads', '', 'Net Profit'], ['Taxes', '', 'Net Profit'], ['Net Profit', 'Profit margin'], ['Savings account balance'], ['Balance from last month', 'New balance']]) check(!/(?:Profit|margin|balance|month) =/i.test(firm(...more)), '134: and none that leaves something out: ' + more.join(), firm(...more))
  // Headings that only look like an amount, and a rest that is worked out in another way.
  for (const h of [['Category', 'Budget', 'Spent', '% Left'], ['Category', 'Budget', 'Spent', 'Days Left'], ['Item', 'Budget', 'Actual', 'Paid', 'Remaining'], ['Item', 'Carried over', 'Budget', 'Spent', 'Remaining']]) check(!/=[A-Z]\d+-/.test(shown(costs, h)) && /Total .*=SUM/.test(shown(costs, h)), '134: no plan minus actual under ' + h.join(), shown(costs, h))
  check(/Total - - =SUM\(D2:D4\)$/.test(shown(costs, ['Item', 'Planned Start', 'Actual Start', 'Budget'])) && /Total - - =SUM\(D2:D4\)$/.test(shown(costs, ['Item', 'May be cut', 'Budget Type', 'Budget'])) && !/=/.test(shown(['Name', 'Month', 'Currency'], ['Setting', 'Value'])), '134: days and words are not added up', shown(costs, ['Item', 'Planned Start', 'Actual Start', 'Budget']))
  // Totals of both sides below one list: each takes its own rows, and none is written where a row may stand on either side.
  const sums = (...names) => shown(names, heads.slice(0, 3)).split(' | ').filter((r) => /=/.test(r)).map((r) => r.replace(/ =\S*C\d\S*$/, '')).join(' | ')
  for (const [names, right] of [
    [['Income', 'Fixed Expenses', 'Variable Expenses', 'Savings', 'Total Income', 'Total Expenses', 'Net Balance'], 'Total Income =B2 | Total Expenses =SUM(B3:B5) | Net Balance =B6-B7'],
    [['Salary', 'Bonus', 'Rent', 'Food', 'Total Income', 'Total Expenses', 'Net Balance'], 'Total Income =SUM(B2:B3) | Total Expenses =SUM(B4:B5) | Net Balance =B6-B7'],
    [['Rent', 'Food', 'Salary', 'Total Expenses', 'Total Income'], 'Total Expenses =SUM(B2:B3) | Total Income =B4'],
    [['Income', 'Salary', 'Bonus', '', 'Expenses', 'Rent', 'Food', '', 'Summary', 'Total Income', 'Total Expenses', 'Net Balance'], 'Total Income =SUM(B2:B4) | Total Expenses =SUM(B6:B8) | Net Balance =B11-B12'],
    [['Income', 'Housing', 'Entertainment', 'Miscellaneous', 'Total Income', 'Total Expenses'], 'Total Income =B2 | Total Expenses =SUM(B3:B5)'],
    [['Income', 'Salary', 'Rent from the flat', 'Total Income', 'Expenses', 'Food', 'Fun', 'Total Expenses', 'Net'], 'Total Income =SUM(B2:B4) | Total Expenses =SUM(B6:B8) | Net =B5-B9'],
    [['Revenue', 'Sales', 'Total Revenue', '', 'Expenses', 'Rent', 'Salaries', 'Total Expenses', '', 'Net Profit'], 'Total Revenue =SUM(B2:B3) | Total Expenses =SUM(B6:B8) | Net Profit =B4-B9'],
    [['Revenue', 'Salary', 'Rent', 'Power', 'Total Revenue', 'Total Expenses', 'Net Profit'], ''], [['Revenue', 'Rent', 'Salaries', 'Power', 'Total Revenue', 'Total Expenses'], ''],
    [['Salary', 'Gym', 'Books', 'Total Income', 'Total Expenses', 'Net Balance'], ''], [['Salary', 'Student loan', 'Rent', 'Total Income', '', 'Total Expenses'], ''], [['Salary', 'Rent', 'Food', 'Total Expenses'], ''],
    [['Income', 'Rent', 'Food', 'Total Income'], ''], [['Income', 'Rent', 'Food', 'Savings', 'Total'], ''], [['Salary', 'Bonus', 'Total Income', 'Rent', 'Food', 'Total Expenses', 'Grand Total'], 'Total Income =SUM(B2:B3) | Total Expenses =SUM(B5:B6)'],
  ]) check(sums(...names) === right, '148: totals of income and costs: ' + names.join(), sums(...names))
  const kept = S.settle([sheet('Budget', heads.slice(0, 2), [...['Income', 'Rent', 'Food'].map((n) => [n, '']), ['Total Income', '=SUM(B2:B2)'], ['Total Expenses', '=SUM(B3:B4)']])], '', ask).sheets[0].rows
  check(kept[3][1] === '=SUM(B2:B2)' && kept[4][1] === '=SUM(B3:B4)', '148: a right total of the model is not made wider', kept)
  const year = ['Category', 'Jan', 'Feb', 'Total'], blankYear = [sheet('Budget', year, costs.map((n) => [n, '', '', '']))]
  check(/Total =SUM\(B2:B4\) =SUM\(C2:C4\) -$/.test(shown(costs, year)) && !S.broken(blankYear, '', ask), '134: the model hears of no mistake in a formula that the app wrote', S.broken(blankYear, '', ask))
  check(/Fun - - =B4-C4 \| {1}- - - - \| - - - - \| Total =SUM\(B2:B6\) =SUM\(C2:C6\) =B7-C7$/.test(shown([...costs, '', ''])), '134: the total stands below the free rows and counts them', shown([...costs, '', '']))
  check(/Total Einnahmen =.*Total Ausgaben =.*Saldo =/.test(shown(['Einnahmen', 'Gehalt', '', 'Ausgaben', 'Miete', 'Essen'], ['Kategorie', 'Geplant', 'Ist', 'Differenz'])), '134: a German table gets German names')
  for (const no of ['with no totals', 'and leave out the total row', '. i will add the totals myself', ', just the categories', '. do not add any totals', ', totals are not needed']) check(!/=/.test(shown(costs, heads, ask + ' ' + no)), '134: the person wants none: ' + no, shown(costs, heads, ask + ' ' + no))
  for (const yes of ['with totals', '. do not forget the totals', 'with totals, not too long', 'for our household']) check(/Total =SUM/.test(shown(costs, heads, ask + ' ' + yes)), '134: still completed: ' + yes, shown(costs, heads, ask + ' ' + yes))
  check(!/=/.test(shown(costs, ['Chore', 'Budget', 'Actual', 'Left'], 'make me a household chores spreadsheet')), '134: a household is more than its budget')
  // The person fills in numbers, and the finished file calculates.
  const made = await app('pro-workbench.cjs').docAnalytics({ action: 'build_spreadsheet', outputPath: 'mine.xlsx', sheets: [sheet('Budget', heads, b('Income', 'Salary', 'Bonus', 'Total Income', 'Expenses', 'Rent', 'Food', 'Total Expenses', 'Remaining Balance'))] }, dir, undefined, { ask, totals: '', kinds: ['.xlsx'] })
  py('import openpyxl\nw = openpyxl.load_workbook("mine.xlsx"); s = w.active\nfor c, v in {"B3":3000,"C3":3000,"B4":200,"C4":0,"B7":900,"C7":950,"B8":300,"C8":280}.items(): s[c] = v\nw.save("mine.xlsx")')
  await app('sheet-results.cjs').fill(path.join(dir, 'mine.xlsx'), undefined, { limit: 20e6, time: 60000 })
  const got = py('import openpyxl\ns = openpyxl.load_workbook("mine.xlsx", data_only=True).active\nprint([[c.value for c in s[r]][1:] for r in (5, 9, 10)])').trim()
  check(got === '[[3200, 3000, 200], [1200, 1230, -30], [2000, 1770, None]]' && /missing and were filled in/.test(made.added || ''), '134: the finished budget calculates', [got, made.added])
}

async function files() {
  // 148: a currency format on empty cells in front of a formula, as "proper currency formatting" sets it. Its result has to show all the same.
  py('import openpyxl\nw = openpyxl.Workbook(); s = w.active; s.title = "Budget"\nfor r in [["Category","Planned","Actual","Remaining"],["Rent",None,None,"=B2-C2"],["Food",30,10,"=B3-C3"]]: s.append(r)\nfor row in s["B2:D3"]:\n    for c in row: c.number_format = "#,##0.00"\nw.save("format.xlsx")')
  const results = app('sheet-results.cjs'), filled = path.join(dir, 'format.xlsx'), did = await results.fill(filled, undefined, { limit: 20e6, time: 60000 })
  const shown = py('import openpyxl\ns = openpyxl.load_workbook("format.xlsx", data_only=True).active\nt = openpyxl.load_workbook("format.xlsx").active\nprint(s["D2"].value, s["D3"].value, t["D2"].value, t["B2"].value)').trim()
  check(shown === '0 20 =B2-C2 None' && !results.lacks(filled), '148: results behind empty cells with a format', [did, shown])
  // 144, 153: the same faults in a file that a script wrote, with the right formula.
  py(`import openpyxl
from openpyxl.worksheet.formula import ArrayFormula
w = openpyxl.Workbook(); d = w.active; d.title = "Data"
for r in [["Kind","Amount"],["Income",100],["Rent",40],["Income",50],["Food",10],["Income",7]]: d.append(r)
s = w.create_sheet("Sum"); s["A1"] = "Income"; s["B1"] = "=SUMIF(Data!A2:A6,'Income',Data!B2:B6)"; s["A2"] = "All"; s["B2"] = "=Data!B2:B6"; w.save("typed.xlsx")
s["B1"] = '=SUM(FILTER(Data!B2:B6,Data!A2:A6="Income"))'; s["B2"] = "=COUNTA(UNIQUE(Data!A2:A6))"; s["A3"] = "List"; s["B3"] = ArrayFormula("B3:B7", "=Data!B2:B6"); w.save("newer.xlsx")`)
  const { defects, grids } = app('defects.cjs'), wrong = defects(path.join(dir, 'typed.xlsx')).join('; ')
  check(/text in single quotes/.test(wrong) && /names a whole range/.test(wrong) && /B1 on the sheet "Sum" =SUMIF\(Data!A2:A6,"Income",Data!B2:B6\)/.test(wrong), '153: both are named, and the right formula too', wrong)
  await app('sheet-results.cjs').fill(path.join(dir, 'newer.xlsx'))
  const cells = grids(path.join(dir, 'newer.xlsx'))[1].rows
  check(cells.get(1).get(2).v === '157' && /_xlfn\._xlws\.FILTER\(/.test(cells.get(1).get(2).x) && cells.get(2).get(2).v === '3', '144: FILTER and UNIQUE work inside a sum when the file is opened', [...cells].map(([r, row]) => [r, row.get(2)]))
  check(!defects(path.join(dir, 'newer.xlsx')).length, '144: and nothing is wrong with them, nor with a list that is marked as one', defects(path.join(dir, 'newer.xlsx')))

  // 145: plain text keeps its lines, its points and its wrapped paragraphs.
  const { docAnalytics } = app('pro-workbench.cjs'), word = async (name, text) => {
    put(name + '.txt', text)
    const made = await docAnalytics({ action: 'convert_doc', file: name + '.txt', outputPath: name + '.docx' }, dir)
    return { made, list: JSON.parse(py(`import docx,json\nprint(json.dumps([[p.style.name, p.text] for p in docx.Document("${name}.docx").paragraphs]))`)) }
  }
  const dates = await word('termine', 'Termine im März:\n3. März Zahnarzt\n12. März Elternabend\n24. März Konzert\n')
  check(/3\. März Zahnarzt/.test(JSON.stringify(dates.list)) && /12\. März/.test(JSON.stringify(dates.list)) && /24\. März/.test(JSON.stringify(dates.list)), '145: a date at the start of a line keeps its number', dates.list)
  const notes = ['Dana Example', 'Oslo | 555 0142 | dana@example.com', 'Warehouse supervisor with 8 years in logistics and cold storage', 'Shift lead, Harbour Freight, 2019-2024: ran a team of 14 across two docks', 'Forklift trainer, Alpine Foods, 2016-2019: trained 40 new drivers', 'Skills: WMS, inventory counts, scheduling', 'Education: BA Business, 2015', 'Languages: English, Norwegian']
  const resume = await word('my_background', notes.join('\r\n'))
  check(resume.list.map((x) => x[1]).join('\n') === notes.join('\n'), '145: every line of the notes stays a line', resume.list)
  check(/plain text without headings[\s\S]*write the content to a \.md file/.test(resume.made.note || ''), '145: and the way to a designed document is named', resume.made)
  const letter = await word('letter', 'Dear Ms Moss,\n\nthank you for your letter of 3 March. We have looked at the offer in detail and\nwould like to go ahead with the second option, provided that the delivery can be\nmade before the end of May.\n\nWhat we need:\n• 20 chairs\n• 5 tables\nDelivery to:\nMain Street 5\n')
  check(letter.list[1]?.[1] === 'thank you for your letter of 3 March. We have looked at the offer in detail and would like to go ahead with the second option, provided that the delivery can be made before the end of May.', '145: a paragraph that was wrapped at the edge flows together as before', letter.list)
  check(letter.list.slice(2).map((x) => x[1]).join('|') === 'What we need:|20 chairs|5 tables|Delivery to:\nMain Street 5' && letter.list[3][0] !== letter.list[2][0], '145: points become a list, and what follows is no part of it', letter.list)
  const old = await word('old', Buffer.from('Größe: 5 m\r\nPreis: 20 €', 'latin1').map((b) => (b === 0xac ? 0x80 : b)))
  check(old.list.map((x) => x[1]).join() === 'Größe: 5 m\nPreis: 20 €', '145: an older file of Windows keeps its umlauts', old.list)
  put('report.md', '# Title\n\nOne\ntwo\n'); const md = await docAnalytics({ action: 'convert_doc', file: 'report.md', outputPath: 'report.docx' }, dir)
  check(md.headings?.join() === 'Title' && !md.note, '145: a .md file is read as before', md)
}

// 165: "Add a new Expense row on 2026-07-25" came out without its day, and a total added the income to the costs.
function added() {
  const { dated } = app('given.cjs'), ask = 'Add a new Expense row on 2026-07-25 for Car Insurance ($165) and keep the Summary formulas accurate.'
  const grid = (rows) => [{ name: 'Q3', rows: new Map(rows.map((r, i) => [i + 1, new Map(r.map((v, c) => [c + 1, /^=/.test(v) ? { v: '', f: true, x: v.slice(1) } : { v: String(v), f: false, x: '' }]))])) }]
  const none = grid([['Category', 'Amount'], ['Car Insurance', 165]])
  check(/^holds 2026-07-25 nowhere/.test(dated(none, ask)), '165: the day of a new row is missing', dated(none, ask))
  for (const day of [46228, '2026-07-25', 'July 25, 2026', '25 Jul 2026', '25.07.2026', '7/25/2026', '=DATE(2026,7,25)']) check(!dated(grid([['Category', 'Amount', 'Date'], ['Car Insurance', 165, day]]), ask), '165: the day is there as ' + day)
  for (const other of ['add a payment of 40 on July 25, 2026 for fuel', 'log a 3 hour shift for 25 Jul 2026', 'insert an entry dated 7/25/2026: rent 900']) check(dated(none, other), '165: the same in other words: ' + other)
  for (const other of ['Add a column with the costs until 2026-07-25', 'add up all expenses between 2026-07-01 and 2026-07-25', 'Which payments came after 2026-07-25?', 'make a report dated 2026-07-25', 'Add a payment row on 2026-07-25 to log.xlsx', 'add a row for the gym (35)']) check(!dated(none, other, 'q3.xlsx'), '165: no day of a new row: ' + other, dated(none, other, 'q3.xlsx'))
  const wish = 'Create a clean Q3 budget Excel file with a transactions sheet and a Summary sheet with live formulas for Total Income, Total Expenses, and Net Savings.'
  const all = (rows, up, down) => [sheet('Q3 Budget', ['Category', 'Amount'], rows), sheet('Summary', ['Metric', 'Value'], [['Total Income', up], ['Total Expenses', down], ['Net Savings', '=B2-B3']])]
  const rows = [['Salary', 5400], ['Consulting', 950], ['Rent', 1950], ['Groceries', 420], ['Utilities', 185]], end = (sheets, want = 'all') => S.settle(sheets, want, wish).sheets[0].rows.at(-1).join(' ')
  is_(end(all(rows, "=SUM('Q3 Budget'!B2:B3)", "=SUM('Q3 Budget'!B4:B6)")), 'Utilities 185', '165: no total over income and costs together')
  is_(end([sheet('Costs', ['Category', 'Amount'], rows.slice(2)), sheet('Summary', ['Metric', 'Value'], [['Total Expenses', '=SUM(Costs!B2:B4)']])]), 'Total =SUM(B2:B4)', '165: a list of costs alone still gets its total')
  is_(end([sheet('Q3 Budget', ['Category', 'Amount'], rows)]), 'Total =SUM(B2:B6)', '165: and so does a table that no other sheet reads')
  // The sum went over the words "Income, Income" of the column Type, and the amounts stood beside them.
  const typed = [['Salary', 'Income', 5400], ['Consulting', 'Income', 950], ['Rent', 'Expense', 1950], ['Groceries', 'Expense', 420]], T = "'Q3 Budget'!"
  const both = (formulas) => S.settle([sheet('Q3 Budget', ['Category', 'Type', 'Amount'], typed), sheet('Summary', ['Metric', 'Value'], formulas)], 'all', wish).sheets, second = (formulas) => both(formulas)[1].rows.map((r) => r[1]).join(' ')
  is_(second([['Total Income', '=SUM(' + T + 'B2:B3)'], ['Total Expenses', '=SUM(' + T + 'B4:B5)'], ['Net Savings', '=B2-B3']]), '=SUM(' + T + 'C2:C3) =SUM(' + T + 'C4:C5) =B2-B3', '165: a sum over words takes the amounts beside them')
  is_(both([['Total Income', '=SUM(' + T + 'B2:B3)'], ['Total Expenses', '=SUM(' + T + 'B4:B5)'], ['Net Savings', '=B2-B3']])[0].rows.length, 4, '165: and still no total over income and costs')
  is_(second([['Net', '=SUM(' + T + 'B2:B3)-SUM(' + T + 'B4:B5)']]), '=SUM(' + T + 'C2:C3)-SUM(' + T + 'C4:C5)', '165: also where two of them stand in one formula')
  is_(second([['Entries', '=COUNTA(' + T + 'B2:B5)'], ['Total Income', '=SUM(' + T + 'C2:C3)']]), '=COUNTA(' + T + 'B2:B5) =SUM(' + T + 'C2:C3)', '165: counting words stays, and a right sum too')
  const wide = (x, heads = ['Item', 'Group', 'Planned', 'Actual']) => S.settle([sheet('Plan', heads, [['Rent', 'Home', 900, 910], ['Food', 'Life', 300, 280]]), sheet('Summary', ['What', 'Planned', 'Actual'], [['All', x, x]])], '', 'plan and actual').sheets[1].rows[0].slice(1).join(' ')
  is_(wide('=SUM(Plan!B2:B3)'), '=SUM(Plan!C2:C3) =SUM(Plan!D2:D3)', '165: of two amounts the one with the name of the column is meant')
  is_(wide('=SUM(Plan!B2:B3)', ['Item', 'Group', 'Offer A', 'Offer B']), '=SUM(Plan!B2:B3) =SUM(Plan!B2:B3)', '165: and where no name says which, nothing is guessed')
}
const is_ = (got, want, what) => check(got === want, what, got)

function links() {
  // 153: the model is asked for an address that opens, and one with file:/// opens too.
  const body = { tools: [], messages: [{ role: 'system', content: 'You are FinalCommand.\n\nPrefer showing the primary results within your final response. More.' }] }
  app('tidy.cjs').tidy(body)
  const [, line] = body.messages[0].content.split('\n\n')
  check(/\[plan\.xlsx\]\(<plan\.xlsx>\)/.test(line) && !/absolute|<\//.test(line), '153: a link is the path in the project', line)
  check(JSON.parse(fs.readFileSync(path.join(__dirname, '../app/opening.json'), 'utf8')).every((x) => JSON.stringify(x.system).includes(line)), '153: the shipped start says the same')
  const page = fs.readFileSync(path.join(root, 'runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js'), 'utf8')
  const link = new Function(page.slice(page.indexOf('function isExplicitFilePath('), page.indexOf('const MarkdownDelegateContext=')) + ';return parseFileLink')()
  check(link('file:///D:/Work/General/Duplex%20Comparison.xlsx')?.path === 'D:/Work/General/Duplex Comparison.xlsx' && link('plan.xlsx')?.path === 'plan.xlsx' && link('D:/a.xlsx')?.path === 'D:/a.xlsx', '153: a file of this PC opens beside the chat')
  check([...['https://a.example/b.xlsx', 'file://server/share/a.xlsx', 'file:////server/share/a.xlsx', 'javascript:alert(1)']].every((x) => link(x) === undefined), '153: a web page and another computer are no file of this PC')
}

// 165: a column with days came in where the amounts had been, a script typed numbers over the totals, and the answer still gave the right ones.
function days() {
  py(`import openpyxl, datetime
ref = "'Q3 Budget'!"
def make(name, metric, days=lambda i: datetime.date(2026, 7, i), head="Date", asked=None):
    w = openpyxl.Workbook(); s = w.active; s.title = "Q3 Budget"
    for i, r in enumerate((["Category", "Type", head, "Amount"], ["Salary", "Income", 0, 5400], ["Contract", "Income", 0, 950], ["Rent", "Expense", 0, 1850], ["Groceries", "Expense", 0, 705])):
        if i: r[2] = days(i)
        s.append(r)
    o = w.create_sheet("Summary"); o.append(["Metric", "Total"])
    for r in metric: o.append(r)
    w.save(name)
three = lambda a, b, c="=B2-B3": (["Total Income", a], ["Total Expenses", b], ["Net Savings", c])
inc, exp = [f'=SUMIF({ref}B:B,"{k}",{ref}%s:%s)' for k in ("Income", "Expense")]
make("real.xlsx", three(inc % ("C", "C"), exp % ("C", "C")))
make("text.xlsx", three(inc % ("C", "C"), exp % ("C", "C")), lambda i: f"2026-07-0{i}")
make("slash.xlsx", three(f"=SUM({ref}C2:C3)", f"=SUM({ref}$C$4:$C$5)"), lambda i: f"7/{i}/2026")
make("ifs.xlsx", three(f'=SUMIFS({ref}C:C,{ref}B:B,"Income")', f'=SUMIFS({ref}C:C,{ref}B:B,"Expense")'))
make("fine.xlsx", three(inc % ("D", "D"), exp % ("D", "D")))
make("last.xlsx", three(inc % ("D", "D"), exp % ("D", "D")) + (["Last day", f"=MAX({ref}C:C)"], ["Entries", f"=COUNT({ref}C:C)"]))
make("hours.xlsx", three(inc % ("C", "C"), exp % ("C", "C")), lambda i: i * 10, "Hours")
make("large.xlsx", three(inc % ("C", "C"), exp % ("C", "C")), lambda i: 40000 + i, "Planned")
make("typed.xlsx", three(inc % ("D", "D"), 2555, 3795))
make("net.xlsx", three(inc % ("D", "D"), exp % ("D", "D"), 3795))
make("off.xlsx", three(inc % ("D", "D"), 2000))
make("goal.xlsx", three(inc % ("D", "D"), exp % ("D", "D")) + (["Budget", 2555], ["Planned total expenses", 2000], ["Savings goal", 4000]))
for f, total in (("said.xlsx", "=555.75"), ("live.xlsx", "=SUM(C2:C5)")):
    b = openpyxl.Workbook(); s = b.active; s.title = "Orders"
    for r in [["Order", "Date", "Amount"], ["101", "2026-06-01", 120.5], ["102", "2026-06-03", 80], ["103", "2026-06-09", 310.25], ["104", "2026-06-11", 45], ["Total", None, total]]: s.append(r)
    b.save(f)`)
  const D = app('defects.cjs'), of = (f, asked = 'add the car insurance and confirm the totals') => D.defects(path.join(dir, f), { asked }).join(' // ')
  const right = { real: /=SUMIF\('Q3 Budget'!B:B,"Income",'Q3 Budget'!D:D\)/, text: /=SUMIF\('Q3 Budget'!B:B,"Expense",'Q3 Budget'!D:D\)/, slash: /=SUM\('Q3 Budget'!D2:D3\).*=SUM\('Q3 Budget'!\$D\$4:\$D\$5\)/, ifs: /=SUMIFS\('Q3 Budget'!D:D,'Q3 Budget'!B:B,"Income"\)/ }
  for (const [f, now] of Object.entries(right)) { const s = of(f + '.xlsx'); check(/adds up the column "Date", which holds days and no amounts/.test(s) && now.test(s), '165: a sum over the days: ' + f, s) }
  for (const f of ['fine', 'last', 'hours', 'large', 'goal']) { const s = of(f + '.xlsx'); check(!/holds days|fixed number/.test(s), '165: stays as it is: ' + f, s) }
  const typed = of('typed.xlsx'), net = of('net.xlsx'), off = of('off.xlsx')
  check(/has fixed numbers where a formula belongs.*B3 on the sheet "Summary" \(2555, "Total Expenses"\), B4.*=SUMIF\('Q3 Budget'!B2:B5,"Expense",'Q3 Budget'!D2:D5\), B4 on the sheet "Summary" =B2-B3/.test(typed), '165: numbers typed over the totals', typed)
  check(/a fixed number where.*B4 on the sheet "Summary" \(3795, "Net Savings"\)\. Write there: B4 on the sheet "Summary" =B2-B3/.test(net), '165: a number typed over the balance', net)
  check(/2000, "Total Expenses", and its rows add up to 2555/.test(off), '165: a typed total that is wrong', off)
  const said = of('said.xlsx'), live = of('live.xlsx')
  check(/a fixed number where a formula belongs.*C6 \(555\.75, "Total"\)\. Write there: C6 =SUM\(C2:C5\)/.test(said) && !/fixed number/.test(live), 'a total written as =555.75 is typed as well', [said, live])
  check(!/fixed number/.test(of('typed.xlsx', 'replace the formulas with values')) && !/fixed number/.test(of('typed.xlsx', 'send it with values only')), '165: values were asked for', of('typed.xlsx', 'replace the formulas with values'))
  // The answer gave its totals in tables that name the formula or the cell as well.
  const T = app('file-totals.cjs'), text = 'row 1: Metric | Value\nrow 2: Total Income | 0\nrow 3: Total Expenses | 2720\nrow 4: Net Savings | 3630', apart = (said) => T.differs(said, [{ file: path.join(dir, 'q3.xlsx'), text }]).map((d) => [d.name, d.said, d.holds].join(' ')).join()
  for (const said of ['| Total Income | **$6,350.00** (=SUMIF) |', '| Total Income | $6,350.00 (=SUM(B2:B3)) |', '| Summary | B2 | Total Income | **$6,350.00** (=SUMIF) |\n| Summary | B3 | Total Expenses | **$2,720.00** |']) check(apart(said) === 'Total Income 6350 0', '165: a total in a table of the answer', [said, apart(said)])
  for (const said of ['| Rent | Expense | 2026-07-01 | $1,950.00 |', '| Total Income | $5,000.00 | $6,350.00 |', '| Summary | B3 | Total Expenses | $2,720.00 |', '| Q2 | Total Income | 12 |']) check(!apart(said), '165: no contradiction', [said, apart(said)])
}
async function run() {
  // Many scripts one after the other: a suite of its own, KeptBookChecks.cjs, runs them beside the rest.
  if (process.env.FC_PART === 'saves') { await asValues(); return saves() }
  if (process.env.FC_PART === 'papers') return papers()
  formulas(); honest(); headings(); words(); later(); packed(); digits(); gate(); added(); links(); days()
  await built()
  await reader()
  await completes()
  sorted()
  await files()
}
run().catch((e) => failed.push(e.stack)).finally(() => {
  try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
  console.log(failed.length ? `${failed.length} of ${count} failed:\n` + failed.join('\n') : `ok, ${count} checks`)
  process.exitCode = failed.length ? 1 : 0
  assert.equal(failed.length, 0, failed[0])
})
