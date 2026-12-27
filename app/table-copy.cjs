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
// A short view of the columns, so that the script does not have to guess their names.
const columns = (list) => list.slice(0, 24).map((c) => JSON.stringify(c.slice(0, 60))).join(', ')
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
      const list = fs.statSync(file).size > 4e6 ? [] : drawn(fs.readFileSync(file, 'utf8')).filter((t) => t.rows.length > 1).slice(0, 4)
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
module.exports = { about, drawn, plain }
