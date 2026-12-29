'use strict'
// The ear, in a process of its own: it notices the name, and when somebody begins and stops to talk.
// "node ear.cjs listen <engine> <folder of the name> <file for the ends> <file for the words>", or "node ear.cjs write <engine> <folder>"
// for the part that turns sound into text. That one takes 0.7 GB of memory, so it is only there while it is needed.
const path = require('node:path'), os = require('node:os'), [, , role, engine, dir, ends, words] = process.argv
// The app and this process run on different engines, so the sound travels as text.
const floats = (t) => { const b = Buffer.from(t, 'base64'), out = new Float32Array(b.length >> 1); for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(i * 2) / 32768; return out }
const ints = (f) => { const b = Buffer.alloc(f.length * 2); for (let i = 0; i < f.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f[i] * 32768))), i * 2); return b.toString('base64') }
const send = (m) => process.connected && process.send(m)
process.on('disconnect', () => process.exit()).on('error', () => process.exit())
if (role === 'write') {
  const s = require(engine), at = (f) => path.join(dir, f)
  const r = new s.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: at('encoder.int8.onnx'), decoder: at('decoder.int8.onnx'), joiner: at('joiner.int8.onnx') }, tokens: at('tokens.txt'), modelType: 'nemo_transducer', numThreads: Math.max(1, Math.min(6, os.availableParallelism() >> 1)), provider: 'cpu', debug: 0 },
  })
  // A quiet microphone is made louder first. Very quiet sound is left alone, because it is only noise.
  const louder = (x) => { let top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); return top > 0.002 && top < 0.3 ? x.map((v) => (v * 0.5) / top) : x }
  const write = (samples) => { const t = r.createStream(); t.acceptWaveform({ sampleRate: 16000, samples: louder(samples) }); r.decode(t); return r.getResult(t).text.trim() }
  // Whose voice it is, as a list of numbers. Only the parts where somebody talks count, and less than half a second says nothing.
  let who
  const voice = (samples, model) => {
    who ??= new s.SpeakerEmbeddingExtractor({ model, numThreads: 1 })
    const n = 320, power = Array.from({ length: Math.floor(samples.length / n) }, (_, i) => { let p = 0; for (let j = i * n; j < i * n + n; j++) p += samples[j] * samples[j]; return p }), top = [...power].sort((a, b) => b - a)[Math.floor(power.length / 50)] || 0
    const loud = power.map((_, i) => [i - 2, i - 1, i, i + 1, i + 2].some((k) => power[k] > top / 300)), talk = Float32Array.from(samples.filter((_, i) => loud[Math.floor(i / n)]))
    if (!top || talk.length < 8000) return null
    const t = who.createStream()
    t.acceptWaveform({ sampleRate: 16000, samples: talk })
    t.inputFinished()
    return [...who.compute(t, false)]
  }
  write(new Float32Array(16000))
  process.on('message', (m) => { try { send({ id: m.id, text: m.who ? voice(floats(m.sound), m.who) : write(floats(m.sound)) }) } catch (e) { send({ id: m.id, error: String(e.message || e) }) } })
  send({ ready: true })
} else {
  const { Listener } = require('./listen.cjs')
  let ear
  const on = (what, { samples, ...info }) => send({ what, ...info, clock: ear?.clock, ...(samples && { sound: ints(samples) }) })
  process.on('message', (m) => {
    try {
      if (m.name) { ear ??= new Listener({ sherpa: engine, wake: dir, ends, file: words, on }); ear.rename(m.name, m.wake, m.also, m.hints); send({ ready: true }) }
      else if (m.sound) ear?.feed(floats(m.sound))
      else if (m.open) ear?.open(m.open, m.from, m.more)
      else if (m.ends) ear?.ends(m.ends, m.after)
      else if (m.empty) ear?.empty(m.empty, m.drop)
      else if (m.cut) ear?.cut(m.cut)
      else if (m.full && ear) ear.full = true
      else if (m.finish) ear?.finish()
      else if (m.shut) ear?.shut()
      else if (typeof m.talking === 'boolean' && ear) ear.talking(m.talking, m.going)
    } catch (e) { send({ error: String(e.message || e) }) }
  })
}
