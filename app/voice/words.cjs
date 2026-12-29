'use strict'
// Turns a typed name into the sound pieces that the wake word listener knows, the way its own word model does.
const fs = require('node:fs')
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
// How many letters differ. Speech to text sometimes writes a name in another way.
function far(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
// Through an echo, "Hey Alfred" is sometimes written as "Hey Alphas". Behind a greeting a word that begins the same way and is about as long counts.
const near = (said, n) => n.length > 4 && said.slice(0, 2) === n.slice(0, 2) && Math.abs(said.length - n.length) <= 2
// "Hey Alfred, what time is it?" becomes "what time is it?"
function withoutName(text, name) {
  const n = clean(name).toLowerCase().replace(/[^a-z]/g, ''), words = String(text).trim().split(/\s+/), size = clean(name).split(' ').length
  // Only a greeting may stand in front of the name, so that "is there a red car" keeps its words.
  for (let i = 0; i < Math.min(3, words.length) && (i === 0 || /^(?:hey|hay|hi|hello|ok|okay|a|eh|and|so)[,.!]*$/i.test(words[i - 1])); i++)
    for (const k of [size, size + 1, 1]) {
      const said = words.slice(i, i + k).join('').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')
      if (said && (far(said, n) <= Math.max(1, Math.floor(n.length / (i ? 3 : 4))) || (i && k === size && near(said, n)))) return words.slice(i + k).join(' ').replace(/^[\s,.!?;:-]+/, '')
    }
  return String(text).trim().replace(/^(?:hey|hay|hi)[\s,.!]+/i, '')
}
// Whether somebody is being called: "Hey Alfred ...", or "Alfred, ..." with a pause behind the name. "Alfredo sauce" is not.
function called(text, name) {
  const n = clean(name).toLowerCase().replace(/[^a-z]/g, ''), words = String(text).trim().split(/\s+/), size = clean(name).split(' ').length
  const hey = /^(?:hey|hay|hi|hello|ok|okay)[,.!]*$/i.test(words[0]) ? 1 : 0
  for (const k of new Set([size, size + 1, 1])) {
    const part = words.slice(hey, hey + k), said = part.join('').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')
    if (!said) continue
    if (((hey && k === size && near(said, n)) || far(said, n) <= (k > size ? 0 : hey ? Math.floor(n.length / 3) : n.length > 5 ? 1 : 0)) && (hey || hey + k >= words.length || /[,.!?]$/.test(part.at(-1)))) return true
  }
  return false
}
module.exports = { called, pieces, encode, clean, check, usable, withoutName, far }
