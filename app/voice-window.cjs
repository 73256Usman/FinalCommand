'use strict'
// Connects the voice with the window of the app: its microphone, its speakers and the chat on screen.
const fs = require('node:fs'),
  path = require('node:path')
const { ipcMain } = require('electron')
const { spawn } = require('node:child_process')
const { Voice, VOICES } = require('./voice.cjs')
const KEYS = ['voiceWake', 'voiceEar', 'voiceName', 'voiceSpeed', 'voiceVolume', 'voiceFollow', 'voiceAll', 'voiceMic', 'voiceOut']

function create({ win, root, data, options, save, chat, visible, busy, wake, changed, set, models, problem }) {
  const folder = path.join(data, 'voice')
  fs.mkdirSync(folder, { recursive: true })
  const show = (v) => !win.isDestroyed() && win.webContents.send('fc-voice', v)
  const asks = new Map()
  let number = 0
  const voice = new Voice({
    root,
    data: folder,
    options,
    save: () => {
      save()
      changed()
    },
    visible,
    busy,
    wake,
    // The state changes often, so only that is sent. The settings go with the usual status.
    changed: () => show({ state: voice.status() }),
    log: problem,
    spawn: () =>
      spawn(path.join(root, 'runtime', 'python', 'python.exe'), ['-B', '-X', 'utf8', path.join(root, 'app', 'voice_helper.py')], {
        windowsHide: true,
        env: require('./desk-tools.cjs').environment(),
        cwd: path.join(root, 'app'),
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    // A copy of its own. The original stands somewhere in the middle of a larger piece of memory.
    play: (v) => show(v.pcm ? { ...v, pcm: new Uint8Array(v.pcm) } : v),
    hush: () => show({ hush: true }),
    note: (text) => chat()?.send('fc-note', text),
    halt: () => chat()?.send('fc-voice-halt'),
    ask: (text, fresh) => {
      const page = chat()
      if (!page) return Promise.resolve({ error: 'The app is still opening. Please try again in a moment.' })
      if (!models()) return Promise.resolve({ error: 'There is no model yet. Please add one first.' })
      return new Promise((done) => {
        const id = ++number
        const end = (error) => {
          clearTimeout(late)
          if (asks.delete(id)) done(error ? { error } : {})
        }
        const late = setTimeout(end, 18000, 'The chat did not answer. Please try again.')
        asks.set(id, end)
        page.send('fc-voice-ask', id, { text: text.slice(0, 4000), fresh: !!fresh })
      })
    },
  })
  const fromChat = (e) => e.sender === chat() && e.senderFrame === e.sender.mainFrame
  const fromBar = (e) => e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame
  ipcMain.on('fc-voice-asked', (e, id, error) => fromChat(e) && asks.get(id)?.(typeof error === 'string' ? error : ''))
  ipcMain.on('fc-voice-sound', (e, sound) => fromBar(e) && ArrayBuffer.isView(sound) && voice.sound(Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength)))
  ipcMain.on('fc-voice-played', (e, id) => fromBar(e) && voice.played(id))
  // The window itself may use the microphone, and only while the voice is on. Nothing else in the app can.
  const own = (wc) => wc === win.webContents && !!options.voice
  const { session } = win.webContents
  session.setPermissionRequestHandler((wc, what, answer, more) => answer(own(wc) && what === 'media' && more.isMainFrame && more.mediaTypes?.length === 1 && more.mediaTypes[0] === 'audio'))
  session.setPermissionCheckHandler((wc, what, _from, more) => own(wc) && (what === 'speaker-selection' || (what === 'media' && more.mediaType !== 'video')))
  const broken = (e) => {
    problem(e)
    voice.show({ error: 'The voice could not start on this PC. Turn it off and on again. If that does not help, restart the app.' })
  }
  const acts = {
    on: () => {
      options.voice = true
      save()
      changed()
      void voice.on().catch(broken)
    },
    off: () => {
      options.voice = false
      save()
      voice.off()
      changed()
    },
    set: (v) => {
      const { voiceName, voiceSpeed } = options
      set(Object.fromEntries(KEYS.filter((k) => v && k in v).map((k) => [k, v[k]])))
      save()
      changed()
      voice.tune()
      if (options.voiceName !== voiceName || options.voiceSpeed !== voiceSpeed) acts.try()
      voice.show()
    },
    // One button: it starts to listen, and while something goes on it ends that.
    press: () => (voice.phase === 'idle' ? voice.listen() : voice.stop()),
    try: () => {
      if (voice.phase !== 'idle' && voice.phase !== 'speak') return
      voice.quiet()
      voice.answer('Hello, this is how I sound. Your timer for ten minutes is running.')
    },
    drop: (id) => voice.drop(String(id)),
    // The window could not open the microphone, or can again.
    mic: (text) => voice.show({ deaf: String(text || '').slice(0, 300) }),
    state: () => voice.status(),
  }
  voice.do = (op, value) => {
    if (!Object.hasOwn(acts, op)) throw Error('Unknown voice action.')
    return acts[op](value)
  }
  voice.wakeUp = () => {
    // A download that was not finished goes on. Without the switch nothing of this runs.
    if (options.voice) void voice.on().catch(broken)
  }
  return voice
}
module.exports = { create, VOICES }
