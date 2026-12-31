'use strict'
// "Set the car in June to 50 in my costs." Twelve numbers stand in that row without a name beside them, and a small model changed the one for travel. Nobody notices
// a wrong number in a table. So an edit that puts the number of the request into another column than the one it names is turned down, with the line as it should be.
const { pieces, parted } = require('./table-shape.cjs')
const NUMBER = /^-?\s?[$€£]?\s?-?\d[\d.,]*\s?[$€£%]?$/
// These follow from other columns and may change with them.
const FOLLOWS = /\b(?:totals?|sum|net|gross|balance|average|avg|mean|left|remaining|difference|margin|profit)\b/i
// Such a number says which row is meant: "Set invoice 1003 to 500", "Priya's invoice is 500 now".
const LABEL = /(?:^|[\W_])(?:ids?|no|nr|num|numbers?|invoices?|orders?|tickets?|cases?|accounts?|years?|months?|weeks?|days?|dates?|rows?|lines?)$/i
// One word for "tax" and "taxes", "grocery" and "groceries".
const root = (w) => w.replace(/(?<=\p{L}{2})ies$/u, 'y').replace(/(?<=x|ch|sh|ss)es$/, '').replace(/(?<=\p{L}{2}[^s])s$/u, '')
const bare = (s) => String(s).trim().replace(/^"|"$/g, '').trim()
// The words of a heading, without its unit: "Food (EUR)", "food_eur".
const words = (h) => (bare(h).toLowerCase().replace(/\([^)]*\)/g, ' ').match(/\p{L}+|\d+/gu) || []).filter((w, i) => !i || !/^(?:eur|usd|gbp|chf|pct|percent)$/.test(w)).map(root)
// 1,300 and 1300.00 are one number.
const value = (s) => { const n = String(s).replace(/[^\d.,-]/g, '').replace(/[.,]+$/, ''); return Number(/,\d{3}(?!\d)/.test(n) ? n.replaceAll(',', '') : n.replace(',', '.')) }
const numbers = (s) => (String(s).match(/\d[\d.,]*/g) || []).map(value)
// Which number does the request want in which column? "The gym in December to 35", "gym 35": the first number behind the name of a column. There can be an old one before it,
// "from 30 to 35", so one with a "to" goes first. What stands behind the next column belongs to that one. "The car in week 12 was 60" has a number in the name of its row, and
// only right behind "week" that number counts.
function wanted(ask, head, row = '') {
  const out = new Map(), name = numbers(row)
  for (const part of String(ask).split(/(?<=[.!?;])\s+|\n/)) {
    const list = part.toLowerCase().match(/\d[\d.,]*|\p{L}+/gu) || [], nums = [...list.keys()].filter((i) => /^\d/.test(list[i])), named = []
    for (const [c, h] of head.entries()) {
      const own = words(h), at = own.length ? list.findIndex((_, i) => own.every((w, k) => root(list[i + k] || '') === w)) : -1
      if (at >= 0) named.push({ c, at, end: at + own.length })
    }
    for (const { c, end } of named) {
      const next = Math.min(...named.map((x) => x.at).filter((i) => i >= end)), after = nums.filter((i) => i === end || (i > end && !name.includes(value(list[i])))), near = after.filter((i) => i < next), all = near.length ? near : after
      const n = all[0] === end ? end : (all.find((i) => list[i - 1] === 'to') ?? all[0])
      if (n && !out.has(c)) out.set(c, value(list[n]))
    }
  }
  return out
}
// The text of a table before and after an edit, with \n behind each line. Gives back what to say about it, or an empty string.
function strayed(ask, name, before, after) {
  const old = before.split('\n'), now = after.split('\n'), mark = parted(old.filter((l) => l.trim()).slice(0, 60))
  if (!mark || old.length !== now.length) return ''
  const head = pieces(old[0], mark), all = old.slice(1).filter((l) => l.trim()).map((l) => pieces(l, mark)), any = wanted(ask, head), low = String(ask).toLowerCase(), said = (low.match(/\p{L}{3,}/gu) || []).map(root)
  const label = (c) => LABEL.test(bare(head[c]))
  for (const c of any.keys()) if (label(c) && new Set(all.map((r) => bare(r[c]))).size === all.length) any.delete(c)
  if (!any.size) return ''
  const follows = (c) => FOLLOWS.test(bare(head[c]).replace(/_/g, ' '))
  // Nobody speaks of this column, also not in other letters: "mon" for Monday.
  const spoken = (w) => w.length > 2 && said.some((s) => s.startsWith(w) || w.startsWith(s)), silent = (c) => !any.has(c) && !follows(c) && !words(head[c]).some(spoken)
  // One number beside those in the name of the row, and nothing else to do: then every other number that changes is a slip.
  const asked = numbers(low), alone = (row) => !/\b(?:and|also|then|but|too|both|each|every|all)\b/.test(low) && asked.filter((v) => !numbers(row).includes(v)).length === 1
  const wish = (row) => (numbers(row).some((v) => asked.includes(v)) ? new Map([...wanted(ask, head, row)].filter(([c]) => any.has(c))) : any)
  const rows = [], bad = []
  for (const [i, line] of old.entries()) {
    if (line === now[i]) continue
    const a = pieces(line, mark), b = pieces(now[i], mark)
    if (a.length !== head.length || b.length !== head.length) return ''
    const cols = head.map((_, c) => c).filter((c) => a[c].trim() !== b[c].trim())
    if (cols.length) rows.push({ i, line, a, b, cols, row: a.filter((_, c) => !c || label(c)).map(bare).join(' ') })
  }
  for (const r of rows) for (const c of r.cols.filter(silent)) {
    if (!NUMBER.test(bare(r.b[c]))) continue
    // Its number belongs into the column that is named, or it changed beside that one.
    const right = [...wish(r.row)].filter(([n, v]) => value(r.a[n]) !== v && (r.cols.includes(n) ? alone(r.row) && value(r.b[n]) === v : value(r.b[c]) === v)).map(([n]) => n)
    if (right.length) bad.push({ ...r, c, right })
  }
  if (!bad.length) return ''
  const { i, line, a, b, c, cols, right: [to, ...more] } = bad[0], here = bad.filter((x) => x.i === i), wrong = [...new Set(bad.map((x) => bare(head[x.c])))].join(' and ')
  // The line as the request wants it. For "the car in June" the model may have taken August, and then this line would make that row wrong as well. So it is only given for the
  // one row whose name stands in the request more than any other: "May 3" more than May 5.
  const fixed = a.map((v, n) => (n === to ? (cols.includes(n) ? b[n] : b[c]) : v)), named = (cells) => cells.flatMap((x, n) => (!n || label(n) || !NUMBER.test(bare(x)) ? words(x) : [])).filter((w) => spoken(w) || (/^\d/.test(w) && value(w) !== value(fixed[to]) && asked.includes(value(w)))).length, own = named(a)
  const sure = rows.length === 1 && !more.length && !cols.some(follows) && !line.includes('"') && all.filter((r) => named(r) >= own).length === 1
  return `In the row ${bare(a[0]) || i + 1} of ${name} this edit changes ${here.map((x) => `${bare(head[x.c])} from ${bare(a[x.c]) || 'nothing'} to ${bare(b[x.c])}`).join(' and ')}, and the request speaks of ${[to, ...more].map((n) => bare(head[n])).join(' and ')}, which is ${[to, ...more].map((n) => bare(a[n]) || 'empty').join(' and ')} there. Nothing was changed. ${sure ? `This edit does it: old_string "${line}" and new_string "${fixed.join(mark)}".` : `The columns are ${head.map(bare).join(', ')}.`} Only if the request wants ${wrong} changed, send the same edit again.`
}
module.exports = { strayed, wanted }
