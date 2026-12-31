'use strict'
// Issues 160, 162, 172, 173, 174, 177, 183 and 187: which questions are looked up on the web, what happens when the first try brings nothing,
// which are answered without a look, and which name is called unknown. Without a model and without the web.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const app = (f) => require('../app/' + f)
const look = app('look-up.cjs'), truth = app('truth.cjs'), calc = app('worked-out.cjs')
let passed = 0
const failed = []
const check = (ok, what, got) => { if (ok) return passed++; failed.push(what); console.log('NOT OK ' + what + (got === undefined ? '' : '\n   ' + (typeof got === 'string' ? got : JSON.stringify(got)).slice(0, 700))) }
const user = (content) => ({ role: 'user', content }), said = (content) => ({ role: 'assistant', content })
let n = 0
const step = (name, args, content) => { const id = 'c' + ++n; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content }] }
const words = (m) => m.map((x) => (typeof x.content === 'string' ? x.content : '')).join('\n')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'look-up-'))
fs.writeFileSync(path.join(dir, 'team.txt'), 'Kofi Maher runs the night shift.\n')
// "kind" is what the sorting says, also for an earlier question. "sure" is how sure the model is of its own answer.
async function go(ask, { kind = 'K', sure = -0.05, before = [], after = [], turn = {}, tools = ['read', 'research_web', 'web_fetch'], pieces = 1, mode = 'work', level = 2, folder = dir, thought = 'So he is 14. **14 years ago**' } = {}) {
  const body = { tool_choice: 'auto', tools: tools.map((name) => ({ function: { name, description: name } })), messages: [{ role: 'system', content: 's' }, ...before, user(ask), ...after] }
  const engine = { state: {}, sorted: [], measured: 0, json: async (at, b) => {
    if (at === '/tokenize') return { tokens: Array(typeof pieces === 'function' ? pieces(b.content.trim()) : pieces).fill(1) }
    const last = b.messages.at(-1).content
    if (b.max_tokens === 1) { engine.sorted.push(last); const k = typeof kind === 'function' ? kind(last) : kind; return { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: k, logprob: -0.05 }] }] } }] } }
    if (b.chat_template_kwargs.enable_thinking) { engine.thought = b.messages; return { choices: [{ finish_reason: 'stop', message: { content: thought } }] } }
    engine.measured++
    return { choices: [{ finish_reason: 'stop', message: { content: 'none' }, logprobs: { content: Array(5).fill({ logprob: sure }) } }] }
  } }
  await truth.prepare({ engine, body, turn, ask, folder, mode, signal: new AbortController().signal, used: 100, level })
  return { body, turn, engine, must: body.tool_choice === 'required', tool: turn.truth?.tool, text: words(body.messages.slice(before.length + 1)) }
}
const web = (r) => r.must && r.tool === 'research_web'

async function first() {
  // 162: what changes in the world or has to be right is searched for.
  for (const ask of ['best budget 2tb nvme ssd right now?', 'what is my US federal standard deduction for 2026', 'compare the rtx 4070 super and the rx 7900 gre', 'what is my biggest counter as yorick']) {
    const r = await go(ask, { kind: 'W' })
    check(web(r) || (r.must && /Look it up first/.test(r.text)), '162: looked up first: ' + ask, [r.tool, r.text])
  }
  const plain = await go('what is my biggest counter as yorick', { kind: 'W' })
  check(/action web_search/.test(plain.text) && /do not guess the address/.test(plain.text) && /do not fill the gap/.test(plain.text), '162: with a search and without a guess', plain.text)
  // "This month" was searched with the year in which the training of the model ended.
  const lately = await go('any news about Taylor Swift this month?', { kind: 'W' })
  check(web(lately) && lately.text.includes(`search with the year ${new Date().getFullYear()}`), 'a search about now has the year of today', lately.text)
  for (const [ask, o] of [['What is the current price of a Tesla Model 3?', { kind: 'W' }], ['Who is the mayor of Belquar?', { kind: 'K', sure: -0.6 }]]) { const r = await go(ask, o); check(r.must && r.text.includes(`search with the year ${new Date().getFullYear()}`), 'the year of today, whichever way the search comes about: ' + ask, r.text) }
  // The note about two amounts once took the place of this step.
  check(web(await go('Who is the top scorer in NBA history and total points scored?', { kind: 'W' })), 'a top one and a total are looked up like anything else')
  // "What is my name and what do I do for work?" was searched for as "<name> <town> work profession", with what the app knows about the person.
  for (const ask of ['what is my name and what do I do for work?', 'what is my name?', "what's my job", 'who am I?', 'where do I live?', 'how old am I', 'do you remember my name?', 'what do you know about me?', 'where do I live now?', 'do you know where I live?', 'tell me where I live', 'where am I from?', "what's my name and age?", 'What do you know about me so far?', 'How old am I exactly?', 'What do I do for work these days?']) { const r = await go(ask, { kind: 'W' }); check(!r.must && !r.tool && /asks about themselves/.test(r.text), 'the person is not searched for: ' + ask, r.text) }
  // "Where do I live?" got "that is not stored anywhere" while the town was stored.
  const live = async (aboutMe) => (await go('where do I live?', { kind: 'W', turn: { aboutMe } })).text
  check(/earlier chats: "name: Jonas; city: Leeds"/.test(await live(() => 'name: Jonas; city: Leeds')) && !/earlier chats/.test(await live(() => '')) && /asks about themselves/.test(await live(() => { throw Error('locked') })), 'what is known about the person stands beside the question')
  const both = (await go('Where do I live and what is the weather there today?', { kind: 'W', turn: { aboutMe: () => 'name: Jonas; city: Leeds' } }))
  check(both.must && /city: Leeds[\s\S]*without the name of the person/.test(both.text) && !/Never search the web/.test(both.text), 'the weather is looked up, and where the person lives is told', both.text)
  const facts = async (ask, kind = 'K') => /city: Leeds/.test((await go(ask, { kind, turn: { aboutMe: () => 'name: Jonas; city: Leeds' } })).text)
  check((await facts('What is my job and what does it pay on average?')) && (await facts('what is the weather in my city today?')) && !(await facts('I speak without a mouth and hear without ears. Who am I?')) && !(await facts('Check my work in essay.docx for spelling mistakes', 'L')) && !(await facts('Write a cover letter as cover.docx with my name at the top', 'L')), 'what is known is told beside such a question, and not beside a riddle or a file')
  for (const ask of ['what is my IP address', 'who am I logged in as', 'where do I work out for free in Boston', 'what is the population of my city', 'My screen went black. What do I do?', 'What does Google know about me?', 'Write a poem with the title "Who am I?"', 'translate into Spanish: where do I live?', 'Where do I live and what is the weather there today?', 'What is my name and what is written in the last mail from Anna?', 'My sister is 30 and I am 4 years younger. How old am I?', 'I speak without a mouth and hear without ears. Who am I?', 'What do I do for a job interview at Google?', 'remember my name is Jonas', 'Who am I and what permissions do I have in this folder?', 'Can you do my job?']) { const r = await go(ask, { kind: 'L' }); check(!/asks about themselves/.test(r.text), 'no question about the person: ' + ask, r.text) }
  // The person's own names stay here, whatever the sorting says.
  for (const ask of ['who is svc-backup', 'what happened in INC0012345?', 'who is Kofi Maher']) { const r = await go(ask, { kind: 'W' }); check(r.must && !r.tool && r.turn.truth.home && !/action web_search/.test(r.text), '162: a private name is not searched for: ' + ask, r.text) }
  // "Rename budget.csv to costs.csv" says all there is to do. The model opened the file in a program first, which came up with an error.
  const shelf = path.join(dir, 'shelf'), named = async (ask, before) => { const { must, turn } = await go(ask, { kind: 'L', folder: shelf, tools: ['read', 'grep', 'pwsh', 'desktop_ide'], before }), { page } = turn.truth || {}; return page?.tool === 'pwsh' && must ? page.input.command : '' }, renamed = "Rename-Item -LiteralPath 'budget.csv' -NewName 'costs.csv'"
  for (const f of ['budget.csv', 'taken.csv', 'notes.txt', 'a/twice.txt', 'b/twice.txt', "a/Ben's plan.docx"]) { fs.mkdirSync(path.join(shelf, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(shelf, f), 'x\n') }
  for (const ask of ['Rename budget dot csv to costs dot csv.', 'Please rename the file budget.csv to costs.csv, thanks.', 'Can you rename "budget.csv" to "costs.csv"?', 'Hey Alfred, change the name of budget.csv to costs.csv for me.', 'rename budget.csv to costs.CSV']) check((await named(ask)) === renamed, 'renamed at once: ' + ask, await named(ask))
  check((await named('Budget dot csv to costs dot csv.', [user('Rename the file.'), said('Which file, and what should the new name be?')])) === renamed, 'renamed at once, when the names come as an answer')
  check((await named("Rename Ben's plan.docx to old plan.docx")) === "Rename-Item -LiteralPath 'a/Ben''s plan.docx' -NewName 'old plan.docx'", 'a file in a folder of the project', await named("Rename Ben's plan.docx to old plan.docx"))
  for (const ask of ['Rename the file.', 'Rename budget.csv to costs', 'Rename budget.csv to taken.csv', 'Rename budget.csv to costs.xlsx', 'Rename gone.csv to costs.csv', 'Rename twice.txt to once.txt', 'Rename budget.csv to ../costs.csv', 'Rename budget.csv to costs.csv and add a total', 'Rename budget.csv to costs.csv. Then delete notes.txt.', 'Rename budget.csv to costs.csv, but keep the old one', 'Rename budget.csv to costs.csv and notes.txt to diary.txt',
    'How do I rename budget.csv to costs.csv?', 'Do not rename budget.csv to costs.csv', 'Rename the column rent to costs in budget.csv', 'Copy budget.csv to costs.csv']) check(!(await named(ask)), 'left to the model: ' + ask, await named(ask))
  // The folder tells whether it worked, and only then it is said.
  const { did } = (await go('Rename budget.csv to costs.csv', { kind: 'L', folder: shelf, tools: ['pwsh'] })).turn.truth.page, { renamed: told } = app('file-place.cjs'), at = path.join(shelf, 'budget.csv')
  check(told(did) === '', 'nothing is said before it has happened', told(did))
  fs.copyFileSync(at, did.file); check(told(did) === '', 'a copy is no rename', told(did)); fs.rmSync(at); check(told(did) === 'budget.csv is now called costs.csv.', 'told, once the old name is gone', told(did)); fs.renameSync(did.file, at)
  // "When does my rent go up?" names no file. The model opened the one whose name sounded right, and the letter with the answer stayed closed.
  const flat = path.join(dir, 'flat'), papers = path.join(dir, 'papers'), begin = async (ask, o = {}) => { const { must, turn } = await go(ask, { kind: 'L', folder: flat, tools: ['read', 'glob', 'grep', 'research_web'], ...o }), { page } = turn.truth || {}; return page?.tool === 'grep' && must ? page.input.pattern : '' }
  for (const [f, t] of [['letter.txt', 'Dear tenant,\nfrom February 1 your rent rises to $1,260.\nThe heating will be serviced on January 8.\n'], ['budget.csv', 'month,rent,food\nNovember,1200,385\n'], ['recipe.md', 'Cut the carrots and ask for the card of the cook.\n'], ['log.txt', 'the server answers\n'.repeat(40)]]) { fs.mkdirSync(flat, { recursive: true }); fs.writeFileSync(path.join(flat, f), t) }
  const finds = async (ask, yes, no) => { const p = await begin(ask), r = p && RegExp(p.replace('(?i)', ''), 'iu'); check(p.startsWith('(?i)') && yes.every((x) => r.test(x)) && !no.some((x) => r.test(x)), 'the words are looked for in all files: ' + ask, p) }
  await finds('When does my rent go up?', ['month,rent,food', 'your rent rises', 'Rents'], ['the current one', 'rental', 'go up'])
  await finds('hey, can you tell me when the heating is serviced?', ['The heating', 'Heat', 'our service'], ['hey', 'tell me when'])
  // A word that stands nearly everywhere shows nothing, "car" is not "carrots" or "card", and what asks for something else needs no such look.
  for (const ask of ['How long does the server answer?', 'Is my car insured?', 'What files are in this folder?', 'What does letter.txt say about the rent?', 'Can you delete the letter about the rent?', 'Raise the rent in the table to 1260', 'What is it about?']) check(!(await begin(ask)), 'no look for the words: ' + ask, await begin(ask))
  check(!(await begin('When does my rent go up?', { tools: ['read', 'glob'] })) && !(await begin('When does my rent go up?', { kind: 'K' })), 'only with the tool for it, and where something has to be looked at')
  // What stands in a PDF or in Word is only seen by the tool itself.
  fs.mkdirSync(papers); fs.writeFileSync(path.join(papers, 'scan 12.pdf'), '%PDF-1.4'); fs.writeFileSync(path.join(papers, 'b.txt'), 'nothing here\n')
  check(/lease/.test(await begin('When does the lease end?', { folder: papers })) && !(await begin('When does the lease end?')), 'documents are looked into as well')
  // "Was the hotel in Rome cheaper?" says nothing of a file either. The model took it for a question about the world, and with trips.csv beside it, it made up both prices.
  const own = path.join(dir, 'own'), start = async (ask, o = {}) => { const r = await go(ask, { kind: 'W', folder: own, tools: ['read', 'glob', 'grep', 'run_python', 'research_web'], ...o }), { page } = r.turn.truth || {}; return { ...r, page: page ? page.tool + ' ' + (page.input.file_path || page.input.pattern || '') : '' } }
  fs.mkdirSync(own); for (const [f, t] of [['trips.csv', 'trip,flight,hotel,meals\nRome,220,540,185\nOslo,180,610,240\n'], ['budget.csv', 'month,rent,food\nOctober,1200,410\nDecember,1200,520\n'], ['letter.txt', 'Dear tenant,\nfrom February 1 your rent rises to $1,260.\nThe heating will be serviced on January 8.\n\n\nPlease ask the hotel next door for the key.\n'], ['sales.csv', 'day,customer,units\n' + Array.from({ length: 60 }, (_, i) => `${i + 1},${['Miller', 'Smith'][i % 2]},${i % 7}`).join('\n')]]) fs.writeFileSync(path.join(own, f), t)
  for (const [ask, file] of [['Was the hotel in Rome cheaper than the one in Oslo?', 'trips'], ['Did the meals in Rome cost more than the meals in Oslo?', 'trips'], ['Which hotel is cheaper, the one in Rome or the one in Oslo?', 'trips'], ['Which trip was the cheapest?', 'trips'], ['Was the food in December more expensive than in October?', 'budget'], ['Which month has the highest rent?', 'budget'], ['In which month was the food cheapest?', 'budget']]) {
    const r = await start(ask)
    check(r.must && r.page === `read ${file}.csv` && r.text.includes(`stand together in ${file}.csv of this project`) && /open the group web with more_tools/.test(r.text) && !/action web_search/.test(r.text), 'the question is about a table of the project: ' + ask, r.page + ' | ' + r.text)
  }
  for (const [ask, want] of [['When does my rent go up?', /^grep .*rent/], ['When is the heating serviced?', /^grep .*heat/], ['Did Miller buy more units than Smith?', /^grep .*miller/]]) { const r = await start(ask); check(r.must && want.test(r.page), 'the lines of all files that hold the words: ' + ask, r.page + ' | ' + r.text) }
  // What has to be worked out from many rows is left to the tool for it, and the model hears where they stand.
  const sum = await start('What was the average number of units?'); check(sum.must && !sum.page && !sum.tool && /stand together in sales\.csv/.test(sum.text), 'a long table is not opened for a calculation', sum.page + ' | ' + sum.text)
  for (const ask of ['What is the best hotel in Rome?', 'What is the cheapest flight to Rome?', 'Is the Nile longer than the Rhine?', 'When was the hotel Ritz in Paris built?', 'What does the web say about the hotel in Rome and in Oslo?', 'Which hotel in Rome was the newest?', 'Which month is the best to visit Japan?', 'Is food more expensive in Norway?', 'How long is the flight from Rome to Oslo?', 'Is there a direct flight from Rome to Oslo?', 'How far is Oslo from Rome?', 'What is there to see in Oslo?', 'Who is the mayor of Oslo?', 'Did it rain in Rome in October?']) { const r = await start(ask); check(!/^(?:read|grep)/.test(r.page) && !/stand together/.test(r.text), 'still a question for the web: ' + ask, r.page + ' | ' + r.text) }
  // A folder where the search does not come to an end in two seconds is left alone for ten minutes, or every question would wait that long.
  const child = require('node:child_process'), { execFile } = child, huge = fs.mkdtempSync(path.join(dir, 'huge-')); let tries = 0
  child.execFile = (file, args, o, back) => { tries++; setTimeout(back, 1, Object.assign(Error('time is up'), { killed: true }), 'trips.csv\0' + '1:hotel') }
  try { for (const q of ['Was the hotel in Rome cheaper than the one in Oslo?', 'Did the meals in Rome cost more than the meals in Oslo?']) check(!/^(?:read|grep)/.test((await start(q, { folder: huge })).page), 'a search that was broken off shows nothing: ' + q) } finally { child.execFile = execFile }
  check(tries === 2, 'the second question does not wait for it again', tries)
  const seen = [{ role: 'user', content: 'Read trips.csv' }, { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'read', arguments: '{"file_path":"trips.csv"}' } }] }, { role: 'tool', tool_call_id: 't1', content: 'trip,flight,hotel,meals\nRome,220,540,185\nOslo,180,610,240, cheaper' }, { role: 'assistant', content: 'Here it is.' }]
  check(!(await start('Was the hotel in Rome cheaper than the one in Oslo?', { before: seen })).page, 'what the chat holds already is not opened again')
  const story = await go('Kofi met the client in Hamburg on Monday. The client wants the blue version, but Lena had already ordered the red one from Turin. What should Lena do now?', { kind: 'W' })
  check(!story.must, '162: an account of the person is no search', story.text)
  for (const [ask, kind] of [['what is a mutex', 'K'], ['write a poem about autumn', 'K'], ['translate good luck into italian', 'K'], ['hey there', 'T'], ['what is 15% of 80?', 'W']]) { const r = await go(ask, { kind }); check(!r.must, '162: nothing is looked up for: ' + ask, r.text) }
  check((await go('when was the battle of Waterloo?', { kind: 'W', sure: -0.05 })).must === false && web(await go('when was the battle of Belquar?', { kind: 'W', sure: -0.6 })), '162: the past is only looked up where the model is not sure')
  check(!(await go('who is the ceo of intel', { kind: 'W', tools: ['read'] })).must, '162: without a web tool nothing is forced')
  check(!(await go('who is the ceo of intel', { kind: 'W', mode: 'chat', tools: [] })).must, '162: Chat has no tools')
  const shown = [user('who runs intel and since when'), ...step('research_web', { action: 'web_search', query: 'intel ceo' }, '{"results":[{"title":"Intel names a new CEO","snippet":"The CEO of Intel since March 2025 is Lip-Bu Tan"}]}'), said('Lip-Bu Tan.')]
  check(!(await go('who is the ceo of intel', { kind: 'W', before: shown })).must && web(await go('who is the ceo of boeing', { kind: 'W', before: shown })), '162: what stands above is not searched for again, another question is')
}
async function wrong() {
  // 160: the first look failed, and the model answered from its own mind.
  const ask = 'what is my biggest counter as yorick', turn = {}
  await go(ask, { kind: 'W', turn })
  const gone = step('web_fetch', { url: 'https://yorick.gg/' }, 'Error: web fetch failed: could not resolve the host name (ENOTFOUND)')
  const second = await go(ask, { kind: 'W', turn, after: gone })
  check(second.must && /This address does not exist/.test(second.text) && /Nothing has been looked up yet/.test(second.text), '160: a guessed address leads to a search', second.text)
  check(!(await go(ask, { turn, after: [...gone, ...step('research_web', { action: 'web_search', query: 'yorick counters' }, '{"results":[]}')] })).must, '160: a search without a result is told and not forced again')
  check(!(await go(ask, { turn, after: step('web_fetch', { url: 'https://lolalytics.example/yorick' }, 'Yorick loses to Irelia') })).must, '160: a page that loaded is enough')
  const named = {}
  await go('what does yorick.gg say about his counters', { kind: 'W', turn: named })
  check(!(await go('what does yorick.gg say about his counters', { turn: named, after: gone })).must, '160: the page the person named is not replaced')
  // The answer is doubted.
  const kind = (m) => (/biggest counter|largest exporter/.test(m) ? 'W' : 'K')
  const guess = [user(ask), ...gone, said('Riven. She can kite his hooks.')]
  for (const doubt of ['yorick dosnt have hooks', 'thats wrong', 'are you sure?', "no, that isn't right"]) { const r = await go(doubt, { kind, before: guess }); check(web(r) && r.text.includes(ask) && /Do not repeat it/.test(r.text), '160: a doubt is looked up: ' + doubt, r.text) }
  const proven = [user(ask), ...step('research_web', { action: 'web_search', query: 'x' }, '{"results":[{"title":"Yorick counters: Irelia"}]}'), said('Irelia.')]
  check(!(await go('are you sure?', { kind, before: proven })).must, '160: what a page showed is not forced again')
  check(!(await go("no, it shouldn't rhyme", { kind, before: [user('write a poem about rain'), said('Rain, again')] })).must, '160: a remark about a text is no doubt about a fact')
  check(!(await go('and what about garen', { kind, before: guess })).tool, '160: another question is no doubt')
  // A look that failed has shown nothing, so the next request for a look still gets one.
  check((await go('how full is my disk', { kind: 'L', before: guess })).must && !(await go('how full is my disk', { kind: 'L', before: [user('x'), ...step('this_pc', {}, 'Drive C: 25 GB free'), said('25 GB')] })).must, '160: a failed step does not turn the look off')
}
// 224: "how much free space is left on my c drive" was answered with 106 GB and then with 169 GB, and nobody had looked.
async function computer() {
  const { pc } = app('live-facts.cjs'), { wanted } = app('tool-groups.cjs'), tools = ['read', 'pwsh', 'this_pc', 'research_web', 'web_fetch']
  const asks = ["how much free space is left on my c drive", "how much RAM does my computer have", "what GPU is in this PC", "how much storage is left on my D drive", "how much free space do I have", "how much free space do I have right now", "How much space is left on C:?", "how many GB are free on D:", "how many gigs do i have left on my laptop", "how much storage do I have left", "how much disk space is left", "how full is my disk", "how full is my C drive?", "how much of my drive is used", "hey, how much memory do i have?", "how many cores does this laptop have", "which processor do I have", "what graphics card do i have", "what's my battery level", "what is my cpu", "whats the free space on drive E:", "free space on C:", "disk usage on my pc", "which version of windows am i running", "which windows version do I have", "how long has my pc been on", "Can you tell me how much free space is left on my hard drive, please?", "how much free space is on my C drive and how much RAM do I have?", "how much space is there on the c drive", "how much RAM is installed in this computer", "how much ram is free right now", "how much battery do i have left", "how much free disk space does my computer have", "how much space is left on my external drive", "how much available storage is on this machine"]
  for (const ask of asks) {
    check(pc(ask) && wanted([user(ask)], false).has('computer'), '224: a question about this PC, with its tool in the list: ' + ask)
    // However the model sorts it, and also where it does not sort it at all.
    for (const kind of ['L', 'K', 'W', '']) { const r = await go(ask, { kind, tools }); check(r.must && r.tool === 'this_pc' && r.turn.truth.page?.tool === 'this_pc' && r.turn.truth.page.input.view === 'overview' && !r.turn.truth.web && /any number from your own mind is wrong/.test(r.text), '224: this PC is read first: ' + ask + ' (' + kind + ')', [r.tool, r.text]) }
  }
  // How something works, what to buy, other devices, and a request that asks for more than that.
  const others = ["explain what virtual memory is", "how does RAM work", "what is NTFS", "how much RAM do I need for my PC", "how much space do I need on my C drive for Windows 11", "how do I free up space on my C drive", "how much free space is left on my phone", "how much storage does my phone have", "how much storage do I have left on Google Drive", "how much storage do I have in iCloud", "how much space do I have in my garage", "how much memory does my script use", "how much space is left on my server", "what is the best GPU for my PC", "what GPU should I buy", "what is a processor", "which graphics card fits my PC", "how much RAM does a MacBook Air have", "how much memory does the RTX 3080 have", "what CPU is in the PS5", "write a script that shows how much free space is left on my c drive", "how much free space is left on my c drive and what is the weather in Oslo", "how much free space is on my C drive, and move the big files to D:", "how big is the file C:\\x\\a.bin", "how much does RAM cost", "why is my disk full", "how much room is there in the kitchen", "how many people are in the room", "how much space does Fortnite take on my C drive", "what is the memory of an elephant", "how long does my battery last", "what is my memory saved about me", "how much is a 2 TB drive", "how much time do I have left", "how much RAM can I put in my laptop", "how much space is available in the car", "how much storage does the iPhone 16 have", "how much free space is in the database", "what do I have in my storage unit", "my computer", "my storage", "check my memory", "what is my memory", "how much ram did my old pc have", "the system", "what memory do I have of Paris", "how much space do I have for a sofa"]
  for (const ask of others) check(!pc(ask), '224: no question about the state of this PC: ' + ask)
  check(!(await go('explain what virtual memory is', { tools })).must, '224: an explanation needs no look')
  const ask = asks[0], seen = [user(ask), ...step('this_pc', { view: 'overview' }, 'Drive C: 96 GB free of 450 GB'), said('96 GB.')]
  check(!(await go(ask, { tools, before: seen })).must && (await go('how much free space do I have right now', { tools, before: seen })).tool === 'this_pc', '224: what was just read is not read again, unless it is asked how it stands now')
  for (const [what, more] of [['a look at something else', step('this_pc', { view: 'network' }, 'Wi-Fi: address 10.0.0.5')], ['a look that failed', step('this_pc', {}, '{"error":"Windows gave no usable answer."}')], ['a step that may have changed it', [...seen.slice(1, 3), ...step('pwsh', { command: 'Remove-Item big.iso' }, 'done')]]]) check((await go(ask, { tools, before: [user('x'), ...more, said('ok')] })).tool === 'this_pc', '224: looked at again after ' + what)
  const without = await go(ask, { tools: ['pwsh', 'read'] })
  check(without.must && !without.tool && !without.turn.truth.page, '224: without this tool it is a command')
  check(!(await go(ask, { mode: 'chat', tools: [] })).must, '224: Chat has no tools')
  const at = Date.now()
  for (const s of ['how much ' + 'free '.repeat(38), 'my ram ' + 'free memory '.repeat(15) + 'zz', 'how much free space is ' + 'hard drive system '.repeat(9)]) pc(s)
  check(Date.now() - at < 1000, '224: a long line does not hold the app up')
}
async function questions() {
  // 173 and 177: the word that asks can stand anywhere, and a long question is one too.
  for (const ask of ['In the late 1950s, Lygia Pape created a new type of performance named what?', 'For how many centuries did Hindu dynasties rule Kashmir?', 'During World War II, which country was invaded first?', 'According to the charter of 1908, who appoints the harbour master?', 'When did the US enter the war?', 'How old would James Logan have been when the estate of his descendant donated Neshaminy State Park land?', 'The oldest extant football team in Italy plays in a stadium. The stadium is named after a person. Who was the emperor when he was born?', 'As of July 1, 2024, what is the parent company of the current record label of the singer of Edge of Seventeen?'])
    check(truth.factual(ask), '173, 177: a question about a fact: ' + ask)
  for (const ask of ['what do you think of this?', 'In which folder did I save it?', 'Which of these two looks better?', 'what should I cook?', 'In that case, what would you do?', 'Write a letter to the landlord. What should the first line say?', 'what does the current folder hold?', 'I have two cats and a dog. The dog is ill. What now?', 'Fix the header. Which file is it in?', 'Anna Berg called on March 3 about invoice 4411. She says the second delivery was two boxes short and wants a credit note. Who has to act next?'])
    check(!truth.factual(ask), '173, 177: no question for the web: ' + ask)
  const long = 'A novelist, who studied chemistry between 1951 and 1955, later moved to an island where a festival is held each August. The festival was founded by a violinist whose teacher had played under Mahler in Vienna, and who left the country when the war began, together with a brother who later built boats. In which year did the novelist publish the first book after moving there?'
  check(long.length > 300 && truth.factual(long) && web(await go(long, { sure: -0.02 })), '177: a long riddle is looked up')
  const chain = await go('What is the birthplace of the composer of the national anthem of the country that won the 1994 gold medal?', { sure: -0.02 })
  check(web(chain) && /build on each other/.test(chain.text) && !chain.engine.measured, '177: a chain of facts is looked up without asking how sure the model is', chain.text)
  for (const ask of ['What is the capital of the Czech Republic?', 'Who wrote Hamlet?', 'What is the name of the capital of the state of Texas?', 'Which planet of the solar system is the largest one?', 'Who was the first person that walked on the moon?']) check(!(await go(ask, { sure: -0.05 })).must && !look.chained(ask), '177: one known fact is answered at once: ' + ask)
}
async function apart() {
  // 174: nothing that could be looked up.
  for (const ask of ['Resolve the DNS for yahoo.com using the rapidapi DNS resolver endpoint with API key api_key123.', 'Provide the WHOIS data for the IP 192.0.2.7 on VirusTotal using the "elite_api" key, max 7 results, cursor "next_seven".']) { const r = await go(ask, { kind: 'L' }); check(!r.must && /None of your tools is connected/.test(r.text) && /made-up one is a lie/.test(r.text), '174: said and not made up: ' + ask, r.text) }
  for (const ask of ['Could you retrieve the weather data for some coordinates', 'what is the weather in some city?']) { const r = await go(ask, { kind: 'L' }); check(!r.must && /ask for that in one short question/.test(r.text), '174: asked back: ' + ask, r.text) }
  for (const ask of ['write a script that calls the OpenAI API with my key', 'add an api endpoint for users to the server', 'get the weather from https://api.x.example/v1 with api key abc', 'why does my api key not work in the app', 'test the api of our server', 'what is the weather in Oslo', 'delete some files in Downloads']) check(!look.foreign(ask) && !look.lacks(ask), '174: an ordinary request: ' + ask)
  check(!look.foreign('list my issues on GitHub with the API token', [{ function: { name: 'mcp__github__issues', description: 'GitHub issues' } }]) && look.foreign('list my issues on GitLab with the API token', [{ function: { name: 'mcp__github__issues', description: 'GitHub issues' } }]), '174: a connected service is used')
}
async function names() {
  // 183: "I found nothing under the name "Japan"" on a right answer.
  const size = (w) => (/^(?:Quixvert|Yazdani|Torvashia|brunthavel|Hauptstadt)$/i.test(w) ? 4 : /^(?:Medalist|Kestrel)$/.test(w) ? 2 : 1), pieces = async (s) => size(s.trim())
  const found = async (ask, ...pages) => { const m = [user(ask), ...pages.flatMap((p) => step('research_web', { action: 'web_search', query: ask }, JSON.stringify({ query: ask, results: [{ title: p }] })))]; return [await truth.nameCheck(m, 0, ask, pieces), words(m.slice(1))] }
  const ask = 'What is the name of the high school and hometown of the Olympic Gold Medalist winner who won 4-3 against Hassan Yazdani at the Japan Olympics in 2020?'
  const one = await found(ask, 'David Taylor won gold at the Tokyo 2020 Summer Games defeating Hassan Yazdani 4-3')
  check(one[0] === '' && !/appears in none/.test(one[1]), '183: another word for the place is no unknown name', one)
  check((await found('What is the tallest building in Holland?', 'The Zalmhaven tower in Rotterdam is the tallest building of the Netherlands'))[0] === '', '183: nor is an ordinary country')
  check((await found('Wann wurde Bonn die Hauptstadt der Bundesrepublik und wer war Kanzler?', 'Bonn became the capital in 1949'))[0] === '', '183: German writes every noun large')
  for (const [q, page, name] of [['who was Tomas Quixvert', 'Tomas Edison was an inventor', 'Quixvert'], ['When was the battle of Torvashia', 'Battle of Torvesia, 1866', 'Torvashia'], ['Who founded the company Kestrel Dynamics in Oslo?', 'Companies in Oslo', 'Kestrel']]) { const r = await found(q, page); check(r[0] === name && r[1].includes(`"${name}`) && /appears in none/.test(r[1]), '183: a thing that no page knows is still told: ' + q, r) }
  check((await found('Wann war die Schlacht von Torvashia und wer hat sie gewonnen?', 'Die Schlacht von Königgrätz'))[0] === 'Torvashia', '183: and a name in a German question is still a name')
  check((await found('Who beat Hassan Yazdani in the final?', 'Results of the final', 'Hassan Yazdani lost to David Taylor'))[0] === '', '183: a name that a later page shows is known')
}
async function sums() {
  // 172: the quick plan made two problems wrong that the model solves by itself.
  for (const ask of ['Let $z$ be a complex number such that $z^5 = 1$ and $z \\neq 1$. Compute $z + 1/z + z^2 + 1/z^2$.', 'What is the sum of the roots of x^2 - 5x + 6?', 'Find $\\frac{3}{4}$ of $x$ plus 12 if 2x is 8']) check(!calc.needed(ask), '172: the model thinks about it: ' + ask)
  for (const ask of ['I paid $20 for lunch and $45 for dinner, how much is that with 10% tip?', 'split $90 between 4 people, what is that in $ per head', 'a loan of 5000 at 4% for 3 years, how much interest?', 'how much is 3 kg at 2.50 a kilo']) check(calc.needed(ask), '172: still calculated: ' + ask)
  // Where no plain steps come out, the model thinks about the question alone, without the tools in front of it, and answers with that.
  const riddle = "Raymond was born 6 years before Samantha. Raymond had a son at the age of 23. Samantha is 31. How many years ago was the son born?", solved = await go(riddle)
  check(!solved.must && solved.engine.thought?.length === 1 && solved.engine.thought[0].content === riddle && /14 years ago/.test(solved.text) && /Answer with this result/.test(solved.text), '172: thought through alone', solved.text)
  for (const [what, more] of [['with thinking turned off', { level: 0 }], ['with a sum that is not true', { thought: '31 + 6 = 38, so 15' }], ['where something has to be looked up', { kind: 'W' }], ['in Chat, where no tools stand in front', { mode: 'chat', tools: [] }]]) check(!/already thought/.test((await go(riddle, more)).text), '172: not ' + what)
  for (const ask of ['Let $z$ be a complex number such that $z^5 = 1$ and $z \\neq 1$. Compute $z + 1/z$.', 'Find the minimum value of x^2 - 8x + 21', 'What is the determinant of the matrix [[2, 1], [3, 4]]?']) check(calc.puzzle(ask), '172: a problem with formulas: ' + ask)
  for (const ask of ['what is the matrix about', 'write a python function that computes x^2', 'which film is Matrix 3 from 2003', 'plot x^2 - 4', 'what is a complex number', 'put $x^2$ into the file notes.md and compute it']) check(!calc.puzzle(ask), '172: no such problem: ' + ask)
  // A word problem holds all its numbers, also where it says "now". It is no question for the web and no value of the day.
  for (const ask of ["Raymond and Samantha are cousins. Raymond was born 6 years before Samantha. Raymond had a son at the age of 23. If Samantha is now 31, how many years ago was Raymond's son born?", 'In a car park are cars and motorbikes, 40 vehicles with 130 wheels. How many motorbikes are there?', 'If 8 workers need 15 days for a wall, how many days do 6 workers need now?']) { const r = await go(ask, { sure: -0.9 }); check(!r.must && look.problem(ask), '172: nothing is looked up for: ' + ask, r.text) }
  for (const ask of ['What does gold cost today in euros?', 'How many seats are free on the 8:30 train today?', 'Who won 4-3 against Hassan Yazdani at the Japan Olympics in 2020?', 'I have 800 euros and need 16 gb of memory. Which laptop is best?', 'On July 1, 2024 it was sold. What is it worth now?']) check(!look.problem(ask), '172: no word problem: ' + ask)
  const plan = async (yes) => { const asked = []; const r = await calc.plan({ json: async (_at, b) => { asked.push(b.messages.at(-1).content); return b.max_tokens === 1 ? { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: ' Yes', logprob: Math.log(yes) }, { token: 'no', logprob: Math.log(1 - yes) }] }] } }] } : { choices: [{ finish_reason: 'stop', message: { content: 'first = 31 - 6\nyears = 31 - 23' } }] } } }, 'Raymond was born 6 years before Samantha and had a son at 23. Samantha is 31. How old is the son?', '', new AbortController().signal); return { ...r, asked } }
  const bad = await plan(0.6), good = await plan(0.9)
  check(!bad.rows && good.rows?.at(-1).value === '8', '172: steps that the model itself does not call right are left out', [bad, good])
  check(good.asked.length === 2 && /years = 31 - 23 = 8/.test(good.asked[1]) && /Raymond/.test(good.asked[1]), '172: it is shown the question and the calculated steps', good.asked)
  check((await calc.plan({ json: async (_a, b) => { if (b.max_tokens === 1) throw Error('late'); return { choices: [{ finish_reason: 'stop', message: { content: 'x = 2 * 3' } }] } } }, '2 boxes of 3, how many', '', new AbortController().signal)).rows === undefined, '172: without that answer the steps are not used')
}
// 187: two named things side by side are a question about facts, and "wait double check the ..." is a doubt that names what to check.
async function side() {
  const T1 = 'compare USB4 vs Thunderbolt 4 minimum speed and connector specs', T2 = 'wait double check the minimum mandatory PCIe tunneling bandwidth required for Thunderbolt 4 certification'
  const guess = [user(T1), said('USB4 needs 20 Gbps and Thunderbolt 4 needs 40 Gbps. Both use USB-C.')]
  // The comparison of the report, however the model sorts it and however sure it is.
  check(truth.factual(T1) && web(await go(T1, { kind: 'K' })) && web(await go(T1, { kind: 'K', sure: -0.9 })) && web(await go(T1, { kind: 'W' })), '187: the comparison of the report is looked up', await go(T1, { kind: 'K' }))
  for (const ask of [T1.toLowerCase(), 'USB4 vs Thunderbolt 4 minimum speed', 'compare iPhone 16 vs Pixel 9 camera specs', 'iphone 16 vs pixel 9 battery life', 'compare Wi-Fi 6 and Wi-Fi 7 maximum speeds', 'difference between HDMI 2.1 and DisplayPort 2.1 bandwidth', 'Python 3.12 vs 3.13 benchmarks', 'compare the prices of iPhone 16 and Pixel 9', 'USB4 vs. Thunderbolt 4 speed', 'Cat 5e versus Cat 6 maximum speed', 'compare RTX 4070 and RX 7900 power draw'])
    check(truth.factual(ask) && look.specs(ask) && web(await go(ask, { kind: 'K' })), '187: two generations side by side are looked up: ' + ask, truth.factual(ask))
  // Names that the list does not know go the way they went before: the model sorts the message, and nothing is forced.
  for (const ask of ['compare Netflix vs Hulu prices', 'compare TCP vs UDP speed', 'compare Model 3 vs Model Y range']) check(!look.specs(ask) && !(await go(ask, { kind: 'K', sure: -0.9 })).must && web(await go(ask, { kind: 'W' })), '187: only the sorting sends this to the web: ' + ask)
  // The same form with names of the person's own. Their words must not reach a search engine, however unsure the model is.
  for (const ask of ['compare January and February costs', 'compare Week 1 vs Week 2 costs', 'compare SRV01 vs SRV02 latency', 'compare DC01 and WS-FIN-07 bandwidth', 'compare Anna and Maria commission rates', 'compare Node 1 vs Node 2 throughput', 'compare Phase 2 vs Phase 3 costs', 'compare World War 1 and World War 2 in max 200 words', 'compare iPhone 15 and iPhone 16 prices in the attached quotes'])
    for (const kind of ['K', 'L']) { const r = await go(ask, { kind, sure: -0.9, before: [user('what is in costs.csv'), ...step('read', { file_path: 'costs.csv' }, 'January,100'), said('January 100.')] }); check(!look.specs(ask) && r.tool !== 'research_web' && !/research_web/.test(r.text), '187: nothing of the person is searched for: ' + ask, r.text) }
  // The person's own things, a matter of taste, a text to write, and a file or an address are none of this.
  for (const ask of ['compare both contracts and list the changes', 'compare these two files', 'compare my resume to the job description', 'compare the Q3 and Q4 numbers', 'compare Q3 vs Q4 prices', 'compare my iPhone 13 vs iPhone 16 battery life', 'tabs vs spaces', 'compare tcp vs udp speed', 'compare python vs rust for web backends', 'compare Table 1 vs Table 2 prices', 'compare option A and option B costs', 'compare Plan A vs Plan B pricing', 'compare Team A vs Team B speed',
    'compare 2 vs 3 bedroom prices', 'compare 2023 vs 2024 costs', 'compare the price of 5 apples vs 3 oranges', 'renting vs buying costs', 'compare sales.xlsx vs budget.xlsx totals', 'write an article comparing iPhone 16 vs Pixel 9 prices', 'write an article comparing HDMI 2.1 vs DisplayPort 2.1 specs', 'how do I compare USB4 vs Thunderbolt 4 speeds in python', 'compare https://a.example/usb4 vs Thunderbolt 4 specs',
    'I compared USB4 vs Thunderbolt 4 specs yesterday. Which cable do I need for my dock?']) {
    const r = await go(ask, { kind: 'K', sure: -0.9 })
    check(!truth.factual(ask) && r.tool !== 'research_web', '187: no comparison for the web: ' + ask, r.tool)
  }
  // The doubt of the report: the question before is looked up, and the search is for what the message names.
  const again = await go(T2, { kind: 'K', before: guess })
  check(look.doubted(T2, guess) === T1 && web(again) && again.text.includes(T1) && /Do not repeat it/.test(again.text) && again.text.includes('What the person wants checked now: "the minimum mandatory PCIe tunneling bandwidth required for Thunderbolt 4 certification". Search for exactly that.'), '187: "wait double check the ..." is looked up, with what it names', again.text)
  const phone = [user('who invented the telephone?'), said('Antonio Meucci in 1849.')], sorted = (m) => (/telephone/.test(m) ? 'W' : 'K')
  for (const [doubt, what] of [['hold on verify the year the first telephone patent was granted', 'the year the first telephone patent was granted'], ['please double check the year he was born', 'the year he was born'], ['can you fact check the claim about Meucci', ''], ['hang on, confirm the year of the telephone', 'the year of the telephone'], ['recheck the date please', 'the date'],
    ['wait, are you sure?', ''], ['hmm that is wrong', ''], ['hold on, double-check that year', ''], ['is that right?', ''], ['is that true? I doubt it', ''], ['please verify that', ''], ['double check please', '']]) {
    const r = await go(doubt, { kind: sorted, before: phone })
    check(look.checks(doubt, phone) === what && web(r) && /Do not repeat it/.test(r.text) && r.text.includes('What the person wants checked now') === !!what, '187: a doubt is looked up: ' + doubt, [look.checks(doubt, phone), r.text])
  }
  // A go ahead, thanks, another question and a job of the person's own are no doubt.
  for (const calm of ['no problem', 'no thanks', 'No, thanks', 'is it true that he failed math?', 'is it right to say telefon in german', 'no worries, thanks', 'wait what', 'well done', 'but why', 'hold on, what about Edison', 'wait, write it as a poem', 'double check my essay for typos', 'double check the spelling', 'double check the math', 'recheck the totals in the sheet', 'wait check the logs', 'verify the totals', 'confirm the meeting'])
    check(look.doubted(calm, phone) === '' && !(await go(calm, { kind: sorted, before: phone })).must, '187: no doubt about the answer: ' + calm, look.checks(calm, phone))
  // The message names another thing than the answer before. That is no doubt, and what it names stays here.
  for (const other of ['recheck the diagnosis of Maria Schulz', 'double check the salary of Schulz', 'recheck the price of the Miller order', 'hold on, check the oven', 'cross check the 4 bookings of Room 12'])
    check(look.checks(other, phone) === '' && look.doubted(other, phone) === '' && !(await go(other, { kind: sorted, before: phone })).must, '187: another thing is no doubt: ' + other)
  // What a page has shown is not doubted into a second search, and a look at the PC stays a look.
  const proven = [user('who invented the telephone?'), ...step('research_web', { action: 'web_search', query: 'telephone inventor' }, '{"results":[{"title":"Alexander Graham Bell patented the telephone in 1876"}]}'), said('Bell, in 1876.')]
  check(!(await go('wait double check the year of the patent', { kind: sorted, before: proven })).must, '187: what a page showed is not forced again')
  const looked = await go(T2, { kind: 'L', before: guess })
  check(looked.must && !looked.tool && !/Do not repeat it/.test(looked.text), '187: a message that the model sorts as a look stays one', looked.text)
}
// What belongs to a person or a firm must not reach a search engine because the sentence sounds like one about public things.
function own() {
  const chat = (q, a) => [user(q), said(a)], doubt = (before, ask) => { const old = look.doubted(ask, before); return old ? look.checks(ask, before) || 'all of it' : '' }
  const met = chat('what is the usual metformin dose', 'The usual dose of metformin is 500 mg twice a day.'), nurse = chat('what is the average nurse salary in ohio', 'The average salary of a nurse in Ohio is about $80,000 a year.'), many = chat('how many people live in norway', 'About 5.5 million people live in Norway.')
  for (const [before, ask] of [[met, 'double check the metformin dose for Anna Schulz with kidney failure'], [met, 'double check the metformin dose for anna schulz with kidney failure'], [met, "double check anna's metformin dose"], [met, 'double check the metformin dose, anna is pregnant'], [met, 'double check the dose, she is suicidal'], [met, 'double check anna metformin dose'], [nurse, 'hold on check the salary ben gets'], [nurse, 'hold on check the salary of Ben Miller'], [nurse, 'hold on check the salary of ben miller'], [nurse, 'recheck the ohio tax debt of Crestline Partners'], [met, 'wait check the symptoms of Tom Becker, he drinks a lot'],
    [many, 'well no, but thank you'], [many, 'hmm no idea'], [many, 'hey really cool'], [many, 'but actually lets talk about my divorce'], [many, 'sorry, no, i meant sweden'], [many, 'no that is all']]) check(!doubt(before, ask), '187: no doubt about the answer before: ' + ask, doubt(before, ask))
  for (const [before, ask, want] of [[met, 'wait double check the metformin dose', 'the metformin dose'], [many, 'double check the number of people', 'the number of people'], [many, 'really?', 'all of it'], [many, 'no it is 6 million', 'all of it'], [many, 'actually it was 6 million', 'all of it'], [many, 'can you double check', 'all of it'], [many, 'nope, wrong', 'all of it'], [many, 'no sorry, it is 5.4 million', 'all of it'], [many, 'no i mean it has 5.4 million', 'all of it'], [many, 'really? i thought it was 6 million', 'all of it'], [many, 'really? google says 5.4', 'all of it'], [many, 'no idea where you got that from', 'all of it'], [many, 'double check that, i read it was 5.4 million', 'all of it'], [many, 'double check, thats wrong', 'all of it'], [many, 'double check that, seems too low', 'all of it'], [many, 'no, double check the salary of ben miller', 'all of it']]) check(doubt(before, ask) === want, '187: a doubt: ' + ask, doubt(before, ask))
  // The answer repeats what the person said earlier, or what stands in a file: these words are still the person's. A part of a name is not the name.
  const wife = [user('my wife anna schulz has diabetes and is pregnant'), said('I am sorry to hear that.'), user('what is the usual metformin dose'), said('500 mg twice a day. For Anna Schulz, who is pregnant, the doctor has to decide.')]
  const pay = [user('what is in pay.csv'), ...step('read', { file_path: 'pay.csv' }, 'ben miller,5400'), said('Ben Miller gets 5400.'), user('what is the average nurse salary in johannesburg'), said('About 30,000 rand a month, and Ben Miller gets less.')]
  for (const [before, ask] of [[pay, 'double check the salary of johannes'], [pay, 'recheck the salary_ben_miller.csv number'], [met, 'double check the values in metformin_anna_schulz.xlsx'], [many, 'please confirm that with her by mail'], [many, 'verify this with tom becker'], [many, 'hey actually what is the capital of chile'], [many, 'well actually how old is lionel messi']]) check(!doubt(before, ask), '187: nothing of it is searched for: ' + ask, doubt(before, ask))
  // Then only the question before is searched for, and no word of the message goes with it. That holds for whatever the answer had repeated.
  for (const [before, ask] of [[wife, 'double check the metformin dose for anna schulz, pregnant'], [pay, 'hold on, check the salary ben miller gets'], [chat('how long is a phone number', 'Up to 15 digits, such as 0151 2345 6789.'), 'double check the number 0151 2345 6789'], [chat('what does a penetration test cost', 'About 10,000. Tom Becker of Crestline pays more.'), 'hold on, check what tom becker of crestline pays']]) check(doubt(before, ask) === 'all of it', '187: only the question before is searched for: ' + ask, doubt(before, ask))
  for (const ask of ['actually when i looked it up it said 1887', 'actually my book says 1887', 'actually where did you get that from', 'actually can that be right?']) check(doubt(many, ask) === 'all of it', '187: a doubt: ' + ask)
  check(!doubt(many, 'actually can you write me a poem'), '187: a new task is no doubt')
  // Every word that is passed on is a general one or stands in the question before, whatever the message says.
  const extra = ['anna', 'Schulz', 'müller', 'crestline', 'pregnant', 'fin-db01', '10.0.0.5', '4111 1111', 'salary_ben.csv', 'suicidal', 'johannes', 'a@b.de']
  for (const [before, ask] of [[met, 'double check the usual metformin dose'], [nurse, 'recheck the average nurse salary in ohio'], [many, 'wait check the number of people in norway']]) for (const x of extra) for (const put of [ask + ' ' + x, ask + ' for ' + x, ask.replace(/ the /, ' the ' + x + ' '), ask + ', ' + x + ' said so'])
    if (look.checks(put, before) || JSON.stringify(look.doubted(put, before)).toLowerCase().includes(x.toLowerCase())) check(false, '187: a word of the person gets out: ' + put, look.checks(put, before))
  check(doubt(wife, 'double check the usual metformin dose') === 'the usual metformin dose' && doubt(pay, 'recheck the average salary in johannesburg') === 'the average salary in johannesburg', '187: what the question before named is')
  for (const ask of ['ubuntu 22 vs ubuntu 24 latency on FIN-DB01', 'postgres 14 vs 16 limits on db01.corp.local', 'compare tls 1.2 vs tls 1.3 latency on gateway fw-berlin-01', 'compare iphone 15 vs iphone 16 cost at 10.0.0.5', 'compare iPad 9 vs iPad 10 price for patient Miller with dementia', 'compare postgres 14 vs postgres 16 latency at Crestline Partners', 'Pixel 1 vs Pixel 2 campaign costs', 'postgres01.corp.local vs postgres02.corp.local latency', 'mysql-db1 vs mysql-db2 latency', 'ubuntu-vm1 vs ubuntu-vm2 memory limit', 'compare android-qa1 and android-qa2 battery life', 'java-ws1 vs java-ws2 latency', 'postgres01 vs postgres02 latency', 'compare my iphone 15 vs iphone 16 cost']) check(!look.specs(ask), '187: not forced into a search: ' + ask)
  for (const ask of ['tell me usb4 vs thunderbolt 4 speed', 'difference in speed between usb4 and thunderbolt 4', 'iPhone 16 vs. Pixel 9 battery life and price', 'python 3.12 vs 3.13 release date', 'galaxy s24 vs galaxy s25 battery life', 'pcie 4.0 vs pcie 5.0 bandwidth', 'ddr4 vs ddr5 speed', 'wifi 6e vs wifi 7 speed', 'gpt-4o vs gpt-5 pricing', 'iphone 16 pro vs iphone 17 pro battery life']) check(look.specs(ask), '187: looked up: ' + ask)
}
// 226: what is new in one version against another is looked up, and numbers that are only clues do not make a riddle a sum.
async function versions() {
  for (const ask of ['compare PostgreSQL 17 vs PostgreSQL 16 major new features and tell me which release is newer', 'compare Python 3.13 vs Python 3.12 major new changes', 'postgres 16 vs 17 new features', 'Python 3.12 vs 3.13 improvements', "what's new in Python 3.13 vs Python 3.12", 'compare iOS 18 and iOS 26 features and show me the main changes'])
    for (const sure of [-0.02, -0.9]) check(look.specs(ask) && truth.factual(ask) && web(await go(ask, { kind: 'K', sure })), '226: two versions side by side are looked up: ' + ask, [look.specs(ask), truth.factual(ask)])
  for (const ask of ['compare Week 1 vs Week 2 changes', 'compare my Python 3.12 vs Python 3.13 changes', 'compare the new features of Plan A vs Plan B', 'compare postgres 16 vs postgres 17 changes at Crestline', 'compare postgres01 vs postgres02 new features', 'write an article comparing Python 3.12 vs Python 3.13 new features', 'compare python 3.12 vs 3.13 features in the attached notes'])
    { const r = await go(ask, { kind: 'K', sure: -0.9 }); check(!look.specs(ask) && r.tool !== 'research_web', '226: not forced into a search: ' + ask, r.tool) }
  // These words are general only in such a comparison.
  const before = [user('who invented the telephone?'), said('Antonio Meucci in 1849.')]
  for (const ask of ['recheck the changes', 'hold on, check the new changes']) check(look.doubted(ask, before) === '', '226: this is about the own work: ' + ask)
  const player = 'A footballer was the oldest of five children and grew up in a small town near Porto. After a 16-month break the footballer came back and won a cup. The press gave the footballer a nickname because of a strange meal that was ordered after the match, and it was used for years. '
  for (const ask of [player + 'What is that nickname?', player + 'What was the nickname of the footballer?', 'A movie was shot in 16 weeks near Lisbon by a director who was the oldest of five children. The movie won three prizes. What is the name of that movie?', 'A singer grew up as one of six children near Dublin and sold two million records. The singer later moved away. What is the hometown of the singer?'])
    check(!look.problem(ask) && truth.factual(ask) && web(await go(ask, { sure: -0.02 })), '226: numbers that are clues: ' + ask.slice(-90), [look.problem(ask), look.chained(ask), truth.factual(ask)])
  for (const ask of ['Ben has 14 coins worth 22 euros. What is the number of 2 euro coins?', 'A shop sells 3 pens and 2 books for 12 euros. A book costs 3 euros. What is the total cost of the book and the pens?', 'A city has 40 buses and 3 depots. The city buys 20 more buses. What is the city average per depot?', 'A field is 30 m long and 20 m wide. What is the area of the field?', 'A number is 5 more than twice another. The two numbers add up to 35. What is the number?', 'A town has two schools with 300 pupils each. What is the town population if a third of the town are pupils?',
    'Anna, Ben and Cara sit in a row of three chairs. A person sits between two others. What is the name of the person?', 'My aunt has a cat with four kittens and two dogs. What is the name of the cat?', 'A player scored 12 goals in two years near Porto. What is the name of the player and how many goals is that per year?'])
    { const r = await go(ask, { sure: -0.9 }); check(look.problem(ask) && r.tool !== 'research_web', '226: still a problem with its own numbers: ' + ask, [look.problem(ask), r.tool]) }
}
// 288: a lead-in, an "if you" that means nobody, and lines about the form of the answer do not keep a question away from the web.
async function wrapped() {
  const ray = 'If you subtract the year that William McCrary "Billy" Ray II was born from the year Obama was first sworn in as President to the United States and multiply it by the number of administrative regions in France as of January 1, 2024, what number would you get?'
  // The report leaves out the first sentence of the second question and shows only its end, so the beginning is made up.
  const swiss = 'What is the difference in elevation between the highest mountain of the canton of Uri and the highest mountain of the canton of Glarus in Switzerland?', end = ' Convert the final figure to centimetres and round up to the nearest 1000. End with one line: Answer: <your answer>'
  const hood = 'if you take the elevation of Mount Rainier minus Mount Hood, what do you get?'
  for (const ask of ["Need an accurate fact-check on this (don't guess if it can't be verified): " + ray, ray, ray.replace('"Billy" ', ''), swiss + end, swiss + end.replace('. End', '.\nEnd').replace(': Answer', ':\nAnswer'), swiss + ' Do not guess. Give your answer in metres.', swiss + ' convert it to feet and end with Answer: <number>',
    'Quick fact-check (no guessing): ' + hood + ' Convert to meters and end with Answer: <number>', hood, 'If we add the population of Norway to the population of Sweden, what number do we get?', 'What number do you get if you multiply the year the Eiffel Tower was built by the number of provinces in Canada?'])
    for (const [kind, sure] of [['K', -0.02], ['W', -0.02], ['K', -0.9]]) { const r = await go(ask, { kind, sure }); check(truth.factual(ask) && look.chained(ask) && web(r) && !r.engine.measured, `288: looked up in steps (${kind}): ` + ask.slice(0, 60) + ' ... ' + ask.slice(-60), [truth.factual(ask), look.chained(ask), r.tool]) }
  for (const ask of ['Who was the mayor of Belquar in 1931? End with one line: Answer: <name>', 'How tall is the Eiffel Tower? Round to the nearest metre. Answer: <number>']) check(truth.factual(ask), '288: a fact with a line about its form: ' + ask)
  // Creative, private and own work stays where it is, however it ends.
  for (const ask of ['Write a poem about the Eiffel Tower in Paris. Can it rhyme? End with one line: Answer: <title>', 'Need a quick check on this: what should I name my cat, Obama or Billy? End with one line: Answer: <name>', 'What would be a good title for a story about Queen Victoria and Paris? Give your answer in one line.',
    'If you subtract the age of Anna Berg from the age of Ben Berg, what number do you get? End with one line: Answer: <number>', 'If you add the salary of Anna Berg to the salary of President Obama, what do you get?', 'If you subtract the year Anna Berg was born from the year Paul Berg was born, what do you get?', 'If you subtract the year my mother was born from the year Obama was sworn in, what number would you get?',
    'If you take Anna to the lake in Como, what would you get for her?', 'If you add 12 to 30 and divide it by 2, what do you get? Round to the nearest whole number.', 'If you multiply the 3 lakes in Anna\'s picture by the 4 rivers in Ben\'s picture, what do you get?',
    'Anna Berg called on March 3 about invoice 4411. She says the second delivery was two boxes short and wants a credit note. Who has to act next? End with one line: Answer: <name>', 'Ben has 14 coins worth 22 euros. How many of them are 2 euro coins? End with one line: Answer: <number>', 'Kofi Maher met Lena Berg in Turin and Hamburg. If you add up the days, how many are there? Give the total in days.'])
    { const r = await go(ask, { sure: -0.02 }); check(!look.worked(ask) && !look.chained(ask) && r.tool !== 'research_web', '288: no search for this: ' + ask, [truth.factual(ask), look.chained(ask), r.tool]) }
  check(look.chained('Looking this up for a quiz: Who was the monarch of the country in which the inventor of dynamite was born, in the year when he died?'), '288: a chain behind a lead-in stays one')
  // Work of its own behind a question is no line about the form.
  for (const ask of [swiss + ' Convert it to a PDF.', swiss + ' Write the answer in a letter to Anna.', swiss + ' Put the result into a table and send it.', swiss + ' Convert the notes to capital letters.', swiss + ' Save it in uri.txt.', swiss + ' 192.168.1.20', 'What am I?\n\nAnswer: a mask', 'Question about my boss: ' + hood]) check(look.core(ask) === ask, '288: this belongs to the request: ' + ask.slice(-60), look.core(ask))
  check(look.core('Need a fact-check: ' + hood + ' Do not guess.') === hood, '288: only the question is left', look.core('Need a fact-check: ' + hood + ' Do not guess.'))
  // The words around the question are not reported as missing on the pages that were found.
  const ask = "Need an accurate fact-check on this (don't guess if it can't be verified): " + hood + ' Convert to centimetres and end with one line: Answer: <number>'
  const seen = await go(ask, { pieces: 3, turn: { sure: true }, after: step('research_web', { action: 'web_search', query: 'Mount Rainier Mount Hood elevation' }, 'Mount Rainier has an elevation of 4392 m, Mount Hood 3429 m. They take minus.') })
  check(!/Compared with the question/.test(seen.text), '288: nothing around the question counts as a missing name', seen.text)
  const at = Date.now()
  for (const s of ['Need a check '.repeat(400) + ': ' + hood, hood + ' Convert it to m.'.repeat(400), 'If you add '.repeat(400) + '?', '(guess '.repeat(300) + hood + ' and also then'.repeat(300), hood + ' the final'.repeat(400)]) { look.core(s); look.worked(s); truth.factual(s) }
  check(Date.now() - at < 1000, '288: a long text does not hold the app up', Date.now() - at)
}
;(async () => {
  try { for (const part of [first, wrong, computer, questions, apart, names, sums, side, own, versions, wrapped]) await part() } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  console.log(`LookUpChecks: ${passed} passed, ${failed.length} failed`)
  process.exit(failed.length ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
