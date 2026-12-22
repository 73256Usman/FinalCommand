'use strict'
// Chooses what the model reads of an uploaded document. A short one is given whole.
// Of a long one it gets the passages that belong to the question, with their page.
const COMMON = new Set('about after also and any are based can could did does document file for from give have how into its just list make more need our out page pages pdf please question say says should show tell than that the their them then there these they this those uploaded want was were what when where which who will with would you your'.split(' '))
const stem = (w) => (w.length > 4 ? w.replace(/(?:ies|es|s|ing|ed|y)$/, '') : w)
// "What's" and "the tenant's" are "what" and "tenant".
const split = (s) => (s.toLowerCase().replaceAll('’', "'").match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []).map((w) => w.replace(/'(?:s|re|ll|ve|d|m)?$/, ''))
const words = (s) => split(s).map(stem)
const keysOf = (q) => [...new Set(split(q).filter((w) => w.length > 2 && !COMMON.has(w)).map(stem))].slice(0, 60)
// Asks for the document as such, not for something in it.
const WHOLE = /\b(?:summar\w*|overview|tl;?dr|gist|main (?:points|ideas?|topics?|findings)|key (?:points|takeaways|findings|facts)|takeaways|outline|review|audit|analy[sz]e|proof-?read|translate|rewrite|what(?:'s| is| does)? (?:this|it|the (?:file|document|pdf|report|paper|contract|book)) (?:about|say)|explain (?:this|the) (?:file|document|pdf|report|paper)|go (?:through|over)|read (?:this|it|the whole|all))\b/i

// Needs every page, because the answer is a comparison, a count or a full list.
const EVERY = /\b(?:all|every|each|how many|count|total|sum|average|mean|most|least|highest|lowest|biggest|largest|smallest|longest|shortest|oldest|newest|earliest|latest|cheapest|best|worst|compare|list|rank|which (?:of|one|ones|\w+ (?:is|are|has|have|was|were)))\b/i

function chunks(list) {
  const out = []
  list.forEach(({ place, text }, part) => {
    let now = ''
    const flush = () => { if (now.trim()) out.push({ part, place, text: now.trim() }); now = '' }
    for (const piece of text.split(/(?<=\n)\s*\n|(?<=[.!?:])\s*\n/)) {
      for (let at = 0; at < piece.length; at += 1100) {
        const bit = piece.slice(at, at + 1100)
        if (now.length + bit.length > 900) flush()
        now += (now ? '\n' : '') + bit
      }
    }
    flush()
  })
  return out
}
function pick(list, question, max) {
  const size = list.reduce((n, p) => n + p.text.length + p.place.length + 4, 0)
  const show = (rows) => {
    let last = null
    return rows.map((c) => {
      const gap = last && (c.at !== last.at + 1) ? '…\n' : ''
      const head = c.place !== 'text' && c.part !== last?.part ? `[${c.place}]\n` : ''
      last = c
      return gap + head + c.text
    }).join('\n')
  }
  const all = chunks(list).map((c, at) => ({ ...c, at }))
  if (size <= max) return { text: list.map((p) => (p.place === 'text' ? '' : `[${p.place}]\n`) + p.text).join('\n\n'), full: true, parts: list.length }
  const keys = keysOf(question), docs = all.map((c) => words(c.text)), avg = docs.reduce((n, d) => n + d.length, 0) / (docs.length || 1)
  const seenIn = new Map(keys.map((k) => [k, docs.filter((d) => d.includes(k)).length]))
  const rate = (keys) => { for (const [i, c] of all.entries()) {
    c.score = 0
    for (const k of keys) {
      if (!seenIn.has(k)) seenIn.set(k, docs.filter((d) => d.includes(k)).length)
      const tf = docs[i].filter((w) => w === k).length
      if (tf) c.score += Math.log(1 + (all.length - seenIn.get(k) + 0.5) / (seenIn.get(k) + 0.5)) * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * docs[i].length / avg))
    }
  } }
  rate(keys)
  // "Contract with Quillon" names a contract number once. The other pages of that contract only carry the number.
  const best = all.reduce((b, c) => (c.score > (b?.score || 0) ? c : b), null)
  const codes = (best?.text.match(/\b[A-Z]{1,6}[-/ ]?\d[\d./-]*\b/g) || []).map((x) => words(x)[0]).filter((k) => k && !keys.includes(k))
  const pages = new Map()
  for (const [i, c] of all.entries()) pages.set(c.part, new Set([...(pages.get(c.part) || []), ...docs[i]]))
  const linked = [...new Set(codes)].filter((k) => { const n = [...pages.values()].filter((p) => p.has(k)).length; return n > 1 && n <= Math.max(4, list.length / 5) }).slice(0, 4)
  if (best && linked.length) for (const c of all) if (linked.some((k) => pages.get(c.part).has(k))) c.score = Math.max(c.score, best.score * 0.6)
  const taken = new Set()
  let left = max
  const take = (c) => {
    if (!c || taken.has(c.at) || c.text.length + 24 > left) return
    taken.add(c.at)
    left -= c.text.length + 24
  }
  take(all[0])
  const whole = WHOLE.test(question), ranked = [...all].filter((c) => c.score > 0).sort((a, b) => b.score - a.score)
  if (!whole || ranked[0]?.score > 6) {
    // The best places come with what stands around them. A sentence often goes on, or needs its heading.
    const stop = whole ? left * 0.5 : 0
    for (const c of ranked) {
      if (left <= stop) break
      take(c)
      if (c.score > (ranked[0].score || 0) * 0.5) { take(all[c.at + 1]); take(all[c.at - 1]) }
    }
  }
  // Otherwise the space goes evenly over the whole document: the start of every part first.
  const byPart = new Map()
  for (const c of all) byPart.set(c.part, [...(byPart.get(c.part) || []), c])
  if (whole || !ranked.length) {
    const rows = [...byPart.values()]
    for (let depth = 0; depth < 60 && left > 200; depth++) {
      const layer = rows.map((r) => r[depth]).filter(Boolean)
      if (!layer.length) break
      // When not even one passage of each part fits, every second, third or fourth part is taken.
      const step = Math.max(1, Math.ceil(layer.reduce((n, c) => n + c.text.length + 24, 0) / Math.max(1, left)))
      layer.filter((_, i) => i % step === 0).forEach(take)
    }
  }
  const rows = all.filter((c) => taken.has(c.at))
  return { text: show(rows), full: false, parts: list.length, shown: new Set(rows.map((c) => c.part)).size, share: rows.reduce((n, c) => n + c.text.length, 0) / size }
}
// How much of the context a document may take, in characters.
function room(question, tokens, small) {
  const big = Math.floor(tokens * 0.42 * 3.4)
  return WHOLE.test(question) || EVERY.test(question) ? big : Math.min(big, small)
}
module.exports = { wordsOf: words, pick, room, WHOLE, EVERY, keysOf }
