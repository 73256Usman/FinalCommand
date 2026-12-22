'use strict'
// Everything that comes from outside passes here before the model reads it: pages, searches, connectors
// and documents. The result depends only on the text and its own question, so a stored reading stays valid.
const orders = require('./page-orders.cjs'), { ranked, within, totals, limits, MOST, SUM } = require('./extremes.cjs')
const OUTSIDE = /^(?:web_fetch|web_search|research_web|browse_page|search_sources|compare_sources|github_repository|read_document|read_mcp_resource|web_archive\w*|mcp__\w+)$/
// The browser sifts its pages itself, because it also has to keep the links of such passages shut.
const plain = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((x) => x.text || '').join('\n') : '')
const done = new Map()
function pass(s, ask) {
  const key = ask.length + ':' + ask.slice(0, 200) + '\u0000' + s
  if (done.has(key)) return done.get(key)
  let out = orders.text(s, ask)
  if ((MOST.test(ask) || SUM.test(ask) || limits(ask).list.length) && out.length < 400000) {
    const lines = /^\s*[{[]/.test(out) ? out.replace(/\\n/g, '\n').split('\n') : out.split('\n')
    const said = [totals(lines, ask), within(lines, ask), ranked(lines, ask)].filter(Boolean).join('\n')
    if (said) out += '\n\n' + said
  }
  done.set(key, out)
  if (done.size > 60) done.delete(done.keys().next().value)
  return out
}
function sift(messages) {
  const names = new Map()
  let ask = '', n = 0
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    for (const c of m.tool_calls || []) names.set(c.id, c.function?.name || '')
    if (m.role === 'user' && !/^\s*<system-reminder>/.test(plain(m))) ask = plain(m).slice(-4000)
    if (m.role !== 'tool' || !OUTSIDE.test(names.get(m.tool_call_id) || '')) continue
    const s = plain(m), now = pass(s, ask)
    if (now === s) continue
    messages[i] = { ...m, content: typeof m.content === 'string' ? now : [{ type: 'text', text: now }, ...m.content.filter((x) => x.type !== 'text')] }
    n++
  }
  return n
}
module.exports = { sift, OUTSIDE }
