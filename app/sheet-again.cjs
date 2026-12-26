'use strict'
// Small models build a workbook and then send only the next row, as if the first call were still open.
// Each build writes the whole file, so the rows from before would be gone.
const fs = require('node:fs'), path = require('node:path')
const last = new Map(), key = (f) => path.resolve(f).toLowerCase(), text = (v) => String(v ?? '').trim().toLowerCase()
function keep(file, sheets) {
  try { last.set(key(file), { sheets: JSON.parse(JSON.stringify(sheets)), time: fs.statSync(file).mtimeMs, told: '' }) } catch {}
  if (last.size > 40) last.delete(last.keys().next().value)
}
function merge(file, sheets) {
  const old = file && last.get(key(file))
  try { if (!old || fs.statSync(file).mtimeMs !== old.time) return { sheets } } catch { return { sheets } }
  if (!Array.isArray(sheets) || sheets.length !== 1 || old.sheets.length !== 1) return { sheets }
  const [a] = old.sheets, [b] = sheets, before = a.rows || [], now = b?.rows || []
  const names = new Set(before.map((r) => text(r[0])).filter(Boolean))
  if (names.size < 2 || !now.length || now.length > before.length || now.some((r) => names.has(text(r[0])))) return { sheets }
  // Formulas that count with rows which only the first build had, or that stand for their own row further down.
  const from = now.length + 1 + (b.headers?.length ? 1 : 0), first = before.length + (a.headers?.length ? 2 : 1)
  const used = now.flatMap((r) => r.flatMap((c) => /^=/.test(String(c)) && !/!/.test(String(c)) ? [...String(c).matchAll(/[A-Z]{1,2}\$?(\d+)/g)].map((m) => +m[1]) : []))
  const same = JSON.stringify((a.headers || []).map(text)) === JSON.stringify((b.headers || []).map(text))
  if (same && now.every((r, i) => r.every((c) => !/^=/.test(String(c)) || [...String(c).matchAll(/[A-Z]{1,2}\$?(\d+)/g)].every((m) => +m[1] <= first + i)))) {
    // Without a formula that points there it may also be a new list. Then the rows are shown, nothing is mixed.
    if (used.some((n) => n >= from)) return { sheets: [{ ...a, rows: [...before, ...now], looks: { ...a.looks, ...Object.fromEntries(Object.entries(b.looks || {}).map(([k, v]) => [k.replace(/\d+/, (n) => +n + before.length), v])) } }], note: `The ${before.length} rows from before are still there, the new ones stand below them from row ${first} on. The file now has the rows: ${[...before, ...now].map((r) => r[0]).join(', ')}` }
  }
  const sent = JSON.stringify(sheets)
  if (!used.some((n) => n >= from) || old.told === sent) return { sheets }
  old.told = sent
  return { error: `Nothing was changed. build_spreadsheet writes the whole file, so these rows from before would be gone, and your formulas count with rows that are not in this call: ${JSON.stringify([a.headers || [], ...before]).slice(0, 1500)}. Send all rows together in one call, the old and the new ones.` }
}
module.exports = { keep, merge }
