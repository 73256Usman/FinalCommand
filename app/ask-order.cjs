'use strict'
// The request is the last thing the model reads before it starts.
// The harness adds notes about the session and the time after each request. A local model then
// loses sight of a short request, and now and then answers one that nobody made. Measured on
// 2026-12-22 with the same requests: the right tool was used in 40 of 40 cases instead of 34.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const NOTE = /^\s*<system-reminder>\s*(?:The following information describes your current session[:.]|Time sampled while preparing turn |A skill is a reusable set of task-specific instructions)/i
const CLOCK = /^\s*<system-reminder>\s*Time sampled while preparing turn /i
const own = (m) => text(m).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
const asks = (m) => m?.role === 'user' && !/^\s*<added-by-person>/i.test(text(m)) && !!own(m)
// A long request stays in front of the notes: the next turn would have to read all of it again. Attached files are quoted for one turn only.
const LONG = 4000, long = (m) => text(m).length - require('./places.cjs').quoted(own(m)).length > LONG

// Notes that belong to this request stay behind it, only the general ones move.
// The engine goes back to the start of the last message and to hardly any other place. The time is different in every chat, so in a message of its
// own it kept the next new chat from starting there, and about 1,600 tokens of the rules were read again. In one message with the first request it stands behind that place.
function order(messages) {
  const out = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (!asks(m) || long(m)) { out.push(m); continue }
    let end = i
    while (messages[end + 1]?.role === 'user' && !asks(messages[end + 1]) && !/^\s*<added-by-person>/i.test(text(messages[end + 1]))) end++
    const after = messages.slice(i + 1, end + 1), general = after.filter((x) => NOTE.test(text(x)))
    const time = Array.isArray(m.content) && /^\s*<system-reminder>/.test(m.content[0]?.text || '') && !out.some(asks) ? general.filter((x) => CLOCK.test(text(x))) : []
    out.push(...general.filter((x) => !time.includes(x)), time.length ? { ...m, content: [...time.map((x) => ({ type: 'text', text: text(x).trim() + '\n' })), ...m.content] } : m, ...after.filter((x) => !NOTE.test(text(x))))
    i = end
  }
  return out
}
module.exports = { order }
