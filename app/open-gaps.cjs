'use strict'
// What a job must not lose sight of: a result with holes that it called done, a command that did nothing,
// and tools that were already found missing. A small model reads such a remark once and moves on.
const fs = require('node:fs')
const path = require('node:path')
const base = (s) => String(s).replace(/\\+/g, '/').split('/').at(-1).toLowerCase()
const SKIP = /^(?:node_modules|\.git|__pycache__|\.venv|\$RECYCLE\.BIN)$/i

// True when any file or folder changed since that time. Null when the folder is too large to say.
function touched(folder, since, most = 4000) {
  const todo = [folder]
  let left = most
  while (todo.length) {
    const dir = todo.pop()
    let list
    try {
      if (fs.statSync(dir).mtimeMs >= since) return true
      list = fs.readdirSync(dir, { withFileTypes: true })
    } catch { continue }
    for (const e of list) {
      if (!left--) return null
      const full = path.join(dir, e.name)
      if (e.isDirectory()) { if (!SKIP.test(e.name)) todo.push(full) }
      else try { if (fs.statSync(full).mtimeMs >= since) return true } catch {}
    }
  }
  return false
}
// Commands that work somewhere else than in files of the project.
const ELSEWHERE = /\b(?:git|gh|winget|npm|npx|pip|reg|setx|start|Start-\w+|Stop-\w+|Set-ItemProperty|Set-Service|Set-Clipboard|taskkill|net|sc|schtasks|Register-\w+|Import-Module|Test-\w+)\b/i
// A copy gets every date of its source, so a copy over an older file looked like nothing, and the model built the file by hand. One that fails says so, unless a wildcard found nothing or errors are switched off.
const COPIED = /(?:^|[;&|{(\n])\s*(?:Copy-Item|cpi|cp|copy|xcopy|robocopy)\s/i
function silent(name, input, said, folder, since) {
  if (!/^(?:pwsh|bash)$/.test(name) || !/^\s*\(no output\)\s*$/.test(said) || !since || !folder) return ''
  const command = String(input.command || '')
  // A file with tests that is started like a program only defines them. No output is then no success.
  const tests = /\bpy(?:thon)?(?:\.exe)?['"]?\s+(?:-\w\s+)*['"]?([^\s'"|;&]*test[^\s'"|;&]*\.py)['"]?\s*$/i.exec(command)?.[1]
  if (tests) {
    let code = ''
    for (const at of [input.cwd, folder]) try { code ||= fs.readFileSync(path.resolve(folder, String(at || '.'), tests), 'utf8') } catch {}
    if (/^\s*(?:async )?def test/m.test(code) && !/__main__/.test(code)) return `\nNo test ran: ${tests} only defines its tests and never starts them, so this says nothing about the code. Run them with: python -m ${/unittest/.test(code) ? 'unittest' : 'pytest'} ${tests}`
  }
  if (ELSEWHERE.test(command) || (COPIED.test(command) && !/[*?]|SilentlyContinue|\bIgnore\b|2>/i.test(command)) || /[a-z]:[\\/]/i.test(command.replaceAll(folder, ''))) return ''
  return touched(folder, since - 50) === false
    ? '\nThis command printed nothing and no file in the project was created or changed by it. So it had no effect. Do not report it as done. Do this step in another way.' : ''
}

// Programs and modules that are not there. After the second try for one of them the whole list is said.
const ABSENT = [
  /The term '([^'\r\n]{1,60})' is not recognized/g,
  /No module named '([\w.]{1,60})'/g,
  /'([\w.-]{1,40})' is not recognized as an internal/g,
  /([\w.-]{1,40}): command not found/g,
]
function absent(turn, name, said) {
  if (!/^(?:run_python|pwsh|bash)$/.test(name)) return ''
  const gone = (turn.absent ??= new Map()), now = new Set()
  for (const find of ABSENT) for (const m of said.replace(/\\?"/g, '"').matchAll(find)) now.add(m[1].split('.')[0].toLowerCase())
  let again = ''
  for (const n of now) {
    const times = (gone.get(n) || 0) + 1
    gone.set(n, times)
    if (times > 1) again = n
  }
  return again
    ? `\n${again} was already missing before, and it will not appear by trying again. Missing on this PC, as this job has seen: ${[...gone.keys()].slice(0, 12).join(', ')}. For Word, PDF, HTML and Markdown use convert_document, doc_analytics convert_doc, or in Python: import docx2pdf; docx2pdf.convert("a.docx", "a.pdf"). For the rest use a module that did work in this job.` : ''
}

// One script after the other fails at the same file. Each error is new, the idea stays the same.
// A script that ends without an error and finds nothing has failed as well, only more quietly.
function hollow(said) {
  const files = /"fileChanges":\s*\[(.*?)\]\s*(?:,\s*"\w+":|\})/s.exec(said)?.[1] || ''
  const made = files.match(/"(?:created|changed|replaced)[^"]*"/g) || []
  if (made.some((x) => !/\(an empty (?:object|list|file)|\(0 (?:rows|bytes)/.test(x))) return 'made'
  const out = (/"stdout":\s*"((?:[^"\\]|\\.)*)"/.exec(said)?.[1] ?? '').replace(/\\[rnt]/g, ' ').trim()
  return /^(?:(?:\{\}|\[\]|\(\)|set\(\)|None|nan|0(?:\.0+)?)\s*)*$/.test(out) ? 'empty' : 'shown'
}
function circles(turn, name, input, said, goals = [], open = []) {
  if (name !== 'run_python') return ''
  const of = new Set((String(input.code || '').match(/[\w .()-]+\.(?!py\b)[a-z][a-z0-9]{1,5}(?=["'])/gi) || []).map((s) => s.trim().toLowerCase()))
  // A result that is not written yet is not what the script fails at.
  for (const g of goals) of.delete(base(g))
  if (!of.size) return ''
  const tries = (turn.circles ??= new Map())
  const end = /"exitCode":\s*0\b/.test(said) && hollow(said)
  if (end === 'made') { for (const f of of) tries.delete(f); return '' }
  // Something was printed. That may be the way out, or only one more look at the same text.
  if (end === 'shown') { for (const f of of) { const list = tries.get(f); if (list) list.length > 2 ? list.splice(0, 2) : tries.delete(f) } return '' }
  const error = end ? [0, 'No error', 'but nothing was found, the result was empty'] : [...said.replace(/\\r?\\n/g, '\n').replace(/\\"/g, '"').matchAll(/^([\w.]*(?:Error|Exception|Warning)): ?(.*)$/gm)].at(-1)
  if (!error) return ''
  let most = ''
  for (const f of of) {
    const list = tries.get(f) || []
    list.push(`${error[1]}: ${error[2].slice(0, 90)}`)
    tries.set(f, list)
    if (list.length > (tries.get(most)?.length || 0)) most = f
  }
  const list = tries.get(most)
  if (list.length < 4 || list.length % 4) return ''
  const so = `\n${list.length} scripts ${end || list.some((x) => x.startsWith('No error')) ? 'got nothing out of' : 'in a row failed at'} ${most}. So far: ${[...new Set(list)].slice(-4).join(' | ')}. `
  const here = (String(input.code) + said).toLowerCase()
  const next = open.filter((g) => base(g) !== most && !here.includes(base(g)))
  if (list.length >= 8 && next.length)
    return so + `Leave this part open now, it has cost enough. Go on with ${next.slice(0, 3).join(', ')}${next.length > 3 ? ` and then the other ${next.length - 3} open files` : ''}. Come back to ${most} at the very end, and say so in your answer if it stays open.`
  return so + `Do not vary the same idea again. First run a script of three lines that only prints type(x), the first 80 bytes and, for an archive, the list of names. Then choose the way that fits what is really there.`
}

// What a search in a document already said about a word, for the moment when its value is left empty after all.
const plainName = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
function answers(turn, name, said) {
  if (name !== 'doc_analytics' || !turn) return
  const known = (turn.answers ??= new Map())
  for (const m of said.replace(/\\n/g, '\n').replace(/\\"/g, '"').matchAll(/^"([^"\n]{2,80})": ([^\n]*)\n- ([^\n]{10,})/gm))
    if (known.size < 300 || known.has(plainName(m[1]))) known.set(plainName(m[1]), m[3].slice(0, 260))
}
function unused(turn, found) {
  const known = turn?.answers
  if (!known?.size) return ''
  const names = found.flatMap((s) => [.../has no value in \d+ of \d+ entries \(([^)]*)\)/.exec(s)?.[1].split(/,\s*| and /) || [], .../^"([^"]+)" has no value in/.exec(s)?.slice(1) || []])
  const out = names.map((n) => [n, known.get(plainName(n))]).filter(([, s]) => s)
  return out.length ? ` An earlier search of this job did find something for it. ${out.slice(0, 5).map(([n, s]) => `${n}: ${s}`).join(' | ')}` : ''
}
// Rows about files that were listed and never opened. Whatever stands in such a row was made up.
// "# Prices from terms.pdf (page 1)" above typed numbers, and nothing has ever read terms.pdf.
const CREDIT = /\b(?:from|in|per|see|source|according to|based on|taken from|read (?:from|in)|listed in)\b[^\n]{0,40}?([\w()-][\w ()-]*\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|rtf|csv|tsv|json|txt|md|mbox|eml|msg|html?|png|jpe?g))\b/i
function credited(turn, input, calls, folder) {
  const code = String(input.code || '')
  if (!turn || !code) return ''
  const told = (turn.credited ??= new Set())
  const lines = code.split('\n'), bare = lines.map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n').toLowerCase()
  for (const [i, l] of lines.entries()) {
    const m = CREDIT.exec(/(?:^|\s)#(.*)$/.exec(l)?.[1] || '')
    if (!m) continue
    // The last words before the dot belong to the name. Which ones, only the folder knows.
    const file = m[1].trim().split(' ').at(-1).toLowerCase()
    if (told.has(file) || bare.includes(file)) continue
    const typed = [l.replace(/#.*$/, ''), ...lines.slice(i + 1, i + 8)].join('\n').match(/[=:(\[,]\s*-?\d+(?:\.\d+)?\b/g) || []
    if (!typed.length) continue
    const ext = file.split('.').at(-1)
    const looked = calls.some((c) => { const a = String(c.function?.arguments || '').toLowerCase().replace(/(^|\s|\\n)#[^\n\\]*/g, ' '); return !/^(?:glob|todo_write|more_tools)$/.test(c.function?.name) && (a.includes(file) || (/^(?:run_python|pwsh|bash|grep)$/.test(c.function?.name) && ALL.test(a) && (a.includes('*.' + ext) || a.includes('*"') || a.includes("*'")))) })
    if (looked) continue
    told.add(file)
    return `\nMade up? A comment in this script says that its values come from ${file}, but no step of this job has read that file. Typed numbers are then only a guess. Find the real ones first: doc_analytics extract_doc with find, or in the script from read_any import find; find(path, "words to look for"). Then use what stands there.`
  }
  return ''
}
const ALL = /\b(?:listdir|scandir|glob|rglob|iterdir|walk|Get-ChildItem|gci|dir|ls)\b|\*/
function unopened(lists, input, name, calls) {
  const code = String((name === 'write' ? input.content : input.code) || '')
  if (!code || (name === 'run_python' && ALL.test(code))) return ''
  for (const l of lists) {
    if (l.accused || l.opened.size < 3) continue
    const left = l.files.filter((x) => !l.opened.has(x))
    if (!left.length || left.length > l.files.length * 0.7) continue
    const mine = left.filter((x) => {
      const b = base(x), stem = b.replace(/\.[^.]+$/, '')
      if (stem.length < 2 || /^\d$/.test(stem) || code.toLowerCase().includes(b)) return false
      const s = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?:^|[\\n"'])${s}(?:["',;\\t|]|\\s*:)`, 'i').test(code)
    })
    // The others have to stand there in the same way, so that the names are really those of the files.
    const known = [...l.opened].filter((x) => code.toLowerCase().includes(base(x).replace(/\.[^.]+$/, ''))).length
    if (!mine.length || known < 3) continue
    const dir = (x) => String(x).replace(/\\+/g, '/').split('/').at(-2)?.toLowerCase()
    if (calls.some((c) => { const a = String(c.function?.arguments || '').toLowerCase(); return /^(?:run_python|pwsh|bash)$/.test(c.function?.name) && (mine.some((x) => a.includes(base(x))) || (ALL.test(a) && dir(mine[0]) && a.includes(dir(mine[0])))) })) continue
    l.accused = true
    return `\nInvented? This writes rows for ${mine.slice(0, 12).map(base).join(', ')}, but ${mine.length > 1 ? 'these files were' : 'this file was'} never opened in this job. Open ${mine.length > 1 ? 'them' : 'it'} now and put in what really stands there. Do not guess it from the other rows.`
  }
  return ''
}

// Results with holes. They come back when the job wants to move on, and every few steps, until they are filled or explained.
function remember(turn, file, found, given) {
  const open = (turn.flaws ??= new Map())
  if (found.length) open.set(file, { said: 0, steps: 0, ...open.get(file), at: mtime(file), ...given })
  else open.delete(file)
}
const mtime = (f) => { try { return fs.statSync(f).mtimeMs } catch { return 0 } }
const claimsDone = (name, input) => name === 'todo_write' && /"(?:completed|done)"/.test(JSON.stringify(input))
function pending(turn, name, input, folder) {
  const open = turn.flaws
  if (!open?.size) return ''
  const wrong = require('./defects.cjs'), out = [], done = claimsDone(name, input)
  for (const [file, flaw] of open) {
    flaw.steps++
    if (flaw.said >= 3 || !(done ? flaw.steps > 1 || !flaw.said : flaw.steps % 8 === 0)) continue
    const found = wrong.defects(file, { about: flaw.about, twin: flaw.twin, asked: flaw.asked, sources: flaw.sources })
    if (!found.length) { open.delete(file); continue }
    flaw.said++
    flaw.steps = 0
    out.push(`${folder ? path.relative(folder, file).replaceAll('\\', '/') : base(file)} ${found.slice(0, 3).join(', and ')}`)
    if (out.length === 3) break
  }
  return out.length ? `\nNot done yet: ${out.join('. ')}. Open the source for exactly these rows, read how the value is written there, and fill it in before you go on. Leave it empty only if the source really has none, and then say so in the answer.` : ''
}
// What the person added while the job runs is far up after a few steps, and an old plan comes back.
function later(turn, messages, name, said) {
  if (!/^(?:write|edit)$/.test(name) && !/"fileChanges":\s*\["(?:created|changed|moved|kept)/.test(said)) return ''
  const { OPEN, added } = require('./added.cjs')
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(typeof m.content === 'string' ? m.content : m.content?.[0]?.text || ''))
  const more = added(messages.slice(start + 1)).at(-1)
  if (!more) return ''
  if (turn.later?.of !== more) turn.later = { of: more, said: 0 }
  if (turn.later.said++ >= 4) return ''
  return `\nThe person added later, and it counts more than the first request: "${more.length > 400 ? more.slice(0, 400) + '…' : more}". Check that the file you just wrote follows it.`
}
// "Add milk to the list on taskpad.app": the model wrote it into its own list of tasks, ticked it off there and said that it was done.
const PLANS = /^(?:todo_write|more_tools|skill|ask_user_question)$/
function planned(name, messages, asking, at, ask) {
  if (name !== 'todo_write' || messages.slice(asking + 1, at).some((m) => m.tool_calls?.some((c) => !PLANS.test(c.function?.name)))) return ''
  const { spelled, links } = require('./web-way.cjs')
  let site = links(spelled(ask))[0]?.hostname
  if (!site) {
    // The step before this request was one on a page, so "add milk as well" may mean that page.
    const names = new Map(messages.slice(0, asking).flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function?.name])), last = messages.slice(0, asking).findLast((m) => m.role === 'tool')
    const said = last && names.get(last.tool_call_id) === 'web_browser' && (typeof last.content === 'string' ? last.content : (last.content || []).map((p) => p.text || '').join('\n'))
    site = said && links(/(?:^|\n)(https?:\/\/\S+)(?=\n|$)/.exec(said)?.[1] || '')[0]?.hostname
  }
  return site ? `\nThis is only your own list of tasks, and nothing on ${site.replace(/^www\./, '')} has changed by it. If the request means that site, do it there now with web_browser, and say that it is done only when the page shows it.` : ''
}
module.exports = { credited, answers, unused, unopened, circles, later, touched, silent, absent, remember, pending, planned }
