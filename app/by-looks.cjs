'use strict'
// "The series number is the underlined item in the lower row": a Word file whose tables say by their looks what to take (issue 317). The model had the list of looks
// before it wrote, put all values down in one go and took the other row in 3 of 5 runs. So behind the change stands what the new lines have taken, each item with the
// look and the row that it really has, and beside it the rule. With that alone, the 4B still left a wrong item that stood among four right lines, and took the same words behind
// a right line for a refusal. So where the rule is plain the app says itself whether an item fits.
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
// The note that names this table, "Card A" for "Card A - Reference code", and the sentences in it that name a look.
function rule(name, lines) {
  const short = name.split(/\s+[-–—:|]\s+|[:,(]/)[0].trim()
  if (short.length < 3) return { all: '', says: [] }
  const named = new RegExp(`(?<![\\p{L}\\p{N}])${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu'), all = lines.filter((l) => LOOK.test(l) && named.test(l) && l !== name).flatMap((l) => l.split(/(?<=[.!?])\s+/))
  return { all, says: all.filter((s) => LOOK.test(s)) }
}
const LOOKS = [['bold', /\bbold/i], ['italic', /\bitalic/i], ['underlined', /\bunderlin/i], ['highlighted', /\bhighlight/i], ['struck out', /\bstruck\b/i]], looksOf = (s) => LOOKS.filter(([, r]) => r.test(s)).map(([l]) => l)
const UPPER = /\b(?:upper|top|(?:first|1st) (?:row|line)|row (?:1|one))\b/i, LOWER = /\b(?:lower|bottom|(?:second|2nd|last) (?:row|line)|row (?:2|two))\b/i, NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']
// A rule with an exception is read by the model alone.
const TURNS = /\b(?:not|never|no|none|except|unless|ignore|skip|avoid|without|instead|rather|otherwise|but|however|opposite|other way|reverse[ds]?|swap|both|neither|nor|only if|third row|row [3-9])\b|n['’]t\b/i
const OTHER = /\b(?:except(?:ion)?|unless|instead|rather than|otherwise|opposite|other way|reverse[ds]?|swap(?:ped)?)\b/i
// What a note says, as far as it is plain: { looks, heading, row, col, says } for each part that names a look. Null where a part of it could mean something else.
function read({ all, says }) {
  const more = (s) => (LOOK.test(s) ? TURNS.test(s) : OTHER.test(s) ? /\b(?:rows?|columns?|cells?|items?|heading|table)\b/i.test(s) : UPPER.test(s) !== LOWER.test(s) && /\b(?:take|use|pick|choose|columns?|cells?)\b/i.test(s))
  if (!says.length || all.some(more)) return null
  const out = []
  for (const s of says) {
    const parts = [], at = (t) => t.replace(/\bfrom (?:the )?left\b.*?\bright(?:[ -]hand)?(?: column| side)?\b/gi, ' ')
    for (const t of at(s).split(/[,;:]\s+(?:and\s+)?|\s+(?:and|while|whereas)\s+(?=(?:the|an?|in|under|for|take|if|when|where)\b)/i)) {
      if (looksOf(t).length) parts.push({ own: t, t: parts.length || !parts.lead ? t : parts.lead + ', ' + t })
      else if (/\bcolumns?\b/i.test(t) && !/\b(?:each|every|that|this|its|same|all|the) columns?\b/i.test(t)) return null
      else if (parts.length) parts.at(-1).t += ', ' + t
      else parts.lead = [parts.lead, t].filter(Boolean).join(', ')
    }
    for (const { own, t } of parts) {
      const looks = looksOf(own), up = UPPER.test(t), low = LOWER.test(t), col = new RegExp(`\\b(${NTH.join('|')}|left|[1-6](?:st|nd|rd|th)?)(?:[ -]hand)? column\\b|\\bcolumn ([1-6])\\b`, 'i').exec(own)
      // "Bold and underlined" can be one look or two, "the upper or the lower" decides nothing, and "the right column" is the last one of an unknown number.
      if ((looks.length > 1 && !/\bor\b|\//i.test(own)) || (up && low) || /\b(?:right|middle|last)(?:[ -]hand)? column\b/i.test(own)) return null
      const n = (col?.[1] || col?.[2] || '').toLowerCase()
      out.push({ looks, heading: /\b(?:head(?:ing|er)s?|titles?)\b/i.test(t), row: up ? 'upper row' : low ? 'lower row' : '', col: !n ? 0 : n === 'left' ? 1 : NTH.indexOf(n) + 1 || parseInt(n), says: s })
    }
  }
  return out
}
// For one item: true where it is what the rule takes, { text, says } where the rule takes one other item of the column, and undefined where that cannot be told.
function fits(x, all, parts) {
  if (!parts || all.some((y) => !/^(?:upper|lower) row$/.test(y.row)) || parts.some((p) => p.heading !== !!x.by)) return
  const by = (y) => parts.find((p) => p.looks.some((l) => y.looks.includes(l)) && (!p.row || p.row === y.row) && (!p.col || p.col === y.col)), good = all.filter((y) => y.col === x.col && by(y))
  return good.length !== 1 ? undefined : good[0] === x || { text: good[0].text, row: good[0].row, says: by(good[0]).says }
}
// Lines that an earlier edit of this file left wrong. The next edit corrected another line, was told that nothing is to be corrected, and the 9B said that all five are right.
const wrongs = new Map()
// What the new lines of a changed file take from its tables. marked: the list of looks. Empty where the change has nothing to do with them.
function taken(marked, before, after, file = '') {
  const all = tables(marked), was = new Set(before.split('\n')), lines = after.split('\n'), out = []
  let wrong = 0, open = 0
  if (!all.length) return ''
  const still = wrongs.get(file) || new Set(), left = new Set()
  for (const line of lines) {
    if ((was.has(line) && !still.has(line)) || !line.trim() || line.length > 300 || out.length > 11) continue
    const [, label, value] = /^(?:#+ |[-*•] )?([^:|]{2,60}): (.+)$/.exec(line) || ['', '', line]
    const best = all.map((t) => {
      const items = t.items.filter((x) => has(value, x.text)), cols = new Set(items.map((x) => x.col))
      return { t, items, n: cols.size + (label && t.name.toLowerCase().includes(label.toLowerCase()) ? 0.5 : 0), cols }
    }).filter((x) => x.cols.size > 1).sort((a, b) => b.n - a.n)[0]
    if (!best) continue
    // Where another item of this column has the same look, only the row tells them apart.
    const other = (x) => { const o = best.t.items.filter((y) => y.col === x.col && y !== x && y.looks.some((l) => x.looks.includes(l))); return o.length === 1 && !best.items.includes(o[0]) ? `; the ${o[0].row} has ${o[0].text}` : '' }
    const where = (x) => (x.by ? `${x.row}, under the ${x.looks.join(' and ')} heading ${x.by}` : `${x.looks.join(' and ')}, ${x.row}`), note = rule(best.t.name, lines), parts = read(note), items = best.items.sort((a, b) => a.col - b.col), found = items.map((x) => fits(x, best.t.items, parts))
    const off = items.flatMap((x, i) => (found[i]?.text ? `\n  ${x.text} DOES NOT FIT: it ${x.by ? `stands in the ${x.row} under the ${x.looks.join(' and ')} heading ${x.by}` : `is ${x.looks.join(' and ')} in the ${x.row}`}. The rule says: ${found[i].says.slice(0, 300)} That is ${found[i].text} (${found[i].row}), ${items.some((y) => y.text === found[i].text && y.row === found[i].row) ? `which the line has too, so ${x.text} is one too many: take it out` : `so ${found[i].text} belongs where ${x.text} stands`}.` : []))
    if (off.length) wrong++, left.add(line)
    else if (found.every((f) => f === true)) { out.push(`- ${line.trim()}\n  It fits its rule: ${items.map((x) => `${x.text} (${where(x)})`).join(', ')}.`); continue } else open++
    const goes = note.says.join(' ').slice(0, 600)
    out.push(`- ${line.trim()}` + (off.join('') || `\n  It has ${items.map((x) => `${x.text} (${where(x)}${other(x)})`).join(', ')}.${goes ? `\n  The rule: ${goes}` : ''}`))
  }
  if (file) wrongs.delete(file), left.size && wrongs.set(file, left)
  if (!out.length) return ''
  const many = out.length > 1
  return `\nThe edit is saved. What ${many ? 'these lines take' : 'this line takes'} from the table${many ? 's' : ''}, with the look and the row that each item really has:\n${out.join('\n')}\n` +
    (wrong ? `Correct ${wrong > 1 ? 'the lines that do' : 'the line that does'} not fit with edit now, before anything else.` : '') +
    (open ? (wrong ? ' ' : '') + 'Compare the look and the row of every item with its rule. Where one differs, take the item that the rule names and correct the line with edit now. Leave the lines that fit.' : wrong ? (many ? ' Leave the others as they are.' : '') : 'Nothing is to be corrected here. Go on with what is still to do.')
}
module.exports = { taken, tables, read, fits }
