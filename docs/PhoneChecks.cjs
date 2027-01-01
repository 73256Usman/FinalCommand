'use strict'
// The door for the phone: who gets in, what a phone may do, and every way of breaking in that must fail.
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
// A run that stops halfway has not passed.
process.exitCode = 1
const place = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-phone-'))
process.env.FINALCOMMAND_LOGS = path.join(place, 'logs')
process.on('exit', () => fs.rmSync(place, { recursive: true, force: true }))
const at = (...p) => path.join(__dirname, '..', 'app', 'phone', ...p)
const guard = require(at('guard.cjs')), passkey = require(at('passkey.cjs')), logger = require('../app/logger.cjs')
const { Book } = require(at('book.cjs')), { Door, IDLE, DAY } = require(at('door.cjs')), { Link } = require(at('link.cjs')), { Story, names } = require(at('story.cjs'))
const acts = require(at('acts.cjs'))
const { engine, wait, until, OWNER, HOST, ORIGIN, SITE, PHONE, PHONE6, COOKIE, Phone, accounts, visitor, from } = require('./phone/stand-in.cjs')
async function main() {
  // ---- Who may knock
  assert(['100.64.0.1', '100.127.255.254', PHONE6, 'fd7a:115c:a1e0:ab12:4843:cd96:6258:b240'].every(guard.inside))
  assert(!['', undefined, '100.63.0.1', '100.128.0.1', '100.64.0.256', '10.0.0.1', '127.0.0.1', 'fd7a:115c:a1e1::1', '::1', '100.64.0.1, 100.64.0.2', ' 100.64.0.1', 'fd7a:115c:a1e0::1%eth0', 'fd7a:115c:a1e0:zz::1'].some(guard.inside))
  const plain = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'tailscale-user-login': OWNER.login, 'x-forwarded-for': PHONE }, rawHeaders: [] }
  assert.equal(guard.stranger(plain, OWNER), '')
  assert.equal(guard.stranger({ ...plain, socket: { remoteAddress: '192.168.1.20' } }, OWNER), 'not from this PC')
  assert.equal(guard.stranger(plain, { ...OWNER, login: '' }), 'closed')
  console.log('PASS only addresses of the private network count as such')

  // ---- The passkey
  const phone = new Phone(), q = passkey.question(), own = { challenge: q, origin: ORIGIN, site: SITE }
  const kept = passkey.create(phone.make(q), own)
  assert.equal(kept.id, passkey.b64(phone.id))
  const curve = (() => { const { x } = phone.publicKey.export({ format: 'jwk' }); return { '-3': Buffer.from(x, 'base64url') } })()
  for (const [why, make] of Object.entries({
    'another question': phone.make(passkey.question()), 'another page': phone.make(q, { said: { origin: 'https://evil.example' } }), 'the same name on another port': phone.make(q, { said: { origin: 'https://' + SITE } }),
    'inside a frame': phone.make(q, { said: { crossOrigin: true } }), 'another site': phone.make(q, { site: 'evil.example' }), 'no Face ID': phone.make(q, { flags: 0x59 }), 'nobody there': phone.make(q, { flags: 0x5c }),
    'no key in it': phone.make(q, { flags: 0x1d }), 'another kind of key': phone.make(q, { key: { 3: -257 } }), 'a point that is not on the curve': phone.make(q, { key: curve }),
    'something behind the key': phone.make(q, { tail: Buffer.from([1]) }), 'another id': { ...phone.make(q), id: passkey.b64(crypto.randomBytes(20)) }, 'an answer to a sign-in': phone.make(q, { said: { type: 'webauthn.get' } }),
    'cut off': (() => { const m = phone.make(q); m.response.attestationObject = m.response.attestationObject.slice(0, 200); return m })(), nothing: {}, 'not text': { response: { clientDataJSON: 5 } },
  })) assert.throws(() => passkey.create(make, own), /passkey did not fit/, why)
  assert.equal(passkey.check(phone.sign(q), kept, own), 0)
  const other = new Phone()
  for (const [why, answer] of Object.entries({
    'an older question': phone.sign(passkey.question()), 'another page': phone.sign(q, { said: { origin: 'https://evil.example' } }), 'inside a frame': phone.sign(q, { said: { crossOrigin: true } }), 'a frame of another page': phone.sign(q, { said: { topOrigin: 'https://evil.example' } }),
    'another site': phone.sign(q, { site: 'example-net.ts.net' }), 'no Face ID': phone.sign(q, { flags: 0x19 }), 'nobody there': phone.sign(q, { flags: 0x1c }), 'the key of another phone': phone.sign(q, { key: other.privateKey }),
    'another phone': other.sign(q), 'the name of another passkey': phone.sign(q, { id: other.id }), 'changed afterwards': phone.sign(q, { spoil: true }), 'an answer to something else': phone.sign(q, { type: 'webauthn.create' }), nothing: {}, 'no signature': { ...phone.sign(q), response: { ...phone.sign(q).response, signature: '' } },
  })) assert.throws(() => passkey.check(answer, kept, own), /passkey did not fit/, why)
  assert.equal(passkey.check(phone.sign(q, { count: 5 }), { ...kept, counter: 4 }, own), 5)
  for (const count of [5, 4, 0]) assert.throws(() => passkey.check(phone.sign(q, { count }), { ...kept, counter: 5 }, own), /used before/)
  for (const bytes of ['9f01ff', '5f4101ff', 'bf0102ff', '1b0000000000000001', 'a201020103', 'fb3ff0000000000000', '818181818181818101', '5901', 'c001']) assert.throws(() => passkey.cbor(Buffer.from(bytes, 'hex')), /passkey did not fit/, bytes)
  console.log('PASS a passkey counts only for this phone, this page, this question and with Face ID')

  // ---- The list of phones
  const home = path.join(place, 'home'), book = await new Book({ home, accounts }).open()
  const mine = await book.add({ name: '  My   iPhone ', node: 'n1', addresses: [PHONE, PHONE6], key: kept })
  assert.deepEqual(Object.keys(book.list()[0]), ['id', 'name', 'added', 'seen', 'home'])
  assert.equal(book.list()[0].name, 'My iPhone')
  assert.equal(book.at(PHONE6), mine)
  const again = await new Book({ home, accounts }).open()
  assert.equal(again.at(PHONE).key.id, kept.id)
  const file = again.file, good = fs.readFileSync(file)
  fs.writeFileSync(file, JSON.stringify({ v: 1, phones: [{ id: 'x', name: 'Thief', addresses: ['100.99.99.99'], key: kept }] }))
  const forged = await new Book({ home, accounts }).open()
  assert.equal(forged.phones.length, 0)
  assert.equal(forged.lost, true)
  fs.writeFileSync(file, good)
  accounts.temporary = true
  await assert.rejects(new Book({ home, accounts }).open(), /cannot protect/)
  accounts.temporary = false
  for (let i = 2; i < 6; i++) await again.add({ name: 'P' + i, node: 'n' + i, addresses: ['100.64.0.' + i], key: kept })
  await assert.rejects(again.add({ name: 'P6', node: 'n6', addresses: ['100.64.0.6'], key: kept }), /Five phones/)
  await again.add({ name: 'New name', node: 'n1', addresses: [PHONE], key: kept })
  assert.equal(again.phones.length, 5)
  assert.equal(again.phones.filter((p) => p.node === 'n1').length, 1)
  fs.writeFileSync(file, good)
  console.log('PASS the list of phones is sealed, a list written by hand lets nobody in')

  // ---- The door. This is how the private network brings a request to it.
  let clock = Date.now(), who = OWNER, ran = []
  const list = {
    touch: { use: true, run: () => ({}) },
    peek: { run: () => ({ fine: true }) },
    slow: { run: async () => { await wait(60); return { late: true } } },
    fails: { run: () => { throw Error('C:\\Users\\someone\\secret.txt is missing') } },
    told: { note: 'message', run: () => ({}) },
    photos: { size: 1024 * 1024, run: ({ text }) => ({ took: text.length }) },
    watch: { use: true, live: true, run: (body, { send, over }) => { ran.push('watch'); send({ t: 'hello' }); if (body.end) over(); if (body.lost) setTimeout(over, body.lost, acts.wrong('Gone', { lost: true })); if (body.lost === 0) over(acts.wrong('Gone', { lost: true })); if (body.bad) throw acts.wrong('This chat is not there any more.'); const t = setInterval(() => send({ t: 'tick' }), 5); return () => { clearInterval(t); ran.push('left') } } },
  }
  const files = new Map([['/', { type: 'text/html; charset=utf-8', body: Buffer.from('<!doctype html>') }]])
  // What the private network says about an address: which device has it.
  const devices = { [PHONE]: 'n1', [PHONE6]: 'n1', '100.64.0.88': 'n2' }, device = async (address) => { if (!devices[address]) throw Error('unknown device'); return { node: devices[address] } }
  const door = new Door({ book, owner: () => who, device, acts: list, files, version: 'page1', now: () => clock })
  await door.open()
  const { knock, say, openIt } = visitor(door)
  assert.equal((await say(phone, 'peek')).status, 401)
  const first = await openIt(phone)
  assert.equal(first.status, 200)
  assert.match(phone.flags, /; Path=\/; Secure; HttpOnly; SameSite=Strict$/)
  assert.deepEqual((await say(phone, 'peek')).json, { fine: true })
  // The same phone can come over its other address in the next moment.
  assert.equal((await say({ ...phone, address: PHONE6 }, 'peek')).status, 200)
  const now = await say(phone, 'state')
  assert.deepEqual(now.json, { paired: true, open: true, idle: IDLE })
  assert.equal(now.headers['x-finalcommand-page'], 'page1', 'the page sees whether the PC has a newer one')
  console.log('PASS the paired phone gets in with Face ID')

  const safe = (await knock('/', from(phone, { origin: undefined }), undefined, 'GET')).headers
  assert.match(safe['content-security-policy'], /^default-src 'none'; script-src 'self';.*frame-ancestors 'none'/)
  for (const [k, v] of Object.entries({ 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin' })) assert.equal(safe[k], v)
  assert(!Object.keys(safe).some((k) => k.startsWith('access-control')))

  // ---- Breaking in. Every one of these has a signed-in phone's own cookie and key, and still gets nothing.
  const closed = async (why, headers, name = 'peek', body, method) => { const r = await knock(name, headers, body, method); assert.equal(r.status, 404, why + ' got ' + r.status); assert.deepEqual(r.json, { error: 'Nothing is here.' }, why) }
  await closed('from the internet, by mistake public', from(phone, { 'tailscale-funnel-request': '?1' }))
  await closed('from the internet, with another spelling', from(phone, { Tailscale_Funnel_Request: '?1' }))
  await closed('no name of an account', from(phone, { 'tailscale-user-login': undefined }))
  await closed('another account', from(phone, { 'tailscale-user-login': 'you@example.com' }))
  await closed('almost the same account', from(phone, { 'tailscale-user-login': 'ME@example.com' }))
  await closed('two accounts', [...Object.entries(from(phone)).flat(), 'tailscale-user-login', 'you@example.com'])
  await closed('an account in another spelling', [...Object.entries(from(phone)).flat(), 'Tailscale_User_Login', OWNER.login])
  await closed('from outside the network', from(phone, { 'x-forwarded-for': '203.0.113.5' }))
  await closed('from the home network', from(phone, { 'x-forwarded-for': '192.168.1.20' }))
  await closed('over two stations', from(phone, { 'x-forwarded-for': PHONE + ', 100.64.0.9' }))
  await closed('two addresses', [...Object.entries(from(phone)).flat(), 'x-forwarded-for', '100.64.0.9'])
  await closed('no address', from(phone, { 'x-forwarded-for': undefined }))
  await closed('straight to this PC', from(phone, { host: '127.0.0.1:' + door.port }))
  await closed('a website that points its name to this PC', from(phone, { host: 'evil.example:' + door.port, 'x-forwarded-host': 'evil.example' }))
  await closed('another name on the way', from(phone, { 'x-forwarded-host': 'nas.example-net.ts.net' }))
  await closed('the right name on another port', from(phone, { host: OWNER.name, 'x-forwarded-host': OWNER.name }))
  await closed('not sealed on the way', from(phone, { 'x-forwarded-proto': 'http' }))
  console.log('PASS nobody gets in from outside the network, with another account or while the page is public by mistake')
  await closed('a strange website', from(phone, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }))
  await closed('another PC of the same network', from(phone, { origin: 'https://nas.example-net.ts.net', 'sec-fetch-site': 'same-site' }))
  await closed('another page of this PC', from(phone, { origin: 'https://' + OWNER.name, 'sec-fetch-site': 'same-site' }))
  await closed('a page that hides where it is', from(phone, { origin: 'null' }))
  await closed('a neighbour that says it is this page', from(phone, { 'sec-fetch-site': 'same-site' }))
  await closed('no page at all', from(phone, { origin: undefined }))
  await closed('a form of another website', from(phone, { 'content-type': 'text/plain' }))
  await closed('without the sign of the page', from(phone, { 'x-finalcommand': undefined }))
  await closed('a plain link', from(phone), 'peek', undefined, 'GET')
  await closed('a question for leave', from(phone), 'peek', undefined, 'OPTIONS')
  await closed('something behind a question mark', from(phone), '/api/peek?as=owner')
  console.log('PASS other websites and other pages of the same network get nothing')
  for (const name of ['terminal', 'full', 'settings', 'constructor', '__proto__', 'toString', 'own', 'pair', '../peek', 'peek/', 'PEEK', '%70eek', 'session/list', 'remote.mux']) {
    const r = await say(phone, name)
    assert([404, 401].includes(r.status) && !r.json?.fine, name + ' got ' + r.status)
  }
  for (const name of ['/app.js', '/index.html', '/../host.cjs', '/%2e%2e/host.cjs', '//evil.example/', '/?token=x', '/connect']) assert.equal((await knock(name, from(phone), undefined, 'GET')).status, 404, name)
  const upgrade = await new Promise((done) => { const r = http.request({ host: '127.0.0.1', port: door.port, path: '/api/remote.mux', headers: { ...from(phone), connection: 'Upgrade', upgrade: 'websocket' } }, () => done('answered')); r.on('upgrade', () => done('open')); r.on('error', () => done('shut')); r.end(); setTimeout(() => done('left waiting'), 2000).unref() })
  assert.equal(upgrade, 'shut')
  console.log('PASS what is not on the list does not exist, not even a terminal')

  // ---- The sign-in itself
  const thief = (more) => say({ ...phone, ...more }, 'peek')
  assert.equal((await thief({ half: '' })).status, 401, 'only the cookie')
  assert.equal((await thief({ cookie: '' })).status, 401, 'only the half of the page')
  assert.equal((await thief({ half: passkey.question() })).status, 401, 'a guessed half')
  assert.equal((await thief({ cookie: passkey.question() })).status, 401, 'a guessed cookie')
  assert.equal((await thief({ address: '100.64.0.77' })).status, 401, 'another device with the same account and a stolen sign-in')
  assert.equal((await say(phone, 'peek', '{}', { cookie: `${COOKIE}=${phone.cookie}; ${COOKIE}=${phone.cookie}` })).status, 401, 'two cookies')
  const stranger = new Phone('100.64.0.77')
  assert.deepEqual((await say(stranger, 'state')).json, { paired: false, open: false, idle: IDLE })
  assert.equal((await say(stranger, 'open/begin')).status, 403)
  // A second phone of the same person has its own sign-in and its own questions.
  const second = new Phone('100.64.0.88'), two = await book.add({ name: 'Second', node: 'n2', addresses: [second.address], key: passkey.create(second.make(q), own) })
  assert.equal((await openIt(second)).status, 200)
  assert.equal((await say({ ...second, cookie: phone.cookie, half: phone.half }, 'peek')).status, 401, 'the sign-in of the first phone on the second one')
  await openIt(phone)
  assert.equal((await say(second, 'open/finish', { passkey: second.sign((await say(phone, 'open/begin')).json.challenge) })).status, 403, 'the question of the first phone')
  await book.drop(two.id)
  // An answer for one purpose does not count for another.
  const asked = door.ask(mine.id, 'open')
  assert.throws(() => door.taken(phone.sign(asked), mine.id, 'something else'), /too long/)
  const { challenge } = (await say(phone, 'open/begin')).json
  // A program on this PC can make up the account and the address of the phone. It cannot make up Face ID.
  assert.equal((await say({ address: PHONE }, 'open/finish', { passkey: stranger.sign(challenge) })).status, 403)
  assert.equal((await say({ address: PHONE }, 'open/finish', { passkey: phone.sign(challenge) })).status, 403, 'a question that was used up')
  assert.equal((await say({ address: PHONE }, 'open/finish', { passkey: phone.sign(first.challenge) })).status, 403, 'a copied answer')
  assert.equal((await say({ address: PHONE }, 'open/finish', { passkey: phone.sign(passkey.question()) })).status, 403, 'a question nobody asked')
  for (const change of [{ flags: 0x19 }, { said: { origin: 'https://evil.example' } }, { site: 'evil.example' }, { key: stranger.privateKey }, { spoil: true }]) assert.equal((await openIt(Object.assign(new Phone(), phone, { cookie: '', half: '' }), change)).status, 403, JSON.stringify(change).slice(0, 80))
  for (const body of [{}, { passkey: null }, { passkey: 'x' }, { passkey: { response: { clientDataJSON: 'e30' } } }]) assert.equal((await say({ address: PHONE }, 'open/finish', body)).status, 403)
  const late = (await say(phone, 'open/begin')).json.challenge
  clock += 121000
  assert.equal((await say(phone, 'open/finish', { passkey: phone.sign(late) })).status, 403, 'an answer after two minutes')
  assert.equal((await say(phone, 'peek')).status, 200)
  console.log('PASS without Face ID, with a copied sign-in or with an old answer nobody gets in')

  // ---- Limits
  assert.equal((await say(phone, 'peek', 'x'.repeat(300000))).status, 413)
  assert.equal((await say(phone, 'peek', '[1]')).status, 400)
  assert.equal((await say(phone, 'peek', '{"a"')).status, 400)
  // Photos make a message large. Only an act that says so takes that much, and only from a phone that is signed in.
  const large = (n) => JSON.stringify({ text: 'x'.repeat(n) })
  assert.deepEqual((await say(phone, 'photos', large(900000))).json, { took: 900000 })
  assert.equal((await say(phone, 'photos', large(1100000))).status, 413)
  // A message that comes in two parts. It gives back what was said to it, and how many parts were on their way when that was over.
  const halves = (p, name, ms, text = large(900000)) => new Promise((done) => {
    let sent = 1, status = 'cut off'
    const req = http.request({ host: '127.0.0.1', port: door.port, agent: false, method: 'POST', path: '/api/' + name, headers: { ...from(p), 'content-length': text.length }, setHost: false }, (res) => { status = res.statusCode; res.resume() })
    req.on('error', () => {}).on('close', () => done([status, sent]))
    req.write(text.slice(0, 9))
    setTimeout(() => { sent = 2; req.end(text.slice(9)) }, ms).unref()
  })
  const out = { ...phone, half: '' }, real = setTimeout
  assert.deepEqual(await halves(phone, 'photos', 50), [200, 2])
  // There are thirty seconds for everything, and four minutes for photos. Here they go by a hundred times faster.
  globalThis.setTimeout = (f, ms) => real(f, ms / 100)
  assert.deepEqual(await Promise.all([halves(phone, 'photos', 60000), halves(out, 'photos', 60000), halves(phone, 'peek', 60000, large(9)), halves(phone, 'photos', 300000)]), [[200, 2], [401, 1], ['cut off', 1], ['cut off', 1]])
  globalThis.setTimeout = real
  const broken = await say(phone, 'fails')
  assert.equal(broken.status, 400)
  assert(!/secret|Users/.test(broken.text), 'An error must not tell anything about this PC')
  await say(phone, 'told')
  const lines = logger.phoneLines(200)
  assert(lines.some((l) => l.what === 'message' && l.phone === 'My iPhone'))
  assert(lines.some((l) => l.what === 'refused' && l.why === 'public'))
  assert(lines.some((l) => l.what === 'refused' && l.why === 'not on the list'))
  const many = logger.phoneLines(9999).length
  for (let i = 0; i < 20; i++) await closed('again', from(phone, { 'tailscale-user-login': 'you@example.com' }))
  assert(logger.phoneLines(9999).length <= many + 1)
  console.log('PASS the log says who did what, and not a word of what was written')

  // ---- Five minutes, half a day, and the switch at the PC
  const stream = (p, body = {}) => new Promise((done) => {
    const got = { lines: [], over: false }, req = http.request({ host: '127.0.0.1', port: door.port, method: 'POST', path: '/api/watch', headers: from(p), setHost: false }, (res) => {
      got.status = res.statusCode; got.type = res.headers['content-type']; got.policy = res.headers['content-security-policy']; let text = ''
      res.on('data', (d) => { text += d; got.lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l)) }); res.on('close', () => (got.over = true)); done(got)
    })
    got.leave = () => req.destroy()
    req.on('error', () => {}); req.end(JSON.stringify(body))
  })
  let live = await stream(phone)
  assert.equal(live.type, 'application/x-ndjson; charset=utf-8')
  assert(live.policy)
  await until(() => live.lines.length > 3, 'live lines')
  assert.equal(live.lines[0].t, 'hello')
  clock += IDLE - 1000
  await say(phone, 'peek')
  await say(phone, 'touch')
  clock += IDLE - 1000
  assert.equal((await say(phone, 'peek')).status, 200, 'a touch starts the five minutes again')
  clock += 2000
  door.sweep()
  await until(() => live.over, 'the end of the live answer')
  assert.equal(live.lines.at(-1).t, 'locked')
  assert.equal(ran.at(-1), 'left')
  assert.equal((await say(phone, 'peek')).status, 401, 'five minutes without a touch')
  await openIt(phone)
  // Used all the time, and over after half a day all the same.
  for (const end = clock + DAY; clock <= end; clock += 200000) for (const s of door.sessions.values()) s.used = clock
  assert.equal((await say(phone, 'peek')).status, 401, 'half a day later')
  await openIt(phone)
  const bad = await stream(phone, { bad: true })
  assert.equal(bad.status, 400)
  assert.equal((await stream(phone, { end: true })).status, 503)
  // A chat that is gone is told apart from a gap, before the first line and after it.
  const never = await say(phone, 'watch', { lost: 0 }), deleted = await stream(phone, { lost: 30 })
  assert.deepEqual([never.status, never.json.lost], [400, true])
  await until(() => deleted.over, 'the end of a chat that was deleted')
  assert.deepEqual(deleted.lines.at(-1), { t: 'over', lost: true })
  live = await stream(phone)
  live.leave()
  await until(() => ran.at(-1) === 'left', 'the phone that went away')
  const three = [await stream(phone), await stream(phone), await stream(phone), await stream(phone)]
  await until(() => three[0].over, 'the oldest of four')
  assert.equal(three[0].lines.at(-1).t, 'over')
  const running = say(phone, 'slow')
  await wait(20)
  await book.drop(mine.id)
  assert.equal((await running).status, 401, 'signed out while something ran')
  assert.equal((await say(phone, 'peek')).status, 401, 'a phone that was removed')
  door.sweep()
  await until(() => three.every((t) => t.over), 'the end after signing out')
  assert.deepEqual((await say(phone, 'state')).json, { paired: false, open: false, idle: IDLE })
  assert.equal((await say(phone, 'open/begin')).status, 403)
  await book.add({ name: 'My iPhone', node: 'n1', addresses: [PHONE, PHONE6], key: kept })
  await openIt(phone)
  assert.equal((await say(phone, 'peek')).status, 200)
  await say(phone, 'lock')
  assert.equal((await say(phone, 'peek')).status, 401, 'locked by hand')
  await openIt(phone)
  assert.equal((await say(phone, 'leave')).status, 200)
  assert.equal(book.phones.length, 0)
  await book.add({ name: 'My iPhone', node: 'n1', addresses: [PHONE, PHONE6], key: kept })
  await openIt(phone)
  who = null
  await closed('the door is closed', from(phone))
  who = OWNER
  live = await stream(phone)
  await door.close()
  await until(() => live.over, 'the end after the switch')
  await assert.rejects(say(phone, 'peek'), /ECONNREFUSED/)
  await door.open()
  assert.equal((await say(phone, 'peek')).status, 401, 'nothing survives the switch')
  await door.close()
  console.log('PASS the page locks after five minutes, and signing out at the PC ends everything at once')

  // ---- What the engine reports becomes a few small messages
  const story = new Story(), text = (t) => [{ type: 'text', text: t }]
  const event = (type, seq, data, more) => ({ type: 'event', event: { type, seq, time: 1000 + seq, data, ...more } })
  const records = [
    event('system/message', 1, { message: { role: 'system', content: text('SECRET INSTRUCTIONS') } }),
    event('turn/start', 2, { turn: 1 }),
    event('user/message', 3, { content: text('Add it up'), source: { kind: 'user', rpcId: 'r1' } }, { surfaceOp: 'append' }),
    event('user/message', 4, { content: text('<system-reminder>SECRET NOTE</system-reminder>'), source: { kind: 'time-context' } }, { surfaceOp: 'append' }),
    event('request/header', 5, { header: { tools: ['SECRET TOOLS'] } }),
    event('assistant/message', 6, { turn: 1, step: 1, message: { content: [{ type: 'reasoning', text: 'SECRET THOUGHT' }, { type: 'tool-call', id: 'c1', name: 'run_python', arguments: '{"code":"# Add up the hours\\nprint(1)"}' }] } }),
    event('tool/call', 7, { turn: 1, step: 1, callId: 'c1', name: 'run_python', arguments: '{"code":"# Add up the hours\\nprint(1)"}' }),
    event('tool/result', 8, { turn: 1, step: 1, message: { toolCallId: 'c1', content: text('SECRET RESULT {"exitCode": 0}') } }),
    event('assistant/message', 9, { turn: 1, step: 2, message: { content: text('It is **42**.') } }),
    event('turn/end', 10, { turn: 1, reason: { kind: 'completed' } }),
  ]
  const opened = story.open({ records, hasMore: true, projections: { values: { title: 'Hours', permissions: { currentValue: 'auto-files' } } } }, false)
  assert(!/SECRET/.test(JSON.stringify(opened)), 'Instructions, thoughts and raw results stay on the PC')
  assert.deepEqual(opened, { t: 'open', title: 'Hours', mode: 'auto', run: false, now: '', before: 1, items: [
    { k: 'you', id: 'u3', at: 1003, text: 'Add it up', req: 'r1' },
    { k: 'step', id: 't1.1.c1', at: 1007, kind: names().steps.get('run_python')?.[0] || 'tool', title: names().steps.get('run_python')?.[2] || 'Used run python', detail: 'Add up the hours', state: 'ok' },
    { k: 'say', id: 'a1.2', at: 1009, text: 'It is **42**.' },
  ] })
  const draft = (frame) => ({ type: 'assistant-stream', frame: { attemptId: 'x', ...frame } }), chunk = (c) => draft({ type: 'chunk', chunk: c })
  const all = [
    event('turn/start', 11, { turn: 2 }), draft({ type: 'start', turn: 2, step: 1 }), chunk({ type: 'block-start', index: 0, blockType: 'reasoning' }), chunk({ type: 'reasoning-delta', index: 0, text: 'SECRET' }),
    chunk({ type: 'block-start', index: 1, blockType: 'text' }), chunk({ type: 'text-delta', index: 1, text: 'One ' }), chunk({ type: 'text-delta', index: 1, text: 'moment.' }),
    chunk({ type: 'tool-call-delta', index: 2, id: 'c1', name: 'read', argumentsDelta: '{"fi' }), chunk({ type: 'tool-call-delta', index: 2, id: 'c1', argumentsDelta: 'le_path"' }),
    event('assistant/message', 12, { turn: 2, step: 1, message: { content: text('One moment.') } }), draft({ type: 'end', outcome: { kind: 'committed', eventType: 'assistant/message', seq: 12 } }),
    event('tool/call', 13, { turn: 2, step: 1, callId: 'c1', name: 'read', arguments: '{"file_path":"C:\\\\a\\\\plan.md"}' }), event('turn/end', 14, { turn: 2, reason: { kind: 'aborted' } }),
  ].flatMap((f) => story.take(f))
  assert(!/SECRET/.test(JSON.stringify(all)))
  assert.deepEqual(all.filter((m) => m.t === 'text').map((m) => [m.id, m.add]), [['a2.1', 'One '], ['a2.1', 'moment.']])
  assert.deepEqual(all.filter((m) => m.t === 'now').map((m) => m.what), ['wait', 'think', 'write', ''])
  assert.deepEqual(all.filter((m) => m.t === 'add').map((m) => [m.item.k, m.item.id, m.item.state || m.item.text]), [['step', 't2.1.c1', 'run'], ['say', 'a2.1', 'One moment.'], ['step', 't2.1.c1', 'run'], ['step', 't2.1.c1', 'off'], ['end', 'e14', 'Stopped.']])
  assert.deepEqual(all.filter((m) => m.t === 'run').map((m) => m.on), [true, false])
  // An answer that the engine throws away and begins again leaves nothing behind.
  const lostOne = [draft({ type: 'start', turn: 3, step: 1 }), chunk({ type: 'text-delta', index: 0, text: 'Wrong' }), draft({ type: 'end', outcome: { kind: 'abandoned' } })].flatMap((f) => story.take(f))
  assert.deepEqual(lostOne.at(-2), { t: 'drop', id: 'a3.1' })
  // Opened in the middle of an answer.
  const middle = new Story().open({ records: [event('turn/start', 1, { turn: 1 })], assistantStream: { activeAttempt: { attemptId: 'x', turn: 1, step: 1, stream: [{ type: 'chunk', chunk: { type: 'block-start', index: 0, blockType: 'text' } }, { type: 'text-chunks', index: 0, texts: ['Half ', 'an answer'] }] } } }, true)
  assert.deepEqual([middle.run, middle.now, middle.items], [true, 'write', [{ k: 'say', id: 'a1.1', text: 'Half an answer' }]])
  assert.equal(new Story().open({ records: [event('turn/start', 1, { turn: 1 })] }, false).run, false, 'a job that a power cut ended does not run')
  const over = (kind, code) => new Story().take(event('turn/end', 1, { turn: 1, reason: { kind, ...(code && { error: { code, message: 'SECRET' } }) } })).filter((m) => m.item).map((m) => m.item.text)
  assert.deepEqual([over('completed'), over('error', 'OTHER'), over('error', 'CONTEXT_WINDOW_EXCEEDED')], [[], ['This stopped with an error. Your PC shows what happened.'], ['This is too much for the model at once. Send fewer photos or less text, or begin a new chat.']])
  assert.equal(Story.older({ records: records.slice(6, 7) }).items[0].state, 'ok')
  console.log('PASS the phone hears who said what and which step runs. Instructions, thoughts and raw results stay on the PC')

  // ---- A question that the job waits for has a card of its own, see PhoneAskChecks. Here it is only the step that runs.
  const held = new Story(), one = { question: 'Which one?', options: [{ label: 'The red one' }, { label: 'The blue one' }] }
  assert.deepEqual(held.open({ records: [event('turn/start', 1, { turn: 1 }), event('tool/call', 2, { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: '{"command":"del a.txt"}' }), event('approval/asked', 3, { id: 'y1', toolName: 'pwsh', callId: 'c1', reason: 'Run this command?\ndel a.txt' })] }, true).items.map((x) => [x.k, x.id, x.state]), [['step', 't1.1.c1', 'run']])
  assert.deepEqual([held.take(event('approval/decided', 4, { id: 'y1', outcome: 'rejected' })), held.take(event('approval/decided', 5, { id: 'y1', outcome: 'rejected' }))], [[{ t: 'told', step: 't1.1.c1', yes: false }], []], 'what became of it is told once')
  const became = (outcome, callId = 'c1') => { const story = new Story(); return [event('tool/call', 1, { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: '{}' }), event('approval/asked', 2, { id: 'y1', toolName: 'pwsh', callId }), event('approval/decided', 3, { id: 'y1', outcome })].flatMap((e) => story.take(e)).slice(1) }
  assert.deepEqual([became('allowed-once'), became('cancelled'), became('unavailable'), became('allowed-once', 'c2')], [[{ t: 'told', step: 't1.1.c1', yes: true }], [], [], []])
  // What never ran did not fail.
  const ended = (code) => {
    const story = new Story()
    story.take(event('tool/call', 2, { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: '{"command":"del a.txt"}' }))
    return story.take(event('tool/result', 5, { turn: 1, step: 1, message: { toolCallId: 'c1', content: text('Error: no'), isError: true }, error: { name: 'Error', code } })).map((m) => [m.item.title, m.item.detail, m.item.state])
  }
  assert.deepEqual(['APPROVAL_REJECTED', 'ABORTED_BEFORE_DISPATCH', 'ENOENT', 'constructor'].flatMap(ended), [['Not allowed', 'del a.txt', 'off'], ['Running command stopped', 'del a.txt', 'off'], ['Running command failed', 'del a.txt', 'bad'], ['Running command failed', 'del a.txt', 'bad']])
  const model = (questions) => { const [m, ...more] = new Story().take(event('tool/call', 1, { turn: 1, step: 1, callId: 'c2', name: 'ask_user_question', arguments: typeof questions === 'string' ? questions : JSON.stringify({ questions }) })); assert.deepEqual([more.length, m.item.k], [0, 'step']); return m.item.detail }
  assert.deepEqual([model([one]), model([one, { question: 'How many?' }]), model(JSON.stringify({ questions: JSON.stringify([one]) })), model('{"que'), model([null]), model('{"questions":"[{"}')], ['Which one?', 'Which one? How many?', 'Which one?', '', '', ''])
  console.log('PASS a question of the PC is no message in the chat, only the step that waits, and a no is no error')

  // ---- Photos
  const pic = (attachmentId, width, height) => ({ type: 'image', attachment: { attachmentId, mediaType: 'image/jpeg', width, height, bytes: 9, name: 'SECRET.jpg' } })
  const sight = new Story().take(event('user/message', 1, { content: [pic('SECRET', 400, 300), pic('SECRET', 30, 50), { type: 'file', name: 'SECRET.pdf' }, ...text('What is this?')], source: { kind: 'user', rpcId: 'r1' } }, { surfaceOp: 'append' }))
  assert.deepEqual(sight[0].item, { k: 'you', id: 'u1', at: 1001, text: 'What is this?', photos: [[400, 300], [30, 50]], files: 1, req: 'r1' })
  console.log('PASS of a photo the phone hears how large it is, and not where it lies')

  // ---- Messages that wait
  const letter = (id, words, kind = 'user') => ({ id, role: 'user', content: text(words), source: { kind, ...(kind === 'user' && { rpcId: 'r-' + id }) } })
  let seq = 0
  const talk = new Story(), hear = (type, data, more) => talk.take(event(type, ++seq, data, more)), moves = (target, start, inserted, more) => hear('agent/inbox/spliced', { target, start, inserted, ...more })
  const waits = (list) => list.filter((m) => m.t === 'waits').map((m) => m.items.map((x) => x.id + (x.on ? ' goes' : ' waits')))
  assert.equal(talk.open({ records: [], projections: { values: { inbox: { 'next-turn': [], 'next-step': [] } } } }, false).waits, undefined)
  // Nothing runs, so the PC begins with it at once. It stays on the screen until the record has it.
  assert.deepEqual(waits(moves('next-turn', 0, [letter('a', 'First')])), [['a goes']])
  hear('turn/start', { turn: 1 })
  assert.deepEqual(waits(moves('next-turn', 0, [], { removedCount: 1 })), [], 'picked up, and nothing changes on the phone')
  const began = hear('user/message', letter('a', 'First'), { surfaceOp: 'append' })
  assert.deepEqual([began[0].item.req, waits(began)], ['r-a', [[]]])
  assert.deepEqual(moves('next-turn', 0, [letter('b', 'Second')]).at(-1).items, [{ id: 'b', text: 'Second', req: 'r-b' }])
  assert.deepEqual(waits(moves('next-turn', 1, [letter('c', 'Third')])), [['b waits', 'c waits']])
  assert.deepEqual(waits(moves('next-step', 0, [letter('n', '<note>', 'notice')])), [], 'a note of the app is no message')
  assert.deepEqual(waits(moves('next-step', 1, [letter('d', 'Go left')])), [['d goes', 'b waits', 'c waits']], 'a hint from the PC goes into the job that runs')
  moves('next-step', 0, [], { removedCount: 2 })
  hear('user/message', letter('d', 'Go left'), { surfaceOp: 'append' })
  assert.deepEqual(waits(moves('next-turn', 1, [], { removedCount: 1, outcome: 'canceled' })), [['b waits']], 'taken back')
  assert.deepEqual(waits(hear('turn/end', { turn: 1, reason: { kind: 'aborted' } })), [], 'a stop leaves it there')
  hear('turn/start', { turn: 2 })
  assert.deepEqual(waits(moves('next-turn', 0, [], { removedCount: 1 })), [['b goes']])
  assert.deepEqual(waits(moves('next-turn', 0, [letter('b', 'Second')])), [['b waits']], 'given back, because the job was stopped before it began')
  moves('next-turn', 0, [], { removedCount: 1 })
  assert.deepEqual(waits(hear('turn/end', { turn: 2, reason: { kind: 'blocked' } })), [[]], 'not allowed, so it does not wait any more')
  // Opened while the PC sums up a long chat: the message has left the list and is in no record yet.
  const inbox = (m) => ({ values: { inbox: { 'next-turn': m, 'next-step': [] } } }), moved = (n, target, start, inserted, more) => event('agent/inbox/spliced', n, { target, start, inserted, ...more })
  const between = [moved(1, 'next-turn', 0, [letter('e', 'Fifth')]), event('turn/start', 2, { turn: 1 }), moved(3, 'next-turn', 0, [], { removedCount: 1 })]
  assert.deepEqual(new Story().open({ records: between, projections: inbox([letter('f', 'Sixth')]) }, true).waits, [{ id: 'e', text: 'Fifth', req: 'r-e', on: true }, { id: 'f', text: 'Sixth', req: 'r-f' }])
  const sums = event('compaction/start', 4, { compactionId: 'k', turn: 1 }), summed = event('compaction/end', 5, { compactionId: 'k', turn: 1 }), doing = (records, works = true) => new Story().open({ records }, works).now
  assert.deepEqual([doing([...between, sums]), doing([...between, sums, summed]), doing([sums, ...between]), doing([...between, sums], false)], ['sum', '', '', ''])
  assert.deepEqual([sums, summed].flatMap((e) => new Story().take(e)), [{ t: 'now', what: 'sum' }, { t: 'now', what: '' }])
  // The beginning of the list may lie before what the phone gets. What the engine says about it counts.
  assert.deepEqual(new Story().open({ records: [event('turn/start', 1, { turn: 1 }), moved(2, 'next-turn', 1, [letter('g', 'Seventh')]), moved(3, 'next-turn', 0, [], { removedCount: 1 })], projections: inbox([letter('g', 'Seventh')]) }, true).waits, [{ id: 'g', text: 'Seventh', req: 'r-g' }])
  assert.deepEqual(new Story().open({ records: between, projections: inbox([]) }, false).waits, undefined)
  for (const data of [{}, { target: '__proto__' }, { target: 'next-turn' }, { target: 'next-turn', start: 0, inserted: 'x' }, { target: 'next-turn', start: 0, inserted: [null] }]) assert.deepEqual(new Story().take(event('agent/inbox/spliced', 1, data)), [])
  console.log('PASS a message that waits stays on the phone until the PC begins with it, also after a stop')

  await chats()
}

// The list of what a phone may do, with an engine that knows a few chats.
async function chats() {
  const calls = [], chats = {
    s1: { title: 'Taxes', preset: 'auto-files' }, s2: { title: 'All rights', preset: 'full-files' }, s3: { title: 'Old', preset: 'read-only' }, s4: { title: 'Helper', preset: 'read-only', parent: 's1' }, s5: { title: '', preset: 'read-only', blank: true }, s6: { title: 'Put away', preset: 'read-only' }, s7: { title: 'Deleted', preset: 'read-only' },
  }
  const awake = new Set(['s1'])
  const answers = {
    'session/list': () => ({ items: Object.entries(chats).map(([sessionId, c], i) => ({ sessionId, updatedAt: 100 + i, running: sessionId === 's1', ...(c.parent && { parentSessionId: c.parent }), projections: { values: { title: c.title, permissions: { currentValue: c.preset }, sessionListMetadata: { blank: !!c.blank, lastPromptAt: 100 + i }, subagent: null } } })) }),
    'session/create': ({ request }) => { chats.s8 = { title: '', preset: 'full-files', workspace: request.workspaceId }; awake.add('s8'); return { sessionId: 's8' } },
    'permissionPresets/set': ({ request }) => { if (!awake.has(request.sessionId)) throw Error('no live session'); chats[request.sessionId].preset = request.preset; return { currentValue: request.preset } },
    'session/prompt': () => ({ accepted: true }), 'session/cancel': () => ({}), 'session/state': () => ({ running: true }),
    'session/updateQueue': ({ request }) => { if (request.itemId !== 'm1') throw Object.assign(Error('queued item is no longer pending'), { code: 'session/queue-item-not-found' }); return { accepted: true } },
    'session/events': ({ request: { address, beforeSeq, maxMessages } }) => ({ records: (written[address.sessionId] || []).filter((r) => r.event.seq < beforeSeq).slice(-maxMessages), hasMore: false }),
    'session/attachment': ({ request: { attachment } }) => ({ attachment, data: jpg(attachment.attachmentId) }),
  }
  const jpg = (words) => Buffer.concat([Buffer.from([255, 216, 255]), Buffer.from(words)]).toString('base64'), pic = (attachmentId) => ({ type: 'image', attachment: { attachmentId, mediaType: 'image/jpeg', width: 4, height: 3 } })
  const wrote = (type, seq, kind, ...content) => ({ type: 'event', event: { type, seq, time: 1, data: { content, source: { kind } } } })
  // What was said in two of the chats. A note of the app stands among the messages too.
  const written = {
    s1: [wrote('user/message', 1, 'user', { type: 'text', text: 'Older' }), wrote('user/message', 5, 'user', pic('red'), pic('blue'), { type: 'text', text: 'These' }), wrote('user/message', 6, 'notice', pic('note')), wrote('assistant/message', 7, 'user', pic('drawn'))],
    s2: [wrote('user/message', 4, 'user', pic('before'))], s3: [wrote('user/message', 5, 'user', { type: 'text', text: 'No photo here' })], s7: [wrote('user/message', 5, 'user', pic('gone'))],
  }
  const streams = {
    'workspace/follow': (_args, item) => { item({ type: 'baseline', value: { items: [{ workspaceId: 'w2', path: 'C:\\FC\\House', title: 'My house', sessionIds: ['s3'] }, { workspaceId: 'w1', path: 'C:\\FC\\General', title: '', sessionIds: ['s1'] }], archivedSessionIds: ['s6'], pinnedSessionIds: ['s3'] } }) },
    'session/follow': ({ request }, item, fail) => {
      const { sessionId } = request.address
      if (!chats[sessionId]) return void fail('session/not-found')
      setTimeout(() => awake.add(sessionId), 150)
      item({ type: 'snapshot', records: [{ type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } }], projections: { values: { title: chats[sessionId].title, permissions: { currentValue: chats[sessionId].preset } } } })
      item({ type: 'event', event: { type: 'assistant/message', seq: 2, time: 2, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'Hello' }] } } } })
    },
  }
  const pc = engine({ answers, streams, calls }), url = await pc.open()
  const link = new Link({ patience: 3000 }), areas = { area: 'work', kept: { s1: 'work' }, of: (id) => areas.kept[id] || 'chat', set: (id, a) => (areas.kept[id] = a) }
  const state = { model: 'auto', actual: 'big', level: 2, photos: true, busy: false, loaded: true, phase: 'Ready' }
  const can = acts({ link, small: (bytes, type) => ({ type, data: 'small ' + bytes.subarray(3) }), asks: { has: () => false, of: () => [], on: () => () => {} }, areas, work: 'C:\\FC\\General', models: () => [{ id: 'big', label: 'Sentinel', hint: 'Better', size: 5 }], state: () => state, change: (id) => (state.model = id), level: (n) => (state.level = n), removed: () => ['s7'] })
  assert.deepEqual(Object.keys(can), ['touch', 'chats', 'chat', 'older', 'photo', 'send', 'back', 'allow', 'deny', 'answer', 'stop', 'mode', 'model', 'level'], 'A new action needs a decision, and its own tests')
  assert.deepEqual(Object.keys(can).filter((name) => !can[name].use), ['chats', 'chat', 'photo'], 'What the page asks for by itself does not keep it open')
  assert.deepEqual(Object.keys(can).filter((name) => can[name].size), ['send'], 'What may be large')
  assert.deepEqual(Object.keys(can).filter((name) => can[name].face), ['allow'], 'What needs Face ID each time')
  const phone = { id: 'p1' }, ctx = { phone }
  await assert.rejects(can.chats.run({}, ctx), /still opening/)
  link.at(url.replace(/token=.*/, 'token=wrong'))
  await assert.rejects(can.chats.run({}, ctx), /still opening/)
  link.at(url)
  const [a, b] = await Promise.all([can.chats.run({}, ctx), can.chats.run({}, ctx)])
  assert.deepEqual(a, b)
  assert.equal(calls.filter((c) => c === 'sign-in true').length, 1, 'two questions at once sign in once')
  assert.deepEqual(a.chats.map((c) => [c.id, c.title, c.mode, c.area, c.project, !!c.pin, c.run]), [['s3', 'Old', 'ask', 'chat', 'w2', true, false], ['s2', 'All rights', 'full', 'chat', undefined, false, false], ['s1', 'Taxes', 'auto', 'work', 'w1', false, true]])
  assert.deepEqual(a.projects, [{ id: 'w1', title: process.platform === 'win32' ? 'General' : 'C:\\FC\\General' }, { id: 'w2', title: 'My house' }])
  assert(!JSON.stringify(a).includes(pc.token) && !JSON.stringify(a).includes('"size"'))
  assert.deepEqual([a.area, a.home, a.model, a.actual], ['work', false, 'auto', 'big'])
  // A phone that has the list already gets only what may have changed, and the whole list as soon as something in it did.
  const same = await can.chats.run({ have: a.have }, { phone: { ...phone, home: true } })
  assert.deepEqual([same.have, same.chats, same.projects, same.home], [a.have, undefined, undefined, true])
  chats.s1.title = 'Taxes 2026'
  assert.equal((await can.chats.run({ have: a.have }, ctx)).chats.length, 3)
  chats.s1.title = 'Taxes'
  state.actual = 'gone'
  assert.equal((await can.chats.run({}, ctx)).actual, '', 'a model that the phone cannot choose has no name there')
  state.actual = 'big'
  console.log('PASS the list holds the chats of the person, without helpers, empty, archived and deleted ones')

  const said = () => calls.filter((c) => Array.isArray(c) && !['open', 'cancel'].includes(c[0])).map((c) => c[0])
  const req = () => crypto.randomUUID()
  calls.length = 0
  await can.send.run({ chat: 's1', text: ' Go on ', req: req() }, ctx)
  assert.deepEqual(calls.at(-1)[1].request.content, [{ type: 'text', text: 'Go on' }])
  await assert.rejects(can.send.run({ chat: 's2', text: 'Delete it all', req: req() }, ctx), (e) => e.full && /Full access/.test(e.message))
  await assert.rejects(can.send.run({ chat: 'nowhere', text: 'x', req: req() }, ctx), /not there any more/)
  for (const text of ['', '   ', 5, undefined, 'x'.repeat(40001)]) await assert.rejects(can.send.run({ chat: 's1', text, req: req() }, ctx), /message/)
  await assert.rejects(can.send.run({ chat: 's1', text: 'x', req: 'again' }, ctx), /could not be sent/)
  for (const m of ['full', 'full-files', 'other', '', undefined, '__proto__']) {
    await assert.rejects(can.mode.run({ chat: 's1', mode: m }, ctx), /only be switched on at the PC/)
    await assert.rejects(can.send.run({ text: 'x', mode: m, req: req() }, ctx), /only be switched on at the PC/)
  }
  assert(!chats.s8, 'Nothing is made for a chat that is not allowed')
  console.log('PASS Full access is out of reach for a phone')
  // Photos come first and then the words, as the model likes it. A photo without words is a message too.
  const two = [jpg('one'), jpg('two')], image = (data) => ({ type: 'image', mediaType: 'image/jpeg', data }), content = () => calls.at(-1)[1].request.content
  await can.send.run({ chat: 's1', text: 'Which one?', photos: two, req: req() }, ctx)
  assert.deepEqual(content(), [...two.map(image), { type: 'text', text: 'Which one?' }])
  await can.send.run({ chat: 's1', text: ' ', photos: [two[0]], req: req() }, ctx)
  assert.deepEqual(content(), [image(two[0])])
  calls.length = 0
  const shoot = (photos, why) => assert.rejects(can.send.run({ mode: 'ask', text: 'Look', photos, req: req() }, ctx), why, JSON.stringify(photos))
  // Only a JPEG in plain base64, and nothing that is one in its name only.
  for (const no of [Buffer.from('\x89PNG\r\n').toString('base64'), Buffer.from('<svg onload="x">').toString('base64'), 'C:\\secret.jpg', 'data:image/jpeg;base64,' + two[0], two[0] + '\n', two[0] + '!', two[0].slice(0, -1), '', null, 5, { data: two[0] }, [two[0]]]) await shoot([no], /photo could not be sent/)
  for (const no of ['x', two[0], {}, { 0: two[0], length: 1 }, null, 5]) await shoot(no, /photo could not be sent/)
  await shoot(Array(9).fill(two[0]), /Only eight photos/)
  state.photos = false
  await shoot(two, /cannot look at photos/)
  state.photos = true
  assert.deepEqual([calls, chats.s8], [[], undefined], 'Nothing is asked or made for a message that cannot be sent')
  // The engine learns only when it starts whether the model can look at photos.
  const takes = answers['session/prompt']
  answers['session/prompt'] = () => { throw Object.assign(Error('SECRET'), { code: 'session/attachment-invalid' }) }
  await assert.rejects(can.send.run({ chat: 's1', text: 'Look', photos: two, req: req() }, ctx), (e) => e.said && /Start FinalCommand there again/.test(e.message))
  answers['session/prompt'] = takes
  // A phone says where a photo stands. What it gets is the small copy of the one that this chat names there.
  calls.length = 0
  const look = (chat, at, n, more) => can.photo.run({ chat, at, n, ...more }, ctx)
  assert.deepEqual([await look('s1', 5, 0), await look('s1', 5, 1)], [{ type: 'image/jpeg', data: 'small red' }, { type: 'image/jpeg', data: 'small blue' }])
  assert.deepEqual(calls.at(-1)[1], { request: { sessionId: 's1', attachment: pic('blue').attachment } })
  calls.length = 0
  for (const [chat, at, n] of [['s1', 5, 2], ['s1', 4, 0], ['s1', 1, 0], ['s1', 6, 0], ['s1', 7, 0], ['s1', 99, 0], ['s1', 0, 0], ['s3', 5, 0], ['s2', 5, 0], ['s1', '5', 0], ['s1', 5, '0'], ['s1', 5, 'length'], ['s1', 5, '__proto__'], ['s1', 5, -1], ['s1', 5, 0.5], ['s1', NaN, 0], ['s1', 5], ['s1', undefined, 0], ['s1', [5], 0]]) await assert.rejects(look(chat, at, n, pic('red')), (e) => e.said && /photo is not there/.test(e.message), JSON.stringify([chat, at, n]))
  await assert.rejects(look('s7', 5, 0), (e) => e.lost && /not there any more/.test(e.message))
  assert(!said().includes('session/attachment'), 'No photo of another chat, of a note, or of a chat that was deleted')
  console.log('PASS photos go to the model as they are, and a phone gets only those of the chat that it has open')
  calls.length = 0
  const twice = req(), made = await Promise.all([0, 1].map(() => can.send.run({ text: 'New one', mode: 'ask', project: 'w2', area: 'work', req: twice }, ctx)))
  assert.deepEqual(made, [{ chat: 's8' }, { chat: 's8' }])
  assert.deepEqual(said(), ['session/create', 'permissionPresets/set', 'session/prompt'], 'Ask is set before the first word, and the message arrives once')
  assert.equal(chats.s8.preset, 'read-only')
  assert.equal(chats.s8.workspace, 'w2')
  assert.equal(areas.of('s8'), 'work')
  await assert.rejects(can.send.run({ text: 'x', mode: 'ask', project: 'w9', req: req() }, ctx), /project is not there/)
  awake.delete('s3')
  assert.deepEqual(await can.mode.run({ chat: 's3', mode: 'auto' }, ctx), { mode: 'auto' })
  assert.equal(chats.s3.preset, 'auto-files', 'A chat that slept is woken first')
  assert.deepEqual(await can.back.run({ chat: 's1', id: 'm1' }, ctx), {})
  assert.deepEqual(calls.at(-1)[1].request, { sessionId: 's1', itemId: 'm1', action: { kind: 'remove' } })
  await assert.rejects(can.back.run({ chat: 's1', id: 'm2' }, ctx), /has begun with this message/)
  for (const id of ['', '../x', 5, undefined]) await assert.rejects(can.back.run({ chat: 's1', id }, ctx), /could not be taken back/)
  await assert.rejects(can.back.run({ chat: '../../x', id: 'm1' }, ctx), /not there any more/)
  await can.stop.run({ chat: 's1' }, ctx)
  assert.equal(said().at(-1), 'session/cancel')
  await assert.rejects(can.stop.run({ chat: '../../x' }, ctx), /not there any more/)
  calls.length = 0
  for (const [name, more] of Object.entries({ chat: {}, send: { text: 'x', req: req() }, back: { id: 'm1' }, stop: {}, mode: { mode: 'ask' }, older: { before: 4 }, photo: { at: 5, n: 0 } })) await assert.rejects(can[name].run({ chat: 's7', ...more }, { phone, send() {}, over() {} }), (e) => e.lost && /not there any more/.test(e.message), name)
  assert.deepEqual(said().filter((name) => name !== 'session/list'), [], 'a chat that was deleted here is gone, even while the engine still knows it')
  assert.equal((await can.model.run({ model: 'auto' }, ctx)).model, 'auto')
  await assert.rejects(can.model.run({ model: 'C:\\evil.gguf' }, ctx), /not on your PC/)
  assert.equal((await can.level.run({ level: 0 }, ctx)).level, 0)
  for (const level of [4, -1, '__proto__', undefined]) assert.throws(() => can.level.run({ level }, ctx), /four levels/)
  assert.deepEqual((await can.older.run({ chat: 's1', before: 40 }, ctx)).items.map((x) => [x.text, x.photos]), [['Older', undefined], ['These', [[4, 3], [4, 3]]]])
  await assert.rejects(can.older.run({ chat: 's1', before: 'x' }, ctx), /Older messages/)
  const got = [], stop = await can.chat.run({ chat: 's1' }, { phone, send: (m) => got.push(m), over: () => got.push('over') })
  await until(() => got.length >= 2, 'the open chat')
  assert.deepEqual([got[0].t, got[0].run, got[0].title, got[1].item.text], ['open', true, 'Taxes', 'Hello'])
  stop()
  await until(() => calls.at(-1)[0] === 'cancel', 'the end of listening')
  const none = []
  await can.chat.run({ chat: 'nowhere' }, { phone, send: () => {}, over: (why) => none.push(why.lost) })
  await until(() => none.length === 1, 'a chat that does not exist')
  assert.equal(none[0], true)
  got.length = 0
  await can.chat.run({ chat: 's1' }, { phone, send: (m) => got.push(m), over: (why) => got.push(why ? 'gone' : 'over') })
  await until(() => got.length >= 2, 'the open chat again')
  for (const s of pc.sockets) s.destroy()
  await until(() => got.at(-1) === 'over', 'the end when the engine goes away')
  assert.equal((await can.chats.run({}, ctx)).chats.length, 4, 'signs in again by itself')
  link.close()
  await until(() => !pc.sockets.size, 'signing out')
  pc.close()
  console.log('PASS messages, stop, model and live answers go through the short list')
}
main().then(() => (process.exitCode = 0), (e) => console.error(e)).finally(() => setTimeout(() => process.exit(), 50))
