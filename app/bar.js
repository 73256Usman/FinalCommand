'use strict'
const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )

const err = (e) => String(e?.message || e).replace(/^.*?Error: /, '')
const api = window.desk
let conf = {},
  state = {},
  root = '',
  working = false,
  reading = false,
  toastTimer,
  feedback = () => {},
  lastTap = -Infinity,
  prev = null,
  previousCount = 0
const block = () => false
function copy(t) {
  api.copy(t).then(() => toast('Copied'))
}
function addSource(name, text) {
  api.reference(name, text).then((n) => {
    modal(
      'Source saved',
      '<p>Saved in General. Type <b>@</b> in a General chat to attach this file.</p><p class="path">' +
        esc(n) +
        '</p>',
      [btn('Copy name', 'Copy', () => copy(n)), btn('Done', 'Check', hide, 'primary')],
    )
  })
}
function showProjects() {
  if (!$('splash').classList.contains('ready')) return toast('Please wait for the app to open.')
  modal(
    'New project',
    '<label>Project name<input id="pn" maxlength="71" placeholder="Log review" autocomplete="off"></label><small>A project keeps its files and chats together. Only open folders you trust.</small>',
    [
      btn('Clone from GitHub', 'GitBranch', () => githubPanel('repos')),
      btn('Open existing', 'Folder', () => {
        hide()
        api.project()
      }),
      btn(
        'Create project',
        'Plus',
        async (e) => {
          const button = e.currentTarget
          button.disabled = true
          try {
            await api.create($('pn').value.trim())
            hide()
          } catch (e) {
            button.disabled = false
            toast(e.message.includes('EEXIST') ? 'This folder already exists. Choose Open existing instead.' : err(e))
          }
        },
        'primary',
      ),
    ],
  )
  $('pn').focus()
  $('pn').onkeydown = (e) => {
    if (e.key === 'Enter') $('actions').lastChild.click()
  }
}

async function deviceCheck() {
  modal(
    'Installation check',
    '<small id="fcCheck" role="status">Checking this PC and the app’s files…</small>',
    [btn('Back', null, storagePanel)],
  )
  const current = $('fcCheck')
  try {
    const report = await api.doctor()
    if (!current.isConnected || !$('dialog').open) return
    const display = report.checks
      .map(
        (r) =>
          '<div class="fcCheckLine"><span>' +
          esc(r.label) +
          '</span><span' +
          (r.ok ? '' : ' class="fcWarn"') +
          '>' +
          esc(r.detail) +
          '</span></div>',
      )
      .join('')
    modal(
      'Installation check',
      '<div class="alertRows"><strong id="fcCheckResult" role="status">' +
        (report.ok ? 'Everything is in order' : 'A few things need your attention') +
        '</strong><div>' +
        display +
        '</div><small>This is a quick check. Accounts are checked in Connections.</small></div>',
      [btn('Back', null, storagePanel), btn('Check again', null, deviceCheck, 'primary')],
    )
  } catch (e) {
    current.textContent = err(e)
  }
}
async function storagePanel() {
  try {
    const i = await api.storageInfo(),
      gb = (n) => (n / 1073741824).toFixed(1) + ' GB'
    modal(
      'Storage and backup',
      '<div class="alertRows"><strong>' +
        gb(i.free) +
        ' free</strong><small id="storageUse" role="status">Measuring what FinalCommand uses…</small>' +
        (i.free < 5368709120 ? '<small>This drive is nearly full. Models take the most space. Open Model and device, Manage models, and delete the ones you do not need.</small>' : '') +
        window.updateLine(conf) + '<p>A backup saves your chats with their files, your memories and settings. It is on this drive as well, so copy it to another drive with Open backups. Your project files are not part of it. Keep a copy of those too.</p><p>FinalCommand also makes one by itself before a new version opens your chats for the first time. It keeps the last three of those, and fewer when they are large. The ones you make stay until you delete them.</p><small id="savedBackup" role="status">' +
        (i.last ? 'Last backup: ' + esc(i.last) : 'No backup yet') +
        '</small><details><summary>Bring a backup back</summary><small>1. Close FinalCommand and open its folder. With a connected phone, quit it near the clock too.<br>2. Rename the folder “data” to “data old”. If there is one already, call it “data old 2”.<br>3. Open “backups”. Copy the folder you want, its name starts with “chats-”, to where “data” was, and rename the copy to “data”.<br>4. Open FinalCommand. Everything is as it was on the day of the backup. What came later is still in “data old”.</small></details><small>Close FinalCommand before you unplug this drive.</small><button id="fcCheckStart">Check installation</button></div>',
      [
        btn('Check last backup', null, async (e) => {
          const b = e.currentTarget,
            info = $('savedBackup')
          b.disabled = true
          info.textContent = 'Checking the backup…'
          try {
            const t = await api.verifyBackup()
            info.textContent = 'This backup is complete. ' + t.count + ' files checked.'
          } catch (error) {
            info.textContent = err(error)
          } finally {
            b.disabled = false
          }
        }),
        btn('Open backups', 'Folder', () => api.openBackups().catch((e) => toast(err(e)))),
        btn(
          'Back up now',
          null,
          async (e) => {
            const b = e.currentTarget,
              info = $('savedBackup')
            b.disabled = true
            info.textContent = 'Saving your backup…'
            try {
              const t = await api.backup()
              info.textContent = 'Backup saved. ' + t.count + ' files checked.'
            } catch (e) {
              info.textContent = err(e)
            } finally {
              b.disabled = false
            }
          },
          'primary',
        ),
      ],
      'Storage and backup',
    )
    $('fcCheckStart').onclick = deviceCheck
    void api.storageUse().then(
      (u) => {
        const line = $('storageUse')
        if (line)
          line.textContent =
            'FinalCommand uses ' + gb(u.models + u.voice + u.chats + u.backups + u.temporary) + ' besides the program itself: models ' + gb(u.models) + ', voice ' + gb(u.voice) + ', chats and settings ' + gb(u.chats) + ', backups ' + gb(u.backups) + ', temporary files ' + gb(u.temporary) + '. Temporary files are cleared by themselves, sooner when the drive gets full.'
      },
      () => $('storageUse')?.remove(),
    )
    window.updateLine.ready((change) => api.change(change))
  } catch (e) {
    toast(err(e))
  }
}
api.onMemory((m) => {
  const forget = []
  modal(
    'Memory',
    (m.usage
      ? '<div class="contextInfo"><b>Memory of this chat</b><span>' +
        Math.ceil((100 * m.usage.used) / m.usage.capacity) +
        '% full</span><meter min="0" max="' +
        m.usage.capacity +
        '" value="' +
        Math.min(m.usage.used, m.usage.capacity) +
        '"></meter><small>When it is full, older parts are summed up and the chat goes on.</small></div>'
      : '') +
      toggle('enabled', 'Use memories in new chats', m.enabled) +
      toggle('learn', 'Remember what I say about myself and how I like answers', m.learn) +
      (m.sid ? toggle('private', 'Keep this chat private and remember nothing from it', m.private) : '') +
      '<div class="known"><b>About you</b>' +
      (m.about?.length
        ? m.about.map((x) => '<p data-id="' + Number(x.id) + '"><span>' + esc(x.content) + '</span><button title="Forget this" aria-label="Forget this">Forget</button></p>').join('')
        : '<small>Nothing yet. Mention your name or how you like your answers, and it appears here.</small>') +
      '</div>' +
      (m.id
        ? '<label>Only in this chat<textarea id="pinned" maxlength="1500" rows="3" placeholder="Remember for this chat…"></textarea></label>'
        : '') +
      '<label>In every chat<textarea id="shared" maxlength="1200" rows="4" placeholder="Remember that my name is…"></textarea></label>' +
      (m.id
        ? '<label>' +
          esc(m.project) +
          ' only<textarea id="localNotes" maxlength="1800" rows="5" placeholder="Remember for this project…"></textarea></label>'
        : '<p>Open a project to add notes for it.</p>') +
      '<small>You can also write “Remember that…” in any chat. Please leave out passwords.</small>',
    [
      btn('Cancel', null, hide),
      btn(
        'Save',
        'Check',
        async () => {
          try {
            await api.saveMemory({
              ...m,
              about: undefined,
              forget,
              learn: $('f_learn').checked,
              private: $('f_private')?.checked,
              enabled: $('f_enabled').checked,
              shared: $('shared').value,
              pinned: $('pinned')?.value || '',
              local: $('localNotes')?.value || '',
            })
            hide()
          } catch (e) {
            toast(err(e))
          }
        },
        'primary',
      ),
    ],
    'Memory',
  )
  for (const b of document.querySelectorAll('.known button'))
    b.onclick = () => {
      const row = b.parentElement, gone = row.classList.toggle('gone'), id = Number(row.dataset.id)
      if (gone) forget.push(id)
      else forget.splice(forget.indexOf(id), 1)
      b.textContent = gone ? 'Keep' : 'Forget'
    }
  $('shared').value = m.shared
  if (m.id) $('pinned').value = m.pinned
  if (m.id) $('localNotes').value = m.local
})
// What one project knows and how the model works in it. Used in every chat of the project, in Chat and in Work.
async function projectPanel(id) {
  let p
  try {
    p = await api.projectSettings({ id: id || undefined })
  } catch (e) {
    return toast(err(e))
  }
  if (!p) return toast('Create or open a project first.')
  let files = p.files
  const size = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
  const save = btn(
    'Save',
    'Check',
    async () => {
      save.disabled = true
      try {
        await api.projectSettings({ action: 'save', id: p.id, instructions: $('own').value, note: $('ownNote').value, files: files.map((f) => f.path) })
        hide()
        toast('Saved. ' + p.title + ' uses this from your next message.')
      } catch (e) {
        toast(err(e))
        save.disabled = false
      }
    },
    'primary',
  )
  modal(
    p.title,
    '<div id="projectOwn"><section><h3>Instructions</h3><p>Followed in every chat of this project.</p><textarea id="own" rows="6" maxlength="' +
      p.limits.instructions +
      '" placeholder="Write amounts in euros. Keep reports to one page. Always run the tests before you say it works."></textarea></section><section><h3>Files</h3><p>Known in every chat of this project, always in the latest version.</p><div id="ownFiles"></div></section><section><h3>Notes</h3><p>Facts worth keeping.</p><textarea id="ownNote" rows="4" maxlength="' +
      p.limits.note +
      '" placeholder="The client is based in Porto. The deadline is 14 March."></textarea></section></div>',
    [btn('Open folder', 'Folder', () => api.projectSettings({ action: 'folder', id: p.id }).catch((e) => toast(err(e))), 'left'), btn('Cancel', null, hide), save],
  )
  $('own').value = p.instructions
  $('ownNote').value = p.note
  save.disabled = true
  const change = () => {
    unsaved = true
    save.disabled = false
  }
  $('own').oninput = $('ownNote').oninput = change
  const draw = () => {
    const rows = files.map((f) => {
      const row = el('div', 'ownFile' + (f.missing ? ' missing' : ''), icon('FileText') + '<span title="' + esc(f.path) + '">' + esc(f.name) + '</span><small>' + (f.missing ? 'Not found' : size(f.size)) + '</small>')
      row.append(
        mini('X', 'Take ' + f.name + ' out of the project', () => {
          files = files.filter((x) => x !== f)
          change()
          draw()
        }),
      )
      return row
    })
    const add = btn(files.length ? 'Add more files' : 'Add files', 'Plus', async () => {
      try {
        const chosen = await api.projectSettings({ action: 'files', folder: p.folder })
        const have = new Set(files.map((f) => f.path.toLowerCase())),
          fresh = chosen.filter((f) => !have.has(f.path.toLowerCase()))
        if (!fresh.length) return
        files = [...files, ...fresh].slice(0, p.limits.files)
        change()
        draw()
      } catch (e) {
        toast(err(e))
      }
    })
    $('ownFiles').replaceChildren(...rows, add)
  }
  draw()
}
api.onProject((id) => projectPanel(id))
// Personalize. Every choice shows at once and is kept.
async function lookPanel() {
  const { list, fits } = await api.looks()
  const group = (key, label, hint, items) =>
    '<fieldset class="lkRow"><legend>' + label + '</legend><small>' + hint + '</small><div class="lkSwitch">' +
    items.map(([v, name]) => '<label><input type="radio" name="' + key + '" value="' + v + '"' + (conf[key] === v ? ' checked' : '') + '><span>' + name + '</span></label>').join('') +
    '</div></fieldset>'
  modal(
    'Personalize',
    '<fieldset class="lkThemes"><legend>Theme</legend>' +
      list.map((t) => '<label class="lkTheme"><input type="radio" name="theme" value="' + t.id + '"' + (conf.theme === t.id ? ' checked' : '') + '><i class="lkScene" data-id="' + t.id + '" aria-hidden="true"><i></i><b></b><u></u></i><span>' + esc(t.name) + '</span><small>' + esc(t.note) + '</small></label>').join('') +
      '</fieldset><p id="lkNote" role="status"></p>' +
      group('glow', 'Glow', 'The light around the message box', [['always', 'Always'], ['work', 'While working'], ['off', 'Off']]) +
      group('motion', 'Movement', 'How lively the app feels', [['normal', 'Normal'], ['calm', 'Calm'], ['off', 'Off']]) +
      group('textSize', 'Text size', 'Your messages and the answers', [['normal', 'Normal'], ['large', 'Large'], ['larger', 'Extra large']]),
    [btn('Done', 'Check', hide, 'primary')],
    'Personalize',
  )
  $('dialog').classList.add('looks')
  for (const t of list) {
    const scene = document.querySelector('.lkScene[data-id="' + t.id + '"]').style
    for (const k of ['sky', 'side', 'card', 'edge', 'ink', 'act']) scene.setProperty('--lk-' + k, t[k])
  }
  // The answer can come after another part was opened. Then it goes to the line that is no longer shown.
  const note = $('lkNote')
  const tell = (fits) => (note.textContent = fits ? '' : 'This theme waits: Appearance under Settings, General is set by hand. Choose System there.')
  tell(fits)
  // Coming from another part, the picture behind still shows the settings of the chat page. This takes it once more.
  void api.look({}).catch(() => {})
  $('panel').onchange = async (e) => {
    if (!e.target.closest('.lkThemes, .lkSwitch')) return
    try {
      tell((await api.look({ [e.target.name]: e.target.value })).fits)
    } catch (error) {
      toast(err(error))
    }
  }
}
function notificationPanel() {
  const keys = ['alerts', 'answers', 'approvals', 'errors', 'alertSound']
  modal(
    'Notifications',
    '<div class="alertRows">' +
      toggle('alerts', 'Desktop notifications', conf.alerts) +
      '<p>Windows tells you when a reply is ready. Your messages are never shown in it.</p><div class="alertOptions">' +
      toggle('approvals', 'Permission needed', conf.approvals) +
      toggle('answers', 'Reply ready', conf.answers) +
      toggle('errors', 'Task failed', conf.errors) +
      toggle('alertSound', 'Play alert sounds', conf.alertSound) +
      '</div><small>Permission alerts can sound while you work. Adjust volume in Model and device.</small><p id="testInfo" role="status"></p></div>',
    [
      btn('Test notification', null, async (e) => {
        const b = e.currentTarget
        b.disabled = true
        try {
          await apply()
          const s = await api.notificationTest()
          if ($('testInfo'))
            $('testInfo').textContent =
              s === 'taskbar'
                ? 'Windows cannot show banners here. The taskbar will flash instead.'
                : s === 'shown'
                  ? 'Test sent. If nothing appears, check Do not disturb in Windows.'
                  : 'Test sent. Windows settings decide whether it appears.'
        } catch (e) {
          toast(err(e))
        } finally {
          b.disabled = false
        }
      }),
      btn('Done', 'Check', hide, 'primary'),
    ],
    'Notifications',
  )
  async function apply() {
    const v = Object.fromEntries(keys.map((k) => [k, $('f_' + k).checked]))
    for (const k of keys.slice(1)) $('f_' + k).disabled = !v.alerts
    $('actions').firstChild.disabled = !v.alerts
    await api.notifications(v)
  }
  for (const k of keys) $('f_' + k).onchange = () => apply().catch((e) => toast(err(e)))
  if (!conf.alerts) {
    for (const k of keys.slice(1)) $('f_' + k).disabled = true
    $('actions').firstChild.disabled = true
  }
}
// Talking with the app. One switch, a name and a voice. Every choice counts at once.
const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB')
let voiceNow = null
async function voicePanel() {
  const first = await api.voice()
  voiceNow = first
  const o = first.opts,
    voices = [...(first.can ? [['natural', 'Natural (graphics card)']] : []), ...first.names.map((n) => [n, n + ' (light)'])],
    kind = o.voiceKind === 'natural' && !first.can ? first.names[0] : o.voiceKind
  modal(
    'Voice',
    '<div id="voice"><p>Say what you need, and the answer is told to you in a few sentences. It all runs on this PC, and no recording is kept or sent.</p>' +
      '<div class="grid"><label>Name<input id="f_voiceName" maxlength="24" spellcheck="false" autocomplete="off" value="' + esc(o.voiceName) + '"></label>' +
      field('voiceKind', 'Voice', voices, kind) +
      field('voiceStyle', 'Character', [['butler', 'Butler, with dry humor'], ['friendly', 'Friendly'], ['facts', 'Only the facts']], o.voiceStyle) +
      '<label>Calls you<input id="f_voiceCall" maxlength="24" spellcheck="false" autocomplete="off" placeholder="nothing" value="' + esc(o.voiceCall) + '"></label>' +
      field('voiceSpeed', 'Speed', [[0.9, 'Slower'], [1, 'Normal'], [1.1, 'Faster'], [1.2, 'Fast']], o.voiceSpeed) +
      '</div><p id="voiceHint" role="status"></p><div id="voiceGet" hidden><div class="bar"><i></i></div><small></small></div>' +
      '<div id="voiceMore" hidden><div class="grid">' +
      field('voiceMic', 'Microphone', [['', 'Windows default']], '') +
      field('voiceSpeaker', 'Speaker', [['', 'Windows default']], '') +
      field('voiceKey', 'Key to talk, from any program', [...Object.entries(first.keys), ['off', 'None']], o.voiceKey) +
      '<label>Volume<input id="f_voiceVolume" type="range" min="10" max="100" value="' + o.voiceVolume + '"></label></div>' +
      '<div class="level" title="Microphone"><i></i></div>' +
      toggle('voiceWake', '<span id="wakeText"></span>', o.voiceWake) +
      '<small>The microphone then stays open while the app runs. Without this it only opens when you press the button or the key.</small>' +
      toggle('voiceFlow', 'Keep the talk going', o.voiceFlow) +
      '<small>After an answer you can go on without the name, and you can talk over the voice. Eight quiet seconds or “that’s all” end the talk.</small><p id="voiceTeach"><small></small> <button type="button"></button></p></div></div>',
    [
      btn('Remove', null, async () => { await api.voiceRemove().catch((e) => toast(err(e))); void voicePanel() }, 'softRed'),
      btn('Turn off', null, () => set({ voice: false })),
      btn('Hear the voice', null, () => api.voiceSample().catch((e) => toast(err(e)))),
      btn('Turn on', null, () => turnOn(), 'primary'),
      btn('Done', 'Check', hide, 'primary'),
    ],
    'Voice',
  )
  const own = $('voice'),
    [remove, off, hear, on, close] = $('actions').children
  async function set(p) {
    try {
      paint((voiceNow = { ...voiceNow, ...(await api.voiceSet(p)) }))
      return true
    } catch (e) {
      toast(err(e))
    }
  }
  async function turnOn() {
    if (voiceNow.getting) return api.voiceCancel()
    if (!(await set({ voice: true, voiceName: $('f_voiceName').value, voiceKind: $('f_voiceKind').value, voiceStyle: $('f_voiceStyle').value, voiceCall: $('f_voiceCall').value, voiceSpeed: Number($('f_voiceSpeed').value) }))) return
    if (!voiceNow.ready) await api.voiceGet()
  }
  const fill = (id, list, chosen) => {
    const s = $(id), key = JSON.stringify([list, chosen])
    if (s.dataset.key === key) return
    s.dataset.key = key
    s.replaceChildren(new Option('Windows default', ''), ...list.map((d) => new Option(d.name, d.id)))
    s.value = list.some((d) => d.id === chosen) ? chosen : ''
  }
  function paint(s) {
    if (!own.isConnected) return
    const size = $('f_voiceKind').value === 'natural' ? s.needs.natural : s.needs.light
    $('voiceMore').hidden = !s.ready
    off.hidden = hear.hidden = !s.ready
    remove.hidden = s.on || !!s.getting || s.needs.natural === s.all
    on.hidden = s.ready
    close.hidden = !s.ready
    on.textContent = s.getting ? 'Stop' : size ? 'Turn on, ' + mb(size) + ' to download' : 'Turn on'
    $('voiceGet').hidden = !s.getting
    if (s.getting) {
      $('voiceGet').querySelector('i').style.transform = 'scaleX(' + Math.max(0.01, s.getting.done / (s.getting.total || 1)) + ')'
      $('voiceGet').querySelector('small').textContent = s.getting.unpack ? 'Unpacking' : mb(s.getting.done) + ' of ' + mb(s.getting.total) + '. You can go on using the app.'
    }
    $('wakeText').textContent = 'Listen for “Hey ' + s.name + '”'
    const teach = $('voiceTeach')
    teach.hidden = !s.wake
    teach.firstChild.textContent = s.teaching ? 'Now say “Hey ' + s.name + '”. ' + (s.teaching > 1 ? s.teaching + ' times to go.' : 'Once more.') : 'It does not always react to the name? Say it three times, and it learns how you say it.'
    teach.lastChild.textContent = s.teaching ? 'Stop' : 'Teach the name'
    $('voiceHint').textContent =
      s.problem || (s.ready ? (s.wake ? 'Say “Hey ' + s.name + '”, ' : 'Press ') + (s.wake ? 'or press ' : '') + 'the microphone in the message box' + ($('f_voiceKey').value === 'off' ? '.' : ' or ' + first.keys[$('f_voiceKey').value] + '.') + (s.key ? '' : ' Another program uses this key already, so choose a different one.')
        : $('f_voiceKind').value === 'natural' ? 'The natural voice sounds like a person. It uses 1.3 GB of graphics memory while it talks, and leaves again by itself.' : 'The light voices need no graphics card.')
    if (s.devices) {
      fill('f_voiceMic', s.devices.mics, $('f_voiceMic').dataset.key ? $('f_voiceMic').value : o.voiceMic)
      fill('f_voiceSpeaker', s.devices.speakers, $('f_voiceSpeaker').dataset.key ? $('f_voiceSpeaker').value : o.voiceSpeaker)
    }
    if (s.ready && !own.dataset.meter) {
      own.dataset.meter = 'on'
      void api.voiceTest(true).catch(() => {})
    }
  }
  $('voiceTeach').lastChild.onclick = () => api.voiceTeach().catch((e) => toast(err(e)))
  // A new name counts as soon as the typing stops. Nobody presses Enter in a box without a button.
  let typed
  $('f_voiceName').oninput = (e) => {
    clearTimeout(typed)
    typed = setTimeout(() => { if (own.isConnected && voiceNow.on && /^\p{L}[\p{L}\p{M}' -]+$/u.test(e.target.value.trim())) void set({ voiceName: e.target.value }) }, 700)
  }
  own.onchange = async (e) => {
    clearTimeout(typed)
    const f = e.target, key = f.id.slice(2), value = f.type === 'checkbox' ? f.checked : /Speed|Volume/.test(key) ? Number(f.value) : f.value
    if (!(await set({ [key]: value })) && /Name$|Call$/.test(key)) f.value = key === 'voiceName' ? voiceNow.name : voiceNow.call
    if (key === 'voiceKind' && voiceNow.on && !voiceNow.ready && !voiceNow.getting) await api.voiceGet()
  }
  own.closest('dialog').addEventListener('close', () => own.dataset.meter && api.voiceTest(false).catch(() => {}), { once: true })
  own.paint = (s) => paint((voiceNow = { ...voiceNow, ...s }))
  paint(first)
}
api.onVoice((s) => $('voice')?.paint?.(s))
api.onVoiceLevel((n) => {
  const i = document.querySelector('#voice .level i')
  if (i) i.style.transform = 'scaleX(' + Math.min(1, Math.sqrt(n)) + ')'
})
function panelPrefs() {
  modal(
    'Model and device',
    '<div class="readout" id="details"></div><button id="fcModels" type="button">Manage models</button><div class="grid">' +
      field(
        'idle',
        'Unload when unused for',
        [
          [0, 'Never'],
          [2, '2 minutes'],
          [5, '5 minutes'],
          [10, '10 minutes'],
          [20, '20 minutes'],
          [60, '1 hour'],
        ],
        conf.idle,
      ) +
      '</div>' +
      field(
        'replyStyle',
        'Reply style',
        [
          ['concise', 'Concise'],
          ['standard', 'Standard'],
          ['detailed', 'Detailed'],
        ],
        conf.replyStyle,
      ) +
      '<small>How much detail an answer should have.</small>' +
      toggle('eco', 'Battery saving', conf.eco) +
      toggle('autoLoad', 'Load the model at launch', conf.autoLoad) +
      toggle('fullAccess', 'Start new chats with Full access (after a restart)', conf.fullAccess) +
      toggle('clicks', 'Play a soft sound when you send', conf.clicks) +
      '<label>Volume <span id="vol">' +
      conf.volume +
      '%</span><input id="f_volume" type="range" min="0" max="100" value="' +
      conf.volume +
      '"></label><details><summary>Advanced</summary><small>Auto picks what runs best on this PC. Your own choice stays until you close the app.</small><div id="numbers"></div><div class="grid">' +
      field(
        'backend',
        'Compute',
        [
          ['auto', 'Auto'],
          ['cuda', 'NVIDIA CUDA'],
          ['vulkan', 'Vulkan'],
          ['cpu', 'CPU only'],
        ],
        conf.backend,
      ) +
      field('threads', 'Processor threads', [[0, 'Auto'], 2, 4, 6, 8, 12, 16], conf.threads) +
      field('margin', 'Graphics memory to keep free (MB)', [[0, 'Auto'], 512, 768, 1024, 1536, 2048], conf.margin) +
      field('max', 'Longest reply (tokens)', [512, 1024, 2048, 4096, 8192, 16384], conf.max) +
      number('temp', 'Temperature', 0, 2, 0.01) +
      number('topP', 'Top P', 0.01, 1, 0.01) +
      number('topK', 'Top K', 1, 200, 1) +
      number('repeat', 'Repeat penalty', 0.5, 2, 0.01) +
      number('seed', 'Seed (−1 is random)', -1, 2147483647, 1) +
      '</div></details><div id="menu"></div>',
    [
      btn('Unload', 'Power', async () => {
        try {
          await api.unload()
          hide()
        } catch (e) {
          toast(err(e))
        }
      }, 'softRed'),
      btn('Reload model', 'RefreshCw', () => apply(true)),
      btn('Save', 'Check', () => apply(false), 'primary'),
    ],
    'Model and device',
  )
  $('fcModels').onclick = () => window.modelWindows.manage()
  // What this PC cannot run safely turns grey, with the reason beside it.
  api.limits().then((no) => {
    for (const key of ['backend', 'margin', 'threads'])
      for (const option of $('f_' + key)?.options || []) {
        const why = no[key]?.[option.value]
        if (!why || option.selected) continue
        option.disabled = true
        option.textContent += ' · ' + why
      }
  }, () => {})
  $('menu').append(
    btn('General folder', 'Folder', () => api.folder()),
    btn('Verify models', 'ShieldCheck', async (e) => {
      let b = e.currentTarget
      b.disabled = true
      b.textContent = 'Verifying…'
      try {
        toast(await api.verify())
      } catch (error) {
        toast(err(error))
      } finally {
        b.disabled = false
        b.textContent = 'Verify models'
      }
    }),
  )
  async function apply(reload) {
    try {
      if (working) throw Error('Please wait until this reply is finished.')
      const o = readFields(conf)
      hide()
      await api.change({ ...o, reload })
    } catch (e) {
      toast(err(e))
    }
  }
  api.init()
}
function update(s) {
  window.paintConnections?.(s)
  window.paintUpdate?.(s.update)
  window.paintChanges?.(s)
  window.paintProblem?.(s)
  window.modelWindows?.update(s)
  const before = state
  state = { ...s.engine, working: s.working, models: s.catalog?.length || 0 }
  conf = s.opts
  working = s.working
  root = s.work
  const q = state.quant || (conf.quant === 'auto' ? null : conf.quant),
    item = (s.catalog || []).find((row) => row.id === q),
    v = item?.symbol === 'bolt',
    alias = item?.label || ''
  document.documentElement.classList.toggle('vector', v)
  if (state.loaded && prev && q !== prev) feedback('tap')
  if (state.loaded) prev = q
  if (s.requests > previousCount && !before.working && Date.now() - (window.soundTime || 0) > 5000) {
    feedback('send')
    window.soundTime = Date.now()
  }
  previousCount = s.requests
  window.modelName = alias
  window.freeRam = s.ram
  const phase = s.error
    ? 'Retry'
    : s.compacting
      ? 'Tidying up the chat'
      : working && state.loaded
        ? 'Working'
        : /^(?:Idle|Sleeping)$/.test(state.phase) ? 'Unloaded' : state.phase
  $('status').innerHTML =
    '<b class="dot ' + (state.loaded ? 'live' : '') + '"></b><span>' + esc(phase) + '</span>'
  $('status').title = state.error || phase
  $('status').dataset.away = String(phase === 'Unloaded')
  $('status').dataset.ready = String(phase === 'Ready')
  document.body.classList.toggle('starting', !s.online)
  if (s.online) window.opening.leave()
  else {
    window.opening.back()
    window.opening.step(s.step, s.error)
  }
  $('retry').hidden = !s.error
  $('splashTitle').textContent = s.error ? 'Could not open your projects' : 'FinalCommand'
  if (state.error && before.error !== state.error) toast(state.error)
  const d = $('details'),
    h = state.hardware
  $('areas').dataset.area = s.area
  document.body.dataset.area = s.area
  for (const b of $('areas').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.area === s.area))
  if (d && !s.catalog?.length) {
    d.textContent = 'There is no model yet. Open Manage models to add one.'
    return
  }
  if (d && state.error) {
    d.textContent = state.error
    return
  }
  if (d)
    d.innerHTML =
      '<b>' +
      esc(state.phase) +
      ' · ' +
      esc(alias || 'Auto') +
      '</b><small>' +
      esc(state.notice || (state.loaded ? 'Runs on the ' + (state.backend === 'cpu' ? 'processor' : 'graphics card') + '.' : 'Loads with your next message.')) +
      '</small>'
  if ($('numbers'))
    $('numbers').innerHTML = [
      ['Device', h?.gpu?.name || h?.cpu],
      ['Engine', state.backend?.toUpperCase()],
      ['Chat length', state.loaded && Number(state.ctx).toLocaleString() + ' tokens'],
      ['Graphics layers', state.layers],
      ['Free graphics memory', state.loaded && Number.isFinite(state.liveFree) && (state.liveFree / 1024).toFixed(1) + ' GB'],
      ['Free memory', (s.ram / 1024).toFixed(1) + ' GB'],
      ['Chosen because', state.reason],
    ]
      .filter((r) => r[1])
      .map(([a, b]) => '<p><span>' + a + '</span><span>' + esc(b) + '</span></p>')
      .join('')
}
$('moreBtn').innerHTML =
  '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="4.5" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="15.5" cy="10" r="1.4"/></svg>'
$('close').innerHTML = icon('X')

for (const b of $('areas').querySelectorAll('button')) b.onclick = () => api.area(b.dataset.area)
$('findBtn').querySelector('b').innerHTML = icon('Search')
$('findBtn').onclick = () => api.find()
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && !$('dialog').open) {
    e.preventDefault()
    api.find()
  }
})
// What the model is doing, in a small card. Everything that can be changed is one click further.
$('status').onclick = () => {
  if (!$('splash').classList.contains('ready')) return panelPrefs()
  const rows = [
    ['Model', window.modelName || 'Chosen for this device'],
    ['State', state.error || $('status').title],
    ['Runs on', state.loaded ? (state.backend === 'cpu' ? 'Processor' : 'Graphics card') : ''],
  ].filter((r) => r[1])
  const away = !state.loaded && /^(?:Unloaded|Idle|Sleeping)$/.test(state.phase || '')
  api.card({ title: 'Model', rows, note: state.loaded ? '' : !state.models ? 'There is no model yet. Add one to start.' : away ? 'The model loads when you write your next message.' : '', right: Math.round(innerWidth - $('status').getBoundingClientRect().right), live: !!state.loaded, actions: [
      ...(state.loaded ? [{ id: 'unload', label: working ? 'Unload model after this reply' : 'Unload model', symbol: 'power', off: !!working, red: true }] : !state.models ? [{ id: 'models', label: 'Add a model', symbol: 'gauge' }] : away ? [{ id: 'load', label: 'Load model', symbol: 'power' }] : []),
      { id: 'device', label: 'Model and device settings', symbol: 'gear' },
    ] })
}
async function switchModel(what) {
  if (what === 'load' && !state.models) return direct.models()
  try {
    if ((what === 'load') === !!state.loaded) return toast(what === 'load' ? 'The model is already loaded.' : 'The model is already unloaded.')
    await api[what]()
    if (what === 'unload') toast('Model unloaded. It loads again with your next message.')
  } catch (e) {
    toast(err(e))
  }
}
// Everything that is not needed all the time is in one menu. The chat page draws it, since it lies over this bar.
const more = {
  tools: ['Tools', 'Documents, research, code and more', 'work', () => toolbox()],
  editor: ['Open in VS Code', 'The folder of this project', 'code', () => openEditor()],
  connections: ['Connections', '', 'link', () => window.showConnections()],
  stats: ['Stats', 'Your use of this app so far', 'chart', () => window.showStats()],
  settings: ['Settings', 'Look, model, memory and storage', 'gear', () => api.preferences()],
  problem: ['Report a problem', 'You see everything before it is sent', 'flag', () => window.openProblem()],
}
$('moreBtn').onclick = () => {
  if (!$('splash').classList.contains('ready')) return toolbox()
  api.more(
    Object.entries(more).map(([id, [label, hint, symbol]]) => {
      const links = id === 'connections' ? window.linkSummary?.() : null
      return { id, label, hint: links?.text || hint, symbol, warn: !!links?.warn }
    }),
  )
}
const direct = { project: () => showProjects(), unload: () => switchModel('unload'), load: () => switchModel('load'), projectOwn: () => projectPanel(), look: () => lookPanel(), voice: () => voicePanel(), phone: () => window.showPhone(), device: () => panelPrefs(), memory: () => api.openMemory(), browser: () => $('browserBtn').click(), changes: () => $('changesBtn').click(), models: () => window.modelWindows?.manage(), research: () => webPanel(), library: () => showLibrary(), reports: () => exportPanel(), sources: () => sourcePanel(), github: () => githubPanel('home'), storage: () => storagePanel(), notifications: () => notificationPanel() }
api.onMore((id) => (more[id]?.[3] || direct[id])?.())
// A picture of the chat stays behind a dialog, so the window never turns black.
api.onBehind((s) => {
  const back = $('behind')
  back.hidden = !s
  back.style.backgroundImage = s ? 'url(' + s.url + ')' : ''
  if (s) Object.assign(back.style, { width: s.width + 'px', height: s.height + 'px' })
})
api.onPanel((which) =>
  which === 'githubLogin'
    ? githubPanel('login')
    : which === 'githubReview'
      ? githubPanel('push')
      : which === 'exports'
        ? filePanel()
        : which === 'reports'
          ? exportPanel()
          : which === 'projects'
            ? showProjects()
            : which === 'sources'
              ? sourcePanel()
              : which === 'library'
                ? showLibrary()
                : which === 'tools'
                  ? toolbox()
                  : which === 'connections'
                    ? window.showConnections()
                    : which.startsWith('github')
                      ? githubPanel(
                          which === 'githubRepos' ? 'repos' : which === 'githubChanges' ? 'changes' : 'home',
                        )
                      : which === 'stats'
                        ? window.showStats()
                      : which === 'storage'
                        ? storagePanel()
                        : which === 'notifications'
                          ? notificationPanel()
                          : which === 'look'
                            ? lookPanel()
                          : which === 'voice'
                            ? voicePanel()
                          : which === 'phone'
                            ? window.showPhone()
                          : panelPrefs(),
)
$('retry').onclick = () => api.retry()
let overlayVisible = false
function updateOverlay(swap) {
  const open = $('dialog').open || $('ask').open
  if (open === overlayVisible) return
  overlayVisible = open
  if (open) document.body.classList.add('covered')
  void api.overlay(open, swap === true).finally(() => overlayVisible === open && document.body.classList.remove('covered'))
}
$('dialog').addEventListener('close', updateOverlay)
// Questions from the app, one after the other. Closing one means no.
const asked = []
function nextQuestion() {
  const box = $('ask'), q = asked[0]
  if (box.open || !q) return
  $('askTitle').textContent = q.message
  $('askText').textContent = q.detail || ''
  $('askYes').textContent = q.label
  $('askNo').textContent = q.no || 'Cancel'
  const negative = /^(?:delete|remove|discard|reset|overwrite|force|stop|disconnect|sign out)\b/i.test(q.label)
  $('askYes').className = negative ? 'danger' : 'primary'
  box.returnValue = ''
  box.showModal()
  $('askNo').focus()
  updateOverlay()
}
$('askNo').onclick = () => $('ask').close('no')
$('askYes').onclick = (e) => e.isTrusted && $('ask').close('yes')
$('ask').addEventListener('close', () => {
  const q = asked.shift()
  if (q) void api.answer(q.id, $('ask').returnValue === 'yes')
  if (asked.length) nextQuestion()
  else updateOverlay()
})
api.onAsk((q) => {
  if (!q.over) return asked.push(q), nextQuestion()
  const at = asked.findIndex((x) => x.id === q.id)
  if (at === 0) $('ask').close('no')
  else if (at > 0) asked.splice(at, 1)
})
window.addEventListener('unhandledrejection', (e) => toast(err(e.reason)))
api.onStatus(update)
api.init()
async function toast(t) {
  if (!$('dialog').open && (await api.say(String(t)).catch(() => false))) return
  const n = $('toast')
  ;($('dialog').open ? $('dialog') : document.body).append(n)
  n.textContent = t
  n.classList.remove('leave')
  n.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    n.classList.add('leave')
    toastTimer = setTimeout(() => (n.hidden = true), 260)
  }, 4300)
}

function el(tag, cls, html) {
  const n = document.createElement(tag)
  n.className = cls
  n.innerHTML = html
  return n
}
function btn(title, sym, fn, cls = '') {
  let n = el('button', cls, (sym ? icon(sym) : '') + esc(title))
  n.onclick = fn
  return n
}
function mini(sym, title, fn) {
  let n = btn('', sym, fn)
  n.title = title
  n.setAttribute('aria-label', title)
  return n
}
let unsaved = false,
  pressedBeside = false
// Everything about the app itself is one window with one list, whichever part is open.
const sections = {
  General: ['M4 7h9m5 0h2M4 17h2m5 0h9M15.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8.500 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', () => (hide(true), api.preferences(true))],
  Personalize: ['M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18M12 8h7M12 12h9M12 16h7', () => lookPanel()],
  'Model and device': ['M3 18a10 10 0 1 1 18 0M12 14l5-6M3 18h18', () => panelPrefs()],
  Voice: ['M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3', () => voicePanel()],
  Phone: ['M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2', () => window.showPhone()],
  Plugins: ['M7 8H17v5a5 5 0 0 1-10 0zM9 8V3m6 5V3m-3 15v4', () => (hide(), api.integrations('Installed'))],
  Connectors: ['M9 14l6-6m-4 0L7 12a4 4 0 0 0 6 6l3-3m-3 1 4-4a4 4 0 1 0-6-6l-3 3', () => (hide(), api.integrations('Connectors'))],
  Memory: ['M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 17h14M9 7h6M9 11h4', () => api.openMemory()],
  Notifications: ['M5 11V8a7 7 0 0 1 14 0v3l2 5H3zM9 20a3 3 0 0 0 6 0', () => notificationPanel()],
  Stats: ['M4 20h16M6 20v-6m4 6V8m4 12v-9m4 9V4', () => window.showStats()],
  'Storage and backup': ['M3 12l3-8h12l3 8v7H3zM3 12h18m-14 3.5h.3m3 0h.3', () => storagePanel()],
}
function sectionList(now) {
  const nav = $('sections'), here = nav.contains(document.activeElement)
  nav.hidden = !now
  $('dialog').classList.toggle('set', !nav.hidden)
  if (nav.hidden || nav.dataset.now === now) return
  nav.dataset.now = now
  nav.replaceChildren(el('b', '', 'Settings'), ...Object.entries(sections).map(([name, [path, open]]) => {
    const b = btn(name, null, () => Promise.resolve(open()).catch((e) => toast(err(e))))
    b.insertAdjacentHTML('afterbegin', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"></path></svg>')
    if (name === now) b.setAttribute('aria-current', 'page')
    return b
  }))
  if (here) nav.querySelector('[aria-current]').focus()
}
function modal(title, html, actions = [], section = '') {
  unsaved = false
  sectionList(section)
  $('dialog').classList.toggle('models', title === 'Local model')
  $('dialog').classList.remove('mdWide', 'looks')
  $('panel').onchange = null
  $('heading').textContent = title
  $('panel').innerHTML = html
  $('actions').replaceChildren(...actions)
  if (!$('dialog').open) {
    $('dialog').showModal()
    // Nothing is marked before a key is used. The first Tab goes to the first control.
    $('dialog').focus()
  }
  updateOverlay()
  $('panel').scrollTop = 0
}
function hide(swap) {
  if ($('gitPanel')?.getAttribute('aria-busy') === 'true') return
  $('dialog').classList.toggle('swap', swap === true)
  $('dialog').close()
  updateOverlay(swap)
}
$('close').onclick = hide
const beside = (e) => {
  const b = $('dialog').getBoundingClientRect()
  return e.target === $('dialog') && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
}
// Escape and a click beside the dialog happen by accident, so the first one keeps text that is not saved yet.
function keeps() {
  if (!unsaved) return false
  unsaved = false
  toast('Your changes are still here. Close again to discard them.')
  return true
}
$('panel').oninput = (e) => {
  if (e.target.matches('textarea')) unsaved = true
}
// Marking text may end beside the dialog. Only a click that also began there closes it.
$('dialog').onpointerdown = (e) => {
  pressedBeside = beside(e)
}
$('dialog').onclick = (e) => {
  if (pressedBeside && beside(e) && !keeps()) hide()
}
$('dialog').oncancel = (e) => {
  if (e.target === $('dialog') && keeps()) e.preventDefault()
}

function field(key, label, items, value) {
  return (
    '<label>' +
    label +
    '<select id="f_' +
    key +
    '">' +
    items
      .map((i) => {
        const [val, title] = Array.isArray(i) ? i : [i, i]
        return (
          '<option value="' +
          esc(val) +
          '" ' +
          (value === val ? 'selected' : '') +
          '>' +
          esc(title) +
          '</option>'
        )
      })
      .join('') +
    '</select></label>'
  )
}
function toggle(key, label, value) {
  return (
    '<label class="check"><input type="checkbox" id="f_' +
    key +
    '" ' +
    (value ? 'checked' : '') +
    '>' +
    label +
    '</label>'
  )
}
function number(key, label, min, max, step) {
  return (
    '<label>' +
    label +
    '<input type="number" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" id="f_' +
    key +
    '" value="' +
    esc(conf[key]) +
    '"></label>'
  )
}
function readFields(obj) {
  const out = { ...obj }
  for (const k in out) {
    const f = $('f_' + k)
    if (!f) continue
    if (!f.checkValidity() || (f.type === 'number' && !f.value)) throw Error('Check the value for ' + k + '.')
    out[k] = typeof obj[k] === 'number' ? Number(f.value) : typeof obj[k] === 'boolean' ? f.checked : f.value
  }
  return out
}

function soundUI() {
  let audio,
    cache = new Map(),
    last = 0,
    idle
  function tone(kind, amount) {
    if (amount <= 0 || !window.AudioContext) return
    try {
      const now = performance.now()
      if (now - last < 26) return
      last = now
      if (!audio) audio = new AudioContext({ latencyHint: 'interactive' })
      if (audio.state === 'suspended') audio.resume().catch(() => {})
      if (!cache.has(kind)) {
        const rate = audio.sampleRate,
          buffer = audio.createBuffer(1, Math.round(0.073 * rate), rate),
          x = buffer.getChannelData(0)
        const key = kind === 'key',
          hz = key ? 245 : kind === 'send' ? 132 : 168
        let phase = 0
        for (let i = 0; i < x.length; i++) {
          const t = i / rate,
            env = (1 - Math.exp(-t * 3700)) * Math.exp(-t * (key ? 136 : 94))
          phase += (Math.PI * 2 * (hz + 205 * Math.exp(-t * 245))) / rate
          x[i] =
            env * (0.65 * Math.sin(phase) + 0.21 * Math.sin(2.09 * phase)) +
            0.14 * Math.sin(2 * Math.PI * 1180 * t) * Math.exp(-t * 450) +
            0.09 * (Math.random() * 2 - 1) * Math.exp(-t * 490)
        }
        cache.set(kind, buffer)
      }
      const src = audio.createBufferSource(),
        gain = audio.createGain()
      src.buffer = cache.get(kind)
      gain.gain.value = Math.min(1, amount / 100) * (kind === 'key' ? 0.22 : 0.53)
      src.connect(gain)
      gain.connect(audio.destination)
      src.start()
      clearTimeout(idle)
      idle = setTimeout(() => audio.suspend().catch(() => {}), 8000)
    } catch {}
  }
  let lastAlert = -Infinity
  api.onAlert((kind) => {
    if (!conf.alertSound || !conf.volume || performance.now() - lastAlert < 2600) return
    lastAlert = performance.now()
    try {
      if (!audio) audio = new AudioContext({ latencyHint: 'interactive' })
      clearTimeout(idle)
      audio.resume().catch(() => {})
      const pitches = kind === 'approval' ? [392, 587] : kind === 'error' ? [349, 262] : [494]
      pitches.forEach((f, i) => {
        const start = audio.currentTime + i * 0.106,
          osc = audio.createOscillator(),
          g = audio.createGain()
        osc.type = 'sine'
        osc.frequency.value = f
        g.gain.setValueAtTime(0.0001, start)
        g.gain.exponentialRampToValueAtTime((0.23 * conf.volume) / 100, start + 0.012)
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.255)
        osc.connect(g)
        g.connect(audio.destination)
        osc.start(start)
        osc.stop(start + 0.26)
      })
      idle = setTimeout(() => audio.suspend().catch(() => {}), 8000)
    } catch {}
  })
  feedback = (kind) => {
    if (!conf.clicks || performance.now() - lastTap < 900) return
    lastTap = performance.now()
    tone(kind, conf.volume)
  }
  document.addEventListener(
    'pointerdown',
    () => {
      if (conf.clicks && conf.volume && !audio && window.AudioContext) {
        try {
          audio = new AudioContext({ latencyHint: 'interactive' })
          idle = setTimeout(() => audio.suspend().catch(() => {}), 8000)
        } catch {}
      }
    },
    { once: true },
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !conf.typing)
        return
      if (!e.target.matches('textarea,input:not([type]),input[type=text]')) return
      if (e.key.length === 1 || e.key === 'Backspace') tone('key', conf.volume)
    },
    true,
  )
  document.addEventListener('change', (e) => {
    if (e.target.id === 'f_volume' && $('f_clicks').checked) tone('tap', +e.target.value)
  })
  document.addEventListener('input', (e) => {
    if (e.target.id === 'f_volume') $('vol').textContent = e.target.value + '%'
  })
}
soundUI()

function toolbox() {
  if (block()) return
  modal(
    'Tools',
    '<input id="toolFind" type="search" aria-label="Find a tool" placeholder="Find a tool" autocomplete="off"><div id="toolGroups"></div><p id="toolNone" role="status" hidden>No tool with that name. In Work you can simply ask for it.</p>',
  )
  const groups = {
    'Read and find': ['Read a PDF', 'Inspect a local file', 'Project search', 'Code map', 'Compare text'],
    'Look up': ['Web & research', 'Read a page'],
    Make: ['Save from chat', 'Export report', 'Security coursework'],
    'Logs and data': ['Log review', 'Text utilities', 'Format JSON'],
    'Accounts and tools': ['Work tools', 'Connections', 'GitHub'],
  }
  for (const [name] of Object.entries(groups)) $('toolGroups').append(el('section', '', '<h3>' + name + '</h3><div class="toolGrid"></div>'))
  for (const [title, subtitle, ico, fn] of [
    ['Work tools', 'See everything Work can use', 'ListFilter', showLibrary],
    ['Text utilities', 'Work with logs, dates and JSON', 'FlaskConical', () => localLab()],
    [
      'Connections',
      'See which accounts are connected',
      'SlidersHorizontal',
      () => window.showConnections(),
    ],
    ['GitHub', 'Your repositories, changes and pull requests', 'GitBranch', () => githubPanel()],
    ['Project search', 'Find a passage in the project’s files', 'TextSearch', () => sourcePanel()],
    ['Code map', 'See how the code is built up', 'GitBranch', () => sourcePanel('map')],
    [
      'Inspect a local file',
      'Read a document, table, code or recording',
      'TextSearch',
      localFilesPanel,
    ],
    ['Save from chat', 'Turn an answer into a file, email or event', 'FileText', filePanel],
    ['Export report', 'Save an answer as Word or PDF', 'FileText', exportPanel],
    ['Security coursework', 'Start a report, code review or security analysis', 'FlaskConical', studies],
    ['Read a PDF', 'Read a PDF and take pages into the chat', 'FileText', () => readPdf()],
    ['Log review', 'Count events or hide private data', 'TextSearch', logs],
    [
      'Web & research',
      'Search pages, Wikipedia and papers',
      'BookOpen',
      () => webPanel('web'),
    ],
    ['Read a page', 'Take the text of a web page', 'FileText', () => webPanel('read')],
    ['Compare text', 'See what differs between two texts', 'GitBranch', () => localPanel(true)],
    ['Format JSON', 'Check JSON and make it readable', 'ListFilter', () => localPanel(false)],
  ]) {
    const b = el(
      'button',
      'toolrow',
      icon(ico, 19) + '<span>' + title + '<small>' + subtitle + '</small></span>' + icon('ChevronRight', 15),
    )
    b.onclick = fn
    b.dataset.find = (title + ' ' + subtitle).toLowerCase()
    $('toolGroups').children[Object.values(groups).findIndex((g) => g.includes(title))].lastChild.append(b)
  }
  const find = $('toolFind'), all = [...$('toolGroups').querySelectorAll('.toolrow')]
  find.oninput = () => {
    const words = find.value.toLowerCase().split(/\s+/)
    for (const b of all) b.hidden = !words.every((w) => b.dataset.find.includes(w))
    for (const s of $('toolGroups').children) s.hidden = !s.querySelector('.toolrow:not([hidden])')
    $('toolNone').hidden = all.some((b) => !b.hidden)
  }
  find.onkeydown = (e) => e.key === 'Enter' && all.find((b) => !b.hidden)?.click()
  find.focus()
}

function localPanel(diff) {
  modal(
    diff ? 'Compare text' : 'Format JSON',
    '<small>Runs on this PC. ' +
      (diff
        ? 'Paste both versions.'
        : 'Very large numbers can be rounded.') +
      '</small><div class="' +
      (diff ? 'grid' : '') +
      '"><label>' +
      (diff ? 'Before' : 'Input') +
      '<textarea id="left" maxlength="100000" rows="7"></textarea></label>' +
      (diff ? '<label>After<textarea id="right" maxlength="100000" rows="7"></textarea></label>' : '') +
      '</div><div id="toolResult"></div>',
    [
      btn('Back', '', toolbox),
      btn(
        diff ? 'Compare' : 'Format',
        'Check',
        () => {
          const left = $('left').value,
            result = $('toolResult')
          result.replaceChildren()
          try {
            let out
            if (diff) {
              const parts = window.compareLines(left, $('right').value, { timeout: 800, maxEditLength: 2000 })
              if (!parts) throw Error('These texts are too long. Please compare a smaller part.')
              out = parts
                .map((p) =>
                  (p.value.endsWith('\n') ? p.value : p.value + '\n').replace(
                    /^(?=.)/gm,
                    p.added ? '+ ' : p.removed ? '- ' : '  ',
                  ),
                )
                .join('')
            } else out = JSON.stringify(JSON.parse(left), null, 2)
            if (!out.trim()) throw Error('Please enter some text first.')
            const pre = el('pre', '', '')
            pre.textContent = out
            result.append(
              pre,
              btn('Copy', 'Copy', () => copy(out)),
              btn('Save in General', 'Paperclip', () =>
                addSource(diff ? 'Comparison.diff' : 'Formatted.json', out),
              ),
            )
          } catch (e) {
            result.textContent = err(e)
          }
        },
        'primary',
      ),
    ],
  )
  $('left').focus()
}
function webPanel(mode = 'web', initial = '', history = [], saved = null, auto = false) {
  const readingPage = mode === 'read',
    browser = mode === 'browser'
  modal(
    'Web & research',
    '<div id="engineTabs"></div><label>' +
      (readingPage ? 'Public page URL' : 'Search terms') +
      '<input autocomplete="off" id="webQuery" maxlength="' +
      (readingPage ? 2048 : 400) +
      '" placeholder="' +
      (readingPage ? 'https://…' : 'Enter a search') +
      '"></label><small>' +
      (readingPage
        ? 'Reads the text of a public page. You can also paste a link in Work.'
        : mode === 'web'
          ? 'Search the web with DuckDuckGo and read the results here.'
          : browser
            ? 'Opens the search in your own browser.'
            : 'Sends only the query to ' +
              (mode === 'wiki'
                ? 'Wikipedia.'
                : 'Crossref. You see the details of a paper, not its full text.')) +
      ' Please leave private information out of a search.</small><div id="results"></div>',
    [
      btn(history.length ? 'Previous page' : 'Back', '', () => {
        if (!history.length) return toolbox()
        const prev = history.at(-1)
        webPanel(prev.mode, prev.q, history.slice(0, -1), prev.items)
      }),
      btn(readingPage ? 'Read page' : browser ? 'Open browser' : 'Search', 'Search', submit, 'primary'),
    ],
  )
  const results = $('results'),
    input = $('webQuery'),
    go = $('actions').lastChild
  input.value = initial
  input.focus()
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !go.disabled) submit()
  }
  for (const [id, name] of [
    ['web', 'Search'],
    ['read', 'Read page'],
    ['wiki', 'Wikipedia'],
    ['papers', 'Papers'],
    ['browser', 'External'],
  ])
    $('engineTabs').append(
      btn(
        name,
        '',
        () => webPanel(id, id === 'read' || readingPage ? '' : input.value),
        mode === id ? 'chosen' : '',
      ),
    )
  if (saved || auto) submit()
  async function submit() {
    if (go.disabled) return
    const q = input.value.trim()
    if (!q) return input.focus()
    if (!api.source) {
      results.textContent = 'Online sources need the FinalCommand app.'
      return
    }
    go.disabled = true
    results.textContent = 'Loading…'
    try {
      const items = saved || (await api.source(mode, q))
      saved = null
      const visit = (url) => webPanel('read', url, [...history, { mode, q, items }].slice(-8), null, true)
      if (!results.isConnected) return
      results.replaceChildren()
      if (browser) {
        results.textContent = 'Search opened in your browser.'
        return
      }
      if (readingPage) {
        const note = el('p', '', '')
        note.textContent =
          items.url +
          ' · ' +
          items.text.length.toLocaleString() +
          ' characters' +
          (items.partial ? ' · first 150,000 only' : '')
        const pre = el('pre', '', '')
        pre.className = 'fc-reader-text'
        pre.tabIndex = 0
        pre.textContent = items.text
        input.value = items.url
        const date = new Date().toISOString().slice(0, 10)
        results.append(
          note,
          pre,
          btn(
            'Save page',
            'Paperclip',
            () =>
              addSource(
                items.title + ' · ' + date,
                'Source ' + items.url + '\nRetrieved ' + date + '\n' + items.text,
              ),
            'primary',
          ),
          mini('Copy', 'Copy URL', () => copy(items.url)),
        )
        if (items.links?.length) {
          const links = el(
            'details',
            'fc-reader-links',
            '<summary>Links on this page · ' + items.links.length + '</summary>',
          )
          for (const link of items.links) {
            const entry = btn(link.title, '', () => visit(link.url))
            entry.title = link.url
            const target = el('small', '', '')
            target.textContent = link.url
            entry.append(target)
            links.append(entry)
          }
          results.insertBefore(links, pre)
        }
        return
      }
      if (!items.length) results.textContent = 'No results. Try fewer words.'
      for (const item of items) {
        const group = el(
          'div',
          'webResult',
          '<strong>' + esc(item.title) + '</strong><small>' + esc(item.citation || item.url) + '</small>',
        )
        if (item.citation)
          group.append(
            btn('Save citation', 'Paperclip', () => addSource('Citation · ' + item.title, item.citation)),
          )
        group.append(
          btn('Read page', 'BookOpen', () => visit(item.url)),
          mini('Copy', 'Copy URL', () => copy(item.url)),
        )
        results.append(group)
      }
    } catch (e) {
      results.textContent = err(e)
    } finally {
      go.disabled = false
    }
  }
}

async function openEditor() {
  try {
    const r = await api.openEditor()
    toast(r?.error || 'VS Code is open.')
  } catch (e) {
    toast(err(e))
  }
}
