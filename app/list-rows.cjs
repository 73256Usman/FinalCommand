'use strict'
// The rows of a page: its tables, the lists whose entries stand on one line, and those whose entries stand on several lines. Each row has its text, its first and last line and its values.
const { COINS, SIGN, INSTEAD, MONTH, MONTH_NAME, PRICE, OLD, UPON, COSTS, fresh, measure, part, LASTING, BILLED, clean, cellsOf, values, plain, split, settle, even, units, SAME, numbers } = require('./list-values.cjs')
const { TIME, DATE, SHORT } = require('./list-request.cjs')
// The last row of a table adds up the others and is none of them. "Total Recall" is a film.
const TOTAL = /^\W*(?:(?:grand|sub|overall)[ -]?)?(?:totals?|sum|average|avg|mean|gesamt|insgesamt|summe)(?: (?:costs?|amount|price|spent|spending|expenses?|sales|revenue))?\W*$/i
// "All" over the entries of a list adds them up as well.
const WHOLE = /^(?:all|overall|total|alle|alles|gesamt|insgesamt|tous|todos|tutti)$/i, ALL = new RegExp(`(?<!\\p{L})${WHOLE.source.slice(1, -1)}(?!\\p{L})`, 'iu')
// "All champions" does too, when one of its numbers is as large as those of all the others together.
const EVERY = /^(?:all|overall|total|alle|gesamt|insgesamt|tous|todos|tutti)(?: [\p{L}'’-]+){1,2}$/iu
const label = (r) => { const c = cellsOf(r.text); return (c ? c.find((x) => /\p{L}/u.test(x)) || c[0] : clean(r.text)).slice(0, 60) }
// Whether one of the numbers of a row is at least as large as those of all the others together.
const exceeds = (r, others) => r.v.some(([k, v]) => {
  const n = plain(k) !== '%' && numbers([v, ...others.map((o) => o.v.find(([x]) => x === k)?.[1]).filter(Boolean)])
  return n && n.is === 'number' && n.n.length > 3 && n.n[0] > 0 && n.n[0] >= n.n.slice(1).reduce((a, b) => a + b, 0)
})
const adds = (r, others) => (EVERY.test(label(r)) || EVERY.test(owned([r, ...others].map((x) => x.text))(0))) && exceeds(r, others)
// So does "World" over its countries, and "Europe" where no other row is a part of the world.
const WORLD = /^(?:the )?(?:(?:whole |entire )?world(?:wide)?|global(?:ly)?|earth|combined|welt(?:weit)?)$/iu, PARTS = /^(?:the )?(?:europe|european union|eu(?:-?\d{2})?|asia|africa|(?:north |south |latin )?america|oceania|(?:whole |entire )?(?:team|company|group|league|household|country|nationwide|national))(?: total)?$/iu
const covers = (r, others) => (WORLD.test(label(r)) || (PARTS.test(label(r)) && !others.some((x) => PARTS.test(label(x))))) && exceeds(r, others)
// The words that every row has, such as the units, do not name one of them.
const owned = (texts) => { const say = texts.map((x) => clean(x).match(/\p{L}+/gu) || []); return (i) => say[i].filter((w) => !say.every((y) => y.includes(w))).join(' ') }
// The first or the last row, where it is the only one that is called "All". name: the word, at: the row.
const whole = (texts) => {
  const own = owned(texts), at = texts.length < 2 ? undefined : [0, texts.length - 1].find((i) => WHOLE.test(own(i)) && /\d/.test(texts[i])), name = at === undefined ? '' : own(at)
  return name && texts.filter((x) => new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u').test(x)).length < 2 ? { name, at } : null
}
const SUMS = /(?<!\p{L})(?:totals?|sum|summe|gesamt\p{L}*|due)(?!\p{L})/iu
const equals = (r, others) => others.length > 0 && r.v.some(([k, v]) => {
  const all = others.map((o) => o.v.find(([x]) => x === k)?.[1]), n = all.every(Boolean) && numbers([v, ...all])
  return n && n.is === 'number' && n.n[0] > 0 && Math.abs(n.n[0] - n.n.slice(1).reduce((a, b) => a + b, 0)) < 0.006
})
// What comes on top of a price, is taken off it or stands beside it: "+$4.99 shipping", "Deposit $50", "Cart $0.00", "Free returns on orders over $25". It is no entry, unless the request asks for just that.
const ADDED = [
  ...UPON,
  String.raw`sav(?:e|ed|ings?)|discounts?|off|cashback|coupons?|vouchers?|rabatt|gutschein`, String.raw`gift[ -]?wrap(?:ping)?|set-?up|installation|assembly|insurance|tips?|rounding`,
].map((s) => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'giu')), AROUND = [String.raw`(?:shopping )?(?:cart|basket|bag)|checkout|warenkorb`, String.raw`items?|artikel`, String.raw`returns?|orders?|purchases?|bestellung(?:en)?`].map((s) => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'giu'))
// "Without shipping", "before tax": the request itself wants to have it left out.
const WITHOUT = ((words) => new RegExp(`(?<!\\p{L})(?:without|excluding|excl\\.?|except(?: for)?|before|minus|not (?:counting|including)|ohne)\\s+(?:the\\s+|any\\s+)?(?:${words})(?:(?:\\s+(?:and|or|und|oder)\\s+|,\\s*)(?:${words}))*`, 'giu'))(ADDED.map((re) => re.source).join('|'))
const LITTLE = /(?<!\p{L})(?:free|plus|incl(?:uded|uding|\.)?|excl(?:uded|uding|\.)?|your?|only|just|and|on|over|from|of|the|for|in|with|to|at|per|you|total|more|spend|get|all|a|an|is|are|not|no|up|est(?:imated|\.)?|sales|standard|express|kostenlos(?:e[rns]?)?|zzgl|inkl|ab|und|mit|für)(?!\p{L})/giu
// "Free delivery Tue, Jan 6 on $35 of items shipped by Halden".
const SENT = new RegExp(`(?<!\\p{L})(?:(?:by )?(?:(?:mon|tue|wed|thu|fri|sat|sun)\\p{L}*\\.?,?\\s+)?(?:${DATE}|${SHORT})|(?:shipped|sold|fulfilled|sent) (?:by|from) [^\\d${COINS}]*)`, 'giu')
// What is taken off, beside the price itself: "$18.40 Save $3.00", "14% off $18.40". In "$10 off $50" and "Save 15% on $30" no price is left.
const LESS = ((much, by) => new RegExp(`(?<!\\p{L})(?:you )?sav(?:e|ed|ings?)[\\s:(]{1,3}${much}${by}|${much}\\s?(?:off|discount|cheaper|saved|rabatt)(?!\\p{L})(?!\\s*(?:(?:${SIGN})\\s?\\d+|\\d+\\s?(?:${SIGN}))(?![.,]?\\d))`, 'giu'))(`(?:(?:${SIGN})\\s?\\d[\\d.,]*|\\d[\\d.,]*\\s?(?:${SIGN}|%))`, String.raw`(?:\s?\(?\d+\s?%\)?)?`), UNLESS = /;\s*(?:on|over|when|with|for|from|if|ab|bei|auf)(?!\p{L})/iu
// "Free shipping $18.40": what is free costs nothing, so the price is that of the good. "Free shipping $35+" tells from which amount on.
const GRATIS = new RegExp(String.raw`(?<!\p{L})(?:free|gratis|kostenlos\p{L}*)\s+(?:(?:standard|express|fast)\s+)?(?:${UPON.join('|')}|returns?)[\s*_|·,~]*(?=(?:${SIGN})\s?\d[\d.,]*(?![\d.,]|\s*\+)|\d[\d.,]*\s?(?:${SIGN})(?!\s*\+))`, 'giu')
// Whether a line says nothing but that. asks: the request. words: what it has to be about.
const beside = (l, asks, words = [...ADDED, ...AROUND]) => {
  if (l.length > 90 || !/\d/.test(l) || !words.some((re) => l.search(re) >= 0)) return false
  l = l.replace(GRATIS, '')
  const left = l.replace(LESS, ' ; ')
  if (left !== l && PRICE.test(left) && !UNLESS.test(left)) l = left
  // "$9 per item" is a price.
  l = bared(l).replace(COSTS, (p) => p.match(AMOUNT)?.[0] || p).replace(SENT, ' ')
  const by = words.filter((re) => l.search(re) >= 0)
  return by.length > 0 && !by.some((re) => asks.search(re) >= 0) && !/\p{L}/u.test([...ADDED, ...AROUND, LITTLE].reduce((s, re) => s.replace(re, ' '), l.replace(/\[\d+\]/g, ' ')))
}
// "Shipping | $4.90 |" in a bill.
const aside = (name, asks) => name.length > 0 && !SUMS.test(name) && beside(`${name} 1`, asks, ADDED)
const BILL = /(?<!\p{L})(?:items?|products?|articles?|artikel|positions?|descriptions?|invoices?|receipts?|bills?|cart|basket|orders?|checkout|purchases?|rechnung|warenkorb|bestellung|quittung|kassenbon)(?!\p{L})/iu
// "Under $25", "$25 to $50", "$100 & above": two such lines in a row are there to choose from.
const AMOUNT = new RegExp(String.raw`(?:${SIGN})\s?\d[\d.,]*|\d[\d.,]*\s?(?:(?:${SIGN})(?!\p{L})|euros?(?!\p{L})|dollars?(?!\p{L}))`, 'giu')
// "12,80 € inkl. MwSt. zzgl. Versand", "$20 + $4.99 shipping", "$9 tax included": what stands behind a price only tells what is in it. "$4.99 shipping" is no such price.
const END = String.raw`(?!(?<=\p{L})\p{L})`, WITH = String.raw`(?:(?:incl|inkl|excl|exkl)(?:\.|us\p{L}*(?: of)?|ud(?:es|ing))?|inc\.?|ex\.?|plus|\+|&|zzgl\.?|zuzüglich|with|mit|without|ohne|before|after|and|und|free|gratis|kostenlos\p{L}*)${END}`, ONTOP = ((one) => `${one}(?:\\s{0,3}(?:(?:and|und|&|,)\\s{0,3})?${one}){0,5}`)(`(?<!\\p{L})(?:${[...UPON, 'insurance|installation|assembly'].join('|')})(?!\\p{L})`)
const MONEY = `(?:${AMOUNT.source})`, TELLS = new RegExp(String.raw`[\s(*,;·|–-]{0,9}(?:${WITH}\s*(?:(?:${WITH}|\d[\d.,]*\s?%|(?:the|all|any|your|gesetzl\p{L}*\.?|applicable|local|standard|est\p{L}*\.?)${END})\s*){0,7}(?:${MONEY}\s*)?${ONTOP}|${MONEY}\s*${ONTOP}|(?<=[,;(–-]\s*)${ONTOP}:?\s*${MONEY}|${ONTOP}\s(?:is |are |not ){0,3}(?:included|incl|inklusive|inbegriffen|enthalten|excluded|excl|extra|free)(?!\p{L}))(?:\s(?:costs?|kosten|included))?\.?\)?`, 'giu')
const bared = (l) => { const at = l.search(AMOUNT), to = at < 0 ? 0 : at + l.match(AMOUNT)[0].replace(/[.,]+$/, '').length; return at < 0 ? l : l.slice(0, to) + l.slice(to).replace(TELLS, ' ') }, NET = /(?<!\p{L})(?:ex(?!tra)\p{L}*\.?|before|without|ohne|plus|\+|zzgl\.?)\s*(?:\d+\s?%\s*)?(?:tax(?:es)?|vat|mwst|gst|ust)(?!\p{L})|(?<!\p{L})nett?o?(?!\p{L})/iu
const STEP = 'under|over|up to|from|below|above|less than|more than|at least|min\\.?|max\\.?|bis|unter|über|ab|von', EDGE = new RegExp(`^[-•*]?\\s*(?:(?:${STEP})\\s*)?#(?:\\s*(?:-|–|—|to|bis|and|und|&|\\+)\\s*(?:#|above|over|up|more|under|below|less|mehr|darüber)?)?$`, 'iu')
const edge = (l = '') => { const s = l.replace(/\s*\[\d+\]/g, '').replace(/^\s*(?:[-*]\s+)?\[[ xX]\]\s/, '').replace(/\s\(\d[\d.,]*\)\s*$/, '').replace(AMOUNT, '#').trim(); return s !== '#' && /#/.test(s) && !/^[-•*]\s*#$/.test(s) && EDGE.test(s) }
// "A paper cup costs $0.25 more. Card payments from $5." But "Original price was: $21.40. Current price is: $18.40." is a price.
const talks = (l) => (/[.!?](?<=\p{L}{2}.)(?<!(?<!\p{L})(?:[IiEe][nx][ck]l|[Zz]zgl|[Aa]pprox|[Ee]st|[Mm](?:in|ax|r|rs|s)|[Aa]vg|[Ff](?:l|t|eat)|[Vv](?:s|ol)|[Nn]r|[SsDdJj][tr]|[Pp]rof|[Ii]nc|[Ll]td|[Cc]o(?:rp)?).)\s+\p{Lu}/u.test(l) || (/[\p{L}\d][.!?]$/u.test(l) && (l.match(/\p{L}+|\d[\d.,]*\d/gu) || []).length > 5)) && !tagged(l)
// A button, a field: what can be used in the row above it.
const usable = (l) => /^\[\d+\] (?!link)/.test(l || '')
// An arrow in front of a number, or in the place before it.
const FALLS = /[▼▾↓⬇🔻🔽]/u, RISES = /[▲▴↑⬆🔺🔼]/u, [FALLING, RISING] = [FALLS, RISES].map((re) => new RegExp(String.raw`${re.source}\uFE0F?\s*(\|\s*)?(?=[${COINS}]?\s?\d)`, 'gu'))
// "24h", "7d %", "52-week high": the name of a column, unless what stands below it is as long as that.
const SPAN = /^\(?(?:last\s+|past\s+)?\d{1,3}[\s-]?(?:h|hrs?|hours?|d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)(?!\p{L})/iu
// "Power | 0 to 100 | Range": a line of names can have a number in it as well, where the rows have numbers under the names that have none.
function names2(h, body) {
  const own = (c, i) => SPAN.test(c || '') && !body.some((x) => SPAN.test(x.c[i] || '')), numeric = (c) => /^[^\p{L}\d/]*\d/u.test(c || ''), number = (c, i) => numeric(c) && !own(c, i), at = h.map((c, i) => (body.filter((x) => numeric(x.c[i])).length < body.length * 0.7 ? 0 : number(c, i) ? -1 : /\p{L}/u.test(c) && !INSTEAD.test(c) && !body.some((x) => x.c[i] === c) ? 1 : 0)), n = at.filter((x) => x > 0).length
  return n > 1 && n > at.filter((x) => x < 0).length
}
// On some pages an entry has two rows, and only the first one has its place: "1. | Kite on Windows |", "| 502 points | 212 comments |".
function folded(all) {
  const place = (x) => +(/^(\d+)\.?$/.exec(x.c[0] || '')?.[1] ?? NaN), from = all.findIndex((x) => place(x) >= 0), rest = from < 0 ? [] : all.slice(from), own = rest.filter((x) => place(x) >= 0)
  // Every one of them has as many rows as the others.
  const many = own.map((x, i) => rest.indexOf(own[i + 1] || rest.at(-1)) + (own[i + 1] ? 0 : 1) - rest.indexOf(x)), usual = most(many)
  if (own.length < 3 || usual < 2 || usual > 3 || many.filter((n) => n === usual).length < many.length * 0.8 || many.some((n) => n > usual + 1) || rest.some((x) => !own.includes(x) && !/^\s*\|/.test(x.l)) || own.some((x, i) => i && place(x) !== place(own[i - 1]) + 1)) return null
  const out = []
  for (const x of rest) if (own.includes(x)) out.push({ ...x, to: x.i }); else Object.assign(out.at(-1), { l: out.at(-1).l + x.l.replace(/^\s*\|/, ''), c: [...out.at(-1).c, ...x.c], to: x.i })
  return out
}
// The lists of a page with one line for each row, the longest first. ruled: tables. free: entries whose parts stand side by side. sums: their rows "All". asks: the request.
function tables(lines, asks = '') {
  const runs = [], ruled = [], free = [], sums = [], used = new Set()
  const width = (c) => { let n = c.length; while (n && !c[n - 1]) n--; return n }, digit = (x) => x.c.some((c) => /\d/.test(c) || INSTEAD.test(c)), called = (x) => x.c.find((c) => /\p{L}/u.test(c)) || ''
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
  // A row can have a cell less than the others at its end, or one more: "Gift", "Sold out". Nothing but buttons stands between it and them.
  const close = (main) => {
    const out = new Set([main])
    for (const step of [1, -1]) for (let i = runs.indexOf(main), r; (r = runs[i + step]) && !used.has(r) && !loose.has(r) && r.every(shut) && digit(r[0]) && Math.abs(wide.get(r) - wide.get(main)) < 3 && next(...(step > 0 ? [runs[i], r] : [r, runs[i]])); i += step) out.add(r)
    // The names of the columns stand over the first of them.
    const first = runs.find((r) => out.has(r)), top = runs[runs.indexOf(first) - 1]
    if (top && !used.has(top) && !loose.has(top) && top.length > 1 && !digit(top[0]) && top.slice(1).every((x) => digit(x) && shut(x)) && next(top, first)) out.add(top)
    return out
  }
  for (const main of [...runs].sort((a, b) => b.length - a.length)) {
    if (used.has(main)) continue
    let table = [main]
    if (loose.has(main)) for (let i = runs.indexOf(main) + 1; i < runs.length && loose.has(runs[i]) && !used.has(runs[i]) && next(table.at(-1), runs[i]); i++) table.push(runs[i])
    // Together with the parts of it that came from further pages.
    else { const by = main.every(shut) ? close(main) : null; table = runs.filter((r) => r === main || by?.has(r) || (!used.has(r) && !loose.has(r) && wide.get(r) === wide.get(main) && (r[0].l === main[0].l || digit(r[0])))) }
    const n = table.reduce((n, r) => n + r.length, 0), few = n < 4
    if (n < 2) continue
    // Buttons that sort the table stand between the names of its columns and the first row.
    const top = !loose.has(main) && digit(table[0][0]) && runs[runs.indexOf(table[0]) - 1]
    // Empty cells at the end of a line are not there. So the words of such a button count for more than the number of cells.
    const sorts = (a, b) => lines.slice(a.i + 1, b.i).some((l) => a.c.includes(clean(/^\[\d+\] button "([^"]*)"/.exec(l)?.[1] || '|')))
    if (!few && top && !used.has(top) && top.length === 1 && !digit(top[0]) && next(top, table[0]) && (sorts(top[0], table[0][0]) || names(top[0], table[0][0]).length === table[0][0].c.length)) table.unshift(top)
    if (!few) table.forEach((r) => used.add(r))
    const open = loose.has(main), pairs = open || few ? null : folded(table.flat()), all = pairs || table.flat()
    // The basket of the shop above the names of the columns belongs to something else.
    while (all.length > 4 && !open && digit(all[0]) && !digit(all[1]) && beside(`${called(all[0])} 1`, '')) all.shift()
    const h = names(all[0], all[1]), isHead = !open && !pairs && (!digit(all[0]) || names2(h, all.slice(1))) && all.slice(1).some(digit)
    const said = all.slice(isHead ? 1 : 0).filter((x) => !/^[\s|:-]+$/.test(x.l) && (!isHead || clean(x.l) !== clean(all[0].l)) && width(x.c) >= 2), body = said.filter((x) => !TOTAL.test(called(x))), own = said.filter((x) => TOTAL.test(called(x)))
    // Two lists that look the same have a row "All" each. In front of the next one stands more than a button.
    const blocks = body.reduce((l, x) => { if (l.length && lines.slice(l.at(-1).at(-1).i + 1, x.i).every(usable)) l.at(-1).push(x); else l.push([x]); return l }, [])
    const every = [body, ...blocks].map((b) => [b, whole(b.map((x) => x.l))]).filter(([, w]) => w).map(([b, { name, at }]) => ({ name, line: b[at].i, text: b[at].l, rows: at ? [] : b.map((x) => x.i), sure: true })).filter((x, i, l) => l.findIndex((y) => y.line === x.line) === i)
    sums.push(...every)
    if (few) continue
    // Where one stock has an arrow up and the other one down in front of its number, the arrow is its sign. With both of them around one number, people vote.
    const lone = (re, l) => [...l.matchAll(re)].filter(({ index: i }) => { const c = l.slice(l.lastIndexOf('|', i) + 1, l.indexOf('|', i) < 0 ? l.length : l.indexOf('|', i)); return !(c.search(FALLS) >= 0 && c.search(RISES) >= 0) }), minus = (l) => lone(FALLING, l).reduceRight((s, m) => s.slice(0, m.index) + (m[1] ? ' ' + m[1] : '') + '-' + s.slice(m.index + m[0].length), l)
    const both = body.some((x) => lone(FALLING, x.l).length) && body.some((x) => lone(RISING, x.l).length)
    // In a bill, what it costs to send the things stands among them.
    const extra = body.filter((x) => aside(called(x), asks)), some = extra.length > 0 && extra.length < body.length / 2
    let over = all[0].i - 1
    while (over >= 0 && over > all[0].i - 12 && !/^#/.test(lines[over])) over--
    const off = new Set(some && own.length && BILL.test(`${isHead ? h.join(' ') : ''} ${lines[over] || ''}`) ? extra : [])
    const rows = even(body.filter((x) => !off.has(x) && (body.length < 4 || !every.some((s) => s.line === x.i))).map((x) => ({ text: x.l, i: x.i, to: x.to ?? x.i, v: values(both ? minus(x.l) : x.l, isHead ? h : null, open) })))
    if (!isHead) split(rows)
    const totals = own.map((x) => ({ name: called(x), text: x.l, line: x.i }))
    // "Order total", "Page total" and "Total incl. tax" are none of the rows, where the number is just the sum of those above.
    for (let i = 1, from = 0; i < rows.length; i++) if (SUMS.test(label(rows[i])) && (own.some((x) => x.i < rows[i].i && off.size) || [from, 0].some((n) => equals(rows[i], rows.slice(n, i))))) { const [x] = rows.splice(i, 1); totals.push({ name: label(x), text: x.text, line: x.i }); from = i; i-- }
    // Whoever reads the comparison has to know of a row that is not in it.
    if (rows.some((r) => every.some((s) => s.line === r.i)) || !every.length) {
      if (rows.length > 3 && adds(rows[0], rows.slice(1))) rows.sums = [{ name: label(rows.shift()) }]
      else if (rows.length > 3 && adds(rows.at(-1), rows.slice(0, -1))) rows.sums = [{ name: label(rows.pop()) }]
      else { const at = rows.length > 3 ? rows.findIndex((r) => (WORLD.test(label(r)) || PARTS.test(label(r))) && covers(r, rows.filter((x) => x !== r))) : -1; if (at >= 0) rows.sums = [{ name: label(rows.splice(at, 1)[0]) }] }
    } else rows.sums = every
    Object.assign(rows, { totals, off: [...off].map((x) => ({ name: called(x), text: x.l, line: x.i })), mixed: some && !off.size })
    // 1, 2, 3 in front of the rows only counts them.
    const first = isHead && h[0] ? [] : rows.map((r) => +(/^#?(\d+)(?:\.|st|nd|rd|th)?$/i.exec(r.v.find(([k]) => k === 'column 1')?.[1])?.[1] ?? NaN)), counted = first.filter((n, i) => i && n === first[i - 1] + 1).length >= Math.max(3, (first.length - 1) * 0.8)
    if (counted) for (const r of rows) r.v = r.v.filter(([k]) => k !== 'column 1')
    if (rows.length) (open ? free : ruled).push({ rows, head: isHead ? h.join(' ') : '', heads: isHead ? h : null, free: open, from: all[0].i, part: open && counted && first.find(Number.isFinite) > 1 })
  }
  return { ruled, free, sums }
}
// "All" stands over a list of champions, and a small model takes it for a heading: then the first champion gets the numbers of all. So the line goes behind the list, where other tables have their sum, and says there what it is.
const summed = (lines) => lines.length < 6000 && lines.some((l) => ALL.test(l))
function below(lines) {
  if (!summed(lines)) return lines
  const out = [...lines], order = lines.map((_l, i) => i)
  for (const { rows } of tables(lines).sums) {
    // Only as far as nothing but buttons stands between the rows.
    let n = 1
    while (n < rows.length && lines.slice(rows[n - 1] + 1, rows[n]).every(usable)) n++
    if (n < 3) continue
    // The last row has as many buttons as those before it. What else follows belongs to the page.
    const own = Math.min(...rows.slice(1, n - 1).map((x, i) => rows[i + 2] - x - 1))
    let end = rows[n - 1] + 1
    while (end <= rows[n - 1] + own && usable(lines[end])) end++
    for (const [l, all] of [[out, lines], [order, lines.map((_l, i) => i)]]) l.splice(rows[0], end - rows[0], ...all.slice(rows[1], end), ...all.slice(rows[0], rows[1]))
  }
  // The place that each line had before.
  return Object.assign(out, { order })
}
// Each such line, and how it reads then. A tab with the same word elsewhere on the page is none.
function together(lines, lists) {
  if (!summed(lines)) return new Map()
  const { ruled, free, sums } = tables(lines), given = entries(lines, lists, '', [...ruled, ...free])
  sums.push(...given.flatMap((x) => x.rows.sums || []), ...(cards(without(lines, given), ruled, [...free, ...given]).sums || []))
  return new Map(sums.filter(({ line }) => lines.indexOf(lines[line]) === lines.lastIndexOf(lines[line])).map(({ name, line }) => [lines[line], lines[line].replace(new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u'), `${name} (all entries of this list together, not one of them)`)]))
}
// What a line of a page is: a heading, a button, a link, words or only a number.
const sort = (l = '') => (/^#/.test(l) ? 'heading' : /^\[\d+\] (?!link)(\w+)/.exec(l)?.[1] || (/\[\d+\]\s*$|^[^[\]]{2,60}\[\d+\]/.test(l) ? 'link' : /\p{L}/u.test(l) ? 'words' : l && 'number'))
// How often each thing stands in a list, and which one stands there most often.
const counted = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return n }, most = (l) => [...counted(l)].sort((a, b) => b[1] - a[1])[0]?.[0]
// The rows of a list without the entry "All", which is none of them.
const apart = (lines, rows) => {
  const x = rows.length > 3 && whole(rows.map((r) => r.text)), [r] = x ? rows.splice(x.at, 1) : []
  if (r) { let line = r.i; while (line < r.to && !lines[line].includes(x.name)) line++; rows.sums = [{ name: x.name, line, text: r.text, sure: true }] }
  return even(rows)
}
// Nothing but a price: "Sale price $20", "$0.50 / sheet", "500 g (6,40 €/kg)", "or $21/month for 24 months".
const LABELS = /^[\W_]*(?:(?:was|war|is|before|bisher|vorher|früher|instead|of|off|you|your|as|low|start(?:s|ing)|reduced|saved?|rrp|msrp|uvp|statt|original(?:ly)?|previous(?:ly)?|normal(?:ly)?|usual(?:ly)?|typical(?:ly)?|m\.?r\.?p|compare|jetzt|nur|deal|regular|retail|full|one-time|outright|sale|special|offer|final|list|current|our|now|new|old|only|from|unit|base|price|or|at|billed|annually|avg|average|normaler|aktueller|verkaufs|angebots|sonder|grund|preis|oder|ab|net|netto|gross|brutto)[\W_]*)*$/i
const SIZE = /(?<!(?:\/|\d|per|pro|je)\s?)(?:for\s)?\d[\d.,]*\s?(?:x\s?\d[\d.,]*\s?)?(?:k?g|[cm]?l|(?:fl\.? )?oz|lbs?|ct|count|pack|pcs|pieces|stück|mo|months?|[kmgt]b|(?:sq\.?\s?|square\s)?(?:ft|feet|foot|yd|yards?|m|met(?:er|re)s?)[²2]?|sqm|acres?|(?:bed|bath)(?:room)?s?|bds?|ba)(?![\p{L}²])\.?/iu
function cost(l) {
  if (!PRICE.test(l) || usable(l) || cellsOf(l)) return ''
  const s = bared(clean(l)).replace(GRATIS, '').replace(OLD, ' ').replace(SIZE, ' '), v = s.length < 60 ? values(s).filter(([k]) => k !== '%') : []
  return v.length === 1 && v[0][0] === 'price' && LABELS.test(s.replace(COSTS, ' ').replace(/\d{1,2}\s?%/g, ' ')) ? v[0][1] : ''
}
// A line with prices and their labels alone, or with such a label: "List price: $21.40 (crossed out) $18.40", "27% off", "Unit price".
const tagged = (l) => { const s = bared(clean(l)).replace(OLD, ' ').replace(SIZE, ' ').replace(COSTS, ' ').replace(/\d{1,2}\s?%/g, ' '); return LABELS.test(s) && (PRICE.test(l) || /\d\s?%|(?:price|preis)\W*$/i.test(l)) }
// What tells by itself that it is another offer than the price of the card: "$13.46 with a subscription", "$15.11 (13 used & new offers)", "Members pay $18".
const OTHER = /(?<!\p{L})(?:subscri(?:be|bers?|ption)|abo(?:nnement)?|used|pre-?owned|refurbished|renewed|open[ -]box|gebrauchte?[rns]?|offers|sellers?|angebote|members?(?:hip)?|mitglieder|trade-?in|with (?:code|coupon|card))(?!\p{L})/iu
// "By Nordmark", "Only 8 left in stock", "Free shipping", "Or fastest delivery tomorrow": what begins like this is no name.
const ASIDE = /^[\W_]*(?:by|from|von|or|oder|only|nur|free|gratis|kostenlos\p{L}*|save|spare|extra|add|see|more|mehr|get|in stock|auf lager|ships?|arrives|delivery|lieferung|up to|bis zu)(?!\p{L})/iu
// Words that can be the name of something, and what such a line looks like.
const called = (l) => !usable(l) && /\p{L}{2}/u.test(l) && !ASIDE.test(l) && !counts(clean(l)), look = (l) => (called(l) && !NOISE.test(clean(l)) && !talks(clean(l)) ? sign(l) : '')
// What stands above each price, from the one before it on. A heading there, or words that stand above one price only, are the name of something.
function above(all, lines) {
  const over = all.map((r, i) => lines.slice(i ? all[i - 1].at(-1).i + 1 : 0, r[0].i).filter((l) => l.trim()).slice(i ? 0 : -9)), own = tally(over.map((l) => l.filter(called))), once = (i) => over[i].filter(own)
  return { gone: (i) => over[i].some((l) => NONE.test(clean(l))), marks: (i) => over[i].map(bone), heads: (i) => over[i].some((l) => /^\s*#/.test(l)), names: (i) => once(i).length > 0, looks: (i) => once(i).map(look).filter(Boolean) }
}
// What a price is for: "" for the whole thing, else its measure, or the words around it.
const kind = (x) => x.by || String(measure(x.is) || '')
// "$18.40", "Yara", "$18.40": where a page says every price twice in a row, the second one says nothing new, whatever stands between the two.
function double(every) {
  const all = every.filter((x) => !x.other), out = new Map(), size = counted(all.map((x) => x.run))
  for (let n = 0, m; n < all.length; n += 2 * m) {
    m = [1, 2, 3].find((m) => n + 2 * m <= all.length && all.slice(n, n + m).every((x, j) => all[n + m + j].is === x.is && all[n + m + j].k === x.k && (all[n + m + j].run !== x.run || size.get(x.run) === 2 * m)))
    if (!m) return null
    for (let j = n; j < n + m; j++) out.set(all[j + m].i, { ...all[j], x: all[j + m] })
  }
  return new Set([...out.values()].map((y) => y.is)).size > 3 ? out : null
}
// Many pages hold the price of a card twice, for small and for large screens. Which lines only say once more what stands above them, each with the first line that says it.
function repeats(runs, lines) {
  const all = runs.flatMap((r, run) => r.map((x) => ({ ...x, run, k: kind(x) }))).map((x, n) => ({ ...x, n }))
  const { marks, heads, names } = above(all.map((x) => [x]), lines)
  // The one of its kind before it costs the same. only: whether the words above it allow that it is no price of its own.
  const find = (only) => {
    const last = new Map(), out = new Map()
    for (const x of all) {
      const l = last.get(x.k), y = l?.find((o) => o.is === x.is && o.run !== x.run)
      if (y && only(x, y, out)) out.set(x.i, { ...y, x }); else last.set(x.k, l?.[0].run === x.run ? [...l, x] : [x])
    }
    return out
  }
  // "Add to basket" stands above most of them and above no other price. Between them stands what stood between the first ones.
  const may = find(() => true), others = new Set(all.flatMap((x) => (may.has(x.i) ? [] : marks(x.n))))
  const own = all.flatMap((x) => { const l = may.has(x.i) ? [...new Set(marks(x.n))].filter((m) => !others.has(m)) : []; return l.length ? [l] : [] })
  // It says "Sold out" twice as well.
  const gone = lines.flatMap((l, i) => (NONE.test(clean(plainly(l))) ? [{ i, is: '', k: 'none', run: -1 - i }] : []))
  const sure = new Set([...counted(own.flat())].filter(([, n]) => n > 2 && n >= own.length * 0.4).map(([m]) => m)), out = (gone.length && double([...all, ...gone].sort((a, b) => a.i - b.i))) || double(all) || find((x, y, l) => marks(x.n).some((m) => sure.has(m)) || (l.has(all[x.n - 1].i) && marks(x.n).every((m) => marks(y.n).includes(m))))
  const again = [...out.values()].filter((y) => y.is), none = [...out.values()].filter((y) => !y.is), priced = new Set([...all, ...gone].map((x) => x.i)), top = (i) => { let j = i; while (j > 0 && i - j < 6 && !priced.has(j - 1)) j--; return j }
  if (again.length < 3) return { again: [], none: [] }
  // So do "Was $21.40" and "-15%" beside them.
  const rest = again.flatMap(({ x, i }) => [-1, 1].flatMap((d) => {
    const l = []
    for (let j = x.i + d; Math.abs(j - x.i) < 6 && j in lines; j += d) if (/\d/.test(lines[j]) || (lines[j].trim() && !tagged(lines[j]))) { if (!/\d/.test(lines[j]) || priced.has(j) || !lines.slice(top(i), d < 0 ? j : x.i).includes(lines[j])) break; l.push({ x: { i: j, run: x.run }, i }) }
    return l
  }))
  // In "$18.40", "Yara", "Add to basket", "$18.40" the two stand around the name.
  return { again: [...again, ...rest], none, sure: again.filter((y) => all.slice(y.n + 1, y.x.n + 1).some((o) => heads(o.n) || names(o.n))).length >= again.length * 0.8 }
}
// The cards among the boxes of a page. One without any words of its own is none, such as the box around the old price.
function boxes(lines, lists) {
  const own = lines.map((l) => !!l.trim() && !usable(l) && !tagged(l))
  return lists.map((list) => list.filter(([from, to]) => own.slice(from, to + 1).includes(true)))
}
// "Was $21.40", "$18.40", "Was $21.40", "$18.40": all prices of a card once more. The lines of the second block, each with a line of the first one.
function twins(lines, bare, lists) {
  const all = lines.flatMap((l, i) => (PRICE.test(l) && !usable(l) && !cellsOf(l) ? [i] : [])), out = new Map(), next = (a, b) => lines.slice(a + 1, b).every((l) => LABELS.test(l.replace(/\d{1,2}\s?%/g, '')))
  // On a card that is known anything may stand between the two.
  if (lists) {
    const where = lines.map(() => ''), first = new Map()
    lists.forEach((list, k) => list.forEach(([from, to], n) => { for (let i = from; i <= to; i++) where[i] += ` ${k}.${n}` }))
    for (const i of all) if (where[i]) { const key = where[i] + unmarked(lines[i]); if (first.has(key)) out.set(i, first.get(key)); else first.set(key, i) }
    return out
  }
  // Else only if no other words stand between the two blocks: these can be the names of two goods that cost the same.
  for (let a = 0; a < all.length; a++) for (let n = 2; n < 7; n++) {
    const one = all.slice(a, a + n), two = all.slice(a + n, a + 2 * n), is = one.find((i) => bare[i])
    if (is === undefined || two.length < n || !one.every((i, k) => unmarked(lines[i]) === unmarked(lines[two[k]]) && next(k ? two[k - 1] : one.at(-1), two[k]))) continue
    for (let j = two[0]; j <= two.at(-1); j++) { const k = two.indexOf(j), i = bare[one[k]] ? one[k] : is; out.set(j, out.get(i) ?? i) }
    a += n - 1
    break
  }
  return out
}
// "$12.80", "Pack of 6", "$0.64 / 100 g": a card can have other lines between its prices. lists: from which line to which line the cards go.
function pair(runs, lines, lists) {
  const kinds = (r) => [...new Set(r.map(kind))], join = (l) => { for (const r of l.slice(1)) l[0].push(...r.splice(0)) }
  for (const list of lists || []) {
    let k = 0
    for (const [from, to] of list) {
      const own = []
      while (k < runs.length && !(runs[k][0]?.i >= from)) k++
      for (; k < runs.length && !(runs[k][0]?.i > to); k++) if (runs[k].length && runs[k].at(-1).i <= to) own.push(runs[k])
      const all = own.flatMap(kinds)
      if (new Set(all).size === all.length) join(own)
    }
  }
  // Another offer belongs to the price above it. Where a line stands between the two that stands nowhere else, it can also be a card without a price of its own.
  if (!lists) {
    const own = runs.filter((r) => r.length), { heads, names } = above(own, lines)
    own.forEach((r, i) => {
      const to = own.slice(0, i).findLast((x) => x.length)
      if (!to || !r[0].other || heads(i)) return
      runs.doubt ||= names(i)
      to.push(...r.splice(0))
    })
  }
  // "$1.15 per oz" above "$24.90" can also be the end of one card and the beginning of the next one.
  const all = runs.flatMap((r) => { const k = r.findIndex((x) => !kind(x)); return k > 0 ? [r.slice(0, k), r.slice(k)] : r.length ? [r] : [] }), per = all.map((r) => !!kind(r[0])), put = (cards) => runs.splice(0, runs.length, ...cards.map((c) => c.flat()))
  if (lists || !per.includes(true)) return
  // "$18.40", "Yara", "$1.15 per oz", "$24.90", "Orin", "$0.72 per oz": a name stands above each price for a part and above no other, the first price is a whole one and the last one is not. So the cards begin with their price.
  const { gone, heads, names, looks } = above(all, lines), named = (i) => heads(i) || names(i)
  let end = all.length
  while (end && !per[end - 1] && named(end - 1)) end--
  const turns = [...all.keys()].slice(1, end), parts = turns.filter((i) => per[i]), after = turns.filter((i) => per[i - 1] && !gone(i))
  if (!per[0] && parts.length > 3 && after.length > 1 && !after.some((i) => per[i]) && parts.filter(named).length >= parts.length * 0.8 && after.filter(named).length <= after.length * 0.2) {
    // Without a price for a part on the last card, it can also be "Yara", "$1.15 per oz", "$18.40", and the first card has none. Then a name stands above the first price, and it looks like the others.
    const name = most(parts.flatMap(looks))
    if (name && (per[end - 1] || !looks(0).includes(name))) {
      put(all.flatMap((r, i) => (per[i] && i < end ? [] : [per[i + 1] && i + 1 < end ? [r, all[i + 1]] : [r]])))
      return name
    }
  }
  // Where nobody has told the cards, a name begins the next one. Two prices of a kind are never on one card.
  const cut = (starts) => all.reduce((cards, r, i) => {
    const k = kinds(r), c = cards.at(-1), twice = !!c && k.some((x) => c.k.includes(x)), named = starts(i)
    if (!c || twice || named) cards.push({ of: [r], k, named }); else { c.of.push(r); c.k.push(...k) }
    return cards
  }, [])
  for (const starts of [heads, names, () => false]) {
    const cards = cut(starts), full = cards.filter((c) => c.k.length > 1)
    // Without such names, only many cards that all have the same prices are sure enough.
    if (full.length < 2 || (cards.slice(1).filter((c) => !c.named).length > cards.length * 0.2 && !(cards.length > 4 && cards.every((c) => c.of.length > 1 && c.k.join() === cards[0].k.join())))) continue
    put(cards.map((c) => c.of))
    return
  }
}
// The lines that do not count: what stands beside a price, the steps of a filter, and of the prices of a card all but one, each with the line of that one. lists: from which line to which line the cards go, where that is known.
function extras(lines, asks, lists) {
  const out = new Map(lines.flatMap((l, i) => (/\d/.test(l) && !usable(l) && (beside(says(l), asks) || (edge(l) && (edge(lines[i - 1]) || edge(lines[i + 1])))) ? [[i, -1]] : []))), runs = [[]], whole = (r) => r.filter((x) => !kind(x)).length, bare = lines.map((l, i) => (out.has(i) ? '' : cost(l)))
  // So do the same words with another price on several cards, "or 4 payments of $4.60", where the cards have a bare price as well.
  const by = lines.map((l, i) => (!bare[i] && !out.has(i) && l.length < 90 && !usable(l) && PRICE.test(fresh(l)) && !cellsOf(l) ? bone(l) : '')), often = new Map()
  const many = (is) => bare.filter((x) => x && is(measure(x))).length > 2, alone = many((m) => !m), each = alone || many((m) => !m || /^(?:each|ea|apiece|piece|item|unit|stück)$/.test(m))
  // "Nova 5 $540" and "Nova 6 $620" are two goods.
  const lone = tally(lines.filter((_l, i) => by[i]).map((l) => [l]))
  if (each) for (const [i, b] of by.entries()) if (b && (OTHER.test(lines[i]) || (alone && !lone(lines[i]))) && !(b.match(/\p{L}{4,}/gu) || []).some((w) => asks.toLowerCase().includes(w))) often.set(b, (often.get(b) || 0) + 1)
  const known = lists && !lists.guessed ? boxes(lines, lists) : undefined, twin = twins(lines, bare, known), border = new Set(known?.flat().flatMap(([from, to]) => [from, to + 1]))
  lines.forEach((l, i) => {
    const is = bare[i], s = clean(l)
    if (border.has(i) && runs.at(-1).length) runs.push([])
    if (twin.has(i)) return
    if (is) runs.at(-1).push({ i, is, net: NET.test(s) })
    else if (often.get(by[i]) > (OTHER.test(l) ? 0 : 2)) runs.push([{ i, is: PRICE.exec(l)[0], by: by[i], other: OTHER.test(l) }], [])
    // "-20%", "500 g", "incl. VAT" and "Unit price" between two prices. "Regular" alone can be the name of the next one.
    else if (runs.at(-1).length && !out.has(i) && !BADGE.test(s) && /[\p{L}\d]/u.test(s.replace(SIZE, ' ').replace(/^\W*\d{1,2}\s?%/, ' ')) && !(/(?:price|preis)\W*$/i.test(s) && LABELS.test(s)) && /[\p{L}\d]/u.test(bared(`$1 ${s}`).slice(2))) runs.push([])
  })
  const { again, none, sure } = repeats(runs, lines)
  for (const { x, i } of again) { out.set(x.i, i); runs[x.run] = runs[x.run].filter((y) => y.i !== x.i) }
  for (const { x, i } of none) out.set(x.i, i)
  // "Sold out" right below "Sold out" is said of the same good.
  lines.reduce((top, l, i) => { if (!l.trim()) return top; if (top < 0 || l.trim() !== lines[top].trim() || !NONE.test(clean(plainly(l)))) return i; out.set(i, top); return top }, -1)
  const turned = pair(runs, lines, lists)
  // Three or more that stand only once on a page are a column of prices.
  const long = runs.filter((r) => whole(r) > 2)
  for (const run of runs) if (run.length > 1 && (whole(run) < 3 || long.length > 1)) {
    // Of "£8 ex VAT" and "£9.60 inc VAT" people pay the second one, and of "$41.67/mo" and "Full price: $999.99" it is the whole one that counts.
    const left = (l, is) => (l.some(is) ? l.filter(is) : l), fit = left(left(left(run, (x) => !x.by), (x) => !part(x.is)), (x) => !x.net), due = fit.some((x) => !measure(x.is) && !BILLED.test(lines[x.i])) ? fit.filter((x) => !LASTING.has(measure(x.is))) : fit, is = units(due.map((x) => x.is).join(' ; '))[0][1], one = due.find((x) => x.is === is) || due[0]
    for (const x of run) if (x !== one) out.set(x.i, one.i)
  }
  for (const { x, i } of again) if (out.get(i) >= 0) out.set(x.i, out.get(i))
  for (const [j, i] of twin) out.set(j, out.get(i) ?? i)
  return Object.assign(out, { sure, turned, doubt: runs.doubt })
}
// What only marks an entry, and a line that is a date or a time, are not its name.
const BADGE = /^[\W_]*(?:new|sale|hot|top|deal|offer|limited|only \d+ left|popular|trending|sponsored|promoted|ad|exclusive|recommended|featured|best ?seller|(?:sold|sale) out|in stock|out of stock|editor['’]?s (?:choice|pick)|neu|angebot|anzeige|gesponsert)[\W_]*$/iu
const NAMED = `${MONTH_NAME}|(?:jan|febr)uar|märz|mai|ju[nl]i|oktober|dezember`
const WHEN = new RegExp(`^(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?(?:${TIME}|${DATE}|\\d{1,2}\\.?\\s+(?:${MONTH}|${NAMED})|(?:${NAMED})(?:\\s*\\d{1,2})?)(?:,?\\s+(?:${TIME}))?$`, 'i')
const DATED = new RegExp(DATE, 'i')
// The entries of the lists on a fetched page. "-   " or "1.  " stands in front of each one, and what else belongs to it is moved to the right. Lists with one line for each entry are read as rows.
function marked(lines) {
  const lists = [], open = [], mark = (l) => /^ *(?:[-*+]|\d+\.) {2,4}\S/.test(l), wide = (l) => /^ */.exec(l)[0].length
  // An empty line between two entries begins another list, such as the goods below the numbers of the pages. Inside an entry it still has some spaces. Where every entry of the page has an empty line above it, that says nothing.
  const after = (i) => i > 0 && (!!lines[i - 1].trim() || wide(lines[i - 1]) > wide(lines[i])), tight = lines.some((l, i) => mark(l) && after(i))
  // "Starters" and "Desserts" have a list each. Lists that are moved as far, and whose entries have the same heading, a price or a day, count as one, like the entries of a page that the browser shows. What is sold out has no price and tells nothing about its list.
  const look = ([a, b]) => { const t = lines.slice(a, b + 1).join('\n'), has = [/^ *(?:(?:[-*+]|\d+\.) +)?(#+) /m.exec(t)?.[1], t.search(AMOUNT) >= 0 && '$', DATED.test(t) && 'day'].filter(Boolean); return has.join() }
  const close = (w) => {
    while (open.length && open.at(-1).w >= w) {
      const { w: x, at } = open.pop(), kind = most(at.filter(([a, b]) => !lines.slice(a, b + 1).some((l) => NONE.test(clean(plainly(l))))).map(look)), one = kind && lists.find((l) => l.x === x && l.kind === kind)
      // One line for some of the goods and several for the others: a part of the price is missing on some.
      const long = at.filter(([a, b]) => b > a).length
      if (long < at.length * 0.6 && !(long && kind?.includes('$'))) continue
      if (one) one.at.push(...at); else lists.push({ x, kind, at })
    }
  }
  lines.forEach((l, i) => {
    if (!l.trim()) return
    const w = wide(l), is = mark(l)
    close(is && (after(i) || !tight) ? w + 1 : w)
    if (is && open.at(-1)?.w === w) open.at(-1).at.push([i, i])
    else if (is) open.push({ w, at: [[i, i]] })
    for (const x of open) x.at.at(-1)[1] = i
  })
  close(0)
  return lists.map((l) => l.at).filter((at) => at.length > 3)
}
// A link around a whole card begins on one line and ends on another one: "[![Kiruna 2](https://...)" and "](https://...)".
const BEGINS = /^\[(?:!\[[^\]]*\]\([^)]*\))?[^\]]*$/, ENDS = /^\]\([^)]*\)/, LINKED = /^\[[^[\]]+\]\([^)]*\)(?=$|\s+(.+)$)/
// A line of such an entry without its mark, and with the name of a picture instead of the picture.
const unmarked = (l) => l.trim().replace(/^(?:[-*+]|\d+\.) {2,4}(?=\S)/, ''), plainly = (l) => unmarked(l).replace(/(?<=([\p{L}\d]?))!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)(?=([\p{L}\d*]?))/gu, (_all, before, name, next) => (before && ' ') + name + (next && ' ')).replace(ENDS, '').replace(/^\[(?!.*\])/, '')
// The cards of a page that has told which lines belong to each of them. lists: from which line to which line every entry goes, for each list of the page.
// known: the tables of the page. A list whose entries are their rows, with nothing but buttons beside them, is one of these tables.
function entries(lines, lists, asks = '', known = []) {
  lists ||= marked(lines)
  const held = new Set(known.flatMap(({ rows }) => [...rows, ...(rows.sums || []).map((x) => ({ i: x.line, to: x.line }))]).flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => r.i + k)))
  const table = ([from, to]) => { let n = 0; for (let i = from; i <= to; i++) if (lines[i] && !usable(lines[i])) { if (!held.has(i)) return false; n++ } return n > 0 }
  if (held.size) lists = lists.filter((list) => list.filter(table).length < list.length * 0.8)
  if (!lists.length) return []
  // own: the words of a line that are its own, whatever its numbers are: "4 Harbor Road" is, and "3 beds" is not.
  const bone = (l) => clean(l).replace(/^#+ /, ''), core = (l) => bone(l).replace(/\d[\d.,]*/g, '#').replace(/(?<=\p{L}{2})s(?!\p{L})/gu, '').toLowerCase()
  const said = (l) => /\p{L}{2}/u.test(l.replace(AMOUNT, ' ')) && !BADGE.test(l) && !WHEN.test(l) && !NONE.test(l) && !tagged(l) && !rated(l), extra = extras(lines, asks, lists)
  const all = lists.map((list) => {
    const own = list.map(([from, to]) => lines.slice(from, to + 1).map((l, i) => ({ l: plainly(l).replace(/\s*\|\s*$/, '').replace(/\s*\|\s*/g, ', '), i: from + i })).filter(({ l }) => !usable(l) && /[\p{L}\d]/u.test(clean(l)))), often = new Map()
    for (const l of own) for (const x of new Set(l.map((x) => core(x.l)))) often.set(x, (often.get(x) || 0) + 1)
    const named = (x) => said(bone(x)), once = tally(own.map((l) => l.map((x) => x.l).filter(named))), lone = (x) => named(x) && once(x)
    const rows = own.map((l, i) => {
      // Its name comes first: the heading in it, or else a link, or the first words that are not the same in the others, such as "Sale".
      // "New Add to basket" on some of them is the "Add to basket" of the others.
      const few = (x, share) => { const c = core(x), m = /^(\S+) (.+)$/.exec(c); return said(bone(x)) && Math.max(often.get(c), m && BADGE.test(m[1]) ? often.get(m[2]) || 0 : 0) < Math.max(2, own.length * share) }
      let at = [(x) => /^#/.test(x) && said(bone(x)), (x) => /\[\d+\]\s*$/.test(x) && few(x, 0.5), (x) => few(x, 0.3), lone, named].reduce((n, is) => (n >= 0 ? n : l.findIndex((x) => is(x.l))), -1)
      // "The Harbor at ..." stands in full elsewhere on the card, such as on its picture.
      const cut = at >= 0 && /^(.{4,}?)\s*(?:\.{3}|…)$/.exec(bone(l[at].l))?.[1], whole = cut ? l.findIndex((x) => bone(x.l).length > cut.length + 3 && bone(x.l).startsWith(cut) && !/(?:\.{3}|…)$/.test(bone(x.l))) : -1
      if (whole >= 0) at = whole
      // The same name once more, on the picture or cut off, says nothing new.
      const name = bone(l[at]?.l || ''), again = (x) => { const t = bone(x.l).replace(/\s*(?:\.{3}|…)$/, ''); return t.length > 3 && /\p{L}/u.test(t) && (t === name || (t.length < bone(x.l).length && name.startsWith(t))) }
      const order = (at >= 0 ? [l[at], ...l.filter((x, i) => i !== at && !again(x))] : l).map((x) => ({ ...x, l: x.l.replace(/^#+ /, '').replace(/^- /, '') }))
      // A sentence and what comes on top of the price count only where nothing else in the entry has a number. A day in the words below a picture tells when it was taken.
      const dated = (l) => l.flatMap((x) => (/\d/.test(x.l) ? values(x.l).filter(([k]) => k === 'date').map(([, d]) => d) : [])), told = order.filter((x) => !PICTURE.test(unmarked(lines[x.i])) || !dated([x]).length), sure = told.filter((x) => !extra.has(x.i) && !talks(clean(x.l))), read = (l) => values(l.map((x) => x.l).join(', ')), had = read(sure), full = part(had.find(([k]) => k === 'price')?.[1] || '') && sure.find((x) => { const c = cost(x.l); return c && !measure(c) }), v = full ? read([full, ...sure.filter((x) => x !== full)]) : had, mine = (x) => x.i === l[at]?.i
      return { text: order.map((x) => x.l).join(', '), own: l.some((x) => /^#/.test(x.l) || few(x.l, 0.5) || lone(x.l)), blank: l.some((x) => NONE.test(clean(x.l))), i: list[i][0], to: list[i][1], v: v.length ? v : values(told.map((x) => x.l).join(', ')), name, at: l[at]?.i ?? -1, days: v.some(([k]) => k === 'date') ? [...dated(sure.filter((x) => !mine(x))), ...dated(sure.filter(mine))] : [] }
    }).filter((r) => r.text)
    // An entry can speak of other days than its own: "Meetup on 24 January", posted on 30 December. Its own one looks like those of the other entries, and stands outside its name.
    const shape = (d) => d.replace(/\d+/g, '#').replace(/\p{L}+/gu, 'a'), usual = most(rows.flatMap((r) => [...new Set(r.days.map(shape))]))
    for (const r of rows) if (r.days.length > 1) { const day = r.days.find((d) => shape(d) === usual) || r.days[0]; r.v = r.v.map(([k, x, ...at]) => [k, k === 'date' ? day : x, ...at]) }
    const n = new Map()
    for (const r of even(rows)) for (const k of new Set(r.v.map(([k]) => plain(k)))) n.set(k, (n.get(k) || 0) + 1)
    // "3 beds", "2 baths", "1,510 sq ft": where no entry says anything of its own and other words stand between them, it is a list of facts inside each card, whose name stands outside of it.
    const facts = !rows.some((r) => r.own) && rows.slice(1).filter((r, k) => lines.slice(rows[k].to + 1, r.i).some((l) => !usable(l) && said(bone(l)))).length >= rows.length * 0.8
    return { rows: facts ? [] : rows, n: facts ? new Map() : n, size: rows.reduce((s, r) => s + r.to - r.i, 0) }
  })
  // A price first, and of boxes within boxes the ones that are the most: a shelf holds many prices, a card one.
  const bare = (f) => new Set(f.rows.map((r) => r.name)).size < f.rows.length * 0.6
  const out = [], used = new Set(), free = (f) => !f.rows.some((r) => { for (let i = r.i; i <= r.to; i++) if (used.has(i)) return true; return false })
  for (const first of [true, false]) for (;;) {
    let best = null
    for (const f of all) for (const [k, n] of f.n) if ((k === 'price') === first && n > 2 && n >= f.rows.length * 0.4 && (!best || n > best.n || (n === best.n && f.size < best.f.size)) && free(f)) best = { f, k, n }
    if (!best) break
    // The box with the price alone has no name. Then the one around it is the card, if it holds only one of them.
    if (bare(best.f)) {
      // A box that only says the price once more, or what a part costs, is none of them.
      const own = best.f.rows.filter((r) => best.k !== 'price' || lines.slice(r.i, r.to + 1).some((l, k) => PRICE.test(l) && !extra.has(r.i + k))), owner = new Map(own.flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => [r.i + k, r])))
      const holds = (r) => { const has = new Set(); for (let i = r.i; i <= r.to; i++) if (owner.has(i)) has.add(owner.get(i)); return has.size }
      const card = all.filter((f) => f !== best.f && !bare(f) && f.n.get(best.k) >= own.length * 0.8 && free(f) && f.rows.every((r) => holds(r) < 2)).sort((a, b) => a.size - b.size)[0]
      if (card) best = { ...best, f: card }
    }
    for (const r of best.f.rows) for (let i = r.i; i <= r.to; i++) used.add(i)
    // What is offered in an entry of another list says where it belongs: a room, and the hotel. The name of the hotel stands beside its rooms. A box that only holds the goods that stand side by side has none.
    const round = all.filter((x) => x !== best.f && x.rows.length > 2 && x.rows.length < best.f.rows.length * 0.8 && best.f.rows.every((r) => x.rows.some((y) => y.i <= r.i && y.to >= r.to))).sort((a, b) => a.size - b.size).map((x) => {
      const own = x.rows.map((y) => lines.slice(y.i, y.to + 1).filter((l, i) => l && !used.has(y.i + i) && !usable(l) && said(bone(l)))), often = new Map()
      for (const l of own) for (const c of new Set(l.map(core))) often.set(c, (often.get(c) || 0) + 1)
      return new Map(x.rows.map((y, k) => [y, y.at >= 0 && !used.has(y.at) ? y.name : bone(own[k].filter((l) => often.get(core(l)) < Math.max(2, own.length / 2)).sort((a, b) => /^#/.test(b) - /^#/.test(a))[0] || '')]))
    }).find((names) => { const has = [...names.values()].filter(Boolean); return has.length >= names.size * 0.8 && new Set(has).size > 1 })
    const of = round && new Map(best.f.rows.map((r) => [r, round.get([...round.keys()].find((y) => y.i <= r.i && y.to >= r.to))]).filter(([, n]) => n))
    // Goods can stand in several boxes, one below the other. The heroes of a player and the friends of the past week are two lists, although both tell a number of games.
    const keys = [...best.f.n].filter(([, n]) => n >= best.f.rows.length * 0.6).map(([k]) => k).sort().join(), same = out.find((x) => x.k === best.k && (best.k === 'price' || x.keys === keys)), of1 = (r) => r.v.find(([k]) => plain(k) === best.k)?.[1]
    // A card can hold the same thing twice, the second time for the mouse that stays on it.
    const twice = same && all.some((x) => {
      if (x === best.f || x.rows.length < best.f.rows.length) return false
      const two = best.f.rows.map((r) => { const y = x.rows.find((y) => y.i <= r.i && y.to >= r.to), a = y && same.rows.filter((o) => o.i >= y.i && o.to <= y.to); return a?.length === 1 && of1(a[0]) === of1(r) ? [a[0], r] : null })
      return two.every(Boolean) && two.filter(([a, r]) => a.name === r.name).length > two.length / 2
    })
    if (twice) { same.twins.push(...best.f.rows); continue }
    if (same) { same.rows.push(...best.f.rows); if (of) same.of = new Map([...(same.of || []), ...of]) } else out.push({ k: best.k, keys, rows: [...best.f.rows], of, twins: [] })
  }
  return out.filter((x) => x.rows.length > 3).map((x) => ({ rows: Object.assign(apart(lines, x.rows.sort((a, b) => a.i - b.i)), { of: x.of, twins: x.twins }), head: '' }))
}
// The lines of a page without those of these entries.
function without(lines, given) {
  if (!given.length) return lines
  const mine = new Set(given.flatMap(({ rows }) => [...rows, ...(rows.twins || []), ...(rows.sums || []).map((x) => ({ i: x.line, to: x.line }))].flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => r.i + k))))
  return lines.map((l, i) => (mine.has(i) ? '' : l))
}
// Cards spread over several lines are put back together when they repeat in the same rhythm. money: whether the request is about prices.
// styled: the same lines, with the marks of bold words beside a number.
function cards(page, ruled, free, asks = '', money = false, styled = page) {
  // What stands in the entry of a list is moved to the right on a fetched page, its heading too.
  const flush = (l) => l.replace(/^\s*(?:[-*+]\s+(?=#+\s))?/, ''), lines = page.map(flush)
  // In a list of orders every card has its own total.
  const sums = lines.filter((l) => /\d/.test(l) && TOTAL.test(l.replace(/[$€£¥]?\s?-?\d.*$/, '')))
  const extra = extras(lines, asks), tabled = (l) => (ruled.length || free.length) && cellsOf(l)
  const one = lines.map((l, i) => ({ text: l, i, to: i, blank: spent(l), v: usable(l) || extra.has(i) || tabled(l) || (sums.length < 3 && sums.includes(l)) ? [] : values(l).filter(([k]) => k !== 'date' || !PICTURE.test(l)) }))
  settle(one)
  // "Yara $18.40" above "$1.15/oz", "$18.40" above "$1.15/oz Yara": where one of the two prices stands beside other words and the other one alone, the one for a part is no card of its own.
  const costly = (is) => one.filter((r) => r.v.some(([k, v]) => k === 'price' && part(v) === is)), small = costly(true), whole = small.length ? costly(false) : [], lone = (r) => !!cost(r.text), solo = whole.filter(lone).length > whole.length / 2, less = small.filter((r) => lone(r) !== solo)
  // said: the lines by which the cards are told apart, where "Yara $1.15/oz" is the same kind of line as "**Orin**".
  let said = styled.map((l, i) => (page[i] ? flush(l) : ''))
  if (whole.length > 3 && whole.length >= less.length && less.length) {
    if (solo) said = said.map((l) => l.replace(/^\*\*([^*]+)\*\*$/, '$1'))
    for (const r of less) { r.v = r.v.filter(([k]) => k !== 'price'); if (solo) said[r.i] = r.text.replace(COSTS, ' ').replace(/\(\s*\)/g, ' ').trim() }
  }
  // A sentence among short lines is no entry of the list.
  const terse = one.filter((r) => r.v.length && !talks(clean(r.text))), rows = terse.length > 3 && terse.length > one.filter((r) => r.v.length).length * 0.7 ? terse : one.filter((r) => r.v.length)
  const found = ['price', 'date', ...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, rows.filter((r) => r.v.some(([x]) => x === k))])
  // "8 oz", "16 oz" and "32 oz" on every card are there to choose from and do not tell how many cards there are: the same few, each time from the smallest one on. The ratings of goods without a price come in any order.
  let paid = 0
  const turn = new Map(rows.map((r) => [r, (paid += r.v.some(([k]) => k === 'price'))]))
  const size = (r, k) => parseFloat(/\d[\d.,]*/.exec(r.v.find(([x]) => x === k)[1])?.[0].replace(/,/g, ''))
  const offered = (k, l) => {
    const times = counted(l.map((r) => r.text)), some = l.filter((r) => times.get(r.text) > 1), steps = some.slice(1).flatMap((r, j) => (turn.get(r) === turn.get(some[j]) ? [Math.sign(size(r, k) - size(some[j], k))] : []))
    // Without prices between them: "12 oz", "24 oz", "12 oz", "24 oz".
    const sets = some.reduce((all, r, j) => (j && size(r, k) > size(some[j - 1], k) ? all.at(-1).push(r.text) : all.push([r.text]), all), []).map(String), set = most(sets)
    return new Set((steps.length >= l.length / 3 && [1, -1].some((way) => steps.filter((x) => x === way).length >= steps.length * 0.8)) || (set?.includes(',') && sets.length > 3 && sets.filter((x) => x === set).length >= sets.length * 0.6) ? some : [])
  }
  // "Dark Roast 12 oz" can stand on the picture and in the heading of a card, and "16 hours ago" below "16 hours ago" are two cards.
  // So can "4.5 stars" above "Rated 4.5 out of 5 stars by 12 people".
  const echo = (k) => (r, j, l) => {
    if (!j) return false
    const two = [said[l[j - 1].i], said[r.i]], [a, b] = two.map((x) => ` ${bald(x)} `).sort((x, y) => x.length - y.length), [x, y] = [l[j - 1], r].map((o) => size(o, k))
    if (a === b ? sign(two[0]) !== sign(two[1]) : b.includes(a) && /\p{L}{2}/u.test(b.replace(a, ' '))) return true
    return /^(?:star|rating)s?$/.test(k) && x === y && !lines.slice(l[j - 1].i + 1, r.i).some((l) => l.trim())
  }
  const once = new Map(found.map(([k, l]) => { const some = offered(k, l), own = l.filter((r) => !some.has(r)), twice = new Set(own.filter(echo(k))); return [k, twice.size < (own.length - twice.size) / 2 ? own : own.filter((r) => !twice.has(r))] })), full = Math.max(...[...once.values()].map((l) => l.length))
  // The names that stand in headings, links, pictures or bold letters tell it as well, and so do plain words without a number that stand there only once.
  const looks = new Map(), met = counted(said.map(bone))
  for (const r of one) {
    const l = said[r.i], k = NONE.test(clean(l)) || tabled(r.text) ? '' : look(l)
    if (k && (k !== 'words' || (!r.v.length && met.get(bone(l)) === 1))) looks.set(k, looks.get(k) || []).get(k).push(r)
  }
  for (const [k, l] of looks) if (l.length > 3) once.set(k, l)
  // On some of them "Sold out" stands in the place of the price.
  const gone = lines.flatMap((l, i) => ((NONE.test(clean(l)) || spent(l)) && !/rating|review|comment|vote/i.test(l) ? [i] : []))
  // The rating of the shop above its goods makes one more of them than there are prices.
  const first = ([k]) => k === 'price', ways = [...once].filter(([k, l]) => l.length > 3 && ((money && k === 'price') || l.length >= full * 0.8)).sort((a, b) => first(b) - first(a) || looks.has(a[0]) - looks.has(b[0]) || b[1].length - a[1].length)
  if (!ways.length) return ruled.length || free.length ? [] : even(rows)
  // How unlike the cards are. Where one of them has no price and the price tells them apart, another one has two ratings, or a rating stands between two cards. Above and below all of them it may be that of the shop, if it stands there alone.
  const kinds = new Map([...once].filter(([, l]) => l.length > 3).map(([k, l]) => [String(l.map((r) => r.i)), { l: k === 'price' ? [...l, ...gone.map((i) => ({ i, gone: true }))] : l, look: looks.has(k), rate: l.every((r) => rated(r.text)) }]))
  const odd = (own, unsure) => {
    const at = new Map(own.flatMap(([a, b], n) => lot(a, b + 1).map((i) => [i, n]))), held = own.map(() => new Map()), left = Array.from({ length: own.length + 1 }, () => new Set())
    for (const [k, { l, rate }] of kinds) for (const { i } of l) if (at.has(i)) held[at.get(i)].set(k, (held[at.get(i)].get(k) || 0) + 1); else if (!rate || unsure !== 'rating') left[own.filter(([a]) => a < i).length].add(k)
    const usual = new Map([...kinds].map(([k, { l }]) => [k, most(counted(l.filter((r) => !r.gone && at.has(r.i)).map((r) => at.get(r.i))).values())])), all = new Set([...kinds.keys()].filter((k) => held.filter((h) => h.has(k)).length >= own.length * 0.8))
    const lost = left.map((s, n) => ([...s].every((k) => kinds.get(k).look) || (s.size < 2 && (!n || n === own.length) && [...s].every((k) => kinds.get(k).rate)) ? 0 : [...s].reduce((n, k) => n + (all.has(k) ? 1 : 0.1), 0)))
    return lost.reduce((a, b) => a + b) + held.reduce((n, h) => n + [...h].filter(([k, c]) => c > usual.get(k)).length, 0)
  }
  let best
  for (const way of money ? ways.slice(0, 1) : ways) {
    const now = lay(...way)
    if (!best || now.odd < best.odd || (now.odd === best.odd && now.rows.length > best.rows.length)) best = now
    if (!now.odd) break
  }
  return best.rows
  // The cards if this kind of line, which stands at these places, is what each of them has.
  function lay(is, all) {
    // "Gift cards from $10.00" above or below goods that are all links, entries of a list or in bold letters is none of them.
    const leads = (l) => /\]\(|\[\d+\]/.test(l) || BEGINS.test(l), from = (l) => /(?<!\p{L})(?:from|ab)\s/iu.test(l)
    const bare = all.filter((r) => !leads(r.text) && !/^(?:[-*+•]|\d+\.)\s|\*\*/.test(said[r.i])), other = all.length > bare.length + 3 && bare.every((r) => r === all[0] || r === all.at(-1)) ? bare.filter((r) => from(r.text)) : [], key = all.filter((r) => !other.includes(r)), single = () => apart(lines, even(rows.filter((r) => !other.includes(r))))
    // Empty lines say nothing about where a card ends, and neither does the second price of a card, which some can lack.
    const solid = lines.flatMap((l, i) => (l.trim() && !(extra.get(i) >= 0) ? [i] : [])), down = new Map(solid.map((i, n) => [i, n])), steps = (more) => most([...key.map((r) => r.i), ...more].map((i) => down.get(i)).sort((a, b) => a - b).map((x, k, l) => x - l[k - 1]).slice(1)), step = steps([])
    const often = counted(solid.map((i) => bone(lines[i]))), alike = counted(solid.map((i) => worded(lines[i]))), again = (l) => alike.get(worded(l)) > 2
    // Where some of them have a name and some have none, nothing tells whose name stands beside a price. "View details" on every card is no name.
    const named = (r) => lines.slice(r.i, r.to + 1).some((l) => (PRICE.test(l) ? !cost(l) && !tagged(l) : called(l) || (!usable(l) && /\p{L}{2}/u.test(l) && often.get(bone(l)) === 1)) && !again(l))
    const words = (r) => lines.slice(r.i, r.to + 1).filter((l) => !usable(l) && !counts(clean(l)) && !(PRICE.test(l) && (cost(l) || tagged(l)))).map((l) => bone(worded(l))).filter((t) => /\p{L}{2}/u.test(t) && !LABELS.test(t.replace(/[^\p{L}\s]/gu, ' ')))
    const sure = (rows, unsure) => {
      const paid = is === 'price' ? rows.filter((r) => r.v.some(([k]) => k === is)) : [], some = (n) => n && n >= paid.length * 0.2 && n < paid.length - 1
      let none = paid.filter((r) => !named(r))
      // "Trail Lamp" can be the name of several goods: their cards begin with it, and no other card says it.
      if (some(none.length)) { const said = new Map(paid.map((r) => [r, words(r)])), on = counted([...said.values()].flatMap((l) => [...new Set(l)])), first = counted([...said.values()].map(([t]) => t)); none = none.filter((r) => { const [t] = said.get(r); return !t || first.get(t) < on.get(t) }) }
      return Object.assign(rows, { unsure: some(none.length) ? 'name' : unsure })
    }
    // Where most of the goods are sold out, two cards stand between two prices.
    if (step < 2 || (step > 11 && steps(gone) > 11)) return { rows: sure(single()), odd: Infinity }
    // From which line to which line each card goes.
    const place = () => {
      // Nothing beyond "Gift cards from $10.00" belongs to them.
      const top = Math.max(-1, ...other.map((r) => r.i).filter((i) => i < key[0].i)), end = Math.min(lines.length, ...other.map((r) => r.i).filter((i) => i > key[0].i)), near = solid.filter((i) => i > top && i < end), at = key.map((r) => near.indexOf(r.i))
      // The last of the cards that begin with their price ends with its name, or with what stands below the names of the others.
      const last = (y) => { const own = new Set(near.slice(at[0], y).map((i) => bone(lines[i]))); let to = near.findIndex((i, j) => j > y && look(lines[i]) === extra.turned); while (to > 0 && to + 1 < near.length && own.has(bone(lines[near[to + 1]]))) to++; return Math.max(y, to) }
      // Below its name, "Sold out" stands in the place of the next price.
      const till = (y, to) => { let met = false; for (let j = y + 1; j <= to; j++) { if (met && NONE.test(clean(lines[near[j]]))) return j - 1; met ||= look(lines[near[j]]) === extra.turned } return to }
      const { list, unsure } = extra.turned && is === 'price' ? { list: at.map((y, k) => [y, till(y, k + 1 < at.length ? at[k + 1] - 1 : last(y))]) } : ranges(near.map((i) => said[i]), at, is === 'price')
      // "$0.64 / 100 g" below the price belongs to it. Above it, that is only sure if the first card has one as well: else it may be the end of the card before.
      const reach = new Map(key.map((r) => [r.i, [r.i, r.i]]))
      for (const [i, of] of extra) { const r = reach.get(of); if (r) { r[0] = Math.min(r[0], i); r[1] = Math.max(r[1], i) } }
      const early = list.length > 0 && reach.get(key[0].i)[0] < key[0].i, own = list.map(([x, y], k) => { const [a, b] = reach.get(key[k].i); return [extra.sure && lines.slice(a + 1, b).some(look) ? a : early ? Math.min(near[x], a) : near[x], Math.max(near[y], b)] })
      // Where a card says its price above and below its name, what stands above the first one is of another card, such as one that is sold out. No card begins before the one above it ends.
      own.forEach((o, k) => { if (k) o[0] = Math.max(o[0], own[k - 1][1] + 1) })
      return { own, unsure }
    }
    const taken = []
    let { own, unsure } = place()
    // Neither is it where its name stands in front of its price, theirs do not, and no other name stands around it.
    const titles = counted(lines.filter((l) => /^#/.test(l)).map(sign)), nameless = key.filter((r) => cost(lines[r.i]) || again(lines[r.i])).length > key.length * 0.6
    // What nearly all of the goods on this page have: a picture, bold letters, a link, the same kind of address, such as "/shop/yara".
    const marks = ([a, b]) => { const l = said.slice(a, b + 1), t = l.join('\n'); return new Set([...(l.some(leads) ? ['link'] : []), ...(t.match(/!\[|\*\*|^#/gm) || []), ...Array.from(t.replace(/!\[[^\]]*\]\([^\s)]*/g, '').matchAll(/\]\((?:https?:\/\/[^\s)/]*)?([^\s)?#]*)\/[^\s)/?#]/g), (m) => m[1].replace(/\d+/g, '#')).filter(Boolean)]) }
    const usual = () => [...counted(own.flatMap((x) => [...marks(x)]))].filter(([, n]) => n >= own.length * 0.8).map(([m]) => m)
    // What lies in the cart of the shop is none of its goods: a bare amount beside "Your cart" or "0 items", or above the heading of the page. In "Yara", "$18.40", "Cart" it is the price of Yara.
    const carted = (k) => {
      const { i } = key.at(k), none = !/[1-9]/.test(clean(lines[i])), n = solid.indexOf(i), [up, down] = [n - 1, n + 1].map((x) => { const l = lines[solid[x]] || ''; return CART.test(says(l)) && (none || !/^\W*0/.test(says(l))) && often.get(bone(l)) <= Math.max(2, key.length / 2) }), named = (j) => (up ? j > i : !down || j < i) && /\p{L}/u.test(lines[j]) && !NOISE.test(says(lines[j]))
      if (!cost(lines[i]) || !(up || down || (!k && lines.slice(i, key[1].i).some((l) => /^#/.test(l) && titles.get(sign(l)) === 1)))) return false
      return none || unsure === 'name' || !lot(own.at(k)[0], own.at(k)[1] + 1).some((j) => j !== i && named(j))
    }
    const alone = (k) => {
      if (is === 'price' && own.length > 3 && carted(k)) return true
      // "4.8 stars (12,000)" without a name is what people say of the shop.
      if (is !== 'price' || own.length < 5) return own.length > 4 && lot(own.at(k)[0], own.at(k)[1] + 1).every((j) => !lines[j].trim() || counts(clean(lines[j])))
      const { i } = key.at(k), l = clean(lines[i]), common = usual(), has = (range) => { const mine = marks(range); return common.every((m) => mine.has(m)) }
      if ((/^\W*\p{L}/u.test(l) && LABELS.test(l.split(AMOUNT)[0])) || often.get(bone(lines[i])) > 2 || (common.some((m) => !/^(?:\*\*|link)$/.test(m)) && has([i, i]))) return false
      // Its name can stand on its picture as well.
      const [top, b] = own.at(k), a = top + 1 + lines.slice(top, i).findLastIndex((x) => SPENT.test(x) && !PRICE.test(x)), near = solid.filter((j) => j >= a && j <= b && j !== i), only = (x) => near.filter((j) => worded(lines[j]) === x).length === alike.get(x)
      return (nameless && (!near.some((j) => look(lines[j]) && only(worded(lines[j]))) || (unsure === 'name' && from(l)))) || (from(l) && !has([a, b]))
    }
    for (const [end, drop] of [[-1, 'pop'], [0, 'shift']]) {
      const n = taken.length
      while (alone(end)) { own[drop](); taken.push(key[drop]()) }
      // Where the others begin and end is only clear without it.
      if (taken.length > n) { other.push(...taken.slice(n)); ({ own, unsure } = place()) }
    }
    // Where the goods end with their rating and one more stands above them, the last one can be that of the shop as well, and the other way round. Only what looks like none of the others, or what another line keeps apart from them, is surely none of theirs.
    for (const { i } of is === 'price' ? [] : taken) {
      const up = i < key[0].i, [a, b] = up ? [i, own[0][0]] : [own.at(-1)[1], i]
      if ((up ? own.at(-1)[1] === key.at(-1).i : own[0][0] === key[0].i) && often.get(bone(lines[i])) > 1 && !lines.slice(a + 1, b).some((l) => l.trim())) unsure = 'name'
    }
    const [{ rows: cards } = {}] = entries(lines, Object.assign([own], { guessed: true }), asks)
    return cards ? { rows: sure(cards, extra.doubt ? 'name' : extra.sure ? '' : unsure), odd: odd(own, unsure) } : { rows: sure(single()), odd: Infinity }
  }
}
// "4.5 out of 5 stars (1,204)", "318 reviews". In "Yara 4.2 out of 5 stars" the name stands beside it.
const RATES = /(?<!\p{L})(?:rat(?:ed|ings?)|reviews?|scores?|votes?|stars?|average|avg|(?:verified |happy )?(?:customers?|guests?|buyers?|travell?ers?|users?|people|readers?|members?)|global|overall|excellent|(?:very )?good|great|superb|fabulous|exceptional|wonderful|outstanding|out|of|based|on|from|by|with|and|no|yet|sterne?n?|bewertung(?:en)?|kunden\p{L}*|von|aus|basierend|auf|sehr gut|gut|hervorragend|ausgezeichnet|read|see|all|view|show|write|a)(?!\p{L})/giu
const rated = (l) => l.length < 90 && !usable(l) && !/\p{L}{2}/u.test(plainly(l).replace(RATES, ' ')) && values(l).some(([k]) => /^(?:star|rating|review|vote)s?$/.test(k))
// "4 people", "In stock" and "12 reviews" tell no names.
const counts = (l) => /^\W*\d[\d.,]*\s?\p{L}+\W*$/u.test(l) || BADGE.test(l) || rated(l)
// What stands beside the amount in the cart of the shop. "Basket" alone can be the name of one of its goods.
const CARTS = String.raw`(?:(?:(?:the|your|my|mini|shopping|view|open|ihr|dein|zum) )*(?:cart|warenkorb)(?: (?:sub-?)?total)?|(?:your|my|view) (?:bag|basket)|(?:estimated |order |sub-?)total|zwischensumme|check ?out)(?: is empty| ist leer)?`, CART = new RegExp(`^\\W*(?:${CARTS}|0(?: (?:items?|products?|artikel))?)\\W*$`, 'iu')
// What only stands around a list: "24 products", "Sort by price", "Help".
const NOISE = new RegExp(String.raw`^\W*(?:(?:sort|order)(?:ed)?\b.{0,30}|filters?|refine|menu|home|search|help|price|all|(?:show|view|display)\p{L}* .{0,40}|(?:\d[\d.,]*|no) (?:results?|products?|items?|entries|offers?|listings?|artikel|produkte|ergebnisse)\b.{0,20}|(?:next|previous|prev|newer|older|last|first)(?: (?:page|posts|entries|products|items|articles|stories))?|page \d.{0,12}|(?:©|\(c\)|copyright\b).{0,60}|(?:about|contact|follow|join)(?: us)?|(?:privacy|cookies?|terms|legal|imprint|impressum|datenschutz|agb|kontakt)\b.{0,30}|sign (?:in|up|out)|log ?(?:in|out)|register|subscribe|newsletter|careers|jobs|faqs?|(?:nächste|vorherige) seite|weiter|zurück|startseite|suche|hilfe|anmelden|über uns|${CARTS})\W*(?:\[\d+\])?$`, 'iu')
// What stands in the place of a value.
const NONE = /^[*_]{0,2}(?:sold out|out of stock|(?:currently |temporarily )?(?:not available|unavailable)|n\/a|tba|tbd|coming soon|(?:price )?(?:on|upon) request|(?:call|ask|contact us|see (?:cart|website)) for (?:the )?price|see price in cart|no (?:price|rating|review|comment|vote)s?(?: yet)?|ausverkauft|(?:preis )?auf anfrage|nicht verfügbar)[.!]?[*_]{0,2}$/iu
// The words of a line without its numbers, and what kind of line it is.
const PICTURE = /^(?:\[?!\[[^\]]*\]\([^)]*\)(?:\]\([^)]*\))?\s*)+$/
const says = (l) => clean(plainly(l).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'))
// Without the marks of headings, entries and bold letters as well.
const bald = (l) => says(l).replace(/^(?:#+|[-*+•]) |\*\*/g, '')
// What a line says besides its prices. "Room 1" and "Room 2" are two names, and "Add to cart" on every card is none.
const worded = (l) => says(l.replace(COSTS, ' '))
// Which lines are the only ones of their kind. lists: the lines that belong together. "Nova 5" and "Nova 6" are as well. "Room for 2 people" stands on several cards, and between "Pack of 2" and "Pack of 6" there is always another name.
function tally(lists) {
  const n = counted(lists.flatMap((l) => [...new Set(l.map(bone))])), kinds = new Map()
  let own = 0
  for (const x of lists.flat()) {
    const b = bone(x), k = kinds.get(b) || { says: new Set(), twos: 0, apart: 0, own }
    if (n.get(b) === 1) own++
    if (k.says.size) { k.twos++; k.apart += own > k.own }
    kinds.set(b, Object.assign(k, { says: k.says.add(worded(x)), own }))
  }
  return (l) => { const b = bone(l), k = kinds.get(b); return n.get(b) === 1 || (!!k && /\p{L}[-.\s]{0,2}\d/u.test(worded(l)) && !values(l).some(([unit]) => unit in SAME.time) && n.get(b) <= k.says.size && k.apart < k.twos * 0.8) }
}
const bone = (l) => { const t = plainly(l); return WHEN.test(t) ? '(day)' : clean(t).replace(/\d[\d.,]*/g, '#').replace(/(?<=\p{L}{2})s(?!\p{L})/gu, '').toLowerCase() }
// What a line is: a heading of some size, words in bold letters, other words, a link, a picture.
const linked = (l) => { const m = LINKED.exec(l); return !!m && (!m[1] || BADGE.test(m[1])) }
// "Sold out **[Moss](/x/moss)**", "[Moss Sold out](/x/moss)": what else is said on such a line.
const SPENT = /(?<!\p{L})[*_]{0,2}(?:sold out|out of stock|(?:not |un)available|ausverkauft|nicht verfügbar)[*_]{0,2}(?!\p{L})/iu, spent = (l) => l.length < 200 && SPENT.test(l) && !PRICE.test(l) && !NONE.test(clean(plainly(l))) && !talks(clean(l))
const sign = (l) => (l === '[...]' ? 'gap' : ENDS.test(l) ? 'end' : PICTURE.test(l) ? 'picture' : BEGINS.test(l) ? 'begin' : linked(l) ? 'link' : sort(l) + (/^#+/.exec(l)?.[0] || (/^\*\*[^*]+\*\*$/.test(l) ? ' bold' : '')))
// For each line the first and the last one of the link that it stands in, where a link goes around several lines or is all of one.
const rings = (lines) => {
  const out = new Array(lines.length)
  let from = -1
  lines.forEach((l, i) => {
    if (BEGINS.test(l)) from = i
    else if (from >= 0 && ENDS.test(l)) { out.fill([from, i], from, i + 1); from = -1 } else if (from < 0 && /^\[.*\]\([^()\s]*\)/.test(l)) out[i] = [i, i]
  })
  return out
}
const lot = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_x, i) => from + i)
// From which line to which line every card goes. at: the line with the value of each card. unsure: the page has ratings, and nothing tells whose they are.
// walls: lines that are a whole card each. none: which of the cards at these lines are sold out.
function ranges(given, at, price, all, walls, none) {
  const off = given.flatMap((l, i) => (spent(l) ? [i] : [])), lines = off.length ? given.map((l) => (spent(l) ? l.replace(SPENT, ' ').trim() : l)) : given
  const end = at.at(-1)
  // What stands between two values belongs partly to the card above it and partly to the one below it. Above the first value and below the last one stand only the lines of that card, and others.
  const runs = at.slice(1).map((y, k) => lot(at[k] + 1, y)), reach = Math.max(...runs.map((r) => r.length)) + 2, over = lot(Math.max(0, at[0] - reach), at[0]).reverse(), under = lot(end + 1, Math.min(lines.length, end + 1 + reach))
  const kind = new Map(), text = new Map(), say = (i) => says(lines[i])
  // A link around each card says itself where it begins and where it ends. That holds if nothing stands beside these links.
  const ring = rings(lines), held = at.map((y) => ring[y])
  if (held.every(Boolean) && new Set(held).size === at.length && !lot(held[0][0], held.at(-1)[1]).some((i) => !ring[i] && /[\p{L}\d]/u.test(lines[i]) && !NOISE.test(say(i)))) return { list: held }
  for (const i of [...runs, over, under].flat()) { kind.set(i, walls?.has(i) ? 'gap' : sign(lines[i])); text.set(i, `${kind.get(i)} ${bone(lines[i])}`) }
  // "4 stars", "4 stars (201)" and "4 stars, 201 reviews" are the same part of the cards, unless most of them have two of these. Above the first value and below the last one, one of two can be that of the shop.
  const stars = new Map([...text].map(([i, t]) => [t, i])), holds = (t) => runs.filter((r) => r.some((i) => text.get(i) === t))
  for (const [t, i] of stars) if (!rated(lines[i]) || !values(lines[i]).some(([k]) => /^(?:star|rating)s?$/.test(k))) stars.delete(t)
  const [usually, ...others] = [...stars.keys()].map((t) => ({ t, on: holds(t) })).sort((a, b) => b.on.length - a.on.length)
  for (const { t, on } of others) if (on.length ? on.filter((r) => usually.on.includes(r)).length <= on.length / 2 : [...over, ...under].filter((i) => stars.has(text.get(i))).length < 2) for (const [i, x] of text) if (x === t) { text.set(i, usually.t); kind.set(i, kind.get(stars.get(usually.t))) }
  const seen = counted([...runs, over, under].flatMap((r) => [...new Set(r.map((i) => text.get(i)))]))
  // "View Yara" and "View Orin" are another part of the cards than "Yara" and "Orin", which can be lines of the same kind: after the first word, most of them say what another line says.
  const opens = (i) => say(i).split(' ')[0].toLowerCase(), lead = (i) => (/^(?:words|link)/.test(kind.get(i)) ? `${kind.get(i)} (${opens(i)})` : ''), led = new Map(), told = new Set([...at, ...runs.flat()].map((i) => bald(lines[i].replace(COSTS, ' '))))
  for (const r of runs) for (const i of r) { const k = lead(i), l = led.get(k) || { runs: new Set(), n: 0, again: 0 }; l.runs.add(r); l.n++; l.again += told.has(bald(lines[i]).replace(/^\S+ /, '')); led.set(k, l) }
  for (const [k, l] of led) if (k && l.runs.size >= runs.length * 0.6 && l.again >= l.n * 0.6) for (const i of kind.keys()) if (lead(i) === k) kind.set(i, k)
  // The parts of the cards, and in each run the lines that are this part. Where nearly every run has as many headings, or as many lines of words, the first one of each is one part, and the second one another.
  const parts = [], add = (lists, loose, word) => { const own = lists.flat(), texts = own.map((i) => text.get(i)), same = word || most(texts); if (own.length) parts.push({ lists, own, loose, kind: kind.get(own[0]), texts: new Set(texts.filter((t) => seen.get(t) > 1)), same: (word || (own.length > 1 && texts.filter((t) => t === same).length >= own.length * 0.6)) && same }) }
  // Two names between two values: one of these cards has no value, such as a story without comments. What a card looks like, the others tell.
  const kinds = [...new Set(runs.flat().map((i) => kind.get(i)))].filter((k) => k !== 'gap'), much = (r, k) => r.filter((i) => kind.get(i) === k).length, usual = new Map(kinds.map((k) => [k, most(runs.map((r) => much(r, k)))]))
  // Where a link leads to, without what is different for each of the goods.
  const leads = (i) => /\]\(([^\s)]*)/.exec(lines[i])?.[1].replace(/[^/?#]*(?=\/?(?:[?#]|$))/, '*').replace(/\d+/g, '#')
  const unlike = ({ of }) => { const l = of.flat(); return !l.some((i) => counts(say(i))) && new Set(l.map(say)).size > l.length * 0.9 }
  const alone = runs.filter((r) => !kinds.some((k) => !/^words/.test(k) && usual.get(k) && much(r, k) >= 2 * usual.get(k))), sole = alone.length < runs.length / 2 ? runs : alone
  const part = (is) => runs.filter((r) => r.some(is)).length / runs.length, times = counted(runs.flat().map(say))
  const few = (l) => l.filter((x) => x.length).length < l.length / 2
  for (const k of kinds) {
    const own = sole.map((r) => r.filter((i) => kind.get(i) === k)), n = most(own.map((l) => l.length))
    // A heading that few of the cards have stands over several of them.
    if (/^heading/.test(k) && (part((i) => kind.get(i) === k) < 0.5 || (part((i) => kind.get(i) === k) < 0.7 && kinds.some((b) => b !== k && part((i) => kind.get(i) === b && times.get(say(i)) === 1) > 0.8)))) continue
    const still = (l) => { const at = new Map(); l.forEach((r) => r.forEach((i, j) => { const t = text.get(i); if (seen.get(t) > 1) at.set(t, at.get(t) || []).get(t).push(j) })); const all = [...at.values()]; return all.reduce((n, js) => { const own = most(js); return n + js.filter((j) => j !== own).length }, 0) <= all.flat().length * 0.1 }
    const steady = (j) => kinds.every((b) => { const first = sole.flatMap((r, x) => { const i = r.find((i) => kind.get(i) === b); return i === undefined || b === k || own[x].length !== n ? [] : [own[x][j] < i] }), yes = first.filter(Boolean).length; return Math.min(yes, first.length - yes) <= first.length * 0.1 })
    if (n && own.filter((l) => l.length === n).length >= own.length * 0.8 && lot(0, n).every(steady) && still(own.filter((l) => l.length === n))) { for (const j of lot(0, n)) add(own.map((l) => (l.length === n ? [l[j]] : []))); continue }
    // Else "Add to cart" and "Room for 4 people" tell by their words what they are, and what is said only once is the name or a line beside it. So are "Moss 1" and "Moss 4": no two of them are the same, and they stand where the other names are missing.
    const often = [...new Set(own.flat().map((i) => text.get(i)).filter((t) => seen.get(t) > 1))].map((t) => { const of = own.map((l) => l.filter((i) => text.get(i) === t)), to = new Set(of.flat().map(leads)); return { t, of, at: of.flatMap((l, j) => (l.length ? [j] : [])), to: to.size === 1 && [...to][0] } }), apt = often.filter(unlike)
    let best
    // On a long page a few of them are enough to begin with.
    for (const start of [{ t: '', of: own.map((l) => l.filter((i) => !(seen.get(text.get(i)) > 1))) }, ...apt.slice(0, 12)]) {
      const used = new Set([start.t]), names = start.of.map((l) => [...l]), to = most(names.flat().map(leads).filter(Boolean))
      // The one that fills the most places without a name, and as few as possible that have one.
      const next = () => apt.filter((x) => !used.has(x.t)).map((x) => { const gaps = x.at.filter((j) => !names[j].length).length; return { x, gaps, n: 2 * gaps - x.at.length } }).filter(({ x, gaps, n }) => (to && x.to === to) || (gaps && n >= 0)).sort((a, b) => b.n - a.n || seen.get(b.x.t) - seen.get(a.x.t) || /#$/.test(b.x.t) - /#$/.test(a.x.t))[0]?.x
      for (let x; (x = next()); used.add(x.t)) x.at.forEach((j) => names[j].push(...x.of[j]))
      const all = names.filter((l) => l.length).length
      if (!best || all > best.all) best = { all, used, names: names.map((l) => l.sort((a, b) => a - b)) }
      if (all === names.length) break
    }
    for (const { t, of } of often) if (!best.used.has(t)) add(of, false, t)
    if (!few(best.names)) add(best.names, k === 'words')
  }
  // What the cards are if some of them are sold out. single: the share of the values with just one name between them, which must not be less then.
  const spare = (single) => {
    const put = (more) => { const both = [...at, ...more].sort((a, b) => a - b), r = ranges(lines, both, price, true, walls, new Set(more)); return r.list.length ? { ...r, list: at.map((y) => r.list[both.indexOf(y)]) } : { single: -1 } }, own = (l) => new Set(l.map((i) => lines[i].replace(COSTS, ' '))).size > l.length * 0.6
    // "Pell Sold out" stands in the place of "Yara $18.40".
    if (price && !all && !walls && off.length && own(at) && own(off)) { const r = put(off); return r.list ? r : { list: at.map((y) => [y, y]), single } }
    // "Sold out [Moss](/x/moss)" is a card of its own if more of the others have just one name then.
    if (price && !walls && off.length) { const r = ranges(lines, at, price, all, new Set(off)); if (r.single > single) return r }
    // Else "Sold out" stands in the place of a price.
    const empty = (i) => NONE.test(say(i)) && /rating|review|comment|vote/i.test(say(i)) !== price, gone = all ? [] : [...over, ...runs.flat(), ...under].filter(empty)
    if (!gone.length) return
    for (const d of [-1, 1]) for (let i = (d < 0 ? Math.min : Math.max)(at[0], end, ...gone) + d, n = reach; n > 0 && i >= 0 && i < lines.length; i += d, n--) if (empty(i)) { gone.push(i); n = reach + 1 }
    const r = put(gone)
    if (r.single >= single) return r
  }
  // A text with numbers in it has no cards: nothing stands in each of them.
  if (!parts.some((p) => p.same || p.lists.filter((l) => l.length === 1).length > sole.length / 2)) return spare(0) || { list: [] }
  // They are sorted by which one of two comes first where a card has both, and else by how far down they stand.
  const mean = new Map(parts.map((p) => [p, p.lists.reduce((n, l, k) => n + l.reduce((m, i) => m + (i - sole[k][0]) / sole[k].length, 0), 0) / p.own.length]))
  const before = (a, b) => a.lists.reduce((n, l, k) => n + l.reduce((m, i) => m + b.lists[k].reduce((x, j) => x + Math.sign(j - i), 0), 0), 0) || mean.get(b) - mean.get(a), score = new Map(parts.map((a) => [a, parts.filter((b) => b !== a && before(b, a) > 0).length]))
  parts.sort((a, b) => score.get(a) - score.get(b))
  const full = lot(1, parts.length + 1), of = (o) => parts[o - 1], place = new Map(full.flatMap((o) => of(o).own.map((i) => [i, o])))
  // Its name: the headings or the links that are not the same in the others, or else the lines that are not. "In stock", "Only 2 left" and "Was $21" tell no names.
  const differ = (is) => { const l = full.filter((o) => is(of(o)) && of(o).own.filter((i) => PRICE.test(fresh(lines[i])) || tagged(lines[i])).length < of(o).own.length / 2 && new Set(of(o).own.map(say)).size > Math.max(1, of(o).own.length * 0.6) && of(o).lists.filter((x) => x.length).length >= sole.length * 0.8); return l.length > 0 && new Set(l) }, talk = (p) => p.own.filter((i) => talks(lines[i])).length > p.own.length / 2
  const dull = (p) => p.own.filter((i) => NOISE.test(say(i))).length > p.own.length / 2, words = (p) => /^words(?! bold)/.test(p.kind) && !talk(p) && !dull(p), many = (p) => new Set(p.own.map((i) => text.get(i))).size > 1, link = (p) => /^link/.test(p.kind) && !dull(p)
  // "12 reviews" is no name.
  const clear = differ((p) => /^heading/.test(p.kind)) || differ((p) => link(p) && (many(p) || /^\p{L}/u.test(say(p.own[0])))) || differ((p) => /^words bold/.test(p.kind) && unlike({ of: p.lists })) || differ((p) => words(p) && many(p) && unlike({ of: p.lists })) || differ((p) => unlike({ of: p.lists }) && (many(p) || /^\p{L}/u.test(say(p.own[0])))), names = clear || new Set(full.filter((o) => !of(o).same).slice(0, 1))
  // The addresses of the names begin alike on most sites, and "Sign up" above them leads elsewhere.
  const base = (i) => /\]\(([^\s)]*)/.exec(lines[i])?.[1].replace(/[^/]*\/?$/, '').replace(/\d+/g, '#'), bases = [...names].flatMap((o) => of(o).own.map(base)), stem = bases.filter((b) => b === most(bases)).length >= bases.length * 0.8 ? most(bases) : undefined
  const single = clear ? runs.filter((r) => r.filter((i) => names.has(place.get(i))).length === 1).length / runs.length : 0, better = spare(single)
  if (better) return better
  const size = (i) => say(i).split(/\s+/).length, room = new Map(parts.map((p) => { const l = p.own.map(size), min = Math.min(...l), max = Math.max(...l); return [p, [2 * min - max - 1, 2 * max - min + 1]] })), odd = (i, o) => { const [from, to] = room.get(of(o)); return size(i) < from || size(i) > to }
  // How well a line fits to a part: by its words, or at least by its kind. "All" and "24 books" can be the name of a row, and more often stand over a list. "View Yara" is a button, unless most of the names begin like that.
  const begun = new Map(parts.map((p) => [p, most(p.own.map(opens))])), known = (i, o) => of(o).texts.has(text.get(i)), fit = (i, o) => (kind.get(i) !== of(o).kind ? 0 : known(i, o) ? 2 : (of(o).same && !names.has(o)) || full.some((x) => known(i, x)) || BADGE.test(lines[i]) || rated(lines[i]) ? 0 : WHOLE.test(say(i)) || counts(say(i)) ? 0.5 : NOISE.test(say(i)) && opens(i) !== begun.get(of(o)) ? 0 : talks(lines[i]) !== talk(of(o)) || odd(i, o) ? 0.5 : 1)
  // Which parts these lines are, as many as can be found in their order. Some cards go without one of them, others have one more, such as "Sale", and between two values there can be cards without one. But each has a name. turn: in which of these cards a line stands, counted from the first line on.
  const wall = (i) => /^(?:heading|gap)/.test(kind.get(i))
  // So much more has to be explained by one more card. Plain words are less sure to be a name than a heading, a link or bold letters.
  const toll = [...names].some((o) => !/^words(?! bold)/.test(of(o).kind)) ? 3 : 4
  const follow = (l, order, tail) => {
    let best = { n: -1 }
    for (let turns = 1; ; turns++) {
      // found: the best way for the first part, for the first two, and so on.
      const all = lot(0, order.length * turns).map((x) => ({ o: order[x % order.length], turn: Math.floor(x / order.length) }))
      let found = all.map(() => ({ n: 0 }))
      for (const i of l) {
        const fits = order.map((o) => (tail === undefined && stem !== undefined && names.has(o) && base(i) !== stem ? Math.min(0.5, fit(i, o)) : fit(i, o)))
        if (tail === undefined && wall(i) && !fits.some(Boolean)) break
        let top = { n: 0 }
        found = found.map((had, j) => { const { o, turn } = all[j], f = fits[j % order.length], up = found[j - 1] || { n: 0 }, more = f && tail !== undefined && of(o).loose && had.o === o && had.turn === turn ? { n: had.n + f, o, i, turn, fits: f, up: had } : had, n = f && f + (names.has(o) && f >= 1 ? 2 : 0), now = n ? { n: up.n + n, o, i, turn, fits: n, up } : up; return (top = [had, more, top, now].reduce((a, b) => (b.n > a.n ? b : a))) })
      }
      const n = found.at(-1).n - (turns - 1) * toll
      if (n < best.n - 0.3) return best
      best = { n, turns, way: [] }
      for (let x = found.at(-1); x?.o; x = x.up) best.way.unshift(x)
    }
  }
  // Where a card ends: at the place that explains best what stands above the first value, below the last one, and beside the headings between them.
  // share: how many of the cards have a part.
  const share = full.map((o) => (of(o).lists.filter((l) => l.length).length + 0.5) / (sole.length + 1))
  const chance = (l, is) => full.reduce((n, o) => n + (is(o) ? Math.log(l.some((x) => x.o === o) ? share[o - 1] : Math.min(names.has(o) ? 0.02 : 1, 1 - share[o - 1])) : 0), 0), front = (o) => /^(?:begin|picture)/.test(of(o)?.kind)
  // From a value on stands the rest of its own card. What goes on behind it is a card without a value, as one in ten is, or has nothing to do with the list.
  const other = (x) => Math.log((names.has(x.o) ? x.fits > 3 || stem !== undefined : x.fits > 1) ? 0.03 : 0.3)
  const weigh = (way, own) => { const l = [[]]; for (const x of way) if (x.fits >= 1) (l[x.turn + !own(x.o)] ||= []).push(x); return l.reduce((n, g) => n + Math.max(Math.log(0.1) + chance(g, () => true), g.reduce((m, x) => m + other(x), 0)), chance(l.shift(), own)) }
  const back = [...full].reverse(), up = follow(over, back).way, down = follow(under, full).way, ups = [up], downs = [down]
  for (const r of runs) { const walls = r.filter((i) => /^heading/.test(kind.get(i)) && !full.some((o) => fit(i, o))); if (walls.length) { downs.push(follow(r.filter((i) => i < walls[0]), full).way); ups.push(follow(r.filter((i) => i > walls.at(-1)).reverse(), back).way) } }
  const name = Math.max(...names), far = (f) => new Set(sole.flatMap((r) => { const i = r.findLast((i) => place.get(i) === name); return i === undefined ? [] : [f(i, r)] })).size, near = far((i, r) => r.at(-1) - i) === 1 && far((i, r) => i - r[0]) > 1
  // "[" and "](address)" stand around a whole card.
  const shut = full.findLast((o) => of(o).kind === 'end') || 0, open = shut && /\[$/.test(lines[of(shut).own[0]]) ? shut + 1 : full.find((o) => of(o).kind === 'begin' && o > shut) || full.length + 1, around = shut && open <= full.length
  // ends: how well it explains all that if a card ends with this part. Most cards begin with their picture or their name, and some with their value.
  const picture = full.find((o) => front(o) && share[o - 1] > 0.5), top = Math.min(...names), start = (t) => Math.log(t + 1 === (picture || top) || (t + 1 === top && names.has(picture - 1)) ? 1 : t === full.length && !picture ? 0.4 : 0.2)
  // Where nothing else tells it, "$18" right below "Was $21" is on the same card.
  const splits = (t) => lines.some((l, i) => place.get(i) <= t && place.get(i + 1) > t && PRICE.test(l) && cost(lines[i + 1]))
  // What is sold out has no price for a part either.
  const costs = none ? full.filter((o) => of(o).own.every((i) => PRICE.test(lines[i]))) : [], bad = (t) => costs.reduce((n, o) => n + of(o).own.filter((i) => none.has(o > t ? at.find((y) => y > i) : at.findLast((y) => y < i))).length, 0)
  const ends = [0, ...full].map((t) => (around && (t < shut || t >= open) ? -Infinity : 3 * -bad(t) + ups.reduce((n, w) => n + weigh(w, (o) => o > t), 0) + downs.reduce((n, w) => n + weigh(w, (o) => o <= t), 0) - (near && t >= name ? 0.7 : 0) - (splits(t) ? 0.1 : 0))), sums = ends.map((n, t) => n + start(t))
  const even = (l, o) => { const best = (is) => Math.max(-Infinity, ...l.filter((_n, t) => is(t))); return Math.abs(best((t) => t < o) - best((t) => t >= o)) < 1.1 }
  let tail = sums.indexOf(Math.max(...sums)), head = tail + 1, unsure = even(sums, top) ? 'name' : ''
  // A rating that may belong to the card above it as well as to the one below is left out, which is better than a wrong name.
  const past = (o) => [...names].some((x) => (o > tail ? x > tail && x < o : x <= tail && x > o))
  for (const o of full.filter((o) => of(o).same && rated(lines[of(o).own[0]]) && even(ends, o) && !past(o))) [tail, head, unsure] = [Math.min(tail, o - 1), Math.max(head, o + 1), unsure || 'rating']
  // Each line between two values belongs to one of the two cards, or to a card without a value between them. No card goes beyond a heading that stands over several of them.
  const cut = runs.map((r, k) => {
    const { way, turns } = follow(r, full, tail), borders = r.filter((i) => wall(i) && !way.some((x) => x.i === i))
    const above = way.filter((x) => !x.turn && x.o <= tail && !(x.i > borders[0])).map((x) => x.i), below = way.filter((x) => x.turn === turns - 1 && x.o >= head && !(x.i < borders.at(-1))).map((x) => x.i)
    return [above.at(-1) ?? at[k], below[0] ?? at[k + 1]]
  })
  const mine = (used, is) => used.filter((x) => !x.turn && is(x.o)).map((x) => x.i)
  // The first price stands below "Was $21" like all the others, but below no name. The last one stands below a name, and not below "Was $21": it is no card, and the names may belong to the prices above them.
  const sure = ({ way, turns }) => new Set(way.filter((x) => x.turn === turns - 1 && x.fits >= 2 && x.o >= head).map((x) => x.o)), first = sure({ way: up, turns: 1 }), last = sure(follow(runs.at(-1) || [], full, tail)), named = (l) => [...l].some((o) => names.has(o))
  if (price && !named(first) && named(last)) unsure = 'name'
  return { list: at.map((y, n) => [n ? cut[n - 1][1] : Math.min(y, ...mine(up, (o) => o >= head)), n < runs.length ? cut[n][0] : Math.max(y, ...mine(down, (o) => o <= tail))]), unsure, single }
}
// "Showing 8 of 57 products", "Page 1 of 3": the page itself says that there is more.
const OF = /(?:(\d[\d.,]*)\s?(?:-|–|to|bis)\s?)?(?<![\d.,])(\d[\d.,]*)\s?(?:of|von|out of)\s(?:about |over |more than |~|ca\.? )?(\d[\d.,]*)(?![\d.,]*\s?(?:%|stars?|points?|sterne|people|users|found))/iu
const NOTED = /(?<!\p{L})(?:show\p{L}*|results?|products?|items?|entries|view\p{L}*|display\p{L}*|pages?|seite|loaded|listings?|offers?|ergebnisse|artikel|produkte|zeige\p{L}*)(?!\p{L})/iu
const count = (s) => +s.replace(/[.,]/g, '')
function more(lines, rows) {
  const from = rows[0].i, to = Math.max(rows.at(-1).to, rows.at(-1).i)
  for (let i = Math.max(0, from - 12); i < Math.min(lines.length, to + 7); i++) {
    if ((i >= from && i <= to) || usable(lines[i]) || lines[i].length > 90) continue
    const m = OF.exec(clean(lines[i])), n = m && count(m[2]) - (m[1] ? count(m[1]) - 1 : 0)
    if (m && count(m[3]) > count(m[2]) && (NOTED.test(lines[i]) || Math.abs(n - rows.length) < 2)) return true
  }
  // "More mugs" right behind the last one. "More about us" is something else.
  let end = to + 1
  while (usable(lines[end])) end++
  return /^(?:more|further|older|weitere|mehr) (?!about|info|from|like|on|in|details?|options?|help|stories|news|ways|to|than|über|von)\p{L}+(?: \p{L}+)?\s?\[\d+\]$/iu.test(lines[end] || '')
}
// Whether a list goes on behind a button of the page. "Show more" stands below its list, the arrow to the next page also above it. A heading between them says that it belongs to something else.
// all: the page itself says that it is only one of several.
const open = (lines, rows, ends) => rows.length > 0 && (ends.some((e) => {
  if (e.all) return true
  const from = rows[0].i, to = Math.max(rows.at(-1).to, rows.at(-1).i), at = e.line
  if (at < from && /\bmore\b/i.test(e.name)) return false
  return !(at < from ? lines.slice(at + 1, from) : lines.slice(to + 1, at)).some((l) => /^#+ /.test(l))
}) || more(lines, rows))
module.exports = { tables, entries, without, cards, open, below, together, label, exceeds, beside, usable, WITHOUT }
