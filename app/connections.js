'use strict'
;(() => {
  const labels = {
    in: 'Connected',
    out: 'Sign in on this PC',
    unknown: 'Couldn’t verify account',
    checking: 'Checking this PC…',
    connected: 'Connected',
    connecting: 'Connecting…',
    'waiting-credentials': 'Credentials needed',
    'waiting-authorization': 'Sign in on this PC',
    failed: 'Connection failed',
    running: 'Running',
    enabled: 'Enabled · Access unverified',
    disconnected: 'Disconnected',
  }
  const assets = {
    feishu: 'feishu-2a508b0a2958',
    wecom: 'wecom-a0966c0fba9f',
    dingtalk: 'dingtalk-ebec8000a303',
    linear: 'linear-b8c2e10049b3',
    notion: 'notion-39569d2af24a',
    tencentdocs: 'tencent-docs-cbd8285749ff',
    tencentmeeting: 'tencent-meeting-65c7de8ced24',
  }
  const iconFor = (x, size = 18) => {
    if (x.id === 'github') return ghSymbol(size)
    const asset = assets[x.label.replaceAll(' ', '').toLowerCase()]
    if (asset)
      return (
        '<img width="' +
        size +
        '" height="' +
        size +
        '" alt="" src="../runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-connectors/lib/assets/' +
        asset +
        '.svg">'
      )
    if (x.id === 'connector/lab') return icon('FlaskConical', size)
    return '<span class="linkMonogram">' + esc(x.label.slice(0, 2).toUpperCase()) + '</span>'
  }
  const label = (x) =>
    x.id === 'connector/lab'
      ? 'Work tools · ' +
        (lastStatus?.toolNames?.length
          ? lastStatus.toolNames.length + ' registered'
          : window.bundledToolCount + ' in catalog')
      : x.label + ' · ' + (labels[x.status] || 'Unverified') + (x.count ? ' · ' + x.count + ' tools' : '')
  const tone = (x) =>
    ['in', 'connected'].includes(x.status)
      ? 'good'
      : x.status === 'running'
        ? 'local'
        : ['out', 'failed', 'waiting-credentials', 'waiting-authorization', 'unknown'].includes(x.status)
          ? 'warn'
          : ''
  const nav = $('fcLinks')
  let last = '',
    lastStatus,
    links = []
  const open = (x) => {
    if (x.id === 'github') return githubPanel()
    if (x.id === 'connector/lab') return showLibrary()
    if ($('dialog').open) hide()
    api.integrations(x.kind === 'plugin' ? 'Installed' : 'Connectors')
  }
  function entries() {
    const list = $('linkList')
    if (!list) return
    list.replaceChildren(
      ...links.map((x) => {
        const b = el(
          'button',
          'toolrow',
          iconFor(x, 20) +
            '<span>' +
            esc(x.id === 'connector/lab' ? 'Work tools' : x.label) +
            '<small>' +
            esc(x.id === 'connector/lab' ? label(x).split(' · ')[1] : label(x).slice(x.label.length + 3)) +
            '</small></span>' +
            icon('ChevronRight', 15),
        )
        b.onclick = () => open(x)
        return b
      }),
    )
  }
  function showLinks() {
    modal(
      'Connections',
      '<div id="linkList"></div><small>Green means the account or server is connected. A running plugin may still need a sign-in.</small>',
      [
        btn('Refresh', null, () => api.integrations('refresh')),
        btn('Plugins', null, () => open({ kind: 'plugin' })),
        btn('Connectors', null, () => open({ kind: 'connector' }), 'primary'),
      ],
    )
    entries()
  }
  function chip(html, tip, fn, cls = '') {
    const b = el('button', 'linkBadge ' + cls, html)
    b.setAttribute('aria-label', tip)
    b.dataset.hint = tip
    const show = () => {
      const r = b.getBoundingClientRect()
      api.connectionHint(tip, r.left + r.width / 2)
    }
    const clear = () => api.connectionHint('', 0)
    b.onpointerenter = show
    b.onfocus = show
    b.onblur = clear
    b.onpointerleave = clear
    b.onpointerdown = clear

    b.onclick = fn
    return b
  }
  window.showConnections = showLinks
  window.paintConnections = (s) => {
    lastStatus = s
    const count = window.innerWidth < 1020 ? 2 : window.innerWidth < 1260 ? 3 : 4
    const key = JSON.stringify([s.online, s.githubState, s.links, count, s.toolNames])
    if ($('dialog').open && $('library')) window.updateToolList?.(s.toolNames || [])
    if (last === key) return
    last = key
    if (!s.online) {
      nav.replaceChildren()
      return
    }
    links = [
      { id: 'github', label: 'GitHub', status: s.githubState || 'checking' },
      ...(s.links || []).sort(
        (a, b) => (a.id === 'connector/lab') - (b.id === 'connector/lab') || a.label.localeCompare(b.label),
      ),
    ]
    const shown = links.slice(0, count)
    nav.replaceChildren(...shown.map((x) => chip(iconFor(x), label(x), () => open(x), tone(x))))
    if (links.length > count) nav.append(chip('+' + (links.length - count), 'All connections', showLinks))
    entries()
  }
  window.addEventListener('resize', () => {
    if (lastStatus) window.paintConnections(lastStatus)
  })
  window.addEventListener('online', () => api.integrations('refresh'))
  window.addEventListener('offline', () => api.integrations('refresh'))
})()

async function localLab() {
  const titles = {
    sha256: 'SHA-256 checksum',
    utc: 'Convert time to UTC',
    json_check: 'Check JSON',
    jsonl_check: 'Check JSON Lines',
    frequencies: 'Count repeated lines',
    log_counts: 'Review log signals',
    redact: 'Redact sensitive text',
    text_stats: 'Text statistics',
  }
  const samples = {
    sha256: 'Example text',
    utc: '2026-12-01T12:15:00Z',
    json_check: '{"status":"ready"}',
    jsonl_check: '{"count":1}\n{"count":2}',
    frequencies: 'alpha\nbeta\nalpha',
    log_counts: 'Login failed\nAccess denied\nTimeout',
    redact: 'Contact sample@example.invalid',
    text_stats: 'A short text sample.',
  }
  const catalog = await api.localLab()
  function list() {
    modal(
      'Text utilities',
      '<small>' +
        catalog.length +
        ' utilities run on this PC without a model or an account.</small><div id="labCatalog"></div>',
      [btn('All Work tools', 'ListFilter', showLibrary), btn('Done', 'Check', hide, 'primary')],
    )
    for (const t of catalog) {
      const b = el(
        'button',
        'toolrow',
        '<span>' +
          esc(titles[t.id] || t.id) +
          '<small>' +
          esc(t.description) +
          '</small></span>' +
          icon('ChevronRight', 15),
      )
      b.dataset.lab = t.id
      b.onclick = () => editor(t)
      $('labCatalog').append(b)
    }
  }
  function editor(t) {
    modal(
      titles[t.id],
      '<small>' +
        esc(t.description) +
        '</small><label>Input<textarea id="labInput" rows="5" maxlength="64000" placeholder="Paste text here"></textarea></label><pre id="labOutput" class="ghDiff" aria-live="polite" hidden></pre><p class="ghHelp">In Work mode, ask to use <code>mcp__lab__' +
        esc(t.id) +
        '</code>.</p>',
      [
        btn('Back', null, list),
        btn('Example', null, () => {
          $('labInput').value = samples[t.id]
          $('labOutput').hidden = true
        }),
        btn('Copy result', 'Copy', () => {
          if (!$('labOutput').hidden) copy($('labOutput').textContent)
          else toast('Run the tool first.')
        }),
        btn(
          'Run',
          null,
          async () => {
            const field = $('labInput'),
              result = $('labOutput')
            if (!field.value) return toast('Paste text or choose Example first.')
            try {
              let v = await api.localLab(t.id, field.value)
              if (['text_stats', 'json_check', 'jsonl_check', 'log_counts', 'frequencies'].includes(t.id))
                try {
                  v = JSON.stringify(JSON.parse(v), null, 2)
                } catch {}
              result.textContent = v
              result.hidden = false
            } catch (e) {
              result.hidden = true
              toast(err(e))
            }
          },
          'primary',
        ),
      ],
    )
    $('labInput').oninput = () => {
      $('labOutput').hidden = true
    }
    $('labInput').focus()
  }
  list()
}
