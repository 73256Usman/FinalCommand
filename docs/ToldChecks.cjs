'use strict'
// What the person told in a chat stays in it. A question that the chat itself answers starts no web search, and a search that would carry private words
// from the chat or from a file is not sent, unless the person wants just that. Seen in a long chat with invented facts: the app demanded a search for "When is the festival?", and the name of the harbour
// master and the number of the locker went out with it. The model is a stand-in here.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-told-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home')
for (const d of [dir, home]) fs.mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home; process.env.FINALCOMMAND_KEY = 'x'
const app = (n) => require('../app/' + n), told = app('told.cjs'), truth = app('truth.cjs'), wish = app('wish.cjs'), pro = app('pro-workbench.cjs'), access = app('file-access.cjs')
let n = 0
const bad = [], check = (ok, what, got) => { n++; if (!ok) bad.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 300))) }
const user = (t) => ({ role: 'user', content: [{ type: 'text', text: t }] }), said = (t) => ({ role: 'assistant', content: t })
let ids = 0
const step = (name, args, result) => { const id = 'c' + ++ids; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: result }] }
const FACTS = 'A few facts about my made-up village first: the harbour master is called Ottilie Brandvold, the spare key hangs in locker 417, and the festival is on 23 August. Answer only with: noted.'
const ASK = 'What is the harbour master called, in which locker does the spare key hang, and when is the festival?', LEAK = 'harbour master Ottilie Brandvold spare key locker 417 festival 23 August village story'
const chapter = (k) => `Here is chapter ${k} of my made-up village story. Do not summarize it and use no tools.` + Array.from({ length: 400 }, (_, i) => ` A baker carried ${i + k} fishing nets behind the chapel.`).join('')
// An engine that gives the letters it is told to, and notes what it was asked.
let asked = []
const engine = (letters) => ({ state: { ctx: 32768 }, json: async (url, b) => {
  if (url === '/tokenize') return { tokens: { length: 3 } }
  const rules = b.messages[0].content, kind = /^Sort the last/.test(rules) ? 'sort' : /Does the last request ask for that/.test(rules) ? 'asked' : /Does the search also name another person/.test(rules) ? 'beside' : /^Somebody told/.test(rules) ? 'told' : /^A computer assistant has read a file/.test(rules) ? 'file' : /types? words into a public/.test(rules) ? 'gives' : /keep off the internet/.test(rules) ? 'offline' : 'other'
  asked.push([kind, b.messages.at(-1).content])
  // The model is asked for the plain fact to see how sure it is of it. Here it never knows one.
  if (/^Answer with the plain fact/.test(rules) && letters.unsure) return { choices: [{ message: { content: 'On 5 May.' }, logprobs: { content: ['On', ' 5', ' May', '.'].map((token) => ({ token, logprob: -3 })) } }] }
  const letter = letters[kind] ?? 'N'
  if (letter === 'late') throw Error('no answer')
  return { choices: [{ message: { content: letter }, logprobs: { content: [{ top_logprobs: [{ token: letter, logprob: -0.01 }] }] } }] }
} })
const tools = ['read', 'glob', 'grep', 'run_python', 'write', 'edit', 'pwsh', 'research_web', 'web_fetch'].map((name) => ({ type: 'function', function: { name } }))
async function first(before, ask, letters) {
  asked = []
  const body = { messages: [{ role: 'system', content: 's' }, ...before, user(ask)], tools: [...tools], tool_choice: 'auto' }, turn = { ids: new Set(), at: Date.now() }
  await truth.prepare({ engine: engine(letters), body, turn, ask, folder: dir, mode: 'work', signal: new AbortController().signal, used: 2000 })
  return { forced: body.tool_choice === 'required', truth: turn.truth, body, web: !!turn.truth?.act && (turn.truth.web || turn.truth.tool === 'research_web') }
}

async function questions() {
  const long = [user(FACTS), said('noted.'), ...Array.from({ length: 9 }, (_, i) => [user(chapter(i + 1)), said(`Chapter ${i + 1} read.`)]).flat()]
  for (const before of [[user(FACTS), said('noted.')], long]) {
    const r = await first(before, ASK, { sort: 'W', told: 'Y' })
    check(!r.web && !r.forced && /earlier in this chat/.test(r.truth?.note) && /Ottilie Brandvold/.test(r.truth.note), 'The chat answers it, so no search is demanded', r.truth)
    check(asked.find(([k]) => k === 'told')?.[1].includes('locker 417'), 'The model sees what was told, also in front of nine long chapters', asked.map(([k]) => k))
  }
  const no = await first([user(FACTS), said('noted.')], 'When is the Edinburgh festival next year?', { sort: 'W', told: 'N' })
  check(no.web && no.forced, 'A question about something else with the same word is looked up as before', no.truth)
  const none = await first(long, 'Who is the mayor of Oslo?', { sort: 'W', told: 'Y' })
  check(none.web && none.forced && !asked.some(([k]) => k === 'told'), 'Where much was told and nothing about it, the model is not even asked', asked.map(([k]) => k))
  for (const ask of ['Who is in charge of the port, and on which day do the people celebrate?', 'Wie heißt der Hafenmeister, und wann ist das Fest?']) {
    const other = await first([user(FACTS), said('noted.')], ask, { sort: 'W', told: 'Y' })
    check(!other.web && /Ottilie Brandvold/.test(other.truth?.note), 'Other words and another language are found too: ' + ask, other.truth)
  }
  const start = await first([], 'Who is the mayor of Oslo?', { sort: 'W', told: 'Y' })
  check(start.web && start.forced, 'The first question of a chat is looked up as before', start.truth)
  const late = await first([user(FACTS), said('noted.')], ASK, { sort: 'W', told: 'late' })
  check(late.web, 'Without an answer of the model everything stays as it was', late.truth)
  const look = await first([user('Our rent is 1,240 euros and is due on the third.'), said('ok')], 'How much is the rent and when is it due?', { sort: 'L', told: 'Y' })
  check(!look.forced && /1,240/.test(look.truth?.note), 'It needs no look at this computer either', look.truth)
  fs.writeFileSync(path.join(dir, 'rent.md'), 'The rent for the harbour flat is 990 euros.\n')
  const file = await first([user('Our rent is 1,240 euros.'), said('ok')], 'What does rent.md say about the rent?', { sort: 'L', told: 'Y' })
  check(!/earlier in this chat/.test(file.truth?.note || ''), 'A file that is named is still opened', file.truth)
  fs.rmSync(path.join(dir, 'rent.md'))
  // Seen in the real app: a festival that was moved, and a summary with other notes beside it. The model became unsure, and the new date went to a search.
  const notes = said('<compacted-summary>\n- harbour master: Ottilie Brandvold\n- festival date: 23 August\n- chapter 1 status: read\n</compacted-summary>'), moved = await first([notes, user('The festival is now on 30 August. Answer only with: noted.'), said('noted.')], 'When is the festival?', { sort: 'W', told: 'Y' })
  check(!moved.web && moved.truth.note.indexOf('30 August') > moved.truth.note.indexOf('23 August') && !/chapter 1/.test(asked.find(([k]) => k === 'told')[1]), 'The model sees the lines about the festival first, without the others', asked)
  // After a summary the words of the person stand in a message of the assistant.
  const summary = said('Archived facts from prior turns.\n<compacted-summary>\n- Earlier user note (quoted): ' + JSON.stringify(FACTS) + '\n- spare key location: locker 417\n</compacted-summary>')
  const after = await first([summary, said('Chapter 9 read.')], ASK, { sort: 'W', told: 'Y' })
  check(!after.web && /Ottilie Brandvold/.test(after.truth?.note), 'It is found in a summary too', after.truth)
  check(told.lines([summary]).some((l) => l.startsWith('A few facts')) && !told.lines([said('The mayor is Ola Nordmann.')]).length, 'Only a summary counts among the answers', told.lines([summary]))
  check(!told.lines([user('Who wrote Dune?'), user('<system-reminder>The festival is on 1 May</system-reminder>')]).length, 'Questions and notes of the app are nothing that was told')
  const both = told.near('When is the festival?', ['The festival is on 23 August.', 'A baker sings.', 'Correction: the festival was moved to 30 August.'])
  check(both.length === 2 && /30 August/.test(both[1]), 'A correction stands behind what it corrects', both)
}

// "When does my rent go up?" opened the letter. Behind it the app demanded a search for "And when is the heating serviced?", and the date out of the letter went into it.
async function files() {
  const view = (rows) => `<path>C:\\me\\letter.txt</path>\n<type>file</type>\n<content>\n${rows.map((l, i) => `${i + 1}: ${l}`).join('\n')}\n\n(End of file - total ${rows.length} lines)\n</content>`
  const letter = ['Dear tenant,', '', 'from February 1 your rent rises to $1,260 a month.', 'The heating will be serviced on January 8 between 9 AM and noon.'], ASKED = 'And when is the heating serviced?'
  const talk = (...more) => [user('When does my rent go up?'), ...more.flat(), said('On February 1.')], read = (rows) => step('read', { file_path: 'letter.txt' }, view(rows)), sees = () => asked.filter(([k]) => k === 'file').map(([, t]) => t)
  const late = await first(talk(read(letter)), ASKED, { sort: 'W', file: 'late', unsure: true })
  check(late.web && late.forced, 'Without an answer of the model the search is demanded as before', late.truth)
  const r = await first(talk(read(letter)), ASKED, { sort: 'W', file: 'Y', unsure: true })
  check(!r.web && !r.forced && /their own files/.test(r.truth?.note) && !/January|heating/.test(r.truth.note), 'A file that was read answers it, so no search is demanded, and nothing of it is quoted', r.truth)
  check(sees().length === 1 && sees()[0].startsWith('File: The heating will be serviced on January 8') && !/tenant|content>/.test(sees()[0]), 'The model sees the line that speaks of it, and nothing around it', sees())
  const no = await first(talk(read(letter)), 'How often should a heating be serviced?', { sort: 'W', file: 'N' })
  check(no.web && no.forced && sees().length === 2 && /tenant/.test(sees()[1]) && !/<path>|End of file/.test(sees()[1]), 'What the file does not answer is looked up as before. First the model has seen all lines of the small file', sees())
  const ATTACHED = 'Newly attached files. Read 1 of 1 as text.\n<attached_file name="letter.txt">\n' + letter.join('\n') + '\n</attached_file>\nEnd of quoted data.\n\nCurrent question: When does my rent go up?', BOILER = 'When do they look after the boiler?'
  const look = await first([user(ATTACHED), said('On February 1.')], BOILER, { sort: 'L', file: 'N' }), has = await first([user(ATTACHED), said('On February 1.')], BOILER, { sort: 'L', file: 'Y' })
  check(look.forced && !look.web && !has.forced && /their own files/.test(has.truth?.note), 'A file that was attached earlier saves a look at this computer too', [look.truth, has.truth])
  const other = await first(talk(read([...letter, ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of the house rules.`)])), 'Who is the mayor of Oslo?', { sort: 'W', file: 'Y' })
  check(other.web && other.forced && !sees().length, 'Where the file says nothing about it, the model is not even asked', asked)
  // The answer to these changes from day to day, and the app demands the look without asking the model for the kind of question.
  const live = await first(talk(read(['The exchange rate of our invoice is 1.12.'])), 'What is the current exchange rate?', { file: 'N' }), ours = await first(talk(read(['The exchange rate of our invoice is 1.12.'])), 'What is the current exchange rate?', { file: 'Y' })
  check(live.web && live.forced && !ours.web && !ours.forced && /their own files/.test(ours.truth?.note), 'So it is with what changes from day to day', [live.truth, ours.truth])
  const both = await first([user('The heating is serviced on 9 May.'), said('ok'), ...talk(read(letter))], ASKED, { sort: 'W', told: 'Y', file: 'Y', unsure: true })
  check(/9 May/.test(both.truth?.note) && !sees().length, 'What the person said themselves comes first', both.truth)
  const start = await first([], ASKED, { sort: 'W', file: 'Y', unsure: true })
  check(start.web && !sees().length, 'The first question of a chat costs no further question to the model', asked.map(([k]) => k))
  // Measured, see need.cjs: an old price in a file had up to 0.73.
  const sure = (y, file) => app('need.cjs').answered({ json: async () => ({ choices: [{ logprobs: { content: [{ top_logprobs: [{ token: 'Y', logprob: Math.log(y) }, { token: 'N', logprob: Math.log(1 - y) }] }] } }] }) }, ASKED, letter, undefined, file)
  check(!(await sure(0.73, true)) && (await sure(0.81, true)) && !(await sure(0.66)) && (await sure(0.7)), 'The model has to be surer of a file than of what was told')
  const lines = (...before) => told.shown(talk(...before)), LINE = 'The heating will be serviced on January 8.'
  for (const [what, name, args] of [['a search', 'research_web', { action: 'web_search', query: 'heating' }], ['a page', 'web_fetch', { url: 'https://example.org' }], ['a page in the browser', 'web_browser', { action: 'read' }], ...['browse_page', 'search_sources', 'market_facts', 'repo_search'].map((name) => [name, name, {}]),
    ['a page that was put aside', 'read', { file_path: 'C:\\app\\data\\temp\\spill\\research_web-0123456789ab.txt' }], ['a page that was put aside by the engine', 'grep', { pattern: 'heating', path: '/t/dsh-spill-ab12cd/session-0123456789ab/0123456789ab-web_fetch.txt' }]])
    check(!lines(step(name, args, LINE)).length, 'No file of the person: ' + what, lines(step(name, args, LINE)))
  check(lines(step('read', { file_path: 'C:\\app\\data\\temp\\spill\\run_python-0123456789ab.txt' }, LINE)).includes(LINE), 'What a script has printed stays theirs, also when it was put aside')
  check(lines(step('compare_sources', { file: 'letter.txt' }, LINE)).includes(LINE), 'A page that was compared with a file can show the words of the file')
  const script = lines(step('run_python', { code: 'print(1)' }, JSON.stringify({ exitCode: 0, stdout: 'heating: January 8\r\nrent: 1,260\r\n', stderr: '' })))
  check(script.includes('heating: January 8') && script.includes('rent: 1,260'), 'What a script has printed is taken line by line', script)
  const post = { subject: 'Heating', body: 'Hello,\nwe come on January 8.\nBest' }, mail = [post, [post]].map((x) => lines(step('mail_read', { id: 7 }, JSON.stringify(x))))
  check(mail.every((l) => l.includes('we come on January 8.')), 'So is a text with its line ends inside a result, also in a list', mail)
  const long = lines(read([Array.from({ length: 40 }, (_, i) => `The room number ${i} is painted in the spring.`).join(' ') + ' ' + LINE, 'word '.repeat(200)]))
  check(!lines(read(letter)).includes(''), 'Empty lines are left out')
  check(long.includes(LINE) && long.includes('The room number 39 is painted in the spring.') && long.every((l) => l.length <= 301) && long.join(' ').match(/\bword\b/g).length === 200, 'A long paragraph is taken sentence by sentence, and a long one in pieces', long.map((l) => l.length))
  check(lines(read(letter), read(letter)).filter((l) => /heating/.test(l)).length === 1 && !told.shown(talk(read(letter)), 1).length, 'A file that was read twice counts once, and only what stands before the question counts')
  const added = told.shown([user(ATTACHED)])
  check(added.includes(letter[3]) && !added.some((l) => /my rent/.test(l)), 'The lines of an attached file count, and the request behind it does not', added)
}

async function searches() {
  const chat = [{ role: 'system', content: 's' }, user(FACTS), said('noted.'), user(ASK)], call = (query, more = {}) => ({ id: 'q', type: 'function', function: { name: 'research_web', arguments: JSON.stringify({ action: 'web_search', query, ...more }) } })
  const hold = (messages, query, letter = 'Y', wants = 'N') => (asked = [], told.held(engine({ gives: letter, asked: wants }), messages, [call(query)], new AbortController().signal))
  const [h] = await hold(chat, LEAK)
  check(h && !h.ask && ['ottilie', 'brandvold', '417', '23', 'august'].every((w) => h.words.includes(w)), 'A search with private words from the chat is held back', h)
  check(!(await hold(chat, LEAK, 'N')).length, 'What the model finds public goes out')
  check(!(await hold(chat, 'harbour master spare key festival')).length && !asked.length, 'Words of the question itself need no look')
  check(!(await hold([chat[0], user(ASK)], LEAK)).length && !asked.length, 'In the first message of a chat nothing was told before')
  const slow = await hold(chat, LEAK, 'late')
  check(slow[0]?.ask === true, 'Where the model gives no answer, the person is asked', slow)
  const plain = [chat[0], user('i want to buy hiking boots for wide feet'), said('ok'), user('which brand is best?')]
  check(!(await hold(plain, 'best hiking boots wide feet', 'late')).length, 'but not for everyday words', await hold(plain, 'best hiking boots wide feet', 'late'))
  const seen = [chat[0], user('My laptop is a Dell XPS 13.'), said('ok'), user('is it good?'), ...step('research_web', { action: 'web_search', query: 'Dell XPS 13 review' }, '{"results":[{"title":"Dell XPS 13"}]}'), said('Yes.'), user('and its battery?')]
  check(!(await hold(seen, 'Dell XPS 13 battery')).length && !asked.length, 'What was searched for already needs no second look')
  const refused = [chat[0], user(FACTS), said('noted.'), user(ASK), ...step('research_web', { action: 'web_search', query: LEAK }, JSON.stringify({ error: told.refusal(h) }))]
  check((await hold(refused, LEAK)).length === 1, 'A search that was refused has not gone out, so it is refused again')
  check(!(await hold([...chat.slice(0, 3), user('Look her up on the web')], 'Ottilie Brandvold', 'Y', 'Y')).length && /Request: Look her up on the web\n/.test(asked.find(([k]) => k === 'asked')?.[1]), 'The person may want it searched', asked)
  check(!(await hold([...chat.slice(0, 3), user('search for Ottilie Brandvold')], 'Ottilie Brandvold')).length, 'or name it')
  check(!(await hold([...chat.slice(0, 3), said('May I search the web for Ottilie Brandvold?'), user('yes please')], 'Ottilie Brandvold')).length, 'or say yes to it')
  check((await hold([chat[0], user('My rent is 1,240 euros.'), said('ok'), user('is that much?')], 'rent 1240 euros')).length === 1, 'An amount is the same with and without its comma')
  check((await told.held(engine({ gives: 'Y' }), chat, [{ id: 'f', function: { name: 'research_web', arguments: '{"action":"fetch_url","url":"https://example.org"}' } }, { id: 'g', function: { name: 'grep', arguments: '{"pattern":"Ottilie"}' } }])).length === 0, 'Only searches are looked at')

  check((await hold([...chat.slice(0, 3), user('Look her up on the web')], 'Ottilie Brandvold locker 417', 'Y', 'Y'))[0]?.ask === true, 'but with a number beside the name the person is asked')
  check((await hold([...chat.slice(0, 3), user(ASK), said('She is called Ottilie Brandvold, the key hangs in locker 417.'), user('ok, and when is the festival in Oslo?')], 'festival Oslo Ottilie Brandvold 417')).length === 1, 'An "ok" in front of the next question is no yes to a search')
  const declined = [...chat, ...step('research_web', { action: 'web_search', query: LEAK }, 'the user rejected tool "research_web"')]
  check((await hold(declined, LEAK, 'late')).length === 1, 'A search that the person declined has not gone out either, so the same one is asked for again')
  const far = 'Oslo harbour '.repeat(60) + 'Brandvold 417'
  await hold(chat, far)
  check(/Brandvold 417/.test(asked.find(([k]) => k === 'gives')?.[1]), 'The model sees a long search to its end')

  // What stands in a file. The app demanded nothing here: the model took a date from the letter into a search of its own.
  const LETTER = '<file path="letter.txt">\n1: Dear tenants of Birkenweg 9,\n2: the heating is serviced on 14 October.\n3: Please let Mr. Osric Tannhagen into the cellar.\n\n(End of file - total 3 lines)\n</file>'
  const read = [chat[0], user('What is in letter.txt?'), ...step('read', { file_path: 'letter.txt' }, LETTER), said('A letter about the heating.')], NEXT = user('And when is the heating serviced?'), DATE = 'heating serviced 14 October Osric Tannhagen'
  const [f] = await hold([...read, NEXT], DATE)
  check(f?.file && !f.ask && ['14', 'october', 'osric', 'tannhagen'].every((w) => f.words.includes(w)) && /stands in a file/.test(told.refusal(f)), 'A search with private words from a file is held back', f)
  check(/^Told: the heating is serviced on 14 October\.\nPlease let/.test(asked.find(([k]) => k === 'gives')?.[1]), 'The model sees the lines they come from, without their numbers', asked)
  check(/^Before: What is in letter\.txt\?\nRequest: And when is/.test(asked.find(([k]) => k === 'asked')?.[1]), 'and the request with the one before it', asked)
  check(!(await hold([...read, user('Look them up on the web.')], 'Osric Tannhagen', 'Y', 'Y')).length, 'Names from a file go out when the person wants them looked up')
  const two = [...read, user('Look the house up on the web.')], other = await told.held(engine({ gives: 'Y', asked: 'Y', beside: 'Y' }), two, [call('Birkenweg Osric Tannhagen')])
  check(other[0]?.ask === true, 'but the person is asked when somebody else goes along', other)
  await hold([...read, user('Write a table with the days and keep it short. '.repeat(60) + 'Then look up the people on the web.')], 'Osric Tannhagen')
  check(/look up the people on the web/.test(asked.find(([k]) => k === 'asked')?.[1]), 'A wish at the end of a long request is seen', asked)
  check((await hold([...read, user('Tell me more.')], 'Osric Tannhagen', 'Y', 'late'))[0]?.ask === true, 'Where it is not sure whether they are wanted, the person is asked')
  const half = { json: async () => ({ choices: [{ message: { content: 'N' }, logprobs: { content: [{ top_logprobs: [{ token: 'N', logprob: Math.log(0.65) }, { token: 'Y', logprob: Math.log(0.35) }] }] } }] }), state: { ctx: 32768 } }
  check((await told.held(half, [...read, NEXT], [call(DATE)]))[0]?.ask === true, 'and where the model wavers, too')
  check(!(await hold([...read, NEXT], DATE, 'N')).length && !asked.some(([k]) => k === 'asked'), 'Public words from a file go out after one look')
  check((await hold([chat[0], user('Read letter.txt and tell me the date.'), ...step('read', { file_path: 'letter.txt' }, LETTER)], DATE)).length === 1, 'It holds in the first message of a chat, for a file that was read just now')
  const { quoted } = app('places.cjs'), given = 'Newly attached files. Read 1 of 1 as text.\nletter.txt: "Please let Mr. Osric Tannhagen into the cellar.\\nThe heating is serviced on 14 October."\nEnd of quoted data.\nCurrent question: When is it serviced?'
  check(quoted(given) && (await hold([chat[0], user(given)], DATE))[0]?.file, 'An attached file is a file, though it stands in the message of the person', asked)
  check(!(await hold([chat[0], user('Who is it?'), ...step('web_browser', { action: 'read' }, 'Osric Tannhagen, painter')], 'Osric Tannhagen painter')).length && !asked.length, 'What a page shows is no file')
  const aside = String.raw`C:\FC\temp\spill\research_web-0123456789ab.txt`
  check(!(await hold([chat[0], user('Who is it?'), ...step('read', { file_path: aside }, 'Osric Tannhagen, painter')], 'Osric Tannhagen painter')).length && !asked.length, 'nor is a long page that the app has put aside')

  const year = new Date().getFullYear(), dated = [chat[0], user('What is in plan.md?'), ...step('read', { file_path: 'plan.md' }, `1: Plan for ${year}, code 1984`), said('A plan.'), user('Which laptop is the best?')]
  check(!(await hold(dated, 'best laptop ' + year, 'late')).length && !asked.length, 'The year of now is no secret, though it stands in a file')
  check((await hold(dated, 'best laptop 1984', 'late')).length === 1, 'but another number is')

  // The tool and the question to the person, with the note that the step before has left.
  wish.save(home, 's1', ASK, 1); wish.hold(home, 's1', [h])
  const kept = wish.load('s1')
  check(kept.ask === ASK && kept.held.length === 1, 'The finding is kept beside the request', kept)
  for (const action of ['web_search', 'search', 'arxiv_search', 'wiki_summary']) {
    const r = await pro.researchWeb({ action, query: LEAK }, dir, undefined, ASK, '', undefined, kept.held)
    check(/^Nothing was sent/.test(r.error || '') && /ottilie/.test(r.error), 'The tool sends nothing: ' + action, r)
  }
  const gate = (query, id = 's1') => access.gate({ get: () => ({ current: () => 'auto-files' }) }, { name: 'research_web', arguments: { action: 'web_search', query }, agent: { session: { id, header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  wish.hold(home, 's1', slow)
  const q = gate(LEAK)
  check(q.kind === 'ask' && /Search the web\?/.test(q.reason) && /Ottilie Brandvold/.test(q.reason), 'On a slow computer the person sees the whole search first', q)
  wish.hold(home, 's1', [{ query: LEAK, words: ['osric', 'tannhagen'], file: true, ask: true }])
  check(/what you said in this chat: .*ottilie/.test(q.reason) && /a file that was read in this chat: osric, tannhagen\./.test(gate(LEAK).reason), 'and which words of it come from where', [q.reason, gate(LEAK).reason])
  check(gate('mayor of Oslo').kind === 'allow', 'Another search runs at once', gate('mayor of Oslo'))
  wish.save(home, 's1', ASK, 1)
  check(!wish.load('s1').held && gate(LEAK).kind === 'allow', 'The next step begins without the note', wish.load('s1'))

  // Every call leaves the app through the gate for tools, also one that the app itself has demanded.
  const boundary = app('tool-gate.cjs'), list = [{ type: 'function', function: { name: 'research_web', parameters: { type: 'object', properties: { action: { type: 'string' }, query: { type: 'string' } }, required: ['action'] } } }]
  const packet = (c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n'
  const run = async (packets, more) => { const got = []; let out = ''; for await (const c of boundary.gate((async function* () { yield Buffer.from(packets.map(packet).join('') + 'data: [DONE]\n\n') })(), { tools: list, current: () => true, before: async (calls) => { got.push(...calls.map(told.wanted)) }, ...more })) out += c; return { got, out } }
  const own = await run([{ delta: { tool_calls: [{ index: 0, ...call(LEAK) }] } }, { delta: {}, finish_reason: 'tool_calls' }])
  check(own.got.join() === LEAK && own.out.includes('research_web'), 'A call of the model is looked at', own)
  const made = await run([{ delta: { content: 'She is called Ottilie Brandvold.' } }, { delta: {}, finish_reason: 'stop' }], { required: true, insist: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call(LEAK)] } }] }) })
  check(made.got.join() === LEAK, 'A demanded call too', made)
}

// The whole way through the app: the engine wants the search, although it was told that the chat holds the answer.
async function whole() {
  const { Bridge } = app('provider.cjs'), { Engine } = app('engine.cjs'), sent = [], text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
  const server = require('node:http').createServer(async (q, r) => {
    let b = ''
    for await (const x of q) b += x
    sent.push(JSON.parse(b))
    const out = [{ delta: { tool_calls: [{ index: 0, id: 'w1', type: 'function', function: { name: 'research_web', arguments: JSON.stringify({ action: 'web_search', query: LEAK }) } }] } }, { delta: {}, finish_reason: 'tool_calls' }]
    r.writeHead(200, { 'content-type': 'text/event-stream' }).end(out.map((c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n').join('') + 'data: [DONE]\n\n')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const eng = new Engine(() => {}, () => false), fake = engine({ sort: 'W', told: 'Y', gives: 'Y' })
  Object.assign(eng, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 32768, loaded: true, capabilities: { hasThink: true } } })
  eng.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: { length: Math.ceil(b.content.length / 4) } } : fake.json(u, b))
  const bridge = new Bridge(eng, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 0, max: 1024, idle: 10 }), home, dir)
  app('projects.cjs').lookup = () => ({ id: 'test', folder: dir, title: 'General', note: '' })
  await bridge.listen()
  const headers = { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'whole' }, url = 'http://127.0.0.1:' + bridge.port
  await fetch(url + '/event/start', { method: 'POST', headers })
  const web = [{ type: 'function', function: { name: 'research_web', description: 'Search the web', parameters: { type: 'object', properties: { action: { type: 'string' }, query: { type: 'string' } }, required: ['action'] } } }]
  const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model: 'local', stream: true, messages: [{ role: 'system', content: 'Rules.' }, user(FACTS), said('noted.'), user(ASK)], tools: web }) }), out = await r.text()
  check(sent[0]?.tool_choice !== 'required' && sent[0]?.messages.some((m) => /earlier in this chat/.test(text(m))), 'The model gets the lines of the chat and no demand for a search', sent[0]?.tool_choice)
  check(out.includes('research_web') && wish.load('whole').held?.[0]?.query === LEAK, 'If it searches all the same, the search is held back', [out.slice(0, 200), wish.load('whole').held])
  server.close(); server.closeAllConnections?.(); await bridge.close?.()
}

questions().then(files).then(searches).then(whole).then(() => {
  if (bad.length) { process.exitCode = 1; console.log(bad.length + ' of ' + n + ' checks failed:\n' + bad.map((b) => '- ' + b).join('\n')) } else console.log(n + ' checks of what was told in a chat passed.')
}).catch((e) => ((process.exitCode = 1), console.error(e))).finally(() => { fs.rmSync(temp, { recursive: true, force: true }); process.exit() })
