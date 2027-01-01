'use strict'
// "Write the name into top.txt" does not say where. A result counts wherever in the project it was made.
const fs = require('node:fs'), path = require('node:path')
const SKIP = /^(?:node_modules|\.git|\.venv|__pycache__|\.dsh|dist|build)$/i
let last = { key: '', at: 0, map: null }
// Files by name, in the folders of the project, nearest first. A few hundred folders at most.
function names(folder) {
  if (last.key === folder && Date.now() - last.at < 400) return last.map
  const map = new Map(), queue = [[folder, 0]]
  for (let seen = 0, i = 0; i < queue.length && i < 400 && seen < 6000; i++) {
    const [dir, deep] = queue[i]
    let rows = []
    try { rows = fs.readdirSync(dir, { withFileTypes: true }) } catch {}
    for (const r of rows) {
      seen++
      const low = r.name.toLowerCase(), full = path.join(dir, r.name)
      map.has(low) ? map.get(low).push(full) : map.set(low, [full])
      if (r.isDirectory() && deep < 5 && !SKIP.test(r.name)) queue.push([full, deep + 1])
    }
  }
  last = { key: folder, at: Date.now(), map }
  return map
}
/** Where a file or folder of the request is. Without one, where it was expected. */
function place(folder, file, since = 0) {
  const straight = path.resolve(folder, file)
  if (/[\\/]/.test(file) || fs.existsSync(straight)) return straight
  const made = (names(folder).get(file.toLowerCase()) || []).map((f) => { try { return [f, fs.statSync(f).mtimeMs] } catch { return [f, -1] } })
    .filter(([, at]) => at >= 0 && at >= since - 1000).sort((a, b) => b[1] - a[1])
  return made[0]?.[0] || straight
}
const there = (folder, file, since) => fs.existsSync(place(folder, file, since))
// Every file of that name in the project.
const all = (folder, name) => (names(folder).get(name.toLowerCase()) || []).filter((f) => { try { return fs.statSync(f).isFile() } catch { return false } })
// Every file of the project, as a path from its folder. Hidden folders and those of tools are left out.
const every = (folder) => [...names(folder).values()].flat().map((f) => path.relative(folder, f).replaceAll('\\', '/')).filter((f) => /\.\w{1,5}$/.test(f) && !/(?:^|\/)[._]/.test(f))
// Files whose name shares a word with a missing one: "report-final.html" and "Final report v2.docx". A Mac may save ü as u and two dots.
function alike(folder, name) {
  const parts = (s) => new Set(s.normalize('NFC').toLowerCase().replace(/\.[a-z]\w{1,4}$/, '').match(/\p{L}{3,}|\d{2,}/gu) || []), want = parts(name), rows = []
  for (const list of names(folder).values()) for (const f of list) {
    const same = [...parts(path.basename(f))].filter((w) => want.has(w)).length
    if (same) rows.push([same, f])
  }
  const best = Math.max(0, ...rows.map((r) => r[0]))
  return rows.filter((r) => r[0] === best && fs.statSync(r[1], { throwIfNoEntry: false })?.isFile()).map((r) => path.relative(folder, r[1]).replaceAll('\\', '/')).slice(0, 5)
}
// Files or folders that a text names just as they stand on the disk, also with spaces and signs: O'Connor & Co (Q4)/sales #1.csv. "ends" finds where
// such a name can end. A name may have caught words before it, so the longest one that exists is right.
function named(said, folder, ends, kind = 'isFile') {
  const out = new Set()
  for (const m of String(said).matchAll(ends)) {
    const words = said.slice(Math.max(0, m.index - 200), m.index + m[0].length).split('\n').at(-1).split(' ').slice(-12)
    for (let i = 0; i < words.length; i++) {
      const name = words.slice(i).join(' '), bare = name.replace(/^["'`“‘(\[<*_]+/, '')
      const real = [name, bare].find((n) => { try { return fs.statSync(path.resolve(folder, n))[kind]() } catch { return false } })
      if (real) { out.add(real); break }
    }
  }
  return [...out]
}
// "Edit report.docx in a new copy", "make a copy of plan.xlsx named plan 2.xlsx": the one file that a new file is to be a copy of, or an empty string.
// report_copy.docx, "report (2).docx", report_final.docx and report_de.docx are called like a copy of report.docx. budget_summary.xlsx, letter.docx and app.test.js are other files.
// plan_2027.xlsx is the plan of another year.
const like = (file, src) => { const name = path.parse(file).name.toLowerCase(), rest = name.replace(path.parse(src).name.toLowerCase(), ''); return !/^[\W_]*20\d\d$/.test(rest) && (/cop(?:y|ie)|kopie|duplicat/.test(rest) || (rest !== name && /^[\W_]*(?:new|old|final|clean|backup|bak|edit\w*|chang\w*|fix\w*|correct\w*|translat\w*|german|english|french|spanish|de|en|fr|es|version|v)?[\W_\d]*$/.test(rest))) }
function copyOf(said, folder, file) {
  const ext = path.extname(file).toLowerCase(), all = folder && /^\.\w{1,5}$/.test(ext) ? named(said, folder, new RegExp(`\\${ext}(?![\\p{L}\\p{N}])`, 'giu')).filter((f) => path.resolve(folder, f) !== path.resolve(folder, file)) : []
  // "Copy wb/budget.xlsx to backup/budget.xlsx": the copy has the name of its source, and only its whole path tells where the request names it.
  const base = path.basename(file).toLowerCase(), same = all.filter((f) => path.basename(f).toLowerCase() === base), [source, second] = same.length ? same : all
  if (!source || second) return ''
  const flat = (s) => s.toLowerCase().replaceAll('\\', '/'), esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), low = flat(said), name = flat(source)
  const spot = new RegExp(same.length ? `(?<![\\w/.-])(?:\\./)?${esc(flat(path.relative(folder, file)))}(?![\\p{L}\\p{N}])` : esc(base), 'u'), told = spot.test(low)
  // "Back up plan.xlsx and write a plan for the garden": plan.xlsx in the folder garden is that one. A copy lies in a folder that is called like one, or that its own sentence names.
  const dir = same.length && !told ? flat(path.relative(folder, path.dirname(file))) : '', kept = !dir || /(?:^|[\/ _-])(?:back[ _-]?ups?|bak|old|archiv\w*|cop(?:y|ies)|safe|orig\w*|prev\w*|sav\w*|\d{4}-\d\d)(?![a-z])/.test(dir) || !/\b(?:make|write|create|build)\b(?!\s+(?:an?\s+|the\s+)?(?:new\s+)?(?:back[- ]?up|copy|copies|duplicate|folder|directory)\b)/.test(low)
  // Every place counts: "change it in plan.xlsx first, then copy plan.xlsx to plan 2.xlsx".
  for (let at = low.indexOf(name); at >= 0; at = low.indexOf(name, at + name.length)) {
    const before = low.slice(0, at), after = low.slice(at + name.length), to = after.search(spot)
    if (!kept && !dir.split('/').some((d) => new RegExp(`(?<![\\w-])${esc(d)}(?![\\w-])`, 'u').test(after.split(/[.!?;](?:\s|$)|\n|\b(?:then|make|write|create|build)\b/)[0]))) continue
    // Another file that the request names has a content of its own.
    if (told && !(to >= 0 && /^["'`”)]*(?:\s+first)?(?:,? (?:and )?call it|,?\s+(?:as|at|in|to|into|called|named|with the name|under the name))\s+["'`“]*(?:[\w.-]+[\\/])*$/.test(after.slice(0, to)))) continue
    // Without its name in the request, a new file is the copy when it is called like it: report-copy.docx.
    // Who wants it "in a new copy" gets one file, and the model may call it report_new_york.docx.
    if ((told || like(base, name) || (base.includes(path.basename(name, ext)) && !/summar|letter|chart|graph|list|bill|overview|handout|memo|agenda|minutes|dashboard|pivot|analy/.test(base.replace(path.basename(name, ext), '')) && /^["'`”)]*\s+in an? (?:(?:new|separate|second) )?copy\b/.test(after))) && ((/(?:\b(?:copy|duplicate|back[- ]up) (?:of )?|\bbackup of |(?<!\b(?:the|my|our|your|this|that|an?|old|last) )\bbackup )(?:(?:the|my|our|this) )?(?:(?:file|workbook|document) )?["'`“(]*$/.test(before) && !/(?:\b(?:not|never|without|e-?mail|send|print|attach|share|give)|n['’]t)\b[^.,;\n]{0,25}$/.test(before)) || /^["'`”)]*\s+(?:in|into|as) an? (?:(?:new|separate|second) )?(?:copy|backup)\b/.test(after))) return source
  }
  return ''
}
// "Rename budget.csv to costs.csv": seen on a real PC, the model wrote costs.csv with the same text, budget.csv stayed, and the answer said that it was renamed.
// Gives the file that the request wants to have this new name or place, or an empty string. Who asks for a copy, or keeps the old one, gets a second file.
// "Move on" and "move to the next step" move no file.
const MOVES = /(?<!\p{L})(?:re-?nam(?:e|ing)|(?:mov(?:e|ing)|relocate|verschieb\p{L}*)(?! (?:on|to|forward|ahead|away)(?!\p{L}))|umbenennen|benenne?|change (?:the |its |their )?(?:file ?)?names?)(?!\p{L})/iu
const SECOND = /(?<!\p{L})(?:cop(?:y|ies|ied)|duplicate|back[ -]?ups?|both|kopie\p{L}*|keep (?:the |my |a )?(?:old|original|first))(?!\p{L})/iu
const undotted = (s) => s.replace(/(?<=[\p{L}\p{N}])\s+dot\s+(?=\w{1,5}(?!\w))/giu, '.')
function movedFrom(wish, folder, file, content = '') {
  const esc = (s) => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ask = undotted(String(wish?.ask || '')), last = undotted(String(wish?.before || '').split('\n').at(-1))
  // "Rename the file." "What would you like it called?" "Costs.csv, please." Such an answer is a name and next to nothing else.
  const bare = ask.toLowerCase().replace(new RegExp(esc(path.parse(file).name) + `(?:${esc(path.extname(file))})?`, 'u'), ' '), called = bare !== ask.toLowerCase() && /^(?:\W|\b(?:call|name|rename|it|the|file|to|as|just|please|sir|ok|okay|yes|sure|maybe|how|about|new|hey|alfred)\b)*$/.test(bare)
  const said = MOVES.test(ask) ? ask : called && MOVES.test(last) ? `${last}\n${ask}` : ''
  if (!folder || !said || SECOND.test(said) || fs.existsSync(file)) return ''
  const flat = (s) => s.toLowerCase().replaceAll('\\', '/'), low = flat(said), base = path.basename(file)
  const from = named(said, folder, /\.\w{1,5}(?![\p{L}\p{N}])/giu).filter((f) => path.resolve(folder, f) !== path.resolve(folder, file))
  for (const f of from) for (let at = low.indexOf(flat(f)); at >= 0; at = low.indexOf(flat(f), at + 1)) {
    const verb = [...low.slice(0, at).matchAll(new RegExp(MOVES, 'giu'))].at(-1), between = verb && low.slice(verb.index + verb[0].length, at), to = /^["'`\u201d)]*,?\s*(?:to|as|into|in|->|\u2192|zu|nach|um)\s+([^\n,;]{1,200}?)(?=\s+(?:and|und|then|dann|but|aber|with|mit)(?!\p{L})|[.!?]+(?:\s|$)|[,;]|$)/mu.exec(low.slice(at + f.length))?.[1] || ''
    if (between !== undefined && /^\s*(?:(?:of|the|my|our|this|that|old|file|document|table|sheet|list|die|den|das|datei)\s+)*["'`\u201c(]*(?:[\w.-]+\/)*$/u.test(between) && new RegExp(`(?<![\\p{L}\\p{N}])${flat(path.basename(f)) === flat(base) ? esc(path.basename(path.dirname(file))) : esc(path.parse(base).name)}(?![\\p{L}\\p{N}])`, 'u').test(to)) return f
  }
  // Whatever the new name is: with the same text it is the same file. "Rename my notes to something better" names none.
  const plain = (s) => s.replace(/\r\n/g, '\n').trim(), text = plain(String(content)), size = Buffer.byteLength(String(content))
  if (text.length < 12) return ''
  const same = (f) => { try { return Math.abs(fs.statSync(f).size - size) <= text.split('\n').length + 4 && plain(fs.readFileSync(f, 'utf8')) === text } catch { return false } }
  const twin = (from.length ? from.map((f) => path.resolve(folder, f)) : [...names(folder).values()].flat().slice(0, 4000)).find(same)
  return twin ? path.relative(folder, twin).replaceAll('\\', '/') : ''
}
// "Rename budget.csv to costs.csv" says all there is to do. Seen on a real PC: the model opened the file first, a program came up with an error, and twenty
// seconds went by. So the app takes that step by itself, but only where nothing else is asked, both names are whole, the file is there and the new name is free.
const ONLY = /^(?:\W|\b(?:hey|hi|ok|okay|so|now|then|and|please|pls|alfred|sir|just|quickly|go ahead and|(?:can|could|will|would) you|i(?:['’]d like| want| need) you to)\b)*(?:rename|change the name of)\s+(?:(?:the|my|our|this|that)\s+)?(?:(?:file|document|table|sheet|picture|photo)\s+)?(\S.*?\.\w{1,5}["'”’]?)\s+(?:to|as|into|in)\s+(\S.*?\.\w{1,5})(?:\W|\b(?:please|pls|for me|now|thanks|thank you|sir|alfred)\b)*$/iu
function renaming(said, folder, last = '') {
  const ask = undotted(String(said || '')).trim(), before = undotted(String(last || '')), bare = (s) => s.replace(/^["'`“‘(]+|["'`”’)]+$/g, '')
  if (!folder || ask.length > 240 || ask.includes('\n') || SECOND.test(ask)) return null
  // "Rename the file." "Which one, and what should the new name be?" "Budget.csv to costs.csv."
  const m = ONLY.exec(ask) || (MOVES.test(before) && !/\.\w{1,5}(?!\w)/.test(before) && ONLY.exec(`rename ${ask}`))
  if (!m) return null
  const from = bare(m[1]), to = bare(m[2]), there = /[\\/]/.test(from) ? [path.resolve(folder, from)].filter((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile()) : all(folder, from)
  if (there.length !== 1 || path.relative(folder, there[0]).startsWith('..') || /[\\/:*?"<>|]|^\.|\.\w{1,5}\s|\s(?:and|then|but|und|dann|aber)\s/i.test(to)) return null
  // A file that is to be of another kind afterwards has to be converted.
  const ext = path.extname(there[0]), name = path.parse(to).name + ext, file = path.join(path.dirname(there[0]), name)
  return path.extname(to).toLowerCase() === ext.toLowerCase() && !fs.existsSync(file) ? { from: path.relative(folder, there[0]).replaceAll('\\', '/'), to: name, file, old: there[0] } : null
}
// Whether it worked shows in the folder. Seen on a real PC: the model that was to say so went on with the old name, and spoke of a file that has to be restored.
function renamed(did) {
  try {
    const now = fs.statSync(did.file), old = fs.statSync(did.old, { throwIfNoEntry: false }), [was, is] = [did.old, did.file].map((f) => path.basename(f))
    if (!now.isFile()) return ''
    if (did.dir) return did.copy ? (old?.size === now.size ? `I put a copy of ${was} into the folder ${did.dir}.${is === was ? '' : ` It is called ${is}.`}` : '') : old ? '' : `${was} is now in the folder ${did.dir}${is === was ? '' : ` and is called ${is}`}.`
    return did.copy ? (old?.size === now.size ? `I made a copy of ${was}. It is called ${is}.` : '') : old ? '' : `${was} is now called ${is}.`
  } catch { return '' }
}
// A file that gets another name or place needs no program for that.
const unopened = (ask) => MOVES.test(undotted(String(ask || ''))) && !/(?<!\p{L})(?:open\p{L}*|show|view|look|see|start|launch|run|play|bring up|pull up|öffne\p{L}*|zeig\p{L}*|starte?)(?!\p{L})/iu.test(ask)
// A program that shows an Office file or a table locks it on Windows. Seen on a real PC: for "do the job in the file itself and save it under the same name" the deck was
// opened in PowerPoint first, and the change five steps later could not be saved any more (issue 413). Whoever asks to see the file gets it opened.
const LOCKS = /\.(?:ppt[xm]?|xls[xmb]?|doc[xm]?|csv|tsv|od[tsp])$/i
const CHANGES = /(?<!\p{L})(?:in the file itself|same (?:file ?)?name|in place|edit|change|modify|replace|update|fill|write|rewrite|add|insert|append|put|set|fix|repair|correct|delete|remove|save|convert|format|type|enter|copy|paste|highlight|sort|translate|apply|mark|clean|make|create|move|swap|reorder|shorten|redo|complete|finish|ändere?\p{L}*|ersetz\p{L}*|ergänz\p{L}*|schreib\p{L}*|trag\p{L}*|speicher\p{L}*|lösch\p{L}*|korrigier\p{L}*|cambia\p{L}*|añad\p{L}*|agrega\p{L}*|guarda\p{L}*|escrib\p{L}*|ajout\p{L}*|modifi\p{L}*|remplac\p{L}*|enregistr\p{L}*)(?!\p{L})/iu
// "Open it", "then show me the deck", "can you bring it up in Excel?". In "you can still open and read it in the edit view" a brief only says how the file works, and "open items" are not opened.
const FILED = String.raw`(?:it|them|this|that|(?:(?:the|my|our|this|that|a|an|both|finished|new|saved|updated|final|changed) ){1,3}(?:file|deck|slides?|presentation|powerpoint|workbook|spreadsheet|excel|sheet|table|csv|document|doc|word|report|result|copy|version)s?|(?:\S+ ){0,3}?\S+\.\w{3,4}|(?:\w+ ){0,4}?(?:in|with|on) (?:\w+ )?(?:excel|word|powerpoint|libreoffice|calc|impress|writer|numbers|pages|keynote|(?:my|the) (?:screen|desktop|pc|computer)))(?!\w)`
const TOLD = String.raw`(?:^|[.!?;,:\n(]\s*(?:[-*•]\s*|\d+[.)]\s*)?|\b(?:and|then|please|pls|also|just|now|finally|lastly|afterwards?|after that|when (?:you(?:'|’)?(?:re| are) )?(?:done|finished|ready)|once (?:it(?:'|’)?s |you(?:'|’)?(?:re| are) )?(?:done|finished|ready|saved)|(?<!\w )(?:can|could|would|will) (?:you|u)|(?:want|need|like) (?:you )?to|let me|let(?:'|’)?s|hey|ok(?:ay)?|hi)\s+)`
const OPENED = [
  new RegExp(TOLD + String.raw`(?:open(?: up)?|launch|bring up|pull up|start|show(?: me| us)?|let me see|view|display|preview|see|look at)\s+${FILED}`, 'iu'),
  new RegExp(TOLD + String.raw`(?:bring|pull) ${FILED} up\b`, 'iu'), /\bopen (?:it |them |the \w+ )?(?:for me|so (?:that )?i)\b/i, /^\W*(?:\w+\W+){0,3}?open\s+\S+\W*$/i, /\bopen\W*$/i,
  /(?<!\p{L})(?:öffne\p{L}*|zeig\p{L}*|mach\p{L}* \p{L}+ auf|abre|abrir|ábr\p{L}*|muéstra\p{L}*|ouvr\p{L}*|montre\p{L}*|apri\p{L}*|mostra\p{L}*)(?!\p{L})/iu,
  // "So I can edit it", "I want to change it myself": the person does the work and needs the program.
  /\b(?:so (?:that )?i (?:can|could)|let me|i(?:'|’)?ll|i will|i(?: would|(?:'|’)d)? (?:want|like|need) to|i(?: can| could|(?:'|’)m going to)) (?:\w+ ){0,2}?(?:edit|change|modify|work on|update|fill|write|add|type|finish|check|review|see|look)\b|\bmyself\b/i,
]
// The name of the file that stays closed, or nothing.
function closed(ask, name, folder) {
  const said = String(ask || ''), want = String(name || '').trim().replace(/^["'`“]+|["'`”]+$/g, '')
  if (!LOCKS.test(want) || !CHANGES.test(said) || OPENED.some((r) => r.test(said))) return ''
  const open = require('./open-thing.cjs'), at = open.place(want, folder, open.folders())
  return at?.kind === 'file' ? path.basename(at.at) : ''
}
module.exports = { place, there, all, every, undotted, alike, named, copyOf, movedFrom, renaming, renamed, unopened, closed }
