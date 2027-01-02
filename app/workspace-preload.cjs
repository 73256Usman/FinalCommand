const { ipcRenderer } = require('electron')
ipcRenderer.on('project', () => {
  const plus = document.querySelector('button[aria-label="Add project"],button[aria-label="Add workspace"]')
  if (plus?.offsetWidth) plus.click()
  else {
    document.querySelector('button[aria-label="Open sidebar"]')?.click()
    setTimeout(
      () =>
        document
          .querySelector('button[aria-label="Add project"],button[aria-label="Add workspace"]')
          ?.click(),
      400,
    )
  }
})
window.addEventListener('DOMContentLoaded', () => {
  let waited = false, timer
  const ready = () => {
    if (
      !document.querySelector(
        '[data-fc-session]:not([data-fc-session=""]) [class*=add], [role=dialog], .VOzbGW_navCell',
      )
    )
      return
    // The page stands before its chats and the project are in. Shown then, every part would change once more in front of the person.
    if (!waited && !document.querySelector('.uV2eYG_input[contenteditable=true], [role=dialog]:not([data-shortcut-modal=sidebar])')) {
      timer ??= setTimeout(() => { waited = true; ready() }, 1200)
      return
    }
    clearTimeout(timer)
    observer.disconnect()
    ipcRenderer.send('workspace-ready')
    // When the page breaks as a whole, nothing of it is left. The app then offers to open it again.
    let empty = 0
    setInterval(() => {
      empty = document.getElementById('root')?.childElementCount ? 0 : empty + 1
      if (empty === 3) ipcRenderer.send('fc-blank')
    }, 1000)
  }
  const observer = new MutationObserver(ready)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-fc-session', 'contenteditable'],
  })
  ready()
})
// Embedded workspace controls. Runs only in the isolated preload world.
// The chat surface never receives the desktop API, credentials, or a generic IPC method.
let current = null,
  pop = null,
  anchor = null,
  placement = null,
  scheduled = false,
  toastTimer
const $ = (s) => document.querySelector(s)
const names = ['Ping', 'Triage', 'Analysis', 'Forensics']
const hints = [
  'A quick answer to a simple question.',
  'A short look at what matters.',
  'A closer look, with reasons.',
  'The most thorough answer. Takes longer.',
]
let models = [['auto', 'Auto', 'The best fit for this PC', 'gauge']]
const modelText = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const icons = {
  flag: 'M6 21V4M6 4c4-2 7 2 12 0v9c-5 2-8-2-12 0',
  branch: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 1 0 0-6M18 3a3 3 0 1 0 0 6 3 3 0 1 0 0-6m0 6q0 7-9 8',
  chat: 'M3.5 5.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-10l-5 3z',
  work: 'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4',
  chart: 'M4 20h16M6 20v-6m4 6V8m4 12v-9m4 9V4',
  power: 'M12 3v9M7 6.5a8 8 0 1 0 10 0',
  gauge: 'M3 18a10 10 0 1 1 18 0M12 14l5-6M3 18h18',
  look: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18M12 8h7M12 12h9M12 16h7',
  shield: 'M12 2 3.5 6v6Q4 19 12 22q8-3 8.5-10V6zM8 12l3 3 5-6',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  focus: 'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6m-7-9h8m-4-4v8',
  down: 'M6 9l6 6 6-6',
  check: 'M5 12l4 4 10-10',
  storage: 'M3 12l3-8h12l3 8v7H3zM3 12h18m-14 3.5h.3m3 0h.3',
  plug: 'M7 8H17v5a5 5 0 0 1-10 0zM9 8V3m6 5V3m-3 15v4',
  memory: 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 17h14M9 7h6M9 11h4',
  bell: 'M5 11V8a7 7 0 0 1 14 0v3l2 5H3zM9 20a3 3 0 0 0 6 0',
  code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.5v5M9.5 13h5',
  gear: 'M4 7h9m5 0h2M4 17h2m5 0h9M15.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8.500 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  phone: 'M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3',
  link: 'M9 14l6-6m-4 0L7 12a4 4 0 0 0 6 6l3-3m-3 1 4-4a4 4 0 1 0-6-6l-3 3',
}
const svg = (key, size = 16) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
  size +
  '" height="' +
  size +
  '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="' +
  icons[key] +
  '"/></svg>'
function button(css, html, label, fn) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = css
  b.innerHTML = html
  b.setAttribute('aria-label', label)
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    if (e.isTrusted) fn(b)
  })
  return b
}
function note(text, action) {
  let n = $('#fc-notice')
  if (!n) {
    n = document.createElement('div')
    n.id = 'fc-notice'
    n.role = 'status'
    document.body.append(n)
  }
  // Over the chat, not over the middle of the window.
  const box = document.querySelector('[data-composer-input=true]')?.getBoundingClientRect()
  n.style.left = box?.width ? Math.round(box.x + box.width / 2) + 'px' : ''
  n.textContent = text
  n.classList.toggle('acts', action === 'undo')
  if (action === 'undo') {
    const b = document.createElement('button')
    b.textContent = 'Undo'
    b.onclick = () => ipcRenderer.send('fc-unlearn')
    n.append(b)
  }
  // A message that follows another one takes its place. Only a new one glides in.
  if (n.hidden || !n.classList.contains('arrive')) {
    n.hidden = false
    n.classList.remove('arrive', 'leave')
    void n.offsetWidth
    n.classList.add('arrive')
  }
  clearTimeout(toastTimer)
  // Long enough to read it, then it fades away.
  toastTimer = setTimeout(() => {
    n.classList.replace('arrive', 'leave')
    toastTimer = setTimeout(() => (n.hidden = true), 260)
  }, action ? 9000 : Math.min(9000, 2600 + text.length * 35))
}
ipcRenderer.on('fc-say', (_, text) => note(String(text)))
// A model that is being installed, just above the message box. The line glides on while the text changes.
let installing = null
function installLine() {
  const on = installing && !/^(?:done|failed|stopped)$/.test(installing.phase)
  let n = $('#fc-install')
  if (!on) {
    if (n && !n.classList.contains('leave')) {
      n.classList.add('leave')
      setTimeout(() => n.remove(), 260)
    }
    return
  }
  if (!n) {
    n = document.createElement('div')
    n.id = 'fc-install'
    n.role = 'status'
    n.innerHTML = '<b></b><span></span><i><i></i></i>'
    n.append(button('fc-stop', 'Stop', 'Stop the installation', () => ipcRenderer.send('fc-stop-install')))
    document.body.append(n)
  }
  const part = installing.phase === 'download' && installing.total ? Math.min(1, installing.done / installing.total) : 1
  n.children[0].textContent = installing.name
  n.children[1].textContent = installing.phase === 'download' ? (installing.waiting ? 'Waiting for the connection' : Math.floor(part * 100) + '%') : { check: 'Checking', wait: 'Ready, waits for this answer', load: 'Loading', test: 'Testing' }[installing.phase] || ''
  n.title = installing.text
  n.classList.toggle('busy', installing.phase !== 'download')
  n.style.setProperty('--done', Math.max(0.012, part))
  installPlace()
}
function installPlace() {
  const n = $('#fc-install'), card = n && $('.uV2eYG_card')?.getBoundingClientRect()
  if (!card?.width) return
  // A new chat has its greeting above the box, so the line goes below it there.
  const below = !!$('.pXSMma_titleGroup')
  n.style.left = Math.round(card.x + card.width / 2) + 'px'
  n.style.top = Math.round(below ? card.bottom + 14 : card.y - 52) + 'px'
}
ipcRenderer.on('fc-install', (_, s) => {
  installing = s
  installLine()
})
window.addEventListener('resize', installPlace)
// The voice: what it does right now stands above the message box, with the words it has heard so far.
let voice = null
function voiceLine() {
  const text = { listening: 'Listening', writing: 'Listening', thinking: 'Thinking', speaking: voice?.name + ' is talking' }[voice?.phase]
  let n = $('#fc-voice')
  if (!text) {
    if (n && !n.classList.contains('leave')) {
      n.classList.add('leave')
      setTimeout(() => n.remove(), 260)
    }
    return
  }
  if (n?.classList.contains('leave')) n = n.remove()
  if (!n) {
    n = document.createElement('div')
    n.id = 'fc-voice'
    n.role = 'status'
    n.innerHTML = svg('mic', 15) + '<b></b><span></span>'
    n.append(button('fc-stop', 'Stop', 'Stop', () => ipcRenderer.send('fc-voice', 'stop')))
    document.body.append(n)
  }
  const [, label, words] = n.children, was = n.isConnected && label.textContent ? n.offsetWidth : 0
  n.dataset.phase = voice.phase
  const other = was && label.textContent !== text
  label.textContent = text
  words.textContent = voice.words || ''
  voicePlace()
  if (!was || calm()) return
  // It grows with the words and does not jump from one width to the next.
  voiceGrows?.cancel()
  const to = n.offsetWidth
  n.classList.toggle('grows', to !== was)
  if (to !== was) {
    voiceGrows = n.animate({ width: [was + 'px', to + 'px'] }, { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
    voiceGrows.onfinish = () => n.classList.remove('grows')
  }
  if (other) label.animate({ opacity: [0, 1] }, 240)
}
let voiceGrows
function voicePlace() {
  const n = $('#fc-voice'), card = n && $('.uV2eYG_card')?.getBoundingClientRect()
  if (!card?.width) return
  const below = !!$('.pXSMma_titleGroup'), next = $('#fc-install') ? 46 : 0
  n.style.maxWidth = Math.round(card.width) + 'px'
  n.style.left = Math.round(card.x + card.width / 2) + 'px'
  n.style.top = Math.round(below ? card.bottom + 14 + next : card.y - 52 - next) + 'px'
}
window.addEventListener('resize', voicePlace)
// The bright edge of the message box in whole dots of this screen, and the box itself on whole dots. In between, one side
// would be drawn thicker than the other.
const edgeLine = () => {
  const dots = window.devicePixelRatio || 1, on = (px) => Math.round(px * dots) / dots
  const set = (e, k, v) => e.style.getPropertyValue(k) !== v && e.style.setProperty(k, v)
  set(document.documentElement, '--fc-line', Math.max(1, Math.round(1.25 * dots)) / dots + 'px')
  for (const card of document.querySelectorAll('.uV2eYG_card')) {
    if (card.closest('.uV2eYG_root')?.getAnimations().length) continue // Still sliding in. The end of it calls again.
    const r = card.getBoundingClientRect(), was = (k) => parseFloat(card.style.getPropertyValue(k)) || 0, x = r.x - was('--fc-x'), y = r.y - was('--fc-y')
    if (!r.width) continue
    set(card, '--fc-x', (on(x) - x).toFixed(3) + 'px')
    set(card, '--fc-y', (on(y) - y).toFixed(3) + 'px')
    // The light is as wide as the room beside the box. Cut off by the window it would end in a straight line.
    const seat = card.closest('.wSkVaW_composerSeat')?.getBoundingClientRect()
    if (seat) set(card, '--fc-wide', Math.max(4, Math.min(32, Math.floor(Math.min(r.x - seat.x, seat.right - r.right)))) + 'px')
  }
}
window.addEventListener('animationend', (e) => {
  if (e.animationName === 'fcFromBelow') edgeLine()
})
// The box is one and the same everywhere. The first message and an old chat send it from the middle of the page to the
// lower end, and a new chat brings it back up. It glides there from where it was seen last. Each chat has a box of its
// own, and one without a light is new.
let boxY = null
const boxSeen = () => {
  const r = $('.uV2eYG_card')?.getBoundingClientRect()
  if (r?.width) boxY = r.y
}
for (const kind of ['keydown', 'pointerdown', 'resize']) window.addEventListener(kind, boxSeen, true)
const boxGlides = () => {
  const card = $('.uV2eYG_card'), holder = card?.closest('.uV2eYG_root'), from = boxY
  boxY = null
  if (!holder || from === null || calm()) return
  for (const a of holder.getAnimations()) a.cancel() // It comes from its old place and not out of nothing.
  const way = Math.round(from - card.getBoundingClientRect().y)
  // A soft start: the page is being built just then, and a frame may be missing.
  if (Math.abs(way) >= 8) holder.animate({ translate: [`0 ${way}px`, '0 0'] }, { duration: 588, easing: 'cubic-bezier(0.5, 0, 0.1, 1)' }).onfinish = enqueue
}
const boxMoved = (changes) => {
  if (changes.some((c) => c.oldValue === 'hero' && c.target.matches('.wSkVaW_root:not([data-phase=hero])'))) boxGlides()
}
window.addEventListener('resize', edgeLine)
const seats = new ResizeObserver(edgeLine) // The list at the side takes room from the chat, and the window stays as it is.
ipcRenderer.on('fc-voice', (_, v) => {
  const drawn = voice?.on !== v.on || voice?.phase !== v.phase
  voice = v
  if (drawn) enqueue()
  voiceLine()
})
// A spoken request goes the same way as a typed one: into the message box, and then off with the same button.
// The person goes on talking, so what the chat has just begun to answer is not the whole request yet. The usual Stop button ends it.
async function halt() {
  const b = $('button[aria-label="Stop generating"]')
  if (!b?.offsetWidth) return
  b.click()
  for (let i = 0; i < 80 && $('button[aria-label="Stop generating"]')?.offsetWidth; i++) await pause(25)
}
ipcRenderer.on('fc-voice-halt', (_, sid) => $('[data-fc-session]')?.dataset.fcSession === sid && void halt())
ipcRenderer.on('fc-voice-put', async (_, id, text, work, over) => {
  const done = (r) => ipcRenderer.send('fc-voice-put', id, { sid: $('[data-fc-session]')?.dataset.fcSession || '', ...r })
  if (over) await halt()
  // Only Work can open something on the PC, so the request goes there by itself.
  if (work && current?.area === 'chat' && !$('[data-composer-input=true]')?.innerText.trim()) {
    const from = visibleSid, moves = isBlank(from)
    await goArea('work')
    for (let i = 0; i < 80 && (current.area !== 'work' || !visibleSid || (!moves && visibleSid === from)); i++) await pause(50)
    await pause(200)
  }
  const editor = $('[data-composer-input=true][contenteditable=true]')
  if (!editor?.offsetWidth) return done({ problem: $('.mna1RW_actions')?.offsetWidth ? 'This chat waits for your okay first. Then say it again.' : 'Open a chat first, then say it again.' })
  const draft = editor.innerText.trim(), dt = new DataTransfer()
  editor.focus()
  const end = document.createRange()
  end.selectNodeContents(editor)
  end.collapse(false)
  getSelection().removeAllRanges()
  getSelection().addRange(end)
  dt.setData('text/plain', (draft && !/\s$/.test(editor.innerText) ? ' ' : '') + text)
  editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  const flat = (t) => t.replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 40 && !flat(editor.innerText).includes(flat(text)); i++) await pause(25)
  if (!flat(editor.innerText).includes(flat(text))) return done({ problem: 'Your words could not be written into the message box. Please try again.' })
  // What the person had begun to type is theirs to finish.
  if (draft) return done({ problem: 'Added to your draft. Send it when you are ready.' })
  for (let i = 0; i < 80; i++) {
    // While the chat works on something, the same button puts the message behind it.
    const b = editor.closest('.uV2eYG_card')?.querySelector('button[aria-label="Send message"], button[aria-label="Queue message"]')
    if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') {
      const queued = b.getAttribute('aria-label') === 'Queue message'
      b.click()
      for (let j = 0; j < 40 && editor.isConnected && editor.innerText.trim(); j++) await pause(25)
      return done(editor.isConnected && editor.innerText.trim() ? { problem: 'Your words are in the message box. Send them when you are ready.' } : { queued })
    }
    await pause(50)
  }
  done({ problem: 'Your words are in the message box. Send them when you are ready.' })
})
// The page takes a closed menu or window away at once. It is put back for the moment in which it fades, as a picture that nobody can touch.
const LEAVES = '.fc-pop, .VOzbGW_overlay, ._7dXmda_root, ._3e4SsG_menu', scrolled = new WeakMap()
window.addEventListener('scroll', (e) => e.target.nodeType === 1 && scrolled.set(e.target, e.target.scrollTop), true)
// The settings go over into the main window or come from there, at the same place. Nothing fades in between.
const swapping = () => {
  document.documentElement.classList.add('fc-swapping')
  setTimeout(() => document.documentElement.classList.remove('fc-swapping'), 600)
}
const leaving = (changes) => {
  if (calm() || document.documentElement.classList.contains('fc-swapping')) return
  for (const { target, removedNodes, nextSibling } of changes)
    for (const n of removedNodes) {
      if (n.nodeType !== 1 || n.isConnected || !n.matches(LEAVES) || n.classList.contains('fc-gone')) continue
      n.classList.add('fc-gone')
      n.inert = true
      n.ariaHidden = 'true'
      // Whoever looks for an open window must not find this one.
      for (const e of [n, ...n.querySelectorAll('[role]')]) e.removeAttribute('role')
      // The settings go together with the element that held them.
      const place = target.isConnected ? target : document.body
      place.insertBefore(n, nextSibling?.parentNode === place ? nextSibling : null)
      for (const e of n.querySelectorAll('*')) if (scrolled.has(e)) e.scrollTop = scrolled.get(e)
      n.addEventListener('animationend', () => n.remove())
      setTimeout(() => n.remove(), 400)
    }
}
function closePop() {
  if (pop) {
    const p = pop
    pop = null
    p.remove()
    anchor?.setAttribute('aria-expanded', 'false')
    anchor = null
  }
}
function position() {
  if (!pop || !anchor) return
  if (!anchor.isConnected || !anchor.offsetWidth) {
    closePop()
    return
  }
  const r = anchor.getBoundingClientRect(),
    x = r.right - pop.offsetWidth
  pop.style.left = Math.max(10, Math.min(x, innerWidth - pop.offsetWidth - 10)) + 'px'
  pop.style.top =
    Math.max(
      8,
      Math.min(
        innerHeight - pop.offsetHeight - 8,
        r.top > pop.offsetHeight + 12 ? r.top - pop.offsetHeight - 8 : r.bottom + 8,
      ),
    ) + 'px'
}
function panel(btn, title) {
  if (anchor === btn) {
    closePop()
    return
  }
  closePop()
  anchor = btn
  btn.setAttribute('aria-expanded', 'true')
  pop = document.createElement('div')
  pop.className = 'fc-pop'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', title)
  pop.innerHTML = '<strong>' + title + '</strong>'
  document.body.append(pop)
  return pop
}
async function set(row, k, v) {
  const sid = row.dataset.fcSession
  if (!sid) return note('Please wait until the project is open.')
  if (row.querySelector('[aria-label="Stop generating"]') || current?.busy)
    return note('Please stop the current reply first.')
  try {
    await ipcRenderer.invoke('fc-choose', sid, k, v)
  } catch (e) {
    note(e.message.split('Error: ').pop().slice(0, 200))
  }
}
function chooseModel(row, btn) {
  const p = panel(btn, 'Local model')
  if (!p) return
  models.forEach(([key, label, hint, symbol]) => {
    const active = key === current.quant,
      why = !active && current.cannot?.[key]
    const b = button(
      'fc-option',
      svg(symbol, 18) +
        '<span>' +
        modelText(label) +
        '<small>' +
        modelText(why || hint) +
        '</small></span>' +
        (active ? svg('check') : ''),
      label,
      () => {
        closePop()
        set(row, 'quant', key)
      },
    )
    b.dataset.quant = key
    b.setAttribute('aria-pressed', String(active))
    if (why) {
      b.disabled = true
      b.setAttribute('aria-label', label + '. ' + why)
    }
    p.append(b)
  })
  position()
  p.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true })
}
function reasoning(row, btn) {
  const p = panel(btn, 'Reasoning')
  if (!p) return
  const card = document.createElement('div')
  card.className = 'fc-level'
  card.innerHTML =
    '<input aria-label="Reasoning level" type="range" min="0" max="3" step="1"><div></div><small></small>'
  p.append(card)
  const range = card.querySelector('input'),
    ticks = card.querySelector('div')
  function paint(v) {
    range.value = v
    range.style.setProperty('--value', (v * 100) / 3 + '%')
    range.setAttribute('aria-valuetext', names[v])
    card.querySelector('small').textContent = hints[v]
    ;[...ticks.children].forEach((x, i) => x.setAttribute('aria-pressed', String(i === +v)))
  }
  names.forEach((n, i) =>
    ticks.append(
      button('fc-tick', n, n, () => {
        paint(i)
        set(row, 'level', i)
      }),
    ),
  )
  range.oninput = () => paint(range.value)
  range.onchange = (e) => {
    if (e.isTrusted) set(row, 'level', +range.value)
  }
  paint(current.level)
  position()
  range.focus({ preventScroll: true })
}
function draw(row) {
  const left = row.querySelector('.fc-switch'),
    right = row.querySelector('.fc-config')
  if (!left || !right) return
  const sid = row.dataset.fcSession,
    work = current.work.includes(sid)
  if (row.dataset.fcKey !== sid) {
    if (anchor && row.contains(anchor)) closePop()
    row.dataset.fcKey = sid
  }
  // A chat that needs files, tools or commands moves to Work with everything said so far.
  if (!left.childElementCount) {
    const b = button('fc-chip fc-move', svg('work', 15) + '<span>Continue in Work</span>', 'Continue in Work', () => set(row, 'mode', 'work'))
    b.title = 'Continue this chat with files and tools'
    left.append(b)
  }
  left.hidden = work || !sid || isBlank(sid)
  if (!right.childElementCount) {
    const a = button('fc-chip fc-model', '', 'Local model', (b) => chooseModel(row, b)),
      b = button('fc-chip fc-reason', '', 'Reasoning', (b) => reasoning(row, b))
    for (const n of [a, b]) {
      n.setAttribute('aria-haspopup', 'dialog')
      n.setAttribute('aria-expanded', 'false')
    }
    const pin = button(
      'fc-chip fc-memory',
      '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="6.5"/><circle class="fc-full" cx="9" cy="9" r="6.5" pathLength="100"/></svg>',
      'Memory and context',
      (b) => fullness(row, b),
    )
    pin.setAttribute('aria-haspopup', 'dialog')
    pin.setAttribute('aria-expanded', 'false')
    pin.title = 'Memory and context'
    right.append(a, b, pin)
  }
  const tag = work ? 'work' : 'chat'
  if (row.dataset.fcMode !== tag) {
    row.dataset.fcMode = tag
  }
  const [model, effort, memory] = right.children
  if (memory && current.ctx) {
    const part = usedPart()
    if (memory.dataset.part !== String(part)) {
      memory.dataset.part = String(part)
      memory.style.setProperty('--part', part)
      memory.dataset.high = String(part >= 75)
    }
    const hint = part + '% of this chat\'s memory is in use'
    if (memory.title !== hint) {
      memory.title = hint
      memory.setAttribute('aria-label', hint)
    }
  }
  const q = current.actual || current.quant,
    active = models.find((m) => m[0] === q) || models[0]
  const label = (current.quant === 'auto' && q !== 'auto' ? 'Auto · ' : '') + active[1]
  if (model.dataset.label !== label) {
    model.title = 'Local model · ' + label
    model.dataset.label = label
    model.setAttribute('aria-label', model.title)
    model.innerHTML = svg(active[3]) + '<span>' + modelText(label) + '</span>' + svg('down', 12)
    model.classList.remove('fc-changed')
    void model.offsetWidth
    model.classList.add('fc-changed')
  }
  const level = current.chatOnly ? 'Off' : names[current.level]
  if (effort.dataset.label !== level) {
    effort.title = 'Reasoning · ' + level
    effort.dataset.label = level
    effort.dataset.maximum = String(+current.level === names.length - 1)
    effort.setAttribute('aria-label', effort.title)
    effort.innerHTML = svg('focus') + '<span>' + level + '</span>' + svg('down', 12)
  }
  let mic = right.querySelector('.fc-mic')
  if (!mic) {
    mic = button('fc-chip fc-mic', svg('mic', 17), 'Talk', () => ipcRenderer.send('fc-voice', 'talk'))
    right.append(mic)
  }
  // While the voice is off, the same button opens its page.
  const hint = !voice?.on ? 'Talk instead of typing' : voice.phase === 'listening' ? 'Done talking' : 'Talk to ' + voice.name
  mic.setAttribute('aria-pressed', String(!!voice?.on && voice.phase === 'listening'))
  if (mic.title !== hint) {
    mic.title = hint
    mic.setAttribute('aria-label', hint)
  }
  for (const b of [...left.children, ...right.children].filter((b) => b !== mic))
    b.disabled = !sid || current.busy || row.dataset.fcLocked === 'yes'
  if (current.chatOnly || !current.catalog?.length) {
    effort.disabled = true
    effort.title = current.chatOnly ? 'This model can only chat.' : 'Add a model first.'
  }
  if (current.busy && anchor && row.contains(anchor)) closePop()
}
// How full the memory is, and how much was read and written. The page keeps these numbers in a hidden line.
const usedPart = () => Math.min(100, parseInt($('[data-composer-dock] .JObwrW_trigger')?.textContent, 10) || 0)
const short = (n) => (n >= 1000 ? Math.round(n / 1000) + 'K' : String(Math.round(n)))
function fullness(row, btn) {
  const p = panel(btn, 'Memory of this chat')
  if (!p) return
  const part = usedPart(),
    all = Number(current.ctx) || 0,
    card = document.createElement('div')
  card.className = 'fc-full-card'
  card.innerHTML = '<div class="fc-bar"><i></i></div><p></p><ul></ul>'
  card.querySelector('i').style.setProperty('--part', part / 100)
  card.querySelector('p').textContent =
    part + '% in use, about ' + short((all * part) / 100) + ' of ' + short(all) + ' tokens' + (current.loaded ? '' : ' (estimated)') + '. When it gets full, the oldest parts are summed up to make room.'
  for (const stat of document.querySelectorAll('[data-composer-dock] [data-composer-stat]')) {
    const line = document.createElement('li')
    line.textContent = stat.textContent.replace(/\btok\b/g, 'tokens')
    card.querySelector('ul').append(line)
  }
  p.append(
    card,
    button('fc-option', svg('memory', 18) + '<span>Open memory and context<small>See what is remembered</small></span>', 'Open memory and context', () => {
      closePop()
      ipcRenderer.send('fc-panel', 'memory', row.dataset.fcSession)
    }),
  )
  position()
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
async function page(dest) {
  closePop()
  // These open in the main window, at the same place and with the same list. The settings of the page close unseen below.
  // Only Personalize shows the chat clearly behind it, so there they close at once.
  if (dest === 'look') {
    swapping()
    $('.VOzbGW_close')?.click()
  }
  else if (['device', 'voice', 'phone', 'memory', 'notifications', 'stats', 'storage'].includes(dest)) setTimeout(() => $('.VOzbGW_close')?.click(), 300)
  if (dest === 'memory') {
    ipcRenderer.send('fc-panel', 'memory', $('[data-fc-session]')?.dataset.fcSession)
    return
  }
  if (dest === 'look' || dest === 'device' || dest === 'voice' || dest === 'phone' || dest === 'storage' || dest === 'stats' || dest === 'notifications') {
    ipcRenderer.send('fc-panel', dest)
    return
  }
  $('.VOzbGW_close')?.click()
  await pause(180)
  let plugins = $('.hHd-Xa_panelRow[aria-label="Plugins"]')
  if (!plugins?.offsetWidth) {
    $('[aria-label="Open sidebar"]')?.click()
    await pause(360)
    plugins = $('.hHd-Xa_panelRow[aria-label="Plugins"]')
  }
  const tab = () => [...document.querySelectorAll('button.yWcH_q_pill')].find((x) => x.innerText === dest)
  if (!tab()) plugins?.click()
  for (let i = 0; i < 30 && !tab(); i++) await pause(120)
  if (tab()) tab().click()
  else note('Open Plugins in the sidebar.')
}
function settings() {
  const first = $('button.VOzbGW_navCell')
  if (!first || $('.fc-nav')) return
  const area = first.parentElement
  // This build's desktop controls and labels are available in English.
  const language = [...document.querySelectorAll('.hVGvvW_row')].find((e) =>
    e.innerText.startsWith('Language'),
  )
  if (language) language.hidden = true
  for (const [id, name, ico] of [
    ['look', 'Personalize', 'look'],
    ['device', 'Model and device', 'gauge'],
    ['voice', 'Voice', 'mic'],
    ['phone', 'Phone', 'phone'],
    ['Installed', 'Plugins', 'plug'],
    ['Connectors', 'Connectors', 'link'],
    ['memory', 'Memory', 'memory'],
    ['notifications', 'Notifications', 'bell'],
    ['stats', 'Stats', 'chart'],
    ['storage', 'Storage and backup', 'storage'],
  ]) {
    const b = button('fc-nav', svg(ico) + '<span>' + name + '</span>', name, () => page(id))
    area.append(b)
  }
}
// The welcome line changes with the time of day and stays the same for one chat.
const welcomes = {
  any: ['What are you investigating?', 'Where do we start?', 'What needs an answer?', 'Ready when you are.', 'Give me the hard one.', 'What are we building?', 'What should be true by tonight?', 'Name the problem.'],
  early: ['Morning. What is first?', 'Good morning. Where do we start?'],
  day: ['What needs to get done today?', 'What is next?'],
  evening: ['Good evening. What are we solving?', 'One more thing before the day ends?'],
  late: ['Late shift. What is left?', 'Quiet hours. Give me the hard one.'],
}
const lines = new Map()
let lastLine = ''
let lineShown = { text: '', at: 0 }
function welcomeLine(sid, hour = new Date().getHours()) {
  if (lines.has(sid)) return lines.get(sid)
  // A new chat gets its name a moment after it is shown. Its line stays.
  if (sid !== 'new' && lines.has('new')) {
    lines.set(sid, lines.get('new'))
    lines.delete('new')
    return lines.get(sid)
  }
  const part = hour < 5 ? 'late' : hour < 11 ? 'early' : hour < 18 ? 'day' : hour < 22 ? 'evening' : 'late'
  const pool = [...welcomes.any, ...welcomes[part], ...welcomes[part]].filter((x) => x !== lastLine)
  lastLine = pool[Math.floor(Math.random() * pool.length)]
  lines.set(sid, lastLine)
  return lastLine
}
function welcome() {
  for (const title of document.querySelectorAll('.pXSMma_titleGroup > :first-child')) {
    const sid = $('[data-fc-session]')?.dataset.fcSession || 'new'
    if (title.dataset.fcLine === sid || (!title.dataset.fcLine && title.textContent !== 'What are you investigating?')) continue
    title.dataset.fcLine = sid
    const line = welcomeLine(sid)
    if (title.getAttribute('aria-label') === line) continue
    const again = lineShown.text === line && Date.now() - lineShown.at < 4000
    if (!again) lineShown = { text: line, at: Date.now() }
    title.setAttribute('aria-label', line)
    title.replaceChildren(...line.split(' ').flatMap((word, i) => {
      const s = document.createElement('span')
      s.className = 'fc-word'
      // The page may build its title twice while it loads. The words go on where they were.
      s.style.animationDelay = 80 + i * 45 - (again ? Date.now() - lineShown.at : 0) + 'ms'
      s.textContent = word
      return [s, ' ']
    }))
  }
}
// Files named in an answer can be opened with a click. The text itself stays untouched: it is only marked.
const kinds =
  'pdf|docx?|xlsx?|xlsm|pptx?|csv|tsv|json|jsonl|md|txt|log|html?|css|jsx?|tsx?|cjs|mjs|py|ps1|bat|sh|sql|ya?ml|toml|xml|ini|rtf|odt|ods|epub|eml|msg|ics|png|jpe?g|gif|webp|svg|bmp|zip|c|h|cpp|cs|java|go|rs|rb|php|ipynb|tex'
const wholeName = new RegExp('^[^<>|?*"\\n]{1,300}\\.(?:' + kinds + ')$', 'i')
const inText = new RegExp('(?:[A-Za-z]:[\\\\/])?[^\\s<>|?*"\'`(),;:]+\\.(?:' + kinds + ')(?![\\w/\\\\-]|\\.\\w)', 'gi')
const linked = globalThis.Highlight && CSS.highlights ? new Highlight() : null
if (linked) CSS.highlights.set('fc-file', linked)
let places = []
const read = new WeakMap()
function chatFolder(sid) {
  document.dispatchEvent(new CustomEvent('fc-file', { detail: JSON.stringify({ sid }) }))
  return document.documentElement.dataset.fcFolder || ''
}
// The app checks a finished job and the model then gives its answer once more. The last one stays, the same words above it go.
const repeated = (before, after) => {
  const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,_-]*/gu)?.map((w) => w.replace(/[.,_-]+$/, '')) || []
  const a = words(before), b = new Set(words(after))
  if (!a.length || a.length > 400) return false
  // A number or a file that the last answer leaves out is news, so it stays readable.
  if (a.some((w) => /\d/.test(w) && !b.has(w))) return false
  return a.filter((w) => b.has(w)).length >= a.length * 0.8
}
const compared = new WeakMap()
function onceOnly() {
  if (document.querySelector('[data-chat-running]')) return
  // Every answer is compared with all that stay below it, since one with news may stand between two alike.
  let kept = []
  for (const row of [...document.querySelectorAll('[data-chat-flow-kind]')].reverse()) {
    if (/^(?:user|steering)$/.test(row.dataset.chatFlowKind)) kept = []
    const body = row.querySelector('.hWmORq_root:not([data-streaming]) .hWmORq_body')
    if (!body || row.closest('[data-chat-group-part=process]')) continue
    const text = body.textContent
    if (kept.length && !body.querySelector('pre,table')) {
      const key = [text, ...kept].map((t) => t.length).join('|')
      if (compared.get(row) !== key) {
        compared.set(row, key)
        row.toggleAttribute('data-fc-said', kept.some((after) => repeated(text, after)))
      }
      if (row.hasAttribute('data-fc-said')) continue
    }
    kept.push(text)
  }
}
async function fileLinks() {
  if (!linked) return
  const sid = $('[data-fc-session]')?.dataset.fcSession
  if (!sid) return
  const fresh = [...document.querySelectorAll('.hWmORq_root:not([data-streaming]) .hWmORq_body')].filter(
    (e) => read.get(e) !== e.textContent.length,
  )
  if (!fresh.length) return
  const spots = []
  for (const body of fresh) {
    read.set(body, body.textContent.length)
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n && spots.length < 400; n = walk.nextNode()) {
      const text = n.data,
        parent = n.parentElement
      if (text.length < 4 || parent.closest('a,button,pre,.hWmORq_reasoning')) continue
      if (parent.matches('code,strong,td') && parent.childNodes.length === 1 && wholeName.test(text.trim())) {
        const from = text.indexOf(text.trim())
        spots.push({ body, n, from, to: from + text.trim().length, name: text.trim() })
        continue
      }
      for (const m of text.matchAll(inText)) if (!/^\w+:\/\/|^www\./i.test(m[0])) spots.push({ body, n, from: m.index, to: m.index + m[0].length, name: m[0] })
    }
  }
  const files = spots.length ? await ipcRenderer.invoke('fc-files', chatFolder(sid), [...new Set(spots.map((s) => s.name))], sid).catch(() => ({})) : {}
  const keep = []
  for (const p of places)
    if (p.range.startContainer.isConnected && !fresh.includes(p.body)) keep.push(p)
    else linked.delete(p.range)
  for (const s of spots) {
    if (!files[s.name] || !s.n.isConnected || s.n.length < s.to) continue
    const range = document.createRange()
    range.setStart(s.n, s.from)
    range.setEnd(s.n, s.to)
    linked.add(range)
    keep.push({ body: s.body, range, sid, path: files[s.name] })
  }
  places = keep
}
function fileAt(e) {
  if (!places.length || !e.target.closest?.('.hWmORq_body')) return
  return places.find(
    (p) =>
      p.range.startContainer.isConnected &&
      e.target.contains(p.range.startContainer) &&
      [...p.range.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 2 && e.clientY <= r.bottom + 2),
  )
}
let pointed = null
function pointAt(e) {
  const p = fileAt(e) || null
  if (p === pointed) return
  pointed?.body.removeAttribute('data-fc-point')
  CSS.highlights.delete('fc-file-on')
  if (pointed) pointed.body.title = ''
  pointed = p
  if (!p) return
  p.body.dataset.fcPoint = 'yes'
  p.body.title = 'Open ' + p.path
  CSS.highlights.set('fc-file-on', new Highlight(p.range))
}
let visibleSid = null
let lastTheme = '', photo
function refresh() {
  scheduled = false
  const theme = document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
  if (current && lastTheme !== theme) {
    lastTheme = theme
    ipcRenderer.send('fc-theme', theme)
  }
  if (current) for (const row of document.querySelectorAll('[data-fc-session]')) draw(row)
  for (const dock of document.querySelectorAll('[data-composer-dock]')) {
    const sid =
      dock.closest('[data-fc-session]')?.dataset.fcSession || $('[data-fc-session]')?.dataset.fcSession
    if (dock.dataset.fcSid !== sid) {
      dock.dataset.fcSid = sid || ''
      delete dock.dataset.details
    }
  }
  const shownSid = $('[data-fc-session]')?.dataset.fcSession || ''
  if (shownSid !== visibleSid) {
    visibleSid = shownSid
    const blank = isBlank(visibleSid)
    if (visibleSid && !blank && current) lastIn[current.work.includes(visibleSid) ? 'work' : 'chat'] = visibleSid
    ipcRenderer.send('fc-visible', visibleSid, blank)
  }
  // A photo in the message box. The part of the model that looks at it is loaded now, so the first answer does not wait for it.
  if (photo !== (photo = !!$('.uV2eYG_card img[src^="blob:"]'))) ipcRenderer.send('fc-photo', photo)
  // Sections of the side panel can be moved when there are two or more. A style rule that counts them is slow: it made
  // the whole page work out its look again with every new word of an answer.
  const lists = new Map()
  for (const part of document.querySelectorAll('._4AvF3W_section')) {
    const more = part.offsetHeight && part.querySelector(':scope > ._4AvF3W_head > ._4AvF3W_grip') ? 1 : 0
    lists.set(part.parentElement, (lists.get(part.parentElement) || 0) + more)
  }
  for (const [list, n] of lists) if (list.hasAttribute('data-fc-many') !== n > 1) list.toggleAttribute('data-fc-many', n > 1)
  // The light lies behind the message box, so it needs places of its own. workspace.css draws it.
  const boxes = document.querySelectorAll('.uV2eYG_card:not(:has(> .fc-halo))')
  for (const card of boxes) {
    for (const name of ['fc-halo', 'fc-edge']) {
      const light = document.createElement('i')
      light.className = name
      light.ariaHidden = 'true'
      card.append(light)
    }
    const seat = card.closest('.wSkVaW_composerSeat')
    if (seat) seats.observe(seat)
  }
  if (!$('.uV2eYG_card')) boxY = null // Another page is open. The box does not come from the chat before then.
  edgeLine()
  resumeTurn()
  tellArea()
  welcome()
  installPlace()
  voicePlace()
  void fileLinks()
  onceOnly()
  integrations()
  settings()
  if (pop) position()
  for (const title of document.querySelectorAll('.Sixlwa_maxTokensTitle')) {
    const node = title.parentElement
    if (node.querySelector('.fc-resume')) continue
    const resume = button('fc-chip fc-resume', 'Continue reply', 'Continue reply', () => {
      const input = $('[contenteditable=true]')
      if (!input || !input.offsetWidth || current?.busy) return note('Please wait until this chat is finished.')
      if (input.innerText.trim()) return note('Please send or clear your draft first.')
      input.focus()
      ipcRenderer.send('fc-continue')
    })
    resume.title = 'Ask for the rest of the answer'
    const hint = document.createElement('small')
    hint.className = 'fc-resume-help'
    hint.textContent = 'The answer was cut off. Continue it, or ask for a smaller step.'
    node.append(hint, resume)
  }
}
function enqueue() {
  if (!scheduled) {
    scheduled = true
    let drawn = false
    const once = () => {
      if (drawn) return
      drawn = true
      clearTimeout(delay)
      refresh()
    }
    const delay = setTimeout(once, 220)
    requestAnimationFrame(once)
  }
}
ipcRenderer.on('fc-note', (_, v, action) => note(v, action))
// The menu of the top bar. Its button is outside this page, so it hangs from the top right corner.
let menuGone = 0
function cornerAt(right) {
  let corner = $('#fc-corner')
  if (!corner) {
    corner = document.createElement('i')
    corner.id = 'fc-corner'
    document.body.append(corner)
  }
  corner.style.right = Math.max(10, Number(right) || 0) + 'px'
  return corner
}
ipcRenderer.on('fc-more', (_, items) => {
  if (Date.now() - menuGone < 300) return
  const p = panel(cornerAt(14), 'More')
  if (!p) return
  p.classList.add('fc-menu')
  p.setAttribute('role', 'menu')
  p.querySelector('strong').remove()
  for (const item of items) {
    const b = button('fc-option', svg(item.symbol, 18) + '<span><b></b><small></small></span>', item.label, () => {
      closePop()
      ipcRenderer.send('fc-more', item.id)
    })
    b.setAttribute('role', 'menuitem')
    b.querySelector('b').textContent = item.label
    b.querySelector('small').textContent = item.hint
    if (item.warn) b.dataset.warn = 'yes'
    p.append(b)
  }
  position()
  p.querySelector('button')?.focus({ preventScroll: true })
})
// Chat and Work are two areas. The page lists the chats of the open one, so it is told which that is.
const askPage = (q) => document.dispatchEvent(new CustomEvent('fc-chats', { detail: JSON.stringify(q) }))
function isBlank(sid) {
  delete document.documentElement.dataset.fcBlank
  askPage({ now: true })
  return !!sid && document.documentElement.dataset.fcBlank === sid
}
// A deleted chat disappears from the list at once. The chat program itself forgets it at its next start.
const goneChats = new Set()
let goneRows
const hideChats = (ids) => {
  for (const id of ids) if (/^[\w-]+$/.test(id)) goneChats.add(id)
  if (!document.documentElement) return
  document.documentElement.dataset.fcGone = [...goneChats].join(' ')
  // The row goes right after the answer, the page itself needs a moment to close a chat.
  if (!goneRows) document.documentElement.append((goneRows = document.createElement('style')))
  goneRows.textContent = [...goneChats].map((id) => '[data-row-key="session:' + id + '"]').join(',') + '{display:none!important}'
}
ipcRenderer.invoke('fc-delete-chat', 'list').then(hideChats, () => {})
document.addEventListener('fc-delete-chat', async (e) => {
  let id, title
  try {
    ;({ id, title } = JSON.parse(e.detail))
    if (!(await ipcRenderer.invoke('fc-delete-chat', { id, title }))) return
    hideChats([id])
    const { family = [], failed } = await fromPage({ gone: id })
    if (failed) throw Error(failed)
    hideChats(family)
    await ipcRenderer.invoke('fc-delete-chat', { id, family, closed: true })
    note('Chat deleted')
  } catch {
    goneChats.delete(id)
    hideChats([])
    note('The chat could not be deleted. Please try again.')
  }
})
let asked = 0
const answers = new Map()
document.addEventListener('fc-chats-are', (e) => {
  try {
    const q = JSON.parse(e.detail)
    answers.get(q.n)?.(q)
    answers.delete(q.n)
  } catch {}
})
const fromPage = (q) =>
  new Promise((done) => {
    const n = ++asked
    answers.set(n, done)
    setTimeout(() => answers.delete(n) && done({}), 9000)
    askPage({ ...q, n })
  })
function tellArea() {
  if (!current?.area) return
  const key = current.area + '|' + current.work.join()
  if (document.documentElement.dataset.fcAreaKey !== key)
    document.dispatchEvent(new CustomEvent('fc-area', { detail: JSON.stringify({ key, area: current.area, work: current.work }) }))
  document.body.dataset.fcArea = current.area
}
const lastIn = {}
async function goArea(area) {
  if (!current || current.area === area) return
  const sid = visibleSid,
    fresh = isBlank(sid)
  ipcRenderer.send('fc-area', area)
  if (fresh) {
    // An empty chat simply moves along.
    visibleSid = null
    enqueue()
    return
  }
  const { chats = [] } = await fromPage({})
  const inside = chats.filter((c) => current.work.includes(c.id) === (area === 'work'))
  const next = inside.find((c) => c.id === lastIn[area]) || inside[0]
  askPage(next ? { open: next.id } : { fresh: true })
}
ipcRenderer.on('fc-area', (_, area) => void goArea(area))

// One search for everything: what the app can do, the chats, the files of the project and the words inside the chats.
const actions = [
  ['New chat', 'chat', 'start begin conversation', () => askPage({ fresh: true })],
  ['New project', 'folder', 'create open folder', 'project'],
  ['Project settings', 'gear', 'instructions context files notes rules', 'projectOwn'],
  ['Browser', 'work', 'web page site internet', 'browser'],
  ['Changes', 'code', 'diff git edited files', 'changes'],
  ['Tools', 'work', 'documents research data', 'tools'],
  ['Web research', 'focus', 'search the internet sources', 'research'],
  ['Connections', 'link', 'github accounts sign in connectors', 'connections'],
  ['GitHub', 'link', 'repositories push pull clone', 'github'],
  ['Model and device', 'gauge', 'gpu speed context quant', 'device'],
  ['Voice', 'mic', 'talk speak microphone listen read aloud assistant name alfred', 'voice'],
  ['Phone', 'phone', 'iphone mobile remote away tailscale qr code pair', 'phone'],
  ['Manage models', 'gauge', 'add download gguf', 'models'],
  ['Load the model', 'power', 'start wake', 'load'],
  ['Unload the model', 'power', 'free memory stop close eject', 'unload'],
  ['Memory', 'memory', 'remember notes saved facts forget', 'memory'],
  ['Stats', 'chart', 'tokens usage time', 'stats'],
  ['Storage and backup', 'storage', 'disk space restore', 'storage'],
  ['Notifications', 'bell', 'sounds alerts', 'notifications'],
  ['Open in VS Code', 'code', 'editor', 'editor'],
  ['Personalize', 'look', 'theme colors light dark glow movement animation text size appearance', 'look'],
  ['Settings', 'gear', 'preferences theme look memory', 'settings'],
  ['Report a problem', 'flag', 'bug crash error issue feedback help', 'problem'],
]
let find = null
function closeFind() {
  if (!find) return
  const f = find
  find = null
  f.box.classList.add('fc-leaving')
  setTimeout(() => f.box.remove(), 140)
  f.before?.isConnected && f.before.focus?.({ preventScroll: true })
}
const ago = (at) => {
  const m = Math.max(0, (Date.now() - new Date(at)) / 60000)
  return !Number.isFinite(m) ? '' : m < 1 ? 'now' : m < 60 ? Math.floor(m) + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' : Math.floor(m / 1440) + ' d'
}
function openFind() {
  if (find) return closeFind()
  if (!current || document.querySelector('._7dXmda_dialog')) return
  closePop()
  const box = document.createElement('div'),
    sheet = document.createElement('div'),
    input = document.createElement('input'),
    list = document.createElement('div')
  box.className = 'fc-find'
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-label', 'Search')
  input.placeholder = 'Search chats, files and actions'
  input.spellcheck = false
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-expanded', 'true')
  input.setAttribute('aria-controls', 'fc-found')
  list.id = 'fc-found'
  list.setAttribute('role', 'listbox')
  sheet.append(input, list)
  box.append(sheet)
  find = { box, before: document.activeElement, turn: 0 }
  const mine = find,
    sid = visibleSid
  let on = 0,
    shownItems = []
  const groups = { actions: [], chats: [], files: [], words: [] }
  const titles = { actions: 'Actions', chats: 'Chats', files: 'Files in this project', words: 'Said in a chat' }
  const run = (item) => {
    closeFind()
    typeof item.run === 'string' ? ipcRenderer.send('fc-more', item.run) : item.run()
  }
  const mark = () => {
    const rows = [...list.querySelectorAll('[role=option]')]
    on = Math.max(groups.actions[0]?.weak ? -1 : 0, Math.min(on, rows.length - 1))
    rows.forEach((r, i) => r.setAttribute('aria-selected', String(i === on)))
    rows[on]?.scrollIntoView({ block: 'nearest' })
    if (rows[on]) input.setAttribute('aria-activedescendant', rows[on].id)
    else input.removeAttribute('aria-activedescendant')
  }
  const paint = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean),
      rows = []
    let i = 0
    shownItems = []
    for (const [key, items] of Object.entries(groups)) {
      if (!items.length) continue
      const head = document.createElement('small')
      head.textContent = titles[key]
      rows.push(head)
      for (const item of items) {
        const r = document.createElement('div'),
          name = document.createElement('span'),
          hint = document.createElement('em')
        r.id = 'fc-found-' + i
        r.setAttribute('role', 'option')
        r.innerHTML = svg(item.icon, 17)
        // The words that were typed stand out. Everything is set as text, never as markup.
        const at = words.length ? new RegExp('(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi') : null
        for (const part of at ? item.label.split(at) : [item.label]) {
          if (!part) continue
          if (words.includes(part.toLowerCase())) {
            const b = document.createElement('b')
            b.textContent = part
            name.append(b)
          } else name.append(part)
        }
        hint.textContent = item.hint || ''
        r.append(name, hint)
        const n = i++
        shownItems.push(item)
        r.onpointermove = () => on !== n && ((on = n), mark())
        r.onclick = (e) => e.isTrusted && run(item)
        rows.push(r)
      }
    }
    if (!i) {
      const none = document.createElement('p')
      none.textContent = mine.waiting ? 'Searching' : mine.unread ? 'Nothing found by name. What was said in chats could not be searched right now.' : 'Nothing found. Try fewer words.'
      rows.push(none)
    }
    list.replaceChildren(...rows)
    mark()
  }
  const area = (id) => (current.work.includes(id) ? 'Work' : 'Chat')
  const search = async () => {
    const turn = ++mine.turn,
      q = input.value.trim(),
      words = q.toLowerCase().split(/\s+/).filter(Boolean),
      fits = (text) => words.every((w) => text.toLowerCase().includes(w)),
      // "load the model" also fits "Unload the model".
      begins = (text) => words.every((w) => (' ' + text.toLowerCase()).includes(' ' + w)),
      // Unloading takes its own name. By another word it comes last, and Enter alone does not start it.
      weak = (label, go) => go === 'unload' && (q.length < 3 || !fits(label))
    on = 0
    const all = [...actions, current.area === 'work' ? ['Go to Chat', 'chat', 'area switch', () => goArea('chat')] : ['Go to Work', 'work', 'area switch', () => goArea('work')]]
    groups.actions = all
      .filter(([label, , more]) => fits(label + ' ' + more))
      .sort((a, b) => weak(a[0], a[3]) - weak(b[0], b[3]) || begins(b[0]) - begins(a[0]) || fits(b[0]) - fits(a[0]))
      .slice(0, q ? 5 : 7)
      .map(([label, icon, , go]) => ({ label, icon, run: go, weak: weak(label, go) }))
    if (groups.actions[0]?.weak) on = -1
    mine.chats ||= fromPage({}).then((r) => r.chats || [])
    const chats = await mine.chats
    if (turn !== mine.turn || find !== mine) return
    groups.chats = chats
      .filter((c) => c.id !== sid && fits((c.title || 'Untitled chat') + ' ' + c.folder))
      .slice(0, 6)
      .map((c) => ({ label: c.title || 'Untitled chat', icon: 'chat', hint: area(c.id) + ' · ' + ago(c.at), run: () => askPage({ open: c.id }) }))
    if (!q) groups.files = groups.words = []
    mine.waiting = !!q
    paint()
    if (!q) return
    await new Promise((r) => setTimeout(r, 130))
    if (turn !== mine.turn || find !== mine) return
    const [files, said] = await Promise.all([
      sid ? ipcRenderer.invoke('fc-find-files', chatFolder(sid), q).catch(() => []) : [],
      q.length > 2 ? fromPage({ find: q }) : {},
    ])
    if (turn !== mine.turn || find !== mine) return
    groups.files = files.map((f) => ({ label: f.name, icon: 'folder', hint: f.place, run: () => document.dispatchEvent(new CustomEvent('fc-file', { detail: JSON.stringify({ sid, path: f.path }) })) }))
    const shown = new Set(groups.chats.map((c) => c.label))
    mine.unread = q.length > 2 && !said.found?.items
    groups.words = (said.found?.items || [])
      // A deleted chat is not offered.
      .filter((x) => x.snippet && chats.some((c) => c.id === x.sessionId))
      .slice(0, 5)
      .map((x) => ({ label: String(x.snippet).replace(/\s+/g, ' ').trim().slice(0, 160), icon: 'memory', hint: chats.find((c) => c.id === x.sessionId)?.title || '', run: () => askPage({ open: x.sessionId }) }))
      .filter((x) => !shown.has(x.label))
    mine.waiting = false
    paint()
  }
  input.oninput = () => void search()
  box.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape' || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault()
      closeFind()
    } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const n = list.querySelectorAll('[role=option]').length
      if (n) on = e.key === 'ArrowDown' ? (on + 1) % n : (on > 0 ? on : n) - 1
      mark()
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      if (e.isTrusted && shownItems[on]) run(shownItems[on])
    } else if (e.key === 'Tab') e.preventDefault()
  })
  box.addEventListener('pointerdown', (e) => e.target === box && closeFind())
  document.body.append(box)
  input.focus({ preventScroll: true })
  void search()
}
ipcRenderer.on('fc-find', openFind)
// The magnifier in the sidebar opens the same search, which also finds files, actions and words.
document.addEventListener(
  'click',
  (e) => {
    if (!e.isTrusted || !e.target.closest?.('.bhn1Oq_searchButton')) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!find) openFind()
  },
  true,
)
// The copy of a chat belongs to the same area as the chat.
document.addEventListener('fc-fork', (e) => ipcRenderer.send('fc-fork', ...JSON.parse(e.detail)))
// The gear on a project row.
document.addEventListener('fc-project', (e) => ipcRenderer.send('fc-project', String(e.detail)))
window.addEventListener(
  'keydown',
  (e) => {
    if (!e.isTrusted || find || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
    e.preventDefault()
    e.stopImmediatePropagation()
    openFind()
  },
  true,
)

// The state of the model hangs below its place in the top bar.
ipcRenderer.on('fc-card', (_, card) => {
  if (Date.now() - menuGone < 300) return
  const p = panel(cornerAt(card.right), card.title)
  if (!p) return
  p.classList.add('fc-menu', 'fc-card')
  p.dataset.live = String(card.live)
  for (const [name, value] of card.rows) {
    const row = document.createElement('p'),
      a = document.createElement('span'),
      b = document.createElement('span')
    a.textContent = name
    b.textContent = value
    row.append(a, b)
    p.append(row)
  }
  if (card.note) {
    const note = document.createElement('small')
    note.textContent = card.note
    p.append(note)
  }
  for (const action of card.actions) {
    const b = button('fc-option', svg(action.symbol, 17) + '<span></span>', action.label, () => {
      closePop()
      ipcRenderer.send('fc-more', action.id)
    })
    b.querySelector('span').textContent = action.label
    b.disabled = !!action.off
    b.classList.toggle('fc-soft-red', !!action.red)
    p.append(b)
  }
  position()
})
window.addEventListener('blur', () => {
  closeFind()
  if (pop?.classList.contains('fc-menu')) {
    menuGone = Date.now()
    closePop()
  }
})
ipcRenderer.on('fc-settings', (_, swap) => {
  closePop()
  if (swap) swapping()
  if (!$('.VOzbGW_overlay:not(.fc-gone) .VOzbGW_close')) $('.VOzbGW_trigger')?.click()
})
ipcRenderer.on('fc-status', (_, v) => {
  const lockChange = !current || current.area !== v.area || current.busy !== v.busy || current.work.join(',') !== v.work.join(',')
  models = [models[0], ...(v.catalog || []).map((r) => [r.id, r.label, r.hint, r.symbol])]
  current = v
  if (v.install && !installing) {
    installing = v.install
    installLine()
  }
  if (lockChange) for (const row of document.querySelectorAll('[data-fc-session]')) draw(row)
  enqueue()
})
window.addEventListener('DOMContentLoaded', () => {
  // Whoever writes will send. The model starts now, so the first answer does not wait for it.
  document.addEventListener('input', (e) => {
    if (current?.asleep && e.target.closest?.('[data-composer-input=true]') && e.target.textContent.trim().length > 2) {
      current.asleep = false
      ipcRenderer.send('fc-wake')
    }
  }, true)
  // A permission question for a command already holds the whole command. The page would write it a second time below.
  const permission = () => {
    for (const card of document.querySelectorAll('.mna1RW_body:not([data-fc-code])')) {
      const flat = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
      const asked = card.querySelector('.mna1RW_headline'), again = card.querySelector('.mna1RW_command'), command = flat(again)
      if (!asked || !command) continue
      card.dataset.fcCode = flat(asked).includes(command) ? 'twice' : 'once'
    }
  }
  new MutationObserver((changes) => {
    permission()
    asks()
    leaving(changes)
    // Here and not in the next frame, or the box shows for a moment at its new place.
    if (boxY !== null && $('.uV2eYG_card:not(:has(> .fc-halo))')) boxGlides()
  }).observe(document.body, { childList: true, subtree: true })
  new MutationObserver(boxMoved).observe(document.body, { subtree: true, attributeFilter: ['data-phase'], attributeOldValue: true })
  const watcher = new MutationObserver(enqueue)
  watcher.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-fc-session', 'data-fc-locked', 'data-ds-dark-theme', 'data-streaming'],
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (pop && !pop.contains(e.target) && !anchor.contains(e.target)) closePop()
    },
    true,
  )
  // Escape says no to an open permission question, also when the card has not been clicked. Whoever is writing, or has a menu open, means something else with it.
  const refuse = (e) => {
    if (e.key !== 'Escape' || e.repeat || e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false
    const seen = (el) => el.getClientRects().length > 0, card = [...document.querySelectorAll('.mna1RW_root')].find((el) => el.getAttribute('aria-busy') !== 'true' && seen(el)), no = card?.querySelector('.mna1RW_reject')
    const field = e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
    if (!no || no.disabled || card.contains(e.target) || (field && (field.value ?? field.textContent).trim()) || [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')].some(seen)) return false
    e.preventDefault()
    e.stopPropagation()
    no.click()
    return true
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (!pop) return refuse(e)
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        const b = anchor
        closePop()
        b?.focus()
        return
      }
      if (e.target.closest?.('.fc-pop')) {
        const buttons = [...pop.querySelectorAll('.fc-option')],
          index = buttons.indexOf(e.target)
        if (index >= 0 && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault()
          buttons[(index + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length].focus()
        }
        if (e.key !== 'Tab') e.stopPropagation()
      }
    },
    true,
  )
  document.addEventListener('pointermove', pointAt, { passive: true })
  document.addEventListener('click', (e) => {
    const p = fileAt(e)
    if (!p || String(getSelection())) return
    const beside = () => document.dispatchEvent(new CustomEvent('fc-file', { detail: JSON.stringify({ sid: p.sid, path: p.path }) }))
    // A mail opens as a readable page in the browser panel. Everything else, and what is no mail after all, opens in the viewer.
    if (/\.(?:eml|msg)$/i.test(p.path)) ipcRenderer.invoke('fc-mail', p.path).then((shown) => shown || beside(), beside)
    else beside()
  })
  document.addEventListener('focusin', (e) => {
    if (pop && !pop.contains(e.target) && !anchor.contains(e.target)) closePop()
  })
  addEventListener('resize', position)
  document.addEventListener(
    'scroll',
    () => {
      if (pop) position()
    },
    true,
  )
  enqueue()
})

ipcRenderer.on('fc-page', (_, value) => {
  const area = $('[contenteditable=true]')
  if (!area) return note('Open a chat to attach a page.')
  const dt = new DataTransfer()
  dt.items.add(
    new File([Uint8Array.from(atob(value.image.split(',')[1]), (c) => c.charCodeAt(0))], value.name, {
      type: 'image/jpeg',
    }),
  )
  area.focus()
  area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
})
// Treat only standalone, trusted user gestures as navigation. Model output, code,
// quoted text and ordinary questions never start authentication or publish work.
function githubShortcut(e) {
  if (!e.isTrusted || e.defaultPrevented || e.isComposing || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey)
    return
  const editor = $('[data-composer-input=true][contenteditable=true]')
  if (!editor?.offsetWidth) return
  if (e.type === 'keydown' && (e.key !== 'Enter' || !editor.contains(e.target))) return
  if (e.type === 'click' && !e.target.closest?.('button[aria-label="Send message"]')) return
  const draft = editor.innerText.trim()
  if (draft.length > 125 || /[\n\r]/.test(draft)) return
  const q = draft
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please |(?:can|could|would) you )/, '')
    .replace(/ please$/, '')
  const panel =
    /^(?:\/github(?: login| connect)?|(?:connect|link|open|add|log ?in(?: to)?|sign ?in(?: to)?) (?:me (?:in )?(?:to )?)?(?:my )?github(?: account| connector)?|(?:log|sign) me (?:in to|into) github|github (?:sign ?in|login))$/.test(
      q,
    )
      ? 'github'
      : /^(?:\/github repos|(?:open|show|list|browse|view) (?:me )?(?:my )?github (?:repos|repositories)|clone (?:a )?github repo(?:sitory)?)$/.test(
            q,
          )
        ? 'githubRepos'
        : /^(?:\/github (?:changes|push|status)|(?:show |review )?(?:my )?git(?:hub)? (?:status|changes)|push (?:(?:my |these |the )?(?:code|changes|commits) )?to github)$/.test(
              q,
            )
          ? 'githubChanges'
          : ''
  if (!panel) return
  if (!q.startsWith('/') && $('[data-fc-session]')?.dataset.fcMode === 'work') return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (e.repeat) return
  editor.focus()
  editor.dispatchEvent(new Event('fc-clear-command'))
  ipcRenderer.send('fc-panel', panel)
}
for (const type of ['keydown', 'click']) window.addEventListener(type, githubShortcut, true)
function checkGithub(card) {
  if (!card?.isConnected || card.dataset.loading === 'true') return
  const label = card.querySelector('small'),
    tag = card.querySelector('b')
  card.dataset.loading = 'true'
  ipcRenderer
    .invoke('fc-hub-state')
    .catch(() => 'unknown')
    .then((state) => {
      if (!card.isConnected) return
      card.dataset.loading = 'false'
      card.dataset.state = state
      label.textContent =
        state === 'in'
          ? 'Signed in on this PC'
          : state === 'out'
            ? 'Not signed in on this PC'
            : 'Could not check the account. Are you online?'
      tag.textContent = state === 'in' ? 'Open' : state === 'out' ? 'Sign in' : 'Check'
    })
}
function integrations() {
  const head = $('h3.F9khaW_heading')
  if (head && !$('.fc-github')) {
    const b = button(
      'fc-github',
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" /></svg><span>GitHub<small>Checking this PC…</small></span><b>Open</b>',
      'Open GitHub',
      () => ipcRenderer.send('fc-panel', 'github'),
    )
    head.parentElement.after(b)
    checkGithub(b)
  }
  const heading = head || $('h3.X_2TxG_groupTitle')
  if (heading && !$('.fc-account-info')) {
    const hint = document.createElement('div')
    hint.className = 'fc-account-info'
    hint.textContent =
      (current?.accountProfile === 'temporary'
        ? 'You stay signed in until you close the app. '
        : current?.accountProfile === 'new'
          ? 'New on this PC. Please check your accounts. '
          : '') +
      (head
        ? 'Open a connector to sign in or check it.'
        : 'Open a plugin to see how it is doing.')
    heading.parentElement.before(hint)
  }
}
// The chat rises while the opening screen makes room for it.
ipcRenderer.on('fc-enter', () => {
  requestAnimationFrame(() => document.documentElement.classList.add('fc-in'))
  // The letters of the answers are ready before the first chat is opened. Otherwise it would stand there without words for a moment.
  for (const kind of ['', 'italic ']) void document.fonts.load(kind + "16px 'Atkinson Hyperlegible Next'").catch(() => {})
})
ipcRenderer.on('fc-redraw', () => {
  requestAnimationFrame(() => {
    window.dispatchEvent(new Event('resize'))
    enqueue()
  })
})
let hideHint
ipcRenderer.on('fc-hint', (_, label, x) => {
  clearTimeout(hideHint)
  $('#fc-hint')?.remove()
  if (!label) return
  const hint = document.createElement('div')
  hint.id = 'fc-hint'
  hint.textContent = label
  hint.role = 'tooltip'
  document.body.append(hint)
  hint.style.left = Math.max(6, Math.min(innerWidth - hint.offsetWidth - 8, x - hint.offsetWidth / 2)) + 'px'
  hideHint = setTimeout(() => hint.remove(), 4500)
})
ipcRenderer.on('fc-integrations', (_, section) => page(section))
ipcRenderer.on('fc-hub-refresh', () => checkGithub($('.fc-github')))
window.addEventListener('focus', () => {
  if ($('.fc-github')) checkGithub($('.fc-github'))
})

let noMotion = false
const calm = () => noMotion || matchMedia('(prefers-reduced-motion: reduce)').matches
// A question takes the place of the message box. Several often follow each other within a blink, and in between the box
// must not flash up. So the answered card stays for that moment and fades: into the next card or into the box. The room
// that the card took closes softly too, or the whole chat would hop.
const asks = (() => {
  const size = new ResizeObserver(() => card && (high = seat.offsetHeight))
  let card = null,
    seat = null,
    high = 0,
    left = null,
    timers = []
  const over = () => {
    timers.forEach(clearTimeout)
    timers = []
    left?.remove()
    left = null
    seat?.style.removeProperty('min-height')
    seat?.removeAttribute('data-fc-asked')
  }
  const later = (run, ms) => timers.push(setTimeout(run, ms))
  return () => {
    const box = $('[data-chain-overlay-fallback="conversation.composer"]')
    const now = (box?.style.display === 'none' && box.nextElementSibling?.firstElementChild) || null
    if (now === card) return
    const before = card,
      chat = seat
    card = now
    if (now) {
      const next = left
      seat = now.closest('[data-composer-seat]')
      if (next && chat === seat) {
        timers.forEach(clearTimeout)
        timers = []
        seat.style.removeProperty('min-height')
        seat.dataset.fcAsked = 'next'
        next.dataset.fcLeft = 'now'
        later(over, 420)
      } else {
        over()
        if (!calm() && seat) seat.dataset.fcAsked = 'first'
      }
      high = seat?.offsetHeight || 0
      size.disconnect()
      if (seat) size.observe(seat)
      return
    }
    size.disconnect()
    over()
    if (!chat?.isConnected || calm() || !before) return
    const low = chat.offsetHeight
    left = before.cloneNode(true)
    left.inert = true
    left.ariaHidden = 'true'
    left.dataset.fcLeft = 'soon'
    for (const el of [left, ...left.querySelectorAll('[id],[data-approval-key]')]) {
      el.removeAttribute('id')
      el.removeAttribute('data-approval-key')
    }
    chat.append(left)
    chat.style.minHeight = high + 'px'
    chat.dataset.fcAsked = 'done'
    later(() => {
      if (chat.isConnected) chat.dataset.fcAsked = 'over'
      chat.style.minHeight = low + 'px'
    }, 110)
    later(over, 640)
  }
})()
// Live arrivals only. Keep message text, scroll anchoring, selection, and the
// workspace's own expand/collapse transitions entirely under its control.
const resumeTurn = (() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const activeRow =
    '[data-chat-flow-kind="tool-call"], [data-chat-flow-kind="assistant-step"], [data-chat-flow-kind="turn-tail"], [data-chat-running]'
  const streamText = '[data-streaming] :is(p,li),.lcKema_summary[data-streaming] .lcKema_summaryText'
  // What an answer shows besides letters. It waits for its turn too.
  const solid = 'li,tr,hr,table,pre,code,blockquote,img,svg,.md-code-block,.katex'
  const nameOf = ({ dataset: d }) =>
    [d.chatTurn || '', d.chatFlowKey || 'running', d.chatFlowKind === 'assistant-step' ? d.chatGroupPart : d.chatFlowKind].join('|')
  const newest = () => [...document.querySelectorAll('[data-chat-group-part="response"]')].at(-1)
  let active = null
  function stop() {
    if (!active) return
    active.observer.disconnect()
    typeAll(active)
    cancelAnimationFrame(active.beat)
    cancelAnimationFrame(active.frame)
    cancelAnimationFrame(active.line.beat)
    active.line.grown.disconnect()
    if (active.line.of) active.line.of.style.transform = ''
    clearTimeout(active.until)
    for (const id of active.timers) clearTimeout(id)
    for (const n of active.live) delete n.dataset.fcArrive
    for (const name of [...active.paints.keys(), ...active.ink.keys()]) CSS.highlights.delete(name)
    active = null
  }
  function pulse(state, node, kind) {
    if (state.live.has(node) || node.closest('[hidden], [data-chat-motion], [data-turn-process-hidden]'))
      return
    state.live.add(node)
    node.dataset.fcArrive = kind
    const id = setTimeout(() => {
      state.live.delete(node)
      state.timers.delete(id)
      delete node.dataset.fcArrive
    }, 305)
    state.timers.add(id)
  }
  // An answer is typed, letter by letter, as fast as it arrives. Letters whose turn has not come are only painted
  // clear: the text itself is complete, so lines never jump, and copying and screen readers have all of it.
  // Each letter lights up in 0.45 seconds: ten steps of brightness (workspace.css), quick at first and then soft. These
  // are the milliseconds at which a step ends. `trail` holds when each letter was typed.
  const steps = [15, 30, 46, 62, 81, 104, 132, 171, 233, 450]
  function begin(s, row, typed) {
    typeAll(s)
    s.typing = { row, typed, total: 0, rate: s.typing?.rate || 0, counted: 0, since: performance.now(), last: 0, trail: [], text: [], solid: [] }
    read(s)
    s.typing.counted = s.typing.total
  }
  function typeAll(s) {
    if (!s.typing) return
    s.typing.typed = s.typing.total
    s.typing.trail = []
    show(s)
  }
  function read(s) {
    const t = s.typing,
      walk = document.createTreeWalker(t.row, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    t.text = []
    t.solid = []
    t.total = 0
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === 1) {
        if (n.matches(solid)) t.solid.push([n, t.total])
      } else if (!n.parentElement.closest('.katex')) {
        t.text.push([n, t.total])
        t.total += n.length
      }
    }
    // Whoever reads further up sees everything at once. Of a long text that is there in one go, only the end is typed.
    const at = t.typed
    t.typed = $('[data-chat-following-tail]') ? Math.min(Math.max(at, t.total - 1200), t.total) : t.total
    if (t.typed !== at) t.trail = []
    show(s)
    if (t.typed < t.total && !s.beat) {
      t.last = performance.now()
      s.beat = requestAnimationFrame((now) => type(s, now))
    }
  }
  function type(s, now) {
    if (active !== s) return
    const t = s.typing,
      gone = now - t.last
    // Sixty steps a second are enough, also on a faster screen.
    if (gone >= 12) {
      t.last = now
      if (now - t.since > 250) {
        const rate = ((t.total - t.counted) / (now - t.since)) * 1000
        t.rate = t.rate ? t.rate * 0.7 + rate * 0.3 : rate
        t.counted = t.total
        t.since = now
      }
      // Stay a fifth of a second behind, so a pause in the stream is not a pause in the typing.
      const speed = Math.max(25, t.rate + (t.total - t.typed - t.rate * 0.2) / 0.35)
      const typed = Math.min(t.total, t.typed + Math.max(1, Math.round((speed * gone) / 1000)))
      if (typed > t.typed) t.trail.push([now, t.typed])
      t.typed = typed
      while (t.trail.length && now - t.trail[0][0] >= steps.at(-1)) t.trail.shift()
      show(s)
    }
    s.beat = busy(t) ? requestAnimationFrame((next) => type(s, next)) : 0
  }
  const busy = (t) => t.typed < t.total || t.trail.length > 0
  function show(s) {
    const t = s.typing,
      open = t.typed < t.total
    const place = (k) => {
      let a = 0
      for (let z = t.text.length - 1; a < z; ) {
        const mid = (a + z + 1) >> 1
        if (t.text[mid][1] <= k) a = mid
        else z = mid - 1
      }
      const [node, from] = t.text[a]
      return [node, Math.min(node.length, k - from)]
    }
    const paint = (name, from, to) => {
      const [startContainer, startOffset] = place(from),
        [endContainer, endOffset] = place(to)
      s.ink.get(name).add(new StaticRange({ startContainer, startOffset, endContainer, endOffset }))
    }
    for (const h of s.ink.values()) h.clear()
    if (open) paint('fc-later', t.typed, t.total)
    // From the newest letters back to the oldest that are not bright yet. Letters on the same step share one range.
    const stepOf = (x) => x && steps.findIndex((end) => t.last - x[0] < end)
    let to = t.typed
    for (let i = t.trail.length - 1; i >= 0; i--) {
      const step = stepOf(t.trail[i])
      if (step === stepOf(t.trail[i - 1])) continue
      if (step >= 0 && t.trail[i][1] < to) paint('fc-new-' + step, t.trail[i][1], to)
      to = t.trail[i][1]
    }
    for (const [el, from] of t.solid) {
      const later = open && from >= t.typed
      if (later === el.hasAttribute('data-fc-later')) continue
      el.toggleAttribute('data-fc-later', later)
      if (!later && el.matches('table,.md-code-block')) pulse(s, el, 'block')
    }
  }
  // The line below an answer goes down softly when the answer gets longer. New text comes out from under it. Once the
  // page scrolls, the line stands still and the page glides instead (see glide in dsh-client-ui-chat).
  function follow(s, now) {
    const line = $('[data-chat-running]:not([data-holding])'),
      f = s.line,
      y = line && line.getBoundingClientRect().top - (f.of === line ? f.off : 0)
    if (line && f.of === line && $('[data-chat-following-tail]')) {
      // Steps that open and close are moved by the workspace itself, a little in each frame.
      const by = y - f.y
      if (Math.abs(by) > 12 && Math.abs(by) < 400 && !$('[data-chat-motion]')) f.off -= by
    } else {
      f.off = f.speed = 0
      if (f.of) f.of.style.transform = ''
    }
    f.of = line
    f.y = y
    if (now && f.off) {
      for (let gone = Math.min(34, now - f.last) / 1000; gone > 0; gone -= 0.008) {
        const part = Math.min(gone, 0.008),
          pull = Math.min(90, 11 + Math.abs(f.off) * 0.1)
        f.speed += (-pull * pull * f.off - 2 * pull * f.speed) * part
        f.off += f.speed * part
      }
      if (Math.abs(f.off) < 0.5 && Math.abs(f.speed) < 20) f.off = f.speed = 0
    }
    if (now) {
      f.last = now
      f.beat = requestAnimationFrame((next) => active === s && follow(s, next))
    }
    // The workspace's own movements use translate.
    if (line && (f.off || line.style.transform)) line.style.transform = f.off ? `translateY(${f.off}px)` : ''
  }
  // The last letters are still being typed when an answer is complete.
  function finish() {
    if (active.typing && busy(active.typing)) active.until = setTimeout(finish, 100)
    else stop()
  }
  // Paint only freshly appended prose. Static ranges don't split text nodes,
  // insert spans, delay tokens, reflow code, or change the clipboard.
  function reveal(s, now) {
    if (!s.paints.size) return
    for (const [node, offset] of s.extra) {
      if (!node.isConnected || offset >= node.length || node.length - offset > 240) continue
      const el = node.parentElement
      if (!el?.matches(streamText) || el.closest('code,pre,a,button,table,[hidden]')) continue
      s.ranges.push({ node, offset, end: node.length, time: now })
    }
    s.extra.clear()
    s.ranges = s.ranges
      .filter((x) => now - x.time < 132 && x.node.isConnected && x.node.length >= x.end)
      .slice(-32)
    for (const highlight of s.paints.values()) highlight.clear()
    for (const x of s.ranges) {
      const band = Math.min(3, Math.floor((now - x.time) / 33))
      s.paints.get('fc-ink-' + band).add(
        new StaticRange({
          startContainer: x.node,
          startOffset: x.offset,
          endContainer: x.node,
          endOffset: x.end,
        }),
      )
    }
    if (s.ranges.length) s.frame = requestAnimationFrame((t) => paint(s, t))
  }
  function paint(s, now) {
    if (active !== s) return
    s.frame = 0
    if (document.hidden || reduce.matches || $('[data-fc-session]')?.dataset.fcSession !== s.sid) {
      stop()
      return
    }
    if (!document.querySelector('[data-chat-following-tail]')) {
      s.rows.clear()
      s.extra.clear()
      s.ranges = []
      for (const h of s.paints.values()) h.clear()
      return
    }
    let steps = 0
    for (const row of s.rows) {
      if (!row.isConnected || row.closest('[hidden],[data-turn-process-hidden]')) continue
      const data = row.dataset
      const kind = data.chatFlowKind === 'assistant-step' ? data.chatGroupPart : data.chatFlowKind
      const id = nameOf(row)
      if (s.prior.has(id) || !row.firstElementChild) continue
      if (!s.seen.has(id)) {
        s.seen.add(id)
        const type =
          kind === 'tool-call' || kind === 'reasoning' ? 'step' : kind === 'turn-tail' ? 'done' : 'busy'
        pulse(s, row, type === 'step' && steps++ ? 'stepFollow' : type)
      }
    }
    s.rows.clear()
    reveal(s, now)
  }
  function start(sid) {
    if (active && active.sid === sid) return clearTimeout(active.until)
    stop()
    if (!sid || document.hidden || noMotion || reduce.matches || $('[data-fc-session]')?.dataset.fcSession !== sid) return
    const s = {
      sid,
      prior: new Set(),
      seen: new Set(),
      rows: new Set(),
      extra: new Map(),
      paints: new Map(),
      ink: new Map(),
      typing: null,
      ranges: [],
      timers: new Set(),
      live: new Set(),
      beat: 0,
      frame: 0,
      until: 0,
      line: { of: null, y: 0, off: 0, speed: 0, last: 0, beat: 0, column: null, grown: new ResizeObserver(() => active === s && follow(s)) },
    }
    for (const row of document.querySelectorAll(activeRow))
      if (!row.hasAttribute('data-chat-running')) s.prior.add(nameOf(row))
    if (window.CSS?.highlights && window.Highlight && window.StaticRange) {
      for (let i = 0; i < 4; i++) {
        const name = 'fc-ink-' + i,
          h = new Highlight()
        CSS.highlights.set(name, h)
        s.paints.set(name, h)
      }
      for (const name of ['fc-later', ...steps.map((_, i) => 'fc-new-' + i)]) {
        s.ink.set(name, new Highlight())
        CSS.highlights.set(name, s.ink.get(name))
      }
    }
    s.observer = new MutationObserver((changes) => {
      if (active !== s) return
      let grown = false
      for (const m of changes) {
        const el = m.target.nodeType === 3 ? m.target.parentElement : m.target
        if (!el || el.nodeType !== 1) continue
        if (m.attributeName === 'data-fc-session' && el.dataset.fcSession !== s.sid) {
          stop()
          return
        }
        if (m.type === 'characterData') {
          if (s.typing?.row.contains(m.target)) {
            grown = true
            continue
          }
          if (!s.paints.size || m.target.length > 8192 || !el.matches(streamText)) continue
          const prior = m.oldValue || ''
          if (prior && !s.extra.has(m.target) && m.target.data.startsWith(prior))
            s.extra.set(m.target, prior.length)
          continue
        }
        const parent = el.closest(activeRow)
        if (parent) s.rows.add(parent)
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue
          if (node.matches(activeRow)) s.rows.add(node)
          else if (!parent && node.childElementCount && node.closest('[data-chat-flow]'))
            for (const row of node.querySelectorAll(activeRow)) s.rows.add(row)
        }
      }
      // The column of the chat is new after the first message.
      const column = $('[data-chat-running]')?.closest('.EvIC1a_column')
      if (column && column !== s.line.column) {
        s.line.grown.disconnect()
        s.line.grown.observe((s.line.column = column))
      }
      // Here and not in the next frame, or new text would show for a moment before it is typed.
      if (s.rows.has(s.typing?.row)) grown = true
      if (grown) read(s)
      for (const row of s.rows) {
        const id = nameOf(row)
        if (row.dataset.chatGroupPart !== 'response' || !s.ink.size || s.prior.has(id) || s.seen.has(id)) continue
        s.seen.add(id)
        // Scrolling up can bring older answers into the page. They are not new.
        if (row === newest()) begin(s, row, 0)
      }
      if (!s.frame && (s.rows.size || s.extra.size)) s.frame = requestAnimationFrame((t) => paint(s, t))
      if (changes.some((m) => m.type === 'childList')) follow(s)
    })
    active = s
    s.line.beat = requestAnimationFrame((now) => follow(s, now))
    s.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      characterDataOldValue: true,
      attributes: true,
      attributeFilter: ['data-streaming', 'data-chat-group-part', 'data-chat-flow-kind', 'data-fc-session'],
    })
    // An answer that was already arriving goes on from where it is.
    const last = newest()
    if (s.ink.size && last?.querySelector('[data-streaming]')) begin(s, last, Infinity)
    const running = $('[data-chat-running]')
    if (running) {
      s.rows.add(running)
      s.frame = requestAnimationFrame((t) => paint(s, t))
    }
  }
  ipcRenderer.on('fc-turn-motion', (_, sid, kind) => {
    if (kind === 'start') start(sid)
    else if (active?.sid === sid) {
      // Stopped by the person or by an error: nothing more is typed.
      if (kind !== 'complete') typeAll(active)
      clearTimeout(active.until)
      active.until = setTimeout(finish, 450)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('pagehide', stop)
  reduce.addEventListener('change', stop)
  // Movement is off in Personalize.
  ipcRenderer.on('fc-still', (_, on) => {
    noMotion = on
    if (on) stop()
  })

  // Cleanly hide repetitive internal harness "Context injection · runtime-context / skill-catalog / time-context" trace rows.
  const hideInternalNoise = (rootNode) => {
    const scope = rootNode && rootNode.querySelectorAll ? rootNode : document
    for (const el of scope.querySelectorAll('[data-chat-flow-kind], [data-chat-group-part], [class*="Step"], [class*="step"], [class*="Row"], [class*="row"], li')) {
      if (el.dataset.fcInternal === '1') continue
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (t.length > 140 || !t) continue
      if (/Context injection/i.test(t) && /(?:runtime-context|skill-catalog|time-context)/i.test(t)) {
        // Hide the exact step container rather than the entire turn wrapper.
        const target = el.closest('[data-chat-group-part], [data-chat-flow-kind]') || el
        if ((target.textContent || '').trim().length < 160) target.dataset.fcInternal = '1'
        else el.dataset.fcInternal = '1'
      }
    }
  }
  const noiseObs = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n.nodeType === 1) hideInternalNoise(n)
      }
    }
  })
  const startNoiseFilter = () => {
    if (!document.body) return
    hideInternalNoise(document.body)
    noiseObs.observe(document.body, { childList: true, subtree: true })
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', startNoiseFilter)
  else startNoiseFilter()
  // Another chat, or back in this one while its answer is still arriving.
  return () => {
    const sid = $('[data-fc-session]')?.dataset.fcSession
    if (active && (active.sid !== sid || active.typing?.row.isConnected === false)) stop()
    if (!active && $('[data-chat-running]')) start(sid)
  }
})()
