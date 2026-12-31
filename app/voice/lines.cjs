'use strict'
// "One moment, sir." The voice knows a few sentences by heart, and the natural voice makes each of them once, in a quiet moment. They are kept as sound,
// so they come at once and with the same voice, also while the program of that voice is still on its way to the graphics card. Nothing that a
// person said is ever kept, only these sentences of the app.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const RATE = 24000
class Lines {
  // of: what the sound depends on besides its words. good: are these the words that were understood in it?
  constructor(dir, { of = () => '', good = () => true } = {}) { Object.assign(this, { dir, of, good, tries: new Map() }) }
  at(text) { return path.join(this.dir, crypto.createHash('sha256').update(JSON.stringify([text, (this.mark ??= this.of())])).digest('hex').slice(0, 32) + '.pcm') }
  has(text) { try { return fs.existsSync(this.at(text)) } catch { return false } }
  get(text) { try { return fs.readFileSync(this.at(text)) } catch {} }
  // say: makes the sound. hears: writes down what can be understood in it. free: false as soon as somebody talks or the model works.
  // A sound that went wrong would be heard again and again, so it is only kept when it is understood and neither far too short nor too long.
  async make(list, { say, hears, free }) {
    if (this.busy || list.every((t) => this.has(t))) return
    this.busy = true
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      const mine = new Set(list.map((t) => path.basename(this.at(t))))
      for (const f of fs.readdirSync(this.dir)) if (!mine.has(f)) fs.rmSync(path.join(this.dir, f), { force: true })
      for (const text of list) {
        const n = this.tries.get(text) || 0
        if (n > 1 || this.has(text)) continue
        if (!free()) return
        const sound = await say(text), long = (sound?.length || 0) / 2 / RATE
        if (!free()) return
        this.tries.set(text, n + 1)
        if (long < text.length / 30 || long > text.length / 7 + 1 || !this.good(text, await hears(sound))) continue
        fs.writeFileSync(this.at(text) + '.new', sound)
        fs.renameSync(this.at(text) + '.new', this.at(text))
      }
    } finally { this.busy = false }
  }
}
module.exports = { Lines, RATE }
