'use strict'
// Builds a mixture of experts model with meaningless weights. It writes nonsense, but it loads, takes memory
// and computes exactly like a real one of that shape, so memory plans and speed can be tested without a download.
// node docs/MakeMoe.cjs <file.gguf> [--layers 2] [--experts 8] [--used 2] [--width 256] [--expert-width 256] [--parts 1] [--arch qwen3moe]
const fs = require('node:fs'), path = require('node:path')
function make(file, { layers = 2, experts = 8, used = 2, width = 256, expertWidth = 256, count = 1, arch = 'qwen3moe', from, heads = 4, kv = 2, headDim = 64, train = 131072 } = {}) {
  const str = (s) => { const b = Buffer.from(s), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]) }
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const f32 = (n) => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b }
  const pair = { s: (k, v) => Buffer.concat([str(k), u32(8), str(v)]), i: (k, v) => Buffer.concat([str(k), u32(4), u32(v)]), f: (k, v) => Buffer.concat([str(k), u32(6), f32(v)]), w: (k, v) => Buffer.concat([str(k), u32(2), Buffer.from([v & 255, v >> 8])]) }
  const words = tokenizer(from)
  const meta = [
    pair.s('general.architecture', arch), pair.s('general.name', 'Test experts'), pair.i('general.file_type', 15), pair.i('general.quantization_version', 2),
    pair.i(arch + '.block_count', layers), pair.i(arch + '.context_length', train), pair.i(arch + '.embedding_length', width), pair.i(arch + '.feed_forward_length', width * 3),
    pair.i(arch + '.attention.head_count', heads), pair.i(arch + '.attention.head_count_kv', kv), pair.i(arch + '.attention.key_length', headDim), pair.i(arch + '.attention.value_length', headDim),
    pair.f(arch + '.attention.layer_norm_rms_epsilon', 1e-6), pair.f(arch + '.rope.freq_base', 1e6),
    pair.i(arch + '.expert_count', experts), pair.i(arch + '.expert_used_count', used), pair.i(arch + '.expert_feed_forward_length', expertWidth), ...words.pairs,
  ]
  const Q4 = 12, F = 0, rows = [], add = (name, type, ...dims) => rows.push({ name, type, dims, bytes: (dims.reduce((a, b) => a * b, 1) * (type === Q4 ? 144 / 256 : 4)) })
  add('token_embd.weight', Q4, width, words.size); add('output_norm.weight', F, width); add('output.weight', Q4, width, words.size)
  for (let i = 0; i < layers; i++) {
    const b = `blk.${i}.`
    add(b + 'attn_norm.weight', F, width); add(b + 'attn_q.weight', Q4, width, heads * headDim); add(b + 'attn_k.weight', Q4, width, kv * headDim); add(b + 'attn_v.weight', Q4, width, kv * headDim); add(b + 'attn_output.weight', Q4, heads * headDim, width)
    add(b + 'attn_q_norm.weight', F, headDim); add(b + 'attn_k_norm.weight', F, headDim); add(b + 'ffn_norm.weight', F, width); add(b + 'ffn_gate_inp.weight', F, width, experts)
    add(b + 'ffn_gate_exps.weight', Q4, width, expertWidth, experts); add(b + 'ffn_down_exps.weight', Q4, expertWidth, width, experts); add(b + 'ffn_up_exps.weight', Q4, width, expertWidth, experts)
  }
  // Every block holds random numbers around zero, so nothing overflows.
  const noise = { [Q4]: Buffer.alloc(144 * 65536), [F]: Buffer.alloc(4 * 65536) }
  let seed = 7
  const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8
  for (let i = 0; i < noise[Q4].length; i += 144) {
    noise[Q4].fill(160, i, i + 8); noise[Q4].writeUInt16LE(0x1400, i + 12); noise[Q4].writeUInt16LE(0x1f80, i + 14)
    for (let j = 16; j < 144; j += 2) noise[Q4].writeUInt16LE(random() & 65535, i + j)
  }
  for (let i = 0; i < noise[F].length; i += 4) noise[F].writeFloatLE(1 + ((random() % 1000) - 500) / 5000, i)
  const files = count === 1 ? [file] : Array.from({ length: count }, (_, i) => file.replace(/\.gguf$/i, `-${String(i + 1).padStart(5, '0')}-of-${String(count).padStart(5, '0')}.gguf`))
  files.forEach((f, part) => {
    const mine = rows.filter((_, i) => Math.floor((i * count) / rows.length) === part)
    const pairs = [...(part ? [] : meta), ...(count > 1 ? [pair.w('split.no', part), pair.w('split.count', count), Buffer.concat([str('split.tensors.count'), u32(5), u32(rows.length)])] : [])]
    const pad = (n) => (32 - (n % 32)) % 32
    let at = 0
    const table = mine.map((r) => { const b = Buffer.concat([str(r.name), u32(r.dims.length), ...r.dims.map(u64), u32(r.type), u64(at)]); at += r.bytes + pad(r.bytes); return b })
    const head = Buffer.concat([Buffer.from('GGUF'), u32(3), u64(mine.length), u64(pairs.length), ...pairs, ...table])
    const fd = fs.openSync(f, 'w')
    fs.writeSync(fd, Buffer.concat([head, Buffer.alloc(pad(head.length))]))
    for (const r of mine) {
      for (let left = r.bytes; left > 0; left -= noise[r.type].length) fs.writeSync(fd, noise[r.type], 0, Math.min(left, noise[r.type].length))
      fs.writeSync(fd, Buffer.alloc(pad(r.bytes)))
    }
    fs.closeSync(fd)
  })
  return files
}
// The word list comes from a model that is already here, or a tiny one of its own.
function tokenizer(from) {
  if (!from) {
    const str = (s) => { const b = Buffer.from(s), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]) }
    const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }, u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
    const tokens = Array.from({ length: 512 }, (_, i) => `<t${i}>`)
    return { size: 512, pairs: [Buffer.concat([str('tokenizer.ggml.model'), u32(8), str('gpt2')]), Buffer.concat([str('tokenizer.ggml.tokens'), u32(9), u32(8), u64(512), ...tokens.map(str)])] }
  }
  const fd = fs.openSync(from, 'r'), b = Buffer.alloc(24 << 20)
  fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd)
  const S = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }
  let o = 24, size = 0
  const pairs = [], n64 = () => ((o += 8), Number(b.readBigUInt64LE(o - 8))), text = () => { const n = n64(); o += n; return b.toString('utf8', o - n, o) }
  const skip = (t) => { if (t === 8) return void text(); if (t !== 9) return void (o += S[t]); const e = b.readUInt32LE(o); o += 4; const c = n64(); if (S[e]) o += S[e] * c; else for (let i = 0; i < c; i++) skip(e); return c }
  for (let i = Number(b.readBigUInt64LE(16)); i > 0; i--) {
    const start = o, k = text(), t = b.readUInt32LE(o)
    o += 4
    const c = skip(t)
    if (k === 'tokenizer.ggml.tokens') size = c
    if (/^tokenizer\./.test(k)) pairs.push(Buffer.from(b.subarray(start, o)))
  }
  return { size, pairs }
}
module.exports = { make }
if (require.main === module) {
  const [file, ...rest] = process.argv.slice(2), o = {}
  const names = { '--layers': 'layers', '--experts': 'experts', '--used': 'used', '--width': 'width', '--expert-width': 'expertWidth', '--parts': 'count', '--heads': 'heads', '--kv': 'kv', '--head-dim': 'headDim' }
  for (let i = 0; i < rest.length; i += 2) o[names[rest[i]] || rest[i].slice(2)] = names[rest[i]] ? Number(rest[i + 1]) : rest[i + 1]
  console.log(make(path.resolve(file), o).join('\n'))
}
