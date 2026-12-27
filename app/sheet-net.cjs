'use strict'
// "Remaining Balance =B4-B15" right below "Total Income" and "Total Expenses": it takes one income less one cost and leaves out all the others. And
// "Monthly Income ='Budget'!B5" on a summary, where row 5 is the last item and the total stands in row 6. Both look right until numbers come in.
const S = () => require('./sheet-sums.cjs')
const PLUS = /^\P{L}*(?:(?:total|monthly|all|gross|yearly|annual) )*(?:income|revenues?|earnings|credits?|deposits?|money in|einnahmen)\P{L}*$/iu, MINUS = /^\P{L}*(?:(?:total|monthly|all|yearly|annual) )*(?:expenses?|expenditures?|costs?|spending|debits?|withdrawals?|money out|ausgaben|kosten)\P{L}*$/iu
const REST = /^\P{L}*(?:(?:net|total|remaining|final|monthly|current|yearly|annual) )*(?:balance|net|remaining|left(?: ?over)?|difference|surplus|savings|profit|saldo|differenz|(?:net )(?:income|total|savings|cash ?flow|profit))\P{L}*(?:\((?:income|revenue)[^)]*\)\P{L}*)?$/iu
const TOTAL = /(?<!\p{L})(?:totals?|sums?|summe|gesamt\p{L}*)(?!\p{L})/iu
const TERM = /([+-]?)\s*(?:SUM\(\s*)?((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?\$?([A-Z]{1,3})\$?(\d+)(?![\d(:])\s*(\))?/giu
// The cells of "=B2+B3-B4" or "='Income'!B6-SUM('Costs'!B9)", or null when the formula does anything else.
function terms(x) {
  const out = []
  let rest = String(x).trim(), first = true
  while (rest) {
    TERM.lastIndex = 0
    const m = TERM.exec(rest)
    if (!m || m.index || (!first && !m[1]) || /SUM\(/i.test(m[0]) !== !!m[5]) return null
    out.push({ sign: m[1] === '-' ? -1 : 1, to: m[2] || '', sheet: m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'").toLowerCase() : '', c: S().column(m[3].toUpperCase()), r: +m[4] })
    rest = rest.slice(m[0].length).trim()
    first = false
  }
  return out.length ? out : null
}
// book: { lower case name of the sheet: rows }. Gives back [{ key, r, c, x, was, name, same }]; "same": the result is the same as before.
function net(book) {
  const { letter, reads, open } = S(), { sided } = S().words, out = [], ats = new Map([...book].map(([key, rows]) => [key, open(rows)]))
  const cell = (key, r, c) => book.get(key)?.get(r)?.get(c), id = (key, r, c) => `${key}!${r},${c}`
  // Every cell with a value of its own that a cell counts, through other sums as well.
  const reach = (key, r, c, seen = new Set(), leaves = new Set(), deep = 0) => {
    const here = id(key, r, c), o = cell(key, r, c)
    if (seen.has(here) || deep > 6 || seen.size > 4000) return { seen, leaves }
    seen.add(here)
    if (!o?.f) { leaves.add(here); return { seen, leaves } }
    for (const a of reads(o.x)) {
      const to = a.sheet?.toLowerCase() ?? key, rows = book.get(to)
      if (rows) for (const n of rows.keys()) if (n >= a.r1 && n <= a.r2) for (let k = a.c1; k <= Math.min(a.c2, a.c1 + 40); k++) if (rows.get(n).has(k) || a.r1 === a.r2 || n > ats.get(to).top) reach(to, n, k, seen, leaves, deep + 1)
    }
    return { seen, leaves }
  }
  // The row "Total Income" of a sheet, for a cell that is one of the rows it adds up.
  const total = (key, r, c, side) => {
    const at = ats.get(key), rows = book.get(key)
    if (!at) return 0
    const l = [...rows.keys()].filter((n) => n > r && TOTAL.test(at.name(n)) && (sided(at.name(n)) || sided(rows.sheet || key)) === side && /^SUM\(/i.test(rows.get(n).get(c)?.x || '') && reads(rows.get(n).get(c).x).some((a) => !a.sheet && a.c1 <= c && a.c2 >= c && a.r1 <= r && a.r2 >= r))
    return l.length === 1 ? l[0] : 0
  }
  for (const [key, rows] of book) {
    const at = ats.get(key), put = (r, c, x, more) => { const o = rows.get(r).get(c); if (o.x.replace(/\s|\$/g, '').toLowerCase() === x.replace(/\s|\$/g, '').toLowerCase()) return; out.push({ key, r, c, x, was: o.x, name: at.name(r), ...more }); o.x = x }
    // The one line of income on a summary that reads an item of another sheet, and the item has another name.
    for (const [r, row] of rows) {
      const side = PLUS.test(at.name(r)) ? 1 : MINUS.test(at.name(r)) ? -1 : 0
      if (side) for (const [c, o] of row) {
        const t = o.f && terms(o.x)
        if (!t || t.length !== 1 || !t[0].to || t[0].sheet === key || !book.has(t[0].sheet)) continue
        const n = total(t[0].sheet, t[0].r, t[0].c, side)
        if (n) put(r, c, `${t[0].to}${letter(t[0].c)}${n}`, { same: false })
      }
    }
    const lines = (re, before) => [...rows.keys()].filter((n) => n < before && re.test(at.name(n)))
    for (const [r, row] of rows) if (REST.test(at.name(r)) && !(PLUS.test(at.name(r)) && !/\bnet\b/i.test(at.name(r)))) for (const [c, o] of row) {
      const t = o.f && terms(o.x)
      if (!t || t.length < 2 || !t.some((x) => x.sign > 0) || !t.some((x) => x.sign < 0)) continue
      const own = [PLUS, MINUS].map((re) => { const l = lines(re, r).filter((n) => rows.get(n).get(c)?.f); return l.length === 1 ? { key, r: l[0], c, to: '' } : null })
      // Without totals of its own the summary reads those of the other sheets.
      const far = (side) => { const l = [...new Set(t.filter((x) => x.sign === side && x.sheet && x.sheet !== key).map((x) => `${x.sheet}\n${TOTAL.test(ats.get(x.sheet)?.name(x.r) || '') ? x.r : total(x.sheet, x.r, x.c, side)}\n${x.c}\n${x.to}`))]; const [k, n, col, to] = (l[0] || '').split('\n'); return l.length === 1 && +n ? { key: k, r: +n, c: +col, to } : null }
      const [p, m] = own.every(Boolean) ? own : own.some(Boolean) ? [] : [far(1), far(-1)]
      if (!p || !m) continue
      const [plus, minus] = [p, m].map((x) => reach(x.key, x.r, x.c))
      if (!t.every((x) => (x.sign > 0 ? plus : minus).seen.has(id(x.sheet || key, x.r, x.c)))) continue
      const have = new Set(t.flatMap((x) => [...reach(x.sheet || key, x.r, x.c).leaves])), all = new Set([...plus.leaves, ...minus.leaves])
      put(r, c, [p, m].map((x) => `${x.to}${letter(x.c)}${x.r}`).join('-'), { same: have.size === all.size && [...all].every((x) => have.has(x)) })
    }
  }
  return out
}
// "Income", "Expenses" and "Remaining =B2-B3" on a summary, with nothing beside the first two: their totals stand on the other sheets.
// tables: [{ name, headers, list }], and a cell of "list" gets its formula. Gives back what was put in.
function linked(tables) {
  const { letter } = S(), { sided, AMOUNTS, UNIT, NET } = S().words, none = (v) => v === '' || v === null || v === undefined, said = [], word = (v) => String(v ?? '').trim()
  if (tables.length < 2 || tables.length > 12) return said
  const money = (t) => t.headers.flatMap((h, c) => (c && AMOUNTS.test(h) && !UNIT.test(h) ? [c] : [])), to = (name) => `'${word(name).slice(0, 31).replaceAll("'", "''")}'!`
  const ends = tables.flatMap((t, n) => (t ? t.list.flatMap((r, i) => (TOTAL.test(word(r[0])) && r.some((v) => /^=\s*SUM\(/i.test(v)) ? [{ n, i, side: sided(word(r[0])) || sided(word(t.name)) }] : [])) : []))
  for (const [n, t] of tables.entries()) {
    if (!t?.headers.length) continue
    const net = t.list.find((r) => NET.test(word(r[0])) && r.some((v) => /^=/.test(v)))
    if (net) for (const [i, r] of t.list.entries()) {
      const side = PLUS.test(word(r[0])) ? 1 : MINUS.test(word(r[0])) ? -1 : 0, end = side ? ends.filter((e) => e.side === side && e.n !== n) : []
      if (end.length !== 1) continue
      const from = tables[end[0].n], cols = money(from).filter((c) => /^=/.test(from.list[end[0].i][c]))
      for (let c = 1; c < t.headers.length; c++) {
        // Only a cell that the last line reads: anything else may be for the person to fill in.
        if (!none(r[c]) || !net.some((v) => /^=/.test(v) && new RegExp(`(?<![A-Z!$])\\$?${letter(c + 1)}\\$?${i + 2}(?!\\d)`, 'i').test(v))) continue
        const same = cols.filter((k) => word(from.headers[k]).toLowerCase() === word(t.headers[c]).toLowerCase()), k = same.length === 1 ? same[0] : cols.length === 1 ? cols[0] : -1
        if (k < 0) continue
        while (r.length <= c) r.push('')
        r[c] = `=${to(from.name)}${letter(k + 1)}${end[0].i + (from.headers.length ? 2 : 1)}`
        said.push(`${word(t.name) || 'Sheet'}!${letter(c + 1)}${i + 2} ${r[c]}`)
      }
    }
  }
  return said
}
module.exports = { net, terms, linked }
