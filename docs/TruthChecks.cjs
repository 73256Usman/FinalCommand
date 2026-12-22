'use strict'
// Fast checks for app/truth.cjs: sums, which questions get the certainty test, and what is added to the chat.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { sum, factual, prepare } = require(path.join(__dirname, '..', 'app', 'truth.cjs'))
let n = 0
const check = async (name, fn) => { await fn(); n++; console.log('ok', name) }
;(async () => {
  await check('sums are exact', () => {
    for (const [ask, want] of [
      ['whats 48271 times 9137', '441052127'], ['what is 15% of 80?', '12'], ['17.5 percent of 2,340', '409.5'], ['calculate (12.5 + 7.5) * 3^2', '180'],
      ['what is 1 divided by 3', '0.3333333333'], ['12 x 12', '144'], ['0.1 + 0.2 =', '0.3'], ['how much is 100 - 250', '-150'], ['what is 2 to the power of 64', '18446744073709551616'],
      ['what is 1000/8', '125'], ['15 squared * 2', '450'],
    ]) assert.equal(sum(ask)?.value, want, ask)
  })
  await check('dates, ranges and versions are not sums', () => {
    for (const ask of ['what happened on 2024-05-06', 'is support open 24/7', 'what happened in 2020-2024', 'write 3-5 pages about tax', 'what is new in version 3.11.2', 'who won in 1998', 'summarize chapter 3 - 4 rules', 'what is 5 / 0', 'plan for 12/24/2026'])
      assert.equal(sum(ask), null, ask)
  })
  await check('questions about facts are found', () => {
    for (const ask of ['who was elmar vostrikov-hale', 'whats the capital of australia', 'when did the berlin wall fall', 'how do i use the pandas function DataFrame.autoclean() on my table', 'give me the main findings of the 2019 paper "Gradient Tides in Sparse Kelp Networks"', 'why did einstein get the nobel prize for relativity', 'tell me about the treaty of osterwald', 'hey who invented the telephone', 'how many people live in norway'])
      assert.ok(factual(ask), ask)
  })
  await check('everything else is left alone', () => {
    for (const ask of ['hi', 'write a poem about rain', 'whats a good name for a cat', 'what do you think of this', 'what is in my downloads folder', 'what does contract.txt say about notice', 'did you already back up my photos', 'fix the bug in app.js', 'what should i cook', 'whats the weather today', 'list the files here', 'how do i cook rice', 'make a zip of my pictures', 'what is on G:\\Work'])
      assert.ok(!factual(ask), ask)
  })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'truth-'))
  fs.writeFileSync(path.join(dir, 'contract.txt'), 'Fee: 10\n')
  const engine = (p) => ({ calls: 0, async json() { this.calls++; return { timings: { predicted_per_second: 90 }, choices: [{ logprobs: { content: Array(10).fill({ logprob: p }) } }] } } })
  const tool = (name) => ({ type: 'function', function: { name } })
  const go = async (ask, p, { mode = 'work', before = [], after = [], turn = {}, tools = ['read', 'research_web'] } = {}) => {
    const body = { messages: [{ role: 'system', content: 's' }, ...before, { role: 'user', content: [{ type: 'text', text: ask }] }, ...after], tools: tools.map(tool), tool_choice: 'auto' }
    const e = engine(p)
    await prepare({ engine: e, body, turn, ask, folder: dir, mode, signal: new AbortController().signal, used: 100 })
    return { body, turn, calls: e.calls, said: body.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content[0].text)).join('\n') }
  }
  try {
    await check('a guess has to be looked up, a known fact is answered at once', async () => {
      const guess = await go('who was elmar vostrikov-hale', -0.6)
      assert.equal(guess.body.tool_choice, 'required')
      assert.match(guess.said, /do not reliably know/)
      const known = await go('whats the capital of australia', -0.1)
      assert.equal(known.body.tool_choice, 'auto')
      assert.equal(known.body.messages.length, 2)
    })
    await check('the note stays for the later steps and is measured once', async () => {
      const turn = {}
      await go('who was elmar vostrikov-hale', -0.6, { turn })
      const later = await go('who was elmar vostrikov-hale', -0.6, { turn, after: [{ role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'research_web', arguments: '{}' } }] }, { role: 'tool', tool_call_id: '1', content: 'nothing' }] })
      assert.equal(later.calls, 0)
      assert.equal(later.body.tool_choice, 'auto')
      assert.match(later.body.messages[2].content, /do not reliably know/)
    })
    await check('chat mode says that it does not know', async () => {
      const r = await go('who was elmar vostrikov-hale', -0.6, { mode: 'chat', tools: [] })
      assert.match(r.said, /Work mode/)
      assert.notEqual(r.body.tool_choice, 'required')
    })
    await check('a named file is opened first, but not twice', async () => {
      assert.equal((await go('what penalty do we pay according to contract.txt', -0.1)).body.tool_choice, 'required')
      assert.equal((await go('what does nothere.txt say', -0.1)).body.tool_choice, 'auto')
      const before = [{ role: 'user', content: 'read contract.txt' }, { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'read', arguments: '{"file_path":"contract.txt"}' } }] }, { role: 'tool', tool_call_id: '1', content: 'Fee: 10' }]
      assert.equal((await go('and what is the fee in contract.txt', -0.1, { before })).body.tool_choice, 'auto')
    })
    await check('a sum needs no model', async () => {
      const r = await go('whats 48271 times 9137', -0.6)
      assert.equal(r.calls, 0)
      assert.match(r.said, /441052127/)
    })
    await check('"it" can mean something in the question itself', async () => {
      for (const ask of ['when was the tower of Belquar built and who paid for it', 'who wrote The Salt Ledger and when was it published', 'what is the Orvane protocol and what are its main parts', 'who was turing and when did he die'])
        assert.equal((await go(ask, -0.6)).calls, 1, ask)
      for (const ask of ['who wrote it', 'how tall is it', 'and where was she born']) assert.equal((await go(ask, -0.6)).calls, 0, ask)
      assert.equal((await go('when was the tower of Belquar built and who paid for it', -0.6)).body.tool_choice, 'required')
    })
    await check('"when did he die" uses the answer before it', async () => {
      assert.equal((await go('when did he die', -0.6)).calls, 0)
      assert.equal((await go('when did he die', -0.6, { before: [{ role: 'user', content: 'who was turing' }, { role: 'assistant', content: 'A mathematician.' }] })).calls, 1)
    })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  console.log(`TruthChecks: ${n} passed`)
})().catch((e) => { console.error(e); process.exit(1) })
