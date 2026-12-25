'use strict'
// The request is the last thing the model reads before it starts.
// The harness adds notes about the session and the time after each request. A local model then
// loses sight of a short request, and now and then answers one that nobody made. Measured on
// 2026-12-22 with the same requests: the right tool was used in 40 of 40 cases instead of 34.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const NOTE = /^\s*<system-reminder>\s*(?:The following information describes your current session[:.]|Time sampled while preparing turn |A skill is a reusable set of task-specific instructions)/i
const own = (m) => text(m).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
const asks = (m) => m?.role === 'user' && !/^\s*<added-by-person>/i.test(text(m)) && !!own(m)
// A long request stays in front of the notes: the next turn would have to read all of it again. Attached files are quoted for one turn only.
const LONG = 4000, long = (m) => text(m).length - require('./places.cjs').quoted(own(m)).length > LONG

// Notes that belong to this request stay behind it, only the general ones move.
function order(messages) {
  const out = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (!asks(m) || long(m)) { out.push(m); continue }
    let end = i
    while (messages[end + 1]?.role === 'user' && !asks(messages[end + 1]) && !/^\s*<added-by-person>/i.test(text(messages[end + 1]))) end++
    const after = messages.slice(i + 1, end + 1)
    out.push(...after.filter((x) => NOTE.test(text(x))), m, ...after.filter((x) => !NOTE.test(text(x))))
    i = end
  }
  return out
}
module.exports = { order }
