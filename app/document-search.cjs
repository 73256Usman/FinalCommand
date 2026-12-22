'use strict'
// grep only sees plain text. Bills, contracts and reports are mostly PDF and Office files,
// so a text search looks inside those too.
const { execFile } = require('node:child_process')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const KINDS = /\.?(?:pdf|docx|xlsx|xlsm|pptx)\b/i

function search({ pattern, path: where, include }, cwd, signal) {
  // "*.py" asks for code. Documents are then of no interest.
  if (include && !/^\**\/?\*(?:\.\*)?$/.test(include) && !KINDS.test(include)) return Promise.resolve('')
  const only = include && /^[^{}/\\]*$/.test(include) && KINDS.test(include) ? include : ''
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  const argv = ['-I', path.join(root, 'app', 'document_search.py'), path.resolve(cwd, where || '.'), pattern, only, path.join(home, 'cache', 'documents'), '12']
  return new Promise((resolve) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), argv, { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 ** 2, signal }, (e, out) => {
      try {
        resolve(describe(JSON.parse(out), cwd))
      } catch {
        resolve('')
      }
    }),
  )
}
function describe({ found, left, unread }, cwd) {
  const short = (f) => {
    const r = path.relative(cwd, f)
    return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : f
  }
  const by = new Map()
  for (const x of found) by.set(x.file, [...(by.get(x.file) || []), `${x.place}: ${x.line}`])
  const parts = []
  if (by.size) parts.push('Inside documents:\n\n' + [...by].map(([f, rows]) => short(f) + '\n' + rows.join('\n')).join('\n\n'))
  if (left) parts.push(`${left} more document${left > 1 ? 's were' : ' was'} not searched yet. Search a smaller folder, or run the same search again to go on.`)
  if (unread.length) parts.push(`No text could be read in: ${unread.slice(0, 10).map(short).join(', ')}${unread.length > 10 ? ` and ${unread.length - 10} more` : ''}. These may be scans, or locked.`)
  return parts.join('\n\n')
}
// The text of one document for the read tool, or undefined for any other kind of file.
function text(file, signal) {
  if (!/\.(?:pdf|docx|xlsx|xlsm|pptx)$/i.test(file)) return
  const home = process.env.DSH_HOME || path.join(root, 'data', 'harness')
  const argv = ['-I', path.join(root, 'app', 'document_search.py'), '--text', path.resolve(file), path.join(home, 'cache', 'documents')]
  return new Promise((resolve, reject) =>
    execFile(path.join(root, 'runtime', 'python', 'python.exe'), argv, { windowsHide: true, timeout: 60000, maxBuffer: 256 * 1024 ** 2, signal }, (e, out) => {
      let parts
      try {
        parts = JSON.parse(out)
      } catch {}
      if (!Array.isArray(parts)) return reject(Error(`"${path.basename(file)}" could not be opened${parts?.error ? ': ' + parts.error : ''}. It may be damaged or locked with a password.`))
      if (!parts.some(([, t]) => t.trim())) return reject(Error(`"${path.basename(file)}" has no text inside. It is probably a scan. Read it with ocr_page.`))
      resolve(parts.map(([place, t]) => (place === 'text' ? '' : `[${place}]\n`) + t.replace(/\r\n?/g, '\n').trim()).join('\n\n') + '\n')
    }),
  )
}
module.exports = { search, describe, text }
