'use strict'
// A small model writes its whole report with write into report.docx. That file could not be opened, so the step was turned down, and the text of 40 seconds was
// gone: it wrote all of it once more (issue 420, twice in two runs). Now the text goes into report.md instead, and the model hears how the Word or PDF file
// comes out of it. What it wrote is a text with a title and a few lists, a web page, or what it takes for the inside of a Word file.
const fs = require('node:fs'), path = require('node:path')
const LEAST = 300
const CODE = /^\s*(?:#!|from\s+[\w.]+\s+import\s|import\s+[\w.]+\s*(?:$|as\s|,)|def\s+\w+\(|const\s+\w+\s*=|function\s+\w+\()/m
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', times: '×', deg: '°', theta: 'θ', pi: 'π', approx: '≈', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•' }
const plain = (s) => s.replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w{2,8}));/gi, (all, n, x, name) => (n || x ? String.fromCodePoint(Math.min(0x10ffff, parseInt(n || x, n ? 10 : 16)) || 32) : ENTITY[name.toLowerCase()] ?? all))
const TITLE = (s) => s.length <= 100 && /^[\p{Lu}\d"“]/u.test(s) && /\p{L}{2}/u.test(s) && !/[.!?,;:]$/.test(s) && !/: |[=<>×÷√|]|!\[/.test(s)
// "<w:p><w:r><w:t>...": its paragraphs, tables and lists. A title is what is bold or larger than the rest and short.
function fromWord(xml) {
  const body = xml.replace(/<!--[^]*?-->|<\?[^]*?\?>|<!doctype[^>]*>|<(head|style|script|w:sectPr|w:styles)\b(?![^>]*\/>)[^]*?<\/\1\s*>/gi, ''), out = [], sizes = new Map()
  let p = null, row = null, table = null, bold = false
  const open = () => (p ||= { runs: [], size: 0, head: 0, list: false })
  const line = (q) => q.runs.map((r) => r.text).join('').replace(/[ \t\r\n]+/g, ' ').replace(/ ?\u0001 ?/g, '  \n').trim()
  const close = () => {
    const q = p; p = null
    if (!q || !line(q)) return
    if (row) return void row[Math.max(0, row.length - 1)].push(line(q).replace(/\s*\n/g, ' ').replaceAll('|', '\\|'))
    q.size ||= 12
    sizes.set(q.size, (sizes.get(q.size) || 0) + line(q).length)
    out.push(q)
  }
  for (const [, end, tag, more, text] of body.matchAll(/<(\/?)([\w:]+)([^>]*)>|([^<]+|<)/g)) {
    if (text !== undefined) { if (text.trim() || (p && p.runs.length)) open().runs.push({ text: plain(text), bold }); continue }
    const t = tag.toLowerCase().replace(/^w:/, ''), word = /^w:/i.test(tag)
    const size = Number(/font-size:\s*([\d.]+)/i.exec(more)?.[1] || (word && t === 'sz' && /val="(\d+)"/i.exec(more)?.[1] / 2) || 0), heavy = /font-weight:\s*(?:bold|[6-9]00)/i.test(more)
    if (/^(?:p|div|li|h[1-6]|tbl|table|tr|tc|td|th|body|ul|ol)$/.test(t)) {
      close(); bold = false
      if (/^h[1-6]$/.test(t) && !end) open().head = Number(t[1])
      if (t === 'li' && !end) open().list = true
      if (/^(?:tbl|table)$/.test(t)) { if (!end) table = []; else if (table) { out.push({ table }); table = row = null } }
      if (t === 'tr' && table) { if (!end) row = []; else { if (row?.length) table.push(row.map((c) => c.join(' '))); row = null } }
      if (/^(?:tc|td|th)$/.test(t) && row && !end) row.push([])
    } else if (/^(?:b|strong)$/.test(t)) { const on = !/val="(?:0|false|none)"/i.test(more); if (word) bold = on && !end; else bold = !end }
    else if (t === 'r') { if (word) bold = false }
    else if (t === 'br') open().runs.push({ text: '\u0001', bold })
    else if (t === 'tab') open().runs.push({ text: ' ', bold })
    else if (t === 'pstyle' || t === 'numpr') { const name = /val="([^"]*)"/i.exec(more)?.[1] || ''; if (/^(?:title|heading ?1)$/i.test(name)) open().head = 1; else if (/^(?:sub ?title|heading)/i.test(name)) open().head = Number(/\d/.exec(name)?.[0]) || 2; if ((t === 'numpr' && !end) || /^list/i.test(name)) open().list = true }
    if (!end && size) open().size = Math.max(open().size, size)
    if (!end && heavy) bold = true
  }
  close()
  const usual = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 12, big = Math.max(0, ...out.filter((q) => q.runs && line(q).length <= 120).map((q) => q.size))
  let titled = false
  return out.map((q) => {
    if (q.table) { const wide = Math.max(...q.table.map((r) => r.length)), cells = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? '').join(' | ')} |`; return [cells(q.table[0]), `|${' --- |'.repeat(wide)}`, ...q.table.slice(1).map(cells)].join('\n') }
    const s = line(q), all = q.runs.filter((r) => r.text.trim()).every((r) => r.bold)
    const head = q.head || (!q.list && s.length <= 120 && !/\n|!\[|[.,;]$/.test(s) && !/^[^:]{1,30}: \S/.test(s) ? (q.size > usual ? (q.size === big && !titled ? 1 : 2) : all && TITLE(s) ? 2 : 0) : 0)
    if (head === 1) titled = true
    if (head) return `${'#'.repeat(head)} ${s}`
    const said = all ? s : q.runs.map((r) => (r.bold && r.text.trim() ? r.text.replace(/^(\s*)([^]*?)(\s*)$/, '$1**$2**$3') : r.text)).join('').replace(/\*\*(\s*)\*\*/g, '$1').replace(/[ \t\r\n]+/g, ' ').replace(/ ?\u0001 ?/g, '  \n').trim()
    return (q.list && !/^[-*•]\s/.test(said) ? '- ' : '') + said
  }).join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n') + '\n'
}
// A text without one # in it: its title, the short lines that stand alone over a part, and the lines of a name or an address, which would run into one.
function fromText(text) {
  const s = text.replace(/\r\n?/g, '\n').trim() + '\n'
  if (/^ {0,3}#{1,6} \S|^```|^\S.*\n(?:={3,}|-{3,})\s*$/m.test(s)) return s
  const letter = /^(?:dear|hi|hello|to whom)\b.{0,60},?$|^(?:sincerely|(?:best|kind|warm) regards|yours (?:truly|sincerely|faithfully)|respectfully)\b/im.test(s)
  const blocks = s.trim().split(/\n[ \t]*\n+/), kind = (l) => /^\s*(?:[-*•+] |\d+[.)] |\||>|!\[)/.test(l)
  const first = blocks[0].split('\n'), title = !letter && TITLE(first[0].trim()) && first.length <= 8 && first.every((l) => l.length < 100) ? first[0].trim() : ''
  const alone = blocks.map((b, i) => i > 0 && !b.includes('\n') && !kind(b) && TITLE(b.trim()) && b.trim().toLowerCase() !== title.toLowerCase()), heads = !letter && alone.filter(Boolean).length <= blocks.length / 2
  return blocks.map((b, i) => {
    if (heads && alone[i]) return '## ' + b.trim()
    let lines = b.split('\n'), top = ''
    if (!i && title) (top = `# ${title}`), (lines = lines.slice(1))
    const words = lines.filter((l) => !kind(l)), short = words.length > 1 && words.reduce((n, l) => n + l.length, 0) / words.length < 60
    const rest = lines.map((l, n) => (short && n < lines.length - 1 && !kind(l) && !kind(lines[n + 1]) ? l.trimEnd() + '  ' : l)).join('\n')
    return [top, rest].filter((x) => x.trim()).join('\n\n')
  }).join('\n\n') + '\n'
}
// What the text is kept as: the ending of its file and its content. Nothing where it is no text to read.
function kept(content) {
  const s = String(content ?? '').replace(/^\uFEFF/, '')
  if (s.trim().length < LEAST || /^\s*(?:%PDF|PK\u0003|\{\\rtf)|\u0000/.test(s) || !/\s/.test(s.trim().slice(0, 300)) || (CODE.test(s) && !/<w:|<html/i.test(s))) return null
  const word = /<w:(?:p|t|r|body|document)\b/i.test(s), page = !word && /^\s*(?:<!doctype\b|<\?xml\b|<(?:html|head|body|div|h[1-6]|p|table|section|article)\b)/i.test(s)
  if (page) return /<\?xml\b(?![^]*<html)/i.test(s) ? null : { ext: '.html', text: s }
  const text = word ? fromWord(s) : fromText(s)
  return text.replace(/\s+/g, '').length >= LEAST / 2 ? { ext: '.md', text } : null
}
const there = (file) => { try { return fs.statSync(file) } catch { return null } }
// The free name for it beside the file that was meant. What this job wrote itself before may be written over.
function place(file, ext, since) {
  const stem = file.slice(0, -path.extname(file).length)
  for (const more of ['', '_text', '_text_2', '_text_3']) { const at = stem + more + ext, old = there(at); if (!old || (since > 0 && old.isFile() && old.birthtimeMs >= since)) return at }
  return ''
}
function before(call, folder, turn, ask = '', since = 0) {
  if (call.function?.name !== 'write' || !folder || !turn) return
  try {
    const args = JSON.parse(call.function.arguments), given = String(args.file_path || ''), ext = path.extname(given).toLowerCase(), file = path.resolve(folder, given)
    if (args.host || !/^\.(?:docx?|pdf)$/.test(ext) || there(file) || require('./file-place.cjs').copyOf(ask, folder, file)) return
    const got = kept(args.content), to = got && place(file, got.ext, since)
    if (!to) return
    const name = given.slice(0, given.length - path.basename(given).length) + path.basename(to)
    call.function.arguments = JSON.stringify({ ...args, file_path: name, content: got.text })
    ;(turn.textOf ??= new Map()).set(to.toLowerCase(), { text: name, file: given.slice(0, -ext.length) + (ext === '.pdf' ? ext : '.docx'), chart: require('./sheet-charts.cjs').paper(ask), pictures: pictures(got.text).filter((p) => !there(path.resolve(path.dirname(to), p)) && !there(path.resolve(folder, p))) })
  } catch {}
}
const pictures = (text) => [...new Set([...text.matchAll(/!\[[^\]\n]*\]\(\s*<?([^)\s>]+)[^)\n]*\)|<img\b[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1] || m[2]))].filter((p) => !/^(?:https?|data):/i.test(p))
// What the model hears after that step.
function note(turn, file) {
  const key = path.resolve(file).toLowerCase(), o = turn?.textOf?.get(key)
  if (!o) return ''
  turn.textOf.delete(key)
  const html = /\.html$/i.test(o.text), draw = 'with run_python and matplotlib from the calculated numbers'
  const first = o.pictures.length ? `Its text shows ${o.pictures.length > 1 ? 'pictures that are' : 'a picture that is'} not there yet: ${o.pictures.slice(0, 6).join(', ')}. First draw ${o.pictures.length > 1 ? 'them in one script' : 'it'} ${draw}, and save ${o.pictures.length > 1 ? 'each' : 'it'} under exactly this name. What cannot be drawn, such as a photo, comes out of the text with edit. Then`
    : o.chart && !pictures(textOf(key)).length ? `The request wants a chart in it: first draw it ${draw}, save it as a .png and put it into ${o.text} with one edit as ${html ? '<img src="name.png">' : '![what it shows](name.png)'}. Then` : 'Now'
  return `\n${path.basename(o.file)} is not there yet. write saves only plain text, so the app put your whole text into ${o.text}. Nothing of it is lost: do not write it again, and make no other kind of file. ${first} call doc_analytics with action "convert_doc", file "${o.text.replaceAll('\\', '/')}" and outputPath "${o.file.replaceAll('\\', '/')}".`
}
const textOf = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
module.exports = { before, note, kept, fromWord, fromText }
