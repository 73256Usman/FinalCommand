'use strict'
// "Add an expense for car insurance": the whole workbook was built again with the new row at the top, and the totals still counted the rows where they had stood
// before. So "Total Income" counted the insurance and no longer the consulting. When the totals only count what they counted before with the new rows at the
// end of the list, the new rows go there.
const text = (v) => String(v ?? '').trim().toLowerCase(), numeric = (v) => /^[-+(]?[$€£]?\s?-?\d[\d.,]*\s?[$€£%)]?$/.test(String(v ?? '').trim())
const DAY = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/
// A row is known by its first word that is no day and no number.
const label = (cells) => text(cells.find((v) => text(v) && !numeric(v) && !DAY.test(text(v)) && String(v)[0] !== '='))
const SUMS = /^\W*(?:(?:grand|sub) ?-?)?(?:total|sum|summe|gesamt)/i
// The rows of another sheet that a formula reads.
function read(formula, name) {
  const out = new Set(), own = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const m of String(formula).matchAll(new RegExp(`(?:'${own.replace(/'/g, "''")}'|(?<![\\w'])${own})!\\$?[A-Z]{1,3}\\$?(\\d+)(?::\\$?[A-Z]{1,3}\\$?(\\d+))?`, 'gi'))) for (let r = +m[1]; r <= Math.min(+(m[2] || m[1]), +m[1] + 2000); r++) out.add(r)
  return out
}
// Rows that a total counted before, that are still in the list, and that it does not count any more.
function lost(name, before, now, old, next) {
  let gone = 0
  for (const [k, formula] of next) {
    if (!old.has(k)) continue
    const had = new Set([...read(old.get(k), name)].map((r) => before.get(r)).filter(Boolean)), has = new Set([...read(formula, name)].map((r) => now.get(r)).filter(Boolean)), there = new Set(now.values())
    if (!has.size) continue
    gone += [...had].filter((x) => there.has(x) && !has.has(x)).length
  }
  return gone
}
const named = (list) => new Map(list.filter(([k, f]) => k && /^=/.test(String(f))))
// sheets: what a call is about to write. old: the sheets of the file it replaces, as grids() reads them. Changes the call and says so.
function place(sheets, old) {
  const told = []
  if (!Array.isArray(sheets) || !old?.length) return told
  const formulas = named(old.flatMap((s) => [...s.rows.values()].flatMap((r) => { const cells = [...r.values()], k = label(cells.map((o) => (o.x ? '' : o.v))); return cells.filter((o) => o.x).slice(0, 1).map((o) => [`${text(s.name)}|${k}`, '=' + o.x]) })))
  for (const s of sheets) {
    const was = old.find((o) => text(o.name) === text(s?.name)), first = s?.headers?.length ? 2 : 1
    if (!was || !Array.isArray(s.rows) || !s.rows.every(Array.isArray) || s.rows.length < 3 || s.rows.length > 2000) continue
    // Formulas of the list itself were counted out for the rows they stand in.
    if (s.rows.some((r) => r.some((v) => typeof v === 'string' && /^=.*[A-Z]\$?\d/i.test(v)))) continue
    const before = new Map([...was.rows].map(([n, r]) => [n, label([...r.values()].map((o) => (o.x ? '' : o.v)))]).filter(([, k]) => k && !SUMS.test(k)))
    const known = new Set(before.values()), keys = s.rows.map(label)
    // Two rows with one name cannot be told apart.
    if (known.size !== before.size || new Set(keys).size !== keys.length) continue
    const fresh = keys.map((k, i) => i).filter((i) => keys[i] && !known.has(keys[i]) && !SUMS.test(keys[i])), last = keys.findLastIndex((k) => known.has(k))
    if (!fresh.length || fresh.length >= known.size || !fresh.some((i) => i < last)) continue
    const next = named(sheets.filter((x) => x !== s && Array.isArray(x?.rows)).flatMap((x) => x.rows.filter(Array.isArray).map((r) => [`${text(x.name)}|${label(r)}`, r.find((v) => /^=/.test(String(v)))])))
    const lay = (order) => new Map(order.map((i, n) => [n + first, keys[i]]))
    const here = s.rows.map((_, i) => i), sums = here.filter((i) => SUMS.test(keys[i])), end = [...here.filter((i) => !fresh.includes(i) && !sums.includes(i)), ...fresh, ...sums]
    if (!lost(s.name, before, lay(here), formulas, next) || lost(s.name, before, lay(end), formulas, next)) continue
    told.push(`"${fresh.map((i) => s.rows[i].find((v) => text(v) === keys[i])).join('", "')}" on "${s.name}" now stands below the rows from before, because the totals count those rows where they stood`)
    s.rows = end.map((i) => s.rows[i])
  }
  return told
}
module.exports = { place }
