'use strict'
// "Add a row for Car Insurance": a script appended it below the line "Total", where no sum counts it, and the answer named the new total all the same.
const TOTAL = /(?<!\p{L})(?:totals?|sums?|summe|gesamt\p{L}*)(?!\p{L})/iu
const RESULT = /(?<!\p{L})(?:totals?|sub-?totals?|sums?|net|balance|profit|loss|surplus|deficit|left(?: ?over)?|remaining|average|mean|median|min|max|minimum|maximum|count|difference|variance|change|tax|vat|mwst|gst|discount|tip|shipping|fee|contingency|budget|target|goal|limit|per (?:month|year|week|day|person)|percent\w*|share|rate|note|notes|source|summe|gesamt\p{L}*|saldo|gewinn|verlust|steuer|rabatt|ergebnis)(?!\p{L})|%/iu
const ADDS = /\b(?:add|insert|include|append|put|enter|log|record|new)\w*\b/i
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const words = (row) => [...row.values()].filter((o) => o.v && !o.f && Number.isNaN(Number(o.v)))
const amount = (o) => o && !o.f && o.v !== '' && !Number.isNaN(Number(o.v))
// sheets: [{ name, rows: Map(row, Map(column, { v, f, x })) }]. Gives back what is wrong with the first row that got lost like this, or "".
function below(sheets, asked = '') {
  for (const { name, rows } of sheets) {
    const sums = []
    for (const [r, row] of rows) for (const [c, o] of row) {
      const m = o.f && /^=?\s*SUM\(\s*\$?([A-Z]{1,3})\$?(\d+)\s*:\s*\$?([A-Z]{1,3})\$?(\d+)\s*\)$/i.exec(o.x)
      if (m && m[1].toUpperCase() === m[3].toUpperCase() && m[1].toUpperCase() === letter(c)) sums.push({ r, c, a: +m[2], b: +m[4], row })
    }
    for (const { r, c, a, b, row } of sums) {
      const label = words(row).find((o) => TOTAL.test(o.v))
      if (!label || b >= r || b < r - 2 || b - a < 1) continue
      const items = []
      for (let n = a; n <= b; n++) if (amount(rows.get(n)?.get(c))) items.push(rows.get(n))
      if (items.length < 2) continue
      // What every row above holds, a row that belongs to them holds too.
      const own = [...items[0].keys()].filter((k) => items.every((i) => i.has(k)))
      for (let n = r + 1; rows.has(n) && n < r + 30; n++) {
        const x = rows.get(n), said = words(x).filter((o) => !/^\d{4}-\d\d-\d\d/.test(o.v)), what = said.sort((p, q) => q.v.length - p.v.length)[0]?.v || ''
        if (!amount(x.get(c)) || !what || said.some((o) => RESULT.test(o.v)) || own.some((k) => !x.has(k))) continue
        if (sums.some((s) => s.c === c && s.a > r && s.a <= n && s.b >= n)) continue
        // With a name and an amount alone it may be a line of its own, unless the request wants this one added.
        if (own.length < 3 && !(ADDS.test(asked) && what.length > 2 && asked.toLowerCase().includes(what.toLowerCase()))) continue
        return `has the row "${what.slice(0, 60)}" (row ${n}${name ? ` of the sheet "${name}"` : ''}) below the line "${label.v.slice(0, 40)}" in row ${r}, so that total does not count it. Move it above the total: ws.delete_rows(${n}), then ws.insert_rows(${r}), then write its values into row ${r}. The sum grows along by itself`
      }
    }
  }
  return ''
}
// The headings stand in row 1 and the first numbers in row 7: a script wrote at the wrong place, and often over some of its own rows.
function hollow(sheets) {
  for (const { name, rows } of sheets) {
    const all = [...rows.keys()].filter((r) => [...rows.get(r).values()].some((o) => o.v !== '' || o.f)).sort((a, b) => a - b), top = all[0], next = all[1]
    if (all.length < 4 || next - top < 3) continue
    const heads = words(rows.get(top)), body = all.slice(1).filter((r) => [...rows.get(r).values()].some((o) => o.f || amount(o)))
    // A title above a table is one cell. Headings are several, and nothing but words.
    if (heads.length < 3 || heads.length < rows.get(top).size || body.length < 2 || words(rows.get(next)).length >= heads.length) continue
    return `has nothing in rows ${top + 1} to ${next - 1}${name ? ` of the sheet "${name}"` : ''}, right below its headings. The rows landed too low, and what came later may have been written over them. Read the sheet, and write it again so that the first row of data stands in row ${top + 1} and every row of the source is there`
  }
  return ''
}
module.exports = { below, hollow }
