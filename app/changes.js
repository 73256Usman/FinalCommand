/* global api, esc, err, modal, btn, hide, toast, el, $ */
// The small "+12 −3" in the top bar and the view behind it: what this chat changed, file by file.
;(() => {
  const draw = (d) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${d}"/></svg>`
  const files = (n) => n + (n === 1 ? ' file' : ' files'), num = (n) => n.toLocaleString('en-US')
  const count = (x) => (x.added ? '<b class="plus">+' + num(x.added) + '</b>' : '') + (x.removed ? '<b class="minus">−' + num(x.removed) + '</b>' : '')
  const WORD = { new: 'New', deleted: 'Deleted', changed: 'Changed' }
  let now = { files: [], added: 0, removed: 0 }, chat = '', working = false, busy = false, again = false, timer = 0, open = '', undone = new Map()
  const button = $('changesBtn')

  function paint() {
    const n = now.files.length
    button.hidden = !n
    if (!n) return
    const html = draw('M7 3h7l5 5v13H7zM14 3v5h5M10 12h6m-3-3v6M10 18h6') + (count(now) || '<b>' + files(n) + '</b>')
    if (button.dataset.html !== html) button.innerHTML = button.dataset.html = html
    button.title = files(n) + ' changed in this chat'
    button.setAttribute('aria-label', button.title)
  }
  async function look() {
    if (busy) return void (again = true)
    busy = true
    const asked = chat
    try {
      const x = await api.changes('list')
      if (asked === chat) { now = x; paint() }
    } catch {} finally {
      busy = false
      if (again) { again = false; void look() }
    }
  }
  window.paintChanges = (s) => {
    const moved = s.chat !== chat, ended = working && !s.working
    if (moved) { now = { files: [], added: 0, removed: 0 }; undone = new Map(); open = ''; paint() }
    chat = s.chat || ''
    if (s.working !== working) {
      clearInterval(timer)
      if (s.working) timer = setInterval(() => !document.hidden && look(), 5000)
    }
    working = !!s.working
    if (s.online && chat && (moved || ended)) void look()
  }

  const rows = (d) => {
    if (d.same) return '<p class="chNone">This file is as it was before this chat.</p>'
    if (!d.plain) return '<p class="chNone">' + (d.kind === 'deleted' ? 'This file was deleted.' : d.kind === 'new' ? 'This is a new file. Open its folder to look at it.' : d.back ? 'This kind of file cannot be compared line by line.' : 'A program changed this file, and there is no earlier copy to compare it with.') + '</p>'
    if (!d.rows.length) return '<p class="chNone">This file is empty.</p>'
    return '<div class="chLines">' + d.rows.map(([k, a, b, t]) =>
      k === '…' ? '<div class="gap"><span>' + num(t) + (t === 1 ? ' line' : ' lines') + ' without changes</span></div>'
        : '<div class="' + (k === '+' ? 'add' : k === '-' ? 'del' : 'same') + '"><i>' + (a || '') + '</i><i>' + (b || '') + '</i><s>' + (k === '-' ? '−' : k === '+' ? '+' : '') + '</s><span>' + (esc(t) || ' ') + '</span></div>').join('') +
      (d.cut ? '<div class="gap"><span>The rest is not shown here.</span></div>' : '') + '</div>'
  }
  async function show(file) {
    open = file
    for (const n of $('chList').children) { n.classList.toggle('on', n.dataset.file === file); n.setAttribute('aria-selected', String(n.dataset.file === file)) }
    const f = now.files.find((x) => x.file === file), head = $('chHead'), body = $('chBody'), id = undone.get(file)
    if (!f) return
    head.innerHTML = '<div><strong></strong><small></small></div><span class="grow"></span>'
    head.querySelector('strong').textContent = f.name
    head.querySelector('small').textContent = [f.place, id ? 'Undone' : WORD[f.kind]].filter(Boolean).join('  ·  ')
    const folder = btn('Show in folder', null, () => api.changes('show', file).catch((e) => toast(err(e))))
    if (f.kind !== 'deleted' && !(id && f.kind === 'new')) head.append(folder)
    if (id) head.append(btn('Redo', null, () => step('redo', [f])))
    else if (f.back) head.append(btn('Undo', null, () => step('undo', [f]), 'quietRed'))
    let html
    try { html = id ? '<p class="chNone">' + (f.kind === 'new' ? 'This file is gone again. Redo brings it back.' : 'This file is as it was before this chat. Redo brings the changes back.') + '</p>' : rows(await api.changes('detail', file)) } catch (e) { html = '<p class="chNone">' + esc(err(e)) + '</p>' }
    if (open !== file || !body.isConnected) return
    body.innerHTML = html
    body.scrollTop = 0
  }
  async function step(op, list) {
    let done = 0
    for (const f of list) {
      try {
        if (op === 'undo') undone.set(f.file, (await api.changes('undo', f.file)).id)
        else { await api.changes('redo', undone.get(f.file)); undone.delete(f.file) }
        done++
      } catch (e) { toast(f.name + ': ' + err(e)); break }
    }
    if (done > 1) toast(files(done) + (op === 'undo' ? ' put back as before.' : ' changed again.'))
    fill()
    void show(open)
    void look()
  }
  // The rows stay where they are after an Undo, so it can be taken back at the same place.
  let shown = { files: [], added: 0, removed: 0 }
  function fill() {
    const left = shown.files.filter((f) => !undone.has(f.file)), sum = left.reduce((s, f) => ({ added: s.added + f.added, removed: s.removed + f.removed }), { added: 0, removed: 0 })
    $('chSum').innerHTML = left.length ? '<span>' + files(left.length) + (shown.more ? ' and ' + num(shown.more) + ' more' : '') + '</span>' + count(sum) : '<span>Everything is as it was before</span>'
    $('chList').replaceChildren(...shown.files.map((f) => {
      const n = el('button', 'chFile' + (f.file === open ? ' on' : '') + (undone.has(f.file) ? ' off' : ''), '<span><b></b><small></small></span><em>' + (undone.has(f.file) ? 'Undone' : count(f) || WORD[f.kind]) + '</em>')
      n.dataset.file = f.file
      n.setAttribute('role', 'option')
      n.querySelector('b').textContent = f.name
      n.querySelector('small').textContent = f.place
      n.onclick = () => show(f.file)
      return n
    }))
    const back = left.filter((f) => f.back)
    $('actions').replaceChildren(...(back.length > 1 ? [btn('Undo all', null, () => step('undo', back), 'quietRed')] : []), el('span', 'grow', ''), btn('Done', null, hide, 'primary'))
  }
  window.openChanges = async () => {
    if (!$('splash').classList.contains('ready')) return toast('Please wait for the app to open.')
    undone = new Map()
    try { now = await api.changes('list') } catch (e) { return toast(err(e)) }
    paint()
    shown = now
    if (!shown.files.length) return toast('No files were changed in this chat.')
    modal('Changes in this chat', '<div id="chView"><aside><div id="chSum"></div><div id="chList" role="listbox" aria-label="Changed files"></div></aside><section><div id="chHead"></div><div id="chBody" tabindex="0"></div></section></div>')
    open = shown.files.some((f) => f.file === open) ? open : shown.files[0].file
    fill()
    void show(open)
    $('chList').onkeydown = (e) => {
      const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (!d) return
      e.preventDefault()
      const all = [...$('chList').children], n = all[all.findIndex((x) => x.dataset.file === open) + d]
      if (n) { n.focus(); void show(n.dataset.file) }
    }
  }
  button.onclick = window.openChanges
})()
