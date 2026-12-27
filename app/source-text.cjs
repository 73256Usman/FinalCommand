'use strict'
// "Turn resume_notes.txt into a clean Word resume": the resume was about somebody else, since the notes were never opened. What was made
// from a text is compared with the names in that text. A result that holds next to none of them was made up.
const fs = require('node:fs'), path = require('node:path')
const TEXT = /\.(?:txt|md|markdown|rst|log|html?|docx|rtf)$/i
const TURNS = /\b(?:turn|convert|transform|chang|mak|format|reformat|polish|clean|rewrit|restructur|export|typeset|lay)\w*\b(?:[^.!?\n]|\.(?=\S)){0,120}?\b(?:into|to|as|in|up|out)\b|\b(?:polished|clean|proper|professional|formatted|nice\w*) version\b/i
// A reply, a text that only keeps to the rules in the file, a sample in the same manner and a translation share few words with the text or none.
const APART = /\b(?:follow\w*|guidelines?|instructions?|rules?|style guide|repl(?:y|ies)|respon(?:d|se)|answers?|templates?|similar|styles?|like (?:the|this|it)|examples?|samples?|dummy|fake|fictional|placeholders?|anonymi[sz]\w*|redact\w*|translat\w*|übersetz\w*|(?:into|in|to|auf|ins) (?:english|german|french|spanish|italian|dutch|polish|portuguese|turkish|arabic|urdu|hindi|chinese|japanese|korean|russian|deutsch\w*|englisch\w*)|quiz\w*|unit tests?|script|program|code|page that|web ?(?:site|page|app))\b/i
// The words of a PDF, as a reader of it sees them.
const printed = (file) => {
  const run = require('node:child_process').spawnSync(path.join(__dirname, '..', 'runtime', 'python', 'python.exe'), ['-I', '-B', '-c', 'import sys,pypdfium2\nd=pypdfium2.PdfDocument(sys.argv[1])\nsys.stdout.buffer.write("\\n".join(d[i].get_textpage().get_text_range() for i in range(min(len(d),40))).encode())', file], { encoding: 'utf8', windowsHide: true, timeout: 8000, maxBuffer: 2e7 })
  if (run.status !== 0) throw new Error('unread')
  return run.stdout
}
const read = (file) => /\.pdf$/i.test(file) ? printed(file) : /\.docx$/i.test(file) ? require('./step-notes.cjs').content(file) : fs.readFileSync(file, 'utf8')
const bare = (s) => String(s).normalize('NFC').toLowerCase()
// Names stand with a capital letter in the middle of a line. The first word of a line or sentence and the word before a colon can be any word.
function names(text) {
  const out = new Map()
  for (const m of String(text).matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) out.set(bare(m[0]), m[0])
  for (const line of String(text).slice(0, 60000).split('\n')) for (const m of line.matchAll(/(?<=[\p{L}\p{N},;:&/|)(]\s{1,3}|[(/"“])\p{Lu}[\p{L}\p{N}'’-]{3,}(?!\s*:)/gu)) if (!out.has(bare(m[0]))) out.set(bare(m[0]), m[0])
  return out
}
// The one text that the request turns into this file: { name, source, made }, or null.
function origin(file, q, folder) {
  if (!folder || APART.test(q) || !/\.(?:docx|pptx|pdf|md|txt|html?)$/i.test(file)) return null
  const list = require('./file-place.cjs').named(q, folder, /\.(?:txt|md|markdown|rst|log|html?|docx|rtf)\b(?!\.\w)/gi).map((f) => path.resolve(folder, f)).filter((f) => f.toLowerCase() !== path.resolve(file).toLowerCase())
  if (list.length !== 1 || !TEXT.test(list[0])) return null
  // "Tidy notes.txt, and write a poem to poem.md": the sentence with the name of the new file says whether it comes from the text.
  const stem = path.parse(file).name.toLowerCase(), own = q.split(/(?<=[.;!?])\s+|\n+|,?\s+(?:and|then)\s+(?:also |separately |then )/i).filter((s) => s.toLowerCase().includes(stem + '.'))
  if (own.length && !own.some((s) => s.toLowerCase().includes(path.basename(list[0]).toLowerCase()) || /\b(?:it|this|that|these|those|them|its|from|same|result|summary|notes)\b/i.test(s))) return null
  let source = '', made = '', older = false
  try { older = fs.statSync(list[0]).size < 400000 && fs.statSync(list[0]).mtimeMs < fs.statSync(file).birthtimeMs; source = older ? read(list[0]) : ''; made = bare(read(file)) } catch { return null }
  return older ? { name: path.basename(list[0]), source, made } : null
}
// What is wrong with a file that was made from a text, or ''.
function foreign(file, ask, folder) {
  const q = String(ask || '').slice(0, 4000), from = origin(file, q, folder)
  if (!from) return ''
  const { source, made, name } = from, all = [...names(source)], gone = all.filter(([k]) => !made.includes(k)), there = 1 - gone.length / (all.length || 1)
  if (made.length < 200 || all.length < 6 || there > (TURNS.test(q) ? 0.3 : 0.05)) return ''
  const short = source.trim().length <= 2500
  return `holds next to nothing of ${name}, which the request is about: ${gone.slice(0, 8).map(([, s]) => s).join(', ')} stand nowhere in it, so what it says instead was made up. ${short ? `${name} says:\n${source.trim()}\nWrite` : `Read ${name} and write`} the file again from that text and add no fact that does not stand there`
}
// "Clean", "polish" and "format" keep what the text says. A summary, a short version and a choice do not.
const LESS = /\b(?:summar\w*|short\w*|brief\w*|condens\w*|key points?|highlights? (?:of|from)|main points?|extract\w*|(?:only|just) (?:the )?(?!(?:the|facts?|info\w*|details?|content|what|use|add|from|with|words?|text)\b)\p{L}+|trim\w*|cut (?:it|this|the|down)|remov\w*|delet\w*|drop\w*|leav\w* out|without|exclud\w*|pick\w*|select\w*|top \d+|tl;?dr|outline|slides?|deck|presentation|abstract|kürz\w*|zusammenfass\w*)\b/iu
// Lines of the text of which next to nothing stands in the result. In other words they still have their numbers and names.
function dropped(file, ask, folder) {
  const q = String(ask || '').slice(0, 4000)
  if (!TURNS.test(q) || LESS.test(q)) return ''
  const from = origin(file, q, folder)
  if (!from || from.source.length > 20000) return ''
  const flat = (s) => bare(s).replace(/[*_#>|]+/g, ' '), made = flat(from.made), seen = new Set(), numbers = new Set(made.match(/\d+(?:[.,]\d+)*/g) || [])
  // A resume without the address of the person, a letter without the number to call.
  const reach = [...new Set(from.source.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [])].filter((m) => !made.replace(/\s+/g, '').includes(bare(m)))
  const pick = (s) => [...new Set(flat(s).match(/[\p{L}\d][\p{L}\p{M}\d]*(?:[.,]\d+)*/gu) || [])].filter((w) => /\d/.test(w) || w.length > 3)
  // "Skills: Excel, SQL": the word before the colon is there as a heading, also when nothing stands under it.
  const own = (s) => { const cut = pick(s.replace(/^[^:]{2,30}:\s+/, '')); return cut.length > 1 ? cut : pick(s) }
  const lines = from.source.split(/\r?\n/).map((s) => s.trim().replace(/^(?:[-*•‣▪–]|\d+[.)])\s+/, '')).filter((s) => { const k = bare(s); return /[\p{L}\d]/u.test(k) && !seen.has(k) && seen.add(k) }).map((said) => ({ said, words: own(said) })).filter((l) => l.words.length >= 2)
  if (lines.length < 4) return ''
  const gone = lines.filter((l) => l.words.filter((w) => (/^\d/.test(w) ? numbers.has(w) : made.includes(w.slice(0, Math.max(4, w.length - 3))))).length < l.words.length * 0.35)
  if (gone.length < 3 || gone.length * 3 < lines.length) return reach.length && reach.length < 4 ? `leaves out ${reach.join(' and ')}, which stands in ${from.name}. Put it in where it belongs` : ''
  return `leaves out ${gone.length} of the ${lines.length} lines of ${from.name}: ${gone.slice(0, 12).map((l) => `"${l.said.slice(0, 120)}"`).join(', ')}${gone.length > 12 ? ' and others' : ''}. Write the whole file again with every one of them under its heading, typed as they stand here and not cut out of the text by a script${/\.pdf$/i.test(file) ? `: a .md file with headings, and then doc_analytics convert_doc to ${path.basename(file)}` : ''}`
}
module.exports = { TURNS, foreign, dropped, names }
