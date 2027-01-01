'use strict'
// The values in the lines of a list: prices, dates, times and numbers with their units, turned into numbers that can be compared.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const MONTH_NAME = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const month = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1
const WEEKDAY = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?\s+(?=\S*\d|\p{L}{3,9}\.?\s*\d)/iu
const amount = (s, dots) => {
  let t = String(s).replace(/[\s'’\u00a0]/g, '')
  if (dots) t = t.replace(/\.(?=\d{3}(?!\d))/g, '')
  if (/^-?0,\d+$/.test(t) || (/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t))) t = t.replace(/\./g, '').replace(',', '.')
  else t = t.replace(/,/g, '')
  if (/^-?\d{1,3}(?:\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, '')
  return /^-?\d+(?:\.\d+)?$/.test(t) ? Number(t) : NaN
}
const LONG_DATE = new RegExp(`^(?:(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+)?${MONTH}\\s*(?:(\\d{1,2})(?:st|nd|rd|th)?,?\\s+)?(\\d{4})\\b`, 'i')
// One date as a number that sorts. "swap" reads 03/04 as month and day.
function day(s, swap) {
  let m
  s = s.replace(WEEKDAY, '')
  if (/^(?:19|20)\d{2}$/.test(s)) return +s * 10000
  if ((m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/.exec(s))) return +m[1] * 10000 + +m[2] * 100 + +(m[3] || 0)
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(s))) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3], [d, mo] = swap ? [+m[2], +m[1]] : [+m[1], +m[2]]
    return mo > 12 || d > 31 ? NaN : y * 10000 + mo * 100 + d
  }
  if ((m = /^(\d{1,2})[-/.](\d{4})\b/.exec(s))) return +m[1] > 12 ? NaN : +m[2] * 10000 + +m[1] * 100
  if ((m = LONG_DATE.exec(s))) return +m[4] * 10000 + (MONTHS.indexOf(m[2].toLowerCase()) + 1) * 100 + +(m[1] || m[3] || 0)
  return NaN
}
// "14 Dec", "Jan 3" and "March": such days have no year. In a list that runs through the time, the year changes where December meets January.
const YEARLESS = new RegExp(`^(?:(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+)?${MONTH_NAME}(?:\\s*(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s+(?:at\\s+)?\\d{1,2}:\\d{2}.*)?$`, 'iu')
const yearless = (v) => { const m = YEARLESS.exec(v.replace(WEEKDAY, '').trim()); return m && !(m[1] && m[3]) ? month(m[2]) * 100 + +(m[1] || m[3] || 0) : NaN }
function years(list) {
  const jump = (a, b) => (a > 1000 && b < 400 ? 1 : a < 400 && b > 1000 ? -1 : 0), turns = list.map((x, i) => (i ? jump(list[i - 1], x) : 0)), n = turns.filter(Boolean).length
  let y = 0
  const out = list.map((x, i) => (y += turns[i]) * 10000 + x), runs = (l, up) => l.every((x, i) => !i || (up ? x >= l[i - 1] : x <= l[i - 1]))
  if (runs(list, true) || runs(list, false)) return list
  if (n === 1 && (runs(out, true) || runs(out, false))) return out
  return list.some((x) => x > 1000) && list.some((x) => x < 400) ? null : list
}
// The hour behind a date, as a part of the day.
const hour = (v) => { const m = /\d(?:,|\s|T)\s*(?:at\s+|um\s+)?(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?/i.exec(v); return m ? (((+m[1] % (m[3] ? 12 : 24)) + (/p/i.test(m[3] || '') ? 12 : 0)) * 60 + +m[2]) / 1440 : 0 }
// Of "$8,200 110,500 mi" the space parts two numbers, and in "8 200 km" it parts the thousands of one.
const NUM = String.raw`-?\d{1,3}(?:(?:[,.'’]\d{3})+|(?:[ \u00a0]\d{3})+)(?!\d)(?:[.,]\d{1,2})?|-?\d+(?:[.,]\d+)?`
const COINS = '$€£¥₹₽₺₩₫฿₱₪₴', CODES = 'USD|EUR|GBP|CHF|CAD|AUD|INR|JPY|CNY|NZD|SGD|HKD|NOK|DKK|PLN|CZK|HUF|BRL|MXN|ZAR|KRW|THB|AED|SAR', SIGN = String.raw`(?:(?<![A-Za-z])(?:US|AU|CA|HK|NZ|MX|NT|[ACRS]))?\$|[€£¥₹₽₺₩₫฿₱₪₴]|(?<![A-Za-z])(?:${CODES}|Rs\.|Rs(?=\s?\d{1,3}(?:,\d{2,3})+))(?![A-Za-z])`
const PRICE = new RegExp(String.raw`(?:(?<![\w%)]\s?)-)?(?:${SIGN})\s?(${NUM})(?![\d])|(${NUM})\s?(?:euros?\b|dollars?\b|pounds?\b(?! of)|kr\b|zł|Kč|(?:${SIGN})(?!\d)(?!\s\d[\d.,'’]*(?![\d.,'’])(?:(?<=,)|\s*(?:$|[|(;]))))`, 'i')
// What costs nothing has no number.
const FREE = /^(?:free|gratis|kostenlos)$/i
// Such words stand where the others have their number, and never over a column.
const INSTEAD = /^(?:free|gratis|kostenlos|sold out|on request|not available|unavailable)\b/i
// "4.5 (1,204)": the rating, and how many gave one.
const VOTES = /^(\d{1,2}[.,]\d{1,2})\s?\(\d[\d.,'’]*\s?[KM]?(?:\s\p{L}+)?\)$/iu
// "4.8/5" and "4.5 out of 5 stars".
const OUT_OF = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:\/|out of|von)\s*(5|10|100)(?:\s*(?:stars?|points?|sterne?))?(?:\s?\(\d[\d.,'’]*\s?[KM]?(?:\s\p{L}+)?\))?$/iu
// "($980)" in an account is a minus.
const OWED = new RegExp(`^\\(\\s*((?:${SIGN})?\\s?(?:${NUM})\\s?(?:%|${SIGN})?)\\s*\\)$`, 'i')
// "from $249": the number itself.
const ABOUT = /^(?:from|only|now|just|starting (?:at|from)|as low as|up to|approx\.?|about|around|ca\.?|ab|nur|jetzt|bis zu|≈|~)\s*(?=[^\s\d]{0,3}\s?\d)/iu
// "3.13" is newer than "3.9".
const VERSION = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+ ]?(?:alpha|beta|rc|lts|pre|dev|final|stable)[\w.]*)?$/i
// "$60 - $200", with both of its ends as prices.
const RANGE = new RegExp(String.raw`^\s*(${SIGN})?\s?(${NUM})\s?([kmb](?![a-z]))?\s?(${SIGN})?\s?(?:[-–—]|to|bis)\s?(${SIGN})?\s?(${NUM})\s?([kmb](?![a-z]))?\s?(${SIGN})?(?![\w%°])`, 'i')
function range(v) {
  const m = RANGE.exec(v), sign = m && (m[1] || m[4] || m[5] || m[8])
  if (!sign) return null
  const many = m[7] || '', first = m[3] || many, size = (n, k) => amount(n, false) * (MANY[k.toLowerCase()] || 1)
  return size(m[2], first) < size(m[6], many) ? { said: m[0].trim(), low: sign + m[2] + first, high: sign + m[6] + many } : null
}
// "$34 an hour", "6,40 € / 1 kg": what the price is for. EACH: also any other word, "$0.40 / sheet", "$2 each", "$411 total".
const TIMES = 'hour|hr|h|day|week|wk|month|mo|year|yr|annum|night|person|pp|user|seat|stunde|tag|woche|monat|jahr|nacht'
const PER = new RegExp(String.raw`\s?(?:\/\s?(?:per\s)?|\b(?:per|an?|pro|je)\s)(?:1(?!\d)\s?)?(${TIMES}|piece|item|unit|kg|kilo|lb|pound|(?:fl\.? )?oz|ounce|(?:100\s?)?(?:g|ml)|l|lit(?:er|re)|(?:sq\.?\s?|square\s)?(?:ft|foot|feet|yd|yard|met(?:er|re)|inch|cm|km|mile)[²2]?|m[²2]|sq\.?\s?m|stück)s?(?![\p{L}\d])\.?`, 'iu')
const EACH = new RegExp(String.raw`${PER.source}|\s?(?:\/\s?(?:per\s)?|\bper\s)(?:10*(?!\d)\s?)?(?!(?:review|rating|star|vote)s?(?!\p{L})|in stock)(\p{L}{2,}|m(?!\p{L}))|\s?(?<!\p{L})(each|ea|apiece|pp|p\.p|night(?=\s*(?:$|[\d,;|(·•$€£]|total|before))|(?:in )?total|(?:hour|night|week|month|year)ly)(?!\p{L})\.?`, 'iu')
// "950K" and "1.2M" stand for thousands and millions.
const MANY = { k: 1e3, tsd: 1e3, thousand: 1e3, m: 1e6, mio: 1e6, mln: 1e6, million: 1e6, b: 1e9, bn: 1e9, mrd: 1e9, billion: 1e9 }
const WORDS = String.raw`(?:thousand|million|billion|mio|mln|mrd|tsd|bn)(?!\p{L})\.?`
// What is crossed out was the price before. Its label goes with it: behind "List price: $21.40 (crossed out)" stands the one of today.
const THEN = String.raw`was|before|instead of|rrp|msrp|uvp|statt|bisher|vorher|früher|list price|regular(?: price)?|originally|m\.?r\.?p`
const OLD = new RegExp(String.raw`(?:(?<!\p{L})(?:${THEN})(?!\p{L})\.?:?\s*(?:from\s|ab\s)?)?(?:~~[^~]+~~|(?:(?:${SIGN})\s?)?(?:${NUM})\s?(?:${SIGN}|%|\p{L}{1,12})?(?:${EACH.source})?[\s*]{0,3}\(crossed out\))`, 'giu')
// The same in words, and what is only taken off the price or added to it.
const SOME = String.raw`(?:(?:${SIGN})\s?(?:${NUM})|(?:${NUM})(?:\s?(?:${SIGN}))?)`
const WAS = new RegExp(String.raw`(?:(?<!\p{L})(?:${THEN}|save|you save)(?!\p{L})\.?:?\s*(?:from\s|ab\s)?${SOME}|(?:${SIGN})\s?(?:${NUM})\s?(?:off|discount|cheaper|saved|rabatt|coupon|cashback)\b|\b\d+\s(?:\p{L}+[\s-]){0,2}(?:payments?|installments?|instalments?|raten)(?:\s(?:of|à|zu|je))?\s*${SOME})`, 'giu')
const BEFORE = new RegExp(String.raw`(?<!\p{L})(?:previous(?:ly)?|normal(?:ly)?|usual(?:ly)?|typical(?:ly)?|old|original(?:ly)?|compare at|(?:ursprünglich|normal|regulär|alt|bisherig)er(?= preis))(?: (?:price|preis))?(?: (?:was|war))?:?\s*(?:(?:${SIGN})\s?(?:${NUM})|(?:${NUM})\s?(?:${SIGN}))|(?:${SIGN})\s?(?:${NUM})\s(?:normally|originally|usually)\b|(?<!\p{L})(?:reduced from|reduziert von)\s*${SOME}(?:\s*(?:to|auf)(?!\p{L}))?`, 'giu')
const COSTS = new RegExp(`(?:${PRICE.source})(?:${EACH.source})?`, 'giu')
const coin = (price) => price.replace(/[\d\s.,'’-]/g, '')
// What comes on top of a price: "$20.00 $4.99 shipping".
const UPON = [String.raw`shipping|s&h|delivery|deliver(?:ed)?|postage|handling|versand\p{L}*|liefer\p{L}*`, String.raw`tax(?:es)?|vat|mwst|gst|steuern?|ust`, String.raw`(?:service |booking |cleaning |resort )?fees?|surcharges?|gebühr(?:en)?|charges?`, 'deposit|kaution|pfand'], UPONS = new RegExp(`^\\W*(?:${UPON.join('|')})(?!\\p{L})`, 'iu')
// "-20% $8.99 $7.19": the share tells which of the two was the price before. Of two that stand alone beside each other it is the higher one. Where the lower one is as small as the shipping, or "$0.00" as in an empty cart, that one does not count.
// "$120 $100 per night" are two of a kind, and so are "$30 $15 per user". "$64 $11/month", "$3.20 $2.80/100 g" and the "$10.99 $5.50 each" of a pack of two are not.
const ALONE = new Set([3600, 86400, 'night', 'nacht', 'person', 'pp', 'user', 'seat'])
// What can stand in front of the price of today.
const TODAY = String.raw`(?:sale|price|now|only|from|current|today|our|new|preis|jetzt|nur|ab|aktueller)(?!\p{L})`, AFTER = new RegExp(String.raw`^(?:[\s,;:*]|${TODAY})*$`, 'iu'), BESIDE = new RegExp(String.raw`^(?:[\s,;·•|()–-]|${TODAY})*$`, 'iu')
function reduced(s) {
  const found = PRICE.test(s) ? [...s.matchAll(COSTS)] : [], without = (said) => s.replace(new RegExp(`${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![.,]?\\d)`, 'g'), ' ; ')
  if (found.length < 2) return s
  const off = [...s.matchAll(/(?<![\d.,])(\d{1,2})\s?%/g)].map((m) => +m[1]), all = found.map((m) => ({ said: PRICE.exec(m[0])[0], n: amount(m[1] || m[2], false), at: m.index, to: m.index + m[0].length, by: measure(m[0]) })).filter((x) => !UPONS.test(s.slice(x.to)) && !/\+\s*$/.test(s.slice(0, x.at)))
  for (const p of off) for (const { said, n } of all) if (p && all.some((x) => x.n < n && Math.abs(n * (1 - p / 100) - x.n) <= n * 0.008 + 0.05)) return without(said)
  const whole = all.filter((x) => !x.by), pairs = off.length ? [] : new Set(whole.map((x) => x.n)).size === 2 ? whole.slice(1).map((b, i) => [whole[i], b]) : all.slice(1).map((b, i) => [all[i], b]).filter(([a, b]) => all.length === 2 || (!a.by && b.by))
  for (const [a, b] of pairs) {
    const much = a.by === b.by ? 10 : a.by || a.n < b.n || b.by in SAME ? 0 : ALONE.has(b.by) ? 10 : 1.9
    if (a.n === b.n || coin(a.said) !== coin(b.said) || !AFTER.test(s.slice(a.to, b.at))) continue
    const [low, high] = a.n < b.n ? [a, b] : [b, a]
    if (high.n < much * low.n) return without(high.said)
    if (a.by === b.by) return without(low.said)
  }
  return s
}
// A minus as it is printed, "−7 °C", also in front of the money. Between two numbers it stands for "to".
const MINUS = new RegExp(String.raw`(?<![\d\p{L}%°)${COINS}]\s?)(?:−\s?|–)(?=[${COINS}]?\s?\d)`, 'gu')
// "1h 55m" and "45 min" in minutes.
const HOURS = String.raw`(?:h|hrs?|hours?|std|stunden?)(?!\p{L})\.?`, MINUTES = String.raw`(?:m|mins?|minutes?|minuten?)(?!\p{L})\.?`
const DAYS = String.raw`(?:d|days?|tage?)(?!\p{L})\.?`
const LASTS = new RegExp(String.raw`^(?:(\d{1,3})\s?${DAYS})?[\s,]*(?:and |und )?(?:(\d{1,3})\s?${HOURS})?[\s,]*(?:and |und )?(?:(\d{1,4})\s?${MINUTES})?$`, 'iu')
const lasts = (v) => { const m = LASTS.exec(v.trim()); return m && (m[1] || m[2] || m[3]) ? +(m[1] || 0) * 1440 + +(m[2] || 0) * 60 + +(m[3] || 0) : NaN }
// Units that measure the same thing, in their smallest one. "m" are metres beside km and minutes beside hours.
const SAME = {
  distance: { mm: 0.001, cm: 0.01, m: 1, meter: 1, metre: 1, km: 1000, kilometer: 1000, kilometre: 1000, ft: 0.3048, feet: 0.3048, foot: 0.3048, yd: 0.9144, yard: 0.9144, mi: 1609.344, mile: 1609.344 },
  size: { byte: 1, b: 1, kb: 1e3, kib: 1024, mb: 1e6, mib: 1048576, gb: 1e9, gib: 1073741824, tb: 1e12, tib: 1099511627776 },
  time: { s: 1, sec: 1, second: 1, sek: 1, sekunde: 1, m: 60, min: 60, minute: 60, minuten: 60, h: 3600, hr: 3600, hour: 3600, std: 3600, stunde: 3600, stunden: 3600, d: 86400, day: 86400, tag: 86400, tage: 86400, tagen: 86400, w: 604800, wk: 604800, week: 604800, woche: 604800, wochen: 604800, mo: 2629800, month: 2629800, monat: 2629800, monate: 2629800, monaten: 2629800, y: 31557600, yr: 31557600, year: 31557600, jahr: 31557600, jahre: 31557600, jahren: 31557600 },
  weight: { mg: 0.001, g: 1, gram: 1, kg: 1000, kilo: 1000, oz: 28.35, ounce: 28.35, lb: 453.6, pound: 453.6 },
  volume: { ml: 1, cl: 10, dl: 100, l: 1000, liter: 1000, litre: 1000 },
}
const family = (all) => Object.entries(SAME).find(([, by]) => all.every((u) => u in by))
// What a price is for: "weight" for "per 100 g" and "/oz", "distance" for "/ft" and "/sq ft", else the unit itself. part: a part of the goods, and not a month or a person.
function measure(price) {
  const unit = EACH.exec(price)?.slice(1).find(Boolean).toLowerCase().replace(/^(?:\d+|fl\.?|in)\s|^\d+|ly$/, '')
  return ['weight', 'volume', 'distance', 'size'].find((k) => unit?.replace(/^sq(?:uare|\.)?\s?|[²2]$/g, '') in SAME[k]) || SAME.time[unit] || (/^p\.?p$/.test(unit) ? 'person' : unit)
}
// A price per week, month or year, beside which a page can also say the whole one.
const LASTING = new Set([604800, 2629800, 31557600])
// "$8 billed monthly" is none of these.
const BILLED = /(?<!\p{L})(?:billed|(?:week|month|year|annual|quarter)ly|abgerechnet)(?!\p{L})/iu
const SPENT = new RegExp(`(?:^(?:${TIMES})|total|ly)$`, 'i'), part = (price) => { const m = EACH.exec(price); return !!m && !SPENT.test(m.slice(1).find(Boolean)) }
// "Nimbus 14[3] 899 €": where a link ends, its number ends too.
const clean = (s) => (s.includes('[') ? s.replace(/(?<=\d)\[\d+\](?=\s+\d)/g, ',').replace(/\[\d+\]/g, '') : s).replace(/\s{2,}|[^\S ]/g, ' ').trim()
// What the address of a link holds is no value: "/shop/yara-12-oz", "https%3A%2F%2F". Its title can be one: "[12](/news/4 \"12 comments\")".
const ADDRESS = /(?<=\]\()(?:[^()\s]|\([^()\s]*\))+/g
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
    // "4.5 stars (1,204)" under "Rating" are two values.
    const both = (c, i) => { const u = /(?<!\p{L})(?:rating|review|score|star|bewertung)/iu.test(head[i]) && many(c) ? units(c) : [], n = u.findIndex(([k]) => k === 'review'); return u.length === 2 && n >= 0 ? [[head[i], u[1 - n][1]], u[n]] : [] }, now = (c) => { const u = many(c) ? units(c) : []; return u.length === 1 && u[0][0] === 'price' ? u[0][1] : c }
    return cells.flatMap((c, i) => { const u = head ? both(c, i) : free || many(c) ? units(c) : []; return (u.length ? u : [[head?.[i] || 'column ' + (i + 1), now(c)]]).map((x) => [...x, i + 1]) }).filter(([, c]) => (/\d/.test(c) || FREE.test(c)) && c.length < 40)
  }
  return units(clean(line.replace(ADDRESS, ''))).slice(0, 10)
}
// Two columns with the same unit, such as the share of the wins and that of the games, are two different things.
const plain = (k) => k.replace(/ in column \d+$/, '')
function split(rows) {
  const cols = (r, k) => new Set(r.v.filter(([x]) => x === k).map(([, , at]) => at)).size
  for (const k of new Set(rows.flatMap((r) => r.v.map(([x]) => x)))) if (rows.filter((r) => cols(r, k) > 1).length >= rows.length / 2) for (const r of rows) for (const x of r.v) if (x[0] === k) x[0] = `${k} in column ${x[2]}`
  return rows
}
// What a cell says in a word where the others have a number: "Nonstop" beside "1 stop", "yesterday" beside "3 days ago".
const INWORDS = [
  [/^\d+\s?(?:stops?|changes?|transfers?)$/i, /^(?:non-?\s?stop|direct|none|no (?:stops|changes|transfers))$/i, (_m, usual) => usual.replace(/\d+/, '0')],
  [/\d\s*\p{L}+\s+ago$/iu, /^(?:(just now|now|(?:a few )?moments? ago|today)|(yesterday)|(?:an?|one)\s+(\p{L}+)\s+ago|last (week|month|year))$/iu, (m) => (m[1] ? '0 minutes ago' : `1 ${m[2] ? 'day' : m[3] || m[4]} ago`)],
]
function inWords(rows) {
  // On a card such a time stands on a line of its own: "Just now", "Posted yesterday".
  const cards = rows.filter((r) => !cellsOf(r.text)), aged = cards.filter((r) => /\d\s*\p{L}+\s+ago(?!\p{L})/iu.test(r.text))
  if (aged.length < cards.length && aged.length > cards.length / 2) for (const r of cards) {
    const m = !aged.includes(r) && clean(r.text).split(', ').map((x) => INWORDS[1][1].exec(x.replace(/^(?:posted|added|updated|listed|published|active)\s+/i, ''))).find(Boolean)
    if (m) r.v.push(...units(INWORDS[1][2](m).replace(/ ago$/, '')))
  }
  const at = new Map()
  for (const r of rows) for (const [k, v, i] of r.v) if (i) at.set(i, { k, all: [...(at.get(i)?.all || []), v] })
  for (const [i, { k, all }] of at) for (const [usual, word, say] of INWORDS) {
    if (all.length === rows.length || all.filter((v) => usual.test(v)).length < all.length * 0.8) continue
    for (const r of rows) { const m = !r.v.some((x) => x[2] === i) && word.exec(cellsOf(r.text)?.[i - 1] || ''); if (m) r.v.push([k, say(m, all[0]), i]) }
  }
}
// "Nimbus 14 899 €" is a Nimbus 14 for 899 € or a Nimbus for 14 899 €. The other prices tell how this page writes a thousand. Where they do not, nobody knows, and no price is compared.
function settle(rows) {
  if (!rows.some((r) => r.v.some(([k]) => k === 'price?'))) return rows
  const sure = rows.flatMap((r) => r.v.filter(([k]) => k === 'price').map(([, v]) => [r, v]))
  const spaced = sure.some(([, v]) => /\d \d{3}(?!\d)/.test(v)), other = sure.some(([r, v]) => /\d{4}|\d[.,'’]\d{3}(?!\d)/.test(v) || new RegExp(`\\p{L}\\s+\\d{1,3}\\s+${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(clean(r.text)))
  for (const r of rows) r.v = spaced === other ? r.v.filter(([k]) => !/^price\??$/.test(k)) : r.v.map(([k, v, ...at]) => (k === 'price?' ? ['price', other ? v.replace(/^\d{1,3} /, '') : v, ...at] : [k, v, ...at]))
  return rows
}
// "55 min" beside "1h 10m" is a duration as well.
function even(rows) {
  settle(rows)
  inWords(rows)
  const long = (r) => r.v.some(([k]) => k === 'duration')
  if (rows.some(long)) for (const r of rows) if (!long(r)) { const x = r.v.find(([k]) => /^(?:d|day|tag|tage|h|hr|hour|std|stunde|m|min|minute|minuten)$/.test(k)); if (x) x[0] = 'duration' }
  // "350 m" beside "1.2 km", "3 hours" beside "2 days" and "880 KB" beside "1.2 GB" are of one kind, where each row has one of them in the same place.
  for (const [name, by] of Object.entries(SAME)) {
    const some = rows.map((r) => r.v.filter(([k]) => k in by)), has = some.filter((v) => v.length)
    if (has.length < rows.length * 0.8 || has.some((v) => v.length > 1) || new Set(has.map(([x]) => x[2])).size > 1 || new Set(has.map(([x]) => x[0])).size < 2) continue
    if (family([...new Set(has.map(([x]) => x[0]))])?.[0] === name) for (const [x] of has) x[0] = name
  }
  // "4.5 stars" on some cards and "Rated 3.6 out of 5" on the others are one rating. "4 stars" can be the kind of a hotel, and "Rated 8.6" goes up to 10.
  const [stars, rates] = ['star', 'rating'].map((k) => rows.map((r) => r.v.find(([x]) => x === k))), some = [...stars, ...rates].filter(Boolean).map(([, v]) => amount(/\d[\d.,]*/.exec(v)?.[0]))
  if (stars.some(Boolean) && rates.some(Boolean) && !stars.some((x, i) => x && rates[i]) && some.every((n) => n <= 5) && stars.some((x) => x && /[.,]/.test(x[1]))) for (const x of rates) if (x) { x[0] = 'star'; x[1] += ' stars' }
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
// A word that is part of a name, and none such as "from" or "only".
const NAMED_SO = /(?<!\p{L})(?!(?:from|only|now|just|for|at|about|approx|price|total|sum|ab|nur|jetzt|für|ca|preis|summe|gesamt)\.?:?\s)[\p{L}'’.-]*\p{L}\s+$/iu
// "4.5 stars (1,204)", "4.5 out of 5 stars, 1,204" and "(1,204) (4.5 stars)": so many people have said it. A year is none of that.
const SO_MANY = String.raw`(?!(?:19|20)\d\d(?![\d.,]*\d))(\d{1,3}(?:[.,'’]\d{3})+|\d+(?:[.,]\d+)?\s?[KMk]|\d+)\+?`, SAID = /\d\s?[KM]?\+?\s(?:ratings|reviews?|votes?|bewertungen|rezensionen|stimmen)(?!\p{L})/iu
const BY = [new RegExp(String.raw`((?:\d\s?(?:stars?|sterne?n?|rating)|(?:\/|out of|von)\s?(?:5|10)(?:\ssternen)?)(?:, rating details)?,?\s?)(?:\(${SO_MANY}\)|(?<=\s)${SO_MANY}(?=\s*(?:,\s|[;|(]|,?$)))`, 'iu'), new RegExp(String.raw`()\(${SO_MANY}\)()(?=\s?\(\d[\d.,]*\s(?:stars?|out of|von)(?!\p{L}))`, 'iu')]
// Prices, dates and numbers with a unit in some words: { price: "$5", star: "4 stars" }
const LIKED = /^\s(?:(?:would|of (?:people|users|buyers|customers|players|guests))\s)?(?:positive|recommend(?:ed)?|liked?|approval)(?!\p{L})|^\sof\s[^%]{0,70}\s(?:reviews|ratings|votes)\s[^%]{0,40}positive(?!\p{L})/iu
const SIZED = new RegExp(`^(?:[kmb](?!\\p{L})|\\s?${WORDS})`, 'iu'), SPAN = new RegExp(`(?:${NUM})\\s?(?:[-–—]|to|bis)\\s?$`, 'i'), NEXT = new RegExp(`^(?:${EACH.source})`, 'iu')
const LONG = new RegExp(`(?<![\\p{L}\\d.,:])(?:(?:\\d{1,3}\\s?${DAYS}[\\s,]{0,2}(?:and |und )?)?\\d{1,3}\\s?${HOURS}[\\s,]{0,2}(?:and |und )?\\d{1,2}\\s?${MINUTES}|\\d{1,3}\\s?${DAYS}[\\s,]{0,2}(?:and |und )?\\d{1,2}\\s?${HOURS})`, 'iu')
const DATED = new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|\\d{1,2}[/.]\\d{4}|(?:\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+)?${MONTH}\\s*(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?\\d{4})\\b`, 'i')
const UNITS = new RegExp(`(?<![\\p{L}\\d.,-]|\\d:)(${NUM})(\\s?(?:[KMBk](?!\\p{L})\\+?|${WORDS})(?=\\s\\p{L}{3}))?\\s?(%|°[CF]?|[\\p{L}][\\p{L}/²³]{0,11})(?![\\p{L}])(\\s(?:today|(?:this|last) (?:week|month|year|season))(?!\\p{L}))?`, 'gu')
// Without the prices that no longer count: "was $1.35/oz now $1.15/oz", "$20 off, now $89".
const fresh = (s) => s.replace(OLD, ' ; ').replace(BEFORE, ' ; ').replace(WAS, ' ; '), now = (s) => { const left = fresh(s); return PRICE.test(left) ? left : s }
// What stands between "$41.67/mo" and "$999.99".
const WHOLLY = /^[\s.,;:·•|()–-]*(?:(?:for|x|×)?\s*\d{1,2}[\s-]?(?:mo(?:nth)?s?|monate)(?!\p{L})[\s.,;:·•|()–-]*)?(?:(?:or|oder|full|whole|retail|one-time|outright|cash|price)(?!\p{L})[\s:]*)*$/iu
function units(s) {
  // On a card, "Free" stands where the others have their price.
  const out = [], none = /(?:^|[,|])\s*(free|gratis|kostenlos)\s*(?=[,|]|$)/i.exec(s)
  if (FREE.test(s.trim())) return [['price', s.trim()]]
  if (!/\d/.test(s)) return none ? [['price', none[1]]] : []
  s = s.replace(SHARE, '$1').replace(/(\d(?:[.,]\d+)?)\s*(?:\/|(?:out )?of|von)\s*(?:5|10)\s*(stars?|sterne?)(?!\p{L})/giu, '$1 $2')
  // "Was $120 now $60" and "$20 off, now $89" have one price, and "Save $20" alone has none.
  const left = reduced(s.replace(BEFORE, ' ; ').replace(WAS, ' ; '))
  if (left !== s && PRICE.test(left)) s = left
  else if (left !== s) {
    const was = /\b(?:save|off|discount|cheaper|saved|rabatt|coupon|cashback)\b/i.test(s) ? 'discount' : /(?<!\p{L})(?:(?:regular|normal|usual)(?: price)?|list price)[\s:]*[^\p{L}\s]*\d/iu.test(s) ? 'price' : 'price before', said = [was, PRICE.exec(s)?.[0] || s]
    if (!/\d/.test(left)) return [said]
    // "Yara, 16 oz, was $21.40" has a size and no price.
    if (was !== 'price') { out.push(said); s = left }
  }
  // "$41.62/mo. or $999", "$0.64/oz · $3.20", "$2.10/sq ft $1,200/month": the whole price is the one to compare.
  const [x, y] = PRICE.test(s) ? [...s.matchAll(COSTS)] : [], gap = y && s.slice(x.index + x[0].length, y.index), then = y && s.slice(y.index + y[0].length), whole = y && !measure(y[0]) && !(BILLED.exec(then)?.index < 9)
  if (y && (/^[\s.,]*(?:or|oder)\s+$/i.test(gap) ? whole && measure(x[0]) : (whole && LASTING.has(measure(x[0])) && !UPONS.test(then) && WHOLLY.test(gap)) || part(x[0]) && (!part(y[0]) || (measure(x[0]) in SAME && !(measure(y[0]) in SAME))) && BESIDE.test(gap))) s = s.replace(x[0], '')
  const p = PRICE.exec(s)
  let much = p && p[0] + (SIZED.exec(s.slice(p.index + p[0].length))?.[0] || '')
  // The whole of "$60 - $200" and of "$34 an hour", with what stands in front of it in "60 - 200 €".
  if (p) {
    const from = SPAN.exec(s.slice(0, p.index))?.[0] || '', all = range(from + s.slice(p.index))
    if (all) much = all.said
    much += NEXT.exec(s.slice(s.indexOf(much) + much.length))?.[0] || ''
    out.push([p[2] && /^\d{1,3} \d{3}/.test(p[2]) && NAMED_SO.test(s.slice(0, p.index)) ? 'price?' : 'price', much.trim()])
  }
  // "1 oz" behind a second price, "$18.40 $1.15 / 1 oz", is no size.
  let rest = p ? s.replace(much, ' ; ').replace(COSTS, ' ; ') : s
  const long = LONG.exec(rest)
  if (long) { out.push(['duration', long[0]]); rest = rest.replace(long[0], ' ; ') }
  const dated = DATED.exec(rest)
  if (dated) out.push(['date', dated[0]])
  let more = dated ? rest.replace(dated[0], ' ; ') : rest
  // "1,204 global ratings" are ratings, and a "4-star hotel" has 4 stars.
  more = more.replace(/(\d)-(?=stars?(?!\p{L}))/giu, '$1 ').replace(/(\d\s?[KM]?\+?\s)(?:global|customer|user|guest|verified|total)\s(?=(?:ratings?|reviews?|votes?)(?!\p{L}))/giu, '$1')
  if (!SAID.test(more)) for (const re of BY) more = more.replace(re, (_m, stars, a, b) => `${stars}, ${a || b} reviews`)
  // "★ 4.8", "4.8 ★", "Rated 4.8 out of 5", "Rating: 4.8" and "4.8 avg rating". In "Tent 4 ★ 4.8" the first number belongs to the name.
  const stars = /[★⭐]\uFE0F?\s?(\d{1,2}(?:[.,]\d{1,2})?)(?![\d%]|[.,]\d|\s?(?:[km](?!\p{L})|stars?|sterne?))|(?<![\p{L}\d.,$€£])(\d{1,2}(?:[.,]\d{1,2})?)\s?(?:[★⭐](?!\uFE0F?\s?\d{1,2}[.,]\d{1,2}(?![\d%]|[.,]\d|\s?[km](?!\p{L})))|(?:out of|von)\s(?:5|10)(?![\d.,]*\d|\s(?!based|stars?|sterne|average|avg|overall|from|by)\p{L}))|(?<!\p{L})(?:rated|rating|bewertung):?\s(\d{1,2}(?:[.,]\d{1,2})?)(?![\d%]|[.,]\d|\s?(?:stars?|sterne?))|(?<![\p{L}\d.,$€£])(\d{1,2}(?:[.,]\d{1,2})?)\s(?:avg\.?|average|mean|overall)\s(?:rating|score)(?!\p{L})/iu.exec(more), best = stars && stars.slice(1).find(Boolean), five = best && amount(best) <= 10
  if (five) { const votes = /^\uFE0F?\s?\((\d[\d.,'’]*\s?[KMk]?)(?:\s\p{L}+)?\)/u.exec(more.slice(stars.index + stars[0].length)); out.push(['rating', best]); if (votes) out.push(['review', votes[1] + ' reviews']); more = more.replace(stars[0] + (votes?.[0] || ''), ' ; ') }
  // "4.5 (1,204)" and "4.8/5".
  const rated = !five && /(?<![\p{L}\d.,$€£])(\d[.,]\d{1,2})\s?\((\d[\d.,'’]*\s?[KMk]?)(?:\s(?:reviews?|ratings?|votes?))?\)|(?<![\p{L}\d.,/])(\d{1,2}(?:[.,]\d{1,2})?)\s?\/\s?(5|10)(?![\d/]|[.,]\d)/u.exec(more)
  if (rated && !(amount(rated[3] || '0') > +rated[4])) { out.push(['rating', rated[1] || rated[3]]); if (rated[2]) out.push(['review', rated[2] + ' reviews']); more = more.replace(rated[0], ' ; ') }
  for (const m of more.matchAll(UNITS)) {
    // "2,631 stars today" are not all the stars. "4 star hotel" is a kind, and in "5 Star Fjord 2, 4.1 stars" the first number belongs to the name.
    // "94% positive" and "94% of the 1,204 reviews are positive" say how good something is.
    const then = more.slice(m.index + m[0].length), of = /^star$/i.test(m[3]) ? /^\s(?!rat|rev|av)\p{L}+/iu.exec(then)?.[0] : m[3] === '%' && LIKED.test(then) ? ' positive' : '', one = m[3].toLowerCase().replace(/(?<=\p{L}{2})s$/u, '') + (m[4] || of || '').toLowerCase(), unit = one === 'rating' && !/\d[.,]\d{1,2}$/.test(m[1]) ? 'ratings' : one
    // "1st" is a place, and 950K has no unit.
    if (!out.some(([k]) => k === unit) && !MONTHS.includes(unit.slice(0, 3)) && !/^(?:[KMBk]|st|nd|rd|th|per|pro|je|each|ea|apiece)$/.test(m[3])) out.push([unit, m[1] + (m[2] || '') + ' ' + m[3] + (m[4] || '')])
  }
  if (!p && none) out.push(['price', none[1]])
  return out
}
// k: the name of the column. whole: all its values, where the list has only some of them.
function numbers(list, k = '', whole = () => list) {
  list = list.map((v) => v.replace(SHARE, '$1').replace(MINUS, '-').replace(VOTES, '$1').replace(ABOUT, ''))
  if (list.some((v) => OWED.test(v)) && !list.every((v) => OWED.test(v))) list = list.map((v) => v.replace(OWED, '-$1'))
  if (list.every((v) => OUT_OF.test(v)) && new Set(list.map((v) => OUT_OF.exec(v)[2])).size === 1) list = list.map((v) => OUT_OF.exec(v)[1])
  const parts = list.map((v) => VERSION.exec(v)?.slice(1, 5))
  if (parts.every(Boolean) && (/version|release/i.test(k) || (list.some((v) => /\d\.\d+\.\d/.test(v)) && !list.every((v) => /^\d{1,3}(?:\.\d{3})+$/.test(v))))) return { is: 'number', n: parts.map((p) => p.reduce((a, x) => a * 1e4 + +(x || 0), 0)), version: true }
  if (list.some((v) => PRICE.test(v))) {
    // "$34 an hour" and "$62,000 a year" say nothing about each other.
    const per = new Set(list.map((v) => PER.exec(v)?.[1].toLowerCase()).filter(Boolean))
    if (per.size > 1 || (per.size && SPENT.test([...per][0]) && !list.every((v) => PER.test(v) || FREE.test(v.trim())))) return null
    list = list.map((v) => v.replace(EACH, ''))
    // Of "$60 - $200" the first number counts for the lowest of all, and the second one for the highest.
    const wide = list.map(range)
    if (wide.some(Boolean)) { const a = numbers(list.map((v, i) => wide[i]?.low || v)), b = numbers(list.map((v, i) => wide[i]?.high || v)); return a && b && { ...a, top: b.n } }
    const paid = list.find((v) => PRICE.test(v))
    list = list.map((v) => (FREE.test(v.trim()) ? paid.replace(new RegExp(NUM), '0') : v))
  }
  // "K12" and "Room 5" are names.
  if (list.some((v) => /^\p{L}/u.test(v) && !WEEKDAY.test(v) && !new RegExp(`^(?:${SIGN}|${MONTH})`, 'i').test(v))) return null
  const long = list.map(lasts), hours = (v) => /\d\s?(?:h|std)/i.test(v), minutes = (v) => /\d\s?m/i.test(v), days = (v) => /\d\s?(?:d|tag)/i.test(v)
  if (long.every(Number.isFinite) && [hours, minutes, days].filter((is) => list.some(is)).length > 1) return { is: 'number', n: long, unit: 'minutes' }
  const clock = list.map((v) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(v); return m ? ((+m[1] % (m[4] ? 12 : 100)) + (/p/i.test(m[4] || '') ? 12 : 0)) * 3600 + +m[2] * 60 + +(m[3] || 0) : NaN })
  if (clock.every(Number.isFinite)) {
    // Beside "1:02:33", "12:04" are twelve minutes. More than 23 hours are none of a day.
    const three = list.map((v) => /^\d+:\d{2}:\d{2}/.test(v)), mixed = three.some(Boolean) && !three.every(Boolean)
    return { is: 'time', n: mixed ? clock.map((x, i) => (three[i] ? x : x / 60)) : clock, long: mixed || clock.some((x) => x >= 86400) }
  }
  // "1901" alone is a year, and none as a rating, or beside "1612" in the same column.
  const count = list.every((v) => /^\d{4}$/.test(v)) && (/(?<!\p{L})(?:ratings?|scores?|points|votes|reviews|elo)(?!\p{L})/iu.test(k) || whole().some((v) => /^\d[\d.,]*$/.test(v) && !Number.isFinite(day(v, false))))
  const a = list.map((v) => (count ? NaN : day(v, false))), b = list.map((v) => (count ? NaN : day(v, true))), okA = a.every(Number.isFinite), okB = b.every(Number.isFinite)
  if (okA || okB) {
    // Day and month cannot be told apart here. Saying nothing is better than a wrong order.
    if (okA && okB && a.some((x, i) => x !== b[i])) return null
    return { is: 'date', n: (okA ? a : b).map((x, i) => x + hour(list[i])) }
  }
  // Where some have a year ("Dec 3, 2025"), the others are of this one.
  const some = a.some(Number.isFinite), bare = list.map((v, i) => (Number.isFinite(a[i]) ? a[i] : yearless(v) + (some ? new Date().getFullYear() * 10000 : 0)))
  if (bare.every(Number.isFinite)) { const n = some ? bare : years(bare); return n && { is: 'date', n: n.map((x, i) => x + hour(list[i])), ...(some ? {} : { yearless: true }) } }
  // 12.500 is twelve thousand in one country and twelve and a half in another. The column has to tell, such as with "0.246" or "1,204.50".
  const three = list.some((v) => /\d,\d{3}\.\d|(?<!\d)0\.\d|\d\.\d\d?(?!\d)/.test(v)) ? [] : list.filter((v) => /\d\.\d{3}(?!\d)/.test(v)), money = list.every((v) => PRICE.test(v))
  const dots = three.length > 0 && (money || list.some((v) => /\d,\d{1,2}(?!\d)|\d(?:\.\d{3}){2}/.test(v)))
  if (three.length && !dots) return null
  const unit = (t) => t.replace(/(?<!\p{L})(?:ago|vor|about|ca|left|away|old|today|(?:this|last) (?:week|month|year|season))(?!\p{L})/giu, '').replace(new RegExp(`[^\\p{L}%°${COINS}]`, 'gu'), '').toLowerCase().replace(/s$/, '')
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
  if (kinds.size > 1 && !(big && kinds.size === 2 && kinds.has(''))) { const by = !big && family([...kinds])?.[1]; return by ? { is: 'number', n: part.map((x) => x.n * by[x.all]), by, power: part.map((x) => by[x.all]) } : null }
  // power: by how much the number in each text was multiplied.
  const power = big && part.map((x) => MANY[x.many.toLowerCase()] || 1)
  return { is: 'number', n: part.map((x, i) => x.n * (big ? power[i] : 1)), ...(big ? { power } : {}) }
}
module.exports = { COINS, CODES, MONTHS, MONTH, MONTH_NAME, month, amount, day, yearless, NUM, SIGN, PRICE, FREE, INSTEAD, PER, EACH, OLD, UPON, MANY, MINUS, HOURS, MINUTES, DAYS, lasts, SAME, family, measure, COSTS, fresh, now, part, LASTING, BILLED, clean, cellsOf, values, plain, split, settle, even, units, numbers }
