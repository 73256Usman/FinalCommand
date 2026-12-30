'use strict'
// The hidden page that holds the microphone and the speaker. Both are in one page, so the browser can take the voice
// of the app out of what the microphone hears.
let stream, ear, want = {}, busy = Promise.resolve(), sound, volume, turn = -1, ends = 0, last = false, said = -1, retry
const live = new Set(), { say, on } = window.voice
const WHY = {
  NotAllowedError: 'Windows does not let the app use the microphone. Open the Windows settings, Privacy, Microphone, and allow it for desktop apps.',
  NotFoundError: 'No microphone was found. Please plug one in.',
  NotReadableError: 'The microphone could not be opened. Another program may be using it alone.',
}
async function mic() {
  clearTimeout(retry)
  const key = want.mic ? 'on ' + want.device : ''
  if ((stream?.key || '') === key) return
  if (stream) { const s = stream; stream = undefined; for (const t of s.getTracks()) { t.onended = null; t.stop() } s.way?.disconnect(); await ear?.suspend() }
  if (!key) return
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
  try {
    // A microphone that was chosen and is not plugged in now gives way to the usual one.
    const s = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, ...(want.device && { deviceId: { exact: want.device } }) } })
      .catch((e) => { if (want.device && /^(?:OverconstrainedError|NotFoundError)$/.test(e.name)) return navigator.mediaDevices.getUserMedia({ audio }); throw e })
    if (!ear) {
      ear = new AudioContext({ sampleRate: 16000 })
      await ear.audioWorklet.addModule('mic.js')
      ear.node = new AudioWorkletNode(ear, 'mic', { numberOfOutputs: 0 })
      ear.node.port.onmessage = (e) => { if (stream) say('sound', new Uint8Array(e.data)) }
    }
    await ear.resume()
    s.way = ear.createMediaStreamSource(s)
    s.way.connect(ear.node)
    s.key = key
    s.getAudioTracks()[0].onended = () => { stream = undefined; retry = setTimeout(step, 1500) }
    stream = s
    say('open')
    list()
  } catch (e) { say('problem', WHY[e.name] || 'The microphone could not be opened. ' + e.message) }
}
const step = () => { busy = busy.then(mic).catch(() => {}) }
async function list() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []), of = (kind) => all.filter((d) => d.kind === kind && d.deviceId !== 'communications' && d.deviceId !== 'default').map((d) => ({ id: d.deviceId, name: d.label.slice(0, 80) })).filter((d) => d.id && d.name)
  say('devices', { mics: of('audioinput'), speakers: of('audiooutput') })
}
navigator.mediaDevices.addEventListener('devicechange', () => { list(); if (want.mic && !stream) step() })
function speaker() {
  if (!sound) { sound = new AudioContext({ sampleRate: 24000 }); volume = sound.createGain(); volume.connect(sound.destination) }
  volume.gain.value = want.volume ?? 1
  const id = want.speaker || ''
  if (sound.sinkId !== id) sound.setSinkId(id).catch(() => {})
  return sound
}
// Pieces are placed one right behind the other on the clock of the sound card, so that no gap can be heard.
function play(m) {
  if (m.turn < turn) return
  turn = m.turn
  const out = speaker(), b = m.sound.byteLength && out.createBuffer(1, m.sound.length, m.rate)
  if (!b) return
  b.copyToChannel(m.sound, 0)
  const s = out.createBufferSource(), rate = out.sampleRate, at = Math.max(ends, Math.ceil((out.currentTime + 0.04) * rate) / rate)
  s.buffer = b
  s.connect(volume)
  s.start(at)
  ends = at + b.duration
  live.add(s)
  s.onended = () => { live.delete(s); done() }
  if (said !== turn) { said = turn; say('playing', turn) }
}
// Without more to come the answer is over. Otherwise the next sentence is still being written.
function done() { if (live.size) return; if (last) { last = false; ends = 0; say('ended', turn) } else { const t = turn; setTimeout(() => { if (!live.size && said === t && turn === t) { said = -1; say('dry', t) } }, 400) } }
function hush(t) { turn = t; last = false; ends = 0; for (const s of live) { s.onended = null; s.stop() } live.clear() }
// Two soft notes: he is listening.
function tone() {
  const out = speaker(), g = out.createGain(), t = out.currentTime + 0.01
  g.connect(volume)
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22)
  for (const [f, at] of [[587, 0], [880, 0.08]]) { const o = out.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t + at); o.stop(t + 0.24) }
}
on((m) => {
  if (m.do === 'set') { want = m; step(); if (sound) speaker() }
  else if (m.do === 'play') play(m)
  else if (m.do === 'last') { if (m.turn === turn || turn < m.turn) { turn = m.turn; last = true; done() } }
  else if (m.do === 'hush') hush(m.turn)
  else if (m.do === 'tone') tone()
  else if (m.do === 'devices') list()
})
