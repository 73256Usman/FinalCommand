'use strict'
// Starts the real browser panel code in a small separate copy of the window program and drives it over
// a local test site. The user's own FinalCommand is never opened: the copy holds no app and no data.
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process')
const root = path.resolve(process.env.FINALCOMMAND_ROOT || path.join(__dirname, '..'))
const PARTS = 4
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
Promise.all(Array.from({ length: PARTS }, (_, i) => run(i))).then((all) => {
  for (const { out } of all) process.stdout.write(out.split(/\r?\n/).filter((l) => /^(?:ok|FAIL|\d+ of|\s{2,})/.test(l)).join('\n') + '\n')
  fs.rmSync(copy, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  process.exitCode = all.every((r) => r.code === 0) ? 0 : 1
})
