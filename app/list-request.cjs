'use strict'
// What a request says about the rows of a list: its limits ("not more than $10k"), its times ("last month"), and what is left of it when those are read.
const { MONTH, MONTH_NAME, month, amount, day, yearless, NUM, SIGN, EACH, MANY, HOURS, MINUTES, lasts } = require('./list-values.cjs')
// The day on which "yesterday" is read. A check can set another one.
const clock = { now: () => new Date() }
const MOST = /\b(?:most|least|best|worst|top|bottom|first|last|cheap(?:er|est)|expensive|minimum|maximum|min|max|(?!(?:west|east|test|rest|request|guest|interest|forest|harvest|invest|suggest|protest|contest|honest|modest|arrest|chest|nest|quest|digest|manifest|budapest|bucharest|earnest|midwest|northwest|southwest|everest|pest|vest|zest|conquest|bequest|inquest|priest|crest|breast|attest|infest|brest|ernest)\b)\w{2,}est)\b/i
// "The highest-rated one", "which one is rated the highest?", "the most positive reviews" and "which one sells best?" ask for the highest rated, the best reviewed and the best selling one.
const HOW = '(best|top|highest|most|worst|lowest|least|fewest)', TWISTED = [
  [new RegExp(String.raw`(?<!\p{L})${HOW}-(?=\p{L}{4})`, 'giu'), '$1 '],
  [/(?<!\p{L})most (?:highly|positively|favou?rably) (?=rated|reviewed)|(?<!\p{L})most (?:positive|favou?rable) (?=reviews|ratings)/giu, 'best '],
  [/(?<!\p{L})(?:least (?:highly|well|positively|favou?rably)|most (?:poorly|badly|negatively)) (?=rated|reviewed)|(?<!\p{L})most (?:negative|critical|bad) (?=reviews|ratings)/giu, 'worst '],
  [/(?<!\p{L})(rated|reviewed) by (?:the )?(most|fewest|least) (?:people|customers|buyers|users|guests|readers|players)(?!\p{L})/giu, '$2 $1'],
  [new RegExp(String.raw`(?<!\p{L})(rate|review|sell|sold)(?:s|d|ed)? (?:the )?${HOW}(?: often)?(?=\s*(?:$|[?.!,;:)]|(?:by|on|in|for|from|here|there|of|overall|among|under|over|with|at|and|or|right)(?!\p{L})))`, 'giu'), (_m, w, how) => `${how} ${{ rate: 'rated', review: 'reviewed' }[w.toLowerCase()] || 'sold'}`],
]
const plainer = (want) => TWISTED.reduce((t, [re, to]) => t.replace(re, to), want)
// "How much did we spend on travel in March": adding up by eye goes wrong, so the app does it.
const SUM = /\b(?:total|sum|altogether|combined|in all|adds? up|add(?:ed|ing)? up|average|(?<!\b(?:does|do|did|you|it|that|this|i|they|we|he|she|not|to|could|would|might|may)\b[^?.,;]{0,60})mean(?! by)|how (?:much|many)(?: (?:money|dollars|euros))? (?:did|have|has|do|does|was|were|is|are)\b[^?.]{0,60}\b(?:spen[dt]|paid|pay|cost|earn\w*|made|make|sold|sell|owe\w*|received?|due|overdue))\b/i
// Where to look is not what to look for: "on example.com/tents".
const ADDRESS = /https?:\/\/\S+|(?<![\p{L}\d@.-])(?:[\w-]+\.)+[a-z]{2,}\/\S*|(?<=(?<!\p{L})(?:on|at|from|to|via|open|visit|use|search|browse)\s+)(?:[\w-]+\.)+[a-z]{2,}(?![\p{L}\d]|\.\S)/giu
// "kite 00 #4884" and "order #1204" are names.
const TAG = /[\p{L}\p{N}_.-]+\s?(?:\d+\s?)?#\s?[\p{L}\p{N}]{2,}/gu
// Numbers in words, also "half an hour".
const COUNTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100, thousand: 1000 }
const COUNT = Object.keys(COUNTS).join('|')
const HALVES = [[/\b(?:(\d+|an?|one|two|three|four|five) hours? and a half|(\d+|one|two|three|four|five) and a half hours?)\b/gi, (_m, a, b) => `${number(a || b) * 60 + 30} minutes`], [/\bhalf an hour\b/gi, () => '30 minutes'], [/\b(?:a )?quarter of an hour\b/gi, () => '15 minutes'], [/\bthree quarters of an hour\b/gi, () => '45 minutes']]
// "1.000 €" is a thousand, since nobody writes a price with three digits behind the point.
const number = (s) => COUNTS[s.toLowerCase().replace(/^an? /, '')] ?? (/^an?$/i.test(s) ? 1 : amount(s, /^\d{1,3}(?:\.\d{3})+$/.test(s.trim())))
// A value: a time, a date, a price, a duration, or a number with its unit.
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\b\.?)?|\d{1,2}\s?[ap]\.?m\b\.?|noon\b`
const DATE = String.raw`\d{4}-\d{2}(?:-\d{2})?|\d{1,2}[/.]\d{1,2}[/.]\d{4}|(?:\d{1,2}(?:st|nd|rd|th)?\.?\s+)?${MONTH.replace('(', '(?:')}\s*(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?\d{4}`
// "3 March" and "Dec 14", which have no year.
const SHORT = String.raw`\d{1,2}(?:st|nd|rd|th)?\.?\s+(?:of\s+)?${MONTH_NAME.replace('(', '(?:').replace(/\((?!\?)/g, '(?:')}(?!\p{L})|${MONTH_NAME.replace('(', '(?:').replace(/\((?!\?)/g, '(?:')}\s+\d{1,2}(?:st|nd|rd|th)?(?![\d:])`
// Such a word behind a number belongs to what follows: "over 500 in March".
const SMALL = 'in|on|at|of|to|by|or|and|is|are|was|were|be|per|since|until|than|each|during|only|but|please|here|now|today|sorted|before|after|between|via|as|if|then|also|still|an?|the|for|with|without|from|this|that|which|who|what|have|has|had|do|does|did|will|would|can|could|should|not|no|it|its|they|we|you|i|he|she|my|your|together|total|in total|overall|altogether|combined|max|maximum|minimum|tops|most|least|cheapest|best|under|over|above|below|rated|reviewed|priced', VERB = 'costs?|weighs?|lasts?|holds?|fits?|takes?|sells?|contains?|includes?'
const COIN = String.raw`(?:${SIGN})(?!\p{L})|(?:euros?|dollars?|bucks|pounds?(?! of)|francs?|kr|zł)(?!\p{L})`
const MULT = String.raw`(?:[km](?![\p{L}²³/])|bn?(?![\p{L}/])|(?:hundred|thousand|million|billion|mio|mln|mrd|tsd)(?!\p{L})\.?)`
const UNIT = String.raw`(?:%|°[CF]?|(?!(?:${SMALL}|${VERB})(?!\p{L}))\p{L}[\p{L}²³/]*)`
const N = String.raw`(?:(?:${NUM})|(?:${COUNT}|a hundred|a thousand|an?(?=\s+(?:hour|minute|day|week|month|year|mile|kilometer|kilometre|kilo|dollar|euro)s?(?!\p{L})))(?!\p{L}))`
const LONG = String.raw`\d{1,3}\s?${HOURS}[\s,]*(?:and\s+)?\d{1,2}\s?${MINUTES}`
const V = String.raw`(${TIME}|${DATE}|${SHORT}|${LONG}|(?:${SIGN})\s?${N}(?:\s?${MULT})?|${N}(?:\s?${MULT})?(?:\s?(?:${COIN})|[\s-]?${UNIT}(?:\s(?:old|long|high|tall|wide|deep|away)(?!\p{L}))?)?)`
const WHOLE = new RegExp(String.raw`^(${SIGN})?\s?(${N})\s?(${MULT})?[\s-]?(${COIN}|${UNIT})?(?:\s\p{L}+)?$`, 'iu')
const is = (re, v) => new RegExp(`^(?:${re})$`, 'iu').test(v)
const seconds = (v) => { if (/^noon/i.test(v)) return 43200; const m = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap])?/i.exec(v); return ((+m[1] % (m[4] ? 12 : 100)) + (/p/i.test(m[4] || '') ? 12 : 0)) * 3600 + +(m[2] || 0) * 60 + +(m[3] || 0) }
function value(said) {
  const s = said.trim()
  if (is(TIME, s)) return { is: 'time', n: seconds(s) }
  if (/^(?:19|20)\d{2}$/.test(s)) return { is: 'date', n: +s * 10000, year: true }
  // "03/10/2026" is read as the dates of the list are.
  if (is(DATE, s)) return { is: 'date', n: day(s, false), swap: day(s, true) }
  if (is(SHORT, s)) return { is: 'date', n: yearless(s.replace(/\bof\s+/i, '')), yearless: true }
  const long = lasts(s), m = WHOLE.exec(s)
  if (is(LONG, s)) return { is: 'number', n: long, unit: 'minute' }
  if (!m) return null
  const money = !!(m[1] || (m[4] && is(COIN, m[4])))
  let many = (m[3] || '').toLowerCase().replace(/\.$/, ''), unit = money ? '' : (m[4] || '').toLowerCase().replace(/(?<=\p{L}{2})s$/u, '')
  // "100 m" and "100 m away" are metres, and "$10m" are millions.
  if (/^[mb]$/.test(many) && !money && /^(?:|old|long|high|tall|wide|deep|away)$/.test(unit)) { unit = many; many = '' }
  return { is: 'number', n: number(m[2]) * (many === 'hundred' ? 100 : MANY[many] || 1), unit, money, ...(many ? { many } : {}) }
}
const LESS = 'less|fewer|lower|smaller|cheaper|shorter|lighter|sooner|closer|nearer|colder|quicker|thinner', MORE = 'more|greater|higher|larger|bigger|longer|heavier|farther|further|taller|pricier|warmer|hotter|wider|better'
const MEASURES = 'price|cost|budget|rent|fare|fee|rating|score|length|duration|time|size|weight|distance|age|year|mileage|salary|value'
// Each with how it is called in the answer. The last ones only go with a time or a date: "after 6" can be an hour or anything else.
const LIMITS = [
  [String.raw`(?:${LESS})\s+than|under|below|beneath|<(?!\s?=)`, '<'],
  [String.raw`at (?:the )?most|up to|within|<\s?=|≤|(?:a |the )?max(?:imum)?(?!\p{L})\.?(?:\s+(?:${MEASURES}))?(?:\s+(?:of|is))?`, '<='],
  [String.raw`(?:${MORE})\s+than|over|above|exceed(?:s|ing)?|>(?!\s?=)`, '>'],
  [String.raw`at (?:the )?least|(?:a |the )?min(?:imum)?(?!\p{L})\.?(?:\s+(?:${MEASURES}))?(?:\s+(?:of|is))?|starting (?:at|from)|>\s?=|≥`, '>='],
  ['older\\s+than', 'old'], ['(?:newer|younger)\\s+than', 'new'],
  ['(?:earlier\\s+than|before|prior to)', '<', true], ['(?:later\\s+than|after)', '>', true], ['(?:until|till|by)', '<=', true], ['(?:since|as of)', '>=', true],
]
const OPS = { '<': [(a, b) => a < b, 'under'], '<=': [(a, b) => a <= b, 'at most'], '>': [(a, b) => a > b, 'over'], '>=': [(a, b) => a >= b, 'at least'] }
const TURNED = { '<': '>=', '<=': '>', '>': '<=', '>=': '<' }
// "That doesn't cost more than", "not over", "no longer than": what stands in front of a limit and turns it around.
const TURN = /(?:(?<!\p{L})(?:not|never|nothing|none|nobody)|n['’]t|(?<!\p{L})cannot)\s+(?:(?:be|being|been|is|are|was|were|cost(?:s|ing)?|want(?:s|ed)?|like|wish|to|spend|spending|pay|paying|have|has|had|having|take|takes|taking|last|lasts|weigh|weighs|go|goes|going|need|needs|leave|leaves|arrive|arrives|start|starts|run|runs|get|require|requires|sleep|contain|any|much|priced|rated|anything|something|that|it)\s+){0,4}$|(?<!\p{L})no\s+$/iu
const T = String.raw`(${TIME}|${DATE}|${SHORT}|(?:19|20)\d{2}(?!\d))`
const UP = 'more|higher|greater|above|over|better|up|upwards|longer|larger|bigger|heavier|newer|later|older', DOWN = 'less|fewer|lower|below|under|cheaper|earlier|shorter|smaller|lighter|younger'
const cache = new Map(), VALUES = new RegExp(String.raw`(?<![\p{L}\d.,])${V}`, 'giu'), AFTER = new RegExp(String.raw`[.;?!,]|\s(?:and|or|but|which|with|in|on|${VERB}|(?:that|who|have|has|had|is|are|was|were)(?!(?:\s+(?:have|has|had|already))*\s+(?:rated|reviewed|scored|voted)))\s`, 'i')
const BEHIND = new RegExp(`^(?:${EACH.source})`, 'iu')
const BARE = /^\W*(?:(?:and|or|but|yet|also|not|no|with|at|the)(?:\W+|$))*$/i
// list: the limits, each with its value, the words around it, and what its price is for (" per 100 g"). rest: the request without them.
function limits(want) {
  const key = String(want)
  if (cache.has(key)) return cache.get(key)
  const list = [], turned = []
  // "Over 4 stars or under $20" lets in more than the rows that keep to both, and so does "in Halden or under $20".
  let either = false
  let rest = key.replace(ADDRESS, ' ').replace(/(?<=\d)\s?(?:per\s?cent|prozent)(?!\p{L})/giu, '%').replace(/[ \t]+/g, ' ')
  for (const [re, to] of HALVES) rest = rest.replace(re, to)
  const put = (op, said, text, at, all) => {
    const val = value(said)
    if (!val || Number.isNaN(val.n)) return null
    // Only the words since the limit before it, and those before that one too where nothing else stands in between: in "a score over 80 and a battery over 30", the 30 has nothing to do with the score, and in "a score over 80 and under 90" the 90 has. A "|" stands for that limit.
    const before = text.slice(0, at).split(/[.;?!]\s|\n/).at(-1).replace(VALUES, '|').split(/\||\s{2,}/)
    let near = before.pop()
    while (before.length && BARE.test(near)) near = `${before.pop()}| ${near}`
    if (op === 'old' || op === 'new') op = (op === 'old') === (val.is === 'date') ? '<' : '>'
    if (OPS[op]) list.push({ op, ok: OPS[op][0], by: OPS[op][1], v: said.trim(), val, near: near.split(/\s+/).slice(-7).join(' '), next: text.slice(at + all.length).split(AFTER)[0].split(/\s+/).slice(0, 4).join(' '), each: (val.money && BEHIND.exec(text.slice(at + all.length))?.[0]) || '' })
    return !!OPS[op]
  }
  // f gets the match, where it begins and the whole text. What it gives back takes the place of the match, and nothing leaves it as it is.
  const sub = (re, f) => { rest = rest.replace(new RegExp(re, 'giu'), (...m) => { const out = f(m, m.at(-2), m.at(-1)); return typeof out === 'string' ? ` ${out} ` : out ? '  ' : m[0] }) }
  // "From $100 to $200", "between 2 and 4 km", "$100-$200". Where only one of the two has a unit, it holds for both.
  const both = (a, b, at, all, text) => {
    let x = value(a), y = value(b)
    if (!x || !y) return null
    const sign = (v) => new RegExp(`^(?:${SIGN})`, 'i').exec(v.trim())?.[0] || ''
    if (x.is === 'number' && y.is === 'number' && !x.money && !x.unit && (y.money || y.unit)) { a = sign(b) + b.trim().replace(sign(b), '').replace(new RegExp(NUM), a.trim()); x = value(a) } else if (y.is === 'number' && x.is === 'number' && !y.money && !y.unit && (x.money || x.unit)) { b = sign(a) + a.trim().replace(sign(a), '').replace(new RegExp(NUM), b.trim()); y = value(b) } else if (y.is === 'time' && x.is === 'number' && !x.unit && /[ap]\.?m/i.test(b)) { a = `${a.trim()} ${/[ap]\.?m/i.exec(b)[0]}`; x = value(a) }
    if (!x || !y || x.is !== y.is || !!x.money !== !!y.money) return null
    return put('>=', a, text, at, all) && put('<=', b, text, at, all)
  }
  sub(String.raw`(?<!\p{L})between\s+${V}\s+and\s+${V}`, (m, at, text) => both(m[1], m[2], at, m[0], text))
  sub(String.raw`(?<!\p{L})from\s+${V}\s+(?:to|until|till|through|up to)\s+${V}`, (m, at, text) => both(m[1], m[2], at, m[0], text))
  sub(String.raw`(?<![\p{L}\d.,:/-])(?:for\s+|of\s+|within\s+)?${V}\s?(?:[-–—]|to)\s?${V}(?![\d/:-])`, (m, at, text) => { const [x, y] = [value(m[1]), value(m[2])]; return x && y && (x.money || y.money || y.unit || x.unit || (x.year && y.year)) && !(x.unit && y.unit && x.unit !== y.unit) ? both(m[1], m[2], at, m[0], text) : null })
  // "8 or higher", "4 or more stars", "2+ bedrooms", "$200 max".
  // In "4 stars and under $100", the second half is a limit of its own.
  sub(String.raw`${V}\s+(?:or|and)\s+(${UP}|${DOWN})(?!\p{L}|\s+than(?!\p{L}))(?<!(?:above|over|below|under)(?=\s+(?:(?:about|around|only|just)\s+)?(?:(?:${SIGN})\s?)?\d))(?:\s+(${UNIT}))?`, (m, at, text) => {
    const w = m[2].toLowerCase(), v = value(m[1]), date = v?.is === 'date', up = w === 'older' ? !date : w !== 'younger' && new RegExp(`^(?:${UP})$`).test(w), bare = v?.is === 'number' && !v.unit && !v.money && m[3]
    return put(up ? '>=' : '<=', bare ? `${m[1].trim()} ${m[3]}` : m[1], text, at, m[0]) && (bare || !m[3] ? '' : m[3])
  })
  sub(String.raw`(?<![\p{L}\d.,-])(\d+(?:[.,]\d+)?)\s?\+(?:\s*(${UNIT}))?`, (m, at, text) => put('>=', m[2] ? `${m[1]} ${m[2]}` : m[1], text, at, m[0]))
  sub(String.raw`${V}\s+(?:max(?:imum)?(?!\p{L})\.?|tops|at (?:the )?most)(?!\s+\d)`, (m, at, text) => put('<=', m[1], text, at, m[0]))
  sub(String.raw`${V}\s+(?:minimum|at (?:the )?least)(?!\p{L})(?!\s+\d)`, (m, at, text) => put('>=', m[1], text, at, m[0]))
  // "From 2019 on".
  sub(String.raw`(?<!\p{L})(?:from|since|starting(?: in| from)?)\s+${T}(?:\s+(?:on|onwards?|upwards?|and (?:later|newer|up)))(?!\p{L})`, (m, at, text) => put('>=', m[1], text, at, m[0]))
  for (const [re, op, timely] of LIMITS) sub(String.raw`(?<![\p{L}\d])(?:${re})\s*(?:the\s+(?:year\s+)?)?${timely ? T : V}`, (m, at, text) => {
    const turn = TURN.exec(text.slice(0, at)), done = put(turn && OPS[op] ? TURNED[op] : op, m[1], text, at, m[0])
    if (!done) return null
    either ||= /(?<!\p{L})or\s+(?:(?:with|has|have|costs?|is|are|for|rated)\s+)*$/iu.test(text.slice(0, at))
    if (turn && !OPS[op]) { const l = list.at(-1); l.op = TURNED[l.op]; [l.ok, l.by] = OPS[l.op] }
    if (turn) turned.push(turn[0])
    return ''
  })
  // What somebody can spend, and the time that somebody has.
  const money = String.raw`((?:${SIGN})\s?(?:${NUM})(?:\s?${MULT})?|${N}(?:\s?${MULT})?\s?(?:${COIN}))`, long = String.raw`(${LONG}|${N}\s?(?:hours?|minutes?|mins?|h)(?!\p{L}))`
  sub(String.raw`(?<!\p{L})budget(?:\s+(?:is|of|about|around|only|just))*[\s:=]+${money}`, (m, at, text) => put('<=', m[1], text, at, m[0]))
  sub(String.raw`(?<!\p{L})(?:i|we)(?:['’](?:ve|d))?\s+(?:(?:only|just|can|could|want|would|like|to|have|got|will|am|are|willing|spend|pay|afford|buy|use|about|around)\s+)+${money}`, (m, at, text) => put('<=', m[1], text, at, m[0]))
  sub(String.raw`(?<!\p{L})(?:for|with)\s+(?:only\s+|just\s+|about\s+|around\s+)?${money}`, (m, at, text) => !/(?<!\p{L})(?:sold|paid|bought|got|spent|ordered|was|were|had)(?!\p{L})[^.?!\n]*$/iu.test(text.slice(0, at)) && put('<=', m[1], text, at, m[0]))
  sub(String.raw`(?<!\p{L})(?:i|we)(?:['’]ve)?\s+(?:only\s+|just\s+)?(?:have|got|have got)\s+(?:only\s+|just\s+|about\s+)?${long}`, (m, at, text) => put('<=', m[1], text, at, m[0]))
  sub(String.raw`(?<=(?<!\p{L})(?:make|cook|bake|prepare|do|finish|read|watch|learn|ready|done)(?:\s+(?:it|this|that|them|\p{L}+))?\s+)in\s+(?:only\s+|just\s+)?${long}`, (m, at, text) => put('<=', m[1], text, at, m[0]))
  // The words that turned a limit around belong to it, and so does "a month" behind a price.
  for (const t of turned) { const at = rest.indexOf(t.trimEnd()); if (at >= 0) rest = rest.slice(0, at) + ' ' + rest.slice(at + t.trimEnd().length) }
  if (list.some((x) => x.val.money)) rest = rest.replace(new RegExp(`(?<=\\s\\s)(?:${EACH.source})`, 'giu'), ' ')
  rest = rest.replace(/[ \t]+/g, ' ').trim()
  const out = { list: list.slice(0, 4), rest, either }
  cache.set(key, out)
  if (cache.size > 40) cache.delete(cache.keys().next().value)
  return out
}

// The time of a request: "last month", "in March and April", "on 14 December", "Q3 2026".
const MON = MONTH_NAME.replace('(', '(?:').replace(/\((?!\?)/g, '(?:'), YEAR = String.raw`(?:19|20)\d{2}(?!\d)`, WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const DAYNAME = String.raw`(?:mon|tues|wednes|thurs|fri|satur|sun)day`
const OPEN = 99991231
const flatDate = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
// Each time that it names, with its readings: a week begins on Sunday or on Monday, and "the last two weeks" are 14 days or the two weeks before this one. A reading is a list of spans, or of months in whichever year.
function times(text) {
  const now = clock.now(), Y = now.getFullYear(), M = now.getMonth(), D = now.getDate(), found = []
  const at = (n) => flatDate(new Date(Y, M, D + n)), months = (a, b = a, y = Y) => ({ from: flatDate(new Date(y, a, 1)), to: flatDate(new Date(y, b + 1, 0)) }), back = (start) => (now.getDay() - start + 7) % 7
  const span = (from, to = from) => [{ from, to }], week = (k) => [1, 0].map((s) => span(at(k * 7 - back(s)), at(k * 7 - back(s) + 6)))
  let rest = text
  const sub = (re, f) => { rest = rest.replace(new RegExp(re, 'giu'), (...m) => { const x = f(m); if (!x) return m[0]; found.push({ said: m[0].trim().replace(/^(?:in|during|over|within|for|from|of|on|at)\s+(?:the\s+(?=last|past|next|first|second|third|fourth))?/i, ''), ...x }); return ' ' }) }
  const AT = String.raw`(?<![\p{L}\d])(?:(?:in|during|over|within|for|from|of|on|at|so far)\s+)?(?:the\s+)?`, END = String.raw`(?![\p{L}\d])`
  const monthOf = (s) => month(s.trim()), yearOf = (s) => +(/(?:19|20)\d{2}/.exec(s)?.[0] || 0)
  // "From March to May", "in March and April 2026", "since March".
  sub(String.raw`(?<!\p{L})(in|during|for|from|of|since|until|till|by|before|after|between|through)\s+(?:the\s+months?\s+of\s+)?(?:(early|mid|late|all of)[\s-]+)?(${MON}(?:\s+(?:of\s+)?${YEAR})?)((?:\s*(?:,|&|[-–]|and|or|to|until|till|through)\s*(?:and\s+|or\s+)?(?:in\s+)?${MON}(?:\s+(?:of\s+)?${YEAR})?)*)(?![\p{L}\d]|\s+\d{1,2}(?:st|nd|rd|th)?(?![\d:]))`, (m) => {
    const how = m[1].toLowerCase(), all = [m[3], ...(m[4].match(new RegExp(String.raw`${MON}(?:\s+(?:of\s+)?${YEAR})?`, 'giu')) || [])], y = yearOf(all.at(-1)), n = all.map(monthOf), run = /(?:[-–]|(?<!\p{L})(?:to|until|till|through)(?!\p{L}))/iu.test(m[4]) || (how === 'between' && n.length === 2)
    // Without a preposition, "may" and "march" are verbs. With one of these, "from" and "for" also stand before a name.
    if (how === 'since' || how === 'until' || how === 'till' || how === 'before' || how === 'after' || how === 'by') {
      if (n.length > 1) return { readings: [] }
      const year = y || (how === 'since' || how === 'after' ? Y - (n[0] - 1 > M) : Y), a = months(n[0] - 1, n[0] - 1, year)
      return { readings: how === 'since' ? [span(a.from, OPEN)] : how === 'after' ? [span(a.to + 1, OPEN)] : how === 'before' ? [span(0, a.from - 1)] : [span(0, a.to), span(0, a.from - 1)] }
    }
    const list = run && n.length === 2 ? Array.from({ length: ((n[1] - n[0] + 12) % 12) + 1 }, (_x, i) => ((n[0] - 1 + i) % 12) + 1) : n
    if (!y) return { readings: [[{ months: list }]], vague: !!m[2] && !/^all/i.test(m[2]) }
    if (run) return { readings: [span(months(n[0] - 1, n[0] - 1, yearOf(all[0]) || (n[0] > n[1] ? y - 1 : y)).from, months(n[1] - 1, n[1] - 1, y).to)], vague: !!m[2] }
    return { readings: [all.map((x, i) => months(n[i] - 1, n[i] - 1, yearOf(x) || y))], vague: !!m[2] }
  })
  sub(String.raw`(?<!\p{L})(?:(?:on|from|for|of)\s+)?(?:the\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?\.?\s+(?:of\s+)?(${MON})|(${MON})\s+(\d{1,2})(?:st|nd|rd|th)?)(?!\d)(?:,?\s+(${YEAR}))?${END}`, (m) => { const d = +(m[1] || m[4]), n = monthOf(m[2] || m[3]); return d < 32 && { readings: [m[5] ? span(+m[5] * 10000 + n * 100 + d) : [{ day: n * 100 + d }]] } })
  sub(String.raw`${AT}(?:(today)|(tonight|this (?:morning|afternoon|evening))|(yesterday)|(last night|yesterday (?:morning|afternoon|evening|night))|(tomorrow)(\s+(?:morning|afternoon|evening|night))?|(day before yesterday)|(day after tomorrow))${END}`, (m) => ({ readings: [span(at(m[1] || m[2] ? 0 : m[3] || m[4] ? -1 : m[5] ? 1 : m[7] ? -2 : 2))], vague: !!(m[2] || m[4] || m[6]), day: true }))
  sub(String.raw`${AT}(?:(first|second|third|fourth|1st|2nd|3rd|4th) quarter|q([1-4]))(?:\s+(?:of\s+)?(${YEAR}))?${END}`, (m) => { const q = (+m[2] || ['first', 'second', 'third', 'fourth'].indexOf(m[1]?.toLowerCase()) + 1 || +m[1][0]) - 1; return { readings: [m[3] ? [months(q * 3, q * 3 + 2, +m[3])] : [{ months: [q * 3 + 1, q * 3 + 2, q * 3 + 3] }]] } })
  sub(String.raw`${AT}(this|current|last|past|previous|next|coming|upcoming|following)\s+(?:(\d{1,3}|${COUNT}|couple of|few)\s+)?(day|week|weekend|month|quarter|year)(s?)${END}`, (m) => {
    const how = m[1].toLowerCase(), unit = m[3].toLowerCase(), n = m[2] ? number(m[2]) : 1, now0 = /^(?:this|current)$/.test(how), later = /^(?:next|coming|upcoming|following)$/.test(how), k = now0 ? 0 : later ? 1 : -1
    if (!Number.isFinite(n)) return { readings: [] }
    if (m[2] || (how === 'past' && unit !== 'quarter' && unit !== 'weekend')) {
      if (now0) return { readings: [] }
      const days = (a) => (later ? [span(at(0), at(a)), span(at(1), at(a))] : [span(at(-a), at(0)), span(at(1 - a), at(0))])
      if (unit === 'day') return { readings: days(n) }
      if (unit === 'week') return { readings: [...days(n * 7), ...(later ? [1, 0].map((s) => span(at(7 - back(s)), at(7 - back(s) + 7 * n - 1))) : [1, 0].map((s) => span(at(-7 * n - back(s)), at(-1 - back(s)))))] }
      if (unit === 'month' || unit === 'year') { const c = unit === 'year' ? n * 12 : n, far = flatDate(new Date(Y, M + (later ? c : -c), D)), whole = unit === 'year' ? (later ? months(12, 12 * n + 11) : months(-12 * n, -1)) : later ? months(M + 1, M + n) : months(M - n, M - 1); return { readings: [later ? span(at(0), far) : span(far, at(0)), [whole], ...(later ? [] : [span(unit === 'year' ? months(-12 * (n - 1)).from : months(M - n + 1).from, at(0))])] } }
      return { readings: [] }
    }
    // "The last day of March".
    if (m[4] || unit === 'day') return null
    if (unit === 'week') return { readings: week(k) }
    if (unit === 'weekend') { const sat = 6 - now.getDay() - (now.getDay() === 0 ? 7 : 0), of = (w) => span(at(sat + 7 * w), at(sat + 7 * w + 1)); return { readings: now0 ? [of(0)] : later ? [of(0), of(1)] : [of(-1)] } }
    if (unit === 'month') return { readings: [[months(M + k)]] }
    if (unit === 'quarter') { const q = Math.floor(M / 3) + k; return { readings: how === 'last' && M % 3 === 2 ? [[months(q * 3, q * 3 + 2)], [months(q * 3 + 3, q * 3 + 5)]] : [[months(q * 3, q * 3 + 2)]] } }
    return { readings: [[months(0, 11, Y + k)]] }
  })
  // "In the last 24 hours": a day alone does not tell the hour.
  sub(String.raw`${AT}(last|past|previous|next|coming)\s+(?:(\d{1,3}|${COUNT}|couple of|few)[\s-]?)?(hours?|hrs?|h|minutes?|mins?)${END}`, (m) => { const n = Number.isFinite(number(m[2] || '1')) ? number(m[2] || '1') : 3, days = /^m/i.test(m[3]) ? 1 : Math.ceil(n / 24); return { readings: [/^(?:next|coming)$/i.test(m[1]) ? span(at(0), at(days)) : span(at(-days), at(0))], vague: true } })
  sub(String.raw`(?<![\p{L}\d])(\d{1,3}|an?|${COUNT})\s+(day|month|year)s?\s+ago${END}`, (m) => { const n = number(m[1]), u = m[2].toLowerCase(); return { readings: [u === 'day' ? span(at(-n)) : u === 'month' ? [months(M - n)] : [months(0, 11, Y - n)]], vague: u !== 'day' } })
  sub(String.raw`(?<!\p{L})(?:on\s+)?(this|next|last|coming)\s+(${DAYNAME})${END}`, (m) => { const d = (WEEKDAYS.indexOf(m[2].slice(0, 3).toLowerCase()) - now.getDay() + 7) % 7, how = m[1].toLowerCase(); return { readings: how === 'last' ? [span(at(d - 7))] : how === 'next' ? [span(at(d || 7)), span(at((d || 7) + 7))] : [span(at(d))] } })
  sub(String.raw`(?<!\p{L})(?:(?:in|during|for|from|of|throughout)\s+)(?:the\s+)?(?:years?\s+)?(${YEAR})(?:\s*(?:,|and|or|&)\s*(?:in\s+)?(${YEAR}))?(?![\p{L}\d]|\s*[-–/]\s*\d|\s+(?:to|until|till)\s)`, (m) => ({ readings: [[m[1], m[2]].filter(Boolean).map((y) => months(0, 11, +y))] }))
  // "Since Monday", "by Friday": which rows that are, depends on more than on their weekday.
  sub(String.raw`(?<!\p{L})(?:by|until|till|before|since|after|from|through)\s+(?:last\s+|next\s+|this\s+)?${DAYNAME}${END}`, () => ({ readings: [] }))
  // "A 2018 car": the year itself, where the list has one.
  sub(String.raw`(?<![\p{L}\d.,$€£:/-]|\d\s)(${YEAR})(?=\s+\p{L})`, (m) => ({ readings: [[months(0, 11, +m[1])]], bare: true }))
  return { list: found, rest: rest.replace(/[ \t]+/g, ' ').trim() }
}
// Whether a date of the list lies in one of these spans: true or false, and null where that cannot be told, such as a whole year against one month. bare: the dates of the list have no year. turn: they run over the end of a year.
function inside(n, spans, bare, turn) {
  const x = ((Math.floor(n) % 10000) + 10000) % 10000, m = Math.floor(x / 100), d = x % 100, Y = clock.now().getFullYear()
  const one = ({ from, to, months, day }) => {
    if (months) return m ? months.includes(m) : null
    if (day) return d ? x === day : m && m !== Math.floor(day / 100) ? false : null
    const lie = (y, low, high) => { const a = y * 10000 + (m || 1) * 100 + (d || 1), b = y * 10000 + (m || 12) * 100 + (d || 31), end = high % 100 > 27 ? Math.floor(high / 100) * 100 + 31 : high; return a >= low && b <= end ? true : b < low || a > end ? false : null }
    if (!bare) return lie(Math.floor(n / 10000), from, to)
    // "Since March" in a list of one year.
    if (!from || to === OPEN) return turn ? null : lie(0, from % 10000, to % 10000)
    const all = [Y - 1, Y, Y + 1].map((y) => lie(y, from, to))
    return all.includes(true) ? (to - from < 9000 ? true : null) : all.includes(null) ? null : false
  }
  const all = spans.map(one)
  return all.includes(true) ? true : all.includes(null) ? null : false
}
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A word as one and as many: "tent" and "tents", "city" and "cities". Months and days also with their short names.
// "News" are not something new.
const forms = (w) => /^news?$/i.test(w) ? [w] : [...new Set([w, w + 's', w + 'es', w.replace(/y$/i, 'ies'), w.replace(/ies$/i, 'y'), w.replace(/([^s])s$/i, '$1'), w.replace(/(s|x|z|ch|sh)es$/i, '$1'), ...(new RegExp(`^(?:${DAYNAME}|${MON})$`, 'iu').test(w) ? [w.slice(0, 3)] : [])])].filter((x) => x === w || x.length > 2)
const any = (w) => `(?:${forms(w).map((x) => escape(x).replace(/['’]/g, "['’]")).join('|')})`
// "Non-refundable" is not refundable.
const like = (w) => new RegExp(`(?<![\\p{L}\\p{N}])(?<!(?<!\\p{L})(?:non|not|no)[ -]?)${any(w)}(?![\\p{L}\\p{N}])`, 'iu')
const set = (s) => new Set(s.split(' '))
// Small words, which say nothing about the rows.
const GRAMMAR = set("a an the and or but if so as that this these those there here it its i me my mine we us our ours you your yours he him his she her hers they them their theirs who whom whose which what when where why how is am are was were be been being do does did done have has had having can could will would shall should may might must to of in on at for with by from into onto up out about via per please ok okay hi hello hey thanks thank yes just only also too very really simply quite some any many much each every all both either one ones then now because while let let's")
// Those of asking and of the page itself. Where only some of the rows are called so ("Order 1204" beside "Return 88"), they are a kind like others.
const ASKING = set('tell show find give list look looking search searching see check know want wants need needs like help compare choose pick select say says said ask name names named called answer open go going visit read get use click press scroll page pages site sites website websites web internet online browser link links table tables column columns row rows entry entries item items thing things something anything everything product products article articles option options offer offers order orders choice choices result results shop shops store stores catalog catalogue menu button section number numbers value values amount amounts listed shown given currently moment exactly precisely according based following detail details info information kind kinds type types possible actually usually probably maybe perhaps wondering wonder question total totals money')
// What the app has no answer to by itself. It never is explained by the words of the rows.
const OPENLY = set('more less fewer than over under above below between before after since until till during next second third fourth fifth other others another else different same instead already still yet left again available without not no never none nor neither except excluding besides apart cannot half early late ago recent recently lately soon later earlier sooner extra additional')
// What the rows do: "costs the least", "leaves first". In front of a name it says which of them: "paid apps".
const DOES = /^(?:costs?|costing|priced|pays?|paid|paying|spen[dt]s?|spending|earn(?:s|ed|ing)?|makes?|made|charg(?:e|es|ed)|takes?|took|lasts?|lasted|weigh(?:s|ed)?|play(?:s|ed|ing)?|wins?|won|loses?|lost|scor(?:e|es|ed)|sells?|sold|leaves?|arriv(?:e|es|ed)|departs?|starts?|started|ends?|ended|begins?|runs?|gain(?:s|ed)?|rises?|rose|risen|falls?|fell|fallen|drop(?:s|ped)?|grows?|grew|leads?|led|owns?|holds?|uses?|contains?|includes?|belongs?|owed?|owes|lives?|scored|happen(?:s|ed)?)$/
// What somebody does with the rows: "which orders did I place".
const DIDS = /^(?:place|make|buy|order|get|pay|spend|take|play|watch|read|use|eat|drink|visit|see|find|drive|run|walk|ride|sell|earn|win|lose|score|work|travel|fly|go|book|rent|record|do|need|want|expect|choose|pick)$/
const COMMANDS = /^(?:add|put|move|save|buy|order|book|sort|write|send|open|click|press|start|say|tell|take|go|choose|pick|select|visit)$/
// Such a verb goes with the time that is asked for: "which was posted last".
const EVENTS = /^(?:posted|updated|released|published|joined|hired|opened|created|added|born|founded|built|launched|signed|started|arrived|made|came|written|edited|changed|modified|filed|registered|ordered|bought|sent|received|due|expires?|ends?|begins?)$/
const JOINS = /^\s*(?:,|&|\/|\b(?:and|or|plus)\b)\s*(?:(?:and|or|the|of|for|from|by|in|on|at|with)\s+)*$/i
// What is not meant: "that is not a tent", "except the stoves", "without stops".
const NOT = /(?<!\p{L})(?:not|no|nor|never|none|neither|except|excluding|without|besides|(?:other|different) than|apart from|cannot|\p{L}+n['’]t)(?!\p{L})(?:\s+(?!(?:which|what|who|is|are|has|costs?|but|and)(?!\p{L}))[\p{L}'’-]+){0,4}/giu
// "The second cheapest" is neither the first nor the last of a comparison.
const NTH = new RegExp(`(?<!\\p{L})(?:second|third|fourth|fifth|2nd|3rd|[4-9]th|next)[ -](?=(?:${MOST.source.slice(2, -2)})(?!\\p{L}))`, 'iu')
// The words, numbers and commas of a request. by: what explains a word. s: its sentence.
function tokens(text) {
  const out = []
  let s = 0
  for (const m of text.matchAll(/\p{L}(?:[\p{L}\p{N}'’&.+-]*[\p{L}\p{N}+])?|\d+(?:[.,:]\d+)*|[.;:?!,()]|\n/gu)) {
    if (/^[.;:?!\n]$/.test(m[0])) { s++; continue }
    out.push({ w: m[0], low: m[0].toLowerCase().replace(/’/g, "'").replace(/'(?:s|m|re|ve|ll|d)$/, ''), i: m.index, s, mark: /^[,()]$/.test(m[0]), num: /^\d/.test(m[0]), by: '' })
  }
  return out
}
module.exports = { clock, plainer, MOST, SUM, ADDRESS, TAG, COUNTS, COUNT, MON, TIME, DATE, SHORT, value, number, limits, times, inside, escape, forms, any, like, GRAMMAR, ASKING, OPENLY, DOES, DIDS, COMMANDS, EVENTS, JOINS, NOT, NTH, tokens }
