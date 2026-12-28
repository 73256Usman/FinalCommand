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
    if (stem.length >= 5 && (ext ? DOC.test('.' + ext) || stem.includes('_') : /[\d_-]/.test(stem))) found.add(stem)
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
// report_1 and report_2 are two files. Letters only get lost inside a word: "settings_bak.json" and
// "report_new.xlsx" are names of their own. In an answer so are "invoice.csv" beside
// "invoices.csv" and "my-page.html" beside "my_page.html". What is opened and not there can only be the slip.
const TOKEN = /[\p{L}\d_-]+\.[\p{L}\d]{1,8}(?![\p{L}\d_.-]*[\p{L}\d])/gu
// Only the name of a document or a script can be a slip. A domain, a host or a program one letter off may be a fake that has to be shown as it is.
const DOC = /^\.(?:jsonl?|[ct]sv|txt|md|html?|s?css|[cm]?jsx?|tsx?|vue|py|ipynb|ps1|bat|cmd|sh|sql|db|sqlite|xml|ya?ml|ini|toml|cfg|conf|log|evtx|eml|msg|ics|vcf|epub|rst|tex|pcap(?:ng)?|pdf|docx?|xls[xm]?|pptx?|od[tsp]|rtf|zip|7z|rar|tar|t?gz|png|jpe?g|heic|tiff?|gif|webp|svg|bmp|psd|mp[34]|m4a|flac|wav|mov|avi|mkv|java|cpp|cs|go|rb|php)$/i
const lost = (word, typed) => { let at = 0; for (const c of typed) if (c === word[at]) at++; return at === word.length }
const slip = (w, k, opened) => {
  if (opened && w.replace(/[_-]/g, '') === k.replace(/[_-]/g, '')) return true
  const a = w.split(/([_.-])/), b = k.split(/([_.-])/)
  return a.length === b.length && a.every((x, i) => x === b[i] || (lost(x, b[i]) && (opened || !b[i].startsWith(x))) || swapped(x, b[i]))
}
const files = (ask) => [...new Set(String(ask).slice(0, 20000).match(TOKEN) || [])].filter((w) => DOC.test(w.slice(w.lastIndexOf('.'))))
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))
    row = next
  }
  return row[b.length]
}
function repair(text, ask, seen, folder, opened) {
  const known = files(ask)
  if (!known.length) return text
  let shown
  return text.replace(TOKEN, (w) => {
    if (known.includes(w)) return w
    const parts = (s) => [s.slice(s.lastIndexOf('.')).toLowerCase(), (s.match(/\d+/g) || []).join()].join()
    const near = known.filter((k) => parts(k) === parts(w) && k.length >= 8 && slip(w.toLowerCase(), k.toLowerCase(), opened) && distance(k.toLowerCase(), w.toLowerCase()) <= Math.max(2, Math.floor(k.length / 3)))
    if (near.length !== 1) return w
    shown ??= known.reduce((all, k) => all.replaceAll(k, ' '), seen()).toLowerCase()
    if (shown.includes(w.toLowerCase()) || (folder && fs.existsSync(path.resolve(folder, w)))) return w
    return near[0]
  })
}
// An attached file lies outside the project, and the model calls it by the name that the person sees. Only for tools that read.
const READERS = /^(?:read\w*|grep|inspect_table|doc_analytics|data_profile|log_profile|sec_lab|compare_sources|file_identity|ocr_page|capture_summary|transcribe_audio)$/
// A script that writes a file of this name means one in the project.
const WRITES = String.raw`(?:\bto_\w+|\bsave\w*|\bwrite_\w+|\bremove|\bunlink)\s*\(\s*`
function script(code, copies, folder) {
  for (const file of copies) {
    const name = path.basename(file), safe = name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), said = String.raw`[rR]?['"](?:\.[\\/]{1,2})?${safe}['"]`
    if (!code.toLowerCase().includes(name.toLowerCase()) || copies.filter((f) => path.basename(f).toLowerCase() === name.toLowerCase()).length > 1 || fs.existsSync(path.resolve(folder, name)) || !fs.existsSync(file)) continue
    if (new RegExp(WRITES + said + '|' + said + String.raw`\s*,\s*(?:mode\s*=\s*)?['"][wax]`, 'i').test(code)) continue
    code = code.replace(new RegExp(said, 'gi'), () => JSON.stringify(file))
  }
  return code
}
function given(call, seen, folder) {
  const runs = call.function.name === 'run_python'
  if ((!runs && !READERS.test(call.function.name)) || !seen.includes('readOnlyCopy')) return
  const args = JSON.parse(call.function.arguments)
  if (/^build_|^convert/.test(require('./pro-workbench.cjs').meant(args))) return
  const copies = [...new Set([...seen.matchAll(/readOnlyCopy\\*"\s*:\s*\\*"([^"]+?)\\*"/g)].map((m) => m[1].replace(/\\+/g, '/')))]
  if (runs) {
    const code = typeof args.code === 'string' ? script(args.code, copies, folder) : args.code
    if (code !== args.code) call.function.arguments = JSON.stringify({ ...args, code })
    return
  }
  for (const key of ['file_path', 'path', 'file']) {
    const name = typeof args[key] === 'string' ? args[key].replace(/^\.[\\/]/, '') : ''
    if (!name || /[\\/:*]/.test(name) || fs.existsSync(path.resolve(folder, name))) continue
    const same = copies.filter((f) => path.basename(f).toLowerCase() === name.toLowerCase() && fs.existsSync(f))
    if (same.length === 1) call.function.arguments = JSON.stringify(Object.assign(args, { [key]: path.normalize(same[0]) }))
  }
}
// Inside C:\\work\\Projects\\General a model writes "Projects/General/guide.pdf". Unless there is such a folder in it, the folder itself is meant.
// One name alone may be a new folder, such as app in a project called app. So that counts only for a file that is there and is read.
function own(value, folder, reads) {
  if (typeof value !== 'string' || !folder || !/^(?:\.[\\/])?[^\\/:*?"<>|]+[\\/]/.test(value)) return value
  const parts = value.replace(/^\.[\\/]/, '').split(/[\\/]+/), here = path.resolve(folder).split(path.sep).map((s) => s.toLowerCase())
  if (fs.existsSync(path.join(folder, parts[0]))) return value
  for (let n = Math.min(parts.length - 1, here.length - 1); n > 0; n--) if (parts.slice(0, n).every((p, i) => p.toLowerCase() === here[here.length - n + i]) && (n > 1 || (reads && fs.existsSync(path.join(folder, ...parts.slice(1)))))) return parts.slice(n).join('/')
  return value
}
function inside(call, folder) {
  if (/^(?:run_python|pwsh|bash)$/.test(call.function.name)) return
  const args = JSON.parse(call.function.arguments)
  let changed = false
  for (const key of ['file_path', 'path', 'file', 'other', 'output', 'outputPath', 'output_path']) { const good = own(args?.[key], folder, /^(?:file_path|path|file|other)$/.test(key) && call.function.name !== 'write'); if (good !== args?.[key]) { args[key] = good; changed = true } }
  if (changed) call.function.arguments = JSON.stringify(args)
}
function correct(call, ask, seen = '', folder = '') {
  inside(call, folder)
  given(call, seen, folder)
  // Only what is opened can be a slip. A new file, also inside a script, may have a name that looks like the old one.
  const key = { read: 'file_path', edit: 'file_path', run_python: 'file', doc_analytics: 'file' }[call.function.name]
  if (key) {
    const args = JSON.parse(call.function.arguments), file = /^build_/.test(args.action) ? '' : String(args[key] || '')
    const right = file && fs.existsSync(path.resolve(folder, file)) ? file : repair(file, ask, () => seen, folder, true)
    if (right !== file) call.function.arguments = JSON.stringify({ ...args, [key]: right })
  }
  const known = names(ask)
  if (!known.length) return
  const all = new Set(known), typed = new Set(files(ask).map((f) => f.slice(0, f.lastIndexOf('.')))), number = (s) => s.replace(/\D/g, '')
  // A name that a tool or the user really showed is a different file, not a slip.
  const right = (w, fits) => { const near = all.has(w) ? [] : known.filter((k) => swapped(w, k) && fits(k)); return near.length === 1 && !seen.includes(w) ? near[0] : w }
  const before = call.function.arguments
  const after = before.replace(WORD, (w, at) => {
    const next = before.slice(at + w.length, at + w.length + 24), end = /^(?:\.\w+)*?(\.\w+)(?![\w.]*\w)/.exec(next)
    // Another number is another ticket or host, unless the whole file name was typed. A host never holds an underscore.
    return right(w, (k) => (end ? DOC.test(end[1]) && (typed.has(k) || number(w) === number(k)) : k.includes('_') && number(w) === number(k)))
  })
  if (after !== before) call.function.arguments = after
  // In a path a folder such as tax-receipts is put right too.
  const args = JSON.parse(after)
  for (const key of ['file_path', 'path', 'cwd', 'file', call.function.name === 'glob' && 'pattern']) {
    const value = args?.[key]
    if (typeof value !== 'string' || /^(?:\w+:)?[\\/]{2}/.test(value) || fs.existsSync(path.resolve(folder, value))) continue
    const good = value.replace(WORD, (w, at) => (/^(?:[\\/*]|$)/.test(value.slice(at + w.length)) ? right(w, (k) => number(w) === number(k)) : w))
    if (good !== value) call.function.arguments = JSON.stringify(Object.assign(args, { [key]: good }))
  }
}
module.exports = { repair, files, correct, names, swapped }
