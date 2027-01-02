'use strict'
// Context size: grows and shrinks with the device, remembers each device and model, respects real speed.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-tuning-'))
process.env.FINALCOMMAND_STATE = state
// The engine itself is never started here. What it would be started with is written down.
const child = require('node:child_process'), Events = require('node:events'), { spawn } = child, started = []
child.spawn = (file, args, o) => {
  if (!/llama-server/.test(file)) return spawn(file, args, o)
  started.push(args.join(' '))
  const p = Object.assign(new Events(), { stdout: new Events(), stderr: new Events(), kill() {} })
  setImmediate(() => { p.stderr.emit('data', Buffer.from(says)); p.emit('exit', 1) })
  return p
}
let says = ''
const tuning = require('../app/device-tuning.cjs')
const { Engine, plan, contextFor, models } = require('../app/engine.cjs')
let count = 0
const check = (ok, text) => (assert.ok(ok, text), count++)
const model = models.find((m) => m.id === 'Q4_K_M')
const desk = { cpu: 'Test CPU', battery: false, totalRam: 32000, freeRam: 20000, logical: 16, gpu: { type: 'cuda', id: 'CUDA0', name: 'Card', total: 10240, free: 8600 } }
const auto = { autoContext: true, backend: 'auto', quant: 'Q4_K_M', ctx: 32768 }
const size = (h, o = {}) => plan(h, { ...auto, ...o }).ctx

async function run() {
  // Memory and speed together
  const full = size(desk)
  check(full > 60000, 'A roomy card gets a large context')
  // The last graphics memory is only taken by a chat that needs it.
  const long = { needs: 60000 }, most = size(desk, long)
  check(full === 65536 && most > full, 'A new chat leaves graphics memory free, a long one gets all of it')
  check(size({ ...desk, gpu: { ...desk.gpu, total: 24576, free: 22000 } }) > full, 'A large card is not held back')
  tuning.learn(desk, model, { read: { tokens: 100, speed: 5 } })
  check(size(desk) === full, 'A short prompt is no measure of speed')
  tuning.learn(desk, model, { read: { tokens: 9000, speed: 300 } })
  check(size(desk) === 17920, 'A slow device gets a size that it can read again in about a minute')
  tuning.learn({ ...desk, cpu: 'Slow' }, model, { read: { tokens: 9000, speed: 20 } })
  check(size({ ...desk, cpu: 'Slow' }) === 12288, 'Slow devices still keep room for a job')
  tuning.learn({ ...desk, cpu: 'Fast' }, model, { read: { tokens: 9000, speed: 3600 } })
  check(size({ ...desk, cpu: 'Fast' }) === full, 'Speed never gives more than memory allows')
  check(size({ ...desk, cpu: 'New' }) === full, 'Another device is not affected')
  tuning.reset()
  check(size(desk) === 17920, 'The measurement survives a restart')

  // Processor only
  const cpu = { ...desk, cpu: 'Workstation', gpu: null, freeRam: 40000 }
  check(size(cpu) === 12288, 'An unmeasured processor starts careful')
  tuning.learn(cpu, model, { read: { tokens: 4000, speed: 400 } })
  check(size(cpu) === 23808, 'A fast processor gets more')
  check(size({ ...cpu, battery: true }) <= 12288, 'Battery stays careful')
  check(size({ ...cpu, freeRam: 10500 }) <= 24000 && size({ ...cpu, freeRam: 10500 }) >= 12288, 'Little free memory limits it')

  // Sizes that did not start
  const odd = { ...desk, cpu: 'Odd' }
  tuning.tooBig(odd, model, most)
  check(size(odd, long) < most && size(odd, long) >= most * 0.7, 'A size that failed is not tried again')
  check(size({ ...odd, gpu: { ...odd.gpu, free: 9400 } }, long) > most, 'More free memory lifts that limit')
  tuning.worked(odd, model, most)
  check(size(odd, long) === most, 'It is lifted once the size works')
  check(size(desk, { autoContext: false, ctx: 32768 }) === 32768, 'A size chosen by hand is never changed')

  // Pictures
  const fresh = { ...desk, cpu: 'Pictures' }
  const seen = size(fresh, { vision: true, ...long })
  check(seen > 32768 && seen < size(fresh, long), 'A picture keeps most of the context')
  check(contextFor({ ...fresh, gpu: { ...fresh.gpu, free: 6000 } }, model, 512, true) === 12288, 'Little graphics memory stays careful with pictures')

  // The engine's own lines, in broken pieces
  const got = []
  const feed = tuning.meter((x) => got.push(x))
  feed('x | prompt eval time =    2000.00 ms /  80')
  feed('00 tokens (0.25 ms per token)\n y |        eval time =  1000.00 ms /   150 tokens (6 ms')
  feed(' per token)\n')
  check(got.length === 2 && got[0].read.tokens === 8000 && got[0].read.speed === 4000 && got[1].write.speed === 150, 'Speeds are read from the engine')

  // Growing while a chat runs
  let boots = 0, last
  const engine = () => {
    const e = new Engine(() => {}, () => false)
    clearInterval(e.timer)
    e.free = 8600
    e.scan = async () => ({ ...desk, cpu: 'Grow', gpu: { ...desk.gpu, free: e.free } })
    e.sampleMemory = async () => e.spare
    e.boot = async (v, c) => {
      boots++
      last = c
      if (e.refuse && c.ctx > e.refuse) throw Error('out of memory')
      e.proc = { kill() {} }
    }
    return e
  }
  const e = engine()
  e.free = 7200
  await e.load(auto)
  const small = e.state.ctx
  e.spare = 3000
  await e.load({ ...auto, allowGrow: true, needs: small * 0.3 })
  check(boots === 1, 'A short chat never waits for a resize')
  e.free = 9000
  await e.load({ ...auto, allowGrow: false, needs: small * 0.9 })
  check(boots === 1, 'No resize while another request runs')
  await e.load({ ...auto, quant: 'auto', allowGrow: true, needs: small * 0.6 })
  check(boots === 2 && e.state.ctx > small * 1.25, 'A long chat gets more room when memory became free')
  check(last.quant === 'Q4_K_M', 'It keeps the same model')
  await e.load({ ...auto, allowGrow: true, needs: e.state.ctx * 0.9 })
  check(boots === 2, 'It does not resize again within a minute')
  e.grewAt = 0
  e.spare = 900
  await e.load({ ...auto, allowGrow: true, needs: e.state.ctx * 0.9 })
  check(boots === 2, 'Without spare memory nothing restarts')
  e.grewAt = 0
  e.spare = 5000
  e.free = 6000
  const held = e.state.ctx
  await e.load({ ...auto, allowGrow: true, needs: held * 0.9 })
  check(e.state.ctx >= held, 'A resize for more room never ends with less')
  e.stop()

  // One long job on a card where nothing else changes. The free memory follows from the size that was really started.
  {
    const MiB = 1048576, weights = require('../app/model-weights.cjs')
    const own = (name, arch, resident, layer) => ({ id: name, name: name + '.gguf', size: resident * MiB, sha256: name.padEnd(64, '0'), header: { arch, ctxTrain: 262144, isQwen35: arch === 'qwen35' },
      inside: weights.measure({ 'general.architecture': arch, 'attention.head_count': 16, 'attention.head_count_kv': 4, embedding_length: 4096, 'attention.key_length': 256, 'attention.value_length': 256 }, Array.from({ length: 32 }, (_, i) => layer(i)).flat().map((n) => ({ name: n, bytes: 1000 })), resident) })
    const mixed = own('mixed', 'qwen35', 5417, (i) => (i % 4 === 3 ? [`blk.${i}.attn_k.weight`] : [`blk.${i}.attn_qkv.weight`, `blk.${i}.ssm_conv1d.weight`]))
    const plainOne = own('plain', 'llama', 4693, (i) => [`blk.${i}.attn_k.weight`])
    const clock = Date.now, { active } = require('../app/model-library.cjs'), there = active.present
    active.present = () => true
    try {
      for (const [m, each, loaded] of [[mixed, 17408, 4872], [plainOne, 69632, 4410]]) for (const free of [7200, 9200, 11000, 15000]) for (const buffers of [400, 900]) {
        const e = new Engine(() => {}, () => false), sizes = [], h = { ...desk, cpu: `Job ${m.id} ${free} ${buffers}`, gpu: { ...desk.gpu, total: free + 800, free } }
        clearInterval(e.timer)
        const spare = (c) => free - loaded - buffers - (c.ctx * each * (c.kvType === 'q4_0' ? 0.53 : 1)) / MiB
        e.scan = async () => h
        e.pulse = async () => {}
        e.sampleMemory = async () => Math.round(spare(e.state))
        e.boot = async (v, c) => { assert.ok(spare(c) > 200, `${m.id}, ${free} MiB free: ${c.ctx} leaves too little`); sizes.push(c.ctx); e.proc = { kill() {} }; e.state.capabilities = m.header; e.state.tokenBytes = m.inside.tokenBytes }
        models.push(m)
        let now = clock()
        Date.now = () => now
        for (let needs = 4300; needs < 60000; needs += 2000) { await e.load({ ...auto, quant: m.id, allowGrow: true, needs: Math.min(needs, (e.state.ctx || needs) * 0.9) }); now += 61000 }
        Date.now = clock
        models.pop()
        e.proc = null
        check(sizes.length <= 3 && sizes.every((n, i) => !i || n > sizes[i - 1]), `${m.id}, ${free} MiB free, ${buffers} MiB of buffers: each new start brings more room (${sizes})`)
      }
      // A model that was made for short texts is never started again for more than it can use.
      const brief = { ...plainOne, id: 'brief', name: 'brief.gguf', sha256: 'brief'.padEnd(64, '0'), header: { arch: 'phi3', ctxTrain: 4096 } }
      const s = engine(), starts = boots, boot = s.boot
      s.boot = async (v, c) => { await boot(v, c); s.state.ctx = Math.min(c.ctx, 4096); s.state.capabilities = brief.header; s.state.tokenBytes = brief.inside.tokenBytes }
      s.spare = 3000
      models.push(brief)
      for (let i = 0; i < 4; i++) { s.grewAt = 0; await s.load({ ...auto, quant: 'brief', allowGrow: true, needs: 3000 }) }
      check(boots === starts + 1, `A model for 4096 tokens starts once: ${boots - starts}`)
      s.stop()
      // A model of a kind that the app does not know keeps its careful size.
      const odd = { ...plainOne, id: 'odd', name: 'odd.gguf', sha256: 'odd'.padEnd(64, '0'), header: null, inside: null }, u = engine(), careful = boots
      models.push(odd)
      u.spare = 3000
      for (let i = 0; i < 2; i++) { u.grewAt = 0; await u.load({ ...auto, quant: 'odd', allowGrow: true, needs: 7000 }) }
      check(boots === careful + 1 && u.state.ctx === 8192, `An unknown kind of model is not grown: ${u.state.ctx}`)
      u.stop()
      models.pop()
      // When the larger model does not start, Auto takes a smaller one that can answer.
      const search = { ...plainOne, id: 'search', name: 'Qwen3-Embedding-0.6B.gguf', size: 600 * MiB, sha256: 'search'.padEnd(64, '0') }, little = { ...plainOne, id: 'little', name: 'little.gguf', size: 2500 * MiB, sha256: 'little'.padEnd(64, '0') }
      models.push(plainOne, search, little)
      const known = models.splice(0, models.length - 3), t = engine(), tried = []
      t.boot = async (v, c) => { tried.push(c.quant); if (c.quant === 'plain') throw Error('out of memory'); t.proc = { kill() {} } }
      t.free = 11000
      await t.load({ ...auto, quant: 'auto' })
      check(tried[0] === 'plain' && t.state.quant === 'little', `A file for search lists is no smaller model: ${tried}`)
      t.stop()
      models.splice(0, models.length, ...known.filter((m) => m !== brief))
    } finally { Date.now = clock; active.present = there }
    // Gemma 3 also holds a window that does not grow, and a larger relative of Qwen3.5 takes more for each token.
    const gemma = { ...plainOne, id: 'gemma', name: 'gemma.gguf', header: { arch: 'gemma3', ctxTrain: 131072 }, inside: { arch: 'gemma3', resident: 6960, tokenBytes: 17408, window: 1500 } }
    const wideOne = { ...mixed, inside: { ...mixed.inside, tokenBytes: 17408 * 3 } }
    for (const m of [gemma, wideOne]) {
      const free = 11000, ctx = contextFor({ ...desk, gpu: { ...desk.gpu, free } }, m)
      check(ctx > 8192 && m.inside.resident + (m.inside.window || 0) + (ctx * m.inside.tokenBytes) / MiB + 1200 < free, `${m.id}: ${ctx} tokens fit beside the work buffers`)
    }
    // More free memory never means less room, and layers that keep a state of fixed size cost nothing per token.
    let last = 0
    for (let free = 6900; free <= 9400; free += 100) {
      const now = contextFor({ ...desk, gpu: { ...desk.gpu, free } }, mixed)
      check(now >= last, `${free} MiB free gives ${now} after ${last}`)
      last = now
    }
    check(last > 65536, 'A model that remembers little per token gets the room that fits')
  }
  // The larger size does not start after all: the one that ran a moment ago comes back, on the same card.
  const back = engine()
  back.free = 7200
  await back.load(auto)
  const ranAt = back.state.ctx
  back.refuse = ranAt
  back.spare = 3000
  const from = boots
  await back.load({ ...auto, allowGrow: true, needs: ranAt * 0.6 })
  check(back.state.ctx === ranAt && last.backend === 'cuda' && boots > from + 1, 'When the larger size fails, the earlier one is used again')
  back.stop()
  // Much free memory is no reason to take all of it for a chat that needs little.
  const other = (cpu) => { const e = engine(); e.scan = async () => ({ ...desk, cpu, gpu: { ...desk.gpu, free: e.free } }); return e }
  const wise = other('Step')
  wise.free = 7200
  await wise.load(auto)
  wise.spare = 6000
  const least = wise.state.ctx
  await wise.load({ ...auto, allowGrow: true, needs: least * 0.6 })
  check(wise.state.ctx > least && wise.state.ctx <= Math.max(65536, least * 0.6 * 3.5), 'A chat grows step by step: ' + wise.state.ctx)
  wise.stop()
  // Pictures: who reads them does not change when the chat grows, and a size measured without them is not used with them.
  {
    const vision = require('../app/vision.cjs'), { exists } = vision, { freemem } = os
    vision.exists = () => true
    os.freemem = () => 16e9
    try {
      const v = other('Eyes'), see = { ...auto, vision: true, allowGrow: true }
      v.free = 8600
      await v.load({ ...see, eyes: 'cpu' })
      const had = v.state.ctx
      check(v.state.eyes === 'cpu' && plan({ ...desk, cpu: 'Eyes', gpu: { ...desk.gpu, free: 9900 } }, { ...see, needs: had * 0.65 }).eyes === 'card', 'With this much room the card could read the pictures')
      v.spare = 3000
      await v.load({ ...see, needs: had * 0.65 })
      check(v.state.ctx > had && v.state.eyes === 'cpu', `The processor goes on reading the pictures: ${v.state.ctx}, ${v.state.eyes}`)
      v.stop()
      const low = (e, freeRam) => { const scan = e.scan; e.scan = async () => ({ ...(await scan()), freeRam }); return e }, n = low(other('First picture'), 7000)
      n.free = 7200
      await n.load(auto)
      const without = n.state.ctx
      check(!n.state.vision, 'With little normal memory the part for pictures does not wait there')
      n.spare = 6000
      await n.load({ ...see, needs: without * 0.6 })
      check(n.state.vision && n.state.ctx === without, `The first picture does not come with a larger size: ${n.state.ctx} after ${without}`)
      n.stop()
      // With enough of it the part waits there from the start (issue 289). The picture then needs no start at all, and a chat that grows has its size from a start with the part.
      const w = other('Waiting part')
      w.free = 7200
      await w.load(auto)
      const at = w.state.ctx, began = boots
      w.spare = 6000
      await w.load({ ...see, needs: at * 0.3 })
      check(w.state.vision && w.state.eyes === 'cpu' && w.state.ctx === at && boots === began, `A picture needs no new start where the part waits: ${w.state.ctx} after ${at}, ${boots - began} starts`)
      await w.load({ ...see, needs: at * 0.6 })
      check(w.state.ctx > at && w.state.eyes === 'cpu', `The chat grows, and the processor goes on reading the pictures: ${w.state.ctx}, ${w.state.eyes}`)
      w.stop()
    } finally { vision.exists = exists; os.freemem = freemem }
  }
  // Another chat begins its answer while the free memory is being looked up.
  const two = engine()
  two.free = 7200
  await two.load(auto)
  const calm = boots
  two.sampleMemory = async () => { await new Promise((r) => setTimeout(r, 30)); return 3000 }
  const growing = two.load({ ...auto, allowGrow: true, needs: two.state.ctx * 0.6 })
  await two.load(auto)
  await growing
  check(boots === calm, 'The model is not taken away from a chat that began in the meantime')
  two.stop()

  // Other programs fill the card while a chat runs
  const g = engine(), pick = { ...auto, quant: 'auto' }
  g.free = 8600
  await g.load(pick)
  const first = g.state.quant, wide = g.state.ctx, ran = boots
  const press = async (free) => { g.spare = free; g.readyAt = Date.now() - 100000; g.trend = {}; await g.pulse(); await g.pulse() }
  await press(350)
  check(g.state.resize < wide, 'Pressure on the card is noticed')
  await g.load({ ...pick, allowResize: true, needs: wide * 0.45 })
  check(boots === ran && g.state.ctx === wide, 'No restart for a size that this chat would outgrow at once')
  // Unloading frees so much that the larger file would fit.
  g.free = 9900
  check(plan({ ...desk, cpu: 'Grow', gpu: { ...desk.gpu, free: 9900 } }, pick).quant !== first, 'Auto alone would now take the larger file')
  await g.load({ ...pick, allowResize: true, needs: 14000 })
  check(boots === ran + 1 && g.state.ctx < wide && g.state.ctx >= 28000, 'It takes less room, and still enough for the chat')
  check(g.state.quant === first, 'Under pressure the same file stays')
  const less = g.state.ctx
  g.spare = 6000
  g.grewAt = 0
  await g.load({ ...pick, allowGrow: true, needs: less * 0.55 })
  check(g.state.ctx <= wide * 0.85, 'It does not go back to the size that was too much')
  g.stop()

  // Learning from a failed start
  const f = engine()
  f.free = 8600
  f.refuse = 40000
  await f.load({ ...auto, quant: 'Q4_K_M' })
  check(f.state.ctx === 32768, 'A failed start falls back to a smaller size')
  f.stop()
  const known = JSON.parse(fs.readFileSync(tuning.place(), 'utf8'))
  check(Object.keys(known.pairs).some((k) => k.startsWith('Grow |') && known.pairs[k].failed), 'The failed size is remembered on the drive')
  let tries = 0
  for (let n = 0; n < 3; n++) {
    const before = boots
    await f.load({ ...auto, quant: 'Q4_K_M' })
    tries = boots - before
    f.stop()
  }
  check(tries === 1 && last.ctx <= f.refuse && last.ctx > 32768 * 0.9, 'After a few starts the right size works at the first try')
  f.stop()

  const bare = new Engine(() => {}, () => false)
  const begin = async (c) => {
    bare.proc = null
    await assert.rejects(bare.boot(bare.ver, { model, ctx: 32768, threads: 4, margin: 1024, ...c }), /Engine exited/)
    return started.pop()
  }
  check(/--load-mode none/.test(await begin({ backend: 'cuda', device: 'CUDA0' })), 'A model on the card does not fill normal memory as well')
  check(!/--load-mode/.test(await begin({ backend: 'cpu' })) && !/--load-mode/.test(await begin({ backend: 'cuda', device: 'CUDA0', spread: true })), 'A model that works in normal memory stays mapped')
  const card = { backend: 'cuda', device: 'CUDA0' }
  await begin(card)
  check(!bare.keep.gone, 'Nothing was dropped')
  says = '2.22.927.463 W srv         alloc:  - prompt state size 1126.851 MiB exceeds cache size limit 1024.000 MiB, skipping\n'
  await begin(card)
  check(bare.keep.gone, 'The app hears it when the engine drops a chat that is too large')
  says = ''

  // What the engine kept of a deleted chat goes before the next engine opens the folder. Without a deleted chat it stays.
  { const data = path.join(__dirname, '..', 'data'), kept = path.join(data, 'cache', 'kv', 'prompt-1.bin'), { RemovedChats } = require('../app/remove-chat.cjs')
    const left = async () => { fs.mkdirSync(path.dirname(kept), { recursive: true }); fs.writeFileSync(kept, 'words of the chat'); await begin({ backend: 'cpu' }); return fs.existsSync(kept) }
    check(await left(), 'Saved prompts stay for a faster answer')
    new RemovedChats(path.join(data, 'harness')).add(['session-aaaaaaaa-1'])
    check(!(await left()) && (await left()), 'The saved prompts go once after a chat was deleted') }

  // Summaries start at a sensible point for the size that this device really got.
  const { pressure } = require('../app/session-context.cjs')
  const start = (ctx, reserved = 8192) => {
    const p = pressure('finalcommand', ctx, reserved, 1024)
    return Math.floor(Math.min(ctx * 0.8, ctx - p.reserved - p.headroom))
  }
  check(start(8192) === 6144, 'A small context keeps room for work even when a larger one was planned')
  check([8192, 12288, 14080, 16384, 32768, 65536, 262144].every((n) => start(n) >= n * 0.68), 'Every size uses at least two thirds before it summarises')
  check(start(65536) === 52428, 'A roomy context is unchanged')
  check(pressure('other', 8192, 8192, 1024).reserved === 8192, 'Other providers keep their own rule')
  check(contextFor({ gpu: null, freeRam: 5000, battery: true }) === 12288, 'Work mode always gets the least that it needs')

  fs.writeFileSync(tuning.place(), '{broken')
  tuning.reset()
  check(size(fresh) === full, 'A damaged file is ignored')
  console.log(count + ' tuning checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
}).finally(() => fs.rmSync(state, { recursive: true, force: true }))
