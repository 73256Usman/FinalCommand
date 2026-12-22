'use strict'
// Lifetime totals for the stats page: tokens, work time, models, tools and finished jobs, per day.
// Only numbers and names of models and tools are kept, never any text from a chat.
const fs = require('node:fs'),
  path = require('node:path')
const root = path.resolve(__dirname, '..')
const place = () => path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'usage.json')
let cache, from, timer
const empty = () => ({ version: 1, since: new Date().toISOString().slice(0, 10), days: {}, tools: {} })

function all() {
  const file = place()
  if (cache && from === file) return cache
  from = file
  cache = empty()
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (saved?.days && typeof saved.days === 'object') cache = { ...cache, ...saved, tools: saved.tools || {} }
  } catch (e) {
    // A damaged file is set aside, not overwritten.
    if (e.code !== 'ENOENT') try { fs.renameSync(file, file + '.damaged') } catch {}
  }
  return cache
}
function flush() {
  clearTimeout(timer)
  timer = null
  if (!cache) return
  try {
    fs.mkdirSync(path.dirname(from), { recursive: true })
    fs.writeFileSync(from + '.tmp', JSON.stringify(cache))
    fs.renameSync(from + '.tmp', from)
  } catch {} // A full or read only drive must never stop an answer.
}
const later = () => {
  if (!timer) (timer = setTimeout(flush, 5000)).unref?.()
}
const local = (at) => new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function today(at = Date.now()) {
  return (all().days[local(at)] ||= { read: 0, write: 0, ms: 0, jobs: 0, failed: 0, workMs: 0, models: {} })
}
// One finished answer of the engine.
function answer(model, { read, write } = {}, at) {
  const r = Number(read?.tokens) || 0, w = Number(write?.tokens) || 0
  if (!r && !w) return
  const ms = Math.round((r && read.speed > 0 ? (r / read.speed) * 1000 : 0) + (w && write.speed > 0 ? (w / write.speed) * 1000 : 0))
  const day = today(at)
  for (const x of [day, (day.models[model || 'Unknown model'] ||= { read: 0, write: 0, ms: 0 })]) {
    x.read += r
    x.write += w
    x.ms += ms
  }
  later()
}
const running = new Map()
// A request of the user, from its start to its end.
function job(kind, id, at = Date.now()) {
  if (kind === 'start') return void running.set(id, at)
  if (!running.has(id)) return
  const day = today(at)
  day.workMs += Math.max(0, at - running.get(id))
  running.delete(id)
  if (kind === 'complete') day.jobs++
  else if (kind === 'error') day.failed++
  later()
}
function tool(name) {
  if (!/^[\w.-]{1,80}$/.test(name || '')) return
  all().tools[name] = (all().tools[name] || 0) + 1
  later()
}
// What the stats page shows.
function summary() {
  const { days, tools, since } = all()
  const total = { read: 0, write: 0, ms: 0, jobs: 0, failed: 0, workMs: 0 }, models = {}
  for (const day of Object.values(days)) {
    for (const k of Object.keys(total)) total[k] += day[k] || 0
    for (const [name, m] of Object.entries(day.models || {})) {
      const x = (models[name] ||= { read: 0, write: 0, ms: 0, days: 0 })
      x.read += m.read; x.write += m.write; x.ms += m.ms; x.days++
    }
  }
  const order = Object.keys(days).sort()
  let streak = 0
  for (let at = Date.now(); days[local(at)] || !streak; at -= 86400000) {
    if (days[local(at)]) streak++
    else if (at < Date.now() - 86400000) break
  }
  const ranked = Object.entries(models).map(([name, m]) => ({ name, ...m })).sort((a, b) => b.ms - a.ms)
  return {
    since, ...total, tokens: total.read + total.write, favorite: ranked[0]?.name || '', models: ranked,
    tools: Object.entries(tools).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 20),
    activeDays: order.length, streak, days: Object.fromEntries(order.slice(-370).map((d) => [d, { tokens: days[d].read + days[d].write, workMs: days[d].workMs, jobs: days[d].jobs }])),
  }
}
module.exports = { answer, job, tool, summary, flush }
