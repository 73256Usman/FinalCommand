'use strict'
// A chat's name from its first message, without asking the model: what it is about, not just its first five words.
const greeting = /^(?:hi|hey|hello|yo|good (?:morning|afternoon|evening)|ok(?:ay)?|so|well|also|and|um|btw|by the way)(?: (?:there|all|everyone))?\b[\s,.!:-]*/i
const asking =
  /^(?:please|pls|plz|kindly|(?:can|could|would|will) (?:you|u)(?: please| pls)?|i(?:'d| would) like (?:you|u)? ?to|i (?:want|need) (?:you|u) to|i(?:'m| am) (?:trying|going) to|i (?:want|need) to|help me(?: to)?|let(?:'s| us)|go ahead and|just)\b[\s,:-]*/i
// "In the folder x are the week files. Make a table of ..." The place comes first, the job after it.
const setting = /^(?:in|inside|under|from) (?:the |my |this )?(?:[\w.-]+ )?(?:folder|directory|project|workspace|file)\b(?:[^.!?\n]|\.(?=\S))*?(?:\b(?:are|is|there|you(?:'ll| will)? find|contains?|holds?|has|have)\b(?:[^.!?\n]|\.(?=\S))*[.!?]\s+|,\s*)/i
const small = new Set('a an the of to in on at for from with and or by as is are was my our your that this which into about if when than then it its be'.split(' '))

function nameOf(text, most = 44) {
  let t = String(text || '')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/gm, '')
    .replace(/[*_`"“”]+/g, '')
    .replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, '$1')
    // A long path is named by its last part.
    .replace(/[A-Za-z]:[\\/](?:[^\n\\/:*?"<>|]+[\\/])*([^\s\\/:*?"<>|]+)[\\/]?/g, '$1')
    .replace(/([^\s.!?:;,])[ \t]*\n+/g, '$1. ')
    .replace(/\s+/g, ' ')
    .trim()
  const whole = t
  for (let i = 0, last = ''; i < 6 && t !== last; i++) {
    last = t
    t = t.replace(greeting, '').replace(asking, '').replace(setting, '')
  }
  if (!/[\p{L}\p{N}]{2}/u.test(t)) t = whole
  // Only the first sentence, unless it says almost nothing.
  const end = t.search(/[.!?;](?=\s|$)|\s[-–—]\s|:\s/)
  if (end > 14) t = t.slice(0, end)
  if (t.length > most) {
    const words = []
    for (const w of t.split(' ')) {
      if ([...words, w].join(' ').length > most) break
      words.push(w)
    }
    while (words.length > 2 && small.has(words.at(-1).toLowerCase().replace(/[,;]$/, ''))) words.pop()
    t = words.length ? words.join(' ') : [...t].slice(0, most).join('')
  }
  t = t.replace(/[\s,;:.!-]+$/, '')
  return t.replace(/^\p{Ll}(?=\p{Ll}*(?:\s|$))/u, (c) => c.toUpperCase())
}
module.exports = { nameOf }
