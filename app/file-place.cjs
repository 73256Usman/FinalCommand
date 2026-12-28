'use strict'
// "Write the name into top.txt" does not say where. A result counts wherever in the project it was made.
const fs = require('node:fs'), path = require('node:path')
const SKIP = /^(?:node_modules|\.git|\.venv|__pycache__|\.dsh|dist|build)$/i
let last = { key: '', at: 0, map: null }
// Files by name, in the folders of the project, nearest first. A few hundred folders at most.
function names(folder) {
  if (last.key === folder && Date.now() - last.at < 400) return last.map
  const map = new Map(), queue = [[folder, 0]]
  for (let seen = 0, i = 0; i < queue.length && i < 400 && seen < 6000; i++) {
    const [dir, deep] = queue[i]
    let rows = []
    try { rows = fs.readdirSync(dir, { withFileTypes: true }) } catch {}
    for (const r of rows) {
      seen++
      const low = r.name.toLowerCase(), full = path.join(dir, r.name)
      map.has(low) ? map.get(low).push(full) : map.set(low, [full])
      if (r.isDirectory() && deep < 5 && !SKIP.test(r.name)) queue.push([full, deep + 1])
    }
  }
  last = { key: folder, at: Date.now(), map }
  return map
}
/** Where a file or folder of the request is. Without one, where it was expected. */
function place(folder, file, since = 0) {
  const straight = path.resolve(folder, file)
  if (/[\\/]/.test(file) || fs.existsSync(straight)) return straight
  const made = (names(folder).get(file.toLowerCase()) || []).map((f) => { try { return [f, fs.statSync(f).mtimeMs] } catch { return [f, -1] } })
    .filter(([, at]) => at >= 0 && at >= since - 1000).sort((a, b) => b[1] - a[1])
  return made[0]?.[0] || straight
}
const there = (folder, file, since) => fs.existsSync(place(folder, file, since))
// Every file of that name in the project.
const all = (folder, name) => (names(folder).get(name.toLowerCase()) || []).filter((f) => { try { return fs.statSync(f).isFile() } catch { return false } })
// Files whose name shares a word with a missing one: "report-final.html" and "Final report v2.docx".
function alike(folder, name) {
  const parts = (s) => new Set(s.toLowerCase().replace(/\.[a-z]\w{1,4}$/, '').match(/\p{L}{3,}|\d{2,}/gu) || []), want = parts(name), rows = []
  for (const list of names(folder).values()) for (const f of list) {
    const same = [...parts(path.basename(f))].filter((w) => want.has(w)).length
    if (same) rows.push([same, f])
  }
  const best = Math.max(0, ...rows.map((r) => r[0]))
  return rows.filter((r) => r[0] === best && fs.statSync(r[1], { throwIfNoEntry: false })?.isFile()).map((r) => path.relative(folder, r[1]).replaceAll('\\', '/')).slice(0, 5)
}
// Files or folders that a text names just as they stand on the disk, also with spaces and signs: O'Connor & Co (Q4)/sales #1.csv. "ends" finds where
// such a name can end. A name may have caught words before it, so the longest one that exists is right.
function named(said, folder, ends, kind = 'isFile') {
  const out = new Set()
  for (const m of String(said).matchAll(ends)) {
    const words = said.slice(Math.max(0, m.index - 200), m.index + m[0].length).split('\n').at(-1).split(' ').slice(-12)
    for (let i = 0; i < words.length; i++) {
      const name = words.slice(i).join(' '), bare = name.replace(/^["'`“‘(\[<*_]+/, '')
      const real = [name, bare].find((n) => { try { return fs.statSync(path.resolve(folder, n))[kind]() } catch { return false } })
      if (real) { out.add(real); break }
    }
  }
  return [...out]
}
// "Edit report.docx in a new copy", "make a copy of plan.xlsx named plan 2.xlsx": the one file that a new file is to be a copy of, or an empty string.
function copyOf(said, folder, file) {
  const ext = path.extname(file).toLowerCase(), all = folder && /^\.\w{1,5}$/.test(ext) ? named(said, folder, new RegExp(`\\${ext}(?![\\p{L}\\p{N}])`, 'giu')).filter((f) => path.resolve(folder, f) !== path.resolve(folder, file)) : []
  if (all.length !== 1) return ''
  const low = said.toLowerCase(), name = all[0].toLowerCase(), at = low.indexOf(name), before = low.slice(0, at), after = low.slice(at + name.length), to = low.indexOf(path.basename(file).toLowerCase())
  // Another file that the request names has a content of its own.
  if (to >= 0 && !(to > at && /^["'`”)]*(?:,? call it|\s+(?:as|to|into|called|named|with the name|under the name))\s+["'`“]*(?:[\w.-]+[\\/])*$/.test(low.slice(at + name.length, to)))) return ''
  // Without its name in the request, a new file is the copy when it is called like it: report-copy.docx.
  const stem = path.basename(name, ext)
  return ((to >= 0 || path.basename(file).toLowerCase().includes(stem)) && /\b(?:copy|duplicate) (?:of )?(?:(?:the|my|our|this) )?(?:(?:file|workbook|document) )?["'`“(]*$/.test(before) && !/(?:\b(?:not|never|without|e-?mail|send|print|attach|share|give)|n['’]t)\b[^.,;\n]{0,25}$/.test(before)) || /^["'`”)]*\s+(?:in|into|as) an? (?:(?:new|separate|second) )?copy\b/.test(after) ? all[0] : ''
}
module.exports = { place, there, all, alike, named, copyOf }
