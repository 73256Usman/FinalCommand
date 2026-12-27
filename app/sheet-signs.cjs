'use strict'
// "Income =SUM(Transactions!C2:C6)" over a bank export with a minus before every cost is the income less the costs. The signs say which rows are
// which, so nobody has to guess it. The same for a formula that reads an empty column beside the only one with amounts, for "Income - Expenses"
// where the expenses are below zero already, and for a row that neither the income nor the expenses of a summary count.
const S = () => require('./sheet-sums.cjs')
const KEPT = /sav(?:e|ing)|debt|loan|goal|invest|fund|retire|reserve|contingen|buffer|tax|tip|spar|rücklage|kredit|schuld|steuer|transfer/i
const sheetOf = (book, name) => (name === undefined ? undefined : book?.get(name.toLowerCase()))
// The rows of a list that count: below the headings, no totals, a number typed into column k, and no gap between them.
function list(rows, k) {
  const { top, label, number, cell, name } = S().look(rows)
  if (!top || rows.size > 5000) return null
  const all = [...rows.keys()].filter((i) => i > top && !label(i) && number(cell(k, i)) && !cell(k, i).f).sort((a, b) => a - b)
  return all.length > 1 && all.at(-1) - all[0] === all.length - 1 ? { all, from: all[0], to: all.at(-1), value: (i) => +cell(k, i).v, name } : null
}
// What a cell comes to, as far as it is typed or made of plain sums, conditions and + or - between them. Unknown is null.
function value(x, book, own, depth = 0) {
  if (depth > 6 || !/^[^{}#[\]]+$/.test(x)) return null
  const { reads } = S(), cellOf = (o) => (o.sheet === undefined ? own : sheetOf(book, o.sheet))
  const worth = (rows, r, c) => { const o = rows.get(r)?.get(c); if (!o || (!o.f && !o.v)) return 0; if (o.f) return value(o.x, book, rows, depth + 1); return /^-?\d+(?:\.\d+)?$/.test(o.v) ? +o.v : 0 }
  const parts = []
  for (let i = 0, open = 0, start = 0, quote = ''; i <= x.length; i++) {
    const ch = x[i]
    if (quote) { if (ch === quote) quote = ''; continue }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '(') open++
    if (ch === ')') open--
    if (i === x.length || (!open && /[+-]/.test(ch))) { const s = x.slice(start, i).trim(); if (s) parts.push([start && x[start - 1] === '-' ? -1 : 1, s]); start = i + 1 }
  }
  let sum = 0
  for (const [sign, s] of parts) {
    const call = /^(SUM|SUMIFS?|ABS)\((.*)\)$/i.exec(s), places = reads(s)
    let v = null
    if (/^\d+(?:\.\d+)?$/.test(s)) v = +s
    else if (/^\(.*\)$/.test(s)) v = value(s.slice(1, -1), book, own, depth + 1)
    else if (!call) { if (places.length === 1 && places[0].said === s && places[0].c1 === places[0].c2 && places[0].r1 === places[0].r2) { const rows = cellOf(places[0]); v = rows ? worth(rows, places[0].r1, places[0].c1) : null } }
    else if (/^ABS$/i.test(call[1])) { v = value(call[2], book, own, depth + 1); v = v === null ? null : Math.abs(v) }
    else if (/^SUM$/i.test(call[1])) {
      if (places.length && call[2].replace(/"[^"]*"/g, '').split(',').length === places.length && places.every((o) => call[2].includes(o.said)) && !/[()*/]/.test(call[2].replace(/'[^']*'/g, ''))) {
        v = 0
        for (const o of places) { const rows = cellOf(o); if (!rows) return null; for (const [r, row] of rows) if (r >= o.r1 && r <= o.r2) for (const c of row.keys()) if (c >= o.c1 && c <= o.c2) { const w = worth(rows, r, c); if (w === null) return null; v += w } }
      }
    } else {
      // One condition only: a word, or a comparison with zero.
      const many = /^SUMIFS$/i.test(call[1]), words = [...call[2].matchAll(/"([^"]*)"/g)].map((m) => m[1]), test = many ? places[1] : places[0], from = many ? places[0] : places[1] || places[0]
      if (words.length !== 1 || places.length > 2 || !test) return null
      const rows = cellOf(test), word = words[0].trim().toLowerCase(), than = /^([<>]=?|=)?\s*(-?\d+(?:\.\d+)?)$/.exec(word)
      if (!rows || cellOf(from) !== rows || /[*?~]/.test(word)) return null
      v = 0
      for (const [r, row] of rows) if (r >= test.r1 && r <= test.r2) {
        const o = row.get(test.c1), n = o && !o.f && /^-?\d+(?:\.\d+)?$/.test(o.v) ? +o.v : NaN
        if (than ? (than[1] === '<' ? n < +than[2] : than[1] === '>' ? n > +than[2] : than[1] === '<=' ? n <= +than[2] : than[1] === '>=' ? n >= +than[2] : n === +than[2]) : o && o.v.trim().toLowerCase() === word.replace(/^=/, '')) { const w = worth(rows, r, from.c1); if (w === null) return null; v += w }
      }
    }
    if (v === null) return null
    sum += sign * v
  }
  return parts.length ? sum : null
}
// The places of a formula that it adds up: SUM(here), SUMIF(condition,"Rent",here) and a cell alone. A condition is no amount.
function added(x, places) {
  if (/(?<![\p{L}\d_.])(?!(?:SUM|SUMIF|ABS)\()[\p{L}_][\p{L}\d_.]*\(/iu.test(x.replace(/'[^']*'|"[^"]*"/g, ''))) return []
  const tests = [...x.matchAll(/(?<![\p{L}\d_.])SUMIF\(\s*((?:'[^']*'|[^,'])+),/giu)].map((m) => m[1].trim()), seen = [...tests]
  return places.filter((o) => { const i = seen.indexOf(o.said); if (i < 0) return true; seen.splice(i, 1); return false })
}
// The line "Net" of this summary takes the costs away: then they are wanted without their minus.
const takes = (at, r, c) => [...at.rows].some(([i, row]) => i !== r && S().words.NET.test(at.name(i)) && new RegExp(String.raw`-\s*\(?\$?${S().letter(c)}\$?${r}(?!\d)`).test(row.get(c)?.x || ''))
function fault(at, r, c, x, book) {
  if (!book || !x) return null
  const { reads, letter, words, amountsOf } = S(), { sided, side, NET } = words, places = reads(x)
  // A column of another sheet that holds nothing, not even a heading, and only one column of that sheet holds amounts.
  let now = x
  for (const o of added(x, places)) {
    const rows = o.sheet !== undefined && sheetOf(book, o.sheet)
    if (!rows || rows === at.rows || o.c1 !== o.c2 || !rows.size || [...rows.values()].some((row) => row.has(o.c1))) continue
    const { amounts } = amountsOf(rows), a = letter(o.c1)
    if (amounts.length !== 1) return null
    now = now.replace(o.said, o.said.replace(new RegExp(String.raw`(!\$?)${a}(?![A-Z])`, 'i'), `$1${letter(amounts[0])}`).replace(new RegExp(String.raw`(:\$?)${a}(?![A-Z])`, 'i'), `$1${letter(amounts[0])}`))
  }
  const moved = now !== x, own = sided(at.name(r)), again = reads(now), key = again[0]?.sheet, rows = sheetOf(book, key)
  const back = moved ? { what: 'reads a column where nothing stands', sure: true, right: now } : null
  if (NET.test(at.name(r)) && !own) {
    // Income less expenses, where the expenses are below zero already: that adds them up.
    const m = /^\$?([A-Z]{1,3})\$?(\d+)\s*-\s*\$?([A-Z]{1,3})\$?(\d+)$/i.exec(now), column = (l) => [...l.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
    // Two single payments of the list, although this sheet has a line for all income and one for all costs.
    if (again.length === 2 && rows && rows !== at.rows && /^[^(),*/]+-[^(),*/]+$/.test(now) && again.every((o) => o.sheet?.toLowerCase() === key.toLowerCase() && o.c1 === o.c2 && o.r1 === o.r2 && o.c1 === again[0].c1)) {
      const l = list(rows, again[0].c1), line = (s) => { const all = [...at.rows].filter(([i, row]) => i !== r && row.get(c)?.f && sided(at.name(i)) === s).map(([i]) => i); return all.length === 1 ? letter(c) + all[0] : '' }
      if (l && l.all.some((i) => l.value(i) > 0) && l.all.some((i) => l.value(i) < 0) && line(1) && line(-1)) return { what: 'takes one single payment from another and leaves out the rest', sure: true, right: `${line(1)}-${line(-1)}` }
      return back
    }
    if (!m || sided(at.name(+m[2])) !== 1 || sided(at.name(+m[4])) !== -1) return back
    const [p, q] = [[+m[2], column(m[1])], [+m[4], column(m[3])]].map(([i, k]) => { const o = at.cell(k, i); return !o?.f ? null : value(fault(at, i, k, o.x, book)?.right || o.x, book, at.rows) })
    return p > 0 && q < 0 ? { what: 'takes away costs that are below zero already, and so adds them', sure: true, right: now.replace(/\s*-\s*/, '+') } : back
  }
  if (!own || !rows || rows === at.rows || again.some((o) => o.sheet?.toLowerCase() !== key.toLowerCase()) || !/^SUM\([^()]*\)$/i.test(now.replace(/'[^']*'/g, 'x'))) return back
  const k = again[0].c1, l = again.every((o) => o.c1 === k && o.c2 === k) && list(rows, k)
  if (!l) return back
  const read = l.all.filter((i) => again.some((o) => o.r1 <= i && o.r2 >= i)), to = again[0].said.slice(0, again[0].said.lastIndexOf('!') + 1), span = `${to}${letter(k)}${l.from}:${letter(k)}${l.to}`
  if (l.all.some((i) => l.value(i) > 0) && l.all.some((i) => l.value(i) < 0)) {
    // A part of the rows may be one month of two, so only a sum over all of them is certain.
    if (read.length < l.all.length || sided(rows.sheet || key) || !read.some((i) => l.value(i) * own < 0) || (own < 0 && !read.some((i) => l.value(i) < 0))) return back
    // A column says "Income" as well, and it does not mean the same rows: a refund for the groceries is above zero and no income.
    const told = new Set(l.all.flatMap((i) => [...rows.get(i)].filter(([n, o]) => n !== k && !o.f && sided(o.v.trim()) === 1 && o.v.trim().split(/\s+/).length < 3).map(() => i)))
    if (told.size && !l.all.every((i) => told.has(i) === l.value(i) > 0)) return back
    return { what: own > 0 ? 'also adds up the costs, which have a minus on that sheet' : 'also adds up the income, and the costs have a minus on that sheet', sure: true, right: own > 0 ? `SUMIF(${span},">0")` : `${takes(at, r, c) ? '-' : ''}SUMIF(${span},"<0")` }
  }
  // Salary, Consulting | Rent, Groceries, Utilities: the last one is in neither of the two sums.
  if (again.length !== 1 || !read.length || new Set(l.all.map(l.name)).size < l.all.length) return back
  const others = [...at.rows].flatMap(([i, row]) => (sided(at.name(i)) === -own ? [...row.values()].filter((o) => o.f).flatMap((o) => reads(o.x)) : [])).filter((o) => o.sheet?.toLowerCase() === key.toLowerCase() && o.c1 <= k && o.c2 >= k)
  const loose = l.all.filter((i) => !read.includes(i) && !others.some((o) => o.r1 <= i && o.r2 >= i)), end = read.at(-1)
  if (!others.length || others.some((o) => read.some((i) => o.r1 <= i && o.r2 >= i)) || !loose.length || loose.length > read.length + 1 || loose.some((i, n) => i !== end + 1 + n)) return back
  // Savings and debts may be left out on purpose, and a row that is clearly of the other side does not belong here.
  const names = loose.map(l.name)
  // Named by nobody else on this sheet, and every row in between is free.
  if (names.some((n) => KEPT.test(n) || side(n) === -own || [...at.rows.keys()].some((i) => i !== r && at.name(i).trim().toLowerCase() === n.trim().toLowerCase())) || (own > 0 && !names.every((n) => side(n) === 1))) return back
  return { what: `leaves out ${names.slice(0, 3).map((n) => `"${n.slice(0, 40)}"`).join(', ')}, which no line of this sheet counts`, sure: true, right: `SUM(${to}${letter(k)}${read[0]}:${letter(k)}${loose.at(-1)})` }
}
// "Net" may repeat both sums instead of naming their cells: SUM(B2:B3)-SUM(B4:B5). It gets the longer one as well.
function follow(rows, was, now) {
  const inner = (x) => /^SUM\((.*)\)$/i.exec(x)?.[1], [a, b] = [inner(was), inner(now)], out = []
  if (a && b) for (const [r, row] of rows) for (const [c, o] of row) if (o.f && o.x !== was && o.x.replaceAll('$', '').includes(`(${a.replaceAll('$', '')})`)) out.push([r, c, o.x.replaceAll('$', '').replaceAll(`(${a.replaceAll('$', '')})`, `(${b})`)])
  return out
}
module.exports = { fault, value, follow }
