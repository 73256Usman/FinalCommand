'use strict'
// Behind a search the app tells the model which name no result shows, and what follows from that. A small model sometimes copies this
// advice into its answer, where it makes no sense to a person (issue 291). So a copied sentence is left out before it is shown.
// Only the sentences below are meant, only while such a note stands in this request, and never where the person or a page wrote them.
const START = 'Compared with the question:'
const ADVICE = [
  'This note is for you alone, so never repeat or mention it in the answer.',
  'If that is part of the name of what was asked about, these results are about something else.',
  'Then say that nothing was found about it, and do not answer about the similar thing as if it were the same.',
  'If it belongs to a later step of the question, search for it next.',
]
const compared = (names) => `\n\n[${START} "${names.join('", "')}" appears in none of these results. ${ADVICE.join(' ')}]`
const NOTE = /\[Compared with the question: "([^\]\n]*?)" appears in none of these results\.[^\]]*\]/g
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : '')
const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
const WHOLE = words(ADVICE.join(' '))
// A copy often leaves out words or makes one sentence of two. So nearly all of its words have to stand in the advice, in the same order.
// What is said in other words is the model's own sentence and stays.
function taken(list) {
  let row = Array(WHOLE.length + 1).fill(0)
  for (const x of list) { const next = [0]; for (let j = 1; j <= WHOLE.length; j++) next[j] = x === WHOLE[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]); row = next }
  return list.length >= 10 && row[WHOLE.length] >= 0.9 * list.length
}
const HEAD = new RegExp(`^\\W*${START} .* appears? in none of these results\\W*$`, 'i')
const copied = (s) => HEAD.test(s.trim()) || taken(words(s))
// Could this beginning still become one of those sentences? Everything else is shown at once.
const OPEN = [...ADVICE, START].map((s) => words(s).slice(0, 2).join(' '))
const maybe = (s) => {
  const w = words(s), two = w.slice(0, 2).join(' '), ended = /[^\p{L}\p{N}]$/u.test(s)
  return OPEN.some((o) => (w.length > 2 || (w.length === 2 && ended) ? o === two : o.startsWith(two + (w.length === 1 && ended ? ' ' : ''))))
}

function cleaner(names, elsewhere = () => '') {
  let held = '', line = '', code = false, shown = false, left = false, others
  const show = (s) => {
    for (const part of s.split(/(?<=\n)/)) { line += part; if (part.endsWith('\n')) { if (/^\s*(?:```|~~~)/.test(line)) code = !code; line = '' } }
    if (/[\p{L}\p{N}]/u.test(s)) shown = true
    return s
  }
  const quoted = () => code || /^\s*(?:```|~~~|>)/.test(line + held)
  const theirs = (s) => (others ??= ' ' + words(elsewhere()).join(' ') + ' ').includes(' ' + words(s).join(' ') + ' ')
  // "open" says that the beginning of this sentence was shown already.
  let open = false
  const run = (all) => {
    let out = ''
    while (held) {
      const at = /\n|[.!?][\]*_)"'”]*(?=\s)/.exec(held)
      if (!at && !all) {
        if (!open && !quoted() && maybe(held)) return out
        // A point can be the end of the sentence. The next piece shows it.
        const to = held.search(/[.!?][\]*_)"'”]*$/), now = to < 0 ? held : held.slice(0, to)
        if (now) { out += show(now); held = held.slice(now.length); open = true }
        return out
      }
      const end = at ? at.index + at[0].length : held.length, s = held.slice(0, end)
      const gap = at && at[0] !== '\n' ? /^[ \t]*/.exec(held.slice(end))[0].length : 0
      if (!open && !quoted() && copied(s) && !theirs(s)) left = true
      else out += show(held.slice(0, end + gap))
      held = held.slice(end + gap)
      open = false
    }
    return out
  }
  return {
    push: (s) => ((held += s), run(false)),
    end: (reason) => {
      let out = run(true)
      // Nothing but the note came. The person still gets an answer.
      if (reason === 'stop' && left && !shown) out += show(`I found nothing about "${names}".`)
      return out
    },
  }
}
function guard(stream, messages) {
  const notes = (messages || []).filter((m) => m?.role === 'tool').flatMap((m) => [...text(m).matchAll(NOTE)])
  if (!notes.length) return stream
  const elsewhere = () => messages.filter((m) => m?.role === 'user' || m?.role === 'tool').map((m) => text(m).replace(NOTE, ' ')).join('\n')
  return require('./dashes.cjs').rewrite(stream, cleaner(notes.at(-1)[1], elsewhere))
}
module.exports = { compared, guard }
