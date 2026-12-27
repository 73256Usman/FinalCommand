'use strict'
// "Annual_Net_Income =D2-E2" where D holds the monthly expenses and E the yearly rent: Excel works it out without a word, and the sheet says that every
// house loses money. The headings say which amounts are for a month and which for a year, which one is a cost and which one the price, so a formula
// that mixes them up can be seen, and most of the time put right.
const S = () => require('./sheet-sums.cjs')
const MONTH = /\b(?:monthly|(?:per|a|each) month)\b|\/ ?mo(?:nth)?\b/i, YEAR = /\b(?:annual(?:ly|i[sz]ed)?|yearly|(?:per|a|each) year|per annum)\b|\/ ?y(?:ea)?r\b/i
const COST = /\b(?:expenses?|costs?|opex|outgoings|spending)\b/i, GAIN = /\b(?:gross|income|revenues?|rents?|earnings|sales)\b/i, NET = /\b(?:net|noi|profit|cash ?flow)\b/i, RATE = /\bcap(?:itali[sz]ation)? ?rate\b|\b(?:net|gross|rental) yield\b|\bcash on cash\b/i, PRICE = /\b(?:price|purchase|(?:market|property|asset) value|value)\b/i
const plain = (t) => String(t || '').replace(/[_-]+/g, ' ').trim()
const unit = (t) => (MONTH.test(t) === YEAR.test(t) ? 0 : MONTH.test(t) ? 1 : 12)
const REF = String.raw`\$?[A-Z]{1,3}\$?\d+`, ONE = new RegExp(String.raw`^(?:(12)\*)?(${REF})(?:([*/])12)?$`, 'i')
// "C2*12-D2" in parts, or null for everything that is more than that.
function parts(x) {
  const all = x.split(/(?=[+-])/).map((s) => { const m = ONE.exec(s.replace(/^[+-]/, '')); return m && !(m[1] && m[3]) ? { sign: s[0] === '-' ? '-' : '+', ref: m[2].replaceAll('$', '').toUpperCase(), by: m[1] || m[3] === '*' ? 12 : m[3] === '/' ? 1 / 12 : 1 } : null })
  return all.length && all.every(Boolean) && all[0].sign === '+' ? all : null
}
function read(x) {
  // "12*(B2-C2)" is "(B2-C2)*12", and "*100%" is times one.
  const bare = x.replace(/\s+/g, '').replace(/\*100%(?=\)|,|$)/, '').replace(/^12\*(\([^()]*\))/, '$1*12'), round = /^ROUND\((.*),(-?\d)\)$/i.exec(bare), inner = round ? round[1] : bare
  const m = new RegExp(String.raw`^(.*?)(?:/(${REF})(\*100)?)?$`, 'i').exec(inner), whole = /^\(([^()]*)\)(\*12)?$/.exec(m[1])
  const terms = parts(whole ? whole[1] : m[1])
  return terms && { terms, times: whole?.[2] ? 12 : 1, under: m[2]?.replaceAll('$', '').toUpperCase(), hundred: m[3] || '', round: round?.[2] }
}
// "B2*C2-D2" without the "B2*", or without the "*C2" where the price stands second. The headings say below whether that is right.
function priceTimes(x) {
  x = x.replace(/\s+/g, '').replace(new RegExp(String.raw`(?<![A-Z])\((${REF}\*${REF})\)`, 'i'), '$1')
  const m = new RegExp(String.raw`(${REF})\*(${REF})`, 'i').exec(x), bare = (r) => r.replaceAll('$', '').toUpperCase()
  if (!m) return null
  const f = read(x.replace(m[0], m[2]))
  return f && { f, price: bare(m[1]), times: bare(m[2]) }
}
const one = (t) => t.ref + (t.by === 12 ? '*12' : t.by === 1 ? '' : '/12')
function write({ terms, times, under, hundred, round }) {
  let x = terms.map((t, i) => (i ? t.sign : '') + one(t)).join('')
  if (times === 12 || (under && terms.length > 1)) x = `(${x})`
  x += (times === 12 ? '*12' : '') + (under ? '/' + under + hundred : '')
  return round === undefined ? x : `ROUND(${x},${round})`
}
function fault(at, r, c, x, turned = false) {
  if (!at.top || !/[-+*/]|^\s*\$?[A-Z]+\$?\d+\s*$/i.test(x) || /[!:"]/.test(x)) return null
  const { letter } = S(), whole = read(x), cut = whole ? null : priceTimes(x), f = whole || cut?.f
  if (!f) return null
  const spot = (ref) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return [[...m[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0), +m[2]] }, refs = [...f.terms.map((t) => t.ref), ...(f.under ? [f.under] : []), ...(cut ? [cut.price] : [])]
  // One house in each row, or one house in each column.
  const flat = refs.every((a) => spot(a)[1] === r), tall = !flat && refs.every((a) => spot(a)[0] === c)
  if (!flat && !tall) return null
  const head = (a) => plain(flat ? at.title(spot(a)[0]) : at.name(spot(a)[1])), own = plain(flat ? at.title(c) : at.name(r))
  if (!own || refs.some((a) => !head(a))) return null
  const others = (flat ? [...at.rows.get(r).keys()].filter((k) => k !== c).map((k) => letter(k) + r) : [...at.rows].filter(([i, row]) => i > at.top && i !== r && row.has(c)).map(([i]) => letter(c) + i)).map((a) => [a, head(a)]).filter(([, h]) => h)
  const named = (a) => `"${head(a)}"`, wrong = [], rate = RATE.test(own)
  // "=B2*C2-D2" with the price in B and the rent in C: money times money is no income. "Price" times "Units" is, so both have to be money by their name.
  if (cut) {
    // "Annual Expenses =B2*D2" beside "Price" and "Monthly Expenses" is the same slip with the costs.
    const costs = COST.test(own) && unit(own) && COST.test(head(cut.times)) && !/%|\b(?:rate|percent\w*|share|ratio)\b/i.test(head(cut.times))
    if (!costs && !NET.test(own) && !GAIN.test(own) || !PRICE.test(head(cut.price)) || /\bper\b|\/|\bunit\b|\beach\b/i.test(head(cut.price)) || GAIN.test(head(cut.price)) || (!costs && !/\b(?:rents?|income|revenues?|earnings)\b/i.test(head(cut.times))) || !unit(head(cut.times)))
      return turned ? null : fault(at, r, c, `${x.replace(/\s+/g, '').replace(new RegExp(String.raw`(${REF})\*(${REF})`, 'i'), '$2*$1')}`, true)
    wrong.push(`multiplies ${named(cut.price)} by ${named(cut.times)}, two amounts of money`)
  }
  // A year is twelve months of the rent and never twelve times the price.
  if (!f.under && f.terms.length === 1 && f.terms[0].by === 12 && f.times === 1 && unit(own) === 12 && !NET.test(own) && unit(head(f.terms[0].ref)) !== 1) {
    const fits = others.filter(([, h]) => unit(h) === 1 && (COST.test(own) ? COST.test(h) : GAIN.test(own) && GAIN.test(h) && !COST.test(h)))
    if (fits.length === 1) wrong.push(`multiplies ${named(f.terms[0].ref)} by 12, and the amount for a month is "${fits[0][1]}"`), (f.terms[0].ref = fits[0][0])
  }
  // "=12*(B2-C2)" with the price in B and the rent in C, and the costs in D: a net income has nothing to do with the price, and what it leaves out is the costs.
  // "=C2*12" under "Annual Net Income" beside a column with the costs is the income before them.
  const gains = others.filter(([, h]) => GAIN.test(h) && !COST.test(h) && !NET.test(h) && !PRICE.test(h)), spent = others.filter(([, h]) => COST.test(h) && !GAIN.test(h) && !NET.test(h) && !PRICE.test(h)), used = f.terms.map((t) => head(t.ref))
  if (NET.test(own) && !rate && !f.under && !/\bnet (?:sales|revenues?|price|worth|value|cost)\b/i.test(own) && spent.length === 1 && !refs.includes(spent[0][0]) && f.terms.every((t, i) => !i || t.sign === '-')) {
    const priced = f.terms.length === 2 && PRICE.test(used[0]) && !GAIN.test(used[0]) && !NET.test(used[0]) && gains.some(([g]) => g === f.terms[1].ref)
    const before = f.terms.length === 1 && gains.some(([g]) => g === f.terms[0].ref)
    if (priced) wrong.push(`takes ${named(f.terms[1].ref)} away from ${named(f.terms[0].ref)} and leaves out "${spent[0][1]}"`), (f.terms = [{ ...f.terms[1], sign: '+' }, { sign: '-', ref: spent[0][0], by: 1 }])
    else if (before) wrong.push(`is the same as ${named(f.terms[0].ref)} and leaves out "${spent[0][1]}"`), f.terms.push({ sign: '-', ref: spent[0][0], by: unit(spent[0][1]) === unit(used[0]) ? f.terms[0].by : 1 })
  }
  // Costs less income under "Net".
  const [a, b] = f.terms
  if (f.terms.length === 2 && b.sign === '-' && (NET.test(own) || rate) && COST.test(head(a.ref)) && !GAIN.test(head(a.ref)) && GAIN.test(head(b.ref)) && !COST.test(head(b.ref))) wrong.push(`takes ${named(b.ref)} away from ${named(a.ref)}, the wrong way round`), (f.terms = [{ ...b, sign: '+' }, { ...a, sign: '-' }])
  // A month and a year in one sum.
  const span = (t) => { const u = unit(head(t.ref)); return u && (u === 1 && t.by === 12 ? 12 : u === 12 && t.by < 1 ? 1 : t.by === 1 ? u : 0) }, spans = f.terms.map(span), known = [...new Set(spans.filter(Boolean))], goal = rate ? 12 : unit(own)
  if (known.length === 2 && f.times === 1) {
    const to = goal || 12, month = f.terms.find((t) => span(t) === 1), year = f.terms.find((t) => span(t) === 12)
    wrong.push(`mixes ${named(month.ref)}, an amount for a month, with ${named(year.ref)}, one for a year`)
    for (const t of f.terms) { const s = span(t); if (s && s !== to) t.by = to === 12 ? t.by * 12 : t.by / 12, (t.by = t.by > 1.5 ? 12 : t.by < 0.5 ? 1 / 12 : 1) }
  } else if (known.length === 1 && spans.every(Boolean) && goal && known[0] * f.times !== goal && (known[0] === 1 || f.times === 1)) {
    wrong.push(`gives the amount for a ${known[0] * f.times === 1 ? 'month' : 'year'} under "${own}"`)
    if (goal === 12) f.terms.length === 1 ? (f.terms[0].by = 12) : (f.times = 12)
    else for (const t of f.terms) t.by = t.by === 12 ? 1 : 1 / 12
  }
  // "=B2/C2", the price for each dollar of rent, or a cell divided by itself: the income of the year is missing in it.
  const earns = others.filter(([, h]) => NET.test(h) && !RATE.test(h) && unit(h) !== 1), costs = others.filter(([, h]) => PRICE.test(h) && !unit(h) && !NET.test(h))
  // So is the costs or the whole rent for what the house costs, where a column with the net income stands beside it.
  const ofAll = /\bcap(?:itali[sz]ation)? ?rate\b|\bnet yield\b/i.test(own) && (COST.test(head(a.ref)) || GAIN.test(head(a.ref)))
  if (rate && f.under && f.terms.length === 1 && (PRICE.test(head(a.ref)) || ofAll) && !NET.test(head(a.ref)) && earns.length === 1 && costs.length === 1) {
    wrong.length = 0
    wrong.push(a.ref === f.under ? `divides ${named(a.ref)} by itself` : `divides ${named(a.ref)} by ${named(f.under)}`)
    f.terms = [{ sign: '+', ref: earns[0][0], by: 1 }], (f.times = 1), (f.under = costs[0][0])
  }
  // A cap rate is what a house earns in a year for what it costs.
  if (rate && f.under && !PRICE.test(head(f.under))) {
    const price = others.filter(([, h]) => PRICE.test(h) && !unit(h))
    if (unit(head(f.under)) && price.length === 1) wrong.push(`divides by ${named(f.under)} and not by "${price[0][1]}"`), (f.under = price[0][0])
  }
  return wrong.length ? { what: wrong.join(', and '), sure: true, right: write(f) } : null
}
// The same slip as typed numbers: a script worked out "Cap Rate" from the income of a month, 0.61 % for a house that brings 7.26 % a year.
// It counts only when every row of the column is such a number, and the amounts for it stand beside it.
function monthly(sheets) {
  const { look, letter } = S(), num = (o) => (/^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(String(o?.v ?? '').trim()) ? +o.v : NaN), near = (x, y) => y && Math.abs(x - y) <= Math.abs(y) * 0.01
  for (const { name, rows } of sheets) {
    const { top, title, label } = look(rows)
    if (!top || rows.size > 2000) continue
    const cols = [...rows.get(top).keys()].map((c) => [c, plain(title(c))]).filter(([, h]) => h), only = (f) => { const all = cols.filter(([, h]) => f(h)); return all.length === 1 ? all[0][0] : 0 }
    const price = only((h) => PRICE.test(h) && !unit(h) && !NET.test(h) && !RATE.test(h)), year = only((h) => NET.test(h) && !RATE.test(h) && unit(h) === 12), month = only((h) => NET.test(h) && !RATE.test(h) && unit(h) === 1)
    const gain = only((h) => GAIN.test(h) && !COST.test(h) && !NET.test(h) && unit(h) === 1), cost = only((h) => COST.test(h) && !GAIN.test(h) && !NET.test(h) && unit(h) === 1), body = [...rows].filter(([r]) => r > top && !label(r))
    const left = (row) => (gain && cost ? num(row.get(gain)) - num(row.get(cost)) : month ? num(row.get(month)) : NaN)
    for (const [c, h] of cols) {
      const rate = /\bcap(?:itali[sz]ation)? ?rate\b|\bnet yield\b/i.test(h), net = !rate && c === year
      if (!(rate && price) && !net) continue
      const mine = body.filter(([, row]) => row.get(c) && !row.get(c).f && !isNaN(num(row.get(c))) && (net || num(row.get(price)) > 0)), of = (row) => { const m = left(row); return isNaN(m) && rate && year ? num(row.get(year)) / 12 : m }
      if (mine.length < 2 || !mine.every(([, row]) => { const v = num(row.get(c)), m = of(row); return net ? near(v, m) : near(v, m / num(row.get(price))) || near(v, (m / num(row.get(price))) * 100) })) continue
      const [r, row] = mine[0], hundred = rate && near(num(row.get(c)), (of(row) / num(row.get(price))) * 100), income = gain && cost ? `(${letter(gain)}${r}-${letter(cost)}${r})*12` : month ? `${letter(month)}${r}*12` : letter(year) + r
      const right = net ? income : `${income}/${letter(price)}${r}${hundred ? '*100' : ''}`, is = net ? of(row) * 12 : ((of(row) * 12) / num(row.get(price))) * (hundred ? 100 : 1)
      return [`gives the amount for a month under "${h}"${sheets.length > 1 ? ` on the sheet "${name}"` : ''}: ${letter(c)}${r} is ${row.get(c).v}, and for the whole year it is ${+is.toFixed(4)}. Write =${right} into ${letter(c)}${r}, the same into the ${mine.length - 1} rows after it, and use the new numbers in the answer`]
    }
  }
  return []
}
// "31700" under "Annual Net Income" beside a rent of 3600 and costs of 1150 a month: worked out in the head, and wrong. It counts only where the sheet
// holds nothing else that such an income could be made of, and where the request names no further costs.
const MORE = /\b(?:vacanc\w*|tax(?:es)?|insurance|mortgage|loans?|interest|management|manager|reserves?|maintenance|repairs?|depreciation|capex|hoa|fees?|occupancy|down payment|financ\w*|growth|inflation|closing costs?)\b|\d ?%/i
function contrary(sheets, asked = '') {
  if (MORE.test(String(asked).slice(0, 6000))) return []
  const { look, letter } = S(), num = (o) => { const t = String(o?.v ?? '').replace(/[$€£,\s]|%$/g, ''); return /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(t) ? +t : NaN }
  for (const { name, rows } of sheets) {
    const { top, title, label } = look(rows)
    if (!top || rows.size > 2000) continue
    const cols = [...rows.get(top).keys()].map((c) => [c, plain(title(c))]).filter(([, h]) => h), body = [...rows].filter(([r, row]) => r > top && !label(r) && ![...row.values()].some((o) => /^\W*(?:the )?(?:average|avg|mean|median|totals?|sum|best|highest|lowest|max|min|portfolio|combined|overall|summary|all)\b/i.test(o.v))), only = (f) => { const all = cols.filter(([, h]) => f(h)); return all.length === 1 ? all[0][0] : 0 }
    const price = only((h) => PRICE.test(h) && !unit(h) && !NET.test(h) && !RATE.test(h) && !GAIN.test(h) && !COST.test(h)), gain = only((h) => GAIN.test(h) && !COST.test(h) && !NET.test(h) && !PRICE.test(h) && unit(h) === 1), cost = only((h) => COST.test(h) && !GAIN.test(h) && !NET.test(h) && !PRICE.test(h) && unit(h) === 1)
    const net = only((h) => NET.test(h) && !RATE.test(h) && unit(h) !== 1), rate = only((h) => /\bcap(?:itali[sz]ation)? ?rate\b/i.test(h))
    if (!gain || !cost || !(net || (rate && price))) continue
    // Another column with numbers may be part of the income: a tax, or what stands empty. The same amounts for a year are none.
    const known = (h) => /\b(?:units?|beds?|bedrooms?|baths?|bathrooms?|sq ?ft|sqm|size|area|year built|built|zip|rank|id|no|#)\b/i.test(h) || RATE.test(h) || ((GAIN.test(h) || COST.test(h)) && unit(h) === 12 && !NET.test(h)), rest = cols.filter(([c, h]) => ![price, gain, cost, net, rate].includes(c) && !known(h) && !NET.test(h) && body.some(([, row]) => !isNaN(num(row.get(c)))))
    if (rest.length) continue
    for (const c of [net, rate && price ? rate : 0].filter(Boolean)) {
      const is = (row) => { const m = (num(row.get(gain)) - num(row.get(cost))) * 12; return c === net ? m : m / num(row.get(price)) }, mine = body.filter(([, row]) => row.get(c) && !row.get(c).f && !isNaN(num(row.get(c))) && !isNaN(is(row)) && isFinite(is(row)))
      // 7.26, 7.3 and 0.0726 are the same rate, and 27,600 is as good as 27,600.4.
      const ok = (row) => { const v = num(row.get(c)), t = is(row), at = (x) => Math.abs(v - x) <= Math.max(Math.abs(x) * 0.006, 0.5 * 10 ** -(/\.(\d+)/.exec(row.get(c).v)?.[1].length || 0) * (Math.abs(x) < 1 && Number.isInteger(v) ? 0 : 1)); return c === net ? at(t) || at(t / 12) : at(t) || at(t * 100) }
      const bad = mine.filter(([, row]) => !ok(row))
      if (!bad.length) continue
      const [r, row] = bad[0], hundred = c === rate && num(row.get(c)) > 1, income = `(${letter(gain)}${r}-${letter(cost)}${r})*12`, right = c === net ? income : `${net ? letter(net) + r : income}/${letter(price)}${r}${hundred ? '*100' : ''}`
      return [`has a wrong number under "${title(c)}"${sheets.length > 1 ? ` on the sheet "${name}"` : ''}: ${bad.slice(0, 6).map(([n, x]) => `${letter(c)}${n} is ${x.get(c).v}, and "${plain(title(gain))}" less "${plain(title(cost))}"${c === net ? ' for twelve months' : ' for a year, divided by the price,'} is ${+(is(x) * (hundred ? 100 : 1)).toFixed(c === net ? 2 : 4)}`).join('; ')}. Write =${right} into ${letter(c)}${r} and the same formula into every other row${c === net && rate ? `, let "${plain(title(rate))}" count with it,` : ''} and use the new numbers in the answer`]
    }
  }
  return []
}
// "Summary" with one house and its cap rate, and "Details" with all three without it: two of the rates stand nowhere.
const PICKED = /\b(?:top|best|highest|lowest|winner|recommend\w*|selected|selection|example|sample|chosen|filtered|latest)\b/i
function partial(sheets, asked = '') {
  const tables = sheets.map(({ name, rows }) => {
    const top = [...rows].find(([, r]) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length >= 3)?.[0], heads = top ? [...rows.get(top)].map(([c, o]) => [c, plain(o.v).toLowerCase()]) : []
    return { name, heads, list: heads.length ? [...rows].filter(([r, row]) => r > top && row.get(heads[0][0])?.v && !/^\W*(?:total|sum|average|mean|max|min)/i.test(row.get(heads[0][0]).v)).map(([, row]) => row) : [] }
  })
  const key = (t, row) => row.get(t.heads[0][0]).v.trim(), says = String(asked)
  for (const a of tables) for (const b of tables) {
    if (a === b || !a.list.length || a.list.length >= b.list.length || b.list.length > 40 || a.heads[0]?.[1] !== b.heads[0]?.[1] || PICKED.test(plain(a.name)) || PICKED.test(says)) continue
    const more = a.heads.filter(([, h]) => h && !b.heads.some(([, x]) => x === h)), all = b.list.map((r) => key(b, r)), own = new Set(a.list.map((r) => key(a, r)))
    if (!more.length || a.heads.length - more.length < 3 || ![...own].every((k) => all.includes(k)) || new Set(all).size < all.length) continue
    const gone = all.filter((k) => !own.has(k))
    return [`shows only ${[...own].slice(0, 4).join(', ')} on the sheet "${a.name}", although "${b.name}" has ${all.length} rows, so ${more.slice(0, 4).map(([, h]) => `"${h}"`).join(' and ')} ${more.length > 1 ? 'are' : 'is'} missing for ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''}. Give "${a.name}" a row for each of them too, with the same formulas`]
  }
  return []
}
module.exports = { fault, partial, monthly, contrary }
