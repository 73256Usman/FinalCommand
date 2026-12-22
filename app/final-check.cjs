'use strict'
// Small models often finish most of a job, miss one part and still answer "Done".
// Before that answer counts, the app puts the request next to the real files and lets the model
// correct what is missing. Old values that are still in a file are looked up here, not guessed.
const fs = require('node:fs')
const path = require('node:path')
const feedback = require('./file-feedback.cjs')
const intel = require('./harness-intel.cjs')

const ROUNDS = 2
const SIZE = 8000
const FILES = 4
const fixes = new Set(['edit', 'write', 'run_python', 'pwsh', 'bash'])
const NAMED = /(?<![\w\\/:.])((?:[\w-]+[\\/])*[\w-]+\.(?:json|csv|tsv|txt|md|html?|css|jsx?|cjs|mjs|tsx?|py|sql|xml|ya?ml|ini|toml|ps1|sh|svg))\b/gi
const CHANGE = /\b(?:change|edit|update|fix|replace|rename|add|remove|delete|correct|rewrite|set|insert|clean|move)\b/i
const ADVICE = /\b(?:how (?:do|can|would|should|to)|explain|suggest|propose|show me|what would|review only|read only)\b/i
const COUNTS = /\b(?:total|sum|average|mean|median|weight|area|volume|cost|percent\w*|rate|difference|count|calculate|compute|round(?:ed)?|decimals?|convert|growth|margin|tax|interest|how (?:many|much))\b|%/i
const LIMITS = /\b(?:do not|don['’]?t|never|without)\b[^.;!?\n]*/gi

function text(m) {
  return typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n')
}
function parse(value) {
  try {
    return JSON.parse(value || '{}')
  } catch {
    return {}
  }
}
function load(file) {
  try {
    if (!fs.statSync(file).isFile() || fs.statSync(file).size > 400000) return
    const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return value.includes('\0') ? undefined : value
  } catch {}
}
// What this turn did: the changed files with their edits, and whether a script ran.
function work(messages, folder) {
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (start < 0) return null
  const after = messages.slice(start + 1)
  const results = new Map(after.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]))
  const changed = new Map()
  let ran = false
  for (const call of after.flatMap((m) => m.tool_calls || [])) {
    const said = results.get(call.id)
    if (said === undefined || /^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(said)) continue
    const { name } = call.function || {}
    if (name === 'edit' || name === 'write') {
      const input = parse(call.function.arguments)
      if (typeof input.file_path !== 'string') continue
      const file = path.resolve(folder, input.file_path)
      changed.set(file, [...(changed.get(file) || []), ...(name === 'edit' ? [input] : [])])
    } else if (fixes.has(name)) ran = true
  }
  // A follow-up such as "do the same for the other page" only makes sense with what came before it.
  const before = messages.slice(0, start).filter((m) => m.role === 'user' && !/^\s*</.test(text(m))).slice(-2).map((m) => text(m).slice(0, 700))
  return { ask: text(messages[start]), before, changed, ran }
}
function leftovers(file, now, pairs, folder) {
  return pairs.flatMap((p) => {
    const rest = feedback.stale(now, String(p.old_string ?? ''), String(p.new_string ?? ''))
    return rest ? [{ ...rest, name: path.relative(folder, file) }] : []
  })
}
// Numbers in a new file that stand in no source and that no script calculated.
function unproven(now, known) {
  const plain = (s) => s.replace(/(?<=\d),(?=\d{3}\b)/g, '')
  const seen = new Set((plain(known).match(/\d+(?:\.\d+)?/g) || []).map(Number))
  const found = (plain(now).match(/(?<![\w.-])\d+\.\d+(?![\w.])|(?<![\w.-])\d{3,}(?![\w.-])/g) || []).filter((n) => !seen.has(Number(n)))
  return [...new Set(found)].slice(0, 8)
}
// For the person: a renamed word that is still in a changed file. A fact, not a judgement.
function notice(messages, folder) {
  const done = folder && work(messages, folder)
  if (!done) return ''
  const seen = new Set()
  for (const [file, pairs] of done.changed) {
    const now = pairs.length ? load(file) : undefined
    if (now === undefined) continue
    for (const { words, rows, name } of leftovers(file, now, pairs, folder))
      if (!/\d/.test(words) && rows.length <= 5) seen.add(`"${words}" is still in ${name}: ` + rows.map((r) => '`' + r.trim().slice(0, 120).replaceAll('`', "'") + '`').join(', '))
  }
  return seen.size ? '\n\n> **Left unchanged:** ' + [...seen].slice(0, 3).join('. ') : ''
}
// The question for the model, or an empty string when there is nothing to check.
function question(messages, folder, turn) {
  if (!folder || !turn || (turn.finalChecks || 0) >= ROUNDS || turn.userDenied || turn.skippedQuestion) return ''
  const done = work(messages, folder)
  if (!done) return ''
  const { ask, changed, ran } = done
  if (!ask || ask.length > 6000) return ''
  const named = [...new Set([...ask.matchAll(NAMED)].map((m) => m[1]))]
  if (ran)
    for (const f of [...named, ...intel.requestedFiles(ask)]) {
      const file = path.resolve(folder, f)
      if (!changed.has(file) && !/\.(?:py|js|cjs|mjs|ts)$/i.test(f)) changed.set(file, [])
    }
  if (!changed.size) {
    if (ran || !CHANGE.test(ask.replace(LIMITS, '')) || ADVICE.test(ask) || !named.some((f) => fs.existsSync(path.resolve(folder, f)))) return ''
    return 'No file was changed in this turn. If the request asks you to change a file, the work is not done yet: make the change now with a tool call. If it does not, reply only: OK'
  }
  const sources = ran ? '' : messages.filter((m) => m.role === 'user' || m.role === 'tool').map(text).join('\n')
  const guessed = []
  let left = SIZE
  let edits = 0
  const shown = []
  const stale = []
  for (const [file, pairs] of [...changed].slice(0, FILES)) {
    const now = load(file)
    if (now === undefined) continue
    const name = path.relative(folder, file)
    if (!ran && /\.(?:json|csv|tsv|txt|md|xml|ya?ml)$/i.test(name) && COUNTS.test(ask)) guessed.push(...unproven(now, sources))
    edits += pairs.length || 1
    for (const { words, rows } of leftovers(file, now, pairs, folder))
      stale.push(`"${words}" in ${name}:\n` + rows.slice(0, 6).map((r) => r.trim().slice(0, 160)).join('\n'))
    if (now.length > left) continue
    left -= now.length
    shown.push(`${name} now contains:\n<file>\n${now}${now.endsWith('\n') ? '' : '\n'}</file>`)
  }
  if (!shown.length && !stale.length) return ''
  if (guessed.length)
    return `The numbers ${guessed.join(', ')} were written without running a calculation, so they are not proven. Calculate them from the source files with run_python and print the results. If the script shows other numbers, correct the file in the same script.`
  // One plain change with nothing left over needs no second look.
  if (edits === 1 && !stale.length && ask.length < 200 && !/,|;|\band\b|\b(?:every|all|both|each)\b/i.test(ask)) return ''
  return (
    '' + shown.join('\n') +
    (stale.length ? '\nOld text that you replaced elsewhere is still here:\n' + [...new Set(stale)].slice(0, 4).join('\n') + '\nFor each of these lines, ask: is this line now out of date because of the request? If so, it was missed and must be changed too. Leave a line only if it is about something else or the request says it stays.' : '') +
    '\nCompare this with every part of the request, and look for old text that should have been changed. If anything is missing or wrong, fix it now with a tool call. If everything is right, reply only: OK'
  )
}
async function run(engine, body, sent, { folder, turn, signal, room }) {
  const ask = question(body.messages, folder, turn)
  if (!ask || room < ask.length / 3 + 900) return null
  turn.finalChecks = (turn.finalChecks || 0) + 1
  const done = work(body.messages, folder)
  const request = {
    ...body,
    // A fresh view: only the request and the files. With its own history in sight, a small model
    // defends what it did. The rules and tools stay in front, so they are not read again.
    messages: [
      ...sent.messages.slice(0, sent.messages[0]?.role === 'system' ? 1 : 0),
      {
        role: 'user',
        content:
          (done.before.length ? 'Earlier requests in this chat, already handled:\n<earlier>\n' + done.before.join('\n---\n') + '\n</earlier>\n' : '') +
          'Another assistant worked on this request:\n<request>\n' + done.ask +
          '\n</request>\nYou check the result and correct it. ' + ask,
      },
    ],
    tool_choice: 'auto',
    parallel_tool_calls: false,
    stream: false,
    temperature: 0,
    // Without a moment to think, a small model approves everything.
    chat_template_kwargs: { enable_thinking: true },
    reasoning_budget_tokens: 500,
  }
  delete request.stream_options
  const reply = await engine.json('/v1/chat/completions', request, signal)
  const calls = reply?.choices?.[0]?.message?.tool_calls
  // Only a correction counts. Another look at the file changes nothing.
  if (calls && !fixes.has(calls[0]?.function?.name)) return { usage: reply.usage }
  return reply
}
module.exports = { question, notice, run }
