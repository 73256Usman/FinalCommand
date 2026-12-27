'use strict'
// Issues 144, 153 and 165: "clean this bank export into a real monthly budget spreadsheet with totals". The rows were typed off or left out,
// the totals were typed as numbers, costs were added to the income, or no file was made at all. The app has one line that makes this workbook.
// Here stand the ways a bank writes such a list, the ways people ask for it, and the tables and requests that this is not for.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-payment-lists-')), home = path.join(dir, 'home')
process.env.DSH_HOME = home
const app = (f) => require(path.join(root, 'app', f)), at = (n) => path.join(dir, n), put = (n, s) => (fs.writeFileSync(at(n), s), n)
const P = app('payment-list.cjs'), W = app('wanted-kind.cjs'), D = app('defects.cjs'), R = app('sheet-results.cjs'), { runPython } = app('local-tools.cjs')
let passed = 0
const failed = [], check = (ok, what, got) => { ok ? passed++ : failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 700))) }, is = (what, got, want) => check(JSON.stringify(got) === JSON.stringify(want), what, got)
const LISTS = {
  'signed.csv': ['Date,Description,Amount\n2026-03-01,Acme Payroll,3200\n2026-03-02,Rent March,-1450.00\n2026-03-04,Whole Foods Market,-142.18\n2026-03-09,Shell Gas,-48.60\n2026-03-15,Birch Studio,450\n', 3650, 1640.78],
  'word.csv': ['Date,Description,Amount,Type\n03/01/2026,Payroll Acme,3200.00,credit\n03/02/2026,Rent,1450.00,debit\n03/14/2026,Netflix,15.49,debit\n03/20/2026,"Smith, Jones & Co",60.00,debit\n', 3200, 1525.49],
  'two.csv': ['Account,1234\nPeriod,March 2026\n\nPosted Date,Details,Paid out,Paid in,Balance\n01 Mar 2026,SALARY ACME,,"2,100.00","3,100.00"\n02 Mar 2026,TESCO STORES,45.10,,"3,054.90"\n03 Mar 2026,TFL TRAVEL,12.80,,"3,042.10"\n04 Mar 2026,TESCO STORES,20.00,,"3,022.10"\n', 2100, 77.9],
  'euro.csv': ['Buchungstag;Verwendungszweck;Betrag\n01.03.2026;Gehalt;3.200,00 €\n02.03.2026;Miete;-1.450,50 €\n14.04.2026;Edeka;-45,10 €\n15.04.2026;Rewe;-20,00 €\n', 3200, 1515.6],
  'costs.csv': ['Date,Item,Category,Cost\n2026-01-03,Printer paper,Office,$24.50\n2026-01-09,Train to Leeds,Travel,$61.00\n2026-02-02,Desk lamp,office,$39.00\n2026-02-11,Hotel Leeds,Travel,"$1,120.00"\n', 0, 1244.5],
  'brackets.tsv': ['Date\tPayee\tAmount\n2026-05-01\tPension\t1,900.00\n2026-05-03\tCity Water Co\t(45.00)\n2026-05-05\tDr. Lee Dentist\t(120.00)\n2026-05-31\tClosing balance\t1,735.00\n', 1900, 165],
}
async function lists() {
  const run = (code) => runPython({ code, cwd: dir })
  for (const [name, [text, plus, minus]] of Object.entries(LISTS)) {
    put(name, text)
    check(P.payments(text), name + ' is a list of payments')
    const ask = `clean ${name} into a monthly budget spreadsheet with totals`, code = P.step([{ file: at(name), as: name }], ask), out = path.parse(name).name + '_budget.xlsx', r = await run(code)
    check(r.exitCode === 0 && r.stdout.includes('Made ' + out), name + ': the line runs', [code, r.stdout, r.stderr]); if (r.exitCode) continue
    // Worked out anew from the finished cells, not taken from what the script printed.
    const cells = D.grids(at(out)), all = cells.find((s) => s.name === 'Transactions'), head = [...all.rows.get(1).values()].map((o) => o.v), sum = head.indexOf('Amount') + 1, list = [...all.rows].filter(([n]) => n > 1).map(([, r]) => Number([...r.values()].at(-1).v)), money = (n) => Math.round(n * 100) / 100
    is(name + ': every payment is there with its sign', [list.length, money(list.filter((n) => n > 0).reduce((a, b) => a + b, 0)), money(-list.filter((n) => n < 0).reduce((a, b) => a + b, 0))], [text.trim().split('\n').filter((l) => /^\d/.test(l) && !/Closing/.test(l)).length, ...(plus ? [plus, minus] : [minus, 0])])
    const top = D.grids(at(out)).find((s) => s.name === 'Summary'), said = [...top.rows.values()].map((r) => [...r.values()].map((o) => (o.f ? '=' + o.x : o.v)).join(' ')).join('\n')
    check(plus ? /Total Income =SUMIF\(/.test(said) && /Total Expenses =-SUMIF\(/.test(said) && /Net =B2-B3/.test(said) : /Total =SUM\(/.test(said), name + ': the totals are formulas', said)
    const usd = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    check((plus ? r.stdout.includes(usd(plus)) && r.stdout.includes(usd(plus - minus)) : true) && r.stdout.includes(usd(minus)), name + ': and it prints the same totals', r.stdout)
    is(name + ': nothing to correct', D.defects(at(out), { asked: ask, about: ask, fresh: true, folder: dir, sources: [at(name)] }), [])
  }
  // What the values of the formulas are, worked out by the app's own reader.
  await R.fill(at('signed_budget.xlsx')); const live = R.worked(at('signed_budget.xlsx')) || ''
  check(/3,?650/.test(live) && /1,?640\.78/.test(live) && /2,?009\.22/.test(live), 'The formulas give income, costs and net', live)
  const more = await run('from fc_budget import budget; budget(["signed.csv", "word.csv"], "both.xlsx", categories={"Birch": "Freelance"}, chart="pie")')
  for (const given of ['open("signed.csv").read()', 'open("signed.csv", "rb").read()', 'open("signed.csv")']) { const r = await run('from fc_budget import budget; budget(' + given + ', "told.xlsx")'); check(r.exitCode === 0 && /1,640\.78/.test(r.stdout), '144: the payments as ' + given, [r.stdout, r.stderr.slice(-300)]) }
  check(more.exitCode === 0 && /all 9 rows of signed\.csv, word\.csv/.test(more.stdout) && D.book(at('both.xlsx')).charts === 1 && /Freelance/.test(JSON.stringify([...D.grids(at("both.xlsx"))[1].rows.values()].map((r) => [...r.values()].map((o) => o.v)))), 'Two files, a category of the person and a chart in one', [more.stdout, more.stderr])
  check(/^Largest expense: [^\n]*\$?1,\d{3}\.\d\d\.$/m.test(more.stdout), '144: the largest cost is named, so nobody has to look for it', more.stdout)
  const bad = await run('from fc_budget import budget; budget("people.csv")'); put('people.csv', 'Name,City\nAnn,Oslo\nBob,Rome\n')
  check(bad.exitCode !== 0 && (await run('from fc_budget import budget; budget("people.csv")')).exitCode !== 0 && !fs.existsSync(at('Budget.xlsx')), 'A file without payments is refused, not guessed')
}
function requests() {
  for (const ask of ['clean this bank export into a real monthly budget spreadsheet with totals', 'clean signed.csv into a real monthly budget spreadsheet with totals', 'make an excel of my spending by category from this', 'turn signed.csv into expenses.xlsx with a pie chart', 'Summarize my expenses in Excel', 'create a budget excel from these transactions called march budget.xlsx', 'Please organize these transactions into an Excel workbook that shows my income and expenses per month']) check(P.wants(ask), 'For this request: ' + ask)
  for (const ask of ['clean this csv', 'make a pdf report of my spending', 'how much did i spend on food?', 'convert this csv to excel', 'build an excel forecast of my income for next year', 'compare my spending of both months in excel', 'remove duplicates from orders.csv and save as xlsx', 'add the rows to my budget.xlsx', 'how do i make a budget in excel?', 'make an invoice in excel for my expenses']) check(!P.wants(ask), 'Not for this one: ' + ask)
  for (const [what, text] of Object.entries({ 'a table of prices': 'Property,Price,Rent\nCedar,420000,3600\nElm,380000,3400\nPine,510000,4100\n', 'a log': '2026-03-01,ok\n2026-03-02,ok\n2026-03-03,ok\n2026-03-04,ok\n', 'people with their birthdays': 'Name,Born,City\nAnn,1990-02-02,Oslo\nBob,1980-02-02,Rome\nCy,1970-02-02,Bonn\n', 'a letter': 'Dear all,\non 2026-03-01 we met.\nBye\nAnn\n' })) check(!P.payments(text), 'No list of payments: ' + what)
  const line = (ask, name = 'signed.csv') => P.step([{ file: at(name), as: name }], ask)
  is('The name of the request is taken', [line('turn signed.csv into expenses.xlsx with a pie chart'), line('clean signed.csv into a budget excel called march budget.xlsx'), line('make a budget spreadsheet from signed.csv')], ['from fc_budget import budget; budget("signed.csv", "expenses.xlsx", chart="pie")', 'from fc_budget import budget; budget("signed.csv", "march budget.xlsx")', 'from fc_budget import budget; budget("signed.csv", "signed_budget.xlsx")'])
  put('prices.csv', 'Property,Price,Rent\nCedar,420000,3600\nElm,380000,3400\nPine,510000,4100\n')
  is('One other table among the files, and it is not for this', [P.first('make a budget spreadsheet from these', [{ file: at('signed.csv') }, { file: at('prices.csv') }]), P.first('make a budget spreadsheet', [])], [null, null])
  const short = P.first('make a budget spreadsheet from this', [{ file: at('signed.csv'), as: 'signed.csv' }]), asks = P.first('make a budget spreadsheet from this, but ask me first about the categories', [{ file: at('signed.csv'), as: 'signed.csv' }])
  check(short.page?.input.code.startsWith('from fc_budget') && short.tool === 'run_python' && !asks.page && /signed\.csv/.test(asks.note), 'The app starts it, unless the person wants to be asked first', [short, asks])
  // The kind of file that is wanted, for all kinds of work and not only for budgets.
  for (const [ext, ask] of [['.xlsx', 'merge jan.csv and feb.csv into one spreadsheet'], ['.xlsx', 'extract the tables of report.pdf into a clean excel file'], ['.docx', 'summarize this pdf in a word document'], ['.pdf', 'combine these notes into a PDF'], ['.xlsx', 'tidy up orders.csv into excel'], ['.xlsx', 'group these tickets by month in a new spreadsheet'], ['.docx', 'consolidate our three reports into a single word document']]) is('Wants a file: ' + ask, W.wanted(ask).map((k) => k.ext[0]), [ext])
  for (const ask of ["summarize what's new in excel", 'summarize the news in Excel', 'explain how to clean a csv in excel', 'summarize this csv', 'count the rows in this excel file', 'merge cells in excel', 'how do i merge these cells in excel?', 'change my name in the word document', 'extract the text from this pdf', 'log my hours to the spreadsheet', 'format this as a list', 'copy my notes into the word file', 'change this in the pdf']) is('Wants none: ' + ask, W.wanted(ask).map((k) => k.ext[0]), [])
}
function calls() {
  const empty = [{ name: 'March', headers: ['Date', 'Amount'], rows: [] }], ask = 'clean signed.csv into a budget spreadsheet with totals'
  check(/rows is \[\]\. The data stands in signed\.csv.*from fc_budget import budget/.test(P.bare(empty, ask, dir)), 'A workbook without one row is sent back with the way to fill it', P.bare(empty, ask, dir))
  check(/The data stands in prices\.csv\. Read it, then write its rows/.test(P.bare(JSON.stringify(empty), 'put prices.csv into a workbook', dir)), 'Also for any other table')
  is('An empty table that was asked for, rows, and a file that is not there', [P.bare(empty, 'make me a monthly budget spreadsheet', dir), P.bare([{ ...empty[0], rows: [['a', 1]] }], ask, dir), P.bare(empty, 'clean gone.csv into a budget spreadsheet', dir)], ['', '', ''])
}
// The first step of a request, as the app prepares it.
async function step() {
  const { prepare } = app('truth.cjs'), tools = ['run_python', 'read', 'doc_analytics', 'write', 'glob'].map((name) => ({ function: { name } })), engine = { state: {}, json: async () => ({}) }
  const go = async (ask, more = {}) => { const turn = {}, body = { messages: [{ role: 'system', content: '' }, { role: 'user', content: ask }], tools }; await prepare({ engine, body, turn, ask, folder: dir, mode: 'work', used: 0, ...more }); return [turn.truth?.page?.input?.code || '', body.tool_choice || ''] }
  is('A file of the project that the request names', await go('clean signed.csv into a real monthly budget spreadsheet with totals'), ['from fc_budget import budget; budget("signed.csv", "signed_budget.xlsx")', 'required'])
  fs.mkdirSync(at('kept'), { recursive: true }); fs.copyFileSync(at('signed.csv'), at('kept/march.csv'))
  is('An attached one', await go('clean this bank export into a real monthly budget spreadsheet with totals', { selected: { question: '' }, attached: ['march.csv'], tables: [{ name: 'march.csv', file: at('kept/march.csv') }] }), ['from fc_budget import budget; budget("march.csv", "march_budget.xlsx")', 'required'])
  is('One of two attached files is no such list', (await go('clean this bank export into a real monthly budget spreadsheet with totals', { selected: { question: '' }, attached: ['march.csv', 'notes.txt'], tables: [{ name: 'march.csv', file: at('kept/march.csv') }] }))[0], '')
  is('Another wish for the same file', (await go('how much did i spend in signed.csv?'))[0], '')
}
async function main() {
  await lists(); requests(); calls(); await step()
  fs.rmSync(dir, { recursive: true, force: true })
  if (failed.length) { for (const f of failed) console.log('FAIL ' + f); process.exitCode = 1; return }
  console.log(`Payment list checks passed: ${passed}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
