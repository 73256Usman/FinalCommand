'use strict'
// Where the time of a talk goes. One line for each request in logs/voice.jsonl, so that a slow or a missed answer can be explained later:
// how long every pause was, when the request was sent, when the model wrote its first word and when the voice was heard.
// It keeps the words that went to the chat. It never keeps sound, and never what other people in the room said.
class Diary {
  constructor(write = () => {}) { this.write = write }
  // "how": the name, the button, a word after an answer, or talking over it.
  begin(how, more = {}) { this.end('dropped'); this.x = { how, from: Date.now(), ...more } }
  set(more) { if (this.x) Object.assign(this.x, more) }
  // The first time that something happened.
  mark(key) { if (this.x && this.x[key] === undefined) this.x[key] = Date.now() }
  add(key, value) { if (this.x) (this.x[key] ||= []).push(value) }
  most(key, value) { if (this.x && value > (this.x[key] ?? -Infinity)) this.x[key] = value }
  end(how) {
    const x = this.x
    this.x = undefined
    // Opened and closed without a word is worth nothing.
    if (!x || (!x.sent && !x.pauses && how === 'dropped')) return
    const { from, lastWord, ...rest } = x, out = { ts: new Date(from).toISOString(), end: how }
    // All times count from the last word that was said, because that is when the waiting begins.
    for (const [k, v] of Object.entries(rest)) out[k] = typeof v === 'number' && v > 1e12 ? v - (lastWord || from) : v
    if (lastWord) out.talked = lastWord - from
    this.write(out)
  }
}
module.exports = { Diary }
