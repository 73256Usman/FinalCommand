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
const NUM = String.raw`-?\d{1,3}(?:[ ,.'’\u00a0]\d{3})+(?:[.,]\d{1,2})?|-?\d+(?:[.,]\d+)?`
const SIGN = String.raw`(?:US|A|C|NZ)?\$|€|£|¥|₹|USD|EUR|GBP|CHF|CAD|AUD`
const PRICE = new RegExp(String.raw`(?:${SIGN})\s?(${NUM})(?![\d])|(${NUM})\s?(?:euros?\b|dollars?\b|pounds?\b(?! of)|kr\b|zł|${SIGN})`, 'i')
const clean = (s) => s.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()
const cellsOf = (l) => (l.includes('|') ? l.replace(/^\s*\|/, '').split('|').map(clean) : l.includes('\t') ? l.split('\t').map(clean) : null)
// What one row says: { column: text of the value }
function values(line, head) {
  const cells = cellsOf(line)
  if (cells) {
    while (cells.length && !cells.at(-1)) cells.pop()
    return cells.length < 2 ? [] : cells.map((c, i) => [head?.[i] || 'column ' + (i + 1), c]).filter(([, c]) => /\d/.test(c) && c.length < 40)
  }
  const s = clean(line), out = []
  const p = PRICE.exec(s)
  if (p) out.push(['price', p[0]])
  const rest = p ? s.replace(p[0], ' ; ') : s
  const dated = new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|\\d{1,2}[/.]\\d{4}|(?:\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+)?${MONTH}\\s*(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?\\d{4})\\b`, 'i').exec(rest)
  if (dated) out.push(['date', dated[0]])
  const more = dated ? rest.replace(dated[0], ' ; ') : rest
  for (const m of more.matchAll(new RegExp(`(?<![\\p{L}\\d.,-])(${NUM})\\s?(%|°[CF]?|[\\p{L}][\\p{L}/²³]{0,11})(?![\\p{L}])`, 'gu'))) {
    const unit = m[2].toLowerCase().replace(/(?<=\p{L}{2})s$/u, '')
    if (!out.some(([k]) => k === unit) && !MONTHS.includes(unit.slice(0, 3))) out.push([unit, m[1] + ' ' + m[2]])
  }
  return out.slice(0, 6)
}
// All values of one column as numbers, or nothing when they are not of one kind.
function numbers(list) {
  // "K12" and "Room 5" are names.
  if (list.some((v) => /^\p{L}/u.test(v) && !new RegExp(`^(?:${SIGN}|${MONTH})`, 'i').test(v))) return null
  const clock = list.map((v) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(v); return m ? ((+m[1] % (m[4] ? 12 : 100)) + (/p/i.test(m[4] || '') ? 12 : 0)) * 3600 + +m[2] * 60 + +(m[3] || 0) : NaN })
  if (clock.every(Number.isFinite)) return { is: 'time', n: clock }
  const a = list.map((v) => day(v, false)), b = list.map((v) => day(v, true)), okA = a.every(Number.isFinite), okB = b.every(Number.isFinite)
  if (okA || okB) {
    // Day and month cannot be told apart here. Saying nothing is better than a wrong order.
    if (okA && okB && a.some((x, i) => x !== b[i])) return null
    return { is: 'date', n: okA ? a : b }
  }
  // 12.500 is twelve thousand in one country and twelve and a half in another. The column has to tell.
  const three = list.filter((v) => /\d\.\d{3}(?!\d)/.test(v)), money = list.every((v) => PRICE.test(v))
  const dots = three.length > 0 && (money || list.some((v) => /\d,\d{1,2}(?!\d)|\d(?:\.\d{3}){2}/.test(v)))
  if (three.length && !dots && (three.length < list.length || !list.some((v) => /(?<!\d)0\./.test(v)))) return null
  const part = list.map((v) => { const all = v.match(new RegExp(NUM, 'g')); return all?.length === 1 ? { n: amount(all[0], dots), k: /\b\d\s*(k|m|bn?|million|billion|thousand)\b/i.exec(v)?.[1]?.toLowerCase()[0] || '', u: v.replace(all[0], '').replace(/[^\p{L}%°$€£¥]/gu, '').toLowerCase().replace(/s$/, '') } : null })
  if (!part.every((x) => x && Number.isFinite(x.n))) return null
  const scale = { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }, plain = new Set(part.map((x) => (x.k ? '' : x.u)))
  // 900 g and 2 kg are not compared by their numbers.
  if (plain.size > 1 && !(plain.size === 2 && plain.has('') && part.some((x) => x.k))) return null
  return { is: 'number', n: part.map((x) => x.n * (scale[x.k] || 1)) }
}
const STOP = /^(?:the|and|are|our|your|their|there|with|from|have|has|had|does|did|for|that|this|page|all|what|was|were|you|can|tell|please|list|each|which|who|whose|when|where|how|site|website|put|add|get|give|find|show|want|need|name|names|one|ones|row|rows|item|items|most|least|best|worst|top|bottom|first|last|price|cost|costs|buy|open|look|check|html?|php|index)$/i
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const JOINS = /^\s*(?:,|&|\/|\b(?:and|or|plus)\b)\s*(?:(?:and|or|the|of|for|from|by|in|on|at|with)\s+)*$/i
// Words of the request that stand in some of the rows and not in all of them narrow the list down.
function narrow(rows, want, whole = rows) {
  const ask = want.replace(/https?:\/\/\S+/g, ' ')
  const tests = []
  for (const m of ask.matchAll(/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)[\s-]*(\p{L}+)?/gu)) {
    const both = m[2] && new RegExp(`(?<![\\p{L}\\p{N}.,])${escape(m[1])}[\\s-]*${escape(m[2].replace(/(?:es|s)$/i, ''))}`, 'iu')
    if (both && rows.some((r) => both.test(r.text))) tests.push([m[0].trim(), both])
  }
  for (const w of new Set(ask.match(/\p{L}[\p{L}\p{N}'’&.-]*[\p{L}\p{N}]/gu) || [])) {
    if (w.length < 3 || STOP.test(w) || MOST.test(w)) continue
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
  const used = [], none = []
  let unsure = false
  for (const { w, re } of parts) {
    const hit = rows.filter((r) => re.test(clean(r.text)))
    if (hit.length && hit.length < rows.length) { rows = hit; used.push(w) }
    // The word is in the list, only not in these rows.
    else if (!hit.length && whole.some((r) => re.test(clean(r.text)))) {
      none.push(w)
      // "Anna and Eva" are two rows, and "the failed ones of Anna and the good ones of Eva" compares two groups. Only "Anna Holm" in one breath is one name that is not there.
      if (parts.some((p) => used.includes(p.w) && (JOINS.test(between(p.last, w)) || (column(p.re) >= 0 && column(p.re) === column(re) && /\S/.test(between(p.last, w)))))) unsure = true
    }
  }
  return { rows, used, none, unsure }
}
// The last row of a table adds up the others and is none of them. "Total Recall" is a film.
const TOTAL = /^\W*(?:(?:grand|sub|overall)[ -]?)?(?:totals?|sum|average|avg|mean|gesamt|insgesamt|summe)(?: (?:costs?|amount|price|spent|spending|expenses?|sales|revenue))?\W*$/i
// Cards spread over several lines are put back together when they repeat in the same rhythm.
function gatherRows(lines) {
  // A drop-down list shows its choices with the same strokes as a table. Of several tables the longest counts,
  // together with the parts of it that came from further pages.
  const runs = []
  for (const x of lines.map((l, i) => ({ l, i, c: /^\s*\[\d+\] (?:choice|field|button|checkbox|radio|switch)\b/.test(l) ? null : cellsOf(l) }))) if (x.c) x.i && runs.at(-1)?.at(-1).i === x.i - 1 ? runs.at(-1).push(x) : runs.push([x])
  const wide = (r) => Math.max(...r.map((x) => width(x.c))), width = (c) => { let n = c.length; while (n && !c[n - 1]) n--; return n }
  const main = runs.reduce((a, b) => (b.length > (a?.length || 0) ? b : a), null)
  const table = runs.filter((r) => r === main || (wide(r) === wide(main) && (r[0].l === main[0].l || r[0].c.some((c) => /\d/.test(c))))).flat()
  if (table.length >= 4) {
    const h = table[0].c, isHead = !h.some((c) => /\d/.test(c)) && table.slice(1).some((x) => x.c.some((c) => /\d/.test(c)))
    const body = table.slice(isHead ? 1 : 0).filter((x) => !/^[\s|:-]+$/.test(x.l) && x.l !== table[0].l && width(x.c) >= 2 && !TOTAL.test(x.c.find((c) => /\p{L}/u.test(c)) || ''))
    return body.map((x) => ({ text: x.l, i: x.i, to: x.i, v: values(x.l, isHead ? h : null) }))
  }
  // In a list of orders every card has its own total.
  const sums = lines.filter((l) => /\d/.test(l) && TOTAL.test(l.replace(/[$€£¥]?\s?-?\d.*$/, '')))
  const one = lines.map((l, i) => ({ text: l, i, to: i, v: /^\[\d+\] (?!link)/.test(l) || (sums.length < 3 && sums.includes(l)) ? [] : values(l) }))
  const rows = one.filter((r) => r.v.length), key = ['price', 'date', ...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, rows.filter((r) => r.v.some(([x]) => x === k))]).sort((a, b) => b[1].length - a[1].length)[0]
  if (!key || key[1].length < 4) return rows
  const at = key[1].map((r) => r.i), step = at[1] - at[0]
  const steady = step > 1 && step < 12 && at.slice(1).filter((x, i) => x - at[i] === step).length >= (at.length - 1) * 0.8
  if (!steady) return rows
  let back = 0
  const looks = (l = '') => /^(?:#+|-|\[)?/.exec(l)[0] + /\[\d+\]\s*$/.test(l)
  for (let o = 1; o < step && at[0] - o >= 0; o++) if (looks(lines[at[0] - o]) === looks(lines[at[1] - o]) && /^(?:#|- )|\[\d+\]\s*$/.test(lines[at[0] - o]) && !/^\[\d+\] button/.test(lines[at[0] - o])) back = o
  return at.map((x) => {
    const from = x - back, part = lines.slice(from, from + step), words = part.filter((l) => !/^\[\d+\] (?!link)/.test(l)).join(', ')
    return { text: words, i: from, to: from + step - 1, v: values(words) }
  })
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
  let rest = want.replace(/https?:\/\/\S+/g, ' ')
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
  const is = kindOf(c.v), money = PRICE.test(c.v), year = /^(?:19|20)\d{2}$/.test(c.v), num = amount(c.v.match(new RegExp(NUM))?.[0] ?? '', false), unit = /\p{L}{1,}$/u.exec(c.v)?.[0].toLowerCase().replace(/s$/, '')
  const found = []
  for (const k of new Set(rows.flatMap((r) => r.v.map(([x]) => x)))) {
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?)$/i.test(k)) continue
    const has = rows.map((r) => [r, r.v.find(([x]) => x === k)?.[1]]).filter(([, v]) => v)
    if (has.length < rows.length * 0.8) continue
    const n = numbers(has.map(([, v]) => v))
    if (!n || n.is !== is) continue
    if (money && !(k === 'price' || has.every(([, v]) => PRICE.test(v)) || /price|cost|amount|total|euro|dollar|[€$£]/i.test(k))) continue
    const named = new RegExp(`(?<!\\p{L})${escape(k.toLowerCase().replace(/s$/, ''))}s?(?!\\p{L})`, 'iu').test(want) || (unit && (unit === k.toLowerCase().replace(/s$/, '') || has.some(([, v]) => v.toLowerCase().replace(/s$/, '').endsWith(' ' + unit))))
    // A year is compared with years and a month with months. "After 2015" begins with 2016.
    const exact = is === 'date' && !year ? day(c.v, false) : 0, at = is === 'time' ? seconds(c.v) : year ? num : is === 'date' ? (exact % 100 ? exact : Math.floor(exact / 100)) : num
    if (!Number.isFinite(at)) continue
    const size = (x) => (is !== 'date' ? x : Math.floor(x / (year ? 10000 : exact % 100 ? 1 : 100)))
    found.push({ k, named, hit: has.filter((_x, i) => c.ok(size(n.n[i]), at)).map(([r, v]) => ({ r, v })), of: has.length })
  }
  const best = found.filter((x) => x.named), word = is === 'number' && !money && /\p{L}+$/u.exec(c.v)?.[0].toLowerCase()
  return best.length ? best : word && !STOP.test(word) && !LOOSE.test(word) ? [] : found
}
function select(lines, want) {
  const { list, rest } = limits(want), all = gatherRows(lines)
  if (all.length < 4) return null
  // A month in the request means the date column, wherever the word itself stands.
  const time = period(rest), dates = time && [...new Set(all.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, all.map((r) => r.v.find(([x]) => x === k)?.[1])]).filter(([, v]) => v.every(Boolean)).map(([k, v]) => [k, numbers(v)]).filter(([, n]) => n?.is === 'date')
  const then = dates?.length === 1 ? all.filter((_r, i) => time.ok(dates[0][1].n[i])) : null
  let { rows, used, none, unsure } = narrow(then || all, then ? rest.replace(time.said, ' ') : rest, all)
  if (unsure) return null
  if (then) used = [time.text, ...used]
  const checks = []
  for (const c of list) {
    const cols = columns(rows, c, rest + ' ' + c.v)
    if (cols.length !== 1) { checks.push({ c, cols }); continue }
    checks.push({ c, cols })
    rows = cols[0].hit.map((x) => x.r)
  }
  return { none, rows, used, checks, sure: checks.every((x) => x.cols.length === 1), rest }
}
// "How much did we spend on travel in March": adding up by eye goes wrong, so the app does it.
const SUM = /\b(?:total|sum|altogether|combined|in all|adds? up|add(?:ed|ing)? up|average|mean|how much (?:did|have|has|do|does|was|were|is|are)\b[^?.]{0,60}\b(?:spen[dt]|paid|pay|cost|earn\w*|made|make|sold|sell|owe\w*|received?))\b/i
function totals(lines, want = '') {
  if (!SUM.test(want) || lines.length < 4 || lines.length > 6000) return ''
  const s = select(lines, want)
  if (!s || !s.sure) return ''
  if (s.none.length || !s.rows.length) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together${s.checks.length ? ' within the limits' : ''}, so there is nothing to add up.`
  const out = []
  for (const k of new Set(s.rows.flatMap((r) => r.v.map(([x]) => x)))) {
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?|year|phone|zip|post\w*|line|column 1)$/i.test(k)) continue
    const v = s.rows.map((r) => r.v.find(([x]) => x === k)?.[1])
    if (!v.every(Boolean)) continue
    const n = numbers(v)
    if (n?.is !== 'number') continue
    const sum = n.n.reduce((a, b) => a + b, 0), digits = Math.min(4, Math.max(...n.n.map((x) => (String(x).split('.')[1] || '').length))), unit = v[0].replace(new RegExp(NUM), '').trim()
    out.push(`- ${k}: sum ${round(sum, digits)}${unit ? ' ' + unit : ''}, average ${round(sum / n.n.length, Math.max(2, digits))}`)
  }
  const marks = [...s.used.map((u) => `"${u}"`), ...s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)]
  return out.length && out.length < 6 ? `Added up by the app over ${s.rows.length} rows${marks.length ? ' with ' + marks.join(' and ') : ''}. Use this instead of adding by yourself:\n${out.join('\n')}` : ''
}
const round = (x, d) => (Math.round((x + Math.sign(x) * 1e-9) * 10 ** d) / 10 ** d).toFixed(d)
const label = (r) => { const c = cellsOf(r.text); return (c ? c.find((x) => /\p{L}/u.test(x)) || c[0] : clean(r.text)).slice(0, 60) }
// Which rows keep to the limits, counted and named.
function within(lines, want = '') {
  if (lines.length < 4 || lines.length > 6000 || !limits(want).list.length) return ''
  const s = select(lines, want)
  if (s?.none.length && s.used.length) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together.`
  if (!s || !s.checks.length || s.checks.some((x) => !x.cols.length)) return ''
  const mark = s.used.length ? ' with ' + s.used.map((u) => `"${u}"`).join(' and ') : ''
  const name = (l, k) => l.slice(0, 30).map((x) => `${new Set(l.map((y) => label(y.r))).size < l.length ? (cellsOf(x.r.text) || [clean(x.r.text)]).filter(Boolean).slice(0, 6).join(', ').slice(0, 100) : label(x.r)} (${k} = ${x.v})`).join('; ') + (l.length > 30 ? `; and ${l.length - 30} more` : '')
  if (s.sure) {
    const last = s.checks.at(-1), hit = last.cols[0].hit
    return `Counted by the app: the number is ${hit.length}. Of ${s.checks[0].cols[0].of} rows${mark}, ${hit.length} ${hit.length === 1 ? 'has' : 'have'} ${s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`).join(' and ')}${hit.length ? ': ' + name(hit, last.cols[0].k) : ''}.`
  }
  if (s.checks.length > 1 || s.checks[0].cols.length > 3) return ''
  return `Counted by the app, for rows${mark}:\n` + s.checks[0].cols.map((x) => `- ${x.k} ${s.checks[0].c.by} ${s.checks[0].c.v}: ${x.hit.length} of ${x.of}${x.hit.length ? ': ' + name(x.hit, x.k) : ''}`).join('\n')
}
function ranked(lines, want = '') {
  if (!MOST.test(want) || lines.length < 4 || lines.length > 6000) return ''
  const s = select(lines, want)
  if (!s || s.rows.length < 2 || !s.sure) return ''
  const { rows } = s, used = [...s.used, ...s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)]
  const keys = [...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))]
  const many = Math.min(10, Number(/\b(?:top|first|last|the)?\s*(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?=\w*(?:est|most|best|top)\b)|\btop\s+(\d{1,2})\b/i.exec(want)?.slice(1).filter(Boolean).map((x) => ({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 })[x.toLowerCase()] || x)[0]) || 1)
  const button = (r) => { for (let i = r.i + 1; i <= Math.min(Math.max(r.to, r.i + 1), lines.length - 1); i++) { const m = /^\[(\d+)\] button "([^"]*)"/.exec(lines[i]); if (m) return ` (its button: [${m[1]}] "${m[2]}")` } return '' }
  const say = (r, v) => `${v}: ${clean(r.text).replace(/\s*\|\s*/g, ' | ').replace(/[\s|]+$/, '').slice(0, 110)}${button(r)}`
  const out = []
  for (const k of keys) {
    const has = rows.map((r) => [r, r.v.find(([x]) => x === k)?.[1]]).filter(([, v]) => v)
    if (has.length < 2 || has.length < rows.length * 0.8) continue
    const n = numbers(has.map(([, v]) => v))
    if (!n || new Set(n.n).size < 2) continue
    // A running number is no value.
    if (/^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?)$/i.test(k)) continue
    const order = has.map(([r, v], i) => ({ r, v, n: n.n[i] })).sort((a, b) => a.n - b.n)
    const pick = (l) => { const end = l[Math.min(many, l.length) - 1].n, same = l.filter((x, i) => i < many || x.n === end); return same.length > 12 ? null : same.map((x) => say(x.r, x.v)).join('; ') }
    const lo = pick(order), hi = pick([...order].reverse()), w = n.is === 'number' ? ['lowest', 'highest'] : ['earliest', 'latest']
    if (lo) out.push(`- ${k}, ${w[0]}: ${lo}`)
    if (hi) out.push(`- ${k}, ${w[1]}: ${hi}`)
    if (out.length >= 8) break
  }
  if (!out.length) return ''
  return `Compared by the app over ${rows.length} rows${used.length ? ' with ' + used.map((u) => `"${u}"`).join(' and ') : ''}. Use this instead of judging by eye:\n${out.join('\n')}`
}
module.exports = { SUM, totals, within, limits, ranked, MOST, day, numbers, gatherRows }
