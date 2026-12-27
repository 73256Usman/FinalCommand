'use strict'
// "24 muffins at 2.50, 18 brownies at 3, 30 cookies at 1.20, costs 38": numbers that the person typed have to be in
// the table made from them. When a good part of them is nowhere in it, rows were left out.
// "For 4 people", "5 categories" and "font size 11" say how the table is made and are not in it.
const NUMBER = /(?<![\p{L}\d.,:/_-])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\p{L}\d:/_-])|(?<!\bsize )(?<![\p{L}\d.,:/_-])\d+(?:[.,]\d{1,4})?(?![\p{L}\d:/_-]|[.,]\d|\s+(?:people|persons?|adults?|kids?|children|(?:room|flat|house) ?mates?|friends|siblings|(?:family )?members|tabs|days?|weeks?|months?|years?|columns?|rows?|categor(?:y|ies)|sheets?|pages?)\b)/gu
const value = (s) => Number(/^\d{1,3}(?:,\d{3})+/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'))
// "Change it from 480000 to 525000": the old value is gone on purpose.
const OLD = /\b(?:(?:from|replac(?:e|ing)|chang(?:e|ing)|instead of|rather than|previously|formerly)\s+[$€£]?\d[\d.,]*%?(?=\s+(?:to|with|by|into)\b|\s*(?:->|→))|(?:instead of|rather than|previously|formerly)\s+[$€£]?\d[\d.,]*\d%?)/gi
const typedIn = (ask) => [...String(ask || '').slice(0, 4000).replace(OLD, ' ').matchAll(NUMBER)]
function missing(sheets, ask) {
  const typed = [...new Map(typedIn(ask).map((m) => [value(m[0]), m[0]])).entries()].filter(([n]) => !(n >= 1900 && n < 2100))
  if (typed.length < 4) return ''
  const there = new Set(sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].flatMap((o) => (`${o.v} ${o.x || ''}`.match(/\d+(?:\.\d+)?/g) || []).map(Number)))))
  const gone = typed.filter(([n]) => !there.has(n) && !there.has(+(n / 100).toFixed(6)))
  return gone.length >= 2 && gone.length * 3 >= typed.length ? `has these numbers of the request nowhere in it: ${gone.slice(0, 12).map(([, s]) => s).join(', ')}. The rows they belong to are missing. Make the file again with all of them` : ''
}
// Anna, Ben, Cleo and Dan: three of them are in the table and one is not.
function person(sheets, ask) {
  const named = [...new Set([...String(ask || '').slice(0, 4000).matchAll(/(?:[:,;]|\band\b|\n)\s+(\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)(?=\s)/gu)].map((m) => m[1]))], all = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].map((o) => ` ${o.v} `.toLowerCase())))
  const gone = named.filter((n) => !all.some((v) => v.includes(n.toLowerCase())))
  return gone.length && named.length - gone.length >= 2 && gone.length <= named.length / 2 ? `leaves out ${gone.slice(0, 6).join(', ')} from the request, although the others are in it. Add the missing row${gone.length > 1 ? 's' : ''}, and let the totals count them` : ''
}
// One number alone may be left out on purpose, so this is only a hint.
function hint(sheets, ask) {
  const typed = typedIn(ask).map((m) => [value(m[0]), m[0]]).filter(([n]) => !(n >= 1900 && n < 2100))
  if (typed.length < 4 || missing(sheets, ask)) return ''
  const cells = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].flatMap((o) => (`${o.v} ${o.x || ''}`.match(/\d+(?:\.\d+)?/g) || []).map(Number))))
  const gone = [...new Map(typed).entries()].filter(([n]) => !cells.includes(n) && !cells.includes(+(n / 100).toFixed(6)))
  return gone.length ? `${gone.map(([, s]) => s).join(' and ')} from the request ${gone.length > 1 ? 'are' : 'is'} nowhere in this file. If the request wants something worked out with ${gone.length > 1 ? 'them' : 'it'}, such as what is left, put that into the file too, with a label.` : ''
}
// "Add an expense on 2026-07-25 for the car insurance (165)": the day of a new row has to stand in the file too. A table without a column for it lost it silently.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const DAY = new RegExp(`(?<![\\d/.-])(?:(\\d{4})-(\\d\\d?)-(\\d\\d?)|(\\d\\d?)/(\\d\\d?)/(\\d{4})|(\\d\\d?)\\.(\\d\\d?)\\.(\\d{4})|${MONTH} (\\d\\d?)(?:st|nd|rd|th)?,? (\\d{4})|(\\d\\d?)(?:st|nd|rd|th)?[ -]${MONTH},?[ -](\\d{4}))(?![\\d/-]|\\.\\d)`, 'gi')
// Every way to read the day: 07/08/2026 is one of two.
function days(text) {
  return [...String(text).matchAll(DAY)].map((m) => {
    const n = (i) => Number(m[i]), of = (s) => MONTHS.indexOf(s.toLowerCase()) + 1
    const all = m[1] ? [[n(1), n(2), n(3)]] : m[4] ? [[n(6), n(4), n(5)], [n(6), n(5), n(4)]] : m[7] ? [[n(9), n(8), n(7)]] : m[10] ? [[n(12), of(m[10]), n(11)]] : [[n(15), of(m[14]), n(13)]]
    return { said: m[0], at: m.index, all: all.filter(([, mo, d]) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31).map((d) => Date.UTC(d[0], d[1] - 1, d[2]) / 864e5) }
  }).filter((d) => d.all.length)
}
const ENTRY = /\b(?:add(?:ing)?|insert|append|enter|log|record|put|include)\b[^.!?\n]{0,60}?\b(?:rows?|entry|entries|expenses?|payments?|transactions?|lines?|items?|purchases?|sales?|costs?|income|visits?|hours|shifts?|tasks?|events?|appointments?|orders?|invoices?|deposits?|bills?)\b/i
// "until 2026-07-25" and "between the 1st and the 25th" choose rows, and name none.
const LIMIT = /\b(?:by|until|till|before|after|since|as of|between|through|to|and|than|from|bis|vor|nach|seit)(?: the)?\s*$/i
// The lines that put the day into its row. Told only that it is missing, a small model changed other cells and then said that it was done.
// "Expense" in the column Type fits every row.
const KIND_OF = /^\W*(?:expenses?|incomes?|payments?|transactions?|items?|costs?|sales?|purchases?|orders?|invoices?|deposits?|bills?|entry|entries|tasks?|events?|visits?|date|row|total)\W*$/i
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
function ready(sheets, line, day, file) {
  if (!/\.xlsx$/i.test(file) || day.all.length !== 1) return ''
  const said = ` ${line.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ')} `, sums = (line.match(NUMBER) || []).map(value), hits = []
  for (const { name, rows } of sheets) {
    const top = [...rows].find(([, r]) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length >= 2)?.[0]
    if (top) for (const [r, row] of rows) if (r > top) {
      const cells = [...row.values()].filter((o) => !o.f), words = cells.filter((o) => /\p{L}{3}/u.test(o.v) && !KIND_OF.test(o.v) && said.includes(` ${o.v.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').trim()} `)).reduce((n, o) => n + o.v.length, 0)
      if (words) hits.push({ name, rows, top, r, points: words + (cells.some((o) => o.v !== '' && sums.includes(Number(o.v))) ? 100 : 0) })
    }
  }
  const best = Math.max(0, ...hits.map((h) => h.points)), [row, more] = hits.filter((h) => h.points === best)
  if (!row || more) return ''
  const heads = [...row.rows.get(row.top)].filter(([, o]) => o.v), last = Math.max(...heads.map(([c]) => c)), own = heads.find(([, o]) => /^\W*(?:date|day|datum|tag|fecha|data)\W*$/i.test(o.v))?.[0], at = letter(own || last + 1), d = new Date(day.all[0] * 864e5)
  // A column of days that holds something in this row was filled in another way.
  if (own ? row.rows.get(row.r).has(own) : [...row.rows.values()].some((r) => r.has(last + 1))) return ''
  return `. These lines do it with run_python: import openpyxl, datetime, copy; wb = openpyxl.load_workbook(${JSON.stringify(file)}); ws = wb[${JSON.stringify(row.name)}]; ${own ? '' : `ws["${at}${row.top}"] = "Date"; ws["${at}${row.top}"]._style = copy.copy(ws["${letter(last)}${row.top}"]._style); ws.column_dimensions["${at}"].width = 13; `}ws["${at}${row.r}"] = datetime.date(${d.getUTCFullYear()}, ${d.getUTCMonth() + 1}, ${d.getUTCDate()}); ws["${at}${row.r}"].number_format = "yyyy-mm-dd"; wb.save(${JSON.stringify(file)})`
}
function dated(sheets, ask, file = '') {
  const gone = [], help = []
  let cells
  for (const line of String(ask || '').slice(0, 4000).split(/\n|(?<=[a-z)][.!?])\s+/)) {
    const other = [...line.matchAll(/[\w-]+\.(?:xlsx|xlsm|csv|tsv|docx|pdf|md)\b/gi)].map((m) => m[0].toLowerCase())
    if (!ENTRY.test(line) || (other.length && file && !other.includes(file.toLowerCase()))) continue
    for (const d of days(line)) {
      if (LIMIT.test(line.slice(0, d.at))) continue
      // A workbook holds a day as the number of days since 1899-12-30.
      cells ||= sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].flatMap((o) => { const m = /DATE\((\d{4}),(\d\d?),(\d\d?)\)/i.exec(o.x || ''); return [...days(o.v).flatMap((x) => x.all), /^\d{5}(?:\.\d+)?$/.test(o.v) ? Math.floor(o.v) - 25569 : NaN, m ? Date.UTC(m[1], m[2] - 1, m[3]) / 864e5 : NaN] })))
      if (!d.all.some((x) => cells.includes(x))) gone.push(d.said), help.push(ready(sheets, line, d, file))
    }
  }
  return gone.length ? `holds ${[...new Set(gone)].slice(0, 4).join(' and ')} nowhere, although the request gives ${gone.length > 1 ? 'these days' : 'this day'} for a row to add. Put it into that row as a real date (datetime.date, number_format "yyyy-mm-dd"). If the table has no column for it, add the column Date behind the last one and leave it empty in the rows without a day${gone.length === 1 ? help[0] : ''}` : ''
}
// "Update slide 3 with the unit economics (4.2-year payback)": a value that a change is about has to stand in the document afterwards.
const CHANGE = /\b(?:updat\w*|add(?:ing)?|insert\w*|put|includ(?:e|ing)|mention\w*|chang\w*|set|replac\w*|correct\w*|state|write|show)\b/i
// "$18,500", "35%" and "4.2": a bare whole number may be a place, a count or a size.
const FIGURE = /(?<![\p{L}\d.,:/_-])(?:[$€£]\s?\d[\d.,]*\d|[$€£]\s?\d|\d[\d.,]*\s?(?:[€£%]|percent\b|euros?\b|eur\b|dollars?\b|usd\b|pounds?\b|gbp\b)|\d+\.\d{1,3}(?![\d.]))/giu
// Said about the look, about a share to work out, or about a value that goes.
const NO_FACT = /\b(?:by|to scale|scale\w*(?: to)?|zoom|opacity|transparen\w*|spacing|margins?|padding|font|size|height|width|indent|version|python|figure|section|chapter|table|below|under|over|above|remov\w*|delet\w*|without)\W{0,2}(?:\w+ )?(?:of |to |at |about |around )?$/i
const LOOK = /^\s*(?:pt|px|cm|mm|em|inch\w*|in\b|"|x\b|times|bigger|smaller|larger|wider|narrower|taller|darker|lighter|transparen\w*|opacity|line|spacing|of (?:the|its) (?:page|slide|width|height|size|space))/i
const number = (s) => { const d = s.replace(/[^\d.,]/g, '').replace(/[.,]$/, ''); return /^\d{1,3}(?:[.,]\d{3})+$/.test(d) ? Number(d.replace(/[.,]/g, '')) : Number(/,\d{1,2}$/.test(d) ? d.replace(/\./g, '').replace(',', '.') : d.replace(/,/g, '')) }
const SLIDES = /\b(?:slides?|deck|presentation|pptx?|folien?)\b/i, SHEETS = /\b(?:spread ?sheets?|excel|work ?books?|xlsx|csv|sheets?|cells?|columns?)\b/i, PAPERS = /\b(?:docx?|word|letter|resume|cv|report|contract|offer|pdf)\b/i
function unsaid(text, ask, file = '') {
  const gone = [], deck = /\.pptx$/i.test(file)
  let there
  for (const said of String(ask || '').slice(0, 4000).split(/\n|(?<=[a-z)\d%][.!?])\s+/)) {
    const other = [...said.matchAll(/[\w-]+\.(?:xlsx|xlsm|csv|tsv|docx|pptx|pdf|md|html?)\b/gi)].map((m) => m[0].toLowerCase()), line = said.replace(OLD, ' ')
    if (!CHANGE.test(said) || (file && (other.length ? !other.includes(file.toLowerCase()) : SHEETS.test(said) || (deck ? PAPERS : SLIDES).test(said)))) continue
    for (const m of line.matchAll(FIGURE)) {
      if (NO_FACT.test(line.slice(0, m.index)) || LOOK.test(line.slice(m.index + m[0].length))) continue
      there ||= new Set((text.match(/\d+(?:[.,]\d+)*/g) || []).map(number))
      const n = number(m[0])
      // 18,500 may stand there as 18.5k, and 1.2 million as 1,200,000.
      if (n && ![1, 1e3, 1e6].some((k) => there.has(n * k) || there.has(+(n / k).toFixed(6)))) gone.push(line.slice(m.index).match(/^\S+(?:[ -][\p{L}-]+){0,2}/u)[0].replace(/(?: (?:to|of|in|on|for|and|as|with|at|from|into|the|a|an))+$/i, '').replace(/[).,;:]+$/, ''))
    }
  }
  return gone.length ? `says ${[...new Set(gone)].slice(0, 4).map((s) => `"${s}"`).join(' and ')} nowhere, although the request gives ${gone.length > 1 ? 'these values' : 'this value'} for the change, so the change is not in the file. Put it in with the tool edit: old_string is a line of the file as read shows it, new_string that line with the new words` : ''
}
const amounts = (ask) => typedIn(ask).map((m) => value(m[0])).filter((n) => !(n >= 1900 && n < 2100))
// "Compare these three rentals on cap rate and annual net income": a sheet with the prices and the rents alone compares nothing yet.
const PLACE = /\b(?:pages?|sheets?|spread ?sheets?|slides?|tabs?|tables?|sides?|files?|screens?|charts?|graphs?|paper|excel|word|web|site|desktop|computer|basis|budget|(?:mon|tues|wednes|thurs|fri|satur|sun)day|^time$|board|map|github|amazon|own|other|same|one|two|three|each|every|all|this|that|these|those|top|average|request|demand|scale|it|them|which|what|how)\b/i
function against(sheets, ask) {
  const said = /\bcompar(?:e|es|ing|ison)\b[^.!?;\n]{0,120}?\b(?:on|in terms of|based on|regarding|with respect to) ([^.!?;:\n(]{3,160})/i.exec(String(ask || '').slice(0, 4000))?.[1]
  if (!said) return ''
  const list = said.split(/\b(?:and|then|to|so|for|in|into|from|as|using|with|by)\b(?=\s+(?:then\s+)?(?:build|make|create|give|put|write|export|show|tell|send|save|add|draw|recommend|pick|rank|let|i|we|a|an|the|me|my|our|excel|which|what)\b)/i)[0].split(/\s*(?:,|&|\/|\band\b|\bor\b)\s*/i).map((s) => s.trim().replace(/^(?:the|their|its|both)\s+/i, '')).filter(Boolean)
  if (!list.length || list.some((s) => !/^[\p{L}][\p{L}' -]*$/u.test(s) || s.split(/\s+/).length > 4 || PLACE.test(s))) return ''
  const text = sheets.flatMap((s) => [s.name, ...[...s.rows.values()].flatMap((r) => [...r.values()].map((o) => o.v))]).join(' ').toLowerCase().replace(/_/g, ' '), gone = list.filter((s) => !s.toLowerCase().split(/[\s-]+/).filter((w) => w.length > 2).some((w) => text.includes(w.replace(/(?:ies|es|s|y)$/, ''))))
  return gone.length ? `has nothing about ${gone.join(' and ')}, although the request wants the comparison on ${gone.length > 1 ? 'them' : 'it'}. Add a column for ${gone.length > 1 ? 'each of them' : 'it'}, with a formula from the numbers that are there, in every row` : ''
}
module.exports = { against, missing, person, hint, dated, amounts, unsaid }
