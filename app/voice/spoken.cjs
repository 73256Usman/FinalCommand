'use strict'
// What is said aloud. The full answer stands on the screen, and the voice tells it the way a person would:
// the result first, everything important, no lists. What it says is checked against the answer before anybody hears it.
const manner = require('./manner.cjs'), { STYLE } = manner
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
// What a picture, a table or code would sound like helps nobody, so only their place is kept.
function plain(answer) {
  return String(answer || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '\n(code, on the screen)\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '(picture, on the screen)')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
// Taken as it is, without the marks that only a screen needs.
const sayable = (t) => plain(t).replace(/\((?:code|picture), on the screen\)/g, '').replace(/^\s*\|.*$/gm, '').replace(/^\s*(?:#+|[-*•]|\d+[.)])\s+/gm, '').replace(/(?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu, ' ').replace(/[*_`#~]+/g, '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/[ \t]+/g, ' ').replace(/ ?\n+ ?/g, '\n').trim().replace(/(?<=[\p{L}\p{N})%"'\u201d])\n/gu, '.\n')
// "Mr. Wayne", "3.5" and "e.g. this" do not end a sentence.
function sentences(text) {
  const out = []
  let from = 0
  for (const m of text.matchAll(/[.!?\u2026]+["')\u201d]*(?=\s|$)|\n/g)) {
    const end = m.index + m[0].length, part = text.slice(from, end)
    if (m[0] !== '\n' && /(?:\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|approx|No)|\b[a-z]\.[a-z]|(?:^|\s)[A-Z])\.$/.test(part)) continue
    if (/[\p{L}\p{N}]/u.test(part)) out.push(part.trim())
    from = end
  }
  if (/[\p{L}\p{N}]/u.test(text.slice(from))) out.push(text.slice(from).trim())
  return out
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
// A voice reads letters, not signs: "31\u00b0F" and "9 GB" are written out before it gets them.
const SIZES = { KB: 'kilobyte', MB: 'megabyte', GB: 'gigabyte', TB: 'terabyte', KiB: 'kibibyte', MiB: 'mebibyte', GiB: 'gibibyte', TiB: 'tebibyte' }, MONEY = { $: 'dollar', '\u20ac': 'euro', '\u00a3': 'pound' }
const many = (n, word) => (n === '1' ? word : word + 's')
// Of a path only the name at its end is said.
const aloud = (text) => String(text)
  .replace(/(?:\b[A-Z]:[\\/]|(?<![\w.:/\\])[~.]{0,2}[\\/])(?:[^\s\\/"'`,;:]+(?: [^\s\\/"'`,;:]+){0,3}[\\/])+(?=[^\s\\/])/gi, '').replace(/\b[A-Z]:[\\/](?=\w)/gi, '')
  .replace(/([$\u20ac\u00a3]) ?(\d+(?:[.,]\d+)*)( (?:thousand|million|billion|trillion))?/gi, (_, sign, n, big = '') => `${n}${big} ${big ? MONEY[sign] + 's' : many(n, MONEY[sign])}`)
  .replace(/(\d) ?\u00b0 ?[CF]?\b/g, '$1 degrees').replace(/\u00b0 ?[CF]?/g, ' degrees')
  .replace(/(\d) ?%/g, '$1 percent')
  .replace(/(\d+(?:[.,]\d+)*) ?([KMGT]i?B)\b/g, (_, n, u) => `${n} ${many(n, SIZES[u])}`)
  .replace(/\b([A-Z]):(?:[\\/]+)?(?=[\s,.!?]|$)/g, '$1')
  .replace(/(?<=\w)\.(?=(?:com|org|net|gov|edu|io|dev|ai|py|js|cjs|mjs|ts|tsx|jsx|css|html?|json|xml|yml|yaml|toml|ini|txt|md|csv|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|mp[34]|wav|zip|exe|dll|bat|ps1|sh|log|db|sql|java|cpp|cs|go|rs|rb|php)\b)/g, ' dot ')
  .replace(/ ?& ?/g, ' and ').replace(/(?<=\d) ?[\u00d7x] ?(?=\d)/g, ' by ').replace(/(?<=\d) ?\+ ?(?=\d)/g, ' plus ').replace(/ = /g, ' is ')
  .replace(/\band\/or\b/gi, 'or').replace(/(?<=\p{L})[\\/](?=\p{L})/gu, ' or ').replace(/(\d) ?[\u2013-] ?(?=\d+ (?:percent|degrees|dollars|euros|pounds|\w+bytes))/g, '$1 to ')
// Sentences that are spoken in one breath sound like one person. Each made by itself begins at another height, and that sounds
// like a machine. So a piece for the natural voice holds as many as it can carry. Its memory ends after about 22 seconds.
function pieces(text, most = 0) {
  const all = sentences(aloud(text)).flatMap((s) => {
    const out = []
    while (s.length > 220) { const near = Math.max(s.lastIndexOf(', ', 220), s.lastIndexOf('; ', 220)), at = near > 60 ? near + 1 : Math.max(60, s.lastIndexOf(' ', 220)); out.push(s.slice(0, at)); s = s.slice(at).trim() }
    return s ? [...out, s] : out
  }), out = []
  for (const s of all) if (out.length && out.at(-1).length + s.length < most) out[out.length - 1] += ' ' + s; else out.push(s)
  // A last word alone would sound lost.
  if (most && out.length > 1 && out.at(-1).length < 25 && out.at(-1).length + out.at(-2).length < most + 30) out.splice(-2, 2, out.slice(-2).join(' '))
  return out
}
// Said instead of a request: it ends the talk and is not sent.
const enough = (text) => /^(?:please )?(?:stop|be quiet|quiet|shut up|enough|never ?mind|cancel|that's all|that is all|nothing|forget it)(?: please)?$/i.test(String(text).replace(/[.!?,\u2026]+/g, ' ').replace(/\s+/g, ' ').trim())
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
const OPEN = /(?:^|\s)(?:and|or|but|the|a|an|to|of|for|with|in|on|at|from|my|your|because|if|about|what's|how|who|where|when|which|so|then|than|as|into|between|every|some|any|can|could|would|will|should|tell me|show me|can you|could you|would you|will you|(?:you|me|could|can|^)[\s,]*please|i|i'm|it's|we|(?:that|and|or|but|so|if|because) (?:maybe|perhaps)|i was (?:just )?(?:thinking|wondering))[,.?!\u2026]*$/i
const ENDS = /(?:^|\s)(?:is|are|was|that|what|like|you|me|they|he|she)[,.!\u2026]*$/i
// "Tell me what the capital of Australia is."
const WHOLE = /\b(?:what|who|where|which|how|when|why|whose) (?!i )(?:[\w'-]+ )+(?:is|are|was)[.!]*$/i
const unfinished = (t) => { t = t.trim(); return !/[\p{L}\p{N}]/u.test(t) || /[,\u2026-]$/.test(t) || (OPEN.test(t) && !/(?:^|\b(?:please|you|to|then|and|just) )(?:turn|switch|log|sign|zoom|plug|put|keep|leave)\b.{0,30}\b(?:on|in)\W*$/i.test(t)) || (ENDS.test(t) && !/^(?:(?:what|how)\b.*\blike|.*\bhow are you)\W*$/i.test(t) && !/\b(?:thank|love|about|for|with|to) (?:you|me)\W*$/i.test(t) && !WHOLE.test(t)) }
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
// Two parts of one request with a pause between them. The dot behind the first one was only the pause, and so was the "um".
function glue(a, b) {
  a = a.trim()
  b = b.trim()
  while (hangs(a) && a !== a.replace(HANGS, '')) a = a.replace(HANGS, '').trim()
  if (bare(a)) a = a.replace(/ (?:u*[hm]+u?m*|ums?|oh|bump)\W*$/i, '')
  if (!unfinished(a) && !bare(a) && !ONLY.test(a)) return (a + ' ' + b).trim()
  return (a.replace(/[\s,.!?\u2026-]+$/, '') + ' ' + b.replace(/^(?:To|The|A|An|And|Or|But|How|What|Where|When|Why|Who|If|In|On|At|For|From|With|My|Your|Some|About|It|That|This|Which|Of)\b/, (w) => w.toLowerCase())).trim()
}
module.exports = { patience, STYLE, units, system, plain, sayable, sentences, numbers, checked, opening, spoken, aloud, pieces, enough, unfinished, bare, hesitates, nod, bye, echo, glue, count }
