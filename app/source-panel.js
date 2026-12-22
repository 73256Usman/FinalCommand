'use strict'
async function sourcePanel(first = 'search') {
  let view = first,
    state,
    offset = 0,
    loading = false,
    confirm = false,
    activeQuery = ''
  const control = btn('Back', null, toolbox),
    remove = btn('Clear index', null, () => clearIndex()),
    refresh = btn('Refresh', null, () => go('refresh'))
  modal(
    'Project sources',
    '<div id="fcSources"><div class="srcMeta"><b id="srcName">Opening project…</b><small id="srcSummary" role="status"></small></div>' +
      '<div id="srcNav"><button id="srcFiles">Search files</button><button id="srcMeaning">Search by meaning</button><button id="srcMap">Code map</button></div>' +
      '<form id="srcForm"><input id="srcQuery" type="search" aria-label="Search project files" maxlength="180" autocomplete="off"><button type="submit" class="primary" id="srcRun">Search</button></form>' +
      '<div id="srcMatches"></div><div id="srcFoot"><label class="check"><input type="checkbox" id="srcAuto">Use matching sources automatically in Work</label><small id="srcHelp"></small></div></div>',
    [control, remove, refresh],
  )
  const root = $('fcSources'),
    q = $('srcQuery'),
    results = $('srcMatches'),
    auto = $('srcAuto')
  const valid = () => root.isConnected && $('dialog').open
  const hint = (s) => {
    if (valid()) $('srcSummary').textContent = s
  }
  function paint() {
    const first = !state?.enabled
    $('srcFiles').setAttribute('aria-pressed', view === 'search')
    $('srcMeaning').setAttribute('aria-pressed', view === 'meaning')
    $('srcMap').setAttribute('aria-pressed', view === 'map')
    q.placeholder =
      view === 'meaning'
        ? 'Describe the evidence you need'
        : view === 'search'
          ? 'Search a phrase, identifier or file name'
          : 'Filter files, functions and classes'
    $('srcRun').textContent = first ? 'Build index' : view === 'map' ? 'Filter' : 'Search'
    remove.hidden = first
    refresh.hidden = first
    auto.checked = !!state?.auto
    auto.disabled = first || loading
    $('srcHelp').textContent = first
      ? 'Add .harnessignore to exclude project files. Indexed excerpts are stored as plain text on this drive.'
      : view === 'meaning'
        ? 'Compare up to 384 excerpts by meaning. Exact matches appear first. Automatic search uses keywords.'
        : 'Search respects .harnessignore. Work can use up to three matches. Chat uses only excerpts you add.'
    for (const e of [refresh, remove, $('srcRun'), $('srcMeaning'), $('srcMap'), $('srcFiles')])
      e.disabled = loading
    $('srcAuto').parentElement.hidden = first
    $('fcSources').setAttribute('aria-busy', String(loading))
  }
  function card(s) {
    const a = document.createElement('div')
    a.className = 'srcEmpty'
    a.textContent = s
    results.append(a)
  }
  async function request(mode, more) {
    const opts = { mode, query: activeQuery, offset, sid: state?.sid, ...more }
    const r = await api.projectSources(opts)
    if (!valid()) return
    if (state && state.sid !== r.sid) throw Error('Chat changed. Open Project sources again.')
    state = r
    $('srcName').textContent = r.title
    return r
  }
  function reset() {
    confirm = false
    remove.textContent = 'Clear index'
  }
  async function clearIndex() {
    if (!confirm) {
      confirm = true
      remove.textContent = 'Confirm clear'
      hint('The index will be removed. Your files and chats will stay in place.')
      return
    }
    reset()
    q.value = ''
    await go('clear')
  }
  async function go(action = 'search', pg = 0) {
    if (loading || !valid()) return
    reset()
    loading = true
    offset = pg
    paint()
    try {
      if (action === 'status' || action === 'clear') {
        const r = await request(action)
        if (!r) return
        results.replaceChildren()
        if (!r.enabled) {
          hint('Local indexing is off')
          card('Build an index to find files, lines of code and PDF pages in this project.')
          return
        }
      }
      activeQuery = q.value.trim()
      hint('Checking local files…')
      const r = await request(view)
      if (!r) return
      const s = r.stats
      hint(
        [
          s.count + ' indexed',
          s.semantic
            ? s.semantic + (s.semantic === 1 ? ' passage compared on CPU' : ' passages compared on CPU')
            : '',
          s.partialMeaning ? 'Partial comparison · narrow the project' : '',
          s.unavailable ? 'Meaning search unavailable · keyword matches only' : '',
          s.mapped + (s.mapped === 1 ? ' code file' : ' code files'),
          s.pages ? s.pages + (s.pages === 1 ? ' PDF page' : ' PDF pages') + ' without indexed text' : '',
          s.excluded ? s.excluded + ' excluded' : '',
          s.skipped ? s.skipped + ' skipped' : '',
          s.limited ? 'Partial index · size limit' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      )
      results.replaceChildren()
      if (!r.items.length)
        card(
          view !== 'map' && !activeQuery
            ? 'Search by keyword or identifier. Choose a match to add a cited excerpt to your draft.'
            : view === 'map' && !activeQuery
              ? 'No supported code files found.'
              : 'No matches. Try a shorter name or another keyword.',
        )
      for (const item of r.items) {
        const row = document.createElement('article'),
          head = document.createElement('div'),
          label = document.createElement('strong'),
          body = document.createElement('pre')
        label.textContent = item.cite
        body.textContent = item.body
        const attach = btn('Add to chat', null, async () => {
          if (loading) return
          attach.disabled = true
          try {
            await api.projectSources({ mode: 'attach', view, sid: r.sid, query: activeQuery, offset, item })
            if (valid()) hide()
          } catch (e) {
            hint(err(e))
            attach.disabled = false
          }
        })
        head.append(label, attach)
        row.append(head, body)
        results.append(row)
      }
      if (offset || r.more) {
        const nav = document.createElement('div')
        nav.className = 'srcPages'
        if (offset) nav.append(btn('Previous', null, () => go('search', offset - 20)))
        if (r.more) nav.append(btn('Next', null, () => go('search', offset + 20)))
        results.append(nav)
      }
      results.scrollTop = 0
    } catch (e) {
      hint(err(e))
      results.replaceChildren()
    } finally {
      loading = false
      if (valid()) {
        paint()
        q.focus()
      }
    }
  }
  $('srcForm').onsubmit = (e) => {
    e.preventDefault()
    go()
  }
  for (const [id, mode] of [
    ['srcMeaning', 'meaning'],
    ['srcMap', 'map'],
    ['srcFiles', 'search'],
  ])
    $(id).onclick = () => {
      view = mode
      q.value = ''
      if (state?.enabled) go()
      else paint()
    }
  auto.onchange = async () => {
    const on = auto.checked
    loading = true
    paint()
    try {
      await request(on ? 'enable' : 'disable')
      hint(on ? 'Work will use matching sources from this project.' : 'Automatic retrieval is off.')
    } catch (e) {
      hint(err(e))
    } finally {
      loading = false
      if (valid()) paint()
    }
  }
  await go('status')
}
