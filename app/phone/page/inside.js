// What is behind the door: the list of the chats, one chat, and the message box that both of them share.
// No chat is kept on the phone. When the page locks, everything here leaves the screen and the memory.
import { draw, make, icon, copier } from './text.js'
const $ = (id) => document.getElementById(id)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const HOUR = 3600000, DAY = 24 * HOUR
// The same words as on the PC.
const MODES = { ask: ['Ask', 'Reads by itself and asks before it changes anything.'], auto: ['Auto', 'Changes files in the project by itself and asks before anything risky.'], full: ['Full access', 'Can only be switched on at your PC.'] }
const HINTS = ['A quick answer to a simple question.', 'A short look at what matters.', 'A closer look, with reasons.', 'The most thorough answer. Takes longer.']
const WELCOME = {
  any: ['What are you investigating?', 'Where do we start?', 'What needs an answer?', 'Ready when you are.', 'Give me the hard one.', 'What are we building?', 'What should be true by tonight?', 'Name the problem.'],
  early: ['Morning. What is first?', 'Good morning. Where do we start?'], day: ['What needs to get done today?', 'What is next?'],
  evening: ['Good evening. What are we solving?', 'One more thing before the day ends?'], late: ['Late shift. What is left?', 'Quiet hours. Give me the hard one.'],
}

// host: ask(name, body), follow(chat, on, over), lock(), leave(), fromHome. at: the open chat, '' for a new one, null for the list.
let host, on = false, at = null, chats = [], projects = [], pc = { models: [], levels: [], level: 2, model: 'auto' }, have = '', talk = empty(), drawings = {}
let poll, round = 0, stop = null, tries = 0, frame = 0, low = true, was = 0, held = false, resting = 0, leaving = false, hintGone = false, welcome = ''
// What the person chose last for a new chat. These are settings, not words, so the phone may remember them.
const kept = { get: (k) => { try { return localStorage.getItem(k) || '' } catch { return '' } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} } }
const first = { mode: kept.get('mode') === 'auto' ? 'auto' : 'ask', project: '' }
let area = kept.get('area')
// talks: the chats that were opened last. drafts: words that wait for their chat. posts: messages on their way to the PC.
const talks = new Map(), drafts = new Map(), news = new Set(), posts = new Map(), open = new Set()
function empty(chat = '') { return { chat, items: new Map(), waits: [], run: false, now: '', mode: '', title: '', before: undefined, ready: false } }

// ---- Time in words
const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0)
const days = (ms) => Math.round((midnight(Date.now()) - midnight(ms)) / DAY)
const clock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const date = (ms, more) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }), ...more })
const week = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long' })
const brief = (ms) => { const d = days(ms); return d <= 0 ? clock(ms) : d === 1 ? 'Yesterday' : d < 7 ? week(ms) : date(ms) }
const full = (ms) => { const d = days(ms); return (d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? week(ms) : date(ms)) + ', ' + clock(ms) }

// ---- Only what changed is drawn again, so nothing jumps under the finger
function set(place, rows) {
  const had = (place.had ||= new Map()), now = new Map()
  let next = place.firstChild
  for (const r of rows) {
    const n = had.get(r.key) || r.make()
    now.set(r.key, n)
    if (n.sign !== r.sign) { n.sign = r.sign; r.fill?.(n) }
    if (n === next) next = next.nextSibling
    else place.insertBefore(n, next)
  }
  for (const [key, n] of had) if (now.get(key) !== n) n.remove()
  place.had = now
}

// ---- The list
function list() {
  if (!area && pc.area) area = pc.area
  for (const b of $('areas').children) b.ariaPressed = String(b.dataset.area === area)
  const asked = $('query').value.toLowerCase().split(/\s+/).filter(Boolean), named = new Map(projects.map((p) => [p.id, p.title]))
  const found = chats.filter((c) => c.area === area && asked.every((w) => (c.title + ' ' + (named.get(c.project) || '')).toLowerCase().includes(w)))
  const rows = []
  let last
  for (const c of found) {
    const d = days(c.at), part = c.pin ? 'Pinned' : d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? 'Previous 7 days' : 'Earlier'
    if (part !== last) rows.push({ key: 'h' + part, sign: '', make: () => make('h2', { textContent: part }) })
    last = part
    // Most chats are in the first project, where every chat begins. Only the others say where they are.
    const place = c.project === projects[0]?.id ? '' : named.get(c.project) || '', state = c.run ? 'Working' : news.has(c.id) ? 'Done' : '', time = state || brief(c.at)
    rows.push({ key: c.id, sign: [c.title, place, time, c.run, state].join('\n'), make: () => make('button', { type: 'button', className: 'row', onclick: () => go(c.id) }), fill: (n) => {
      n.classList.toggle('run', c.run)
      n.classList.toggle('done', state === 'Done')
      n.replaceChildren(make('span', { className: 'what', dir: 'auto', textContent: c.title }), make('span', { className: 'time', textContent: time }), ...(place ? [make('span', { className: 'where', dir: 'auto', textContent: place })] : []))
    } })
  }
  if (!found.length && have) {
    const text = asked.length ? 'No chat has these words in its name.' : area === 'work' ? 'No work here yet. Write below what should get done.' : 'No chats here yet. Write below to start one.'
    rows.push({ key: 'none', sign: text, make: () => make('p', { className: 'none' }), fill: (n) => (n.textContent = text) })
  }
  set($('rows'), rows)
  const hint = !host.fromHome && !pc.home && !hintGone && !!have
  if (hint && !$('hint').firstChild) {
    const steps = ['Tap Share in Safari. It may be in the menu beside the address.', 'Tap Add to Home Screen. It may be further down or behind View More.', 'Keep Open as Web App switched on, then tap Add.']
    $('hint').append(make('strong', { textContent: 'Put it on your Home Screen' }), make('ol', {}, ...steps.map((textContent) => make('li', { textContent }))), make('button', { type: 'button', className: 'round', ariaLabel: 'Hide this', onclick: () => { hintGone = true; list() } }, icon('close')))
  }
  $('hint').hidden = !hint
}
function take(r) {
  if (r.chats) {
    // A job that ended while nobody looked at it is marked until its chat is opened.
    const before = new Map(chats.map((c) => [c.id, c.run]))
    for (const c of r.chats) if (before.get(c.id) && !c.run && c.id !== at) news.add(c.id); else if (c.run) news.delete(c.id)
    chats = r.chats
    projects = r.projects
    if (before.has(at) && !chats.some((c) => c.id === at)) closed()
  }
  const worked = pc.busy
  pc = { ...pc, ...r }
  have = r.have
  // Whether the model may be changed depends on what the PC does right now, also while its sheet is open.
  if (worked !== pc.busy && up() && $('sheetTitle').textContent === MODEL) pickModel()
  const mine = chats.find((c) => c.id === at)
  if (mine && !talk.title) talk.title = mine.title
  if (at === null) list()
  dress()
}
async function tick() {
  clearTimeout(poll)
  const turn = ++round
  let next = 0
  try {
    const r = await host.ask('chats', { have }, 15000)
    if (!on || turn !== round) return
    take(r)
    line('')
  } catch (e) {
    if (!on || turn !== round || e.locked) return
    line(e.away ? 'Your PC does not answer. Trying again.' : e.message)
    next = 3000
  }
  poll = setTimeout(tick, next || (up() && pc.busy ? 1500 : at === null ? 5000 : 10000))
}
function line(text) {
  if ($('line').textContent !== text) $('line').textContent = text
  $('line').hidden = !text
}
let fading
function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(fading)
  fading = setTimeout(() => ($('toast').hidden = true), 6000)
}
const slip = (e) => e.locked || toast(e.message)

/** The words that wait for this chat. Back in the message box they wait no longer, and belong to the person alone. */
function draft(chat) {
  const text = drafts.get(chat) || ''
  drafts.delete(chat)
  return text
}

// ---- From the list into a chat and back. The swipe from the edge of the iPhone works too.
function go(to, { way = 'push', still = false } = {}) {
  if (to === at) return
  const box = $('words')
  if (at !== undefined && box.value.trim()) drafts.set(at || '', box.value)
  stop?.()
  at = to
  tries = 0
  low = true
  held = false
  open.clear()
  if (way === 'push') history.pushState({ chat: to, deep: true }, '')
  else if (way === 'replace') history.replaceState({ ...history.state, chat: to }, '')
  $('inside').classList.toggle('still', still)
  $('inside').dataset.at = to === null ? 'list' : 'chat'
  if (to === null) {
    box.value = draft('')
    list()
    arrow()
  } else {
    talk = talks.get(to) || empty(to)
    if (to) {
      talks.delete(to)
      talks.set(to, talk)
      if (talks.size > 8) talks.delete(talks.keys().next().value)
      talk.title ||= chats.find((c) => c.id === to)?.title || ''
      news.delete(to)
      listen()
    } else welcome = greet()
    box.value = draft(to)
    $('flow').had = undefined
    $('flow').replaceChildren()
    paint()
  }
  grow()
  dress()
  void tick()
}
function greet() {
  const h = new Date().getHours(), part = h < 5 ? 'late' : h < 11 ? 'early' : h < 18 ? 'day' : h < 22 ? 'evening' : 'late', pool = [...WELCOME.any, ...WELCOME[part], ...WELCOME[part]].filter((x) => x !== welcome)
  return pool[Math.floor(Math.random() * pool.length)]
}
function back() {
  // Only a step that this page made itself has the list below it.
  if (!history.state?.deep) return go(null, { way: 'replace' })
  leaving = true
  history.back()
}
addEventListener('popstate', (e) => {
  if (!on) return
  shutSheet()
  go(e.state?.chat ?? null, { way: '', still: !leaving })
  leaving = false
})

// ---- One chat, live
function listen() {
  stop?.()
  const chat = at, t = talk
  let mine = true, again
  const end = host.follow(chat, (m) => mine && hear(t, m), (why, lost) => {
    if (!mine || !on) return
    if (lost) return closed()
    if (++tries > 1) line(why || 'Your PC does not answer. Trying again.')
    again = setTimeout(listen, Math.min(8000, 300 * 2 ** tries))
  })
  stop = () => { mine = false; stop = null; clearTimeout(again); end() }
}
/** The open chat was deleted or put away at the PC. */
function closed() {
  toast('This chat is not there any more.')
  go(null, { way: 'replace' })
}
function hear(t, m) {
  if (m.t === 'open') {
    // Older messages that are on the screen already stay, if they join on to the new beginning without a gap.
    const older = [...t.items.values()], cut = older.findIndex((x) => x.id === m.items[0]?.id)
    const items = cut > 0 ? [...older.slice(0, cut), ...m.items] : m.items
    Object.assign(t, { items: new Map(items.map((x) => [x.id, x])), waits: m.waits || [], title: m.title || t.title, mode: m.mode, run: m.run, now: m.now, before: cut > 0 ? t.before : m.before, ready: true })
    // Whatever the PC has taken is in the chat now, or it waits there, or it was answered long ago.
    for (const x of posts.values()) if (x.chat === t.chat && x.state === 'sent') posts.delete(x.req)
    tries = 0
    line('')
  } else if (m.t === 'add') {
    t.items.set(m.item.id, m.item)
    if (m.item.k === 'ask') $('said').textContent = m.item.text
  }
  else if (m.t === 'waits') t.waits = m.items
  else if (m.t === 'text') t.items.set(m.id, { k: 'say', id: m.id, at: t.items.get(m.id)?.at || Date.now(), text: (t.items.get(m.id)?.text || '') + m.add })
  else if (m.t === 'drop') t.items.delete(m.id)
  else if (m.t === 'now') t.now = m.what
  else if (m.t === 'title') t.title = m.title
  else if (m.t === 'mode') t.mode = m.mode
  else if (m.t === 'run') {
    if (t.run !== m.on) $('said').textContent = m.on ? 'Working' : 'Done'
    t.run = m.on
    t.now = ''
  }
  for (const x of m.t === 'open' ? [...m.items, ...t.waits] : m.t === 'add' ? [m.item] : m.t === 'waits' ? t.waits : []) if (x.req) posts.delete(x.req)
  if (!resting) frame ||= requestAnimationFrame(paint)
}
async function older() {
  const t = talk, b = $('older'), s = $('chatScroll')
  if (t.before === undefined || b.disabled) return
  b.disabled = true
  try {
    const r = await host.ask('older', { chat: t.chat, before: t.before })
    if (talk !== t) return
    t.before = r.before
    t.items = new Map([...r.items.map((x) => [x.id, x]), ...t.items])
    const rest = s.scrollHeight - s.scrollTop
    paint()
    s.scrollTop = s.scrollHeight - rest
  } catch (e) { slip(e) } finally { b.disabled = false }
}

// ---- The messages, one below the other
const LONG = 700
const rowsOf = {
  time: (x) => ({ key: 'w' + x.id, sign: full(x.at), make: () => make('p', { className: 'when' }), fill: (n) => (n.textContent = full(x.at)) }),
  you: (x) => ({
    key: x.id, sign: [x.text, x.files, x.state, x.note, !!x.back].join('\n'), make: () => make('div', { className: 'you' }), fill: (n) => {
      const text = make('p', { dir: 'auto', textContent: x.text })
      const whole = open.has(x.id) || (x.text.length < LONG && x.text.split('\n').length < 14)
      if (!whole) text.className = 'cut'
      n.classList.toggle('fail', x.state === 'fail')
      n.replaceChildren(...(x.text ? [text] : []))
      if (!whole) n.append(make('button', { type: 'button', textContent: 'Show all', onclick: (e) => { open.add(x.id); text.className = ''; e.target.remove() } }))
      if (x.files) n.append(make('small', { textContent: x.files === 1 ? 'With one file' : 'With ' + x.files + ' files' }))
      if (x.note) n.append(make('small', { textContent: x.note }))
      if (x.back) n.append(make('button', { type: 'button', textContent: 'Take back', onclick: x.back }))
      if (x.state === 'fail') n.append(make('button', { type: 'button', textContent: 'Send again', onclick: () => void post(x) }))
    },
  }),
  say: (x, going, ends) => ({
    key: x.id, sign: x.text + going + ends, make: () => make('div', { className: 'say' }, make('div')), fill: (n) => {
      draw(n.firstChild, x.text, going)
      if (ends && !n.lastChild.classList.contains('copy')) n.append(copier(() => x.text, 'Copy this answer'))
      else if (!ends && n.lastChild.classList.contains('copy')) n.lastChild.remove()
    },
  }),
  // The PC waits for a yes or for an answer, and nothing goes on without it.
  ask: (x) => ({ key: x.id, sign: x.text + '\n' + x.about, make: () => make('div', { className: 'ask' }), fill: (n) => {
    n.replaceChildren(make('strong', { dir: 'auto', textContent: x.text }), ...(x.about ? [make('p', { dir: 'auto', className: x.code ? 'run' : '', textContent: x.about })] : []), make('small', { textContent: 'Answer this at your PC.' }))
  } }),
  end: (x) => ({ key: x.id, sign: x.text, make: () => make('p', { className: 'end' }), fill: (n) => (n.textContent = x.text) }),
  steps: (g) => ({ key: 's' + g[0].id, sign: g.map((s) => s.id + s.state + s.title + s.detail).join() + open.has(g[0].id), make: () => make('div', { className: 'steps' }), fill: (n) => steps(n, g) }),
  now: (text) => ({ key: 'now', sign: text, make: () => make('p', { className: 'now' }, drawing('think'), make('span')), fill: (n) => (n.lastChild.textContent = text) }),
}
function drawing(kind) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), [a = 'M10 3.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13z', b, c] = drawings[kind] || drawings.tool || []
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('class', 'draw')
  svg.setAttribute('aria-hidden', 'true')
  const part = (tag, name, props) => { const p = document.createElementNS(NS, tag); p.setAttribute('class', name); for (const [k, v] of Object.entries(props)) p.setAttribute(k, v); svg.append(p) }
  part('path', 'a', { d: a })
  if (b) part('path', 'b', { d: b })
  if (c) part('circle', 'c', { cx: c[0], cy: c[1], r: c[2] })
  return svg
}
const step = (s) => make('li', { className: s.state }, drawing(s.kind), make('span', {}, make('b', { textContent: s.title }), ...(s.detail ? [' ', make('i', { dir: 'auto', textContent: s.detail })] : [])))
// Three steps and more are folded together. The one that runs stays in sight.
function steps(n, g) {
  const id = g[0].id, whole = open.has(id), runs = g.at(-1).state === 'run', bad = g.filter((s) => s.state === 'bad').length
  if (g.length < 3) return n.replaceChildren(make('ul', {}, ...g.map(step)))
  const past = runs ? g.slice(0, -1) : g, kinds = [...new Set(past.map((s) => s.kind))].slice(0, 4)
  const b = make('button', { type: 'button', ariaExpanded: String(whole), onclick: () => { whole ? open.delete(id) : open.add(id); paint() } }, ...kinds.map(drawing), make('span', { textContent: past.length + (past.length === 1 ? ' step' : ' steps') + (bad ? ', ' + bad + ' failed' : '') }), icon('down'))
  n.replaceChildren(b, ...(whole || runs ? [make('ul', {}, ...(whole ? g : g.slice(-1)).map(step))] : []))
}
const AFTER = 'Comes after the answer that is being written'
const DOING = { think: 'Thinking', write: 'Writing', step: 'Choosing the next step', sum: 'Summing up this chat to make room' }
function paint() {
  cancelAnimationFrame(frame)
  frame = 0
  if (!on || at === null) return
  // The card with a question stands for the step that waits for its answer. That one does not run yet.
  const t = talk, rows = [], s = $('chatScroll'), all = [...t.items.values()].filter((x, i, list) => !(x.state === 'run' && list[i + 1]?.k === 'ask')), end = all.at(-1), full = locked()
  // A message is on the screen as soon as it was sent, long before the PC has begun with it. The ones that wait come last.
  const later = [], place = (x, on) => (on ? all : later).push(x)
  for (const w of t.waits) place({ ...w, k: 'you', id: 'p' + (w.req || w.id), ...(!w.on && { note: t.run ? AFTER : 'Waits until you send the next message', ...(!full && !w.files && { back: () => void recall(w) }) }) }, w.on)
  for (const x of posts.values()) if (x.chat === at) place(x.state !== 'fail' && t.run ? { ...x, note: AFTER } : x, x.state !== 'fail' && !t.run)
  let before = 0
  for (let i = 0; i < all.length; i++) {
    const x = all[i]
    if (x.k === 'you' && x.at - before > HOUR) rows.push(rowsOf.time(x))
    before = x.at || before
    if (x.k === 'step') {
      const g = [x]
      while (all[i + 1]?.k === 'step') g.push(all[++i])
      rows.push(rowsOf.steps(g))
    } else if (x.k === 'say') {
      const next = all[i + 1]
      rows.push(rowsOf.say(x, t.run && !next, next ? !['say', 'step', 'ask'].includes(next.k) : !t.run))
    } else rows.push(rowsOf[x.k](x))
  }
  if (works() && end?.k !== 'ask' && !(end?.k === 'step' && end.state === 'run') && !(end?.k === 'say' && t.now === 'write')) rows.push(rowsOf.now(DOING[t.now] || (pc.loaded === false && /^(?:Load|Check|Choos)/.test(pc.phase || '') ? pc.phase : 'Reading')))
  else if (at && !t.ready && !all.length) rows.push(rowsOf.now('Opening the chat'))
  rows.push(...later.map(rowsOf.you))
  set($('flow'), rows)
  $('welcome').textContent = at === '' && !rows.length ? welcome : ''
  $('name').textContent = t.title || (at === '' ? '' : 'New chat')
  $('older').hidden = t.before === undefined
  dress()
  follow()
}
// The newest line stays in sight, unless the person reads further up or has a finger on the screen.
function follow() {
  const s = $('chatScroll'), hello = $('welcome'), turn = turning()
  // What the page moves by itself does not count as the person going up.
  if (low && !held) { s.scrollTop = s.scrollHeight; was = s.scrollTop }
  else if (turn && spot?.n.isConnected) { const r = spot.n.getBoundingClientRect(); s.scrollTop += r.top + spot.part * r.height + spot.gap - edge(); was = s.scrollTop }
  // A long text and the keyboard may leave no room for the greeting.
  hello.classList.toggle('tight', hello.scrollHeight > hello.clientHeight)
  arrow()
}
/**
 * Lines get longer or shorter when the phone is turned, so the same number is another place then. What stands below the head is
 * remembered instead, and how much of it has gone by. iOS moves the lines by itself for a moment after a turn, too, and tells the
 * page about the turn only when it is over. So the page looks at its width by itself.
 */
let turned = -1e4, across = 0, spot = null, settle
function turning() {
  const now = document.documentElement.clientWidth
  if (now !== across) [across, turned] = [now, across ? performance.now() : turned]
  return !held && performance.now() - turned < 1000
}
const edge = () => { const s = $('chatScroll'); return s.getBoundingClientRect().top + parseFloat(getComputedStyle(s).scrollPaddingTop) }
function seen() {
  const y = edge()
  let n = $('flow'), r
  for (;;) {
    const next = [...n.children].find((c) => (r = c.getBoundingClientRect()).height && r.bottom > y)
    if (!next || getComputedStyle(next).display === 'inline') break
    n = next
    if (r.top > y) break
  }
  r = n.getBoundingClientRect()
  return n === $('flow') ? null : { n, part: Math.max(0, y - r.top) / r.height, gap: Math.min(0, y - r.top) }
}
const under = () => { const s = $('chatScroll'); return s.scrollHeight - s.scrollTop - s.clientHeight }
/** The way back to the newest line. The list has none, also while the chat below it still moves. */
const arrow = () => ($('down').hidden = at === null || under() < 240)
/**
 * A finger is on the chat. As long as it rests, nothing new is drawn, so nothing moves away under a tap. The events of a finger
 * go to what it touched first, even when that is not in the page any more, so they are heard there.
 */
function touch({ target, touches: [{ clientX, clientY }] }) {
  const over = new AbortController(), when = (name, fn) => target.addEventListener(name, fn, { passive: true, signal: over.signal })
  held = true
  turned = -1e4
  rest(1000)
  when('touchmove', ({ touches: [t] }) => resting && Math.hypot(t.clientX - clientX, t.clientY - clientY) > 8 && rest(0))
  // The click comes right after the finger has left.
  for (const name of ['touchend', 'touchcancel']) when(name, () => { over.abort(); held = false; rest(100) })
}
/** Draws again after this time. What the person does in the meantime is drawn at once. */
function rest(ms) {
  cancelAnimationFrame(frame)
  clearTimeout(resting)
  resting = ms && setTimeout(rest, ms, 0)
  frame = ms ? 0 : requestAnimationFrame(paint)
}

// ---- The message box
// The model that answers. With Auto it is the one that the PC has picked.
const running = () => pc.models.find((m) => m.id === (pc.model === 'auto' ? pc.actual : pc.model))
const works = () => at !== null && (talk.run || talk.waits.some((w) => w.on) || [...posts.values()].some((x) => x.chat === at && x.state !== 'fail'))
// In a chat with Full access this phone only watches.
const locked = () => !!at && talk.ready && talk.mode !== 'ask' && talk.mode !== 'auto'
function dress() {
  const mode = at ? talk.mode || 'ask' : first.mode, full = locked(), text = !!$('words').value.trim(), runs = works()
  const put = (id, words) => { const n = $(id).querySelector('span'); if (n.textContent !== words) n.textContent = words }
  put('mode', MODES[mode]?.[0] || 'Own rules')
  put('model', running()?.label || 'Auto model')
  put('level', pc.levels[pc.level] || '')
  $('model').hidden = !pc.models.length
  $('level').hidden = !pc.levels.length
  $('project').hidden = at !== '' || area !== 'work' || projects.length < 2 || posts.size > 0
  put('project', (projects.find((p) => p.id === first.project) || projects[0])?.title || '')
  $('full').hidden = !full
  $('full').firstElementChild.textContent = mode === 'full' ? 'This chat has Full access. From your iPhone you can watch it and stop it. To write here, switch it to Ask.' : 'This chat has rules of its own. From your iPhone you can watch it and stop it. To write here, switch it to Ask.'
  const halt = runs && !text
  $('box').hidden = full
  $('halt').hidden = !runs
  $('halt').disabled = $('send').dataset.busy === '1'
  $('inside').classList.toggle('lit', runs || at === '')
  $('words').placeholder = at === null ? 'Start a new chat' : at === '' ? (area === 'work' ? 'What should get done?' : 'Ask anything') : runs ? 'Write the next message' : 'Reply'
  $('send').ariaLabel = halt ? 'Stop' : 'Send'
  $('send').classList.toggle('halt', halt)
  $('send').querySelector('use').setAttribute('href', halt ? '#i-stop' : '#i-send')
  $('send').disabled = halt ? !at || $('send').dataset.busy === '1' : !text
}
function grow() {
  const box = $('words')
  box.style.height = 'auto'
  box.style.height = box.scrollHeight + 'px'
  box.classList.toggle('long', box.scrollHeight > box.clientHeight)
}
function submit() {
  const box = $('words'), text = box.value.trim()
  if (!text) return works() && at ? halt() : undefined
  if (at === null) go('')
  const x = { k: 'you', id: 'p' + crypto.randomUUID(), at: Date.now(), text, chat: at, state: 'go', mode: first.mode, area, project: (projects.find((p) => p.id === first.project) || projects[0])?.id }
  x.req = x.id.slice(1)
  box.value = ''
  grow()
  // The keyboard goes away, so there is room for the answer.
  box.blur()
  low = true
  void post(x)
}
async function post(x) {
  Object.assign(x, { state: 'go', note: '' })
  posts.set(x.req, x)
  paint()
  try {
    // Every message has a number of its own, so the PC takes it once, however often it arrives.
    const body = { text: x.text, req: x.req, ...(x.chat ? { chat: x.chat } : { mode: x.mode, area: x.area, ...(x.area === 'work' && x.project && { project: x.project }) }) }
    let r
    for (let go = 0; !r; go++) try { r = await host.ask('send', body, 30000) } catch (e) {
      if (!e.away || go > 3 || !on) throw e
      await pause(800 * 2 ** go)
      // The PC has it already. Only its answer got lost.
      if (posts.get(x.req) !== x) return
    }
    x.state = 'sent'
    if (!x.chat) {
      const here = at === '' && talk.chat === ''
      x.chat = r.chat
      if (here) {
        // The new chat has a name now. The screen stays as it is, and the answer comes in.
        talk.chat = r.chat
        talk.mode = x.mode
        talks.set(r.chat, talk)
        at = r.chat
        history.replaceState({ ...history.state, chat: at }, '')
        listen()
      }
      void tick()
    }
  } catch (e) {
    // The page is locked. The words are not lost, they are in the message box again after Face ID.
    if (e.locked || !on) { posts.delete(x.req); return keep(x.chat, x.text) }
    Object.assign(x, { state: 'fail', note: e.away ? 'Your PC did not answer.' : e.message })
  }
  paint()
}
/** Words that go back into the message box of their chat, in front of what is there already. */
function keep(chat, text) {
  const box = $('words'), here = on && (at || '') === chat, both = [text, here ? box.value.trim() : drafts.get(chat)].filter(Boolean).join('\n\n')
  if (!here) return drafts.set(chat, both)
  box.value = both
  grow()
  dress()
}
async function recall(w) {
  const chat = at
  try { await host.ask('back', { chat, id: w.id }) } catch (e) { return slip(e) }
  keep(chat, w.text)
}
async function halt() {
  $('send').dataset.busy = '1'
  dress()
  try { await host.ask('stop', { chat: at }) } catch (e) { slip(e) }
  $('send').dataset.busy = ''
  dress()
}

// ---- Choices come up from below, where the thumb is
let soon = false
const up = () => soon || $('sheet').open
function sheet(title, ...parts) {
  $('words').blur()
  $('sheetTitle').textContent = title
  $('sheetBody').replaceChildren(...parts)
  if (up()) return
  soon = true
  strip(() => { if (soon) $('sheet').showModal(); soon = false })
}
const shutSheet = () => { soon = false; $('sheet').close() }
/**
 * On the Home Screen iOS blurs the place under the clock, and the upper part of the title row with it. It leaves that where
 * something is fixed to the upper edge that is as wide as the screen and more than 10 pixels high, and takes the colour of it
 * for the place under the clock. It would keep this colour when a sheet darkens the page or the phone changes to its dark
 * look, so the strip is taken away for a moment before that.
 */
function strip(then) {
  const back = () => ($('strip').hidden = !on || !host.fromHome || up())
  if ($('strip').hidden) return then?.(), back()
  $('strip').hidden = true
  requestAnimationFrame(() => requestAnimationFrame(() => { then?.(); back() }))
}
function choices(label, list, now, pick) {
  return make('div', { className: 'choices', role: 'radiogroup', ariaLabel: label }, ...list.map(([id, name, hint, off]) => make('button', { type: 'button', role: 'radio', ariaChecked: String(id === now), disabled: !!off, onclick: () => { shutSheet(); if (id !== now) pick(id) } }, make('span', {}, make('b', { textContent: name }), ...(hint ? [make('small', { textContent: hint })] : [])), ...(id === now ? [icon('check')] : []))))
}
const note = (textContent) => make('p', { className: 'note', textContent })
function pickMode() {
  const now = at ? talk.mode : first.mode
  sheet('What it may do by itself', choices('Mode', [['ask', ...MODES.ask], ['auto', ...MODES.auto], ['full', ...MODES.full, true]], now, setMode))
}
function setMode(mode) {
  if (!at) { first.mode = mode; kept.set('mode', mode); return dress() }
  const t = talk
  host.ask('mode', { chat: at, mode }, 15000).then(() => { t.mode = mode; dress() }, slip)
}
const MODEL = 'Model'
function pickModel() {
  const off = pc.busy, fresh = !up()
  const change = (model) => host.ask('model', { model }, 20000).then((r) => { pc = { ...pc, ...r }; dress(); void tick() }, slip)
  sheet(MODEL, choices(MODEL, [['auto', 'Auto', 'The best fit for your PC' + (pc.model === 'auto' && running() ? ', now ' + running().label : ''), off], ...pc.models.map((m) => [m.id, m.label, m.hint, off])], pc.model, change), note(off ? 'Your PC is working. When the answer is done, you can change the model.' : 'This changes it for all chats on your PC. Loading another model takes a moment.'))
  if (fresh) void tick()
}
function pickLevel() {
  sheet('How long it thinks', choices('Thinking', pc.levels.map((name, i) => [i, name, HINTS[i]]), pc.level, (level) => host.ask('level', { level }).then((r) => { pc = { ...pc, ...r }; dress() }, slip)), note('This changes it for all chats on your PC.'))
}
function pickProject() {
  sheet('Project', choices('Project', projects.map((p) => [p.id, p.title]), first.project || projects[0]?.id, (id) => { first.project = id; dress() }))
}
function menu() {
  const name = location.hostname.split('.')[0]
  sheet('FinalCommand on ' + name, note('Your chats stay on your PC. This iPhone only shows them.'), make('div', { className: 'choices' },
    make('button', { type: 'button', onclick: () => { shutSheet(); host.lock() } }, make('span', {}, make('b', { textContent: 'Lock now' }))),
    make('button', { type: 'button', className: 'red', onclick: () => sheet('Sign out this iPhone?', note('To connect it again, you need to scan a new code at your PC.'), make('div', { className: 'pair' }, make('button', { type: 'button', textContent: 'Cancel', onclick: shutSheet }), make('button', { type: 'button', className: 'red', textContent: 'Sign out', onclick: () => { shutSheet(); host.leave().catch(slip) } }))) }, make('span', {}, make('b', { textContent: 'Sign out this iPhone' })))))
}

// ---- The keyboard lies on top of the page. What is left of it above the keyboard is measured here, and the head, the newest
// lines and the message box share that place. An app on the Home Screen keeps its size below the keyboard. Safari may make the
// page smaller by itself and push it up as well. So the height without a keyboard is remembered, and what can be seen counts.
// A keyboard from outside brings only a narrow bar. It covers the lowest 68 points, and often iOS says nothing about it.
const view = window.visualViewport, BAR = 68
let tall = 0, wide = 0, room = '', since = 0, glide
const writes = () => !!document.activeElement?.matches('textarea, input')
function fit() {
  const box = $('inside'), root = document.documentElement
  if (!view || view.scale > 1.02) return
  if (wide && root.clientWidth !== wide) turned = performance.now()
  // Without a keyboard the height is learnt anew each time. A phone that is turned tells a wrong one for a moment.
  if (root.clientWidth !== wide || !(writes() || room)) [wide, tall] = [root.clientWidth, 0]
  tall = Math.max(tall, root.clientHeight, view.height)
  since = writes() ? since || performance.now() : 0
  const told = tall - view.height > 1 || view.pageTop > 1, bar = !told && host.fromHome && performance.now() - since > 1000
  const over = writes() && (told || bar), high = bar ? tall - BAR : view.height
  if (!over && view.pageTop > 0) scrollTo(0, 0)
  box.style.top = over ? view.pageTop + 'px' : ''
  const now = over ? high + 'px' : ''
  if (now === room) return
  const from = box.offsetHeight, lists = [$('listScroll'), $('chatScroll')], places = lists.map((s) => s.scrollTop)
  // A keyboard that comes back while the page still moves is measured without that movement.
  glide?.cancel()
  box.style.height = room = now
  box.style.setProperty('--room', now)
  box.classList.toggle('keys', over)
  box.classList.toggle('slim', over && high < 240)
  grow()
  const to = box.offsetHeight
  if (!from || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  // The keyboard takes a moment to come and to go, and the message box goes along with it.
  glide = box.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' })
  // To measure the end the lists were as tall as there, and a taller list has less to scroll. They go on where they were.
  lists.forEach((s, i) => (s.scrollTop = places[i]))
}
/** Safari would push the whole page up to show a box that gets the keyboard. The page makes room by itself, so nothing has to move. */
const type = (box) => box.focus({ preventScroll: true })

let bound = false
function bind() {
  if (bound) return
  bound = true
  const box = $('words')
  for (const b of $('areas').children) b.onclick = () => { area = b.dataset.area; kept.set('area', area); $('listScroll').scrollTop = 0; list(); dress() }
  $('query').oninput = list
  $('more').onclick = menu
  $('back').onclick = back
  $('new').onclick = () => { go('', { way: at === null ? 'push' : 'replace' }); type(box) }
  $('older').onclick = older
  $('down').onclick = () => { low = true; $('chatScroll').scrollTo({ top: $('chatScroll').scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }
  $('mode').onclick = pickMode
  $('model').onclick = pickModel
  $('level').onclick = pickLevel
  $('project').onclick = pickProject
  $('useAsk').onclick = () => setMode('ask')
  $('halt').onclick = halt
  $('shut').onclick = shutSheet
  $('sheet').onclick = (e) => e.target === $('sheet') && shutSheet()
  $('sheet').onclose = () => strip()
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => strip())
  box.oninput = () => { grow(); dress() }
  // The box on the list starts a new chat. It stays where it is, so the keyboard stays too.
  box.onfocus = () => at === null && go('')
  box.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() } }
  $('box').onsubmit = (e) => { e.preventDefault(); submit() }
  $('inside').addEventListener('mousedown', (e) => { if (e.target.matches('textarea, input') && e.target !== document.activeElement) { e.preventDefault(); type(e.target) } })
  // A tap on a button down there does not close the keyboard first, which would move the button away.
  for (const name of ['pointerdown', 'mousedown']) $('below').addEventListener(name, (e) => e.target.closest('button') && e.preventDefault())
  const s = $('chatScroll')
  s.addEventListener('scroll', () => {
    if (turning()) return follow()
    // On the way down to the newest line more of the answer comes in. Only who goes up again leaves it.
    low = under() < 60 || (low && s.scrollTop >= was)
    was = s.scrollTop
    clearTimeout(settle)
    settle = setTimeout(() => turning() || (spot = low ? null : seen()), 100)
    arrow()
    if (s.scrollTop < 30 && talk.ready && !low) void older()
  }, { passive: true })
  s.addEventListener('touchstart', touch, { passive: true })
  // The lists end above the message box, however high it is, and the newest line stays above it.
  const sizes = new ResizeObserver(() => { $('inside').style.setProperty('--below', $('below').offsetHeight + 'px'); follow() })
  for (const id of ['below', 'chatScroll']) sizes.observe($(id), { box: 'border-box' })
  // The person may turn the phone, or make all letters larger or smaller, while the page is open.
  const lines = new ResizeObserver(() => requestAnimationFrame(() => { grow(); follow() }))
  for (const id of ['said', 'words']) lines.observe($(id))
  for (const name of ['resize', 'scroll']) view?.addEventListener(name, fit)
  for (const name of ['focusin', 'focusout', 'resize', 'scroll']) addEventListener(name, fit)
  fit()
  // Not every change is told, for example the narrow bar that comes with a keyboard from outside.
  setInterval(() => on && writes() && fit(), 400)
  fetch('/steps.json').then((r) => r.json()).then((d) => { drawings = d; if (on) paint() }, () => {})
}

/** Shows everything. After a lock the person is back where they were. */
export function enter(given) {
  host = given
  bind()
  on = true
  $('inside').hidden = false
  strip()
  const to = history.state?.chat ?? null
  at = undefined
  go(to, { way: '', still: true })
}
/** Takes everything off the screen and out of the memory. Only what the person has typed and not sent yet waits here. */
export function leave() {
  if (!on) return
  if ($('words').value.trim()) drafts.set(at || '', $('words').value)
  on = false
  stop?.()
  clearTimeout(poll)
  round++
  shutSheet()
  $('words').blur()
  $('words').value = $('query').value = ''
  $('inside').hidden = $('strip').hidden = true
  for (const id of ['rows', 'flow']) { $(id).had = undefined; $(id).replaceChildren() }
  for (const id of ['name', 'welcome', 'said', 'toast', 'line']) $(id).textContent = ''
  for (const x of [...posts.values()]) {
    if (x.state === 'fail') keep(x.chat, x.text)
    // What is on its way right now goes on, and is on the screen again after Face ID.
    if (x.state !== 'go') posts.delete(x.req)
  }
  chats = projects = []
  have = ''
  talk = empty()
  for (const m of [talks, news, open]) m.clear()
}
/** The page is in front again, or it is not. In the background nothing is loaded. */
export function wake() {
  if (!on) return
  tries = 0
  void tick()
  if (at) listen()
}
export function sleep() {
  if (!on) return
  clearTimeout(poll)
  round++
  stop?.()
  // A keyboard from outside only has a narrow bar. When the page is back, iOS lays it over the message box and says nothing.
  if (writes() && tall - view.height < 120) document.activeElement.blur()
}
/** Whether nothing would be lost if the page loaded anew right now. Words that wait for the next Face ID would be. */
export const quiet = () => !drafts.size && !posts.size && (!on || (!$('words').value.trim() && !up() && document.activeElement !== $('words')))
