'use strict'
// Follows the sound of the microphone: waits for the name, then collects one request until the person stops talking.
const fs = require('node:fs'), path = require('node:path'), words = require('./words.cjs')
const RATE = 16000, MOST = 120
// So long nobody has to say anything. "on": the request is sent, and the person may go on with it. "again": the voice has spoken, and an answer to it needs no name.
const WAITS = { on: 5, again: 8 }, WAIT = 6
// Somebody talks while the voice does. OVER: so much of it is enough to see that it is meant. Where the microphone hears the voice all
// the time, the sound has no pause before the person, so it is looked at again and again: every NEXT seconds, the last SPAN of them.
const OVER = [0.8, 1.3, 1.9], NEXT = 0.8, SPAN = 3.4
// The detector itself needs 0.1 s to notice a pause. LOOK: a pause this long is judged by its words and its tone (index.cjs), and the
// answer says how long the silence has to be until the request is over. LONG counts until that answer is there.
const LOOK = 0.1, LONG = 2
// While somebody talks, the words so far are written down this often. Of a long sentence only the last seconds are written again.
const LIVE = 0.4, TAIL = 5
// Somebody begins to talk: so much of it is enough to see whether the name stands in front. A second look follows, for a name that was cut in two.
// GAP: a shorter silence does not begin a new sentence.
const CALLS = [1, 1.7], GAP = 0.3, KEEP = 6
class Listener {
  constructor({ sherpa, wake, ends, file, on }) {
    Object.assign(this, { s: require(sherpa), wake, file, on, mode: 'idle', spots: [], old: [], oldLength: 0, rest: new Float32Array(0), clock: 0, loud: 0.02, began: 0, voiceAt: 0, nearAt: -9, nearAsk: 0 })
    this.all = words.pieces(path.join(wake, 'bpe.model'))
    this.vad = new this.s.Vad({ sileroVad: { model: ends, threshold: 0.5, minSpeechDuration: 0.1, minSilenceDuration: 0.1, windowSize: 512, maxSpeechDuration: 30 }, sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: false }, 40)
  }
  // Without "wake" the name is not listened for, and only an opened ear hears anything.
  rename(name, wake = true, also = [], hints = false) {
    if (!words.usable(name)) throw Error('Use letters only, between 2 and 24 of them.')
    this.spots = []
    if (!wake) return
    // Stopping is easier to trigger than waking: a stop too many does no harm, a missed one does.
    const names = [words.clean(name), ...also.filter(words.usable)], line = (text, id, how) => `${words.encode(this.all, text).join(' ')} ${how} @${id}`
    this.spots.push(this.spotter([...names.map((n) => line('Hey ' + n, 'WAKE', ':1.5 #0.2')), line(names[0] + ' stop', 'STOP', ':2.5 #0.08')], ''))
    // The name alone is only a hint. It is easy to trigger, and the written words decide (index.cjs).
    if (hints) this.spots.push(this.spotter(names.map((n) => line(n, 'NEAR', ':2.5 #0.1')), '.near'))
  }
  spotter(lines, end) {
    const file = this.file + end, e = (k) => path.join(this.wake, `${k}-epoch-12-avg-2-chunk-16-left-64.int8.onnx`)
    fs.writeFileSync(file, [...new Set(lines)].join('\n') + '\n')
    const spot = new this.s.KeywordSpotter({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { transducer: { encoder: e('encoder'), decoder: e('decoder'), joiner: e('joiner') }, tokens: path.join(this.wake, 'tokens.txt'), numThreads: 1, provider: 'cpu' }, keywordsFile: file })
    return { spot, stream: spot.createStream() }
  }
  // Starts to collect a request. After the name, a little sound from before it is kept, so a fast talker loses no word.
  // "Called" means that the name was found in the words since somebody began to talk, and "more" that a request already followed it.
  open(why, called = 0, more = false) {
    // The detector can be so late that a short request is already over. Then the sound from the beginning of the call is looked at.
    const late = !called && why === 'name' && this.clock - this.voiceAt < 0.5
    if (late && this.began && this.clock - this.began < 2.5) called = this.began
    const before = called ? this.clock - called + (why === 'again' ? 0.3 : 1) : why === 'name' ? 1.6 : why === 'button' ? 0 : 0.3
    this.mode = 'open'
    this.why = why
    this.sound = []
    this.length = 0
    for (let i = this.old.length - 1; i >= 0 && this.length < before * RATE; i--) { this.sound.unshift(this.old[i]); this.length += this.old[i].length }
    this.openAt = this.clock
    this.lastVoice = more ? this.voiceAt : late ? this.clock : 0
    this.looked = this.lived = this.nearAsk = 0
    this.limit = LONG
    this.began = this.cuts = this.drops = this.overAt = this.power = this.powered = 0
    this.wait = WAITS[why] ?? WAIT
    this.begun = more
    this.vad.reset()
    this.on('open', { why })
  }
  // While the voice talks, short calls are passed on too, because "stop" must never be missed.
  // "Going" means that somebody was in the middle of a sentence when the voice began. Then the sentence counts from its beginning.
  talking(on, going) {
    going = going && this.begun && this.vad.isDetected()
    if (on) this.shut()
    if (on && !this.watch && !going) this.vad.reset()
    this.overs = 0
    this.overAt = on && going ? this.begunAt : 0
    this.watch = on
  }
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
    for (const { spot, stream } of this.spots) {
      stream.acceptWaveform({ sampleRate: RATE, samples: even })
      while (spot.isReady(stream)) {
        spot.decode(stream)
        const { keyword } = spot.getResult(stream)
        if (!keyword) continue
        spot.reset(stream)
        // While a request is open, the name that opened it must not open the next one after a Stop.
        if (keyword === 'NEAR') { if (this.mode !== 'open') { this.nearAt = this.clock; this.nearAsk = this.clock + 0.3 } } else this.on(keyword === 'STOP' ? 'stop' : 'wake', {})
      }
    }
    const open = this.mode === 'open'
    if (!open && !this.watch && !this.spots.length) return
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
      // While the voice talks. Of a long sound the end is enough, the rest of it was looked at while it lasted.
      if (!open && this.watch) { const part = said.slice(-SPAN * RATE); this.on('aside', { samples: part, from: this.clock - part.length / RATE - 0.2 }) }
    }
    if (!open) return this.watch ? this.over() : this.call()
    if (this.vad.isDetected()) {
      this.lastVoice = this.clock
      for (const v of samples) this.power += v * v
      this.powered += samples.length
      if (!this.begun) { this.begun = true; this.begunAt = this.clock; this.on('begin', { why: this.why }) }
    }
    const talked = this.lastVoice > 0, quiet = this.clock - (this.lastVoice || this.openAt)
    if (talked && quiet >= LOOK && this.looked !== this.lastVoice) { this.looked = this.lived = this.lastVoice; this.limit = LONG; this.cutAt = this.length - Math.round(LOOK * RATE); this.on('pause', { samples: this.joined(), part: this.lastVoice, why: this.why, cuts: this.cuts, level: this.level() }) }
    // The words appear while they are said.
    else if (talked && !quiet && this.clock - Math.max(this.lived, this.openAt) >= LIVE) { this.lived = this.clock; const tail = !this.full && this.length > (TAIL + 2) * RATE; this.full = false; this.on('sofar', { samples: this.joined(tail ? this.length - TAIL * RATE : 0), length: this.length, tail, why: this.why, cuts: this.cuts }) }
    if ((talked && quiet >= this.limit) || this.clock - this.openAt >= MOST) return this.close()
    if (!talked && quiet >= this.wait) { const why = this.why; this.shut(); this.on('nothing', { why }) }
  }
  // The voice talks, and so does somebody else. A long sentence is looked at before it is over, or he would talk against the person.
  over() {
    if (!this.vad.isDetected()) { this.overAt = this.overs = 0; return }
    // When he is asked to listen now, the pause counts from here.
    this.voiceAt = this.clock
    if (!this.overAt) { this.overAt = this.clock; this.overs = 0 }
    const long = this.clock - this.overAt
    if (long < (OVER[this.overs] ?? OVER.at(-1) + (this.overs + 1 - OVER.length) * NEXT)) return
    this.overs++
    const part = Math.min(long, SPAN)
    this.on('aside', { samples: this.recent(part + 0.4), from: this.clock - part - 0.2, live: true })
  }
  // How loud the talking was, in decibels below the loudest sound there is.
  level() { return this.powered ? Math.round(10 * Math.log10(this.power / this.powered + 1e-10)) : undefined }
  // Nobody is being listened to, and somebody begins to talk: the first moment of it goes to the part that writes words down.
  // That hears the name through echo and noise, where the detector above misses it.
  call() {
    const now = this.vad.isDetected()
    if (now) { this.voiceAt = this.clock; if (!this.began) { this.began = this.clock; this.asked = 0 } }
    const over = !now && this.clock - this.voiceAt >= GAP, near = this.clock - this.nearAt < 3
    if (this.began && this.asked < CALLS.length && (over || this.clock - this.began >= CALLS[this.asked])) {
      // At the end there is nothing more to come, so this look is the last one.
      this.asked = over ? CALLS.length : this.asked + 1
      const from = this.began
      this.on('maybe', { samples: this.recent(this.clock - from + 1), from, near, last: this.asked === CALLS.length })
    } else if (this.nearAsk && this.clock >= this.nearAsk && this.asked >= CALLS.length) {
      // Music or a conversation goes on without a pause, and the name may have come in the middle of it.
      this.nearAsk = 0
      const from = this.clock - 1.6
      this.on('maybe', { samples: this.recent(2.6), from, near, last: true, inside: true })
    }
    if (over) this.began = this.nearAsk = 0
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
  // How long the silence after this part has to be until the request is over.
  ends(part, after) { if (this.mode === 'open' && this.lastVoice === part) this.limit = after }
  // It was only the name. The request is still to come. "Drop" also forgets the sound, because it was somebody else or the voice itself.
  empty(part, drop) {
    if (this.mode !== 'open' || this.lastVoice !== part) return
    this.lastVoice = 0
    this.begun = false
    if (!drop) return
    while (this.sound.length && this.length - this.sound[0].length > 0.3 * RATE) this.length -= this.sound.shift().length
    // The person gets four more seconds, a few times.
    if (++this.drops <= 3) this.openAt = Math.max(this.openAt, this.clock - this.wait + 4)
  }
  // The words up to this pause are written down for good. A long request is not written again and again from its beginning.
  cut(part) {
    if (this.mode !== 'open' || this.looked !== part) return
    let drop = this.cutAt
    while (drop > 0 && this.sound.length) {
      const n = this.sound[0].length
      if (n > drop) this.sound[0] = this.sound[0].subarray(drop)
      else this.sound.shift()
      this.length -= Math.min(n, drop)
      drop -= n
    }
    this.cuts++
  }
  // The person pressed the button again: what was said so far is the request.
  finish() {
    if (this.mode !== 'open') return
    if (this.lastVoice) return this.close()
    const why = this.why
    this.shut()
    this.on('nothing', { why })
  }
  joined(from = 0) {
    const all = new Float32Array(this.length - from)
    let i = -from
    for (const x of this.sound) { if (i >= 0) all.set(x, i); else if (i + x.length > 0) all.set(x.subarray(-i)); i += x.length }
    return all
  }
  close() {
    const samples = this.joined(), part = this.looked, why = this.why
    this.shut()
    this.on('said', { samples, why, part, cuts: this.cuts, level: this.level() })
  }
}
module.exports = { Listener, RATE }
