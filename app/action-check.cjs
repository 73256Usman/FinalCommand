'use strict'
// "Done" about files, folders and downloads is compared with what is really on the disk.
// Everything here is looked up, not guessed. A job that is right is never questioned, because a
// small model that is asked "are you sure?" starts to repair things that were fine.
const fs = require('node:fs')
const path = require('node:path')

const PLACES = 'downloads?|desktop|documents?|pictures?'
const TO = new RegExp(`\\b(?:in|into|to|on|onto)\\s+(?:my |the )?(${PLACES})\\b`, 'gi')
const UNPACK = /\b(?:unpack|unzip|extract|decompress)/i
const PACK = /\b(?:zip|compress|back ?up|archive)\b/i
const MANY = /\b(?:sort|tidy|organi[sz]e|clean|move|merge|split|rename|delete|remove|copy|convert)\b|\b(?:every|all|each|both)\b/i

const place = (word, places) => {
  const k = Object.keys(places || {}).find((x) => x !== 'drives' && x.toLowerCase().startsWith(word.toLowerCase().replace(/s$/, '')))
  return k && places[k]
}
const inside = (file, folder) => {
  const rest = path.relative(folder, file)
  return rest === '' || (!rest.startsWith('..') && !path.isAbsolute(rest))
}
// What a command left behind in the person's folders, when the command itself reported nothing.
function recent(ask, places, since) {
  if (!since) return []
  const rows = []
  for (const [, word] of ask.matchAll(new RegExp(`\\b(${PLACES})\\b`, 'gi'))) {
    const folder = place(word, places)
    if (!folder) continue
    try {
      for (const name of fs.readdirSync(folder).slice(0, 5000)) {
        const s = fs.statSync(path.join(folder, name), { throwIfNoEntry: false })
        if (s && Math.max(s.birthtimeMs, s.ctimeMs) >= since - 1000) rows.push(`created or changed ${path.join(folder, name)}`)
        if (rows.length >= 40) return rows
      }
    } catch {}
  }
  return [...new Set(rows)]
}
function read(row, folder) {
  const m = /^(moved|created folder|created or changed|created|changed|deleted) (.+?)(?: \(contains (.+)\)| \(not a readable zip file\))?$/.exec(row)
  if (!m) return
  const [from, to] = m[1] === 'moved' ? m[2].split(/ to (?=(?:[A-Za-z]:)?[^ ]*[\\/.])/) : ['', m[2]]
  return { what: m[1], file: path.resolve(folder, to || m[2]), from, names: m[3]?.replace(/ and \d+ more$/, '').split(', '), broken: row.endsWith('(not a readable zip file)') }
}
// Files that are still only in the zip.
function packed(zip, names, made) {
  const dir = path.dirname(zip)
  const roots = [dir, path.join(dir, path.basename(zip, path.extname(zip)))]
  for (const { what, file } of made) if (what.startsWith('created')) roots.push(what === 'created folder' ? file : path.dirname(file))
  const files = names.filter((n) => !/[\\/]$/.test(n))
  return files.filter((n) => !roots.some((r) => fs.existsSync(path.join(r, n))) && !made.some((x) => x.what === 'created' && x.file.replaceAll('\\', '/').endsWith('/' + n)))
}
// Returns { text, sure } for the model, or nothing when the result holds.
function doubt({ ask, facts, folder, places, since, failed }) {
  const rows = facts.filter((f) => !/changed no files\.$/.test(f))
  const seen = rows.length ? rows : recent(ask, places, since)
  const made = seen.map((r) => read(r, folder)).filter(Boolean)
  const kept = made.filter((x) => x.what !== 'deleted' && x.what !== 'created folder')
  const told = 'What really happened to files:\n' + ([...new Set(seen)].slice(-40).join('\n') || 'No file was created, changed, moved or deleted.') + '\n'
  const zip = made.find((x) => x.broken)
  if (zip) return { sure: true, text: `${zip.file} is not a zip file that can be opened, so the job is not done. Look at what was really saved, then get or make the right file.` }
  if (UNPACK.test(ask))
    for (const z of kept.filter((x) => x.names)) {
      const left = packed(z.file, z.names, made)
      if (left.length) return { sure: true, text: `${told}The files ${left.slice(0, 6).join(', ')} are still only inside ${z.file}. They were not unpacked, so the job is not done. Unpack the zip now with run_python and zipfile extractall into ${path.join(path.dirname(z.file), path.basename(z.file, path.extname(z.file)))}, or the folder that the request names.` }
    }
  const goal = [...ask.matchAll(TO)].map((m) => place(m[1], places)).filter(Boolean)
  if (goal.length && kept.length && !kept.some((x) => goal.some((g) => inside(x.file, g))))
    return { sure: true, text: `${told}The request names the folder ${goal.at(-1)}, and nothing was put there. Put the result there now.` }
  if (failed) return { sure: false, text: told }
  if (!seen.length) return { sure: false, text: told + 'If the request asks for a change to files, a download or a new file, it is not done yet. Do it now with one tool call. If it does not, reply only: OK' }
  const real = Object.entries(places || {}).filter(([k, v]) => k !== 'drives' && k !== 'Home' && made.some((x) => inside(x.file, v))).map(([k, v]) => `${v} is the person's real ${k} folder.`).join(' ')
  // One download or one new file in the right place needs no second look.
  if (!MANY.test(ask) && !PACK.test(ask)) return
  // "Clean this bank export into a budget": the word is about the content, and the one file that was wanted is there.
  if (!PACK.test(ask) && made.length === 1 && made[0].what === 'created' && require('./wanted-kind.cjs').wanted(ask).length === 1 && !/\b(?:every|all|each|both|files|folders?|documents|photos|pictures|images|sheets|exports)\b/i.test(ask)) return
  return {
    sure: false,
    text: told + (real ? real + '\n' : '') +
      'Compare this with every part of the request. ' + (PACK.test(ask) ? 'A backup keeps its subfolders and holds every file. ' : '') +
      'If a file is missing, was left out or is in the wrong place, repair that now with one tool call. Never move a file that is already right. If everything is right, reply only: OK',
  }
}
// A script that was to make the files of the request and failed, and "write" made them all afterwards: then nothing is open any more.
// Only a script that surely did nothing else counts. Whatever is not known here (a test, a program of the project, a download) stays told.
const PLAIN = /^(?:re|json|csv|os|sys|io|math|pathlib|collections|itertools|functools|datetime|time|statistics|decimal|fractions|string|textwrap|unicodedata|typing|dataclasses|random|hashlib|glob|pandas|numpy|openpyxl|docx|read_any)$/
const MORE = /\b(?:assert|raise|exit|quit|eval|exec\w*|__import__|system|popen|spawn\w*|startfile|remove|unlink|rmdir|removedirs|renames?|touch)\b|\bos\.replace\b|\.replace\([^,\n]*\)/i
function replaced(code, made, asked) {
  // One call, one line.
  code = code.replace(/([(,])[ \t]*\r?\n\s*/g, '$1')
  if (!code || code.length > 20000 || MORE.test(code)) return false
  for (const [, from, list] of code.matchAll(/(?:^|[;:])[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b|import[ \t]+([^\n;#]+))/gm))
    if (!(from || list).split(',').every((m) => PLAIN.test(m.trim().split(/[\s.]/)[0]))) return false
  const names = [...asked], files = (s) => [...s.matchAll(/["']([^"'\n]*\.\w{1,5})["']/g)].map((m) => m[1].replace(/^.*\}/, ''))
  // Where it writes to: the name itself, or the line that gives it to a variable.
  for (const m of code.matchAll(/\bopen\(((?:(?!\bopen\()[^\n])*?),\s*(?:mode\s*=\s*)?["'][rbt+]*[wax][rbt+]*["']|([^\n]{0,200})\.(?:write_text|write_bytes|open\(\s*(?:mode\s*=\s*)?["'][rbt+]*[wax])|\.(?:save\w*|to_(?:csv|excel|json|html|markdown|string|parquet|pickle))\(([^\n]*)/g)) {
    const where = m[1] ?? m[2] ?? m[3], here = files(where)
    const to = here.length ? here : (where.match(/[A-Za-z_]\w*/g) || []).flatMap((v) => [...code.matchAll(new RegExp(`(?:^|;)[ \\t]*${v}[ \\t]*=([^\\n]*)`, 'gm'))].flatMap((x) => files(x[1])))
    if (!to.length) return false
    names.push(...to)
  }
  const flat = (s) => s.replace(/[\\/]+/g, '/').replace(/^(?:\.?\/)+/, '').toLowerCase()
  return names.length > 0 && names.every((n) => made.some((f) => `/${flat(f)}`.endsWith(`/${flat(n)}`)))
}
// For the person, when the last step failed and the answer does not say so.
function unfinished(said, failed) {
  if (!failed || !said || /\b(?:error|fail\w*|crash\w*|could(?:n['’]t| not)|can(?:['’]t|not)|did(?:n['’]t| not)|unable|(?:does|do|did|is|are|was|were) not\b|(?:does|do|is|are|was|were)n['’]t|no such|not (?:done|finished|complete\w*|found|there)|missing|nothing was|incomplete|stopped|problem)\b/i.test(said)) return ''
  const why = require('./claims.cjs').reason(failed)
  return '\n\n> **Not confirmed:** the last command stopped with an error' + (why ? ' (' + why + ')' : '') + ', so part of this may not be done.'
}
// "Delivered" after the only try to send was refused. The record of the calls decides, not the wording.
const DONE = /\b(?:sent|delivered|posted|published|submitted|deleted|removed|renamed|moved|copied|saved|created|updated|changed|installed|downloaded|uploaded|pushed|committed|merged|closed|opened|started|stopped|scheduled|booked|paid|done|completed?)\b/i
const NOT = /\b(?:not|never|no|nothing|none|unable|fail\w*|refused|rejected|denied|error|cannot|without|instead)\b|n['’]t\b/i
function refused(said, tries) {
  if (!said || !tries.length || tries.some((t) => t.ok)) return ''
  // Only a sentence that reports success and has no "not" in it is a claim.
  const claim = said.replace(/```[\s\S]*?```|^>.*$/gm, ' ').split(/(?<=[.!?])\s+|\n+/).find((s) => DONE.test(s) && !NOT.test(s) && !/\?\s*$/.test(s))
  if (!claim) return ''
  const last = tries.at(-1)
  const raw = last.said.replace(/^\s*(?:<[a-z_]+>)?\s*Error:?\s*/i, '').split(/\r?\n/)[0].replaceAll('`', "'"), why = /old_string and new_string are the same/.test(raw) ? 'the new text was the same as the old one' : require('./claims.cjs').near(raw).slice(0, 160)
  return `\n\n> **This did not happen:** every try with ${[...new Set(tries.map((t) => t.name))].join(' and ')} was refused` + (why ? ` (${why})` : '') + ', so ' + (tries.some((t) => /^(?:pwsh|bash|run_python)$/.test(t.name)) ? 'this is not confirmed.' : 'nothing was sent or changed.')
}
// "capture.pcap: 104 beacons" after the only try to read it failed. Every name of such a file that the answer still describes.
function unread(said, messages) {
  const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
  const after = messages.slice(messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m))) + 1)
  const results = new Map(after.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)])), calls = after.flatMap((m) => m.tool_calls || []).filter((c) => results.has(c.id))
  const bad = (c) => /^\s*(?:<[a-z_]+>)?\s*Error\b|^\s*\{"error"|"exitCode":\s*-?[1-9]/i.test(results.get(c.id)), args = (c) => String(c.function?.arguments || '').replace(/\\+/g, '/').toLowerCase()
  const out = new Set()
  for (const c of calls) {
    if (c.function?.name !== 'read' || !/: (?:binary file|invalid UTF-8 text)/.test(results.get(c.id))) continue
    const name = args(c).match(/"file_path":\s*"([^"]+)"/)?.[1].split('/').at(-1)
    // Any other step that names it, or all files of its folder, may have looked inside.
    if (!name || calls.some((x) => !bad(x) && x.function?.name !== 'glob' && (args(x).includes(name) || /glob\(|listdir|walk\(|iterdir|get-childitem/.test(args(x))))) continue
    if (String(said || '').split(/\n+/).some((s) => s.toLowerCase().includes(name) && /\d/.test(s.toLowerCase().replaceAll(name, '')) && !NOT.test(s) && !/\?\s*$/.test(s))) out.add(name)
  }
  return [...out]
}
// "Files inspected: pkg/__init__.py", and no step of this chat could have opened anything: there was none, or only a list of names. What the person has
// pasted or attached was there to read, and after a summary nobody can say what was opened before it.
const LOOKED = /\b(?:files?|sources?|documents?|scripts?|modules?)\s+(?:inspected|reviewed|analy[sz]ed|examined)\b|\bi(?:['’]ve|\s+have)?\s+(?:(?:now|also|carefully|fully|already|just)\s+)?(?:inspected|reviewed|read|checked|analy[sz]ed|examined|opened|scanned|looked (?:at|into|through))\b/i
function unseen(said, messages, folder) {
  if (!folder || messages.some((m) => m.tool_calls?.some((c) => c.function?.name !== 'glob'))) return []
  const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n')), asks = messages.filter((m) => m.role === 'user').map(text)
  if (asks.some((s) => /^\s*(?:This is an automatically generated checkpoint|<compacted-summary>)/.test(s))) return []
  const given = asks.map(require('./places.cjs').quoted).join('\n').toLowerCase(), typed = asks.join('\n').toLowerCase(), out = new Set()
  for (const s of String(said || '').replace(/```[\s\S]*?```/g, ' ').split(/(?<=[.!?])\s+|\n+/)) {
    if (!LOOKED.test(s) || NOT.test(s) || /\?\s*$|\b(?:is|are) (?:there|here)\b|\bthere(?:['’]s| is| are)\b|\bfound (?:an?|one|two|three|\d+)\b/i.test(s)) continue
    for (const [f] of s.matchAll(/(?<![\w@/\\.:-])(?:[\w.-]+[\\/])*[\w-][\w.-]*\.(?:py|[cm]?jsx?|tsx?|json|ya?ml|toml|ini|txt|md|log|csv|tsv|xml|html?|sql|ps1|sh|docx|xlsx|pptx|pdf)\b/gi)) {
      const base = f.split(/[\\/]/).at(-1).toLowerCase()
      if (!given.includes(base) && (!typed.includes(base) || fs.existsSync(path.resolve(folder, f)))) out.add(f)
    }
  }
  return [...out]
}
// A commit that failed is no commit, however many other steps went well.
const GIT = { commit: /\bcommit(?:ted|s)?\b/i, merge: /\bmerged?\b/i, push: /\bpush(?:ed)?\b/i, pr_create: /\bpull request\b/i, clone: /\bcloned?\b/i, init: /\brepositor(?:y|ies)\b/i }
function git(calls, said) {
  const state = new Map()
  for (const c of calls) {
    if (c.function?.name !== 'git_ops') continue
    const result = said.get(c.id)
    let action = ''
    try { action = String(JSON.parse(c.function.arguments).action || '').toLowerCase() } catch {}
    if (result === undefined || !GIT[action]) continue
    const bad = /"exitCode":\s*-?[1-9]|^\s*\{"error":|^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(result)
    // The commit after the conflicts finishes the merge.
    if (!bad) { state.set(action, ''); if (action === 'commit' && state.has('merge')) state.set('merge', '') }
    else if (state.get(action) !== '') state.set(action, (/"(?:error|stderr)":"((?:[^"\\]|\\.)*)"/.exec(result)?.[1] || result).replace(/\\r|\\n/g, ' ').replace(/\\(.)/g, '$1').trim().slice(0, 200) || 'it failed')
  }
  return [...state].filter(([, why]) => why).map(([action, why]) => ({ action, why }))
}
function uncommitted(text, open) {
  const wrong = open.filter(({ action }) => text.replace(/```[\s\S]*?```|^>.*$/gm, ' ').split(/(?<=[.!?])\s+|\n+/).some((s) => GIT[action].test(s) && !NOT.test(s) && !/\?\s*$/.test(s)))
  return wrong.length ? `\n\n> **This did not happen:** ${wrong.map(({ action, why }) => `every try of Git ${action.replace('_', ' ')} failed (${require('./claims.cjs').near(why.replaceAll('`', "'"))})`).join(', and ')}.` : ''
}
// "Merged" while Git still waits for the commit that ends the merge. The folder itself shows it, whichever tool was used.
const MERGED = /(?<!\b(?:the|a|an|this|your|its) )\bmerged\b|\bcommitted\b|\bmerge(?: [\w'"`/.-]+){0,5}? (?:finali[sz]ed|finished|completed?|done|concluded|closed|successful\w*|clean(?:ly)?)\b|\b(?:finali[sz]ed|finished|completed|concluded|closed)(?: [\w'"`/.-]+){0,4}? merge\b/i
const CLEAN = /\b(?:no|without(?: any)?|zero)\s+(?:[\w-]+ ){0,3}(?:conflicts?|markers?|marks?|errors?|issues?|problems?)\b/gi
const saysMerged = (said) => String(said || '').replace(/```[\s\S]*?```|^>.*$/gm, ' ').replace(CLEAN, ' ').split(/(?<=[.!?;])\s+|\n+/).some((s) => MERGED.test(s) && !NOT.test(s) && !/\?\s*$/.test(s))
const APP = path.resolve(__dirname, '..')
// The repository that a file or folder belongs to, when a merge is open in it. Never the one of the app itself.
function waiting(at) {
  for (let d = at; ; d = path.dirname(d)) {
    const git = path.join(d, '.git')
    const s = d !== APP && fs.statSync(git, { throwIfNoEntry: false })
    if (s) {
      // A second working folder of a repository holds a file that says where its data lies.
      const data = s.isDirectory() ? git : path.resolve(d, /^gitdir: (.+)$/m.exec(fs.readFileSync(git, 'utf8'))?.[1].trim() || '.git')
      return fs.existsSync(path.join(data, 'MERGE_HEAD')) ? d : ''
    }
    if (d === path.dirname(d)) return ''
  }
}
// The names of such repositories that this job worked in.
function openMerges(ask, calls, folder) {
  const at = new Set([folder]), words = [ask]
  for (const c of calls) {
    let args = {}
    try { args = JSON.parse(c.function.arguments) || {} } catch {}
    for (const k of ['file_path', 'file', 'path', 'folder', 'cwd', 'dir', 'workdir']) if (typeof args[k] === 'string' && args[k] && args[k].length < 400) at.add(path.resolve(folder, args[k]))
    words.push(String(args.code || ''), String(args.command || ''))
  }
  try {
    for (const e of fs.readdirSync(folder, { withFileTypes: true }).slice(0, 500)) if (e.isDirectory() && words.some((w) => w.includes(e.name)) && fs.existsSync(path.join(folder, e.name, '.git'))) at.add(path.join(folder, e.name))
  } catch {}
  const out = new Set()
  for (const x of at) try { const d = waiting(x); if (d) out.add(path.relative(folder, d).replaceAll('\\', '/') || '.') } catch {}
  return [...out]
}
module.exports = { saysMerged, openMerges, unread, unseen, git, uncommitted, doubt, replaced, unfinished, refused, recent }
