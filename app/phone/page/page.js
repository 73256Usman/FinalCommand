// The page on the phone: Face ID in front, the chats behind it. It keeps no chat and no password. What it shows comes
// from the PC, over the private network of the person, and it is gone when the page locks or closes.
import { version } from './version.js'
import * as inside from './inside.js'
const $ = (id) => document.getElementById(id)
const b64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
// The icon on the Home Screen opens the page without the bars of Safari.
const fromHome = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const UNUSED = 'It was locked because nobody used it for a while.', ANEW = 'FinalCommand was started again on your PC, or half a day has passed.'
// One half of the sign-in. The other one is a cookie that no script can read, not even this one.
let half = sessionStorage.getItem('half') || ''
// What is on the screen: start, pair, stranger, away, locked or inside.
let screen = 'start', idle = 5 * 60000, used = 0, told = 0, newer = '', signing, retry
// Whether the PC has taken this sign-in at least once.
let taken = false

// ---- Asking the PC
const sent = (body, signal) => ({ method: 'POST', cache: 'no-store', credentials: 'same-origin', signal, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-finalcommand': '1', ...(half && { 'x-finalcommand-key': half }) } })
async function heard(res, key) {
  // The app on the PC may be newer than this page. Each new one is fetched once, so the page never turns in a circle.
  const other = res.headers.get('x-finalcommand-page')
  if (other && other !== version && other !== sessionStorage.getItem('tried')) newer = other
  if (res.ok) return void (taken ||= key === half)
  const said = await res.json().catch(() => ({}))
  // A late answer to the sign-in before this one says nothing about the new one. Whoever asked may ask again.
  const late = said.locked && key !== half
  if (said.locked && !late) fell()
  throw Object.assign(Error(said.error || 'Your PC does not answer.'), { status: res.status, locked: !!said.locked && !late, lost: !!said.lost, away: late || (res.status >= 500 && !said.error) })
}
async function ask(name, body = {}, wait = 20000) {
  const key = half
  let res
  try { res = await fetch('/api/' + name, sent(body, AbortSignal.timeout(wait))) } catch { throw Object.assign(Error('Your PC does not answer.'), { away: true }) }
  await heard(res, key)
  return res.json().catch(() => { throw Object.assign(Error('Your PC does not answer.'), { away: true }) })
}
/** One chat, line by line, until one side ends it. Gives back what ends it. `over` hears why, and if the chat is gone. */
function follow(chat, on, over) {
  const line = new AbortController(), key = half
  let ended = false, watch
  // The PC sends a sign of life every 15 seconds. Without one the way to it is gone, even if nobody said so.
  const alive = () => { clearTimeout(watch); watch = setTimeout(() => line.abort(), 40000) }
  void (async () => {
    let why = '', lost = false
    try {
      alive()
      const res = await fetch('/api/chat', sent({ chat }, line.signal))
      await heard(res, key)
      const reader = res.body.getReader(), text = new TextDecoder()
      for (let rest = ''; ; ) {
        const { done, value } = await reader.read()
        if (done || ended) break
        alive()
        const lines = (rest + text.decode(value, { stream: true })).split('\n')
        rest = lines.pop()
        for (const l of lines) {
          if (!l || ended) continue
          const m = JSON.parse(l)
          if (m.t === 'locked') return fell()
          if (m.t !== 'over') on(m)
          else if (m.lost) lost = true
        }
      }
    } catch (e) { why = e.status ? e.message : ''; lost = !!e.lost } finally { clearTimeout(watch) }
    if (!ended) over(why, lost)
  })()
  return () => { ended = true; clearTimeout(watch); line.abort() }
}

// ---- One screen at a time
function gate(name, { title = 'FinalCommand', text = '', number = 0, go, other, busy = false, slip = '' }) {
  screen = name
  clearTimeout(retry)
  inside.leave()
  $('gate').hidden = false
  document.body.classList.remove('away')
  document.body.classList.toggle('busy', busy)
  if ($('title').textContent !== title || $('text').textContent !== text) {
    $('gate').classList.remove('new')
    void $('gate').offsetWidth
    $('gate').classList.add('new')
  }
  $('title').textContent = title
  $('text').textContent = text
  $('slip').textContent = slip
  $('number').hidden = !number
  $('number').textContent = number || ''
  for (const [id, x] of [['go', go], ['other', other]]) {
    const b = $(id)
    b.hidden = !x
    b.textContent = x?.[0] || ''
    b.disabled = false
    // A second tap while something runs does nothing.
    b.onclick = x && (async () => {
      $('go').disabled = $('other').disabled = true
      $('slip').textContent = ''
      try { await x[1]() } catch (e) { $('slip').textContent = words(e) } finally { $('go').disabled = $('other').disabled = false }
    })
  }
}
const words = (e) => (e.name === 'AbortError' ? '' : e.name === 'NotAllowedError' ? 'Face ID was not finished. Try again.' : e.name === 'SecurityError' || e.name === 'NotSupportedError' ? 'This browser cannot use Face ID here. Open the page in Safari.' : e.message)
const stranger = () => gate('stranger', { title: 'Not connected yet', text: 'On your PC, open FinalCommand, then Settings and Phone. Scan the code there with the camera of this iPhone.', other: ['Try again', start] })
function away() {
  gate('away', { title: 'Your PC does not answer', text: 'It is switched off or asleep, FinalCommand is closed there, or Tailscale is off on this iPhone. Settings, Phone on your PC can keep it within reach.', go: ['Try again', start] })
  // It goes on by itself as soon as the PC is there. Nothing moves on the screen until then.
  retry = setTimeout(() => document.hidden || start(true), 4000)
}
function locked(slip = '') {
  signing?.abort()
  half = ''
  sessionStorage.removeItem('half')
  gate('locked', { text: 'Locked. Your chats stay on your PC.', go: ['Open with Face ID', open], slip })
}
/** The PC has locked the page: nobody used it, FinalCommand was started again, or this iPhone was signed out there. */
function fell() {
  if (screen !== 'inside') return
  // The PC hears of a touch up to 30 seconds late.
  locked(!taken ? 'Safari did not keep the sign-in. Allow cookies in the settings of Safari.' : Date.now() - used > idle - 35000 ? UNUSED : ANEW)
  // It says goodbye like this too when FinalCommand is closed there.
  ask('state').then((now) => now.paired || screen !== 'locked' || stranger(), () => screen === 'locked' && !signing && away())
}

// ---- Face ID
/** The PC gives a question to this iPhone and keeps what it is about. The answer counts for exactly that, and once. */
async function prove(begin, finish, body) {
  // iOS may leave a question open that nobody sees any more. The new one takes its place.
  signing?.abort()
  const mine = (signing = new AbortController())
  try {
    const q = await ask(begin, body)
    mine.signal.throwIfAborted()
    const c = await navigator.credentials.get({ signal: mine.signal, publicKey: { challenge: bytes(q.challenge), rpId: q.site, allowCredentials: [{ type: 'public-key', id: bytes(q.key), transports: ['internal'] }], userVerification: 'required', timeout: 110000 } })
    const { clientDataJSON, authenticatorData, signature } = c.response
    return await ask(finish, { ...body, passkey: { id: c.id, response: { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authenticatorData), signature: b64(signature) } } }, 30000)
  } finally {
    if (signing === mine) signing = null
  }
}
async function open() {
  entered(await prove('open/begin', 'open/finish', { home: fromHome }))
}
/** A yes that needs the face of the person each time. */
const face = (name, body) => prove(name, name, body).catch((e) => { throw Object.assign(Error(words(e)), { locked: e.locked, away: e.away }) })
function entered(r) {
  half = r.half
  taken = false
  idle = r.idle || idle
  sessionStorage.setItem('half', half)
  enter()
}
function enter() {
  used = told = Date.now()
  screen = 'inside'
  document.body.classList.remove('busy')
  $('gate').hidden = true
  inside.enter({ ask, face, follow, lock, leave, fromHome })
  navigator.serviceWorker?.register(rule ? rule.createScriptURL('/worker.js') : '/worker.js', { updateViaCache: 'none' }).catch(() => {})
}
// The only address that this page ever hands to the browser as a script.
const rule = globalThis.trustedTypes?.createPolicy('page', { createScriptURL: (place) => (place === '/worker.js' ? place : '') })
function lock(slip) {
  void ask('lock').catch(() => {})
  locked(slip)
}
/** Signs this iPhone out for good, and nothing of the page stays on it. */
async function leave() {
  await ask('leave')
  const cleared = [...((await navigator.serviceWorker?.getRegistrations().catch(() => [])) || []).map((r) => r.unregister()), globalThis.caches?.delete('page')]
  await Promise.allSettled(cleared)
  localStorage.clear()
  sessionStorage.clear()
  location.replace('/')
}

// ---- Connecting this phone, with the code that the PC shows
async function pair(code) {
  gate('pair', { title: 'Connect this iPhone', text: 'One moment.', busy: true })
  let p
  try { p = await ask('pair/begin', { code }) } catch (e) { return e.away ? away() : gate('pair', { title: 'This did not work', text: e.message }) }
  gate('pair', {
    title: 'Connect this iPhone', text: 'It opens FinalCommand on “' + p.pc + '”. Face ID makes a key that never leaves your Apple devices.',
    go: ['Go on with Face ID', async () => {
      if (!window.PublicKeyCredential) throw Error('This browser cannot use Face ID here. Open the page in Safari.')
      const name = 'FinalCommand on ' + p.pc
      const c = await navigator.credentials.create({ publicKey: {
        challenge: bytes(p.challenge), rp: { id: p.site, name: 'FinalCommand' }, user: { id: bytes(p.user), name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' }, attestation: 'none', timeout: 110000,
      } })
      try {
        await ask('pair/finish', { ticket: p.ticket, passkey: { id: c.id, response: { clientDataJSON: b64(c.response.clientDataJSON), attestationObject: b64(c.response.attestationObject) } } })
      } catch (e) {
        // The question of the PC counts once. The code gives a new one, as long as it is on the screen there.
        if (e.away) throw e
        return pair(code)
      }
      gate('pair', { title: 'Now look at your PC', text: 'Press Allow there if it shows the same number.', number: p.number, busy: true })
      void waiting(p.ticket)
    }],
  })
}
async function waiting(ticket) {
  for (;;) {
    await pause(1000)
    let r
    try { r = await ask('pair/wait', { ticket }) } catch (e) {
      if (e.away) continue
      // The yes may have come while this phone had no reception. Then it is connected, and only has to be opened.
      const now = await ask('state').catch(() => ({}))
      return now.paired ? locked() : gate('pair', { title: 'This did not work', text: e.message })
    }
    if (r.half) return entered(r)
    if (r.no) return gate('pair', { title: 'Not connected', text: r.why || 'You said no at your PC. Nothing was changed.' })
  }
}

// ---- Who is in front of it
function use() {
  if (screen !== 'inside') return
  used = Date.now()
  if (used - told < 30000) return
  told = used
  ask('touch').catch(() => {})
}
for (const name of ['pointerdown', 'keydown', 'input']) addEventListener(name, use, { passive: true, capture: true })
// Safari shows that a button is pressed only on a page that listens for fingers.
addEventListener('touchstart', () => {}, { passive: true })
// Before the phone makes its small picture of the open apps, a plain sheet lies over the chats.
const cover = (on) => document.body.classList.toggle('away', on && screen === 'inside')
const old = () => screen === 'inside' && Date.now() - used > idle
function seen() {
  if (document.hidden) { cover(true); return inside.sleep() }
  // The phone lay in a pocket for a while. The page locks before anything of it can be seen.
  if (old()) lock()
  cover(false)
  if (screen === 'inside') inside.wake()
  else if (screen === 'locked' || screen === 'away') void start(true)
}
addEventListener('visibilitychange', seen)
addEventListener('pageshow', (e) => e.persisted && seen())
addEventListener('pagehide', () => cover(true))
// Face ID takes the focus too. What it is asked for stays in sight behind it.
addEventListener('blur', () => signing || cover(true))
for (const name of ['focus', 'pointerdown']) addEventListener(name, () => cover(false))
setInterval(() => {
  if (document.hidden) return
  // Face ID and other sheets of the phone take the focus and do not always tell that it is back.
  if (document.hasFocus()) cover(false)
  if (old()) lock(UNUSED)
  if (newer && !signing && screen !== 'pair' && screen !== 'start' && inside.quiet()) void renew()
}, 1000)
/** Lets go of the page that the phone kept, and loads the one that the PC has now. */
async function renew() {
  sessionStorage.setItem('tried', newer)
  newer = ''
  await globalThis.caches?.delete('page').catch(() => {})
  location.reload()
}

/** `still` leaves the screen as it is until the PC has answered. */
async function start(still = false) {
  // The code stands behind the address and is taken out of it at once, so it stays in no list of visited pages.
  const code = /^#pair=([\w-]{8,64})$/.exec(location.hash)?.[1]
  if (location.hash) history.replaceState(null, '', '/')
  if (code) return pair(code)
  if (still !== true) gate('start', { busy: true })
  const from = screen
  let now
  try { now = await ask('state', {}, 8000) } catch { return screen === from && away() }
  if (screen !== from) return
  if (newer) return renew()
  if (!now.paired) return stranger()
  idle = now.idle || idle
  if (now.open && half) return enter()
  locked()
  // iOS allows Face ID without a tap most of the time. Where it does not, the button is there.
  if (!document.hidden) await open().catch((e) => { if (e.away) away(); else if (screen === 'locked') $('slip').textContent = words(e) })
}
addEventListener('hashchange', () => location.hash && start())
void start()
