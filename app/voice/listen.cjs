'use strict'
// Follows the sound of the microphone: waits for the name, then collects one request until the person stops talking.
const fs = require('node:fs'), path = require('node:path'), words = require('./words.cjs')
const RATE = 16000, WAIT = 6, MOST = 45
// The detector itself needs 0.25 s to notice a pause. LOOK: write down what was said so far. PAUSE: the request is over.
// LONG: the same, when the words so far end in the middle of a sentence.
const LOOK = 0.2, PAUSE = 0.65, LONG = 2
// Somebody begins to talk: so much of it is enough to see whether the name stands in front.
const CALL = 1.5, KEEP = 6
class Listener {
  constructor({ sherpa, wake, ends, file, on }) {
    Object.assign(this, { s: require(sherpa), wake, file, on, mode: 'idle', old: [], oldLength: 0, rest: new Float32Array(0), clock: 0, loud: 0.02, began: 0, voiceAt: 0 })
    this.all = words.pieces(path.join(wake, 'bpe.model'))
    this.vad = new this.s.Vad({ sileroVad: { model: ends, threshold: 0.5, minSpeechDuration: 0.1, minSilenceDuration: 0.25, windowSize: 512, maxSpeechDuration: 30 }, sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: false }, 40)
  }
  // Without "wake" the name is not listened for, and only an opened ear hears anything.
  rename(name, wake = true) {
    if (!words.usable(name)) throw Error('Use letters only, between 2 and 24 of them.')
    this.spot = this.stream = undefined
    if (!wake) return
    // Stopping is easier to trigger than waking: a stop too many does no harm, a missed one does.
    const n = words.clean(name), line = (text, id, how = ':1.5 #0.2') => `${words.encode(this.all, text).join(' ')} ${how} @${id}`
    const file = this.file, e = (k) => path.join(this.wake, `${k}-epoch-12-avg-2-chunk-16-left-64.int8.onnx`)
    fs.writeFileSync(file, [line('Hey ' + n, 'WAKE'), line(n + ' stop', 'STOP', ':2.5 #0.08')].join('\n') + '\n')
    this.spot = new this.s.KeywordSpotter({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { transducer: { encoder: e('encoder'), decoder: e('decoder'), joiner: e('joiner') }, tokens: path.join(this.wake, 'tokens.txt'), numThreads: 1, provider: 'cpu' }, keywordsFile: file })
    this.stream = this.spot.createStream()
  }
  // Starts to collect a request. After the name, a little sound from before it is kept, so a fast talker loses no word.
  // "Called" means that the name was found in the words since somebody began to talk, and "more" that a request already followed it.
  open(why, called = 0, more = false) {
    const before = called ? this.clock - called + 1 : why === 'name' ? 1.6 : why === 'more' ? 0.3 : 0
    this.mode = 'open'
    this.why = why
    this.sound = []
    this.length = 0
    for (let i = this.old.length - 1; i >= 0 && this.length < before * RATE; i--) { this.sound.unshift(this.old[i]); this.length += this.old[i].length }
    this.openAt = this.clock
    this.lastVoice = more ? this.voiceAt : 0
    this.looked = 0
    this.limit = PAUSE
    this.began = 0
    this.vad.reset()
    this.on('open', { why })
  }
  // While the voice talks, short calls are passed on too, because "stop" must never be missed.
  set talking(on) { if (on && !this.watch && this.mode === 'idle') this.vad.reset(); this.watch = on }
  shut() { this.mode = 'idle'; this.sound = [] }
  feed(samples) {
    this.clock += samples.length / RATE
    this.old.push(samples)
    this.oldLength += samples.length
    while (this.oldLength - this.old[0].length > KEEP * RATE) this.oldLength -= this.old.shift().length
    // From across the room a voice is ten times quieter than in front of the microphone. The detectors get both equally loud.
    let top = 0
    for (const v of samples) top = Math.max(top, Math.abs(v))
    this.loud = Math.max(top, this.loud * 0.97, 0.004)
    const up = Math.min(40, 0.4 / this.loud), even = samples.map((v) => v * up)
    if (this.spot) {
      this.stream.acceptWaveform({ sampleRate: RATE, samples: even })
      while (this.spot.isReady(this.stream)) {
        this.spot.decode(this.stream)
        const { keyword } = this.spot.getResult(this.stream)
        if (keyword) { this.spot.reset(this.stream); this.on(keyword === 'STOP' ? 'stop' : 'wake', {}) }
      }
    }
    const open = this.mode === 'open'
    if (!open && !this.watch && !this.spot) return
    if (open && this.sound.at(-1) !== samples) { this.sound.push(samples); this.length += samples.length }
    const all = new Float32Array(this.rest.length + even.length)
    all.set(this.rest)
    all.set(even, this.rest.length)
    let i = 0
    for (; i + 512 <= all.length; i += 512) this.vad.acceptWaveform(all.slice(i, i + 512))
    this.rest = all.slice(i)
    while (!this.vad.isEmpty()) {
      const said = this.vad.front(false).samples
      this.vad.pop()
      // While the voice talks, only a short call can be meant for him.
      if (!open && this.watch && said.length < 2.5 * RATE) this.on('aside', { samples: said })
    }
    if (!open) return this.watch ? undefined : this.call()
    if (this.vad.isDetected()) this.lastVoice = this.clock
    const talked = this.lastVoice > 0, quiet = this.clock - (this.lastVoice || this.openAt)
    if (talked && quiet >= LOOK && this.looked !== this.lastVoice) { this.looked = this.lastVoice; this.limit = LONG; this.on('pause', { samples: this.joined(), part: this.lastVoice, why: this.why }) }
    if ((talked && quiet >= this.limit) || this.length >= MOST * RATE) return this.close()
    if (!talked && quiet >= WAIT) { const why = this.why; this.shut(); this.on('nothing', { why }) }
  }
  // Nobody is being listened to, and somebody begins to talk: the first moment of it goes to the part that writes words down.
  // That hears the name through echo and noise, where the detector above misses it.
  call() {
    const now = this.vad.isDetected()
    if (now) { this.voiceAt = this.clock; if (!this.began) { this.began = this.clock; this.asked = false } }
    if (this.began && !this.asked && (!now || this.clock - this.began >= CALL)) {
      this.asked = true
      const from = this.began, all = this.recent(this.clock - from + 1)
      this.on('maybe', { samples: all, from })
    }
    if (!now) this.began = 0
  }
  recent(seconds) {
    const out = []
    let n = 0
    for (let i = this.old.length - 1; i >= 0 && n < seconds * RATE; i--) { out.unshift(this.old[i]); n += this.old[i].length }
    const all = new Float32Array(n)
    let at = 0
    for (const x of out) { all.set(x, at); at += x.length }
    return all
  }
  // The words so far are a whole sentence, so the short pause is enough. Until that is known, the long one counts.
  whole(part) { if (this.mode === 'open' && this.lastVoice === part) this.limit = PAUSE }
  // The person pressed the button again: what was said so far is the request.
  finish() {
    if (this.mode !== 'open') return
    if (this.lastVoice) return this.close()
    const why = this.why
    this.shut()
    this.on('nothing', { why })
  }
  joined() {
    const all = new Float32Array(this.length)
    let i = 0
    for (const x of this.sound) { all.set(x, i); i += x.length }
    return all
  }
  close() {
    const samples = this.joined(), part = this.looked, why = this.why
    this.shut()
    this.on('said', { samples, why, part })
  }
}
module.exports = { Listener, RATE }
