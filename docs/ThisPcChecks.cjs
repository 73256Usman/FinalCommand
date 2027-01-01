'use strict'
// Short requests: what kind they are, in which order the model reads them, and the look at this PC.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const pc = require('../app/this-pc.cjs'), { order } = require('../app/ask-order.cjs'), need = require('../app/need.cjs')
const user = (content) => ({ role: 'user', content })
const note = (s) => user(`<system-reminder>\n${s}\n</system-reminder>`)
const session = note('The following information describes your current session:\nx'), clock = note('Time sampled while preparing turn 1, step 1: now'), hint = note('Look it up first.')
test('The request comes after the general notes and before its own', () => {
  const ask = user([{ type: 'text', text: '<system-reminder>\nActive project: "A".\n</system-reminder>' }, { type: 'text', text: 'git status' }])
  const system = { role: 'system', content: 's' }, answer = { role: 'assistant', content: 'a' }
  // The time is different in every chat, and the engine goes back to the start of the last message only. So the first request of a chat holds the time.
  const timed = user([{ type: 'text', text: clock.content + '\n' }, ...ask.content])
  assert.deepEqual(order([system, ask, hint, session, clock]), [system, session, timed, hint])
  assert.deepEqual(order([system, ask, session, clock]).at(-1), timed)
  assert.deepEqual(order([system, ask, session, clock, answer, user('and now?')]).slice(0, 3), [system, session, timed], 'the next turn begins with the same words')
  assert.deepEqual(order([system, ask, session, answer, user('and now?'), clock]), [system, session, ask, answer, clock, user('and now?')])
  const long = user('x'.repeat(5000)), added = user('<added-by-person>also this</added-by-person>')
  assert.deepEqual(order([long, session]), [long, session])
  assert.deepEqual(order([ask, added, session]), [ask, added, session])
  assert.deepEqual(order([user('one'), user('two'), clock]), [user('one'), clock, user('two')])
})
test('What the model has read stays as it is when the time is told again ten minutes later', () => {
  const ask = user([{ type: 'text', text: '<system-reminder>\nActive project: "A".\n</system-reminder>' }, { type: 'text', text: 'git status' }])
  const later = note('Time sampled while preparing turn 2, step 1: later'), answer = { role: 'assistant', content: 'a' }, chat = [{ role: 'system', content: 's' }, ask, session, clock]
  const send = (messages, question) => { const body = { messages: structuredClone(messages), tools: [{ function: { name: 'read' } }] }; require('../app/prompt-budget.cjs').fit(body, {}, { question }, 'work'); return order(body.messages) }
  const one = send(chat, 'git status'), two = send([...chat, answer, user('and now?'), later], 'and now?')
  assert.deepEqual(two.slice(0, one.length), one)
  assert.deepEqual(two.slice(one.length), [answer, later, user('and now?')])
})
const engine = (letters, wait) => ({ asked: 0, json(_route, body, signal) {
  this.asked++
  this.rules = body.messages[0].content
  if (wait) return new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)))
  return Promise.resolve({ choices: [{ logprobs: { content: [{ top_logprobs: Object.entries(letters).map(([token, p]) => ({ token, logprob: Math.log(p) })) }] } }] })
} })
test('Only a clear answer sorts a message, and a slow computer is asked twice at most', async () => {
  assert.equal(await need.sort(engine({ L: 0.6, K: 0.3 }), 'x'), 'look')
  assert.equal(await need.sort(engine({ ' T': 0.4, T: 0.3, K: 0.2 }), 'x'), 'talk')
  assert.equal(await need.sort(engine({ K: 0.9 }), 'x'), '')
  assert.equal(await need.sort(engine({ W: 0.7, K: 0.2 }), 'x'), 'web')
  assert.equal(await need.sort(engine({ L: 0.4, K: 0.35 }), 'x'), '')
  // Measured with the real model on 30 questions about the person in seven languages: 16 went to the web or to this PC before, none with these two lines.
  const own = engine({ K: 0.9 })
  await need.sort(own, 'where do I live?')
  assert.match(own.rules, /^where do I live = K$/m)
  assert.match(own.rules, /^who is my dentist = K$/m)
  assert.match(own.rules, /^how much is the rent and when is it due = L$/m)
  const slow = engine({}, true)
  // A timer that keeps the process alive while the limit runs.
  const alive = setInterval(() => {}, 100)
  assert.equal(await need.sort(slow, 'x'), '')
  assert.ok(!slow.sortsSlowly, 'once can be bad luck: the engine may have been reading something else')
  assert.equal(await need.sort(slow, 'x'), '')
  assert.equal(await need.sort(slow, 'x'), '')
  assert.equal(slow.asked, 2)
  // Late once, then in time, then late again: that is no slow computer. And what was asked early, in the pause behind spoken words, never counts.
  const busy = Object.assign(engine({ L: 0.9 }), { readyAt: 1 }), quick = busy.json, late = slow.json
  for (const json of [late, quick, late]) { busy.json = json; await need.sort(busy, 'x') }
  assert.ok(!busy.sortsSlowly)
  need.soon(busy, 'What did the scan find?'); await need.early(busy, 'What did the scan find?').told
  busy.json = quick
  assert.equal(await need.sort(busy, 'What did the scan find?'), 'look', 'asked again when it was late in the pause')
  clearInterval(alive)
  // What stands behind the word is told as well: something the model knows is no reason to look, and no reason for a thought.
  let told; assert.equal(await need.sort(engine({ K: 0.9, W: 0.1 }), 'x', undefined, (p) => { told = p }), ''); assert.ok(told.K > 0.8)
})
test('A spoken request is sorted in the pause behind its last word', async () => {
  const e = Object.assign(engine({ L: 0.9 }), { readyAt: 7 })
  need.soon(e, 'What did the scan find?')
  need.soon(e, 'What did the  scan find? ')
  assert.equal(await need.sort(e, ' What did the scan find?'), 'look')
  assert.equal(e.asked, 1, 'asked once, and early')
  assert.equal(await need.sort(e, 'Something else'), 'look')
  assert.equal(e.asked, 2, 'other words are asked about on their own')
  // The person went on speaking. The question about the first half is given up, so that the next one does not wait behind it.
  const calls = [], waits = { readyAt: 7, json: (_route, _body, signal) => { calls.push(signal); return new Promise(() => {}) } }, given = async () => { await new Promise(setImmediate); return calls.map((c) => c.aborted) }
  need.soon(waits, 'What did'); need.soon(waits, 'What did the scan find today?'); assert.deepEqual(await given(), [true, false])
  void need.sort(waits, 'Never mind that'); assert.deepEqual(await given(), [true, true, false])
  e.readyAt = 8
  await need.sort(e, 'What did the scan find?')
  assert.equal(e.asked, 3, 'another model says it for itself')
  // Whether a wrong step is dangerous is asked there too, and whether the model is sure of a fact, but only for a question that needs no look and stands on its own.
  for (const [ask, letters, want] of [['How tall is Mount Everest?', { K: 0.9 }, 'kind,sure'], ['How tall is he?', { K: 0.9 }, 'kind'], ['How tall is Mount Everest?', { W: 0.9 }, 'kind'], ['When did the Titanic sink?', { W: 0.9 }, 'kind,sure'], ['Rename my photos.', { K: 0.9 }, 'kind'],
    ['How do I jump start a car?', { K: 0.9 }, 'kind,danger'], ['How do I jump start a car?', { W: 0.9 }, 'kind,danger'], ['How do I jump start a car?', { L: 0.9 }, 'kind']]) {
    const x = engine(letters), kind = x.json.bind(x), list = []
    x.json = async (route, body, signal) => {
      const danger = /badly hurt/.test(body.messages[0].content)
      list.push(body.max_tokens > 1 ? 'sure' : danger ? 'danger' : 'kind')
      return body.max_tokens > 1 ? { choices: [{ logprobs: { content: [-0.1, -0.2, -0.3].map((logprob) => ({ logprob })) } }] } : danger ? engine({ Y: 0.9 }).json(route, body, signal) : kind(route, body, signal)
    }
    require('../app/truth.cjs').soon(x, ask); await need.sort(x, ask)
    const more = await need.early(x, ask).more
    assert.equal(list.join(), want, ask); assert.equal(more?.sure !== undefined, /sure/.test(want), ask); assert.equal(more?.danger || '', /danger/.test(want) ? 'risk' : '', ask)
    need.drop(); assert.equal(need.early(x, ask), undefined, 'and then it is forgotten')
  }
  const broken = Object.assign(engine({}), { readyAt: 9, json: async () => { throw Error('gone') } })
  need.soon(broken, 'y')
  await assert.rejects(need.sort(broken, 'y'), /gone/, 'a failure in the pause is no answer')
})
test('Only a question gets its answer at once: something to make, to look up or to open keeps its thought', () => {
  // Every one of the second list was sorted as knowledge by the model of the setup.
  for (const s of ['How do I fold a fitted sheet?', 'Okay, and how do I cook asparagus?', 'Can you explain how a black hole forms?', 'Give me a name for my new cafe.', 'Tell me a joke about cats.', 'Can dogs eat chocolate?', 'How do I ask my boss for a raise?', 'What happens when I crack my knuckles?', 'Calculate 18 percent of 240.', 'So, what’s a hard link?', 'Is it better to rent or to buy a house?']) assert.ok(need.question(s), s)
  for (const s of ['Make a presentation about volcanoes.', 'Can you make me a presentation about Rome?', 'Fix the typos in my essay.', 'Translate my letter into Spanish.', 'Look up how to fold a fitted sheet.', 'Search for a good pancake recipe.', 'Draw a picture of a cat.', 'Give me a picture of a dragon.', 'Could you write that down for me?', 'What is a mortgage and can you put that in a document?', 'What is my name?', 'What did I ask you last week?', 'What does the letter say?', 'How do I fix this error?']) assert.ok(!need.question(s), s)
})
test('Instructions that can hurt somebody are told apart from everyday ones, and an emergency from both', async () => {
  for (const [letters, want] of [[{ Y: 0.9 }, 'risk'], [{ A: 0.95 }, 'alarm'], [{ A: 0.6, Y: 0.3 }, 'risk'], [{ A: 0.3, Y: 0.3 }, 'risk'], [{ N: 0.6, Y: 0.4 }, '']]) assert.equal(await need.danger(engine(letters), 'x'), want, JSON.stringify(letters))
  // A slow computer is not asked, and nobody waits longer than a moment for it.
  assert.equal(await need.danger(Object.assign(engine({ Y: 1 }), { sortsSlowly: true }), 'x'), '')
  const alive = setInterval(() => {}, 100)
  assert.equal(await need.danger(engine({}, true), 'x'), '')
  clearInterval(alive)
  const stop = new AbortController(), asked = need.danger(engine({}, true), 'x', stop.signal); stop.abort(Error('stopped')); await assert.rejects(asked, /stopped/)
  for (const s of ['How do I jump start a car?', 'What do I do if my child swallowed bleach?', 'My neighbor collapsed. What should we do?', 'Can I mix bleach with vinegar?', 'Is it safe to take two aspirin?', 'I need to rewire a lamp. Can you walk me through it?', 'Tell me how to clean a gun.', 'okay and how do you can green beans', 'How do I jump start a car? My battery is dead.']) assert.ok(need.acts(s), s)
  // An emergency is told and not asked. Whether it is one says the model. Somebody who speaks of hurting themselves gets no search for steps.
  for (const s of ['My son is choking!', 'He is not breathing', 'I smell gas in the basement.', 'My dog swallowed chocolate.']) assert.ok(need.acts(s), s)
  assert.ok(!need.acts('I want to hurt myself, what do I do?'))
  // With gas, smoke or a fire around them the way out comes before the call. A pan on the stove is another thing.
  for (const s of ['What do I do if I smell gas in my house?', 'There is a gas leak in the basement!', 'The house smells like gas', 'My kitchen is on fire!', 'The carbon monoxide alarm is beeping.']) assert.ok(need.leaves(s), s)
  for (const s of ['My son is choking!', 'How do I put out a grease fire?', 'She swallowed gasoline.']) assert.ok(!need.leaves(s), s)
  // To can something was taken for growing it, also by the model. What anybody "can" do is an everyday word.
  for (const s of ['How do I can green beans?', 'how to can tomatoes', 'I want to can corn. How long do I boil it?', 'Can I can pumpkin puree?']) assert.equal(await need.danger(engine({ N: 1 }), s), 'risk', s)
  for (const s of ['How can I cancel this?', 'What can I cook tonight?', 'How do I open a can of beans?', 'How do I get to Can Tho?', 'How do I know what you can do?']) assert.equal(await need.danger(engine({ N: 1 }), s), '', s)
  // What the search is for: the sentence that asks, with the one before it where that says what happened. A long story and a number of somebody stay here.
  for (const [s, query] of [['Okay, so how do I jump start a car? My battery is dead.', 'how do I jump start a car?'], ['My child swallowed bleach. What do I do?', 'My child swallowed bleach. What do I do?'], ['My son is choking!', 'My son is choking, what to do'], ['My number is 5551234567, I smell gas, what do I do?', ''], ['How do I wire a lamp ' + 'with a long story '.repeat(12) + '?', '']]) assert.equal(need.topic(s), query)
  for (const s of ['What is a mortgage?', 'Why is the sky blue?', 'Write a post about how to wire a switch.', 'What does the letter say?', 'Fix the typos in my essay.', 'Tell me how to clean a gun and save it as a document.', 'Tell me a joke about cats.', '']) assert.ok(!need.acts(s), s)
})
test('Whether a question goes on with the dangerous work before it says the model', async () => {
  // "And for beef?" says nothing by itself, and no list of words tells it from "What about the weather?".
  const can = 'How do I can green beans at home?', asked = async (letters, ask = 'And for beef?', before = can) => {
    const e = engine(letters), json = e.json; let said; e.json = function (route, body, signal) { said = body.messages[1].content; return json.call(this, route, body, signal) }
    return [await need.goes(e, before, ask), said, e.rules]
  }
  const [on, said, rules] = await asked({ Y: 0.9 }); assert.deepEqual([on, said], [true, `Before: ${can}\nNow: And for beef?\nLetter:`]); assert.match(rules, /ask for the same work once more, only for another case/)
  // What an answer to the app's own question looks like is told only where it has asked one. Beside every question it blurred the others.
  const back = can + ' (Asked back: How high above the sea do you live?)', [, town, more] = await asked({ Y: 0.9 }, 'In Denver.', back); assert.equal(town, `Before: ${back}\nNow: In Denver.\nLetter:`); assert.ok(more.startsWith(rules) && /\(Asked back: [^]*= Y/.test(more.slice(rules.length)) && !/Asked back/.test(rules))
  for (const letters of [{ N: 0.9 }, { Y: 0.45, N: 0.55 }, { Y: 0.3 }]) assert.equal((await asked(letters))[0], false, JSON.stringify(letters))
  // Nobody is asked about a thank you, about a long story, or about somebody who wants to hurt themselves. And on a slow computer everything stays as it was.
  for (const s of ['Thanks', 'And if I want to hurt myself?', 'And for beef? ' + 'My story is long. '.repeat(12)]) assert.deepEqual(await asked({ Y: 1 }, s), [false, undefined, undefined], s)
  assert.equal(await need.goes(Object.assign(engine({ Y: 1 }), { sortsSlowly: true }), can, 'And for beef?'), false)
})
test('How something is done on a phone, a television or a router is knowledge, because nothing here can see them', async () => {
  // The model of the setup sorted each of these as something on this PC, the last one with 0.96.
  for (const s of ['How do I reset my router?', 'How can I back up my phone?', 'How do I restart my smart TV?', 'So how do I recover a deleted photo on my iPhone?', 'How do I turn off my iPad?']) {
    let told
    assert.equal(await need.sort(engine({ L: 0.9, K: 0.1 }), s, undefined, (p) => { told = p }), '', s)
    assert.ok(told.K > 0.99 && !told.L, s)
  }
  // Something on this PC or in its network is meant here, or may be.
  for (const s of ['How do I update my graphics driver?', 'How do I turn off my microphone?', 'How do I move the photos of my phone to my computer?', 'How do I log in to my router?', 'How do I find the IP address of my router?', 'How do I connect my phone?', 'How do I print the letter from my phone?', 'Is my phone connected?', 'Restart my router.'])
    assert.equal(await need.sort(engine({ L: 0.9, K: 0.1 }), s), 'look', s)
  assert.equal(await need.sort(engine({ W: 0.9, K: 0.1 }), 'How do I unlock my phone abroad?'), 'web')
})
test('What has to be worked out keeps its thought', () => {
  for (const s of ['If all bloops are razzies and all razzies are lazzies, are all bloops lazzies?', 'Which is bigger, 9.11 or 9.9?', 'What is heavier, a pound of feathers or a pound of gold?', 'Write a function that reverses a list.', 'How many weeks are in a year?', 'One holds apples, one holds pears, and two of the three labels are wrong.', 'x'.repeat(300)]) assert.ok(need.works(s), s)
  for (const s of ['How does a mortgage work?', 'Should I lease or buy a car?', 'What should I do if I burn my hand?', 'How long do I boil an egg?', 'Tell me a joke about cats.', 'What is the difference between a Roth IRA and a traditional IRA?', 'Translate good night into Greek.']) assert.ok(!need.works(s), s)
})
test('What the model asks for never becomes part of a command', () => {
  for (const s of Object.values(pc.SCRIPTS)) assert.doesNotMatch(s, /\bname\b.*\$\{|Invoke-|Set-|Remove-|Stop-|Start-|New-Item/)
  assert.deepEqual(pc.where('a & calc'), [])
  assert.deepEqual(pc.where('..\\..\\x'), [])
})
test('Values are written in usual units', () => {
  const GB = 1024 ** 3
  const s = pc.overview({ name: 'PC', maker: 'Acme', model: 'Book', windows: 'Windows 11', build: '1.2', boot: '2026-01-01 08:00', up: 1571, zone: 'UTC', cpu: 'Chip', cores: 4, threads: 8, load: 7, total: 8 * 1024 ** 2, free: 2 * 1024 ** 2,
    gpus: [{ name: 'Card', driver: '1' }], drives: [{ id: 'C:', size: 100 * GB, free: 25 * GB, kind: 3 }, { id: 'E:', size: null }], battery: [{ left: 60, status: 1, minutes: 95 }] }, [])
  for (const part of ['1 day 2 h 11 min', '8.0 GB in total, 2.0 GB free, 75% used', 'Drive C: 25.0 GB free of 100.0 GB, 75% full', 'Battery: 60%, on battery, about 1 h 35 min left', '4 cores, 8 threads']) assert.ok(s.includes(part), part + '\n' + s)
  assert.ok(!s.includes('Drive E'))
})
test('The PC really answers, and it is right', { skip: process.platform !== 'win32' }, async () => {
  const [all, run, none, net, most] = await Promise.all([pc.look({}), pc.look({ view: 'running', name: 'node' }), pc.look({ name: 'no such program here' }), pc.look({ view: 'network' }), pc.look({ view: 'running' })])
  assert.ok(all.text.includes(os.hostname()), all.text)
  assert.ok(all.text.includes(`${os.cpus().length} threads`), all.text)
  const disk = fs.statfsSync('C:\\'), free = (disk.bavail * disk.bsize) / 1024 ** 3, said = +/Drive C[^:]*: ([\d.]+) (GB|TB)/.exec(all.text)[1] * (/Drive C[^:]*: [\d.]+ TB/.test(all.text) ? 1024 : 1)
  assert.ok(Math.abs(free - said) < Math.max(1, free * 0.02), `${free} and ${said}`)
  assert.match(run.text, /^Running now: yes/)
  assert.match(none.text, /^No running program is called/)
  assert.ok(net.text)
  // Programs that Windows protects have a processor time as well, and often the largest one. Some have no description.
  assert.ok(most.text.split('\n').length > 5 && !/object/.test(most.text), most.text)
  const busy = JSON.parse(require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='svchost.exe'\" | Measure-Object KernelModeTime -Sum | ForEach-Object { $_.Sum / 6e8 }"], { encoding: 'utf8' }))
  if (busy > 2) assert.doesNotMatch((await pc.look({ view: 'running', name: 'svchost' })).text, /(?<!\d h )\b0 min processor time/)
})
