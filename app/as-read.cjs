'use strict'
// A new message goes on behind what the model has read already (issue 364).
// The notes that the app puts beside a request count for that request. With the next message they used to be gone from the older one, and the thoughts
// of the model too. So the chat was another one from its first request on, and all of it was read again: 34,000 tokens, 8 seconds, for one new line.
// Now the earlier part of a chat stays the way it was sent, as long as nothing in it has really changed. Only what the new message needs is new.
const MOST = 20 // chats that are remembered
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const pictures = (m) => (Array.isArray(m?.content) ? m.content.filter((p) => p.type !== 'text') : [])
const own = (m) => text(m).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
const asks = (m) => m?.role === 'user' && !/^\s*<added-by-person>/i.test(text(m)) && !!own(m)
// Notes that the person saved, and facts of the project. An old one must not stay when it was changed or deleted.
const SAVED = /^(?:Active project: |User-saved project notes |Personal notes shared |Exact user notes pinned |Actual memory result |Do not claim you saved )/
const calls = (m) => JSON.stringify((m.tool_calls || []).map((c) => [c.id, c.function?.name, c.function?.arguments]))

// Is the later text the earlier one, only without some lines that the app had added? Gives the length of these lines, and -1 if anything else differs.
function added(was, now) {
  if (was === now) return 0
  const lines = was.split('\n'), rest = now.split('\n')
  let at = 0, more = 0
  for (const line of lines) {
    if (at < rest.length && line === rest[at]) at++
    else if (SAVED.test(line)) return -1
    else more += line.length + 1
  }
  return at === rest.length ? more : -1
}

// A long result of an earlier request is shown as its beginning and its end only, see budget() in turn-journal.cjs.
const CUT = /\n\n\[\.\.\. (\d+) chars omitted \(\d+ total lines\)\.[^\n]* \.\.\.\]\n\n/

// About how many tokens a text has, without the engine. A table of numbers has one for nearly each digit, and prose one for four letters.
const words = (s) => (s.match(/\d|[^\w\s]|[a-z]{1,6}|\n/gi) || []).length

// The template of Qwen shows the thoughts of the steps behind the last request and leaves out all earlier ones. A request that begins with a note of the app is
// none for the template, and with no request at all it shows no thoughts. What the model has read stays where it was: those thoughts carry this mark.
// A mark of this kind comes along when a check copies the message, and it is never sent.
const KEPT = Symbol('read before')
const NOTE = /^\s*(?:<system-reminder>|<added-by-person>|<tool_response>[\s\S]*<\/tool_response>\s*$)/
function shown(messages) {
  const last = messages.findLastIndex((m) => m.role === 'user' && !NOTE.test(text(m)))
  return messages.map((m, i) => {
    if (m.role !== 'assistant' || m.reasoning_content === undefined || m[KEPT] || (last >= 0 && i > last)) return m
    const { reasoning_content, ...rest } = m
    return rest
  })
}
// For the engine with the template of the app. Without such thoughts nothing changes, and the template decides.
const ready = (data) => (data?.messages?.some((m) => m?.[KEPT]) ? { ...data, messages: shown(data.messages), chat_template_kwargs: { ...data.chat_template_kwargs, keep_thinking: true } } : data)

class AsRead {
  constructor() { this.chats = new Map() }
  // What has just been sent. own: the template of the app is in use.
  keep(session, messages, own) {
    this.chats.delete(session)
    this.chats.set(session, own ? shown(messages) : messages)
    if (this.chats.size > MOST) this.chats.delete(this.chats.keys().next().value)
  }
  // The results that the model has only seen cut down, where the chat has no room to bring them back. tokens: how long it was. most: how long it may get.
  short(session, tokens, most) {
    const cut = new Map((this.chats.get(session) || []).flatMap((m) => {
      const t = m.role === 'tool' ? text(m) : '', n = CUT.exec(t), rest = n && t.replace(n[0], '')
      return n ? [[m.tool_call_id, Number(n[1]) * (words(rest) / rest.length)]] : []
    }))
    return cut.size && tokens + [...cut.values()].reduce((n, k) => n + k, 0) > most ? new Set(cut.keys()) : null
  }
  // The results that the model has seen whole. They stay so as long as the chat has room for them, and then all are cut down at once: with a part of them, every
  // message would move the place where the chat becomes another one. To cut them down first and put them back here does not work: the model sees a file without
  // its line numbers and the output of a script as plain text, so the part that is missing can't be found in it.
  whole(session, tokens, most) {
    return tokens > most ? null : new Set((this.chats.get(session) || []).filter((m) => m.role === 'tool' && !CUT.test(text(m))).map((m) => m.tool_call_id))
  }
  // The first result that the model has read whole and that is cut down now. The engine reads everything behind it once more. -1 if there is none.
  shorter(session, messages) {
    const whole = this.whole(session, 0, 0)
    return messages.findIndex((m) => m.role === 'tool' && whole.has(m.tool_call_id) && CUT.test(text(m)))
  }
  // The same chat with everything before the newest request as it was sent before. room: how many characters that may add at most.
  again(session, messages, room) {
    const old = this.chats.get(session), same = { messages, more: 0 }
    if (!old || old[0]?.role !== 'system' || messages[0]?.role !== 'system' || text(old[0]) !== text(messages[0])) return same
    // The notes in front of the newest request belong to it.
    let end = messages.findLastIndex(asks)
    while (end > 0 && messages[end - 1].role === 'user') end--
    const out = [messages[0]], run = (list, from) => { let to = from; while (list[to]?.role === 'user') to++; return to }
    let i = 1, j = 1, more = 0
    while (i < end) {
      const a = run(messages, i), b = run(old, j), now = messages.slice(i, a), was = old.slice(j, b)
      if (a >= end || JSON.stringify(now.flatMap(pictures)) !== JSON.stringify(was.flatMap(pictures))) break
      const extra = added(was.map(text).join('\n'), now.map(text).join('\n'))
      if (extra < 0) break
      const x = messages[a], y = old[b]
      // The last that was sent, and behind it the answer. What the app says behind a result is meant for one step only.
      if (!y) {
        if (was.some(asks) && more + extra <= room) { more += extra; out.push(...was); i = a }
        break
      }
      const said = added(text(y), text(x))
      if (said < 0 || x.role !== y.role || x.tool_call_id !== y.tool_call_id || calls(x) !== calls(y) || JSON.stringify(pictures(x)) !== JSON.stringify(pictures(y))) break
      const next = more + extra + said + Math.max(0, (y.reasoning_content || '').length - (x.reasoning_content || '').length)
      if (next > room) break
      more = next
      out.push(...was, y.role === 'assistant' && y.reasoning_content ? { ...y, [KEPT]: true } : y)
      i = a + 1
      j = b + 1
    }
    return i > 1 ? { messages: [...out, ...messages.slice(i)], more } : same
  }
}
module.exports = { AsRead, added, words, shown, ready, KEPT }
