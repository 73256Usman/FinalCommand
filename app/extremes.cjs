'use strict'
// The rows of a page with a price, a date or a number, and which of them is the lowest or the highest one. A small model misjudges that by eye.
const { COINS, CODES, MANY, FREE, amount, day, NUM, SIGN, PRICE, OLD, INSTEAD, SAME, family, measure, COSTS, now, EACH, UPON, part, clean, cellsOf, plain, numbers } = require('./list-values.cjs')
const { tables, entries, without, cards, open, below, together, label, beside, usable, WITHOUT } = require('./list-rows.cjs')
const { sums, own, grouped } = require('./list-sums.cjs')
const { clock, plainer, MOST, SUM, ADDRESS, TAG, COUNTS, COUNT, MON, limits, times, inside, escape, forms, any, like, GRAMMAR, ASKING, OPENLY, DOES, DIDS, COMMANDS, EVENTS, JOINS, NOT, NTH, tokens } = require('./list-request.cjs')
const STOP = /^(?:the|and|are|our|your|their|there|with|from|have|has|had|does|did|for|that|this|page|all|what|was|were|you|can|tell|please|list|each|which|who|whose|when|where|how|site|website|put|add|get|give|find|show|want|need|name|names|one|ones|row|rows|item|items|most|least|best|worst|top|bottom|first|last|price|cost|costs|buy|open|look|check|html?|php|index)$/i
// The cells of a row or the parts of a card, with what stands in brackets, in front of a colon and behind it: "Tent", "Blue lamp (song)", "Question: which anchor?", "Kind: tent".
const bits = (r) => (cellsOf(r.text) || r.text.split(/, |\s[·•]\s/).map(clean)).flatMap((c, at) => [c, ...(c.match(/(?<=\()[^()]{3,30}(?=\))/g) || []), ...(/^([^:]{3,30}):\s+(.{3,40})$/u.exec(c)?.slice(1) || [])].map((x) => [x.replace(/^#+\s*|[.!\s]+$/g, '').toLowerCase(), at]))
// What the request is about, without the site, the small words and "the most" itself. "This season" and "this player" only say where the question plays.
const topics = (want) => [...new Set((want.replace(/https?:\/\/\S+|(?<![\p{L}\d])[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\p{L}\d])\S*|(?<!\p{L})(?:this|that|these|those) \p{L}+/giu, ' ').match(/\p{L}{3,}|(?<!\p{L})\p{Lu}{2}(?!\p{L})/gu) || []).filter((w) => w.length < 60 && !STOP.test(w) && !MOST.test(w) && !/^(?:how|many|much|more|less|few|fewer|than|over|under|above|below|between|some|any|they|them|its|his|her|she|him|now|also|just|only|into|been|being|will|would|could|should)$/i.test(w)).map((w) => w.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '')))]
const MONEY = /\b(?:cheap\w*|expensive|pric\w+|costs?|afford\w*|pays?|paid|spen[dt]|earn\w*|salar\w+|budget|expens\w+|rents?|fees?|fares?|wages?|miete\w*|teuer\w*|billig\w*|günstig\w*)\b|[$€£]\s?\d|\d\s?(?:[$€£]|dollars?|euros?)/iu
// "Past 7 days", "S2026", "all time": which time a text is about. A few games or days are also what somebody means by "recently".
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
// "Unit price" and "Grundpreis", whichever part that is for, how many of them somebody has bought, the price of the whole, and what comes on top of it or was it before.
const BASE = /(?<!\p{L})(?:unit (?:price|cost)|(?:price|cost) per unit|grundpreis)/iu, OFTEN = /^(?:qty\.?|quantity|count|pieces|pcs\.?|units|anzahl|menge|stück)$/iu
const WHOLE = /(?<!\p{L})(?:price|cost|amount|total|fare|rent|preis|kosten)s?(?!\p{L})/iu, EXTRA = new RegExp(`(?<!\\p{L})(?:${UPON.join('|')}|discount|before|saved?|savings?|rabatt|off|old|was|list|rrp|msrp|uvp|regular|normal|original)(?!\\p{L})`, 'iu')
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
// "1 kg = 6,40 €" is "6,40 € / 1 kg", and "24.6 ¢/fl oz" is "$0.246/fl oz".
const EQUALS = new RegExp(`(\\d[\\d.,]*\\s?\\p{L}{1,9}\\.?)\\s?=\\s?(${PRICE.source})`, 'iu'), EACHES = new RegExp(EACH.source, 'giu')
// "$18.40$18.40", "$18.40 18 40": a shop can write each price once more for those who have the page read out.
const TWICE = new RegExp(`(${PRICE.source})\\s?\\1(?![.,]?\\d)`, 'giu'), SPLIT = new RegExp(`((?:${SIGN})\\s?(\\d[\\d.,]*)[.,](\\d\\d))\\s?(?:(?:${SIGN})\\s?)?\\2\\s?[.,]?\\s?\\3(?!\\d)`, 'giu')
const paid = (l) => (/[=¢]/.test(l) ? l.replace(EQUALS, '$2 / $1').replace(/(\d+(?:\.\d+)?)\s?¢/g, (_m, n) => '$' + (n / 100).toFixed(2 + (n.split('.')[1] || '').length)) : l)
// No number has more than 40 digits. A long row of them, such as the data of a picture, would take minutes to read.
const short = (l) => (l.length > 80 ? l.slice(0, 9000).replace(/([\d.,]{40})[\d.,]+|(\s{40})\s+/g, '$1$2') : l)
// On a fetched page the stars of bold letters can stand beside a price and in the middle of it, "$21.40**$18.40**", "$**31**.70", and a stroke in front of a sign: "\\-14%", "\\+ $4.99 shipping". "18,– €" are 18 €.
// bold: whether the stars of bold words stay, by which the name on such a line can be told.
const thin = (l, bold) => (!/\d/.test(l) || /^\s*\*\*[^*]+\*\*\s*$/.test(l) ? l : (bold ? l.replace(/\*\*([^*]*)\*\*/g, (all, said) => (/^\[?\p{L}/u.test(said) && !PRICE.test(said) ? all.replaceAll('*', '\0') : said)) : l).replace(/\*\*|\\(?=[-+*])/g, '').replaceAll('\0', '*').replace(/(?<=([\p{L}\d]?))(?<!\\)_([^_]*\d[^_]*)_(?=([\p{L}\d]?))/gu, (all, before, said, next) => (PRICE.test(said) || (!before && !next && !/\p{L}/u.test(said)) ? (before && ' ') + said + (next && ' ') : all)).replace(/(?<=\d)[.,][–—-]{1,2}(?![\d–—-])/g, ''))
// "$18.40 USD" and "US $18.40" are $18.40. Where a page has prices in several dollars, their codes stay. code: the currency, where the sign alone does not tell it.
const CODED = new RegExp(`(?:(?<![\\p{L}\\d]|,\\s?)(${CODES}|US|AU|CA|NZ|HK|MX|[ACS])\\s)?([${COINS}]|(?<!\\p{L})Rs\\.?)(\\s?(?:${NUM}))(?:\\s?(${CODES})(?![\\p{L}\\d]|\\s?\\d[\\d.,]*\\s*(?:$|[|;)])))?`, 'gu'), DOLLARS = new RegExp(`\\$\\s?(?:${NUM})`, 'g'), COUNTRY = { US: 'USD', AU: 'AUD', CA: 'CAD', NZ: 'NZD', HK: 'HKD', MX: 'MXN', A: 'AUD', C: 'CAD', S: 'SGD' }
function coded(lines) {
  const signs = new Map()
  for (const l of lines) if (/\d/.test(l)) for (const [, ahead, sign, , behind] of l.replaceAll('**', '').matchAll(CODED)) {
    const x = signs.get(sign) || { codes: new Set(), ahead: [], all: 0 }
    if (behind) x.codes.add(behind)
    if (ahead) x.ahead.push(COUNTRY[ahead] || ahead)
    x.all++
    signs.set(sign, x)
  }
  // "Vitamin C $12.90" on a page with few such prices is no dollar of Canada.
  for (const x of signs.values()) { x.first = x.ahead.length >= x.all * 0.8; if (x.first) for (const c of x.ahead) x.codes.add(c); x.one = x.codes.size === 1 }
  const $ = signs.get('$'), [code] = $?.one ? $.codes : []
  return { code: code !== 'USD' && code, bare: (l) => (/\d/.test(l) ? l.replace(CODED, (all, ahead, sign, n) => { const x = signs.get(sign); return !x?.one ? all : (ahead && !x.first ? ahead + ' ' : '') + sign + n }) : l) }
}
// A button only repeats what stands around it, without saying what is crossed out.
const costs = (l) => (!usable(l) && now(l.replace(OLD, ' ')).match(COSTS)) || []
// Which prices a request speaks of: "the cheapest per 100 g", "under $130 a night", "under $9 and under $0.60 per ounce". kinds: what each of them is for, with a test for such prices.
function prices(want) {
  const ask = want.replace(ADDRESS, ' '), amounts = ask.match(COSTS) || [], named = ask.replace(COSTS, ' ').replace(/(?<!\p{L})(?:an?|each)\s|(?<!(?:price|cost|cheapest|preis)s?\s?|[$€£]\s?)\//giu, ' ').match(EACHES) || [], base = BASE.test(want)
  const kinds = new Map([...[...amounts, ...named].map((s) => [measure(s), (p) => measure(p) === measure(s)]), ...(base ? [['part', part]] : [])])
  return { amounts, named, base, kinds, per: [...kinds.keys()].filter(Boolean) }
}
// The rows of the list that the request is about. lists: where the entries of the page's lists stand, if the page has told it.
function gatherRows(all, want = '', lists) {
  const cut = all.map(short), { code, bare } = coded(cut), tidy = (bold) => (l) => paid(bare(thin(l, bold))).replace(TWICE, '$1').replace(SPLIT, '$1'), lines = cut.map(tidy(false)), styled = lines.map((l, i) => (cut[i].includes('**') ? tidy(true)(cut[i]) : l))
  const told = (rows) => { if (code) for (const r of rows) r.text = r.text.replace(DOLLARS, `$& ${code}`); return rows }
  const asked = prices(want), rows = rowsOf(lines, want, lists, asked, styled), { kinds, per } = asked
  if (kinds.size !== 1 || !per.length) return told(rows)
  // Where all the prices together do not tell what belongs to whom, those that the request names may do it alone, if each of the goods has one.
  const is = kinds.get(per[0]), having = (of) => lines.filter((l) => !beside(l, want) && costs(l).some(of)).length, n = having(is)
  if (having((p) => !is(p)) > n || (rows.unsure !== 'name' && rows.some((r) => costs(r.text).some(is) && /\p{L}{2}/u.test(r.text.replace(COSTS, ' '))))) return told(rows)
  const [mine, bold] = [lines, styled].map((x) => x.map((l) => l.replace(COSTS, (p) => (is(p) ? p : ''))))
  return told(rowsOf(mine, want, lists, asked, bold))
}
// Of several lists on a page that is the one whose columns or heading carry the words of the request, and else the longest table.
function rowsOf(lines, want, lists, { amounts, named, base, kinds, per }, styled) {
  const { ruled, free: loose } = tables(lines, want), given = entries(lines, lists, want, [...ruled, ...loose])
  // A line in every card that looks like the row of a table is a part of the card.
  const free = loose.filter(({ rows }) => !given.some((g) => { const own = rows.map((r) => g.rows.findIndex((x) => x.i <= r.i && r.to <= x.to)); return !own.includes(-1) && new Set(own).size === own.length }))
  const money = MONEY.test(want), more = cards(without(lines, given), ruled, [...free, ...given], want, money, styled), words = topics(want), when = spans(want.replace(ADDRESS, ' '), true)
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
      const l = lines[j].replace(/(?<=\])\s+(?=\S)/g, ', ').replace(/\[\d+\]/g, '')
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
  const all = [...ruled.map((x) => ({ ...x, ruled: true })), ...given, ...(more.length ? [{ rows: more, head: '' }] : []), ...free].map((x) => ({ ...x, ...about(x) }))
  if (!all.length) return []
  const best = all.reduce((a, b) => (b.n > a.n ? b : a)), same = all.filter((x) => x !== best && x.n === best.n)
  // Several lists of entries side by side, and nothing in the request says which one: a comparison would mix them up or take the wrong one. Neither can a list be compared whose first places stand elsewhere on the page.
  if (best.part || (same.length && (best.free || (best.n && same.some((x) => x.free && x.rows.length >= best.rows.length))))) return []
  // The flights there and those back stand in two tables of one kind.
  if (best.heads && same.some((x) => x.heads && x.heads.filter((h) => h && best.heads.includes(h)).length > Math.min(x.heads.length, best.heads.length) * 0.6)) return []
  // "Group A" and "Group B", "2025" and "2026", "Starters" and "Desserts": headings between the rows part a list. Where the request names one of them, only the rows below it count.
  const divided = parts(lines, best.rows, !!best.ruled)
  // What stands over all of them tells none apart, and neither does a time that the request does not name.
  const own = divided.map(({ said }) => said.filter((l) => !divided.every((x) => x.said.includes(l))))
  const says = own.map((said) => said.reduce((n, l) => { const found = words.filter((w) => new RegExp(`(?<!\\p{L})${escape(w)}(?:e?s)?(?!\\p{L})`, 'iu').test(l)).length; return n + found + ((found || l.length > 4) && new RegExp(`(?<![\\p{L}\\p{N}])${escape(l).replace(/s(?!\p{L})/giu, 's?')}s?(?![\\p{L}\\p{N}])`, 'iu').test(want) ? 3 : 0) }, 0) + (when.size ? 3 * timed(new Set(said.flatMap((l) => [...spans(l)])), when) : 0)), top = Math.max(...says), only = divided.filter((_x, i) => says[i] === top)
  // "Read more about tents" between the cards does not rule out those that stand under no heading. One that the request names as a whole does, and so does one beside a heading about something else.
  const rows = top > 0 && says.some((n, i) => n < top && (top > 2 || own[i].length)) ? Object.assign(only.flatMap((x) => x.rows), { under: [...new Set(only.map((x) => own[divided.indexOf(x)].at(-1)))] }) : best.rows
  const cost = (k) => rows.filter((r) => PRICE.test(valueOf(r, k) || '')).length >= due(rows, k) * 0.8
  if (per.length) {
    // Each row gets this price as well, under the words of the request. "The cheapest per 100 g of those under $9" goes by two of them.
    for (const s of [...amounts, ...named, ...(base ? ['unit price'] : [])]) {
      const m = measure(s), of = kinds.get(BASE.test(s) ? 'part' : m), name = BASE.test(s) ? s : m ? 'price ' + EACH.exec(s)[0].trim() : ''
      const all = rows.map((r) => [...new Set(lines.slice(r.i, r.to + 1).flatMap(costs))]), own = all.map((l) => (l.filter(of).length === 1 ? l.find(of) : '')), n = own.filter(Boolean).length
      // Some goods can have no price per ounce. But beside "$95 per night" in two rows, "$120" in the others may be for a night as well.
      if (n < 2 || (n < rows.length * 0.8 && m && !part(s) && all.some((l, i) => own[i] && l.length < 2))) continue
      const twin = keysOf(rows).find((k) => rows.every((r, i) => !own[i] || valueOf(r, k) === own[i]))
      if (!twin) rows.forEach((r, i) => own[i] && r.v.push([name || 'whole price', own[i]]))
      else if (name) rows.forEach((r, i) => own[i] && r.v.forEach((x) => { if (x[0] === twin) x[0] = name }))
    }
    rows.goes = named.length ? [named[0]] : base ? ['', true] : [amounts.every(measure) ? amounts[0] : '']
  }
  // "Price per 100 g" and "Monthly" over a column say what its prices are for.
  const priced = keysOf(rows).filter((k) => cost(k) || PRICED.test(k)), right = per.length ? costing(priced, named[0] || amounts.find(measure) || '', base) : []
  if (right.length) { if (kinds.size < 2) for (const r of rows) r.v = r.v.filter(([k]) => right.includes(k) || !priced.includes(k)) }
  // Where the request names no part, the price of one counts only where the list has no other.
  else if (!per.length) {
    const small = priced.filter((k) => BASE.test(k) || part(plain(k)))
    if (small.length && !best.heads?.some((h) => OFTEN.test(h)) && priced.some((k) => cost(k) && !small.includes(k) && WHOLE.test(k) && !EXTRA.test(k))) for (const r of rows) r.v = r.v.filter(([k]) => !small.includes(k))
  } else {
    // "The cheapest per GB", where the page has only the prices and the sizes: nobody has divided them. Nor can it be told if other lines than these rows have such prices.
    if (kinds.size > 1 || lines.some((l) => costs(l).some((p) => part(p) && per.includes(measure(p)))) || per.some((u) => SAME[u] && lines.filter((l) => new RegExp(`\\d\\s?(?:sq\\.?\\s?|square\\s)?(?:${Object.keys(SAME[u]).join('|')})s?(?!\\p{L})`, 'iu').test(l)).length > 2)) return []
    // Or it does not say what its prices are for.
    if (money && [...amounts, ...named].some(part) && !lines.some((l) => per.includes(measure(l)))) rows.stray = true
  }
  // "At which hour" may well be about something on the page that is no list for the app.
  // Which of several headings each row stands under, unless all of them name what the request is about ("Family tents", "Small tents").
  const left = rows.under ? only : divided, last = (x) => own[divided.indexOf(x)].filter((l) => x.tops.includes(l)).at(-1) || ''
  if (new Set(left.map(last)).size > 1 && !(top > 0 && says.every((n) => n === top))) rows.sections = new Map(left.flatMap((x) => (last(x) ? x.rows.map((r) => [r, last(x)]) : [])))
  if (best.rows.of) rows.sections = new Map([...best.rows.of, ...(rows.sections || [])].filter(([r]) => rows.includes(r)))
  const sums = (best.rows.sums || []).filter((x) => !rows.under || (x.line >= rows[0].i - 3 && x.line <= rows.at(-1).i + 3)), sum = sums.length ? { ...sums[0], one: sums.length < 2 } : null
  return Object.assign(rows, { heads: best.heads, sum, totals: best.rows.totals || [], off: best.rows.off || [], mixed: !!best.rows.mixed, unsure: best.rows.unsure || '', named: [best.head, ...(rows.under ? only.flatMap((x) => x.said) : over(best.from ?? best.rows[0].i))].join('\n'), fits: (best.said > 0 || top > 0) && (best.it || all.length < 2) && !same.some((x) => x.free) })
}
// The rows of a list with the headings that stand over them, from the highest one to the words right above.
function parts(lines, rows, ruled) {
  const own = new Set(rows.flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => r.i + k))), first = new Map(rows.map((r) => [r.i, r])), path = [], out = []
  // The level of the headings that are the names of the rows. Another heading of this level, with something below it, is a row without a value, such as a story without comments.
  const inner = rows.map((r) => lines.slice(r.i, r.to + 1).map((l) => /^(#+) /.exec(l)?.[1].length).find(Boolean)), level = inner.filter(Boolean).length > rows.length * 0.6 ? Math.min(...inner.filter(Boolean)) : 7
  const stem = (l) => clean(l.replace(/^#+ /, '')).replace(/\d[\d.,]*/g, '#'), stems = new Set(rows.map((r) => stem(r.name || ''))), bare = (i) => { if (/^#+ \[/.test(lines[i]) || stems.has(stem(lines[i]))) return false; let n = i + 1; while (n < lines.length && !lines[n].trim()) n++; return n === lines.length || /^#+ /.test(lines[n]) }
  let near = [], now = null
  for (let i = 0; i <= rows.at(-1).i; i++) {
    const l = lines[i], head = /^(#+) /.exec(l), r = first.get(i)
    if (r) {
      const say = (l) => l.filter(Boolean).map((x) => clean(x.replace(/^#+ /, '').replace(/\|/g, ' ')))
      if (!now) out.push((now = { said: say([...path, ...near]), tops: say(path), rows: [] }))
      now.rows.push(r)
      near = []
    } else if (own.has(i) || /^\[\d+\] /.test(l) || (!head && l.length < 60 && AGO.test(l)) || (head?.[1].length >= level && !bare(i))) continue
    else if (head) { path.length = head[1].length; path[head[1].length - 1] = l; near = []; now = null }
    else if (ruled && l.length < 60 && /\p{L}/u.test(l) && !/\s\S+\s.*[.!?]$/.test(l) && (cellsOf(l) || [l]).filter(Boolean).length === 1) { near = [...near.slice(-1), l]; now = null }
    else if (!l.includes(' | ')) near = []
  }
  // A heading over nearly every row belongs to that row, and so does one over "3 votes", "1 answer" and "20 views".
  const alike = (x) => x.rows.length > 1 && x.rows[0].v.some(([k]) => x.rows.every((r) => r.v.some(([y]) => y === k)))
  return out.length * 2 > rows.length || out.filter(alike).length < out.length / 2 ? [{ said: [], rows }] : out
}
const YES = /^(?:yes|true|ja|included|✓|✔|✅|☑)\uFE0F?$/iu, NO = /^(?:no|false|nein|not included|✗|✘|✕|×|❌|-|–|—)?\uFE0F?$/iu
// Such a title names more than one kind of thing, or only what somebody has searched for.
const SEVERAL = /[,&/+]|(?<!\p{L})(?:and|or|und|oder|results?|search|matches|found|suche|ergebnisse|treffer)(?!\p{L})/iu
const keysOf = (rows) => [...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))], valueOf = (r, k) => r.v.find(([x]) => x === k)?.[1], valuesOf = (rows, k) => rows.map((r) => valueOf(r, k)).filter(Boolean)
const COUNTER = /^(?:#|no\.?|nr\.?|id|rank|row|pos(?:ition)?)$/i
// The number of an order says nothing about it.
const CODE = /^(?:order|invoice|ticket|booking|case|ref(?:erence)?|code|sku|article|artikel|isbn|ean|customer|account|phone|zip|postcode|rechnung|bestellung|kunde)\.?(?:\s?(?:no\.?|nr\.?|number|nummer|id|#))?$/i
// A column as numbers, where at least four of five rows have a value in it.
// A row that says "Sold out" in the place of its price is no gap.
const due = (rows, k) => rows.filter((r) => !r.blank || valueOf(r, k)).length
function column(rows, k, part = 0.8, all = rows) {
  const has = rows.filter((r) => valueOf(r, k))
  if (COUNTER.test(k) || !has.length || has.length < due(rows, k) * part) return null
  const n = numbers(has.map((r) => valueOf(r, k)), k, () => valuesOf(all, k))
  return n && { k, n, has, v: valueOf(has[0], k) }
}
const COIN = [/\$|dollar|usd|buck/i, /€|euro|eur/i, /£|pound|gbp/i, /¥|yen|jpy/i, /₹|rupee|inr|rs\./i, ...[...'₽₺₩₫฿₱₪₴'].map((x) => new RegExp(x))], coin = (v) => COIN.findIndex((re) => re.test(v))
// "4.5 stars" and "Review score" say how good something is, and "1,204 ratings" how many people have said so. A request uses the same words for both.
const JUDGED = /^(?:rat(?:ings?|ed)|score[sd]?|stars?|review(?:s|ed)?|vote[sd]?)$/, TOLD = '(?:ratings?|reviews?|votes?|raters?|reviewers?|bewertung(?:en)?|rezension(?:en)?|stimmen?)'
const TALLY = new RegExp(`^(?!.*(?<!\\p{L})(?:score|average|avg|mean)(?!\\p{L})).*?(?<!\\p{L})(?:(?:number|no\\.?|count|total|#|anzahl) (?:of |der )?${TOLD}|${TOLD} count|ratings|reviews?|votes?|raters|reviewers|bewertungen|rezensionen|stimmen)(?!\\p{L})`, 'iu'), TOLD_BY = new RegExp(`\\d\\s?[KM]?\\+?\\s?${TOLD}$`, 'iu')
const SUMS = new RegExp(`(?<!\\p{L})(?:number|amount|count|total) of (?:\\p{L}+ )?${TOLD}|${TOLD} (?:count|number)(?!\\p{L})`, 'iu')
const tally = (c) => c.n.is === 'number' && !PRICE.test(c.v) && !/\d\s?(?:%|\/|out of)/.test(c.v) && (c.n.n.every(Number.isInteger) || /\d\s?[KM](?!\p{L})/iu.test(c.v)) && (TALLY.test(plain(c.k)) || TOLD_BY.test(c.v))
// How many have rated something says nothing about how good it is. What most people vote for does.
const counts = (c) => tally(c) && !/vote|stimme/i.test(c.k + c.v)
// A "4 star hotel" is one of a kind, and what its guests say is another thing.
const kindly = (c) => /^star (?!rat|rev|av|score|today|this|last)\p{L}/iu.test(c.k)
const graded = (c) => c.n.is === 'number' && !PRICE.test(c.v) && !tally(c) && !kindly(c) && !APART.test(plain(c.k)) && /(?<!\p{L})(?:rating|rated|score|star|review|vote|bewertung|stern)(?:s|e|en)?(?!\p{L})|(?<!\p{L})(?:positive|recommend(?:ed)?|liked|approval)(?!\p{L}).*%$/iu.test(`${plain(c.k)}, ${c.v}`)
// "The best energy rating" is a letter on a fridge and nothing that people have said about it. guests: a text without such words.
const APART = /(?<!\p{L})(energy|efficiency|age|credit|safety|fire|risk|bond|power|content|parental|fuel)\s+(?:rat(?:ings?|ed)|scores?|stars?)(?!\p{L})/iu, guests = (t) => t.replace(APART, ' ')
// Many goods have no rating yet. A column that says by its name that it is one counts with gaps as well, where the rows have another one without gaps. "Rated 4.6" on some cards and "4.6 stars" on the others are two halves of one, and neither is taken. rows: the rows of the list that are left.
function gapped(all, rows = all) {
  const l = keysOf(all).map((k) => column(all, k, 0.2)).filter(Boolean), half = (c, x) => x !== c && [graded, tally].some((is) => is(c) && is(x)) && !c.has.some((r) => x.has.includes(r))
  const some = l.some((c) => c.has.length >= all.length * 0.8) ? l.filter((c) => (graded(c) || tally(c)) && !l.some((x) => half(c, x))) : []
  return some.map((c) => column(rows, c.k, 0, all)).filter(Boolean)
}
// The one of these columns whose name has the most words of the request, such as "User reviews" beside "Critic reviews".
const nearest = (l, want) => { const n = l.map((c) => (plain(c.k).match(/\p{L}{3,}/gu) || []).filter((w) => like(w).test(want)).length), own = l.filter((_c, i) => n[i] === Math.max(...n)); return own.length === 1 ? own[0] : null }
// The one of them that such a word means. many: how many there are, and not how good they are. Nothing where that is not certain. "4.12 average, 640 votes" have the rating without its name, and beside the stars of a hotel stands what its guests say.
function judged(cols, many, want, word = 'rating') {
  const own = /^star/.test(word) && cols.find(kindly)
  if (own) return own
  const all = cols.filter(many ? tally : graded), l = all.length || !cols.some(tally) ? all : cols.filter((c) => /^(?:avg|average|mean)\.?$/iu.test(plain(c.k)) || /\d\s(?:avg|average|mean)\.?$/iu.test(c.v))
  return nearest(l.length > 1 ? [singular(word), 'rating'].map((w) => l.filter((c) => called(c, w))).find((x) => x.length) || [] : l, want)
}
// The same over the rows of a list, also where some have none. "Stars" can be those of the guests, and "a rating over 8" is none of the stars that every hotel has.
const withGaps = ({ all, rows }, cols) => [...cols, ...gapped(all, rows).filter((c) => !cols.some((x) => x.k === c.k))]
const rateOf = (cols, more, many, want, word) => (/^star/.test(word) && judged(cols, many, want, word)) || judged(more, many, want, word)
// What the rows of a list do not say about that. Another number without a unit, such as "9.1" or "94%", may be the rating, and what people vote for the most is the best rated one as well.
// The rows may have lost it where only some of them have one, so the lines between them count, too. "Tested with 7.2" and "Python 3.12" are no ratings. Rows that name neither of the two are only sure to lack them where they have a price: the votes of a story can be a bare number in front of it.
const POINTS = /[★☆⭐]|\d\s?-?\s?(?:stars?|sterne?n?)(?!\p{L})|\d\s?(?:out of|von|\/)\s?(?:5|10|100)(?!\d)|(?<!\p{L})(?:rated|rating|score|bewertung)(?!\p{L})\D{0,12}\d|(?<![\d.,$€£]\s?|(?<!\p{L})(?:with|to|v|ver|version|release|update|php|python|node|java|android|ios|macos|windows|usb|bluetooth|hdmi)\.?\s?)\d[.,]\d(?![\d.,]|\s?["\p{L}€$£%])/iu
const COUNTED = new RegExp(`(?:(?<!(?<![\\d.,])\\d{1,2}[.,]\\d?)\\d|\\d\\s?[KM])\\+?\\s(?:\\p{L}+\\s)?${TOLD}(?!\\p{L})|\\(\\d[\\d.,]*\\s?[KM]?\\)`, 'iu'), SPOKEN = /(?<!\p{L})(?:rat(?:ing|ed)|scor|stars?(?!\p{L})|review|vote|bewert|sterne|stimm)/iu
// A ranking, a grade, an award or words such as "Very positive" tell as well which one is the best.
const SAYS = /(?:^|[|·•(:]\s*)(?:(?:very|mostly|overwhelmingly|extremely|really|also) )?(?:positive|negative|mixed|excellent|exceptional|outstanding|fabulous|superb|wonderful|fantastic|good|great|fair|average|poor|bad)\s*(?=$|[|·•(:\d])|(?:^|[|·•]\s*)(?:the )?best (?!sell)|(?<!\p{L})(?:winner|runner-up|editors?['’]?s? (?:choice|pick)|(?:our|top) pick)(?!\p{L})/iu
const RANKS = /^(?:#|rank(?:ing)?|place|platz|pos(?:ition)?|no\.?|nr\.?|grade|tier|award|verdict|medal)$/iu
function hinted({ all, lines }) {
  const own = (r) => lines.slice(r.i, r.to + 1), lead = all.map((r) => own(r).flatMap((l) => (/^\W*(\d{1,4})(?![\d.,]*\d|\])/u.exec(l) || []).slice(1).map(Number)))
  return !!all.heads?.some((h) => RANKS.test(plain(h).trim())) || all.filter((r) => own(r).some((l) => SAYS.test(l))).length * 2 >= all.length || lead.filter((l, i) => i && l.some((n) => lead[i - 1].includes(n - 1))).length >= (all.length - 1) * 0.8
}
const say = (what) => `Checked by the app: these rows ${what}. So say in the answer that this cannot be told from them.`
function lacks({ all, lines }, cols, many) {
  const good = cols.some(graded), told = cols.some(tally)
  if (many ? told : good || cols.some((c) => tally(c) && !counts(c))) return ''
  // On a fetched page the stars between two goods can be those of either one. The browser knows where each one begins.
  if (all.unsure === 'rating') return say('do not tell which rating belongs to which of them')
  if (cols.some((c) => c.n.is === 'number' && !tally(c) && !graded(c) && /^[\d.,\s%]+$/.test(c.v))) return ''
  if ((!good && !told && !cols.some((c) => PRICE.test(c.v))) || (!many && hinted({ all, lines }))) return ''
  const signs = good ? [COUNTED] : told ? [POINTS] : [POINTS, COUNTED, SPOKEN]
  if ([...(all.heads || []), ...lines.slice(Math.max(0, all[0].i - 2), Math.max(all.at(-1).to, all.at(-1).i) + 7)].some((l) => signs.some((re) => re.test(l)))) return ''
  return say(good ? 'only say how good the ratings are, and not how many there are' : told ? 'only say how many ratings there are, and not how good they are' : 'say nothing about ratings')
}
// "Does this mixer have a rating over 4?" and "how many reviews does it have in total?" are about the thing on top of the page, and not about the others below it.
const SINGLE = /^\W*(?:is|was)\s+(?:the|its)\s+(?:\p{L}+\s+)?(?:rating|score)|(?<!\p{L})(?:(?:does|did|has|is|was)\s+it|its|(?:of|for|does|did|has|is|was)\s+(?:this|that)(?!\s+(?:page|list|site|website|shop|store|table|category|search|year|month|week|season|price|brand)(?!\p{L})))(?!\p{L})/iu
// The word by which a limit is one on the rating, and whether it stands behind the number: "a score over 80", "over 1,000 user reviews", "rated by more than 50 people". "Rated over 4 and under 300 g" has a second one that is not.
const PEOPLE = '(?:people|persons?|users?|customers?|guests?|buyers?|readers?|voters?|players?|visitors?)', DONE = '(?:rated|reviewed|scored|voted)'
const BY = new RegExp(`(?<!\\p{L})(?:${DONE}|ratings?|reviews?|votes?) (?:by|from)\\s*$`, 'iu'), DID = /^\W*(?:(?:who|that|have|has|had|already)\s+)*(?:rate|review|score|vote)(?:d|ed)?(?!\p{L})/iu, SOME = new RegExp(`^${PEOPLE}$`), BESIDE = /^(?:averag(?:e|es|ing)|mean|overall|count)$/
function rates({ val, v, near, next }, cols) {
  const { unit } = val, low = (s) => s.toLowerCase()
  if (val.is !== 'number' || val.money) return null
  if (BY.test(near) || (SOME.test(unit) && (DID.test(next) || /^\W*(?:by|from)\s*$/i.test(near)))) return { word: 'reviews', behind: true }
  const behind = JUDGED.test(unit) ? /\p{L}+$/u.exec(v)?.[0] : /^\W*(?:[\p{L}\d]+\s+){0,3}((?:rating|review|vote|star|score)s?)(?!\p{L}|\s+(?:over|above|under|below|at|of|is|between|from|\d))/iu.exec(guests(next))?.[1]
  if (behind) return { word: low(behind), behind: true }
  if (near.includes('|') ? !/^(?:|%|points?|out)$/.test(unit) : unit && (Object.values(SAME).some((by) => unit in by) || cols.some((c) => like(unit).test(plain(c.k))))) return null
  const words = (low(near).match(/\p{L}+/gu) || []).filter((w) => !GRAMMAR.has(w) && !OPENLY.has(w) && !ASKING.has(w) && !BESIDE.test(w) && !SOME.test(w)), word = words.at(-1), kind = APART.exec(words.slice(-2).join(' '))?.[1]
  return kind ? { kind } : JUDGED.test(word) ? { word } : null
}
const wordsOf = (t) => (t.toLowerCase().match(/\p{L}{2,}/gu) || []).map(singular).filter((w) => !GRAMMAR.has(w))
const PRICED = /(?<!\p{L})(?:price|cost|amount|total|fare|fee|rent|salary|wage|budget|euros?|dollars?|preis|kosten|gehalt)s?(?!\p{L})|[€$£]/iu
// "1.2K", "3.1m views" and "2 million" are thousands and millions. "5 m" and "800 m away" are metres, unless it is known that they are not.
const thousands = (v, sure) => { const m = /\d\s?([kmb]|mio|mln|million|bn|mrd|billion|thousand|tsd)\.?\+?(?=(\s\p{L}{3,})?(?:\s|$))/iu.exec(v); return !m || (/^[mb]$/.test(m[1]) && !sure && /^(?:|\s(?:old|long|high|tall|wide|deep|away|ago))$/.test(m[2] || '')) ? '' : m[1].toLowerCase() }
// Which of these columns have the price that the request means: for " per 100 g", for whichever part (base), or for the whole thing.
function costing(keys, each, base) {
  const m = each && measure(each), own = keys.filter((k) => (m ? measure(plain(k)) === m : base ? BASE.test(k) || part(plain(k)) : !measure(plain(k)) && !BASE.test(k)))
  return own.length || !m || !part(each) ? own : keys.filter((k) => BASE.test(k))
}
// The columns with the price for a part that the request names, such as "the cheapest per ounce".
const going = ({ all }) => (all.goes ? costing(keysOf(all), ...all.goes) : [])
// The columns in which a limit makes sense: the one that the request names, or else those of its kind. at: the limit in the numbers of the column.
function columns(s, c) {
  // Where the limits before it leave none, it is still understood.
  const rows = s.rows.length ? s.rows : s.all, { val } = c, found = [], each = c.each ? costing(keysOf(s.all), c.each) : []
  // "Under $0.60 per ounce" goes by that price alone, also where some of the rows have none.
  const cols = (each.length ? each : keysOf(rows)).map((k) => column(rows, k, each.length ? 0 : 0.8, s.all)).filter(Boolean), dated = cols.some((x) => x.n.is === 'date')
  // "Over 2000" can be a year as well as a number.
  let num = val.is === 'number' ? val : val.year && !dated ? { n: val.n / 10000, unit: '' } : null
  // "A rating over 4.2" and "4+ ratings" are those of the stars. "More than 1,000 ratings", "at least 5 reviews" and "reviews over 50" are counted, unless the ratings of the list go that far: those of chess players do.
  const by = rates(c, cols), about = by?.word
  if (about && SINGLE.test(s.want)) return found
  const more = about ? withGaps(s, cols) : cols, top = more.filter(graded).reduce((m, x) => x.n.n.reduce((a, b) => Math.max(a, b), m), 0), scale = [5, 10, 100].find((x) => top <= x) || Infinity, plural = /s$/.test(about)
  const many = !!about && !/^s/.test(about) && val.unit !== '%' && Number.isInteger(val.n) && (SUMS.test(c.near) || val.n > Math.max(scale, plural ? 10 : 100) || (!!by.behind && (plural || val.n === 1) && !(top && about === 'ratings' && val.n < scale && (scale < 11 || !more.some(tally)))))
  const rate = about && rateOf(cols, more, many, s.want, about)
  if (rate) num = { ...num, unit: '' }
  else if (about) found.lacks = lacks(s, cols, many)
  // Without such a column, only one that has no name can be the one that is meant.
  const meant = (x) => !PRICE.test(x.v) && !(many ? graded(x) : tally(x) && !(val.n > 10 && /vote|stimme/i.test(x.k + x.v))) && (/^column \d/.test(x.k) || fits(x, singular(about)))
  // The words around a limit tell which column it is: "a weight of at least 8", "over 300 seats". The last one counts most, and of "Monthly price" and "Yearly price" the one that has more of them.
  const unit = /^\p{L}/u.test(val.unit || '') ? val.unit : '', near = unit && cols.some((x) => fits(x, unit)) ? c.near.split('|').at(-1) : c.near, words = [...wordsOf(c.next), ...wordsOf(near), unit].filter(Boolean)
  for (const { k, n, has, v } of rate ? [rate] : about && val.unit !== '%' ? more.filter(meant) : by ? cols.filter((x) => SPOKEN.test(x.k) || like(by.kind).test(x.k)) : cols) {
    const all = has.map((r) => valueOf(r, k)), about = { k, n, v }
    let at = NaN, size = (x) => x, named = false
    if (val.is === 'time') at = n.is === 'time' && !n.long ? val.n : NaN
    else if (val.is === 'date' && n.is === 'date') {
      const years = new Set(n.n.map((x) => Math.floor(x / 10000))).size
      if (val.yearless) { if (years > 1) continue; at = val.n; size = (x) => ((Math.floor(x) % 10000) + 10000) % 10000 } else if (n.yearless) continue
      else if (val.year) { at = val.n / 10000; size = (x) => Math.floor(x / 10000) } else {
        // "03/10/2026" is read as the dates of the list are, and only where they tell how.
        const sure = val.n === val.swap || !Number.isFinite(val.swap) || !Number.isFinite(val.n), as = all.every((x, i) => day(x, false) === n.n[i]) ? val.n : all.every((x, i) => day(x, true) === n.n[i]) ? val.swap : NaN
        at = sure ? (Number.isFinite(val.n) ? val.n : val.swap) : as
        size = at % 100 ? (x) => Math.floor(x) : (x) => Math.floor(x / 100)
        if (!(at % 100)) at /= 100
      }
      named = true
    } else if (num) {
      const { unit } = num, priced = all.every((x) => PRICE.test(x)), bare = all.every((x) => !new RegExp(`\\p{L}|[%°${COINS}]`, 'u').test(x.replace(/\d\s?(?:[kmb]|bn|million|billion|thousand)(?!\p{L})/iu, '')))
      // "50 million" beside "83.1M", and beside "83.1" under "Population (millions)". What "over 5" means beside "3.1K", nobody can tell.
      const sure = num.many || num.money || priced, tails = new Set(all.map((x) => thousands(x, sure))), tail = tails.size === 1 ? [...tails][0] : '', head = /(?<!\p{L})(?:in |\()?(thousand|million|billion|mio|mln|mrd|tsd|bn)s?(?!\p{L})/iu.exec(k)?.[1].toLowerCase()
      if (tail && !sure && !unit && !rate && num.n < 100) continue
      at = num.n / (MANY[tail] || ((sure || unit) && MANY[head]) || 1)
      if (n.is === 'time' && n.long) { if (!(unit in SAME.time)) continue; at = num.n * SAME.time[unit]; named = true } else if (n.is !== 'number' || n.version) continue
      else if (n.unit === 'minutes') { if (!(unit in SAME.time)) continue; at = (num.n * SAME.time[unit]) / 60; named = true } else if (n.by) { if (!(unit in n.by)) continue; at = num.n * n.by[unit]; named = true } else if (num.money) {
        if (!(priced || (bare && PRICED.test(k))) || (coin(c.v) >= 0 && coin(v) >= 0 && coin(c.v) !== coin(v))) continue
        // "$3.459" is no thousand beside "under $3.50".
        if (at * 100 < Math.min(...n.n) && all.every((x) => /\d(?:\.\d{3}(?!\d)|,\d{3}\s?€)/.test(x))) at *= 1000
      } else if (unit) {
        const said = singular(/\d\s*(\p{L}[\p{L}²³]*|%)\.?$/u.exec(v)?.[1].toLowerCase() || /\((\p{L}+[²³]?)\)\s*$/u.exec(k)?.[1].toLowerCase() || ''), own = tails.has(said) || (said in MANY && said.length > 1) ? '' : said, by = own && own !== unit && family([unit, own])?.[1]
        // "Less than 2 km" also counts 350 m, and "less than 800 m" none of the kilometres.
        if (by) { at = (num.n * by[unit]) / by[own]; named = true } else if (own && own !== unit && !(unit in SAME.time && IS.age(about))) continue
        else named = own === unit || fits(about, unit)
        // "More than 2 nights" is no price per night.
        if (!named || priced) continue
      }
    } else continue
    if (!Number.isFinite(at)) continue
    const place = words.findLastIndex((w) => fits(about, w)) + 1, name = wordsOf(plain(k)), own = place && place + name.filter((w) => words.some((x) => like(x).test(w))).length / (name.length + 1)
    named ||= !!own
    const hit = has.filter((_r, i) => c.ok(size(n.n[i]), at))
    found.push({ k, named, own, rate: !!rate, exact: /^(?:price|cost|fare|rent|preis|kosten)$/i.test(plain(k)), wide: !!n.top && has.filter((_r, i) => c.ok(size(n.top[i]), at)).length !== hit.length, hit: s.rows.length ? hit.map((r) => ({ r, v: valueOf(r, k) })) : [], of: has.length })
  }
  // "Under $9" and "under $0.60 per 100 g" go by two prices. A price under which all of the rows are, or none, is not the one that is meant.
  if (num?.money && found.length > 1 && s.all.goes) {
    const half = found.filter((x) => x.hit.length > 0 && x.hit.length < x.of), own = half.length === 1 ? [half[0].k] : costing(found.map((x) => x.k), c.each)
    if (own.length) return found.filter((x) => own.includes(x.k))
  }
  const most = Math.max(...found.map((x) => x.own)), best = found.filter((x) => (most ? x.own === most : x.named)), some = best.length ? best : found, exact = some.filter((x) => x.exact)
  return exact.length === 1 && some.length > 1 && (num?.money || best.length) ? exact : some
}
// "In March", "last week": the rows whose date lies there.
function during(s, x, titles, has, keep) {
  const { all, want } = s, dates = keysOf(all).map((k) => column(all, k)).filter((c) => c?.n.is === 'date'), word = (c) => (plain(c.k).match(/\p{L}{3,}/gu) || []).some((w) => !/^(?:date|day|time|column)$/i.test(w) && like(w).test(want))
  const own = dates.length > 1 && dates.some(word) ? dates.filter(word) : dates
  if (own.length === 1 && x.readings.length) {
    const [c] = own, at = new Map(c.has.map((r, i) => [r, c.n.n[i]])), year = (n) => Math.floor(n / 10000), turn = !!c.n.yearless && new Set(c.n.n.map(year)).size > 1
    const says = x.readings.map((l) => all.map((r) => (at.has(r) ? inside(at.get(r), l, c.n.yearless, turn) : null))), hit = all.filter((_r, i) => says.some((l) => l[i] !== false))
    // "In March" over a list of several years can be each of them, and a week can begin on Sunday or on Monday.
    const several = !c.n.yearless && x.readings.flat().some((p) => p.months || p.day) && new Set(hit.filter((r) => at.has(r)).map((r) => year(at.get(r)))).size > 1
    if (x.vague || several || !says.every((l) => l.every((b, i) => b !== null && b === says[0][i]))) s.doubt = true
    s.dated = true
    return hit.length ? keep(hit, x.said) : void s.none.push(x.said)
  }
  const re = like(x.said), at = (all.heads || []).findIndex((h, i) => i && re.test(h))
  // "In 2025" beside columns that are called 2024, 2025 and 2026.
  if (at > 0 && !dates.length) return void (s.pivot = all.heads[at])
  const goes = timed(new Set(titles.flatMap((l) => [...spans(l)])), spans(x.said, true))
  if (!dates.length && (titles.some((l) => re.test(l)) || goes > 0 || (goes === 0 && /^today$/i.test(x.said)))) return
  const hit = has(re, all)
  if (!dates.length && hit.length) return keep(hit, x.said)
  s.left.push(x.said)
}
// What a request says about the state of a row, and what the rows say of it in other words: "in stock" and "sold out", "that costs money" and "Free", "still to pay" and "Paid".
const GONE = /(?<!\p{L})(?:(?:out of|not (?:currently )?in|no|0 in) stock|sold[ -]?out|unavailable|not (?:currently )?available|no longer available|discontinued|ausverkauft|vergriffen|nicht (?:mehr )?(?:verfügbar|lieferbar|vorrätig|auf lager)|fully booked|ausgebucht)(?!\p{L})/iu
const HERE = /(?<!\p{L})(?:in stock|available|(?:\d+|few) left|auf lager|lieferbar|verfügbar|vorrätig)(?!\p{L})/iu
const UNPAID = /^(?:unpaid|open|outstanding|(?:over|past )?due|not paid|to pay|awaiting payment|payment due|offen|unbezahlt|überfällig)$/iu, PAID = /^(?:paid(?: (?:in full|on .*))?|settled|bezahlt|beglichen)$/iu
const free = (r) => r.v.some(([k, v]) => FREE.test(v.trim()) || (plain(k) === 'price' && PRICE.test(v) && amount(new RegExp(NUM).exec(v)[0], false) === 0))
const STATES = [
  [GONE, (r, t) => GONE.test(t), (r, t) => HERE.test(t)],
  [/(?<!\p{L})(?:(?:currently |still |actually )?(?:in stock|available)|auf lager|lieferbar|verfügbar|vorrätig)(?!\p{L})/iu, (r, t) => HERE.test(t), (r, t) => GONE.test(t)],
  [/(?<!\p{L})(?:costs? (?:any |some )?money|(?:not|isn['’]t|aren['’]t) free|non-?free|paid(?= (?:apps?|games?|versions?|plans?|tools?|ones?|courses?|programs?|software|options?)(?!\p{L})))(?!\p{L})/iu, (r) => r.v.some(([, v]) => PRICE.test(v)) && !free(r), free],
  [/(?<!\p{L})(?:(?:still |yet )?(?:have|has|need|needs|got) (?:yet )?to (?:be )?pa(?:y|id)|(?:do|does) (?:i|we) (?:still )?owe|(?:is |are )?(?:still )?(?:unpaid|outstanding|left to pay|to be paid)|noch (?:zu )?(?:be)?zahlen)(?!\p{L})/iu, (_r, _t, c) => c.some((x) => UNPAID.test(x)), (_r, _t, c) => c.some((x) => PAID.test(x))],
  [/(?<!\p{L})(?:(?:did|have|has) (?:i|we|she|he|they)(?: already| actually| really)? pa(?:y|id)|(?:already|been) paid|paid so far)(?!\p{L})/iu, (_r, _t, c) => c.some((x) => PAID.test(x)), (_r, _t, c) => c.some((x) => UNPAID.test(x))],
]
function stated(s, ask, { all, texts, heads, cell, keep }) {
  // A number under "Stock" says it as well.
  const at = heads.findIndex((h) => /^(?:in[ -]?)?(?:stock|availability|lager(?:bestand)?|bestand)$/iu.test(h)), told = (r) => { const c = at < 0 ? '' : cell(r, at); return /^\d+$/.test(c) ? (+c ? 'in stock' : 'sold out') : YES.test(c) ? 'in stock' : c && NO.test(c) ? 'sold out' : texts.get(r) }
  for (const [re, yes, no] of STATES) {
    const m = re.exec(ask), says = m && all.map((r) => { const t = told(r), c = (cellsOf(r.text) || r.text.split(', ')).map(clean); return no(r, t, c) ? false : yes(r, t, c) ? true : null })
    if (!m || says.every((x) => x === null)) continue
    ask = ask.replace(re, ' ')
    const hit = all.filter((_r, i) => says[i] !== false)
    if (says.includes(null)) s.doubt = true
    if (!hit.length) s.none.push(m[0])
    else keep(hit, m[0], m.index)
    break
  }
  // What is overdue had to be paid before today.
  const late = /(?<!\p{L})(?:overdue|past due|überfällig)(?!\p{L})/iu.exec(ask), due = late && !all.some((r) => /overdue|past due|überfällig/i.test(texts.get(r))) && keysOf(all).map((k) => column(all, k)).filter((c) => c?.n.is === 'date' && !c.n.yearless), now = clock.now()
  if (due?.length === 1) {
    const [c] = due, hit = c.has.filter((_r, i) => c.n.n[i] < now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate())
    ask = ask.replace(late[0], ' ')
    if (hit.length) keep(hit, late[0], late.index)
    else s.none.push(late[0])
  }
  return ask
}
// The cells that the request names word for word, by their column: "in Halden", "used", "Tent or stove".
function chosen(s, W, { ask, all, heads, cell, keep, asking, small }) {
  const texts = all.map((r) => clean(r.text)), kinds = new Set(all.map((r) => /^(?:#+ )?([^:|,]{3,30}):\s/u.exec(clean(r.text))?.[1].toLowerCase()).filter((x, i, l) => x && l.indexOf(x) !== i))
  const words = new Set(W.filter((x) => !x.mark && !x.by).flatMap((x) => forms(x.low))), found = new Map(), places = new Map()
  for (const r of all) for (const [b, at] of bits(r)) {
    const parts = b.length < 41 ? b.match(/[\p{L}\p{N}][\p{L}\p{N}'’&.+-]*/gu) || [] : []
    if (!parts.length || parts.length > 4 || !parts.every((w) => words.has(w)) || !parts.some((w) => /\p{L}{2}/u.test(w))) continue
    const x = found.get(at + ' ' + b) || { b, at, parts, rows: new Set() }
    found.set(at + ' ' + b, x)
    x.rows.add(r)
  }
  for (const x of found.values()) {
    if (x.rows.size === all.length) continue
    for (const m of ask.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${x.parts.map(any).join('[\\s-]+')}(?![\\p{L}\\p{N}])`, 'giu'))) {
      const own = W.filter((y) => y.i >= m.index && y.i < m.index + m[0].length)
      // "Black Friday" is no colour.
      const after = W[W.indexOf(own.at(-1)) + 1]
      if (after && !after.mark && after.s === own[0]?.s && own.length < 2 && /^\p{Lu}\p{Ll}/u.test(own[0].w) && /^\p{Lu}\p{Ll}/u.test(after.w) && !texts.some((t) => t.includes(`${own[0].w} ${after.w}`))) continue
      if (!own.length || own.some((y) => y.by) || own.every((y) => y.num || small(y) || (ASKING.has(y.low) && !kinds.has(x.b)) || OPENLY.has(y.low))) continue
      places.set(x.at, [...(places.get(x.at) || []), { ...x, said: m[0], from: m.index, own, before: W[W.indexOf(own[0]) - 1] }])
      break
    }
  }
  const by = (x, at) => !!x.before && !!heads[at] && like(x.before.low).test(heads[at])
  for (const [at, list] of places) {
    list.sort((a, b) => a.from - b.from)
    const has = (r) => list.some((x) => x.rows.has(r)), hit = s.rows.filter(has), joined = list.every((x, i) => !i || JOINS.test(ask.slice(list[i - 1].from + list[i - 1].said.length, x.from)))
    // "Game" beside "Base game" has to be read, and so has a name that stands in two columns, unless the request names one of them ("from Halden").
    const twins = [...places.keys()].filter((i) => i !== at && places.get(i).some((x) => list.some((y) => y.b === x.b))), clear = !twins.length || list.every((x) => by(x, at)), elsewhere = twins.length > 0 && !clear && twins.some((i) => list.every((x) => by(x, i)))
    const mixed = all.some((r) => !has(r) && bits(r).some(([b, i]) => i === at && list.some((x) => like(x.b).test(b)))), compared = list.some((x) => /^(?:than|like|as|vs|versus|unlike)$/.test(x.before?.low || '') || (x.before?.low === 'the' && /^(?:than|like|as|vs|versus)$/.test(W[W.indexOf(x.before) - 1]?.low || '')))
    if (elsewhere || !joined || !clear || mixed || compared || all.filter(has).length < 2 || !list.every((x) => asking(x.own[0]))) continue
    for (const x of list) for (const y of x.own) y.by = 'cell'
    if (hit.length) keep(hit, list.map((x) => x.said).join('" or "'), list[0].from)
    else s.none.push(list[0].said)
  }
  // "Refundable" over yes and no.
  heads.forEach((h, i) => {
    const own = i ? (h.toLowerCase().match(/\p{L}{3,}/gu) || []).filter((w) => !GRAMMAR.has(w)).map((w) => W.find((x) => !x.by && like(w).test(x.w))) : []
    if (!own.length || !own.every(Boolean) || !all.every((r) => YES.test(cell(r, i)) || NO.test(cell(r, i)))) return
    const hit = s.rows.filter((r) => YES.test(cell(r, i)))
    if (!hit.length) return
    for (const x of own) x.by = 'cell'
    keep(hit, h, own[0].i)
  })
}
// "2 bedrooms", "size 42", "order 5290": the rows that say so, or that have this number in the column of that name.
function counted(s, W, { all, heads, cell, texts, titles, keep, asking }) {
  W.forEach((x, i) => {
    const n = x.num ? amount(x.w, false) : COUNTS[x.low], one = x.low === 'one'
    if (x.by || !(n >= 0)) return
    const near = (y) => (y && !y.mark && y.s === x.s && !y.num ? y : null), prev = near(W[i - 1]), next = near(W[i + 1]), said = `(?:${escape(x.w)}|${String(n).replace('.', '[.,]')})`
    const is = new RegExp(`(?<![\\p{L}\\p{N}.,])${said}(?![\\p{L}\\p{N}]|[.,]\\d)`, 'iu')
    if (next && MOST.test(next.low)) return void (x.by = 'many')
    for (const [y, re] of [[next && !GRAMMAR.has(next.low) && next, (y) => `(?<![\\p{L}\\p{N}.,])${said}[\\s-]*${any(y.low)}(?!\\p{L})`], [prev && !GRAMMAR.has(prev.low) && !MOST.test(prev.low) && !one && prev, (y) => `(?<![\\p{L}\\p{N}])${any(y.low)}[\\s#:.-]*(?:no\\.?\\s?)?${said}(?![\\p{L}\\p{N}]|[.,]\\d)`]]) {
      if (!y) continue
      const test = new RegExp(re(y), 'iu'), at = heads.map((h, j) => (h && like(y.low).test(h) ? j : -1)).filter((j) => j >= 0), hit = all.filter((r) => test.test(texts.get(r)) || at.some((j) => is.test(cell(r, j))))
      if (!hit.length) continue
      // A room for four is good for two as well.
      if (/^(?:people|persons?|guests?|adults?|friends?|travell?ers?|sleeps?|seats?|capacity)$/.test(y.low) || !asking(x)) return void s.left.push(`${x.w} ${y.w}`)
      if (!keepable(s, hit)) { s.left.push(x.w); return }
      x.by = 'cell'
      y.by ||= 'cell'
      return keep(hit, y === next ? `${x.w} ${y.w}` : `${y.w} ${x.w}`, x.i)
    }
    if (one) return
    // "The top 5", and not "the cheapest one in the top 5".
    if (prev && MOST.test(prev.low) && !/^(?:in|of|from|among|within)$/.test(W[i - 3]?.low || '')) return void (x.by = 'many')
    if (all.every((r) => is.test(texts.get(r))) || titles.some((l) => is.test(l))) x.by = 'all'
    else s.left.push(x.w)
  })
}
const keepable = (s, hit) => s.rows.some((r) => hit.includes(r))
// The other words, one after the other. What the app cannot place, it leaves to somebody who understands it.
function explain(s, W, { ask, all, heads, titles, has, small }) {
  const { rows } = s, first = all.map((r) => (cellsOf(r.text) || []).findIndex((c) => /\p{L}/u.test(c))), names = first.every((n) => n === first[0]) ? first[0] : -1
  const cols = keysOf(all).map((k) => column(all, k)).filter((c) => c && c.has.length === all.length), timely = s.dated || s.goals.some((g) => g.when) || s.checks.some((x) => /^(?:date|time)$/.test(x.c.val.is))
  // "What win rate", "and its weight": a value that is asked for besides. "With a balcony" is none.
  const asked = (i) => { for (let j = i - 1; j >= 0 && j > i - 6 && W[j].s === W[i].s; j--) { if (/^(?:what|which|how|many|much|the|its|their|his|her|number|of|by)$/.test(W[j].low)) return true; if (W[j].low !== 'and' && !W[j].mark && small(W[j])) return false } return i === 0 }
  const verbal = (x, prev, next) => !next || next.mark || next.s !== x.s || next.num || small(next) || MOST.test(next.low) || /^(?:to|did|do|does|i|we|you|who|that|it|he|she|they|can|could|will|would|has|have|had)$/.test(prev?.low || '')
  // "Bytes over 500": the word that names the column of the limit.
  const beside = new Set(s.checks.filter((x) => x.cols.length === 1).flatMap((x) => { const c = column(all, x.cols[0].k); return [...`${x.c.near} ${x.c.next}`.toLowerCase().matchAll(/\p{L}{2,}/gu)].map(([w]) => w).filter((w) => (c && fits(c, singular(w))) || (x.cols[0].rate && JUDGED.test(w))) }))
  const found = []
  W.forEach((x, i) => {
    if (x.by || x.mark || x.num || small(x) || beside.has(x.low)) return
    const w = x.low, prev = W[i - 1]?.s === x.s ? W[i - 1] : null, next = W[i + 1]?.s === x.s ? W[i + 1] : null
    if (MOST.test(w) || OPENLY.has(w)) return void s.left.push(x.w)
    const re = like(x.w), hit = has(re), at = heads.findIndex((h) => h && re.test(h))
    if (hit.length === rows.length) return
    // Under the name "Bank", every row is one, where the names themselves say nothing else ("Mill Bank", "Fern Credit").
    if (at >= 0 && !hit.length && (at === names || asked(i))) return
    if (at >= 0 && at === names) s.column = heads[at]
    if (!hit.length && cols.some((c) => fits(c, singular(w)) || (c.n.is === 'date' && /^(?:day|date|week|month|year|time)$/.test(w))) && asked(i)) return
    const over = titles.filter((l) => re.test(l))
    if (hit.length) return void found.push({ w: x.w, last: x.w, hit, i: x.i, end: x.i + x.w.length, titled: over.some((l) => !SEVERAL.test(l)) })
    // "Laptops and tablets" and "Results for laptop" stand over other things as well.
    if (over.some((l) => !SEVERAL.test(l))) return
    if (!over.length) {
      if (ASKING.has(w)) return
      if (DOES.test(w) && verbal(x, prev, next)) return
      if (DIDS.test(w) && /^(?:to|did|do|does|can|could|should|would|will|i|we|you|they|he|she|let|me|us)$/.test(prev?.low || '')) return
      if (COMMANDS.test(w) && (!prev || prev.mark || /^(?:and|then|please|to|you|now)$/.test(prev.low)) && (!next || small(next) || MOST.test(next.low))) return
      if (EVENTS.test(w) && timely) return
      if (/^(?:cart|basket|bag|wishlist|checkout|queue)$/.test(w) && W.some((y) => /^(?:add|put|move|save|place)$/.test(y.low))) return
    }
    s.left.push(x.w)
    if (all.some((r) => re.test(clean(r.text)))) s.away.push(x.w)
  })
  // Words that stand in the same rows belong together ("red tent"). Others are asked for side by side ("a flight and a hotel").
  const groups = []
  for (const x of [...s.words, ...found].map((g) => ({ ...g, hit: g.hit.filter((r) => rows.includes(r)) })).sort((a, b) => a.i - b.i)) {
    const g = groups.at(-1), both = g ? g.hit.filter((r) => x.hit.includes(r)) : [], gap = g ? ask.slice(g.end, x.i) : ''
    if (both.length) Object.assign(g, { w: `${g.w}" and "${x.w}`, last: x.last, end: x.end, hit: both, titled: g.titled && x.titled })
    else if (g && JOINS.test(gap)) Object.assign(g, { w: `${g.w}" or "${x.w}`, last: x.last, end: x.end, hit: rows.filter((r) => g.hit.includes(r) || x.hit.includes(r)), titled: g.titled && x.titled })
    // "Anna Holm" is one name, and nobody has it.
    else if (g && /^\s+$/.test(gap) && /^\p{Lu}/u.test(g.last) && /^\p{Lu}/u.test(x.w)) s.none.push(g.last, x.w)
    else groups.push(x)
  }
  // "Laptops and tablets", where there is nothing else.
  if (groups.length === 1 && groups[0].hit.length === rows.length) groups.length = 0
  s.words = groups
}
// ends: the signs that a list goes on elsewhere, or null to take its rows as if they were all.
// Which rows the request means. What it says has to be understood to the last word: only then the app says which one it is, and else somebody who understands the rows has to decide. used: what the rows have that are left. words: for each word that only some of them have, or for several that stand in the same rows, the rows that have it. away: words that only other rows of the list have. left: what nobody could place.
function select(lines, said, ends = [], lists) {
  const asked = plainer(said)
  let want = asked.replace(WITHOUT, ' '), all = gatherRows(lines, want, lists)
  // Shipping is left out where it has a row of its own. Columns with and without tax have to be read.
  if (want !== asked && !all.off?.length) { want = asked; all = gatherRows(lines, want, lists) }
  const { list, rest, either } = limits(want)
  if (either || all.length < (all.under ? 2 : 4)) return null
  // "The best energy rating" over a list that has one, such as "A": its "Rating" and its stars are something else. Where the request asks for both, the app leaves it.
  const kind = APART.exec(want), its = kind && like(kind[1])
  if (its && [...(all.heads || []), ...all.map((r) => r.text)].some((t) => its.test(t))) {
    if (!SPOKEN.test(guests(want))) for (const r of all) r.v = r.v.filter(([k]) => !SPOKEN.test(k) || its.test(k))
    else if (new RegExp(`(?:${MOST.source}|average|mean)\\s*$`, 'iu').test(want.slice(0, kind.index))) return null
  }
  // Rows under other headings may be something else, such as "You may also like".
  const s = { want, lines, all, rows: all, part: !!ends && open(lines, all, ends), fits: all.fits, used: [], none: [], checks: [], words: [], away: [], left: [], goals: [], column: '', nth: '', doubt: !!(all.sections || all.stray), sure: true }
  const texts = new Map(all.map((r) => [r, clean(r.text)])), has = (re, rows = s.rows) => rows.filter((r) => re.test(texts.get(r))), heads = all.heads || [], titles = (all.named || '').split('\n').filter(Boolean), cell = (r, i) => cellsOf(r.text)?.[i] || ''
  let several = false
  const keep = (hit, said, i = 0) => {
    // "The most expensive dish and the cheapest vegetarian one": this belongs to one of the two.
    if (several) return void s.words.push({ w: said, last: said, hit, i, end: i + said.length, titled: false })
    if (hit.length < s.rows.length) { s.rows = s.rows.filter((r) => hit.includes(r)); s.used.push(said) }
  }
  const time = times(rest)
  for (const x of time.list) during(s, x, titles, has, keep)
  // A name with a number, such as "kite 00 #4884", says whose page it is, where it is no row.
  let ask = time.rest.replace(TAG, (t) => { const n = has(new RegExp(escape(t.trim()), 'iu'), all).length; return n && n < all.length ? t : ' ' })
  // "This season" over a list of the season.
  const over = new Set(titles.flatMap((l) => [...spans(l)]))
  ask = ask.replace(SPAN, (t) => (timed(over, spans(t, true)) > 0 || (!over.size && /^(?:this|current) season$/i.test(t)) ? ' ' : t))
  ask = stated(s, ask, { all, texts, heads, cell, keep })
  const plainly = ask.replace(NOT, ' ; ')
  if (plainly !== ask) { s.doubt = true; s.left.push(...ask.match(NOT)) }
  s.nth = NTH.exec(plainly)?.[0].trim().toLowerCase() || ''
  ask = plainly.replace(NTH, ' ')
  const W = tokens(ask), asks = new Set()
  for (const x of W) if (MOST.test(x.low) || /^(?:which|what|who|whose|how)$/.test(x.low)) asks.add(x.s)
  const asking = (x) => !asks.size || asks.has(x.s), loud = !/\p{Ll}/u.test(want)
  // "US" and "Group A" are names.
  const small = (x) => GRAMMAR.has(x.low) && (loud || !(/^\p{Lu}{2,}$/u.test(x.w) || (x.w === 'A' && W[W.indexOf(x) - 1]?.s === x.s)))
  if (SUM.test(want)) for (const x of W) if (/^(?:total|totals|sum|altogether|combined|average|mean|overall|together|add|adds|added|up|all)$/.test(x.low)) x.by = 'sum'
  // "First class" and "top floor" are names, where some of the rows have them.
  const NTHS = { first: 'first|1st|1\\.', second: 'second|2nd|2\\.', third: 'third|3rd|3\\.' }
  W.forEach((x, i) => { if (/^(?:first|second|third|last|top|bottom|best|most|latest)$/.test(x.low)) { const y = W[i + 1], re = y && !y.mark && !y.num && !GRAMMAR.has(y.low) && new RegExp(`(?<![\\p{L}\\d])(?:${NTHS[x.low] || escape(x.low)})[\\s-]+${any(y.low)}(?!\\p{L})`, 'iu'), hit = re ? has(re, all) : []; if (hit.length && hit.length < all.length && !fitsAny(all, y.low)) { x.by = y.by = 'name'; s.words.push({ w: `${x.w} ${y.w}`, last: y.w, hit, i: x.i, end: y.i + y.w.length, titled: false }) } } })
  const aim = (rows) => { s.goals = aims(W, measures({ rows, all, part: false }, want), s) }
  aim(all)
  several = new Set(W.filter((x) => x.by === 'goal' && MOST.test(x.low)).map((x) => W.slice(0, W.indexOf(x)).filter((y) => /^(?:and|or|but)$/.test(y.low) || y.mark).length + 99 * x.s)).size > 1
  chosen(s, W, { ask, all, heads, cell, keep, asking, small })
  counted(s, W, { all, heads, cell, texts, titles, keep, asking })
  const from = s.rows
  for (const c of list) {
    const cols = columns(s, c)
    s.checks.push({ c, cols })
    if (cols.length === 1) { s.rows = cols[0].hit.map((x) => x.r); if (cols[0].wide) s.doubt = true } else s.sure = false
  }
  s.from = from
  // "Under $21 and under $1.46 per night" are two prices. Where the rows tell only one of them, it cannot stand for both.
  if (s.checks.some((x) => x.c.each && s.checks.some((y) => !y.c.each && y.c.val.money && y.c.ok(0, 1) === x.c.ok(0, 1) && y.cols.length === 1 && y.cols[0].k === x.cols[0]?.k))) return null
  if (!s.goals.length && s.rows.length > 1) aim(s.rows)
  s.lacks ||= s.checks.map((x) => x.cols.lacks).find(Boolean)
  if (all.unsure === 'name') s.lacks = say('do not tell which name belongs to which of the numbers')
  explain(s, W, { ask, all, heads, titles, has, small })
  if (s.none.length || s.left.length || s.words.length || all.mixed) s.doubt = true
  return s
}
// What nobody would add up: orders that were called off.
const OFF = /^(?:cancell?ed|refunded|returned|declined|failed|rejected|void(?:ed)?|reversed|storniert|erstattet|abgelehnt|fehlgeschlagen|zurückgegeben)$/iu
const MEASURED = /(?<!\p{L})(?:average|mean|total|combined|overall)\s+(?:\p{L}+\s+)?(time|duration|length|distance|age|weight|rating|score|temperature|speed)(?!\p{L})/iu
// "The average rating" and "how many ratings" over "4.5 stars, 1,204 ratings" are about one of the two.
const RATINGS = /(?<!\p{L})(?:(?:average|mean)\s+(?:(?:star|customer|user|overall)\s+)?(rating|score|stars?)|(?:how many|(?:total\s+)?number of|total)\s+(?:(?:customer|user)\s+)?(ratings?|reviews?|votes?))(?!\p{L})/iu
const BETWEEN = /(?<!\p{L})(?:time|days|hours|minutes|gaps?|intervals?|zeit|abstand)\s+(?:between|zwischen)(?!\p{L})/iu
function totals(lines, want = '', ends, lists) {
  // The time between two things stands in no row.
  if (!SUM.test(want) || BETWEEN.test(want) || lines.length < 4 || lines.length > 6000) return ''
  const s = select(lines, want, ends, lists)
  if (!s || !s.sure) return ''
  const rate = RATINGS.exec(want), all = rate && keysOf(s.all).map((k) => column(s.all, k)).filter(Boolean), one = rate && rateOf(all, withGaps({ all: s.all, rows: s.all }, all), !!rate[2], want, (rate[1] || rate[2]).toLowerCase()), none = rate && !one && lacks(s, all, !!rate[2])
  if (rate && SINGLE.test(want)) return ''
  if (none) return none
  const count = rate && !rate[2] ? all.filter(counts).map((c) => c.k) : []
  // "The average time between them", where the only time is a date.
  const asked = MEASURED.exec(want)?.[1].toLowerCase()
  if (asked && !one && !keysOf(s.all).some((k) => { const c = column(s.all, k); return c && c.n.is !== 'date' && fits(c, asked) })) return ''
  const bare = !s.used.length && !s.none.length && !s.checks.length && !s.goals.length && !s.words.length
  // The row "All" of the page also counts what the list does not show, and its shares are weighed.
  if (s.all.sum?.sure && s.all.sum.one && bare) return `The page has a row for all of them together: ${clean(s.all.sum.text).replace(/[\s|]+$/, '').slice(0, 300)}. Use this instead of adding by yourself.`
  if (s.part) return ''
  if (s.none.length || !s.rows.length) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together${s.checks.length ? ' within the limits' : ''}, so there is nothing to add up.`
  // "The two cheapest together". Which one is the cheapest, the comparison says.
  let { rows } = s, of = ''
  if (s.goals.length || s.left.some((w) => MOST.test(w))) {
    const many = howMany(want), c = s.goals.length === 1 && many > 1 && many < rows.length && measures({ rows, all: s.all, part: false }, want).find((x) => x.k === s.goals[0].k), order = c && c.order[+s.goals[0].up]
    if (!order || order[many - 1].n === order[many]?.n) return ''
    rows = order.slice(0, many).map((x) => x.r)
    of = `the ${many} rows with the ${c.w[+s.goals[0].up]} ${c.it} (${listed(rows, 10)})`
  }
  const off = OFF.test(want) ? [] : rows.filter((r) => (cellsOf(r.text) || r.text.split(', ')).some((c) => OFF.test(c.trim()))), kept = off.length < rows.length ? rows.filter((r) => !off.includes(r)) : rows, left = one ? kept.filter((r) => valueOf(r, one.k)) : kept, without = kept.length - left.length
  const { out, unsure } = sums(rate ? left.map((r) => ({ ...r, v: r.v.filter(([k, v]) => (one ? k === one.k : !PRICE.test(v) && !count.includes(k))) })) : left), marks = [...s.used.map((u) => `"${u}"`), ...s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)]
  const over = `Added up by the app over ${of || `${left.length} ${left.length === 1 ? 'row' : 'rows'}`}${without ? ` (${without} without a number there)` : ''}${under(s)}${marks.length ? ' with ' + marks.join(' and ') : ''}${kept.length < rows.length ? `, without the ${off.length} ${[...new Set(off.map((r) => (cellsOf(r.text) || r.text.split(', ')).find((c) => OFF.test(c.trim())).trim()))].map((c) => `"${c}"`).join(' and ')}` : ''}.`
  const more = kept.length < rows.length ? ['With these as well:', ...sums(rows).out] : [], page = bare ? own(lines, s.all, out.join(' ')) : []
  if (!out.length && !page.length) return ''
  const says = page.length ? [`The page itself says: ${page.join('; ')}. Use this instead of adding by yourself.`] : []
  if (!out.length) return says[0]
  if (!s.doubt && !unsure) return [`${over}${says.length ? '' : ' Use this instead of adding by yourself:'}`, ...out, ...more, ...says].join('\n')
  const some = s.words.filter((g) => !one || !JUDGED.test(g.w)).map((g) => ({ w: g.w, rows: left.filter((r) => g.hit.includes(r)) })).filter((g) => g.rows.length && g.rows.length < left.length).slice(0, 3)
  return [`${over} Use this instead of adding by yourself, if all of them are what the request asks for:`, ...out, ...more, ...lacking(s), ...some.flatMap((g) => [`The same over the ${g.rows.length === 1 ? 'only row' : g.rows.length + ' rows'} with "${g.w}" (${listed(g.rows, 12)}):`, ...sums(g.rows).out]), ...says].join('\n')
}
const having = (used) => (used.length ? ` with ${used.map((u) => `"${u}"`).join(' and ')}` : '')
// "Office in April", where the rows of April are about something else.
const lacking = (s) => (s.away.length ? [`None of these rows has ${s.away.map((w) => `"${w}"`).join(' or ')}. Other rows of the list do.`] : [])
// Under which headings of the list the compared rows stand, where that are not all of them.
const under = (s) => (s.all.under?.length ? ` under ${s.all.under.slice(0, 3).map((u) => `"${u.slice(0, 60)}"`).join(' and ')}` : '')
const listed = (rows, n) => rows.slice(0, n).map(label).join('; ') + (rows.length > n ? `; and ${rows.length - n} more` : '')
// Which rows keep to the limits, counted and named.
function within(lines, want = '', ends, lists) {
  if (lines.length < 4 || lines.length > 6000 || !limits(want).list.length) return ''
  const s = select(lines, want, ends, lists)
  if (s?.lacks) return s.lacks
  if (!s || s.part) return ''
  if (s.none.length && s.used.length + s.none.length > 1) return `Checked by the app: no row has ${[...s.used, ...s.none].map((u) => `"${u}"`).join(' and ')} together.`
  if (!s.checks.length || s.checks.some((x) => !x.cols.length)) return ''
  const mark = having(s.used)
  const name = (l, k) => l.slice(0, 30).map((x) => `${new Set(l.map((y) => label(y.r))).size < l.length ? (cellsOf(x.r.text) || [clean(x.r.text)]).filter(Boolean).slice(0, 6).join(', ').slice(0, 100) : label(x.r)} (${k} = ${x.v}${beneath(s, x.r)})`).join('; ') + (l.length > 30 ? `; and ${l.length - 30} more` : '')
  // Which of them have the words of the request that others lack.
  const words = (hit) => (s.doubt && hit.length ? ` Count only those that are what the request asks for.${s.words.slice(0, 3).map((g) => { const some = hit.map((x) => x.r).filter((r) => g.hit.includes(r)); return some.length === hit.length ? '' : ` ${some.length || 'None'} of them ${some.length === 1 ? 'has' : 'have'} "${g.w}"${some.length ? ': ' + listed(some, 30) : ''}.` }).join('')}${lacking(s).map((l) => ' ' + l).join('')}` : '')
  if (s.sure) {
    const last = s.checks.at(-1), hit = last.cols[0].hit, of = s.checks[0].cols[0].of, has = `${hit.length === 1 ? 'has' : 'have'} ${s.checks.map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`).join(' and ')}${hit.length ? ': ' + name(hit, last.cols[0].k) : ''}.`
    return s.doubt ? `Counted by the app: ${hit.length} of ${of} rows${under(s)}${mark} ${has}${words(hit)}` : `Counted by the app: the number is ${hit.length}. Of ${of} rows${under(s)}${mark}, ${hit.length} ${has}`
  }
  if (s.checks.length > 1 || s.checks[0].cols.length > 3) return ''
  return `Counted by the app, for rows${under(s)}${mark}:\n` + s.checks[0].cols.map((x) => `- ${x.k} ${s.checks[0].c.by} ${s.checks[0].c.v}: ${x.hit.length} of ${x.of}${x.hit.length ? ': ' + name(x.hit, x.k) : ''}${words(x.hit)}`).join('\n')
}
// The heading over a row, where the list has several.
const beneath = (s, r) => (s.all.sections?.has(r) ? `, under "${s.all.sections.get(r).slice(0, 40)}"` : '')
// "54%" says little where the rows have two of them. The words in front of it tell which one it is: "Ranked win rate".
function before(rows, k) {
  const all = rows.map((r) => { const t = clean(r.text), m = [...t.matchAll(new RegExp(`(?:${NUM})\\s?${escape(k)}s?(?!\\p{L})`, 'giu'))]; return m.length > 1 ? (/[\p{L}\s/'-]*$/u.exec(t.slice(0, m[0].index))[0].match(/[\p{L}/'-]+/gu) || []).slice(-6) : null }).filter(Boolean)
  if (all.length < rows.length / 2) return ''
  let n = 0
  while (all.every((w) => n < w.length && w.at(-1 - n) === all[0].at(-1 - n))) n++
  return n ? all[0].slice(-n).join(' ') : ''
}
// The measure that a request wants the most of, and what else a column calls it.
const MEASURE = 'rating|rated|score|review|sold|selling|seller|price|cost|salary|pay|distance|duration|time|length|size|weight|height|speed|age|date|year|view|like|vote|comment|point|star|sale|win|loss|game|goal|kill|death|assist|download|click|visit|rate|level|temperature|population|capacity|power|battery|storage|memory|calorie|discount|profit|revenue|income|balance|rent|fee|fare'
const ASKED = new RegExp(`(?<!\\p{L})(?:best|worst|most|least|fewest|highest|lowest|greatest|biggest|smallest|largest|top)\\s+(?:(?:${MEASURE}|average|total|overall|user|customer|current|pick|ban|hit|success|market|monthly|annual|hourly)\\s+)*(${MEASURE})s?(?!\\p{L})(?!\\s+(?:${MEASURE})s?(?!\\p{L}))`, 'iu')
const ALIKE = { rent: 'price', fee: 'price', fare: 'price', rating: 'star|score|point', rated: 'rating|star|score|point|vote', score: 'point|pts?\\b|rating', star: 'rating', cost: 'price', pay: 'price|salary', salary: 'price|pay', wage: 'price|salary|pay', income: 'price', balance: 'price', revenue: 'price', money: 'price', spending: 'price', expense: 'price', budget: 'price', amount: 'price', profit: 'price|%', sale: 'sold|price', sold: 'sales?(?! price)', selling: 'sold|sales?(?! price)', seller: 'sold|sales?(?! price)', time: 'duration|hour|min', duration: 'hour|min|time', length: 'duration|distance|page|time', distance: 'k?m\\b|mile', mileage: 'k?m\\b|mile|distance', rate: '%', percentage: '%', share: '%', discount: '%|price', size: '[kmgt]?b\\b|m²|km²|sqm|sq|acre', area: 'm²|km²|sqm|sq|acre|size', weight: 'k?g\\b|lb', storage: '[kmgt]b\\b', memory: '[kmgt]b\\b', capacity: '[kmgt]b\\b|liter|l\\b', temperature: '°', battery: 'mah|hour|%', power: 'k?w\\b|hp', age: 'year|month|time|date', population: 'people|inhabitant|resident', people: 'population|inhabitant|person', person: 'people|population', game: 'match|play|gp\\b', match: 'game|gp\\b', win: 'w\\b|won', loss: 'l\\b|lost', point: 'pts?\\b|lp\\b|score', calorie: 'k?cals?\\b|energy', minute: 'mins?\\b|duration|time', hour: 'hrs?\\b|duration|time', kilometer: 'km\\b|distance|mileage', kilometre: 'km\\b|distance|mileage', mile: 'mi\\b|distance|mileage', gram: 'g\\b|weight', kilo: 'kg\\b|weight', date: 'day|when', year: 'date|released|built|founded', bedroom: 'beds?\\b|rooms?\\b|br\\b', bathroom: 'baths?\\b|ba\\b', seat: 'people|sleep|guest', guest: 'sleep|people|capacity', view: 'watch|play', inch: 'screen|display|diagonal|size', inche: 'screen|display|diagonal|size' }
const alike = (of) => new RegExp(`(?<!\\p{L})(?:${of.replace(/e$/, '')}|${ALIKE[of] || of})`, 'iu')
// What a column measures, by its name, its unit and its numbers.
const singular = (w) => w.replace(/(?<=\p{L}{2})s$/u, '')
// "88 stars today" beside "12,400 stars": since when such a number is counted.
const LATELY = /(?<=\d.*)\s(today|(?:this|last) (?:week|month|year|season))\.?$/iu, lately = (c) => spans(LATELY.exec(c.v)?.[1] || '')
const unitOf = (c) => singular(/\d\s*(\p{L}+)\.?$/u.exec(c.v.replace(LATELY, ''))?.[1].toLowerCase() || '')
// A number with this unit and no price. "$38K a year" is no time, and neither are "$88M".
const measured = (c, by) => c.n.is === 'number' && !PRICE.test(c.v) && (c.n.by === by || unitOf(c) in by)
const NAMED = { long: /(?<!\p{L})(?:duration|length|runtime|takes)(?!\p{L})/iu }
const IS = {
  price: (c) => (PRICE.test(c.v) && !/(?<!\p{L})(?:discount|before|saved?|savings?|rabatt|off)(?!\p{L})/iu.test(c.k)) || /(?<!\p{L})(?:price|cost|fare|fee|rent|salary|wage|preis|kosten|gehalt)s?(?!\p{L})/iu.test(c.k),
  when: (c) => c.n.is === 'date' || (c.n.is === 'time' && !c.n.long && !NAMED.long.test(c.k)) || IS.age(c),
  age: (c) => c.n.is === 'number' && !PRICE.test(c.v) && (c.ago || /(?<!\p{L})(?:ago|vor|old|alt)(?!\p{L})/iu.test(c.v) || /(?<!\p{L})(?:age|alter)(?!\p{L})/iu.test(c.k)),
  // "14 years" of a dog, where the request asks for the oldest one.
  aged: (c) => IS.when(c) || (measured(c, SAME.time) && (c.n.by === SAME.time || SAME.time[unitOf(c)] >= 86400)),
  long: (c) => !IS.age(c) && (c.n.long || c.n.unit === 'minutes' || measured(c, SAME.time) || NAMED.long.test(c.k)),
  far: (c) => measured(c, SAME.distance) || (c.n.is === 'number' && /(?<!\p{L})(?:distance|away)(?!\p{L})/iu.test(c.k)),
  heavy: (c) => measured(c, SAME.weight) || (c.n.is === 'number' && /weight/i.test(c.k)),
  warm: (c) => /°/.test(c.v),
  quick: (c) => /\d\s?(?:km\/h|kmh|kph|mph|m\/s|[kmg]bps|[kmg]bits?(?:\/s)?|fps)$/i.test(c.v) || /(?<!\p{L})speed(?!\p{L})/iu.test(c.k),
  // How large something is by its area, or else how large a file is.
  big: (c) => c.n.is === 'number' && (/(?:m²|(?<!\p{L})(?:sqm|sq\.? ?(?:ft|m|km|mi)|sqft|ft²|acres?|hectares?|ha))$/iu.test(c.v) || /(?<!\p{L})(?:size|area|größe|fläche)(?!\p{L})/iu.test(c.k)),
  data: (c) => measured(c, SAME.size),
  // "+2.4 %", or a column with a minus in some rows: how much something rose or fell.
  change: (c) => /%/.test(c.v) || /(?<!\p{L})(?:change|chg|gain|growth|\+\/-)(?!\p{L})/iu.test(c.k) || (c.list || []).some((x) => x.n < 0),
}
// Whether a word of the request means this column: by its name, by its unit, or as another word for the same.
const saying = (c) => [plain(c.k), unitOf(c), IS.price(c) && 'price', IS.long(c) && 'duration', IS.far(c) && 'distance', IS.heavy(c) && 'weight', IS.quick(c) && 'speed', IS.warm(c) && 'temperature'].filter(Boolean).join(' ')
const called = (c, w) => like(w).test(`${plain(c.k)} ${c.it || ''} ${unitOf(c)}`)
const fits = (c, w) => called(c, w) || (w in ALIKE && alike(w).test(saying(c)))
const fitsAny = (rows, w) => keysOf(rows).some((k) => { const c = column(rows, k); return c && fits(c, singular(w)) })
// Superlatives that name their measure themselves, and whether they mean its highest number.
const ALONE = [
  [/^(?:cheap(?:est|er)|inexpensive|affordable)$/, 'price', false], [/^(?:expensive|priciest|dearest|costliest)$/, 'price', true],
  [/^oldest$/, 'aged', false], [/^youngest$/, 'aged', true], [/^earliest$/, 'when', false], [/^(?:newest|latest|recent(?:ly)?)$/, 'when', true],
  [/^(?:nearest|closest)$/, 'far', false], [/^(?:farthest|furthest)$/, 'far', true], [/^lightest$/, 'heavy', false], [/^heaviest$/, 'heavy', true],
  [/^(?:hottest|warmest)$/, 'warm', true], [/^(?:coldest|coolest)$/, 'warm', false],
  // The fastest one has the highest speed, or else the shortest time.
  [/^(?:fastest|quickest)$/, 'quick', true, 'long'], [/^slowest$/, 'quick', false, 'long'],
]
const CHANGE = /(?<!\p{L})(?:(?:up|down) (?:the )?most|rose|risen|rises?|gain(?:s|ed|ers?)|losers?|grew|grown|grows?|fell|fallen|falls?|dropp?(?:s|ed)?|increased?|decreased?|changed|climbed|jumped|sank|soared|dipped)(?!\p{L})/iu
// What was spent stands in an account with a minus, and so does what a share lost. Then the most of it is the lowest number.
const OUT = /(?<!\p{L})(?:expens\w*|spen[dt]|spending|pa(?:id|ys?)|costs?|withdr\p{L}+|debits?|fell|fallen|falls?|dropp?(?:s|ed)?|decreased?|sank|dipped|lost|loss(?:es)?|losers?|down (?:the )?most)(?!\p{L})/iu
const EARNED = /(?<!\p{L})(?:pa(?:y|id|ying)|salar(?:y|ies)|wages?|earn\p{L}*|income|gehalt|gehälter|lohn|profits?|revenues?|sales)(?!\p{L})/iu
const sinks = (c, want) => c.list.some((x) => x.n < 0) && OUT.test(want)
// What something does the most or the least of: "costs the least", "played the most".
const VERBS = [[/^(?:costs?|costing|pays?|paid|spen[dt]s?|earn(?:s|ed)?|charge[sd]?|money)$/, IS.price], [/^play(?:s|ed)?$/, /game|match|play/i], [/^(?:wins?|won)$/, /^w(?:ins?|on)?$/i], [/^(?:loses?|lost)$/, /^(?:l|loss(?:es)?|lost)$/i], [/^weighs?$/, IS.heavy], [/^(?:takes?|lasts?)$/, IS.long], [/^(liked|viewed|downloaded|voted|shared|visited|starred|reviewed|commented)$/, null]]
const HALT = /^(?:of|in|on|for|from|with|without|has|have|had|is|are|was|were|did|does|do|per|and|or|but|to|at|by|that|which|who|so|this|last|than|the|an?|among|between|it|there|here|i|you|we|he|she|they|under|over|below|above|after|before|since|until|now|right|today)$/
// They say nothing about which column it is: "the highest number of games", "the best win rate".
const VAGUE = /^(?:average|total|overall|number|amount|count|chance|level|current|user|customer|monthly|annual|yearly|hourly|daily|possible|available)$/
// By which columns the request goes, and from which end. Nothing where that is not certain. The words that say so are marked, and what is left of the request decides whether the rows are all of the kind that is meant.
function aims(W, cols, s) {
  const { want } = s, out = [], marked = []
  const mark = (l) => { for (const x of l) if (x && !x.by) { x.by = 'goal'; marked.push(x) } }
  // The only one of these columns, or the only one of them whose name stands in the request.
  const when = spans(want.replace(ADDRESS, ' '), true), only = (test) => {
    let l = cols.filter(test)
    // "The most stars today" beside all the stars.
    if (l.length > 1 && l.some((c) => LATELY.test(c.v))) { const near = l.map((c) => timed(lately(c), when)); l = l.filter((_c, i) => near[i] === Math.max(...near)) }
    return nearest(l, want)
  }
  const does = (verb) => only(verb[1] instanceof RegExp ? (x) => verb[1].test(plain(x.k)) : verb[1])
  // The column that some of these words name, first by its own name and then by another one.
  const naming = (words) => {
    const l = words.filter((x) => !VAGUE.test(x.low) && !x.num)
    if (!l.length) return null
    for (const test of [called, fits]) {
      const all = only((c) => l.every((x) => test(c, singular(x.low))))
      if (all) return { c: all, words }
      // "The longest battery life", "the best win rate" over a share alone.
      const hit = l.filter((x) => cols.some((c) => test(c, singular(x.low)))), c = hit.length ? only((c) => hit.some((x) => test(c, singular(x.low)))) : null
      if (c) return { c, words: words.filter((x) => hit.includes(x) || VAGUE.test(x.low) || (x.low === 'win' && hit.some((y) => y.low === 'rate'))) }
    }
    return null
  }
  // "The most points", "the best win rate", "costs the least". phrase: the words behind the superlative, near: those before it.
  const most = (w, phrase, near, tail) => {
    const extent = /^(?:long|short)est$/.test(w), good = /^(?:best|worst|top)$/.test(w), large = /^(?:biggest|largest|smallest)$/.test(w), long = (x) => IS.long(x) || IS.far(x)
    // "The best 4 stars hotel" and "the best 2 bedroom flat" are of a kind, and "the top 5 ratings of all" are not.
    const sort = (x, i) => !!phrase[i - 1]?.num && !!phrase[i + 1] && !/(?<!^star)s$/.test(x.low)
    const words = phrase.filter((x, i) => !VAGUE.test(x.low) && !x.num && !sort(x, i)), one = phrase[0]?.low || '', kind = () => { const c = large ? only(IS.big) || only(IS.data) : extent ? only(long) || only((x) => /^(?:pages?|words?|seiten?)$/i.test(plain(x.k))) : good ? judged(cols, false, want) : null; return c && { c, words: [] } }
    // "The best rating" and "the top 3 by rating" go by the stars, and "the most ratings" by how many there are. "The most stars" is the best rating, too.
    const rates = (x) => JUDGED.test(x.low) && !APART.test(`${W[W.indexOf(x) - 1]?.low} ${x.low}`), judge = phrase.find((x, i) => rates(x) && !sort(x, i)) || (good && W.find((x, i) => !x.by && rates(x) && !W[i - 1]?.num)), many = !!judge && !/^s/.test(judge.low) && (/^(?:most|fewest|least)$/.test(w) || phrase.some((x) => /^(?:number|amount|count)$/.test(x.low))), rate = judge && judged(cols, many, want, judge.low.replace('rated', 'rating'))
    if (rate) return { c: rate, words: [judge, ...phrase.filter((x, i) => (JUDGED.test(x.low) && !sort(x, i)) || VAGUE.test(x.low) || called(rate, singular(x.low)))] }
    s.lacks = judge ? lacks(s, cols, many) : ''
    // How well something sells is not how good it is.
    if (/^(?:sold|selling|sellers?)$/.test(one)) { const c = only((x) => alike('sold').test(`${plain(x.k)} ${unitOf(x)}`)); return c && { c, words: [phrase[0]] } }
    if (judge) s.by = many ? tally : (c) => graded(c) || fits(c, 'rating')
    const own = VERBS.find(([re, x]) => x && re.test(one)), at = near.findLastIndex((x) => VERBS.some(([re]) => re.test(x.low))), after = tail.find((x) => VERBS.some(([re, y]) => y && re.test(x.low))), verb = at >= 0 ? near[at] : after, does2 = verb && VERBS.find(([re]) => re.test(verb.low))
    // "The most played champion", "the most money".
    if (own && !/^(?:costs?|charge)$/.test(one)) { const c = does(own); if (c && !(words.length > 1 && naming(words)?.c !== c && naming(words))) return { c, words: [phrase[0]] } }
    if (VERBS.at(-1)[0].test(one)) { const c = only((x) => called(x, one.replace(/e?d$/, "")) || called(x, one.replace(/d$/, ""))); return c && { c, words: [phrase[0]] } }
    if (does2?.[1] && /^(?:win|won|lose|lost)/.test(verb.low) && (!words.length || /^(?:games?|match(?:es)?)$/.test(words[0].low))) { const c = does(does2); return c && { c, words: [verb, ...words.slice(0, 1)] } }
    const said = naming(words)
    if (said) return s.by && (many ? graded : counts)(said.c) ? null : said
    // "The fewest kilometers" over "18,000 km".
    const by = words.length ? only((x) => !IS.age(x) && Object.values(SAME).some((l) => words.some((y) => singular(y.low) in l) && (x.n.by === l || unitOf(x) in l))) : null
    if (by) return { c: by, words: words.filter((y) => Object.values(SAME).some((l) => singular(y.low) in l)) }
    // "The top 5 by rating".
    const from = tail.findIndex((x) => x.low === 'by'), under = from >= 0 ? naming(tail.slice(from + 1, from + 4).filter((x) => !GRAMMAR.has(x.low))) : null
    if (under) return { ...under, words: [...under.words, tail[from]] }
    // The words behind it may be the thing itself: "the longest hike", "the best hotel". "Which has the biggest screen" asks for a column.
    if (extent || good || large) return words.length && /^(?:has|have|had|with)$/.test(near.at(-2)?.low || near.at(-1)?.low || '') ? null : kind()
    if (does2?.[1] && !words.length) { const c = does(does2); return c && { c, words: [verb] } }
    // "How many points does Moss have and who has the most?", "with whom is the win rate the best?"
    return words.length ? null : naming(near.filter((x) => x.low.length > 2 && !STOP.test(x.low) && !GRAMMAR.has(x.low)))
  }
  const fail = () => { for (const x of marked) x.by = ''; return [] }
  for (let i = 0; i < W.length; i++) {
    const x = W[i], w = x.low
    if (x.by || x.mark || !MOST.test(w)) continue
    const same = (y) => y && y.s === x.s && !y.mark, near = W.slice(Math.max(0, i - 9), i).filter(same), tail = W.slice(i + 1).filter((y) => y.s === x.s), next = same(W[i + 1]) ? W[i + 1] : null
    // "The least expensive" is the cheapest one.
    const pair = /^(?:most|least)$/.test(w), alone = ALONE.find(([re]) => re.test(pair ? next?.low || '' : w))
    let c = null, up = null, used = []
    if (alone) {
      up = alone[2] !== (w === 'least')
      if (pair) used.push(next)
      c = only(IS[alone[1]])
      if (!c && alone[3]) { c = only(IS[alone[3]]); up = !up }
      // What is six years old has the higher number and the lower year.
      if (c && /^(?:when|aged)$/.test(alone[1]) && c.n.is === 'number') up = !up
    } else if (/^(?:first|last)$/.test(w)) {
      // "Leaves first", "the last bus".
      up = w === 'last'
      c = only(IS.when)
      if (c?.n.is === 'number') up = !up
      c ||= only(IS.long)
    } else if (/^(?:most|highest|greatest|biggest|largest|maximum|max|top|longest|least|fewest|lowest|smallest|minimum|min|bottom|shortest|best|worst)$/.test(w)) {
      // "The highest chance of rain", "the least amount of sugar".
      const phrase = []
      for (const y of tail.slice(0, 7)) { if (y.mark || phrase.length > 4 || (HALT.test(y.low) && !(y.low === 'of' && VAGUE.test(phrase.at(-1)?.low || '')))) break; if (y.low !== 'of') phrase.push(y) }
      let to = most(w, phrase, near, tail)
      up = /^(?:most|highest|greatest|biggest|largest|maximum|max|top|longest|best)$/.test(w)
      // "In 2025", where the columns are the years.
      if (s.pivot && !(to && to.c.k !== s.pivot && to.words.length)) to = { c: cols.find((y) => y.k === s.pivot), words: to?.words || [] }
      if (to?.c) { c = to.c; used = to.words }
      // The best price is the lowest one, and the best pay is the highest.
      if (/^(?:best|worst)$/.test(w) && c && ((IS.price(c) && !EARNED.test([c.k, ...phrase.map((y) => y.low)].join(' '))) || IS.long(c) || IS.far(c))) up = !up
    }
    // "The most games last season": what "last" goes by is not here, and the other word still says what to compare.
    if (!c && /^(?:first|last)$/.test(w) && W.some((y) => !y.mark && MOST.test(y.low) && !/^(?:first|last)$/.test(y.low))) continue
    if (!c) return fail()
    mark([x, ...used])
    if (!out.some((y) => y.k === c.k && y.up === up)) out.push({ k: c.k, up, when: IS.when(c) || IS.aged(c) })
  }
  return out.length < 3 ? out : fail()
}
// "3 hours ago", "vor 3 Stunden": such a time says how old something is.
const past = (has) => has.filter(([r, v]) => /\d.*\s(?:ago|old)$|^vor\s/iu.test(v) || (/(?:ago|old)(?!\p{L})|(?<!\p{L})vor\s/iu.test(r.text) && new RegExp(`${escape(v)}\\s+(?:ago|old)(?!\\p{L})|(?<!\\p{L})vor\\s+${escape(v)}`, 'iu').test(clean(r.text)))).length > has.length / 2
// What both ends of a column are called.
const endsOf = (k, v, n, ago) => (ago ? ['newest', 'oldest'] : n.long || n.unit === 'minutes' || (NAMED.long.test(k) && !PRICE.test(v)) ? ['shortest', 'longest'] : n.is === 'number' ? ['lowest', 'highest'] : ['earliest', 'latest'])
const flat = (r) => clean(r.text).replace(/\s*\|\s*/g, ' | ').replace(/^[\s|]+|[\s|]+$/g, '')
// Who asks for the best rated one does not mind that some have no rating.
const RATED = /(?<!\p{L})(?:best|worst|top|rat(?:ed|ings?)|scores?|stars?|reviews?|votes?|popular)(?!\p{L})/iu
// The columns with numbers or times. order[0] has their rows from the lowest one on, order[1] from the highest one on.
function measures(s, want) {
  const { rows } = s, cols = [], told = new Set(), priced = going(s), value = (r, k) => r.v.find(([x]) => x === k)
  // The columns that the request names come first.
  const asked = (k) => (k.match(/\p{L}{3,}/gu) || []).some((w) => new RegExp(`(?<!\\p{L})${escape(w.replace(/s$/i, ''))}s?(?!\\p{L})`, 'iu').test(want)), keys = [...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].sort((a, b) => asked(b) - asked(a))
  // A metascore that some films do not have counts as well where the request names it.
  const some = [...priced, ...(RATED.test(want) ? gapped(s.all).map((c) => c.k) : []), ...keys.filter((k) => { const c = asked(k) && !GRAMMAR.has(k) && !MOST.test(k) && column(s.all, k, 0.2); return c && !graded(c) && !tally(c) })]
  for (const k of keys) {
    const has = rows.map((r) => [r, value(r, k)?.[1]]).filter(([, v]) => v), open = due(rows, k), gaps = has.length < open * 0.8, less = gaps || open < rows.length
    // Of several prices the one that the request names counts, even if only one row has it.
    if (priced.length && !priced.includes(k) && has.some(([, v]) => PRICE.test(v))) continue
    const few = priced.includes(k) && has.length === 1 ? 1 : 2
    if (has.length < few || (gaps && !some.includes(k))) continue
    const n = numbers(has.map(([, v]) => v), k, () => valuesOf(s.all, k))
    if (!n || new Set([...n.n, ...(n.top || [])]).size < few) continue
    // A running number and that of an order are no values.
    if (COUNTER.test(k) || CODE.test(k)) continue
    const list = has.map(([r, v], i) => ({ r, v, n: n.n[i], top: (n.top || n.n)[i] }))
    // Where a list goes on elsewhere, only the end is sure from which it is sorted.
    let low = true, high = true
    if (s.part) {
      const row = numbers(s.all.map((r) => value(r, k)?.[1] || ''))?.n || []
      // Two or three different values also stand in order by chance.
      const sorted = row.length > 4 && new Set(row).size > 3
      low = sorted && row.every((x, i) => !i || x >= row[i - 1])
      high = sorted && row.every((x, i) => !i || x <= row[i - 1])
    }
    // A row that says something else in this place, such as "on request" or "yesterday", is not in the comparison. The names of the columns can stand in the list once more.
    const at = value(has[0][0], k)[2], odd = at ? rows.filter((r) => !told.has(r) && !value(r, k) && /[\p{L}\p{N}]/u.test(cellsOf(r.text)?.[at - 1] || '') && !rows.some((x) => x !== r && x.text === r.text) && (keys.length < 2 || r.v.length * 2 >= keys.length || (cellsOf(r.text) || []).some((c) => INSTEAD.test(c.trim())))) : []
    for (const r of odd) told.add(r)
    const miss = !less && !odd.length ? '' : less || odd.length > 3 ? ` (${less ? rows.length - has.length : odd.length} rows without such a number are not compared)` : ` (not compared, no such number there: ${odd.map((r) => flat(r).slice(0, 80)).join('; ')})`
    const words = plain(k) === k ? before(has.map(([r]) => r), k) : '', ago = n.is === 'number' && past(has), late = LATELY.exec(has[0][1])?.[0] || '', one = unitOf({ v: has[0][1] })
    cols.push({ k, at, ago, it: words ? `${k} (${words})` : /^column \d/.test(k) && has.every(([, v]) => PRICE.test(v)) ? `price in ${k}` : /^column \d/.test(k) && one && has.every(([, v]) => unitOf({ v }) === one) ? `${one}${late} in ${k}` : k, v: has[0][1], n, list, miss, w: endsOf(k, has[0][1], n, ago), order: [low && [...list].sort((a, b) => a.n - b.n), high && [...list].sort((a, b) => b.top - a.top)] })
  }
  return cols
}
// "The three cheapest", "the top 5".
const MANY_OF = new RegExp(`(?<!\\p{L})(?:(\\d{1,2}|${COUNT})\\s+(?=(?:${MOST.source.slice(2, -2)})(?!\\p{L}))|(?:top|first|last|bottom)\\s+(\\d{1,2}|${COUNT})(?!\\p{L}|\\d))`, 'iu')
function howMany(want) {
  const m = MANY_OF.exec(want), n = m ? (m[1] || m[2]).toLowerCase() : 1
  return Math.min(10, Number(COUNTS[n] || n) || 1)
}
// The button of a row: "Add to cart".
function buttonOf(lines, r) {
  for (let i = r.i + 1; i <= Math.min(Math.max(r.to, r.i + 1), lines.length - 1); i++) { const m = /^\[(\d+)\] button "([^"]*)"/.exec(lines[i]); if (m) return ` (its button: [${m[1]}] "${m[2]}")` }
  return ''
}
// "The first order in the list" is a place, and no date.
const PLACE = /(?<!\p{L})(?:first|last|top|bottom)\s+(?:\p{L}+\s+){0,2}(?:in|on|of|from)\s+(?:the|this|that|my)\s+(?:list|page|table|results?|menu|screen)(?!\p{L})/iu
// A price far from the others may be that of something else, such as pegs among tents.
const far = ({ c, up }) => {
  const l = c.list.map((x) => x.n).filter((n) => n > 0).sort((a, b) => a - b), mid = l[Math.floor(l.length / 2)]
  return IS.price(c) && c.n.is === 'number' && c.list.length > 3 && !c.list.some((x) => x.n < 0) && l.length > 3 && (up ? l.at(-1) > 5 * mid : l[0] < mid / 4)
}
// Whether an order by price can be meant. "Under $50" and "costs less than $50" only set a limit.
function pricey(want) {
  const { list, rest } = limits(want)
  return MONEY.test(list.some((c) => c.val.money) ? rest.replace(/(?<!\p{L})(?:costs?|costing|priced|(?:at|with|has|have|having)\s+a\s+price(?:\s+of)?)(?!\p{L})/giu, ' ') : want)
}
// The rows at both ends of a list. Where somebody has to decide which of them are meant, the app only puts them in order.
function ranked(lines, ask = '', ends = [], lists) {
  const want = plainer(ask)
  // "At least 8" and "last week" ask for no order.
  if (!MOST.test(want) || lines.length < 4 || lines.length > 6000 || !MOST.test(times(limits(want).rest).rest)) return ''
  if (PLACE.test(want) && !MOST.test(want.replace(PLACE, ' '))) return ''
  const s = select(lines, want, ends, lists)
  // On a later page, neither the first nor the last of the whole list is known.
  if (!s || s.rows.length < 2 || (s.part && ends?.some((e) => e.late))) return ''
  if (s.lacks) return s.lacks
  const cols = measures(s, want).filter((c) => !s.by || !(s.by === tally ? graded : counts)(c)), goals = s.goals.map((g) => ({ ...g, c: cols.find((c) => c.k === g.k) })).filter((g) => g.c).map((g) => ({ ...g, up: g.up !== sinks(g.c, want) })), added = s.part || !s.sure || goals.length !== 1 ? '' : grouped(s, want, goals[0].c, { up: goals[0].up, dates: cols.filter((c) => c.n.is === 'date'), out: OUT.test(want), over: under(s) + having(s.used), where: (r) => beneath(s, r) })
  if (added) return added
  // The rating is asked for, and the price is no answer to that. A column without a name may be the one.
  if (s.by && !cols.some((c) => s.by(c) || /^column \d/.test(c.k))) return ''
  // Of a list that goes on, only the order that the site gave it tells anything. Where the request goes by another column, that is nothing.
  if (s.part && (goals.length ? goals.some((g) => !g.c.order[+g.up]) : cols.some((c) => !c.order.some(Boolean)))) return ''
  // "2,631 stars today", where the request does not speak of today.
  const when = spans(want.replace(ADDRESS, ' '), true)
  if (goals.some((g) => timed(spans(g.c.k), when) < 0 || timed(lately(g.c), when) < 0)) { s.doubt = true; s.fits = false }
  // What the app could not place does not leave the choice to it.
  if (!s.sure || goals.length < s.goals.length || goals.some(far) || s.nth) s.doubt = true
  const many = howMany(want), out = [], said = []
  // The columns that the request goes by come first, since only a few are shown.
  cols.sort((a, b) => goals.some((g) => g.c === b) - goals.some((g) => g.c === a))
  // The first rows of an order and those behind them with the same number.
  const first = (list, high) => {
    const n = (x) => (high ? x.top : x.n), last = list && n(list[Math.min(many, list.length) - 1]), same = list ? list.filter((x, i) => i < many || n(x) === last) : []
    return same.length > 12 ? '' : same.map(({ r, v }) => `${v}: ${flat(r).slice(0, 110)}${buttonOf(lines, r)}`).join('; ')
  }
  for (const c of cols) {
    const lo = first(c.order[0]), hi = first(c.order[1], true)
    if (lo) out.push(`- ${c.it}, ${c.w[0]}: ${lo}${c.miss}`)
    if (hi) out.push(`- ${c.it}, ${c.w[1]}: ${hi}${lo ? '' : c.miss}`)
    if (lo || hi) said.push(`${c.k} ${c.v}`)
    if (out.length >= 8) break
  }
  if (!out.length) return ''
  // "The best rating", where no column says that it is one: then these numbers may be about something else.
  const of = ASKED.exec(want)?.[1].toLowerCase() || (APART.test(want) ? 'rating' : ''), goes = (k) => alike(of).test(k), money = pricey(want)
  const named = of ? cols.filter((c) => goes(`${c.k} ${c.v}`)) : []
  const priced = said.some((k) => /price|cost|fare|fee|salary|amount|preis|kosten/i.test(k) || PRICE.test(k)), bare = said.filter((k) => /^column \d/.test(k))
  const meant = goals.length > 0 || ((!money || priced) && (!of || said.some(goes)))
  // Without it, only a column that has no name can be the one that is meant. Of two such columns, nobody knows which one, unless one with a name is what is asked for.
  if (!meant && !bare.length) return ''
  const clear = new Set(bare.map((k) => k.split(' ')[1])).size < 2 || (money && priced) || (!!of && said.some((k) => !bare.includes(k) && goes(k)))
  const over = `over ${s.part ? 'the ' : ''}${s.rows.length} rows${s.column ? ` (column "${s.column}")` : ''}${under(s)}${having([...s.used, ...s.checks.filter((x) => x.cols.length === 1).map((x) => `${x.cols[0].k} ${x.c.by} ${x.c.v}`)])}${s.part ? ' that are shown' : ''}${s.all.sum ? `${s.part ? ',' : ''} without "${s.all.sum.name}", which ${s.all.sum.sure ? 'stands for all of them together' : 'looks like the sum of the others (if it is none, it is the highest)'}` : ''}`, more = s.part ? '. The list goes on, but it is sorted by this' : ''
  if (s.doubt) return sorted(lines, s, goals.length ? goals.map((g) => [g.c, +g.up]) : guesses(want, named.length ? named : cols, s), over, { known: goals.length > 0, many, more, sure: s.fits && (goals.length > 0 || (meant && clear)) })
  return `Compared by the app ${over}${more}. ${s.fits && meant && clear ? 'Use' : 'If the request is about one of these, use'} this instead of judging by eye:\n${out.join('\n')}`
}
const LATE = /^(?:last|latest|newest|youngest)$/i, EARLY = /^(?:first|earliest|oldest)$/i
// The columns that can be meant, where none of them is certain, each with the end or the ends to begin with.
function guesses(want, cols, { rows, left }) {
  // "The most" and "the lowest" say which end that is. "The best" and "the fastest" do not, and neither does a list with a minus: there, the biggest expense is the lowest number.
  // "Last" in "the last 24 hours" is no end of a list.
  const words = times(want).rest.replace(/(?<!\p{L})(?:(most)|(least)) (?:expensive|costly|pric(?:e)?y)(?!\p{L})/giu, (_m, up) => (up ? 'highest' : 'lowest')).match(new RegExp(MOST.source, 'gi')) || [], high = +words.every((w) => /^(?:most|highest|greatest|biggest|largest|max(?:imum)?|top|longest|best|heaviest|strongest|hottest|warmest|tallest|priciest|dearest|costliest)$/i.test(w))
  const certain = high ? !words.some((w) => /^(?:top|best)$/i.test(w)) : words.every((w) => /^(?:least|lowest|fewest|smallest|min(?:imum)?|shortest)$/i.test(w))
  // "Which stock fell the most?" goes by a change, "the biggest expense" by money, and a date only counts where the request has a word for it.
  const money = pricey(want), prices = money ? cols.filter(IS.price) : [], timely = /(?<!\p{L})(?:new\w*|old\w*|young\w*|earl\w+|late\w*|recent\w*|first|last|when|dates?|days?|times?|long\w*|short\w*|soon\w*|ago)(?!\p{L})/iu.test(want), others = cols.filter((c) => timely || !IS.when(c))
  const moved = CHANGE.test(want) || /(?<!\p{L})los(?:t|es?|ing)(?!\p{L})/iu.test(want) ? cols.filter(IS.change) : []
  // "Which coin has the biggest market cap?", "which one rose the most?" and "who came last?", where no column is about that: only one without a name can be it.
  const other = !money && ((CHANGE.test(want) && !moved.length) || (words.length > 0 && words.every((w) => LATE.test(w) || EARLY.test(w)) && !cols.some(IS.aged)) || [...want.matchAll(new RegExp(`(?<!\\p{L})(?:has|have|had|with|got)\\s+(?:the\\s+)?(?:${MOST.source.slice(2, -2)})\\s+(\\p{L}+)`, 'giu'))].some((m) => left.includes(m[1])))
  // "The warmest day" goes by "High" or by "Low", and not by the chance of rain.
  const alone = words.length === 1 && ALONE.find(([re]) => re.test(words[0].toLowerCase())), kind = alone && /^(?:far|heavy|warm|quick)$/.test(alone[1]) ? cols.filter((c) => IS[alone[1]](c) || (alone[3] && IS[alone[3]](c))) : []
  if (kind.length) return kind.slice(0, 3).map((c) => [c, +(IS[alone[1]](c) === alone[2])])
  // "My longest run" goes by its way or by its time, and not by its day.
  const lengths = words.some((w) => /^(?:long|short)est$/i.test(w)) ? cols.filter((c) => IS.long(c) || IS.far(c)) : []
  // "In the last 24 hours" is about the column "24h", and not about "7d" or the price.
  const when = spans(want.replace(ADDRESS, ' '), true), fits = (c) => timed(spans(c.k, true), when) > 0, near = moved.filter(fits)
  if (others.some(fits)) others.sort((a, b) => fits(b) - fits(a))
  const able = near.length ? near : moved.length ? moved : prices.length ? prices : other ? others.filter((c) => /(?:^| in )column \d/.test(c.k) && !IS.price(c)) : lengths.length ? lengths : others.length ? others : cols
  return able.slice(0, 3).flatMap((c) => {
    // The newest one has the latest day and the lowest age, and who works here the longest came on the earliest day.
    const minus = c.list.some((x) => x.n < 0), age = +(c.n.is === 'number'), late = words.some((w) => LATE.test(w)), early = words.some((w) => EARLY.test(w))
    const from = IS.aged(c) && late !== early ? +late ^ age : sinks(c, want) || (IS.when(c) && !age && words.some((w) => /^(?:long|short)est$/i.test(w))) ? 1 - high : IS.price(c) && words.some((w) => /^best$/i.test(w)) && !EARNED.test(`${c.k} ${want}`) ? 0 : high
    return [from, 1 - from].filter((up) => up === from || !c.order[from] || (rows.length > 8 && (minus || !certain))).map((up) => [c, up])
  })
}
// The rows in the order that the request goes by, for somebody who sees which of them are meant. ways: the columns, each with the end to begin with.
function sorted(lines, s, ways, over, { known, many, more, sure }) {
  const { rows } = s, heads = s.all.heads || [], lists = ways.filter(([c, up]) => c.order[up])
  if (!lists.length) return ''
  // As many rows as it takes to have the right one among them, and all of them where only one or two more are left.
  const some = known ? (ways.length < 2 ? 8 : 5) : Math.min(5, Math.max(2, Math.floor(15 / ways.length))), n = rows.length > some + (known ? 2 : 1) ? Math.max(some, known ? Math.min(many + 3, 13) : 0) : rows.length
  // What every row says ("You must be signed in to star a repository") tells none apart.
  const parts = (r) => cellsOf(r.text) || r.text.split(', ').map(clean), common = new Set(rows.length > 3 ? parts(rows[0]).filter((x) => x.length > 20 && rows.every((r) => parts(r).includes(x))) : [])
  // One row: its value first, and the others behind its name. "Yes", "no" and a bare number say nothing without the name of their column, and in the short form a bare number has no place:
  // in "142: Mango sorbet | 45" a small model takes the 45 minutes for the calories.
  const PURE = /^[-+]?\d[\d.,'\s]*$/
  const line = ({ r, v }, k, max = 110) => {
    const cells = cellsOf(r.text), all = parts(r).map((x, i) => [x, i]).filter(([x]) => x && !common.has(x))
    // The value is not said a second time.
    const own = clean(v), bones = (x) => x.replace(/^[▼▾↓⬇🔻🔽]\uFE0F?\s*/u, '-').replace(/^(?:from|only|now|just|ab|nur|jetzt)\s+|^\+|\s/gi, ''), same = all.findLastIndex(([x]) => bones(x) === bones(own)), name = (i) => (cells && heads[i] && !/^column \d/.test(heads[i]) ? heads[i] : '')
    const others = all.filter((_x, i) => i !== same || all.length < 2), words = others.filter(([x]) => !PURE.test(x)), text = (max < 110 && words.length ? words : others).map(([x, i]) => (name(i) && x !== own ? (YES.test(x) || NO.test(x) ? `${name(i)}: ${x}` : PURE.test(x) ? `${name(i)} ${x}` : x) : x)).join(cells ? ' | ' : ', ').replace(/^#+ /, '')
    const bare = all.length < 2 ? clean(text.replace(own, ' ')) : ''
    return `${max > 109 && PURE.test(own) && heads.includes(k) ? k + ' ' : ''}${v}: ${(/\p{L}{2}/u.test(bare) ? bare : text).slice(0, max)}${beneath(s, r)}`
  }
  const texts = lists.map(([c, up]) => {
    // The right one can stand far behind, where only a few rows are of the kind that is asked for. So the others follow in their order, only shorter.
    const l = c.order[up], rest = known ? l.slice(n, Math.max(n, Math.floor(60 / ways.length))) : [], some = s.words.slice(0, 3).map((g) => {
      const has = l.map((x, i) => [i + 1, x]).filter(([, x]) => g.hit.includes(x.r))
      // The title says it of all rows: then the names that have the word are no better than the others.
      if (n >= l.length || !has.length || (g.titled && has[0][0] <= n)) return ''
      return `${has.length === 1 ? 'Only one row has' : 'The first ones with'} "${g.w}": ${has.slice(0, 8).map(([i, x]) => `${i}. ${line(x, c.k, 80)}${i > n ? buttonOf(lines, x.r) : ''}`).join('; ')}`
    })
    return [ways.length > 1 ? `By ${c.it}, ${c.w[up]} first:` : '', ...l.slice(0, n).map((x, i) => `${i + 1}. ${line(x, c.k)}${buttonOf(lines, x.r)}`), rest.map((x, i) => `${n + i + 1}. ${line(x, c.k, 60)}`).join('; ') + (rest.length && l.length > n + rest.length ? `; and ${l.length - n - rest.length} more` : ''), ...some, c.miss.trim().replace(/^\(n/, '(N')].filter(Boolean).join('\n')
  })
  return `Sorted by the app ${over}${ways.length > 1 ? '' : `, by ${ways[0][0].it}, ${ways[0][0].w[ways[0][1]]} first`}${more}. ${sure ? 'Use' : 'If the request is about these rows, use'} this instead of judging by eye, and ${!known || s.nth === 'next' ? 'look only at those that are' : many > 1 && !s.nth ? `take the first ${many} that are` : `take the ${s.nth.replace(/-$/, '') || 'first'} one that is`} what the request asks for:\n${[...texts, ...lacking(s)].join('\n')}`
}
// What the app can compare, count and add up in a text by itself.
const compares = (ask) => MOST.test(ask) || SUM.test(ask) || limits(ask).list.length > 0, seeks = (ask) => compares(ask) || /\b(?:how many|count)\b/i.test(ask)
// "And the blue ones?" and "In blue?" are the question before them, now about others. "And which ones are blue?" and "And open the blue one" want something of their own.
const OTHERS = new RegExp(`^\\W*(?:(?:(?:and|or|but)\\s+)?(?:what|how) about\\s|(?:and|or|but)\\s|(?=(?:(?:only|just)\\s+)?(?:(?:the|in)\\s+)?[\\p{L}-]+(?:\\s+(?:and|or)\\s+[\\p{L}-]+)?(?:\\s+ones?)?\\W*$))(?!${COMMANDS.source.slice(1, -1)}\\s+(?!ones?(?!\\p{L})))(?!.*(?<!\\p{L})(?:wh(?:ich|at|o|ose|ere|en|y)|how|do|does|did|is|are|was|were|can|could|will|would|should|has|have|had|of|show|list|names?)(?!\\p{L}))`, 'iu')
// "What about June?" means "in June".
const BARE = new RegExp(`^(\\W*(?:(?:and|or|but)\\s+)?(?:(?:what|how) about\\s+)?)(?=${MON}(?!\\p{L}))`, 'iu')
const others = (ask) => (ask.length < 60 && OTHERS.test(ask) && !seeks(ask) ? ask.replace(BARE, '$1in ') : '')
// "And the most expensive one?" after "the cheapest red lantern" still means the red ones. earlier: the requests before this one about the same list, the latest first. The words of theirs that
// only some rows have go with the new request, unless it has such words itself or speaks of all. besides: the same over all rows in one line, for a question that does not mean the red ones any more.
const ENTIRE = /(?<!\p{L})(?:overall|(?<=how many.*)(?:in total|altogether)|whole|entire|complete|(?:of|from|among|across) (?:all|everything)|all (?:of )?(?:the|them|its|these|those))(?!\p{L})/iu
function carried(lines, said, before, ends, lists, known) {
  const short = others(said), want = short || said
  // Each request is looked up only once. Those before the last one need no more than their words.
  const found = known || new Map(), pick = (q) => { if (!found.has(q)) found.set(q, select(lines, q, ends, lists)); return found.get(q) }
  // The same over more rows than those of the answer, in a few words. than: the rows that the answer is about.
  const wider = (s, want, than) => {
    if (known || s.lacks) return ''
    const g = s.goals.length === 1 && s.goals[0], c = !s.part && s.rows.length > 1 && g && measures(s, want).find((x) => x.k === g.k), up = c ? +(g.up !== sinks(c, want)) : 0, order = c && c.order[up]
    const top = order ? order.slice(0, s.nth ? 3 : howMany(want)) : [], same = top.length ? order.slice(top.length).filter((x) => x.n === top.at(-1).n).length : 0
    const first = order && !than.some((r) => r.i === order[0].r.i) && `${c.it}, ${c.w[up]}: ${top.map(({ r, v }) => `${v}: ${flat(r).slice(0, 110)}`).join('; ')}${same ? `; and ${same} more with ${top.at(-1).v}` : ''}`
    return [first, within(lines, want, ends, lists).replace(/^Counted by the app: |(?<=\bha(?:s|ve)\b.*?): .*/gs, ''), totals(lines, want, ends, lists).replace(/^.*?:\n/, '').slice(0, 500)].filter(Boolean).join('\n')
  }
  // Each of them may go on with the one before it as well.
  const [now, ...rest] = before || [], earlier = now ? [carried(lines, now, rest, ends, lists, found)?.want || now, ...rest] : []
  const s = now && lines.length <= 6000 && !ENTIRE.test(want) && pick(want)
  if (!s || s.none.length) return null
  if (s.used.length) return short ? again(s, earlier.find(seeks), pick, wider) : null
  if (s.words.length) return null
  const some = (w) => { const re = like(w), n = s.all.filter((r) => re.test(clean(r.text))).length; return n > 0 && n < s.all.length }
  for (const one of earlier) {
    const o = pick(one)
    // What was asked about a single row says nothing about the others. "And over $50?" takes the place of "under $50".
    if (!o || (s.checks.length ? o.from : o.rows).length < 3) continue
    const bounds = s.checks.length ? [] : o.checks.map((x) => `${x.c.by} ${x.c.v}`), less = [...o.used, ...bounds]
    const words = [...[...o.used, ...o.words.map((x) => x.w)].map((w) => new RegExp(`(?<!\\p{L})(?:in|on|at|during|from|for|by)\\s+${escape(w)}(?!\\p{L})`, 'iu').exec(one)?.[0] || w.replace(/" (?:and "|(?=or "))/g, ' ').replace(/ or "/g, ' or ')), ...(one.match(NOT) || []).filter((x) => topics(x).some(some)), bounds.join(' and ')].filter(Boolean)
    if (!words.length) continue
    const about = less.map((w) => `"${w}"`).join(' and '), more = `${want.replace(/[\s.?!]+$/, '')}, ${words.join(' ')}`, t = pick(more), had = new Set((s.checks.length ? o.from : o.rows).map((r) => r.i))
    // Where the app does not find these rows again, the model has to know at least.
    if (less.length && !t?.rows.every((r) => had.has(r.i))) return { want, besides: `This was over all ${s.from.length} rows, and the question before it was only about ${about}.` }
    const all = less.length ? wider(s, want, o.rows) : ''
    return { want: more, besides: all ? `If the question is about the whole list and not only about ${about}, over ${s.from.length} rows: ${all}` : '' }
  }
  return null
}
// "And the blue ones?" asks the same as before about others: blue takes the place of red, which stands in the same column or never beside it. "Tent" stays.
function again(s, one, pick, wider) {
  const o = one && pick(one), each = (l) => l.flatMap((w) => w.split(/" (?:and|or) "/)), now = each(s.used)
  if (!o) return null
  const cells = s.all.map((r) => (cellsOf(r.text) || r.text.split(', ')).map(clean))
  // The column in which most rows have a word.
  const place = (w) => { const re = like(w), n = new Map(); for (const l of cells) { const i = l.findIndex((c) => re.test(c)); if (i >= 0) n.set(i, (n.get(i) || 0) + 1) } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] }
  // "April" stands in no cell where that says 2026-04-12, and stays as well, unless the new word is such a one.
  const at = now.map(place), gone = each(o.used).filter((w) => { const i = place(w), re = like(w); return at.includes(i) || (i >= 0 && !s.rows.some((r) => re.test(clean(r.text)))) })
  // A single row with that word is a thing by its name: "And the Oslo 3?"
  if (s.rows.length < 2 && at.some((i) => i >= 0)) return null
  const asks = (less) => `${s.want.replace(/^\W*(?:(?:and|or|but|what about|how about|only|just)\s+)?|[\s.?!]+$/giu, '')}, ${less.reduce((q, w) => q.replace(new RegExp(`(?:(?<!\\p{L})(?:or|and)\\s+)?(?<!\\p{L})${escape(w)}(?!\\p{L})`, 'giu'), ' '), one)}`.replace(/\s+/g, ' ')
  // Without its new words, the answer would be about something else.
  const all = asks(gone), t = pick(all)
  if (!t || !s.used.every((w) => t.used.includes(w))) return null
  // "And the tents?" after "the cheapest red lamp" may mean all tents, or only the red ones.
  const kept = each(o.used).filter((w) => !gone.includes(w)), any = asks(each(o.used)), u = kept.length && pick(any), said = u && u.rows.length > t.rows.length ? wider(u, any, t.rows) : ''
  return { want: all, besides: said ? `If the question is about all with ${s.used.map((w) => `"${w}"`).join(' and ')} and not only about ${kept.map((w) => `"${w}"`).join(' and ')}, over ${u.from.length} rows: ${said}` : '' }
}
module.exports = { SUM, topics, totals, within, limits, ranked, carried, compares, seeks, others, below, together, MOST, day, numbers, gatherRows }
