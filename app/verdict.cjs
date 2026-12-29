'use strict'
// A small model can read "this is open" and still write "attack" into the file, or say one thing in the chat and save
// another. So the app reads what each text concludes and puts it next to what the records support.
const { tell } = require('./weigh.cjs')
const READ = `Somebody asked whether an event is a real problem. Read what the text, an answer or the fields of a file, concludes about that. A field that names the verdict decides. Judge only what the text says, not whether it is right.
real: it says that this is a real problem, for example an attack, fraud, theft or misuse.
ordinary: it says that this is harmless, allowed, a false alarm or has an ordinary reason.
open: it says that this cannot be settled, is unclear or needs an answer from somebody first.
none: it draws no such conclusion.`
const SAME = { problem: 'real', explained: 'ordinary', open: 'open' }
const SAYS = { real: 'a real problem', ordinary: 'no real problem', open: 'open' }

// In a file with fields the conclusion is a short value. The proof next to it speaks of the event and only misleads.
function short(name, text) {
  if (!/\.json$/i.test(name)) return text
  try {
    const all = Object.entries(JSON.parse(text)).filter(([, v]) => typeof v === 'boolean' || (typeof v === 'string' && v.length <= 60))
    return all.length ? all.map(([k, v]) => `${k}: ${v}`).join('\n') : text
  } catch { return text }
}
// What do the answer and the files conclude? Files: [name, content].
async function read({ engine, weighed, said, files, signal }) {
  const texts = [['the answer', said], ...files.map(([f, t]) => [f, short(f, t || '')])].filter(([, t]) => t?.trim()).slice(0, 4).map(([name, t], i) => ({ id: 'T' + (i + 1), name, text: t.length > 5000 ? t.slice(0, 3500) + '\n…\n' + t.slice(-1500) : t }))
  if (!texts.length || !weighed) return
  // Each text alone. Next to a long answer about an attack, even "verdict: harmless" is misread.
  const got = {}, wanted = SAME[weighed.result]
  for (const t of texts) {
    const reply = await engine.json('/v1/chat/completions', {
      stream: false, temperature: 0, max_tokens: 60, cache_prompt: true,
      messages: [{ role: 'system', content: READ }, { role: 'user', content: `<text>\n${t.text}\n</text>` }],
      response_format: { type: 'json_schema', json_schema: { name: 'concludes', strict: true, schema: { type: 'object', additionalProperties: false, required: ['concludes'], properties: { concludes: { type: 'string', enum: ['real', 'ordinary', 'open', 'none'] } } } } },
      chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
    }, signal)
    got[t.id] = JSON.parse(reply.choices[0].message.content).concludes
  }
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
Correct the file with one tool call, so that it holds the conclusion that the records support, with the words that the request wants for it, and with the lines that show it. Keep everything else that is right. Only if a line in the records that is named here proves the other conclusion, and it is neither the event itself nor words that somebody wrote into a field, reply only: OK`
}
// What the person has to know when it still does not fit.
function note(found, weighed) {
  if (!found?.wanted) return ''
  const file = found.files.find((f) => found.chat && f.says !== found.chat), reason = (weighed.result === 'problem' ? weighed.problems : weighed.result === 'open' ? weighed.missing : weighed.reasons)[0]?.text.split('\n')[0].slice(0, 220)
  const own = `The app weighed the records itself and came to: ${SAYS[found.wanted]}${reason ? ` (${reason})` : ''}.`
  if (file) return `\n\n> **Checked by the app:** This answer says ${SAYS[found.chat]}, but ${file.name} says ${SAYS[file.says]}. ${own}`
  return found.all.some((t) => t.says !== found.wanted) ? `\n\n> **Checked by the app:** ${own} Look at this yourself before you act on it.` : ''
}
// "Confirmed, refuted or open?" and the answer is "Refuted, the logs do not mention it". Where nothing was written down,
// nothing is proven either way.
const OPEN = '(?:unproven|open|unconfirmed|inconclusive|not proven|unverified|unknown)', AGAINST = '(?:refuted|disproven|ruled out)'
const offers = (ask) => new RegExp(`\\b${AGAINST}\\b[^?]*\\b${OPEN}\\b|\\b${OPEN}\\b[^?]*\\b${AGAINST}\\b`, 'i').test(ask)
const RULED = new RegExp(`(?<!\\b(?:not|nor|neither|cannot|can['’]t|never|or)\\s(?:[\\w'’]+\\s){0,3})\\b${AGAINST}\\b`, 'i')
const NOTHING = /\bnot (?:mentioned|found|present|listed|recorded|seen|logged)\b|\bno (?:\w+ ){0,3}(?:entr(?:y|ies)|records?|mentions?|evidence|traces?|signs?|lines?|events?|logs?)\b|\bnever (?:appears?|mentioned)\b|\b(?:do(?:es)? not|did not|doesn['’]t) (?:appear|show|mention|contain)\b|\bnowhere\b|\babsent\b/i
const OTHERWISE = /\b(?:denied|blocked|refused|rejected|offline|shut down|switched off|decommissioned)\b/i
// "Refuted: the owner approved it (approvals.csv:1)" names a record that shows the opposite. A sentence with a "no" in it, such as "auth.log shows
// that he did not log in", or one that only says what was searched, names none.
const SOURCE = /\b[\w-]+\.(?:csv|tsv|jsonl?|log|txt|xml|ya?ml|evtx|md|xlsx|pdf|docx|eml|msg|db|sqlite)\b(?::\d+|[^.!?\n]{0,40}\b(?:records (?:that|the|an?)|shows|states|says|proves|confirms|documents)\b)/i
const DENIES = /\b(?:no|not|never|nothing|none|nobody|neither|nor|without|any|zero|(?<![.\d])0(?![.:]?\d)|only|absent|missing|lacks?|search(?:ed)?|checked|reviewed|examined)\b|n['’]t\b/i
const sentences = (said) => said.split(/(?<=[.!?])\s+|\n+/), record = (said) => sentences(said).some((s) => SOURCE.test(s) && !DENIES.test(s))
// "HR-DB-09 is not mentioned" stays open when that is what was asked about, whatever a record shows of another host.
const missed = (ask, said) => { const names = ask.match(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{4,}/gi) || []; return sentences(said).some((s) => NOTHING.test(s) && names.some((n) => s.includes(n))) }
const CHOICE = 'Refuted needs a record that shows the opposite. If the records hold nothing about it, the answer is open (unproven): say so, name what was searched, and say which record could settle it.'
const absent = (ask, said) => offers(ask) && RULED.test(said) && NOTHING.test(said) && !OTHERWISE.test(said) && (missed(ask, said) || !record(said))
module.exports = { read, question, note, offers, absent, CHOICE }
