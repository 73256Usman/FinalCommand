'use strict'
// An answer is told while it is still being written. The first sentence can be spoken as soon as it is whole.
const S = require('./spoken.cjs')
// So many words are told of an answer. The rest is for reading.
const MOST = 75
class Flow {
  constructor(most = MOST) { Object.assign(this, { most, text: '', given: 0, words: 0, full: false, more: false, last: '' }) }
  // Gives the sentences that became whole with these words.
  push(more) { this.text += more; return this.take(false) }
  end() { return this.take(true) }
  // The next step of the same answer begins. What the one before had left is not told any more.
  step() { this.text = ''; this.given = 0 }
  // Only up to the last place where a sentence or a line is over. A block of code that is still open is left alone.
  whole(end) {
    let t = this.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '')
    if ((t.match(/^\s*```/gm) || []).length % 2) t = t.slice(0, t.lastIndexOf('```'))
    if (end) return t
    const line = t.lastIndexOf('\n') + 1, rest = t.slice(line)
    // "3." at the beginning of a line is a number of a list, and a table row is only known at its end.
    let at = line
    if (!/^\s*(?:\||#|\d*[.)]?\s*$)/.test(rest)) for (const m of rest.matchAll(/[.!?\u2026]+["'*_)\u201d]*(?=\s)/g)) if (S.sentences(rest.slice(0, m.index + m[0].length) + ' x').length > S.sentences(rest.slice(0, m.index) + ' x').length) at = line + m.index + m[0].length
    return t.slice(0, at)
  }
  take(end) {
    const t = this.whole(end).replace(/^\s*#+ .*$/gm, ''), all = S.sentences(S.sayable(t)), out = []
    for (; this.given < all.length; this.given++) {
      const s = all[this.given]
      // The number of a list is not a sentence.
      if (/^\d{1,2}[.)]$/.test(s) && (!end || this.given)) continue
      if (this.full || (this.words && this.words + S.count(s) > this.most)) { this.full = this.more = true; this.last = s; continue }
      this.words += S.count(s)
      out.push(s)
    }
    if (/^\s*(?:```|\|)/m.test(t)) this.more = true
    return out
  }
}
module.exports = { Flow, MOST }
