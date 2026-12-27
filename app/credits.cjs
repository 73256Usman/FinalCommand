'use strict'
const path = require('node:path')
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
// What the amounts of the table add up to that the request names, before anything is taken off.
function sums(ask, folder) {
  const list = named(ask)
  if (!list.length) return []
  // "This invoice of $900": the amount can stand in the request itself.
  const out = [...String(ask).matchAll(/[$€£]\s?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => +m[1].replace(/,/g, '')).filter((n) => !list.some((x) => x.n === n))
  if (folder) try {
    for (const f of require('./file-place.cjs').named(ask, folder, /\.(?:csv|tsv|xlsx)\b(?!\.\w)/gi).slice(0, 3)) for (const { rows } of require('./defects.cjs').grids(path.resolve(folder, f)).slice(0, 4)) {
      const all = new Map()
      for (const row of rows.values()) for (const [c, o] of row) if (/^-?[$€£]?\d[\d,]*(?:\.\d+)?$/.test(String(o.v).trim())) all.set(c, (all.get(c) || 0) + +String(o.v).replace(/[^\d.-]/g, ''))
      out.push(...all.values())
    }
  } catch {}
  return out
}
function wrong(ask, text, folder = '') {
  const list = named(ask)
  if (!list.length || !text) return ''
  const totals = [...new Set(behind(text, 'total|subtotal|sum|gross|before|costs?'))], nets = [...new Set(behind(text, String.raw`net|after|balance|due|to close|to pay|final|payable`))], off = list.reduce((a, x) => a + x.n, 0), same = (a, b) => Math.abs(a - b) < 0.011
  const known = sums(ask, folder).filter((n) => n > off), minus = (n) => `${[n, ...list.map((x) => x.n)].map(money).join(' - ')} = ${money(n - off)}`, last = 'A credit lowers what is to be paid, also when the request says "add a credit"'
  // Told that an amount was wrong, the credits were taken off once more.
  const twice = known.find((n) => nets.some((x) => same(x, n - 2 * off)) && !nets.some((x) => same(x, n - off)))
  if (twice) return `gives ${money(twice - 2 * off)} as the amount after the credits, so they were taken off twice: the amounts add up to ${money(twice)} before any credit, and ${minus(twice)}. Take each credit off once and in one place only, from the sum of all the amounts, and leave the amounts of the source as they are`
  // The source was changed until the sums fitted to each other, and none of them is the one of the file.
  if (known.length === 1 && nets.length && !nets.some((x) => same(x, known[0]) || same(x, known[0] - off)) && !totals.some((t) => same(t, known[0])) && totals.some((t) => nets.some((x) => same(t - off, x)))) return `gives ${money(nets[0])} as the amount after the credits, but the amounts of the source add up to ${money(known[0])} before any credit, and ${minus(known[0])}. Work it out from the source as it is`
  for (const net of nets) {
    if (totals.some((t) => same(t, net) || same(t - off, net))) continue
    for (const t of totals) for (let way = 1; way < 1 << list.length; way++) {
      const added = list.filter((_, i) => way & (1 << i)), got = t - off + 2 * added.reduce((a, x) => a + x.n, 0)
      if (!same(got, net)) continue
      // 43,500 and 50,500: the costs without the credits are the higher one, when that is what the table adds up to.
      if (known.some((n) => same(n, net))) return `gives ${money(net)} as the amount after the credits, but that is what the amounts add up to before any credit. After them it is ${minus(net)}. ${last}`
      if (added.length === list.length && !known.some((n) => same(n, t))) return `gives ${money(net)} as the amount after the credits, which is more than the ${money(t)} beside it. Look in the source which amount is the one before any credit, and take ${money(off)} off that one, once. ${last}`
      return `gives ${money(net)} as the amount after the credits, and there ${added.map((x) => `the ${x.name} of ${money(x.n)}`).join(' and ')} was added instead of taken off: ${minus(t)}. ${last}`
    }
  }
  // "Net cash to close: $50,500" repeats the sum before any credit, and 85,500 counts a part of the costs once more. The request names nothing else that could change it.
  const only = known.length === 1 && !/[$€£]\s?\d/.test(String(ask).replace(BEFORE, ' ').replace(AFTER, ' ')) ? [...new Set(behind(text, nets.some((x) => same(x, known[0] - off)) ? '(?:net )?(?:cash|amount|balance) (?:due at closing|to close|to pay)' : '(?:net )?(?:cash|amount|balance|total) (?:due at closing|to close|to pay|due|payable)|net (?:cost|price|payable|due)'))] : []
  if (only.length && !only.some((x) => same(x, known[0] - off))) return `gives ${money(only[0])} as the amount after the credits${same(only[0], known[0]) ? ', but that is the sum before any credit' : ', which does not follow from the source'}: ${minus(known[0])}. ${last}`
  return ''
}
module.exports = { named, wrong, sums }
