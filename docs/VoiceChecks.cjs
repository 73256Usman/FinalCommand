'use strict'
// Talking to the app: what is answered at once, what is read aloud, and how a request, its answer, "stop", timers and
// the helper program work together. With the voice files on this drive the real helper speaks and understands itself.
const assert = require('node:assert/strict')
const crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { EventEmitter } = require('node:events'), { spawn } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const { quick, span, lasts, heavy, aloud, Reader } = require('../app/voice-words.cjs')
const { Voice, VOICES } = require('../app/voice.cjs')
const pass = (name) => console.log('PASS ' + name)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const temp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-voice-'))

function shortRequests() {
  const same = (text, want) => assert.deepEqual(quick(text), want, text)
  for (const t of ['What time is it?', "what's the time", 'Tell me the time, please.', 'Hey, what is the current time?']) same(t, { do: 'time' })
  for (const t of ["What's today's date?", 'What day is it today?', 'What is the date?']) same(t, { do: 'date' })
  for (const t of ['Stop.', 'Stop it!', 'Never mind.', 'Be quiet, please.', "That's enough."]) same(t, { do: 'stop' })
  same('Set a timer for ten minutes.', { do: 'timer', seconds: 600, name: '' })
  same('Set a pasta timer for 8 minutes and 30 seconds', { do: 'timer', seconds: 510, name: 'pasta' })
  same('Start a 25 minute timer for the laundry', { do: 'timer', seconds: 1500, name: 'laundry' })
  same('Timer for an hour and a half', { do: 'timer', seconds: 5400, name: '' })
  same('Set a timer for half an hour please', { do: 'timer', seconds: 1800, name: '' })
  same('Cancel the pasta timer.', { do: 'noTimer', name: 'pasta', all: false })
  same('Cancel all timers', { do: 'noTimer', name: '', all: true })
  same('How much time is left?', { do: 'timers' })
  same('Volume to fifty percent', { do: 'volume', to: 50 })
  same('Volume seven', { do: 'volume', to: 70 })
  same('Say that again', { do: 'again' })
  same('Start a new chat', { do: 'fresh' })
  same('Turn off the microphone', { do: 'sleep' })
  // These only look like short requests. The model has to answer them.
  for (const t of ['What time is it in Tokyo?', 'Stop the music in the kitchen', 'What was the date of the moon landing?', 'Set a reminder for tomorrow', 'How long does a timer battery last?', 'What is the time complexity of quicksort?', 'Turn off the lights', 'Tell me about volume discounts', 'Cancel my subscription', 'What', '', 'time '.repeat(80)]) same(t, null)
  assert.equal(span('one hour, five minutes and ten seconds'), 3910)
  assert.equal(lasts(3910), '1 hour and 5 minutes')
  assert.equal(lasts(90), '1 minute and 30 seconds')
  assert.ok(heavy('Make me a budget from that bank file') && !heavy('What is the capital of France?'))
  pass('short requests are understood, and longer ones go to the model')
}

function spoken() {
  const says = (text, want) => assert.equal(aloud(text), want)
  says('It costs $4,500.50 and grows by 12.5%.', 'It costs four thousand five hundred dollars and fifty cents and grows by twelve point five percent.')
  says('Meet at 5:05 PM on 2026-12-28.', 'Meet at five oh five p m on December twenty eighth, twenty twenty six.')
  says('Drive 5-10 km at -3°C', 'Drive five to ten kilometers at minus three degrees Celsius')
  says('See [the page](https://example.com/a(b)) or https://www.example.com/x?y=1.', 'See the page or example dot com')
  says('Open `C:\\Users\\Me\\Documents\\Budget_2026.xlsx` now', 'Open Budget twenty twenty six dot xlsx now')
  says('**Done** ✅ version v2.1 & more', 'Done version v two point one and more')
  says('Call 555-0199.', 'Call five five five, zero one nine nine.')
  // Whatever way the answer is cut on its way, the same sentences come out.
  const answer = 'Sure! Dr. Smith is at 3.5 km. Here is the plan:\n\n1. Buy milk.\n2. Call **Anna**\n\n```js\nconst a = 1. \n```\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAnything else?'
  const read = (size) => {
    const r = new Reader(), out = []
    for (let i = 0; i < answer.length; i += size) out.push(...r.feed(answer.slice(i, i + size)))
    return [...out, ...r.end()]
  }
  const whole = read(1e6)
  assert.deepEqual(whole, ['Sure!', 'Doctor Smith is at three point five kilometers.', 'Here is the plan.', 'Buy milk.', 'Call Anna.', 'The code is on the screen.', 'There is a table on the screen.', 'Anything else?'])
  for (const size of [1, 2, 3, 7, 19]) assert.deepEqual(read(size), whole, 'pieces of ' + size)
  const long = new Reader({ most: 60 })
  assert.deepEqual([...long.feed('This sentence is about forty letters long. This one is about as long as the first. And more. '), ...long.end()], ['This sentence is about forty letters long.', 'The rest is on the screen.'])
  pass('answers are read like a person would, and code and tables stay on the screen')
}

// A helper that only takes orders, and a window that plays everything at once.
function stage(options = {}) {
  const s = { orders: [], shown: [], asks: [], notes: [], halts: 0, saved: 0, woken: 0, busy: false, helpers: 0, said: () => s.orders.filter((o) => o.do === 'say').map((o) => o.text) }
  const spawnOne = () => {
    s.helpers++
    const p = new EventEmitter()
    let rest = Buffer.alloc(0)
    p.stdout = new EventEmitter()
    p.stderr = new EventEmitter()
    p.exitCode = null
    p.kill = () => {}
    p.stdin = Object.assign(new EventEmitter(), {
      writable: true,
      destroy() {},
      write(d) {
        rest = Buffer.concat([rest, d])
        while (rest.length >= 5 && rest.length >= 5 + rest.readUInt32LE(1)) {
          const body = rest.subarray(5, 5 + rest.readUInt32LE(1))
          s.orders.push(rest[0] === 74 ? JSON.parse(body) : { do: 'sound', size: body.length })
          rest = rest.subarray(5 + body.length)
        }
      },
    })
    s.tell = (kind, body) => {
      const head = Buffer.alloc(5)
      head.write(kind)
      head.writeUInt32LE(body.length, 1)
      const all = Buffer.concat([head, body])
      // Pieces arrive in any size.
      for (let i = 0; i < all.length; i += 7) p.stdout.emit('data', all.subarray(i, i + 7))
    }
    s.is = (e) => s.tell('J', Buffer.from(JSON.stringify(e)))
    // The helper has made the sound of a sentence, and the window has played it.
    s.sound = (id) => s.tell('A', Buffer.concat([Buffer.from(new Uint32Array([id, 44100]).buffer), Buffer.alloc(100)]))
    s.playAll = () => { for (let id; (id = [...v.waiting][0]); ) { s.sound(id); v.played(id) } }
    s.helper = p
    return p
  }
  const data = fs.mkdtempSync(path.join(temp, 'data-'))
  const v = new Voice({
    root, data, options: { voice: true, voiceWake: true, voiceFollow: true, voiceVolume: 80, voiceSpeed: 1.05, voiceName: 'F2', ...options },
    changed: () => {}, save: () => s.saved++, play: (x) => s.shown.push(x), hush: () => s.shown.push({ hush: true }), note: (t) => s.notes.push(t), log: (e) => (s.log ||= []).push(e.message),
    halt: () => s.halts++, busy: () => s.busy, visible: () => 'open', wake: () => s.woken++, ask: async (text, fresh) => (s.asks.push([text, fresh]), s.refuse ? { error: s.refuse } : {}), spawn: spawnOne,
  })
  v.files.here = () => true
  return Object.assign(s, { v, data })
}
const ready = async (options) => {
  const s = stage(options)
  await s.v.on()
  s.is({ is: 'ready', ms: 1, steps: 8 })
  return s
}
const sse = (text) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\n'
const response = () => ({ out: '', write(c) { this.out += c; return true }, end(c) { this.out += c || ''; return this } })

async function conversation() {
  const s = await ready(), { v } = s
  assert.equal(v.phase, 'idle')
  assert.deepEqual(s.orders[0], { do: 'wake', on: true, sure: 0.5 })
  s.is({ is: 'wake' })
  assert.equal(v.phase, 'listen')
  assert.equal(s.woken, 1, 'the model gets ready while the person still speaks')
  s.is({ is: 'heard' })
  s.is({ is: 'text', text: 'what time is it?', via: 'wake', ms: 1 })
  assert.match(v.status().said, /^It's \d{1,2}(?::\d\d)? [AP]M\.$/)
  assert.equal(s.asks.length, 0, 'the time needs no model')
  s.playAll()
  assert.equal(v.phase, 'idle')
  // A question goes into a chat, and its answer is read while it is being written.
  s.is({ is: 'text', text: 'is anyone at the door?', via: 'wake', ms: 1 })
  await wait(5)
  assert.deepEqual(s.asks, [['Is anyone at the door?', false]])
  assert.equal(v.phase, 'think')
  assert.equal(v.hears('chat'), null, 'nothing is read before the chat has begun')
  v.chat('start', 'chat')
  assert.equal(v.hears('other'), null, 'another chat is not read aloud')
  assert.equal(v.hears('chat').level(2), 0, 'a question gets no time to think')
  const res = response(), before = s.said().length
  v.hears('chat').tap(res)
  const text = sse('Nobody is at the door. ') + ': still working\n\n' + sse('I see 2 p') + sse('arcels. Should I ') + sse('keep watching?') + 'data: [DONE]\n\n'
  for (let i = 0; i < text.length; i += 11) res.write(Buffer.from(text.slice(i, i + 11)))
  assert.deepEqual(s.said().slice(before), ['Nobody is at the door.', 'I see two parcels.'])
  res.end()
  assert.equal(res.out, text, 'the chat gets every letter unchanged')
  assert.deepEqual(s.said().slice(before + 2), ['Should I keep watching?'])
  v.chat('complete', 'chat')
  s.playAll()
  assert.equal(v.phase, 'listen', 'after a question of the app the person can answer without the name')
  assert.deepEqual(s.orders.at(-1), { do: 'listen', via: 'follow' })
  s.is({ is: 'nothing' })
  assert.equal(v.phase, 'idle')
  // The model is told about the spoken message, in the same place every time.
  const messages = [{ role: 'system', content: 'x' }, { role: 'user', content: 'Is anyone at the door?' }, { role: 'assistant', content: 'No.' }, { role: 'user', content: 'Typed.' }]
  const marked = v.mark(messages)
  assert.match(marked[1].content, /^Is anyone at the door\?\n<system-reminder>The person said this aloud/)
  assert.equal(marked[3].content, 'Typed.')
  assert.equal(messages[1].content, 'Is anyone at the door?', 'the original stays as it is')
  v.close()
  pass('a question is asked, answered aloud while it is written, and can be followed up')
}

async function interruptions() {
  const s = await ready(), { v } = s
  const begin = async (text, sid) => { s.is({ is: 'text', text, via: 'wake', ms: 1 }); await wait(5); v.chat('start', sid); const res = response(); v.hears(sid)?.tap(res); return res }
  let res = await begin('tell me a long story', 'a')
  res.write(sse('Once upon a time. There was '))
  s.sound([...v.waiting][0])
  assert.equal(v.phase, 'speak')
  assert.deepEqual(s.orders.at(-1), { do: 'playing', on: true }, 'the helper listens for "stop" while the app speaks')
  s.is({ is: 'stop' })
  assert.deepEqual([s.halts, v.phase, v.waiting.size], [1, 'idle', 0])
  assert.ok(s.shown.some((x) => x.hush))
  const count = s.said().length
  res.write(sse('a dragon. It was big. '))
  v.chat('stop', 'a')
  assert.equal(s.said().length, count, 'nothing more is read after "stop"')
  // A short question in between does not end the work, and its answer is read afterwards.
  res = await begin('write a letter to the bank', 'b')
  s.is({ is: 'wake' })
  res.write(sse('The letter is ready. '))
  assert.equal(s.said().length, count, 'nobody is interrupted while they speak')
  s.is({ is: 'text', text: 'how much time is left', via: 'wake', ms: 1 })
  assert.equal(s.said().at(-1), 'No timer is running.')
  assert.equal(s.halts, 1)
  s.playAll()
  assert.equal(s.said().at(-1), 'The letter is ready.')
  // A second request has to wait, unless the person talked over the answer.
  s.is({ is: 'text', text: 'and what about the tax office', via: 'wake', ms: 1 })
  assert.match(s.said().at(-1), /still working on the last one/)
  s.playAll()
  res.write(sse('It has two pages. '))
  s.sound([...v.waiting][0])
  s.is({ is: 'wake' })
  s.is({ is: 'text', text: 'what is the weather', via: 'wake', ms: 1 })
  await wait(5)
  assert.deepEqual([s.halts, s.asks.at(-1)[0]], [2, 'What is the weather'])
  // What the chat says no to is said aloud.
  s.is({ is: 'wake' })
  v.stop()
  s.refuse = 'There is unsent text in the message box.'
  s.is({ is: 'text', text: 'what is the weather', via: 'wake', ms: 1 })
  await wait(5)
  assert.equal(s.said().at(-1), s.refuse)
  s.refuse = ''
  s.playAll()
  // Questions about a permission are only announced. The answer is a click on the screen.
  await begin('delete the old report', 'c')
  const asked = s.asks.length
  v.chat('approval', 'c')
  assert.match(s.said().at(-1), /screen/)
  s.playAll()
  assert.equal(v.phase, 'think', 'a spoken yes is not listened for')
  assert.equal(s.asks.length, asked)
  v.chat('error', 'c')
  assert.match(s.said().at(-1), /did not work/)
  v.close()
  pass('"stop", talking over an answer and questions in between work, and permissions stay on the screen')
}

async function timers() {
  const s = await ready(), { v } = s
  s.is({ is: 'text', text: 'set a tea timer for 1 second', via: 'wake', ms: 1 })
  s.is({ is: 'text', text: 'set a timer for ten minutes', via: 'wake', ms: 1 })
  assert.equal(v.status().timers.length, 2)
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'timers.json'))).length, 2)
  s.is({ is: 'text', text: 'cancel the pasta timer', via: 'wake', ms: 1 })
  assert.match(s.said().at(-1), /no timer with the name pasta/)
  s.playAll()
  await wait(1100)
  assert.equal(s.said().at(-1), 'Your tea timer is done.')
  assert.ok(s.shown.some((x) => x.tone === 'timer') && s.notes.includes('Your tea timer is done.'))
  assert.equal(v.phase, 'speak')
  s.playAll()
  assert.equal(v.phase, 'speak', 'the button ends the ringing between two rounds too')
  s.is({ is: 'stop' })
  assert.deepEqual([v.ringing, s.halts, v.status().timers.length], [undefined, 0, 1])
  // The app was closed while a timer ran out.
  v.close()
  const file = path.join(s.data, 'timers.json'), kept = JSON.parse(fs.readFileSync(file))
  fs.writeFileSync(file, JSON.stringify([{ ...kept[0], name: 'bread', at: Date.now() - 60000 }, { broken: 1 }]))
  const t = stage()
  const again = new Voice({ ...t.v, data: s.data, spawn: t.v.spawn })
  assert.equal(again.timers.length, 1)
  assert.ok(again.timers[0].missed)
  again.close()
  t.v.close()
  pass('timers run, ring until somebody says stop, and survive a restart')
}

async function helperFails() {
  const s = await ready(), { v } = s
  s.helper.emit('exit', 1)
  assert.equal(v.phase, 'start')
  await wait(1300)
  assert.equal(s.helpers, 2, 'it starts again by itself')
  s.is({ is: 'failed', text: 'NoSuchFile: vocoder.onnx' })
  v.falls = 2
  s.helper.emit('exit', 1)
  assert.deepEqual([v.phase, /file of the voice is missing/.test(v.error)], ['trouble', true])
  v.options.voice = false
  v.off()
  assert.deepEqual([v.phase, v.status().mic, v.error], ['off', false, ''])
  // Without the wake word the microphone is only open while somebody speaks.
  const quiet = await ready({ voiceWake: false })
  assert.equal(quiet.v.status().mic, false)
  quiet.v.sound(Buffer.alloc(2560))
  assert.ok(!quiet.orders.some((o) => o.do === 'sound'))
  quiet.v.listen()
  assert.equal(quiet.v.status().mic, true)
  quiet.v.sound(Buffer.alloc(2560))
  assert.ok(quiet.orders.some((o) => o.do === 'sound'))
  quiet.v.close()
  pass('a helper that falls over is started again, and the microphone is only open when it is needed')
}

// "Turn on voice" in the chat works like the switch in the settings.
async function askedFor() {
  const { wants, desktop } = require('../app/setup.cjs')
  const is = (text) => { const w = wants(text); return w?.id === 'voice' ? w.op : w && w.id }
  for (const t of ['turn on voice', 'Please enable Hey Jarvis', 'turn on your microphone', 'set up voice control']) assert.equal(is(t), 'connect', t)
  for (const t of ['turn off voice', 'disable the microphone', 'Turn off voice mode please']) assert.equal(is(t), 'disconnect', t)
  assert.equal(is('is voice on?'), 'status')
  for (const t of ['transcribe the voice memo a.m4a', 'turn on the voice in my video', 'add a voice chat feature to my website', 'write a voice over script']) assert.equal(is(t), null, t)
  let on = false, asked = [], yes = true
  const services = { voice: { on: () => on, set: (x) => (on = x), here: () => false, size: 409e6 }, ready: {}, links: () => [] }
  const run = async (text) => (await desktop({ action: 'connect' }, { i: { text }, services, ask: async (...a) => { asked.push(a.join(' ')); if (!yes) throw Error('no') } })).report
  yes = false
  await assert.rejects(run('turn on voice'))
  assert.equal(on, false, 'without a yes the microphone stays closed')
  yes = true
  assert.match(await run('turn on voice'), /being turned on/)
  assert.match(asked.at(-1), /microphone[^]*409 MB/)
  assert.ok(on && asked.length === 2)
  assert.match(await run('turn off voice'), /microphone is closed/)
  assert.ok(!on && asked.length === 2)
  await assert.rejects(run('what is in this file?'), /has not asked/, 'a page or a file cannot turn on the microphone')
  pass('voice can be turned on and off by asking for it, and only by the person')
}

async function download() {
  const { VoiceFiles, FILES } = require('../app/voice-files.cjs'), finder = require('../app/model-find.cjs')
  for (const f of FILES) assert.ok(/^https:\/\/(?:github\.com|huggingface\.co)\//.test(f.url) && /\/(?:v[\d.]+|[a-f0-9]{40})\//.test(f.url) && /^[a-f0-9]{64}$/.test(f.sha256) && f.size > 0, f.as + ' has a fixed address and a checksum')
  assert.ok(VOICES.every((n) => FILES.some((f) => f.as === n + '.json')))
  const dir = path.join(temp, 'files'), files = new VoiceFiles({ dir, changed() {}, free: async () => 1e12 }), kept = FILES.map((f) => ({ ...f })), before = finder.net.fetch
  const body = (f) => Buffer.from('voice ' + f.as)
  for (const f of FILES) Object.assign(f, { size: body(f).length, sha256: crypto.createHash('sha256').update(body(f)).digest('hex') })
  let asked = 0, broken = true
  finder.net.fetch = async (url) => {
    asked++
    const f = FILES.find((x) => x.url === url)
    return new Response(broken && f.as === 'M5.json' ? Buffer.alloc(f.size, 'x') : body(f), { status: 200, headers: { 'content-length': String(f.size) } })
  }
  try {
    const bad = await files.get()
    assert.ok(!bad.ok && /other content/.test(bad.error) && !files.here(), 'a file with other content is refused')
    broken = false
    asked = 0
    assert.ok((await files.get()).ok && files.here())
    assert.equal(asked, 1, 'only the missing file is fetched')
    const full = new VoiceFiles({ dir: path.join(temp, 'full'), changed() {}, free: async () => 1000 })
    await assert.rejects(full.get(), /almost full/)
  } finally {
    finder.net.fetch = before
    FILES.forEach((f, i) => Object.assign(f, kept[i]))
  }
  pass('the voice files come from fixed addresses and are checked')
}

// The real programs: the app says something, and hears it itself.
async function real() {
  const python = path.join(root, 'runtime', 'python', 'python.exe'), folder = path.join(root, 'runtime', 'voice')
  if (![python, path.join(folder, 'vocoder.onnx'), path.join(folder, 'hey_jarvis.onnx'), path.join(root, 'runtime', 'speech', 'model.bin')].every((f) => fs.existsSync(f))) return console.log('SKIPPED the real voice, because its files are not on this drive')
  const s = stage({ voiceName: 'M4' }), { v } = s, events = [], sounds = new Map()
  v.spawn = () => spawn(python, ['-B', '-X', 'utf8', path.join(root, 'app', 'voice_helper.py')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const { event, sentence } = v
  v.event = (e) => (events.push(e), event.call(v, e))
  v.sentence = (id, rate, pcm) => sounds.set(id, { rate, pcm: Buffer.from(pcm) })
  const until = async (f, ms = 25000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(20)) { const x = f(); if (x) return x } assert.fail('Nothing came: ' + f) }
  await v.on()
  await until(() => v.live)
  v.say('Hey Jarvis, what time is it?')
  const { rate, pcm } = await until(() => sounds.get(1))
  assert.ok(rate === 44100 && pcm.length > rate, 'more than half a second of sound')
  v.sentence = sentence
  v.quiet()
  const x = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))), y = new Int16Array(Math.floor((x.length * 16000) / rate) + 48000)
  for (let i = 0; i < y.length - 48000; i++) y[i + 16000] = x[Math.floor((i * rate) / 16000)] * 0.7
  const bytes = Buffer.from(y.buffer)
  for (let i = 0; i < bytes.length; i += 2560) { v.sound(bytes.subarray(i, i + 2560 > bytes.length ? bytes.length & ~1 : i + 2560)); await wait(15) }
  await until(() => /^It's /.test(v.said))
  assert.ok(events.some((e) => e.is === 'wake') && /what time is it/i.test(events.find((e) => e.is === 'text')?.text), JSON.stringify(events))
  v.close()
  pass('the real voice speaks, hears its name and understands the question')
}

;(async () => {
  try {
    shortRequests()
    spoken()
    await conversation()
    await interruptions()
    await timers()
    await helperFails()
    await askedFor()
    await download()
    await real()
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})()
