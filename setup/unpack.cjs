'use strict'
// Unpacks the three kinds of packages that the setup downloads: zip, Python wheels (also zip) and npm's tgz.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib')
const { pipeline } = require('node:stream/promises'), { Transform } = require('node:stream')
const BIG = 16 * 1024 * 1024

// A name inside a package may only lead into the folder it is unpacked to.
function clean(name) {
  const n = name.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/(?:\.?\/)+/g, '/')
  if (!n || n.startsWith('/') || /[:\0<>"|?*]/.test(n) || n.split('/').some((x) => x === '..' || /[. ]$/.test(x))) throw Error('The package holds an unusable name: ' + name.slice(0, 80))
  return n
}
// Windows' own protection looks at every new program and holds it for a moment.
async function patient(work, tries = 40) {
  for (let i = 0; ; i++) {
    try { return await work() } catch (e) {
      if (!/^(?:EPERM|EBUSY|EACCES|ENOTEMPTY)$/.test(e.code) || i >= tries) throw e
      await new Promise((r) => setTimeout(r, Math.min(1000, 25 * 2 ** i)))
    }
  }
}
const made = new Set()
async function folder(dir) {
  if (made.has(dir)) return
  await fs.promises.mkdir(dir, { recursive: true })
  made.add(dir)
}
async function save(file, data) {
  await folder(path.dirname(file))
  await patient(() => fs.promises.writeFile(file, data))
}
async function each(list, limit, work) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => { while (next < list.length) await work(list[next++]) }))
}
async function entries(handle, size) {
  const tail = Buffer.alloc(Math.min(size, 65557))
  await handle.read(tail, 0, tail.length, size - tail.length)
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw Error('The package is incomplete.')
  const count = tail.readUInt16LE(end + 10), long = tail.readUInt32LE(end + 12), at = tail.readUInt32LE(end + 16)
  if (at === 0xffffffff || count === 0xffff) throw Error('The package is larger than this setup can read.')
  const b = Buffer.alloc(long), list = []
  await handle.read(b, 0, long, at)
  for (let p = 0, i = 0; i < count; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw Error('The package is damaged.')
    const n = b.readUInt16LE(p + 28), more = b.readUInt16LE(p + 30), note = b.readUInt16LE(p + 32)
    list.push({ name: b.toString('utf8', p + 46, p + 46 + n), way: b.readUInt16LE(p + 10), crc: b.readUInt32LE(p + 16), packed: b.readUInt32LE(p + 20), size: b.readUInt32LE(p + 24), at: b.readUInt32LE(p + 42) })
    p += 46 + n + more + note
  }
  return list
}
// "place" says where a file goes, or nothing if it is not needed.
async function unzip(file, place, tell = () => {}) {
  const handle = await fs.promises.open(file, 'r')
  try {
    const { size } = await handle.stat(), out = []
    await each((await entries(handle, size)).filter((e) => !/[\\/]$/.test(e.name)), 16, async (e) => {
      const to = place(clean(e.name))
      if (!to) return
      const head = Buffer.alloc(30)
      await handle.read(head, 0, 30, e.at)
      const from = e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
      if (e.way !== 0 && e.way !== 8) throw Error('The package is packed in an unknown way.')
      let crc = 0, long = 0
      if (e.size < BIG) {
        const raw = Buffer.alloc(e.packed)
        if (e.packed) await handle.read(raw, 0, e.packed, from)
        const data = e.way ? zlib.inflateRawSync(raw, { maxOutputLength: e.size + 1 }) : raw
        crc = zlib.crc32(data); long = data.length
        await save(to, data)
      } else {
        await folder(path.dirname(to))
        const count = new Transform({ transform(c, _, next) { crc = zlib.crc32(c, crc); long += c.length; next(null, c) } })
        const read = fs.createReadStream(file, { start: from, end: from + e.packed - 1, highWaterMark: 1 << 20 })
        await pipeline(...[read, e.way && zlib.createInflateRaw({ chunkSize: 1 << 20 }), count, fs.createWriteStream(to, { highWaterMark: 1 << 22 })].filter(Boolean))
      }
      if (crc !== e.crc || long !== e.size) throw Error('The package is damaged.')
      out.push([to, [long, crc]])
      tell(e.packed)
    })
    return out
  } finally {
    await handle.close()
  }
}
function* tar(b) {
  const text = (p, n) => { const s = b.toString('utf8', p, p + n), z = s.indexOf('\0'); return z < 0 ? s : s.slice(0, z) }
  for (let p = 0, name = '', next = ''; p + 512 <= b.length && b[p]; ) {
    const size = parseInt(text(p + 124, 12).trim() || '0', 8), kind = String.fromCharCode(b[p + 156] || 48), at = p + 512
    if (!Number.isFinite(size) || at + size > b.length) throw Error('The package is damaged.')
    p = at + Math.ceil(size / 512) * 512
    if (kind === 'L') { next = text(at, size); continue }
    if (kind === 'x') {
      for (let q = at; q < at + size; ) {
        const gap = b.indexOf(32, q), n = parseInt(b.toString('latin1', q, gap), 10)
        if (!(n > 0)) break
        const row = b.toString('utf8', gap + 1, q + n - 1)
        if (row.startsWith('path=')) next = row.slice(5)
        q += n
      }
      continue
    }
    const base = at - 512, before = b.toString('latin1', base + 257, base + 262) === 'ustar' ? text(base + 345, 155) : ''
    name = next || (before ? before + '/' : '') + text(base, 100)
    next = ''
    if (kind === '0' || kind === '7') yield { name, data: b.subarray(at, at + size) }
  }
}
// The first folder in a package of npm is only a wrapper.
async function untar(file, place, tell, skip = 1) {
  const all = [...tar(zlib.gunzipSync(await fs.promises.readFile(file), { maxOutputLength: 2 ** 30 }))], out = []
  await each(all, 16, async (e) => {
    const name = clean(e.name).split('/').slice(skip).join('/'), to = name && place(name)
    if (!to) return
    await save(to, e.data)
    out.push([to, [e.data.length, zlib.crc32(e.data)]])
  })
  return out
}
// Where the pieces of a Python package belong. Its programs are only kept if the list asks for them.
function wheel(dir, base, exe) {
  return (name) => {
    const m = /^[^/]+\.data\/(purelib|platlib|data|scripts|headers)\/(.+)$/.exec(name)
    if (!m) return path.join(dir, name)
    return /lib$/.test(m[1]) ? path.join(dir, m[2]) : m[1] === 'data' ? path.join(base, m[2]) : exe && /\.exe$/.test(m[2]) ? path.join(base, m[2]) : ''
  }
}
module.exports = { unzip, untar, wheel, clean, patient, folder, forget: () => made.clear(), each }
