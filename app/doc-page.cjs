'use strict'
// Excel, Word and other documents as a page, so that "open it in the browser" works for every file and not only for pages.
const { execFile } = require('node:child_process')
const fs = require('node:fs'), path = require('node:path')
const root = path.resolve(__dirname, '..')
const SHOWS = /\.(?:xls[xm]?|csv|tsv|doc[xm]|od[tsp]|rtf|epub|ppt[xm]|eml)$/i
const MARK = 'as-page'
const kept = new Map()
const shows = (file) => SHOWS.test(file)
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
module.exports = { shows, html, MARK }
