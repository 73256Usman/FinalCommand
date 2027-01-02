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
// A row is shown without its empty cells, so "Salary | 5400" looks as if Salary stood under "Date". A model that wrote the rows anew moved them all.
function bare(file) {
  try {
    if (!/\.xls[xm]$/i.test(file) || fs.statSync(file).size > 3e6) return ''
    const out = []
    for (const { name, rows } of require('./defects.cjs').grids(file)) {
      const top = [...rows].find(([, r]) => [...r.values()].filter((o) => /\p{L}/u.test(o.v) && !o.f).length >= 3)?.[0]
      if (!top || rows.size > 60) continue
      for (const [c, h] of [...rows.get(top)].slice(0, -1)) {
        const at = [...rows].filter(([n, r]) => n > top && !(r.get(c)?.v || r.get(c)?.f) && [...r].filter(([k, o]) => k > c && (o.v || o.f)).length >= 2).map(([n]) => n)
        if (at.length) out.push(`under "${h.v}"${name ? ` on the sheet "${name}"` : ''} in row ${at.length > 2 && at.at(-1) - at[0] === at.length - 1 ? `${at[0]} to ${at.at(-1)}` : at.slice(0, 12).join(', ')}`)
      }
    }
    return out.length ? `\nNothing stands ${out.slice(0, 3).join(', and nothing ')}. An empty cell is not shown above, so the values of these rows stand under the headings behind it.` : ''
  } catch { return '' }
}
// job: { old, new, all } or { content }. Gives the text before and after, and what was done.
async function apply(file, job, signal) {
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness'), docs = require('./document-search.cjs')
  const done = await python({ path: path.resolve(file), cache: path.join(home, 'cache', 'documents'), ...job }, signal)
  if (done.error) throw Error(`${done.error} ${OTHER[/\.(.)[^.]*$/.exec(file)[1].toLowerCase()]}`)
  let open = ''
  if (/\.xls[xm]$/i.test(file)) {
    const results = require('./sheet-results.cjs')
    if (!(await results.fill(path.resolve(file), signal, { limit: 20e6, time: 60000 })) && results.lacks(file)) open = '\nThe results of its formulas are missing until Excel opens it and works them out. Say so to the person.'
  }
  const now = await docs.parts(file, signal), after = docs.whole(now.list)
  const looks = now.marked?.length && docs.marks(now.marked, after) ? require('./by-looks.cjs').taken(now.marked, done.before, after) : ''
  const kept = done.kept?.length ? `\nKept as formulas, because their numbers come from other cells: ${few(done.kept, 6)}. To replace one, give a new formula that begins with =.` : ''
  return { before: done.before + '\n', after, note: `\nDone in the real file, everything else in it stayed as it was: ${few(done.said, 12)}.${kept}${open}${after.length < 3000 ? `\nIt holds now:\n${after.trim()}${bare(path.resolve(file))}` : ''}${looks}` }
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
