'use strict'
// "Clean this bank export into a monthly budget spreadsheet with totals" failed more often than any other request: rows typed by hand or left
// out, totals typed as numbers, costs added to the income. fc_budget.py makes that workbook in one step, and this tells the model so where it
// holds such a list and the request wants such a workbook. It says nothing for any other table, and nothing when a workbook is to be changed.
const fs = require('node:fs'), path = require('node:path')
const MONEY = /(?<!\p{L})(?:budget\p{L}*|spend(?:ing|ings)?|spent|expenses?|income|cash ?flow|household|haushalts?\p{L}*|ausgaben|einnahmen|finances?|by category|per category|categori[sz]ed?|gastos|presupuesto|dépenses)(?!\p{L})/iu
// More than one step can do: another plan, other people, a forecast. There the model writes its own script.
const MORE = /\b(?:forecast\w*|predict\w*|project(?:ed|ion|ions)|next (?:month|quarter|year)|scenarios?|versus|vs\.?|compar\w+|reconcil\w+|invoices?|depreciat\w+|split (?:between|with)|per (?:person|property|client|project|employee))\b/i
const DAY = /^\W?(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[ -][a-z]{3,9},?[ -]\d{2,4}|[a-z]{3,9} \d{1,2},? \d{4})(?:[T ][\d:.Z+-]+)?\W?$/i
const SUM = /^\W*(?:[A-Z]{3} ?)?[-+]?[$€£]?\s*\d[\d.,']*\s*(?:[$€£]|[A-Z]{2,3})?\W*$/
// Whether nearly every line of this text is a payment: a day, an amount, and words that say what it was.
function payments(text) {
  const all = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 400), { split } = require('./defects.cjs')
  if (all.length < 4) return false
  const usual = (m) => all.map((l) => split(l, m)[0]?.length || 0).sort((a, b) => a - b)[Math.floor(all.length / 2)] || 0
  const [mark, wide] = [',', ';', '\t', '|'].map((m) => [m, usual(m)]).sort((a, b) => b[1] - a[1])[0]
  if (wide < 3 || wide > 25) return false
  const rows = all.flatMap((l) => split(l, mark)).map((r) => r.map((c) => String(c).trim()))
  const full = rows.filter((r) => r.length >= wide && r.filter(Boolean).length > 1), paid = full.filter((r) => { const day = r.findIndex((c) => DAY.test(c)); return day >= 0 && r.some((c, i) => i !== day && SUM.test(c) && !DAY.test(c)) && r.some((c) => /\p{L}{3}/u.test(c) && !DAY.test(c)) })
  return paid.length >= 3 && paid.length >= full.length * 0.6
}
// The request wants a new workbook about money that came and went.
function wants(ask) {
  const said = String(ask || ''), prose = said.replace(/[\w.-]+\.(?!xls)\w{2,5}\b/gi, ' ').replace(/[_.]/g, ' ')
  return said.length <= 3000 && MONEY.test(prose) && !MORE.test(prose) && require('./wanted-kind.cjs').wanted(said).some((k) => k.ext[0] === '.xlsx')
}
// The line for these files, or ''. files: [{ file, as }], as: the way the script writes the path. Every one of them has to be such a list.
function step(files, ask) {
  try {
    if (!files.length || files.length > 12 || !wants(ask) || !files.every(({ file }) => /\.(?:csv|tsv|txt)$/i.test(file) && fs.statSync(file).size <= 4e6 && payments(fs.readFileSync(file, 'utf8')))) return ''
  } catch { return '' }
  // A name that the request gives is taken. "from the bank.csv into march budget.xlsx": the last words before the ending, none of them a small one.
  const said = /(?<![\w.-])((?:[\w-]+ ){0,3}[\w-]+\.xlsx)\b/i.exec(ask)?.[1].split(' ') || []
  while (said.length > 1 && said.slice(0, -1).some((w) => /^(?:a|an|the|my|as|into|to|in|called|named|file|excel|it|and|with|workbook|spreadsheet|totals?)$/i.test(w))) said.shift()
  const out = said.join(' ') || path.parse(files[0].file).name.slice(0, 40).replace(/[^\p{L}\d_-]+/gu, '_') + '_budget.xlsx', wish = require('./sheet-charts.cjs').wish(ask)
  const from = files.map(({ as, file }) => JSON.stringify(String(as || file).replaceAll('\\', '/')))
  return `from fc_budget import budget; budget(${from.length > 1 ? `[${from.join(', ')}]` : from[0]}, ${JSON.stringify(out)}${wish ? `, chart=${/^(?:pie|bar|line)\b/.test(wish) ? `"${wish.split(' ')[0]}"` : 'True'}` : ''})`
}
const MAKES = 'makes the whole workbook: every row on a sheet of its own, and live formulas for income, expenses, net, each category and each month. It prints the totals.'
// For a file that was just read, and for a workbook that came out wrong.
const offer = (file, ask, as) => { const code = step([{ file, as }], ask); return code ? `${path.basename(file)} is a list of payments. For those one line in run_python ${MAKES} Run it: ${code}` : '' }
// The first step of a request, when all of its files are such lists. A short request is started by the app itself, so nothing is typed off.
const ASKED = /\b(?:ask me|before you|first tell|show me first|let me know)\b/i
function first(ask, files) {
  const code = step(files, ask)
  return code ? { act: true, tool: 'run_python', script: true, page: ask.length <= 400 && !ASKED.test(ask) ? { tool: 'run_python', input: { code } } : undefined, note: `The person wants an Excel file from ${files.length > 1 ? 'lists' : 'a list'} of payments. One line in run_python ${MAKES} It is: ${code}\nDo not type rows off and do not make a second workbook. If it prints texts without a category that you know, run it once more with categories={...} as it says. If the request wants something else as well, change that in the finished file with openpyxl. Then answer with the name of the file, the income, the expenses, the net and the largest costs as printed, and what was left out or is unclear.` } : null
}
// The files of the project that the request names.
function named(ask, folder) {
  const out = []
  for (const m of String(ask || '').matchAll(/[\w][\w./\\ -]{0,80}?\.(?:csv|tsv|txt)\b/gi)) for (const part of [m[0], m[0].split(/\s/).at(-1)]) { const f = path.resolve(folder, part); try { if (fs.statSync(f).isFile() && !out.includes(f)) out.push(f) } catch {} }
  return out
}
// A call for a workbook with headings and not one row, although the request speaks of data that is there.
function bare(sheets, ask, folder) {
  let list = sheets
  try { if (typeof list === 'string') list = JSON.parse(list) } catch { return '' }
  if (!Array.isArray(list) || !list.length || !list.every((s) => s && typeof s === 'object' && Array.isArray(s.rows ?? s.data ?? []) && !(s.rows ?? s.data ?? []).length && Object.values(s).every((v) => !Array.isArray(v) || !v.some((x) => Array.isArray(x) || (x && typeof x === 'object' && 'value' in x))))) return ''
  if (require('./wanted-kind.cjs').blank(ask)) return ''
  const found = named(ask, folder), it = found[0]
  if (!it) return ''
  return `Every sheet of this call is empty: rows is []. The data stands in ${path.basename(it)}. ${offer(it, ask, path.relative(folder, it)) || `Read it, then write its rows: with run_python and openpyxl every row of the file, or here as "rows": [["…", 12.5], …].`}`
}
module.exports = { payments, wants, step, offer, first, named, bare }
