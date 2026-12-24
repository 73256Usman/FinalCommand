'use strict'
// Without internet every website fails with words of its own, and a model tries one after the other. One quick
// look settles it: when nothing on the internet answers, the model hears that and says so.
const net = require('node:net'), os = require('node:os')
const WEB = /^(?:research_web|web_fetch|web_search|web_browser|market_facts|repo_search)$/
const LOST = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|getaddrinfo|WinError 100\d\d|name not resolved|internet disconnected|address unreachable|connection (?:refused|timed out|reset|closed)|(?:returned no results or )?timed out|fetch failed|URLError/i
const NOTE = '\n\n[The app checked: this PC has no internet connection right now, so no website can be reached. Try no other site and no other web tool. Tell the person in one or two sentences that there is no internet connection and that this needs one, and stop there. What you remember is old and probably wrong by now: write no version, price, date, name or number from memory, not even with a warning or as a guess. If the request also has a part that works without internet, do that part.]'
const knock = (host) => new Promise((done) => {
  const s = net.connect({ host, port: 443 }), end = (ok) => { clearTimeout(late); s.destroy(); done(ok) }
  const late = setTimeout(() => end(false), 2500)
  s.once('connect', () => end(true)).once('error', () => end(false))
})
let last = { at: 0 }
async function offline(look = knock) {
  if (Date.now() - last.at < 15000 && look === knock) return last.off
  // Some company networks only let programs out through a proxy. Then a direct look says nothing.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || ''
  let off = false
  if (!proxy || /127\.0\.0\.1|localhost/.test(proxy)) {
    const wired = Object.values(os.networkInterfaces()).flat().some((a) => a && !a.internal && !/^(?:169\.254\.|fe80:)/i.test(a.address))
    off = !wired || !(await Promise.all(['github.com', 'www.microsoft.com', 'huggingface.co'].map(look))).some(Boolean)
  }
  last = { at: Date.now(), off }
  return off
}
// A stopped program of this PC or the home network needs no internet.
const near = (s) => { const { links, local } = require('./web-way.cjs'); return links(s).some((u) => local(u) || !/[.:]/.test(u.hostname)) }
const text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
// Adds the finding to the web steps of this request that failed. Says whether the PC is offline.
async function tell(messages, turn, look) {
  if (!turn) return false
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m))), names = new Map()
  const failed = []
  for (const m of messages.slice(start + 1)) {
    for (const c of m.tool_calls || []) names.set(c.id, c.function)
    if (m.role === 'tool' && WEB.test(names.get(m.tool_call_id)?.name || '') && text(m).length < 1500 && LOST.test(text(m)) && !near(text(m) + ' ' + (names.get(m.tool_call_id).arguments || ''))) failed.push(m)
  }
  if (!failed.length) return false
  // A step after the last look may have worked again.
  if (turn.offline === undefined || (!turn.offline && failed.length > turn.lost)) turn.offline = await offline(look)
  turn.lost = failed.length
  if (!turn.offline) return false
  const m = failed[0]
  m.content = text(m) + NOTE
  return true
}
module.exports = { offline, tell, NOTE }
