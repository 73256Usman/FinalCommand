// Optional development checks. The chat app runs without this script or a separate Node installation.
// Simulates hardware and an inference transport. Does not use the network, GPU or saved conversations.
const assert = require('node:assert/strict'),
  { Engine, plan, contextFor, available, models } = require('../app/engine.cjs')
const { permitted } = require('../app/sources.cjs')
let count = 0
const ok = (x, name) => {
  assert.ok(x, name)
  count++
  console.log('PASS  ' + name)
}
const rejects = async (fn, regex, name) => {
  await assert.rejects(fn, regex)
  ok(true, name)
}
const throws = (fn, regex, name) => {
  assert.throws(fn, regex)
  ok(true, name)
}
async function test() {
  const h = {
    logical: 16,
    totalRam: 32000,
    freeRam: 14500,
    battery: false,
    gpu: { type: 'cuda', id: 'CUDA0', free: 9050 },
  }
  const o = {
    backend: 'auto',
    quant: 'auto',
    threads: 0,
    ctx: 0,
    think: false,
    max: 2048,
    system: 'Base rules',
    idle: 5,
  }
  const choice = (a, b) => plan({ ...h, ...a }, { ...o, ...b })
  ok(available().length === 2, 'Both expected model sizes present')
  ok(choice().quant === 'Q6_K', 'Free desktop GPU')
  ok(choice({ gpu: { ...h.gpu, free: 6800 } }).quant === 'Q4_K_M', 'Busy GPU')
  ok(choice({ freeRam: 4300 }).quant === 'Q4_K_M', 'Low desktop system memory')
  ok(choice({ battery: true }).eco && choice({ battery: true }).ctx === 8192, 'Laptop on battery')
  ok(choice({ battery: true }, { eco: false }).ctx === 8192, 'Battery saving override')
  ok(choice({ logical: 2 }).threads === 1, 'Two logical cores')
  ok(choice({ logical: 4 }, { threads: 24 }).threads === 4, 'Thread count bounded')
  ok(choice({ gpu: null }).backend === 'cpu', 'No GPU detected')
  ok(choice({ gpu: { ...h.gpu, free: 800 } }).backend === 'cpu', 'Nearly full GPU')
  ok(choice({ gpu: { type: 'vulkan', free: 9500, id: 'Vulkan0' } }).backend === 'vulkan', 'Vulkan selection')
  ok(choice({}, { ctx: 16384 }).ctx === 16384, 'Manual context')
  ok(choice({}, { ctx: 99999 }).ctx === 8192, 'Invalid context fallback')
  ok(choice({}, { margin: 1536 }).margin === 1536, 'VRAM reserve')
  throws(() => choice({ freeRam: 900 }), /Low free memory/, 'Memory exhaustion blocked')
  throws(() => plan(h, o, []), /missing/, 'Both files absent')
  const small = models.filter((m) => m.id === 'Q4_K_M')
  ok(plan(h, o, small).quant === 'Q4_K_M', 'One file absent in Auto')
  throws(() => plan(h, { ...o, quant: 'Q6_K' }, small), /missing/, 'Missing manual selection explained')
  for (const url of [
    'file:///sample',
    'http://example.com',
    'https://localhost',
    'https://127.0.0.1',
    'https://user:password@example.com',
    'https://example.org:8443',
    'https://host.local',
    'invalid',
  ])
    throws(() => permitted(url), /HTTPS|https/, 'Reject ' + url.split(':')[0] + ' reference #' + count)
  ok(
    permitted('https://example.org/article#fragment').href === 'https://example.org/article',
    'Page fragments omitted',
  )
  ok(contextFor(h) === 32768, 'Desktop context')
  for (const [extra, ctx] of [
    [{ battery: true }, 16384],
    [{ gpu: null }, 12288],
    [{ gpu: null, battery: true }, 12288],
    [{ gpu: { free: 3200 } }, 12288],
    [{ freeRam: 7400 }, 32768], // The model runs on the graphics card, so system memory does not limit it.
  ])
    ok(contextFor({ ...h, ...extra }) === ctx, 'Memory budget ' + JSON.stringify(extra))
  console.log(count + ' component checks passed.')
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
