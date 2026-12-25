'use strict'
// Models in the main window: the first start, installing from a link or a name, and the list of what is here.
;(() => {
  const moving = (s) => s && !/^(?:done|failed|stopped)$/.test(s.phase)
  let now = null, seen = false, suggested = null, had = null
  const gig = (n) => (n >= 1e10 ? Math.round(n / 1e9) : (n / 1e9).toFixed(1)) + ' GB'
  const share = (s) => (s?.total ? Math.min(1, s.done / s.total) : 0)
  // One line for the running installation. It keeps its element, so the line glides on.
  function paint() {
    const box = $('mdNow')
    if (!box) return
    const on = moving(now)
    box.hidden = !on
    if (!on) return
    if (!box.firstChild) {
      box.innerHTML = '<div class="mdHead"><b></b><span></span></div><div class="mdLine"><i></i></div><div class="mdFoot"><small role="status"></small></div>'
      const stop = btn('Stop', null, () => api.stopInstall().catch((e) => toast(err(e))), 'danger')
      box.lastChild.append(stop)
    }
    const part = now.phase === 'download' ? share(now) : 1
    box.querySelector('b').textContent = now.name
    box.querySelector('span').textContent = now.phase === 'download' ? Math.floor(part * 100) + '%' : ''
    box.querySelector('i').style.setProperty('--done', Math.max(0.012, part))
    box.classList.toggle('busy', now.phase !== 'download')
    box.querySelector('small').textContent = now.text
  }
  const lock = () => {
    for (const b of document.querySelectorAll('[data-md-install]')) b.disabled = moving(now)
  }
  const say = (text, bad) => {
    const n = $('mdSay')
    if (!n) return
    n.textContent = text
    n.classList.toggle('bad', !!bad)
  }
  async function start(id) {
    for (const b of document.querySelectorAll('[data-md-install]')) b.disabled = true
    try {
      say('')
      await api.installModel(id)
      $('mdFound')?.replaceChildren()
    } catch (e) {
      say(err(e), true)
      lock()
    }
  }
  function card(o, first, label = 'Download') {
    const n = el('div', 'mdCard' + (first ? ' first' : ''), '<div><b>' + esc(o.name) + '</b><p>' + esc(o.about || o.note || o.fit) + '</p><small>' + esc(o.size + ' from ' + o.from) + (o.eyes ? ' · reads pictures' : '') + '</small></div>')
    if (o.full) n.append(el('p', 'bad', esc(o.full)))
    else {
      const b = btn(o.here ? 'Use it' : label, null, () => start(o.id), first ? 'primary' : '')
      b.dataset.mdInstall = ''
      b.title = o.file
      n.append(b)
    }
    return n
  }
  async function look(text) {
    const found = $('mdFound'), go = $('mdGo')
    if (!text.trim() || !found) return
    go.disabled = true
    found.replaceChildren()
    say('Looking for the version that fits this PC')
    try {
      const r = await api.findModel(text)
      if (!found.isConnected) return
      say(r.choices ? 'No model has exactly this name. Which one do you mean?' : '')
      if (r.offer) found.append(card(r.offer, true))
      else for (const c of r.choices) {
        const b = btn(c.name, null, () => (($('mdText').value = c.repo), look(c.repo)), 'mdPick')
        b.append(el('small', '', esc(c.repo.split('/')[0])))
        found.append(b)
      }
    } catch (e) {
      say(err(e), true)
    } finally {
      go.disabled = false
      lock()
    }
  }
  const finder = '<form id="mdFind"><input id="mdText" type="text" maxlength="600" aria-label="Model name or link" placeholder="Paste a link or type a model name" autocomplete="off" spellcheck="false"></form><p id="mdSay" role="status"></p><div id="mdFound"></div>'
  function wire() {
    const go = btn('Find', null, () => look($('mdText').value))
    go.id = 'mdGo'
    go.type = 'submit'
    $('mdFind').append(go)
    $('mdFind').onsubmit = (e) => e.preventDefault()
    paint()
    lock()
  }
  async function own() {
    try {
      say('')
      await api.addModel()
    } catch (e) {
      say(err(e), true)
    }
  }
  // Nothing is here yet. One click is enough, everything else is optional.
  async function welcome() {
    modal('Choose your AI model', '<div class="mdFirst"><p class="mdLead">It runs on this PC, and your chats stay here. These fit your device best.</p><div id="mdNow" hidden></div><div id="mdPicks"><div class="mdCard wait"></div><div class="mdCard wait"></div><div class="mdCard wait"></div></div>' + finder + '</div>', [
      btn('Choose a file on this PC', null, own),
      btn('Look around first', null, hide),
    ])
    $('dialog').classList.add('mdWide')
    wire()
    try {
      suggested ||= (await api.suggestModels()).rows
      const box = $('mdPicks')
      if (!box) return
      const best = Math.max(0, suggested.findIndex((o) => o.quick && !o.full))
      box.replaceChildren(...suggested.map((o, i) => card(o, i === best)))
      if (!suggested.length) throw Error('No model could be found for this PC.')
      lock()
    } catch (e) {
      const box = $('mdPicks')
      if (!box) return
      box.replaceChildren(el('div', 'mdCard', '<div><b>No connection to the model library</b><p>' + esc(err(e)) + '</p></div>'))
      box.firstChild.append(btn('Try again', null, welcome))
    }
  }
  async function manage() {
    // Coming from another window, it only goes on while that one is still open. From the menu there is none.
    const from = $('dialog').open
    try {
      const { rows, error } = await api.modelList()
      if (from && !$('dialog').open) return
      modal('Models', '<div id="mdNow" hidden></div>' + finder + '<div id="mdRows"></div>' + (error ? '<p class="bad">' + esc(error) + '</p>' : ''), [
        btn('Back', null, panelPrefs),
        btn('Choose a file on this PC', null, own),
      ], 'Model and device')
      $('dialog').classList.add('mdWide')
      wire()
      const names = () => api.nameModels(rows.map((r) => ({ id: r.id, label: $('md_' + r.id).value })))
      $('mdRows').append(...rows.map((r) => {
        const n = el('div', 'mdRow', '<div><input id="md_' + esc(r.id) + '" type="text" maxlength="30" aria-label="Name of ' + esc(r.base) + '" title="Click to rename" placeholder="' + esc(r.base) + '" autocomplete="off" spellcheck="false"><small>' + esc(gig(r.size) + ' · ' + (r.installed ? r.hint : 'File missing')) + '</small></div>')
        const field = n.querySelector('input')
        field.value = r.label
        field.onkeydown = (e) => e.key === 'Enter' && field.blur()
        field.onchange = () => names().then(() => say('Name saved'), (e) => say(err(e), true))
        const bin = btn('Delete', null, async () => {
          try {
            if (await api.removeModel(r.id)) await manage()
          } catch (e) {
            say(err(e), true)
          }
        }, 'danger')
        n.append(bin)
        return n
      }))
      if (!rows.length) $('mdRows').append(el('p', 'mdNone', 'No model is here yet.'))
    } catch (e) {
      toast(err(e))
    }
  }
  api.onInstall((s) => {
    const was = moving(now), name = now?.name
    now = s
    paint()
    lock()
    if (!was || moving(s) || !$('mdNow')) return
    // The list or the welcome is still open: show what came of it.
    if (s?.phase === 'done') return document.querySelector('.mdFirst') ? hide() : void manage().then(() => say(name + ' is ready'))
    say(s?.phase === 'failed' ? s.text : '', true)
  })
  window.modelWindows = {
    manage,
    welcome,
    // Every state of the app comes through here. The welcome opens once, when there is nothing to work with.
    update(s) {
      if (s.install && !now) now = s.install
      const count = s.catalog?.length || 0
      if (had !== null && had !== count) suggested = null
      had = count
      if (!s.online || count || seen || s.noWelcome) return
      seen = true
      // The opening finishes its movement first.
      setTimeout(() => !$('dialog').open && void welcome(), 700)
    },
  }
})()
