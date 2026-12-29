'use strict'
// Attached tables for a script. A table drawn in Markdown is no CSV: small models open it as one and get empty rows,
// or pick the numbers out with a pattern that takes the wrong ones. So its rows are laid down as a clean CSV as well.
const fs = require('node:fs'), path = require('node:path')

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|').replace(/^(\*\*|__|`)(.*)\1$/, '$2'))
// "1,204.6" is a number for people and a text for a script. "(1,200)" is how books write minus 1200.
const plain = (c) => {
  const m = /^(\()?\s*([-+−])?\s*[$€£]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(\))?$/.exec(c)
  return !m || !!m[1] !== !!m[5] ? c : (m[1] || /[-−]/.test(m[2] || '') ? '-' : '') + m[3].replace(/,/g, '') + (m[4] || '')
}
const quote = (c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)

// Every Markdown table in a text: its head and its rows.
function drawn(text) {
  const lines = String(text).split(/\r?\n/), found = []
  for (let i = 1; i < lines.length; i++) {
    if (!/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i]) || !lines[i - 1].includes('|')) continue
    const head = cells(lines[i - 1]), rows = []
    let at = i + 1
    for (; at < lines.length && lines[at].includes('|'); at++) rows.push(cells(lines[at]))
    // Two tables without an empty line between them: the last row is the head of the next one.
    if (rows.length) found.push({ head, rows })
    i = at
  }
  return found
}
// Reports draw their head over two rows: "Years ended December 31," stands over "2019 | 2018 | Change". The second row is only
// taken for a part of the head when it looks like nothing else. Otherwise it stays a row, so nothing gets lost.
const YEAR = /^(?:19|20)\d\d$/
function under(head, [row, ...below]) {
  const same = (c, k) => !c || head.indexOf(c) !== k
  const at = row.map((_, k) => k).filter((k) => k && row[k])
  return below.length > 0 && (!row[0] || /^\(.*\p{L}.*\)$/u.test(row[0])) && at.length > 1 && at.some((k) => same(head[k] || '', k)) &&
    at.every((k) => YEAR.test(row[k]) || /^[$€£%#]$/.test(row[k]) || (/\p{L}/u.test(row[k]) && !/^(?:[($€£+−-]*\d|n\.?\/?a\.?$)/i.test(row[k].replace(/^(?:19|20)\d\d\b/, '')))) &&
    at.every((k) => below.some((r) => /^[($€£+−\s-]*\d/.test(r[k] || '')))
}
// csv.DictReader keeps one value for each name. Two columns without a name, or with the same one, would lose all but the last.
function named({ head, rows }) {
  const width = Math.max(head.length, ...rows.map((r) => r.findLastIndex((c) => c) + 1)), all = Array.from({ length: width }, (_, k) => head[k] || '')
  let body = rows, names = all
  if (under(all, rows)) {
    let over = ''
    names = all.map((c, k) => { over = c || over; return [over, rows[0][k]].filter(Boolean).join(' ') })
    body = rows.slice(1)
  }
  const taken = new Set(names), seen = new Set()
  names = names.map((c, k) => {
    if (c && !seen.has(c)) { seen.add(c); return c }
    let n = c ? 2 : k + 1, name
    do name = c ? `${c} (${n++})` : `Column ${n++}`; while (taken.has(name) || seen.has(name))
    seen.add(name)
    return name
  })
  return { head: names, rows: body }
}
// A short view of the columns, so that the script does not have to guess their names.
const columns = (list) => list.slice(0, 24).map((c) => JSON.stringify(c.slice(0, 200))).join(', ')
function first(file) {
  const fd = fs.openSync(file, 'r')
  try { const b = Buffer.alloc(4096), n = fs.readSync(fd, b, 0, 4096, 0); return b.toString('utf8', 0, n).replace(/^\uFEFF/, '').split(/\r?\n/)[0] } finally { fs.closeSync(fd) }
}
// What a script needs to know about these attached files. `keep` stores a text under a name and gives its path back.
function about(tables, keep, free = () => true) {
  const out = []
  for (const { name, file } of tables.slice(0, 6)) {
    const opens = JSON.stringify(free(name) ? name : file)
    try {
      if (/\.(?:xlsx|xlsm|xls|ods)$/i.test(name)) { out.push(`pandas.read_excel(${opens}, sheet_name=None) reads the attached workbook.`); continue }
      if (/\.[ct]sv$/i.test(name)) { out.push(`open(${opens}, encoding="utf-8-sig") reads the attached file. Its first line: ${first(file).slice(0, 600)}`); continue }
      const list = fs.statSync(file).size > 4e6 ? [] : drawn(fs.readFileSync(file, 'utf8')).filter((t) => t.rows.length > 1).slice(0, 4).map(named)
      if (!list.length) { out.push(`open(${opens}, encoding="utf-8") reads the attached file.`); continue }
      list.forEach((t, i) => {
        const copy = `${path.parse(name).name}-table${list.length > 1 ? i + 1 : ''}.csv`
        const where = keep(copy, [t.head, ...t.rows.map((r) => t.head.map((_, k) => plain(r[k] ?? '')))].map((r) => r.map(quote).join(',')).join('\n') + '\n')
        out.push(`${JSON.stringify({ name: copy, readOnlyCopy: where })} holds the ${t.rows.length} rows of the table in ${name} as a clean CSV. csv.DictReader(open(${JSON.stringify(free(copy) ? copy : where)}, encoding="utf-8")) reads it. Its columns: ${columns(t.head)}.`)
      })
    } catch { out.push(`Its readOnlyCopy is ${JSON.stringify(file)}.`) }
  }
  return out.join('\n')
}
// A table with figures to work with. One that only explains words is none, and the first column only names or counts the rows.
const FIGURE = /^[^\p{L}\d]*\d[\d.,\s]*\D{0,12}$/u
const figures = (text) => drawn(text).some((t) => t.rows.length > 1 && t.rows.reduce((n, r) => n + r.slice(1).filter((c) => FIGURE.test(c)).length, 0) > 1)
module.exports = { about, drawn, plain, figures }
