'use strict'
// A table to fill in, and what a small model writes into it. It puts "=SUM(B2:B10)" into the cells that the person is going to fill in, lets a
// heading such as "Income" add up itself, or counts the rows of its totals wrongly. Told so, it sends the same call again, and in the end there
// was no file at all. The cells for the person are emptied here, and what belongs into the totals is worked out by sheet-sums.cjs.
const S = () => require('./sheet-sums.cjs')
const none = (v) => v === '' || v === null || v === undefined, isFormula = (v) => typeof v === 'string' && /^=/.test(v)
// The rows that stand below a heading such as "Income" and belong to it: up to an empty row, a total or the next heading.
function block(at, r) {
  const { sided, side, NET } = S().words, mine = sided(at.name(r)), out = []
  // "Other income" between the rows is one of them. A heading stands first in its part.
  if (!mine || at.label(r) || NET.test(at.name(r)) || (r - 1 > at.top && at.name(r - 1))) return out
  // "Fixed Expenses" and "Variable Expenses" below each other are two rows of a summary.
  const last = (n) => n.trim().toLowerCase().split(/\s+/), own = last(at.name(r))
  for (let i = r + 1; at.name(i) && !at.label(i) && !NET.test(at.name(i)); i++) {
    const n = last(at.name(i))
    if (own.length > 1 && n.length > 1 && n.at(-1) === own.at(-1) && !/^(?:monthly|weekly|yearly|annual|total|other|all)$/.test(own[0]) && !/^(?:other|misc\p{L}*)$/u.test(n[0])) return []
    if (side(at.name(i)) === -mine || (sided(at.name(i)) === -mine)) return []
    out.push(i)
  }
  return out.length > 1 ? out : []
}
// What the heading of a part and the line "Net" below the parts have to hold in this column, or "" where that is not certain.
function due(at, r, c) {
  const { sided, NET } = S().words, { letter } = S(), l = letter(c), own = block(at, r)
  if (own.length) return own.some((i) => at.cell(c, i) && !at.number(at.cell(c, i))) ? '' : `SUM(${l}${own[0]}:${l}${own.at(-1)})`
  if (!NET.test(at.name(r))) return ''
  const lines = (mine) => [...at.rows.keys()].filter((i) => i > at.top && i < r && sided(at.name(i)) === mine && (block(at, i).length || (at.label(i) && at.cell(c, i)?.f)))
  const [plus, minus] = [lines(1), lines(-1)]
  if (plus.length !== 1 || minus.length !== 1) return ''
  const costs = block(at, minus[0]).map((i) => at.cell(c, i)).filter((o) => o && !o.f)
  // Costs that are typed as -900 are already taken away.
  return `${l}${plus[0]}${costs.length && costs.every((o) => +o.v < 0) ? '+' : costs.some((o) => +o.v < 0) ? '?' : '-'}${l}${minus[0]}`.replace(/.*\?.*/, '')
}
// Headings and nets that add up themselves, only empty cells or other rows: [{ r, c, x }].
function headed(rows) {
  const { open, RANGE, column } = S(), at = open(rows), out = []
  for (const [r, row] of rows) for (const [c, o] of row) {
    const m = RANGE.exec(o.x || ''), full = m && column(m[1]) === c && column(m[3]) === c
    if (!full || r <= at.top) continue
    const x = due(at, r, c)
    if (!x || x === o.x.replaceAll('$', '')) continue
    // A net is only put right where its sum finds no number, or itself.
    if (block(at, r).length || (+m[2] <= r && +m[4] >= r) || !Array.from({ length: Math.min(+m[4], 5000) - m[2] + 1 }, (_, i) => +m[2] + i).some((i) => at.number(at.cell(c, i)))) out.push({ r, c, x })
  }
  // Every row has its sum at the end, only the headings and the net have none.
  if (out.length) for (const r of new Set(out.map((o) => o.r))) {
    const c = Math.max(...out.filter((o) => o.r === r).map((o) => o.c)) + 1, from = Math.min(...out.filter((o) => o.r === r).map((o) => o.c))
    const items = [...rows].filter(([i, row]) => i > at.top && i !== r && row.get(c)?.x && RANGE.exec(row.get(c).x)?.[2] === String(i))
    if (c - from > 1 && !rows.get(r).has(c) && items.length > 2) out.push({ r, c, x: `SUM(${S().letter(from)}${r}:${S().letter(c - 1)}${r})` })
  }
  return out
}
// The cells of a table to fill in that hold a formula and are meant for the person, and the formulas of its totals, which are worked out anew.
// back: what stood in the totals. It goes back where nothing better is found.
function freed({ headers, list }) {
  const lines = list
  const { open, numbered, reads, letter } = S(), { sided, NET, AMOUNTS, UNIT } = S().words
  if (!headers.length || !list.some((r) => r.some(isFormula))) return null
  const rows = numbered([headers, ...list]), at = open(rows), out = list.map((r) => [...r]), back = [], emptied = []
  // Amounts are typed in: such a column is not there to be filled in. The prices may stand there, and the pieces beside them wait for the person.
  const typed = new Set([...rows].flatMap(([r, row]) => (r > at.top ? [...row].filter(([k, o]) => k > 1 && !o.f && /^\W*-?\d/.test(o.v)).map(([k]) => k) : [])))
  list.forEach((line, i) => line.forEach((v, k) => {
    const r = i + 2, c = k + 1, x = isFormula(v) ? v.slice(1) : '', list = x ? reads(x) : [], name = at.name(r)
    if (!x || !name || c < 2 || typed.has(c) || x.includes('!')) return
    const total = at.label(r) || NET.test(name)
    if (total && typed.size) return
    if (total) { if (AMOUNTS.test(headers[k] || '') || !UNIT.test(headers[k] || '')) (out[i][k] = ''), back.push([r, c, x]); return }
    if (block(at, r).length) { const now = due(at, r, c); if (now && now !== x) out[i][k] = '=' + now; return }
    const self = list.some((o) => o.c1 <= c && o.c2 >= c && o.r1 <= r && o.r2 >= r), row = list.length && list.every((o) => o.r1 === r && o.r2 === r), words = /\((?:ABOVE|LEFT)\)/i.test(x)
    // "=B2-C2" and "=SUM(B2:M2)" work with their own row, "=B2/B$12" with a total. "=SUM(B3:B5)" of a subheading adds up the rows right below it.
    const useful = !self && (row || (list.some((o) => o.r1 === r && o.r2 === r) && !/^SUM\(/i.test(x)) || (/^SUM\(/i.test(x) && list.length === 1 && list[0].c1 === c && list[0].r1 === r + 1 && list[0].r2 <= Math.max(...rows.keys()) && at.name(list[0].r2)))
    // "% spent =B3/B2" of two totals, or of two cells that read another sheet, is worked out and never typed.
    const sums = !self && list.length > 1 && !/\w\(/.test(x) && list.every((o) => o.r1 === o.r2 && o.c1 === o.c2 && (at.label(o.r1) || NET.test(at.name(o.r1)) || (at.cell(o.c1, o.r1)?.x || '').includes('!')))
    if (useful || sums || (words && /left/i.test(x) && c > 2) || (!list.length && !words && !require('./sheet-sums.cjs').nameless(x))) return
    out[i][k] = ''
    if (rowSum(k)) out[i][k] = `=SUM(B${r}:${letter(k)}${r})`
    else emptied.push(letter(c) + r)
  }))
  // Housing, Food and Transport each "add up" the two rows below them. When the others are empty now, the last one of them adds up nothing.
  for (let k = 1; k < headers.length; k++) if (emptied.filter((h) => h.replace(/\d+/, '') === letter(k + 1)).length > 1) out.forEach((line, i) => {
    const m = /^=SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)$/i.exec(line[k] || '')
    if (!m || at.label(i + 2) || block(at, i + 2).length || m[1].toUpperCase() !== letter(k + 1) || m[3].toUpperCase() !== letter(k + 1)) return
    if (out.slice(+m[2] - 2, +m[4] - 1).every((r) => none(r?.[k]))) { line[k] = ''; emptied.push(letter(k + 1) + (i + 2)) }
  })
  // The last column "Total" is the sum of its row, over columns that are all one kind of thing.
  function rowSum(k) {
    const side = headers.slice(1, k).map(String)
    return k > 2 && /^\W*(?:grand |row )?(?:totals?|sum|summe|gesamt)\W*$/i.test(headers[k]) && side.every((h, n) => h && !UNIT.test(h.replace(/number/i, '')) && !/note|comment|\b(?:paid by|status|type)\b/i.test(h) && lines.every((l) => none(l[n + 1]) || isFormula(l[n + 1]) || /^-?[\d.,]+$/.test(l[n + 1]))) && !(side.some((h) => sided(h) === 1 || /actual|paid|spent|balance|remain|differ/i.test(h)))
  }
  out.forEach((line, i) => { const k = headers.length - 1; if (at.name(i + 2) && none(line[k]) && !at.label(i + 2) && !block(at, i + 2).length && rowSum(k)) { while (line.length <= k) line.push(''); line[k] = `=SUM(B${i + 2}:${letter(k)}${i + 2})` } })
  return back.length || emptied.length || out.some((r, i) => r.some((v, k) => v !== list[i][k])) ? { list: out, back, emptied } : null
}
// "Category, Amount" above rows such as "Income, Salary, 3000": the amounts stand in a third column without a heading, and "Amount" above the names.
function widened({ headers, list }) {
  const { AMOUNTS, UNIT } = S().words, n = headers.length, full = list.filter((r) => r.some((v) => !none(v))), word = (v) => none(v) || (!isFormula(v) && /\p{L}/u.test(v) && !/^-?[$€£]?[\d.,]+$/.test(v)), sum = (v) => none(v) || isFormula(v) || /^-?[$€£]?\s*[\d.,]+$/.test(v)
  if (n < 2 || full.length < 2 || !AMOUNTS.test(headers[n - 1]) || UNIT.test(headers[n - 1]) || full.some((r) => r.length > n + 1 || !word(r[n - 1]) || !sum(r[n]))) return null
  if (full.filter((r) => !none(r[n])).length < 2 || full.filter((r) => !none(r[n - 1])).length < 2) return null
  return [...headers.slice(0, -1), /betrag|kosten|ausgaben|preis|summe/i.test(headers[n - 1]) ? 'Posten' : headers.some((h) => /^item$/i.test(h)) ? 'Description' : 'Item', headers[n - 1]]
}
// "Credits 6850, Debits 2055.60, Balance 8905.60": the costs stand there without a minus and were added. Beside each other or below each other.
const PLUS = /^\P{L}*(?:(?:total|monthly|all) )?(?:credits?|deposits?|money in|income|revenues?|earnings|einnahmen)\P{L}*$/iu, MINUS = /^\P{L}*(?:(?:total|monthly|all) )?(?:debits?|withdrawals?|money out|expenses?|costs?|spending|ausgaben|kosten)\P{L}*$/iu
const REST = /^\P{L}*(?:(?:net|total|remaining|final|monthly|current) )?(?:balance|net|remaining|left(?: ?over)?|difference|surplus|savings|profit|saldo|differenz|result|(?:net )?(?:income|total|savings|cash ?flow|profit))\P{L}*$/iu
function misbalanced(rows) {
  const { letter } = S(), value = (o) => (o && /^-?\d+(?:\.\d+)?$/.test(o.v || '') ? Number(o.v) : NaN), top = Math.min(...rows.keys()), heads = [...(rows.get(top) || [])].map(([c, o]) => [c, o.v || ''])
  const tell = (name, at, p, m, x) => `adds the costs to the income under "${name.trim()}": ${at} is ${Math.round((p + m) * 100) / 100}, but ${p} minus ${m} is ${Math.round((p - m) * 100) / 100}. Take them away: =${x}`
  const wrong = (p, m, o, a, b) => p > 0 && m > 0 && (o?.f && !o.v ? new RegExp(`^(?:SUM\\()?\\$?${a}[+,:]\\$?${b}\\)?$`, 'i').test(o.x || '') : Math.abs(value(o) - p - m) < 0.01)
  const one = (re) => { const l = heads.filter(([, h]) => re.test(h)); return l.length === 1 ? l[0] : null }, [plus, minus] = [one(PLUS), one(MINUS)], rest = heads.filter(([c, h]) => REST.test(h) && c !== plus?.[0] && c !== minus?.[0])
  if (plus && minus && rest.length === 1) for (const [r, row] of rows) {
    const p = value(row.get(plus[0])), m = value(row.get(minus[0])), [a, b] = [letter(plus[0]) + r, letter(minus[0]) + r]
    if (r > top && wrong(p, m, row.get(rest[0][0]), a, b)) return tell(rest[0][1], letter(rest[0][0]) + r, p, m, `${a}-${b}`)
  }
  const lines = [...rows].map(([r, row]) => [r, [...row.values()].find((o) => !o.f && /\p{L}/u.test(o.v))?.v || '']), only = (re, before = Infinity) => { const l = lines.filter(([r, n]) => re.test(n) && r < before), t = l.filter(([, n]) => /total/i.test(n)); return (t.length ? t : l).length === 1 ? (t.length ? t : l)[0] : null }
  for (const [r, n] of lines) if (REST.test(n) && !PLUS.test(n)) {
    const [p, m] = [only(PLUS, r), only(MINUS, r)]
    if (p && m) for (const [c, o] of rows.get(r)) { const [a, b] = [p, m].map(([i]) => value(rows.get(i).get(c))), [x, y] = [p, m].map(([i]) => letter(c) + i); if (wrong(a, b, o, x, y)) return tell(n, letter(c) + r, a, b, `${x}-${y}`) }
  }
  return ''
}
// Dates, descriptions and amounts with their signs, and one total below them: a budget also says what came in and what went out.
function signed(sheets, ask) {
  const { AMOUNTS, UNIT } = S().words, { letter } = S(), { sided } = S().words
  if (sheets.some((s) => !s || !Array.isArray(s.rows) || s.rows.some((r) => !Array.isArray(r) || r.some((v) => /^=.*SUMIF/i.test(v)) || sided(String(r[0] ?? ''))) || (s.headers || []).some((h) => sided(String(h ?? ''))))) return null
  for (const [n, { headers = [], rows }] of sheets.entries()) {
    const cols = headers.flatMap((h, c) => (c && AMOUNTS.test(h) && !UNIT.test(h) ? [c] : [])), c = cols[0], end = rows.length - 1, m = cols.length === 1 && /^=SUM\(([A-Z]+)(\d+):\1(\d+)\)$/i.exec(rows[end]?.[c] || '')
    if (!m || m[1].toUpperCase() !== letter(c + 1) || +m[2] !== 2 || +m[3] !== end + 1 || !/^\W*(?:grand |overall )?totals?\W*$/i.test(rows[end][0] ?? '')) continue
    const data = rows.slice(0, end).map((r) => r[c]), nums = data.filter((v) => typeof v === 'number' || /^-?\d+(?:\.\d+)?$/.test(v)).map(Number)
    if (nums.length !== data.length || !nums.some((v) => v > 0) || !nums.some((v) => v < 0)) continue
    const line = (word, sign) => { const r = headers.map(() => ''); r[0] = word; r[c] = `=SUMIF(${letter(c + 1)}2:${letter(c + 1)}${end + 1},"${sign}0")`; return r }
    return { n, c, end, lines: [line('Total Income', '>'), line('Total Expenses', '<')] }
  }
  return null
}
// "Profit margin" that divides the costs by the revenue, while the profit stands in the row above: [{ r, c, x }].
function margins(rows) {
  const { open, column, letter } = S(), { sided, NET } = S().words, at = open(rows), out = []
  for (const [r, row] of rows) if (r > at.top && /\bmargin\b|\bmarge\b/i.test(at.name(r))) for (const [c, o] of row) {
    const m = /^\(?\$?([A-Z]+)\$?(\d+)\/\$?([A-Z]+)\$?(\d+)\)?(\*100)?$/i.exec(o.x || ''), rest = [...rows.keys()].filter((i) => i > at.top && i < r && NET.test(at.name(i)) && !/margin|marge/i.test(at.name(i)) && rows.get(i).get(c)?.f)
    if (m && column(m[1]) === c && column(m[3]) === c && sided(at.name(+m[2])) === -1 && sided(at.name(+m[4])) === 1 && rest.length === 1) out.push({ r, c, x: `${letter(c)}${rest[0]}/${letter(c)}${m[4]}${m[5] || ''}` })
  }
  return out
}
// "Income, Expense, Balance" beside each other: what is left in every row that has a name.
// Work that a person is paid for, or pays for.
const EITHER = /(?<!\p{L})(?:consult\p{L}*|contract(?:ing|or|ors|s)?|coaching|tutoring|teaching|commissions?|royalt(?:y|ies)|gigs?|side \p{L}+|beratung|provision(?:en)?|honorare?)(?!\p{L})/iu
function balance(headers, list) {
  const { INCOME, COSTS, NET, AMOUNTS, TAKEN } = S().words, { letter } = S(), of = (ok) => headers.flatMap((h, c) => (c && ok(String(h)) ? [c] : []))
  const [plus, minus, rest] = [of((h) => INCOME.test(h) && !TAKEN.test(h)), of((h) => COSTS.test(h) && !INCOME.test(h)), of((h) => /^\P{L}*(?:balance|net|remaining|difference|saldo|differenz)\P{L}*$/iu.test(h))]
  if (plus.length !== 1 || minus.length !== 1 || rest.length !== 1 || list.some((r) => r.some(isFormula) && !none(r[rest[0]]))) return null
  const rows = list.map((r) => [...r]), put = [], name = (r) => String(r[0] ?? ''), ends = {}
  const free = (r) => r.every((v, k) => k < 1 || none(v)), set = (r, k, x) => { while (r.length <= k) r.push(''); r[k] = '=' + x }
  // "Total Income" adds up its column over the rows above it, "Total Expenses" the other one, and the last line takes one from the other.
  for (let i = 0, from = 0; i < rows.length; i++) {
    const r = rows[i], n = name(r), kind = S().words.sided(n), total = /^\W*(?:grand |sub ?-?)?(?:totals?|sums?|summe|gesamt\p{L}*)(?!\p{L})/iu.test(n)
    if (!n) { if (free(r) && i === from) from++; continue }
    if (!total && !NET.test(n)) continue
    if (!free(r)) return null
    if (total && kind && i - from > 0) { const k = kind > 0 ? plus[0] : minus[0]; ends[kind] = i; set(r, k, `SUM(${letter(k + 1)}${from + 2}:${letter(k + 1)}${i + 1})`); from = i + 1 }
    else if (total && !kind && from === 0 && i > 0) { for (const k of [plus[0], minus[0]]) set(r, k, `SUM(${letter(k + 1)}2:${letter(k + 1)}${i + 1})`); set(r, rest[0], `${letter(plus[0] + 1)}${i + 2}-${letter(minus[0] + 1)}${i + 2}`); from = i + 1 }
    else if (NET.test(n) && ends[1] !== undefined && ends[-1] !== undefined) set(r, rest[0], `${letter(plus[0] + 1)}${ends[1] + 2}-${letter(minus[0] + 1)}${ends[-1] + 2}`)
    else return null
    put.push(`"${n}" ${r.filter(isFormula).join(' and ')}`)
  }
  const sums = put.splice(0)
  for (const [i, r] of rows.entries()) if (!none(r[0]) && !r.some(isFormula) && none(r[rest[0]]) && r.every((v, k) => k < 1 || none(v) || isFormula(v))) { while (r.length <= rest[0]) r.push(''); put.push(r[rest[0]] = `=${letter(plus[0] + 1)}${i + 2}-${letter(minus[0] + 1)}${i + 2}`) }
  return put.length ? { rows, said: [`"${headers[rest[0]]}" ${put[0]} and so on in ${put.length} rows`, ...sums].join('; ') } : null
}
// Money that is put aside or owed may be left out of the expenses on purpose.
const KEPT = /sav(?:e|ing)|debt|loan|goal|invest|fund|retire|reserve|contingen|buffer|tax|tip|spar|rücklage|kredit|schuld|steuer|transfer/i
// "Total Income" on a summary, over a sheet that only has names and amounts: Salary, Consulting, Rent, Groceries. Nothing there says which rows
// are income, so the model adds up all of them, or looks for the word "Income" that stands nowhere.
function parted(at, r, c, x, book) {
  const { sided, side, NET } = S().words, { look, letter, reads } = S(), own = sided(at.name(r))
  if (!book || !own || !/^SUMIFS?\(|^SUM\([^()]*\)$/i.test(x)) return null
  // SUMIF(A:A,"Salary",B:B)+SUMIF(A:A,"Rent",B:B): one name after the other.
  const names = /^(?:SUMIF\([^()]*,\s*"[^"<>=*?]+"\s*,[^()]*\)\s*(?:\+\s*|$)){2,}$/i.test(x.replace(/'[^']*'/g, 'x')) ? [...x.matchAll(/,\s*"([^"]+)"/g)].map((m) => m[1].trim().toLowerCase()) : null
  const list = reads(x), key = list[0]?.sheet?.toLowerCase(), rows = book.get(key)
  if (!key || !rows || rows === at.rows || rows.size > 5000 || list.some((o) => o.sheet?.toLowerCase() !== key)) return null
  const { top, label, number, name, cell, title } = look(rows), k = list.at(-1).c1, sum = /^SUM\(/i.test(x)
  const data = [...rows.keys()].filter((i) => i > top && !label(i) && name(i) && number(cell(k, i)) && !cell(k, i).f)
  // One column of names, and every name once: with a column "Type" or a sheet of its own there is a better way.
  if (!top || data.length < 3 || sided(rows.sheet || key) || sided(title(k)) || new Set(data.map(name)).size < data.length || data.some((i) => [...rows.get(i)].filter(([n, o]) => n !== k && !o.f && /\p{L}/u.test(o.v)).length > 1)) return null
  const read = names ? data.filter((i) => names.includes(name(i).trim().toLowerCase())) : sum ? data.filter((i) => list.some((o) => o.c1 <= k && o.c2 >= k && o.r1 <= i && o.r2 >= i)) : []
  if (names && (read.length < names.length || list.some((o) => o.c1 !== o.c2))) return null
  if (!sum && !names) { const word = /,\s*"=?([^"<>*?]+)"/.exec(x)?.[1].trim().toLowerCase(); if (!word || list[0].c1 !== list[0].c2 || data.some((i) => cell(list[0].c1, i)?.v.trim().toLowerCase() === word)) return null }
  const to = x.match(/(?:'(?:[^']|'')+'|[\p{L}\d_.]+)!/u)[0], row = (l) => (l.length && l.at(-1) - l[0] === l.length - 1 ? `SUM(${to}${letter(k)}${l[0]}:${letter(k)}${l.at(-1)})` : '')
  // The line "Net" of the same summary may take one group from the other, row by row: this says it for certain.
  for (const [i, line] of at.rows) for (const o of line.values()) if (o.f && NET.test(at.name(i)) && /^[^(),:*/]+$/.test(o.x)) {
    const signs = [...o.x.matchAll(/([+-]?)\s*(?:'(?:[^']|'')+'|[\p{L}\d_.]+)!\$?([A-Z]{1,3})\$?(\d+)/giu)].map((m) => [m[1] === '-' ? -1 : 1, m[2].toUpperCase(), +m[3]])
    if (signs.length === data.length && signs.every(([, l]) => l === letter(k)) && data.every((d) => signs.some(([, , n]) => n === d)) && signs.some(([n]) => n < 0)) {
      const mine = data.filter((d) => signs.find(([, , n]) => n === d)[0] === own)
      if (mine.join() === read.join()) return null
      if (row(mine)) return { what: 'does not add up the rows that the line "Net" counts as this', sure: true, right: row(mine) }
    }
  }
  const sides = data.map((i) => side(name(i))), wrong = read.filter((i) => side(name(i)) === -own), mine = data.filter((_, n) => sides[n] === own)
  // The line of the other side names its rows, from the first one on or up to the last one. All that is left belongs here.
  const lines = [...at.rows].flatMap(([i, line]) => (i !== r && sided(at.name(i)) === -own ? [...line.values()].filter((o) => o.f).map((o) => (/^SUM\([^(),]*\)$/i.test(o.x) ? reads(o.x) : [])) : []))
  const [o] = lines[0] || [], theirs = lines.length === 1 && o?.sheet?.toLowerCase() === key && o.c1 === k && o.c2 === k ? data.filter((i) => o.r1 <= i && o.r2 >= i) : [], rest = data.filter((i) => !theirs.includes(i))
  const others = theirs.length > 0 && rest.length > 0 && (theirs[0] === data[0] || theirs.at(-1) === data.at(-1)) && !theirs.some((i) => side(name(i)) === own) && !rest.some((i) => side(name(i)) === -own || KEPT.test(name(i))) && row(rest)
  // A line of the income that counts "Consulting" says itself that it is earned. The costs that count it say nothing for certain.
  const open = own > 0 && theirs.length && rest.length ? theirs.find((i) => side(name(i)) === 0 && EITHER.test(name(i))) : 0
  if (open && read.includes(open)) return { what: `does not fit the line for the other side: both count "${name(open).slice(0, 40)}", and nothing on that sheet says which rows are income and which are costs. Name the rows of each side, such as =SUM(${to}${letter(k)}${data[0]}:${letter(k)}${open}), or give that sheet a column "Type" with Income or Expense and add up with SUMIF`, right: '' }
  if (theirs.length && rest.length && theirs.every((i) => read.includes(i)) && !theirs.some((i) => side(name(i)) === own)) return { what: `also adds up "${name(theirs[0]).slice(0, 40)}", which the line for the other side counts`, sure: true, right: others || '' }
  if (names || (sum && !wrong.length)) return null
  if (sides.every(Boolean) && row(mine)) return { what: sum ? 'also adds up the other side' : 'looks for a word that stands nowhere', sure: true, right: row(mine) }
  if (others && !sum) return { what: 'looks for a word that stands nowhere', sure: true, right: others }
  const said = sum ? `also adds up "${name(wrong[0]).slice(0, 40)}"` : `looks for a word that stands nowhere on the sheet "${rows.sheet || key}", so it is 0`
  return { what: `${said}: nothing on that sheet says which rows are income and which are costs. Name the rows, such as =SUM(${to}${letter(k)}${data[0]}:${letter(k)}${data[1]}), or give that sheet a column "Type" with Income or Expense and add up with SUMIF`, right: '' }
}
// =SUM(ABS(B4:B6)) is an error in Excel unless it is marked as a formula over several cells. The same without that.
function absolute(at, x, book) {
  const { reads } = S()
  return x.replace(/\bSUM\(\s*ABS\(\s*([^()]*:[^()]*)\)\s*\)/gi, (all, inner) => {
    const [o, more] = reads(inner), rows = !o ? null : o.sheet === undefined ? at.rows : book?.get(o.sheet.toLowerCase())
    if (more || !rows || o.said.trim() !== inner.trim()) return all
    const held = [...rows].filter(([r]) => r >= o.r1 && r <= o.r2).flatMap(([, row]) => [...row].filter(([c]) => c >= o.c1 && c <= o.c2).map(([, v]) => v)), typed = held.every((v) => !v.f && (v.v === '' || !Number.isNaN(+v.v)))
    // With costs only the sum has one sign. A refund among them would be taken off instead of added.
    if (typed && !(held.some((v) => +v.v > 0) && held.some((v) => +v.v < 0))) return `ABS(SUM(${inner.trim()}))`
    return held.some((v) => !v.f && v.v !== '' && Number.isNaN(+v.v)) ? all : `SUMPRODUCT(ABS(${inner.trim()}))`
  })
}
// The second time a workbook has formulas that no program can work out, the model does not know better. Everything else in it is good, so it is
// written with these few cells empty, and the model hears which ones they are.
function rescue(given, want, ask) {
  const { settle, faults } = S(), r = settle(given, want, ask), gone = []
  if (r.odd || !Array.isArray(r.sheets)) return { ...r, gone, left: 0 }
  for (let n = 0; n < 6; n++) {
    const bad = faults(r.sheets, gone.length > 0)
    if (!bad.length) break
    for (const { nth, r: row, c, x, place, name } of bad) {
      const s = r.sheets[nth], line = s.rows[row - (s.headers?.length ? 2 : 1)]
      if (!line) return { ...r, odd: 'x', gone, left: 0 }
      line[c - 1] = ''
      gone.push({ place, name, x })
    }
  }
  return { ...r, lost: [], gone, left: r.sheets.reduce((n, s) => n + (s?.rows || []).flat().filter(isFormula).length, 0) }
}
// The files that go on in this way, by their path.
const passed = new Set()
const pass = (file) => { if (passed.size > 200) passed.clear(); passed.add(String(file).toLowerCase()) }, passes = (file) => passed.delete(String(file).toLowerCase())
const told = (gone) => `These cells had a formula that no program can work out, so they are empty in the file: ${gone.slice(0, 10).map((g) => `${g.place}${g.name ? ` for "${g.name.slice(0, 40)}"` : ''} (it was =${g.x.slice(0, 60)})`).join('; ')}${gone.length > 10 ? ` and ${gone.length - 10} more` : ''}. Put the right formula in with edit if the request needs one there. If they stay empty, say so in the answer.`
// "Net Savings" as SUM(B2:B3)-SUMIF(A:A,"Expense",B:B), where column A holds "Rent" and "Groceries" and no cell says "Expense": nothing is taken
// away, and the net is all of the income. The lines for both sides stand in the same summary, so the net is the one less the other.
const SUMIFS = /(?<![\w.])SUMIFS?\(((?:'(?:[^']|'')*'|[^()'"])*),\s*"=?([^"<>*?]+)"([^()]*)\)/gi, SAVED = /(?<!\p{L})(?:savings?|cash ?flow)(?!\p{L})/iu
function unkind(at, r, c, x, book) {
  const { sided, NET } = S().words, { look, letter, reads } = S()
  if (!book || !(NET.test(at.name(r)) || SAVED.test(at.name(r)))) return null
  const calls = (y) => [...y.matchAll(SUMIFS)].map((m) => ({ word: m[2].trim().toLowerCase(), place: reads(m[0].replace(/^SUMIFS\([^,]*,/i, 'SUMIF('))[0] }))
  const lost = calls(x).find(({ word, place }) => {
    const rows = place && book.get((place.sheet ?? at.tab ?? '').toLowerCase())
    if (!rows || rows.size > 5000 || place.c1 !== place.c2 || !(sided(word) || /^(?:credits?|debits?)$/.test(word))) return false
    const { top, label } = look(rows), said = (o) => (o && !o.f ? String(o.v).trim().toLowerCase() : '')
    const names = [...rows].filter(([i, row]) => i > top && !label(i) && /\p{L}/u.test(said(row.get(place.c1)))).map(([, row]) => said(row.get(place.c1)))
    // A line of the same summary that finds its word there shows that the column does name kinds, and this one has no row yet.
    const found = [...at.rows.values()].flatMap((row) => [...row.values()]).filter((o) => o.f).flatMap((o) => calls(o.x)).some((o) => o.place?.c1 === place.c1 && o.place.sheet?.toLowerCase() === place.sheet?.toLowerCase() && names.includes(o.word))
    return names.length > 1 && !found && ![...rows.values()].some((row) => [...row.values()].some((o) => said(o) === word))
  })
  if (!lost) return null
  const lines = (mine) => [...at.rows].filter(([i, row]) => i !== r && i > at.top && sided(at.name(i)) === mine && !NET.test(at.name(i)) && row.get(c)?.f).map(([i]) => i), [plus, minus] = [lines(1), lines(-1)]
  const right = plus.length === 1 && minus.length === 1 ? letter(c) + plus[0] + '-' + letter(c) + minus[0] : ''
  return { what: 'looks for "' + lost.word + '", and no cell on that sheet says so, so this part of it is 0' + (right ? '' : '. Take the total of the costs away from the total of the income'), sure: true, right }
}
module.exports = { unkind, absolute, misbalanced, signed, block, due, headed, freed, widened, margins, parted, balance, rescue, pass, passes, told }
