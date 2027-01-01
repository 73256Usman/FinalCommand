'use strict'
// Fast checks for app/truth.cjs: sums, which questions get the certainty test, and what is added to the chat.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { sum, factual, certainty, sureness, prepare, LIMIT } = require(path.join(__dirname, '..', 'app', 'truth.cjs'))
let n = 0
const check = async (name, fn) => { await fn(); n++; console.log('ok', name) }
;(async () => {
  await check('sums are exact', () => {
    for (const [ask, want] of [
      ['whats 48271 times 9137', '441052127'], ['what is 15% of 80?', '12'], ['17.5 percent of 2,340', '409.5'], ['calculate (12.5 + 7.5) * 3^2', '180'],
      ['what is 1 divided by 3', '0.3333333333'], ['12 x 12', '144'], ['0.1 + 0.2 =', '0.3'], ['how much is 100 - 250', '-150'], ['what is 2 to the power of 64', '18446744073709551616'],
      ['what is 1000/8', '125'], ['15 squared * 2', '450'], ['how much is 80 - 25%', '60'], ['whats 200 + 10%', '220'], ['what is (100 + 10%) * 2', '220'], ['what is 20% + 5%', '0.25'], ['what is 1,250,000 * 2', '2500000'], ['what is 5/8?', '0.625'], ['what is 12x12 please', '144'], ['how much is 3x4x5 cm', '60'], ['calculate 9/11', '0.8181818182'], ['what is 100-20-5', '75'],
    ]) assert.equal(sum(ask)?.value, want, ask)
  })
  await check('dates, ranges and versions are not sums', () => {
    for (const ask of ['what is CVE-2024-3094', 'what is INC-2026-17', 'what happened on 2024-05-06', 'is support open 24/7', 'what happened in 2020-2024', 'write 3-5 pages about tax', 'what is new in version 3.11.2', 'who won in 1998', 'summarize chapter 3 - 4 rules', 'what is 5 / 0', 'plan for 12/24/2026',
      'Wie viel ist 12,5 * 4?', 'what is 3,5 * 2', 'what is 8:30 + 2:45?', 'what is 6.02e23 * 2', 'what is 2 * 1.5e3', 'What is the 50-30-20 budget rule?', 'what is a 3-4-5 triangle', 'What is a 4-4-2 formation', 'What is a 2x4?', 'what does 5x5 mean in weight training', 'What is 9/11?', 'what is 24/7'])
      assert.equal(sum(ask), null, ask)
  })
  await check('the word percent counts, also at the end', () => {
    for (const [ask, want] of [['what is 150 times 20 percent', '30'], ['what is 50 plus 20 percent', '60'], ['what is 80 minus 25 percent', '60'], ['what is 200 divided by 50 percent', '400'], ['what is 20 percent times 150', '30'], ['what is 20 percent plus 5 percent', '0.25'], ['what is 20 percent of 150 plus 10', '40']])
      assert.equal(sum(ask)?.value, want, ask)
  })
  await check('signs that are only a part of the question are not answered alone', () => {
    for (const ask of ['what is the square root of 16 + 9', 'what is the cube root of 20 + 7', 'what is sqrt of 9 * 4', 'what is half of 10 + 2', 'what is a third of 9 + 3', 'what is double 3 + 4', 'what is twice 5 + 1', 'what is negative 3 + 5', 'what is the average of 80 + 90', 'what is the square of 3 + 1', 'what is the factorial of 3 + 2', 'what is √16 + 9', "what's a normal tip, 15-20 percent?", 'is 15-20% a normal tip', 'how much is 15-20 percent of 80', 'what is 10-15% of 200', 'what is a 3.5 - 4 percent raise worth', 'what is the absolute value of 3 - 8', 'what is ten percent of 50 + 5',
      'what is ten times 3 + 2', 'what is 4 + 2 times three', 'what is 1 + 2 minus three', 'what is 3 + 4 factorial', 'what is 3 + 4 dozen', 'what is 20 + 5 thousand', 'what is 3 + 4 mod 5', 'what is 6 + 3 over 3', 'what is 3 + 4 halves', 'what is 3 + 4 all squared', 'what is 3 + 4 then doubled', 'what is 3 + 4, doubled', 'what is 3 + 4 and then times 2', 'what is 2 * 3 to the 4th', 'what is 2 + 2 raised to 3',
      'add 5 to 3 * 4', 'subtract 5 from 10 + 2', 'multiply 5 by 3 + 4', 'divide 3 + 4 by 7', 'what is the sum of 3 + 4 and 5', 'what is the sum of 5 and 3 * 4'])
      assert.equal(sum(ask), null, ask)
    // The honest twins: a word that names the result or says how to write it changes nothing.
    for (const [ask, want] of [['what is the sum of 3 + 4', '7'], ['what is the result of 12 * 12?', '144'], ['what is the product of 3 * 4', '12'], ['what is 3 + 4 then?', '7'], ['what is 12 * 12 to 2 decimals', '144'], ['what is 22 / 7 to 10 decimals', '3.1428571429'], ['what is 100 - 20 percent', '80'], ['what is 20 percent of 80', '16'], ['what is 7 / 2 to the nearest whole number', '3.5'], ['what is 12 + 5 hours', '17'], ['what is 2 + 2 and is it even', '4'], ['what is 3 + 4 by the way', '7'], ['what is 3 + 4 - thanks', '7'], ['what is minus 3 + 5', '2'], ['what is 3 + 4 squared', '19']])
      assert.equal(sum(ask)?.value, want, ask)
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
  const names = (r) => r.body.tools.map((t) => t.function.name).join()
  const engine = (p, pieces, kind = 'K', wish = 'N', danger = 'N', goes = 'N') => ({ calls: 0, async json(at, body) { if (at === '/tokenize') return { tokens: Array(pieces || 1) }; if (body?.max_tokens === 1) return { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: /keep off the internet/.test(body.messages[0].content) ? wish : /badly hurt/.test(body.messages[0].content) ? (danger.call ? danger(body.messages[1].content) : danger) : /same work once more/.test(body.messages[0].content) ? (goes.call ? goes(body.messages[1].content) : goes) : kind, logprob: -0.1 }] }] } }] }; this.calls++; return { timings: { predicted_per_second: 90 }, choices: [{ logprobs: { content: Array(10).fill({ logprob: p }) } }] } } })
  const tool = (name) => ({ type: 'function', function: { name } })
  const go = async (ask, p, { mode = 'work', before = [], after = [], turn = {}, tools = ['read', 'research_web'], pieces, kind, wish, danger, goes, used = 100, state, beside = [], signal = new AbortController().signal } = {}) => {
    const body = { messages: [{ role: 'system', content: 's' }, ...before, { role: 'user', content: [{ type: 'text', text: ask }, ...beside] }, ...after], tools: tools.map(tool), tool_choice: 'auto' }
    const e = Object.assign(engine(p, pieces, kind, wish, danger, goes), { state })
    await prepare({ engine: e, body, turn, ask, folder: dir, mode, signal, used })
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
    await check('a step that can hurt somebody comes from a page, also where the model knows it by heart', async () => {
      const ask = 'How do I jump start a car?', risk = /wrong step in this can badly hurt somebody/
      for (const kind of ['K', 'W']) {
        const r = await go(ask, -0.1, { kind, danger: 'Y' })
        assert.equal(r.body.tool_choice, 'required'); assert.match(r.said, risk); assert.doesNotMatch(r.said, /what comes to mind may be old/)
        assert.equal(r.turn.known, false); assert.equal(r.turn.onlyWords, false); assert.equal(r.turn.truth.alarm, false)
        // The app types the question into the search by itself, and that search is the careful one.
        assert.equal(r.turn.careful, 'risk'); assert.doesNotMatch(r.said, /call emergency services/); assert.match(r.said, /first paragraph give the most important warning of that page/); assert.deepEqual(r.turn.truth.page, { tool: 'research_web', input: { action: 'web_search', query: ask } })
      }
      for (const [said, query] of [['What do I do when somebody chokes?', 'What do I do when somebody chokes?'], ['My son is choking!', 'My son is choking, what to do']]) {
        const r = await go(said, -0.1, { danger: 'A' }); assert.equal(r.turn.truth.alarm, true); assert.equal(r.turn.careful, 'alarm'); assert.equal(r.turn.truth.page.input.query, query); assert.match(r.said, /one to call emergency services, and one with what the page says must never be done/); assert.doesNotMatch(r.said, /most important warning/)
      }
      const gas = await go('What do I do if I smell gas in my house?', -0.1, { danger: 'A' }); assert.equal(gas.turn.truth.alarm, 'out'); assert.match(gas.said, /one to get everybody out at once and to call emergency services from outside, and one with what the page says must never be done/)
      assert.equal((await go('How do I fix a gas leak on my stove?', -0.1, { danger: 'Y' })).turn.truth.alarm, false, 'dangerous work is no emergency')
      // What the model said in the pause behind the last word is not asked again, and something on this PC is none of it.
      const { soon, drop } = require('../app/need.cjs'); soon(engine(-0.1), ask, async () => ({ danger: 'risk' })); assert.equal((await go(ask, -0.1)).turn.careful, 'risk'); drop()
      assert.ok(!(await go(ask, -0.1, { kind: 'L', danger: 'Y' })).turn.careful)
      // An everyday question is answered at once. Without a way to the web, and in Chat, all stays as it was.
      const easy = await go('How do I poach an egg?', -0.1); assert.equal(easy.body.tool_choice, 'auto'); assert.equal(easy.turn.known, true); assert.ok(!easy.turn.careful)
      for (const more of [{ tools: ['read'] }, { mode: 'chat', tools: [] }]) { const r = await go(ask, -0.1, { danger: 'Y', ...more }); assert.equal(r.body.tool_choice, 'auto'); assert.doesNotMatch(r.said, risk) }
      // The steps stand in the chat already, or the person wants nothing about it on the web.
      const page = [{ role: 'user', content: ask }, { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'research_web', arguments: '{"action":"fetch_url"}' } }] }, { role: 'tool', tool_call_id: '1', content: '{"text":"How to jump start a car. Clamp the red cable first, the black clamp goes to bare metal."}' }, { role: 'assistant', content: 'Red first.' }]
      const next = await go('And which clamp do I take off first?', -0.1, { danger: 'Y', before: page }); assert.equal(next.body.tool_choice, 'auto'); assert.match(next.said, /Take the answer from the page in this chat that shows it/); assert.equal(next.turn.known, false); assert.equal(next.turn.careful, 'risk')
      const plain = await go('How do I clamp the red cable?', -0.1, { danger: 'Y', before: page }); assert.match(plain.said, /Take the answer from the page in this chat that shows it/); assert.doesNotMatch(plain.said, /emergency services/); assert.equal(plain.turn.truth.page, undefined)
      assert.match((await go('What do I do with the red cable?', -0.1, { danger: 'A', before: page })).said, /Take the answer from the page in this chat that shows it[^]*emergency services/)
      // What the model itself has said before is no page.
      assert.equal((await go(ask, -0.1, { danger: 'Y', before: [{ role: 'user', content: 'Tell me about cars.' }, { role: 'assistant', content: 'You can jump start a car. Clamp red first.' }] })).body.tool_choice, 'required')
      // The page is about something else, so there is another look. A question that leans on the chat is worded by the model, since "do it" finds nothing.
      const on = await go('Okay, how do I replace a light switch?', -0.1, { danger: 'Y', before: page }); assert.equal(on.body.tool_choice, 'required'); assert.equal(on.turn.truth.page.input.query, 'how do I replace a light switch?')
      for (const said of ['Do I need goggles for that?', 'And do I need goggles?']) { const r = await go(said, -0.1, { danger: 'Y', before: page }); assert.equal(r.body.tool_choice, 'required', said); assert.equal(r.turn.truth.page, undefined, said) }
      assert.equal((await go('Is it safe to touch the terminals?', -0.1, { danger: 'Y', before: page })).turn.truth.page.input.query, 'Is it safe to touch the terminals?')
      const kept = await go(ask + ' Do not look it up online.', -0.1, { danger: 'Y', wish: 'Y' }); assert.equal(kept.body.tool_choice, 'auto'); assert.match(kept.said, /wants nothing about this on the web/); assert.ok(!kept.turn.truth.alarm)
    })
    await check('a question that goes on with a dangerous one is judged and looked up together with it', async () => {
      const T = require('../app/page-tables.cjs'), need = require('../app/need.cjs'), can = 'How do I can green beans at home?', spoken = '\n\n<system-reminder>The person said this aloud. Be short.</system-reminder>'
      const text = ['Table 1. Pressure for a dial gauge', '| Jar | Time | 0 - 2,000 ft | Above 2,000 ft |', '| Pints | 20 min | 11 lb | 12 lb |', '| Quarts | 25 min | 11 lb | 12 lb |'].join('\n'), found = { role: 'tool', content: JSON.stringify({ note: T.note(text, 'risk'), opened_page: { title: 'Beans', url: 'https://nchfp.uga.edu/beans', text } }) }
      const person = (content) => ({ role: 'user', content }), model = (content) => ({ role: 'assistant', content }), page = { role: 'tool', content: '{"query":"q","opened_page":{"url":"https://www.aaa.com/jump","text":"Red first."}}' }, tables = model('Use a pressure canner.' + T.take([{ ...found }]).block)
      const chat = [person(can + spoken), found, tables], looks = (r, why) => { assert.equal(r.body.tool_choice, 'required', why); assert.equal(r.turn.careful, 'risk', why); assert.equal(r.turn.known, false, why); assert.match(r.said, /wrong step in this can badly hurt somebody/, why); assert.deepEqual([r.turn.truth.tool, r.turn.truth.page], ['research_web', undefined], why) }
      // Yes only for exactly these requests, so nothing else of the chat is taken for a part of them.
      const goes = (...said) => (asked) => (asked === `Before: ${said.slice(0, -1).join(' ')}\nNow: ${said.at(-1)}\nLetter:` ? 'Y' : 'N')
      // By itself "And for beef?" says nothing, and the model can take it for anything. Typed into the search as it stands it finds a shop, so the model words that.
      for (const kind of ['K', 'W', 'L', 'T']) looks(await go('And for beef?', -0.1, { kind, before: chat, goes: goes(can, 'And for beef?') }), kind)
      const sky = await go('What about the birds?', -0.1, { before: chat, danger: 'Y' }); assert.equal(sky.body.tool_choice, 'auto'); assert.ok(!sky.turn.careful, 'another matter stays as it was')
      // A row and a column of the tables below the answer before: nobody waits for another look or for a thought. The app picks the column for the height, and puts the tables below once more.
      for (const said of ['And for quarts at 3,000 feet?', 'What pressure do I need for quarts at 3,000 feet?', 'I live at 3,000 feet. How many pounds for pints?']) for (const more of [{}, { mode: 'chat', tools: [] }]) {
        const r = await go(said, -0.1, { before: chat, goes: 'Y', ...more }); assert.equal(r.body.tool_choice, 'auto', said); const { note } = r.turn.truth; assert.ok(r.said.includes(note) && note.startsWith(T.THERE) && note.includes('| Above 2,000 ft |') && !note.includes('0 - 2,000 ft'), said); assert.deepEqual([r.turn.careful, r.turn.known, r.calls], ['risk', true, 0], said)
      }
      // The app has asked how high the person lives. A town stands in no column, so the page is looked up again, with the town beside the question.
      const back = '(Asked back: How high above the sea do you live?)', asked = [...chat, person('And for quarts?'), tables]
      looks(await go('I live in Denver.', -0.1, { before: asked, goes: goes(can, 'And for quarts?', back, 'I live in Denver.') }), 'a town')
      for (const said of ['About three thousand.', "I don't know."]) { const r = await go(said, -0.1, { before: asked, goes: 'Y' }); assert.deepEqual([r.body.tool_choice, r.turn.careful, r.turn.known], ['auto', 'risk', true], said); assert.ok(r.turn.truth.note.startsWith(T.THERE), said) }
      // What the run of them is: an okay says nothing, a question of its own ends it, and the last three are enough.
      const beef = [person('And for beef?'), page, model('Beef needs more time.')], car = [person('How do I jump start a car?' + spoken), page, model('Red first.')], sun = [person('Why is the sky blue?'), model('The light.')]
      for (const [before, ...said] of [[[...chat, ...beef], can, 'And for beef?', 'And for quarts?'], [[...chat, person('Okay, thanks!'), model('You are welcome.')], can, 'And for pork?'], [[...sun, ...chat], can, 'And for pork?'], [[...car, ...chat, ...beef, ...car], can, 'And for beef?', 'How do I jump start a car?', 'And in the rain?'], [[page, ...car], 'How do I jump start a car?', 'And in the rain?'], [[...chat, person('And for quarts?'), tables, ...beef], can, 'And for quarts?', 'And for beef?', 'And for pork?'], [[...chat, person('<task>\nAnd for corn?\n</task>')], can, 'And for pork?']]) looks(await go(said.at(-1), -0.1, { before, goes: goes(...said) }), said.join())
      for (const before of [[], sun, [...chat, ...sun], [...chat, person('What is the weather in Oslo?'), { role: 'tool', content: '{"results":[]}' }, model('Sunny.')], [...chat, person('What does "opened_page": mean?'), model('Nothing.')], [...chat, person([{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }]), model('A jar of beef.')]]) { let times = 0; const r = await go('And for beef?', -0.1, { before, danger: 'Y', goes: () => { times++; return 'Y' } }); assert.deepEqual([r.body.tool_choice, r.turn.careful, times], ['auto', undefined, 0], 'nobody is asked behind an everyday question') }
      // Somebody can have pasted a whole page into the first question. All of it would take the model longer than anybody waits for a letter.
      let long = 0; looks(await go('And for beef?', -0.1, { before: [person('My recipe. '.repeat(900) + can), page, model('Use a pressure canner.')], goes: (asked) => { long = asked.length; return 'Y' } }), 'a long one'); assert.ok(long > 600 && long < 700, String(long))
      // The model judges both together. In the pause behind the last word it was asked about the new words alone.
      const danger = (said) => (said.includes('How do I jump start a car? ') ? 'Y' : 'N'), truck = 'What do I do if it is a truck?'
      need.soon(engine(-0.1), truck, async () => ({ danger: '' })); looks(await go(truck, -0.1, { before: car, danger, goes: 'Y' }), truck); need.drop()
      looks(await go('And for a truck?', -0.1, { before: car, goes: 'Y' }), 'it goes on with a dangerous one, so no letter can say that it is none')
      const gas = [person('What do I do if I smell gas in my house?'), page, model('Go out.')], alarm = (s) => (s.includes('smell gas') || s.includes('choking') ? 'A' : 'N')
      for (const s of ['And if it is at night?', 'My son is choking in there!']) assert.equal((await go(s, -0.1, { danger: alarm, goes: 'Y', before: gas })).turn.truth.alarm, 'out', s)
      // An emergency behind green beans is one by itself, whatever the model says about the two.
      for (const goes of ['Y', 'N']) assert.equal((await go('My son is choking!', -0.1, { danger: alarm, goes, before: chat })).turn.careful, 'alarm', goes)
      assert.equal((await go('My son is choking!', -0.1, { danger: alarm, goes: 'N', before: gas })).turn.truth.alarm, true, 'the gas is another matter')
      // That the word stands on the page of the beans is no answer about the beef. Without a way to the web nothing is demanded, and a doubt about what stands in the tables is no reason to search
      // the web for "And for quarts at 3,000 feet?".
      looks(await go('And for beef?', -0.1, { goes: 'Y', before: [person(can), { ...model(''), tool_calls: [{ id: '1', function: { name: 'research_web', arguments: '{"action":"web_search"}' } }] }, { ...page, tool_call_id: '1', content: page.content.replace('Red', 'Beef takes longer. Red') }, model('Use a pressure canner.')] }), 'on the page')
      for (const [said, more] of [['And for beef?', { goes: 'Y', tools: ['read'] }], ['Are you sure?', { kind: 'W', before: [...chat, person('And for quarts at 3,000 feet?'), tables] }]]) { const r = await go(said, -0.1, { before: chat, ...more }); assert.ok(!r.turn.careful && !r.said.includes('And for quarts at 3,000 feet?"'), said) }
      // Whoever speaks into it gets no answer any more.
      const stop = new AbortController(); await assert.rejects(go('And for beef?', -0.1, { before: car, goes: 'Y', danger: () => { stop.abort(); throw new Error('gone') }, signal: stop.signal }), { name: 'AbortError' })
    })
    await check('the page that the careful search has opened is answered from at once', async () => {
      const ask = 'How do I jump start a car?', page = 'How to jump start a car. Clamp the red cable to the dead battery first.', time = { role: 'user', content: '<system-reminder>\nTime sampled: now\n</system-reminder>' }
      const look = (id = '1') => ({ role: 'assistant', content: '', tool_calls: [{ id, function: { name: 'research_web', arguments: '{"action":"web_search"}' } }] })
      const found = (content, id = '1') => ({ role: 'tool', tool_call_id: id, content: typeof content === 'string' ? content : JSON.stringify(content) }), opened = (text) => found({ query: ask, count: 1, results: [{ url: 'https://www.aaa.com/jump' }], opened_page: { url: 'https://www.aaa.com/jump', text } })
      const at = async (said, after, turn = {}) => (await go(said, -0.1, { after, turn: { careful: 'risk', truth: { act: true, tool: 'research_web', note: 'N' }, ...turn } })).turn.handed
      for (const after of [[look(), opened(page)], [look(), opened(page), time]]) assert.equal(await at(ask, after), true)
      assert.equal(await at('My son is choking! What do I do?', [look(), opened('Choking is an emergency. Your son or anybody else needs back blows.')]), true)
      // The page is about something else, none was found, it is the second look already, or more than the steps is wanted.
      for (const after of [[], [look()], [look(), opened('How to change a tire. Loosen the nuts first.')], [look(), found({ query: ask, count: 0, results: [], error: 'No page.' })], [look(), found('Cancelled')], [look(), found({ results: [] }), look('2'), found({ opened_page: { text: page } }, '2')]]) assert.equal(await at(ask, after), false, JSON.stringify(after).slice(0, 200))
      for (const said of [ask + ' Put the steps in a file.', 'How do I jump start a car and save it as a PDF?', 'How do I jump start a car with the cable in this document?']) assert.equal(await at(said, [look(), opened(page + ' Cable, steps, put, save, file, document.')]), false, said)
      assert.equal(await at(ask, [look(), opened(page)], { careful: undefined }), false, 'an ordinary question')
      // Without the internet nobody in danger waits for a thought. Where there are pages left, the model may open one.
      for (const [left, want] of [[[], true], [[{ url: 'https://www.redcross.org/choking' }], false]]) assert.equal(await at('My son is choking!', [look(), found({ query: 'x', count: left.length, results: left, error: 'No page.' })], { careful: 'alarm' }), want)
    })
    await check('how something is done on a phone or a router is told at once, and no tool is demanded', async () => {
      for (const kind of ['L', 'K']) {
        const r = await go('How do I reset my router?', -0.1, { kind })
        assert.equal(r.body.tool_choice, 'auto'); assert.equal(r.turn.known, true); assert.match(r.said, /the usual steps on the device itself/); assert.doesNotMatch(r.said, /Start with the tool that fits/)
      }
      const log = await go('How do I log in to my router?', -0.1, { kind: 'L' })
      assert.equal(log.body.tool_choice, 'required'); assert.doesNotMatch(log.said, /on the device itself/)
      assert.match((await go('How do I unlock my phone abroad?', -0.1, { kind: 'W' })).said, /research_web/)
    })
    await check('where words are all that is wanted, a spoken answer ends with them', async () => {
      const words = async (ask, more) => !!(await go(ask, -0.1, more)).turn.onlyWords, later = [{ role: 'user', content: 'fix the page' }, { role: 'assistant', content: 'Done.' }]
      for (const before of [[], later]) for (const ask of ['What is compound interest?', 'How do I tie a bow tie?', 'whats the capital of australia', 'What is 17 times 23?', 'How do I reset my router?']) assert.equal(await words(ask, { before }), true, ask)
      for (const before of [[], later]) assert.equal(await words('Thank you so much', { kind: 'T', before }), true)
      // In the middle of a chat a short word can be a go ahead, and "does it work" is about what was made there. An order stays one, also where it is sorted as small talk.
      assert.equal(await words('go ahead', { kind: 'T', before: later }), false); assert.equal(await words('Does it work now?', { before: later }), false); assert.equal(await words('Play some jazz', { kind: 'T' }), false)
      for (const [ask, kind] of [['Make a presentation about volcanoes.', 'K'], ['What is 17 times 23? Then save it in a file.', 'K'], ['disk usage please', 'L'], ['cheapest 27 inch monitor', 'W'], ['Fix the typos in my essay.', 'K']]) assert.equal(await words(ask, { kind }), false, ask)
    })
    await check('186: a unit is converted by the app and not in the head of the model', async () => {
      for (const mode of ['work', 'chat']) {
        const r = await go('convert 25 kWh to BTU', -0.05, { mode, ...(mode === 'chat' && { tools: [] }) })
        assert.match(r.said, /The app calculated this exactly: 25 kWh = 85303\.52\d* BTU\. Give this result, rounded as usual/)
        assert.equal(r.body.tool_choice, 'auto')
      }
      assert.doesNotMatch((await go('10 ways to relax', -0.05)).said, /calculated/)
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
      // Nor after a summary, which takes the steps of the request out of the chat.
      const turn = {}, ask = 'summarize contract.txt in five points'
      assert.equal((await go(ask, -0.1, { turn })).body.tool_choice, 'required')
      turn.looked = true
      assert.equal((await go(ask, -0.1, { turn, before: [{ role: 'user', content: '<summary>contract.txt was read. Fee: 10</summary>' }] })).body.tool_choice, 'auto')
    })
    await check('the short list of a small device gives the web tools back for a fact that has to be looked up', async () => {
      const turn = () => ({ hiddenTools: ['git_ops', 'research_web', 'web_fetch'].map(tool) })
      const fact = await go('who was elmar vostrikov-hale', -0.6, { turn: turn(), tools: ['read', 'more_tools'] })
      assert.equal(names(fact), 'read,more_tools,research_web,web_fetch'); assert.equal(fact.body.tool_choice, 'required')
      assert.ok(fact.turn.late && names(await go('Does Lidl open on Sunday in Berlin?', -0.1, { turn: turn(), tools: ['read', 'more_tools'] })).endsWith('research_web,web_fetch'))
      assert.equal(names(await go('what penalty do we pay according to contract.txt', -0.1, { turn: turn(), tools: ['read', 'more_tools'] })), 'read,more_tools')
    })
    await check('the app demands no web search where the person wants none', async () => {
      // Which sentences are such a wish is up to the model. Here it only says yes or no.
      for (const [ask, p, kind] of [['who was elmar vostrikov-hale', -0.6, 'K'], ['cheapest 27 inch monitor', -0.1, 'W'], ['Does Lidl open on Sunday in Berlin?', -0.1, 'K']])
        for (const at of [{ tools: ['read', 'research_web'] }, { hidden: [tool('research_web')], tools: ['read', 'more_tools'] }]) {
          const run = (wish) => go(ask, p, { tools: at.tools, turn: { hiddenTools: at.hidden }, kind, wish }), kept = await run('Y'), free = await run('N')
          assert.equal(free.body.tool_choice, 'required', ask); assert.ok(names(free).includes('research_web'), ask); assert.doesNotMatch(free.said, /wants nothing about this on the web/)
          assert.equal(kept.body.tool_choice, 'auto', ask); assert.equal(names(kept), at.tools.join(), ask); assert.match(kept.said, /wants nothing about this on the web/, ask); assert.doesNotMatch(kept.said, /research_web/, ask)
        }
      // What the person keeps on this PC is still looked up there.
      assert.match((await go('How much is my rent now? Keep this private.', -0.1, { tools: ['read', 'research_web'], wish: 'Y' })).said, /wants nothing about this on the web.*in a file of the project/)
      // Where one more question makes the engine read a long chat again, it needs a word that speaks of such a wish.
      const costly = async (ask) => (await go(ask, -0.1, { tools: ['read', 'research_web'], wish: 'Y', used: 20000, state: { cacheRam: 0 } })).body.tool_choice
      assert.equal(await costly('Does Lidl open on Sunday in Berlin?'), 'required'); assert.equal(await costly('Does Lidl open on Sunday in Berlin? Stay offline.'), 'auto')
      // A file of the person is opened as before, and nobody asks about the web.
      assert.equal((await go('what penalty do we pay according to contract.txt', -0.1, { wish: 'Y' })).body.tool_choice, 'required')
    })
    await check('a named file is opened first, also beside a picture or a scan', async () => {
      // Issue 87: with a scanned PDF attached the model made up the totals of a file that it never opened.
      const beside = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }]
      const r = await go('Look at the scanned fee list I attached and reconcile it against contract.txt: what is missing?', -0.1, { beside })
      assert.equal(r.body.tool_choice, 'required')
      assert.match(r.said, /contract\.txt|tool/i)
      for (const ask of ['what is on this picture?', 'who was elmar vostrikov-hale', 'is this nothere.txt?']) assert.equal((await go(ask, -0.6, { beside })).body.tool_choice, 'auto', ask)
      assert.equal((await go('how do I make contract.txt from this picture', -0.1, { beside })).body.tool_choice, 'auto')
    })
    await check('406: figures on an attached picture are worked out with a script, and what only has to be read needs none', async () => {
      const beside = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }], tools = ['read', 'run_python'], { figures } = require('../app/harness-intel.cjs')
      const asks = ['someone sent me a screenshot of PO-7741 instead of the spreadsheet. can you give me the exact subtotal, the 8.5% tax, and the final total?', 'add up the prices in this screenshot', 'what is the average of these numbers?', 'split this bill between 3 people', 'what would it cost with 15% off?', 'how much do we each owe if we are four', 'Wie hoch ist die Summe der Beträge?']
      const reads = ['How many people are in this picture?', 'what is the total on this receipt?', 'how much is the coffee?', 'what percentage does the battery show?', 'explain this diagram', 'which month had the highest sales?', 'count the cars', 'read the title', 'estimate the total calories', 'what does the subtotal mean?', 'add a caption to this', 'what is the difference between these two pictures?']
      for (const ask of asks) { const r = await go(ask, -0.1, { beside, tools }); assert.equal(r.body.tool_choice, 'required', ask); assert.equal(r.turn.truth.tool, 'run_python', ask); assert.match(r.said, /Never add or multiply figures from a picture in your head/, ask) }
      for (const ask of reads) { const r = await go(ask, -0.6, { beside, tools }); assert.equal(r.body.tool_choice, 'auto', ask); assert.equal(figures(ask), false, ask) }
      // Without scripts, in a plain chat or without a picture nothing of it is said.
      for (const over of [{ beside }, { beside, tools: [], mode: 'chat' }, { tools }]) assert.doesNotMatch((await go(asks[0], -0.1, over)).said, /figures from a picture/)
      // A workbook from a receipt needs the script too, and keeps the note about its kind.
      const book = await go('make an excel file of this receipt with totals', -0.1, { beside, tools: [...tools, 'write'] }); assert.equal(book.body.tool_choice, 'required'); assert.match(book.said, /figures from a picture/); assert.match(book.said, /\.xlsx/)
    })
    await check('a question about one short text file opens it without the model', async () => {
      assert.equal((await go('how heavy is it in contract.txt', -0.1)).turn.truth.open, 'contract.txt')
      for (const ask of ['delete contract.txt', 'how many bytes is contract.txt', 'translate contract.txt', 'how many lines does contract.txt have', 'rename contract.txt to a.txt, what is the result']) assert.equal((await go(ask, -0.1)).turn.truth?.open, undefined, ask)
      // 171: a document that is made from a text starts with that text, not with a script that guesses how it is laid out.
      for (const ask of ['Turn contract.txt into a clean Word document', 'convert contract.txt to a one page PDF', 'Make contract.txt into slides.pptx, five slides']) assert.equal((await go(ask, -0.1)).turn.truth?.open, 'contract.txt', ask)
      for (const ask of ['convert contract.txt to base64', 'move contract.txt into the folder old', 'make a new file called plan.txt in this folder']) assert.equal((await go(ask, -0.1)).turn.truth?.open, undefined, ask)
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
      assert.equal((await go('who won the 1961 Drovkarn medal', -0.35, { pieces: 4 })).body.tool_choice, 'required')
      assert.equal((await go('who won the 1961 Drovkarn medal', -0.05, { pieces: 4 })).body.tool_choice, 'auto')
      assert.equal((await go('who won the first world cup', -0.35, { pieces: 1 })).body.tool_choice, 'auto')
    })
    await check('how sure the model is, is read from the words that the question does not hold', async () => {
      const list = (...l) => l.map(([token, logprob]) => ({ token, logprob })), near = (is, want) => assert.ok(Math.abs(is - want) < 1e-9, `${is} instead of ${want}`)
      // The words of the question come without any doubt. A name counts with all of its pieces, a sign and a pair of stars count nothing.
      const made = list(['The', 0], [' mayor', 0], [' of', 0], [' Dayton', 0], [' in', 0], [' ', 0], ['1', 0], ['9', 0], ['7', 0], ['4', 0], [' was', 0], [' **', -0.2], ['Paul', -1.8], [' Leon', -0.3], ['ard', -0.1], ['**', -1], ['.', -1])
      near(sureness('Who was the mayor of Dayton in 1974?', made), -1.2)
      // All of it stands in the question already: then these words have to do. A piece that the model hardly believed in counts no more than six.
      near(sureness('Is water wet?', list(['Water', -0.1], [' is', -0.1], [' wet', -0.1])), -0.1)
      near(sureness('who was it', list([' Xo', -40])), -6)
      // The name from the answer before is no news either.
      const asked = [], engine = { json: async (_, body) => (asked.push(body), { choices: [{ logprobs: { content: list(['Alan', 0], [' Turing', 0], [' died', -0.2], [' in', 0], [' ', 0], ['1954', -0.4], ['.', 0]) } }] }) }
      const before = [{ role: 'user', content: 'Who was Alan Turing?' }, { role: 'assistant', content: 'Alan Turing was a mathematician.' }], signal = new AbortController().signal
      near(await certainty(engine, 'when did he die', before, signal), -0.2)
      near(await certainty(engine, 'when did he die', [], signal), -0.12)
      assert.equal(asked[0].messages.length, 4)
      assert.equal(await certainty({ json: async () => ({ choices: [{}] }) }, 'who was turing', [], signal), undefined)
    })
    await check('an answer that denies the thing is no knowledge, however sure it sounds', async () => {
      const says = (content) => certainty({ json: async () => ({ choices: [{ message: { content }, logprobs: { content: Array(9).fill({ token: ' x', logprob: -0.01 }) } }] }) }, 'what does git maintenance do', [], new AbortController().signal)
      for (const text of ['Git maintenance does not exist as a command.', 'There is no `git maintenance` command in Git.', 'There is no such thing as the Grohul theorem.', 'There is no historical treaty known as the Treaty of Kiel.', "There isn't a function called TOCOL.", 'She never existed.', 'It is not a real medical condition.', 'QZRT is not a recognized abbreviation.', 'The library does not have an `autoclean()` function.', 'NumPy does not have a function named gridfold.', 'The exact number is not known.'])
        assert.ok((await says(text)) < LIMIT, text)
      for (const text of ['Git maintenance runs tasks that keep a repository fast.', 'Penguins do not live in the Arctic.', 'Venus does not have any moons.', 'Pluto is not a planet.', 'There is no last digit of pi.', 'It is 13, not the standard 12.', 'Switzerland does not have a coast.'])
        assert.ok((await says(text)) > LIMIT, text)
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
    await check('of a list that was fetched only in part, the app itself reads the rest', async () => {
      const web = ['read', 'web_fetch', 'research_web', 'web_browser'], url = 'https://halden.example/lamps', cheapest = `Go to ${url} and tell me the cheapest lamp and its price.`
      const lamps = [['Fjord 2', 48], ['Oslo 3', 129], ['Alta 2', 75], ['Bergen 4', 210], ['Kiruna 1', 39], ['Narvik 2', 64]].map(([n, p]) => `${n} | $${p}.00`), pages = [2, 3, 4].map((n) => `[${n}](/lamps?page=${n})`)
      const call = (id, name, input, content) => [{ role: 'assistant', content: '', tool_calls: [{ id, function: { name, arguments: JSON.stringify(input) } }] }, { role: 'tool', tool_call_id: id, content }]
      const step = async (lines, ask = cheapest, { tools = web, more = [], mode } = {}) => {
        const all = [{ role: 'user', content: ask }, ...call('1', 'web_fetch', { url }, [`Fetched ${url} (HTTP 200)`, ...lines].join('\n')), ...more]
        require('../app/outside.cjs').sift(all, new Set(tools))
        const r = await go(ask, -0.05, { tools, after: all.slice(1), mode })
        return [r.turn.truth?.page, r.body.tool_choice]
      }
      const whole = { tool: 'web_browser', input: { action: 'open', url, all: true } }
      assert.deepEqual(await step([...lamps, '1', ...pages]), [whole, 'required'])
      // All of the list was there, a summary needs no more of it, there is no browser, and the browser has already tried.
      for (const rest of [[lamps], [[...lamps, '1', ...pages], `Summarize ${url}`], [[...lamps, '1', ...pages], cheapest, { tools: ['read', 'web_fetch'] }], [[...lamps, '1', ...pages], cheapest, { more: call('2', 'web_browser', whole.input, 'Error: The page does not open.') }]])
        assert.deepEqual(await step(...rest), [undefined, 'auto'])
    })
    await check('a name from the own files is looked up there and not on the web', async () => {
      fs.mkdirSync(path.join(dir, 'logs')); fs.writeFileSync(path.join(dir, 'logs', 'auth.log'), 'Dec 22 03:02:11 FIN-SRV-02 sshd: Accepted password for svc-backup\nINC-4711 opened by Kofi Maher\nJürgen Groß-Weber sent an e-mail from New York\nCVE-2024-3094 and SHA-256 are named here\n')
      for (const [ask, name] of [['Who is svc-backup?', 'svc-backup'], ['Who owns the host fin-srv-02?', 'FIN-SRV-02'], ['Which department does Kofi Maher from alert INC-9 belong to?', 'Kofi Maher'], ['who is kofi maher', 'Kofi Maher'], ['Who is Jürgen Groß-Weber?', 'Jürgen Groß-Weber']]) {
        const r = await go(ask, -0.6)
        assert.equal(r.body.tool_choice, 'required', ask); assert.equal(r.turn.truth.tool, undefined, ask)
        assert.ok(r.said.includes(`"${name}" stands in ${path.join('logs', 'auth.log')}`), r.said); assert.doesNotMatch(r.said, /research_web now/); assert.match(r.said, /found nothing about it/)
      }
      // An everyday word can stand in a file too, so the way to the web stays open for what the whole world knows.
      for (const ask of ['who invented the e-mail', 'Who is the mayor of New York?']) assert.match((await go(ask, -0.6)).said, /never searched on the web[^]*the whole world knows, look it up with research_web/, ask)
      // What the whole world knows, a part of a longer name, and a name that no file holds still go to the web.
      for (const ask of ['what is CVE-2024-3094', 'what is SHA-256', 'who was elmar vostrikov-hale', 'Who makes the XPS-13?', 'Who makes the laptop XPS-13?', 'What is the RTX-4090?', 'How much does the server DL-380 weigh?', 'What is sys.argv?', 'what is SOC2', 'What is sa-east-1?', 'What is admin-ajax?']) assert.equal((await go(ask, -0.6)).turn.truth?.tool, 'research_web', ask)
      // A service account, a case number, the address of a person and a computer that somebody owns are names of the own systems, also when
      // no file holds them. A web search would only give them away.
      for (const [ask, name] of [['who is svc-back', 'svc-back'], ['Who owns the host FIN-WS-07?', 'FIN-WS-07'], ['What happened in INC0012345?', 'INC0012345'], ['Who opened TICKET-4711?', 'TICKET-4711'], ['Who is jane.doe@corp.example?', 'jane.doe@corp.example'], ['Who is logged in on the server db-prod-02?', 'db-prod-02']]) {
        const r = await go(ask, -0.6)
        assert.ok(r.turn.truth, ask); assert.equal(r.turn.truth.tool, undefined, ask); assert.equal(r.body.tool_choice, 'required', ask)
        assert.ok(r.said.includes(`"${name}" looks like a name from the person's own systems`), ask + ': ' + r.said); assert.match(r.said, /do not search the web for it[^]*found nothing about it/, ask); assert.doesNotMatch(r.said, /research_web/, ask)
      }
      assert.match((await go('When did anna.berg log in today? what time', -0.1)).said, /a file of the project, a connected service/)
    })
    await check('231: where something is mentioned is looked up in the own files, also in small letters', async () => {
      fs.writeFileSync(path.join(dir, 'notes_b.txt'), 'Call Ines on Monday.\nThe Harbor Contract ends in May.\nLove and osmosis.\n')
      for (const ask of ['wheres the harbor contract mentioned', "Where's the harbor contract mentioned?", 'where is our harbor contract referenced in my files', 'hey, can you tell me where the harbor contract is mentioned', 'where do we mention the harbor contract?', 'Where is "Harbor Contract" mentioned here?'])
        // Whatever the model would sort it as, and however sure it is.
        for (const [p, kind] of [[-0.1, 'W'], [-0.1, 'L'], [-0.6, 'K'], [-0.1, 'K']]) {
          const r = await go(ask, p, { kind })
          assert.equal(r.body.tool_choice, 'required', ask); assert.equal(r.turn.truth.tool, undefined, ask); assert.equal(r.turn.truth.home, true, ask)
          assert.match(r.said, /"harbor contract" stands in notes_b\.txt of this project/i, ask); assert.doesNotMatch(r.said, /research_web/, ask)
        }
      // A place that is named, other questions, and what no file holds go the way they went before.
      for (const ask of ['where is love mentioned in the bible', 'where was love recorded', 'where is osmosis used', 'where is the silver treaty mentioned', 'where is it mentioned'])
        assert.doesNotMatch((await go(ask, -0.6, { kind: 'W' })).said, /mentioned in their own files/, ask)
      assert.equal((await go('where is love mentioned in the bible', -0.6, { kind: 'W' })).turn.truth.tool, 'research_web')
      // Chat has no tools and no project to look in.
      assert.doesNotMatch((await go('wheres the harbor contract mentioned', -0.6, { mode: 'chat', tools: [] })).said, /notes_b/)
    })
    await check('an address that is evidence starts no step, and the model is told so', async () => {
      const web = ['read', 'web_fetch', 'research_web', 'web_browser']
      for (const ask of ['Do not open it. Is this link phishing? https://invoice.example.org/view?id=77', 'Alert from the proxy: ben visited https://invoice.example.org/view?id=77 at 09:14', 'Summarise this mail.\nFrom: Bank <a@b.example>\nSubject: Locked\nSign in at https://a.example/x or https://b.example/y']) {
        const r = await go(ask, -0.1, { kind: 'L', tools: web })
        assert.equal(r.body.tool_choice, 'auto', ask); assert.equal(r.turn.truth.page, undefined); assert.match(r.said, /is evidence[^]*Do not open/, ask)
      }
      // A file that is named is still read first, and an ordinary page is opened without the warning.
      const both = await go('is https://a.example/x from contract.txt malicious?', -0.1, { tools: web })
      assert.equal(both.body.tool_choice, 'required'); assert.equal(both.turn.truth.tool, 'read'); assert.match(both.said, /is evidence/)
      for (const ask of ['summarize https://halden.example/news/42', 'is http://localhost:3000/login safe?', 'is this mail from the bank real?']) assert.doesNotMatch((await go(ask, -0.1, { tools: web })).said, /is evidence/, ask)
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
