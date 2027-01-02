const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  crypto = require('crypto')
const budget = require('./context-budget.cjs')
const plat = require('./platform-env.cjs')
const devicesKnown = require('./device-tuning.cjs')
const weights = require('./model-weights.cjs')
const { spawn, execFile } = require('child_process')
const { setTimeout: wait } = require('timers/promises')
const root = path.resolve(__dirname, '..'),
  at = (...p) => path.join(root, ...p)
const { active: library, profile, capabilities } = require('./model-library.cjs'),
  { logEngine, logEvent } = require('./logger.cjs'),
  models = library.models,
  MiB = 1048576
const EYES = 1200 // MiB on the card for the part that reads pictures, measured with room to work
const NO_ROOM = 'Image processing needs more free system memory. Close an unused app and retry.'
const ram = () => Math.floor(os.freemem() / MiB)
function cleanEnv() {
  let env = { ...process.env }
  for (const k of Object.keys(env))
    if (/^(LLAMA_|GGML_|HF_|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NODE_USE_ENV_PROXY)/i.test(k)) delete env[k]
  return {
    ...env,
    NO_PROXY: '127.0.0.1',
    LLAMA_CACHE: at('data', 'cache'),
    HF_HOME: at('data', 'cache'),
    CUDA_CACHE_PATH: at('data', 'cuda'),
  }
}
const exe = (type) => plat.llamaServerBin(root, type)
async function nvidiaInfo() {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return []
  const smi = path.join(process.env.SystemRoot, 'System32', 'nvidia-smi.exe')
  if (!fs.existsSync(smi)) return []
  return new Promise((resolve) =>
    execFile(
      smi,
      ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 3000, env: cleanEnv() },
      (e, out) => {
        if (e) return resolve([])
        resolve(
          String(out)
            .trim()
            .split(/\r?\n/)
            .map((s) => s.split(/,\s*/))
            .filter((p) => p.length === 3 && Number.isFinite(+p[2])),
        )
      },
    ),
  )
}
// What Windows counts for all programs together, for cards of every brand.
async function realMemory() {
  if (process.platform !== 'win32') return []
  return new Promise((resolve) =>
    execFile(plat.pythonBin(root), ['-I', '-S', at('app', 'gpu_memory.py')], { windowsHide: true, timeout: 4000, env: cleanEnv() }, (e, out) => {
      try {
        resolve(JSON.parse(out))
      } catch {
        resolve([])
      }
    }),
  )
}
async function devices(type) {
  const result = await new Promise((done) =>
    execFile(
      exe(type),
      // The list ends the program, so the detail level has to come first.
      type === 'vulkan' ? ['-lv', '5', '--list-devices'] : ['--list-devices'],
      { cwd: path.dirname(exe(type)), windowsHide: true, env: cleanEnv(), timeout: 9000 },
      (err, out, msg) => done(err ? '' : out + '\n' + msg),
    ),
  )
  const gpus = [...result.matchAll(/(CUDA\d+|Vulkan\d+): (.+?) \((\d+) MiB, (\d+) MiB free\)/g)].map(
    ([, id, name, total, free]) => ({ type, id, name, total: +total, free: +free }),
  )
  if (type === 'vulkan' && gpus.length) {
    for (const [, n, uma] of result.matchAll(/ggml_vulkan: (\d+) = [^\n]*?\| uma: ([01])/g)) {
      const g = gpus.find((x) => x.id === 'Vulkan' + n)
      if (g) g.uma = uma === '1'
    }
    const real = await realMemory()
    for (const g of gpus) {
      const rows = real.filter((r) => r.name === g.name && Number.isFinite(r.used))
      // Two equal cards cannot be told apart, so the fuller one counts for both.
      if (g.uma === false && rows.length) g.free = Math.min(g.free, Math.max(0, g.total - Math.max(...rows.map((r) => r.used))))
    }
  }
  if (type === 'cuda' && gpus.length) {
    const matches = await nvidiaInfo()
    for (const g of gpus) {
      const rows = matches.filter(([name, mb]) => g.name === name && Math.abs(g.total - Number(mb)) < 32)
      if (rows.length === 1) {
        g.free = Math.min(g.free, Number(rows[0][2]))
        g.source = 'NVIDIA'
      }
    }
  }
  return gpus.sort((a, b) => b.free - a.free)
}
// Built-in graphics that beat a processor. A plain "AMD Radeon(TM) Graphics" wrote 1.6 tokens a second here, its processor 10.5.
const FAST = /Radeon.*\b[6-9]\d{2}M\b|Arc|Iris.*Xe/i
function chooseVulkan(list, auto, free, battery) {
  // Vulkan heaps on integrated devices can represent the same physical RAM as Windows.
  // Dedicated models are preferred even when the shared heap looks larger.
  // The driver says which one a card is. Names are only used when it does not.
  const byName = /GeForce|Quadro|RTX |NVIDIA|Radeon(?:\s*\(TM\))?\s+(?:RX|Pro)\b(?!.*Graphics)|Intel.*Arc.*[AB]\d{2,3}\b/i
  const own = (g) => (typeof g.uma === 'boolean' ? !g.uma : byName.test(g.name))
  const byFree = (a, b) => b.free - a.free
  const dedicated = list.filter((g) => own(g) && (!auto || g.free >= 1800)).sort(byFree)
  if (dedicated.length) return dedicated[0]
  const integrated = list
    .filter((g) => !own(g) && (g.uma || /Radeon|Intel.*(Graphics|Iris|UHD|Arc)/i.test(g.name)) && !/llvmpipe|swiftshader|Basic Render/i.test(g.name))
    .sort(byFree)
  const candidate = integrated[0]
  if (
    candidate &&
    (!auto || (!battery && free >= 12500 && candidate.free >= 5200 && FAST.test(candidate.name)))
  ) {
    return { ...candidate, shared: true, free: Math.min(candidate.free, Math.max(0, free - 4500)) }
  }
  if (!auto) return list[0]
}
function available() {
  return models.filter(library.present)
}
const valid = (x, arr, d) => (arr.includes(x) ? x : d)
const START = 65536 // words of a chat that have room from the start on, on a card of a normal size
const ALONG = 60000 // with the part for pictures a little less will do: a model of 9B on a card of 10 GB has that much
const ROOMY = 98304 // and where the model leaves much of the card free, so that a long job needs no new start in its middle (issue 365)
// Such a start leaves at least 1.5 GB for everything else, or 1.2 GB with the part for pictures. Measured on a card of 10 GB: 65,536 words with a model of 9B took
// 7.1 GB, and 73,728 with one of 4B and pictures 6.7. So a chat alone needs these MiB more to spare, and a MiB holds about 37 words. EYES already holds the room to
// work that contextFor() adds once more.
// The natural voice needs 1.4 GB whenever somebody talks. Where it is chosen, that much stays free beside the pictures too.
const SPARE = { chat: 800, eyes: -384, voice: 0 }
const CALM = 8000 // MiB of normal memory that are free before the part for pictures waits there. It takes about 1 GB of them.
const enough = (needs) => Math.max(START, budget.align(Math.min((needs || 0) * 3.5, Math.max((needs || 0) * 2, 131072))))
// A chat that is this long needs more room. The harness sums a chat up at 80 percent, or where 16,384 words for the answer and 1,024 more are left (pressure() in
// session-context.cjs). That has to come later, also when the next step brings a long result or writes a long file.
const STEP = 9000
const filled = (ctx) => Math.max(ctx * 0.5, Math.min(ctx * 0.8, ctx - Math.min(16384, ctx / 4) - 1024) - STEP)
// Files that only make search lists often have the type of a chat model, so their name decides.
const answers = (m) => !weights.unfit(weights.of(m)?.arch) && !/embedding|rerank/i.test(m.name)
function plan(h, o, files = available()) {
  const t = h.totalRam,
    free = h.freeRam,
    eco = h.battery && o.eco !== false
  let gpu = h.gpu,
    space = gpu?.free || 0
  if (space < 1800 && o.backend === 'auto') gpu = null
  if (!gpu) space = 0
  let ctx = valid(
    o.ctx,
    [4096, 8192, 16384, 24576, 32768, 49152, 65536, 98304, 131072, 196608, 262144],
    8192,
  )
  const totalGpuFree = h.totalGpuFree || space
  const multiGpu = Array.isArray(h.gpus) && h.gpus.filter((g) => !g.shared && !g.unified && g.free >= 2000).length > 1
  const margin = valid(
    o.margin,
    [512, 768, 1024, 1536, 2048],
    space > 15000 ? 1536 : space > 9800 ? 1024 : space < 6500 ? 512 : 768,
  )
  const wanted = o.quant && o.quant !== 'auto' && files.find((m) => m.id === o.quant)
  const unfit = wanted && weights.unfit(weights.of(wanted)?.arch)
  if (unfit) throw Error(unfit)
  if (!wanted) files = files.filter(answers)
  const allOrdered = files.slice().sort((a, b) => a.size - b.size)
  const approved = files.filter((m) => profile(m))
  const ordered = (approved.length ? approved : files).slice().sort((a, b) => a.size - b.size)
  const manual = !!o.quant && o.quant !== 'auto'
  const effectiveSpace = multiGpu ? totalGpuFree : space
  const allFits = allOrdered.filter((m) => weights.resident(m) + margin + Math.ceil(ctx / 32) <= effectiveSpace)
  // The larger file is a little more precise. That is not worth a chat that has to be shortened early.
  const roomy = () => !o.autoContext || !ordered.length || contextFor(multiGpu ? { ...h, gpu: { ...gpu, free: totalGpuFree } } : h, ordered.at(-1), margin, o.vision) >= 32768
  // A model that lies on the card needs little normal memory.
  const calm = !!gpu && !gpu.shared && free >= 2600 && !eco
  const high = calm && free >= 6200 && effectiveSpace >= 7450 + margin + Math.ceil(ctx / 32) && roomy()
  // Auto model selection across ALL hardware tiers:
  // - High-VRAM (>=14 GB): pick largest fitting GGUF (supports user-dropped 14B/32B/70B models).
  // - Tight/low-RAM or low-VRAM (<6.5 GB): pick smallest fitting GGUF (e.g. 1.5B/3B/4B/Q4) so weak laptops run smoothly.
  // - Mid-range (8-12 GB): prefer verified profile that fits cleanly.
  const model = manual
    ? files.find((m) => m.id === o.quant)
    : calm && effectiveSpace >= 14000 && allFits.length
      ? allFits.at(-1)
      : (!gpu && free < 7500) || (gpu && effectiveSpace < 6500)
        ? allOrdered[0]
        : approved.length
          ? high
            ? ordered.at(-1)
            : ordered[0]
          : calm && allFits.length
            ? allFits.at(-1)
            : ordered[0]
  if (!model && manual) throw Error('The model file is missing or damaged. Choose Auto or add the file again.')
  if (!model)
    throw Error(
      library.error ||
        'Model files are missing or incomplete. Open Local model settings, then Manage models.',
    )
  const caps = capabilities(model)
  const knownModel = !!profile(model) || !!(caps && caps.arch && caps.ctxTrain >= 8192)
  const size = weights.resident(model),
    inside = weights.of(model)
  const useMultiGpu = multiGpu && gpu && !gpu.shared && !gpu.unified && size + margin + 1024 > space && (inside?.moe || size + margin <= totalGpuFree)
  const cardFree = useMultiGpu ? totalGpuFree : space
  // A mixture of experts may be far larger than the card. Its experts then wait in normal memory.
  const experts = weights.layout(inside, { free: cardFree, margin, most: Math.min(budget.ceiling, caps?.ctxTrain || budget.ceiling), shared: !!(gpu?.shared || gpu?.unified), freeRam: free, cuda: gpu?.type === 'cuda' })
  const spread = !!experts?.split && !!experts.card
  const about = { eco, spread, size, read: devicesKnown.recall(gpu ? h : { ...h, gpu: null }, model).read }
  const tuning = spread
    ? { ...plat.tuneForHardware({ ...h, freeRam: Math.max(0, free - experts.ram) }, 0, cardFree, root, about), allowSpec: false }
    : plat.tuneForHardware(h, size, cardFree, root, about)
  if (!knownModel) ctx = Math.min(ctx, 8192)
  else if (o.autoContext)
  {
    ctx = experts?.ctx && !eco ? experts.ctx : contextFor(useMultiGpu ? { ...h, gpu: { ...gpu, free: totalGpuFree } } : h, model, margin, o.vision, tuning.kvType)
    const known = devicesKnown.recall(h, model)
    if (!gpu || gpu.shared) ctx = devicesKnown.raise(ctx, known, h, model, !!profile(model) || !!caps?.isQwen35)
    ctx = devicesKnown.limit(ctx, known, effectiveSpace)
  }
  // On the card a picture is read in half a second, on the processor in fifteen. It costs room for the chat there,
  // so it is used while enough is left for this chat.
  let eyes = o.vision ? 'cpu' : undefined, along = false
  const beside = (more) => devicesKnown.limit(contextFor(h, model, margin + EYES + more, true, tuning.kvType), devicesKnown.recall(h, model), effectiveSpace)
  const alone = !!gpu && !gpu.shared && !gpu.unified && !useMultiGpu && !spread, spare = o.talks ? SPARE.voice : SPARE.eyes
  const near = alone && !eco && o.eyes !== 'cpu' ? beside(0) : 0
  if (o.vision && near) {
    const most = beside(spare)
    if (o.autoContext ? near >= 32768 && near * 0.7 > (o.needs || 0) : near >= ctx) {
      eyes = 'card'
      if (o.autoContext) ctx = Math.min(ctx, most >= START ? most : near)
    }
  }
  // A model that can read pictures has that part from the start on, where a long chat and other programs still have room beside it. Any job may want to
  // look at a page or a chart in its middle, and to load the part then takes a new start of the engine (issue 289).
  if (!o.vision && o.autoContext && o.able?.(model) && !eco && alone && free >= 5000) {
    // A longer chat that makes a new start anyway takes the part along as well, so that a picture needs no second one.
    const least = Math.max(ALONG, (o.needs || 0) * 1.6, o.grow && !o.grow.eyes ? o.grow.prior * 1.25 : 0), room = near && !o.resize ? beside(spare) : 0
    if (room >= least) {
      along = true
      eyes = 'card'
      ctx = Math.min(ctx, room)
    } else if (free >= CALM && h.logical >= 8) {
      // The card has no room for it, as with a model of 9B on a card of 10 GB and a browser. It waits in normal memory then, and the processor reads the
      // picture: about 15 seconds. The new start took 15 to 30, in the middle of the job, and there the processor read the picture too.
      along = true
      eyes = 'cpu'
    }
  }
  // Room for a chat that is far from needing it takes the last graphics memory away from everything else. Windows then
  // moves parts of the model out of it, and every answer becomes slow. The room grows with the chat instead.
  if (o.autoContext && gpu && !gpu.shared && !gpu.unified && !spread && cardFree < 15000)
    ctx = Math.min(ctx, Math.max(enough(o.needs), Math.min(ROOMY, eyes === 'card' ? ctx : budget.align(ctx - SPARE.chat * 37))))
  if (caps?.ctxTrain > 0) ctx = Math.min(ctx, caps.ctxTrain)
  const cap = Math.max(1, Math.min(16, Math.floor(h.logical / 2)))
  const threads =
    Number.isInteger(o.threads) && o.threads > 0
      ? Math.min(o.threads, h.logical, 32)
      : Math.max(1, Math.min(eco ? 4 : 16, eyes === 'cpu' && gpu && !gpu.shared ? cap : Math.floor(cap * 0.85) || 1))
  const reason =
    o.quant !== 'auto'
      ? 'Manual choice'
      : eco
        ? 'Battery saver'
        : useMultiGpu
          ? 'Multi-GPU auto-split'
          : gpu?.unified
            ? 'Apple Silicon unified memory'
            : high || (calm && model === allFits.at(-1) && model !== ordered[0])
              ? files.length > 1
                ? 'Room for higher precision'
                : 'Device memory available'
              : free < 6200
                ? 'Conserving system memory'
                : gpu
                  ? 'Conserving GPU memory'
                  : 'Conserving system memory'
  // Proportional memory check: never reject a 6-8 GB laptop running a small 1.5B-4B GGUF,
  // and use accurate KV density for hybrid (Qwen3.5) vs standard dense models on unified Metal memory.
  const isHybridModel = !!profile(model) || !!caps?.isQwen35
  const kvDiv = isHybridModel
    ? (tuning.kvType === 'q4_0' ? 68 : 44)
    : (tuning.kvType === 'q4_0' ? 36 : 24)
  const kvRam = (n) => (!gpu || gpu.shared || gpu.unified ? n / kvDiv : 0)
  const modelRamNeed = gpu?.unified
    ? Math.max(0, size - 250)
    : spread
      ? experts.ram
      : Math.max(0, size - 450 - Math.max(0, effectiveSpace - margin))
  const required = (n) => modelRamNeed + kvRam(n) + (free < 5000 ? 400 : 650)
  const minTotalRam = Math.max(3200, Math.floor(size + 1200))
  const lacks = (n) =>
    (gpu?.shared && free < size + 2600 + n / kvDiv) ||
    (!gpu && t < minTotalRam) ||
    free < 1200 ||
    (!gpu?.unified && required(n) > free + 550) ||
    (gpu?.unified && size + kvRam(n) > effectiveSpace + 768)
  // Where the last 100 MB are missing, a smaller chat is better than no start at all.
  if (o.autoContext && lacks(ctx) && ctx <= budget.minFloor) ctx = Math.min(ctx, 8192)
  if (lacks(ctx))
    throw Error(
      'Low free memory for this model (' +
        Math.round(size) +
        ' MiB). Close unused apps or pick a smaller GGUF (e.g. 3B-4B Q4).',
    )
  return {
    backend: gpu?.type || 'cpu',
    device: useMultiGpu || gpu?.type === 'metal' ? null : gpu?.id,
    multiGpu: useMultiGpu,
    unified: !!gpu?.unified,
    tier: tuning.tier,
    kvType: tuning.kvType,
    allowSpec: tuning.allowSpec,
    diskCacheCapMiB: tuning.diskCacheCapMiB,
    quant: model.id,
    model,
    ctx,
    spread,
    eyes,
    along,
    near: near >= 32768 ? near : 0,
    quick: tuning.quick,
    oneRam: tuning.oneRam,
    expertCache: spread ? experts.cache || 0 : 0,
    margin,
    threads,
    cacheRam: tuning.cacheRam,
    batch: tuning.batch,
    ubatch: tuning.ubatch,
    reason,
    eco,
  }
}
function contextFor(h, model, margin = 768, vision = false, kvType = 'q8_0') {
  if (!h.gpu || h.gpu.free < 1800) return budget.minFloor
  if (h.gpu.shared) return h.freeRam >= 12000 && !h.battery ? 16384 : budget.minFloor
  const caps = model ? capabilities(model) : null
  const isHybrid = !!profile(model) || !!caps?.isQwen35
  // The file itself says how much each token takes. A guess is only for files that do not.
  const inside = model && !profile(model) && !h.battery ? weights.of(model) : null
  if (inside?.tokenBytes && !inside.moe) {
    const room = h.gpu.free - margin - 900 - (inside.window || 0) - (vision ? 384 : 0) - inside.resident
    const most = Math.min(budget.ceiling, caps?.ctxTrain || 32768)
    // The rule measured with the two verified models knows this family better. It belongs to 17408 bytes a token, and
    // the part of the weights that stays off the card does not grow with the file.
    const family = isHybrid && inside.fixed
      ? budget.initial(h.gpu.free, inside.resident, margin + (vision ? 384 : 0) + Math.max(0, inside.resident * 0.08 - 433), { isHybrid, maxCtx: most, kvType }) * Math.min(1, 17408 / inside.tokenBytes)
      : 0
    if (room > 0 || family) return Math.max(Math.min(budget.minFloor, most), Math.min(most, Math.floor(Math.max(family, (room * MiB) / (inside.tokenBytes * 1.15)) / 256) * 256))
  }
  const fullBudget = isHybrid || !!(caps && caps.arch && caps.ctxTrain >= 8192)
  const maxCtx = caps?.ctxTrain > 0 ? Math.min(budget.ceiling, caps.ctxTrain) : budget.ceiling
  if (h.battery) return Math.min(maxCtx, h.gpu.free >= 8000 ? 16384 : budget.minFloor)
  if (!fullBudget) return Math.min(maxCtx, h.gpu.free >= 8000 ? 32768 : budget.minFloor)
  // The image reader runs on the processor. Only its larger work buffers need graphics memory.
  if (vision) margin += 384
  const raw = budget.initial(h.gpu.free, model ? model.size / MiB : 6000, margin, { isHybrid, maxCtx, kvType })
  return Math.min(raw, maxCtx)
}
const freePort = () => require('./ports.cjs').free('127.0.0.1')
class Engine {
  constructor(send, onBattery) {
    this.send = send
    this.onBattery = onBattery
    this.ver = 0
    this.retiring = new Set()
    this.state = { phase: 'Unloaded' }
    this.keep = new (require('./chat-keep.cjs').Keep)(this)
    this.last = Date.now()
    this.lastPulse = 0
    this.idle = 10
    this.timer = setInterval(() => {
      if (this.proc && this.state.loaded && Date.now() - this.lastPulse >= 30000) {
        this.lastPulse = Date.now()
        void this.pulse().catch(() => {})
      }
      if (
        !this.busy &&
        this.proc &&
        this.state.phase === 'Ready' &&
        this.idle &&
        Date.now() - this.last > this.idle * 60000
      )
        void this.rest()
    }, 5000)
    this.timer.unref()
  }
  status(phase, extra = {}) {
    this.state = { ...this.state, phase, ...extra }
    if (this.state.loaded && this.state.ctx) this.lastCtx = this.state.ctx
    this.send('state', this.state)
  }

  async sampleMemory() {
    const gpu = this.state.hardware?.gpu
    if (gpu?.type === 'vulkan' && !gpu.shared) {
      const same = (await realMemory()).filter((g) => g.name === gpu.name && Number.isFinite(g.used))
      return same.length === 1 ? Math.max(0, gpu.total - same[0].used) : undefined
    }
    if (!gpu || gpu.type !== 'cuda') return
    const rows = (await nvidiaInfo()).filter(
      ([name, total]) => name === gpu.name && Math.abs(gpu.total - Number(total)) < 32,
    )
    if (rows.length === 1) return Number(rows[0][2])
  }
  async pulse() {
    if (
      this.polling ||
      !this.state.loaded ||
      !this.proc ||
      !['cuda', 'vulkan'].includes(this.state.backend) ||
      this.state.hardware?.gpu?.shared ||
      !this.adaptive ||
      this.state.phase !== 'Ready' ||
      this.guest?.held() // The voice leaves the card by itself, so its memory is no reason for a shorter chat.
    )
      return
    const version = this.ver
    this.polling = true
    try {
      const free = await this.sampleMemory()
      if (version !== this.ver || !this.state.loaded || !Number.isFinite(free) || this.guest?.held()) return
      const pending = this.busy
        ? this.trend
        : budget.next(
            this.state,
            free,
            Date.now() - this.readyAt,
            this.trend,
            this.onBattery(), // Little normal memory is no reason for a shorter chat on the card.
          )
      this.trend = pending
      const resize = pending.capacity || null
      if (this.state.resize !== resize || Math.abs((this.state.liveFree ?? -10000) - free) >= 64)
        this.status(this.state.phase, { liveFree: free, resize })
    } finally {
      this.polling = false
    }
  }
  // A chat that fills much of its context gets more, if memory has become free since the model started.
  async roomToGrow(o) {
    const s = this.state
    if (!this.adaptive || !s.model || !(o.needs > filled(s.ctx)) || this.onBattery()) return 0
    if (Date.now() - (this.grewAt || 0) < 60000) return 0
    if (this.guest?.speaking()) return 0
    this.grewAt = Date.now()
    await this.guest?.leave()
    const free = await this.sampleMemory().catch(() => undefined)
    if (!Number.isFinite(free)) return 0
    // A model of an unknown kind keeps its careful size.
    let most = Math.min(budget.ceiling, s.capabilities?.ctxTrain || (profile(s.model) ? budget.ceiling : s.ctx))
    if (s.hardware?.gpu?.free < 15000) most = Math.min(most, enough(o.needs))
    // This size was too much a short time ago. Going back to it would only start the same circle again.
    const tight = this.tight && Date.now() < this.tight.until ? this.tight.ctx * 0.85 : 0
    if (tight && o.needs < tight * 0.7) most = Math.min(most, tight)
    const perMiB = Math.min(34, s.tokenBytes ? MiB / (s.tokenBytes * 1.15) : 14)
    const spare = free - Math.max(512, s.margin || 0)
    const to = devicesKnown.limit(Math.min(most, budget.align(s.ctx + spare * perMiB, most)), devicesKnown.recall(s.hardware, s.model), free)
    return to >= s.ctx * 1.25 ? to : 0
  }
  cards(type) {
    return devices(type)
  }
  async scan(o) {
    let backend = valid(o.backend, ['cpu', 'cuda', 'vulkan', 'metal'], 'auto'),
      gpu,
      gpus = [],
      notice = ''
    const totalRam = Math.floor(os.totalmem() / MiB)
    const freeRam = ram()
    if (plat.isMac && (backend === 'metal' || backend === 'auto')) {
      const mGpu = plat.appleUnifiedGpu(totalRam, freeRam)
      if (mGpu && fs.existsSync(exe('metal'))) {
        gpu = mGpu
        gpus = [mGpu]
      }
    }
    if (!gpu && !plat.isMac && (backend === 'cuda' || backend === 'auto') && fs.existsSync(exe('cuda'))) {
      gpus = await this.cards('cuda')
      gpu = gpus[0]
      // This way failed a short time ago for a reason other than memory. Do not lose time on it again.
      if (gpu && backend === 'auto' && devicesKnown.avoided(gpu)) (gpu = undefined), (gpus = [])
    }
    if (!gpu && backend === 'cuda') {
      notice = 'No NVIDIA card can be used on this PC, so Auto chose the best way.'
      backend = 'auto'
    }
    if (!gpu && (backend === 'vulkan' || (!gpu && backend === 'auto')) && fs.existsSync(exe('vulkan'))) {
      gpus = await this.cards('vulkan')
      gpu = chooseVulkan(gpus, backend === 'auto', freeRam, this.onBattery())
      if (gpu && backend === 'auto' && devicesKnown.avoided(gpu)) gpu = undefined
    }
    if (!gpu && ['vulkan', 'metal'].includes(backend)) {
      notice = 'No graphics card can be used this way on this PC, so Auto chose the best way.'
      backend = 'auto'
    }
    const discreteGpus = gpus.filter((g) => !g.shared && !g.uma && g.free >= 1800)
    const totalGpuFree = discreteGpus.reduce((sum, g) => sum + g.free, 0) || gpu?.free || 0
    return {
      cpu: os.cpus()[0]?.model.trim(),
      logical: os.availableParallelism(),
      totalRam,
      freeRam,
      battery: this.onBattery(),
      gpu,
      gpus: discreteGpus,
      totalGpuFree,
      backend,
      notice,
    }
  }
  retire() {
    const p = this.proc
    this.proc = null
    if (!p || p.exitCode != null || p.signalCode != null || !p.pid) return
    this.retiring.add(p)
    p.once('exit', () => this.retiring.delete(p))
    p.once('close', () => this.retiring.delete(p))
    p.kill()
  }
  async drain(v) {
    for (let n = 0; this.retiring.size > 0; n++) {
      if (v !== this.ver) throw Error('Stopped')
      if (n >= 150) throw Error('The last model is still closing. Please try again in a moment.')
      await wait(60)
    }
  }
  // The size that the next step has to fit in. While the model rests, that is the size it had, and not the one in the settings:
  // a weak PC would get the long list of tools first and the short one a step later, and read everything twice.
  room(o) { return (this.state.loaded && this.state.ctx) || (o?.autoContext !== false && this.lastCtx) || Number(o?.ctx) || 0 }
  stop(phase = 'Unloaded') {
    this.ver++
    this.op?.abort()
    this.op = null
    this.retire()
    this.key = null
    this.loading = null
    this.status(phase, { error: null, loaded: false, layers: null, quant: null, reason: null, ctx: null })
  }
  // The processor reads pictures here, and the card would have room for it with a shorter chat. That is worth a new start where nobody waits for it yet, because the
  // photo is still in the message box, or where several pictures come at once. It is not worth it for one page that a job looks at in its middle.
  faster(o) {
    const s = this.state
    return !!s.vision && s.eyes === 'cpu' && s.near * 0.7 > (o.needs || 0) && (!!o.early || o.pictures >= 3)
  }
  // Nobody has asked for anything in a while, so the graphics card is free for something else. The chat waits in a file: the next question goes on
  // from there, and the chat is not read from its first word again. Whoever comes back meanwhile finds the engine as it was. The same goes for a
  // chat that was deleted meanwhile: a few seconds later the engine goes to rest without it.
  rest() {
    return (this.resting ||= (async () => {
      const { ver, last } = this, { main } = this.keep, pack = await this.keep.pack(true).catch(() => null)
      if (ver !== this.ver || last !== this.last || this.busy || main !== this.keep.main) return this.keep.discard(pack)
      this.stop('Idle')
      this.slept = pack
    })().finally(() => (this.resting = null)))
  }
  // The chat that waits in a file takes more than 1 GB. On a drive that is nearly full it goes, and the next question reads the chat again.
  lighten() {
    if (!this.slept || this.loading || this.busy) return false
    this.keep.discard(this.slept)
    this.slept = null
    return true
  }
  // A chat was deleted, or the app closes: nothing of it stays on the drive. One whose question was still open went on for a moment when it was closed
  // and woke the engine, so it is on its way back right now. Then the engine starts without it.
  forget(ids) {
    for (const m of [this.keep.main, this.slept?.main, this.moving?.main]) if (m && (!ids || ids.includes(m.session))) m.deleted = true
    if (this.keep.main?.deleted) this.keep.clear()
    if (!ids || this.slept?.main.deleted) { this.slept = null; this.keep.sweep() }
  }
  async load(o) {
    const turn = (this.turn = {})
    this.last = Date.now()
    this.keep.halt()
    if (Number.isInteger(o.idle)) this.idle = o.idle
    if (this.loading) {
      await this.loading
      if (!o.vision || this.state.vision) return
    }
    if (
      this.proc &&
      this.state.loaded &&
      this.state.resize &&
      this.state.resize < this.state.ctx &&
      (this.state.liveFree ?? 9999) < 400 &&
      o.allowResize &&
      !this.loading &&
      // A smaller chat that this one hardly fits in would have to grow again at once.
      Math.max(this.state.resize, budget.align((o.needs || 0) * 2)) < this.state.ctx * 0.85
    ) {
      const target = Math.max(this.state.resize, budget.align((o.needs || 0) * 2))
      this.tight = { ctx: this.state.ctx, until: Date.now() + 1800000 }
      logEvent('engine_resize', { ctx: this.state.ctx, target, free: this.state.liveFree })
      // Only retire and resize a warm worker on genuine VRAM pressure, preserving KV cache otherwise.
      o = { ...o, resize: { model: this.state.quant, target, prior: this.state.ctx } }
      this.stop('Adjusting')
    } else if (this.proc && this.state.loaded && o.allowGrow) {
      const before = this.ver
      let to = await this.roomToGrow(o)
      if (before !== this.ver) return this.load({ ...o, allowGrow: false })
      let alone = turn === this.turn // Another chat may have begun its answer during the wait.
      const wide = this.state.eyes === 'card' && !to && o.needs > Math.max(this.state.ctx * 0.7, filled(this.state.ctx) + 2000)
      const pack = (wide || to) && alone ? await this.keep.pack() : null
      if (before !== this.ver) return this.load({ ...o, allowGrow: false })
      alone &&= turn === this.turn
      // Reading pictures on the card takes room that a long chat needs more. From here on the processor reads them.
      if (wide && alone) {
        o = { ...o, pack, eyes: 'cpu', grow: { model: this.state.quant, prior: 0 } }
        this.stop('Making room for a longer chat')
      } else if (to && alone) {
        // Measured without the part that reads pictures, this size says nothing about a start with it.
        if (o.vision && !this.state.vision) to = 0
        // The same model file stays, so a longer chat never changes its answers' style halfway.
        // The part for pictures that no picture has used yet comes along only where the longer chat leaves room for it.
        const spare = this.state.along && !o.vision
        o = { ...o, pack, vision: o.vision || (this.state.vision && !spare), eyes: (!spare && this.state.eyes) || o.eyes, grow: { model: this.state.quant, prior: this.state.ctx, to, eyes: !!this.state.vision && this.state.eyes === 'card' } }
        this.stop('Making room for a longer chat')
      }
    }
    if (this.proc && this.state.loaded) {
      const faster = o.vision && this.faster(o)
      if (o.vision && this.state.along) this.state.along = false // From now on a picture is in the chat.
      if (!o.vision || (this.state.vision && !(faster && ram() >= 2600))) return
      if (ram() < 2600)
        throw Error(NO_ROOM)
      const before = this.ver, pack = await this.keep.pack()
      if (before !== this.ver) return this.load(o)
      // Nobody waits for an early start. Whoever has asked something meanwhile comes first.
      if (o.early && (this.busy || turn !== this.turn)) return this.keep.leave(pack)
      o = { ...o, pack }
      this.stop('Getting ready for pictures')
    }
    if (this.slept) o = { pack: this.slept, ...o }
    this.slept = null
    this.moving = o.pack
    const v = ++this.ver
    this.loading = this.start(v, o)
      .catch((err) => {
        if (v === this.ver) {
          this.retire()
          this.status('Needs attention', { error: err.message, loaded: false })
        }
        throw err
      })
      .finally(() => {
        if (v !== this.ver) return
        this.loading = this.moving = null
        this.keep.sweep()
      })
    return this.loading
  }
  async start(v, o) {
    await this.guest?.leave()
    if (this.retiring.size) {
      await this.drain(v)
      await wait(480)
    }
    if (v !== this.ver) throw Error('Stopped')
    this.keep.sweep(o.pack?.name)
    this.state = {}
    this.status('Checking this PC')
    let h = await this.scan(o)
    if (v !== this.ver) throw Error('Stopped')
    if (h.notice) o = { ...o, backend: h.backend }
    o = { ...o, talks: !!this.guest?.wants?.(), able: (m) => !this.blind && require('./vision.cjs').exists(m) }
    // The same file stays. Unloading has just made room, and Auto would take that for room for a larger one.
    const same = o.grow?.model || o.resize?.model
    const wish = same ? { ...o, quant: same } : o
    let first
    try {
      first = plan(h, wish)
    } catch (e) {
      // A device picked by hand that cannot hold the model right now. The best other way is better than no start.
      if (!['cuda', 'vulkan', 'cpu'].includes(o.backend)) throw e
      const name = o.backend === 'cpu' ? 'The processor alone' : h.gpu?.name || 'This way of computing'
      o = { ...o, backend: 'auto' }
      h = await this.scan(o)
      if (v !== this.ver) throw Error('Stopped')
      h.notice = name + ' has too little free memory for this model now, so Auto chose the best way.'
      first = plan(h, o.grow ? { ...o, quant: o.grow.model } : o)
    }
    // Graphics inside the processor are not always faster than the processor. The measured speeds decide.
    if (o.backend === 'auto' && h.gpu?.shared && devicesKnown.slower(h, first.model)) {
      try {
        const without = { ...h, gpu: null }
        first = { ...plan(without, wish), reason: 'The processor is faster than its built-in graphics' }
        h = without
      } catch {}
    }
    this.status('Choosing a model', { hardware: h, notice: h.notice || null })
    // Where the part for pictures does not fit after all, the model starts without it.
    const options = [first], bare = () => (first.along ? { ...first, along: false, eyes: undefined } : first)
    if (o.grow) {
      // The earlier size was running a moment ago, so it is always a safe minimum. The larger one was worked out from
      // the memory that is really free. Forgetting it here would start the same size again and again.
      // That was without the part for pictures on the card, where it only comes there now.
      const measured = first.backend !== 'cpu' && (!first.along || first.eyes !== 'card' || o.grow.eyes)
      first.ctx = Math.max(first.ctx, o.grow.prior, (measured && o.grow.to) || 0)
      first.reason = 'More room for a longer chat'
    }
    if (o.resize?.model === first.quant && o.resize.target < o.resize.prior) {
      first.ctx = Math.min(first.ctx, o.resize.target)
      first.reason = 'Other programs need graphics memory'
    }
    if (first.along) options.push(bare())
    const prior = o.grow?.prior < first.ctx ? o.grow.prior : 0
    if (prior) options.push({ ...bare(), ctx: prior, reason: 'Shorter chats fit better' })
    if (o.autoContext && first.device && (prior || first.ctx) > 32768)
      options.push({ ...bare(), ctx: 32768, reason: 'Shorter chats fit better' })
    if (o.backend === 'auto' && first.device) {
      if (o.quant === 'auto') {
        const smaller = available()
          .filter((m) => !!profile(m) === !!profile(first.model) && m.size < first.model.size && answers(m))
          .sort((a, b) => a.size - b.size)[0]
        if (smaller)
          options.push({
            ...bare(),
            quant: smaller.id,
            ctx: Math.min(first.ctx, 32768),
            model: smaller,
            reason: 'A smaller model fits better',
          })
      }
      // The same card through Vulkan is much faster than the processor.
      if (first.backend === 'cuda' && fs.existsSync(exe('vulkan'))) options.push('vulkan')
      options.push(null)
    }
    let fail = '',
      refused = null
    for (let choice of options) {
      if (v !== this.ver) throw Error('Stopped')
      if (choice === 'vulkan') {
        const gpus = (await this.cards('vulkan')).filter((g) => !g.uma)
        const gpu = chooseVulkan(gpus, true, ram(), this.onBattery())
        if (v !== this.ver) throw Error('Stopped')
        if (!gpu) continue
        try {
          const other = { ...h, freeRam: ram(), gpu, gpus, totalGpuFree: gpu.free }
          choice = { ...plan(other, { ...o, able: undefined }), reason: 'The NVIDIA way did not start, so another one is used' }
          this.status('Choosing a model', { hardware: other })
          other.lost = h.gpu
          h = other
        } catch {
          continue
        }
      }
      if (choice === null) {
        try {
          choice = {
            ...plan({ ...h, freeRam: ram(), gpu: null }, o),
            reason: 'The graphics card did not work, so the processor is used',
          }
        } catch (e) {
          throw Error(fail + ' ' + e.message)
        }
      }
      if (!choice.model) continue
      if (o.vision && !require('./vision.cjs').exists(choice.model))
        throw Error('This model cannot see pictures. Please choose another one.')
      choice.vision = !!o.vision || !!choice.along
      if (o.vision && ram() < 2600)
        throw Error('There is too little free memory to read pictures. Closing another app helps.')
      this.status('Loading ' + library.label(choice.quant), {
        ...choice,
        loaded: false,
        error: null,
      })
      try {
        try {
          await this.boot(v, choice)
        } catch (specErr) {
          if (v !== this.ver || (choice.noSpec && choice.noDiskCache && !choice.expertCache && choice.onePlace) || !choice.device) throw specErr
          logEvent('engine_spec_fallback', { model: choice.model.name, error: specErr.message })
          this.retire()
          await this.drain(v)
          await wait(450)
          // With one place every question of the app pushes the chat out of it, so there is memory to put the whole chat aside.
          await this.boot(v, { ...choice, noSpec: true, noDiskCache: true, expertCache: 0, onePlace: true, cacheRam: Math.max(choice.cacheRam, choice.oneRam || 0) })
        }
        if (v !== this.ver) throw Error('Stopped')
        await this.keep.unpack(o.pack)
        if (v !== this.ver) throw Error('Stopped')
        this.last = Date.now()
        this.trend = {}
        this.readyAt = Date.now()
        // A spread model fills the card on purpose, so its free memory says nothing about the context.
        this.adaptive = !!o.autoContext && !choice.spread
        this.status('Ready', { loaded: true, liveFree: null, resize: null })
        // Only a way that failed without a memory problem is left out for a while.
        const lost = h.lost || (!choice.device && !choice.multiGpu && choice.backend === 'cpu' && first.device ? h.gpu : null)
        if (lost && o.backend === 'auto' && fail && !/memory|alloc|timed out/i.test(fail)) devicesKnown.avoid(lost)
        // Remember a size that failed only when a smaller one then worked with the same file and device.
        if (o.autoContext) {
          if (refused && refused.quant === choice.quant && refused.device === choice.device && refused.ctx > choice.ctx)
            devicesKnown.tooBig(h, choice.model, refused.ctx)
          else if (choice.device) devicesKnown.worked(h, choice.model, choice.ctx)
        }
        void this.pulse().catch(() => {})
        return
      } catch (e) {
        if (v !== this.ver) throw Error('Stopped')
        fail = e.message
        refused ??= choice
        if (choice.along) this.blind = true // Not once more with every start.
        this.retire()
        await this.drain(v)
        await wait(900)
      }
    }
    throw Error(fail || 'Could not load a model.')
  }
  async boot(v, c) {
    if (this.retiring.size || this.proc) throw Error('The previous model is still closing.')
    const port = await freePort()
    if (v !== this.ver) throw Error('Stopped')
    this.url = 'http://127.0.0.1:' + port
    this.key = crypto.randomBytes(32).toString('hex')
    const caps = capabilities(c.model)
    const cleanTemplate = at('app', 'templates', 'qwen35-clean.jinja')
    const useCleanQwen35 =
      fs.existsSync(cleanTemplate) && (!!profile(c.model) || !!caps?.hasQwythosTemplate || !!caps?.isQwen35)
    this.ownTemplate = useCleanQwen35
    const hasGpuExec = !!(c.device || c.multiGpu || c.backend === 'metal')
    const specType = !c.noSpec && hasGpuExec && c.allowSpec !== false ? (caps?.hasMtp ? 'draft-mtp' : 'ngram-cache') : ''
    const kvCacheDir = at('data', 'cache', 'kv')
    // A chat was deleted, and its words may stand in the saved prompts. No engine has them open now.
    if (fs.existsSync(kvCacheDir + '.old')) try { for (const x of [kvCacheDir, kvCacheDir + '.old']) fs.rmSync(x, { recursive: true, force: true }) } catch {}
    // Where chats are read in a moment, writing them to the drive costs more time than it ever saves (issue 365). What was kept there before is of no use then.
    // The same goes for a drive that got full: nothing is written there any more, and up to 4 GB from before stayed.
    if (!c.diskCacheCapMiB && (c.quick || require('./platform-env.cjs').freeDiskMiB(path.dirname(kvCacheDir)) < 6144)) try { fs.rmSync(kvCacheDir, { recursive: true, force: true }) } catch {}
    const diskCap = Number(c.diskCacheCapMiB ?? 4096)
    let useDiskCache = !c.noDiskCache && (c.cacheRam ?? 4096) > 0 && diskCap >= 512
    if (useDiskCache) {
      try {
        fs.mkdirSync(kvCacheDir, { recursive: true })
      } catch {
        useDiskCache = false
      }
    }
    // The engine writes a chat here that moves to its next start, see chat-keep.cjs.
    let moving = c.noDiskCache ? '' : require('./chat-keep.cjs').folder()
    if (moving) try { fs.mkdirSync(moving, { recursive: true }) } catch { moving = '' }
    const kvType = c.kvType || 'q8_0', places = c.onePlace ? 1 : 2
    const args = [
      '-m',
      at('models', c.model.name),
      '--alias',
      'FinalCommand',
      '--host',
      '127.0.0.1',
      '--port',
      port,
      '--offline',
      '--no-ui',
      // A model on the card needs its file only while it loads. Mapped, it would fill normal memory as well: 5.2 instead of 1.3 GB
      // for a model of 5.3 GB. Read in the plain way it is also ready sooner.
      ...(hasGpuExec && !c.spread ? ['--load-mode', 'none'] : []),
      ...(c.vision
        ? ['--mmproj', require('./vision.cjs').eyesOf(c.model), ...(c.eyes === 'card' ? [] : ['--no-mmproj-offload']), '--image-max-tokens', 1024]
        : ['--no-mmproj']),
      ...(useCleanQwen35 ? ['--chat-template-file', cleanTemplate] : []),
      ...(useCleanQwen35 || caps?.hasThink ? ['--reasoning-format', 'deepseek'] : []),
      // With two places the engine would put the long chat away before every small question.
      ...(places > 1 ? ['--no-cache-idle-slots'] : (c.cacheRam ?? 4096) > 0 ? ['--cache-idle-slots'] : []),
      '--cache-ram',
      c.cacheRam ?? 4096,
      ...(useDiskCache
        ? ['--cache-disk', kvCacheDir, '--cache-disk-max-size', diskCap, '--cache-disk-min-tokens', 1024]
        : []),
      ...(moving ? ['--slot-save-path', moving] : []),
      '--ctx-checkpoints',
      c.ctx <= budget.minFloor ? 8 : 16,
      // Saved states spread over the whole context, so a change in the middle costs only the part behind it.
      '--checkpoint-min-step',
      Math.min(8192, Math.max(1024, Math.ceil(c.ctx / 16))),
      // One place for the chat and one for the small questions of the app, see chat-keep.cjs. They share the context.
      '-np',
      places,
      ...(places > 1 ? ['--kv-unified'] : []),
      // A question of the app often begins with the same rules and tools as the chat on screen. Without this the engine takes it for
      // the same chat, writes over the rest of it, and reads all of that again afterwards. Now it puts the chat aside first.
      '--slot-prompt-similarity',
      0.9,
      '-t',
      c.threads,
      '-c',
      c.ctx,
      '-b',
      c.batch || 2048,
      '-ub',
      c.ubatch || 512,
      ...(hasGpuExec ? ['-fa', 'on', '-ctk', kvType, '-ctv', kvType] : []),
      ...(specType ? ['--spec-type', specType] : []),
      ...(c.expertCache ? ['--cpu-moe', '--moe-cache-mib', c.expertCache] : []),
      '--fit-target',
      // Spread over card and memory, the engine takes about 500 MiB more than it plans.
      c.spread && !c.expertCache ? c.margin + 512 : c.margin,
      ...(c.backend === 'metal' ? ['-ngl', 99] : c.device ? ['--device', c.device] : c.multiGpu ? [] : ['-ngl', 0]),
      '-lv',
      3,
    ]
    logEvent('engine_boot', {
      model: c.model.name,
      backend: c.backend,
      tier: c.tier || 'standard',
      device: c.device || (c.backend === 'metal' ? 'metal' : c.multiGpu ? 'multi-gpu' : 'cpu'),
      ctx: c.ctx,
      kvType,
      cacheRam: c.cacheRam ?? 4096,
      batch: c.batch || 2048,
      specType: specType || 'none',
      diskCache: useDiskCache,
      expertCache: c.expertCache || 0,
      cleanTemplate: useCleanQwen35,
    })
    const proc = (this.proc = spawn(exe(c.backend), args.map(String), {
      cwd: path.dirname(exe(c.backend)),
      windowsHide: true,
      env: { ...cleanEnv(), LLAMA_API_KEY: this.key },
      stdio: ['ignore', 'pipe', 'pipe'],
    }))
    this.keep.boot()
    this.savedState = 0
    // How much one saved state of this model takes. The engine says so whenever it replaces one.
    const note = (s) => { const m = /context checkpoint[^\n]*size = ([\d.]+) MiB/.exec(s); if (m) this.savedState = +m[1]; if (s.includes('exceeds cache size limit')) this.keep.drop() }
    let fail = '',
      info = ''
    proc.on('error', (e) => {
      fail = e.message
      logEvent('engine_error', { error: e.message })
    })
    proc.on('exit', (code) => {
      fail = 'Engine exited (' + code + ').'
      logEvent('engine_exit', { code })
      if (this.proc === proc && v === this.ver && this.state.loaded) {
        this.proc = null
        this.status('Needs attention', { loaded: false, error: fail + ' Close another app and try again.' })
      }
    })
    function collect(d) {
      const s = d.toString()
      logEngine(s)
      note(s)
      if (info.length < 160000) info += s
    }
    proc.stderr.on('data', collect)
    proc.stdout.on('data', collect)
    const started = Date.now()
    // A large file on a slow drive may read 100 MB a second.
    const patience = Math.max(150000, weights.resident(c.model) * 11)
    for (;;) {
      if (Date.now() - started > patience) break
      if (v !== this.ver) throw Error('Stopped')
      if (fail) break
      try {
        const r = await fetch(this.url + '/health', { signal: AbortSignal.timeout(1000) })
        if (!r.ok) {
          await r.body?.cancel()
          await wait(450)
          continue
        }
        if ((await r.json()).status === 'ok') {
          const check = await fetch(this.url + '/v1/models', { signal: AbortSignal.timeout(3000) })
          await check.body?.cancel()
          if (check.status !== 401) {
            fail = 'Local access key check failed.'
            break
          }
          const served = await this.json('/v1/models', null, AbortSignal.timeout(3000))
          const trained = Number(served?.data?.[0]?.meta?.n_ctx_train)
          if (Number.isInteger(trained) && trained > 0) this.state.ctx = Math.min(trained, c.ctx)
          const match = info.match(/offloaded (\d+\/\d+) layers/i)
          this.state.layers = match?.[1] || null
          const slots = await this.json('/props', null, AbortSignal.timeout(2000)).catch(() => null)
          const allocated = Number(slots?.default_generation_settings?.n_ctx)
          if (Number.isInteger(allocated) && allocated > 0)
            this.state.ctx = Math.min(allocated, this.state.ctx)
          this.state.specType = specType || 'none'
          this.state.places = places > 1
          this.state.cacheRam = c.cacheRam ?? 4096
          this.state.capabilities = caps
          logEvent('engine_ready', {
            model: c.model.name,
            ctx: this.state.ctx,
            layers: this.state.layers,
            specType: this.state.specType,
          })
          // Keep streaming engine stderr/stdout to logs/engine.log instead of detaching.
          const hardware = this.state.hardware,
            onCard = !!(c.device || c.multiGpu || c.backend === 'metal')
          const measure = devicesKnown.meter((x) => {
            devicesKnown.learn(onCard ? hardware : { ...hardware, gpu: null }, c.model, x)
            this.onUsage?.(c.model.name, x)
          })
          const inside = weights.of(c.model)
          this.state.tokenBytes = Math.round((inside?.tokenBytes || 21000) * (kvType === 'q4_0' ? 0.53 : 1))
          this.savedState ||= inside?.fixed ? 56 : 0
          const streamLog = (d) => {
            logEngine(d)
            note(d.toString())
            measure(d.toString())
          }
          proc.stderr.off('data', collect)
          proc.stdout.off('data', collect)
          proc.stderr.on('data', streamLog)
          proc.stdout.on('data', streamLog)
          return
        }
      } catch {}
      await wait(250)
    }
    const why = info
      .split('\n')
      .filter((x) => /error|failed|invalid argument|cannot|out of memory/i.test(x))
      .slice(-2)
      .join(' ')
      .slice(-350)
    throw Error((fail || 'Model startup timed out.') + ' ' + why)
  }
  async json(route, data, signal) {
    if (data?.messages) data = this.ownTemplate ? require('./as-read.cjs').ready(data) : { ...data, messages: require('./added.cjs').fold(data.messages) }
    const chat = route === '/v1/chat/completions', back = chat && this.keep.before(data)
    // Every request names its place. Otherwise the engine takes the one that was idle longest, and that may be the long chat.
    if (this.state.places && data && (chat || route === '/completion')) data = { ...data, id_slot: chat && this.keep.aside(data) ? 1 : 0 }
    if (back) await this.json(route, back, signal).catch(() => signal?.throwIfAborted())
    const res = await fetch(this.url + route, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.key },
      body: data ? JSON.stringify(data) : undefined,
      signal,
      ...require('./patience.cjs').unlimited(),
    })
    if (!res.ok)
      throw Error(
        'Engine request failed (' +
          res.status +
          '). ' +
          (await res.json().catch(() => ({}))).error?.message?.slice(0, 250),
      )
    return res.json()
  }
}
module.exports = { filled, chooseVulkan, devices, realMemory, Engine, contextFor, plan, available, at, ram, models }
