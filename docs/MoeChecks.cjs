'use strict'
// Mixture of experts models: what is read from the file, where the parts of it go, models in several files,
// model types the engine does not know. The files are made here and hold no real model.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-moe-')))
process.env.DSH_HOME = path.join(home, 'home')
const { make } = require('./MakeMoe.cjs')
const weights = require('../app/model-weights.cjs')
const lib = require('../app/model-library.cjs')
const { plan } = require('../app/engine.cjs')
const limits = require('../app/device-limits.cjs')
const doctor = require('../app/doctor.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const near = (a, b, by = 0.02) => assert.ok(Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * by), `${a} is not about ${b}`)

async function main() {
  const shape = { layers: 6, experts: 16, used: 2, width: 512, expertWidth: 512, heads: 8, kv: 2, headDim: 64 }
  const dir = path.join(home, 'models')
  fs.mkdirSync(dir, { recursive: true })
  const [one] = make(path.join(dir, 'Single.gguf'), shape), many = make(path.join(dir, 'Many.gguf'), { ...shape, count: 3, layers: 5 })

  // Reading
  const w = weights.inspect(one)
  assert.equal(w.arch, 'qwen3moe'); assert.ok(w.moe)
  near(w.experts, (6 * 3 * 16 * 512 * 512 * 0.5625) / 1048576)
  near(w.tokenBytes, 6 * 2 * 128 * 1.0625)
  const split = weights.inspect(many[0])
  assert.equal(split.parts, 3); near(split.experts, (w.experts * 5) / 6); near(split.total, many.reduce((s, f) => s + fs.statSync(f).size, 0) / 1048576)
  assert.equal(weights.inspect(path.join(dir, 'missing.gguf')), null)
  pass('Experts and memory per token are read from the file, over all its parts')

  const G = 1048576 * 1024
  const row = (name, gb) => ({ name, bytes: gb * G })
  const table = weights.measure({ 'general.architecture': 'x', expert_count: 64 }, [row('per_layer_token_embd.weight', 11.5), row('blk.0.ffn_up_exps.weight', 20), row('blk.0.ffn_up_shexp.weight', 1), row('blk.0.ffn_gate_inp.weight', 1)], 33.5 * 1024)
  near(table.disk, 11.5 * 1024); near(table.resident, 22 * 1024); near(table.experts, 20 * 1024); near(table.always, 2 * 1024)
  assert.equal(weights.measure({ expert_count: 0 }, [row('blk.0.ffn_up.weight', 5)], 5120).moe, false)
  const uneven = weights.measure({ block_count: 4, embedding_length: 1024, 'attention.head_count': 8, 'attention.head_count_kv': [0, 4, 0, 4], expert_count: 4 }, [0, 1, 2, 3].map((i) => row(`blk.${i}.attn_q.weight`, 1)).concat(row('blk.0.ffn_up_exps.weight', 1)), 5120)
  near(uneven.tokenBytes, 8 * 256 * 1.0625)
  pass('A table that stays on the drive needs no memory, and layers without keys take no context memory')

  const layers = (n, names) => Array.from({ length: n }, (_, i) => names(i).map((x) => row(`blk.${i}.${x}.weight`, 0.01))).flat()
  const heads = { 'attention.head_count': 16, 'attention.head_count_kv': 4, embedding_length: 4096, 'attention.key_length': 256, 'attention.value_length': 256 }
  near(weights.measure({ ...heads, 'general.architecture': 'qwen35' }, layers(32, (i) => (i % 4 === 3 ? ['attn_q', 'attn_k'] : ['attn_qkv', 'ssm_conv1d'])), 5417).tokenBytes, 17408)
  near(weights.measure({ ...heads, 'general.architecture': 'falcon-h1' }, layers(32, () => ['attn_k', 'ssm_conv1d']), 5417).tokenBytes, 69632)
  pass('A layer with a state of fixed size takes no context memory, one with both does')
  const gemma = weights.measure({ ...heads, 'general.architecture': 'gemma3', 'attention.sliding_window': 1024 }, layers(48, () => ['attn_k']), 6960)
  near(gemma.tokenBytes, 8 * 2176); near(gemma.window, (40 * 2176 * 2048) / 1048576)
  near(weights.measure({ ...heads, 'general.architecture': 'another', 'attention.sliding_window': 1024 }, layers(48, () => ['attn_k']), 6960).tokenBytes, 48 * 2176)
  pass('Gemma 3 remembers the whole chat in every sixth layer, other types are not guessed')

  // Layout
  const big = { moe: true, resident: 17000, experts: 15500, always: 1500, tokenBytes: 52224 }
  const put = (o) => weights.layout(big, { margin: 1024, freeRam: 20000, ...o })
  const nv = put({ free: 9000, cuda: true }), amd = put({ free: 9000 }), tight = put({ free: 9000, cuda: true, freeRam: 11000 })
  assert.ok(nv.split && nv.ctx >= 32768 && nv.cache > 1024 && nv.ram < big.experts)
  assert.ok(amd.split && !amd.cache && amd.ram < big.experts && amd.ctx === nv.ctx)
  assert.ok(!tight.cache && tight.ram > 11000)
  const whole = put({ free: 24000, cuda: true })
  assert.ok(!whole.split && whole.ctx >= 65536 && whole.ram === 0)
  assert.ok(put({ free: 4000, cuda: true }).ctx >= 8192)
  for (let free = 2000; free <= 48000; free += 500) {
    const x = put({ free, cuda: true })
    const used = x.split && x.card ? big.always + (x.ctx * big.tokenBytes) / 1048576 + (x.cache || 0) : 0
    assert.ok(used <= free, `${free} MiB card would hold ${used}`)
    assert.ok(x.ctx >= 8192)
  }
  assert.ok(Array.from({ length: 100 }, (_, i) => put({ free: 3000 + i * 10, cuda: true })).some((x) => x.card && x.ctx >= 8192 && x.ctx < 12288), 'A card with room for 10,000 tokens still holds a part of the model')
  assert.equal(weights.layout({ ...big, moe: false }, { free: 9000 }), null)
  pass('Context first, then experts, never more than the card holds')

  // Plan and settings
  const real = weights.of
  weights.of = (m) => (m?.fake ? { arch: 'qwen3moe', disk: 0, total: big.resident, ...big, ...m.fake } : real(m))
  try {
    const model = (id, extra = {}) => ({ id, name: id + '.gguf', size: 17000 * 1048576, sha256: '0'.repeat(64), fake: extra })
    const card = { id: 'CUDA0', name: 'NVIDIA GeForce RTX 3080', type: 'cuda', total: 10240, free: 9000 }
    const h = { totalRam: 32000, freeRam: 20000, logical: 16, gpu: card, gpus: [card], totalGpuFree: 9000 }
    const o = { quant: 'big', backend: 'auto', autoContext: true }
    const p = plan(h, o, [model('big')])
    assert.ok(p.spread && p.expertCache > 1024 && p.ctx >= 8192)
    assert.ok(p.cacheRam <= 2048, 'the memory for experts is not given away twice')
    const fromDrive = plan(h, o, [{ ...model('big', { disk: 11500, total: 28500 }), size: 28500 * 1048576 }])
    assert.equal(fromDrive.ctx, p.ctx)
    assert.throws(() => plan({ ...h, freeRam: 6000 }, o, [model('big')]), /Low free memory/)
    const strange = model('new', { arch: 'arch-of-2031' })
    const known = weights.supported
    weights.supported = (a) => a !== 'arch-of-2031'
    try {
      assert.throws(() => plan(h, { ...o, quant: 'new' }, [strange]), /arch-of-2031.*newer engine/)
      assert.equal(plan(h, { ...o, quant: 'auto' }, [strange, model('big')]).quant, 'big')
      const search = { ...model('nomic', { arch: 'nomic-bert' }), size: 90 * 1048576 }, plain = { ...model('q', { arch: 'qwen3' }), name: 'Qwen3-Embedding-0.6B.gguf', size: 600 * 1048576 }
      weights.supported = known
      assert.throws(() => plan(h, { ...o, quant: 'nomic' }, [search]), /writes no text/)
      assert.match(limits.models(h, o, [search]).nomic, /writes no text/)
      assert.equal(plan({ ...h, freeRam: 30000, gpu: null, gpus: [], totalGpuFree: 0 }, { ...o, quant: 'auto' }, [search, plain, model('big')]).quant, 'big')
      weights.supported = (a) => a !== 'arch-of-2031'
      const grey = limits.models({ ...h, freeRam: 6000 }, { ...o }, [strange, model('big')])
      assert.match(grey.new, /newer engine/); assert.match(grey.big, /free memory/)
    } finally { weights.supported = known }
  } finally { weights.of = real }
  pass('Plan, automatic choice and grey settings follow the real need')

  // Adding a model
  fs.writeFileSync(path.join(dir, 'manifest.json'), '[]')
  const at = lib.library(home)
  fs.renameSync(many[1], many[1] + '.away')
  await assert.rejects(at.register(many[2]), /comes in 3 files.*Missing: Many-00002-of-00003\.gguf/)
  fs.renameSync(many[1] + '.away', many[1])
  assert.equal(await at.register(many[2]), 'Many')
  await assert.rejects(at.register(many[0]), /Already registered/)
  await at.register(one)
  const again = lib.library(home)
  assert.equal(again.error, ''); assert.equal(again.models.length, 2)
  assert.equal(again.models[0].name, 'Many-00001-of-00003.gguf'); assert.ok(again.models.every(again.present))
  assert.equal(lib.names([{ ...again.models[0] }])[0].label, 'Many')
  const rows = doctor.weights(home)
  assert.equal(rows.length, 4); assert.equal(rows[1].label, 'Many (file 2 of 3)')
  fs.appendFileSync(many[2], 'x')
  assert.equal(again.present(again.models[0]), false)
  pass('A model in several files is added, checked and named as one')
  console.log('\nMoeChecks OK. ' + n + ' checks passed.')
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true }))
