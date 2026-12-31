'use strict'
// A small model sometimes says that the work is done and changes a finished, checked page in the same breath.
// Nobody asked for that change, it often breaks something, and in Ask mode it costs another question.
// When the last step was a check without a fault, the reply ends the job and the extra change is left out.
const CHANGE = new Set(['edit', 'write', 'multi_edit', 'apply_patch'])
const DONE = /\b(?:done|finished|completed?|created|built|made|set up)\b|\bis (?:now |up and )?(?:running|ready|live|open|working)\b|✅/i
const ONWARD = /\b(?:now i|let me|i'?ll|i will|i'?m going to|i still|next,? i|next step|not yet|but |however|although|except|fix(?:ing)?|issue|problem|missing|does ?n[o']t|did ?n[o']t|improv\w*|also add|one more)\b|[:…]\s*$/i
const FAULT = /fails with|error while loading|does not (?:exist|load)|leads to .* not on the page|nothing visible happened|lies over it|wider than|could not be measured|twice|no viewport|program itself says/i
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
// What a check of the page found, or nothing when the last step was something else.
function checked(messages) {
  const at = messages.findLastIndex((m) => m.role === 'tool')
  if (at < 0 || messages.slice(at + 1).some((m) => m.role === 'assistant')) return ''
  const said = text(messages[at]), from = said.indexOf('What the check found:')
  return from < 0 ? '' : said.slice(from)
}
// "How many bones does an adult human have?" was answered, and then the model saved the number as a note and told that as its last word. Seen on a real PC.
// A note is for what the person says about themselves or their work, and for what was found. So behind an answer that the model gave out of its own head to a
// question about the world, saving is left out. "Can you remember" and "where did I put" are no such questions.
const WORLD = /^\W*(?:(?:and|so|ok(?:ay)?|hey|hi|please|now|then)\W+)*(?:what|who|whose|whom|when|where|why|which|how|is|are|was|were|do|does|did|can|could|has|have|had|will|would|should|was|wer|wem|wen|wann|wo|woher|wohin|warum|wieso|weshalb|wie|welche[rsmn]?|ist|sind|war|waren|hat|haben|gibt|kann)\b/i
const KEEP = /(?<!\p{L})(?:i|me|my|mine|myself|we|our|ours|ourselves|ich|mir|mich|mein\p{L}*|wir|uns|unser\p{L}*)(?!\p{L})|\b(?:remember|remind|memor|sav(?:e|ing)|stor(?:e|ing)|not(?:e|ing)|keep|learn|forget|recall|write|writing|log|record|merk|notier|speicher|behalt|erinner)/iu
function noted(messages, calls, said) {
  if (!calls.every((c) => c?.function?.name === 'memory_save') || !/[.!?\u2026]["'*_)\u201d]*\s*$/.test(said)) return false
  const at = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (at < 0 || messages.slice(at).some((m) => m.role === 'tool')) return false
  const ask = require('./places.cjs').typed(text(messages[at])).replace(/<system-reminder>[^]*?(?:<\/system-reminder>|$)/g, '')
  // "The tallest building in the US" is no "us".
  return WORLD.test(ask) && !KEEP.test(ask) && !/\bus\b/.test(ask)
}
function enough(messages, calls, said) {
  if (!calls?.length || !said?.trim()) return false
  if (noted(messages, calls, said)) return true
  if (!calls.every((c) => CHANGE.has(c?.function?.name))) return false
  const found = checked(messages)
  return !!found && /No errors while loading/.test(found) && !FAULT.test(found.replace(/Nothing is wider than[^\n]*/i, '')) && DONE.test(said) && !ONWARD.test(said)
}
// The request wants something started or shown, and nothing made or changed.
const SHOW = /\b(?:start|run|launch|open|show|view|see|display|serve|host|preview|bring up)\b/i
const MAKE = /\b(?:mak(?:e|ing)|buil[dt]|creat\w*|writ\w*|add\w*|fix\w*|chang\w*|edit\w*|updat\w*|improv\w*|design\w*|implement\w*|finish\w*|repair\w*|correct\w*|check\w*|test\w*|review\w*|audit\w*|generat\w*|develop\w*|cod(?:e|ing)|put|remov\w*|delet\w*|replac\w*|rename\w*|debug\w*|solv\w*|convert\w*|turn .{1,40} into|set ?up|bugs?|errors?|faults?|wrong|broken|phones?|mobile|better|nicer|work(?:s|ing)?)\b/i
const onlyShow = (want) => { const s = String(want || '').replace(/[\w-]+(?:[\\/.][\w-]+)+|[\w-]*_[\w-]*/g, ' '); return SHOW.test(s) && !MAKE.test(s) }
module.exports = { enough, onlyShow }
