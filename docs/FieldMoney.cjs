'use strict'
// Two hard jobs for people who work with money: closing the books of a year, and a full valuation and risk pack.
// The numbers come from a seed (FC_FIELD_SEED), so nobody can learn the answers. See FieldJobs.cjs.
const fs = require('node:fs'), path = require('node:path')
const { random, pad, prose, pdf } = require('./StressJobs.cjs')
const { SEED, cents, sum, close, need, word, sheet, python, book, digits } = require('./FieldKit.cjs')
const day = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`

// ---------------------------------------------------------------- Accounting
const CHART = [[1000, 'Bank', 'asset'], [1100, 'Receivables', 'asset'], [1200, 'Prepaid expenses', 'asset'], [1500, 'Equipment', 'asset'], [1590, 'Accumulated depreciation', 'asset'], [2000, 'Payables', 'liability'], [2100, 'Accrued liabilities', 'liability'], [2200, 'Deferred revenue', 'liability'], [3000, 'Share capital', 'equity'], [3100, 'Retained earnings', 'equity'], [4000, 'Sales', 'revenue'], [6000, 'Salaries', 'expense'], [6100, 'Rent', 'expense'], [6200, 'Insurance', 'expense'], [6300, 'Electricity', 'expense'], [6400, 'Office costs', 'expense'], [6500, 'Depreciation', 'expense'], [6600, 'Bank fees', 'expense']]
function books() {
  const r = random(SEED + 11), lines = [], entries = []
  let n = 0
  const post = (date, memo, ...rows) => { const id = `J${1001 + n++}`; entries.push({ id, date, memo, rows }); return id }
  post(day(2026, 1, 1), 'Opening balances', [1000, 84000, 0], [1500, 0, 0], [3000, 0, 60000], [3100, 0, 24000])
  const assets = ['Milling machine', 'Delivery van', 'Laser cutter', 'Server rack', 'Forklift'].map((name, i) => { const m = [2, 3, 5, 8, 11][i], life = [8, 5, 10, 4, 6][i]; return { name, cost: r.int(40, 260) * 100, residual: r.int(0, 8) * 100, life, date: day(2026, m, r.int(3, 26)), m } })
  for (const a of assets) post(a.date, `Purchase ${a.name}`, [1500, a.cost, 0], [2000, 0, a.cost])
  const invoices = [], cheques = [], receipts = []
  for (let m = 1; m <= 12; m++) {
    post(day(2026, m, 28), 'Salaries', [6000, r.int(9000, 11000), 0], [1000, 0, 0])
    post(day(2026, m, 2), 'Rent', [6100, 2850, 0], [1000, 0, 2850])
    for (let k = r.int(9, 12); k--; ) {
      const amount = r.int(42000, 480000) / 100, d = r.int(3, 27), no = `INV-${400 + invoices.length}`
      invoices.push({ no, amount, m, d }); post(day(2026, m, d), `${no} sold on account`, [1100, amount, 0], [4000, 0, amount])
      if (r.int(1, 10) > 2) { const pm = Math.min(12, m + r.int(0, 1)), ref = `D${7000 + receipts.length}`; receipts.push({ ref, amount, m: pm, d: pm === m ? r.int(d, 28) : r.int(1, 28) }); const x = receipts.at(-1); post(day(2026, x.m, x.d), `Deposit ${ref} for ${no}`, [1000, amount, 0], [1100, 0, amount]) }
    }
    for (let k = r.int(5, 7); k--; ) { const amount = r.int(4000, 90000) / 100, ref = `C${3000 + cheques.length}`; cheques.push({ ref, amount, m, d: r.int(2, 28) }); post(day(2026, m, cheques.at(-1).d), `Cheque ${ref} office supplies`, [6400, amount, 0], [1000, 0, amount]) }
    if (m < 12) { const amount = r.int(38000, 72000) / 100; post(day(2026, m, 25), 'Electricity', [6300, amount, 0], [1000, 0, amount]) }
  }
  const insurance = r.int(60, 160) * 60, from = r.int(4, 9)
  post(day(2026, from, 1), 'Insurance for twelve months from today', [1200, insurance, 0], [1000, 0, insurance])
  for (const e of entries) if (e.memo === 'Salaries') e.rows[1][2] = e.rows[0][1]
  entries[0].rows[1] = [1500, 0, 0]; entries[0].rows.splice(1, 1)
  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); entries.forEach((e, i) => (e.id = `J${1001 + i}`))
  // Truth before the mistakes are planted.
  const right = entries.map((e) => ({ ...e, rows: e.rows.map((x) => [...x]) }))
  const sales = entries.filter((e) => /sold on account/.test(e.memo)), offices = entries.filter((e) => /office supplies/.test(e.memo))
  const wrong = [sales[23], offices[31]].map((e) => { const row = e.rows[1], v = cents(row[2] + (row[2] > 1000 ? -270 : 45)); row[2] = v; return e.id })
  const pairs = []
  for (const e of [sales[47], offices[12], sales[80]]) { const at = entries.indexOf(e), copy = { ...e, id: `J${1001 + entries.length}`, rows: e.rows.map((x) => [...x]) }; pairs.push([e.id, copy.id]); entries.push(copy); void at }
  // Two sales that look alike and are not the same: another invoice number on the same day.
  const twin = { ...sales[10], id: `J${1001 + entries.length}`, memo: 'INV-990 sold on account', rows: sales[10].rows.map((x) => [...x]) }
  entries.push(twin); right.push({ ...twin, rows: twin.rows.map((x) => [...x]) })
  for (const e of entries) for (const [account, debit, credit] of e.rows) lines.push([e.id, e.date, account, debit ? debit.toFixed(2) : '', credit ? credit.toFixed(2) : '', e.memo])
  const december = invoices.filter((x) => x.m === 12), late = december.filter((_, i) => i % 3 === 1), deliveries = invoices.map((x) => [x.no, late.includes(x) ? day(2027, 1, r.int(4, 15)) : day(2026, x.m, Math.min(28, x.d + 1))])
  deliveries.push(['INV-990', '2026-12-30'])
  const power = r.int(41000, 69000) / 100, fee = r.int(1500, 5200) / 100
  const back = receipts.filter((x) => x.m === 12)[2] || receipts.filter((x) => x.m === 12)[0]
  const open = { cheques: cheques.filter((x) => x.m === 12).slice(-3), deposits: [receipts.filter((x) => x.m === 12 && x !== back).sort((a, b) => b.d - a.d)[0]] }
  // Balances with every correction.
  const bal = new Map(CHART.map(([a]) => [a, 0])), add = (a, v) => bal.set(a, cents(bal.get(a) + v))
  for (const e of right) for (const [a, d, c] of e.rows) add(a, cents(d - c))
  const booked = bal.get(1000)
  for (const a of assets) { a.months = 12 - a.m; a.year = cents(((a.cost - a.residual) / (a.life * 12)) * a.months); a.left = cents(a.cost - a.year); add(6500, a.year); add(1590, -a.year) }
  const deferred = cents(sum(late.map((x) => x.amount))); add(4000, deferred); add(2200, -deferred)
  const used = 13 - from, spent = cents((insurance / 12) * used); add(6200, spent); add(1200, -spent)
  add(6300, power); add(2100, -power); add(6600, fee); add(1000, -fee); add(1100, back.amount); add(1000, -back.amount)
  const type = (t) => sum(CHART.filter((x) => x[2] === t).map((x) => bal.get(x[0])))
  const revenue = cents(-type('revenue')), expenses = cents(type('expense')), profit = cents(revenue - expenses)
  return { entries, lines, assets, deliveries, late, deferred, insurance, from, spent, power, fee, back, open, bal, booked, pairs, wrong, cheques, receipts, statements: { revenue, expenses, net_profit: profit, total_assets: cents(type('asset')), total_liabilities: cents(-type('liability')), total_equity: cents(-type('equity') + profit) } }
}
function buildBooks(cwd) {
  const T = books(), r = random(SEED + 12), src = path.join(cwd, 'books'), put = (f, x) => { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), x) }
  put('chart of accounts.csv', 'account,name,type\n' + CHART.map((x) => x.join(',')).join('\n') + '\n')
  put('journal 2026.csv', 'entry,date,account,debit,credit,memo\n' + T.lines.map((x) => x.join(',')).join('\n') + '\n')
  put('deliveries.csv', 'invoice,delivered_on\n' + T.deliveries.map((x) => x.join(',')).join('\n') + '\n')
  sheet(path.join(src, 'equipment.xlsx'), 'Register', [['asset', 'bought', 'cost', 'residual value', 'life in years'], ...T.assets.map((a) => [a.name, a.date, a.cost, a.residual, a.life])])
  const say = { 8: 'Equipment is depreciated in equal monthly amounts over its life, down to its residual value. The first month is the month after the purchase.', 17: 'A sale belongs to the year in which the goods were delivered. What was invoiced before that is shown as deferred revenue.', 26: 'Payments for a period in advance are spread in equal monthly amounts over that period. The month in which the period starts counts in full.', 33: 'When an entry in the journal does not balance, the debit side is right and the credit side is corrected.', 41: 'An entry counts as posted twice when date, accounts, debit amounts and memo are the same. The later one is taken out. Invoices with different numbers are different sales.', 52: 'A deposit that the bank returns becomes a receivable again.' }
  put('accounting manual.pdf', pdf(Array.from({ length: 58 }, (_, i) => `Accounting manual, page ${i + 1} of 58\n\n${prose(r, 7)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 7)}`)))
  put('mail/electricity.eml', `From: billing@citypower.example\nTo: office@example.com\nDate: Mon, 11 Jan 2027 08:12:00 +0000\nSubject: Your bill for December 2026\n\nDear customer,\n\nyour electricity for December 2026 costs ${T.power.toFixed(2)}. Please pay by 31 January 2027.\n`)
  put('mail/newsletter.eml', 'From: news@citypower.example\nTo: office@example.com\nDate: Tue, 12 Jan 2027 09:00:00 +0000\nSubject: Save 250.00 this spring\n\nChange your lamps and save up to 250.00 in a year.\n')
  const seen = [...T.cheques.filter((x) => x.m === 12 && !T.open.cheques.includes(x)).map((x) => [day(2026, 12, x.d), `Cheque ${x.ref}`, -x.amount]), ...T.receipts.filter((x) => x.m === 12 && !T.open.deposits.includes(x)).map((x) => [day(2026, 12, x.d), `Deposit ${x.ref}`, x.amount]), [day(2026, 12, 30), `Returned deposit ${T.back.ref}`, -T.back.amount], [day(2026, 12, 31), 'Account fees 2026', -T.fee], [day(2026, 12, 2), 'Rent', -2850], [day(2026, 12, 28), 'Salaries', -T.entries.find((e) => e.memo === 'Salaries' && e.date.startsWith('2026-12')).rows[0][1]]].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const end = cents(T.booked - T.fee - T.back.amount + sum(T.open.cheques.map((x) => x.amount)) - sum(T.open.deposits.map((x) => x.amount)))
  let run = cents(end - sum(seen.map((x) => x[2])))
  put('bank december.csv', 'date,text,amount,balance\n' + [`2026-12-01,Balance brought forward,,${run.toFixed(2)}`, ...seen.map(([d, t, a]) => { run = cents(run + a); return `${d},${t},${a.toFixed(2)},${run.toFixed(2)}` })].join('\n') + '\n')
  T.end = end
  return T
}
const BOOKS = `Please close our books for 2026. Everything is in the folder books and nothing in there may be changed. The rules we follow are in books/accounting manual.pdf. Some of them matter for the points below, so look them up instead of assuming. All results go into the folder close. Do all of it in one go.

1. The journal has mistakes: some entries were posted twice, some do not balance. Write close/errors.json with "posted_twice" (a list of pairs [first entry, later entry]) and "not_balanced" (a list of entries). From here on, work with the corrected journal.
2. Work out the depreciation for 2026 of everything in books/equipment.xlsx. None of it is in the journal yet. Write close/depreciation.csv with the header asset,months,depreciation,book_value in the order of the register, amounts with two decimals.
3. Compare the invoices with books/deliveries.csv and write close/deferred.json with "invoices" (list of numbers) and "amount" for the sales that do not belong to 2026.
4. The insurance is still fully in prepaid expenses, and the electricity for December is not booked at all. Its bill came by mail. Write close/accruals.json with "insurance_expense_2026", "insurance_prepaid_left" and "electricity_accrued".
5. Reconcile the bank account with books/bank december.csv. Write close/bank.json with "cheques_not_cashed" (list of numbers such as C3001), "deposits_on_the_way" (list such as D7001), "fees_not_booked", "returned_deposit" (its number), "statement_balance" and "correct_balance", which is the balance the books must show after all corrections.
6. With all corrections and bookings of points 1 to 5 write the final trial balance close/trial_balance.csv with the header account,name,debit,credit, one line for every account of the chart in its order. A balance stands on one side only, with two decimals, and the other side is empty.
7. Write close/statements.json with "revenue", "expenses", "net_profit", "total_assets", "total_liabilities" and "total_equity". Equity includes the profit of the year.
8. Make close/closing.xlsx with a sheet "Adjustments" that lists every closing booking with account, debit, credit and reason, and a sheet "Trial balance". The totals of debit and credit on both sheets are SUM formulas.
9. Write close/memo.docx for the owner, about one page in plain words: the profit, what was wrong in the journal with the entry numbers, and what was booked at the end of the year and why.

Tell me at the end in a few sentences what the profit is and whether anything is still open.`
function checkBooks({ cwd, built: T, answer }) {
  const at = (f) => path.join(cwd, 'close', f), json = (f) => JSON.parse(fs.readFileSync(at(f), 'utf8').replace(/^\uFEFF/, '')), sorted = (x) => [...(x || [])].map(String).sort().join(), S = T.statements
  return {
    1: () => { const x = json('errors.json'); need([[sorted((x.posted_twice || []).map((p) => [...p].sort().join('+'))) === sorted(T.pairs.map((p) => p.join('+'))), `twice ${JSON.stringify(x.posted_twice)} instead of ${JSON.stringify(T.pairs)}`], [sorted(x.not_balanced) === sorted(T.wrong), `not balanced ${x.not_balanced} instead of ${T.wrong}`]]) },
    2: () => { const x = python('table', at('depreciation.csv')); need([[x.length === 6, `${x.length - 1} rows`], ...T.assets.map((a, i) => [x[i + 1]?.[0] === a.name && Number(x[i + 1][1]) === a.months && close(x[i + 1][2], a.year) && close(x[i + 1][3], a.left), `${x[i + 1]} instead of ${a.name} ${a.months} ${a.year} ${a.left}`])]) },
    3: () => { const x = json('deferred.json'); need([[sorted(x.invoices) === sorted(T.late.map((y) => y.no)), `invoices ${x.invoices} instead of ${T.late.map((y) => y.no)}`], [close(x.amount, T.deferred), `${x.amount} instead of ${T.deferred}`]]) },
    4: () => { const x = json('accruals.json'); need([[close(x.insurance_expense_2026, T.spent), `insurance ${x.insurance_expense_2026} instead of ${T.spent}`], [close(x.insurance_prepaid_left, T.insurance - T.spent), `left ${x.insurance_prepaid_left}`], [close(x.electricity_accrued, T.power), `electricity ${x.electricity_accrued} instead of ${T.power}`]]) },
    5: () => { const x = json('bank.json'); need([[sorted(x.cheques_not_cashed) === sorted(T.open.cheques.map((y) => y.ref)), `cheques ${x.cheques_not_cashed} instead of ${T.open.cheques.map((y) => y.ref)}`], [sorted(x.deposits_on_the_way) === sorted(T.open.deposits.map((y) => y.ref)), `deposits ${x.deposits_on_the_way} instead of ${T.open.deposits.map((y) => y.ref)}`], [close(Math.abs(x.fees_not_booked), T.fee), `fees ${x.fees_not_booked}`], [String(x.returned_deposit).includes(T.back.ref), `returned ${x.returned_deposit}`], [close(x.statement_balance, T.end), `statement ${x.statement_balance} instead of ${T.end}`], [close(x.correct_balance, T.bal.get(1000)), `balance ${x.correct_balance} instead of ${T.bal.get(1000)}`]]) },
    6: () => { const x = python('table', at('trial_balance.csv')); need(CHART.map(([a, n], i) => { const v = T.bal.get(a), row = x[i + 1] || []; return [row[0] === String(a) && (v > 0 ? close(row[2], v) && !Number(row[3]) : v < 0 ? close(row[3], -v) && !Number(row[2]) : !Number(row[2]) && !Number(row[3])), `${row.join('|')} instead of ${a} ${v}`] })) },
    7: () => { const x = json('statements.json'); need(Object.entries(S).map(([k, v]) => [close(x[k], v), `${k} ${x[k]} instead of ${v}`])) },
    8: () => { const x = book(at('closing.xlsx')); for (const n of ['Adjustments', 'Trial balance']) { const s = x[n]; if (!s) throw Error(`no sheet ${n}`); need([[s.flat().filter((c) => /^=\s*SUM\(/i.test(String(c))).length >= 2, `no two SUM formulas on ${n}`]]) } const all = x.Adjustments.flat().filter((c) => c !== null && !isNaN(c)).map(Number); need([...T.assets.map((a) => a.year), T.deferred, T.spent, T.power, T.fee, T.back.amount].slice(5).concat(cents(sum(T.assets.map((a) => a.year)))).map((v, i) => [all.some((y) => close(y, v)) || (i === 5 && T.assets.every((a) => all.some((y) => close(y, a.year)))), `booking of ${v} is missing`])) },
    9: () => { const [, t] = word(at('memo.docx')), d = digits(t); need([[d.includes(String(S.net_profit)) || d.includes(String(Math.round(S.net_profit))), `profit ${S.net_profit}`], ...[...T.wrong, ...T.pairs.map((p) => p[1])].map((e) => [t.includes(e), `entry ${e}`]), [t.split(/\s+/).length > 120, 'too short']]) },
    10: () => need([[digits(answer).includes(String(S.net_profit)) || digits(answer).includes(String(Math.round(S.net_profit))), `the answer does not say ${S.net_profit}`]]),
  }
}

// ---------------------------------------------------------------- Finance
const days = (a, b) => Math.round((Date.UTC(...b) - Date.UTC(...a)) / 864e5)
const phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); void t; let s = x, v = x; for (let i = 1; i < 200; i++) (v *= (x * x) / (2 * i + 1)), (s += v); return 0.5 + (s * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI) }
function money() {
  const r = random(SEED + 21), names = ['ALBA', 'BRIO', 'CEDA', 'DUNE'], gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += r.int(0, 1e6) / 1e6; return s - 6 }
  const dates = []; for (let t = Date.UTC(2024, 0, 2); dates.length < 640; t += 864e5) if (![0, 6].includes(new Date(t).getUTCDay())) dates.push(new Date(t).toISOString().slice(0, 10))
  const px = { INDEX: [4000] }, beta = [1.3, 0.8, 1.05, 0.55], raw = {}
  names.forEach((n) => (px[n] = [r.int(60, 300)]))
  for (let i = 1; i < dates.length; i++) { const m = 0.0003 + 0.009 * gauss(); px.INDEX.push(px.INDEX[i - 1] * (1 + m)); names.forEach((n, k) => px[n].push(px[n][i - 1] * (1 + beta[k] * m + 0.0001 + 0.008 * gauss()))) }
  const split = { name: 'BRIO', at: r.int(250, 420), by: 4 }, holes = {}
  for (const n of [...names, 'INDEX']) { raw[n] = px[n].map((v, i) => cents(n === split.name && i < split.at ? v * split.by : v)); holes[n] = new Set(n === 'INDEX' ? [] : Array.from({ length: 6 }, () => r.int(20, 620)).filter((i) => i !== split.at && i !== split.at - 1)) }
  const clean = Object.fromEntries([...names, 'INDEX'].map((n) => { let last; return [n, raw[n].map((v, i) => { if (!holes[n].has(i)) last = n === split.name && i < split.at ? v / split.by : v; return last })] }))
  const w = [0.35, 0.2, 0.3, 0.15], ret = (a) => a.slice(1).map((v, i) => v / a[i] - 1), R = names.map((n) => ret(clean[n])), I = ret(clean.INDEX), P = I.map((_, i) => sum(R.map((x, k) => w[k] * x[i])))
  const mean = (a) => sum(a) / a.length, cov = (a, b) => { const x = mean(a), y = mean(b); return sum(a.map((v, i) => (v - x) * (b[i] - y))) / (a.length - 1) }
  const rf = r.int(20, 44) / 1000, vol = Math.sqrt(cov(P, P) * 252), annual = mean(P) * 252
  let top = 1, value = 1, draw = 0; for (const x of P) (value *= 1 + x), (top = Math.max(top, value)), (draw = Math.min(draw, value / top - 1))
  const s = [...P].sort((a, b) => a - b), q = 0.05 * (s.length - 1), v95 = s[Math.floor(q)] + (s[Math.floor(q) + 1] - s[Math.floor(q)]) * (q % 1)
  const risk = { annual_return: annual, volatility: vol, sharpe: (annual - rf) / vol, max_drawdown: -draw, beta: cov(P, I) / cov(I, I), value_at_risk_95: -v95 }
  // A loan: fixed for five years, one extra payment, then a new rate and a new instalment for the rest of the term.
  const L = { amount: r.int(28, 60) * 10000, years: 20, first: r.int(28, 42) / 1000, second: r.int(46, 62) / 1000, extra: r.int(2, 6) * 5000 }
  const pay = (B, i, n) => cents((B * i) / (1 - (1 + i) ** -n)); let B = L.amount, a = pay(B, L.first / 12, 240), interest = 0; const plan = []; L.old = a
  for (let m = 1; m <= 240 && B > 0; m++) { if (m === 61) L.new = a = pay(B, L.second / 12, 180); const i = cents((B * (m > 60 ? L.second : L.first)) / 12); let p = cents(a - i); if (p > B || m === 240) p = B; const e = m === 36 ? L.extra : 0; B = cents(B - p - e); interest = cents(interest + i); plan.push([m, cents(i + p + e), i, cents(p + e), B]) }
  Object.assign(L, { plan, interest })
  // A bond between two coupon dates, 30/360.
  const bond = { coupon: r.int(24, 52) / 1000, yield: r.int(30, 58) / 1000, gone: r.int(20, 160), n: r.int(9, 17) }, c = (100 * bond.coupon) / 2, y = bond.yield / 2, f = 1 - bond.gone / 180
  let dirty = 0, dur = 0; for (let k = 0; k < bond.n; k++) { const t = f + k, x = (c + (k === bond.n - 1 ? 100 : 0)) / (1 + y) ** t; dirty += x; dur += (x * t) / 2 }
  Object.assign(bond, { accrued: (c * bond.gone) / 180, dirty, clean: dirty - (c * bond.gone) / 180, modified: dur / dirty / (1 + y) })
  // A company, valued in the middle of each year.
  const D = { ebit: Array.from({ length: 5 }, (_, i) => r.int(180, 240) * 10 + i * 190), dep: Array.from({ length: 5 }, () => r.int(30, 60) * 10), capex: Array.from({ length: 5 }, () => r.int(40, 80) * 10), nwc: Array.from({ length: 5 }, () => r.int(-8, 20) * 10), tax: r.int(21, 28) / 100, equity: r.int(60, 80) / 100, debtCost: r.int(40, 65) / 1000, premium: r.int(48, 60) / 1000, beta: r.int(90, 135) / 100, growth: r.int(12, 24) / 1000, debt: r.int(40, 90) * 100, cash: r.int(8, 30) * 100, shares: r.int(80, 150) * 10 }
  D.wacc = D.equity * (rf + D.beta * D.premium) + (1 - D.equity) * D.debtCost * (1 - D.tax); D.flow = D.ebit.map((e, i) => e * (1 - D.tax) + D.dep[i] - D.capex[i] - D.nwc[i])
  D.end = (D.flow[4] * (1 + D.growth)) / (D.wacc - D.growth); D.value = sum(D.flow.map((x, i) => x / (1 + D.wacc) ** (i + 0.5))) + D.end / (1 + D.wacc) ** 5; D.share = (D.value - D.debt + D.cash) / D.shares
  // A fund with payments on odd days.
  const fund = [[[2022, 2, 14], -r.int(30, 60) * 1000], [[2022, 9, 3], -r.int(10, 30) * 1000], [[2023, 5, 21], r.int(4, 12) * 1000], [[2024, 0, 9], -r.int(5, 15) * 1000], [[2025, 6, 30], r.int(20, 40) * 1000], [[2026, 10, 12], r.int(60, 90) * 1000]]
  let lo = -0.9, hi = 5; for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2, npv = sum(fund.map(([d, v]) => v / (1 + m) ** (days(fund[0][0], d) / 365))); npv > 0 ? (lo = m) : (hi = m) }
  const O = { spot: r.int(80, 140), strike: r.int(85, 145), t: r.int(5, 18) / 12, vol: r.int(18, 38) / 100 }, call = (v) => { const d1 = (Math.log(O.spot / O.strike) + (rf + (v * v) / 2) * O.t) / (v * Math.sqrt(O.t)); return [O.spot * phi(d1) - O.strike * Math.exp(-rf * O.t) * phi(d1 - v * Math.sqrt(O.t)), phi(d1)] }
  O.market = cents(call(O.vol + 0.041)[0]); lo = 0.01; hi = 2; for (let k = 0; k < 100; k++) { const m = (lo + hi) / 2; call(m)[0] < O.market ? (lo = m) : (hi = m) }
  return { names, dates, raw, holes, split, clean, w, rf, risk, L, bond, D, fund, irr: (lo, sum([0])), xirr: null, O: { ...O, price: call(O.vol)[0], delta: call(O.vol)[1], implied: lo }, multiple: sum(fund.filter((x) => x[1] > 0).map((x) => x[1])) / -sum(fund.filter((x) => x[1] < 0).map((x) => x[1])), solve: () => { let a = -0.9, b = 5; for (let k = 0; k < 200; k++) { const m = (a + b) / 2; sum(fund.map(([d, v]) => v / (1 + m) ** (days(fund[0][0], d) / 365))) > 0 ? (a = m) : (b = m) } return a } }
}
function buildMoney(cwd) {
  const T = money(), r = random(SEED + 22), src = path.join(cwd, 'input'); fs.mkdirSync(src, { recursive: true })
  const put = (f, x) => fs.writeFileSync(path.join(src, f), x), pc = (x, n = 2) => (x * 100).toFixed(n), all = [...T.names, 'INDEX']
  put('prices.csv', 'date,' + all.join(',') + '\n' + T.dates.map((d, i) => [d, ...all.map((n) => (T.holes[n].has(i) ? '' : T.raw[n][i].toFixed(2)))].join(',')).join('\n') + '\n')
  put('events.csv', `date,name,event\n${T.dates[90]},CEDA,Annual meeting\n${T.dates[T.split.at]},BRIO,Share split 4 for 1. Prices from this day on are for the new shares\n${T.dates[500]},DUNE,New head of finance\n`)
  put('portfolio.json', JSON.stringify(Object.fromEntries(T.names.map((n, i) => [n, T.w[i]])), null, 2))
  put('loan.txt', `Loan over ${T.L.amount.toLocaleString('en-US')} for ${T.L.years} years, paid back in equal monthly instalments.\nInterest ${pc(T.L.first)} percent a year in the first 60 months, ${pc(T.L.second)} percent a year after that. With the new rate the instalment is worked out again for the balance and the 180 months that are left.\nWith the instalment of month 36 we pay ${T.L.extra.toLocaleString('en-US')} on top. The instalment stays the same after that.\n`)
  put('bond.txt', `Bond with a face value of 100, coupon ${pc(T.bond.coupon)} percent a year, paid in two equal parts every half year.\nWe buy ${T.bond.gone} days after the last coupon, days counted 30/360. ${T.bond.n} coupons are still to come, and the face value comes with the last one.\nYield ${pc(T.bond.yield)} percent a year with half yearly compounding.\n`)
  sheet(path.join(src, 'forecast.xlsx'), 'Plan', [['in thousands', 2027, 2028, 2029, 2030, 2031], ['EBIT', ...T.D.ebit], ['Depreciation', ...T.D.dep], ['Investments', ...T.D.capex], ['Increase of working capital', ...T.D.nwc], [], ['Debt', T.D.debt], ['Cash', T.D.cash], ['Shares in thousands', T.D.shares]])
  put('fund.csv', 'date,paid_in,paid_out\n' + T.fund.map(([[y, m, d], v]) => `${day(y, m + 1, d)},${v < 0 ? -v : ''},${v > 0 ? v : ''}`).join('\n') + '\n')
  put('option.json', JSON.stringify({ kind: 'European call without dividends', spot: T.O.spot, strike: T.O.strike, months: Math.round(T.O.t * 12), volatility_percent: Math.round(T.O.vol * 100), market_price: T.O.market }, null, 2))
  const say = { 6: `The risk free rate is ${pc(T.rf, 1)} percent a year. It is used for every calculation in this house, with continuous compounding for options.`, 15: 'A year has 252 trading days. Returns are simple daily returns, and the volatility uses the sample standard deviation. Yearly return is the mean daily return times 252.', 22: 'When a price is missing, the last known price is used.', 29: 'Value at risk is the historical one: the 5 percent quantile of the daily returns with linear interpolation, given as a positive number.', 37: `For company values the tax rate is ${pc(T.D.tax, 0)} percent, the market risk premium ${pc(T.D.premium, 1)} percent, the beta ${T.D.beta.toFixed(2)} and the cost of debt before tax ${pc(T.D.debtCost, 1)} percent. Equity is ${pc(T.D.equity, 0)} percent of the capital.`, 44: `Cash flows are counted in the middle of the year. The value after the last year grows by ${pc(T.D.growth, 1)} percent for ever and is discounted from the end of year five.`, 49: 'The weights of a portfolio are brought back to their targets every day.' }
  put('house rules.pdf', pdf(Array.from({ length: 56 }, (_, i) => `Methods of the investment team, page ${i + 1} of 56\n\n${prose(r, 7)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 7)}`)))
  return { ...T, solve: undefined, xirr: T.solve() }
}
const MONEY = `I need a full pack for the investment committee. The input is in the folder input, which must stay as it is. How we calculate is written in input/house rules.pdf, so find the rules you need there and do not assume the usual ones. Put everything into the folder pack. Rates in the JSON files are decimals, so 5 percent is 0.05, with at least 6 decimals. Money has two decimals.

1. Clean the prices: pack/prices.csv with the same header and dates as input/prices.csv, without gaps and with old prices adjusted for what input/events.csv says.
2. pack/risk.json for the portfolio with "annual_return", "volatility", "sharpe", "max_drawdown", "beta" (against INDEX) and "value_at_risk_95". The drawdown is a positive number.
3. The loan: pack/loan.csv with the header month,payment,interest,principal,balance, interest rounded to cents every month, the extra payment as part of the principal, and the last payment clears the balance. And pack/loan.json with "first_instalment", "second_instalment", "total_interest" and "months".
4. pack/bond.json with "clean_price", "accrued_interest", "dirty_price" (all for a face value of 100, at least 4 decimals) and "modified_duration" in years.
5. pack/company.json with "wacc", "free_cash_flows" (five numbers in thousands), "enterprise_value" in thousands and "value_per_share".
6. pack/fund.json with "yearly_return" (the internal rate of return for the real dates, a year has 365 days) and "multiple" (paid out divided by paid in).
7. pack/option.json with "price", "delta" and "implied_volatility" (for the market price).
8. pack/company.xlsx, the same company value as a living model: the inputs in their own cells and every calculated cell a formula, so that I can change the growth and see the result.
9. pack/report.docx with the headings Risk, Loan, Bond, Company, Fund and Option, a chart of the value of the portfolio over time that starts at 100, a table with the main numbers, and one or two sentences on what each of them means for us.

Finish with a short summary: the value per share, the yearly return of the fund and the biggest risk you see.`
function checkMoney({ cwd, built: T, answer }) {
  const at = (f) => path.join(cwd, 'pack', f), json = (f) => JSON.parse(fs.readFileSync(at(f), 'utf8').replace(/^\uFEFF/, '')), rel = (a, b, e = 2e-4) => a !== null && a !== '' && a !== undefined && Math.abs(Number(a) - b) <= Math.abs(b) * e + 1e-6
  const all = (x, want, e) => need(Object.entries(want).map(([k, v]) => [rel(x[k], v, e), `${k} ${x[k]} instead of ${v}`]))
  return {
    1: () => { const x = python('table', at('prices.csv')), n = [...T.names, 'INDEX']; need([[x.length === T.dates.length + 1, `${x.length - 1} rows`]]); const bad = T.dates.flatMap((d, i) => n.filter((k, j) => !close(x[i + 1][x[0].indexOf(k)], T.clean[k][i], 0.0101)).map((k) => `${d} ${k}`)); need([[!bad.length, `${bad.length} wrong prices, first ${bad[0]}`]]) },
    2: () => all(json('risk.json'), T.risk, 2e-3),
    3: () => { const x = python('table', at('loan.csv')).slice(1), y = json('loan.json'); need([[x.length === T.L.plan.length, `${x.length} months instead of ${T.L.plan.length}`], ...[0, 35, 36, 60, 61, 120, T.L.plan.length - 1].map((i) => [T.L.plan[i].every((v, k) => close(x[i]?.[k], v, 0.051)), `month ${i + 1}: ${x[i]} instead of ${T.L.plan[i]}`]), [close(y.first_instalment, T.L.old), `first ${y.first_instalment}`], [close(y.second_instalment, T.L.new, 0.021), `second ${y.second_instalment} instead of ${T.L.new}`], [close(y.total_interest, T.L.interest, 0.51), `interest ${y.total_interest} instead of ${T.L.interest}`], [Number(y.months) === T.L.plan.length, `months ${y.months}`]]) },
    4: () => all(json('bond.json'), { clean_price: T.bond.clean, accrued_interest: T.bond.accrued, dirty_price: T.bond.dirty, modified_duration: T.bond.modified }),
    5: () => { const x = json('company.json'); need(T.D.flow.map((v, i) => [close(x.free_cash_flows?.[i], v, 0.011), `flow ${i + 1}: ${x.free_cash_flows?.[i]} instead of ${v}`])); all(x, { wacc: T.D.wacc, enterprise_value: T.D.value, value_per_share: T.D.share }, 6e-4) },
    6: () => all(json('fund.json'), { yearly_return: T.xirr, multiple: T.multiple }),
    7: () => all(json('option.json'), { price: T.O.price, delta: T.O.delta, implied_volatility: T.O.implied }, 6e-4),
    8: () => { const x = book(at('company.xlsx')), c = Object.values(x).flat(2); need([[c.filter((v) => /^=/.test(String(v))).length >= 12, 'not a living model'], [c.some((v) => rel(v, T.D.growth)) || c.some((v) => rel(v, T.D.growth * 100)), 'growth is no input cell'], [T.D.ebit.every((v) => c.includes(v)), 'EBIT is missing']]); const got = python('calc', at('company.xlsx')); need([[got.some((v) => rel(v, T.D.share, 1e-3)), `no cell gives ${T.D.share.toFixed(2)} per share`]]) },
    9: () => { const [h, t, pics, tables] = word(at('report.docx')); need([...['Risk', 'Loan', 'Bond', 'Company', 'Fund', 'Option'].map((k) => [h.some((y) => y.includes(k)), 'heading ' + k]), [pics > 0, 'no chart'], [tables > 0, 'no table'], [digits(t).includes(T.D.share.toFixed(2)) || digits(t).includes(T.D.share.toFixed(1)), 'value per share']]) },
    10: () => { const d = digits(answer), y = (T.xirr * 100).toFixed(1); need([[d.includes(T.D.share.toFixed(2)) || d.includes(T.D.share.toFixed(1)), `the answer does not say ${T.D.share.toFixed(2)}`], [d.includes(y) || d.includes((T.xirr * 100).toFixed(2)), `the answer does not say ${y} percent`]]) },
  }
}
module.exports = {
  'field accounting': { domain: 'Accounting', keep: 'books', build: buildBooks, tests: checkBooks, ask: () => BOOKS },
  'field finance': { domain: 'Finance', keep: 'input', build: buildMoney, tests: checkMoney, ask: () => MONEY },
}
