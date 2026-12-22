'use strict'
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
function correct(call, ask, seen = '') {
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
module.exports = { correct, names, swapped }
