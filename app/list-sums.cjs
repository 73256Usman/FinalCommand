'use strict'
// What the rows of a list add up to, written in the way in which the page writes its numbers.
const { MONTHS, NUM, SIGN, PRICE, PER, plain, clean, cellsOf, numbers } = require('./list-values.cjs')
const { like } = require('./list-request.cjs')
const { label, beside, usable } = require('./list-rows.cjs')
// How many digits behind the point the numbers have. "$88.20" has two, though as a number it is 88.2, and so has "$20.00".
const places = (n, v) => { const own = Math.min(4, Math.max(...n.map((x) => (String(x).split('.')[1] || '').length))); return Math.max(own, ...v.map((x) => /\d[.,](\d{1,2})(?!\d|[.,]\d|\s?[kmbt](?!\p{L}))/iu.exec(x)?.[1].length || 0)) }
const round = (x, d) => (Math.round((x + Math.sign(x) * 1e-9) * 10 ** d) / 10 ** d).toFixed(d)
const SHAPE = new RegExp(`(?:(?:${SIGN})\\s?)?(?:${NUM})(?:\\s?(?:${SIGN}|[%°][CF]?|(?!(?:an?|per|pro|or|and|each|plus|ago|left|incl|excl)(?!\\p{L}))\\p{L}[\\p{L}²³]*))?`, 'iu')
// Writes a number as the column does: "$1,131.75" under "-$950.00", "1.131,75 €" under "950,00 €", "9.18M" under "3.4M". list: the texts of the column, c: its numbers.
function writer(list, c) {
  const two = (x) => String(x).padStart(2, '0'), sign = (x) => (x < 0 ? '-' : '')
  if (c.unit === 'minutes') return (x) => { const m = Math.round(Math.abs(x)); return sign(x) + (m > 59 ? `${Math.floor(m / 60)}h ${m % 60}m (${m} minutes)` : `${m} minutes`) }
  if (c.is === 'time') { const three = list.some((v) => /^\d+:\d{2}:\d{2}/.test(v)); return (x) => { const s = Math.round(x), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return three ? `${h}:${two(m)}:${two(s % 60)}` : `${h}:${two(m)}` } }
  const shape = list.map((v) => SHAPE.exec(v.replace(/^\s*[-−–+(]\s*/, ''))?.[0] || v), comma = list.some((v) => /\d,\d{1,2}(?!\d)/.test(v)) && !list.some((v) => /\.\d{1,2}(?!\d)/.test(v))
  const group = list.some((v) => /\d['’]\d{3}/.test(v)) ? "'" : comma ? '.' : list.some((v) => PRICE.test(v) || /\d,\d{3}/.test(v)) ? ',' : ''
  return (x, digits) => {
    // Of "$1.2B" and "$880M" the larger one that still fits, and of "900 g" and "1.9 kg" as well.
    const at = c.power ? c.power.reduce((a, p, i) => (p <= Math.abs(x) && (a < 0 || p > c.power[a]) ? i : a), -1) : 0, by = c.power ? c.power[Math.max(at, 0)] : 1
    const t = c.power ? String(+round(Math.abs(x) / by, 3)) : round(Math.abs(x), digits), [whole, rest] = t.split('.')
    return sign(+t && x) + shape[Math.max(at, 0)].replace(new RegExp(NUM), () => (group ? whole.replace(/\B(?=(?:\d{3})+(?!\d))/g, group) : whole) + (rest ? (comma ? ',' : '.') + rest : ''))
  }
}
// A number of an order or of a year is none to add up.
const NOSUM = /^(?:#|id|rank|row|pos(?:ition)?|place|year|jahr|phone|zip|post\w*|line|column 1|(?:(?:order|invoice|ticket|ref(?:erence)?|code|sku|article|artikel|isbn|ean|customer|account|card|room|flight|train|gate|seat|page|chapter|season|episode|version|no|nr)\.?)(?:\s?(?:no\.?|nr\.?|number|nummer|id|#))?)$/i
// "Price each" beside a quantity has to be taken as often as that.
const EACH = /(?<!\p{L})(?:each|unit|per (?:unit|piece|item|night|hour|day|person)|single|einzel\p{L}*|stück\p{L}*)(?!\p{L})/iu, OFTEN = /^(?:qty\.?|quantity|count|pieces|pcs\.?|units|nights|hours|copies|anzahl|menge|stück)$/iu
const valueOf = (r, k) => r.v.find(([x]) => x === k)
// The sums of the columns, one line for each. unsure is set where a price can be meant for one piece or for all of them.
function sums(rows) {
  const out = [], cols = []
  for (const k of new Set(rows.flatMap((r) => r.v.map(([x]) => x)))) {
    if (NOSUM.test(plain(k))) continue
    // "–" in one row: nothing was paid there.
    const v = rows.map((r) => valueOf(r, k)), at = v.find(Boolean)[2], has = rows.filter((_r, i) => v[i]), gaps = rows.filter((_r, i) => !v[i])
    if (gaps.length && !(at && has.length > gaps.length && gaps.every((r) => /^(?:[-–—]|n\/?a|none|nil|k\.\s?a\.)?$/i.test(cellsOf(r.text)?.[at - 1] || '')))) continue
    const list = v.filter(Boolean).map((x) => x[1]), n = numbers(list, k)
    if (!n || n.top || n.version || !(n.is === 'number' || (n.is === 'time' && (n.long || /(?<!\p{L})(?:duration|length|runtime)(?!\p{L})/iu.test(k))))) continue
    cols.push({ k, n, list, gaps, has })
  }
  const often = cols.find((c) => OFTEN.test(c.k) && !c.gaps.length && c.n.is === 'number' && c.n.n.every((x) => Number.isInteger(x) && x >= 0)), priced = cols.filter((c) => c.list.every((v) => PRICE.test(v) || /^\s*free\s*$/i.test(v))), each = priced.find((c) => EACH.test(c.k)), times = often && !cols.some((c) => c !== each && priced.includes(c) && each) && (each || (priced.length === 1 && /(?<!\p{L})(?:price|cost|rate|preis)s?(?!\p{L})/iu.test(priced[0].k) && priced[0]))
  for (const c of cols) {
    const { k, n, list, gaps } = c, write = writer(list, n), digits = places(n.n, list), sum = n.n.reduce((a, b) => a + b, 0), less = n.n.filter((x) => x < 0), add = (l) => write(Math.abs(l.reduce((a, b) => a + b, 0)), digits)
    const but = gaps.length ? ` (without ${gaps.slice(0, 3).map(label).join(', ')}${gaps.length > 3 ? ' and others' : ''}: no number there)` : ''
    if (c === times && !gaps.length) {
      const all = often.n.n.reduce((a, x, i) => a + x * n.n[i], 0)
      out.push(`- ${often.k} times ${k}: sum ${write(all, digits)}${each ? '' : ` (if the ${k.toLowerCase()} is meant for one piece)`}`)
      if (each) continue
    }
    // Of an account, nobody asks for what is left of the two together.
    if (less.length && less.length < n.n.length) out.push(`- ${k}: ${less.length} ${less.length === 1 ? 'row' : 'rows'} with a minus, sum ${add(less)}; ${n.n.length - less.length} with a plus, sum ${add(n.n.filter((x) => x >= 0))}; both together ${write(sum, digits)}${but}`)
    else out.push(`- ${k}: sum ${write(sum, digits)}, average ${write(sum / n.n.length, Math.max(2, digits))}${but}`)
  }
  return { out: out.length < 6 ? out : [], unsure: !!times && !each }
}
// said: what the app has added up.
// The page's own sum below a list, and what it adds on the way there: "Shipping: $4.90", "Amount due: $84.90".
const DUE = /^(?:(?:grand|sub|order|cart|basket|overall|invoice|estimated)[ -]?)?(?:total|sum)(?: (?:due|amount|price|costs?|to pay|payable|(?:incl|excl|with|for|before|after)\p{L}*.*))?$|^(?:amount|balance|total)(?: due| to pay| payable)$|^(?:to|you) pay$|^(?:gesamt(?:betrag|summe|preis)?|zu zahlen(?:der betrag)?|endbetrag|summe|zwischensumme|rechnungsbetrag)$/iu
function own(lines, rows, said) {
  const out = [...(rows.off || []), ...(rows.totals || [])].map((x) => ({ line: x.line, due: rows.totals.includes(x), said: clean(x.text.replace(/\|/g, ' ')) }))
  for (let i = Math.max(rows.at(-1).to, rows.at(-1).i) + 1, end = i + 14; i < Math.min(lines.length, end) && !/^#/.test(lines[i]); i++) {
    if (usable(lines[i]) || out.some((x) => x.line === i)) continue
    const l = clean(lines[i].replace(/\|/g, ' ')), price = PRICE.exec(l)?.[0], name = price ? l.replace(price, ' ').replace(/[\s:=–-]+$/, '').trim() : ''
    if (price && (DUE.test(name) || beside(l, ''))) out.push({ line: i, due: DUE.test(name), said: l })
    else if (DUE.test(l.replace(/:$/, '')) && PRICE.exec(clean(lines[i + 1] || ''))?.[0] === clean(lines[i + 1] || '')) { out.push({ line: i, due: true, said: `${l.replace(/:$/, '')}: ${clean(lines[i + 1])}` }); i++ }
  }
  // "Page total" three times is no sum of all, and what the app found out by itself needs no second line.
  const due = out.filter((x) => x.due), names = due.map((x) => x.said.replace(/[\d.,]+/g, ''))
  return due.length && new Set(names).size === names.length && !due.every((x) => said.includes(PRICE.exec(x.said)?.[0])) ? out.sort((a, b) => a.line - b.line).map((x) => x.said.slice(0, 80)) : []
}
// "On which day did I spend the most?", "at which shop", "who scored the most": the sums of the rows that have the same day or the same name.
const ADDS = /(?<!\p{L})(?:spen[dt]|spending|earn(?:ed)?|pa(?:y|id)|ma[dk]e|scored?|s[eo]ld|sell|play(?:ed)?|w[io]n|work(?:ed)?|dr[io]ve|r[ua]n|walk(?:ed)?|bought|buy|use|watch(?:ed)?|in total|altogether)(?!\p{L})/iu, HAS = /(?<!\p{L})(?:has|have|had|got)(?!\p{L})/iu
const VERB = /^(?:did|does|do|is|are|was|were|has|have|had|can|could|would|will|should)$/i
// c: the column to add up, up: whether its highest number is meant, dates: the columns with dates. out: whether money that was spent is meant. over: the words about the rows, where: the heading over one row.
function grouped(s, want, c, { up, dates, out, over, where }) {
  const who = /(?<!\p{L})(?:(?:which|what)\s+(\p{L}{3,})|who|whom|where|what)(?!\p{L})/iu.exec(want), noun = who?.[1] && !VERB.test(who[1]) ? who[1].toLowerCase() : '', sure = ADDS.test(want)
  if (!who || !(sure || HAS.test(want)) || !/(?<!\p{L})(?:most|least|fewest|highest total|lowest total)(?!\p{L})/iu.test(want)) return ''
  // Shares, ratings and temperatures do not add up.
  if (c.n.is !== 'number' || c.n.by || c.n.top || /[%°]/.test(c.v) || PER.test(c.v)) return ''
  const heads = s.all.heads || [], timely = /^(?:day|date|month|year|week)$/.test(noun)
  if (noun === 'week' || (timely && dates.length !== 1)) return ''
  // In an account, what was spent has a minus and what came in has none.
  const less = c.list.filter((x) => x.n < 0).length, account = less >= c.list.length - less, list = !less || less === c.list.length || !account ? c.list : c.list.filter((x) => (out ? x.n < 0 : x.n > 0))
  const wide = Math.max(...list.map((x) => cellsOf(x.r.text)?.length || 0)), text = (i) => list.map((x) => cellsOf(x.r.text)?.[i] || '')
  const same = Array.from({ length: wide }, (_x, i) => i).filter((i) => i !== c.at - 1 && !dates.some((d) => d.at - 1 === i) && text(i).every((x) => /\p{L}{2}/u.test(x) && x.length < 60) && new Set(text(i)).size < list.length && new Set(text(i)).size > 1)
  const named = noun ? heads.findIndex((h) => h && like(noun).test(h)) : -1
  if (!timely && named >= 0 && (like(noun).test(plain(c.k)) || !same.includes(named))) return ''
  const by = timely ? [null] : named >= 0 ? [named] : sure ? same.slice(0, 2) : []
  if (!by.length) return ''
  const write = writer(list.map((x) => x.v), { ...numbers(list.map((x) => x.v), c.k), is: 'number' }), digits = places(list.map((x) => x.n), list.map((x) => x.v))
  const texts = by.map((at) => {
    const group = ({ r }) => {
      if (at !== null) return cellsOf(r.text)[at]
      const d = dates[0].list.find((x) => x.r === r)
      if (!d || noun === 'day' || noun === 'date') return d?.v
      const year = String(Math.floor(d.n / 10000)), month = MONTHS[(Math.floor(d.n / 100) % 100) - 1], name = month && month[0].toUpperCase() + month.slice(1)
      return noun === 'year' ? year : name && (+year ? `${name} ${year}` : name)
    }
    const sum = new Map()
    for (const x of list) { const k = group(x); if (!k) return ''; sum.set(k, [...(sum.get(k) || []), x.n]) }
    if (sum.size < 2 || sum.size === list.length) return ''
    const all = [...sum].map(([k, l]) => ({ k, n: l.length, sum: l.reduce((a, b) => a + b, 0) })).sort((a, b) => (up ? b.sum - a.sum : a.sum - b.sum)), top = [...list].sort((a, b) => (up ? b.n - a.n : a.n - b.n))[0]
    const what = timely ? noun : heads[at] || `name in column ${at + 1}`, few = /(?<!\p{L})(?:least|fewest|lowest)(?!\p{L})/iu.test(want)
    return `Added up by the app for each ${what} over ${list.length} rows${over}, the ${few ? 'least' : 'most'} first. Use this instead of adding by yourself${!sure ? `, if all rows of the same ${what} count together` : s.doubt || by.length > 1 ? ', if this is what the request asks for' : ''}:\n${all.slice(0, 10).map((x, i) => `${i + 1}. ${x.k}: ${write(x.sum, digits)} (${x.n} ${x.n === 1 ? 'row' : 'rows'})`).join('\n')}${all.length > 10 ? `\nand ${all.length - 10} more` : ''}${sure && !s.doubt ? '' : `\nThe ${few ? 'lowest' : 'highest'} single row: ${clean(top.r.text).replace(/[\s|]+$/, '')}${where(top.r)}`}`
  })
  return texts.filter(Boolean).join('\n')
}
module.exports = { sums, own, grouped }
