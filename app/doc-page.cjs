'use strict'
// Excel, Word and other documents as a page, so that "open it in the browser" works for every file and not only for pages.
const { execFile, execFileSync } = require('node:child_process')
const fs = require('node:fs'), path = require('node:path')
const root = path.resolve(__dirname, '..')
const SHOWS = /\.(?:xls[xm]?|csv|tsv|doc[xm]|od[tsp]|rtf|epub|ppt[xm]|eml)$/i
const MARK = 'as-page'
const kept = new Map()
// An Outlook mail is one only by its content: robots and other programs call plain text files .msg too.
const shows = (file) => SHOWS.test(file) || (/\.msg$/i.test(file) && require('./document-search.cjs').opens(file))
// The page for a file as it is now. A file that has not changed is not worked out again.
function html(file) {
  const s = fs.statSync(file), key = file.toLowerCase(), stamp = s.size + '.' + s.mtimeMs, had = kept.get(key)
  if (had?.stamp === stamp) return had.page
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  const page = new Promise((ok, bad) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), ['-I', path.join(root, 'app', 'document_page.py'), file], { windowsHide: true, timeout: 90000, maxBuffer: 256 * 1024 ** 2, env: { ...process.env, FC_PAGE_CACHE: path.join(home, 'cache', 'documents') } }, (e, out) =>
      e || !out ? bad(Error(`${path.basename(file)} could not be shown. It may be damaged, locked with a password or open in another program.`)) : ok(out)))
  kept.set(key, { stamp, page })
  if (kept.size > 12) kept.delete(kept.keys().next().value)
  page.catch(() => { if (kept.get(key)?.page === page) kept.delete(key) })
  return page
}
// The name of the program that opens such a file on this PC, for the three that everybody knows. '' for any other.
const programs = new Map()
function program(file) {
  const ext = path.extname(file).toLowerCase()
  if (!programs.has(ext)) {
    const ask = (...key) => { try { return execFileSync('reg', ['query', ...key], { windowsHide: true, timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } }
    // What the person chose comes before what was installed.
    const said = ask(`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${ext}\\UserChoice`, '/v', 'ProgId') || ask('HKCR\\' + ext, '/ve')
    programs.set(ext, /\b(Excel|Word|PowerPoint)\./.exec(said)?.[1] || '')
  }
  return programs.get(ext)
}
module.exports = { shows, html, program, MARK }
