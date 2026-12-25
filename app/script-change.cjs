'use strict'
// A long script with one wrong line used to be written again as a whole, thousands of tokens for one word.
// The model now sends only the lines that change. The app puts them into the last script, so every check and
// permission sees the complete script, and the model keeps reading its own short call.
const STUB = '# this change could not be made'
const NAME = 'run_python'
const LONG = 25
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const parse = (v) => { try { return JSON.parse(v || '{}') } catch { return {} } }
const source = (a) => (typeof a?.code === 'string' ? a.code : typeof a?.script === 'string' ? a.script : typeof a?.source === 'string' ? a.source : '')
const bare = (s) => s.trim().replace(/\s+/g, ' ')

function last(messages) {
  for (let i = messages.length - 1; i >= 0; i--)
    for (const c of [...(messages[i].tool_calls || [])].reverse()) {
      if (c.function?.name !== NAME) continue
      const a = parse(c.function.arguments), code = source(a)
      if (code.startsWith(STUB)) continue
      return code ? { code, args: a } : { file: a.file || a.path || a.file_path }
    }
  return null
}
// Where a piece of text stands. Spaces at the start of lines may differ, as in a line copied from an error message.
function places(code, old) {
  const found = []
  for (let at = code.indexOf(old); at >= 0 && old; at = code.indexOf(old, at + old.length)) found.push([at, at + old.length, ''])
  if (found.length) return found
  const want = old.split('\n').map(bare)
  while (want.length && !want[0]) want.shift()
  while (want.length && !want.at(-1)) want.pop()
  if (!want.length) return found
  const lines = code.split('\n')
  let at = 0
  const starts = lines.map((l) => { const s = at; at += l.length + 1; return s })
  for (let i = 0; i + want.length <= lines.length; i++)
    if (want.every((w, k) => bare(lines[i + k]) === w)) {
      const end = i + want.length - 1
      found.push([starts[i], starts[end] + lines[end].length, /^\s*/.exec(lines[i])[0]])
    }
  return found
}
function near(code, old) {
  // Two lines are alike when they share most of their pairs of letters.
  const pairs = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
  const want = pairs(bare(old.trim().split('\n')[0]).toLowerCase())
  let best = [0, '']
  code.split('\n').forEach((l, i) => {
    const own = pairs(bare(l).toLowerCase()), score = (2 * [...own].filter((p) => want.has(p)).length) / (own.size + want.size || 1)
    if (score > best[0]) best = [score, `line ${i + 1}: ${l.trim().slice(0, 200)}`]
  })
  return best[0] > 0.5 ? ` The closest is ${best[1]}` : ''
}
// The edit tool calls the two texts old_string and new_string, and small models mix the names up.
const WAS = ['old', 'old_string', 'old_text', 'old_code', 'old_line', 'from', 'find', 'search', 'before', 'original'], NOW = ['new', 'new_string', 'new_text', 'new_code', 'new_line', 'to', 'replace', 'replacement', 'with', 'after']
const pick = (c, names) => { const k = names.find((n) => typeof c?.[n] === 'string'); return k ? c[k].replace(/\r\n?/g, '\n') : '' }
// All changes are made or none, so a script is never half corrected.
function apply(code, changes) {
  let out = code
  for (const [i, c] of changes.entries()) {
    // An error names the line, so some models give its number instead of its text.
    const row = Number(c?.line ?? c?.line_number), now = pick(c, NOW), which = changes.length > 1 ? `Change ${i + 1}` : 'The change', lines = out.split('\n')
    const numbered = !pick(c, WAS) && now && row > 0 && lines.length === code.split('\n').length ? lines[row - 1] || '' : '', old = pick(c, WAS) || numbered
    if (!old.trim()) return { problem: `${which} has no old text${c && typeof c === 'object' ? ` (it only holds ${Object.keys(c).slice(0, 5).join(', ') || 'nothing'})` : ''}. Send change: [{"old": "the line as it stands in the script now", "new": "the corrected line"}].` }
    const start = numbered && lines.slice(0, row - 1).reduce((n, l) => n + l.length + 1, 0), at = numbered ? [[start, start + old.length, /^\s*/.exec(old)[0]]] : places(out, old)
    if (!at.length) return { problem: `${which}: this text does not stand in the last script: ${old.trim().slice(0, 160)}.${near(out, old)}` }
    if (at.length > 1) return { problem: `${which}: this text stands ${at.length} times in the script. Give the line before it too: ${old.trim().slice(0, 160)}` }
    let [from, to, indent] = at[0]
    // One line copied without the spaces before it, and several lines in its place: are those counted from the
    // start of the line or from here? Python gives the answer: what follows a colon stands deeper.
    const before = /(?:^|\n)([ \t]+)$/.exec(out.slice(0, from))?.[1]
    if (!indent && before && !old.includes('\n') && now.includes('\n')) {
      const rows = now.split('\n').map((l, k) => (k ? l : before + l)).filter((l) => l.trim()), depth = (l) => /^\s*/.exec(l)[0].length
      if (rows.some((l, k) => k && (depth(l) < before.length || (/:\s*(?:#.*)?$/.test(rows[k - 1]) && depth(l) <= depth(rows[k - 1]))))) (indent = before), (from -= before.length)
    }
    let piece = now
    if (indent) {
      const own = /^[ \t]*/.exec(now)[0]
      piece = now.split('\n').map((l) => (l.trim() ? indent + (l.startsWith(own) ? l.slice(own.length) : l.trimStart()) : l)).join('\n')
    }
    out = out.slice(0, from) + piece + out.slice(to)
  }
  return out === code ? { problem: 'The new text is the same as the old one, so nothing would change.' } : { code: out }
}
const stub = (why) => `${STUB}\nimport sys\nsys.exit(${JSON.stringify(why + ' Nothing was run.')})\n`
/** Turns a call with "change" into one with the complete script. */
function expand(call, messages, small) {
  if (call?.function?.name !== NAME) return
  const args = parse(call.function.arguments)
  if (!Object.hasOwn(args, 'change') && !source(args) && !(args.file || args.path || args.file_path) && pick(args, WAS) && pick(args, NOW)) args.change = { old: pick(args, WAS), new: pick(args, NOW) }
  if (!Object.hasOwn(args, 'change')) {
    const no = source(args) && refuse(source(args), messages)
    if (!no) return
    if (small.size >= 3000) small.delete(small.keys().next().value)
    // The model reads its own long script as one line. It was not run, so nothing of it is needed.
    small.set(call.id, JSON.stringify({ code: '# one script for ' + bundle(source(args)).join(', ') }))
    call.function.arguments = JSON.stringify({ code: stub(no) })
    return
  }
  let change = args.change
  if (typeof change === 'string') change = parse(change)
  change = Array.isArray(change) ? change : [change]
  const { change: _, ...rest } = args
  if (source(args)) {
    call.function.arguments = JSON.stringify(rest)
    return
  }
  const before = last(messages)
  const made = !before
    ? { problem: 'There is no earlier script in this chat. Send the script in "code".' }
    : before.file
      ? { problem: `The last run was the file ${before.file}. Change it with edit and run it again with "file".` }
      : apply(before.code, change)
  const code = made.code ?? stub(made.problem + ' The script is still as it was.')
  if (small.size >= 3000) small.delete(small.keys().next().value)
  small.set(call.id, call.function.arguments)
  const kept = before?.args ? { cwd: before.args.cwd, args: before.args.args, timeoutMs: before.args.timeoutMs } : {}
  call.function.arguments = JSON.stringify({ ...kept, ...rest, code })
}
/** The model sees the call as it wrote it. */
function view(messages, small) {
  if (!small?.size) return messages
  return messages.map((m) =>
    m.tool_calls?.some((c) => small.has(c.id))
      ? { ...m, tool_calls: m.tool_calls.map((c) => (small.has(c.id) ? { ...c, function: { ...c.function, arguments: small.get(c.id) } } : c)) }
      : m,
  )
}
// The files that a script makes, in its order.
const MAKES = /(?:\bopen\(\s*[rfb]*(['"])([^'"\n]+\.\w{1,5})\1\s*,\s*(?:mode\s*=\s*)?['"][wax]|\b(?:save\w*|to_\w+|output|write_\w+|ZipFile|Workbook)\(\s*[rfb]*(['"])([^'"\n]+\.\w{1,5})\3|\bPath\(\s*[rfb]*(['"])([^'"\n]+\.\w{1,5})\5\s*\)\.write_)/g
// Begin with what the request names first.
const inOrder = (list, ask) => {
  const low = String(ask || '').toLowerCase(), at = (f) => { const n = low.indexOf(f.toLowerCase()); return n < 0 ? Infinity : n }
  return list.map((f, i) => [at(f), i, f]).sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0])).map((x) => x[2])
}
const makes = (code) => [...new Set([...code.matchAll(MAKES)].map((m) => (m[2] || m[4] || m[6]).replace(/\\+/g, '/').split('/').at(-1)))]
// One script for many results at once. When one part of it is guessed wrong, all that follows is wrong too.
const MANY = 4, WIDE = 100
const bundle = (code) => { const list = code.split('\n').length >= WIDE ? makes(code) : []; return list.length >= MANY ? list : null }
const AGAIN = 'results at once again'
const apart = (list) => `Make one result per script, at most about 40 lines: first only ${list[0]}. Look at its source before that, so that nothing about it is guessed, print the values and compare them with the source. Only when ${list[0]} is right, go on with ${list[1]}.`
// The last script failed like this and the next one is built the same way.
function refuse(code, messages) {
  const some = bundle(code)
  if (!some) return ''
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m))), list = inOrder(some, require('./places.cjs').typed(text(messages[start])))
  const own = messages.slice(Math.max(0, start)), results = new Map(own.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]))
  const scripts = own.flatMap((m) => m.tool_calls || []).filter((c) => c.function?.name === NAME).map((c) => ({ code: source(parse(c.function.arguments)), said: results.get(c.id) || '' }))
  if (scripts.filter((s) => s.code.startsWith(STUB) && s.code.includes(AGAIN)).length >= 2) return ''
  const wide = scripts.filter((s) => bundle(s.code)).at(-1)
  if (!wide || !/^\{"exitCode":-?[1-9]/.test(wide.said)) return ''
  return `This script makes ${list.length} ${AGAIN}, and the last one like it failed. ${apart(list)}`
}
// How to go on after a failed long script, with its own wrong line as the example.
function hint(code, said, ask) {
  const lines = code.split('\n')
  // A long script that ran but found nothing is written again just like one that failed.
  // Nothing found can be the right result, so that remark only says how a change would be sent.
  const failed = /^\{"exitCode":-?[1-9]/.test(said), none = !failed && !/matched nothing in \d+ tr/.test(said) && /stayed empty: (?:the condition|none of)/.test(said), hollow = /matched nothing in \d+ tr|is right: it fits \d+ place|stayed empty/.test(said)
  if (lines.length < LONG || code.startsWith(STUB) || !(failed || hollow)) return ''
  const list = failed && bundle(code) && inOrder(bundle(code), ask)
  if (list) return `\nThis script makes ${list.length} results at once (${list.slice(0, 8).join(', ')}). Do not repair it as a whole. ${apart(list)}`
  const n = [...said.matchAll(/run-[0-9a-f-]{36}\.py\\?", line (\d+)/g)].at(-1)?.[1]
  const line = failed && n && lines[n - 1]?.trim()
  const old = line && line.length < 220 ? line : 'the line as it is now'
  return `\n${failed ? 'Do not write this script again.' : none ? 'If the condition has to change, do not write this script again.' : 'To correct this script, do not write it again.'} Send only what changes, as many places as needed: run_python ${JSON.stringify({ change: [{ old, new: 'the corrected line' }] })}. The rest stays and the whole script runs again.`
}
// "Guests: 0" in every run while other lines are repaired. All that follows is built on nothing.
const EMPTY = /^[^\n:=]{2,60}[:=]\s*(?:0(?:\.0+)?|\{\}|\[\]|\(\)|set\(\)|None|nan|''|"")\s*$/i
// Here nothing found is good news.
const GOOD = /err|miss|diff|fail|problem|duplicat|mismatch|left|unmatched|issue|remain|warn|gap|wrong|invalid|conflict|check|delta|discrep|unknown|open|skip|lost|broken|bad|extra|orphan|overdue|unpaid/i
const empties = (said) => {
  const o = /"stdout":"((?:\\.|[^"\\])*)"/.exec(said)?.[1]
  return o ? [...new Set(o.split(/(?:\\r)?\\n/).map((l) => l.trim()).filter((l) => EMPTY.test(l) && !GOOD.test(l)))] : []
}
/** @param {string[]} results outputs of the scripts of this job, the newest last */
function stillEmpty(results) {
  const now = empties(results.at(-1) || '')
  if (!now.length) return ''
  let n = 1, same = now
  for (let i = results.length - 2; i >= 0; i--) {
    const both = same.filter((l) => empties(results[i]).includes(l))
    if (!both.length) break
    same = both
    n++
  }
  if (n < 2 || (n > 2 && n % 3)) return ''
  return `\nStill empty after ${n} runs: ${same.slice(0, 5).join('; ')}. If the source holds such things, the part that reads them finds nothing, and all that follows is built on that. Correct it first: print a few lines of the source as the script sees them, then match exactly that.`
}
module.exports = { expand, view, hint, stillEmpty, apply, last, STUB }
