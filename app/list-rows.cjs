'use strict'
// The rows of a page: its tables, the lists whose entries stand on one line, and those whose entries stand on several lines. Each row has its text, its first and last line and its values.
const { COINS, SIGN, INSTEAD, MONTH, clean, cellsOf, values, plain, split, settle, even, numbers } = require('./list-values.cjs')
const { TIME, DATE } = require('./list-request.cjs')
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
  String.raw`shipping|delivery|deliver(?:ed)?|postage|handling|versand\p{L}*|liefer\p{L}*`, String.raw`tax(?:es)?|vat|mwst|gst|steuern?|ust`, String.raw`(?:service |booking |cleaning |resort )?fees?|surcharges?|gebühr(?:en)?|charges?`, 'deposit|kaution|pfand',
  String.raw`sav(?:e|ed|ings?)|discounts?|off|cashback|coupons?|vouchers?|rabatt|gutschein`, String.raw`gift[ -]?wrap(?:ping)?|set-?up|installation|assembly|insurance|tips?|rounding`,
].map((s) => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'giu')), AROUND = [String.raw`(?:shopping )?(?:cart|basket|bag)|checkout|warenkorb`, String.raw`items?|artikel`, String.raw`returns?|orders?|purchases?|bestellung(?:en)?`].map((s) => new RegExp(`(?<!\\p{L})(?:${s})(?!\\p{L})`, 'giu'))
// "Without shipping", "before tax": the request itself wants to have it left out.
const WITHOUT = ((words) => new RegExp(`(?<!\\p{L})(?:without|excluding|excl\\.?|except(?: for)?|before|minus|not (?:counting|including)|ohne)\\s+(?:the\\s+|any\\s+)?(?:${words})(?:(?:\\s+(?:and|or|und|oder)\\s+|,\\s*)(?:${words}))*`, 'giu'))(ADDED.map((re) => re.source).join('|'))
const LITTLE = /(?<!\p{L})(?:free|plus|incl(?:uded|uding|\.)?|excl(?:uded|uding|\.)?|your?|only|just|and|on|over|from|of|the|for|in|with|to|at|per|you|total|more|spend|get|all|a|an|is|are|not|no|up|est(?:imated|\.)?|sales|standard|express|kostenlos(?:e[rns]?)?|zzgl|inkl|ab|und|mit|für)(?!\p{L})/giu
// Whether a line says nothing but that. asks: the request. words: what it has to be about.
const beside = (l, asks, words = [...ADDED, ...AROUND]) => {
  if (l.length > 90 || !/\d/.test(l)) return false
  const by = words.filter((re) => l.search(re) >= 0)
  return by.length > 0 && !by.some((re) => asks.search(re) >= 0) && !/\p{L}/u.test([...ADDED, ...AROUND, LITTLE].reduce((s, re) => s.replace(re, ' '), l.replace(/\[\d+\]/g, ' ')))
}
// "Shipping | $4.90 |" in a bill.
const aside = (name, asks) => name.length > 0 && !SUMS.test(name) && beside(`${name} 1`, asks, ADDED)
const BILL = /(?<!\p{L})(?:items?|products?|articles?|artikel|positions?|descriptions?|invoices?|receipts?|bills?|cart|basket|orders?|checkout|purchases?|rechnung|warenkorb|bestellung|quittung|kassenbon)(?!\p{L})/iu
// "Under $25", "$25 to $50", "$100 & above": two such lines in a row are there to choose from.
const AMOUNT = new RegExp(String.raw`(?:${SIGN})\s?\d[\d.,]*|\d[\d.,]*\s?(?:(?:${SIGN})(?!\p{L})|euros?(?!\p{L})|dollars?(?!\p{L}))`, 'giu')
const STEP = 'under|over|up to|from|below|above|less than|more than|at least|min\\.?|max\\.?|bis|unter|über|ab|von', EDGE = new RegExp(`^[-•*]?\\s*(?:(?:${STEP})\\s*)?#(?:\\s*(?:-|–|—|to|bis|and|und|&|\\+)\\s*(?:#|above|over|up|more|under|below|less|mehr|darüber)?)?$`, 'iu')
const edge = (l = '') => { const s = l.replace(/\s*\[\d+\]/g, '').replace(AMOUNT, '#').trim(); return s !== '#' && /#/.test(s) && !/^[-•*]\s*#$/.test(s) && EDGE.test(s) }
// "A paper cup costs $0.25 more. Card payments from $5."
const talks = (l) => /\p{L}{2,}[.!?]\s+\p{Lu}/u.test(l) || (/\p{L}[.!?]$/u.test(l) && (l.match(/\p{L}+/gu) || []).length > 5)
// A button, a field: what can be used in the row above it.
const usable = (l) => /^\[\d+\] (?!link)/.test(l || '')
// An arrow in front of a number, or in the place before it.
const FALLS = /[▼▾↓⬇🔻🔽]/u, RISES = /[▲▴↑⬆🔺🔼]/u, [FALLING, RISING] = [FALLS, RISES].map((re) => new RegExp(String.raw`${re.source}\uFE0F?\s*(\|\s*)?(?=[${COINS}]?\s?\d)`, 'gu'))
// "24h", "7d %", "52-week high": the name of a column, unless what stands below it is as long as that.
const SPAN = /^\(?(?:last\s+|past\s+)?\d{1,3}[\s-]?(?:h|hrs?|hours?|d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)(?!\p{L})/iu
// "Power | 0 to 100 | Range": a line of names can have a number in it as well, where the rows have numbers under the names that have none.
function names2(h, body) {
  const own = (c, i) => SPAN.test(c || '') && !body.some((x) => SPAN.test(x.c[i] || '')), numeric = (c) => /^[^\p{L}\d]*\d/u.test(c || ''), number = (c, i) => numeric(c) && !own(c, i), at = h.map((c, i) => (body.filter((x) => numeric(x.c[i])).length < body.length * 0.7 ? 0 : number(c, i) ? -1 : /\p{L}/u.test(c) && !INSTEAD.test(c) && !body.some((x) => x.c[i] === c) ? 1 : 0)), n = at.filter((x) => x > 0).length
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
const most = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] }
// The rows of a list without the entry "All", which is none of them.
const apart = (lines, rows) => {
  const x = rows.length > 3 && whole(rows.map((r) => r.text)), [r] = x ? rows.splice(x.at, 1) : []
  if (r) { let line = r.i; while (line < r.to && !lines[line].includes(x.name)) line++; rows.sums = [{ name: x.name, line, text: r.text, sure: true }] }
  return even(rows)
}
// What only stands beside the prices, and prices to choose from.
const extras = (lines, asks) => new Set(lines.flatMap((l, i) => (/\d/.test(l) && !usable(l) && (beside(l, asks) || (edge(l) && (edge(lines[i - 1]) || edge(lines[i + 1])))) ? [i] : [])))
// What only marks an entry, and a line that is a date or a time, are not its name.
const BADGE = /^\W*(?:new|sale|hot|top|deal|offer|limited|popular|trending|sponsored|promoted|ad|exclusive|recommended|featured|best ?seller|(?:sold|sale) out|in stock|out of stock|editor['’]?s (?:choice|pick)|neu|angebot|anzeige|gesponsert)\W*$/iu
const WHEN = new RegExp(`^(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?(?:${TIME}|${DATE}|(?:\\d{1,2}\\.?\\s+)?${MONTH}(?:\\s*\\d{1,2})?)(?:,?\\s+(?:${TIME}))?$`, 'i')
// The cards of a page that has told which lines belong to each of them. lists: from which line to which line every entry goes, for each list of the page.
// known: the tables of the page. A list whose entries are their rows, with nothing but buttons beside them, is one of these tables.
function entries(lines, lists = [], asks = '', known = []) {
  const held = new Set(known.flatMap(({ rows }) => [...rows, ...(rows.sums || []).map((x) => ({ i: x.line, to: x.line }))]).flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => r.i + k)))
  const table = ([from, to]) => { let n = 0; for (let i = from; i <= to; i++) if (lines[i] && !usable(lines[i])) { if (!held.has(i)) return false; n++ } return n > 0 }
  if (held.size) lists = lists.filter((list) => list.filter(table).length < list.length * 0.8)
  if (!lists.length) return []
  // own: the words of a line that are its own, whatever its numbers are: "4 Harbor Road" is, and "3 beds" is not.
  const bone = (l) => clean(l).replace(/^#+ /, ''), core = (l) => bone(l).replace(/\d[\d.,]*/g, '#').replace(/(?<=\p{L}{2})s(?!\p{L})/gu, '').toLowerCase()
  const said = (l) => /\p{L}{2}/u.test(l.replace(AMOUNT, ' ')) && !BADGE.test(l) && !WHEN.test(l), extra = extras(lines, asks)
  const all = lists.map((list) => {
    const own = list.map(([from, to]) => lines.slice(from, to + 1).map((l, i) => ({ l: l.replace(/\s*\|\s*$/, '').replace(/\s*\|\s*/g, ', '), i: from + i })).filter(({ l }) => !usable(l))), often = new Map()
    for (const l of own) for (const x of new Set(l.map((x) => core(x.l)))) often.set(x, (often.get(x) || 0) + 1)
    const rows = own.map((l, i) => {
      // Its name comes first: the heading in it, or else a link, or the first words that are not the same in the others, such as "Sale".
      const few = (x, share) => said(bone(x)) && often.get(core(x)) < Math.max(2, own.length * share)
      let at = [(x) => /^#/.test(x) && said(bone(x)), (x) => /\[\d+\]\s*$/.test(x) && few(x, 0.5), (x) => few(x, 0.3), (x) => said(bone(x))].reduce((n, is) => (n >= 0 ? n : l.findIndex((x) => is(x.l))), -1)
      // "The Harbor at ..." stands in full elsewhere on the card, such as on its picture.
      const cut = at >= 0 && /^(.{4,}?)\s*(?:\.{3}|…)$/.exec(bone(l[at].l))?.[1], whole = cut ? l.findIndex((x) => bone(x.l).length > cut.length + 3 && bone(x.l).startsWith(cut) && !/(?:\.{3}|…)$/.test(bone(x.l))) : -1
      if (whole >= 0) at = whole
      // The same name once more, on the picture or cut off, says nothing new.
      const name = bone(l[at]?.l || ''), again = (x) => { const t = bone(x.l).replace(/\s*(?:\.{3}|…)$/, ''); return t.length > 3 && /\p{L}/u.test(t) && (t === name || (t.length < bone(x.l).length && name.startsWith(t))) }
      const order = (at >= 0 ? [l[at], ...l.filter((x, i) => i !== at && !again(x))] : l).map((x) => ({ ...x, l: x.l.replace(/^#+ /, '').replace(/^- /, '') }))
      // A sentence and what comes on top of the price count only where nothing else in the entry has a number.
      const sure = order.filter((x) => !extra.has(x.i) && !talks(clean(x.l))), v = values(sure.map((x) => x.l).join(', '))
      return { text: order.map((x) => x.l).join(', '), i: list[i][0], to: list[i][1], v: v.length ? v : values(order.map((x) => x.l).join(', ')), name, at: l[at]?.i ?? -1 }
    }).filter((r) => r.text)
    const n = new Map()
    for (const r of even(rows)) for (const k of new Set(r.v.map(([k]) => plain(k)))) n.set(k, (n.get(k) || 0) + 1)
    return { rows, n, size: rows.reduce((s, r) => s + r.to - r.i, 0) }
  })
  // A price first, and of boxes within boxes the ones that are the most: a shelf holds many prices, a card one.
  const bare = (f) => new Set(f.rows.map((r) => r.name)).size < f.rows.length * 0.6
  const out = [], used = new Set(), free = (f) => !f.rows.some((r) => { for (let i = r.i; i <= r.to; i++) if (used.has(i)) return true; return false })
  for (const first of [true, false]) for (;;) {
    let best = null
    for (const f of all) for (const [k, n] of f.n) if ((k === 'price') === first && n > 2 && n >= f.rows.length * 0.6 && (!best || n > best.n || (n === best.n && f.size < best.f.size)) && free(f)) best = { f, k, n }
    if (!best) break
    // The box with the price alone has no name. Then the one around it is the card, if it holds only one of them.
    if (bare(best.f)) {
      const owner = new Map(best.f.rows.flatMap((r) => Array.from({ length: r.to - r.i + 1 }, (_x, k) => [r.i + k, r])))
      const holds = (r) => { const has = new Set(); for (let i = r.i; i <= r.to; i++) if (owner.has(i)) has.add(owner.get(i)); return has.size }
      const card = all.filter((f) => f !== best.f && !bare(f) && f.n.get(best.k) >= best.n * 0.8 && free(f) && f.rows.every((r) => holds(r) < 2)).sort((a, b) => a.size - b.size)[0]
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
// Cards spread over several lines are put back together when they repeat in the same rhythm.
function cards(lines, ruled, free, asks = '') {
  // In a list of orders every card has its own total.
  const sums = lines.filter((l) => /\d/.test(l) && TOTAL.test(l.replace(/[$€£¥]?\s?-?\d.*$/, '')))
  const extra = extras(lines, asks)
  const one = lines.map((l, i) => ({ text: l, i, to: i, v: usable(l) || extra.has(i) || ((ruled.length || free.length) && cellsOf(l)) || (sums.length < 3 && sums.includes(l)) ? [] : values(l) }))
  settle(one)
  // A sentence among short lines is no entry of the list.
  const plainly = one.filter((r) => r.v.length && !talks(clean(r.text))), rows = plainly.length > 3 && plainly.length > one.filter((r) => r.v.length).length * 0.7 ? plainly : one.filter((r) => r.v.length)
  const key = ['price', 'date', ...new Set(rows.flatMap((r) => r.v.map(([k]) => k)))].map((k) => [k, rows.filter((r) => r.v.some(([x]) => x === k))]).sort((a, b) => b[1].length - a[1].length)[0]
  if (!key || key[1].length < 4) return ruled.length || free.length ? [] : even(rows)
  const at = key[1].map((r) => r.i), end = at.at(-1), step = at[1] - at[0]
  if (step < 2 || step > 11 || at.slice(1).filter((x, i) => x - at[i] === step).length < (at.length - 1) * 0.8) return apart(lines, named(lines, rows, key[1]))
  // What stands between two values belongs partly to the one above and partly to the one below. In front of the first value and behind the last one it shows which part is which.
  const kind = Array.from({ length: step }, (_x, o) => most(at.slice(0, -1).filter((x, i) => at[i + 1] - x === step).map((x) => sort(lines[x + o]))))
  let below = 0, above = 0
  while (below < step - 1 && sort(lines[end + below + 1]) === kind[below + 1]) below++
  while (above < step - 1 && sort(lines[at[0] - above - 1]) === kind[step - above - 1]) above++
  let tail = Math.min(below, step - 1 - above)
  // Where a line would fit to both, the words that it shares with the others decide: "7 reviews" is part of a card, and "21 items" above the first one is not.
  const bone = (l) => clean(l || '').replace(/\d[\d.,]*/g, '#').replace(/(?<=\p{L}{2})s(?!\p{L})/gu, '').toLowerCase()
  for (let o = tail + 1; o <= below; o++) {
    const all = at.slice(0, -1).filter((x, i) => at[i + 1] - x === step).map((x) => bone(lines[x + o])), same = most(all)
    // A fetched page has an empty line between any two others.
    if (!same && all.every((x) => !x)) continue
    if (all.filter((x) => x === same).length < all.length * 0.6 || bone(lines[end + o]) !== same || bone(lines[at[0] - step + o]) === same) break
    tail = o
  }
  // Where both would fit, a card begins with its heading or with the link that is its name.
  const differ = (o) => new Set(at.map((x) => clean(lines[x + o] || ''))).size > at.length * 0.6
  for (let o = tail + 1; o <= Math.min(below + 1, step - 1); o++) if (/^(?:heading|link)$/.test(kind[o]) && differ(o)) { tail = o - 1; break }
  return apart(lines, at.map((x) => {
    const from = Math.max(0, x - (step - 1 - tail)), to = Math.min(x + tail, lines.length - 1), all = lines.slice(from, to + 1).map((l, i) => [l, from + i]).filter(([l]) => !usable(l))
    return { text: all.map(([l]) => l).filter((l) => l.trim()).join(', '), i: from, to, v: values(all.filter(([, i]) => !extra.has(i)).map(([l]) => l).join(', ')) }
  }))
}
// Where some cards have a line more, such as "Sale", there is no such rhythm. A price alone on its line still belongs to the name right above it, or below it.
function named(lines, rows, all) {
  const said = (r) => (clean(r.text).match(/\p{L}{3,}/gu) || []).filter((w) => !r.v.some(([, v]) => v.toLowerCase().includes(w.toLowerCase())) && !/^(?:from|only|now|nur|crossed|out)$/i.test(w)), name = (i) => /^(?:heading|link|words)$/.test(sort(lines[i])) && !rows.some((r) => r.i === i)
  if (all.filter((r) => !said(r).length).length < all.length * 0.8) return rows
  // Other lines with numbers, such as "Added 5 days ago", make it unsure what belongs to what. Only a heading over every entry tells it then.
  const mixed = all.length < rows.length * 0.8
  const next = (by) => all.filter((r) => name(r.i + by)).length >= all.length * 0.8 && most(all.map((r) => sort(lines[r.i + by])))
  const by = next(-1) && sort(lines[all[0].i - 1]) === next(-1) ? -1 : next(1) && sort(lines[all.at(-1).i + 1]) === next(1) ? 1 : 0
  // The heading above it is a better name than some words, also with a line or a button between them, and so is a link with nothing but a button between.
  if (mixed || !by || next(by) === 'words') for (const it of mixed ? ['heading'] : ['heading', 'link']) {
    const over = all.map((r, n) => { let i = r.i - 1; while (i > Math.max(r.i - 5, n ? all[n - 1].i : -1) && (it === 'heading' ? sort(lines[i]) !== it : usable(lines[i]))) i--; return sort(lines[i]) === it && !(n && all[n - 1].i >= i) ? i : -1 }), has = over.filter((i) => i >= 0)
    if (over[0] >= 0 && has.length >= all.length * 0.8 && new Set(has.map((i) => clean(lines[i]))).size > has.length * 0.6) return all.map((r, n) => (over[n] >= 0 ? { text: `${lines[over[n]]}, ${r.text}`, i: over[n], to: r.i, v: r.v } : r))
  }
  if (mixed || !by) return rows
  // What can be used in a card stands below its price.
  const used = all.map((r) => { let n = 0; while (usable(lines[r.i + Math.max(by, 0) + n + 1])) n++; return n }), room = Math.max(0, ...used.slice(0, -1))
  return all.map((r, i) => (name(r.i + by) ? { text: by < 0 ? `${lines[r.i - 1]}, ${r.text}` : `${r.text}, ${lines[r.i + 1]}`, i: r.i + Math.min(by, 0), to: r.i + Math.max(by, 0) + Math.min(used[i], room), v: r.v } : r))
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
