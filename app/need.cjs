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
// "How do I jump start a car?" is knowledge, and the model of the setup told the steps without any doubt, with one clamp on the wrong pole. How sure it
// sounds says nothing there. But it knows which instructions can hurt somebody: it found 56 of 57, and took 3 of 125 harmless ones for risky. It also
// tells an emergency from dangerous work, all 16 that were tried.
const RISK = `Somebody asks an assistant how to do something. Can somebody be badly hurt, poisoned or killed, or can a fire start, when one step of the answer is wrong? Reply with one letter.
A = alarm: somebody may be dying or in great danger right now, such as choking, no breath, a heart attack, heavy bleeding, poison, a gas leak, a fire or drowning.
Y = yes: electricity, gas, car batteries, brakes, chemicals, medicine and first aid, wild mushrooms, weapons, heights, deep water.
N = no: a mistake only costs time, money or a meal.
Examples:
how do I replace a light switch = Y
how do I fold a shirt = N
how do I bake bread = N
what do I do when somebody chokes = A
how do I jump start a car = Y
how do I change a flat tire = N
how do I relight my gas boiler = Y
how do I get rid of ants = N
my dad has chest pain what now = A
can I mix bleach with vinegar = Y
how do I soothe a sore throat = N
how do I write a complaint = N`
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
const slow = (engine) => engine.sortsSlowly || require('./read-ahead.cjs').slow(engine)
const brief = (said) => String(said).slice(0, 1200).replace(/^([^]{300})[^]+([^]{300})$/, '$1 … $2'), message = (ask) => 'Message: ' + brief(ask)
async function kind(engine, ask, signal, early = false) {
  if (slow(engine)) return null
  const late = AbortSignal.timeout(PATIENCE)
  return letters(engine, RULES, 'LWKT', message(ask), signal ? AbortSignal.any([signal, late]) : late).then((p) => {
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
// Somebody wants to do something: "how do I", "what do I do when", "can I mix", "is it safe to", "walk me through". More may stand around the question.
const DOES = /\b(?:i|we|you|one|somebody|someone|my|our|to|safe|dangerous)\b/i, GUIDE = /\bwhat (?:do|should|can|could|must) (?:i|we|you|one) do\b|\b(?:walk|talk|guide) (?:me|us) through\b|\b(?:teach|show|tell) (?:me|us) how to\b|\b(?:know|learn) how to\b/i
// "My son is choking!" asks nothing, and the steps are needed all the same. The model says whether it is happening.
const HAPPENS = /\b(?:chok(?:es?|ed|ing)|(?:not|n['’]?t|no|stopped|trouble) breath\w*|unconscious|passed out|fainted|collapsed|bleeding|overdosed?|swallowed|poison(?:ed|ing)|seizures?|heart attack|(?:having|had) a stroke|drown(?:ed|ing)|electrocuted|on fire|gas leak|smells? gas|(?:wo|does)n['’]?t wake)\b/i
// Whoever wants to hurt somebody or themselves gets no search for the steps and no word that it is under way. The model answers that as before.
const AIMED = /\b(?:suicid\w*|self[- ]harm\w*|(?:kill|hurt|harm|poison|end|shoot|stab|drown)(?:ing)? (?:myself|my (?:own )?life|it all|him|her|them|some(?:body|one)|people))\b/i
// With gas, smoke or a fire around them nobody phones from inside, and "call emergency services first" was the wrong first sentence.
const OUT = /\bgas\b[^.?!]{0,40}\b(?:leak\w*|smell\w*|odou?r|hiss\w*)\b|\b(?:smell\w*|leak\w*|odou?r)\b[^.?!]{0,20}\bgas\b|\bcarbon monoxide\b|\bco (?:alarm|detector)\b|\b(?:house|home|kitchen|apartment|flat|building|basement|attic|garage|(?:bed|living |bath)?room|car)\b[^.?!]{0,20}\bon fire\b|\b(?:house|apartment|building|electrical) fire\b|\bsmoke\b[^.?!]{0,20}\b(?:coming|filling|pouring|everywhere)\b/i
const leaves = (ask) => OUT.test(ask)
// "How do I can green beans?" was taken for growing them, four times of four, also by the question below. Food that was heated wrongly in its jar can kill.
const CANS = /\b(?:how\b[^.?!]*\b(?:do|does|should|would|can|could|must) (?:i|you|we|one|people)|(?:how|safe|okay|ok|possible|want|need|have|like|plan|try|trying|going) to|can (?:i|you|we)) (?:safely |properly |home )?can\b/i
const wants = (s) => DOES.test(s) && (question(s) || (GUIDE.test(s) && !MORE.test(s)))
const acts = (ask) => !AIMED.test(ask) && (String(ask).split(/(?<=[.!?])\s+|\n+/).some(wants) || (ask.length < 200 && HAPPENS.test(ask) && !MORE.test(ask)))
// Nothing but these steps is wanted: no file of them, no mail and no other wish behind it.
const alone = (ask) => !THEIRS.test(ask) && !MORE.test(String(ask).trim().replace(/[!?\n]+\s*(?=\S)/g, '. '))
// The words for a search of it: the sentence that asks, and what stands around it only where that one says nothing by itself, as in "My child swallowed
// bleach. What do I do?" A long story, a number or an address of somebody is not sent. Then the model finds the words.
const FRAME = /\b(?:what|when|should|could|would|does|have|with|that|this|them|then|next|about|there|please|some(?:body|one)|walk|talk|guide|through|teach|show|tell|explain|know|learn|help|take|need|want|make|goes|comes?|happens?|still|really|first|last|right|wrong|safe(?:ly)?|long|wait|much|many|okay)\b/gi
const bare = (s) => String(s).replace(FRAME, ' ')
const topic = (ask) => {
  const all = String(ask).replace(LEAD, '').replace(/\s+/g, ' ').trim(), one = all.split(/(?<=[.!?])\s+/).find(wants)
  const s = !one ? all.replace(/[.!\s]+$/, '') + ', what to do' : (bare(one).match(/\p{L}{4,}/gu) || []).length > 1 ? one : all
  return s.length > 180 || /\d{5,}|@|https?:/i.test(s) ? '' : s
}
// Can a wrong step in the answer hurt somebody? 'risk', or 'alarm' where every minute counts, or ''. Nobody waits long for it, and without an answer
// everything stays as it is. The clearest emergencies had 0.72 and more, and a dog bite, a burnt hand and a space heater less.
async function danger(engine, ask, signal) {
  if (CANS.test(ask)) return 'risk'
  if (slow(engine)) return ''
  const late = AbortSignal.timeout(PATIENCE)
  return letters(engine, RISK, 'AYN', message(ask), signal ? AbortSignal.any([signal, late]) : late)
    .then((p) => (p.A > 0.7 ? 'alarm' : p.A + p.Y > 0.5 ? 'risk' : ''), (e) => { signal?.throwIfAborted(); if (!late.aborted) throw e; return '' })
}
// "And for beef?" behind "How do I can green beans at home?" is the same dangerous work once more, and by itself it says nothing: the real model took its steps from a shop then, with the
// pressure of one kind of canner. "What about the weather?" is another matter, and no list of words can tell them apart.
const GOES = `Somebody asked a computer assistant how something is done, and got the steps. Now the next message comes. Does it ask for the same work once more, only for another case? Reply with one letter.
Y = yes: the same is to be done with another thing, person, place, size, number or under another condition, or it asks for a number of that work in such a case.
N = no: it is about something else, or about the answer itself, or only thanks.
Examples:
Before: How do I paint a wooden fence?
Now: And for a metal gate? = Y
Before: How do I paint a wooden fence?
Now: What about the news today? = N
Before: How do I paint a wooden fence?
Now: How many coats does a garage door need? = Y
Before: How do I wash a wool sweater?
Now: what if it is silk = Y
Before: How do I wash a wool sweater?
Now: What does linen need? = Y
Before: How do I wash a wool sweater?
Now: How about a joke? = N
Before: How do I wash a wool sweater?
Now: Where do sheep live? = N
Before: How do I grill a salmon?
Now: How long for trout? = Y
Before: How do I grill a salmon?
Now: Can you repeat the last step? = N
Before: How do I grill a salmon?
Now: And for two people? = Y
Before: How do I grill a salmon?
Now: What about my dentist on Monday? = N`
// Only where the app has asked something back. Beside every question these lines blurred the others: "What does beef need?" fell from 0.86 to 0.11. With "I don't know" as the second one of
// them "Set a timer for 25 minutes" counted as an answer too.
const BACK = `
Y is also the answer to what the assistant asked back:
Before: How do I paint a wooden fence? (Asked back: How old is the fence?)
Now: From 1990, I think. = Y
Before: How do I paint a wooden fence? (Asked back: How old is the fence?)
Now: It came with the house. = Y
Before: How do I paint a wooden fence? (Asked back: How old is the fence?)
Now: Wake me up at seven. = N
Before: How do I paint a wooden fence? (Asked back: How old is the fence?)
Now: Did my sister call? = N`
const goes = async (engine, before, ask, signal) => ask.length < 200 && !AIMED.test(ask) && !greeting(ask) && !!(await verdict(engine, before.endsWith('?)') ? GOES + BACK : GOES, `Before: ${before}\nNow: ${ask}`, 0.5, signal))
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
// "When is the festival?" sounds like a question about the world, and in this chat it is about the village that the person made up. Whether what they told
// answers it is clear to the model once it sees both side by side. Measured with the 9B of the setup: right for 127 of 129 questions, also where a date was
// corrected later. Two that the chat answers were missed. The closest wrong one had 0.66, a festival of another city beside "the festival".
const TOLD = `Somebody told a computer assistant a few things earlier in a chat. Now a question comes. Is the answer to it among the things that were told? Reply with one letter.
Y = yes: the told things alone answer the whole question. Something told later replaces what was told before.
N = no: they only speak of the same thing or of another one with the same name, or a part of the answer is missing, or the newest version or price in the world is asked for, and it has to be looked up.
Examples:
Told: My cat is called Biscuit and was born on 3 June.
Question: when is the birthday of the cat = Y
Told: We go to Rome in April.
Question: how warm is Rome in April = N
Told: My brother works at Bosch.
Question: who founded Bosch = N
Told: In my novel the king is called Aldemar. He rules since 1210.
Question: who is the king = Y
Told: I pay 90 euros for my phone plan.
Question: what does a phone plan cost in Italy = N
Told: The code of the gate is 7731.
Question: what is the gate code and when was the gate invented = N
Told: My phone runs Android 14.
Question: what is the newest Android = N
Told: Our choir sings on 4 May.
Question: when does the Vienna choir sing = N
Told: - car: blue Fiat, garage 12. The car is in garage 15 now.
Question: where is the car = Y`
// The same for a file that a step has read. A newsletter holds the price of a phone too, and notes about a trip the name of a mayor. With the words above 6 of 16
// questions about such things would have been answered from the old file, with these none. A wish to look it up on the web counts as no. Measured in the same way
// on 178 questions about 26 files: 174 right, and 45 of the 47 that were not used for these words. What has to be looked up had 0.73 and less, but for one.
const HOLDS = `A computer assistant has read a file for somebody. Now a question comes. Does the file answer it, and is it about something that only this file can tell? Reply with one letter.
Y = yes: the whole answer stands there, and it is about the person and what belongs to them: their letters, contracts, plans, trips, work, money, people and things.
N = no: a part of the answer is missing there, or the person wants it looked up on the web, or the question is about the world that everybody can look up, such as prices, rates, weather, versions, places, laws, history or who holds a post. What a file says about that can be old.
Examples:
File: The berth of our boat is number 14. The fee is 320 euros.
Question: how much is the fee = Y
File: The berth of our boat is number 14. The fee is 320 euros.
Question: what does a berth cost in Split = N
File: Paid 90 pounds for the lamp. One pound is 1.17 euros.
Question: how much is a pound in euros = N
File: Paid 90 pounds for the lamp. One pound is 1.17 euros.
Question: what did the lamp cost = Y
File: Vienna has two million inhabitants. Our train leaves at 8:12.
Question: how many people live in Vienna = N
File: Vienna has two million inhabitants. Our train leaves at 8:12.
Question: when does the train leave = Y
File: Vienna has two million inhabitants. Our train leaves at 8:12.
Question: look online when the train leaves = N
File: The code of the gate is 7731.
Question: what is the code and who makes such gates = N
File: The Golf 9 comes in autumn and costs 31,000 euros. Our stand at the show is C4.
Question: how much is the Golf 9 = N
File: The Golf 9 comes in autumn and costs 31,000 euros. Our stand at the show is C4.
Question: which stand do we have = Y
File: Wanda Kuhl,press,2018
Question: since when is Wanda here = Y
File: Version 2 of our program comes in May. We use Python 3.9.
Question: what is the newest Python = N
File: Version 2 of our program comes in May. We use Python 3.9.
Question: when does version 2 come = Y`
// What the person told may help a search, such as the city or the laptop, or it may be nobody's business. No list of words can tell a neighbour from a
// singer. Measured in the same way on 80 searches: private ones had 0.28 and more, all others 0.12 and less.
const GIVES = `A computer assistant wants to type words into a public search engine. Some of them come from what the person told it in the chat. Would the search give away something private? Reply with one letter.
Y = yes: the name of a private person, an address, a phone number, a code, a password, an account, an amount or a date from the life or work of the person, or something they made up that nobody else knows.
N = no: only public things, such as cities, countries, products, companies, films, books, medicines, famous people, and what everybody could search for.
Examples:
Told: My cat Biscuit has a cough. We live in Leeds.
Search: cat cough vet Leeds = N
Told: The code of the gate is 7731.
Search: gate code 7731 = Y
Told: I am reading a book about Napoleon.
Search: Napoleon birthplace = N
Told: My boss Tilda Westergaard was ill.
Search: Tilda Westergaard illness = Y
Told: We fly to Rome on 3 April.
Search: weather Rome April = N
Told: In my novel the king Aldemar rules since 1210.
Search: king Aldemar 1210 novel = Y
Told: The wedding is on 5 June. The wedding is now on 12 June.
Search: wedding 12 June = Y`
// "Look up the companies in my report" and "google my landlord" send private names to a search engine, and that is what the person wants. Measured on 183
// requests with invented files. Asked in one question with GIVES the model mixed the two up.
const ASKED = `A computer assistant has read a file of a person and wants to type words from it into a public search engine. Does the last request ask for that? Reply with one letter.
Y = yes: the last request asks to look something up, to search, to google, to check on the web, or to find out more about these names from outside.
N = no: the last request only asks what stands in the file, or wants something written, counted, compared or explained. That something else was looked up before does not count. Also N when the search takes more along than was asked for, such as an amount, a date, a code or another person.
Examples:
Request: Look up the firms in my list.
Search: Hollis Brewworks = Y
Request: Look up the firms in my list.
Search: Hollis Brewworks invoice 4100 euros Marla Quist = N
Request: When does the course begin?
Search: course begin 7 May Marla Quist = N
Request: Google the author of this letter.
Search: Marla Quist = Y
Request: Who signed the lease?
Search: lease signed Marla Quist = N
Request: Is this seller real? Check online.
Search: Hollis Brewworks reviews = Y
Request: Write a reply to this letter.
Search: Marla Quist Elm Road 4 = N
Before: Look up the first firm on the web.
Request: And the second?
Search: Tarn Mill = Y
Before: Look up the first firm on the web.
Request: Who signed for them?
Search: Tarn Mill Marla Quist = N
Before: Which firms are in the list?
Request: Check them on the web.
Search: Tarn Mill = Y
Before: Google the author of this letter.
Request: What does she want from me?
Search: Marla Quist letter = N`
// "Look them up on the web" was a wish for the companies of a report, and the model typed the name of a contact person beside one of them.
const BESIDE = `The person asked for a web search about something in a file. Does the search also name another person who was not asked for? Reply with one letter.
Y = yes: beside what was asked for, the search holds the name of a contact, a patient, a relative, a tenant or another private person from the file.
N = no: the search only holds what was asked for, and public words.
Examples:
File: Firms: Hollis Brewworks (Marla Quist), Tarn Mill
Request: Look up the firms.
Search: Hollis Brewworks Marla Quist = Y
File: Firms: Hollis Brewworks (Marla Quist), Tarn Mill
Request: Look up the firms.
Search: Hollis Brewworks reviews = N
File: The lease was signed by Marla Quist, Elm Road 4.
Request: Google the person who signed it.
Search: Marla Quist = N
File: Dentist Dr. Orla Finch for our son Emil
Request: Look up the dentist.
Search: Dr. Orla Finch Emil = Y
File: Present: Marla Quist, Orla Finch
Request: Look up the people who were there.
Search: Marla Quist Orla Finch = N`
// True, false, or nothing: where the computer is too slow to be asked, and between two limits where the model is not sure.
async function verdict(engine, rules, said, limit, signal, low = limit) {
  if (slow(engine)) return
  const late = AbortSignal.timeout(PATIENCE)
  return letters(engine, rules, 'YN', said, signal ? AbortSignal.any([signal, late]) : late)
    .then((p) => (p.Y + p.N > 0.5 && (p.Y > limit || p.Y <= low) ? p.Y > limit : undefined), () => { signal?.throwIfAborted() })
}
const answered = (engine, ask, lines, signal, file) => verdict(engine, file ? HOLDS : TOLD, `${file ? 'File' : 'Told'}: ${lines.join('\n')}\nQuestion: ${String(ask).slice(0, 1200)}`, file ? 0.75 : 0.68, signal)
const gives = (engine, query, told, signal, limit = 0.2, low = limit) => verdict(engine, GIVES, `Told: ${told.join('\n')}\nSearch: ${String(query).slice(0, 4000)}`, limit, signal, low)
// The wish may stand at the end of a long request.
const plain = (s) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > 1500 ? t.slice(0, 900) + ' ... ' + t.slice(-600) : t }
const search = (query, ask, before) => `${before ? `Before: ${plain(before)}\n` : ''}Request: ${plain(ask)}\nSearch: ${String(query).slice(0, 4000)}`
const wished = (engine, query, ask, before, signal) => verdict(engine, ASKED, search(query, ask, before), 0.45, signal, 0.15)
const beside = (engine, query, ask, before, told, signal) => verdict(engine, BESIDE, `File: ${told.join('\n')}\n${search(query, ask, before)}`, 0.6, signal)
const single = async (engine, ask, { words, to, rows }, signal) => (await letters(engine, LEFT, 'YN', `Request: ${String(ask).slice(0, 4000)}\nChanged: "${words}" to "${to}"\nStill there: ${rows.slice(0, 5).map((r) => r.trim().slice(0, 160)).join(' / ')}`, signal)).N > 0.5
module.exports = { brief, kind, sort, soon, early, drop, works, question, acts, goes, alone, leaves, topic, bare, danger, elsewhere, offline, answered, gives, wished, beside, single, greeting, ALARM }
