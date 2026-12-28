'use strict'
// Talking to the app. The microphone sound goes to a helper program on this PC that waits for "Hey Jarvis", writes
// down what follows and speaks the answers. Short requests such as the time or a timer are answered right here.
// Everything else goes into a Work chat like a typed message, with the same permissions as any other message.
const fs = require('node:fs'),
  path = require('node:path')
const { quick, lasts, clockWords, dayWords, heavy, aloud, Reader } = require('./voice-words.cjs')
const { VoiceFiles, total } = require('./voice-files.cjs')
const VOICES = ['M1', 'M2', 'M3', 'M4', 'M5', 'F1', 'F2', 'F3', 'F4', 'F5']
const pick = (list) => list[Math.floor(Math.random() * list.length)]

class Voice {
  // root: folder of the app, data: its data folder, options: the settings, changed: something to show is new,
  // play/hush: sound to the window, ask: puts a request into a chat, halt: ends the answer that is being written,
  // busy: is any answer being written, wake: loads the model, note: a line on the screen.
  constructor(o) {
    Object.assign(this, o)
    this.dir = path.join(this.root, 'runtime', 'voice')
    this.files = new VoiceFiles({ dir: this.dir, changed: () => this.changed() })
    this.heard = this.said = this.last = this.error = ''
    this.ear = '' // listen: somebody speaks. write: it is being written down.
    this.waiting = new Set() // Sentences that were not played to their end yet.
    this.id = this.falls = 0
    this.turn = null // The request that a chat is working on.
    this.asked = new Set()
    this.timers = this.kept()
    for (const t of this.timers) this.arm(t)
  }
  // ---- What the window shows ----
  get live() {
    return !!this.helper && this.ready
  }
  get phase() {
    if (this.files.working) return 'get'
    if (!this.options.voice) return 'off'
    if (this.error) return 'trouble'
    if (!this.live) return 'start'
    return this.ear || (this.waiting.size || this.ringing ? 'speak' : this.turn && !this.turn.over ? 'think' : 'idle')
  }
  status() {
    const d = this.files.working ? this.files.state : null
    return {
      phase: this.phase,
      // The microphone is only open while there is something to hear.
      mic: this.live && !!this.options.voice && (this.options.voiceWake !== false || this.ear === 'listen'),
      heard: this.heard,
      said: this.said,
      error: this.error,
      deaf: this.deaf || '',
      here: this.files.here(),
      size: total,
      done: d?.done || 0,
      total: d?.total || 0,
      timers: this.timers.map(({ id, name, at }) => ({ id, name, at })),
    }
  }
  show(more) {
    Object.assign(this, more)
    if (!this.closed) this.changed()
  }
  // ---- On and off ----
  async on() {
    this.show({ error: '' })
    if (!this.files.here()) {
      const got = await this.files.get().catch((e) => ({ ok: false, error: e.message }))
      if (this.closed) return false
      if (!got.ok) {
        this.options.voice = false
        this.save()
        this.show({ error: got.stopped ? '' : got.error || 'The voice could not be downloaded. Please try again.' })
        return false
      }
    }
    if (this.closed || !this.options.voice) return false
    this.falls = 0
    this.start()
    return true
  }
  off() {
    clearTimeout(this.again)
    void this.files.cancel()
    this.quiet()
    this.turn = null
    this.ear = ''
    this.end()
    this.show({ heard: '', said: '', error: '' })
  }
  close() {
    this.closed = true
    clearTimeout(this.again)
    clearTimeout(this.slow)
    this.files.close()
    for (const t of this.timers) clearTimeout(t.clock)
    this.end()
  }
  end() {
    const p = this.helper
    this.helper = null
    this.ready = false
    if (!p) return
    p.stdin.destroy()
    if (this.closed) p.kill()
    else setTimeout(() => p.exitCode === null && p.kill(), 1500).unref?.()
  }
  start() {
    if (this.helper || this.closed) return
    this.trouble = this.failed = ''
    const p = (this.helper = this.spawn())
    this.show()
    let parts = [], size = 0
    p.stdin.on('error', () => {})
    p.stderr?.on('data', (d) => (this.trouble = (this.trouble + d).slice(-600)))
    p.stdout.on('data', (d) => {
      if (this.helper !== p) return
      parts.push(d)
      size += d.length
      while (size >= 5) {
        if (parts.length > 1) parts = [Buffer.concat(parts)]
        const all = parts[0], n = all.readUInt32LE(1)
        if (size < 5 + n) return
        parts = [all.subarray(5 + n)]
        size -= 5 + n
        const body = all.subarray(5, 5 + n)
        try {
          if (all[0] === 74) this.event(JSON.parse(body))
          else if (all[0] === 65) this.sentence(body.readUInt32LE(0), body.readUInt32LE(4), body.subarray(8))
        } catch (e) {
          this.log(e)
        }
      }
    })
    const gone = (why) => {
      if (this.helper !== p) return
      this.quiet()
      this.helper = null
      this.ready = false
      this.ear = ''
      if (this.closed || !this.options.voice) return
      this.log(Error('The voice helper stopped. ' + why + ' ' + (this.failed || this.trouble)))
      // Once is an accident. A helper that keeps falling over is left alone until the person tries again.
      if (++this.falls > 2) return this.show({ error: this.failed || 'The voice stopped working. Turn it off and on again. If that does not help, restart the app.' })
      this.again = setTimeout(() => this.options.voice && this.start(), 1200 * this.falls)
      this.show()
    }
    p.once('error', (e) => gone(e.message))
    p.once('exit', (code) => gone('Code ' + code + '.'))
  }
  put(kind, data) {
    if (!this.helper?.stdin.writable) return
    const head = Buffer.alloc(5)
    head.write(kind, 'latin1')
    head.writeUInt32LE(data.length, 1)
    this.helper.stdin.write(Buffer.concat([head, data]))
  }
  order(o) {
    this.put('J', Buffer.from(JSON.stringify(o)))
  }
  // The settings of the wake word reach the helper at its start and whenever they change.
  tune() {
    if (this.live) this.order({ do: 'wake', on: this.options.voiceWake !== false, sure: { low: 0.7, normal: 0.5, high: 0.35 }[this.options.voiceEar] || 0.5 })
  }
  // Sound of the microphone, 16 bit at 16 kHz.
  sound(data) {
    if (this.live && data.length <= 64000 && data.length % 2 === 0 && this.status().mic) this.put('A', data)
  }
  // ---- What the helper reports ----
  event(e) {
    if (e.is === 'ready') {
      this.ready = true
      setTimeout(() => this.live && (this.falls = 0), 60000).unref?.()
      this.tune()
      this.show({ error: '' })
      this.missed()
    } else if (e.is === 'wake') {
      this.quiet()
      this.wake()
      this.play({ tone: 'on' })
      this.show({ ear: 'listen', heard: '', said: '' })
    } else if (e.is === 'heard') {
      this.play({ tone: 'off' })
      this.show({ ear: 'write' })
    } else if (e.is === 'more') this.show({ ear: 'listen' })
    else if (e.is === 'text') {
      const text = e.text[0].toUpperCase() + e.text.slice(1)
      this.show({ ear: '', heard: text, said: '' })
      void this.request(text)
    } else if (e.is === 'nothing') {
      this.ear = ''
      this.next()
    } else if (e.is === 'stop') this.stop()
    else if (e.is === 'trouble') this.log(Error(e.text))
    else if (e.is === 'failed') this.failed = /NoSuchFile|No such file|doesn.t exist/i.test(e.text) ? 'A file of the voice is missing. Turn the voice off and on again.' : 'The voice could not start on this PC. ' + e.text.slice(0, 160)
  }
  // The button, or a question of the app that waits for an answer.
  listen(via = 'button') {
    if (!this.live) return
    this.quiet()
    this.wake()
    this.order({ do: 'listen', via })
    if (via === 'button') this.play({ tone: 'on' })
    this.show(via === 'button' ? { ear: 'listen', heard: '', said: '' } : { ear: 'listen' })
  }
  // "Stop", or a second click on the button: whatever the voice does right now ends.
  stop() {
    if (this.ear) this.order({ do: 'cancel' })
    // A timer that rings is all that ends then.
    if (this.ringing) return this.quiet(), this.show()
    const t = this.turn
    this.quiet()
    this.ear = ''
    this.turn = null
    if (t && !t.over && !t.typed) this.halt()
    this.show()
  }
  // ---- Speaking ----
  // A line of the app itself, shown beside the button as well. The voice reads numbers better in words.
  answer(text, follow = false) {
    this.follow = follow
    this.show({ said: text, last: text })
    this.say(aloud(text))
    this.next()
  }
  say(text) {
    if (!this.live || !text) return
    const id = ++this.id, voice = this.options.voiceName
    this.waiting.add(id)
    this.order({ do: 'say', id, text, voice: VOICES.includes(voice) ? voice : VOICES[0], speed: this.options.voiceSpeed || 1.05 })
  }
  sentence(id, rate, pcm) {
    if (!this.waiting.has(id)) return
    if (!pcm.length) return this.played(id)
    if (!this.loud) this.order({ do: 'playing', on: (this.loud = true) })
    this.play({ id, rate, pcm })
  }
  // The window has played a sentence to its end.
  played(id) {
    if (this.waiting.delete(id)) this.next()
  }
  // Decides what comes after a sentence, a request or an answer.
  next() {
    if (!this.live) return
    const t = this.turn
    if (!this.ear && !this.waiting.size && t?.held.length) for (const s of t.held.splice(0)) this.say(s)
    if (this.ear || this.waiting.size) return this.show()
    if (this.loud && !this.ringing) this.order({ do: 'playing', on: (this.loud = false) })
    if (t?.over) this.turn = null
    if (this.follow && !this.turn) {
      this.follow = false
      if (this.options.voiceFollow !== false) return this.listen('follow')
    }
    this.show()
  }
  // Ends the sound at once. An answer that was cut off stays quiet, one that has not begun is still read later.
  quiet() {
    this.follow = false
    this.ringing = clearTimeout(this.ringing)
    if (this.waiting.size) {
      if (this.turn?.spoke) this.turn.mute = true
      this.waiting.clear()
      this.hush()
      this.order({ do: 'hush' })
    }
    if (this.loud) this.order({ do: 'playing', on: (this.loud = false) })
  }
  // ---- Requests ----
  async request(text) {
    const q = quick(text)
    if (q) return this.short(q)
    const old = this.turn
    if (old && !old.over && !old.mute) return this.answer('I am still working on the last one. Say stop to end it.')
    if (old && !old.over) {
      // The person talked over the last answer, so they are done with it.
      this.turn = null
      this.halt()
    }
    const turn = (this.turn = this.begin({ text, heavy: heavy(text) }))
    this.asked.add(text)
    if (this.asked.size > 300) this.asked.delete(this.asked.values().next().value)
    this.show()
    for (let i = 0; old && this.busy() && i < 40; i++) await new Promise((r) => setTimeout(r, 100))
    if (this.turn !== turn) return
    const fresh = !!this.fresh
    this.fresh = false
    turn.sent = true
    const put = this.busy() ? { error: 'The app is still working on something else. Please ask me again when it is done.' } : await this.ask(text, fresh).catch((e) => ({ error: e.message }))
    if (this.turn !== turn) return
    if (put?.error) {
      this.turn = null
      return this.answer(put.error)
    }
    // Silence feels like a failure, so a slow answer is announced once.
    clearTimeout(this.slow)
    this.slow = setTimeout(() => {
      if (this.turn !== turn || turn.over || turn.spoke || this.waiting.size || this.ear) return
      this.say(pick(turn.heavy ? ['I am on it.', 'Let me work on that.', 'On it. This takes a moment.'] : ['One moment.', 'Let me see.', 'Let me check.']))
      this.show()
    }, turn.heavy ? 900 : 2500)
    // The chat never took it. That is rare, and saying nothing would be worse.
    setTimeout(() => {
      if (this.turn !== turn || turn.sid) return
      this.turn = null
      this.answer('That did not reach the chat. Please try it again.')
    }, 20000).unref?.()
  }
  begin(more) {
    return { sid: '', reader: new Reader(), held: [], spoke: false, mute: false, over: false, ...more }
  }
  // What happens in the chats. The first one that starts after a request is the one that got it.
  chat(kind, sid) {
    const t = this.turn
    if (kind === 'start') {
      if (t?.sent && !t.sid) t.sid = sid
      else if (!t && this.live && this.options.voiceAll && this.visible() === sid) this.turn = this.begin({ sid, typed: true })
      return this.show()
    }
    if (!t || t.sid !== sid) return
    if (kind === 'approval') {
      if (!t.typed) this.speak(t, pick(['I need your OK for the next step. It is on the screen.', 'One question before I go on. Please look at the screen.']))
      return
    }
    t.over = true
    this.read(t, t.reader.end())
    if (kind === 'complete' && !t.spoke && !t.mute) this.speak(t, 'That is done. The details are on the screen.')
    if (kind === 'error' && !t.mute) this.speak(t, 'That did not work. The details are on the screen.')
    if (kind === 'stop') t.held = []
    if (t.said) this.last = t.said.join(' ')
    this.follow = kind === 'complete' && !t.typed && !t.mute && /\?["')\]]*$/.test(t.said?.at(-1) || '')
    this.next()
  }
  read(t, lines) {
    for (const s of lines) this.speak(t, s)
  }
  speak(t, s) {
    if (t.mute || this.turn !== t) return
    t.spoke = true
    ;(t.said ||= []).push(s)
    // Nothing is read out while somebody is speaking.
    t.held.push(s)
    if (!this.ear) for (const x of t.held.splice(0)) this.say(x)
    this.show()
  }
  // ---- For the bridge to the model ----
  // The answer of this chat is read aloud. Everything that is written to it passes by here.
  hears(sid) {
    const t = this.turn
    if (!t || t.sid !== sid || t.over) return null
    return {
      // A voice has to answer soon. Only real work gets time to think, and never more than a little.
      level: (level) => (t.typed ? level : Math.min(level, t.heavy ? 1 : 0)),
      tap: (res) => {
        const words = new (require('node:string_decoder').StringDecoder)('utf8'), write = res.write.bind(res), end = res.end.bind(res)
        let rest = ''
        const take = (chunk) => {
          if (chunk === undefined || chunk === null || typeof chunk === 'function') return
          try {
            rest += typeof chunk === 'string' ? chunk : words.write(chunk)
            const lines = rest.split('\n')
            rest = lines.pop()
            for (const l of lines) {
              if (!l.startsWith('data: {')) continue
              const text = JSON.parse(l.slice(6)).choices?.[0]?.delta?.content
              if (typeof text === 'string') this.read(t, t.reader.feed(text))
            }
          } catch (e) {
            this.log(e)
          }
        }
        res.write = (chunk, ...more) => (take(chunk), write(chunk, ...more))
        res.end = (chunk, ...more) => {
          take(chunk)
          take('\n')
          this.read(t, t.reader.end())
          return end(chunk, ...more)
        }
      },
    }
  }
  // Tells the model which messages were spoken. It stands in the same place in every later request of the chat,
  // so the part that the model has already read stays the same.
  mark(messages) {
    if (!this.asked.size) return messages
    const { typed } = require('./places.cjs')
    return messages.map((m) => {
      if (m.role !== 'user') return m
      const list = Array.isArray(m.content), text = list ? m.content.find((p) => p.type === 'text')?.text : m.content
      if (typeof text !== 'string' || !this.asked.has(typed(text).trim())) return m
      return { ...m, content: list ? [...m.content, { type: 'text', text: SPOKEN }] : m.content + SPOKEN }
    })
  }
  // ---- Short requests ----
  short(q) {
    const o = this.options, now = new Date()
    const change = (key, v, said) => {
      o[key] = v
      this.save()
      this.answer(said)
    }
    const volume = (by) => {
      const v = Math.max(10, Math.min(100, (o.voiceVolume ?? 80) + by))
      change('voiceVolume', v, by < 0 ? 'Quieter now.' : v === 100 ? 'This is as loud as I can speak.' : 'Louder now.')
    }
    const speed = (by) => change('voiceSpeed', Math.round(Math.max(0.8, Math.min(1.5, (o.voiceSpeed || 1.05) + by)) * 100) / 100, by > 0 ? 'I speak a bit faster now.' : 'I speak a bit slower now.')
    const acts = {
      stop: () => this.stop(),
      time: () => this.answer("It's " + clockWords(now) + '.'),
      date: () => this.answer("It's " + dayWords(now) + '.'),
      timer: () => this.timer(q),
      noTimer: () => this.noTimer(q),
      timers: () => {
        const all = this.timers.map((t) => `${t.name ? 'the ' + t.name + ' timer' : this.timers.length > 1 ? 'the timer for ' + lasts(t.seconds) : 'your timer'} has ${lasts(Math.max(1, (t.at - now) / 1000))} left`).join(', and ')
        this.answer(all ? all[0].toUpperCase() + all.slice(1) + '.' : 'No timer is running.')
      },
      again: () => {
        this.answer(this.last || 'I have not said anything yet.')
      },
      louder: () => volume(15),
      quieter: () => volume(-15),
      volume: () => change('voiceVolume', Math.max(5, q.to), 'Volume is at ' + Math.max(5, q.to) + '%.'),
      slower: () => speed(-0.12),
      faster: () => speed(0.12),
      fresh: () => {
        this.fresh = true
        this.answer('Okay, a new chat. What would you like to know?', true)
      },
      sleep: () => {
        change('voiceWake', false, 'Okay. I stop listening until you press the microphone button.')
        this.tune()
      },
      thanks: () => this.answer(pick(["You're welcome.", 'Any time.', 'My pleasure.'])),
      here: () => this.answer("Yes, I'm here. What can I do for you?", true),
    }
    acts[q.do]()
  }
  // ---- Timers ----
  kept() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.data, 'timers.json'), 'utf8')).filter((t) => Number.isFinite(t.at) && Number.isFinite(t.seconds) && typeof t.name === 'string').slice(0, 20)
    } catch {
      return []
    }
  }
  keep() {
    try {
      fs.writeFileSync(path.join(this.data, 'timers.json'), JSON.stringify(this.timers.map(({ id, name, seconds, at }) => ({ id, name, seconds, at }))))
    } catch (e) {
      this.log(e)
    }
    this.show()
  }
  timer({ seconds, name }) {
    if (seconds > 86400) return this.answer('A timer can run for up to a day.')
    if (this.timers.length >= 20) return this.answer('There are twenty timers already. Please cancel one first.')
    const t = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), name, seconds, at: Date.now() + seconds * 1000 }
    this.timers.push(t)
    this.timers.sort((a, b) => a.at - b.at)
    this.arm(t)
    this.keep()
    this.answer(`Okay, ${lasts(seconds)}${name ? ' for ' + name : ''}, starting now.`)
  }
  noTimer({ name, all }) {
    if (!this.timers.length) return this.answer('No timer is running.')
    const some = name ? this.timers.filter((t) => t.name === name) : all || this.timers.length === 1 ? this.timers : []
    if (name && !some.length) return this.answer(`I have no timer with the name ${name}.`)
    if (!some.length) return this.answer(`${this.timers.length} timers are running. Say cancel all timers, or tell me which one.`, true)
    for (const t of [...some]) this.drop(t.id)
    this.answer(some.length > 1 ? 'All timers are cancelled.' : 'The timer is cancelled.')
  }
  drop(id) {
    clearTimeout(this.timers.find((t) => t.id === id)?.clock)
    this.timers = this.timers.filter((t) => t.id !== id)
    this.keep()
  }
  arm(t) {
    const left = t.at - Date.now()
    // What ended while the app was closed is told once the voice is ready.
    if (left < -2000) return void (t.missed = true)
    t.clock = setTimeout(() => this.due(t), Math.max(0, left))
  }
  due(t) {
    this.drop(t.id)
    const text = t.name ? `Your ${t.name} timer is done.` : `Your timer for ${lasts(t.seconds)} is done.`
    this.note(text)
    let rounds = 0
    const ring = () => {
      // Nobody is interrupted while they speak.
      if (this.ear) return void (this.ringing = setTimeout(ring, 1500))
      this.play({ tone: 'timer' })
      if (this.live) {
        if (!this.loud) this.order({ do: 'playing', on: (this.loud = true) })
        this.say(aloud(text))
      }
      this.ringing = ++rounds < 3 ? setTimeout(ring, 12000) : clearTimeout(this.ringing)
      this.show({ said: text, last: text })
    }
    clearTimeout(this.ringing)
    ring()
  }
  missed() {
    const old = this.timers.filter((t) => t.missed)
    if (!old.length) return
    for (const t of old) this.drop(t.id)
    const t = old.at(-1), recent = Date.now() - t.at < 12 * 3600000
    if (recent) this.answer(`Your ${t.name ? t.name + ' timer' : 'timer for ' + lasts(t.seconds)} ended at ${clockWords(new Date(t.at))}, while the app was closed.`)
  }
}
const SPOKEN = '\n<system-reminder>The person said this aloud and hears your answer read out by a voice. Answer as in a conversation: the answer first, in one to three short sentences, without lists, tables, headings, links or code. Only say more when the person asks for it. A long result belongs in a file, or on the screen after the short answer. Speech recognition may have misheard a word, so take the most likely meaning.</system-reminder>'
module.exports = { Voice, VOICES }
