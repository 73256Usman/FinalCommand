'use strict'
// Values that change every day may only be said when something in the chat shows them.
const test = require('node:test'), assert = require('node:assert/strict')
const { live, evidence, unproven } = require('../app/live-facts.cjs')
const { watch, guard } = require('../app/claims.cjs')
test('Questions about a value of the day are told apart from everything else', () => {
  for (const s of ['when is high tide in Bergen today?', 'whats the weather in Oslo', 'how much is bitcoin right now', 'until when is the library open on saturday?', 'current eur to usd rate', 'when does the next train to Lyon leave?', 'what time is sunset tomorrow', 'whats the score so far', 'is the pool open today and how much does it cost',
    'how much did it rain today', 'what was the closing price of Apple today', 'what was the score of the game today', 'what is the price of the first train tomorrow',
    'how much is the fridge at ikea right now', 'how much is a pizza oven today', 'what time does the Roast restaurant close today', 'how much is bitcoin now compared to in 2009?', 'what is the gold price today and what was it in 1980'])
    assert.equal(live(s), true, s)
  for (const s of ['write a story about the weather today', 'what time is it', 'how do i get the current time in python', 'when did rome fall', 'how much is 15% of 80', 'summarize report.pdf', 'fix the current price function in cart.js', 'what should i cook tonight, any idea?', 'plan my day today', 'how many files are in this folder', 'explain how tides work', 'who wrote hamlet',
    'how hot should the oven be for the turkey tomorrow', 'What was the price of the first iPhone, and is it still made today?', 'How cold can a fridge be set right now without freezing milk?', 'How much did a loaf of bread cost in 1950 and today?', 'what temperature should the oven have for bread tomorrow', 'how long do i cook rice for tonight'])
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
test('What stands in a log file is no value of the day', async () => {
  for (const [ask, said, answer] of [
    ['When was the account taken over today, in our time (CET)? See logs/edge.log', '2026-03-04T08:14:00Z anna.berg login_success', 'The account was taken over at 09:14 CET.'], ['What time did the failed sign-ins in logs/edge.jsonl start today?', '{"ts":1772611951}', 'The first failed sign-in was at 08:12:31 UTC.'],
    ['How long did the attack in logs/edge.log last this morning?', '08:12 failed\n08:13 failed\n08:14 success', 'It took 2 minutes, and 67% of the sign-ins failed.'],
  ]) { assert.equal(live(ask), false, ask); assert.equal(await shown(ask, [call('read', { file_path: 'x' }, said)], answer, 'C:/x'), answer) }
  // The same when the question names no file and the job read the log by itself.
  const view = (file, rows) => `<path>${file}</path>\n<type>file</type>\n<content>\n${rows.map((r, i) => `${i + 1}: ${r}`).join('\n')}\n</content>`
  for (const [ask, step, answer] of [
    ['When was the account taken over today, in our time (CET)?', call('read', { file_path: 'logs/edge.log' }, view('logs/edge.log', ['2026-03-04T08:14:00Z anna.berg login_success'])), 'The account was taken over at 09:14 CET.'],
    ['What time did the failed sign-ins start today?', call('read', { file_path: 'x' }, view('x', ['{"ts":1772611951}', '{"ts":1772611990}'])), 'The first failed sign-in was at 08:12:31 UTC.'],
    ['How long did the attack last this morning?', call('read', { file_path: 'x' }, '08:12 failed\n08:13 failed\n08:14 success'), 'It took 2 minutes, and 67% of the sign-ins failed.'],
    ['When did anna sign in today?', call('grep', { pattern: 'anna', path: 'logs' }, 'Found 1 match\n\nlogs/auth.log\nLine 3: Mar  4 08:14:02 srv sshd: Accepted password for anna'), 'Anna signed in at 9:14 our time.'],
    ['When was the last backup today?', call('pwsh', { command: 'Get-Content backup.log -Tail 2' }, '2026-03-04 02:00:11 backup started\n2026-03-04 02:41:50 backup done'), 'The last backup ended at 03:41 local time.'],
    ['When did the failed sign-ins start today, in our time?', call('read', { file_path: 'signins.csv' }, view('signins.csv', ['time,user,result', '2026-03-04T08:12:31Z,anna,failed', '2026-03-04T08:14:02Z,anna,ok'])), 'They started at 09:12 CET.'],
  ]) { assert.equal(live(ask), true, ask); assert.equal(await shown(ask, [step], answer, 'C:/x'), answer, ask) }
  // A price, a temperature, and a time after a file that is no log or after a web page are still looked up.
  for (const [ask, step, answer] of [
    ['What does gold cost today?', call('read', { file_path: 'prices.csv' }, view('prices.csv', ['metal,price', 'gold,1900'])), 'Gold costs 2,031 USD today.'],
    // A table without times is no log: a rate or an hour of today that it does not hold is still looked up.
    ['What is the mortgage rate today?', call('run_python', { code: 'import pandas as pd\nprint(pd.read_csv("loans.csv"))' }, '{"exitCode":0,"stdout":"bank rate\\nA 3.1\\nB 3.4"}'), 'Banks ask about 3.8% today.'],
    ['when does the pharmacy close today', call('read', { file_path: 'hours.csv' }, view('hours.csv', ['shop,closes', 'bakery,18:00'])), 'It closes at 20:00.'],
    ['when does the pharmacy close today', call('read', { file_path: 'notes.txt' }, view('notes.txt', ['buy milk', 'call Ann'])), 'It closes at 20:00.'],
    ['when is high tide in Bergen today?', call('web_fetch', { url: 'https://a.example' }, '2026-03-04T08:14:00Z page made\n2026-03-04T08:15:00Z page sent'), 'High tide is at 09:32.'],
    ['How warm is it in Oslo today?', call('read', { file_path: 'logs/edge.log' }, view('logs/edge.log', ['2026-03-04T08:14:00Z x', '2026-03-04T08:15:00Z y'])), 'It is 21 °C in Oslo.'],
  ]) assert.match(await shown(ask, [step], answer, 'C:/x'), /^I found no source/, ask)
  // The app also makes the model look once more before an answer with a value that nothing showed. Not after a log, and still after a guess.
  const { resume } = require('../app/final-check.cjs')
  const again = async (ask, step, said) => {
    let n = 0
    const messages = [{ role: 'user', content: ask }, ...step]
    await resume({ json: async (_u, b) => { if (/it was a guess/.test(JSON.stringify(b.messages))) n++; return {} } }, { messages, tools: [{ function: { name: 'read' } }] }, { messages }, { folder: __dirname, turn: {}, said, room: 9000 })
    return n
  }
  const edge = call('read', { file_path: 'logs/edge.log' }, view('logs/edge.log', ['2026-03-04T08:14:00Z anna.berg login_success', '2026-03-04T08:15:00Z anna.berg logout']))
  assert.equal(await again('When was the account taken over today, in our time (CET)?', edge, 'The account was taken over at 09:14 CET.'), 0)
  assert.equal(await again('when does the pharmacy close today', call('read', { file_path: 'notes.txt' }, view('notes.txt', ['buy milk'])), 'It closes at 20:00.'), 1)
  assert.equal(await again('How warm is it in Oslo today?', edge, 'It is 21 °C in Oslo.'), 1)
  assert.equal(live('how much is a log.house today'), true)
  for (const s of ['When did anna sign in today, in CET? 2026-03-04T08:14:00Z anna.berg login_success', 'What time was this today? {"ts":1772611951}']) assert.equal(live(s), false, s)
  // The file that takes the value does not hold it.
  for (const s of ['What is the bitcoin price right now? Save it to btc.txt', 'what does gold cost today, put it into prices.csv', 'How warm is it in Oslo today? add it to data/weather.csv', 'look up the current dollar rate and append it to the file rates.csv']) assert.equal(live(s), true, s)
})
test('What the person did, worked out from their attached records, is no value of the day (#259)', async () => {
  const chats = 'can you look through my old chats? The attached file holds my old chats. ', spent = 'How much did I spend on car wash and parking ticket?'
  const ran = call('run_python', { code: 'print(open("chats.txt").read())' }, '{"exitCode":0,"stdout":"car wash $15\\nparking ticket $50"}')
  for (const ask of [`${chats}Today is 2023/05/30 (Tue) 04:05. ${spent}\n\nKeep the answer short.`, `${chats}Today is May 30, 2023. ${spent}`, `${chats}It is Tuesday, 30 May 2023 now. ${spent}`, `${chats}How much did I spend on car wash and parking this month?`, 'See the attached receipts. How much have we paid so far this year?']) {
    assert.equal(live(ask), false, ask)
    assert.equal(await shown(ask, [ran], 'You spent $65 in total.', 'C:/x'), 'You spent $65 in total.', ask)
  }
  // The file and the date excuse nothing that changes from day to day.
  for (const q of ['What is the weather in Berlin?', 'What does bitcoin cost right now?', `${spent.slice(0, -1)} and what does bitcoin cost right now?`, `${spent.slice(0, -1)}, and how much is a car wash today?`, 'How much have I made with my shares as of now?', 'How much did I spend on bitcoin at the current rate?', 'When does the pharmacy close today?']) {
    const ask = `${chats}Today is 2023/05/30 (Tue) 04:05. ${q}`
    assert.equal(live(ask), true, ask)
    assert.match(await shown(ask, [ran], 'It is $912 at 23:47.', 'C:/x'), /^I found no source/, ask)
  }
  // Without such records nothing shows a sum, so it stays watched.
  for (const s of ['Today is 2023/05/30. How much is bitcoin?', 'How much did I spend this month?', 'What is the weather in Berlin today?', 'What is the current Bitcoin price today?']) assert.equal(live(s), true, s)
})
