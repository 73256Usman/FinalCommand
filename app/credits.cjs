'use strict'
// "Reconcile the costs with the $4,500 inspection credit, add a $2,500 roof credit": the script took one of them off and added the other one, because the request
// says "add". A credit lowers what is to be paid, whatever the verb is.
const SUM = String.raw`[$€£]?\s?(\d[\d,]*(?:\.\d+)?)(k)?\s?(?:[$€£]|usd|eur|gbp|dollars?|euros?|pounds?)?`, WORD = String.raw`(?:credits?|discounts?|rebates?|refunds?|deductions?|allowances?|concessions?|gutschrift(?:en)?|rabatte?|nachlass)`
const BEFORE = new RegExp(String.raw`(?<![\w.,-])${SUM}\s+((?:(?!and\b|or\b|with\b|the\b)[\p{L}-]+\s+){0,3}${WORD})(?!\p{L})`, 'giu'), AFTER = new RegExp(String.raw`(?<!\p{L})((?:[\p{L}-]+\s+)?${WORD}) (?:of|over|von) ${SUM}(?!\s?%|\w)`, 'giu')
// Who gets money looks at it from the other side.
const PAYS = /\b(?:costs?|clos(?:e|ing)|invoices?|bills?|prices?|pay(?:able|ment)?|owe[ds]?|due|fees?|purchase|order|quote|expenses?|charges?)\b/i, GETS = /\b(?:income|revenue|proceeds|payout|earnings|seller|refund me)\b/i
const value = (n, k) => +String(n).replace(/,/g, '') * (k ? 1000 : 1), money = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
function named(ask) {
  const s = String(ask || '').slice(0, 6000), out = []
  if (!PAYS.test(s) || GETS.test(s)) return []
  for (const m of s.matchAll(BEFORE)) out.push({ n: value(m[1], m[2]), name: m[3].trim(), at: m.index })
  for (const m of s.matchAll(AFTER)) if (!out.some((x) => Math.abs(x.at - m.index) < 40 && x.n === value(m[2], m[3]))) out.push({ n: value(m[2], m[3]), name: m[1].trim(), at: m.index })
  return out.filter((x) => x.n > 0).slice(0, 5)
}
// The numbers that stand behind a word such as "total" or "net", in a sentence or in the cell beside it.
const behind = (text, words) => [...String(text).matchAll(new RegExp(String.raw`(?<!\p{L})(?:${words})(?!\p{L})[^\d]{0,60}?(\d[\d,]*(?:\.\d+)?)(k)?(?!\s?%|[\d-])`, 'giu'))].map((m) => value(m[1], m[2]))
function wrong(ask, text) {
  const list = named(ask)
  if (!list.length || !text) return ''
  const totals = [...new Set(behind(text, 'total|subtotal|sum|gross|before|costs?'))], nets = [...new Set(behind(text, String.raw`net|after|balance|due|to close|to pay|final|payable`))], off = list.reduce((a, x) => a + x.n, 0), same = (a, b) => Math.abs(a - b) < 0.011
  for (const net of nets) {
    if (totals.some((t) => same(t, net) || same(t - off, net))) continue
    for (const t of totals) for (let way = 1; way < 1 << list.length; way++) {
      const added = list.filter((_, i) => way & (1 << i)), got = t - off + 2 * added.reduce((a, x) => a + x.n, 0)
      if (same(got, net)) return `gives ${money(net)} as the amount after the credits, and there ${added.map((x) => `the ${x.name} of ${money(x.n)}`).join(' and ')} was added instead of taken off: ${[t, ...list.map((x) => x.n)].map(money).join(' - ')} = ${money(t - off)}. A credit lowers what is to be paid, also when the request says "add a credit"`
    }
  }
  return ''
}
module.exports = { named, wrong }
