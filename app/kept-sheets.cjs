'use strict'
// A workbook has a list and a summary, and a call sends only the list with one more row. Each call writes the whole file, so the summary was gone, and the
// next call, which sent only the summary, lost the list. The sheets that a call leaves out stay, and their formulas follow the rows that moved.
const fs = require('node:fs')
const low = (v) => String(v ?? '').trim().toLowerCase(), title = (s) => low(String(s?.name ?? '').slice(0, 31))
const TAKEN = /\b(?:remove|delete|drop|get rid of|take out|only keep|keep only|without|just one sheet|(?:a )?single sheet|one sheet)\b|(?<!\p{L})(?:lösch|entfern|ohne)\p{L}*/iu
const ANEW = /\b(?:from scratch|start over|anew|new (?:\w+ ){0,3}(?:workbook|spreadsheet|excel|file|xlsx))\b|^\W*(?:please |can you |could you )?(?:create|make|build|generate|write|erstelle|mach)\b/i
const FOLLOWS = /\b(?:add|update|change|insert|append|also|existing|keep|the same (?:file|workbook)|fix|correct|format)\b/i
const letter = (n) => require('./sheet-sums.cjs').letter(n), column = (s) => require('./sheet-sums.cjs').column(s)
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// 'Q3 Budget'!$B$2:$B$6, Summary!B2 and Data!B:B, for one sheet.
const refs = (name) => new RegExp(`((?:'${escape(name.replace(/'/g, "''"))}'|(?<![\\w'.])${escape(name)})!)(\\$?)([A-Z]{1,3})(\\$?)(\\d*)(?::(\\$?)([A-Z]{1,3})(\\$?)(\\d*))?(?![\\w(])`, 'gi')
const formulas = (s) => (Array.isArray(s?.rows) ? s.rows : []).flatMap((r) => (Array.isArray(r) ? r : r && typeof r === 'object' ? Object.values(r) : [])).concat(s?.formulas && typeof s.formulas === 'object' ? Object.values(s.formulas) : []).filter((v) => typeof v === 'string' && v[0] === '=')
const uses = (list, name) => list.some((x) => refs(name).test(x))

// A sheet of a file the way a call writes it: the headings, and every row at its place.
function written({ name, rows }) {
  const last = Math.max(0, ...rows.keys()), wide = Math.max(0, ...[...rows.values()].flatMap((r) => [...r.keys()]))
  const line = (n) => Array.from({ length: wide }, (_, i) => { const o = rows.get(n)?.get(i + 1); return !o ? '' : o.x ? '=' + o.x : !o.t && o.v !== '' && !Number.isNaN(Number(o.v)) ? Number(o.v) : o.v })
  const all = Array.from({ length: last }, (_, i) => line(i + 1)), head = all.length > 1 && all[0].filter(Boolean).length > 1 && all[0].every((v) => typeof v === 'string' && v[0] !== '=')
  return head ? { name, headers: all[0], rows: all.slice(1) } : { name, rows: all }
}
const parsed = (sheets) => { if (typeof sheets === 'string') try { return JSON.parse(sheets) } catch { return null } return sheets }
// Gives the sheets of the call with those of the file that stay, or null when there is nothing to keep.
function join(given, file, { ask = '', since = 0, edit = false } = {}) {
  const sheets = parsed(given)
  let old, before
  if (!Array.isArray(sheets) || !sheets.length || !sheets.every((s) => s && typeof s === 'object' && !Array.isArray(s) && title(s))) return null
  try { if (!/\.xls[xm]$/i.test(file)) return null; before = fs.statSync(file).mtimeMs < since; old = require('./defects.cjs').grids(file) } catch { return null }
  const sent = new Set(sheets.map(title)), left = old.filter((o) => !sent.has(low(o.name)))
  // A longer book is not read to its end, so nobody knows here what would be lost.
  if (!left.length || old.length >= 40 || (!edit && TAKEN.test(ask))) return null
  const known = sheets.every((s) => old.some((o) => low(o.name) === title(s))) && !(before && ANEW.test(ask) && !FOLLOWS.test(ask))
  const all = left.map(written), keep = new Set(edit || known ? all : [])
  for (let n = -1; n < keep.size; ) { n = keep.size; const list = [...sheets, ...keep].flatMap(formulas); for (const s of all) if (!keep.has(s) && uses(list, s.name)) keep.add(s) }
  if (!keep.size) return null
  const kept = all.filter((s) => keep.has(s))
  return { sheets: [...structuredClone(sheets), ...structuredClone(kept)], kept, old }
}
const SUMS = /^\W*(?:(?:grand|sub) ?-?)?(?:total|sum|summe|gesamt)/i
const first = (cells) => low(cells.find((v) => typeof v === 'string' && v.trim() && v[0] !== '=' && !/^[-+(]?[$€£]?\s?[\d.,/-]+\s?[$€£%)]?$/.test(v.trim())))
// The rows of a list with their names, and the line that adds them up.
function lines(s) {
  const from = s.headers?.length ? 2 : 1, all = (s.rows || []).map((r, i) => [i + from, first(Array.isArray(r) ? r : Object.values(r || {}))])
  return { data: all.filter(([, k]) => k && !SUMS.test(k)), sums: new Map(all.filter(([, k]) => SUMS.test(k)).map(([n, k]) => [k, n])) }
}
// The formulas of the sheets that stay, for the rows and columns as they stand after the call. Changes the joined sheets.
function follow({ sheets, kept, old }) {
  const names = new Set(kept.map((s) => s.name))
  for (const s of sheets) {
    const o = old.find((x) => low(x.name) === title(s))
    if (!o || names.has(s.name) || !Array.isArray(s.rows)) continue
    const was = written(o), a = lines(was), b = lines(s)
    if (!a.data.length || !b.data.length) continue
    const [top, end] = [a.data[0][0], a.data.at(-1)[0]], grown = a.data.every(([n, k], i) => b.data[i]?.[1] === k && b.data[i][0] === n), heads = (s.headers || []).map(low), had = (was.headers || []).map(low)
    const col = (c) => { const h = had[column(c) - 1], at = h ? heads.indexOf(h) : -1; return at < 0 || heads.lastIndexOf(h) !== at || had.lastIndexOf(h) !== had.indexOf(h) ? c : letter(at + 1) }
    const same = new Map([...a.sums].map(([k, n]) => [n, b.sums.get(k)]))
    for (const x of sheets) if (names.has(x.name)) x.rows = x.rows.map((r) => r.map((v) => (typeof v !== 'string' || v[0] !== '=' ? v : v.replace(refs(o.name), (_, tab, d1, c1, e1, r1, d2, c2, e2, r2) => {
      let [p, q] = [r1, r2]
      if (c2 && r1 && r2 && +r2 === end && +r2 > +r1 && (grown || +r1 === top)) (q = String(b.data.at(-1)[0])), (p = +r1 === top ? String(b.data[0][0]) : r1)
      else if (!c2 && r1 && same.get(+r1)) p = String(same.get(+r1))
      return `${tab}${d1}${col(c1)}${e1}${p}${c2 ? `:${d2}${col(c2)}${e2}${q}` : ''}`
    }))))
  }
}
// What changed in the sheets that stay, cell by cell. Only formulas that read a sheet of the call are touched.
function changes(sheets, { kept, sheets: joined }) {
  const names = joined.filter((s) => !kept.some((k) => k.name === s.name)).map((s) => s.name), out = []
  for (const k of kept) {
    const followed = joined.find((s) => s.name === k.name), end = sheets.find((s) => title(s) === low(k.name)), now = Array.isArray(end?.rows) && end.rows.length === k.rows.length && !!end.headers?.length === !!k.headers?.length ? end : followed, from = k.headers ? 2 : 1
    k.rows.forEach((r, i) => r.forEach((v, c) => { const x = now.rows[i]?.[c]; if (typeof v === 'string' && v[0] === '=' && typeof x === 'string' && x[0] === '=' && x !== v && names.some((n) => uses([v, x], n))) out.push({ sheet: k.name, cell: letter(c + 1) + (i + from), formula: x }) }))
  }
  return out
}
module.exports = { join, follow, changes, written, lines }
