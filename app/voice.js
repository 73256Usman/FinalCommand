/* global $, api, btn, conf, err, esc, field, hide, modal, toast, toggle */
// Talking to the app: the button at the top, the microphone, the speakers and the page in the settings.
;(() => {
  const draw = (d) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${d}"/></svg>`
  const MIC = 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21M9 21h6'
  const button = $('voiceBtn')
  button.innerHTML = draw(MIC) + '<i aria-hidden="true"><b></b><b></b><b></b><b></b></i><span></span>'
  const words = button.querySelector('span'), bars = [...button.querySelectorAll('i b')]
  let now = { phase: 'off', timers: [] }
  const run = (op, value) => api.voice(op, value).catch((e) => toast(err(e)))

  // ---- Microphone ----
  let mic = null, wanted = false, opening = false, again = 0, level = 0
  async function openMic() {
    if (opening) return
    opening = true
    let stream
    try {
      const with_ = (id) => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id && { deviceId: { exact: id } }) }, video: false })
      // The chosen microphone may be unplugged. Then any other one is better than none.
      stream = await (conf.voiceMic ? with_(conf.voiceMic).catch((e) => (e.name === 'NotAllowedError' ? Promise.reject(e) : with_())) : with_())
      const audio = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' })
      await audio.audioWorklet.addModule('voice-mic.js')
      const node = new AudioWorkletNode(audio, 'fc-mic', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
      audio.createMediaStreamSource(stream).connect(node)
      node.port.onmessage = ({ data }) => {
        const x = new Int16Array(data)
        let sum = 0
        for (let i = 0; i < x.length; i += 4) sum += x[i] * x[i]
        level = Math.min(1, Math.sqrt(sum / (x.length / 4)) / 6000)
        meter()
        api.voiceSound(data)
      }
      mic = { stream, audio, id: conf.voiceMic }
      stream.getTracks()[0].onended = () => { closeMic(); follow() }
      if (now.deaf) run('mic', '')
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      const why = e.name === 'NotAllowedError'
        ? 'Windows does not let the app use the microphone. Open Windows Settings, Privacy & security, Microphone, and turn on “Let desktop apps access your microphone”.'
        : e.name === 'NotFoundError' ? 'No microphone was found. Please connect one.'
        : e.name === 'NotReadableError' ? 'The microphone is in use by another program, or it does not answer. Please close the other program or connect it again.'
        : 'The microphone could not be opened. ' + err(e)
      if (now.deaf !== why) run('mic', why)
      clearTimeout(again)
      again = setTimeout(follow, 8000)
    } finally {
      opening = false
    }
    if (!wanted) closeMic()
  }
  function closeMic() {
    if (!mic) return
    const { stream, audio } = mic
    mic = null
    level = 0
    meter()
    stream.getTracks().forEach((t) => { t.onended = null; t.stop() })
    void audio.close().catch(() => {})
  }
  function follow() {
    clearTimeout(again)
    wanted = !!now.mic
    if (mic && (!wanted || mic.id !== conf.voiceMic)) closeMic()
    if (wanted && !mic) void openMic()
  }
  navigator.mediaDevices?.addEventListener('devicechange', () => {
    if (now.deaf) follow()
    devices()
  })
  function meter() {
    bars.forEach((b, i) => b.style.setProperty('--h', String(Math.max(0.18, Math.min(1, level * [1.4, 2.4, 2, 1.2][i])))))
    $('vcMeter')?.style.setProperty('--w', String(level))
  }

  // ---- Speakers ----
  let out = null, sink = '', free = 0, rest
  const playing = new Map()
  async function speakers() {
    out ||= new AudioContext({ latencyHint: 'interactive' })
    clearTimeout(rest)
    if (sink !== (conf.voiceOut || '')) {
      sink = conf.voiceOut || ''
      // A speaker that is gone is replaced by the usual one.
      await out.setSinkId?.(sink).catch(() => out.setSinkId('').catch(() => {}))
    }
    if (out.state === 'suspended') await out.resume().catch(() => {})
    return out
  }
  const quietSoon = () => {
    clearTimeout(rest)
    rest = setTimeout(() => !playing.size && out?.suspend().catch(() => {}), 9000)
  }
  let line = Promise.resolve(), round = 0
  const play = (v) => {
    const mine = round
    line = line.then(async () => {
      if (mine !== round) return
      const a = await speakers()
      if (mine !== round) return
      const x = new Int16Array(v.pcm.buffer, v.pcm.byteOffset, v.pcm.byteLength >> 1), sound = a.createBuffer(1, x.length, v.rate), y = sound.getChannelData(0)
      for (let i = 0; i < x.length; i++) y[i] = x[i] / 32768
      const src = a.createBufferSource(), gain = a.createGain()
      src.buffer = sound
      gain.gain.value = ((conf.voiceVolume ?? 80) / 100) ** 1.5 * 1.2
      src.connect(gain).connect(a.destination)
      const at = Math.max(a.currentTime + 0.03, free)
      free = at + sound.duration + 0.13
      playing.set(v.id, { src, gain })
      src.onended = () => {
        if (!playing.delete(v.id)) return
        api.voicePlayed(v.id)
        quietSoon()
      }
      src.start(at)
    }).catch((e) => {
      console.warn('voice', e)
      api.voicePlayed(v.id)
    })
  }
  function hush() {
    round++
    free = 0
    for (const { src, gain } of playing.values()) {
      src.onended = null
      // A sound that ends at once clicks. This takes a blink.
      gain.gain.setTargetAtTime(0, out.currentTime, 0.015)
      src.stop(out.currentTime + 0.08)
    }
    playing.clear()
    quietSoon()
  }
  const TONES = { on: [[587, 0], [880, 0.09]], off: [[660, 0]], timer: [[880, 0], [1175, 0.14], [880, 0.5], [1175, 0.64]] }
  async function tone(kind) {
    const a = await speakers(), loud = ((conf.voiceVolume ?? 80) / 100) * (kind === 'timer' ? 0.3 : 0.12)
    for (const [hz, after] of TONES[kind] || []) {
      const at = a.currentTime + 0.01 + after, o = a.createOscillator(), g = a.createGain()
      o.frequency.value = hz
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, loud), at + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, at + (kind === 'timer' ? 0.3 : 0.16))
      o.connect(g).connect(a.destination)
      o.start(at)
      o.stop(at + 0.32)
    }
    if (kind === 'timer') free = Math.max(free, a.currentTime + 1.1)
    quietSoon()
  }

  // ---- The button at the top ----
  const left = (at) => {
    const s = Math.max(0, Math.ceil((at - Date.now()) / 1000)), two = (n) => String(n).padStart(2, '0')
    return s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor((s % 3600) / 60)) + ':' + two(s % 60) : Math.floor(s / 60) + ':' + two(s % 60)
  }
  const short = (s) => (s.length > 60 ? s.slice(0, 58).trimEnd() + '…' : s)
  function paint() {
    const { phase, heard, said, timers, deaf, done, total } = now
    const text = {
      get: 'Getting the voice' + (total ? ' ' + Math.floor((100 * done) / total) + '%' : ''),
      start: 'Starting the voice',
      listen: 'Listening',
      write: 'Writing it down',
      think: heard ? '“' + short(heard) + '”' : 'Thinking',
      speak: said ? short(said) : 'Speaking',
      trouble: 'Voice needs attention',
    }[phase] ?? (deaf && phase === 'idle' ? 'No microphone' : timers.length ? left(timers[0].at) : '')
    if (words.textContent !== text) words.textContent = text
    button.dataset.phase = deaf && phase === 'idle' ? 'trouble' : phase
    button.classList.toggle('wide', !!text)
    const hint = phase === 'off' ? 'Voice' : phase === 'idle' ? (deaf || (conf.voiceWake ? 'Say “Hey Jarvis”, or click to talk' : 'Click to talk')) : ['get', 'start', 'trouble'].includes(phase) ? 'Voice settings' : 'Click to stop'
    button.title = hint
    button.setAttribute('aria-label', text && phase !== 'idle' ? hint + '. ' + text : hint)
  }
  button.onclick = () => (['off', 'get', 'start', 'trouble'].includes(now.phase) || (now.deaf && now.phase === 'idle') ? voicePanel() : run('press'))
  button.oncontextmenu = (e) => { e.preventDefault(); void voicePanel() }
  setInterval(() => { if (now.timers.length) { paint(); timerRows() } }, 500)
  function take(v) {
    const before = now
    now = v
    follow()
    paint()
    if (!$('vcPage')) return
    // The switch between on and off changes the whole page, everything else only its lines.
    const stage = (x) => (x.phase === 'off' ? 'off' : x.phase === 'get' ? 'get' : 'on')
    if (stage(before) !== stage(v)) void voicePanel()
    else lines()
    if (before.timers.length !== v.timers.length) timerRows()
  }
  api.onVoice((v) => {
    if (v.state) take(v.state)
    else if (v.hush) hush()
    else if (v.tone) void tone(v.tone).catch(() => {})
    else if (v.pcm) play(v)
  })
  api.onStatus((s) => { if (s.voice) take(s.voice) })

  // ---- Settings ----
  const NAMES = [['M1', 'Man 1'], ['M2', 'Man 2'], ['M3', 'Man 3'], ['M4', 'Man 4'], ['M5', 'Man 5'], ['F1', 'Woman 1'], ['F2', 'Woman 2'], ['F3', 'Woman 3'], ['F4', 'Woman 4'], ['F5', 'Woman 5']]
  const STATE = { start: 'Starting. This takes a few seconds.', idle: 'Ready.', listen: 'Listening…', write: 'Writing it down…', think: 'Working on it…', speak: 'Speaking…' }
  function lines() {
    const { phase, deaf, error, heard, done, total } = now
    if ($('vcState')) {
      $('vcState').textContent = error || deaf || (phase === 'idle' && conf.voiceWake ? 'Ready. Say “Hey Jarvis, what time is it?”' : STATE[phase] || '')
      $('vcState').classList.toggle('fcWarn', !!(error || deaf))
      $('vcHeard').textContent = heard ? 'Last heard: “' + heard + '”' : ''
    }
    if ($('vcGet')) {
      $('vcGet').style.setProperty('--w', total ? done / total : 0)
      $('vcGetText').textContent = Math.round(done / 1e6) + ' of ' + Math.round(total / 1e6) + ' MB. You can close this window and keep working.'
    }
    if ($('vcError')) $('vcError').textContent = error || ''
  }
  function timerRows() {
    const box = $('vcTimers')
    if (!box) return
    box.hidden = !now.timers.length
    const rows = now.timers.map((t) => '<p data-id="' + esc(t.id) + '"><span>' + esc(t.name ? t.name[0].toUpperCase() + t.name.slice(1) : 'Timer') + '</span><b>' + left(t.at) + '</b><button>Cancel</button></p>')
    if (box.children.length === rows.length + 1 && [...box.querySelectorAll('p')].every((p, i) => p.dataset.id === now.timers[i].id)) box.querySelectorAll('b').forEach((b, i) => (b.textContent = left(now.timers[i].at)))
    else {
      box.innerHTML = '<h3>Timers</h3>' + rows.join('')
      for (const b of box.querySelectorAll('button')) b.onclick = () => run('drop', b.parentElement.dataset.id)
    }
  }
  async function devices() {
    if (!$('f_voiceMic') || !navigator.mediaDevices) return
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
    for (const [id, kind, name] of [['f_voiceMic', 'audioinput', 'Microphone'], ['f_voiceOut', 'audiooutput', 'Speaker']]) {
      const list = $(id), chosen = conf[id.slice(2)]
      if (!list) return
      const found = all.filter((d) => d.kind === kind && d.deviceId && !['default', 'communications'].includes(d.deviceId))
      const items = [['', 'The one Windows uses'], ...found.map((d, i) => [d.deviceId, d.label || name + ' ' + (i + 1)])]
      if (chosen && !items.some(([v]) => v === chosen)) items.push([chosen, 'Not connected right now'])
      list.replaceChildren(...items.map(([v, label]) => new Option(label, v, false, v === chosen)))
    }
  }
  async function voicePanel() {
    now = (await api.voice('state')) || now
    const { phase, here, size } = now
    const promise = '<p>Say “Hey Jarvis” and ask. The answer is read aloud. Your voice is understood on this PC. It is never saved and never sent anywhere.</p>'
    if (phase === 'off')
      modal('Voice', '<div id="vcPage" class="alertRows"><strong>Talk to FinalCommand</strong>' + promise +
        '<p>' + (here ? 'Everything it needs is on this drive.' : 'The first time, ' + Math.round(size / 1e6) + ' MB are downloaded. After that it works without the internet.') + ' It uses the processor, not the graphics card, and about 1 GB of memory.</p><p id="vcError" class="fcWarn" role="status"></p></div>',
        [btn('Turn on voice', 'Check', (e) => { e.currentTarget.disabled = true; void run('on') }, 'primary')], 'Voice')
    else if (phase === 'get')
      modal('Voice', '<div id="vcPage" class="alertRows"><strong>Getting the voice</strong><div id="vcGet"><i></i></div><p id="vcGetText" role="status"></p></div>', [btn('Stop', null, () => run('off'), 'softRed'), btn('Done', 'Check', hide, 'primary')], 'Voice')
    else {
      modal('Voice',
        '<div id="vcPage" class="alertRows"><strong id="vcState" role="status"></strong><p id="vcHeard"></p><div id="vcMeter" title="What the microphone hears"><i></i></div><section id="vcTimers" hidden></section>' +
        toggle('voiceWake', 'Listen for “Hey Jarvis”', conf.voiceWake) + '<small>When this is off, the microphone only opens after a click on the button at the top.</small>' +
        toggle('voiceFollow', 'Keep listening when it asks me something', conf.voiceFollow) +
        toggle('voiceAll', 'Also read answers aloud when I type', conf.voiceAll) +
        '<div class="grid">' + field('voiceName', 'Voice', NAMES, conf.voiceName) +
        field('voiceSpeed', 'Speed', [[0.9, 'Slow'], [1.05, 'Normal'], [1.2, 'Fast'], [1.35, 'Very fast']], [0.9, 1.05, 1.2, 1.35].reduce((a, b) => (Math.abs(b - conf.voiceSpeed) < Math.abs(a - conf.voiceSpeed) ? b : a))) +
        field('voiceMic', 'Microphone', [['', 'The one Windows uses']], '') + field('voiceOut', 'Speaker', [['', 'The one Windows uses']], '') + '</div>' +
        '<label>Volume <span id="vcVol">' + conf.voiceVolume + '%</span><input id="f_voiceVolume" type="range" min="5" max="100" value="' + conf.voiceVolume + '"></label>' +
        field('voiceEar', 'How easily it hears its name', [['low', 'Less easily, when it starts by mistake'], ['normal', 'Normal'], ['high', 'More easily, when it misses you']], conf.voiceEar) +
        '<details><summary>What you can say</summary><small>“What time is it?”, “Set a pasta timer for ten minutes”, “How much time is left?”, “Louder”, “Say that again” and “Stop” work at once.<br>Everything else goes into a Work chat, such as “What is in my budget file?”. What it wants to change follows the permission that this chat has, and you answer its questions on the screen.<br>Say “new chat” to start over.</small></details><small>The voice is made by a computer.</small></div>',
        [btn('Turn off voice', null, () => run('off'), 'softRed'), btn('Play a sample', null, () => run('try')), btn('Done', 'Check', hide, 'primary')],
        'Voice',
      )
      $('panel').onchange = (e) => {
        const key = e.target.id?.slice(2)
        if (!/^voice[A-Z]/.test(key || '')) return
        const v = e.target.type === 'checkbox' ? e.target.checked : typeof conf[key] === 'number' ? Number(e.target.value) : e.target.value
        conf[key] = v
        void run('set', { [key]: v }).then(follow)
      }
      $('f_voiceVolume').addEventListener('input', (e) => ($('vcVol').textContent = e.target.value + '%'))
      timerRows()
      void devices()
    }
    lines()
  }
  window.showVoice = voicePanel
  void api.voice('state').then((v) => v && take(v), () => {})
})()
