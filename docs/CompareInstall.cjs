'use strict'
// For the maintainer: compares a new installation with this copy, file by file and by content.
// Usage: node docs/CompareInstall.cjs "<folder of the new installation>"
// Whatever works here has to work there too, so every line under "Missing" or "Different" needs a reason.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const here = path.resolve(__dirname, '..', 'runtime'), there = path.resolve(process.argv[2] || '.', 'runtime')
// Notes of pip and npm about how a package came here, caches and logs. No program reads them.
const noise = /(?:^|\/)__pycache__\/|dist-info\/(?:RECORD|INSTALLER|REQUESTED|direct_url\.json)$|\/\.bin\/|\.package-lock\.json$|\.log$/
function walk(root) {
  const out = new Map(), left = ['']
  while (left.length) {
    const d = left.pop()
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const p = d ? d + '/' + e.name : e.name
      if (e.isDirectory()) left.push(p)
      else if (e.isFile() && !noise.test(p)) out.set(p, fs.statSync(path.join(root, p)).size)
    }
  }
  return out
}
const hash = (f) => new Promise((ok, no) => { const h = crypto.createHash('sha1'); fs.createReadStream(f, { highWaterMark: 1 << 20 }).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', no) })
;(async () => {
  if (here === there || !fs.existsSync(there)) throw Error('Name the folder of the new installation.')
  const a = walk(here), b = walk(there), missing = [], different = [], both = []
  for (const [p, size] of a) if (!b.has(p)) missing.push(p); else if (b.get(p) !== size) different.push(p); else both.push(p)
  let next = 0
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < both.length) { const p = both[next++]; if ((await hash(path.join(here, p))) !== (await hash(path.join(there, p)))) different.push(p) }
  }))
  console.log(`${a.size} files here, ${b.size} there, ${both.length} compared by content`)
  console.log(`Missing: ${missing.length}\n  ${missing.sort().join('\n  ')}\nDifferent: ${different.length}\n  ${different.sort().join('\n  ')}`)
})().catch((e) => { console.error(e.message); process.exit(1) })
