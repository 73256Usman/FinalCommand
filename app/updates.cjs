'use strict'
// Looks now and then whether a newer version was released, and starts the setup that brings it.
// Nothing about the person or the PC is sent. A copy that someone develops in is left alone.
const fs = require('fs'), path = require('path')
const { spawn } = require('child_process')
const REPO = '73256Usman/FinalCommand', BRANCH = 'release'
const NUMBER = /^\d{1,4}(?:\.\d{1,4}){0,3}$/
// 1.10 comes after 1.9, and 1.2 is the same as 1.2.0.
function newer(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !NUMBER.test(a) || !NUMBER.test(b)) return false
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
const line = (t) => String(t).replace(/[\u0000-\u001f\u200b-\u202e\u2066-\u2069]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 160)
class Updates {
  constructor({ root, tell = () => {}, on = () => true, mirror = process.env.FC_MIRROR, get, start }) {
    Object.assign(this, { root, tell, on })
    // A test server only counts when it is this PC.
    this.mirror = /^http:\/\/127\.0\.0\.1:\d+$/.test(mirror || '') ? mirror : ''
    this.get = get || ((url) => fetch(this.mirror ? this.mirror + '/' + encodeURIComponent(url) : url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'app-setup' }, cache: 'no-store' }))
    this.spawn = start || spawn
    this.version = '0'
    try { this.version = JSON.parse(fs.readFileSync(path.join(root, 'app', 'version.json'), 'utf8')).version } catch {}
    this.next = null
  }
  at(...p) { return path.join(this.root, ...p) }
  able() { return fs.existsSync(this.at('setup', 'installed.json')) && !fs.existsSync(this.at('.git')) }
  state() { return { version: this.version, able: this.able(), next: this.next, running: !!this.child } }
  // The answer is never an error on the screen: without a network there is simply no news.
  async look(asked = false) {
    if (!this.able() || (!asked && !this.on())) return this.state()
    try {
      const r = await this.get(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/app/version.json`)
      const text = r.ok ? await r.text() : ''
      const v = text && text.length < 20000 ? JSON.parse(text) : null
      this.reached = !!v
      if (v) this.next = newer(v.version, this.version) ? { version: v.version, notes: (Array.isArray(v.notes) ? v.notes : []).filter((x) => typeof x === 'string').map(line).filter(Boolean).slice(0, 6) } : null
    } catch { this.reached = false }
    this.tell()
    return { ...this.state(), reached: this.reached }
  }
  begin() {
    const soon = setTimeout(() => void this.look(), 20000), often = setInterval(() => void this.look(), 12 * 36e5)
    soon.unref?.(); often.unref?.()
  }
  // The setup works beside the app. It asks for the app to close only when everything is ready to change places.
  install(ready) {
    if (!this.able()) throw Error('This copy is not updated by the setup.')
    if (this.child) return this.state()
    if (!this.next) throw Error('There is no newer version right now.')
    const env = { ...process.env, FC_FOLDER: this.root, FC_UPDATE: '1' }
    for (const k of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'FC_PLAIN']) delete env[k]
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // Windows ends whatever the app starts together with the app. What this first step starts lives on.
    const step = "$p = Start-Process -FilePath $env:FC_SHELL -WindowStyle Hidden -PassThru -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File \"' + $env:FC_FOLDER + '\\setup\\install.ps1\"'); [Console]::Out.WriteLine($p.Id); $p.WaitForExit()"
    const child = this.child = this.spawn(shell, ['-NoProfile', '-NonInteractive', '-Command', step], { cwd: this.root, env: { ...env, FC_SHELL: shell }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    // The start program reads this, so that the setup is not ended together with the app.
    child.stdout?.once('data', (d) => {
      try {
        fs.mkdirSync(this.at('.setup'), { recursive: true })
        fs.writeFileSync(this.at('.setup', 'beside'), String(parseInt(d, 10)))
      } catch {}
    })
    const watch = setInterval(() => { if (this.waits()) ready() }, 1000)
    const over = () => { clearInterval(watch); this.child = null; this.tell() }
    child.once('exit', over); child.once('error', over)
    child.unref()
    this.tell()
    return this.state()
  }
  // True while the setup waits for the app to close. A note left by a setup that is gone does not count.
  waits() {
    try {
      const id = Number(fs.readFileSync(this.at('.setup', 'ready'), 'utf8'))
      return id > 0 && process.kill(id, 0)
    } catch { return false }
  }
}
module.exports = { Updates, newer }
