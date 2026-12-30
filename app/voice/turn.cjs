'use strict'
// Asks turn.py whether a pause sounds like the end. It runs on the processor, in the Python that the app brings along.
// Without it, or when it takes too long, the words alone decide.
const path = require('node:path'), { spawn } = require('node:child_process')
class Tone {
  constructor({ python, file, most = 600 }) { Object.assign(this, { python, file, most, waiting: new Map(), n: 0, fails: 0 }) }
  load() {
    if (this.child || this.fails > 2 || !this.python) return
    const child = (this.child = spawn(this.python, ['-X', 'utf8', path.join(__dirname, 'turn.py'), this.file], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }))
    child.stdin.on('error', () => {})
    const gone = () => {
      if (this.child !== child) return
      this.child = undefined
      this.up = false
      this.fails++
      for (const f of this.waiting.values()) f()
      this.waiting.clear()
    }
    child.on('error', gone).on('exit', gone)
    require('node:readline').createInterface({ input: child.stdout }).on('line', (l) => {
      let m
      try { m = JSON.parse(l) } catch { return }
      if (m.ready) { this.up = true; this.fails = 0; return }
      this.waiting.get(m.id)?.(m.over)
      this.waiting.delete(m.id)
    })
  }
  // From 0, it goes on, to 1, it is over. Only the last eight seconds are looked at.
  ask(sound) {
    this.load()
    if (!this.up) return Promise.resolve()
    return new Promise((ok) => {
      const id = ++this.n
      this.waiting.set(id, ok)
      setTimeout(() => { if (this.waiting.delete(id)) ok() }, this.most).unref?.()
      this.child.stdin.write(JSON.stringify({ id, sound: sound.subarray(-256000).toString('base64') }) + '\n')
    })
  }
  end() { const { child } = this; this.child = undefined; this.up = false; for (const f of this.waiting.values()) f(); this.waiting.clear(); child?.kill() }
}
module.exports = { Tone }
