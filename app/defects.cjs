'use strict'
// What is plainly wrong with a result file, found without any model: a presentation that is called .pdf,
// a column that is empty in a third of the rows, a workbook that lost its formulas on the way.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const base = (s) => String(s).replace(/\\+/g, '/').split('/').at(-1).toLowerCase()
const OFFICE = { 'word/': 'docx', 'ppt/': 'pptx', 'xl/': 'xlsx' }
const SAID = { docx: 'a Word file', pptx: 'a PowerPoint file', xlsx: 'an Excel file', pdf: 'a PDF file', png: 'a PNG picture', jpg: 'a JPEG picture', zip: 'a zip archive', text: 'plain text', other: 'something else' }

// Reads single entries of a zip file. Office files are zip files.
function unzip(file) {
  const b = fs.readFileSync(file)
  let at = b.length - 22
  while (at >= 0 && at > b.length - 66000 && b.readUInt32LE(at) !== 0x06054b50) at--
  if (at < 0 || b.readUInt32LE(at) !== 0x06054b50) return null
  const list = new Map()
  let p = b.readUInt32LE(at + 16)
  for (let i = b.readUInt16LE(at + 10); i > 0 && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; i--) {
    const n = b.readUInt16LE(p + 28)
    list.set(b.toString('utf8', p + 46, p + 46 + n), { how: b.readUInt16LE(p + 10), size: b.readUInt32LE(p + 20), at: b.readUInt32LE(p + 42) })
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return {
    names: [...list.keys()],
    read(name) {
      const e = list.get(name)
      if (!e) return ''
      const from = e.at + 30 + b.readUInt16LE(e.at + 26) + b.readUInt16LE(e.at + 28), raw = b.subarray(from, from + e.size)
      return (e.how === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 60e6 }) : raw).toString('utf8')
    },
  }
}
function kind(file) {
  const fd = fs.openSync(file, 'r'), head = Buffer.alloc(4096)
  let n
  try { n = fs.readSync(fd, head, 0, 4096, 0) } finally { fs.closeSync(fd) }
  if (!n) return 'empty'
  const s = head.toString('latin1', 0, n)
  if (s.slice(0, 1024).includes('%PDF-')) return 'pdf'
  if (s.startsWith('\x89PNG')) return 'png'
  if (s.startsWith('\xff\xd8\xff')) return 'jpg'
  if (/^(?:PK\x03\x04|PK\x05\x06)/.test(s)) {
    const names = unzip(file)?.names || []
    return OFFICE[Object.keys(OFFICE).find((x) => names.some((y) => y.startsWith(x)))] || 'zip'
  }
  return s.includes('\0') && !/^(?:\xff\xfe|\xfe\xff)/.test(s) ? 'other' : 'text'
}
// Formulas and sheets of a workbook.
function book(file) {
  const z = unzip(file)
  if (!z) return null
  const sheets = [...z.read('xl/workbook.xml').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => m[1])
  let formulas = 0, rows = 0
  const charts = z.names.filter((n) => /charts\/chart\d*\.xml$/.test(n)).length
  for (const n of z.names) if (/^xl\/worksheets\/[^/]+\.xml$/.test(n)) { const x = z.read(n); formulas += (x.match(/<f[\s>/]/g) || []).length; rows += (x.match(/<row\b/g) || []).length }
  return { sheets, formulas, rows, charts }
}
// Only a file that was made from the other one as it stands now is measured by it. A backup from before a change lacks what is new there, and an original is no copy of its backup.
// An editor puts a new file in the place of the old one, so its birth is the one that was noted before the change.
const madeFrom = (src, file) => { try { const s = fs.statSync(src); return Math.max(s.mtimeMs, s.birthtimeMs) <= Math.min(fs.statSync(file).birthtimeMs, require('./local-tools.cjs').firstKept(file, s.mtimeMs)?.born ?? Infinity) } catch { return false } }
const TAKES = /\b(?:delet|remov|drop|without|get rid|cut|omit|except|strip|empt|clear|hid|short|summar|condens|merg|combin|anonym|blank|template|black and white)\w*|\bvalues\b|\b(?:only|just) (?:the )?(?:[\w-]+ )?(?:sheets?|tabs?|rows?|columns?|totals?|numbers?|tables?|first|last)\b|\b(?:tak|leav)\w*\b[^.\n]{0,40}\bout\b/i
// Notes and colored cells. A copy that was put together from the cells has neither.
function notesAndColors(file) {
  const z = unzip(file)
  return { notes: z.names.some((n) => /^xl\/(?:comments\/)?comments?\d*\.xml$/.test(n)), colors: /fillId="(?:[2-9]|\d\d)/.test(z.read('xl/styles.xml').match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '') }
}
// A request that wants totals, and a workbook that adds up nothing.
const TOTALS = /\b(?:(?:sub|grand )?totals?|sums?|add(?:s|ed)? (?:it|them|everything|all)?\s*up)\b/i, ADDED = /\b(?:(?:sub)?totals?|sums?|overall|altogether|combined|all together|balance)\b/i
const FORMULAS = /\b(?:live|real|working|with|using)\b[^.;\n]{0,40}\bformulas\b/i
// A budget or a tracker is worked with: its totals have to follow when an amount changes. "from budget.csv" names a file and wants no budget.
const LIVING = /\b(?:budget(?:ing)?|tracker|calculator|planner)\b(?!\.\w)[^.!?\n]{0,25}\b(?:spread ?sheets?|spreedsheets?|sheets?|excel|workbook|xlsx|template)\b|\b(?:spread ?sheet|excel(?: sheet| file)?|workbook)\b (?:for|with|as|of)[^.!?\n]{0,25}\b(?:budget|tracker|calculator|planner)\b(?!\.\w)/i
function unsummed(file, about, made) {
  if (made?.fresh && LIVING.test(made.asked || '') && !/\b(?:no|without|not) (?:\w+ ){0,2}formulas?\b|\bvalues only\b|(?<!\bnot )\bas (?:plain |fixed )?values\b/i.test(made.asked) && book(file)?.formulas === 0) {
    const { letter } = require('./sheet-sums.cjs'), all = grids(file), sums = all.flatMap(({ name, rows }) => { const top = Math.min(...rows.keys()); return [...rows].filter(([r, row]) => r > top && [...row.values()].some((o) => /^-?\d+(?:\.\d+)?$/.test(o.v))).map(([r, row]) => ({ name, r, row })) })
    const typed = sums.find(({ row }) => /\b(?:total|sum|balance|net|remaining)\b/i.test([...row.values()][0]?.v || '')) || sums[0]
    if (sums.length >= 2) return `holds no formula, so no total follows when somebody changes an amount${typed ? ` (${all.length > 1 ? `${typed.name}!` : ''}${letter([...typed.row].find(([, o]) => /^-?\d+(?:\.\d+)?$/.test(o.v))[0])}${typed.r} is a typed number)` : ''}. The amounts stay as numbers, and every total becomes a formula over them, such as =SUM(C2:C13), =SUMIF(C2:C13,">0") or, from another sheet, =SUM('Transactions'!C2:C13)`
  }
  // A new file that the request did not name: every sheet with columns of numbers and no total at all.
  if (!about && made?.fresh) {
    const { lacking, letter, totalled } = require('./sheet-sums.cjs'), all = grids(file)
    // The rows of the source stand on a sheet of their own, and another table adds them up. Two months beside each other have the same headings.
    const heads = ({ rows }) => [...(rows.get(Math.min(...rows.keys()))?.values() || [])].map((c) => c.v).join('|'), summed = all.filter((s) => totalled(s.rows)).map(heads)
    const found = all.map((s) => ({ name: s.name, more: summed.some((h) => h !== heads(s)) ? null : lacking(s.rows, require('./wish.cjs').totals(made.asked)) })).filter((x) => x.more)
    return found.length ? `has no totals, although the request asks for them. Add ${found.slice(0, 4).map(({ name, more }) => `in row ${more.row}${all.length > 1 ? ` on the sheet "${name}"` : ''}: ${letter(more.label)}${more.row} Total, ${more.cols.slice(0, 8).map((c) => `${letter(c)}${more.row} =SUM(${letter(c)}${more.row - more.count}:${letter(c)}${more.row - 1})`).join(', ')}`).join('; ')}` : ''
  }
  const live = FORMULAS.test(about) && !/\b(?:no|without|not) (?:\w+ ){0,2}formulas?\b/i.test(about)
  if (!live && (!TOTALS.test(about) || /\b(?:no|without|not) (?:any )?(?:totals?|sums?)\b/i.test(about))) return ''
  const has = book(file)
  if (!has || has.formulas) return ''
  if (live) return 'holds no formula, although the request asks for formulas. A formula reads only cells of a workbook, never a database, .parquet or .csv file. So write the file once more with one script: first the source rows on sheets of their own, such as Data, then the results as formulas over them, such as =SUM(Data!C2:C121) or =SUMIF(Data!D2:D121,0,Data!C2:C121)'
  const sheets = require('./coverage.cjs').xlsx(file), rows = sheets.flat()
  if (rows.some((r) => r.some((c) => ADDED.test(String(c)))) || rows.filter((r) => r.filter((c) => /^-?\d[\d.,]*$/.test(String(c).trim())).length).length < 2) return ''
  return 'has no totals, although the request asks for them. Add them as formulas such as =SUM(B2:B4), with a label'
}
// Every table of a file with the place of each cell: [{ name, rows: Map(row number, Map(column number, { v, f })) }]
// The text between the tags of an Office file. Some programs write "ü" as "&#252;" and "€" as "&#8364;".
const SIGN = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(lt|gt|quot|apos|amp));/gi, (all, n, x, name) => { const code = n ? +n : parseInt(x, 16); return name ? SIGN[name.toLowerCase()] : code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all })
function grids(file) {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.csv' || ext === '.tsv') {
    const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), first = value.split('\n')[0]
    const rows = split(value, ext === '.tsv' ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',')
    return [{ name: '', rows: new Map(rows.map((r, i) => [i + 1, new Map(r.map((v, c) => [c + 1, { v: v.trim(), f: false }]).filter((x) => x[1].v))])) }]
  }
  const z = unzip(file)
  if (!z) return []
  const shared = [...z.read('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]))
  const goes = new Map([...z.read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]*)"/.exec(m[0])?.[1], /\bTarget="\/?(?:xl\/)?([^"]*)"/.exec(m[0])?.[1]]))
  return [...z.read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].slice(0, 40).map((m) => {
    let wide = 0, spaces = false
    const rows = new Map(), xml = z.read('xl/' + goes.get(/\br:id="([^"]*)"/.exec(m[0])?.[1]))
    // An empty row closes itself, <row r="1"/>. With it the next row was taken for row 1, and every address that was told from there on was wrong.
    for (const r of [...xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].filter((m) => m[2]).slice(0, 5000)) {
      const row = new Map()
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = [...(/\br="([A-Z]+)/.exec(c[1])?.[1] || '')].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0), raw = /<v>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1]
        const whole = String((/\bt="s"/.test(c[1]) ? shared[raw] : /\bt="inlineStr"/.test(c[1]) ? plain(c[2] || '') : raw && plain(raw)) ?? ''), v = whole.trim(), f = /<f[\s>/]/.test(c[2] || '')
        if (at > wide) wide = at
        if (whole && !v) spaces = true
        if (at && (v || f)) row.set(at, { v, ...(whole !== v && { whole }), f, x: f ? plain(/<f\b[^>]*>([^<]*)<\/f>/.exec(c[2])?.[1] || '') : '', ...(/<f\b[^>]*\bt="array"/.test(c[2] || '') && { a: true }), ...(!f && /\bt="(?:s|inlineStr)"/.test(c[1]) && { t: true }), s: Number(/\bs="(\d+)"/.exec(c[1])?.[1] || 0) })
      }
      if (row.size) rows.set(Number(/\br="(\d+)"/.exec(r[1])?.[1]), row)
    }
    return { name: plain(/\bname="([^"]*)"/.exec(m[0])?.[1] || ''), rows, wide, spaces, ...(!/<(?:c|drawing)\b/.test(xml) && { bare: true }) }
  })
}
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
// The total was written into the row of the last entry. Told only that the sum is off, a model changes the total.
function covered(file, folder, sheets) {
  const here = sheets.flatMap(({ rows }) => [...rows.values()].map((r) => new Set([...r.values()].map((o) => o.v.toLowerCase()))))
  for (const source of folder ? beside(file, folder) : []) try {
    for (const [head, ...rows] of table(source)) {
      const cells = (r) => r.map((v) => String(v ?? '').trim().toLowerCase()).filter((v) => v && !/^\d{4}-\d\d-\d\d/.test(v)).map((v) => (Number.isNaN(digits(v)) ? v : String(Number(v))))
      const gone = rows.filter((r) => { const c = cells(r); return c.length >= 2 && !here.some((h) => c.every((v) => h.has(v))) })
      if (head && rows.length >= 3 && gone.length && gone.length <= 2) return `, because the row "${gone[0].join(', ')}" of ${path.basename(source)} is not in the file. The total was written over it. Keep the total, write that row too, and put the total one row further down (ws.max_row + 1)`
    }
  } catch {}
  return '. If the total was written over the last entry, put it one row further down'
}
// "Put the result in F3", "make H2 to S28 green", "in columns K and L", "starting in H": a number there stands where the person wants it, also beside the table.
const CELLS = /(?<![\p{L}\d_.$])\$?([A-Z]{1,3})\$?(\d{1,7})(?:\s*(?::|-|–|to|through|bis)\s*\$?([A-Z]{1,3})\$?(\d{1,7}))?(?![\p{L}\d_])/giu
const COLUMNS = /\b(?:[Cc]olumns?|[Ss]palten?)\s+((?:[A-Z]{1,3}|[a-z])(?![\p{L}\d_])(?:\s*(?:[,:–-]|and|to|und|bis)\s*(?:[A-Z]{1,3}|[a-z])(?![\p{L}\d_]))*)/gu
const ONWARD = /\b(?:[Ss]tart|[Bb]egin)\w*\s+(?:in|at|from)\s+(?:column\s+|cell\s+)?\$?([A-Z]{1,3})\$?\d*(?![\p{L}\d_])/gu
function placed(asked) {
  const text = String(asked || ''), n = (s) => [...s.toUpperCase()].reduce((sum, x) => sum * 26 + x.charCodeAt(0) - 64, 0), within = (x, a, b) => x >= Math.min(a, b) && x <= Math.max(a, b)
  const cells = [...text.matchAll(CELLS)].map(([, a, r, b = a, q = r]) => [n(a), n(b), +r, +q]), onward = [...text.matchAll(ONWARD)].map((m) => n(m[1]))
  const columns = [...text.matchAll(COLUMNS)].flatMap((m) => m[1].split(/\s*(?:,|and|und)\s*/).map((s) => s.match(/[A-Z]{1,3}\b|\b[a-z]\b/g).map(n))).map((x) => [x[0], x.at(-1)])
  return (col, row, end) => cells.some(([a, b, r, q]) => within(col, a, b) && within(row, r, q)) || columns.some(([a, b]) => within(col, a, b)) || onward.some((a) => a > end && col >= a)
}
// A typed total that is not the sum of its column, and a number that landed beside the table.
function miscounted(file, folder, asked, twin, had) {
  const out = [], sheets = grids(file), num = (c) => (c && !c.f && /^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(c.v) ? Number(c.v) : NaN)
  const wanted = placed(asked), old = (() => { try { return twin ? grids(twin) : [] } catch { return [] } })()
  for (const { name, rows } of sheets) {
    const where = sheets.length > 1 ? ` on the sheet "${name}"` : '', top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v)).length >= 2)
    for (const { at, col, said, sum, from, to } of require('./sheet-sums.cjs').mistyped(rows))
      out.push(`says ${said} as the total in ${letter(col)}${at}${where}, but ${letter(col)}${from} to ${letter(col)}${to} add up to ${sum}${said > sum ? covered(file, folder, sheets) : ''}`)
    // "$36.00" typed as text: Excel shows it and cannot count with it.
    const words = [...rows].flatMap(([r, row]) => [...row].filter(([, c]) => !c.f && r !== top?.[0] && /^\s*-?(?:[$€£¥]|USD|EUR|GBP)\s?-?\d[\d,.]*\s*$|^\s*-?\d[\d,.]*\s?(?:[$€£]|USD|EUR|GBP)\s*$/.test(c.v)).map(([c]) => letter(c) + r))
    if (words.length >= 2 && /\.xlsx$/i.test(file)) out.push(`has amounts of money as text in ${few(words, 5)}${where}, so nothing can be added up with them. Write plain numbers there and set the money look with number_format`)
    if (!top) continue
    // 3200.00 as text under "Amount": a script that copies a .csv writes every number that way, and each sum over them is 0.
    const typed = words.length ? [] : require('./sheet-extras.cjs').texts(rows, top[0])
    if (typed.length >= 2) out.push(`has the numbers under "${top[1].get(typed[0][1])?.v}" as text (${few(typed.map(([r, c]) => letter(c) + r), 5)}${where}), so every sum over them is 0. Write them with float(...) or as plain numbers`)
    const named = [...top[1].keys()], end = Math.max(...named), before = old.find((s) => s.name === name)?.rows
    for (const [at, row] of rows) for (const [col, cell] of row)
      if (at > top[0] && col > end && !Number.isNaN(num(cell)) && !wanted(col, at, end) && !before?.get(at)?.has(col) && [...rows.values()].filter((r) => r.has(col)).length <= 2) out.push(`has ${cell.v} in ${letter(col)}${at}${where}, beside the table in a column without a name. Put it into the cell where it belongs and empty this one`)
  }
  out.push(...headless(file, sheets).filter((s) => !had(columnsOf(s))))
  return out.slice(0, 4)
}
// Whole columns of numbers with an empty cell above them, beside others that have a heading: nobody can say what they are.
function headless(file, sheets) {
  if (!/\.xlsx$/i.test(file)) return []
  return sheets.flatMap(({ name, rows }) => {
    const top = [...rows].find(([, r]) => [...r.values()].filter((o) => o.t && /\p{L}/u.test(o.v)).length >= 2)
    if (!top) return nameless(name, rows, sheets.length)
    const heads = [...top[1]].filter(([, o]) => o.v).map(([c]) => c), body = [...rows].filter(([r]) => r > top[0]), under = [...body.slice(0, 1)].flatMap(([, r]) => [...r]).filter(([, o]) => /^-?\d+(?:\.\d+)?$/.test(o.v) || o.f).map(([c]) => c)
    const bare = under.filter((c) => c > 1 && !heads.includes(c) && body.filter(([, r]) => r.get(c)?.v || r.get(c)?.f).length > Math.max(1, body.length * 0.6))
    // One heading over several columns leaves the others empty on purpose.
    if (!bare.length || heads.length < 2 || body.length < 2 || joined(file, top[0])) return []
    // Eight headings over nine values: an empty column of the file that was read came along ("Unnamed: 3"). Each value behind it stood under the heading of its neighbour, and
    // "Write what they are into I1" would have named the last one only (issue 225).
    const empty = heads.filter((c) => !body.some(([, r]) => r.get(c)?.v || r.get(c)?.f)), last = Math.max(...heads)
    if (bare.length === 1 && empty.length === 1 && bare[0] === last + 1 && body.length > 2 && empty[0] > 1 && heads.filter((c) => c > empty[0]).every((c) => body.filter(([, r]) => r.get(c)?.v || r.get(c)?.f).length > body.length * 0.6))
      return [`has numbers without a heading in the column ${letter(bare[0])}${sheets.length > 1 ? ` on the sheet "${name}"` : ''} (${letter(bare[0])}${body[0][0]} is ${body[0][1].get(bare[0]).v}), because its values stand one column too far to the right: ${letter(empty[0])}, "${top[1].get(empty[0]).v}", is empty, and ${letter(empty[0] + 1)}${body[0][0]}, under "${top[1].get(empty[0] + 1)?.v || ''}", holds ${body[0][1].get(empty[0] + 1)?.v || 'the next one'}. An empty column came along into the rows, such as "Unnamed: ${empty[0] - 1}" of a sheet that was read. Leave it out, and check that every row has one value for each heading`]
    return [`has numbers without a heading in the column${bare.length > 1 ? 's' : ''} ${bare.map(letter).join(' and ')}${sheets.length > 1 ? ` on the sheet "${name}"` : ''} (${bare.slice(0, 3).map((c) => `${letter(c)}${body[0][0]} is ${body[0][1].get(c).v}`).join(', ')}). Write what they are into ${bare.map((c) => letter(c) + top[0]).join(' and ')}`]
  })
}
// Three houses with five amounts each from row 1 on, and no headings at all.
function topless(sheets, asked) {
  if (/\b(?:no|without|skip|omit|drop|remove)\b[^.\n]{0,20}\bhead(?:er|ing)s?\b|\bohne\b[^.\n]{0,20}(?:überschrift|kopfzeile)/i.test(asked)) return ''
  for (const { name, rows } of sheets) {
    const all = [...rows].filter(([, r]) => [...r.values()].some((o) => o.v || o.f)).sort((a, b) => a[0] - b[0]), full = ([, r]) => /\p{L}{2}/u.test(r.get(1)?.v || '') && [...r].filter(([c]) => c > 1).length > 1 && [...r].every(([c, o]) => c === 1 || o.f || /^-?\d+(?:\.\d+)?$/.test(o.v))
    // "Year, 2024, 2025, 2026" are headings too, although they are numbers.
    const [first] = all, years = first && [...first[1]].filter(([c]) => c > 1).every(([, o], i, a) => !o.f && Number.isInteger(+o.v) && (!i || +o.v === +a[i - 1][1].v + 1))
    if (all.length < 2 || years || !full(all[0]) || !full(all[1]) || all[0][1].size !== all[1][1].size) continue
    const cols = [...all[0][1].keys()]
    return `has no headings${sheets.length > 1 ? ` on the sheet "${name}"` : ''}: the table begins at once with "${all[0][1].get(1).v}" in row ${all[0][0]}, so nobody can say what the numbers in ${letter(cols[1])} to ${letter(cols.at(-1))} are. Write the file again with the headings side by side in the first row and the rows below them, and move the formulas down with them`
  }
  return ''
}
// "Property" alone in row 1, the amounts of three houses below it, and under those "Annual Net Income", "Cap Rate" and "Rank" in column A: the
// headings were written one below the other, and the rows of data over most of them.
function nameless(name, rows, sheets) {
  const all = [...rows].filter(([, r]) => [...r.values()].some((o) => o.v || o.f)).sort((a, b) => a[0] - b[0]), full = ([, r]) => [...r.values()].filter((o) => /^-?\d+(?:\.\d+)?$/.test(o.v) || o.f).length >= 2 && /\p{L}/u.test(r.get(1)?.v || '')
  const at = all.findIndex(full), body = all.filter(full), single = ([, r]) => { const has = [...r.values()].filter((o) => o.v || o.f); return has.length === 1 && has[0] === r.get(1) && /\p{L}/u.test(has[0].v) ? has[0].v.trim() : '' }
  if (at !== 1 || body.length < 2 || !single(all[0])) return []
  const [r, row] = body[0], cols = [...row].filter(([c, o]) => c > 1 && (o.v || o.f)).map(([c]) => c), after = all.slice(all.indexOf(body.at(-1)) + 1).map(single).filter(Boolean)
  return [`has no heading above the columns ${letter(cols[0])} to ${letter(cols.at(-1))}${sheets > 1 ? ` on the sheet "${name}"` : ''}, so nobody can say what the numbers are${after.length > 1 ? `. ${few(after.map((s) => `"${s.slice(0, 40)}"`), 5)} stand below each other in column A, as if they were rows` : ''}. The headings belong side by side in row ${r - 1}, ws.cell(row=${r - 1}, column=i, value=heading), and column A holds only the names below them`]
}
const joined = (file, row) => { const book = unzip(file); return !book || (book.names || []).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).some((n) => new RegExp(`<mergeCell ref="[A-Z]+${row}:`).test(book.read(n) || '')) }
// What a workbook brought along is no fault of this job (issue 380): a column of numbers without a heading, and formulas that count with an empty cell.
// Only who wants mistakes found or gaps filled hears of them. origins: the workbooks it may come from, which are looked at once there is something to compare.
const MISTAKES = /\b(?:fix|repair|correct|check|review|audit|wrong|errors?|mistakes?|broken|problems?|issues?|clean|fill|missing|empty|blank|complete)\w*\b/i
const NOTHING = 'counts with a cell that holds no number', columnsOf = (s) => s.replace(/ \([A-Z]+\d+ is .*/, '')
const bookOf = (sheets) => (sheets.length < 40 ? new Map(sheets.map((s) => [s.name.toLowerCase(), Object.assign(s.rows, { sheet: s.name })])) : null)
const sumKey = (name, bad) => [name, bad.here, bad.x, bad.what].join('\n')
function brought(file, origins, asked) {
  let known
  return (key) => {
    if (!known) {
      known = new Set()
      if (!MISTAKES.test(asked)) for (const f of origins) try {
        if (!/\.xls[xm]$/i.test(f) || path.resolve(f) === path.resolve(file) || fs.statSync(f).size > 3e6) continue
        const sheets = grids(f), book = bookOf(sheets)
        for (const s of headless(f, sheets)) known.add(columnsOf(s))
        for (const { name, rows } of sheets) for (const bad of require('./sheet-sums.cjs').check(rows, name, book)) known.add(sumKey(name, bad))
      } catch {}
    }
    return known.has(key)
  }
}
// Formulas that add up the wrong cells, each with the right one where that is certain. And cells that show an error.
function missummed(file, asked, had) {
  const found = new Map(), put = [], typed = [], say = (key, one) => found.set(key, [...(found.get(key) || []), one]), sheets = grids(file)
  // grids shows the first 40 sheets, so of a longer book nobody knows here which ones are missing.
  const book = bookOf(sheets), strict = require('./sheet-sums.cjs').sourced(asked)
  for (const { name, rows } of sheets) {
    const where = sheets.length > 1 ? ` on the sheet "${name}"` : ''
    for (const [r, row] of rows) for (const [c, { v, f }] of row) if (f && /^#(?:REF|DIV\/0|VALUE|NAME|N\/A|NUM|NULL)/.test(v)) say('shows an error', `${letter(c)}${r}${where} (${v})`)
    if (book && !/\b(?:values only|as (?:plain |fixed )?values|(?:no|without|remove|replace)(?: \w+){0,2} formulas?|formulas? (?:to|into|with) (?:plain |fixed )?values)\b/i.test(asked)) typed.push(...require('./sheet-sums.cjs').typedOver(rows, book).map((o) => ({ ...o, where })))
    for (const bad of require('./sheet-sums.cjs').check(rows, name, book, strict)) {
      if (bad.what.startsWith(NOTHING) && had(sumKey(name, bad))) continue
      if (bad.right && bad.right !== bad.x) put.push(`${bad.here}${where} =${bad.right}`)
      if (bad.only) put.push(`${bad.here}${where} =${bad.only} ${bad.when || 'if only this name is meant'}`)
      // One line for all of them: with a line for each name the right formulas behind the last one were cut off.
      if (/^stands beside "/.test(bad.what)) say('does not add up the rows of its name', `${bad.here}${where} (=${bad.x}) ${bad.what}`)
      else say(bad.what, `${bad.here}${where} ${bad.cells ? `is =${bad.x} without ${bad.cells.join(', ')}${bad.title ? ` ("${bad.title}")` : ''}, which is right only if it does not belong in this sum` : `(=${bad.x})`}`)
    }
  }
  const out = [...found].map(([what, all]) => `has ${all.length > 1 ? all.length + ' cells' : 'a cell'} where the formula ${what}: ${few(all, 3)}`)
  if (typed.length) out.push(`has ${typed.length > 1 ? 'fixed numbers' : 'a fixed number'} where a formula belongs, so nothing follows when an amount changes: ${few(typed.map((o) => `${o.here}${o.where} (${o.v}, "${o.name}"${o.is === undefined ? '' : `, and its rows add up to ${o.is}`})`), 3)}. Write there: ${few(typed.map((o) => `${o.here}${o.where} =${o.right}`), 16)}`)
  if (book) out.push(...require('./sheet-units.cjs').partial(sheets, asked), ...(require('./sheet-units.cjs').monthly(sheets).length ? require('./sheet-units.cjs').monthly(sheets) : require('./sheet-units.cjs').contrary(sheets, asked)))
  if (put.length) out[0] += `. The right formula${put.length > 1 ? 's are' : ' is'}: ${few(put, 16)}`
  return out
}
// The price of one piece added up as if it were the amount. True when a column makes exactly the sum of all prices of the source.
const PRICE = /\bprice|\brate\b|per (?:unit|piece|hour|item)|unit ?cost|preis|tarif/i, PIECES = /quantit|\bqty\b|pieces?\b|units?\b|hours?\b|count\b|menge|st(?:ü|ue)ck|anzahl/i, AMOUNT = /revenue|amount|sales|total|value|turnover|umsatz|betrag|\bsum\b|earned|income/i
const table = (file) => {
  if (/\.xlsx$/i.test(file)) return grids(file).map(({ rows }) => [...rows.values()].map((r) => { const row = []; for (const [c, o] of r) row[c - 1] = o.v; return row }))
  const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), first = value.split('\n')[0]
  return [split(value, /\.tsv$/i.test(file) ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',')]
}
const digits = (v) => (/^\s*-?\d+(?:\.\d+)?(?:e-?\d+)?\s*$/i.test(String(v ?? '')) ? Number(v) : NaN)
// The tables that were in the folder before this file was made.
const beside = (file, folder) => { try { return fs.readdirSync(folder).filter((f) => /\.(?:csv|tsv|xlsx)$/i.test(f) && !f.startsWith('~$') && path.resolve(folder, f) !== path.resolve(file)).map((f) => path.join(folder, f)).filter((f) => { const s = fs.statSync(f); return s.size < 1e6 && s.mtimeMs < fs.statSync(file).birthtimeMs }).slice(0, 12) } catch { return [] } }
function unpriced(file, folder) {
  const near = beside(file, folder)
  let made
  for (const source of near) try {
    for (const [head, ...rows] of table(source)) {
      const p = head?.findIndex((h) => PRICE.test(h)) ?? -1, q = head?.findIndex((h, i) => i !== p && PIECES.test(h) && !PRICE.test(h)) ?? -1
      if (p < 0 || q < 0) continue
      const both = rows.map((r) => [digits(r[p]), digits(r[q])]).filter(([a, b]) => !Number.isNaN(a) && !Number.isNaN(b)), one = both.reduce((n, [a]) => n + a, 0), all = both.reduce((n, [a, b]) => n + a * b, 0)
      if (both.length < 3 || Math.abs(all - one) < 0.01) continue
      for (const [top, ...body] of (made ??= table(file))) for (const [k, name] of (top || []).entries()) {
        if (!AMOUNT.test(name || '') || PRICE.test(name) || PIECES.test(name)) continue
        const sums = (r) => r.some((c) => /^\W*(?:(?:sub|grand|overall) ?)?totals?\b/i.test(c || '')), of = (rs) => rs.map((r) => digits(r[k])).filter((n) => !Number.isNaN(n)), list = of(body.filter((r) => !sums(r)))
        if (list.length >= 2 && [list.reduce((a, b) => a + b, 0), ...of(body.filter(sums))].some((n) => Math.abs(n - one) < 0.006)) return `has ${+one.toFixed(2)} in all under "${name}", which is only the column "${head[p]}" of ${path.basename(source)} added up, the price of one piece. The amount of a row is ${head[p]} × ${head[q]}, together ${+all.toFixed(2)}`
      }
    }
  } catch {}
  return ''
}
// ws.title = "…" gives the tab another name. The sheet is still there, with what stood in it. A library that writes the whole file anew
// takes its own name and fewer formats, and that is a loss.
function renamed(old, file) {
  const [was, now] = [grids(old), grids(file)], words = ({ rows }) => { const n = new Map(); for (const r of rows.values()) for (const c of r.values()) if (!c.f) n.set(c.v, (n.get(c.v) || 0) + 1); return n }
  const look = (f) => (unzip(f)?.read('xl/styles.xml').match(/<xf /g) || []).length
  if (was.length > now.length || look(file) < look(old)) return []
  // A new name and new tabs beside it, in one step.
  if (was.length < now.length) { const free = now.filter((x) => !was.some((s) => s.name === x.name)).map((x) => words(x)); return was.filter((s) => !now.some((x) => x.name === s.name)).filter((s) => { const own = [...words(s)], all = own.reduce((n, [, k]) => n + k, 0), at = all ? free.findIndex((has) => own.reduce((n, [v, k]) => n + Math.min(k, has.get(v) || 0), 0) >= all * 0.95) : -1; if (at >= 0) free.splice(at, 1); return at >= 0 }).map((s) => s.name) }
  return was.filter((s, i) => { let all = 0, left = 0; const has = words(now[i]); for (const [v, n] of words(s)) (all += n), (left += Math.min(n, has.get(v) || 0)); return !was.some((x) => x.name === now[i].name) && !/^Sheet1?$/.test(now[i].name) && left >= Math.max(1, all * 0.95) }).map((s) => s.name)
}
// Less than half of what the old workbook held stands in this one, and most of its headings or of the names below them, or every sheet, are gone:
// it is another one and not a changed one. New numbers beside the same names are the old workbook brought up to date.
function another(old, file) {
  const word = (v) => v[0] !== '=' && /\p{L}/u.test(v), [was, now] = [old, file].map((f) => {
    const sheets = grids(f), tables = sheets.map(({ rows }) => [...rows.values()].map((r) => [...r.values()].map((c) => (c.f ? '=' + c.x : c.v).toLowerCase())))
    const all = new Set(tables.flat(2)), heads = new Set(tables.flatMap((t) => t.find((r) => r.filter(word).length > 1) || []))
    return { all, heads, names: new Set([...all].filter((v) => word(v) && !heads.has(v))), sheets: new Set(sheets.map((s) => s.name.toLowerCase())) }
  }), left = (k) => [...was[k]].filter((v) => now[k].has(v)).length * 2
  return left('all') < was.all.size && (left('heads') <= was.heads.size || left('names') < was.names.size || !left('sheets'))
}
const few = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '')
const BLANK = /\b(?:empty|blank|leave (?:it|them|out)|if (?:any|known|there)|optional|template|to fill in)\b/i

function split(value, mark) {
  const rows = []
  let row = [], cell = '', open = false
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (open) { if (c === '"') { if (value[i + 1] === '"') (cell += '"'), i++; else open = false } else cell += c }
    else if (c === '"' && !cell) open = true
    else if (c === mark) row.push(cell), (cell = '')
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) row.push(cell), rows.push(row)
  return rows.filter((r) => r.length > 1 || r[0]?.trim())
}
// A zero byte in the middle of text. UTF-16 has them everywhere and is fine.
const holed = (b) => b.includes(0) && !(b[0] === 0xff && b[1] === 0xfe) && !(b[0] === 0xfe && b[1] === 0xff)
// "The flat is Alder 3" in every row: a piece of the sentence came along, and no other file knows the thing by that name.
function carried(values, name) {
  const all = values.map((v) => String(v ?? '').trim()).filter(Boolean)
  if (all.length < 3 || all.length < values.length * 0.8 || new Set(all).size < 3) return ''
  const words = all[0].split(/\s+/)
  let n = 0
  while (n < words.length - 1 && all.every((v) => v.split(/\s+/)[n] === words[n] && v.split(/\s+/).length > n + 1)) n++
  const same = words.slice(0, n).join(' ')
  if (!/(?:^|\s)(?:is|are|was|were|named|called)$|[:=]$/i.test(same) || all.some((v) => v.length > 90)) return ''
  return `has the words "${same}" before every ${name}, so it does not match the same thing in other files: keep only the value itself, such as "${words.slice(n).join(' ')}"`
}
// A sheet with a title above its columns: the row with the names was read as if it were data.
const bareName = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
function headed(head, rows) {
  const names = new Set(head.map(bareName).filter((n) => /\p{L}{2}/u.test(n)))
  const at = rows.findIndex((r) => { const n = head.filter((_, i) => names.has(bareName(r[i]))).length; return n >= 2 && n >= head.length * 0.4 })
  // The names of another source: "e-mail" and "Ticket" in a table with "buyer_mail" and "ticket_type".
  const words = [...new Set(head.flatMap((h) => [bareName(h), ...String(h ?? '').split(/[^\p{L}\p{N}]+|(?<=\p{Ll})(?=\p{Lu})/u).map(bareName)]))].filter((w) => /^\p{L}{4,}$/u.test(w))
  const like = at >= 0 || head.length < 3 ? -1 : rows.findIndex((r) => {
    const cells = r.map((v) => String(v ?? '').trim()).filter(Boolean)
    if (cells.length < 3 || cells.some((v) => /\d/.test(v) || v.length > 30)) return false
    const n = new Set(cells.map(bareName).filter((c) => words.some((w) => c === w || (c.length >= 4 && c.includes(w)) || (c.length >= 4 && w.includes(c))))).size
    return n >= 3 && n >= cells.length * 0.6
  })
  if (like >= 0 && rows.length > 1) return `has a row of column names among its data (row ${like + 1}: ${few(rows[like].map((v) => String(v ?? '').slice(0, 30)), 6)}): one source has its own line with names there, so take that line as the header of that source and read its columns by name`
  return at < 0 ? '' : `has a row of column names among its data (row ${at + 1}: ${few(rows[at].map((v) => String(v ?? '').slice(0, 30)), 6)}): in one source the names stand further down, so take that line as the header there and read its columns by name`
}
// Text and tables that reach beyond the edge of their slide. A picture may do that on purpose.
function offSlide(file) {
  const z = unzip(file), size = /<p:sldSz\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(z?.read('ppt/presentation.xml') || '')
  if (!size) return ''
  let right = 0, low = 0
  const [w, h] = [Number(size[1]), Number(size[2])], out = [], number = (n) => Number(/(\d+)\.xml$/.exec(n)[1])
  for (const n of z.names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => number(a) - number(b))) {
    // Parts of a group count from the corner of the group and not of the slide.
    let slide = z.read(n)
    for (let old = ''; old !== slide; ) slide = (old = slide).replace(/<p:grpSp>(?:(?!<p:grpSp>)[\s\S])*?<\/p:grpSp>/g, '')
    const parts = slide.match(/<p:(sp|graphicFrame)>[\s\S]*?<\/p:\1>/g) || []
    const wide = parts.filter((x) => {
      const at = /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(x)
      if (!at || !/<a:t>[^<]*\S/.test(x) || /<[ap]:xfrm\b[^>]*\brot=/.test(x)) return false
      // The rows of a table say how high it really is.
      const [l, t, cx, cy] = at.slice(1).map(Number), rows = [...x.matchAll(/<a:tr\b[^>]*\bh="(\d+)"/g)].reduce((a, m) => a + Number(m[1]), 0)
      right = Math.max(right, l + cx); low = Math.max(low, t + Math.max(cy, rows))
      return l < -w * 0.02 || t < -h * 0.02 || l + cx > w * 1.02 || t + Math.max(cy, rows) > h * 1.02
    })
    if (wide.length) out.push(`slide ${number(n)}: ${wide.map((x) => /<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(x)?.[1] || 'a text').join(', ')}`)
  }
  if (!out.length) return ''
  // python-pptx starts with the old 4:3 size. Whoever plans for a wide slide has to say so in the file.
  const wide = w < 12e6 && right <= 12192000 * 1.02 && low <= 6858000 * 1.02
  return `has text or tables that reach beyond the edge of the slide, where nobody sees them (${few(out, 5)}). ` +
    (wide ? `They were placed for a slide of 13.33 x 7.5 inches, but the slides of this file are ${(w / 914400).toFixed(2)} x ${(h / 914400).toFixed(2)}. Put prs.slide_width = Inches(13.333) and prs.slide_height = Inches(7.5) directly after prs = Presentation() and make the file again`
      : `A slide is ${(w / 914400).toFixed(2)} x ${(h / 914400).toFixed(2)} inches: move or shrink these parts, or spread them over more slides, and make the file again`)
}
// "4.2 years (54 months)": the same time said twice, and 4.2 years are about 50 months. Days are left out, since a week may mean 5 working days.
const SPANS = [['years?|yrs?', 'months?', 12], ['hours?|hrs?', 'minutes?|mins?', 60], ['minutes?|mins?', 'seconds?|secs?', 60]]
function uneven(text) {
  for (const [big, small, times] of SPANS) for (const m of String(text).matchAll(new RegExp(`(?<![\\d.,–-]|(?:to|and|or|bis|–|-) )(\\d+(?:\\.\\d+)?)[ -](?:${big})\\s*(?:\\(|= ?)(?:(?:about|around|or|i\\.e\\.|approx\\.?|~|≈|=) ?)?(\\d+(?:\\.\\d+)?)[ -](?:${small})(?=\\)|[.,;]|\\s*$)`, 'gim'))) {
    const [, a, b] = m, one = (s) => (s.includes('.') ? 10 ** -s.split('.')[1].length : 1), slack = (a.includes('.') ? (one(a) * times) / 2 : 0) + one(b)
    if (Math.abs(a * times - b) > slack + 1e-9) return `says "${m[0].trim()}${m[0].includes('(') ? ')' : ''}", but ${a} times ${times} is ${+(a * times).toFixed(1)}. Take the value that the request or the source gives, and work out the other one from it`
  }
  return ''
}
// All lines of a slide went into its title: they run over the line below it and out of the slide.
function crammed(file) {
  const z = unzip(file), number = (n) => Number(/(\d+)\.xml$/.exec(n)[1]), out = []
  for (const n of (z?.names || []).filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => number(a) - number(b))) for (const [s] of z.read(n).matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const lines = /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/.test(s) ? s.split('</a:p>').map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('').trim()).filter(Boolean) : []
    if (lines.length > 3 || (lines.length > 2 && lines.join('').length > 90)) out.push(`slide ${number(n)} ("${plain(lines[0]).slice(0, 50)}" and ${lines.length - 1} more lines)`)
  }
  return out.length ? `has a whole list inside of a title, where it runs over the other parts: ${few(out, 4)}. Keep one line in the title and put the others into the text box below it, each as a paragraph of its own` : ''
}
// "['Revenue Stream', 'Year 1']" in one cell: a list of the script went in as one piece, and the table shows code.
function coded(file) {
  const z = unzip(file), CODE = /^\s*(?:\[\s*(?:\[\s*)?(?:'[^']*'|"[^"]*"|-?\d[\d.]*|None)\s*,[\s\S]*\]|\{\s*(?:'[^']*'|"[^"]*")\s*:[\s\S]*\})\s*$/, cells = []
  for (const n of (z?.names || []).filter((x) => /^(?:ppt\/slides\/slide\d+|word\/document)\.xml$/.test(x))) for (const [c] of z.read(n).matchAll(/<([aw]):tc\b[^>]*>[\s\S]*?<\/\1:tc>/g)) cells.push(plain([...c.matchAll(/<[aw]:t\b[^>]*>([^<]*)<\/[aw]:t>/g)].map((m) => m[1]).join('')))
  const bad = cells.filter((c) => CODE.test(c))
  return bad.length ? `shows the code of a list in ${bad.length > 1 ? bad.length + ' cells' : 'a cell'} of a table, such as "${bad[0].slice(0, 60)}". Give every value a cell of its own` : ''
}
// What a person fills in by hand keeps its empty rows, also where the request calls it a tracker or a sign-in sheet.
const BY_HAND = /\b(?:sign[- ]?(?:in|up|off|out)|log ?(?:books?|sheets?)|trackers?|planners?|checklists?|rota|roster|time ?sheets?|attendance|calendar)\b/i, SIGNED = /^(?:signature|signed|sign here|initials|unterschrift|firma)\b/i
// "Region | Revenue ($K) | YoY Growth" and no row below it (issue 423). One row alone is also a band of figures, longer texts side by side, or the line for a name and an address.
const FIGURE = /^[~<>≈+±−-]?\s*[$€£¥]?\s*\d[\d.,]*\s*(?:%|\p{L}{1,12})?\+?$/u, LINE = /^(?:name|date|phone|e-?mail|address|prepared (?:by|for)|page)\b/i
function hollow(cells, rows, word) {
  const heads = cells.filter(Boolean)
  if (heads.length < 2 || cells.some((c) => SIGNED.test(c))) return ''
  if (rows === 1 && (heads.length < (word ? 3 : 2) || heads.every((c) => LINE.test(c)) || heads.some((c) => c.length > 40 || /[@|]|[.:]$/.test(c) || (FIGURE.test(c) && !/^(?:19|20)\d\d$/.test(c))))) return ''
  return heads.slice(0, 6).join(', ')
}
// "## Risks" and "**Goal**" in a Word file or on a slide: marks of a text file, which nothing turns into a look there. And a table with several empty
// rows, because the script made the rows first and then added the filled ones below them.
function rawMarks(file, form) {
  const z = unzip(file), marks = [], empty = [], bare = [], twice = [], glued = [], word = (x) => plain([...x.matchAll(/<[aw]:t(?: [^>]*)?>([^<]*)<\/[aw]:t>/g)].map((m) => m[1]).join(''))
  for (const n of (z?.names || []).filter((x) => /^(?:ppt\/slides\/slide\d+|word\/document)\.xml$/.test(x))) {
    const xml = z.read(n)
    if (!xml || xml.length > 5e6) continue
    for (const [p] of xml.matchAll(/<([aw]):p[ >][^]*?<\/\1:p>/g)) { const s = word(p).trim(); if (/^#{2,6} \S|^# \p{Lu}|(?<![\w*])\*\*(?=\S)[^*\n]{1,200}\S\*\*(?![\w*])|^\|(?: ?:?-{2,}:? ?\|)+$/u.test(s)) marks.push(s)
      // A point of a list that brings the dash of the notes along: "• - 8 years".
      else if (/^[-•*–] \S/.test(s) && !/^[-–] ?[$€£]?\d[\d.,]*%?$/.test(s) && /<w:numPr>(?!\s*<w:ilvl[^>]*\/>\s*<w:numId w:val="0")|<w:pStyle w:val="List(?:Bullet|Number)\d?"|<a:buChar\b/.test(p)) twice.push(s)
      // Name, place and email went into one line, one run behind the other: "Jordan EllisLocation: Austin".
      const runs = [...p.matchAll(/<([aw]):r[ >][^]*?<\/\1:r>|<a:br\b/g)].map(([r]) => plain([...r.matchAll(/<[aw]:t(?: [^>]*)?>([^<]*)<|<(?:w:br|w:cr|w:tab|a:br)\b/g)].map((m) => m[1] ?? ' ').join('')))
      const i = runs.findIndex((r, k) => k && r.length > 5 && runs[k - 1].length > 5 && /[\p{Ll}\d]$/u.test(runs[k - 1]) && /^\p{Lu}\p{Ll}/u.test(r) && /\s/.test(runs[k - 1].trim() + r.trim()))
      if (i > 0) glued.push(runs[i - 1].slice(-25) + runs[i].slice(0, 25)) }
    if (form) continue
    const tables = [...xml.matchAll(/<([aw]):tbl>[^]*?<\/\1:tbl>/g)], cells = (t) => [...(/<([aw]):tr[ >][^]*?<\/\1:tr>/.exec(t)?.[0] || '').matchAll(/<([aw]):tc[ >][^]*?<\/\1:tc>/g)].map(([c]) => word(c).trim())
    for (const [i, { 0: t, index }] of tables.entries()) {
      const rows = [...t.matchAll(/<([aw]):tr[ >][^]*?<\/\1:tr>/g)].map(([r]) => !word(r).trim() && !/<(?:w:drawing|w:pict|a:blip|w:sdt|w:fldChar)\b/.test(r)), gone = rows.filter(Boolean).length
      // The headings can be a table of their own, right above the one with the rows. A table inside of another is a layout.
      const next = tables[i + 1], goesOn = next && cells(next[0]).length === cells(t).length && (n.startsWith('ppt') || !word(xml.slice(index + t.length, next.index)).trim())
      const heads = !rows[0] && gone === rows.length - 1 && !goesOn && t.indexOf('<w:tbl>', 1) < 0 ? hollow(cells(t), rows.length, n.startsWith('word')) : ''
      if (heads) bare.push(heads)
      else if (gone > 1 && gone < rows.length && !cells(t).some((c) => SIGNED.test(c))) empty.push(gone)
    }
  }
  return [marks.length ? `shows the marks of a text file to the reader, such as "${marks[0].slice(0, 60)}"${marks.length > 1 ? ` and ${marks.length - 1} more` : ''}. Take the marks out and give these parts a real heading, list or bold letters` : '',
    twice.length > 1 ? `has ${twice.length} points of a list with two marks each, a bullet and a "${twice[0][0]}", such as "• ${twice[0].slice(0, 50)}". Take the "${twice[0][0]} " out of the text: the list sets its own mark` : '',
    glued.length ? `runs separate parts together without a space, such as "${glued[0]}"${glued.length > 1 ? ` and ${glued.length - 1} more` : ''}. Put each part on a line of its own, or a sign such as " | " between them` : '',
    bare.length ? `has a table with only its headings (${bare[0].slice(0, 120)}) and no data below them${bare.length > 1 ? `, and ${bare.length - 1} more like it` : ''}. Put every row of the data into it, or take the table out` : '',
    empty.length ? `has ${empty[0]} empty rows in a table${empty.length > 1 ? `, and ${empty.length - 1} more table${empty.length > 2 ? 's' : ''} like that` : ''}. The rows were made first and then filled ones were added below. Take the empty rows out, or make the table with only the row of the headings` : ''].filter(Boolean)
}
// "One page for each speaker", and the file has a single page.
function onePage(file, ext, about) {
  if (!/^(?:pdf|pptx)$/.test(ext)) return ''
  const thing = ext === 'pdf' ? 'page' : 'slide'
  const wants = new RegExp(`\\b(?:one|a|own|separate|single) ${thing} (?:per|for each|for every|each for) (?:of the )?((?:[\\w-]+ ?){1,3})|\\beach ((?:[\\w-]+ ){1,3}?)(?:gets |has |goes |stands |starts )?(?:on |with )?(?:a|an|its|their|one) (?:own|new|separate) ${thing}\\b`, 'i').exec(about)
  if (!wants) return ''
  const raw = fs.readFileSync(file, 'latin1')
  const n = ext === 'pdf' ? (raw.match(/\/Type\s*\/Page(?![\w])/g) || []).length : new Set(raw.match(/ppt\/slides\/slide\d+\.xml/g) || []).size
  return n === 1 ? `has only 1 ${thing}, but the request wants one ${thing} for each ${(wants[1] || wants[2]).trim().split(/\s+(?:with|and|in|that|the|on|of|showing)\b/)[0]}: start a new ${thing} for every one of them` : ''
}
// Bytes of a document that were read as if they were text.
const GARBLED = /\uFFFD|[\x00-\x08\x0e-\x1a\x1c-\x1f]|\\(?:rtf1|pard?|fonttbl|ansicpg)\b|word\/document\.xml|PK\x03\x04/g
function garbled(value) {
  const m = value.match(GARBLED) || []
  if (m.length < 3) return ''
  const line = value.split('\n').findIndex((l) => l.search(GARBLED) >= 0) + 1
  return `holds unreadable characters (first in line ${line}), as if a document had been opened like a plain text file: in a script use from read_any import text; text(path) for Word, RTF, OpenDocument, PDF and mail`
}
// Issue 382: a table that was read is shown to the model as JSON, and it wrote that into the .csv. JSON in a cell is fine, and so is one column that holds it.
function jsonInside(value) {
  const [head = '', ...rest] = value.split(/\r?\n/).filter((l) => l.trim())
  const rows = rest.length && /[,;\t]/.test(head) && rest.every((l) => /^\s*\{\s*["'].*\},?\s*$/.test(l))
  return rows || /^\s*(?:\{\s*["'}]|\[\s*[{["'\]])/.test(value) ? 'holds JSON and no table, so no program can read it as one: write the whole file once more as plain lines, first the names of the columns, then the values of one row in each line, without { } and without the names in each row' : ''
}
const nothing = (v) => v === null || v === undefined || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 && ('value' in v ? nothing(v.value) : Object.values(v).every(nothing)))
// Two sources with their columns in another order, joined by position: a mail address stands under "ticket".
const KINDS = [
  ['an e-mail address', /^\s*[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}\s*$/i],
  ['a date', /^\s*(?:\d{4}-\d\d?-\d\d?(?:[T ]\d\d:\d\d.*)?|\d\d?[./]\d\d?[./]\d{4})\s*$/],
  ['a web address', /^\s*https?:\/\/\S+\s*$/i],
  ['yes or no', /^\s*(?:yes|no|true|false)\s*$/i],
]
function shifted(head, rows) {
  if (rows.length < 6 || head.length < 3) return ''
  const some = rows.slice(0, 5000)
  for (const [what, is] of KINDS) {
    const share = head.map((_, i) => some.filter((r) => is.test(String(r[i] ?? ''))).length / some.length)
    const home = share.findIndex((x) => x >= 0.5)
    if (home < 0) continue
    // This row has its address in another column, and something else stands where the address belongs.
    const at = some.findIndex((r) => String(r[home] ?? '').trim() && !is.test(String(r[home])) && r.some((v, i) => i !== home && share[i] < 0.5 && is.test(String(v ?? ''))))
    if (at < 0) continue
    const lost = some.filter((r) => String(r[home] ?? '').trim() && !is.test(String(r[home])) && r.some((v, i) => i !== home && share[i] < 0.5 && is.test(String(v ?? ''))))
    if (lost.length < 2) continue
    const other = some[at].findIndex((v, i) => i !== home && share[i] < 0.5 && is.test(String(v ?? '')))
    return `has ${lost.length} rows with values under the wrong names (row ${at + 1}: "${head[home]}" holds '${String(some[at][home]).trim().slice(0, 40)}' and ${what} stands under "${head[other]}"). The sources have their columns in another order, so take every value by the column name of its own source and never by its position`
  }
  return ''
}
// "# Title" and "T01.odt" are marks of the page and of the file, not part of the value.
function marked(name, values) {
  const all = values.map((v) => String(v ?? '').trim()).filter(Boolean)
  if (all.length < 3 || all.length < values.length * 0.8) return ''
  // "row 77: Anya Abbott" is how a reader shows a table. The place in front is none of its data.
  const places = all.filter((v) => /^(?:row|line|page|cell|sheet) \d+: \S/i.test(v))
  if (places.length >= 3 && places.length >= all.length * 0.5 && new Set(places.map((v) => v.split(':')[0])).size > places.length * 0.8) return `has the place in the source before the value of ${name} (${few(places.slice(0, 2), 2)}): keep only what stands after the colon, best by reading the file itself with csv or openpyxl`
  const heads = all.filter((v) => /^#{1,6} \S/.test(v))
  if (heads.length >= 3 && heads.length >= all.length * 0.25) return `has the heading mark "${heads[0].match(/^#+ /)[0]}" before ${heads.length === all.length ? 'every' : `${heads.length} of ${all.length} values of`} ${name}: leave the mark out`
  if (/^(?:id|key|code|number|no|title|name|speaker|author)$/i.test(name) && all.every((v) => /^[^\s/\\]+\.(?:odt|rtf|docx?|pdf|txt|md|xlsx?|csv|json|html?|png|jpe?g)$/i.test(v)) && new Set(all.map((v) => v.split('.').at(-1).toLowerCase())).size > 1)
    return `has the ending of the file in every "${name}" (${few(all.slice(0, 3), 3)}): leave .${all[0].split('.').at(-1)} and the like out, unless the request wants the full file name`
  return ''
}
// "One entry for each boat with "length" and "fee"", and the file has "length" and "fee" at the top with the boats inside.
function inverted(data, keys, asked, file) {
  if (keys.length < 2 || !keys.every((k) => data[k] && typeof data[k] === 'object' && !Array.isArray(data[k]))) return ''
  const inner = Object.keys(data[keys[0]])
  if (inner.length < 2 || !keys.every((k) => Object.keys(data[k]).join() === inner.join())) return ''
  const part = require('./long-check.cjs').about(asked, file).join('\n'), wants = /\bone (?:entry|key|object|record|item)\s+(?:for each|for every|per)\s+((?:[\w-]+\s?){1,4})/i.exec(part)
  const quoted = (k) => new RegExp(`["'\`“‘]${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'\`”’]`, 'i').test(part)
  return wants && keys.every(quoted) && !inner.some(quoted) ? `has ${few(keys.map((k) => `"${k}"`), 4)} at the top and ${few(inner, 4)} inside each, but the request wants one entry for each ${wants[1].trim().split(/\s+(?:with|and|in|that)\b/)[0]}: turn it around, with ${few(inner, 3)} at the top and ${few(keys.map((k) => `"${k}"`), 4)} inside each` : ''
}
function gaps(head, rows, id, asked = '', about = '') {
  const out = []
  const twice = doubles(head, rows, about)
  if (twice) out.push(twice)
  const moved = shifted(head, rows)
  if (moved) out.push(moved)
  const names = headed(head, rows)
  if (names) out.push(names)
  head.forEach((name, i) => { const s = carried(rows.map((r) => r[i]), `value of "${name}"`); if (s) out.push(s) })
  head.forEach((name, i) => { const s = marked(String(name), rows.map((r) => r[i])); if (s) out.push(s) })
  head.forEach((name, i) => {
    // A script writes None or nan where it found nothing.
    const bare = rows.filter((r) => r[i] === undefined || r[i] === null || /^\s*(?:None|nan|NaN|NaT|null|undefined)?\s*$/.test(String(r[i])))
    // The request names this column, and it is empty from top to bottom.
    if (rows.length >= 3 && bare.length === rows.length && String(name).trim().length > 2 && new RegExp(`(?:^|[^\\p{L}\\p{N}])${String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(asked)) out.push(`"${name}" has no value in any of the ${rows.length} rows, although the request asks for it: look at one source again and see in which words it says this`)
    // A row of totals adds up some columns and leaves the others open.
    const open = bare.filter((r) => !r.some((c) => /^\W*(?:(?:sub|grand|overall)[ -]?)?totals?\b/i.test(String(c ?? ''))))
    if (open.length && rows.length >= 3 && bare.length <= rows.length * 0.7) out.push(`"${name}" has no value in ${open.length} of ${rows.length} rows (${few(open.map((r) => String(r[id] ?? '?').slice(0, 40)), 6)})`)
  })
  return out
}
// "Each guest once", and the same address stands there twice. Written differently it is still the same one.
const ONCE = /\b(?:duplicates?|duplicated|only once|just once|exactly once|once each|(?:each|every|one) (?:\w+ ){1,3}(?:only )?once|twice|unique|distinct|dedup\w*|one (?:row|line|entry) (?:per|for each|for every))\b/i
function doubles(head, rows, asked) {
  if (rows.length < 8 || !ONCE.test(asked)) return ''
  const same = (v) => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  for (const [i, name] of head.entries()) {
    const values = rows.map((r) => same(r[i])).filter(Boolean)
    // A column that tells the rows apart: long enough texts or numbers, and nearly all of them different.
    if (values.length < rows.length * 0.9 || values.some((v) => v.length < 3) || !/mail|\bid\b|_id$|\bno\b|number|code|key|phone|sku|isbn|serial|reference|user/i.test(String(name))) continue
    const count = new Map()
    for (const v of values) count.set(v, (count.get(v) || 0) + 1)
    const twice = [...count].filter(([, n]) => n > 1)
    if (twice.length && count.size >= values.length * 0.6) return `has ${twice.length} values of "${name}" in more than one row (${few(twice.map(([v]) => v.slice(0, 40)), 4)}). If one row for each is wanted, make the values alike first (no spaces around them, all in small letters) and only then remove the duplicates`
  }
  return ''
}
// Words in a finished PDF that nobody can read. A program has to look for them, so each version of a file is looked at once.
const looked = new Map()
// A page that explains Markdown or shows code has such marks on purpose.
const MARKED = /\b(?:mark ?down|cheat ?sheets?|syntax|source code|code (?:listing|samples?|examples?)|read ?me)\b/i
function crossed(file, info, marks) {
  const key = `${file}|${info.size}|${info.mtimeMs}`
  if (!looked.has(key)) {
    const python = path.join(__dirname, '..', 'runtime', 'python', 'python.exe'), code = 'import sys,json,fc_seen;print(json.dumps(fc_seen.crossed(sys.argv[1])))'
    let got = {}
    try { got = JSON.parse(require('node:child_process').spawnSync(python, ['-I', '-S', '-B', '-c', code, file], { encoding: 'utf8', windowsHide: true, timeout: 4000 }).stdout) } catch {}
    const [cut, over] = [got.cut?.[0], got.over?.[0]], out = []
    if (cut) out.push(`has words beyond the edge of page ${cut[0]}, where nobody can read them: ${few(cut[1].map((w) => `"${w}"`), 6)}. Give them more room: smaller columns or text, a page in landscape, or one more page`)
    if (over) out.push(`has words printed over each other on page ${over[0]}: ${few(over[1].map(([a, b]) => `"${a}" and "${b}"`), 4)}. Give each text its own place${/matplotlib|chrome/i.test(got.by) ? '' : '. With fpdf, pdf.table() and multi_cell() break a long text inside its column, cell() and text() do not. Easier: write the text to a .md file and turn it into the PDF with doc_analytics convert_doc'}`)
    const raw = got.marks || [], many = raw.reduce((n, m) => n + m[2], 0)
    if (looked.size > 200) looked.clear()
    looked.set(key, [out, raw.length ? `shows the marks of a text file to the reader on page ${raw[0][0]}, such as "${raw[0][1]}"${many > 1 ? ` and ${many - 1} more` : ''}. ${/reportlab/i.test(got.by) ? 'reportlab' : 'fpdf'} prints them as they are. Write the text to a .md file and turn it into the PDF with doc_analytics convert_doc, which makes real headings, bold words and tables of them` : ''])
  }
  const [out, raw] = looked.get(key)
  return marks && raw ? [...out, raw] : out
}
// "about" is what the request says about this file, "twin" the file it was copied from.
// "Minutes with headings only": there an empty heading is meant.
const FORM = /\b(?:templates?|outline|skeleton|headings? only|only (?:the )?headings?|structure|placeholders?|form|worksheet|vorlage|gliederung|to fill|fill (?:it |them )?(?:in|out)|notes? space|space for)\b/i
// Headings of a Word file under which nothing stands, when most of them are like that.
function unfilled(file) {
  const z = unzip(file), body = z?.read('word/document.xml') || ''
  if (!body || body.length > 5e6) return ''
  const styles = new Map([...z.read('word/styles.xml').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([^]*?)<\/w:style>/g)].map((m) => [m[1], Number(/<w:name w:val="heading (\d)"/i.exec(m[2])?.[1]) || 0]))
  const heads = []
  let open = []
  // A table and a picture under a heading are content like words.
  for (const m of body.matchAll(/<w:tbl>|<w:p\b(?:[^>]*[^/])?>[^]*?<\/w:p>/g)) {
    const level = styles.get(/<w:pStyle w:val="([^"]+)"/.exec(m[0])?.[1]) || 0, said = m[0] === '<w:tbl>' ? 'x' : [...m[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)</g)].map((x) => x[1]).join('').trim()
    if (level && said) {
      // The one above holds this one, and an empty one below it is counted by itself.
      open = open.filter((h) => h.level < level)
      for (const h of open) h.full = true
      const h = { level, said: plain(said) }
      heads.push(h)
      open.push(h)
    } else if (said || /<w:(?:drawing|pict|object)\b/.test(m[0])) for (const h of open) h.full = true
  }
  const bare = heads.filter((h) => !h.full)
  return bare.length > 1 && bare.length * 2 >= heads.length ? `has nothing under the headings ${few(bare.map((h) => `"${h.said.slice(0, 60)}"`), 8)}. Write what belongs there, or take them out` : ''
}
// All words of a Word file or a deck, also those of its charts, tables, headers and notes.
function lettering(file) {
  const z = unzip(file)
  return (z?.names || []).filter((n) => /^(?:word\/(?:document|header\d*|footer\d*|footnotes)|ppt\/(?:slides|notesSlides|charts)\/[^/]+|word\/charts\/[^/]+)\.xml$/.test(n)).map((n) => z.read(n).replace(/<\/(?:[aw]:p|c:pt|c:v)>|<[aw]:br\b[^>]*>/g, '\n').replace(/<[^>]+>/g, '')).join('\n')
}
// The lines of each slide, in the order that a person sees.
function onSlides(file) {
  const z = unzip(file), to = new Map([...(z?.read('ppt/_rels/presentation.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)].map(([r]) => [/\bId="([^"]+)"/.exec(r)?.[1], 'ppt/' + /\bTarget="([^"]+)"/.exec(r)?.[1].replace(/^\/ppt\//, '')]))
  return [...(z?.read('ppt/presentation.xml') || '').matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map(([, id]) => plain(z.read(to.get(id)).replace(/<\/a:p>|<a:br\b[^>]*>/g, '\n').replace(/<[^>]+>/g, '')).split('\n').map((l) => l.trim()).filter(Boolean))
}
// "Slide 3 already contains the payback" after an edit that changed nothing: the value of the request is looked for in the file itself.
function unmet(file, asked) {
  try {
    const kind = path.extname(file).toLowerCase()
    if (!asked || fs.statSync(file).size > 3e7) return ''
    const text = /^\.(?:pptx|docx)$/.test(kind) ? lettering(file) : /^\.(?:md|txt|html?)$/.test(kind) ? fs.readFileSync(file, 'utf8').slice(0, 2e6) : ''
    const given = require('./given.cjs'), gone = text ? given.unsaid(text, asked, path.basename(file)) : '', call = gone && kind === '.pptx' ? given.onSlide(onSlides(file), asked, path.basename(file)) : ''
    return gone + (call ? `. For example this edit does it: ${call}` : '')
  } catch {
    return ''
  }
}
// The names of the headings stand once more among the rows: "Cedar Duplex" was written over with "Property", or a second table with values in other
// columns hangs below the first one, and columns of the first one stay empty.
const LATER = /^\W*(?:notes?|comments?|remarks?|status|done|paid|check\w*|sign\w*|actual\w*|dates?|bemerkung\w*|notizen?)\W*$/i
function repeats(rows, top) {
  const heads = [...(rows.get(top) || [])].filter(([, o]) => !o.f && /\p{L}/u.test(o.v)), low = (s) => String(s).trim().toLowerCase()
  if (heads.length < 3) return ''
  const below = [...rows.keys()].filter((r) => r > top).sort((a, b) => a - b), same = (r) => heads.filter(([c, o]) => low(rows.get(r).get(c)?.v ?? '') === low(o.v)), again = below.find((r) => same(r).length >= 2 && same(r).length >= heads.length - 1), said = [], own = again ? below.filter((r) => r < again) : below
  const over = own.find((r) => same(r).length === 1 && same(r)[0][0] === heads[0][0] && [...rows.get(r).values()].some((o) => /^-?[$€£]?\d[\d,.]*$/.test(String(o.v).trim())))
  if (over) said.push(`row ${over} says "${heads[0][1].v}" where the name itself belongs, because a script wrote the heading over it`)
  if (again) said.push(`row ${again} holds the headings once more, and what stands below it is in columns that mean something else`)
  const empty = said.length ? heads.filter(([c, o]) => !LATER.test(o.v) && !own.some((r) => rows.get(r).has(c))).map(([, o]) => `"${o.v}"`) : []
  if (empty.length) said.push(`nothing stands under ${few(empty, 5)}`)
  // Two tables with the same headings on one sheet, both filled, are fine.
  return over || (again && empty.length) ? `${said.join('; ')}. Make the sheet anew with doc_analytics build_spreadsheet and not with that script: one row of headings, one row for each thing, one column for each figure, and a formula where a figure is worked out from others` : ''
}
// A "clean" or "professional" document that is only the lines of the notes, one below the other. A memo of four lines still has a title and names what
// each line is about. A short letter has neither.
const TITLED = /\b(?:memos?|memorand(?:um|a)|reports?|briefs?|briefings?|summar(?:y|ies)|overviews?|minutes|agendas?|one[- ]?pagers?|fact ?sheets?|hand-?outs?|resume|cv)\b/i
function plainLines(file, asked) {
  if (!/\b(?:clean|polish\w*|professional\w*|nice\w*|well[- ]formatted|beautiful\w*|modern|resume|cv)\b/i.test(asked) || /\b(?:no|without) (?:any )?(?:headings?|titles?|formatting|design|styling)\b|\b(?:plain|paragraphs?|sentences?)\b/i.test(asked)) return ''
  const body = unzip(file)?.read('word/document.xml') || '', lines = [...body.matchAll(/<w:p\b(?:[^>]*[^/])?>[^]*?<\/w:p>/g)].map((m) => m[0]).filter((p) => /<w:t[ >]/.test(p))
  if (lines.length + (body.match(/<w:br\s*\/>/g) || []).length < (TITLED.test(asked) && !/\b(?:letters?|e-?mails?)\b/i.test(asked) && lines.every((p) => p.replace(/<[^>]*>/g, '').length < 120) ? 3 : 6) || body.length > 5e6 || /<w:(?:tbl|drawing|pict|b|bCs|i|u|jc|sz|color)[ />]/.test(body) || lines.some((p) => /<w:pStyle w:val="(?!(?:BodyText|FirstParagraph|Compact|Normal|PlainText)")/.test(p))) return ''
  return `holds only plain lines without one heading or any design, and the request wants more than that. Write the same content to a .md file with # for the name or title, ## for each section and - for lists, then turn that file into ${path.basename(file)} with doc_analytics convert_doc`
}
// "Include photos or charts to show your work", and the finished document holds not one. Only where this is the one file that the request wants.
function undrawn(file, ext, asked) {
  if (!require('./sheet-charts.cjs').paper(asked) || require('./harness-intel.cjs').requestedFiles(asked).length > 1) return ''
  const kinds = require('./wanted-kind.cjs').wanted(asked), z = kinds.length === 1 && kinds[0].ext.includes('.' + ext) && unzip(file)
  if (!z || z.names.some((n) => /^(?:word|ppt)\/(?:media|charts)\/./.test(n))) return ''
  return `holds no chart and no picture, although the request asks for one. Draw it with run_python and matplotlib from the calculated numbers and save it as a .png. ${ext === 'pptx' ? 'Then build the deck again with all its slides and give the path as the image of its slide' : 'Then put it into the .md file as ![what it shows](name.png) and make the document again with doc_analytics convert_doc, or add it with add_picture of python-docx'}`
}
// openpyxl begins with an empty sheet called "Sheet", and a small model leaves it there.
const surplus = (all) => (all.some((s) => s.bare && s.name === 'Sheet') && all.some((s) => s.rows.size) ? 'has an empty sheet "Sheet" that nobody asked for. Remove it with del wb["Sheet"] and save' : '')
function defects(file, { about = '', twin = '', asked = about, part = about, fresh = false, folder = '', sources = [] } = {}) {
  if (twin && !/\.bak$/i.test(twin) && !madeFrom(twin, file)) twin = ''
  let out = []
  const old = brought(file, [twin, ...sources].filter(Boolean), asked)
  try {
    const info = fs.statSync(file)
    if (!info.isFile() || info.size > 30e6) return []
    const ext = path.extname(file).slice(1).toLowerCase().replace('jpeg', 'jpg'), real = kind(file)
    if (real === 'empty') return ['is an empty file']
    if (['pdf', 'docx', 'pptx', 'xlsx', 'png', 'jpg', 'zip'].includes(ext) && real !== ext) return [`is really ${SAID[real]} and not ${SAID[ext]}, so no program can open it under this name`]
    if (/^html?$/.test(ext) && /^(?:other|text)$/.test(real) && holed(fs.readFileSync(file))) return ['holds the bytes of a picture or program in the middle of its text, so nothing can read it: show a picture with <img src="name.png">']
    if (/^(?:csv|tsv|json|md|txt|html?|xml|ics)$/.test(ext) && real !== 'text') return [`is really ${SAID[real]} and no text`]
    if (/^html?$/.test(ext) && info.size < 3e6) out.push(...require('./page-script.cjs').faults(fs.readFileSync(file, 'utf8'), path.dirname(file)))
    if (/^html?$/.test(ext) && fresh && out.every((s) => /nothing on the page: /.test(s)) && !BLANK.test(asked)) out.unshift(...require('./page-asked.cjs').faults(file, part || asked, folder || path.dirname(file)))
    if (ext === 'json' || ext === 'csv' || ext === 'tsv') {
      const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), raw = garbled(value)
      if (raw) return [raw]
      if (ext === 'json') {
        let data
        try { data = JSON.parse(value) } catch (e) { return [`is not valid JSON (${e.message.slice(0, 100)})`] }
        if (data && typeof data === 'object' && !Array.isArray(data)) { const s = carried(Object.keys(data), 'key'); if (s) return [s] }
        if (data && typeof data === 'object' && !Array.isArray(data) && !BLANK.test(about)) {
          const keys = Object.keys(data), open = keys.filter((k) => nothing(data[k]))
          if (!keys.length) return ['holds no entry at all']
          if (open.length && keys.length >= 2) out.push(`has no value in ${open.length} of ${keys.length} entries (${few(open, 6)})`)
          const turned = inverted(data, keys, asked, file)
          if (turned) out.push(turned)
        }
        const list = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data).find((x) => Array.isArray(x) && x.length > 2) : null
        if (list?.every((x) => x && typeof x === 'object' && !Array.isArray(x)) && !BLANK.test(about)) {
          const head = [...new Set(list.flatMap(Object.keys))].slice(0, 60)
          out.push(...gaps(head, list.map((x) => head.map((k) => x[k])), 0, asked, part))
        }
      } else {
        const json = jsonInside(value)
        if (json) return [json]
        const first = value.slice(0, value.indexOf('\n') + 1 || undefined)
        const rows = split(value, ext === 'tsv' ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',')
        const [head, ...rest] = rows
        if (!head) return ['is empty']
        const odd = rest.filter((r) => r.length !== head.length)
        if (odd.length) out.push(`has ${odd.length} rows with another number of columns than the header (${few(odd.map((r) => String(r[0]).slice(0, 40)), 4)})`)
        if (!BLANK.test(about) && head.length > 1) out.push(...gaps(head, rest, 0, asked, part))
      }
    }
    const none = ext === 'xlsx' && fresh && sources.length && info.size < 3e6 ? require('./sheet-source.cjs').rowless(grids(file), sources, asked) : ''
    // Both are what one ready line does right for a list of payments.
    const ready = (s) => { const one = s && fresh && sources.length ? sources.map((x) => require('./payment-list.cjs').offer(x, asked, folder && !path.relative(folder, x).startsWith('..') ? path.relative(folder, x) : path.basename(x))).find(Boolean) : ''; return one ? `${s}. Or start again: ${one}` : s }
    if (none) out.push(ready(none))
    if (ext === 'xlsx' && fresh && !none && info.size < 3e6) { const own = require('./sheet-source.cjs'), all = grids(file), s = own.flattened(all) || own.lost(all, sources, asked); if (s) out.push(s) }
    if (ext === 'xlsx' && fresh && !none && info.size < 3e6) { const s = topless(grids(file), asked); if (s) out.push(s) }
    if (ext === 'xlsx' && fresh && info.size < 3e6) { const s = surplus(grids(file)); if (s) out.push(s) }
    if (ext === 'xlsx' && !none) { const s = unsummed(file, about, { fresh, asked }); if (s) out.push(ready(s)) }
    if (/^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6) out.push(...miscounted(file, folder, asked, twin, old))
    if (fresh && ext === 'xlsx' && info.size < 3e6) for (const { name, rows } of grids(file).slice(0, 8)) {
      const { products, letter } = require('./sheet-sums.cjs'), list = products(rows)
      if (list.length) { out.push(`has an empty column "${rows.get(Math.min(...rows.keys()))?.get(list[0].col)?.v || letter(list[0].col)}" on the sheet "${name}" although the numbers for it are there. Put in ${few(list.map((x) => `${letter(x.col)}${x.row} =${x.x}`), 12)}`); break }
    }
    if (/^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6 && fresh) { const s = require('./per-group.cjs').missing(grids(file), asked); if (s) out.push(s) }
    if (/^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6 && fresh) { const given = require('./given.cjs'), table = grids(file), s = given.missing(table, asked) || given.person(table, asked); if (s) out.push(s) }
    if (/^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6) { const s = require('./given.cjs').dated(grids(file), asked, path.basename(file)) || require('./given.cjs').nameless(grids(file), asked); if (s) out.push(s) }
    if (fresh && ext === 'xlsx' && info.size < 3e6) { const s = require('./given.cjs').against(grids(file), asked); if (s) out.push(s) }
    if (ext === 'xlsx' && info.size < 3e6) { const s = require('./sheet-charts.cjs').missing(file, asked, book(file)?.charts, grids(file)); if (s) out.push(s) }
    if (ext === 'xlsx' && info.size < 3e6) { const s = require('./sheet-shown.cjs').uncolored(file, asked); if (s) out.push(s) }
    if (ext === 'xlsx' && info.size < 3e6) { const own = require('./sheet-below.cjs'), all = grids(file), s = [own.below(all, asked), fresh && own.hollow(all)].filter(Boolean); out.push(...s) }
    // "Total cost" stands above a column, and nothing stands under it.
    if (fresh && /^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6 && !BLANK.test(asked) && !require('./wanted-kind.cjs').blank(asked)) for (const { rows } of grids(file).slice(0, 8)) {
      const top = Math.min(...rows.keys()), torn = repeats(rows, top)
      if (torn) { out.push(torn); break }
      const body = [...rows.keys()].filter((r) => r > top), bare = body.length > 1 ? [...rows.get(top)].filter(([c, o]) => AMOUNT.test(o.v) && !body.some((r) => rows.get(r).has(c))).map(([, o]) => `"${o.v}"`) : []
      if (bare.length && !out.some((s) => /empty column/.test(s))) out.push(`has nothing under ${few(bare, 4)}. Fill ${bare.length > 1 ? 'these columns' : 'this column'} from the request, or check whether the numbers stand under the wrong heading`)
    }
    if (fresh && folder && /^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6) { const s = unpriced(file, folder); if (s) out.push(s) }
    if (ext === 'xlsx' && info.size < 3e6) out.push(...missummed(file, asked, old))
    if (ext === 'xlsx' && info.size < 3e6 && fresh) { const own = require('./sheet-shown.cjs'), all = grids(file); out.push(...[own.hundredfold(file, all), own.winners(all, file), own.worded(all)].filter(Boolean)) }
    if (/^(?:xlsx|csv|tsv)$/.test(ext) && info.size < 3e6 && fresh) for (const { name, rows } of grids(file).slice(0, 8)) { const s = require('./sheet-form.cjs').misbalanced(rows); if (s) { out.push(s + (name ? ` (sheet "${name}")` : '')); break } }
    if (ext === 'xlsx' && info.size < 3e6 && fresh) {
      const all = grids(file), one = require('./sheet-net.cjs').net(new Map(all.map(({ name, rows }) => [String(name).toLowerCase(), Object.assign(rows, { sheet: name })]))).find((o) => !o.same), at = one && `${all.length > 1 ? `${all.find((s) => String(s.name).toLowerCase() === one.key).name}!` : ''}${require('./sheet-sums.cjs').letter(one.c)}${one.r}`
      if (one) out.push(`leaves out rows in "${one.name}": ${at} is =${one.was}, which reads single rows and not the totals. Set it to =${one.x}`)
    }
    // A script that makes an older file look better in this job is asked for the same.
    if (ext === 'xlsx' && info.size < 3e6 && (fresh || /\.bak$/i.test(twin))) { const s = require('./sheet-extras.cjs').unsigned(asked, unzip(file)?.read('xl/styles.xml') || '', grids(file), path.basename(file)); if (s) out.push(s) }
    if (/^xls[xm]$/.test(ext) && info.size < 3e6) { const before = () => [twin, ...sources].filter((f) => /\.(?:xls[xm]|bak)$/i.test(f || '')).flatMap((f) => { try { return [grids(f)] } catch { return [] } }), own = require('./sheet-shown.cjs'), all = grids(file), s = own.addressed(all) && own.addressed(all, before()); if (s) out.unshift(s) }
    if (ext === 'xlsx' && info.size < 3e6) { const own = require('./as-asked.cjs'), all = grids(file), s = own.astray(all) || own.scattered(all) || own.misstated(all) || require('./row-shift.cjs').found(all); if (s) out.unshift(s) }
    out.unshift(...require('./as-asked.cjs').faults(file))
    if (fresh && folder) { const from = require('./source-text.cjs'), s = from.foreign(file, part || asked, folder) || from.dropped(file, part || asked, folder); if (s) return [s] }
    if (fresh && ext === 'docx' && !BLANK.test(asked) && !FORM.test(asked)) { const s = unfilled(file) || plainLines(file, asked); if (s) out.push(s) }
    if (fresh && /^(?:pptx|docx)$/.test(ext) && !out.length) { const s = require('./given.cjs').unsaid(lettering(file), asked, path.basename(file)); if (s) out.push(s) }
    if (ext === 'pptx') { const s = [offSlide(file), crammed(file)].filter(Boolean); out.push(...s) }
    if (/^(?:docx|pptx|xlsx|md|txt)$/.test(ext) && info.size < 3e6) { const s = require('./credits.cjs').wrong(asked, ext === 'xlsx' ? grids(file).flatMap(({ rows }) => [...rows.values()].map((r) => [...r.values()].map((o) => o.v).join(' | '))).join('\n') : /x$/.test(ext) ? lettering(file) : fs.readFileSync(file, 'utf8'), folder); if (s) out.push(s) }
    if (/^(?:pptx|docx)$/.test(ext) && !twin) { const s = undrawn(file, ext, asked); if (s) out.push(s) }
    if (/^(?:pptx|docx)$/.test(ext)) { const s = [coded(file), uneven(lettering(file)), ...(fresh ? rawMarks(file, BLANK.test(asked) || FORM.test(asked) || BY_HAND.test(asked)) : [])].filter(Boolean); out.push(...s) }
    if (ext === 'pdf') { const raw = fs.readFileSync(file, 'latin1'); if (!/\/Root\b/.test(raw) || !raw.includes('startxref')) return ['is a broken PDF that no program can open. Make it anew from a .md file with doc_analytics convert_doc, or in Python with fpdf']; out.push(...crossed(file, info, fresh && !MARKED.test(asked))) }
    const single = onePage(file, ext, part)
    if (single) out.push(single)
    // A text of many pages is not meant, whatever the request says about one page.
    if (ext === 'pdf' && !single && require('./wish.cjs').single(asked, file)) {
      const n = (fs.readFileSync(file, 'latin1').match(/\/Type\s*\/Page(?![\w])/g) || []).length
      if (n > 1 && n < 4) out.push(`has ${n} pages, but the request wants one page. Write the text to a .md file and use doc_analytics convert_doc, which prints it smaller by itself, or shorten it. What the request needs stays in it: then say in the answer why it takes ${n} pages`)
    }
    if (ext === 'docx' && twin && !/\b(?:delet|remov|drop|without|get rid of|tak\w* out|cut|replac|shorten|only)\w*\b[^.\n]{0,80}\b(?:tables?|pictures?|images?|photos?|logos?|charts?|graphics?|pages?|sections?|chapters?|parts?)\b/i.test(asked)) {
      const [was, now] = [twin, file].map((f) => (unzip(f)?.read('word/document.xml')?.toString().match(/<w:tbl>|<w:drawing\b/g) || []).length)
      if (now < was) out.unshift(`has ${now || 'none'} of the ${was} tables and pictures of ${path.basename(twin)}. A copy is made with pwsh: Copy-Item, which keeps everything. Change it with edit after that`)
    }
    if (/^xls[xm]$/.test(ext) && twin) {
      const was = book(twin), now = book(file)
      // In a copy nobody can tell what the request wanted gone.
      if (was && now && (/\.bak$/i.test(twin) || !TAKES.test(asked.replace(/\S+\.\w{2,5}\b/g, ' ')))) {
        const other = was.sheets.some((s) => !now.sheets.includes(s)) && info.size < 3e6 ? renamed(twin, file) : [], gone = was.sheets.filter((s) => !now.sheets.includes(s) && !other.includes(plain(s))), kept = /\.bak$/i.test(twin), less = []
        // What the person wants to have taken out is no loss.
        const wanted = (what) => new RegExp(`\\b(?:delete|remove|drop|without|get rid of|take out|clear|merge|combine|rename|replace)\\b[^.\\n]{0,80}\\b(?:${what})`, 'i').test(asked)
        if (gone.length && !(kept && wanted('sheets?|tabs?'))) less.push(`lost the sheet ${few(gone, 4)}`)
        if (now.formulas < was.formulas && !(kept && (wanted('formulas?|sheets?|tabs?') || (now.formulas && wanted('rows?|columns?|duplicates?|entr(?:y|ies)|lines?')) || /\b(?:values only|as (?:plain )?values|formulas? (?:to|into|with) (?:plain |fixed )?values)\b/i.test(asked)))) less.push(`has ${now.formulas || 'no'} formulas, the original has ${was.formulas}`)
        if (now.charts < was.charts && !(kept && wanted('charts?|graphs?|diagrams?|sheets?|tabs?'))) less.push(`has ${now.charts || 'no'} chart${now.charts === 1 ? '' : 's'}, the original has ${was.charts}`)
        // twin() gives a file with another name only when the request calls this one its copy. A backup has the same name in another folder.
        if (!kept && (base(twin) !== base(file) || copied(file, asked, folder))) {
          const [a, b] = [twin, file].map(notesAndColors), bare = [a.notes && !b.notes && 'notes', a.colors && !b.colors && 'colors'].filter(Boolean)
          if (bare.length && !/colou?r|highlight|\bfill|format|styl|\blook|plain|design|\bnotes?\b|\bcomments?\b/i.test(asked.replace(/\S+\.\w{2,5}\b/g, ' '))) less.push(`has none of the ${bare.join(' and ')} of ${path.basename(twin)}`)
          if (less.length) less[less.length - 1] += '. A copy is made with pwsh: Copy-Item, which keeps everything. Change it with edit after that'
        }
        if (kept && info.size < 3e6 && !require('./local-tools.cjs').onlyChanged(file, twin) && another(twin, file)) {
          const { both, beside } = require('./office-edit.cjs'), named = asked.toLowerCase().includes(base(file)), next = beside(twin, file)
          less.splice(0, 9, ...(!named ? [`has taken the place of another workbook that had this name before the request. ${both(twin, file)}. Only if the request is to change that old workbook itself, put just it back`] : next ? [`has taken the place of another workbook that had this name before the request. ${next}. Only if the request is to change that old workbook itself, put it back and change it with edit`] : []))
        } else if (kept && less.length) less[less.length - 1] += `. Before this job it was complete, and the file on disk cannot give that back. ${require('./office-edit.cjs').again(twin, file)}`
        const other1 = kept && !less.length && info.size < 3e6 ? require('./given.cjs').moved(grids(twin), grids(file), asked) : ''
        if (other1) less.push(other1)
        out.unshift(...less)
      }
    }
  } catch {}
  return out.slice(0, 5)
}

// Files that a text names. Names may hold spaces, so the longest one that really exists counts.
const END = /\.(?:csv|tsv|xlsx|json|db|sqlite3?|parquet|log|txt|mbox|gz|xml)(?![\w])(?!\.\w)/gi
function named(text, folder) {
  const out = new Set()
  for (const m of text.matchAll(END)) {
    const words = text.slice(Math.max(0, m.index - 160), m.index + m[0].length).split('\n').at(-1).split(' ').slice(-9)
    for (let i = 0; i < words.length; i++) {
      const name = words.slice(i).join(' ').replace(/^["'`“‘(\[<*_]+/, '')
      try {
        const file = path.resolve(folder, name)
        if (fs.statSync(file).isFile()) { out.add(file); break }
      } catch {}
    }
  }
  return [...out]
}
// "since" is when the job began. A workbook that was changed in its place is compared with what it was then,
// not with the last step, which may already have broken it.
// A file that this job made has no version from before it. Its first draft may have been wrong, so that is no original. When the first copy was made,
// it knew how old the file was. One that was deleted and made anew is as new as a draft.
const own = (file, since) => { try { const e = require('./local-tools.cjs').firstKept(file, since); return (e?.born ?? Math.min(fs.statSync(file).birthtimeMs, e ? fs.statSync(e.backupFile).mtimeMs : Infinity)) >= since } catch { return false } }
// "Make a copy of plan.xlsx named plan 2.xlsx": the new file is measured by the one it was copied from.
const copied = (file, text, folder) => { const f = /\.(?:xlsx|docx)$/i.test(file) && require('./file-place.cjs').copyOf(text, folder, file); return f ? path.resolve(folder, f) : '' }
const twin = (file, text, folder, since) => named(text, folder).find((x) => base(x) === base(file) && path.resolve(x) !== path.resolve(file)) || copied(file, text, folder) || (since && /\.xls[xm]$/i.test(file) && !own(file, since) ? require('./local-tools.cjs').keptBefore(file, since) : '')
function rows(file) {
  const ext = path.extname(file).toLowerCase()
  if (/^\.(?:db|sqlite3?|parquet|gz)$/.test(ext)) return Infinity
  if (ext === '.xlsx') return book(file)?.rows || 0
  if (fs.statSync(file).size > 3e6) return Infinity
  return fs.readFileSync(file, 'utf8').split('\n').length
}
// Large tables that this part of the request is about and that no program has ever opened.
// Whoever adds up three hundred lines by looking at them gets a number, but not the right one.
function byEye(messages, about, file, folder) {
  const calls = messages.flatMap((m) => m.tool_calls || []), said = new Map(messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, typeof m.content === 'string' ? m.content : JSON.stringify(m.content)]))
  const ran = calls.filter((c) => /^(?:run_python|pwsh|bash|sql_query|query_database|inspect_table|analyze_data)$/.test(c.function?.name) || (c.function?.name === 'doc_analytics' && /"(?:sql|query|sql_query)"/.test(c.function.arguments || ''))).filter((c) => said.has(c.id) && !/^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(said.get(c.id))).map((c) => {
    let more = ''
    const f = /"file"\s*:\s*"((?:[^"\\]|\\.)+\.py)"/.exec(c.function.arguments || '')
    if (f) try { more = fs.readFileSync(path.resolve(folder, JSON.parse(`"${f[1]}"`)), 'utf8') } catch {}
    return ((c.function.arguments || '') + more).toLowerCase()
  })
  return named(about, folder).filter((x) => path.resolve(x) !== path.resolve(file) && base(x) !== base(file)).filter((x) => {
    try { if (rows(x) <= 40) return false } catch { return false }
    const name = base(x), ext = path.extname(x).toLowerCase()
    return !ran.some((c) => c.includes(name) || c.includes('*' + ext) || c.includes(`endswith("${ext}`) || c.includes(`endswith(\\"${ext}`) || c.includes(`endswith('${ext}`))
  })
}
module.exports = { defects, unmet, kind, unzip, book, named, twin, byEye, split, few, grids, plain }
