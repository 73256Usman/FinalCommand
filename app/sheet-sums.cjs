'use strict'
// Which cells a total adds up. A small model counts rows wrongly, so it may write =SUM(ABOVE) or =SUM(LEFT)
// and the right cells are put in here. A total that provably adds up the wrong cells is put right in a new workbook.
// rows is a Map of row number to a Map of column number to { v: shown text, f: has a formula, x: formula without = }.
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const column = (s) => [...s.toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)
const NUMBER = /^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i
const SUMMARY = /^\W*(?:[\p{L}\p{N}.,'’&()/-]+ ){0,4}(?:(?:sub|grand|overall) ?-?)?(?:totals?|sums?|averages?|summe|gesamt(?:summe)?|zwischensumme|durchschnitt|total(?:es|e)|somme|suma|promedio|moyenne)\b/iu
const GRAND = /\b(?:grand|overall|all|whole|complete|gesamt\w*|general|général)\b/iu, BARE = /^\W*(?:totals?|summe|gesamt)\W*$/i
const SUB = /\b(?:sub ?-?total|zwischensumme|net total|sous-total)/i, LESS = /discount|rabatt|less|deduct|minus|refund|credit|paid|deposit/i
// Numbers of one piece, a share or a name. They are not added up.
const UNIT = /price|rate|average|avg|mean|share|percent|%|year|\bid\b|number|\bno\b|\bnr\b|median|\bper\b|\beach\b|\/|date|phone|\bzip|code|\bmin|\bmax|\bage\b|temperature|score/i
const APART = /total|sum|median|\bmax|\bmin|price|rate|average|avg|mean|share|percent|%|year|\bid\b|number|\bno\b|quantity|\bqty\b|count/i
// "Share per flatmate" is money, although it says "share" and "per".
const PART = /\b(?:share|cost|amount|pays|owes|costs) (?:per|of|for) (?:person|each|flat ?mate|room ?mate|head|member|guest|friend|player|people|participant|traveller|house ?mate)|\b(?:each|per person) (?:pays|owes)\b|\bper person\b/i
const RANGE = /^SUM\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/i
const SHOWN = /^([^=<>"]+?)\s*=\s*[$€£]?-?\d[\d.,]*\s*[$€£%]?$/
const WORD = /\b(SUM|AVERAGE|MIN|MAX|COUNT|MEDIAN|PRODUCT)\(\s*(ABOVE|LEFT)\s*\)/gi

function look(rows) {
  const top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v) && !c.f).length >= 2)?.[0] || 0
  const cell = (c, r) => rows.get(r)?.get(c), number = (c) => !!c && (!!c.f || NUMBER.test(c.v)), title = (c) => (top && cell(c, top)?.v) || ''
  const label = (r) => (r <= top ? '' : [...(rows.get(r)?.values() || [])].find((c) => !c.f && c.v.length < 60 && SUMMARY.test(c.v))?.v || '')
  const single = (r) => { const s = label(r); return !!s && (GRAND.test(s) || BARE.test(s)) }
  return { top, cell, number, title, label, single }
}
const spans = (list, name) => {
  const out = []
  for (const n of [...list].sort((a, b) => a - b)) out.at(-1)?.[1] === n - 1 ? (out.at(-1)[1] = n) : out.push([n, n])
  return out.map(([a, b]) => (a === b ? name(a) : name(a) + ':' + name(b))).join(',')
}
// The cells above: this group, or every single row when a total of totals stands there.
function above(at, r, c, every) {
  const list = [], after = !!at.label(r - 1)
  if (!every && !after && BARE.test(at.label(r))) {
    const subs = []
    for (let i = r - 1; i > at.top; i--) if (SUB.test(at.label(i)) && at.number(at.cell(c, i))) subs.push(i)
    let whole = subs.length === 1
    for (let i = r - 1; whole && i > subs[0]; i--) if (!at.number(at.cell(c, i))) whole = false
    if (whole) return `${letter(c)}${subs[0]}:${letter(c)}${r - 1}`
    if (subs.length > 1) every = true
  }
  if (every || after) { for (let i = r - 1; i > at.top; i--) if (!at.label(i) && at.number(at.cell(c, i))) list.push(i) }
  else {
    let i = r - 1
    if (!at.cell(c, i)?.v && !at.cell(c, i)?.f) i--
    for (; i > at.top && !at.label(i) && at.number(at.cell(c, i)); i--) list.push(i)
  }
  return list.length ? spans(list, (i) => letter(c) + i) : ''
}
function left(at, r, c) {
  const list = []
  for (let k = c - 1; k > 0 && at.number(at.cell(k, r)); k--) list.push(k)
  return list.length ? spans(list, (k) => letter(k) + r) : ''
}
// The formula that belongs into a total, or nothing when that is not certain.
function right(at, r, c) {
  if (at.label(r)) {
    if (/average|durchschnitt|promedio|moyenne/i.test(at.label(r)) || (at.label(r - 1) && !at.single(r))) return ''
    const cells = above(at, r, c, GRAND.test(at.label(r)))
    if (/:/.test(cells) || cells) for (let i = r - 1; i > at.top && i > r - 8; i--) if ([...at.rows.get(i)?.values() || []].some((o) => !o.f && LESS.test(o.v))) return ''
    return cells && `SUM(${cells})`
  }
  if (r > at.top && SUMMARY.test(at.title(c))) {
    const cells = left(at, r, c)
    if (!cells) return ''
    for (let k = c - 1; k > 0 && at.number(at.cell(k, r)); k--) if (APART.test(at.title(k))) return ''
    return `SUM(${cells})`
  }
  return ''
}
// What is wrong with the sum in this cell: { what, sure, cells }.
function fault(at, r, c, x) {
  const m = RANGE.exec(x || '')
  if (!m) return hollow(at, r, c, x)
  const [c1, r1, c2, r2] = [column(m[1]), +m[2], column(m[3]), +m[4]], { cell, number, title } = at
  if (c >= c1 && c <= c2 && r >= r1 && r <= r2) return { what: 'adds up itself', sure: true }
  let any = false, single = false, twice = false
  for (let i = r1; i <= Math.min(r2, r1 + 5000); i++) for (let k = c1; k <= Math.min(c2, c1 + 80); k++) if (number(cell(k, i))) (any = true), at.label(i) ? (twice ||= single) : (single = true)
  if (!any) return { what: 'adds up only empty cells', sure: true }
  if (twice && c1 === c && c2 === c && at.label(r)) return { what: 'adds up another total as well', sure: true }
  const out = []
  if (r1 === r && r2 === r && c2 < c) for (let k = c2 + 1; k < c && number(cell(k, r)); k++) { if (!APART.test(title(k))) out.push(letter(k) + r) }
  else if (c1 === c && c2 === c && r2 < r) for (let i = r2 + 1; i < r && number(cell(c, i)); i++) { if (![...at.rows.get(i).values()].some((o) => APART.test(o.v))) out.push(letter(c) + i) }
  // Only what reaches up to the sum without a gap was forgotten.
  return out.length && number(r1 === r ? cell(c - 1, r) : cell(c, r - 1)) ? { what: 'leaves out a neighbour', sure: !!at.label(r) && !!at.label(r1) && c1 === c, cells: out } : null
}
// "=SUM(B5:C5)" in row 2: the model counted the rows wrongly. Two cells of one other row, and the same cells of this row hold numbers.
function moved(at, r, c, x) {
  if (!x || /[!"]/.test(x) || r <= at.top || at.label(r)) return ''
  const refs = [...x.matchAll(/(?<![A-Z\d$])\$?([A-Z]{1,3})(\$?)(\d{1,5})(?![\d(A-Z])/gi)].map((m) => ({ c: column(m[1]), fix: m[2], r: +m[3] }))
  if (new Set(refs.map((o) => o.c)).size < 2 || refs.some((o) => o.fix || o.r !== refs[0].r || o.c === c || !at.number(at.cell(o.c, r)))) return ''
  return refs[0].r === r ? '' : x.replace(/(?<![A-Z\d$])(\$?[A-Z]{1,3})\d{1,5}(?![\d(A-Z])/gi, `$1${r}`)
}
// A calculation that uses a cell with nothing or with words in it.
function hollow(at, r, c, x) {
  if (!x || /\b(?:IF\w*|IS\w+|COUNT\w*|SUBTOTAL|LEN|LEFT|RIGHT|MID|TRIM|TEXT\w*|CONCAT\w*|[VHX]?LOOKUP|INDEX|MATCH|INDIRECT|OFFSET|DATE\w*|TODAY|NOW)\(|&|[<>=]|"/i.test(x)) return null
  const list = []
  for (const m of x.replace(/(?:'[^']*'|[\p{L}\d_]+)!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?/giu, '').replace(/\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+/gi, '').matchAll(/(?<![A-Z\d.])\$?([A-Z]{1,2})\$?(\d{1,5})(?![\d(A-Z])/gi)) {
    const o = at.cell(column(m[1]), +m[2])
    if (!at.number(o) && !/^-?[\d.,]+ ?%$|^\d{4}-\d|^\d{1,2}[./:]\d/.test(o?.v || '')) list.push(`${m[1].toUpperCase()}${m[2]}`)
  }
  return list.length ? { what: `counts with a cell that holds no number (${[...new Set(list)].slice(0, 3).join(', ')})`, sure: BARE.test(at.label(r)) } : null
}
// "D5" or "SUM(D2:D4)" written without the equals sign, in a column of numbers.
function bare(at, r, c, v) {
  if (r <= at.top || !/^(?:[A-Z]{1,2}\d{1,4}|(?:SUM|AVERAGE)\([A-Z\d:,$ ]+\))$/.test(v)) return false
  const one = /^([A-Z]+)(\d+)$/.exec(v)
  if (one && !at.number(at.cell(column(one[1]), +one[2]))) return false
  return [...at.rows.keys()].filter((i) => i !== r && at.number(at.cell(c, i))).length >= 2
}
// Hours and a rate, pieces and a price: what belongs into an amount column that was left empty.
const PIECE = /quantit|\bqty\b|pieces?\b|\bunits?\b|\bhours?\b|\bcount\b|menge|st(?:ü|ue)ck|anzahl|stunden|\bsold\b/i, PRICE = /price|\brate\b|\bcost (?:per|each)|per (?:unit|piece|hour|item)|unit ?cost|preis|tarif|\bsatz\b/i, AMOUNT = /amount|total|revenue|\bpay\b|earn|\bsum\b|betrag|summe|umsatz|lohn|\bcost\b|\bvalue\b|\bwage/i
function products(rows) {
  const at = open(rows), top = [...(rows.get(at.top) || [])].map(([c, o]) => [c, o.v || '']), p = top.filter(([, v]) => PRICE.test(v)), q = top.filter(([, v]) => PIECE.test(v) && !PRICE.test(v))
  const body = [...rows.keys()].filter((r) => r > at.top && !at.label(r)).sort((a, b) => a - b), bare = (c, r) => { const o = at.cell(c, r); return !o?.v && !o?.f }, out = []
  const end = [...rows.keys()].find((r) => r > body.at(-1) && BARE.test(at.label(r)))
  const sum = (col, full) => { if (end === full.at(-1) + 1 && full.length > 1 && bare(col, end)) out.push({ row: end, col, x: `SUM(${letter(col)}${full[0]}:${letter(col)}${end - 1})` }) }
  if (p.length === 1 && q.length === 1) {
    const full = body.filter((r) => at.number(at.cell(p[0][0], r)) && at.number(at.cell(q[0][0], r)))
    const a = top.filter(([c, v]) => AMOUNT.test(v) && !PRICE.test(v) && !PIECE.test(v) && !/tax|vat|mwst|discount|rabatt/i.test(v) && full.length && full.every((r) => bare(c, r)))
    // The amounts stand in another column already. Then the empty one is for something else.
    if (a.length !== 1 || top.some(([c, v]) => c !== a[0][0] && AMOUNT.test(v) && !PRICE.test(v) && !PIECE.test(v) && full.some((r) => !bare(c, r)))) return []
    for (const row of full) out.push({ row, col: a[0][0], x: `${letter(q[0][0])}${row}*${letter(p[0][0])}${row}` })
    sum(a[0][0], full)
    return out
  }
  // Rent, food and transport side by side, and an empty column "Total" at the end.
  const last = top.at(-1)
  if (p.length || q.length || !last || !/^\W*(?:(?:grand|overall) )?(?:totals?|sum|summe|gesamt)\W*$/i.test(last[1]) || body.length < 1 || !body.every((r) => bare(last[0], r))) return []
  const parts = top.slice(0, -1).filter(([c, v]) => !UNIT.test(v) && body.every((r) => at.number(at.cell(c, r)))).map(([c]) => c)
  if (parts.length < 2 || parts.at(-1) !== last[0] - 1 || parts.at(-1) - parts[0] !== parts.length - 1) return []
  for (const row of [...body, ...(end && bare(last[0], end) && at.number(at.cell(parts[0], end)) ? [end] : [])]) out.push({ row, col: last[0], x: `SUM(${letter(parts[0])}${row}:${letter(parts.at(-1))}${row})` })
  return out
}
// The columns that lack the totals a request wants: { row, label, cols }, or nothing.
function lacking(rows, want) {
  const at = open(rows), last = Math.max(0, ...rows.keys())
  if (!want || !at.top || [...rows.keys()].some((r) => at.label(r)) || (want === 'each' && [...rows.get(at.top).values()].some((o) => /total|sum/i.test(o.v)))) return null
  // A row that adds up the rows above it is the total, whatever it is called.
  if ([...rows].some(([r, row]) => [...row].some(([c, o]) => [...String(o.x || '').matchAll(/\bSUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)/gi)].some((m) => m[1].toUpperCase() === letter(c) && m[1].toUpperCase() === m[3].toUpperCase() && +m[4] < r && +m[2] <= at.top + 1 && +m[4] >= r - 2)))) return null
  const body = [...rows.keys()].filter((r) => r > at.top), cols = []
  if (body.length < 2 || body.length !== last - at.top) return null
  for (const [c, o] of rows.get(at.top)) if (o.v && (!UNIT.test(o.v) || PART.test(o.v)) && body.filter((r) => at.number(at.cell(c, r))).length >= Math.max(2, body.length * 0.6) && at.number(at.cell(c, last))) cols.push(c)
  const label = [...rows.get(at.top).keys()].find((c) => !cols.includes(c) && body.every((r) => !at.number(at.cell(c, r)) || at.cell(c, r).v.length <= 4))
  return cols.length && label ? { row: last + 1, label, cols, count: body.length } : null
}
const open = (rows) => Object.assign(look(rows), { rows })
// Every wrong sum of a sheet, with the right formula where it is known.
function check(rows) {
  const at = open(rows), out = []
  for (const [r, row] of rows) for (const [c, { x, v }] of row) {
    if (!x && bare(at, r, c, v)) out.push({ what: 'is missing its equals sign', sure: true, here: letter(c) + r, x: v, text: true, right: v })
    if (!x) continue
    const words = x.replace(WORD, '') !== x, row = words ? '' : moved(at, r, c, x)
    if (row) { out.push({ what: 'calculates with another row', sure: true, here: letter(c) + r, x, right: row }); continue }
    const bad = words ? { what: 'uses the words ABOVE or LEFT, which only build_spreadsheet understands' } : fault(at, r, c, x)
    if (bad) out.push({ ...bad, here: letter(c) + r, x, title: bad.cells && +RANGE.exec(x)[2] === r ? at.title(column(bad.cells[0].replace(/\d+/, ''))) : '', right: words ? resolve(at, r, c, x) : right(at, r, c) })
  }
  return out
}
function resolve(at, r, c, x) {
  let lost = false
  const now = x.replace(WORD, (all, name, where) => {
    const cells = /above/i.test(where) ? above(at, r, c, !/^sum$/i.test(name)) : left(at, r, c)
    if (!cells) lost = true
    return `${name.toUpperCase()}(${cells})`
  })
  return lost ? '' : now
}
const same = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
// The rows name rent, food and transport and the headings do not. Nothing of a row may get lost.
function named(s) {
  const objects = s.rows.filter((r) => r && typeof r === 'object' && !Array.isArray(r)), heads = s.headers.map(String), extra = []
  for (const r of objects) for (const [k, v] of Object.entries(r)) if (v !== '' && v !== null && v !== undefined && !heads.some((h) => same(h) === same(k)) && !extra.includes(k)) extra.push(k)
  if (!extra.length || objects.length !== s.rows.length) return s.headers
  const used = heads.filter((h) => objects.some((r) => Object.entries(r).some(([k, v]) => same(k) === same(h) && v !== '' && v !== null)))
  // The keys keep the order in which the rows name them. A formula was written with that order in mind.
  return Object.keys(Object.assign({}, ...objects)).filter((k) => extra.includes(k) || used.some((h) => same(h) === same(k))).map((k) => used.find((h) => same(h) === same(k)) || k.charAt(0).toUpperCase() + k.slice(1).replaceAll('_', ' '))
}
// "=SUM(A2:A7) | =SUM(B2:B7)" in the columns B and C: the letters are off by the same step in the whole row.
function beside(rows) {
  const at = open(rows), out = []
  for (const [r, row] of rows) {
    if (!at.label(r)) continue
    const sums = [...row].map(([c, o]) => [c, RANGE.exec(o.x || '')]).filter(([, m]) => m && m[1].toUpperCase() === m[3].toUpperCase() && +m[4] < r), step = sums.map(([c, m]) => column(m[1]) - c)
    if (sums.length < 2 || !step[0] || new Set(step).size > 1 || !sums.every(([c, m]) => { for (let i = +m[2]; i <= +m[4]; i++) if (at.number(at.cell(c, i))) return true; return false })) continue
    for (const [c, m] of sums) out.push({ here: letter(c) + r, x: `SUM(${letter(c)}${m[2]}:${letter(c)}${m[4]})` })
  }
  return out
}
// One small table, torn into sheets of one row each: a total cannot stand under it.
function together(sheets, want, ask) {
  if (want !== 'all' || sheets.length < 2 || sheets.length > 12 || /\b(?:tabs?|sheets? (?:for|per)|separate|each (?:on|in) (?:its|an?) own)\b/i.test(ask)) return sheets
  const key = (s) => JSON.stringify((Array.isArray(s?.headers) ? s.headers : []).map(same)), rows = sheets.flatMap((s) => (Array.isArray(s?.rows) ? s.rows : []))
  if (key(sheets[0]) === '[]' || sheets.some((s) => key(s) !== key(sheets[0]) || !Array.isArray(s.rows) || !s.rows.length || s.rows.length > 2) || rows.some((r) => Object.values(r || {}).some((v) => (/^=/.test(v) && /[A-Z]+\$?\d/i.test(v)) || SUMMARY.test(v)))) return sheets
  return [{ ...sheets[0], rows }]
}
// Rent 900, food 350, transport 80 for each month: every column is an amount the request named, so a row has a total too.
function across(rows, ask) {
  const at = open(rows), head = [...(rows.get(at.top) || [])], end = head.at(-1)?.[0], body = [...rows.keys()].filter((r) => r > at.top)
  const cols = head.filter(([c, o]) => c > 1 && !UNIT.test(o.v) && !SUMMARY.test(o.v)).map(([c]) => c)
  if (!at.top || body.length < 3 || cols.length < 2 || cols.length !== head.length - 1 || cols.at(-1) - cols[0] !== cols.length - 1) return null
  const spoken = (o) => new RegExp('(?<!\\d\\s)\\b' + o.v.replace(/[^\p{L}\p{N} ]/gu, '.') + ':?\\s+[$€£]?\\d', 'iu').test(ask)
  if (!cols.every((c) => spoken(rows.get(at.top).get(c)) && body.every((r) => at.number(at.cell(c, r))))) return null
  return { col: end + 1, from: cols[0], to: end, body }
}
// The sheets of build_spreadsheet, with the right cells in every total. Says what was changed and what has no numbers.
function settle(given, want = '', ask = '') {
  let sheets = given
  if (typeof sheets === 'string') try { sheets = JSON.parse(sheets) } catch { return { sheets: given, fixed: [], lost: [], added: [] } }
  if (!Array.isArray(sheets)) sheets = sheets && typeof sheets === 'object' ? Object.entries(sheets).map(([name, rows]) => ({ name, rows: Array.isArray(rows) ? rows : [[rows]] })) : []
  // A sheet written into another sheet stands beside it.
  sheets = sheets.flatMap((s) => (s && !Array.isArray(s) && Array.isArray(s.sheets) ? [{ ...s, sheets: undefined }, ...s.sheets] : [s]))
  const fixed = [], lost = [], added = []
  sheets = together(sheets, want, ask)
  sheets = sheets.map((s) => {
    if (!s || typeof s !== 'object' || !Array.isArray(s.rows)) return s
    let headers = Array.isArray(s.headers) && s.headers.length ? named(s) : s.rows[0] && typeof s.rows[0] === 'object' && !Array.isArray(s.rows[0]) ? Object.keys(s.rows[0]) : []
    const list = s.rows.map((r) => (Array.isArray(r) ? [...r] : r && typeof r === 'object' ? (headers.length ? headers.map((h) => (r[h] ?? r[Object.keys(r).find((k) => same(k) === same(h))]) ?? '') : Object.values(r)) : [r]))
    const all = headers.length ? [headers, ...list] : list, rows = new Map()
    all.forEach((r, i) => rows.set(i + 1, new Map(r.map((v, k) => { const t = v === null || v === undefined ? '' : String(v), f = /^=/.test(t); return [k + 1, { v: f ? '' : t, f, x: f ? t.slice(1).trim() : '' }] }).filter(([, o]) => o.v || o.f))))
    // "=40 + 0.20*100 = 60": the result stands behind the formula, and Excel would show TRUE.
    for (const [n, row] of rows) for (const [k, o] of row) { const x = SHOWN.exec(o.x || '')?.[1]; if (x) { fixed.push(`${letter(k)}${n} =${x} (it was =${o.x})`); all[n - 1][k - 1] = '=' + x; o.x = x } }
    // A reference without its equals sign first, since a sum put right may read it.
    for (const { here, x, text } of check(rows)) if (text) { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here); all[n - 1][column(l) - 1] = '=' + x; rows.get(+n).set(column(l), { v: '', f: true, x }); fixed.push(`${here} =${x} (it was the text ${x})`) }
    for (const { here, x } of beside(rows)) { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here); fixed.push(`${here} =${x} (it was =${rows.get(+n).get(column(l)).x})`); all[n - 1][column(l) - 1] = '=' + x; rows.get(+n).set(column(l), { v: '', f: true, x }) }
    for (const { here, x, right: now, sure } of check(rows)) {
      const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here), words = x.replace(WORD, '') !== x, place = (sheets.length > 1 ? `${s.name || 'Sheet'}!` : '') + here
      if (words && !now) { lost.push(`${place} (=${x})`); continue }
      if (!words && (!sure || !now || now === x)) continue
      all[n - 1][column(l) - 1] = '=' + now
      if (!words) fixed.push(`${place} =${now} (it was =${x})`)
    }
    // Pieces and a price are there, the column for the amount is empty.
    for (const { row, col, x } of products(rows)) { while (all[row - 1].length < col) all[row - 1].push(''); all[row - 1][col - 1] = '=' + x; rows.get(row).set(col, { v: '', f: true, x }); added.push(`${letter(col)}${row} =${x}`) }
    const more = lacking(rows, want)
    if (more) {
      const at = open(rows), line = Array(Math.max(...more.cols, more.label)).fill('')
      line[more.label - 1] = 'Total'
      for (const c of more.cols) line[c - 1] = `=SUM(${above(at, more.row, c, true)})`
      list.push(line)
      // January, January, January, February ...: a long list in blocks also gets one total for each block.
      const from = at.top + 1, name = (r) => rows.get(r)?.get(more.label)?.v || '', blocks = []
      for (let r = from; r < more.row; r++) blocks.at(-1)?.name === name(r) ? (blocks.at(-1).to = r) : blocks.push({ name: name(r), from: r, to: r })
      if (want === 'all' && blocks.length >= 2 && blocks.length <= 24 && blocks.every((b) => b.name && b.to > b.from) && new Set(blocks.map((b) => b.name)).size === blocks.length)
        for (const b of blocks) { const part = Array(line.length).fill(''); part[more.label - 1] = `Total ${b.name}`; for (const c of more.cols) part[c - 1] = `=SUM(${letter(c)}${b.from}:${letter(c)}${b.to})`; list.push(part) }
      added.push(`${sheets.length > 1 ? `${s.name || 'Sheet'}: ` : ''}row ${more.row}, ${line.filter(Boolean).join(' | ')}`)
    }
    const wide = want === 'all' && headers.length ? across(rows, ask) : null
    if (wide) {
      headers = [...headers, 'Total']
      list.forEach((r, i) => { r[wide.col - 1] = `=SUM(${letter(wide.from)}${i + 2}:${letter(wide.to)}${i + 2})` })
      added.push(`column ${letter(wide.col)}, Total`)
    }
    return { ...s, headers, rows: list }
  })
  return { sheets, fixed, lost, added }
}
module.exports = { check, settle, lacking, products, letter }
