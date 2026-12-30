/* global api, esc, err, modal, btn, hide, toast, $ */
// The phone page of the settings: its switch, the steps that set it up, the phones that are connected and what they did.
;(() => {
  const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l4 4 10-10"/></svg>'
  const act = (what, label, main) => `<button type="button" data-do="${what}"${main ? ' class="primary"' : ''}>${label}</button>`
  const quoted = (name) => '“' + esc(name) + '”'
  // The code stays black on white in every look, because the camera has to read it.
  function picture(rows, label) {
    const n = rows.length + 8, dark = rows.map((r, y) => [...r.matchAll(/1+/g)].map((m) => `M${m.index + 4} ${y + 4}h${m[0].length}v1h-${m[0].length}z`).join('')).join('')
    return `<svg class="phCode" viewBox="0 0 ${n} ${n}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${dark}"/></svg>`
  }
  function when(at) {
    const d = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5), time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    return (days <= 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(days > 300 && { year: 'numeric' }) })) + (days < 2 ? ', ' + time : '')
  }
  // What stands between this PC and the private network, in the words of a person.
  const PC = {
    missing: ['Tailscale joins your PC and your iPhone to a private network of your own. It is free for one person. Install it and sign in.', 'get', 'Get Tailscale'],
    closed: ['Tailscale is installed but does not answer. Open it from the Start menu.'],
    starting: ['Tailscale is starting.'],
    off: ['Tailscale is switched off. Click its sign near the clock of Windows and connect.'],
    out: ['Click the sign of Tailscale near the clock of Windows and sign in. Your iPhone needs the same account later.'],
    waiting: ['Tailscale wants you to accept this PC on its website first.', 'devices', 'Open the website'],
    tagged: ['This PC has a tag in Tailscale, as in a company network. Then nobody can tell whose phone comes, so the phone page stays closed. Sign in with an account of your own.', 'devices', 'Open the website'],
    login: ['The name of your Tailscale account has letters that this page cannot compare safely, so it stays closed. Sign in to Tailscale with an account that has a plain email address.'],
    name: ['This PC has no name in your private network. Switch on MagicDNS on the website of Tailscale.', 'dns', 'Open the website'],
  }
  const WAY = {
    https: ['Tailscale wants one yes on its website, so that the way to your PC is sealed (HTTPS). If Funnel is switched on there, switch it off first. It is for pages on the open internet. After your yes it goes on here by itself.', 'yes', 'Open the website'],
    taken: ['Something else on this PC uses the place 7443 in Tailscale. This page waits until it is free.'],
    public: [''],
  }
  function steps(s) {
    const ready = s.pc === 'ready', open = s.way === 'open', page = 'https://' + esc(s.name) + ':' + s.place, near = s.near.map((p) => quoted(p.name)).join(' and ')
    const list = [
      { title: 'Tailscale on this PC', done: ready, ...(ready ? { text: 'Signed in as ' + esc(s.login) + '.' } : tell(PC[s.pc] || PC.starting)) },
      {
        title: 'An address for your page', done: ready && s.named && open && ['ready', 'slow'].includes(s.cert),
        ...(!ready ? {} : !s.named
          ? { text: `Your page gets the address <b>${page}</b>. Only your own devices can open it. The name ${quoted(s.name)} itself goes into a public list, as the name of every sealed website does. So pick a name that says nothing about you.`, acts: act('named', 'Use this name', true) + act('devices', 'Change it in Tailscale') }
          : open ? { text: s.cert === 'waiting' ? 'Your page is open. The first time, its certificate takes up to a minute.' : `<b>${page}</b>` + (s.cert === 'slow' ? '<br>This PC could not look at the page itself. That can come from a protection program and does not have to mean anything. If your iPhone cannot open it, switch the phone page off and on.' : '') }
          : tell(WAY[s.way] || ['Opening your page in the private network.'])),
      },
      { title: 'Tailscale on your iPhone', done: ready && s.near.length > 0, ...(s.near.length ? { text: near + (s.near.length > 1 ? ' are' : ' is') + ' in your private network.' } : { text: `Scan this with the camera of your iPhone, or look for Tailscale in the App Store. Sign in there as <b>${esc(s.login)}</b> and switch it on.`, more: s.store ? picture(s.store, 'Code that opens Tailscale in the App Store') : '' }) },
      { title: 'Connect your iPhone', done: s.phones.length > 0, ...connect(s, open) },
      { title: 'Put it on your Home Screen', done: s.phones.some((p) => p.home), text: 'On your iPhone, tap Share in Safari. It may be in the menu beside the address. Tap Add to Home Screen, which may be further down or behind View More. Keep Open as Web App switched on and tap Add. From then on it opens like an app.', acts: act('home', 'Show me at Apple') },
    ]
    const at = list.findIndex((x) => !x.done)
    // Everything is set up: one line is enough, and the way to connect one more phone.
    if (at < 0) return `<li class="done"><i>${TICK}</i><div><b>Your page is open in your private network</b><p>${going(s) ? list[3].text : page}</p>${going(s) ? list[3].more || '' : ''}<div class="phActs">${list[3].acts || ''}</div></div></li>`
    // Tailscale may not have named the iPhone yet. Whoever asks for the code sees it all the same, and what became of it.
    const now = s.pair && s.pair.step !== 'done' ? 3 : at
    return list.map((x, i) => {
      const state = x.done ? 'done' : i === now ? 'now' : 'later'
      return `<li class="${state}"${i === now ? ' aria-current="step"' : ''}><i>${x.done ? TICK : i + 1}</i><div><b>${x.title}</b>${state !== 'later' && x.text ? `<p>${x.text}</p>` : ''}${state !== 'later' && x.more ? x.more : ''}${(state === 'now' || x.always) && x.acts ? `<div class="phActs">${x.acts}</div>` : ''}</div></li>`
    }).join('')
  }
  const tell = ([text, what, label]) => ({ text, ...(what && { acts: act(what, label, true) }) })
  const going = (s) => ['code', 'face', 'ask'].includes(s.pair?.step)
  function connect(s, open) {
    const p = s.pair, again = act('pair', s.phones.length ? 'Connect another phone' : 'Show the code', !s.phones.length && s.near.length > 0), stop = act('pairStop', 'Stop')
    const base = { always: open }
    if (p?.step === 'code' && code) return { ...base, text: 'Point the camera of your iPhone at this code and tap the link. It works for one phone and for two minutes. <span id="phLeft"></span>', more: picture(code, 'Code that connects your iPhone'), acts: stop }
    if (p?.step === 'face') return { ...base, text: quoted(p.name) + ' has scanned the code. Go on there with Face ID.', acts: stop }
    if (p?.step === 'ask') return { ...base, text: 'Compare the number on both screens, then press Allow or No here.' }
    const how = p?.step === 'late' ? 'The code is not valid any more. ' : p?.step === 'no' ? (esc(p.why) || 'You said no. Nothing was changed.') + ' ' : ''
    if (s.phones.length) return { ...base, text: how + s.phones.map((x) => quoted(x.name)).join(' and ') + (s.phones.length > 1 ? ' are connected.' : ' is connected.'), acts: again }
    return { ...base, text: how + 'Your PC shows a code, and your iPhone scans it. Face ID on the iPhone then becomes the key to this page.', acts: open ? again : '' }
  }
  const DID = {
    on: 'The phone page was switched on', off: 'The phone page was switched off', paired: '{} was connected', removed: '{} was signed out at the PC', left: '{} signed itself out', open: '{} opened the page',
    message: '{} sent a message', back: '{} took a message back', stop: '{} stopped a job', mode: '{} changed between Ask and Auto', model: '{} chose a model', level: '{} changed how long the model thinks',
    allow: '{} allowed a step', deny: '{} said no to a step', answer: '{} answered a question',
  }
  // The door writes down in short why it turned somebody away.
  const did = (l) => (l.what === 'refused' ? 'Turned away: ' + esc(l.why) + (l.from ? ', ' + esc(l.from) : '') : (DID[l.what] || '{} ' + esc(l.what)).replace('{}', l.phone ? quoted(l.phone) : 'A phone'))
  // What keeps the PC within reach of the phone.
  const STAY = [
    ['open', 'stayOpen', 'Go on when the window is closed', 'You find it near the clock then, often behind the small arrow. Right-click it to quit.'],
    ['awake', 'stayAwake', 'Keep this PC awake all the time', 'It stays awake anyway during a job, while you use the page, and for half an hour after that. The screen may go dark. On battery this switch does not count.'],
    ['start', 'stayStart', 'Start together with Windows', 'It starts after you sign in to Windows, and its window stays closed.'],
  ]
  const soon = (s) => s.ends && s.on && s.pc === 'ready' && new Date(s.ends) - Date.now() < 90 * 864e5

  let now, code = null, own, timer
  const drawn = new WeakMap()
  // Only what changed is drawn again, so a button never disappears under the mouse.
  function put(id, html) {
    const n = $(id)
    if (drawn.get(n) === html) return
    drawn.set(n, html)
    const at = n.contains(document.activeElement) && document.activeElement, held = at && (at.id ? '#' + at.id : `[data-do="${at.dataset.do}"]`)
    n.innerHTML = html
    n.hidden = !html
    if (held) n.querySelector(held)?.focus()
  }
  function paint(s) {
    now = s
    if (!own?.isConnected) return
    if (!going(s) || s.pair.step !== 'code') code = null
    put('phIntro', s.on ? '' : `<p>Read your chats, write to them and stop a job from your iPhone, wherever you are. Everything stays on this PC. The iPhone only shows it.</p><ul class="phFacts"><li><b>Only your devices reach it.</b> The page lives in a private network of your own (Tailscale). It is not on the internet.</li><li><b>Only you open it.</b> Each iPhone is connected once here at the PC, and the page asks for Face ID.</li><li><b>Your yes counts once.</b> When a step needs your permission, the iPhone shows the step and asks for Face ID, each time.</li><li><b>Some things stay here.</b> Full access, safety settings, payments and sign-ins cannot be touched from the phone.</li></ul>`)
    put('phTrouble', s.trouble ? `<p>${esc(s.trouble)}</p>` : s.lost ? '<p>The list of your phones could not be opened, so nobody gets in. Connect your iPhone again.</p>' : '')
    put('phSteps', s.on ? `<ol>${steps(s)}</ol>` : '')
    put('phEnds', soon(s) ? `<p>Tailscale signs this PC out on ${esc(new Date(s.ends).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))}, and your page stops then. You can switch that off for this PC.</p>${act('expiry', 'How it works')}` : '')
    put('phLocks', s.on && s.phones.length ? `<h3>Two more locks</h3>
      <div class="phRow"><span><b>Tailnet Lock${s.lock ? ' is on' : ''}</b><small>${s.lock ? 'No device joins your private network without a signature of yours.' : 'No device can then join your private network without a signature of yours, not even with the help of Tailscale.'}</small></span>${s.lock ? `<i class="phOk">${TICK}</i>` : act('lock', 'How it works')}</div>
      <label class="phRow check"><input type="checkbox" id="f_phoneGuard"${s.guard ? ' checked' : ''}>${act('guard', 'At Apple')}<span><b>Stolen Device Protection</b><small>On your iPhone under Settings, Face ID & Passcode. A thief who saw your passcode still needs your face. Switch this on here when it is on there, as a note to yourself.</small></span></label>` : '')
    put('phList', s.phones.length ? `<h3>Your phones</h3>${s.phones.map((p) => `<div class="phRow"><span><b>${esc(p.name)}</b><small>${p.open ? 'Has the page open right now' : 'Last used ' + esc(when(p.seen))}</small></span><button type="button" data-do="drop" data-id="${esc(p.id)}">Sign out</button></div>`).join('')}` : '')
    put('phStay', s.on && s.phones.length && s.stay ? '<h3>While you are away</h3>' + STAY.filter(([is]) => s.stay[is] !== null).map(([is, key, title, text]) => `<label class="phRow check"><input type="checkbox" id="f_${key}"${s.stay[is] ? ' checked' : ''}><span><b>${title}</b><small>${text}</small></span></label>`).join('') : '')
    put('phLog', s.log.length ? s.log.map((l) => `<li><time>${esc(when(l.ts))}</time><span>${did(l)}</span></li>`).join('') : '')
    $('phPast').hidden = !s.log.length
    const [off, on, done] = $('actions').children
    off.hidden = done.hidden = !s.on
    on.hidden = s.on
    left()
  }
  function left() {
    const n = $('phLeft'), ms = now?.pair?.until - Date.now()
    if (n) n.textContent = ms > 0 ? Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + ' left.' : ''
  }
  const run = (p) => p.then((s) => s && paint(s), (e) => toast(err(e)))
  const DO = {
    named: () => run(api.phoneSet({ phoneHost: now.name })),
    pair: () => run(api.phonePair().then((s) => ((code = s.rows), s))),
    pairStop: () => run(api.phonePairStop()),
    drop: (b) => run(api.phoneDrop(b.dataset.id)),
  }
  function watch() {
    clearInterval(timer)
    let turn = 0, asking = false
    timer = setInterval(() => {
      if (!own.isConnected || !$('dialog').open) {
        clearInterval(timer)
        // Nobody can see the code any more, so it stops counting. A phone that has scanned it goes on.
        if (now?.pair?.step === 'code') void api.phonePairStop().catch(() => {})
        return
      }
      left()
      if (++turn % 2 || asking) return
      asking = true
      api.phone().then(paint, () => {}).finally(() => (asking = false))
    }, 700)
  }
  window.showPhone = async () => {
    const s = await api.phone()
    modal(
      'Phone',
      '<div id="phone"><div id="phIntro"></div><div id="phTrouble" role="alert"></div><div id="phSteps"></div><div id="phEnds"></div><div id="phList"></div><div id="phStay"></div><div id="phLocks"></div><details id="phPast"><summary>What happened</summary><ul id="phLog"></ul></details></div>',
      [btn('Turn off', null, () => run(api.phoneSet({ phone: false }))), btn('Turn on', null, () => run(api.phoneSet({ phone: true })), 'primary'), btn('Done', 'Check', hide, 'primary')],
      'Phone',
    )
    own = $('phone')
    own.onclick = (e) => {
      const b = e.target.closest('[data-do]')
      if (!b) return
      e.preventDefault()
      const what = b.dataset.do
      if (DO[what]) return DO[what](b)
      api.phoneOpen(what).catch((x) => toast(err(x)))
    }
    own.onchange = ({ target: box }) => api.phoneSet({ [box.id.slice(2)]: box.checked }).then(paint, (e) => {
      // Windows may refuse. Then the switch shows again how things are.
      box.checked = !box.checked
      toast(err(e))
    })
    code = null
    paint(s)
    watch()
  }
})()
