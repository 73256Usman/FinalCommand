'use strict'
// Starts the real browser panel code in a small separate copy of the window program and drives it over
// a local test site. The user's own FinalCommand is never opened: the copy holds no app and no data.
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process')
const root = path.resolve(process.env.FINALCOMMAND_ROOT || path.join(__dirname, '..'))
// The checks are dealt out to many small groups, each with a window program of its own. Whenever one has ended the next one
// begins. So a group that happens to get several slow checks keeps nobody waiting and stays far from its time limit.
const PARTS = 45, AT_ONCE = 12
let from = path.join(root, 'runtime', 'desktop')
// A new installation only has the window program under the name of the app. The copy never opens the app itself.
const main = ['electron.exe', 'FinalCommand.Desktop.exe'].find((n) => fs.existsSync(path.join(from, n)))
if (process.platform !== 'win32' || !main) {
  console.log('Skipped: the window program is not here.')
  process.exit(0)
}
// Links only work on the drive that holds the program.
from = fs.realpathSync.native(from)
const logs = path.join(from, '..', '..', 'logs')
fs.mkdirSync(logs, { recursive: true })
const copy = fs.mkdtempSync(path.join(logs, 'browser-check-'))
// A linked file takes no space and no time. A drive without links gets real copies.
function link(a, b) {
  fs.mkdirSync(b, { recursive: true })
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (e.name === 'app' || e.name === 'debug.log' || (/\.exe$/.test(e.name) && e.name !== main)) continue
    const x = path.join(a, e.name), y = path.join(b, e.name === main ? 'electron.exe' : e.name)
    if (e.isDirectory()) link(x, y)
    else try { fs.linkSync(x, y) } catch { fs.copyFileSync(x, y) }
  }
}
link(from, copy)
// The window program holds its files until it has ended, so its own folder goes together with the copy.
const temp = path.join(copy, 'temp')
fs.mkdirSync(temp)
const run = (part) => new Promise((done) => {
  let out = ''
  const p = spawn(path.join(copy, 'electron.exe'), [path.join(__dirname, 'BrowserWindowChecks.cjs')], {
    env: { ...process.env, FC_APP: path.join(root, 'app'), FC_PART: part + '/' + PARTS, TEMP: temp, TMP: temp },
    windowsHide: true,
  })
  p.stdout.on('data', (d) => (out += d))
  p.stderr.on('data', (d) => (out += d))
  p.on('close', (code) => done({ code, out }))
})
const next = Array.from({ length: PARTS }, (_, i) => i), all = []
const work = async () => { while (next.length) { const n = next.shift(); all[n] = await run(n) } }
Promise.all(Array.from({ length: AT_ONCE }, work)).then(() => {
  const good = [], bad = []
  all.forEach(({ code, out }, n) => {
    for (const l of out.split(/\r?\n/)) if (/^ok/.test(l)) good.push(l); else if (/^(?:FAIL|\s{2,})/.test(l)) bad.push(l)
    // A program that ended too early has not counted its checks, and may have said nothing at all.
    if (!/^\d+ of \d+ passed/m.test(out) || (code !== 0 && !/^FAIL/m.test(out))) bad.push(`FAIL group ${n} ended too early, with ${code}`, '     ' + out.trim().slice(-300))
  })
  // What failed stands together at the end, where RunChecks.cjs looks for it.
  console.log([...good, ...bad, `${good.length} of ${good.length + bad.filter((l) => /^FAIL/.test(l)).length} passed`].join('\n'))
  fs.rmSync(copy, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  process.exitCode = bad.length ? 1 : 0
})
