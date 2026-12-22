'use strict'
// Which way leads to a web page. web_fetch only reads what a server sends: it cannot press or fill in
// anything, and it does not see what scripts add. Small models use it for everything all the same, so
// the choice is made here, from the address and from what the person wants.
const LINK = /https?:\/\/[^\s<>"'`)\]]+|(?<![\w@./:-])(?:localhost|127\.0\.0\.1)(?::\d{2,5})?(?:\/[^\s<>"'`)\]]*)?(?![\w-])/gi
// Something has to happen on the page, or its look and behaviour is the question.
const TOUCH = /\b(?:book|reserve|order|buy|add|put|cart|basket|checkout|fill|sign(?:ed)? ?(?:in|up|out)?|log ?(?:in|on|out)|click|tap|press|buttons?|menu|type|submit|register|apply|upload|select|choose|vote|play|test|try|broken|looks?|layout|design|phones?|mobile|tablet|responsive|works?|working|screenshots?|forms?|portal|dashboard|(?:in|from|on|to|of) my|my (?:\w+ )?(?:account|orders?|invoices?|bills?|balance|profile|settings|messages|inbox))\b/i
// Work on the server or its files, or a question about how something is done.
const OTHER = /\b(?:download|clone|install|curl|wget|git|repo(?:sitory)?|api|endpoint|json|headers?|requests?|status code|scan|nmap|ping|ports?|pentest\w*|vuln\w*|exploit\w*|fuzz\w*|sqli|xss|security|audit|scraper?|script|code|program|function|how (?:do|can|would|should) (?:i|you|we|one))\b/i
const DATA = /\.(?:zip|7z|rar|gz|tgz|exe|msi|iso|dmg|gguf|bin|pdf|docx?|xlsx?|pptx?|csv|json|xml|txt|md|png|jpe?g|gif|webp|svg|mp[34]|wav|git)(?:[?#]|$)/i

// Something is wrong with the page, or it has to be tried out.
const FAULT = /\b(?:broken|bugs?|wrong|off|weird|errors?|fails?|crash\w*|responsive|mobile|phones?|does nothing|(?:does|do|is|are)(?:n['’]?t| not) (?:\w+ )?(?:work\w*|open\w*|load\w*|show\w*|respond\w*|fit)|not working|test|check (?:my|the|this|it|if|for|what)|whats? wrong)\b/i
function parse(raw) {
  try {
    const u = new URL(/^https?:/i.test(raw) ? raw : 'http://' + raw)
    return u.username || u.password ? null : u
  } catch { return null }
}
const local = (u) => /^(?:localhost|.+\.localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/i.test(u.hostname)
const links = (ask) => [...new Set((String(ask).match(LINK) || []).map((s) => s.replace(/[.,;:!?]+$/, '')))].map(parse).filter(Boolean)
// The words around the address decide, not the words in it.
const around = (ask) => String(ask).replace(LINK, ' ')
const touches = (ask) => TOUCH.test(around(ask)) && !OTHER.test(around(ask))
const browser = (u, ask) => !DATA.test(u.pathname) && (touches(ask) || (local(u) && !OTHER.test(around(ask))))

// The one page that a request is about. Opening it needs no thought, so the app does it at once.
function start(ask, tools, known = '') {
  if (ask.length > 2000 || OTHER.test(around(ask))) return null
  const all = links(ask)
  if (all.length !== 1 || DATA.test(all[0].pathname) || known.includes(all[0].host)) return null
  const u = all[0]
  if (browser(u, ask) && tools.has('web_browser')) return { tool: 'web_browser', input: { action: FAULT.test(around(ask)) && (local(u) || /\b(?:my|our) (?:\w+ )?(?:site|web ?site|page|app|shop|form)\b/i.test(ask)) ? 'check' : 'open', url: u.href } }
  return tools.has('web_fetch') && !local(u) ? { tool: 'web_fetch', input: { url: u.href } } : null
}
// A call that only reads, for a page that has to be used. It becomes the call that can do both.
function redirect(call, ask, tools) {
  const name = call.function?.name
  if (!tools.has('web_browser') || (name !== 'web_fetch' && name !== 'research_web')) return false
  let args
  try { args = JSON.parse(call.function.arguments) } catch { return false }
  if (name === 'research_web' && args.action !== 'fetch_url') return false
  const u = parse(String(args.url || args.query || ''))
  if (!u || !(local(u) || links(ask).some((l) => l.host === u.host)) || !browser(u, ask)) return false
  call.function = { ...call.function, name: 'web_browser', arguments: JSON.stringify({ action: 'open', url: u.href }) }
  return true
}
module.exports = { start, redirect, links, touches, local }
