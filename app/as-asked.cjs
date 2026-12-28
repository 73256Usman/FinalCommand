'use strict'
// Whether an Office file really holds what a script was to put into it. A script that skips its own work ends
// without any error: a condition that was never true, a value taken for a row number, a second run on a file
// that it had changed already. The answer then says "done". The file itself is compared with the script, with
// the request, and with the copy from before the job.
const path = require('node:path')
const jobs = new Map()
const key = (file) => path.resolve(file).toLowerCase()
const squash = (s) => String(s).replace(/&(amp|lt|gt|quot|apos);/g, (_, x) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[x]).toLowerCase().replace(/\s+/g, '')
const times = (text, part) => (part ? text.split(part).length - 1 : 0)
// A workbook stores each word once, however many cells show it, so there the cells are read.
function text(file) {
  if (!file) return ''
  const at = file.path || file, kind = file.kind || at
  if (!/\.xls[xm]$/i.test(kind)) return require('./step-notes.cjs').content(at, kind)
  try { return require('./defects.cjs').grids(at).flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].filter((c) => !c.f).map((c) => c.v))).join(' | ') } catch { return '' }
}
// With the letter in front, or f"=SUM('Orders'!B:B)" gives the text 'Orders'.
const STRING = /(?<![\w\\])[rbfu]{0,2}(["'])((?:[^"'\\\n]|\\.|(?!\1)["'])*)\1/gi
const ADDS = /\b(?:insert_rows|insert_cols|append|add_row|add_paragraph|add_heading|add_slide|insert_paragraph_before)\s*\(/
const PUTS = /\.(?:text|value)\s*=(?!=)\s*(.+)$|\b(?:append|add_paragraph|add_heading|add_run|insert_paragraph_before|cell)\s*\((.+)$/
const DAYS = /^[ymdhs]+(?:[-/.: ,]+[ymdhs]+)+$/i
// The words and values that a script writes into a file as they stand in it.
function written(code) {
  const out = new Set()
  for (const line of code.split('\n')) {
    const m = /^\s*(?:#|print\b|if\b|elif\b|while\b|assert\b)/.test(line) ? null : PUTS.exec(line)
    // A text that is put together or replaced is not there as it stands in the script, and "YYYY-MM-DD" says how a cell looks.
    if (m) for (const s of (m[1] ?? m[2]).matchAll(STRING)) if (!/[{=]/.test(s[2]) && !/\.replace\s*\(|\bre\.sub\s*\(/.test(line) && /[\p{L}\p{N}]{3}/u.test(s[2]) && !DAYS.test(s[2])) out.add(s[2])
  }
  return [...out]
}
function note(file, code, asked, since) {
  if (!/\.(?:docx|xlsx|xlsm|pptx)$/i.test(file)) return
  const own = key(file)
  let job = jobs.get(own)
  if (!job || job.since !== since) jobs.set(own, (job = { since, asked, puts: new Map() }))
  if (jobs.size > 100) jobs.delete(jobs.keys().next().value)
  const want = squash(asked), again = !/\.bak\b/i.test(code) && ADDS.test(code)
  if (/\.bak\b/i.test(code)) for (const k of job.puts.keys()) job.puts.set(k, 0)
  // A script that begins with an empty document writes the whole file anew, however often it runs: nothing of the run before is left in it.
  const anew = /\b(?:Document|Presentation|Workbook)\(\s*\)/.test(code) && !/\b(?:Document|Presentation|load_workbook)\(\s*[^\s)]|\bfc_\w+/.test(code)
  if (anew) job.puts.clear()
  // "Dana Ortiz | Counsel" holds two things that the request names.
  for (const s of written(code)) if (s.split(/\s*\|\s*/).every((x) => want.includes(squash(x)))) job.puts.set(s, (job.puts.get(s) || 0) + (again || !job.puts.has(s) ? 1 : 0))
}
// "for shape in slide.shapes: tf.text = ..." puts the new words into every box of the slide, so they lie over each other, also in a colored bar.
// { slide: [the words, how many boxes hold them] }
function stacked(file) {
  const z = require('./defects.cjs').unzip(file), out = new Map()
  for (const n of z?.names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)) || []) {
    const said = new Map()
    for (const [box] of z.read(n).matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
      const words = [...box.matchAll(/<a:t>([^<]*)<\/a:t>|<\/a:p>/g)].map((m) => m[1] ?? ' ').join('').replace(/\s+/g, ' ').trim()
      if (words.length >= 25) said.set(words, (said.get(words) || 0) + 1)
    }
    const most = [...said].sort((a, b) => b[1] - a[1])[0]
    if (most?.[1] > 1) out.set(Number(/(\d+)\.xml$/.exec(n)[1]), most)
  }
  return out
}
// Files of an earlier request are not measured by it any more.
function begin(since) {
  for (const [k, job] of jobs) if (job.since !== since) jobs.delete(k)
}
const numbers = (s) => (String(s).replace(/(?<=\d),(?=\d{3}(?!\d))/g, '').match(/\d+(?:\.\d+)?/g) || []).map(Number)
const FROM = /\b(?:chang|updat|rais|lower|increas|reduc|correct|set|replac|mov|adjust|cut|bump|edit)\w*\b[^!?\n;]{0,140}?\bfrom\s+[^\w\s]{0,2}(\d[\d,]*(?:\.\d+)?)(?:\s?%|\s+[a-z]+){0,2}\s+to\s+[^\w\s]{0,2}(\d[\d,]*(?:\.\d+)?)/gi
function faults(file, asked = '') {
  const job = jobs.get(key(file)), copy = job && require('./local-tools.cjs').keptBefore(file, job.since), kept = copy ? { path: copy, kind: path.extname(file) } : null
  if (!job) return []
  const out = [], raw = text(file), now = squash(raw), before = text(kept), was = squash(before), want = squash(job.asked)
  const back = kept ? ` ${require('./office-edit.cjs').again(kept.path, file)}` : ''
  const gone = [...job.puts.keys()].filter((s) => s.split(/\s*\|\s*/).some((x) => !now.includes(squash(x))))
  if (gone.length) out.push(`does not hold ${gone.slice(0, 5).map((s) => `"${s.slice(0, 60)}"`).join(', ')}, although the script was to write ${gone.length > 1 ? 'them' : 'it'}. The line was skipped: a condition was never true or a loop found nothing. Put ${gone.length > 1 ? 'them' : 'it'} in with edit on this file: old_string is the line before the new one as read shows it, new_string is that line and the new line below it`)
  // "Total" can be the heading of a column and the name of the last row.
  const twice = [...job.puts].filter(([s, n]) => n > 1 && !/^\W*(?:(?:sub|grand) ?)?(?:totals?|sums?|averages?|balance|amounts?|budget|income|expenses?|costs?|summe|gesamt|kosten|betrag)\W*$/i.test(s) && times(want, squash(s)) === 1 && times(now, squash(s)) - times(was, squash(s)) > 1).map(([s]) => s)
  if (twice.length) out.push(`holds "${twice[0].slice(0, 60)}" ${times(now, squash(twice[0]))} times, because the script that adds it ran again on a file it had changed already${back ? '.' + back : ''}`)
  if (/\.pptx$/i.test(file)) {
    const had = kept ? stacked(kept.path) : new Map(), [slide, most] = [...stacked(file)].find(([n]) => !had.has(n)) || []
    if (slide) out.push(`shows the same words in ${most[1]} boxes of slide ${slide} ("${most[0].slice(0, 60)}"), so they lie over each other and nobody can read that slide: the script wrote into every shape, and a slide has a box for its title, one for its list and bars of color without words.${back || ' Give each box its own words and make the file again'}`)
  }
  if (kept) {
    const had = numbers(before), has = numbers(raw), left = new Map()
    for (const m of job.asked.matchAll(FROM)) {
      const [a] = numbers(m[1]), n = had.filter((x) => x === a).length
      if (n && a !== numbers(m[2])[0] && has.filter((x) => x === a).length >= n) left.set(m[1], m[2])
    }
    for (const [a, b] of [...left].slice(0, 3)) out.push(`still holds ${a} in as many places as before, although the request changes it to ${b}`)
  }
  return out
}
// "Raise the rent to 1300 for the plan" put 1300 under "Actual" as well, and the answer said done. Both can be meant, so nothing is called wrong: this names the two cells if they are all that changed
// in the workbook, because then no row can have moved. Every rule and question that tried to tell from the request which one is meant also undid right work.
function twice(was, file) {
  const { grids } = require('./defects.cjs'), { shown } = require('./sheet-results.cjs'), [old, now] = [was, file].map(grids), cells = []
  if (old.map((s) => s.name).join('\n') !== now.map((s) => s.name).join('\n')) return null
  for (const [i, { rows }] of now.entries()) for (const n of new Set([...old[i].rows.keys(), ...rows.keys()])) {
    const a = old[i].rows.get(n) || new Map(), b = rows.get(n) || new Map()
    for (const c of new Set([...a.keys(), ...b.keys()])) {
      const [x, y] = [a.get(c), b.get(c)]
      if (x?.f && y?.f ? x.x && y.x && x.x !== y.x : x?.v !== y?.v && !(x && y && Number(x.v) === Number(y.v))) cells.push({ rows, n, c, x, y })
      if (cells.length > 2) return null
    }
  }
  const [p, q] = cells, number = (o) => !!o && !o.f && !o.t && /^-?\d+(?:\.\d+)?$/.test(o.v), word = (o) => !!o && !o.f && /\p{L}/u.test(o.v)
  // TRUE and FALSE stand in the file as 1 and 0.
  if (!q || p.rows !== q.rows || p.n !== q.n || !cells.every(({ x, y }) => number(x) && number(y) && !/^[01]{2}$/.test(x.v + y.v)) || Number(p.y.v) !== Number(q.y.v)) return null
  // Remarks in both columns look like headings too, and years may be the headings: so only one row above may hold words in both, with no number above it.
  const above = [...p.rows].filter(([n]) => n < p.n).map(([, r]) => cells.map(({ c }) => r.get(c))), heads = above.filter((l) => l.every(word)), row = [...p.rows.get(p.n).values()].find(word), said = (o) => o.v.replace(/\s+/g, ' ').slice(0, 60)
  if (heads.length !== 1 || above.slice(0, above.indexOf(heads[0])).flat().some((o) => o && !word(o)) || !row || said(heads[0][0]) === said(heads[0][1])) return null
  // shown() rounds a plain number to two places: 0.3195 and 0.3245 would both be "0.32".
  const [a, b] = [shown(was), shown(file)], tell = (say, o) => (/^-?\d+(?:\.\d+)?$/.test(say(o)) || cells.some(({ x }) => a(x) === b(p.y)) ? String(+Number(o.v).toPrecision(15)) : say(o))
  return { sheet: now.length > 1 ? now.find((s) => s.rows === p.rows).name : '', row: said(row), now: tell(b, p.y), cells: cells.map(({ x }, i) => ({ head: said(heads[0][i]), was: tell(a, x) })) }
}
// A cell thousands of rows below its table: its value was taken for the number of a row.
function astray(sheets) {
  const { letter } = require('./sheet-sums.cjs')
  for (const { name, rows } of sheets) {
    const all = [...rows.keys()].sort((a, b) => a - b), at = all.findIndex((n, i) => i && n - all[i - 1] > 1000)
    if (at < 1) continue
    const cells = all.slice(at).flatMap((n) => [...rows.get(n)].map(([c, x]) => `${letter(c)}${n} (${x.v || '=' + x.x})`))
    return `has ${cells.slice(0, 4).join(', ')} on the sheet "${name}", more than ${all[at] - all[at - 1] - 1} empty rows below the table. A value was used as the number of the row there. Take the row from the cell instead (for row in ws.iter_rows(min_row=2): if row[0].value == "…": row[1].value = …) and remove what stands down there`
  }
  return ''
}
// "P | r | i | c | e": a word was handed over where a list of cells belongs. Or each heading stands one row lower than the one before it.
function scattered(sheets) {
  const { letter } = require('./sheet-sums.cjs')
  for (const { name, rows } of sheets) {
    const all = [...rows.keys()].sort((a, b) => a - b).slice(0, 200), on = name ? ` on the sheet "${name}"` : ''
    const words = all.map((n) => { const row = rows.get(n), last = Math.max(...row.keys()), cells = Array.from({ length: last }, (_, i) => row.get(i + 1)?.v ?? ' '); return cells.length > 4 && cells.every((v) => String(v).length === 1) ? [n, cells.join('').trim()] : null }).filter((x) => x && /\p{L}\p{Ll}{2}/u.test(x[1]) && /^[\p{L}\d][\p{L}\d ()%$€£.:/&-]+$/u.test(x[1])
      // Columns that are called a, b, c, d, e are no word.
      && ![...x[1].toLowerCase()].every((v, i, s) => !i || v.codePointAt(0) === s[i - 1].codePointAt(0) + 1))
    if (words.length) return `has ${words.length > 1 ? 'words' : 'a word'} split into single letters${on}, one letter in each cell: ${words.slice(0, 6).map(([n, s]) => `row ${n} "${s}"`).join(', ')}. append() takes a whole row as a list: ws.append(["Name", "Price"]), so with headings and rows in two lists write ws.append(headers) first and then for row in data: ws.append(row)`
    const one = (n) => { const row = rows.get(n); return row?.size === 1 && !/^[-\d.,$€£%\s]*$/.test([...row.values()][0].v || '') ? [...row.keys()][0] : 0 }
    // The rows of data come right below. In an outline or a tree of people each line has one cell.
    const under = (n) => { while (one(n)) n++; return (rows.get(n)?.size || 0) > 1 }
    const at = all.findIndex((n, i) => one(n) && one(n + 1) === one(n) + 1 && one(n + 2) === one(n) + 2 && (i === 0 || !one(n - 1) || one(n - 1) !== one(n) - 1) && under(n))
    if (at >= 0) { const n = all[at], c = one(n), list = [0, 1, 2].map((k) => `${letter(c + k)}${n + k} "${String(rows.get(n + k).get(c + k).v).slice(0, 40)}"`); return `has its headings${on} one row lower each: ${list.join(', ')}. They belong side by side in row ${n}: ws.cell(row=${n}, column=i, value=heading), and the first row of data in row ${n + 1}` }
  }
  return ''
}
// "Avg Net Income: $8,600" typed into one cell as words, and the column "Net Income" gives another number.
const FIGURE = /^\s*(total|sum|avg|average|mean|highest|max(?:imum)?|lowest|min(?:imum)?)\.?\s+(?:of\s+)?(\p{L}[^:=]{2,40}?)\s*[:=]\s*[$€£]?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(%?)\s*$/iu
function misstated(sheets) {
  const { look } = require('./sheet-sums.cjs'), flat = (s) => String(s).replace(/\([^)]*\)/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), out = []
  for (const { name, rows } of sheets) {
    const { top, title, label } = look(rows)
    if (!top || rows.size > 5000) continue
    for (const [r, row] of rows) for (const [c, o] of row) {
      const [, how, what, typed, share] = (!o.f && r > top && FIGURE.exec(o.v)) || []
      if (!how) continue
      const col = [...rows.get(top).keys()].filter((k) => flat(title(k)) === flat(what)), list = col.length === 1 ? [...rows].filter(([i, x]) => i > top && i !== r && !label(i) && /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(x.get(col[0])?.v || '')).map(([, x]) => +x.get(col[0]).v) : []
      if (list.length < 2) continue
      const sum = list.reduce((a, b) => a + b, 0), kind = /^(?:t|s)/i.test(how) ? 'SUM' : /^(?:a|me)/i.test(how) ? 'AVERAGE' : /^(?:h|ma)/i.test(how) ? 'MAX' : 'MIN', real = { SUM: sum, AVERAGE: sum / list.length, MAX: Math.max(...list), MIN: Math.min(...list) }[kind]
      const n = +typed.replaceAll(',', ''), near = (x) => Math.abs(x - n) <= Math.max(10 ** -(typed.split('.')[1] || '').length, Math.abs(x) * 0.002)
      if (near(real) || (share && near(real * 100))) continue
      const l = require('./sheet-sums.cjs').letter, at = [...rows].filter(([i, x]) => i > top && i !== r && !label(i) && x.has(col[0])).map(([i]) => i)
      out.push(`says "${o.v.trim().slice(0, 60)}" in ${sheets.length > 1 ? name + '!' : ''}${l(c)}${r}, but the column "${title(col[0])}" gives ${+(share && real < 1 ? real * 100 : real).toFixed(2)}${share}. Put =${kind}(${l(col[0])}${Math.min(...at)}:${l(col[0])}${Math.max(...at)}) there, and use this number in the answer`)
    }
  }
  return out.slice(0, 4).join('; and ')
}
module.exports = {
  misstated, twice, note, begin, faults, astray, scattered, written, stacked }
