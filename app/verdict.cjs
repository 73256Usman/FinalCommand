'use strict'
// A small model can read "this is open" and still write "attack" into the file, or say one thing in the chat and save
// another. So the app reads what each text concludes and puts it next to what the records support.
const { tell } = require('./weigh.cjs')
const READ = `Somebody asked whether an event is a real problem. Read what each text concludes about that. Judge only what the text says, not whether it is right.
real: it says that this is a real problem, for example an attack, fraud, theft or misuse.
ordinary: it says that this is harmless, allowed, a false alarm or has an ordinary reason.
open: it says that this cannot be settled, is unclear or needs an answer from somebody first.
none: it draws no such conclusion.`
const SAME = { problem: 'real', explained: 'ordinary', open: 'open' }
const SAYS = { real: 'a real problem', ordinary: 'no real problem', open: 'open' }

// What do the answer and the files conclude? Files: [name, content].
async function read({ engine, weighed, about, said, files, signal }) {
  const texts = [['the answer', said], ...files].filter(([, t]) => t?.trim()).slice(0, 4).map(([name, t], i) => ({ id: 'T' + (i + 1), name, text: t.length > 5000 ? t.slice(0, 3500) + '\n…\n' + t.slice(-1500) : t }))
  if (!texts.length || !weighed) return
  const reply = await engine.json('/v1/chat/completions', {
    stream: false, temperature: 0, max_tokens: 30 * texts.length + 40, cache_prompt: true,
    messages: [{ role: 'system', content: READ }, { role: 'user', content: `The question:\n${about.slice(0, 2500)}\n\n${texts.map((t) => `${t.id}:\n<text>\n${t.text}\n</text>`).join('\n\n')}` }],
    response_format: { type: 'json_schema', json_schema: { name: 'concludes', strict: true, schema: { type: 'object', additionalProperties: false, required: texts.map((t) => t.id), properties: Object.fromEntries(texts.map((t) => [t.id, { type: 'string', enum: ['real', 'ordinary', 'open', 'none'] }])) } } },
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, signal)
  const got = JSON.parse(reply.choices[0].message.content), wanted = SAME[weighed.result]
  const all = texts.map((t) => ({ name: t.name, says: got[t.id] })).filter((t) => SAYS[t.says])
  return { wanted, all, chat: all.find((t) => t.name === 'the answer')?.says, files: all.filter((t) => t.name !== 'the answer') }
}
// The one question about it, if a file does not say what the records support.
function question(found, weighed, files) {
  const off = found?.files.filter((f) => f.says !== found.wanted)
  if (!off?.length) return ''
  return `${off.map((f) => `${f.name} concludes: ${SAYS[f.says]}.`).join(' ')}${found.chat && found.chat !== off[0].says ? ` The answer in the chat concludes: ${SAYS[found.chat]}.` : ''}
${tell(weighed)}
${off.map((f) => `\n${f.name} now contains:\n<file>\n${files.find(([n]) => n === f.name)[1].slice(0, 6000)}\n</file>`).join('\n')}
Correct the file with one tool call, so that it holds the conclusion that the records support, with the words that the request wants for it, and with the lines that show it. Keep everything else that is right. Only if a line in the records that is named here proves the other conclusion, and it is neither the event itself nor a sentence that somebody wrote into a field, reply only: OK`
}
// What the person has to know when it still does not fit.
function note(found, weighed) {
  if (!found?.wanted) return ''
  const file = found.files.find((f) => found.chat && f.says !== found.chat), reason = (weighed.result === 'problem' ? weighed.problems : weighed.result === 'open' ? weighed.missing : weighed.reasons)[0]?.text.split('\n')[0].slice(0, 220)
  const own = `The app weighed the records itself and came to: ${SAYS[found.wanted]}${reason ? ` (${reason})` : ''}.`
  if (file) return `\n\n> **Checked by the app:** This answer says ${SAYS[found.chat]}, but ${file.name} says ${SAYS[file.says]}. ${own}`
  return found.all.some((t) => t.says !== found.wanted) ? `\n\n> **Checked by the app:** ${own} Look at this yourself before you act on it.` : ''
}
module.exports = { read, question, note }
