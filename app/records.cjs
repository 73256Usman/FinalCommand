'use strict'
// Reads exported records: CSV, TSV, JSON lines, JSON lists and plain logs. Every row keeps the number of its line.
// Nothing here knows a product or a field name. What a column holds is told from its values.
const fs = require('node:fs')
const path = require('node:path')
const KIND = /\.(?:csv|tsv|jsonl|ndjson|json|log|txt)$/i
const MB = 1024 * 1024
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

// Seconds since 1970, or undefined. A time without a zone is taken as it stands, the same way everywhere.
function time(v) {
  const s = String(v ?? '').trim()
  let m = /^(\d{4})[-/](\d\d)[-/](\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:[.,](\d+))?)?\s*(Z|UTC|GMT|[+-]\d\d:?\d\d)?$/i.exec(s)
  if (m) {
    const zone = /^([+-])(\d\d):?(\d\d)$/.exec(m[8] || ''), off = zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 3600 + Number(zone[3]) * 60) : 0
    return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 1000 + Number('0.' + (m[7] || 0)) - off
  }
  m = /^(\d{1,2})\/(\w{3}|\d{1,2})\/(\d{4})[: ](\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*(AM|PM)?/i.exec(s)
  if (m) {
    // 23/Dec/2026 as in web server logs, or the American 12/23/2026.
    const named = MONTHS.indexOf(m[2].toLowerCase()), day = named < 0 ? +m[2] : +m[1], month = named < 0 ? m[1] - 1 : named
    const hour = (+m[4] % (m[7] ? 12 : 24)) + (/pm/i.test(m[7] || '') ? 12 : 0)
    return month < 12 ? Date.UTC(+m[3], month, day, hour, +m[5], +(m[6] || 0)) / 1000 : undefined
  }
  m = /^(\w{3})\s+(\d{1,2}) (\d\d):(\d\d):(\d\d)$/.exec(s)
  if (m && MONTHS.includes(m[1].toLowerCase())) return Date.UTC(2000, MONTHS.indexOf(m[1].toLowerCase()), +m[2], +m[3], +m[4], +m[5]) / 1000
  if (/^1[0-9]{9}(?:\.\d+)?$/.test(s)) return Number(s)
  if (/^1[0-9]{12}$/.test(s)) return Number(s) / 1000
}

function* cells(text, sep) {
  let row = [], from = 0, line = 1, start = 1
  const n = text.length
  while (from < n) {
    let value
    if (text[from] === '"') {
      let to = from + 1
      while (to < n && (text[to] !== '"' || text[to + 1] === '"')) { if (text[to] === '\n') line++; to += text[to] === '"' ? 2 : 1 }
      value = text.slice(from + 1, to).replaceAll('""', '"')
      from = to + 1
      while (from < n && text[from] !== sep && text[from] !== '\n') from++
    } else {
      let to = from
      while (to < n && text[to] !== sep && text[to] !== '\n') to++
      value = text.slice(from, to).replace(/\r$/, '')
      from = to
    }
    row.push(value)
    if (from >= n || text[from] === '\n') { yield { row, line: start }; row = []; start = ++line; from++ }
    else if (++from >= n) { row.push(''); yield { row, line: start } }
  }
}
function flat(value, name = '', out = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) flat(v, name ? name + '.' + k : k, out)
  else out[name] = Array.isArray(value) ? value.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : v)).join(', ') : value === null || value === undefined ? '' : String(value)
  return out
}
const STAMP = /^\W{0,2}(\d{4}[-/]\d\d[-/]\d\d[T ]\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?(?:Z|[+-]\d\d:?\d\d)?|\w{3}\s+\d{1,2} \d\d:\d\d:\d\d|\d{1,2}\/(?:\w{3}|\d{1,2})\/\d{4}[: ]\d{1,2}:\d\d(?::\d\d)?(?: [AP]M)?|1\d{9}(?:\.\d+)?)/

function parse(file, text) {
  const rows = [], put = (line, data) => rows.push({ line, data })
  text = text.replace(/^\uFEFF/, '')
  const ext = path.extname(file).toLowerCase()
  if (ext === '.csv' || ext === '.tsv') {
    const head = text.slice(0, text.indexOf('\n') + 1 || undefined), sep = ext === '.tsv' ? '\t' : (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ','
    let names
    for (const { row, line } of cells(text, sep)) {
      if (!names) { names = row.map((x, i) => x.trim() || 'column ' + (i + 1)); continue }
      if (row.length === 1 && !row[0].trim()) continue
      put(line, Object.fromEntries(names.map((k, i) => [k, row[i] ?? ''])))
    }
  } else if (/^\s*\[/.test(text) && ext === '.json') {
    const list = JSON.parse(text)
    if (list.every((x) => x && typeof x === 'object')) list.forEach((x, i) => rows.push({ entry: i + 1, data: flat(x) }))
  } else {
    const lines = text.split('\n')
    let bad = 0
    lines.forEach((s, i) => {
      if (!s.trim()) return
      if (/^\s*\{/.test(s)) { try { return put(i + 1, flat(JSON.parse(s))) } catch { return void bad++ } }
      const at = STAMP.exec(s)
      if (!at) return void bad++
      const data = { time: at[1] }, rest = s.slice(at[0].length).replace(/\r$/, '')
      const words = rest.replace(/([\w.-]+)=("[^"]*"|\S+)/g, (_, k, v) => { data[k] = v.replace(/^"|"$|[,;]$/g, ''); return ' ' })
      for (const [j, ip] of [...words.matchAll(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g)].entries()) if (j < 3) data[j ? 'address ' + (j + 1) : 'address'] ??= ip[0]
      const by = /^\W*([\w.-]+)\s+([\w./-]+)(?:\[\d+\])?:/.exec(words)
      if (by) { data.source = by[1]; data.program = by[2] }
      data.message = words.replace(/\s+/g, ' ').trim()
      put(i + 1, data)
    })
    if (bad > rows.length / 4) return []
  }
  return rows
}

// What each column holds: a time, an amount, a name that can be followed, or one of a few kinds.
function columns(rows) {
  const names = [...new Set(rows.slice(0, 500).flatMap((r) => Object.keys(r.data)))], out = {}
  for (const k of names) {
    const all = new Map()
    let full = 0, times = 0, numbers = 0, words = 0
    for (const r of rows) {
      const v = r.data[k]
      if (v === undefined || v === '') continue
      full++
      all.set(v, (all.get(v) || 0) + 1)
      if (/^-?\d+(?:\.\d+)?$/.test(v)) numbers++
      if (full <= 400 && time(v) !== undefined) times++
      if (sentence(v)) words++
    }
    if (!full) continue
    const label = /(?:^|[^a-z])(?:id|pid|port|code|status|number|no|nr|event|zip|phone|level|type)s?$|(?:Id|ID|Port|Code|Number)$/.test(k)
    let entropy = 0
    for (const n of all.values()) entropy -= (n / full) * Math.log2(n / full)
    out[k] = {
      kind: times >= Math.min(full, 400) * 0.8 && !(numbers === full && !/time|date|stamp|epoch|^ts$|^t$/i.test(k)) ? 'time' : numbers > full * 0.95 && !label ? 'amount' : 'name',
      all, full, entropy, sentences: words / full, spread: all.size,
    }
    if (out[k].kind === 'amount') out[k].high = rows.map((r) => Number(r.data[k])).filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(full * 0.99)]
  }
  return out
}
// Seven or more plain words in a row are a sentence, in any field.
const sentence = (v) => /(?:(?<![\p{L}\d\\/.-])\p{L}{1,15}(?:['’]\p{L}+)?[,:;.!?]?\s+){6}\p{L}{2,}/u.test(v)

function load(file, name = path.basename(file)) {
  const st = fs.statSync(file)
  if (!st.isFile() || st.size > 24 * MB) return
  const text = fs.readFileSync(file, 'utf8')
  if (text.includes('\0')) return
  let rows
  try { rows = parse(file, text) } catch { return }
  // A log of two lines can hold the whole story. Loose text needs more lines before it counts as a log.
  if (rows.length < (/\.(?:csv|tsv|jsonl|ndjson)$/i.test(file) ? 1 : 5)) return
  const cols = columns(rows), when = Object.keys(cols).find((k) => cols[k].kind === 'time')
  if (!when) return
  for (const r of rows) r.t = time(r.data[when])
  return { file, name, rows, cols, when, size: st.size }
}
// Sentences in a line that stand in a field which otherwise holds none. In a list of tickets a sentence is normal.
const STRAY = 0.2
function stray(file, line) {
  let set
  try { set = KIND.test(file) && load(file) } catch {}
  const row = set && set.rows.find((r) => r.line === line)
  return row ? Object.entries(row.data).filter(([k, v]) => set.cols[k]?.sentences < STRAY && sentence(v)).map(([, v]) => v).join(' ') : ''
}
// The record files of a project, without the folders that hold programs.
function find(folder, { deep = 3, most = 40, total = 40 * MB } = {}) {
  const out = []
  let size = 0
  const walk = (at, left) => {
    let list = []
    try { list = fs.readdirSync(at, { withFileTypes: true }) } catch {}
    for (const e of list.sort((a, b) => a.isDirectory() - b.isDirectory())) {
      if (out.length >= most || /^\.|^(?:node_modules|venv|__pycache__|dist|build)$/i.test(e.name)) continue
      const f = path.join(at, e.name)
      if (e.isDirectory()) left && walk(f, left - 1)
      else if (e.isFile() && KIND.test(e.name)) {
        const n = fs.statSync(f).size
        if (n > 24 * MB || size + n > total) continue
        size += n
        out.push(f)
      }
    }
  }
  walk(folder, deep)
  return out
}
module.exports = { time, parse, columns, load, find, sentence, stray, STRAY, KIND }
