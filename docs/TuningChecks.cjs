'use strict'
// Context size: grows and shrinks with the device, remembers each device and model, respects real speed.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-tuning-'))
process.env.FINALCOMMAND_STATE = state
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
  check(size({ ...desk, cpu: 'Slow' }) === 8192, 'Slow devices still keep room for a job')
  tuning.learn({ ...desk, cpu: 'Fast' }, model, { read: { tokens: 9000, speed: 3600 } })
  check(size({ ...desk, cpu: 'Fast' }) === full, 'Speed never gives more than memory allows')
  check(size({ ...desk, cpu: 'New' }) === full, 'Another device is not affected')
  tuning.reset()
  check(size(desk) === 17920, 'The measurement survives a restart')

  // Processor only
  const cpu = { ...desk, cpu: 'Workstation', gpu: null, freeRam: 40000 }
  check(size(cpu) === 8192, 'An unmeasured processor starts careful')
  tuning.learn(cpu, model, { read: { tokens: 4000, speed: 400 } })
  check(size(cpu) === 23808, 'A fast processor gets more')
  check(size({ ...cpu, battery: true }) <= 8192, 'Battery stays careful')
  check(size({ ...cpu, freeRam: 10500 }) <= 24000 && size({ ...cpu, freeRam: 10500 }) >= 8192, 'Little free memory limits it')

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
  check(contextFor({ ...fresh, gpu: { ...fresh.gpu, free: 6000 } }, model, 512, true) === 8192, 'Little graphics memory stays careful with pictures')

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
  check(contextFor({ gpu: null, freeRam: 5000, battery: true }) === 8192, 'Work mode always gets the least that it needs')

  fs.writeFileSync(tuning.place(), '{broken')
  tuning.reset()
  check(size(fresh) === full, 'A damaged file is ignored')
  console.log(count + ' tuning checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
}).finally(() => fs.rmSync(state, { recursive: true, force: true }))
