'use strict'
// The end check for a long request. Request and results together do not fit into one look, so every
// result file is compared with the parts of the request that speak about it, one file at a time.
const fs = require('node:fs')
const path = require('node:path')
const LONG = 6000
// Many results do not fit into one look either, however short the request is.
const MANY = 5
const isLong = (ask) => ask.length > LONG || require('./harness-intel.cjs').requestedFiles(ask).length >= MANY
// A message that was too long for the context is kept word for word in a file.
function original(ask) {
  const { MARK } = require('./long-request.cjs')
  if (!ask.startsWith(MARK)) return ask
  try {
    const later = ask.indexOf('\n\nAdded later, and it counts more')
    return fs.readFileSync(/The complete text is in (.+?) \(\d+ lines\)/.exec(ask)[1], 'utf8') + (later < 0 ? '' : ask.slice(later))
  } catch {
    return ask
  }
}
// The paragraphs that name this file, and those that name nothing but its folder or task number are left out.
function about(ask, file, max = 2200) {
  const name = path.basename(file).toLowerCase()
  const parts = ask.replaceAll('\r\n', '\n').split(/\n\s*\n|\n(?=\s*(?:[-*•]|\d+[.)]|task\b))/i).map((s) => s.trim()).filter(Boolean)
  let room = max
  return parts.filter((p) => p.toLowerCase().includes(name)).map((p) => {
    if (p.length <= 1500) return p
    // One endless paragraph: the sentences around the name.
    const at = p.toLowerCase().indexOf(name)
    return '…' + p.slice(Math.max(0, at - 700), at + 700) + '…'
  }).filter((p) => (room -= p.length) >= 0)
}
async function content(file, room, signal) {
  const kind = path.extname(file).toLowerCase()
  if (require('./document-search.cjs').opens(file)) {
    const { list } = await require('./document-search.cjs').parts(file, signal)
    return list.map((p) => (p.place === 'text' ? '' : `[${p.place}]\n`) + p.text).join('\n\n').slice(0, room)
  }
  if (!/^\.(?:json|csv|tsv|txt|md|html?|xml|ya?ml|ini|toml|ps1|bat|sh|sql|ics|svg|css|js|cjs|mjs|ts|py)$/.test(kind)) return ''
  const value = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  if (value.includes('\0')) return ''
  if (value.length <= room) return value
  return value.slice(0, room * 0.65) + `\n[… ${value.length - room} characters are left out here …]\n` + value.slice(-room * 0.35)
}
// What the app itself can see: a wrong kind of file, empty cells, lost formulas, typed numbers, tables that nothing ever counted.
function facts(file, parts, { ask, folder, turn, messages }) {
  const wrong = require('./defects.cjs'), out = []
  const about = parts.join('\n'), bad = wrong.defects(file, { about, twin: wrong.twin(file, ask, folder), asked: ask })
  if (bad.length) out.push(`Checked by the app: this file ${bad.join('; it ')}.`)
  const typed = require('./step-notes.cjs').typedNumbers(file, turn)
  if (typed.length) out.push(`These numbers were typed by hand and no script has calculated them: ${wrong.few(typed, 12)}. Calculate them from the source with run_python and correct the file in the same script.`)
  const eye = messages ? wrong.byEye(messages, about, file, folder) : []
  if (eye.length) out.push(`No script has read ${wrong.few(eye.map((x) => path.relative(folder, x)), 4)} so far, so nothing in this file that depends on it is calculated. Read it with run_python, calculate, and correct the file in the same script.`)
  return out.length ? '\n' + out.join('\n') : ''
}
const rows = (file, value) => (/\.(?:csv|tsv)$/i.test(file) ? ` It has ${Math.max(0, value.trim().split(/\r?\n/).length - 1)} rows under the header.` : '')
const strange = (turn, folder, file) => {
  const notes = require('./step-notes.cjs'), found = turn.words ? notes.invented(turn, folder).find((x) => x.file === file) : null
  return found ? `\nThese names in it stand in no message, file or tool result of the job, so they are probably invented: ${found.names.slice(0, 20).join(', ')}. ${notes.LOOK} Correct the file with run_python from the source.` : ''
}
// What every result really holds: pages, slides, entries, rows. One program for all of them.
async function look(files, signal) {
  const { execFile } = require('node:child_process'), python = path.resolve(__dirname, '../runtime/python/python.exe')
  const code = 'import sys,json,fc_seen\nout={}\nfor p in json.loads(sys.argv[1]):\n    try: out[p]=fc_seen.inside(p).strip()[1:-1]\n    except Exception: pass\nprint(json.dumps(out))'
  return new Promise((done) => execFile(python, ['-I', '-c', code, JSON.stringify(files)], { windowsHide: true, timeout: 30000, maxBuffer: 4e6, signal }, (e, out) => { try { done(JSON.parse(out)) } catch { done({}) } }))
}
// Pictures and tables cannot be seen in the text of an Office file or a PDF, so they are counted.
async function holds(file, parts, signal) {
  if (!/\.(?:docx|pptx|pdf|xlsx)$/i.test(file)) return ''
  const { execFile } = require('node:child_process'), python = path.resolve(__dirname, '../runtime/python/python.exe')
  const got = await new Promise((done) => execFile(python, ['-I', '-c', 'import sys,json,fc_office;print(json.dumps(fc_office.counts(sys.argv[1])))', file], { windowsHide: true, timeout: 30000, signal }, (e, out) => { try { done(JSON.parse(out)) } catch { done(null) } }))
  if (!got || got.pictures === undefined) return ''
  const n = got.pictures + (got.charts || 0), asks = /\b(?:chart|graph|picture|image|diagram|photo|logo|plot|figure|screenshot)s?\b/i.test(parts.join('\n'))
  // Drawn shapes in a PDF are no pictures, so an empty count proves nothing there.
  if (/\.pdf$/i.test(file)) return n ? `\nIt holds ${n} picture${n > 1 ? 's' : ''}.` : ''
  return `\nIt really holds ${n || 'no'} picture${n === 1 ? '' : 's'} or charts${got.tables !== undefined ? ` and ${got.tables || 'no'} table${got.tables === 1 ? '' : 's'}` : ''}.` + (asks && !n ? ' The request speaks of one, so it is missing.' : '')
}
// The questions that are still open: one for each result file of this turn that was not checked in its present state.
// "only" picks the files that are looked at now, when the job itself is still running.
async function* questions({ ask, folder, turn, signal, messages, only = () => true }) {
  const files = require('./harness-intel.cjs').requestedFiles(ask)
  const checked = (turn.checkedFiles ??= new Map())
  const there = files.slice(0, 40).filter((f) => { try { return fs.statSync(path.resolve(folder, f)).size < 30e6 } catch { return false } })
  const inside = there.length ? await look(there.map((f) => path.resolve(folder, f)), signal) : {}
  // Two results that do not fit together are only seen side by side.
  const others = (own) => there.filter((f) => f !== own).map((f) => `${f}: ${(inside[path.resolve(folder, f)] || 'exists').slice(0, 170)}`).join('\n').slice(0, 2600)
  for (const f of files) {
    if (!only(f)) continue
    const file = path.resolve(folder, f)
    let info
    try { info = fs.statSync(file) } catch { continue }
    if (!info.isFile() || info.size > 30e6 || (turn.at && info.mtimeMs < turn.at - 1000)) continue
    // Two looks at one file are enough. A third one only goes back and forth.
    const times = checked.get(file)
    if (times?.at === info.mtimeMs || times?.n >= 2) continue
    checked.set(file, { at: info.mtimeMs, n: (times?.n || 0) + 1 })
    const parts = about(ask, f)
    if (!parts.length) continue
    let value = ''
    try { value = await content(file, 7000, signal) } catch (e) { signal?.throwIfAborted(); value = `(cannot be opened: ${String(e.message).slice(0, 160)})` }
    if (!value.trim()) continue
    const proven = !times && require('./defects.cjs').defects(file, { about: parts.join('\n'), twin: require('./defects.cjs').twin(file, ask, folder), asked: ask }).length > 0
    yield { file: f, parts, value, proven, others: others(f), facts: (inside[file] ? `\nThe app has counted: ${inside[file]}.` : rows(file, value)) + (await holds(file, parts, signal)) + strange(turn, folder, file) + facts(file, parts, { ask, folder, turn, messages }) }
  }
}
module.exports = { facts, isLong, original, about, content, questions, LONG }
