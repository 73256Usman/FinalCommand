'use strict'
// "Set the car in June to 50 in my costs." Twelve numbers stand in that row without a name beside them, and a small model changed the one for travel. Nobody notices
// a wrong number in a table. So an edit that puts the number of the request into another column than the one it names is turned down, with the line as it should be, and so is one that puts
// it into a second row.
const { pieces, parted } = require('./table-shape.cjs')
const NUMBER = /^-?\s?[$€£]?\s?-?\d[\d.,]*\s?[$€£%]?$/
// These follow from other columns and may change with them.
const FOLLOWS = /\b(?:totals?|sum|net|gross|balance|average|avg|mean|left|remaining|difference|margin|profit)\b/i
// Such a number says which row is meant: "Set invoice 1003 to 500", "Priya's invoice is 500 now".
const LABEL = /(?:^|[\W_])(?:ids?|no|nr|num|numbers?|invoices?|orders?|tickets?|cases?|accounts?|years?|months?|weeks?|days?|dates?|rows?|lines?)$/i
// What stood there before: "from 45 to 60", "it is 60 and not 45". A date is none, "from 12 May on".
const OLD = /\b(?:(?:and )?not|instead of|from)\W{0,3}\d[\d.,]*(?![-/\d]|(?:st|nd|rd|th)?(?: of)? ?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi
// One word for "tax" and "taxes", "grocery" and "groceries".
const root = (w) => w.replace(/(?<=\p{L}{2})ies$/u, 'y').replace(/(?<=x|ch|sh|ss)es$/, '').replace(/(?<=\p{L}{2}[^s])s$/u, '')
// The real model does not send a change again that was turned down (0 of 22), also when it was right. "The dog food" belongs to the column pets and not to food, "the TV for the kitchen" is
// no kitchen table, and "from August on" is more than August. So nothing is said unless every word of the request is known: as a heading, a row, the file, or one of these.
const KNOWN = new Set(('an the my our your his her their its it this that we you he she me us in on of for to at by up down into is was are were be been has had have went please can could would will should must need want hey ok okay yes no so actually thank wrong set change ' +
  'make put raise bump lower increase decrease reduce correct update fix edit adjust enter write bring now new only just and value number amount price cost payment figure entry cell column row line table file sheet list budget expense csv tsv month week ' +
  'year day date euro dollar pound percent eur usd gbp chf st nd rd th ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday').split(' ').map(root))
const same = (s, w) => s === w || (Math.min(s.length, w.length) > 2 && (s.startsWith(w) || w.startsWith(s)))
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
      // "By 15" is not what will stand there.
      if (n && !out.has(c)) out.set(c, list[n - 1] === 'by' ? NaN : value(list[n]))
    }
  }
  return out
}
// The text of a table before and after an edit, with \n behind each line. Gives back what to say about it, or an empty string. "On": the request that this one goes on with.
function strayed(request, name, before, after, on = '') {
  let ask = String(request).replace(OLD, '')
  const old = before.split('\n'), now = after.split('\n'), mark = parted(old.filter((l) => l.trim()).slice(0, 60))
  if (!mark || old.length !== now.length) return ''
  const head = pieces(old[0], mark)
  // "How much was the gym in December?" "Set it to 35.": the request before it names the column, and its numbers are not the ones to be written.
  if (on && !wanted(ask, head).size) ask = `${on.replace(/\d[\d.,]*|\b(?:how|much|what|which|about|according|did|do|does|spend|spent|pay|paid|tell|show|give|read|check)\b|[.!?;\n]+/gi, ' ')} ${ask}`
  const all = old.slice(1).filter((l) => l.trim()).map((l) => pieces(l, mark)), any = wanted(ask, head), low = ask.toLowerCase(), said = [...new Set((low.match(/\p{L}{2,}/gu) || []).map(root))]
  const label = (c) => LABEL.test(bare(head[c]))
  for (const c of any.keys()) if (label(c) && new Set(all.map((r) => bare(r[c]))).size === all.length) any.delete(c)
  if (!any.size) return ''
  const follows = (c) => FOLLOWS.test(bare(head[c]).replace(/_/g, ' '))
  // Nobody speaks of this column, also not in other letters: "mon" for Monday.
  const spoken = (w) => said.some((s) => same(s, w)), silent = (c) => !follows(c) && !words(head[c]).some(spoken)
  // One number beside those in the name of the row, and nothing else to do: then every other number that changes is a slip.
  const asked = numbers(low), one = !/\b(?:and|(?:month|week|day|year|row|line)s)\b/.test(low), alone = (row) => one && asked.filter((v) => !numbers(row).includes(v)).length === 1
  const wish = (row) => (numbers(row).some((v) => asked.includes(v)) ? new Map([...wanted(ask, head, row)].filter(([c]) => any.has(c))) : any)
  const rows = [], bad = [], title = (cells) => cells.filter((_, c) => !c || label(c)).map(bare).join(' ')
  for (const [i, line] of old.entries()) {
    if (line === now[i]) continue
    const a = pieces(line, mark), b = pieces(now[i], mark)
    if (a.length !== head.length || b.length !== head.length) return ''
    const cols = head.map((_, c) => c).filter((c) => a[c].trim() !== b[c].trim())
    if (cols.length) rows.push({ i, line, a, b, cols, row: title(a) })
  }
  // The words and numbers of the request that stand in the name of a row, without the numbers that this edit writes. The row with the most of them is the one that is meant: "May 3" more than May 5.
  const moved = new Set(rows.flatMap((r) => r.cols.map((c) => value(r.b[c]))))
  const called = (cells) => cells.flatMap((x, n) => (!n || label(n) || !NUMBER.test(bare(x)) ? words(x) : [])), known = new Set([...KNOWN, ...[...head, name.replace(/\.\w+$/, '')].flatMap(words), ...all.flatMap(called)])
  if (!said.every((s) => known.has(s))) return ''
  const speaks = (cells) => called(cells).flatMap((w) => (/^\d/.test(w) ? asked.filter((v) => v === value(w) && !moved.has(v)) : said.filter((s) => same(s, w))))
  const names = all.map(speaks), most = names.reduce((n, x) => Math.max(n, x.length), 0), meant = all.filter((_, i) => names[i].length === most)
  const changes = (r, cols) => `In the row ${bare(r.a[0]) || r.i + 1} of ${name} this edit changes ${cols.map((c) => `${bare(head[c])} from ${bare(r.a[c]) || 'nothing'} to ${bare(r.b[c])}`).join(' and ')}, and the request speaks of `
  // "Change the car in August to 60": that was done, and then the model gave February 60 as well. All that the request says of such a row it says of the one that is meant, too.
  if (one && meant.length === 1) {
    const [x] = meant, its = speaks(x), there = x.join(mark), then = rows.find((r) => r.line === there)?.b
    for (const r of rows) {
      const twice = [...wish(title(x))].filter(([c, v]) => r.cols.includes(c) && value(r.b[c]) === v && value((then || x)[c]) === v).map(([c]) => c)
      if (r.line === there || !twice.length || !speaks(r.a).every((w) => its.includes(w))) continue
      const row = bare(r.a[0]) || r.i + 1, ready = `, where ${twice.map((c) => `${bare(head[c])} is ${bare(x[c])} already`).join(' and ')}. The row ${row} was not changed. Only if the request wants it changed as well`
      return changes(r, twice) + `the row "${there}"${then ? `. Nothing was changed. Only if the request wants the row ${row} changed` : ready}, send the same edit again.`
    }
  }
  for (const r of rows) for (const c of r.cols.filter(silent)) {
    if (!NUMBER.test(bare(r.b[c]))) continue
    // Its number belongs into the column that is named, or it changed beside that one.
    const right = [...wish(r.row)].filter(([n, v]) => (r.cols.includes(n) ? alone(r.row) && value(r.b[n]) === v : value(r.b[c]) === v)).map(([n]) => n)
    if (right.length) bad.push({ ...r, c, right })
  }
  if (!bad.length) return ''
  const { i, line, a, b, c, cols, right: [to, ...more] } = bad[0], here = bad.filter((x) => x.i === i), wrong = [...new Set(bad.map((x) => bare(head[x.c])))].join(' and ')
  // The line as the request wants it. For "the car in June" the model may have taken August, and then this line would make that row wrong as well. So it is only given for the
  // row that is meant.
  const fixed = a.map((v, n) => (n === to ? (cols.includes(n) ? b[n] : b[c]) : v)), sure = !more.length && !cols.some(follows) && !line.includes('"') && meant.length === 1 && speaks(a).length === most && fixed.join(mark) !== line
  return changes(bad[0], here.map((x) => x.c)) + `${[to, ...more].map((n) => bare(head[n])).join(' and ')}, which is ${[to, ...more].map((n) => bare(a[n]) || 'empty').join(' and ')} there. Nothing was changed. ${sure ? `Now send this edit, which changes ${bare(head[to])} from ${bare(a[to]) || 'nothing'} to ${bare(fixed[to])}: old_string "${line}" and new_string "${fixed.join(mark)}".` : `The columns are ${head.map(bare).join(', ')}.`} Only if the request wants ${wrong} changed, send the same edit again.`
}
module.exports = { strayed, wanted, value }
