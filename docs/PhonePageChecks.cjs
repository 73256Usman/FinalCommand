'use strict'
// Opens the real phone page in a small separate copy of the window program, as an iPhone would: over a sealed way, with
// Face ID, touch and the size of the phone. The PC behind it holds chats that are made up. Your own app is never opened.
// With --look it checks nothing: the page stays open in a window to work on it, and starts anew when a file of it changes.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process'), assert = require('node:assert/strict')
const root = path.resolve(process.env.FINALCOMMAND_ROOT || path.join(__dirname, '..')), look = process.argv.includes('--look'), PARTS = look || process.env.FC_ONLY ? 1 : 3
// What the phone keeps has to be all of the page. A part that is missing there would come from another version one day.
const { parts } = require(path.join(root, 'app', 'phone', 'desk.cjs')), kept = /PARTS = \[([^\]]+)\]/.exec(fs.readFileSync(path.join(root, 'app', 'phone', 'page', 'worker.js'), 'utf8'))[1].match(/'[^']+'/g).map((x) => x.slice(1, -1))
assert.deepEqual([...kept].sort(), [...parts().files.keys()].filter((x) => x !== '/worker.js').sort())
console.log('ok   The phone keeps every part of the page, and nothing else')
// Safari takes a part that is named in advance out of its memory when the page loads itself anew, and parts of two versions come together.
assert(!/preload|prefetch/.test(parts().files.get('/').body), 'the page names a part in advance')
console.log('ok   No part of the page is named in advance')

let from = path.join(root, 'runtime', 'desktop')
// A new installation only has the window program under the name of the app. The copy never opens the app itself.
const main = ['electron.exe', 'FinalCommand.Desktop.exe'].find((n) => fs.existsSync(path.join(from, n)))
// FC_ELECTRON names the same program for another system, so the page can be checked there too.
let program = process.env.FC_ELECTRON
if (!program && (process.platform !== 'win32' || !main)) {
  console.log('Skipped: the window program is not here.')
  process.exit(0)
}
let copy
if (program) copy = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-phone-page-'))
else {
  // Links only work on the drive that holds the program.
  from = fs.realpathSync.native(from)
  const logs = path.join(from, '..', '..', 'logs')
  fs.mkdirSync(logs, { recursive: true })
  copy = fs.mkdtempSync(path.join(logs, 'phone-check-'))
  // A linked file takes no space and no time. A drive without links gets real copies.
  const link = (a, b) => {
    fs.mkdirSync(b, { recursive: true })
    for (const e of fs.readdirSync(a, { withFileTypes: true })) {
      if (e.name === 'app' || e.name === 'debug.log' || (/\.exe$/.test(e.name) && e.name !== main)) continue
      const x = path.join(a, e.name), y = path.join(b, e.name === main ? 'electron.exe' : e.name)
      if (e.isDirectory()) link(x, y)
      else try { fs.linkSync(x, y) } catch { fs.copyFileSync(x, y) }
    }
  }
  link(from, copy)
  program = path.join(copy, 'electron.exe')
}
// The window program holds its files until it has ended, so its own folder goes together with the copy.
const temp = path.join(copy, 'temp')
fs.mkdirSync(temp)
// Ctrl+C in the terminal closes the open page too, and what it used goes away.
let shown
if (look) process.on('SIGINT', () => shown.kill())
const run = (part, port) => new Promise((done) => {
  let out = ''
  // Windows shows the warnings of the window program by itself, and other systems only when they are asked for.
  const env = { ...process.env, ELECTRON_ENABLE_SECURITY_WARNINGS: '1', FC_APP: path.join(root, 'app'), FC_PART: part + '/' + PARTS, FC_PORT: port, FC_LOOK: look ? '1' : '', TEMP: temp, TMP: temp, TMPDIR: temp, FINALCOMMAND_LOGS: path.join(temp, 'logs' + part) }
  const p = spawn(program, [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...process.argv.filter((a) => look && a.startsWith('--remote-debugging-port=')), path.join(__dirname, 'PhonePageWindowChecks.cjs')], { env, windowsHide: !look })
  shown = p
  for (const from of [p.stdout, p.stderr]) from.on('data', (d) => { out += d; if (look) process.stdout.write(d) })
  p.on('close', (code) => done({ code, out }))
})
// Free places to listen, one for each part. They are all held until every part has a different one.
const free = async () => { const all = await Promise.all(Array.from({ length: PARTS }, () => new Promise((ok) => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => ok(s)) }))), ports = all.map((s) => s.address().port); await Promise.all(all.map((s) => new Promise((ok) => s.close(ok)))); return ports }
// 75 is the wish of the open page to start anew.
const again = async (i, port) => { for (;;) { const r = await run(i, port); if (r.code !== 75) return r } }
free().then((ports) => Promise.all(ports.map((port, i) => again(i, port)))).then((all) => {
  if (!look) for (const { out, code } of all) process.stdout.write(out.split(/\r?\n/).filter((l) => process.env.FC_ALL || /^(?:ok|FAIL|\d+ of|\s{2,})/.test(l)).join('\n') + '\n' + (/^\d+ of/m.test(out) ? '' : `FAIL A part ended early with ${code}\n${out.slice(-900)}\n`))
  fs.rmSync(copy, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  process.exitCode = all.every((r) => r.code === 0) ? 0 : 1
})
