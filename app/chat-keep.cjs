'use strict'
// While a long job runs, the app asks small questions of its own, about a result or an answer. The engine keeps one
// chat at a time and puts the others into memory of a fixed size. A few such questions in a row push the long chat out,
// and then all of it is read again, every picture too: minutes on a slow PC. This keeps count and calls the long chat
// back in time. Where it cannot fit at all, fits() says so and the questions wait for the end of the job.
// Small questions do not even need that: the engine has a second place for them beside the long chat, see aside().
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const MiB = 1048576
const APART = Symbol('beside the chat'), CHECKS = new Set(['read', 'edit', 'write', 'run_python', 'doc_analytics'])
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const whose = ({ quant, model: m }) => [quant, m?.name, m?.size, m?.sha256].join()
const folder = () => path.join(process.env.FINALCOMMAND_STATE || path.resolve(__dirname, '../data'), 'cache', 'moving')
class Keep {
  constructor(engine) { this.engine = engine; this.boot() }
  // A new start of the engine: nothing is in it.
  boot() { this.clear(); this.filled = 0 }
  clear() { this.discard(this.spare); this.spare = null; this.main = null; this.sides = 0; this.most = Infinity; this.gone = this.dropped = this.back = false }
  // Memory in MiB that a saved chat of this length takes: its tokens and its saved states.
  size(tokens) {
    const s = this.engine.state || {}, step = Math.min(8192, Math.max(1024, Math.ceil((s.ctx || 32768) / 16)))
    return (tokens * (s.tokenBytes || 21000)) / MiB + Math.min(s.ctx <= require('./context-budget.cjs').minFloor ? 8 : 16, Math.ceil(tokens / step) + 2) * (this.engine.savedState || 0)
  }
  room() { return this.engine.state?.cacheRam ?? 4096 }
  // Can the chat wait in memory while something else is asked? Small ones are read again in no time. What the engine once turned away as too large does not fit later either.
  fits(tokens = this.main?.tokens || 0) { return tokens < 6000 || tokens < this.most && this.size(tokens) + this.size(3000) < this.room() }
  // The chat on screen was just read by the engine.
  hold(body, tokens, session) {
    this.discard(this.spare)
    this.spare = null
    this.filled = tokens
    this.main = { body, tokens, session, start: this.start(body) }
    this.sides = 0
    this.gone = this.dropped = false
  }
  // Its answer is there. Questions that were asked since hold() still count. Without any, the chat is where it was: the engine also
  // calls a chat too large when it only wanted a copy of it.
  grown(tokens) {
    if (this.main) this.main.tokens = this.filled = tokens
    if (!this.sides) this.gone = this.dropped = false
  }
  // Is there room for a question of this size in the second place? Both places share the context. When it gets tight, the engine
  // empties the first one, and the long chat is gone.
  beside(tokens = 1500) { return !!this.engine.state?.places && this.filled + tokens + 512 <= (this.engine.state.ctx || 0) }
  // Tokens that this PC reads in a second, as it was measured. 0: not yet.
  speed() { const s = this.engine.state || {}; return s.read || require('./device-tuning.cjs').recall(s.backend === 'cpu' ? { ...s.hardware, gpu: null } : s.hardware, s.model).read || 0 }
  // With a second place, and fast enough to read a few thousand tokens in there instead of moving the chat away for it.
  quick() { const s = this.engine.state || {}, speed = this.speed(); return !!s.places && (speed ? speed >= 1000 : s.backend === 'cuda') }
  // The check of a result sees the rules, its question and the files, and not the chat. In the place of the chat it pushed all of that out, and with it came
  // all 39 tools, of which it uses five (issue 364). Where it can be read beside the chat, it gets only these. Otherwise it stays as it is: the first place
  // knows the long list already.
  apart(request, more = []) {
    if (!this.main || !this.quick()) return request
    const few = { ...request, tools: (request.tools || []).filter((t) => CHECKS.has(t.function?.name) || more.includes(t.function?.name)), [APART]: true }
    return few.tools.length && this.aside(few) ? few : request
  }
  // Does this request go to the second place? Only a question of the app. What brings tools begins like the chat itself, and
  // the first place knows that beginning already.
  aside(data) {
    if (!data?.messages || (data.tools?.length && !data[APART]) || data.messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type !== 'text'))) return false
    const own = (data.messages.reduce((n, m) => n + text(m).length, 0) + (data.tools?.length ? JSON.stringify(data.tools).length : 0)) / 2.5 + (data.max_tokens || 500)
    return own <= (this.quick() ? 20000 : 6000) && this.beside(own) && !(this.main && this.start(data) === this.main.start)
  }
  // The engine says that the chat was too large to wait beside a question. Nothing of it is left, not even the rules and tools of Work.
  drop() { if (this.main) this.most = Math.min(this.most, this.main.tokens); this.gone = true; this.dropped = !!this.main?.body.tools?.length }
  start(body) { const m = body?.messages || []; return text(m[0]).slice(0, 4000) + '\0' + text(m[1]).slice(0, 4000) }
  // Before a question of the app. It returns the call that brings the long chat back, or null.
  before(data) {
    const m = this.main
    if (this.aside(data)) return null
    if (!m || m.tokens < 6000 || !data?.messages || this.start(data) === m.start) return null
    const own = this.size(data.messages.reduce((n, x) => n + text(x).length, 0) / 3.4 + (data.tools ? JSON.stringify(data.tools).length / 3.8 : 0) + (data.max_tokens || 500) / 2)
    const back = !this.gone && this.sides > 0 && this.size(m.tokens) + this.sides + own > this.room() * 0.94
    if (back) this.sides = 0
    this.sides += own
    if (this.size(m.tokens) + this.sides > this.room()) this.gone = true
    if (!back) return null
    const { stream, stream_options, tool_choice, ...rest } = m.body
    return { ...rest, stream: false, max_tokens: 1, cache_prompt: true }
  }
  // Was the chat of this session pushed out, so that all of it is read again anyway?
  lost(session) { return !!this.main && this.main.session === session && this.gone }
  // The engine has to start again in the middle of a chat, for the first picture or for more room, or it ends because nobody has asked
  // for anything in a while. The chat goes into a file and into the new engine, instead of being read once more. The engine's own store
  // on the drive cannot do that: it keeps chats with and without the part for pictures apart, and Windows ends the engine before it
  // writes. Null means: read it again.
  async pack(calm) {
    const m = this.main, same = (x) => !!x && x.main === m && x.tokens === m.tokens && x.of === whose(this.engine.state) && !m.deleted
    // A photo in the message box puts the chat into a file, and the question that comes a moment later needs that very file. It was written twice
    // then, 700 MB each (issue 365).
    const left = this.spare, now = this.packing
    this.spare = null
    if (same(left)) return left
    this.discard(left)
    if (same(now)) { now.users++; return now.done }
    if (!m) return null
    const one = { main: m, tokens: m.tokens, of: whose(this.engine.state), users: 1 }
    one.done = this.write(m, calm).then((name) => (name && Object.assign(one, { name })) || null)
    this.packing = one
    return one.done.finally(() => { if (this.packing === one) this.packing = null })
  }
  // Whoever only got ready early has to make way for a question, and that question may want the same file.
  leave(pack) {
    if (pack && pack.users < 2 && pack.main === this.main && pack.tokens === this.main.tokens) this.spare = pack
    else this.discard(pack)
  }
  async write(m, calm) {
    const e = this.engine, s = e.state
    // After a question that went to the first place, the chat is not there. It waits in the memory of the engine, or it had no room in it. Where nobody waits,
    // it is called back: behind the first chat after a start the app reads the rules for the next new one, and at the next rest that first chat was lost.
    // Both begin with the same rules, so also a chat that had no room is read again in a moment.
    const away = this.gone || this.sides > 0
    if (m.tokens < 2000 || (away && !calm)) return null
    const speed = require('./device-tuning.cjs').recall(s.backend === 'cpu' ? { ...s.hardware, gpu: null } : s.hardware, s.model).read, again = speed ? m.tokens / speed : 20
    if (again < 2 || require('./platform-env.cjs').freeDiskMiB(path.dirname(__dirname)) < this.size(m.tokens) * 1.5 + 2048) return null
    if (away) {
      const { stream, stream_options, tool_choice, ...rest } = m.body, stop = (this.calling = new AbortController())
      const back = await e.json('/v1/chat/completions', { ...rest, stream: false, max_tokens: 1, cache_prompt: true }, AbortSignal.any([stop.signal, AbortSignal.timeout(this.gone ? 60000 : 15000)])).catch(() => null)
      if (this.calling === stop) this.calling = null
      if (!back || this.main !== m) return null
      this.sides = 0
      this.gone = this.dropped = false
    }
    const name = crypto.randomUUID() + '.chat', began = Date.now()
    try {
      // On a slow drive reading the chat again is faster. Then this gives up in time.
      const r = await e.json('/slots/0?action=save', { filename: name }, AbortSignal.timeout(Math.round(Math.min(30000, again * 500))))
      require('./logger.cjs').logEvent('chat_packed', { tokens: r.n_saved, bytes: r.n_written, ms: Date.now() - began })
      return name
    } catch (x) { require('./logger.cjs').logEvent('chat_pack_failed', { error: x.message, ms: Date.now() - began }); return null }
  }
  async unpack(pack) {
    if (!pack) return
    const began = Date.now(), e = this.engine
    try {
      // Another model must never get it: it would take the other one's thoughts for its own.
      if (whose(e.state) !== pack.of || pack.main.deleted) return
      const r = await e.json('/slots/0?action=restore', { filename: pack.name }, AbortSignal.timeout(60000))
      if (pack.main.deleted) return void (await e.json('/slots/0?action=erase', {}, AbortSignal.timeout(5000)))
      this.hold(pack.main.body, r.n_restored, pack.main.session)
      this.back = true // The points that the engine can go back to came along, the one behind the rules too.
      require('./logger.cjs').logEvent('chat_unpacked', { tokens: r.n_restored, ms: Date.now() - began })
    } catch (x) { require('./logger.cjs').logEvent('chat_unpack_failed', { error: x.message }) }
  }
  // Somebody is there again. What was read of the chat so far stays in the engine, and the rest of it can wait.
  halt() { this.calling?.abort() }
  discard(pack) { if (pack && --pack.users < 1) try { fs.rmSync(path.join(folder(), pack.name), { force: true }) } catch {} }
  // Every start of the app and of the engine cleans up before and after, so nothing of a chat stays behind, also not after a power cut.
  sweep(but) {
    let names = []
    try { names = fs.readdirSync(folder()) } catch {}
    for (const n of names) if (!but || !n.startsWith(but)) try { fs.rmSync(path.join(folder(), n), { force: true }) } catch {}
  }
}
module.exports = { Keep, folder, APART }
