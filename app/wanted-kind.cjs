'use strict'
// "Make me a budget spreadsheet" wants a file that opens in Excel, not a table in the chat.
// People rarely give such a file a name, so the kind of file is read from the request.
const fs = require('node:fs')
const path = require('node:path')
const MAKE = /\b(?:make|makes|create|creates|build|generate|prepare|produce|draft|write|design|put|turn|convert|export|save|store|set up|need|want|give me|get me|transform|do)\b/i
// The word for the file has to be the thing itself: "a spreadsheet with ...", never "a spreadsheet formula".
const END = String.raw`(?=\s*(?:$|[.,;:!?)\n]|(?:with|for|from|that|which|about|of|on|to|in|into|and|or|where|so|using|please|pls|plz|i|we|containing|listing|showing|called|named|by|at|as|including|it|if|then|based|out|comparing|summari[sz]ing|explaining)\b))`
const KINDS = [
  { name: 'an Excel file', ext: ['.xlsx', '.xlsm'], words: String.raw`(?:excel|xlsx)(?: (?:file|list|overview|sheet|spread ?sheet|workbook|table|document))?|spread ?sheets?|workbook`, how: 'doc_analytics with build_spreadsheet, or run_python' },
  { name: 'a Word file', ext: ['.docx'], words: String.raw`(?:(?:ms|microsoft) )?word(?: (?:file|document|doc))?|docx(?: file)?`, how: 'doc_analytics with convert_doc from a .md file, or run_python', only: /\b(?:word (?:file|document|doc)|docx|(?:in|into|to|as|for) (?:(?:ms|microsoft) )?word)\b/i },
  { name: 'a PDF file', ext: ['.pdf'], words: String.raw`pdf(?: (?!files|tools?|readers?|viewers?|editors?|converters?|mergers?)[\p{L}-]+)?`, how: 'doc_analytics with convert_doc from a .md file, or run_python' },
  { name: 'a PowerPoint file', ext: ['.pptx'], words: String.raw`(?:power ?point|pptx)(?: (?:file|presentation|slides|deck))?|presentation|slide ?(?:deck|show)|slides`, how: 'doc_analytics with build_slides, or run_python' },
  { name: 'a CSV file', ext: ['.csv'], words: String.raw`csv(?: (?:file|table|list))?`, how: 'run_python' },
  { name: 'a web page', ext: ['.html', '.htm'], words: String.raw`(?:web ?page|web ?site|landing page|home ?page|html (?:page|file))`, how: 'write' },
].map((k) => ({
  ...k,
  // "a budget spreadsheet", "as a Word file", "into slides", "in excel". Words such as "of the" between them mean something else.
  find: new RegExp(String.raw`(?:\b(?:a|an|another|new|one|me|some)\s+(?:to[ -]do\s+|(?!(?:of|from|in|for|with|about|the|this|that|these|my|our|your|his|her|their|to|on|and|or|how|what)\b)[\p{L}\d'’-]+,?\s+){0,6}|\b(?:as|into|to|in)\s+(?:(?:a|an|one)\s+)?(?:[\p{L}\d-]+\s+)?)(?:${k.words})` + END, 'iu'),
  into: new RegExp(String.raw`^(?:(?:please|pls|can you|could you|now|and|then|hi|hey|hello)[, ]+)*(?:compare|list|put|show|track|plan|calculate|work out|sort|collect|sum up|add up|organi[sz]e|lay out|write down|set out|record)\b[^?]*?\b(?:in|into|as|on|to) (?:an?|one|a new) (?:[\p{L}-]+ ){0,2}?(?:${k.words})` + END, 'iu'),
  first: new RegExp(String.raw`^\s*(?:(?:hi|hey|hello|please|pls|plz)[,!]?\s+)*(?:(?!(?:the|my|our|your|his|her|their|in|on|from|for|with|of|to|about)\b)[\p{L}\d'’-]+\s+){0,3}?(?:${k.words})` + END, 'iu'),
}))
const OTHER = /\b(?:open|read|check|look|fix|repair|summari[sz]e|explain|delete|send|change|update|tell|find|remove|rename|move|compare|print|broken|wrong|problem|error|attached|this|that|my last|review|proofread|translate)\b/i
const CODE = /\b(?:script|code|function|macro|formula|component|scraper|parser|class|query|regex)\b/i
const NOT = /\b(?:how (?:do|can|could|would|should|to)|do not|don['’]?t|dont|never|without|no need|what (?:is|are|would)|why|explain|should i|instead of)\b/i
// The kinds of file that a request wants to have made. Only the clear ones.
function wanted(ask) {
  const all = String(ask || '')
  if (all.length > 4000) return []
  const out = []
  for (const line of all.split(/(?<=[.!?;])\s+|\n+/)) {
    if (NOT.test(line) || CODE.test(line)) continue
    // "Excel sheet for our trip please" has no verb and is as clear.
    if ((/\b(?:please|pls|plz)\b|:/i.test(line) || (line.match(/\d+(?:[.,]\d+)*/g) || []).length >= 3) && !/\?/.test(line) && !OTHER.test(line)) for (const k of KINDS) if (k.first.test(line) && !out.includes(k)) out.push(k)
    // "Compare the two plans in a spreadsheet": "a" is a new one.
    for (const k of KINDS) if (k.into.test(line) && !out.includes(k)) out.push(k)
    if (!MAKE.test(line)) continue
    for (const k of KINDS) {
      const m = k.find.exec(line)
      if (!m || (k.only && !k.only.test(line)) || !MAKE.test(line.slice(0, m.index + 4))) continue
      if (!out.includes(k)) out.push(k)
    }
  }
  return out
}
// A new file of this kind: in the project, or anywhere a step of this turn speaks of.
function made(kind, folder, since, said = '') {
  const fresh = (file) => {
    try {
      const s = fs.statSync(file)
      return s.isFile() && s.size > 0 && Math.max(s.mtimeMs, s.ctimeMs) >= since - 1000
    } catch {
      return false
    }
  }
  const fits = (f) => kind.ext.includes(path.extname(f).toLowerCase())
  let left = 6000
  const look = (dir, deep) => {
    let list
    try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return false }
    for (const e of list) {
      if (!left--) return true
      const full = path.join(dir, e.name)
      if (e.isDirectory() ? deep < 5 && !/^(?:node_modules|\.git|__pycache__|\.venv)$/i.test(e.name) && look(full, deep + 1) : fits(e.name) && fresh(full)) return true
    }
    return false
  }
  if (look(folder, 0)) return true
  for (const m of String(said).replaceAll('\\\\', '\\').matchAll(/[a-z]:[\\/][^\r\n"'<>|*?]{1,400}?\.[a-z]{3,4}\b/gi)) if (fits(m[0]) && fresh(m[0])) return true
  return false
}
const missing = (ask, folder, since, said) => (folder && since ? wanted(ask).filter((k) => !made(k, folder, since, said)) : [])
const list = (kinds) => kinds.map((k) => k.name).join(' and ')
const note = (kinds) =>
  `The person wants ${list(kinds)} (${kinds.map((k) => k.ext[0]).join(', ')}) that can be opened, not text in the chat. Look at the sources first if there are any. Then make the file in the project folder with ${kinds.map((k) => k.how).join('; ')}, under a short clear name. At the end say its name in one sentence.`
// "Write a python script that ...": the person wants to keep the script, not only its result.
const SCRIPT = /\b(?:write|make|create|build|code|generate|give me|need|want)\b.{0,30}?\b(?:(python|powershell|batch|bash|shell|node(?:\.?js)?|javascript|js|autohotkey|ahk) (?:script|program|tool)|(?:script|program) in (python|powershell|batch|bash|node(?:\.?js)?|javascript))\b/i
const script = (ask) => {
  const said = String(ask || ''), m = said.length <= 4000 && SCRIPT.exec(said)
  if (!m || NOT.test(said)) return ''
  return `The person wants to keep the ${(m[1] || m[2]).toLowerCase()} script. Save it as a file with a short clear name in the project folder with write${/\b(?:run|execute|start|try|test)\b/i.test(said) ? ', then run that file with pwsh and give its result' : ''}. At the end say its name in one sentence.`
}
module.exports = { wanted, made, missing, list, note, script }
