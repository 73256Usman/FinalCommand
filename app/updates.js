/* global api, esc, err, modal, btn, hide, toast, toggle, icon, $ */
// "Update" in the top bar, and the line about the version under Storage and backup.
;(() => {
  let now = { version: '', able: false, next: null, running: false }
  const about = () => (now.running ? 'The update is being installed.' : now.next ? 'Version ' + now.next.version + ' is ready.' : '')
  function paint(s) {
    now = s || now
    const b = $('updateBtn'), show = !!(now.next || now.running)
    if (b.hidden === show) b.hidden = !show
    const text = now.running ? 'Updating' : 'Update'
    if (b.textContent !== text) b.textContent = text
    b.classList.toggle('busy', now.running)
    b.title = about()
    const line = $('versionNow')
    if (line && about()) line.textContent = about()
  }
  async function begin() {
    try {
      paint(await api.installUpdate())
      hide()
      toast('The update is being prepared. You can keep working.')
    } catch (e) {
      toast(err(e))
    }
  }
  function open() {
    if (now.running) return toast('The update is being prepared in its own window. You can keep working.')
    if (!now.next) return
    modal(
      'Version ' + now.next.version + ' is ready',
      '<div class="alertRows updateNews">' +
        (now.next.notes.length ? '<ul>' + now.next.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '') +
        '<p>Your chats, projects, settings and models stay as they are. FinalCommand restarts once at the end, after your current job is done.</p><small>If anything goes wrong, you get your version from before back.</small></div>',
      [btn('Later', null, hide), btn('Update now', null, begin, 'primary')],
    )
  }
  $('updateBtn').onclick = open
  window.paintUpdate = paint
  window.updateLine = (conf) =>
    '<div class="versionRow"><span>Version ' + esc(now.version) + '</span><small id="versionNow" role="status">' + esc(about()) + '</small>' +
    (now.able ? '<button id="lookNow">Check for updates</button></div>' + toggle('updates', 'Look for updates automatically', conf.updates) : '</div>')
  window.updateLine.ready = (save) => {
    if (!$('lookNow')) return
    $('f_updates').onchange = (e) => save({ updates: e.target.checked })
    $('lookNow').onclick = async () => {
      $('versionNow').textContent = 'Looking…'
      const s = await api.lookForUpdate()
      paint(s)
      if (s.next && !s.running) return open()
      if ($('versionNow') && !s.next) $('versionNow').textContent = s.reached ? 'This is the newest version.' : 'The update page cannot be reached right now.'
    }
  }
})()
