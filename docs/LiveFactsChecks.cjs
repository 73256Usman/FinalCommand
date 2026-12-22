'use strict'
// Values that change every day may only be said when something in the chat shows them.
const test = require('node:test'), assert = require('node:assert/strict')
const { live, evidence, unproven } = require('../app/live-facts.cjs')
const { watch, guard } = require('../app/claims.cjs')
test('Questions about a value of the day are told apart from everything else', () => {
  for (const s of ['when is high tide in Bergen today?', 'whats the weather in Oslo', 'how much is bitcoin right now', 'until when is the library open on saturday?', 'current eur to usd rate', 'when does the next train to Lyon leave?', 'what time is sunset tomorrow', 'whats the score so far', 'is the pool open today and how much does it cost'])
    assert.equal(live(s), true, s)
  for (const s of ['write a story about the weather today', 'what time is it', 'how do i get the current time in python', 'when did rome fall', 'how much is 15% of 80', 'summarize report.pdf', 'fix the current price function in cart.js', 'what should i cook tonight, any idea?', 'plan my day today', 'how many files are in this folder', 'explain how tides work', 'who wrote hamlet'])
    assert.equal(live(s), false, s)
})
const call = (name, args, said) => [{ role: 'assistant', content: 'maybe 03:33', tool_calls: [{ id: name, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: name, content: said }]
const from = (...steps) => evidence([{ role: 'user', content: 'when?' }, ...steps.flat()])
test('A value counts when a source shows it, in any usual way of writing it', () => {
  const s = from(call('web_fetch', { url: 'x' }, '{"high":"16:42","price":"1,250.50 USD","temp":"-3.4","rate":1.0842}'))
  for (const ok of ['High tide is at 16:42.', 'High tide is at 4:42 pm.', 'It is at 4:42 p.m. today.', 'It costs $1,250.50.', 'About 1.251 euros.', 'It is -3 °C.', 'It is 26 °F.', 'The rate is $1.08.', 'It was 16:42, so in two hours at 18:42.', 'There are two harbors.', 'Built in 1950.'])
    assert.deepEqual(unproven(ok, s), [], ok)
  for (const bad of ['High tide is at 09:32.', 'Roughly 06:00 to 07:30.', 'It costs $80.', 'It is 21 °C.', 'About 45% rain.', 'The rate is $1.50.', 'Open until 6.30.', 'Maybe at 3 pm.'])
    assert.ok(unproven(bad, s).length, bad)
})
test('The words of the model, and a tool that repeats them, are no source', () => {
  const s = from(call('mcp__lab__frequencies', { text: 'High tide at 09:32' }, '{"top":[["High tide at 09:32",1]]}'))
  assert.deepEqual(unproven('High tide is at 09:32.', s), ['09:32'])
  assert.deepEqual(unproven('It was 03:33.', s), ['03:33'])
})
async function shown(ask, steps, answer, folder) {
  let out = ''
  const found = watch({ ask, messages: [{ role: 'user', content: ask }, ...steps.flat()], folder })
  const sse = [...answer.match(/[\s\S]{1,5}/g).map((t) => ({ delta: { content: t }, finish_reason: null })), { delta: {}, finish_reason: 'stop' }].map((c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n').join('') + 'data: [DONE]\n\n'
  for await (const c of guard((async function* () { yield Buffer.from(sse) })(), found)) for (const l of String(c).split('\n\n')) if (l.startsWith('data: {')) out += JSON.parse(l.slice(6)).choices[0].delta.content || ''
  return out
}
test('The answer loses the invented value and keeps the true one', async () => {
  const ask = 'when is high tide in Bergen today?', page = call('web_fetch', { url: 'x' }, 'High tide 16:42')
  assert.equal(await shown(ask, [page], 'High tide in Bergen is at 16:42. Have fun!', 'C:/x'), 'High tide in Bergen is at 16:42. Have fun!')
  assert.equal(await shown(ask, [], 'High tide is at 09:32. Then again at 21:50. Look at the harbor page.', 'C:/x'), 'I found no source that shows this value, so I leave it out. Look at the harbor page.')
  assert.match(await shown(ask, [], 'Typical windows are 06:00–07:30.', ''), /^Chat has no live information/)
})
