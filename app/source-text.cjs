'use strict'
// "Turn resume_notes.txt into a clean Word resume": the resume was about somebody else, since the notes were never opened. What was made
// from a text is compared with the names in that text. A result that holds next to none of them was made up.
const fs = require('node:fs'), path = require('node:path')
const TEXT = /\.(?:txt|md|markdown|rst|log|html?|docx|rtf)$/i
const TURNS = /\b(?:turn|convert|transform|chang|mak|format|reformat|polish|clean|rewrit|restructur|export|typeset|lay)\w*\b(?:[^.!?\n]|\.(?=\S)){0,120}?\b(?:into|to|as|in|up|out)\b|\b(?:polished|clean|proper|professional|formatted|nice\w*) version\b/i
// A reply, a text that only keeps to the rules in the file, a sample in the same manner and a translation share few words with the text or none.
const APART = /\b(?:follow\w*|guidelines?|instructions?|rules?|style guide|repl(?:y|ies)|respon(?:d|se)|answers?|templates?|similar|styles?|like (?:the|this|it)|examples?|samples?|dummy|fake|fictional|placeholders?|anonymi[sz]\w*|redact\w*|translat\w*|übersetz\w*|(?:into|in|to|auf|ins) (?:english|german|french|spanish|italian|dutch|polish|portuguese|turkish|arabic|urdu|hindi|chinese|japanese|korean|russian|deutsch\w*|englisch\w*)|quiz\w*|unit tests?|script|program|code|page that|web ?(?:site|page|app))\b/i
const read = (file) => /\.docx$/i.test(file) ? require('./step-notes.cjs').content(file) : fs.readFileSync(file, 'utf8')
const bare = (s) => String(s).normalize('NFC').toLowerCase()
// Names stand with a capital letter in the middle of a line. The first word of a line or sentence and the word before a colon can be any word.
function names(text) {
  const out = new Map()
  for (const m of String(text).matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) out.set(bare(m[0]), m[0])
  for (const line of String(text).slice(0, 60000).split('\n')) for (const m of line.matchAll(/(?<=[\p{L}\p{N},;:&/|)(]\s{1,3}|[(/"“])\p{Lu}[\p{L}\p{N}'’-]{3,}(?!\s*:)/gu)) if (!out.has(bare(m[0]))) out.set(bare(m[0]), m[0])
  return out
}
// What is wrong with a file that was made from a text, or ''.
function foreign(file, ask, folder) {
  const q = String(ask || '').slice(0, 4000)
  if (!folder || APART.test(q) || !/\.(?:docx|pptx|md|txt|html?)$/i.test(file)) return ''
  const list = require('./file-place.cjs').named(q, folder, /\.(?:txt|md|markdown|rst|log|html?|docx|rtf)\b(?!\.\w)/gi).map((f) => path.resolve(folder, f)).filter((f) => f.toLowerCase() !== path.resolve(file).toLowerCase())
  if (list.length !== 1 || !TEXT.test(list[0])) return ''
  // "Tidy notes.txt, and write a poem to poem.md": the sentence with the name of the new file says whether it comes from the text.
  const stem = path.parse(file).name.toLowerCase(), own = q.split(/(?<=[.;!?])\s+|\n+|,?\s+(?:and|then)\s+(?:also |separately |then )/i).filter((s) => s.toLowerCase().includes(stem + '.'))
  if (own.length && !own.some((s) => s.toLowerCase().includes(path.basename(list[0]).toLowerCase()) || /\b(?:it|this|that|these|those|them|its|from|same|result|summary|notes)\b/i.test(s))) return ''
  let source = '', made = '', older = false
  try { older = fs.statSync(list[0]).size < 400000 && fs.statSync(list[0]).mtimeMs < fs.statSync(file).birthtimeMs; source = older ? read(list[0]) : ''; made = bare(read(file)) } catch { return '' }
  const all = [...names(source)], gone = all.filter(([k]) => !made.includes(k)), there = 1 - gone.length / (all.length || 1)
  if (made.length < 200 || all.length < 6 || there > (TURNS.test(q) ? 0.3 : 0.05)) return ''
  const name = path.basename(list[0]), short = source.trim().length <= 2500
  return `holds next to nothing of ${name}, which the request is about: ${gone.slice(0, 8).map(([, s]) => s).join(', ')} stand nowhere in it, so what it says instead was made up. ${short ? `${name} says:\n${source.trim()}\nWrite` : `Read ${name} and write`} the file again from that text and add no fact that does not stand there`
}
module.exports = { foreign, names }
