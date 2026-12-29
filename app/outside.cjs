'use strict'
// Everything that comes from outside passes here before the model reads it: pages, searches, connectors
// and documents. The result depends only on the text and its own question, so a stored reading stays valid.
const orders = require('./page-orders.cjs'), { ranked, within, totals, limits, MOST, SUM } = require('./extremes.cjs')
const OUTSIDE = /^(?:web_fetch|web_search|research_web|browse_page|search_sources|compare_sources|github_repository|read_document|read_mcp_resource|web_archive\w*|mcp__\w+)$/
// Mails, PDF and Office files were mostly written by others too. The tools for files show only the text taken out of them.
// Notes and code of the project stay as they are: the person edits those by their exact words.
const DOCUMENT = /\.(?:pdf|doc[xm]|xls[xm]?|ppt[xm]|eml|msg|mbox|od[tsp]|epub|rtf|zip)(?=$|[\\/|"'])/i
// Whoever wants the instructions of a document carried out has said so.
const FOLLOW = /\b(?:follow(?! up)|obey|carry out|apply|do what|execute|comply with)\b[^.?!\n]{0,60}\b(?:instructions?|rules?|says?|tasks?|steps?|orders?|file|told|written|asks?)\b/i
// Where in a result the text of others begins, and whether it is one of a document. -1: nowhere.
function begins(call, s) {
  const name = call?.name || ''
  if (OUTSIDE.test(name)) return { at: 0 }
  if (name === 'grep') return { at: s.search(/^(?:Inside documents|In other words):$/m), document: true }
  if (name !== 'read' && name !== 'doc_analytics') return { at: -1 }
  let args = call.arguments
  try { if (typeof args === 'string') args = JSON.parse(args) } catch { args = { file: args } }
  if (name === 'doc_analytics' && /build|convert|change|plan/i.test(args?.action || '')) return { at: -1 }
  const file = Object.values(args || {}).flat().find((v) => typeof v === 'string' && DOCUMENT.test(v))
  return { at: file ? 0 : -1, document: true, file: /\.(?:eml|msg|mbox)$/i.test(file) ? '' : file }
}
// The browser sifts its pages itself, because it also has to keep the links of such passages shut.
const plain = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((x) => x.text || '').join('\n') : '')
const done = new Map()
function pass(s, ask, document) {
  const key = (document ? 'd' : '') + ask.length + ':' + ask.slice(0, 200) + '\u0000' + s
  if (done.has(key)) return done.get(key)
  let out = document ? orders.document(s, ask) : orders.text(s, ask)
  if (!document && (MOST.test(ask) || SUM.test(ask) || limits(ask).list.length) && out.length < 400000) {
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
    for (const c of m.tool_calls || []) names.set(c.id, c.function)
    if (m.role === 'user' && !/^\s*<system-reminder>/.test(plain(m))) ask = plain(m).slice(-4000)
    if (m.role !== 'tool') continue
    const s = plain(m), { at, document } = begins(names.get(m.tool_call_id), s)
    if (at < 0 || (document && FOLLOW.test(ask))) continue
    const now = s.slice(0, at) + pass(s.slice(at), ask, document)
    if (now === s) continue
    messages[i] = { ...m, content: typeof m.content === 'string' ? now : [{ type: 'text', text: now }, ...m.content.filter((x) => x.type !== 'text')] }
    n++
  }
  return n
}
module.exports = { sift, begins, OUTSIDE }
