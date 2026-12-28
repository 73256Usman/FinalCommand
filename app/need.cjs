'use strict'
// Before the first step the model says in one word what kind of message this is. Whether something has to be
// looked at is clear to it when it is asked just that, also in two words and in any language. Inside a long
// job description with forty tools it sometimes forgets, and then it invents the state of the PC or answers
// a request that nobody made. Without the examples about the person, "where do I live?" was a question for the web in every language, and what
// the app knows about them went into the search. Without the one about the rent, "how much is the deposit?" beside a contract was answered from the web.
const RULES = `Sort the last message to a computer assistant. Reply with one letter.
L = something on this computer, in its files, programs, settings or hardware, in a repository, an account, a mailbox, a calendar or an open page has to be looked at, made or changed.
W = a fact about the real world that changes over time or has to be exactly right: products and how they compare, prices, versions and news, rankings and records, who holds a post, laws, taxes, medicine, opening hours, travel, sport, games, films, places, weather.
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
translate "good night" into Greek = K`
// A computer that needs longer than this for one word is not asked again: there it would cost more than it helps.
const PATIENCE = 1500
async function kind(engine, ask, signal) {
  if (engine.sortsSlowly || require('./read-ahead.cjs').slow(engine)) return null
  const late = AbortSignal.timeout(PATIENCE)
  const r = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, max_tokens: 1, temperature: 0, logprobs: true, top_logprobs: 12, cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: 'system', content: RULES }, { role: 'user', content: 'Message: ' + String(ask).slice(0, 1200).replace(/^([^]{300})[^]+([^]{300})$/, '$1 … $2') + '\nLetter:' }],
  }, signal ? AbortSignal.any([signal, late]) : late).catch((e) => {
    signal?.throwIfAborted()
    if (late.aborted) engine.sortsSlowly = true
    else throw e
  })
  if (!r) return null
  const p = { L: 0, W: 0, K: 0, T: 0 }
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
// 'look' for this PC, 'web' for the world outside, 'talk', or '' for everything else and for every doubt.
async function sort(engine, ask, signal) {
  const p = await kind(engine, ask, signal)
  return !p ? '' : p.L > 0.5 ? 'look' : p.W > 0.5 ? 'web' : p.T > 0.5 ? 'talk' : ''
}
module.exports = { kind, sort, greeting }
