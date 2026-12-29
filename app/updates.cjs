'use strict'
// Looks now and then whether a newer version was released, and starts the setup that brings it.
// Nothing about the person or the PC is sent. A copy that someone develops in is left alone.
// Who installed from the branch "testing" gets every change there. Everyone else only gets released versions.
const fs = require('fs'), path = require('path')
const { spawn } = require('child_process')
const REPO = '73256Usman/FinalCommand', BRANCH = 'release'
const COMMIT = /^[0-9a-f]{40}$/
const NUMBER = /^\d{1,4}(?:\.\d{1,4}){0,3}$/
// 1.10 comes after 1.9, and 1.2 is the same as 1.2.0.
function newer(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !NUMBER.test(a) || !NUMBER.test(b)) return false
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
// Which branch this copy was installed from, and the number of the change it holds. The setup writes that down.
// A folder of git knows its change by itself, so a pull there counts as a new version too.
function build(root) {
  const git = (...p) => { try { return fs.readFileSync(path.join(root, '.git', ...p), 'utf8') } catch { return '' } }
  const head = git('HEAD').trim(), ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1]
  if (head) {
    const commit = ref ? git(ref).trim() || git('packed-refs').split('\n').find((l) => l.endsWith(' ' + ref))?.slice(0, 40) : head
    return { testing: false, commit: COMMIT.test(commit) ? commit : '' }
  }
  try {
    const b = JSON.parse(fs.readFileSync(path.join(root, 'setup', 'build.json'), 'utf8'))
    // The branch was called "main" before. A copy from then goes on with "testing".
    return { testing: b.branch === 'testing' || b.branch === 'main', commit: COMMIT.test(b.commit) ? b.commit : '' }
  } catch { return { testing: false, commit: '' } }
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
    Object.assign(this, build(root))
    this.name = this.version + (this.testing ? ` (testing${this.commit && ' ' + this.commit.slice(0, 7)})` : '')
    this.next = null
  }
  at(...p) { return path.join(this.root, ...p) }
  able() { return fs.existsSync(this.at('setup', 'installed.json')) && !fs.existsSync(this.at('.git')) }
  state() { return { version: this.name, able: this.able(), next: this.next, running: !!this.child } }
  // The answer is never an error on the screen: without a network there is simply no news.
  async look(asked = false) {
    if (!this.able() || (!asked && !this.on())) return this.state()
    try {
      if (this.testing) await this.lookAtTesting()
      else await this.lookAtRelease()
    } catch { this.reached = false }
    this.tell()
    return { ...this.state(), reached: this.reached }
  }
  async lookAtRelease() {
    const r = await this.get(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/app/version.json`)
    const text = r.ok ? await r.text() : ''
    const v = text && text.length < 20000 ? JSON.parse(text) : null
    this.reached = !!v
    if (v) this.next = newer(v.version, this.version) ? { version: v.version, notes: (Array.isArray(v.notes) ? v.notes : []).filter((x) => typeof x === 'string').map(line).filter(Boolean).slice(0, 6) } : null
  }
  async lookAtTesting() {
    const r = await this.get(`https://api.github.com/repos/${REPO}/commits?sha=testing&per_page=30`)
    const text = r.ok ? await r.text() : ''
    const all = text && text.length < 2e6 ? JSON.parse(text) : null, list = Array.isArray(all) ? all.filter((c) => COMMIT.test(c?.sha)) : []
    this.reached = !!list.length
    if (!list.length) return
    const at = list.findIndex((c) => c.sha === this.commit), fresh = at < 0 ? list : list.slice(0, at)
    // A pull request says in its title what it brings. Its single steps are only named where there is no pull request.
    const says = fresh.map((c) => String(c.commit?.message || '').split(/\n+/)), asked = says.filter((m) => /^Merge pull request #/.test(m[0]) && m[1]).map((m) => m[1])
    this.next = fresh.length ? { version: 'testing ' + list[0].sha.slice(0, 7), notes: (asked.length ? asked : says.map((m) => m[0]).filter((m) => !/^Merge /.test(m))).map(line).filter(Boolean).slice(0, 6) } : null
  }
  begin() {
    const soon = setTimeout(() => void this.look(), 20000), often = setInterval(() => void this.look(), (this.testing ? 1 : 12) * 36e5)
    soon.unref?.(); often.unref?.()
  }
  // The setup works beside the app. It asks for the app to close only when everything is ready to change places.
  install(ready) {
    if (!this.able()) throw Error('This copy is not updated by the setup.')
    if (this.child) return this.state()
    if (!this.next) throw Error('There is no newer version right now.')
    const env = { ...process.env, FC_FOLDER: this.root, FC_UPDATE: '1' }
    for (const k of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'FC_PLAIN', 'FC_BRANCH']) delete env[k]
    if (this.testing) env.FC_BRANCH = 'testing'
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
module.exports = { Updates, newer, build }
