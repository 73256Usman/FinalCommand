'use strict'
const fs = require('node:fs'), path = require('node:path')
// Small models swap letters when they copy an unusual name: "fcq" becomes "fqc". A name that the
// user typed is put right again before the tool runs, so nothing is saved or searched under a wrong one.
const WORD = /[\p{L}\d_-]{5,}/gu
const letters = (s) => [...s.toLowerCase()].sort().join('')

function names(ask) {
  const found = new Set()
  // File names, and words with a digit, dash or underscore in them. Ordinary words are never touched.
  for (const m of String(ask).slice(0, 200000).matchAll(/[\p{L}\d_-]+(?:\.[\p{L}\d]{1,8})?/gu)) {
    const [stem, ext] = m[0].split('.')
    if (stem.length >= 5 && (ext || /[\d_-]/.test(stem))) found.add(stem)
  }
  return [...found]
}
// One pair of neighbouring letters is swapped, and everything else is the same.
function swapped(a, b) {
  if (a.length !== b.length || a === b || letters(a) !== letters(b)) return false
  const at = [...a].findIndex((c, i) => c !== b[i])
  return a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2)
}
// "thenind_84.txt" comes back as "ind_84.txt". The ending and every number have to be the same, because
// report_1 and report_2 are two files.
const TOKEN = /[\p{L}\d_-]+\.[\p{L}\d]{1,8}(?![\p{L}\d_.-]*[\p{L}\d])/gu
const files = (ask) => [...new Set(String(ask).slice(0, 20000).match(TOKEN) || [])]
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))
    row = next
  }
  return row[b.length]
}
function repair(text, ask, seen, folder) {
  const known = files(ask)
  if (!known.length) return text
  let shown
  return text.replace(TOKEN, (w) => {
    if (known.includes(w)) return w
    const parts = (s) => [s.slice(s.lastIndexOf('.')).toLowerCase(), (s.match(/\d+/g) || []).join()].join()
    const near = known.filter((k) => parts(k) === parts(w) && k.length >= 8 && distance(k.toLowerCase(), w.toLowerCase()) <= Math.max(2, Math.floor(k.length / 3)))
    if (near.length !== 1) return w
    shown ??= seen().toLowerCase()
    if (shown.includes(w.toLowerCase()) || (folder && fs.existsSync(path.resolve(folder, w)))) return w
    return near[0]
  })
}
function correct(call, ask, seen = '', folder = '') {
  // A new file may have a name that looks like the old one.
  if (call.function.name !== 'write') call.function.arguments = repair(call.function.arguments, ask, () => seen, folder)
  const known = names(ask)
  if (!known.length) return
  const all = new Set(known)
  const before = call.function.arguments
  const after = before.replace(WORD, (w) => {
    if (all.has(w)) return w
    const near = known.filter((k) => swapped(w, k))
    // A name that a tool or the user really showed is a different file, not a slip.
    return near.length === 1 && !seen.includes(w) ? near[0] : w
  })
  if (after !== before) call.function.arguments = after
}
module.exports = { repair, files, correct, names, swapped }
