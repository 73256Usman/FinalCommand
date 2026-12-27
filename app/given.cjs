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
const amounts = (ask) => typedIn(ask).map((m) => value(m[0])).filter((n) => !(n >= 1900 && n < 2100))
module.exports = { missing, person, hint, amounts }
