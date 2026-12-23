'use strict'
// A new installation has to be the same as this copy. The workspace packages come from the npm registry, and only
// files that git tracks are laid over them. So a package file that was changed here and not added to git would be
// missing on every other PC. This compares each one with what a new installation had, recorded in "Original files.json".
// After a new version of the packages: node docs/SameInstallChecks.cjs --record "<runtime/harness of a new installation>"
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const root = path.resolve(process.env.FINALCOMMAND_ROOT || path.join(__dirname, '..')), record = path.join(__dirname, 'Original files.json')
const inside = 'node_modules/@deepseek-ai', text = /\.(?:[cm]?js|json|css|html|ya?ml)$/, long = 6
function hashes(dir) {
  const out = {}, walk = (d) => {
    for (const e of fs.readdirSync(path.join(dir, d), { withFileTypes: true })) {
      const p = d + '/' + e.name
      if (e.isDirectory()) walk(p)
      else if (text.test(e.name)) out[p.slice(inside.length + 1)] = crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, p))).digest('hex').slice(0, long)
    }
  }
  walk(inside)
  return out
}
// Sorted names do not have to be stored: a check of the names and one short code per file are enough.
const names = (h) => Object.keys(h).sort(), sum = (list) => crypto.createHash('sha1').update(list.join('\n')).digest('hex')
if (process.argv[2] === '--record') {
  const h = hashes(process.argv[3]), n = names(h)
  fs.writeFileSync(record, JSON.stringify({ files: n.length, names: sum(n), codes: n.map((x) => h[x]).join('').replace(/.{120}/g, '$&\n').split('\n') }, null, 1) + '\n')
  console.log(n.length + ' files recorded')
  process.exit()
}
const want = JSON.parse(fs.readFileSync(record, 'utf8')), codes = want.codes.join(''), h = hashes(path.join(root, 'runtime', 'harness')), n = names(h)
assert.equal(n.length, want.files, 'A package file was added or removed here, but a new installation gets the recorded ones'); assert.equal(sum(n), want.names)
const changed = n.filter((x, i) => h[x] !== codes.slice(i * long, i * long + long)).map((x) => 'runtime/harness/' + inside + '/' + x)
let tracked
try { tracked = new Set(execFileSync('git', ['-c', 'safe.directory=*', '-C', root, 'ls-files', '-z', 'runtime'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0')) } catch { tracked = new Set() }
// An installed copy has no git. Its setup wrote down what it laid over the packages.
if (tracked.size < 2) try { tracked = new Set(JSON.parse(fs.readFileSync(path.join(root, 'setup', 'installed.json'), 'utf8')).own) } catch {}
assert.deepEqual(changed.filter((x) => !tracked.has(x)), [], 'Changed here but not in git, so a new installation would not have it. Add it with git add -f')
// Every program and package that the app uses comes with the setup.
const parts = JSON.parse(fs.readFileSync(path.join(root, 'setup', 'parts.json'), 'utf8')).parts
const comes = (p) => [...tracked].some((t) => t.startsWith('runtime/' + p)) || parts.some((x) => ('runtime/' + p + '/').startsWith(x.to + '/') || x.to.startsWith('runtime/' + p + '/'))
const here = ['', 'integrations'].flatMap((d) => fs.readdirSync(path.join(root, 'runtime', d)).map((x) => (d ? d + '/' : '') + x)).filter((x) => !/__pycache__|\.log$/.test(x))
assert.deepEqual(here.filter((x) => !comes(x)), [], 'In the runtime here, but the setup does not bring it')
const programs = parts.flatMap((p) => p.files.flatMap((f) => [f.as, ...(f.pick || [])].filter(Boolean).map((x) => [p.to, f.to, x].filter(Boolean).join('/').toLowerCase())))
for (const d of ['sec', 'tools']) for (const x of fs.readdirSync(path.join(root, 'runtime', d))) if (/\.exe$/.test(x)) assert.ok(programs.includes(`runtime/${d}/${x}`), x + ' does not come with the setup')
console.log(`Same installation: ${n.length} package files checked, ${changed.length} changed since the last recorded one, all in git`)
