'use strict'
// A web form has boxes that are easy to pass over: an offer that is ticked already, a list nobody opened.
// The model gets only the request and these few choices, and can answer with nothing but the words allowed.
async function decide(engine, want, open, signal) {
  const list = open.slice(0, 12), said = (x) => (x.kind === 'box' ? ['wanted', 'not wanted', 'not said'] : [...x.of, 'not said'])
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0, max_tokens: 40 + list.length * 24, cache_prompt: true,
    messages: [
      { role: 'system', content: 'A person asked for something that is done with a web form. For each open choice of the form, say what the request means for it. A thing the person has, needs or asks for is "wanted". A thing the person turns down is "not wanted", also when the form uses other words for it. Say "not said" when the request tells nothing about it, and for every consent, rule or contract that the person did not mention.' },
      { role: 'user', content: 'The request:\n' + String(want).slice(0, 4000) + '\n\nThe open choices:\n' + list.map((x) => `${x.n}: ${x.kind === 'box' ? `box "${x.name}"` : `"${x.name}", one of: ${x.of.join(' | ')}`}`).join('\n') },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'choices', strict: true, schema: { type: 'object', properties: Object.fromEntries(list.map((x) => [x.n, { type: 'string', enum: said(x) }])), required: list.map((x) => String(x.n)), additionalProperties: false } } },
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(20000)]))
  const out = JSON.parse(reply?.choices?.[0]?.message?.content || '{}')
  return Object.fromEntries(list.filter((x) => said(x).includes(out[x.n]) && out[x.n] !== 'not said').map((x) => [x.n, x.kind === 'box' ? (out[x.n] === 'wanted' ? 'on' : 'off') : out[x.n]]))
}
module.exports = { decide }
