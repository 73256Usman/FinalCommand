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
function silent(name, input, said, folder, since) {
  if (!/^(?:pwsh|bash)$/.test(name) || !/^\s*\(no output\)\s*$/.test(said) || !since || !folder) return ''
  const command = String(input.command || '')
  if (ELSEWHERE.test(command) || /[a-z]:[\\/]/i.test(command.replaceAll(folder, ''))) return ''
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
function circles(turn, name, input, said, goals = []) {
  if (name !== 'run_python') return ''
  const of = new Set((String(input.code || '').match(/[\w .()-]+\.(?!py\b)[a-z][a-z0-9]{1,5}(?=["'])/gi) || []).map((s) => s.trim().toLowerCase()))
  // A result that is not written yet is not what the script fails at.
  for (const g of goals) of.delete(base(g))
  if (!of.size) return ''
  const tries = (turn.circles ??= new Map())
  if (/"exitCode":\s*0\b/.test(said)) { for (const f of of) tries.delete(f); return '' }
  const error = [...said.replace(/\\r?\\n/g, '\n').replace(/\\"/g, '"').matchAll(/^([\w.]*(?:Error|Exception|Warning)): ?(.*)$/gm)].at(-1)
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
  return `\n${list.length} scripts in a row failed at ${most}. So far: ${[...new Set(list)].slice(-4).join(' | ')}. Do not vary the same idea again. First run a script of three lines that only prints type(x), the first 80 bytes and, for an archive, the list of names. Then choose the way that fits what is really there.`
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
    const found = wrong.defects(file, { about: flaw.about, twin: flaw.twin })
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
  if (!/^(?:write|edit)$/.test(name) && !/"fileChanges":\s*\["(?:created|changed|moved)/.test(said)) return ''
  const { OPEN, added } = require('./added.cjs')
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(typeof m.content === 'string' ? m.content : m.content?.[0]?.text || ''))
  const more = added(messages.slice(start + 1)).at(-1)
  if (!more) return ''
  if (turn.later?.of !== more) turn.later = { of: more, said: 0 }
  if (turn.later.said++ >= 4) return ''
  return `\nThe person added later, and it counts more than the first request: "${more.length > 400 ? more.slice(0, 400) + '…' : more}". Check that the file you just wrote follows it.`
}
module.exports = { circles, later, touched, silent, absent, remember, pending }
