'use strict'
// Permission questions on the phone: what a step looks like there, which steps it may allow, and every way of getting a yes
// past the person that must fail.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict')
// A run that stops halfway has not passed.
process.exitCode = 1
const place = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-asks-')), root = path.join(__dirname, '..')
process.env.FINALCOMMAND_LOGS = path.join(place, 'logs')
process.on('exit', () => fs.rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
const at = (...p) => path.join(root, 'app', 'phone', ...p)
const { engine, Chats, wait, until, OWNER, ORIGIN, SITE, PHONE, Phone, accounts, visitor, from } = require('./phone/stand-in.cjs')
const signs = require(at('signs.cjs')), { step, WHY, MOST } = require(at('may.cjs')), { Asks, chosen } = require(at('asks.cjs')), { Link, gone } = require(at('link.cjs')), { Book } = require(at('book.cjs')), { Door } = require(at('door.cjs'))
const acts = require(at('acts.cjs')), passkey = require(at('passkey.cjs')), asking = require('../app/asking.cjs'), access = require('../app/file-access.cjs'), { GIVEN } = require('../app/harmless.cjs'), logger = require('../app/logger.cjs')

function words() {
  const { commands, scripts } = require('./phone/steps.cjs')
  let count = 0
  for (const [list, read] of [[commands, signs.command], [scripts, signs.script]]) for (const [want, ...all] of list) for (const text of all) {
    count++
    const { can, only } = read(text)
    if (want[0] === '!') assert(only.has(want.slice(1)), `Only for the PC, ${want.slice(1)}: ${text}`)
    else assert.equal(only.size ? 'only at the PC: ' + [...only] : [...can].join(' '), want, text)
  }
  assert(count > 400)
  // A long text of one kind does not hold up the PC.
  const from = Date.now()
  for (const s of ['sudo ', 'a/', ' ', '"', 'curl -a ', 'git -c a ', 'git --a=b ', 'powershell -x ', '%a%', '//a/', 'import a, ', 'npm --a ', 'robocopy a ', 'C:\\a b\\', '"C:\\a b\\', '(', 'subprocess, "', 'setup', 'docker a ']) for (const read of [signs.command, signs.script]) read('subprocess ' + s.repeat(40000 / s.length))
  assert(Date.now() - from < 8000, 'It took ' + (Date.now() - from) + ' ms')
  console.log('PASS ' + count + ' sample steps say what they can do, or stay at the PC')
}

const project = path.join(place, 'project'), home = path.join(place, 'My chats')
const put = (name, text) => { const file = path.join(project, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return name }
const words2 = (name, args) => { const [title, text] = access.describe({ name, arguments: args }); return text ? title + '\n' + text : title }
async function cards() {
  const look = (name, args, reason = words2(name, args), more) => step({ name, args, reason, folder: project, home, ...more })
  const run = (command, more) => look('pwsh', { command, ...more })
  const stays = async (why, card) => { const got = await card; assert.equal(got.why, WHY[why], why + ': ' + JSON.stringify(got).slice(0, 300)); assert.equal(got.note, undefined); return got }
  const fine = async (note, card) => { const got = await card; assert.equal(got.why, undefined, got.why); assert.equal(got.note, note); return got }
  fs.mkdirSync(home, { recursive: true })
  put('package.json', JSON.stringify({ scripts: { pretest: 'node a.js', test: 'node b.js && npm run clean', clean: 'rimraf out', odd: 'node -e "eval(x)"' } }))
  put('build.py', 'import shutil\nshutil.rmtree("out")\n')
  put('sub/plain.py', 'print("hi")\n')
  put('big.py', '#' + 'x'.repeat(200001))
  put('notes.txt', 'Old text')

  // ---- Commands
  assert.deepEqual(await fine(undefined, run('git status')), { title: 'Run this command?', text: 'git status', code: true })
  assert.equal((await fine('This can delete files or data and send something from your PC.', run('git clean -fd; git push'))).code, true)
  const long = 'echo' + ' abcdefghi'.repeat(900)
  assert.equal((await fine(undefined, run(long))).text, long, 'The PC cuts a long command. On the phone it can be read to its end')
  const endless = await stays('long', run('echo ' + 'abcdefghi '.repeat(MOST / 10)))
  assert(endless.text.length < 3000 && endless.text.endsWith(' …'))
  assert.equal((await stays('hidden', run('echo a\u200bb'))).text, 'echo a\ufffdb', 'a sign that nobody can see is made visible')
  assert.equal((await stays('hidden', run('echo a \u202etxt.exe'))).text.includes('\u202e'), false)
  assert.deepEqual((await fine('This can delete files or data.', run('npm test'))).parts, [{ name: 'What this starts', text: 'pretest: node a.js\ntest: node b.js && npm run clean\nclean: rimraf out' }])
  await stays('hidden', run('npm run odd'))
  assert.deepEqual((await fine('This can delete files or data.', run('python build.py --fast'))).parts, [{ name: 'What stands in build.py', text: 'import shutil\nshutil.rmtree("out")' }])
  assert.deepEqual((await fine(undefined, run('cd sub; python plain.py'))).parts, [{ name: 'What stands in plain.py', text: 'print("hi")' }])
  assert.equal((await fine(undefined, run('python missing.py'))).parts, undefined)
  await stays('long', run('python big.py'))
  assert.equal((await run('echo hi', { workdir: 'sub', run_in_background: true })).place, 'In the folder sub\nIt goes on in the background.')
  await stays('own', run(`Get-Content "${path.join(home, 'settings.json')}"`))
  await stays('own', run('type ' + path.join(home, 'settings.json')))
  await stays('own', run('echo hi', { workdir: path.join(root, 'app') }).then((c) => (c.why ? c : run(`type ${path.join(root, 'app', 'host.cjs')}`))))
  await fine('This can use a file with keys or passwords.', run('type .env'))
  await stays('system', run('Set-ExecutionPolicy Unrestricted'))
  await stays('sign', run('npm login'))
  await stays('away', run('copy a.txt \\\\nas\\share'))
  await stays('screen', run('$w.SendKeys("a")'))

  // ---- Scripts
  assert.deepEqual(await fine('This can use the internet.', look('run_python', { code: 'import requests\nprint(requests.get("https://example.com"))', args: ['--all'] })), { title: 'Run this script?', text: 'import requests\nprint(requests.get("https://example.com"))', code: true, place: 'With --all', note: 'This can use the internet.' })
  assert.deepEqual((await fine('This can delete files or data.', look('run_python', { file: 'build.py' }))).parts.map((p) => p.name), ['What stands in build.py'])
  await stays('unsure', look('run_python', { file: 'missing.py' }))
  await stays('long', look('run_python', { file: 'big.py' }))
  await stays('hidden', look('run_python', { code: 'exec("print(1)")' }))
  await stays('own', look('run_python', { code: `print(open(r"${path.join(home, 'options.json')}").read())` }))
  await stays('own', look('run_python', { file: 'sub/plain.py', args: ['--in', path.join(home, 'options.json')] }))

  // ---- Files
  assert.deepEqual(await fine(undefined, look('write', { file_path: 'new.txt', content: 'One\nTwo' })), { title: 'Write this file?', text: 'new.txt', parts: [{ how: 'in', name: 'New text', text: 'One\nTwo' }] })
  const over = { file_path: 'notes.txt', content: 'New text' }
  assert.equal((await fine('This replaces the file that is there now.', look('write', over, words2('write', over) + '\n' + access.REPLACES))).text, 'notes.txt')
  assert.match((await look('write', { file_path: 'notes.txt', content: '' })).note, /^This empties the file\./)
  assert.deepEqual(await fine(undefined, look('edit', { file_path: 'notes.txt', old_string: 'Old', new_string: 'New', replace_all: true })), { title: 'Change this file?', text: 'notes.txt', place: 'Everywhere in this file', parts: [{ how: 'out', name: 'Removed', text: 'Old' }, { how: 'in', name: 'Added', text: 'New' }] })
  await fine('This can reach outside this project.', look('write', { file_path: path.join('..', 'other.txt'), content: 'x' }))
  await fine('This can use a file with keys or passwords.', look('write', { file_path: '.env', content: 'x' }))
  await fine('This can start something by itself later on.', look('write', { file_path: '.git/hooks/pre-commit', content: 'x' }))
  await stays('system', look('write', { file_path: path.join(os.homedir(), '.ssh', 'config'), content: 'x' }))
  await stays('own', look('write', { file_path: path.join(root, 'app', 'host.cjs'), content: 'x' }))
  await stays('own', look('edit', { file_path: path.join(home, 'options.json'), old_string: 'a', new_string: 'b' }))
  await stays('away', look('write', { file_path: '\\\\nas\\share\\a.txt', content: 'x' }))
  await stays('hidden', look('write', { file_path: 'a\u200b.txt', content: 'x' }))
  assert.equal((await stays('long', look('write', { file_path: 'a.txt', content: 'x'.repeat(MOST + 1) }))).parts[0].text.length < 3000, true)
  // The projects that lie in the folder of the app belong to the person, but nothing beside them. And a project that holds
  // the app does not open it.
  const own = path.join(root, 'workspace', 'General'), write = (folder, file) => look('write', { file_path: file, content: 'x' }, undefined, { folder })
  await fine(undefined, write(own, 'a.txt'))
  await fine('This can reach outside this project.', write(own, path.join('..', 'Other', 'a.txt')))
  await stays('own', write(own, path.join('..', '..', 'app', 'host.cjs')))
  await stays('own', look('pwsh', { command: 'type ' + path.join('..', '..', 'app', 'host.cjs') }, undefined, { folder: own }))
  await fine(undefined, write(path.join(root, 'docs'), 'a.txt'))
  await stays('own', write(path.dirname(root), path.join(path.basename(root), 'app', 'host.cjs')))
  assert.equal((await stays('own', run(`node "${__filename}"`))).parts, undefined, 'and a file of the app is not even read')
  // Such a name opens a part of the PC, not a file, and reading it may never end.
  if (process.platform !== 'win32') { put('con.py', 'print(1)'); assert.equal((await fine(undefined, run('python con.py'))).parts, undefined) }
  // A link in the project leads somewhere else.
  try { fs.symlinkSync(home, path.join(project, 'link'), 'junction'); await stays('own', look('write', { file_path: path.join('link', 'options.json'), content: 'x' })) } catch (e) { if (e.code !== 'EPERM') throw e }

  // ---- Everything else
  await fine('This can send something from your PC.', look('git_ops', { action: 'push' }))
  await fine('This can send something from your PC.', run('curl -d @a.txt https://example.com'))
  for (const action of ['clone', 'fetch', 'pull']) await fine('This can use the internet.', look('git_ops', { action }))
  await fine(undefined, look('git_ops', { action: 'commit', message: 'Fix\u200b in ' + home }))
  await stays('hidden', look('git_ops', { action: 'checkout', ref: 'ma\u200bin' }))
  await stays('own', look('git_ops', { action: 'clone', repo: root, dest: 'copy' }))
  await fine('This can use the internet.', look('net_recon', { action: 'dns', target: 'example.com' }))
  const tool = (tool, ...args) => look('sec_cli', { action: 'run', tool, args })
  await fine('This can use the internet.', tool('nuclei', '-u', 'example.com'))
  await fine(undefined, tool('jq', '.', 'a.json'))
  await fine('This can use a file with keys or passwords.', tool('jq', '.', '.env'))
  await stays('own', tool('jq', '.', path.join(home, 'options.json')))
  await stays('away', tool('fd', 'x', '\\\\nas\\share'))
  const query = (sql, file = 'a.csv') => look('doc_analytics', { action: 'sql_query', file, sql })
  await fine(undefined, query("select a from data where b = 'c/d'"))
  await fine('This can reach outside this project.', query('select 1', 'a.csv|../b.csv'))
  await fine('This can use the internet.', query("select * from read_csv('https://example.com/a.csv')"))
  await stays('own', query(`select * from read_text('${path.join(home, 'options.json')}')`))
  await stays('own', look('glob', { pattern: home.replaceAll('\\', '/') + '/**' }))
  await fine(undefined, look('grep', { pattern: '\\\\w\\\\d ' + home, path: '.' }))
  await fine(undefined, look('research_web', { action: 'web_search', query: 'What lies in ' + home }))
  const undo = (what) => look('workspace_undo', { action: 'undo_last' }, 'Undo the last changes?\nThis goes back to how it was before: ' + what)
  await fine(undefined, undo('a.txt'))
  await fine('This can delete files or data.', undo('a.txt, b.txt (it was new, so it is removed)'))
  await fine('This can reach outside this project.', look('read', { file_path: path.join('..', 'other.txt') }))
  for (const given of GIVEN) await fine(undefined, look('read', { file_path: path.join(home, given, 'a.txt') }))
  await stays('service', look('mcp__mail__send', { to: 'a@example.com' }))
  await stays('unknown', look('something_new', { a: 1 }))
  await stays('screen', look('desktop_ide', { action: 'open' }))
  // The question and the call have to belong together, word for word.
  for (const [args, reason] of [[{ command: 'git status' }, 'Run this command?\ngit push'], [{ command: 'git push' }, 'Run this command?\ngit status'], [null, 'Run this command?\ngit status'], [{ command: 'git status' }, ''], [{ command: 'git status' }, 'Run this command?\ngit status '], [{ command: 'git status', change: 'x' }, 'Run this command?\ngit status']]) await stays('unsure', look('pwsh', args, reason))
  await stays('unsure', look('pwsh', { command: 'git status' }, undefined, { folder: '' }))
  await stays('unsure', look('write', { file_path: 5, content: 'x' }, 'Write this file?\n5'))
  console.log('PASS the phone shows a step whole and says what it can do. What it cannot show, or what protects the PC, stays there')
}

// The door, the list of actions and the questions, with an engine that asks.
async function questions() {
  const chats = new Chats(), pc = engine({ answers: chats.answers, streams: chats.streams }), problems = []
  chats.folder = project
  for (const [id, more] of Object.entries({ work: { title: 'Work' }, other: { title: 'Other' }, full: { title: 'All rights', preset: 'full-files' }, gone: { title: 'Deleted' } })) chats.add(id, more)
  let clock = Date.now(), removed = ['gone']
  const link = new Link({ patience: 3000 }), asks = new Asks({ home, problem: (e) => problems.push(e), pause: 30, patience: 1500, link: new Link({ interactions: 'answer', patience: 3000 }) })
  const list = acts({ link, asks, areas: { area: 'work', of: () => 'work', set() {} }, work: project, models: () => [], state: () => ({ model: 'auto', level: 1 }), change() {}, level() {}, removed: () => removed })
  const own = { challenge: passkey.question(), origin: ORIGIN, site: SITE }, phone = new Phone(), second = new Phone('100.64.0.88'), book = await new Book({ home, accounts }).open()
  await book.add({ name: 'My iPhone', node: 'n1', addresses: [PHONE], key: passkey.create(phone.make(own.challenge), own) })
  await book.add({ name: 'Second', node: 'n2', addresses: [second.address], key: passkey.create(second.make(own.challenge), own) })
  const door = new Door({ book, owner: () => OWNER, device: async (a) => ({ node: a === PHONE ? 'n1' : 'n2' }), acts: list, now: () => clock, problem: (e) => problems.push(e), changed: () => asks.watch(door.sessions.size > 0) })
  await door.open()
  const { say, openIt } = visitor(door)
  /** What a phone hears of a chat for as long as it shows it. */
  const follow = (p, chat) => new Promise((done, no) => {
    const got = { asks: null, lines: [], over: false }, req = http.request({ host: '127.0.0.1', port: door.port, method: 'POST', path: '/api/chat', headers: from(p), setHost: false }, (res) => {
      let text = ''
      res.on('data', (d) => { const all = (text + d).split('\n'); text = all.pop(); for (const l of all.filter(Boolean)) { const m = JSON.parse(l); got.lines.push(m); if (m.t === 'open') { got.asks = m.asks || []; done(got) } else if (m.t === 'asks') got.asks = m.items } }).on('close', () => { got.over = true; done(got) })
    })
    got.leave = () => req.destroy()
    req.on('error', (e) => got.over || no(e))
    req.end(JSON.stringify({ chat }))
  })
  /** A job that wants to do one step. Gives what came of it. */
  const job = (chat, name, args, ask = true) => { const c = chats.all.get(chat), before = c.records.length, done = chats.turn(chat, 'Go', [[[name, args, 'done', false, ask]]]); return { c, done, get how() { return c.records.slice(before).find((r) => r.event.type === 'approval/decided')?.event.data.outcome } } }
  const card = async (got, what = 'the card') => { await until(() => got.asks?.length, what); return got.asks[0] }
  const none = (got) => until(() => got.asks && !got.asks.length, 'the card to go')
  /** What the page sends along with an answer: the question, and the mark of what it has shown. */
  const to = (chat, { id, mark }) => ({ chat, id, mark })
  const yes = async (p, chat, c, change) => { const q = await say(p, 'allow', to(chat, c)); return { q, r: q.json.challenge && (await say(p, 'allow', { ...to(chat, c), passkey: p.sign(q.json.challenge, change) })) } }

  /** Holds back one kind of question to the engine until go() is called. first: what happens before it goes on. */
  const held = (it, name, first) => {
    const { call } = it, h = { came: false }, gate = new Promise((r) => (h.go = r))
    it.call = async function (...x) { if (x[0] === name && !h.came) { h.came = true; await (first ? first() : gate) } return call.apply(this, x) }
    return h
  }

  // ---- Nobody listens while no phone is signed in
  asks.at(await pc.open())
  link.at(asks.link.url)
  await wait(60)
  assert.equal(chats.rings.size, 0)
  await openIt(phone)
  await until(() => chats.rings.size === 1, 'somebody who listens')
  asks.listen()
  const early = job('work', 'pwsh', { command: 'git push' }), strange = chats.question(chats.all.get('other'), 'toString', { reason: 'x' })
  await until(() => asks.of('work').length, 'the question')
  assert.deepEqual([chats.rings.size, asks.has('other')], [1, false], 'it listens once, and only to questions that it knows')
  chats.all.get('other').answer()
  await strange
  await say(phone, 'lock')
  await until(() => chats.rings.size === 0, 'nobody who listens')
  assert.equal(asks.has('work'), false)
  early.c.answer('rejected')
  await early.done
  await openIt(phone)
  await until(() => chats.rings.size === 1, 'somebody again')

  // ---- As it should be
  const got = await follow(phone, 'work')
  let j = job('work', 'pwsh', { command: 'git push' }), a = await card(got)
  assert.match(a.mark, /^[\w-]{22}$/)
  assert.deepEqual(a, { id: a.id, k: 'step', step: 't2.1.c1.0', title: 'Run this command?', text: 'git push', code: true, note: 'This can send something from your PC.', mark: a.mark })
  assert.deepEqual((await say(phone, 'chats')).json.chats.filter((c) => c.ask).map((c) => c.id), ['work'], 'the list says who waits')
  const later = await follow(phone, 'work')
  assert.deepEqual(later.asks, [a], 'whoever opens the chat now sees it at once')
  later.leave()
  const { q, r } = await yes(phone, 'work', a)
  assert.deepEqual([q.status, Object.keys(q.json), r.status], [200, ['challenge', 'site', 'key'], 200])
  await j.done
  await none(got)
  assert.equal(j.how, 'allowed-once')
  assert.equal(got.lines.filter((m) => m.t === 'asks').length, 2, 'it comes and it goes')
  // Who sits in front of the phone hears of every answer that no phone gave.
  const told = () => got.lines.filter((m) => m.t === 'told').map(({ step, yes }) => [step, yes])
  assert.deepEqual(told(), [])
  // While the PC still looks at the step, or at the chat, the phone gets nothing that is half done.
  let look = held(asks.link, 'session/events')
  j = job('work', 'pwsh', { command: 'git status' })
  await until(() => look.came, 'the look at the step')
  const half = await follow(phone, 'work')
  assert.deepEqual([half.asks, asks.of('work'), asks.has('work')], [[], [], true])
  look.go()
  await card(half)
  half.leave()
  look = held(link, 'session/state')
  const first = follow(phone, 'work')
  await until(() => look.came, 'the look at the chat')
  j.c.answer('rejected')
  await j.done
  j = job('work', 'pwsh', { command: 'git log' })
  await until(() => asks.of('work')[0]?.text === 'git log', 'the next question')
  look.go()
  assert.deepEqual([(await first).lines[0].t, (await first).asks.map((a) => a.text)], ['open', ['git log']])
  ;(await first).leave()
  j.c.answer('rejected')
  await j.done
  await none(got)
  j = job('work', 'pwsh', { command: 'rm a' })
  a = await card(got)
  assert.equal((await say(phone, 'deny', { chat: 'work', id: a.id })).status, 200, 'a no needs no Face ID')
  await j.done
  assert.deepEqual([j.how, j.c.records.at(-1).event.data.reason.kind, told().length], ['rejected', 'completed', 2], 'only the two that the PC turned down')
  j = job('work', 'pwsh', { command: 'rm b' })
  a = await card(got)
  j.c.answer('allowed-once')
  await j.done
  await none(got)
  await until(() => told().length === 3, 'the word of the PC')
  assert.deepEqual(told().at(-1), [a.step, true])
  console.log('PASS a step is allowed once and with Face ID, or it is turned down')

  // ---- Getting a yes past the person
  const open = [job('work', 'pwsh', { command: 'npm test' }), job('other', 'pwsh', { command: 'git push' })], there = await follow(phone, 'other')
  const [one, two] = [await card(got), await card(there)], still = (why) => assert.deepEqual([chats.open.size, open[0].how === 'allowed-once', open[1].how], [2, false, undefined], why)
  const no = async (why, p, name, body, status = 403) => { const r = await say(p, name, body); assert.equal(r.status, status, why + ' got ' + r.status + ' ' + r.text); still(why); return r }
  assert.equal((await yes(phone, 'work', one, { flags: 0x19 })).r.status, 403, 'without Face ID'); still('without Face ID')
  assert.equal((await yes(phone, 'work', one, { flags: 0x1c })).r.status, 403, 'nobody there'); still('nobody there')
  const face = async (name = 'allow', body = to('work', one), p = phone) => (await say(p, name, body)).json.challenge
  await no('no answer of the phone in it', phone, 'allow', { ...to('work', one), passkey: {} })
  await no('Face ID for opening the page', phone, 'allow', { ...to('work', one), passkey: phone.sign(await face('open/begin')) })
  await no('Face ID for a step, used to open the page', phone, 'open/finish', { passkey: phone.sign(await face()) })
  await no('a question that nobody asked', phone, 'allow', { ...to('work', one), passkey: phone.sign(passkey.question()) })
  await no('the key of another phone', phone, 'allow', { ...to('work', one), passkey: phone.sign(await face(), { key: second.privateKey }) })
  await no('from a strange website', phone, 'allow', { ...to('work', one), passkey: phone.sign(await face(), { said: { origin: 'https://evil.example' } }) })
  await no('changed on the way', phone, 'allow', { ...to('work', one), passkey: phone.sign(await face(), { spoil: true }) })
  await openIt(second)
  await no('the question of the first phone, answered by the second one', second, 'allow', { ...to('work', one), passkey: second.sign(await face()) })
  await no('the answer of the first phone, sent by the second one', second, 'allow', { ...to('work', one), passkey: phone.sign(await face()) })
  const old = await face()
  clock += 121000
  await no('after two minutes', phone, 'allow', { ...to('work', one), passkey: phone.sign(old) })
  await no('not signed in', { ...phone, half: '' }, 'allow', to('work', one), 401)
  await no('not signed in', { ...phone, cookie: '' }, 'deny', { chat: 'work', id: one.id }, 401)
  await no('a step is no question of the model', phone, 'answer', { ...to('work', one), answers: [{ pick: [0] }] }, 400)
  // The page has to say what it shows. Bad reception never turns a yes into one for something else.
  for (const mark of [undefined, '', two.mark, one.mark.slice(1), [one.mark], 5]) assert.match((await no('the mark ' + mark, phone, 'allow', { chat: 'work', id: one.id, mark }, 400)).json.error, /changed just now/)
  await no('the question of another chat', phone, 'allow', to('other', one), 400)
  await no('the question of another chat', phone, 'deny', { chat: 'other', id: one.id }, 400)
  for (const id of ['', '__proto__', 'y0', 'pc1', 5, null, undefined, {}, [one.id]]) for (const name of ['allow', 'deny', 'answer']) await no(name + ' ' + JSON.stringify(id), phone, name, { chat: 'work', id, mark: one.mark }, 400)
  assert.equal(problems.length, 0)
  // Whatever the second request says, the yes is for the step that the face was shown for.
  const mixed = await say(phone, 'allow', { ...to('other', two), passkey: phone.sign(await face()) })
  assert.equal(mixed.status, 200)
  await open[0].done
  assert.deepEqual([open[0].how, open[1].how, chats.open.size], ['allowed-once', undefined, 1])
  // The same answer once more, for the next step.
  const next = job('work', 'pwsh', { command: 'git status' }), third = await card(got), used = phone.sign(await face('allow', to('work', third)))
  assert.equal((await say(phone, 'allow', { ...to('work', third), passkey: used })).status, 200)
  await next.done
  assert.equal((await say(phone, 'allow', { ...to('other', two), passkey: used })).status, 403, 'a copied answer')
  assert.equal(open[1].how, undefined)
  // Two phones, one question.
  const face1 = await face('allow', to('other', two)), face2 = await face('allow', to('other', two), second)
  const both = await Promise.all([say(phone, 'allow', { ...to('other', two), passkey: phone.sign(face1) }), say(second, 'allow', { ...to('other', two), passkey: second.sign(face2) })])
  await open[1].done
  assert.deepEqual([both.map((r) => r.status).sort(), open[1].how], [[200, 400], 'allowed-once'])
  assert.match(both.find((r) => r.status === 400).json.error, /answered already/)
  there.leave()
  console.log('PASS without Face ID, with a copied yes, a yes for something else or from another phone nothing runs')

  // ---- Steps that only the PC may allow, also when the page says something else
  const pcOnly = async (chat, see, name, args, ask, why) => {
    const j = job(chat, name, args, ask), c = await card(see)
    why += ' Only you at your PC can allow it.'
    assert.equal(c.why, why)
    const r = await say(phone, 'allow', to(chat, c))
    assert.deepEqual([r.status, r.json], [400, { error: why }])
    assert.equal((await say(phone, 'deny', { chat, id: c.id })).status, 200, 'a no is always possible')
    await j.done
    assert.equal(j.how, 'rejected')
    await none(see)
    return c
  }
  await pcOnly('work', got, 'pwsh', { command: 'Set-MpPreference -DisableRealtimeMonitoring $true' }, true, WHY.system)
  await pcOnly('work', got, 'mcp__mail__send', { to: 'a@example.com' }, true, WHY.service)
  await pcOnly('work', got, 'pwsh', { command: 'git push' }, 'Run this command?\ngit status', WHY.unsure)
  // The engine asks for itself when a step needs more rights than the chat has. The phone has its words for people.
  const itself = await pcOnly('work', got, 'pwsh', { command: 'git status' }, { reason: 'escalate sandbox to danger-full-access: It needs the drive', displayReason: { en: 'Allow this operation with danger-full-access permissions: It needs the drive', de: 'Nein' } }, WHY.unsure)
  assert.equal(itself.title, 'Allow this operation with danger-full-access permissions: It needs the drive')
  const wide = await follow(phone, 'full')
  await pcOnly('full', wide, 'pwsh', { command: 'git status' }, true, 'This chat has Full access.')
  chats.all.get('full').preset = 'my-own'
  await pcOnly('full', wide, 'pwsh', { command: 'git status' }, true, 'This chat has permission settings of its own.')
  // The question and the step belong together, and the step belongs to a project.
  const other = chats.all.get('other'), beside = await follow(phone, 'other')
  const odd = async (request) => {
    const done = chats.question(other, 'approval/request', { toolName: 'pwsh', callId: 'x1', reason: 'Run this command?\ngit status', ...request }), c = await card(beside)
    other.answer('rejected')
    await done
    await none(beside)
    return c.why
  }
  chats.write(other, 'tool/call', { callId: 'x1', name: 'pwsh', arguments: '{"command":"git status"}' })
  assert.equal(await odd({}), undefined)
  const unsure = WHY.unsure + ' Only you at your PC can allow it.'
  assert.equal(await odd({ callId: 'x2' }), unsure, 'a step that is in no record')
  assert.equal(await odd({ callId: undefined }), unsure)
  assert.equal(await odd({ toolName: 'bash' }), unsure, 'another program than in the record')
  other.cwd = 'project'
  assert.equal(await odd({}), unsure, 'a folder that is none')
  other.cwd = undefined
  // A chat that was deleted here gives no answer any more, although the engine still asks.
  const lone = chats.question(chats.all.get('gone'), 'approval/request', { toolName: 'pwsh', callId: 'x1', reason: 'x' })
  await until(() => asks.of('gone').length, 'the question of the deleted chat')
  for (const name of ['allow', 'deny', 'answer']) assert.equal((await say(phone, name, to('gone', asks.of('gone')[0]))).json.error, 'This chat is not there any more.')
  chats.all.get('gone').answer('cancelled')
  await lone
  // What changes between the look and the yes: a file, the rights of the chat, or an answer at the PC.
  const between = async (change, error, end = 'answer', status = 400) => {
    const j = job('work', 'pwsh', { command: 'python build.py' }), c = await card(got), q = await say(phone, 'allow', to('work', c))
    assert.equal(q.status, 200, q.text)
    await change(j)
    const r = await say(phone, 'allow', { ...to('work', c), passkey: phone.sign(q.json.challenge) })
    assert.deepEqual([r.status, r.json.error], [status, error])
    if (end === 'answer') { assert.equal(j.how === 'allowed-once', false); j.c.answer('rejected') }
    await j.done
    if (!got.over) await none(got)
  }
  await between(() => put('build.py', 'print("something else")\n'), 'This changed just now. Look at it again.')
  await between((j) => (j.c.preset = 'full-files'), 'This chat has Full access. Only you at your PC can allow it.')
  chats.all.get('work').preset = 'read-only'
  await between((j) => j.c.answer('rejected'), 'This was answered already.', '')
  await between(() => { removed = ['gone', 'work'] }, 'This chat is not there any more.')
  removed = ['gone']
  // The PC is faster while the yes is checked, or in the very moment in which it is sent. Then the phone does not say that it was allowed.
  const faster = () => { const c = chats.all.get('work'); c.answer('rejected'); return until(() => !asks.has('work'), 'the answer of the PC') }
  await between(() => void held(asks.link, 'session/events', faster), 'This was answered already.', '')
  await between(() => void held(asks.link, '$events/result', async () => { chats.all.get('work').answer('rejected'); await until(() => !asks.open.size, 'the answer of the PC') }), 'This was answered already.', '')
  // A yes that does not arrive leaves the question open, for the PC and for the next try.
  j = job('work', 'pwsh', { command: 'git status' })
  a = await card(got)
  held(asks.link, '$events/result', async () => {
    await none(got)
    assert.equal(asks.has('work'), false, 'nobody has to answer it now')
    assert.match((await say(phone, 'deny', to('work', a))).json.error, /answered already/)
    throw gone()
  })
  assert.equal((await yes(phone, 'work', a)).r.status, 503)
  assert.equal((await card(got, 'the same question')).id, a.id)
  assert.equal(j.how, undefined)
  assert.equal((await yes(phone, 'work', a)).r.status, 200)
  await j.done
  await none(got)
  assert.equal(asks.open.size, 0)
  // Two phones say yes. While the answer of one is on its way, the PC still looks at the step for the other one.
  j = job('work', 'pwsh', { command: 'git status' })
  a = await card(got)
  const theirs = await say(second, 'allow', to('work', a)), mine = await say(phone, 'allow', to('work', a))
  assert.deepEqual([theirs.status, mine.status], [200, 200])
  look = held(asks.link, 'session/events')
  const slow = say(second, 'allow', { ...to('work', a), passkey: second.sign(theirs.json.challenge) })
  await until(() => look.came, 'the look for the second phone')
  held(asks.link, '$events/result', async () => { look.go(); assert.match((await slow).json.error, /answered already/) })
  assert.equal((await say(phone, 'allow', { ...to('work', a), passkey: phone.sign(mine.json.challenge) })).status, 200)
  await j.done
  await none(got)
  // After a look at the changed step the yes counts.
  j = job('work', 'pwsh', { command: 'python build.py' })
  a = await card(got)
  put('build.py', 'print("new")\n')
  assert.match((await say(phone, 'allow', to('work', a))).json.error, /changed just now/)
  await until(() => got.asks[0]?.parts[0].text.includes('new'), 'the step as it is now')
  assert.match((await say(phone, 'allow', to('work', a))).json.error, /changed just now/, 'a page that shows the old step still')
  a = got.asks[0]
  assert.equal((await yes(phone, 'work', a)).r.status, 200)
  await j.done
  assert.equal(j.how, 'allowed-once')
  // Signed out at the PC while the face was looked at, and in the moment of the yes itself.
  await between(async () => { door.shut(book.phones[0].id) }, 'Open the page with Face ID again.', 'answer', 401)
  await openIt(phone)
  assert(got.over, 'the page of a phone that was signed out hears nothing more')
  const see = await follow(phone, 'work')
  j = job('work', 'pwsh', { command: 'git status' })
  a = await card(see)
  const last = await say(phone, 'allow', to('work', a))
  look = held(asks.link, 'session/events')
  const late = say(phone, 'allow', { ...to('work', a), passkey: phone.sign(last.json.challenge) })
  await until(() => look.came, 'the look right before the yes')
  door.shut(book.phones[0].id)
  look.go()
  assert.equal((await late).status, 401)
  assert.equal(j.how, undefined, 'signed out in the last moment')
  await openIt(phone)
  assert.equal((await yes(phone, 'work', a)).r.status, 200)
  await j.done
  // A look that takes too long is no look.
  const now = await follow(phone, 'work')
  asks.patience = 40
  look = held(asks.link, 'session/events')
  j = job('work', 'pwsh', { command: 'git status' })
  a = await card(now)
  assert.deepEqual(a, { id: a.id, k: 'step', title: 'Run this command?', text: 'git status', why: unsure, mark: a.mark })
  asks.patience = 1500
  look.go()
  await say(phone, 'deny', { chat: 'work', id: a.id })
  await j.done
  console.log('PASS what protects the PC is only allowed there, and a step that changed is looked at again')

  // ---- What the model wants to know
  const ask = (list, chat = 'work') => { const c = chats.all.get(chat), done = chats.turn(chat, 'Go', [[['ask_user_question', { questions: list }]]]); return { c, done, get said() { return JSON.parse(c.records.filter((r) => r.event.type === 'tool/result').at(-1).event.data.message.content[0].text) } } }
  const color = { id: 'color', question: 'Which color?', options: [{ label: 'Red (Recommended)', description: 'Like the door' }, { label: 'Blue' }] }, sizes = { id: 'sizes', question: 'Which sizes?', detail: 'For the shop', multi_select: true, options: [{ label: 'Small' }, { label: 'Large' }] }, name = { id: 'name', question: 'Which name?' }
  let m = ask([color, sizes, name])
  a = await card(now)
  assert.deepEqual(a, { id: a.id, k: 'choice', questions: [
    { text: 'Which color?', options: [{ label: 'Red', best: true, hint: 'Like the door' }, { label: 'Blue' }] }, { text: 'Which sizes?', detail: 'For the shop', many: true, options: [{ label: 'Small' }, { label: 'Large' }] }, { text: 'Which name?', options: [] },
  ], mark: a.mark })
  const answer = (answers) => say(phone, 'answer', { ...to('work', a), answers })
  for (const bad of [undefined, 'x', [], [{}, {}], [{}, {}, {}, {}], [{ pick: [2] }, {}, {}], [{ pick: [-1] }, {}, {}], [{ pick: ['0'] }, {}, {}], [{ pick: 0 }, {}, {}], [{ pick: [0, 1] }, {}, {}], [{}, { pick: [0, 0] }, {}], [{}, {}, { pick: [0] }], [{}, {}, { own: 5 }], [{}, {}, { own: 'x'.repeat(40001) }]]) { const r = await answer(bad); assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.json.error, /does not fit/) }
  assert.equal((await say(phone, 'answer', { chat: 'work', id: a.id, answers: [{}, {}, {}] })).status, 400, 'an answer without a word on what was asked')
  assert.equal((await say(phone, 'allow', to('work', a))).status, 400, 'a yes is no answer to it')
  assert.equal((await say(phone, 'deny', { chat: 'work', id: a.id })).status, 400)
  assert.equal(chats.open.size, 1)
  assert.equal((await answer([{ pick: [0] }, { pick: [0, 1], own: ' and tiny ' }, {}])).status, 200)
  await m.done
  assert.deepEqual(m.said, { answers: [{ id: 'color', selected: ['Red'] }, { id: 'sizes', selected: ['Small', 'Large'], custom: 'and tiny' }, { id: 'name', selected: [] }] })
  await none(now)
  assert.match((await answer([{}, {}, {}])).json.error, /answered already/)
  m = ask([color])
  a = await card(now)
  assert.equal((await answer([{ pick: [1], own: 'Green' }])).status, 200)
  await m.done
  assert.deepEqual(m.said, { answers: [{ id: 'color', selected: [], custom: 'Green' }] }, 'own words take the place of the one that was chosen')
  assert.deepEqual([chosen([{ label: 'A (Recommended)' }, { label: 'B' }], 0), chosen([{ label: 'A (recommended)' }, { label: 'A' }], 0), chosen([{ label: '(Recommended)' }], 0)], ['A', 'A (recommended)', '(Recommended)'])
  // A yes to the use of the screen comes in the same shape. It is none of the business of the phone.
  for (const odd of [[{ ...color, intent: 'approval' }], [{ ...color, id: 5 }], []]) {
    const done = chats.question(chats.all.get('work'), 'user-questions/request', { questions: odd })
    a = await card(now)
    assert.equal(a.why, 'Your phone cannot show this kind of question. Answer it at your PC.')
    assert.equal((await answer(odd.map(() => ({ pick: [0] })))).json.error, a.why)
    chats.all.get('work').answer({ answers: [] })
    await done
    await none(now)
  }
  console.log('PASS a question of the model is answered on the phone, word for word as at the PC')

  // ---- Questions of the window itself, and an engine that starts again
  let shut
  const program = { title: 'Start this program?', text: 'game.exe' }, pcAsks = asking.run({ chat: 'work', current: () => true }, () => asking.hold(() => new Promise((r) => (shut = r)), undefined, program))
  a = await card(now)
  assert.deepEqual(a, { id: a.id, k: 'pc', ...program })
  assert.deepEqual((await say(phone, 'chats')).json.chats.filter((c) => c.ask).map((c) => c.id), ['work'])
  assert.deepEqual([asks.of('work').length, asks.of('other')], [1, []])
  for (const name of ['allow', 'deny', 'answer']) assert.equal((await say(phone, name, { chat: 'work', id: a.id, answers: [{}] })).status, 400, 'the phone cannot answer it')
  shut(true)
  await pcAsks
  await none(now)
  // What the person does in the window by themselves is no question of a job.
  await asking.run({ current: () => true }, () => asking.hold(async () => assert.equal(asking.waiting.size, 0), undefined, program))
  j = job('work', 'pwsh', { command: 'git status' })
  a = await card(now)
  asks.pause = 300
  for (const s of pc.sockets) s.destroy()
  await until(() => now.over, 'the end of the live answer')
  await until(() => !asks.has('work'), 'the end of what cannot be answered now')
  await assert.rejects(asks.settle({ id: a.id, chat: 'work' }, 'allowed-once'), /Try again/)
  assert.equal(j.how, undefined)
  const back = await follow(phone, 'work')
  await until(() => chats.rings.size === 1, 'somebody who listens again')
  assert.equal((await card(back, 'the open question again')).id, a.id)
  assert.equal((await yes(phone, 'work', a)).r.status, 200)
  await j.done
  asks.at('')
  await until(() => chats.rings.size === 0, 'the engine is closed')
  assert.equal(asks.of('work').length, 0)
  const lines = logger.phoneLines(500), did = (what) => lines.filter((l) => l.what === what).length
  assert(did('allow') > 4 && did('deny') > 4 && did('answer') === 2, 'the log knows who said yes: ' + [did('allow'), did('deny'), did('answer')])
  assert(!/git push|build\.py|Green|Which color/.test(JSON.stringify(lines)), 'and not a word of what it was about')
  assert.deepEqual(problems, [])
  // Whoever looks at no chat hears nothing, also when the chat could not be opened.
  link.at('')
  assert.equal((await say(phone, 'chat', { chat: 'other' })).status, 503)
  await door.close()
  await until(() => !asks.watchers.size, 'nobody who looks')
  asks.close()
  link.close()
  await until(() => !pc.sockets.size, 'signing out')
  pc.close()
  console.log('PASS the questions come back after every start, and those of the window are only shown')
}
async function main() {
  words()
  await cards()
  await questions()
}
main().then(() => (process.exitCode = 0), (e) => console.error(e)).finally(() => setTimeout(() => process.exit(), 50))
