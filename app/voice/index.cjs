'use strict'
// Talking with the app. A request is spoken, written into the message box and sent like a typed one. The answer is then
// told aloud in a few sentences. Nothing of this is loaded, and no microphone is opened, while the voice is off.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs'), { fork } = require('node:child_process')
const { Parts, list: PARTS } = require('./parts.cjs'), words = require('./words.cjs'), speech = require('./spoken.cjs'), manner = require('./manner.cjs'), { Pace } = require('./pace.cjs')
const { CardVoice } = require('./card.cjs'), { LightVoice, NAMES } = require('./light.cjs')
const MAIN = 'natural', LIGHT = 'Hugh', REST = 600000
// The part that writes words down and the light voice leave the memory after ten minutes without a word.
class Voice {
  // options: the settings of the app. page: opens the hidden page that has the microphone and the speaker.
  // put: writes a request into the open chat and sends it. answer: the last answer of a chat. ask: one short question to the model.
  constructor({ root, dir, temp, node, python, engine, options, page, put, answer, ask, tell = () => {}, note = () => {}, slip = () => {}, card = () => true, parts, rest = REST }) {
    Object.assign(this, { root, dir, temp, node, python, engine, options, page, put, answer, ask, tell, note, slip, card, rest })
    this.parts = parts || new Parts(dir, { python })
    this.big = new CardVoice({ app: root, files: this.parts.at('main'), tell: () => this.show() })
    this.phase = 'idle'
    this.turn = 0
    this.asked = new Map()
    this.next = []
    this.waits = []
    this.crashes = 0
  }
  get name() { return words.usable(this.options.voiceName) ? words.clean(this.options.voiceName) : 'Alfred' }
  get call() { return manner.call(this.options.voiceCall) }
  line(kind) { return manner.line(kind, { style: this.options.voiceStyle, call: this.call, n: this.name }) }
  get main() { return this.options.voiceKind === MAIN }
  get on() { return !!this.options.voice }
  get ready() { return this.on && this.parts.all(this.main) }
  state() {
    return {
      on: this.on, ready: this.ready, phase: this.phase, name: this.name, call: this.call, words: this.words || '', wake: !!this.options.voiceWake, main: this.main,
      need: this.parts.size(this.main), all: Object.values(PARTS).flatMap((p) => p.files).reduce((n, f) => n + f.size, 0), needs: { light: this.parts.size(false), natural: this.parts.size(true) }, getting: this.getting || null, problem: this.problem || '', devices: this.devices || null, key: this.keyWorks !== false, names: NAMES,
    }
  }
  show() { this.tell(this.state()) }
  go(phase, text) { this.phase = phase; if (text !== undefined) this.words = text; this.show() }
  // Brings everything into the state that the settings ask for. It is called at the start and after every change of them.
  async sync() {
    const wanted = this.ready
    if (!wanted) { this.close(); this.problem = ''; return this.show() }
    const same = JSON.stringify([this.name, !!this.options.voiceWake])
    if (this.ear && this.same === same) { await this.mics(); return this.show() }
    this.same = same
    try {
      await this.listen()
      await this.mics()
      if (this.options.voiceWake && this.sharp()) void this.writer().catch(() => {})
      this.warm()
    } catch (e) { this.trouble(e) }
    this.show()
  }
  // Reads the big file of the natural voice once, so that Windows has it at hand when the first answer comes. That takes no graphics memory.
  warm() {
    if (!this.main || this.read) return
    this.read = true
    const files = ['talker.gguf', 'sounds.gguf'].map((f) => path.join(this.parts.at('main'), f))
    const next = () => { const f = files.shift(); if (f && this.on) fs.createReadStream(f, { highWaterMark: 4194304 }).on('data', () => {}).on('close', next).on('error', () => {}) }
    setTimeout(next, 4000).unref?.()
  }
  // ---- downloads
  async get() {
    if (this.getting) return
    const stop = (this.stopGet = new AbortController())
    this.problem = ''
    this.getting = { label: '', done: 0, total: this.parts.size(this.main) }
    this.show()
    let last = 0
    try {
      await this.parts.fetch(this.main, stop.signal, (p) => { this.getting = p; if (Date.now() - last > 300 || p.unpack) { last = Date.now(); this.show() } })
    } catch (e) { if (!stop.signal.aborted) this.problem = e.message }
    this.getting = null
    await this.sync()
    // The page may have been closed long ago.
    if (!stop.signal.aborted && (this.problem || this.ready)) this.note(this.problem || `${this.name} is ready. ${this.options.voiceWake ? `Say "Hey ${this.name}"` : 'Press the microphone in the message box'} and ask something.`)
  }
  cancel() { this.stopGet?.abort() }
  // ---- helpers
  helper(args) {
    const child = fork(path.join(__dirname, 'ear.cjs'), args, { execPath: this.node, execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    child.on('error', () => {})
    return child
  }
  listen() {
    if (!this.ear) {
      const at = (id, f = '') => path.join(this.parts.at(id), f)
      const child = (this.ear = this.helper(['listen', this.engine, at('name'), at('ends', 'model.onnx'), path.join(this.temp, 'voice-name.txt')]))
      child.on('message', (m) => {
        if (child !== this.ear) return
        if (m.ready) { this.hears = true; for (const b of this.waits.splice(0)) child.send(b); return this.waiting?.() }
        if (m.error) return this.trouble(Error(m.error))
        void this.heard(m.sound ? { ...m, sound: Buffer.from(m.sound, 'base64') } : m).catch((e) => this.trouble(e))
      })
      child.on('exit', () => {
        if (child !== this.ear) return
        this.ear = this.same = undefined
        this.hears = false
        this.waiting?.()
        // It starts again by itself, but not forever.
        if (this.ready && ++this.crashes <= 3) setTimeout(() => void this.sync(), 1000 * this.crashes)
        else if (this.ready) this.trouble(Error('Listening stopped. Turn the voice off and on again.'))
      })
    }
    this.hears = false
    const up = new Promise((r) => { this.waiting = r })
    this.tellEar({ name: this.name, wake: !!this.options.voiceWake }, true)
    return up
  }
  // What comes in before the ear is there waits for it, so the first word is not lost.
  tellEar(m, now) {
    if (!this.ear?.connected) return
    if (now || this.hears) this.ear.send(m)
    else if (this.waits.length < 100) this.waits.push(m)
  }
  // The part that turns sound into words.
  writer() {
    clearTimeout(this.writerRest)
    // While the name is listened for, it stays at hand.
    if (!this.options.voiceWake || !this.sharp()) this.writerRest = setTimeout(() => this.pen?.child.kill(), this.rest)
    this.writerRest?.unref?.()
    if (this.pen) return this.pen.up
    const child = this.helper(['write', this.engine, this.parts.at('hear')]), open = new Map(), pen = (this.pen = { child, open, n: 0 })
    pen.up = new Promise((ok, no) => {
      child.on('message', (m) => {
        if (m.ready) return ok(pen)
        const x = open.get(m.id)
        open.delete(m.id)
        m.error ? x?.no(Error(m.error)) : x?.ok(m.text)
      })
      child.on('exit', () => {
        const e = Error('Writing down what you said did not work. Please try again.')
        if (this.pen === pen) this.pen = undefined
        no(e)
        for (const x of open.values()) x.no(e)
      })
    })
    pen.up.catch(() => {})
    return pen.up
  }
  // Hearing the name with it takes 0.7 GB of memory all the time. A PC with little memory uses the small detector alone.
  sharp() { return os.totalmem() > 11e9 }
  async write(sound) {
    const pen = await this.writer()
    return new Promise((ok, no) => { pen.open.set(++pen.n, { ok, no }); pen.child.send({ id: pen.n, sound: sound.toString('base64') }) })
  }
  // One request without the name in front. Sometimes only the name is written although more was said. Then the sound after it is written by itself.
  async request(sound, why) {
    const all = await this.write(sound), text = words.withoutName(all, this.name)
    if (why !== 'name' || /[\p{L}\p{N}]/u.test(text) || sound.length < 2.2 * 32000) return text
    return words.withoutName(await this.write(sound.subarray(1.2 * 32000)), this.name)
  }
  // ---- microphone and speaker
  async open() {
    this.sheet ??= await this.page((what, body) => this.fromPage(what, body))
    return this.sheet
  }
  // With the name on, the microphone stays open. Otherwise it is only open while somebody is being listened to.
  async mics(open = this.phase === 'listening' || !!this.meter) {
    if (!this.on) return
    const want = this.ready && this.options.voiceWake ? true : open
    if (!want && !this.sheet) return
    ;(await this.open()).send({ do: 'set', mic: want, device: this.options.voiceMic, speaker: this.options.voiceSpeaker, volume: this.options.voiceVolume / 100 })
  }
  fromPage(what, body) {
    if (what === 'sound') {
      if (this.meter) { let top = 0; const s = new Int16Array(body.buffer, body.byteOffset, body.byteLength >> 1); for (const v of s) top = Math.max(top, Math.abs(v)); this.meter(Math.min(1, top / 32768)) }
      this.tellEar({ sound: Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('base64') })
    } else if (what === 'devices') { this.devices = body; this.show() }
    else if (what === 'playing') { if (body === this.turn) { this.tellEar({ talking: true }); this.go('speaking') } }
    else if (what === 'ended') { if (body === this.turn) { this.tellEar({ talking: false }); this.quiet() } }
    else if (what === 'open') { if (this.problem) { this.problem = ''; this.show() } }
    else if (what === 'problem') this.trouble(Error(body), true)
  }
  // Without a microphone, asking for it again at once would never end. The page tries again when one is plugged in.
  trouble(e, mic = false) {
    if (e?.name === 'AbortError') return
    this.slip(e?.why ? Error(e.message + ' ' + e.why) : e)
    this.problem = e.message
    if (this.phase !== 'idle' || this.telling) this.note(e.message)
    if (this.phase === 'listening') this.tellEar({ shut: true })
    this.quiet(!mic || !this.options.voiceWake)
  }
  // ---- a talk
  // The button in the message box and the key: they begin, finish what was said, or stop the voice and listen.
  async talk() {
    if (!this.ready || this.opening) return
    if (this.phase === 'listening') return this.tellEar({ finish: true })
    this.opening = true
    try {
      this.hush()
      this.problem = ''
      this.go('listening', '')
      await this.mics(true)
      this.tellEar({ open: 'button' })
    } catch (e) { this.trouble(e) } finally { this.opening = false }
  }
  stop() {
    this.tellEar({ shut: true })
    this.hush()
    this.quiet()
  }
  // Ends what is being said at once.
  hush() {
    this.turn++
    this.abort?.abort()
    this.using = undefined
    this.telling = false
    this.next = []
    this.big.stop()
    this.tellEar({ talking: false })
    this.sheet?.send({ do: 'hush', turn: this.turn })
  }
  quiet(mics = true) {
    this.telling = false
    this.big.rest()
    this.go('idle', '')
    if (mics) void this.mics().catch(() => {})
    const next = this.next.shift()
    if (next) void this.reply(...next).catch((e) => this.trouble(e))
  }
  // What will be needed loads while the person still talks.
  early() {
    this.writer().catch(() => {})
    if (this.main && this.card()) this.big.load().catch(() => this.light().load().catch(() => {}))
    else this.light().load().catch(() => {})
  }
  light() {
    clearTimeout(this.lightRest)
    this.lightRest = setTimeout(() => { this.small?.end() }, this.rest)
    this.lightRest.unref?.()
    return (this.small ??= new LightVoice({ python: this.python, engine: this.parts.at('engine'), voices: this.parts.at('voices') }))
  }
  async heard({ what, sound, why, part, from }) {
    if (!this.ready) return
    if (what === 'wake' || what === 'stop') {
      // "Hey Alfred, stop" can be heard as both.
      if ((what === 'stop' && this.phase !== 'speaking') || Date.now() - (this.lastWake || 0) < (this.phase === 'listening' ? 1500 : 700)) return
      this.lastWake = Date.now()
      if (what === 'stop') return this.stop()
      this.hush()
      this.problem = ''
      this.go('listening', '')
      return this.tellEar({ open: 'name' })
    }
    if (what === 'maybe') {
      if (this.phase !== 'idle' || this.telling || !this.options.voiceWake || !this.sharp()) return
      const text = await this.write(sound)
      if (this.phase !== 'idle' || this.telling || !words.called(text, this.name)) return
      this.lastWake = Date.now()
      this.hush()
      this.problem = ''
      this.go('listening', '')
      return this.tellEar({ open: 'name', from, more: /[\p{L}\p{N}]/u.test(words.withoutName(text, this.name)) })
    }
    if (what === 'open') { this.early(); if (why !== 'more') this.sheet?.send({ do: 'tone' }); return }
    if (what === 'aside') {
      if (this.phase !== 'speaking') return
      const turn = this.turn, text = await this.write(sound)
      if (turn === this.turn && this.phase === 'speaking' && speech.enough(words.withoutName(text, this.name))) this.stop()
      return
    }
    if (this.phase !== 'listening') return
    if (what === 'pause') {
      const mine = (this.look = { part, done: this.request(sound, why) }), text = await mine.done
      if (this.look !== mine || this.phase !== 'listening') return
      if (!speech.unfinished(text)) this.tellEar({ whole: part })
      return this.go('listening', text)
    }
    if (what === 'nothing') return this.quiet()
    if (what !== 'said') return
    const turn = this.turn
    this.go('writing')
    const text = (await (this.look?.part === part ? this.look.done : this.request(sound, why))).trim()
    if (turn !== this.turn) return
    if (!/[\p{L}\p{N}]/u.test(text)) {
      if (why === 'more') return this.quiet()
      this.go('listening', '')
      return this.tellEar({ open: 'more' })
    }
    if (speech.enough(text)) return this.quiet()
    this.go('writing', text)
    const { sid, queued, problem } = await this.put(text)
    if (problem) this.note(problem)
    if (sid && !problem) {
      // A request that waits behind something typed: the end of that one is not its answer.
      const list = this.asked.get(sid)
      if (queued && list) list.push(text)
      else this.asked.set(sid, queued ? [null, text] : [text])
    }
    if (turn === this.turn) this.quiet()
    if (sid && !problem && !queued) this.soon(sid)
  }
  // Somebody who stands across the room cannot see that the work goes on. Once, after a while, it is said.
  soon(sid) {
    clearTimeout(this.waitLine)
    this.waitLine = setTimeout(() => {
      const list = this.asked.get(sid), text = list && list[0] !== null && this.ready && this.phase === 'idle' && !this.telling && this.line('wait')
      if (!text) return
      this.hush()
      this.telling = true
      void this.say(text).catch((e) => this.trouble(e))
    }, this.patience ?? 7000)
    this.waitLine.unref?.()
  }
  // The chat says how it goes. Only a request that was spoken gets a spoken answer.
  event(kind, sid) {
    const list = this.asked.get(sid)
    if (!list) return
    if (kind === 'start') return clearTimeout(list.late)
    const question = list[0]
    clearTimeout(this.waitLine)
    if (kind !== 'approval') {
      list.shift()
      if (!list.length) this.asked.delete(sid)
      // The next one starts at once. If it does not, it was taken back.
      else list.late = setTimeout(() => this.asked.get(sid) === list && this.asked.delete(sid), 8000)
    }
    if (question === null || !this.ready || kind === 'stop' || this.phase === 'listening' || this.phase === 'writing') return
    // Another answer is being told. This one comes after it.
    if (this.telling) return this.next.push([kind, sid, question])
    void this.reply(kind, sid, question).catch((e) => this.trouble(e))
  }
  async reply(kind, sid, question) {
    const next = this.next
    this.hush()
    Object.assign(this, { next, telling: true })
    const turn = this.turn, abort = (this.abort = new AbortController())
    // No answer takes this long. A sound device that hangs must not keep the ones behind it waiting.
    setTimeout(() => { if (turn === this.turn && this.telling) this.stop() }, 180000).unref?.()
    if (kind === 'approval') return this.say(this.line('approval'), turn)
    if (kind === 'error') return this.say(this.line('error'), turn)
    // The voice gets ready while the words are found.
    this.using = this.pick()
    const answer = await this.answer(sid)
    if (turn !== this.turn) return
    const text = await speech.spoken({ question, answer, name: this.name, style: this.options.voiceStyle, call: this.call, ask: (m, max) => this.ask(m, max, abort.signal) })
    if (turn === this.turn) await this.say(text || this.line('done'), turn)
  }
  // One answer keeps one voice from its first word to its last.
  async pick() {
    if (!this.main) return this.options.voiceKind
    try { if (!this.card()) throw 0; await this.big.load(); return MAIN } catch { return LIGHT }
  }
  // Said with the voice of the settings, sentence by sentence. A new request ends it.
  async say(text, turn = this.turn) {
    const who = await (this.using ??= this.pick()), page = await this.open()
    await this.mics()
    const send = (pcm, rate) => page.send({ do: 'play', turn, rate, sound: pcm })
    for (const [i, piece] of speech.pieces(text, who === MAIN ? 200 : 0).entries()) {
      if (turn !== this.turn) return
      const pace = new Pace(this.options.voiceSpeed), out = (pcm, rate) => { const s = pace.push(Float32Array.from(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), (x) => x / 32768)); if (s.length) send(s, rate) }
      if (who === MAIN) {
        const { end } = await this.big.say(piece, (pcm) => { if (turn === this.turn) out(pcm, 24000) })
        if (turn !== this.turn) return
        if (end !== 'ok') return this.quiet()
        send(pace.end(), 24000)
      } else {
        const r = await this.light().say(piece, who)
        if (turn !== this.turn) return
        out(r.pcm, r.rate)
        const last = pace.end()
        if (last.length) send(last, r.rate)
        // A short breath between two sentences. The natural voice makes its own.
        if (i >= 0) send(new Float32Array(Math.round(r.rate * 0.12)), r.rate)
      }
    }
    page.send({ do: 'last', turn })
  }
  // Settings: how it sounds, and whether the microphone hears something.
  async sample() {
    if (!this.ready) return
    this.hush()
    await this.say(this.line('hello')).catch((e) => this.trouble(e))
  }
  async test(on) {
    clearTimeout(this.meterEnd)
    this.meter = on || undefined
    if (on) { this.meterEnd = setTimeout(() => void this.test(), 60000); this.meterEnd.unref?.() }
    await this.mics().catch((e) => this.trouble(e))
  }
  async list() { if (this.on) (await this.open()).send({ do: 'devices' }) }
  // ---- the graphics card belongs to the model first
  held() { return this.big.state !== 'free' }
  speaking() { return this.phase === 'speaking' || this.big.jobs.size > 0 }
  async leave() { if (this.speaking()) this.stop(); await this.big.free() }
  close() {
    this.stopGet?.abort()
    this.turn++
    this.abort?.abort()
    this.asked.clear()
    const { ear, pen, small, sheet } = this
    this.ear = this.pen = this.small = this.sheet = this.same = this.using = this.look = this.meter = undefined
    this.hears = this.read = false
    this.waits = []
    this.crashes = 0
    this.waiting?.()
    for (const t of [this.writerRest, this.lightRest, this.meterEnd, this.waitLine]) clearTimeout(t)
    ear?.kill()
    pen?.child.kill()
    small?.end()
    sheet?.close()
    this.big.kill()
    this.phase = 'idle'
    this.words = ''
  }
}
module.exports = { Voice, MAIN, NAMES }
