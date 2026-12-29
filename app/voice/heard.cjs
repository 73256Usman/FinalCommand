'use strict'
// Finds the name at the beginning of what was written down. Speech to text has never seen most names and writes them the way
// they sound: "Faraz" comes as "Farris", "Pharaohs" or "for us", and "Hey Priya" as "Hypria". So sounds are compared, not letters.
// Consonants carry a name. Vowels change with every accent, so they count little.
const plain = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const START = [['kn', 'n'], ['gn', 'n'], ['wr', 'r'], ['ps', 's'], ['xi', 'Si'], ['x', 'z'], ['bj', 'by'], ['ngu', 'w']]
const PARTS = [
  ['tsch', 'C'], ['tch', 'C'], ['sch', 'S'], ['ch', 'C'], ['sh', 'S'], ['zh', 'J'], ['ph', 'f'], ['th', 'T'], ['kh', 'k'], ['bh', 'b'], ['dh', 'd'], ['rh', 'r'], ['wh', 'w'],
  ['ck', 'k'], ['dj', 'J'], ['dge', 'J'], ['qu', 'kw'], ['q', 'k'], ['x', 'ks'], ['j', 'J'],
]
const isVowel = (c) => 'aeiou'.includes(c)
// "pharaohs" becomes f a r a s. Capitals are sounds that take two letters.
function sounds(word) {
  const w = plain(word).replace(/[^a-z]/g, ''), out = []
  let i = 0
  const put = (s) => { for (const c of s) if (out.at(-1) !== c || isVowel(c)) out.push(c) }
  for (const [from, to] of START) if (w.startsWith(from) && w.length > from.length) { put(to); i = from.length; break }
  while (i < w.length) {
    const c = w[i], next = w[i + 1] || '', two = PARTS.find(([p]) => w.startsWith(p, i))
    if (two) { put(two[1]); i += two[0].length } else if (c === 'g' && next === 'h') { if (!i) put('g'); i += 2 } else if (c === 'c') { put(/[eiy]/.test(next) ? 's' : 'k'); i++ } else if (c === 'h') { if (isVowel(next) || next === 'y') put('h'); i++ } else if (c === 'y' && isVowel(next)) { put('y'); i++ } else if (c === 'w' && i && !isVowel(next)) i++
    else if (isVowel(c) || c === 'y') {
      let run = ''
      while (i < w.length && (isVowel(w[i]) || (w[i] === 'y' && !isVowel(w[i + 1] || '')))) run += w[i++] === 'y' ? 'i' : w[i - 1]
      // A silent "e" ends many words. Two vowels are two sounds only where a new syllable begins.
      if (run === 'e' && i === w.length && out.some(isVowel)) break
      put(/^(?:ia|io|iu|eo|ua|uo|ea$|oa$|oe$)/.test(run) && run.length > 1 ? run.slice(0, 2) : run[0])
    } else { put(c); i++ }
  }
  return out
}
const LIKE = {}
for (const [pairs, cost] of [
  ['pb td kg fv sz SJ CJ CS Ts Tf Td Tt yi wu wo Jy', 0.3], ['vb vw mn Ss Jz Cs Ct Jd zJ hk', 0.45], ['lr lw rw nl pt tk pk bd gd kC hf bw', 0.65], ['ae ao ei ou au', 0.12], ['ai eo eu io iu', 0.22],
]) for (const [a, b] of pairs.split(' ')) LIKE[a + b] = LIKE[b + a] = cost
const swap = (a, b) => (a === b ? 0 : LIKE[a + b] ?? (isVowel(a) !== isVowel(b) ? 1.2 : 1))
const EXTRA = { h: 0.2, y: 0.3, w: 0.35, r: 0.45, n: 0.7, d: 0.7, t: 0.7, s: 0.7, z: 0.7 }
// A vowel beside another vowel is hardly heard. One that stands alone is a syllable of its own.
const alone = (list, i) => (isVowel(list[i]) ? (isVowel(list[i - 1] || '') || isVowel(list[i + 1] || '') ? 0.2 : 0.4) : EXTRA[list[i]] ?? 1)
const weight = (list) => list.reduce((n, c) => n + (isVowel(c) ? 0.5 : 1), 0)
// What it costs to turn "want" into every beginning of "said".
function costs(want, said) {
  let row = [0]
  for (let j = 1; j <= said.length; j++) row[j] = row[j - 1] + alone(said, j - 1)
  for (let i = 0; i < want.length; i++) {
    const next = [row[0] + alone(want, i)]
    for (let j = 1; j <= said.length; j++) next[j] = Math.min(row[j] + alone(want, i), next[j - 1] + alone(said, j - 1), row[j - 1] + swap(want[i], said[j - 1]))
    row = next
  }
  return row
}
// The name is called with a greeting, and a greeting is misheard as often as a name. The number says how unlikely each one is.
const GREETING = { hey: 0, hay: 0, hei: 0, hi: 0.02, hello: 0.04, ok: 0.02, okay: 0.02, he: 0.08, eh: 0.06, ay: 0.06, a: 0.1, ha: 0.1, halo: 0.08, pay: 0.12, hail: 0.12, hale: 0.12, hate: 0.14, p: 0.14, k: 0.14, t: 0.14, they: 0.14, day: 0.14, here: 0.14, hes: 0.14, heres: 0.16, her: 0.16, and: 0.24, so: 0.24 }
// "Hey Chidi" comes as "HED". Letters are read out one by one.
const ABC = Object.fromEntries('a ei b bi c si d di e i f ef g Ji h eiC i ai j Jei k kei l el m em n en o o p pi q kyu r ar s es t ti u yu v vi w dablyu x eks y wai z zi'.match(/\S+ \S+/g).map((p) => p.split(' ')))
const spoken = (w) => ((/^[A-Z]{2,5}$/.test(w) && w !== 'OK') || /^[B-HJ-Z]$/.test(w) ? [...w.toLowerCase()].flatMap((c) => [...ABC[c]]) : sounds(w))
const letters = (w) => w.normalize('NFD').replace(/[^A-Za-z]/g, '')
const BONUS = 0.06
// Looks for the name at the beginning of a text. "miss" is 0 when it stands there exactly, and "words" is how many words belong to the call.
function find(text, name) {
  const all = String(text || '').trim().split(/\s+/), parts = all.slice(0, 8).flatMap((w, i) => w.split('-').filter(letters).map((t) => [t, i + 1])), some = parts.map(([t]) => t), want = name.split(/[\s-]+/).flatMap(sounds), full = weight(want)
  let best = { miss: 9 }
  if (!some.length || !full) return best
  // "first" is what is left of a word that also holds the greeting.
  const look = (first, from, start, how) => {
    let said = first, mark = 0
    const ends = first.length ? [[first.length, from, 0]] : []
    for (let i = from; i < some.length && i < from + 4; i++) {
      said = [...said, ...spoken(letters(some[i]))]
      ends.push([said.length, i + 1, mark])
      // A pause inside a name is unusual: "Hey all, red cars" is not "Hey Alfred".
      if (/[,.!?;:]$/.test(some[i])) mark += 0.15
    }
    if (!said.length) return
    const row = costs(want, said)
    for (const [end, words, pause] of ends) { const miss = row[end] / full + start + pause + (first.length && words > from && /[,.!?;:]$/.test(some[from - 1]) ? 0.15 : 0); if (miss < best.miss) best = { miss, words, how } }
  }
  const one = letters(some[0]), hello = GREETING[one.toLowerCase()]
  if (hello !== undefined) {
    // Through an echo the end of a name gets lost: "Hey Alphas". Behind a clear greeting a good beginning counts a little more.
    const next = some[1] ? spoken(letters(some[1])) : [], pause = /[,.!?]$/.test(some[0])
    look([], 1, hello + (pause ? 0.07 : hello < 0.03 && next[0] === want[0] && swap(next[1], want[1]) < 0.2 ? -BONUS : 0), 'greeting')
  }
  // The greeting and the name in one word: "Hypria" is "Hey Priya".
  const s = spoken(one), m = /^(?:(h[aeiou]{1,2})|[ptk]?[aeiou]{1,2})(?=.)/.exec(s.join(''))
  if (m) for (let k = m[0].length; k > (m[1] ? 1 : 0); k--) if (!isVowel(s[k - 1])) break; else if (swap(s[k], want[0]) < 0.5) look(s.slice(k), 1, m[1] ? 0.1 : 0.18, 'greeting')
  // "Hey Usman" as "Hussman": of the greeting only its first sound is left.
  if (s[0] === 'h' && isVowel(want[0])) look(s.slice(1), 1, 0.1, 'greeting')
  if (best.miss > 0.3) { const had = best; best = { miss: 9 }; look([], 0, 0, 'alone'); if (had.miss <= best.miss + 0.1) best = had }
  const to = parts[best.words - 1]?.[1] ?? 0
  return { ...best, said: all.slice(0, to).join(' '), rest: all.slice(to).join(' '), pause: to >= all.length || /[,.!?;:]$/.test(all[to - 1] || '') }
}
module.exports = { sounds, find }
