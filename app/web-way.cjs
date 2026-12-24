'use strict'
// Which way leads to a web page. web_fetch only reads what a server sends: it cannot press or fill in
// anything, and it does not see what scripts add. Small models use it for everything all the same, so
// the choice is made here, from the address and from what the person wants.
const LINK = /https?:\/\/[^\s<>"'`)\]]+|(?<![\w@./:-])(?:localhost|127\.0\.0\.1)(?::\d{2,5})?(?:\/[^\s<>"'`)\]]*)?(?![\w-])/gi
// Something has to happen on the page, or its look and behaviour is the question.
const TOUCH = /\b(?:book|reserve|order|buy|add|put|cart|basket|checkout|fill|sign(?:ed)? ?(?:in|up|out)?|log ?(?:in|on|out)|click|tap|press|buttons?|menu|type|submit|register|apply|upload|select|choose|vote|play|test|try|broken|looks?|layout|design|phones?|mobile|tablet|responsive|works?|working|screenshots?|forms?|portal|dashboard|(?:in|from|on|to|of) my|my (?:\w+ )?(?:account|orders?|invoices?|bills?|balance|profile|settings|messages|inbox))\b/i
// Work on the server or its files, or a question about how something is done.
const OTHER = /\b(?:download|clone|install|curl|wget|git|repo(?:sitory)?|api|endpoint|json|headers?|(?:http|https|get|post|web|network|api) requests?|status code|scan|nmap|ping|(?:open|scan|tcp|udp|which) ports?|port \d+|pentest\w*|vuln\w*|exploit\w*|fuzz\w*|sqli|xss|security (?:audit|check|test|scan|holes?|headers?)|audit|scraper?|scripts?|(?:source|html|css|js|javascript|python|the site'?s|write|the) code (?:of|for|behind)|(?:source|html|css|js) code|write (?:a|me|some) \w+|how (?:do|can|would|should) (?:i|you|we|one))\b/i
const DATA = /\.(?:zip|7z|rar|gz|tgz|exe|msi|iso|dmg|gguf|bin|pdf|docx?|xlsx?|pptx?|csv|json|xml|txt|md|png|jpe?g|gif|webp|svg|mp[34]|wav|git)(?:[?#]|$)/i

// A part of the page fails, or the page has to be tried out. "My order came broken" is no such request.
const PART = String.raw`(?:page|site|web ?site|app|button|menu|link|form|layout|design|image|picture|table|header|nav\w*|slider|popup|script|search|filter|it|this)`
const FAILS = String.raw`(?:broken|bugg?y?|wrong|off|weird|fail\w*|crash\w*|does nothing|dead|(?:does|do|did|is|are|was)(?:n['’]?t| not)|not (?:work|show|open|load|respond)\w*|errors?)`
const FAULT = new RegExp(String.raw`\b${PART}\b[^.!?\n]{0,60}\b${FAILS}\b|\b(?:broken|wrong|errors?|bugs?)\b[^.!?\n]{0,25}\b(?:on|with|in) (?:my |the |this )?${PART}\b|\b(?:responsive|on (?:a |my |the )?(?:phones?|mobile|tablet))\b|\b(?:test|try out|check) (?:my|our|the|this) (?:\w+ )?${PART}\b`, 'i')
// Something has to be done there first, whatever else the words say.
const ERRAND = /\b(?:write to|contact|message|send|book|reserve|buy|purchase|sign (?:in|up)|log ?in|fill (?:in|out)|submit|register|give me|tell me (?:the|what|how many))\b/i
// Only the whole list answers these.
const WHOLE = /\b(?:how many|count|number of|all|every(?:one|body|thing)?|each|complete|entire|total|sum|average|most|least|fewest|cheapest|highest|lowest|biggest|largest|smallest|longest|shortest|oldest|newest|latest|best|worst|list (?:of|the|all)|export|csv|table|spreadsheet|find|which|who)\b/i
// The address itself is in question, or it stands in a mail or a log that was handed over. Opening it could be the very harm that is feared.
const ABOUT = /\b(?:(?:un)?safe|phish\w*|scam\w*|spam|fake|fraud\w*|legit\w*|genuine|malicious|malware|virus|suspicious|dangerous|harmful|trust(?:ed|worthy)?|reputation|whois|block(?:list)?|iocs?|who (?:owns|runs|registered)|should (?:i|we) (?:click|open|visit|go)|ok(?:ay)? to (?:click|open|visit)|real or (?:not|fake)|sicher|(?:do not|don['’]?t|never|without) (?:click|open|visit|fetch|load)\w*|what(?:['’]?s| is) (?:this|that) (?:link|url|address|domain|site|website))\b|\bis (?:this|that|it)\b[^.?!\n]{0,40}\breal\b|\b(?:this|following|attached|reported|got|received) (?:\w+ ){0,2}(?:e-?mail|mail|sms|text message|alert|log)\b|\b(?:e-?mail|mail|sms|message) (?:i|we) (?:got|received)\b|\b(?:i|we) (?:just )?(?:got|received) (?:this|an?) (?:text|link|message)\b|\bcame (?:in|by|with) (?:the |an? |my )?(?:e-?mail|mail|sms)\b|\b\d{2}:\d{2}:\d{2}\b|\balert from (?:the|our|my)\b|\b(?:proxy|firewall|siem|edr|ids|web ?filter) (?:log|alert|block|show|flag|report|saw)\w*|\b(?:analy[sz]e|investigate|triage|assess) (?:this|that) (?:link|url|address|domain)\b|\bwhat (?:do|does|did) (?:this|these) (?:log )?(?:lines?|entry|entries|events?) mean\b|^[\s>]*(?:from|subject|received|return-path|reply-to):/im
// The same in the words of a worried person or of an alert, and in a few other languages.
const FEARED = /\b(?:(?:can|may) (?:i|we) (?:click|(?:open|visit)(?=\s*(?:$|[?.,]|it\b|th(?:is|at|e) (?:link|url|page|site)\b)))|(?:do not|don['’]?t|never|without) go(?:ing)? to|risky|sketchy|dodgy|shady|(?:weird|strange|odd) (?:link|url|address|site|website)|(?:is|are) (?:this|that|the) (?:link|url|address|site|page)\s+(?:ok(?:ay)?|good|fine|bad|clean)|is\s+real|some(?:one|body) sent|(?:was|came|got)\s+(?:in|by) (?:an? |the )?(?:e-?mail|mail|sms)|(?:enter|typ|gave|giv|submitt?)\w* (?:my|his|her|their) (?:password|credentials|login)|ask(?:s|ed|ing)? (?:\w+ )?for (?:my|his|her|their|our) (?:password|pin|card|bank)\w*|virustotal|c2|beacon\w*|attackers?|infected|compromised|suspected|defang\w*|(?:was|were|been|filter) (?:reported|flagged|blocked|quarantined)|incidents?|inc-?\d+|event ?id|(?:by|from|image:) \S+\.exe|gefährlich\w*|verdächtig\w*|betrug|nicht (?:öffnen|(?:an)?klicken)|peligros[oa]|sospechos[oa]|es segur[oa]|estafa|dangereu(?:x|se)|arnaque)\b/i
// A line of a log, a command that loads it, or somebody else who was there already.
const LOGGED = /\b(?:GET|POST|HEAD|CONNECT|iwr|irm|mshta) ['"]?https?:|(?<!\b(?:[Ii]|[Ww]e|[Yy]ou)(?:['’]ve)? (?:\w+ )?)\b(?:visited|clicked(?: on)?|contacted|connected to):? https?:/
const evidence = (ask) => ABOUT.test(around(ask)) || FEARED.test(around(ask)) || LOGGED.test(ask)
const distant = (u) => !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)
const asked = (u, ask) => distant(u) && evidence(ask)
const doubt = (ask) => links(ask).some(distant) && evidence(ask)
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
  if (asked(u, ask)) return null
  if (browser(u, ask) && tools.has('web_browser')) return { tool: 'web_browser', input: FAULT.test(around(ask)) && !ERRAND.test(around(ask)) && (local(u) || /\b(?:my|our) (?:\w+ )?(?:site|web ?site|page|app|shop|form)\b/i.test(ask)) ? { action: 'check', url: u.href } : { action: 'open', url: u.href, ...(WHOLE.test(around(ask)) && { all: true }) } }
  return tools.has('web_fetch') && !local(u) ? { tool: 'web_fetch', input: { url: u.href } } : null
}
// A call that only reads, for a page that has to be used. It becomes the call that can do both.
function redirect(call, ask, tools) {
  const name = call.function?.name
  if (name === 'web_browser') {
    // A list is read to its end when the request is about all of it.
    let given
    try { given = JSON.parse(call.function.arguments) } catch { return false }
    if (given.action === 'open' && given.all === undefined && WHOLE.test(around(ask))) call.function = { ...call.function, arguments: JSON.stringify({ ...given, all: true }) }
    return false
  }
  if (!tools.has('web_browser') || (name !== 'web_fetch' && name !== 'research_web')) return false
  let args
  try { args = JSON.parse(call.function.arguments) } catch { return false }
  // A search for the address that the person gave means that page.
  const inside = name === 'research_web' && args.action !== 'fetch_url' && links(String(args.query || ''))
  if (inside && !(inside.length === 1 && links(ask).some((l) => l.href === inside[0].href))) return false
  const u = inside ? inside[0] : parse(String(args.url || args.query || ''))
  if (!u || !(local(u) || links(ask).some((l) => l.host === u.host)) || !browser(u, ask) || asked(u, ask)) return false
  call.function = { ...call.function, name: 'web_browser', arguments: JSON.stringify({ action: 'open', url: u.href, ...(WHOLE.test(around(ask)) && { all: true }) }) }
  return true
}
module.exports = { start, redirect, doubt, links, touches, local }
