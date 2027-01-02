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
// 10 to the power of 6 must not become 106.
const HIGH = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻', LOW = '₀₁₂₃₄₅₆₇₈₉₋', small = (s, how) => (/^\s*[-−]?\d+\s*$/.test(s) ? s.trim().replace(/[-−]/, '-').replace(/[-\d]/g, (d) => (how === 'sup' ? HIGH : LOW)[d === '-' ? 10 : +d]) : s.trim() ? (how === 'sup' ? '^' : '_') + (/^\s*[\p{L}\d]+\s*$/u.test(s) ? s.trim() : `(${s.trim()})`) : s)
// "<w:p><w:r><w:t>...": its paragraphs, tables and lists. A title is what is bold or larger than the rest and short.
function fromWord(xml) {
  const body = xml.replace(/<(pre|svg|canvas|noscript|template)\b[^>]*>[^]*?<\/\1\s*>/gi, (s, t) => (t.toLowerCase() === 'pre' ? '<p>' + s.replace(/<[^>]*>/g, '').trim().replace(/\n/g, '<br>') + '</p>' : '')).replace(/<!--[^]*?-->|<\?[^]*?\?>|<!doctype[^>]*>|<(head|style|script|w:sectPr|w:styles)\b(?![^>]*\/>)[^]*?<\/\1\s*>/gi, ''), out = [], sizes = new Map()
  let p = null, row = null, table = null, bold = false, lists = [], low = ''
  const headed = /<h[1-6]\b|pstyle w:val="(?:title|heading)/i.test(body)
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
    if (text !== undefined) { if (text.trim() || (p && p.runs.length)) open().runs.push({ text: low ? small(plain(text), low) : plain(text), bold }); continue }
    const t = tag.toLowerCase().replace(/^w:/, ''), word = /^w:/i.test(tag)
    const size = Number(/font-size:\s*([\d.]+)/i.exec(more)?.[1] || (word && t === 'sz' && /val="(\d+)"/i.exec(more)?.[1] / 2) || 0), heavy = /font-weight:\s*(?:bold|[6-9]00)/i.test(more)
    if (/^(?:p|div|li|h[1-6]|tbl|table|tr|tc|td|th|body|ul|ol)$/.test(t)) {
      close(); bold = false
      if (/^h[1-6]$/.test(t) && !end) open().head = Number(t[1])
      if (/^[uo]l$/.test(t)) end ? lists.pop() : lists.push(t === 'ol' ? 0 : null)
      if (t === 'li' && !end) { const n = lists.at(-1); open().list = typeof n === 'number' ? `${(lists[lists.length - 1] = n + 1)}. ` : '- '; open().deep = Math.max(0, lists.length - 1) }
      if (/^(?:tbl|table)$/.test(t)) { if (!end) table = []; else if (table) { out.push({ table }); table = row = null } }
      if (t === 'tr' && table) { if (!end) row = []; else { if (row?.length) table.push(row.map((c) => c.join(' '))); row = null } }
      if (/^(?:tc|td|th)$/.test(t) && row && !end) row.push([])
    } else if (/^(?:b|strong)$/.test(t)) { const on = !/val="(?:0|false|none)"/i.test(more); if (word) bold = on && !end; else bold = !end }
    else if (/^su[bp]$/.test(t)) low = end ? '' : t
    else if (t === 'vertalign') low = /super/i.test(more) ? 'sup' : /sub/i.test(more) ? 'sub' : ''
    else if (t === 'r') { low = '';  if (word) bold = false }
    else if (t === 'img') { const src = /\bsrc=["']([^"']+)/i.exec(more)?.[1]; if (src) open().runs.push({ text: `![${plain(/\balt=["']([^"']*)/i.exec(more)?.[1] || '').replace(/[[\]\n]/g, ' ')}](${/\s/.test(src) ? `<${src}>` : src})`, bold: false }) }
    else if (t === 'br') open().runs.push({ text: '\u0001', bold })
    else if (t === 'tab') open().runs.push({ text: ' ', bold })
    else if (t === 'pstyle' || t === 'numpr') { const name = /val="([^"]*)"/i.exec(more)?.[1] || ''; if (/^(?:title|heading ?1)$/i.test(name)) open().head = 1; else if (/^(?:sub ?title|heading)/i.test(name)) open().head = Number(/\d/.exec(name)?.[0]) || 2; if ((t === 'numpr' && !end) || /^list/i.test(name)) open().list = '- ' }
    if (!end && size) open().size = Math.max(open().size, size)
    if (!end && heavy) bold = true
  }
  close()
  if (table) { if (row?.some((c) => c.length)) table.push(row.map((c) => c.join(' '))); if (table.length) out.push({ table }) }
  const usual = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 12, big = Math.max(0, ...out.filter((q) => q.runs && line(q).length <= 120).map((q) => q.size))
  let titled = false
  return out.map((q) => {
    if (q.table) { const wide = Math.max(...q.table.map((r) => r.length)), cells = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? '').join(' | ')} |`; return [cells(q.table[0]), `|${' --- |'.repeat(wide)}`, ...q.table.slice(1).map(cells)].join('\n') }
    const s = line(q), all = q.runs.filter((r) => r.text.trim()).every((r) => r.bold)
    const head = q.head || (!q.list && s.length <= 120 && !/\n|!\[|[.,;]$/.test(s) && !/^[^:]{1,30}: \S/.test(s) ? (q.size > usual && !headed && !/[=<>×÷√]/.test(s) ? (q.size === big && !titled ? 1 : 2) : all && TITLE(s) ? 2 : 0) : 0)
    if (head === 1) titled = true
    if (head) return `${'#'.repeat(head)} ${s}`
    const said = all ? s : q.runs.map((r) => (r.bold && r.text.trim() ? r.text.replace(/^(\s*)([^]*?)(\s*)$/, '$1**$2**$3') : r.text)).join('').replace(/\*\*(\s*)\*\*/g, '$1').replace(/[ \t\r\n]+/g, ' ').replace(/ ?\u0001 ?/g, '  \n').trim()
    return (q.list ? '   '.repeat(q.deep || 0) + (/^[-*•]\s/.test(said) ? '' : q.list) : '') + said
  }).join('\n\n').replace(/^( *(?:- |\d+\. ).*)\n\n(?= *(?:- |\d+\. ))/gm, '$1\n') + '\n'
}
// A text without one # in it: its title, the short lines that stand alone over a part, and the lines of a name or an address, which would run into one.
function fromText(text) {
  const s = text.replace(/\r\n?/g, '\n').trim() + '\n'
  // "**Introduction**" alone over its part, four times: a heading that Word would not know as one.
  const bold = /(^|\n\n)[ \t]*\*\*([^*\n]{2,100})\*\*[ \t]*(?=\n\n|\n?$)/g, over = [...s.matchAll(bold)].filter((m) => TITLE(m[2].trim()))
  const heads_ = s.match(/^ {0,3}#{1,6} \S/gm)?.length || 0
  if (over.length > 2 && heads_ < 2 && !/^```/m.test(s)) return s.replace(bold, (all, before, t) => (TITLE(t.trim()) ? `${before}## ${t.trim()}` : all))
  if (heads_ || /^```|^\S.*\n(?:={3,}|-{3,})\s*$/m.test(s)) return s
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
function kept(content, ext = '.docx') {
  const s = String(content ?? '').replace(/^\uFEFF/, '')
  if (s.trim().length < LEAST || /^\s*(?:%PDF|PK\u0003|\{\\rtf)|\u0000/.test(s) || !/\s/.test(s.trim().slice(0, 300)) || (CODE.test(s) && !/<w:|<html/i.test(s))) return null
  const word = /<w:(?:p|t|r|body|document)\b/i.test(s), page = !word && /^\s*(?:<!doctype\b|<\?xml\b|<(?:html|head|body|div|h[1-6]|p|table|section|article)\b)/i.test(s)
  if (page && /<\?xml\b(?![^]*<html)/i.test(s)) return null
  // A PDF shows the page as it is. A Word file keeps nothing of its style, and the source would be checked like a page for the browser.
  if (page && (ext === '.pdf' || /<(?:svg|canvas)\b/i.test(s))) return { ext: '.html', text: s }
  const text = word || page ? fromWord(s) : fromText(s)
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
    const own = ext === '.md' && String(args.content ?? '').length >= LEAST * 2 && require('./wanted-kind.cjs').wanted(ask).some((k) => /^\.(?:docx|pdf)$/.test(k.ext[0]))
    if (args.host || !(own || /^\.(?:docx?|pdf)$/.test(ext)) || there(file) || require('./file-place.cjs').copyOf(ask, folder, file)) return
    const got = own ? { ext, text: args.content } : kept(args.content, ext), to = own ? file : got && place(file, got.ext, since)
    if (!to) return
    const missing = (p) => !there(path.resolve(path.dirname(to), p)) && !there(path.resolve(folder, p)), { text, gone } = places(got.text, missing)
    // A text that the model wrote as .md itself: only the photos and charts that it names and that are not there are worth a word.
    const open = own && [...new Set(shown(text).map((p) => p.file))].filter(missing)
    if (own) { if (gone.length) call.function.arguments = JSON.stringify({ ...args, content: text }); if (gone.length || open.length) (turn.textOf ??= new Map()).set(to.toLowerCase(), { text: given, photos: gone, pictures: open }); return }
    const name = given.slice(0, given.length - path.basename(given).length) + path.basename(to)
    call.function.arguments = JSON.stringify({ ...args, file_path: name, content: text })
    ;(turn.textOf ??= new Map()).set(to.toLowerCase(), { text: name, file: given.slice(0, -ext.length) + (ext === '.pdf' ? ext : '.docx'), chart: require('./sheet-charts.cjs').paper(ask), gap: GAP.exec(text)?.[0] || '', photos: gone, pictures: [...new Set(shown(text).map((p) => p.file).filter(missing))] })
  } catch {}
}
// A report with Word tags has three times the length of its text: one of them ran into the limit of a reply after 70 seconds, and nothing was left of it. So it is
// stopped at its first words and asked for as plain text. Only once: who insists on the tags gets them turned into text, as above.
const PATH = /"file_path"\s*:\s*"((?:[^"\\]|\\.)*)"/, CONTENT = /"content"\s*:\s*"((?:[^"\\]|\\.)*)/
function tagged(fn, folder, turn) {
  const said = fn?.arguments || ''
  if (fn?.name !== 'write' || !folder || !turn || turn.untagged || said.length < 60 || said.length > 1500) return ''
  const start = CONTENT.exec(said)?.[1] || '', given = PATH.exec(said)?.[1]
  if (!given || /"host"\s*:/.test(said)) return ''
  const word = /<\?mso|<w:|schemas\.(?:openxmlformats|microsoft)/i.test(start)
  if (!word && !/^(?:\s|\\[nrt])*<(?:!doctype html|html|body|h1|div|p)\b/i.test(start)) return ''
  try {
    const name = JSON.parse(`"${given}"`), ext = path.extname(name).toLowerCase()
    if (!/^\.docx?$/.test(ext) && !(word && ext === '.pdf')) return ''
    if (there(path.resolve(folder, name))) return ''
    turn.untagged = true
    return `A Word or PDF file is not written as tags, so that call was stopped and nothing was saved. Write the same content now as plain Markdown, without any tags, in one call: write with file_path "${name.slice(0, -ext.length)}.md" (# for the title, ## for the headings, lists, tables with |). Then doc_analytics convert_doc makes ${path.basename(name)} of it.`
  } catch { return '' }
}
// The limit of a reply cut the text off. What came is kept up to its last whole line or sentence, and a line of its own says so, to the model and to the person.
const STOPS = '*(The text stops here. The rest is still missing.)*', stops = (text) => String(text).includes(STOPS.slice(1, -1))
function cut(call, folder, turn) {
  const said = call?.function?.arguments || ''
  if (call?.function?.name !== 'write' || !folder || !turn) return null
  let args
  const whole = said.replace(/(?:^|[^\\])(?:\\\\)*\\(?:u[\da-f]{0,3})?$/i, (m) => m.slice(0, m.lastIndexOf('\\')))
  for (const end of ['"}', '}', '']) try { args = JSON.parse(whole + end); break } catch {}
  try {
    const given = String(args?.file_path || ''), ext = path.extname(given).toLowerCase(), file = path.resolve(folder, given)
    if (!given || args.host || typeof args.content !== 'string' || !/^\.(?:md|markdown|txt|docx?|pdf)$/.test(ext) || there(file)) return null
    let s = args.content.replace(/\r\n?/g, '\n')
    if (/^\.(?:docx?|pdf)$/.test(ext)) { const got = kept(s.replace(/<[^<>]*$/, ''), ext); if (got?.ext !== '.md') return null; s = got.text }
    s = s.trimEnd()
    const line = s.lastIndexOf('\n'), sentence = [...s.slice(line + 1).matchAll(/(?<=[\p{L}\p{N})"”%]{2})[.!?]["”)]?(?=\s)/gu)].at(-1), at = sentence ? line + 1 + sentence.index + sentence[0].length : line
    s = (at > s.length / 2 ? s.slice(0, at) : s).trimEnd()
    if (s.length < LEAST * 2) return null
    if ((s.match(/^ {0,3}```/gm)?.length || 0) % 2) s += '\n```'
    return { ...call, function: { ...call.function, arguments: JSON.stringify({ ...args, content: s + '\n\n' + STOPS + '\n' }) } }
  } catch { return null }
}
const SHOWN = /!\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^)\s]+))[^)\n]*\)|<img\b[^>]*?\bsrc="([^"]+)"[^>]*>/gi
const shown = (text) => [...text.matchAll(SHOWN)].map((m) => ({ all: m[0], alt: (m[1] ?? /\balt="([^"]*)"/i.exec(m[0])?.[1] ?? '').trim(), file: m[2] || m[3] || m[4] })).filter((p) => !/^(?:https?|data):/i.test(p.file))
// Numbers make a chart, and no script makes a photo of an experiment: a run spent 77 seconds on scripts that were to draw one.
const CHART = /chart|graph|plot|histogram|curve|trend|timeline|(?:^|[\W_])(?:bar|pie|line)s?(?=$|[\W_])|comparison|\bvs\b/i, PHOTO = /photo|picture|snapshot|selfie|screenshot|camera|set[ _-]?up|\bimage\b|(?:^|[\W_])(?:image|view|scene)(?=$|[\W_])/i
const photo = (p) => !CHART.test(p.file + ' ' + p.alt) && (/\.(?:jpe?g|heic|webp|gif|bmp)$/i.test(p.file) || PHOTO.test(p.file + ' ' + p.alt))
// "[Insert bar chart comparing calculated and actual values]"
const GAP = /\[(?:insert|add|place|put|include)\b[^\]\n]{0,160}\b(?:chart|graph|plot)s?\b[^\]\n]{0,160}\](?!\()/i
// The place of a photo that is not there says what belongs into it. Only the person has that photo.
function places(text, missing) {
  const gone = []
  const now = text.replace(SHOWN, (all) => { const [p] = shown(all); if (!p || !missing(p.file) || !photo(p)) return all; const what = p.alt || path.basename(p.file, path.extname(p.file)).replace(/[_-]+/g, ' '); gone.push(what); return /^<img/i.test(all) ? `<em>Photo to add here: ${what}</em>` : `*Photo to add here: ${what.replace(/\*/g, '')}*` })
  return { text: now, gone }
}
// What the model hears after that step.
function note(turn, file) {
  const key = path.resolve(file).toLowerCase(), o = turn?.textOf?.get(key), short = /\.(?:md|markdown|txt)$/i.test(file) && stops(textOf(file))
  const rest = short ? `The text was too long for one reply, so it was saved only as far as it came. Write the rest now, in short, with one edit of ${o?.text || path.basename(file)}: old_string is exactly "${STOPS}" and new_string is everything that is still missing. Do not write again what is there.` : ''
  if (!o) return rest && '\n' + rest
  turn.textOf.delete(key)
  const html = /\.html$/i.test(o.text), many = o.pictures.length > 1
  const how = 'in one short script with run_python and matplotlib, as a plain bar or line chart of the calculated numbers and nothing else (numbers of very different size each get a panel of their own)'
  const photos = o.photos.length ? `No photo can be made here, so the text marks the ${o.photos.length > 1 ? 'places' : 'place'} where the person adds ${o.photos.length > 1 ? 'them' : 'it'} (${o.photos.slice(0, 4).join('; ')}). Do not draw ${o.photos.length > 1 ? 'these' : 'it'}, and say in the answer that ${o.photos.length > 1 ? 'they are' : 'it is'} still to be added. ` : ''
  const first = photos + (o.pictures.length ? `The text shows ${many ? 'pictures that are' : 'a picture that is'} not there yet: ${o.pictures.slice(0, 6).join(', ')}. First draw ${many ? 'them' : 'it'} ${how}, and save ${many ? 'each' : 'it'} under exactly this name.${o.file ? ' Then' : ''}`
    : (o.gap || o.chart) && !shown(textOf(key)).length ? `${o.gap ? 'The text leaves room for a chart' : 'The request wants a chart in it'}: first draw one ${how}, save it as a .png and put it into ${o.text} with one edit${o.gap ? `, in the place of "${o.gap}",` : ''} as ${html ? '<img src="name.png">' : '![what it shows](name.png)'}. Then` : 'Now')
  if (!o.file) return '\n' + [rest, (o.pictures.length ? first : photos).trim()].filter(Boolean).join(' ')
  return `\n${path.basename(o.file)} is not there yet. write saves only plain text, so the app put your ${short ? '' : 'whole '}text into ${o.text}. ${rest || 'Nothing of it is lost: do not write it again, and make no other kind of file.'} ${first} call doc_analytics with action "convert_doc", file "${o.text.replaceAll('\\', '/')}" and outputPath "${o.file.replaceAll('\\', '/')}".`
}
const textOf = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
module.exports = { before, note, kept, tagged, cut, stops, fromWord, fromText }
