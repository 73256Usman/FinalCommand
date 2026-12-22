'use strict'
// Starts the real engine on every device of this PC and measures it: NVIDIA, Vulkan on each card, processor only.
//   runtime/harness/node.exe docs/RealHardware.cjs [cuda | vulkan:<part of the card name> | cpu ...]
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
process.env.FINALCOMMAND_STATE ||= fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-hw-'))
const { Engine } = require('../app/engine.cjs')
const TEXT = 'The harbour of Lindsund has three piers. The oldest one was built in 1874 and carries the red lamp. '.repeat(60)
async function one(name) {
  const [backend, card] = name.split(':')
  const e = new Engine(() => {}, () => false)
  const real = e.cards.bind(e)
  if (card) e.cards = async (type) => (await real(type)).filter((g) => type !== 'vulkan' || g.name.toLowerCase().includes(card.toLowerCase()))
  const at = Date.now()
  try {
    await e.load({ backend, quant: process.env.QUANT || 'Q4_K_M', autoContext: true, ctx: 16384, idle: 0 })
    const start = Date.now() - at
    const ask = (content, n) => e.json('/v1/chat/completions', { messages: [{ role: 'user', content }], max_tokens: n, temperature: 0, stream: false, chat_template_kwargs: { enable_thinking: false } }, AbortSignal.timeout(150000))
    const r = await ask(TEXT + '\nIn which year was the oldest pier built? Answer with the year, then describe the harbour in two sentences.', 60)
    const said = r.choices[0].message.content
    const s = e.state
    return { name, right: /1874/.test(said), start: (start / 1000).toFixed(1) + ' s', backend: s.backend, device: s.device, gpu: s.hardware?.gpu?.name || s.gpu?.name || '', ctx: s.ctx, layers: s.layers ?? s.gpuLayers, reads: Math.round(r.timings?.prompt_per_second), writes: +(r.timings?.predicted_per_second || 0).toFixed(1), notice: s.notice || '' }
  } catch (err) {
    return { name, failed: String(err.message).slice(0, 300) }
  } finally {
    await e.stop()
  }
}
;(async () => {
  const wanted = process.argv.slice(2)
  const e = new Engine(() => {}, () => false)
  const list = wanted.length ? wanted : ['cuda', ...(await e.cards('vulkan')).map((g) => 'vulkan:' + g.name), 'cpu']
  for (const n of list) console.log(JSON.stringify(await one(n)))
  process.exit()
})()
