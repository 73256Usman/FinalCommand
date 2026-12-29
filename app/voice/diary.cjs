'use strict'
// Where the time of a talk goes. One line for each request in logs/voice.jsonl, so that a slow or a missed answer can be explained later:
// how long every pause was, when the request was sent, when the model wrote its first word and when the voice was heard.
// It keeps the words that went to the chat. It never keeps sound, and never what other people in the room said.
const EVERY = 600000, loud = (top) => Math.round(20 * Math.log10(top + 1e-5))
class Diary {
  constructor(write = () => {}) { this.write = write }
  // "how": the name, the button, a word after an answer, or talking over it.
  begin(how, more = {}) { this.end('dropped'); this.x = { how, from: Date.now(), ...more } }
  set(more) { if (this.x) Object.assign(this.x, more) }
  // The first time that something happened.
  mark(key) { if (this.x && this.x[key] === undefined) this.x[key] = Date.now() }
  add(key, value) { if (this.x) (this.x[key] ||= []).push(value) }
  most(key, value) { if (this.x && value > (this.x[key] ?? -Infinity)) this.x[key] = value }
  // Now and then one line about the microphone itself: how much of its sound came through, how loud the loudest was, and how often somebody
  // seemed to talk. Without it nobody could tell a silent room from a microphone that hears nothing.
  hear(top, seconds) {
    const now = Date.now(), t = (this.tally ??= { from: now, got: 0, top: 0, calls: 0 }), level = loud(top)
    t.got += seconds
    t.top = Math.max(t.top, top)
    this.most('peak', level)
    if (now - t.from < EVERY) return
    this.tally = undefined
    const lost = Math.round((now - t.from) / 1000 - t.got)
    if (t.calls || lost > 5 || t.top < 0.002) this.write({ ts: new Date(now).toISOString(), end: 'listening', minutes: Math.round((now - t.from) / 60000), lost: Math.max(0, lost), peak: loud(t.top), calls: t.calls })
  }
  end(how) {
    const x = this.x
    this.x = undefined
    // Opened and closed without a word is worth nothing.
    if (!x || (!x.sent && !x.pauses && !x.others && (how === 'dropped' || x.how === 'again'))) return
    const { from, lastWord, ...rest } = x, out = { ts: new Date(from).toISOString(), end: how }
    // All times count from the last word that was said, because that is when the waiting begins.
    for (const [k, v] of Object.entries(rest)) out[k] = typeof v === 'number' && v > 1e12 ? v - (lastWord || from) : v
    if (lastWord) out.talked = lastWord - from
    this.write(out)
  }
}
module.exports = { Diary }
