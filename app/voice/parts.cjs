'use strict'
// Brings the parts of the voice onto this drive: each one is downloaded once, checked and unpacked.
// They lie in the models folder, which an update never touches. A stopped download goes on where it was.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process')
const finder = require('../model-find.cjs'), { Problem, gb } = finder
const list = require('./parts.json'), KEEP = 2e9, wait = (ms) => new Promise((r) => setTimeout(r, ms))
// The natural voice is only needed by who chose it.
const needed = (main) => Object.keys(list).filter((id) => main || id !== 'main')
// Not every Windows can unpack these files by itself, so the Python of the app does it. A packed folder loses its outermost name.
const UNPACK = `import sys, tarfile, zipfile
kind, file, to = sys.argv[1:]
if kind == 'zip':
    zipfile.ZipFile(file).extractall(to)
else:
    with tarfile.open(file, 'r|bz2') as t:
        for m in t:
            m.name = m.name.replace('\\\\', '/').removeprefix('./').partition('/')[2]
            if m.name and (m.isfile() or m.isdir()): t.extract(m, to, filter='data')
`
const sum = async (file, hash = crypto.createHash('sha256'), signal) => { for await (const c of fs.createReadStream(file, { highWaterMark: 4194304, signal })) hash.update(c); return hash }
class Parts {
  constructor(dir, { get = finder.follow, free, pause, python } = {}) {
    Object.assign(this, { dir, get, pause, python })
    this.free = free || (async () => { const at = [dir, path.dirname(dir), path.dirname(path.dirname(dir))].find(fs.existsSync), s = await fs.promises.statfs(at); return s.bavail * s.bsize })
  }
  at(id) { return path.join(this.dir, id) }
  // The mark is written last and names the content, so a part that changed in a new version is fetched again.
  mark(id) { return list[id].files.map((f) => f.sha256.slice(0, 12)).join(' ') }
  ready(id) { try { return fs.readFileSync(path.join(this.at(id), 'done'), 'utf8') === this.mark(id) } catch { return false } }
  // An "extra" part came with a later version. The voice works without it, and it is fetched on the side.
  all(main) { return needed(main).every((id) => list[id].extra || this.ready(id)) }
  size(main) { return needed(main).filter((id) => !this.ready(id)).flatMap((id) => list[id].files).reduce((n, f) => n + f.size, 0) }
  // Everything that is still missing, one file after the other. "tell" hears how much is done.
  async fetch(main, signal, tell = () => {}) {
    const open = needed(main).filter((id) => !this.ready(id)), total = this.size(main), room = await this.free()
    // Two parts are packed, so for a moment they are there twice.
    const need = Math.round(total * (open.includes('hear') ? 1.4 : 1)) + KEEP
    if (open.length && need > room) throw new Problem(`The voice needs about ${gb(need - KEEP)}, and this drive has ${gb(Math.max(0, room))} free. Please free up about ${gb(need - room)} (2 GB stay free for Windows).`)
    let before = 0
    for (const id of open) {
      const to = this.at(id), packed = list[id].files.some((f) => f.unpack)
      // A newer version of a packed part does not bring the files of the old one along.
      if (packed && fs.existsSync(path.join(to, 'done'))) fs.rmSync(to, { recursive: true, force: true })
      fs.mkdirSync(to, { recursive: true })
      for (const f of list[id].files) {
        const part = path.join(this.dir, f.sha256.slice(0, 16) + '.part'), done = f.as && path.join(to, f.as)
        if (!(done && fs.existsSync(done) && fs.statSync(done).size === f.size && (await sum(done, undefined, signal)).digest('hex') === f.sha256)) {
          await this.file(f, part, signal, (have) => tell({ label: list[id].label, done: before + have, total }))
          if (f.unpack) {
            tell({ label: list[id].label, done: before + f.size, total, unpack: true })
            await new Promise((ok, no) => execFile(this.python, ['-I', '-c', UNPACK, f.unpack, part, to], { windowsHide: true, signal }, (e) => (e ? no(signal?.aborted ? e : new Problem(`${list[id].label}: the download could not be unpacked. Please try again.`)) : ok())))
            fs.rmSync(part, { force: true })
          } else fs.renameSync(part, done)
        }
        before += f.size
      }
      if (!packed) for (const n of fs.readdirSync(to)) if (!list[id].files.some((f) => f.as === n)) fs.rmSync(path.join(to, n), { recursive: true, force: true })
      fs.writeFileSync(path.join(to, 'done'), this.mark(id))
    }
  }
  async file(f, part, signal, tell) {
    for (let fails = 0, again = 0; ; ) {
      signal?.throwIfAborted()
      const hash = crypto.createHash('sha256')
      let have = fs.existsSync(part) ? fs.statSync(part).size : 0, out
      if (have > f.size) { fs.rmSync(part); have = 0 }
      const began = have
      try {
        if (have) await sum(part, hash, signal)
        if (have < f.size) {
          // A connection that is silent for this long is dead, even if nobody closed it.
          const dead = new AbortController()
          let alarm
          const alive = () => { clearTimeout(alarm); alarm = setTimeout(() => dead.abort(Error('No data arrived.')), 45000) }
          alive()
          try {
            const r = await this.get(f.url, { headers: have ? { range: `bytes=${have}-` } : {}, signal: AbortSignal.any([dead.signal, ...(signal ? [signal] : [])]) })
            if ([401, 403, 404, 410].includes(r.status)) throw new Problem(finder.refused(new URL(f.url).hostname, r.status))
            if (have && r.status === 200) { fs.rmSync(part, { force: true }); throw Error('It starts again.') }
            if (r.status !== 200 && r.status !== 206) throw Error('answer ' + r.status)
            out = await fs.promises.open(part, have ? 'a' : 'w')
            for await (const c of r.body) { alive(); await out.write(c); hash.update(c); tell(have += c.length) }
          } finally { clearTimeout(alarm); await out?.close() }
        }
        if (have !== f.size) throw Error('The connection ended early.')
        if (hash.digest('hex') === f.sha256) return
        fs.rmSync(part, { force: true })
        if (again++) throw new Problem('A part of the voice arrived damaged twice, so it was thrown away. Please try again later.')
      } catch (e) {
        signal?.throwIfAborted()
        if (e instanceof Problem && !e.lost) throw e
        if (e.code === 'ENOSPC') throw new Problem('The drive became full during the download. Please free up some space and try again.')
        fails = have > began + 5e6 ? 1 : fails + 1
        if (fails > 8) throw new Problem(`The download stopped because of the internet connection. ${gb(have)} of this part are kept, and it goes on from there when you try again.`)
        await wait(this.pause ?? Math.min(15000, 700 * 2 ** (fails - 1)))
      }
    }
  }
  drop() { fs.rmSync(this.dir, { recursive: true, force: true }) }
  // The natural voice is the largest part. Who has chosen a light one for a month gets this room back, and choosing the natural one brings it again.
  rest(main, now = Date.now()) {
    const at = this.at('main'), unused = path.join(at, 'unused')
    try {
      if (main || !fs.existsSync(at)) fs.rmSync(unused, { force: true })
      else if (!fs.existsSync(unused)) fs.writeFileSync(unused, String(now))
      else if (now - Number(fs.readFileSync(unused, 'utf8')) > 30 * 864e5) fs.rmSync(at, { recursive: true, force: true })
    } catch {} // A program still holds it.
  }
}
module.exports = { Parts, list, needed }
