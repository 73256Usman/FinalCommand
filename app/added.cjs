'use strict'
// What the person adds while a job is running. It stands behind the steps done so far, so taken as "the last message"
// it would push the job itself out of sight. It is marked as an addition, and the request stays the request.
const OPEN = '<added-by-person>', CLOSE = '</added-by-person>'
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const real = (m) => m?.role === 'user' && !/^\s*</.test(text(m))
const seen = new Map()
// The harness says these in the voice of the person. They are remarks of the app, not a wish of the person.
const OWN = /^\s*(?:You are repeating the exact same tool call with identical arguments|Repeated tool call detected:\n)/
function own(messages) {
  for (const m of messages) {
    if (m?.role !== 'user' || !OWN.test(text(m))) continue
    m.content = `<system-reminder>${text(m).trim()}</system-reminder>`
  }
}
// Many chat formats drop all earlier thinking as soon as another message of the person follows, and then the whole
// prompt has to be read again. A remark of the app therefore goes to the end of the result before it.
function fold(messages) {
  if (!messages?.some((m, i) => i && m.role === 'user' && messages[i - 1].role === 'tool' && /^\s*<system-reminder>/.test(text(m)))) return messages
  const out = []
  for (const m of messages) {
    const last = out.at(-1)
    if (m.role === 'user' && last?.role === 'tool' && typeof last.content === 'string' && typeof m.content === 'string' && /^\s*<system-reminder>/.test(m.content))
      out[out.length - 1] = { ...last, content: last.content + '\n\n' + m.content }
    else out.push(m)
  }
  return out
}
function mark(messages, turn, session) {
  own(messages)
  require('./vision.cjs').label(messages)
  if (turn && turn.opener === undefined) turn.opener = text(messages.findLast(real) || {})
  let known = seen.get(session)
  const at = turn?.opener ? messages.findLastIndex((m) => real(m) && text(m) === turn.opener) : -1
  if (at >= 0)
    for (const m of messages.slice(at + 1)) if (real(m)) {
      if (!known) { if (seen.size > 100) seen.delete(seen.keys().next().value); seen.set(session, (known = new Set())) }
      known.add(text(m))
    }
  if (!known) return
  for (const m of messages) {
    if (!real(m) || !known.has(text(m)) || text(m) === turn?.opener) continue
    const wrap = (s) => `${OPEN}\nThe person adds this while you work: ${s}\n${CLOSE}\nThe request before it still counts. Change it only where this says otherwise, also in what is already done, and then finish all of it.`
    m.content = typeof m.content === 'string' ? wrap(m.content) : [{ type: 'text', text: wrap(text(m)) }, ...m.content.filter((p) => p.type !== 'text')]
  }
}
const added = (messages) => messages.filter((m) => m.role === 'user' && text(m).startsWith(OPEN)).map((m) => text(m).slice(0, text(m).indexOf(CLOSE)).replace(/^.*\nThe person adds this while you work: /, '').trim())
// The request with everything that was added to it.
function request(messages, start) {
  const more = added(messages.slice(start + 1))
  const ask = require('./places.cjs').typed(text(messages[start]))
  return more.length ? `${ask}\n\nAdded later, and it counts more where the two differ:\n${more.join('\n')}` : ask
}
module.exports = { mark, fold, request, added, OPEN }
