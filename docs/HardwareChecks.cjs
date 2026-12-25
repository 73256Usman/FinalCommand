'use strict'
// NVIDIA, AMD, Intel and no card at all: the right way is chosen, and a failed start always finds another one.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-hardware-'))
process.env.FINALCOMMAND_STATE = state
// The result may not depend on what else runs on this PC right now.
os.freemem = () => 24 * 1024 ** 3
os.totalmem = () => 32 * 1024 ** 3
const tuning = require('../app/device-tuning.cjs')
const { chooseVulkan, plan, Engine, models } = require('../app/engine.cjs')
let count = 0
const check = (ok, text) => (assert.ok(ok, text), count++)
const model = models.find((m) => m.id === 'Q4_K_M')
const card = (name, uma, free = 11000, total = 12288) => ({ type: 'vulkan', id: 'Vulkan0', name, uma, free, total })
const auto = { autoContext: true, backend: 'auto', quant: 'auto', ctx: 32768 }

async function run() {
  // The driver's own word wins over the name, in both directions.
  const apart = ['NVIDIA T1200 Laptop GPU', 'NVIDIA GeForce MX450', 'AMD Radeon RX 6600', 'AMD Radeon VII', 'Intel(R) Arc(TM) Graphics', 'Intel(R) Arc(TM) B580 Graphics', 'A card from next year']
  for (const name of apart) check(chooseVulkan([card(name, false)], true, 16000, false)?.shared === undefined, name + ' is a separate card')
  for (const name of apart) check(chooseVulkan([card(name, true)], false, 16000, false)?.shared === true, name + ' shares memory when the driver says so')
  // Older drivers say nothing, then the name decides.
  for (const [name, own] of [['NVIDIA T500', true], ['AMD Radeon RX 7800 XT', true], ['Intel(R) Arc(TM) A770 Graphics', true], ['Radeon RX Vega 10 Graphics', false], ['AMD Radeon(TM) Graphics', false], ['Intel(R) Arc(TM) Graphics', false], ['Intel(R) UHD Graphics 620', false]])
    check(!chooseVulkan([card(name)], false, 16000, false).shared === own, name)
  const both = [card('AMD Radeon(TM) Graphics', true, 15000, 16186), { ...card('AMD Radeon RX 7600', false, 7600, 8192), id: 'Vulkan1' }]
  check(chooseVulkan(both, true, 16000, false).id === 'Vulkan1', 'A separate card beats a larger shared one')
  check(!chooseVulkan([card('Intel(R) UHD Graphics 620', true, 7000, 8000)], true, 16000, false), 'Weak built-in graphics are left alone')
  check(chooseVulkan([card('Intel(R) Arc(TM) 140V GPU', true, 15000, 16000)], true, 16000, false)?.shared, 'Strong Intel built-in graphics are used')
  check(!chooseVulkan([card('Intel(R) Arc(TM) 140V GPU', true, 15000, 16000)], true, 16000, true), 'Not on battery')
  check(!chooseVulkan([card('Microsoft Basic Render Driver', true)], true, 16000, false), 'A drawing program without a card is never chosen')

  // The program prints the details only when they are asked for before the list.
  check(/'-lv', '5', '--list-devices'/.test(fs.readFileSync(path.join(__dirname, '..', 'app', 'engine.cjs'), 'utf8')), 'The driver is asked whether a card shares memory')
  {
    const engine = new Engine(() => {}, () => false)
    clearInterval(engine.timer)
    engine.cards = async (type) => (type === 'vulkan' ? [card('AMD Radeon(TM) Graphics', true, 15000, 16186)] : [])
    engine.pulse = async () => {}
    engine.boot = async () => {}
    const real = engine.scan.bind(engine)
    engine.scan = async (o) => ({ ...(await real(o)), totalRam: 16000, freeRam: o.backend === 'vulkan' ? 6500 : 9000, ...(o.backend === 'vulkan' ? {} : { gpu: undefined, gpus: [], totalGpuFree: 0 }) })
    await engine.load({ ...auto, backend: 'vulkan' })
    check(engine.state.backend === 'cpu' && /too little free memory/.test(engine.state.notice || ''), 'A device picked by hand without room still ends in a working start: ' + engine.state.notice)
  }

  // Every kind of machine gets a plan that fits.
  const pc = { cpu: 'Test CPU', battery: false, totalRam: 32000, freeRam: 20000, logical: 16 }
  for (const [vendor, name] of [['cuda', 'NVIDIA GeForce RTX 3080'], ['vulkan', 'AMD Radeon RX 7800 XT'], ['vulkan', 'Intel(R) Arc(TM) B580 Graphics']]) {
    const p = plan({ ...pc, gpu: { ...card(name, false), type: vendor } }, auto)
    check(p.backend === vendor && p.device && p.ctx > 32768, name + ' gets its full size')
    check(p.model.size / 1048576 + p.margin < 11000, name + ' keeps a reserve')
  }
  check(plan({ ...pc, gpu: null }, auto).backend === 'cpu', 'No card still works')
  for (let free = 7000; free <= 11000; free += 100) {
    const p = plan({ ...pc, gpu: { ...card('NVIDIA GeForce RTX 3080', false, free), type: 'cuda' } }, auto)
    check(p.quant === 'Q4_K_M' || p.ctx >= 32768, `${free} MB free: the larger model only with enough room (${p.quant}, ${p.ctx})`)
  }

  // A model that lies on the card needs little normal memory. A browser that is open is no reason for a much weaker one.
  const two = [{ id: 'eight', name: 'Eight-8B.gguf', size: 4700 * 2 ** 20, sha256: '8'.repeat(64) }, { id: 'one', name: 'One-1B.gguf', size: 700 * 2 ** 20, sha256: '1'.repeat(64) }]
  for (const [free, freeRam] of [[11000, 6300], [11000, 6100], [11000, 3000], [23000, 5000]]) {
    const p = plan({ ...pc, freeRam, gpu: card('AMD Radeon RX 7800 XT', false, free, free + 1000) }, auto, two)
    check(p.quant === 'eight' && !/system memory/.test(p.reason), `${free} MiB on the card and ${freeRam} MiB of memory take the 8B model: ${p.quant}, ${p.reason}`)
  }
  check(plan({ ...pc, freeRam: 6100, gpu: null }, auto, two).quant === 'one' && plan({ ...pc, freeRam: 6100, gpu: card('AMD Radeon RX 6400', false, 4000, 4096) }, auto, two).quant === 'one', 'Weak PCs keep the small one')

  // Built-in graphics against the processor: measured speed decides.
  const shared = { ...pc, gpu: { ...card('AMD Radeon(TM) Graphics', true, 15000, 16186), shared: true } }
  check(!tuning.slower(shared, model), 'Nothing measured, nothing changed')
  tuning.learn(shared, model, { read: { tokens: 4000, speed: 40 }, write: { tokens: 300, speed: 4 } })
  check(tuning.slower(shared, model), 'Very slow graphics let the processor try')
  tuning.learn({ ...shared, gpu: null }, model, { read: { tokens: 4000, speed: 20 }, write: { tokens: 300, speed: 3 } })
  check(!tuning.slower(shared, model), 'The faster of the two is kept')

  // A start that fails moves on: NVIDIA way, Vulkan way, then the processor.
  const nvidia = { type: 'cuda', id: 'CUDA0', name: 'NVIDIA GeForce RTX 3080', total: 10240, free: 9000 }
  const attempt = async (broken, words, options = {}) => {
    const engine = new Engine(() => {}, () => false)
    clearInterval(engine.timer)
    const tried = []
    engine.scan = async () => ({ ...pc, gpu: tuning.avoided(nvidia) ? undefined : nvidia, gpus: [nvidia], totalGpuFree: 9000, backend: 'auto', notice: '' })
    engine.pulse = async () => {}
    engine.cards = async () => [{ ...card('NVIDIA GeForce RTX 3080', false, 8800, 10267) }]
    engine.boot = async (v, c) => {
      tried.push(c.backend)
      if (broken.includes(c.backend)) throw Error(words)
    }
    await engine.load({ ...auto, ...options }).catch((e) => tried.push('error ' + e.message))
    return { tried: [...new Set(tried)], engine }
  }
  // These three do not touch each other, so they run together.
  const memory = 'Engine exited (1). out of memory'
  const [second, last, none] = await Promise.all([attempt(['cuda'], memory), attempt(['cuda', 'vulkan'], memory), attempt(['cuda', 'vulkan', 'cpu'], memory)])
  {
    check(second.tried.join() === 'cuda,vulkan' && second.engine.state.backend === 'vulkan', 'A failed NVIDIA start uses Vulkan: ' + second.tried)
    check(second.engine.state.hardware.gpu.type === 'vulkan', 'The device shown is the one in use')
    check(!tuning.avoided(nvidia), 'Too little memory is no reason to avoid a card')
    const driver = await attempt(['cuda'], 'Engine exited (1). cudart64.dll not found')
    check(driver.engine.state.backend === 'vulkan' && tuning.avoided(nvidia), 'A broken driver is remembered for a while')
    tuning.reset()
    check(tuning.avoided(nvidia), 'Also after a restart')
    fs.rmSync(tuning.place(), { force: true })
    tuning.reset()
  }
  check(last.tried.at(-1) === 'cpu' && last.engine.state.backend === 'cpu', 'The processor is the last way: ' + last.tried)
  check(/^error /.test(none.tried.at(-1)), 'When nothing works, the reason is shown')

  // A choice for a card that is not in this PC never stops the app. The drive moves between computers.
  const engine = new Engine(() => {}, () => false)
  clearInterval(engine.timer)
  const h = await engine.scan({ backend: 'metal' })
  check(h.backend === 'auto' && h.notice, 'A way that this PC does not have falls back to Auto and says so')

  // Grey settings follow the same rules as a real start.
  const limits = require('../app/device-limits.cjs')
  const files = models.filter((m) => m.size)
  const huge = { id: 'huge', name: 'huge.gguf', size: 70 * 2 ** 30 }
  const strong = { ...pc, gpu: nvidia, gpus: [nvidia], totalGpuFree: 9000 }
  const free = limits.settings(strong, auto, files, { cuda: [nvidia], vulkan: [nvidia] })
  check(!Object.keys(free.quant).length && !Object.keys(free.backend).length && !free.margin[512], 'A strong PC has nothing greyed out that it can run')
  check(/Too large/.test(limits.settings(strong, auto, [...files, huge]).quant.huge), 'A model that can never fit is greyed out')
  const weak = { ...pc, totalRam: 8000, freeRam: 3000, logical: 4, gpu: null, gpus: [], totalGpuFree: 0 }
  const small = limits.settings(weak, auto, files, { cuda: [], vulkan: [] })
  check(small.backend.cuda && small.backend.vulkan && small.margin[1024] && small.threads[16] && !small.threads[4], 'A weak PC without a card greys out what it lacks')
  for (const m of files) {
    let starts = true
    try { plan(weak, { ...auto, quant: m.id }) } catch { starts = false }
    check(starts === !small.quant[m.id], m.id + ' is grey exactly when it would not start')
  }
  // Other apps were closed since the model was loaded.
  check(limits.machine({ loaded: true, hardware: { ...strong, freeRam: 3000 } }, 20000).freeRam === 20000 && limits.machine({ loaded: true, hardware: { ...strong, freeRam: 9000 } }, 3000).freeRam === 9000 && limits.machine({ hardware: strong }, 3000).freeRam === 3000, 'The grey list uses the free memory of now, and never counts the loaded model against itself')
  check(/cannot run safely/.test(limits.refuse(small, { quant: 'auto', threads: 0 }, { threads: 16 })), 'A grey choice is also refused when it comes another way')
  check(!limits.refuse(small, { threads: 16 }, { threads: 16 }) && !limits.refuse(small, { backend: 'cuda' }, { backend: 'auto' }), 'The active choice and Auto always work')
  console.log(count + ' hardware checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
}).finally(() => fs.rmSync(state, { recursive: true, force: true }))
