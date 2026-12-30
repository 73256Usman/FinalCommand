'use strict'
// What the checks of the phone page need instead of the real thing: an iPhone, the sealed list of Windows, a visitor
// that Tailscale brings to the door, and Tailscale itself.
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), path = require('node:path')
const { b64 } = require('../../app/phone/passkey.cjs')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (test, what) => { for (let i = 0; i < 300; i++) { if (await test()) return; await wait(10) } throw Error('Waited in vain: ' + what) }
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
// first word is then the name of a script beside it. The scripts read what they should say from world.json.
const SCRIPTS = {
  status: `say(world.status)`,
  whois: `const d = world.devices[process.argv.at(-1)]; if (!d) { console.error('peer not found'); process.exit(1) } say(d)`,
  lock: `say({ Enabled: !!world.lock })`,
  serve: `
    const runs = () => { try { const r = JSON.parse(fs.readFileSync('serving.json', 'utf8')); process.kill(r.pid, 0); return r } catch {} }
    if (process.argv[2] === 'status') { const r = runs(); say(r && !world.forgets ? { Foreground: { x: { TCP: { 7443: { HTTPS: true } }, ...(world.funnel && { AllowFunnel: { 'pc.example-net.ts.net:7443': true } }) } } } : {}) }
    else {
      fs.appendFileSync('asked.txt', process.argv.slice(2).join(' ') + '\\n')
      const go = () => {
        if (world.taken) { console.error('error: listener already exists for port 7443'); process.exit(1) }
        fs.writeFileSync('serving.json', JSON.stringify({ pid: process.pid }))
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
module.exports = { wait, until, OWNER, HOST, ORIGIN, SITE, PHONE, PHONE6, COOKIE, Phone, accounts, visitor, from, Tailscale, status, device }
