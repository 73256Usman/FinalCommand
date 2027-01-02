'use strict'
// grep only sees plain text. Bills, contracts and reports are mostly PDF and Office files,
// so a text search looks inside those too.
const { execFile } = require('node:child_process')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const TESS = path.join(root, 'runtime', 'integrations', 'tessdata')
const KINDS = /\.?(?:pdf|doc[xm]|xls[xm]?|ppt[xm]|eml|msg|mbox|od[tsp]|epub|rtf)\b/i
// Everything that is opened as text here. An archive or a database shows what is inside.
const OPENS = /\.(?:pdf|doc[xm]|xls[xm]?|ppt[xm]|eml|msg|mbox|od[tsp]|epub|rtf|zip|db3?|sqlite3?|parquet)$/i
function opens(file) {
  if (!OPENS.test(file)) return false
  if (!/\.(?:db3?|msg)$/i.test(file)) return true
  // Many programs call their own files .db or .msg.
  try {
    const fs = require('node:fs'), fd = fs.openSync(file, 'r'), b = Buffer.alloc(15)
    try { fs.readSync(fd, b, 0, 15, 0) } finally { fs.closeSync(fd) }
    return /\.msg$/i.test(file) ? b.readUInt32BE() === 0xd0cf11e0 : b.toString('latin1') === 'SQLite format 3'
  } catch {
    return false
  }
}

// skip: a pattern for the names of files that are not opened, see the grep tool.
function search({ pattern, path: where, include }, cwd, signal, skip) {
  // "*.py" asks for code. Documents are then of no interest.
  if (include && !/^\**\/?\*(?:\.\*)?$/.test(include) && !KINDS.test(include)) return Promise.resolve('')
  const only = include && /^[^{}/\\]*$/.test(include) && KINDS.test(include) ? include : ''
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  const argv = ['-I', path.join(root, 'app', 'document_search.py'), path.resolve(cwd, where || '.'), pattern, only, path.join(home, 'cache', 'documents'), '12', ...(skip ? [skip] : [])]
  return new Promise((resolve) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), argv, { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 ** 2, signal }, (e, out) => {
      try {
        resolve(describe(JSON.parse(out), cwd))
      } catch {
        resolve('')
      }
    }),
  )
}
function describe({ found, left, unread, more = {}, words = {}, near = {}, none = [] }, cwd) {
  const short = (f) => {
    const r = path.relative(cwd, f)
    return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : f
  }
  const by = new Map()
  for (const x of found) by.set(x.file, [...(by.get(x.file) || []), `${x.place}: ${x.line}`])
  const parts = []
  if (by.size) parts.push('Inside documents:\n\n' + [...by].map(([f, rows]) => short(f) + '\n' + rows.join('\n') + (more[f] ? `\nNOT SHOWN: ${more[f]} more in this file. To see all of them, search in this file alone.` : '')).join('\n\n'))
  else if (Object.keys(words).length)
    parts.push('Nothing inside documents has this pattern. Single words of it that do occur there:\n' + Object.entries(words).map(([w, x]) => `"${w}" ${x.n} time${x.n > 1 ? 's' : ''}, for example ` + x.at.map(([f, place, line]) => `${short(f)}, ${place}: ${line}`).join(' / ')).join('\n') + '\nDocuments speak in sentences, so search for such ordinary words and not for the names of fields.')
  const meant = Object.entries(near).map(([w, rows]) => `"${w}" does not stand there, but this means it most closely:\n` + rows.map(([f, place, line]) => `${short(f)}\n${place}: ${line}`).join('\n'))
  if (meant.length) parts.push('In other words:\n\n' + meant.join('\n'))
  if (none.length && (by.size || meant.length)) parts.push(`Not found, also not in other words: ${none.map((w) => `"${w}"`).join(', ')}`)
  if (left) parts.push(`${left} more document${left > 1 ? 's were' : ' was'} not searched yet. Search a smaller folder, or run the same search again to go on.`)
  if (unread.length) parts.push(`No text could be read in: ${unread.slice(0, 10).map(short).join(', ')}${unread.length > 10 ? ` and ${unread.length - 10} more` : ''}. These may be scans, or locked.${unread.some((f) => /\.msg$/i.test(f)) ? ' An Outlook mail (.msg) in this list is damaged.' : ''}`)
  return parts.join('\n\n')
}
// The parts of a document (pages, slides, sheets) with all their text.
function parts(file, signal) {
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  const argv = ['-I', path.join(root, 'app', 'document_search.py'), '--text', path.resolve(file), path.join(home, 'cache', 'documents'), '60']
  const env = { ...process.env, TESSDATA_PREFIX: process.env.TESSDATA_PREFIX || TESS }
  return new Promise((resolve, reject) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), argv, { windowsHide: true, timeout: 120000, maxBuffer: 256 * 1024 ** 2, signal, env }, (e, out) => {
      let r
      try {
        r = JSON.parse(out)
      } catch {}
      if (/\.msg$/i.test(file) && r?.error) return reject(Error(`"${path.basename(file)}": ${r.error.replace(/^\w+: /, '')}`))
      if (!Array.isArray(r?.parts)) return reject(Error(`"${path.basename(file)}" could not be opened${r?.error ? ': ' + r.error : ''}. It may be damaged or locked with a password.`))
      // A Word file with nothing but pictures that were not read: their names say so.
      if (!r.parts.some(([place, t]) => t.trim() || /^picture.*, not read$/.test(place))) return reject(Error(`"${path.basename(file)}" has no text inside, also not in its pictures.`))
      resolve({ left: r.left, links: r.links || [], marked: r.marked || [], list: r.parts.map(([place, t]) => ({ place, text: t.replace(/\r\n?/g, '\n').replace(/[\ufffe\uffff]/g, '').trim(), ...(r.columns?.[place] && { columns: r.columns[place] }) })) })
    }),
  )
}
const whole = (list) => list.map(({ place, text }) => (place === 'text' ? '' : `[${place}]\n`) + text).join('\n\n') + '\n'
// Two sheets with the same columns in another order, or with a title above them. Joined by position, the values get mixed up.
function orders(list) {
  const bare = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), heads = []
  for (const { place, text } of list.slice(0, 30)) {
    if (!/^sheet /.test(place)) continue
    const rows = [...text.slice(0, 4000).matchAll(/^row (\d+): (.+)$/gm)].slice(0, 8).map((m) => [Number(m[1]), m[2].split(' | ').map((s) => s.trim())])
    const row = rows.find(([, c]) => c.filter(Boolean).length >= 3 && c.every((v) => !/^[-\d.,]+$|@|^\d{4}-/.test(v)) && new Set(c).size === c.length)
    if (row) heads.push({ place, row: row[0], names: row[1] })
  }
  for (const a of heads) for (const b of heads) {
    if (a === b) break
    const same = a.names.filter((n) => bare(n) && b.names.some((x) => bare(x) === bare(n)))
    if (same.length < 3) continue
    const order = b.names.filter((n) => same.some((x) => bare(x) === bare(n)))
    if (a.row === b.row && same.every((n, i) => bare(n) === bare(order[i]))) continue
    const say = (x) => `[${x.place}] row ${x.row}: ${x.names.slice(0, 12).join(' | ')}`
    return `[Careful: these sheets hold the same columns, but not at the same places. ${say(b)}. ${say(a)}. In a script find the row with the names in each sheet and take the values by name, never by position.]\n`
  }
  return ''
}
// "row 3: 44" does not say that the 44 stands in H3. A model that took the first value for column A told the person that their column H does not exist.
const LETTERS = 'The rows leave out empty cells. Those cells and their columns exist all the same. The values stand, from left to right, in these columns:'
const places = (list) => list.filter((p) => p.columns).map((p) => `[${p.place}] ${p.columns}`).join('\n').replace(/^([^]{3000})[^]+/, '$1… For the rest see cell.coordinate in openpyxl')
const columns = (list) => (places(list) ? `\n[Not part of the text: ${LETTERS}\n${places(list)}]\n` : '')
// A link in a PDF or Word file can show one address and lead to another.
const targets = (links) => (links.length ? `\n[Not part of the text: links whose address the text does not show, as shown text -> real address]\n${links.join('\n')}\n` : '')
const unread = (left) => (left ? `\n${left} picture${left > 1 ? 's or scanned pages were' : ' or scanned page was'} not read in time. Open the file again to go on.\n` : '')
// The text of an Office file has none of its looks, and read_any gives the same text. A model that does not know it asks read_any again and again
// for borders or colors that carry the meaning.
const LOOKS = {
  x: ['openpyxl', 'cell.border (left, right, top, bottom: each None or with style and color), cell.fill.fgColor or cell.font (bold, italic, underline, strike, color)'],
  d: ['python-docx', 'run.text with run.bold, run.italic, run.underline, run.font.color.rgb, run.font.highlight_color or run.font.strike, for the runs in doc.paragraphs and in the cell.paragraphs of each row of doc.tables'],
  p: ['python-pptx', 'shape.fill, shape.line or run.font (bold, italic, underline, color)'],
}
const UNSEEN = 'Bold, italic, underline, borders, colors, fonts and other looks are not in this text'
// listed: marks() puts the words with such a look behind the text, so nobody has to look them up once more.
function looks(file, listed) {
  if (!require('./office-edit.cjs').KIND.test(file)) return ''
  const [by, at] = LOOKS[path.extname(file)[1].toLowerCase()]
  return `. ${listed ? 'The bold, italic, underlined, struck out and highlighted words are listed at the end. Borders, colors, fonts and other looks are not in this text' : UNSEEN}, and read_any does not give them either. If the job depends on them, open the file in run_python with ${by} and look at ${at}`
}
// Where a Word file itself says "take the underlined item", no note was enough: the 9B made the item up or wrote a script that missed the tables.
// So the app looks the words up itself. Shown inside the text, their marks ended up in the edits. "A bold new plan" is no such look.
const NAMED = /\b(?:(?:in|is|are|set|marked) bold|bold(?:ed|face| (?:cells?|items?|text|type|print|words?|entr(?:y|ies)|values?|names?|rows?|columns?|lines?|figures?|numbers?|letters?))|italics?|italici[sz]ed|underlined|highlighted (?:in|cells?|items?|text|words?|entr(?:y|ies)|values?|names?|rows?|columns?|lines?|figures?|numbers?)|struck[ -](?:out|through)|strike-?through)\b/i
// "The yellow values", "the green cells", "what is marked red". "Green energy" and "in the red" speak of something else.
const COLOR = String.raw`(?:(?:light|dark|bright|pale)[ -]?)?(?:yellow|green|red|blue|orange|purple|violet|pink|gr[ae]y|turquoise|brown|black|white)`
const COLORED = new RegExp(String.raw`\b${COLOR}(?:[ -](?:marked|highlighted|shaded|colou?red|filled))?[ -](?:cells?|values?|numbers?|rows?|columns?|fields?|entr(?:y|ies)|ones|names?|amounts?|figures?|dates?|box(?:es)?|text|font|background|fill)\b|\b(?:are|is|that['’]?s|in|marked|colou?red|highlighted|shaded|filled|painted)(?: in)? ${COLOR}(?=\s*(?:[.,;:!?)]|$|and\b|or\b|cells?\b))|\bcolou?red\b|\bcolou?r[ -]?cod(?:ed|ing)\b|\b(?:cell|fill|font|background|text|row) colou?rs?\b|\b(?:by|same|which|what) colou?rs?\b`, 'i')
// What an attached file does not show of the looks that the question speaks of. In a chat without tools nobody can look them up.
const unseen = (file, question, tools) => (!(NAMED.test(question) || COLORED.test(question)) || !looks(file) ? '' : tools ? looks(file).slice(2) + '.' : `${UNSEEN}. Say so if the answer depends on them.`)
function marks(marked, all) {
  const word = marked.length && NAMED.exec(all)?.[0]
  return word ? `\n[This text speaks of "${word}". The words with such a look are:]\n${marked.join('\n')}\n${require('./by-looks.cjs').due(marked, all)}` : ''
}
// The copy of an attached file is never changed. A model that was sent to edit there lost two steps and then put the shown lines into a new file (issue 408).
const given = (file) => { const home = process.env.DSH_HOME || path.join(root, 'data', 'harness'), at = path.relative(path.join(home, 'attachments').toLowerCase(), path.resolve(file).toLowerCase()); return !!at && !at.startsWith('..') && !path.isAbsolute(at) }
// How a model changes this file.
function changed(file) {
  if (!require('./office-edit.cjs').KIND.test(file)) return ''
  const kind = path.extname(file)[1].toLowerCase()
  if (given(file)) return `. This is the app's own copy of an attached file and stays as it is. To give the person a changed one, open it in run_python with ${{ x: 'openpyxl', d: 'python-docx', p: 'python-pptx' }[kind]}, change only what the request is about, and save it in the project folder by its name alone`
  return `. To change it, use edit on this file with these lines: change, add or take out a line, and the ${kind === 'x' ? 'row, with formulas and totals,' : 'text, or the table row where a line has |,'} changes in the real file`
}
// The text of one document for the read tool, or undefined for any other kind of file.
function text(file, signal) {
  if (!opens(file)) return
  return parts(file, signal).then((r) => {
    const all = whole(r.list), pages = r.list.length
    if (all.length < 60000) {
      const mark = pages > 1 && all.includes(`[${r.list[0].place}]`) ? ` The marks like [${r.list[0].place}] stand only here, not in the file.` : ''
      return `[This is the text taken out of ${path.basename(file)}.${mark} A script gets the same with: from read_any import ${mark ? 'parts; parts(path)' : 'text; text(path)'}${/\.(?:xlsx|xlsm)$/i.test(file) ? `. To work with the rows, use from read_any import table; table(path, ${JSON.stringify((r.list[0]?.place || '').replace(/^sheet /, '') || 'Sheet1')}) gives one dict per row by column name. Without a sheet name it gives the rows of all sheets` : ''}${changed(file)}${/\nformulas: /.test(all) ? `. In the line "formulas:" the cell stands before its formula and is no part of it: a script writes only what begins with =` : ''}${looks(file, !!marks(r.marked, all))}]\n` + orders(r.list) + all + columns(r.list) + targets(r.links) + marks(r.marked, all) + unread(r.left)
    }
    // Reading a long document line by line fills the context before the job has begun.
    return `[${pages > 1 ? pages + ' parts, ' : ''}${(all.match(/\S+/g) || []).length} words. To find something in it use grep on this file, or doc_analytics extract_doc with find or pages${looks(file, !!marks(r.marked, all))}. For the same facts from all of it use run_python on this plain text: ${keep(file, all)}]\n` + all + columns(r.list) + targets(r.links) + marks(r.marked, all) + unread(r.left)
  })
}
// The plain text of a document in a file, so that a script can work on all of it.
function keep(file, all) {
  const kept = path.join(process.env.DSH_HOME || path.join(root, 'data', 'harness'), 'cache', 'documents', `${path.basename(file)}.${require('node:crypto').createHash('sha256').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 8)}.txt`)
  try {
    require('node:fs').writeFileSync(kept, all)
    return kept
  } catch {
    return ''
  }
}
const TOO_LONG = 14000
// "3", "9-17", "1, 4 and 12" or the name of a sheet.
function chosen(list, pages) {
  const said = String(pages), out = new Set()
  for (const m of said.matchAll(/(\d+)(?:\s*(?:-|–|to|bis)\s*(\d+))?/g))
    for (let n = Number(m[1]); n <= Math.min(Number(m[2] ?? m[1]), list.length); n++) if (list[n - 1]) out.add(n - 1)
  if (!/^[\d\s,;–-]+$|\b(?:pages?|slides?|to|and|bis)\b/i.test(said)) list.forEach((p, i) => p.place.toLowerCase().includes(said.toLowerCase()) && out.add(i))
  return [...out].sort((a, b) => a - b)
}
// Where a word or a phrase stands, with the sentence around it. The same word in another form counts too.
function hits(list, term) {
  const words = term.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,'-]*/gu) || []
  const stem = (w) => (w.length > 4 ? w.replace(/(?:ies|es|s|ing|ed|y)$/, '') : w)
  const found = []
  for (const { place, text } of list) {
    // Sentences may run over several lines. Rows of a table are lines of their own.
    for (const s of text.split(/\n{2,}|\n(?=[^\n]* \| )|(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u)) {
      const line = s.replace(/\s+/g, ' ').trim(), low = line.toLowerCase()
      if (!line) continue
      if (low.includes(term.toLowerCase())) found.push({ place, line, exact: 2 })
      else if (words.length && words.every((w) => low.includes(stem(w)))) found.push({ place, line, exact: 1 })
    }
  }
  if (found.length) return found.some((f) => f.exact === 2) ? found.filter((f) => f.exact === 2) : found
  // No place has all the words. The sentences with the rarest of them are the likeliest ones.
  if (words.length < 2) return []
  const every = list.flatMap(({ place, text }) => text.split(/\n{2,}|(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u).map((s) => ({ place, line: s.replace(/\s+/g, ' ').trim() }))).filter((x) => x.line)
  const weight = new Map(words.map((w) => [stem(w), 0]))
  for (const x of every) for (const w of weight.keys()) if (w.length > 2 && x.line.toLowerCase().includes(w)) weight.set(w, weight.get(w) + 1)
  return every
    .map((x) => ({ ...x, close: true, score: [...weight].reduce((n, [w, c]) => n + (c && c < every.length / 5 && x.line.toLowerCase().includes(w) ? Math.log(1 + every.length / c) : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}
// For words that stand nowhere in a document: the sentences that mean the same.
function near(file, terms, signal) {
  if (!terms.length) return Promise.resolve({})
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  return new Promise((done) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), ['-I', path.join(root, 'app', 'document_search.py'), '--near', path.resolve(file), path.join(home, 'cache', 'documents'), ...terms.slice(0, 12)], { windowsHide: true, timeout: 25000, maxBuffer: 4 * 1024 ** 2, signal }, (e, out) => {
      try { done(JSON.parse(out)) } catch { done({}) }
    }),
  )
}
// What the model gets to see of a document. It always says how much there is and what was left out.
// "refund_until" is the name of a field that somebody wants filled. No text says it like that.
const KEY = /^[a-z]+(?:_[a-z]+)+$/i
async function view(file, { pages, find } = {}, signal) {
  const { list, left, links, marked } = await parts(file, signal)
  const kind = (/^(page|slide|sheet)/.exec(list[0].place) || [, 'part'])[1], all = whole(list)
  const count = list.length === 1 && kind === 'part' ? '' : `${list.length} ${kind}${list.length > 1 ? 's' : ''}, `
  const top = `${path.basename(file)}: ${count}${(all.match(/\S+/g) || []).length.toLocaleString('en-US')} words${looks(file, !!marks(marked, all))}.` + unread(left).trimEnd()
  const say = (rows) => rows.map((p) => (p.place === 'text' ? '' : `[${p.place}]\n`) + p.text).join('\n\n')
  const keys = new Set()
  const terms = (Array.isArray(find) ? find : String(find ?? '').split(/[,;\n|]+/)).map((t) => String(t).trim().replace(/^["'“]|["'”]$/g, '')).filter(Boolean).slice(0, 40).map((t) => (KEY.test(t) ? (keys.add(t.replaceAll('_', ' ')), t.replaceAll('_', ' ')) : t))
  const some = pages != null && String(pages).trim() !== '' && !/^all$/i.test(String(pages).trim()) ? chosen(list, pages) : null
  if (some && !some.length) return `${top}\nThere is no ${kind} "${pages}". ${kind === 'sheet' ? 'Sheets: ' + list.map((p) => p.place.slice(6)).join(', ') : `They go from 1 to ${list.length}`}.`
  const within = some ? some.map((i) => list[i]) : list, tail = (columns(within) + marks(marked, all)).trimEnd()
  if (terms.length) {
    const same = new Map(), all = terms.map((t) => hits(within, t))
    const other = await near(file, terms.filter((t, i) => !all[i].length || all[i][0].close || (all[i].length > 8 && (keys.has(t) || /\s/.test(t)))), signal), places = new Set(within.map((p) => p.place))
    const found = terms.map((t, i) => {
      const meant = (other[t] || []).filter(([, place]) => places.has(place)).map(([, place, line]) => ({ place, line, close: true, meant: true }))
      const many = all[i].length > 0 && !all[i][0].close
      // Many places with the same words may all be beside the point. What fits best by its meaning stands first.
      const h = !meant.length ? all[i] : many ? [...meant.map((x) => ({ ...x, close: false, meant: false, first: true })), ...all[i].filter((x) => !meant.some((y) => y.place === x.place && y.line === x.line))] : meant
      const rows = h.map((x) => `- ${x.place === 'text' ? '' : x.place + ': '}${x.line.length > 420 ? around(x.line, t) : x.line}`)
      const key = rows.join('\n'), twin = rows.length > 1 && same.get(key)
      if (!twin) same.set(key, t)
      return { t, h, rows, twin, size: twin ? 0 : key.length }
    })
    // Words with few places leave their space to the others, so that a list is cut only when it must be.
    let free = 12000, open = found.length
    for (const f of [...found].sort((a, b) => a.size - b.size)) (f.room = Math.max(700, Math.floor(free / open))), (free -= Math.min(f.size, f.room)), open--
    return top + '\n' + found.map(({ t, h, rows, twin, room }) => {
      if (!h.length) return `"${t}": not found. Other words may be used for it, so search for those or read the pages. Do not write a value for it from feeling.`
      if (twin) return `"${t}": the same ${h.length} places as "${twin}"`
      let each = 0
      for (let n = 0; each < rows.length && (n += rows[each].length) <= room; ) each++
      each ||= 1
      const best = h.filter((x) => x.first).length
      return (h[0].meant ? `"${t}": ${keys.has(t) ? 'the name of a field never stands in a text like that. This says it, so take the value from here if it answers' : 'these words do not stand there. This means it most closely'}:\n` : best ? `"${t}": ${h.length} places. The first ${best > 1 ? best + ' fit' : 'one fits'} best by meaning:\n` : h[0].close ? `"${t}": no place has all these words. The closest:\n` : `"${t}": ${h.length} place${h.length > 1 ? 's' : ''}\n`) + rows.slice(0, each).join('\n') + (h.length > each ? `\n- NOT SHOWN: ${h.length - each} more on ${[...new Set(h.slice(each).map((x) => x.place))].slice(0, 25).join(', ')}. Do not fill these in from what you saw above. Search again with pages, or with a longer phrase that only fits the lines you need.` : '')
    }).join('\n\n') + tail
  }
  if (some) return `${top}\n\n${say(within)}${tail}`
  if (all.length <= TOO_LONG) return `${top}\n\n${all.trimEnd()}${targets(links).trimEnd()}${tail}`
  // Too long for one look: the beginning, what stands where, and how to get the rest.
  const saved = keep(file, all)
  const map = list.length > 1 ? list.slice(0, 150).map((p) => `${p.place}: ${opening(p.text, list)}`).join('\n') + (list.length > 150 ? `\nand ${list.length - 150} more` : '') : ''
  return [
    top,
    `This is too long for one look, so here are only ${map ? `the first lines of each ${kind}` : 'the beginning'}. Nothing below is the whole text. To get the rest:`,
    '- find: words or phrases separated by commas. It searches all of it and gives each place with its sentence.',
    list.length > 1 && `- pages: for example "1-10". It gives these ${kind}s in full.`,
    saved && `- For the same facts from many ${kind}s (lists, totals, averages), let run_python take them out of the plain text instead of typing them. Each part starts with a line like "[${list[0].place}]": ${saved}`,
    '',
    map || all.slice(0, 5000),
    ...(links.length ? [targets(links.slice(0, 20)).trimEnd() + (links.length > 20 ? `\nand ${links.length - 20} more` : '')] : []),
    ...(tail ? [tail.trim()] : []),
  ].filter((x) => x !== false && x !== '' || x === '').join('\n')
}
// The first line that is not the same on every page.
function opening(text, list) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  // Page headers repeat with nothing but another page number. "Chapter 3" and "Contract 12" do tell something.
  const bare = (s) => s.replace(/\b(?:page|seite|p\.)\s*\d+(?:\s*(?:of|von|\/)\s*\d+)?|^\s*\d+\s*$/gim, '#').trim()
  const usual = (l) => bare(l).length < 3 || (list.length > 3 && list.slice(0, 12).filter((p) => bare(p.text).includes(bare(l))).length > 3)
  const own = lines.filter((l) => !usual(l))
  return ((own[0]?.length < 45 && own[1] ? own[0] + ' / ' + own[1] : own[0]) || lines[0] || '(empty)').slice(0, 110)
}
function around(line, term) {
  const at = Math.max(0, line.toLowerCase().indexOf(term.toLowerCase().split(/\s+/)[0]) - 160)
  return (at ? '… ' : '') + line.slice(at, at + 400) + (at + 400 < line.length ? ' …' : '')
}
// Both ask app/document_search.py for one thing and say in plain words why it did not work.
const asked = (argv, signal) => new Promise((resolve, reject) => execFile(path.join(root, 'runtime', 'python', 'python.exe'), ['-I', path.join(root, 'app', 'document_search.py'), ...argv], { windowsHide: true, timeout: 120000, maxBuffer: 256 * 1024 ** 2, signal, env: { ...process.env, TESSDATA_PREFIX: process.env.TESSDATA_PREFIX || TESS } }, (e, out) => {
  let r
  try { r = JSON.parse(out) } catch {}
  if (!r || r.error) return reject(Error(`"${path.basename(argv[1])}" ${r?.error || 'could not be opened'}.`.replace(/\.\.$/, '.')))
  resolve(r)
}))
const store = () => path.join(process.env.DSH_HOME || path.join(root, 'data', 'harness'), 'cache', 'documents')
// "bundle.zip/policy.json" is how small models name a file inside an archive. { archive, name } or null.
function inside(file) {
  const m = /^(.*?\.zip)[\\/]+(.+)$/i.exec(String(file || ''))
  return m ? { archive: m[1], name: m[2] } : null
}
async function member(archive, name, signal) {
  const r = await asked(['--member', path.resolve(archive), name, store()], signal)
  return `[This is ${r.name} out of ${path.basename(archive)}. A script gets it with: zipfile.ZipFile(path).read(${JSON.stringify(r.name)})]\n` + whole(r.parts.map(([place, t]) => ({ place, text: t.replace(/\r\n?/g, '\n') })))
}
// A page of a PDF as a PNG: { data, pages }.
async function page(file, number, signal) {
  const fs = require('node:fs'), out = path.join(store(), `page-${require('node:crypto').randomUUID()}.png`)
  fs.mkdirSync(store(), { recursive: true })
  try {
    const r = await asked(['--page', path.resolve(file), String(number), out], signal)
    return { data: fs.readFileSync(out), pages: r.pages }
  } finally { fs.rmSync(out, { force: true }) }
}
// The colored cells of a workbook, when the question speaks of colors. The 4B looked for a yellow that no cell has, found none and wrote nothing.
const colors = async (file, question, signal) => (/\.xls[xm]$/i.test(file) && COLORED.test(question) ? (await asked(['--colors', path.resolve(file)], signal).catch(() => { signal?.throwIfAborted() }))?.colors?.join('\n') || '' : '')
module.exports = { OPENS, opens, search, near, describe, text, parts, view, whole, inside, member, page, places, LETTERS, unseen, marks, colors }
