/* global api, esc, err, toast */
// The panel beside the chat: tabs, address bar and the edge that sets its width.
// The page itself is drawn by the app on top of the empty middle of this panel.
;(() => {
  const draw = (d) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${d}"/></svg>`
  const I = {
    globe: draw('M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M3.5 9h17m-17 6h17M12 3q-4 4-4 9t4 9q4-4 4-9t-4-9'),
    back: draw('M15 5l-7 7 7 7'), forward: draw('M9 5l7 7-7 7'), reload: draw('M20 11a8 8 0 1 0-1 5m1-11v6h-6'), stop: draw('M6 6l12 12M18 6L6 18'),
    plus: draw('M12 5v14M5 12h14'), close: draw('M7 7l10 10M17 7L7 17'), hide: draw('M4 4h16v16H4zM15 4v16M8 9l3 3-3 3'), out: draw('M14 4h6v6m0-6l-9 9M10 5H4v15h15v-6'), save: draw('M12 4v11m-4-4l4 4 4-4M5 20h14'),
    shield: draw('M12 3l7 2.6v5.6c0 4.4-2.8 7.8-7 9.8-4.2-2-7-5.4-7-9.8V5.6z').replace('</svg>', '<path class="sd-yes" pathLength="1" d="M9 11.8l2.2 2.2 4-4.4"/><path class="sd-no" pathLength="1" d="M4 4l16 16"/></svg>'),
  }
  const side = document.createElement('aside')
  side.id = 'side'
  side.setAttribute('aria-label', 'Browser')
  side.inert = true
  side.innerHTML = `<div class="sd-grip" title="Drag to resize"></div>
    <div class="sd-tabs"><div class="sd-list" role="tablist"></div><button class="sd-new" title="New tab">${I.plus}</button><span class="grow"></span><button class="sd-hide" title="Hide the browser">${I.hide}</button></div>
    <div class="sd-bar"><button data-do="back" title="Back">${I.back}</button><button data-do="forward" title="Forward">${I.forward}</button><button data-do="reload" title="Reload">${I.reload}</button><form><input aria-label="Address" placeholder="Search or type an address" spellcheck="false" autocomplete="off" /></form><button class="sd-ads" role="switch" aria-label="Ad blocker" hidden>${I.shield}<b></b></button><button data-do="save" title="Save a copy in Downloads" hidden>${I.save}</button><button data-do="outside"></button><i class="sd-line"></i></div>
    <div class="sd-code" hidden></div>
    <div class="sd-empty"><h2>Where to?</h2><p>Type an address or a search above. FinalCommand works in these same tabs, and you can take over at any time.</p></div>
    <div class="sd-files" aria-live="polite"></div>`
  document.body.append(side)
  const at = (q) => side.querySelector(q), list = at('.sd-list'), input = at('input')
  const open = document.getElementById('browserBtn')
  open.innerHTML = I.globe + '<span>Browser</span>'
  open.setAttribute('aria-label', 'Browser')
  let now = { tabs: [] }, shown = false
  const run = (op, value) => api.browser(op, value).catch((e) => toast(err(e)))
  open.onclick = () => run(shown ? 'hide' : 'show')
  at('.sd-hide').onclick = () => run('hide')
  at('.sd-new').onclick = () => run('new').then(() => input.focus())
  for (const b of side.querySelectorAll('[data-do]')) b.onclick = () => run('press', b.dataset.do === 'reload' && b.classList.contains('busy') ? 'stop' : b.dataset.do)
  at('.sd-ads').onclick = () => run('ads')
  at('form').onsubmit = (e) => {
    e.preventDefault()
    if (input.value.trim()) run('go', input.value)
    input.blur()
  }
  let typed = false, had = ''
  input.oninput = () => { typed = true }
  input.onfocus = () => { const t = tab(); typed = false; had = t?.url || ''; input.value = t?.url || input.value; input.select() }
  input.onblur = () => paint(now)
  input.onkeydown = (e) => { if (e.key === 'Escape') { input.value = tab()?.url || ''; input.blur() } }
  const tab = () => now.tabs.find((t) => t.id === now.active)
  // People read the site's name, not the whole address.
  const nice = (u) => { try { const x = new URL(u); return x.host.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname) } catch { return u || '' } }

  function tabs(s) {
    const old = new Map([...list.children].map((n) => [+n.dataset.id, n]))
    for (const t of s.tabs) {
      let n = old.get(t.id)
      old.delete(t.id)
      if (!n) {
        n = document.createElement('div')
        n.className = 'sd-tab'
        n.dataset.id = t.id
        n.setAttribute('role', 'tab')
        n.tabIndex = 0
        n.innerHTML = `<i>${I.globe}</i><span></span><button title="Close tab" tabindex="-1">${I.close}</button>`
        n.onclick = (e) => run(e.target.closest('button') ? 'close' : 'select', t.id)
        n.onauxclick = (e) => { if (e.button === 1) run('close', t.id) }
        n.onkeydown = (e) => { if (e.key === 'Enter') run('select', t.id); if (e.key === 'Delete') run('close', t.id) }
        list.append(n)
      }
      const title = t.title && t.url ? t.title : 'New tab'
      if (n.lastTitle !== title) { n.querySelector('span').textContent = n.title = n.lastTitle = title }
      if (n.lastIcon !== t.icon) { n.lastIcon = t.icon; const i = n.querySelector('i'); i.classList.toggle('own', !!t.icon); i.style.backgroundImage = t.icon ? `url(${JSON.stringify(t.icon)})` : '' }
      n.classList.toggle('on', t.id === s.active)
      n.classList.toggle('busy', t.loading)
      n.setAttribute('aria-selected', String(t.id === s.active))
    }
    for (const n of old.values()) n.remove()
  }
  function paint(s) {
    now = s
    if (s.open !== shown) {
      shown = s.open
      side.inert = !shown
      side.classList.toggle('open', shown)
      open.classList.toggle('on', shown)
      if (shown && !tab()?.url) setTimeout(() => { if (shown && !tab()?.url) input.focus() }, 440)
    }
    side.style.width = s.width + 'px'
    side.classList.toggle('alone', !!s.alone)
    tabs(s)
    const t = tab()
    // Another page arrived while the cursor only waited in the field. What somebody is typing stays.
    if (document.activeElement === input && !typed && (t?.url || '') !== had) input.blur()
    if (document.activeElement !== input) input.value = nice(t?.url)
    at('[data-do=back]').disabled = !t?.back
    at('[data-do=forward]').disabled = !t?.forward
    // A document of this PC opens in its own program, and a web page in the browser of the person.
    const out = at('[data-do=outside]'), where = !s.paper ? '' : s.paper.app ? 'Open in ' + s.paper.app : 'Open'
    out.disabled = !t?.url
    out.title = !s.paper ? 'Open in your own browser' : s.paper.app ? where : 'Open in its own program'
    if (out.lastText !== where) out.innerHTML = ((out.lastText = where) ? `<span>${where}</span>` : '') + I.out
    at('[data-do=save]').hidden = !s.paper
    const guard = at('.sd-ads'), ads = t?.ads
    guard.hidden = !ads
    if (ads) {
      guard.setAttribute('aria-checked', String(ads.on))
      guard.title = ads.on ? `Ad blocker is on for ${ads.site}${ads.count ? `, ${ads.count} blocked on this page` : ''}. Click to turn it off here.` : `Ad blocker is off for ${ads.site}. Click to turn it on.`
      guard.querySelector('b').textContent = ads.on ? ads.count || '' : 'Off'
    }
    const r = at('[data-do=reload]')
    r.disabled = !t?.url
    if (r.classList.contains('busy') !== !!t?.loading) { r.classList.toggle('busy', !!t?.loading); r.innerHTML = t?.loading ? I.stop : I.reload; r.title = t?.loading ? 'Stop' : 'Reload' }
    side.classList.toggle('loading', !!t?.loading)
    side.classList.toggle('driven', !!s.working)
    const empty = at('.sd-empty')
    empty.hidden = !!t?.url && !t.error
    if (t?.error) empty.innerHTML = `<h2>This page did not open</h2><p>${esc(t.error)}</p><p>Check the address and the connection, then reload.</p>`
    else if (!t?.url) empty.innerHTML = '<h2>Where to?</h2><p>Type an address or a search above. FinalCommand works in these same tabs, and you can take over at any time.</p>'
    const code = at('.sd-code')
    code.hidden = !s.code
    if (s.code) code.innerHTML = `<span>${esc(s.code.text)}</span>${s.code.value ? `<b>${esc(s.code.value)}</b>` : ''}`
    const files = at('.sd-files')
    files.innerHTML = (s.files || []).filter((f) => f.fresh).map((f) => `<div><span>${esc(f.name)}</span><em>${f.state === 'running' ? (f.part ? Math.round(f.part * 100) + '%' : 'Downloading') : f.state === 'done' ? 'In Downloads' : 'Stopped'}</em><s style="--w:${f.state === 'done' ? 1 : f.part}"></s></div>`).join('')
  }
  api.onBrowser(paint)
  // The edge can be dragged. Width follows the pointer once per picture, not once per event.
  const grip = at('.sd-grip')
  let wish = 0, asked = false
  const move = (e) => {
    wish = innerWidth - e.clientX
    if (asked) return
    asked = true
    requestAnimationFrame(() => { asked = false; run('width', Math.round(wish)) })
  }
  // The pointer is over the chat for most of a drag, so the whole window listens until it is let go.
  const end = () => {
    if (!side.classList.contains('drag')) return
    side.classList.remove('drag')
    removeEventListener('pointermove', move, true)
    for (const k of ['pointerup', 'pointercancel', 'blur']) removeEventListener(k, end, true)
    run('width', Math.round(wish)).then(() => run('drag', false))
  }
  grip.onpointerdown = (e) => {
    if (e.button) return
    e.preventDefault()
    wish = innerWidth - e.clientX
    side.classList.add('drag')
    addEventListener('pointermove', move, true)
    for (const k of ['pointerup', 'pointercancel', 'blur']) addEventListener(k, end, true)
    run('drag', true)
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'l' && shown) { e.preventDefault(); input.focus() }
    if (e.ctrlKey && e.key.toLowerCase() === 't' && shown) { e.preventDefault(); run('new').then(() => input.focus()) }
  })
})()
