'use strict'
// Reconcile interrupted tool calls on the outgoing copy only. Never replay an operation.
// A pending call in the live turn is left for the harness to finish.
function repair(messages) {
  const question = messages.findLastIndex((m) => {
    const s = typeof m.content === 'string' ? m.content : m.content?.[0]?.text || ''
    return m.role === 'user' && !/^\s*(?:<|This is an automatically generated checkpoint)/i.test(s)
  })
  if (question < 1) return 0
  let repairs = 0
  for (let end = question - 1; end >= 0; end--) {
    const m = messages[end]
    if (m.role === 'assistant' && !m.tool_calls?.length && typeof m.content === 'string' &&
        m.content.trim() && require('./answer-boundary.cjs').invalid(m.content)) {
      m.content = '[Earlier response failed validation. No operation was confirmed by that response.]'
      repairs++
    }
    if (m.role !== 'assistant' || !Array.isArray(m.tool_calls) || !m.tool_calls.length) continue
    const open = new Set(m.tool_calls.map((t) => t.id).filter((x) => typeof x === 'string' && x.length))
    if (!open.size) continue
    let at = end + 1
    while (at < messages.length && messages[at].role === 'tool') {
      open.delete(messages[at].tool_call_id)
      at++
    }
    if (!open.size || at >= messages.length) continue
    const missing = [...open].map((id) => ({
      role: 'tool',
      tool_call_id: id,
      content: JSON.stringify({
        error:
          'No result is recorded for this earlier call. Its outcome is unknown. Verify current state before any retry. No permission carries over.',
      }),
    }))
    messages.splice(at, 0, ...missing)
    repairs += missing.length
  }
  return repairs
}
module.exports = { repair }
