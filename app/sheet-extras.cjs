'use strict'
// Fields that small models put beside "rows" in a sheet: "formulas": {"B18": "=SUM(B2:B17)"} and "styles": {"B2:B17": {"numberFormat": "$#,##0.00"}}.
// The tool knew neither, so the totals and the currency were silently lost, and the model sent the same call again and again.
const CELL = /^\$?([A-Z]{1,2})\$?(\d{1,5})$/i, AREA = /^\$?([A-Z]{1,2})\$?(\d{1,5})?(?::\$?([A-Z]{1,2})\$?(\d{1,5})?)?$/i
const column = (s) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0), letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const empty = (v) => v === '' || v === null || v === undefined, own = (s) => String(s).trim().replace(/^(?:'[^']*'|[^!']+)!/, '')
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
// [["B18", "=SUM(B2:B17)"], …] out of an object or a list.
function pairs(given, value) {
  if (plain(given)) return Object.entries(given).flatMap(([k, v]) => (plain(v) && !value ? [[k, v.formula ?? v.value]] : [[k, v]]))
  return Array.isArray(given) ? given.filter(plain).map((o) => [o.cell ?? o.ref ?? o.range ?? o.address ?? o.position ?? o.column ?? '', value ? o.style ?? o.format ?? o : o.formula ?? o.value]) : []
}
// Puts the formulas into the rows, "list" being the rows below the headings, and says in "fixed" what became of them. Gives back which row
// each address means now.
function formulas(sheet, headers, list, fixed = []) {
  const all = ['formulas', 'formula', 'cells'].flatMap((k) => pairs(sheet?.[k]))
  // {"grand_total": "=SUM(E:E)"} is a row of totals below the table.
  let foot = list.length
  while (foot && list[foot - 1].every(empty)) foot--
  for (const o of all) { const m = /^(?:grand|overall)?[ _-]?totals?(?:[ _-]?row)?$/i.test(o[0]) && /^=\s*SUM\(\$?([A-Z]{1,2})\$?\d*:\$?\1\$?\d*\)$/i.exec(o[1]); if (m && foot && !list.some((r) => /^\W*(?:grand |overall )?totals?(?!\p{L})/iu.test(r[0] ?? ''))) o[0] = m[1] + (foot + (headers.length ? 2 : 1)), o[1] = `=SUM(${m[1]}${headers.length ? 2 : 1}:${m[1]}${foot + (headers.length ? 1 : 0)})` }
  const row1 = headers.length ? 2 : 1, place = sheet?.name ? `${sheet.name}: ` : '', put = all.map(([k, v]) => [CELL.exec(own(k)), typeof v === 'string' ? v.trim() : v]).filter(([m, v]) => m && !empty(v)).map(([m, v]) => ({ c: column(m[1]), r: +m[2], x: v, at: m[1].toUpperCase() + m[2] }))
  if (!put.length) return new Map()
  let last = list.length
  while (last && list[last - 1].every(empty)) last--
  // A sum below a column of names, and one in a column without a heading, would be a number that nobody can place.
  const wide = Math.max(headers.length, ...list.map((r) => r.length)), counts = (c) => list.some((r) => typeof r[c - 1] === 'number' || /^\s*(?:=|[-+]?[$€£]?\s?\d[\d.,]*%?\s*$)/.test(r[c - 1] ?? '')), blank = (c) => list.every((r) => empty(r[c - 1]))
  const bad = (o) => (o.c > wide ? 'that column has no heading' : /^=\s*SUM\(/i.test(o.x) && !counts(o.c) && !blank(o.c) ? 'that column holds words' : '')
  for (const o of put) { const why = bad(o); if (why) fixed.push(`${place}${o.at} ${o.x} was left out, because ${why}`) }
  put.splice(0, put.length, ...put.filter((o) => !bad(o)))
  // "B18" under a table that ends in row 9: the lines below it move up, in their order, and count the rows that are there.
  const below = [...new Set(put.filter((o) => o.r >= row1 + last).map((o) => o.r))].sort((a, b) => a - b), gap = below.length && below[0] > row1 + last, to = new Map(below.map((r, i) => [r, gap ? row1 + last + i : r])), end = row1 + last - 1
  const moved = (x) => String(x).replace(/("[^"]*"|'[^']*'!)|(\$?[A-Z]{1,2}\$?)(\d+)(?::(\$?[A-Z]{1,2}\$?)(\d+))?(?![\d(])/gi, (all, no, a, r1, b, r2) => {
    if (no) return all
    if (!r2) return a + (to.get(+r1) ?? r1)
    return +r2 > end && +r1 <= end && !to.has(+r1) ? `${a}${r1}:${b}${end}` : `${a}${to.get(+r1) ?? r1}:${b}${to.get(+r2) ?? r2}`
  })
  for (const o of put) {
    if (o.r < row1) continue
    const r = to.get(o.r) ?? o.r, i = r - row1, old = list[i]?.[o.c - 1]
    // What the rows hold already counts more, also when a number and a formula want the same cell.
    if (!empty(old)) { if (String(old).trim() !== String(o.x)) fixed.push(`${place}${o.at} ${o.x} was left out, because that cell holds ${String(old).slice(0, 40)}`); continue }
    if (i > 500 || o.c > 60) continue
    while (list.length <= i) list.push([])
    while (list[i].length < o.c) list[i].push('')
    list[i][o.c - 1] = gap ? moved(o.x) : o.x
  }
  // A line of sums without a name is a line of totals.
  for (const r of to.values()) { const row = list[r - row1]; if (row && empty(row[0]) && row.slice(1).filter((v) => !empty(v)).every((v) => /^=\s*SUM\(/i.test(v)) && row.slice(1).some((v) => !empty(v))) row[0] = 'Total' }
  return to
}
const FORM = /^(?=.*[0#])["\\\w $€£¥#,.0%()_*;\-?[\]/@]{1,40}$/
const form = (v) => {
  const s = typeof v === 'string' ? v.trim() : plain(v) ? String(v.numberFormat ?? v.number_format ?? v.numFmt ?? v.format ?? '').trim() : ''
  if (/^(?:currency|money|dollars?|usd|accounting)$/i.test(s)) return '$#,##0.00'
  if (/^(?:euros?|eur)$/i.test(s)) return '#,##0.00 "€"'
  if (/^(?:percent(?:age)?)$/i.test(s)) return '0.0%'
  return FORM.test(s) ? s : ''
}
const shade = (v) => /^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(v ?? '').trim())?.[1].toUpperCase() || { red: 'C00000', green: '2E7D32', blue: '1F4E78', white: 'FFFFFF', black: '000000', gray: '808080', grey: '808080', orange: 'C55A11', yellow: 'FFF2CC' }[String(v ?? '').trim().toLowerCase()] || ''
// The number formats, colors and bold letters: { looks: { B2: '$#,##0.00' }, marks: { B18: { bold, color, fill } } }.
function styles(sheet, headers, list, to = new Map()) {
  const looks = {}, marks = {}, row1 = headers.length ? 2 : 1, last = row1 + list.length - 1, wide = Math.max(headers.length, 0, ...list.map((r) => r.length))
  const all = ['styles', 'style', 'formats', 'format', 'numberFormats', 'number_formats', 'numberFormat', 'number_format', 'columnFormats', 'column_formats'].flatMap((k) => (empty(sheet?.[k]) ? [] : plain(sheet[k]) || Array.isArray(sheet[k]) ? pairs(sheet[k], true) : []))
  for (const [k, v] of all) {
    const named = headers.findIndex((h) => String(h ?? '').trim().toLowerCase() === String(k).trim().toLowerCase()), m = named >= 0 ? [0, letter(named + 1)] : AREA.exec(own(k))
    if (!m) continue
    const c1 = column(m[1]), c2 = m[3] ? column(m[3]) : c1, from = +(m[2] || row1), r1 = Math.max(to?.get(from) ?? from, 1), r2 = Math.min(m[4] ? to?.get(+m[4]) ?? +m[4] : m[3] || !m[2] ? last : r1, last), f = form(v), font = plain(v) ? v.font || {} : {}
    const mark = plain(v) ? { ...(v.bold === true || font.bold === true || /bold/i.test(v.fontWeight || '') ? { bold: true } : {}), ...(shade(v.fontColor ?? v.color ?? v.font_color ?? font.color) ? { color: shade(v.fontColor ?? v.color ?? v.font_color ?? font.color) } : {}), ...(shade(v.fill ?? v.backgroundColor ?? v.background ?? v.bgColor ?? v.fillColor) ? { fill: shade(v.fill ?? v.backgroundColor ?? v.background ?? v.bgColor ?? v.fillColor) } : {}) } : {}
    // "B2:B17" over a table of nine rows also means the total that stands below it here.
    for (let c = c1; c <= Math.min(c2, wide, c1 + 60); c++) for (let r = r1; r <= r2; r++) {
      const at = letter(c) + r, v2 = list[r - row1]?.[c - 1]
      if (f && r >= row1 && (empty(v2) || typeof v2 === 'number' || /^=/.test(v2) || /^-?[$€£]?[\d.,]+%?$/.test(String(v2).trim()))) looks[at] = f
      if (Object.keys(mark).length) marks[at] = { ...marks[at], ...mark }
    }
  }
  // White letters stand on the dark row of headings, and a dark color for a cell needs light letters.
  const light = (hex) => [0.299, 0.587, 0.114].reduce((n, w, i) => n + w * parseInt(hex.slice(i * 2, i * 2 + 2), 16), 0) > 150
  for (const [at, m] of Object.entries(marks)) {
    const head = headers.length && /^[A-Z]+1$/.test(at)
    if (m.fill && (!m.color || light(m.color) === light(m.fill))) m.color = light(m.fill) ? '1F2937' : 'FFFFFF'
    else if (head && !m.fill && m.color && !light(m.color)) delete m.color
    if (!Object.keys(m).length) delete marks[at]
  }
  return { looks, marks }
}
// [{"formula": "=SUMIF(Data!C2:C13,\"Housing\",Data!D2:D13)", "value": -1450}] under "Category, Total": each row is one cell, and the name of the
// row stands in its formula. Written as they came, two columns "formula" and "value" took the place of the headings.
const ONE = /^(?:formula|value|label|name|category|title|item)$/i
// ["Salary", ""], …, {"name": "Total Income", "formula": "=SUM(ABOVE)"}, ["Remaining", {"formula": "=B2-B3"}]: most rows are lists, and one row or one cell
// stands there as an object. No file came of it, three times.
function mixed(given, headers) {
  if (!Array.isArray(given) || headers.length < 2 || !given.some(Array.isArray)) return given
  const single = (v) => plain(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => /^(?:formula|value|text|content|(?:number_?)?format|style|bold|type)$/i.test(k)) && Object.values(v).every((x) => typeof x !== 'object' || x === null || plain(x)) && ('formula' in v || 'value' in v || 'text' in v || 'content' in v)
  const word = (r) => r.label ?? r.name ?? r.category ?? r.title ?? r.item, named = (r) => plain(r) && Object.keys(r).every((k) => ONE.test(k)) && typeof word(r) === 'string' && ('formula' in r || 'value' in r) && !Object.keys(r).some((k) => headers.slice(1).some((h) => String(h).toLowerCase() === k.toLowerCase()))
  let changed = false
  const rows = given.map((line) => {
    const r = Array.isArray(line) && line.length === 1 && named(line[0]) ? line[0] : line
    if (named(r)) {
      const x = r.formula ?? r.value ?? '', out = headers.map(() => ''), cols = headers.map((h, c) => c).filter((c) => sort(headers, c)), to = /\bABOVE\b/i.test(x) && cols.length ? cols : [cols[0] ?? headers.length - 1]
      changed = true
      out[0] = word(r)
      for (const c of to) out[c] = x
      return out
    }
    if (!Array.isArray(r) || !r.some(single)) return line
    changed = true
    return r.map((v) => (single(v) ? v.formula || (v.value ?? v.text ?? v.content ?? '') : v))
  })
  return changed ? rows : given
}
function rows(sheet) {
  const headers = Array.isArray(sheet?.headers) ? sheet.headers : [], given = mixed(sheet?.rows, headers)
  if (given !== sheet?.rows) sheet = { ...sheet, rows: given }
  if (headers.length !== 2 || !Array.isArray(given) || !given.length || !given.every((r) => plain(r) && Object.keys(r).length && Object.keys(r).every((k) => ONE.test(k))) || !given.some((r) => r.formula)) return sheet
  if (given.some((r) => Object.keys(r).some((k) => headers.some((h) => String(h).toLowerCase() === k.toLowerCase()) && !/^(?:category|item|name|label)$/i.test(k)))) return sheet
  return { ...sheet, rows: given.map((r) => {
    const x = r.formula ?? r.value ?? '', word = r.label ?? r.name ?? r.category ?? r.title ?? r.item ?? /^=\s*(?:SUM|COUNT|AVERAGE)IFS?\([^"]*"([^"!:]+)"/i.exec(x)?.[1]
    return [word ?? (/^=\s*SUM\(/i.test(x) ? 'Total' : ''), x]
  }) }
}
// {"S1": [["Total", 35]]}, one sheet without a list around it, or the list as text: all of them mean a list of sheets.
function listed(sheets) {
  if (typeof sheets === 'string') try { sheets = JSON.parse(sheets) } catch { return sheets }
  if (!plain(sheets)) return sheets
  if (Array.isArray(sheets.rows) || Array.isArray(sheets.headers)) return [sheets]
  return Object.entries(sheets).map(([name, v]) => (plain(v) && (Array.isArray(v.rows) || Array.isArray(v.headers)) ? { name, ...v } : { name, rows: Array.isArray(v) ? v : [[v]] }))
}
// "formulas" and "styles" beside the list of sheets belong to its only sheet, or to the one whose name stands before the cell.
function inside(payload) {
  let { sheets } = payload
  if (typeof sheets === 'string') try { sheets = JSON.parse(sheets) } catch { return payload.sheets }
  if (!Array.isArray(sheets) || !sheets.every(plain)) return payload.sheets
  const of = (key) => String(key).match(/^(?:'([^']*)'|([^!]+))!/)?.slice(1).find(Boolean)?.toLowerCase()
  return sheets.map((s) => {
    const more = {}
    for (const k of ['formulas', 'styles']) {
      if (!plain(payload[k])) continue
      const mine = Object.entries(payload[k]).filter(([at]) => (of(at) ? of(at) === String(s.name || '').toLowerCase() : sheets.length === 1))
      if (mine.length) more[k] = plain(s[k]) ? { ...Object.fromEntries(mine), ...s[k] } : s[k] ?? Object.fromEntries(mine)
    }
    return Object.keys(more).length ? { ...s, ...more } : s
  })
}
// "Make it look better with proper currency formatting": the amounts get the sign of the money, also when the call says nothing about it.
const COIN = '(?:currency|currencies|money|monetary|accounting|dollars?|euros?|pounds?|rupees?|usd|eur|gbp|inr|cad|aud)'
const ASKED = new RegExp(`\\b${COIN}[ -](?:number[ -])?(?:format\\w*|styl\\w*|look|symbols?|signs?)\\b|\\b(?:format\\w*|show\\w*|display\\w*|style\\w*)\\b[^.!?\\n]{0,50}\\b(?:as|in|with|like|to|into)\\s+(?:(?:us|real|proper|the|a|canadian|american|british)\\s+)*${COIN}\\b(?! (?:amounts?|values?|data)? ?(?:only|column))|währungsformat|als währung`, 'i')
const NOT = /\b(?:no|without|remove|drop|delete|instead of|not)\s+(?:(?:the|any|a|as|in|use|show)\s+)*(?:currency|dollars?|euros?|money)\b/i
const AMOUNT = /(?<!\p{L})(?:amounts?|rents?|salar(?:y|ies)|wages?|budget(?:ed)?|plan(?:ned)?|actuals?|costs?|prices?|spen[dt](?:ing)?|income|expenses?|revenue|sales|totals?|balance|remaining|left|difference|variance|net|goal|target|saved|savings|credits?|debits?|paid|due|fees?|value|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|betrag|soll|ist|kosten|einnahmen|ausgaben|summe|differenz)(?!\p{L})/iu
const OTHER = /%|percent|share|\brate\b|ratio|quantit|\bqty\b|count|number|\bno\b|\bdate\b|\bday|\bunits?\b(?! (?:price|cost))|\bhours?\b|\bstatus\b|\bnotes?\b|\btype\b/i
const SIGN = /[$€£¥₹]|\[\$/
const coin = (ask) => {
  const own = /€|\beuros?\b|\beur\b/i.test(ask) ? '€' : /£|\bpounds?\b|\bgbp\b/i.test(ask) ? '£' : /₹|\brupees?\b|\binr\b/i.test(ask) ? '₹' : /\$|dollar|\busd\b|\bcad\b|\baud\b/i.test(ask) ? '$' : ''
  if (own) return own
  let land = ''
  try { land = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region || '' } catch {}
  return land === 'GB' ? '£' : land === 'IN' ? '₹' : /^(?:AT|BE|DE|ES|FI|FR|GR|IE|IT|NL|PT)$/.test(land) ? '€' : '$'
}
const wanted = (ask) => ASKED.test(ask || '') && !NOT.test(ask || '')
const sort = (headers, c) => c > 0 && AMOUNT.test(headers[c] ?? '') && !OTHER.test(headers[c] ?? '')
// Adds the format to "looks" where the request wants it and no cell has it.
function money(ask, headers, list, looks) {
  if (!headers.length || !wanted(ask) || Object.values(looks).some((f) => SIGN.test(f))) return
  const form = `${coin(ask)}#,##0.00`
  list.forEach((r, i) => headers.forEach((h, c) => {
    const v = r[c]
    if (!sort(headers, c) || /%|\brate\b|percent|margin/i.test(r[0] ?? '') || r.every(empty) || !(empty(v) || typeof v === 'number' || /^=/.test(v) || /^-?[\d.,]+$/.test(v))) return
    looks[letter(c + 1) + (i + 2)] = form
  }))
}
// The same for a finished workbook: the request wants the sign, and no amount of a sheet shows one. "styles" is the text of xl/styles.xml. When
// another sheet has it, only headings count that can mean nothing but money: "Total" may stand above a number of people.
const PURE = /(?<!\p{L})(?:amounts?|budget(?:ed)?|plan(?:ned)?|actuals?|costs?|prices?|spen[dt](?:ing)?|income|expenses?|revenue|sales|balance|savings|betrag|kosten|einnahmen|ausgaben)(?!\p{L})/iu
const VALUE = /^\s*(?:value|amount|total|figure|result|wert|betrag)s?\s*$/i
function unsigned(ask, styles, sheets, file = '') {
  if (!wanted(ask)) return ''
  const signs = new Set([5, 6, 7, 8, 42, 44, ...[...styles.matchAll(/<numFmt\b[^>]*>/g)].filter((m) => SIGN.test((/formatCode="([^"]*)"/.exec(m[0])?.[1] || '').replace(/&quot;/g, '"'))).map((m) => Number(/numFmtId="(\d+)"/.exec(m[0])?.[1]))])
  const forms = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map((m) => signs.has(Number(/numFmtId="(\d+)"/.exec(m[0])?.[1])))
  const bare = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map((m) => Number(/numFmtId="(\d+)"/.exec(m[0])?.[1] || 0) === 0)
  const line = `This one line in run_python sets it: from fc_look import money; money("${file || 'FILE.xlsx'}")`
  const used = (rows) => [...rows.values()].some((row) => [...row.values()].some((o) => forms[o.s ?? 0] && (o.f || !o.t))), any = sheets.some(({ rows }) => used(rows))
  for (const { name, rows } of sheets) {
    const top = Math.min(...rows.keys()), heads = []
    for (const [c, o] of rows.get(top) || []) heads[c - 1] = o.v
    const list = Array.from(heads, (h) => h ?? '')
    if (used(rows)) {
      // "Difference" with the sign beside "Planned" and "Actual" without it: a script gave these another format.
      const lost = list.map((h, c) => c).filter((c) => { const all = [...rows].filter(([r, row]) => r > top && (row.get(c + 1)?.f || (!row.get(c + 1)?.t && /^-?\d[\d.,]*$/.test(row.get(c + 1)?.v || '')))); // The sign in one row alone: only the new row got it. In books of account the first amount and the total have it, and the others have a format as well.
        const signed = all.filter(([, row]) => forms[row.get(c + 1).s ?? 0]).length, plainly = all.filter(([, row]) => bare[row.get(c + 1).s ?? 0] ?? true).length
        return sort(list, c) && PURE.test(list[c]) && all.length > 1 && (!signed || (plainly > signed && signed + plainly === all.length)) })
      if (lost.length) return `shows ${lost.slice(0, 4).map((c) => `column ${letter(c + 1)} (${list[c]})`).join(', ')}${sheets.length > 1 ? ` on the sheet "${name}"` : ''} without the sign of the money, although other amounts have it and the request asks for a currency format. ${line}`
      continue
    }
    const cols = list.map((h, c) => c).filter((c) => sort(list, c) && (!any || PURE.test(list[c])) && [...rows].some(([r, row]) => r > top && (row.get(c + 1)?.f || /^-?\d[\d.,]*$/.test(row.get(c + 1)?.v || ''))))
    if (cols.length) return `shows its amounts without a currency format, although the request asks for one. This one line in run_python sets it: from fc_look import money; money("${file || 'FILE.xlsx'}", "${coin(ask)}"). It means the cells of ${cols.slice(0, 4).map((c) => `column ${letter(c + 1)} (${list[c]})`).join(', ')}${sheets.length > 1 ? ` on the sheet "${name}"` : ''} and on the other amounts`
  }
  // "Total Income" in a line of "Metric | Value": there the name of the row says that it is money.
  if (any) for (const { name, rows } of sheets) {
    const top = Math.min(...rows.keys()), cells = []
    for (const [c, o] of rows.get(top) || []) if (c > 1 && VALUE.test(o.v || '')) for (const [r, row] of rows) {
      const x = row.get(c), label = row.get(1)?.v || ''
      if (r > top && x && PURE.test(label) && !OTHER.test(label) && (x.f || (!x.t && /^-?\d[\d.,]*$/.test(x.v || ''))) && !x.t && (bare[x.s ?? 0] ?? true)) cells.push(`${letter(c)}${r} (${label.slice(0, 30)})`)
    }
    if (cells.length) return `shows ${cells.slice(0, 4).join(', ')}${sheets.length > 1 ? ` on the sheet "${name}"` : ''} without the sign of the money, although other amounts have it and the request asks for a currency format. ${line}`
  }
  return ''
}
// A chart, a frozen row or a filter that a call asks for and that this tool does not make: said, so that no answer claims it is there.
const KNOWN = /^(?:name|title|headers?|rows|data|looks|marks|sheets|formulas?|cells|styles?|type|id|(?:number_?|column_?)?formats?|cols?|columns?|(?:col(?:umn)?_?)?widths?|total_?row)$/i
const unknown = (sheets) => [...new Set((Array.isArray(sheets) ? sheets : []).filter(plain).flatMap((s) => Object.entries(s).filter(([k, v]) => !KNOWN.test(k) && !empty(v) && v !== false && !(typeof v === 'object' && !Object.keys(v).length)).map(([k]) => k)))].slice(0, 6)
// The cells below the headings that hold plain numbers as text under a heading for amounts: [[row, column]].
function texts(rows, top) {
  const heads = []
  for (const [c, o] of rows.get(top) || []) heads[c - 1] = o.v
  const list = Array.from(heads, (h) => h ?? '')
  return list.flatMap((h, c) => {
    if (!sort(list, c)) return []
    const all = [...rows].filter(([r, row]) => r > top && row.get(c + 1)?.v), as = all.filter(([, row]) => row.get(c + 1).t && /^-?\d[\d,]*(?:\.\d+)?$/.test(row.get(c + 1).v))
    return as.length * 2 > all.length ? as.map(([r]) => [r, c + 1]) : []
  })
}
module.exports = { formulas, styles, rows, inside, listed, money, unsigned, unknown, texts, coin }
