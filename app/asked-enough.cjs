'use strict'
// A small model writes "I go on without asking" and then calls the same question again, because that call is the
// likeliest thing to come next. Once a question of this turn is settled, the engine may not begin that call any more.
const { ANSWERED, OWN_QUESTION, NEEDLESS, confirms } = require('./file-access.cjs')
const NAME = 'ask_user_question', text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((x) => x.text || '').join(''))
function settled(messages) {
  // The app adds reminders of its own as messages of the user, so a turn is found by the last answer in words.
  const from = messages.findLastIndex((m) => m.role === 'assistant' && !m.tool_calls?.length), said = messages.slice(from + 1).filter((m) => m.role === 'tool').map(text)
  return said.some((s) => s.includes(ANSWERED) || s.includes(NEEDLESS)) || said.filter((s) => s.includes(OWN_QUESTION)).length >= 2
}
// "Excel for our trip: hotel 620, train 188 ..." holds everything the file needs. There is nothing to look up or to ask first.
const LOOK = /\b(?:attached|uploaded|existing|from (?:my|the|our)|in (?:my|the|our) (?:folder|project|files?)|file|folder|again|same as|update|change)\b|\.[a-z]{3,4}\b(?!\s*\d)/i
function whole(messages, ask) {
  const from = messages.findLastIndex((m) => m.role === 'assistant' && !m.tool_calls?.length), turn = messages.slice(from + 1)
  if (!ask || ask.length > 1500 || LOOK.test(ask.replace(/\bexcel file\b/gi, '')) || (ask.match(/\d+(?:[.,]\d+)*/g) || []).length < 3) return false
  // Once something was made, looking at it is right.
  return !turn.some((m) => m.tool_calls?.some((c) => !/^(?:ask_user_question|glob|grep|read|ls)$/.test(c.function?.name))) && require('./wanted-kind.cjs').wanted(ask).length > 0
}
// "Profile invoices.csv": the file is there and nobody has looked into it yet. Most questions answer themselves in it.
function unseen(messages, ask, folder) {
  if (!folder || !ask) return false
  const from = messages.findLastIndex((m) => m.role === 'assistant' && !m.tool_calls?.length)
  const calls = messages.slice(from + 1).flatMap((m) => m.tool_calls || []).filter((c) => c.function?.name !== NAME && c.function?.name !== 'glob').length
  return !calls && require('./open-again.cjs').files([{ role: 'user', content: ask }], folder).length > 0
}
const known = new Map()
// The word that begins the name of the tool, as the model at hand cuts it.
async function first(engine, name, signal) {
  const key = `${engine.state?.model || engine.url} ${name}`, begins = name.slice(0, 3)
  if (known.has(key)) return known.get(key)
  const ids = new Set()
  for (const before of ['<function=', '"name": "', 'call:', '']) {
    const { tokens = [] } = (await engine.json('/tokenize', { content: before + name, add_special: false, with_pieces: true }, signal)) || {}
    let at = 0
    for (const t of tokens) {
      const piece = typeof t.piece === 'string' ? t.piece : ''
      // Only a piece that starts exactly with the name. One that also holds the signs before it is a rare cut.
      if (at === before.length && piece.startsWith(begins)) ids.add(t.id)
      at += piece.length
    }
  }
  if (known.size > 60) known.clear()
  known.set(key, [...ids])
  return [...ids]
}
const forbid = (body, ids) => { if (ids.length) body.logit_bias = [...(Array.isArray(body.logit_bias) ? body.logit_bias : []), ...ids.map((id) => [id, false])] }
async function stop(engine, body, messages, ask, signal, folder) {
  const full = whole(messages, ask), names = [...(full || settled(messages) || unseen(messages, ask, folder) ? [NAME] : []), ...(full ? ['glob', 'grep', 'read'] : [])].filter((n) => body.tools?.some((t) => t.function?.name === n))
  const ids = [...new Set((await Promise.all(names.map((n) => first(engine, n, signal)))).flat())]
  forbid(body, ids)
}
// "What is compound interest?", asked aloud: behind its short answer the model of the setup went on with a script, a search or a guide that it saved, 7 times in
// 46 such questions, and nobody had asked for that. So the sign that begins any call is forbidden there. True when the model at hand has such a sign: one that
// it writes in one piece.
const SIGNS = ['<tool_call>', '<|tool_call>', '<|tool_call|>', '[TOOL_CALLS]', '<|python_tag|>']
async function onlyWords(engine, body, signal) {
  const key = `${engine.state?.model || engine.url} any call`
  if (!known.has(key)) {
    const cut = await Promise.all(SIGNS.map((content) => engine.json('/tokenize', { content, add_special: false, parse_special: true }, signal)))
    known.set(key, cut.flatMap((r) => (r?.tokens?.length === 1 ? [r.tokens[0]] : [])))
  }
  forbid(body, known.get(key))
  return known.get(key).length > 0
}
// Somebody who talks with the app may not look at its window, and there a question of the model would wait. Seen on a real PC: the voice stood on "Thinking"
// for minutes. So the question ends the reply, the voice asks it, and what the person says next is the answer. A question that would not be shown anyway goes
// the usual way, where it is turned down, and a step beside the question comes first. Gives back the words, the steps that are left, or nothing.
function inWords(calls, said, wish) {
  const steps = calls.filter((c) => c.function?.name !== NAME)
  if (steps.length === calls.length) return
  if (steps.length) return steps.map((c, index) => ({ ...c, index }))
  const list = calls.flatMap((c) => { try { const { questions: q } = JSON.parse(c.function.arguments); return typeof q === 'string' ? JSON.parse(q) : q } catch { return [] } }).filter((q) => String(q?.question ?? '').trim())
  if (!list.length || require('./wish.cjs').answered(list, wish) || require('./wish.cjs').needless(list, wish) || confirms(list)) return
  // "I shall rename it. What would you like it called?" and then the same question as a call: it is asked once, and only choices that nobody heard yet are added.
  const asked = list.length === 1 && /\?["'*_)\u201d]*\s*$/.test(said || '')
  const words = list.map(({ question, options }) => {
    const ask = String(question).replace(/\s+/g, ' ').trim(), names = (Array.isArray(options) ? options : []).map((o) => String(o?.label ?? o ?? '').replace(/\s*\((?:recommended|default)\)\s*$/i, '').trim()).filter(Boolean)
    // "Red or blue?" holds its choices already, and nobody has to hear "yes or no".
    if (names.length < 2 || names.every((n) => /^(?:yes|no|other)\b/i.test(n) || (asked ? said : ask).toLowerCase().includes(n.toLowerCase()))) return asked ? '' : ask
    if (names.length < 5 && names.join('').length <= 90) return `${asked ? '' : ask.replace(/[\s?.:]+$/, '') + ': '}${names.slice(0, -1).join(', ')} or ${names.at(-1)}?`
    return `${asked ? '' : ask + '\n\n'}- ${names.join('\n- ')}`
  }).filter(Boolean)
  return (said?.trim() && words.length ? '\n\n' : '') + words.join(words.some((w) => w.includes('\n')) ? '\n\n' : ' ')
}
// "costs.csv is there already. Shall I: 1. Replace it, or 2. Keep both files?" Seen on a real PC: in the same step the model wrote over that file, and its old text
// was gone before the person could answer. So a step that asks whether something may be replaced or deleted changes nothing. The question ends the reply.
const LOSES = /\b(?:replac\w*|overwrit\w*|delet\w*|remov\w*|eras\w*|discard\w*|keep (?:both|the old|the existing))\b/i, MAY = /\b(?:shall|should|may|can) (?:i|we)\b|\b(?:would|do) you (?:like|want|prefer|rather)\b|\bwhich (?:one|option|of (?:these|them|the two))\b|\bis (?:that|this|it) (?:ok|okay|fine|all right)\b/i
function waits(calls, said, folder) {
  const all = String(said || '').trim(), at = all.lastIndexOf('?'), from = Math.max(0, all.search(MAY)), asks = all.slice(from, at)
  // "Shall I remove anything else?" comes behind the work, which goes on.
  if (at < 0 || !MAY.test(all.slice(0, at)) || !LOSES.test(all.slice(from)) || /\b(?:anything|to know)\b/i.test(asks)) return false
  // "Should I replace it? Yes, the request says so." is no question to the person. Behind one there is nothing, "(yes/no)" or a list of choices.
  if (!all.slice(at + 1).replace(/^\s*\([^()\n]{1,30}\)/, '').split('\n').every((l) => !/[^\s"'*_)\u201d]/.test(l) || /^\s*(?:[-*\u2022]|\(?(?:\d+|[a-d])[.)])\s/i.test(l))) return false
  return calls.some((c) => /^(?:edit|write|pwsh|bash|run_python)$/.test(c.function?.name) && alters(c, folder))
}
// Does this step change something? A look at a file, a command that only lists and a script that only prints do not.
function alters(call, folder) {
  const name = call.function?.name, calm = require('./harmless.cjs'), a = (() => { try { return JSON.parse(call.function.arguments) || {} } catch { return {} } })()
  if (/^(?:pwsh|bash)$/.test(name)) return !calm.quiet(name, a, folder)
  if (name === 'run_python') return !!a.change || calm.kind(a, folder) !== 'harmless'
  return !require('./tool-gate.cjs').lookupOnly(call)
}
// The model has just called some tools. Did they change something, and did every one of them work that was to? Undefined: no tool was called yet.
const NAY = /^\s*(?:Error: )?(?:the user rejected tool|approval for tool)|^\s*\{"error"/i
function did(messages, folder) {
  const list = require('./claims.cjs').steps(messages)?.list
  if (!list?.length) return
  const acts = list.slice(-messages.findLast((m) => m.tool_calls?.length).tool_calls.length).filter((s) => tries(s, folder))
  return !!acts.length && acts.every(fine)
}
const tries = (s, folder) => alters({ function: { name: s.name, arguments: s.args } }, folder), fine = (s) => s.ok && !NAY.test(s.said)
// One step, as app/claims.cjs lists them: it was to change something, and it has.
const worked = (s, folder) => fine(s) && tries(s, folder)
module.exports = { stop, onlyWords, settled, whole, unseen, inWords, waits, alters, did, worked }
