'use strict'
// Times, prices, temperatures and the like that change from day to day. No model knows them by heart,
// so such a value may only be said when something in this chat shows it: the person, a page or a tool.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const NOW = /\b(?:today(?:['’]s)?|tonight(?:['’]s)?|tomorrow(?:['’]s)?|right now|now|currently|current|at the moment|at present|as of|latest|live|so far|this (?:morning|afternoon|evening|week|weekend|month|year)|(?:on |this |next )(?:mon|tues|wednes|thurs|fri|satur|sun)day|next (?:bus|train|flight|ferry|tram|show|game|match))\b/i
const VALUE = /\b(?:when|what time|until when|how (?:much|many|warm|cold|hot|high|low|late|early|long|full|strong|fast)|price[sd]?|costs?|rates?|worth|scores?|weather|temperatures?|forecast|humidity|wind|rain|snow|open(?:s|ed|ing)?|clos(?:e[sd]?|ing)|arriv\w*|depart\w*|leaves?|schedule|timetable|delay\w*|tides?|sunrise|sunset|stocks?|traffic|population|percent\w*)\b/i
// Who holds a post and which version is the newest changes as well. The latest version of an essay or of an app of the person is nothing for that.
const POST = /\bwho\b[^.?!\n]{0,60}\b(?:ceo|president|prime minister|chancellor|governor|mayor|champions?|record holder)\b/i, NEWEST = /\b(?:latest|newest|current|most recent)\b[^.?!\n]{0,40}\b(?:versions?|releases?)\b/i
// "The latest version of the letter" is a text in this chat. A program has a name.
const PROGRAM = /\b(?:python|node(?:\.?js)?|java(?:script)?|typescript|php|ruby|rust|golang|linux|ubuntu|debian|windows|macos|ios|android|chrome|firefox|docker|git|react|angular|vue|django|postgres\w*|mysql|sqlite)\b/i
// "The current version of Obsidian?", "the latest Obsidian version". Not "the latest version in German" and not "the current version of the Miller contract".
const PRODUCT = /\b(?:[Ll]atest|[Nn]ewest|[Cc]urrent|[Mm]ost recent)(?: stable| official)? (?:\p{Lu}[\p{L}\d.+-]*(?: [\p{Lu}\d][\p{L}\d.+-]*){0,3} (?:version|release)|(?:version|release)s? of (?:the )?\p{Lu}[\p{L}\d.+-]*(?: [\p{Lu}\d][\p{L}\d.+-]*){0,3}(?=\s*(?:[?!,]|\.?$|and\b|right now|now\b|today)))/u
const PAPER = /\b(?:versions?|releases?) (?:notes?\b|of (?:the|a|an|this|that|it)\b(?! (?:\p{Ll}+ )?\p{Lu}))|\.(?:xlsx?|docx?|pptx?|pdf|md|html?)\b|\b(?:we|pasted?|discussed|wrote|sent|joined|up to date|letters?|plans?|budgets?|drafts?|clubs?|now that)\b/iu
// Both words in one sentence: "The client wants the blue version. What should Lena do now?" asks about something else.
const holds = (s) => !PAPER.test(s) && s.split(/(?<=[.?!])\s+|\n+/).some((x) => (NEWEST.test(x) && (PROGRAM.test(x) || PRODUCT.test(x))) || (NOW.test(x) && POST.test(x) && !/\b(?:should|or|my|game)\b/i.test(x)))
const OWN = /\b(?:my|our|this|these) (?:[\w-]+ ){0,2}?(?:files?|documents?|docs?|drafts?|essays?|reports?|notes?|contracts?|projects?|repo\w*|branch|apps?|code|site|websites?|team|company|club|class|school|build|pc|computer|laptop|machine)\b|\b(?:installed|files?|documents?|drafts?|repo(?:sitory)?|branch|commit)\b/i
// These always mean the value of this day, also without the word "today".
const ALWAYS = /\b(?:weather|forecast|exchange rate|(?:share|stock|bitcoin|gold|oil|gas|fuel|electricity) price|sunrise|sunset|(?:high|low) tide|opening hours|timetable)\b/i
const ASK = /\?|^\W*(?:(?:hey|hi|ok|so|and|please|pls|can you|could you|do you know)[,:]?\s+)*(?:tell me|give me|show me|check|look up|find(?: out)?|get me|when|what|whats|how|which|until|is|are|does|did|will|current|latest|today|weather|price)\b/i
// Writing, code and calculations have their own numbers, and the clock of this PC is known.
const OTHER = /\b(?:write|draft|story|poem|example|sample|fake|imagine|suppose|if i|script|code|function|program|css|html|sql|regex|calculate|convert|what (?:day|date|time) is it|(?:the|today['’]?s) date|explain|how (?:do|does|can|to)|plan (?:my|a|our)|should i|(?:hot|cold|warm|long|temperature)\b.*\b(?:oven|fridge|freezer|bake|roast|cook)|(?:oven|fridge|freezer)\b.*\b(?:temperature|degrees)|(?:to|i|we|you) (?:bake|roast|cook)|recipe|idea|joke)\b/i
// "What was the price of the first one, and is it still made today?"
const PAST = /^(?:(?!\b(?:is|are|does)\b).)*\b(?:was|were|did)\b.*\b(?:(?:of|for) the first|in (?:1[5-9]\d\d|200\d))\b/i
// A question about a data file or with a line of a log in it is answered from the file, also with a converted time or a share. "Save it to prices.csv" is no such question.
const DATA = /(?<!\b(?:save|put|store|write|add|append|export|enter|note|copy)\b[^?!\n]{0,60}\b(?:to|into|in|as) (?:(?:the|my|a|file) ){0,2}[\w\\/.-]*)(?<![\w\\/.-])[\w\\/.-]*[\w-]\.(?:log|[ct]sv|jsonl?|txt|xml|eml|evtx|pcap\w*)\b|\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\b1[5-9]\d{8}(?:\d{3})?\b/i
// A file of events of the person: its name says so, or its lines carry the time. A time in another zone or a share that the answer works out
// from it stands in none of its lines.
const stamped = (args, said) => /[\w-]\.(?:log|jsonl|ndjson|evtx|pcap\w*)\b/i.test(args + '\n' + String(said).slice(0, 2000)) || (String(said).match(/\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\b1[5-9]\d{8}(?:\d{3})?\b|^\W*(?:(?:Line )?\d+: )?(?:[01]?\d|2[0-3]):[0-5]\d\b|\b\d{1,2}[.\/](?:\d{1,2}|[A-Z][a-z]{2})[.\/]\d{4}[ ,;:T]+\d{1,2}:\d\d|\b[A-Z][a-z]{2} {1,2}\d{1,2} \d\d:\d\d:\d\d/gm) || []).length >= 2
function live(ask) {
  const s = String(ask || '').trim()
  return !!s && s.length < 500 && !DATA.test(s) && !s.includes('```') && ASK.test(s) && !OTHER.test(s) && !PAST.test(s) && (ALWAYS.test(s) || (NOW.test(s) && (VALUE.test(s) || (holds(s) && !OWN.test(s) && !require('./look-up.cjs').chained(s)))))
}
const CLOCK = /(?<![\d:.,-])(?:([01]?\d|2[0-3])[:.h]([0-5]\d)(?::[0-5]\d)?(?!\d|[.:]\d|\s*(?:%|°|percent|degrees|euros?|dollars?|usd|eur|kr))(?:\s*([ap])\.?\s?m\b)?|(1[0-2]|0?[1-9])\s*([ap])\.?\s?m\b)/gi
const AMOUNT = /[$€£¥₹]\s?(\d[\d.,]*)|(?<![\w.,-])(-?\d[\d.,]*)\s*(?:(?:thousand|million|billion|k|m|bn)\s+)?(%|°\s?[CF]?|(?:percent|degrees|celsius|fahrenheit|USD|EUR|GBP|NOK|SEK|DKK|CHF|JPY|INR|PKR|euros?|dollars?|pounds?|cents?|kr(?:oner|onor)?|km\/h|kph|mph|m\/s|knots?|mm|cm|points?|goals?)\b)/gi
// "1.08" is a time only where the words say so.
const timed = (s, m) => !/^\d+\./.test(m[0]) || !!m[3] || /\b(?:at|until|till|by|from|to|before|after|around|kl|klokken|um)\.?\s*$/i.test(s.slice(Math.max(0, m.index - 12), m.index))
const clocks = (s) => [...s.matchAll(CLOCK)].filter((m) => timed(s, m)).map((m) => {
  const h = +(m[1] ?? m[4]), half = (m[3] || m[5] || '').toLowerCase()
  return { raw: m[0], at: ((h % 12) * 60 + +(m[2] || 0)), hour: m[4] !== undefined, half }
})
const value = (s) => {
  let t = String(s).replace(/[.,]+$/, '')
  // 1.250,50 and 1,250.50 are the same number.
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{3}$/.test(t) && !/^0\./.test(t)) t = t.replace(/[.,]/g, '')
  else t = t.replace(/,/g, '')
  return Number(t)
}
function amounts(s) {
  const plain = s.replace(CLOCK, (raw, ...m) => (timed(s, Object.assign([raw, ...m], { index: m.at(-2) })) ? ' ' : raw))
  return [...plain.matchAll(AMOUNT)].map((m) => ({ raw: m[0].trim(), n: value(m[1] ?? m[2]), part: /[.,](\d{1,2})[.,]*$/.exec(m[1] ?? m[2])?.[1].length || 0, heat: /°|degrees|celsius|fahrenheit/i.test(m[3] || ''), share: /%|percent/i.test(m[3] || '') })).filter((x) => Number.isFinite(x.n))
}
// What the chat really shows. The model's own words and what it typed into a tool prove nothing.
function evidence(messages) {
  const args = messages.flatMap((m) => m.tool_calls || []).map((c) => String(c.function?.arguments || ''))
  const all = messages.filter((m) => m.role !== 'assistant').map((m) => {
    let s = text(m)
    // A tool that only gives back its input is no source either.
    if (m.role === 'tool') for (const a of args) for (const [, part] of a.matchAll(/:\s*"((?:[^"\\]|\\.){6,})"/g)) s = s.replaceAll(part, ' ')
    return s
  }).join('\n')
  return { clocks: clocks(all), numbers: [...new Set((all.match(/-?\d[\d.,]*/g) || []).flatMap((x) => [value(x), Number(x.replace(/,/g, '').replace(/\.$/, ''))]).filter(Number.isFinite))] }
}
// Rounded as far as it is written, or by one percent.
const close = (a, b, part = 0) => Math.abs(a - b) <= Math.max(0.51 / 10 ** part, Math.abs(b) * 0.011)
// The values of this text that nothing shows. One that is shown vouches for the rest of its sentence,
// because "closes at 18:00, so in two hours" follows from it.
function unproven(said, seen, worked = false) {
  // Worked out from a log of the person: times and shares. A price or a temperature is still looked up.
  const c = clocks(said), a = amounts(said).filter((x) => !worked || !x.share), open = worked ? a : [...c, ...a]
  if (!open.length) return []
  const shownClock = (x) => seen.clocks.some((y) => (x.hour || y.hour ? Math.floor(x.at / 60) === Math.floor(y.at / 60) : x.at === y.at)) || (x.hour && seen.numbers.includes(Math.floor(x.at / 60) || 12))
  const shownAmount = (x) => seen.numbers.some((y) => close(x.n, y, x.part) || close(Math.abs(x.n), y, x.part) || (x.heat && (close(x.n, y * 1.8 + 32) || close(x.n, (y - 32) / 1.8))))
  return c.some(shownClock) || a.some(shownAmount) ? [] : open.map((x) => x.raw)
}
// A question about today that this job answered from such a file, also when it names no file.
const away = (s) => /^(?:run_python|pwsh|bash)$/.test(s.name) && (/\brequests\.|urllib\.request|httpx|\b(?:curl|wget|iwr|irm)\b|Invoke-(?:WebRequest|RestMethod)/i.test(s.args) || (s.name !== 'run_python' && /\b(?:Get-ChildItem|gci|dir|ls)\b[^|]*$/i.test(s.args)))
const worked = (list) => list.some((s) => s.ok && /^(?:read|grep|doc_analytics|run_python|pwsh|bash)$/.test(s.name) && !away(s) && stamped(s.args, s.said))
module.exports = { live, evidence, unproven, clocks, amounts, worked }
