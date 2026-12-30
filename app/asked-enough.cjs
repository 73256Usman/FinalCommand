'use strict'
// A small model writes "I go on without asking" and then calls the same question again, because that call is the
// likeliest thing to come next. Once a question of this turn is settled, the engine may not begin that call any more.
const { ANSWERED, OWN_QUESTION, NEEDLESS } = require('./file-access.cjs')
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
module.exports = { stop, onlyWords, settled, whole, unseen }
