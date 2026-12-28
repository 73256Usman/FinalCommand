'use strict'
// Dynamic KV-cache context budgeting across ANY hardware tier:
// 4 GB VRAM / 8 GB RAM budget laptops -> 10 GB RTX 3080 -> Apple Silicon Metal -> 24-48 GB workstations,
// and ANY GGUF architecture (hybrid Qwen3.5 or arbitrary dense/MoE user models).
const page = 256,
  minFloor = 12288, // Rules and tools take up to 6,800 tokens. With 8,192, reading one short file went round in circles: too long, summarize, read again.
  floor = 24576,
  ceiling = 262144

const align = (n, maxCtx = ceiling, lo = minFloor) =>
  Math.max(lo, Math.min(maxCtx, Math.floor(n / page) * page))

function initial(free, weights, margin, { isHybrid = true, maxCtx = ceiling, kvType = 'q8_0' } = {}) {
  const base = Math.ceil(weights * (isHybrid ? 0.92 : 1.06) + (isHybrid ? 340 : 520))
  const room = free - base - Math.max(512, margin)
  if (!Number.isFinite(room) || room <= 200) {
    // Low-VRAM / partial-offload fallback: the smallest size that still leaves room for a job.
    return Math.min(maxCtx, minFloor)
  }
  const kvMult = kvType === 'q4_0' ? 1.55 : 1.0
  const lo = free >= 8000 ? floor : minFloor
  if (isHybrid) {
    const extra = Math.max(0, room - 750)
    return align((room - 0.16 * extra) * 44 * kvMult, maxCtx, Math.min(lo, maxCtx))
  }
  const tokPerMiB = (weights > 16000 ? 8 : weights > 8000 ? 14 : 24) * kvMult
  return align(room * tokPerMiB, maxCtx, Math.min(lo, maxCtx))
}

function next(state, free, elapsed, samples = {}, onBattery = false) {
  const current = state.ctx
  if (!Number.isFinite(free) || free < 0 || !current) return {}
  const maxCtx = state.capabilities?.ctxTrain > 0 ? Math.min(ceiling, state.capabilities.ctxTrain) : ceiling
  const target = Math.max(512, state.margin || 0)
  const low = free < target - 180
  const high = free > target + 820
  const change = onBattery ? -1 : low ? -1 : high ? 1 : 0
  if (!change) return { direction: 0, samples: 0 }
  const points = change === samples.direction ? samples.samples + 1 : 1
  const record = { direction: change, samples: points }
  const severe = free < 270
  if (!severe && (points < (change > 0 ? 4 : 2) || elapsed < (change > 0 ? 90000 : 30000))) return record
  const lo = current >= floor ? floor : minFloor
  const desired = onBattery ? Math.min(lo, 16384) : align(current + (free - target) * (change > 0 ? 34 : 48), maxCtx, lo)
  const minimum = severe ? 1024 : Math.max(4096, current * 0.12)
  if (Math.abs(desired - current) < minimum || (desired - current) * change <= 0) return record
  return { ...record, capacity: desired }
}

module.exports = { initial, next, align, page, floor, minFloor, ceiling }
