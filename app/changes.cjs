'use strict'
// What a chat changed in its files: every file with the lines that came and went, and a way back for each.
// Originals come from the copies that are kept before a change. Files that commands and scripts changed
// are found by the time in which the command ran, so this also works in projects without git.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const tools = () => require('./local-tools.cjs')
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.next', '.cache', '.pytest_cache', '.ruff_cache', '.mypy_cache'])
const BIG = 1_500_000, MOST = 400, WALK = 30000
const low = (f) => path.resolve(f).toLowerCase()

let compare
function lines(a, b) {
  if (!compare) {
    const window = {}
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'vendor', 'compare.js'), 'utf8'), { window, setTimeout })
    compare = window.compareLines
  }
  return compare(a, b, { timeout: 700, maxEditLength: 6000 })
}

const ranFile = (sid) => path.join(tools().undoDir(sid), 'ran.json')
function ran(sid) {
  try { return JSON.parse(fs.readFileSync(ranFile(sid), 'utf8')).filter((x) => x.length === 2) } catch { return [] }
}
const within = (windows, t) => windows.some(([a, b]) => t >= a - 40 && t <= b + 40)
// Every file below a folder, without those of installed packages. False when there were too many to look at.
function each(folder, use, time) {
  const end = Date.now() + time, stack = [folder]
  let seen = 0
  while (stack.length && seen < WALK && Date.now() < end) {
    const dir = stack.pop()
    let rows
    try { rows = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const d of rows) {
      seen++
      const file = path.join(dir, d.name)
      if (d.isDirectory()) { if (!SKIP.has(d.name.toLowerCase())) stack.push(file) }
      else if (d.isFile()) use(file)
    }
  }
  return !stack.length
}
// What a tool can change is noted before it runs: the names in the project, and a copy of the files that a command names.
function begin(folder, command, workdir = folder) {
  const names = new Map(), whole = each(folder, (f) => names.set(low(f), f), 800)
  const named = tools().keepNamed(command, workdir)
  return { from: Date.now(), folder, names, whole, named }
}
// The first thing that happened to a name in this chat: true when it was made, false when it went away. Windows gives a file
// that a program saves anew a new birthday, so only this tells which file is new and may be removed by Undo.
const firstFile = (sid) => path.join(tools().undoDir(sid), 'names.json')
function firsts(sid) {
  try { return JSON.parse(fs.readFileSync(firstFile(sid), 'utf8')) } catch { return {} }
}
function note(sid, { from, folder, names, whole, named }) {
  const all = firsts(sid), had = new Set(Object.keys(all).map(low)), now = new Map(), count = had.size, windows = ran(sid)
  const add = (key, file, made) => { if (!had.has(key)) { had.add(key); all[file] = made } }
  each(folder, (f) => now.set(low(f), f), 800)
  tools().settleNamed(named, from, { cwd: folder, chat: sid }, [...now].filter(([key]) => !names.has(key)).map((x) => x[1]))
  // Office and databases put small files beside an open one and take them away again.
  for (const [key, f] of names) if (!now.has(key) && !/[\\/]~\$[^\\/]*$|\.tmp$|-(?:wal|shm|journal)$/.test(key) && !fs.existsSync(f)) add(key, f, false)
  // An old file that only got another name or place keeps its birthday, and is not new.
  if (whole) for (const [key, f] of now) if (!names.has(key) && within(windows, fs.statSync(f, { throwIfNoEntry: false })?.birthtimeMs)) add(key, f, true)
  if (had.size > count) fs.writeFileSync(firstFile(sid), JSON.stringify(all))
}
// A tool ran from one moment to another. Moments that lie close together become one.
function record(sid, run, to = Date.now()) {
  const { from } = run
  try {
    const all = ran(sid), last = all.at(-1)
    if (last && from - last[1] < 1500 && from >= last[0]) last[1] = Math.max(last[1], to)
    else all.push([from, to])
    fs.writeFileSync(ranFile(sid), JSON.stringify(all.slice(-1500)))
  } catch {}
  try { if (run.names) note(sid, run) } catch {}
}
function walk(folder, windows) {
  const out = [], first = Math.min(...windows.map((w) => w[0]))
  const during = (t) => t >= first - 40 && within(windows, t)
  each(folder, (file) => {
    let s
    try { s = fs.statSync(file) } catch { return }
    const born = during(s.birthtimeMs)
    if (born || during(s.mtimeMs)) out.push({ file, born })
  }, 1500)
  return out
}
function read(file) {
  try {
    const s = fs.statSync(file)
    if (!s.isFile()) return null
    return s.size > BIG * 4 ? { big: s.size, time: s.mtimeMs } : fs.readFileSync(file)
  } catch { return null }
}
// Large files are compared piece by piece, so they never lie in memory as a whole.
function alike(a, b) {
  const open = []
  try {
    for (const f of [a, b]) open.push(fs.openSync(f, 'r'))
    const [x, y] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)]
    for (;;) {
      const n = fs.readSync(open[0], x), m = fs.readSync(open[1], y)
      if (n !== m || !x.subarray(0, n).equals(y.subarray(0, m))) return false
      if (!n) return true
    }
  } catch { return false } finally { for (const f of open) fs.closeSync(f) }
}
function text(data) {
  if (data === null) return ''
  if (!Buffer.isBuffer(data) || data.length > BIG) return
  const wide = data[0] === 0xff && data[1] === 0xfe
  if (!wide && data.subarray(0, 8000).includes(0)) return
  return data.toString(wide ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}
// The first original of every file, null for a file that this chat made, or undefined when nobody has the original.
function origins(sid, folder) {
  const windows = ran(sid), known = new Map(), first = firsts(sid), made = new Set(Object.keys(first).filter((f) => first[f]).map(low))
  const during = (ts) => within(windows, Date.parse(ts))
  const inside = (f) => !folder || (low(f) + path.sep).startsWith(low(folder) + path.sep)
  // Another chat can work at the same time. A copy without the name of its chat belongs to the folder it was made in.
  const kept = tools().keptByCommands().filter((e) => (e.chat ? e.chat === sid : during(e.ts) && (inside(e.cwd || e.file) || inside(e.file))))
  const own = tools().loadUndoStack(sid).filter((e) => e.tool !== 'undo' && e.tool !== 'redo')
  for (const e of [...own, ...kept].sort((a, b) => String(a.ts).localeCompare(String(b.ts)))) {
    if (!known.has(low(e.file))) known.set(low(e.file), { file: e.file, copy: e.existed ? e.backupFile : null })
  }
  if (windows.length && folder) {
    for (const x of walk(folder, windows)) if (!known.has(low(x.file))) known.set(low(x.file), { file: x.file, copy: x.born && made.has(low(x.file)) ? null : undefined })
  }
  for (const f in first) if (!first[f] && !known.has(low(f)) && !fs.existsSync(f)) known.set(low(f), { file: f, copy: undefined })
  return known
}
const kept = new Map()
function count(o) {
  // Nothing is compared twice while neither side changed.
  let s
  try { s = fs.statSync(o.file) } catch {}
  const id = low(o.file) + '|' + o.copy, print = s ? s.size + '|' + s.mtimeMs : 'gone', had = kept.get(id)
  if (had?.print === print) return had.row
  const row = look(o)
  if (kept.size > 3000) kept.clear()
  kept.set(id, { print, row })
  return row
}
function look({ file, copy }) {
  const now = read(file), was = copy ? read(copy) : null
  if (copy !== null && was === null) return { kind: now === null ? 'gone' : 'changed', added: 0, removed: 0, plain: false, back: false }
  if (now === null && was === null) return null
  if (Buffer.isBuffer(now) && Buffer.isBuffer(was) ? now.equals(was) : now?.big && now.big === was?.big && alike(file, copy)) return null
  const row = { kind: was === null ? 'new' : now === null ? 'deleted' : 'changed', added: 0, removed: 0, plain: false, back: true }
  const a = text(was), b = text(now)
  if (a === undefined || b === undefined) return row
  row.plain = true
  for (const p of !a || !b ? [{ added: !a, removed: !b, count: (a || b).split('\n').length - ((a || b).endsWith('\n') || !(a || b) ? 1 : 0) }] : lines(a, b) || [{ added: true, count: b.split('\n').length }, { removed: true, count: a.split('\n').length }]) {
    if (p.added) row.added += p.count
    if (p.removed) row.removed += p.count
  }
  // Only the ends of the lines differ, so there is nothing to look at.
  return was !== null && now !== null && a === b ? null : row
}
function list(sid, folder) {
  const files = [], undone = []
  if (!sid) return { files, undone, added: 0, removed: 0 }
  // What Undo put back can be brought again, also after the view was closed.
  const last = new Map(tools().loadUndoStack(sid).map((e) => [low(e.file), e]))
  for (const [key, o] of origins(sid, folder)) {
    const e = last.get(key), row = count(o), old = !row && e?.tool === 'undo' && look({ file: e.backupFile, copy: o.copy })
    if (!row && !old) continue
    const near = folder ? path.relative(folder, o.file) : ''
    const inside = near && !near.startsWith('..') && !path.isAbsolute(near)
    ;(row ? files : undone).push({ file: o.file, name: path.basename(o.file), place: inside ? path.dirname(near).replace(/^\.$/, '').replaceAll('\\', '/') : path.basename(path.dirname(o.file)), ...(row || { ...old, id: e.id }) })
  }
  for (const x of [files, undone]) x.sort((a, b) => a.place.localeCompare(b.place) || a.name.localeCompare(b.name))
  return { files: files.slice(0, MOST), undone: undone.slice(0, MOST), more: Math.max(0, files.length - MOST), added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) }
}
const find = (sid, folder, file) => {
  const o = origins(sid, folder).get(low(file))
  if (!o) throw Error('This file was not changed in this chat.')
  return o
}
// The changed places with a few lines around them. Every row: [kind, old line, new line, text].
function detail(sid, folder, file, around = 3) {
  const o = find(sid, folder, file), row = look(o)
  if (!row) return { rows: [], same: true }
  if (!row.plain) return { ...row, rows: [] }
  const a = text(o.copy ? read(o.copy) : null), b = text(read(o.file)), all = []
  const parts = !a ? [{ added: true, value: b }] : !b ? [{ removed: true, value: a }] : lines(a, b) || [{ removed: true, value: a }, { added: true, value: b }]
  let x = 1, y = 1
  for (const p of parts) {
    const t = p.value.split('\n')
    if (t.at(-1) === '') t.pop()
    for (const l of t) all.push(p.added ? ['+', 0, y++, l] : p.removed ? ['-', x++, 0, l] : [' ', x++, y++, l])
  }
  const show = new Set()
  all.forEach((r, i) => { if (r[0] !== ' ') for (let k = i - around; k <= i + around; k++) show.add(k) })
  const rows = []
  let gap = 0
  for (let i = 0; i < all.length && rows.length < 4000; i++) {
    if (!show.has(i)) { gap++; continue }
    if (gap) rows.push(['…', 0, 0, gap]), (gap = 0)
    rows.push([all[i][0], all[i][1], all[i][2], all[i][3].length > 2000 ? all[i][3].slice(0, 2000) + '…' : all[i][3]])
  }
  if (gap && rows.length < 4000) rows.push(['…', 0, 0, gap])
  return { ...row, rows, cut: rows.length >= 4000 }
}
// Puts one file back as it was before this chat. What it holds now is kept first, so this can be taken back as well.
function undo(sid, folder, file) {
  const o = find(sid, folder, file)
  if (o.copy === undefined) throw Error('There is no earlier copy of this file.')
  // A command made this file, so no copy says yet that it was not there before.
  if (o.copy === null && !tools().loadUndoStack(sid).some((e) => low(e.file) === low(o.file) && e.tool !== 'undo' && e.tool !== 'redo')) tools().storeOriginal(sid, { tool: 'command', file: o.file, data: null })
  return { id: tools().putBack(sid, { file: o.file, existed: !!o.copy, backupFile: o.copy }).id }
}
function redo(sid, folder, id) {
  const e = tools().loadUndoStack(sid).find((x) => x.id === id && x.tool === 'undo')
  if (!e) throw Error('That version is no longer here.')
  tools().putBack(sid, e, 'redo')
}
// Large folders and long files are looked at beside the app, so its window never waits for them.
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const work = { find, list, detail, undo, redo }
let worker, next = 0
const open = new Map()
function ask(op, ...args) {
  if (!worker) {
    worker = new Worker(__filename, { workerData: 'fc-changes', env: { ...process.env, ...(module.exports.home && { DSH_HOME: module.exports.home }) } })
    worker.unref()
    worker.on('message', ({ id, value, error }) => {
      const q = open.get(id)
      open.delete(id)
      error === undefined ? q?.resolve(value) : q?.reject(Error(error))
    })
    const lost = () => {
      worker = null
      for (const q of open.values()) q.reject(Error('The changes could not be read. Please try again.'))
      open.clear()
    }
    worker.on('error', lost)
    worker.on('exit', lost)
  }
  return new Promise((resolve, reject) => {
    open.set(++next, { resolve, reject })
    worker.postMessage({ id: next, op, args })
  })
}
if (!isMainThread && workerData === 'fc-changes')
  parentPort.on('message', ({ id, op, args }) => {
    try { parentPort.postMessage({ id, value: work[op](...args) }) } catch (e) { parentPort.postMessage({ id, error: String(e.message || e) }) }
  })
module.exports = { begin, record, ask, ...work }
