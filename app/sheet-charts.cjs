'use strict'
// "Add a chart to it": the tool that builds a workbook could not draw one, so a small model sent the same rows again and again, and in the end said
// that the chart was there. A call may name its chart in any way, and a request that wants one gets one also when the call forgets it.
const WORD = String.raw`(?:charts?|graphs?|diagramm?e?s?|plots?)`
// "Chart of accounts", "org chart", "chore chart" and "chart.js" are something else.
const REAL = new RegExp(String.raw`(?<![\p{L}.])(?<!(?:flow|org|organi[sz]ation(?:al)?|gantt|seating|chore|reward|sticker|size|sizing|natal|birth|medical|patient|eye|knowledge|call|dependency|social|scene|flip|music|pop|er|class|sequence|network|architecture|wiring|circuit)[ -])${WORD}(?![\p{L}]|\.\w| of accounts?\b| paper\b| topping\b)|(?<!\p{L})(?:kreis|torten|balken|säulen|linien)diagramm`, 'iu')
const NOT = new RegExp(String.raw`(?<!\p{L})(?:no|without|skip|omit|not|never|don['’]?t|remove|delete|drop|leave out|instead of|ohne|kein\p{L}*)(?!\p{L})[^.,;:!?\n]{0,30}?(?<!\p{L})${WORD}`, 'iu')
// A question about charts wants no chart, and a picture, a page or a deck gets its chart in another way.
const ASKS = /^\s*(?:what|which|why|how (?:many|do|does|can|is|are)|does|is|are|did|do|explain|tell me)\b/i
const ELSE = /\b(?:png|jpe?g|svg|gif|images?|pictures?|screenshots?|html|web ?(?:page|site|app)s?|landing page|power ?point|pptx?|slides?|decks?|presentations?|word|docx?|pdf|matplotlib|plotly|d3|react|canvas|artifact|memo|proposal|essay|article|blog)\b/gi
const BOOK = /\b(?:excel|xlsx|spread ?sheets?|spreedsheets?|work ?books?|sheets?|tabs?|budgets?|trackers?|tables?)\b/gi
// Whether the workbook itself is to hold a chart: '' or the kinds that are named, such as "pie bar".
function wish(ask) {
  const own = String(ask || ''), parts = own.split(/(?<=[.!?;])\s+|\n+/).filter((s) => REAL.test(s) && !NOT.test(s) && !(ASKS.test(s) && /\?\s*$/.test(s)))
  const last = parts.at(-1)
  if (!last) return ''
  // "A spreadsheet with the numbers and a slide with a chart": the file named last before the chart decides, or the one it goes "into".
  const m = REAL.exec(last), before = last.slice(0, m.index), into = /^\S*(?:\s+\S+){0,6}?\s+(?:in|into|on|as|inside|within)\s+(?:(?:the|a|an|my|this|that|one|same)\s+)*(.{0,40})/i.exec(last.slice(m.index))?.[1] || ''
  const end = (re, s) => [...s.matchAll(re)].at(-1)?.index ?? -1, start = (re, s) => { const i = s.search(re); return i < 0 ? 99 : i }
  if (start(ELSE, into) < start(BOOK, into) || (start(BOOK, into) === 99 && end(ELSE, before) > end(BOOK, before))) return ''
  const kinds = [...new Set([...last.matchAll(/(?<!\p{L})(pie|donut|doughnut|bar|column|line|kreis|torten|balken|säulen|linien)[ -]?(?=(?:,? ?(?:and|or|&) (?:an? )?\w+[ -])?(?:charts?|graphs?|diagramm?e?s?|plots?))/giu)].map((x) => kind(x[1])))]
  return kinds.join(' ') || 'any'
}
const kind = (s) => (/pie|donut|doughnut|kreis|torte/i.test(s || '') ? 'pie' : /line|linie|trend|area|scatter/i.test(s || '') ? 'line' : /bar|col|balken|säule|histogram|stack/i.test(s || '') ? 'bar' : '')
const plain = (o) => o && typeof o === 'object' && !Array.isArray(o)
const pick = (o, re) => Object.entries(o).find(([k, v]) => re.test(k) && v !== null && v !== '' && v !== undefined)?.[1]
// One chart of a call in one form. Whatever is not understood is left out, and the table is found by itself then.
function one(c, sheet) {
  if (c === true) return { ...(sheet && { sheet }) }
  if (typeof c === 'string') return c.trim() && !/^(?:none|no|false)$/i.test(c.trim()) ? { ...(sheet && { sheet }), ...(kind(c) && { type: kind(c) }) } : null
  if (!plain(c)) return null
  const said = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? v : plain(v) ? said(pick(v, /^(?:values|ref|range|data|column|col|name|header|field)$/i)) : undefined)
  const labels = said(pick(c, /^(?:labels?|categor(?:y|ies)|cats?|x|x_?(?:axis|col\w*|field|values)|(?:label|category|name)s?_?(?:col\w*|range|ref|field)?|names?_?(?:col\w*|range))$/i))
  const raw = pick(c, /^(?:values?|series|y|y_?(?:axis|col\w*|field|values)|(?:value|data|amount)s?_?(?:col\w*|range|ref|field|columns)?|columns|dataset|range)$/i)
  const values = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(said).filter((v) => typeof v === 'string' && v)
  const on = said(pick(c, /^(?:sheet|sheet_?name|source_?sheet|data_?sheet|worksheet)$/i)) || (/^'?([^'!=]+)'?!/.exec([labels, ...values].find((v) => /!/.test(v || '')) || '')?.[1]) || sheet
  const at = said(pick(c, /^(?:at|anchor|position|location|cell|place|placement)$/i)), title = said(pick(c, /^(?:title|name|heading|caption)$/i)), type = kind(said(pick(c, /^(?:type|kind|chart_?type|style)$/i)))
  return { ...(on && { sheet: String(on) }), ...(type && { type }), ...(typeof labels === 'string' && { labels }), ...(values.length && { values }), ...(title && { title: String(title).slice(0, 90) }), ...(/^[A-Z]{1,2}\d{1,4}$/i.test(at || '') && { at }) }
}
const NAME = /^(?:charts?|graphs?|diagrams?|plots?|visuali[sz]ations?|visuals?)$/i, many = (v) => (Array.isArray(v) ? v : [v])
// Takes the charts out of a call. payload.charts holds them afterwards, or what the request wants when the call names none.
function take(payload, ask, had = 0) {
  const all = []
  for (const s of Array.isArray(payload.sheets) ? payload.sheets : []) if (plain(s)) for (const k of Object.keys(s)) if (NAME.test(k)) { all.push(...many(s[k]).map((c) => one(c, s.name))); delete s[k] }
  for (const k of Object.keys(payload)) if (NAME.test(k)) { all.push(...many(payload[k]).map((c) => one(c, ''))); delete payload[k] }
  const list = all.filter(Boolean), want = wish(ask)
  if (!list.length && want) list.push(...(want === 'any' ? [{}] : want.split(' ').map((type) => ({ type }))))
  // The file is written anew, and the chart that stood in it would be gone.
  if (!list.length && had && !NOT.test(ask || '')) list.push({})
  if (list.length === 1 && !list[0].type && /^\w+$/.test(want) && want !== 'any') list[0].type = want
  if (list.length) payload.charts = list.slice(0, 6)
}
// A finished workbook without the chart that the request wants. Without two amounts, or a column for them, there is nothing to draw.
const AMOUNT = /\b(?:amounts?|budget\w*|plan(?:ned)?|actuals?|spent|costs?|prices?|values?|totals?|sales|revenue|income|expenses?|hours|counts?|quantity|qty|units|weight|score|betrag|kosten|umsatz)\b/i
const drawable = (sheets) => sheets.some(({ rows }) => { const all = [...rows.values()].flatMap((r) => [...r.values()]); return rows.size > 2 && (all.filter((o) => o.f || (o.v !== '' && !Number.isNaN(Number(o.v)))).length > 1 || all.some((o) => AMOUNT.test(o.v))) })
const missing = (file, ask, charts, sheets) => (!charts && wish(ask) && drawable(sheets) ? `holds no chart, although the request asks for one. Add it with run_python: from fc_chart import add; add("${require('node:path').basename(file)}"${/^(?:pie|line|bar)$/.test(wish(ask)) ? `, type="${wish(ask)}"` : ''}). It finds the table by itself, and sheet="Name", labels="Category", values=["Amount"] point it at another one` : '')
// "Include photos or charts to show your work", "a Word report with a bar chart": a chart that belongs into a document or a deck. "Make a bar chart and
// a short PDF" wants two things, "the chart in sales.xlsx" is there already, "a table or a chart" can be had without one, and "a guide on how to read
// a chart" only speaks about charts.
const INTO = new RegExp(String.raw`(?<!\p{L})(?:includ(?:e|es|ing)|add|insert|embed|contain(?:s|ing)?|shows?|featuring|has|have|needs?|(?<!(?:work\p{L}*|deal\p{L}*|help|struggl\p{L}*|play\p{L}*) )with)\s+(?:(?!(?:of|about|from|on|how|to|that|which|your|no|in|for|as|tables?(?! (?:and|plus)|,)|the|this|these|those|my|our|attached|existing|reading)(?!\p{L}))[\p{L}\d'’-]+,?\s+){0,6}?(?:charts?|graphs?|plots?)(?!\p{L})(?! or (?:an? )?(?:\p{L}+ )?tables?\b)(?!(?: \S+){0,3}? (?:in|into|to|on|inside) (?:\S+ ){0,3}?(?:work ?book|spread ?sheets?|sheet|excel|dashboard|tab)\b)`, 'iu')
const paper = (ask) => require('./long-brief.cjs').asked(ask).split(/(?<=[.!?;])\s+|\n+/).some((s) => {
  const m = INTO.exec(s)
  return !!m && REAL.test(s.slice(0, m.index + m[0].length + 15)) && !NOT.test(s) && !/\b(?:png|svg|jpe?g)\b/i.test(s) && !(ASKS.test(s) && /\?\s*$/.test(s)) && !/\bhow (?:to|do|does|can|you|i)\b[^.;:]*$/i.test(s.slice(0, m.index))
})
module.exports = { REAL, wish, one, take, missing, paper }
