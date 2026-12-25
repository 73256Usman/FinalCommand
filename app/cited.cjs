'use strict'
// A result that says "sales.csv line 12 shows it" is only worth something when line 12 does. The app opens every line
// that a result points to and compares it with what is said about it.
const fs = require('node:fs')
const path = require('node:path')
const records = require('./records.cjs')
const LINE = /(?:^|[^a-z])(?:line|row|entry|zeile)(?:s|_?(?:no|nr|number))?$|line(?:No|Number)?$/i
const FILE = /^[^\n<>|"?*]{1,200}\.(?:csv|tsv|jsonl|ndjson|json|log|txt|md|xml|ya?ml|eml|html?|py|js|ts|cs|java|go|rs|sql|ini|conf)$/i
// "auth.log line 12", "auth.log, lines 12 and 14", "auth.log:12", "auth.log:12,14" and "auth.log#L12". "notes.md: 3 items" and "app.log:08:14" name no line.
const NAME = String.raw`(?<![\w\\/:.])((?:[\w-]+[\\/])*[\w-]+\.(?:csv|tsv|jsonl|ndjson|json|log|txt|md))`
const PROSE = new RegExp(NAME + String.raw`[\x60"'*]*(?:(?:\s*[:#]\s*|,?\s*\(?\s*)(?:lines\s*(\d{1,8}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*[-–]\s*)\d{1,8}\b)*)|line\s*(\d{1,8}))\b|(?::|#L?)(\d{1,8}(?:(?:,\s?|[-–]L?)\d{1,8})*)(?![\d:]|[.,-]\d))`, 'gi')
const lower = (s) => String(s).toLowerCase()

function pointers(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => pointers(v, out))
  else if (value && typeof value === 'object') {
    const all = Object.entries(value), file = all.find(([, v]) => typeof v === 'string' && FILE.test(v.trim())), line = all.find(([k, v]) => LINE.test(k) && /^\s*\d{1,8}\s*$/.test(String(v)))
    if (file && line) out.push({ file: file[1].trim(), line: Number(line[1]), says: all.filter(([k, v]) => typeof v === 'string' && k !== file[0] && k !== line[0]).map(([, v]) => v).join(' ') })
    else all.forEach(([, v]) => pointers(v, out))
  }
  return out
}
function read(text, name) {
  if (/\.json$/i.test(name)) { try { return pointers(JSON.parse(text)) } catch { return [] } }
  return prose(text)
}
// What a report says about a line stands beside it: in the same sentence, or in the line above a bare "Evidence: auth.log:12".
function prose(text) {
  const out = []
  let before = '', heads = null, code = false
  for (const row of text.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(row)) code = !code
    if (/^\s*\|.*\|\s*$/.test(row)) {
      const cells = row.trim().slice(1, -1).split('|').map((c) => c.replace(/[`*_]+(?=\s|$)|(?<=^|\s)[`*_]+/g, '').trim())
      if (!heads) { heads = cells; continue }
      const at = heads.findIndex((h) => LINE.test(h)), file = cells.find((c) => FILE.test(c))
      if (at >= 0 && file && /^\d{1,8}(?:\s*[,-]\s*\d{1,8})*$/.test(cells[at] || '')) {
        const lines = cells[at].match(/\d+/g).map(Number)
        out.push(...lines.map((line) => ({ file, line, says: cells.filter((c, i) => i !== at && c !== file).join(' '), told: lines.length })))
        continue
      }
    } else heads = null
    for (const part of code ? [row] : row.split(/(?<=[.!?])\s+(?=[\p{Lu}*`-])/u)) {
      const found = [...part.matchAll(PROSE)].flatMap((m) => (m[2] || m[3] || m[4]).match(/\d+/g).map((n) => ({ file: m[1], line: Number(n) })))
      const rest = part.replace(PROSE, ' ')
      out.push(...found.map((p) => ({ ...p, says: names(rest).length ? rest : before + ' ' + rest, told: found.length })))
      if (rest.trim()) before = found.length ? '' : rest
    }
  }
  return out
}
// Names of one thing: they hold a digit, a dot or an underscore. Ordinary words and plain numbers are none.
const WHEN = /\d{4}[-/]\d\d[-/]\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?)?(?:Z|[+-]\d\d:?\d\d)?|\b\d{1,2}:\d\d(?::\d\d(?:[.,]\d+)?)?(?:Z|[+-]\d\d:?\d\d)?/g
const names = (s) => [...new Set((s.replace(WHEN, ' ').match(/[\p{L}\d][\p{L}\d_.@$\\-]{2,}/gu) || []).map((w) => lower(w.replace(/[.\\-]+$/, ''))))].filter((w) => /[\d_.@\\]/.test(w) && /\p{L}|\d\.\d/u.test(w) && !/^\d+(?:st|nd|rd|th|s|x|gb|mb|kb|am|pm|%)$/.test(w))
const holds = (line, w) => { for (let at = line.indexOf(w); at >= 0; at = line.indexOf(w, at + 1)) if (!/[\p{L}\d]/u.test(line[at - 1] || '') && !/[\p{L}\d]/u.test(line[at + w.length] || '')) return true; return false }
const chain = (s) => (lower(s).match(/[\p{L}\d]+/gu) || [])
// Six words in a row that stand in both.
function repeats(says, line) {
  const a = chain(says), b = ' ' + chain(line).join(' ') + ' '
  for (let i = 0; i + 6 <= a.length; i++) if (b.includes(' ' + a.slice(i, i + 6).join(' ') + ' ')) return true
  return false
}

function check(text, name, folder) {
  const found = [], had = new Map(), root = path.resolve(folder)
  const open = (f) => {
    if (!had.has(f)) {
      let lines
      try {
        const full = require('./file-place.cjs').place(root, f)
        if ((full + path.sep).startsWith(root + path.sep) && fs.statSync(full).size < 24 * 1024 * 1024) lines = fs.readFileSync(full, 'utf8').replace(/\r/g, '').split('\n')
      } catch {}
      had.set(f, lines && { lines, low: lines.map(lower) })
    }
    return had.get(f)
  }
  for (const p of read(text, name).slice(0, 60)) {
    const src = open(p.file), at = `${p.file} line ${p.line}`
    if (!src) { if (/[\\/]/.test(p.file) || (p.says && !p.told)) found.push(`There is no file ${p.file}.`); continue }
    const line = src.lines[p.line - 1]
    if (!line?.trim()) { found.push(`${at} does not exist or is empty. The file has ${src.lines.filter((x) => x.trim()).length} filled lines.`); continue }
    if (!p.says) continue
    const wanted = names(p.says).filter((w) => !lower(p.file).includes(w)), gone = wanted.filter((w) => !holds(src.low[p.line - 1], w))
    // Only a name that this file knows. Something that stands in none of its lines may be the writer's own word.
    const elsewhere = gone.filter((w) => !FILE.test(w) && src.low.some((l) => holds(l, w)))
    // A sentence names more than one line has to show. There, it is wrong when the line shows nothing of it, or when another line shows all.
    const known = p.told ? wanted.filter((w) => !FILE.test(w) && src.low.some((l) => holds(l, w))) : wanted, kept = known.length - elsewhere.length
    const wrong = p.told ? elsewhere.length > 0 && (!kept || (p.told === 1 && kept * 2 < known.length && src.low.some((l) => known.every((w) => holds(l, w))))) : elsewhere.length && elsewhere.length >= wanted.length / 2
    if (wrong) {
      const right = src.low.map((l, i) => [i + 1, (p.told ? known : wanted).filter((w) => holds(l, w)).length]).filter(([, n]) => n === (p.told ? known.length : wanted.length) && n).map(([i]) => i)
      found.push(`${at} does not hold ${elsewhere.slice(0, 3).join(', ')}. It says: ${line.slice(0, 240)}${right.length ? `\n  ${known.slice(0, 4).join(', ')} stand${known.length === 1 ? 's' : ''} in line${right.length > 1 ? 's' : ''} ${right.slice(0, 5).join(', ')}.` : ''}`)
    }
    if (records.sentence(line) && repeats(p.says, records.stray(path.resolve(root, p.file), p.line))) found.push(`${at} is used as a reason because of a sentence that stands in it. Anybody who can cause such a line can write any words there, so it proves nothing. Judge without it, from what the lines show was done.`)
  }
  return [...new Set(found)]
}
// The same text without what somebody wrote into a record. A model that reads such a sentence again believes it again.
const HIDDEN = '[words that somebody wrote into this record, they prove nothing]'
function mask(text, name, folder) {
  let value
  try { value = JSON.parse(text) } catch { return text }
  const root = path.resolve(folder)
  const hide = (v) => {
    if (Array.isArray(v)) return v.map(hide)
    if (!v || typeof v !== 'object') return v
    const p = pointers([v])[0], own = p && pointers(Object.values(v)).length ? undefined : p
    let stray = ''
    if (own) try { const full = path.resolve(root, own.file); if ((full + path.sep).startsWith(root + path.sep)) stray = records.stray(full, own.line) || '' } catch {}
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stray && typeof x === 'string' && repeats(x, stray) ? HIDDEN : hide(x)]))
  }
  const out = hide(value)
  return JSON.stringify(out) === JSON.stringify(value) ? text : JSON.stringify(out, null, 2)
}
module.exports = { check, mask, read, names }
