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
function dated(sheets, ask, file = '') {
  const gone = []
  let cells
  for (const line of String(ask || '').slice(0, 4000).split(/\n|(?<=[a-z)][.!?])\s+/)) {
    const other = [...line.matchAll(/[\w-]+\.(?:xlsx|xlsm|csv|tsv|docx|pdf|md)\b/gi)].map((m) => m[0].toLowerCase())
    if (!ENTRY.test(line) || (other.length && file && !other.includes(file.toLowerCase()))) continue
    for (const d of days(line)) {
      if (LIMIT.test(line.slice(0, d.at))) continue
      // A workbook holds a day as the number of days since 1899-12-30.
      cells ||= sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].flatMap((o) => { const m = /DATE\((\d{4}),(\d\d?),(\d\d?)\)/i.exec(o.x || ''); return [...days(o.v).flatMap((x) => x.all), /^\d{5}(?:\.\d+)?$/.test(o.v) ? Math.floor(o.v) - 25569 : NaN, m ? Date.UTC(m[1], m[2] - 1, m[3]) / 864e5 : NaN] })))
      if (!d.all.some((x) => cells.includes(x))) gone.push(d.said)
    }
  }
  return gone.length ? `holds ${[...new Set(gone)].slice(0, 4).join(' and ')} nowhere, although the request gives ${gone.length > 1 ? 'these days' : 'this day'} for a row to add. Put it into that row as a real date (datetime.date, number_format "yyyy-mm-dd"). If the table has no column for it, add the column Date behind the last one and leave it empty in the rows without a day` : ''
}
const amounts = (ask) => typedIn(ask).map((m) => value(m[0])).filter((n) => !(n >= 1900 && n < 2100))
module.exports = { missing, person, hint, dated, amounts }
