'use strict'
// Which questions are looked up on the web before the answer. A small model answers a question about the world from
// what it once read, and says an old or made-up value just as calmly as a right one.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const WEB = 'This asks about the real world, and what comes to mind may be old or wrong. Look it up first with research_web, action web_search, in a few search words, and do not guess the address of a page. Then say only the names, numbers, dates, prices and rankings that the results show, and name the page they come from. If the results do not show it, say that in one sentence and do not fill the gap from your own mind.'
const CHAIN = 'The answer to this question hangs on several facts that build on each other. Look them up one after the other with research_web, action web_search: first the one that everything else depends on, then the next one with the name that was found. Do not answer before the last one stands in a result, and do not skip one because you think you know it.'
const AGAIN = 'The person says that your answer before was not right, and nothing in this chat has shown that it was. Do not repeat it and do not change it from your own mind. Look it up now with research_web, action web_search, and answer the question again from what the results show. The question was: '
const POINT = ' What the person wants checked now: '
const NOHOST = '\n\n[This address does not exist. Do not guess another one. Search for the subject with research_web, action web_search.]'
const STRANDED = 'Nothing has been looked up yet, because that page could not be loaded. Search for the subject now with research_web, action web_search, before you answer.'

// The names, years and dates inside a question. The first word of a sentence is written large anyway.
const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)'
const NAME = new RegExp(`(?<=[\\p{L}\\p{N},;:"'“”’)]\\s["'“‘(]?)(?!(?:I|I'm|I’m|${MONTH})\\b)\\p{Lu}[\\p{L}\\p{N}'’.-]*(?:\\s(?:(?:of|the|de|la|van|von|del|di|and the)\\s)*\\p{Lu}[\\p{L}\\p{N}'’.-]*)*`, 'gu')
const names = (s) => [...new Set((String(s).match(NAME) || []).map((w) => w.replace(/['’.]s?$/, '')))]
const years = (s) => [...new Set(String(s).match(/\b(?:1\d|20)\d\d(?:s\b)?/g) || [])]
const LINK = /\b(?:who|whom|whose|which|that|when|where)\b|\bof (?:the|an?|his|her|their|its|this|that)\b/gi
const parts = (s) => String(s).trim().split(/(?<=[.?!]["”)]?)\s+(?=["“(]?[\p{Lu}\p{N}])|\n+/u).filter((x) => /\p{L}/u.test(x))
const asks = (s) => /\?["”)]?\s*$/.test(s.trim())
// "A potter founded a workshop. What was the name of the workshop?": a thing without a name that the question comes back to.
function riddle(ask) {
  const list = parts(ask)
  if (list.length < 2 || !list.some(asks)) return false
  return list.some((s, i) => [...s.matchAll(/\ban? (?:\p{Ll}[\p{L}-]* |\p{Lu}[\p{L}-]* ){0,3}?(\p{Ll}{3,})\b/giu)].some((m) => new RegExp(`\\b(?:the|that|this)\\s(?:[\\p{L}-]+\\s){0,2}?${m[1]}\\b`, 'iu').test(list.slice(i + 1).join(' '))))
}
// A longer account with a question behind it has its answer in the account. It may be private as well, so it starts no search.
function story(ask) {
  const told = parts(ask).filter((s) => !asks(s) && s.length > 12)
  return (told.length > 1 || told.join(' ').length > 120) && !riddle(ask)
}
// "The birthplace of the composer of the anthem of the country that won in 1994" is four questions in one.
function chained(ask) {
  if (riddle(ask)) return names(ask).length + years(ask).length > 0
  const last = parts(ask).at(-1) || '', links = (last.replace(/^\W*(?:(?:in|at|on|for|from|of|to|by)\s+)?\p{L}+/iu, '').match(LINK) || []).length, known = names(ask).length + years(ask).length
  return !story(ask) && asks(last) && ((links > 1 && known > 1) || (links > 2 && known > 0))
}
// "Ben has 14 coins worth 22 euros. How many of them are 2 euro coins?": all that is needed stands in the message, also where it says "now".
const DATED = new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}|\\b(?:1\\d|20)\\d\\d(?:s\\b)?|\\b\\d+(?:st|nd|rd|th)\\b`, 'g')
const COUNT = /(?<![\p{L}\p{N}.,])\d[\d.,]*(?:\/\d+)?(?!\p{L}|-\d)|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|dozen|half|quarter|third|double|twice|triple)\b/giu
const WANTS = /\b(?:how (?:many|much|old|long|far|fast)|what (?:is|was|are|were|does|do|did|will)|find|calculate|compute|after how|in how)\b/i
function problem(ask) {
  const bare = String(ask).replace(DATED, ' '), list = parts(bare), last = list.at(-1) || ''
  const cut = Math.max(last.search(WANTS), 0), told = list.slice(0, -1).join(' ') + ' ' + last.slice(0, cut)
  return WANTS.test(last) && (bare.match(COUNT) || []).length > 1 && COUNT.test((COUNT.lastIndex = 0, told)) && /\p{L}{2,}\s+\p{L}{2,}\s+\p{L}*/u.test(told)
}

// "Compare USB4 vs Thunderbolt 4 minimum speed and connector specs": two named things side by side, asked for values that have to be
// exactly right. That is a question about facts, also without a word that asks. "Compare both contracts", "my plan vs Netflix prices"
// and "Q3 vs Q4 costs" are about the person's own things, "tabs vs spaces" is a matter of taste, and "tcp vs udp speed" names nothing.
const EXACT = /\b(?:specs?|specifications?|speeds?|bandwidth|throughput|(?:data|transfer|refresh|bit) ?rates?|limits?|maximum|minimum|max|min|capacity|capacities|range|resolution|dimensions?|sizes?|weight|wattage|power (?:delivery|draw|consumption)|voltage|frequenc(?:y|ies)|latency|pric(?:e|es|ing)|costs?|fees?|requirements?|connectors?|ports?|battery life|storage|benchmarks?|(?:release|launch) dates?)\b/i
const OWN = /\b(?:i|me|my|mine|we|us|our|ours|this|these|those|both|here|attached|above|below|files?|folders?|sheets?|tables?|columns?|rows?|documents?|contracts?|invoices?|reports?|drafts?|chapters?|sections?|pages?|slides?|figures?|options?|scenarios?|quotes?|offers?|plans?|q[1-4]|h[12]|fy\d*|(?:team|group|option|scenario|variant|version|sample|candidate|vendor|supplier|site|store|branch|region|product|item|test|run|batch|set) (?:[a-z]|\d+))\b/i
const SPLIT = [/^(.*?)\s+(?:vs\.?|versus)\s+(.*)$/isu, /^(.*?\bcompar(?:e|es|ed|ing|ison of)\b.*?)\s+(?:and|with|to|against)\s+(.*)$/isu, /^(.*?\bdifferences? between\b.*?)\s+and\s+(.*)$/isu]
const WORD = /[\p{L}\p{N}][\p{L}\p{N}.'’+-]*/gu
// What stands right beside the word that parts the two: its name is written large or carries a number, as in "usb4" and "pixel 9".
function beside(words, lead) {
  const numbered = words.some((w, i) => (/\p{L}/u.test(w) && /\d/.test(w)) || (i > 0 && /^\d+(?:\.\d+)*\p{L}{0,2}\+?$/u.test(w) && /^\p{L}{2,}/u.test(words[i - 1]) && !/^(?:vs|and|or|than|of|to|in|at|for|with|under|over|about|around|top|last|first|next|compare|contrast)$/i.test(words[i - 1])))
  // The first word of a message is written large anyway.
  return { named: numbered || words.some((w, i) => /\p{Lu}/u.test(w) && (!(lead && i === 0) || /\p{Lu}.*\p{Lu}/u.test(w))), numbered }
}
function sides(ask) {
  const s = String(ask || '').trim()
  if (!s || s.length > 300 || parts(s).length !== 1 || !EXACT.test(s) || OWN.test(s)) return null
  for (const split of SPLIT) {
    const m = split.exec(s)
    if (!m) continue
    const left = m[1].match(WORD) || [], right = m[2].match(WORD) || [], a = beside(left.slice(-3), left.length <= 3), b = beside(right.slice(0, 3), false)
    // "Python 3.12 vs 3.13": the second number belongs to the same name.
    if (a.named && (b.named || (a.numbered && /^\d+(?:\.\d+)*\p{L}{0,2}\+?$/u.test(right[0] || '')))) return { numbered: a.numbered || b.numbered }
  }
  return null
}
// A generation with a number, such as "USB4", "Wi-Fi 6" or "iPhone 16": small models mix up the values of one with those of the next
// and sound sure of it. So this is looked up, however the model sorted it.
const specs = (ask) => !!sides(ask)?.numbered

// "Get it from the VirusTotal API with my key": no tool here is connected to that service, and results from elsewhere are not its answer.
const API = /\b(?:using|via|through|with|on|from|over|by|call|query|hit|ask)\b[^.?!\n]{0,90}?\b(?:api|endpoint|web ?service)s?\b/i
const KEY = /\b(?:api|access|secret|client|auth)[ _-]?(?:key|token|secret)\b|["“'][\w-]{3,}["”'] (?:api )?(?:key|token)\b|\b(?:key|token) ["“'][\w-]{3,}["”']/i
const OURS = /\b(?:my|our|this|the project(?:['’]s)?|local\w*|own)\s+(?:[\w-]+\s+){0,2}(?:api|endpoint|server|service|app|project|repo\w*|code)\b|\b(?:code|script|function|class|program|app|bug|test|repo\w*|example|docs?|documentation|explain|what is|how (?:do|does|to|can))\b|https?:|\blocalhost\b/i
function foreign(ask, tools = []) {
  if (ask.length > 600 || OURS.test(ask) || !(KEY.test(ask) || (API.test(ask) && names(ask).length))) return ''
  const known = tools.map((t) => (t.function?.name || '') + ' ' + (t.function?.description || '')).join('\n').toLowerCase()
  const service = /\b(?:on|using|via|through|from|with|by)\s+(?:the\s+)?([\p{L}\d][\p{L}\d.-]+)(?=[^.?!\n]{0,40}\b(?:api|endpoint|key|token|["“'])|[^.?!\n]*$)/iu.exec(ask)?.[1] || names(ask)[0] || ''
  if (service && known.includes(service.toLowerCase())) return ''
  return `The request wants something from a service that needs its own access${service ? ` ("${service}")` : ''}. None of your tools is connected to it, and the request does not give the web address that has to be called. Say so in one or two sentences and name what is missing. You may offer another way, but do not take it unasked: a result from somewhere else is not the answer of this service, and a made-up one is a lie.`
}
// "The weather for some coordinates": what is meant is not said, so there is nothing to look up.
const VAGUE = /\b(?:for|of|at|from|in|to|on|with|between|about)\s+(?:some|certain|a certain|a specific|a particular|specific|particular|any)\s+(?:(?!or\b|and\b)[a-z]+\s+)?(coordinates?|locations?|places?|cit(?:y|ies)|countr(?:y|ies)|address(?:es)?|ips?|domains?|hosts?|users?|accounts?|dates?|persons?|people|compan(?:y|ies)|products?|stocks?|urls?|sites?|websites?|numbers?|orders?|customers?|flights?|songs?|books?|movies?|cars?)\s*[.?!]*$/i
function lacks(ask) {
  const m = ask.length < 300 && VAGUE.exec(ask.trim())
  return m && !names(ask).length && !/\d/.test(ask) ? `The request does not say which ${m[1]} it means. Unless this chat already says it, ask for that in one short question and use no tool. Never choose or make up a value yourself.` : ''
}

// What a step of the web brought. A page that could not be loaded and a search without a result show nothing.
const FAILED = /^\s*(?:<[a-z_-]+>\s*)?(?:Error\b|web fetch failed|\{\s*"error"|No (?:results|matches)\b|Fetched \S+ \(HTTP [45]\d\d\))|"results"\s*:\s*\[\s*\]|"status"\s*:\s*[45]\d\d\b|\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|WEB_FETCH_\w+)\b/i
const failed = (m) => !text(m).trim() || FAILED.test(text(m).slice(0, 1500))
const step = (messages) => { const by = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function])); return messages.filter((m) => m.role === 'tool').map((m) => ({ m, f: by.get(m.tool_call_id) || {} })) }
const showed = (messages) => messages.some((m) => m.role === 'tool' && !failed(m))
// The results above are about exactly this question already.
function covered(ask, before, missing) {
  const seen = step(before).filter((s) => !failed(s.m)).map((s) => text(s.m).replace(/"query"\s*:\s*"(?:[^"\\]|\\.)*"/g, '')).join(' ')
  return !!seen && !missing(ask, seen).length
}
const DOUBT = /^\W*(?:(?:wait|hold on|hang on|hmm+|uh+|um+|hey|sorry|but|well)\b[\s,.!…-]*)*(?:no\b(?!\s+(?:problem|worries|thanks|thank you|need|rush|biggie|sweat|more questions?)\b)|nope|nah|wrong|incorrect|false|not (?:true|right|correct)|(?:that|this|it)(?:['’]?s| is)? (?:not|wrong|false|incorrect|outdated|old|bs|bullshit)|are you sure|you sure|really\b|actually|(?:please )?(?:double.?)?check (?:it|that|this|again)|you(?:['’]re| are) wrong|look it up|says who|source\b|(?:is|was) (?:that|this|it) (?:really |actually )?(?:right|correct|true|accurate)\b|(?:please )?(?:verify|confirm) (?:it|that|this)\b|(?:please )?(?:double|re|cross|fact)[ -]?check(?:\s+(?:please|pls))?\W*$)|\b(?:is|are|was|were|does|do|did|has|have|had|can|could|will)(?:n['’]?t| not)\b|\b(?:dosnt|dosn['’]t|aint|ain['’]t|cannot)\b|\b(?:wrong|incorrect|outdated|made (?:that |it )?up|not (?:true|right|correct))\b/i
// "Wait, double check the minimum PCIe bandwidth that Thunderbolt 4 needs": the message names what to check. It is a doubt where that is
// a fact of the answer before, and not the person's own text, file or sum.
const RECHECK = /^\W*(?:(?:wait|hold on|hang on|hmm+|uh+|um+|hey|sorry|but|well|ok(?:ay)?|so|actually)\b[\s,.!…-]*)*(?:(?:can|could|would) you\s+)?(?:please\s+|pls\s+)?(?:double|re|cross|fact)[ -]?check\b[\s,:]*(?:that\s+|if\s+|whether\s+)?(.*)$/isu
// "Hold on, verify the ...": after such a word a plain "check" or "verify" is about the answer before as well.
const HALT = /^\W*(?:wait|hold on|hang on)\b[\s,.!…-]*(?:(?:can|could|would) you\s+)?(?:please\s+|pls\s+)?(?:verify|confirm|check|make sure of)\b[\s,:]*(?:that\s+|if\s+|whether\s+)?(.*)$/isu
const MINE = /\b(?:my|our|this|these|attached|files?|folders?|code|scripts?|essays?|e-?mails?|letters?|drafts?|documents?|sheets?|spelling|grammar|typos?|math|calculations?|totals?|sums?|logs?|tests?|builds?|installation|settings?|output)\b/i
function checks(ask) {
  const line = String(ask || '').trim(), what = line.length <= 300 ? ((RECHECK.exec(line) || HALT.exec(line))?.[1] || '').replace(/(?:[\s,]+(?:please|pls|for me|again|thanks|thx))*[\s.?!]*$/i, '') : ''
  return what.split(/\s+/).length > 1 && !MINE.test(what) ? what : ''
}
// The question before this message, where its answer came from the model's own mind and the person now doubts it.
function doubted(ask, before) {
  if (ask.length > 300 || !(DOUBT.test(ask) || checks(ask))) return ''
  const at = before.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (at < 0 || !before.slice(at + 1).some((m) => m.role === 'assistant' && text(m).trim()) || showed(before.slice(at + 1))) return ''
  return text(before[at]).trim().slice(0, 600)
}
// The model guessed the address of a page, the page is not there, and nothing was searched for yet.
function stranded(ask, steps) {
  const list = step(steps)
  if (!list.length || list.length > 3 || steps.at(-1)?.role !== 'tool') return false
  const page = (f) => f.name === 'web_fetch' || (f.name === 'research_web' && /"action"\s*:\s*"fetch_url"/.test(f.arguments || ''))
  if (!list.every((s) => (page(s.f) && failed(s.m)) || s.f.name === 'more_tools') || !list.some((s) => page(s.f))) return false
  // A page that the person named is not to be replaced by another one.
  return !list.some((s) => { const host = /https?:\/\/(?:www\.)?([^/"\\:?#\s]+)/i.exec(s.f.arguments || '')?.[1]; return host && ask.toLowerCase().includes(host.toLowerCase()) })
}
// An address that does not exist: the hint stands with the error, so the next step does not try the next guess.
function hint(messages, start) {
  for (let i = start + 1; i < messages.length; i++) {
    const m = messages[i]
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length < 1500 && !m.content.includes(NOHOST) && /\bENOTFOUND\b|could not resolve the host name/i.test(m.content) && /\bweb fetch failed|WebError|WEB_FETCH|fetch/i.test(m.content)) messages[i] = { ...m, content: m.content + NOHOST }
  }
}
module.exports = { WEB, CHAIN, AGAIN, POINT, STRANDED, names, years, parts, asks, riddle, story, chained, problem, sides, specs, foreign, lacks, showed, covered, doubted, checks, stranded, hint }
