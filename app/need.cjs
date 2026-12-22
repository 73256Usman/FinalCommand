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
  if (engine.sortsSlowly) return null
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
// 'look', 'talk' or '' for everything else and for every doubt.
async function sort(engine, ask, signal) {
  const p = await kind(engine, ask, signal)
  return !p ? '' : p.L > 0.5 ? 'look' : p.T > 0.5 ? 'talk' : ''
}
module.exports = { kind, sort }
