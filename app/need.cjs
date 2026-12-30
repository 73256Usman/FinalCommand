'use strict'
// Before the first step the model says in one word what kind of message this is. Whether something has to be
// looked at is clear to it when it is asked just that, also in two words and in any language. Inside a long
// job description with forty tools it sometimes forgets, and then it invents the state of the PC or answers
// a request that nobody made. Without the examples about the person, "where do I live?" was a question for the web in every language, and what
// the app knows about them went into the search. Without the one about the rent, "how much is the deposit?" beside a contract was answered from the web.
// Everyday questions ("how long do I boil an egg?", "should I lease or buy a car?") went to the web for an answer that every cookbook holds, 21 of 100.
// With the last ten examples it is 6 of 100. What belongs on the web still goes there (94 instead of 92 of 100), first aid and dangers do so more often
// (11 instead of 9 of 12), and so does what stands in the person's own mail and papers to this computer (37 instead of 32 of 45).
const RULES = `Sort the last message to a computer assistant. Reply with one letter.
L = something on this computer, in its files, programs, settings or hardware, in a repository, an account, a mailbox, a calendar or an open page has to be looked at, made or changed.
W = a fact about the real world that changes over time or has to be exactly right: products and how they compare, prices, versions and news, rankings and records, who holds a post, laws, taxes, medicine, first aid and dangers, opening hours, travel, sport, games, films, places, weather.
K = it can be written or answered from lasting general knowledge or from the message itself: explanations, school knowledge, texts, ideas, code, translations, calculations.
T = small talk or a single word without any task: a greeting, thanks, praise, a test, a goodbye.
Examples:
disk usage = L
cheapest 27 inch monitor = W
what is a hard link = K
cheers mate = T
who runs Toyota = W
new features of Go 1.23 = W
how much paracetamol per day = W
is the printer online = L
write a haiku about rain = K
rename the photos by date = L
which python do I have = L
capital of Peru = K
hmm ok = T
yen in pounds now = W
where do I live = K
who is my dentist = K
how much is the rent and when is it due = L
best support hero this patch = W
make a table of my costs in Excel = L
translate "good night" into Greek = K
how do I store fresh basil = K
how do I renew my passport = W
how do I change a tire = K
what to do when milk burns on = K
somebody fainted what now = W
side effects of aspirin = W
how do I catch Mewtwo = W
should I buy or lease a bike = K
what did Tom write to me = L
does the lease allow dogs = L`
// "Nothing about this may leave my computer", "don't look it up online". A list of words took "How many people do not use the internet?" for such a wish
// and missed "Don't do a web search". The model was right for 79 of 80 wishes and for all of 91 other sentences, in five languages.
const WISH = `Somebody asks a computer assistant a question. Does the message ask the assistant to keep off the internet for the answer? Reply with one letter.
Y = yes: no web search, no internet, stay offline or on this computer, keep it private, answer from memory or only from the files here.
N = no such wish. Questions about the internet, about apps that work offline or about privacy are N, and so are "look it up", a search that brought nothing before, and a wish about which sites to use.
Examples:
Who invented the zipper? Do it without the web = Y
Who invented the zipper? You may search for it = N
Which e-readers work without internet = N
Nobody outside may learn that I ask this: what are the signs of burnout = Y
I looked online and found nothing, who invented the zipper = N
What does a skipass in Laax cost, offline please = Y
How do people without internet pay their bills = N`
// "Mark the oldest one as done" leaves "open" in the other rows, and that is right. After "Miller is called Huber now" it is not. No rule on words or
// tables could tell the two apart. The model was right in 138 of 138 cases, 52 of them new names.
const LEFT = `Somebody asked for a change in a file. One place is changed now, and other lines still hold the old words. Does the request mean those lines too? Reply with one letter.
Y = yes: the old words are out of date everywhere, such as the old name of a person, a company, a product or a function.
N = no: the request is about one entry, such as the status of one task, one order or one shift. The other lines belong to other entries and stay as they are.
Examples:
Request: Our cafe Blue Door is called Red Door now. Change menu.md
Changed: "Blue Door" to "Red Door"
Still there: Welcome to Blue Door / | Owner | Blue Door |
Letter: Y
Request: The invoice of Kim is paid, update bills.csv
Changed: "unpaid" to "paid"
Still there: 4,Lee,unpaid / 7,Diaz,unpaid
Letter: N
Request: Move the dentist to Friday
Changed: "Tuesday" to "Friday"
Still there: Tuesday: piano / Tuesday: call the bank
Letter: N
Request: Sue moves from Paris to Rome, update staff.csv
Changed: "Paris" to "Rome"
Still there: Lou,Paris / Max,Paris
Letter: N
Request: Replace Tom with Ida in team.json
Changed: "Tom" to "Ida"
Still there: "lead": "Tom" / "backup": "Tom"
Letter: Y`
// A computer that needs longer than this for one word is not asked again: there it would cost more than it helps. One late answer is no proof of that,
// because the engine may have been reading something else, so it takes two in a row. "Early" is a question that was asked in the pause behind spoken
// words, and it never counts. Seen on a fast PC: the first words came while the app still read its rules, and from then on nothing was sorted any more.
const PATIENCE = 1500
async function kind(engine, ask, signal, early = false) {
  if (engine.sortsSlowly || require('./read-ahead.cjs').slow(engine)) return null
  const late = AbortSignal.timeout(PATIENCE)
  return letters(engine, RULES, 'LWKT', 'Message: ' + String(ask).slice(0, 1200).replace(/^([^]{300})[^]+([^]{300})$/, '$1 … $2'), signal ? AbortSignal.any([signal, late]) : late).then((p) => {
    engine.sortedLate = false
    return elsewhere(ask) ? { ...p, K: p.K + p.L, L: 0 } : p
  }, (e) => {
    signal?.throwIfAborted()
    if (!late.aborted) throw e
    if (!early) [engine.sortsSlowly, engine.sortedLate] = [!!engine.sortedLate, true]
    return null
  })
}
// "How do I reset my router?" and "how can I back up my phone?" sound like a look at this PC, and no tool here can see another device. Seen on a real PC:
// it read its own hardware first or searched the network of the house, and the answer came five seconds later. How it is done is knowledge.
const OTHERS = /\b(?:(?:i|smart|cell ?|mobile )?phones?|android|ipads?|tablets?|(?:smart ?)?tvs?|televisions?|(?:my|the|an?|apple|smart) ?watch(?:es)?|routers?|modems?|playstation|ps[45]|xbox|nintendo|airpods|earbuds)\b/i
const HOW_TO = /\bhow (?:do|can|could|should|would) (?:i|we|you|one)\b|\bhow to\b/i, HERE = /\b(?:pcs?|computers?|laptops?|desktop|windows|here|th(?:is|at|ese|ose)|your|finalcommand)\b|\b(?:connect|pair|link|sync|find|see|access|open|reach|log ?in|sign ?in)\b/i
const elsewhere = (ask) => HOW_TO.test(ask) && OTHERS.test(ask) && !HERE.test(ask) && question(ask)
async function letters(engine, rules, all, said, signal) {
  const r = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, max_tokens: 1, temperature: 0, logprobs: true, top_logprobs: 12, cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: 'system', content: rules }, { role: 'user', content: said + '\nLetter:' }],
  }, signal)
  const p = Object.fromEntries([...all].map((k) => [k, 0]))
  for (const t of r?.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs || []) {
    const k = String(t.token).trim().toUpperCase()
    if (k in p) p[k] += Math.exp(t.logprob)
  }
  return p
}
// A plain greeting or thank you needs no model to be recognised. On a slow PC that saves minutes.
const HELLO = new Set(`hi hello hey heya hiya yo howdy sup hola hallo salut bonjour bonsoir ciao ola olá oi namaste salam salaam merhaba selam hej hei ahoj cześć привет 你好 您好 こんにちは 안녕하세요
thanks thank thx ty cheers merci danke gracias grazie obrigado obrigada bye goodbye cya good morning afternoon evening night day guten morgen tag abend buenos dias días
there you so much a lot very again all everyone friend mate how are u r doing today whats what's up test testing ok okay cool nice great perfect awesome`.split(/\s+/))
const FIRST = /^\W*(?:hi|hello|hey|heya|hiya|yo|howdy|sup|hola|hallo|salut|bonjour|bonsoir|ciao|ola|olá|oi|namaste|salam|salaam|merhaba|selam|hej|hei|ahoj|cześć|привет|你好|您好|こんにちは|안녕하세요|thanks|thank|thx|ty|cheers|merci|danke|gracias|grazie|obrigad[oa]|bye|goodbye|cya|good (?:morning|afternoon|evening|night|day)|guten|buenos|how are (?:you|u)|what'?s up)(?![\p{L}\p{N}])/iu
const greeting = (ask) => {
  const said = String(ask).trim(), words = said.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}']+/gu) || []
  return words.length > 0 && words.length < 8 && FIRST.test(said) && words.every((w) => HELLO.has(w))
}
// What is asked about a spoken request in the pause behind its last word, before it is certain that the person is done. When it is sent, the answer is there.
let ahead
const flat = (s) => String(s).replace(/\s+/g, ' ').trim()
const early = (engine, ask) => (ahead?.ask === flat(ask) && ahead.at === engine.readyAt ? ahead : undefined)
// Nobody waits for it any more, and the next question would have to wait behind it.
const drop = () => { ahead?.stop.abort(); ahead = undefined }
const named = (p) => (!p ? '' : p.L > 0.5 ? 'look' : p.W > 0.5 ? 'web' : p.T > 0.5 ? 'talk' : '')
// "Then" gets the kind and asks what comes after it.
function soon(engine, ask, then = () => {}) {
  if (early(engine, ask)) return
  drop()
  const stop = new AbortController(), told = kind(engine, ask, stop.signal, true).catch(() => null)
  ahead = { ask: flat(ask), at: engine.readyAt, stop, told, more: told.then((p) => (p ? then(named(p), stop.signal) : undefined)).catch(() => {}) }
}
// 'look' for this PC, 'web' for the world outside, 'talk', or '' for everything else and for every doubt. "Told" gets the numbers behind it.
async function sort(engine, ask, signal, told = () => {}) {
  const now = early(engine, ask)
  if (!now) drop()
  const p = (await now?.told) || (await kind(engine, ask, signal))
  signal?.throwIfAborted()
  told(p)
  return named(p)
}
// Is there something to work out, so that a thought before the answer pays? A sum, a riddle, "if all of these are those", a comparison of sizes, or code.
const WORK = /\bif\b[^.?!]*\b(?:are|is|was|were|does|do|did|has|have|how|what|who|which|when|where)\b|\b(?:code|scripts?|functions?|program|algorithm|formula|regex|query|sql|prove|proof|puzzle|riddle|logic\w*|solve|calculate|compute|how (?:many|much)|(?:\w{3,}er|more|less)\b[^.?!]*\bor)\b/i
const COUNT = /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|dozen|half|quarter|third|double|twice|triple|\d[\d.,]*)\b/gi
const works = (ask) => ask.length > 220 || WORK.test(ask) || (ask.match(COUNT) || []).length > 1
// Are words all that is wanted? "How do I fold a sheet?" and "tell me about Rome" ask for nothing else. The model sorted "make a presentation about Rome",
// "fix the typos in my essay" and "look up how to fold a sheet" as knowledge too, and there a thought has to find the right tool. So only what is clearly
// a question counts, without a second wish behind it, and not about the person's own things or a letter that somebody has to open first.
const LEAD = /^(?:[^\p{L}\d]*(?:so|and|okay|ok|well|now|hey|hi|hello|please|also|but|then|um+|uh+|hm+|oh|yes|yeah|no|right|just|thanks|thank you|alright|great|cool|actually|sir|(?:one more|another|a|quick) (?:quick )?(?:thing|question))\b)*[^\p{L}\d]*/iu
const POLITE = /^(?:can|could|would|will) you (?:(?:please|just|also|quickly) )*/i
const ASKS = /^(?:how|what|whats|why|when|where|who|whose|which|is|are|am|was|were|does|did|should|would|(?:do|have|has|can|could|will) (?!you |me |an? |the |it |this |that |some |my |your )|do you|have you|(?:calculate|compute|work out|convert|add|multiply|divide)\b(?=.*\d)|(?:say|sing|tell|explain|describe|define|give (?:me|us)|(?:show|remind) (?:me|us) (?:how|what|why|when|who|which)))\b/i
const MORE = /(?:\band|\bthen|[,;.])\s+(?:(?:then|please|also|can you|could you) )*(?:make|create|save|write|put|send|open|add|store|build|draw|export|turn|convert|show|print|copy|move|play|start|set|remind|remember|look|search|find|check|google|email|mail|note)\b/i
const MADE = /^give\b.*\b(?:files?|documents?|pdfs?|word|excel|csv|spreadsheets?|powerpoints?|slides?|presentations?|images?|pictures?|photos?|videos?|charts?|graphs?|diagrams?|web ?(?:page|site)s?|checklists?)\b/i
const THEIRS = /\b(?:did|have|had|was|were) (?:i|we)\b|\b(?:the|this|that|these|those|your) (?:\w+ )?(?:letter|e-?mail|mail|message|report|notes?|list|plan|invoice|contract|document|files?|text|page|chart|sheet|code|script|error|screen|project|folder)\b/i
const question = (ask) => {
  const said = String(ask).replace(/[‘’]/g, "'").replace(LEAD, '').replace(POLITE, (w, at, all) => (/^(?:say|sing|tell|explain|describe|define|give|show|remind)\b/i.test(all.slice(w.length)) ? '' : w))
  return ASKS.test(said) && !MORE.test(said) && !MADE.test(said) && !THEIRS.test(said) && (!/\b(?:my|our|mine|ours)\b/i.test(said) || /^give\b|\b(?:how|why|should|can|could|would|when i|if i)\b/i.test(said))
}
// Several sentences blur this: without any wish some scored 0.60 to 0.68, and "zero lookups" beside them no more. So each sentence is asked about on its
// own, beside a plain question, because "leave Google out of it" alone says little. A list of words alone let most wishes go to the web, so here it only
// makes the app more careful. Issue 261: with 0.5 for everything the model of the setup stopped 35 of 70 lookups that nobody wanted offline and missed 4 of
// 84 wishes. Now it is 11 and 1. docs/OfflineWishBench.cjs measures it.
const ALARM = /offline|no (?:web|internet|search|lookup)|don['’]?t (?:search|look|google)|without (?:the )?(?:web|internet)|from memory|keep (?:it |this |that )?private|do not (?:search|use the web|leave)|stay local|nicht (?:suchen|googeln)|ohne internet/i
const CLEAR = 0.7
const PIECES = 24 // A long text is asked about in this many pieces at most. None of it is left out.
const offline = async (engine, ask, signal, sentences = []) => {
  const wish = async (s) => (await letters(engine, WISH, 'YN', 'Message: ' + s.slice(0, 4000), signal)).Y
  const all = await wish(String(ask))
  if (all < 0.1 || all > 0.9) return all > 0.5
  if (all > 0.5 && ALARM.test(ask)) return true
  if (!sentences.length) return all > CLEAR
  const size = Math.ceil(sentences.length / PIECES)
  for (let i = 0; i < sentences.length; i += size) if ((await wish('Who invented the zipper? ' + sentences.slice(i, i + size).join(' '))) > CLEAR) return true
  return false
}
const single = async (engine, ask, { words, to, rows }, signal) => (await letters(engine, LEFT, 'YN', `Request: ${String(ask).slice(0, 4000)}\nChanged: "${words}" to "${to}"\nStill there: ${rows.slice(0, 5).map((r) => r.trim().slice(0, 160)).join(' / ')}`, signal)).N > 0.5
module.exports = { kind, sort, soon, early, drop, works, question, elsewhere, offline, single, greeting, ALARM }
