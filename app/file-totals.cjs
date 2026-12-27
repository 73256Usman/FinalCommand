'use strict'
// "Net cash to close: $46,500", and the Word file beside it says $55,500. The amounts of an answer are compared with the ones that this job
// wrote into its workbooks and documents, line by line: only the same words with another number are a contradiction.
const path = require('node:path'), fs = require('node:fs')
const AMOUNT = /(?<![\w.,/:-])([-−–]\s?)?(?:[$€£]|(?:USD|EUR|GBP)\s?)?\s?([-−–]\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d\w]|[.,/:-]\d|\s?%)/u
const PAST = /\b(?:before|previous\w*|earlier|original\w*|old|was|were|used to|instead of|up from|down from|rather than|if|would|could|example|e\.g|about|around|roughly|approximately|almost|nearly|over|under|per|each)\b/i
const clean = (s) => String(s).replace(/[*_`#>|]+/g, ' ').replace(/[’']/g, '').trim()
const label = (s) => clean(s).toLowerCase().replace(/^\W*(?:\d+[.)]\s+)?/, '').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(?:the|your|a|an|is|are|of|now|amount|final|overall|comes? to|shows?)\b/g, ' ').replace(/\s+/g, ' ').trim()
const number = (s) => { const m = AMOUNT.exec(s); return m ? (m[1] || m[2] ? -1 : 1) * +m[3].replace(/,/g, '') : null }
const only = (s) => { const v = clean(s), m = AMOUNT.exec(v); return !!m && !/[\p{L}\d]/u.test(v.replace(m[0], '').replace(/USD|EUR|GBP|\.00/g, '')) }
const good = (l) => l.length > 2 && l.length < 60 && l.split(' ').length < 7 && /\p{L}{3}/u.test(l) && !/^(?:row|page|sheet|slide|step|line|column|section|chapter|version|file|item|month|week|day|year|date|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(l)
// The lines that name one thing and give one number: "Total income: $6,350", "Total income is $6,350", "| Total income | $6,350 |".
function lines(text) {
  const all = []
  for (const raw of String(text).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n/)) {
    if (/\|/.test(raw)) {
      const cells = raw.replace(/^row \d+:/, '').split('|').map(clean).filter((v, i, a) => v || (i && i < a.length - 1)), l = label(cells[0] || ''), numbers = cells.slice(1).filter(Boolean)
      if (numbers.length === 1 && only(numbers[0]) && good(l)) all.push([l, number(numbers[0]), clean(cells[0])])
      continue
    }
    for (const part of raw.split(/(?<=[.!?;])\s+|(?<=\d),?\s+(?:and|while|but|so|with)\s+/)) {
      const s = clean(part), m = /^(?:[-•]\s*)?([^:=\d]{3,60}?)\s*(?::|=|\s(?:is|are|comes to|now shows|shows)\s)\s*(.+)$/iu.exec(s)
      if (!m || PAST.test(s)) continue
      const rest = m[2].replace(/[.!]$/, ''), found = AMOUNT.exec(rest), l = label(m[1])
      // "$53,500 - $7,000 = $46,500" is a calculation, and its result stands last.
      if (!found || !good(l) || /^\D*\p{L}{2}/u.test(rest.replace(/\b(?:USD|EUR|GBP)\b/g, '').slice(0, found.index))) continue
      const more = rest.split('=').at(-1), value = /=/.test(rest) ? number(more) : rest.replace(found[0], '').match(/\d/) ? null : number(rest)
      if (value !== null) all.push([l, value, clean(m[1])])
    }
  }
  return all
}
const same = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.011 || Math.round(Math.abs(a)) === Math.abs(b) || Math.round(Math.abs(b)) === Math.abs(a)
// What the answer says otherwise than the file: [{ name, said, holds, file }].
function differs(said, files) {
  const told = lines(said), out = []
  if (!told.length) return out
  for (const { file, text } of files) {
    const rows = lines(text), all = [...String(text).matchAll(new RegExp(AMOUNT, 'gu'))].map((m) => +m[3].replace(/,/g, '')), by = new Map()
    for (const [l, n] of rows) by.set(l, [...(by.get(l) || []), n])
    for (const [l, n, name] of told) {
      const own = by.get(l)
      // Two lines of that name in the file, or a number that stands somewhere else in it: then it may be meant.
      if (!own || own.some((v) => !same(v, own[0])) || own.some((v) => same(v, n)) || all.some((v) => same(v, n)) || Math.abs(n) < 10) continue
      if (!out.some((o) => o.name === name)) out.push({ name, said: n, holds: own[0], file: path.basename(file) })
    }
  }
  return out
}
// The workbooks and documents that the steps of this job wrote and that are still there.
function written(steps, folder) {
  const files = new Set()
  for (const s of steps) {
    if (!s.ok) continue
    let args = {}
    try { args = JSON.parse(s.args) } catch {}
    const list = [s.name === 'write' || s.name === 'edit' ? args.file_path : '', ...[...String(s.said).matchAll(/"(?:created|converted)":\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`))]
    const changed = /"fileChanges":\s*(\[(?:"(?:[^"\\]|\\.)*",?\s*)*\])/.exec(s.said)?.[1]
    try { for (const x of JSON.parse(changed || '[]')) if (/^(?:created|changed|updated)/i.test(x)) list.push(x.replace(/^\w+:?\s+/, '')) } catch {}
    for (const f of list) if (typeof f === 'string' && /\.(?:xlsx|docx)$/i.test(f)) files.add(path.resolve(folder, f))
  }
  return [...files].filter((f) => { try { return fs.statSync(f).size < 3e6 } catch { return false } }).slice(-3)
}
const money = (n) => (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
async function find(said, steps, folder, signal) {
  if (!said || !lines(said).length) return []
  const files = []
  for (const file of written(steps, folder)) {
    try { files.push({ file, text: (await require('./document-search.cjs').parts(file, signal)).list.map((p) => p.text.replace(/\nformulas: [^\n]*/g, '')).join('\n') }) } catch {}
  }
  return differs(said, files)
}
const told = (list) => list.slice(0, 5).map((d) => `${d.name}: you were going to say ${money(d.said)}, and ${d.file} has ${money(d.holds)}`).join('; ')
module.exports = { find, differs, lines, written, told }
