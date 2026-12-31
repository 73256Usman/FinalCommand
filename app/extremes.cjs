'use strict'
// "The cheapest", "the oldest", "the three highest": judged by eye a small model picks wrong as soon as a
// list is long. The app reads the values, compares them, and says which rows stand at both ends.
const MOST = /\b(?:most|least|best|worst|top|bottom|first|last|cheap(?:er|est)|expensive|minimum|maximum|min|max|(?!(?:west|east|test|rest|request|guest|interest|forest|harvest|invest|suggest|protest|contest|honest|modest|arrest|chest|nest|quest|digest|manifest|budapest|earnest|midwest|northwest|southwest|everest|pest|vest|zest|conquest|bequest|inquest|priest)\b)\w{2,}est)\b/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const amount = (s, dots) => {
  let t = String(s).replace(/[\s'’\u00a0]/g, '')
  if (dots) t = t.replace(/\.(?=\d{3}(?!\d))/g, '')
  if (/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else t = t.replace(/,/g, '')
  if (/^-?\d{1,3}(?:\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, '')
  return /^-?\d+(?:\.\d+)?$/.test(t) ? Number(t) : NaN
}
// One date as a number that sorts. "swap" reads 03/04 as month and day.
function day(s, swap) {
  let m
  if (/^(?:19|20)\d{2}$/.test(s)) return +s * 10000
  if ((m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/.exec(s))) return +m[1] * 10000 + +m[2] * 100 + +(m[3] || 0)
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(s))) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3], [d, mo] = swap ? [+m[2], +m[1]] : [+m[1], +m[2]]
    return mo > 12 || d > 31 ? NaN : y * 10000 + mo * 100 + d
  }
  if ((m = /^(\d{1,2})[-/.](\d{4})\b/.exec(s))) return +m[1] > 12 ? NaN : +m[2] * 10000 + +m[1] * 100
  if ((m = new RegExp(`^(?:(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+)?${MONTH}\\s*(?:(\\d{1,2})(?:st|nd|rd|th)?,?\\s+)?(\\d{4})\\b`, 'i').exec(s))) return +m[4] * 10000 + (MONTHS.indexOf(m[2].toLowerCase()) + 1) * 100 + +(m[1] || m[3] || 0)
  return NaN
}
const NUM = String.raw`-?\d{1,3}(?:[ ,.'’\u00a0]\d{3})+(?!\d)(?:[.,]\d{1,2})?|-?\d+(?:[.,]\d+)?`
const SIGN = String.raw`(?:US|A|C|NZ)?\$|€|£|¥|₹|USD|EUR|GBP|CHF|CAD|AUD`
const PRICE = new RegExp(String.raw`(?:(?<![\w%)]\s?)-)?(?:${SIGN})\s?(${NUM})(?![\d])|(${NUM})\s?(?:euros?\b|dollars?\b|pounds?\b(?! of)|kr\b|zł|${SIGN})`, 'i')
// What costs nothing has no number.
const FREE = /^(?:free|gratis|kostenlos)$/i
// Such words stand where the others have their number, and never over a column.
const INSTEAD = /^(?:free|gratis|kostenlos|sold out|on request|not available|unavailable)\b/i
// "4.5 (1,204)": the rating, and how many gave one.
const VOTES = /^(\d{1,2}[.,]\d{1,2})\s?\(\d[\d.,'’]*\s?[KM]?(?:\s\p{L}+)?\)$/iu
// "$60 - $200", with both of its ends as prices.
const RANGE = new RegExp(String.raw`^\s*(${SIGN})?\s?(${NUM})\s?([kmb](?![a-z]))?\s?(${SIGN})?\s?(?:[-–—]|to|bis)\s?(${SIGN})?\s?(${NUM})\s?([kmb](?![a-z]))?\s?(${SIGN})?(?![\w%°])`, 'i')
function range(v) {
  const m = RANGE.exec(v), sign = m && (m[1] || m[4] || m[5] || m[8])
  if (!sign) return null
  const many = m[7] || '', first = m[3] || many, size = (n, k) => amount(n, false) * (MANY[k.toLowerCase()] || 1)
  return size(m[2], first) < size(m[6], many) ? { said: m[0].trim(), low: sign + m[2] + first, high: sign + m[6] + many } : null
}
// "$34 an hour": what the price is for.
const PER = /\s?(?:\/\s?|\b(?:per|an?|pro)\s)(hour|hr|h|day|week|wk|month|mo|year|yr|annum|night|person|pp|piece|item|unit|user|seat|kg|lb|pound|oz|g|l|lit(?:er|re)|m²|sqm|mile|km|stunde|tag|woche|monat|jahr|nacht|stück)s?(?![\p{L}\d])\.?/iu
// "950K" and "1.2M" stand for thousands and millions.
const MANY = { k: 1e3, tsd: 1e3, thousand: 1e3, m: 1e6, mio: 1e6, mln: 1e6, million: 1e6, b: 1e9, bn: 1e9, mrd: 1e9, billion: 1e9 }
const WORDS = String.raw`(?:thousand|million|billion|mio|mln|mrd|tsd|bn)(?!\p{L})\.?`
// What is crossed out was the price before.
const OLD = new RegExp(String.raw`(?:(?:${SIGN})\s?)?(?:${NUM})\s?(?:${SIGN}|%|\p{L}{1,12})?\s?\(crossed out\)`, 'giu')
// The same in words, and what is only taken off the price or added to it.
const WAS = new RegExp(String.raw`(?:\b(?:was|before|instead of|rrp|msrp|uvp|statt|list price|regular(?: price)?|originally|save|you save)\b:?\s*(?:${SIGN})?\s?(?:${NUM})\s?(?:${SIGN})?|(?:${SIGN})\s?(?:${NUM})\s?(?:off|discount|cheaper|saved|rabatt|coupon|cashback)\b)`, 'giu')
// A minus as it is printed, "−7 °C", also in front of the money. Between two numbers it stands for "to".
const MINUS = /(?<![\d\p{L}%°)$€£¥₹]\s?)(?:−\s?|–)(?=[$€£¥₹]?\s?\d)/gu
// "1h 55m" and "45 min" in minutes.
const HOURS = String.raw`(?:h|hrs?|hours?|std|stunden?)(?!\p{L})\.?`, MINUTES = String.raw`(?:m|mins?|minutes?|minuten?)(?!\p{L})\.?`
const DAYS = String.raw`(?:d|days?|tage?)(?!\p{L})\.?`
const lasts = (v) => { const m = new RegExp(String.raw`^(?:(\d{1,3})\s?${DAYS})?[\s,]*(?:and |und )?(?:(\d{1,3})\s?${HOURS})?[\s,]*(?:and |und )?(?:(\d{1,4})\s?${MINUTES})?$`, 'iu').exec(v.trim()); return m && (m[1] || m[2] || m[3]) ? +(m[1] || 0) * 1440 + +(m[2] || 0) * 60 + +(m[3] || 0) : NaN }
// Units that measure the same thing, in their smallest one. "m" are metres beside km and minutes beside hours.
const SAME = {
  distance: { mm: 0.001, cm: 0.01, m: 1, meter: 1, metre: 1, km: 1000, kilometer: 1000, kilometre: 1000, ft: 0.3048, feet: 0.3048, foot: 0.3048, yd: 0.9144, yard: 0.9144, mi: 1609.344, mile: 1609.344 },
  size: { byte: 1, b: 1, kb: 1e3, kib: 1024, mb: 1e6, mib: 1048576, gb: 1e9, gib: 1073741824, tb: 1e12, tib: 1099511627776 },
  time: { s: 1, sec: 1, second: 1, sek: 1, sekunde: 1, m: 60, min: 60, minute: 60, minuten: 60, h: 3600, hr: 3600, hour: 3600, std: 3600, stunde: 3600, stunden: 3600, d: 86400, day: 86400, tag: 86400, tage: 86400, tagen: 86400, w: 604800, wk: 604800, week: 604800, woche: 604800, wochen: 604800, mo: 2629800, month: 2629800, monat: 2629800, monate: 2629800, monaten: 2629800, y: 31557600, yr: 31557600, year: 31557600, jahr: 31557600, jahre: 31557600, jahren: 31557600 },
  weight: { mg: 0.001, g: 1, gram: 1, kg: 1000, kilo: 1000, oz: 28.35, ounce: 28.35, lb: 453.6, pound: 453.6 },
  volume: { ml: 1, cl: 10, dl: 100, l: 1000, liter: 1000, litre: 1000 },
}
const family = (all) => Object.entries(SAME).find(([, by]) => all.every((u) => u in by))
const clean = (s) => s.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()
const cellsOf = (l) => (l.includes('|') ? l.replace(/^\s*\|/, '').split('|').map(clean) : l.includes('\t') ? l.split('\t').map(clean) : null)
// What one row says: the name of a column, the text of its value, and which column it is. free: an entry of a list whose parts stand side by side, with no names over its columns.
function values(line, head, free) {
  line = line.replace(OLD, ' ').replace(MINUS, '-')
  const cells = cellsOf(line)
  if (cells) {
    while (cells.length && !cells.at(-1)) cells.pop()
    if (cells.length < 2) return []
    // Several numbers in one place, such as "47%, 71 games", say themselves what each of them is.
    const many = (c) => (c.match(/\d[\d.,'’]*/g) || []).length > 1 && !day(c, false) && !day(c, true) && !/^\d{1,2}:\d{2}/.test(c)
    return cells.flatMap((c, i) => { const u = !head && (free || many(c)) ? units(c) : []; return (u.length ? u : [[head?.[i] || 'column ' + (i + 1), c]]).map((x) => [...x, i + 1]) }).filter(([, c]) => (/\d/.test(c) || FREE.test(c)) && c.length < 40)
  }
  return units(clean(line)).slice(0, 6)
}
// Two columns with the same unit, such as the share of the wins and that of the games, are two different things.
const plain = (k) => k.replace(/ in column \d+$/, '')
function split(rows) {
  const cols = (r, k) => new Set(r.v.filter(([x]) => x === k).map(([, , at]) => at)).size
  for (const k of new Set(rows.flatMap((r) => r.v.map(([x]) => x)))) if (rows.filter((r) => cols(r, k) > 1).length >= rows.length / 2) for (const r of rows) for (const x of r.v) if (x[0] === k) x[0] = `${k} in column ${x[2]}`
  return rows
}
// "55 min" beside "1h 10m" is a duration as well.
function even(rows) {
  const long = (r) => r.v.some(([k]) => k === 'duration')
  if (rows.some(long)) for (const r of rows) if (!long(r)) { const x = r.v.find(([k]) => /^(?:d|day|tag|tage|h|hr|hour|std|stunde|m|min|minute|minuten)$/.test(k)); if (x) x[0] = 'duration' }
  // "350 m" beside "1.2 km", "3 hours" beside "2 days" and "880 KB" beside "1.2 GB" are of one kind, where each row has one of them in the same place.
  for (const [name, by] of Object.entries(SAME)) {
    const some = rows.map((r) => r.v.filter(([k]) => k in by)), has = some.filter((v) => v.length)
    if (has.length < rows.length * 0.8 || has.some((v) => v.length > 1) || new Set(has.map(([x]) => x[2])).size > 1 || new Set(has.map(([x]) => x[0])).size < 2) continue
    if (family([...new Set(has.map(([x]) => x[0]))])?.[0] === name) for (const [x] of has) x[0] = name
  }
  // "9.1 Superb" beside "8.4 Fabulous": the words say no more than the number, and are no unit.
  for (const at of new Set(rows.flatMap((r) => r.v.map((x) => x[2])).filter(Boolean))) {
    const has = rows.map((r) => r.v.filter((x) => x[2] === at)).filter((v) => v.length), keys = new Map()
    if (has.length < Math.max(4, rows.length * 0.8) || has.some((v) => v.length > 1)) continue
    for (const [x] of has) keys.set(x[0], (keys.get(x[0]) || 0) + 1)
    if (keys.size > 1 && Math.max(...keys.values()) <= has.length / 2 && has.every(([x]) => /^\d+[.,]\d \p{L}/u.test(x[1]))) for (const [x] of has) { x[0] = 'column ' + at; x[1] = x[1].replace(/ .*$/, '') }
  }
  return rows
}
// A share such as "2.27:1 KDA" counts by its first number.
const SHARE = /(\d\.\d+)\s?:\s?1(?=\s?\p{L}|\s*$)/gu
// Prices, dates and numbers with a unit in some words: { price: "$5", star: "4 stars" }
function units(s) {
  const out = []
  s = s.replace(SHARE, '$1')
  if (FREE.test(s.trim())) return [['price', s.trim()]]
  // "Was $120 now $60" and "$20 off, now $89" have one price, and "Save $20" alone has none.
  const now = s.replace(WAS, ' ; ')
  if (now !== s && PRICE.test(now)) s = now
  else if (now !== s && !/\d/.test(now)) return [[/\b(?:save|off|discount|cheaper|saved|rabatt|coupon|cashback)\b/i.test(s) ? 'discount' : 'price before', PRICE.exec(s)?.[0] || s]]
  // "$41.62/mo. or $999": the whole price is the one to compare.
  s = s.replace(new RegExp(`(?:${SIGN})\\s?(?:${NUM})${PER.source}[\\s.,]*(?:or|oder)\\s+(?=(?:${SIGN})\\s?\\d)`, 'iu'), '')
  const p = PRICE.exec(s)
  let much = p && p[0] + (new RegExp(`^(?:[kmb](?!\\p{L})|\\s?${WORDS})`, 'iu').exec(s.slice(p.index + p[0].length))?.[0] || '')
  // The whole of "$60 - $200" and of "$34 an hour", with what stands in front of it in "60 - 200 €".
  if (p) {
    const from = new RegExp(`(?:${NUM})\\s?(?:[-–—]|to|bis)\\s?$`, 'i').exec(s.slice(0, p.index))?.[0] || '', all = range(from + s.slice(p.index))
    if (all) much = all.said
    much += new RegExp('^' + PER.source, 'iu').exec(s.slice(s.indexOf(much) + much.length))?.[0] || ''
    out.push(['price', much.trim()])
  }
  let rest = p ? s.replace(much, ' ; ') : s
  const long = new RegExp(`(?<![\\p{L}\\d.,:])(?:(?:\\d{1,3}\\s?${DAYS}[\\s,]{0,2}(?:and |und )?)?\\d{1,3}\\s?${HOURS}[\\s,]{0,2}(?:and |und )?\\d{1,2}\\s?${MINUTES}|\\d{1,3}\\s?${DAYS}[\\s,]{0,2}(?:and |und )?\\d{1,2}\\s?${HOURS})`, 'iu').exec(rest)
  if (long) { out.push(['duration', long[0]]); rest = rest.replace(long[0], ' ; ') }
  const dated = new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|\\d{1,2}[/.]\\d{4}|(?:\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+)?${MONTH}\\s*(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?\\d{4})\\b`, 'i').exec(rest)
  if (dated) out.push(['date', dated[0]])
  const more = dated ? rest.replace(dated[0], ' ; ') : rest
  for (const m of more.matchAll(new RegExp(`(?<![\\p{L}\\d.,-]|\\d:)(${NUM})(\\s?(?:[KMBk](?!\\p{L})|${WORDS})(?=\\s\\p{L}{3}))?\\s?(%|°[CF]?|[\\p{L}][\\p{L}/²³]{0,11})(?![\\p{L}])`, 'gu'))) {
    const unit = m[3].toLowerCase().replace(/(?<=\p{L}{2})s$/u, '')
    // "1st" is a place, and 950K has no unit.
    if (!out.some(([k]) => k === unit) && !MONTHS.includes(unit.slice(0, 3)) && !/^(?:[KMBk]|st|nd|rd|th)$/.test(m[3])) out.push([unit, m[1] + (m[2] || '') + ' ' + m[3]])
  }
  // On a card, the word stands where the others have their price.
  if (!p) { const none = /(?:^|[,|])\s*(free|gratis|kostenlos)\s*(?=[,|]|$)/i.exec(s); if (none) out.push(['price', none[1]]) }
  return out
}
// All values of one column as numbers, or nothing when they are not of one kind.
function numbers(list) {
  list = list.map((v) => v.replace(SHARE, '$1').replace(MINUS, '-').replace(VOTES, '$1'))
  if (list.some((v) => PRICE.test(v))) {
    // "$34 an hour" and "$62,000 a year" say nothing about each other.
    const per = new Set(list.map((v) => PER.exec(v)?.[1].toLowerCase()).filter(Boolean))
    if (per.size > 1 || (per.size && /^(?:h|hr|hour|day|week|wk|mo|month|year|yr|annum|stunde|tag|woche|monat|jahr)$/.test([...per][0]) && !list.every((v) => PER.test(v) || FREE.test(v.trim())))) return null
    if (per.size) list = list.map((v) => v.replace(PER, ''))
    // Of "$60 - $200" the first number counts for the lowest of all, and the second one for the highest.
    const wide = list.map(range)
    if (wide.some(Boolean)) { const a = numbers(list.map((v, i) => wide[i]?.low || v)), b = numbers(list.map((v, i) => wide[i]?.high || v)); return a && b && { ...a, top: b.n } }
    const paid = list.find((v) => PRICE.test(v))
    list = list.map((v) => (FREE.test(v.trim()) ? paid.replace(new RegExp(NUM), '0') : v))
  }
  // "K12" and "Room 5" are names.
  if (list.some((v) => /^\p{L}/u.test(v) && !new RegExp(`^(?:${SIGN}|${MONTH})`, 'i').test(v))) return null
  const long = list.map(lasts), hours = (v) => /\d\s?(?:h|std)/i.test(v), minutes = (v) => /\d\s?m/i.test(v), days = (v) => /\d\s?(?:d|tag)/i.test(v)
  if (long.every(Number.isFinite) && [hours, minutes, days].filter((is) => list.some(is)).length > 1) return { is: 'number', n: long, unit: 'minutes' }
  const clock = list.map((v) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(v); return m ? ((+m[1] % (m[4] ? 12 : 100)) + (/p/i.test(m[4] || '') ? 12 : 0)) * 3600 + +m[2] * 60 + +(m[3] || 0) : NaN })
  if (clock.every(Number.isFinite)) {
    // Beside "1:02:33", "12:04" are twelve minutes. More than 23 hours are none of a day.
    const three = list.map((v) => /^\d+:\d{2}:\d{2}/.test(v)), mixed = three.some(Boolean) && !three.every(Boolean)
    return { is: 'time', n: mixed ? clock.map((x, i) => (three[i] ? x : x / 60)) : clock, long: mixed || clock.some((x) => x >= 86400) }
  }
  const a = list.map((v) => day(v, false)), b = list.map((v) => day(v, true)), okA = a.every(Number.isFinite), okB = b.every(Number.isFinite)
  if (okA || okB) {
    // Day and month cannot be told apart here. Saying nothing is better than a wrong order.
    if (okA && okB && a.some((x, i) => x !== b[i])) return null
    return { is: 'date', n: okA ? a : b }
  }
  // 12.500 is twelve thousand in one country and twelve and a half in another. The column has to tell.
  const three = list.some((v) => /\d,\d{3}\.\d/.test(v)) ? [] : list.filter((v) => /\d\.\d{3}(?!\d)/.test(v)), money = list.every((v) => PRICE.test(v))
  const dots = three.length > 0 && (money || list.some((v) => /\d,\d{1,2}(?!\d)|\d(?:\.\d{3}){2}/.test(v)))
  if (three.length && !dots && (three.length < list.length || !list.some((v) => /(?<!\d)0\./.test(v)))) return null
  const unit = (t) => t.replace(/(?<!\p{L})(?:ago|vor|about|ca|left|away|old)(?!\p{L})/giu, '').replace(/[^\p{L}%°$€£¥₹]/gu, '').toLowerCase().replace(/s$/, '')
  const part = list.map((v) => {
    const all = v.match(new RegExp(NUM, 'g'))
    if (all?.length !== 1) return null
    const i = v.indexOf(all[0]), rest = v.slice(i + all[0].length), many = /^\s?([kmb]|thousand|million|billion|mio|mln|mrd|tsd|bn)(?!\p{L})/iu.exec(rest)
    return { n: amount(all[0], dots) * (/^\s*-/.test(v.slice(0, i)) ? -1 : 1), many: many?.[1] || '', all: unit(v.slice(0, i) + rest), rest: unit(v.slice(0, i) + rest.slice(many?.[0].length || 0)) }
  })
  if (!part.every((x) => x && Number.isFinite(x.n))) return null
  // "5 m" are metres and "5 B" are bytes. Only where a K or an M stands beside others, they are thousands and millions.
  const tails = new Set(part.map((x) => x.many)), big = tails.size > 1 && [...tails].some((t) => /^(?:[KkM]|\p{L}{2,})$/u.test(t))
  if (big && part.some((x) => /^b$/i.test(x.many) && x.n > 99)) return null
  // 900 g and 2 kg are not compared by their numbers alone.
  const kinds = new Set(part.map((x) => (big ? x.rest : x.all)))
  if (kinds.size > 1 && !(big && kinds.size === 2 && kinds.has(''))) { const by = !big && family([...kinds])?.[1]; return by ? { is: 'number', n: part.map((x) => x.n * by[x.all]), by } : null }
  return { is: 'number', n: part.map((x) => x.n * ((big && MANY[x.many.toLowerCase()]) || 1)) }
}
// "Which game", "how many old games" and "the cheapest used game" name what the rows are.
const BEHIND = String.raw`(?=\s+(?:on|in|of|for|from|under|over|at|with|that|which|here|there|and|to|by|this|the|is|are|was|were|do|does|did|has|have|had|can|will|costs?|weighs?|lasts?|takes?|gets?|got|won|lost|sold|sells?|scored|needs?|uses?|pays?|runs?|now|today)(?!\p{L})|\s*[?.!,;:]|\s*$)`
const CALLED = new RegExp(String.raw`(?<!\p{L})(?:(?:which|what|how many|all|every|each)\s+(?:(?:\p{L}+\s+){0,2}?(\p{L}{3,})${BEHIND}|(\p{L}{3,}))|(?:of|among)\s+(?:the|these|those)\s+(?:\p{L}+\s+)?(\p{L}{2,}s)${BEHIND}|(?:${MOST.source.slice(2, -2)})\s+(?:\p{L}+\s+){0,2}?(\p{L}{3,})${BEHIND})`, 'giu')
const STOP = /^(?:the|and|are|our|your|their|there|with|from|have|has|had|does|did|for|that|this|page|all|what|was|were|you|can|tell|please|list|each|which|who|whose|when|where|how|site|website|put|add|get|give|find|show|want|need|name|names|one|ones|row|rows|item|items|most|least|best|worst|top|bottom|first|last|price|cost|costs|buy|open|look|check|html?|php|index)$/i
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const JOINS = /^\s*(?:,|&|\/|\b(?:and|or|plus)\b)\s*(?:(?:and|or|the|of|for|from|by|in|on|at|with)\s+)*$/i
// The name of an entry and its short words, without the sentences that describe it.
const short = (l) => l.split(/, |\s[|·•]\s/).filter((x) => (x.match(/\p{L}+/gu) || []).length < (/\p{L}[.!?]$/u.test(x.trim()) ? 4 : 7))
const brief = (all) => all.flatMap((l) => (/^(?:heading|link)$/.test(sort(l)) ? [l] : short(l))).map(clean)
const briefly = (r) => r.brief || [label(r), ...(cellsOf(r.text) || [clean(r.text)]).flatMap(short)]
// Where to look is not what to look for: "on example.com/tents".
const ADDRESS = /https?:\/\/\S+|(?<![\p{L}\d@.-])(?:[\w-]+\.)+[a-z]{2,}\/\S*/giu
// Words of the request that stand in some of the rows and not in all of them narrow the list down.
function narrow(rows, want, whole = rows, kind) {
  const ask = want.replace(ADDRESS, ' ')
  const tests = []
  for (const m of ask.matchAll(/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)[\s-]*(\p{L}+)?/gu)) {
    const both = m[2] && new RegExp(`(?<![\\p{L}\\p{N}.,])${escape(m[1])}[\\s-]*${escape(m[2].replace(/(?:es|s)$/i, ''))}`, 'iu')
    if (both && rows.some((r) => both.test(r.text))) tests.push([m[0].trim(), both])
  }
  for (const w of new Set(ask.match(/\p{L}[\p{L}\p{N}'’&.-]*[\p{L}\p{N}]/gu) || [])) {
    if (w.length < 3 || w.length > 60 || STOP.test(w) || MOST.test(w)) continue
    tests.push([w, new RegExp(`(?<![\\p{L}\\p{N}])${escape(w).replace(/(?<=\p{L}{3})s$/iu, 's?')}(?![\\p{L}\\p{N}])`, 'iu')])
  }
  // The one column in which a word stands, and what the request says between two words.
  const column = (re) => { const at = new Set(whole.flatMap((r) => (cellsOf(r.text) || []).flatMap((c, i) => (re.test(c) ? [i] : [])))); return at.size === 1 ? [...at][0] : -1 }
  const between = (a, b) => { const at = ask.indexOf(a) + a.length; return ask.slice(at, ask.indexOf(b, at)) }
  // "Tom and Anna": two values of one column never stand in one row, so rows with either of them count.
  const parts = []
  for (const [w, re] of tests) {
    const p = parts.at(-1)
    if (p && JOINS.test(between(p.last, w)) && column(re) >= 0 && column(re) === column(p.re) && !whole.some((r) => re.test(clean(r.text)) && p.re.test(clean(r.text)))) Object.assign(p, { w: p.w + '" or "' + w, last: w, re: new RegExp(p.re.source + '|' + re.source, 'iu') })
    else parts.push({ w, last: w, re })
  }
  const used = [], none = [], called = new Set([...want.matchAll(CALLED)].map((m) => m[1] || m[2] || m[3] || m[4]))
  let unsure = false, either = ''
  for (const { w, re } of parts) {
    // "Which bank" asks for one of the rows. That only some of them have the word in their name does not make the others something else, but a column with "bank" and "insurance" does.
    // "The most comments" asks for a number, "665 comments", that a row has or has not.
    if (called.has(w) && rows.filter((r) => new RegExp(`\\d\\s?[kmb]?\\s?${re.source}`, 'iu').test(clean(r.text))).length < 2) {
      const own = new RegExp(`^(?:[\\p{L} ]{2,20}:)?\\s*(?:${re.source})\\s*$`, 'iu'), alone = (r) => briefly(r).some((x) => own.test(x)), said = rows.filter((r) => briefly(r).some((x) => new RegExp(`(?<!_)${re.source}(?!_)`, 'iu').test(x)))
      if (!said.length ? !whole.some(alone) : said.filter(alone).length < said.length * 0.8) {
        // Under the heading "Banks" and in the column "Bank", every row is one.
        if (!said.length || said.length === rows.length || new RegExp(`(?<!\\p{L})${escape(w.replace(/(?<=\p{L}{3})s$/iu, ''))}(?:e?s)?(?!\\p{L})`, 'iu').test(whole.named || '')) continue
        if (kind) { rows = said; used.push(w) }
        else either = w
        continue
      }
    }
    const hit = rows.filter((r) => re.test(clean(r.text)))
    if (hit.length && hit.length < rows.length) { rows = hit; used.push(w) }
    // The word is in the list, only not in these rows.
    else if (!hit.length && whole.some((r) => re.test(clean(r.text)))) {
      none.push(w)
      // "Anna and Eva" are two rows, and "the failed ones of Anna and the good ones of Eva" compares two groups. Only "Anna Holm" in one breath is one name that is not there.
      if (parts.some((p) => used.includes(p.w) && (JOINS.test(between(p.last, w)) || (column(p.re) >= 0 && column(p.re) === column(re) && /\S/.test(between(p.last, w)))))) unsure = true
    }
  }
  return { rows, used, none, unsure, either }
}
// The last row of a table adds up the others and is none of them. "Total Recall" is a film.
const TOTAL = /^\W*(?:(?:grand|sub|overall)[ -]?)?(?:totals?|sum|average|avg|mean|gesamt|insgesamt|summe)(?: (?:costs?|amount|price|spent|spending|expenses?|sales|revenue))?\W*$/i
// "All" over the entries of a list adds them up as well.
const WHOLE = /^(?:all|overall|total|alle|alles|gesamt|insgesamt|tous|todos|tutti)$/i, ALL = new RegExp(`(?<!\\p{L})${WHOLE.source.slice(1, -1)}(?!\\p{L})`, 'iu')
// "All champions" does too, when one of its numbers is as large as those of all the others together.
const EVERY = /^(?:all|overall|total|alle|gesamt|insgesamt|tous|todos|tutti)(?: [\p{L}'’-]+){1,2}$/iu
const adds = (r, others) => (EVERY.test(label(r)) || EVERY.test(owned([r, ...others].map((x) => x.text))(0))) && r.v.some(([k, v]) => {
  const n = plain(k) !== '%' && numbers([v, ...others.map((o) => o.v.find(([x]) => x === k)?.[1]).filter(Boolean)])
  return n && n.is === 'number' && n.n.length > 3 && n.n[0] > 0 && n.n[0] >= n.n.slice(1).reduce((a, b) => a + b, 0)
})
// The words that every row has, such as the units, do not name one of them.
const owned = (texts) => { const say = texts.map((x) => clean(x).match(/\p{L}+/gu) || []); return (i) => say[i].filter((w) => !say.every((y) => y.includes(w))).join(' ') }
// The first or the last row, where it is the only one that is called "All". name: the word, at: the row.
const whole = (texts) => {
  const own = owned(texts), at = texts.length < 2 ? undefined : [0, texts.length - 1].find((i) => WHOLE.test(own(i)) && /\d/.test(texts[i])), name = at === undefined ? '' : own(at)
  return name && texts.filter((x) => new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u').test(x)).length < 2 ? { name, at } : null
}
// What the request is about, without the site, the small words and "the most" itself. "This season" and "this player" only say where the question plays.
const topics = (want) => [...new Set((want.replace(/https?:\/\/\S+|(?<![\p{L}\d])[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\p{L}\d])\S*|(?<!\p{L})(?:this|that|these|those) \p{L}+/giu, ' ').match(/\p{L}{3,}|(?<!\p{L})\p{Lu}{2}(?!\p{L})/gu) || []).filter((w) => w.length < 60 && !STOP.test(w) && !MOST.test(w) && !/^(?:how|many|much|more|less|few|fewer|than|over|under|above|below|between|some|any|they|them|its|his|her|she|him|now|also|just|only|into|been|being|will|would|could|should)$/i.test(w)).map((w) => w.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '')))]
const MONEY = /\b(?:cheap\w*|expensive|pric\w+|costs?|afford\w*|pays?|paid|spen[dt]|earn\w*|salar\w+|budget|teuer\w*|billig\w*|günstig\w*)\b|[$€£]\s?\d|\d\s?(?:[$€£]|dollars?|euros?)/iu
// "Past 7 days", "S2026", "all time": which time a text is about. A few games or days are also what somebody means by "recently".
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const SPAN = /(?<![\p{L}\d'’])(?:(yesterday)|(today|daily|this day)|(weekly)|(monthly)|(yearly|annual(?:ly)?)|(all[ -]time|lifetime|career|ever)|(recent(?:ly)?|lately)(?! \d)|(?:(this|current|last|past|previous|recent|latest)\s+(?:(\d{1,3}|\p{L}{3,6})\s+)?|(\d{1,3})[ -]?)(h|hrs?|hours?|d|days?|weeks?|mo|months?|y|years?|seasons?|games?|matches)|(?:season|s) ?((?:19|20)\d{2})|(season)|((?:19|20)\d{2}))(?![\p{L}\d])/giu
function spans(s, asks) {
  const out = new Set()
  for (const [it, before, day, week, month, year, all, few, which, n1, n2, unit, season, any, date] of s.matchAll(SPAN)) {
    // Over a list, "24 hours" is a time only by itself. "Sale ends in 5 hours" and "3-season tents" say something else.
    if (n2 && !asks && /\p{L}/u.test(s.replace(it, ''))) continue
    if (before) out.add('yesterday')
    else if (day || week || month || year || all) out.add(day ? 'day' : week ? 'week' : month ? 'month' : year ? 'year' : 'all')
    else if (few) out.add('few')
    else if (season) out.add('season').add(season)
    // "In which season" asks for one of them.
    else if (any) { if (!asks) out.add('season') }
    else if (date) out.add(date)
    else if (unit) {
      const said = n1 || n2, n = !said ? 1 : +said || NUMBERS.indexOf(said.toLowerCase()), u = unit[0].toLowerCase() + (/^mo/i.test(unit) ? 'o' : '')
      if (n < 1) continue
      const days = { h: 1 / 24, d: 1, w: 7, mo: 30, y: 365 }[u] * n
      const back = /^(?:last|previous)$/i.test(which) && !said, now = /^(?:this|current)$/i.test(which) && !said
      if (/^s/i.test(unit)) out.add(back ? 'last season' : 'season')
      else if (/^(?:g|m[^o])/i.test(unit)) { if (said) out.add('few') }
      else {
        const name = days === 1 ? 'day' : days === 7 ? 'week' : days >= 28 && days <= 31 ? 'month' : days >= 360 && days <= 366 ? 'year' : days + ' days'
        out.add((back ? 'last ' : '') + name)
        if (now) out.add('this ' + name)
        // This year is one with a number.
        if (name === 'year' && (back || now)) out.add(String(new Date().getFullYear() - back))
      }
    }
  }
  return out
}
// "Updated 2 hours ago" says when the page was made, not what the list is about.
const AGO = /(?<!\p{L})(?:updated|refreshed|synced|changed|edited|posted|published|aktualisiert|last (?:update|change|edit|sync)|as of|ago|since|until|copyright)(?!\p{L})|©|\bstand:/iu
// How well the time of a list goes with the one that the request names: 1, not at all: -1. Without a time in the request, a list of the past week is the less likely one.
const SHORT = /^(?:day|yesterday|week|few|\d+(?:\.\d+)? days|last (?:day|week))$/
function timed(list, want) {
  if (!list.size) return 0
  if (!want.size) return [...list].some((x) => SHORT.test(x)) ? -0.5 : 0
  // "The cheapest today" also asks for a list of this season.
  if (want.size === 1 && want.has('day') && [...list].every((x) => /^(?:season|year|\d{4})$/.test(x))) return 0
  const bare = (x) => x.replace(/^last /, '')
  if ([...list].some((x) => want.has(x) || (want.has('few') && (SHORT.test(x) || x === 'month')))) return 1
  // "Last week" and "past 7 days" are nearly the same, "last week" and "this week" are not. "Last season" is none of those with a number.
  return [...list].some((x) => [...want].some((y) => bare(x) === bare(y) && ![list, want].some((l) => l.has('this ' + bare(x)) || bare(x) === 'season'))) ? 0.5 : -1
}
// The rows of the list that the request is about. Of several lists on a page that is the one whose columns or heading carry its words, and else the longest table.
function gatherRows(lines, want = '') {
  const { ruled, free } = tables(lines), more = cards(lines, ruled, free), words = topics(want), money = MONEY.test(want), when = spans(want.replace(ADDRESS, ' '), true)
  // "Which champion" and "in which season" name what a row has to be. "What win rate" does not: that is a number to know of it.
  const single = (w) => w.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '')
  const sought = [...want.matchAll(/(?<!\p{L})(?:which|what) (\p{L}{3,})(?!(?: \p{L}+)? (?:rate|rating|percentage|percent|price|score|share|average|amount|number)s?(?!\p{L}))/giu)].map((m) => single(m[1])).filter((w) => words.includes(w))
  // "How many games", "the most points" and "what win rate" ask for numbers that the list has to have.
  const asked = [...want.matchAll(new RegExp(`(?:how many|number of|${MOST.source})\\s+(\\p{L}{3,})(?:\\s+(\\p{L}{3,}))?`, 'giu')), ...want.matchAll(/(?<!\p{L})(?:which|what) (\p{L}{3,}) (\p{L}{3,})/giu)].map((m) => m.slice(1).filter(Boolean).map(single).filter((w) => words.includes(w)))
  // What stands over a list: its heading, and the words right above it. Lines with numbers there belong to something else, except one that says which time the list is about.
  const over = (i) => {
    const out = []
    let time = false, near = true
    for (let j = i - 1; j >= 0 && j > i - 9 && out.length < 2; j--) {
      if (/^\[\d+\] /.test(lines[j])) continue
      const l = lines[j].replace(/\[\d+\]/g, '')
      if (/^#+ /.test(l)) { out.push(l); break }
      if (time || l.includes(' | ')) break
      time = near && l.length < 80 && !AGO.test(l) && spans(l).size > 0 && !/\d/.test(l.replace(SPAN, '').replace(/\([^)]*\)|\btop \d+/gi, ''))
      if (time || (l.length < 60 && !/\d/.test(l))) out.push(l)
      near = false
    }
    return out
  }
  const about = ({ rows, head, from = rows[0].i }) => {
    // The words that count: in the heading, in the units of the numbers, or in the rows themselves ("Tent A", "Tent B"). A paragraph is no row.
    const some = rows.slice(0, 20), most = (is) => some.filter(is).length >= some.length * 0.6, title = over(from), named = `${head} ${title.join(' ')}`, time = timed(new Set(title.flatMap((l) => [...spans(l)])), when), has = (s, w) => new RegExp(`(?<!\\p{L})${escape(w)}(?:e?s|ed|ing)?(?!\\p{L})`, 'iu').test(s)
    const units = [...new Set(some.flatMap((r) => r.v.map(([k]) => k)))].filter((k) => most((r) => r.v.some(([x]) => x === k))).map((k) => (plain(k) === '%' ? 'rate percent percentage share' : plain(k))).join(' ')
    const priced = money && (/(?<!\p{L})(?:price|cost|fare|fee|preis|kosten)s?(?!\p{L})/iu.test(head) || rows.filter((r) => r.v.some(([k, v]) => plain(k) === 'price' || PRICE.test(v))).length >= rows.length * 0.8), n = words.map((w) => (has(named, w) ? (sought.includes(w) ? 3 : 1) : has(units, w) || most((r) => r.text.length < 200 && has(r.text, w)) ? 1 : 0))
    const said = n.reduce((a, b) => a + b, priced ? 3 : 0) + 2 * asked.filter((l) => l.some((w) => !sought.includes(w) && (has(named, w) || has(units, w)))).length
    return { n: said + 3 * time, said: time < 0 && when.size ? 0 : said, it: !sought.length || priced || words.some((w, i) => n[i] && sought.includes(w)) }
  }
  const all = [...ruled.map((x) => ({ ...x, ruled: true })), ...(more.length ? [{ rows: more, head: '' }] : []), ...free].map((x) => ({ ...x, ...about(x) }))
  if (!all.length) return []
  const best = all.reduce((a, b) => (b.n > a.n ? b : a)), same = all.filter((x) => x !== best && x.n === best.n)
  // Several lists of entries side by side, and nothing in the request says which one: a comparison would mix them up or take the wrong one. Neither can a list be compared whose first places stand elsewhere on the page.
  if (best.part || (same.length && (best.free || (best.n && same.some((x) => x.free && x.rows.length >= best.rows.length))))) return []
  // "Group A" and "Group B", "2025" and "2026", "Starters" and "Desserts": headings between the rows part a list. Where the request names one of them, only the rows below it count.
  const divided = parts(lines, best.rows, !!best.ruled)
  // What stands over all of them tells none apart, and neither does a time that the request does not name.
  const own = divided.map(({ said }) => said.filter((l) => !divided.every((x) => x.said.includes(l))))
  const says = own.map((said) => said.reduce((n, l) => n + (l.length > 4 && new RegExp(`(?<![\\p{L}\\p{N}])${escape(l).replace(/s$/i, 's?')}s?(?![\\p{L}\\p{N}])`, 'iu').test(want) ? 3 : 0) + words.filter((w) => new RegExp(`(?<!\\p{L})${escape(w)}(?:e?s)?(?!\\p{L})`, 'iu').test(l)).length, 0) + (when.size ? 3 * timed(new Set(said.flatMap((l) => [...spans(l)])), when) : 0)), top = Math.max(...says), only = divided.filter((_x, i) => says[i] === top)
  const rows = top > 0 && only.length < divided.length ? Object.assign(only.flatMap((x) => x.rows), { under: [...new Set(only.map((x) => own[divided.indexOf(x)].at(-1)))] }) : best.rows
  // "At which hour" may well be about something on the page that is no list for the app.
  const sums = (best.rows.sums || []).filter((x) => !rows.under || (x.line >= rows[0].i - 3 && x.line <= rows.at(-1).i + 3)), sum = sums.length ? { ...sums[0], one: sums.length < 2 } : null
  return Object.assign(rows, { sum, named: `${best.head} ${rows.under ? only.map((x) => x.said.join(' ')).join(' ') : over(best.from ?? best.rows[0].i).join(' ')}`, fits: (best.said > 0 || top > 0) && (best.it || all.length < 2) && !same.some((x) => x.free) })
}
// The rows of a list with the headings that stand over them, from the highest one to the words right above.
function parts(lines, rows, ruled) {
  const own = new Set(rows.flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => r.i + k))), first = new Map(rows.map((r) => [r.i, r])), path = [], out = []
  let near = [], now = null
  for (let i = 0; i <= rows.at(-1).i; i++) {
    const l = lines[i], head = /^(#+) /.exec(l), r = first.get(i)
    if (r) {
      if (!now) out.push((now = { said: [...path.filter(Boolean), ...near].map((x) => clean(x.replace(/^#+ /, '').replace(/\|/g, ' '))), rows: [] }))
      now.rows.push(r)
      near = []
    } else if (own.has(i) || /^\[\d+\] /.test(l) || (!head && l.length < 60 && AGO.test(l))) continue
    else if (head) { path.length = head[1].length; path[head[1].length - 1] = l; near = []; now = null }
    else if (ruled && l.length < 60 && /\p{L}/u.test(l) && !/\s\S+\s.*[.!?]$/.test(l) && (cellsOf(l) || [l]).filter(Boolean).length === 1) { near = [...near.slice(-1), l]; now = null }
    else if (!l.includes(' | ')) near = []
  }
  // A heading over nearly every row belongs to that row, and so does one over "3 votes", "1 answer" and "20 views".
  const alike = (x) => x.rows.length > 1 && x.rows[0].v.some(([k]) => x.rows.every((r) => r.v.some(([y]) => y === k)))
  return out.length * 2 > rows.length || out.filter(alike).length < out.length / 2 ? [{ said: [], rows }] : out
}
// A button, a field: what can be used in the row above it.
const usable = (l) => /^\[\d+\] (?!link)/.test(l || '')
// The lists of a page with one line for each row, the longest first. ruled: tables. free: entries whose parts stand side by side.
function tables(lines) {
  const runs = [], ruled = [], free = [], sums = [], used = new Set()
  const width = (c) => { let n = c.length; while (n && !c[n - 1]) n--; return n }, digit = (x) => x.c.some((c) => /\d/.test(c) || INSTEAD.test(c))
  // A row of a table ends with a stroke, an entry of a list does not. Only one with nothing behind its name does ("Tent A |").
  const shut = (x) => /\|\s*$/.test(x.l), bare = (x) => width(x.c) < 2
  let y = null
  lines.forEach((l, i) => {
    // A drop-down list shows its choices with the same strokes as a table.
    const x = { l, i, c: /^\s*\[\d+\] (?:choice|field|button|checkbox|radio|switch)\b/.test(l) ? null : cellsOf(l) }
    if (!x.c) return
    const on = i > 0 && runs.at(-1)?.at(-1).i === i - 1
    // A list can follow right after a table.
    const other = on && y && !bare(x) && l.includes('|') && y.l.includes('|') && shut(x) !== shut(y) && x.c.length !== y.c.length
    if (on && !other) runs.at(-1).push(x)
    else runs.push([x])
    if (!on) y = null
    if (!bare(x)) y = x
  })
  const wide = new Map(runs.map((r) => [r, Math.max(...r.map((x) => width(x.c)))]))
  const loose = new Set(runs.filter((r) => { const all = r.filter((x) => !bare(x)); return r.every((x) => x.l.includes('|')) && (!all.length || (digit(all[0]) && !all.some(shut))) }))
  // The first column often has no name. Then the line with the names begins with a stroke, and the rows do not or have one cell more.
  const names = (top, row) => (/^\s*\|/.test(top.l) && (!/^\s*\|/.test(row.l) || top.c.length + 1 === row.c.length) ? ['', ...top.c] : top.c)
  // Between two entries, only what can be used in them may stand.
  const next = (a, b) => b[0].i - a.at(-1).i < 9 && lines.slice(a.at(-1).i + 1, b[0].i).every((l) => /^\[\d+\] /.test(l))
  for (const main of [...runs].sort((a, b) => b.length - a.length)) {
    if (used.has(main)) continue
    let table = [main]
    if (loose.has(main)) for (let i = runs.indexOf(main) + 1; i < runs.length && loose.has(runs[i]) && !used.has(runs[i]) && next(table.at(-1), runs[i]); i++) table.push(runs[i])
    // Together with the parts of it that came from further pages.
    else table = runs.filter((r) => r === main || (!used.has(r) && !loose.has(r) && wide.get(r) === wide.get(main) && (r[0].l === main[0].l || digit(r[0]))))
    const n = table.reduce((n, r) => n + r.length, 0), few = n < 4
    if (n < 2) continue
    // Buttons that sort the table stand between the names of its columns and the first row.
    const top = !loose.has(main) && digit(table[0][0]) && runs[runs.indexOf(table[0]) - 1]
    // Empty cells at the end of a line are not there. So the words of such a button count for more than the number of cells.
    const sorts = (a, b) => lines.slice(a.i + 1, b.i).some((l) => a.c.includes(clean(/^\[\d+\] button "([^"]*)"/.exec(l)?.[1] || '|')))
    if (!few && top && !used.has(top) && top.length === 1 && !digit(top[0]) && next(top, table[0]) && (sorts(top[0], table[0][0]) || names(top[0], table[0][0]).length === table[0][0].c.length)) table.unshift(top)
    if (!few) table.forEach((r) => used.add(r))
    const all = table.flat(), h = names(all[0], all[1]), open = loose.has(main), isHead = !open && !digit(all[0]) && all.slice(1).some(digit)
    const body = all.slice(isHead ? 1 : 0).filter((x) => !/^[\s|:-]+$/.test(x.l) && (!isHead || clean(x.l) !== clean(all[0].l)) && width(x.c) >= 2 && !TOTAL.test(x.c.find((c) => /\p{L}/u.test(c)) || ''))
    // Two lists that look the same have a row "All" each. In front of the next one stands more than a button.
    const blocks = body.reduce((l, x) => { if (l.length && lines.slice(l.at(-1).at(-1).i + 1, x.i).every(usable)) l.at(-1).push(x); else l.push([x]); return l }, [])
    const every = [body, ...blocks].map((b) => [b, whole(b.map((x) => x.l))]).filter(([, w]) => w).map(([b, { name, at }]) => ({ name, line: b[at].i, text: b[at].l, rows: at ? [] : b.map((x) => x.i), sure: true })).filter((x, i, l) => l.findIndex((y) => y.line === x.line) === i)
    sums.push(...every)
    if (few) continue
    // Where one stock has an arrow up and the other one down in front of its number, the arrow is its sign.
    const falls = /[▼▾↓⬇🔻🔽]\uFE0F?\s*(\|\s*)?(?=[$€£¥₹]?\s?\d)/gu, rises = /[▲▴↑⬆🔺🔼]\uFE0F?\s*(?:\|\s*)?(?=[$€£¥₹]?\s?\d)/u
    const both = body.some((x) => x.l.search(falls) >= 0) && body.some((x) => rises.test(x.l)) && !body.some((x) => rises.test(x.l) && x.l.search(falls) >= 0)
    const rows = even(body.filter((x) => body.length < 4 || !every.some((s) => s.line === x.i)).map((x) => ({ text: x.l, i: x.i, to: x.i, v: values(both ? x.l.replace(falls, (_m, bar) => (bar ? ' ' + bar : '') + '-') : x.l, isHead ? h : null, open) })))
    if (!isHead) split(rows)
    // Whoever reads the comparison has to know of a row that is not in it.
    if (rows.length < body.length) rows.sums = every
    else if (rows.length > 3 && adds(rows[0], rows.slice(1))) rows.sums = [{ name: label(rows.shift()) }]
    else if (rows.length > 3 && adds(rows.at(-1), rows.slice(0, -1))) rows.sums = [{ name: label(rows.pop()) }]
    // 1, 2, 3 in front of the rows only counts them.
    const first = isHead && h[0] ? [] : rows.map((r) => +(/^#?(\d+)(?:\.|st|nd|rd|th)?$/i.exec(r.v.find(([k]) => k === 'column 1')?.[1])?.[1] ?? NaN)), counted = first.filter((n, i) => i && n === first[i - 1] + 1).length >= Math.max(3, (first.length - 1) * 0.8)
    if (counted) for (const r of rows) r.v = r.v.filter(([k]) => k !== 'column 1')
    if (rows.length) (open ? free : ruled).push({ rows, head: isHead ? h.join(' ') : '', free: open, from: all[0].i, part: open && counted && first.find(Number.isFinite) > 1 })
  }
  return { ruled, free, sums }
}
// "All" stands over a list of champions, and a small model takes it for a heading: then the first champion gets the numbers of all. So the line goes behind the list, where other tables have their sum, and says there what it is.
const summed = (lines) => lines.length < 6000 && lines.some((l) => ALL.test(l))
function below(lines) {
  if (!summed(lines)) return lines
  const out = [...lines]
  for (const { rows } of tables(lines).sums) {
    // Only as far as nothing but buttons stands between the rows.
    let n = 1
    while (n < rows.length && lines.slice(rows[n - 1] + 1, rows[n]).every(usable)) n++
    if (n < 3) continue
    // The last row has as many buttons as those before it. What else follows belongs to the page.
    const own = Math.min(...rows.slice(1, n - 1).map((x, i) => rows[i + 2] - x - 1))
    let end = rows[n - 1] + 1
    while (end <= rows[n - 1] + own && usable(lines[end])) end++
    out.splice(rows[0], end - rows[0], ...lines.slice(rows[1], end), ...lines.slice(rows[0], rows[1]))
  }
  return out
}
// Each such line, and how it reads then. A tab with the same word elsewhere on the page is none.
function together(lines) {
  if (!summed(lines)) return new Map()
  const { ruled, free, sums } = tables(lines)
  sums.push(...(cards(lines, ruled, free).sums || []))
  return new Map(sums.filter(({ line }) => lines.indexOf(lines[line]) === lines.lastIndexOf(lines[line])).map(({ name, line }) => [lines[line], lines[line].replace(new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u'), `${name} (all entries of this list together, not one of them)`)]))
}
// What a line of a page is: a heading, a button, a link, words or only a number.
const sort = (l = '') => (/^#/.test(l) ? 'heading' : /^\[\d+\] (?!link)(\w+)/.exec(l)?.[1] || (/\[\d+\]\s*$|^[^[\]]{2,60}\[\d+\]/.test(l) ? 'link' : /\p{L}/u.test(l) ? 'words' : l && 'number'))
// Cards spread over several lines are put back together when they repeat in the same rhythm.
function cards(lines, ruled, free) {
  // In a list of orders every card has its own total.
  const sums = lines.filter((l) => /\d/.test(l) && TOTAL.test(l.replace(/[$€£¥]?\s?-?\d.*$/, '')))
  const one = lines.map((l, i) => ({ text: l, i, to: i, v: /^\[\d+\] (?!link)/.test(l) || ((ruled.length || free.length) && cellsOf(l)) || (sums.length < 3 && sums.includes(l)) ? [] : values(l) }))
  const rows = one.filter((r) => r.v.length), key = ['price', 'date', ...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, rows.filter((r) => r.v.some(([x]) => x === k))]).sort((a, b) => b[1].length - a[1].length)[0]
  if (!key || key[1].length < 4) return ruled.length || free.length ? [] : even(rows)
  const at = key[1].map((r) => r.i), end = at.at(-1), step = at[1] - at[0], most = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] }
  // The entry "All" among them is none.
  const apart = (rows) => {
    const x = rows.length > 3 && whole(rows.map((r) => r.text)), [r] = x ? rows.splice(x.at, 1) : []
    if (r) { let line = r.i; while (line < r.to && !lines[line].includes(x.name)) line++; rows.sums = [{ name: x.name, line, text: r.text, sure: true }] }
    return even(rows)
  }
  if (step < 2 || step > 11 || at.slice(1).filter((x, i) => x - at[i] === step).length < (at.length - 1) * 0.8) return apart(named(lines, rows, key[1], most))
  // What stands between two values belongs partly to the one above and partly to the one below. In front of the first value and behind the last one it shows which part is which.
  const kind = Array.from({ length: step }, (_x, o) => most(at.slice(0, -1).filter((x, i) => at[i + 1] - x === step).map((x) => sort(lines[x + o]))))
  let below = 0, above = 0
  while (below < step - 1 && sort(lines[end + below + 1]) === kind[below + 1]) below++
  while (above < step - 1 && sort(lines[at[0] - above - 1]) === kind[step - above - 1]) above++
  let tail = Math.min(below, step - 1 - above)
  // Where a line would fit to both, the words that it shares with the others decide: "7 reviews" is part of a card, and "21 items" above the first one is not.
  const bone = (l) => clean(l || '').replace(/\d[\d.,]*/g, '#').replace(/(?<=\p{L}{2})s(?!\p{L})/gu, '').toLowerCase()
  while (tail < below) {
    const o = tail + 1, all = at.slice(0, -1).filter((x, i) => at[i + 1] - x === step).map((x) => bone(lines[x + o])), same = most(all)
    if (all.filter((x) => x === same).length < all.length * 0.6 || bone(lines[end + o]) !== same || bone(lines[at[0] - step + o]) === same) break
    tail = o
  }
  // Where both would fit, a card begins with its heading or with the link that is its name.
  const differ = (o) => new Set(at.map((x) => clean(lines[x + o] || ''))).size > at.length * 0.6
  for (let o = tail + 1; o <= Math.min(below + 1, step - 1); o++) if (/^(?:heading|link)$/.test(kind[o]) && differ(o)) { tail = o - 1; break }
  return apart(at.map((x) => {
    const from = Math.max(0, x - (step - 1 - tail)), to = Math.min(x + tail, lines.length - 1), all = lines.slice(from, to + 1).filter((l) => !/^\[\d+\] (?!link)/.test(l)), words = all.join(', ')
    return { text: words, brief: brief(all), i: from, to, v: values(words) }
  }))
}
// Where some cards have a line more, such as "Sale", there is no such rhythm. A price alone on its line still belongs to the name right above it, or below it.
function named(lines, rows, all, most) {
  const said = (r) => (clean(r.text).match(/\p{L}{3,}/gu) || []).filter((w) => !r.v.some(([, v]) => v.toLowerCase().includes(w.toLowerCase())) && !/^(?:from|only|now|nur|crossed|out)$/i.test(w)), name = (i) => /^(?:heading|link|words)$/.test(sort(lines[i])) && !rows.some((r) => r.i === i)
  if (all.filter((r) => !said(r).length).length < all.length * 0.8) return rows
  // Other lines with numbers, such as "Added 5 days ago", make it unsure what belongs to what. Only a heading over every entry tells it then.
  const mixed = all.length < rows.length * 0.8
  const next = (by) => all.filter((r) => name(r.i + by)).length >= all.length * 0.8 && most(all.map((r) => sort(lines[r.i + by])))
  const by = next(-1) && sort(lines[all[0].i - 1]) === next(-1) ? -1 : next(1) && sort(lines[all.at(-1).i + 1]) === next(1) ? 1 : 0
  // The heading above it is a better name than some words, also with a line or a button between them, and so is a link with nothing but a button between.
  if (mixed || !by || next(by) === 'words') for (const it of mixed ? ['heading'] : ['heading', 'link']) {
    const over = all.map((r, n) => { let i = r.i - 1; while (i > Math.max(r.i - 5, n ? all[n - 1].i : -1) && (it === 'heading' ? sort(lines[i]) !== it : /^\[\d+\] (?!link)/.test(lines[i]))) i--; return sort(lines[i]) === it && !(n && all[n - 1].i >= i) ? i : -1 }), has = over.filter((i) => i >= 0)
    if (over[0] >= 0 && has.length >= all.length * 0.8 && new Set(has.map((i) => clean(lines[i]))).size > has.length * 0.6) return all.map((r, n) => (over[n] >= 0 ? { text: `${lines[over[n]]}, ${r.text}`, brief: brief([lines[over[n]], r.text]), i: over[n], to: r.i, v: r.v } : r))
  }
  if (mixed || !by) return rows
  // What can be used in a card stands below its price.
  const used = all.map((r) => { let n = 0; while (/^\[\d+\] (?!link)/.test(lines[r.i + Math.max(by, 0) + n + 1] || '')) n++; return n }), room = Math.max(0, ...used.slice(0, -1))
  return all.map((r, i) => (name(r.i + by) ? { text: by < 0 ? `${lines[r.i - 1]}, ${r.text}` : `${r.text}, ${lines[r.i + 1]}`, brief: brief([lines[r.i + by], r.text]), i: r.i + Math.min(by, 0), to: r.i + Math.max(by, 0) + Math.min(used[i], room), v: r.v } : r))
}
// A value in the request: a time, a date or a number with its unit.
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\b\.?)?|\d{1,2}\s?[ap]\.?m\b\.?`
const DATE = String.raw`\d{4}-\d{2}(?:-\d{2})?|\d{1,2}[/.]\d{1,2}[/.]\d{4}|(?:\d{1,2}(?:st|nd|rd|th)?\.?\s+)?${MONTH}\s*(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?\d{4}`
const kindOf = (v) => (new RegExp(`^(?:${TIME})$`, 'i').test(v) ? 'time' : /^(?:19|20)\d{2}$/.test(v) || new RegExp(`^(?:${DATE})$`, 'i').test(v) ? 'date' : 'number')
const seconds = (v) => { const m = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap])?/i.exec(v); return ((+m[1] % (m[4] ? 12 : 100)) + (/p/i.test(m[4] || '') ? 12 : 0)) * 3600 + +(m[2] || 0) * 60 + +(m[3] || 0) }
// "In March", "during 2025": the rows whose date lies there.
function period(ask) {
  const m = new RegExp(String.raw`\b(?:(?:in|during|for|from|of|since)\s+(?:the month of\s+)?(?:(?:early|late|all of)\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+((?:19|20)\d{2}))?|(?:in|during|for|from|of)\s+((?:19|20)\d{2})\b(?!\s*-))`, 'i').exec(ask)
  if (!m || /^since/i.test(m[0])) return null
  const month = m[1] ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1 : 0, year = +(m[2] || m[3] || 0)
  return { said: m[0], text: m[0].replace(/^\w+\s+/, ''), ok: (n) => (!month || Math.floor(n / 100) % 100 === month) && (!year || Math.floor(n / 10000) === year) }
}
// "under 20 euros", "at least 4 stars", "since 2015": limits that the request sets.
const LIMITS = [
  [/\b(?:less|fewer|lower|smaller|cheaper|shorter|lighter|younger|earlier) than|\b(?:under|below|before)\b/i, (a, b) => a < b, 'under'],
  [/\b(?:at most|up to|no more than|not more than|a maximum of|max(?:imum)?\.?)\b/i, (a, b) => a <= b, 'at most'],
  [/\b(?:more|greater|higher|larger|bigger|longer|heavier|older|later) than|\b(?:over|above|exceeding|after)\b/i, (a, b) => a > b, 'over'],
  [/\b(?:at least|no less than|not less than|a minimum of|min(?:imum)?\.?|since|from)\b/i, (a, b) => a >= b, 'at least'],
]
function limits(want) {
  const out = []
  let rest = want.replace(ADDRESS, ' ')
  const V = String.raw`(${TIME}|${DATE.replace('(jan', '(?:jan')}|(?:${SIGN})?\s?(?:${NUM})\s?(?:%|\p{L}+)?)`
  rest = rest.replace(new RegExp(String.raw`\bbetween\s+${V}\s+and\s+${V}`, 'iu'), (_all, a, b) => { if (/^\s*[\d.,]+\s*$/.test(a)) a = b.replace(new RegExp(NUM), a.trim()); out.push({ ok: (x, y) => x >= y, by: 'at least', v: a.trim() }, { ok: (x, y) => x <= y, by: 'at most', v: b.trim() }); return ' ' })
  for (const [re, ok, by] of LIMITS) rest = rest.replace(new RegExp(`(?:${re.source})\\s+(?:the (?:year )?)?${V}`, 'giu'), (_all, v) => { out.push({ ok, by, v: v.trim() }); return ' ' })
  rest = rest.replace(new RegExp(String.raw`${V}\s+(?:or|and)\s+(more|less|fewer|higher|lower|above|below|over|under|cheaper|older|newer|later|earlier)\b`, 'giu'), (_all, v, w) => { const up = /more|higher|above|over|newer|later/i.test(w); out.push({ ok: up ? (x, y) => x >= y : (x, y) => x <= y, by: up ? 'at least' : 'at most', v: v.trim() }); return ' ' })
  return { list: out.slice(0, 3), rest }
}
// "More than 5 addresses" is no limit for a column of bytes. A measure or a small word behind the number says nothing about the column.
const LOOSE = /^(?:[kmc]?m|k?g|[kmgt]?b|[hs]|m[gl]|l|[kmg]?(?:w|wh|hz)|mah|inch(?:es)?|f(?:oo|ee)?t|(?:lb|buck|franc|rupee|crown|gram|lit(?:er|re)|met(?:er|re)|mile|year|yr|month|week|day|hour|hr|min|minute|sec|second|star|point|degree|percent|euro|dollar|pound|byte|unit|piece|time)s?|people|persons?|in|on|at|of|to|by|or|is|per|since|until|than|each|during|only|but|please|here|now|today|sorted|before|after|between|total|overall|altogether|combined|via|as|if|then|also|still)$/
// The columns in which a limit makes sense: the one the request names, or else the ones of its kind.
function columns(rows, c, want) {
  const is = kindOf(c.v), money = PRICE.test(c.v), stem = (u) => u.toLowerCase().replace(/s$/, ''), year = /^(?:19|20)\d{2}$/.test(c.v), num = amount(c.v.match(new RegExp(NUM))?.[0] ?? '', false), unit = /\p{L}{1,}$/u.exec(c.v)?.[0].toLowerCase().replace(/s$/, '')
  const found = []
  for (const k of new Set(rows.flatMap((r) => r.v.map(([x]) => x)))) {
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?)$/i.test(k)) continue
    const has = rows.map((r) => [r, r.v.find(([x]) => x === k)?.[1]]).filter(([, v]) => v)
    if (has.length < rows.length * 0.8) continue
    const n = numbers(has.map(([, v]) => v))
    // "Under 2 hours" is no limit for a price, and a price none for a duration.
    if (!n || n.is !== is || (n.unit && !Number.isFinite(lasts(c.v)))) continue
    // "Less than 2 km" also counts 350 m, and "less than 800 m" none of the kilometres.
    const one = n.by || money || n.unit ? '' : stem(/\p{L}+$/u.exec(has[0][1])?.[0] || ''), by = n.by || (unit && one && one !== unit && family([unit, one])?.[1])
    if (n.by && !(unit in n.by)) continue
    if (money && !(plain(k) === 'price' || has.every(([, v]) => PRICE.test(v)) || /price|cost|amount|total|euro|dollar|[€$£]/i.test(k))) continue
    const named = n.unit || by || new RegExp(`(?<!\\p{L})${escape(plain(k).toLowerCase().replace(/s$/, ''))}s?(?!\\p{L})`, 'iu').test(want) || (unit && (unit === plain(k).toLowerCase().replace(/s$/, '') || has.some(([, v]) => v.toLowerCase().replace(/s$/, '').endsWith(' ' + unit))))
    // A year is compared with years and a month with months. "After 2015" begins with 2016.
    const exact = is === 'date' && !year ? day(c.v, false) : 0, at = n.unit ? lasts(c.v) : is === 'time' ? seconds(c.v) : year ? num : is === 'date' ? (exact % 100 ? exact : Math.floor(exact / 100)) : by ? (num * by[unit]) / (n.by ? 1 : by[one]) : num
    if (!Number.isFinite(at)) continue
    const size = (x) => (is !== 'date' ? x : Math.floor(x / (year ? 10000 : exact % 100 ? 1 : 100)))
    found.push({ k, named, hit: has.filter((_x, i) => c.ok(size(n.n[i]), at)).map(([r, v]) => ({ r, v })), of: has.length })
  }
  const best = found.filter((x) => x.named), word = is === 'number' && !money && /\p{L}+$/u.exec(c.v)?.[0].toLowerCase()
  return best.length ? best : word && !STOP.test(word) && !LOOSE.test(word) ? [] : found
}
// Whether a list goes on behind a button of the page. "Show more" stands below its list, the arrow to the next page also above it. A heading between them says that it belongs to something else.
const open = (lines, rows, ends) => rows.length > 0 && ends.some((e) => {
  const from = rows[0].i, to = Math.max(rows.at(-1).to, rows.at(-1).i), at = e.line
  if (at < from && /\bmore\b/i.test(e.name)) return false
  return !(at < from ? lines.slice(at + 1, from) : lines.slice(to + 1, at)).some((l) => /^#+ /.test(l))
})
function select(lines, want, ends = [], see = {}) {
  const { list, rest } = limits(want), all = gatherRows(lines, want), part = open(lines, all, ends)
  if (all.length < (all.under ? 2 : 4)) return null
  // A month in the request means the date column, wherever the word itself stands.
  const time = period(rest), dates = time && [...new Set(all.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, all.map((r) => r.v.find(([x]) => x === k)?.[1])]).filter(([, v]) => v.every(Boolean)).map(([k, v]) => [k, numbers(v)]).filter(([, n]) => n?.is === 'date')
  const then = dates?.length === 1 ? all.filter((_r, i) => time.ok(dates[0][1].n[i])) : null
  let { rows, used, none, unsure, either } = narrow(then || all, then ? rest.replace(time.said, ' ') : rest, all, see.kind)
  see.either = either
  if (unsure) return null
  see.rows = rows
  if (then) used = [time.text, ...used]
  const checks = []
  for (const c of list) {
    const cols = columns(rows, c, rest + ' ' + c.v)
    if (cols.length !== 1) { checks.push({ c, cols }); continue }
    checks.push({ c, cols })
    rows = cols[0].hit.map((x) => x.r)
  }
  return { none, rows, used, checks, sure: checks.every((x) => x.cols.length === 1), rest, fits: all.fits, part, all }
}
// "How much did we spend on travel in March": adding up by eye goes wrong, so the app does it.
const SUM = /\b(?:total|sum|altogether|combined|in all|adds? up|add(?:ed|ing)? up|average|mean|how much (?:did|have|has|do|does|was|were|is|are)\b[^?.]{0,60}\b(?:spen[dt]|paid|pay|cost|earn\w*|made|make|sold|sell|owe\w*|received?))\b/i
function added(lines, want, ends, see) {
  if (!SUM.test(want) || lines.length < 4 || lines.length > 6000) return ''
  const s = select(lines, want, ends, see)
  if (!s || !s.sure) return ''
  // The row "All" of the page also counts what the list does not show, and its shares are weighed.
  if (s.all.sum?.sure && s.all.sum.one && !s.used.length && !s.none.length && !s.checks.length) return `The page has a row for all of them together: ${clean(s.all.sum.text).replace(/[\s|]+$/, '').slice(0, 300)}. Use this instead of adding by yourself.`
  if (s.part) return ''
  if (s.none.length || !s.rows.length) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together${s.checks.length ? ' within the limits' : ''}, so there is nothing to add up.`
  const out = []
  for (const k of new Set(s.rows.flatMap((r) => r.v.map(([x]) => x)))) {
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?|year|phone|zip|post\w*|line|column 1)$/i.test(k)) continue
    const v = s.rows.map((r) => r.v.find(([x]) => x === k)?.[1])
    if (!v.every(Boolean)) continue
    const n = numbers(v)
    if (n?.is !== 'number' || n.by || n.top) continue
    const sum = n.n.reduce((a, b) => a + b, 0), digits = Math.min(4, Math.max(...n.n.map((x) => (String(x).split('.')[1] || '').length))), unit = n.unit || v[0].replace(new RegExp(NUM), '').replace(/^\s*[-+]\s*/, '').trim(), less = n.n.filter((x) => x < 0), add = (l) => round(Math.abs(l.reduce((a, b) => a + b, 0)), digits) + (unit ? ' ' + unit : '')
    // Of an account, nobody asks for what is left of the two together.
    if (less.length && less.length < n.n.length) out.push(`- ${k}: ${less.length} ${less.length === 1 ? 'row' : 'rows'} with a minus, sum ${add(less)}; ${n.n.length - less.length} with a plus, sum ${add(n.n.filter((x) => x >= 0))}; both together ${round(sum, digits)}${unit ? ' ' + unit : ''}`)
    else out.push(`- ${k}: sum ${round(sum, digits)}${unit ? ' ' + unit : ''}, average ${round(sum / n.n.length, Math.max(2, digits))}`)
  }
  const marks = [...s.used.map((u) => `"${u}"`), ...s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)]
  return out.length && out.length < 6 ? `Added up by the app over ${s.rows.length} rows${under(s)}${marks.length ? ' with ' + marks.join(' and ') : ''}. Use this instead of adding by yourself:\n${out.join('\n')}` : ''
}
// Under which headings of the list the compared rows stand, where that are not all of them.
const under = (s) => (s.all.under?.length ? ` under ${s.all.under.slice(0, 3).map((u) => `"${u.slice(0, 60)}"`).join(' and ')}` : '')
const round = (x, d) => (Math.round((x + Math.sign(x) * 1e-9) * 10 ** d) / 10 ** d).toFixed(d)
const label = (r) => { const c = cellsOf(r.text); return (c ? c.find((x) => /\p{L}/u.test(x)) || c[0] : clean(r.text)).slice(0, 60) }
// Which rows keep to the limits, counted and named.
function counted(lines, want, ends, see) {
  if (lines.length < 4 || lines.length > 6000 || !limits(want).list.length) return ''
  const s = select(lines, want, ends, see)
  if (s?.part) return ''
  if (s?.none.length && s.used.length) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together.`
  if (!s || !s.checks.length || s.checks.some((x) => !x.cols.length)) return ''
  const mark = s.used.length ? ' with ' + s.used.map((u) => `"${u}"`).join(' and ') : ''
  const name = (l, k) => l.slice(0, 30).map((x) => `${new Set(l.map((y) => label(y.r))).size < l.length ? (cellsOf(x.r.text) || [clean(x.r.text)]).filter(Boolean).slice(0, 6).join(', ').slice(0, 100) : label(x.r)} (${k} = ${x.v})`).join('; ') + (l.length > 30 ? `; and ${l.length - 30} more` : '')
  if (s.sure) {
    const last = s.checks.at(-1), hit = last.cols[0].hit
    return `Counted by the app: the number is ${hit.length}. Of ${s.checks[0].cols[0].of} rows${under(s)}${mark}, ${hit.length} ${hit.length === 1 ? 'has' : 'have'} ${s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`).join(' and ')}${hit.length ? ': ' + name(hit, last.cols[0].k) : ''}.`
  }
  if (s.checks.length > 1 || s.checks[0].cols.length > 3) return ''
  return `Counted by the app, for rows${under(s)}${mark}:\n` + s.checks[0].cols.map((x) => `- ${x.k} ${s.checks[0].c.by} ${s.checks[0].c.v}: ${x.hit.length} of ${x.of}${x.hit.length ? ': ' + name(x.hit, x.k) : ''}`).join('\n')
}
// "54%" says little where the rows have two of them. The words in front of it tell which one it is: "Ranked win rate".
function before(rows, k) {
  const all = rows.map((r) => { const t = clean(r.text), m = [...t.matchAll(new RegExp(`(?:${NUM})\\s?${escape(k)}s?(?!\\p{L})`, 'giu'))]; return m.length > 1 ? (/[\p{L}\s/'-]*$/u.exec(t.slice(0, m[0].index))[0].match(/[\p{L}/'-]+/gu) || []).slice(-6) : null }).filter(Boolean)
  if (all.length < rows.length / 2) return ''
  let n = 0
  while (all.every((w) => n < w.length && w.at(-1 - n) === all[0].at(-1 - n))) n++
  return n ? all[0].slice(-n).join(' ') : ''
}
// The measure that a request wants the most of, and what else a column calls it.
const MEASURE = 'rating|score|review|price|cost|salary|pay|distance|duration|time|length|size|weight|height|speed|age|date|year|view|like|vote|comment|point|star|sale|win|loss|game|goal|kill|death|assist|download|click|visit|rate|level|temperature|population|capacity|power|battery|storage|memory|calorie|discount|profit|revenue|income|balance'
const ASKED = new RegExp(`(?<!\\p{L})(?:best|worst|most|least|fewest|highest|lowest|greatest|biggest|smallest|largest|top)\\s+(?:(?:${MEASURE}|average|total|overall|user|customer|current|pick|ban|hit|success|market|monthly|annual|hourly)\\s+)*(${MEASURE})s?(?!\\p{L})(?!\\s+(?:${MEASURE})s?(?!\\p{L}))`, 'iu')
const ALIKE = { rating: 'star|score|point', score: 'point|rating', cost: 'price', pay: 'price|salary', salary: 'price|pay', income: 'price', balance: 'price', revenue: 'price', profit: 'price|%', sale: 'sold|price', time: 'duration|hour|min', duration: 'hour|min|time', length: 'duration|distance|page|time', distance: 'k?m\\b|mile', rate: '%', discount: '%|price', size: '[kmgt]?b\\b|m²', weight: 'k?g\\b|lb', storage: '[kmgt]b\\b', memory: '[kmgt]b\\b', capacity: '[kmgt]b\\b|liter|l\\b', temperature: '°', battery: 'mah|hour|%', power: 'k?w\\b|hp', age: 'year|month|time|date', win: '%', population: 'people' }
function compared(lines, want, ends, see) {
  if (!MOST.test(want) || lines.length < 4 || lines.length > 6000) return ''
  const s = select(lines, want, ends, see)
  // On a later page, neither the first nor the last of the whole list is known.
  if (!s || s.rows.length < 2 || !s.sure || (s.part && ends.some((e) => e.late))) return ''
  const { rows } = s, used = [...s.used, ...s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)]
  // The columns that the request names come first.
  const asked = (k) => (k.match(/\p{L}{3,}/gu) || []).some((w) => new RegExp(`(?<!\\p{L})${escape(w.replace(/s$/i, ''))}s?(?!\\p{L})`, 'iu').test(want)), keys = [...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].sort((a, b) => asked(b) - asked(a))
  const many = Math.min(10, Number(/\b(?:top|first|last|the)?\s*(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?=\w*(?:est|most|best|top)\b)|\btop\s+(\d{1,2})\b/i.exec(want)?.slice(1).filter(Boolean).map((x) => ({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 })[x.toLowerCase()] || x)[0]) || 1)
  const button = (r) => { for (let i = r.i + 1; i <= Math.min(Math.max(r.to, r.i + 1), lines.length - 1); i++) { const m = /^\[(\d+)\] button "([^"]*)"/.exec(lines[i]); if (m) return ` (its button: [${m[1]}] "${m[2]}")` } return '' }
  const say = (r, v) => `${v}: ${clean(r.text).replace(/\s*\|\s*/g, ' | ').replace(/[\s|]+$/, '').slice(0, 110)}${button(r)}`
  const out = [], said = [], told = new Set()
  for (const k of keys) {
    const has = rows.map((r) => [r, r.v.find(([x]) => x === k)?.[1]]).filter(([, v]) => v)
    if (has.length < 2 || has.length < rows.length * 0.8) continue
    const n = numbers(has.map(([, v]) => v))
    if (!n || new Set([...n.n, ...(n.top || [])]).size < 2) continue
    // A running number is no value.
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?)$/i.test(k)) continue
    const list = has.map(([r, v], i) => ({ r, v, n: n.n[i], top: (n.top || n.n)[i] })), order = [...list].sort((a, b) => a.n - b.n)
    const pick = (l) => { const end = l[Math.min(many, l.length) - 1].n, same = l.filter((x, i) => i < many || x.n === end); return same.length > 12 ? null : same.map((x) => say(x.r, x.v)).join('; ') }
    // Where a list goes on elsewhere, only the end is sure from which it is sorted.
    let up = true, down = true
    if (s.part) {
      const row = numbers(s.all.map((r) => r.v.find(([x]) => x === k)?.[1] || ''))?.n || []
      // Two or three different values also stand in order by chance.
      const sorted = row.length > 4 && new Set(row).size > 3
      up = sorted && row.every((x, i) => !i || x >= row[i - 1])
      down = sorted && row.every((x, i) => !i || x <= row[i - 1])
    }
    const lo = up && pick(order), hi = down && pick(list.map((x) => ({ ...x, n: x.top })).sort((a, b) => b.n - a.n)), w = n.long ? ['shortest', 'longest'] : n.is === 'number' ? ['lowest', 'highest'] : ['earliest', 'latest']
    // A row that says something else in this place, such as "on request" or "yesterday", is not in the comparison. The names of the columns can stand in the list once more.
    const at = has[0][0].v.find(([x]) => x === k)[2], odd = at ? rows.filter((r) => !told.has(r) && !r.v.some(([x]) => x === k) && /[\p{L}\p{N}]/u.test(cellsOf(r.text)?.[at - 1] || '') && !rows.some((x) => x !== r && x.text === r.text) && (keys.length < 2 || r.v.length * 2 >= keys.length || (cellsOf(r.text) || []).some((c) => INSTEAD.test(c.trim())))) : []
    for (const r of odd) told.add(r)
    const miss = !odd.length ? '' : odd.length > 3 ? ` (${odd.length} rows without such a number are not compared)` : ` (not compared, no such number there: ${odd.map((r) => clean(r.text).replace(/\s*\|\s*/g, ' | ').replace(/[\s|]+$/, '').slice(0, 80)).join('; ')})`
    const words = plain(k) === k ? before(has.map(([r]) => r), k) : '', it = words ? `${k} (${words})` : k
    if (lo) out.push(`- ${it}, ${w[0]}: ${lo}${miss}`)
    if (hi) out.push(`- ${it}, ${w[1]}: ${hi}${lo ? '' : miss}`)
    if (lo || hi) said.push(`${k} ${has[0][1]}`)
    if (out.length >= 8) break
  }
  if (!out.length) return ''
  // "The best rating", where no column says that it is one: then these numbers may be about something else.
  const of = ASKED.exec(want)?.[1].toLowerCase(), goes = (k) => new RegExp(`(?<!\\p{L})(?:${of.replace(/e$/, '')}|${ALIKE[of] || of})`, 'iu').test(k)
  const priced = said.some((k) => /price|cost|fare|fee|salary|amount|preis|kosten/i.test(k) || PRICE.test(k)), bare = said.filter((k) => /^column \d/.test(k))
  const meant = (!MONEY.test(want) || priced) && (!of || said.some(goes))
  // Without it, only a column that has no name can be the one that is meant. Of two such columns, nobody knows which one, unless one with a name is what is asked for.
  if (!meant && !bare.length) return ''
  const clear = new Set(bare.map((k) => k.split(' ')[1])).size < 2 || (MONEY.test(want) && priced) || (!!of && said.some((k) => !bare.includes(k) && goes(k)))
  const sum = s.all.sum ? `${s.part ? ',' : ''} without "${s.all.sum.name}", which ${s.all.sum.sure ? 'stands for all of them together' : 'looks like the sum of the others (if it is none, it is the highest)'}` : ''
  return `Compared by the app over ${s.part ? 'the ' : ''}${rows.length} rows${under(s)}${used.length ? ' with ' + used.map((u) => `"${u}"`).join(' and ') : ''}${s.part ? ' that are shown' : ''}${sum}${s.part ? '. The list goes on, but it is sorted by this' : ''}. ${s.fits && meant && clear ? 'Use' : 'If the request is about one of these, use'} this instead of judging by eye:\n${out.join('\n')}`
}
// "Which bank", and only some of the names have the word: then all rows are looked at, and those with the word once more by themselves. If the first one of all is a bank, it is also the first one of the banks.
const both = (f) => (lines, want = '', ends) => {
  const see = {}, all = f(lines, want, ends, see)
  if (!see.either) return all
  const only = { kind: true }, some = f(lines, want, ends, only), rest = some.replace(/^(?:[^\n]*:\n|Counted by the app: )/, '')
  if (!all) return some.replace('. Use this', '. If the request is about one of these, use this')
  if (only.rows?.length === 1) return `${all}\nIf one of these is something else than "${see.either}": only one row has this word: ${clean(only.rows[0].text).replace(/\s*\|\s*/g, ' | ').replace(/[\s|]+$/, '').slice(0, 160)}`
  return !some || /^Checked/.test(some) || all.endsWith(rest) ? all : `${all}\nIf one of these is something else than "${see.either}", look only at the ${only.rows.length} rows with this word:${rest.startsWith('- ') ? '\n' : ' '}${rest}`
}
const totals = both(added), within = both(counted), ranked = both(compared)
module.exports = { SUM, totals, within, limits, ranked, below, together, MOST, day, numbers, gatherRows }
