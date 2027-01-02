'use strict'
// "Write the two words, a comma, the word session and the number": with the right items beside this sentence the 4B still wrote "Raku, Firing session 3" (issue 317).
// Where every word of such a sentence is plain the app puts the items together itself. One word that it does not know, and the sentence stays for the model.
const SEP = { slash: '/', hyphen: '-', dash: '-', comma: ',', colon: ':', space: ' ', dot: '.', point: '.', period: '.', 'full stop': '.' }
const MARK = '(?:one |a |an |single |plain |forward |blank )*(slash|hyphen|dash|comma|colon|space|dot|point|period|full stop)(?:es|s)?', COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6, 2: 2, 3: 3, 4: 4 }
const THEM = '(?:them|each(?: one| other)?|all(?: of them)?|(?:the|these|all|all the) (?:(?:two|three|four|five|six) )?(?:parts?|items?|values?|pieces?|ones|words?|numbers?|entries|elements?|cells?)|the (?:two|three|four|five|six))'
const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'], NUMBER = /^\d[\d.,]*$/, WORD = /^\p{L}[\p{L}'’ .-]*$/u
const MONTH = /^(?:jan|feb|m[aä]r|apr|ma[yi]|jun|jul|aug|sep|o[ck]t|nov|de[cz])\p{L}*\.?$/iu
const WEEKDAY = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\.?$/i
const KIND = { weekday: (t) => WEEKDAY.test(t), day: (t) => (/^\d{1,2}(?:st|nd|rd|th)?\.?$/i.test(t) && parseInt(t) < 32) || WEEKDAY.test(t), month: (t) => MONTH.test(t) || (/^\d{1,2}$/.test(t) && +t < 13), year: (t) => /^(?:\d{4}|\d\d)$/.test(t), number: (t) => NUMBER.test(t), word: (t) => WORD.test(t), letter: (t) => /^\p{L}{1,4}$/u.test(t) }
const bare = (t) => t.toLowerCase().replace(/[’']s\b/g, '').replace(/^(?:the|a|an|its|this|that)\s+/, '').trim()
const one = (t) => t.replace(/s$/, '')
// "The day and the year are the ones in italics", "for the letter take the italic one": what a part of a rule calls what it takes.
function names_(own) {
  const s = String(own || ''), said = /^(?:.*[,;:]\s*)?(?:and\s+)?for\s+(the .{2,50}?),?\s+(?:take|use|pick|choose|go with)\b/i.exec(s) || /^(?:.*[,;:]\s*)?(?:and\s+)?(.{3,60}?)\s+(?:is|are)\s+(?:always\s+)?(?:the|an?|whatever|what|in)\b/i.exec(s)
  return said ? said[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map(bare).filter(Boolean) : []
}
// Whether these items can be what the part calls them: no weekday is a July. True where the names say nothing of it.
const suits = (part, items) => { const names = (part.owns || [part.own]).flatMap(names_); return names.length !== items.length || names.every((n, i) => !KIND[n] || KIND[n](items[i].text)) }
// What the note calls its items: "the first word is the underlined one", "the day and the year are the ones in italics". null where two of them would be the same.
function roles(items, parts, taker) {
  const out = new Map()
  for (const p of parts) {
    const names = (p.owns || [p.own]).flatMap(names_), mine = items.filter((x) => taker(x) === p)
    if (names.length !== mine.length) continue
    // "The day and the year are the ones in italics" tells which is which by what stands there. "The surname and the first name" does not.
    if (names.some((n, i) => (KIND[n] ? !KIND[n](mine[i].text) : names.length > 1))) continue
    for (const [i, n] of names.entries()) { if (out.has(n)) return null; out.set(n, mine[i]) }
  }
  return out
}
// The items that a name means, or null.
function called(name, items, known) {
  const n = bare(name)
  if (!n) return null
  if (known.has(n)) return [known.get(n)]
  const nth = new RegExp(`^(${NTH.join('|')}|last) (?:item|part|one|value|piece|entry|element|cell)$`).exec(n)
  if (nth) { const x = nth[1] === 'last' ? items.at(-1) : items[NTH.indexOf(nth[1])]; return x ? [x] : null }
  const col = new RegExp(`^(?:item|part|one|value|piece|number|word|letters?)? ?(?:from|in|of) (?:the )?(${NTH.join('|')}) column$`).exec(n)
  if (col) { const x = items.find((x) => x.col === NTH.indexOf(col[1]) + 1); return x ? [x] : null }
  const some = new RegExp('^(?:(first|last) )?(two|three|four|five|six)(?: (.+))?$').exec(n)
  if (some) {
    const count = COUNT[some[2]], kind = one(some[3] || 'items'), all = /^(?:item|part|one|value|piece|entrie|element|cell)$/.test(kind) ? items : KIND[kind] ? items.filter((x) => KIND[kind](x.text)) : []
    return some[1] ? (all.length >= count ? (some[1] === 'first' ? all.slice(0, count) : all.slice(-count)) : null) : all.length === count ? all : null
  }
  if (/^(?:items|parts|values|pieces|them|all|all of them)$/.test(n)) return items
  // The heading over the item: "the file number" for the heading "File".
  const words = (t) => bare(t).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(?:number|no|nr|name|code|value|item|part|mark|letters?|figure|entry|one|the|of|from|under|heading|column)$/.test(w)), mine = words(n)
  const near = (k) => { const own = words(k); return own.length && mine.length && (own.every((w) => mine.includes(w)) && mine.every((w) => own.includes(w))) }
  const under = items.filter((x) => x.by && near(x.by)), end = [...known].filter(([k]) => near(k) || k.endsWith(' ' + n) || k.startsWith(n + ' of ')).map(([, x]) => x)
  if (under.length || end.length) return new Set([...under, ...end]).size === 1 ? [under[0] || end[0]] : null
  const like = KIND[one(n)] ? items.filter((x) => KIND[one(n)](x.text)) : []
  return like.length === 1 ? like : null
}
const fixed = (s, r) => new RegExp(`^(?:${r})$`, 'i').exec(s)
// One sentence: { glue } for "a hyphen between the three", { row: [item | { text } | { sep }], glue } for an order. null where a word is left over.
function sentence(text, items, known) {
  let s = text.trim().replace(/[.!]$/, '').replace(/,?\s*(?:and )?(?:nothing (?:else|more)|in (?:that|this) order|from (?:the )?left to (?:the )?right)\b/gi, '').replace(/^(?:please|then|now|so|and)\s+/i, '').trim()
  const verb = '(?:(?:please )?(?:put|use|write|place|set|add|leave|type|insert|keep|there is|there are|with) )?'
  let m = fixed(s, `${verb}${MARK}(?: goes| go| stands?| comes?)? between ${THEM}`) || fixed(s, `(?:join|connect|link|combine|separate|split|divide|write)(?:ed)?(?: ${THEM})? (?:with|by|using) ${MARK}(?: between ${THEM})?`) || fixed(s, `${THEM} are (?:joined|connected|linked|separated|divided|written) (?:with|by|using) ${MARK}(?: between ${THEM})?`)
  // "Write them with a space" leaves open where the space goes.
  if (m && !(/\bwrit/i.test(s) && !/\bbetween\b/i.test(s))) return { glue: SEP[m[1].toLowerCase()] }
  if (fixed(s, `(?:write |put )?${THEM}(?: are)?(?: written)? (?:together|without (?:a |any )?(?:spaces?|gaps?)(?: between ${THEM})?)`)) return { glue: '' }
  // What holds for all parts stands at the end: "day, month and year with a space between them".
  let glue
  m = new RegExp(`^(.+?),?\\s+(?:(?:joined|separated|divided|written|all) )?(?:with|by|and) ${MARK}(?:(?: in)? between(?: ${THEM})?)$`, 'i').exec(s) || new RegExp(`^(.+?),?\\s+(?:joined|separated|divided) (?:with|by) ${MARK}$`, 'i').exec(s)
  if (m && !new RegExp(`\\b(?:slash|hyphen|dash|comma|colon|space|dot|point|period|full stop|then|word|followed)`, 'i').test(m[1])) s = m[1], glue = SEP[m[2].toLowerCase()]
  s = s.replace(/^(?:(?:it|the line|the value|this) (?:is|reads|goes|has) |(?:write|put|type|give|enter|use|take|start with|begin with|first(?: comes| write)?)[: ]\s*)/i, '')
  const row = []
  // Where a space is a step of its own, every other one would be named too.
  let spaces = false
  const part = (t, tight) => {
    t = t.trim().replace(/^(?:(?:and|then|next|finally|lastly|after (?:that|it)|afterwards|followed by|comes?|write|put|add|with|plus)\b\s*)+/i, '').trim()
    if (!t) return true
    const sep = fixed(t, MARK)
    if (sep) { row.push({ sep: SEP[sep[1].toLowerCase()] }); spaces ||= row.at(-1).sep === ' '; return true }
    const word = /^(?:the )?(?:words?|letters?|text|abbreviation) ["“”'‘’]?([\p{L}][\p{L}.]{0,20})["“”'‘’]?$/iu.exec(t) || /^["“”]([^"“”]{1,30})["“”]$/.exec(t)
    if (word && !KIND[one(word[1].toLowerCase())] && !known.has(bare(t))) { row.push({ text: word[1] }); return true }
    // "The first two items with one space between them"
    const inner = new RegExp(`^(.+?) (?:with ${MARK} between (?:them|the two|the three|each)|(?:joined|separated) by ${MARK})$`, 'i').exec(t), name = inner ? inner[1] : t, got = called(name, items, known)
    if (!got) return false
    got.forEach((x, i) => { if (i && (inner || tight)) row.push({ sep: inner ? SEP[(inner[2] || inner[3]).toLowerCase()] : '' }); row.push(x) })
    return true
  }
  for (const chunk of s.split(/\s*[,;]\s*|\s+then\s+|\s+followed by\s+/i)) {
    const close = /^(.+?)(?: are| is)?(?: written| put)? (?:together|directly (?:after|behind) each other|without (?:a |any )?(?:space|gap)s?(?: between them)?)$/i.exec(chunk), all = close ? close[1] : chunk
    // A name can hold an "and" of its own, so the whole comes first.
    const from = row.length, whole = called(all.replace(/^(?:and|then|write|put)\s+/i, ''), items, known)
    if (!(whole ? part(all, !!close) : all.split(/\s+and\s+/i).every((t, i) => { if (i && close) row.push({ sep: '' }); return part(t, !!close) }))) return null
    if (close && row.length - from < 2) return null
  }
  return { row, glue, spaces }
}
// form: the sentences that say how the line is written. items: the items that the rule takes, from the left. taker: the part of the rule that takes an item.
function written(form, items, parts = [], taker = () => null) {
  if (!form || items.length < 2 || items.length > 6 || /\b(?:not|no|never|except|unless|if|when|where|but|only|instead|or|optional|maybe|capitals?|upper ?case|lower ?case|brackets?|parenthes[ie]s|quotes?|quotation|zeros?|digits|backwards?|reversed?|right to left|abbreviat\w*|short|round\w*|roman)\b/i.test(form.replace(/\bthe word No\b/g, ''))) return ''
  const known = roles(items, parts, taker)
  if (!known) return ''
  const read = (form.match(/[^.!?]+(?:[.!?]|$)/g) || []).filter((s) => s.trim()).map((s) => sentence(s, items, known))
  if (!read.length || read.some((r) => !r)) return ''
  const rows = read.filter((r) => r.row), glues = [...new Set(read.map((r) => r.glue).filter((g) => g !== undefined))]
  if (rows.length > 1 || glues.length > 1) return ''
  const row = rows[0]?.row || [...items], spaces = rows[0]?.spaces, glue = glues[0]
  if (row.filter((x) => items.includes(x)).length !== items.length || new Set(row.filter((x) => items.includes(x))).size !== items.length) return ''
  const marks = row.some((x) => x.sep !== undefined || !items.includes(x))
  // Without a word about what stands between them, or with two of them, the order alone says too little.
  if (marks === (glue !== undefined)) return ''
  if (!marks) return row.map((x) => x.text).join(glue === ',' || glue === ':' ? glue + ' ' : glue)
  let out = ''
  for (const [i, x] of row.entries()) {
    const was = row[i - 1]
    if (x.sep !== undefined) {
      if (!i || i === row.length - 1) return ''
      // "A comma, one space": the space is named, so the comma brings none of its own. Where spaces are named elsewhere only, it is open whether one belongs here.
      if (/[,:]/.test(x.sep) && row[i + 1].sep !== ' ' && spaces) return ''
      out += x.sep + (/[,:]/.test(x.sep) && row[i + 1].sep === undefined ? ' ' : '')
    } else {
      // The same for two items side by side.
      if (i && was.sep === undefined && spaces) return ''
      out += (i && was.sep === undefined ? ' ' : '') + x.text
    }
  }
  return /\s{2}/.test(out) ? '' : out
}
module.exports = { written, suits }
