'use strict'
// Installs, repairs and updates FinalCommand. install.ps1 starts this file and shows what it reports.
// Everything comes from its maker's own address, and every file is checked against the list in parts.json.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), dns = require('node:dns'), zlib = require('node:zlib')
const { spawn } = require('node:child_process')
const { unzip, untar, wheel, clean, patient, forget, each } = require('./unpack.cjs')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const gb = (n) => (n >= 995e6 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB')
class Problem extends Error { constructor(why, help) { super(why); this.help = help } }

const DRIVE = {
  ENOSPC: ['The drive is full.', 'Please free up some space, then try again. What is already here is kept.'],
  EROFS: ['This drive cannot be written to.', 'Remove its write protection or choose another drive.'],
  EIO: ['The drive does not answer properly.', 'Plug it in again or use another USB port, then try again.'],
  ENOENT: ['A file vanished while it was being installed.', 'If the drive was unplugged, plug it in again. An antivirus program may also have removed the file. Then try again.'],
  EACCES: ['Windows does not allow writing to this folder.', 'Choose a folder of your own, or allow FinalCommand in your antivirus program, then try again.'],
}
DRIVE.EPERM = DRIVE.EBUSY = DRIVE.EACCES
DRIVE.ENXIO = DRIVE.ENODEV = DRIVE.EIO

async function hashOf(file, kind, into) {
  const h = into || crypto.createHash(kind)
  for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 21 })) h.update(c)
  return h
}
// What a whole file looks like: its length and a short sum of its content.
async function seal(file) {
  const { size } = await fs.promises.stat(file)
  if (size < 1 << 22) return [size, zlib.crc32(await fs.promises.readFile(file))]
  let crc = 0
  for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 21 })) crc = zlib.crc32(c, crc)
  return [size, crc]
}
const OURS = /^(?:app|docs|setup|scripts)\/[^:]+$/
class Setup {
  constructor(o) {
    Object.assign(this, { pause: 700, tries: 100, silence: 45000, say: () => {}, cards: 'all', wide: 14 }, o)
    this.work = path.join(this.root, '.setup')
    this.note = path.join(this.root, 'setup', 'installed.json')
    this.parts = this.list.parts.filter((p) => !p.only || this.cards === 'all' || p.only === this.cards)
    this.state = new Map()
    this.flying = new Map()
    this.got = 0
    this.opened = 0
    this.missed = []
    this.prepared = []
    this.journal = path.join(this.work, 'swap.json')
    try { this.version = JSON.parse(fs.readFileSync(path.join(this.source, 'app', 'version.json'), 'utf8')).version } catch {}
    this.version ||= '1'
  }
  read() {
    try { const x = JSON.parse(fs.readFileSync(this.note, 'utf8')); return x && typeof x.parts === 'object' ? x : { parts: {} } } catch { return { parts: {} } }
  }
  write() {
    fs.mkdirSync(path.dirname(this.note), { recursive: true })
    fs.writeFileSync(this.note + '.new', JSON.stringify(this.have))
    fs.renameSync(this.note + '.new', this.note)
  }
  print(p) {
    return crypto.createHash('sha256').update(JSON.stringify([p.to, p.brand, p.write, p.files.map((f) => [f.url, f.sha256 || f.sri, f.unpack, f.to, f.as, f.exe])])).digest('hex').slice(0, 24)
  }
  // A part is complete if it is the wanted version and none of its files is missing or cut short.
  // Antivirus programs like to take single files away, so this looks at each one.
  // A bad drive or a power cut can also spoil the content and keep the length. Reading everything takes
  // a while, so an update leaves that out. Older notes hold only the length.
  async whole(p) {
    const h = this.have.parts[p.id]
    if (h?.print !== this.print(p)) return false
    let ok = true
    await each(Object.entries(h.files), 32, async ([f, want]) => {
      const file = path.join(this.root, p.to, f), [size, crc] = [].concat(want)
      if (ok && !(await fs.promises.stat(file).then(async (s) => s.size === size && (this.update || crc === undefined || (await seal(file))[1] === crc), () => false))) ok = false
    })
    return ok
  }
  where(f) { return path.join(this.work, 'files', crypto.createHash('sha256').update(f.url).digest('hex').slice(0, 32)) }
  tick(now) {
    const t = Date.now()
    if (!now && t - (this.told || 0) < 150) return
    this.told = t
    const all = this.total || 1, share = Math.round(Math.min(1, (this.got + this.opened * 0.3) / (all * 1.3)) * 1e6) / 1e6
    // The speed of the last seconds. A longer look back makes the remaining time calmer.
    this.track = [...(this.track || []).filter((x) => t - x[0] < 12000), [t, this.got, share]]
    const [a] = this.track, s = (t - a[0]) / 1000, near = this.track.find((x) => t - x[0] < 3000) || a
    const speed = t - near[0] > 400 ? ((this.got - near[1]) * 1000) / (t - near[0]) : 0
    const left = s > 4 && share > a[2] ? ((1 - share) * s) / (share - a[2]) : 0
    this.say({ e: 'tick', share, got: this.got, total: all, speed: Math.max(0, speed), left, offline: !!this.offline, parts: Object.fromEntries([...this.state].map(([id, x]) => [id, [x.phase, Math.min(1, x.got / (x.total || 1))]])) })
  }
  async run() {
    // An update that was cut off, for example by a power cut, is taken back first.
    await this.undo()
    this.origin()
    this.have = this.read()
    fs.mkdirSync(path.join(this.work, 'files'), { recursive: true })
    this.say({ e: 'step', text: !this.have.app ? 'Getting ready' : this.update ? 'Checking what is already here' : 'Checking every program file. This can take a few minutes.' })
    // A changed file that is no longer ours has to become the maker's again.
    for (const n of this.have.own || []) if (n.startsWith('runtime/') && !fs.existsSync(path.join(this.source, n))) for (const q of this.parts) if (n.startsWith(q.to + '/')) delete this.have.parts[q.id]
    const todo = []
    for (const p of this.parts) {
      const total = p.files.reduce((n, f) => n + f.size, 0), ok = await this.whole(p)
      this.state.set(p.id, { phase: ok ? 'done' : 'wait', got: 0, total })
      if (!ok) todo.push(p)
    }
    this.total = todo.reduce((n, p) => n + p.files.reduce((a, f) => a + f.size, 0), 0)
    const here = todo.flatMap((p) => p.files).reduce((n, f) => { const w = this.where(f); return n + (fs.existsSync(w) ? f.size : fs.existsSync(w + '.part') ? fs.statSync(w + '.part').size : 0) }, 0)
    this.say({ e: 'plan', parts: this.parts.map((p) => ({ id: p.id, name: p.name, size: this.state.get(p.id).total, done: this.state.get(p.id).phase === 'done' })), total: this.total, here, update: !!this.have.app })
    // The packages go away as soon as they are unpacked, so only the largest few lie beside the result.
    const need = todo.reduce((n, p) => n + p.room, 0) + Math.min(this.total, 1e9) - here * 0.5 + 1.4e9, free = await this.free()
    if (todo.length && free < need) throw new Problem(`This drive has ${gb(free)} free, and FinalCommand needs ${gb(need)}.`, `Please free up about ${gb(need - free)} or choose another drive.`)
    if (!this.have.app) { await this.closed(); await this.allowed() }
    await this.fetchAll(todo)
    if (this.have.app) await this.swap()
    else {
      this.say({ e: 'step', text: 'Putting everything in place' })
      await this.app()
      await this.program()
      this.say({ e: 'step', text: 'Checking that everything works' })
      await this.check()
    }
    // The new version is in place. A file that a virus scan still holds does not undo that, and the app clears it later.
    for (const d of ['files', 'new', 'old', 'gone']) await patient(() => fs.promises.rm(path.join(this.work, d), { recursive: true, force: true }), 5).catch(() => {})
    if (todo.length) {
      this.say({ e: 'step', text: 'Making it start quickly' })
      await this.quick()
    }
    this.have.app = this.version
    this.write()
    this.say({ e: 'done', fresh: todo.length, missed: this.missed })
  }
  // Where this version comes from. The note is one more file of the app, so it changes places and goes back together with the rest.
  origin() {
    if (!this.branch) return
    fs.mkdirSync(path.join(this.source, 'setup'), { recursive: true })
    fs.writeFileSync(path.join(this.source, 'setup', 'build.json'), JSON.stringify({ branch: ['testing', 'main'].includes(this.branch) ? 'testing' : 'release', commit: /^[0-9a-f]{40}$/.test(this.commit) ? this.commit : '' }))
  }
  async free() { const s = await fs.promises.statfs(this.root); return s.bavail * s.bsize }
  // Windows locks the files of a running program.
  async closed() {
    const exe = path.join(this.root, 'runtime', 'desktop', 'FinalCommand.Desktop.exe')
    for (let told = false; ; await wait(700)) {
      try { if (fs.existsSync(exe)) fs.closeSync(fs.openSync(exe, 'r+')); return } catch (e) {
        if (!/^(?:EBUSY|EPERM|EACCES|ETXTBSY)$/.test(e.code)) throw e
        if (!told) this.say({ e: 'step', text: this.update ? 'FinalCommand restarts as soon as your current job is done' : 'Please close FinalCommand. The setup goes on by itself.', ask: true })
        told = true
      }
    }
  }
  async fetchAll(todo) {
    // Large pieces first: they decide how long it takes. A few large ones and many small ones run side by side.
    const jobs = todo.flatMap((p) => p.files.map((f) => ({ p, f }))).sort((a, b) => b.f.size - a.f.size)
    const left = new Map(todo.map((p) => [p, p.files.length])), stop = new AbortController()
    let bad, chain = Promise.resolve()
    const fail = (e) => { bad ||= e; stop.abort() }
    // Some protection programs and networks refuse the security tools. The rest works without them.
    const miss = (p, x, e) => {
      if (p.need !== false || bad || stop.signal.aborted || e.code === 'ENOSPC') return fail(e)
      if (x.left) return
      this.got += x.total - x.got; this.opened += x.total
      x.left = true; x.phase = 'done'; x.got = x.total
      this.missed.push(p.name)
      this.say({ e: 'file', part: p.name, name: p.name, host: '', size: 0, note: 'left out: ' + plain(e)[0] })
      this.now(); this.tick(true)
    }
    const lane = async (pick) => {
      for (let j; !bad && (j = pick()); ) {
        const x = this.state.get(j.p.id)
        if (x.left) continue
        try {
          if (x.phase === 'wait') { x.phase = 'load'; this.now() }
          // Several parts share a package. It is loaded once, and the others wait for it.
          while (this.flying.has(j.f.url)) await this.flying.get(j.f.url).catch(() => {})
          if (bad) return
          const way = this.fetch(j, x, stop.signal).finally(() => this.flying.delete(j.f.url))
          this.flying.set(j.f.url, way)
          await way
          left.set(j.p, left.get(j.p) - 1)
          if (!left.get(j.p) && !x.left) chain = chain.then(() => bad || this.unpack(j.p, x)).catch((e) => miss(j.p, x, e))
        } catch (e) { miss(j.p, x, e) }
      }
    }
    await Promise.all([...Array.from({ length: 4 }, () => lane(() => jobs.shift())), ...Array.from({ length: this.wide - 4 }, () => lane(() => jobs.pop()))])
    await chain
    if (bad) throw bad
    this.tick(true)
  }
  // What the person reads while it runs. Which of the many packages it is does not matter to them.
  now() {
    const at = [...this.state.values()].map((x) => x.phase)
    if (!at.some((x) => x === 'load' || x === 'open')) return
    const text = at.includes('load') ? 'Downloading FinalCommand' : 'Setting it up'
    if (text !== this.line) this.say({ e: 'step', text: (this.line = text) })
  }
  async fetch({ p, f }, x, signal) {
    const to = this.where(f), part = to + '.part', kind = f.sri ? f.sri.split('-')[0] : 'sha256', host = new URL(f.url).hostname, name = decodeURIComponent(f.url.split('/').pop())
    let counted = 0
    const count = (n) => { this.got += n - counted; x.got += n - counted; counted = n; this.tick() }
    const right = (h) => (f.sri ? kind + '-' + h.digest('base64') === f.sri : !f.sha256 || h.digest('hex') === f.sha256)
    const row = (note) => this.say({ e: 'file', part: p.name, name, host, size: f.size, note })
    if (fs.existsSync(to)) {
      if (fs.statSync(to).size === f.size && right(await hashOf(to, kind))) { count(f.size); return row('already here, checked') }
      fs.rmSync(to, { force: true })
    }
    let fails = 0, wrong = 0, drive = 0
    for (;;) {
      signal.throwIfAborted()
      let at = 0, began = 0
      try {
        let h = crypto.createHash(kind)
        if (fs.existsSync(part)) {
          at = fs.statSync(part).size
          if (at > f.size) fs.truncateSync(part, (at = 0))
          count(at)
          if (at) h = await hashOf(part, kind, h)
        }
        began = at
        if (at < f.size) {
          const dead = new AbortController()
          let alarm
          const alive = () => { clearTimeout(alarm); alarm = setTimeout(() => dead.abort(Error('silent')), this.silence) }
          alive()
          let out
          try {
            const r = await fetch(this.mirror ? this.mirror + '/' + encodeURIComponent(f.url) : f.url, { headers: { 'user-agent': 'app-setup', 'accept-encoding': 'identity', ...(at && { range: `bytes=${at}-` }) }, signal: AbortSignal.any([signal, dead.signal]) })
            if (r.status !== 200 && r.status !== 206) { await r.body?.cancel().catch(() => {}); throw Object.assign(Error('answer ' + r.status), { status: r.status }) }
            if (at && r.status === 200) { at = 0; h = crypto.createHash(kind); count(0) }
            out = await fs.promises.open(part, at ? 'a' : 'w')
            for await (const c of r.body) {
              alive()
              if (this.offline) this.offline = false
              if (at + c.length > f.size) { at = f.size + 1; break }
              await out.write(c); h.update(c); at += c.length; count(at)
            }
          } finally { clearTimeout(alarm); await out?.close(); dead.abort() }
          if (at < f.size) throw Error('ended early')
        }
        if (at > f.size || !right(h)) {
          fs.rmSync(part, { force: true }); count(0)
          if (wrong++ > 1) throw new Problem(`${name} arrived damaged three times.`, `Something between this PC and ${host} changes the file, often an antivirus program or a company network. Try again later or on another network.`)
          continue
        }
        await patient(() => fs.promises.rename(part, to))
        return row(f.sha256 || f.sri ? 'checked' : 'here, its programs are checked next')
      } catch (e) {
        signal.throwIfAborted()
        if (e instanceof Problem) throw e
        if (e.code === 'ENOSPC') throw e
        if (DRIVE[e.code] && ++drive > 5) throw e
        const cause = String(e.cause?.code || '')
        if (/^CERT_(?:NOT_YET_VALID|HAS_EXPIRED)$/.test(cause)) throw new Problem('The date or time of this PC is probably wrong, so no website can prove who it is.', 'Set the clock in the Windows settings, then try again.')
        if (/CERT|UNABLE_TO|ERR_TLS/.test(cause) && fails > 2) throw new Problem(`The connection to ${host} is being changed on the way.`, 'An antivirus program or a company network reads along. Turn off its check of secure connections for the setup, or use another network.')
        if (this.proxy && !this.got && fails > 5) throw new Problem('This network blocks the downloads or wants a sign-in first.', 'Sign in to the network in your browser, or use another network, then try again.')
        if ([401, 403, 404, 410, 451].includes(e.status) && ++fails > 4) throw new Problem(`${host} no longer hands out ${name}.`, 'Your network may block it. Try another network. If it stays like this, the setup needs an update: start it again tomorrow.')
        fails = at > began + 2e6 ? 1 : fails + 1
        if (fails > this.tries) throw new Problem((await dns.promises.lookup(host).then(() => true, () => false)) ? `${host} does not answer.` : 'This PC has no internet connection right now.', `${gb(this.got)} of ${gb(this.total)} are kept. Try again when the connection is back, and it goes on from there.`)
        if (fails > 1) { this.offline = true; this.tick(true) }
        await wait(Math.min(20000, this.pause * 2 ** Math.min(6, fails - 1)))
      }
    }
  }
  async unpack(p, x) {
    x.phase = 'open'; this.now(); this.tick(true)
    const home = path.join(this.root, p.to), fresh = path.join(this.work, 'new', p.id), files = {}, twice = new Set()
    await patient(() => fs.promises.rm(fresh, { recursive: true, force: true }))
    forget()
    const add = (list) => { for (const [f, whole] of list) { const n = path.relative(fresh, f).replace(/\\/g, '/'); if (n in files) twice.add(n); files[n] = whole } }
    // Small packages can be opened side by side, large ones one after the other.
    await each(p.files, 6, async (f) => {
      const from = this.where(f), dir = path.join(fresh, f.to || '.')
      try {
        if (f.unpack === 'zip') add(await unzip(from, (n) => path.join(dir, n)))
        else if (f.unpack === 'wheel') add(await unzip(from, wheel(dir, f.base ? fresh : dir, f.exe)))
        else if (f.unpack === 'pick') add(await (/gz$/.test(f.url) ? untar : unzip)(from, (n) => { const b = n.split('/').pop(); return f.pick.includes(b.toLowerCase()) ? path.join(dir, b.toLowerCase()) : '' }, undefined, 0))
        else if (f.unpack === 'tgz') add(await untar(from, (n) => (!f.only || n.startsWith(f.only) ? path.join(dir, n) : '')))
        else {
          const to = path.join(fresh, clean(f.as))
          await fs.promises.mkdir(path.dirname(to), { recursive: true })
          await patient(() => fs.promises.copyFile(from, to))
          add([[to, await seal(to)]])
        }
      } catch (e) {
        // A package that passed its check but cannot be read would fail for ever if it stayed.
        if (!DRIVE[e.code]) fs.rmSync(from, { force: true })
        throw e
      }
      for (const [n, want] of Object.entries(f.inside || {})) {
        const file = path.join(dir, n), ok = fs.existsSync(file) && (await hashOf(file, 'sha256')).digest('hex') === want
        if (ok) this.say({ e: 'file', part: p.name, name: n.split('/').pop(), host: new URL(f.url).hostname, size: fs.statSync(file).size, note: 'checked' })
        else { fs.rmSync(from, { force: true }); throw new Problem(`${p.name} is not the version that belongs to FinalCommand.`, 'Nothing of it was installed. Try again. If it stays like this, the setup needs an update.') }
      }
      this.opened += f.size; this.tick()
    })
    // Two packages brought the same file. Only the drive knows which one came last.
    for (const n of twice) files[n] = await seal(path.join(fresh, n))
    for (const [n, text] of Object.entries(p.write || {})) { fs.writeFileSync(path.join(fresh, n), text); files[n] = await seal(path.join(fresh, n)) }
    if (p.done) { fs.writeFileSync(path.join(fresh, p.done), ''); files[p.done] = [0, 0] }
    if (p.brand) {
      const from = path.join(fresh, p.brand), to = path.join(fresh, p.check)
      require('./brand.cjs').brand(from, to, path.join(this.source, 'app', 'mark.ico'), 'FinalCommand', '1.0.0')
      fs.rmSync(from); delete files[p.brand]; files[p.check] = await seal(to)
    }
    if (!(p.check in files)) throw new Problem(`${p.name} arrived without its main file.`, 'Try again. If it stays like this, the setup needs an update.')
    // An update only gets everything ready here. All parts change places together at the end.
    if (this.have.app) {
      for (const n of this.over(p.to, fresh)) files[n] = await seal(path.join(fresh, n))
      this.prepared.push({ p, files })
      x.phase = 'done'; x.got = x.total; this.line = ''; this.now(); this.tick(true)
      return
    }
    // The old version stays until the new one is complete, so a power cut never leaves half a part.
    delete this.have.parts[p.id]
    if (fs.existsSync(home)) this.write()
    if (p.beside) for (const n of Object.keys(files)) { await fs.promises.mkdir(path.dirname(path.join(home, n)), { recursive: true }); await patient(() => fs.promises.rename(path.join(fresh, n), path.join(home, n))) }
    else {
      const old = path.join(this.work, 'new', p.id + '.old')
      await patient(() => fs.promises.rm(old, { recursive: true, force: true }))
      await fs.promises.mkdir(path.dirname(home), { recursive: true })
      if (fs.existsSync(home)) await patient(() => fs.promises.rename(home, old))
      await patient(() => fs.promises.rename(fresh, home))
      await patient(() => fs.promises.rm(old, { recursive: true, force: true })).catch(() => {})
    }
    // Our own changes lie over the makers' files. They have their own sizes.
    for (const n of this.over(p.to)) files[n] = await seal(path.join(home, n))
    this.have.parts[p.id] = { print: this.print(p), files }
    this.write()
    for (const f of p.files) if (!this.shared(f, p)) fs.rmSync(this.where(f), { force: true })
    x.phase = 'done'; x.got = x.total; this.line = ''; this.now(); this.tick(true)
  }
  shared(f, p) { return this.parts.some((q) => q !== p && this.state.get(q.id).phase !== 'done' && q.files.some((g) => g.url === f.url)) }
  under(dir) {
    const out = [], walk = (d, at) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.name !== '.git') e.isDirectory() ? walk(path.join(d, e.name), at + e.name + '/') : out.push(at + e.name) }
    if (fs.existsSync(dir)) walk(dir, '')
    return out
  }
  over(to, into = path.join(this.root, to)) {
    const from = path.join(this.source, to), list = this.under(from)
    for (const n of list) { const file = path.join(into, n); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(path.join(from, n), file) }
    return list
  }
  // The new version takes the place of the old one in one go. The journal says what belongs where,
  // so a failed check or a power cut leads back to the version that worked.
  async swap() {
    const list = this.under(this.source), had = new Set(this.have.own || []), now = new Set(list), units = []
    this.mine(list)
    for (const { p, files } of this.prepared) {
      const from = '.setup/new/' + p.id
      if (p.to === 'runtime/harness') fs.copyFileSync(this.node, path.join(this.root, from, 'node.exe'))
      if (p.beside) for (const n of Object.keys(files)) units.push({ to: p.to + '/' + n, from: from + '/' + n })
      else units.push({ to: p.to, from })
    }
    const fresh = (n) => this.prepared.some(({ p }) => n.startsWith(p.to + '/'))
    const same = (a, b) => fs.existsSync(b) && fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b))
    for (const n of list) if (!fresh(n) && !same(path.join(this.source, n), path.join(this.root, n))) units.push({ to: n, copy: path.join(this.source, n) })
    for (const n of had) if (!now.has(n) && OURS.test(n) && !n.includes('..')) units.push({ to: n })
    if (!fresh('runtime/harness/node.exe') && !same(this.node, path.join(this.root, 'runtime/harness/node.exe'))) units.push({ to: 'runtime/harness/node.exe', copy: this.node })
    units.push({ to: 'FinalCommand.exe', keep: true })
    for (const u of units) u.was = fs.existsSync(path.join(this.root, u.to))
    const ready = path.join(this.work, 'ready')
    const taken = () => { if (fs.existsSync(this.journal)) throw new Problem('Another setup of FinalCommand is still at work.', 'Please wait until it is done, then try again.') }
    taken()
    fs.writeFileSync(ready, String(process.pid))
    try { await this.closed() } finally { fs.rmSync(ready, { force: true }) }
    this.say({ e: 'last' })
    this.say({ e: 'step', text: 'Putting everything in place' })
    // The notes for the way back are never written over: they belong to whoever is moving files.
    taken()
    const old = path.join(this.work, 'old'), at = (n) => path.join(this.root, n)
    fs.rmSync(old, { recursive: true, force: true }); fs.mkdirSync(old, { recursive: true })
    fs.writeFileSync(this.journal + '.new', JSON.stringify({ pid: process.pid, time: Date.now(), have: this.have, units: units.map(({ to, was }) => ({ to, was })) }), { flush: true })
    fs.renameSync(this.journal + '.new', this.journal)
    const before = structuredClone(this.have)
    try {
      for (const [i, u] of units.entries()) {
        const aside = path.join(old, String(i))
        if (u.was && u.keep) { fs.copyFileSync(at(u.to), aside + '.new'); fs.renameSync(aside + '.new', aside) }
        else if (u.was) await this.move(at(u.to), aside)
        if (u.from || u.copy) fs.mkdirSync(path.dirname(at(u.to)), { recursive: true })
        if (u.from) await this.move(at(u.from), at(u.to))
        else if (u.copy) fs.copyFileSync(u.copy, at(u.to))
      }
      for (const { p, files } of this.prepared) this.have.parts[p.id] = { print: this.print(p), files }
      for (const n of list) for (const q of this.parts) if (n.startsWith(q.to + '/') && this.have.parts[q.id]) this.have.parts[q.id].files[n.slice(q.to.length + 1)] = await seal(at(n))
      this.have.own = list
      await this.program()
      this.say({ e: 'step', text: 'Checking that everything works' })
      await this.check()
    } catch (e) {
      this.say({ e: 'step', text: 'Putting the version from before back' })
      await this.undo()
      this.have = before
      const [why, help] = /^(?:EPERM|EBUSY|EACCES|ENOTEMPTY)$/.test(e?.code) ? ['Another program is using FinalCommand right now.', 'Close open terminals and folders of FinalCommand, then try again.'] : e.start ? ['The new version did not start properly, so it was not kept.', 'You can carry on as usual and try the update again later.'] : plain(e)
      throw Object.assign(new Problem(why, help), { back: true, cause: e })
    }
    this.have.app = this.version
    this.write()
    fs.rmSync(this.journal, { force: true })
  }
  move(from, to) { return patient(() => fs.promises.rename(from, to)) }
  // Goes back to the version from before. It can itself be cut off and started again.
  async undo() {
    let log
    try { log = JSON.parse(fs.readFileSync(this.journal, 'utf8')) } catch { return false }
    for (const [i, u] of [...log.units.entries()].reverse()) {
      const aside = path.join(this.work, 'old', String(i)), to = path.join(this.root, u.to), gone = path.join(this.work, 'gone', i + '-' + process.pid)
      if (u.was && !fs.existsSync(aside)) continue
      // A program that runs right now cannot be deleted, but it can be moved out of the way.
      if (fs.existsSync(to)) {
        fs.mkdirSync(path.dirname(gone), { recursive: true })
        await this.move(to, gone)
      }
      if (u.was) await this.move(aside, to)
    }
    this.have = log.have
    this.write()
    fs.rmSync(this.journal, { force: true })
    for (const d of ['old', 'gone']) await fs.promises.rm(path.join(this.work, d), { recursive: true, force: true }).catch(() => {})
    return true
  }
  mine(list) {
    if (list.some((n) => /^(?:data|workspace|models|logs|exports|backups)\//.test(n))) throw new Problem('The package of the app holds folders that belong to you.', 'Nothing was changed. Please report this.')
  }
  // The app itself. Chats, projects, models and settings lie in other folders and are never touched.
  async app() {
    const list = this.under(this.source)
    this.mine(list)
    for (const n of list) {
      const to = path.join(this.root, n)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(path.join(this.source, n), to)
      for (const q of this.parts) if (n.startsWith(q.to + '/') && this.have.parts[q.id]) this.have.parts[q.id].files[n.slice(q.to.length + 1)] = await seal(to)
    }
    const kept = new Set(list)
    for (const n of this.have.own || []) if (!kept.has(n) && OURS.test(n) && !n.includes('..')) fs.rmSync(path.join(this.root, n), { force: true })
    this.have.own = list
    const node = path.join(this.root, 'runtime', 'harness', 'node.exe')
    if (!fs.existsSync(node) || fs.statSync(node).size !== fs.statSync(this.node).size) fs.copyFileSync(this.node, node)
    this.write()
  }
  exec(file, args, more = {}) {
    return new Promise((done) => {
      let p
      // Windows refuses a damaged program at once, before there is a process.
      try { p = spawn(file, args, { cwd: this.root, windowsHide: true, ...more }) } catch (e) { return done({ code: -1, out: e.message, e }) }
      let out = ''
      const alarm = setTimeout(() => p.kill(), 90000)
      for (const s of [p.stdout, p.stderr]) s.on('data', (c) => { out = (out + c).slice(-4000) })
      p.on('error', (e) => { clearTimeout(alarm); done({ code: -1, out: e.message, e }) })
      p.on('close', (code) => { clearTimeout(alarm); done({ code, out }) })
    })
  }
  // Some PCs let only known programs run. That is tried with a tiny one first, before gigabytes are downloaded for nothing.
  async allowed() {
    const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), code = path.join(this.work, 'try.cs'), exe = path.join(this.work, 'try.exe')
    fs.writeFileSync(code, 'class Try { static int Main() { return 7; } }')
    const made = await this.exec(csc, ['/nologo', '/target:winexe', '/platform:x64', '/out:' + exe, code])
    const ran = made.code || !fs.existsSync(exe) ? made : await this.exec(exe, [])
    for (const x of [code, exe]) await patient(() => fs.promises.rm(x, { force: true })).catch(() => {})
    if (ran.code === 7) return
    const smart = (await this.exec(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', '(Get-MpComputerStatus).SmartAppControlState'])).out.trim()
    if (/^on$/i.test(smart)) throw new Problem('Smart App Control is on in this Windows. It only lets programs run that are signed or well known, and FinalCommand is not signed yet.', 'Nothing was downloaded. Windows cannot make an exception for one program. You can turn it off for the whole PC in Windows Security, App & browser control. Read the note there first, since some versions of Windows cannot turn it on again without a reset.')
    throw new Problem('This Windows does not let new programs run.', 'Nothing was downloaded. This is usual on company PCs with strict rules, or if an antivirus program is very strict. Allow this folder there, then try again: ' + this.root)
  }
  // The small start program is made here with the tool that every Windows has, so nothing unknown is downloaded.
  async program() {
    const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), exe = path.join(this.root, 'FinalCommand.exe')
    const text = fs.readFileSync(path.join(this.root, 'app', 'Launcher.cs')), print = crypto.createHash('sha256').update(text).digest('hex').slice(0, 24)
    if (this.have.start === print && fs.existsSync(exe)) return
    const fresh = path.join(this.work, 'FinalCommand.exe')
    const r = await this.exec(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize', '/win32icon:' + path.join(this.root, 'app', 'mark.ico'), '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/out:' + fresh, path.join(this.root, 'app', 'Launcher.cs')])
    if (r.code || !fs.existsSync(fresh)) throw new Problem('Windows did not let the setup create the start program.', 'This is usual on company PCs with strict rules, or if an antivirus program removed it. Allow FinalCommand there, then try again.')
    await patient(() => fs.promises.rename(fresh, exe))
    this.have.start = print
  }
  // Python reads its libraries much faster once it has prepared them. The app never writes there itself, so it happens here.
  // Files that cannot be prepared (examples for old versions) are only slower, so the result does not matter.
  async quick() {
    const at = (...p) => path.join(this.root, 'runtime', ...p)
    const work = [['python', at('python', 'Lib'), at('science'), at('research')], [path.join('integrations', 'py'), at('integrations', 'py', 'Lib')], [path.join('integrations', 'symbols'), at('integrations', 'symbols', 'Lib')]]
    for (const [p, ...dirs] of work) {
      const exe = at(p, 'python.exe'), there = dirs.filter((d) => fs.existsSync(d))
      if (fs.existsSync(exe) && there.length) await this.exec(exe, ['-I', '-m', 'compileall', '-qq', '-j', '0', ...there])
    }
  }
  // A program file that was damaged or released with a mistake would keep the app from opening.
  readable() {
    for (const n of this.have.own || []) {
      const file = path.join(this.root, n)
      if (!/^app\/[^/]+\.(?:c?js|json)$/.test(n)) continue
      const text = fs.readFileSync(file, 'utf8')
      try { n.endsWith('.json') ? JSON.parse(text) : new vm.Script(n.endsWith('.cjs') ? '(function(exports,require,module,__filename,__dirname){' + text.replace(/^#!.*/, '') + '\n})' : text) } catch (e) {
        throw new Problem('This version has a mistake in it and would not open.', 'Please try again later. A corrected version usually follows soon.')
      }
    }
  }
  async check() {
    this.readable()
    const at = (...p) => path.join(this.root, 'runtime', ...p), env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    const tests = [
      ['The app window', at('desktop', 'FinalCommand.Desktop.exe'), ['-p', '1'], { env }],
      ['The AI engine', at('cpu', 'llama-server.exe'), ['--version']],
      ['Python', at('python', 'python.exe'), ['-c', 'import numpy, pandas, openpyxl, docx, pypdf']],
      ['The document tools', at('integrations', 'py', 'python.exe'), ['-c', 'import markitdown, tesserocr']],
      ['Git', at('git', 'cmd', 'git.exe'), ['--version']],
      ['The files', at('harness', 'node.exe'), ['-e', OWN_FILES]],
    ]
    const bad = (await Promise.all((this.tests || tests).map(async ([name, ...t]) => ({ name, ...(await this.exec(...t)) })))).filter((r) => r.code)
    for (const b of bad) this.say({ e: 'file', part: 'Check', name: b.name, host: '', size: 0, note: 'failed: ' + b.out.trim().split('\n').slice(-1)[0].slice(0, 160) })
    if (bad.length) throw Object.assign(new Problem(`${bad.map((b) => b.name).join(', ')} did not start on this PC.`, 'An antivirus program may have stopped it. Allow the FinalCommand folder there, then try again.'), { start: true })
  }
}
// Only what the setup brings. A model that was deleted, or that lies on a drive that is not connected, never stops an update.
const OWN_FILES = "require('./app/doctor.cjs').inspect({models:false}).then((r)=>{const b=r.checks.filter((c)=>!c.ok&&c.label!=='Drive').map((c)=>c.label);if(b.length){console.log(b.join(', '));process.exit(1)}})"
const plain = (e) => (e instanceof Problem ? [e.message, e.help] : DRIVE[e?.code] || ['Something unexpected stopped the setup.', 'Please try again. It goes on where it stopped.'])
module.exports = { Setup, Problem, plain, OWN_FILES }

if (require.main === module) {
  const { undo, ...o } = JSON.parse(process.env.FC_SETUP), say = (x) => process.stdout.write(JSON.stringify(x) + '\n')
  const s = new Setup({ ...o, node: process.execPath, source: path.resolve(__dirname, '..'), list: require('./parts.json'), say })
  process.stdout.on('error', () => {})
  // A swap that never ended is taken back. Whoever asks for it holds the lock, so no other setup is at work here.
  if (undo) {
    s.undo().then(() => process.exit(0), () => process.exit(2))
    return
  }
  // The window went away: stop, and keep what is there for the next time. The last few seconds are always finished.
  process.stdin.on('end', () => { if (!fs.existsSync(s.journal)) process.exit(3) }).resume()
  s.run().then(() => process.exit(0), (e) => {
    const [why, help] = plain(e)
    say({ e: 'problem', why, help, back: !!e.back, detail: e instanceof Problem ? (e.back ? String(e.cause?.message || '') : '') : String(e?.stack || e).slice(0, 900) })
    process.exit(2)
  })
}
