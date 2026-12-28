'use strict'
// "Please never change anything in there." A rule like this stands at the top of a long request and is forgotten
// two hundred steps later. The app remembers it and refuses the change, whichever tool tries it.
const fs = require('node:fs')
const path = require('node:path')
const VERB = '(?:chang|touch|modif|edit|alter|overwrit|delet|remov|writ|sav|renam|mov|rework|tamper)\\w*'
// "The totals do not change" and "I can't save it" tell of a fault. "Do not" is only a ban where it is said to the app:
// at the start, after "please", or after a few words about when and where, such as "for this task" or "in the folder raw".
const PLACE = `(?:(?:for|in|at|on|during|under|within|from)\\s+(?:now\\s+on|(?:(?:the|this|that|any|all|my|our)\\s+)?(?:(?:folder|file|directory)\\s+)?[\\w./\\\\-]+(?:\\s+(?:folder|file|directory))?)|(?:when|while|once|after)\\s+(?:you(?:['’]re)?(?:\\s+(?!(?:the|my|our|its|an?)\\b)[\\w'’-]+){0,3}|done|finished|working))`
const LEAD = `(?:please|kindly|also|just|so|then|well|ok|okay|again|absolutely|important|now|still|here|there|hey|hi|hello|note|remember|really|simply|first|finally|meanwhile|always|this time|step \\d+|${PLACE})\\s+`
const BAN = new RegExp(`(?:\\b(?:never(?!\\s+${VERB}(?<=s)\\b)|must not|mustn['’]?t|should not|shouldn['’]?t|may not|without|not to|nobody may|no one may|you can(?:no|['’])t|(?:do not|don['’]?t)(?=\\s+want\\b))|(?:do not|don['’]?t)(?<=(?:^\\W*(?:[\\w-]*[./\\\\][\\w./\\\\-]*\\s+)?|[;!?(>–—]\\s*|[.,:)-]\\s+["'“‘\`]?|\\b(?:and|but|or|please|you|to|said)\\s+)(?:${LEAD}){0,3}(?:do not|don['’]?t)))\\s+(?!forget\\b)(?:(?!${VERB}\\b)[\\w'’]+\\s+){0,3}?${VERB}\\b`, 'i')
const KEEP = /\b(?:stay|stays|remain|remains|leave|keep|kept|left)\b(?:[^.!?\n]|\.(?=\w)){0,60}\b(?:as (?:it|they) (?:is|are)|exactly as|unchanged|untouched|alone|intact|unmodified)\b|(?<!\b(?:says?|said|opens?|opened|shows?|became|error|message)\b[^.!?\n]{0,30})\bread[- ]only\b|\bhands off\b/i
// "Except", "only the first line" or "without asking" are finer than a whole folder. Then it stays with the model.
const FINER = /\b(?:except|unless|other than|apart from|but (?:you(?!\s+(?:(?:must|may|should|can)\s*not|(?:must\s+)?never|mustn|shouldn|can['’]t)\b)|do(?!\s+not\b)|only|the)|only (?:chang|edit|modif|touch)\w*|overwrit\w* .{0,120}\b(?:add|append|put|write)\b.{0,60}\bat the (?:end|bottom|top)|anything else|more than|without (?:asking|telling|my)|until|before you|by hand|if|the (?:name|title|format|layout|style|order|wording|meaning|structure|columns?|header)s? (?:of|in))\b/i
// "Do not save the password in notes.txt" is about the password.
const WHOLE = 'files?|originals?|folders?|contents?|sources?|things?|documents?|papers?|material|inputs?|data'
const THING = new RegExp(`\\b${VERB}\\s+(?:the|any|my|our|your|its|their|a|an|this|that)\\s+(?!(?:${WHOLE})\\b)[\\w'’-]+\\s+(?:[\\w'’-]+\\s+)?(?:in|into|to|of|from|on|inside)\\b|\\b(?:twice|again|more than once)\\b|\\b(?:should|must)(?: not|n['’]?t)\\s+(?:change|move)\\s+(?:when|while)\\b`, 'i')
// The same with the part in front: "the buttons in index.html should not move around" tells how they behave. A part that moves is about
// the layout. A part that changes "by itself" or "when I click" is a fault. "The numbers in report.md must not change" alone stays a rule.
const BEHAVES = new RegExp(`\\b(?:the|my|our|your|these|those|this|that)\\s+(?:[\\w'’-]+\\s+){0,3}(?!(?:${WHOLE}|text|ones?)\\b)[\\w'’-]+\\s+(?:(?:in|of|on|inside|from|at)\\s+(?:(?:the|my|our|your|this|that)\\s+)?(?:file\\s+)?\\S+\\s+)?(?:must not|mustn['’]?t|should not|shouldn['’]?t|may not|(?:(?:should|must|may|can|will)\\s+)?never)\\s+(?:move(?=\\W*$|\\s*[,;:]|\\s+(?:around|about|any ?more|any longer|again|at|by|on|when|while|whenever|if|after|before|during|every|each|all the time|all over|up|down|away|back|so|that much|this much|like|as|randomly|constantly|suddenly|unexpectedly|automatically|in|between|from|to|with|until|unless|its|their|a lot|a bit|much|too|either|here|there|then|just|across|over|under|outside|inside|sideways|left|right)\\b)|change\\s+(?:(?:in|at|on)\\s+\\S+\\s+)?(?:by (?:it|them)sel(?:f|ves)|on (?:its|their) own|every|each|when|while|whenever|after|as soon as|randomly|constantly|suddenly|unexpectedly|automatically|all the time|so (?:much|often)|that much|this much|like (?:that|this)|colou?rs?|positions?|sizes?|shape|places?|order|width|height|its|their|with every|between)\\b)`, 'i')
const THERE = /\b(?:in (?:there|it|them|this folder|that folder|those files)|(?:chang|touch|modif|edit|alter|overwrit|delet|remov)\w* (?:it|them|those|these|any of (?:it|them|those)|(?:any|the) files(?: in (?:there|it))?|the (?:originals?|sources?|folder))\b|leave (?:it|them|those)|keep (?:it|them|those)|(?:it|they|which|that|this folder|that folder|these files|those files|the originals?) (?:must |should |has to |have to |needs? to )?(?:stays?|remains?|is read|are read))/i
const FREED = new RegExp(`\\b(?:you (?:can|may)|go ahead|it['’]?s (?:ok|okay|fine|alright)|feel free|allowed)\\b[^.!?\\n]{0,60}\\b${VERB}`, 'i')
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const there = (f) => { try { return fs.statSync(f) } catch { return null } }
const inside = (file, top) => { const r = path.relative(top, file); return !r || (!r.startsWith('..') && !path.isAbsolute(r)) }

// "Leave the tests as they are" names no file. These words mean every file of that kind that is there now, and its copies.
const KINDS = [
  ['tests', /\b(?:tests|test (?:files?|suites?|scripts?)|specs)\b(?!['’])/i, (f) => /(?:^|\/)(?:tests?|__tests__|specs?)\/|(?:^|\/)test_[^/]+$|[._-](?:test|spec)s?\.\w+$/i.test(f)],
  ['pictures', /\b(?:photos|pictures|images|screenshots|scans)\b(?!['’])/i, (f) => /\.(?:png|jpe?g|webp|gif|bmp|tiff?|heic)$/i.test(f)],
  ['PDF files', /\bpdfs\b|\bpdf files\b/i, (f) => /\.pdf$/i.test(f)],
  ['spreadsheets', /\b(?:spreadsheets|workbooks|(?:excel|csv) files)\b/i, (f) => /\.(?:xlsx?|xlsm|csv|tsv)$/i.test(f)],
  ['settings files', /\b(?:config(?:uration)?|settings) files\b/i, (f) => /\.(?:ini|toml|ya?ml|env|cfg|conf|config)$|(?:^|\/)\.env[^/]*$|\bconfig\.\w+$/i.test(f)],
]
function ofKind(part, folder) {
  const kinds = KINDS.filter(([, word]) => word.test(part))
  if (!kinds.length) return []
  const all = [], open = [folder]
  while (open.length && all.length < 4000) {
    const dir = open.shift()
    let list = []
    try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch {}
    for (const e of list) {
      if (/^(?:node_modules|\.git|\.venv|__pycache__)$/.test(e.name)) continue
      if (e.isDirectory()) open.push(path.join(dir, e.name))
      else all.push(path.relative(folder, path.join(dir, e.name)).replaceAll('\\', '/'))
    }
  }
  return kinds.map(([kind, , is]) => ({ kind, names: [...new Set(all.filter(is).map((f) => path.basename(f).toLowerCase()))].slice(0, 200) })).filter((k) => k.names.length)
}
// Files and folders of the project that this sentence names.
function named(sentence, folder, folders) {
  const out = new Set()
  const add = (s) => {
    const f = path.resolve(folder, s.replace(/^["'`(]+|["'`).,;:!?]+$/g, '').replace(/[\\/]+$/, ''))
    if (there(f) && !inside(folder, f)) out.add(f)
  }
  for (const m of sentence.matchAll(/["'`“]([^"'`“”\n]{1,200})["'`”]/g)) if (/[\\/.]|\w{3}/.test(m[1])) add(m[1])
  for (const m of sentence.matchAll(/(?:[a-z]:)?[\w.()-]*(?:[\\/][\w.()-]+)+[\\/]?|[\w()-]+[\\/](?=\s|$|[.,;:])|[\w()-]+\.[a-z]\w{1,5}\b/gi)) add(m[0])
  const low = sentence.toLowerCase()
  for (const d of folders) {
    const n = d.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`\\b(?:folders?|director(?:y|ies)|dir)\\s+(?:called |named )?["'\`“]?${n}(?![\\w-])|(?<![\\w-])${n}["'\`”]?\\s+(?:folder|directory|dir)\\b|(?:^|\\s)(?:in|inside|from|of|under) ${n}(?=[\\s.,;!?]*$)`, 'i').test(low)) add(d)
  }
  return [...out]
}
function rules(ask, folder) {
  let folders = []
  try { folders = fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).slice(0, 200) } catch { return [] }
  // A sentence can end inside a quote: ... that says "Reviewed in May." report.docx must remain unchanged.
  const said = ask.replace(/\r\n/g, '\n').split(/(?<=[.!?;])\s+(?=\S)|(?<=[.!?]["'”’)])\s+(?=[A-Z]|[\w-]*[\\/.]\w)|\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 6000)
  const out = new Map()
  said.forEach((s, i) => {
    if (s.length > 600 || !(BAN.test(s) || KEEP.test(s)) || FINER.test(s) || THING.test(s)) return
    // The forbidding part counts, not a file that is named beside it: "write out.csv and leave input as it is", "no tests, just save out.csv".
    const part = s.split(/,?\s+(?:and|but|then)\s+|;\s*|,\s+(?=which|that|so|it|they)|(?<=\.\w{1,5}|[\\/]),\s+(?=(?:just |instead )?(?:add|change|copy|create|edit|fix|make|put|save|update|use|write)\b(?!.*\bor\b))|,\s+(?=(?:just|only|simply|instead) (?:add|change|copy|create|edit|fix|make|put|save|update|write)\b)/i).filter((x) => BAN.test(x) || KEEP.test(x))
      // "Fix main.py without touching b.py": only what comes after the word is meant.
      .map((x) => { const m = BAN.exec(x); return m && /^without/i.test(m[0]) ? x.slice(m.index) : x })
    let found = part.flatMap((x) => named(x, folder, folders).filter((f) => !partly(x, path.relative(folder, f).replaceAll('\\', '/'))))
    if (!found.length && THERE.test(s)) {
      found = named(s, folder, folders)
      if (!found.length && i) found = named(said[i - 1], folder, folders)
      // Two names leave open which one is meant.
      if (found.length > 1) found = []
    }
    // What a folder holds are files, so "the drafts in papers/ must not move" stays a rule.
    if (part.length && found.length && found.every((f) => !there(f).isDirectory()) && part.every((x) => fault(x, found))) return
    const quote = s.length > 200 ? s.slice(0, 200) + '…' : s
    for (const f of found) out.set(f, { path: f, said: quote, fresh: /\bexisting\b/i.test(s) })
    if (!found.length) for (const k of part.flatMap((x) => ofKind(x, folder))) out.set('kind:' + k.kind, { path: folder, said: quote, fresh: true, ...k })
  })
  // "Edit report.docx in a new copy": the file itself stays as it is, unless the request wants it changed elsewhere.
  if (!/\boverwrite\b|\breplace\s+(?:it\b|(?:the|my|our)\s+(?:original|old one|file|document|workbook)\b)/i.test(ask)) for (const n of require('./file-place.cjs').named(ask, folder, new RegExp('\\.\\w{1,5}' + COPY, 'gi'))) {
    const f = path.resolve(folder, n), base = path.basename(f), s = said.find((x) => x.includes(base)) || '', to = s.search(new RegExp(esc(base) + COPY, 'i')), before = s.slice(0, Math.max(0, to)), as = /^["'\x60”)]*\s+as\b/i.test(s.slice(to + base.length))
    // "Save it as a copy first, then change report.docx" and "put the sheet into budget.xlsx as a copy" want the file itself changed.
    const rest = said.filter((x) => !KEEP.test(x) && !BAN.test(x)).join('\n').replace(new RegExp(esc(base) + COPY, 'gi'), ' ')
    if (out.has(f) || (as && !/\b(?:edit|chang|updat|fix|correct|revis|modif|rework|translat)\w*\b/i.test(before)) || (as && /\binto\s+["'\x60“]*$/i.test(before)) || /\b(?:not|never)\b|n['’]t\b/i.test(before) || new RegExp('(?<![\\w-])' + esc(base) + '(?![\\w-]|\\.\\w)', 'i').test(rest) || /\b(?:in|into|to|of|over|on|change|update|fix|edit) the original\b/i.test(rest)) continue
    out.set(f, { path: f, said: s.length > 200 ? s.slice(0, 200) + '…' : s, fresh: false, copy: true })
  }
  return [...out.values()]
}
const COPY = '(?=["\'`”)]*\\s+(?:in|into|as) an? (?:(?:new|separate|second) )?copy\\b)'
// "Fix test_a.py and leave the other tests as they are."
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// With a folder, the name has to mean the file in there: "web/settings.json" is not "config/settings.json".
const ordered = (ask, name, folder) => [...ask.matchAll(new RegExp(`\\b(?:fix|repair|rewrite|write|update|change|edit|correct|extend|add to|replace|redo)\\s+(?:(?!(?:from|with|using|like|by|after|of|for|about|against)\\b)[\\w'’]+\\s+){0,2}?["'\`]?((?:[\\w.-]+[\\\\/])*)${esc(name)}(?![\\w-]|\\.\\w)`, 'gi'))]
  .some((m) => folder === undefined || ('/' + folder).endsWith('/' + m[1].replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase()))
// "Update deck.pptx in place: keep slide 1 intact, and add slide 4": the file is to be changed, and a part of it stays as it is.
const ITSELF = new RegExp(`\\b(?:it|them|itself|(?:the|this|that|my|our)\\s+(?:[\\w'’-]+\\s+)?(?:${WHOLE}|deck|workbook|presentation|spreadsheet)(?!\\s+(?:of|in|on)\\b))\\b`, 'i')
function partly(x, file) {
  const name = file.split('/').at(-1)
  const m = [KEEP.exec(x), BAN.exec(x)].filter(Boolean).sort((a, b) => a.index - b.index)[0]
  if (!m || !ordered(x.slice(0, m.index), name)) return false
  // "Edit report.docx in a new copy: report.docx must remain unchanged": the whole file stands in front of the word.
  const subject = x.slice(Math.max(...[...',;:'].map((c) => x.lastIndexOf(c + ' ', m.index))) + 1, m.index), rest = x.slice(m.index + m[0].length)
  // "notes.txt's first line" is a part, and "original/notes.txt" is not "copy/notes.txt".
  const named = new RegExp(`^\\W*((?:[\\w.-]+[\\\\/])*${esc(name)})["'\`”)]*(?:\\s+(?:itself|must|should|shall|may|can|will|has|have|needs?|to|is|be|always|still))*\\s*$`, 'i').exec(subject)?.[1].replaceAll('\\', '/').replace(/^\.\//, '')
  const whole = (named && ('/' + file).toLowerCase().endsWith('/' + named.toLowerCase())) || (ITSELF.test(subject) && !/\b(?:in|of|on)\b/i.test(subject))
  if (whole && !/^(?:keep|leave)\b/i.test(m[0]) && /^\W*(?:$|[,;]|at all\b|in any way\b|either\b)/i.test(rest)) return false
  const kept = x.slice(m.index).split(/[,;]\s/)[0].replace(/\bas (?:it|they) (?:is|are)\b/gi, '')
  return !kept.toLowerCase().includes(name.toLowerCase()) && !ITSELF.test(kept)
}
const LIVE = /\.(?:html?|css|s[ac]ss|less|jsx?|mjs|cjs|tsx?|vue|svelte|astro|php|xaml|qml|py|rb|java|kt|swift|cs|cpp|cc|c|h|go|rs)$/i
const USED = /\b(?:when(?:ever)?|while|after|as soon as|if|every time|each time) (?:i|we|some(?:body|one)|any(?:body|one)|a user|users|the user|people)\b|\bby (?:it|them)sel(?:f|ves)\b|\bon (?:its|their) own\b|\bon (?:hover|click|scroll|resize|reload|refresh|load|print)\b/i
const WORKS = /\byou (?:\w+ ){0,2}(?:run|edit|chang|touch|refactor|work|fix|writ|updat|test|are done|finish|commit|build)/i
// A fault that somebody tells of, and no rule. "When I click" or "by itself" says so in any file. Without such words only a page or a program has
// parts that move: the tax return in docs/tax.pdf that must not move is the file. "The settings in server.py must not change each time you touch
// stats.py" tells the app what to leave alone.
function fault(x, found) {
  const m = BEHAVES.exec(x), rest = x.replace(BEHAVES, '')
  if (!m || BAN.test(rest) || KEEP.test(rest)) return false
  if (USED.test(x) && !/\byou\b/i.test(x)) return true
  return found.every((f) => LIVE.test(f)) && !(WORKS.test(x) && /\s(?:in|of|on|inside|from|at)\s/.test(m[0]))
}
// What a reply can be after the app refused a change: "Yes, change it", or a plain yes to "Should I change it anyway?".
// The whole reply has to be the order: "Yes, change it.", "Change it anyway, please." "No need to change it", "Change it, but in a copy" and
// "then fix stats.py and update it" are not, and neither is a yes to "Should I go on without changing it?". Letters of every script count: "не надо, ok" is a no.
const IT = /^[^\p{L}\p{N}_]*(?:(?:yes|yep|yeah|ok(?:ay)?|sure|fine|alright|all right|please|pls|then|well|so|just|go ahead and|i said|(?:can|could|will|would) you(?: please)?|you (?:can|may))[\s,.!:-]*)*(?:(?:fix|repair|rewrite|update|change|edit|correct|replace|redo|overwrite|modify)\s+(?:it|that|this|them|those|these|both|(?:the|that|this) (?:file|folder|one)|(?:the|these|those) files)|i allow (?:it|that|this))(?:[\s,]+(?:anyway|please|pls|now|then|after all|though|regardless|nevertheless|still|for me|thanks|thank you|as i (?:asked|said)|like i said))*[^\p{L}\p{N}_]*$/iu
const YES = /^[^\p{L}\p{N}_]*(?:yes|yep|yeah|sure|ok(?:ay)?|please do|please|do it|do that|go ahead|go on)(?:[\s,]+(?:please do|please|do it|do that|go ahead|go on|sure|thanks|thank you))*[^\p{L}\p{N}_]*$/iu
const OFFER = /^(?!.*\b(?:not|never|without|skip|leave|keep|stop|refrain|or|instead|cop(?:y|ies)|another|other|new|different|separate|else|rather|backup|delete|remove)\b)(?=.*(?:\b(?:should|shall|can|could|may) i\b|\b(?:want|like) me to\b)).*\b(?:change|edit|overwrite|update|modify|rewrite|replace|fix)\s+(?:it|that|this|them|(?:the|that|this) (?:file|folder))\b[^?]*\b(?:anyway|after all|nevertheless|regardless|all the same|despite)\b[^?]*\?\W*$/i
const NAMES = /[\w.()-]+(?:[\\/][\w.()-]+)+|[\w()-]+\.[a-z]\w{1,5}\b/gi
const mark = (s) => require('node:crypto').createHash('sha1').update(s).digest('hex').slice(0, 12)
// What must stay as it is now, after everything the person has said in this chat.
function guarded(messages, folder, turn) {
  if (!folder || !there(folder)) return []
  const mine = messages.filter((m) => m.role === 'user' && (!/^\s*</.test(text(m)) || text(m).startsWith('<added-by-person>')))
  const asks = mine.map((m) => {
    const t = text(m)
    return require('./long-check.cjs').original(require('./places.cjs').typed(t.startsWith('<added-by-person>') ? t.slice(0, t.indexOf('</added-by-person>')).replace(/^.*\nThe person adds this while you work: /, '') : t))
  })
  const key = asks.length + ':' + asks.at(-1), known = asks.map(mark)
  if (turn?.guard?.key === key) return turn.guard.list
  const open = new Map()
  let lift
  for (const [i, ask] of asks.entries()) {
    if (FREED.test(ask)) open.clear()
    const now = rules(ask, folder), low = ask.toLowerCase().replaceAll('\\', '/')
    // A new wish that names something in there without the rule goes ahead of the old rule.
    for (const f of [...open.keys()]) if (!open.get(f).kind && low.includes(path.relative(folder, f).replaceAll('\\', '/').toLowerCase() + '/')) open.delete(f)
    // "Now change budget.xlsx" lifts the rule for it. "Why did you change it?" does not.
    const wants = ask.split(/(?<=[.!?])\s+|\n+/).filter((s) => !/\b(?:not|never|cannot|without|why)\b|n['’]t\b/i.test(s) && (!/\?\s*$/.test(s) || /\b(?:can|could|would|will) you\b/i.test(s))).join('\n')
    // What the app did and said just before this message.
    const before = messages.slice(messages.indexOf(mine[i - 1]) + 1, messages.indexOf(mine[i])), answer = text(before.findLast((m) => m.role === 'assistant' && text(m).trim())).trim()
    lift = (f) => {
      const at = path.relative(folder, f).replaceAll('\\', '/').toLowerCase(), base = path.basename(f), dir = there(f)?.isDirectory()
      // "Update report.md" and "fix the report" do not mean the folder report.
      const said = dir ? wants.replace(new RegExp(`\\b(?:folder|directory) (["'\`]?(?:[\\w.-]+[\\\\/])*${esc(base)})(?![\\w-])|(${esc(base)})["'\`]? (?:folder|directory)\\b`, 'gi'), '$1$2/') : wants
      if (ordered(said, dir ? base + '/' : base, at.slice(0, -base.length))) return true
      // After a refusal, "Yes, change it" means the refused file, if the answer named it last. A plain yes needs the app to have asked just that.
      const last = answer.match(NAMES)?.at(-1).replaceAll('\\', '/').replace(/^\.\/|\/$/g, '').toLowerCase()
      const spoken = last ? ('/' + at).endsWith('/' + last) || (last + '/').startsWith(at + '/') : dir && new RegExp(`(?<![\\w.-])${esc(base)}(?![\\w-]|\\.\\w)`, 'i').test(answer)
      return before.some((m) => m.role === 'tool' && text(m).includes(`${dir ? 'The folder ' : ''}${path.relative(folder, f).replaceAll('\\', '/')} must stay as it is. The person said: "`)) && spoken && (IT.test(ask) || (YES.test(ask) && OFFER.test(answer.split(/(?<=[.!?])\s+|\n+/).at(-1))))
    }
    for (const f of [...open.keys()]) if (!open.get(f).kind && (lift(f) || (open.get(f).copy && !BAN.test(ask) && !KEEP.test(ask) && (low.includes(path.basename(f).toLowerCase()) || /\boriginal\b/.test(low))))) open.delete(f)
    for (const r of now) open.set(r.kind ? 'kind:' + r.kind : r.path, { ...r, from: mark(ask) })
    const goals = require('./harness-intel.cjs').requestedFiles(ask).map((g) => path.resolve(folder, g))
    for (const [f, r] of [...open]) {
      if (!r.kind) { if (goals.some((g) => g !== f && inside(g, f))) open.delete(f); continue }
      // The request itself wants this one written.
      r.names = r.names.filter((n) => !goals.some((g) => path.basename(g).toLowerCase() === n) && !ordered(ask, n))
      if (!r.names.length) open.delete(f)
    }
  }
  const list = [...open.values()].slice(0, 12).map((r) => ({ ...r, name: r.kind ? 'This file' : `${there(r.path)?.isDirectory() ? 'The folder ' : ''}${path.relative(folder, r.path).replaceAll('\\', '/')}` }))
  // A long chat drops its first messages. The rule in them still holds, unless the person lifted it since.
  Object.defineProperty(list, 'known', { value: asks.some((a) => FREED.test(a)) ? null : known })
  // The newest message can open a file whose rule is no longer in the chat.
  Object.defineProperty(list, 'lifted', { value: (r) => !r.kind && !!lift?.(r.path) })
  if (turn) turn.guard = { key, list }
  return list
}
// The tools run in another process than the one that reads the messages, so the list goes through a small file.
const where = (home, session) => path.join(home, 'temp', 'protect', String(session).replace(/[^\w-]/g, '_') + '.json')
function save(home, session, list) {
  if (!home || !session) return
  const file = where(home, session)
  let old = ''
  try { old = fs.readFileSync(file, 'utf8') } catch {}
  if (old && list.known) try { list = [...list, ...JSON.parse(old).filter((r) => !list.known.includes(r.from) && !list.lifted?.(r) && !list.some((x) => x.path === r.path && x.kind === r.kind))] } catch {}
  const now = list.length ? JSON.stringify(list) : ''
  if (old === now) return
  try {
    if (!now) return fs.rmSync(file, { force: true })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, now)
  } catch {}
}
function load(session) {
  const home = process.env.DSH_HOME
  if (!home || !session) return []
  try { return JSON.parse(fs.readFileSync(where(home, session), 'utf8')) } catch { return [] }
}
// The app keeps uploaded files in a folder of its own. A result that is written beside them is found by nobody.
// The same goes for the folder of the app itself, and an update can empty that one. Projects lie in workspace. Programs need the folders
// that provider.cjs makes for them, and skills have one, too. `folder` is the project: who has opened a folder of the app as one works in
// it. An app that lies at the top of a drive has no folder of its own.
const NEEDED = ['temp', 'cache', 'home', 'local', 'roaming', 'config', 'skills']
function all(session, folder) {
  const home = process.env.DSH_HOME, top = path.resolve(__dirname, '..'), here = folder ? ` That is ${path.resolve(folder)}.` : ''
  // Beside the projects a new file is as lost as anywhere else in the app, unless that folder itself was opened as the project. Only
  // Projects takes a new folder, which is a new project. What a person keeps there themselves can be changed.
  const shelf = path.join(top, 'workspace'), projects = path.join(shelf, 'Projects'), mine = (d) => !!folder && path.resolve(folder).toLowerCase() === d.toLowerCase()
  const outside = [...(mine(shelf) ? [] : [{ path: shelf, but: [projects, ...(folder && inside(folder, shelf) ? [folder] : [])] }]), ...(mine(shelf) || mine(projects) ? [] : [{ path: projects, flat: true }])]
  return [...load(session), ...(home ? [
    ...outside.map((d) => ({ ...d, young: true, own: `This folder only holds the projects, so nobody finds a result in it. Nothing was written there. Save results in the project folder, by their name alone.${here}` })),
    { path: path.join(home, 'attachments'), own: 'This folder belongs to the app. It holds the uploaded files, and nobody finds a result in it. Nothing was changed there. Save results in the project folder, by their name alone. An uploaded file is read from here or copied, never moved or changed.' + here },
    { path: top, but: [path.join(top, 'workspace'), ...NEEDED.map((d) => path.join(home, d)), ...(folder && inside(folder, top) ? [folder] : [])], own: 'This is the folder of the app itself. Nobody finds a result in it, and the next update can remove it. Nothing was changed there. Save results in the project folder, by their name alone. Files of the app can be read or copied.' + here },
  ] : []).filter((r) => path.dirname(r.path) !== r.path)]
}
const why = (r) => r.own ? r.own : r.kind ? `${r.name} must stay as it is, and so must its copies. The person said: "${r.said}" Nothing in it was changed. Change the other files so that they fit to it.` : `${r.name} must stay as it is. The person said: "${r.said}" Nothing in it was changed. Copy it first, with pwsh: Copy-Item -LiteralPath 'NAME' 'NAME OF THE COPY'. That keeps its tables and its look. Then change only the copy. If the person wants it changed after all, they can write "change ${r.name.replace(/^The /, 'the ')}".`
const hit = (list, file, from) => {
  if (!file || typeof file !== 'string') return
  const full = path.resolve(from, file)
  return list.find((r) => inside(full, r.path) && !(r.young && there(full)) && !(r.flat && path.dirname(full).toLowerCase() !== r.path.toLowerCase()) && !r.but?.some((b) => inside(full, b)) && !(r.fresh && !there(full)) && (!r.kind || r.names.includes(path.basename(full).toLowerCase())))
}
const CHANGES = /^\s*(?:&\s*)?(?:Remove-Item|Rename-Item|Move-Item|Set-Content|Add-Content|Out-File|Export-Csv|Clear-Content|New-Item|del|erase|rm|rmdir|rd|ri|ren|rni|mv|move|mi|sc|ac|ni|mkdir|md|touch|sed\s+-i|tee)\b/i
const COPIES = /^\s*(?:&\s*)?(?:Copy-Item|cp|copy|cpi|xcopy|robocopy|Expand-Archive|Compress-Archive)\b/i
const LOOKS = /^(?:|status|diff|log|show|branches|branch_list|auth_status|whoami|repo_list|remote|blame|clone)$/
// The reason why this call must not run, or an empty string.
function refuse(name, input, list, folder) {
  if (!list.length || !input) return ''
  const from = path.resolve(folder, String(input.cwd || input.workdir || '.'))
  if (name === 'write' || name === 'edit') { const r = hit(list, input.file_path, folder); return r ? why(r) : '' }
  if (name === 'apply_patch') {
    for (const m of String(input.patch || input.input || input.patch_text || '').matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to): (.+)$/gm)) { const r = hit(list, m[1].trim(), folder); if (r) return why(r) }
    return ''
  }
  if (name === 'pwsh' || name === 'bash') {
    // Here "Two" may be a new project or a file, so the command decides.
    list = list.filter((r) => !r.flat)
    for (const piece of String(input.command || '').split(/[|;\n]|&&/)) {
      const words = piece.match(/"[^"]+"|'[^']+'|\S+/g) || [], to = words.findIndex((w) => /^-dest/i.test(w))
      const copies = !CHANGES.test(piece) && COPIES.test(piece)
      const goal = CHANGES.test(piece) ? piece.replace(/^(\s*(?:Set|Add)-Content\b.*?)\s-Value\s+(?:"[^"]*"|'[^']*')/i, '$1').replace(/\(\s*(?:Get-Content|gc|cat|type|Import-Csv)\b[^)]*\)/gi, ' ') : COPIES.test(piece) ? (to > 0 ? words[to + 1] : words.filter((w) => !/^-/.test(w)).slice(2).at(-1)) || '' : [...piece.matchAll(/(?:(?<![0-9*])>>?|\s-OutFile\b:?)\s*("[^"]+"|'[^']+'|\S+)/gi)].map((m) => m[1]).join(' ')
      for (const m of goal.matchAll(/"([^"]+)"|'([^']+)'|([^\s"']+)/g)) {
        const word = m[1] || m[2] || m[3]
        if (/^-/.test(word) || !/\w/.test(word)) continue
        const r = hit(copies ? list.filter((x) => !x.kind) : list, word.replace(/[\\/]?\*.*$/, ''), from)
        if (r) return why(r)
      }
    }
    return ''
  }
  if (name === 'git_ops') {
    if (LOOKS.test(String(input.action || ''))) { const r = hit(list, input.dest, folder); return r ? why(r) : '' }
    // Without a folder the tool takes the only repository below the project.
    const below = input.folder || input.cwd || input.dir || there(path.join(folder, '.git')) ? [] : require('./dev-workbench.cjs').repositories(folder)
    const at = String(input.folder || input.cwd || input.dir || (below.length === 1 ? below[0] : ''))
    // These put another version in the place of the file. The name counts from the repository or from the project.
    const files = /^\s*(?:checkout|restore|revert|switch|stash)\s*$/i.test(input.action) ? [input.file || input.file_path || input.path, input.files].flat() : []
    const r = hit(list, at, folder) || files.map((f) => hit(list, f, path.resolve(folder, at)) || hit(list, f, folder)).find(Boolean)
    return r ? why(r) : ''
  }
  for (const file of [name === 'doc_analytics' && require('./pro-workbench.cjs').output(input), ...['outputPath', 'output', 'output_path', 'out', 'destination', 'dest', 'target', 'save_as'].map((k) => input[k])]) {
    const r = hit(list, file, folder)
    if (r) return why(r)
  }
  return ''
}
module.exports = { rules, guarded, save, load, all, refuse, YES, IT }
