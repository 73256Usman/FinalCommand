'use strict'
// Detect accidental changes after moving the SSD. This local manifest is not signed.
const fs = require('node:fs'),
  path = require('node:path'),
  hash = require('node:crypto')
const root = path.resolve(__dirname, '..', 'runtime', 'integrations')
async function verify() {
  const rows = fs
    .readFileSync(path.join(__dirname, 'Integration files.sha256'), 'utf8')
    .trimEnd()
    .split(/\r?\n/)
  const bad = []
  let index = 0,
    total = 0
  const paths = new Set()
  for (const s of rows) {
    const r = s.slice(66)
    if (
      !/^[0-9a-f]{64}  .+/.test(s) ||
      /[\\:\0]/.test(r) ||
      r.split('/').some((x) => !x || x === '.' || x === '..') ||
      paths.has(r.toLowerCase())
    )
      throw Error('Invalid file list.')
    paths.add(r.toLowerCase())
  }
  if (paths.size < 100) throw Error('Incomplete integration list.')
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (index < rows.length) {
        const row = rows[index++],
          r = row.slice(66),
          f = path.join(root, r)
        try {
          const h = hash.createHash('sha256')
          for await (const chunk of fs.createReadStream(f)) {
            h.update(chunk)
            total += chunk.length
          }
          if (h.digest('hex') !== row.slice(0, 64)) bad.push(r)
        } catch {
          bad.push(r)
        }
      }
    }),
  )
  if (bad.length)
    throw Error(
      bad.length +
        ' missing or changed integration files. First affected paths · ' +
        bad.slice(0, 5).join(', '),
    )
  console.log('Verified ' + rows.length + ' integration files · ' + total + ' bytes')
}
verify().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
