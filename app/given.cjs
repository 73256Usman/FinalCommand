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
// The first word of a sentence has a capital letter too: "Everything is in my folder.", "Note: Use the second sheet."
const COMMON = /^(?:An?|The|Th(?:is|at|ese|ose|ere|ey|en)|Here|Its?|He|She|We|You|My|Our|Your|His|Her|Their|(?:Every|Some|Any|No)(?:thing|one|body)?|Each|All|Both|Many|Most|More|Others?|None|Not|Only|Also|And|Or|But|So|If|When|While|Once|Since|Because|As|At|By|For|From|In|On|To|With|Without|After|Before|Until|Per|Next|First|Second|Third|Last|Finally|Now|Please|Thanks?|Hi|Hello|Dear|Notes?|What|Which|Who|Where|Why|How|Do|Does|Is|Are|Was|Were|Can|Could|Should|Would|Must|Let|Make|Create|Build|Write|Read|Add|Put|Use|Give|Show|Tell|List|Keep|Leave|Save|Include|Exclude|Replace|Remove|Delete|Change|Update|Fix|Set|Sort|Check|Verify|Review|Compare|Calculate|Count|Find|Explain|Record|Enter|Log|Insert|Fill|Open|Copy|Move|Rename|Turn|Take|Start|Merge|Combine|Split|Group|Clean|Convert|Collect|Extract|Format|Highlight|Identify|Determine|Reconcile|Ensure|Follow|Prepare|Produce|Provide|Generate|Return|Organi[sz]e|Analy[sz]e|Summari[sz]e|Summary|Totals?|Der|Die|Das|Eine?|Alles?|Jede[rs]?|Nichts|Ich|Wir|Sie|Es|Und|Oder|Aber|Wenn|Bitte|Danke|Mit|Ohne)$/
// Anna, Ben, Cleo and Dan: three of them are in the table and one is not. A new line begins with a name only where a number belongs to it, as in "Anna paid 45",
// and behind a colon also where the next name follows: "our club: Anna, who pays in May, and Ben".
const LINE = /^\n|^:\s*\n|\n\s*\n/, COUNTS = /^(?:\s+\p{Lu}\p{Ll}+)?(?:\s+\p{Ll}+){0,2}\s+[$€£]?\d/u, FOLLOWS = /^(?:[^.!?\n]|\.\d)*?(?:[,;]|\b(?:and|und)\b)\s+\p{Lu}/u
const opens = (front, rest) => COUNTS.test(rest) || (!LINE.test(front) && (front[0] !== ':' || FOLLOWS.test(rest)))
function person(sheets, ask) {
  const named = [...new Set([...String(ask || '').slice(0, 4000).matchAll(/((?:[:,;]|\band\b|\n)\s+)(\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)(?=(\s[^\n]*))/gu)].filter(([, front, name, rest]) => !COMMON.test(name) && opens(front, rest)).map((m) => m[2]))], all = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()].map((o) => ` ${o.v} `.toLowerCase())))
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
// "Update slide 3 in place with unit economics (4.2-year payback)": the edit that does it, with a line that really stands on that slide. A small model sent the
// same long text as the old and the new one three times and was stopped. slides: the lines of each one, in their order.
function onSlide(slides, ask, name) {
  for (const said of String(ask || '').slice(0, 4000).split(/\n|(?<=[a-z)\d%][.!?])\s+/)) {
    const n = CHANGE.test(said) && /\bslide (?:no\.? ?|number |#)?(\d{1,3})\b/i.exec(said), what = n && /\b(?:with|to (?:say|show|include|mention|have|hold)|by adding|: ?)\s*(?!the\b[^,.]*\binstead\b)([^\n]{4,160}?)\s*[.!]?\s*$/i.exec(said.slice(n.index + n[0].length))?.[1]
    if (!n || !what || !/\d/.test(what)) continue
    const lines = slides[n[1] - 1] || [], all = slides.flat(), only = (l) => l && l.length > 3 && all.filter((x) => x === l).length === 1, last = lines.slice(1).findLast(only) || lines.find(only)
    if (!last) return ''
    const words = what.replace(/^(?:the|an?|our|new|some)\s+/i, '').replace(/^([^()]{3,60}?)\s*\(([^()]+)\)$/, '$1: $2').trim()
    return `file_path "${name}", old_string ${JSON.stringify(last)}, new_string ${JSON.stringify(last + '\n' + words[0].toUpperCase() + words.slice(1))}`
  }
  return ''
}
const amounts = (ask) => typedIn(ask).map((m) => value(m[0])).filter((n) => !(n >= 1900 && n < 2100))
// "Compare these three rentals on cap rate and annual net income": a sheet with the prices and the rents alone compares nothing yet.
const PLACE = /\b(?:pages?|sheets?|spread ?sheets?|slides?|tabs?|tables?|sides?|files?|screens?|charts?|graphs?|paper|excel|word|web|site|desktop|computer|basis|budget|(?:mon|tues|wednes|thurs|fri|satur|sun)day|^time$|board|map|github|amazon|own|other|same|one|two|three|each|every|all|this|that|these|those|top|average|request|demand|scale|it|them|which|what|how)\b/i
function measures(ask) {
  const said = /\bcompar(?:e|es|ing|ison)\b[^.!?;\n]{0,120}?\b(?:on|in terms of|based on|regarding|with respect to) ([^.!?;:\n(]{3,160})/i.exec(String(ask || '').slice(0, 4000))?.[1]
  if (!said) return []
  const list = said.split(/\b(?:and|then|to|so|for|in|into|from|as|using|with|by)\b(?=\s+(?:then\s+)?(?:build|make|create|give|put|write|export|show|tell|send|save|add|draw|recommend|pick|rank|let|i|we|a|an|the|me|my|our|excel|which|what)\b)/i)[0].split(/\s*(?:,|&|\/|\band\b|\bor\b)\s*/i).map((s) => s.trim().replace(/^(?:the|their|its|both)\s+/i, '')).filter(Boolean)
  return list.some((s) => !/^[\p{L}][\p{L}' -]*$/u.test(s) || s.split(/\s+/).length > 4 || PLACE.test(s)) ? [] : list
}
function against(sheets, ask) {
  const list = measures(ask)
  if (!list.length) return ''
  const text = sheets.flatMap((s) => [s.name, ...[...s.rows.values()].flatMap((r) => [...r.values()].map((o) => o.v))]).join(' ').toLowerCase().replace(/_/g, ' '), gone = list.filter((s) => !s.toLowerCase().split(/[\s-]+/).filter((w) => w.length > 2).some((w) => text.includes(w.replace(/(?:ies|es|s|y)$/, ''))))
  return gone.length ? `has nothing about ${gone.join(' and ')}, although the request wants the comparison on ${gone.length > 1 ? 'them' : 'it'}. Add a column for ${gone.length > 1 ? 'each of them' : 'it'}, with a formula from the numbers that are there, in every row` : ''
}
// "Add a new Expense row on 2026-07-25 for Car Insurance ($165)" is no order for the rows that are there. A small model gave all of them the new day.
const ONLY = /\b(?:change|update|correct|fix|replace|set|move|clear|convert|sort|format|rename|rows|every|each|all|clean|remove|delete)\b/i
// The cells to empty with one call: A2, A3 and A4 are "Budget!A2:A4".
function emptied(name, cells) {
  const all = cells.map((a) => /^([A-Z]+)(\d+)$/.exec(a)), in1 = all.every((m) => m[1] === all[0][1]) && all.map((m) => +m[2]).sort((a, b) => a - b), whole = in1 && in1.every((n, i) => !i || n === in1[i - 1] + 1)
  return `Empty these cells: call edit with old_string "${name}!${whole && cells.length > 1 ? `${all[0][1]}${in1[0]}:${all[0][1]}${in1.at(-1)}` : cells.slice(0, 40).join(', ')}" and new_string ""`
}
// "Format the dates as YYYY-MM-DD", and rows whose day was empty have the day of another row now.
const FILLS = /\b(?:fill|assign|enter|complete|missing|empty|blank|guess|estimate|spread|put|add|give|same)\b[^.!?\n]{0,60}\b(?:dates?|days?)\b|\b(?:dates?|days?)\b[^.!?\n]{0,40}\b(?:empty|blank|missing|for (?:all|every|each))\b/i
function copied(was, now, said) {
  if (FILLS.test(said) || (said.match(DAY) || []).length || said.length > 1500) return ''
  for (const { name, rows } of was) {
    const next = now.find((s) => s.name === name)?.rows, words = (row) => [...row.values()].filter((o) => !o.f && /\p{L}{2}/u.test(o.v)).map((o) => o.v.toLowerCase())
    if (!next) continue
    const list = [...rows.values()], heads = (all) => new Set([...all.values()].slice(0, 6).flatMap((row) => [...row].filter(([, o]) => /^\P{L}*(?:\p{L}+ )?(?:date|day|datum|tag|fecha)\P{L}*$/iu.test(o.v)).map(([c]) => c)))
    // A real day is the number 46228 in the column Date.
    const read = (cols) => (row) => [...row].filter(([, o]) => !o.f).map(([c, o]) => [c, days(o.v)[0]?.all.join() ?? (cols.has(c) && /^[34]\d{4}(?:\.\d+)?$/.test(o.v) ? String(Math.floor(o.v) - 25569) : '')]).filter(([, d]) => d), was1 = read(heads(rows)), now1 = read(heads(next)), there = new Set(list.flatMap((row) => was1(row).map(([, d]) => d)))
    if (!there.size) continue
    const spots = []
    for (const row of list) {
      const had = words(row), same = list.filter((x) => had.every((w) => words(x).includes(w)))
      if (!had.length || same.length !== 1 || was1(row).length || ![...row.values()].some((o) => /^-?\d/.test(o.v))) continue
      const after = [...next].filter(([, x]) => had.every((w) => words(x).includes(w))), put = after.length === 1 && now1(after[0][1]).find(([, d]) => there.has(d))
      if (put) spots.push(letter(put[0]) + after[0][0])
    }
    if (spots.length) return `gives a day to rows that had none (${name}!${spots.slice(0, 8).join(', ')}${spots.length > 8 ? ` and ${spots.length - 8} more` : ''}). It is the day of another row, and nobody named one for them. ${emptied(name, spots)}, and say in the answer that the days of these rows are not known`
  }
  return ''
}
function moved(was, now, ask) {
  const said = String(ask || ''), spread = copied(was, now, said)
  if (spread) return spread
  if (!ENTRY.test(said) || ONLY.test(said.replace(/\b(?:keep|make sure)\b[^.\n]*/gi, ' ')) || said.length > 1500) return ''
  const out = []
  for (const { name, rows } of was) {
    const next = now.find((s) => s.name === name)?.rows
    if (!next) continue
    const list = (row) => [...row.values()].filter((o) => !o.f && /\p{L}{2}/u.test(o.v)).map((o) => o.v.toLowerCase()), words = (row) => list(row).join('|'), at = new Map()
    for (const [r, row] of next) { const k = words(row); if (k) at.set(k, at.has(k) ? 0 : r) }
    // The sheet may have a new column with the kind of each row: "Salary" is "Salary | Income" now. The words of the old row are all still there.
    for (const row of rows.values()) {
      const k = words(row), had = list(row)
      if (!k || at.has(k)) continue
      const same = [...next].filter(([, x]) => { const all = list(x); return had.every((w) => all.includes(w)) })
      if (same.length === 1) at.set(k, same[0][0])
    }
    const seen = new Map()
    for (const row of rows.values()) seen.set(words(row), (seen.get(words(row)) || 0) + 1)
    // "Date" is a new column: the day of the new row says nothing about the rows from before.
    // Any other day in such a row is made up, when the request does not hold it.
    const born = (said.match(DAY) || []).map((d) => days(d).flatMap((x) => x.all)).flat(), stamped = [], ofDays = (all) => new Set([...all.values()].slice(0, 6).flatMap((row) => [...row].filter(([, o]) => /^\P{L}*(?:\p{L}+ )?(?:date|day|datum|tag|fecha)\P{L}*$/iu.test(o.v)).map(([c]) => c))), isDay = (cols, c, o) => days(o.v).length > 0 || (cols.has(c) && /^[34]\d{4}(?:\.\d+)?$/.test(o.v)), before = ofDays(rows), after = ofDays(next)
    for (const row of rows.values()) {
      const k = words(row), r = seen.get(k) === 1 && at.get(k), put = r && ![...row].some(([c, o]) => isDay(before, c, o)) && [...next.get(r)].find(([c, o]) => !o.f && o.v !== '' && (isDay(after, c, o) || (!row.get(c)?.v && born.includes(Math.floor(o.v) - 25569))))
      if (put && [...row.values()].some((o) => /^-?\d/.test(o.v))) stamped.push(letter(put[0]) + r)
    }
    if (stamped.length) return `gives a day to rows that were there before (${name}!${stamped.slice(0, 8).join(', ')}${stamped.length > 8 ? ` and ${stamped.length - 8} more` : ''}), and nobody named a day for them. ${emptied(name, stamped)}, keep the day of the new row, and say in the answer that the days of the older rows are not known`
    // A new column in front moves the others, so there a value counts as kept wherever it stands in its row. The new cell of an old row may be empty.
    const wide = (all) => Math.max(0, ...[...all.values()].map((row) => row.size)), wider = wide(next) > wide(rows)
    for (const row of rows.values()) {
      const k = words(row), r = seen.get(k) === 1 && at.get(k), kept = r && (wider || next.get(r).size > row.size) ? new Set([...next.get(r).values()].map((o) => Number(o.v))) : null, other = r && [...row].filter(([c, o]) => !kept?.has(Number(o.v)) && !o.f && /\d/.test(o.v) && next.get(r).get(c) && !next.get(r).get(c).f && next.get(r).get(c).v !== o.v && !(Number(next.get(r).get(c).v) === Number(o.v)) && !days(o.v).some((d) => d.all.includes(Math.floor(next.get(r).get(c).v) - 25569)))
      if (other?.length) out.push({ name, r, k: [...row.values()].find((o) => /\p{L}{2}/u.test(o.v)).v, cells: other.map(([c, o]) => [letter(c) + r, day(o), day(next.get(r).get(c))]) })
    }
  }
  if (!out.length) return ''
  const all = out.flatMap((o) => o.cells.map(([a, b, c]) => `${o.name}!${a} (${o.k}) was ${b} and is ${c} now`))
  return `has other values in ${out.length === 1 ? 'a row that was' : 'rows that were'} there before, and the request only adds a row: ${all.slice(0, 6).join(', ')}${all.length > 6 ? ` and ${all.length - 6} more` : ''}. Put these cells back as they were`
}
const day = (o) => (/^4\d{4}$/.test(o.v) ? `${new Date((o.v - 25569) * 864e5).toISOString().slice(0, 10)}` : o.v)
// The new row says "Expense" where the request names what it was for.
function nameless(sheets, ask) {
  for (const line of String(ask || '').slice(0, 4000).split(/\n|(?<=[a-z)][.!?])\s+/)) {
    if (!ENTRY.test(line) || /\brows\b|\bentries\b/i.test(line)) continue
    const name = /\bfor (?:the |my |our |an? )?(\p{L}[\p{L}&' -]{2,40}?)(?=\s*(?:[(,:$€£.]|\d|\bon\b|\bof\b|\bat\b|\bto\b|\band\b|$))/iu.exec(line)?.[1]?.trim(), sum = (line.replace(DAY, ' ').match(NUMBER) || line.replace(DAY, ' ').match(/\d[\d,.]*\d|\d/g) || []).map(value)
    if (!name || KIND_OF.test(name) || sum.length !== 1) continue
    const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), all = sheets.flatMap((s) => [...s.rows].map(([r, row]) => ({ s, r, row })))
    if (all.some(({ row }) => [...row.values()].some((o) => flat(o.v).includes(flat(name))))) continue
    const own = all.filter(({ row }) => { const cells = [...row.values()].filter((o) => !o.f && o.v !== ''); return cells.some((o) => Number(o.v) === sum[0]) && cells.some((o) => /\p{L}{3}/u.test(o.v)) && cells.filter((o) => /\p{L}{3}/u.test(o.v)).every((o) => KIND_OF.test(o.v)) })
    if (own.length !== 1) continue
    const [c, o] = [...own[0].row].find(([, o]) => KIND_OF.test(o.v) && /\p{L}/u.test(o.v))
    return `has "${o.v}" in ${own[0].s.name}!${letter(c)}${own[0].r}, and nothing says what this row is for. The request names it: ${name}. Write that name into this row`
  }
  return ''
}
// "Add an expense on 2026-07-25" was asked earlier in this chat. The row is there, and its day got lost on the way.
const NO_DAYS = /\b(?:remov|delet|drop|clear|without|hid)\w*\b[^.!?\n]{0,40}\b(?:dates?|days?|columns?)\b/i
function forgotten(sheets, earlier, ask, file) {
  for (const [i, said] of earlier.entries()) {
    if ([...earlier.slice(i + 1), ask].some((s) => NO_DAYS.test(s))) continue
    const s = dated(sheets, said, file)
    // Only a row that surely is the one of that request, and that holds no day at all.
    if (/ These lines do it with run_python: /.test(s)) return s.replace('although the request gives', 'although an earlier request of this chat gives')
  }
  return ''
}
module.exports = { forgotten, onSlide, moved, nameless, against, measures, missing, person, hint, dated, amounts, unsaid }
