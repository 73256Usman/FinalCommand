'use strict'
// An answer is told while it is still being written, but not all of it. Its first paragraph holds what matters, because the model was
// asked for that (aloud in manner.cjs), and it is spoken from its first sentence on. What stands below is for reading. When the answer
// is whole, one more look decides whether something important is missing in what was said, see missing in spoken.cjs.
// "all": the person wants to hear every word of it, such as a story. "rest" is said where a part of the first paragraph is not told.
const S = require('./spoken.cjs')
// So many words are told at once. It is enough for the steps to jump start a car or to tie a bow tie. A first paragraph that is longer was no summary.
const MOST = 100
// In an emergency nobody has a hand free to read, so the steps below the first paragraph are told as well. With 200 words the last warning about a seizure was cut off,
// "Do not offer water or food until they are fully alert." So the limit is further away than any answer of a real model went. It only ends one that goes on and on.
const STEPS = 300
// Behind the steps stands the name of their page, for whoever wants to see it later. Read aloud it only holds up somebody who helps: "PSE and G Gas Leak Safety Page".
const ITEM = /^\s*(?:[-*\u2022]|\d{1,2}[.)])\s/, PAGE = /^[\W\d]*(?:(?:sources?|page)\s*:|(?:the|this) (?:page|source) is\b)/i, ENDS = /[.!?:\u2026]["'*_)\u201d]*\s*$|(?:\p{L}{3}|\d)["'*_)\u201d]*[.!?\u2026]["'*_)\u201d]*\s/u, WARNS = /^[\W_]*(?:never|do not|don['\u2019]t|always|important|warning|caution|call)\b/i
const unnamed = (t) => { let list = false; return t.split('\n').filter((l) => { const item = ITEM.test(l); list ||= item; return !list || !l.trim() || (!PAGE.test(l) && (item || /^\s/.test(l) || ENDS.test(l) || WARNS.test(l))) }).join('\n') }
// Before dangerous work the first two steps are told behind the first paragraph, as they stand in the list. The paragraph holds the warning, and with four other
// wordings that asked it for the first step as well, the real model left out a warning or squeezed the whole list into it.
const AHEAD = 2
// A step can have lines of its own below it, and its numbers stand further in than those of the list.
function ahead(t) {
  const at = [...t.matchAll(/^ {0,2}\d{1,2}[.)]\s/gm)].map((m) => m.index)
  return { text: S.lead(t) + (at.length ? '\n' + unnamed(t.slice(at[0], at[AHEAD])) : ''), over: at.length > AHEAD, list: at.length }
}
class Flow {
  // "Wish": the request, when something is to be done.
  // "News": a step has changed something, and nobody has heard of it yet.
  // "Last": what was told of the answer before this one.
  // "Listed": before dangerous work the first steps of a list were told, and the others stand on the screen.
  constructor({ most = MOST, all = false, rest = '', wish = '', last = '' } = {}) { Object.assign(this, { most, all, rest, wish, last, news: false, steps: false, risk: false, listed: false, text: '', given: 0, words: 0, told: [], before: [], full: false, cut: false }) }
  // Gives the sentences that became whole with these words.
  push(more) { this.text += more; return this.take(false) }
  end() { return this.take(true) }
  // These sentences were given out, and nobody will hear them.
  unsaid(list) { this.told = this.told.filter((s) => !list.includes(s)) }
  // And these are told after all, in the step that wrote them or in a later one.
  late(list, now) { (now ? this.told : this.before).push(...list); return list }
  // The next step of the same answer begins. What the one before had left is not told any more.
  step() { this.before.push(...this.told); this.text = ''; this.given = this.words = 0; this.told = []; this.full = this.cut = false }
  hurry() { Object.assign(this, { all: true, steps: true, most: STEPS }) }
  // All of it from its beginning, because the person asked for that.
  anew() { Object.assign(this, { all: true, steps: false, given: 0, words: 0, told: [], before: [] }) }
  // Only up to the last place where a sentence or a line is over. A block of code that is still open is left alone.
  whole(end) {
    let t = this.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '')
    if ((t.match(/^\s*```/gm) || []).length % 2) t = t.slice(0, t.lastIndexOf('```'))
    if (end) return t
    const line = t.lastIndexOf('\n') + 1, rest = t.slice(line)
    // "3." at the beginning of a line is a number of a list, and a table row is only known at its end.
    let at = line
    if (!/^\s*(?:\||#|\d*[.)]?\s*$)/.test(rest)) for (const m of rest.matchAll(/(?<![.!?\u2026])[.!?\u2026]+["'*_)\u201d]*(?=\s+\S)/g)) if (!/^\s*\d{1,3}$/.test(rest.slice(0, m.index)) && S.sentences(rest).length > S.sentences(rest.slice(0, m.index) + rest.slice(m.index + m[0].length)).length) at = line + m.index + m[0].length
    return t.slice(0, at)
  }
  take(end) {
    const t = this.whole(end), short = !this.all || this.steps, first = this.steps ? { text: unnamed(t) } : this.all ? { text: t } : this.risk ? ahead(t) : S.opened(t), all = S.sentences(S.sayable(first.text)), out = []
    // "Full": no other sentence of this answer will be told. The empty line below the first paragraph shows it, before anything else is written. Before dangerous
    // work the steps still come, but nobody waits for them in front of the first word.
    this.listed = first.list > AHEAD
    this.full = !!(end || first.over || (!this.all && !first.list && first.text && /\n[ \t]*\n\s*$/.test(t)))
    for (; this.given < all.length; this.given++) {
      const s = all[this.given]
      // The number of a list is not a sentence.
      if (/^\d{1,2}[.)]$/.test(s) && (!end || this.given)) continue
      // An answer that is nothing but an offer is still an answer.
      // In an emergency "follow these steps" is no hint at the screen, because every step is read.
      if (short && this.words && (this.steps ? S.offers(s) : S.idle(s))) continue
      // "Call 911 if the fire is large" was the first sentence and the ninth step.
      if ((this.steps || this.risk) && S.count(s) > 3 && (S.repeats(s, this.told) || S.echoes(s, this.told))) continue
      // Behind a warning of fifty words the second step for a car jack, with the brake and the blocked wheel, had no room. So there is twice as much before dangerous work.
      if (short && this.words && this.words + S.count(s) > this.most * (this.risk ? 2 : 1)) {
        // It belongs to the summary as well, so nobody may think that this was all of it.
        if (!this.cut && this.rest) { out.push(this.rest); this.told.push(this.rest) }
        this.cut = this.full = true
        break
      }
      this.words += S.count(s)
      this.told.push(s)
      // The model has answered, looks once more and writes the same answer again. That sentence was heard already. And that it is done is told once for each step.
      const news = this.news && S.claims(s, this.wish)
      if (news) this.news = false
      if (news || (!S.repeats(s, this.before) && !S.retold(s, this.before) && !(this.wish && S.stale(s, [...this.before, ...this.told.slice(0, -1)], this.wish, this.last)))) out.push(s)
    }
    return out
  }
}
module.exports = { Flow, MOST, STEPS }
