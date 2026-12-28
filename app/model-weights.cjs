'use strict'
// What a model file really needs: which weights work on every token, which are experts that may wait in
// normal memory, which tables stay on the drive, and how much each token of context takes.
// It is read from the file itself, so a model type that nobody listed here is planned the same way.
const fs = require('node:fs')
const path = require('node:path')
const { minFloor } = require('./context-budget.cjs')
const MiB = 1048576
const PART = /-(\d{5})-of-(\d{5})\.gguf$/i
// All files of a model that comes in parts. A model in one file is its own only part.
function parts(file) {
  const m = PART.exec(file)
  if (!m) return [file]
  return Array.from({ length: Math.min(200, Number(m[2])) }, (_, i) => file.replace(PART, `-${String(i + 1).padStart(5, '0')}-of-${m[2]}.gguf`))
}
const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }
const WANTED = /\.(?:expert_count|expert_used_count|block_count|embedding_length|full_attention_interval|nextn_predict_layers|attention\.(?:head_count|head_count_kv|key_length|value_length|kv_lora_rank|sliding_window|recurrent_layers))$|^general\.architecture$/
class More extends Error {}
function header(file) {
  const size = fs.statSync(file).size, fd = fs.openSync(file, 'r')
  let b = Buffer.alloc(0)
  const fill = (n) => {
    const next = Buffer.allocUnsafe(n)
    b.copy(next)
    fs.readSync(fd, next, b.length, n - b.length, b.length)
    b = next
  }
  try {
    for (let want = Math.min(size, 16 * MiB); ; want = Math.min(size, want * 2)) {
      fill(want)
      try {
        const found = parse(b, size)
        // The last weights would begin behind the end of the file: its download ended early.
        return found.rows.some((r) => r.bytes < 0) ? null : found
      } catch (e) {
        // Large word lists push the table of weights further back.
        if (!(e instanceof More) || want >= size || want >= 512 * MiB) return null
      }
    }
  } finally {
    fs.closeSync(fd)
  }
}
function parse(b, size) {
  if (b.toString('ascii', 0, 4) !== 'GGUF' || ![2, 3].includes(b.readUInt32LE(4))) throw Error('not a GGUF')
  let o = 24
  const need = (n) => { if (!(n >= 0) || o + n > b.length) throw new More() }
  const u32 = () => (need(4), (o += 4), b.readUInt32LE(o - 4))
  const u64 = () => (need(8), (o += 8), Number(b.readBigUInt64LE(o - 8)))
  const str = () => { const n = u64(); need(n); o += n; return b.toString('utf8', o - n, o) }
  const one = (t) => {
    const n = SIZE[t]
    if (!n) throw Error('unknown value')
    need(n)
    o += n
    return t === 6 ? b.readFloatLE(o - n) : t === 12 ? b.readDoubleLE(o - n) : n === 1 ? b[o - n] : n === 2 ? b.readUInt16LE(o - n) : n === 4 ? b.readUInt32LE(o - n) : Number(b.readBigUInt64LE(o - n))
  }
  const value = (t, keep) => {
    if (t === 8) return str()
    if (t !== 9) return one(t)
    const type = u32(), n = u64()
    if (SIZE[type] && !keep) { need(n * SIZE[type]); o += n * SIZE[type]; return null }
    const rows = []
    for (let i = 0; i < n; i++) { const v = value(type, false); if (keep && i < 4096) rows.push(v) }
    return rows
  }
  const tensors = Number(b.readBigUInt64LE(8)), pairs = Number(b.readBigUInt64LE(16)), info = {}
  let align = 32
  for (let i = 0; i < pairs; i++) {
    const k = str(), t = u32(), v = value(t, WANTED.test(k))
    if (k === 'general.alignment') align = v || 32
    else if (WANTED.test(k)) info[k.replace(/^(?!general\.)[^.]+\./, '')] = v
  }
  const rows = []
  for (let i = 0; i < tensors; i++) {
    const name = str(), dims = u32()
    need(dims * 8 + 12)
    o += dims * 8 + 4
    rows.push({ name, at: u64() })
  }
  // The distance to the next one is the size, whatever the number format is.
  const start = Math.ceil(o / align) * align, order = rows.slice().sort((x, y) => x.at - y.at)
  order.forEach((r, i) => (r.bytes = (order[i + 1]?.at ?? size - start) - r.at))
  return { info, rows }
}
const EXPERT = /(?:^|[._])(?:exps|experts?)(?:[._]|$)|_exps\b/i
const TABLE = /per_layer|engram|n_?gram/i
const cache = new Map()
function inspect(file) {
  try {
    const all = parts(file), stats = all.map((f) => fs.statSync(f))
    const key = all[0] + stats.map((s) => `:${s.size}:${s.mtimeMs}`).join('')
    if (cache.has(key)) return cache.get(key)
    const heads = all.map(header)
    if (heads.some((h) => !h)) return null
    const result = { ...measure(heads[0].info, heads.flatMap((h) => h.rows), stats.reduce((n, s) => n + s.size, 0) / MiB), parts: all.length }
    cache.set(key, result)
    return result
  } catch {
    return null
  }
}
function measure(info, rows, total) {
  const sum = (test) => rows.reduce((n, r) => n + (test(r) ? r.bytes : 0), 0) / MiB
  // The engine reads single rows of such a table from the drive when it is larger than 4 GiB.
  const table = (r) => TABLE.test(r.name) && r.bytes > 4096 * MiB
  const experts = sum((r) => !table(r) && EXPERT.test(r.name) && !/shexp|gate_inp/.test(r.name))
  const disk = sum(table)
  const count = Math.max(0, ...[].concat(info.expert_count || 0))
  return { arch: info['general.architecture'] || '', total, disk, resident: total - disk, moe: count > 1 && experts > 0, experts, always: total - disk - experts, ...perToken(info, rows), fixed: hybrid(rows) }
}
// Some layers without keys of their own: they keep a state of fixed size, and the engine saves copies of it.
const hybrid = (rows) => {
  const all = new Set(rows.map((r) => /^blk\.(\d+)\./.exec(r.name)?.[1]).filter(Boolean))
  return rows.some((r) => /^blk\.\d+\.(?:ssm|time_mix|shortconv)/.test(r.name)) && all.size > 0
}
// Bytes that one token of context takes with 8 bit memory, zero when the file does not say it, and the memory in MiB of
// the layers that only remember the last tokens.
function perToken(info, rows) {
  const most = (v) => (Array.isArray(v) ? Math.max(0, ...v) : Number(v) || 0)
  const heads = most(info['attention.head_count']), embd = most(info.embedding_length)
  // Only layers with keys of their own remember every token. Others keep a state of fixed size.
  const layers = new Set(rows.map((r) => /^blk\.(\d+)\.attn_(?:k|q|qkv|kv_a_mqa|k_b|q_a)\.weight$/.exec(r.name)?.[1]).filter(Boolean))
  const recurrent = info['attention.recurrent_layers'], names = new Set(rows.map((r) => r.name))
  const state = new Set(rows.map((r) => /^blk\.(\d+)\.ssm_/.exec(r.name)?.[1]))
  const own = [...layers].filter((n) => !(Array.isArray(recurrent) && recurrent[n]) && !(state.has(n) && !names.has(`blk.${n}.attn_k.weight`)))
  if (!heads || !embd || !own.length) return { tokenBytes: 0, window: 0 }
  const rank = most(info['attention.kv_lora_rank'])
  if (rank) return { tokenBytes: own.length * (rank + 64 * heads) * 1.0625, window: 0 }
  const kv = info['attention.head_count_kv'] ?? heads
  const both = (most(info['attention.key_length']) || embd / heads) + (most(info['attention.value_length']) || embd / heads)
  const each = (list) => list.reduce((sum, n) => sum + (Array.isArray(kv) ? kv[n] || 0 : kv), 0) * both * 1.0625
  // In Gemma 3 only every sixth layer remembers the whole chat. The others hold the window and one batch.
  const near = info['general.architecture'] === 'gemma3' && most(info['attention.sliding_window'])
  if (!near) return { tokenBytes: each(own), window: 0 }
  const full = own.filter((n) => n % 6 === 5)
  return { tokenBytes: each(full), window: ((each(own) - each(full)) * (near + 1024)) / MiB }
}
const of = (m, root = path.resolve(__dirname, '..')) => m?.inside || (m?.name ? inspect(path.join(root, 'models', m.name)) : null)
// Memory in MiB that a model takes when all of it is loaded.
const resident = (m) => { const w = module.exports.of(m); return w?.disk ? w.resident : (m?.size || 0) / MiB }

const SCRATCH = 900 // Work buffers of the graphics card.
// How a mixture of experts is laid out on this PC. Null when it is no such model.
function layout(w, { free, margin = 1024, most = 262144, shared = false, freeRam = 0, cuda = false }) {
  if (!w?.moe || !w.tokenBytes) return null
  const each = (w.tokenBytes * 1.15) / MiB // The work buffers grow a little with the context too.
  const step = (n) => Math.floor(Math.min(n, most) / 256) * 256
  if (!free || shared) return { ctx: 0, split: false, ram: w.resident, card: 0 }
  const whole = step((free - margin - SCRATCH - w.resident) / each)
  if (whole >= Math.min(32768, most)) return { ctx: whole, split: false, ram: 0, card: w.resident }
  // Too large for the card. Context comes first up to a point, because without it no job can be done,
  // then the card is filled with experts. The others wait in normal memory.
  const room = free - margin - SCRATCH - w.always
  if (room / each < 8192) return { ctx: minFloor, split: true, ram: w.resident, card: 0 }
  const ctx = step(Math.min(131072, Math.max(Math.min(minFloor, room / each), (room * 0.4) / each, Math.min(32768, (room * 0.75) / each))))
  const left = Math.max(0, room - ctx * each)
  // All experts in normal memory and the ones in use kept on the card wrote 88 instead of 46 tokens a second here.
  // Through Vulkan the same setting made reading four times slower, so only NVIDIA cards get it.
  // The experts are read through the file, so three quarters of them in memory were enough for that speed.
  const kept = w.experts * 0.75
  if (cuda && left >= 1024 && kept <= freeRam) return { ctx, split: true, ram: kept, card: w.always + left, cache: Math.floor(left) }
  return { ctx, split: true, ram: Math.max(0, w.experts - left), card: w.always + left }
}
// Types for search lists and sound. The engine knows them, but they write no text.
const SILENT = /bert|t5encoder|wavtokenizer|embedding|-embed$/
// A model type that this engine does not know cannot start, whatever the settings are.
const known = new Map()
function supported(arch, root = path.resolve(__dirname, '..')) {
  if (!arch) return true
  if (SILENT.test(arch)) return false
  if (!known.size)
    for (const way of ['cuda', 'vulkan', 'cpu']) {
      try {
        known.set(way, fs.readFileSync(path.join(root, 'runtime', way, 'llama.dll')).toString('latin1'))
        break
      } catch {}
    }
  const [text] = known.values()
  if (!text) return true
  // A short name can be stored as the end of a longer one, such as qwen2 in rwkv6qwen2.
  for (let at = -1; (at = text.indexOf(arch + '\0', at + 1)) >= 0; ) if (/\0[a-z0-9_-]*$/.test(text.slice(Math.max(0, at - 60), at))) return true
  return false
}
// Why a model of this type cannot be used, or an empty string.
const unfit = (arch, root) =>
  module.exports.supported(arch, root) ? '' : SILENT.test(arch) ? `This model is of the type "${arch}". It makes search lists or sound and writes no text, so it cannot answer here.` : `This model is of the type "${arch}", which the engine in this app does not know yet. It needs a newer engine, which a newer version of the app may bring.`
module.exports = { inspect, parse, measure, of, resident, layout, parts, supported, unfit, PART, forget: () => known.clear() }
