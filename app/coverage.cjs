'use strict'
// A long table that was copied by hand loses rows, and what is left looks complete. So the names and numbers in a
// result are compared with the lists that it was made from: a result that holds nearly all of a list, but not all,
// has either left something out on purpose or lost it.
const fs = require('node:fs')
const path = require('node:path')
const SKIP = /^(?:node_modules|\.git|\.venv|venv|__pycache__|dist|build|cache|temp)$/i
const norm = (v) => String(v ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
const stem = (v) => norm(v).replace(/\.[a-z]\w{1,4}$/, '')
const few = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '')
// A value that names one thing: "INV-204", "ada@x.org", "Quiet cities". A bare small number may count anything.
const names = (v) => v.length > 1 && v.length <= 90 && (/\p{L}/u.test(v) || /\d{5,}/.test(v)) && !/^(?:yes|no|true|false|null|none|nan|unknown|\d{4}-\d\d?-\d\d?.*|\d\d?[./]\d\d?[./]\d{2,4}|\d+(?:[.,]\d+)*\s*\p{L}{1,3})$/iu.test(v)
function xlsx(file) {
  const z = require('./defects.cjs').unzip(file)
  if (!z) return []
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const shared = [...z.read('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]))
  return z.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).slice(0, 12).map((n) => [...z.read(n).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].slice(0, 20000).map((r) => {
    const row = []
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = [...(/\br="([A-Z]+)/.exec(c[1])?.[1] || '')].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1]
      row[at < 0 ? row.length : at] = /\bt="s"/.test(c[1]) ? shared[v] : /\bt="inlineStr"/.test(c[1]) ? plain(c[2] || '') : v
    }
    return row
  }))
}
// The rows of a table that is given as text.
function cells(file, value) {
  if (/\.json$/i.test(file)) {
    const x = JSON.parse(value), list = Array.isArray(x) ? x : Object.values(x || {}).find((y) => Array.isArray(y) && y.length > 2) || Object.entries(x || {})
    return list.map((y) => y && typeof y === 'object' ? Object.values(y) : [y])
  }
  const first = value.split('\n')[0]
  return require('./defects.cjs').split(value, /\.tsv$/i.test(file) ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',').slice(1)
}
// Every column of a table file: [{ name, values }]
function columns(file) {
  const ext = path.extname(file).toLowerCase(), out = []
  const add = (head, rows) => head.forEach((name, i) => { if (i < 40) out.push({ name: String(name ?? '').trim() || `column ${i + 1}`, values: rows.map((r) => r[i]) }) })
  if (ext === '.xlsx') for (const rows of xlsx(file)) { if (rows.length > 1) add([...rows[0]], rows.slice(1)) }
  else {
    const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    if (ext === '.json') {
      const walk = (x, name, deep) => {
        if (!x || typeof x !== 'object' || deep > 3) return
        const all = Array.isArray(x) ? x : Object.values(x), objects = all.length > 0 && all.every((y) => y && typeof y === 'object' && !Array.isArray(y))
        if (!Array.isArray(x) && all.length > 4 && (objects || new Set(all.map((y) => typeof y)).size === 1)) out.push({ name: name || 'the keys', values: Object.keys(x) })
        if (Array.isArray(x) && all.every((y) => typeof y === 'string')) return out.push({ name: name || 'the list', values: x })
        if (objects && all.length > 1) { const head = [...new Set(all.flatMap(Object.keys))].slice(0, 40); add(head, all.map((y) => head.map((k) => typeof y[k] === 'object' ? '' : y[k]))) }
        else for (const [k, y] of Object.entries(x)) walk(y, Array.isArray(x) ? name : k, deep + 1)
      }
      try { walk(JSON.parse(value), '', 0) } catch {}
    } else {
      const first = value.slice(0, value.indexOf('\n') + 1 || undefined), mark = ext === '.tsv' ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','
      const [head, ...rest] = require('./defects.cjs').split(value, mark)
      if (head) add(head, rest)
    }
  }
  return out
}
const SUM = /^(?:(?:grand |sub ?)?totals?|sum|all|average|mean)\b/i
// Lists in which every entry stands once: the ones that a complete result has to hold.
function keys(file) {
  return columns(file).flatMap(({ name, values }) => {
    const all = values.map((v) => String(v ?? '').trim()).filter((v) => v && !SUM.test(v)), one = new Map(all.map((v) => [norm(v), v]))
    return one.size >= 5 && one.size >= all.length * 0.6 && all.length >= values.length * 0.9 && [...one.keys()].filter(names).length >= one.size * 0.9 ? [{ name, set: one }] : []
  })
}
const KNOWN = new Map() // what a file held, as long as it has not changed
function lists(file, info) {
  const had = KNOWN.get(file)
  if (had?.at === info.mtimeMs) return had.lists
  let found = []
  try { found = keys(file) } catch {}
  if (KNOWN.size > 600) KNOWN.clear()
  KNOWN.set(file, { at: info.mtimeMs, lists: found })
  return found
}
// All lists of the project: columns of its tables, and folders that hold one file for each thing.
function sources(folder, own) {
  const out = []
  let left = 3000
  const walk = (dir, deep) => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    const kinds = entries.filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => path.parse(e.name)).filter((p) => p.ext)
    if (kinds.length >= 5 && kinds.length <= 500 && new Set(kinds.map((k) => k.name.toLowerCase())).size === kinds.length && new Set(kinds.map((k) => k.name.toLowerCase().replace(/\d+/g, '0'))).size <= 2 && kinds.some((k) => /\d/.test(k.name)))
      out.push({ file: path.relative(folder, dir).replaceAll('\\', '/') || 'the project folder', name: '', set: new Map(kinds.map((k) => [stem(k.base), k.name])) })
    for (const e of entries) {
      if (--left < 0) return
      const full = path.join(dir, e.name)
      if (e.isDirectory()) { if (deep < 5 && !SKIP.test(e.name)) walk(full, deep + 1); continue }
      if (full === own || !/\.(?:csv|tsv|json|xlsx)$/i.test(e.name) || /^(?:package(?:-lock)?|tsconfig)\.json$/i.test(e.name)) continue
      try {
        const info = fs.statSync(full)
        if (info.size > 4e6 || out.length > 400) continue
        for (const l of lists(full, info)) out.push({ file: path.relative(folder, full).replaceAll('\\', '/'), made: info.mtimeMs, ...l })
      } catch {}
    }
  }
  walk(folder, 0)
  return out
}
// "text" is what a document says. Tables are read from the file itself. "least" is the share that has to be there:
// a table copied by hand can lose a third, a script that leaves out a third does so on purpose.
function lost(file, folder, { text = '', least = 0.85 } = {}) {
  const own = path.resolve(file), found = []
  const from = sources(folder, own)
  if (!from.length) return null
  if (/\.(?:csv|tsv|json)$/i.test(own)) {
    let mine = []
    try { mine = columns(own) } catch { return null }
    for (const { name, values } of mine) {
      const have = new Set(values.map(norm).filter(names)), bare = new Set(values.map(stem).filter(names))
      if (have.size < 4) continue
      for (const s of from) {
        const set = s.name ? have : bare, in_ = [...s.set.keys()].filter((k) => set.has(k))
        // This column comes from that list, or a good part of it does when several lists were put together.
        if ((in_.length >= set.size * 0.9 || in_.length >= 12) && in_.length >= s.set.size * least && in_.length < s.set.size) found.push({ ...s, all: in_.length >= set.size * 0.9, column: name, has: in_.length, gone: [...s.set].filter(([k]) => !set.has(k)).map(([, v]) => v) })
      }
    }
  } else if (text) {
    const said = ' ' + norm(text).replace(/[^\p{L}\p{N}@.]+/gu, ' ') + ' '
    const has = (k) => said.includes(' ' + k.replace(/[^\p{L}\p{N}@.]+/gu, ' ').trim() + ' ') || said.includes(' ' + k.replace(/[^\p{L}\p{N}@.]+/gu, ' ').trim() + '. ')
    for (const s of from) {
      const in_ = [...s.set.keys()].filter(has)
      if (s.set.size <= 400 && in_.length >= Math.max(5, s.set.size * least) && in_.length < s.set.size) found.push({ ...s, has: in_.length, gone: [...s.set].filter(([k]) => !has(k)).map(([, v]) => v) })
    }
  }
  // The list that holds everything of this file and fits best says it. The same loss seen from five files is one loss.
  const best = found.sort((a, b) => !!b.all - !!a.all || b.has / b.set.size - a.has / a.set.size)[0]
  return best ? { file: best.file, name: best.name, has: best.has, of: best.set.size, gone: best.gone } : null
}
// "For each boat number", and the entries stand under the names of the boats.
const KEY = /\b(?:each|every|per|by|for (?:the|all)|keys?(?: (?:is|are))?(?: the)?)\s+(?:[\w-]+\s+){0,2}?(ids?|numbers?|codes?|sku|isbn|no)\b/i
function miskeyed(file, folder, about) {
  const want = /\.json$/i.test(file) && KEY.exec(about)?.[1].toLowerCase().replace(/s$/, '')
  if (!want) return ''
  let data
  try { data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return '' }
  const mine = data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data) : []
  if (mine.length < 3) return ''
  const isKey = new RegExp(`(?:^|[^a-z])${want}(?:$|[^a-z])`, 'i'), own = path.resolve(file)
  for (const s of sources(folder, own)) {
    if (!s.name || isKey.test(s.name) || !/\.(?:csv|tsv|json|xlsx)$/i.test(s.file)) continue
    if (mine.filter((k) => s.set.has(norm(k))).length < Math.max(3, mine.length * 0.7)) continue
    const all = columns(path.resolve(folder, s.file)), here = all.find((c) => c.name === s.name), id = all.find((c) => isKey.test(c.name) && c.values.length === here?.values.length)
    if (!id || mine.some((k) => id.values.some((v) => norm(v) === norm(k)))) continue
    const at = here.values.findIndex((v) => mine.some((k) => norm(k) === norm(v)))
    return `uses the "${s.name}" as the name of each entry (${here.values[at]}), but the request wants the "${id.name}": take it from ${s.file}, there it is ${id.values[at]}`
  }
  return ''
}
const says = (l) => `holds ${l.has} of the ${l.of} ${l.name ? `values under "${l.name}" in ${l.file}` : `things that have a file in ${l.file}`}. Not in it: ${few(l.gone, 12)}`
module.exports = { xlsx, cells, lost, miskeyed, says, columns, keys, few }
