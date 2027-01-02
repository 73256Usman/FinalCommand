'use strict'
// Answers that sound sure but are guesses. Three things are settled before the model answers:
// sums, also those hidden in words, are calculated by the app, a file named in the question is opened first, and for a question
// about a fact the model's own certainty is measured. Everything else is answered without a delay.
const fs = require('node:fs')
const path = require('node:path')

const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const FILE = /(?<![\w\\/:.@])((?:[\w-]+[\\/])*[\w-]+(?:\.[\w-]+)*\.(?:jsonl?|ndjson|csv|tsv|txt|md|html?|css|jsx?|cjs|mjs|tsx?|py|sql|xml|ya?ml|ini|toml|log|pdf|docx?|xlsx?|pptx?))\b/gi

// ---- Exact arithmetic ----
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a }
const frac = (n, d = 1n) => { if (!d) throw Error('zero'); const g = gcd(n, d) || 1n; return d < 0n ? { n: -n / g, d: -d / g } : { n: n / g, d: d / g } }
function number(s) {
  const [whole, part = ''] = s.replaceAll(',', '').split('.')
  return frac(BigInt((whole || '0') + part), 10n ** BigInt(part.length))
}
function evaluate(source) {
  const parts = source.match(/\d[\d,]*(?:\.\d+)?|\.\d+|[()+\-*/^%]/g) || []
  let at = 0, alone
  const factor = () => {
    const p = parts[at++]
    let v
    if (p === '-') { v = factor(); return frac(-v.n, v.d) }
    if (p === '(') { v = sum(); if (parts[at++] !== ')') throw Error('bracket') }
    else if (/\d/.test(p || '')) v = number(p)
    else throw Error('number')
    while (parts[at] === '%') { at++; v = frac(v.n, v.d * 100n) }
    if (parts[at] === '^') {
      at++
      const e = factor()
      if (e.d !== 1n || e.n < 0n || e.n > 200n) throw Error('power')
      v = frac(v.n ** e.n, v.d ** e.n)
    }
    return v
  }
  const product = () => {
    let v = factor(), more = false
    while (parts[at] === '*' || parts[at] === '/') {
      const op = parts[at++], w = factor()
      v = op === '*' ? frac(v.n * w.n, v.d * w.d) : frac(v.n * w.d, v.d * w.n)
      more = true
    }
    alone = !more
    return v
  }
  const sum = () => {
    let v = product()
    // "200 + 10%" is ten percent of the 200. "20% + 5%" is a plain sum.
    const rate = parts[at - 1] === '%'
    while (parts[at] === '+' || parts[at] === '-') {
      const op = parts[at++]
      let w = product()
      if (!rate && alone && parts[at - 1] === '%') w = frac(v.n * w.n, v.d * w.d)
      v = frac(op === '+' ? v.n * w.d + w.n * v.d : v.n * w.d - w.n * v.d, v.d * w.d)
    }
    return v
  }
  const v = sum()
  if (at !== parts.length) throw Error('rest')
  return v
}
function show({ n, d }) {
  const minus = n < 0n ? '-' : ''
  if (n < 0n) n = -n
  const scale = 10n ** 10n
  const scaled = (n * scale * 2n + d) / (d * 2n)
  const rest = String(scaled % scale).padStart(10, '0').replace(/0+$/, '')
  return { value: minus + scaled / scale + (rest ? '.' + rest : ''), exact: (n * scale) % d === 0n }
}
// "The square root of 16 + 9", "half of 10 + 2" and "negative 3 + 5": the word in front changes what the signs say.
const WRAPS = /(?<![a-z])(?:(?:roots?|logarithm|log|factorial|reciprocal|inverse|opposite|negative|absolute value|average|mean|median|half|halves|thirds?|quarters?|fourths?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?|hundredths?|double|twice|triple|squares?|cubes?|percent(?:age)?|remainder|modulus|sine|cosine|tangent)\s+of|(?:sqrt|cbrt|ln|log|sin|cos|tan|abs|roots?|double|twice|triple|thrice|half|negative)(?:\s+of)?)\s*$|[√∛∜±]\s*$/
// "3 + 4 factorial", "3 + 4 dozen", "6 + 3 over 3", "4 + 2 times three", "3 + 4 all squared" and "3 + 4 then doubled": the sum goes on in words.
// "The sum of 3 + 4 and 5" and "divide 3 + 4 by 7" have one more number. "To 2 decimals" only says how to write the result.
const GOES_ON = /^\s*(?:[+*/^]\s*[a-z(]|-\s*(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|itself|pi)\b|,?\s*(?:factorial|hundred|thousand|million|billion|trillion|dozen|mod(?:ulo)?|over|halves|thirds|quarters|fourths|fifths|sixths|sevenths|eighths|ninths|tenths|hundredths|thousandths|raised|negative|doubled|tripled|halved)\b|to the (?!nearest)|all\s*(?:[+*/^-]|over\b|to the\b|raised\b)|,?\s*(?:and )?then\s*(?:[+*/^-]|\w+ed\b|add|subtract|multipl|divid|double|triple|halve|square|cube)|(?:and|to|from|by|with|into)\s+\(?-?\d[\d.,]*(?![\d.,]|\s*(?:decimal|place|digit|dp\b|d\.p|sig|s\.f)))/
// The sum in a short question, written in words or signs. A date or a version number is not a sum.
function sum(ask) {
  if (ask.length > 300) return null
  const line = ask.toLowerCase()
    .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d+(?:\.\d+){2,}\b/g, ' _ ')
    // "150 times 20 percent" is 30. Without its last word it would be 3000.
    .replace(/(\d)\s*(?:percent|per cent|pct)\b/g, '$1%')
    .replace(/(\d)\s*%\s*(?:of)\s*(?=[\d(])/g, '$1% * ')
    .replace(/\b(?:times|multiplied by)\b|[×·]|(?<=\d\s*)x(?=\s*\d)|\*(?!\*)/g, '*')
    .replace(/\bdivided by\b|÷/g, '/').replace(/\bplus\b/g, '+').replace(/\bminus\b|[−–]/g, '-')
    .replace(/\b(?:to the power of)\b|\*\*/g, '^').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3')
  const found = (line.match(/[(\-]?\s*\(*\d[\d\s.,()+\-*/^%]*/g) || [])
    .map((s) => s.trim().replace(/[.,\s+\-*/^(]+$/, ''))
    .filter((s) => /[\d)%]\s*[+\-*/^]\s*[\d(.-]/.test(s))
  if (found.length !== 1) return null
  const [source] = found
  // "A tip of 15-20 percent" is a range, also in "15-20 percent of 80".
  const range = /(?<![\d.)%])(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)%/.exec(source)
  if (range && +range[1] < +range[2]) return null
  const at = line.indexOf(source), before = line.slice(0, at), behind = line.slice(at + source.length)
  // Half of "8:30", "6e23" or "CVE-2024-3094", the "2 - 14" of "3x^2 - 14x", and a comma that may be a decimal point.
  if (/\d[:e]$|\^\s*$/.test(before) || /^[a-z](?![a-z])/.test(behind) || (/^-/.test(source) && /[a-z]$/.test(before)) || /^[:e]\d/.test(behind) || /,(?!\d{3}(?!\d))/.test(source)) return null
  // "The 50-30-20 rule", "a 2x4" and "9/11" are names. "12x12 please" and "how much is 3x4x5 cm" are sums.
  const told = /\b(?:how much is|calculate|compute|solve)\s*$/.test(before)
  if (/^\d+(?:[-/]\d+)+$|^\d+(?:\*\d+)+$/.test(source) && !ask.includes('*') && (/\b(?:an?|the)\s*$/.test(before) || (/^\s*(?!please|pls|plz|thanks|thx)[a-z]/.test(behind) && !(told && /\*/.test(source))) || (!told && /^(?:9\/11|24\/7)$/.test(source)))) return null
  const asks = /\b(?:what(?:['’]?s| is| are)?|how much|calculate|compute|work out|solve|result|equals?)\b|=/.test(line)
  const signs = source.replace(/[^+\-*/^]/g, '')
  // "24/7", "2020-2024" and "3-5 pages" are no sums unless the question asks for one.
  if (!asks && !/[*^]/.test(signs) || /^\d+\s*[-/]\s*\d+$/.test(source) && !/\d\s+[-/]\s+\d/.test(source) && !new RegExp('^\\W*(?:what(?:[\'’]?s| is)?|calculate|compute|solve|how much is)?\\s*' + source.replace(/[^\w\s]/g, '\\$&') + '\\s*[=?.!]*\\s*$').test(line)) return null
  // Only a part of what is asked: its result alone would be passed on as the answer. "Add 5 to 3 * 4" and "ten times 3 + 2" begin before the signs.
  if (WRAPS.test(before) || /[a-z)]\s*[+*/^]\s*$|\d\s*(?:to|from|by|and|with|into)\s+$/.test(before) || GOES_ON.test(behind)) return null
  try {
    const { value, exact } = show(evaluate(source))
    return value.length > 400 ? null : { source: source.replace(/\s+/g, ' '), value, exact }
  } catch {
    return null
  }
}

// ---- Questions about a fact ----
const lookup = require('./look-up.cjs')
const FACT = /^(?:(?:hey|hi|ok|so|and|please|pls|quick question|can you|could you|do you know)[,:]?\s+)*(?:tell me\s+)?(?:who|whos|whom|whose|when|where|wheres|which|what|whats|what['’]s|who['’]s|where['’]s|how (?:many|old|tall|long|far|big|large|high|deep|heavy|fast|hot|cold|much)|why (?:did|was|were|is|are|does|do)|did|was|were|is|are|does|has|(?:give|show|tell) me (?:the |a |an )?(?:main |key |short )?(?:findings?|summary|facts?|history|plot|story|date|biography|definition|details)|(?:summari[sz]e|explain|describe|define) (?:the|what)|tell me about|about)\b/i
// Opinion, writing and anything about this person, computer or chat has no single known answer.
const OPEN = /\b(?:i|me|my|mine|we|us|our|ours|you|your|yours|here|this|these|best|better|worst|good|nice|should|could|would|ideas?|suggest\w*|recommend\w*|think|opinion|favou?rite|write|draft|create|make|build|design|translate|rewrite|fix|pros and cons|advantages|differences?|compare|versus|vs|how (?:do|can|to)|folder|files?|disk|drive|desktop|downloads?|clipboard|today|tomorrow|yesterday|tonight|now|weather|news|latest|current(?:ly)?)\b/i
// These speak against a fact only where no name and no year says what is meant: "the current record label of the singer of Edge of Seventeen".
const SOFT = /\b(?:my|this|these|best|better|worst|good|nice|should|could|would|advantages|differences?|compare|versus|vs|today|tomorrow|yesterday|tonight|now|weather|news|latest|current(?:ly)?)\b/gi
// "In the late 1950s, she created a new type of performance named what?": the word that asks can stand anywhere before the question mark.
const ASKED = /\b(?:who|whom|whose|when|where|which|what|how (?:many|old|tall|long|far|big|large|high|deep|heavy|fast|hot|cold|much))\b/i
// "Can you tell me the full name of the author of this thesis?" has no word that asks. It counts only behind several clues to one public thing.
const TELL = /^\W*(?:(?:so|and|please|can you|could you)[,:]?\s+)*(?:(?:tell|give) me|name|identify)\s+(?:the|its|his|her|their)\s+(?:[\p{L}-]+\s+){0,2}?(?:name|title|author|identity|year|date|city|town|country|place)\b/iu
const TASK = /^\W*(?:please\s+)?(?:write|draft|create|make|build|design|translate|rewrite|fix|reply|correct|improve|shorten|turn|convert|add|remove|change|summari[sz]e)\b/i
const NAMED = /\b[\w$]+(?:\.[\w$]+)+\s*(?:\(\))?|\b\w+\(\)|["“][^"”]{4,}["”]/
const BACK = /\b(?:it|its|that|those|he|she|they|his|her|hers|their|theirs|him|them|there)\b/i
const LEANS = new RegExp(BACK.source + '|^\\W*(?:(?:ok|okay|so|well|yes|yeah|no)\\W+)*(?:and|but|then)\\b', 'i')
function factual(given) {
  // A lead-in and "end with one line: Answer: ..." are no part of the question, see look-up.cjs.
  const ask = lookup.core(given)
  // "US" is a country and not a word for this person.
  const line = lookup.abroad(ask.trim())
  if (!line || line.length > 1200 || given.match(FILE) || line.includes('```') || /[a-z]:[\\/]|https?:|(?:^|\s)[\\/~]\w/i.test(line)) return false
  const list = lookup.parts(line), end = lookup.final(list), last = (lookup.asks(end) || list.length === 1 || end !== list.at(-1) ? end : list.findLast(lookup.asks) || '').replace(lookup.LEAD, ''), chain = lookup.chained(line)
  if (lookup.story(line) || lookup.problem(line) || (list.length > 1 && list.some((s) => TASK.test(s))) || (line.length > 300 && !chain)) return false
  // "Name of the landmark based on the following details" and "I am searching for the name of a museum that ..." ask without a question mark.
  if (!lookup.asks(last) && lookup.clued(line)) return true
  const bare = last.replace(/^(?:(?:hey|hi|ok|so|and|please|pls|can you|could you|do you know|tell me|give me|show me)[,:]?\s+)*/i, '')
  // "Compare USB4 vs Thunderbolt 4 minimum speed" is a question about facts, also without a word that asks.
  // It may go on with "and tell me which release is newer", which is no word about the person.
  const sided = lookup.specs(last)
  const said = chain || sided || lookup.names(last).length || lookup.years(last).length ? (sided ? bare.replace(/\b(?:tell|give|show) me\b/gi, ' ') : lookup.worked(line) ? bare.replace(lookup.ANYONE, ' ') : bare).replace(SOFT, ' ') : bare
  // A named function, paper or product can be checked even inside "how do I use …". The "2.1" of "HDMI 2.1" is no such name.
  if (NAMED.test(line) && line.length <= 300 && !(sided && !OPEN.test(said))) return /\b(?:how|what|who|when|where|which|why|findings|summary|explain|describe)\b/i.test(line)
  return (FACT.test(last) || (lookup.asks(last) && ASKED.test(last)) || sided || (TELL.test(last) && lookup.clued(line))) && !OPEN.test(said)
}
// "When was the tower built and who paid for it" names what "it" is. "When did he die" does not.
const PLAIN = /^(?:who|whos|whom|whose|when|where|wheres|which|what|whats|how|why|did|do|does|was|were|is|are|has|have|had|the|a|an|of|in|on|at|to|for|by|from|with|and|or|but|so|please|tell|give|show|me|about|many|much|old|tall|long|far|big|large|high|deep|heavy|fast|s)$/i
function named(ask) {
  const at = ask.search(BACK)
  if (at < 0) return true
  const front = ask.slice(0, at)
  const words = (front.match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !PLAIN.test(w)).length
  return words > 1 || (words === 1 && /\S\s*(?:,|;|\band\b|\bbut\b)/i.test(front))
}
const LIMIT = -0.5
// A script opens an attached file by its plain name: the app puts in where the copy lies, see typed-names.cjs.
const table = (tables, folder) => `What is attached ${tables.every((t) => t.among) ? 'holds a table' : 'is a table'}. ` + 'Do not count, add up or compare its rows yourself, not even in your thoughts. Work it out with one run_python script first. It may open these by the names given here:\n' +
  require('./table-copy.cjs').about(tables, require('./long-request.cjs').keepAs, (n) => !fs.existsSync(path.join(folder || '.', n))) +
  '\nKeep only the rows that the question is about, such as one month, one name or one state. Take every number out of the rows by the name of its row and column, and never type one in yourself' + (tables.some((t) => t.among) ? ', unless it only stands in the text around the table' : '') + '. Print what the answer needs with a label, and answer from that.'
const PICTURE = 'The picture holds the figures. Read each exact number off it, with the quantity and the price of every line, type them into one run_python script, and let it work out every subtotal, tax, average, percentage and total that is asked for. Print each result with a label, and answer from that. Never add or multiply figures from a picture in your head, not even in your thoughts.'
const PART = 'Of an attached file only some lines are quoted here, so nothing can be counted, added up, compared or ruled out from them. Read the whole readOnlyCopy with run_python first, and answer from what the script prints.'
// "What did I buy before the Air Fryer?" needs no count, and the lines picked by its words may leave out the one that says it.
const REST = 'Of an attached file only some lines are quoted here. If they show the answer, give it. If they do not, the rest of the file may: search the whole readOnlyCopy with grep, with several words for the same thing, or read it with run_python. Only after that say that something is not mentioned or not there.'
// A question about what one short text file says. The app opens it at once, so the model answers from the
// text and never from the file's size or name.
const OTHER = /\b(?:rename|delete|remove|move|copy|zip|convert|write|create|save|edit|change|fix|update|add|replace|run|execute|install|send|e-?mail|translate|export|bytes?|kb|mb|file ?size|big is (?:the|this) file|modified|encoding|lines?|rows?)\b/i
// "Turn resume_notes.txt into a Word resume": the whole text goes into the new file. A model that writes the script first guesses how the
// text is laid out, and fills the holes with a job title and a phone number of its own.
const AWAY = /\b(?:rename|delete|remove the file|move|zip|compress|run|execute|install|encoding|base64|encrypt|hash)\b/i
function whole(ask, unread, names, folder) {
  const others = names.filter((n) => n !== unread[0] && fs.existsSync(path.resolve(folder, n)))
  if (unread.length !== 1 || others.length || ask.length > 1500 || AWAY.test(ask) || !/\.(?:txt|md|markdown)$/i.test(unread[0]) || !require('./source-text.cjs').TURNS.test(ask)) return
  try { const { size } = fs.statSync(path.resolve(folder, unread[0])); return size > 0 && size <= 12000 ? unread[0] : undefined } catch {}
}
function opens(ask, unread, names, folder) {
  const made = whole(ask, unread, names, folder)
  if (made) return made
  if (unread.length !== 1 || names.length !== 1 || ask.length > 300 || OTHER.test(ask) || !/\?|\b(?:who|whose|when|where|which|what|whats|how|why|summari[sz]e|tell me|give me|find|does|is|are|was)\b/i.test(ask)) return
  const file = path.resolve(folder, unread[0])
  if (!/\.(?:txt|md|log|html?|xml|ya?ml|ini|toml)$/i.test(file)) return
  try { return fs.statSync(file).size <= 24000 ? unread[0] : undefined } catch {}
}
// How sure the model is, read from its own word probabilities in one short sentence without its rules and tools. Known facts come out near 0, invented
// ones clearly lower. Returns undefined when it could not be measured.
// Only the words count that the question, or the answer before it, does not hold already, each with all of its pieces. A model writes "The mayor of
// Dayton, Ohio in 1974 was" without any doubt, and only the name behind it is made up.
// Tried on 2026-12-30 with the model of the setup and 140 questions, half of them about things that are made up or hardly known. With two sentences and the
// mean of all their pieces, 8 of 71 known facts were looked up for nothing, and 12 of 69 wrong answers were not noticed. Now it is 4 and 2, and the model
// writes 17 pieces instead of 42.
const folded = (w) => letters(w).replace(/[^\p{L}\p{N}]+/gu, '')
function sureness(ask, list) {
  const words = [], mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, asked = new Set(ask.split(/\s+/).map(folded))
  for (const { token = '', logprob } of list) {
    if (words.length && !/^\s|^[^\p{L}\p{N}]*$/u.test(token)) { words.at(-1).text += token; words.at(-1).sum += Math.max(logprob, -6) }
    else words.push({ text: token, sum: Math.max(logprob, -6) })
  }
  const told = words.filter((w) => folded(w.text) && !asked.has(folded(w.text)))
  return mean((told.length ? told : words).map((w) => w.sum))
}
// What it does not know, it takes for something that does not exist: it was sure that there is no command "git maintenance". So a denial is no knowledge.
const DENIED = /\b(?:do|does|did)(?: not|n['’]t) exist\b|\bnever existed\b|\bthere (?:is|was|are|were)(?: no|n['’]t (?:an?|any)) (?:[`"“*]|(?:[\w-]+ ){0,4}(?:such|named|called|titled|known|record|evidence)\b)|\b(?:is|are|was|were)(?: not|n['’]t) (?:an? (?:[\w-]+ )?)?(?:real|recogni[sz]ed|known|standard|built-in|valid|official|established)\b|\b(?:do|does)(?: not|n['’]t) have (?:an?|any) (?:[`"“*]|(?:[\w-]+ ){0,2}(?:function|method|command|property|feature|option)\b)/i
async function certainty(engine, ask, before, signal) {
  const speed = engine.truthSpeed || 60
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0, logprobs: true, top_logprobs: 1, cache_prompt: true,
    // About one second at most, also on a slow computer.
    max_tokens: Math.max(16, Math.min(48, Math.round(speed))),
    messages: [{ role: 'system', content: 'Answer with the plain fact in one short sentence.' }, ...before, { role: 'user', content: ask.trim() }],
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(6000)]))
  const seen = reply?.timings?.predicted_per_second
  if (seen > 0) engine.truthSpeed = seen
  const list = reply?.choices?.[0]?.logprobs?.content || []
  if (list.length < 2) return
  const sure = sureness([...before.map((m) => m.content), ask].join(' '), list)
  return DENIED.test(reply.choices[0].message?.content || '') ? Math.min(sure, 2 * LIMIT) : sure
}

// A question about the past has one answer for good, so it is only looked up where the model is not sure of it.
const past = (ask) => factual(ask) && /\b(?:was|were|did|had)\b/i.test(ask) && !/\b(?:last|latest|recent|current|this)\b/i.test(ask)
// Somebody who talks waits in silence, so the questions about a request are asked while the pause behind it is still running. Those behind the first one
// only where they will be asked: whether a wrong step is dangerous, and else how sure the model is of a fact that stands on its own and needs no look.
const soon = (engine, ask) => require('./need.cjs').soon(engine, ask, async (kind, signal) => {
  const n = require('./need.cjs'), known = !kind, web = kind === 'web'
  if (!(known || web) || ask.length >= 1200) return
  const danger = n.acts(ask) ? await n.danger(engine, ask, signal) : ''
  return { danger, sure: !danger && (known || past(ask)) && factual(ask) && !BACK.test(ask) && !lookup.chained(ask) ? await certainty(engine, ask, [], signal) : undefined }
})

const note = (s) => ({ role: 'user', content: '<system-reminder>' + s + '</system-reminder>' })
const PAGE = 'This request is about a page that is open in web_browser. Do everything on it with web_browser: click, type and choose with the numbers in square brackets, and open lists or further pages until you have seen all of it. After each step, read what the page says now. Report only what it really shows. If something does not work, look at action "errors", and at action "size" for phones. Only the person types passwords and codes: if a sign-in is needed, say so.'
const ONWARD = 'This question goes on with a page that was read before. Of a long page, only its two ends are left above. So the app has looked at all of it once more for this question, and the result shows what it found. Answer from that. If the answer is not in it, look further with web_browser.'
const CHECKED = 'web_browser has tried out the page of this request. Explain each fault it found: the cause, and the exact line that fixes it. Look further with web_browser if something the person named is not covered. If the source of the page is in the project, read it before you change it. Otherwise give only the lines to change. Never write out a page or a file that you have not seen.'
const LOOK = 'This request needs a look or an action outside this chat. Start with the tool that fits it. Say only what the results show, never a value from your own mind.'
const holds = ({ own, named }) => (named ? `The request names the file ${own[0]}` : `The words of this question stand together in ${own.join(' and ')}`)
const ours = (at) => `${holds(at)} of this project, so it is most likely about that. Say only what it shows, never a value from your own mind. If it does not hold the answer, do not guess one: open the group web with more_tools and look the question up there.`
// Without it the model wrote "I cannot reset your router", asked which one it is, or looked for a tool. Told that no tool reaches the device, it said that it cannot do it.
const ELSEWHERE = 'No tool is needed, and nothing has to be asked first. Tell the person the usual steps on the device itself: which buttons to press or which settings to open, in a way that fits most makes.'
const PC = 'This asks what this computer has or how it stands right now. You cannot know that, and any number from your own mind is wrong. Look at the computer first, with this_pc if you have it, otherwise with a command. Then give the values exactly as the result shows them, and only those that were asked for. If it does not show them, say so and give no estimate.'
// "What is my name and what do I do for work?" is about the person as long as nothing else is asked. "Where do I live and what is the weather there?",
// "what is my IP address" and a riddle that ends with "Who am I?" are something else.
const SELF = /\b(?:who (?:am i|i am)|where (?:do )?i (?:live|work)|where am i (?:from|based)|(?:which|what) (?:city|town|country) do i live in|what do i do for (?:work|a living|a job)|how old (?:am i|i am)|(?:what(?:['’]?s| is| are)? )?my (?:own |full |first |last )?(?:name|age|job|work|profession|occupation|employer|city|town|hobb(?:y|ies))(?:(?:,| and|, and) (?:my )?(?:name|age|job|profession|occupation|employer|city|town|hobb(?:y|ies)))*|about me)\b/gi
const AROUND = /\b(?:hey|hi|hello|ok|okay|so|and|then|please|pls|again|now|right|still|even|already|currently|what|if|do|did|can|could|you|i|have|told|tell|say|me|know|remember|recall|anything|something|everything|much|all|far|exactly|really|just|today|these|this|last|days|weeks?|years?|in|from|earlier|previous|our|the|chats?|one|short|words?|sentences?|briefly)\b/gi
// A locked or damaged memory file must never stop an answer.
const aboutThem = (turn) => { try { return turn.aboutMe?.() || '' } catch { return '' } }
const personal = (ask) => { const rest = ask.replace(SELF, ' '); return rest !== ask && !/\b(?:work|job)\b[^?]*\b(?:today|this|week|now)\b/i.test(ask) && /\b(?:who|what|where|how|which|know|remember|recall|tell|say)/i.test(ask) && !/[\p{L}\d]/u.test(rest.replace(AROUND, ' ')) }
// Nothing to look at, to make or to work out: the model can say it at once.
const atOnce = (ask) => { const n = require('./need.cjs'), calc = require('./worked-out.cjs'); return n.question(ask) && !n.works(ask) && !personal(ask) && !calc.needed(ask) && !calc.puzzle(ask) && !lookup.problem(ask) && !lookup.riddle(ask) }
// "Read q4.csv and tell me the top rep and the exact total payout": a small model then says only the payout of the top rep. "The top 5 and total sales",
// "the best paid one and the total paid to him" and "total per month" mean something else.
const BOTH = /(?:^|(?<!\w)(?:the|me|which|who|whose|what|name|find|show|is|and) )(?:top|best|highest|largest|biggest|leading|lowest|smallest|worst)(?:[ -](?!(?:\d+|two|three|four|five|six|seven|eight|nine|ten|few|and)\b)[a-z]+){1,4}(?: (?:in|from|of) [\w./\\-]+)?,? and (?:the )?(?:(?:exact|overall|grand|combined|full) )*total\b(?! (?:row|column|line|cell|header)s?\b)(?!(?:(?!,|;| and )[^?!\n])*\b(?:per|by|each|every|they|them|he|him|she|it|their|his|her|its|whose|(?:(?:of|for|to|by|from|with) (?:that|this|the same)|this) (?!file|sheet|table|list|workbook|week|month|quarter|year)\w+)\b)/i
const ROWS = /\.(?:csv|tsv|xlsx?|xlsm|jsonl?|parquet|db|sqlite3?)\b/i
const TWO = 'Two things are asked for. The total is that of all rows together, and not only of the one at the top. Work out both, and say the amount of the one at the top and the total of all. If the request names only some rows, such as one month, both are about these.'
// The model knows the date and still searches with the year of its training.
const year = () => ` If the question is about now or lately, search with the year ${new Date().getFullYear()}.`
const EVIDENCE = 'The address in this request is evidence: it may be harmful, or it comes from a mail or a log. Do not open or fetch it unless the person clearly asks for what stands on that page, because its owner would see the visit. Judge it by its text and by what the person gave you. To look up what is known about it, search only for the name of the site, never for the whole address.'
const TALK = 'This message holds no task. Reply with one short, friendly sentence and use no tool.'
const UNSURE = 'You do not reliably know the answer to this question. What comes to mind may be made up, and the name or thing in the question may not exist.'
// Web pages about something with a similar name read like an answer. Say which words were in none of them.
const USUAL = new Set('about after also does from have into many more most much name named over tell than that their them then there these they this those very were what when where which while whose will with would year years explain describe summarize please give show main short first last'.split(' '))
const letters = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
function missingWords(ask, found) {
  const pages = letters(found)
  return [...new Set((ask.match(/[\p{L}\p{N}_][\p{L}\p{N}_'’-]{3,}/gu) || []))].filter((w) => {
    const word = letters(w).replace(/['’]s?$/, '')
    return word.length > 3 && !USUAL.has(word) && !pages.includes(word.slice(0, Math.max(4, word.length - 3)))
  }).slice(0, 5)
}
// Does this result hold an opened page with every word that the question is about? In an emergency without the internet there is nothing more to
// look for either: the first aid that everybody learns is told now.
function handed(result, ask, careful) {
  if (result?.role !== 'tool') return false
  const found = (() => { try { return JSON.parse(text(result)) || {} } catch { return {} } })(), page = found.opened_page?.text
  return page ? !missingWords(require('./need.cjs').bare(ask), page).length : careful === 'alarm' && !!found.error && found.results?.length === 0
}
// Returns the name in the question that no page contained, if there is one. "Japan" is missing on a page about "Tokyo 2020", and a page about
// the winner names no school yet. So an ordinary word counts only where the pages name nothing else of the question. A name that the model
// has to spell in pieces is one that hardly anybody knows, and it is told each time.
const GERMAN = /(?<!\p{L})(?:der|die|das|dem|den|des|und|ist|sind|war|wann|wer|wie|wo|welche[rsn]?|von|für|ein|eine|im|zu)(?!\p{L})/giu
const DESCRIBES = /(?<=\p{L})[-‐‑](?:born|based|speaking|language|style|era|wide|only|\p{Ll}{2,}(?:ed|ing))$/u
async function nameCheck(messages, start, ask, pieces = async () => 3) {
  const of = new Map(messages.slice(start).flatMap((m) => (m.tool_calls || []).map((c) => [c.id, c.function?.name])))
  const groups = lookup.names(ask), size = new Map(), many = async (w) => size.get(w) ?? (size.set(w, await pieces(' ' + w)), size.get(w))
  // Every noun is written large there. One behind an article or an ending is a word and no name.
  const large = (ask.match(GERMAN) || []).length > 1, word = (g) => large && !/\s/.test(g) && new RegExp(`(?<!\\p{L})(?:der|die|das|dem|den|des|ein(?:e[mnrs]?)?|kein\\p{L}*|welche[mnrs]?|im|zum|zur|am) ${g.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}`, 'iu').test(ask)
  let last = [], pages = ''
  for (let i = start + 1; i < messages.length; i++) {
    const m = messages[i]
    if (m.role !== 'tool' || !/^(?:research_web|web_fetch|web_search)$/.test(of.get(m.tool_call_id) || '')) continue
    // The search repeats the question. That is no proof that the thing exists.
    pages += ' ' + text(m).replace(/"query"\s*:\s*"(?:[^"\\]|\\.)*"/g, '')
    last = []
    const seen = [...new Set(letters(pages).match(/[a-z]{4,}/g) || [])]
    const telling = async (g) => { if (missingWords(g, pages).length) return false; for (const w of g.match(/[\p{L}\p{N}'’-]{4,}/gu) || []) if ((await many(w)) > 1) return true; return /\s\p{Lu}/u.test(g) }
    for (const full of missingWords(ask, pages)) {
      // "German-born" and "French-speaking" describe somebody. What can be missing there is only the name in front.
      const w = full.replace(DESCRIBES, ''), group = groups.find((g) => g.includes(w))
      if (w !== full && (w.length < 4 || !missingWords(w, pages).length)) continue
      if (group && word(group)) continue
      const rare = (await many(/^[\p{Lu}\d]+$/u.test(w) ? w.toLowerCase() : w)) >= 3
      if (rare ? group || !seen.some((s) => near(letters(w), s)) : group && ((await many(w)) > 1 || /\s\p{Lu}/u.test(group))) {
        if (!rare) { let other = false; for (const g of groups) if (g !== group && (await telling(g))) { other = true; break } if (other) continue }
        last.push({ w, group })
      }
    }
    if (!last.length) continue
    const add = require('./own-notes.cjs').compared(last.map((x) => x.w))
    messages[i] = { ...m, content: typeof m.content === 'string' ? m.content + add : [...(m.content || []), { type: 'text', text: add }] }
  }
  // An ordinary word that is missing says nothing. A name inside the sentence does.
  return last.find((x) => x.group)?.w || ''
}
// Two words that differ by a slip of the pen.
function near(a, b) {
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 2) return false
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))
    row = next
  }
  return row[b.length] <= 2
}
// People type names in small letters. A word that the model has to spell in pieces, that no page contains
// and that is no slip of a word on those pages is a name nobody knows.
async function typedName(messages, start, ask, pieces) {
  const names = new Map(messages.slice(start).flatMap((m) => (m.tool_calls || []).map((c) => [c.id, c.function?.name])))
  const pages = messages.slice(start + 1).filter((m) => m.role === 'tool' && /^(?:research_web|web_fetch|web_search)$/.test(names.get(m.tool_call_id) || ''))
    .map((m) => text(m).replace(/"query"\s*:\s*"(?:[^"\\]|\\.)*"/g, '').replace(/\[Compared with the question:[^\]]*\]/g, '')).join(' ')
  if (!/"(?:results|title|topic)"/.test(pages)) return ''
  const seen = [...new Set(letters(pages).match(/[a-z]{4,}/g) || [])]
  for (const w of missingWords(ask, pages)) {
    const word = letters(w)
    if (word.length < 5 || !/^[a-z'’-]+$/.test(word) || seen.some((s) => near(word, s))) continue
    // "top-performing" takes three pieces only because of its hyphen. A made-up name still has a part that is one by itself.
    const parts = w.includes('-') ? missingWords(w.replace(/-+/g, ' '), pages) : [w]
    for (const part of parts) if (!seen.some((s) => near(letters(part), s)) && (await pieces(' ' + part)) >= 3) return w
  }
  return ''
}
// A name that the model has to spell in pieces is one it has hardly ever read. It then has to be much surer
// of itself, because made-up things sound right to it too.
const RARE_LIMIT = -0.25
async function rareName(ask, pieces) {
  for (const w of missingWords(ask, '')) {
    const word = /^[\p{Lu}\d]+$/u.test(w) ? w.toLowerCase() : w
    if (letters(word).length >= 5 && !/^\d/.test(word) && (await pieces(' ' + word)) >= 3) return w
  }
  return ''
}
// "svc-backup", "FIN-WS-07", "anna.berg" and "Kofi Maher". The web knows nothing about the names in the person's own files, and a search would give them away.
const OWN = /(?<=\s)\p{Lu}[\p{L}'’]+(?: \p{Lu}[\p{L}'’-]+)+|(?<=^[Ww]ho(?:['’]?s| is| was) )(?!(?:\S+ )?(?:the|an?|in|on|at|of|to|for)\b)[\p{L}'’]+ [\p{L}'’-]+|[\p{L}\p{N}]+(?:[._@-][\p{L}\p{N}]+)+|(?=\p{L}*\p{N})(?=\p{N}*\p{L})[\p{L}\p{N}]{4,}/gu
const PUBLIC = /^(?:CVE|CWE|CAPEC|GHSA|SHA|MD|AES|RSA|TLS|ISO|IEC|DIN|RFC|NIST|KB|MS|UTF|COVID)[-_ ]?\d/i
// A name of the person's own systems, whether a file of the project holds it or not: a service account, a case number or the address of a
// person. "RTX-4090", "SOC2" and "sys.argv" are known to the whole world.
const INNER = /^(?:svc[-_][\p{L}\p{N}._-]+|(?:INC|CHG|REQ|PRB|RITM|TASK|CASE|TICKET|ALERT)(?:(?:[-_]\d+)+|\d{5,})|(?!(?:no-?reply|info|support|service|security|contact|help|hello|office|sales|news|newsletter|notifications?|git|mail|kontakt)@)[^\s@]+@[^\s@]+\.\p{L}{2,})$/iu
// "Who owns the host FIN-WS-07?" asks about a computer of the own network. Who makes or sells one is no secret.
const MACHINE = /^\p{L}{2,}(?:[-_][\p{L}\p{N}]+)*[-_](?=\p{L}*\p{N})[\p{L}\p{N}]+$/u
const THEIRS = /^\W*(?:who|whos|whose|which (?:user|person|employee|colleague|department|team|account))\b(?![^]*\b(?:makes?|made|sells?|sold|builds?|built|produces?|manufactur\w+|invented|designed|developed|created|released|introduced|launched|programmed|first)\b)[^]*\b(?:hosts?|servers?|machines?|computers?|pcs?|laptops?|notebooks?|workstations?|clients?|devices?|vms?) (?:named |called )?$/i
const HOST = /^(?:DESKTOP|LAPTOP|WIN|PC|NB|LT|WS|SRV|VM)[-_]|^\p{L}+[-_]\p{L}+[-_]/iu, USED = /^\W*(?:who|whose|which (?:user|person|employee|colleague|department|team|account))\b[^]*\b(?:owns?|uses?|using|(?:logged|signed) (?:in|on)(?: (?:on|to|at))?|(?:computer|laptop|pc) is) $/i, TICKET = /\b(?:tickets?|cases?|incidents?) $/i
const inner = (ask) => (ask.match(OWN) || []).find((w) => !PUBLIC.test(w) && (INNER.test(w) || (MACHINE.test(w) && ((before) => THEIRS.test(before) || TICKET.test(before) || (HOST.test(w) && USED.test(before)))(ask.slice(0, ask.indexOf(w)))))) || ''
// The files of the project that hold one of these words, each with the word as it stands there. Case does not count.
const rg = (args, signal, whole) => new Promise((done) => require('node:child_process').execFile(require('./platform-env.cjs').rgBin(path.join(__dirname, '..')), ['--no-ignore', '--no-messages', '--max-filesize', '50M', '-g', '!node_modules', ...args], { windowsHide: true, timeout: 2000, signal }, (e, out) => done(whole && e?.killed && !signal?.aborted ? null : String(out || ''))))
async function stands(words, folder, signal) {
  const said = await rg(['-iwFoNH0', '-m1', ...words.flatMap((w) => ['-e', w]), folder], signal)
  return said.split(/\r?\n/).filter((l) => l.includes('\0')).map((l) => l.split('\0')).map(([file, word]) => ({ file: path.relative(folder, file), word }))
}
// "When does my rent go up?" names no file. The model listed the files, opened the one whose name sounded right, and told from there that nothing changes. The
// letter with the answer stayed closed. So the app looks for the words of a short question in all files first, and the model begins with the lines where they stand.
const ASKS = /^\W*(?:(?:hey|hi|ok|okay|so|and|please|pls|quick question|by the way|remind me|tell me|do you know|i(?:['’]m| am| was)? (?:just )?wonder(?:ing)?|i(?:['’]d| would) like to know|(?:can|could|would) you (?:please )?(?:tell|remind) me)[,:]?\s+)*(?:(?:by|until|till|since|from|on|at|in|for|to|with) )?(?:what|when|where|who|whom|whose|which|why|how|did|does|do|is|are|was|were|has|have|had|will|am)\b|^(?![^]*\b(?:can|could|would|will) you\b)[^]*\?\s*$/i
const LITTLE = new Set(`about above after again ago all also always and any anyone anything are around ask asked away back bad because been before being below best between big both but buy came can cannot come comes coming cost costs could day days
  did does doing done dont dot down due each either else end ends ever every exactly far few file files find first folder for from full gave get gets getting give given gives goes going gone good got great had happen happened happens has have having hear
  heard her here hers high him his hour hours how into its just keep kind know known last later least left less let like list little long look looks lot low made make makes many may maybe mean means might mine minute minutes money month months
  more most much must name named names near need needed needs never new next none not nothing now number off often old once one only open other others our ours out over own paid part pay people per person place please price project put
  read really remind right said same saw say saying says see seen send sent set several she should show side since some somebody someone something soon start started starts still stop such sum sure take taken takes tell than that the their them
  then there these they thing things think this those three time times today together told tomorrow tonight too took total true try turn two under until upon use used very want wanted wants was way week weeks well went were what when where
  whether which while who whole whom whose why will with within without word words work works would write written wrong wrote year years yes yesterday yet you your yours`.split(/\s+/))
// "Heating" is also "heat" and "heats". A short word only gets its plural, for "car" is not "care".
const stem = (w) => {
  if (w.length < 6) return w.replace(/(?<=\p{L}{2}(?:[xz]|[cs]h))es$|(?<=\p{L}{2}[^s])s$/u, '')
  const cut = w.replace(/(?:ings?|ed|es|[sey])$/u, '')
  return cut.length > 3 ? cut : w
}
const form = (w) => '\\b' + stem(w) + (w.length > 5 ? '\\w*' : /(?:[sxz]|[cs]h)$/.test(stem(w)) ? '(?:es)?\\b' : 's?\\b')
// "Was the hotel in Rome cheaper than in Oslo?" does not say whose hotel. The model took it for a question about the world, or made up two prices, and trips.csv
// stayed closed. So the app says which file a question is about: one where most of its words stand together, two if it asks about what was or about something of the
// person, and three with a word such as "cheaper". "How long is the flight from Rome to Oslo?" is none, although the table has all three words. "Which month has the
// highest rent?" names two columns of a table, and "Which trip was the cheapest?" one and nothing else.
const BEEN = /\b(?:was|were|did|had|my|mine|our|ours)\b/i, JOINS = /^(?:the|and|for|all|are|has|had|have|was|were|did|does|not|you|how|what|which|who|whom|whose|when|where|why|much|many|more|most|less|than|with|from|this|that|out|new|old|one|per|its)$/
// What is new in the world, what is to be found on the web and how something is done stands in no file. And "cheaper" is asked about, but it is not written there.
const WORLD = /\b(?:latest|newest|current(?:ly)?|recent(?:ly)?|upcoming|web|internet|online|google|wikipedia|search)\b|\b(?:how (?:do|to)|should|shall|can|could|may) (?:i|we|you|one|a|the)\b|\bwhat do (?:i|we) do\b/i
const VALUE = /^(?:cheap|expensive|costl|high|low|big|small|larg|worse|better|average|spen[dt]|bought|buy|sold|sell|earn|compar|differ|ris|rose|fell|grew|grow|drop|increas|decreas)/
const TABLE = /\.[ct]sv$/i
// The names of the columns, and whether the table is so short that the model sees all of it at once and works nothing out over long rows.
function peek(file, size = 2001, rows = 17) {
  try {
    const at = fs.openSync(file, 'r'), b = Buffer.alloc(size)
    try { const n = fs.readSync(at, b, 0, size, 0), lines = b.toString('utf8', 0, n).split(/\r?\n/).filter(Boolean); return { head: (lines[0] || '').toLowerCase(), short: n < size && lines.length < rows } } finally { fs.closeSync(at) }
  } catch { return { head: '' } }
}
// "What did I spend in November, according to my expenses?" says which file it is about: expenses.csv. "November" stands in other files, and in this one the days are
// written as 2026-11-02, so the search opened the wrong ones. "What is the best app for my notes?" is not about the file, and with two names it stays open.
const MEANT = /\b(?:according to|in|from|on|do|does|did)\s+(?=(?:my|our|the|this|that)\s)|\b(?:of|about|is|are|was|were|has|have)\s+(?=(?:my|our)\s)/gi, SAYS = /\s+(?=(?:says?|tells?|shows?|mentions?|looks?|adds? up|contains?)\b)/i
function called(ask, folder) {
  const { meant } = require('./file-job.cjs'), [file, other] = new Set([...ask.matchAll(MEANT)].map((m) => meant(ask.slice(m.index + m[0].length).replace(SAYS, ', '), folder)?.file).filter(Boolean))
  if (other || !/\.(?:csv|tsv|txt|md)$/i.test(file)) return ''
  const name = (f) => path.parse(f).name.toLowerCase(), said = new Set([...ask.matchAll(/\b(?:my|our|the|this|that)\s+([\p{L}\p{N}_-]+)/giu)].map((m) => m[1].toLowerCase()).filter((w) => w !== name(file)))
  return require('./file-place.cjs').every(folder).some((f) => said.has(name(f))) ? '' : file
}
// In a folder with very many files the search takes too long. Nobody waits for that with every question.
const slow = new Map()
async function seek(ask, folder, signal) {
  if (!folder || slow.get(folder) > Date.now() || ask.length > 200 || /\n/.test(ask.trim()) || !ASKS.test(ask) || NAMES.test(ask) || ask.match(FILE)) return {}
  const file = called(ask, folder)
  // A table is read at once up to the length to which the app adds it up, see table-sums.cjs. A longer one is left to a script.
  if (file) return { own: [file], named: true, table: peek(path.join(folder, file), 8001, TABLE.test(file) ? 42 : Infinity) }
  const words = [...new Set((ask.toLowerCase().replace(/['’]s\b|n['’]t\b/g, '').match(/\p{L}{3,}/gu) || []).filter((w) => !LITTLE.has(w)))].slice(0, 6)
  if (!words.length) return {}
  const [said, papers] = await Promise.all([rg(['-ioHn0', '-m31', ...words.flatMap((w) => ['-e', form(w)]), folder], signal, true), rg(['--files', '-g', '*.{pdf,docx,docm,xlsx,xlsm,pptx,pptm}', folder], signal, true)])
  if (said === null || papers === null) { slow.set(folder, Date.now() + 600000); return {} }
  const hits = said.split(/\r?\n/).map((l) => /^(.+)\0(\d+):(.+)$/.exec(l)).filter(Boolean).map(([, file, line, x]) => ({ file, line: +line, x: x.toLowerCase() })), documents = papers.split('\n').filter(Boolean).length
  // A word that stands nearly everywhere shows nothing, and its lines would only fill the chat. What no text file holds can still stand in a document.
  const found = words.map((w) => ({ w, at: hits.filter((h) => h.x.startsWith(stem(w))) })).filter((x) => new Set(x.at.map((h) => h.file)).size < 9).sort((a, b) => a.at.length - b.at.length)
  let room = 30
  const good = found.filter(({ at }) => (at.length ? (room -= at.length) >= 0 : documents > 0 && documents <= 50))
  if (!good.length) return {}
  const all = new Set((ask.toLowerCase().match(/\p{L}{3,}/gu) || []).filter((w) => !JOINS.test(w)).map(stem))
  // The head of a table can stand far above the row. In a text the words of one thing stand within three lines.
  const about = (file) => {
    const table = TABLE.test(file) && peek(file), at = found.flatMap((x) => x.at.filter((h) => h.file === file).map((h) => ({ w: x.w, line: h.line }))), from = (first, last) => new Set(at.filter((h) => h.line >= first && h.line <= last).map((h) => h.w))
    const held = table ? from(0, Infinity) : at.map((h) => from(h.line, h.line + 2)).sort((a, b) => b.size - a.size)[0], n = held.size, of = words.filter((w) => held.has(w) || !VALUE.test(w)).length
    const columns = table ? new Set((table.head.match(/\p{L}{3,}/gu) || []).map(stem).filter((w) => all.has(w))).size : 0
    return { file: path.relative(folder, file), table, rank: n + Math.max(0, columns - 1), sure: (n * 2 > of && n > 1 && (BEEN.test(ask) || (!table && n === of) || (n > 2 && words.some((w) => VALUE.test(w))))) || (columns > 1 && n * 2 >= of) || (columns === 1 && n === 1 && of === 1) }
  }
  const files = WORLD.test(ask) ? [] : [...new Set(found.flatMap((x) => x.at.map((h) => h.file)))].map(about), top = files.filter((f) => f.rank === Math.max(...files.map((x) => x.rank))), own = top.some((f) => f.sure) ? top.slice(0, 3).map((f) => f.file) : []
  // "When does my rent go up?": rent is a column of the budget, but the answer stands in the letter. So only a table that no other file comes up to is opened at once.
  return { pattern: `(?i)${good.length > 1 ? `(?:${good.map((x) => form(x.w)).join('|')})` : form(good[0].w)}`, own, table: own.length === 1 && top[0].table }
}
async function ownName(ask, folder, signal) {
  const names = [...new Set((ask.match(OWN) || []).filter((w) => !PUBLIC.test(w)))].slice(0, 6)
  if (!folder || !names.length) return ''
  const [hit] = await stands(names, folder, signal)
  return hit ? `"${hit.word}" stands in ${hit.file} of this project. If the question is about that, read the file and answer from it. People, accounts and computers of the project are never searched on the web. If the question is about something that the whole world knows, look it up with research_web.` : ''
}
// "wheres the harbor contract mentioned" names no place to look in, so it means the files of the project, however the name is written.
// "Where is love mentioned in the Bible" names one. "Where was it recorded" or "listed" can ask about the world, so those words are left out.
const TOLD = String.raw`(?:mentioned|referenced|referred to|cited|quoted|noted|written down|documented|discussed|brought up)`
const HERE = String.raw`(?:\s+(?:here|(?:in|across|inside) (?:(?:all|any) (?:of )?)?(?:my|our|the|this|these) (?:project|workspace|folder|files?|documents?|docs|notes)))?(?:[, ]+(?:please|pls|thanks|thx))?\s*[?.!]*\s*$`
const LEADS = String.raw`^\W*(?:(?:hey|hi|ok|so|and|please|pls|quick question|(?:can|could) you (?:tell me|find|show me)|tell me|show me|find|do you know)[,:]?\s+)*where`
const MENTION = [new RegExp(LEADS + String.raw`(?:['’]?s|['’]?re|\s+(?:is|are|was|were|has|have))?\s+([^\n?!;:]{3,80}?)\s+(?:is |are |was |were |been |being |get |gets )?` + TOLD + HERE, 'i'),
  new RegExp(LEADS + String.raw`\s+(?:do|does|did)\s+(?:it|we|i|they|anyone|anybody|someone)\s+(?:mention|reference|refer to|cite|quote|note|document|discuss|bring up)\s+([^\n?!;:]{3,80}?)` + HERE, 'i')]
async function mentioned(ask, folder, signal) {
  const what = MENTION.map((r) => r.exec(ask)?.[1]).find(Boolean)?.replace(/^(?:(?:the|my|our|an?|this|that|these|those|is|are|was|were)\s+)+/i, '').replace(/^["'“‘`]+|["'”’`]+$/g, '').trim()
  if (!folder || !what || what.length < 3 || /^(?:it|this|that|these|those|they|them|he|she|him|her|one|ones|all|everything|anything|something)$/i.test(what)) return ''
  const hits = await stands([what], folder, signal)
  return hits.length ? `"${what}" stands in ${hits.slice(0, 5).map((h) => h.file).join(', ')} of this project${hits.length > 5 ? ' and in more of its files' : ''}. The person asks where it is mentioned in their own files, so do not search the web for it. Look it up in the project: grep finds every place in text files, doc_analytics in documents. Then name each file and what it says about it.` : ''
}
const OPENED = 'The app opened the file that the request names in the browser panel, so this part is done. The result shows what is in it. Now do the rest of the request and say the answer. If the result does not show enough, read the file itself with a tool.'
const SHOWN = 'The app opened the file of this chat that the person means. The result shows whether that worked. If it did, say so in one short sentence with the name of the file but without its address, and change nothing. If it did not, say what the result says.'
// Adds what has to be true before the answer. The result is kept for the whole turn, so later steps see the same text.
// "From February" is February and all that follows. Small models change only the one place that was named.
const DAY = String.raw`(?:next|this) (?:week|month|year|quarter)|(?:the )?(?:\d{1,2}(?:st|nd|rd|th)?(?: of)? )?(?:jan(?:uary)?|feb(?:ruary)?|march|april|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: \d{1,2}(?:st|nd|rd|th)?)?(?:,? \d{4})?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:19|20)\d\d(?:-\d\d){0,2}|(?:week|month|day|quarter|year|page|chapter|row|line|section|step) \d+`
const FROM = new RegExp(`\\b(?:from|starting(?: in| on| from| with)?|beginning(?: in| on| from| with)?|as of|since) (${DAY})\\b(?!\\s*(?:to|until|till|through|and|or|-|–)\\b|\\s*[-–])`, 'i')
function onward(ask) {
  const m = FROM.exec(ask)
  if (!m || !/\b(?:chang|updat|edit|adjust|correct|rais|increas|lower|reduc|set|replac|goes? (?:up|down)|go up|costs?|make|renam|add|remov|move)/i.test(ask) || /\b(?:until|till|only|just (?:in|for))\b/i.test(ask)) return ''
  return `"${m[0]}" means ${m[1]} and everything after it. What comes before it stays as it is.`
}
const ENDS = /\.(?:jsonl?|ndjson|csv|tsv|txt|md|html?|css|[cm]?jsx?|tsx?|py|sql|xml|ya?ml|ini|toml|log|pdf|docx?|xls[xm]?|pptx?|od[tsp]|rtf|eml|msg|mbox|epub|ics|zip|db|sqlite3?|parquet|pcap(?:ng)?)\b(?!\.\w)/gi
// "Inspect soc_pkg/" and "which file in logs/ names Berlin" want to know what is in a folder. "Save it in out/" names a place, and "commit what is new in api/" a job.
const INTO = /\b(?:inspect|check|review|audit|analy[sz]e|examine|investigate|triage|read|summar(?:y|i[sz]e)|scan|search|explain|compare|find|flag|list|count|look (?:in|into|at|through|over)|go (?:through|over)|which|who|how (?:many|much)|tell me|what(?:['’]?s)?)\b/i
const GOAL = /\b(?:sav|writ|put|mov|cop|export|creat|stor|plac|extract|unpack|unzip|download|clon|buil|generat|mak|add|convert|upload)\w*\b[^.;!?\n]*\b(?:to|into|in|inside|under|as|at)\s+(?:(?:the|a|an|my|our|new)\s+)*(?:(?:folder|directory)\s+)?(?:(?:called|named)\s+)?["'`“]?$/i
// The folder of the project that a request wants to have looked through: "inspect soc_pkg/", "check the invoices folder".
function rooms(ask, folder) {
  const looks = (d) => { const at = ask.indexOf(d), before = ask.slice(0, at).split(/[.;!?]\s|\n/).at(-1); return !GOAL.test(before) && !/^\W*(?:(?:folder|directory)\s+)?(?:in|on|from|under)\s+(?:my|the)\s+(?:documents?|downloads?|desktop|pictures?|pc|computer)\b/i.test(ask.slice(at + d.length)) && (INTO.test(before) || (/^\W*(?:in|from|inside|under)\s+(?:the\s+)?(?:(?:folder|directory)\s+)?\W*$/i.test(before) && INTO.test(ask.slice(at)))) }
  const inside = (d) => { const r = path.relative(folder, path.resolve(folder, d)); return r && !r.startsWith('..') && !path.isAbsolute(r) }
  const slash = require('./file-place.cjs').named(ask, folder, /[\\/](?=["'`”’)\],;:!?]|\.?(?:\s|$))/g, 'isDirectory')
  const word = [...ask.matchAll(/\b(?:folder|directory)\s+(?:(?:called|named)\s+)?(?!(?:in|on|of|for|and|or|with|to|from|at|is|are|that|which|as|by|here|has|was|so|out)\b(?![\\/]))["'`“]?([\w.-]*\w(?:[\\/][\w.-]*\w)*)|\b(?:the|this|that|my|our|your|in|of|from)\s+["'`“]?([\w.-]+(?:[\\/][\w.-]+)*)["'`”]?\s+(?:folder|directory)\b/gi)].map((m) => m[1] || m[2]).filter((d) => fs.statSync(path.resolve(folder, d), { throwIfNoEntry: false })?.isDirectory())
  return [...new Set([...slash, ...word].filter((d) => inside(d) && looks(d)).map((d) => d.replace(/[\\/]+$/, '')))]
}
const LISTED = 'The app has listed the files. The list shows only names, and nobody knows yet what stands in them. Open what the request is about before you answer, and say only what you have seen there.'
// "Which files are here?" is answered by the names alone. "Which file mentions Berlin?" is not.
const NAMES = /\b(?:list|show|count|find|which|what(?:['’]?s)?|how many|any|names?|empty|newest|latest|oldest|largest|biggest|smallest)\b[^.?!\n]{0,40}\b(?:files?|folders?|director(?:y|ies)|documents?)\b|\b(?:files?|folders?|director(?:y|ies))\b[^.?!\n]{0,20}\bempty\b/i
const CONTENT = /\b(?:read|open|extract|summari[sz]e|compare|review|inspect|audit|analy[sz]e|explain|say|says|said|mentions?|contains?|about|inside (?:them|it|each)|(?<!\b(?:i|we|you) )ha(?:s|ve)|values?|totals?|sum|amounts?|flag|suspicious|overdue|wrong|errors?)\b/i
// "Who invented the periodic table?" is no question about the files that are here.
const LOCAL = /\b(?:here|(?:this|these|my|our|the last|latest|newest|current) (?:[\w-]+ ){0,3}(?:files?|folders?|exports?|(?:spread)?sheets?|drafts?|records?|logs?|documents?|reports?|tables?|datasets?|projects?|workspace|directory)(?! +(?!(?:is|are|was|were|has|have|had|do|does|did|and|or|in|on|from|for|of|with|that|which|says?|shows?|contains?|holds?|about|to|by|at|here|again|now|please)\b)[a-z]))\b|^\W*(?:please )?(?:read|open|check|review|inspect|compare|go through)\b/i
// A file or a folder that the question names, that is there, and that nobody has opened in this chat is opened first. A name that was attached means the attached file.
function unopened(ask, before, folder, tools, turn, attached = []) {
  if (!folder || !tools.has('read') || /\b(?:how (?:do|can|would|to)|what (?:would|if))\b/i.test(ask)) return null
  const known = before.filter((m) => m.role === 'tool' || m.tool_calls).map((m) => text(m) + JSON.stringify(m.tool_calls || '')).join('\n')
  const own = (f) => attached.some((a) => String(a).toLowerCase() === path.basename(f).toLowerCase())
  const names = [...new Set([...[...ask.matchAll(FILE)].map((m) => m[1]), ...require('./file-place.cjs').named(ask, folder, ENDS).filter((f) => !/^(?:[a-z]:)?[\\/]|^\.\.[\\/]/i.test(f))])]
  const unread = names.filter((f) => fs.existsSync(path.resolve(folder, f)) && !known.includes(path.basename(f)) && !own(f))
  if (unread.length) return { act: true, tool: /\.(?:jsonl?|ndjson|csv|tsv|txt|md|html?|css|[cm]?jsx?|tsx?|py|sql|xml|ya?ml|ini|toml|log)$/i.test(unread[0]) ? 'read' : undefined, open: opens(ask, unread, names, folder) }
  // Where the app has followed the records by itself, it has looked into them already.
  const dirs = tools.has('glob') && !require('./trail.cjs').seen(turn) ? rooms(ask, folder).filter((d) => !known.includes(path.basename(d))) : []
  if (!dirs.length) return null
  if (dirs.length > 1) return { act: true, tool: 'glob', lists: dirs, note: `${dirs.join(' and ')} are folders in this project. List them with glob, open what the request is about, and say only what you have seen there.` }
  return { act: true, tool: 'glob', lists: dirs, page: { tool: 'glob', input: { pattern: '*', path: dirs[0] } }, note: `${dirs[0]} is a folder in this project. ${LISTED}` }
}
// The last step was a script of the model that stopped with an error, and not the third one.
const AGAIN = 'Your script stopped with an error, so the numbers for the answer are not there yet. Do not work them out yourself. Repair the script and call run_python once more now: put each row into a list first, pick a row by the text in its first column and then a value by the name of its column, and print the results with labels.'
function broke(steps, calls) {
  const last = steps.findLast((m) => m.role === 'tool'), own = steps.findLast((m) => m.role === 'assistant' && m.tool_calls?.length)
  if (!last || own?.tool_calls.length !== 1 || own.tool_calls[0].function?.name !== 'run_python' || last.tool_call_id !== own.tool_calls[0].id || calls.filter((n) => n === 'run_python').length > 2) return ''
  try { const r = JSON.parse(text(last).slice(0, text(last).lastIndexOf('}') + 1)); return r.exitCode > 0 && !r.timedOut ? AGAIN : '' } catch { return /^\s*\{"exitCode":[1-9]/.test(text(last)) ? AGAIN : '' }
}
// The last requests of this chat whose answers rest on a page for dangerous work (fc_steps.py), or on its tables once more. "Okay, thanks" between them says nothing.
function risked(before) {
  const { typed } = require('./places.cjs'), { idle, pick, asksHeight } = require('./page-tables.cjs'), run = []
  for (let end = before.length, at; run.length < 3 && (at = before.slice(0, end).findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))) >= 0; end = at) {
    const said = typed(text(before[at]))
    if (idle(before[at])) continue
    if (!before.slice(at, end).some((m) => m.role === 'tool' && text(m).includes('"opened_page":')) && !pick(before.slice(0, at), said)) break
    run.unshift(require('./need.cjs').brief(said))
  }
  return [...run, ...(asksHeight(before) ? ['(Asked back: How high above the sea do you live?)'] : [])].join(' ')
}
async function prepare({ engine, body, turn, ask, folder, mode, signal, used, selected, attached, partial, tables, copies, level = 0 }) {
  if (!turn || !ask || (mode !== 'work' && mode !== 'chat')) return
  const start = body.messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (start < 0) return
  const first = !body.messages.slice(start + 1).some((m) => m.role === 'tool' || m.role === 'assistant')
  // The short list puts the web tools away until they are needed. A fact that has to be looked up needs them.
  const away = (mode === 'work' && body.tools?.length && turn.hiddenTools?.filter((t) => /^(?:research_web|web_fetch)$/.test(t.function?.name))) || []
  const tools = new Set([...(body.tools || []), ...away].map((t) => t.function?.name))
  const pieces = async (content) => (await engine.json('/tokenize', { content, add_special: false }, signal))?.tokens?.length || 0
  // What is asked about a picture, a scan or an attached file stands in it, but not in the file that is named beside it. And a wished-for PDF is still to be made.
  const shown = Array.isArray(body.messages[start].content) && body.messages[start].content.some((p) => p.type !== 'text')
  if (first && turn.truth === undefined && (selected || shown)) {
    const work = mode === 'work' && ask.length < 2000, kinds = mode === 'work' && tools.size ? require('./wanted-kind.cjs').wanted(ask) : [], intel = require('./harness-intel.cjs'), rows = work && tools.has('run_python') && (partial && intel.needsAll(ask) ? PART : tables?.length && intel.reckons(ask) ? table(tables, folder) : shown && !tables?.length && intel.figures(ask) ? PICTURE : '')
    // A bank export that is to become a budget: the app knows the step that makes it.
    const paid = work && tools.has('run_python') && tables?.length === attached?.length ? require('./payment-list.cjs').first(ask, (tables || []).map((t) => ({ file: t.file, as: fs.existsSync(path.join(folder || '.', t.name)) ? t.file : t.name }))) : null
    const look = work && !partial && tables?.length && tables.length === attached?.length ? require('./new-look.cjs').first(ask, [], folder, tools, tables) : null
    // "Put the result in A6:C6 and save the finished workbook": the attached one is changed, and no new one is made in its place.
    const books = mode === 'work' && tools.has('run_python') ? require('./attached-book.cjs').wanted(ask, kinds.some((k) => k.ext[0] === '.xlsx'), attached, tables, folder, { copies: copies || tables, other: kinds.some((k) => k.ext[0] !== '.xlsx') }) : null
    const change = books && { act: true, tool: kinds.some((k) => k.ext[0] !== '.xlsx') ? undefined : 'run_python', books, note: [require('./wanted-kind.cjs').note(kinds, ask, books), rows === PART && rows].filter(Boolean).join('\n') }
    // "Create a new tab "Sales by Brand" with these columns": the app knows the step that writes such tabs.
    const kept = change && [...(copies || []), ...(tables || [])].find((t) => t.name === books[0].name)?.file, ready = kept && require('./summary-tabs.cjs').first(ask, books, kept), layout = kept && books.length === 1 && require('./table-copy.cjs').layout(kept)
    if (ready || layout) Object.assign(change, { note: [change.note, layout, ready?.note].filter(Boolean).join('\n') }, ready?.page && { tool: 'run_python', page: ready.page })
    turn.truth = paid || look || (work && unopened(ask, body.messages.slice(0, start), folder, tools, turn, attached)) || change || (kinds.length || rows ? { act: true, tool: kinds.length ? undefined : 'run_python', script: !!rows, note: [kinds.length && require('./wanted-kind.cjs').note(kinds, ask), rows].filter(Boolean).join('\n') } : null)
  }
  if (first && turn.truth === undefined) {
    turn.truth = null
    // An equation is solved by the app itself. What else the question asks to calculate follows below.
    const calc = require('./worked-out.cjs'), solved = []
    let rest = ask
    for (let one; solved.length < 6 && (one = calc.roots(rest, solved.length)); solved.push(one)) rest = rest.split(/[,;.?!]\s+|\s+(?:and|then|und)\s+/i).filter((s) => !s.includes(one.source)).join(' and ')
    const total = sum(rest)
    const before = body.messages.slice(0, start)
    const clock = !total && require('./clock.cjs').answer(ask)
    const lists = !total && !clock && mode === 'work' && ask.length < 2000 && folder && tools.has('run_python') ? require('./payment-list.cjs') : null, paid = lists?.first(ask, lists.named(ask, folder).map((file) => ({ file, as: path.relative(folder, file) })))
    const exact = !total && !clock && !paid ? await require('./quantitative.cjs').settled(ask, signal) : ''
    const below = require('./page-tables.cjs').pick(before, ask)
    // What the app or the model knows at once. Somebody who talks is not kept waiting with a thought about it.
    turn.known = !paid && !!(clock || exact || total) && require('./need.cjs').question(ask)
    if (paid) turn.truth = paid
    else if (clock) turn.truth = { note: clock }
    else if (exact) turn.truth = { note: `The app calculated this exactly: ${exact}. Give this result, rounded as usual. Do not calculate it yourself.` }
    else if (total) turn.truth = { note: `The app calculated this ${total.exact ? 'exactly' : 'to 10 decimals'}: ${total.source} = ${total.value}. Use this number. Do not calculate it yourself.` }
    // "And for quarts at 3,000 feet?" stands in the tables that the app has put below the answer before: nothing has to be looked up, and no thought comes before the first word.
    else if (below) Object.assign(turn, { careful: 'risk', known: true, truth: { note: below } })
    else if (mode === 'work' && ask.length < 2000) {
      const names = [...new Set([...ask.matchAll(FILE)].map((m) => m[1]))]
      // "Open sales.xlsx in the browser and tell me which region is ahead": the first half needs no thought.
      const again = require('./open-again.cjs'), mail = !names.length && again.mail(ask), show = (mail || names.length === 1) && again.start(ask, before, folder, tools)
      if (show?.input && (mail || again.asked(ask) === 'browser')) turn.truth = { act: true, tool: show.tool, page: show, note: /\?|\b(?:and|then|also)\b[^]*\b(?:tell|say|find|list|sum\w*|calculate|check|compare|which|what|who|how|why|give|make|change|fix|add|write|count|explain|save|create)\b/i.test(ask) ? OPENED : SHOWN }
      // "Rename budget.csv to costs.csv" says all there is to do, so nothing is opened for it.
      const files = require('./file-place.cjs'), as = !turn.truth && tools.has('pwsh') && files.renaming(ask, folder, before.filter((m) => m.role === 'user' && !/^\s*</.test(text(m))).map(text).at(-1))
      if (as) turn.truth = { act: true, tool: 'pwsh', page: { tool: 'pwsh', input: { description: `Rename ${as.from} to ${as.to}`, command: require('./file-access.cjs').moves(as.from, as.file, folder) }, did: as } }
      // "Make a copy of my budget and call it plan", "Add milk to my notes": the file is named without its ending, and the step for it is known.
      turn.truth ||= require('./file-job.cjs').start(ask, before, folder, tools)
      turn.truth ||= unopened(ask, before, folder, tools, turn)
    }
    // Setting something up starts with the setup list, never with opening the address that was given.
    const want = mode === 'work' && tools.has('set_up') && turn.integrationIntent?.setup
    if (want) turn.truth = { act: true, tool: 'set_up', page: { tool: 'set_up', input: require('./setup.cjs').input(want) } }
    // "Profile sign-ins.jsonl top src_ip" says it all: the helper reads the file, and the model explains what it found.
    const helper = mode === 'work' && turn.integrationIntent?.extension?.name
    // The same for the saved pages. Their result is shown as it is, so the model never reads a list of tools with one more in it, and what it has read stays in the cache.
    if (helper && tools.has(helper) && (require('./research.cjs').names.includes(helper) || Object.hasOwn(require('./web-archive.cjs').desc, helper))) turn.truth = { act: true, tool: helper, page: { tool: helper, input: {} } }
    const again = !turn.truth && mode === 'work' && require('./open-again.cjs').start(ask, before, folder, tools)
    if (again) turn.truth = again.note ? { act: true, tool: 'write', note: again.note } : { act: true, tool: again.tool, page: again, note: again.more ? OPENED : SHOWN }
    if (!turn.truth && mode === 'work') {
      const page = require('./web-way.cjs').start(ask, tools, before.map((m) => text(m) + JSON.stringify(m.tool_calls || '')).join('\n'))
      if (page) turn.truth = { act: true, tool: page.tool, page, note: page.input.action === 'check' ? CHECKED : page.tool === 'web_browser' ? PAGE : undefined }
      // "And which one is the most expensive?" about the list of the request before.
      const on = !page && require('./web-way.cjs').goesOn(ask, before, tools)
      if (on && turn.integrationIntent) turn.integrationIntent.earlier = on.earlier
      if (on?.page || on?.note) turn.truth = on.page ? { act: true, tool: on.page.tool, page: on.page, note: ONWARD } : { note: on.note }
    }
    // "Make it look better" about a workbook: the app gives it a clean look by itself.
    const look = !turn.truth && mode === 'work' && folder ? require('./new-look.cjs').first(ask, before, folder, tools) : null
    if (look) turn.truth = look
    // A calculator with sliders: the app makes the page, and the model gives the formulas.
    if (!turn.truth && mode === 'work' && tools.has('run_python')) turn.truth = require('./calc-plan.cjs').first(ask, folder)
    // Its numbers stand in a file that the app does not take over by itself, such as a csv. That one is read first.
    if (turn.truth?.known === 0 && tools.has('read') && require('./given-data.cjs').implied(ask, folder)) turn.truth = { ...turn.truth, tool: undefined, only: undefined }
    // A spreadsheet, a document or a page that was asked for is a file, also when nobody gave it a name.
    const kinds = mode === 'work' && !turn.truth && tools.size ? require('./wanted-kind.cjs').wanted(ask) : []
    // A budget or a list of expenses to fill in: the app knows the step, and the model names the rows.
    if (kinds.length) turn.truth = (tools.has('run_python') && require('./budget-plan.cjs').first(ask, folder)) || { act: true, note: require('./wanted-kind.cjs').note(kinds, ask) }
    const script = !kinds.length && mode === 'work' && !turn.truth && tools.has('write') ? require('./wanted-kind.cjs').script(ask) : ''
    if (script) turn.truth = { act: true, note: script }
    // "Using the numbers here", and they stand in a file that nobody has opened.
    const given = mode === 'work' && tools.has('read') && !turn.truth?.tool && !turn.truth?.say ? require('./given-data.cjs').implied(ask, folder, before.map((m) => text(m) + JSON.stringify(m.tool_calls || '')).join('\n'), before.some((m) => m.role === 'assistant')) : null
    if (given) turn.truth = { ...(turn.truth || {}), act: true, tool: given.files.every((f) => /\.(?:jsonl?|ndjson|csv|tsv|txt|md|ya?ml|xml)$/i.test(f)) ? 'read' : undefined, open: given.open, note: [given.note, turn.truth?.note].filter(Boolean).join('\n') }
    // "As of December 2023" is only the day of the clues where one thing in the world is looked for.
    const later = mode === 'work' && tools.size && !(lookup.chained(ask) && factual(ask)) ? onward(ask) : ''
    if (later) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, later].filter(Boolean).join('\n') }
    // Such a request sounds like one that needs a look, and the look is the harm.
    if (mode === 'work' && tools.size && require('./web-way.cjs').doubt(ask)) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, EVIDENCE].filter(Boolean).join('\n') }
    // A formula cannot reach into a database or another file. Small models then point it at a table that is not there, and give up.
    const sources = new Set(ask.replace(/\b(?:save|write|export|store)\b[^\n.]{0,60}?\b(?:as|in|into|to)\s+[\p{L}\p{N}_./\\-]+\.\w+/giu, ' ').match(/[\p{L}\p{N}_./\\-]+\.(?:sqlite3?|db|parquet|csv|tsv|jsonl?)(?![\p{L}\p{N}])/giu))
    const plain = /(?:\b(?:no|not|without|never)\b|n['’]t\b)(?:(?!\b(?:but|only|forget|los(?:e|ing)|break\w*|chang\w*)\b| [-–—] )[^.,;:\n]){0,24}\bformulas?\b/i.test(ask)
    if (mode === 'work' && tools.size && /\bformulas?\b/i.test(ask) && !plain && /\b(?:excel|xlsx|workbook|spreadsheet)\b/i.test(ask) && sources.size) {
      // With "Data" in the example a small model wrote only one of two sources, and with its own loop the headings twice. The code of pandas went right.
      // "A two-sheet workbook" of two sources has no room for the totals. Made to do without their sheet, it wrote wrong formulas, so there is one
      // sheet more, and the answer says so. Where the request names its sheets, those count.
      // The code below writes a new file, and a workbook of the person would lose its sheets. So it is only shown for one that is not there yet, from sources that are.
      const at = require('./file-place.cjs'), books = ask.match(/[\p{L}\p{N}_./\\-]+\.xls[xm](?![\p{L}\p{N}])/giu) || [], old = /\b(?:(?:add|append|insert|extend|edit|fix|repair)(?:s|ed|ing)?|updat(?:es?|ed|ing)|chang(?:es?|ed|ing)|existing|exists|current|already|old|again)\b|\b(?:desktop|documents|downloads|onedrive|folder|drive)\b|\b(?:my|our|his|her|their) (?:[\w-]+ ){0,2}(?:workbook|spreadsheet|excel|[\w-]+\.xls[xm])\b/i.test(ask)
      const names = folder ? at.named(ask, folder, /\.xls[xm](?![\p{L}\p{N}])/giu) : [], have = (f) => at.there(folder, f) || names.some((n) => n.toLowerCase().endsWith(f.toLowerCase())), there = folder && (names.length || books.some(have)), fresh = folder && books.length && !old && !there && [...sources].every((f) => at.there(folder, f))
      const one = /\b(?:one|a single|single|same) (?:work)?sheet\b|\b(?:no|without)\b[^.\n]{0,20}\bsheets?\b|\b(?:every|each) row\b/i.test(ask)
      const tabs = [...new Set([...sources].map((f) => f.replace(/^.*[\\/]|\.\w+$/g, '').replace(/[^\p{L}\p{N}_]+/gu, '_').slice(0, 28)))], own = !fresh || one || tabs.length < sources.size || /\bsheets?\s*(?:[:,(]|called\b|named\b)/i.test(ask), a = own ? 'Data' : `'${tabs[0]}'`
      const most = /\b(two|three|four|[2-4])[- ](?:work)?sheets?\b/i.exec(ask)?.[1].toLowerCase(), few = most && (({ two: 2, three: 3, four: 4 })[most] || +most) <= tabs.length, rest = `=SUMIF(${a}!D2:D121,0,${a}!C2:C121) or =INDEX(${a}!A2:A121,MATCH(MAX(${a}!C2:C121),${a}!C2:C121,0)).`
      const more = /\b(?:(?:add|append|insert|import)(?:s|ed|ing)?|put|updat(?:es?|ed|ing)|combin(?:es?|ed|ing)|copy)\b/i.test(ask), how = there && more && books.every(have) ? `The workbook is there already. Open it with openpyxl (load_workbook), put the rows of each source on a new sheet (wb.create_sheet, ws.append for every row), numbers as numbers, let the totals refer to them, such as =SUM(Data!C2:C121), and save it. A row of a sheet that is there already is added or changed with edit, line by line as read shows it, and not by a script: then formulas and totals move along. Everything else stays as it is.`
        : own ? `Write the rows of each source on a sheet of its own first (ws.append for every row), then let the totals on the other sheet refer to them, such as =SUM(Data!C2:C121), ${rest}`
        : `Read each source into a DataFrame and write the file like this, with one s.append for each figure:\nwith pd.ExcelWriter(path, engine="openpyxl") as w:\n${tabs.map((n, i) => `    df${i + 1}.to_excel(w, sheet_name="${n}", index=False)\n`).join('')}    s = w.book.create_sheet("Summary")\n    s.append(["Total", "=SUM(${a}!C2:C121)"])\nTake the letters and row numbers of the real columns. Other formulas are =COUNTIF(${a}!D2:D121,0), ${rest}${few ? ` Make the sheet "Summary" although ${most} sheets were asked for, and say so in the answer.` : ''}`
      if (!there || more || /\b(?:sav|mak|creat|build|generat|writ|export)\w*\b/i.test(ask)) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, 'Live formulas need their rows in the same workbook. ' + how].filter(Boolean).join('\n') }
    }
    // "Add a tab with the total amount per region to orders.xlsx": the same step for a workbook that lies in the project.
    const mine = mode === 'work' && folder && tools.has('run_python') && !turn.truth?.books && !turn.truth?.page ? require('./file-place.cjs').named(ask, folder, /\.xls[xm](?![\p{L}\p{N}])/giu) : [], lies = mine.length === 1 ? path.relative(folder, path.resolve(folder, mine[0])).replaceAll('\\', '/') : '', tabs = lies && !/^(?:\.\.|[a-z]:)/i.test(lies) && require('./summary-tabs.cjs').first(ask, [{ name: lies, opens: '' }], path.resolve(folder, lies))
    if (tabs) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, tabs.note].filter(Boolean).join('\n') }
    // "... with the file hash of sample.txt": a small model took a marker in the text for the hash, so the app works it out.
    const lines = ask.split('\n').filter((l) => /hash|sha-?256|checksum/i.test(l)).join('\n').slice(0, 2000), other = /\bmd-?5\b|\bsha-?(?:1|224|384|512)\b|\bcrc|\b(?:commit|git|functions?|code|class|implement|refactor|change|replace|update|edit|fix|correct|remove|delete|rename|convert|afterwards|zip)\b/i, low = ask.toLowerCase()
    const prints = mode === 'work' && folder && /\bfile hash(?:es)?\b|\b(?:sha-?256(?:sum)?|hash(?:es)?|checksums?)(?: (?:hash(?:es)?|checksums?|sums?|values?))? (?:of|for) (?:(?:the|each|every|both|this|that|all|my) )*(?:files?|attachments?|samples?|downloads?|[^\s]+\.\w{1,8}\b)/i.test(lines) && !other.test(ask.slice(0, 4000)) ? require('./file-place.cjs').named(ask.slice(0, 4000), folder, /\.[a-z]\w{0,7}(?![\p{L}\p{N}])/giu).filter((f) => !(low.includes('write') && ['in ', 'into ', 'to '].some((w) => low.includes(w + f.toLowerCase())))).slice(0, 5).flatMap((f) => {
      try { const fs = require('node:fs'), full = require('node:path').resolve(folder, f); return fs.statSync(full).size < 64e6 ? [f + ' = ' + require('node:crypto').createHash('sha256').update(fs.readFileSync(full)).digest('hex')] : [] } catch { return [] }
    }) : []
    if (prints.length) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, `The app worked out the SHA-256 of ${prints.join(', ')}. Where the hash of a file is asked for, give it in full as it stands here.`].filter(Boolean).join('\n') }
    const verdict = require('./verdict.cjs')
    if (mode === 'work' && tools.size && verdict.offers(ask)) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, verdict.CHOICE].filter(Boolean).join('\n') }
    const line = !turn.truth && require('./harness-intel.cjs').noted(ask, turn.savedLines)
    if (line) turn.truth = { note: 'The person had this saved: ' + JSON.stringify(line.slice(0, 400)) + '. If it answers the question, answer from it now. Look further only if it does not.' }
    // "What is my name and what do I do for work?" was sorted as a question about the world, and the search carried the name and the town of the person.
    if (!turn.truth && personal(ask)) {
      const known = aboutThem(turn)
      turn.truth = { note: `The person asks about themselves. Answer from what they wrote in this chat${turn.savedLines ? ', from their saved notes' : ''}${known ? ', and otherwise from what they told you in earlier chats: ' + JSON.stringify(known) : ''}. Say it as something you know. Never search the web for it. Only if something they ask for is missing there, say so in one sentence.` }
    }
    // The model writes down the steps, the app does the arithmetic. A file in the question has its own numbers.
    const cheapest = (engine.state?.cacheRam ?? 4096) > 0 || used < 6000
    const done = solved.filter((s) => s.text).map((s) => s.text), solution = done.length ? `The app solved this: ${done.join('; ')}. Use exactly this. Do not solve it yourself.` : ''
    if (done.length < solved.length && !turn.truth && mode === 'work' && tools.has('run_python')) turn.truth = { act: true, tool: 'run_python', note: 'Solve the equation with run_python and sympy, and check each solution by putting it in. Do not solve it in your head.' }
    if (!turn.truth && cheapest && !ask.match(FILE)) {
      const earlier = before.filter((m) => m.role === 'user' && !/^\s*</.test(text(m))).map(text).at(-1) || ''
      // "And over 10 years?" goes on with the calculation before it.
      const follows = !solved.length && ask.length < 90 && /\d/.test(ask) && calc.needed(earlier)
      // Where the facts have to be found first, there is nothing to calculate yet. The "1000" of "round to the nearest 1000" looked like a number of the question.
      if ((calc.needed(rest) || follows) && !(lookup.chained(ask) && factual(ask))) {
        const made = await calc.plan(engine, rest, follows ? earlier : '', signal).catch(() => { signal.throwIfAborted() })
        if (made?.rows)
          turn.truth = { worked: true, note: 'The app calculated this:\n' + made.rows.map((r) => `${r.name} = ${r.how} = ${r.value}`).join('\n') + '\nUse these results where they fit the question, rounded as usual, and never calculate in your head. Check that the steps mean what was asked. If something is missing or a step is wrong, ' + (tools.has('run_python') ? 'calculate it with run_python.' : 'say what is missing.') }
      }
    }
    if (solution) turn.truth = { ...(turn.truth || {}), worked: true, note: [solution, turn.truth?.note].filter(Boolean).join('\n') }
    // "Text Tomas that I am late": small models take this for a riddle or for a file to write.
    const wish = !turn.truth && require('./claims.cjs').wish(ask)
    if (wish) turn.truth = { note: `The person asks you to ${wish}. If one of your tools can really do that, use it. If none can, write what is needed so that it is ready to copy, and say in one sentence that you could not do the last step yourself. Add no address, phone number or other fact about a place or person that you have not looked up.` }
    // A service that no tool is connected to, or a place that was not said: a forced look would only make something up.
    const apart = !turn.truth && mode === 'work' && tools.size && (lookup.foreign(ask, body.tools) || lookup.lacks(ask))
    if (apart) turn.truth = { note: apart }
    // The state of this PC is read from Windows before anything is said about it. The app takes that step by itself, so it also happens where the model
    // sorts the question wrongly or is too slow to be asked. "Right now" would otherwise send it to the web. Right after such a look the answer is there, unless it is asked how it stands now.
    if (!turn.truth && mode === 'work' && tools.size && require('./live-facts.cjs').pc(ask) && (!lookup.readPc(before) || /\b(?:now|still|current(?:ly)?|at the moment|at present|today)\b/i.test(ask)))
      turn.truth = { act: true, home: true, note: PC, ...(tools.has('this_pc') ? { tool: 'this_pc', page: { tool: 'this_pc', input: { view: 'overview' } } } : {}) }
    // What changes every day is looked up first. No model knows it by heart.
    if (!turn.truth && !lookup.problem(ask) && require('./live-facts.cjs').live(ask))
      turn.truth = mode === 'work' && tools.size
        ? { act: true, web: !inner(ask), home: !!inner(ask), note: 'The answer to this changes from day to day, so you cannot know it. Look it up first with the tool that fits: a file of the project, a connected service, a web page or a web search. Then say only values that the result shows. If nothing shows it, say that you did not find it, and name the best place to look.' + (inner(ask) ? '' : year()) }
        : { note: 'The answer to this changes from day to day, so you cannot know it, and nothing can be looked up in Chat. Say that in one sentence, give no value and no estimate, and mention that Work mode can look it up.' }
    // The model itself sorts a short message first: look, knowledge or small talk.
    // The names in the person's own files and systems are never searched for on the web.
    const outside = async (say) => {
      const own = await ownName(ask, folder, signal), mine = own ? '' : inner(ask)
      return own || mine
        ? { act: true, home: true, note: own || `"${mine}" looks like a name from the person's own systems, such as an account, a computer or a case number. The web knows nothing about such a name, and a search would give it away, so do not search the web for it. Look for it in the files of this project: grep finds it in text files, doc_analytics in documents. If they do not show it, say that you found nothing about it.` }
        : { act: true, tool: 'research_web', note: say + year() }
    }
    const web = tools.has('research_web')
    // Asked before the model sorts the message: it took such a question for one about the world. A file that only sounds like it is not opened instead.
    const told = (!turn.truth || turn.truth.open) && mode === 'work' && tools.size && (await mentioned(ask, folder, signal))
    if (told) turn.truth = { act: !lookup.showed(before), home: true, note: told }
    let need = '', sorted
    if (!turn.truth && mode === 'work' && tools.size && cheapest && ask.length < 1200) {
      const alone = !before.some((m) => m.role === 'assistant')
      need = alone && require('./need.cjs').greeting(ask) ? 'talk' : await require('./need.cjs').sort(engine, ask, signal, (p) => { sorted = p }).catch(() => { signal.throwIfAborted() })
      turn.known = need === 'talk' || (sorted?.K > 0.5 && sorted.L < 0.1 && atOnce(ask))
      // Later in a chat the answer can already stand above, and "ok" can be a go ahead. A look that failed has shown nothing.
      const fresh = !lookup.showed(before)
      // A short table is opened as a whole: its line "Oslo,180,610" says little without the head, and which month was the highest stands in no single line. What
      // is worked out from a long one is left to the tool that the model takes for it.
      const find = async () => (tools.has('grep') ? seek(ask, folder, signal) : {})
      const begin = ({ pattern, own, table }) => (table?.short && tools.has('read') ? { tool: 'read', page: { tool: 'read', input: { file_path: own[0] } } } : pattern && !(table && require('./harness-intel.cjs').reckons(ask)) && { tool: 'grep', page: { tool: 'grep', input: { pattern } } })
      let at
      // "Yorick doesn't have hooks": the answer before came from the model's own mind, so another one from there is no better. One out of the tables of a page did not.
      const doubted = web && need !== 'look' && !require('./page-tables.cjs').last(before) && lookup.doubted(ask, before)
      // "How do I jump start a car?": the model tells a dangerous step as calmly as a right one. So the steps come from a page.
      const n = require('./need.cjs'), judged = (said) => n.danger(engine, said, signal).catch(() => { signal.throwIfAborted() })
      const own = web && !doubted && (!need || need === 'web') && n.acts(ask) && ((await n.early(engine, ask)?.more)?.danger ?? (await judged(ask)))
      // "And for a truck?" behind it asks for the same once more, so both are judged together. An emergency is one by itself, whatever stood before it.
      const same = web && risked(before), goesOn = !!same && (await n.goes(engine, same, ask, signal)), whole = goesOn ? `${same} ${ask}` : ask
      const danger = goesOn && own !== 'alarm' ? (await judged(whole)) || 'risk' : own
      if (doubted || danger) turn.known = false
      // "Wait, double check the minimum bandwidth": then the search is for what the message names.
      const point = doubted && lookup.checks(ask, before)
      if (doubted && ((await require('./need.cjs').sort(engine, doubted, signal).catch(() => { signal.throwIfAborted() })) === 'web' || factual(doubted))) turn.truth = await outside(lookup.AGAIN + JSON.stringify(doubted) + (point ? lookup.POINT + JSON.stringify(point) + '. Search for exactly that.' : ''))
      else if (danger) {
        turn.careful = danger
        const out = danger === 'alarm' && n.leaves(whole), hurry = out ? lookup.LEAVE : lookup.ALARM
        // "And which clamp comes off first?" may stand on the page that this chat has read already. "And for beef?" does not, also where the word is in there.
        turn.truth = !goesOn && lookup.browsed(before) && lookup.covered(n.bare(ask), before, missingWords) ? { note: lookup.RISKY + (danger === 'alarm' ? hurry : '') } : { ...(await outside(lookup.RISK + (danger === 'alarm' ? hurry : lookup.WARN))), alarm: out ? 'out' : danger === 'alarm' }
        // The app types the question into the search by itself, which saves the time of a step. One that leans on the chat is worded by the model.
        const query = turn.truth.tool && !goesOn && (alone || !LEANS.test(ask.replace(/\bis it\b|\bthere(?: is|['’]s| are)\b/gi, ' '))) && n.topic(ask)
        if (query) turn.truth.page = { tool: turn.truth.tool, input: { action: 'web_search', query } }
      }
      else if ((need === 'web' || (!need && sorted?.K < 0.5)) && !WORLD.test(ask) && !lookup.covered(ask, before, missingWords) && (at = await find()).own?.length && !(at.named && !/\b(?:my|our|i|we|me|us)\b/i.test(ask))) turn.truth = { act: true, note: ours(at), ...begin(at) }
      // Two generations side by side, such as "USB4 vs Thunderbolt 4 specs", are looked up also where the model sorted them as known.
      else if ((need === 'web' || (!need && lookup.specs(ask) && factual(ask))) && web && !lookup.story(ask) && !past(ask) && !lookup.covered(ask, before, missingWords)) turn.truth = await outside(lookup.chained(ask) ? lookup.CHAIN : lookup.WEB)
      else if (need === 'look' && fresh) turn.truth = { act: true, note: LOOK + ((at = await find()).table ? ` ${holds(at)}.` : ''), home: !!inner(ask), ...begin(at) }
      if (!turn.truth && !need && require('./need.cjs').elsewhere(ask)) turn.truth = { note: ELSEWHERE }
      if (need === 'talk' && alone) {
        turn.truth = { note: TALK }
        // A slow PC answers this without its long list of tools.
        turn.greeting = [{ role: 'system', content: 'You are FinalCommand, a helpful assistant on this PC. ' + TALK }, { role: 'user', content: ask }]
      }
    }
    // All of it stands in the question, and the steps are not plain ones.
    if (!turn.truth && !need && mode === 'work' && tools.size && cheapest && !ask.match(FILE) && !require('./read-ahead.cjs').slow(engine) && (lookup.problem(ask) || calc.puzzle(ask))) {
      const said = await calc.think(engine, ask, level, signal).catch(() => { signal.throwIfAborted() })
      if (said) turn.known = true
      if (said) turn.truth = { worked: true, note: 'You have already thought this question through, with this result:\n' + said + '\nAnswer with this result now, in the language of the person: the result first, then the few steps that lead to it. Do not work it out in another way.' }
    }
    // Several facts in a row: the model writes a fluent answer and sounds sure of it, also where one link of the chain is made up.
    if (!turn.truth && mode === 'work' && web && lookup.chained(ask) && factual(ask) && !lookup.covered(ask, before, missingWords)) turn.truth = await outside(lookup.CHAIN)
    if (!turn.truth && factual(ask)) {
      // "When did he die?" only makes sense with the answer before it.
      const last = before.filter((m) => (m.role === 'user' && !/^\s*</.test(text(m))) || (m.role === 'assistant' && text(m).trim())).slice(-2).map((m) => ({ role: m.role, content: text(m).slice(0, 400) }))
      const back = BACK.test(ask)
      const context = back && last.length === 2 && last[0].role === 'user' && last[1].role === 'assistant' ? last : []
      // Without the memory for a second chat, a long one would have to be read again from the start.
      const cheap = (engine.state?.cacheRam ?? 4096) > 0 || used < 6000
      if (cheap && (!back || context.length || named(ask))) {
        const at = Date.now()
        const told = context.length ? undefined : (await require('./need.cjs').early(engine, ask)?.more)?.sure
        const sure = told ?? (await certainty(engine, ask, context, signal).catch(() => { signal.throwIfAborted() }))
        const rare = sure !== undefined && sure >= LIMIT && sure < RARE_LIMIT && (await rareName(ask, pieces).catch(() => ''))
        turn.sure = { value: sure, ms: Date.now() - at, ...(rare ? { rare } : {}) }
        if (sure >= LIMIT && !rare && atOnce(ask)) turn.known = true
        if (sure !== undefined && (sure < LIMIT || rare)) {
          const web = tools.has('research_web'), own = mode === 'work' && tools.size && (await ownName(ask, folder, signal)), mine = !own && mode === 'work' && tools.size ? inner(ask) : ''
          turn.truth = {
            act: web || !!own || !!mine,
            tool: own || mine ? undefined : 'research_web', home: !!(own || mine),
            note: UNSURE + (mode === 'chat'
              ? ' Do not state names, dates or numbers as facts. Say briefly that you do not know this for certain, add only what you are sure of, and mention that Work mode can look it up on the web.'
              : (own ? ' ' + own : mine ? ` "${mine}" looks like a name from the person's own systems, such as an account, a computer or a case number. The web knows nothing about such a name, and a search would give it away, so do not search the web for it. Look for it in the files of this project: grep finds it in text files, doc_analytics in documents.` : web ? ' Look it up with research_web now, before you answer.' + year() : ' Look it up on the web first if a tool allows it.') +
                ' Then say only what the results show about exactly this name. If they do not show it, say that you found nothing about it. A similar name is not the same thing. Without a connection, say that you could not check it.'),
          }
        }
      }
    }
    // Then words are all that is wanted, and a spoken answer ends with them. "Does it work now?" leans on the chat and can still need a look.
    turn.onlyWords = !!turn.known && (require('./need.cjs').greeting(ask) || (require('./need.cjs').question(ask) && (!BACK.test(ask) || !before.some((m) => m.role === 'assistant'))))
  }
  // "When is the festival?" behind "the festival in my village is on 23 August": the answer stands in the chat. A search would find nothing and carry what
  // the person told into the web. A look at the files of the project that the app has found for it stays, and so do the steps that can hurt somebody.
  if (first && !turn.looked && !turn.careful && turn.truth?.act && (turn.truth.web || turn.truth.tool === 'research_web' || (!turn.truth.tool && turn.truth.note?.startsWith(LOOK)))) {
    const said = await require('./told.cjs').answers(engine, ask, body.messages, start, signal)
    if (said) turn.truth = { note: said }
  }
  // The person may want nothing about this on the web. That is only asked where the app itself is about to demand a search, and where one more question
  // costs the engine a lot, only with a word in the message that speaks of it.
  if (first && !turn.looked && turn.truth?.act && (turn.truth.web || turn.truth.tool === 'research_web') &&
    ((((engine.state?.cacheRam ?? 4096) > 0 || used < 6000) && !engine.sortsSlowly) || /web|internet|online|offline|googl|look|search|brows|memory|knowledge|local|network|upload|computer|\bpc\b|laptop|privat|confiden|secret/i.test(ask)) &&
    (await require('./need.cjs').offline(engine, ask, signal, lookup.chained(ask) || lookup.parts(ask).length > 1 ? lookup.parts(ask) : []).catch(() => { signal.throwIfAborted() }))) {
    const none = ' The person wants nothing about this on the web, so do not search there. '
    turn.truth = { note: turn.truth.web ? 'The answer to this changes from day to day, so you cannot know it.' + none + 'Look it up in a file of the project or with a connected service. If nothing there shows it, say that you did not find it, and name the best place to look.' : UNSURE + none + 'Say briefly that you do not know this for certain, and add only what you are sure of.' }
  }
  // It stands behind everything above, so that no other step is left out because of it.
  if (first && mode === 'work' && tools.size && ROWS.test(ask) && BOTH.test(ask) && !/\b(?:bold|highlight|freeze|colou?r|rename|hide)\b/i.test(ask.slice(0, BOTH.exec(ask).index)) && !turn.truth?.note?.includes(TWO)) turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, TWO].filter(Boolean).join('\n') }
  // "Where do I live and what is the weather there?" needs the look, and the part about the person is no question for the web. A riddle that ends
  // with "Who am I?" and an age to work out need nothing of the person.
  const theirs = first && ask.length < 200 && (/\b(?:in|of|for|near) my (?:city|town)\b|\bwhere i live\b/i.test(ask) || ask.split(/[?.!;\n]+|,? and /i).some(personal)) && (turn.truth ? turn.truth.act && turn.truth.tool !== 'run_python' : !/\bwho am i\b|\bmy (?:\w+ )?name\b|\bold am i\b/i.test(ask)) && aboutThem(turn)
  if (theirs) turn.truth = { ...turn.truth, note: [turn.truth?.note, `The person told you about themselves in earlier chats: ${JSON.stringify(theirs)}. Take that part from here, and look up only the rest, without the name of the person.`].filter(Boolean).join('\n') }
  // Of an attached file only a part is quoted. A script that is asked for already reads all of it.
  if (first && partial && mode === 'work' && ['grep', 'run_python'].some((t) => tools.has(t))) {
    turn.excerpts = true
    if (turn.truth?.tool !== 'run_python') turn.truth = { ...(turn.truth || {}), note: [turn.truth?.note, REST].filter(Boolean).join('\n') }
  }
  if (turn.sure || turn.truth?.tool === 'research_web' || factual(ask)) {
    turn.unknownName = await nameCheck(body.messages, start, lookup.core(ask), pieces)
    if (!turn.unknownName && !first)
      turn.unknownName = await typedName(body.messages, start, ask, pieces).catch(() => '')
  }
  const calls = body.messages.slice(start + 1).flatMap((m) => m.tool_calls || []).map((c) => c.function?.name)
  // "Make a copy of it, call it plan and set the gym to 35 in it": once the copy is there, the app opens the file for the rest as well.
  if (!first && turn.truth?.then) {
    turn.truth = require('./file-job.cjs').goesOn(turn.truth, calls.length === 1)
    if (turn.truth.open) body.tool_choice = 'required'
  }
  // "The cheapest of the whole list", and page 1 of 20 was fetched: the browser reads them all.
  const rest = !first && mode === 'work' && require('./web-way.cjs').onwards(ask, body.messages.slice(start + 1), tools)
  if (rest) {
    turn.truth = { ...(turn.truth || {}), page: rest }
    body.tool_choice = 'required'
  }
  // The search has opened a page of somebody who answers for the steps, and it is about just this. Then the answer comes now: a thought before it was a second
  // of silence, and one more look went to the same page.
  turn.handed = !!turn.careful && calls.length === 1 && require('./need.cjs').alone(ask) && handed(body.messages.findLast((m) => m.role !== 'user' || !/^\s*</.test(text(m))), ask, turn.careful)
  // The names that the app itself has listed are no look into a file. Without this, a model makes up what stands in there.
  const about = (turn.truth?.lists || []).reduce((s, d) => s.replace(d, 'the folder '), ask)
  const listed = ((turn.discovered && LOCAL.test(ask) && !require('./harness-intel.cjs').noted(ask, turn.savedLines)) || turn.truth?.lists) && calls.length === 1 && calls[0] === 'glob' && tools.has('read') && !(NAMES.test(about) && !CONTENT.test(about)) && !/^No files found/.test(text(body.messages.findLast((m) => m.role === 'tool')))
  if (listed) turn.truth = { ...turn.truth, act: true, tool: 'read', note: turn.truth?.note || LISTED }
  lookup.hint(body.messages, start)
  // A script that broke off has found nothing out. Its error is no reason to go on in the head.
  const broken = !first && (turn.truth?.script || turn.calculate) && tools.has('run_python') && broke(body.messages.slice(start + 1), calls)
  if (broken) { body.messages.push(note(broken)); body.tool_choice = 'required' }
  if (!turn.truth) return
  if (away.length && turn.truth.act && (turn.truth.web || turn.truth.tool === 'research_web')) {
    // The list stays as it is for the rest of the request. Another one would mean that the engine reads everything again.
    turn.late = true
    body.tools.push(...away)
  }
  if (turn.truth.note) body.messages.splice(start + 1, 0, note(turn.truth.note))
  // Opening the group of web tools is not the look itself.
  const opened = turn.truth.act && turn.truth.tool === 'research_web' && calls.length > 0 && calls.length < 3 && calls.every((n) => n === 'more_tools')
  // A guessed address that does not exist is no look either. The next step searches, instead of answering from the model's own mind.
  const stranded = !first && turn.truth.tool === 'research_web' && tools.has('research_web') && lookup.stranded(ask, body.messages.slice(start + 1))
  if (stranded) body.messages.push(note(lookup.STRANDED))
  // After a summary the chat holds no step of this request any more, but the look was taken. Insisting on it again opened the same file 13 times.
  if ((first && !turn.looked && turn.truth.act && tools.size) || stranded || listed || (opened && tools.has('research_web'))) body.tool_choice = 'required'
}
module.exports = { onward, seek, missingWords, nameCheck, sum, factual, certainty, sureness, prepare, soon, LIMIT }
