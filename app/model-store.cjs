'use strict'
// Brings a model onto this drive: download with checksum, register, load, short test. One at a time.
// A stopped download goes on where it was, also after the app was closed.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const finder = require('./model-find.cjs')
const { gb, Problem } = finder
const KEEP = 2e9 // The drive is never filled to the last byte.
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const clean = (name) =>
  path.basename(name).normalize('NFC').replace(/[^\p{L}\p{N}()_+ .-]/gu, '-').replace(/^[^\p{L}\p{N}_]+/u, '').replace(/^mmproj/i, 'model-mmproj')
const PIECE = /-\d{5}-of-\d{5}\.gguf$/i
// Some pages call every file just "model.gguf" or "Q4_K_M.gguf". On this drive the name has to tell which model it is.
function fileNames(offer) {
  const taken = offer.files.map((f) => clean(f.path))
  const bare = taken[0].replace(PIECE, '').replace(/\.gguf$/i, '')
  const plain = /^(?:model|ggml-model|weights|main)?[-_.]?(?:(?:UD-)?I?Q\d\w*|B?F\d\d|MXFP4)?$/i.test(bare)
  const lead = plain ? clean(offer.name).replace(/ /g, '-') + (/^[-_.]/.test(bare) ? '' : '-') : ''
  return taken.map((n) => (lead + n).slice(-190))
}
const place = (j) =>
  j?.place === 'card' ? 'It fits on the graphics card.' : j?.place === 'both' ? 'It shares the work between graphics card and normal memory.' : j?.place === 'slow' ? 'It is larger than the graphics memory, so answers will be slow.' : j?.place === 'processor' ? 'It runs on the processor.' : ''
const time = (s) => (s < 60 ? 'less than a minute' : s < 5400 ? Math.round(s / 60) + (s < 90 ? ' minute' : ' minutes') : (s / 3600).toFixed(1) + ' hours')

// Two gigabytes stay free for Windows, so that is part of what has to be made free.
const short = (what, need, room) => `${what} ${gb(need)}, and this drive has ${gb(Math.max(0, room))} free. Please free up about ${gb(Math.max(1e8, need + KEEP - room))} (2 GB stay free for Windows), then ask again.`
// The unfinished files that a download works with.
const pieces = (o) => [...o.files.map((f) => f.as), ...(o.eyes ? ['eyes-' + o.eyes.sha256.slice(0, 16)] : [])].map((n) => n + '.part')
// The models of the app that is installed on this PC, seen from another copy of it, such as one for testing. Windows knows where it lies.
function installed(root) {
  return new Promise((done) => {
    if (process.platform !== 'win32') return done('')
    require('node:child_process').execFile('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FinalCommand', '/v', 'InstallLocation'], { windowsHide: true, timeout: 3000, encoding: 'utf8' }, (e, out) => {
      const at = /InstallLocation\s+REG_SZ\s+(.+?)\s*$/m.exec(e ? '' : out)?.[1]
      done(at && path.isAbsolute(at) && path.resolve(at).toLowerCase() !== path.resolve(root).toLowerCase() ? path.join(at, 'models') : '')
    })
  })
}
class Store {
  constructor({ library, dir = library.dir, notes, hardware, options = () => ({}), changed = () => {}, use, free, near = () => '' }) {
    Object.assign(this, { library, dir, notes, hardware, options, changed, use, near })
    this.free = free || (async () => { const s = await fs.promises.statfs(fs.existsSync(dir) ? dir : path.dirname(dir)); return s.bavail * s.bsize })
    this.state = null
    this.last = null
  }
  tell(more) {
    this.state = more && { ...this.state, ...more }
    const now = Date.now()
    if (more?.phase || !more || now - (this.told || 0) > 400) {
      this.told = now
      this.changed(this.state)
    }
  }
  get working() {
    return !!this.job
  }
  // What would be installed, with everything a person needs to decide.
  async offer(want) {
    const x = await finder.find(want, await this.hardware(), this.options())
    return x.choices ? { choices: x.choices } : this.dress(x)
  }
  async dress(x) {
    if (x.judged && !x.judged.ok) {
      if (x.judged.engine) throw new Problem(`${x.name} is of the type "${x.judged.engine}", which this app cannot run. It runs language models that write text, not ones that only make sound, pictures or search lists.`)
      const need = `${x.name} needs about ${gb((x.judged.need || x.size / 1048576) * 1048576)} of memory, and this PC has ${x.judged.have ? 'about ' + gb(x.judged.have * 1048576) : 'less'} free${x.judged.have ? ' for it' : ''}.`
      if (!x.instead) throw new Problem(need + ' A smaller model fits. Say "install the best model for this PC" and I choose one.')
      x = { ...x.instead, note: need + ` ${x.instead.name} is a smaller relative that fits.`, other: true }
    }
    const names = fileNames(x)
    const files = x.files.map((f, i) => ({ url: f.url, size: f.size, sha256: f.sha256 || '', as: names[i] }))
    const here = this.known(files)
    const eyes = x.eyes && !this.sees(here) ? { url: x.eyes.url, size: x.eyes.size, sha256: x.eyes.sha256 } : null
    const o = { id: crypto.randomUUID(), place: x.judged?.place || '', name: x.name, quant: x.quant, repo: x.repo && x.site !== 'ollama' ? x.repo : '', from: x.from, page: x.site === 'huggingface' ? 'https://huggingface.co/' + x.repo : '', files, eyes, size: x.size, total: here && eyes ? eyes.size : x.size + (eyes?.size || 0), about: x.about || '', note: [x.note, here && eyes && 'This model is already on this drive. Only the part that reads pictures is missing.'].filter(Boolean).join(' '), fit: place(x.judged), slow: x.judged?.place === 'slow', moe: x.moe, other: !!x.other, checked: files.every((f) => f.sha256), here }
    const room = await this.free()
    const left = this.partly((here ? [] : files).concat(eyes ? [{ ...eyes, as: 'eyes-' + eyes.sha256.slice(0, 16) }] : []))
    if (o.eyes && o.total - left + KEEP > room) {
      o.eyes = null
      o.total = o.size
      o.note = (x.note ? x.note + ' ' : '') + 'This drive has no room for the part that reads pictures, so this model cannot look at any.'
    }
    if (!here && o.total - left + KEEP > room) o.full = short(x.name + ' takes', o.total - left, room)
    if (!here) o.full = this.library.blocked() || o.full
    o.near = !here && (await Promise.all([...files, ...(o.eyes ? [o.eyes] : [])].map((f) => this.twin(f)))).every(Boolean)
    return o
  }
  // The same file in the models folder of the installed app. The size finds it, and the checksum is compared while it is copied.
  async twin(f) {
    if (!f.size || !f.sha256 || f.local) return ''
    try {
      const dir = await this.near()
      for (const n of dir ? fs.readdirSync(dir) : []) {
        const file = path.join(dir, n), info = /\.gguf$/i.test(n) && fs.lstatSync(file)
        if (info && info.isFile() && info.size === f.size) return file
      }
    } catch {} // Then it is downloaded.
    return ''
  }
  // A file that is already somewhere on this PC. It is copied, so the original stays as it is.
  async local(file) {
    const { parts, inspect, unfit } = require('./model-weights.cjs')
    if (typeof file !== 'string' || !path.isAbsolute(file) || !/\.gguf$/i.test(file)) throw new Problem('Please choose a file in the GGUF format.')
    const all = parts(file), missing = all.filter((p) => !fs.existsSync(p))
    if (missing.length) throw new Problem(`This model comes in ${all.length} files. Missing: ${missing.map((p) => path.basename(p)).slice(0, 3).join(', ')}.`)
    const w = inspect(file)
    if (!w) throw new Problem('This file is not a complete model in the GGUF format. The download may have ended early. Please get the file again.')
    if (w.arch === 'clip' || /^mmproj/i.test(path.basename(file))) throw new Problem('This file only reads pictures for another model. Choose the model itself.')
    if (unfit(w.arch)) throw new Problem(unfit(w.arch))
    const files = all.map((p) => ({ local: p, url: '', size: fs.statSync(p).size, sha256: '', as: clean(p) }))
    const size = files.reduce((n, f) => n + f.size, 0), room = await this.free()
    const inside = path.dirname(path.resolve(file)).toLowerCase() === path.resolve(this.dir).toLowerCase()
    return { id: crypto.randomUUID(), name: finder.plainName(path.basename(file).replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '').replace(/\.gguf$/i, '')), quant: '', repo: '', from: 'this PC', page: '', files, eyes: null, size, total: size, about: '', note: '', fit: '', checked: true, here: '', copy: true,
      full: this.library.blocked() || (inside || size + KEEP <= room ? '' : short('The copy takes', size, room)) }
  }
  known(files) {
    const sums = files.map((f) => f.sha256)
    if (sums.some((s) => !s)) return ''
    const sha = sums.length === 1 ? sums[0] : crypto.createHash('sha256').update(sums.join('\n')).digest('hex')
    const m = this.library.models.find((m) => m.sha256 === sha)
    return m && this.library.present(m) ? m.id : ''
  }
  // Does the model with this id have all it needs to look at pictures? The two verified ones share a part of their own.
  sees(id) {
    if (!id) return false
    const { pairs, projector } = require('./vision.cjs'), eyes = pairs(this.dir)[id], here = (name) => fs.existsSync(path.join(this.dir, path.basename(name)))
    return (!!require('./model-library.cjs').profile(this.library.models.find((m) => m.id === id)) && here(projector.name)) || (!!eyes?.name && here(eyes.name))
  }
  partly(files) {
    return files.reduce((n, f) => {
      try { return n + fs.statSync(path.join(this.dir, f.as + '.part')).size } catch { return n }
    }, 0)
  }
  // Starts and returns at once. The rest is told through "changed".
  start(offer) {
    if (this.job) throw new Problem(`${this.state.name} is still being installed. Please wait until it is done, or stop it first.`)
    if (offer.full && !offer.here) throw new Problem(offer.full)
    const stop = new AbortController(), before = this.offered
    // What a download that was given up for this one left behind goes once this model is here.
    if (before) offer.old = [...(before.old || []), ...pieces(before)].filter((n) => !pieces(offer).includes(n))
    offer.again ||= !!before?.files.some((f) => f.url && offer.files.some((g) => g.url === f.url))
    this.offered = offer
    this.last = null
    const job = (this.job = { stop, offer, loose: [] })
    this.state = { name: offer.name, done: 0, total: offer.total, speed: 0, ...(offer.here && { id: offer.here }) }
    this.tell({ phase: 'download' })
    job.end = this.run(offer, stop.signal)
      .then((result) => ({ ok: true, ...result }), (e) => ({ ok: false, stopped: stop.signal.aborted, later: !!e.later, error: stop.signal.aborted ? '' : e instanceof Problem ? e.message : plain(e) }))
      .then((r) => {
        if (this.job === job) this.job = null
        this.last = { name: offer.name, ...r }
        if (r.ok || (!r.stopped && !r.later)) this.note(null)
        if (offer.copy) this.drop([...pieces(offer), ...job.loose])
        this.tell({ phase: r.ok ? 'done' : r.stopped ? 'stopped' : 'failed', error: r.error, speed: 0, ...r })
        return r
      })
    return job.end
  }
  // Closing the app keeps what is there. Only a stop by the person throws it away.
  async cancel() {
    const job = this.job
    if (!job) return false
    job.stop.abort()
    await job.end
    this.note(null)
    // Finished files of a model that never got on the list would stay unseen.
    this.drop([...pieces(job.offer), ...job.loose])
    return true
  }
  drop(names) {
    for (const n of names) try { fs.rmSync(path.join(this.dir, path.basename(n)), { force: true }) } catch {} // Another program still reads it.
  }
  close() {
    this.closing = true
    this.job?.stop.abort()
  }
  note(offer) {
    if (!this.notes || this.closing) return
    if (offer) fs.writeFileSync(this.notes, JSON.stringify(offer))
    else fs.rmSync(this.notes, { force: true })
  }
  // The unfinished files that are still wanted: of the download that runs, and of one that goes on at the next start.
  wanted() {
    let noted
    try { noted = JSON.parse(fs.readFileSync(this.notes, 'utf8')) } catch {}
    return [this.job?.offer, noted].flatMap((o) => { try { return o ? pieces(o) : [] } catch { return [] } })
  }
  // A download that was running when the app was closed.
  resume() {
    if (!this.notes || this.job || this.library.blocked()) return null
    try {
      const o = JSON.parse(fs.readFileSync(this.notes, 'utf8'))
      if (!Array.isArray(o.files) || !o.files.every((f) => /^https:/.test(f.url) && f.as === clean(f.as) && /\.gguf$/i.test(f.as)) || (o.eyes && !/^[a-f0-9]{64}$/.test(o.eyes.sha256))) throw 0
      o.again = true
      return this.start(o)
    } catch {
      fs.rmSync(this.notes, { force: true })
      return null
    }
  }
  async run(offer, signal) {
    let id = offer.here, blind = false
    if (!id || offer.eyes) {
      fs.mkdirSync(this.dir, { recursive: true })
      if (!id && offer.files.some((f) => f.size > 4294967295)) this.large()
      if (!offer.copy) this.note(offer)
      const hashes = [], paths = []
      this.pace = { at: Date.now(), from: 0 }
      for (const f of id ? [] : offer.files) {
        const to = path.join(this.dir, f.as)
        const got = await this.fetch(f, to, signal)
        hashes.push(got.sha256)
        paths.push(to)
      }
      let eyes = null
      if (offer.eyes) {
        const as = 'mmproj-' + offer.eyes.sha256.slice(0, 24) + '.gguf'
        // The model works without its picture part, so that never spoils the whole.
        try {
          await this.fetch({ ...offer.eyes, as: 'eyes-' + offer.eyes.sha256.slice(0, 16) }, path.join(this.dir, as), signal)
          eyes = { name: as, size: offer.eyes.size, sha256: offer.eyes.sha256 }
        } catch (e) {
          if (signal.aborted) throw e
          blind = true
        }
      }
      this.tell({ phase: 'check' })
      signal.throwIfAborted()
      // The same file came back for an entry whose file was deleted by hand.
      const known = !id && this.known(hashes.map((sha256) => ({ sha256 })))
      if (known && this.library.models.some((m) => m.id === known && m.name === path.basename(paths[0]))) id = known
      if (!id) {
        await this.library.register(paths[0], hashes)
        id = this.library.models.at(-1).id
      }
      this.job.loose = []
      if (eyes) require('./vision.cjs').pair(id, eyes, this.dir)
      this.drop((offer.old || []).splice(0))
    }
    this.note(null)
    this.tell({ phase: 'load', id })
    const result = this.use ? await this.use(id, signal, (phase) => this.tell({ phase })) : {}
    return { id, blind, ...result }
  }
  // Many USB sticks use FAT32, where a file ends at 4 GB. Better to know before the download than after 4 GB of it.
  large() {
    const probe = path.join(this.dir, 'size-test.part')
    try {
      fs.writeFileSync(probe, '')
      ;(this.stretch || fs.truncateSync)(probe, 4294967297)
    } catch (e) {
      if (WINDOWS[e.code]) throw e
      throw new Problem('This drive cannot hold files over 4 GB. It is probably formatted as FAT32, as many USB sticks are. Choose a smaller model, or put the app on another drive.')
    } finally {
      fs.rmSync(probe, { force: true })
    }
  }
  async fetch(f, to, signal) {
    // Chosen inside the models folder: it only has to be read once.
    if (f.local && path.resolve(f.local).toLowerCase() === path.resolve(to).toLowerCase()) {
      this.tell({ done: this.state.done + f.size })
      return { sha256: '' }
    }
    const part = path.join(this.dir, f.as + '.part')
    const before = this.state.done
    if (fs.existsSync(to) && f.sha256 && fs.statSync(to).size === f.size && (await sum(to, signal)) === f.sha256) {
      this.tell({ done: before + f.size })
      return { sha256: f.sha256 }
    }
    if (fs.existsSync(to)) throw new Problem(`There is already another file named ${path.basename(to)} in the models folder. Please rename or remove it first.`)
    // Without a checksum nobody notices when the beginning belongs to another file of the same name.
    if (f.local || (!f.sha256 && !this.job.offer.again)) fs.rmSync(part, { force: true })
    let fails = 0, restarts = 0, drive = 0, twin = await this.twin(f)
    for (;;) {
      signal.throwIfAborted()
      const hash = crypto.createHash('sha256')
      let at = 0
      if (fs.existsSync(part)) {
        at = fs.statSync(part).size
        if (f.size && at > f.size) fs.truncateSync(part, (at = 0))
        // Reading a big piece again takes seconds. It counts from the first moment, or it looks lost.
        if (at) this.tell({ phase: 'download', done: before + at }), await feed(part, hash, signal)
      }
      const began = at
      this.pace = { at: Date.now(), from: at }
      try {
        if (!f.size || at < f.size) at = await this.stream(twin ? { ...f, local: twin } : f, part, at, hash, before, signal)
        if (f.size && at !== f.size) throw Error('The connection ended early.')
        const sha256 = hash.digest('hex')
        if (f.sha256 && sha256 !== f.sha256) {
          fs.rmSync(part, { force: true })
          if (twin) { twin = ''; continue }
          if (restarts++) throw new Problem('The file arrived twice with other content than the page promises, so it was thrown away. Something on the way changed or damaged it. Please try again later or use another link.')
          continue
        }
        fs.renameSync(part, to)
        this.job.loose.push(to)
        this.tell({ done: before + at })
        return { sha256 }
      } catch (e) {
        signal.throwIfAborted()
        if (e instanceof Problem && !e.lost) throw e
        if (e.code === 'ENOSPC') {
          const rest = (this.state.total || f.size) - before - (fs.existsSync(part) ? fs.statSync(part).size : 0)
          throw new Problem(`The drive became full during the download. ${gb(Math.max(1e8, rest))} are still missing, so please free up about ${gb(Math.max(1e8, rest) + KEEP)} and ask again.${f.local ? '' : ' The download goes on where it stopped.'}`)
        }
        if (twin) { twin = ''; continue }
        const now = fs.existsSync(part) ? fs.statSync(part).size : 0
        fails = now > began + 5e6 ? 1 : fails + 1
        // An antivirus check lets go after a moment. Anything else about the drive does not get better by waiting.
        if (WINDOWS[e.code] && ++drive > 5) throw Object.assign(new Problem(WINDOWS[e.code]), { later: true })
        // About half an hour without anything new. A router that restarts or a laptop on the way is back by then.
        if (fails > (this.tries || 95)) throw Object.assign(new Problem(`${await finder.silent(new URL(f.url).hostname, e)} ${gb(before + now)} of ${gb(this.state.total)} are kept, and the download goes on where it stopped when you ask again or start the app the next time.`), { later: true })
        this.tell({ phase: 'download', speed: 0, waiting: true })
        await wait(this.pause ?? Math.min(20000, 700 * 2 ** (fails - 1)))
        this.tell({ waiting: false })
      }
    }
  }
  async stream(f, part, at, hash, before, signal) {
    if (f.local) {
      const out = await fs.promises.open(part, at ? 'a' : 'w')
      try {
        for await (const c of fs.createReadStream(f.local, { start: at, highWaterMark: 4194304, signal })) {
          await out.write(c)
          hash.update(c)
          at += c.length
          this.tell({ done: before + at, speed: ((at - this.pace.from) * 1000) / Math.max(500, Date.now() - this.pace.at) })
        }
        return at
      } finally {
        await out.close()
      }
    }
    // A connection that sends nothing for this long is dead, even if nobody closed it.
    const dead = new AbortController()
    let alarm
    const alive = () => (clearTimeout(alarm), (alarm = setTimeout(() => dead.abort(Error('No data arrived.')), this.silence || 45000)))
    alive()
    const r = await finder.follow(f.url, { headers: at ? { range: `bytes=${at}-` } : {}, signal: AbortSignal.any([signal, dead.signal]) })
    let out
    try {
      if ([401, 403, 404, 410].includes(r.status)) throw new Problem(finder.refused(new URL(f.url).hostname, r.status))
      if (r.status !== 200 && r.status !== 206) throw Error('answer ' + r.status)
      if (at && r.status !== 206) throw (fs.rmSync(part, { force: true }), Error('It starts again.'))
      const length = Number(r.headers.get('content-length')) || 0
      if (!f.size && length) f.size = at + length
      if (f.size && this.state.total < before + f.size) this.tell({ total: before + f.size })
      out = await fs.promises.open(part, at ? 'a' : 'w')
      for await (const c of r.body) {
        alive()
        await out.write(c)
        hash.update(c)
        at += c.length
        if (f.size && at > f.size) throw (fs.rmSync(part, { force: true }), Error('More data than announced.'))
        const seconds = (Date.now() - this.pace.at) / 1000
        if (seconds > 8) this.pace = { at: Date.now() - 4000, from: at - (this.state.speed || 0) * 4 }
        const speed = seconds > 0.5 ? (at - this.pace.from) / Math.max(0.5, (Date.now() - this.pace.at) / 1000) : this.state.speed
        this.tell({ done: before + at, speed })
      }
      return at
    } finally {
      clearTimeout(alarm)
      await out?.close()
      dead.abort()
    }
  }
}
async function feed(file, hash, signal) {
  for await (const c of fs.createReadStream(file, { highWaterMark: 4194304, signal })) hash.update(c)
}
async function sum(file, signal) {
  const h = crypto.createHash('sha256')
  await feed(file, h, signal)
  return h.digest('hex')
}
const WINDOWS = { EACCES: 'Windows does not allow writing to the models folder. Move the app to a folder of your own, such as Documents, or allow it in your antivirus program.', EROFS: 'This drive cannot be written to. Remove its write protection, or put the app on another drive.', EBUSY: 'Another program is using the file, often an antivirus check. Please wait a minute and ask again.', EIO: 'The drive reported an error while writing. Check its cable or try another drive.', ENOENT: 'The models folder is gone. Is the drive still connected?' }
WINDOWS.EPERM = WINDOWS.EACCES
WINDOWS.ENXIO = WINDOWS.ENODEV = WINDOWS.ENOENT
const plain = (e) => WINDOWS[e?.code] || (/^[A-Z][^\n]{3,220}$/.test(e?.message || '') ? e.message : 'Something unexpected stopped the installation. Please try again. If it happens again, restart the app first.')

// ---- What the person reads ----
const amount = (o) => gb(o.total)
function question(o) {
  return {
    title: o.here && !o.eyes ? `Switch to ${o.name}?` : o.near ? `Copy ${o.name}?` : `Download ${o.name}?`,
    body: [o.note, `File: ${o.files.length > 1 ? o.files.length + ' files, ' : ''}${o.files[0].as}`, o.near ? 'From: the FinalCommand that is installed on this PC. Nothing is downloaded.' : `From: ${o.from}${o.repo ? ', ' + o.repo : ''}`, `Size: ${amount(o)}${!o.eyes ? '' : o.here ? ' for the part that reads pictures' : ', with the part that reads pictures'}`, o.fit, o.checked ? '' : 'The page gives no checksum, so only size and format can be checked.'].filter(Boolean).join('\n'),
    action: o.here && !o.eyes ? 'Switch' : o.near ? 'Copy' : 'Download',
  }
}
function begun(o) {
  if (o.here && !o.eyes) return `${o.name} is already on this drive. I am switching to it now.`
  if (o.copy || o.near) return `${o.name} is being copied and set up.`
  return [
    o.note,
    `I am downloading **${o.name}** now${o.quant ? ' in the version ' + o.quant : ''}, ${amount(o)} from ${o.from}${o.repo ? ` (${o.repo})` : ''}. ${o.fit}`,
    o.eyes ? 'It can also look at pictures.' : '',
    o.checked ? '' : 'The page gives no checksum, so I can only check the size and the format.',
    'You can keep working. The progress is shown above the message box, and the model is loaded and tested as soon as it is here.',
  ].filter(Boolean).join(' ')
}
function progress(s, last) {
  if (!s || /^(?:done|failed|stopped)$/.test(s.phase)) {
    if (!last) return 'No model is being installed right now.'
    return last.ok ? ended({ ...last, phase: 'done' }) : last.stopped ? `The installation of ${last.name} was stopped.` : `${last.name} could not be installed. ${last.error}`
  }
  if (s.phase === 'download') {
    const left = s.speed > 1e4 ? ` That leaves ${time((s.total - s.done) / s.speed)}.` : ''
    return `${gb(s.done)} of ${gb(s.total)} of ${s.name} are here.${left}${s.waiting ? ' The connection was lost, and I am trying again.' : ''}`
  }
  return { check: `${s.name} is here and is being checked.`, load: `${s.name} is being loaded.`, wait: `${s.name} is ready. It is loaded as soon as the current answer is finished.`, test: `${s.name} is loaded and gets a short test.` }[s.phase] || ''
}
function ended(s) {
  if (s.phase === 'stopped') return s.id ? `Stopped. ${s.name} stays on this drive, and you can choose it beside the message box.` : `Stopped. ${s.name} was not installed.`
  if (s.phase === 'failed') return `${s.name} was not installed. ${s.error || ''}`.trim()
  if (s.kept) return `${s.name} is on this drive but did not start here. ${s.kept} The earlier model is back in use.`
  return `${s.name} is ready.${s.blind ? ' The part that reads pictures did not arrive, so it cannot look at any yet. Ask for the model again to get it.' : ''}${s.speed2 ? ` It writes about ${s.speed2} words a second.` : ''}${s.tools === false ? ' It did not use a tool in the short test, so it suits Chat better than Work.' : ''}`
}
module.exports = { Store, installed, question, begun, progress, ended, clean, fileNames, sum }
