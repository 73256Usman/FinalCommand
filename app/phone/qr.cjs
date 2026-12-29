'use strict'
// Draws the code that the phone scans. It is made here and not on a website, because it holds a secret.
// The rules are those of ISO 18004, cut down to what is needed: text as bytes, sizes 1 to 13, middle strength (M).
// Per size: words to repair with per block, then how many blocks there are with how many data words.
const SIZES = [
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]],
  [26, [4, 43], [1, 44]], [30, [1, 50], [4, 51]], [22, [6, 36], [2, 37]], [22, [8, 37], [1, 38]],
]
const MARKS = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62]]
// Counting in the field with 256 numbers, in which the repair words are worked out.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256)
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x > 127 ? 0x11d : 0) }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0)
function repair(data, n) {
  let line = [1]
  for (let i = 0; i < n; i++) line = [...line, 0].map((v, k) => v ^ times(line[k - 1] || 0, EXP[i]))
  const rest = [...data, ...Array(n).fill(0)]
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) for (let k = 0; k < line.length; k++) rest[i + k] ^= times(line[k], f) }
  return rest.slice(data.length)
}
const FLIPS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
]
// Short numbers with their own repair bits: which pattern lies over the code, and how big it is.
function sealed(value, bits, key) {
  let rest = value << bits
  for (let i = 31 - Math.clz32(rest); i >= bits; i--) if (rest & (1 << i)) rest ^= key << (i - bits)
  return (value << bits) | rest
}
/** The code as rows of 0 and 1, without the white border that belongs around it. */
function qr(text) {
  const bytes = Buffer.from(text, 'utf8'), version = 1 + SIZES.findIndex(([, ...blocks], i) => blocks.reduce((n, [many, size]) => n + many * size, 0) >= bytes.length + (i < 9 ? 2 : 3))
  if (!version) throw Error('This is too long for a code.')
  const [n, ...groups] = SIZES[version - 1], room = groups.reduce((sum, [many, size]) => sum + many * size, 0), size = 17 + 4 * version
  // The words: what kind, how many, the text, and filling up to the end.
  let bits = '0100' + bytes.length.toString(2).padStart(version < 10 ? 8 : 16, '0') + [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('') + '0000'
  bits = bits.slice(0, room * 8).padEnd(Math.ceil(Math.min(bits.length, room * 8) / 8) * 8, '0')
  const words = bits.match(/.{8}/g).map((b) => parseInt(b, 2))
  for (let i = 0; words.length < room; i++) words.push(i % 2 ? 17 : 236)
  const blocks = []
  for (const [many, length] of groups) for (let i = 0; i < many; i++) blocks.push(words.splice(0, length))
  const fixes = blocks.map((b) => repair(b, n)), longest = Math.max(...blocks.map((b) => b.length)), stream = []
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) stream.push(b[i])
  for (let i = 0; i < n; i++) for (const f of fixes) stream.push(f[i])
  // The fixed parts, which every code of this size has. `held` marks the places that are taken.
  const cell = Array.from({ length: size }, () => new Uint8Array(size)), held = Array.from({ length: size }, () => new Uint8Array(size))
  const put = (r, c, v) => { if (r >= 0 && c >= 0 && r < size && c < size) { cell[r][c] = v ? 1 : 0; held[r][c] = 1 } }
  for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]]) for (let i = -4; i < 5; i++) for (let k = -4; k < 5; k++) { const d = Math.max(Math.abs(i), Math.abs(k)); put(r + i, c + k, d !== 2 && d !== 4) }
  for (let i = 8; i < size - 8; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0) }
  const marks = MARKS[version - 1]
  for (const r of marks) for (const c of marks) if (!held[r][c]) for (let i = -2; i < 3; i++) for (let k = -2; k < 3; k++) put(r + i, c + k, Math.max(Math.abs(i), Math.abs(k)) !== 1)
  // The timing lines run through some of the marks, and the mark wins.
  for (const c of marks.slice(1, -1)) for (const [r0, c0] of [[6, c], [c, 6]]) for (let i = -2; i < 3; i++) for (let k = -2; k < 3; k++) put(r0 + i, c0 + k, Math.max(Math.abs(i), Math.abs(k)) !== 1)
  const label = (mask) => {
    const f = sealed(mask, 10, 0x537) ^ 0x5412
    for (let i = 0; i < 15; i++) {
      const v = (f >> i) & 1
      put(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, v)
      put(8, i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i, v)
    }
    put(size - 8, 8, 1)
  }
  label(0)
  if (version > 6) { const v = sealed(version, 12, 0x1f25); for (let i = 0; i < 18; i++) { const r = Math.floor(i / 3), c = size - 11 + (i % 3); put(r, c, (v >> i) & 1); put(c, r, (v >> i) & 1) } }
  // The words run up and down in pairs of columns, from the right to the left.
  const order = []
  for (let c = size - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < size; i++) for (const k of [c, c - 1]) { const r = up ? size - 1 - i : i; if (!held[r][k]) order.push([r, k]) } }
  // Eight patterns are tried. The one that a camera reads best stays.
  let best
  for (let mask = 0; mask < 8; mask++) {
    label(mask)
    order.forEach(([r, c], i) => { cell[r][c] = ((stream[i >> 3] >> (7 - (i & 7))) & 1) ^ (FLIPS[mask](r, c) ? 1 : 0) })
    const rows = cell.map((r) => r.join('')), bad = penalty(rows)
    if (!best || bad < best.bad) best = { bad, rows }
  }
  return best.rows
}
function penalty(rows) {
  const size = rows.length, columns = rows.map((_, c) => rows.map((r) => r[c]).join(''))
  let bad = 0
  for (const line of [...rows, ...columns]) {
    for (const run of line.match(/0{5,}|1{5,}/g) || []) bad += run.length - 2
    for (let i = 0; i + 11 <= size; i++) { const part = line.slice(i, i + 11); if (part === '10111010000' || part === '00001011101') bad += 40 }
  }
  for (let r = 1; r < size; r++) for (let c = 1; c < size; c++) if (rows[r][c] === rows[r][c - 1] && rows[r][c] === rows[r - 1][c] && rows[r][c] === rows[r - 1][c - 1]) bad += 3
  const dark = rows.join('').replaceAll('0', '').length
  return bad + 10 * Math.floor(Math.abs((dark * 100) / size ** 2 - 50) / 5)
}
module.exports = { qr }
