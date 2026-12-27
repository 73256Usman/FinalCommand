'use strict'
// "Clean this bank export into a budget spreadsheet with totals": the workbook got three totals and none of the twelve transactions. Nobody
// can check such a total or change an amount, and no formula has anything to add up.
const fs = require('node:fs'), path = require('node:path')
const INTO = /\b(?:clean|turn|convert|organi[sz]e|transform|put|import|load|format|structure|sort|rework|chang|mov|copy|bring|make|build|creat|generat)\w*\b[^.;!?\n]{0,120}\b(?:spread ?sheets?|spreedsheets?|sheets?|excel|workbook|xlsx|tracker|ledger|budget)\b/i
const ONLY = /\b(?:summar\w*|only (?:the )?(?:totals?|sums?)|just (?:the )?(?:totals?|sums?)|totals? only|per|by|for each|each|group\w*|top \d+|overview|dashboard|pivot|compar\w*|averages?|without the (?:rows|transactions)|don['’]?t (?:list|include))\b/i
const number = (s) => { const t = String(s ?? '').trim().replace(/^\((.+)\)$/, '-$1').replace(/[$€£¥₹\s]|(?:USD|EUR|GBP)/gi, ''); return /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^-?\d+(?:\.\d+)?$/.test(t) ? Number(t.replaceAll(',', '')) : NaN }
const key = (n) => Math.abs(n).toFixed(2)
// sources: files with a table. sheets: [{ name, rows: Map(row, Map(column, { v })) }] of the finished workbook.
function rowless(sheets, sources, asked) {
  if (!sources?.length || !INTO.test(asked || '') || ONLY.test(asked)) return ''
  let have
  for (const file of sources) {
    let text
    try { if (!/\.(?:csv|tsv)$/i.test(file) || fs.statSync(file).size > 2e6) continue; text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') } catch { continue }
    const first = text.slice(0, text.indexOf('\n') + 1 || undefined), mark = [',', ';', '\t', '|'].map((m) => [m, first.split(m).length]).sort((a, b) => b[1] - a[1])[0]
    if (mark[1] < 2) continue
    const [head, ...rows] = require('./defects.cjs').split(text, mark[0]), list = rows.filter((r) => r.some((c) => String(c).trim()))
    if (list.length < 4 || list.length > 1000) continue
    // The column with the amounts: numbers nearly everywhere, and many different ones.
    const euro = /\d,\d{2}(?!\d)/.test(text) && mark[0] !== ','
    const values = head.map((_, c) => list.map((r) => number(euro ? String(r[c] ?? '').replaceAll('.', '').replace(',', '.') : r[c])).filter((n) => !Number.isNaN(n) && n))
    const best = values.map((v, c) => ({ c, v, kinds: new Set(v.map(key)).size })).filter((x) => x.v.length >= list.length * 0.5 && x.kinds >= Math.min(4, list.length * 0.5) && !/\b(?:id|no|nr|number|year|zip|phone|code)\b/i.test(head[x.c]))
    if (!best.length) continue
    have ??= new Set(sheets.flatMap(({ rows }) => [...rows.values()].flatMap((r) => [...r.values()].map((o) => number(o.v)).filter((n) => !Number.isNaN(n)).map(key))))
    if (best.some(({ v }) => { const all = [...new Set(v.map(key))]; return all.filter((k) => have.has(k)).length > all.length * 0.3 })) continue
    const col = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[best.at(-1).c] || 'C'
    // Rows there are, but with amounts that stand nowhere in the file: made up, or taken from another one.
    const others = sheets.reduce((n, s) => n + [...s.rows.values()].filter((r) => r.size > 1 && [...r.values()].some((o) => !o.f && !Number.isNaN(number(o.v)))).length, 0) >= Math.max(5, list.length * 0.5)
    return `holds none of the ${list.length} rows of ${path.basename(file)}, ${others ? 'and the amounts in its own rows do not stand in that file, so they are made up or from another one. Read the file with a script and' : 'only what was worked out from them, so nobody can check a total or change an amount.'} ${others ? 'write' : 'Write'} every row of it on a sheet of its own, such as "Transactions" (${head.map((h) => String(h).trim()).slice(0, 8).join(', ')}), with the amounts as numbers, and make each total a formula over that sheet, such as =SUMIF('Transactions'!${col}2:${col}${list.length + 1},">0")`
  }
  return ''
}
module.exports = { rowless }
