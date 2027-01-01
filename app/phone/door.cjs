'use strict'
// The door for the phone. It listens on this PC only, and the private network of the person brings the phone to it.
// Nobody gets further than the first check without the right account, and nobody past the door without Face ID.
// The page of the chats itself and its key are never handed on. A phone gets the short list in acts.cjs, nothing else.
const http = require('node:http')
const guard = require('./guard.cjs'), passkey = require('./passkey.cjs')
const { wrong } = require('./acts.cjs')
const IDLE = 5 * 60000, DAY = 12 * 3600000, ASKED = 2 * 60000, BODY = 256 * 1024, BEHIND = 2 * 1024 * 1024
// How long a request may take to come in. A few photos over a weak connection need minutes.
const QUICK = 30000, SLOW = 4 * 60000
const SAFE = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types page",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
}
const COOKIE = '__Host-finalcommand'
class Door {
  // book: the paired phones. owner(): who this PC is in the private network, or nothing while that is unknown.
  // device(address): which device has this address right now. pairing: connects a new phone, while the person wants that.
  // acts: what a phone may do. files: the parts of the page by name, each { type, body }, and version is the print of all
  // of them. changed(): somebody came or went.
  constructor({ book, owner, device, pairing, acts, files = new Map(), version = '', changed = () => {}, now = Date.now, problem = () => {} }) {
    Object.assign(this, { book, owner, device, pairing, acts, files, version, changed, now, problem, sessions: new Map(), asked: new Map() })
  }
  async open() {
    if (this.server) return this.port
    const server = http.createServer({ maxHeaderSize: 16384, requestTimeout: SLOW, headersTimeout: 10000, keepAliveTimeout: 60000 }, (req, res) => {
      this.answer(req, res).catch((e) => {
        if (!e.said && !e.gone) this.problem(e)
        if (res.headersSent) return res.destroy()
        this.reply(res, e.status || (e.gone ? 503 : 400), { error: e.said || e.gone ? e.message : 'That did not work. Try again, or look at your PC.', ...(e.full && { full: true }), ...(e.lost && { lost: true }), ...(e.gone && { wait: true }) }, req.complete ? {} : { connection: 'close' })
      })
    })
    // Nobody asks to be led past the door, neither to another protocol nor to another place.
    server.on('upgrade', (_req, socket) => socket.destroy())
    server.on('connect', (_req, socket) => socket.destroy())
    server.maxConnections = 60
    this.server = server
    this.port = await require('../ports.cjs').listen(server)
    this.watch = setInterval(() => this.sweep(), 5000)
    this.watch.unref()
    return this.port
  }
  async close() {
    const server = this.server
    this.server = null
    clearInterval(this.watch)
    this.shut()
    this.asked.clear()
    if (!server) return
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
  /** Signs out one phone, or all of them. What they were shown stops at once. */
  shut(phone) {
    for (const s of [...this.sessions.values()]) if (!phone || s.phone.id === phone) this.end(s)
  }
  end(s) {
    if (!this.sessions.delete(s.key)) return
    for (const stop of [...s.streams]) stop({ t: 'locked' })
    this.changed()
  }
  sweep() {
    const now = this.now()
    for (const s of [...this.sessions.values()]) if (this.stale(s, now)) this.end(s)
    for (const [key, a] of this.asked) if (now > a.until) this.asked.delete(key)
  }
  /** Not used for five minutes, open for half a day, or of a phone that is not in the list any more. */
  stale(s, now = this.now()) {
    return now - s.used > IDLE || now - s.opened > DAY || !this.book.phones.includes(s.phone)
  }
  reply(res, status, body, more) {
    const text = JSON.stringify(body)
    res.writeHead(status, { ...SAFE, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), ...more })
    res.end(text)
  }
  async answer(req, res) {
    const owner = this.owner(), why = guard.stranger(req, owner)
    if (why) return this.refuse(req, res, why)
    // The place is compared letter by letter. Nothing is resolved, decoded or looked up on the drive.
    const place = req.url
    if (!place.startsWith('/api/')) {
      const file = req.method === 'GET' ? this.files.get(place) : null
      if (!file) return this.reply(res, 404, { error: 'Nothing is here.' })
      res.writeHead(200, { ...SAFE, ...file.more, 'content-type': file.type, 'content-length': file.body.length })
      return res.end(file.body)
    }
    const other = guard.foreign(req, owner)
    if (other) return this.refuse(req, res, other)
    const name = place.slice(5), address = req.headers['x-forwarded-for'], phone = this.book.at(address), act = Object.hasOwn(this.acts, name) && this.acts[name]
    // The app on the PC may be newer than the page that the phone kept. The page sees that here and loads itself anew.
    res.setHeader('x-finalcommand-page', this.version)
    const locked = () => this.reply(res, 401, { error: 'Open the page with Face ID again.', locked: true })
    // Photos make a message large and slow. The PC takes that only from a phone that is signed in, and it knows this before they come.
    const large = act.size && this.session({ req, phone })
    setTimeout(() => req.complete || req.destroy(), large ? SLOW : QUICK).unref()
    if (act.size && !large) return locked()
    const body = await this.read(req, act.size), ctx = { req, res, body, address, phone, owner, origin: guard.origin(owner), site: owner.name }
    if (Object.hasOwn(OWN, name)) return OWN[name].call(this, ctx)
    const session = this.session(ctx)
    if (!session) return locked()
    if (!act) return this.refuse(req, res, 'not on the list', phone)
    if (act.use) session.used = this.now()
    if (act.live) return this.live(act, ctx, session)
    // The phone may be signed out while something else is waited for.
    const here = () => this.sessions.get(session.key) === session && !this.stale(session)
    const shut = () => { if (here()) return false; locked(); return true }
    let about, value
    if (act.face) {
      // Such an act needs the face of the person each time. The first request gets a question for the phone, and the second one
      // brings the answer. What the yes is about was kept here with the question, so the second request cannot change it.
      if (!body.passkey) {
        about = await act.face(body, { phone, session })
        return shut() || this.reply(res, 200, { challenge: this.ask(phone.id, name, about), site: ctx.site, key: phone.key.id })
      }
      about = await this.checked(ctx, name)
      if (shut()) return
    }
    try { value = await act.run(body, { phone, session, about, here }) } catch (e) { if (shut()) return; throw e }
    if (act.note) this.book.note(act.note, phone)
    if (!shut()) this.reply(res, 200, value || {})
  }
  // A stranger learns nothing, not even that this is FinalCommand.
  refuse(req, res, why, phone) {
    this.book.refused(why, phone?.name || req.headers['x-forwarded-for'] || req.socket?.remoteAddress)
    req.resume()
    this.reply(res, 404, { error: 'Nothing is here.' }, { connection: 'close' })
  }
  async read(req, most = BODY) {
    if (+req.headers['content-length'] > most) throw wrong('This is too long.', { status: 413 })
    const chunks = []
    let size = 0
    for await (const c of req) { if ((size += c.length) > most) throw wrong('This is too long.', { status: 413 }); chunks.push(c) }
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw wrong('This could not be read.') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw wrong('This could not be read.')
    return body
  }
  // The sign-in has two halves. One is a cookie that no script can read. The browser also sends it to other pages that
  // this PC may have in the private network, so it opens nothing without the half that only this page holds.
  session({ req, phone }) {
    if (!phone) return null
    const cookie = (req.headers.cookie || '').split(/;\s*/).filter((c) => c.startsWith(COOKIE + '=')), key = cookie.length === 1 && passkey.b64(passkey.hash(cookie[0].slice(COOKIE.length + 1)))
    const s = key && this.sessions.get(key)
    if (!s || !passkey.same(req.headers['x-finalcommand-key'] || '', s.half)) return null
    if (s.phone !== phone || this.stale(s)) { this.end(s); return null }
    return s
  }
  /** One question for one phone and one purpose. It is answered once, within two minutes, or never. */
  ask(who, purpose, about) {
    const mine = [...this.asked].filter(([, a]) => a.who === who)
    for (const [key] of mine.slice(0, Math.max(0, mine.length - 7))) this.asked.delete(key)
    const challenge = passkey.question()
    this.asked.set(challenge, { who, purpose, about, until: this.now() + ASKED })
    return challenge
  }
  /** Takes the question that this answer belongs to out of the list, whatever comes of it. */
  taken(credential, who, purpose) {
    let challenge
    try { challenge = JSON.parse(Buffer.from(String(credential?.response?.clientDataJSON).slice(0, 4096), 'base64url').toString('utf8')).challenge } catch {}
    const a = typeof challenge === 'string' && this.asked.get(challenge)
    if (a) this.asked.delete(challenge)
    if (!a || a.who !== who || a.purpose !== purpose || this.now() > a.until) throw wrong('That took too long. Try again.', { status: 403 })
    return { challenge, about: a.about }
  }
  /** Face ID on this phone, for exactly this question. Gives back what the question was about. */
  async checked({ body, phone, origin, site }, purpose) {
    const { challenge, about } = this.taken(body.passkey, phone.id, purpose)
    let counter
    try { counter = passkey.check(body.passkey, phone.key, { challenge, origin, site }) } catch (e) {
      this.book.refused(e.message, phone.name)
      throw wrong('Face ID did not fit to this phone. Try again.', { status: 403 })
    }
    await this.book.used(phone, counter).catch(this.problem)
    return about
  }
  /** Opens the page for this phone. Safari and the icon on the Home Screen each have a sign-in of their own. */
  enter({ res }, phone) {
    const secret = passkey.question(), half = passkey.question(), now = this.now(), key = passkey.b64(passkey.hash(secret))
    const mine = [...this.sessions.values()].filter((s) => s.phone === phone)
    // The oldest one makes room.
    if (mine.length > 2) this.end(mine[0])
    this.sessions.set(key, { key, half, phone, opened: now, used: now, streams: new Set() })
    this.book.note('open', phone)
    this.changed()
    this.reply(res, 200, { half, idle: IDLE }, { 'set-cookie': `${COOKIE}=${secret}; Path=/; Secure; HttpOnly; SameSite=Strict` })
  }
  async live(act, { res, body, phone }, session) {
    if (session.streams.size >= 3) [...session.streams][0]({ t: 'over' })
    let stop, over = false, reason, early = []
    const end = (last, why) => {
      if (over) return
      over = true
      reason = why
      clearInterval(beat)
      session.streams.delete(end)
      stop?.()
      if (res.headersSent && !res.destroyed) res.end(last ? JSON.stringify(last) + '\n' : '')
    }
    // A line without words now and then keeps the way open, and shows both sides that the other one is still there.
    const beat = setInterval(() => write('\n'), 15000)
    const write = (text) => {
      if (over) return
      if (early) return early.push(text)
      res.write(text)
      // A phone without reception does not fill the memory of the PC. It begins anew when it is back.
      if (res.writableLength > BEHIND) res.destroy()
    }
    session.streams.add(end)
    res.on('close', () => end())
    try {
      stop = await act.run(body, { phone, session, send: (m) => write(JSON.stringify(m) + '\n'), over: (why) => end({ t: 'over', ...(why && { lost: true }) }, why) })
    } catch (e) {
      end()
      throw e
    }
    // It ended before it began: the chat is gone, or the phone was signed out in this moment.
    if (over) { stop?.(); throw reason || wrong('This chat could not be opened. Try again.', { gone: true }) }
    res.writeHead(200, { ...SAFE, 'content-type': 'application/x-ndjson; charset=utf-8' })
    const first = early
    early = null
    // Apple's network code may hold back the first 512 bytes to guess what they are. Empty lines fill them.
    write('\n'.repeat(1024) + first.join(''))
  }
}
// What works before Face ID, and what ends it.
const OWN = {
  state(ctx) {
    this.reply(ctx.res, 200, { paired: !!ctx.phone, open: !!this.session(ctx), idle: IDLE })
  },
  'open/begin'(ctx) {
    if (!ctx.phone) throw wrong('This phone is not connected to your PC.', { status: 403 })
    // An address can move to another device. While the person looks at the phone, Tailscale is asked who has it now.
    const device = this.device(ctx.address).catch(() => null)
    this.reply(ctx.res, 200, { challenge: this.ask(ctx.phone.id, 'open', device), site: ctx.site, key: ctx.phone.key.id })
  },
  async 'open/finish'(ctx) {
    if (!ctx.phone) throw wrong('This phone is not connected to your PC.', { status: 403 })
    const device = await this.checked(ctx, 'open')
    if (!device) throw wrong('Your PC could not check this phone. Try again.', { status: 403 })
    if (device.node !== ctx.phone.node || !this.book.phones.includes(ctx.phone)) {
      this.book.refused('another device with the address of ' + ctx.phone.name, ctx.address)
      throw wrong('This phone is not connected to your PC.', { status: 403 })
    }
    if (ctx.body.home === true) await this.book.placed(ctx.phone).catch(this.problem)
    this.enter(ctx, ctx.phone)
  },
  // Connecting a new phone. These three answer only while the PC shows a code.
  async 'pair/begin'(ctx) {
    this.reply(ctx.res, 200, { ...(await this.pairing.begin(ctx.body, ctx)), site: ctx.site })
  },
  'pair/finish'(ctx) {
    this.pairing.done(ctx.body, ctx)
    this.reply(ctx.res, 200, {})
  },
  'pair/wait'(ctx) {
    const how = this.pairing.wait(ctx.body, ctx)
    if (how.phone) this.enter(ctx, how.phone)
    else this.reply(ctx.res, 200, how)
  },
  lock(ctx) {
    const s = this.session(ctx)
    if (s) this.end(s)
    this.reply(ctx.res, 200, {}, { 'set-cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0` })
  },
  /** Signs this phone out for good. It has to be paired again after that. */
  async leave(ctx) {
    const s = this.session(ctx)
    if (!s) return this.reply(ctx.res, 401, { error: 'Open the page with Face ID again.', locked: true })
    this.shut(ctx.phone.id)
    await this.book.drop(ctx.phone.id)
    this.book.note('left', ctx.phone)
    this.changed()
    this.reply(ctx.res, 200, {}, { 'set-cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0` })
  },
}
module.exports = { Door, IDLE, DAY, ASKED, COOKIE }
