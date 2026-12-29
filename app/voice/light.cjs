'use strict'
// The light voices. They run on the processor, in the Python that the app brings along, and need no graphics card.
const path = require('node:path'), { spawn } = require('node:child_process')
const NAMES = ['Hugh', 'Edwin', 'Spencer', 'Reuben', 'Toby', 'Aldric']
class LightVoice {
  constructor({ python, engine, voices }) { Object.assign(this, { python, engine, voices, waiting: new Map(), n: 0 }) }
  load() { return (this.loading ??= this.begin().catch((e) => { this.loading = undefined; throw e })) }
  begin() {
    const child = (this.child = spawn(this.python, ['-X', 'utf8', path.join(__dirname, 'light.py'), this.engine, this.voices, NAMES.join(',')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }))
    let tail = ''
    child.stderr.on('data', (d) => { tail = (tail + d).slice(-600) })
    child.stdin.on('error', () => {})
    return new Promise((ok, no) => {
      const late = setTimeout(() => child.kill(), 60000)
      const gone = () => {
        clearTimeout(late)
        const e = Object.assign(Error('The light voice stopped. Please try again.'), { why: tail.trim().split('\n').pop() })
        no(e)
        for (const x of this.waiting.values()) x.no(e)
        this.waiting.clear()
        if (this.child === child) this.child = this.loading = undefined
      }
      child.on('error', gone).on('exit', gone)
      require('node:readline').createInterface({ input: child.stdout }).on('line', (l) => {
        let m
        try { m = JSON.parse(l) } catch { return }
        if (m.ready) { clearTimeout(late); return ok() }
        const x = this.waiting.get(m.id)
        this.waiting.delete(m.id)
        m.error ? x?.no(Error(m.error)) : x?.ok({ rate: m.rate, pcm: Buffer.from(m.pcm, 'base64') })
      })
    })
  }
  async say(text, voice) {
    await this.load()
    return new Promise((ok, no) => { this.waiting.set(++this.n, { ok, no }); this.child.stdin.write(JSON.stringify({ id: this.n, text, voice }) + '\n') })
  }
  end() { this.child?.kill() }
}
module.exports = { LightVoice, NAMES }
