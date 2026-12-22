'use strict'
// "Please never change anything in there." A rule like this stands at the top of a long request and is forgotten
// two hundred steps later. The app remembers it and refuses the change, whichever tool tries it.
const fs = require('node:fs')
const path = require('node:path')
const VERB = '(?:chang|touch|modif|edit|alter|overwrit|delet|remov|writ|sav|renam|mov|rework|tamper)\\w*'
const BAN = new RegExp(`\\b(?:never|don['’]?t|do not|must not|mustn['’]?t|should not|shouldn['’]?t|may not|can(?:no|['’])t|without|not to|nobody may|no one may)\\s+(?:(?!${VERB}\\b)[\\w'’]+\\s+){0,3}?${VERB}\\b`, 'i')
const KEEP = /\b(?:stay|stays|remain|remains|leave|keep|kept|left)\b(?:[^.!?\n]|\.(?=\w)){0,60}\b(?:as (?:it|they) (?:is|are)|exactly as|unchanged|untouched|alone|intact|unmodified)\b|\bread[- ]only\b|\bhands off\b/i
// "Except", "only the first line" or "without asking" are finer than a whole folder. Then it stays with the model.
const FINER = /\b(?:except|unless|other than|apart from|but (?:you|do|only|the)|only (?:chang|edit|modif|touch)\w*|anything else|more than|without (?:asking|telling|my)|until|before you|by hand|if|the (?:name|title|format|layout|style|order|wording|meaning|structure|columns?|header)s? (?:of|in))\b/i
// "Do not save the password in notes.txt" is about the password.
const THING = new RegExp(`\\b${VERB}\\s+(?:the|any|my|our|your|its|their|a|an|this|that)\\s+(?!(?:files?|originals?|folders?|contents?|sources?|things?|documents?|papers?|material|inputs?|data)\\b)[\\w'’-]+\\s+(?:[\\w'’-]+\\s+)?(?:in|into|to|of|from|on|inside)\\b|\\b(?:twice|again|more than once)\\b`, 'i')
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
  for (const m of sentence.matchAll(/(?:[a-z]:)?[\w.()-]*(?:[\\/][\w.()-]+)+[\\/]?|[\w()-]+[\\/](?=\s|$|[.,;])|[\w()-]+\.[a-z]\w{1,5}\b/gi)) add(m[0])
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
  const said = ask.replace(/\r\n/g, '\n').split(/(?<=[.!?;])\s+(?=\S)|\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 6000)
  const out = new Map()
  said.forEach((s, i) => {
    if (s.length > 600 || !(BAN.test(s) || KEEP.test(s)) || FINER.test(s) || THING.test(s)) return
    // The forbidding part counts, not a file that is named beside it: "write out.csv and leave input as it is".
    const part = s.split(/,?\s+(?:and|but|then)\s+|;\s*|,\s+(?=which|that|so|it|they)/i).filter((x) => BAN.test(x) || KEEP.test(x))
      // "Fix main.py without touching b.py": only what comes after the word is meant.
      .map((x) => { const m = BAN.exec(x); return m && /^without/i.test(m[0]) ? x.slice(m.index) : x })
    let found = part.flatMap((x) => named(x, folder, folders))
    if (!found.length && THERE.test(s)) {
      found = named(s, folder, folders)
      if (!found.length && i) found = named(said[i - 1], folder, folders)
      // Two names leave open which one is meant.
      if (found.length > 1) found = []
    }
    const quote = s.length > 200 ? s.slice(0, 200) + '…' : s
    for (const f of found) out.set(f, { path: f, said: quote, fresh: /\bexisting\b/i.test(s) })
    if (!found.length) for (const k of part.flatMap((x) => ofKind(x, folder))) out.set('kind:' + k.kind, { path: folder, said: quote, fresh: true, ...k })
  })
  return [...out.values()]
}
// "Fix test_a.py and leave the other tests as they are."
const ordered = (ask, name) => new RegExp(`\\b(?:fix|repair|rewrite|write|update|change|edit|correct|extend|add to|replace|redo)\\s+(?:[\\w'’]+\\s+){0,2}?["'\`]?(?:[\\w.-]+[\\\\/])*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(ask)
const mark = (s) => require('node:crypto').createHash('sha1').update(s).digest('hex').slice(0, 12)
// What must stay as it is now, after everything the person has said in this chat.
function guarded(messages, folder, turn) {
  if (!folder || !there(folder)) return []
  const asks = messages.filter((m) => m.role === 'user' && (!/^\s*</.test(text(m)) || text(m).startsWith('<added-by-person>'))).map((m) => {
    const t = text(m)
    return require('./long-check.cjs').original(require('./places.cjs').typed(t.startsWith('<added-by-person>') ? t.slice(0, t.indexOf('</added-by-person>')).replace(/^.*\nThe person adds this while you work: /, '') : t))
  })
  const key = asks.length + ':' + asks.at(-1), known = asks.map(mark)
  if (turn?.guard?.key === key) return turn.guard.list
  const open = new Map()
  for (const ask of asks) {
    if (FREED.test(ask)) open.clear()
    const now = rules(ask, folder), low = ask.toLowerCase().replaceAll('\\', '/')
    // A new wish that names something in there without the rule goes ahead of the old rule.
    for (const f of [...open.keys()]) if (!open.get(f).kind && low.includes(path.relative(folder, f).replaceAll('\\', '/').toLowerCase() + '/')) open.delete(f)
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
  if (old && list.known) try { list = [...list, ...JSON.parse(old).filter((r) => !list.known.includes(r.from) && !list.some((x) => x.path === r.path && x.kind === r.kind))] } catch {}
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
const why = (r) => r.kind ? `${r.name} must stay as it is, and so must its copies. The person said: "${r.said}" Nothing in it was changed. Change the other files so that they fit to it.` : `${r.name} must stay as it is. The person said: "${r.said}" Nothing in it was changed. Copy what you need to the folder for the results first and change the copy there.`
const hit = (list, file, from) => {
  if (!file || typeof file !== 'string') return
  const full = path.resolve(from, file)
  return list.find((r) => inside(full, r.path) && !(r.fresh && !there(full)) && (!r.kind || r.names.includes(path.basename(full).toLowerCase())))
}
const CHANGES = /^\s*(?:&\s*)?(?:Remove-Item|Rename-Item|Move-Item|Set-Content|Add-Content|Out-File|Clear-Content|New-Item|del|erase|rm|rmdir|rd|ri|ren|rni|mv|move|mi|sc|ac|ni|mkdir|md|touch|sed\s+-i|tee)\b/i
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
    for (const piece of String(input.command || '').split(/[|;\n]|&&/)) {
      const words = piece.match(/"[^"]+"|'[^']+'|\S+/g) || [], to = words.findIndex((w) => /^-dest/i.test(w))
      const copies = !CHANGES.test(piece) && COPIES.test(piece)
      const goal = CHANGES.test(piece) ? piece : COPIES.test(piece) ? (to > 0 ? words[to + 1] : words.filter((w) => !/^-/.test(w)).slice(2).at(-1)) || '' : [...piece.matchAll(/(?<![0-9*])>>?\s*("[^"]+"|'[^']+'|\S+)/g)].map((m) => m[1]).join(' ')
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
    if (LOOKS.test(String(input.action || ''))) return ''
    const r = hit(list, String(input.folder || input.cwd || input.dir || ''), folder)
    return r && (input.folder || input.cwd || input.dir) ? why(r) : ''
  }
  for (const k of ['output', 'output_path', 'out', 'destination', 'dest', 'target', 'save_as']) {
    const r = typeof input[k] === 'string' && input[k] && hit(list, input[k], folder)
    if (r) return why(r)
  }
  return ''
}
module.exports = { rules, guarded, save, load, refuse }
