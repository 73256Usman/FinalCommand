'use strict'
// What the checks of the phone page need instead of the real thing: an iPhone, the sealed list of Windows, a visitor
// that Tailscale brings to the door, Tailscale itself, and the engine with its chats.
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), path = require('node:path')
const { b64 } = require('../../app/phone/passkey.cjs')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// A computer with a lot to do needs its time. So the limit is a long one, and nothing here is about speed.
const until = async (test, what) => { for (const end = Date.now() + 30000; Date.now() < end; await wait(10)) if (await test()) return; throw Error('Waited in vain: ' + what) }
const OWNER = { name: 'pc.example-net.ts.net', port: 7443, login: 'me@example.com', addresses: ['100.64.0.1'] }, HOST = OWNER.name + ':7443', ORIGIN = 'https://' + HOST, SITE = OWNER.name
const PHONE = '100.101.102.103', PHONE6 = 'fd7a:115c:a1e0::6601:1'

// A phone made of code: it makes a passkey and answers with it, as an iPhone does after Face ID.
const head = (kind, n) => (n < 24 ? Buffer.from([(kind << 5) | n]) : n < 256 ? Buffer.from([(kind << 5) | 24, n]) : Buffer.from([(kind << 5) | 25, n >> 8, n & 255]))
const cbor = (v) => typeof v === 'number' ? (v < 0 ? head(1, -1 - v) : head(0, v)) : Buffer.isBuffer(v) ? Buffer.concat([head(2, v.length), v]) : typeof v === 'string' ? Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]) : Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])])
class Phone {
  constructor(address = PHONE) {
    Object.assign(this, { address, id: crypto.randomBytes(20), count: 0, cookie: '', half: '', ...crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }) })
  }
  data({ site = SITE, flags = 0x1d, more = Buffer.alloc(0), count = this.count }) {
    const n = Buffer.alloc(4)
    n.writeUInt32BE(count)
    return Buffer.concat([crypto.createHash('sha256').update(site).digest(), Buffer.from([flags]), n, more])
  }
  said(type, { challenge, origin = ORIGIN, ...more }) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...more }))
  }
  make(challenge, { key = {}, flags = 0x5d, site, tail = Buffer.alloc(0), said = {}, id = this.id } = {}) {
    const { x, y } = this.publicKey.export({ format: 'jwk' }), jwk = { 1: 2, 3: -7, '-1': 1, '-2': Buffer.from(x, 'base64url'), '-3': Buffer.from(y, 'base64url'), ...key }
    const cose = cbor(new Map(Object.entries(jwk).map(([k, v]) => [+k, v]))), size = Buffer.from([id.length >> 8, id.length & 255])
    const authData = this.data({ site, flags, more: Buffer.concat([Buffer.alloc(16), size, id, cose, tail]) })
    return { id: b64(this.id), response: { clientDataJSON: b64(this.said('webauthn.create', { challenge, ...said })), attestationObject: b64(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))) } }
  }
  sign(challenge, { said = {}, key = this.privateKey, id = this.id, spoil, type = 'webauthn.get', ...data } = {}) {
    const raw = this.said(type, { challenge, ...said }), auth = this.data(data)
    const signature = crypto.sign('sha256', Buffer.concat([auth, crypto.createHash('sha256').update(raw).digest()]), { key, dsaEncoding: 'der' })
    if (spoil) auth[32] ^= 0x80
    return { id: b64(id), response: { clientDataJSON: b64(raw), authenticatorData: b64(auth), signature: b64(signature) } }
  }
  /** The page has let this phone in: it keeps the cookie and the other half, as a browser does. */
  opened(r) {
    if (r.status !== 200 || !r.json.half) return r
    this.half = r.json.half
    this.flags = r.headers['set-cookie'][0]
    this.cookie = /__Host-finalcommand=([^;]+)/.exec(this.flags)[1]
    return r
  }
}
// Windows seals the list of phones. Here a stand-in does it, and a list that somebody wrote by hand does not open.
const secret = crypto.randomBytes(32), seal = (t) => crypto.createHmac('sha256', secret).update(t).digest('hex') + t
const accounts = {
  temporary: false,
  device: async () => ({ id: 'pc1', temporary: accounts.temporary }),
  storage: (read, write) => ({
    readFile: async (f) => { const s = (await read(f)).toString('utf8'), t = s.slice(64); if (seal(t) !== s) throw Error('Invalid account store.'); return t },
    writeFileAtomic: (f, t) => write(f, Buffer.from(seal(t))),
  }),
}
// This is how the private network brings a request to the door.
const COOKIE = '__Host-finalcommand'
const from = (p, more = {}) => ({ host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-forwarded-for': p.address, 'tailscale-user-login': OWNER.login, origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'x-finalcommand': '1', ...(p.cookie && { cookie: COOKIE + '=' + p.cookie }), ...(p.half && { 'x-finalcommand-key': p.half }), ...more })
const visitor = (door) => {
  const knock = (name, headers, body = '{}', method = 'POST') => new Promise((done, no) => {
    const list = Array.isArray(headers) ? headers : Object.entries(headers).filter(([, v]) => v !== undefined).flat()
    const req = http.request({ host: '127.0.0.1', port: door.port, method, path: name.startsWith('/') ? name : '/api/' + name, headers: list, setHost: false }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d)); res.on('end', () => { let json; try { json = JSON.parse(text) } catch {} done({ status: res.statusCode, headers: res.headers, text, json }) }); res.on('error', no)
    })
    req.on('error', no)
    req.end(method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })
  const say = (p, name, body, more) => knock(name, from(p, more), body)
  const openIt = async (p, change) => {
    const { json } = await say(p, 'open/begin')
    const r = p.opened(await say(p, 'open/finish', { passkey: p.sign(json.challenge, change) }))
    return { ...r, challenge: json.challenge }
  }
  return { knock, say, openIt }
}

// Tailscale as the app meets it: a program that is asked with words. Node itself plays it under that name, because the
// first word is then the name of a script beside it. The scripts read what they should say from world.json. The ways are
// numbered, and `forgets` is the last one that Tailscale does not know a moment later. So nobody has to catch that moment.
const SCRIPTS = {
  status: `say(world.status)`,
  whois: `const d = world.devices[process.argv.at(-1)]; if (!d) { console.error('peer not found'); process.exit(1) } say(d)`,
  lock: `say({ Enabled: !!world.lock })`,
  serve: `
    const runs = () => { try { const r = JSON.parse(fs.readFileSync('serving.json', 'utf8')); process.kill(r.pid, 0); return r } catch {} }
    if (process.argv[2] === 'status') { const r = runs(); say(r && !(r.number <= world.forgets) ? { Foreground: { x: { TCP: { 7443: { HTTPS: true } }, ...(world.funnel && { AllowFunnel: { 'pc.example-net.ts.net:7443': true } }) } } } : {}) }
    else {
      fs.appendFileSync('asked.txt', process.argv.slice(2).join(' ') + '\\n')
      const number = fs.readFileSync('asked.txt', 'utf8').trim().split('\\n').length
      const go = () => {
        if (world.taken) { console.error('error: listener already exists for port 7443'); process.exit(1) }
        fs.writeFileSync('serving.json', JSON.stringify({ pid: process.pid, number }))
        console.log((world.funnel === 'now' ? 'Available on the internet:' : 'Available within your tailnet:') + '\\n\\nhttps://pc.example-net.ts.net:7443/\\n|-- proxy ' + process.argv.at(-1) + '\\n\\nPress Ctrl+C to exit.')
      }
      if (world.https) {
        console.error('\\nServe is not enabled on your tailnet.\\nTo enable, visit:\\n\\n         https://login.tailscale.com/f/serve?node=nABC123CNTRL\\n')
        if (world.https === 'short') process.exit(0)
        const t = setInterval(() => { if (read().https) return; clearInterval(t); console.log('Success.'); go() }, 30)
      } else go()
      setTimeout(() => process.exit(), 60000)
    }`,
}
class Tailscale {
  constructor(place) {
    this.place = place
    fs.mkdirSync(path.join(place, 'Tailscale'), { recursive: true })
    const program = path.join(place, 'Tailscale', 'tailscale.exe')
    try { fs.linkSync(fs.realpathSync(process.execPath), program) } catch { fs.copyFileSync(process.execPath, program) }
    for (const [name, body] of Object.entries(SCRIPTS)) fs.writeFileSync(path.join(place, name), `const fs = require('node:fs'), read = () => JSON.parse(fs.readFileSync('world.json', 'utf8')), world = read(), say = (x) => console.log(JSON.stringify(x))\n${body}\n`)
    this.set({ status: status(), devices: { [PHONE]: device() } })
    process.env.ProgramFiles = place
    delete process.env.ProgramW6432
    process.chdir(place)
  }
  set(more) {
    this.world = { ...this.world, ...more }
    const next = path.join(this.place, 'next.json')
    fs.writeFileSync(next, JSON.stringify(this.world))
    // Windows says no for the moment in which one of the scripts reads the old file.
    for (let tries = 0; ; tries++) {
      try { return fs.renameSync(next, path.join(this.place, 'world.json')) } catch (e) { if (tries > 200) throw e }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
    }
  }
  /** Ends the way that is open, as if Tailscale had stopped. Nothing of it may stay behind after a run. */
  static end() { try { process.kill(JSON.parse(fs.readFileSync('serving.json', 'utf8')).pid) } catch {} }
  /** How often the way was asked for, and with which words. */
  asked() { try { return fs.readFileSync(path.join(this.place, 'asked.txt'), 'utf8').trim().split('\n') } catch { return [] } }
}
// The two answers of Tailscale that the app reads, as short as they can be.
const status = (self = {}, more = {}) => ({ BackendState: 'Running', CertDomains: [SITE], Self: { DNSName: SITE + '.', UserID: 7, TailscaleIPs: OWNER.addresses, OS: 'windows', ...self }, User: { 7: { LoginName: OWNER.login }, 8: { LoginName: 'you@example.com' } }, Peer: { a: { DNSName: 'iphone-17.example-net.ts.net.', HostName: 'localhost', OS: 'iOS', UserID: 7, Online: true }, b: { DNSName: 'theirs.example-net.ts.net.', OS: 'iOS', UserID: 8 }, c: { DNSName: 'mac.example-net.ts.net.', OS: 'macOS', UserID: 7 } }, ...more })
const device = (node = {}, login = OWNER.login) => ({ Node: { StableID: 'n1', Name: 'iphone-17.example-net.ts.net.', ComputedName: 'iPhone 17', Addresses: [PHONE + '/32', PHONE6 + '/128'], ...node }, UserProfile: { LoginName: login }, CapMap: null })
// A small stand-in for the engine: the same way of signing in, asking and listening. What it knows is up to the check.
// answers: what a question gives back, by its name. streams: what somebody hears who listens, (args, item, fail) => end.
function engine({ answers, streams, calls = [] }) {
  const token = b64(crypto.randomBytes(24)), key = 'dsh=' + b64(crypto.randomBytes(24)), sockets = new Set()
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/connect') { const ok = url.searchParams.get('token') === token; calls.push('sign-in ' + ok); res.writeHead(ok ? 302 : 401, ok ? { 'set-cookie': key + '; HttpOnly' } : {}); return res.end() }
    if (req.headers.cookie !== key) { res.writeHead(401); return res.end() }
    let text = ''
    req.on('data', (d) => (text += d)).on('end', async () => {
      const { rpcId, method, payload } = JSON.parse(text)
      if (req.url !== '/api/' + method) return res.destroy()
      calls.push([method, payload.args])
      let result
      try { result = { ok: true, value: await answers[method](payload.args) } } catch (e) { result = { ok: false, error: { code: e.code || 'gateway/bad-request', message: e.message } } }
      res.end(JSON.stringify({ type: 'server-response', rpcId, result }))
    })
  })
  const frame = (o) => { const b = Buffer.from(JSON.stringify(o)), n = b.length, h = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10); h[0] = 0x81; h[1] = n < 126 ? n : n < 65536 ? 126 : 127; if (h.length === 4) h.writeUInt16BE(n, 2); if (h.length === 10) h.writeBigUInt64BE(BigInt(n), 2); return Buffer.concat([h, b]) }
  server.on('upgrade', (req, socket) => {
    if (req.headers.cookie !== key || req.url !== '/api/remote.mux') return socket.destroy()
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n')
    const ends = new Map()
    sockets.add(socket)
    socket.on('error', () => {}).on('close', () => { sockets.delete(socket); for (const end of ends.values()) end?.() })
    let rest = Buffer.alloc(0)
    socket.on('data', (d) => {
      for (rest = Buffer.concat([rest, d]); rest.length >= 6; ) {
        const short = rest[1] & 127, from = short === 126 ? 4 : 2, n = short === 126 ? rest.readUInt16BE(2) : short
        if (rest.length < from + 4 + n) return
        const mask = rest.subarray(from, from + 4), body = Buffer.from(rest.subarray(from + 4, from + 4 + n).map((x, i) => x ^ mask[i % 4])), kind = rest[0] & 15
        rest = rest.subarray(from + 4 + n)
        if (kind === 8) return socket.destroy()
        if (kind !== 1) continue
        const m = JSON.parse(body), { streamId } = m, tell = (o) => socket.destroyed || socket.write(frame({ ...o, streamId }))
        calls.push([m.type, m.endpoint])
        if (m.type === 'cancel') { ends.get(streamId)?.(); ends.delete(streamId) }
        else ends.set(streamId, streams[m.endpoint]?.(m.payload.args, (value) => tell({ type: 'item', value }), (code) => tell({ type: 'error', error: { code, message: 'no', details: {} } })))
      }
    })
  })
  return {
    calls, sockets, token, server,
    /** Where it is, with the word that signs in. */
    async open() { return `http://127.0.0.1:${await require('../../app/ports.cjs').listen(server)}/?token=${token}` },
    close() { for (const s of sockets) s.destroy(); server.closeAllConnections(); server.close() },
  }
}
/** How wide and high a JPEG or a PNG is. */
const shape = (b) => {
  if (b[0] === 0x89) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
}
const words = (m) => m.content.find((b) => b.type === 'text')?.text || ''
/** Chats that live: whoever listens to one hears what is said in it, letter by letter, as from the engine. */
class Chats {
  // folder: where the chats work, unless one of them has another place. open: the questions that a job waits with.
  // shots: the photos, by their number. The engine keeps them by itself, and a chat only names them.
  constructor() { Object.assign(this, { all: new Map(), places: [], pinned: [], hears: new Set(), made: 0, reply: null, folder: '', open: new Map(), rings: new Set(), shots: new Map() }) }
  shot(data, mediaType = 'image/jpeg', size) {
    const bytes = Buffer.from(data, 'base64'), attachment = { attachmentId: 'p' + ++this.made, mediaType, ...(size || shape(bytes)), bytes: bytes.length }
    this.shots.set(attachment.attachmentId, data)
    return { type: 'image', attachment }
  }
  add(id, { title = '', preset = 'read-only', at = Date.now(), pin = false, place, cwd } = {}) {
    const c = { id, title, preset, at, cwd, records: [], seq: 0, turn: 0, live: null, run: false, inbox: [] }
    this.all.set(id, c)
    if (pin) this.pinned.push(id)
    this.places.find((p) => p.workspaceId === place)?.sessionIds.push(id)
    return c
  }
  tell(c, frame) { for (const h of this.hears) if (h.id === c.id) h.item(frame) }
  write(c, type, data, more, time = Date.now()) {
    const event = { type, seq: ++c.seq, time, data, ...more }
    c.records.push({ type: 'event', event })
    this.tell(c, { type: 'event', event })
  }
  /**
   * A job waits for a yes or for an answer. Everybody who signed in to answer hears of it. The first answer counts, and the
   * others hear that it is over. c.answer is the window on the PC.
   */
  question(c, event, request) {
    const eventId = 'y' + ++this.made, q = { type: 'waterfall', event, eventId, agentId: c.id, request }
    return new Promise((ok) => {
      const over = (value, who) => {
        if (!this.open.delete(eventId)) return
        c.answer = null
        for (const ring of this.rings) if (ring.id !== who) ring.item({ type: 'cancel', eventId })
        ok(value)
      }
      this.open.set(eventId, { q, over })
      c.answer = over
      for (const ring of this.rings) ring.item(q)
    })
  }
  /** One step of an answer. parts: words, or a step as [name, arguments, result, failed, question]. pace: how long a word takes. */
  async step(c, parts, pace = 0, time) {
    const n = ++c.step, attemptId = c.id + '.' + c.turn + '.' + n, at = { turn: c.turn, step: n }, send = (frame) => this.tell(c, { type: 'assistant-stream', frame: { attemptId, ...frame } })
    const live = (c.live = { attemptId, ...at, stream: [] }), chunk = (chunk) => { live.stream.push({ type: 'chunk', chunk }); send({ type: 'chunk', chunk }) }
    send({ type: 'start', ...at })
    const content = [], calls = []
    for (const [index, p] of parts.entries()) {
      if (typeof p === 'string') {
        content.push({ type: 'text', text: p })
        if (!pace) continue
        chunk({ type: 'block-start', index, blockType: 'text' })
        content.at(-1).text = ''
        for (const text of p.split(/(?<=\s)/)) { if (c.stop) break; content.at(-1).text += text; chunk({ type: 'text-delta', index, text }); await wait(pace) }
      } else if (p.think) {
        if (pace) { chunk({ type: 'block-start', index, blockType: 'reasoning' }); await wait(p.think) }
      } else {
        const id = 'c' + n + '.' + index
        calls.push([id, ...p])
        content.push({ type: 'tool-call', id, name: p[0], arguments: JSON.stringify(p[1]) })
        if (pace) chunk({ type: 'tool-call-delta', index, id, name: p[0], argumentsDelta: JSON.stringify(p[1]) })
      }
    }
    // After a stop the engine keeps the words that were written so far, and no step.
    const left = content.filter((b) => b.type === 'text' && b.text.trim()), type = c.stop && !left.length ? 'assistant/attempt' : 'assistant/message'
    this.write(c, type, { ...at, ...(type === 'assistant/message' && { message: { content: c.stop ? left : content } }), ...(c.stop && { interrupted: true }) }, {}, time)
    c.live = null
    send({ type: 'end', outcome: { kind: 'committed', eventType: type, seq: c.seq } })
    if (c.stop) return
    // A step that never ran has a result too, with the reason in it.
    const undone = (callId, text, name, code) => void this.write(c, 'tool/result', { ...at, message: { toolCallId: callId, content: [{ type: 'text', text: 'Error: ' + text }], isError: true }, error: { name, code } }, {}, time)
    for (let [callId, name, args, result = 'done', bad, ask] of calls) {
      this.write(c, 'tool/call', { ...at, callId, name, arguments: JSON.stringify(args) }, {}, time)
      if (name === 'ask_user_question') {
        result = JSON.stringify(await this.question(c, 'user-questions/request', { questions: args.questions.map(({ multi_select, ...q }) => ({ ...q, ...(multi_select && { multiSelect: true }) })) }) || {})
        if (c.stop) return undone(callId, name + ' was aborted before the user answered', 'UserQuestionError', 'ASK_ABORTED')
      } else if (ask) {
        // The job waits until somebody gives the answer, or until a stop. ask: the words of the question, true for those of the
        // app, or everything that the engine says when it asks for itself.
        const [title, detail] = require('../../app/file-access.cjs').describe({ name, arguments: args }), { reason, ...more } = ask.reason ? ask : { reason: ask === true ? title + '\n' + detail : ask }, id = 'a' + ++this.made
        this.write(c, 'approval/asked', { id, toolName: name, callId, reason })
        const outcome = await this.question(c, 'approval/request', { toolName: name, callId, reason, ...more })
        this.write(c, 'approval/decided', { id, outcome })
        if (c.stop) return undone(callId, 'tool call aborted before dispatch', 'AbortError', 'ABORTED_BEFORE_DISPATCH')
        // A no ends the job. The app says so in the place of the model.
        if (outcome === 'rejected') { undone(callId, `the user rejected tool "${name}"`, 'ApprovalError', 'APPROVAL_REJECTED'); c.no = true; return this.step(c, ['You declined that action. I stopped without retrying it.'], pace, time) }
      }
      for (let i = 0; pace && i < 25 && !c.stop; i++) await wait(pace)
      if (!c.stop) this.write(c, 'tool/result', { ...at, message: { toolCallId: callId, content: [{ type: 'text', text: result }], isError: !!bad } }, {}, time)
    }
  }
  /** A question of the person and what is done about it. photos: what shot() gave. m: the message, when it lay in the inbox before. */
  async turn(id, text, steps = [], { pace = 0, photos = [], m, time, end = 'completed' } = {}) {
    const c = this.all.get(id)
    Object.assign(c, { turn: c.turn + 1, step: 0, run: true, stop: false, no: false, at: time || Date.now() })
    this.write(c, 'turn/start', { turn: c.turn }, {}, time)
    if (m) {
      this.write(c, 'agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
      c.inbox.shift()
      // The engine may sum up a long chat first. The message has left the inbox then and is in no record yet.
      if (this.before) { this.write(c, 'compaction/start', { compactionId: 'k', turn: c.turn }); await wait(this.before); this.write(c, 'compaction/end', { compactionId: 'k', turn: c.turn }) }
    }
    this.write(c, 'user/message', m || { id: 'm' + ++this.made, content: [...photos, { type: 'text', text }], source: { kind: 'user' } }, { surfaceOp: 'append' }, time)
    for (const s of steps) if (!c.stop && !c.no) await this.step(c, s, pace, time)
    Object.assign(c, { run: false, live: null })
    this.write(c, 'turn/end', { turn: c.turn, reason: { kind: c.stop ? 'aborted' : end } }, {}, time)
  }
  /** Answers what waits, one after the other. After a stop the rest stays there until somebody writes again. */
  async drive(c) {
    while (c.inbox.length) {
      const m = c.inbox[0], text = words(m)
      await this.turn(c.id, text, this.reply?.(text) || [['You said: ' + text]], { pace: this.pace || 0, m })
      if (c.stop) return
    }
  }
  /** The same as the engine: its questions and what can be listened to. */
  get answers() {
    const get = (r) => { const c = this.all.get(r.sessionId ?? r.address?.sessionId); if (!c) throw Error('no such session'); return c }
    return {
      'session/list': () => ({ items: [...this.all.values()].map((c) => ({ sessionId: c.id, updatedAt: c.at, running: c.run, cwd: c.cwd || this.folder, projections: { values: { title: c.title, permissions: { currentValue: c.preset }, sessionListMetadata: { blank: false, lastPromptAt: c.at }, subagent: null } } })) }),
      'session/create': ({ request }) => ({ sessionId: this.add('new' + ++this.made, { preset: 'full-files', place: request.workspaceId }).id }),
      'permissionPresets/set': ({ request }) => { const c = get(request); c.preset = request.preset; this.write(c, 'permission/preset', { preset: request.preset }); return {} },
      'session/prompt': async ({ request }) => {
        // late: a promise that a check holds back, for an engine that takes its time.
        await this.late
        const c = get(request), m = { id: 'm' + ++this.made, role: 'user', content: request.content.map((b) => (b.type === 'image' ? this.shot(b.data) : b)), source: { kind: 'user', rpcId: request.requestId } }, text = words(m)
        this.write(c, 'agent/inbox/spliced', { target: 'next-turn', start: c.inbox.length, inserted: [m] })
        c.inbox.push(m)
        if (!c.run) void this.drive(c)
        if (!c.title && text) setTimeout(() => { c.title = text.slice(0, 40); this.write(c, 'session/title', { title: c.title }) }, 50)
        return { accepted: true }
      },
      'session/updateQueue': ({ request }) => {
        const c = get(request), start = c.inbox.findIndex((m) => m.id === request.itemId)
        if (start < 0 || request.action.kind !== 'remove') throw Object.assign(Error('queued item is no longer pending'), { code: 'session/queue-item-not-found' })
        c.inbox.splice(start, 1)
        this.write(c, 'agent/inbox/spliced', { target: 'next-turn', start, removedCount: 1, inserted: [], outcome: 'canceled' })
        return { accepted: true }
      },
      'session/cancel': ({ request }) => { const c = get(request); c.stop = true; c.answer?.('cancelled'); return {} },
      // An answer to something that is over already is taken without a word.
      '$events/result': ({ clientId, eventId, outcome }) => {
        if (![...this.rings].some((ring) => ring.id === clientId) || outcome?.kind !== 'result') throw Error('no such client')
        this.open.get(eventId)?.over(outcome.value, clientId)
      },
      'session/state': ({ request }) => ({ running: get(request).run }),
      'session/attachment': ({ request }) => { get(request); return { attachment: request.attachment, data: this.shots.get(request.attachment.attachmentId) } },
      'session/events': ({ request }) => { const c = get(request), before = c.records.filter((r) => r.event.seq < request.beforeSeq); return { records: before.slice(-request.maxMessages), hasMore: before.length > request.maxMessages } },
    }
  }
  get streams() {
    return {
      'workspace/follow': (_args, item) => { item({ type: 'baseline', value: { items: this.places, archivedSessionIds: [], pinnedSessionIds: this.pinned } }) },
      '$events': (_args, item) => {
        const ring = { id: 'client' + ++this.made, item }
        item({ type: 'ready', clientId: ring.id })
        item({ type: 'emit', event: 'something/else', args: [] })
        for (const { q } of this.open.values()) item(q)
        this.rings.add(ring)
        return () => this.rings.delete(ring)
      },
      'session/follow': ({ request }, item, fail) => {
        const c = this.all.get(request.address.sessionId), hears = { id: c?.id, item }
        if (!c) return void fail('session/not-found')
        item({ type: 'snapshot', records: c.records.slice(-request.maxMessages), hasMore: c.records.length > request.maxMessages, projections: { values: { title: c.title, permissions: { currentValue: c.preset }, inbox: { 'next-turn': [...c.inbox], 'next-step': [] } } }, ...(c.live && { assistantStream: { activeAttempt: { ...c.live, stream: [...c.live.stream] } } }) })
        this.hears.add(hears)
        return () => this.hears.delete(hears)
      },
    }
  }
}
module.exports = { engine, Chats, wait, until, OWNER, HOST, ORIGIN, SITE, PHONE, PHONE6, COOKIE, Phone, accounts, visitor, from, Tailscale, status, device }
