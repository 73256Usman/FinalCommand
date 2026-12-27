'use strict'
// "Date | Description | Category | Amount" above "Salary | Income | 5400": a column was put in front of the headings and not in front of the rows, so every value
// stands under the wrong heading, and each formula that is right for the headings gives 0.
const DAY = /^(?:\d{4}([-/.])\d{1,2}\1\d{1,2}(?:[T ]\d{1,2}:\d\d(?::\d\d)?)?|\d{1,2}([-/.])\d{1,2}\2(?:(?:19|20)?\d\d)?)$/
const DATED = /(?<!\p{L})(?:dates?|datum|fechas?)(?!\p{L})/iu, COUNTED = /(?<!\p{L})(?:amounts?|prices?|costs?|totals?|quantity|qty|budget|actuals?|betrag|preis|kosten|menge|summe)(?!\p{L})/iu
const WORDED = /^\W*(?:name|description|desc|category|type|item|product|vendor|supplier|customer|client|person|note|notes|city|country|status|beschreibung|kategorie|artikel)\W*$/i
const TOTAL = /^\W*(?:(?:grand|sub) ?-?)?(?:total|sum|summe|gesamt|net|balance|average)/i
// What a cell holds: a day, a number, a word or nothing.
const kind = (v) => (v == null || String(v).trim() === '' ? '' : typeof v === 'number' || (typeof v === 'string' && (v[0] === '=' || /^[-+(]?[$€£]?\s?[-+]?\d[\d.,]*\s?[$€£%)]?$/.test(v.trim()))) ? 'n' : DAY.test(String(v).trim()) ? 'd' : 't')
// Rows as plain lists, the headings first. Gives the place that was left out and the rows it is missing in, or null.
function shifted(head, body) {
  const width = head.length
  if (width < 3 || head.some((h) => kind(h) !== 't')) return null
  const list = body.map((r, i) => ({ i, r: Array.from({ length: width }, (_, c) => r[c]) })).filter(({ r }) => !TOTAL.test(String(r[0] ?? '')))
  const full = list.filter(({ r }) => r.every((v) => kind(v))), short = list.filter(({ r }) => !kind(r[width - 1]) && r.slice(0, -1).every((v) => kind(v)))
  if (!short.length || short.length + full.length < list.length * 0.7) return null
  const wants = head.map((h, c) => { const seen = [...new Set(full.map(({ r }) => kind(r[c])))]; return DATED.test(h) ? 'd' : seen.length === 1 ? seen[0] : seen.length ? '' : COUNTED.test(h) ? 'n' : WORDED.test(h) ? 't' : '' })
  // A day may also be kept as the number that Excel counts with.
  const fits = (c, v) => !wants[c] || !kind(v) || wants[c] === kind(v) || (wants[c] === 'd' && +v > 20000 && +v < 80000)
  if (wants[width - 1] !== 'n') return null
  const ways = (r) => head.map((_, at) => at).filter((at) => at < width - 1 && r.slice(0, -1).every((v, c) => fits(c < at ? c : c + 1, v)))
  const wrong = short.filter(({ r }) => r.slice(0, -1).some((v, c) => !fits(c, v))), all = wrong.map(({ r }) => ways(r))
  if (!wrong.length || wrong.length < short.length * 0.7 || all.some((w) => !w.length)) return null
  const at = all[0].filter((n) => all.every((w) => w.includes(n)))
  // "Item | Category | Amount" above "Food | 7": the first value most likely stands right.
  return at.length ? { at: at.at(-1), sure: at.length === 1, rows: wrong.map((x) => x.i), first: wrong[0].r } : null
}
// One row of a filled table slipped to the left: "Salary | 5400 | Income" between rows such as "| Rent | 1950 | Expense". The other rows say what belongs where.
function slipped(head, body) {
  const width = head.length, kinds = body.map((r) => Array.from({ length: width }, (_, c) => kind(r[c]))), out = []
  if (width < 3 || body.length < 4) return null
  for (const [i, own] of kinds.entries()) {
    if (own[width - 1] || !own[0] || TOTAL.test(String(body[i][0]))) continue
    const base = head.map((_, c) => { const seen = [...new Set(kinds.filter((k, j) => j !== i && k[width - 1]).map((k) => k[c]).filter(Boolean))]; return seen.length === 1 ? seen[0] : '' })
    const wrong = own.filter((k, c) => k && base[c] && k !== base[c]).length, right = own.slice(0, -1).filter((k, c) => k && k === base[c + 1]).length
    if (wrong >= 2 && right >= 2 && own.slice(0, -1).every((k, c) => !k || !base[c + 1] || k === base[c + 1])) out.push(i)
  }
  return out.length && out.length * 3 <= body.length ? { at: 0, rows: out, first: body[out[0]] } : null
}
const letter = (n) => require('./sheet-sums.cjs').letter(n)
// The same in a file that was written.
function found(sheets) {
  for (const { name, rows } of sheets.slice(0, 8)) {
    const all = [...rows.keys()].sort((a, b) => a - b).slice(0, 400), top = all.find((n) => rows.get(n).size >= 3)
    if (!top) continue
    const cols = [...rows.get(top).keys()].sort((a, b) => a - b), from = cols[0], last = cols.at(-1), line = (n) => Array.from({ length: last - from + 1 }, (_, i) => { const o = rows.get(n)?.get(from + i); return o?.x ? '=' + o.x : o?.v })
    const body = []
    for (let n = top + 1; rows.has(n) && n < top + 400; n++) body.push(line(n))
    const head = line(top), bad = shifted(head, body) || slipped(head, body)
    if (!bad) continue
    const r = top + 1 + bad.rows[0], end = top + 1 + bad.rows.at(-1), shows = bad.first.slice(0, -1).map((v, c) => [v, head[c]])
    return `has ${bad.rows.length === 1 ? 'a row' : bad.rows.length + ' rows'}${name ? ` on the sheet "${name}"` : ''} whose values stand one column too far to the left, so nothing stands under "${head.at(-1)}": in row ${r} ${shows.slice(0, 5).map(([v, h]) => `${String(v).slice(0, 30)} stands under "${h}"`).join(', ')}. ` +
      `Move them first, in run_python with openpyxl: ${bad.rows.length === end - r + 1 ? `ws.move_range("${letter(from + bad.at)}${r}:${letter(last - 1)}${end}", cols=1)` : `for r in ${JSON.stringify(bad.rows.map((i) => top + 1 + i))}: ws.move_range(f"${letter(from + bad.at)}{r}:${letter(last - 1)}{r}", cols=1)`}. After that let every formula read the column of its heading ("${head.at(-1)}" is column ${letter(last)})`
  }
  return ''
}
// The same in a call that is about to write a workbook. Where the empty place is certain, the app puts it in and says so.
function align(sheets) {
  const told = []
  if (!Array.isArray(sheets)) return told
  for (const s of sheets) {
    const head = Array.isArray(s?.headers) ? s.headers : null, rows = Array.isArray(s?.rows) && s.rows.every(Array.isArray) ? s.rows : null
    if (!head || !rows) continue
    const bad = shifted(head, rows)
    // A formula in such a row was counted out for the place it stands in now.
    if (!bad?.sure || bad.rows.some((i) => rows[i].some((v) => typeof v === 'string' && /^=.*[A-Z]+\$?\d/.test(v)))) continue
    s.rows = rows.map((r, i) => (bad.rows.includes(i) ? [...r.slice(0, bad.at), '', ...r.slice(bad.at, head.length - 1)] : r))
    told.push(`${bad.rows.length === 1 ? 'one row' : bad.rows.length + ' rows'} of "${s.name || 'the sheet'}" had ${head.length - 1} values for ${head.length} headings, so the cell under "${head[bad.at]}" was left empty there and each value stands under its own heading: ${head.map((h, c) => `${letter(c + 1)} ${h}`).join(', ')}`)
  }
  return told
}
module.exports = { shifted, found, align }
