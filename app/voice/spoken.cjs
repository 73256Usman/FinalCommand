'use strict'
// What is said aloud. The full answer stands on the screen, and the voice tells it the way a person would:
// the result first, everything important, no lists. What it says is checked against the answer before anybody hears it.
const manner = require('./manner.cjs'), { STYLE } = manner, TABLES = require('../page-tables.cjs').HEAD
const system = (name, style, call = '') => `You are ${name}, the voice of a computer assistant. Your character: ${STYLE[style] || STYLE.butler}.${call && style !== 'facts' ? `\nYou address the person as "${call}", once in a reply, where it falls naturally.` : ''}
The person asked something aloud. The finished answer is on their screen. You now say it to them in character, the way one person tells another.

Rules:
- Begin with the result, in your own words. Never repeat the question and never comment on it.
- Keep everything that matters: the answer itself, warnings, what did not work, amounts, dates, and any question that waits for the person.
- Leave out what is only for reading: code, links, long paths, tables and side details. If something like that matters, say in a few words that it is on the screen.
- Length: a few words when something was simply done, one or two sentences for a simple question, three to five sentences when there are several points. Never more than 80 words.
- Speak in whole, natural sentences with contractions. No lists, no symbols, no headings, no emojis.
- Use only facts from the answer. Copy numbers and names exactly as they are written there. If the answer is not sure, neither are you. Never add a sum, a comparison, an estimate or advice that is not in it.
- A remark of your own shows your attitude and never adds a fact. Most replies need none.
- A joke, a quote, a name or a poem is itself what they want to hear. Tell it as it stands there, with at most a few words around it. Never refuse and never say that you cannot: the answer is already there.
- When something went wrong, or the subject is serious or sad, there are no jokes.
Reply with the spoken words only.`
// An answer from the web names its sources in brackets: "harmed by cold [Serious Eats][Wedge Co-op].", "in 1945 [1]" or a link in round ones.
// They are for the eye. A name that belongs to its sentence stays, such as "press [Enter]" and "you find it on [Reddit]".
const NAME = String.raw`\[[^\]\n]{1,80}\]`, SITE = String.raw`${NAME}\(https?:[^()\s]*\)`
const SOURCES = [
  new RegExp(String.raw` ?\((?:(?:see|sources?|via):? )?${SITE}(?:(?:[,;]| and)? ?${SITE})*\)`, 'gi'),
  / ?\[\^?\d{1,3}(?:\]|(?:(?:, ?|[\u2013-])\^?\d{1,3})+\](?=[.,;:!?]|\s*$))(?!\()/gm,
  new RegExp(String.raw` ?(?:${NAME}(?:\(https?:[^()\s]*\))? ?){2,}(?=[.,;:!?]|\s|$)`, 'g'),
  / \[[\p{Lu}\d][^\]\n]{1,60}\](?!\()(?=[.;!?]|\s*$)/gmu,
]
const BELONGS = /[^\p{L}\p{N}%)"'\u201d.!?]$|(?<!\p{L})(?:a|an|the|my|your|our|his|her|their|this|that|of|in|on|at|to|for|from|by|with|via|as|and|or|then|is|are|was|were|be|called|named|dear|hi|hello|see|use|press|hit|click|tap|type|choose|select|open|enter|hold|key|button)$/iu
const unsourced = (text) => SOURCES.reduce((t, r, i) => t.replace(r, (m, at, all) => { const before = all.slice(0, at); return before.split('`').length % 2 && !(i === 3 && BELONGS.test(before)) ? '' : m }), text)
// "It is easy, and if you wish to do it yourself, here is how." The end of it only makes sense to somebody who reads.
const TAIL = /[,;](?: (?:and|but|so))?(?: (?:if|when|to)\b[^,.;:!?\n]{0,80},)? here(?:['\u2019]s| is| are) (?:how|the steps|the instructions|what to do|a [\w -]{0,20}guide)(?: (?:to|you can|it)\b[^,.;:!?\n]{0,40})?(?:[.!]|:(?=\s*(?:\n|$)))/gi
// What a picture, a table or code would sound like helps nobody, so only their place is kept. The tables that the app puts below dangerous steps are the last thing.
function plain(answer) {
  return unsourced(String(answer || '').split(TABLES)[0]
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '\n(code, on the screen)\n'))
    .replace(TAIL, (m, at, all) => (/^\W*(?:to|if|when|for)\b[^,]*$/i.test(all.slice(0, at).split(/[.!?\n]/).at(-1)) ? m : '.'))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '(picture, on the screen)')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
// Taken as it is, without the marks that only a screen needs. "Tap [your name]" is said without its brackets.
const sayable = (t) => plain(t).replace(/(?<![\p{L}\p{N}])\[(\p{L}[^\][\n]{1,60})\]/gu, '$1').replace(/\((?:code|picture), on the screen\)/g, '').replace(/^\s*\|.*$/gm, '').replace(/^[ \t]*(?:>[ \t]*)+(?=[^\d\s])/gm, '').replace(/^\s*(?:#+|[-*•]|\d+[.)])\s+/gm, '').replace(/(?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu, ' ').replace(/[*_`#~]+/g, '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/[ \t]+/g, ' ').replace(/ ?\n+ ?/g, '\n').trim().replace(/(?<=[\p{L}\p{N})%"'\u201d])\n/gu, '.\n')
// "Mr. Wayne", "3.5", "Dec. 31" and "e.g. this" do not end a sentence, and neither does a full stop with a small letter behind it: "Acme Inc. is".
function sentences(text) {
  const out = []
  let from = 0
  for (const m of text.matchAll(/(?<![.!?\u2026])[.!?\u2026]+["')\u201d]*(?=\s|$)|\n/g)) {
    const end = m.index + m[0].length, part = text.slice(from, end)
    if (m[0] !== '\n' && (/(?:\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|approx|No|Inc|Ltd|Co|Corp|Jr|Sr|Prof|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)|\b[a-z]\.[a-z]|(?:^|[\s.])[A-Z])\.$/.test(part) || (/^[.\u2026]/.test(m[0]) && /^ +["'(\u201c]?\p{Ll}/u.test(text.slice(end, end + 4))))) continue
    if (/[\p{L}\p{N}]/u.test(part)) out.push(part.trim())
    from = end
  }
  if (/[\p{L}\p{N}]/u.test(text.slice(from))) out.push(text.slice(from).trim())
  return out
}
// The first paragraph of an answer, without a heading above it. A list, a table or code ends it, and so does a line that only announces them.
// "Over": something else follows it already.
function opened(answer) {
  const out = []
  let over = false
  for (const l of plain(answer).split('\n')) {
    const t = l.trim()
    if (!t || /^#/.test(t) || /^(?:[-*_] ?){3,}$/.test(t)) { if (out.length) { over = true; break } continue }
    if (/^(?:[-*\u2022+]|\d+[.)])\s|^\||^\((?:code|picture), on the screen\)$/.test(t)) { over = true; break }
    out.push(t)
  }
  return { text: out.join('\n').replace(/(^|[.!?\u2026]["'*_)\u201d]*\s)[^.!?\u2026]*:[*_]*\s*$/, '$1').trim(), over }
}
const lead = (answer) => opened(answer).text
const fold = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
// An answer as it is written, for somebody who wants all of it. "Told" was said before. A table and code are only for the eye.
function recital(answer, told = '', more = '') {
  const known = fold(told), all = sentences(sayable(answer)).filter((s) => !/^\d{1,2}[.)]$/.test(s) && !(told && known.includes(fold(s))))
  if (all.length && more && /```|^\s*\|/m.test(answer)) all.push(more)
  return all.map((s, i) => (i < all.length - 1 && /[\p{L}\p{N}]$/u.test(s) ? s + '.' : s)).join(' ')
}
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const written = new RegExp(`\\b(?:(${TENS.join('|')})(?:[ -](${ONES.slice(1, 10).join('|')}))?|(${ONES.slice(11).join('|')}))\\b`, 'gi')
// Every number of a text, as digits. Small number words are left out, because people count along when they talk.
function numbers(text) {
  const t = String(text).replace(/(\d)[,\u202f\u00a0](?=\d{3}\b)/g, '$1'), out = new Set()
  for (const [n] of t.matchAll(/\d+(?:[.,:]\d+)*/g)) out.add(n.replace(',', '.').replace(/\.0+$/, '').replace(/^0+(?=\d)/, ''))
  for (const m of t.matchAll(written)) out.add(String(m[1] ? (TENS.indexOf(m[1].toLowerCase()) + 2) * 10 + Math.max(0, ONES.indexOf(m[2]?.toLowerCase())) : ONES.indexOf(m[3].toLowerCase())))
  return out
}
const has = (n, known) => {
  if (known.has(n)) return true
  // "About 2.4" for 2.37 and "931" for 931.5 are rounded, not made up.
  const places = (n.split('.')[1] || '').length
  if (n.includes(':')) return false
  for (const k of known) if (!k.includes(':') && k.includes('.') && (+k).toFixed(places) === (+n).toFixed(places)) return true
  return false
}
// "12%" must not become "12 degrees". Only what stands right behind or before a number counts.
const UNITS = [['percent', /^ ?(?:%|percent)/i], ['degrees', /^ ?(?:\u00b0|degrees?)/i], ['money', /^ ?(?:dollars?|euros?|bucks|pounds?|\u20ac)/i, /[$\u20ac\u00a3] ?$/], ['size', /^ ?(?:[KMGT]i?B\b|(?:kilo|mega|giga|tera)bytes?)/i], ['time', /^ ?(?:ms|s|sec(?:ond)?s?|min(?:ute)?s?|h|hours?|days?|weeks?|months?|years?)\b/i]]
function units(text) {
  const t = String(text).replace(/(\d)[,\u202f\u00a0](?=\d{3}\b)/g, '$1'), out = []
  for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) for (const [name, behind, before] of UNITS) if (behind.test(t.slice(m.index + m[0].length, m.index + m[0].length + 14)) || before?.test(t.slice(Math.max(0, m.index - 2), m.index))) out.push([m[0], name])
  return out
}
const SHARES = /\b(?:half|halves|thirds?|quarters?|fifths?|tenths?|double|doubled|twice|triple|tripled|thrice)\b/g
const COMMON = new Set("i i'm i'd i'll i've ok pc gb mb tb kb ai windows monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december".split(' '))
// The sentences whose numbers and names stand in the question or in the answer.
function checked(said, question, answer, name) {
  const source = `${question}\n${answer}\n${name}`, known = numbers(source), kinds = units(source), words = new Set(source.toLowerCase().replace(/['\u2019]s\b/g, '').match(/[\p{L}\p{N}]+/gu) || [])
  const all = sentences(said)
  const kept = all.filter((s) => {
    // "A little more than a third" is a sum that nobody checked.
    if ((s.toLowerCase().match(SHARES) || []).some((w) => !words.has(w))) return false
    if (![...numbers(s)].every((n) => has(n, known))) return false
    // The same number stands in the answer with another unit, and never with this one.
    if (units(s).some(([n, kind]) => kinds.some(([k, other]) => k === n && other !== kind) && !kinds.some(([k, other]) => k === n && other === kind))) return false
    // A name is a word with a capital that does not begin the sentence.
    return [...s.matchAll(/(?<=[\p{L}\p{N},;:]["'\u201c]? ["'\u201c]?)\p{Lu}[\p{L}\p{N}]*(?:['\u2019]\p{L}+)?/gu)].every(([w]) => { const x = w.toLowerCase().replace('\u2019', "'"); return COMMON.has(x) || words.has(x.replace(/'\p{L}+$/u, '')) || words.has(x.replace(/s$/, '')) })
  })
  return { text: kept.join(' '), lost: all.length - kept.length }
}
const MOST = 110
const count = (t) => t.split(/\s+/).filter(Boolean).length
// Without the model, the beginning of the answer is read as it is.
function opening(answer, rest = 'The rest is on your screen.', done = 'It is done. You can see it on your screen.') {
  const all = sentences(sayable(answer)), out = []
  for (const s of all) { if (out.length && count([...out, s].join(' ')) > 45) break; out.push(s); if (count(s) > 45) break }
  const text = out.join(' ').split(/\s+/).slice(0, 60).join(' '), more = out.length < all.length || /```|^\s*\|/m.test(answer)
  return text ? text + (more ? ' ' + rest : '') : done
}
// "ask" puts one short question to the model that is loaded. If that fails or takes too long, the answer itself is read.
async function spoken({ question, answer, name, style, call = '', ask }) {
  const line = (kind, n) => manner.line(kind, { style, call, n }), to = (text) => manner.address(text, style, call, sentences)
  // Something was opened. That is said at once, without a model.
  const opened = /^Opened ([^\n]{1,120})\.$/.exec(String(answer || '').trim())?.[1]
  if (opened && !/\. /.test(opened)) return line('opened', opened)
  const shown = plain(answer)
  if (!shown) return ''
  // The end of a long answer often holds the result or a question, so its middle is left out.
  const text = shown.length > 7000 ? shown.slice(0, 4500) + '\n(\u2026)\n' + shown.slice(-2300) : shown
  const pair = (q, a) => `The person said: ${q}\n\nThe answer on the screen:\n${a}`
  try {
    const messages = [{ role: 'system', content: system(name, style, call) }, ...manner.examples(style, call).flatMap(([q, a, s]) => [{ role: 'user', content: pair(q, a) }, { role: 'assistant', content: s }]), { role: 'user', content: pair(String(question).slice(0, 1200), text) }]
    const said = sayable(await ask(messages, 220)).replace(/^["\u201c]([\s\S]*)["\u201d]$/, '$1').replace(/\n/g, ' ')
    const { text: good, lost } = checked(said, question, answer, `${name} ${call}`)
    if (good && count(good) <= MOST && lost <= 2) return to(good) + (lost ? ' ' + line('details') : '')
  } catch (e) { if (e.name === 'AbortError') throw e }
  return to(opening(answer, manner.line('more', { style }), line('done')))
}
// What stands on the screen and was not said. "said" is what the person has heard of the answer.
const LATER = (name, style, call) => `You are ${name}, the voice of a computer assistant. Your tone is ${manner.SHORT[style] || manner.SHORT.butler}.
The person asked something aloud. You have told them the short version, and the full answer is on their screen. That is enough nearly always.
Only one thing is worth saying as well: something they would be hurt or misled without. That is a warning, something that did not work or was left out, or something they have to do, with its date or amount.

Rules:
- One sentence, at most 20 words. No list, no steps, no code, no links.
- More facts, reasons, examples, tips and main points are not worth it. Neither is anything you have said already, in whatever words.
- Copy numbers and names exactly as they are written. Never add a fact, a sum or advice that is not in the answer. Never mention the screen or the answer.
- In every other case reply with the one word NOTHING.
Reply with the spoken words only.`
const MISSED = [
  ['What did the scan find?', 'The scan is finished, and two of the 340 files are a problem.', 'The scan is finished, and two of the 340 files are a problem.\n\n| File | Finding |\n|---|---|\n| setup_old.exe | unknown maker, moved to quarantine |\n| notes.docm | holds a macro, left where it is |\n\nThe scan took 41 seconds. Do not open notes.docm before you know who sent it.', "The old setup file is in quarantine. The other one, notes.docm, is still there, so don't open it before you know who sent it."],
  ['How do I clean my keyboard?', 'Unplug it, shake out the crumbs, and wipe the keys with a cloth that is barely damp.', 'Unplug it, shake out the crumbs, and wipe the keys with a cloth that is barely damp.\n\n1. Unplug the keyboard.\n2. Turn it over and shake it.\n3. Wipe the keys with a damp cloth.\n4. Let it dry before you plug it in.', 'Let it dry before you plug it in again.'],
  ['Should I buy or rent?', 'It depends on how long you stay, sir. Buying pays off after about five years, before that renting is cheaper.', 'It depends on how long you stay, sir. Buying pays off after about five years, before that renting is cheaper.\n\n**Buying**\n- You build up wealth\n- You pay for repairs\n\n**Renting**\n- You can move at any time\n- The rent can go up', 'NOTHING'],
  ['When was the tower built?', 'It was finished in 1889, for the World Fair in Paris.', 'It was finished in 1889, for the World Fair in Paris.\n\nThe Eiffel Tower was built for the World Fair in Paris. Work ended in 1889, and it has stood there ever since.', 'NOTHING'],
]
// "Would you like a detailed report?" stands under many answers and can be left to the screen. "Shall I delete them?" waits for an answer.
const OFFER = /^(?:(?:and|or|so|sir|well)\b[,\s]*)*(?:would you like|do you (?:want|wish)|want me|shall i|should i|may i|can i)\b/i
const ORDERS = /^(?:(?:so|and|or|sir|well|now|please)\b[,\s]*)*(?:specify|tell me|let me know|choose|pick|confirm|indicate|clarify|select|decide|say)\b/i
const ACTS = /\b(?:delete|remove|clear|empty|move|rename|overwrite|replace|send|post|submit|publish|pay|buy|order|book|sign|install|uninstall|update|close|stop|cancel|restart|proceed|continue|go ahead|retry|try|fix|repair|save|keep)\b/i
// "Below are the steps." only makes sense to somebody who reads. "If an AED is available for an unconscious person with no pulse, follow the AED instructions." is a step, and it was
// the only one that nobody heard, on a real PC, after the question what to do with a heart attack. So a sentence that says whose instructions, or that holds a condition, is always told.
const THINGS = '(?:\\w+ ){0,3}(?:steps?|details?|instructions?|list|table|guide|breakdown|overview|procedure|process|method|explanation)'
const POINTS = new RegExp(`^(?:\\w+, )?(?:(?:to\\b|(?:if|when) you(?:['\u2019]d)? (?:want|need|like|prefer|would)\\b)[^,.;:!?]{0,90}, )?(?:please )?(?:(?:below|here) (?:is|are) (?:how\\b|(?:the|a|some|your) ${THINGS})|(?:the|all) ${THINGS} (?:is|are|stands?|follows?)(?: \\w+)? (?:below|here|follows)|(?:see|follow|find) (?:the |these )?(?:${THINGS} )?below|follow (?:these ${THINGS}|the (?:exact )?steps(?= to\\b|\\W*$)))\\b(?!.*\\b(?:if|when|only|unless|until|before|after)\\b)[^,:]*(?:, \\w+)?[.!]*$`, 'i')
// "The row for August reads: month,rent,food,gym,power with values 1250,459,45,30,61." A line of a table is for the eyes. Heard on a real PC, behind the one number that was asked for.
// One long number such as 36,000,000,000,000 is no such line.
const ROW = /(?<![^\s,;|])(?:[^\s,;|]+[,;|]){4,}[^\s,;|]/, ROUND = /(?<![\d,])\d{1,3}(?:,\d{3})*,000(?![\d,])/g
// "If you need to rename it again or perform any other file operations, please let me know." That stands under many answers, and nobody has to hear it. "If you smell gas
// again, tell me", "let me know if you have more details" and "tell me if you want any changes before I send it" are none of these.
const ANY = '(?:(?:any|other|more|further|additional)\\s+)', AID = new RegExp(`\\b(?:anything (?:else|more|further)|${ANY}+(?:[\\w-]+\\s+){0,2}(?:help|assistance|support|questions?|requests?|changes?|tasks?|details?|information|operations?|adjustments?|edits?)|at your (?:service|disposal)|else (?:can|may|could|shall|should) i)\\b`, 'i')
const BIDS = new RegExp(`^(?:(?:and|or|so|sir|well|please|just|of course|as always|also)\\b[,\\s]*)*(?!.*\\b(?:before|until) i\\b)(?!.*\\byou (?:can |could |may |might )?(?:have|know|remember|share|tell|give|see|notice)\\b(?! ${ANY}*(?:questions?|requests?|changes?)\\b))(?:(?:if|should|when(?:ever)?) you\\b.*\\b(?:let me know|tell me|just (?:ask|say)|ask me|say (?:so|the word)|feel free|reach out|i(?: am|['\u2019]m| can|['\u2019]ll| will))\\b|(?:let me know|tell me|ask me|say the word|feel free|(?:do not|don['\u2019]t) hesitate to (?:ask|let me|tell|say|reach out))\\b|i(?: am|['\u2019]m|['\u2019]ll be| will be| remain) (?:always )?(?:here|happy|glad|ready|available|at your)\\b|(?:is there|do you (?:need|have))\\b|(?:how|what) else (?:can|may|could|shall|should) i\\b)`, 'i')
// "Source: Car and Driver" was the last thing that somebody heard who wanted to jack up a car. It is for the eye.
const offers = (s) => ROW.test(s.replace(ROUND, '0')) || /^\W*sources?\s*:/i.test(s) || (OFFER.test(s) && (!ACTS.test(s) || /\b(?:any (?:other|further|additional)|anything else|more details?)\b/i.test(s))) || (BIDS.test(s) && AID.test(s) && (!warns(s) || /\bhesitate\b/i.test(s)))
const idle = (s) => offers(s) || POINTS.test(s)
// "Milk has been added to your notes." The model writes that first and does it behind it, and then the window may still ask for permission. "It will be added",
// "it was not added" and "shall I add it?" claim nothing.
const DEEDS = '(?:added|appended|put|written|jotted|noted|entered|inserted|included|logged|recorded|removed|deleted|erased|dropped|crossed|struck|taken|changed|replaced|corrected|fixed|repaired|updated|set|adjusted|swapped|raised|lowered|increased|decreased|marked|renamed|moved|copied|duplicated|cloned|backed up|saved|stored|created|made|built|sorted|merged|split|converted|turned|installed|uninstalled|started|restarted|stopped|closed|opened|emptied|cleaned|cleared|undone|restored|sent|scheduled|cancell?ed|booked|committed|pushed|edited|modified|altered|amended|rewritten|reverted|formatted|translated|applied|completed|finished|done)'
const LITTLE = '(?:(?:now|just|also|already|all|both|successfully|been) )*'
const CLAIM = new RegExp(`^(?:(?:and|so|sir|well|okay|ok|alright|very well|certainly|of course)\\b[,\\s]*)*(?:(?:it is|it['’]s|that is|that['’]s|all|everything is) )?(?:done|finished|all set|taken care of)\\b|(?<!\\b(?:you|they|he|she) )\\b(?:has|have) ${LITTLE}${DEEDS}\\b|\\b(?:i|we)(?:['’]ve)? ${LITTLE}(?:${DEEDS}|wrote|got rid of|took (?!an? |another |care not))\\b|\\b(?:is|are) (?:now|complete|(?:added|removed|deleted|renamed|updated|changed|replaced|copied|moved|corrected|fixed|created|saved)\\b)|\\bnow (?:includes?|contains?|holds?|shows?|reads?|says?|lists?|stands?|has|have)\\b`, 'i')
// "Added milk to your notes." and "Milk added to your notes." say the same with fewer words. But "Set the oven to 220 degrees." is a step of a recipe and "The house
// built in 1900 stood empty." belongs to a story, so at least half of what such a sentence names has to be in the request. Behind a mere "yes" nobody knows that.
const SHORT = new RegExp(`^(?:(?:and|so|sir|well|okay|ok|alright|very well|certainly|of course)\\b[,\\s]*)*${LITTLE}${DEEDS}\\b(?! (?:by|of)\\b)|^(?!.*\\b(?:is|are|was|were|be|has|have|had|do|does|did|you|they|he|she)\\b)[^,;:]{1,60} ${LITTLE}${DEEDS} (?:to|from|in|into|as|at|on)\\b`, 'i'), DOUBLE = /^\W*(?:set|put|split)\b/i
const short = (s, wish) => {
  const at = SHORT.exec(s), names = (t) => fold(t).split(' ').filter((w) => w && !EMPTY.test(w) && !DEED.test(w)).map(stem), his = names(wish), all = names(s)
  return at && (((!wish || YES.test(wish)) && !DOUBLE.test(s)) || all.filter((w) => his.includes(w)).length >= all.length / 2) ? at : null
}
// "The line was removed", "The heater is off your notes" and "Your notes no longer hold it" can belong to a story or to what stands in a file. "Wide": they count too, because
// the app knows that a change was wanted and that there was none.
const GONE = new RegExp(`\\b(?:was|were) ${LITTLE}${DEEDS}\\b|\\b(?:is|are) (?:(?:now|all|both) )*(?:gone|off|out of (?:your|the|my|it)|in place|(?:on|in) (?:your|the|my|it)\\b[^.!?]*\\bnow)\\b|\\bno longer\\b|\\bconsider (?:it|that) done\\b`, 'i')
const claims = (s, wish = '', wide = false) => { const at = CLAIM.exec(s) || short(s, wish) || (wide && GONE.exec(s)); return !!at && !/\?["'*_)\u201d]*\s*$/.test(s) && !/\b(?:will|shall|would|should|can|could|may|must|to be|let me|let us|once|if|when|before|until|not|never|no(?! longer\b)|nothing|nobody)\b|n['’]t\b|['’]ll\b/i.test(s.slice(0, at.index + at[0].length)) }
// "Add milk to my notes", and also the yes behind a question: something is to be done.
const CHANGES = /\b(?:add|append|put|write|jot|note|enter|insert|include|log|remove|delete|erase|get rid of|drop|cross|strike|take|change|replace|correct|fix|repair|update|set|adjust|swap|raise|lower|increase|decrease|reduce|mark|rename|name|call|move|shift|reschedule|postpone|delay|exchange|bring|i meant|copy|duplicate|clone|back ?up|save|store|create|make|build|sort|merge|split|convert|turn|install|uninstall|start|restart|stop|close|open|empty|clean|clear|undo|restore|send|remember|schedule|cancel|book|commit|push|edit|format|translate)\b/i
const YES = /^(?:yes|yeah|yep|sure|ok|okay|go ahead|do (?:it|that))\b/i
// "And bread too." says nothing of adding, and behind "Add milk to my notes" everybody knows what is meant. "You too", "and tell me the time" and "and in German" are
// no more of the same.
const ELSE = '(?:i|you|he|she|it|we|they|me|him|her|us|them|that|this|same|one more|something|anything|nothing|everything|good|night|hello|bye|goodbye|thanks?|please|in|on|at|for|from|by|with|of|to|about|as|if|then|not|no|yes|the (?:time|date|weather)|tell|show|read|say|give|open|find|look|send|stop|start|turn|play|check|search|explain|translate|summari[sz]e|sing|print|close|make|create|write|put|add|append|insert|set|delete|remove|erase|take|change|replace|rename|copy|move|correct|fix|update|raise|lower|increase|decrease|mark|cross|strike|scratch|drop|undo|remind|remember|let|go|wait|repeat|continue|help)'
// "The same for November." "And in November to 40."
const SAME = String.raw`(?:(?:and|also|plus|now)\s+)*(?:do\s+)?(?:the\s+)?same\s+(?:(?:thing|change)\s+)?(?:for|with|in|on|to)\s+(?!(?:me|you|us|him|her|them|it|this|that|all|english|german|spanish|french|italian|other words)\b)[\p{L}\p{N}][\p{L}\p{N}' ,-]{1,60}|(?:and|also)\s+(?:in|on|for)\s+[\p{L}\p{N}][\p{L}\p{N}' -]{1,40}\s+to\s+\d[\d.,]*`
const ANOTHER = new RegExp(`^(?:${SAME})[.!]*$|^(?!(?:(?:and|also|plus) )*${ELSE}\\b)(?!.*\\b(?:you|me|us|is|are|was|were|do|does|did|then)\\b)(?:(?:and|also|plus)\\s+[\\p{L}\\p{N}][\\p{L}\\p{N}' ,-]{1,60}|[\\p{L}\\p{N}][\\p{L}\\p{N}' -]{1,40}?,? (?:too|as well))[.!]*$`, 'iu')
const polished = (text) => String(text || '').trim().replace(/^(?:\W|\b(?:hey|hi|ok|okay|so|oh|sir|alfred|please)\b)+/i, '').replace(/(?:\W*\b(?:please|thanks|thank you|sir|alfred)\b)+(\W*)$/i, '$1'), another = (text) => ANOTHER.test(polished(text))
const orders = (text) => { const said = String(text || '').replace(/^(?:\W|\b(?:hey|hi|so|and|now|then|also|please|well|sir|alfred)\b)*/i, ''); return YES.test(said) || another(text) || (CHANGES.test(said) && !/^(?:what|which|who|whose|when|where|why|how|is|are|was|were|do|does|did|has|have|tell|explain|describe)\b/i.test(said)) }
// After "Milk has been added to your notes" neither "Done" nor "The file notes.txt has been updated with the change" is news. "Tea has been added too" is, and so is
// "The file has been deleted".
const EMPTY = /^(?:a|an|the|it|its|this|that|these|those|all|both|everything|and|so|too|also|again|already|now|just|i|we|you|your|yours|my|sir|is|s|are|was|were|has|have|had|ve|been|be|to|in|on|at|of|for|as|with|by|into|from|off|about|well|okay|ok|alright|very|certainly|course|care|set|asked|requested|wanted|request|files?|documents?|changes?|updates?|edits?|modifications?|version|updated|changed|edited|modified|saved|stored|written|made|applied|done|finished|completed?|taken|new|latest|successfully|accordingly|end|bottom|top|lines?|rows?|entry|entries|items?|list|column|values?|includes?|contains?|holds?|shows?|reads?|says?|reflects?)$/
const DEED = new RegExp(`^${DEEDS}$`, 'i'), stem = (w) => w.replace(/(?<=\w\w)s$/, '').slice(0, 5)
// Where it goes has been said by the person, "in my budget", and with one such place there is no doubt which one is meant. With one wish all of its words are known:
// "The second line has been removed", and then "The heater note has been removed from your notes file".
// Where nobody has named a place, "set it to 35", there is only one: "... from 30 to 35", and then the same words with "in your budget".
const ALSO = /\b(?:and|then|also|both|too)\b|[,;](?!\d)/i, PLACE = /\b(?:in|to|into|onto|from|off|on|of) (?:my|our|the|this) ([\p{L}\p{N}]+)/giu, THERE = /\b(?:in|to|into|onto|from|off|on|of) (?:my|our|your|the|this) [\p{L}\p{N}]+(?: (?:file|list|table|sheet))?\b/giu
// Heard on a real PC, 3 times in 30: the same line once by its place, "the second line", and once by what stood in it. Its text in quotes is a third name for it.
const NTH = /\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|\d+(?:st|nd|rd|th)) (?=(?:lines?|rows?|entry|items?|notes?|points?)\b)|\b(?:line|row|entry|item|point) (?:number )?\d+\b/gi, QUOTED = /["\u201c][^"\u201c\u201d]+["\u201d]/g
// "The gym in December is now set to 35", and then "The gym cost for December has been changed from 30 to 35": the number that stood there before is no news of its own,
// and neither is the word for it.
const WAS = /\bfrom \S*\d\S*(?: \p{L}+)? to (?=\S*\d)/iu, WORTH = /\b(?:amount|cost|expense|figure|number|price|dollar|euro|pound)s?\b(?!\.\w)/gi
const oneWish = (question) => !ALSO.test(another(question) ? polished(question).replace(/^(?:and|also|plus)\b|\b(?:too|as well)\W*$/gi, '') : question)
// "notes.txt is now the name again", and then "The file has been renamed back to notes.txt": a name, to rename and to call it so are one thing.
const CALLED = /\b(?:re)?nam(?:e[ds]?|ing)\b|\bcall(?:s|ed)?\b/gi
// What was left alone is no news behind a change, unless it is what the person spoke of: "October stays at 30", "..., while keeping rent at 1200 and food at 520".
const STAYS = /\b(?:already|unchanged|untouched|intact|stay(?:s|ed)?|remain(?:s|ed)?|nothing|no (?:other )?changes?)\b/i, stays = (s) => STAYS.test(s)
const ASIDE = /[,;]?\s+(?:(?:while|whereas|and|but)\b(?:(?!\b(?:while|whereas|and|but)\b).)*?\b(?:unchanged|untouched|intact|stay|stays|remain|remains|keeping|leaving)|keeping|leaving|bringing|making)\b.*$/i
// "Bread has been added", and then "Bread has been appended as a new line after Milk, bringing the total to four items": one deed, and where the line stands is seen on the screen.
const ADDED = /\b(?:appended|inserted|recorded)\b/gi, BESIDE = /\b(?:after|below|beneath|above|alongside) .*$/i
const stale = (s, told, question = '', before = '') => {
  if (!told.some((t) => claims(t, question))) return false
  const named = new Set(fold(question).split(' ').filter((w) => w !== 'same' && !EMPTY.test(w)).map(stem)), aside = (t) => !claims(t, question) && (/\b(?:others?|otherwise|else|rest)\b/i.test(t) || !fold(t).split(' ').some((w) => named.has(stem(w))))
  s = s.replace(ASIDE, (t) => (aside(t) ? '' : t))
  if (!claims(s, question)) return stays(s) && aside(s)
  const alike = (t) => t.replace(CALLED, 'name').replace(ADDED, 'added')
  ;[s, told, question, before] = [alike(s), told.map(alike), alike(question), alike(before)]
  const asks = fold(question).split(' '), place = [...question.toLowerCase().matchAll(PLACE)].map((m) => m[1]), one = oneWish(question), any = one && !place.length
  // "November and December are both set to 35 now" behind "The same for November": December was told with the answer before, with the same number and nothing else that was done.
  const old = sentences(before).filter((t) => claims(t, question) && fold(s).split(' ').every((w) => !(/\d/.test(w) || (DEED.test(w) && !EMPTY.test(w))) || fold(t).split(' ').includes(w)))
  const his = new Set([...fold([...told, ...old].join(' ')).split(' '), ...(one ? asks : place.length === 1 ? place : [])].map(stem)), known = (w) => !w || EMPTY.test(w) || his.has(stem(w)), says = one && !/\b(?:too|also|as well)\b/i.test(s) ? s.replace(BESIDE, (t) => (claims(t, question) || /\d/.test(t) || CATCH.test(t) ? t : '')).replace(NTH, '').replace(QUOTED, (all) => (fold(all).split(' ').some((w) => his.has(stem(w)) && !EMPTY.test(w)) ? '' : all)).replace(WAS, 'to ').replace(/\d/.test(s) ? WORTH : '', '') : s
  return fold((any ? says.replace(THERE, '') : says).replace(/\b([\w-]+)\.[a-z]\w{1,4}\b/gi, (all, name) => (any || asks.includes(name.toLowerCase()) ? '' : all))).split(' ').every(known)
}
// Was this told already in the same words? Of a longer sentence a part is enough. "No." is not the "no" in "No mail came".
const repeats = (s, told) => { const now = fold(s); return told.some((t) => { const had = fold(t); return had === now || (count(now) > 5 && had.includes(now)) }) }
// The first step often is the warning once more: "... unless an expert has identified them", and then "... unless they've been identified by an expert". Only for what must not be
// done, and only where both hold the same words, apart from the little ones.
const core = (t) => fold(t).split(' ').filter((w) => !/^(?:an?|the|and|or|is|are|been|has|have|ve|by|it|they|them)$/.test(w)).sort().join(' ')
const echoes = (s, told) => /^(?:never|do not|don['\u2019]t)\b/i.test(s) && told.some((t) => core(t) === core(s))
// How much of a sentence was heard already, from 0 to 1. Little words do not count.
function heard(sentence, said) {
  const list = (t) => fold(t).split(' ').filter((w) => w.length > 3 || /\d/.test(w)), stem = (w) => w.slice(0, 5), his = new Set(list(said).map(stem)), all = list(sentence)
  return all.length ? all.filter((w) => his.has(stem(w))).length / all.length : 1
}
// Told with the answer before. "1,350 dollars" behind "1,260 dollars" is news, and so is another day, another name or a "no". A "not" is looked after by warns().
const again = (s, before) => sentences(before).some((t) => { const his = new Set(fold(t).split(' ')); return heard(s, t) >= 0.7 && !!checked(s, '', t, '').text && fold(s).split(' ').every((w) => his.has(w) || !(w === 'no' || COMMON.has(w))) })
// Heard on a real PC: "Your rent goes up from February 1, rising from 1,200 dollars to 1,260 dollars a month", and after one more look "Your rent increases from February 1, going from 1,200
// dollars to 1,260 dollars monthly". The same numbers in the same order are the same news, as long as only such words are new. A single number says too little: "Ben owes Ann 20 dollars"
// and "Ann owes Ben 20 dollars". Two sentences that come again as one are no news either.
const RISES = /^(?:go(?:es|ing)?|went|up|ris(?:es?|ing)|rose|rais(?:es?|ed|ing)|increas(?:es?|ed|ing)|will|start(?:s|ing)?|begin(?:s|ning)?|per|each|every|month(?:ly)?|year(?:ly)?|week(?:ly)?)$/
const retold = (s, told) => { const all = [...numbers(s)].join(); return all.includes(',') && [...told, told.join(' ')].some((t) => { const his = new Set(fold(t).split(' ')); return [...numbers(t)].join() === all && fold(s).split(' ').every((w) => his.has(w) || EMPTY.test(w) || RISES.test(w)) }) }
// A step is told with all of its numbers. "Process for twenty minutes" was said, and on the screen the step went on: "or twenty-five minutes for quarts".
const whole = (s, all) => { const from = all.map((x) => [heard(s, x), x]).sort((a, b) => b[0] - a[0])[0]; return from?.[0] >= 0.7 && [...numbers(from[1])].some((n) => !numbers(s).has(n)) ? from[1] : s }
// Heard on a real PC: "Wait at least 10 minutes before proceeding if you smell gas." The answer said to leave at once then, and to wait ten minutes before the next try. A
// condition that the model puts together anew can turn a warning around, so a sentence with one is told as it stands in the answer, or not at all. Its words stay where they
// come from the row of a table, which cannot be read out, or where the answer needs the sentence before it: "If we do not hear from you by then".
const BOUND = /\b(?:if|when(?:ever)?|unless|until|before|after|once|while|as long as|in case)\b/i, LEANS = /\bthen\b[,.]|\b(?:otherwise|in that case|we|us|our)\b|\bif (?:so|not|it|this|that|they|these|those)\b/i
function bound(s, all, answer) {
  if (!BOUND.test(s)) return s
  const near = (list) => list.map((x, i) => [heard(s, x) + heard(x, s), x, i]).sort((a, b) => b[0] - a[0])[0] || [0, ''], [much, own, i] = near(all)
  if (near(answer.split('\n').filter((l) => /^\s*\|/.test(l)))[0] > much || (LEANS.test(own) && heard(s, `${all[i - 1] || ''} ${own}`) >= 0.85)) return s
  return much >= 1 ? own : ''
}
// What somebody has to be warned of, or has to do in time.
const CARE = /\b(?:never|not|cannot|avoid|careful|caution|warning|danger\w*|risk\w*|harm\w*|injur\w*|poison\w*|toxic|burns?|fire|shock|unplug|turn off|switch off|safe\w*|secure|doctor|medical|emergency|illegal|penalt\w*|unless|make sure)\b|n['\u2019]t\b/i
// "You can prepay without penalty" is good news, and "If the car won't start, the battery may be too old" is a tip.
const MILD = /\b(?:without|no)\s+(?:any\s+)?(?:penalt|risk|harm|danger)\w*|(?<=\b(?:if|when)\b[^,.!?]*)\b(?:won['\u2019]t|will not|(?:does|did)(?:n['\u2019]t| not))(?=\s+(?:start|work|help|turn|fit|come|go|open|load|connect|charge|respond|fix)\b)/gi
const warns = (s) => CARE.test(s.replace(MILD, ''))
// A small model passes over a warning now and then, even over "Never mix two of these cleaners".
const PLAIN = /^(?:warning|caution|danger)\b\s*[:!.]|^never\b/i
// What must not be done, in the words of the answer. "Do not let go before that" hangs on the words in front of it. So of a step only its first sentence counts, and
// what stands further in belongs to the step above it. A paragraph speaks for itself.
const bans = (answer) => answer.split('\n').flatMap((l) => sentences(sayable(l)).slice(0, /^ {0,2}(?:\d{1,2}[.)]|[-*\u2022])\s/.test(l) ? 1 : /^(?:\p{L}|\*\*)/u.test(l) ? Infinity : 0)).filter((s) => /^(?:do not|don['\u2019]t|avoid)\b.*[^:]$/i.test(s))
// "If it was not you, call them" stands below a charge of a shop, and them is the bank. Whoever is to be called or paid has to be named so in the answer.
const TOWARD = /\b([Cc]all|[Cc]ontact|[Pp]hone|[Pp]ay|[Ee]mail|[Aa]sk|[Tt]ell|[Nn]otify|[Ii]nform|[Ww]rite to|[Ss]end \w+ to)\s+(?:the\s+)?(\p{Lu}[\p{L}\p{N}]*)/gu
const meant = (s, answer) => [...s.matchAll(TOWARD)].every(([, verb, who]) => new RegExp(`\\b${verb}[^.!?\\n]{0,40}\\b${who}\\b`, 'iu').test(answer))
// "What files are there", "compare the offers": somebody asks for several things. A list or a table is never read out, so when at least two
// lines of it were not told, they hear that it is there.
const NOUN = '(?!(?:is|was|does|do|did|has|have|had|can|could|should|shall|will|would|must|may|of|the|my|this|its|in|on|at|to|for)\\b)\\p{L}'
const MANY = new RegExp(`\\b(?:list|compare|overview|everything|every|all|each)\\b|\\b(?:what|which)\\s+(?:(?:are|were)\\b|(?:${NOUN}+\\s+){0,2}${NOUN}{2,}[^s\\W]s\\b(?!\\s+(?:is|was|has|does)\\b))`, 'iu')
// "How do I jump start a car?" asks for steps, also where the model knows them by itself. It writes them as a list, below headings or as plain sentences,
// so what counts is that clearly more stands there than was told. Seen on a real PC: "Connect the cables, then start both cars", and the order of the
// clamps was only on the screen. "Left": the sentences that were not told.
const HOW = /\bhow (?:to|(?:do|can|could) (?:i|we|you|one))\b|\b(?:show me how|walk me through|steps?|instructions|recipe)\b/i, MUCH = 40
function shows(question, answer, said, looked, left, listed) {
  const all = String(answer).replace(/```[\s\S]*?(?:```|$)/g, '').split('\n'), fresh = (x) => heard(x, said) < 0.5, more = (l) => l.filter(fresh).length > 1
  if (/\bscreen\b/i.test(said)) return ''
  if (listed || (HOW.test(question) && (more(all.filter((l) => /^\s*\d{1,3}[.)]\s+\S/.test(l))) || count(left.filter(fresh).join(' ')) >= MUCH))) return 'steps'
  if (!looked || !MANY.test(question)) return ''
  return more(all.filter((l) => /^\s*\|.*\p{L}/u.test(l)).slice(1)) ? 'table' : more(all.filter((l) => /^\s*(?:[-*\u2022+]|\d{1,3}[.)])\s+\S/.test(l))) ? 'list' : ''
}
// "Would you like me to: 1. rename it, 2. delete the old one first, 3. keep both?" Seen on a real PC: only "Keep both files with their current names?" was
// told, because that line ends with the question mark, and a yes to it answers something they never heard. So a question that ends the answer is told with
// its choices. Gives back the answer without that question, and "ask", which makes its words from what was told already. Nothing for any other end.
const ITEM = /^\s*(?:[-*\u2022+]|\d{1,2}[.)]|[a-dA-D][.)])\s+(?=\S)/, POLITE = String.raw`^(?:(?:and|or|so|but|sir|well|now|please)\b[,\s]*)*`
const ASKING = new RegExp(POLITE + String.raw`(?:would|do|does|did|shall|should|may|can|could|will|is|are|was|were|has|have|which|what|how|where|when|who|want|choose|pick|tell me|let me know|say)\b`, 'i')
const PICKS = new RegExp(POLITE + String.raw`(?:which|(?:choose|pick|say|tell me|let me know) which)\b`, 'i'), WAYS = /\b(?:options?|choices?|ways?|possib\w*|alternatives?|either|can|could)\b/i
const LABEL = /^(?:[\w']+ ){0,6}(?:options?|choices?|possibilities|alternatives|formats?)(?: \w+){0,3}\s*[:.]?$/i
// "**Word**: with headings" and "PDF (for printing)" are the choices Word and PDF.
const bared = (l) => sayable(/^\*\*([^*\n]{2,60})\*\*\s*(?:[:\u2013\u2014-]|$)/.exec(l.replace(ITEM, ''))?.[1] || l.replace(ITEM, '')).replace(/\s*\([^()]*\)/g, '').replace(/^(?:or|and)\s+/i, '').replace(/[\s?.!;,:]+$/, '')
function choices(answer) {
  const lines = String(answer || '').trimEnd().split('\n'), sentence = (l) => sentences(sayable(l)).at(-1) || ''
  let end = lines.length, close = ''
  if (lines.length && !ITEM.test(lines.at(-1)) && !/^\s{2,}\S/.test(lines.at(-1))) {
    close = sentence(lines.at(-1))
    if (!/\?["'\u201d)]*$/.test(close)) return
    end--
  }
  // What stands indented below a choice explains it.
  let from = end
  while (from > 0 && (!lines[from - 1].trim() || ITEM.test(lines[from - 1]) || (/^\s{2,}\S/.test(lines[from - 1]) && lines.slice(0, from - 1).some((l) => ITEM.test(l))))) from--
  const items = lines.slice(from, end).filter((l) => ITEM.test(l)), parts = items.map(bared).filter(Boolean)
  // "Which format do you prefer?" "Options:" and then the list: that line in between only gives the list its name.
  let head = from ? sentence(lines[from - 1]) : ''
  if (LABEL.test(head)) {
    let at = from - 1
    while (at > 0 && !lines[at - 1].trim()) at--
    if (at && /\?["'\u201d)*_]*$/.test(sentence(lines[at - 1]))) from = at
  }
  const above = from ? lines[from - 1] : ''
  head = sentence(above)
  if (parts.length < 2) return
  // "Which one?" chooses from the list above it, and "What shall I do?" only where that list holds ways to go on. "Shall I delete them?" is a yes or a no.
  const open = !close && /:[*_\s]*$/.test(above), q = close || head, all = !close && items.every((l) => /\?[*_"')\s]*$/.test(l))
  if (close ? !(PICKS.test(close) || (/^\W*(?:what|how)\b/i.test(close) && WAYS.test(head))) : !(/\?["'\u201d)*_]*$/.test(head) || (open && (all || ASKING.test(head))))) return
  // "Before I begin: 1. What is the title? 2. How long shall it be?" are questions of their own.
  const own = all && open && !ASKING.test(head) && parts.every((s) => ASKING.test(s)), whole = own ? parts.map((s) => s + '?').join(' ') : ''
  const small = (s) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s), long = parts.some((s) => /,|\b(?:or|and|then)\b/i.test(s) || count(s) > 3)
  const joined = (l) => (long ? l.join(', or ') : `${l.slice(0, -1).join(', ')} or ${l.at(-1)}`) + '?', stem = q.replace(/[\s?:.!"'*_\u201d)]+$/, '')
  const line = (l, x) => { const i = l.lastIndexOf(x); return i < 0 ? '' : l.slice(0, i) }, cut = close ? line(sayable(lines.at(-1)), close) : line(sayable(above), head)
  // "I can:" only announces the list.
  const rest = [...lines.slice(0, close && !/:[*_\s]*$/.test(above) ? from : Math.max(0, from - 1)), cut].join('\n').trim()
  return { rest, ask: (said = '', far = '') => {
    if (own) return whole
    const full = open && !close ? `${stem} ${joined(parts.map(small))}` : `${stem}: ${joined(parts)}`
    if (idle(full)) return ''
    // Was the question told already, then only its choices are left.
    const left = fold(said).includes(fold(stem)) ? joined(parts).replace(/^./u, (c) => c.toUpperCase()) : full
    return parts.length > 5 || count(left) > 50 ? far : left
  } }
}
// What the app itself found wrong with an answer stands below it: "> **Not confirmed:** the last command stopped with an error (...), so part of this may not be done." Whoever only
// listens has heard an answer that does not hold. So this is always told, in the words of the app, and the model is not asked whether it matters. Gives back the answer without
// it, and "but", which is what to say. "Far": a hint for when it is too long to be listened to. The words of an error can hold a new line, so it goes on to the next empty one.
// "> **Note:** Take it with food." is the model's own, and nothing is wrong with the answer.
// "> **Added up by the app:** 117 is a sum from your table. 40 + 30 = 70, ..." is about the amounts on the screen. The sum that was told is right, so nothing more is said.
const REMARK = /^> \*\*(Not confirmed|This did not happen|Left unchanged|Changed as well|Look again|Changed in two places|Recalculated|Added up by the app|Checked by the app(?:, still open)?):\*\*[ \t]*(\S[^]*?)(?=\n[ \t]*\n|(?![^]))/gm
const clear = (t) => { for (let was; was !== t; ) { was = t; t = t.replace(/(?<!\s)\s*\([^()]*\)/g, '') } return t }
function remarks(answer, said = '', far = '') {
  // "12 × 12 = 144, not 154": of these numbers only the 144 was not heard before, and just that has to be told. And the brackets of a sum are a part of it.
  const found = [], rest = String(answer || '').split(TABLES)[0].replace(REMARK, (_, what, t) => { const sum = what === 'Recalculated'; if (what !== 'Added up by the app') found.push(...sentences(sayable(sum ? t : clear(t))).filter((s) => sum || heard(s, said) < 0.7)); return '' }).trimEnd()
  const text = found.join(' ').replace(/^(?:The|This|That|These|Those|Every|No|It|In|There)\b/, (w) => w.toLowerCase())
  return { rest, but: !text ? '' : count(text) > 40 ? far : `But ${text}` }
}
// "Kind regards, R. Halloran" stood below the lines of a letter.
const CLOSES = /^[ \t]*(?:\p{L}+ )?(?:regards|wishes|sincerely|faithfully),?[ \t]*(?:\n[^\n?!:]{1,40}(?<!\.)(?=\n|$))?$/gimu
const untold = (answer, said) => { const known = fold(said); return sentences(sayable(answer.replace(CLOSES, ''))).filter((s) => !known.includes(fold(s)) && !idle(s)) }
// The same while the answer is still being written. Nobody has to sit in silence until all of the steps are there.
const points = (question, text, said) => HOW.test(question) && shows(question, text, said, false, untold(text, said)) === 'steps'
// Behind the news of a change only this is worth telling: what went wrong with it, or what is still to be done. "Restart the app for it to take effect."
const CATCH = /\b(?:re(?:start|boot|load|open|fresh)\w*|takes? effect|(?:sign|log)(?:ged|ging)? (?:in|out|off)|still (?:needs?|has to|have to|missing|open)|fill (?:it |them )?in|placeholders?|before you|but|however|although|though|except|only|lost|miss(?:es|ing)|fail\w*|errors?|skipp\w*|incomplete|part(?:ly|ially)|instead|note that|be aware|keep in mind)\b/i
// The rest of an answer as it is told: read as it is when it is short, otherwise its important parts. An open question always comes last.
// "Looked": a tool was used, so the answer is about the things of the person. What the model knows by itself needs no more than a warning.
// "Cut": they have heard already that the rest is on the screen, so only a warning or a question is worth coming back for.
// Gives '' when nothing is missing.
// "Before": what they have heard of the answer before this one. Behind "When does my rent go up?" and "And when is the heating serviced?" the rent was told a second time.
async function missing({ question, answer, said, looked = true, cut = false, listed = false, before = '', name, style, call = '', ask }) {
  if (cut) looked = false
  const pick = choices(answer), asks = pick?.ask(said ?? lead(answer), manner.line('choices', { style, call }))
  if (pick) answer = pick.rest
  const heeds = sentences(said || ''), first = lead(answer), shown = plain(answer), all = sentences(sayable(answer))
  // Heard on a real PC behind "The dentist has been moved to Friday": "You must call Priya about the lease by Friday." Another change is told as well.
  const done = orders(question) && oneWish(question) && heeds.some((t) => claims(t, question)), news = (s) => !stale(s, heeds, question) && (!done || warns(s) || CATCH.test(s) || (claims(s, question) && fold((CLAIM.exec(s) || SHORT.exec(s))[0]).split(' ').some((w) => DEED.test(w))))
  const left = untold(answer, said).filter(news)
  // Where nothing has to be added, a list that the person asked for is at least mentioned.
  const kind = shows(question, answer, said, looked, left, listed), hint = kind ? manner.line(kind, { style }) : ''
  const last = asks ?? (/\?["'*_)\u201d]*$/.test(all.at(-1)) && left.includes(all.at(-1)) && !idle(all.at(-1)) ? all.at(-1) : ''), none = `${hint} ${last}`.trim()
  if (!left.length) return none
  const tidy = (t) => `${kind === 'steps' ? hint : ''} ${t} ${last && !t.includes('?') ? last : ''}`.replace(/ +/g, ' ').trim()
  // Only prose is read as it is. A list below its own summary says the same again.
  // "Please specify which file and the new name", and right behind it "Which file would you like to rename, and what should the new name be?"
  const asked = asks ?? (/\?["'*_)\u201d]*$/.test(all.at(-1)) ? all.at(-1) : ''), twice = (t) => !!asked && (ORDERS.test(t) || heard(t, asked) >= 0.5)
  const prose = !/^\s*(?:[-*\u2022+]|\d+[.)])\s|^\s*\||```|^\s*#|\d = \d/m.test(answer)
  const known = (s) => heard(s, said) >= 0.7 || (again(s, before) && !warns(s))
  if (prose && !cut && count(left.join(' ')) <= 12) return [...left.filter((s) => !known(s)), asks].filter(Boolean).join(' ')
  if (!looked && !left.some(warns)) return none
  // "Warning" often stands alone, as a heading or in bold letters, and what it warns of is the sentence below it. Heard on a real PC: "Warning." and nothing more.
  const below = (s) => { const x = all[all.indexOf(s) + 1] || ''; return count(x) > 1 && !idle(x) ? `${s} ${x}` : '' }
  const not = listed ? bans(answer) : [], risks = left.filter((s) => PLAIN.test(s) || not.includes(s)).map((s) => (count(s) > 1 ? s : below(s))).filter((s) => count(s) <= 35 && heard(s, said) < 0.7)
  // Before dangerous work the warning and the first two steps were told. One more step that the model picks can be worse than none: "Park the donor car close but not touching, and
  // start the good engine first" came without the clamps. So only what must not be done is added, as it stands there and in its order. About a snake bite the real model wrote eight such
  // sentences, and one of them alone named the tourniquet in 11 of 28 answers. All of them together have 55 words in the middle.
  if (listed) { let more = ''; for (const s of risks) if (count(more) + count(s) <= 80 && heard(s, `${said} ${more}`) < 0.7) more += ` ${s}`; return tidy(more) }
  const plainly = risks[0]
  const text = shown.length > 7000 ? shown.slice(0, 4500) + '\n(\u2026)\n' + shown.slice(-2300) : shown
  const pair = (q, s, a) => `The person said: ${q}\n\nThe answer on the screen:\n${a}\n\nYou have already said: ${s}`
  let more = ''
  try {
    const got = sayable(await ask([{ role: 'system', content: LATER(name, style, call) }, ...MISSED.flatMap(([q, s, a, m]) => [{ role: 'user', content: pair(q, s, a) }, { role: 'assistant', content: m }]), { role: 'user', content: pair(String(question).slice(0, 1200), said || first, text) }], 110)).replace(/^["\u201c]([\s\S]*)["\u201d]$/, '$1').replace(/\n/g, ' ')
    if (/^\W*nothing\b/i.test(got)) return plainly ? tidy(plainly) : none
    // It may use other words than the answer, but not words about something else. What the model knows by itself has to stand there nearly as it is said. So has a word about
    // "the user", because that is mostly the person who listens: "The user asked "How do I can green beans?"" was said to them on a real PC.
    more = sentences(checked(got, question, answer, `${name} ${call}`).text).map((s) => [bound(s, all, answer), s]).filter(([s, t]) => count(s) > 1 && !known(s) && !idle(s) && news(s) && !(pick && s.includes('?')) && !twice(s) && meant(t, answer) && !/^\p{Ll}+ /u.test(s) && heard(s, answer) >= (/^\W*the (?:user|person)\b/i.test(s) ? 0.7 : looked ? 0.2 : 0.6) && (looked || warns(s) || warns(t))).map(([s]) => (kind === 'steps' ? whole(s, all) : s)).join(' ')
    if (count(more) > 30) more = ''
  } catch (e) { if (e.name === 'AbortError') throw e; return kind === 'steps' ? none : tidy(manner.line('more', { style })) }
  return more || plainly ? tidy(more || plainly) : none
}
// A voice reads letters, not signs: "31\u00b0F" and "9 GB" are written out before it gets them.
const SIZES = { KB: 'kilobyte', MB: 'megabyte', GB: 'gigabyte', TB: 'terabyte', KiB: 'kibibyte', MiB: 'mebibyte', GiB: 'gibibyte', TiB: 'tebibyte' }, MONEY = { $: 'dollar', '\u20ac': 'euro', '\u00a3': 'pound' }
const many = (n, word) => (n === '1' ? word : word + 's')
const SIGN = { '\u00d7': 'times', x: 'times', '\u00f7': 'divided by', '/': 'divided by', '+': 'plus', '-': 'minus', '\u2212': 'minus', '^': 'to the power of' }
// Of a path only the name at its end is said.
const aloud = (text) => String(text)
  // "12 times 12 is 144", and only a size is "12 by 12". Without spaces a "-" or a "/" can belong to a date.
  .replace(/\d[\d.,%() $\u20ac\u00a3\u00d7x\u00f7/+\u2212^-]*(?= = [-.$\u20ac\u00a3\d])/g, (sum) => sum.replace(/(?: ?([\u00d7x\u00f7+^]) ?| ([-\u2212/]) )(?=[-\d.($\u20ac\u00a3])/g, (_, a, b) => ` ${SIGN[a || b]} `))
  .replace(/(?:\b[A-Z]:[\\/]|(?<![\w.:/\\])[~.]{0,2}[\\/])(?:[^\s\\/"'`,;:]+(?: [^\s\\/"'`,;:]+){0,3}[\\/])+(?=[^\s\\/])/gi, '').replace(/\b[A-Z]:[\\/](?=\w)/gi, '')
  .replace(/([$\u20ac\u00a3]) ?(\d+(?:[.,]\d+)*)( (?:thousand|million|billion|trillion))?/gi, (_, sign, n, big = '') => `${n}${big} ${big ? MONEY[sign] + 's' : many(n, MONEY[sign])}`)
  .replace(/(\d) ?\u00b0 ?[CF]?\b/g, '$1 degrees').replace(/\u00b0 ?[CF]?/g, ' degrees')
  .replace(/(\d) ?%/g, '$1 percent')
  .replace(/(\d+(?:[.,]\d+)*) ?([KMGT]i?B)\b/g, (_, n, u) => `${n} ${many(n, SIZES[u])}`)
  .replace(/\b([A-Z]):(?:[\\/]+)?(?=[\s,.!?]|$)/g, '$1')
  .replace(/(?<=\w)\.(?=(?:com|org|net|gov|edu|io|dev|ai|py|js|cjs|mjs|ts|tsx|jsx|css|html?|json|xml|yml|yaml|toml|ini|txt|md|csv|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|mp[34]|wav|zip|exe|dll|bat|ps1|sh|log|db|sql|java|cpp|cs|go|rs|rb|php)\b)/g, ' dot ')
  // The model writes 206 as "two hundred and zero-six" now and then.
  .replace(/\b(hundred|thousand|million)( and)? zero[- ](?=(?:one|two|three|four|five|six|seven|eight|nine)\b)/gi, '$1$2 ')
  // The title of a page: "First Aid for Seizures | Epilepsy | CDC".
  .replace(/ [|\u00b7\u2022\u203a\u00bb] /g, ', ')
  .replace(/ ?& ?/g, ' and ').replace(/(?<=\d) ?[\u00d7x] ?(?=\d)/g, ' by ').replace(/(?<=\d) ?\+ ?(?=\d)/g, ' plus ').replace(/ = /g, ' is ')
  .replace(/\band\/or\b/gi, 'or').replace(/(?<=\p{L})[\\/](?=\p{L})/gu, ' or ').replace(/(\d) ?[\u2013-] ?(?=\d+ (?:percent|degrees|dollars|euros|pounds|\w+bytes))/g, '$1 to ')
// The light voice read "9-1-1", "112" and "1-800-222-1222" wrongly. A number to call is written out digit by digit, so it is right in every voice.
const DIGIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], single = (n) => n.split(/\D+/).filter(Boolean).map((part) => [...part].map((d) => DIGIT[d]).join(' '))
const PHONE = /(?<![\w.,$\u20ac\u00a3-]|\d )(?:(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]\d{4}|\+\d{1,3}(?:[ -]\d{2,5}){2,4}|0\d{2,4}[ -]\d{3,4}(?:[ -]\d{3,4})?)(?![\w-]|[.,]\d)/g
const HELP = /(?<![\w.,$\u20ac\u00a3-]|\d )(?:9-1-1|911|999|112|111|000|988)(?![\w-]|[.,:]\d| (?:\d|percent|people|times|dollars|euros|pounds|degrees)\b)/g, CALLS = /\b(?:call|dial|ring|phone|emergency|operator|dispatch)/i
const callable = (text) => text.replace(PHONE, (n) => (n[0] === '+' ? 'plus ' : '') + single(n).join(', ')).split(/(?<=[.!?\n])(?=\s)/).map((s) => (CALLS.test(s) ? s.replace(HELP, (n) => single(n).join(' ')) : s)).join('')
// Sentences that are spoken in one breath sound like one person. Each made by itself begins at another height, and that sounds
// like a machine. So a piece for the natural voice holds as many as it can carry. Its memory ends after about 29 seconds of speech, and
// a digit takes as long to say as four letters.
const LONG = 300, size = (t) => t.length + 3 * (t.match(/\d/g) || []).length
function pieces(text, most = 0) {
  const all = sentences(callable(aloud(text))).flatMap((s) => {
    const out = []
    while (s.length > 220) { const near = Math.max(s.lastIndexOf(', ', 220), s.lastIndexOf('; ', 220)), at = near > 60 ? near + 1 : Math.max(60, s.lastIndexOf(' ', 220)); out.push(s.slice(0, at)); s = s.slice(at).trim() }
    return s ? [...out, s] : out
  }), out = []
  for (const s of all) if (out.length && size(out.at(-1)) + size(s) < most) out[out.length - 1] += ' ' + s; else out.push(s)
  // A last word alone would sound lost.
  if (most && out.length > 1 && out.at(-1).length < 25 && size(out.at(-1)) + size(out.at(-2)) < most + 30) out.splice(-2, 2, out.slice(-2).join(' '))
  return out
}
// Somebody who asks for a story or to have a mail read to them wants every word of it. "Read it and tell me what matters" is no such wish.
const TEXTS = "story|stories|tale|fairy ?tale|joke|poem|poetry|limerick|haiku|riddle|rhyme|song|lyrics|lullaby|tongue twister|verse|psalm|prayer"
const EVERY = new RegExp(`\\b(?:tell|give|write|make up|sing|recite|read|say|do|got|know|hear|want)\\b[^.?!]{0,30}\\b(?:a|an|any|another|one more|some|the|your|that|this)\\b[^.?!]{0,30}\\b(?:${TEXTS})s?\\b|\\b(?:recite|sing) |\\bread (?:me|us)\\b|\\bread(?:(?! and )[^.?!]){1,60}\\b(?:to (?:me|us)|out loud|aloud)\\b|\\bread (?:it |that |this )?out\\b|\\b(?:word for word|every (?:single )?word|out loud|don't (?:shorten|summari[sz]e)|without (?:shortening|summari[sz]ing|leaving))\\b`, 'i')
const wantsAll = (text) => EVERY.test(text) && !/\b(?:summar\w+|important|gist|in short|brief(?:ly)?|(?:main|key) (?:points?|parts?|things?)|what matters|quick(?:ly)?)\b/i.test(text)
// "Is my new rent more than 1,250 dollars?", "check if my drive is full", "Rome was cheaper, right?": asks whether something is so. "Can you open it?" wants
// something done, "Monday or Tuesday?" is a choice, and "how do I know if it is safe" asks for a way.
const START = /^\W*(?:(?:hey|hi|hello|ok|okay|so|and|but|well|now|then|also|please|um|uh|alfred|sir|by the way|quick question)\b[\s,.:!]*)*/i
const WHETHER = [/^(?:is|are|am|was|were|do|does|did|has|have|had|will|would|can|could|should|may|might|must)(?:n['\u2019]t)?\s+(?!you (?:know|have)\b)/i, /\b(?:tell me|let me know|know|check|see|look|find out|figure out|wonder|sure|remember) (?:if|whether)\b/i, /,\s*(?:right|correct|is(?:n['\u2019]t)? (?:it|that)|was(?:n['\u2019]t)? it|does(?:n['\u2019]t)? it|did(?:n['\u2019]t)? it)\s*\?\s*$/i]
// "Can I mix bleach with vinegar?" "Is it safe to eat?" Whoever asks what they may do needs a plain "No, never" as the first word.
const ADVICE = /^(?:(?:can|could|may|might|should|shall|must) (?:i|we|one|people|somebody|someone|(?:my|our|the|a) (?:\w+ )?(?:kids?|child(?:ren)?|baby|son|daughter|dogs?|cats?|pets?))\b|am i (?:allowed|supposed)|(?:is|are|would|was) .{1,60}\b(?:safe|ok|okay|all ?right|allowed|legal|illegal|dangerous|harmful|healthy|unhealthy|poisonous|toxic|risky|bad|good) (?:to|for|if|when)\b)/i
const whether = (text) => String(text).split(/(?<=[.!?])\s+/).some((l) => {
  const s = l.replace(START, '')
  return !/^(?:what|how|when|where|who|whose|which|why)\b/i.test(s) && !/^(?:can|could|will|would) you\b(?!.*\b(?:if|whether)\b)/i.test(s) && !/\bor\b(?! not\b)/i.test(s) && !ADVICE.test(s) && WHETHER.some((r) => r.test(s))
})
// "What is the difference between a virus and a bacterium?" Two things that anybody could ask about, and nothing else behind it, such as "and which one is worse". "Between 350 and
// 240", "the time difference between Rome and Oslo", "between the food in October and December" and "between my old rent and my new one" want a number.
const SIDE = "(?:(?!\\b(?:which|what|why|how|when|who|should)\\b)[^,.?!])+", APART = new RegExp(`\\b(?:the|an?|any|main|key|real|big(?:gest)?|basic|exact) differences? between (?!the\\b)${SIDE} and ${SIDE}\\W*$|\\bhow (?:do|does|is|are) (?!the\\b)(?:${SIDE} and ${SIDE} (?:differ|different)|${SIDE} (?:differ|different) from ${SIDE})\\W*$`, 'i')
const apart = (text) => APART.test(text) && !/\d|\b(?:my|our|his|her|their|this|that|these|those|last|files?|(?:jan|febr)uary|march|april|may|june|july|august|(?:septem|octo|novem|decem)ber)\b/i.test(text)
// "How much did I spend on coffee?", "what do I pay for the gym", "tell me where I spent the most": asks what the person did themselves. "How do I poach an egg?" and "how can I
// pay my taxes" ask for a way.
const SELF = new RegExp(["\\b(?:did|was|were|have|had) (?:i|we)\\b|\\bcosts? (?:me|us)\\b|(?<!\\bhow )\\b(?:do|am|are) (?:i|we) (?:\\w+ly |still |even )?(?:spend|pay|earn|sav|ow|mak|work)(?:e|ing)?\\b",
  "\\b(?:how|what|where|when|which|who|whether|if|everything|all|total|sum|amount|money)\\b[^.?!]{0,80}(?:\\b(?:i|we)(?:['\\u2019]ve| have| had)? (?:already |ever |\\w+ly )?(?:spent|paid|bought|ordered|sold|earned|saved|owed|worked|used|went|ran|drove|walked)\\b",
  "(?<!\\b(?:can|could|should|would|will|shall|may|might|must|do) )\\b(?:i|we) (?:spend|pay|earn|owe)\\b)"].join('|'), 'i')
const self = (text) => SELF.test(text)
// "Read me all of it", said about the answer that was just told. "rest": only what was not said yet. The chat has it already, so nothing is sent.
const AGAIN = /^(?:(?:please|okay|ok|and|now|yes|yeah|sure|no|well|so|can you|could you|would you|will you|i want you to|i'd like you to|go ahead and|just|then)[\s,.]+)*(?:read|tell|give|say)(?: (?:me|us|it))?(?: out)?(?: loud| aloud)?(?: to (?:me|us))? ?(?:(all(?: of)?(?: (?:it|that|this))?|(?:the |your )?(?:whole|full|entire|complete)(?: (?:thing|answer|text|reply|response|story|version))?|everything|in full|completely|word for word|from the (?:beginning|start|top))|(the (?:rest|remainder)|(?:some )?more of it|on))(?: of (?:it|that|this|the (?:answer|text)))?(?:[\s,.]+(?:out loud|aloud|out|loud|to me|please|again|word for word|in full|now|then|that(?:'s| is) on (?:my|the) screen|on (?:my|the) screen))*\W*$/i
const READ = /^(?:(?:please|okay|ok|and|now|yes|can you|could you|would you|will you|just)[\s,.]+)*read (?:it|that|this|(?:the|your) (?:answer|text|reply|response))(?: (?:out|loud|aloud|out loud|to me|for me|please|again|all|completely))*\W*$/i
const reads = (text) => { const m = AGAIN.exec(text.trim()); return m ? (m[2] ? 'rest' : 'all') : READ.test(text.trim()) ? 'all' : '' }
// Said instead of a request: it ends the talk and is not sent.
const enough = (text) => /^(?:please )?(?:stop|be quiet|quiet|shut up|enough|never ?mind|cancel|that's all|that is all|nothing|forget it)(?: please)?$/i.test(String(text).replace(/[.!?,\u2026]+/g, ' ').replace(/\s+/g, ' ').trim())
// "Stop. How many files were clean?" The first part was for the voice, and only the rest is a request.
function onward(text) { const [, first, rest] = /^([^.!?]{2,24}[.!?]+)\s+(.+)$/s.exec(String(text).trim()) || []; return first && enough(first) ? rest : text }
// Said when the talk is over. In the middle of a talk nobody expects an answer to it.
const bye = (text) => enough(text) || /^(?:(?:okay|ok|alright|all right|great|good|perfect|cool|nice|no|yes|yeah|got it|well|very good)[\s,.!]+)*(?:thanks?(?: you)?(?: (?:so much|very much|a lot|a bunch|again))?|(?:good ?)?bye(?: bye)?|see you(?: later)?|good ?night|that(?:'s| is| was| will be|'ll be) (?:it|all|everything|enough)(?: for (?:now|today))?|i'm (?:good|done|fine))(?:[\s,.!]+(?:sir|buddy|man|bye|for (?:now|today|that)|that(?:'s| is) all))*[\s,.!]*$/i.test(String(text).trim())
// Short sounds of somebody who listens. They are no wish to talk.
const nod = (text) => /^(?:(?:u+h[ -]?hu+h|m+[ -]?h*m+|h+m+|u+h+|u+m+|a+h+|o+h+|yeah|yep|yes|okay|ok|right|sure|wow|nice|cool|great|good|true|really|i see|got it|exactly|interesting|oh okay|ha+)[\s,.!?\u2026]*)+$/i.test(String(text).trim())
// What only fills a pause while somebody thinks. Nobody wants an answer to it.
const FILL = "u+h+m*|u+m+|e+r+m*|h+m+|m+h*m+|a+h+|like|so|well|now|okay so|alright so|you know|i mean|i was|i want|i need|let me (?:think|see)|let's see|hold on|hang on|(?:just )?(?:one|a|give me a|wait a) (?:second|sec|moment|minute)|wait|actually|basically|maybe|please|listen|look|hey|sorry|i guess|i think|i don't know|how do i say(?: this| that| it)?|what was it|what's it called|what do you call it"
const HESITATES = new RegExp(`^(?:(?:${FILL}|okay|ok|oh|yeah|and|but|or|right|alright|the|a|an|to|i|it's|is|can you|could you|i'd like)[\\s,.!?\\u2026-]*)+$`, 'i')
const hesitates = (text) => HESITATES.test(String(text).trim()) && !/^i (?:think|guess) so\W*$/i.test(String(text).trim())
// The same at the end of something: "I want to, um". "What is it like?" is a question that is over.
const HANGS = /(?:(?:^|[\s,.\u2026-])(?:u+h+m*|u+m+|e+rm*|h+m+)|(?:^|[,.?!\u2026-]\s*)(?:like|so|well|you know|i mean|i guess|let me (?:think|see)|let's see|hold on|hang on|wait|actually|basically|maybe|look|listen|(?:just )?(?:one|a|give me a) (?:second|sec|moment|minute)|how do i say(?: this| that| it)?|what was it|what's it called|what do you call it))[\s,.\u2026-]*$/i
const hangs = (t) => HANGS.test(t.trim())
// "What is the weather in" is not over yet, and neither is the name alone. "How are you?" is.
const OPEN = /(?:^|\s)(?:and|or|but|the|a|an|to|of|for|with|in|on|at|from|my|your|because|if|about|what's|how|who|where|when|which|so|then|than|as|into|onto|via|including|whether|unless|our|their|its|between|every|some|any|can|could|would|will|should|tell me|show me|can you|could you|would you|will you|(?:you|me|could|can|^)[\s,]*please|i|i'm|it's|we|(?:that|and|or|but|so|if|because) (?:maybe|perhaps)|i was (?:just )?(?:thinking|wondering))[,.?!\u2026]*$/i
const ENDS = /(?:^|\s)(?:is|are|was|that|what|like|you|me|they|he|she)[,.!\u2026]*$/i
// "Tell me what the capital of Australia is."
const WHOLE = /\b(?:what|who|where|which|how|when|why|whose) (?!i )(?:[\w'-]+ )+(?:is|are|was)[.!]*$/i
// "Go to the website called." The writing puts a dot behind everything, but the name is still to come. "What is it called?" asks for one.
const NAMES = /\b(?:called|named|titled|entitled|spelled|labell?ed|(?:user ?name|gamer ?tag|name|title|website|site|page|channel|address|number|password|code|word|file|folder) is)\W*$/i, ASKS = /\b(?:what|how|who|which|whose)\b[^.?!]*$/i
const names = (t) => { const m = NAMES.exec(t); return !!m && !ASKS.test(t.slice(0, m.index)) }
// Names are often said in parts, and the first of several things is not the last. "Search for a player called unit." may go on.
const NAMED = /\b(?:called|named|titled|spelled)(?: [\w'-]+)\W*$/i, FIRST = /(?:^|[.!?,]\s+)(?:first(?:ly| of all)?|step one|number one)\b(?![^]*\b(?:second(?:ly)?|then|next|after(?:wards| that)?|finally|last(?:ly)?|step two|number two)\b)/i, SEVERAL = /\b(?:(?:a (?:few|couple(?: of)?)|two|three|four|several|some) (?:things|steps|tasks|questions)|the following)(?: (?:for me|to do|for you|please|here))*\W*$/i
const goesOn = (t) => SEVERAL.test(t) || FIRST.test(t) || (NAMED.test(t) && !ASKS.test(t.slice(0, NAMED.exec(t).index)))
const unfinished = (t) => { t = t.trim(); return !/[\p{L}\p{N}]/u.test(t) || names(t) || /[,\u2026-]$/.test(t) || (OPEN.test(t) && !/(?:^|\b(?:please|you|to|then|and|just) )(?:turn|switch|log|sign|zoom|plug|put|keep|leave)\b.{0,30}\b(?:on|in)\W*$/i.test(t)) || (ENDS.test(t) && !/^(?:(?:what|how)\b.*\blike|.*\bhow are you)\W*$/i.test(t) && !/\b(?:thank|love|about|for|with|to) (?:you|me)\W*$/i.test(t) && !WHOLE.test(t)) }
// "Can you remind me?" and "I want you to look up" sound finished to every ear, but the thing itself is missing. Somebody who thinks says that.
// The "um" behind it is often written as a word that sounds like it.
const DO = 'explain|look|find|check|translate|write|make|remind|tell|show|give|open|send|add|set|create|play|call|read|list|compare|summari[sz]e|start|put|get|buy|order|book|schedule|draft|search|google|change|move|copy|delete|rename|convert|calculate|turn|switch|describe|recommend|suggest|pick|choose|fix|install|download|print|save|edit|email|text|message|ask|figure|run|close|fill|sort|plan|prepare|build|design|use|take|bring|do|see|know|have|need|go|say'
const BARE = new RegExp(`^(?:(?:okay|ok|so|and|please|um|uh|like|hey|yeah|alright)[\\s,.]+)*(?:(?:can|could|would|will) (?:you|i|we)|i (?:want|need|would like|wanted)(?: you)?(?: to)?|i'd like(?: you)?(?: to)?|please|let's|(?:can you |could you )?help me)(?: (?:please|just|quickly|also))*(?: to)?(?: (?:${DO}))(?: (?:me|up|for|out|down|us|to))*(?: (?:u*[hm]+u?m*|one|on|a|an|ums?|oh|bump|and))?\\W*$`, 'i')
const bare = (t) => BARE.test(t.trim())
// "Look up" and "Remind me", said right after the name.
const ONLY = new RegExp(`^(?:${DO})(?: (?:me|up|for|out|down|us|to))*\\W*$`, 'i')
// "Okay." and "Yeah." sound finished, and yet they are how people begin.
const OPENER = /^(?:(?:okay|ok|yeah|yes|yep|no|nope|oh|wow|alright|all right|right|great|good|cool|sure)[\s,.!?\u2026]*)+$/i, HELLO = /^(?:(?:hello|hi|thanks|thank you)[\s,.!?\u2026]*)+$/i
// How long the silence has to be until a request is over, in seconds behind the 0.1 s that the detector needs. The words and the tone
// ("over", from 0 to 1) decide together: when both say that it is over, the answer comes fast. When both say that it goes on, there is
// time to think. Without the tone the words decide alone. THINK: somebody is looking for words, and "um" is never sent.
// "Answers": the voice has just spoken, so "yes" is a whole reply.
const THINK = 6
function patience(text, over, answers = false) {
  const t = text.trim(), open = unfinished(t) || (!answers && ONLY.test(t)), closed = /[.!?]$/.test(t)
  if (OPENER.test(t)) return answers ? 0.9 : 3
  if (HELLO.test(t)) return 1.2
  if (hesitates(t)) return THINK
  if (hangs(t)) return 4.5
  if (bare(t)) return answers ? 1.4 : over > 0.9 ? 2.8 : 4
  if (names(t)) return over > 0.9 ? 2.8 : 4
  if (!open && goesOn(t)) return over === undefined || over > 0.8 ? 1.8 : 3
  if (over === undefined) return open ? 3 : closed ? 0.9 : 1.3
  if (open) return over > 0.9 ? (closed ? 1.6 : 2.4) : 4
  if (closed) return over > 0.8 ? 0.7 : over > 0.4 ? 1.1 : over > 0.1 ? 2 : 2.6
  return over > 0.8 ? 0.9 : over > 0.4 ? 1.4 : over > 0.1 ? 2.6 : 4
}
// The microphone can hear the voice itself. Then most of the words stand in what is being said, in the same order. A person who talks
// about the answer uses some of its words too, but not in a row.
function echo(text, said) {
  const list = (x) => aloud(x).toLowerCase().match(/[\p{L}\p{N}']+/gu) || [], all = list(text), pairs = new Set(), his = list(said)
  if (all.length < 2) return all.length > 0 && his.includes(all[0])
  for (let i = 1; i < his.length; i++) pairs.add(his[i - 1] + ' ' + his[i])
  return all.filter((w, i) => pairs.has(all[i - 1] + ' ' + w) || pairs.has(w + ' ' + all[i + 1])).length / all.length >= 0.6
}
// Mostly the same letters: speech to text writes "searching" and "search" for the same sound.
function near(a, b) {
  if (a === b) return true
  const long = Math.max(a.length, b.length)
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > long * 0.34) return false
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next }
  return row[b.length] <= long * 0.34
}
// How many of the first words are the voice's own. They have to stand in a row in what it said, but one may be missing or written badly.
// A single word that fits behind one that does not is only chance: "and make it short" is not "and carries it into the house".
// "No" and "stop" that it did not say come from the person.
const THEIRS = /^(?:no|nope|yes|yeah|yep|stop|wait|not|dont|never)$/
function own(all, his) {
  let row = Array(his.length + 1).fill(0).map((_, at) => ({ score: 0, same: 0, run: 0, at })), best = { score: 0, n: 0 }
  for (let i = 1; i <= all.length; i++) {
    const next = [{ score: i > 1 || THEIRS.test(all[0]) ? -Infinity : -1, same: 0, run: 0 }]
    for (let j = 1; j <= his.length; j++) {
      const hit = near(all[i - 1], his[j - 1]), bad = THEIRS.test(all[i - 1]) ? 9 : 1, a = row[j - 1], b = row[j], c = next[j - 1]
      next[j] = [{ score: a.score + (hit ? 1 : -bad), same: a.same + hit, run: hit ? a.run + 1 : 0, at: a.at, hit }, { score: b.score - bad, same: b.same, run: 0, at: b.at }, { score: c.score - 0.6, same: c.same, run: c.run, at: c.at }].reduce((x, y) => (y.score > x.score ? y : x))
      const x = next[j]
      if (x.score < -1) next[j] = { score: -Infinity, same: 0, run: 0 }
      else if (x.hit && x.run > 1 && (x.same >= 3 || (x.same === 2 && i === 2 && (all[0] + all[1]).length >= 14)) && x.same / i >= 0.6 && x.score >= best.score) best = { score: x.score, n: i, same: x.same, at: x.at }
    }
    row = next
  }
  return best
}
// "214" may be heard as "two hundred five", so a number is one word, and every number is like every other.
const COUNTS = /^[^\p{L}\p{N}]*(?:\d[\d.,:]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\w+)?|hundred|thousand|million)\b[^\p{L}\p{N}]*(?: |$)/iu
const counts = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).reduce((all, w) => (COUNTS.test(w) && all.length && COUNTS.test(all.at(-1)) && !/[.!?,]$/.test(all.at(-1)) ? all.with(-1, all.at(-1) + ' ' + w) : [...all, w]), [])
// What the person said, without the words of the voice that the microphone caught before it. "Back": also those behind it.
// "I apologize, sir, after the extensive. Alright, let's do it." is "Alright, let's do it." when the voice was just saying the first part.
// The person may take up its words too: "The air outside is too cold for that." So its own words are taken out where there is a sentence
// end between them and the rest, where they are the beginning of one of its sentences, or where they are many.
function person(text, said, back = false) {
  const key = (w) => (COUNTS.test(w) ? '#' : w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')), ends = (w) => /[.!?]$/.test(w), theirs = (w) => THEIRS.test(key(w)), all = counts(String(text)), spoken = counts(aloud(said)), his = spoken.map(key)
  const { n, same, at } = own(all.map(key), his)
  let rest = all.slice(n)
  // The end of its sentence, written badly.
  const end = n ? rest.slice(0, 2).findIndex(ends) : -1, cut = end >= 0 && end < rest.length - 1 && !rest.slice(0, end + 1).some(theirs)
  if (cut) rest.splice(0, end + 1)
  const sure = !n || cut || ends(all[n - 1]) || same >= 5 || [0, 1].some((k) => at === k || (at > k && ends(spoken[at - k - 1])))
  if (back) { const tail = own(rest.map(key).reverse(), his.toReversed()).n; if (tail === rest.length || ends(rest.at(-tail - 1))) rest.length -= tail }
  // Written so badly that a few words are left over: that is still only the voice.
  if (!rest.length || (all.length > 2 && rest.length < 4 && !rest.some(theirs) && echo(text, said))) return ''
  return (sure ? rest : all).join(' ')
}
// Two parts of one request with a pause between them. The dot behind the first one was only the pause, and so was the "um".
function glue(a, b) {
  a = a.trim()
  b = b.trim()
  while (hangs(a) && a !== a.replace(HANGS, '')) a = a.replace(HANGS, '').trim()
  if (bare(a)) a = a.replace(/ (?:u*[hm]+u?m*|ums?|oh|bump)\W*$/i, '')
  if (!unfinished(a) && !bare(a) && !ONLY.test(a)) return (a + ' ' + b).trim()
  return (a.replace(/[\s,.!?\u2026-]+$/, '') + ' ' + b.replace(/^(?:To|The|A|An|And|Or|But|How|What|Where|When|Why|Who|If|In|On|At|For|From|With|My|Your|Some|About|It|That|This|Which|Of)\b/, (w) => w.toLowerCase())).trim()
}
module.exports = { idle, offers, echoes, claims, stays, orders, another, stale, remarks, choices, repeats, retold, points, patience, STYLE, units, system, plain, sayable, sentences, numbers, opened, lead, heard, recital, missing, wantsAll, whether, apart, self, reads, checked, opening, spoken, aloud, LONG, size, pieces, enough, onward, unfinished, bare, hesitates, nod, bye, echo, person, glue, count }
