'use strict'
// A chat's name from its first message, without asking the model: what it is about, not just its first five words.
const greeting = /^(?:hi|hey|hello|yo|good (?:morning|afternoon|evening)|ok(?:ay)?|so|well|also|and|um|btw|by the way)(?: (?:there|all|everyone))?\b[\s,.!:-]*/i
const asking =
  /^(?:please|pls|plz|kindly|(?:can|could|would|will) (?:you|u)(?: please| pls)?|i(?:'d| would) like (?:you|u)? ?to|i (?:want|need) (?:you|u) to|i(?:'m| am) (?:trying|going) to|i (?:want|need) to|help me(?: to)?|let(?:'s| us)|go ahead and|just)\b[\s,:-]*/i
// "In the folder x are the week files. Make a table of ..." The place comes first, the job after it.
const setting = /^(?:in|inside|under|from) (?:the |my |this )?(?:[\w.-]+ )?(?:folder|directory|project|workspace|file)\b(?:[^.!?\n]|\.(?=\S))*?(?:\b(?:are|is|there|you(?:'ll| will)? find|contains?|holds?|has|have)\b(?:[^.!?\n]|\.(?=\S))*[.!?]\s+|,\s*)/i
// Someone tells first how things are and then says what to do. The name comes from what to do.
const verbs = 'add|analy[sz]e|audit|build|calculate|change|check|clean|combine|compare|convert|copy|count|create|delete|design|draft|draw|edit|explain|export|extract|fill|find|fix|format|get|give|go through|group|import|install|list|look|make|match|merge|move|open|organi[sz]e|plan|plot|prepare|read|reconcile|remove|rename|repair|replace|research|review|rewrite|run|search|show|solve|sort|split|sum|summari[sz]e|tell me|test|track|translate|turn|update|verify|work out|write'
const telling = /^(?:there|here|this|these|those|that|it|i(?:'ve|'m| have| am| got| had)?|we(?:'ve|'re)?|you|my|our|in|inside|under|from|the|a|an|on|attached|every|all|some)\b/i
const order = new RegExp(String.raw`(?:^|[.!?,;]\s+(?:(?:so|and|then|now|please|pls)\s+)*)(?=(?:${verbs})\b)|\b(?:(?:can|could|would|will) (?:you|u)(?: please| pls)?|please|pls|i (?:want|need) (?:(?:you|u) )?to|help me(?: to)?)\s+`, 'i')
const SHORT = /(?:^|[\s(])(?:vs|e\.g|i\.e|dr|mr|mrs|ms|prof|st|approx|inc|ltd|fig)$|(?:^|[\s(.])\p{L}$/iu
const small = new Set('a an the of to in on at for from with and or by as is are was my our your that this which into about if when than then it its be'.split(' '))

function nameOf(text, most = 44) {
  let t = String(text || '')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/gm, '')
    .replace(/(^|[\s(-])(\*\*?)(?=[^\s*])([^*\n]*[^\s*])\2(?!\*)/g, '$1$3')
    // "12 * 12" is a sum and no Markdown.
    .replace(/(?<=[\d)%])(\s?)(\*\*?)(?=\1[\d(])/g, (_, gap, star) => gap + (star[1] ? '^' : '×'))
    .replace(/[*_`"“”]+/g, '')
    // A model page is named by the model, any other link by its site.
    .replace(/https?:\/\/(?:www\.)?(?:huggingface\.co|hf\.co|modelscope\.cn\/models|ollama\.com\/library)\/(?:[^\s/?#]+\/)?([^\s/?#:]+)\S*/g, (_, m) => m.replace(/[-_.]?gguf$/i, '').replace(/[-_]+/g, ' '))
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
  let about = ''
  if (telling.test(t)) {
    const at = order.exec(t.slice(0, 600)),
      rest = at && t.slice(at.index + at[0].length)
    // "Add them up" says little without what they are.
    if (rest && /^\S+(?: \S+){0,2} (?:them|it|this|these|those)\b|^\S+ (?:them|it|this|these|those)\b/i.test(rest))
      about = (/([\w-]+\.[a-z]\w{1,4})\b/i.exec(t.slice(0, at.index)) || /\b(?:(?:folder|called|named) (?!called\b|with\b|that\b|are\b|is\b|on\b|in\b)([\w-]{3,24})|in (?!the\b|my\b|this\b)(?=[\w-]+ (?:are|is|you)\b)([\w-]{3,24}))\b/i.exec(t.slice(0, at.index)))?.slice(1).find(Boolean) || ''
    if (rest?.length > 12 || (rest && about)) t = rest.replace(/^(?:know|find out|see|understand)\s+(?=wh|how|if)/i, '')
  }
  // What the chat is about says more than what comes on top of it.
  t = t.replace(/^(.{16,}?),? (?:and|then) (?:then )?(?:tell|show|give|let) (?:me|us)\b.*$/is, '$1')
  if (!/[\p{L}\p{N}]{2}/u.test(t)) t = whole
  // Only the first sentence, unless it says almost nothing: then the one behind it belongs to the name.
  // The dot of "vs.", "e.g.", "Dr." and "U.S." ends none.
  for (const m of t.matchAll(/[.!?;](?=\s|$)|\s[-–—]\s|:\s/g)) {
    if (m.index <= 14 || (m[0] === '.' && SHORT.test(t.slice(Math.max(0, m.index - 8), m.index)))) continue
    t = t.slice(0, m.index)
    break
  }
  if (about) most -= about.length + 3
  if (t.length > most) {
    const words = []
    for (const w of t.split(' ')) {
      if ([...words, w].join(' ').length > most) break
      words.push(w)
    }
    while (words.length > 2 && small.has(words.at(-1).toLowerCase().replace(/[,;]$/, ''))) words.pop()
    t = words.length ? words.join(' ') : [...t].slice(0, most).join('')
  }
  t = t.replace(/[\s,;:.!?-]+$/, '') + (about ? ' · ' + about : '')
  // "what's" and "it's" are plain words too.
  return t.replace(/^\p{Ll}(?=[\p{Ll}'’]*(?:\s|$))/u, (c) => c.toUpperCase())
}
module.exports = { nameOf }
