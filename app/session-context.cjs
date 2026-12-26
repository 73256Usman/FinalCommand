'use strict'
// Derive a transient view from this conversation's current branch only. Follow
// checkpoint provenance, never arbitrary raw log offsets or assistant instructions.
let capacity = 0
if (process.env.FINALCOMMAND_KEY && process.send) {
  process.on('message', (event) => {
    if (
      event?.type === 'fc-capacity' &&
      Number.isInteger(event.tokens) &&
      event.tokens > 0 &&
      event.tokens <= 1048576
    )
      capacity = event.tokens
  })
  // Listening must not keep a finished run alive.
  process.channel?.unref?.()
}
function windowFor(provider, fallback) {
  return provider === 'finalcommand' && capacity ? capacity : fallback
}
// When to summarise. The reply that the engine reserves was set for the size chosen at the start,
// which can be larger than the whole context that this device really got.
function pressure(provider, window, reserved, headroom) {
  if (provider !== 'finalcommand') return { reserved, headroom }
  if (window <= 12288) return { reserved: Math.floor((window * 3) / 16), headroom: Math.min(headroom, 512) }
  return { reserved: Math.min(reserved, Math.floor(window / 4)), headroom: Math.min(headroom, Math.floor(window / 16)) }
}
const text = (parts) =>
  parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('\n')
    .trim()
function clip(s, n) {
  return s.length > n ? s.slice(0, Math.floor(n * 0.65)) + ' […] ' + s.slice(-Math.floor(n * 0.35)) : s
}
function recent(session) {
  const pending = session.surface.nodes.map((seq) => ({ seq, archived: false }))
  const seen = new Set(),
    history = []
  let answer = '',
    steps = 0
  while (pending.length && history.length < 24 && steps++ < 5000) {
    const { seq, archived } = pending.pop()
    if (seen.has(seq) || !Number.isSafeInteger(seq) || seq < 0) continue
    seen.add(seq)
    const row = session.eventAt(seq)
    if (!row) continue
    if (row.type === 'assistant/message') {
      const parts = row.data.message?.content
      if (Array.isArray(parts) && !answer && !parts.some((p) => p.type === 'tool-call'))
        answer = clip(text(parts), 740)
      continue
    }
    if (row.type !== 'user/message') continue
    const msg = row.data
    if (msg.source?.kind === 'compact-checkpoint') {
      for (const n of (row.sourceEventSeqs || []).slice(-5000))
        if (n < seq) pending.push({ seq: n, archived: true })
    } else if (msg.source?.kind === 'user' && Array.isArray(msg.content)) {
      history.push({ seq, msg, archived, answer })
      answer = ''
    }
  }
  return history
}
const filesOf = (msg) => msg.content.filter((p) => p.type === 'file').map((p) => p.attachment)
function withoutHandles(m) {
  if (m.role !== 'user' || !m.content.some((p) => p.type === 'file')) return m
  const content = m.content.filter((p) => p.type !== 'file')
  if (!text(content)) content.push({ type: 'text', text: 'Review the attached files.' })
  return { ...m, content }
}
function project(session, messages, position) {
  const history = recent(session)
  const live = history[0]
  if (!live) return { messages }
  // A background continuation or a later turn must not re-issue the previous request.
  let start = session.seq - 1
  while (start > live.seq && session.eventAt(start)?.type !== 'turn/start') --start
  if (start > live.seq) return { messages }
  let outgoing = messages.map(withoutHandles)
  const current = withoutHandles(live.msg)
  if (live.archived) {
    const boundary = outgoing.findLastIndex((m) => m.source?.kind === 'compact-checkpoint')
    if (boundary < 0) return { messages }
    // No re-append to the log. Keep completed tool calls on the correct side of the request.
    outgoing.splice(boundary + 1, 0, {
      ...current,
      content: current.content.filter((p) => p.type === 'text'),
    })
  }
  const older = history.slice(1)
  const original = filesOf(live.msg)
  const names = new Map()
  const q = text(current.content).toLowerCase()
  for (const item of older)
    for (const ref of filesOf(item.msg)) {
      const name = ref.name.toLowerCase()
      if (!names.has(name)) names.set(name, { ref, item })
    }
  const mentioned = [...names].filter(([name]) => q.includes(name)).map(([, v]) => v)
  const previous = mentioned[0]?.item || older.find((x) => filesOf(x.msg).length > 0)
  const active = original.length
    ? original
    : mentioned.length
      ? mentioned.map((v) => v.ref)
      : previous
        ? filesOf(previous.msg)
        : []
  const replacements = original
    .filter((f) => {
      const old = names.get(f.name.toLowerCase())?.ref
      return old && old.attachmentId !== f.attachmentId
    })
    .map((f) => f.name)
    .slice(0, 64)
  const prior = older
    .slice(0, 4)
    .filter((x) => x.archived)
    .reverse()
    .map((x) => ({
      question: clip(text(x.msg.content), 460),
      reply: x.answer,
    }))
  return {
    messages: outgoing,
    frame: {
      turn: position.turn,
      step: position.step,
      seq: live.seq,
      restored: live.archived,
      prior,
      recent: older
        .slice(0, 3)
        .reverse()
        .map((x) => ({ question: clip(text(x.msg.content), 460), reply: x.answer })),
      replacements,
      current: !!original.length,
      distance: previous ? history.indexOf(previous) : -1,
      question: clip(text(current.content), 4096),
      longQuestion: text(current.content).length > 4096,
      files: active.slice(0, 64),
      count: active.length,
    },
  }
}
// The request that the current work belongs to, also when it is already part of a summary.
const request = (session) => {
  const live = recent(session)[0]
  return live ? text(live.msg.content) : ''
}
// Where the files lie that the person attached in this chat. Of two with the same name the newer one counts.
const given = (session, home) => [...new Map((session?.surface ? recent(session) : []).reverse().flatMap((x) => filesOf(x.msg)).map((f) => [f?.name?.toLowerCase(), require('./attachment-context.cjs').address(home, f)])).values()].filter(Boolean)
module.exports = { project, recent, windowFor, pressure, request, given }
