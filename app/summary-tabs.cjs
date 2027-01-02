'use strict'
// "Create a new tab "Sales by Brand" with these columns", "add a sheet with the total amount per region": in 18 runs of two such jobs no workbook came out
// right. Each script failed at another small thing, a heading, a ratio, a row number (issue 225). fc_tabs.py writes such tabs in one step, and here the
// request and the headings of the workbook say which ones are wanted. What is not plain is left to the model, which then gets the step as a pattern.
const SHORT = { wtd: 'week to date', mtd: 'month to date', qtd: 'quarter to date', ytd: 'year to date', qty: 'quantity', amt: 'amount', avg: 'average', no: 'number', pct: '%', '#': 'number' }
const FILL = new Set(['total', 'sum', 'of', 'the', 'in', 'all', 'for', 'each', 'every'])
const words = (s) => String(s).replaceAll('_', ' ').replace(/([$€£%#])/g, ' $1 ').replace(/[^\p{L}\p{N}$€£%#]+/gu, ' ').trim().toLowerCase().split(' ').flatMap((w) => (Object.hasOwn(SHORT, w) ? SHORT[w] : w.replace(/(?<=[^s])s$/, '')).split(' ')).filter(Boolean)
const own = (s) => words(s).filter((w) => !FILL.has(w)), within = (a, b) => a.length && a.every((w) => b.includes(w)), same = (a, b) => a.length === b.length && within(a, b) && within(b, a)
// The one heading that a name means.
function match(name, heads) {
  const mine = own(name)
  for (const is of [(h) => h === name, (h) => words(h).join(' ') === words(name).join(' '), (h) => same(own(h), mine), (h) => within(mine, own(h)) || (own(h).length > 1 && within(own(h), mine))]) { const hits = heads.filter(is); if (hits.length) return hits.length === 1 ? hits[0] : null }
  return null
}
const NUM = /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i
// The tables of a workbook: the sheet, its headings, and which of them hold numbers.
function tables(file) {
  return require('./defects.cjs').grids(file).flatMap(({ name, rows }) => {
    const list = [...rows].sort((a, b) => a[0] - b[0]).slice(0, 400), at = list.findIndex(([, r], i) => r.size >= 2 && i < 30 && [...r.values()].every((o) => o.v && !o.f && !NUM.test(o.v)) && Math.max(list[i + 1]?.[1].size * 2, list[i + 1]?.[1].size > 3 ? 1e9 : 0) >= r.size)
    if (at < 0) return []
    const end = list.findIndex(([, r], i) => i > at && r.size < list[at][1].size && /^\W*(?:(?:grand|sub|overall)[ -]?)?(?:totals?|sum|summe|gesamt)\b/i.test([...r.values()][0]?.v)), body = list.slice(at + 1, end < 0 ? undefined : end).map(([, r]) => r), heads = [...list[at][1]].map(([c, o]) => {
      const has = body.map((r) => r.get(c)).filter((o) => o?.v || o?.f), count = has.filter((o) => !o.t && (NUM.test(o.v) || o.f)).length
      return { name: o.v, text: !count, number: has.length > 0 && count === has.length, day: count > 0 && /date|\bday\b|\bwhen\b/i.test(o.v) && has.every((o) => NUM.test(o.v) && +o.v > 20000 && +o.v < 80000), kinds: new Set(has.map((o) => o.v.toLowerCase())).size, rows: has.length }
    })
    return body.length > 2 && heads.some((h) => h.number) && new Set(heads.map((h) => h.name)).size === heads.length ? [{ sheet: name, rows: rows.size - at - 1, heads }] : []
  })
}
const QUOTED = /["“”]([^"“”\n]{1,40})["“”]/g, PLACE = String.raw`(?:tabs?|(?:work)?sheets?|pages?)`
// "a tab called Sales by Region with these columns": the name without its quotes. They go in where a letter less tells nothing, so every place in the text stays.
const BARE = new RegExp(`(\\b${PLACE}\\s+(?:called|named|titled))\\s([A-Z0-9][\\p{L}\\p{N} &-]{1,30}?)(?=(?:\\s+(?:with|that|which|showing|where|and|for|containing|listing)\\b|[.,:;!?\\n]|$))(.?)`, 'gu')
const quoted = (ask) => ask.replace(BARE, (all, a, name, next) => `${a}"${name}"${/\s/.test(next) ? '' : next}`)
// The tabs that the request names in quotes, and the new name for the one with the rows: rename it the "Data" tab.
function named(ask) {
  const all = [...quoted(ask).matchAll(QUOTED)].map((m) => ({ name: m[1].trim(), at: m.index, before: ask.slice(Math.max(0, m.index - 70), m.index), after: ask.slice(m.index + m[0].length, m.index + m[0].length + 12) }))
  const first = (list) => list.filter((x, i) => list.findIndex((y) => y.name.toLowerCase() === x.name.toLowerCase()) === i)
  const data = all.find((x) => /\b(?:re-?name|re-?title)\b[^.!?\n]{0,50}$/i.test(x.before))
  const tabs = first(all.filter((x) => x.name.toLowerCase() !== data?.name.toLowerCase() && (new RegExp(`^\\s*${PLACE}\\b`, 'i').test(x.after) || new RegExp(`\\b${PLACE}\\b[^.!?\\n]{0,30}$|\\b(?:title|call|name)d?\\s+(?:it\\s+|them\\s+)?$`, 'i').test(x.before))))
  return { data: data?.name || '', tabs }
}
// "the following column headers: Brand, WTD Sales Quantity, and YTD ST%."
function lists(ask) {
  return [...ask.matchAll(/\b(?:columns?(?:\s+(?:headers?|headings?|names?|titles?))?|headers?|headings?)\b(?:[^.:;,\n]{0,30}[:,]|\s*-)\s*([^\n]{5,1500})/gi)].map((m) => {
    const line = m[1].split(/\.(?=\s|$)|;\s/)[0], items = line.split(/\s*,\s*(?:and\s+)?/i).map((s) => s.trim().replace(/^["“']|["”'.]$/g, '')).filter(Boolean), last = items.at(-1)?.split(/\s+and\s+/i)
    return { at: m.index, items: last?.length === 2 ? [...items.slice(0, -1), ...last] : items }
  }).filter((l) => l.items.length > 1 && l.items.every((i) => i.length <= 60))
}
// "ST% = Sales/Stock On Hand"
const ratios = (ask) => [...ask.matchAll(/([\p{L}%][\p{L}\p{N} %$#-]{0,40}?)\s*=\s*([^=\n/÷;:]{2,60}?)\s*(?:\/|÷|\bdivided by\b)\s*([^=\n/÷;:.,]{2,60}?)(?=[.,;\n)]|$)/giu)].map((m) => ({ is: m[1].split(/\b(?:is|are|as|formula|use|using|where|with|and|for)\s/i).at(-1).trim(), top: m[2].trim(), under: m[3].trim() }))
const MONEY = /[$€£]|\b(?:amount|revenue|price|cost|value)\b/i
// One column of a tab, as fc_tabs.py wants it, or null when it is not plain what it holds. more.notes takes what was decided for the person.
function column(head, heads, all, table, ask, notes) {
  const hit = match(head, table.heads.map((h) => h.name)), it = table.heads.find((h) => h.name === hit)
  if (it && !it.number && !it.day) return `by ${hit}`
  const day = table.heads.filter((h) => h.day), span = /^(month|year)$/i.exec(head.trim())?.[1]
  if (!it && span && day.length === 1) return `by ${span.toLowerCase()} of ${day[0].name}`
  // A store that is a number is still a group: "by store".
  const thing = own(head).filter((w) => !/^(?:number|name|id|code|key)$/.test(w)).join(' ').replace(/[^\p{L}\p{N} ]/gu, '.')
  if (it && !it.day && thing && new RegExp(`\\b(?:by|per|each|every)\\s+(?:the\\s+)?${thing}s?\\b`, 'iu').test(ask.replace(/\s+/g, ' ')) && heads.indexOf(head) < 3) return `by ${hit}`
  if (/^(?:count|number|no\.?|#)(?: of (?:rows|orders|entries|items|lines|sales|transactions))?$|^(?:orders|entries|transactions) count$/i.test(head) && !it) return 'count rows'
  // The ratio comes first: "ST%" is one of its own, also where the table has a column with such a name.
  for (const r of all.sort((a, b) => b.is.length - a.is.length)) {
    const name = heads.find((h) => h === head), end = own(r.is).length ? [...own(r.is).keys()].map((i) => own(r.is).slice(i).join(' ')).find((s) => own(name).join(' ').endsWith(s)) : ''
    if (!end) continue
    const before = own(name).join(' ').slice(0, -end.length).trim(), others = heads.filter((h) => h !== head)
    const find = (part, like) => {
      const need = [...new Set([...before.split(' ').filter(Boolean), ...own(part)])], hits = others.filter((h) => within(need, own(h)) && !/%/.test(h))
      if (hits.length < 2) return hits[0]
      // Sales / Stock: both are pieces, or both are money. A count over a sum of money is no ratio.
      const alike = like && hits.filter((h) => MONEY.test(h) === MONEY.test(like))
      if (alike?.length !== 1) return undefined
      const told = `"${r.is}" is calculated from ${alike[0].replace(/^(?:[WMQY]TD|week to date|month to date|year to date)\s+/i, '')} and not from ${hits.find((h) => h !== alike[0]).replace(/^(?:[WMQY]TD|week to date|month to date|year to date)\s+/i, '')}, because ${r.under} is ${MONEY.test(like) ? 'an amount' : 'a quantity'} too.`
      if (!notes.some((n) => n.startsWith(`"${r.is}"`))) notes.push(told)
      return alike[0]
    }
    const under = find(r.under), top = under && find(r.top, under)
    return top && top !== under ? `${top} / ${under}` : null
  }
  return it?.number && !/%|\b(?:percent\w*|rate|price|average|avg|margin|ratio|unit cost|cost per)\b/i.test(hit) ? `sum ${hit}` : null
}
// The whole step for a request that lists the columns of each tab, or ''.
function step(file, said, as) {
  // A list with a line for each column.
  const ask = said.replace(/:[ \t]*\n((?:[ \t]*(?:[-*\u2022]|\d{1,2}[.)])[ \t]+[^\n]{1,60}(?:\n|$)){2,})/g, (all, list) => `: ${list.trim().split('\n').map((l) => l.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s+/, '').replace(/[.,;]\s*$/, '').trim()).join(', ')}.\n`)
  const { data, tabs } = named(ask), cols = lists(ask), notes = []
  if (!tabs.length || tabs.length > 8 || !cols.length || !/\b(?:totals?|sums?|pivot|summar\w+|compil\w+|aggregat\w+|group(?:ed)?|add up)\b/i.test(ask)) return null
  const has = tables(file)
  for (const table of has) {
    const made = tabs.map((t, i) => { const list = cols.filter((l) => l.at > t.at && l.at < (tabs[i + 1]?.at ?? Infinity)); return list.length === 1 ? [t.name, list[0].items] : null })
    if (made.some((m) => !m) || cols.length !== made.length) return null
    const all = ratios(ask), out = made.map(([name, heads]) => [name, heads.map((h) => [h, column(h, heads, all, table, ask, notes)])])
    if (!out.every(([name, list]) => name.length <= 31 && list.every(([, c]) => c) && list.some(([, c]) => c.startsWith('by ')) && list.some(([, c]) => !c.startsWith('by ')) && new Set(list.map(([h]) => h)).size === list.length)) { notes.length = 0; continue }
    return { code: write(as, out, data && data !== table.sheet ? { [table.sheet]: data } : null), tabs: out.map(([n]) => n), data, notes }
  }
  return null
}
const q = JSON.stringify
function write(as, tabs, rename, out) {
  return `from fc_tabs import tabs\ntabs(${q(String(as).replaceAll('\\', '/'))}, {\n${tabs.map(([name, list]) => `    ${q(name)}: {${list.map(([h, c]) => `${q(h)}: ${q(c)}`).join(', ')}},`).join('\n')}\n}${rename ? `, rename=${q(rename).replaceAll('":"', '": "')}` : ''}${out ? `, out=${q(out)}` : ''})`
}
// "Add a sheet with the total amount per region": one tab, and the words of the request name its columns. Gives the line for the model, which may change it.
const WANTS = new RegExp(String.raw`\b(?:add|create|insert|make|build|put|give|need|want|have|show)\b[^.!?\n]{0,80}\b(?:new|another|extra|additional|separate|second|summary|(?:an?|one)(?:\s+\w+)?)\s+${PLACE}\b|\bpivot\b|\b${PLACE}\s+(?:called|named)\b`, 'i')
const PER = /\b(totals?|sums?|averages?|avg|mean|counts?|number of|how many|how much|pivot|summar\w+|sales|revenue|amounts?|costs?|spen[dt]\w*)\b([^.!?;\n]{0,90}?)\b(?:by|per|for each|for every|of each|of every|each|every)\s+(?:the\s+|single\s+)?([^.!?;\n]{2,60})/giu
function likely(file, ask, as) {
  if (ask.length > 1500 || !WANTS.test(ask)) return ''
  for (const table of tables(file)) for (const m of ask.matchAll(PER)) {
    const groups = [], heads = table.heads.map((h) => h.name)
    for (const piece of m[3].split(/\s*,\s*|\s+(?:and|per|by|for each|&)\s+/i).slice(0, 3)) {
      const said = piece.trim().split(/\s+/), day = table.heads.filter((h) => h.day)
      if (/^(?:month|year)$/i.test(said[0]) && !match(said[0], heads) && day.length === 1) { groups.push([said[0][0].toUpperCase() + said[0].slice(1).toLowerCase(), `by ${said[0].toLowerCase()} of ${day[0].name}`]); continue }
      const hit = [3, 2, 1].map((n) => said.length >= n && match(said.slice(0, n).join(' '), heads)).find(Boolean), it = table.heads.find((h) => h.name === hit)
      if (!it || (!it.text && it.kinds * 2 > it.rows && it.rows > 4)) break
      groups.push([hit, `by ${hit}`])
    }
    if (!groups.length) continue
    const mean = /^(?:averages?|avg|mean)$/i.test(m[1]), sums = table.heads.filter((h) => h.number && !h.day && !groups.some(([g]) => g === h.name) && !(mean ? /\b(?:id|no|number|code|sku|zip|phone|year|month)\b|#/i : /%|\b(?:percent\w*|rate|price|unit|average|avg|margin|ratio|year|month|id|no|number|code|sku|zip|phone)\b|#/i).test(h.name)), part = words(`${m[1]} ${m[2]}`)
    const count = /^(?:counts?|number of|how many)$/i.test(m[1]), asked = sums.filter((h) => own(h.name).some((w) => w.length > 2 && part.includes(w)))
    const all = asked.filter((h) => within(own(h.name), part)), best = all.filter((h) => !all.some((b) => own(b.name).length > own(h.name).length && within(own(h.name), own(b.name)) && part.filter((w) => w === own(h.name)[0]).length < 2)), cols = (best.length ? best : asked.length ? asked : sums).slice(0, 8)
    if (!count && !cols.length) continue
    const list = [...groups, ...(count ? [['Count', 'count rows']] : cols.map((h) => [mean ? `Average ${h.name}` : `Total ${h.name}`.replace(/^Total (?=total)/i, ''), `${mean ? 'average' : 'sum'} ${h.name}`]))], { data, tabs } = named(ask)
    return write(as, [[tabs.length === 1 && tabs[0].name.length < 32 ? tabs[0].name : `By ${groups.map(([g]) => g).join(' and ')}`.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31), list]], data && data !== table.sheet ? { [table.sheet]: data } : null)
  }
  return ''
}
const HOW = 'Each column says what it holds: "by X" gives one row for each X ("by month of X" for dates), then "sum X", "average X", "count X", "count rows", or a calculation with other columns of the tab such as "Sales / Stock". The formulas stay live, and a grand total comes below.'
const ASKED = /\b(?:ask me|before you|first tell|show me first|let me know)\b/i
// What a step about attached workbooks gets to know: { note, page }, or null. books: as attached-book.cjs gives them, file: where the app keeps the first one.
function first(ask, books, file) {
  try {
    if (books?.length !== 1 || !file || !/\.xls[xm]$/i.test(file) || require('node:fs').statSync(file).size > 4e6) return null
    const { name, opens } = books[0], as = opens || name, done = step(file, ask, as), near = done ? '' : likely(file, ask, as)
    // In the project lies another file of that name. It is left alone.
    const code = (opens && opens !== name ? (c) => c && c.replace(/\)$/, `, out=${q(name.replace(/(\.\w+)$/, ' updated$1'))})`) : (c) => c)(done?.code || near)
    if (!code) return null
    if (!done) return { note: `For a tab with one row per group and its totals there is a ready step in run_python. For this request it is likely this, so look first whether these are the sheet and the columns that are meant:\n${code}\n${HOW}` }
    const tabs = done.tabs.map((t) => `"${t}"`).join(' and ')
    return {
      note: `One step in run_python makes ${tabs} just as the request lists them${done.data ? `, and renames the sheet with the rows to "${done.data}"` : ''}:\n${code}\n${HOW} When it says Saved, these tabs are done. Do not write them again with a script of your own. Do what else the request asks for in the saved file, and then answer.${done.notes.length ? ` Tell the person: ${done.notes.join(' ')}` : ''}`,
      page: ASKED.test(ask) ? undefined : { tool: 'run_python', input: { code } },
    }
  } catch { return null }
}
module.exports = { first, likely, step, write, match, tables, named, lists, ratios, words }
