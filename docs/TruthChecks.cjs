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
  const engine = (p, pieces, kind = 'K') => ({ calls: 0, async json(at, body) { if (at === '/tokenize') return { tokens: Array(pieces || 1) }; if (body?.max_tokens === 1) return { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: kind, logprob: -0.1 }] }] } }] }; this.calls++; return { timings: { predicted_per_second: 90 }, choices: [{ logprobs: { content: Array(10).fill({ logprob: p }) } }] } } })
  const tool = (name) => ({ type: 'function', function: { name } })
  const go = async (ask, p, { mode = 'work', before = [], after = [], turn = {}, tools = ['read', 'research_web'], pieces, kind } = {}) => {
    const body = { messages: [{ role: 'system', content: 's' }, ...before, { role: 'user', content: [{ type: 'text', text: ask }] }, ...after], tools: tools.map(tool), tool_choice: 'auto' }
    const e = engine(p, pieces, kind)
    await prepare({ engine: e, body, turn, ask, folder: dir, mode, signal: new AbortController().signal, used: 100 })
    return { body, turn, calls: e.calls, said: body.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content[0].text)).join('\n') }
  }
  try {
    await check('a message that needs a look starts with a tool, small talk uses none', async () => {
      const look = await go('disk usage please', -0.1, { kind: 'L' })
      assert.equal(look.body.tool_choice, 'required')
      assert.match(look.said, /Start with the tool that fits/)
      const talk = await go('cheers', -0.1, { kind: 'T' })
      assert.equal(talk.body.tool_choice, 'auto')
      assert.match(talk.said, /holds no task/)
      // Later in a chat the answer may stand above, and a single word may be a go ahead.
      const later = [{ role: 'user', content: 'list it' }, { role: 'assistant', content: 'Shall I go on?' }]
      assert.doesNotMatch((await go('ok', -0.1, { kind: 'T', before: later })).said, /holds no task/)
      const seen = [...later, { role: 'tool', content: 'C: 80 GB free' }]
      assert.equal((await go('disk usage please', -0.1, { kind: 'L', before: seen })).body.tool_choice, 'auto')
      assert.equal((await go('disk usage please', -0.1, { kind: 'L', mode: 'chat', tools: [] })).body.tool_choice, 'auto')
    })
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
    await check('a question about one short text file opens it without the model', async () => {
      assert.equal((await go('how heavy is it in contract.txt', -0.1)).turn.truth.open, 'contract.txt')
      for (const ask of ['delete contract.txt', 'how many bytes is contract.txt', 'translate contract.txt', 'how many lines does contract.txt have', 'rename contract.txt to a.txt, what is the result']) assert.equal((await go(ask, -0.1)).turn.truth?.open, undefined, ask)
    })
    await check('any sign inside a name is fine', async () => {
      for (const name of ['Grohul-Stuhiask', "O'Dravik", 'Kel.Vostra', 'Tarn+Weil', 'Bre(n)dak', 'Zu/Lorr', 'Ab*Quil', 'Mor[k]ath', 'Dra\\\\vel', 'Pel$Tor', 'Vi^Karn', 'Sø-Ræn']) {
        const after = [{ role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'research_web', arguments: '{}' } }] }, { role: 'tool', tool_call_id: '1', content: '{"results":[{"title":"Stokes theorem"}]}' }]
        const r = await go(`explain the ${name} theorem`, -0.6, { after, pieces: 4 })
        // Pieces of three letters are no name to look for. What counts is that nothing breaks.
        if (/^[\p{L}.'+-]+$/u.test(name)) assert.ok(r.turn.unknownName, name)
      }
    })
    await check('a message for somebody else is recognised as a job', async () => {
      assert.match((await go('text Tomas Paul that i am late', -0.1)).said, /send a message to somebody else/)
      assert.match((await go('book me a table for two at 8', -0.1)).said, /book, buy, pay/)
      for (const ask of ['reply with a number', 'what does the text say', 'order the rows by date', 'send me the total']) assert.doesNotMatch((await go(ask, -0.1)).said, /The person asks you to/, ask)
    })
    await check('a made-up name in small letters is noticed, a slip of the pen is not', async () => {
      const found = (ask, title) => ({ after: [{ role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'research_web', arguments: '{}' } }] }, { role: 'tool', tool_call_id: '1', content: JSON.stringify({ query: ask, results: [{ title }] }) }] })
      const name = async (ask, title, pieces) => (await go(ask, -0.6, { ...found(ask, title), pieces })).turn.unknownName
      assert.equal(await name('when was the battle of brunthavel and who won it', 'Battle of Bronkhorstspruit won', 4), 'brunthavel')
      assert.equal(await name('what does the goverment say about enviroment taxes', 'The government taxes the environment', 3), '')
      assert.equal(await name('who won the election in the province', 'Results by region', 1), '')
    })
    await check('a name spelled in pieces needs more certainty', async () => {
      assert.equal((await go('who won the 1961 Drovkarn medal', -0.19, { pieces: 4 })).body.tool_choice, 'required')
      assert.equal((await go('who won the 1961 Drovkarn medal', -0.05, { pieces: 4 })).body.tool_choice, 'auto')
      assert.equal((await go('who won the first world cup', -0.19, { pieces: 1 })).body.tool_choice, 'auto')
    })
    await check('opening the web tools is not the look itself', async () => {
      const turn = {}, open = [{ role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'more_tools', arguments: '{"group":"web"}' } }] }, { role: 'tool', tool_call_id: '1', content: 'open now' }]
      await go('who was elmar vostrikov-hale', -0.6, { turn, tools: ['read', 'more_tools'] })
      turn.truth = { ...turn.truth, act: true, tool: 'research_web' }
      assert.equal((await go('who was elmar vostrikov-hale', -0.6, { turn, after: open, tools: ['read', 'more_tools', 'research_web'] })).body.tool_choice, 'required')
    })
    await check('the page of a request is opened by the app', async () => {
      const web = ['read', 'web_fetch', 'research_web', 'web_browser']
      const page = async (ask, tools = web, more = {}) => { const r = await go(ask, -0.05, { tools, ...more }); return r.turn.truth?.page && r.turn.truth.page.tool + ' ' + r.turn.truth.page.input.url }
      assert.equal(await page('book me in at https://halden.example/visits for tuesday'), 'web_browser https://halden.example/visits')
      assert.equal(await page('localhost:5173/login looks wrong on my phone, why'), 'web_browser http://localhost:5173/login')
      for (const [ask, want] of [['localhost:5173/login looks wrong on my phone, why', 'check'], ['the save button on http://localhost:3000/edit doesnt do anything, its broken', 'check'], ['open http://localhost:3000/ and tell me the title', 'open'], ['write to https://halden.example/help that my lamp came broken', 'open'], ['the total on my page http://localhost:3000/bill does not show', 'check'], ['my shop https://halden.example/ is not working on mobile', 'check'], ['sign in to https://halden.example/ and fix the wrong address in my profile', 'open']])
        assert.equal((await go(ask, -0.05, { tools: web })).turn.truth.page.input.action, want, ask)
      assert.equal(await page('summarize https://halden.example/news/42.'), 'web_fetch https://halden.example/news/42')
      assert.equal(await page('summarize https://halden.example/news/42', ['read']), undefined)
      assert.equal(await page('book me in at https://halden.example/visits', ['read', 'web_fetch']), 'web_fetch https://halden.example/visits')
      for (const ask of ['download https://halden.example/tool.zip', 'how do i fill in https://halden.example/form', 'write a script that reads http://localhost:3000/users', 'compare https://a.example/x and https://b.example/y', 'scan the ports of http://192.168.1.20', 'get https://halden.example/data.csv and add a column', 'clone https://halden.example/me/app', 'open https://me:secret@halden.example/'])
        assert.equal(await page(ask), undefined, ask)
      assert.equal((await go('how many boats are on https://halden.example/click-list', -0.05, { tools: web })).turn.truth.page.input.all, undefined)
      assert.equal((await go('put every boat from my dashboard http://localhost:3000/b in a csv', -0.05, { tools: web })).turn.truth.page.input.all, true)
      const { redirect } = require('../app/web-way.cjs'), set = new Set(web)
      const turned = (name, args, ask, tools = set) => { const c = { function: { name, arguments: JSON.stringify(args) } }; redirect(c, ask, tools); return c.function.name }
      assert.equal(turned('web_fetch', { url: 'http://127.0.0.1:8000/' }, 'is my page ok'), 'web_browser')
      assert.equal(turned('research_web', { action: 'fetch_url', url: 'https://halden.example/cart' }, 'put a lamp in my cart on https://halden.example'), 'web_browser')
      assert.equal(turned('web_fetch', { url: 'https://other.example/' }, 'put a lamp in my cart on https://halden.example'), 'web_fetch')
      assert.equal(turned('web_fetch', { url: 'http://localhost:3000/api' }, 'what does my api endpoint at http://localhost:3000/api return'), 'web_fetch')
      assert.equal(turned('web_fetch', { url: 'http://127.0.0.1:8000/' }, 'is my page ok', new Set(['web_fetch'])), 'web_fetch')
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
