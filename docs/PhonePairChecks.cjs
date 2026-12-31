'use strict'
// Connecting a phone: the code, the number and the yes at the PC, the way through Tailscale, and the switch that ends it all.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
// A run that stops halfway has not passed.
process.exitCode = 1
const place = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-pair-')), root = path.join(__dirname, '..')
process.env.FINALCOMMAND_LOGS = path.join(place, 'logs')
process.on('exit', () => { Tailscale.end(); process.chdir(root); fs.rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
const at = (...p) => path.join(root, 'app', 'phone', ...p)
const { engine, Chats, wait, until, OWNER, HOST, ORIGIN, SITE, PHONE, PHONE6, Phone, accounts, visitor, from, Tailscale, status, device } = require('./phone/stand-in.cjs')
const { Book } = require(at('book.cjs')), { Door } = require(at('door.cjs')), { Pairing, LAST } = require(at('pair.cjs')), net = require(at('tailscale.cjs')), { desk, CHOICES, LINKS, PAGE } = require(at('desk.cjs')), { qr } = require(at('qr.cjs')), passkey = require(at('passkey.cjs')), logger = require('../app/logger.cjs')

async function pairing() {
  let clock = Date.now(), answer, hold, deaf, asked = []
  const book = await new Book({ home: path.join(place, 'home'), accounts }).open()
  const known = { [PHONE]: { node: 'n1', name: 'iPhone 17', addresses: [PHONE, PHONE6], login: OWNER.login, tagged: false } }
  const ask = async (address) => { await (hold || wait(1)); if (!known[address]) throw Error('peer not found'); return known[address] }
  const pair = new Pairing({ book, device: ask, now: () => clock, question: (name, number, signal) => new Promise((yes) => { asked.push([name, number, signal]); answer = yes; signal.addEventListener('abort', () => deaf || yes(false)) }) })
  const door = new Door({ book, owner: () => OWNER, device: ask, pairing: pair, acts: { peek: { run: () => ({ fine: true }) } }, now: () => clock })
  await door.open()
  const { knock, say, openIt } = visitor(door)
  const phone = new Phone(), other = new Phone('100.64.0.9')
  known[other.address] = { node: 'n9', name: 'iPad', addresses: [other.address], login: OWNER.login, tagged: false }
  const begin = (p, code, more) => say(p, 'pair/begin', { code }, more)
  /** The whole way up to the question at the PC. */
  const scan = async (p, code = pair.start()) => {
    const { json, status } = await begin(p, code)
    assert.equal(status, 200)
    assert.equal((await say(p, 'pair/finish', { ticket: json.ticket, passkey: p.make(json.challenge) })).status, 200)
    return { ...json, code }
  }
  const look = (p, ticket) => say(p, 'pair/wait', { ticket })

  // ---- As it should be
  assert.equal((await begin(phone, 'x'.repeat(22))).status, 403, 'the PC shows no code')
  const code = pair.start()
  assert.match(code, /^[\w-]{22}$/)
  assert.deepEqual([pair.state().step, 'code' in pair.state(), JSON.stringify(pair.state()).includes(code)], ['code', false, false], 'the code itself is only given out once')
  const first = (await begin(phone, code)).json
  assert.deepEqual([first.site, first.pc, first.number >= 10 && first.number < 100, Buffer.from(first.user, 'base64url').length], [SITE, 'pc', true, 32])
  assert.deepEqual(Object.keys(first).sort(), ['challenge', 'number', 'pc', 'site', 'ticket', 'user'], 'The phone learns nothing else')
  assert.deepEqual([pair.state().step, pair.state().name, pair.state().number], ['face', 'iPhone 17', first.number])
  // The page was loaded a second time, with the same number and a new question.
  const again = (await begin(phone, code)).json
  assert.deepEqual([again.number, again.user, again.ticket !== first.ticket, again.challenge !== first.challenge], [first.number, first.user, true, true])
  assert.equal((await say(phone, 'pair/finish', { ticket: first.ticket, passkey: phone.make(first.challenge) })).status, 403, 'the first loading does not count any more')
  assert.equal((await say(phone, 'pair/finish', { ticket: again.ticket, passkey: phone.make(again.challenge) })).status, 200)
  await until(() => asked.length === 1, 'the question at the PC')
  assert.deepEqual(asked[0].slice(0, 2), ['iPhone 17', first.number])
  assert.deepEqual((await look(phone, again.ticket)).json, { wait: true })
  assert.equal(book.phones.length, 0, 'Nothing counts before the yes at the PC')
  assert.equal((await say(phone, 'open/begin')).status, 403)
  answer(true)
  await until(() => pair.state().step === 'done', 'the new phone')
  assert.equal(book.phones.length, 1)
  phone.opened(await look(phone, again.ticket))
  assert.deepEqual((await say(phone, 'peek')).json, { fine: true }, 'The page opens at once, without a second Face ID')
  assert.equal((await look({ ...phone, cookie: '', half: '' }, again.ticket)).status, 403, 'the sign-in is handed out once')
  assert.equal((await begin(other, code)).status, 403, 'a used code')
  await openIt(phone)
  assert.equal((await say(phone, 'peek')).status, 200)
  console.log('PASS a phone is connected with the code, Face ID and a yes at the PC')

  // ---- Every other way ends with nothing
  const nothing = async (why, r) => { const { status, json } = await r; assert([400, 403].includes(status) && !json.half && !json.ticket, why + ' got ' + status) }
  let c = pair.start()
  for (let i = 0; i < 5; i++) await nothing('a wrong code', begin(other, crypto.randomBytes(16).toString('base64url')))
  await nothing('the right code after five wrong ones', begin(other, c))
  assert.equal(pair.state().step, 'late')
  c = pair.start()
  await nothing('the code before', begin(other, code))
  assert.equal((await begin(other, c)).status, 200)
  await nothing('a second device with the same code', begin(phone, c))
  for (const bad of [undefined, 5, '', {}, [c], c.slice(1)]) await nothing('no code at all', begin(other, bad))
  c = pair.start()
  clock += LAST + 1000
  await nothing('a code that is too old', begin(other, c))
  let s = await scan(other)
  await nothing('the page of another device', look(phone, s.ticket))
  await nothing('another ticket', look(other, crypto.randomBytes(32).toString('base64url')))
  await nothing('no ticket', look(other))
  await nothing('a second key for the same question', say(other, 'pair/finish', { ticket: s.ticket, passkey: other.make(s.challenge) }))
  await nothing('the code while the PC asks', begin(other, s.code))
  answer(false)
  await until(() => pair.state().step === 'no', 'the no')
  assert.deepEqual((await look(other, s.ticket)).json, { no: true, why: '' })
  s = await scan(other)
  clock += LAST + 1000
  await nothing('a question that nobody answered', look(other, s.ticket))
  answer(true)
  s = await scan(other)
  pair.stop()
  answer(true)
  await nothing('stopped at the PC', look(other, s.ticket))
  s = await scan(other)
  const late = answer
  assert.equal(asked.at(-1)[2].aborted, false)
  c = pair.start()
  assert.equal(asked.at(-1)[2].aborted, true, 'A new code takes the old question away from the screen of the PC')
  late(true)
  // The yes was given in the very moment in which the person asked for a new code.
  deaf = true
  await scan(other, c)
  const last = answer
  c = pair.start()
  last(true)
  await wait(20)
  deaf = false
  assert.equal(book.phones.length, 1, 'A yes that comes too late connects nobody')
  // Two pages of the same phone load at once, and a page that still loads while the person stops it at the PC.
  let on
  hold = new Promise((r) => (on = r))
  const both = [begin(other, c), begin(other, c)]
  await until(() => pair.one.turn === 2, 'two pages')
  on()
  assert.deepEqual((await Promise.all(both)).map((r) => r.status).sort(), [200, 403], 'Only one of two pages gets on')
  c = pair.start()
  hold = new Promise((r) => (on = r))
  const slow = begin(other, c)
  await until(() => pair.one.address, 'the page that loads')
  pair.stop()
  on()
  await nothing('stopped while the page was loading', slow)
  c = pair.start()
  hold = new Promise((r) => (on = r))
  const guessed = begin(other, c)
  await until(() => pair.one.address, 'the page that loads')
  for (let i = 0; i < 5; i++) await nothing('a wrong code', begin(other, 'x'))
  on(hold = null)
  await nothing('five wrong codes while the page was loading', guessed)
  // The passkey has to be made on this page, for this question and with Face ID.
  for (const [why, change] of Object.entries({ 'another page': { said: { origin: 'https://evil.example' } }, 'another site': { site: 'evil.example' }, 'without Face ID': { flags: 0x59 }, 'an answer to a sign-in': { said: { type: 'webauthn.get' } }, 'an older question': { said: { challenge: 'x' } } })) {
    const { json } = await begin(other, pair.start())
    await nothing(why, say(other, 'pair/finish', { ticket: json.ticket, passkey: other.make(json.challenge, change) }))
    await nothing(why + ', then the right one', say(other, 'pair/finish', { ticket: json.ticket, passkey: other.make(json.challenge) }))
  }
  const before = asked.length
  Object.assign(known, { '100.64.0.20': { ...known[PHONE], login: 'you@example.com' }, '100.64.0.21': { ...known[PHONE], tagged: true }, '100.64.0.1': { ...known[PHONE], name: 'pc' } })
  for (const [address, why] of [['100.64.0.20', /another account/], ['100.64.0.21', /another account/], ['100.64.0.1', /not on the PC itself/], ['100.64.0.22', /could not check/]]) {
    c = pair.start()
    const r = await begin(new Phone(address), c)
    await nothing(why, r)
    assert.match(r.json.error, why)
    assert.equal((await begin(other, c)).status, 200, 'A device that was sent away does not use up the code')
  }
  c = pair.start()
  for (const [why, more] of Object.entries({ 'a strange website': { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, 'another account': { 'tailscale-user-login': 'you@example.com' }, 'from the internet': { 'tailscale-funnel-request': '?1' }, 'straight to this PC': { host: '127.0.0.1:' + door.port } })) assert.equal((await begin(other, c, more)).status, 404, why)
  assert.equal(asked.length, before, 'None of these ever asks at the PC')
  assert(logger.phoneLines(200).some((l) => l.what === 'refused' && l.why === 'a wrong code'))
  assert(!fs.readFileSync(path.join(place, 'logs', 'phone.jsonl'), 'utf8').includes(c))
  console.log('PASS a wrong, old, used or copied code connects nobody, and neither does a yes that comes too late')

  // ---- The same phone again, one phone too many, and an address that moved to another device
  await openIt(phone)
  const old = { ...phone }, fresh = new Phone()
  s = await scan(fresh)
  answer(true)
  await until(() => pair.state().step === 'done', 'the same phone again')
  assert.equal(book.phones.length, 1)
  assert.equal((await say(old, 'peek')).status, 401, 'the sign-in from before')
  assert.equal((await openIt(phone)).status, 403, 'the key from before')
  fresh.opened(await look(fresh, s.ticket))
  assert.equal((await say(fresh, 'peek')).status, 200)
  known[PHONE] = { ...known[PHONE], node: 'n77' }
  assert.equal((await openIt(fresh)).status, 403, 'another device has the address now, even with the right key')
  delete known[PHONE]
  assert.equal((await openIt(fresh)).status, 403, 'nobody knows who has the address')
  known[PHONE] = { node: 'n1', name: 'iPhone 17', addresses: [PHONE, PHONE6], login: OWNER.login }
  assert.equal((await openIt(fresh)).status, 200)
  assert.equal(book.list()[0].home, false)
  const { json } = await say(fresh, 'open/begin')
  await say(fresh, 'open/finish', { home: true, passkey: fresh.sign(json.challenge) })
  assert.equal(book.list()[0].home, true, 'opened from the Home Screen')
  // Signed out at the PC in the very moment of Face ID.
  const { used } = book, two = book.phones[0], gone = await book.add({ name: 'Gone', node: 'n9', addresses: [other.address], key: passkey.create(other.make('q', { }), { challenge: 'q', origin: ORIGIN, site: SITE }) })
  const question = (await say(fresh, 'open/begin')).json.challenge
  assert.equal((await say(other, 'open/finish', { passkey: other.sign(question) })).status, 403, 'a question that another phone was asked')
  assert.equal(book.phones[0], two)
  book.used = async (p, n) => { await used.call(book, p, n); await book.drop(p.id) }
  assert.equal((await openIt(other)).status, 403)
  assert.equal(book.phones.includes(gone), false)
  delete book.used
  for (let i = 2; i < 6; i++) await book.add({ name: 'P' + i, node: 'x' + i, addresses: ['100.64.1.' + i], key: book.phones[0].key })
  s = await scan(other)
  answer(true)
  await until(() => pair.state().step === 'no', 'the sixth phone')
  assert.match((await look(other, s.ticket)).json.why, /Five phones/)
  await door.close()
  console.log('PASS a phone that is connected again loses its old key, and an address alone opens nothing')
}

async function tailscale() {
  // ---- What Tailscale says about this PC
  const { facts } = net, step = (self, more) => facts(status(self, more)).step
  assert.deepEqual(facts(status({ KeyExpiry: '2027-02-07T00:00:00Z' })), { step: 'ready', name: SITE, login: OWNER.login, addresses: ['100.64.0.1'], sealed: true, ends: '2027-02-07T00:00:00Z', phones: [{ name: 'iphone-17', online: true }] })
  assert.deepEqual(['Stopped', 'NeedsLogin', 'NeedsMachineAuth', 'Starting', 'NoState', 'SomethingNew'].map((BackendState) => step({}, { BackendState })), ['off', 'out', 'waiting', 'starting', 'starting', 'starting'])
  assert.deepEqual([step({ Tags: ['tag:server'] }), step({ DNSName: '' }), step({ DNSName: 'pc.' }), step({ DNSName: 'pc"><script>.x.net.' }), step({ UserID: 99 }), step({}, { User: { 7: { LoginName: 'mé@example.com' } } })], ['tagged', 'name', 'name', 'name', 'login', 'login'])
  for (const x of [null, undefined, {}, [], 'text', { Self: null, Peer: null, User: null }]) assert.equal(facts(x).step, 'starting')
  const entry = (more) => ({ Foreground: { abc: { TCP: { 7443: { HTTPS: true } }, Web: { [HOST]: {} }, ...more } } })
  assert.deepEqual([net.serving({}), net.serving(null), net.serving(entry()), net.serving({ TCP: { 443: {} } }), net.serving(entry({ AllowFunnel: { [HOST]: true } })), net.serving(entry({ AllowFunnel: { [HOST]: false } })), net.serving({ TCP: { 7443: {} }, AllowFunnel: { [SITE + ':443']: true } })].map((x) => [x.here, x.open]), [[false, false], [false, false], [true, false], [false, false], [true, true], [true, false], [true, false]])

  // ---- The program itself
  const real = [process.env.ProgramFiles, process.env.ProgramW6432]
  process.env.ProgramFiles = path.join(place, 'nothing here')
  delete process.env.ProgramW6432
  assert.equal((await net.look()).step, 'missing')
  const scale = new Tailscale(path.join(place, 'stand in'))
  assert.equal((await net.look()).step, 'ready')
  assert.deepEqual(await net.who(PHONE), { node: 'n1', name: 'iPhone 17', addresses: [PHONE, PHONE6], login: OWNER.login, tagged: false })
  await assert.rejects(net.who('100.64.0.9'))
  scale.set({ devices: { [PHONE]: device({ Addresses: ['100.64.0.9/32'] }), '100.64.0.9': device({ StableID: '', Addresses: ['100.64.0.9/32'] }), '100.64.0.10': device({ Tags: ['tag:server'], Addresses: ['100.64.0.10/32'] }) } })
  await assert.rejects(net.who(PHONE), /does not know/, 'an answer about somebody else')
  await assert.rejects(net.who('100.64.0.9'), /does not know/)
  assert.equal((await net.who('100.64.0.10')).tagged, true)
  assert.equal(await net.locked(), false)
  scale.set({ lock: true, devices: { [PHONE]: device() } })
  assert.equal(await net.locked(), true)
  console.log('PASS what Tailscale says about this PC and its phones is read with care')

  // ---- The way
  const said = [], way = new net.Way((s) => said.push(s))
  way.open(5555)
  await until(() => way.state === 'open', 'the way')
  assert.deepEqual(scale.asked(), ['--https=7443 http://127.0.0.1:5555'], 'Only this one place, only to this PC, and only as long as the app runs')
  assert.deepEqual(await net.served(), { here: true, open: false })
  const child = way.child
  way.close()
  await until(() => child.exitCode !== null || child.signalCode, 'the end of the way')
  assert.deepEqual([way.state, await net.served()], ['', { here: false, open: false }])
  scale.set({ https: 'short' })
  way.open(5555)
  await until(() => way.link && !way.child, 'a program that only names its website')
  assert.equal(way.state, 'https')
  scale.set({ https: true })
  way.open(5555)
  await until(() => way.state === 'https', 'the link')
  assert.equal(way.link, 'https://login.tailscale.com/f/serve?node=nABC123CNTRL')
  scale.set({ https: false })
  await until(() => way.state === 'open', 'the way after the yes')
  assert.equal(way.link, '')
  const older = way.child
  way.open(5555)
  await until(() => older.exitCode !== null || older.signalCode, 'the end of the older way')
  await until(() => way.state === 'open', 'the newer way')
  way.child.kill()
  await until(() => way.state === 'ended', 'the end of Tailscale')
  scale.set({ taken: true })
  way.open(5555)
  await until(() => way.state === 'taken', 'a place that is taken')
  scale.set({ taken: false, funnel: 'now' })
  way.open(5555)
  await until(() => way.state === 'public', 'a public page')
  assert.equal(way.child, null, 'It is closed at once')
  scale.set({ funnel: false })
  assert.deepEqual(said.filter(Boolean), ['starting', 'open', 'starting', 'https', 'starting', 'https', 'open', 'starting', 'open', 'ended', 'starting', 'taken', 'starting', 'public'])
  console.log('PASS the way to the door is private, ends with the app and closes at once when it would be public')
  ;[process.env.ProgramFiles, process.env.ProgramW6432] = real
  return scale
}

async function settings(scale) {
  process.env.ProgramFiles = scale.place
  delete process.env.ProgramW6432
  const options = Object.fromEntries(CHOICES.map((k) => [k, { phone: false, phoneHost: '', phoneGuard: false }[k]])), went = [], asked = [], problems = [], stays = [], opened = [], ends = []
  let saved = 0, yes = true, reached = true, busy = false, looks = 0
  // Every way that the app opens, how often it looked before that, and what the settings say in the moment in which one ends.
  class Way extends net.Way {
    open(port) { opened.push({ at: Date.now(), looks }); super.open(port) }
    over(...x) { super.over(...x); if (x[0] === 'ended') { looks = 0; ends.push(it.calls.phonePairStop().cert) } }
  }
  const look = () => { looks++; return net.look() }
  const served = async () => { if (!busy) return net.served(); busy = false; throw Error('Tailscale gave no answer.') }
  const own = () => desk({
    options, pace: 100, home: path.join(place, 'home2'), work: place, areas: { area: 'chat', of: () => 'chat', set() {} }, save: () => saved++, models: () => [], state: () => ({}), change: async () => {}, level() {}, removed: () => [],
    outside: (url) => went.push(url), problem: (e) => problems.push(e), confirm: async (...x) => { asked.push(x); return yes }, net: { ...net, reach: async () => reached, look, served, Way },
    stay: { state: () => ({ open: true }), set: (p) => { if (p.stayStart) throw Error('Windows did not take this.'); stays.push(...Object.keys(p).filter((k) => /^stay/.test(k))) } }, Book: class extends Book { constructor(x) { super({ ...x, accounts }) } },
  })
  let it = own()
  const { calls } = it, to = async (test, what) => { for (const end = Date.now() + 30000; Date.now() < end; await wait(40)) { const s = await calls.phone(); if (test(s)) return s } throw Error('Waited in vain: ' + what + ' ' + JSON.stringify(await calls.phone())) }
  const ways = () => scale.asked().length, start = ways()
  /** Something changed at Tailscale. Nobody has to wait for the next look at it here. */
  const change = async (more) => { scale.set(more); await calls.phoneSet({}) }
  // Off: it says how things stand, and starts nothing.
  await it.sync()
  let s = await calls.phone()
  assert.deepEqual([s.on, s.pc, s.name, s.way, s.named, s.phones], [false, 'ready', SITE, '', false, []])
  assert.equal(it.reach(), false)
  assert.throws(() => calls.phonePair(), /Wait until/)
  // On, but the person has not agreed to the name yet. It would stand in a public list.
  s = await calls.phoneSet({ phone: true })
  assert.deepEqual([s.on, s.named, s.way], [true, false, ''])
  s = await calls.phoneSet({ phoneHost: 'another.example-net.ts.net' })
  assert.deepEqual([options.phoneHost, s.way, ways() - start], ['', '', 0], 'Only the name that is shown can be agreed to')
  await calls.phoneSet({ phoneHost: SITE })
  s = await to((x) => x.cert === 'ready', 'the page')
  assert.deepEqual([s.way, s.named, s.trouble, ways() - start], ['open', true, '', 1])
  assert.equal(saved, 3)
  assert.deepEqual([it.reach(), it.used()], [false, false], 'The page is open, but no phone is connected')
  // The switches that keep the PC within reach go on to stay.cjs, and a no of Windows is told.
  assert.deepEqual((await calls.phoneSet({ stayAwake: true })).stay, { open: true })
  await assert.rejects(calls.phoneSet({ stayStart: true }), /did not take this/)
  assert.deepEqual([stays, saved], [['stayAwake'], 4])
  const { rows, pair } = calls.phonePair()
  assert.deepEqual([rows.length, pair.step, Object.keys(pair).includes('code')], [37, 'code', false])
  assert.equal(calls.phonePairStop().pair, null)
  // Tailscale goes away and comes back, and so does the page. A way that Tailscale does not know any more is opened anew,
  // here three times. The pause before each try is twice as long as the one before.
  scale.set({ forgets: ways() + 3 })
  Tailscale.end()
  await to((x) => opened.length > 4 && x.cert === 'ready', 'the page after a break')
  assert.deepEqual([opened.length, ways() - start], [5, 5], 'One new way for each that ended')
  assert.deepEqual(ends, ['', '', '', ''], 'Nothing is ready while there is no way')
  assert(opened[4].at - opened[3].at > 300, 'The app does not rush: ' + opened.map((x) => x.at - opened[0].at))
  // Once Tailscale is too busy to say whether the way stands. The next look asks again, and the way stays.
  busy = true
  Tailscale.end()
  await to((x) => opened.length > 5 && x.cert === 'ready', 'the page after an answer that did not come')
  assert.deepEqual([opened.length, problems.splice(0).map((e) => e.message)], [6, ['Tailscale gave no answer.']])
  assert(opened[5].looks < 2, 'The way before stood, so the first look opened this one')
  // Another account, or another name: the page closes until the person agrees again.
  await change({ status: status({ DNSName: 'laptop.example-net.ts.net.' }) })
  s = await to((x) => x.name.startsWith('laptop'), 'the new name')
  assert.deepEqual([s.way, s.named, s.cert], ['', false, ''])
  await change({ status: status() })
  await to((x) => x.cert === 'ready', 'the old name again')
  const kept = ways()
  await change({ status: status({}, { User: { 7: { LoginName: 'new@example.com' } } }) })
  await to((x) => x.login === 'new@example.com' && x.cert === 'ready', 'the page of the other account')
  assert.equal(ways(), kept + 1, 'Another account closes the way of the one before, and everything that was open')
  await change({ status: status({}, { BackendState: 'Stopped' }) })
  assert.equal((await to((x) => x.pc === 'off', 'Tailscale is off')).way, '')
  await change({ status: status({}, { Peer: {} }) })
  s = await to((x) => x.cert === 'ready', 'the page again')
  assert.equal(s.store.length, 33, 'the way to the App Store while no iPhone is in the network')
  // Somebody opens this place to the internet. The page closes and says so.
  await calls.phoneSet({ phone: false })
  scale.set({ status: status(), funnel: 'now' })
  await calls.phoneSet({ phone: true })
  s = await to((x) => x.trouble, 'the warning')
  assert.match(s.trouble, /whole internet/)
  const now = ways()
  await wait(250)
  await change({})
  assert.equal(ways(), now, 'and it is not tried again by itself')
  // The same when Tailscale does not say it at once, but only when it is asked.
  await calls.phoneSet({ phone: false })
  scale.set({ funnel: true })
  await calls.phoneSet({ phone: true })
  s = await to((x) => x.trouble, 'the second warning')
  assert.deepEqual([s.way, s.cert], ['public', ''])
  scale.set({ funnel: false })
  await calls.phoneSet({ phone: false })
  s = await calls.phoneSet({ phone: true })
  s = await to((x) => x.cert === 'ready', 'the page after the warning')
  assert.equal(s.trouble, '')
  // Only these pages of the web can be opened from there.
  for (const what of ['get', 'constructor', 'https://evil.example', '__proto__', 'yes']) calls.phoneOpen(what)
  assert.deepEqual(went, [LINKS.get])
  assert(Object.values(LINKS).every((x) => /^https:\/\/(?:tailscale\.com|login\.tailscale\.com|support\.apple\.com|apps\.apple\.com)\//.test(x)))
  // Signing out a phone asks first, and the switch closes everything.
  const book = await new Book({ home: path.join(place, 'home2'), accounts }).open(), phone = new Phone(), made = { challenge: passkey.question(), origin: ORIGIN, site: SITE }
  await book.add({ name: 'iPhone 17', node: 'n1', addresses: [PHONE], key: passkey.create(phone.make(made.challenge), made) })
  await it.close()
  // The app starts again, and Tailscale is not there yet. Whether a phone is connected is known all the same.
  scale.set({ status: status({}, { BackendState: 'Stopped' }) })
  it = own()
  Object.assign(calls, it.calls)
  assert.equal(it.reach(), true, 'Nobody has looked into the list yet, so a phone may come')
  await it.sync()
  assert.deepEqual([it.reach(), it.used(), (await calls.phone()).pc], [true, false, 'off'])
  options.phone = false
  assert.equal(it.reach(), false, 'The page is switched off')
  options.phone = true
  scale.set({ status: status() })
  // As long as a phone is signed in, the app hears the questions of its jobs, also when the engine starts again.
  const chats = new Chats(), pc = engine({ answers: chats.answers, streams: chats.streams }), url = await pc.open()
  it.engine(url)
  s = await to((x) => x.cert === 'ready', 'the page of the app that started again')
  assert.equal(s.phones[0].name, 'iPhone 17')
  assert.equal(chats.rings.size, 0)
  const { openIt } = visitor({ port: +scale.asked().at(-1).split(':').at(-1) })
  assert.equal((await openIt(phone)).status, 200)
  assert.equal(it.used(), true, 'The page is open on the phone')
  await until(() => chats.rings.size === 1, 'somebody who hears the questions')
  it.engine('')
  await until(() => !chats.rings.size, 'the end of the engine')
  it.engine(url)
  await until(() => chats.rings.size === 1, 'somebody who hears the questions again')
  yes = false
  assert.equal((await calls.phoneDrop(s.phones[0].id)).phones.length, 1)
  yes = true
  assert.equal((await calls.phoneDrop(s.phones[0].id)).phones.length, 0)
  assert.match(asked.at(-1)[0], /Sign out “iPhone 17”/)
  await until(() => !chats.rings.size, 'nobody who hears the questions after that')
  assert.deepEqual([it.reach(), it.used()], [false, false])
  const door = /127\.0\.0\.1:\d+$/.exec(scale.asked().at(-1))[0]
  await fetch('http://' + door)
  await calls.phoneSet({ phone: false })
  await assert.rejects(fetch('http://' + door), 'Nobody listens there any more')
  await until(async () => !(await net.served()).here, 'the end of the way')
  assert.deepEqual([(await calls.phone()).way, options.phoneHost], ['', SITE])
  assert.deepEqual(problems, [])
  await it.close()
  pc.close()
  // No phone is left, and Tailscale is away. The app knows after its first look that nobody can come.
  options.phone = true
  scale.set({ status: status({}, { BackendState: 'Stopped' }) })
  it = own()
  await it.sync()
  assert.equal(it.reach(), false)
  await it.close()
  console.log('PASS the switch opens the page only under a name the person agreed to, and closes everything again')
}

function pages() {
  // ---- The code for the camera. These three were drawn by another program as well, and are the same dot for dot.
  const print = (text) => crypto.createHash('sha256').update(qr(text).join('\n')).digest('hex').slice(0, 16)
  assert.deepEqual(['https://pc.example-net.ts.net:7443/#pair=AAAAAAAAAAAAAAAAAAAAAA', 'HELLO WORLD', LINKS.ios].map(print), KNOWN)
  assert.throws(() => qr('x'.repeat(332)), /long/)
  // ---- The parts of the page
  const read = (f) => fs.readFileSync(at('page', f), 'utf8')
  for (const [file] of Object.values(PAGE)) assert(fs.statSync(at('page', file)).size > 100, file)
  assert.deepEqual(fs.readdirSync(at('page')).sort(), Object.values(PAGE).map(([f]) => f).sort(), 'Nothing lies there that cannot be opened')
  // The door forbids all of this, so a page that needs it would not work.
  assert(!/<script(?![^>]*\bsrc=)|\son\w+=|\sstyle=|https?:/i.test(read('index.html')))
  const scripts = fs.readdirSync(at('page')).filter((f) => f.endsWith('.js')).map(read).join('\n')
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function|srcdoc|indexedDB|document\.cookie/.test(scripts), 'Text is only shown as text')
  // The phone remembers two choices, its half of the sign-in, and which new page it has tried to load. No words of a chat.
  assert.deepEqual([...new Set([...scripts.matchAll(/(?:kept\.set|Storage\.setItem)\((?:'(\w+)')?/g)].map((m) => m[1] || 'kept'))].sort(), ['area', 'half', 'kept', 'mode', 'tried'])
  assert(!/https?:|@import|url\(/.test(read('page.css')))
  const manifest = JSON.parse(read('app.webmanifest'))
  assert.deepEqual([manifest.start_url, manifest.scope, manifest.display], ['/', '/', 'standalone'])
  // ---- The settings page can call what is there, and nothing else.
  const app = (f) => fs.readFileSync(path.join(root, 'app', f), 'utf8'), made = Object.keys(desk({ options: {} }).calls)
  for (const name of made) assert.match(app('bar-preload.cjs'), new RegExp(`^  '${name}',$`, 'm'), name)
  for (const [, name] of app('phone.js').matchAll(/api\.(phone\w*)/g)) assert(made.includes(name), name)
  const start = require('../app/start-options.cjs')()
  assert.deepEqual(CHOICES.map((k) => start[k]), [false, '', false], 'Off until the person wants it')
  for (const file of ['phone.js', 'phone.css']) assert(app('bar.html').includes(file))
  console.log('PASS the parts of the page and of the settings fit together')
}
const KNOWN = ['ff8f444986e27897', '2d21897bf5a7ac60', '7ac555feebc5f9fd']
/** The page in the settings, in a stand-in for the window of the app. */
async function steps() {
  const parts = {}, window = {}, $ = (id) => (parts[id] ??= { innerHTML: '', isConnected: true, open: true, children: [{}, {}, {}], contains: () => false, querySelector: () => null })
  const state = (pair, more) => ({ on: true, pc: 'ready', login: 'me@example.com', name: SITE, place: 7443, named: true, way: 'open', cert: 'ready', near: [], phones: [], log: [], pair, ...more })
  let now = state(null)
  const api = { phone: async () => now, phonePair: async () => ({ ...(now = state({ step: 'code', until: Date.now() + 120000 })), rows: qr(ORIGIN + '/#pair=' + 'A'.repeat(22)) }) }
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'app', 'phone.js'), 'utf8'), { window, $, api, document: {}, esc: String, err: String, modal() {}, btn() {}, hide() {}, toast: assert.fail, setInterval() {}, clearInterval() {} })
  const open = async (pair, more) => { now = state(pair, more); await window.showPhone() }, current = () => /<li class="now".*?<b>(.*?)<\/b>(.*?)<\/li>/s.exec($('phSteps').innerHTML).slice(1)
  await open(null)
  assert.equal(current()[0], 'Tailscale on your iPhone')
  // Tailscale may hear of the iPhone late. Whoever asks for the code sees it all the same, and also why it was of no use.
  $('phone').onclick({ target: { closest: () => ({ dataset: { do: 'pair' } }) }, preventDefault() {} })
  await wait(20)
  assert.equal(current()[0], 'Connect your iPhone')
  assert.match(current()[1], /Point the camera.*Code that connects your iPhone.*>Stop</s)
  await open({ step: 'late' })
  assert.match(current()[1], /not valid any more/)
  await open({ step: 'done' }, { phones: [{ id: 'a', name: 'iPhone', seen: 1 }] })
  assert.equal(current()[0], 'Tailscale on your iPhone')
  console.log('PASS the settings show the code even before Tailscale has named the iPhone')
}
pages()
pairing().then(tailscale).then(settings).then(steps).then(() => (process.exitCode = 0), (e) => console.error(e)).finally(() => setTimeout(() => process.exit(), 50))
