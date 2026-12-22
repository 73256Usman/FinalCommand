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
    const i = await api.storageInfo()
    modal(
      'Storage and backup',
      '<div class="alertRows"><strong>' +
        esc((i.free / 1073741824).toFixed(1)) +
        ' GB free</strong><p>A backup saves your chats, memories and settings. Your project files are not part of it, so keep a copy of those on another drive.</p><small id="savedBackup" role="status">' +
        (i.last ? 'Last backup: ' + esc(i.last) : 'No backup yet') +
        '</small><small>Close FinalCommand before you unplug this drive.</small><button id="fcCheckStart">Check installation</button></div>',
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
    )
    $('fcCheckStart').onclick = deviceCheck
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
  let files = p.files,
    dirty = false
  const size = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
  const save = btn(
    'Save',
    'Check',
    async () => {
      save.disabled = true
      try {
        await api.projectSettings({ action: 'save', id: p.id, instructions: $('own').value, note: $('ownNote').value, files: files.map((f) => f.path) })
        dirty = false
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
    dirty = true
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
      '</div><small>Permission alerts can sound while you work. Adjust volume in Model &amp; device.</small><p id="testInfo" role="status"></p></div>',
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
async function manageModels() {
  try {
    const pending = $('dialog')
    const { rows, error } = await api.modelList()
    if (!pending.open) return
    const form = rows
      .map(
        (r, i) =>
          '<label class="fcNameRow"><span><b>' +
          esc(r.base) +
          '</b><small>' +
          esc((r.size / 2 ** 30).toFixed(2)) +
          ' GB · ' +
          esc(r.installed ? r.hint : 'File missing') +
          '</small></span><input aria-label="' +
          esc(r.base) +
          ' display name" type="text" id="fcName' +
          i +
          '" maxlength="30" value="' +
          esc(r.label) +
          '" placeholder="' +
          esc(r.base) +
          '" autocomplete="off" spellcheck="false"></label>',
      )
      .join('')
    modal(
      'Manage models',
      '<div class="alertRows"><p>Give a model any name you like. An empty name brings back the original one.</p><div>' +
        form +
        '</div><small>To add a model, choose its GGUF file.</small><small id="fcNameStatus" role="status">' +
        esc(error || (!rows.length ? 'No models yet.' : '')) +
        '</small></div>',
      [
        btn('Back', null, panelPrefs),
        btn('Add GGUF', null, async (e) => {
          const info = $('fcNameStatus'),
            buttons = [...$('actions').children]
          if (rows.some((r, i) => $('fcName' + i).value !== r.label)) {
            info.textContent = 'Save the names first, then add a file.'
            return
          }
          buttons.forEach((b) => (b.disabled = true))
          info.textContent =
            'Checking the file. This can take a few minutes.'
          try {
            const name = await api.addModel()
            if (info.isConnected && $('dialog').open) {
              if (name) {
                await manageModels()
                if ($('fcNameStatus'))
                  $('fcNameStatus').textContent = 'Added ' + name + '. Choose it beside the message box.'
              } else info.textContent = ''
            }
          } catch (e) {
            info.textContent = err(e)
          } finally {
            buttons.forEach((b) => (b.disabled = false))
          }
        }),
        btn(
          'Save names',
          null,
          async (e) => {
            const b = e.currentTarget,
              info = $('fcNameStatus')
            b.disabled = true
            try {
              await api.nameModels(rows.map((r, i) => ({ id: r.id, label: $('fcName' + i).value })))
              if (info.isConnected && $('dialog').open) {
                panelPrefs()
                toast('Model names saved')
              }
            } catch (e) {
              info.textContent = err(e)
            } finally {
              b.disabled = false
            }
          },
          'primary',
        ),
      ],
    )
    if (!rows.length || error) $('actions').lastElementChild.disabled = true
    if (error) $('actions').children[1].disabled = true
  } catch (e) {
    toast(err(e))
  }
}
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
      field('max', 'Longest reply (tokens)', [512, 1024, 2048, 4096], conf.max) +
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
  )
  $('fcModels').onclick = manageModels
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
  const before = state
  state = { ...s.engine, working: s.working }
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
    d.textContent = 'There is no model yet. Add one in Manage models.'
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
  api.card({ title: 'Model', rows, note: away ? 'The model loads when you write your next message.' : '', right: Math.round(innerWidth - $('status').getBoundingClientRect().right), live: !!state.loaded, actions: [
      ...(state.loaded ? [{ id: 'unload', label: working ? 'Unload model after this reply' : 'Unload model', symbol: 'power', off: !!working, red: true }] : away ? [{ id: 'load', label: 'Load model', symbol: 'power' }] : []),
      { id: 'device', label: 'Model and device settings', symbol: 'gear' },
    ] })
}
async function switchModel(what) {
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
const direct = { project: () => showProjects(), unload: () => switchModel('unload'), load: () => switchModel('load'), projectOwn: () => projectPanel(), device: () => panelPrefs(), browser: () => $('browserBtn').click(), changes: () => $('changesBtn').click(), models: () => manageModels(), research: () => webPanel(), library: () => showLibrary(), reports: () => exportPanel(), sources: () => sourcePanel(), github: () => githubPanel('home'), storage: () => storagePanel(), notifications: () => notificationPanel() }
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
                          : panelPrefs(),
)
$('retry').onclick = () => api.retry()
let overlayVisible = false
function updateOverlay() {
  const open = $('dialog').open
  if (open === overlayVisible) return
  overlayVisible = open
  void api.overlay(open)
}
$('dialog').addEventListener('close', updateOverlay)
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
function modal(title, html, actions = []) {
  $('dialog').classList.toggle('models', title === 'Local model')
  $('heading').textContent = title
  $('panel').innerHTML = html
  $('actions').replaceChildren(...actions)
  if (!$('dialog').open) $('dialog').showModal()
  updateOverlay()
  $('panel').scrollTop = 0
}
function hide() {
  if ($('gitPanel')?.getAttribute('aria-busy') === 'true') return
  $('dialog').close()
  updateOverlay()
}
$('close').onclick = hide
$('dialog').onclick = (e) => {
  if (e.target === $('dialog')) {
    let b = e.target.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) hide()
  }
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
    '<div id="toolList"></div><small>In Work you can simply ask. Or choose a tool here.</small>',
  )
  const tools = $('toolList')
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
    tools.append(b)
  }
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

// Minimal monochrome Codex-style Changes/Diff drawer & one-click VS Code launcher.
const diffIcon =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/></svg>'

if ($('changesBtn')) {
  $('changesBtn').innerHTML = diffIcon + '<span>Changes</span><b id="changesBadge" hidden>0</b>'
  $('changesBtn').onclick = () => openChangesPanel()
}
async function openEditor() {
  try {
    const r = await api.changesAction({ op: 'open_vscode' })
    toast(r?.error || 'VS Code is open.')
  } catch (e) {
    toast(err(e))
  }
}

function renderDiffHtml(raw) {
  if (!raw || !raw.trim()) return '<div class="fc-diff-empty">Nothing to show for this file.</div>'
  return raw
    .split(/\r?\n/)
    .slice(0, 450)
    .map((line) => {
      const cls = line.startsWith('+++') || line.startsWith('---')
        ? 'fc-d-meta'
        : line.startsWith('@@')
          ? 'fc-d-hunk'
          : line.startsWith('+')
            ? 'fc-d-add'
            : line.startsWith('-')
              ? 'fc-d-del'
              : 'fc-d-ctx'
      return '<div class="' + cls + '">' + esc(line || ' ') + '</div>'
    })
    .join('')
}

async function openChangesPanel(selectedFile = '') {
  if (!$('splash').classList.contains('ready')) return toast('Please wait for the app to open.')
  modal('Changes', '<small>Looking for changes…</small>', [btn('Close', null, hide)])
  try {
    const info = await api.changesSummary()
    const badge = $('changesBadge')
    if (badge) {
      const n = info.files?.length || 0
      badge.textContent = String(n)
      badge.hidden = !n
    }
    const quickBar =
      '<div class="fc-quick-row">' +
      '<span class="fc-branch-pill">' + esc(info.isRepo ? (info.branch || 'HEAD') : 'No history yet') + '</span>' +
      '<span class="fc-folder-lbl" title="' + esc(info.folder || '') + '">' + esc(info.title || '') + '</span>' +
      '</div>'
    let listHtml = ''
    if (!info.isRepo) {
      listHtml = '<p class="fc-diff-empty">This project does not keep a history of changes yet. You can start one in GitHub.</p>'
    } else if (!info.files.length) {
      listHtml = '<p class="fc-diff-empty">No changes. Everything is saved.</p>'
    } else {
      listHtml =
        '<div class="fc-chg-list">' +
        info.files
          .map(
            (f) =>
              '<div class="fc-chg-row' +
              (selectedFile === f.file ? ' active' : '') +
              '" data-file="' +
              esc(f.file) +
              '"><span class="fc-chg-code">' +
              esc(f.code) +
              '</span><span class="fc-chg-name" title="' +
              esc(f.file) +
              '">' +
              esc(f.file) +
              '</span><span class="fc-chg-stat">' +
              (f.added ? '<b class="fc-d-add">+' + f.added + '</b>' : '') +
              (f.removed ? '<b class="fc-d-del">-' + f.removed + '</b>' : '') +
              '</span><button type="button" class="fc-mini-act" data-op="open_vscode" data-f="' +
              esc(f.file) +
              '" title="Open in VS Code">Code</button><button type="button" class="fc-mini-act" data-op="revert" data-f="' +
              esc(f.file) +
              '" title="Revert file">Undo</button></div>',
          )
          .join('') +
        '</div>'
    }
    const diffRes = info.isRepo ? await api.changesDiff(selectedFile || (info.files?.[0]?.file || '')) : { diff: '' }
    const commitHtml =
      info.isRepo && info.files.length
        ? '<div class="fc-commit-row"><input id="fcCommitMsg" placeholder="Commit message…" autocomplete="off"><button type="button" id="fcDoCommit" class="primary">Commit</button><button type="button" id="fcDoPush">Push</button></div>'
        : ''
    modal(
      'Changes',
      '<div class="fc-changes-wrap">' +
        quickBar +
        listHtml +
        (info.isRepo ? '<div class="fc-diff-box" id="fcDiffBox">' + renderDiffHtml(diffRes.diff) + '</div>' : '') +
        commitHtml +
        '</div>',
      [
        btn('VS Code', null, async () => {
          const r = await api.changesAction({ op: 'open_vscode', file: selectedFile || '' })
          toast(r?.error || 'Opened in VS Code')
        }),
        btn('Terminal', null, async () => {
          const r = await api.changesAction({ op: 'open_terminal' })
          toast(r?.error || 'Opened Terminal')
        }),
        btn('Folder', 'Folder', async () => {
          const r = await api.changesAction({ op: 'open_folder' })
          toast(r?.error || 'Opened Folder')
        }),
        btn('Refresh', null, () => openChangesPanel(selectedFile)),
        btn('Done', null, hide, 'primary'),
      ],
    )
    const dlg = $('dialog')
    dlg.classList.add('fc-changes-dlg')
    dlg.addEventListener('close', () => dlg.classList.remove('fc-changes-dlg'), { once: true })

    for (const row of $('panel').querySelectorAll('.fc-chg-row')) {
      row.onclick = async (e) => {
        const actBtn = e.target.closest('.fc-mini-act')
        if (actBtn) {
          e.stopPropagation()
          const op = actBtn.dataset.op, f = actBtn.dataset.f
          try {
            const res = await api.changesAction({ op, file: f })
            if (res?.error) toast(res.error)
            else {
              toast(op === 'revert' ? 'Reverted ' + f : 'Opened ' + f)
              if (op === 'revert') openChangesPanel('')
            }
          } catch (ex) {
            toast(err(ex))
          }
          return
        }
        const f = row.dataset.file
        for (const r2 of $('panel').querySelectorAll('.fc-chg-row')) r2.classList.toggle('active', r2 === row)
        const box = $('fcDiffBox')
        if (box) {
          box.innerHTML = '<div class="fc-diff-empty">Loading…</div>'
          const d = await api.changesDiff(f).catch(() => ({ diff: '' }))
          box.innerHTML = renderDiffHtml(d.diff)
        }
      }
    }
    const cBtn = $('fcDoCommit')
    if (cBtn) {
      cBtn.onclick = async () => {
        const msg = ($('fcCommitMsg')?.value || '').trim()
        if (!msg) return toast('Please describe the change first.')
        cBtn.disabled = true
        try {
          const r = await api.changesAction({ op: 'commit', message: msg })
          toast(r.exitCode === 0 ? 'Changes saved' : r.stderr || 'Could not save the changes')
          openChangesPanel('')
        } catch (ex) {
          toast(err(ex))
        } finally {
          cBtn.disabled = false
        }
      }
    }
    const pBtn = $('fcDoPush')
    if (pBtn) {
      pBtn.onclick = async () => {
        pBtn.disabled = true
        try {
          const r = await api.changesAction({ op: 'push' })
          toast(r.exitCode === 0 ? 'Uploaded' : r.stderr || 'Could not upload')
        } catch (ex) {
          toast(err(ex))
        } finally {
          pBtn.disabled = false
        }
      }
    }
  } catch (e) {
    toast(err(e))
  }
}

// Keep subtle modified-file badge updated periodically while app is open & idle.
setInterval(async () => {
  if (working || !$('splash')?.classList.contains('ready') || $('dialog')?.open) return
  try {
    const info = await api.changesSummary()
    const b = $('changesBadge')
    if (b) {
      const n = info?.files?.length || 0
      b.textContent = String(n)
      b.hidden = !n
    }
  } catch {}
}, 8000)
