'use strict'
// Before the first step the model says in one word what kind of message this is. Whether something has to be
// looked at is clear to it when it is asked just that, also in two words and in any language. Inside a long
// job description with forty tools it sometimes forgets, and then it invents the state of the PC or answers
// a request that nobody made.
const RULES = `Sort the last message to a computer assistant. Reply with one letter.
L = the answer or the work depends on something outside this chat that must be looked at or changed now: files, folders, programs, settings or hardware of this computer, a repository, a web page, an account, prices, weather, news, or any value of today.
K = it can be answered or written from general knowledge or from the message itself.
T = small talk or a single word without any task: a greeting, thanks, praise, a test, a goodbye.
Examples:
disk usage = L
what is a hard link = K
cheers mate = T
is the printer online = L
write a haiku about rain = K
rename the photos by date = L
which python do I have = L
capital of Peru = K
hmm ok = T
yen in pounds now = L
translate "good night" into Greek = K`
// A computer that needs longer than this for one word is not asked again: there it would cost more than it helps.
const PATIENCE = 1500
async function kind(engine, ask, signal) {
  if (engine.sortsSlowly || require('./read-ahead.cjs').slow(engine)) return null
  const late = AbortSignal.timeout(PATIENCE)
  const r = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, max_tokens: 1, temperature: 0, logprobs: true, top_logprobs: 12, cache_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: 'system', content: RULES }, { role: 'user', content: 'Message: ' + String(ask).slice(0, 600) + '\nLetter:' }],
  }, signal ? AbortSignal.any([signal, late]) : late).catch((e) => {
    signal?.throwIfAborted()
    if (late.aborted) engine.sortsSlowly = true
    else throw e
  })
  if (!r) return null
  const p = { L: 0, K: 0, T: 0 }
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
// 'look', 'talk' or '' for everything else and for every doubt.
async function sort(engine, ask, signal) {
  const p = await kind(engine, ask, signal)
  return !p ? '' : p.L > 0.5 ? 'look' : p.T > 0.5 ? 'talk' : ''
}
module.exports = { kind, sort, greeting }
