'use strict'
// The end check for a long request. Request and results together do not fit into one look, so every
// result file is compared with the parts of the request that speak about it, one file at a time.
const fs = require('node:fs')
const path = require('node:path')
const LONG = 6000
const isLong = (ask) => ask.length > LONG
// A message that was too long for the context is kept word for word in a file.
function original(ask) {
  const { MARK } = require('./long-request.cjs')
  if (!ask.startsWith(MARK)) return ask
  try {
    return fs.readFileSync(/The complete text is in (.+?) \(\d+ lines\)/.exec(ask)[1], 'utf8')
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
const rows = (file, value) => (/\.(?:csv|tsv)$/i.test(file) ? ` It has ${Math.max(0, value.trim().split(/\r?\n/).length - 1)} rows under the header.` : '')
// The questions that are still open: one for each result file of this turn that was not checked in its present state.
async function* questions({ ask, folder, turn, signal }) {
  const files = require('./harness-intel.cjs').requestedFiles(ask)
  const checked = (turn.checkedFiles ??= new Map())
  for (const f of files) {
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
    yield { file: f, parts, value, facts: rows(file, value) }
  }
}
module.exports = { isLong, original, about, content, questions, LONG }
