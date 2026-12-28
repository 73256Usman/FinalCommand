'use strict'
// What the app has learned about each pair of device and model: how fast it reads and writes,
// and context sizes that did not start. It travels with the drive, so every computer keeps its own entry.
const fs = require('node:fs'),
  path = require('node:path')
const root = path.resolve(__dirname, '..')
const COMFORT = 60 // Reading a full context again should take about a minute at most.
const SMALLEST = require('./context-budget.cjs').minFloor // Below this, Work mode has no room for a job.
const FORGET = 7 * 86400000
const place = () => path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'devices.json')
let cache, from, ways = {}

function all() {
  const file = place()
  if (cache && from === file) return cache
  from = file
  cache = {}
  ways = {}
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (saved && typeof saved.pairs === 'object' && !Array.isArray(saved.pairs)) cache = saved.pairs || {}
    if (saved?.avoid && typeof saved.avoid === 'object') ways = saved.avoid
  } catch {}
  return cache
}
function save() {
  const file = place()
  try {
    // The most recent 60 pairs are plenty, and keep the file small.
    const rows = Object.entries(all()).sort((a, b) => (b[1].seen || 0) - (a[1].seen || 0)).slice(0, 60)
    cache = Object.fromEntries(rows)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify({ version: 1, pairs: cache, avoid: ways }, null, 1))
    fs.renameSync(file + '.tmp', file)
  } catch {} // A full or read only drive must never stop an answer.
}
// Measured speeds for the stats page, newest first. A file path tells which model it was.
function speeds(named = (file) => file) {
  return Object.entries(all())
    .filter(([, p]) => p.read || p.write)
    .sort((a, b) => (b[1].seen || 0) - (a[1].seen || 0))
    .slice(0, 12)
    .map(([k, p]) => {
      const [cpu, gpu, model] = k.split(' | '), at = String(model).lastIndexOf(' ')
      const card = gpu === 'no gpu' ? '' : gpu.replace(/^(?:cuda|vulkan|gpu) /i, '').replace(/ \d+$/, '')
      return { device: card || cpu.replace(/\((?:R|TM)\)|\bCPU\b|@.*$|\s\d+-Core Processor/gi, '').replace(/\s+/g, ' ').trim(), model: named(model.slice(0, at), Number(model.slice(at + 1))), read: p.read || 0, write: p.write || 0 }
    })
}
function key(h, model) {
  if (!model?.name) return ''
  const g = h?.gpu
  return [h?.cpu || 'cpu', g ? `${g.type || 'gpu'} ${g.name || g.id || ''} ${g.total || ''}`.trim() : 'no gpu', `${model.name} ${model.size}`].join(' | ')
}
const recall = (h, model) => all()[key(h, model)] || {}
function change(h, model, make) {
  const k = key(h, model)
  if (!k) return
  const pairs = all()
  pairs[k] = { ...pairs[k], ...make(pairs[k] || {}), seen: Date.now() }
  save()
}
// Short prompts say nothing about real reading speed, so only longer ones count.
function learn(h, model, { read, write }) {
  const good = (x, least) => x && x.tokens >= least && Number.isFinite(x.speed) && x.speed > 0
  const r = good(read, 1024), w = good(write, 64)
  if (!r && !w) return
  const blend = (old, now) => Math.round((old ? old * 0.7 + now * 0.3 : now) * 10) / 10
  change(h, model, (p) => ({ ...(r && { read: blend(p.read, read.speed) }), ...(w && { write: blend(p.write, write.speed) }) }))
}
const tooBig = (h, model, ctx) => change(h, model, () => ({ failed: { ctx, free: h.gpu?.free || 0, at: Date.now() } }))
function worked(h, model, ctx) {
  change(h, model, (p) => ({ ctx, ...(p.failed && ctx >= p.failed.ctx && { failed: undefined }) }))
}
// The size that this device handles comfortably, never more than fits in memory.
function limit(ctx, known, free) {
  let most = ctx
  if (known.read > 0) most = Math.min(most, Math.max(SMALLEST, Math.floor((known.read * COMFORT) / 256) * 256))
  const f = known.failed
  if (f && Date.now() - f.at < FORGET && free <= f.free + 256 && most > f.ctx * 0.85)
    most = Math.max(4096, Math.floor((f.ctx * 0.75) / 256) * 256)
  return Math.min(ctx, most)
}
const way = (gpu) => `${gpu.type} ${gpu.name}`
function avoid(gpu) {
  all()
  ways[way(gpu)] = Date.now()
  save()
}
function avoided(gpu) {
  all()
  return Date.now() - (ways[way(gpu)] || 0) < 2 * 86400000
}
// A typical step reads 3000 and writes 300 tokens. True when the processor alone does that faster,
// or when the built-in graphics are slow and the processor was never tried.
function slower(h, model) {
  const time = (k) => (k.read > 0 && k.write > 0 ? 3000 / k.read + 300 / k.write : 0)
  const graphics = time(recall(h, model)), processor = time(recall({ ...h, gpu: null }, model))
  if (!graphics) return false
  return processor ? processor < graphics : graphics > 45
}
// Without a graphics card the first size is careful. A processor that proved fast gets more.
function raise(ctx, known, h, model, hybrid) {
  if (!(known.read > 0) || h.battery) return ctx
  const room = h.freeRam - require('./model-weights.cjs').resident(model) - 4000
  const fits = Math.floor((room * (hybrid ? 22 : 12)) / 256) * 256
  return Math.max(ctx, Math.min(32768, Math.floor((known.read * COMFORT) / 256) * 256, fits))
}
// Reads the engine's own measurement lines, which may arrive in pieces.
function meter(report) {
  let rest = ''
  return (chunk) => {
    const lines = (rest + chunk).split('\n')
    rest = lines.pop().slice(-2000)
    for (const line of lines) {
      const m = line.match(/(prompt )?eval time\s*=\s*([\d.]+) ms \/\s*(\d+) tokens/)
      if (!m || +m[2] <= 0) continue
      report({ [m[1] ? 'read' : 'write']: { tokens: +m[3], speed: (+m[3] * 1000) / +m[2] } })
    }
  }
}
module.exports = { speeds, avoid, avoided, slower, recall, learn, tooBig, worked, limit, raise, meter, key, place, COMFORT, SMALLEST, reset: () => (cache = null) }
