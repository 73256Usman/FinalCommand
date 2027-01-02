'use strict'
// "The total per month", "sales by customer": does the file show one number for each of them? The rows of the file
// say what these numbers have to be, so a missing or wrong one can be named with its right value.
const ASKS = /\b(?:totals?|sums?|how much|amounts?|spen[dt]\w*|sales|revenue|income|costs?|pay|earn\w*)\b[^.?!\n]{0,40}?\b(?:per|by|for each|for every|each|every)\s+(?:single\s+)?([\p{L}]{3,})/giu
const SPAN = { month: 7, monthly: 7, year: 4, yearly: 4, day: 10, daily: 10 }
const AMOUNT = /amount|total|revenue|\bpay\b|earn|\bsum\b|\bcosts?\b|\bvalue\b|sales|spent|income|betrag|summe|umsatz|lohn|kosten/i, NOT = /price|\brate\b|\bper\b|each|percent|%|tax|vat|count|preis|\bunit\b|\bnumber\b/i
const one = (s) => String(s).trim().toLowerCase().replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '')
const num = (o) => (o && /^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(o.v) ? Number(o.v) : NaN)
function day(o, head) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:$|[ T])/.exec(o?.v || '')
  if (m) return m[0].trim().slice(0, 10)
  const n = num(o)
  return /date|\bday\b|datum|\bwhen\b/i.test(head) && n > 30000 && n < 60000 ? new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10) : ''
}
const said = (v) => String(+v.toFixed(2))
const names = (h, word) => !/\bto[ -]date\b/i.test(h) && one(h).split(/[\s_]+/).includes(one(word))
// The names of a sheet and the rows below them, up to its totals.
function table(rows) {
  const list = [...rows].sort((a, b) => a[0] - b[0]), at = list.findIndex(([, r]) => r.size >= 2 && [...r.values()].every((o) => isNaN(num(o)))), body = []
  if (at < 0) return null
  for (const [, r] of list.slice(at + 1)) { if ([...r.values()].some((o) => /^\W*(?:(?:grand|sub|overall) ?)?(?:totals?|sum|summe|gesamt)\b/i.test(o.v))) break; body.push(r) }
  return { head: [...list[at][1]].map(([c, o]) => [c, o.v]), body }
}
// "Total the sales by store for each brand": a sheet with one row for each store and brand shows just that. A total per store alone was demanded from it.
function both(tables, word, ask) {
  const second = new RegExp(`\\b(?:by|per|each|every)\\s+${word}\\b(?:(?!\\band\\b)[^.?!\\n]){0,12}?\\b(?:by|per|each|every|and(?!\\s+(?:by|per|for|each|every)\\b))\\s+(?:each\\s+|every\\s+)?(\\p{L}{3,})`, 'iu').exec(ask)?.[1]
  return !!second && tables.some(({ head, body }) => {
    const a = head.find(([, h]) => names(h, word)), b = head.find(([, h]) => names(h, second)), seen = new Set()
    if (!a || !b || a === b || body.length < 2) return false
    let last = ''
    return body.every((r) => { last = r.get(a[0])?.v || last; const k = JSON.stringify([last, r.get(b[0])?.v]); return !seen.has(k) && seen.add(k) })
  })
}
function missing(sheets, ask) {
  const words = [...new Set([...String(ask || '').matchAll(ASKS)].map((m) => m[1].toLowerCase()))].slice(0, 3)
  if (!words.length) return ''
  const all = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].map(num).filter((n) => !isNaN(n))))
  const tables = sheets.map(({ rows }) => table(rows)).filter(Boolean)
  for (const word of words) for (const { head, body } of both(tables, word, ask) ? [] : tables) {
    const amounts = head.filter(([c, h]) => AMOUNT.test(h) && !NOT.test(h) && body.length && body.every((r) => !isNaN(num(r.get(c))))), money = amounts.at(-1)
    if (body.length < 3 || body.length > 3000 || !money) continue
    const size = SPAN[word], own = head.find(([c, h]) => names(h, word) && c !== money[0])
    const dated = size && head.find(([c, h]) => body.every((r) => day(r.get(c), h).length >= size)), by = dated || own
    if (!by) continue
    const group = (r) => (dated ? day(r.get(by[0]), by[1]).slice(0, size) : r.get(by[0])?.v || '')
    const added = (c) => { const sums = new Map(); for (const r of body) { const k = group(r); if (k) sums.set(k, (sums.get(k) || 0) + num(r.get(c))) } return sums }
    const sums = added(money[0]), shown = (sums) => [...sums.values()].some(Boolean) && [...sums.values()].every((v) => all.some((n) => Math.abs(n - v) < 0.011))
    if (sums.size === body.length || sums.size < 2 || sums.size > 40) continue
    // Where one amount has its totals, they were made. Another one beside it, such as last year's, was not asked for in so many words, and a small model wrote it over a right column (#225).
    if (!amounts.some(([c]) => c !== by[0] && shown(added(c)))) return `does not show the total per ${word.replace(/ly$/, '')} that the request asks for. From its own rows, ${money[1]} gives: ${[...sums].slice(0, 15).map(([k, v]) => `${k} is ${said(v)}`).join(', ')}. Add these with a label, one row for each ${word.replace(/ly$/, '')}`
  }
  return ''
}
module.exports = { missing }
