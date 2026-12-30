// The page on the phone. It keeps no chat and no password. What it shows comes from the PC, over the private network of
// the person, and it is gone when the page closes. Everything is drawn from plain text, so nothing in it can act.
const $ = (id) => document.getElementById(id)
const b64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
// The icon on the Home Screen opens the page without the bars of Safari.
const fromHome = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
// One half of the sign-in. The other one is a cookie that no script can read, not even this one.
let half = sessionStorage.getItem('half') || '', last = 0

async function ask(name, body = {}, wait = 20000) {
  let res
  try {
    res = await fetch('/api/' + name, { method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(wait), body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-finalcommand': '1', ...(half && { 'x-finalcommand-key': half }) } })
  } catch {
    throw Object.assign(Error('Your PC does not answer.'), { away: true })
  }
  const said = await res.json().catch(() => ({}))
  if (res.ok) return said
  throw Object.assign(Error(said.error || 'Your PC does not answer.'), { status: res.status, locked: !!said.locked, away: res.status >= 500 && !said.error })
}

// ---- One screen at a time
function gate({ title = 'FinalCommand', text = '', number = 0, go, other, busy = false, slip = '' }) {
  $('inside').hidden = true
  $('inside').replaceChildren()
  $('gate').hidden = false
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
      try { await x[1]() } catch (e) { $('slip').textContent = words(e) } finally { b.disabled = $('go').disabled = $('other').disabled = false }
    })
  }
}
const words = (e) => (e.name === 'NotAllowedError' ? 'Face ID was not finished. Try again.' : e.name === 'SecurityError' || e.name === 'NotSupportedError' ? 'This browser cannot use Face ID here. Open the page in Safari.' : e.message)
const stranger = () => gate({ title: 'Not connected yet', text: 'On your PC, open FinalCommand, then Settings and Phone. Scan the code there with the camera of this iPhone.', other: ['Try again', start] })
const away = () => gate({ title: 'Your PC does not answer', text: 'It is switched off or asleep, FinalCommand is closed there, or Tailscale is off on this iPhone.', go: ['Try again', start] })
function locked(slip = '') {
  half = ''
  sessionStorage.removeItem('half')
  gate({ text: 'Locked. Your chats stay on your PC.', go: ['Open with Face ID', open], slip })
}

// ---- Face ID
async function open() {
  const q = await ask('open/begin')
  const c = await navigator.credentials.get({ publicKey: { challenge: bytes(q.challenge), rpId: q.site, allowCredentials: [{ type: 'public-key', id: bytes(q.key), transports: ['internal'] }], userVerification: 'required', timeout: 110000 } })
  const { clientDataJSON, authenticatorData, signature } = c.response
  entered(await ask('open/finish', { home: fromHome, passkey: { id: c.id, response: { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authenticatorData), signature: b64(signature) } } }))
}
function entered(r) {
  half = r.half
  sessionStorage.setItem('half', half)
  inside()
}

// ---- Connecting this phone, with the code that the PC shows
async function pair(code) {
  gate({ title: 'Connect this iPhone', text: 'One moment.', busy: true })
  let p
  try { p = await ask('pair/begin', { code }) } catch (e) { return e.away ? away() : gate({ title: 'This did not work', text: e.message }) }
  gate({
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
      gate({ title: 'Now look at your PC', text: 'Press Allow there if it shows the same number.', number: p.number, busy: true })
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
      return now.paired ? locked() : gate({ title: 'This did not work', text: e.message })
    }
    if (r.half) return entered(r)
    if (r.no) return gate({ title: 'Not connected', text: r.why || 'You said no at your PC. Nothing was changed.' })
  }
}

// ---- Open
function make(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props)
  n.append(...children)
  return n
}
function inside() {
  document.body.classList.remove('busy')
  $('gate').hidden = true
  const steps = ['Tap ••• or the share sign in Safari, then Share.', 'Scroll down to Add to Home Screen.', 'Keep Open as Web App switched on, then tap Add.']
  $('inside').replaceChildren(
    make('h1', { textContent: 'This iPhone is connected' }),
    make('p', { textContent: 'Your chats come here with the next step of this page.' }),
    ...(fromHome ? [] : [make('div', { className: 'card' }, make('strong', { textContent: 'Put it on your Home Screen' }), make('ol', {}, ...steps.map((t) => make('li', { textContent: t }))))]),
    make('div', { className: 'row' },
      make('button', { textContent: 'Lock', onclick: () => ask('lock').catch(() => {}).then(() => locked()) }),
      make('button', { className: 'leave', textContent: 'Sign out', onclick: () => ask('leave').then(() => (locked(), stranger()), (e) => (e.locked ? locked() : away())) })),
  )
  $('inside').hidden = false
}
// The PC locks the page after five minutes without a touch.
addEventListener('pointerdown', () => {
  if (!half || $('inside').hidden || Date.now() - last < 30000) return
  last = Date.now()
  ask('touch').catch((e) => e.locked && locked('It was locked because nobody used it for a while.'))
}, { passive: true })
// Before the phone makes its small picture of the open apps, a plain sheet lies over the chats.
const cover = (on) => document.body.classList.toggle('away', on && !$('inside').hidden)
addEventListener('visibilitychange', () => cover(document.hidden))
for (const name of ['blur', 'pagehide']) addEventListener(name, () => cover(true))
for (const name of ['focus', 'pageshow', 'pointerdown']) addEventListener(name, () => cover(false))

async function start() {
  // The code stands behind the address and is taken out of it at once, so it stays in no list of visited pages.
  const code = /^#pair=([\w-]{8,64})$/.exec(location.hash)?.[1]
  if (location.hash) history.replaceState(null, '', '/')
  if (code) return pair(code)
  gate({ busy: true })
  let now
  try { now = await ask('state', {}, 8000) } catch { return away() }
  if (!now.paired) return stranger()
  if (now.open && half) return inside()
  locked()
  // Safari allows Face ID once without a tap. Where it does not, the button is there.
  if (!document.hidden) await open().catch((e) => e.away && away())
}
addEventListener('hashchange', () => location.hash && start())
void start()
