'use strict'
// Gives a copy of Electron the app's own icon and name, so that Windows shows "FinalCommand" and not "Electron".
// Only the list of resources is rebuilt, in a new section at the end. The program itself stays as it was.
const fs = require('node:fs')
const ICON = 3, GROUP = 14, VERSION = 16, up = (n, s) => Math.ceil(n / s) * s

function tree(b, at, base, depth = 0) {
  const n = b.readUInt16LE(at + 12) + b.readUInt16LE(at + 14), out = []
  for (let i = 0; i < n; i++) {
    const p = at + 16 + i * 8, id = b.readUInt32LE(p), to = b.readUInt32LE(p + 4)
    let key = id
    if (id >>> 31) { const s = base + (id & 0x7fffffff); key = b.toString('utf16le', s + 2, s + 2 + b.readUInt16LE(s) * 2) }
    if (to >>> 31) out.push([key, tree(b, base + (to & 0x7fffffff), base, depth + 1)])
    else { const e = base + to; out.push([key, { rva: b.readUInt32LE(e), size: b.readUInt32LE(e + 4), code: b.readUInt32LE(e + 8) }]) }
  }
  return out
}
function version(name, number) {
  const v = number.split('.').map(Number).concat(0, 0, 0, 0).slice(0, 4)
  const block = (key, value, text, kids = []) => {
    const k = Buffer.from(key + '\0', 'utf16le'), parts = [Buffer.alloc(6), k]
    const fill = () => { const n = parts.reduce((a, x) => a + x.length, 0); if (n % 4) parts.push(Buffer.alloc(4 - (n % 4))) }
    fill(); if (value) parts.push(value)
    for (const c of kids) { fill(); parts.push(c) }
    const b = Buffer.concat(parts)
    b.writeUInt16LE(b.length, 0); b.writeUInt16LE(value ? (text ? value.length / 2 : value.length) : 0, 2); b.writeUInt16LE(text ? 1 : 0, 4)
    return b
  }
  const fixed = Buffer.alloc(52), words = (o) => { fixed.writeUInt32LE((v[0] << 16) | v[1], o); fixed.writeUInt32LE((v[2] << 16) | v[3], o + 4) }
  fixed.writeUInt32LE(0xfeef04bd, 0); fixed.writeUInt32LE(0x10000, 4); words(8); words(16); fixed.writeUInt32LE(0x3f, 24); fixed.writeUInt32LE(0x40004, 32); fixed.writeUInt32LE(1, 36)
  const text = Object.entries({ FileDescription: name, ProductName: name, FileVersion: number, ProductVersion: number, OriginalFilename: name + '.Desktop.exe', InternalName: name }).map(([k, x]) => block(k, Buffer.from(x + '\0', 'utf16le'), true))
  const lang = Buffer.alloc(4); lang.writeUInt16LE(0x409, 0); lang.writeUInt16LE(1200, 2)
  return block('VS_VERSION_INFO', fixed, false, [block('StringFileInfo', null, true, [block('040904b0', null, true, text)]), block('VarFileInfo', null, true, [block('Translation', lang, false)])])
}
function brand(from, to, icon, name, number) {
  const b = fs.readFileSync(from), pe = b.readUInt32LE(60)
  if (b.toString('latin1', pe, pe + 4) !== 'PE\0\0' || b.readUInt16LE(pe + 24) !== 0x20b) throw Error('This is not a 64 bit program.')
  const count = b.readUInt16LE(pe + 6), opt = pe + 24, table = opt + b.readUInt16LE(pe + 20), fileAlign = b.readUInt32LE(opt + 36), align = b.readUInt32LE(opt + 32)
  const parts = Array.from({ length: count }, (_, i) => { const p = table + i * 40; return { rva: b.readUInt32LE(p + 12), size: b.readUInt32LE(p + 8), raw: b.readUInt32LE(p + 20), rawSize: b.readUInt32LE(p + 16) } })
  if (table + (count + 1) * 40 > Math.min(...parts.filter((s) => s.raw).map((s) => s.raw))) throw Error('There is no room for the icon.')
  const dir = opt + 112 + 16, rva = b.readUInt32LE(dir), own = parts.find((s) => rva >= s.rva && rva < s.rva + s.size)
  const root = tree(b, own.raw + rva - own.rva, own.raw + rva - own.rva).filter(([k]) => k !== ICON && k !== GROUP && k !== VERSION)
  const ico = fs.readFileSync(icon), n = ico.readUInt16LE(4), group = Buffer.alloc(6 + n * 14), pictures = []
  ico.copy(group, 0, 0, 6)
  for (let i = 0; i < n; i++) {
    const p = 6 + i * 16, size = ico.readUInt32LE(p + 8), at = ico.readUInt32LE(p + 12)
    ico.copy(group, 6 + i * 14, p, p + 12); group.writeUInt16LE(i + 1, 6 + i * 14 + 12)
    pictures.push([i + 1, [[1033, { data: ico.subarray(at, at + size) }]]])
  }
  root.push([ICON, pictures], [GROUP, [[1, [[1033, { data: group }]]]]], [VERSION, [[1, [[1033, { data: version(name, number) }]]]]])
  // Named entries come first, both kinds in order.
  const order = (l) => l.sort((x, y) => (typeof x[0] === typeof y[0] ? (x[0] < y[0] ? -1 : 1) : typeof x[0] === 'string' ? -1 : 1)).forEach(([, k]) => Array.isArray(k) && order(k))
  order(root)
  const dirs = [], leaves = [], names = []
  const walk = (l) => { dirs.push(l); for (const [k, x] of l) { if (typeof k === 'string') names.push(k); Array.isArray(x) ? walk(x) : leaves.push(x) } }
  walk(root)
  // Windows wants everything in one section, so the other resources move along.
  for (const l of leaves) if (!l.data) l.data = Buffer.from(b.subarray(own.raw + l.rva - own.rva, own.raw + l.rva - own.rva + l.size))
  let at = 0
  const place = new Map(), named = new Map()
  for (const d of dirs) { place.set(d, at); at += 16 + d.length * 8 }
  for (const l of leaves) { place.set(l, at); at += 16 }
  for (const s of names) if (!named.has(s)) { named.set(s, at); at = up(at + 2 + s.length * 2, 4) }
  for (const l of leaves) { at = up(at, 8); l.at = at; at += l.data.length }
  const last = parts.reduce((a, s) => Math.max(a, s.rva + s.size), 0), here = up(last, align), out = Buffer.alloc(up(at, fileAlign))
  for (const d of dirs) {
    let p = place.get(d)
    out.writeUInt16LE(d.filter(([k]) => typeof k === 'string').length, p + 12); out.writeUInt16LE(d.filter(([k]) => typeof k !== 'string').length, p + 14)
    p += 16
    for (const [k, x] of d) {
      out.writeUInt32LE(typeof k === 'string' ? (named.get(k) | 0x80000000) >>> 0 : k, p)
      out.writeUInt32LE(Array.isArray(x) ? (place.get(x) | 0x80000000) >>> 0 : place.get(x), p + 4)
      p += 8
    }
  }
  for (const [s, p] of named) { out.writeUInt16LE(s.length, p); out.write(s, p + 2, 'utf16le') }
  for (const l of leaves) {
    const p = place.get(l)
    out.writeUInt32LE(here + l.at, p); out.writeUInt32LE(l.data.length, p + 4); out.writeUInt32LE(l.code || 0, p + 8)
    l.data.copy(out, l.at)
  }
  const end = up(b.length, fileAlign), row = table + count * 40
  b.fill(0, row, row + 40); b.write('.brand', row, 'latin1')
  b.writeUInt32LE(at, row + 8); b.writeUInt32LE(here, row + 12); b.writeUInt32LE(out.length, row + 16); b.writeUInt32LE(end, row + 20); b.writeUInt32LE(0x40000040, row + 36)
  b.writeUInt16LE(count + 1, pe + 6); b.writeUInt32LE(up(here + at, align), opt + 56); b.writeUInt32LE(0, opt + 64)
  b.writeUInt32LE(here, dir); b.writeUInt32LE(at, dir + 4)
  // A signature would no longer fit the changed program.
  b.writeUInt32LE(0, opt + 112 + 32); b.writeUInt32LE(0, opt + 112 + 36)
  fs.writeFileSync(to, Buffer.concat([b, Buffer.alloc(end - b.length), out]))
}
module.exports = { brand }
