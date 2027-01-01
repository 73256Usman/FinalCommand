'use strict'
// "Make a copy of my budget and call it plan." "Add milk to my notes." People say a file without its ending, above all aloud. Seen on a real PC: the app
// opened budget.csv, the model told what stands in it, and no copy was made. For the notes it looked into the saved memories, and notes.txt stayed as it was.
// So the app finds the one file that such a small job is about. A copy or another name it makes by itself, and for a change it opens the file.
const fs = require('node:fs'), path = require('node:path'), { every, undotted, renamed } = require('./file-place.cjs')
const POLITE = /^(?:\W|\b(?:hey|hi|ok|okay|so|now|then|and|also|please|pls|alfred|sir|just|quickly|go ahead and|(?:can|could|will|would) you|you (?:can|may|could|should)|i(?:['’]d like| want| need) you to|(?:i|we)(?:['’]d like to| want to| need to| have to)|let['’]?s|help me(?: to)?)\b)*/i
const COPY = /^(?:(?:make|create|save|put|do|give me|get me|i (?:need|want)|i['’]d like)\s+(?:me\s+)?(?:a|an|one|another|one more)\s+(?:(?:second|new|extra|quick|exact|full)\s+)?(?:copy|duplicate|back-?up|back up)(?:\s+copy)?\s+(?:of|from)|copy|duplicate|clone|back ?up)\s+/i
const RENAME = /^(?:rename|change the (?:file ?)?name of)\s+/i, MOVE = /^move\s+/i, SAVE = /^save\s+/i
// What is put into a file, taken out of it or set in it, and the words before its name. "Add the rents in my budget" is a sum, "write an answer to my letter" a
// new text, and "check the spelling in my letter" changes nothing yet.
const IN = [
  [/^(?:add|append)\b(?!\s+(?:up|together)\b)/i, /(?<=\s)(?:(?:at|to) the (?:very )?(?:end|top|bottom|start|beginning) of|(?:on)?to|into|under)\s+/gi],
  [/^(?:add|append)\s+(?:a|an|another|one)\s/i, /(?<=\s)(?:in|on)\s+/gi],
  [/^(?:put|write|jot|enter|insert|include|log|(?:make a )?note (?:down|in|on|that|of))\b/i, /(?<=\s)(?:on|onto|in|into|under|(?:at|to) the (?:very )?(?:end|top|bottom|start|beginning) of)\s+/gi],
  [/^(?:remove|delete|erase|get rid of|drop|cross|strike|scratch)\b/i, /(?<=\s)(?:from|off|off of|out of|in|on)\s+/gi],
  [/^(?:take|check|tick)\b(?=.*\boff\b)/i, /(?<=\s)(?:from|off|off of|in|on)\s+/gi],
  [/^(?:change|replace|correct|fix|update|set|adjust|swap|raise|lower|increase|decrease|mark)\b/i, /(?<=\s)(?:in|on)\s+/gi],
  [/^(?:update|edit)\b(?=.*[:,]\s*\S)/i, /(?<=^\w+)\s+/gi],
]
// These only begin like a change. "Update me on my notes", "drop off the letter", "drop Kim a line", "change nothing in my notes", "cross-check the rent in my budget", "write out the numbers in my budget".
const SEEMS = /^(?:\w+\s+(?:(?:absolutely|really)\s+)?nothing\b|(?:update|correct|fix|set)\s+(?:me|us)\b|drop\s+(?:off\b|(?:\S+\s+){1,3}an?\s+(?:\S+\s+)?(?:line|note|message|mail|e-?mail|text|call|hint)\b)|cross[\s-]*(?:check|refer|examin|compar|match)|(?:write|set|put|lay)\s+(?:out|up|together|forward)\b|(?:change|replace|correct|fix|update|set|adjust|swap|raise|lower|increase|decrease|mark)\s+(?:in|on|of)\b|set\s+(?:an?|another|the)\s+(?:[\w-]+\s+){0,2}(?:reminder|alarm|timer)\b)/i
// "Write a summary of the numbers in my budget" and "write a quiz on my notes" want a text about it, and "write a short summary in my report" one in there.
const NEW = /^(?:write|jot(?:\s+down)?|put(?:\s+down)?)\s+(?:[\w-]+\s+){0,5}?(?:texts?|summar(?:y|ies)|poems?|haikus?|songs?|stor(?:y|ies)|essays?|articles?|posts?|speech|reviews?|comments?|opinions?|thoughts|quiz(?:zes)?|e-?mails?|messages?|repl(?:y|ies)|answers?|overviews?|descriptions?|explanations?|analys[ie]s|translations?|reports?)(?:\s+(of|about|on|for|from|with|over|regarding|explaining|describing|comparing|that|which)\b|\s*$)/i
// "Note down the dates in my letter", "put the numbers in my budget into words": what is written down stands there already, and it goes somewhere else.
const PUTS = /^(?:put|write|jot|enter|insert|include|log|(?:make a )?note)\b/i, HOLDS = /\b(?:the|all|any|every|each|these|those|which)\s+(?:[\w-]+\s+){0,2}(?:dates?|numbers?|names?|times?|prices?|deadlines?|points?|facts?|figures?|amounts?|tasks?|address(?:es)?|totals?|details?|steps?|words?|ideas?|questions?|appointments?|expenses?|changes?|mistakes?|errors?|things?)\s*$/i
const ELSEWHERE = /^\s*(?:in|into|on|onto|to)\s+(?:(?:the|my|our|your|a|an|one|this|that)\s+)?(?:new\s+)?(?:[\w-]+\s+)?(?:calendar|answer|chat|reply|e-?mail|message|words|tables?|chart|graph|spreadsheet|sheet|presentation|slides|poem|text|sentences?|list)\b/i
// "In my notes, change Thursday to Friday."
const AHEAD = /^(?:in|on|to|from)\s+/i, VERB = /^\W*(?:please\s+)?(?:add|append|put|write|jot|note|enter|insert|remove|delete|get rid of|cross|strike|take|change|replace|correct|fix|update|set|mark)\b/i
const OUT = /^(?:remove|delete|erase|get rid of|cross|strike|drop|scratch|take(?=.*\b(?:off|out|away)\b))\b/i
// What edit cannot put into a file, or what only asks about it.
const OTHER = /\b(?:charts?|graphs?|diagrams?|pictures?|photos?|images?|logos?|watermarks?|signatures?|page numbers?|a password (?:on|to)|what['’]?s|what (?:is|are|was|were|stands)|which|how (?:many|much|to))\b/i
// Such a copy is no second file of the same kind.
const KIND = /\b(?:pdf|word|docx?|excel|xlsx?|powerpoint|pptx?|html|markdown|clipboard|e-?mails?|chat|printer|paper|phone|cloud)\b/i
const TOOLING = /^(?:readme|license|changelog|package(?:-lock)?|tsconfig|requirements|manifest|claude|agents|desktop)\b|^[._~]/i
// A year, a date or a version in the name of a file is hardly ever said.
const LATEST = /^(?:\d{1,4}[\s_.-]+)+|(?:[\s_.-]*\(\d+\)|[\s_.-]+(?:\d{1,8}|v\d+|final|new|current|latest))+$/gi
const FOLLOWS = /^\s*(?:$|[.!?](?!\w)|[,;:)]|(?:and|or|but|to|as|into|in|on|at|from|for|about|with|without|that|so|then|please|now|again|today|tomorrow|too|also|because|before|after|if|when|by|under|called|named|instead|saying|first|sir|alfred|thanks?)\b)/i
const END = /^\W*(?:(?:please|pls|for me|now|right away|instead|sir|alfred|thanks|thank you)\b\W*)*$/i
const flat = (s) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
// A plural is easily lost on the way from the mouth into the text.
const same = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a + 's' === b || a === b + 's'))
// The one file that these words begin with, and what is said behind it. Null where there is none, or where it could be another one as well.
function meant(said, folder) {
  const lead = /^(?:(?:my|the|our|this|that|these|those)\s+)?(?:(?:file|document|spreadsheet|table)\s+(?:(?:called|named)\s+)?)?["'“‘]?/i.exec(said)[0], text = said.slice(lead.length)
  const files = every(folder).filter((f) => !TOOLING.test(path.basename(f))).map((file) => { const { name, ext } = path.parse(file); return { file, ext: ext.toLowerCase(), key: flat(name), core: flat(name.replace(LATEST, '')) } })
  const hits = []
  let all = '', bare = ''
  // Word by word: "to-do list" is todo-list.md, and "budget for 2027" is budget_2027.csv.
  for (const m of [...text.matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu)].slice(0, 10)) {
    const word = flat(m[0]), behind = text.slice(m.index + m[0].length)
    all += word
    if (!/^(?:for|of|from|the|in)$/.test(word)) bare += word
    for (const f of files) {
      const named = f.key === all && behind.toLowerCase().startsWith(f.ext) && !/^\w/.test(behind.slice(f.ext.length))
      const rest = (named ? behind.slice(f.ext.length) : behind).replace(/^["'”’]/, '').replace(/^\s+(?:file|document|spreadsheet|table|list)\b/i, '')
      const fits = named ? 3 : all.length < (lead ? 2 : 4) || !FOLLOWS.test(rest) ? 0 : same(f.key, all) || same(f.key, bare) ? 2 : f.core.length > 3 && (same(f.core, all) || same(f.core, bare)) ? 1 : 0
      if (fits) hits.push({ ...f, rest, fits, size: m.index, deep: f.file.includes('/') ? 1 : 0 })
    }
  }
  const [best, next] = hits.sort((a, b) => (b.fits === 3) - (a.fits === 3) || b.size - a.size || b.fits - a.fits || a.deep - b.deep)
  if (!best || (next && next.file !== best.file && ['fits', 'size', 'deep'].every((k) => next[k] === best[k])) || !fs.statSync(path.join(folder, best.file), { throwIfNoEntry: false })?.isFile()) return null
  // "My budget for next year", and there are budget.csv and budget_2027.csv: which one it is stays open. In a new folder there is none yet.
  const more = best.fits < 3 && /^\s+(?:(for|of)|from|in(?!\s+a\s+new\b))\b/i.exec(best.rest)
  if (more && files.some((f) => f.file !== best.file && f.key.includes(best.core || best.key) && !(more[1] && f.key === best.key))) return null
  return { file: best.file, rest: best.rest, named: best.fits === 3 }
}
const PLACE = /^\W*(?:(?:and|then)\s+(?:put|save|store|place)\s+(?:it|that|this|the copy)\s+)?(?:to|on|onto|into|in|inside)\s+(?:(?:the|my|our|a|an|another|this|that)\s+)?(?:[\w'’-]+\s+){0,2}?(?:desktop|documents|downloads|pictures|folder|directory|drive|usb|stick|onedrive|dropbox)\b/i
const CALLED = /^\W*(?:(?:and|then)\s+)*(?:(?:call|name|title)\s+(?:it|that|this|the (?:copy|new one|second one|duplicate))|called|named|titled|with the name|under the name)\s+/i, TO = /^\s*(?:to|as|into)\s+/i
// "Plan", "rent letter", "diary.txt". Whatever could be more than a name is left to the model.
const NAME = /^["'“‘]?([\p{L}\p{N}][\p{L}\p{N}_-]*(?:\s+(?!(?:and|then|but|or|so|because|if|when|since|which|that|before|after|unless|until|please|pls|now|right away|instead|sir|alfred|thanks?|for (?:me|us)|with|using|where|while|in|on|at|from|into|to|as|too|again|also)\b)[\p{L}\p{N}][\p{L}\p{N}_-]*){0,4})(\.\w{1,5})?["'”’]?(?=\s*(?:$|[.!?](?!\w)|[,;]|\b(?:and|then|but|please|pls|now|right away|instead|sir|alfred|thanks?|for me)\b))/iu
const ANY = /^["'“‘]?(?:the|my|our|your|a|an|another|this|that|it|its|his|her|their|some|something|someone|each|every|all|both)\b/i
// "Into the folder old", "to a new folder called taxes", "into the old folder". The desktop and other places outside of the project are left to the model.
const INTO = /^\W*(?:(?:and|then)\s+(?:put|save|store|place)\s+(?:it|that|this|the copy)\s+)?(?:to|into|in|inside)\s+(?:(?:the|a|my|our)\s+)?(?:new\s+)?(?:(folder|directory)\s+(?:(?:called|named)\s+)?|(?=(?:[\p{L}\p{N}_'’-]+\s+){1,3}(?:folder|directory)\b))/iu
const APART = /^(?:desktop|documents|downloads|pictures|music|videos|home|user|onedrive|dropbox|usb|cloud|drive|temp|trash|recycle ?bin|project|same|other|another|different|right|main|top|parent|current|new|an?|the|my|our|this|that)\b/i
// "The folder where I keep my letters" is no name of a new one.
const UNNAMED = /\b(?:with|without|where|when|that|this|which|who|whose|what|for|of|on|from|in|at|as|inside|next|beside|above|below|i|we|you|he|she|they|it|my|our|your|his|her|their|the|is|are|was|were|has|have|had)\b/i
// The one folder of this project with that name. Null where there are two, and '' where there is none.
function room(name, folder) {
  const dirs = new Set([...fs.readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[.~]|^node_modules$/i.test(d.name)).map((d) => d.name), ...every(folder).map((f) => path.posix.dirname(f.replaceAll('\\', '/'))).filter((d) => d !== '.')])
  const fit = [...dirs].filter((d) => flat(path.basename(d)) === flat(name))
  return fit.length === 1 ? fit[0] : fit.length ? null : ''
}
function into(rest, folder) {
  const lead = INTO.exec(rest), said = lead && rest.slice(lead[0].length)
  const m = lead && (lead[1] ? !ANY.test(said) && NAME.exec(said) : /^((?:[\p{L}\p{N}_'’-]+\s+){0,2}[\p{L}\p{N}_'’-]+)\s+(?:folder|directory)\b/iu.exec(said))
  if (!m || (lead[1] && m[2]) || APART.test(m[1])) return null
  const dir = room(m[1], folder)
  // "The old folder" that is not there could be any. "The folder old" is made.
  if (dir === null || (!dir && (!lead[1] || UNNAMED.test(m[1]) || m[1].split(/\s+/).length > 3 || fs.existsSync(path.join(folder, m[1]))))) return null
  return { dir: dir || m[1], rest: said.slice(m[0].length) }
}
// A second file with the same content, another name or another place. "only": nothing else was said before it. "rest": what is said behind it, and "all": nothing.
function whole(kind, at, only, folder, safe) {
  const { file, rest, named } = at, ext = path.extname(file), it = { kind, file, named, only, safe }, done = (more, x) => ({ ...it, ...x, rest: more, all: only && END.test(more) })
  const inside = kind !== 'rename' && into(rest, folder)
  if (inside) {
    const lead = CALLED.exec(inside.rest), plain = lead && called(inside.rest.slice(lead[0].length), ext)
    if (KIND.test(inside.rest) || (lead && plain === null)) return null
    return lead && !plain ? { ...it, place: true } : done(plain ? plain.rest : inside.rest, { dir: inside.dir, name: plain ? plain.name : path.basename(file) })
  }
  const place = kind !== 'rename' && PLACE.exec(rest)
  // "Into the folder old as a PDF" is no copy.
  if (place) return KIND.test(rest.slice(place[0].length)) ? null : { ...it, place: true }
  if (KIND.test(rest) || (kind === 'rename' && /\b(?:keep|cop(?:y|ies)|both|back-?up)\b/i.test(rest))) return null
  const strong = CALLED.exec(rest), lead = strong || TO.exec(rest), later = then(rest)
  // "Copy my budget." "Make a copy of my budget and set the gym to 35 in it." "Back up my budget and set the gym to 35."
  if (kind === 'copy' && (END.test(rest) || (!lead && (safe ? later.ask : /new|it/.test(later.in))))) return done(rest)
  if (!lead) return kind === 'copy' && !/^\s*(?:and|or|from|in|on)\b/i.test(rest) ? it : null
  const to = rest.slice(lead[0].length), plain = called(to, ext), dir = plain?.bare && /to/i.test(lead[0]) && !strong && kind !== 'rename' && room(plain.bare, folder)
  // "Copy the script to backup", and that is a folder here.
  if (dir) return done(plain.rest, { dir, name: path.basename(file) })
  if (kind === 'move' || dir === null) return null
  // "Copy my notes into the letter" is about the text of the notes.
  if (!plain) return plain === null || (!strong && kind === 'copy' && ANY.test(to)) ? null : it
  return done(plain.rest, { name: plain.name })
}
// "... and set the gym in December to 35 in it": behind a copy or a new name, the rest of the request is a change in a file. Seen on a real PC: the model did both
// in one script, for a column that is not there, and told that it had worked. "In": what it calls that file.
const THEN = /^(?:\s*[.,;!]+\s*(?:(?:and|then|also|after that|afterwards)\b[\s,]*)*|\s+(?:(?:and|then|also|after that|afterwards)\b[\s,]*)+)/i
const HERE = /\b(?:in|into|inside|to|on|onto|from|off|out of|of|under)\s+(?:(it|there)|(them)|(?:the|that|this) (?:copy|duplicate|(?:new|second) (?:one|file)))\b|\b(there)\b/i
const ALTERS = /^(?:add|append|insert|change|replace|correct|fix|update|set|mark|raise|lower|increase|decrease)\b/i
function then(rest) {
  const lead = THEN.exec(rest || ''), ask = lead ? rest.slice(lead[0].length).replace(POLITE, '') : '', plain = ask.replace(/^(?:in|on|to|from)\s+(?:it|there|the (?:copy|new one|new file))\b[\s,]*/i, ''), at = HERE.exec(ask)
  return (!VERB.test(plain) && !ALTERS.test(plain)) || SEEMS.test(plain) || NEW.exec(plain)?.[1] || OTHER.test(ask) || /\b(?:if|unless|when|except|instead)\b/i.test(ask) ? {} : { ask: plain, in: !at ? '' : at[1] || at[3] ? 'it' : at[2] ? 'them' : 'new' }
}
// Whoever makes a copy to be safe most likely goes on with the old file.
const SAFE = /\bback(?:ed)?[\s-]?up\b|(?:^|[\s_-])(?:old|archived?|original|previous|before)(?=$|[\s_.-])/i
// Gives the file for the rest, '' where it is not said which one, or undefined where that is no change in a file. "Ask": the words for it.
function next(it, folder, target) {
  const { ask, in: at } = it.only ? then(it.rest) : {}, file = () => {
    if (!ask || at === 'new' || (at && it.kind !== 'copy')) return ask && target
    // In a folder the copy is called like the old one, so "it" can be both. "My notes" are "them", and a copy of them is "it".
    if (at) return it.safe ? it.file : it.dir || at === 'them' || SAFE.test(it.name || '') ? '' : target
    const named = one(ask, folder, false)
    return named?.kind === 'change' ? named.file : ALTERS.test(ask) && !/\b(?:old|other|existing|original|it|them|both)\b/i.test(ask) ? '' : undefined
  }
  return { ask, file: file() }
}
// The new name in front of what is said: { name, rest }. Undefined where it is none, and null where it belongs to another kind of file.
function called(said, ext) {
  const m = !ANY.test(said) && NAME.exec(said)
  if (!m) return
  return m[2] && m[2].toLowerCase() !== ext.toLowerCase() ? null : { name: m[1] + ext, bare: !m[2] && m[1], rest: said.slice(m[0].length) }
}
function one(ask, folder, only) {
  const kind = COPY.test(ask) ? 'copy' : RENAME.test(ask) ? 'rename' : MOVE.test(ask) ? 'move' : SAVE.test(ask) ? 'save' : ''
  if (kind) {
    const at = meant(ask.replace({ copy: COPY, rename: RENAME, move: MOVE, save: SAVE }[kind], ''), folder)
    return at && (kind !== 'save' || /^\s*(?:as|under the name)\s/i.test(at.rest)) ? whole(kind === 'save' ? 'copy' : kind, at, only, folder, kind === 'copy' && SAFE.test(COPY.exec(ask)[0])) : null
  }
  // "Does": what is wanted without the name of the file, for app/still-about.cjs.
  const change = (at, say, by = '', rest = '') => (at && /\.(?:txt|md|csv|tsv|docx|xls[xm]|pptx)$/i.test(at.file) ? { kind: 'change', file: at.file, named: at.named, does: { say: say.trim(), by, rest } } : null)
  if (AHEAD.test(ask)) { const at = meant(ask.replace(AHEAD, ''), folder), does = at && at.rest.replace(/^\W*(?:please\s+)?/i, ''); return at && VERB.test(does) && !SEEMS.test(does) && (!/^from/i.test(ask) || OUT.test(does)) && !OTHER.test(does) ? change(at, does) : null }
  if (SEEMS.test(ask)) return null
  for (const [verb, before] of IN) if (verb.test(ask)) for (const m of ask.matchAll(before)) {
    const from = m.index + m[0].length, at = !OTHER.test(ask.slice(0, from)) && meant(ask.slice(from), folder)
    if (!at) continue
    const first = ask.slice(0, m.index), fresh = /^(?:in|on)\b/i.test(m[0]) && NEW.exec(first)
    return (fresh && (fresh[1] || /^on/i.test(m[0]))) || (PUTS.test(ask) && /^in\b/i.test(m[0]) && (ELSEWHERE.test(at.rest) || (HOLDS.test(first) && /^\W*(?:$|(?:and|then|for|so|please|now|sir|alfred)\b)/i.test(at.rest)))) ? null : change(at, first, m[0].trim() || 'in', at.rest)
  }
  return null
}
/** { kind: 'copy' | 'rename' | 'move' | 'change', file, name, dir, place, only, all, rest, named } for a small job on one file of the project, or null. "named":
 * with its ending. "dir": the folder of the project that it goes to. "place": one that only the model can find. */
function job(said, folder) {
  const ask = undotted(String(said || '')).trim()
  if (!folder || !ask || ask.length > 240 || ask.includes('\n')) return null
  const it = one(ask.replace(POLITE, ''), folder, true)
  if (it) return it
  // "We are out of milk. Add it to my shopping list."
  for (const m of ask.matchAll(/[.!;,]\s+/g)) {
    if (/\?|\b(?:how|if|when|whenever|unless|never|don['’]?t|not|before|after|until)\b/i.test(ask.slice(0, m.index))) return null
    const later = one(ask.slice(m.index + m[0].length).replace(POLITE, ''), folder, false)
    if (later) return later.does ? { ...later, does: { ...later.does, why: ask.slice(0, m.index) } } : later
  }
  return null
}
// "Add milk to it and send it to Kim": the change is not all of it.
const MORE = /\b(?:and|then|also)\s+(?:(?:then|also|please)\s+)*(?:add|append|put|write|insert|remove|delete|take|change|replace|correct|fix|update|set|mark|raise|lower|rename|copy|move|open|send|e-?mail|print|save|tell|show|read|make|create|give|call|tidy|sort)\b/i
// "Set the gym in December to 35." "In budget.csv, raise the rent by 50." An order to change what stands in a file, however that is named. "Which month changed the most?" is none.
const ORDER = /^(?:(?:in|on|to|from|at)\s+(?:(?!\b(?:which|what|how|did|does|do|has|have|is|was|were|are|when|why|who)\b)(?:[^.!?\n]|\.(?=\w))){1,60}?[\s,]+)?(?:please\s+)?(?:set|change|append|insert|update|correct|fix|remove|delete|erase|get rid of|put|enter|raise|lower|increase|decrease|mark|adjust|swap|cross|strike|take(?=.*\b(?:off|out)\b)|add(?!\s+up\b)(?!.*\btogether\b)(?!\s+(?:all\s+)?(?:the|these|those|my)\s+[\w-]+s\s+(?:in|of|from)\b))\b/i
// Issue 382: "No doubles in guests.csv please", "clean up guests.csv", "sort guests.csv by name". The model got the rows as JSON and wrote that JSON into the file.
// "Sort the months by rent" and "list the guests, no doubles" are answered in the chat.
const DOUBLES = String.raw`\b(?:doubles|duplicates?|dup(?:e|licate)s|(?:double|duplicated?|repeated)\s+(?:entr(?:y|ies)|rows?|lines?|names?|guests?|ones?|records?|items?))\b`, FILE = String.raw`(?:(?:the|my|our|this|that|all)\s+)*(?:\S+\.[ct]sv|(?:file|table|spreadsheet)\b)`
const TIDY = new RegExp(String.raw`^(?:de-?dup(?:e|licate)?\b|(?:clean|tidy)\s+(?:up\b(?!\s+(?:costs?|fees?|bills?|prices?|expenses?)\b)|(?:it|this|that)\b|${FILE})|(?:sort|alphabeti[sz]e|reorder)\s+(?:(?:the\s+)?[\w-]+\s+(?:in|of)\s+)?${FILE}|(?:trim|strip)\b.*\b(?:spaces?|blanks?|whitespace)\b|(?:kick|throw|toss|weed|filter|get|sort|clear)\b(?=.*\bout\b).*${DOUBLES}|(?:drop|strip|merge|combine)\s+(?:(?:all|any|the)\s+)*${DOUBLES}|(?:make sure|ensure|see to it)\b(?!.*\b(?:count|add|sum|list|show|tell|see|find|know)\b).*\b(?:no|any|without)\s.*${DOUBLES})`, 'i')
// This is only said as a wish, so it counts where nothing is asked beside it.
const WISH = new RegExp(String.raw`^(?:(?:no|without)(?:\s+(?:more|any))?\s+${DOUBLES}.*\b(?:in|on|from)\s|\S+\.[ct]sv\s+(?:with\s+no|without|no)\s.*${DOUBLES}|(?:i|we|there|the|my|our|this|\S+\.[ct]sv)\s.*\b(?:do(?:n['’]?t| not) want|want no|(?:should|must)(?:n['’]?t| not| (?:have|be|contain) no))\b.*${DOUBLES})`, 'i')
const ASKING = /^(?:what|which|who|whose|how|when|where|why|is|are|was|were|does|do|did|has|have|list|show|tell|give|count|name|read|say|find|sum|total|compare|explain|answer|check|describe|calculate|summari[sz]e)\b/i
function alters(ask) {
  const all = String(ask || '').split(/[.!;,]\s+|\b(?:and|then|also)\s+/i), bare = all.map((x) => x.trim().replace(POLITE, ''))
  if (bare.some((x, n) => ORDER.test(x) || TIDY.test(x.slice(0, 300)) || (n < all.length - 1 && ORDER.test(`${x}, ${all[n + 1]}`)))) return true
  return !/\?/.test(ask) && !bare.some((x) => ASKING.test(x)) && bare.some((x) => WISH.test(x.slice(0, 300)))
}
// What touches many lines at once is no work for edit.
const MANY = /\b(?:every(?:thing)?|each|all|rows|columns?|totals?|sums?|averages?|percent|formulas?|sort\w*)\b|%/i
const text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
// Where the new name is taken, the app asks by itself. Seen on a real PC: the model asked, and replaced the text of the other file in the same step.
const taken = (name, dir) => `There is a file called ${name}${dir ? ` in the folder ${dir}` : ''} already. Shall I replace it, or would you like another name?`
const TAKEN = /^There is a file called (.+?)(?: in the folder .+?)? already\. Shall I replace it, or would you like another name\?/
const YES = /^(?:\W|\b(?:yes|yeah|yep|sure|ok|okay|of course|please|pls|go ahead|do (?:it|that|so)|just|and|then|now|sir|alfred|(?:you )?(?:can|may)|replace|overwrite|it|that|this|the (?:old|other|existing) (?:one|file)|thanks|thank you)\b)+$/i, AGREES = /\b(?:yes|yeah|yep|sure|ok|okay|of course|go ahead|do (?:it|that|so)|replace|overwrite)\b/i
// "Leave it", "never mind": the app asked, so it also understands a no. "Keep both" is how Windows calls the next free number.
const NO = /^(?:\W|\b(?:no|nope|nah|never ?mind|leave|keep|(?:it|them|that|both|everything|the (?:old|other|existing) (?:one|file)|(?:both|the) files)(?: (?:as (?:it is|they are)|alone|be))?|don['’]?t|do (?:it|that)|do nothing|not|cancel|stop|forget|about|replace|overwrite|nothing|neither|just|then|please|pls|thanks|thank you|sir|alfred)\b)+$/i, REFUSES = /\b(?:no|nope|nah|never ?mind|leave|don['’]?t|do nothing|not|cancel|stop|forget|nothing|neither)\b/i, BOTH = /\bkeep (?:them |the )?both\b/i
// "Delete the old one first" is no name either.
const NONE = /\b(?:leave|never|mind|cancel|stop|forget|nothing|none|neither|keep|don['’]?t|wait|skip|abort|delete|remove|thanks?|thank|first|later|what|why|which|who|how|when|where)\b/i
const OTHERWISE = /^(?:\W|\b(?:no|nope|yes|ok|okay|sure|please|then|just|so|rather|instead|better|sir|alfred|another name|a different name|(?:i(?:['’]d like|['’]d prefer| want| would like| would prefer)|let['’]?s|how about|what about|maybe|make|use|take|try|do)|(?:call|name|rename|title) (?:it|that|this)|(?:to|as|the name))\b)*/i
// Where the new file lies, seen from the project.
const home = (it) => it.dir ?? path.dirname(it.file)
/** "Yes, please." behind that question means this very file. { ask, before } is what app/wish.cjs keeps of the requests. */
function agreed({ ask, before } = {}, folder, file) {
  const was = AGREES.test(ask || '') && YES.test(ask) && job(String(before || '').split('\n').at(-1), folder)
  return !!was?.name && path.resolve(folder, home(was), was.name).toLowerCase() === path.resolve(folder, file).toLowerCase()
}
// "budget copy.csv", "budget copy 2.csv": the first of them that is free.
function free(dir, name, ext, n = 1) {
  for (; ; n++) { const file = `${name}${n > 1 ? ' ' + n : ''}${ext}`; if (!fs.existsSync(path.join(dir, file))) return file }
}
/** The first step for such a request, as app/truth.cjs hands it on, or null. "say": the app answers this by itself, and no file is touched. "lines": something in
 * the file is to be changed, so a table is shown as it stands there. */
function start(ask, before, folder, tools) {
  const shell = ['pwsh', 'bash'].find((t) => tools.has(t))
  if (!shell || !tools.has('read') || !folder) return null
  // "There is a file called costs.csv already. Shall I replace it ...?" "Yes, please." "Call it costs 2."
  const last = before.findLastIndex((m) => m.role === 'assistant' && text(m).trim()), held = last >= 0 && TAKEN.exec(text(before[last]))
  const first = held && before.slice(0, last).findLast((m) => m.role === 'user' && !/^\s*</.test(text(m))), was = first && job(require('./places.cjs').typed(text(first)), folder), said = undotted(String(ask || '')).trim()
  let it, over = false
  if (was && was.kind !== 'change' && said.length <= 120) {
    if (NO.test(said) && REFUSES.test(said)) return { say: 'All right. Both files stay as they are.' }
    const bare = said.replace(/(?:\W*\b(?:please|pls|thanks|thank you|sir|alfred)\b)+\W*$/i, ''), lead = OTHERWISE.exec(bare)[0], other = !NONE.test(bare) && called(bare.slice(lead.length), path.extname(was.file))
    // What else the first request wanted is still to be done.
    const as = (name) => ({ ...was, name, all: END.test(was.rest || '') })
    if (AGREES.test(said) && YES.test(said)) it = as(held[1]), over = true
    else if (NO.test(said) && BOTH.test(said)) it = as(free(path.join(folder, home(was)), path.parse(held[1]).name, path.extname(held[1]), 2))
    // "Costs.": it is only written like the beginning of a sentence.
    else if (other && END.test(other.rest)) it = as(/^$|[.!?]\s*$/.test(lead) && /^\p{Ll}/u.test(path.basename(was.file)) ? other.name[0].toLowerCase() + other.name.slice(1) : other.name)
  }
  // "Take the heater off and put it on my list.": the heater stands in the file that the talk is about.
  const { onward, plainly } = require('./still-about.cjs'), on = it || (before.length && / (?:and|then) /i.test(ask) ? onward(ask, before, folder) : undefined)
  it ||= on?.apart ? on : job(ask, folder) || (on === undefined ? onward(ask, before, folder) : on)
  // What was named with its ending goes the way it always went, unless one step is all of it, or a change behind that step.
  if (!it || (it.named && !it.all && !it.rest)) return null
  const { kind, file, all, place } = it, source = path.join(folder, file), ext = path.extname(file), here = `${file} in this project is meant`
  const known = (f) => before.filter((m) => m.role === 'tool' || m.tool_calls).some((m) => (text(m) + JSON.stringify(m.tool_calls || '')).includes(path.basename(f)))
  // "At": its text stands there now.
  const short = (f, at = f) => (/\.(?:txt|md|csv|tsv)$/i.test(f) && fs.statSync(path.join(folder, at), { throwIfNoEntry: false })?.size <= 24000 && !known(f) ? f : undefined)
  const saved = /\b(?:notes?|memor\w+)\b/i.test(ask) ? ', which is a file and none of the saved memories' : '', ONLY = 'When the change has worked, say in one short sentence what has changed, and not before that.'
  const wants = (said, { tells, later } = {}) => `${MANY.test(said) ? 'Leave' : 'Make the change with edit, once the file has been read, and leave'} everything else in it as it is.${later ? ` Then do what else the request wants: ${later}.` : MORE.test(said) && !tells ? ' Then do what else the request wants.' : ''} ${ONLY}`
  // What was read before the last change is not what stands there now, so a file that nobody has named is opened once more.
  // Seen with the model of the setup: "Take the heater off." took the place of the line about the heater. So the model hears that something is to go. "On": for the tools.
  const goes = it.on && `The request goes on with the last one, which was "${it.on.replaceAll('"', "'")}", so ${file} in this project is meant`
  if (kind === 'change') {
    if (!tools.has('edit')) return null
    if (!it.on) it = { ...it, ...plainly(it, folder) }
    return { act: true, tool: 'read', open: it.on ? file : short(file), lines: true, ...watched(file, folder), on: (it.on || it.lines || it.adds) && { file, wish: it.on, lines: it.lines, whole: it.whole, adds: it.adds }, wish: it.full || ask, note: `${goes || here}${saved}. ${it.tells || `The request wants something in it ${it.out ? 'taken out' : 'changed'}. `}${wants(ask, it)}` }
  }
  let { name } = it
  // A copy without a name of its own is called like the file, with the first number that is free.
  if (kind === 'copy' && !name && !place && (all || it.rest !== undefined)) name = free(path.join(folder, home(it)), path.parse(file).name + ' copy', ext)
  const pw = shell === 'pwsh', q = (s) => (pw ? `'${s.replace(/['‘’‚‛]/g, '$&$&')}'` : `'${s.replaceAll("'", "'\\''")}'`), target = name && path.join(folder, home(it), name), near = target && path.relative(folder, target).replaceAll('\\', '/')
  const other = target && target.toLowerCase() !== source.toLowerCase(), { ask: later, file: more } = other && !all && tools.has('edit') ? next(it, folder, near) : {}
  if (it.named && !all && !more) return null
  if (other && !over && fs.existsSync(target)) return { say: taken(name, it.dir) }
  // The folder that was named is made with the first file in it.
  const make = it.dir && !fs.existsSync(path.join(folder, it.dir)) ? (pw ? `New-Item -ItemType Directory ${q(it.dir)} | Out-Null; ` : `mkdir -p ${q(it.dir)} && `) : ''
  const by = pw ? { copy: 'Copy-Item -LiteralPath', rename: over ? 'Move-Item -LiteralPath' : 'Rename-Item -LiteralPath', move: 'Move-Item -LiteralPath' }[kind] : `${kind === 'copy' ? 'cp' : 'mv'} -${over ? 'f' : 'n'}`
  const command = other && `${make}${by} ${q(file)} ${kind === 'rename' && pw && !over ? `-NewName ${q(name)}` : q(near)}${pw && over ? ' -Force' : ''}`
  const page = command && { tool: shell, input: { description: `${{ copy: 'Copy', rename: 'Rename', move: 'Move' }[kind]} ${file} to ${it.dir ? near : name}`, command } }
  // Nothing else is asked, so the app takes this step by itself, and tells it when the folder shows that it has worked.
  const did = { from: file, to: name, file: target, old: source, copy: kind === 'copy', dir: it.dir }
  if (all && command) return { act: true, tool: shell, page: { ...page, did } }
  const wish = { copy: 'The request wants a second file with the same content', rename: 'The file itself is to get another name', move: 'The file itself is to go to another place' }[kind]
  // Behind that step the rest is a change in a file, and the app goes on with it (goesOn).
  const rest = more !== undefined && { page, then: { did, open: more && short(more, more === near ? file : more), file: more, folder, own: command, wish: later, note: `The first part of the request is done already: ${{ copy: `${near} is there now, a copy of ${file}`, rename: `${file} is called ${near} now`, move: `${file} is ${near} now` }[kind]}${saved}. ${more ? `The rest of it wants something in ${more} changed. ${wants(later)}` : `Now do the rest of it. Read a file before you change something in it, and leave everything else in it as it is. ${ONLY}`}` } }
  return { act: true, tool: shell, ...rest, note: `${here}. ${wish}, so nothing has to be opened for that. Do it with ${shell}${command ? `: ${command}. Then do the rest of the request.` : ` and ${by} ${q(file)}, ${place ? 'to the place that the request names' : `with the name that fits the request and ${ext} at its end`}.`}` }
}
/** The step for the first part is over. When the folder shows that it has worked, the app says so and opens the file for the rest, and the model does only that.
 * "Next": no other step has come in between. */
function goesOn({ then, ...truth }, next = true) {
  const { file, folder, own, wish } = then, told = renamed(then.did).replace('. It is called ', ', and it is called '), open = next && then.open
  if (!told) return truth
  return { act: true, tool: 'read', open, tell: open && told, lines: true, ...(file && { ...watched(file, folder), own, wish }), note: `${then.note} ${open ? 'The person knows already that the first part is done.' : 'In the end say in one sentence what was done in both parts.'}` }
}
// Seen on a real PC: "The heater note has been removed from your notes", and the model had only read them, 2 times in 12. Whatever an answer says, the file itself shows
// whether something in it has changed. Gives back its name as long as nothing has, or an empty string.
const state = (file) => { const s = fs.statSync(file, { throwIfNoEntry: false }); return s ? `${s.mtimeMs} ${s.size}` : '' }
const watched = (file, folder) => { const at = path.join(folder, file); return { file, at, was: state(at) } }
function kept(truth, messages, folder) {
  if (!truth?.was || state(truth.at) !== truth.was) return ''
  // The change may stand in another file. "Own": the copy or the new name, which the app has made before, is not it.
  const { worked } = require('./asked-enough.cjs'), list = require('./claims.cjs').steps(messages)?.list || []
  return list.some((s) => !/^(?:todo_write|more_tools|ask_user_question|memory_\w+)$/.test(s.name) && !(truth.own && s.args.includes(JSON.stringify(truth.own).slice(1, -1))) && worked(s, folder)) ? '' : truth.file
}
// What a model hears that only said it, see resume() in app/final-check.cjs. Measured: asked in friendly words it wrote such a sentence again, and ended with it in up to 46 of
// 100 tries, so it has to call a tool then. Nothing where the request names a thing that is not in the file, or adds one that stands there: another line would be lost.
const ADDS = /^(?:add|append|put|write|jot|note|enter|insert|include|log|make)\b/i, PLAIN = /^(?:the|and|for|from|off|out|into|onto|under|with|that|this|these|those|its|his|her|our|your|their|then|now|new|old|please|thanks?|you|sir|alfred|hey|can|could|would|will|about|again|too|also|more|some|any|instead|lines?|rows?|entry|entries|items?|notes?|lists?|files?|documents?|tables?|sheets?|columns?|things?|parts?|words?|text|first|second|third|last|next|top|bottom|end|start|beginning|ones?|all|both|every(?:thing)?|each|add|append|put|write|jot|enter|insert|include|log|make|remove|delete|erase|drop|cross|strike|scratch|take|check|tick|change|replace|correct|fix|update|set|adjust|swap|raise|lower|increase|decrease|mark|edit)$/
function again(truth, messages) {
  const list = (s) => String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], stem = (w) => w.replace(/(?<=...)s$/, '').slice(0, 5), own = new Set(list(path.parse(truth.file).name).map(stem))
  const seen = (require('./claims.cjs').steps(messages)?.list || []).filter((s) => s.look && s.ok).map((s) => s.said).join('\n'), there = new Set(list(seen).map(stem)), said = truth.wish.replace(POLITE, '')
  const named = list(said).filter((w) => (w.length > 2 || /\d/.test(w)) && !PLAIN.test(w) && !own.has(stem(w))), found = named.filter((w) => there.has(stem(w)))
  // "Set it to 35": what "it" is stood in the talk before, and the new value cannot be in the file yet. Seen on a real PC: then nobody asked for the step once more.
  const talked = /^\w+ (?:it|that|this|them)(?: \w+)? (?:to|by)\b/i.test(said)
  if (seen && named.length && !talked && (ADDS.test(said) ? found.length === named.length : !found.length)) return ''
  return `Your answer was not shown, because the request is not done yet: no step has written to ${truth.file}. Make that change now with ${MANY.test(truth.wish) ? 'a tool call' : 'edit'}, and leave everything else in it as it is.`
}
// Seen on a real PC: to give notes.txt another name, the model deleted it in a script before it had read it, and diary.txt stayed empty. Nobody who wants a file
// copied, renamed or moved wants its text deleted. Gives back what to say about such a command or script, or an empty string.
const DELETES = /(?<![\w.-])(?:remove-item|ri|rm|del|erase|clear-content|clc)(?![\w.-])/i, UNLINKS = /\bos\.(?:remove|unlink)\s*\(|\.unlink\s*\(|\brmtree\s*\(/
function spare(ask, folder, code, script) {
  const steps = script ? (UNLINKS.test(code) ? [code] : []) : String(code || '').split(/[;\n|]|&&/).filter((x) => DELETES.test(x))
  const it = steps.length && !/\b(?:delet\w*|remov\w*|eras\w*|get rid|clean|clear)\b/i.test(ask) && job(ask, folder), name = it && it.kind !== 'change' && path.basename(it.file)
  if (!name || !steps.some((x) => x.toLowerCase().includes(name.toLowerCase()))) return ''
  // Its text is in another file already, so nothing gets lost.
  const text = fs.readFileSync(path.join(folder, it.file))
  const dir = path.dirname(it.file), near = fs.readdirSync(path.join(folder, dir)).map((f) => path.posix.join(dir.replaceAll('\\', '/'), f))
  if (it.kind !== 'copy' && text.length && [...near, ...every(folder)].some((f) => { try { return f !== it.file && fs.statSync(path.join(folder, f)).size === text.length && fs.readFileSync(path.join(folder, f)).equals(text) } catch { return false } })) return ''
  const [wish, by] = { copy: ['a second file with the same content as', 'Copy-Item'], rename: ['another name for', 'Rename-Item'], move: ['another place for', 'Move-Item'] }[it.kind]
  return `The request wants ${wish} ${it.file}, and this would delete it with all that is in it. Nothing was done. Use pwsh with ${by} -LiteralPath '${it.file.replace(/['‘’‚‛]/g, '$&$&')}', which keeps its content.`
}
// Also seen there: "Add milk to my notes." stood in the notes just as it was said, and a new number in the budget was saved as a memory as well. Gives back what to
// say about such a step, or an empty string. "On": the file of the last request, where this one goes on with it, and the lines in it that are to go. When such an edit was
// turned down, the model wrote the whole file anew, with the same words in it.
function strays(ask, folder, tool, { old_string: old, new_string: now } = {}, on) {
  const about = () => job(ask, folder) || on
  if (tool === 'memory_save') {
    const it = !/\b(?:remember|remind|memori[sz]e|memory|memories)\b/i.test(ask) && about()
    return it ? `The request is about ${it.file}, a file in this project. Nobody asked for a memory, so nothing was saved. If a part of the request is still open, do it in the file. If not, say what was done.` : ''
  }
  const it = /^(?:edit|write)$/.test(tool) && now && about(), said = undotted(String(ask || '')).trim(), rows = (s) => String(s || '').split('\n').map(flat)
  // "And bread too." became "Bread too." there as well.
  const { bare, rid, parts, STARTS } = require('./still-about.cjs'), entry = rid(bare(said)), wishes = it && [said, `${entry} too`, `${entry} as well`, ...[said.replace(POLITE, ''), bare(said), ...parts(bare(said).replace(POLITE, '')), ...(it.does ? [it.does.say, `${it.does.say} ${it.does.by}`] : []), then(it.rest).ask || ''].filter((s) => STARTS.test(s))].map((s) => flat(s.replace(/(?:\W*\b(?:please|pls|thanks|thank you|sir|alfred)\b)+\W*$/i, ''))).filter((s) => s.length > 4)
  const had = rows(old), copied = wishes && String(now).split('\n').find((l) => wishes.includes(flat(l)) && !had.includes(flat(l)))
  // Seen with the model of the setup: told only that these words are no entry, it sent the same edit again.
  return copied ? `Nothing was changed. "${copied.trim()}" is what the person has said to you, and no text for the file. ${on?.lines ? `${on.whole ? 'Delete' : 'What is to go stands in'} ${on.lines[1] ? 'these lines' : 'this line'}: ${on.lines.map((l) => `"${l}"`).join(' and ')}.` : 'What is to go is deleted.'} ${on?.adds ? `What is to be added is only this: ${on.adds.join(', and ')}. Write it` : 'Of what is new only the entry itself is written,'} like the others in this file.` : ''
}
// Seen on a real PC: to take "Buy a new filter for the heater." off the notes, the model empties that line, alone or in the middle of an edit over all three lines, and an
// empty line stayed there, 11 times in 155. In a table that is a broken row. Where an edit takes out whole lines of a list or a table, their line break goes with them, and
// the sign of the list in front of them. Around a paragraph there are two empty lines, and one of them is enough. Not where the request speaks of an empty line.
const SIGN = /^[ \t]*(?:(?:[-*+•]|\d+[.)])[ \t]+)?(?:\[[ xX]?\][ \t]*)?$/
function wholeLines(call, folder, ask) {
  if (call?.function?.name !== 'edit' || /\b(?:empty|blank|gap|space)\b/i.test(ask || '')) return
  let a
  try { a = JSON.parse(call.function.arguments) } catch { return }
  if (typeof a?.file_path !== 'string' || typeof a.old_string !== 'string' || typeof a.new_string !== 'string' || a.replace_all || !/\.(?:txt|md|csv|tsv)$/i.test(a.file_path)) return
  const at = path.resolve(folder || '.', a.file_path), size = fs.statSync(at, { throwIfNoEntry: false })?.size
  if (!(size <= 2e6)) return
  // The tool reads it without the mark of the file and without the line ends of Windows.
  const lf = (s) => s.replace(/\r\n/g, '\n'), all = lf(fs.readFileSync(at, 'utf8').replace(/^\ufeff/, '')), old = lf(a.old_string), spot = all.indexOf(old), end = spot + old.length
  if (spot < 0 || all.indexOf(old, spot + 1) >= 0) return
  // The lines that the edit leaves as they are, in front and at the end. In the place of the others it has nothing, or only empty lines.
  const was = old.split('\n'), now = lf(a.new_string).split('\n'), most = Math.min(was.length, now.length)
  let i = 0, j = 0
  while (i < most && was[i] === now[i]) i++
  while (j < most - i && was.at(-1 - j) === now.at(-1 - j)) j++
  const gone = was.slice(i, was.length - j).join('\n')
  if (!gone.trim() || !now.slice(i, now.length - j).every((l) => SIGN.test(l))) return
  let from = spot + was.slice(0, i).join('\n').length + (i ? 1 : 0), to = from + gone.length
  const head = all.lastIndexOf('\n', from - 1) + 1
  if (from && SIGN.test(all.slice(head, from))) from = head
  while (/[ \t]/.test(all[to] || '')) to++
  if ((from && all[from - 1] !== '\n') || !(to === all.length || all[to] === '\n')) return
  all[to] === '\n' ? to++ : from && from--
  const before = all.slice(0, from), alone = !before || /\n[ \t]*\n$/.test(before)
  if (alone && all[to] === '\n') to++
  else if (to === all.length && /\n\n$/.test(before)) from--
  const first = Math.min(from, spot), last = Math.max(to, end), left = all.slice(first, from) + all.slice(to, last)
  if (all.slice(first, spot) + a.new_string + all.slice(end, last) !== left) call.function.arguments = JSON.stringify({ ...a, old_string: all.slice(first, last), new_string: left })
}
module.exports = { WORDS: { POLITE, SEEMS, OTHER, NEW, HERE, TOOLING }, meant, job, start, goesOn, kept, again, alters, spare, strays, wholeLines, agreed }
