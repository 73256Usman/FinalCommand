'use strict'
// "The files are orders.docx and book.xlsx. Write it right into the file": the person wants the result in that file. An answer in the chat alone leaves the file as it was.
const fs = require('node:fs'), path = require('node:path'), { named } = require('./file-place.cjs')
const VERB = '(?:write|put|fill|enter|save|record|type|add|insert|note|update|change|edit|apply|place)'
// The file itself, or its name. "Into a new file", "into a table from book.xlsx", "into my documents" and "in the document folder" are something else.
const FILE = String.raw`(?!(?:my|our)\s+(?:files|documents|docs)\b)(?:(?:(?:the|that|this|those|these|my|our|each|both|same|existing|original|word|excel)\s+)+(?:files?|documents?|docs?|workbooks?|spreadsheets?|sheets?)\b(?!\s+(?:called|named|folder|name|system|owner))|(?:(?!(?:an?|new|from|of|using|with|and|or|out|chat|table)\s)[^\s?!;,]+\s+){0,5}?[^\s?!;,]+\.(?:docx|xls[xm]|pptx|txt|md|csv|tsv)\b)`
const IT = String.raw`(?:it|them|this|that|these|those|all of it|(?:(?:all|the|your|my)\s+)+(?:[\w-]+\s+){0,2}?(?:results?|answers?|changes|edits|corrections?|outcomes?|findings?|solutions?))`
const WAY = String.raw`(?:(?:all|right|directly|straight|back|down|in)\s+)*`
// Not "what you would write into the file", "he put it in the file" or "how do I save it in the file".
const START = String.raw`(?<!\b(?:i|we|he|she|they|who|that|which|would|should|could|might|did|does|how to|what to|where to|cannot|dont)\s+)\b`
const ORDERS = [
  String.raw`${VERB}\s+${IT}\s+${WAY}(?:into|in|inside|to|onto|on)\s+${FILE}`,
  // Behind other words only "into" leaves no doubt: "add the numbers in the file" is a sum.
  String.raw`${VERB}\s+(?:(?!(?:script|macro|formula|program|code|function)\b)[^\s.!?;]+\s+){1,12}?into\s+${FILE}`,
  String.raw`(?:write|save|put)\s+the\s+(?:[\w-]+\s+){1,4}?(?:to|onto)\s+${FILE}`,
  // "Do the job below in the file itself and save it under the same name."
  String.raw`(?:do|make|${VERB})\s+(?:[^\s.!?;]+\s+){1,8}?in\s+the\s+(?:file|document|workbook|spreadsheet)\s+itself\b`,
  String.raw`save\s+(?:it|them|the\s+\w+)\s+(?:back\s+)?(?:under|with)\s+(?:the|its|their)\s+(?:same|existing|old)\s+names?\b`,
].map((s) => new RegExp(START + s, 'gi'))
const NOT = /\b(?:do not|don['’]?t|never|without|not)\b(?:(?!,\s*(?:just|but|only|instead|please)\b)[^.;!?\n])*/gi, ASKS = /\b(?:can|could|will|would) (?:you|u) (?:(?:please|also|just) )*$/i
const ENDS = [/\.(?:docx|xls[xm]|pptx)\b/gi, /\.(?:txt|md|csv|tsv)\b/gi]
/** The files that the request may mean when it wants its result written into one, or an empty list. "Before": what the person wrote earlier in this chat. */
function targets(ask, folder, before = []) {
  const said = String(ask || '').replace(NOT, ' ')
  // "Can you write it into the file?" is an order, and "is it safe to save it in the file?" is none.
  const orders = ORDERS.flatMap((r) => [...said.matchAll(r)]).filter((m) => !/^(?:[^.!?\n]|\.(?=\w))*\?/.test(said.slice(m.index + m[0].length, m.index + m[0].length + 300)) || ASKS.test(said.slice(Math.max(0, m.index - 40), m.index)))
  if (!folder || !orders.length) return []
  const own = orders.filter((m) => /\.\w+$/.test(m[0]))
  // A name that is not there yet is a file to be made.
  if (own.length) return [...new Set(own.flatMap((m) => ENDS.flatMap((e) => named(m[0], folder, e))))]
  // Only "the file": one of the Office files that were named, or else of the text files.
  for (const text of [said, before.join('\n')]) for (const ends of ENDS) { const all = named(text, folder, ends); if (all.length) return all }
  return []
}
// Rows of the answer stand between two marks, those of a file do not, and there an empty last cell counts.
const cells = (row) => row.trim().replace(/^\|(.*)\|$/, '$1').split('|').map((c) => c.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim())
/** The rows of a table in the answer that the file has with other values: [{ row, line, sure }]. A model that filled only the first of five rows said that it was done. */
function gaps(said, content) {
  const lines = String(content).split('\n').map((l) => cells(l.replace(/^row \d+: /, ''))), low = (c) => c.toLowerCase()
  // A number or a day can be shown in another way than it is kept, and a formula is no typed value.
  const fits = (c, x = '') => !c || low(c) === low(x) || (/\d/.test(c) && /\d/.test(x)) || x.startsWith('=')
  return String(said).split('\n').filter((r) => /^\s*\|.*\|/.test(r) && !/^[\s|:-]+$/.test(r)).map(cells).flatMap((row) => {
    const same = row[0] ? lines.filter((l) => l.length > 1 && low(l[0]) === low(row[0])) : [], sure = same[0]?.length === row.length
    return same.length && !same.some((l) => row.every((c, i) => (l.length === row.length ? fits(c, l[i]) : l.some((x) => fits(c, x))))) ? [{ row: row.join(' | '), line: same[0].join(' | '), sure }] : []
  })
}
module.exports = { targets, gaps }
