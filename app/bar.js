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
    '<label>Project name<input id="pn" maxlength="71" placeholder="Log review" autocomplete="off"></label><small>Each project has its own files and chats on this drive. Open only trusted folders.</small>',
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
            toast(e.message.includes('EEXIST') ? 'That folder exists. Choose Open existing.' : err(e))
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
    '<small id="fcCheck" role="status">Checking this device and the files on the drive…</small>',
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
        (report.ok ? 'All quick checks passed' : 'Some items need attention') +
        '</strong><div>' +
        display +
        '</div><small>Checks key files and model sizes. Verify account access in Connectors. For a full model checksum, see the guide.</small></div>',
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
      'Storage & backup',
      '<div class="alertRows"><strong>' +
        esc((i.free / 1073741824).toFixed(1)) +
        ' GB available</strong><p class="path">' +
        esc(i.data) +
        '</p><p>Save and verify chats, notes, the project list and device preferences on this drive.</p><p>Backups can contain private chats. Keep a separate copy of your projects and backups on another drive.</p><small id="savedBackup" role="status">' +
        (i.last ? 'Latest backup · ' + esc(i.last) : 'No chat backups yet') +
        '</small><small>Finish tasks and close FinalCommand before ejecting this drive.</small><button id="fcCheckStart">Check installation</button></div>',
      [
        btn('Verify latest', null, async (e) => {
          const b = e.currentTarget,
            info = $('savedBackup')
          b.disabled = true
          info.textContent = 'Checking the file list and checksums…'
          try {
            const t = await api.verifyBackup()
            info.textContent = 'Verified ' + t.count + ' files · ' + t.name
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
            info.textContent = 'Copying and verifying…'
            try {
              const t = await api.backup()
              info.textContent = 'Verified ' + t.count + ' files · ' + t.name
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
      ? '<div class="contextInfo"><b>Last ' +
        esc(m.usage.mode === 'work' ? 'Work' : 'Chat') +
        ' request</b><span>' +
        Math.ceil((100 * m.usage.used) / m.usage.capacity) +
        '% of context</span><meter min="0" max="' +
        m.usage.capacity +
        '" value="' +
        Math.min(m.usage.used, m.usage.capacity) +
        '"></meter><small>' +
        m.usage.used.toLocaleString() +
        ' of ' +
        m.usage.capacity.toLocaleString() +
        ' tokens for input · ' +
        m.usage.cap.toLocaleString() +
        ' reserved for a reply · ' +
        m.usage.tools +
        ' tools</small>' +
        (m.usage.attachments
          ? '<small>Attachments · ' +
            Number(m.usage.attachments.read) +
            ' of ' +
            Number(m.usage.attachments.total) +
            ' read as text' +
            (m.usage.attachments.partial ? ' · ' + Number(m.usage.attachments.partial) + ' excerpted' : '') +
            '</small>'
          : '') +
        (m.usage.capacity !== m.capacity
          ? '<small>Current model · ' +
            Number(m.capacity).toLocaleString() +
            ' tokens. Usage updates on the next message.</small>'
          : '') +
        (m.usage.sources?.length
          ? '<small>Project sources · ' + esc(m.usage.sources.join(' · ')) + '</small>'
          : '') +
        '</div>'
      : '<small>' +
        m.capacity.toLocaleString() +
        ' tokens available for this session. Usage appears after a request.</small>') +
      toggle('enabled', 'Use saved notes', m.enabled) +
      toggle('learn', 'Remember lasting things I say about myself and how I like answers', m.learn) +
      (m.sid ? toggle('private', 'Private chat: learn nothing from it and use nothing about me', m.private) : '') +
      '<div class="known"><b>About you</b>' +
      (m.about?.length
        ? m.about.map((x) => '<p data-id="' + Number(x.id) + '"><span>' + esc(x.content) + '</span><button title="Forget this" aria-label="Forget this">Forget</button></p>').join('')
        : '<small>Nothing yet. Tell the model your name or how you like answers, and it appears here.</small>') +
      '</div>' +
      (m.id
        ? '<label>Pinned to this chat<textarea id="pinned" maxlength="1500" rows="3" placeholder="Remember for this chat…"></textarea></label>'
        : '') +
      '<label>Across chats<textarea id="shared" maxlength="1200" rows="4" placeholder="Remember that my name is…"></textarea></label>' +
      (m.id
        ? '<label>' +
          esc(m.project) +
          ' only<textarea id="localNotes" maxlength="1800" rows="5" placeholder="Remember for this project…"></textarea></label>'
        : '<p>Select a project to edit its notes.</p>') +
      '<small>Use “Remember for this chat”, “Remember for this project” or “Remember that” for all chats. Notes persist after compaction. Avoid secrets. Deleting a note leaves earlier chats and backups intact.</small>',
    [
      btn('Cancel', null, hide),
      btn(
        'Save notes',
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
function notificationPanel() {
  const keys = ['alerts', 'answers', 'approvals', 'errors', 'alertSound']
  modal(
    'Notifications',
    '<div class="alertRows">' +
      toggle('alerts', 'Desktop notifications', conf.alerts) +
      '<p>Windows can show a banner and flash the taskbar. Alerts omit messages and file names.</p><div class="alertOptions">' +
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
                ? 'Windows banners are unavailable here. The taskbar will still flash.'
                : s === 'shown'
                  ? 'Windows accepted the test. Check Do not disturb if no banner appears.'
                  : 'Sent to Windows. Banner visibility depends on Windows settings.'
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
          ' GiB · ' +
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
      '<div class="alertRows"><p>Choose the names shown in FinalCommand. Names stay on this drive. Clearing a name restores its default.</p><div>' +
        form +
        '</div><small>To add a model, place one trusted GGUF in the models folder. New models start in text Chat. Work, vision and reasoning require a compatible profile.</small><small id="fcNameStatus" role="status">' +
        esc(error || (!rows.length ? 'No registered models.' : '')) +
        '</small></div>',
      [
        btn('Back', null, panelPrefs),
        btn('Add GGUF', null, async (e) => {
          const info = $('fcNameStatus'),
            buttons = [...$('actions').children]
          if (rows.some((r, i) => $('fcName' + i).value !== r.label)) {
            info.textContent = 'Save or discard name changes before adding a file.'
            return
          }
          buttons.forEach((b) => (b.disabled = true))
          info.textContent =
            'Checking the file and calculating its checksum. Large files may take several minutes.'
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
    'Local model settings',
    '<div class="readout" id="details"></div><button id="fcModels" type="button">Manage models</button><div class="grid">' +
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
      field('threads', 'CPU threads', [[0, 'Auto'], 2, 4, 6, 8, 12, 16], conf.threads) +
      field('margin', 'VRAM reserve (MiB)', [[0, 'Auto'], 512, 768, 1024, 1536, 2048], conf.margin) +
      field(
        'idle',
        'Unload after',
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
      '</div><small>Auto checks available memory and battery status at launch. Manual model and hardware choices apply until you close the app.</small>' +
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
      '<small>Standard includes a brief explanation. Choose Concise for the essentials or Detailed for more context.</small>' +
      toggle('eco', 'Battery saving', conf.eco) +
      toggle('autoLoad', 'Load the model at launch', conf.autoLoad) +
      toggle('fullAccess', 'Start new chats with Full access (applies after a restart)', conf.fullAccess) +
      toggle('clicks', 'Soft tap on requests and model changes', conf.clicks) +
      '<label>Volume <span id="vol">' +
      conf.volume +
      '%</span><input id="f_volume" type="range" min="0" max="100" value="' +
      conf.volume +
      '"></label><details><summary>Sampling & output</summary><div class="grid">' +
      field('max', 'Max reply tokens', [512, 1024, 2048, 4096], conf.max) +
      number('temp', 'Temperature', 0, 2, 0.01) +
      number('topP', 'Top P', 0.01, 1, 0.01) +
      number('topK', 'Top K', 1, 200, 1) +
      number('repeat', 'Repeat penalty', 0.5, 2, 0.01) +
      number('seed', 'Seed (−1 random)', -1, 2147483647, 1) +
      '</div></details><div id="menu"></div><small>Tools can access files and online services. Use trusted projects and plugins. Review each request.</small>',
    [
      btn('Unload', 'Power', async () => {
        try {
          await api.unload()
          hide()
        } catch (e) {
          toast(err(e))
        }
      }),
      btn('Recheck', 'RefreshCw', () => apply(true)),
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
      if (working) throw Error('Wait for this response to finish.')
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
  const phase = s.error
    ? 'Retry'
    : s.compacting
      ? 'Compacting'
      : working && state.loaded
        ? 'Processing'
        : state.phase
  $('status').innerHTML =
    '<b class="dot ' + (state.loaded ? 'live' : '') + '"></b><span>' + esc(phase) + '</span>'
  $('status').title = state.error || phase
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
  if (d && !s.catalog?.length) {
    d.textContent = 'No model is available. Use Manage models to add a GGUF.'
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
      esc(state.notice || state.reason || 'Auto checks this device before each load') +
      '<br>' +
      esc(h?.gpu?.name || h?.cpu || 'Device') +
      ' · ' +
      (s.ram / 1024).toFixed(1) +
      ' GiB RAM free<br>' +
      esc(state.backend?.toUpperCase() || 'Auto') +
      (state.layers ? ' · ' + esc(state.layers) + ' GPU layers' : '') +
      ' · ' +
      (state.loaded ? state.ctx : conf.ctx).toLocaleString() +
      ' context · ' +
      (state.threads || 'Auto') +
      ' threads' +
      (state.loaded && state.vision ? ' · Vision active' : '') +
      (state.loaded && Number.isFinite(state.liveFree)
        ? '<br>' +
          (state.liveFree / 1024).toFixed(1) +
          ' GiB VRAM free · ' +
          (state.resize ? 'Adjusting on next message' : 'Adaptive context')
        : '') +
      '</small>'
}
$('moreBtn').innerHTML =
  '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="4.5" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="15.5" cy="10" r="1.4"/></svg>'
$('close').innerHTML = icon('X')

$('status').onclick = panelPrefs
// Everything that is not needed all the time is in one menu. The chat page draws it, since it lies over this bar.
const more = {
  tools: ['Tools', 'Documents, research, code and more', 'work', () => toolbox()],
  editor: ['Open in VS Code', 'The folder of this project', 'code', () => openEditor()],
  project: ['New project', 'Choose a folder to work in', 'folder', () => showProjects()],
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
api.onMore((id) => more[id]?.[3]())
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
function toast(t) {
  const parent = $('dialog').open ? $('dialog') : document.querySelector('header')
  parent.append($('toast'))
  $('toast').textContent = t
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4300)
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
    '<div id="toolList"></div><small>Ask directly in Work or choose a tool here. GitHub and web research use the internet.</small>',
  )
  const tools = $('toolList')
  for (const [title, subtitle, ico, fn] of [
    ['Work tools', 'View tools available in this chat', 'ListFilter', showLibrary],
    ['Text utilities', 'Check logs, timestamps, hashes and JSON', 'FlaskConical', () => localLab()],
    [
      'Connections',
      'View live account and plugin status',
      'SlidersHorizontal',
      () => window.showConnections(),
    ],
    ['GitHub', 'Sign in, clone, review changes and push', 'GitBranch', () => githubPanel()],
    ['Project search', 'Find excerpts with file, line and PDF citations', 'TextSearch', () => sourcePanel()],
    ['Code map', 'Browse functions, classes and imports by file', 'GitBranch', () => sourcePanel('map')],
    [
      'Inspect a local file',
      'Read documents, check tables and code, or transcribe audio',
      'TextSearch',
      localFilesPanel,
    ],
    ['Save from chat', 'Excel, charts, code, email drafts, calendar events and text', 'FileText', filePanel],
    ['Export report', 'Review a draft and save a new Word document or PDF', 'FileText', exportPanel],
    ['Security coursework', 'Start a report, code review or security analysis', 'FlaskConical', studies],
    ['Read a PDF', 'Select text or attach a page for visual analysis', 'FileText', () => readPdf()],
    ['Log review', 'Count events or redact common sensitive fields', 'TextSearch', logs],
    [
      'Web & research',
      'Browse public pages, Wikipedia and research papers',
      'BookOpen',
      () => webPanel('web'),
    ],
    ['Read a page', 'Save text from a public HTTPS page', 'FileText', () => webPanel('read')],
    ['Compare text', 'Inspect changes between two files or snippets', 'GitBranch', () => localPanel(true)],
    ['Format JSON', 'Check and indent a JSON document locally', 'ListFilter', () => localPanel(false)],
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
        ? 'Paste both versions, up to 100,000 characters each.'
        : 'Uses standard JavaScript JSON parsing. Very large numbers can round and duplicate keys can merge.') +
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
              if (!parts) throw Error('The comparison is too large. Compare a smaller section.')
              out = parts
                .map((p) =>
                  (p.value.endsWith('\n') ? p.value : p.value + '\n').replace(
                    /^(?=.)/gm,
                    p.added ? '+ ' : p.removed ? '- ' : '  ',
                  ),
                )
                .join('')
            } else out = JSON.stringify(JSON.parse(left), null, 2)
            if (!out.trim()) throw Error('Enter some text first.')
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
        ? 'Reads public text without cookies. To ask about a page, you can also paste its link in Work.'
        : mode === 'web'
          ? 'Search public pages using DuckDuckGo. Choose a result to read it here.'
          : browser
            ? 'Opens DuckDuckGo in your browser. Use Read page to bring a selected result into chat.'
            : 'Sends only the query to ' +
              (mode === 'wiki'
                ? 'Wikipedia.'
                : 'Crossref. Results are citation metadata, not full papers.')) +
      ' Keep private links and secrets out of searches.</small><div id="results"></div>',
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
      results.textContent = 'Use the FinalCommand desktop app for online sources.'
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
  if (!raw || !raw.trim()) return '<div class="fc-diff-empty">No unstaged diff to preview.</div>'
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
  modal('Workspace Diff', '<small>Scanning working tree…</small>', [btn('Close', null, hide)])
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
      '<span class="fc-branch-pill">' + esc(info.isRepo ? (info.branch || 'HEAD') : 'Not a Git repo') + '</span>' +
      '<span class="fc-folder-lbl" title="' + esc(info.folder || '') + '">' + esc(info.title || '') + '</span>' +
      '</div>'
    let listHtml = ''
    if (!info.isRepo) {
      listHtml = '<p class="fc-diff-empty">This project folder is not initialized as a Git repository yet. You can open it directly in VS Code or Terminal below.</p>'
    } else if (!info.files.length) {
      listHtml = '<p class="fc-diff-empty">Working tree is clean. No uncommitted changes.</p>'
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
      'Workspace Diff',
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
          box.innerHTML = '<div class="fc-diff-empty">Loading diff…</div>'
          const d = await api.changesDiff(f).catch(() => ({ diff: '' }))
          box.innerHTML = renderDiffHtml(d.diff)
        }
      }
    }
    const cBtn = $('fcDoCommit')
    if (cBtn) {
      cBtn.onclick = async () => {
        const msg = ($('fcCommitMsg')?.value || '').trim()
        if (!msg) return toast('Enter a commit message first.')
        cBtn.disabled = true
        try {
          const r = await api.changesAction({ op: 'commit', message: msg })
          toast(r.exitCode === 0 ? 'Committed changes' : r.stderr || 'Commit failed')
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
          toast(r.exitCode === 0 ? 'Pushed to origin' : r.stderr || 'Push failed')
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
