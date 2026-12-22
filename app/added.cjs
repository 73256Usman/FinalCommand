'use strict'
// What the person adds while a job is running. It stands behind the steps done so far, so taken as "the last message"
// it would push the job itself out of sight. It is marked as an addition, and the request stays the request.
const OPEN = '<added-by-person>', CLOSE = '</added-by-person>'
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const real = (m) => m?.role === 'user' && !/^\s*</.test(text(m))
const seen = new Map()
function mark(messages, turn, session) {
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
// The request with everything that was added to it.
function request(messages, start) {
  const more = messages.slice(start + 1).filter((m) => m.role === 'user' && text(m).startsWith(OPEN)).map((m) => text(m).slice(0, text(m).indexOf(CLOSE)).replace(/^.*\nThe person adds this while you work: /, '').trim())
  const ask = require('./places.cjs').typed(text(messages[start]))
  return more.length ? `${ask}\n\nAdded later, and it counts more where the two differ:\n${more.join('\n')}` : ask
}
module.exports = { mark, request, OPEN }
