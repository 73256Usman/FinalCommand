'use strict'
// Every new chat starts with the same rules and tools. A PC without a graphics card needs minutes to read them,
// so the app reads them while nobody is waiting. The engine keeps what it has read, even when it is interrupted
// halfway, and the first message goes on from there.
const fs = require('fs'),
  path = require('path')
const SHIPPED = path.join(__dirname, 'opening.json')
const MOST = 4
const file = (home) => path.join(home, 'opening.json')
const list = (at) => {
  try {
    const l = JSON.parse(fs.readFileSync(at, 'utf8'))
    return Array.isArray(l) ? l.filter((x) => x?.ctx > 0 && x.system?.content && Array.isArray(x.tools)) : []
  } catch { return [] }
}
// Small and large contexts start with different tools, so the closest size counts.
function pick(home, ctx) {
  const far = (x) => Math.abs(Math.log(x.ctx / ctx))
  for (const l of [list(file(home)), list(SHIPPED)]) {
    const best = l.sort((a, b) => far(a) - far(b))[0]
    if (best && far(best) < 0.7) return best
  }
}
const same = (a, b) => JSON.stringify([a.system, a.tools, a.first]) === JSON.stringify([b.system, b.tools, b.first])
// The note about the session is the same in every chat of a project. It stands between the rules and the request.
const INFO = /^\s*<system-reminder>\s*The following information describes your current session[:.]/
const first = ([, m]) => (INFO.test(typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('')) ? { role: 'user', content: m.content } : undefined)
// Called with the start of a real new chat. The file follows by itself when an update or a setting changes it.
function keep(home, head) {
  const all = list(file(home)), known = all.find((x) => Math.abs(Math.log(x.ctx / head.ctx)) < 0.2)
  // A long request stands before that note, so there it is not found. The one of the chat before it still counts.
  if (known && same(known, { ...head, first: head.first || known.first })) return false
  const next = [head, ...all.filter((x) => x !== known)].slice(0, MOST), at = file(home), tmp = at + '.new'
  try {
    fs.writeFileSync(tmp, JSON.stringify(next))
    fs.renameSync(tmp, at)
    return true
  } catch { return false }
}
// The engine can only go back to a point that it saved, and it saves none inside the rules. Rights, attached files and what is known
// about the person differ from chat to chat, and they all stand behind this line. So the part before it is read on its own first.
const DIFFERS = '\nFinalCommand file access: '
const stamp = ({ system, tools }) => JSON.stringify([system.content.split(DIFFERS)[0], tools])
class Ahead {
  constructor(bridge) {
    this.bridge = bridge
    this.done = ''
    this.rests = 0
  }
  start() {
    this.timer ||= setInterval(() => void this.look(), 1200)
    this.timer.unref?.()
  }
  stop() {
    clearInterval(this.timer)
    this.timer = null
    this.pause()
  }
  // A person comes first. What was read so far is not lost. "Rest": so many milliseconds it does not begin again, because a request may follow.
  pause(rest = 0) { this.now?.abort(); this.rests = Date.now() + rest }
  // One start of the engine is read into once, except when something else had to be read in between.
  key() {
    const e = this.bridge.engine
    return e.state?.loaded ? [e.readyAt, e.state.ctx].join() : ''
  }
  again() { this.done = '' }
  // While a tool runs, the model only looks idle. Reading something else then pushes out the chat it goes on with a moment later.
  // A job that has not asked for anything in ten minutes is over, also when nobody said so.
  working() {
    const b = this.bridge
    return !!b.turns?.size && Date.now() - (b.engine.last || 0) < 6e5
  }
  read(system, { tools, think, first }, signal) {
    return this.bridge.engine.json('/v1/chat/completions', {
      model: 'FinalCommand', stream: false, max_tokens: 1, temperature: 0, cache_prompt: true,
      messages: [system, ...(first ? [first] : []), { role: 'user', content: 'Hello' }], tools, chat_template_kwargs: think,
    }, signal)
  }
  // Once is enough: every chat that goes on from there keeps the point. "last" is emptied when a chat had to be read from its first word.
  async common(head, signal) {
    const { system, tools } = head, [same] = system.content.split(DIFFERS), now = stamp(head)
    if (same === system.content || now === this.last) return
    await this.read({ ...system, content: same }, { ...head, first: undefined }, signal)
    this.last = now
  }
  // Starts the model. With a photo in the message box it starts with the part that looks at pictures: loading that part takes a new start of the
  // engine, and behind the question the person would wait for it.
  async wake() {
    const b = this.bridge, e = b.engine, o = b.opts(), eyes = this.photo && !require('./vision.cjs').cannot(e)
    const photo = { vision: true, early: true, needs: e.keep?.main?.tokens }
    if (e.state.loaded && (!eyes || (e.state.vision && !e.faster?.(photo)))) return false
    try {
      await e.load(eyes ? { ...o, ...photo } : o)
    } catch (x) {
      if (!eyes || x.message === 'Stopped') throw x
      this.photo = false // The question itself tries it once more and says what is wrong.
      await e.load(o)
    }
    return true
  }
  async look() {
    const b = this.bridge, e = b.engine, key = this.key()
    // A long chat that the engine had to drop took the rules and tools with it. The next chat needs them.
    if (!key || this.now || b.active || b.learning || e.busy || Date.now() < this.rests || this.working()) return false
    if (this.photo && !e.guest?.speaking()) {
      this.now = new AbortController()
      try { if (await this.wake()) return true } catch { return false } finally { this.now = null }
    }
    if (key === this.done && !e.keep?.dropped) return false
    // Somebody was faster, and the engine holds that chat now. It begins with the same rules, so they are read. Reading them again would take its place,
    // and its next message would begin from the first word (issue 364).
    if (e.keep?.main && !e.keep.gone && !e.keep.dropped && (e.keep.main.body.tools?.length || !e.keep.fits())) return (this.done = key), false
    const back = e.keep?.back && !e.keep.dropped
    if (e.keep) e.keep.dropped = false
    const head = pick(b.home, e.state.ctx)
    // A chat that waited on the drive brought the point behind these rules along. Reading them now would only push that chat out.
    if (!head || back && this.last === stamp(head)) return (this.done = key), false
    const stop = (this.now = new AbortController())
    try {
      const signal = AbortSignal.any([stop.signal, b.abort.signal])
      this.last = ''
      await this.common(head, signal)
      // A fast PC reads the rest in no time, and one saved point less leaves room for the chats. Only somebody who talks notices the half second.
      if (!this.last || slow(e) || b.listens?.()) await this.read(head.system, head, signal)
      if (this.key() === key) this.done = key
      return true
    } catch {
      // A real message came in, or this model refuses it. Only the first one is worth another try.
      if (!stop.signal.aborted) this.done = key
      return false
    } finally {
      this.now = null
    }
  }
}
// Under about 300 tokens a second even the shortest chat takes half a minute to begin.
const slow = (engine) => {
  const s = engine.state || {}
  return !!engine.sortsSlowly || ((s.read || require('./device-tuning.cjs').recall(s.hardware, s.model).read || (s.backend === 'cpu' ? 1 : 999)) < 300)
}
module.exports = { Ahead, keep, pick, first, slow }
