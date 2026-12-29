'use strict'
// Turns a typed name into the sound pieces that the wake word listener knows, the way its own word model does.
const fs = require('node:fs'), heard = require('./heard.cjs')
function pieces(file) {
  const b = fs.readFileSync(file), out = new Map()
  const num = (p) => { let v = 0, s = 0, x; do { x = b[p.i++]; v += (x & 127) * 2 ** s; s += 7 } while (x & 128); return v }
  const p = { i: 0 }
  while (p.i < b.length) {
    const key = num(p), wire = key & 7
    if (key >> 3 === 1 && wire === 2) {
      const end = num(p) + p.i
      let piece = '', score = 0, type = 1
      while (p.i < end) {
        const k = num(p)
        if (k >> 3 === 1) { const n = num(p); piece = b.toString('utf8', p.i, (p.i += n)) }
        else if (k >> 3 === 2) { score = b.readFloatLE(p.i); p.i += 4 }
        else if ((k & 7) === 0) { const v = num(p); if (k >> 3 === 3) type = v }
        else if ((k & 7) === 2) { const n = num(p); p.i += n }
        else p.i += (k & 7) === 5 ? 4 : 8
      }
      if (type === 1) out.set(piece, score)
    } else if (wire === 2) { const n = num(p); p.i += n }
    else if (wire === 0) num(p)
    else p.i += wire === 5 ? 4 : 8
  }
  return out
}
// The split with the best total score.
function encode(all, text) {
  const s = '\u2581' + text.trim().toUpperCase().replace(/\s+/g, '\u2581')
  const best = [{ score: 0, list: [] }]
  for (let end = 1; end <= s.length; end++)
    for (let from = Math.max(0, end - 24); from < end; from++) {
      const score = all.get(s.slice(from, end))
      if (score === undefined || !best[from]) continue
      const total = best[from].score + score
      if (!best[end] || total > best[end].score) best[end] = { score: total, list: [...best[from].list, s.slice(from, end)] }
    }
  if (!best[s.length]) throw Error('This name has a letter that cannot be listened for.')
  return best[s.length].list
}
const LETTERS = /^[A-Za-z][A-Za-z' -]{1,23}$/
// Accents are taken off, so "José" listens like "Jose".
const clean = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()
function check(name) {
  const n = clean(name)
  if (!LETTERS.test(n)) return 'Use letters only, between 2 and 24 of them.'
  if (n.replace(/[^A-Za-z]/g, '').length < 4) return `"${n}" is very short, so other words may wake it by mistake. It still works.`
  return ''
}
const usable = (name) => LETTERS.test(clean(name))
// How far a call may be from the name, found out with hours of other speech (docs/voice/README.md). UNSURE needs a second sign that it was the name.
const SURE = 0.26, LEARNED = 0.2, UNSURE = 0.4
// The best place for the name or for one of the ways it was written before ("also").
function find(text, name, also = []) {
  let best = heard.find(text, clean(name))
  const own = best.miss
  for (const a of also) { const x = heard.find(text, a), miss = x.miss + SURE - LEARNED; if (miss < best.miss) best = { ...x, miss } }
  return { ...best, own }
}
// Without a greeting only the name itself counts.
const alone = (x, name) => x.how === 'alone' && x.miss <= (clean(name).length > 5 ? 0.12 : 0.02)
// "Ferrars, can you open YouTube?" is the name without a greeting: nobody greets after a click, and behind the detector the "hey" may be cut off.
// After a call the name must stand there. Otherwise a pause and something more have to follow, and two words for one name must be very close.
const addressed = (x, name, called) => {
  if (x.how !== 'alone' || (called && x.pause)) return x.how === 'alone' && x.miss <= 0.35
  return !EVERYDAY.test(key(x.said)) && (called ? x.miss <= SURE : x.pause && !!x.rest && x.miss <= (x.words > clean(name).split(/[\s-]+/).length ? 0.15 : 0.23))
}
// "Hey Alfred, what time is it?" becomes "what time is it?". When the name was surely called, a badly written one is taken off as well.
function withoutName(text, name, also, called = false) {
  if (called) text = since(text, name, also)
  const x = find(text, name, also), t = String(text).trim()
  if ((x.how === 'greeting' && x.miss <= (called ? 0.6 : SURE)) || alone(x, name) || addressed(x, name, called)) {
    const rest = x.rest.replace(/^[\s,.!?;:-]+/, '')
    // Somebody who was not heard at first calls again.
    const again = find(rest, name, also)
    return again.how === 'greeting' && again.miss <= SURE ? withoutName(rest, name, also) : rest
  }
  return t.replace(/^(?:hey|hay|hi)[\s,.!]+/i, '')
}
// Whether somebody is being called: "Hey Alfred ...", or "Alfred, ..." with a pause behind the name. "Alfredo sauce" is not.
// 2 is a clear yes. 1 sounds a little like it.
function called(text, name, also) {
  const x = find(text, name, also)
  if ((x.how === 'greeting' && x.miss <= SURE) || (alone(x, name) && x.pause)) return 2
  return x.how === 'greeting' && x.miss <= UNSURE ? 1 : 0
}
// In the middle of a conversation other words stand before the call. Everything up to it is left out.
function since(text, name, also) {
  const all = String(text || '').trim().split(/\s+/)
  if (called(text, name, also) === 2) return text
  let best = { miss: 9 }
  for (let i = 1; i < all.length; i++) {
    if (!/^(?:hey|hay|hei|hi|hello|ok|okay)/i.test(all[i])) continue
    const t = all.slice(i).join(' '), { miss } = find(t, name, also)
    if (miss < best.miss && called(t, name, also) === 2) best = { miss, t }
  }
  return best.t || text
}
const key = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}%]/gu, ''), same = (a, b) => key(a) === key(b)
// The last seconds were written by themselves. Their words are put behind the ones before, where both say the same.
function joined(before, tail) {
  const a = before.split(/\s+/).filter(Boolean), b = tail.split(/\s+/).filter(Boolean), x = a.map(key), y = b.map(key)
  let best = { n: 0 }
  // The first word may have been cut in two.
  for (let j = 0; j < Math.min(6, y.length); j++) for (let i = Math.max(0, x.length - 40); i < x.length; i++) {
    let n = 0
    while (i + n < x.length && j + n < y.length && x[i + n] === y[j + n]) n++
    if (n > best.n || (n === best.n && n && i > best.i)) best = { n, i, j }
  }
  return best.n < 2 ? '' : [...a.slice(0, best.i), ...b.slice(best.j)].join(' ')
}
// These words follow a "hey" that is meant for somebody else, so they never become a way to write the name.
const EVERYDAY = /^(?:there|you|you guys|guys|man|what|that|it|is|the|everyone|everybody|all|sir|look|listen|wait|no|yes|yeah|and|so|how|who|where|when|why|can|do|did|now|this|here|he|she|they|we|i|me|my|baby|babe|honey|mom|dad|buddy|dude|bro|call|come|go|get|give|tell|let|make|take|say|see|to|on|in|of|a|an|name|us|him|her|them|your)$/
// What was written when somebody said "Hey" and the name. It is kept as another way to write the name.
function spelling(text, name) {
  const w = String(text || '').normalize('NFD').replace(/[^A-Za-z' -]/g, '').trim().split(/\s+/), glued = /^(?:hey|hay|hei|hai|hy|hi|he|ha)(?=[a-z]{2})/i
  if (/^(?:hey|hay|hei|hi|hello|he|ha|a|ok|okay)$/i.test(w[0])) w.shift()
  else if (glued.test(w[0])) w[0] = w[0].replace(glued, '')
  const s = w.join(' ').toLowerCase()
  return w.length <= clean(name).split(' ').length + 1 && s.replace(/[^a-z]/g, '').length > 1 && s.length <= 24 && s !== clean(name).toLowerCase() && !EVERYDAY.test(s) && !w.every((x) => EVERYDAY.test(x.toLowerCase())) ? s : ''
}
module.exports = { called, pieces, encode, clean, check, usable, withoutName, since, joined, same, spelling, find }
