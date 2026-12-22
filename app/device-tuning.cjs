'use strict'
// What the app has learned about each pair of device and model: how fast it reads and writes,
// and context sizes that did not start. It travels with the drive, so every computer keeps its own entry.
const fs = require('node:fs'),
  path = require('node:path')
const root = path.resolve(__dirname, '..')
const COMFORT = 60 // Reading a full context again should take about a minute at most.
const SMALLEST = 8192 // Below this, Work mode has no room for a job.
const FORGET = 7 * 86400000
const place = () => path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'devices.json')
let cache, from

function all() {
  const file = place()
  if (cache && from === file) return cache
  from = file
  cache = {}
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (saved && typeof saved.pairs === 'object' && !Array.isArray(saved.pairs)) cache = saved.pairs || {}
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
    fs.writeFileSync(file + '.tmp', JSON.stringify({ version: 1, pairs: cache }, null, 1))
    fs.renameSync(file + '.tmp', file)
  } catch {} // A full or read only drive must never stop an answer.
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
// Without a graphics card the first size is careful. A processor that proved fast gets more.
function raise(ctx, known, h, model, hybrid) {
  if (!(known.read > 0) || h.battery) return ctx
  const room = h.freeRam - model.size / 1048576 - 4000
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
module.exports = { recall, learn, tooBig, worked, limit, raise, meter, key, place, COMFORT, SMALLEST, reset: () => (cache = null) }
