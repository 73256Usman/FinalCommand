'use strict'
// A PC for the checks of the phone page: the real desk, door, pairing and page of the app, with chats that are made up.
// Tailscale is a small sealed server here, which a browser opens under the name that the PC has in the private network.
const crypto = require('node:crypto'), http = require('node:http'), https = require('node:https'), path = require('node:path')
const { engine, Chats, accounts, wait, OWNER, SITE, PHONE } = require('./stand-in.cjs')
const APP = process.env.FC_APP || path.join(__dirname, '..', '..', 'app')
const { desk } = require(path.join(APP, 'phone', 'desk.cjs')), { Book } = require(path.join(APP, 'phone', 'book.cjs')), { Pairing } = require(path.join(APP, 'phone', 'pair.cjs'))

// A certificate for this run only. Its key is made anew each time, so no key lies in the repository.
const der = (tag, ...parts) => { const b = Buffer.concat(parts), n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), b]) }
function certificate(name) {
  const { privateKey: key, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), id = (hex) => der(6, Buffer.from(hex, 'hex')), day = (n) => der(0x17, Buffer.from(new Date(Date.now() + n * 86400000).toISOString().replace(/^..|[-:T]|\..*/g, '') + 'Z'))
  const how = der(0x30, id('2a8648ce3d040302')), who = der(0x30, der(0x31, der(0x30, id('550403'), der(12, Buffer.from(name))))), names = der(0x30, id('551d11'), der(4, der(0x30, der(0x82, Buffer.from(name)))))
  const body = der(0x30, der(0xa0, der(2, Buffer.from([2]))), der(2, Buffer.from([1])), how, who, der(0x30, day(-1), day(30)), who, publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, der(0x30, names)))
  const all = der(0x30, body, how, der(3, Buffer.from([0]), crypto.sign('sha256', body, key)))
  return { key: key.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${all.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n` }
}
const DEVICE = { node: 'n1', name: 'iPhone 17', addresses: [PHONE], login: OWNER.login, tagged: false }

/** place: an empty folder. port: where the sealed server listens on this machine. */
async function pc({ place, port }) {
  const papers = certificate(SITE), open = new Set(), chats = new Chats(), old = Pairing.prototype.start
  // What a check may change on the way between the phone and the door.
  const net = {
    // away: nothing gets through. deaf: no live answers do, and `live` counts them. lose: the next answer to this
    // question does not come back. crumbs: the browser keeps no cookies. bye: the last words still arrive when the way ends.
    from: PHONE, devices: { [PHONE]: DEVICE }, away: false, deaf: false, live: 0, lose: '', crumbs: false, bye: false, heard: [], version: '', change: (_name, text) => text,
    /** The way breaks in this moment, as in a tunnel. */
    cut() { for (const s of open) s.destroy() },
  }
  class Way {
    constructor(tell) { Object.assign(this, { tell, state: '', link: '', child: null }) }
    set(state) { if (state !== this.state) { this.state = state; this.tell(state) } }
    open(to) {
      this.close()
      const server = https.createServer(papers, (req, res) => {
        if (net.away) return req.destroy()
        const name = req.url.replace('/api/', ''), headers = { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https', 'x-forwarded-for': net.from, 'tailscale-user-login': OWNER.login }
        net.heard.push(name)
        if (net.deaf && name === 'chat') return req.destroy()
        const up = http.request({ host: '127.0.0.1', port: to, method: req.method, path: req.url, headers, setHost: false }, (r) => {
            if (net.version && r.headers['x-finalcommand-page']) r.headers['x-finalcommand-page'] = net.version
            // Only the live answers go on piece by piece.
            if (name === 'chat' && r.statusCode === 200) { net.live++; res.on('close', () => net.live--).writeHead(200, r.headers); r.pipe(res); return void r.on('error', () => res.destroy()) }
            // The door has done it, and its answer does not reach the phone.
            if (net.lose === name) { net.lose = ''; r.resume(); return void r.on('end', () => res.destroy()) }
            if (net.crumbs) delete r.headers['set-cookie']
            const all = []
            r.on('data', (d) => all.push(d)).on('end', () => { const body = /\.png$/.test(name) ? Buffer.concat(all) : Buffer.from(net.change(name, Buffer.concat(all).toString())); res.writeHead(r.statusCode, { ...r.headers, 'content-length': body.length }); res.end(body) })
          })
        up.on('error', () => res.destroy())
        res.on('close', () => up.destroy())
        req.pipe(up)
      })
      server.on('connection', (s) => { if (net.away) return s.destroy(); open.add(s); s.on('close', () => open.delete(s)).on('error', () => {}) })
      const child = (this.child = { kill() { net.bye ? setTimeout(net.cut, 60) : net.cut(); server.close() } })
      this.set('starting')
      server.listen(port, '127.0.0.1', () => this.child === child && this.set('open'))
    }
    over(state) { const c = this.child; this.child = null; c?.kill(); this.set(state) }
    close() { if (this.child || this.state) this.over('') }
  }
  const state = { model: 'auto', actual: 'big', level: 2, photos: true, busy: false, loaded: true, phase: 'Ready' }, options = { phone: false, phoneHost: '', phoneGuard: false }
  const areas = { area: 'work', kept: {}, of: (id) => areas.kept[id] || 'work', set: (id, a) => (areas.kept[id] = a) }
  const it = { net, chats, state, options, areas, asked: [], problems: [], gone: [], answer: () => true, port }
  const made = desk({
    options, home: path.join(place, 'home'), work: 'C:\\FC\\General', areas, save() {}, models: () => [{ id: 'big', label: 'Sentinel', hint: 'The better answers' }, { id: 'quick', label: 'Vector', hint: 'The faster answers' }], state: () => state,
    change: async (id) => { state.model = id }, level: (n) => (state.level = n), removed: () => it.gone, outside() {}, problem: (e) => it.problems.push(String(e.stack || e)),
    confirm: async (title, text, yes) => { it.asked.push({ title, text, yes }); return it.answer(title) },
    net: { PORT: OWNER.port, look: async () => ({ step: 'ready', name: SITE, login: OWNER.login, addresses: OWNER.addresses, sealed: true, ends: '', phones: [{ name: 'iphone-17', online: true }] }), who: async (a) => { const d = net.devices[a]; if (!d) throw Error('unknown'); return d }, locked: async () => false, served: async () => ({ here: true, open: false }), reach: async () => true, Way },
    Book: class extends Book { constructor(x) { super({ ...x, accounts }) } },
  })
  // The code stands only in the picture that the PC shows. A check takes it from where it is made.
  Pairing.prototype.start = function (...x) { return (it.code = old.apply(this, x)) }
  const chat = engine({ answers: chats.answers, streams: chats.streams })
  return Object.assign(it, {
    calls: made.calls, desk: made,
    async on() {
      made.engine(await chat.open())
      await made.calls.phoneSet({ phone: true })
      await made.calls.phone()
      await made.calls.phoneSet({ phoneHost: SITE })
      for (let i = 0; i < 200 && (await made.calls.phone()).way !== 'open'; i++) await wait(20)
    },
    /** What the camera of the phone reads from the screen of the PC. */
    link() { made.calls.phonePair(); return `https://${SITE}:${OWNER.port}/#pair=${it.code}` },
    async close() { Pairing.prototype.start = old; await made.close(); chat.close() },
  })
}
module.exports = { pc, certificate, DEVICE }
