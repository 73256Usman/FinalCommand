'use strict'
// "claim;status;amount_eur" and "12.500,50": a European export. A script that reads it with commas gets one column, and float() stops at the amount.
// The model then added the numbers up in its head. This says beforehand how such a file is written, and nothing about an ordinary one.
const MARKS = [[';', '";"'], ['\t', 'a tab'], ['|', '"|"']]
const EURO = /^\s*[-+]?(?:[$€£¥]|EUR|USD)?\s?-?(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d{1,2}|\d+,\d{4,})\s?(?:[$€£¥%]|EUR|USD)?\s*$/i, SURE = /\.\d{3},\d|^[^.,]*\d,\d{1,2}\D*$/
// A line as cells, just as they stand there. Quotes hold a mark that belongs to the text.
const pieces = (line, mark) => line.match(new RegExp(`(?:"(?:[^"]|"")*"|[^${mark === '|' || mark === '\\' ? '\\' + mark : mark}"])+|(?<=^|[${mark}])(?=[${mark}]|$)`, 'g')) || []
const cells = (line, mark) => pieces(line, mark).map((c) => c.trim().replace(/^"|"$/g, ''))
function parted(lines) {
  const count = (mark) => { const n = lines.map((l) => cells(l, mark).length); return n[0] > 1 && n.every((x) => x === n[0]) ? n[0] : 0 }
  const best = [',', ...MARKS.map(([m]) => m)].map((m) => [m, count(m)]).sort((a, b) => b[1] - a[1])[0]
  return best[1] ? best[0] : ''
}
function shape(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 60)
  if (lines.length < 2) return ''
  const mark = parted(lines) || (parted(lines.slice(0, -1)) || ',')
  const rows = lines.slice(1).map((l) => cells(l, mark)), wide = cells(lines[0], mark).length, says = []
  // A column counts where every amount in it is written this way, and one of them leaves no doubt: 1.250 alone may be one and a quarter.
  let sample = ''
  for (let c = 0; c < wide && !sample; c++) {
    const list = rows.map((r) => r[c]).filter((v) => /\d/.test(v || ''))
    if (list.length && list.every((v) => EURO.test(v) || /^\s*[-+]?\d+\s*$/.test(v)) && list.some((v) => SURE.test(v))) sample = list.find((v) => /\.\d{3},\d/.test(v)) || list.find((v) => SURE.test(v))
  }
  const name = MARKS.find(([m]) => m === mark)?.[1]
  if (name && wide > 1) says.push(`the columns are parted by ${name} and not by a comma: csv.DictReader(f, delimiter=${mark === '\t' ? '"\\t"' : `"${mark}"`})`)
  if (sample) says.push(`the comma is the decimal point: ${sample} means ${sample.replace(/[^\d.,-]/g, '').replaceAll('.', '').replace(',', '.')}, ${/[^\d.,-]/.test(sample.trim()) ? 'so use float(re.sub(r"[^0-9,-]", "", x).replace(",", "."))' : 'so use float(x.replace(".", "").replace(",", "."))'}`)
  return says.join('; ')
}
module.exports = { shape, parted, pieces }
