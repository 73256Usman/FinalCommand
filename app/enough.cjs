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
function enough(messages, calls, said) {
  if (!calls?.length || !said?.trim() || !calls.every((c) => CHANGE.has(c?.function?.name))) return false
  const found = checked(messages)
  return !!found && /No errors while loading/.test(found) && !FAULT.test(found.replace(/Nothing is wider than[^\n]*/i, '')) && DONE.test(said) && !ONWARD.test(said)
}
// The request wants something started or shown, and nothing made or changed.
const SHOW = /\b(?:start|run|launch|open|show|view|see|display|serve|host|preview|bring up)\b/i
const MAKE = /\b(?:mak(?:e|ing)|buil[dt]|creat\w*|writ\w*|add\w*|fix\w*|chang\w*|edit\w*|updat\w*|improv\w*|design\w*|implement\w*|finish\w*|repair\w*|correct\w*|check\w*|test\w*|review\w*|audit\w*|generat\w*|develop\w*|cod(?:e|ing)|put|remov\w*|delet\w*|replac\w*|rename\w*|debug\w*|solv\w*|convert\w*|turn .{1,40} into|set ?up|bugs?|errors?|faults?|wrong|broken|phones?|mobile|better|nicer|work(?:s|ing)?)\b/i
const onlyShow = (want) => { const s = String(want || '').replace(/[\w-]+(?:[\\/.][\w-]+)+|[\w-]*_[\w-]*/g, ' '); return SHOW.test(s) && !MAKE.test(s) }
module.exports = { enough, onlyShow }
