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
const q = JSON.stringify, letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26)), columns = (list) => list.slice(0, 24).map((c) => JSON.stringify(c.slice(0, 200))).join(', ')
function first(file) {
  const fd = fs.openSync(file, 'r')
  try { const b = Buffer.alloc(4096), n = fs.readSync(fd, b, 0, 4096, 0); return b.toString('utf8', 0, n).replace(/^\uFEFF/, '').split(/\r?\n/)[0] } finally { fs.closeSync(fd) }
}
// What a script needs to know about these attached files. `keep` stores a text under a name and gives its path back.
// Where the names of each sheet stand, and how they are written. The line for the whole workbook said nothing of it, so the first scripts of a job failed one after the other: a date
// above the table, a name without its closing bracket, dates that are texts in some rows (issue 225).
const NUMBER = /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i, DAY = /^\d{4}-\d\d?-\d\d?|^\d\d?[/.]\d\d?[/.]\d{2,4}/
function sheets(file, opens, cells) {
  if (!/\.xls[xm]$/i.test(file) || fs.statSync(file).size > 3e6) return ''
  const out = [], all = require('./defects.cjs').grids(file)
  for (const { name, rows, wide, spaces } of all.slice(0, 8)) {
    const list = [...rows].sort((a, b) => a[0] - b[0]), at = list.findIndex(([, r], i) => i < 30 && r.size >= 2 && [...r.values()].every((o) => o.v && !o.f && !NUMBER.test(o.v)) && Math.max(list[i + 1]?.[1].size * 2, list[i + 1]?.[1].size > 3 ? 1e9 : 0) >= r.size)
    // "Item, 2023, 2024" are names as well, and "Resident 1" above "Resident 2" is none.
    const shape = (o) => (o?.v || '').replace(/\d+/g, '#'), head = at < 0 ? [] : [...list[at][1].values()]
    if (at < 0 || list.slice(0, at).some(([, r]) => r.size > 2 && [...r.values()].filter((o) => YEAR.test(o.v)).length > 1) || head.some((o) => o.v.length > 90) || (/\d/.test(head[0].v) && shape(head[0]) === shape(list[at + 1][1].values().next().value))) continue
    const body = list.slice(at + 1).map(([, r]) => r), cols = [...list[at][1]], mixed = cols.flatMap(([c, o]) => { const has = body.map((r) => r.get(c)).filter((x) => x?.v), texts = has.filter((x) => x.t && /\d/.test(x.v)); return texts.length && has.length > 2 && has.some((x) => !x.t && NUMBER.test(x.v)) ? [`In ${q(o.v)} ${texts.length} of ${has.length} values are text, such as ${q(texts[0].v.slice(0, 40))}: turn all of them into one kind first${DAY.test(texts[0].v) ? ', with pandas.to_datetime(column, format="mixed")' : ''}.`] : [] })
    const names = cols.map(([, o], i) => { const exact = (x) => (x.whole ?? x.v).replace(/\r\n?/g, '\n'), twice = cols.slice(0, i).filter(([, x]) => exact(x) === exact(o)).length; return exact(o) + (twice && !cells ? '.' + twice : '') })
    // The same for openpyxl, which counts cells: "column 7" was Week to Date Stock in one script and Month to Date Sales in the next.
    if (cells) { out.push(`Sheet ${q(name)}: the names stand in row ${list[at][0]}: ${cols.slice(0, 30).map(([c], i) => `${letter(c)} ${q(names[i].slice(0, 80))}`).join(', ')}. The rows below go from ${list[at + 1][0]} to ${rows.size < 5000 ? list.at(-1)[0] : 'more than 5000'}.`); continue }
    // A date beside the title, or a cell with nothing but a color, brings an empty column "Unnamed: 3" along. Eight headings were then written over nine values.
    const from = cols[0][0], to = cols.at(-1)[0], own = (from > 1 || wide > to) && to - from === cols.length - 1 && body.every((r) => [...r.keys()].every((c) => c >= from && c <= to))
    // 116 stores over 267 rows: the script counted the empty ones as stores.
    const none = rows.size < 5000 ? list.at(-1)[0] - list[at][0] - body.length : 0
    out.push(`pandas.read_excel(${opens}, sheet_name=${q(name)}${list[at][0] > 1 ? `, header=${list[at][0] - 1}` : ''}${own ? `, usecols="${letter(from)}:${letter(to)}"` : ''}) gives its ${rows.size < 5000 ? body.length : 'more than 5000'} rows${none > 0 ? ` and empty ones between them, which ${spaces ? '.replace(r"^\\s*$", float("nan"), regex=True)' : ''}.dropna(how="all") takes out` : ''}. Its columns, written exactly so: ${columns(names)}.${mixed.length ? ' ' + mixed.slice(0, 3).join(' ') : ''}`)
  }
  return out.length && out.length * 2 >= all.length ? out.join('\n') : ''
}
function about(tables, keep, free = () => true) {
  const out = []
  for (const { name, file } of tables.slice(0, 6)) {
    const opens = JSON.stringify(free(name) ? name : file)
    try {
      if (/\.(?:xlsx|xlsm|xls|ods)$/i.test(name)) { out.push(sheets(file, opens) || `pandas.read_excel(${opens}, sheet_name=None) reads the attached workbook.`); continue }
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
// What a step that changes an attached workbook gets to know about its sheets.
function layout(file) {
  try { return sheets(file, '', true).slice(0, 6000) } catch { return '' }
}
// A table with figures to work with. One that only explains words is none, and the first column only names or counts the rows.
const FIGURE = /^[^\p{L}\d]*\d[\d.,\s]*\D{0,12}$/u
const figures = (text) => drawn(text).some((t) => t.rows.length > 1 && t.rows.reduce((n, r) => n + r.slice(1).filter((c) => FIGURE.test(c)).length, 0) > 1)
module.exports = { about, layout, drawn, plain, figures }
