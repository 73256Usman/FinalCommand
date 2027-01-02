'use strict'
// "The total per month", "sales by customer": does the file show one number for each of them? The rows of the file
// say what these numbers have to be, so a missing or wrong one can be named with its right value.
const ASKS = /\b(?:totals?|sums?|how much|amounts?|spen[dt]\w*|sales|revenue|income|costs?|pay|earn\w*)\b[^.?!\n]{0,40}?\b(?:per|by|for each|for every|each|every)\s+(?:single\s+)?([\p{L}]{3,})/giu
const SPAN = { month: 7, monthly: 7, year: 4, yearly: 4, day: 10, daily: 10 }
const AMOUNT = /amount|total|revenue|\bpay\b|earn|\bsum\b|\bcosts?\b|\bvalue\b|sales|spent|income|betrag|summe|umsatz|lohn|kosten/i, NOT = /price|\brate\b|\bper\b|each|percent|%|tax|vat|count|preis|\bnumber\b/i
const one = (s) => String(s).trim().toLowerCase().replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '')
const num = (o) => (o && /^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(o.v) ? Number(o.v) : NaN)
function day(o, head) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:$|[ T])/.exec(o?.v || '')
  if (m) return m[0].trim().slice(0, 10)
  const n = num(o)
  return /date|\bday\b|datum|\bwhen\b/i.test(head) && n > 30000 && n < 60000 ? new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10) : ''
}
const said = (v) => String(+v.toFixed(2))
function missing(sheets, ask) {
  const words = [...new Set([...String(ask || '').matchAll(ASKS)].map((m) => m[1].toLowerCase()))].slice(0, 3)
  if (!words.length) return ''
  const all = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].map(num).filter((n) => !isNaN(n))))
  for (const word of words) for (const { rows } of sheets) {
    const list = [...rows].sort((a, b) => a[0] - b[0]), at = list.findIndex(([, r]) => r.size >= 2 && [...r.values()].every((o) => isNaN(num(o)))), head = at < 0 ? null : [...list[at][1]].map(([c, o]) => [c, o.v])
    if (!head) continue
    const body = []
    for (const [, r] of list.slice(at + 1)) { if ([...r.values()].some((o) => /^\W*(?:(?:grand|sub|overall) ?)?(?:totals?|sum|summe|gesamt)\b/i.test(o.v))) break; body.push(r) }
    const money = head.filter(([c, h]) => AMOUNT.test(h) && !NOT.test(h) && body.length && body.every((r) => !isNaN(num(r.get(c))))).at(-1)
    if (body.length < 3 || body.length > 3000 || !money) continue
    const size = SPAN[word], own = head.find(([c, h]) => one(h).split(/[\s_]+/).includes(one(word)) && !/\bto[ -]date\b/i.test(h) && c !== money[0])
    const dated = size && head.find(([c, h]) => body.every((r) => day(r.get(c), h).length >= size)), by = dated || own
    if (!by) continue
    const sums = new Map()
    for (const r of body) { const k = dated ? day(r.get(by[0]), by[1]).slice(0, size) : (r.get(by[0])?.v || ''); if (k) sums.set(k, (sums.get(k) || 0) + num(r.get(money[0]))) }
    if (sums.size === body.length || sums.size < 2 || sums.size > 40) continue
    const gone = [...sums].filter(([, v]) => !all.some((n) => Math.abs(n - v) < 0.011))
    if (gone.length) return `does not show the total per ${word.replace(/ly$/, '')} that the request asks for. From its own rows, ${money[1]} gives: ${[...sums].slice(0, 15).map(([k, v]) => `${k} is ${said(v)}`).join(', ')}. Add these with a label, one row for each ${word.replace(/ly$/, '')}`
  }
  return ''
}
module.exports = { missing }
