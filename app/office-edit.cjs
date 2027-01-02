'use strict'
// "edit" and "write" for Word, Excel and PowerPoint. The reader shows such a file as text, so a model changes it as text.
// The change is carried over to the real file, with its look, charts, formulas and pictures left as they are.
const fs = require('node:fs'), path = require('node:path'), { execFile } = require('node:child_process')
const root = path.resolve(__dirname, '..'), KIND = /\.(?:docx|docm|xlsx|xlsm|pptx|pptm)$/i
const exists = (file) => { try { return fs.statSync(file).isFile() } catch { return false } }
const takes = (file) => KIND.test(file) && exists(file)
const OTHER = { x: 'If it cannot be done with edit, use run_python with openpyxl and set only the cells that change.', d: 'If it cannot be done with edit, use run_python with python-docx.', p: 'If it cannot be done with edit, use run_python with python-pptx.' }
const few = (list, n) => list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '')
const python = (job, signal) => new Promise((resolve, reject) => {
  const child = execFile(path.join(root, 'runtime', 'python', process.platform === 'win32' ? 'python.exe' : 'python3'), ['-I', '-B', path.join(root, 'app', 'office_edit.py')], { windowsHide: true, timeout: 60000, maxBuffer: 256 * 1024 ** 2, signal, env: { ...process.env, PYTHONUTF8: '1' } }, (e, out) => {
    try { resolve(JSON.parse(out)) } catch { reject(e || Error('The file could not be changed. Nothing was changed.')) }
  })
  child.stdin.on('error', () => {})
  child.stdin.end(JSON.stringify(job))
})
// The tables of a sheet, each as its row of headings and the rows below it. An empty row ends a table. The next one is new where it begins with headings:
// words alone, and a number below them. Otherwise it goes on with the ones above.
function tables(rows) {
  const words = (r) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length, parts = [], out = []
  for (const [n, r] of rows) (parts.at(-1)?.at(-1)[0] === n - 1 ? parts.at(-1) : parts[parts.push([]) - 1]).push([n, r])
  for (const list of parts) {
    const at = list.findIndex(([, r], i) => (out.length ? r.size > 1 && words(r) === r.size && list.slice(i + 1).some(([, x]) => [...x.values()].some((o) => o.f || /^-?[\d.,]+$/.test(o.v))) : words(r) >= 3))
    if (at < 0) { out.at(-1)?.body.push(...list); continue }
    out.at(-1)?.body.push(...list.slice(0, at))
    out.push({ top: list[at][1], body: list.slice(at + 1) })
  }
  return out
}
// A row is shown without its empty cells, so "Salary | 5400" looks as if Salary stood under "Date". A model that wrote the rows anew moved them all.
// The same with one value beside the table: "1 | Category 2 | Material 2 | 25.43" looked right, and the 25.43 stood in E18, where no heading is (issue 424).
function bare(file) {
  try {
    if (!/\.xls[xm]$/i.test(file) || fs.statSync(file).size > 3e6) return ''
    const out = [], aside = [], { grids } = require('./defects.cjs'), { letter } = require('./sheet-sums.cjs')
    for (const { name, rows } of grids(file)) {
      if (rows.size > 60) continue
      const on = name ? ` on the sheet "${name}"` : ''
      for (const { top, body } of tables(rows)) {
        const heads = [...top], [last, h] = heads.at(-1), free = ([, r], c) => !(r.get(c)?.v || r.get(c)?.f)
        for (const [c, h] of heads.slice(0, -1)) {
          const at = body.filter((x) => free(x, c) && [...x[1]].filter(([k, o]) => k > c && (o.v || o.f)).length >= 2).map(([n]) => n)
          if (at.length) out.push(`under "${h.v}"${on} in row ${at.length > 2 && at.at(-1) - at[0] === at.length - 1 ? `${at[0]} to ${at.at(-1)}` : at.slice(0, 12).join(', ')}`)
        }
        for (const x of body) {
          const [c, o] = [...x[1]].find(([k, o]) => k > last && (o.v || o.f)) || []
          if (!c || ![...x[1]].some(([k]) => k < last)) continue
          const at = `${letter(last)}${x[0]} under "${h.v}"${on}`, v = (o.v || 'a formula').slice(0, 40)
          if (free(x, last)) aside.push(`${at} is empty, and ${v} stands in ${letter(c)}${x[0]}, where no heading is`)
          else if (o.v && !o.f && x[1].get(last).v === o.v) aside.push(`${v} stands in ${at} and again in ${letter(c)}${x[0]}, where no heading is`)
        }
      }
    }
    return (out.length ? `\nNothing stands ${out.slice(0, 3).join(', and nothing ')}. An empty cell is not shown above, so the values of these rows stand under the headings behind it.` : '') +
      (aside.length ? `\n${few(aside, 8)}. Empty cells are not shown above, so such a value looks as if it stood in the right place. If it belongs under the heading, write it there and empty the other cell.` : '')
  } catch { return '' }
}
// job: { old, new, all } or { content }. Gives the text before and after, and what was done.
async function apply(file, job, signal) {
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness'), docs = require('./document-search.cjs')
  const done = await python({ path: path.resolve(file), cache: path.join(home, 'cache', 'documents'), ...job }, signal)
  if (done.error) throw Error(`${done.error} ${OTHER[/\.(.)[^.]*$/.exec(file)[1].toLowerCase()]}`)
  // A row that is written anew repeats most of its cells. Only what is new is told.
  const news = done.said.filter((s) => !/^\S+ (.+) is now \1$/s.test(s)), said = news.length ? news : done.said
  let open = ''
  if (/\.xls[xm]$/i.test(file)) {
    const results = require('./sheet-results.cjs')
    if (!(await results.fill(path.resolve(file), signal, { limit: 20e6, time: 60000 })) && results.lacks(file)) open = '\nThe results of its formulas are missing until Excel opens it and works them out. Say so to the person.'
  }
  const now = await docs.parts(file, signal), after = docs.whole(now.list)
  const looks = now.marked?.length && docs.marks(now.marked, after) ? ((by) => by.cards(now.marked, done.before, after, path.resolve(file)) + by.taken(now.marked, done.before, after, path.resolve(file)))(require('./by-looks.cjs')) : ''
  const kept = done.kept?.length ? `\nKept as formulas, because their numbers come from other cells: ${few(done.kept, 6)}. To replace one, give a new formula that begins with =.` : ''
  return { before: done.before + '\n', after, note: `\nDone in the real file, everything else in it stayed as it was: ${few(said, 12)}.${kept}${open}${after.length < 3000 ? `\nIt holds now:\n${after.trim()}${bare(path.resolve(file))}` : ''}${looks}` }
}
// How to go on from the copy that was kept before a script spoiled the file.
const again = (kept, file) => `Put the kept original back with run_python: import shutil; shutil.copyfile(r"${kept}", r"${path.resolve(file)}"). Then make every change of the request with edit on ${path.basename(file)}, line by line as read shows it${/\.xls/i.test(file) ? '. Formulas and totals move along by themselves' : ''}`
// A new file took the name of an older one that has nothing to do with it: the person gets both. The whole path is given, since a file of the same
// name may lie in the folder where the script runs.
function both(kept, file) {
  const { dir, name, ext } = path.parse(path.resolve(file))
  let n = 2
  while (fs.existsSync(path.join(dir, `${name}_${n}${ext}`))) n++
  return `Keep both with run_python: import shutil; shutil.copyfile(r"${path.resolve(file)}", r"${path.join(dir, `${name}_${n}${ext}`)}"); shutil.copyfile(r"${kept}", r"${path.resolve(file)}"). Then name ${name}_${n}${ext} in the answer`
}
// The request gives the new file this very name: the older one is kept beside it. Empty when it lies there already. Another "_old" is a file of the person.
function beside(kept, file) {
  const { dir, name, ext } = path.parse(path.resolve(file)), was = fs.readFileSync(kept)
  let old = path.join(dir, `${name}_old${ext}`)
  for (let n = 2; fs.existsSync(old); n++) { if (fs.readFileSync(old).equals(was)) return ''; old = path.join(dir, `${name}_old_${n}${ext}`) }
  return `Keep the older one beside it with run_python: import shutil; shutil.copyfile(r"${kept}", r"${old}"), and say so in the answer`
}
module.exports = { takes, apply, again, both, beside, KIND }
