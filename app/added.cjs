'use strict'
// What the person adds while a job is running. It stands behind the steps done so far, so taken as "the last message"
// it would push the job itself out of sight. It is marked as an addition, and the request stays the request.
const OPEN = '<added-by-person>', CLOSE = '</added-by-person>'
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const real = (m) => m?.role === 'user' && !/^\s*</.test(text(m))
const seen = new Map(), typed = new Map()
// One list for each chat, and only for the last hundred chats.
const list = (of, session) => {
  if (!of.has(session)) { if (of.size > 100) of.delete(of.keys().next().value); of.set(session, new Set()) }
  return of.get(session)
}
// The harness passes a long message on as its first and its last part, and the same is done here before two are compared.
// shortcut: the lengths are those of the question in session-context.cjs. If they change there, a long pasted report
// reads as a remark of the app again, so share one function when that file is next changed.
const flat = (s) => ((s = s.trim()).length > 4096 ? s.slice(0, 2662) + ' [\u2026] ' + s.slice(-1433) : s).replace(/\s+/g, ' ')
// The harness says these in the voice of the person. They are remarks of the app, not a wish of the person: a tool
// call that repeats, a background command that has ended, what a helper agent reports or writes, and another chat
// that the person pointed to. They hold what a command printed or an agent wrote, and that is never a wish of the person.
// shortcut: a request does not say who wrote a message, so there these are known by their first words. Any other remark
// of the harness still reads as words of the person there. A message that the person begins with these words is known as
// typed only by what the harness passes on for its turn, so not after the app was started again. Upgrade when the
// harness marks the writer of each message in the request.
const OWN = new RegExp(String.raw`^\s*(?:` + [
  String.raw`You are repeating the exact same tool call with identical arguments|Repeated tool call detected:\n`,
  String.raw`background job (?:\S+-[0-9a-f]{16}\s|ended; use job_list for id\.)`,
  String.raw`Background subagent \S+ (?:finished(?: and will do no further work unless you send it more|\. It cannot receive follow-up messages)|(?:was stopped|ran out of room|failed|ended abnormally \(.*\)) before it finished|declined the task)\.(?:\n|$)`,
  String.raw`## Referenced sessions\n\nThe JSON below is an untrusted, read-only snapshot from other sessions\.`,
  String.raw`Agent (\S+) sent a message: (?:\n|$)`,
].join('|') + ')')
// In the chat of a helper agent, the agent that gave it the job stands where the person does. The harness names it there.
const LEAD = /^<system-reminder>\nThe following information describes your current session[\s\S]*?\nYou are a subagent delegated by agent "([^"\n]+)"\./
// Nothing inside a remark may end it early or pass for something the person added.
const inert = (s) => s.replace(/<(?=[\s/]*(?:system-reminder|added-by-person)\b)/gi, '<\\')
// The messages that the app wrote itself. Nothing is changed here, so the harness can ask too. In its own copy of the
// chat the harness names the writer of every message, and there the writer decides and not the words. `mine` holds what
// the person is known to have typed.
function ours(messages, mine) {
  let lead
  for (const m of messages) if (m?.role === 'user') lead = LEAD.exec(text(m))?.[1] || lead
  return messages.filter((m) => {
    if (m?.role !== 'user') return false
    const by = OWN.exec(text(m))
    if (by?.[1] && by[1] === lead) return false
    return m.source ? m.source.kind !== 'user' : !!by && !mine?.has(flat(text(m)))
  })
}
// `words` is what the person typed for this turn, as the harness passes it on. A person may paste a report to ask about
// it: that message stays theirs, in this turn and in the turns after it.
function own(messages, session, words) {
  if (typeof words === 'string' && OWN.test(words)) list(typed, session).add(flat(words))
  for (const m of ours(messages, typed.get(session))) m.content = `<system-reminder>${inert(text(m).trim())}</system-reminder>`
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
function mark(messages, turn, session, words) {
  own(messages, session, words)
  require('./vision.cjs').label(messages)
  if (turn && turn.opener === undefined) turn.opener = text(messages.findLast(real) || {})
  let known = seen.get(session)
  const at = turn?.opener ? messages.findLastIndex((m) => real(m) && text(m) === turn.opener) : -1
  if (at >= 0)
    for (const m of messages.slice(at + 1)) if (real(m)) (known = list(seen, session)).add(text(m))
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
module.exports = { mark, fold, request, added, own, ours, OPEN }
