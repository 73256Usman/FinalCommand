'use strict'
// A script writes formulas without their results. Excel works them out when it opens the file, but the preview, a script
// that reads the file again and the model see empty cells. So the results are worked out right away and put beside the
// formulas. Nothing else in the file changes.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), zlib = require('node:zlib')
const { execFile } = require('node:child_process')
const LIMIT = 8e6, SHEET = /^xl\/worksheets\/[^/]+\.xml$/, CELL = /<c\b((?:[^>]*?[^>/])?)>((?:(?!<\/c>)[\s\S])*?<f[\s>/](?:(?!<\/c>)[\s\S])*?)<\/c>/g
const empty = (inside) => !/<v[^>/]*>[^<]/.test(inside), at = (attrs) => /\br="([A-Z]+\d+)"/.exec(attrs)?.[1]
// A function this PC does not know is left to Excel. An error the file really has is worth seeing.
const UNKNOWN = /#NAME\?|^Err:/

function entries(b) {
  let p = b.length - 22
  while (p >= 0 && b.readUInt32LE(p) !== 0x06054b50) p--
  if (p < 0) return null
  const out = []
  let c = b.readUInt32LE(p + 16)
  for (let i = b.readUInt16LE(p + 10); i > 0; i--) {
    const n = b.readUInt16LE(c + 28), more = b.readUInt16LE(c + 30) + b.readUInt16LE(c + 32), from = b.readUInt32LE(c + 42)
    const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28)
    out.push({ name: b.toString('utf8', c + 46, c + 46 + n), head: Buffer.from(b.subarray(c, c + 46 + n)), how: b.readUInt16LE(c + 10), data: b.subarray(start, start + b.readUInt32LE(c + 20)) })
    c += 46 + n + more
  }
  return out
}
const text = (e) => (e.how === 8 ? zlib.inflateRawSync(e.data, { maxOutputLength: 60e6 }) : e.data).toString('utf8')
function put(e, value) {
  const raw = Buffer.from(value, 'utf8')
  e.data = zlib.deflateRawSync(raw)
  e.how = 8
  e.head.writeUInt16LE(8, 10)
  e.head.writeUInt32LE(zlib.crc32(raw), 16)
  e.head.writeUInt32LE(e.data.length, 20)
  e.head.writeUInt32LE(raw.length, 24)
}
function pack(list) {
  const parts = [], heads = []
  let size = 0
  for (const e of list) {
    const name = e.head.subarray(46), local = Buffer.alloc(30)
    // Sizes stand in the head of each part, so no part has them behind its data.
    e.head.writeUInt16LE(e.head.readUInt16LE(8) & ~8, 8)
    e.head.writeUInt16LE(0, 30)
    e.head.writeUInt16LE(0, 32)
    e.head.writeUInt32LE(size, 42)
    local.writeUInt32LE(0x04034b50, 0)
    e.head.copy(local, 4, 6, 28)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, e.data)
    size += 30 + name.length + e.data.length
    heads.push(e.head)
  }
  const dir = Buffer.concat(heads), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(list.length, 8)
  end.writeUInt16LE(list.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(size, 16)
  return Buffer.concat([...parts, dir, end])
}
// The sheets of a workbook by their name, because another program numbers the parts anew.
function sheets(list) {
  const get = (n) => { const e = list.find((x) => x.name === n); return e ? text(e) : '' }
  const goes = new Map([...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]*)"/.exec(m[0])?.[1], /\bTarget="\/?(?:xl\/)?([^"]*)"/.exec(m[0])?.[1]]))
  return new Map([...get('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map((m) => [/\bname="([^"]*)"/.exec(m[0])?.[1], 'xl/' + goes.get(/\br:id="([^"]*)"/.exec(m[0])?.[1])]))
}
function open(file, limit = LIMIT) {
  try {
    const info = fs.statSync(file)
    if (!/\.xls[xm]$/i.test(file) || !info.isFile() || info.size > limit) return null
    const list = entries(fs.readFileSync(file))
    const bare = list?.some((e) => SHEET.test(e.name) && [...text(e).matchAll(CELL)].some((m) => empty(m[2])))
    return bare ? { list, at: info.mtimeMs, size: info.size } : null
  } catch { return null }
}
function calculate(from, to, signal, time) {
  return new Promise((resolve) => {
    const node = path.join(__dirname, '../runtime/harness/node.exe')
    execFile(fs.existsSync(node) ? node : process.execPath, [__filename, from, to, time - 5000], { windowsHide: true, timeout: time, signal }, (e) => resolve(!e && fs.existsSync(to)))
  })
}
// Excel only knows its newer functions in a file under their long name. Written without it, they show #NAME? until somebody types them again.
// FILTER and SORT are called like functions of its web version there.
const LISTS = /(?<![\w.])(?=(?:FILTER|SORT)\()/g
const NEWER = /(?<![\w.])(?=(?:MAXIFS|MINIFS|IFS|SWITCH|CONCAT|TEXTJOIN|XLOOKUP|XMATCH|UNIQUE|SORTBY|SEQUENCE|IFNA|DAYS|STDEV\.[SP]|VAR\.[SP]|PERCENTILE\.(?:INC|EXC)|QUARTILE\.(?:INC|EXC)|RANK\.(?:EQ|AVG)|MODE\.SNGL)\()/g
const long = (xml) => xml.replace(/(<f\b[^>]*>)([^<]+)/g, (all, tag, x) => tag + x.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.replace(NEWER, '_xlfn.').replace(LISTS, '_xlfn._xlws.'))).join(''))
const seen = new Map()
// Works out one workbook. Says how many results were put in.
async function fill(file, signal, { limit = LIMIT, time = 25000 } = {}) {
  const was = open(file, limit)
  if (!was || seen.get(file) === was.at) return 0
  seen.set(file, was.at)
  if (seen.size > 200) seen.delete(seen.keys().next().value)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-sheet-'))
  let named = 0
  for (const e of was.list) if (SHEET.test(e.name)) { const xml = text(e), next = long(xml); if (next !== xml) { put(e, next); named++ } }
  try {
    if (named && !/m$/i.test(file)) fs.writeFileSync(path.join(dir, 'in.xlsx'), pack(was.list))
    else if (/m$/i.test(file)) {
      // The calculation only takes a workbook that does not call itself one with macros.
      const plain = entries(fs.readFileSync(file)), kinds = plain.find((e) => e.name === '[Content_Types].xml')
      put(kinds, text(kinds).replace('application/vnd.ms-excel.sheet.macroEnabled.main+xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'))
      fs.writeFileSync(path.join(dir, 'in.xlsx'), pack(plain))
    } else fs.copyFileSync(file, path.join(dir, 'in.xlsx'))
    if (!(await calculate(path.join(dir, 'in.xlsx'), path.join(dir, 'out.xlsx'), signal, time))) return 0
    const done = entries(fs.readFileSync(path.join(dir, 'out.xlsx'))), there = sheets(done)
    let count = 0
    for (const [name, part] of sheets(was.list)) {
      const mine = was.list.find((e) => e.name === part), other = done.find((e) => e.name === there.get(name))
      if (!mine || !other) continue
      const values = new Map([...text(other).matchAll(CELL)].map((m) => [at(m[1]), { type: /\bt="(\w+)"/.exec(m[1])?.[1], v: /<v[^>]*>([^<]*)<\/v>/.exec(m[2])?.[1] }]))
      const before = count
      const xml = text(mine).replace(CELL, (all, attrs, inside) => {
        const got = values.get(at(attrs))
        if (!empty(inside) || !got || got.v === undefined || got.type === 's' || UNKNOWN.test(got.v)) return all
        count++
        const type = /^(?:str|b|e)$/.test(got.type) ? ` t="${got.type}"` : ''
        return `<c${attrs.replace(/\s*\bt="\w*"/, '')}${type}>${inside.replace(/<v\b[^>]*\/>|<v\b[^>]*>\s*<\/v>/, '')}<v>${got.v}</v></c>`
      })
      if (count > before) put(mine, xml)
    }
    const now = fs.statSync(file)
    // Someone saved the file meanwhile: theirs counts.
    if (!(count || named) || now.mtimeMs !== was.at || now.size !== was.size) return 0
    const next = path.join(dir, 'next.xlsx')
    fs.writeFileSync(next, pack(was.list))
    fs.copyFileSync(next, file)
    return count
  } catch {
    return 0
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
  }
}
// The wrong formulas of a new workbook, where the right one is certain, are put right at once. Told of them, a small model writes the whole script anew
// with other mistakes, or leaves them. Only the text of the formula changes, and a workbook that was there before the request stays as it is.
const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'), safe = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// With the copy from before the request, only a formula that stood nowhere in it is touched: a script had put a wrong one over the right one of the person.
function correct(file, before = '', asked = '') {
  const done = []
  try {
    const { check } = require('./sheet-sums.cjs'), { grids } = require('./defects.cjs')
    const wrong = () => { const all = grids(file); if (all.length >= 40) return []; const book = new Map(all.map((s) => [s.name.toLowerCase(), Object.assign(s.rows, { sheet: s.name })])); return all.flatMap(({ name, rows }) => check(rows, name, book).map((o) => ({ ...o, name }))) }
    // A formula that the person wrote into the request stays as it is.
    const said = asked.replace(/[\s$]/g, '').toLowerCase(), wished = (x) => said.includes('=' + x.replace(/[\s$]/g, '').toLowerCase())
    const had = new Set(before ? grids(before).flatMap(({ rows }) => [...rows.values()].flatMap((r) => [...r.values()].filter((o) => o.x).map((o) => o.x))) : [])
    // One wrong cell can hide another that reads it.
    for (let round = 0, now = wrong(); round < 3 && now.length; round++) {
      const sure = now.filter((o) => o.sure && (!o.text || !before) && !o.only && !o.cells && o.right && (o.text || o.right !== o.x) && !had.has(o.x) && !wished(o.x)), info = fs.statSync(file)
      if (!sure.length || info.size > LIMIT) break
      const old = fs.readFileSync(file), list = entries(old), parts = sheets(list), put1 = []
      for (const o of sure) {
        const e = list.find((x) => x.name === parts.get(o.name) || x.name === parts.get(safe(o.name)))
        if (!e) continue
        const xml = text(e), next = xml.replace(o.text ? WORDS : CELL, (all, attrs, inside) => (at(attrs) !== o.here ? all : o.text ? `<c${attrs.replace(/\s*\bt="\w*"/, '')}><f>${safe(o.right)}</f><v></v></c>` : inside.replace(/<f>([^<]*)<\/f>/, (f, x) => (plain(x) === o.x ? `<f>${safe(o.right)}</f>` : f)) === inside ? all : `<c${attrs.replace(/\s*\bt="\w*"/, '')}>${inside.replace(/<f>[^<]*<\/f>/, `<f>${safe(o.right)}</f>`).replace(/<v\b[^>]*\/>|<v\b[^>]*>[^<]*<\/v>/, '<v></v>')}</c>`))
        if (next !== xml) put(e, next), put1.push(o)
      }
      if (!put1.length) break
      fs.writeFileSync(file, pack(list))
      const left = wrong()
      // A correction that brings a new fault is none.
      if (left.length >= now.length) { fs.writeFileSync(file, old); break }
      done.push(...put1.map((o) => ({ here: (parts.size > 1 ? o.name + '!' : '') + o.here, was: o.x, now: o.right, what: o.what })))
      now = left
    }
  } catch {}
  return done
}
// A script that copies a .csv writes "420000" as a word, and every sum over such a column is 0. In a new workbook the app makes numbers of them,
// only where the column is one of amounts. Gives the cells it changed.
const WORDS = /<c\b((?:[^>]*?[^>/])?)>((?:(?!<\/c>)[\s\S])*?)<\/c>/g
function numbers(file) {
  try {
    if (fs.statSync(file).size > LIMIT) return []
    const { grids } = require('./defects.cjs'), { texts } = require('./sheet-extras.cjs'), all = grids(file)
    if (all.length >= 40) return []
    const list = entries(fs.readFileSync(file)), parts = sheets(list), done = []
    for (const { name, rows } of all) {
      const top = [...rows].find(([, r]) => [...r.values()].filter((c) => /\p{L}/u.test(c.v)).length >= 2), found = new Map(top ? texts(rows, top[0]).map(([r, c]) => [letter(c) + r, rows.get(r).get(c).v]) : [])
      const e = found.size > 1 && list.find((x) => x.name === parts.get(name) || x.name === parts.get(safe(name)))
      if (!e) continue
      const xml = text(e), next = xml.replace(WORDS, (all, attrs) => { const v = found.get(at(attrs)); if (v === undefined || !/^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?$/.test(v) || !/\bt="(?:s|inlineStr|str)"/.test(attrs)) return all; done.push((parts.size > 1 ? name + '!' : '') + at(attrs)); return `<c${attrs.replace(/\s*\bt="\w*"/, '')}><v>${v.replaceAll(',', '')}</v></c>` })
      if (next !== xml) put(e, next)
    }
    if (done.length) fs.writeFileSync(file, pack(list))
    return done
  } catch { return [] }
}
// The workbooks that the last steps made or changed.
async function settle(messages, folder, signal, turn) {
  if (!folder) return
  const asked = messages.filter((m) => m.role === 'user').map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((x) => x.text || '').join(' '))).join('\n').slice(-200000)
  const last = messages.findLastIndex((m) => m.role === 'assistant'), calls = new Map((messages[last]?.tool_calls || []).map((c) => [c.id, c.function]))
  for (const m of messages.slice(last + 1)) {
    const f = m.role === 'tool' && calls.get(m.tool_call_id), said = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((x) => x.text || '').join('') : ''
    if (!f || !/\.xlsx\b/i.test(said + f.arguments)) continue
    let input = {}
    try { input = JSON.parse(f.arguments) } catch {}
    for (const file of require('./step-notes.cjs').results(f.name, input, said, folder).slice(0, 6)) if (!/^\.\.|:/.test(path.relative(folder, file))) {
      if (turn?.at && /^(?:run_python|edit)$/.test(f.name) && /\.xlsx$/i.test(file)) { if (f.name === 'run_python' && isNew(file, turn)) { const words = numbers(file); if (words.length) (turn.numbered ??= new Map()).set(path.resolve(file).toLowerCase(), words) } const was = isNew(file, turn) ? '' : require('./local-tools.cjs').keptBefore(file, turn.at), done = was || isNew(file, turn) ? correct(file, was, asked) : []; if (done.length) (turn.corrected ??= new Map()).set(path.resolve(file).toLowerCase(), done) }
      await fill(file, signal)
    }
  }
}
// What a person sees when the file is opened. Without it a model guesses what its formulas give, and says so.
const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
const round = (v) => (/^-?\d+\.\d{5,}$/.test(v) ? String(+Number(v).toFixed(4)) : v)
// A formula that was cut here without a mark was written back into a workbook the way it stood here.
const cut = (x, most) => (x.length > most ? x.slice(0, most) + ' ... cut here' : x)
function table(file, most = 1600) {
  try {
    const all = require('./defects.cjs').grids(file), parts = []
    for (const { name, rows } of all.slice(0, 4)) {
      const list = [...rows].map(([r, row]) => `row ${r}: ${Array.from({ length: Math.min(12, Math.max(...row.keys())) }, (_, i) => { const c = row.get(i + 1); return c ? (c.f ? `${round(c.v) || '?'} (=${cut(c.x, rows.size > 12 ? 60 : 200)})` : round(c.v).slice(0, 60)) : '' }).join(' | ')}`)
      const short = list.length > 22 ? [...list.slice(0, 6), `... ${list.length - 16} rows more ...`, ...list.slice(-10)] : list
      parts.push((all.length > 1 ? `Sheet "${name}"\n` : '') + short.join('\n'))
    }
    return parts.join('\n').slice(0, most)
  } catch { return '' }
}
// How Excel shows a cell of a finished file: "$29,400", "7.00%" or a day. Takes the cells of grids().
function shown(file) {
  const xml = require('./defects.cjs').unzip(file)?.read('xl/styles.xml') || '', own = new Map([...xml.matchAll(/<numFmt\b[^>]*>/g)].map(([m]) => [/numFmtId="(\d+)"/.exec(m)?.[1], (/formatCode="([^"]*)"/.exec(m)?.[1] || '').replaceAll('&quot;', '"').replaceAll('&amp;', '&')]))
  const fixed = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'yyyy-mm-dd', 16: 'yyyy-mm-dd', 17: 'yyyy-mm-dd', 22: 'yyyy-mm-dd' }
  const list = [...(/<cellXfs\b[^>]*>([^]*?)<\/cellXfs>/.exec(xml)?.[1] || '').matchAll(/<xf\b[^>]*>/g)].map(([m]) => { const id = /numFmtId="(\d+)"/.exec(m)?.[1]; return own.get(id) || fixed[id] || '' })
  return (o) => {
    if (!o || o.t || !/^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(o.v)) return o?.v || ''
    const form = (list[o.s] || '').split(';')[0].replace(/\[(?!\$)[^\]]*\]/g, ''), bare = form.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''), n = +o.v
    if (/[yd]/i.test(bare)) return new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10)
    const part = /\.(0+)/.exec(bare)?.[1].length ?? (/0/.test(bare) ? 0 : null), share = bare.includes('%'), value = Math.abs(share ? n * 100 : n)
    const said = part === null ? String(+value.toFixed(2)) : value.toLocaleString('en-US', { minimumFractionDigits: part, maximumFractionDigits: part, useGrouping: bare.includes(',') })
    const sign = /[$€£¥₹]/.exec(form)?.[0] || '', after = sign && form.indexOf(sign) > form.search(/[0#]/)
    return (n < 0 && /[1-9]/.test(said) ? '-' : '') + (after ? `${said} ${sign}` : sign + said) + (share ? '%' : '')
  }
}
// Everything a person sees in the workbook, cell by cell: two files with the same text here are the same for them.
function inFull(file) {
  try {
    const show = shown(file)
    return JSON.stringify(require('./defects.cjs').grids(file).map(({ name, rows }) => [name, [...rows].map(([r, row]) => [r, [...row].map(([c, o]) => [c, o.f ? o.x : '', show(o)])])]))
  } catch { return '' }
}
// "B2 as $5,400.00, C7 as 2026-07-25": one amount and one day of each sheet, for a request about their look. The rows above are shown without it.
function looks(file) {
  try {
    const show = shown(file), out = []
    for (const { name, rows } of require('./defects.cjs').grids(file)) for (const form of [/[$€£¥₹]/, /^\d{4}-\d\d-\d\d$/, /%$/]) {
      const all = [...rows].flatMap(([r, row]) => [...row].filter(([, o]) => (o.f || !o.t) && form.test(show(o)) && show(o) !== o.v).map(([c, o]) => [letter(c) + r, show(o)]))
      if (all.length) out.push(`${name}!${all[0][0]} as ${all[0][1]}${all.length > 1 ? ` (and ${all.length - 1} more like it)` : ''}`)
    }
    return out.slice(0, 6).join(', ')
  } catch { return '' }
}
// The results of the formulas alone, the last ones first of all, since totals stand there.
function worked(file) {
  try {
    const all = require('./defects.cjs').grids(file), list = all.flatMap(({ name, rows }) => [...rows].flatMap(([r, row]) => [...row].filter(([, c]) => c.f && c.v).map(([c, o]) => `${all.length > 1 ? `${name}!` : ''}${letter(c)}${r} is ${round(o.v)} (=${o.x.slice(0, 60)})`)))
    return list.slice(-10).join(', ')
  } catch { return '' }
}
// The rows of a finished workbook, when the script that wrote them has not printed what it calculated.
function unsaid(file, said) {
  const now = table(file, 1200), plain = (s) => s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), told = plain(String(said)), all = [...new Set(plain(now.replace(/^row \d+:/gm, '')).match(/\d+(?:\.\d+)?/g) || [])].filter((n) => n.replace('.', '').length > 2)
  return all.length > 2 && all.filter((n) => told.includes(n)).length < all.length * 0.6 ? now : ''
}
// Whether formulas stand there without their results.
const lacks = (file) => !!open(file, Infinity)
const isNew = (file, turn) => { try { return fs.statSync(file).birthtimeMs >= turn.at - 1000 } catch { return false } }
module.exports = { correct, numbers, fill, lacks, settle, table, worked, unsaid, shown, inFull, looks }

if (require.main === module) {
  const kit = path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/libreoffice-kit/lib/index.js')
  import(require('node:url').pathToFileURL(kit).href)
    .then(async (k) => {
      const c = await k.createConverter({ timeoutMs: Number(process.argv[4]) || 20000 })
      await c.recalculate({ inputPath: process.argv[2], outputPath: process.argv[3], format: 'xlsx' })
      await c.dispose()
      process.exit(0)
    })
    .catch(() => process.exit(1))
}
