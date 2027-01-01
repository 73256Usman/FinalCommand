'use strict'
// Joins the voice with the window: its settings, the button in the message box, the key and the hidden page.
// While the voice is off, only this file is there. It opens nothing and starts nothing.
const { app, BrowserWindow, ipcMain, globalShortcut, session } = require('electron')
const fs = require('node:fs'), path = require('node:path')
const KEYS = { 'Alt+Shift+V': 'Alt + Shift + V', 'Control+Alt+V': 'Ctrl + Alt + V', 'Control+Shift+Space': 'Ctrl + Shift + Space', F9: 'F9' }
const CHOICES = ['voice', 'voiceName', 'voiceKind', 'voiceMic', 'voiceSpeaker', 'voiceSpeed', 'voiceVolume', 'voiceWake', 'voiceKey', 'voiceStyle', 'voiceCall', 'voiceSounds', 'voiceFlow']
// host: at, options, view(), win, engine(), bridge(), mode(), home, online(), models(), wake(), save, apply, problems
function desk(host) {
  const { at, options } = host
  let voice, key = '', puts = 0, metering = 0
  const chat = () => { const v = host.view(); return v && host.online() && !v.webContents.isDestroyed() ? v.webContents : null }
  const make = () => {
    if (voice) return voice
    const { Voice } = require('./index.cjs')
    return (voice = new Voice({
      root: at('.'), dir: at('models', 'voice'), temp: app.getPath('temp'), engine: at('runtime', 'harness', 'node_modules', 'sherpa-onnx-node'), options,
      node: at('runtime', 'harness', 'node.exe'), python: require('../platform-env.cjs').pythonBin(at('.')),
      page, put, halt, tell, card, record: (x) => require('../logger.cjs').logTalk(x), save: () => host.save(),
      answer: (sid) => answer(sid),
      ask, soon, rouse, calm: () => !host.bridge()?.active, store: at('data', 'cache', 'voice'),
      note: (text) => chat()?.send('fc-note', text),
      slip: (e) => host.problems.slip(e) && host.problems.note('voice', e),
    }))
  }
  function tell(state) {
    chat()?.send('fc-voice', { on: state.ready, phase: state.phase, name: state.name, words: state.words })
    if (!host.win.isDestroyed()) host.win.webContents.send('fc-voice', { ...state, can: can() })
  }
  // A page of its own, with a store of its own. It may use the microphone, reaches no network and is never shown.
  async function page(from) {
    const own = session.fromPartition('persist:voice'), mine = path.join(__dirname, 'page.html')
    const audio = (what, more) => what === 'media' && !(more?.mediaTypes || [more?.mediaType]).includes('video')
    own.setPermissionRequestHandler((w, what, yes, more) => yes(w === win?.webContents && (audio(what, more) || what === 'speaker-selection')))
    own.setPermissionCheckHandler((w, what, _o, more) => (!w || w === win?.webContents) && (audio(what, more) || what === 'speaker-selection'))
    own.webRequest.onBeforeRequest((r, answer) => answer({ cancel: !/^(?:file|blob|devtools):/.test(r.url) }))
    const win = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, webPreferences: { preload: path.join(__dirname, 'page-preload.cjs'), session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } })
    const wc = win.webContents
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e) => e.preventDefault())
    const hear = (e, what, body) => { if (e.sender === wc && e.senderFrame === wc.mainFrame && typeof what === 'string') from(what, body) }
    ipcMain.on('voice', hear)
    const close = () => { ipcMain.off('voice', hear); if (!win.isDestroyed()) win.destroy() }
    wc.on('render-process-gone', () => { close(); if (voice) { voice.sheet = undefined; voice.trouble(Error('The sound stopped. Please try again.')) } })
    await win.loadFile(mine)
    return { send: (m) => !wc.isDestroyed() && wc.send('voice', m), close }
  }
  // Writes the words into the open chat and sends them, exactly like a person who types.
  async function put(text, over = false) {
    const wc = chat()
    if (!wc) return { problem: 'The chat is not ready yet. Please say it again in a moment.' }
    const id = ++puts
    return new Promise((done) => {
      const end = (r) => { clearTimeout(late); ipcMain.off('fc-voice-put', got); host.doze(); done(r) }
      const late = setTimeout(() => end({ problem: 'Your words could not be sent. Please try again.' }), 15000)
      const got = (e, n, r) => {
        if (e.sender !== wc || e.senderFrame !== wc.mainFrame || n !== id) return
        const sid = /^[a-zA-Z0-9_.-]{1,144}$/.test(r?.sid || '') ? r.sid : ''
        end({ sid, queued: r?.queued === true, problem: typeof r?.problem === 'string' ? r.problem.slice(0, 200) : '' })
      }
      ipcMain.on('fc-voice-put', got)
      // In a small window the page nearly stands still. For this moment it has to work at full speed.
      wc.setBackgroundThrottling(false)
      wc.send('fc-voice-put', id, text, !!require('../open-thing.cjs').wants(text), over)
    })
  }
  // Presses Stop in the chat, when it is still the one on the screen.
  function halt(sid) { chat()?.send('fc-voice-halt', sid) }
  // The finished answer lies in the chat file, sometimes a moment later.
  async function answer(sid) {
    for (let i = 0; i < 8; i++) {
      const text = await require('../reports.cjs').last(host.home, sid).catch(() => '')
      if (text) return text
      await new Promise((r) => setTimeout(r, 150))
    }
    return ''
  }
  // One short question to the model that is loaded. It waits behind nothing, so a chat that works is never held up.
  async function ask(messages, max, signal) {
    const bridge = host.bridge(), engine = host.engine()
    if (!engine?.state.loaded || !bridge || bridge.active) throw Error('The model is busy.')
    // On a slow PC the question alone would take longer than anybody waits. There the answer itself is read.
    // A very small model mixes facts up when it tells them again.
    if ((engine.state.model?.size || Infinity) < 2.2e9) throw Error('This model is too small for that.')
    const known = require('../device-tuning.cjs').recall(engine.state.hardware, engine.state.model), length = messages.reduce((n, m) => n + m.content.length, 0) / 4
    if (known.read && known.write && length / known.read + 45 / known.write > 6) throw Error('This would take too long.')
    bridge.learning?.abort()
    const r = await engine.json('/v1/chat/completions', {
      model: 'local', stream: false, temperature: 0.5, top_p: 0.9, max_tokens: max, cache_prompt: true, messages,
      chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
    }, AbortSignal.any([signal, bridge.abort.signal, AbortSignal.timeout(9000)]))
    return r?.choices?.[0]?.message?.content || ''
  }
  // What the app wants to know about a request in Work before the model answers it. That is asked while the person is still silent for the last moment
  // of the pause, in the second place of the engine, so the chat in the first one stays as it is. While the first one reads, the second one waits, so
  // reading ahead for the next chat stops for this moment.
  function soon(text) {
    const bridge = host.bridge(), engine = host.engine()
    if (host.mode() !== 'work' || !engine?.state.loaded || !engine.state.places || !bridge || bridge.active) return
    bridge.learning?.abort()
    bridge.ahead.pause(3000)
    require('../truth.cjs').soon(engine, text)
  }
  // A model that has left the memory comes back while the person still talks. The rules and tools that every chat begins with are read at once.
  function rouse() {
    if (!host.engine()) return
    const here = host.engine().state.loaded, up = host.wake()
    if (!here) return Promise.resolve(up || host.engine().loading).then(() => void host.bridge()?.ahead.look().catch(() => {}))
  }
  // The natural voice needs a graphics card of its own with room beside a model.
  const can = () => { const g = host.engine()?.state.hardware?.gpu; return !!g && !g.shared && (g.total || 0) >= 5500 }
  // It only comes onto the card after the model has taken its place there.
  const card = () => { const e = host.engine(); return can() && !e.loading && (e.state.loaded || !host.models()) }
  function keys() {
    const want = voice?.ready && options.voiceKey !== 'off' ? options.voiceKey : ''
    if (want === key) return
    if (key) globalShortcut.unregister(key)
    key = want
    if (voice) voice.keyWorks = !want || globalShortcut.register(want, () => void voice.talk())
  }
  async function sync() {
    if (!options.voice && !voice) return
    make()
    if (options.voice && options.voiceKind === 'natural' && host.engine()?.state.hardware && !can()) options.voiceKind = 'Hugh'
    await voice.sync()
    keys()
    voice.show()
  }
  return {
    sync,
    // What the engine asks before it uses the memory of the card.
    // wants: the natural voice is chosen, so it comes onto the card whenever somebody talks.
    guest: { wants: () => !!options.voice && options.voiceKind === 'natural', held: () => !!voice?.held(), speaking: () => !!voice?.speaking(), leave: async () => { await voice?.leave() } },
    event: (kind, sid) => voice?.event(kind, sid),
    answered: (sid) => voice?.answered(sid),
    follow: (sid) => voice?.follow(sid),
    aloud: (sid, messages) => voice?.aloud(sid, messages),
    level: (sid, mode, level) => voice?.level(sid, mode, level),
    thought: (sid) => voice?.thought(sid),
    act: (what) => { if (what === 'talk') { if (voice?.ready) void voice.talk(); else host.win.webContents.send('fc-panel', 'voice') } else if (what === 'stop') voice?.stop() },
    show: () => voice?.show(),
    ready: () => !!voice?.ready,
    // False while a part of the voice is on its way.
    tidy: () => { const v = make(); if (!v.getting && !v.extra) v.parts.rest(options.voiceKind === 'natural'); return !v.getting && !v.extra },
    close: () => { if (key) globalShortcut.unregister(key); key = ''; voice?.close(); voice = undefined },
    calls: {
      voice: () => {
        const v = make()
        void v.list().catch(() => {})
        return { ...v.state(), can: can(), keys: KEYS, opts: Object.fromEntries(CHOICES.map((k) => [k, options[k]])) }
      },
      voiceSet: async (p) => {
        const v = make(), before = { ...options }
        // Only the voice itself learns how a name sounds.
        if (p?.voiceSounds !== undefined) p = { ...p, voiceSounds: options.voiceSounds }
        if (typeof p?.voiceName === 'string') {
          const words = require('./words.cjs')
          if (!words.usable(p.voiceName)) throw Error('Use letters only for the name, between 2 and 24 of them.')
          p = { ...p, voiceName: words.clean(p.voiceName) }
        }
        if (typeof p?.voiceCall === 'string') {
          const manner = require('./manner.cjs')
          if (!manner.fits(p.voiceCall)) throw Error('Use letters only for what you are called, at most 24 of them, or leave it empty.')
          p = { ...p, voiceCall: manner.call(p.voiceCall) }
        }
        host.apply(Object.fromEntries(CHOICES.filter((k) => k in (p || {})).map((k) => [k, p[k]])))
        if (options.voiceKind === 'natural' && !can()) options.voiceKind = before.voiceKind === 'natural' ? 'Hugh' : before.voiceKind
        host.save()
        if (before.voiceKind !== options.voiceKind && options.voiceKind !== 'natural') await v.leave()
        await sync()
        return { ...v.state(), can: can() }
      },
      voiceGet: () => { void make().get().then(keys) },
      voiceCancel: () => make().cancel(),
      voiceSample: () => make().sample(),
      voiceTeach: () => make().teach(),
      // The level of the microphone, while its settings are open.
      voiceTest: (on) => make().test(on && ((level) => { if (Date.now() - metering > 80 && !host.win.isDestroyed()) { metering = Date.now(); host.win.webContents.send('fc-voice-level', level) } })),
      voiceRemove: async () => { const v = make(); options.voice = false; host.save(); await sync(); v.parts.drop(); v.show() },
    },
  }
}
module.exports = { desk, KEYS, CHOICES }
