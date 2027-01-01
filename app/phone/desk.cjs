'use strict'
// Joins the phone page with the app: its switch, the way through the private network, the pairing and the settings page.
// While the phone page is off, only this file is there. It listens nowhere and starts nothing.
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto')
// phone: the switch. phoneHost: the name that the person agreed to, because it becomes public. phoneGuard: a step on the
// iPhone that nobody can see from here, so the person ticks it off.
const CHOICES = ['phone', 'phoneHost', 'phoneGuard']
const LINKS = {
  get: 'https://tailscale.com/download/windows', ios: 'https://apps.apple.com/app/tailscale/id1470499037',
  devices: 'https://login.tailscale.com/admin/machines', dns: 'https://login.tailscale.com/admin/dns',
  lock: 'https://tailscale.com/docs/features/tailnet-lock', expiry: 'https://tailscale.com/docs/features/access-control/key-expiry',
  guard: 'https://support.apple.com/120340', home: 'https://support.apple.com/guide/iphone/iphea86e5236/ios',
}
// The parts of the page. Nothing else on the drive can be reached, because everything is looked up in this list.
const JS = 'text/javascript; charset=utf-8'
const PAGE = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/page.css': ['page.css', 'text/css; charset=utf-8'], '/page.js': ['page.js', JS], '/inside.js': ['inside.js', JS], '/text.js': ['text.js', JS],
  '/formula.js': ['formula.js', JS], '/worker.js': ['worker.js', JS], '/icon.png': ['icon.png', 'image/png'], '/app.webmanifest': ['app.webmanifest', 'application/manifest+json'],
}
// The page as it is served, with two parts that are made here: the drawings of the steps, which come from the chat page of
// the PC, and the print of everything together. By that print a phone sees that the page it kept is an older one.
function parts() {
  const files = new Map(Object.entries(PAGE).map(([at, [file, type]]) => [at, { type, body: fs.readFileSync(path.join(__dirname, 'page', file)) }]))
  files.set('/steps.json', { type: 'application/json', body: Buffer.from(JSON.stringify(require('./story.cjs').names().drawings)) })
  const print = createHash('sha256')
  for (const { body } of files.values()) print.update(body)
  const version = print.digest('base64url').slice(0, 12)
  return { version, files: files.set('/version.js', { type: JS, body: Buffer.from(`export const version = '${version}'\n`) }) }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms).unref())
/** A photo as large as a phone shows it. One that is small already goes as it is, and so does one that Electron cannot open. */
function small(bytes, type) {
  const photo = require('electron').nativeImage.createFromBuffer(bytes), { width, height } = photo.getSize(), part = 720 / Math.max(width, height)
  if (part >= 1) return { type, data: bytes.toString('base64') }
  const less = photo.resize({ width: Math.ceil(width * part), height: Math.ceil(height * part) })
  // Only a PNG has places to look through.
  return type === 'image/png' ? { type, data: less.toPNG().toString('base64') } : { type: 'image/jpeg', data: less.toJPEG(80).toString('base64') }
}
// host: options, home, work, areas, save(), models(), state(), change(id), level(n), removed(), confirm(title, text, yes, signal, no),
// outside(url), problem(e), stay: what stay.cjs says about closing and sleeping. net, Book and pace only change in the tests.
function desk(host) {
  const { options, problem, pace = 2000 } = host, net = host.net || require('./tailscale.cjs')
  let book, door, link, asks, way, pairing, owner = null, seen = { step: 'starting' }, files, url = '', cert = '', lock = null, lockAt = 0, trouble = '', slip = ''
  let timer, store, waiting = null, looking = 0, tries = 0, next = 0, proved = 0, closed = false
  const list = async () => (book ??= await new (host.Book || require('./book.cjs').Book)({ home: host.home }).open())
  const question = (name, number, signal) => host.confirm('Does your iPhone show ' + number + '?', '“' + name + '” wants to open FinalCommand on this PC. Allow it only when you are holding this phone right now and it shows the same number.', 'Allow', signal, 'No')
  async function change(id) {
    const { wrong } = require('./acts.cjs')
    if (host.state().busy) throw wrong('Your PC is working right now. Wait for the answer or stop it, then change the model.')
    const going = host.change(id)
    going.catch(() => {})
    // Loading takes a while. The phone sees how it goes and does not wait for it, only for a refusal.
    await Promise.race([going, pause(500)]).catch((e) => { throw wrong(String(e.message || e)) })
  }
  async function make() {
    if (door) return
    const kept = await list(), { Door } = require('./door.cjs'), { Link } = require('./link.cjs'), { Asks } = require('./asks.cjs'), { Pairing } = require('./pair.cjs')
    const page = parts()
    files = page.files
    link = new Link()
    link.at(url)
    asks = new Asks({ home: host.home, problem })
    asks.at(url)
    way = new net.Way(moved)
    pairing = new Pairing({ book: kept, device: net.who, question })
    const acts = require('./acts.cjs')({ link, asks, small, areas: host.areas, work: host.work, models: host.models, state: host.state, change, level: host.level, removed: host.removed })
    door = new Door({ book: kept, owner: () => owner, device: net.who, pairing, acts, ...page, problem, changed: () => asks.watch(door.sessions.size > 0) })
  }
  // The way changed: it stands, it needs a yes on the website of Tailscale, or it is gone.
  function moved(state) {
    if (state === 'open') void prove().catch(problem)
    else if (state === 'public') { trouble = 'Tailscale would show this page to the whole internet, so it stays closed. Switch that off in Tailscale, then switch the phone page off and on.'; cert = '' }
    else if (state === 'ended' || state === 'taken') { cert = ''; if (!closed) soon(pace) }
  }
  // Tailscale may have forgotten the way, or somebody opened it to the internet with a later version that allows this.
  async function stands() {
    const mine = way.child, { here, open } = await net.served()
    proved = Date.now()
    if (way.child !== mine) return false
    if (open) way.over('public')
    else if (!here) way.over('ended')
    // Only a way that Tailscale knows starts the pauses between the tries from the beginning. That it opened says too little.
    else tries = next = 0
    return here && !open
  }
  // Does the page really open? Only then the code is shown.
  async function prove() {
    const mine = way.child, me = owner
    cert = 'waiting'
    // Tailscale may be too busy to answer. The next look asks again then.
    try { if (!(await stands())) return } catch (e) { if (way.child === mine) cert = ''; return problem(e) }
    for (let go = 0; go < 4 && way.child === mine && me; go++) {
      if (await net.reach(me, me.addresses[0], files.get('/').body)) { if (way.child === mine) cert = 'ready'; return }
      await pause(3000)
    }
    // Some protection programs open every sealed connection on this PC. The phone does not mind that.
    if (way.child === mine) cert = 'slow'
  }
  // One look after the other: is Tailscale there, is the door open, does the way to it stand?
  async function turn() {
    const now = await net.look()
    if (closed) return
    const before = owner
    seen = now
    owner = options.phone && now.step === 'ready' && options.phoneHost === now.name ? { name: now.name, port: net.PORT, login: now.login, addresses: now.addresses } : null
    if (door && before && (!owner || before.name !== owner.name || before.login !== owner.login)) leave()
    // Read also while Tailscale is away: whether a phone is connected decides what closing the window means.
    if (options.phone) await list()
    if (!owner) return
    await make()
    if (closed || !owner) return
    await door.open()
    if (way.state === 'open' && !cert) void prove().catch(problem)
    else if (way.state === 'open' && Date.now() - proved > 30000) await stands()
    if (!way.child && way.state !== 'public' && Date.now() >= next) {
      next = Date.now() + pace * Math.min(30, 2 ** tries++)
      way.open(door.port)
    }
  }
  function leave() {
    way.close()
    door.shut()
    pairing.stop()
    cert = trouble = ''
    tries = next = 0
  }
  // Tailscale has no bell for this app, so it is asked now and then. Often only while somebody looks at the settings page.
  function go() {
    clearTimeout(timer)
    return (waiting ??= turn().then(() => (slip = ''), (e) => { slip = String(e.message || e); problem(e) }).finally(() => {
      waiting = null
      if (!closed && (options.phone || Date.now() - looking < 6000)) soon(Date.now() - looking < 6000 ? pace : way?.state === 'open' ? 60000 : 15000)
    }))
  }
  function soon(ms) {
    clearTimeout(timer)
    timer = setTimeout(go, ms)
    timer.unref()
  }
  async function off() {
    if (!door) return
    leave()
    await door.close()
  }
  const state = () => ({
    on: options.phone, pc: seen.step, name: seen.name || '', login: seen.login || '', ends: seen.ends || '', near: seen.phones || [],
    named: !!seen.name && options.phoneHost === seen.name, place: net.PORT, way: way?.state || '', cert, lock, guard: options.phoneGuard,
    phones: (book?.list() || []).map((p) => ({ ...p, open: !!door && [...door.sessions.values()].some((s) => s.phone.id === p.id) })),
    lost: !!book?.lost, pair: pairing?.state() || null, trouble: trouble || slip, log: require('../logger.cjs').phoneLines(30),
    stay: host.stay?.state() || null,
    // The way to Tailscale in the App Store, for the camera of an iPhone that does not have it yet.
    store: options.phone && seen.step === 'ready' && !seen.phones.length ? (store ??= require('./qr.cjs').qr(LINKS.ios)) : null,
  })
  return {
    sync: () => (options.phone ? go() : undefined),
    /** May a phone come? Yes as long as the list of the phones has not been read. */
    reach: () => options.phone && (!book || book.phones.length > 0),
    /** Is the page open on one of them, or was it a moment ago? */
    used: () => !!door?.sessions.size,
    /** The engine has a new address after every start, and none while it is closed. */
    engine(at) {
      url = at || ''
      link?.at(url)
      asks?.at(url)
    },
    async close() {
      closed = true
      clearTimeout(timer)
      if (!door) return
      leave()
      asks.close()
      link.close()
      await door.close()
    },
    calls: {
      /** Everything that the settings page shows. While it is open it asks again and again. */
      async phone() {
        const first = Date.now() - looking > 6000
        looking = Date.now()
        if (first) pairing?.tidy()
        await list().catch((e) => (slip = e.message))
        if (first) await Promise.race([go(), pause(1500)])
        if (seen.step === 'ready' && Date.now() - lockAt > 10000) {
          lockAt = Date.now()
          void net.locked().then((on) => (lock = on), () => (lock = null))
        }
        return state()
      },
      async phoneSet(p) {
        if (typeof p?.phone === 'boolean' && p.phone !== options.phone) {
          options.phone = p.phone
          trouble = slip = ''
          require('../logger.cjs').logPhone({ what: p.phone ? 'on' : 'off' })
          if (!p.phone) await off()
        }
        // The person read this name on the page and agreed to it, so it has to be the one that is shown there.
        if (typeof p?.phoneHost === 'string' && p.phoneHost === seen.name) options.phoneHost = p.phoneHost
        if (typeof p?.phoneGuard === 'boolean') options.phoneGuard = p.phoneGuard
        host.stay?.set(p || {})
        host.save()
        await go()
        return state()
      },
      /** A new code to scan: the page's address with a secret behind it that the browser never sends anywhere by itself. */
      phonePair() {
        if (!owner || way?.state !== 'open') throw Error('Wait until the page is open in your private network.')
        const code = pairing.start(), { qr } = require('./qr.cjs')
        return { rows: qr('https://' + owner.name + ':' + owner.port + '/#pair=' + code), ...state() }
      },
      phonePairStop() {
        pairing?.stop()
        return state()
      },
      async phoneDrop(id) {
        const kept = await list(), phone = kept.phones.find((p) => p.id === id)
        if (!phone) return state()
        if (!(await host.confirm('Sign out “' + phone.name + '”?', 'It cannot open your chats any more, from this moment on. To connect it again, scan a new code.', 'Sign out'))) return state()
        door?.shut(id)
        await kept.drop(id)
        kept.note('removed', phone)
        return state()
      },
      phoneOpen(what) {
        if (what === 'yes' && way?.link) return host.outside(way.link)
        if (Object.hasOwn(LINKS, what)) return host.outside(LINKS[what])
      },
    },
  }
}
module.exports = { desk, parts, CHOICES, LINKS, PAGE }
