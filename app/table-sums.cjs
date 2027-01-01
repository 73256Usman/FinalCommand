'use strict'
// A small model adds up in its head and is mostly wrong: on a real PC, 22 of 60 answers about the sums of a budget had every number right. So the app
// adds up a small table that was read, and the model only has to find the sum.
// A sum that means nothing would be told just the same. So balances and weights are not added up, nor income to costs, nor a plan to what was spent.
const { side, INCOME, UNIT, NET, LEFTOVER, AMOUNTS, SUMMARY } = require('./sheet-sums.cjs').words
const { day, yearless } = require('./list-values.cjs')
const word = (list) => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, 'iu')
const CELL = /^[$€£]?(-?(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?) ?[$€£]?$/, PERIOD = /^\W*(?:year|quarter|month|week|day|jahr|quartal|monat|woche|tag)\W*$/i
// What adds up and is no cost, what stands beside the costs without being one of them, and what never adds up.
const COUNTED = word('steps|calories|kcal|hours|minutes|days|nights|km|miles|distance|lit(?:er|re)s?|gallons|kwh|sold|visitors|people|persons|guests|adults|children|pages|points|units|pieces|quantity|qty|schritte|stunden|tage|personen|menge|anzahl|(?:19|20)\\d\\d')
const APART = word('plan(?:ned)?|budget(?:ed)?|actuals?|goal|target|expected|estimated?|old|new|soll|ist|saved|savings?|paid|payments?|bezahlt|eur|euros?|usd|dollars?|gbp|chf|[$€£]')
const NEVER = word('rating|stars?|size|weight|height|level|rank|speed|position|area|population|rooms?|floor|grades?'), BACK = word('refund\\p{L}*|cash ?back|reimburse\\p{L}*|credit(?! card)|deposits?|received|erstattung\\p{L}*')
// Money that may have come in just as well as gone out, and the names of a list that holds nothing but costs.
const EITHER = word('sales$|turnover|pension|benefits?|commissions?|interest|tips|allowance|alimony|child support|stipend|scholarship|inheritance|winnings|payouts?|employer|(?:client|customer)s? payments?|payments? from|umsatz|rente|kindergeld')
const SPENT = word('costs?|expenses?|spent|spending|bills?|price|paid|ausgaben|kosten|rechnungen')
// The names stand in the app's own line, so a cell that holds a sentence ("Food. Everything together: 9") is none.
const NAME = (s) => s && s.length < 41 && !/:|\p{L}{4}[.!?] |[.!?] (?:\S+ ){2}\S/u.test(s)
const month = (d) => Math.floor(d / 100) % 100, named = (d) => new Date(Date.UTC(2000, month(d) - 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })
// The cells of a column as the names of its groups: a date gives its month. Nothing where that cannot be told: 03/04 is in March or in April, unless
// another day of the column tells. "Torn": a date stands in some of the rows, and in the others none.
function groups(list) {
  if (list.every((s) => /^(?:19|20)\d\d$/.test(s))) return { list, time: 'year', days: list.map((s) => s * 1e4) }
  const all = [(s) => day(s, false), (s) => (/^\d+\./.test(s) ? NaN : day(s, true)), yearless].map((f) => list.map(f)), read = all.filter((l) => l.every(month))
  if (!read.length || read.some((l) => l.some((d, i) => month(d) !== month(read[0][i])))) return list.every((s) => /^\d/.test(s)) ? null : { list, torn: all.flat().some(month) }
  const years = new Set(read[0].map((d) => Math.floor(d / 1e4))).size > 1
  return { list: read[0].map((d) => named(d) + (years ? ' ' + Math.floor(d / 1e4) : '')), time: 'month', days: read[0] }
}
// What the columns and the rows of a small table are, and what of it adds up. Nothing where no sum would mean anything.
function sorted(lines, file) {
  // Excel writes ",,," for the empty rows below a table.
  const rows = lines.filter((r) => Object.values(r).some((v) => v.trim()))
  if (rows.length < 2) return null
  const at = (r, h) => r[h].trim(), value = (r, h) => (at(r, h) ? Number(CELL.exec(at(r, h))?.[1]) : 0), said = (h) => h.replace(/_/g, ' '), heads = Object.keys(rows[0])
  const own = (h) => [COUNTED, APART].some((x) => x.test(said(h))), known = (h) => side(said(h)) || own(h) || (AMOUNTS.test(said(h)) && !/value/i.test(h))
  const names = heads.filter((h, i) => PERIOD.test(h) || !rows.some((r) => at(r, h)) || rows.some((r) => Number.isNaN(value(r, h))) || (!i && !known(h) && !UNIT.test(said(h)))), numbers = heads.filter((h) => !names.includes(h))
  const key = new Map(names.map((h) => [h, groups(rows.map((r) => at(r, h)))])), when = names.filter((h) => !key.get(h) || key.get(h).time)
  const split = (list, h) => { const m = new Map(); for (const r of list) { const k = key.get(h).list[rows.indexOf(r)]; m.set(k, [...(m.get(k) || []), r]) } return m }
  // In a list of expenses the interest and the tips are costs as well, and a salary may be one that was paid to somebody.
  const spent = (s) => SPENT.test(said(s)) && ![INCOME, EITHER, /sales/i].some((x) => x.test(said(s))), open = (s) => !spent(file) && !side(s) && EITHER.test(s)
  const coins = (hs) => new Set(rows.flatMap((r) => hs.map((h) => at(r, h).replace(/[^$€£]/g, ''))).filter(Boolean)).size
  // Beside the rent, "phone" is what the phone costs. A price adds up in a plain list of things.
  const adds = (h, s, n) => ((!UNIT.test(s) && !/preis/i.test(s)) || /^minutes$/i.test(s) || (/^(?:\w+ )?phone(?: bill)?$/i.test(s) && n.every((x) => x < 1e4)) || (/^(?:price|preis)$/i.test(s) && numbers.length === 1 && !when.length)) && ![NET, LEFTOVER, NEVER].some((x) => x.test(s)) && coins([h]) < 2 && !(n.some((x) => x < 0) && n.some((x) => x > 0))
  const usable = numbers.filter((h) => adds(h, said(h), rows.map((r) => value(r, h))))
  // Costs beside each other: then a row adds up as well.
  const money = usable.filter((h) => side(said(h)) <= 0 && !own(h)), beside = coins(money) < 2 ? money : [], alike = beside.length > 1 && beside.filter((h) => side(said(h))).length > beside.length / 2 && !numbers.some((h) => SUMMARY.test(said(h)) || open(said(h)))
  const cols = usable.filter((h) => known(h) || /^(?:price|preis)$/i.test(h) || alike), all = beside.length === numbers.length
  // Money that stands in the table and not in these sums: the cat beside the rent, a price beside its tax, food with a refund in it. Then no sum is that of everything.
  const gap = !cols.some((h) => SUMMARY.test(said(h))) && numbers.some((h) => !cols.includes(h) && !own(h) && ![NET, LEFTOVER, NEVER].some((x) => x.test(said(h))) && (/price|preis/i.test(h) ? !cols.some((c) => AMOUNTS.test(said(c)) && !own(c)) : !UNIT.test(said(h))))
  const add = (list, hs) => list.flatMap((r) => hs.map((h) => value(r, h))).reduce((a, b) => a + b, 0).toFixed(Math.max(...list.flatMap((r) => hs.map((h) => /\.(\d+)/.exec(at(r, h))?.[1].length || 0))))
  // What came in is no cost (1), a row of totals stands in the table already (2), and of some money nobody can tell whether it came in (3).
  const kind = (r) => { const said = names.map((h) => at(r, h)), some = (...list) => said.some((s) => list.some((x) => x.test(s))); return some(SUMMARY, NET, LEFTOVER) ? 2 : some(BACK) ? 3 : said.some((s) => side(s) > 0) ? 1 : said.some(open) && !numbers.every(spent) ? 3 : 0 }
  if (!cols.length || !heads.every((h) => NAME(h) && (!/^\d+$/.test(h) || COUNTED.test(h))) || names.some((h) => /currency|währung|^\W*units?\W*$/i.test(h) && new Set(rows.map((r) => at(r, h))).size > 1)) return null
  if (rows.some((r) => kind(r) === 1) && [file, ...numbers].some(spent)) return null
  return { rows, names, numbers, usable, cols, gap, beside, alike, all, key, when, at, said, own, add, split, kind }
}
// rows: [{ month: 'October', rent: '1200' }, ...] of this file. Gives one line, or nothing.
function sums(lines, file = '', t = sorted(lines, file)) {
  if (!t) return ''
  const { rows, names, cols, beside, alike, all, key, when, add, split, kind } = t
  const each = (list) => cols.map((h) => `${h} ${add(list, [h])}`).join(', '), total = (list) => (alike ? add(list, beside) : cols.length < 2 ? add(list, cols) : `(${each(list)})`)
  const part = (list, only) => {
    const many = (h) => split(list, h).size, clear = when.length < 2 && when.every((h) => key.get(h) && split(rows, h).size < 13), first = (h) => alike && h === names[0]
    const by = !clear ? [] : [...when, ...names.filter((h) => !when.includes(h))].filter((h) => many(h) > 1 && many(h) < 13 && (many(h) < list.length || when.includes(h) || first(h)) && [...split(list, h).keys()].every(NAME))
    // "Groceries in November": the sum of the groceries has its months beside it, or the model takes that of the whole month.
    const inside = (l, h) => (h !== by[0] ? [...split(l, by[0])].map(([k, x]) => `${k} ${total(x)}`).join(', ') : alike && l.length > 1 ? each(l) : '')
    // Of twelve months the model told the first and the last one as the lowest and the highest. "Highest: Shell" it could take for the dearest purchase, so only months have that.
    const ends = (time, l) => (!time || l.length < 5 || !(alike || cols.length < 2) ? [] : [['Lowest', Math.min], ['Highest', Math.max]].flatMap(([w, f]) => { const at = l.filter(([, n]) => +n === f(...l.map((x) => +x[1]))); return at.length > 1 ? [] : `. ${w} ${time}: ${at[0].join(' ')}` }))
    const line = (h) => {
      const l = [...split(list, h)], { time } = key.get(h)
      return `By ${time || h}${alike ? `, ${all ? 'all columns' : beside.join(' + ')} together` : ''}: ${l.map(([k, x]) => `${k} ${total(x)}${inside(x, h) && ` (${inside(x, h)})`}`).join(', ')}${ends(time, l.map(([k, x]) => [k, total(x)])).join('')}`
    }
    return [...(only || list.length < 2 ? [] : [each(list)]), ...by.filter((h) => (many(h) < list.length || first(h)) && (alike || cols.length < 2 || h === by[0])).map(line), ...(alike && !only ? [`${all ? 'Everything' : beside.join(' + ')} together: ${total(list)}`] : [])].join('. ')
  }
  const [costs, income, rest] = [0, 1, 2].map((k) => rows.filter((r) => Math.min(kind(r), 2) === k)), whole = `Added up by the app, all ${rows.length} rows: `
  const both = costs.length && income.length && !rest.length, came = both && part(income), text = rest.length ? alike && part(rows, true) : part(costs.length ? costs : rows)
  const line = !text ? '' : both ? `Added up by the app, the ${costs.length} rows without income: ${text}.${came && ` Income: ${came}.`}` : `${whole}${text}.`
  return line.length < 1500 ? line : both || rest.length ? '' : `${whole}${each(rows)}.`
}
module.exports = { sums, sorted, NAME, COUNTED, PERIOD }
