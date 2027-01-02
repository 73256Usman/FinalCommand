'use strict'
// Which cells a total adds up. A small model counts rows wrongly, so it may write =SUM(ABOVE) or =SUM(LEFT)
// and the right cells are put in here. A total that provably adds up the wrong cells is put right in a new workbook.
// rows is a Map of row number to a Map of column number to { v: shown text, f: has a formula, x: formula without = }.
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const column = (s) => [...s.toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)
const { cells: wording, plan } = require('./sheet-names.cjs')
const NUMBER = /^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i
const SUMMARY = /^\W*(?:[\p{L}\p{N}.,'’&()/-]+ ){0,4}(?:(?:sub|grand|overall) ?-?)?(?:totals?|sums?|averages?|summe|gesamt(?:summe)?|zwischensumme|durchschnitt|total(?:es|e)|somme|suma|promedio|moyenne)\b/iu
const GRAND = /\b(?:grand|overall|all|whole|complete|gesamt\w*|general|général)\b/iu, BARE = /^\W*(?:totals?|summe|gesamt)\W*$/i
const SURE = /^\W*(?:(?:sub|grand|overall|net)[ -]?totals?|averages?|zwischensumme|gesamtsumme|durchschnitt|promedio|moyenne)\W*$/i
const SUB = /\b(?:sub ?-?total|zwischensumme|net total|sous-total)/i, LESS = /discount|rabatt|less|deduct|minus|refund|credit|paid|deposit/i
// Numbers of one piece, a share or a name. They are not added up.
const UNIT = /^\W*(?:order|booking|account)\W*$|price|rate|average|avg|mean|share|percent|%|year|\bid\b|number|\bno\b|\bnr\b|median|\bper\b|\beach\b|\/|date|phone|\bzip|code|\bmin|\bmax|\bage\b|temperature|score/i
const APART = /total|sum|median|\bmax|\bmin|price|rate|average|avg|mean|share|percent|%|year|\bid\b|number|\bno\b|quantity|\bqty\b|count/i
// "Share per flatmate" is money, although it says "share" and "per".
const PART = /\b(?:share|cost|amount|pays|owes|costs) (?:per|of|for) (?:person|each|flat ?mate|room ?mate|head|member|guest|friend|player|people|participant|traveller|house ?mate)|\b(?:each|per person) (?:pays|owes)\b|\bper person\b/i
const RANGE = /^SUM\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/i
const SHOWN = /^([^=<>"]+?)\s*=\s*[$€£]?-?\d[\d.,]*\s*[$€£%]?$/
const WORD = /\b(SUM|AVERAGE|MIN|MAX|COUNT|MEDIAN|PRODUCT)\(\s*(ABOVE|LEFT)\s*\)/gi
// A budget begins with the income, and that is no part of "Total expenses". Only words that mean nothing else count here:
// "Salaries" are the income of a family and a cost of a company.
const COSTS = /(?<!\p{L})(?:expenses?|expenditures?|costs?|spending|outgoings?|ausgaben|kosten|gastos|costes|dépenses|coûts|spese|costi|despesas|giderler|gider)(?!\p{L})/iu
const INCOME = /(?<!\p{L})(?:income|revenues?|earnings|einnahmen|einkommen|ingresos?|revenus?|entrate|receitas?|gelir(?:ler|i)?)(?!\p{L})/iu, TAKEN = /tax|cost|expense|share|loss|lost|missed|entgangen|steuer|impuesto|impôt|imposta|vergi/iu
// In a payroll the pay is a cost.
const PAYROLL = /employe[er]|contribution|payroll|payslip|arbeit(?:geber|nehmer)|sozialvers|lohnneben|emplead|seguridad social|salarié|dipendent/iu

function look(rows) {
  const top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v) && !c.f).length >= 2)?.[0] || 0
  const cell = (c, r) => rows.get(r)?.get(c), number = (c) => !!c && (!!c.f || NUMBER.test(c.v)), title = (c) => (top && cell(c, top)?.v) || ''
  const label = (r) => {
    const row = r > top ? [...(rows.get(r) || [])] : [], said = row.find(([, c]) => !c.f && c.v.length < 60 && SUMMARY.test(c.v))?.[1].v || '', typed = row.filter(([, c]) => NUMBER.test(c.v))
    if (!said || !typed.length || [SURE, COSTS, INCOME].some((x) => x.test(said)) || row.some(([, c]) => c.f)) return said
    // "Total Wine" and the filling station "Total" are ordinary rows. A typed number is a total when it is the sum of the rows above it.
    // The station can also cost as much as the one row above, so there the bare word is not enough.
    for (const [k, { v }] of typed) for (let i = r - 1, sum = 0; i > top && number(cell(k, i)); i--) {
      if (cell(k, i).f) return said
      if (Math.abs((sum += +cell(k, i).v) - v) < 0.01 && (i < r - 1 || !BARE.test(said))) return said
    }
    return ''
  }
  const single = (r) => { const s = label(r); return !!s && (GRAND.test(s) || BARE.test(s)) }
  const name = (r) => [...(rows.get(r)?.values() || [])].find((c) => !c.f && /\p{L}/u.test(c.v))?.v || ''
  // "=B2-B9" takes the total in row 9 away from row 2, so row 2 is no part of that total, whatever it is called.
  const taken = new Set([...rows.values()].flatMap((r) => [...r.values()]).flatMap((o) => [...(o.x || '').matchAll(/\$?([A-Z]{1,3})\$?(\d+)\s*-\s*\$?([A-Z]{1,3})\$?(\d+)/gi)].filter((m) => m[1].toUpperCase() === m[3].toUpperCase()).map((m) => m[2] + '-' + m[4])))
  // Does row i stand above the total in row r without belonging to it?
  const payroll = [...rows.values()].some((r) => [...r.values()].some((c) => PAYROLL.test(c.v)))
  const apart = (sum, part) => !payroll && COSTS.test(sum) && !INCOME.test(sum) && INCOME.test(part) && !TAKEN.test(part)
  const other = (r, i) => taken.has(i + '-' + r) || apart(label(r), name(i))
  return { top, cell, number, title, label, single, other, name, aside: (c, k) => apart(title(c), title(k)) }
}
const spans = (list, name) => {
  const out = []
  for (const n of [...list].sort((a, b) => a - b)) out.at(-1)?.[1] === n - 1 ? (out.at(-1)[1] = n) : out.push([n, n])
  return out.map(([a, b]) => (a === b ? name(a) : name(a) + ':' + name(b))).join(',')
}
// The cells above: this group, or every single row when a total of totals stands there.
function above(at, r, c, every) {
  const list = [], after = !!at.label(r - 1)
  if (!every && !after && BARE.test(at.label(r))) {
    const subs = []
    for (let i = r - 1; i > at.top; i--) if (SUB.test(at.label(i)) && at.number(at.cell(c, i))) subs.push(i)
    let whole = subs.length === 1
    for (let i = r - 1; whole && i > subs[0]; i--) if (!at.number(at.cell(c, i))) whole = false
    if (whole) return `${letter(c)}${subs[0]}:${letter(c)}${r - 1}`
    if (subs.length > 1) every = true
  }
  if (every || after) { for (let i = r - 1; i > at.top; i--) if (!at.label(i) && at.number(at.cell(c, i)) && !at.other(r, i)) list.push(i) }
  else {
    let i = r - 1
    if (!at.cell(c, i)?.v && !at.cell(c, i)?.f) i--
    for (; i > at.top && !at.label(i) && at.number(at.cell(c, i)); i--) if (!at.other(r, i)) list.push(i)
  }
  return list.length ? spans(list, (i) => letter(c) + i) : ''
}
// A table to fill in has no number above its total yet. They are going to stand in the rows that have a name, up to the total or the empty row before.
function later(at, r, c, every) {
  const list = [], all = every || !!at.label(r - 1)
  if (!waits(at, c)) return ''
  for (let i = !all && !at.name(r - 1) ? r - 2 : r - 1; i > at.top && (all || (at.name(i) && !at.label(i))); i--) if (at.name(i) && !at.label(i) && !at.other(r, i)) list.push(i)
  // Words in these cells are none to fill in.
  return list.length && !list.some((i) => at.cell(c, i)) ? spans(list, (i) => letter(c) + i) : ''
}
// "Income, Rent, Food, Total Income, Total Expenses": both totals stand below the same rows, and each one takes its own. Where that is not certain the
// cell stays empty, because an empty cell is better than a wrong total.
const sided = (n) => (INCOME.test(n) && !TAKEN.test(n) ? 1 : COSTS.test(n) ? -1 : 0)
function ofSide(at, r, c) {
  const mine = sided(at.name(r)), last = Math.max(...at.rows.keys())
  // The total of the other side stands above or below without a row of its own between them.
  const shared = mine && [-1, 1].some((step) => {
    for (let i = r + step; i > at.top && i <= last; i += step) if (at.name(i)) { if (!at.label(i)) return false; if (sided(at.name(i)) === -mine) return true }
    return false
  })
  const area = later(at, r, c, !!shared || GRAND.test(at.label(r))), first = area && !shared ? Math.min(...reads(area).map((x) => x.r1)) : at.top + 1
  // Also the rows that later() leaves out: "Salary" below "Revenue" is what a firm pays, and a total without it would be wrong.
  const list = area ? Array.from({ length: r - first }, (_, i) => first + i).filter((i) => at.name(i) && !at.label(i) && !SHORT.test(at.name(i))) : []
  const firm = list.some((i) => /(?<!\p{L})(?:revenues?|sales|umsatz|umsätze|erlöse?)(?!\p{L})/iu.test(at.name(i))), sides = list.map((i) => side(at.name(i), firm))
  if (shared) {
    // "Other" behind the costs is one of them.
    for (const [k, i] of list.entries()) if (!sides[k] && sides[k - 1] === -1 && /^\P{L}*(?:others?|misc(?:ellaneous)?|extras?|sonstiges)\P{L}*$/iu.test(at.name(i))) sides[k] = -1
    const own = sides.includes(0) ? [] : list.filter((_, k) => sides[k] === mine)
    return own.length > 1 ? `SUM(${spans(own, (i) => letter(c) + i)})` : own.length ? letter(c) + own[0] : ''
  }
  if (list.length < 2 || (!mine && sides.includes(1) && sides.includes(-1))) return ''
  if (mine && sides.includes(-mine)) {
    // Below its own heading a row belongs to the part: rent that comes in, or the wages of a firm. "Income, Rent, Food" is a list of both.
    const items = list.slice(1), headed = /^\P{L}*\p{L}+\P{L}*$/u.test(at.name(list[0])) && sided(at.name(list[0])) === mine
    if (items.some((i) => sided(at.name(i)) === -mine) || !(headed && (mine < 0 || items.some((i) => side(at.name(i)) === mine)))) return ''
  }
  return `SUM(${area})`
}
function left(at, r, c) {
  const list = []
  for (let k = c - 1; k > 0 && at.number(at.cell(k, r)); k--) if (!at.aside(c, k)) list.push(k)
  return list.length ? spans(list, (k) => letter(k) + r) : ''
}
// Typed totals that are not the sum of the rows above them: [{ at, col, said, sum, from, to }].
function mistyped(rows) {
  const { other } = open(rows), num = (c) => (c && !c.f && NUMBER.test(c.v) ? Number(c.v) : NaN), out = []
  const top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v)).length >= 2)
  // "Total Wine" is a shop when a total further down counts it as well.
  const counted = (at, col, far) => [...rows].some(([n, row]) => {
    const c = row.get(col), m = RANGE.exec(c?.x || '')
    if (n <= at || !c) return false
    if (m) return far && column(m[1]) === col && +m[2] <= at && +m[4] >= at
    for (let i = n - 1, sum = 0; i > 0 && !Number.isNaN(num(rows.get(i)?.get(col))); i--) if (Math.abs((sum += num(rows.get(i).get(col))) - num(c)) < 0.01 && i < at) return true
    return false
  })
  // A heading such as "Total pieces" is no total.
  const has = (r, name) => r !== top?.[0] && [...(rows.get(r)?.values() || [])].some((c) => name.test(c.v)), total = (r) => has(r, /^\W*(?:(?:sub|grand|overall) ?)?totals?\b/i)
  for (const [at, row] of rows) {
    // "Total growth", "Total items" and "Total points possible" are other things than a sum.
    if (!total(at) || has(at, /^\W*(?:(?:sub|grand|overall) ?)?totals?\b.*\b(?:growth|change|increase|decrease|possible|available|items|entries|rows|days|number|count)\b/i)) continue
    // "Total revenue" further right, behind a free column, belongs to the figures beside the table and not to this row of it. "Monthly total" before them is their own name.
    const name = [...row].find(([, c]) => /^\W*(?:(?:sub|grand|overall) ?)?totals?\b/i.test(c.v))?.[0], apart = (col) => { if ([...row].some(([c, x]) => c < col && /\b(?:total|sum)\b/i.test(x.v))) return false; while (++col < name) if (![...rows.values()].some((r) => r.has(col))) return true; return false }
    for (const [col, cell] of row) {
      const said = num(cell), list = []
      if (apart(col)) continue
      if (Number.isNaN(said) || /price|rate|average|avg|mean|share|percent|%|year|median|balance|saldo|running|cumulative|highest|lowest|\bbest\b|\bmax(?:imum)?\b|\bmin(?:imum)?\b|\brank|score/i.test(top?.[1].get(col)?.v || '')) continue
      let r = at - 1
      while (r > 0 && !total(r) && !other(at, r) && !Number.isNaN(num(rows.get(r)?.get(col)))) list.push(num(rows.get(r--).get(col)))
      // The income may stand above the costs. A total above this one, or more costs above the income: which rows belong together is not certain.
      let up = r
      while (up > 0 && other(at, up)) up--
      if (list.length < 2 || total(up) || (up < r && !Number.isNaN(num(rows.get(up)?.get(col))))) continue
      const sum = list.reduce((a, b) => a + b, 0)
      // "Month total" can also stand above the amounts that it is made of.
      if (list.length > 2 && list.some((v) => Math.abs(v - said) < 0.01) && Math.abs(sum - 2 * said) < 0.01) continue
      if (Math.abs(sum - said) > 0.006 * list.length && !counted(at, col, Math.abs(sum - said) > Math.abs(sum) / 2)) out.push({ at, col, said, sum: +sum.toFixed(2), from: r + 1, to: at - 1 })
    }
  }
  return out
}
// Every place that a formula reads. ROW(B2) only names a cell, and OFFSET and INDEX go on from theirs, so B9 may hold =SUM(B2:OFFSET(B9,-1,0)).
const NAMES = /\b(?:ROWS?|COLUMNS?|CELL|ISFORMULA|FORMULATEXT)\((?:[^()]|\([^()]*\))*\)/gi, MOVES = /\b(?:OFFSET|INDEX)\((?:[^()]|\([^()]*\))*\)/gi
const PLACE = /(?<![\p{L}\d_.$!'\]])(?:('(?:[^']|'')+'|[\p{L}\d_.]+)!)?\$?(?:([A-Z]{1,3})\$?(\d{1,7})(?::\$?([A-Z]{1,3})\$?(\d{1,7}))?|([A-Z]{1,3}):\$?([A-Z]{1,3})|(\d{1,7}):\$?(\d{1,7}))(?![\p{L}\d_.(![])/giu
const reads = (x) => [...x.replace(/"[^"]*"/g, '""').replace(NAMES, '0').matchAll(PLACE)].map(([said, sheet, a, r, b, s, p, q, from, to]) => {
  const c = a ? [column(a), column(b || a)] : p ? [column(p), column(q)] : [1, 16384], n = a ? [+r, +(s || r)] : from ? [+from, +to] : [1, 1048576]
  return { said, sheet: sheet?.replace(/^'|'$/g, '').replaceAll("''", "'"), c1: Math.min(...c), c2: Math.max(...c), r1: Math.min(...n), r2: Math.max(...n) }
})
// 'Income', ; and 0,19 as a person types them in some programs. In a file Excel knows only "Income", a comma and 0.19 there.
const FIXED = /"[^"]*"|\{[^}]*\}|'(?:[^']|'')*'!?/g
// "=SUM(B2:B9)]], [" still holds the end of the list, and Excel takes "March 2026"!B2 only as 'March 2026'!B2.
const closed = (x) => { const y = x.replace(FIXED, ''); return (y.match(/\(/g) || []).length === (y.match(/\)/g) || []).length }
function mended(x, book) {
  const cut = x.replace(/(?<=\))[\s[\]{},]+$/, '')
  let y = cut !== x && closed(cut) ? cut : x
  for (const { sheet } of book?.values() || []) if (sheet && !sheet.includes("'")) {
    const name = sheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // "March Budget'!D2 has two kinds of marks around one name.
    y = y.replace(new RegExp(`"${name}'!|'${name}"!|(?<!['"\\p{L}\\d])${name}['"]!`, 'giu'), `'${sheet}'!`)
    if (/^[\p{L}_][\p{L}\d_.]*$/u.test(sheet)) continue
    y = y.replace(new RegExp(`"${name}"!`, 'giu'), `'${sheet}'!`).replace(new RegExp(`(?<!['\\p{L}\\d])${name}!`, 'giu'), `'${sheet}'!`)
  }
  return y
}
function typo(x) {
  const point = x.replace(FIXED, '').includes(';') ? '.' : ','
  return x.replace(new RegExp(FIXED.source + String.raw`|;|(?<=\d),(?=\d)`, 'g'), (m) => (m === ';' ? ',' : m === ',' ? point : m[0] === "'" && !/'!$|![^'\s]/.test(m) ? `"${m.slice(1, -1).replaceAll("''", "'")}"` : m))
}
// "SUM(January!Income)" names a heading. Excel knows only cells and shows #NAME? there.
function nameless(x) {
  const bare = String(x).replace(/"[^"]*"/g, '""').replace(/#(?:N\/A|[A-Z]+[!?])/gi, '').replaceAll('$', '').replace(/[\p{L}_][\p{L}\d_.]*\[[^\]]*\]/gu, '').replace(/(?:'(?:[^']|'')*'|[\p{L}\d_.]+(?::[\p{L}\d_.]+)?)!/gu, '!').replace(/[A-Z]{1,3}:[A-Z]{1,3}(?![\p{L}\d])/giu, '')
  return (bare.match(/(?<![\p{L}\d_.$])[\p{L}_][\p{L}\d_.]*(?![\p{L}\d_.]|\s*\()/gu) || []).find((w) => !/^(?:[A-Z]{1,3}\d+|TRUE|FALSE)$/i.test(w))
}
// The same for the sheets of a call, before anything is written.
function typed(given, want, ask, again) {
  const { sheets: all, odd } = settle(given, want, ask)
  if (odd) return odd
  const book = new Map((Array.isArray(all) ? all : []).map((s, i) => [titled(s, i), Object.assign(Array.isArray(s?.rows) ? numbered([s.headers || [], ...s.rows]) : new Map(), { sheet: String(s?.name || `Sheet${i + 1}`).slice(0, 31) })]))
  for (const [nth, s] of (Array.isArray(all) ? all : []).entries()) {
    for (const [r, row] of book.get(titled(s, nth))) for (const [c, { x }] of row) {
      const name = x && nameless(x)
      if (/^(?:above|left)$/i.test(name)) return `${letter(c)}${r} on the sheet "${s.name || 'Sheet'}" has the formula =${x}, but no number stands ${/above/i.test(name) ? 'above' : 'to the left of'} it.${advice(book, book.get(titled(s, nth))) || ' Put the amounts in first, or leave this total out.'}`
      if (name) {
        // The headings of the sheet that it names, with their letters: what the model needs to write the cells itself.
        const said = new RegExp(`('(?:[^']|'')+'|[\\p{L}\\d_.]+)!['"]?${name}`, 'iu').exec(x)?.[1].replace(/^'|'$/g, '').replaceAll("''", "'"), rows = said ? book.get(said.toLowerCase()) : book.get(titled(s, nth)), p = rows && plan(rows)
        const there = p?.heads.length ? ` The sheet "${rows.sheet}" has ${p.heads.slice(0, 10).map((h) => `${letter(h.c)} "${h.name.slice(0, 30)}"`).join(', ')}, with its rows in ${p.top + 1} to ${p.end}.` : ''
        return `${letter(c)}${r} on the sheet "${s.name || 'Sheet'}" has the formula =${x}, but "${name}" is no cell${there ? ' and no heading either' : ''}, so Excel would show an error.${there} Write the cells: =SUM(B2:B5), or =January!B2 for a cell of another sheet.`
      }
    }
    const bad = Array.isArray(s?.rows) && !again ? mistyped(numbered([s.headers || [], ...s.rows])) : [], [b] = bad
    if (b) return `${letter(b.col)}${b.at} holds ${b.said} as the total, but ${letter(b.col)}${b.from} to ${letter(b.col)}${b.to} add up to ${b.sum}${bad.length > 1 ? `, and ${bad.slice(1, 6).map((x) => letter(x.col) + x.at).join(', ')} ${bad.length > 2 ? 'are' : 'is'} wrong as well` : ''}. Write "=SUM(ABOVE)" into every total and a formula into every number that follows from one, such as =B2-B5. If a row is missing, add it.`
  }
  return ''
}
const numbered = (all) => new Map(all.map((r, i) => [i + 1, new Map(r.map((v, k) => { const t = v === null || v === undefined ? '' : String(v), f = /^=/.test(t); return [k + 1, { v: f ? '' : t, f, x: f ? t.slice(1).trim() : '', ...(typeof v === 'string' && NUMBER.test(t) && { t: true }) }] }).filter(([, o]) => o.v || o.f))]))
// "4", "1,250.00" and "$900": Excel adds up no text, so the total below them was 0. A column that is meant as numbers gets numbers that look the
// same. A name, a code or a phone number that is written with digits, a date, a year above a column and what begins with 0 stay as they are.
// Words that say so: always, only above a column, and only with the many digits of a telephone or an account.
const last = (words) => new RegExp(String.raw`(?:^|[\s_(-])(?<!(?:^|\s)(?:per|of|this|last|next|each|every|an?|pro|je)[\s_])(?:${words})\s*(?:\([^)]*\))?[^\p{L}\d]*$`, 'iu')
const CODED = last(String.raw`ids?|\p{L}+[\s_-]+(?:no|number|num)|no\.|nr|codes?|sku|ean|upc|gtin|isbn|issn|serial|barcode|zip|postcode|plz|pin|password|version|date|datum|year|jahr|\p{L}+(?:nummer|nr|code|datum|jahr|kennung)`)
const NAMED_BY = last('articles?|artikel|part|product|produkt|item|name|model|section|chapter|key|ref|reference'), DIALLED = last('phone|telephone|tel|telefon|mobile|handy|fax|contact|account|konto|card|number|nummer')
// "1,250" is a thousand in English and 1.25 in most other languages, so the headings have to be English for sure.
const ENGLISH = /\b(?:what|who|amount|costs?|price|paid|spent|sales|revenue|income|expenses?|profit|value|units?|quantity|qty|visitors|people|views|steps|miles|salary|wages?|country|city|month|year|day|category|number|planned|left|weight|height|length|width|size|downloads|calories|customers|orders|employees|members|students|users)\b/i
const DAY = /^(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/, YEAR = /^(?:19|20)\d\d$/, THESE = /^20[1-3]\d$/, GERMAN = /[äöüß]|preis|betrag|menge|summe|kosten|gewicht|kurs|umsatz|anzahl|einnahmen|ausgaben/i
// "Costs | 2025 | 2026": years beside each other are the headings of columns, also further down. "Rent | 2000 | 2000" are amounts.
const dated = (row) => { const list = row.filter((v) => /\d/.test(v ?? '')).map(String); return list.length > 1 && list.every((v, i) => YEAR.test(v) && (!i || +v === +list[i - 1] + 1)) }
// What such a text says with a point before the decimals, and what it says with a comma there.
const says = (t) => [/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/.test(t) ? +t.replaceAll(',', '') : NaN, /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$|^\d+(?:,\d+)?$/.test(t) ? +t.replaceAll('.', '').replace(',', '.') : NaN]
// "kept" holds the texts that stay texts in the workbook, and "paired" says whether a formula looks for the words of this column in another one.
function figures(list, headers, kept, paired) {
  const looks = {}, first = headers.length ? 0 : Math.max(1, look(numbered(list)).top), heads = (headers.length ? headers : list[first - 1] || []).map((h) => String(h ?? '').trim())
  for (let c = 0; c < Math.max(0, ...list.map((r) => r.length)); c++) {
    const found = [], shares = []
    let full = 0, sure = 0, off = CODED.test(heads[c] || '') || NAMED_BY.test(heads[c] || '')
    for (const [i, r] of off ? [] : list.entries()) {
      const t = typeof r[c] === 'string' ? r[c].trim() : r[c]
      if (t === '' || t === null || t === undefined || /^=/.test(t)) continue
      if (typeof t !== 'string') { full++; if (typeof t === 'number') sure++; continue }
      // "Item | 2026" can stand in the first row, and "Phone | 5550142" says itself what it is.
      const name = String(r.slice(0, c).find((v) => /\p{L}/u.test(v ?? '')) || '').trim()
      if (dated(r) || (!headers.length && i < first && THESE.test(t)) || (/^\d+$/.test(t) && (CODED.test(name) || (t.length > 6 && DIALLED.test(name))))) continue
      full++
      const [, less, sign, minus, digits, after] = /^([-−]?)([$€£¥₹]?) ?([-−]?)(\d[\d.,]*) ?([$€£¥₹]?)$/.exec(t) || []
      if (/^-?[\d.,]+ ?%$/.test(t)) sure++, shares.push([i, t])
      else if (!digits) off ||= /\d/.test(t)
      else if (/^(?:0\d|\d{12})/.test(digits) || (/^\d{6,}$/.test(digits) && DIALLED.test(heads[c] || '')) || (less && minus) || (sign && after)) off = true
      else found.push({ i, t, digits, less: less || minus, sign, after })
    }
    // "7.00%" is the number 0.07 that looks like that. As a text it can neither be compared nor drawn in a chart.
    const parts = shares.map(([i, t]) => [i, /^(-?)(\d+)(?:([.,])(\d+))? ?%$/.exec(t), t]), comma2 = parts.some(([, m]) => m?.[3] === ',')
    if (!off && parts.length && parts.every(([, m]) => m && !(m[3] === ',' && m[4].length === 3)) && !(comma2 && parts.some(([, m]) => m[3] === '.')) && !(paired(c + 1) && parts.some(([, , t]) => kept.has(t))))
      for (const [i, m] of parts) {
        // One "19%" between amounts stays a text, or a total would count it. A row of nothing but shares is one kind of number.
        const beside = list[i].filter((v, k) => k !== c && /\d/.test(v ?? '') && !/^=/.test(v)), share = (v) => /%$/.test(String(v).trim()) || (typeof v === 'number' && Object.keys(looks).some((k) => /%$/.test(looks[k]) && k.endsWith(String(i + (headers.length ? 2 : 1)))))
        if (found.length + sure > parts.length && !(beside.length && beside.every(share))) continue
        list[i][c] = +((m[1] ? -1 : 1) * (+`${m[2]}.${m[4] || 0}` / 100)).toFixed(12)
        looks[letter(c + 1) + (i + (headers.length ? 2 : 1))] = '0' + (m[4] ? '.' + '0'.repeat(m[4].length) : '') + '%'
      }
    const texts = found.map((o) => o.digits), all = texts.join(' '), [point, comma] = [0, 1].map((k) => texts.every((t) => says(t)[k] >= 0)), german = GERMAN.test(heads.join(' ')), money = found.some((o) => o.sign || o.after)
    const english = !german && !found.some((o) => o.after) && (ENGLISH.test(heads.join(' ')) || found.some((o) => /[$£₹¥]/.test(o.sign)))
    // "1.9" and "1.10" are versions or chapters, and as numbers 1.10 would come before 1.9.
    if (!money && ![AMOUNT, PRICE, MONEY].some((x) => x.test(heads[c] || '')) && texts.every((t) => /^\d+\.\d+$/.test(t)) && texts.some((t) => /\.\d$/.test(t)) && texts.some((t) => /\.\d0$/.test(t))) off = true
    // One cell such as "12.50" or "1.250,00" shows how the whole column is written. "1.250" alone may be both, and so may "1,250" outside of an English table: they stay.
    const how = point && !comma ? 0 : comma && !point ? (german || /\.\d{3},/.test(all) || money ? 1 : -1) : point && !all.includes('.') && (english || !all.includes(',')) ? 0 : -1
    if (off || !texts.length || how < 0 || (paired(c + 1) && found.some((o) => kept.has(o.t))) || (sure + texts.length) * 5 < full * 3 || texts.every((t) => DAY.test(t)) || new Set(found.map((o) => o.sign || o.after).filter(Boolean)).size > 1) continue
    for (const { i, digits, less, sign, after } of found) {
      const [whole, part = ''] = digits.split(how ? ',' : '.'), form = (sign || after || /[.,]/.test(whole) ? '#,##0' : '0') + (part && '.' + '0'.repeat(part.length))
      list[i][c] = says(digits)[how] * (less ? -1 : 1)
      if (form[0] === '#' || part.endsWith('0')) looks[letter(c + 1) + (i + (headers.length ? 2 : 1))] = sign ? `"${sign}"${form}` : after ? `${form} "${after}"` : form
    }
  }
  return looks
}
// The formula that belongs into a total, or nothing when that is not certain.
function right(at, r, c, x) {
  // "=SUM(B9:E9)" in E9 was meant for its row, also in a row that is a total itself. Only the cell itself has to go.
  const m = RANGE.exec(x || ''), from = m && +m[2] === r && +m[4] === r && column(m[1]) < c && column(m[3]) >= c ? column(m[1]) : 0
  if (from && Array.from({ length: c - from }, (_, k) => from + k).every((k) => at.number(at.cell(k, r)) && !APART.test(at.title(k)))) return `SUM(${letter(from)}${r}:${letter(c - 1)}${r})`
  if (at.label(r)) {
    if (/average|durchschnitt|promedio|moyenne/i.test(at.label(r)) || (at.label(r - 1) && !at.single(r))) return ''
    // In a table to fill in, the total may stand under another column than the one it adds up, when that one has no total of its own.
    const col = m && column(m[1]) === column(m[3]) && waits(at, column(m[1])) && at.empty && !at.cell(column(m[1]), r) ? column(m[1]) : c
    const cells = above(at, r, c, GRAND.test(at.label(r))) || later(at, r, col, GRAND.test(at.label(r)))
    if (/:/.test(cells) || cells) for (let i = r - 1; i > at.top && i > r - 8; i--) if ([...at.rows.get(i)?.values() || []].some((o) => !o.f && LESS.test(o.v))) return ''
    return cells && `SUM(${cells})`
  }
  if (r > at.top && SUMMARY.test(at.title(c))) {
    const cells = left(at, r, c)
    if (!cells) return ''
    for (let k = c - 1; k > 0 && at.number(at.cell(k, r)); k--) if (APART.test(at.title(k))) return ''
    return `SUM(${cells})`
  }
  // One letter off, in a row without a name: "=SUM(D2:D5)" right below the amounts C2 to C5, and nothing stands in D.
  const [k, r1, r2] = m ? [column(m[1]), +m[2], +m[4]] : []
  if (m && k !== c && k === column(m[3]) && r1 <= r2 && r2 < r && !at.title(k) && !UNIT.test(at.title(c)) && Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i).every((i) => at.number(at.cell(c, i)) && !at.cell(k, i))) return `SUM(${letter(c)}${r1}:${letter(c)}${r2})`
  return ''
}
// What is wrong with the sum in this cell: { what, sure, cells }.
// "Total value 50146, outlier transaction ID 88, peak latency 942 ms" below each other in one column: their sum means nothing.
const NAMED = /\b(?:id|ids|identifier)\b\W*$|\b(?:id|identifier) (?:of|with|for)\b/i, MS = /(?<!\d ?)\bms\b|\b[Mm]illiseconds?\b/, TIMED = /\blatency\b/i, CASH = /[$€£¥₹]|\b(?:usd|eur|gbp|chf|cad|aud|jpy|inr|dollars?|euros?)\b/i, MONEY = /[$€£]|\b(?:usd|eur|gbp|dollars?|revenue|amount|cost|spend|sales|income)\b/i
function mixed(at, c, from, to) {
  const list = []
  for (let i = from; i <= to; i++) {
    const row = at.rows.get(i)
    if (!row || !at.number(at.cell(c, i))) continue
    const said = [...row].filter(([k, o]) => k < c && !at.number(o) && /\p{L}/u.test(o.v)).map(([, o]) => o.v).join(' ').replaceAll('_', ' ').trim()
    if (said) list.push(said)
  }
  // "Latency penalty (USD)" is an amount of money, and so is a "Latency penalty" below "Cost (USD)". "Peak latency (ms)" is none anywhere, and "MS Office" is no time.
  const ids = list.filter((s) => NAMED.test(s)), slow = list.filter((s) => (MS.test(s) || (TIMED.test(s) && !MONEY.test(s) && !CASH.test(at.title(c)))) && !NAMED.test(s) && !CASH.test(s)), paid = list.filter((s) => MONEY.test(s) && !NAMED.test(s) && !slow.includes(s))
  const found = ids.length && ids.length < list.length ? [ids[0], list.find((s) => !NAMED.test(s))] : slow.length && paid.length ? [slow[0], paid[0]] : []
  return found.map((s) => `"${s.slice(0, 50)}"`).join(' and ')
}
// A column to fill in later has a heading and nothing with digits yet, and either the whole workbook is still empty or the heading says it. An
// empty "Revenue" beside filled "Units" is a mistake. An empty "Difference" only waits as long as the spending does: it is worked out.
const LATER = /(?<!\p{L})(?:(?:units?|pieces|items|cups|tickets) sold|actual\p{L}*|spent|spending|ist|ausgegeben|tatsächlich\p{L}*)(?!\p{L})/iu, WORKED = /(?<!\p{L})(?:remaining|left|difference|variance|differenz|rest|übrig)(?!\p{L})/iu, SOME = /^-?(?:[$€£¥₹]|[A-Z]{3})? ?-?\d(?:[\d.,' ]*\d)? ?(?:[$€£¥₹]|[A-Z]{3})?$/
// The amounts can be had: a file or data is named, or the request wants a file and says more than what a table to fill in is for. Then no cell waits.
// "Salary 4200, rent 1300 and food 450" are the plan. What is really spent nobody knows yet, so that column still waits: 'typed'.
const sourced = (ask) => { const { wanted, blank } = require('./wanted-kind.cjs'); return /\.(?:csv|tsv|json|txt|pdf|docx?|db|sqlite3?|parquet)\b|(?<!\p{L})(?:aus|daten|anhang)(?!\p{L})/iu.test(ask || '') || (wanted(ask).length > 0 && !blank(ask) && (require('./given.cjs').amounts(ask).length > 1 && !LATER.test(ask) ? 'typed' : true)) }
// "Whole budget 20000" is the sum to stay within. With nothing else beside it the costs are still to come.
const STAYS = /^\W*(?:(?:whole|total|overall|available|max(?:imum)?|planned|my|our) )*(?:budget|limit|funds)(?: (?:limit|cap|available|total))?\W*$/i
const within = (row) => [...row.values()].some((o) => !o.f && STAYS.test(o.v))
function waits(at, c) {
  const { rows, top, title } = at, all = (at.open ??= new Map())
  if (!all.has(c)) {
    const bare = (!at.strict || (at.strict === 'typed' && LATER.test(title(c)))) && (!top || !!title(c)) && !SUMMARY.test(title(c)) && ![...rows].some(([r, row]) => r > top && row.has(c) && !row.get(c).f && /\d/.test(row.get(c).v) && !within(row))
    // Days and other numbers in front of the rows are names.
    if (bare) at.empty ??= ![...(at.book?.values() || [rows])].some((list) => { const { top } = look(list); return [...list].some(([r, row]) => r > top && !within(row) && [...row].some(([k, o]) => k > 1 && !o.f && (NUMBER.test(o.v) || SOME.test(o.v)) && /[1-9]/.test(o.v) && !YEAR.test(o.v) && !/^\d+\.\d+\.\d{4}$/.test(o.v))) })
    all.set(c, bare && (at.empty || LATER.test(title(c)) || (WORKED.test(title(c)) && [...rows.get(top).keys()].some((k) => LATER.test(title(k)) && waits(at, k)))))
  }
  return all.get(c)
}
// A budget to fill in: empty amounts and their total, below them or at the end of the row. It shows 0 until somebody writes there.
// Where another column holds the numbers and has no total, the sum was meant for that one.
function fills(at, r, c, c1, r1, c2, r2) {
  const { rows, top, cell, title, number } = at, below = c1 === c && c2 === c && r2 < r
  // Nothing is filled in anywhere yet: a total may also stand under another column. That one holds no names and has no total of its own.
  if (r2 < r && r1 > top && (c1 === c || c1 !== c2 || (!cell(c1, r) && !Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i).some((i) => cell(c1, i)))) && Array.from({ length: c2 - c1 + 1 }, (_, k) => c1 + k).every((k) => waits(at, k)) && at.empty) return true
  if (!(below || (r1 === r && r2 === r && c2 < c)) || !Array.from({ length: c2 - c1 + 1 }, (_, k) => c1 + k).every((k) => waits(at, k))) return false
  if (!below) return !number(cell(c1 - 1, r)) || APART.test(title(c1 - 1))
  const summed = (k) => [...rows.values()].some((row) => row.get(k)?.f)
  return ![...(rows.get(top) || [])].some(([k, o]) => k > 1 && k !== c && !UNIT.test(o.v) && !PIECE.test(o.v) && !summed(k) && [...rows].some(([i, row]) => i > top && i >= r1 && i <= r2 && number(row.get(k))))
}
// Savings, debts and the like may be left out of the costs on purpose.
const KEPT = /sav(?:e|ing)|debt|loan|goal|invest|fund|retire|reserve|contingen|buffer|tax|tip|spar|rücklage|kredit|schuld|steuer/i
function fault(at, r, c, x, book) {
  const m = RANGE.exec(x || '')
  if (!m) return hollow(at, r, c, x, book)
  const [c1, r1, c2, r2] = [column(m[1]), +m[2], column(m[3]), +m[4]], { cell, number, title } = at
  if (c >= c1 && c <= c2 && r >= r1 && r <= r2) return { what: 'adds up itself', sure: true, never: true }
  let any = false, single = false, twice = false
  const texts = []
  for (let i = r1; i <= Math.min(r2, r1 + 5000); i++) for (let k = c1; k <= Math.min(c2, c1 + 80); k++) if (number(cell(k, i))) { any = true; at.label(i) ? (twice ||= single) : (single = true); if (cell(k, i).t && i > at.top && !(i < 2 && THESE.test(cell(k, i).v)) && !dated([...at.rows.get(i).values()].map((o) => o.v))) texts.push(letter(k) + i) }
  if (texts.length) return { what: `adds up numbers that are written as text and count as 0 (${texts.slice(0, 4).join(', ')})`, sure: true, right: '' }
  if (!any) {
    if (!fills(at, r, c, c1, r1, c2, r2)) return { what: 'adds up only empty cells', sure: true }
    // Between the sum and its total stands one more row to fill in. The sum of one cell was counted wrongly. Savings below the costs may be left out on purpose.
    const [, first, last = first] = (c1 === c && at.label(r) && /^[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec(later(at, r, c, GRAND.test(at.label(r))))) || []
    const own = sided(at.name(r)), apart = (i) => own && side(at.name(i)) === -own
    return first && r1 >= +first && r2 < +last && !Array.from({ length: last - r2 }, (_, i) => r2 + 1 + i).some(apart) ? { what: 'leaves out a neighbour', sure: r1 === r2 || (r1 === +first && !Array.from({ length: last - r2 }, (_, i) => at.name(r2 + 1 + i)).some((n) => !n || KEPT.test(n))), cells: Array.from({ length: last - r2 }, (_, i) => letter(c) + (r2 + 1 + i)) } : null
  }
  if (twice && c1 === c && c2 === c && at.label(r)) return { what: 'adds up another total as well', sure: true }
  const odd = c1 === c && c2 === c && r2 < r && r2 - r1 < 30 ? mixed(at, c, r1, r2) : ''
  if (odd) return { what: `adds up things of different kinds (${odd}), so its result means nothing. Leave such a total out, or put the rows of the source on a sheet of their own and sum their amounts there`, sure: true, right: '' }
  if (c1 === c && c2 === c && r2 < r) for (let i = r1; i <= Math.min(r2, r1 + 5000); i++) if (at.other(r, i) && number(cell(c, i))) return { what: 'adds up a row that is no part of it, such as the income in the costs', sure: true }
  if (r1 === r && r2 === r && c2 < c) for (let k = c1; k <= c2; k++) if (at.aside(c, k) && number(cell(k, r))) return { what: 'adds up a column that is no part of it, such as the income in the costs', sure: true }
  // "=SUM(B2:B7)" below the numbers of column E: the total of another column. Right beside its label it may stand for any column.
  if (c1 === c2 && c1 !== c && r2 < r && at.label(r) && !at.cell(c1, r) && !at.cell(c - 1, r)?.v && /:/.test(above(at, r, c))) return { what: 'adds up another column', sure: true }
  const out = []
  if (r1 === r && r2 === r && c2 < c) for (let k = c2 + 1; k < c && number(cell(k, r)); k++) { if (!APART.test(title(k))) out.push(letter(k) + r) }
  else if (c1 === c && c2 === c && r2 < r) for (let i = r2 + 1; i < r && number(cell(c, i)); i++) { if (![...at.rows.get(i).values()].some((o) => APART.test(o.v))) out.push(letter(c) + i) }
  // "Total Day 1" adds up the rows of that day, and the rows below them belong to the next one.
  const group = low(at.label(r)), of = (i) => [...(at.rows.get(i)?.values() || [])].some((o) => !o.f && low(o.v) === group)
  if (group && c1 === c && c2 === c && Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i).every(of) && !out.some((l) => of(+l.replace(/\D/g, '')))) return null
  // Only what reaches up to the sum without a gap was forgotten.
  return out.length && number(r1 === r ? cell(c - 1, r) : cell(c, r - 1)) ? { what: 'leaves out a neighbour', sure: !!at.label(r) && !!at.label(r1) && c1 === c, cells: out } : null
}
// "=MAXIFS(B:B)": without a condition Excel shows an error, or calls the whole file damaged.
const NEEDS = { MAXIFS: [3, 1], MINIFS: [3, 1], SUMIFS: [3, 1], AVERAGEIFS: [3, 1], COUNTIFS: [2, 0], SUMIF: [2, 3], AVERAGEIF: [2, 3], COUNTIF: [2, 2], VLOOKUP: [3, 4], HLOOKUP: [3, 4], MATCH: [2, 3], IF: [2, 3] }
// The values in the brackets of a call, from the place behind its bracket on, and where it closes.
function inside(x, i) {
  const list = ['']
  for (let depth = 1, quote = ''; i < x.length; i++) {
    const c = x[i]
    // "Table1[Order '#]": inside the name of a column the ' only marks the sign after it.
    if (c === "'" && !quote && /\[[^\]]*$/.test(list[list.length - 1])) { list[list.length - 1] += c + (x[++i] ?? ''); continue }
    if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === "'") quote = c; else if ('({['.includes(c)) depth++; else if (')}]'.includes(c) && !--depth) break
    if (c === ',' && depth === 1 && !quote) list.push('')
    else list[list.length - 1] += c
  }
  return { list, end: i }
}
function refuses(x) {
  for (const m of x.matchAll(/(?<![\w])(?:_xlfn\.)?([A-Z]+)\(/g)) {
    const need = Object.hasOwn(NEEDS, m[1]) && NEEDS[m[1]]
    if (!need) continue
    const { list } = inside(x, m.index + m[0].length), n = list.length > 1 || list[0].trim() ? list.length : 0
    const pairs = need[1] < 2 && /IFS$/.test(m[1])
    if (n < need[0] || (pairs ? n % 2 !== need[1] : n > need[1])) return `gives ${m[1]} ${n} value${n === 1 ? '' : 's'}, which Excel refuses. It needs ${pairs ? `${need[0]} or more, always a range and its condition together` : need[0] === need[1] ? need[0] : `${need[0]} or ${need[1]}`}${/^M(?:AX|IN)IFS$/.test(m[1]) ? `. Without a condition ${m[1].slice(0, 3)} is enough` : ''}`
  }
  return ''
}
// A formula without what stands in its brackets.
const shut = (x) => { for (let y = x.replace(/"[^"]*"/g, ''); ; ) { const z = y.replace(/\([^()]*\)/g, ''); if (z === y) return y; y = z } }
// "=Transactions!B2:B5" names cells and not what to do with them, and a sheet that is not there has none.
function nowhere(x, book) {
  const all = reads(x), [one] = all, gone = book && all.find((o) => o.sheet !== undefined && !/[[:]/.test(o.sheet) && !book.has(o.sheet.toLowerCase()))
  if (gone) return `names the sheet "${gone.sheet}", which is not there${book.has(gone.sheet.slice(0, 31).toLowerCase()) ? `, since Excel cuts a name after 31 letters. Give that sheet a shorter name` : ''}`
  return one?.said === x.trim() && (one.c1 !== one.c2 || one.r1 !== one.r2) ? `names a whole range and not what to do with it, so an error or a single value shows. A total is =SUM(${one.said})` : ''
}
// "=SUMIF(D:D,"Income")" adds up the cells that say "Income" themselves, and a word is no number: it stays 0, whatever the sheet holds.
// SUMIFS with one condition is SUMIF with the sum in front.
const plural = (x) => x.replace(/(?<![\w.])SUMIFS\(((?:'[^']*'!)?[^,()'"]+),((?:'[^']*'!)?[^,()'"]+),([^,()]+)\)/gi, (_, sum, range, word) => `SUMIF(${range.trim()},${word.trim()},${sum.trim()})`)
const MATCHES = /(?<![\w.])(?:SUM|AVERAGE)IF\(/gi, SALDO = /balance|saldo|running|cumulative|kumul/i
function wordless(at, r, c, x, book) {
  const low = (o) => (o && !o.f ? o.v.trim().toLowerCase() : ''), rowsOf = (o) => (o?.sheet === undefined ? at.rows : book?.get(o.sheet.toLowerCase()))
  // Every such call: where it looks, for which word, and what it adds up.
  const calls = (y) => [...y.matchAll(MATCHES)].map((m) => {
    const from = m.index + m[0].length, { list: [range, said = '', sum = ''], end } = inside(y, from), [place, cell, add] = [range, said, sum].map((v) => reads(v).find((o) => o.said === v.trim()))
    const word = /^\s*"=?([^"]*)"\s*$/.exec(said)?.[1].trim().toLowerCase() ?? (cell && cell.sheet === undefined ? low(at.cell(cell.c1, cell.r1)) : '')
    return { from, end, range, said, place, add, mean: /^a/i.test(m[0]), alone: !sum.trim(), word: /\p{L}/u.test(word) && !/^[<>]/.test(word) ? word : '' }
  })
  const same = (a, b) => !!a && a.sheet === b?.sheet && a.c1 === b.c1 && a.c2 === b.c2
  // What stands in a column below the headings: how many numbers, and the words. A summary asks for the same columns again and again.
  const kept = (key, make) => { const all = (at.kept ??= new Map()); if (!all.has(key)) all.set(key, make()); return all.get(key) }
  const table = (rows) => kept(rows, () => ({ ...look(rows), keys: [...new Set([...rows.values()].flatMap((row) => [...row.keys()]))], cols: new Map() }))
  const column = (rows, k) => {
    const { top, number, cols } = table(rows)
    if (!cols.has(k)) { const list = [...rows].filter(([i, row]) => i > top && row.has(k)).map(([, row]) => row.get(k)); cols.set(k, { n: list.filter(number).length, words: list.map(low).filter((v) => /\p{L}/u.test(v)) }) }
    return cols.get(k)
  }
  x = plural(x)
  const bad = calls(x).filter((a) => {
    if (!a.word || a.alone || same(a.place, a.add)) return !!a.word
    // "SUMIF(D:D,"Income",C:C)": the numbers and the words have changed places.
    const [among, sum] = [a.place, a.add].map((o) => o && rowsOf(o) && column(rowsOf(o), o.c1))
    // "SUMIF(Category,"Expense",Amount)" where "Expense" stands under Type: the names in this column are no kinds, and no sum of this sheet finds its word there.
    // The name of an account may stand under "From" and be missing under "To": nothing went there, and 0 is right.
    if ((sided(a.word) || /^(?:credits?|debits?)$/.test(a.word)) && among?.words.length && sum?.n && a.place.c1 === a.place.c2 && !among.words.includes(a.word)) {
      const rows = rowsOf(a.place), others = table(rows).keys.filter((k) => k !== a.place.c1 && column(rows, k).words.includes(a.word))
      const near = [...at.rows.values()].flatMap((row) => [...row.values()]).flatMap((o) => (o.x ? calls(typo(plural(o.x))) : [])).filter((o) => o.word && same(o.place, a.place))
      if (rows !== at.rows && others.length === 1 && !near.some((o) => among.words.includes(o.word))) return true
    }
    return !!among && !!sum && !sum.n && (sum.words.includes(a.word) || (sum.words.length > 0 && among.n > 0 && !among.words.length))
  })
  // The words stand in the column with the same heading as in front of the sum, or in the one that holds what the formulas of this sheet look for
  // there nearly alone. "Utilities" may also be a description, and a wrong column would be worse than none.
  const right = ({ place, range, said, word, mean }) => {
    const rows = place && rowsOf(place)
    // Beside its data the sheet names each word once more in front of the sum. That column and the one of the sums are no data.
    const near = [...at.rows.get(r)].findLast(([k, o]) => k < c && /\p{L}/u.test(low(o)))?.[0], beside = rows === at.rows && place.r1 <= r && r <= place.r2 ? [c, near] : []
    if (!rows || place.c1 !== place.c2 || beside.includes(place.c1) || /[*?]/.test(word)) return ''
    const { title, keys } = table(rows), alike = (k, m) => !!title(k) && title(k).trim().toLowerCase() === at.title(m).trim().toLowerCase()
    const asked = kept('asked', () => [...at.rows.values()].flatMap((row) => [...row.values()]).flatMap((o) => (o.x ? calls(typo(plural(o.x))) : []))), sought = new Set(asked.filter((a) => a.word && same(a.place, place)).map((a) => a.word))
    const cols = keys.filter((k) => !beside.includes(k)).map((k) => ({ k, ...column(rows, k) })), numbers = cols.filter((o) => o.n > o.words.length)
    const [words, next] = cols.map((o) => ({ k: o.k, own: o.words.includes(word), kin: alike(o.k, near), hits: o.words.filter((w) => sought.has(w)).length })).filter((o) => o.hits).sort((a, b) => b.kin - a.kin || b.hits - a.hits)
    // Hours and pay may both be meant, or the score and the hours. Then the heading above the formula has to say which. Years, codes and the
    // days in the first column are no amounts, also where the formula points at them.
    const all = numbers.filter((o) => alike(o.k, c) || (!CODED.test(title(o.k)) && !SALDO.test(title(o.k)) && (o.k > Math.min(...keys) || AMOUNT.test(title(o.k))))), [sum] = all.some((o) => o.k === place.c1) ? [{ k: place.c1 }] : all.length > 1 ? all.filter((o) => alike(o.k, c)) : all
    // Most of the words are types and "Rent" is a category: this word stands in another column.
    if (!words || !sum || (next && next.kin === words.kin && next.hits * 3 > words.hits) || (!words.own && cols.some((o) => o.words.includes(word)))) return ''
    // Prices of one piece are not added up, and neither pieces stand under "Revenue" nor money under "Count".
    const head = at.title(c), col = title(sum.k)
    if (!alike(sum.k, c) && ((!mean && PRICE.test(col)) || (MANY.test(head) && !MANY.test(col)) || (MONEY.test(head) && PIECE.test(col)))) return ''
    const i = range.lastIndexOf('!') + 1, onto = (k) => (range.slice(0, i) + range.slice(i).replace(/[A-Z]{1,3}/gi, letter(k))).trim()
    return [onto(words.k), said.trim(), onto(sum.k)].join(',')
  }
  if (!bad.length) return null
  let now = x
  for (const a of bad.reverse()) { const inner = right(a); now = now && inner && now.slice(0, a.from) + inner + now.slice(a.end) }
  return { what: 'looks for a word and names no column with the numbers that belong to it, so it stays 0', sure: true, right: now }
}
// "=SUM($D$2:D2)" in every row: a running total that stands still. Gives the formula of this row.
// "Total Income" beside =SUM(Transactions!D1:D13): a column over there says which rows are income, and the sum takes the rent as well. Only what
// contradicts itself counts: rows that have a line of their own beside this one, or amounts of the other sign. "Other" may collect many names.
const ALL = /(?<!\p{L})(?:(?:sub|grand|overall)[ -]?)?(?:totals?|sums?|summe|gesamt)(?!\p{L})(?: (?:of|for|von|für)(?!\p{L}))?/giu
const low = (s) => s.replace(ALL, ' ').replace(/[\s:]+/g, ' ').trim().toLowerCase(), called = (at, r, c) => low([...at.rows.get(r)].findLast(([k, v]) => k < c && !v.f && /\p{L}/u.test(v.v))?.[1].v || '')
const REST = /^(?:others?|misc\p{L}*|rest|remaining|sonstige\p{L}*|divers\p{L}*|übrige\p{L}*)$/u, BACK = /refund|return|rebate|cash ?back|discount|rabatt|credit|correct|adjust|\btax|\bfees?\b|steuer|korrektur|storno|gutschrift|erstatt/i
const PLANNED = /plan|budget|goal|target|forecast|estimate|\bsoll|ziel/i, PERIOD = /(?<!\p{L})(?:jan|feb|mar|mär|apr|may|mai|jun|jul|aug|sep|oct|okt|nov|dec|dez)\p{L}{0,6}(?!\p{L})|(?<!\d)(?:19|20)\d\d(?!\d)|\bq[1-4]\b|\bweek|\bkw\b/iu
// SUMIF finds the rows of a word when the column names a kind for every row: some words come again, none stands only in the first row of its block,
// and none has blanks behind it.
const kinds = (lines, word, of, raw) => new Set(of.values()).size < of.size && !/[*?~]|^[<>=]/.test(word) && lines.every((i, n) => (of.has(i) ? of.get(i).toLowerCase() !== word || raw(i).toLowerCase() === word : !n || of.get(lines[n - 1])?.toLowerCase() !== word))
// Of a finished file only the first 5000 rows are read, and more may follow.
const down = (k, from, last) => (last < 5000 ? `${letter(k)}${from}:${letter(k)}${last}` : `${letter(k)}:${letter(k)}`)
// =SUM(Housing!B:B) beside "Housing", and there is no such sheet: Housing is a category in the one sheet with the data.
function category(at, r, c, x, book) {
  const said = /^SUM\((.+)\)$/i.exec(x)?.[1].trim(), [o, more] = said ? reads(said) : [], name = o?.sheet?.toLowerCase(), found = []
  if (more || !name || !book || book.has(name) || called(at, r, c) !== low(name)) return null
  // "=SUM(Housing!B:B) | =SUM(Housing!C:C)": two columns of that sheet are two things, and the data has one.
  if ([...at.rows.values()].some((row) => [...row.values()].some((v) => v.f && reads(v.x).some((p) => p.sheet?.toLowerCase() === name && p.c1 !== o.c1)))) return null
  for (const [key, rows] of book) {
    // This sheet itself, of which the book may hold a copy.
    if (rows === at.rows || rows.get(r)?.get(c)?.x === x || rows.size > 20000) continue
    const { top, label, title } = look(rows), lines = [...rows].filter(([i]) => i > top && !label(i)), keys = [...new Set(lines.flatMap(([, row]) => [...row.keys()]))]
    const amounts = keys.filter((k) => lines.filter(([, row]) => row.has(k) && !row.get(k).f && NUMBER.test(row.get(k).v)).length * 2 > lines.length && !UNIT.test(title(k)) && !SALDO.test(title(k)))
    const words = keys.map((k) => [k, lines.map(([, row]) => row.get(k)).find((v) => v && !v.f && v.v.trim().toLowerCase() === name)?.v.trim()]).filter(([, v]) => v)
    if (amounts.length !== 1 || words.length !== 1) { if (words.length) return null; continue }
    // A plan names each category once, or says so above its numbers. What was really spent stood in the sheet that is missing.
    if (PLANNED.test(title(amounts[0])) && !PLANNED.test(at.title(c))) return null
    const full = lines.filter(([, row]) => row.has(amounts[0])), of = new Map(full.filter(([, row]) => /\p{L}/u.test(row.get(words[0][0])?.v || '')).map(([i, row]) => [i, row.get(words[0][0]).v.trim()]))
    if (!kinds(full.map(([i]) => i), name, of, (i) => rows.get(i).get(words[0][0]).v)) return null
    const area = (k) => `'${(rows.sheet || key).replaceAll("'", "''")}'!${down(k, lines[0][0], lines.at(-1)[0])}`
    found.push(`SUMIF(${area(words[0][0])},"${words[0][1].replaceAll('"', '""')}",${area(amounts[0])})`)
  }
  return found.length === 1 ? { what: `names the sheet "${o.sheet}", which is not there`, sure: true, right: found[0] } : null
}
// "Total Income" that reads one single cell of the sheet with the entries: a word, a heading, or a row that is something else. The sum of all rows
// with that name is meant, when the column of the kinds has it.
function lone(at, r, c, x, book) {
  const [o, more] = reads(x), rows = o?.sheet === undefined ? null : book?.get(o.sheet.toLowerCase())
  if (more || !rows || rows === at.rows || o.said !== x.trim() || o.c1 !== o.c2 || o.r1 !== o.r2 || rows.size > 20000 || UNIT.test(at.title(c))) return null
  const own = called(at, r, c), v = rows.get(o.r1)?.get(o.c1), { label, number } = look(rows)
  if (!own || !at.label(r) || label(o.r1)) return null
  const word = !v || (!v.f && !number(v)), said = [...(rows.get(o.r1) || [])].filter(([, w]) => !w.f && /\p{L}/u.test(w.v)).map(([, w]) => stem(low(w.v)))
  if (!word && (!said.length || said.includes(stem(own)))) return null
  const now = byName(own, book, at.rows)
  return now ? { what: word ? 'reads a cell that holds no number, so the total is missing' : `stands beside "${own}" and reads one row that is something else`, sure: true, right: now } : null
}
function misnamed(at, r, c, x, book) {
  const said = /^SUM\((.+)\)$/i.exec(x)?.[1].trim(), [o, more] = said ? reads(said) : [], rows = o?.sheet === undefined ? null : book?.get(o.sheet.toLowerCase())
  if (more || !rows || rows === at.rows || rows.get(r)?.get(c)?.x === x || o.said !== said || o.c1 !== o.c2 || rows.size > 20000) return null
  const kept = (key, make) => { const all = (at.kept ??= new Map()); if (!all.has(key)) all.set(key, make()); return all.get(key) }
  // The names in front of the formulas of this column, each with its formulas and with the words as they stand there.
  const own = stem(called(at, r, c)), label = (i) => [...at.rows.get(i)].findLast(([k, v]) => k < c && !v.f && /\p{L}/u.test(v.v))?.[1].v.trim().toLowerCase()
  const here = kept('called' + c, () => { const all = new Map(); for (const [i, row] of at.rows) if (row.get(c)?.f && called(at, i, c)) { const of = stem(called(at, i, c)); all.set(of, [...(all.get(of) || []), { x: row.get(c).x, label: label(i) }]) } return all })
  if (!own || SALDO.test(at.title(c))) return null
  // The rows with an amount, and for every other column the word that stands there.
  const { lines, words, torn, months, head } = kept(`${o.sheet.toLowerCase()}!${o.c1}`, () => {
    const { top, number, label, title } = look(rows), lines = [...rows].filter(([i, row]) => i > top && !label(i) && number(row.get(o.c1)) && (row.get(o.c1).f || +row.get(o.c1).v)), words = new Map()
    for (const [i, row] of lines) for (const [k, v] of row) if (k !== o.c1 && !v.f && /\p{L}/u.test(v.v)) words.set(k, (words.get(k) || new Map()).set(i, v.v.trim()))
    // A heading further down begins another table.
    const torn = [...rows].some(([i, row]) => i > lines[0]?.[0] && i < lines.at(-1)[0] && !number(row.get(o.c1)) && /\p{L}/u.test(row.get(o.c1)?.v || ''))
    const months = new Set(lines.flatMap(([, row]) => [...row.values()].map((v) => /^\d{4}-\d\d(?=-\d\d)/.exec(v.v)?.[0]).filter(Boolean))).size
    return { lines: lines.map(([i, row]) => ({ i, sum: /SUM/i.test(row.get(o.c1).x), sign: row.get(o.c1).f ? 0 : Math.sign(row.get(o.c1).v) })), words, torn, months, head: title(o.c1) }
  })
  // "Anna" beside the sum of the sheet or of the column "Anna": all of it is meant, also what she paid for Ben.
  if ([o.sheet, head].some((s) => ` ${s.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ')} `.includes(` ${own} `) && !(INCOME.test(s) && COSTS.test(s)))) return null
  const says = (of, i) => of.has(i) ? stem(of.get(i)) : undefined, inside = lines.filter(({ i }) => i >= o.r1 && i <= o.r2), line = new Set([...at.rows.get(r)].filter(([k, v]) => k < c && !v.f).map(([, v]) => stem(low(v.v))))
  // "Website | Anna": the rows are those of the project, and Anna only leads it. What Anna gets stands in the column "To" and not in "From".
  // With one name in front of the formula, that is right only when no other row has it.
  if ([...words.values()].some((of) => [inside, lines].map((l) => l.every(({ i }) => line.has(says(of, i)))).join() === 'true,false' && !(line.size === 1 && lines.some((l) => !inside.includes(l) && line.has(says(of, l.i)))))) return null
  const all = [...words].map(([k, of]) => ({ k, of, mine: lines.filter(({ i }) => says(of, i) === own), score: new Set([...of.values()].map(stem).filter((v) => here.has(v))).size })).filter((f) => f.mine.length).sort((a, b) => b.score - a.score || b.mine.length - a.mine.length), [found] = all
  if (!found || lines.some((l) => l.sum)) return null
  const { k, of, mine } = found
  // "Expense" and "Expenses" in one column: SUMIF would find only one of the two.
  if (new Set(mine.map(({ i }) => of.get(i).toLowerCase())).size > 1) return null
  const sign = mine.every((l) => l.sign === mine[0].sign) ? mine[0].sign : 0
  const others = inside.filter(({ i, sign: s }) => { const v = says(of, i); return v && v !== own && (here.has(v) || (sign && s === -sign && mine.length > 1 && !BACK.test(v) && !REST.test(own))) }), against = others.filter((l) => sign && l.sign === -sign), name = (list) => [...new Set(list.map(({ i }) => of.get(i)))]
  // "Kitchen, Cabinets, Sink": each name stands there once, and the kitchen is the group of the rows below it.
  const missing = mine.filter((l) => !inside.includes(l))
  if ((!others.length && (!missing.length || inside.some((l) => !mine.includes(l)))) || (!against.length && of.size === lines.length && new Set(of.values()).size === of.size)) return null
  // Certain is: rows of this name are left out, the same sum stands beside another of these names, or income and costs are added up together.
  // Rows that the column itself calls expenses are never income, whatever sign they have.
  const wrong = mine.some((l) => !inside.includes(l)) || (sided(own) && others.some(({ i }) => sided(of.get(i)) === -sided(own))) || others.some(({ i }) => here.get(says(of, i))?.some((o) => o.x === x)) || (against.length > 0 && (inside.length === lines.length || name(against).length > 1) && [own, ...name(against)].some((v) => INCOME.test(v) || COSTS.test(v)))
  // And SUMIF has to give what this cell stands for: one table and one kind of names, no month beside another month, no second
  // line of this name, and no block that another column names, such as the rows of the north.
  const cross = [...at.rows.get(r)].some(([n, v]) => n !== c && v.x !== x && /^SUM\([^()]*\)$/i.test(v.x || '') && reads(v.x).some((p) => p.sheet?.toLowerCase() === o.sheet.toLowerCase() && p.c1 <= o.c1 && p.c2 >= o.c1))
  const block = inside.length > 1 && [...words].some(([n, w]) => n !== k && says(w, inside[0].i) && inside.every(({ i }) => says(w, i) === says(w, inside[0].i)) && !lines.every(({ i }) => says(w, i) === says(w, inside[0].i)))
  const fits = !torn && !cross && !block && !REST.test(own) && here.get(own).filter((o) => o.label === label(r)).length === 1 && all.every((f) => f.mine.every((l) => mine.includes(l))) && kinds(lines.map((l) => l.i), of.get(mine[0].i).toLowerCase(), of, (i) => rows.get(i).get(k).v) && !(months !== 1 && inside.length < lines.length && PERIOD.test(`${at.title(c)} ${at.tab}`)), sure = wrong && fits
  const to = o.said.slice(0, o.said.lastIndexOf('!') + 1), [from, last] = [lines[0].i, lines.at(-1).i], area = (n) => to + down(n, from, last), what = `stands beside "${of.get(mine[0].i)}" and also adds up rows that are ${name(others).slice(0, 3).map((n) => `"${n}"`).join(', ')}`
  const only = fits ? `SUMIF(${area(k)},"${of.get(mine[0].i).replaceAll('"', '""')}",${area(o.c1)})` : ''
  if (!others.length) {
    // "Income" with only one of its two rows. Rows that another line of this table adds up, or that belong to another person, place or state than the one
    // that this table, its heading or this row names, are left out on purpose. Which it is, the model has to say: "until 10 March" stands in no list of words.
    const table = [...at.rows.values()].map((row) => row.get(c)).filter((v) => v?.f && v.x !== x), taken = ({ i }) => table.some((v) => reads(v.x).some((p) => p.sheet?.toLowerCase() === o.sheet.toLowerCase() && p.c1 <= o.c1 && p.c2 >= o.c1 && p.r1 <= i && p.r2 >= i))
    const near = ` ${[at.tab, at.title(c), ...[...at.rows].filter(([i]) => i <= at.top || i === r).flatMap(([, row]) => [...row.values()].filter((v) => !v.f).map((v) => v.v))].join(' ').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ')} `
    const chosen = [...words].some(([n, w]) => n !== k && [...new Set(w.values())].some((v) => near.includes(` ${v.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()} `)))
    // Where the column says of every row whether it is income or a cost, all rows of that side belong to "Total Expenses", and nothing has to be asked.
    const sides = sided(own) !== 0 && inside.length > 0 && [...new Set(of.values())].every((v) => sided(v))
    if (!fits || (found.score < 3 && !sides) || chosen || missing.some(taken) || /(?<!\p{L})(?:latest|last|first|newest|next|max|highest|biggest|largest|open|paid|unpaid|due|pending|half|until|before|after|since|week\p{L}*|quarter\p{L}*|bis|hälfte|woche\p{L}*|quartal\p{L}*|letzte\p{L}*|erste\p{L}*|offen\p{L}*|bezahlt\p{L}*)(?!\p{L})/iu.test(near)) return null
    if (sides) return { what: `stands beside "${of.get(mine[0].i)}" and leaves out rows of this name (${missing.slice(0, 4).map(({ i }) => letter(o.c1) + i).join(', ')})`, sure: true, right: only }
    return { what: `stands beside "${of.get(mine[0].i)}" and leaves out other rows of this name (${missing.slice(0, 4).map(({ i }) => letter(o.c1) + i).join(', ')}), which is right only if that is meant`, sure: false, right: '', only, when: 'if all of them are meant' }
  }
  return sure ? { what, sure, right: only } : { what: `${what}, which is right only if they belong to it`, sure, right: '', only }
}
// "Total Income | =SUM(ABOVE)" on a sheet that holds no amounts itself. They stand on another sheet, where a column says which rows are income, or
// which has that name, and "Net savings" is what is left of the two lines above it. Only what is found in exactly one place counts.
const stem = (s) => s.trim().toLowerCase().replace(/(?<=\p{L}{3})s$/u, '')
function amountsOf(rows) {
  const { top, label, title, number } = look(rows), lines = [...rows].filter(([i, row]) => i > top && row.size > 1 && !label(i)), keys = [...new Set(lines.flatMap(([, row]) => [...row.keys()]))]
  if (top && ![...rows].some(([i, row]) => i > top && [...row].some(([k, o]) => k > 1 && number(o)))) {
    const names = [...rows].filter(([i, row]) => i > top && !label(i) && [...row.values()].some((o) => /\p{L}/u.test(o.v)))
    return { lines: names, title, keys, empty: true, amounts: [...rows.get(top)].filter(([k, o]) => k > 1 && AMOUNTS.test(o.v) && !UNIT.test(o.v) && !PLACED.test(o.v) && !LEFTOVER.test(plain(o.v)) && !names.some(([, row]) => row.has(k))).map(([k]) => k) }
  }
  return { lines, title, keys, amounts: keys.filter((k) => lines.filter(([, row]) => number(row.get(k))).length * 2 > lines.length && !UNIT.test(title(k)) && !SALDO.test(title(k)) && !PLACED.test(title(k))) }
}
const PLACED = /^\W*(?:date|day|datum|tag|qty|quantity|count|units?|menge|anzahl)\W*$/i
// "Savings" of the overview is the sheet "Savings Goals".
const AIMS = /^ (?:goals?|plan|list|sheet|items?|details?|breakdown|overview|budget|tracker|log|data|& debts?|and debts?)$/
// "=SUM(Expenses!G:G)" where that column of the sheet holds nothing, not even a heading: another column was meant.
function missed(x, book) {
  const m = /^SUM\(('(?:[^']|'')+'|[\p{L}\d_.]+)!\$?([A-Z]{1,3})\$?\d*:\$?([A-Z]{1,3})\$?\d*\)$/iu.exec(x), rows = m && m[2].toUpperCase() === m[3].toUpperCase() && book?.get(m[1].replace(/^'|'$/g, '').replaceAll("''", "'").toLowerCase())
  return rows && rows.size > 1 && ![...rows.values()].some((row) => row.has(column(m[2]))) ? rows : null
}
// The rows of that name on the one sheet that has them, as a sum.
function byName(own, book, not) {
  const found = []
  for (const [key, rows] of book) {
    if (rows === not || rows.size > 20000) continue
    const { lines, keys, amounts, empty } = amountsOf(rows)
    if (amounts.length !== 1 || !lines.length) continue
    const k = amounts[0], full = empty ? lines : lines.filter(([, row]) => row.has(k)), area = (n) => `'${(rows.sheet || key).replaceAll("'", "''")}'!` + down(n, full[0][0], full.at(-1)[0])
    for (const n of keys) if (n !== k) {
      const of = new Map(full.filter(([, row]) => /\p{L}/u.test(row.get(n)?.v || '')).map(([i, row]) => [i, row.get(n).v.trim()])), word = [...of.values()].find((v) => stem(v) === stem(own))
      if (word && kinds(full.map(([i]) => i), word.toLowerCase(), of, (i) => rows.get(i).get(n).v)) found.push(`SUMIF(${area(n)},"${word.replaceAll('"', '""')}",${area(k)})`)
    }
  }
  return found.length === 1 ? found[0] : ''
}
function elsewhere(at, r, c, x, book) {
  // The sum of its own column on such a sheet, =SUM(B2:B5) in B2, was counted on the other one.
  // So was a cell that reads itself, =B2 in B2. A share such as "% of income" is no amount of that sheet.
  const gap = missed(x, book)
  if (!book || !(gap || /^SUM\((?:ABOVE|LEFT)\)$/i.test(x) || RANGE.test(x) || reads(x).some((o) => o.sheet === undefined && o.c1 === c && o.r1 === r && o.r2 === r)) || at.rows.size > 200) return ''
  const own = called(at, r, c), found = []
  if (!own || UNIT.test(at.title(c)) || PLACED.test(at.title(c))) return ''
  if (NET.test(own) || /(?<!\p{L})(?:savings?|cash ?flow|ersparnis\p{L}*)(?!\p{L})/iu.test(own)) {
    // The line just above may be a part of this one and one more, so exactly one income and one cost line have to stand there.
    const lines = [...at.rows].filter(([i, row]) => i > at.top && i < r && row.has(c)).map(([i]) => [i, sided(at.name(i))])
    if (lines.length !== 2 || lines[0][1] + lines[1][1] || !lines[0][1]) return ''
    const [plus, minus] = [1, -1].map((s) => lines.find((l) => l[1] === s)[0]), taken = worth(at.rows.get(minus).get(c), book)
    return taken === null ? '' : `${letter(c)}${plus}${taken < 0 ? '+' : '-'}${letter(c)}${minus}`
  }
  // "Total Revenue" is the column of that name.
  if (gap) {
    const { top, label } = look(gap), k = [...(gap.get(top) || [])].filter(([n, o]) => n > 1 && low(o.v).replace(/^total /, '') === own.replace(/^total /, '')).map(([n]) => n), full = [...gap].filter(([i, row]) => i > top && !label(i) && k.length === 1 && row.has(k[0])).map(([i]) => i)
    if (full.length) return `SUM('${gap.sheet.replaceAll("'", "''")}'!${down(k[0], full[0], full.at(-1))})`
  }
  for (const [key, rows] of book) {
    if (gap && rows !== gap) continue
    if (rows === at.rows || rows.get(r)?.get(c)?.x === x || rows.size > 20000) continue
    const { lines, keys, amounts, empty } = amountsOf(rows)
    if (amounts.length !== 1 || !lines.length) continue
    const k = amounts[0], full = empty ? lines : lines.filter(([, row]) => row.has(k)), to = `'${(rows.sheet || key).replaceAll("'", "''")}'!`, area = (n) => to + down(n, full[0][0], full.at(-1)[0])
    // A sheet of that name is all of it, as long as no other row stands among its rows.
    if ((stem(key) === stem(own) || (key.startsWith(own + ' ') && ![...book.keys()].some((k) => k !== key && k.startsWith(own)) && AIMS.test(key.slice(own.length)))) && full.length === full.at(-1)[0] - full[0][0] + 1) { found.push(`SUM(${area(k)})`); continue }
    for (const n of keys) if (n !== k) {
      const of = new Map(full.filter(([, row]) => /\p{L}/u.test(row.get(n)?.v || '')).map(([i, row]) => [i, row.get(n).v.trim()])), word = [...of.values()].find((v) => stem(v) === stem(own))
      if (word && kinds(full.map(([i]) => i), word.toLowerCase(), of, (i) => rows.get(i).get(n).v)) found.push(`SUMIF(${area(n)},"${word.replaceAll('"', '""')}",${area(k)})`)
    }
  }
  return found.length === 1 ? found[0] : ''
}
// A line of a summary that reads other sheets. =SUM(Expenses!B2:B8) leaves out the last of nine rows, or counts their total once more, and
// =Income!B5-Expenses!B9 takes two single rows where the totals are meant. Only a line that is a total itself is put right.
function summed(at, r, c, x, book) {
  const own = called(at, r, c), rest = NET.test(own) || /(?<!\p{L})(?:savings?|cash ?flow|ersparnis\p{L}*)(?!\p{L})/iu.test(own), list = reads(x)
  if (!book || !own || !list.length || !(at.label(r) || rest || sided(own))) return ''
  const sheet = (o) => (o.sheet === undefined ? undefined : book.get(o.sheet.toLowerCase())), to = (o) => o.said.slice(0, o.said.lastIndexOf('!') + 1)
  // The rows of that sheet that count: named, no total, and either filled or all of them still empty.
  const data = (rows, k) => {
    const { top, label, number, name, cell } = look(rows), last = Math.max(...rows.keys()), filled = [...rows.keys()].some((i) => i > top && number(cell(k, i))), out = []
    if (!top || last > 5000) return null
    for (let i = top + 1; i <= last; i++) if (!label(i) && (filled ? number(cell(k, i)) : name(i) && !cell(k, i))) out.push(i)
    // Rows without a gap between them, and no second block.
    return out.length > 1 && out.at(-1) - out[0] === out.length - 1 ? { from: out[0], to: out.at(-1), top, last, label, cell, name, number } : null
  }
  // What other lines of this sheet read there: "Needs" and "Wants" may share the rows between them.
  const taken = (key, k, from, till) => [...at.rows].some(([i, row]) => [...row].some(([n, o]) => o.f && !(i === r && n === c) && reads(o.x).some((p) => p.sheet?.toLowerCase() === key && p.c1 <= k && p.c2 >= k && p.r1 <= till && p.r2 >= from)))
  if (/^SUM\([^(),]+\)$/i.test(x) && list.length === 1) {
    const [o] = list, rows = sheet(o)
    if (!rows || rows === at.rows || o.c1 !== o.c2) return ''
    const d = data(rows, o.c1)
    if (!d) return ''
    const totals = Array.from({ length: d.last - d.to }, (_, i) => d.to + 1 + i).filter((i) => i >= o.r1 && i <= o.r2 && d.number(d.cell(o.c1, i)))
    // The total below the rows is counted once more.
    if (o.r1 <= d.from && totals.length && totals.every((i) => d.label(i))) return `SUM(${to(o)}${letter(o.c1)}${d.from}:${letter(o.c1)}${d.to})`
    // Only a line that is all of that sheet: "Total Expenses" of "Expenses", or a bare "Total". "Income" of the rows of a bank leaves the rent out.
    const short = d.to - o.r2, all = BARE.test(own) || GRAND.test(own) || stem(own.replace(/^total /, '')) === stem(o.sheet) || (sided(own) && sided(own) === sided(o.sheet))
    return all && o.r1 <= d.from && short > 0 && short <= 2 && o.r2 > d.from && !taken(o.sheet.toLowerCase(), o.c1, o.r2 + 1, d.to) ? `SUM(${to(o)}${letter(o.c1)}${o.r1}:${letter(o.c1)}${d.to})` : ''
  }
  // Only single cells with + and - between them.
  const single = /^[\s(]*(?:(?:'[^']*'|[\p{L}\d_.]+)!)?\$?[A-Z]{1,3}\$?\d+(?:[\s()]*[+-][\s()]*(?:(?:'[^']*'|[\p{L}\d_.]+)!)?\$?[A-Z]{1,3}\$?\d+)*[\s)]*$/iu.test(x)
  if (!single || list.length < 2) return ''
  let now = x, changed = false
  for (const o of list) {
    const rows = sheet(o), d = rows && rows !== at.rows ? data(rows, o.c1) : null
    if (!rows || rows === at.rows) { if (o.sheet === undefined || rows === at.rows) continue; return '' }
    // A total over there, or one row that this line names, is meant as it is.
    if (!d || d.label(o.r1) || o.r1 < d.from || o.r1 > d.to || low(d.name(o.r1)) === own) { if (d && d.label(o.r1)) continue; return '' }
    const lines = [...at.rows].filter(([i, row]) => i !== r && /^SUM(?:IF)?\(/i.test(row.get(c)?.x || '') && reads(row.get(c).x).every((p) => p.sheet?.toLowerCase() === o.sheet.toLowerCase()) && reads(row.get(c).x).some((p) => p.c1 === o.c1)).map(([i]) => i)
    if (lines.length > 1) return ''
    now = now.replace(o.said, lines.length ? letter(c) + lines[0] : `SUM(${to(o)}${letter(o.c1)}${d.from}:${letter(o.c1)}${d.to})`)
    changed = true
  }
  return changed ? now : ''
}
const typedIn = (rows, c) => { const { top } = look(rows); return [...rows].some(([i, row]) => i > top && row.has(c) && !row.get(c).f && NUMBER.test(row.get(c).v)) }
// What a cell comes to, as far as it is typed or a plain sum: only whether it is above or below zero is asked. Unknown is null.
function worth(cell, book) {
  if (!cell) return null
  if (!cell.f) return NUMBER.test(cell.v) ? +cell.v : null
  const [, cond, list] = /^SUM(IF)?\((.+)\)$/i.exec(once(cell.x)) || [], places = list ? reads(once(cell.x)) : [], o = places.at(-1), rows = o?.sheet && book.get(o.sheet.toLowerCase())
  if (!rows || places.length !== (cond ? 2 : 1)) return null
  const word = cond && /"([^"]*)"/.exec(list)?.[1].toLowerCase(), names = places[0], all = [...rows].filter(([i, row]) => i >= o.r1 && i <= o.r2 && (!cond || row.get(names.c1)?.v.trim().toLowerCase() === word)).map(([, row]) => row.get(o.c1)).filter(Boolean)
  return all.length && all.every((v) => !v.f && NUMBER.test(v.v)) ? all.reduce((n, v) => n + +v.v, 0) : null
}
// "Total Expenses | 2720" typed over its SUMIF, beside totals that still are formulas: the number is right today, and it stays when an amount changes.
// Only a line that is found in exactly one place of the workbook counts. Gives [{ here, v, name, right, is }], with "is" where the number is wrong.
// "B2-B3" for the line "Net Savings", where one total of the income and one of the costs stand in this column as formulas.
function netOf(at, r, c) {
  if (!NET.test(at.name(r)) || /%|margin|rate|marge|yield|return/i.test(at.name(r))) return ''
  const [plus, minus] = [1, -1].map((s) => [...at.rows.keys()].filter((i) => i !== r && i > at.top && at.label(i) && at.cell(c, i)?.f && sided(at.name(i)) === s))
  return plus.length === 1 && minus.length === 1 ? `${letter(c)}${plus[0]}-${letter(c)}${minus[0]}` : ''
}
// "Net Savings =SUM(Data!B2:B3,Data!B4:B7)" below two totals that read column C: a new column came in front, and only the totals went along.
// Also when it leaves out rows that the totals count. A net that takes something else into account reads other rows, and stays.
function behind(at, r, c, x, book) {
  const right = book && !/"/.test(x) ? netOf(at, r, c) : '', all = right ? reads(x) : []
  if (!all.length || all.some((o) => !o.sheet || !book.has(o.sheet.toLowerCase()))) return null
  const { value } = require('./sheet-signs.cjs'), [a, b] = right.split('-').map((s) => at.cell(c, +s.replace(/\D+/, ''))), [plus, minus, is] = [a.x, b.x, x].map((s) => value(s, book, at.rows))
  if (!plus || !minus || is === null) return null
  const left = minus < 0 ? plus + minus : plus - minus
  if (Math.abs(is - left) < 0.01) return null
  const inside = (o) => [...book.get(o.sheet.toLowerCase())].filter(([i]) => i >= o.r1 && i <= o.r2), nothing = all.every((o) => inside(o).every(([, row]) => ![...row].some(([k, v]) => k >= o.c1 && k <= o.c2 && at.number(v))))
  const plain = [a, b].every((o) => /^SUM\([^()"]*\)$/i.test(o.x.replace(/'(?:[^']|'')+'/g, 's'))), of = [a, b].flatMap((o) => reads(o.x))
  if (!nothing && !(plain && all.every((o) => inside(o).every(([i]) => of.some((p) => p.sheet?.toLowerCase() === o.sheet.toLowerCase() && i >= p.r1 && i <= p.r2))))) return null
  return { what: `comes to ${+is.toFixed(2)}, while the totals of the income and of the costs in this column leave ${+left.toFixed(2)}`, sure: true, right: minus < 0 ? right.replace('-', '+') : right }
}
// "Net Savings = Data!C3+Data!C4-Data!C5": picked cell by cell from the entries, and it comes to something else than the two totals of this summary.
function picked(at, r, c, x, book) {
  const right = /[()*/:"]/.test(x.replace(/'(?:[^']|'')+'/g, 's')) || !book ? '' : netOf(at, r, c), all = right ? reads(x) : []
  if (all.length < 2 || !/^\s*-?[^-+]+(?:[-+][^-+]+)+$/.test(x.replace(/'(?:[^']|'')+'/g, 's')) || all.some((o) => o.sheet === undefined || !book.has(o.sheet.toLowerCase()))) return null
  const [plus, minus] = right.split('-').map((a) => worth(at.cell(c, +a.replace(/\D+/, '')), book)), signs = [...x.replace(/'(?:[^']|'')+'/g, (s) => '_'.repeat(s.length)).matchAll(/([-+]?)\s*[\w.$]+!/g)].map((m) => (m[1] === '-' ? -1 : 1))
  if (plus === null || minus === null || signs.length !== all.length) return null
  const is = all.reduce((n, o, i) => n + signs[i] * (+book.get(o.sheet.toLowerCase()).get(o.r1)?.get(o.c1)?.v || 0), 0)
  return Math.abs(is - (plus - minus)) < 0.01 ? null : { what: `comes to ${+is.toFixed(2)}, while the totals of the income and of the costs in this column leave ${+(plus - minus).toFixed(2)}`, sure: true, right }
}
function typedOver(rows, book) {
  const at = open(rows), out = [], money = (n) => Math.round(n * 100)
  if (rows.size > 5000) return out
  for (const [r, row] of rows) for (const [c, o] of r > at.top ? row : []) {
    // "=555.75" is typed as well, and it says itself that a formula was wanted there.
    const v = o.f ? (/^-?\d+(?:\.\d+)?$/.test(o.x) ? o.x : '') : o.v
    if (!NUMBER.test(v) || !+v || (!o.f && ![...rows].some(([i, line]) => i !== r && line.get(c)?.f))) continue
    // Only the block right above: across a subtotal, one SUM over all counts it twice.
    const above = []
    for (let i = r - 1; o.f && i > at.top && !rows.get(i)?.get(c)?.f; i--) if (NUMBER.test(rows.get(i)?.get(c)?.v || '')) above.unshift([i, rows.get(i)])
    if (above.length > 1 && /^$|(?<!\p{L})(?:(?:sub|grand)?[ -]?totals?|sums?|gesamt\p{L}*|summe)(?!\p{L})/iu.test(at.name(r) || '') && money(above.reduce((n, [, line]) => n + +line.get(c).v, 0)) === money(+v)) { out.push({ here: letter(c) + r, v, name: at.name(r), right: `SUM(${letter(c)}${above[0][0]}:${letter(c)}${above.at(-1)[0]})` }); continue }
    const name = at.name(r), net = netOf(at, r, c), x = net || elsewhere(at, r, c, 'SUM(ABOVE)', book), sum = /^([A-Z]+)(\d+)([-+])\1(\d+)$/.exec(x)
    let is = null
    if (sum) { const [a, b] = [sum[2], sum[4]].map((i) => { const o = rows.get(+i)?.get(c); return worth(o, book) ?? (net && NUMBER.test(o?.v || '') ? +o.v : null) }); is = a === null || b === null ? null : sum[3] === '-' ? a - b : a + b }
    else if (x) is = worth({ f: true, x }, book)
    if (is === null) continue
    // "Total Expenses | 2000" beside rows that add up to 2555 is wrong already. A plan or a limit is typed on purpose.
    const off = money(is) !== money(+v)
    if (!off || (/(?<!\p{L})(?:totals?|gesamt\p{L}*|summe)(?!\p{L})/iu.test(name) && ![name, at.title(c)].some((s) => PLANNED.test(s)))) out.push({ here: letter(c) + r, v, name, right: x, ...(off && { is: +is.toFixed(2) }) })
    // "Net Savings | 3630" below two totals that are formulas: right today, and wrong with the next row.
    else if (net && ![name, at.title(c)].some((s) => PLANNED.test(s))) out.push({ here: letter(c) + r, v, name, right: x, net: true })
  }
  return out
}
// What to write there instead, with the sheets that this workbook has.
function advice(book, own) {
  for (const [key, rows] of book || []) {
    if (rows === own) continue
    const { lines, amounts, keys } = amountsOf(rows), to = `'${(rows.sheet || key).replaceAll("'", "''")}'!`
    if (!amounts.length || !lines.length) continue
    const span = (n) => `${to}${letter(n)}${lines[0][0]}:${letter(n)}${lines.at(-1)[0]}`, kind = keys.find((n) => { const v = lines.map(([, row]) => row.get(n)).filter((o) => o && !o.f && /\p{L}/u.test(o.v)).map((o) => o.v.trim()); return v.length === lines.length && new Set(v).size > 1 && new Set(v).size < v.length })
    const word = kind && lines[0][1].get(kind).v.trim()
    return ` ABOVE and LEFT mean cells of the same sheet, and the amounts stand on "${rows.sheet || key}". Write their cells: =SUM(${span(amounts[0])})${kind ? `, or for one kind of rows =SUMIF(${span(kind)},"${word}",${span(amounts[0])})` : ''}. A difference is written as =B2-B3.`
  }
  return ''
}
function repeated(at, r, c, x) {
  const end = /^SUM\(\$([A-Z]{1,3})\$\d+:\$?\1(\d+)\)$/i.exec(x)?.[2]
  let top = r
  while (end && at.cell(c, top - 1)?.x === x) top--
  return top < r && +end <= top ? x.replace(/\d+\)$/, `${+end + r - top})`) : ''
}
// "=SUM(B5:C5)" in row 2: the model counted the rows wrongly. Two cells of one other row, and the same cells of this row hold numbers.
function moved(at, r, c, x) {
  if (!x || /[!"]/.test(x) || r <= at.top || at.label(r)) return ''
  const refs = [...x.matchAll(/(?<![A-Z\d$])\$?([A-Z]{1,3})(\$?)(\d{1,5})(?![\d(A-Z])/gi)].map((m) => ({ c: column(m[1]), fix: m[2], r: +m[3] }))
  if (!refs.length || refs.some((o) => o.fix || o.r !== refs[0].r || o.c === c || !at.number(at.cell(o.c, r)))) return ''
  // One cell alone may be meant for every row. When the row of that cell has the very same formula, the loop forgot the number of the row.
  if (new Set(refs.map((o) => o.c)).size < 2) {
    const from = refs[0].r, k = refs[0].c
    if (from >= r || from <= at.top || at.cell(c, from)?.x !== x) return ''
    for (let i = from; i <= r; i++) if (at.cell(c, i)?.x !== x || !at.number(at.cell(k, i))) return ''
    if (at.cell(k, from).v === at.cell(k, r).v || at.cell(k, r).f) return ''
  }
  // "Left from last month" has no formula in its first row and looks one row up on purpose.
  if (refs[0].r === r - 1 && r > at.top + 1 && !at.cell(c, at.top + 1)?.f) return ''
  return refs[0].r === r ? '' : x.replace(/(?<![A-Z\d$])(\$?[A-Z]{1,3})\d{1,5}(?![\d(A-Z])/gi, `$1${r}`)
}
// "=SUM(FILTER(F:F,E:E="Income"))" over a table that ends in column D: nothing stands there, not even a heading. Below a title and a
// heading alone, or between rows that are there, something may still come. Behind the end of a table it is the wrong place.
function vacant({ sheet, c1, r1, c2, r2 }, at, book) {
  const rows = sheet === undefined ? at.rows : book?.get(sheet.toLowerCase()), all = (at.held ??= new Map())
  if (!rows) return ''
  if (!all.has(rows)) { const cols = new Map(); for (const [r, row] of rows) for (const c of row.keys()) cols.has(c) ? cols.get(c).push(r) : cols.set(c, [r]); all.set(rows, cols) }
  const list = [...all.get(rows)].filter(([c]) => c >= c1 && c <= c2).map(([, r]) => r)
  // Of a very long sheet only the first rows are known.
  return r1 > 5000 || list.some((l) => l.some((r) => r >= r1 && r <= r2)) ? '' : !list.length ? (look(rows).top && [...all.get(rows).values()].some((l) => l.length > 3) ? 'bare' : '') : list.some((l) => l.length > 3) && list.every((l) => l.at(-1) < r1) ? 'empty' : ''
}
// "$6,350.00 (=SUM(C2:C3))": this is how the app shows a value and its formula, and as the text of a cell it is neither of the two.
function spelled(v) {
  const m = /^[-−(]?\s?[$€£]?\s?[-−]?\d[\d.,]*\)?\s?[%€$£]?\s*\(\s*=\s*([^]+)\)$/.exec(String(v ?? '').trim()), x = m?.[1].trim() || ''
  return x && closed(x) && (x.match(/"/g) || []).length % 2 === 0 && /[A-Z]\$?\d|\(|[-+*/]/i.test(x) ? x : ''
}
// "=Rentals!B7" in a list of three houses that ends in row 4, and "=AVERAGE(Rentals!E2:E4)" on the line "Cap rate" while E holds the yearly rent.
// "Annual Net Income" down the side, "Cedar Duplex" along the top, and a sheet with a row for each house and a column of that name: only one cell
// there is meant, and "=SUM(Data!B2:B4)" or "=Data!F2" of the first house in every column is another one.
function crossed(at, r, c, x, book) {
  const m = /^(?:(?:SUM|AVERAGE|MIN|MAX|MEDIAN)\(([^(),]+)\)|((?:'(?:[^']|'')+'|[^\s+*/^&'!()-]+)!\$?[A-Z]+\$?\d+))(\*100)?$/i.exec(x), [o, more] = m && x.includes('!') ? reads(m[1] || m[2]) : []
  const rows = o && !more && o.sheet !== undefined && book?.get(o.sheet.toLowerCase()), there = rows && rows !== at.rows && rows.size < 5000 && look(rows)
  if (!there?.top || r <= at.top) return null
  const same = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), side = same(at.name(r)), up = same(at.title(c))
  if (side.length < 3 || up.length < 3 || at.label(r)) return null
  const cell = (head, name) => { const cols = [...rows.get(there.top).keys()].filter((k) => same(there.title(k)) === head), lines = [...rows.keys()].filter((i) => i > there.top && same(there.name(i)) === name); return cols.length === 1 && lines.length === 1 && there.number(there.cell(cols[0], lines[0])) ? [cols[0], lines[0]] : null }
  const [k, i] = cell(side, up) || cell(up, side) || []
  if (!k || (k >= o.c1 && k <= o.c2 && i >= o.r1 && i <= o.r2)) return null
  return { what: `reads another cell of "${rows.sheet || o.sheet}" than the one that its own row and column name`, sure: true, right: `'${(rows.sheet || o.sheet).replaceAll("'", "''")}'!${letter(k)}${i}${m[3] || ''}` }
}
// "=SUM(Data!C2:C501)", and the script wrote no headings: row 1 holds data as well, and every total left it out. It is sure where the first column counts on from there: 1, 2, 3.
function headless(x, book) {
  const all = !book || !x.includes('!') ? [] : reads(x).filter((o) => {
    if (o.sheet === undefined || o.r1 !== 2 || o.r2 < 4) return false
    const rows = book.get(o.sheet.toLowerCase()), n = (i, k) => { const q = rows?.get(i)?.get(k); return q && !q.f && /^\d+$/.test(q.v) ? +q.v : NaN }, a = n(1, 1)
    // A grid that counts on to the right as well, such as a times table, has its headings there.
    return n(2, 1) === a + 1 && n(3, 1) === a + 2 && !(n(1, 2) === a + 1 && n(1, 3) === a + 2)
  })
  return all.length ? { what: `leaves out row 1 of "${all[0].sheet}", which holds data and no headings`, sure: true, right: all.reduce((s, o) => s.replaceAll(o.said, o.said.replace(/2(?=:[^:]*$)/, '1')), x) } : null
}
function astray(at, r, c, x, book) {
  const short = headless(x, book)
  if (short) return short
  const cross = crossed(at, r, c, x, book)
  if (cross) return cross
  const m = /^(?:(SUM|AVERAGE|MIN|MAX|MEDIAN)\(([^(),]+)\)|([^(),]+))$/i.exec(x), [o, more] = m && x.includes('!') ? reads(x) : []
  if (!o || more || o.sheet === undefined || o.c1 !== o.c2 || (!m[1] && (o.r1 !== o.r2 || !/^(?:'(?:[^']|'')+'|[^\s+*/^&-]+)!\$?[A-Z]+\$?\d+$/i.test(x)))) return null
  const rows = book?.get(o.sheet.toLowerCase()), there = rows && look(rows), last = rows ? Math.max(0, ...rows.keys()) : 0
  if (!there?.top || r <= at.top) return null
  if (!m[1] && last > there.top && last < 5000 && o.r1 > last) return { what: `reads only empty cells, since "${o.sheet}" ends in row ${last}`, sure: true, right: '' }
  const same = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim(), own = same(at.name(r)), head = same(there.title(o.c1))
  if (own.length < 4 || !head || head === own || head === same(at.title(c)) || at.label(r) || o.r1 <= there.top) return null
  const right = [...rows.get(there.top).keys()].filter((k) => same(there.title(k)) === own)
  // Nothing else than the column of that very name can be meant, as long as numbers stand in it.
  if (right.length !== 1 || ![...rows.keys()].some((i) => i > there.top && there.number(there.cell(right[0], i)))) return null
  return { what: `stands on the line "${at.name(r)}" and reads "${there.title(o.c1)}" (${o.said}), and "${there.title(right[0])}" is column ${letter(right[0])} of that sheet`, sure: true, right: '' }
}
const CONDITION = /\b(?:\w*IF\w*|IS\w+|COUNT\w*|SUBTOTAL|LEN|LEFT|RIGHT|MID|TRIM|TEXT\w*|CONCAT\w*|[VHX]?LOOKUP|INDEX|X?MATCH|INDIRECT|OFFSET|DATE\w*|TODAY|NOW|FILTER|UNIQUE|SORT\w*)\(|&|[<>=]|"/i
// A calculation that uses a cell with nothing or with words in it.
function hollow(at, r, c, x, book) {
  if (!x) return null
  // The sum of the rows above takes the place of a plain sum. For any other formula it would lose a part, such as a condition or a tax.
  const kept = /^SUM\([^(),!]*\)$/i.test(x) ? {} : { right: '' }, own = reads(x.replace(MOVES, '0')).find((o) => o.sheet === undefined && c >= o.c1 && c <= o.c2 && r >= o.r1 && r <= o.r2)
  if (own) return { what: `calculates with itself${own.c1 === own.c2 && own.r1 === own.r2 ? '' : `, since ${own.said} holds this cell too`}`, sure: true, never: true, ...(own.c1 === own.c2 && own.r1 === own.r2 && !CONDITION.test(x) && !x.includes('!') ? {} : kept) }
  const wide = reads(x).filter((o) => o.c1 !== o.c2 || o.r1 !== o.r2), away = wide.filter((o) => vacant(o, at, book))
  if (away.length && (away.length === wide.length || /\b(?:\w+IFS?|FILTER|SUMPRODUCT|[VHX]?LOOKUP|X?MATCH)\(/i.test(x))) {
    const never = away.some((o) => vacant(o, at, book) === 'bare')
    return { what: `reads ${never ? 'columns where nothing stands, not even a heading' : 'only empty cells'} (${[...new Set(away.map((o) => o.said))].slice(0, 3).join(', ')})`, sure: true, ...kept }
  }
  // Without the mark of an array, which only Excel itself sets, a list does not run on into the cells below.
  if (/^(?:_xlfn\.)?(?:_xlws\.)?(?:FILTER|UNIQUE|SORT|SORTBY|SEQUENCE)\(/i.test(x) && /^[\w.]+$/.test(shut(x))) return { what: 'gives a whole list, of which only the first value shows. Write the values themselves into the cells, or a total with SUMIF or COUNTIF', sure: true, right: '' }
  if (CONDITION.test(x)) return null
  const meant = (i, k) => above(at, i, k, GRAND.test(at.label(i))) || later(at, i, k, GRAND.test(at.label(i)))
  const list = [], several = new Set(reads(x).map((o) => o.r1)).size > 1 && new Set(reads(x).map((o) => o.c1)).size === 1
  for (const m of x.replace(/(?:'(?:[^']|'')*'|[\p{L}\d_.]+)!\$?[A-Z]+(?:\$?\d+)?(?::\$?[A-Z]+(?:\$?\d+)?)?/giu, '').replace(/\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+/gi, '').matchAll(/(?<![A-Z\d.])\$?([A-Z]{1,2})\$?(\d{1,5})(?![\d(A-Z])/gi)) {
    const k = column(m[1]), i = +m[2], o = at.cell(k, i)
    // "=B2-C2" beside an empty budget waits for its numbers. A row without a name, or a total that is missing, does not.
    if (!o && i > at.top && waits(at, k) && (i === r || ((k === c || (at.empty && several)) && at.name(i))) && !at.label(i)) continue
    // The total of that row stands in another column, or nowhere yet.
    const total = !o && at.label(i) ? [...(at.rows.get(i) || [])].filter(([, v]) => v.f).map(([n]) => letter(n) + i) : []
    if (!at.number(o) && !/^-?[\d.,]+ ?%$|^\d{4}-\d|^\d{1,2}[./:]\d/.test(o?.v || '')) list.push(`${m[1].toUpperCase()}${m[2]}${!o && at.label(i) ? (total.length ? `, since the total of that row stands in ${total[0]}` : `, since "${at.label(i)}" has no sum yet${meant(i, k) && `: write =SUM(${meant(i, k)}) there`}`) : ''}`)
  }
  // "=B5-B13" where B holds the words "Total Income" and "Total Expenses": the numbers stand beside them, in this column.
  if (list.length && /^[\s(]*\$?[A-Z]{1,2}\$?\d+(?:[\s()]*[-+*/][\s()]*\$?[A-Z]{1,2}\$?\d+)+[\s)]*$/i.test(x)) {
    const cells = reads(x), beside = (o) => { const said = at.cell(o.c1, o.r1), row = [...(at.rows.get(o.r1) || [])].filter(([k, v]) => k > o.c1 && at.number(v)); return !!said && !said.f && /\p{L}/u.test(said.v) && o.r1 !== r && o.c1 < c && row.length === 1 && row[0][0] === c }
    if (cells.length > 1 && cells.every(beside)) return { what: 'counts with the words and not with the numbers beside them', sure: true, right: x.replace(/\$?[A-Z]{1,2}(\$?\d+)/gi, letter(c) + '$1') }
  }
  // "Net Savings =Q3-Q2" where Q2 and Q3 are empty: this column has one total income and one total of the costs, and nothing else can be meant.
  if (list.length && NET.test(at.name(r)) && !/%|margin|rate|marge/i.test(at.name(r)) && /^\$?[A-Z]{1,2}\$?\d+\s*-\s*\$?[A-Z]{1,2}\$?\d+$/i.test(x) && reads(x).every((o) => !at.cell(o.c1, o.r1))) {
    const [plus, minus] = [1, -1].map((s) => [...at.rows.keys()].filter((i) => i !== r && at.label(i) && at.number(at.cell(c, i)) && sided(at.name(i)) === s))
    if (plus.length === 1 && minus.length === 1) return { what: 'reads empty cells, and the two totals stand in this column', sure: true, right: `${letter(c)}${plus[0]}-${letter(c)}${minus[0]}` }
  }
  return list.length ? { what: `counts with a cell that holds no number (${[...new Set(list)].slice(0, 3).join(', ')})`, sure: BARE.test(at.label(r)) } : null
}
// "D5" or "SUM(D2:D4)" written without the equals sign, in a column of numbers.
function bare(at, r, c, v) {
  // "(C4-D4)*12": brackets or a product of cells that all hold numbers. "A12-B13" alone may be two rooms.
  if (r > at.top && /^[\s(]*[A-Z]{1,2}\d{1,4}(?:[\s()]*[-+*/][\s()]*(?:[A-Z]{1,2}\d{1,4}|\d+(?:\.\d+)?))+[\s)]*$/.test(v) && /[(*/]/.test(v) && closed(v)) { const all = reads(v); return all.length > 1 && all.every((o) => at.number(at.cell(o.c1, o.r1))) }
  if (r <= at.top || !/^(?:[A-Z]{1,2}\d{1,4}|(?:SUM|AVERAGE)\([A-Z\d:,$ ]+\))$/.test(v)) return false
  const one = /^([A-Z]+)(\d+)$/.exec(v)
  if (one && !at.number(at.cell(column(one[1]), +one[2]))) return false
  return [...at.rows.keys()].filter((i) => i !== r && at.number(at.cell(c, i))).length >= 2
}
// Hours and a rate, pieces and a price: what belongs into an amount column that was left empty.
const MANY = /\b(?:count|number|times|how many|entries|transactions|orders|visits)\b|#|anzahl|quantit|\bqty\b|pieces?\b|\bunits?\b|\bhours?\b|menge|stunden|\bsold\b/i
const PIECE = /quantit|\bqty\b|pieces?\b|\bunits?\b|\bhours?\b|\bcount\b|menge|st(?:ü|ue)ck|anzahl|stunden|\bsold\b/i, PRICE = /price|\brate\b|\bcost (?:per|each)|per (?:unit|piece|hour|item)|unit ?cost|preis|tarif|\bsatz\b/i, AMOUNT = /amount|total|revenue|\bpay\b|earn|\bsum\b|betrag|summe|umsatz|lohn|\bcost\b|\bvalue\b|\bwage/i
function products(rows) {
  const at = open(rows), top = [...(rows.get(at.top) || [])].map(([c, o]) => [c, o.v || '']), p = top.filter(([, v]) => PRICE.test(v)), q = top.filter(([, v]) => PIECE.test(v) && !PRICE.test(v))
  const body = [...rows.keys()].filter((r) => r > at.top && !at.label(r)).sort((a, b) => a - b), bare = (c, r) => { const o = at.cell(c, r); return !o?.v && !o?.f }, out = []
  const end = [...rows.keys()].find((r) => r > body.at(-1) && BARE.test(at.label(r)))
  const sum = (col, full) => { if (end === full.at(-1) + 1 && full.length > 1 && bare(col, end)) out.push({ row: end, col, x: `SUM(${letter(col)}${full[0]}:${letter(col)}${end - 1})` }) }
  if (p.length === 1 && q.length === 1) {
    const full = body.filter((r) => at.number(at.cell(p[0][0], r)) && at.number(at.cell(q[0][0], r)))
    const a = top.filter(([c, v]) => AMOUNT.test(v) && !PRICE.test(v) && !PIECE.test(v) && !/tax|vat|mwst|discount|rabatt/i.test(v) && full.length && full.every((r) => bare(c, r)))
    // The amounts stand in another column already. Then the empty one is for something else.
    if (a.length !== 1 || top.some(([c, v]) => c !== a[0][0] && AMOUNT.test(v) && !PRICE.test(v) && !PIECE.test(v) && full.some((r) => !bare(c, r)))) return []
    for (const row of full) out.push({ row, col: a[0][0], x: `${letter(q[0][0])}${row}*${letter(p[0][0])}${row}` })
    sum(a[0][0], full)
    return out
  }
  // Budget and actual hold their numbers, and "Remaining" beside them holds nothing.
  const heads = []
  for (const [c, v] of top) heads[c - 1] = v
  const three = trio(Array.from(heads, (h) => String(h ?? '')))
  if (three) {
    const [plan, spent, rest] = three.map((c) => c + 1), rows3 = [...body, ...(end && bare(rest, end) ? [end] : [])], full = rows3.filter((r) => [plan, spent].every((c) => at.number(at.cell(c, r))))
    return full.length > 1 && full.length === rows3.length && rows3.every((r) => bare(rest, r)) ? full.map((row) => ({ row, col: rest, x: `${letter(plan)}${row}-${letter(spent)}${row}` })) : []
  }
  // Rent, food and transport side by side, and an empty column "Total" at the end.
  const last = top.at(-1)
  if (p.length || q.length || !last || !/^\W*(?:(?:grand|overall) )?(?:totals?|sum|summe|gesamt)\W*$/i.test(last[1]) || body.length < 1 || !body.every((r) => bare(last[0], r))) return []
  const parts = top.slice(0, -1).filter(([c, v]) => !UNIT.test(v) && body.every((r) => at.number(at.cell(c, r)))).map(([c]) => c)
  if (parts.length < 2 || parts.at(-1) !== last[0] - 1 || parts.at(-1) - parts[0] !== parts.length - 1) return []
  for (const row of [...body, ...(end && bare(last[0], end) && at.number(at.cell(parts[0], end)) ? [end] : [])]) out.push({ row, col: last[0], x: `SUM(${letter(parts[0])}${row}:${letter(parts.at(-1))}${row})` })
  return out
}
// The columns that lack the totals a request wants: { row, label, cols }, or nothing.
const NET = /(?<!\p{L})(?:net|balance|profit|loss|surplus|deficit|left over|remaining|saldo|gewinn|verlust|überschuss|ergebnis)(?!\p{L})/iu
// Whether a table has a line that is the total of others.
const totalled = (rows) => { const at = open(rows); return [...rows].some(([r, row]) => r > at.top && at.label(r) && [...row.values()].some((o) => o.f || NUMBER.test(o.v))) }
function lacking(rows, want) {
  const at = open(rows), last = Math.max(0, ...rows.keys())
  if (!want || !at.top || [...rows.keys()].some((r) => at.label(r)) || (want === 'each' && [...rows.get(at.top).values()].some((o) => /total|sum/i.test(o.v)))) return null
  // "Income, Rent, Net balance": the last one is made of the others, and a total would count them twice.
  // A "Volleyball net" with its number and its price is an item like the others, and so are "Balance savings" and "Balance checking", each from its own sheet.
  const net = [...rows].filter(([r]) => r > at.top && NET.test(at.name(r))).map(([r, row]) => [...row.values()].flatMap((o) => (o.f && !/LOOKUP|INDEX/i.test(o.x) ? reads(o.x) : [])).filter((p) => p.sheet !== undefined || (p.r2 > at.top && (p.r1 !== r || p.r2 !== r)))).filter((l) => l.length)
  if (net.length === 1 || net.flat().some((p) => p.sheet === undefined)) return null
  // "Income" and "Expenses" below each other, both above zero: the two added up are nothing that anybody asks for.
  const both = new Set([...rows].filter(([r, row]) => r > at.top && ![...row.values()].some((o) => /^[-(]/.test(o.v) && at.number(o))).map(([r]) => sided(at.name(r))))
  if (rows.size - 1 <= 4 && both.has(1) && both.has(-1)) return null
  // A row that adds up the rows above it is the total, whatever it is called.
  if ([...rows].some(([r, row]) => [...row].some(([c, o]) => [...String(o.x || '').matchAll(/\bSUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)/gi)].some((m) => m[1].toUpperCase() === letter(c) && m[1].toUpperCase() === m[3].toUpperCase() && +m[4] < r && +m[2] <= at.top + 1 && +m[4] >= r - 2)))) return null
  const body = [...rows.keys()].filter((r) => r > at.top), cols = []
  if (body.length < 2 || body.length !== last - at.top) return null
  // Digits that stay text, such as codes, are not added up.
  for (const [c, o] of rows.get(at.top)) if (o.v && (!UNIT.test(o.v) || PART.test(o.v)) && body.filter((r) => at.number(at.cell(c, r))).length >= Math.max(2, body.length * 0.6) && at.number(at.cell(c, last)) && !body.some((r) => at.cell(c, r)?.t)) cols.push(c)
  const label = [...rows.get(at.top).keys()].find((c) => !cols.includes(c) && body.every((r) => !at.number(at.cell(c, r)) || at.cell(c, r).v.length <= 4))
  return cols.length && label ? { row: last + 1, label, cols, count: body.length } : null
}
// Salary, rent and food stand in one column without a sign, and the sheet Summary adds up the income and the costs of it. A total under that column would be neither.
function bothWays(rows, book, c) {
  if (!rows?.sheet || [...rows.values()].some((r) => /^-\d|^\(\d/.test(r.get(c)?.v || ''))) return false
  let came = false, went = false
  const { amounts } = amountsOf(rows), only = amounts.length === 1 && amounts[0] === c
  for (const other of book.values()) if (other !== rows) {
    const at = look(other)
    for (const [r, row] of other) for (const [k, o] of row) {
      if (!o.f || !reads(reworded(o.x, other, k, book)).some((p) => p.sheet?.toLowerCase() === rows.sheet.toLowerCase() && (only || (p.c1 <= c && c <= p.c2)))) continue
      const name = at.name(r)
      if (NET.test(name)) continue
      if (INCOME.test(name) && !TAKEN.test(name)) came = true
      else if (/(?<!\p{L})(?:expenses?|costs?|spen[dt](?:ing)?|ausgaben|kosten|gastos|dépenses)(?!\p{L})/iu.test(name)) went = true
    }
  }
  return came && went
}
// "=SUM(Budget!B2:B3)" where column B says "Income, Income" and the amounts stand in column C: the column was counted wrongly, and the sum was 0.
const ONE_COLUMN = /\b(SUM|AVERAGE|MAX|MIN|MEDIAN)\(((?:'(?:[^']|'')+'|[\p{L}\d_.]+)!)\$?([A-Z]{1,3})\$?(\d*):\$?([A-Z]{1,3})\$?(\d*)\)/giu
function reworded(x, own, c, book) {
  return String(x || '').replace(ONE_COLUMN, (all, call, tab, a, r1, b, r2) => {
    const rows = book?.get(tab.slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'").toLowerCase()), k = column(a)
    if (!rows || rows === own || a.toUpperCase() !== b.toUpperCase() || rows.size > 5000) return all
    const { top, label, number, title } = look(rows), inner = [...rows].filter(([i]) => i > top && !label(i)), said = inner.filter(([, row]) => row.has(k)), part = inner.filter(([i]) => (!r1 || i >= +r1) && (!r2 || i <= +r2))
    // Words in all of the column, and not one number.
    if (!top || !said.length || !part.length || !part.every(([, row]) => row.has(k)) || said.some(([, row]) => row.get(k).f || /\d/.test(row.get(k).v) || !/\p{L}/u.test(row.get(k).v))) return all
    let { amounts, empty } = amountsOf(rows)
    // Of "Planned" and "Actual" the one of that name is meant.
    if (amounts.length > 1) { const head = same(open(own).title(c)); amounts = amounts.filter((n) => head && same(title(n)) === head) }
    if (amounts.length !== 1 || amounts[0] === k || (!empty && !part.some(([, row]) => number(row.get(amounts[0]))))) return all
    const to = letter(amounts[0])
    return `${call}(${tab}${to}${r1}:${to}${r2})`
  })
}
// A column with the days was put in, and "=SUMIF(B:B,"Income",C:C)" still names the letter that held the amounts before. Days as text add up to 0,
// and real days are numbers such as 46204, so the sum is far too big.
const DAY_SAID = /^(?:\d{4}([-/.])\d{1,2}\1\d{1,2}(?:[T ]\d{1,2}:\d\d(?::\d\d)?)?|\d{1,2}([-/.])\d{1,2}\2(?:19|20)?\d\d)$/, DAY_HEAD = /(?<!\p{L})(?:dates?|datum|fecha|fechas|data di|tag|day|due|paid on|bought on)(?!\p{L})/iu
// Only a column with a day in it is looked at closely. Without this the check of a workbook with 3,800 sums over 936 rows took 17 seconds (issue 225).
// "Year to Date Sales" holds no days.
const days = new WeakMap(), ofDay = (head) => DAY_HEAD.test(head.replace(/\bto[ -]date\b/gi, ' ')) && !AMOUNT.test(head)
function holdsDays(rows, k) {
  const known = days.get(rows) || days.set(rows, { top: look(rows).top, cols: new Map() }).get(rows), head = rows.get(known.top)?.get(k)?.v || '', named = ofDay(head)
  if (!known.cols.has(k)) known.cols.set(k, [...rows.values()].some((row) => { const o = row.get(k); return !!o && !o.f && (DAY_SAID.test(o.v) || (named && /^\d{5}(?:\.\d+)?$/.test(o.v))) }))
  return known.cols.get(k)
}
function ofDays(at, r, c, x, book) {
  let now = x, found = ''
  for (const m of [...x.matchAll(/(?<![\w.])(SUM|SUMIFS?)\(/gi)].reverse()) {
    const from = m.index + m[0].length, { list } = inside(x, from), nth = /^sumif$/i.test(m[1]) && list.length > 2 ? 2 : 0, o = reads(list[nth]).find((p) => p.said === list[nth].trim())
    const rows = !o || o.c1 !== o.c2 || (nth === 0 && /^sum$/i.test(m[1]) && list.length > 1) ? null : o.sheet === undefined ? at.rows : book?.get(o.sheet.toLowerCase())
    if (!rows || rows.size > 5000 || !holdsDays(rows, o.c1)) continue
    const { top, label, title } = look(rows), k = o.c1, head = title(k), cells = [...rows].filter(([i, row]) => i > top && i >= o.r1 && i <= o.r2 && row.has(k) && !(rows === at.rows && i === r) && !label(i)).map(([, row]) => row.get(k))
    if (!top || !cells.length || !cells.every((v) => !v.f && (DAY_SAID.test(v.v) || (ofDay(head) && /^\d{5}(?:\.\d+)?$/.test(v.v) && v.v > 20000 && v.v < 80000)))) continue
    let { amounts } = amountsOf(rows)
    amounts = amounts.filter((n) => n !== k && !(rows === at.rows && n === c) && !CODED.test(title(n)))
    // Of "Planned" and "Actual" the one of that name is meant.
    if (amounts.length > 1) { const own = same(open(at.rows).title(c)); amounts = amounts.filter((n) => own && same(title(n)) === own) }
    found = head || letter(k)
    const start = from + list.slice(0, nth).join(',').length + (nth ? 1 : 0), i = list[nth].lastIndexOf('!') + 1
    now = now && amounts.length === 1 ? now.slice(0, start) + list[nth].slice(0, i) + list[nth].slice(i).replace(/[A-Z]{1,3}/gi, letter(amounts[0])) + now.slice(start + list[nth].length) : ''
  }
  return found ? { what: `adds up the column "${found}", which holds days and no amounts`, sure: true, right: now } : null
}
const open = (rows) => Object.assign(look(rows), { rows })
// "=SUMIFS(Data!B:B,Data!C:C,"Income",Data!D:D)" has one value too many. The word stands in one column of that sheet and the amounts in one other, so
// only one formula can be meant.
function ordered(x, book) {
  let now = x
  for (const m of [...x.matchAll(/(?<![\w.])(?:SUMIFS?|SUM)\(/gi)].reverse()) {
    const from = m.index + m[0].length, { list, end } = inside(x, from), said = list.map((p) => p.trim())
    if (!refuses(x.slice(m.index, end + 1))) continue
    const words = said.filter((p) => /^"[^"<>=*?~]+"$/.test(p)), others = said.filter((p) => !words.includes(p)), spots = others.map((p) => reads(p).find((o) => o.said === p)), key = spots[0]?.sheet?.toLowerCase(), rows = key === undefined ? null : book?.get(key)
    if (words.length !== 1 || !rows || rows.size > 5000 || spots.some((o) => !o || o.sheet?.toLowerCase() !== key || o.c1 !== o.c2)) return ''
    const { lines, amounts } = amountsOf(rows), word = words[0].slice(1, -1).trim().toLowerCase(), cols = [...new Set(lines.flatMap(([, row]) => [...row].filter(([, o]) => !o.f && String(o.v).trim().toLowerCase() === word).map(([k]) => k)))]
    if (amounts.length !== 1 || cols.length !== 1) return ''
    const area = (k) => `'${(rows.sheet || key).replaceAll("'", "''")}'!${letter(k)}:${letter(k)}`
    now = now.slice(0, m.index) + `SUMIF(${area(cols[0])},${words[0]},${area(amounts[0])})` + now.slice(end + 1)
  }
  return now === x ? '' : now
}
// "Data!C2:Data!C5" is the range Data!C2:C5.
const once = (x) => x.replace(TWICE, '$1$2:$3'), TWICE = /((?:'(?:[^']|'')+'|[\p{L}\p{N}_.]+)!)(\$?[A-Z]{1,3}\$?\d*):\1(\$?[A-Z]{1,3}\$?\d*)(?![\w(!])/giu
// Every wrong sum of a sheet, with the right formula where it is known. "never" is what no program can work out.
// name is the sheet itself, and book holds the rows of all sheets by their small name.
// strict: amounts of the request were forgotten, so an empty cell is none to fill in later.
function check(rows, name = '', book = null, strict = false) {
  const at = Object.assign(open(rows), { strict, book, tab: name || rows.sheet || '' }), out = [], own = name.toLowerCase()
  // "=Gesamt!C2/3" on the sheet Gesamt means its own cell.
  const near = (x) => (own ? once(x).replace(/'((?:[^']|'')+)'!|([\p{L}\p{N}_.]+)!/gu, (all, a, b) => ((a || b).replaceAll("''", "'").toLowerCase() === own ? '' : all)) : once(x))
  for (const [r, row] of rows) for (const [c, { x: said, v, a }] of row) {
    // A formula over several cells that is marked as one works like that.
    if (a) continue
    const x = said && near(said)
    if (!x && spelled(v)) out.push({ what: 'is a text that shows a value with its formula behind it, so nothing can count with it. Write only the formula', sure: true, here: letter(c) + r, x: v, text: true, right: nameless(spelled(v)) ? '' : spelled(v) })
    else if (!x && bare(at, r, c, v)) out.push({ what: 'is missing its equals sign', sure: true, here: letter(c) + r, x: v, text: true, right: v })
    if (!x) continue
    if (mended(x, book) !== x) { out.push({ what: 'has the name of a sheet without its single quotes, or something behind its last bracket', sure: true, here: letter(c) + r, x: said, right: mended(x, book) }); continue }
    if (typo(x) !== x) { out.push({ what: 'has a text in single quotes or a semicolon between its values, and Excel takes only "text" and commas', sure: true, here: letter(c) + r, x: said, right: wordless(at, r, c, typo(x), book)?.right || typo(said) }); continue }
    const plain = require('./sheet-form.cjs').absolute(at, x, book)
    if (plain !== x) { out.push({ what: 'takes ABS of many cells at once, which shows an error', sure: true, here: letter(c) + r, x: said, right: plain }); continue }
    const meant = category(at, r, c, x, book) || lone(at, r, c, x, book)
    if (meant) { out.push({ ...meant, here: letter(c) + r, x }); continue }
    const amount = reworded(x, rows, c, book)
    if (amount !== x) {
      // In the right column it can still stop one row early.
      const more = misnamed(at, r, c, amount, book)
      out.push({ what: 'adds up a column of words, so it is 0, and the amounts stand in the column beside it', sure: true, here: letter(c) + r, x, moved: amount, right: (more?.sure && more.right) || amount }); continue
    }
    const days = ofDays(at, r, c, x, book)
    if (days) { out.push({ ...days, here: letter(c) + r, x }); continue }
    const refused = refuses(x) || nowhere(x, book), next = repeated(at, r, c, x), word = wordless(at, r, c, x, book) || misnamed(at, r, c, x, book) || require('./sheet-form.cjs').parted(at, r, c, x, book) || require('./sheet-form.cjs').unkind(at, r, c, x, book)
    const order = refused && ordered(x, book)
    if (order) { out.push({ what: refused, sure: true, here: letter(c) + r, x, right: order }); continue }
    if (refused) { out.push({ what: refused, sure: true, never: true, here: letter(c) + r, x, right: '' }); continue }
    if (word?.right) { out.push({ ...word, here: letter(c) + r, x }); continue }
    const far = astray(at, r, c, x, book) || picked(at, r, c, x, book) || behind(at, r, c, x, book)
    if (far) { out.push({ ...far, here: letter(c) + r, x }); continue }
    const units = require('./sheet-units.cjs').fault(at, r, c, x)
    if (units) { out.push({ ...units, here: letter(c) + r, x }); continue }
    const signs = require('./sheet-signs.cjs').fault(at, r, c, x, book)
    if (signs) { out.push({ ...signs, here: letter(c) + r, x }); continue }
    if (next) { out.push({ what: 'is the same as in the row above, so the running total stands still', sure: true, here: letter(c) + r, x, right: next }); continue }
    const words = x.replace(WORD, '') !== x, row = words ? '' : moved(at, r, c, x)
    if (row) { out.push({ what: 'calculates with another row', sure: true, here: letter(c) + r, x, right: row }); continue }
    const wrong = words ? { what: 'uses the words ABOVE or LEFT, which only build_spreadsheet understands' } : fault(at, r, c, x, book), bad = wrong?.never ? wrong : word || wrong
    if (bad) out.push({ ...bad, here: letter(c) + r, x, title: bad.cells && +RANGE.exec(x)[2] === r ? at.title(column(bad.cells[0].replace(/\d+/, ''))) : '', right: bad.right ?? (words ? resolve(at, r, c, x) : right(at, r, c, x)) })
  }
  // "Net" is worked out from the same sums. Where one of them was wrong in its own line, it is wrong here too.
  const repaired = new Map(out.filter((o) => o.sure && !o.text && o.right && /^SUM\([^()]*\)$/i.test(o.x)).flatMap((o) => [o.x, o.moved].filter(Boolean).map((x) => [x.toLowerCase(), o.right]))), swap = (x) => x.replace(/(?<![\w.])SUM\([^()]*\)/gi, (p) => repaired.get(p.toLowerCase()) || (/,/.test(p) && !/'[^']*,[^']*'/.test(p) ? `SUM(${p.slice(4, -1).split(',').map((s) => /^SUM\((.+)\)$/i.exec(repaired.get(`sum(${s.trim()})`.toLowerCase()) || '')?.[1] || s).join(',')})` : p))
  // "Set aside" was taken off by itself, and the longer sum of the costs holds it now too. Then it would count twice.
  const twiceIn = (x) => { const all = reads(x.replace(/\bSUMIFS?\([^()]*\)/gi, '0')); return all.some((o, i) => all.slice(i + 1).some((p) => o.sheet?.toLowerCase() === p.sheet?.toLowerCase() && o.c1 <= p.c2 && p.c1 <= o.c2 && o.r1 <= p.r2 && p.r1 <= o.r2)) }
  // "=SUM(B2:B2)" in every row of a running total means another range in each row.
  for (const o of out) for (const x of [o.x, o.moved]) if (x && repaired.has(x.toLowerCase()) && repaired.get(x.toLowerCase()) !== o.right) repaired.delete(x.toLowerCase())
  for (const o of out) if (o.moved && !/^SUM\([^()]*\)$/i.test(o.x)) o.right = swap(o.right)
  // "Net Savings" with a sum of words in it: one total of the income and one of the costs stand above it, and nothing else can be meant.
  for (const o of out) {
    const c = column(/^[A-Z]+/.exec(o.here)[0]), r = +o.here.replace(/\D+/, '')
    if (o.sure && !o.text && /-/.test(o.x) && /[(!]/.test(o.x) && !/^[A-Z]+\d+\+[A-Z]+\d+$/.test(o.right)) o.right = netOf(at, r, c) || o.right
  }
  const told = new Set(out.map((o) => o.here))
  if (repaired.size) for (const [r, row] of rows) for (const [c, { x: said, a }] of row) {
    if (a || !said || told.has(letter(c) + r)) continue
    const now = swap(said)
    if (now !== said && now.length < 8000 && (twiceIn(said) || !twiceIn(now))) out.push({ what: 'uses a sum that is wrong in its own line too', sure: true, here: letter(c) + r, x: said, right: now })
  }
  // Who puts a formula right looks for it as it stands in its cell.
  for (const o of out) { const real = o.text ? '' : rows.get(+o.here.replace(/\D+/, ''))?.get(column(/^[A-Z]+/.exec(o.here)[0]))?.x; if (real && once(real) !== real) o.x = real }
  return out
}
function resolve(at, r, c, x) {
  let lost = false
  const now = x.replace(WORD, (all, name, where) => {
    let cells = /above/i.test(where) ? above(at, r, c, !/^sum$/i.test(name)) || later(at, r, c, !/^sum$/i.test(name)) : left(at, r, c)
    // One cell to the left is the total of another column. The row of the totals adds up what stands above.
    if (/left/i.test(where) && (at.label(r) || NET.test(at.name(r))) && !/[:,]/.test(cells) && /:/.test(above(at, r, c))) cells = above(at, r, c)
    if (!cells) lost = true
    return `${name.toUpperCase()}(${cells})`
  })
  return lost ? '' : now
}
const same = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), titled = (s, i) => String(s?.name || `Sheet${i + 1}`).slice(0, 31).toLowerCase()
// The rows name rent, food and transport and the headings do not. Nothing of a row may get lost, and no heading that is only still empty.
function named(s) {
  const objects = s.rows.filter((r) => r && typeof r === 'object' && !Array.isArray(r)), heads = s.headers.map(String), extra = []
  for (const r of objects) for (const [k, v] of Object.entries(r)) if (v !== '' && v !== null && v !== undefined && !heads.some((h) => same(h) === same(k)) && !extra.includes(k)) extra.push(k)
  if (!extra.length || objects.length !== s.rows.length) return s.headers
  // The keys keep the order in which the rows name them. A formula was written with that order in mind.
  const out = [...new Set(Object.keys(Object.assign({}, ...objects)).map((k) => heads.find((h) => same(h) === same(k)) || (extra.includes(k) ? k.charAt(0).toUpperCase() + k.slice(1).replaceAll('_', ' ') : '')).filter(Boolean))]
  const open = heads.filter((h) => !out.includes(h)), typed = extra.filter((k) => objects.some((r) => ![undefined, null, ''].includes(r[k]) && !/^=/.test(r[k])))
  // "Month, Category, Amount" over rows with rent, food and transport: the rows are another table, and its columns take the place of these
  // headings. Otherwise a heading that no row fills yet is a column for the person, and it stays behind the one before it.
  if (open.length * 2 < heads.length || typed.length * 2 < open.length) {
    let at = 0
    // "qty" in the place of "Quantity" is the same column. A second, empty one would move all letters.
    for (const h of heads) { const i = out.indexOf(h); if (i >= 0) at = i + 1; else if (typed.length >= open.length && typed.some((k) => same(k) === same(out[at] ?? ''))) at++; else out.splice(at++, 0, h) }
  }
  return out
}
// "=SUM(A2:A7) | =SUM(B2:B7)" in the columns B and C: the letters are off by the same step in the whole row.
function beside(rows) {
  const at = open(rows), out = []
  for (const [r, row] of rows) {
    if (!at.label(r)) continue
    const sums = [...row].map(([c, o]) => [c, RANGE.exec(o.x || '')]).filter(([, m]) => m && m[1].toUpperCase() === m[3].toUpperCase() && +m[4] < r), step = sums.map(([c, m]) => column(m[1]) - c)
    if (sums.length < 2 || !step[0] || new Set(step).size > 1 || !sums.every(([c, m]) => { for (let i = +m[2]; i <= +m[4]; i++) if (at.number(at.cell(c, i))) return true; return false })) continue
    for (const [c, m] of sums) out.push({ here: letter(c) + r, x: `SUM(${letter(c)}${m[2]}:${letter(c)}${m[4]})` })
  }
  return out
}
// A whole sheet in the place of a row, {name, headers, rows}, or rows that lie one list deeper: what they hold are the rows that were meant.
// Sheets with headings of their own, in one that has none, are the sheets themselves. Anything else is left for the model to say.
const isSheet = (r) => !!r && !Array.isArray(r) && Array.isArray(r.rows)
// What the formulas inside of it read, or only what they look up and compare.
const inner = (v, of = reads) => (typeof v === 'string' ? (v[0] === '=' ? of(v) : []) : v && typeof v === 'object' ? Object.values(v).flatMap((x) => inner(x, of)) : [])
const pairs = (x) => (/[A-Z\d]\s*(?:=|<>)\s*\$?(?:'[^']*'!|[\w.]+!)?\$?[A-Z]{1,3}\$?\d/i.test(x) ? reads(x) : [...x.matchAll(/(?:LOOKUP|MATCH)\(/gi)].flatMap((m) => inside(x, m.index + m[0].length).list.slice(0, 2)).flatMap(reads))
// "January" over rows that do not say so, and formulas that count the rows of their own small sheet: in one table with others the month would be
// gone and the formulas would read other rows.
const NAMELESS = /^(?:sheet|table|tabelle|blatt|data|rows?|\w)?[ _-]?\d*$/i
const alone = (r, i, heads) => isSheet(r) && (Object.entries(r).some(([k, v]) => k !== 'rows' && typeof v === 'string' && !NAMELESS.test(v) && ![r.headers, heads].flat().some((h) => same(h ?? '') === same(v)) && !JSON.stringify(r.rows).toLowerCase().includes(JSON.stringify(v).slice(1, -1).toLowerCase())) || (i > 0 && inner(r.rows).some((o) => o.sheet === undefined)))
function unpacked(s, nth, all) {
  const key = (h) => (Array.isArray(h) && h.length ? h.map(same).join('|') : ''), given = isSheet(s) ? s.rows : isSheet(s?.rows) ? [s.rows] : null
  if (!given) return [s]
  let rows = given, headers = key(s.headers) ? s.headers : null
  const deep = (r) => Array.isArray(r) && r.length > 0 && r.every(Array.isArray) && (headers?.length === 1 || r.some((x) => x.length > 1))
  // The headings once more as the first row. They stay where all formulas that read this sheet, on any sheet, begin below that row: they count it.
  const from = all.flatMap((t, k) => inner(t).filter((o) => o.r1 > 1 && (o.sheet === undefined ? k === nth : o.sheet.toLowerCase() === titled(s, nth))).map((o) => o.r1)), counted = from.length > 0 && !from.includes(2)
  const bare = (list) => (Array.isArray(list[0]) && headers && /\p{L}/u.test(headers.join('')) && key(list[0]) === key(headers) && !counted ? list.slice(1) : list)
  for (let i = 0; i < 4 && rows.some((r) => isSheet(r) || deep(r)); i++) {
    const own = rows.filter((r) => isSheet(r) && key(r.headers)), kinds = new Set(own.map((r) => key(r.headers)))
    if (kinds.size > 1 && !headers && rows.every(isSheet)) return rows.flatMap(unpacked)
    if (kinds.size > 1 || (headers && kinds.size && !kinds.has(key(headers))) || (rows.length > 1 && rows.some((r, k) => alone(r, k, headers)))) break
    headers ||= own[0]?.headers || null
    rows = rows.flatMap((r) => (isSheet(r) ? bare(r.rows) : deep(r) ? bare(r) : [r]))
  }
  rows = bare(rows)
  return rows === s.rows ? [s] : [{ ...s, name: s.name ?? (given.length === 1 ? given[0]?.name : undefined), headers: headers || s.headers, rows }]
}
// One small table, torn into sheets of one row each: a total cannot stand under it.
function together(sheets, want, ask) {
  if (want !== 'all' || sheets.length < 2 || sheets.length > 12 || /\b(?:tabs?|sheets? (?:for|per)|separate|each (?:on|in) (?:its|an?) own)\b/i.test(ask)) return sheets
  const key = (s) => JSON.stringify((Array.isArray(s?.headers) ? s.headers : []).map(same)), rows = sheets.flatMap((s) => (Array.isArray(s?.rows) ? s.rows : []))
  if (key(sheets[0]) === '[]' || sheets.some((s) => key(s) !== key(sheets[0]) || !Array.isArray(s.rows) || !s.rows.length || s.rows.length > 2) || rows.some((r) => Object.values(r || {}).some((v) => (/^=/.test(v) && /[A-Z]+\$?\d/i.test(v)) || SUMMARY.test(v)))) return sheets
  return [{ ...sheets[0], rows }]
}
// Rent 900, food 350, transport 80 for each month: every column is an amount the request named, so a row has a total too.
function across(rows, ask) {
  const at = open(rows), head = [...(rows.get(at.top) || [])], end = head.at(-1)?.[0], body = [...rows.keys()].filter((r) => r > at.top)
  const cols = head.filter(([c, o]) => c > 1 && !UNIT.test(o.v) && !SUMMARY.test(o.v)).map(([c]) => c)
  if (!at.top || body.length < 3 || cols.length < 2 || cols.length !== head.length - 1 || cols.at(-1) - cols[0] !== cols.length - 1) return null
  const spoken = (o) => new RegExp('(?<!\\d\\s)\\b' + o.v.replace(/[^\p{L}\p{N} ]/gu, '.') + ':?\\s+[$€£]?\\d', 'iu').test(ask)
  if (!cols.every((c) => spoken(rows.get(at.top).get(c)) && body.every((r) => at.number(at.cell(c, r)) && !at.cell(c, r).t))) return null
  return { col: end + 1, from: cols[0], to: end, body }
}
// "=B1-B5" with the heading in B1: the model counted the rows without the headings, so every row number is one too small.
// Only when one formula calculates with a heading, and all of them fit one row further down.
function shifted(rows) {
  const at = open(rows), out = [], REF = /(?<![A-Z\d$])([A-Z]{1,3})(\d{1,5})(?![\d(A-Z])/gi
  let heading = false
  for (const [r, row] of rows) for (const [c, { x }] of row) {
    if (!x) continue
    if (/[$!"']/.test(x)) return []
    const cells = [...x.matchAll(REF)].map((m) => [column(m[1]), +m[2]])
    if (!cells.length) continue
    if (cells.some(([k, n]) => !at.number(at.cell(k, n + 1)) || n + 1 > r || (k === c && n + 1 >= r))) return []
    if (cells.length > 1 && cells.some(([k, n]) => n === at.top && !at.number(at.cell(k, n)))) heading = true
    out.push({ r, c, x: x.replace(REF, (_, l, n) => l + (+n + 1)) })
  }
  return heading ? out : []
}
// "=SUM(Data!D:D)" and "=B2/SUM(B:B)" count a total once more that was just put below that column. Such a range ends above it now.
const WHOLE = /"[^"]*"|(?<![\w.])(?:SUM|AVERAGE|COUNTA?|MAX|MIN|MEDIAN|LARGE|SMALL)\((?:[^()]|\([^()]*\))*\)/gi
function ended(sheets, below) {
  const fixed = []
  sheets.forEach((s, i) => s?.rows?.forEach?.((r, n) => r.forEach((v, k) => {
    const now = /^=/.test(v) && v.replace(WHOLE, (call) => (/^"|IFS?\(|FILTER\(/i.test(call) ? call : call.replace(PLACE, (said) => {
      const [o] = reads(said), end = Math.min(...below.filter((b) => o && b.name === (o.sheet === undefined ? titled(s, i) : o.sheet.toLowerCase()) && b.col >= o.c1 && b.col <= o.c2 && o.r1 < b.row && o.r2 >= b.row).map((b) => b.row))
      return end < Infinity ? `${said.slice(0, said.lastIndexOf('!') + 1)}${letter(o.c1)}$${o.r1}:${letter(o.c2)}$${end - 1}` : said
    })))
    if (now && now !== v) (r[k] = now), fixed.push(`${sheets.length > 1 ? `${s.name || 'Sheet'}!` : ''}${letter(k + 1)}${n + (s.headers?.length ? 2 : 1)} ${now} (it was ${v})`)
  })))
  return fixed
}
// The sheets of build_spreadsheet, with the right cells in every total. Says what was changed and what has no numbers.
const AMOUNTS = /(?<!\p{L})(?:amounts?|budget(?:ed)?|plan(?:ned)?|actuals?|costs?|spen[dt](?:ing)?|income|expenses?|revenue|sales|value|total|goal|target|saved|savings|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|betrag|soll|ist|kosten|einnahmen|ausgaben|geplant)(?!\p{L})/iu
// {"rows": [["Rent", 900]], "Food": 300, "Fun": [120]}: the list was closed too early, and what stands beside it would be lost.
const FIELDS = /^(?:name|title|headers?|rows|data|looks|sheets|total_?row|cols?|columns?|(?:col(?:umn)?_?)?widths?|formats?|(?:number_?|column_?)formats?|styles?|charts?|notes?|type|id|freeze\w*|formulas?|merge\w*|options?|filters?|autofilter)$/i
const strays = (s) => (isSheet(s) ? Object.entries(s).filter(([k, v]) => !FIELDS.test(k) && (v === '' || typeof v === 'number' || (typeof v === 'string' && v[0] === '=') || (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')))).map(([k]) => k) : [])
// "Make me a monthly budget": a table to fill in, and a small model leaves its totals out in most tries, or says that they are there. What such a
// budget needs is added here: the total of each part, what is left of income after the costs, and plan minus actual under "Remaining".
const BUDGET = /(?<!\p{L})(?:budget\p{L}*|finances?|expenses?|spending|haushalts\p{L}+|ausgaben|finanzplan)(?!\p{L})/iu
// "No totals", "I add the totals myself", "just the categories". "Do not forget the totals" is the opposite.
const UNTOTALLED = /(?<!\p{L})(?:(?:no|without|skip|omit|leave out|ohne|kein\p{L}*|(?:not|don['’]?t|nicht)(?! (?:forget|miss|leave|skip|vergessen)))(?!\p{L})(?:(?!(?<!\p{L})(?:but|with|and|aber|mit|und)(?!\p{L}))[^.,;!?\n]){0,30}(?<!\p{L})(?:totals?|sums?|formulas?|summen?|formeln?)|empty (?:totals?|sums?)|(?:totals?|sums?|formulas?)(?: rows?| columns?)? (?:(?:are|is|should|must|shall|will) not|(?:are|is|should|must)n['’]?t|stays? (?:empty|blank)|(?:by )?myself|out)|(?:only|just|nur) (?:the |die )?(?:categor\p{L}*|kategorien|columns|headings|headers))(?!\p{L})/iu
const PLAN = /(?<!\p{L})(?:budget(?:ed)?|plan(?:ned)?|goal|target|soll|geplant)(?!\p{L})/iu, GAINS = /(?<!\p{L})(?:salar(?:y|ies)|wages?|pay ?checks?|freelanc\p{L}*|bonus(?:es)?|side (?:job|hustle|income)|dividends?|gehalt|lohn)(?!\p{L})/iu
// The whole heading speaks of money: "May be cut", "Planned start" and "Budget type" hold words and days, and what stands under "Total" is a sum itself.
const MONEYED = /^(?:\P{L}|(?<!\p{L})(?:budget(?:ed)?|plan(?:ned)?|actuals?|amounts?|costs?|spen[dt](?:ing)?|expenses?|income|revenue|sales|goal|target|saved|savings|estimated?|expected|projected|monthly|weekly|yearly|annual|current|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|betrag|soll|ist|kosten|einnahmen|ausgaben|geplant|tatsächlich)(?!\p{L}))+$/iu, VAGUE = /^\P{L}*(?:plan(?:ned)?|goal|target|may)\P{L}*$/iu
const plain = (h) => String(h ?? '').replace(/\([^)]*\)/g, ' ').trim(), money = (h) => AMOUNTS.test(h) && !UNIT.test(h) && MONEYED.test(plain(h))
// "Budget, Actual, Remaining" beside each other. "% left" and "Days left" are something else, and with "Paid" or "Carried over" the rest is worked out in another way.
const LEFTOVER = /^\P{L}*(?:(?:amount|budget|money|balance) )?(?:remaining|left(?: ?over)?|difference|variance|differenz|rest|übrig)(?: (?:amount|budget|money|balance|to spend))?\P{L}*$/iu, SETTLED = /(?<!\p{L})(?:paid|deposits?|advance|carr(?:y|ied)|roll(?:ed)?[ -]?over|brought|(?:opening|starting|previous|last|prior) \p{L}+|bezahlt|anzahlung|übertrag)(?!\p{L})/iu
const SHORT = /^\W*(?:summary|overview|results?|zusammenfassung|übersicht)\W*$/i
// What is spent in any budget, besides the names that SPENT knows.
const SPENDS = /^\P{L}*(?:entertainment|leisure|fun|cloth(?:es|ing)|shopping|dining|eating out|restaurants?|subscriptions?|streaming|gym|fitness|travel|vacation|holidays?|hobb(?:y|ies)|child ?care|education|tuition|pets?|personal(?: care)?|debt (?:re)?payments?|credit cards?|tax(?:es)?|marketing|(?:monthly |emergency )?savings?(?: (?:goal|contributions?|fund))?|freizeit|unterhaltung|kleidung|reisen?|urlaub|abos?|sparen|rücklagen?|steuern?)\P{L}*$/iu
// Money that comes in is 1, money that goes out or is put aside is -1, and 0 is not certain: a firm pays salaries, and a refund comes in.
const side = (n, firm) => (/(?<!\p{L})(?:refunds?|received|salaries|payroll|gehälter|löhne|erstattung\p{L}*)(?!\p{L})/iu.test(n) || (firm && GAINS.test(n)) ? 0 : TAKEN.test(n) ? -1 : INCOME.test(n) || GAINS.test(n) ? 1 : COSTS.test(n) || SPENT.test(n) || SPENDS.test(n) ? -1 : 0)
function trio(heads) {
  const of = (ok) => heads.flatMap((h, c) => (c && ok(h) ? [c] : [])), all = [of((h) => money(h) && PLAN.test(h) && !LATER.test(h)), of((h) => money(h) && LATER.test(h)), of((h) => !UNIT.test(h) && LEFTOVER.test(plain(h)))]
  return all.every((l) => l.length === 1) && !heads.some((h) => SETTLED.test(h)) ? all.flat() : null
}
// Plan minus actual is no money that is left, so a balance gets none under "Remaining".
const noRest = (name, head) => NET.test(name) && !/differ|varian/i.test(head)
// What a list of costs begins with. "Take-home pay", "Pension" and "Donations" may be income, and one total over both would be a wrong number.
const SPENT = /^(?!.*(?<!\p{L})(?:received|sales?|refunds?|benefits?|allowances?|grants?|stamps)(?!\p{L}))\P{L}*(?:fixed|variable|needs|essentials|rent|mortgage|hous(?:e|ing)|food|grocer(?:y|ies)|utilit(?:y|ies)|electricity|power|water|gas|heating|internet|phone|bills?|transport(?:ation)?|car|fuel|insurance|health(?:care)?|medical|venue|catering|flights?|hotels?|accommodation|lodging|materials?|labou?r|equipment|supplies|miete|wohnen|wohnung|essen|lebensmittel|strom|nebenkosten|versicherung(?:en)?|flug|unterkunft|weeks?|days?|months?|quarter|q[1-4]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)(?:\p{L}*(?:y|er|h|e|il|st))?)(?!\p{L})/iu
function completed(headers, list, looks, still) {
  if (Object.keys(looks).length || list.some((r) => r.some((v) => v !== '' && v !== null && v !== undefined && typeof v !== 'string'))) return null
  const name = (r) => String(list[r]?.[0] ?? '').trim(), bare = (r) => (list[r] || []).slice(1).every((v) => v === '' || v === null || v === undefined), one = (r) => bare(r) && !!name(r)
  const cols = headers.flatMap((h, c) => (c && money(h) ? [c] : []))
  if (cols.every((c) => VAGUE.test(headers[c])) || list.filter((r, i) => one(i)).length < 3 || list.some((r, i) => name(i) && !bare(i)) || list.some((r, i) => i && !name(i) && !bare(i))) return null
  const said = [], rows = list.map((r) => [...r]), names = rows.map((r) => String(r[0] ?? '').trim()), total = names.some((n) => SUMMARY.test(n) || NET.test(n)), last = rows.length
  const at = (re) => names.findIndex((n) => re.test(n)), gains = at(/^(?:(?:monthly |total )?(?:income|revenue)|einnahmen)\W*$/i), costs = at(/^(?:(?:monthly )?(?:expenses?|costs?|spending)|ausgaben|kosten)\W*$/i)
  const line = (label, cell) => { const r = headers.map(() => ''); r[0] = label; for (const c of cols) r[c] = cell(letter(c + 1)); return r }
  // Names and then only empty rows, which are there for more of them. Names below an empty row are a part of their own, such as savings or a summary.
  const solid = (a, b) => { const part = names.slice(a, b), end = part.indexOf(''); return end < 0 || part.slice(end).every((n) => !n) }, earned = (n) => INCOME.test(n) || GAINS.test(n)
  let sums = null
  if (still) sums = null
  else if (!total && gains === 0 && costs > 1) {
    // One empty row between the parts stays between them.
    const end = names[costs - 1] ? costs : costs - 1, up = end + 2, low = last + 3
    if (end > 1 && names.slice(costs).filter(Boolean).length > 2 && solid(0, costs) && solid(costs, last) && !names.slice(1, end).some((n) => SPENT.test(n) || COSTS.test(n)) && !names.slice(costs).some(earned)) {
      const word = (i) => 'Total ' + names[i].replace(/\W+$/, '')
      sums = [[end, line(word(gains), (l) => `=SUM(${l}3:${l}${end + 1})`)], [last, line(word(costs), (l) => `=SUM(${l}${costs + 4}:${l}${last + 2})`)], [last, line(/^e/i.test(names[gains]) ? 'Saldo' : 'Net Balance', (l) => `=${l}${up}-${l}${low}`)]]
    }
  } else if (!total && gains < 0 && costs < 0 && solid(0, last) && SPENT.test(names[0]) && !names.some(earned)) sums = [[last, line('Total', (l) => `=SUM(${l}2:${l}${last + 1})`)]]
  for (const [i, r] of (sums || []).toReversed()) rows.splice(i, 0, r)
  if (sums) said.push(sums.map(([, r]) => r.filter(Boolean).join(' ')).join('; '))
  // Which rows are the names of parts is only certain for income and costs.
  const three = trio(headers), begins = names.flatMap((n, i) => (n && !names[i - 1] ? [i] : []))
  if (three && !(gains >= 0 && costs === gains + 1) && (begins.length === 1 || begins.every((i) => i === gains || i === costs || (!names[i + 1] && (SUMMARY.test(names[i]) || NET.test(names[i])))))) {
    const [plan, spent, rest] = three, heads = new Set([gains, costs].filter((i) => i >= 0).map((i) => names[i])), put = []
    for (const [i, r] of rows.entries()) { const n = String(r[0] ?? '').trim(); if (n && !heads.has(n) && !noRest(n, headers[rest]) && !(SUMMARY.test(n) && r.slice(1).every((v) => !v)) && !(NET.test(n) && r.slice(1).every((v) => !v)) && !r[rest]) { while (r.length < rest) r.push(''); put.push(r[rest] = `=${letter(plan + 1)}${i + 2}-${letter(spent + 1)}${i + 2}`) } }
    if (put.length) said.push(`"${headers[rest]}" ${put[0]} and so on in ${put.length} rows`)
  }
  return said.length ? { rows, said: said.join('; ') } : null
}
function settle(given, want = '', ask = '') {
  let sheets = given
  if (typeof sheets === 'string') try { sheets = JSON.parse(sheets) } catch { return { sheets: given, fixed: [], lost: [], added: [] } }
  if (!Array.isArray(sheets)) sheets = isSheet(sheets) ? [sheets] : sheets && typeof sheets === 'object' ? Object.entries(sheets).map(([name, rows]) => (isSheet(rows) ? { name, ...rows } : { name, rows: Array.isArray(rows) ? rows : [[rows]] })) : []
  // A sheet written into another sheet stands beside it.
  sheets = sheets.flatMap((s) => (s && !Array.isArray(s) && Array.isArray(s.sheets) ? [{ ...s, sheets: undefined }, ...s.sheets] : [s]))
  const fixed = [], lost = [], added = [], torn = sheets.map((s) => [s, strays(s)]).find(([, k]) => k.length > 1)
  if (torn) return { sheets, fixed, lost, added, odd: `On the sheet "${torn[0].name || 'Sheet'}" ${torn[1].slice(0, 6).map((k) => `"${k}"`).join(', ')} stand beside "rows" and not in it, so they would be lost. Put every row into "rows" as a list with one value for each heading, such as "rows": [["Rent", 900], ["Food", 300]].` }
  sheets = together(sheets.flatMap(unpacked).map(require('./sheet-extras.cjs').rows), want, ask)
  // "=IF(B2="5","top","")" wants the text and no number, and so does a word that is cut out of another one and looked up.
  const quoted = /[=<>(]\s*\\"-?\d[\d.,]*\\"|SWITCH\([^"\\]*\\"-?\d|(?:LOOKUP|MATCH)\((?:(?:LEFT|RIGHT|MID|TEXT\w*|TRIM|CONCAT\w*|SUBSTITUTE)\(|[^,()]*&)/i.test(JSON.stringify(sheets))
  const paired = new Set(sheets.flatMap((s, i) => inner(s?.rows, pairs).map((o) => (o.sheet?.toLowerCase() ?? titled(s, i)) + '|' + o.c1)))
  const lay = (kept) => sheets.map((s, i) => {
    if (!s || typeof s !== 'object' || !Array.isArray(s.rows)) return null
    const headers = Array.isArray(s.headers) && s.headers.length ? named(s) : s.rows[0] && typeof s.rows[0] === 'object' && !Array.isArray(s.rows[0]) ? Object.keys(s.rows[0]) : []
    const list = whole(s.rows, headers.length).map((r) => (Array.isArray(r) ? [...r] : r && typeof r === 'object' ? (headers.length ? headers.map((h) => (r[h] ?? r[Object.keys(r).find((k) => same(k) === same(h))]) ?? '') : Object.values(r)) : [r]))
    return { headers, list, looks: quoted ? {} : figures(list, headers, kept, (c) => paired.has(titled(s, i) + '|' + c)) }
  })
  let laid = lay(new Set())
  for (const [i, o] of laid.entries()) { const more = o && require('./sheet-form.cjs').widened(o); if (more) { fixed.push(`${laid.length > 1 ? `${sheets[i].name || 'Sheet'}: ` : ''}the heading "${o.headers.at(-1)}" stands above its numbers now, and "${more.at(-2)}" above the names in front of them`); o.headers = more } }
  // Totals and formats that stand beside the rows, by the address of their cell.
  const extras = require('./sheet-extras.cjs'), moved = laid.map((o, i) => (o ? extras.formulas(sheets[i], o.headers, o.list, fixed) : null))
  // "101" stays a text under "Room no.". Excel finds no text among numbers, so where a formula looks up or compares, the same "101" stays one everywhere.
  if (paired.size)
    for (let n = -1, kept; (kept = new Set(laid.flatMap((o) => (o ? o.list.flat() : [])).filter((v) => typeof v === 'string' && /\d/.test(v)).map((v) => v.trim()))).size > n; n = kept.size) laid = lay(kept)
  // "=" alone is a formula that was never written.
  for (const o of laid) if (o) o.list = o.list.map((r) => r.map((v) => (typeof v === 'string' && /^\s*=\s*$/.test(v) ? '' : v)))
  added.push(...require('./sheet-net.cjs').linked(laid.map((o, i) => (o ? { name: String(sheets[i].name || `Sheet${i + 1}`), headers: o.headers, list: o.list } : null))))
  const wish = require('./wanted-kind.cjs')
  if ((BUDGET.test(ask) || wish.wallet(ask)) && !UNTOTALLED.test(ask) && wish.blank(ask)) {
    const form = require('./sheet-form.cjs'), where = (i) => (laid.length > 1 ? `${sheets[i].name || 'Sheet'}: ` : '')
    // A 0 typed into every cell is nobody's amount. It hid which cells the person is to fill in, and the totals were zeros without a formula.
    const amounts = laid.flatMap((o) => (o ? o.list.flatMap((r) => r.slice(1).filter((v) => v !== '' && v != null && /^\W*\d[\d.,]*\W*$/.test(v))) : []))
    if (amounts.length > 3 && amounts.every((v) => /^\W*0(?:[.,]0+)?\W*$/.test(v)) && !/\bzero(?:e?s)\b|\bwith 0\b/i.test(ask)) {
      for (const o of laid) if (o) o.list = o.list.map((r) => r.map((v, k) => (k && /^\W*0(?:[.,]0+)?\W*$/.test(v ?? '') ? '' : v)))
      fixed.push(`${amounts.length} cells with 0 are empty now, for the person to fill in`)
    }
    const early = new Map(laid.map((o, i) => [titled(sheets[i], i), Object.assign(o ? numbered(o.headers.length ? [o.headers, ...o.list] : o.list) : new Map(), { sheet: String(sheets[i]?.name || `Sheet${i + 1}`).slice(0, 31) })]))
    if (laid.length > 1) for (const [i, o] of laid.entries()) if (o?.headers.length) {
      const at = Object.assign(open(early.get(titled(sheets[i], i))), { book: early }), now = []
      o.list.forEach((line, k) => line.forEach((v, n) => { const x = typeof v === 'string' && v[0] === '=' && n > 0 && !at.label(k + 2) && !NET.test(at.name(k + 2)) ? elsewhere(at, k + 2, n + 1, v.slice(1), early) : ''; if (x) now.push([k, n, x, v]) }))
      for (const [k, n, x, v] of now) { o.list[k][n] = '=' + x; fixed.push(`${sheets[i].name || 'Sheet'}!${letter(n + 1)}${k + 2} =${x} (it was ${v}, which adds up itself or other rows)`) }
    }
    for (const [i, o] of laid.entries()) {
      const free = o && form.freed(o)
      if (!free) continue
      o.list = free.list
      o.back = free.back
      if (free.emptied.length) fixed.push(`${where(i)}${free.emptied.slice(0, 8).join(', ')}${free.emptied.length > 8 ? ' and others' : ''} are empty for the person to fill in (their formulas added up themselves or nothing)`)
    }
    // Formulas of other sheets would read other rows, so only a workbook without any gets new ones.
    const still = laid.some((o) => o?.back?.length || o?.list.flat().some((v) => /^=/.test(v)))
    for (const [i, o] of laid.entries()) {
      const full = o?.headers.length ? completed(o.headers, o.list, o.looks, still) || form.balance(o.headers, o.list) : null
      if (full) { o.list = full.rows; added.push(where(i) + full.said) }
    }
  }
  const cells = (o) => (o.headers.length ? [o.headers, ...o.list] : o.list), odd = sheets[laid.findIndex((o, i) => o && (sheets[i].rows.some(isSheet) || cells(o).some((r) => r.some((v) => v && typeof v === 'object'))))]
  if (odd) return { sheets, fixed, lost, added, odd: `On the sheet "${odd.name || 'Sheet'}" a list or an object stands where one value belongs: write each row as a list with one value for each heading, such as "headers": ["Item", "Cost"], "rows": [["Rent", 900], ["Food", 300]], and give another table a sheet of its own.` }
  const book = new Map(laid.map((o, i) => [titled(sheets[i], i), Object.assign(o ? numbered(cells(o)) : new Map(), { sheet: String(sheets[i]?.name || `Sheet${i + 1}`).slice(0, 31) })]))
  // "=SUM(Q3 Budget!B2:B3)" without quotes: the first sheet has to know before its own turn who reads it, or it gets a total that nobody can use.
  for (const [i, o] of laid.entries()) if (o) for (const [n, row] of book.get(titled(sheets[i], i)) || []) for (const [k, v] of row) {
    const x = v.x && mended(v.x, book)
    if (!v.x || x === v.x) continue
    fixed.push(`${letter(k)}${n} =${x} (it was =${v.x})`)
    cells(o)[n - 1][k - 1] = '=' + x
    v.x = x
  }
  const below = []
  sheets = sheets.map((s, nth) => {
    if (!laid[nth]) return s
    const under = (row, ...cols) => below.push(...cols.map((col) => ({ name: titled(s, nth), row, col })))
    let { headers } = laid[nth]
    const { list, looks } = laid[nth], all = cells(laid[nth]), rows = numbered(all)
    // "Log!B:B" on the sheet Log itself means these very rows.
    book.set(titled(s, nth), Object.assign(rows, { sheet: String(s.name || `Sheet${nth + 1}`).slice(0, 31) }))
    // "=40 + 0.20*100 = 60": the result stands behind the formula, and Excel would show TRUE.
    for (const [n, row] of rows) for (const [k, o] of row) { const x = SHOWN.exec(o.x || '')?.[1]; if (x) { fixed.push(`${letter(k)}${n} =${x} (it was =${o.x})`); all[n - 1][k - 1] = '=' + x; o.x = x } }
    for (const [n, row] of rows) for (const [k, o] of row) { const x = o.x && mended(o.x, book); if (o.x && x !== o.x) { fixed.push(`${letter(k)}${n} =${x} (it was =${o.x})`); all[n - 1][k - 1] = '=' + x; o.x = x } }
    // "TOTAL_EXPENSES", "Fixed!Amount" and "Quantity*Price" name cells in words.
    for (const [n, row] of rows) for (const [k, o] of row) { const x = o.x && !/(?:ABOVE|LEFT)\)/i.test(o.x) && !category(Object.assign(open(rows), { book }), n, k, o.x, book) ? wording(o.x, { rows, r: n, c: k, book }) : o.x; if (o.x && x !== o.x) { fixed.push(`${letter(k)}${n} =${x} (it was =${o.x})`); all[n - 1][k - 1] = '=' + x; o.x = x } }
    // =SUM(Plan!B2:B9) on the sheet Plan itself is the plain sum.
    for (const [n, row] of rows) for (const [k, o] of row) { const [, sheet, area] = /^SUM\(('(?:[^']|'')+'|[\p{L}\p{N}_.]+)!([^!(),]+)\)$/iu.exec(o.x || '') || []; if (sheet && sheet.replace(/^'|'$/g, '').replaceAll("''", "'").toLowerCase() === titled(s, nth) && RANGE.test(`SUM(${area})`)) { o.x = `SUM(${area})`; all[n - 1][k - 1] = '=' + o.x } }
    // A reference without its equals sign first, since a sum put right may read it.
    for (const { here, x, text } of check(rows)) if (text) { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here); all[n - 1][column(l) - 1] = '=' + x; rows.get(+n).set(column(l), { v: '', f: true, x }); fixed.push(`${here} =${x} (it was the text ${x})`) }
    for (const { r, c, x } of headers.length ? shifted(rows) : []) { fixed.push(`${letter(c)}${r} =${x} (it was =${rows.get(r).get(c).x}, one row too high)`); all[r - 1][c - 1] = '=' + x; rows.get(r).set(c, { v: '', f: true, x }) }
    for (const { here, x } of beside(rows)) { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here); fixed.push(`${here} =${x} (it was =${rows.get(+n).get(column(l)).x})`); all[n - 1][column(l) - 1] = '=' + x; rows.get(+n).set(column(l), { v: '', f: true, x }) }
    // "Income | =SUM(B2:B13)" above its own rows, and "Net" below them.
    for (const { r, c, x } of require('./sheet-form.cjs').headed(rows)) { const was = rows.get(r).get(c)?.x; fixed.push(`${letter(c)}${r} =${x}${was ? ` (it was =${was})` : ''}`); while (all[r - 1].length < c) all[r - 1].push(''); all[r - 1][c - 1] = '=' + x; rows.get(r).set(c, { v: '', f: true, x }) }
    // "Total income" in a table to fill in, with nothing in it: it gets its sum, under headings that say an amount.
    if (headers.length) {
      const at = Object.assign(open(rows), { strict: sourced(ask), book }), late = []
      for (const [r, row] of rows) if (/^\W*(?:grand |sub ?-?)?(?:totals?|sums?|summe|gesamt\p{L}*)(?!\p{L})/iu.test(at.name(r)) && at.label(r) && ![...row.values()].some((o) => o.f)) for (const [c, o] of rows.get(at.top) || []) {
        const sum = c > 1 && !row.has(c) && AMOUNTS.test(o.v) && !UNIT.test(o.v) && waits(at, c) && at.empty && ofSide(at, r, c)
        if (sum) late.push([r, c, sum])
      }
      // The line below them, "Remaining balance", is the income less the costs, and "Remaining" beside a total is plan minus actual. Overheads, savings or
      // an older balance with rows of their own would be missing in it, so every row above it has to stand in one of the two sums.
      const sum = (re) => [...new Set(late.map(([r]) => r))].filter((r) => re.test(at.name(r))), [income, twice] = sum(INCOME), [costs, again] = sum(COSTS), [net, other] = [...rows.keys()].filter((r) => r > at.top && NET.test(at.name(r)))
      const held = new Set(late.filter(([r]) => r === income || r === costs).flatMap(([r, , x]) => [r, ...reads(x).flatMap((o) => Array.from({ length: o.r2 - o.r1 + 1 }, (_, i) => o.r1 + i))]))
      if (income && costs && !twice && !again && !other && net > Math.max(income, costs) && rows.get(net).size === 1 && !/%|percent|margin|rate|account|bank|card|last|previous|start|opening|goal|target/i.test(at.name(net)) && [...rows.keys()].every((r) => r <= at.top || r >= net || !at.name(r) || held.has(r) || SHORT.test(at.name(r)))) for (const c of new Set(late.map(([, c]) => c))) late.push([net, c, `${letter(c)}${income}-${letter(c)}${costs}`])
      const heads = []
      for (const [c, o] of rows.get(at.top) || []) heads[c - 1] = o.v
      const three = late.length ? trio(Array.from(heads, (h) => h ?? '')) : null
      if (three) for (const r of new Set(late.map(([r]) => r))) if (!rows.get(r).has(three[2] + 1) && !noRest(at.name(r), heads[three[2]])) late.push([r, three[2] + 1, `${letter(three[0] + 1)}${r}-${letter(three[1] + 1)}${r}`])
      const write = (r, c, x) => { while (all[r - 1].length < c) all[r - 1].push(''); all[r - 1][c - 1] = '=' + x; rows.get(r).set(c, { v: '', f: true, x }) }
      for (const [r, c, x] of late) write(r, c, x)
      // What stood in a total before stays, as long as it can be worked out: savings may be left out of the costs on purpose. The sum of another
      // column gives way to what belongs there.
      const news = new Map(late.map(([r, c, x]) => [`${r},${c}`, x])), place = sheets.length > 1 ? `${s.name || 'Sheet'}!` : ''
      for (const [r, c, x] of laid[nth].back || []) {
        const row = rows.get(r), now = news.get(`${r},${c}`), m = RANGE.exec(x)
        news.delete(`${r},${c}`)
        if (!row || now === x.replaceAll('$', '') || (!now && row.has(c))) continue
        row.set(c, { v: '', f: true, x })
        const bad = nameless(x) ? { never: true } : check(rows, '', book).find((o) => o.here === letter(c) + r), wrong = now ? bad?.sure || bad?.never || (m && column(m[1]) !== c) || (bad && NET.test(at.name(r))) : bad?.never || /only empty cells|holds no number/.test(bad?.what || '')
        if (!wrong) { write(r, c, x); continue }
        if (now) { write(r, c, now); fixed.push(`${place}${letter(c)}${r} =${now} (it was =${x})`) }
        else if (/\((?:ABOVE|LEFT)\)/i.test(x)) write(r, c, x)
        else { row.delete(c); fixed.push(`${place}${letter(c)}${r} is empty (=${x} added up itself or nothing)`) }
      }
      if (news.size) added.push((sheets.length > 1 ? `${s.name || 'Sheet'}: ` : '') + [...news].map(([k, x]) => `${letter(+k.split(',')[1])}${k.split(',')[0]} =${x}`).join(', '))
    }
    for (const { r, c, x } of require('./sheet-form.cjs').margins(rows)) { fixed.push(`${letter(c)}${r} =${x} (it was =${rows.get(r).get(c).x}, the costs and not the profit)`); all[r - 1][c - 1] = '=' + x; rows.get(r).set(c, { v: '', f: true, x }) }
    for (const { here, x, right: now, sure, what } of check(rows, '', book)) {
      const [, l, n] = /^([A-Z]+)(\d+)$/.exec(here), words = x.replace(WORD, '') !== x || (!now && missed(x, book)) || (RANGE.test(x) && !now && /adds up (?:itself|only empty)/.test(what) && !typedIn(rows, column(l))), place = (sheets.length > 1 ? `${s.name || 'Sheet'}!` : '') + here
      if (words && !now) {
        const at = Object.assign(open(rows), { book }), other = elsewhere(at, +n, column(l), x, book)
        if (!other) { if (x.replace(WORD, '') !== x) lost.push(`${place} (=${x})`); continue }
        fixed.push(`${place} =${other} (it was =${x}, and no number stands there)`); all[n - 1][column(l) - 1] = '=' + other; rows.get(+n).set(column(l), { v: '', f: true, x: other }); continue
      }
      if (!words && (!sure || !now || now === x)) continue
      all[n - 1][column(l) - 1] = '=' + now
      if (!words) fixed.push(`${place} =${now} (it was =${x})`)
      if (/^leaves out "/.test(what)) for (const [i, k, y] of require('./sheet-signs.cjs').follow(rows, x, now)) { fixed.push(`${(sheets.length > 1 ? `${s.name || 'Sheet'}!` : '') + letter(k) + i} =${y}`); all[i - 1][k - 1] = '=' + y; rows.get(i).set(k, { v: '', f: true, x: y }) }
    }
    // =SUM(B2:B9) | =SUM(C2:C9) | =SUM(D2:D8) in one row of totals: the last one was counted wrongly.
    { const at = open(rows); for (const [n, row] of rows) if (at.label(n)) {
      const list = [...row].map(([k, o]) => [k, RANGE.exec(o.x || '')]).filter(([k, m]) => m && column(m[1]) === k && column(m[3]) === k).map(([k, m]) => ({ k, from: +m[2], to: +m[4] })), far = Math.max(...list.map((o) => o.to)), full = list.filter((o) => o.to === far)
      if (full.length > 1) for (const o of list) if (o.from === full[0].from && far - o.to > 0 && far - o.to < 3 && full.every((p) => p.from === o.from) && at.number(at.cell(o.k, far))) { const x = `SUM(${letter(o.k)}${o.from}:${letter(o.k)}${far})`; fixed.push(`${sheets.length > 1 ? `${s.name || 'Sheet'}!` : ''}${letter(o.k)}${n} =${x} (it was =${row.get(o.k).x})`); all[n - 1][o.k - 1] = '=' + x; row.get(o.k).x = x }
    } }
    if (sheets.length > 1) { const at = Object.assign(open(rows), { book }); for (const [n, row] of rows) for (const [k, o] of row) { const x = o.f && o.x.includes('!') && summed(at, n, k, o.x, book); if (x && x !== o.x) { fixed.push(`${s.name || 'Sheet'}!${letter(k)}${n} =${x} (it was =${o.x})`); all[n - 1][k - 1] = '=' + x; o.x = x } } }
    // The row for the total is there, and some columns of amounts above it got none.
    if (want === 'all' && headers.length) {
      const at = open(rows), late = []
      for (const [r, row] of rows) if (at.label(r) && [...row.values()].some((o) => o.f)) for (const [c, o] of rows.get(at.top) || []) {
        const sum = !row.has(c) && (!UNIT.test(o.v) || PART.test(o.v)) && !PIECE.test(o.v) && [...rows.values()].some((x) => at.number(x.get(c))) && right(at, r, c)
        if (sum && /:/.test(sum)) late.push([r, c, sum])
      }
      // Where another block stands below, a formula over the whole column means that one too.
      for (const [r, c, x] of late) { if (![...rows].some(([i, row]) => i > r && row.has(c))) under(r, c); while (all[r - 1].length < c) all[r - 1].push(''); all[r - 1][c - 1] = '=' + x; rows.get(r).set(c, { v: '', f: true, x }) }
      if (late.length) added.push(late.map(([r, c, x]) => `${letter(c)}${r} =${x}`).join(', '))
    }
    // Pieces and a price are there, the column for the amount is empty.
    for (const { row, col, x } of products(rows)) { if (/^SUM\(([A-Z]+)\d+:\1\d/.test(x)) under(row, col); while (all[row - 1].length < col) all[row - 1].push(''); all[row - 1][col - 1] = '=' + x; rows.get(row).set(col, { v: '', f: true, x }); added.push(`${letter(col)}${row} =${x}`) }
    const more = lacking(rows, want)
    if (more) more.cols = more.cols.filter((c) => !bothWays(book.get(titled(s, nth)), book, c))
    if (more?.cols.length) {
      const at = open(rows), line = Array(Math.max(...more.cols, more.label)).fill('')
      line[more.label - 1] = 'Total'
      under(more.row, more.label, ...more.cols)
      for (const c of more.cols) line[c - 1] = `=SUM(${above(at, more.row, c, true)})`
      list.push(line)
      // January, January, January, February ...: a long list in blocks also gets one total for each block.
      const from = at.top + 1, name = (r) => rows.get(r)?.get(more.label)?.v || '', blocks = []
      for (let r = from; r < more.row; r++) blocks.at(-1)?.name === name(r) ? (blocks.at(-1).to = r) : blocks.push({ name: name(r), from: r, to: r })
      if (want === 'all' && blocks.length >= 2 && blocks.length <= 24 && blocks.every((b) => b.name && b.to > b.from) && new Set(blocks.map((b) => b.name)).size === blocks.length)
        for (const b of blocks) { const part = Array(line.length).fill(''); part[more.label - 1] = `Total ${b.name}`; for (const c of more.cols) part[c - 1] = `=SUM(${letter(c)}${b.from}:${letter(c)}${b.to})`; list.push(part) }
      const groups = list.length - (more.row - (headers.length ? 1 : 0))
      added.push(`${sheets.length > 1 ? `${s.name || 'Sheet'}: ` : ''}row ${more.row}, ${line.filter(Boolean).join(' | ')}${groups > 0 ? `, and ${groups} rows below it with the total of each group: ${list.slice(-groups).map((r) => r.filter(Boolean).join(' ')).slice(0, 3).join('; ')}${groups > 3 ? '; ...' : ''}` : ''}`)
    }
    const wide = want === 'all' && headers.length ? across(rows, ask) : null
    if (wide) {
      headers = [...headers, 'Total']
      list.forEach((r, i) => { r[wide.col - 1] = `=SUM(${letter(wide.from)}${i + 2}:${letter(wide.to)}${i + 2})` })
      added.push(`column ${letter(wide.col)}, Total`)
    }
    // A total looks like the amounts above it, and shows cents when one of them has some.
    const row1 = headers.length ? 2 : 1, cents = (look = '') => /\.(0+)/.exec(look)?.[1].length || 0
    for (const [i, r] of list.entries()) for (const [k, v] of r.entries()) {
      const [, l, n] = /^=SUM\(([A-Z]+)(\d+)/.exec(v) || [], from = l === letter(k + 1) && looks[l + n]
      if (!from) continue
      const part = Math.max(...list.slice(0, i).map((x, j) => (j < n - row1 ? 0 : looks[l + (j + row1)] ? cents(looks[l + (j + row1)]) : /^=/.test(x[k]) || (typeof x[k] === 'number' && !Number.isInteger(x[k])) ? 2 : 0)))
      looks[l + (i + row1)] = part > cents(from) ? from.replace(/0(?:\.0+)?(?=\D*$)/, '0.' + '0'.repeat(part)) : from
    }
    const worn = extras.styles(s, headers, list, moved[nth])
    Object.assign(looks, worn.looks)
    extras.money(ask, headers, list, looks)
    return { ...s, headers, rows: list, looks: Object.keys(looks).length ? looks : undefined, marks: Object.keys(worn.marks).length ? worn.marks : undefined }
  })
  if (below.length) fixed.push(...ended(sheets, below))
  // "Remaining =B4-B15" and "Monthly Income ='Budget'!B5" read one row where the total was meant.
  const last = new Map(sheets.map((s, i) => [titled(s, i), Object.assign(Array.isArray(s?.rows) ? numbered(s.headers?.length ? [s.headers, ...s.rows] : s.rows) : new Map(), { sheet: String(s?.name || `Sheet${i + 1}`).slice(0, 31) })]))
  for (const o of require('./sheet-net.cjs').net(last)) {
    const s = sheets.find((x, i) => titled(x, i) === o.key)
    s.rows[o.r - (s.headers?.length ? 2 : 1)][o.c - 1] = '=' + o.x
    if (!o.same) fixed.push(`${sheets.length > 1 ? `${s.name || 'Sheet'}!` : ''}${letter(o.c)}${o.r} =${o.x} (it was =${o.was}, which leaves out other rows)`)
    last.get(o.key).get(o.r).set(o.c, { v: '', f: true, x: o.x })
  }
  // Income less costs that are below zero already. Only now it is certain which cells the line "Net" reads.
  if (last.size > 1) for (const [key, rows] of last) for (const [r, row] of rows) for (const [c, o] of row) {
    const s = o.f && NET.test(look(rows).name(r)) && sheets.find((x, i) => titled(x, i) === key), signs = s && require('./sheet-signs.cjs').fault(open(rows), r, c, o.x, last)
    if (!signs?.right) continue
    fixed.push(`${s.name || 'Sheet'}!${letter(c)}${r} =${signs.right} (it was =${o.x})`)
    s.rows[r - (s.headers?.length ? 2 : 1)][c - 1] = '=' + signs.right
    row.set(c, { v: '', f: true, x: signs.right })
  }
  const both = BUDGET.test(ask) && !UNTOTALLED.test(ask) ? require('./sheet-form.cjs').signed(sheets, ask) : null
  if (both) {
    const s = sheets[both.n], look = s.looks?.[letter(both.c + 1) + (both.end + 2)]
    s.rows.push(...both.lines)
    if (look) both.lines.forEach((r, i) => { s.looks[letter(both.c + 1) + (both.end + 3 + i)] = look })
    added.push(both.lines.map((r) => r.filter(Boolean).join(' ')).join('; '))
  }
  return { sheets, fixed, lost, added }
}
// ["Rent", 900], "Food", 300, "Fun", "": the cells of some rows stand there one by one. As many as there are headings are one row, when each
// holds a name and a number, or a name and empty cells. Names, days or numbers alone are one row each, and "Income", "" over two columns
// may be a heading and an empty row.
function whole(rows, wide) {
  const loose = (v) => v === null || typeof v !== 'object', none = (v) => v === '' || v === null, bare = (v) => none(v) || /^=|^[-$€£]?\d[\d.,]*%?$/.test(v), out = []
  const fits = (p) => p.every(none) || (!p.every(bare) && (p.slice(1).every(none) || p.some((v) => bare(v) && !none(v))))
  for (let i = 0; i < rows.length; i++) {
    if (!loose(rows[i])) { out.push(rows[i]); continue }
    let to = i
    while (to < rows.length && loose(rows[to])) to++
    const run = rows.slice(i, to), parts = wide > 1 && run.length % wide === 0 ? Array.from({ length: run.length / wide }, (_, n) => run.slice(n * wide, (n + 1) * wide)) : [], full = parts.filter((p) => !p.every(none)).length
    out.push(...((full > 1 || (full && (wide > 2 || !none(run[1])))) && parts.every(fits) ? parts : run))
    i = to - 1
  }
  return out
}
// The cells of a workbook that no program can work out, one by one: [{ nth, r, c, x, place, name }].
// all: also a sum of empty cells in an ordinary row, which waits for nothing.
function faults(sheets, idle) {
  const all = sheets.map((s) => (Array.isArray(s?.rows) ? numbered(s.headers?.length ? [s.headers, ...s.rows] : s.rows) : new Map())), tab = (i) => String(sheets[i]?.name || `Sheet${i + 1}`).slice(0, 31), out = []
  const book = new Map(all.map((rows, i) => [titled(sheets[i], i), Object.assign(rows, { sheet: tab(i) })]))
  all.forEach((rows, nth) => {
    const at = look(rows), never = new Set(check(rows, tab(nth), book).filter((o) => o.never || (idle && /only empty cells|adds up nothing/.test(o.what) && /^SUM\(/i.test(o.x) && !at.label(+o.here.replace(/\D+/, '')))).map((o) => o.here))
    for (const [r, row] of rows) for (const [c, o] of row) if (o.x && (never.has(letter(c) + r) || nameless(o.x) || !closed(o.x))) out.push({ nth, r, c, x: o.x, place: `${sheets.length > 1 ? tab(nth) + '!' : ''}${letter(c)}${r}`, name: at.name(r) })
  })
  return out
}
// Formulas that cannot work, after everything that is certain was put right. Said to the model before a person is asked.
// "again": it heard so once. A cell may stay empty for now, but what no program can work out is never written.
function broken(given, want, ask, again) {
  const { sheets } = settle(given, want, ask), name = (i) => String(sheets[i]?.name || `Sheet${i + 1}`).slice(0, 31), out = []
  if (!Array.isArray(sheets)) return ''
  const all = sheets.map((s) => (Array.isArray(s?.rows) ? numbered(s.headers?.length ? [s.headers, ...s.rows] : s.rows) : new Map())), book = new Map(all.map((rows, i) => [titled(sheets[i], i), Object.assign(rows, { sheet: name(i) })]))
  // "Rent 900, food 350" in the request and no such number in the call: they were forgotten, and no cell waits for the person.
  const there = new Set(all.flatMap((rows) => [...rows.values()].flatMap((row) => [...row.values()].flatMap((o) => `${o.v} ${o.x}`.match(/(?<![A-Z$\d.])\d+(?:\.\d+)?/g) || []))).map(Number)), gone = require('./given.cjs').amounts(ask).filter((n) => !there.has(n)), strict = sourced(ask) || gone.length > 1 || gone.some((n) => n >= 100)
  all.forEach((rows, i) => {
    for (const { here, x, what, never } of check(rows, name(i), book, strict)) if (never || (!again && /nothing stands|only empty cells|holds no number|only the first value|names no column|written as text|which rows are income/.test(what))) out.push([never, `${sheets.length > 1 ? name(i) + '!' : ''}${here} =${x} ${what}`])
  })
  const hard = out.filter(([never]) => never).length
  return out.length ? `These formulas cannot work: ${out.sort((a, b) => !!b[0] - !!a[0]).slice(0, 6).map((x) => x[1]).join('; ')}.${sheets.length > 1 ? ` A cell of another sheet needs the name of that sheet, such as '${name(0)}'!B2.` : ''}${out.some(([, x]) => / names the sheet "/.test(x)) ? ' The whole file is written anew, so all its sheets belong into one call.' : ''}${out.some(([, x]) => /names no column/.test(x)) ? ' SUMIF takes the column with the words, the word, and the column with the numbers.' : ''} Correct the formulas and send the whole call again. ${hard ? 'Only a number that the request or a source gives is typed, what follows from others stays a formula. A cell that the person fills in later gets "" and no formula.' : 'If a cell shall stay empty for now, send the same call once more.'}` : ''
}
module.exports = { spelled, open, look, numbered, reads, column, nameless, typedOver, faults, RANGE, get words() { return { sided, side, NET, INCOME, COSTS, TAKEN, AMOUNTS, UNIT, SUMMARY, LEFTOVER } }, check, settle, broken, sourced, lacking, products, letter, mistyped, typed, totalled, amountsOf }
