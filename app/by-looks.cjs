'use strict'
// "The series number is the underlined item in the lower row": a Word file whose tables say by their looks what to take (issue 317). The model had the list of looks
// before it wrote, put all values down in one go and took the other row in 3 of 5 runs. So behind the change stands what the new lines have taken, each item with the
// look and the row that it really has, and beside it the rule. To compare the two is easier than to remember both.
const LOOK = /\b(?:bold(?:ed|face)?|italics?|italici[sz]ed|underlined?|highlighted|struck)\b/i
const ITEM = /(?:^|, )(.+?) \((?:in "[^"]*", )?(upper row|lower row|row \d+), column (\d+)(?:, below it (.+?) \(upper\) and (.+?) \(lower\))?\)(?=, |$| and \d+ more)/g
// The list that marked() in document_search.py makes, as tables again.
function tables(marked) {
  const out = []
  for (const line of marked) {
    const top = /^Table(?: \d+)?(?: under "(.*)")?, each look/.exec(line), look = /^- ([a-z ]+): /.exec(line)
    if (top) out.push({ name: top[1] || '', items: [] })
    else if (!look) out.push({ name: '', items: [] })
    else if (out.length) for (const [, text, row, col, upper, lower] of line.slice(look[0].length).matchAll(ITEM)) {
      const all = out.at(-1).items, put = (text, row, by) => { const was = all.find((x) => x.text === text && x.row === row && x.col === +col && x.by === by); if (was) was.looks.push(look[1]); else all.push({ text, row, col: +col, by, looks: [look[1]] }) }
      if (upper) put(upper, 'upper row', text), put(lower, 'lower row', text)
      else put(text, row, '')
    }
  }
  return out.filter((t) => t.items.length)
}
const has = (line, text) => { const at = line.indexOf(text); return at >= 0 && !/[\p{L}\p{N}]/u.test(line[at - 1] || ' ') && !/[\p{L}\p{N}]/u.test(line[at + text.length] || ' ') || (at >= 0 && has(line.slice(at + 1), text)) }
// The sentences of a note that name a look, from the paragraph that names this table: "Card A" for "Card A - Reference code".
function rule(name, lines) {
  const short = name.split(/\s+[-–—:|]\s+|[:,(]/)[0].trim()
  if (short.length < 3) return ''
  const named = new RegExp(`(?<![\\p{L}\\p{N}])${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu')
  return lines.filter((l) => LOOK.test(l) && named.test(l) && l !== name).flatMap((l) => l.split(/(?<=[.!?])\s+/).filter((s) => LOOK.test(s))).join(' ').slice(0, 600)
}
// What the new lines of a changed file take from its tables. marked: the list of looks. Empty where the change has nothing to do with them.
function taken(marked, before, after) {
  const all = tables(marked), was = new Set(before.split('\n')), lines = after.split('\n'), out = []
  if (!all.length) return ''
  for (const line of lines) {
    if (was.has(line) || !line.trim() || line.length > 300 || out.length > 11) continue
    const [, label, value] = /^(?:#+ |[-*•] )?([^:|]{2,60}): (.+)$/.exec(line) || ['', '', line]
    const best = all.map((t) => {
      const items = t.items.filter((x) => has(value, x.text)), cols = new Set(items.map((x) => x.col))
      return { t, items, n: cols.size + (label && t.name.toLowerCase().includes(label.toLowerCase()) ? 0.5 : 0), cols }
    }).filter((x) => x.cols.size > 1).sort((a, b) => b.n - a.n)[0]
    if (!best) continue
    // Where another item of this column has the same look, only the row tells them apart.
    const other = (x) => { const o = best.t.items.filter((y) => y.col === x.col && y !== x && y.looks.some((l) => x.looks.includes(l))); return o.length === 1 && !best.items.includes(o[0]) ? `; the ${o[0].row} has ${o[0].text}` : '' }
    const said = best.items.sort((a, b) => a.col - b.col).map((x) => `${x.text} (${x.by ? `${x.row}, under the ${x.looks.join(' and ')} heading ${x.by}` : `${x.looks.join(' and ')}, ${x.row}`}${other(x)})`), goes = rule(best.t.name, lines)
    out.push(`- ${line.trim()}\n  It has ${said.join(', ')}.${goes ? `\n  The rule: ${goes}` : ''}`)
  }
  return out.length ? `\nWhat ${out.length > 1 ? 'these lines take' : 'this line takes'} from the table${out.length > 1 ? 's' : ''}, with the look and the row that each item really has:\n${out.join('\n')}\nCompare the look and the row of every item with its rule. Where one differs, take the item that the rule names and correct the line with edit now. Leave the lines that fit.` : ''
}
module.exports = { taken, tables }
