'use strict'
// Which settings this PC cannot run safely, each with a short reason. The same rules as a real start,
// so what is grey would have failed, and what is not grey has room.
const { plan, devices } = require('./engine.cjs')
const weights = require('./model-weights.cjs')
const gib = (mib) => (mib / 1024).toFixed(1) + ' GB'

let ways = null
// Asking the drivers takes about half a second, so it happens once when the settings open.
async function look(ask = devices) {
  if (ways && Date.now() - ways.at < 60000) return ways
  const [cuda, vulkan] = await Promise.all([ask('cuda').catch(() => []), ask('vulkan').catch(() => [])])
  return (ways = { at: Date.now(), cuda, vulkan })
}
// While a model is loaded, its own memory is not free. The numbers from just before that start are used, or the present
// ones when other apps were closed since.
const machine = (state, freeRam) => {
  const h = state?.hardware
  return h && ({ ...h, freeRam: state.loaded ? Math.max(h.freeRam, freeRam) : freeRam })
}
function models(h, options, files) {
  const no = {}
  if (!h) return no
  for (const m of files) {
    try {
      plan(h, { ...options, quant: m.id }, files)
    } catch (e) {
      const total = h.totalRam + (h.gpu && !h.gpu.shared ? h.gpu.total : 0)
      no[m.id] =
        /does not know yet/.test(e.message)
          ? 'Needs a newer engine first'
          : /writes no text/.test(e.message)
          ? 'It writes no text, so it cannot answer'
          : weights.resident(m) + 3000 > total
          ? `Too large for this PC (${gib(weights.resident(m))} in memory)`
          : `Needs more free memory (${gib(h.freeRam)} free now). Close some apps`
    }
  }
  return no
}
function settings(h, options, files, found) {
  const no = { backend: {}, margin: {}, threads: {}, quant: models(h, options, files) }
  if (!h) return no
  if (found) {
    if (!found.cuda.length) no.backend.cuda = 'no NVIDIA card found'
    if (!found.vulkan.length) no.backend.vulkan = 'no graphics driver for it'
  }
  try {
    plan({ ...h, gpu: null, gpus: [], totalGpuFree: 0 }, { ...options, backend: 'cpu' }, files)
  } catch {
    no.backend.cpu = 'not enough free memory'
  }
  const card = h.gpu && !h.gpu.shared ? h.gpu : null
  const file = files.find((m) => m.id === options.quant) || files.slice().sort((a, b) => a.size - b.size)[0]
  for (const mib of [512, 768, 1024, 1536, 2048]) {
    if (!card) no.margin[mib] = 'only for a separate graphics card'
    // Up to here the smallest useful context still fits on the card. Beyond it, everything becomes slow.
    else if (file && mib > 512 && (weights.of(file)?.moe ? weights.of(file).always : weights.resident(file)) + mib + 256 > (h.totalGpuFree || card.free)) no.margin[mib] = 'model would not fit'
  }
  for (const n of [2, 4, 6, 8, 12, 16]) if (n > h.logical) no.threads[n] = `this processor has ${h.logical}`
  return no
}
// A choice that is already active is never taken away, and Auto always works.
function refuse(no, now, wanted) {
  for (const [key, label] of [['quant', 'This model'], ['backend', 'This way of computing'], ['margin', 'This reserve'], ['threads', 'This number of threads']]) {
    const value = wanted[key]
    if (value === undefined || value === now[key] || value === 'auto' || value === 0) continue
    const why = no[key]?.[value]
    if (why) return `${label} cannot run safely on this PC: ${why.charAt(0).toLowerCase() + why.slice(1)}.`
  }
  return ''
}
module.exports = { look, machine, models, settings, refuse, reset: () => (ways = null) }
