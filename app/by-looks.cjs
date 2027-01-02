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
function rule(name, lines, names = [], marked = []) {
  const brief = (n) => n.split(/\s+[-–—:|]\s+|[:,(]/)[0].trim(), short = brief(name), bare = (l) => l.replace(/^#+ /, '').trim()
  if (short.length < 3) return { all: [], says: [], form: '', write: '' }
  const naming = (n) => new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu'), named = naming(short), own = lines.filter((l) => LOOK.test(l) && named.test(l) && l !== name)
  // A note that stands under its card does not always name it: what comes up to the next card belongs to this one.
  const others = names.filter((n) => n !== name && brief(n).length > 2), from = lines.findIndex((l) => bare(l) === name), next = lines.findIndex((l, i) => i > from && (/^Comments in the document:$/.test(l) || others.some((n) => bare(l) === n)))
  // A comment stands behind the whole text, and the list of looks says where it belongs.
  const remarks = marked.flatMap((l) => { const m = /^The comment "(.+?)(…?)" stands under "(.+)"$/.exec(l); return !m ? [] : m[3] === name.slice(0, 80) + (name.length > 80 ? '…' : '') ? [[m[1], m[2]]] : [] })
  const near = from < 0 ? [] : lines.slice(from + 1, next < 0 ? from + 12 : next), noted = lines.filter((l) => remarks.some(([t, cut]) => (cut ? l.startsWith(t) : l === t)))
  const under = own.length ? own : [...near, ...noted].filter((l) => LOOK.test(l) && !l.includes(' | ') && !others.some((n) => naming(brief(n)).test(l)))
  const all = under.flatMap((l) => l.split(/(?<=[.!?])\s+/)), says = all.filter((s) => LOOK.test(s))
  // "House and floor are written together, then a slash and the hook": right items in a wrong form were three of six wrong lines.
  const forms = all.filter((s) => !LOOK.test(s) && FORM.test(s)), rest = all.filter((s) => !forms.includes(s))
  // "Take what is highlighted in each column, with hyphens between the three": the end of a sentence that names the looks.
  const tails = says.flatMap((s) => { const m = /^.*(?:\b(?:bold|italics?|underlined?|highlighted)\b|\bcolumns?\b|\brows?\b|\bright\b)[^,;]*?(?:[,;]\s*|\s+)(?:and |then )*((?:with|join|joined|separated?|put|write|connect(?:ed)?|link(?:ed)?)\b[^;]*)$/i.exec(s); return m && MARK.test(m[1]) && !LOOK.test(m[1]) ? [m[1]] : MARK.test(s) ? [''] : [] })
  // write: the whole of it, where the app may put the line together. Another sentence can still change how it is written.
  // So can the paragraph behind it: "Then add the year at the end."
  const behind = under.map((l) => lines[lines.indexOf(l) + 1] || '').filter((l) => l && !under.includes(l) && !LOOK.test(l) && !names.some((n) => n !== name && brief(n).length > 2 && naming(brief(n)).test(l)) && !l.includes(' | ') && !/^#+ /.test(l) && !names.includes(bare(l)))
  const write = behind.some((l) => (FORM.test(l) || ALSO.test(l)) && !PLAIN.test(l)) || tails.length > 1 || tails.includes('') || (tails.length && forms.length) || rest.some((s) => !PLAIN.test(s) && (ALSO.test(s) || (all.indexOf(s) > all.indexOf(says[0]) && !LOOK.test(s) && MORE.test(s)))) ? '' : tails[0] || forms.join(' ')
  return { all, says, form: (forms.length ? forms.join(' ') : write).slice(0, 300), write }
}
const MARK = /\b(?:spaces?|slash(?:es)?|commas?|hyphens?|dash(?:es)?|colons?|dots?|full stops?|together)\b/i, FORM = /\b(?:spaces?|slash(?:es)?|commas?|hyphens?|dash(?:es)?|colons?)\b|\b(?:separat|join|connect)\w*\b.*\b(?:dots?|full stops?)\b|\b(?:dots?|full stops?) between\b|\bwrit(?:e|ten)\b.*\b(?:then|together|order|first)\b/i
// "Do not add a full stop" takes nothing from the line and adds nothing to it.
const PLAIN = /^(?:do not|don['’]t|never|no)\s+(?:(?:add|write|put|use|type|set|place)\s+)?(?:an?|any|the)?\s*(?:full stops?|dots?|brackets?|parenthes[ie]s|quot(?:es|ation marks?))(?: (?:at the end|behind (?:it|them)|around (?:it|them)|or (?:brackets?|quotes?|full stops?)))*[.!]?$/i
// "Then the year 2026." "The number has three digits." What comes behind the rule and is not understood can belong to the line.
const MORE = /^(?:then|and|also|next|finally|add|put|leave|write|use|start|end|finish|begin|drop|skip|omit|remember|make sure|please)\b|\b(?:digits?|twice|times|numbers?|letters?|year|month|day|word|parts?|values?|code|line|result)\b/i
const ALSO = /\b(?:capitals?|upper ?case|lower ?case|brackets?|parenthes[ie]s|quot(?:es?|ation)|zeros?|abbreviat\w*|shorten\w*|round(?:ed)?|roman|backwards?|revers\w*|as an? (?:number|word)|in (?:words|figures|full)|spell\w*|dots?|full stops?|at the (?:end|beginning|start)|in front|append\w*|prefix(?:ed)? with|add(?:ed)?)\b/i
const LOOKS = [['bold', /\bbold/i], ['italic', /\bitalic/i], ['underlined', /\bunderlin/i], ['highlighted', /\bhighlight/i], ['struck out', /\bstruck\b/i]], looksOf = (s) => LOOKS.filter(([, r]) => r.test(s)).map(([l]) => l)
const UPPER = /\b(?:upper|top|(?:first|1st) (?:row|line)|row (?:1|one))\b/i, LOWER = /\b(?:lower|bottom|(?:second|2nd|last) (?:row|line)|row (?:2|two))\b/i, NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']
// A rule with an exception is read by the model alone.
const TURNS = /\b(?:not|never|no|none|except|unless|ignore|skip|avoid|without|instead|rather|otherwise|but|however|opposite|other way|reverse[ds]?|swap|both|neither|nor|only if|third row|row [3-9]|the others?|wrong|mistak\w*|errors?|invalid|void|cancel\w*|crossed|deleted|removed|replaced|outdated|obsolete|old|former(?:ly)?|expired|doubtful|unsure|leave out|left out|drop(?:ped)?|maybe|perhaps|sometimes|usually)\b|n['’]t\b/i
// "The italic items were typed by Ann" names a look and takes nothing.
const TAKES = /\b(?:take|takes|taken|use|used|pick|choose|go(?:es)? with|counts?|means?|stands? for|is the|are the|is whatever|want(?:ed)?|belongs?|comes? from|read|decides?)\b/i
const OTHER = /\b(?:the others?|except(?:ion)?|unless|instead|rather than|otherwise|opposite|other way|reverse[ds]?|swap(?:ped)?)\b/i
// What a note says, as far as it is plain: { looks, heading, row, col, says } for each part that names a look. Null where a part of it could mean something else.
const HEADING = /\b(?:head(?:ing|er)s?|titles?)\b/i, LAST = /^(.*?)[.,;:]?\s*\b(?:otherwise|in (?:all|any|every) other cases?|if (?:it is )?not|else)\b,?\s*([^.;]*)[.;]?$/i
function read({ all, says }) {
  // "Take the top cell if the heading is bold, otherwise the bottom one": for headings that is a rule without a gap.
  let rest = null
  const lone = all.length === 1 || (all.length === 2 && /^(?:otherwise|in (?:all|any|every) other cases?|if not|else)\b/i.test(all[1])) ? LAST.exec(all.join(' ')) : null
  if (lone && LOOK.test(lone[1]) && HEADING.test(lone[1]) && !LOOK.test(lone[2]) && UPPER.test(lone[1]) !== LOWER.test(lone[1]) && (UPPER.test(lone[1]) ? LOWER.test(lone[2]) && !UPPER.test(lone[2]) : UPPER.test(lone[2]) && !LOWER.test(lone[2]))) {
    rest = { looks: LOOKS.map(([l]) => l).filter((l) => !looksOf(lone[1]).includes(l)), heading: true, row: UPPER.test(lone[1]) ? 'lower row' : 'upper row', col: 0, one: false, rest: true, says: all.join(' ') }
    all = says = [lone[1]]
  }
  const more = (s) => (LOOK.test(s) ? TURNS.test(s) : OTHER.test(s) ? /\b(?:rows?|columns?|cells?|items?|ones?|heading|table)\b/i.test(s) : UPPER.test(s) !== LOWER.test(s) && /\b(?:take|use|pick|choose|columns?|cells?)\b/i.test(s))
  if (!says.length || all.some(more)) return null
  const out = []
  let heads = false
  for (const s of says) {
    // "Whatever is struck out was wrong, so take the other one": the app said to take just those.
    // "Bold heading: lower cell." says it without a verb.
    if (!(TAKES.test(s) || (/^\W*(?:an? |the )?[\w ]*\b(?:bold|italic|underlined|highlighted)(?: (?:or|and) (?:bold|italic|underlined|highlighted))? (?:head(?:ing|er)|title)s?\s*[:=\u2013-]/i.test(s) && UPPER.test(s) !== LOWER.test(s))) || (/\bstruck\b/i.test(s) && !/\b(?:take|use|pick|choose|go with)\b[^.]{0,30}\bstruck\b/i.test(s))) return null
    const parts = [], at = (t) => t.replace(/\bfrom (?:the )?left\b.*?\bright(?:[ -]hand)?(?: column| side)?\b/gi, ' ')
    for (const t of at(s).split(/[,;:]\s+(?:and\s+)?|\s+(?:and|while|whereas)\s+(?=(?:the|an?|in|under|for|take|if|when|where)\b)/i)) {
      if (looksOf(t).length) parts.push({ own: t, t, lead: parts.lead })
      // "In the upper row the italic item; in the lower row the underlined and the bold one": the second row begins a rule of its own.
      else if (/^(?:and )?(?:in|from|on|of|for) the (?:\w+ )?(?:row|line)s?$/i.test(t.trim()) && UPPER.test(t) !== LOWER.test(t) && parts.length && parts.some((p) => UPPER.test(p.lead || p.t) || LOWER.test(p.lead || p.t))) parts.lead = t
      else if (/\bcolumns?\b/i.test(t) && !/\b(?:each|every|that|this|its|same|all|the) columns?\b/i.test(t)) return null
      else if (parts.length) parts.at(-1).t += ', ' + t
      else parts.lead = [parts.lead, t].filter(Boolean).join(', ')
    }
    for (const part of parts) {
      const { own } = part, t = part.lead && (!/^(?:and )?(?:in|from|on|of|for) the/i.test(part.lead) || !(UPPER.test(part.t) || LOWER.test(part.t))) ? part.lead + ', ' + part.t : part.t
      const looks = looksOf(own), up = UPPER.test(t) || /\bthe (?:first|upper|top)(?=[,.;]|$)/i.test(t), low = LOWER.test(t) || /\bthe (?:second|lower|bottom)(?=[,.;]|$)/i.test(t), col = new RegExp(`\\b(${NTH.join('|')}|left|[1-6](?:st|nd|rd|th)?)(?:[ -]hand)? column\\b|\\bcolumn ([1-6])\\b`, 'i').exec(own)
      // "Bold and underlined" can be one look or two, "the upper or the lower" decides nothing, and "the right column" is the last one of an unknown number.
      if ((looks.length > 1 && !/\bor\b|\//i.test(own)) || (up && low) || /\b(?:right|middle|last)(?:[ -]hand)? column\b/i.test(own)) return null
      const n = (col?.[1] || col?.[2] || '').toLowerCase()
      out.push({ own, looks, heading: (heads = HEADING.test(t) || (heads && /\b(?:ones?|it)\b/i.test(own))), row: up ? 'upper row' : low ? 'lower row' : '', col: !n ? 0 : n === 'left' ? 1 : NTH.indexOf(n) + 1 || parseInt(n), one: /\bis the\b/i.test(own) && !/\b(?:each|every|any|all)\b/i.test(own), says: s })
    }
  }
  // "For the letter take the italic one, for the number take the italic one as well": one rule that takes two items.
  const same = (a, b) => a.heading === b.heading && a.row === b.row && a.col === b.col && a.looks.join() === b.looks.join(), merged = []
  for (const p of out) { const had = !p.heading && merged.find((x) => same(x, p)); if (had) had.owns.push(p.own); else merged.push({ ...p, owns: [p.own] }) }
  return rest ? [...merged, rest] : merged
}
const takes = (y, parts) => parts.find((p) => p.looks.some((l) => y.looks.includes(l)) && (!p.row || p.row === y.row) && (!p.col || p.col === y.col))
// The one item of each column that a plain rule takes. "The month is the one in bold" takes a single one: where the year has a bold item too, that tells which is meant.
function whole(all, parts) {
  if (!parts || all.some((y) => !/^(?:upper|lower) row$/.test(y.row)) || parts.some((p) => all.some((x) => p.heading !== !!x.by))) return []
  const cols = [...new Set(all.map((x) => x.col))].sort((a, b) => a - b), good = cols.map((c) => all.filter((x) => x.col === c && takes(x, parts)))
  if (cols.length < 2 || cols.length > 6) return []
  const ways = good.reduce((ways, g) => ways.flatMap((way) => g.map((x) => [...way, x])), [[]]).filter((way) => parts.every((p) => { const n = way.filter((x) => takes(x, parts) === p).length; return p.owns?.length > 1 ? n === p.owns.length : p.one ? n === 1 : p.rest || n > 0 }) && parts.every((p) => require('./written-form.cjs').suits(p, way.filter((x) => takes(x, parts) === p))))
  return ways.length === 1 ? ways[0] : []
}
// For one item: true where it is what the rule takes, { text, says } where the rule takes one other item of the column, and undefined where that cannot be told.
function fits(x, all, parts) {
  if (!parts || all.some((y) => !/^(?:upper|lower) row$/.test(y.row)) || parts.some((p) => p.heading !== !!x.by)) return
  const some = all.filter((y) => y.col === x.col && takes(y, parts)), good = some.length > 1 ? whole(all, parts).filter((y) => y.col === x.col) : some
  return good.length !== 1 ? undefined : good[0] === x || { text: good[0].text, row: good[0].row, says: takes(good[0], parts).says }
}
const placed = (x) => (x.by ? `${x.row}, under the ${x.looks.join(' and ')} heading ${x.by}` : `${x.looks.join(' and ')}, ${x.row}`)
// The line that a card is for: "Workshop: open" for "Card 2 - Workshop".
const target = (lines, name) => lines.find((l) => { const label = /^(?:#+ |[-*•] )?([^:|]{2,60}):/.exec(l)?.[1]; return label && name.toLowerCase().includes(label.toLowerCase()) })
// The whole line as its card says it, or an empty string where a word of the note leaves that open.
const line_ = (note, items, parts) => (note?.write && items.length && parts ? require('./written-form.cjs').written(note.write, items, parts, (x) => takes(x, parts)) : '')
// What the notes take from their tables, told with the text itself: the same reading that judges the lines behind an edit. With the list of looks alone, the 4B had
// 9 of 32 lines right in two documents, also where the app knew every item. Only where a note is plain.
function due(marked, text) {
  const all = tables(marked), names = [...new Set(all.map((t) => t.name).filter(Boolean))], lines = text.split('\n')
  const out = all.flatMap((t) => { const note = t.name && names.length && all.filter((x) => x.name === t.name).length === 1 ? rule(t.name, lines, names, marked) : null, parts = note && read(note), items = note ? whole(t.items, parts) : [], line = items.length && target(lines, t.name), full = line_(note, items, parts); return items.length ? [`- "${t.name}"${line ? `, for the line ${JSON.stringify(line.slice(0, 120))}` : ''}: ${items.map((x) => `${x.text} (${placed(x)})`).join(', ')}.${note.form ? ` How it is written, says the note: ${note.form}` : ''}${full ? ` So ${line ? `the line reads ${JSON.stringify(/^[^:]*: ?/.exec(line)[0].trim() + ' ' + full)}` : `it reads ${JSON.stringify(full)}`}.` : ''}`] : [] })
  return out.length ? `[Read by the app: what the notes take from these tables, from the left column to the right. The tables are the source and stay as they are]\n${out.join('\n')}\n` : ''
}
// The items of a table in a line. In its own line "W2/68" holds W and 2 too, as far as no longer item covers them.
function held(value, all, own) {
  const plain = all.filter((x) => has(value, x.text))
  if (!own) return plain
  const rest = plain.map((x) => x.text).sort((a, b) => b.length - a.length).reduce((v, t) => v.replaceAll(t, ' \0 '), value).replace(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu, '\0')
  return [...plain, ...all.filter((x) => !plain.includes(x) && has(rest, x.text))]
}
// "House and floor are written together, then a slash and the hook" over "W/2/68": what stands between the items, where the note names it less often or not at all.
function spelled(form, value, items) {
  const order = [...items].sort((a, b) => value.indexOf(a.text) - value.indexOf(b.text)), gaps = []
  let at = 0
  for (const [i, x] of order.entries()) { const next = value.indexOf(x.text, at); if (next < 0) return ''; if (i) gaps.push(value.slice(at, next)); at = next + x.text.length }
  const all = gaps.join(''), between = /\bbetween\b|\beach\b|\bjoin/i.test(form)
  const odd = [['/', /\bslash(?:es)?\b|\//gi], ['-', /\b(?:hyphens?|dash(?:es)?)\b|-/gi], [',', /\bcommas?\b/gi], [':', /\bcolons?\b/gi]].some(([mark, word]) => { const n = all.split(mark).length - 1, named = (form.match(word) || []).length; return n > (named && between ? gaps.length : named) || (named > 0 && !n) })
  const moved = new Set(items.map((x) => x.col)).size === items.length && order.some((x, i) => x !== items[i])
  return odd || moved ? ` The line has ${order.map((x, i) => (i ? `then ${JSON.stringify(gaps[i - 1])}, then ` : '') + x.text).join(', ')}.` : ''
}
// Lines that an earlier edit of this file left wrong. The next edit corrected another line, was told that nothing is to be corrected, and the 9B said that all five are right.
const wrongs = new Map()
// What the new lines of a changed file take from its tables. marked: the list of looks. Empty where the change has nothing to do with them.
function taken(marked, before, after, file = '', by = '') {
  const all = tables(marked), was = new Set(before.split('\n')), lines = after.split('\n'), out = []
  const names = [...new Set(all.map((t) => t.name).filter(Boolean))]
  let wrong = 0, open = 0, forms = 0, short = 0
  if (!all.length) return ''
  const still = wrongs.get(file) || new Set(), left = new Set()
  for (const line of lines) {
    if ((was.has(line) && !still.has(line)) || !line.trim() || line.length > 300 || out.length > 11 || line.split(' | ').length > 2) continue
    const [, label, value] = /^(?:#+ |[-*•] )?([^:|]{2,60}): (.+)$/.exec(line) || ['', '', line]
    const best = all.map((t) => {
      const own = !!label && t.name.toLowerCase().includes(label.toLowerCase()), items = held(value, t.items, own), cols = new Set(items.map((x) => x.col)), note = rule(t.name, lines, names, marked), parts = read(note)
      return { t, items, n: cols.size + (own ? 0.5 : 0), cols, own, note, parts, due: own ? whole(t.items, parts) : [] }
    }).filter((x) => x.cols.size > (x.due.length ? 0 : 1)).sort((a, b) => b.n - a.n)[0]
    if (!best) continue
    const { note, parts } = best, lacks = best.due.filter((x) => !best.items.includes(x))
    // Where another item of this column has the same look, only the row tells them apart.
    const other = (x) => { const o = best.t.items.filter((y) => y.col === x.col && y !== x && y.looks.some((l) => x.looks.includes(l))); return o.length === 1 && !best.items.includes(o[0]) ? `; the ${o[0].row} has ${o[0].text}` : '' }
    const where = placed, fit = (x) => fits(x, best.t.items, parts)
    // "3" can stand in the table twice and in the line once. Then it is the one that fits.
    const once = [...new Set(best.items.map((x) => x.text))].flatMap((text) => { const same = best.items.filter((x) => x.text === text); return same.length < 2 ? same : same.sort((a, b) => (fit(b) === true) - (fit(a) === true)).slice(0, Math.max(1, value.split(text).length - 1)) })
    const items = once.sort((a, b) => a.col - b.col), found = items.map(fit)
    // Only what stands beside a full line is one too many. "Raku, Coil session, 3" would have lost Coil and never got Firing.
    const spare = (x) => new Set(items.filter((y) => y !== x).map((y) => y.col)).size === new Set(best.t.items.map((y) => y.col)).size
    const off = items.flatMap((x, i) => (found[i]?.text ? `\n  ${x.text} DOES NOT FIT: it ${x.by ? `stands in the ${x.row} under the ${x.looks.join(' and ')} heading ${x.by}` : `is ${x.looks.join(' and ')} in the ${x.row}`}. The rule says: ${found[i].says.slice(0, 300)} That is ${found[i].text} (${found[i].row}), ${items.some((y) => y.text === found[i].text && y.row === found[i].row) ? `which the line has too${spare(x) ? `, so ${x.text} is one too many: take it out` : ''}` : `so ${found[i].text} belongs where ${x.text} stands`}.` : []))
    // The app knows how the whole line reads: "How it is written, says the note" beside a comma in the wrong place was passed over in four of four runs.
    const full = best.own ? line_(note, best.due, parts) : '', same = full && has(value.replace(/\s/g, ' '), full)
    if (full && !same) {
      wrong++, left.add(line)
      const should = `\n  The line should read ${JSON.stringify(line.trimEnd().slice(0, line.trimEnd().length - value.trimEnd().length) + full)}, as the note says: ${note.form}`
      out.push(`- ${line.trim()}` + (off.join('') || `\n  NOT AS ITS NOTE SAYS: ${lacks.length ? `it lacks ${lacks.map((x) => `${x.text} (${where(x)})`).join(', ')}.` : 'the items are right, what stands between them or their order is not.'}`) + should)
      continue
    }
    const form = note.form && !same ? `\n  How it is written, says the note: ${note.form}${spelled(note.form, value, items)}` : ''
    if (form) forms++
    const gone = lacks.filter((x) => !found.some((f) => f?.text === x.text && f.row === x.row))
    if (off.length && gone.length) off.push(`\n  Not in this line yet: ${gone.map((x) => `${x.text} (${where(x)})`).join(', ')}. The rule takes ${gone.length > 1 ? 'them' : 'it'} too.`)
    if (off.length) wrong++, left.add(line)
    else if (lacks.length) { short++; left.add(line); out.push(`- ${line.trim()}\n  Its rule takes ${best.due.map((x) => `${x.text} (${where(x)})`).join(', ')}. Not in this line: ${lacks.map((x) => x.text).join(', ')}.${form}`); continue }
    else if (found.every((f) => f === true) && !(best.own && !best.due.length && best.cols.size < new Set(best.t.items.map((x) => x.col)).size)) { out.push(`- ${line.trim()}\n  It fits its rule: ${items.map((x) => `${x.text} (${where(x)})`).join(', ')}.${form}`); continue } else open++
    const goes = note.says.join(' ').slice(0, 600)
    out.push(`- ${line.trim()}` + (off.join('') || `\n  It has ${items.map((x) => `${x.text} (${where(x)}${other(x)})`).join(', ')}.${goes ? `\n  The rule: ${goes}` : ''}`) + form)
  }
  if (file) wrongs.delete(file), left.size && wrongs.set(file, left)
  if (!out.length) return ''
  const many = out.length > 1
  return `\n${by || 'The edit'} is saved. What ${many ? 'these lines take' : 'this line takes'} from the table${many ? 's' : ''}, with the look and the row that each item really has:\n${out.join('\n')}\n` +
    (wrong ? `Correct ${wrong > 1 ? 'the lines that do' : 'the line that does'} not fit with edit now, before anything else${/\n {2}The line should read /.test(out.join('\n')) ? ': write what the line should read, unless the request itself asks for another form' : ''}.` : '') +
    (short ? (wrong ? ' ' : '') + 'Put in what is not in a line yet with edit now, unless the line says the same in another form.' : '') +
    (open ? (wrong || short ? ' ' : '') + 'Compare the look and the row of every item with its rule. Where one differs, take the item that the rule names and correct the line with edit now. Leave the lines that fit.' : wrong || short ? (many ? ` Leave the others as they are${forms ? ', unless one is not written the way its note says' : ''}.` : '') : (forms ? 'These are the right items. Only where a line is not written the way its note says, correct that. ' : 'Nothing is to be corrected here. ') + 'Go on with what is still to do.')
}
// The model wrote its results into the cards that it was to read from, three times in six runs, and its answer said nothing of it. Only a table with a note that takes from it counts.
const kept = new Map()
function cards(marked, before, after, file = '', name = '', copy = '') {
  const names = [...new Set(tables(marked).map((t) => t.name).filter(Boolean))], a = before.split('\n'), b = after.split('\n'), out = []
  const rows = (lines, name) => { const bare = (l) => l.replace(/^#+ /, '').trim(), from = lines.findIndex((l) => bare(l) === name), next = lines.findIndex((l, i) => i > from && (/^#+ /.test(l) || /^Comments in the document:$/.test(l) || names.includes(bare(l)))); return from < 0 ? null : lines.slice(from + 1, next < 0 ? undefined : next).filter((l) => l.includes(' | ')) }
  for (const card of names) {
    const was = rows(a, card), now = rows(b, card)
    if (!was?.length || !now || was.join('\n') === now.join('\n') || !rule(card, a, names, marked).says.length) continue
    // Put back as they were: that is no second change.
    const key = file + '\n' + card, first = kept.get(key)
    if (first === now.join('\n')) { kept.delete(key); continue }
    if (!first) kept.set(key, was.join('\n'))
    const line = target(b, card)
    out.push(`- "${card}": ${was.flatMap((r, i) => (r === now[i] ? [] : [`row ${i + 1} was ${JSON.stringify(r)} and is ${now[i] === undefined ? 'gone' : JSON.stringify(now[i])}`])).concat(now.length > was.length ? [`${now.length - was.length} more rows`] : []).slice(0, 6).join('; ')}${line ? `. The result belongs in the line ${JSON.stringify(line.slice(0, 120))}` : ''}`)
  }
  return out.length ? `\n${CARDS}${name ? ' in ' + name : ''}. Their notes say what to take from them, so they are the source and no place to fill in:\n${out.join('\n')}\nUnless the request asks to change these tables, ${copy ? `take the file back as it was before this script: import shutil; shutil.copyfile(r"${copy}", r"${file}"). Then write each result into its own line with edit` : 'put them back as they were with edit now, and then write each result into its own line'}.` : ''
}
const CARDS = 'THE CARDS THEMSELVES WERE CHANGED'
// What the results of this job say of its Word files, the newest last. A script gives its files as JSON.
function told(messages) {
  const from = messages.slice(messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(words(m))) + 1), calls = new Map(from.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function]))
  return from.filter((m) => m.role === 'tool').flatMap((m) => {
    const said = words(m), call = calls.get(m.tool_call_id)
    if (/Done in the real file, everything else in it stayed/.test(said)) { try { const file = JSON.parse(call.arguments).file_path; return file ? [{ file, said }] : [] } catch { return [] } }
    if (!/\.docx is saved\. What |THE CARDS THEMSELVES/.test(said)) return []
    try { return JSON.parse(said).fileChanges.flatMap((s) => { const file = /^changed (.+?\.docx)(?= \(|$|\.)/i.exec(s)?.[1]; return file ? [{ file, said: s }] : [] }) } catch { return [] }
  })
}
// The lines that the newest change of a job left wrong, as its note says: { file, lines: [{ line, said }] }. "All four are right" was the answer over three of them.
function unfit(messages) {
  const last = told(messages).at(-1)
  const lines = (last?.said.split(/ is saved\. What /)[1] || '').split(/\n(?=- )/).slice(1).filter((x) => / DOES NOT FIT: | NOT AS ITS NOTE SAYS: /.test(x)).map((x) => ({ line: x.slice(2).split('\n')[0], said: x.split('\n').slice(1).filter((l) => /^ {2}\S/.test(l)).join('\n') }))
  return lines.length ? { file: last.file, lines } : null
}
// The rows of cards that this job has changed: [{ file, card, rows }], each row with the cells that it had.
function spoiled(messages) {
  const out = new Map()
  for (const { file, said } of told(messages)) for (const [, card, rows] of (said.split(CARDS)[1] || '').matchAll(/^- "(.+?)": (row .+)$/gm)) {
    const key = file + '\n' + card, one = out.get(key) || { file, card, rows: new Map() }
    for (const [, n, was] of rows.matchAll(/\brow (\d+) was ("(?:[^"\\]|\\.)*") and is /g)) if (!one.rows.has(n)) one.rows.set(n, JSON.parse(was).split(' | '))
    out.set(key, one)
  }
  return [...out.values()].map((x) => ({ ...x, rows: [...x.rows.values()] })).filter((x) => x.rows.length)
}
const words = (m) => (typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('\n') : '')
// Behind a script that saved a Word file: the same notes as behind an edit. copy: the file as it was before the script.
async function scripted(file, copy, signal) {
  const fs = require('node:fs'), path = require('node:path'), { unzip } = require('./defects.cjs'), docs = require('./document-search.cjs')
  try {
    if (!/\.docx$/i.test(file) || !copy || fs.statSync(file).size > 3e6 || fs.statSync(copy).size > 3e6) return ''
    const z = unzip(copy), bare = ['word/document.xml', 'word/comments.xml'].map((n) => (z.read(n) || '').replace(/<[^>]+>/g, '')).join('\n')
    if (!LOOK.test(bare)) return ''
    const old = copy + '-' + process.pid + '.docx'
    fs.copyFileSync(copy, old)
    let was, now
    try { [was, now] = await Promise.all([docs.parts(old, signal), docs.parts(file, signal)]) } finally { fs.rmSync(old, { force: true }) }
    const before = docs.whole(was.list), after = docs.whole(now.list), name = path.basename(file)
    // The cards as they were tell the looks, also when the script has spoiled them.
    return was.marked.length && docs.marks(was.marked, before) ? cards(was.marked, before, after, path.resolve(file), name, copy) + taken(was.marked, before, after, path.resolve(file), name) : ''
  } catch { return '' }
}
module.exports = { due, taken, tables, read, fits, unfit, cards, spoiled, scripted }
