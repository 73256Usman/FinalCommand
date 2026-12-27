'use strict'
// Issue 137: a calculator page with sliders came out with a slider that moved nothing, a table that showed the same row twelve times, or a number left out.
// The app makes such a page itself now (runtime/python/fc_calc.py), and the model gives the numbers and the formulas (app/calc-plan.cjs).
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), run = require('../app/page-run.cjs'), script = require('../app/page-script.cjs'), { first } = require('../app/calc-plan.cjs')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-calc-page-')), python = path.join(root, 'runtime', 'python', 'python.exe')
let passed = 0
const failed = []
const check = (ok, what, got) => { if (ok) passed++; else { failed.push(what); console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got).slice(0, 700)) } }
let n = 0
function call(args) {
  const f = `p${++n}.html`, r = spawnSync(python, ['-X', 'utf8', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))})\nfrom fc_calc import calculator\ncalculator("${f}", ${args})`], { cwd: temp, encoding: 'utf8', windowsHide: true })
  const at = path.join(temp, f), made = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : ''
  return { made, said: r.stdout, error: /ValueError: (.*)/s.exec(r.stderr)?.[1] || r.stderr, words: made ? run.look(made, temp)?.words || '' : '' }
}
const sound = (what, page) => {
  check(page.made, what + ': the page is made', page.error)
  if (!page.made) return
  check(!script.faults(page.made, temp).length, what + ': its script holds no fault', script.faults(page.made, temp))
  check(!run.tell(page.made, temp).length, what + ': every slider and box moves a result', run.tell(page.made, temp))
  check(!/NaN|undefined|\[object|No result|@[A-Z]+@/.test(page.words), what + ': no empty value is shown', page.words)
}
const RUNWAY = 'inputs={"Cash on hand": 1800000, "Starting MRR": 140000, "Monthly burn": 255000, "Monthly growth (%)": 5.5, "Gross margin (%)": 80}, start={"MRR": "starting_mrr", "Cash": "cash_on_hand"}'
const runway = call(RUNWAY + ', each={"MRR": "MRR * (1 + monthly_growth_pct / 100)", "Gross profit": "MRR * gross_margin_pct / 100", "Cash": "Cash + Gross profit - Monthly burn"}, results={"Cash after 12 months": "last(Cash)", "Runs out in month": "first(Cash < 0)", "MRR in month 12": "MRR"}, chart=["Cash"], title="Runway <plan>"')
sound('a runway', runway)
check(/\$676,121/.test(runway.words) && /1 \$147,700 \$118,160 \$1,663,160/.test(runway.words) && /12 \$266,169/.test(runway.words), 'a runway: the months are worked out one after the other', runway.words)
check(/Cash after 12 months: \$676,121/.test(runway.said) && /never/.test(runway.said), 'a runway: the answer of the call names the same results', runway.said)
check(/1800000/.test(runway.made) && /value="255000"/.test(runway.made) && /Runway &lt;plan&gt;/.test(runway.made) && !/<plan>/.test(runway.made), 'a runway: the given numbers stand in the page, and a title is text')
for (const m of runway.made.matchAll(/type="range"[^>]*min="([^"]+)" max="([^"]+)" step="([^"]+)" value="([^"]+)"/g)) { const [low, high, step, at] = m.slice(1).map(Number), k = (at - low) / step; check(at >= low && at <= high && Math.abs(k - Math.round(k)) < 1e-6, 'a slider can stand on its first value', m[0]) }
const loan = call('inputs={"Loan amount": 350000, "Interest rate (%)": 6.5, "Years": 30}, steps="Years", step="Year", start={"Balance": "loan_amount"}, each={"Balance": "owed(loan_amount, interest_rate_pct, years, year * 12)"}, results={"Monthly payment": "payment(loan_amount, interest_rate_pct, years)", "Interest in total": "payment(loan_amount, interest_rate_pct, years) * years * 12 - loan_amount"}, theme="dark"')
sound('a loan', loan)
check(/Monthly payment \$2,212\.24/.test(loan.words) && /Interest in total \$446,406/.test(loan.words) && / 30 \$0/.test(loan.words) && /data-theme="dark"/.test(loan.made), 'a loan: payment, interest in dollars, nothing owed at the end', loan.words)
const saving = call('inputs={"Deposit": 5000, "Monthly saving": 300, "Interest rate (%)": 4, "Years": 10}, steps="years * 12", start={"Balance": "deposit"}, each={"Interest": "Balance * interest_rate_pct / 100 / 12", "Balance": "Balance + Interest + monthly_saving"}, results={"Final balance": "last(Balance)", "Interest earned": "total(Interest)"}, currency="€"')
sound('savings', saving)
check(/Final balance €51,629/.test(saving.words) && /Interest earned €10,629/.test(saving.words), 'savings: the total of a column, in the currency asked for', saving.words.slice(0, 300))
const tip = call('inputs={"Bill": 84.5, "Tip": 18, "People": 4}, results={"Tip amount": "bill * tip / 100", "Each person pays": "bill * (1 + tip / 100) / people", "Large group": "1 if people >= 6 else 0"}')
sound('a tip', tip)
check(/\$15\.21/.test(tip.words) && /\$24\.93/.test(tip.words) && !/<table>|<canvas/.test(tip.made), 'a tip: no table and no chart where nothing goes on over time', tip.words)
const shop = call('inputs={"Fixed costs": 3000, "Price per cup": 4.5, "Cost per cup": 1.2}, results={"Break-even cups": "ceil(fixed_costs / (price_per_cup - cost_per_cup))", "Margin": "(price_per_cup - cost_per_cup) / price_per_cup"}')
sound('a break-even', shop)
check(/Break-even cups 910/.test(shop.words) && /73\.33%/.test(shop.words), 'a break-even: a count is no money, and a share is shown as percent', shop.words)
// A call that cannot be right makes no page and says why.
const wrong = (what, args, says) => { const r = call(args); check(!r.made && says.test(r.error), what, r.error || 'made a page') }
wrong('a slider that changes nothing', 'inputs={"Cash": 100, "Burn": 5, "Hiring": 3}, start={"Cash": "cash"}, each={"Cash": "Cash - burn"}', /Hiring: moving this slider changes no result/)
wrong('a percent that is used as a number', 'inputs={"Growth": 5.5, "MRR": 100}, each={"MRR": "MRR * (1 + growth)"}', /growth \/ 100/)
wrong('a name that is not known', 'inputs={"Bill": 1}, results={"x": "bil2 * 2"}', /not known\. The names are: bill/)
wrong('a template that was not filled in', 'inputs={"…": 0}, results={"…": "…"}', /real names and numbers/)
wrong('a column that stays the same', 'inputs={"Cash": 5, "Burn": 1}, each={"Cash": "Cash"}, results={"x": "burn * 2"}', /stays the same in every row/)
wrong('a column without a beginning', 'inputs={"Burn": 5}, each={"Cash": "Cash - burn"}', /what it begins with/)
wrong('a division by zero', 'inputs={"Cash": 5}, results={"a": "cash / 0"}', /divided by zero/)
wrong('code in place of a formula', 'inputs={"Cash": 5}, results={"a": "__import__(\'os\').getcwd()"}', /cannot do here/)
// Which requests lead there.
const ask = (s, at = temp) => first(s, at)?.note
const folder = path.join(temp, 'with'); fs.mkdirSync(folder)
fs.writeFileSync(path.join(folder, 'metrics.json'), JSON.stringify({ cash_on_hand: 900000, monthly_burn: 80000, starting_mrr: 20000, monthly_growth_pct: 4, gross_margin_pct: 75, tax_rate: 0.21 }))
const old = new Date(Date.now() - 3600e3); fs.utimesSync(path.join(folder, 'metrics.json'), old, old)
const known = ask('build a runway calculator using the numbers here with sliders and a 24 month projection table', folder) || ''
check(/"Cash on hand": 900000/.test(known) && /"Monthly growth \(%\)": 4/.test(known) && /steps=24, step="Month"/.test(known) && /"Tax rate": 0\.21/.test(known), 'the numbers of the file and the number of months stand in the call', known)
for (const s of ['make me a mortgage calculator with sliders and a yearly table', 'create a tip calculator page', 'can you make a break even calculator?', 'I want a dark savings calculator for 10 years in euros', 'build an interactive ROI calculator with kpi cards', 'write me a freelance hourly rate calculator web page']) check(ask(s), 'is a calculator page: ' + s)
for (const s of ['make a calculator', 'make a scientific calculator with buttons', 'build a loan calculator in excel', 'write a python script for a mortgage calculator', 'fix the runway calculator, the sliders do nothing', 'how does a mortgage calculator work?', 'make a landing page for my mortgage calculator startup', 'build a pricing simulator with sliders in react', 'make a dashboard of my sales', 'a page with an image slider', 'use a mortgage calculator to tell me what I would pay', 'make a budget spreadsheet for July']) check(!ask(s), 'is another job: ' + s, ask(s))
fs.writeFileSync(path.join(folder, 'loan.html'), '<p>mine</p>')
check(!ask('make loan.html a loan calculator with sliders', folder), 'a page that is there is not written over')
fs.writeFileSync(path.join(folder, 'loan_calculator.html'), 'x')
check(/loan_calculator_2\.html/.test(ask('make a loan calculator with sliders', folder)), 'a new page gets a free name')
fs.rmSync(temp, { recursive: true, force: true })
if (failed.length) { console.log(failed.length + ' of ' + (passed + failed.length) + ' failed'); process.exit(1) }
console.log('PASS CalcPageChecks: ' + passed + ' checks')
