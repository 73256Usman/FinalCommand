'use strict'
// The natural voice. It runs on the graphics card in a program of its own, so that ending the program gives all of its memory back.
// How the program is made stands in docs/voice.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawn, execFile } = require('node:child_process')
// The program was built for exactly this version of the engine.
const ENGINE = 'dc4c05d2e2eb3525dfc12910642a4fb7b338bbaab05f418bb71bfd0dc39d8fef'
const NEED = 1400, TIGHT = 300, QUIET = 60000, RATE = 24000, wait = (ms) => new Promise((r) => setTimeout(r, ms))
// What the card has in use and free, in MiB. Without an NVIDIA card there is no answer.
const card = () => new Promise((ok) => {
  const smi = process.env.FC_VOICE_SMI || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe')
  execFile(smi, ['--query-gpu=memory.used,memory.free,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 }, (e, out) => {
    const n = e ? [] : String(out).trim().split(/\r?\n/)[0].split(',').map(Number)
    ok(n.length === 3 && n.every(Number.isFinite) ? { used: n[0], free: n[1], total: n[2] } : undefined)
  })
})
class CardVoice {
  constructor({ app, files, tell = () => {} }) { Object.assign(this, { app, files, tell, state: 'free', jobs: new Map(), n: 0 }) }
  // The engines that can run it, the fastest one first.
  engines() {
    const found = []
    for (const [kind, device] of [['cuda', 'CUDA0'], ['vulkan', 'Vulkan0']]) {
      const dir = path.join(this.app, 'runtime', kind), dll = path.join(dir, 'ggml-base.dll')
      if (!fs.existsSync(path.join(dir, 'ggml-' + kind + '.dll')) && !process.env.FC_VOICE_PROGRAM) continue
      if (!process.env.FC_VOICE_PROGRAM && crypto.createHash('sha256').update(fs.readFileSync(dll)).digest('hex') !== ENGINE) throw Error('The natural voice does not fit this version of the engine.')
      found.push({ dir, device })
    }
    if (found.length) return found
    throw Error('The natural voice needs a graphics card.')
  }
  // What its sound depends on besides the words: with another one of these files the same sentence sounds different.
  mark() {
    const sum = crypto.createHash('sha256').update(ENGINE)
    for (const f of ['alfred.spk', 'alfred.rvq', 'alfred.txt']) sum.update(fs.readFileSync(path.join(__dirname, f)))
    for (const f of ['talker.gguf', 'sounds.gguf']) sum.update(String(fs.statSync(path.join(this.files, f)).size))
    return sum.digest('hex')
  }
  set(s) { this.state = s; this.tell(s) }
  // Loading twice at the same time gives the same promise.
  load() {
    clearTimeout(this.timer)
    if (this.state === 'ready' && !this.closing) return Promise.resolve(this.facts)
    return (this.loading ??= this.open().finally(() => { this.loading = undefined }))
  }
  async open() {
    await this.closing
    const ways = this.engines()
    for (;;) {
      const way = ways.shift()
      try { return await this.begin(way) } catch (e) { if (!ways.length || !/no card/.test(e.message)) throw e }
    }
  }
  async begin({ dir, device }) {
    const before = await card()
    // Windows would move a part of the memory to the slow side instead of refusing, and the model would become slow as well.
    if (before && before.free < NEED) throw Object.assign(Error('The graphics card has no room for the natural voice right now.'), { room: true })
    this.set('loading')
    const from = performance.now(), own = process.env.FC_VOICE_PROGRAM ? process.env.FC_VOICE_PROGRAM.split(' ') : [path.join(__dirname, 'alfred-voice.exe')]
    const at = (f) => path.join(__dirname, f)
    const args = [path.join(this.files, 'talker.gguf'), path.join(this.files, 'sounds.gguf'), at('alfred.spk'), at('alfred.rvq'), fs.readFileSync(at('alfred.txt'), 'utf8').trim(), ...(process.env.FC_VOICE_PROGRAM ? [] : [device])]
    const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH'
    const child = this.child = spawn(own[0], [...own.slice(1), ...args], { cwd: fs.existsSync(dir) ? dir : undefined, windowsHide: true, env: { ...process.env, [key]: dir + path.delimiter + process.env[key] }, stdio: ['pipe', 'pipe', 'pipe'] })
    let log = '', bytes = Buffer.alloc(0)
    child.stderr.on('data', (d) => { log = (log + d).slice(-4000) })
    child.stdin.on('error', () => {})
    const gone = new Promise((r) => { child.once('close', r); child.once('error', r) })
    this.gone = gone
    try {
      await new Promise((ok, no) => {
        const late = setTimeout(() => no(Error('The natural voice did not start in time.')), 120000)
        const stop = (why) => {
          clearTimeout(late)
          const e = Error(why)
          no(e)
          for (const j of this.jobs.values()) j.no(e)
          this.jobs.clear()
          if (this.child === child) { this.child = undefined; this.set('free') }
        }
        child.once('error', (e) => stop('The natural voice could not be started: ' + e.message))
        child.once('close', (code) => { this.code = code; this.log = log; stop(/alloc|memory/i.test(log.slice(-1500)) && code ? 'The graphics card has no room for the natural voice right now.' : 'The natural voice stopped.') })
        child.stdout.on('data', (d) => {
          bytes = bytes.length ? Buffer.concat([bytes, d]) : d
          while (bytes.length >= 5) {
            const size = bytes.readUInt32LE(1)
            if (bytes.length < 5 + size) break
            const kind = String.fromCharCode(bytes[0]), x = bytes.subarray(5, 5 + size)
            bytes = bytes.subarray(5 + size)
            if (kind === 'R') { clearTimeout(late); this.device = x.toString().split(' ')[0]; ok() }
            else if (kind === 'X') { this.log = log; no(Error('The natural voice could not start: ' + x)) }
            else {
              const id = x.readUInt32LE(0), j = this.jobs.get(id)
              if (!j) continue
              if (kind === 'A') j.piece(Buffer.from(x.subarray(4)))
              else { this.jobs.delete(id); const end = x.subarray(4) + ''; end === 'ok' || end === 'stopped' ? j.ok(end) : j.no(Error('The natural voice stopped: ' + end)) }
            }
          }
        })
      })
    } catch (e) { child.kill(); await gone; this.set('free'); throw e }
    const ms = Math.round(performance.now() - from), after = await card()
    this.facts = { ms, device: this.device, before: before?.used, after: after?.used }
    this.set('ready')
    return this.facts
  }
  // Gives the sound in pieces: a short first one, then about one second each.
  async say(text, piece = () => {}) {
    await this.load()
    const id = ++this.n, from = performance.now(), all = []
    let open = [], size = 0, first, due = 0.35
    const give = () => { if (size) { const b = Buffer.concat(open); all.push(b); open = []; size = 0; due = 1; piece(b) } }
    const done = new Promise((ok, no) => this.jobs.set(id, { ok, no, piece: (b) => { first ??= performance.now() - from; open.push(b); size += b.length; if (size >= due * RATE * 2) give() } }))
    this.child.stdin.write(`say ${id} ${text.replace(/\s+/g, ' ').trim()}\n`)
    const end = await done
    if (end === 'ok') give()
    const long = all.reduce((n, b) => n + b.length, 0) / RATE / 2
    return { end, first, ms: performance.now() - from, long, rate: RATE }
  }
  stop() { if (this.jobs.size) this.child?.stdin.write('stop\n') }
  // The voice leaves the card one minute after the last word.
  // When almost nothing is free beside it, it leaves at once, because the model would become slow.
  rest() {
    clearTimeout(this.timer)
    if (this.state === 'free') return
    this.timer = setTimeout(() => this.free().catch(() => {}), QUIET)
    void card().then((c) => { if (c && c.free < TIGHT && this.state === 'ready' && !this.jobs.size) this.free().catch(() => {}) })
  }
  free() {
    clearTimeout(this.timer)
    const child = this.child
    if (!child) return this.closing || Promise.resolve()
    return (this.closing = (async () => {
      const from = performance.now()
      child.stdin.write('end\n')
      if (!(await Promise.race([this.gone.then(() => true), wait(2000)]))) { child.kill(); await this.gone }
      const ms = Math.round(performance.now() - from)
      let now = await card()
      // Windows reports the memory a moment later.
      for (let i = 0; now && this.facts?.before && now.used > this.facts.before + 100 && i < 15; i++) { await wait(200); now = await card() }
      return { ms, back: Math.round(performance.now() - from), after: now?.used }
    })().finally(() => { this.closing = undefined }))
  }
  kill() { this.child?.kill() }
}
module.exports = { CardVoice, card, NEED, RATE, ENGINE }
