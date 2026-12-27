'use strict'
// Formulas that name things in words. A small model writes =SUM(Fixed!Amount), =INCOME!B2-TOTAL_EXPENSES or =Quantity*Price: a person knows
// what is meant, and Excel knows only cells. Where the workbook has exactly one thing of that name, its cells are put in here.
// rows is a Map of row number to a Map of column number to { v: shown text, f: has a formula, x: formula without = }, as in sheet-sums.cjs.
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const flat = (s) => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const quoted = (s) => (/^[\p{L}_][\p{L}\d_.]*$/u.test(s) && !/^[A-Z]{1,3}\d+$/i.test(s) ? s : `'${s.replaceAll("'", "''")}'`)
const CELL = /^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$|^\$?[A-Z]{1,3}:\$?[A-Z]{1,3}$/i
const only = (list) => (list.length === 1 ? list[0] : undefined)
// The sheet that a short or misspelt name means: "FIXED" for "Fixed Expenses". It has to be the only one.
function sheetOf(said, book) {
  const want = flat(said), all = [...book.keys()]
  if (want.length < 3) return undefined
  const words = (k) => ` ${flat(book.get(k).sheet || k)} `
  return only(all.filter((k) => words(k).trim() === want)) ?? only(all.filter((k) => words(k).startsWith(` ${want} `))) ?? only(all.filter((k) => words(k).includes(` ${want} `))) ?? only(all.filter((k) => words(k).replaceAll(' ', '') === want.replaceAll(' ', '')))
}
// Headings, rows and the span of the data of a sheet.
function plan(rows) {
  const top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v) && !c.f).length >= 2)?.[0] || 0, last = Math.max(0, ...rows.keys())
  const heads = [...(rows.get(top) || [])].filter(([, o]) => !o.f && /\p{L}/u.test(o.v)).map(([c, o]) => ({ c, name: o.v.trim() }))
  const lines = [...rows].filter(([r]) => r > top).map(([r, row]) => ({ r, name: [...row.values()].find((o) => !o.f && /\p{L}/u.test(o.v))?.v.trim() || '' })).filter((l) => l.name)
  const sums = lines.filter((l) => /^\W*(?:(?:sub|grand|overall)[ -]?)?(?:totals?|summe|gesamt)(?!\p{L})/iu.test(l.name)), end = sums.length && sums[0].r > top + 1 ? sums[0].r - 1 : last
  return { top, last, end, heads, lines }
}
// The longest of these names that stands at this place of the formula, written with spaces or with _ and with or without marks around it.
function at(text, list) {
  const found = list.map((o) => {
    const words = o.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    return { o, size: words.length ? new RegExp(`^['"]?${words.join('[^\\p{L}\\p{N}(),+*/=<>!:]{1,4}')}['"]?(?![\\p{L}\\d_.!:(])`, 'iu').exec(text)?.[0].length || 0 : 0 }
  }).filter((f) => f.size)
  const most = Math.max(0, ...found.map((f) => f.size)), best = found.filter((f) => f.size === most)
  return best.length === 1 ? { ...best[0].o, size: most } : undefined
}
// The formula with cells in place of names, or the same formula where that is not certain.
function cells(x, { rows, r, c, book }) {
  if (!x || x.length > 2000) return x
  let out = '', rest = x, own = plan(rows), wrong = false
  // A name in brackets and between commas means the whole column. Beside + or * it means one cell.
  const listed = () => /(?:SUM|AVERAGE|MIN|MAX|MEDIAN|COUNT|SUMIFS?|AVERAGEIFS?|COUNTIFS?|MINIFS|MAXIFS|SUMPRODUCT|COUNTA)\((?:[^()]*,)?\s*$/i.test(out)
  while (rest) {
    let m = /^"[^"]*"/.exec(rest)
    if (m) { out += m[0]; rest = rest.slice(m[0].length); continue }
    if ((m = /^('(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!/iu.exec(rest)) && !/[\p{L}\d_.'"]$/u.test(out)) {
      const said = m[1].replace(/^'|'$/g, '').replaceAll("''", "'"), key = book.has(said.toLowerCase()) ? said.toLowerCase() : sheetOf(said, book), there = key !== undefined && book.get(key), name = there && quoted(there.sheet || key)
      const next = rest.slice(m[0].length), cell = /^\$?[A-Z]{1,3}\$?\d+(?::(?:\$?[A-Z]{1,3})\$?\d+)?(?![\p{L}\d_(])|^\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\p{L}\d_(])/iu.exec(next)
      if (!there) { out += m[0]; rest = next; continue }
      if (cell) { out += (book.has(said.toLowerCase()) ? m[0] : name + '!') + cell[0]; rest = next.slice(cell[0].length); continue }
      const p = plan(there), head = at(next, p.heads), line = !head && at(next, p.lines)
      if (head && listed() && p.end > p.top) { out += `${name}!${letter(head.c)}${p.top + 1}:${letter(head.c)}${p.end}`; rest = next.slice(head.size); continue }
      const numbers = line ? [...there.get(line.r)].filter(([, o]) => o.f || /^-?\d+(?:\.\d+)?$/.test(o.v)).map(([k]) => k) : []
      if (line && numbers.length === 1) { out += `${name}!${letter(numbers[0])}${line.r}`; rest = next.slice(line.size); continue }
      wrong = true
      out += m[0]; rest = next
      continue
    }
    if (/^[\p{L}_[]/u.test(rest) && !/[\p{L}\d_.$!:]$/u.test(out)) {
      const word = /^[\p{L}_][\p{L}\d_.]*/u.exec(rest)?.[0] || ''
      // A function, a cell and a truth value are no names.
      if (!(word && (/^\s*\(/.test(rest.slice(word.length)) || CELL.test(/^[^\s,()+*/<>=&^%-]+/.exec(rest)?.[0] || '') || /^(?:TRUE|FALSE|ABOVE|LEFT)$/i.test(word)))) {
        const open = /^\[+@?\[?/.exec(rest)?.[0] || '', next = rest.slice(open.length), shut = (n) => (open ? /^\]*/.exec(next.slice(n))[0].length : 0)
        const line = r > own.top && !open ? at(next, own.lines.filter((l) => l.r !== r)) : undefined, head = r > own.top ? at(next, own.heads.filter((h) => h.c !== c || listed())) : undefined
        // "Total" as a heading and as a row: the one of which more was named counts, and a tie is not certain.
        const pick = line && head ? (line.size > head.size ? { line } : head.size > line.size ? { head } : {}) : { line, head }
        if (pick.head && !listed() && rows.get(r)?.get(pick.head.c)) { out += letter(pick.head.c) + r; rest = next.slice(pick.head.size + shut(pick.head.size)); continue }
        if (pick.head && listed() && r > own.end && own.end > own.top) { out += `${letter(pick.head.c)}${own.top + 1}:${letter(pick.head.c)}${own.end}`; rest = next.slice(pick.head.size + shut(pick.head.size)); continue }
        if (pick.line && rows.get(pick.line.r)?.get(c)) { out += letter(c) + pick.line.r; rest = next.slice(pick.line.size); continue }
        wrong = true
      }
      const step = word || rest[0]
      out += step; rest = rest.slice(step.length)
      continue
    }
    m = /^(?:'[^']*'!?|[\p{L}\d_.$]+|[^])/u.exec(rest)
    out += m[0]; rest = rest.slice(m[0].length)
  }
  return wrong ? x : out
}
module.exports = { cells, sheetOf, plan }
