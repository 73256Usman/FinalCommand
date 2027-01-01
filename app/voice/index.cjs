'use strict'
// Talking with the app. A request is spoken, written into the message box and sent like a typed one. The answer is then
// told aloud in a few sentences. Nothing of this is loaded, and no microphone is opened, while the voice is off.
const os = require('node:os'), path = require('node:path'), fs = require('node:fs'), { fork } = require('node:child_process')
const { Parts, list: PARTS } = require('./parts.cjs'), words = require('./words.cjs'), speech = require('./spoken.cjs'), manner = require('./manner.cjs'), { Pace } = require('./pace.cjs')
const { CardVoice } = require('./card.cjs'), { LightVoice, NAMES } = require('./light.cjs'), { Tone } = require('./turn.cjs'), { Flow } = require('./flow.cjs'), { Diary } = require('./diary.cjs'), { Lines } = require('./lines.cjs')
// With less than LOW of the memory free, the parts that only wait for a call are let go. They take up to 2 GB themselves, so they come back when BACK is free. BIG: see sharp.
const MAIN = 'natural', LIGHT = 'Hugh', REST = 600000, BIG = 11e9, LOW = 3e9, BACK = LOW + 2e9
// After this long without a word of the answer one sentence says that the work goes on, and after STILL one more. While the model is still on its way it
// comes after QUICK. The voice of the graphics card gets SOON to be there, and LATER once somebody has heard it in this answer.
// HOLD and SPARE: see gather. NEAR: so long before the end of what is being said comes the hint at a window. LEFT: so long the last words of the voice can still be on their way from the speaker to the microphone.
const SILENT = 3500, STILL = 10000, QUICK = 600, SOON = 1200, LATER = 4000, EARLY = 4000, LEFT = 700, HOLD = 900, SPARE = 1200, NEAR = 250, PAUSE = 2500, THOUGHT = 48
// Steps that only look at something. They can be stopped and done again. After any other step something may have changed already.
const LOOKS = /^(?:read|read_image|read_document|inspect_table|glob|grep|repo_map|this_pc|research_web|web_search|web_fetch|check_python|todo_write|more_tools|ask_user_question|list_\w+)$/
// How near two voices are, from -1 to 1. The same person comes to 0.25 in 98 of 100 short sentences, somebody else in 5 to 8 (docs/voice/README.md).
const alike = (a, b) => { let d = 0, p = 0, q = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; p += a[i] * a[i]; q += b[i] * b[i] } return d / Math.sqrt(p * q || 1) }
const SAME = 0.25
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim()
// The part that writes words down and the light voice leave the memory after ten minutes without a word.
// The light voices speak at another rate than the part that writes.
function slower(pcm, rate) {
  const from = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), n = Math.floor((from.length * 16000) / rate), out = Buffer.alloc((n + 8000) * 2)
  for (let i = 0; i < n; i++) { const x = (i * rate) / 16000, k = Math.floor(x); out.writeInt16LE(Math.round(from[k] + ((from[k + 1] ?? from[k]) - from[k]) * (x - k)), (i + 4000) * 2) }
  return out
}
class Voice {
  // options: the settings of the app. page: opens the hidden page that has the microphone and the speaker.
  // put: writes a request into the open chat and sends it. halt: ends what a chat is writing. answer: the last answer of a chat. ask: one short question to the model.
  // record: gets the times of each talk, see diary.cjs. soon: gets the words that are most likely the whole request, a moment before they are sent.
  // rouse: brings a model back that has left the memory, and is done when it is there. Nothing: it is there. calm: does the model rest? store: a folder for
  // the sentences that are known by heart.
  constructor({ root, dir, temp, node, python, engine, options, page, put, halt = () => {}, answer, ask, soon = () => {}, rouse = () => {}, calm = () => true, store, record = () => {}, save = () => {}, tell = () => {}, note = () => {}, slip = () => {}, card = () => true, parts, rest = REST }) {
    Object.assign(this, { root, dir, temp, node, python, engine, options, page, put, halt, answer, ask, soon, rouse, calm, save, tell, note, slip, card, rest })
    this.parts = parts || new Parts(dir, { python })
    this.big = new CardVoice({ app: root, files: this.parts.at('main'), tell: () => this.show() })
    if (store) this.kept = new Lines(store, { of: () => this.big.mark(), good: (line, got) => { const own = this.call ? line.replace(', ' + this.call, '') : line; return speech.heard(own, got) >= 0.8 && speech.count(got) <= speech.count(line) + 2 } })
    this.phase = 'idle'
    this.turn = 0
    this.asked = new Map()
    this.next = []
    this.waits = []
    this.crashes = 0
    this.sure = ['']
    this.diary = new Diary(record)
    // What the chats are writing right now, and which of their ends mean nothing any more.
    this.live = new Map()
    this.ending = new Set()
    this.mine = new Set()
    this.fed = 0
  }
  // The talk goes on after an answer, and the person can talk over the voice.
  get flows() { return this.options.voiceFlow !== false }
  get name() { return words.usable(this.options.voiceName) ? words.clean(this.options.voiceName) : 'Alfred' }
  // Other ways in which the name was written when it was said aloud. They belong to one name only.
  get also() { const [name, list = ''] = String(this.options.voiceSounds || '').split(':'); return name === this.name ? list.split('|').filter(Boolean) : [] }
  remember(list) { this.options.voiceSounds = `${this.name}:${[...new Set(list)].slice(0, 6).join('|')}`; this.save() }
  get call() { return manner.call(this.options.voiceCall) }
  line(kind, n = this.name) { return manner.line(kind, { style: this.options.voiceStyle, call: this.call, n }) }
  get main() { return this.options.voiceKind === MAIN }
  get on() { return !!this.options.voice }
  get ready() { return this.on && this.parts.all(this.main) }
  state() {
    return {
      on: this.on, ready: this.ready, phase: this.phase, name: this.name, call: this.call, words: this.words || '', wake: !!this.options.voiceWake, main: this.main,
      need: this.parts.size(this.main), all: Object.values(PARTS).flatMap((p) => p.files).reduce((n, f) => n + f.size, 0), needs: { light: this.parts.size(false), natural: this.parts.size(true) }, getting: this.getting || null, teaching: this.teaching?.left || 0, problem: this.problem || '', devices: this.devices || null, key: this.keyWorks !== false, names: NAMES,
    }
  }
  show() { this.tell(this.state()) }
  go(phase, text) { this.phase = phase; if (text !== undefined) this.words = text; this.show() }
  // Brings everything into the state that the settings ask for. It is called at the start and after every change of them.
  async sync() {
    const wanted = this.ready
    if (!wanted) { this.close(); this.problem = ''; return this.show() }
    const same = JSON.stringify([this.name, !!this.options.voiceWake, this.also])
    if (this.ear && this.same === same) { await this.mics(); return this.show() }
    this.same = same
    try {
      await this.listen()
      await this.mics()
      if (this.same !== same) return
      this.room()
      if (this.options.voiceWake && this.sharp()) this.ahead()
      this.warm()
      void this.learn().catch(() => {})
      if (!this.getting && this.parts.size(this.main) && !this.extra) this.extra = this.parts.fetch(this.main).catch(() => {}).finally(() => { setTimeout(() => { this.extra = undefined }, 3600000).unref?.() })
    } catch (e) { this.trouble(e) }
    this.show()
  }
  // Reads the big file of the natural voice once, so that Windows has it at hand when the first answer comes. That takes no graphics memory.
  warm() {
    if (!this.main || this.read || this.tight) return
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
    this.tellEar({ name: this.name, wake: !!this.options.voiceWake, also: this.also, hints: os.totalmem() > BIG }, true)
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
  // Hearing the name with it takes 0.7 GB of memory all the time. A PC with little memory uses the small detector alone, and so does every other one while its memory is short.
  sharp() { return os.totalmem() > BIG && !this.tight }
  // Loads what turns sound into words and what hears the end of a request.
  ahead() { void this.writer().catch(() => {}); if (this.parts.ready?.('turn')) void this.tone(Buffer.alloc(3200)) }
  // Other programs can need the memory at any time, so it is looked at every minute. What only waits for a call goes when little is left and nobody has called for a while.
  room() {
    clearTimeout(this.roomNext)
    if (!this.ear || !this.options.voiceWake || os.totalmem() <= BIG) return
    const free = os.freemem()
    if (this.tight && free > BACK) { this.tight = false; this.ahead(); this.warm(); void this.learn().catch(() => {}) }
    else if (!this.tight && free < LOW && this.phase === 'idle' && !this.pen?.open.size && Date.now() - (this.calledAt || 0) > this.rest) { this.tight = true; this.pen?.child.kill(); this.pen = undefined; this.toner?.end() }
    this.roomNext = setTimeout(() => this.room(), this.rest / 10)
    this.roomNext.unref?.()
  }
  async write(sound, who) {
    const pen = await this.writer()
    return new Promise((ok, no) => { pen.open.set(++pen.n, { ok, no }); pen.child.send({ id: pen.n, sound: sound.toString('base64'), ...(who && { who }) }) })
  }
  // ---- whose voice it is
  // While he listens without the name, a TV or somebody else in the room could be taken for the person. So the voice is compared with the one
  // that asked before. It is a list of 256 numbers that no sound can be made from, and it is only kept in memory, until the next call by name.
  async voice(sound) {
    if (!this.flows || !this.parts.ready?.('who')) return
    const v = await this.write(sound, path.join(this.parts.at('who'), 'model.onnx')).catch(() => {})
    return Array.isArray(v) ? v : undefined
  }
  // Yes, no, or undefined when there was too little to tell.
  async his(sound) {
    const v = this.caller && (await this.voice(sound))
    return v && this.caller ? alike(v, this.caller) >= SAME : undefined
  }
  async learnVoice(sound, why) {
    const v = await this.voice(sound), old = this.caller
    if (v && (!old || why !== 'again' || alike(v, old) > 0.35)) this.caller = old ? old.map((x, i) => x + v[i]) : v
  }
  // One request without the name in front. Sometimes only the name is written although more was said. Then the sound after it is written by itself.
  // "Cuts" is how many parts of a long request are written down for good. They stand in front.
  async request(sound, why, cuts = 0) {
    const all = this.without(await this.write(sound), cuts), before = this.sure[cuts] || ''
    if (before) return speech.glue(before, all)
    const mine = (t) => words.withoutName(t, this.name, this.also, why === 'name'), text = mine(all), count = (t) => t.split(/\s+/).length
    // One word right behind the name, such as "uh", or a name that was written badly, is not a request yet. "Stop" is.
    if (why === 'name' && sound.length < 2.5 * 32000 && (count(text) < 2 || count(all.trim()) <= 1 + count(this.name)) && !speech.enough(text)) return ''
    if (why !== 'name' || /[\p{L}\p{N}]/u.test(text) || sound.length < 2.2 * 32000) return text
    return words.withoutName(await this.write(sound.subarray(1.2 * 32000)), this.name, this.also)
  }
  // The microphone hears the speaker too. What the voice itself has just said is no part of the request, wherever the person came in.
  without(text, cuts = 0) {
    const { spoke } = this
    if (cuts || !spoke) return text
    const more = speech.person(text, spoke.said, spoke.back)
    if (!spoke.mixed) return more
    // The sound only gets longer. When most of the words are gone again, the voice was louder in it, and what was understood before is right.
    return speech.count(more) < speech.count(spoke.more) * 0.6 ? spoke.more : (spoke.more = more)
  }
  // How it sounds, from 0, it goes on, to 1, it is over.
  tone(sound) {
    const file = path.join(this.parts.at('turn'), 'model.onnx')
    if (!this.parts.ready?.('turn')) return
    clearTimeout(this.tonerRest)
    // It stays as long as the part that writes. Loading it takes longer than the first pause of a talk.
    if (!this.options.voiceWake || !this.sharp()) this.tonerRest = setTimeout(() => this.toner?.end(), this.rest)
    this.tonerRest?.unref?.()
    return (this.toner ??= new Tone({ python: this.python, file })).ask(sound)
  }
  // Words that came together are shown one after the other.
  reveal(text) {
    if (!text) return
    this.typing = {}
    const mine = this.typing, all = text.split(' '), old = (this.words || '').split(' ').filter(Boolean)
    let n = 0
    while (n < old.length && n < all.length && words.same(old[n], all[n])) n++
    // A word that was only corrected takes the place of the old one at once.
    n = Math.max(n, Math.min(old.length, all.length))
    const each = Math.min(80, 320 / Math.max(1, all.length - n)), step = () => {
      if (this.typing !== mine || this.phase !== 'listening') return
      this.go('listening', all.slice(0, ++n).join(' '))
      if (n < all.length) this.later(step, each)
    }
    if (n === all.length) n--
    step()
  }
  later(f, ms) { setTimeout(f, ms).unref?.() }
  // ---- the sound of a name
  // Speech to text writes most names in its own way. The light voices say the new name once, and what is written then counts as the name too.
  async learn() {
    const name = this.name
    if (!this.options.voiceWake || !this.sharp() || String(this.options.voiceSounds || '').split(':')[0] === name || this.learning === name) return
    this.learning = name
    const seen = new Map()
    try {
      for (const voice of NAMES) for (const more of ['.', ', what time is it?']) {
        const { pcm, rate } = await this.light().say(`Hey ${name}${more}`, voice)
        // A person comes first.
        while (this.phase !== 'idle' || this.telling) { await new Promise((r) => this.later(r, 500)); if (!this.ready) return }
        const text = words.spelling((await this.write(slower(pcm, rate))).replace(/[,.]? ?what time is it\W*$/i, ''), name)
        if (name !== this.name || !this.ready) return
        if (text) seen.set(text, (seen.get(text) || 0) + 1)
      }
      this.remember([...this.also, ...[...seen].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t)])
    } finally { if (this.learning === name) this.learning = undefined }
    if (this.also.length) await this.sync()
  }
  // The person says the name three times, the way they say it.
  async teach() {
    if (!this.ready || this.opening) return
    if (this.teaching || this.phase !== 'idle') return this.stop()
    await this.talk()
    if (this.phase === 'listening') { this.teaching = { left: 3, list: [] }; this.show() }
  }
  async taught(what, { sound, part }) {
    const t = this.teaching
    if (what === 'pause') return this.tellEar({ ends: part, after: 0.5 })
    if (what === 'nothing') { this.teaching = undefined; this.note('Nothing was heard. Please try again.'); return this.quiet() }
    if (what !== 'said') return
    const text = await this.write(sound)
    if (this.teaching !== t) return
    t.list.push(words.spelling(text, this.name))
    if (--t.left) { this.show(); return this.tellEar({ open: 'button' }) }
    this.teaching = undefined
    this.remember([...t.list.filter(Boolean), ...this.also])
    this.quiet()
    this.note(`Thank you. "Hey ${this.name}" is now known the way you say it.`)
    await this.sync()
  }
  // ---- microphone and speaker
  async open() {
    this.sheet ??= await this.page((what, body) => this.fromPage(what, body))
    return this.sheet
  }
  // With the name on, the microphone stays open. Otherwise it is only open while somebody is being listened to.
  async mics(open = this.phase === 'listening' || !!this.meter || (this.flows && (!!this.carried || this.phase === 'speaking'))) {
    if (!this.on) return
    const want = this.ready && this.options.voiceWake ? true : open
    if (!want && !this.sheet) return
    ;(await this.open()).send({ do: 'set', mic: want, device: this.options.voiceMic, speaker: this.options.voiceSpeaker, volume: this.options.voiceVolume / 100 })
  }
  fromPage(what, body) {
    if (what === 'sound') {
      let top = 0
      for (const v of new Int16Array(body.buffer, body.byteOffset, body.byteLength >> 1)) top = Math.max(top, Math.abs(v))
      this.meter?.(Math.min(1, top / 32768))
      this.fed += body.byteLength / 32000
      this.diary.hear(top / 32768, body.byteLength / 32000)
      this.tellEar({ sound: Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('base64') })
    } else if (what === 'devices') { this.devices = body; this.show() }
    else if (what === 'playing') { if (body === this.turn) { this.diary.mark('sound'); this.go('speaking'); if (this.now) this.now.heard ??= Date.now(); this.tellEar({ talking: true, going: this.person && !!this.carried }); this.shutCarry(); void this.mics().catch(() => {}) } }
    // Nothing more to say for the moment, while the work goes on.
    else if (what === 'dry') { if (body === this.turn && this.now && this.phase === 'speaking') { this.tellEar({ talking: false }); this.go('thinking', ''); this.reopen(); void this.mics().catch(() => {}) } }
    else if (what === 'ended') { if (body === this.turn) { this.tellEar({ talking: false }); this.again() } }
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
      this.cut()
      this.hush()
      this.problem = ''
      this.go('listening', '')
      await this.mics(true)
      this.tellEar({ open: 'button' })
    } catch (e) { this.trouble(e) } finally { this.opening = false }
  }
  stop() {
    this.tellEar({ shut: true })
    // Whoever says stop does not want to hear the rest either.
    const list = this.asked.get(this.now?.sid)
    if (list) list[0] = null
    this.hush()
    this.diary.end('stopped')
    this.quiet()
  }
  fresh() { this.sure = ['']; this.full = ''; this.breath = 0; this.look = this.grew = this.others = undefined }
  // Ends what is being said at once.
  hush() {
    this.fresh()
    this.spoke = undefined
    this.till = 0
    this.turn++
    this.abort?.abort()
    // An answer that was cut off is not told again from its beginning.
    const list = this.now?.said && this.asked.get(this.now.sid)
    if (list) list[0] = null
    this.now?.wake?.()
    if (this.now) this.diary.end(this.now.said ? 'talked over' : 'called again')
    this.using = this.teaching = this.now = this.carried = undefined
    this.person = false
    this.telling = false
    this.next = []
    this.big.stop()
    this.tellEar({ talking: false })
    this.sheet?.send({ do: 'hush', turn: this.turn })
  }
  quiet(mics = true) {
    this.telling = this.talking = false
    this.first = ''
    this.now = this.carried = undefined
    this.over = ''
    this.big.rest()
    this.go('idle', '')
    if (mics) void this.mics().catch(() => {})
    const next = this.next.shift()
    if (next) return void this.reply(...next).catch((e) => this.trouble(e))
    if (this.kept) this.later(() => void this.rehearse().catch(() => {}), PAUSE)
  }
  // What will be needed loads while the person still talks.
  early() {
    this.calledAt = Date.now()
    this.ahead()
    const big = () => { if (this.main && this.card()) this.big.load().catch(() => {}) }
    big()
    // After ten quiet minutes the model has left the card, and it takes seconds to come back. The natural voice goes there behind it.
    const up = this.rouse()
    if (up) { this.waking = up; void up.catch(() => {}).then(() => { if (this.waking === up) this.waking = undefined; if (this.phase !== 'idle' || this.telling) big() }) }
    // It also stands by for the natural voice, when that finds no room or takes too long.
    this.light().load().catch(() => {})
  }
  // Is this sentence there as sound, in the natural voice? An answer that began with the light voice stays with it.
  knows(text) { return this.main && !!this.kept?.has(text) }
  async owns(text) { return this.knows(text) && (!this.using || (await this.using) === MAIN) }
  // The natural voice makes the sentences that it knows by heart in a quiet moment after a talk, while it is still on the card.
  async rehearse() {
    const free = () => this.main && this.phase === 'idle' && !this.telling && this.big.state === 'ready' && this.calm()
    if (!this.kept || this.kept.busy || !free()) return
    try {
      await this.kept.make(manner.fixed({ style: this.options.voiceStyle, call: this.call }), {
        free, hears: (pcm) => this.write(slower(pcm, 24000)),
        say: async (text) => { const all = [], { end } = await this.big.say(text, (b) => all.push(b)); return end === 'ok' && Buffer.concat(all) },
      })
    } finally { if (this.phase === 'idle' && !this.telling) this.big.rest() }
  }
  light() {
    clearTimeout(this.lightRest)
    this.lightRest = setTimeout(() => { this.small?.end() }, this.rest)
    this.lightRest.unref?.()
    return (this.small ??= new LightVoice({ python: this.python, engine: this.parts.at('engine'), voices: this.parts.at('voices') }))
  }
  async heard({ what, sound, why, part, from, near, inside, last, tail, live, clock, level, length = (sound?.length || 0) / 2, cuts = 0 }) {
    if (!this.ready) return
    // How far the ear is behind the microphone, in milliseconds.
    if (clock) this.diary.most('behind', Math.round((this.fed - clock) * 1000))
    if (this.teaching && what !== 'open') return what === 'wake' || what === 'stop' ? undefined : this.taught(what, { sound, part })
    if (what === 'wake' || what === 'stop') {
      // "Hey Alfred, stop" can be heard as both.
      if ((what === 'stop' && this.phase !== 'speaking') || Date.now() - (this.lastWake || 0) < (this.phase === 'listening' ? 1500 : 700)) return
      this.lastWake = Date.now()
      if (what === 'stop') return this.stop()
      this.cut()
      this.hush()
      this.problem = ''
      this.go('listening', '')
      return this.tellEar({ open: 'name' })
    }
    if (what === 'maybe') {
      const free = () => (this.phase === 'idle' && !this.telling) || this.phase === 'thinking'
      if (this.diary.tally && last) this.diary.tally.calls++
      if (!free() || !this.options.voiceWake || !this.sharp()) return
      // The first look comes early. When there is no time for it, the second one is enough.
      if (!last && this.pen?.open.size) return
      let text = await this.write(sound)
      if (inside) text = words.since(text, this.name, this.also)
      // A name that is written differently counts when the detector heard it as well.
      if (!free()) return
      if (words.called(text, this.name, this.also) >= (near && !inside ? 1 : 2)) return this.wake(text, from)
      // The detector heard the name and the words did not. If the person meant it, this line shows how close it was.
      const { miss } = words.find(text, this.name, this.also)
      if (last && (near || miss < 0.5)) this.missed(near, miss)
      return
    }
    if (what === 'open') {
      this.early()
      if (why === 'on') return
      this.fresh()
      if (this.first) this.sure = [this.first]
      // Who calls by name or presses the button is the person from now on. After an answer it has to be the same voice.
      if (why === 'name' || why === 'button') this.caller = undefined
      this.known = why !== 'again' || !!this.spoke?.mixed
      if (why !== 'more') this.diary.begin(why, { fed: this.fed, ...(this.first && { joined: 1 }) })
      this.first = ''
      if (why === 'name' || why === 'button') this.sheet?.send({ do: 'tone' })
      return
    }
    if (what === 'begin') {
      this.person = true
      // The voice is over for a while, so what comes now is somebody who takes up its words: "The full text, please."
      if (Date.now() > this.spoke?.until) this.spoke = undefined
      return this.diary.mark('voice')
    }
    if (why === 'on' && this.phase !== 'listening') return this.goesOn({ what, sound, part, cuts })
    if (what === 'aside') {
      if (this.phase !== 'speaking' || (live && this.pen?.open.size)) return
      const turn = this.turn, text = await this.write(sound), all = words.withoutName(text, this.name, this.also), told = this.now?.told || '', more = speech.person(all, told, true)
      if (turn !== this.turn || this.phase !== 'speaking') return
      if (speech.enough(more)) {
        if (!this.flows || !this.now) return this.stop()
        // Silent at once. The ear stays open for the rest of the breath: "Stop. How many files were clean?"
        const list = this.asked.get(this.now.sid)
        if (list) list[0] = null
        return this.wake(more, from, 'again', '', { said: told, back: !all.endsWith(more), more, mixed: more !== all.trim() })
      }
      if (this.options.voiceWake && words.called(text, this.name, this.also) === 2) return this.wake(text, from)
      // Talking over the answer. What the microphone hears of the voice itself, and a "yeah" of somebody who listens, do not count.
      if (!this.flows || !this.now || speech.nod(more) || speech.hesitates(more) || speech.count(more) < (live ? 3 : 2)) return
      // It is looked at again when the sentence is longer.
      // Where the voice can be heard in it as well, the sound is not like the person, and the words have to do.
      if ((more === all.trim() && (await this.his(sound)) === false) || turn !== this.turn || this.phase !== 'speaking') return
      // Into the first words of the answer: the person was not done yet, so both parts are one request. When something was already done, they are not.
      const s = this.now
      return this.wake(more, from, 'again', s.heard && Date.now() - s.heard < EARLY && !this.live.get(s.sid)?.tool ? s.question : '', { said: told, back: !all.endsWith(more), more, mixed: more !== all.trim() })
    }
    if (this.phase !== 'listening') return
    if (what === 'sofar') {
      // The words of a moment ago are worth nothing, so this never waits in line.
      if (this.pen?.open.size || Date.now() < this.breath) return
      const turn = this.turn, began = Date.now(), had = this.full || '', heard = tail ? await this.write(sound) : await this.request(sound, why, cuts)
      // A slow PC gets as much time to rest as it needed.
      this.breath = 2 * Date.now() - began
      if (turn !== this.turn || this.phase !== 'listening' || this.look?.newer(cuts, length)) return
      const text = tail ? words.joined(had, heard) : heard
      if (!this.known) {
        const his = await this.his(sound)
        if (turn !== this.turn || this.phase !== 'listening') return
        // Somebody else, or a TV. When it goes on and on, he stops listening. Then the name calls him again.
        if (his === false) return length - (this.others ??= length) > 3 * 16000 ? this.other() : undefined
        this.known = his === true
      }
      if (!text) return this.tellEar({ full: true })
      this.full = text
      // Music and noise sound like somebody who never stops. When no new word comes for a while, the request is over.
      if (this.grew?.text !== text || this.grew.cuts !== cuts) this.grew = { text, cuts, at: length }
      else if (length - this.grew.at > 4 * 16000) return this.tellEar({ finish: true })
      // The last word was cut in the middle more often than not. It is shown when it comes a second time.
      const now = text.split(' '), was = had.split(' ')
      return this.reveal((words.same(was[now.length - 1], now.at(-1)) ? now : now.slice(0, -1)).join(' '))
    }
    if (what === 'pause') {
      const began = Date.now(), mine = (this.look = { part, done: this.request(sound, why, cuts), newer: (c, n) => c < cuts || (c === cuts && n <= length) }), tone = this.tone(sound), text = await mine.done
      if (this.look !== mine || this.phase !== 'listening') return
      if (!text && why === 'name' && !cuts) return this.tellEar({ empty: part })
      // The last words of the voice itself can still be in the room.
      if (!text && why === 'again' && !cuts && this.spoke) return this.tellEar({ empty: part, drop: true })
      if (!this.known) {
        const his = await this.his(sound)
        if (this.look !== mine || this.phase !== 'listening') return
        if (his === false) { this.full = ''; this.others = undefined; this.go('listening', ''); this.diary.add('others', speech.count(text)); return this.tellEar({ empty: part, drop: true }) }
        this.known = his === true
      }
      this.full = text
      this.reveal(text)
      const over = await tone, after = speech.patience(text, over, why === 'again' && !this.sure[0])
      this.tellEar({ ends: part, after })
      if (text && after < 1.5) this.soon(why === 'again' ? speech.onward(text) : text)
      this.diary.add('pauses', { at: Math.round((length / 16000) * 10) / 10, words: speech.count(text), ...(over !== undefined && { over: Math.round(over * 100) / 100 }), wait: after, took: Date.now() - began, level })
      // A long request is not written again and again from its beginning. It is only divided where a sentence ends.
      if (sound.length > (/[.!?]$/.test(text) ? 10 : 25) * 32000) { this.sure = [...this.sure.slice(0, cuts + 1), text]; this.tellEar({ cut: part }) }
      return
    }
    if (what === 'nothing') { this.diary.end('nothing'); return this.quiet() }
    if (what !== 'said') return
    const turn = this.turn, asks = /\?\W*$/.test(this.said || '')
    // When the last word was over. All the waiting counts from there.
    this.diary.set({ lastWord: Date.now() - Math.max(0, Math.round((clock ? this.fed - part : 0) * 1000)), level, lost: this.lost() })
    this.go('writing')
    const text = (await (this.look?.part === part ? this.look.done : this.request(sound, why, cuts))).trim()
    if (turn !== this.turn) return
    // "Um" was no request. After a click or the name there is one more moment for it.
    if (!/[\p{L}\p{N}]/u.test(text)) {
      if (why === 'more' || why === 'again') { this.diary.end('empty'); return this.quiet() }
      this.go('listening', '')
      return this.tellEar({ open: 'more' })
    }
    // The talk is over: nothing of this is a question to the chat.
    if (speech.enough(text) || (speech.hesitates(text) && !speech.nod(text)) || (why === 'again' && (speech.bye(text) || (speech.nod(text) && !asks)))) { this.diary.end('no request'); return this.quiet() }
    void this.learnVoice(sound, why)
    return this.send(why === 'again' ? speech.onward(text) : text)
  }
  other() { this.tellEar({ shut: true }); this.diary.end('somebody else'); return this.quiet() }
  // Into the chat with it. The answer is told from its first sentence on.
  async send(text) {
    const turn = this.turn, over = !!this.over, all = speech.reads(text), l = all && this.live.get(this.over)
    if (l || (all && this.last)) this.diary.set({ text, over: over || undefined })
    // It is still being written. Then it is told once more from its beginning, and this time in full.
    if (l) {
      const sid = this.over
      this.over = ''
      l.flow.anew()
      l.out = l.flow.push('')
      return this.story(sid, text)
    }
    if (all && this.last) return this.recite(all)
    this.end(this.over)
    this.over = ''
    this.go('writing', text)
    this.mine.add(flat(text))
    if (this.mine.size > 200) this.mine.delete(this.mine.values().next().value)
    this.sending = true
    this.sends = text
    this.diary.set({ text, over: over || undefined })
    this.diary.mark('sent')
    const { sid, queued, problem } = await this.put(text, over).finally(() => { this.sending = false })
    this.diary.mark('put')
    if (problem) { this.note(problem); this.diary.set({ problem }) }
    const good = sid && !problem
    if (good) {
      // A request that waits behind something typed: the end of that one is not its answer.
      const list = this.asked.get(sid)
      if (queued && list) list.push(text)
      else this.asked.set(sid, queued ? [null, text] : [text])
    }
    if (turn !== this.turn) return
    if (good && !queued) {
      this.story(sid, text)
      // Something quick, such as opening a program, can be over before the message box is empty.
      const { ended } = this.live.get(sid) || {}
      return ended && this.event(ended, sid)
    }
    this.diary.end(problem ? 'problem' : queued ? 'waits in line' : 'no chat')
    this.quiet()
  }
  // How many milliseconds of sound never came, from the opening of the ear to the last word.
  lost() { const x = this.diary.x; return x?.voice ? Math.max(0, Math.round(Date.now() - x.from - (this.fed - x.fed) * 1000)) : undefined }
  missed(near, miss) { this.diary.write({ ts: new Date().toISOString(), end: 'name not sure', near: !!near, miss: Math.round(miss * 100) / 100 }) }
  // ---- the person goes on after the request was sent
  async goesOn({ what, sound, part, cuts }) {
    const c = this.carried
    if (what === 'nothing' || what === 'said') { this.person = false; if (c && this.phase === 'thinking') this.shutCarry(); return }
    if (!c || (what === 'sofar' && this.pen?.open.size)) return
    const text = this.without(words.withoutName(await this.write(sound), this.name, this.also))
    if (c !== this.carried || this.phase !== 'thinking') return
    // A cough, music or an "um" changes nothing.
    if (!/\p{L}{2}|\d/u.test(text) || speech.hesitates(text) || speech.nod(text) || speech.count(text) < 2 + (what === 'sofar')) {
      if (what === 'pause') { if (speech.hesitates(text)) return this.tellEar({ ends: part, after: 5 }); this.person = false; this.tellEar({ empty: part }) }
      return
    }
    if (speech.enough(text)) return this.stop()
    if ((await this.his(sound)) === false) { if (what === 'pause') { this.person = false; this.tellEar({ empty: part, drop: true }) } return }
    if (c !== this.carried || this.phase !== 'thinking') return
    // The chat has only begun to think: it stops, and both parts become one request. When it is at work already, the words are a request of their own.
    const one = !this.live.get(c.sid)?.tool
    if (!one) this.diary.begin('more', { fed: this.fed, voice: Date.now() })
    // It is still the same talk, so its times go on.
    const times = this.diary.x, { spoke } = this
    this.diary.x = undefined
    this.cut()
    this.hush()
    this.spoke = spoke
    if (one) { this.end(c.sid); this.sure = [c.text] }
    this.diary.x = times
    if (one && times) { times.joined = (times.joined || 0) + 1; for (const k of ['sent', 'put', 'start', 'word', 'sentence', 'tell', 'lastWord']) delete times[k] }
    this.full = one ? speech.glue(c.text, text) : text
    this.go('listening', this.full)
    this.talking = this.known = true
    if (what === 'pause') return this.heard({ what, sound, part, why: 'on', cuts })
  }
  // Somebody talks while an answer is on its way. If it is only being written, it makes room for the next request. Real work goes on.
  cut() {
    const sid = this.now?.sid
    if (sid && this.asked.has(sid) && !this.live.get(sid)?.tool) this.over = sid
  }
  // Ends an answer that nobody waits for any more. Its end is no news then.
  end(sid) {
    const list = this.asked.get(sid)
    if (!list) return
    list.shift()
    if (!list.length) this.asked.delete(sid)
    const l = this.live.get(sid)
    if (l) { l.dead = true; l.looks = l.alarm = false }
    this.ending.add(sid)
    void this.halt(sid)
  }
  // Behind "One moment" the person can still go on with the request, as before it.
  reopen() {
    const s = this.now
    if (!this.flows || s.waited || !s.question) return
    this.spoke = { said: s.told, until: Date.now() + LEFT }
    this.carried = { sid: s.sid, text: s.question }
    this.tellEar({ open: 'on' })
  }
  shutCarry() { if (!this.carried) return; this.carried = undefined; this.person = false; if (this.phase !== 'speaking') this.tellEar({ shut: true }); void this.mics().catch(() => {}) }
  // The name stood in the words, and maybe a request behind it.
  // "First" is what the person had asked when they went on.
  // "Spoke": what the voice was saying when they began.
  wake(text, from, why = 'name', first = '', spoke) {
    const more = words.withoutName(text, this.name, this.also, why === 'name'), talked = /[\p{L}\p{N}]/u.test(more)
    this.lastWake = Date.now()
    this.cut()
    this.hush()
    this.spoke = spoke
    // Whoever wants to hear all of an answer wants it written to its end as well.
    // Stop is said to the voice. The chat still writes its answer to the end.
    if (this.over && why === 'again' && !speech.reads(more) && !speech.enough(more)) this.end(this.over)
    this.problem = ''
    this.go('listening', '')
    this.first = first
    if (talked) this.reveal(first ? speech.glue(first, more) : more)
    this.tellEar({ open: why, from, more: talked })
  }
  // ---- the answer
  // The provider asks before each step of an answer whether somebody wants to hear its words while they are written.
  follow(sid) {
    const l = this.ready && this.live.get(sid)
    if (!l) return
    l.flow.step()
    l.first = undefined
    l.due = l.held.splice(0)
    l.sure = false
    return (x) => this.word(l, x)
  }
  // "Milk has been added to your notes" is written first, and the step that adds it comes behind it. So such a sentence and what follows it wait until the
  // step is over, and are "due" in the next one if it has worked. Seen in a test: it was heard, and then came the question for permission. A story that is
  // read to its end goes on. "It remains at 30, as it was already set" waits as well: heard on a real PC, and then the app asked once more and the change was made after all.
  heed(l, list) { for (const s of list) if (!l.sure && (l.held.length || (l.flow.wish && !l.flow.all && (speech.claims(s, l.flow.wish) || speech.stays(s))))) { l.held.push(s); l.flow.unsaid([s]) } else l.out.push(s) }
  word(l, x) {
    if (l.dead) return
    if (x.text) {
      this.diary.mark('word'); l.first ??= Date.now(); this.heed(l, l.flow.push(x.text))
      // More of the answer stands below it, so no step comes any more.
      if (l.held.length && !l.held.some(speech.stays) && speech.opened(l.flow.text).over) l.out.push(...l.flow.late(l.held.splice(0), true))
    }
    // What stands before a tool is one sentence such as "Let me look". More of it is not worth telling.
    else if (x.tool) { l.used = l.looks = true; if (!LOOKS.test(x.tool)) l.tool = true; if (!l.called) { l.called = true; this.heed(l, l.flow.end()); l.flow.unsaid(l.out.splice(1)); l.held = l.held.filter((s) => !speech.stays(s)).slice(0, 1) } }
    else if (x.end) { if (!l.called) { this.heed(l, l.flow.end()); l.out.push(...l.flow.late(l.held.splice(0), true)) } l.called = false }
    // The step before this one has changed something, or it has not. Where nobody has said so yet, "Done" is news.
    else if (x.did !== undefined) { if (x.did) { l.flow.news = !l.due.length; l.out.push(...l.flow.late(x.mend ? l.due.map(x.mend) : l.due)) } l.due = [] }
    // What is said in this step comes from the app itself, which has looked whether it is so.
    else if (x.sure) l.sure = true
    // Somebody may be in danger. True: this is the first they hear of it, so whom to call is said at once. 'out': everybody has to get out before that.
    else if (x.alarm !== undefined) { l.alarm = x.alarm; l.flow.hurry() }
    else if (x.risk) l.flow.risk = true
    else if (x.look) l.looks = true
    if (l.out.length) this.diary.mark('sentence')
    this.now?.wake?.()
  }
  // A spoken request is answered at once. Long silent thinking first would leave the person alone with the silence.
  level(sid, mode, level) { return this.ready && (this.live.has(sid) || (this.sending && !this.asked.has(sid))) ? Math.min(level, mode === 'work' ? 1 : 0) : level }
  // After the first tool a thought of this many tokens is enough to see what comes next. With more room the model often wrote its whole answer
  // there, left the reply empty and had to be asked again.
  thought(sid) { return this.ready && this.live.get(sid)?.used ? THOUGHT : undefined }
  // The model hears that these words were spoken, so that its first sentences can be told as they are. True when that is so for the last request.
  aloud(sid, messages) {
    if (!this.on || !this.mine.size) return false
    let last = false
    for (const m of messages) {
      if (m.role !== 'user') continue
      const part = typeof m.content === 'string' ? m : (m.content || []).findLast((p) => p.type === 'text'), key = part === m ? 'content' : 'text'
      if (!part) continue
      const mine = this.mine.has(flat(part[key]))
      if (mine || !/^\s*</.test(part[key])) last = mine
      if (mine) part[key] += manner.aloud(this.options.voiceStyle, this.call, speech.wantsAll(part[key]), speech.whether(part[key]), speech.apart(part[key]), speech.self(part[key]))
    }
    return last
  }
  // Tells an answer while it is still being written. What the person adds before the first word of it belongs to the request.
  story(sid, question) {
    const { next } = this, times = this.diary.x
    this.diary.x = undefined
    this.hush()
    Object.assign(this, { next, telling: true, talking: this.flows, now: { sid, question, turn: this.turn, list: [], told: '', at: Date.now() } })
    this.diary.x = times
    this.go('thinking', '')
    if (this.flows) { this.carried = { sid, text: question }; this.tellEar({ open: 'on' }) }
    void this.mics().catch(() => {})
    return void this.narrate(this.now).catch((e) => this.trouble(e))
  }
  async narrate(s) {
    const { turn } = s, mine = () => turn === this.turn, silent = this.patience ?? SILENT
    for (;;) {
      const out = s.list.length ? s.list : this.live.get(s.sid)?.out || []
      if (out.length) {
        // The hint at a window takes its turn, and does not lie in wait behind the sound that still plays: the window may be answered by then.
        const rest = out[0] === s.asks?.text ? (this.till || 0) - NEAR - Date.now() : 0
        if (rest > 0) { await new Promise((r) => { s.wake = r; this.later(r, rest) }); if (!mine()) return; continue }
        await this.lull(mine)
        if (!mine()) return
        const own = out === s.list && await this.owns(out[0]), who = own ? MAIN : await (this.using ??= this.pick(s.own ? LATER : SOON))
        if (!mine()) return
        if (who === MAIN && out !== s.list) { await this.gather(s, out, mine); if (!mine()) return }
        if (!out.length) continue
        let text = out.shift()
        while (who === MAIN && !own && out.length && speech.size(text) + speech.size(out[0]) < speech.LONG) text += ' ' + out.shift()
        if (own) s.own = true
        this.diary.mark('tell')
        this.diary.set({ voice: who })
        const opened = /^Opened ([^\n]{1,120})\.$/.exec(text)?.[1]
        if (opened && !s.said && !/\. /.test(opened)) text = this.line('opened', opened)
        else if (!s.said && !s.lines) text = manner.address(text, this.options.voiceStyle, this.call, speech.sentences)
        s.lines = false
        s.told = `${s.told} ${text}`.slice(-600)
        s.said = true
        // A word that only bridges the silence is not the answer yet.
        if (s.bridge) s.bridge = false
        else s.waited = s.begun = true
        await this.speak(text, who, turn)
        if (!mine()) return
        continue
      }
      if (s.over) break
      const l = this.live.get(s.sid)
      if (s.said && !s.shown && l?.flow.full && (l.flow.listed || speech.points(s.question, l.flow.text, l.flow.told.join(' ')))) { s.list.push(s.shown = this.line('steps')); s.lines = true; continue }
      // Somebody who stands across the room cannot see that the work goes on. A look at a file, at this PC or at the web takes a few seconds, so a
      // short word comes at once, and so it is while the model is still on its way after a break. Without a look it comes after a while. When it takes
      // long, one more sentence says so. When the answer is being written already, its first sentence comes in a moment and would have to wait behind it.
      const urgent = l?.alarm && !s.alarmed, slow = this.waking && (!this.main || manner.fixed({ style: this.options.voiceStyle, call: this.call }, ['look']).every((t) => this.knows(t)))
      const [kind, due] = urgent ? [l.alarm === 'out' ? 'leave' : 'alarm', 0] : s.patient ? ['still', s.patient + (this.patience ? 9 * silent : STILL)] : l?.looks ? ['look', 0] : slow ? ['look', s.at + Math.min(QUICK, silent)] : ['wait', s.at + silent]
      const left = Math.max(due, due && (l?.first || 0) + PAUSE) - Date.now()
      if (left <= 0 && !(urgent ? s.begun : s.waited)) {
        const text = this.line(kind)
        s.waited = kind === 'still' || !text
        s.patient = Date.now()
        if (urgent) s.alarmed = true
        if (text) { s.list.push(text); s.lines = s.bridge = true }
        continue
      }
      await new Promise((r) => { s.wake = r; this.later(r, s.waited ? 60000 : Math.max(20, left)) })
      if (!mine()) return
    }
    const flow = this.live.get(s.sid)?.flow, before = flow?.told.join(' ') || ''
    this.said = s.told
    if (s.over === 'complete') {
      // Nothing of the answer came along the way, so it is taken from the chat. Otherwise what was said may lack something that matters.
      const whole = (before && flow.text) || await this.answer(s.sid)
      if (!mine()) return
      // What the app itself found wrong with it is always told, and a question still comes last.
      const { rest: answer, but } = speech.remarks(whole, before, this.line('doubt'))
      let text = before ? (flow.all ? '' : await this.lacking(s.question, answer, `${before} ${s.shown || ''}`.trim(), !!this.live.get(s.sid)?.used, flow.cut, flow.listed)) : await this.brief(s.question, answer)
      if (!mine()) return
      if (but) { const list = speech.sentences(text), asks = before ? list : /\?["'\u201d)]*$/.test(text) ? list.splice(-1) : []; text = [...(before ? [] : list), but, ...asks].join(' ') }
      // The summary was over long before the whole answer was written. Out of the silence, a sentence needs a word ahead of it.
      if (text && before && !but && !/\bon your screen\b/.test(text) && Date.now() - (this.till || Infinity) > PAUSE) text = `${this.line('also')} ${text}`
      if (text) {
        this.diary.mark(before ? 'rest' : 'sentence')
        s.told = `${s.told} ${text}`.trim()
        this.said = text
        s.said = true
        if (this.last) this.last.told = `${before} ${text}`.trim()
        await this.speak(text, await (this.using ??= this.pick(s.own ? LATER : SOON)), turn)
      }
      this.diary.set({ told: speech.count(`${before} ${text}`), of: speech.count(speech.sayable(answer)) })
    }
    if (mine()) this.sheet?.send({ do: 'last', turn })
  }
  // Sentences that are made in one go sound like one person (pieces in spoken.cjs). So the voice waits for the next sentence as long as
  // nobody notices it: a moment before its first word, and later until it has almost nothing left to say. A model that needs longer for
  // a sentence of ninety letters is not waited for at the beginning.
  async gather(s, out, mine) {
    const l = this.live.get(s.sid), now = Date.now(), end = this.till ? 0 : (l?.flow.text.length || 0) * HOLD > 90 * (now - (l?.first || now)) ? now + HOLD : now
    while (mine() && l && !s.over && !l.flow.full && out.reduce((n, x) => n + speech.size(x), 0) < speech.LONG) {
      const left = (end || this.till - SPARE) - Date.now()
      if (left <= 0) return
      await new Promise((r) => { s.wake = r; this.later(r, left) })
    }
  }
  // One short question to the model. A new request ends it.
  short(messages, max) { return this.ask(messages, max, (this.abort = new AbortController()).signal) }
  who() { return { name: this.name, style: this.options.voiceStyle, call: this.call, ask: (m, max) => this.short(m, max) } }
  // A finished answer in a few sentences, or all of it when the person asked for a story.
  async brief(question, answer) { return (speech.wantsAll(question) ? speech.recital(answer) : await speech.spoken({ question, answer, ...this.who() })) || this.line('done') }
  lacking(question, answer, said, looked, cut, listed) { return speech.missing({ question, answer, said, looked, cut, listed, before: this.last?.before, ...this.who() }) }
  // "Read me all of it." The answer stands in the chat already, so it is read from there, and the model has nothing to do.
  async recite(which) {
    const last = this.last, times = this.diary.x
    this.diary.x = undefined
    this.hush()
    this.diary.x = times
    const { turn } = this
    Object.assign(this, { telling: true, talking: this.flows, now: { sid: last.sid, question: '', turn, list: [], told: '', said: true, at: Date.now() } })
    this.go('thinking', '')
    this.using = this.pick()
    const answer = await this.answer(last.sid)
    if (turn !== this.turn) return
    const text = speech.recital(answer, which === 'rest' ? last.told : '', this.line('more')) || this.line('all')
    this.now.told = this.said = text
    this.last = { sid: last.sid, told: speech.sayable(answer) }
    this.limit(turn, text)
    this.diary.mark('sentence')
    const voice = await this.using
    if (turn !== this.turn) return
    this.diary.set({ voice })
    await this.say(text, turn)
  }
  // No answer takes longer than it takes to say it. A sound device that hangs must not keep the ones behind it waiting.
  limit(turn, text = '') { setTimeout(() => { if (turn === this.turn && this.telling) this.stop() }, Math.max(180000, 60000 + speech.count(text) * 600)).unref?.() }
  // Nobody talks over a person. A sound that turns out to be nothing only holds the voice back for a moment.
  async lull(mine) { for (const end = Date.now() + 2500; mine() && this.person && this.carried && Date.now() < end;) await new Promise((r) => this.later(r, 50)) }
  // The answer is told. Now the person can go on without the name. After eight quiet seconds the talk is over.
  again() {
    const goes = this.flows && this.talking && this.ready && !this.next.length && !this.now?.waits
    this.diary.end('told')
    if (!goes) return this.quiet()
    this.telling = false
    this.now = undefined
    this.spoke = { said: this.said || '', until: Date.now() + LEFT }
    this.big.rest()
    this.go('listening', '')
    void this.mics().catch(() => {})
    this.tellEar({ open: 'again' })
  }
  // The chat says how it goes. Only a request that was spoken gets a spoken answer.
  event(kind, sid) {
    if (kind === 'start') {
      this.ending.delete(sid)
      this.live.delete(sid)
      if (this.ready && (this.sending || this.asked.has(sid))) {
        this.diary.mark('start')
        if (this.live.size > 20) this.live.delete(this.live.keys().next().value)
        const asked = this.asked.get(sid), wish = (asked ? asked[0] : this.sends) || ''
        this.live.set(sid, { flow: new Flow({ all: speech.wantsAll(wish), rest: this.line('more'), wish: speech.orders(wish) ? wish : '', last: this.last?.sid === sid ? this.last.told : '' }), out: [], held: [], due: [], tool: false })
      }
    } else if (kind !== 'approval' && this.ending.delete(sid)) return
    const list = this.asked.get(sid)
    if (!list) { const l = this.sending && kind !== 'start' && kind !== 'approval' && this.live.get(sid); if (l) l.ended = kind; return }
    if (kind === 'start') {
      clearTimeout(list.late)
      // It waited behind something else, and now it is its turn.
      if (list[0] && this.phase === 'idle' && !this.telling) this.story(sid, list[0])
      return
    }
    const question = list[0]
    if (kind !== 'approval') {
      // The next request in this chat begins without the look of this one.
      const l = this.live.get(sid)
      if (l) l.looks = l.alarm = false
      list.shift()
      if (!list.length) this.asked.delete(sid)
      // The next one starts at once. If it does not, it was taken back.
      else list.late = setTimeout(() => this.asked.get(sid) === list && this.asked.delete(sid), 8000)
    }
    const s = this.now
    if (s?.sid === sid && s.turn === this.turn) {
      if (kind === 'stop') { this.diary.end('stopped'); if (s.said) return this.sheet?.send({ do: 'last', turn: s.turn }); this.tellEar({ shut: true }); this.hush(); return this.quiet() }
      if (kind === 'approval') s.asks = { text: this.line(kind), was: [s.waited, s.begun] }
      if (kind === 'approval' || kind === 'error') { s.list.push(kind === 'approval' ? s.asks.text : this.line(kind)); s.lines = s.waited = s.begun = true; s.waits = kind === 'approval' } else s.waits = false
      if (kind !== 'approval') {
        s.over = kind
        const flow = this.live.get(sid)?.flow
        if (kind === 'complete') this.last = { sid, told: flow?.told.join(' ') || '', before: this.last?.sid === sid ? this.last.told : '' }
        this.limit(s.turn, flow?.all ? flow.text : '')
      }
      return s.wake?.()
    }
    if (question === null || !this.ready || kind === 'stop') return
    // Another answer is being told, or somebody talks. This one comes after it.
    if (this.telling || this.phase === 'listening' || this.phase === 'writing') return this.next.push([kind, sid, question])
    void this.reply(kind, sid, question).catch((e) => this.trouble(e))
  }
  // The window for a permission is answered. The hint at it is old then: seen on a real PC, it was said two seconds later, behind the sentence before it.
  answered(sid) {
    const s = this.now, at = s?.sid === sid && s.asks ? s.list.indexOf(s.asks.text) : -1
    if (at >= 0) { s.list.splice(at, 1); [s.waited, s.begun] = s.asks.was }
    if (s?.sid === sid) { s.asks = undefined; s.waits = false }
    this.next = this.next.filter(([kind, id]) => kind !== 'approval' || id !== sid)
  }
  // Tells a finished answer.
  async reply(kind, sid, question) {
    const next = this.next
    this.hush()
    Object.assign(this, { next, telling: true })
    const turn = this.turn
    this.limit(turn)
    if (kind === 'approval') return this.say(this.line('approval'), turn)
    if (kind === 'error') return this.say(this.line('error'), turn)
    // The voice gets ready while the words are found.
    this.using = this.pick()
    const answer = await this.answer(sid)
    if (turn !== this.turn) return
    const text = await this.brief(question, answer)
    if (turn !== this.turn) return
    this.last = { sid, told: text }
    if (speech.wantsAll(question)) this.limit(turn, text)
    await this.say(text, turn)
  }
  // One answer keeps one voice from its first word to its last.
  async pick(most = SOON) {
    if (!this.main) return this.options.voiceKind
    // The light voice stands by. Silence is worse than another voice.
    const ready = async () => { try { if (!this.card()) throw 0; await this.big.load(); return MAIN } catch (e) { this.diary.set({ why: e?.room ? 'no room on the card' : e ? String(e.message).slice(0, 80) : 'the model is not there yet' }); return LIGHT } }
    return Promise.race([ready(), new Promise((r) => this.later(() => { if (this.big.state !== 'ready') this.diary.set({ why: 'the natural voice was not there in time' }); r(this.big.state === 'ready' ? MAIN : LIGHT) }, most))])
  }
  // Said with the voice of the settings, sentence by sentence. A new request ends it.
  async say(text, turn = this.turn) {
    const who = (await this.owns(text)) ? MAIN : await (this.using ??= this.pick())
    await this.speak(text, who, turn)
    if (turn === this.turn) this.sheet?.send({ do: 'last', turn })
  }
  async speak(text, who, turn) {
    const page = await this.open()
    await this.mics()
    // "Till": when the last sound that was sent will be over.
    const send = (pcm, rate) => { this.till = Math.max(this.till || 0, Date.now()) + (pcm.length / rate) * 1000; page.send({ do: 'play', turn, rate, sound: pcm }) }, mine = () => turn === this.turn
    // The person may have gone on while the first sound was made. Then it waits.
    let gate = Promise.resolve()
    const later = (f) => { gate = gate.then(() => this.lull(mine)).then(() => { if (mine()) f() }) }
    for (const piece of speech.pieces(text, who === MAIN ? speech.LONG : 0)) {
      if (!mine()) return
      const pace = new Pace(this.options.voiceSpeed), out = (pcm, rate) => { const s = pace.push(Float32Array.from(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), (x) => x / 32768)); if (s.length) send(s, rate) }
      if (who === MAIN) {
        const kept = this.kept?.get(piece)
        if (kept) later(() => out(kept, 24000))
        const { end } = kept ? { end: 'ok' } : await this.big.say(piece, (pcm) => later(() => out(pcm, 24000)))
        if (!mine()) return
        if (end !== 'ok') return this.quiet()
        later(() => send(pace.end(), 24000))
      } else {
        const r = await this.light().say(piece, who)
        // A short breath between two sentences. The natural voice makes its own.
        later(() => { out(r.pcm, r.rate); const last = pace.end(); if (last.length) send(last, r.rate); send(new Float32Array(Math.round(r.rate * 0.12)), r.rate) })
      }
    }
    await gate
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
    this.live.clear()
    this.ending.clear()
    this.diary.end('closed')
    const { ear, pen, small, sheet, toner } = this
    this.ear = this.pen = this.small = this.sheet = this.toner = this.teaching = this.learning = this.same = this.using = this.look = this.meter = this.now = this.carried = undefined
    this.telling = this.talking = this.sending = this.person = false
    this.over = ''
    this.hears = this.read = this.tight = false
    this.waits = []
    this.crashes = 0
    this.waiting?.()
    for (const t of [this.writerRest, this.lightRest, this.tonerRest, this.meterEnd]) clearTimeout(t)
    ear?.kill()
    pen?.child.kill()
    small?.end()
    toner?.end()
    sheet?.close()
    this.big.kill()
    this.phase = 'idle'
    this.words = ''
  }
}
module.exports = { Voice, MAIN, NAMES }
