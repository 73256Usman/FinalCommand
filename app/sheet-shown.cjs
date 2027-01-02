'use strict'
// What a finished workbook shows a person, where the cells alone look right.
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const RATE = /%|\b(?:rate|percent\w*|pct|share|margin|yield|interest|apr|apy|discount|occupancy|vacancy|anteil|quote|zins\w*|prozent)\b/i
// "Growth 250%" may well be meant.
const GROWS = /\b(?:growth|increase|change|return|roi|markup|multiple|progress|of (?:plan|budget|target|goal)|vs)\b/i
// A cap rate of 7 with the format "0.00%" shows as 700.00%. Excel multiplies by 100 itself, so the cell has to hold 0.07.
function hundredfold(file, sheets) {
  const show = require('./sheet-results.cjs').shown(file)
  for (const { name, rows } of sheets.slice(0, 8)) {
    const top = [...rows].find(([, r]) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length >= 2)?.[0]
    if (!top) continue
    for (const [c, head] of rows.get(top)) {
      const cells = [...rows].filter(([r, row]) => r > top && row.has(c)).map(([r, row]) => [r, row.get(c), row]).filter(([, o]) => !o.t && /^-?\d+(?:\.\d+)?$/.test(o.v))
      if (!cells.length || !cells.every(([, o]) => /%$/.test(show(o)))) continue
      const nums = cells.map(([, o]) => Math.abs(+o.v)), mid = [...nums].sort((a, b) => a - b)[nums.length >> 1]
      // One amount of the row divided by another one gives the rate: then nothing is left to guess.
      const near = (row, v) => { const all = [...row].filter(([k, o]) => k !== c && !o.t && /^-?\d+(?:\.\d+)?$/.test(o.v)).map(([, o]) => Math.abs(+o.v)); return all.some((a) => all.some((b) => a && b && a !== b && Math.abs(a / b - v / 100) <= Math.max(6e-5, v * 6e-5))) }
      const sure = nums.every((v) => v >= 0.3) && cells.length > 1 && cells.every(([, o, row]) => near(row, Math.abs(+o.v)))
      if (!sure && !(RATE.test(head.v) && !GROWS.test(head.v) && nums.every((v) => v > 1) && mid >= 3)) continue
      const [first] = cells, places = cells.map(([r]) => r), at = letter(c) + places[0] + (places.length > 1 ? ' to ' + letter(c) + places.at(-1) : '')
      return 'shows ' + show(first[1]) + ' under "' + head.v.slice(0, 40) + '" (' + letter(c) + first[0] + (sheets.length > 1 ? ' on the sheet "' + name + '"' : '') + ') where ' + +(+first[1].v).toFixed(2) + '% is meant: the format with % multiplies by 100 by itself. ' + (cells.some(([, o]) => o.f) ? 'Take the *100 out of the formulas in ' + at + ' and keep the format' : 'Divide the values in ' + at + ' by 100 and keep the format')
    }
  }
  return ''
}
// "Highest Annual Net Income | Cedar Duplex", and Pine Duplex has more in the table above it.
function winners(sheets, file) {
  const { ranked } = require('./file-totals.cjs'), out = []
  for (const { name, rows } of sheets.slice(0, 8)) for (const [r, row] of rows) {
    const cells = [...row].filter(([, o]) => o.v)
    if (cells.length < 2 || cells.length > 3) continue
    const [[, a], [c, b]] = cells
    if (a.f || b.f || !/\p{L}{2}/u.test(a.v) || !/\p{L}/u.test(b.v) || a.v.length > 60 || b.v.length > 80) continue
    for (const w of ranked(a.v + ': ' + b.v, sheets, file)) out.push(letter(c) + r + (sheets.length > 1 ? ' on the sheet "' + name + '"' : '') + ' says "' + a.v.slice(0, 40) + ': ' + b.v.slice(0, 40) + '", but ' + w.words)
  }
  return out.length ? 'names the wrong row: ' + out.slice(0, 4).join('; ') + '. Correct ' + (out.length > 1 ? 'these cells' : 'this cell') : ''
}
// "7.00%" as text: no chart shows it, no sorting puts it in order and no formula counts with it.
function worded(sheets) {
  for (const { name, rows } of sheets.slice(0, 8)) {
    const top = [...rows].find(([, r]) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length >= 2)?.[0]
    if (!top) continue
    for (const [c, head] of rows.get(top)) {
      const cells = [...rows].filter(([r, row]) => r > top && row.get(c)?.v).map(([r, row]) => [r, row.get(c)]), said = cells.filter(([, o]) => !o.f && /^\s*[-+]?\d{1,4}(?:[.,]\d+)?\s?%\s*$/.test(o.v))
      if (said.length < 2 || said.length * 2 <= cells.length) continue
      const at = letter(c), v = parseFloat(said[0][1].v.replace(',', '.'))
      return 'has percentages as text under "' + head.v.slice(0, 40) + '" (' + said.slice(0, 4).map(([r, o]) => at + r + ' "' + o.v.trim() + '"').join(', ') + (sheets.length > 1 ? ' on the sheet "' + name + '"' : '') + '), so Excel cannot sort, chart or count with them. Write numbers there and let the format show the sign: ' + at + said[0][0] + ' = ' + +(v / 100).toFixed(6) + ' with number_format "0.00%"'
    }
  }
  return ''
}
// "formulas: D4 =IF(C4>5,1,0)" is how the read tool shows a formula. A small model wrote the cell in front of it into the workbook as well, and then
// Excel shows these words and works nothing out (issue 408). "D4 = the rate" is a remark, and so is "B9 =SUM(B2:B8)" in another cell, unless the same
// words went down a whole column.
const ADDRESSED = /^\$?([A-Z]{1,3})\$?(\d{1,7})\s*:?\s*(=\s*[^\s=][^]*)$/, PROSE = /^=\s*\p{L}+(?:\s+\p{L}|\s*$)/u
// had: the same of the workbooks that the file comes from. What stood there before is no fault of this job.
function addressed(sheets, had = []) {
  const all = (list) => list.flatMap(({ name, rows }) => {
    const found = [...rows].flatMap(([r, row]) => [...row].flatMap(([c, o]) => { const m = !o.f && ADDRESSED.exec(o.v); return m && !PROSE.test(m[3]) ? [{ name, at: letter(c) + r, in: m[1] + m[2], said: o.v, x: m[3].replace(/^=\s*/, '=') }] : [] }))
    const own = found.filter((o) => o.at === o.in)
    return found.filter((o) => own.some((x) => x.at === o.at || x.said === o.said))
  })
  const old = new Set(had.flatMap((list) => all(list).map((o) => o.at + o.said))), now = all(sheets).filter((o) => !old.has(o.at + o.said))
  if (!now.length) return ''
  const [one] = now, more = now.length > 1
  return `holds text where a formula is meant, in ${now.slice(0, 6).map((o) => o.at).join(', ')}${now.length > 6 ? ` and ${now.length - 6} more cells` : ''}${sheets.length > 1 ? ` on the sheet "${one.name}"` : ''}: ${one.at} says "${one.said.slice(0, 60)}${one.said.length > 60 ? '...' : ''}". The name of the cell stands in front, so Excel shows these words and works nothing out. It only says where a formula stands and is no part of it. Write ${more ? 'each formula' : 'it'} again so that it begins with =, as in ws["${one.at}"] = ${JSON.stringify(one.x.length > 200 ? '=...' : one.x)}`
}
// "Clearly highlight those rows": the workbook had no colored row at all, and the answer spoke of rows in red (issue 225). Only rows and cells, for "highlight the main themes" is no color.
const COLOR_IN = /(?:^|[.;:,!?\n]|\b(?:and|then|also|please|clearly|should|must|to|can you|could you))\s*((?:also |please |clearly |then |visibly )*(?:highlight|colou?r|shade)\s+(?:(?:in (?:red|yellow|green|orange|blue) )?(?:all|any|every|each|the|those|these|only|whole|entire)\b)[^.;\n]{0,60}?\b(?:rows?|cells?|lines?|entries|skus?|products?|items?|orders?|invoices?|customers?|dates?|values?|ones)\b)/i
const NO_COLOR = /\b(?:no|without|not?|never|remove|clear)\b[^.;\n]{0,30}\b(?:highlight\w*|colou?r\w*|shad(?:e|ing)|fills?)\b/i
function uncolored(file, asked) {
  const m = COLOR_IN.exec(String(asked || ''))
  if (!m || NO_COLOR.test(asked)) return ''
  const z = require('./defects.cjs').unzip(file), styles = z?.read('xl/styles.xml') || ''
  const list = (tag, one) => (new RegExp(`<${tag}\\b[^>]*>([^]*?)</${tag}>`).exec(styles)?.[1] || '').match(one) || []
  const fills = list('fills', /<fill>[^]*?<\/fill>|<fill\/>/g).map((f) => /gradientFill/.test(f) || (/patternType="(?!none|gray125)/.test(f) && !/<fgColor[^>]*rgb="(?:FF|00)?FFFFFF"/i.test(f))), ink = /\bcolou?r\s/i.test(m[1]) ? list('fonts', /<font>[^]*?<\/font>|<font\/>/g).map((f) => /<color\b[^>]*rgb="(?!(?:FF|00)?000000)/i.test(f)) : []
  // "Color the negative values red" can mean the letters.
  const at = (x, name) => +(new RegExp(`\\b${name}="(\\d+)"`).exec(x)?.[1] || 0), filled = list('cellXfs', /<xf\b[^>]*>/g).map((x) => !!(fills[at(x, 'fillId')] || ink[at(x, 'fontId')]))
  let body = 0
  for (const [i, name] of z.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).entries()) {
    const xml = z.read(name)
    if (i > 30 || /<conditionalFormatting\b/.test(xml)) return ''
    // The row of the headings, and what stands over it, has its color from the look of the table.
    let head = false
    for (const [, inner] of xml.matchAll(/<row\b[^>]*[^/>]>([^]*?)<\/row>/g)) {
      const cells = inner.match(/<c\b[^>]*>/g) || []
      if (!head) { head = (inner.match(/\bt="(?:s|inlineStr|str)"/g) || []).length >= 2; continue }
      body++
      if (cells.some((c) => filled[+(/\bs="(\d+)"/.exec(c)?.[1] || 0)])) return ''
    }
  }
  return body > 1 ? `has no highlighted row or cell, though the request says "${m[1].trim().replace(/\s+/g, ' ').slice(0, 100)}". Give every cell of each row that is meant a color, such as PatternFill("solid", fgColor="FFF2CC") from openpyxl.styles, and say in the answer which rows they are and why. If none is meant, say so in the answer` : ''
}
module.exports = { hundredfold, winners, worded, addressed, uncolored }
