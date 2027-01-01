'use strict'
// Runs inside the window program, started by PhonePageChecks.cjs. Every check has a PC and an iPhone of its own.
const { app, BrowserWindow, nativeImage, session } = require('electron')
const crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const { pc: makePc, DEVICE } = require('./phone/pc.cjs'), { Phone, accounts, until, wait, SITE, OWNER, PHONE } = require('./phone/stand-in.cjs')
const CODE = process.env.FC_APP, port = +process.env.FC_PORT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-phone-page-')), ADDRESS = `https://${SITE}:${OWNER.port}/`
const { Book } = require(path.join(CODE, 'phone', 'book.cjs')), passkey = require(path.join(CODE, 'phone', 'passkey.cjs'))
app.setPath('userData', path.join(dir, 'user'))
// The name of the PC leads to the stand-in on this machine, and nothing else leads anywhere.
app.commandLine.appendSwitch('host-resolver-rules', `MAP ${SITE} 127.0.0.1:${port}, MAP * ~NOTFOUND`)
// An open page goes on drawing behind another window and on a locked PC.
if (process.env.FC_LOOK) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
const failed = []
let count = 0, seen = 0, made = 0

/** An iPhone: its size, its fingers, and Face ID. */
class Screen {
  static async open(pc, { width = 393, height = 852, home = true, letters = 0, dark = true, key, look = false } = {}) {
    const s = new Screen(), part = 'phone-' + ++made, ses = session.fromPartition(part)
    await ses.setProxy({ mode: 'direct' })
    // Only this session trusts the certificate that was made for this run.
    ses.setCertificateVerifyProc((_request, answer) => answer(0))
    s.win = new BrowserWindow({ show: false, useContentSize: look, width, height, webPreferences: { offscreen: !look, partition: part, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    Object.assign(s, { pc, ses, wc: s.win.webContents, errors: [], went: [], height, width })
    s.wc.setWindowOpenHandler(({ url }) => { s.went.push(url); return { action: 'deny' } })
    s.wc.on('console-message', (e) => { if (['error', 'warning'].includes(e.level)) s.errors.push(e.message) })
    s.wc.on('will-navigate', (e) => s.went.push(e.url))
    // There is something to talk to only after a first page. It allows as little as the page of the phone, because the window
    // program warns of every page without such rules, and no warning is let through.
    await s.wc.loadURL(`data:text/html,<meta http-equiv="Content-Security-Policy" content="default-src 'none'">`)
    s.wc.debugger.attach('1.3')
    const cdp = (s.cdp = (name, more) => s.wc.debugger.sendCommand(name, more))
    await cdp('Page.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    if (look) {
      // The editor keeps the keyboard when the page starts anew.
      s.win.showInactive()
      await cdp('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' })
    }
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
    // Whether the page is in front is up to the check.
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `let away = false; Object.defineProperty(document, 'hidden', { get: () => away }); window.testAway = (on) => { away = on; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })) }; ${home ? `Object.defineProperty(navigator, 'standalone', { value: true });` : ''} ${letters ? `document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = '${letters}px'));` : ''}` })
    await cdp('WebAuthn.enable')
    s.authenticatorId = (await cdp('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId
    if (key) await cdp('WebAuthn.addCredential', { authenticatorId: s.authenticatorId, credential: { credentialId: key.id.toString('base64'), isResidentCredential: true, rpId: SITE, privateKey: key.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), userHandle: crypto.randomBytes(16).toString('base64'), signCount: 1 } })
    return s
  }
  js(code) { return this.wc.executeJavaScript(`(async () => { ${/^return|;|\n/.test(code) ? code : 'return ' + code} })()`, true) }
  async until(code, what = code, ms = 6000) {
    for (const end = Date.now() + ms; ; await wait(25)) {
      const value = await this.js(code).catch(() => false)
      if (value) return value
      if (Date.now() > end) throw Error(`Waited in vain: ${what}\nThe screen shows: ${(await this.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`)
    }
  }
  text(sel = 'body') { return this.js(`document.querySelector(${JSON.stringify(sel)}).innerText`) }
  sees(words, ms) { return this.until(`document.body.innerText.includes(${JSON.stringify(words)})`, 'to see: ' + words, ms) }
  loses(words, ms) { return this.until(`!document.body.innerText.includes(${JSON.stringify(words)})`, 'to see no longer: ' + words, ms) }
  /** A finger on a button: by its place in the page, or by the words on it. It fails when something lies above it. */
  async tap(what) { await this.touch(what); await this.lift() }
  finger(type, ...at) { return this.cdp('Input.dispatchTouchEvent', { type, touchPoints: at }) }
  /** Puts a finger there and leaves it on the glass. */
  async touch(what) {
    const all = /^[#.[]/.test(what) ? `[...document.querySelectorAll(${JSON.stringify(what)})]` : `[...document.querySelectorAll('button, a, summary')].filter((n) => (n.innerText || n.ariaLabel || '').includes(${JSON.stringify(what)}))`
    for (let go = 1; ; go++) {
      // A button that is still on its way is not pressed. A person waits for it as well. An answer glides all the time while it grows.
      const [x, y] = await this.until(`
        const n = ${all}.filter((n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true })).at(-1); if (!n || n.disabled) return
        n.scrollIntoView({ block: 'nearest' }); const spot = () => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }, frame = () => new Promise(requestAnimationFrame), at = spot()
        await frame(); await frame()
        const [x, y] = spot(); if ((!n.matches('.say') && (x !== at[0] || y !== at[1])) || !n.contains(document.elementFromPoint(x, y))) return
        document.addEventListener('touchstart', (e) => (window.testTouched = e.target), { capture: true, once: true, passive: true })
        return [x, y]`, 'to tap: ' + what)
      await this.finger('touchStart', { x, y })
      // While something comes in, it may have moved on in the very last moment. A person aims again as well.
      if (go > 5 || (await this.js(`${all}.some((n) => n.contains(testTouched))`))) return { x, y }
      await this.finger('touchCancel')
    }
  }
  lift() { return this.finger('touchEnd') }
  async write(words) { await this.tap('#words'); await this.cdp('Input.insertText', { text: words }) }
  async send(words) { await this.write(words); await this.tap('#send') }
  /** A tap on the camera. What the person takes or chooses then comes from `pick`, as iOS would hand it over. */
  async camera() {
    await this.cdp('Page.setInterceptFileChooserDialog', { enabled: true })
    const asked = new Promise((ok) => { const hear = (_e, name, more) => { if (name === 'Page.fileChooserOpened') { this.wc.debugger.off('message', hear); ok(more) } }; this.wc.debugger.on('message', hear) })
    await this.tap('#photo')
    const { backendNodeId, mode } = await asked
    assert.equal(mode, 'selectMultiple')
    this.pick = (...photos) => this.cdp('DOM.setFileInputFiles', { backendNodeId, files: photos.map((p) => { const file = path.join(dir, 'IMG_' + ++made + '.jpg'); fs.writeFileSync(file, p); return file }) })
  }
  /** Takes photos and waits until they lie in the message box, as many as are there then. */
  async shoot(photos, there = photos.length) { await this.camera(); await this.pick(...photos); await this.until(`document.querySelectorAll('#photos img[src]').length === ${there} && !document.querySelector('#photos .wait')`, there + ' photos in the message box') }
  open(place = '') { return this.wc.loadURL(ADDRESS + place) }
  /** Up to the list of the chats. Face ID comes by itself. */
  async here() { await this.open(); await this.until(`document.querySelector('#rows .row')`, 'the list') }
  /** Up to one chat, with its last message on the screen. */
  async chat(title, words) { await this.here(); await this.tap(title); await this.sees(words); await wait(350) }
  /** The page goes into the background, or comes back. */
  away(on) { return this.js(`testAway(${on})`) }
  /** The rows of the chat, one line each. */
  flow() { return this.js(`[...document.querySelectorAll('#flow > *')].map((n) => n.innerText.trim().replace(/\\s*\\n\\s*/g, ' | '))`) }
  /** Everything that is in the page and in its boxes, whether it can be seen or not. */
  all() { return this.js(`document.documentElement.outerHTML + [...document.querySelectorAll('input, textarea')].map((n) => n.value).join()`) }
}
/** A PC with a few chats, and an iPhone that is connected to it already. */
async function world({ paired = true, chats, ...more } = {}) {
  const place = path.join(dir, 'pc' + ++made), key = new Phone(), own = { challenge: passkey.question(), origin: ADDRESS.slice(0, -1), site: SITE }
  if (paired) await (await new Book({ home: path.join(place, 'home'), accounts }).open()).add({ name: DEVICE.name, node: DEVICE.node, addresses: [PHONE], key: passkey.create(key.make(own.challenge), own) })
  const pc = await makePc({ place, port })
  pc.chats.places = [{ workspaceId: 'w2', path: 'C:\\FC\\House', title: 'House', sessionIds: [] }, { workspaceId: 'w1', path: 'C:\\FC\\General', title: 'General', sessionIds: [] }]
  await chats?.(pc.chats, pc)
  await pc.on()
  const it = { pc, s: await Screen.open(pc, { ...more, ...(paired && { key }) }) }
  worlds.push(it)
  return it
}
const worlds = []
const ago = (hours) => Date.now() - hours * 3600000
// The colors as the window program keeps them: blue, green, red, and how much of it one sees.
const RED = [0, 0, 255, 255], GREEN = [0, 255, 0, 255], BLUE = [255, 0, 0, 255], GRAY = [128, 128, 128, 255]
/**
 * A photo as a camera makes it, with a color in each corner. The camera writes into the file where it was taken, and how the phone
 * was held: with turn 6 whoever shows the photo has to turn it a quarter to the right.
 */
const shot = (width, height, turn = 1) => {
  const row = (a, b) => Buffer.concat([Buffer.alloc(width * 2, Buffer.from(a)), Buffer.alloc(width * 2, Buffer.from(b))]), [top, low] = [row(RED, GREEN), row(BLUE, GRAY)]
  const jpeg = nativeImage.createFromBitmap(Buffer.concat(Array.from({ length: height }, (_, y) => (y < height / 2 ? top : low))), { width, height }).toJPEG(90)
  const about = Buffer.from(`Exif\0\0MM\0*\0\0\0\x08\0\x02\x01\x0e\0\x02\0\0\0\x0e\0\0\0&\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(turn)}\0\0\0\0\0\0Taken at home\0`, 'latin1')
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, about.length + 2]), about, jpeg.subarray(2)])
}
/** Which color lies in each corner of a photo, and how wide and high it is. */
const corners = (data) => {
  const photo = nativeImage.createFromBuffer(Buffer.from(data, 'base64')), { width: w, height: h } = photo.getSize(), dots = photo.toBitmap()
  const name = (x, y) => { const at = 4 * (y * w + x); return ['RED', 'GREEN', 'BLUE', 'GRAY', 'WHITE', 'BLACK'].find((_, i) => [RED, GREEN, BLUE, GRAY, [255, 255, 255], [0, 0, 0]][i].slice(0, 3).every((v, k) => Math.abs(v - dots[at + k]) < 24)) }
  return [w, h, name(9, 9), name(w - 9, 9), name(9, h - 9), name(w - 9, h - 9)].join(' ')
}
const few = async (c) => {
  c.add('plan', { title: 'Plan for the week', at: ago(2), place: 'w1' })
  c.add('code', { title: 'Fix the shop page', at: ago(30), place: 'w2', preset: 'auto-files' })
  await c.turn('plan', 'Can you plan my week?', [[['read', { file_path: 'C:\\FC\\notes.md' }, 'SECRET RESULT']], ['Here is **the plan** for the week.']], { time: ago(2) })
  await c.turn('code', 'Fix it, please.', [['It works again.']], { time: ago(30) })
}
const WORDS = Array.from({ length: 90 }, (_, i) => 'word' + i).join(' ')
const slow = (c, words = WORDS) => { c.pace = 20; c.reply = (text) => (/quick/.test(text) ? [['Quick answer.']] : [[words]]) }
// A project that is really there, because the PC looks at the files that a step names.
const project = path.join(dir, 'project')
fs.mkdirSync(project)
fs.writeFileSync(path.join(project, 'build.py'), 'import shutil\nshutil.rmtree("out")\n')
/** The next jobs want to do these steps, one after the other, and ask before each of them. */
const asksFor = (c, ...steps) => { c.folder = project; c.pace = 10; c.reply = () => [...steps.map(([name, args]) => [[name, args, 'ok', false, true]]), ['All tidy.']] }
const decided = (c, id) => c.all.get(id).records.filter((r) => r.event.type === 'approval/decided').map((r) => r.event.data.outcome)
const said = (pc, id, words) => pc.chats.all.get(id).records.filter((r) => r.event.type === 'user/message' && r.event.data.content[0].text === words).length
/** The page writes down what the finger does and when something new is drawn, each with its time. */
const TRAIL = `;window.testTrail = []; const note = (what) => testTrail.push([what, performance.now()])
  for (const name of ['touchstart', 'touchmove', 'touchend', 'click']) document.addEventListener(name, () => note(name), { capture: true, passive: true })
  new MutationObserver(() => note('draw')).observe(flow, { childList: true, subtree: true, characterData: true })`
/** FinalCommand is started again in the moment in which a message leaves the phone. */
async function anew(words) {
  const { pc, s } = await world({ chats: few })
  slow(pc.chats)
  await s.chat('Plan for the week', 'Can you plan')
  await pc.calls.phoneSet({ phone: false })
  await s.send(words)
  await s.sees(words)
  await pc.calls.phoneSet({ phone: true })
  await s.sees('FinalCommand was started again on your PC', 9000)
  return { pc, s }
}

const CHECKS = {
  async 'The code of the PC connects this iPhone, and Face ID opens the page'() {
    const { pc, s } = await world({ paired: false, chats: few })
    await s.open()
    await s.sees('Not connected yet')
    await s.open(pc.link().split('/').at(-1))
    await s.sees('Connect this iPhone')
    assert.equal(await s.js('location.href'), ADDRESS, 'the code does not stay in the address')
    assert(!pc.net.heard.includes('chats'))
    await s.tap('Go on with Face ID')
    await s.sees('Now look at your PC')
    const number = await s.text('#number')
    await s.sees('Plan for the week')
    assert.match(number, /^\d{2,6}$/)
    assert(pc.asked[0].title.includes(number), 'both show the same number')
  },
  async 'The list shows what runs, what is pinned and what is done, and finds a chat'() {
    const { pc, s } = await world({ chats: async (c, pc) => {
      await few(c)
      c.add('pin', { title: 'Kept on top', at: ago(900), pin: true, place: 'w1' })
      c.add('maps', { title: 'About old maps', at: ago(1), place: 'w1' })
      pc.areas.kept.maps = 'chat'
    } }), rows = () => s.js(`[...document.querySelectorAll('#rows .row')].map((n) => n.querySelector('.what').textContent + (n.querySelector('.where') ? ' in ' + n.querySelector('.where').textContent : '') + (n.matches('.run') ? ' runs' : n.matches('.done') ? ' done' : ''))`)
    await s.here()
    assert.deepEqual(await rows(), ['Kept on top', 'Plan for the week', 'Fix the shop page in House'], 'the first place needs no name')
    assert.equal(await s.text('#rows h2'), 'Pinned')
    slow(pc.chats)
    const job = pc.chats.turn('plan', 'Go on', [[WORDS]], { pace: 10 })
    await s.away(true); await s.away(false)
    await s.until(`document.querySelector('.row.run')`, 'the job that runs')
    assert.deepEqual(await rows(), ['Kept on top', 'Plan for the week runs', 'Fix the shop page in House'])
    await job
    await s.away(true); await s.away(false)
    await s.until(`document.querySelector('.row.done')`, 'the job that ended')
    await s.tap('Plan for the week'); await s.sees('word89'); await s.tap('#back')
    await s.until(`inside.dataset.at === 'list' && !document.querySelector('.row.done')`, 'the mark goes when the chat was opened')
    await s.js(`query.value = 'house shop'; query.dispatchEvent(new Event('input'))`)
    assert.deepEqual(await rows(), ['Fix the shop page in House'], 'the name of the project counts too')
    await s.js(`query.value = 'maps'; query.dispatchEvent(new Event('input'))`)
    await s.sees('No chat has these words in its name.')
    await s.tap('#areas [data-area=chat]')
    assert.deepEqual(await rows(), ['About old maps'])
  },
  async 'Whatever stands in a chat stays text, and only safe links lead out'() {
    const bad = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>'
    const { s } = await world({ chats: async (c) => {
      c.add('bad', { title: 'Odd ' + bad, at: ago(1), place: 'w1' })
      await c.turn('bad', 'Mine ' + bad, [[['read', { file_path: bad }, 'x']], [['read', { file_path: bad }, 'x']], [`Look ${bad} [one](javascript:window.hit=1) [two](data:text/html,x) ![three](https://evil.example/x.png) [four](https://example.com/a) and https://example.org/b.\n\n| a | b |\n| - | - |\n| ${bad.replace('|', '')} | 2 |\n\n\`\`\`html\n${bad}\n\`\`\`\n\n$$\\frac{1}{2}$$`]], { time: ago(1) })
    } })
    await s.chat('Odd', 'Look')
    assert.equal(await s.js('window.hit'), undefined)
    assert.equal(await s.js(`document.querySelectorAll('#inside img, #inside script, #inside iframe, #inside object').length`), 0)
    assert.equal(await s.js(`document.querySelectorAll('#flow table, #flow pre, #flow math').length`), 3)
    assert.deepEqual(await s.js(`[...document.querySelectorAll('#flow a')].map((a) => [a.href, a.target, a.rel].join(' '))`), ['https://evil.example/x.png', 'https://example.com/a', 'https://example.org/b'].map((x) => x + ' _blank noopener noreferrer'))
    assert.deepEqual(s.went, [], 'nothing opens by itself')
    await s.tap('four')
    await s.until('true')
    assert.deepEqual(s.went, ['https://example.com/a'])
  },
  async 'An answer comes in while it is written, and the newest line stays in sight'() {
    const { pc, s } = await world({ chats: async (c) => { await few(c); for (let i = 0; i < 8; i++) await c.turn('plan', 'More ' + i, [['Fine, more of it.']], { time: ago(1.5) }) } })
    pc.chats.pace = 12
    pc.chats.before = 400
    pc.chats.reply = () => [[{ think: 500 }, ['read', { file_path: 'a.md' }]], [['read', { file_path: 'b.md' }]], [['read', { file_path: 'c.md' }]], [WORDS + '\n\n' + WORDS]]
    await s.chat('Plan for the week', 'More 7')
    await s.send('Go on')
    assert.equal((await s.flow()).at(-2), 'Go on', 'what was sent is there at once')
    await s.sees('Summing up this chat')
    await s.sees('Thinking')
    const size = () => s.js(`document.querySelector('#flow .say:last-child')?.innerText.length || 0`), low = () => s.js(`chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight`)
    await s.until(`document.querySelector('#flow .say:last-child')?.innerText.includes('word9')`, 'the first words')
    const sizes = []
    for (let i = 0; i < 4; i++) { sizes.push(await size()); assert(await low() < 4, 'the newest line is in sight'); await wait(150) }
    assert(sizes.every((n, i) => !i || n > sizes[i - 1]), 'it grows: ' + sizes)
    // Three steps are one line. A tap shows them.
    const steps = await s.js(`document.querySelector('.steps:nth-last-child(2)').innerText.trim()`)
    assert.match(steps, /^3 steps/)
    await s.js(`chatScroll.scrollTop = 40`)
    await wait(300)
    assert.equal(await s.js('chatScroll.scrollTop'), 40, 'whoever reads further up is left alone')
    await s.tap('#down')
    await s.until(`chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 4`, 'the end again')
    await s.until(`document.querySelector('#flow .say:last-child .copy')`, 'the end of the answer')
    assert.equal(await s.text('#flow .say:last-child > div'), WORDS + '\n\n' + WORDS)
    assert.equal(await s.js(`said.textContent`), 'Done')
    assert(!/SECRET/.test(await s.all()), 'raw results stay on the PC')
  },
  async 'A growing answer pushes the lines up softly, and at once where the iPhone asks for less movement'() {
    const { pc, s } = await world({ chats: few })
    const most = async (ask) => {
      pc.chats.pace = 30
      pc.chats.reply = () => [[WORDS + '\n\n' + WORDS]]
      await s.send(ask)
      await s.until(`document.querySelector('#flow .say:last-child')?.innerText.includes('word30')`, 'the first words')
      return s.js(`return new Promise((ok) => { const n = document.querySelector('#flow .say:last-child'), until = performance.now() + 2000, look = (was, most) => { const y = n.getBoundingClientRect().top; most = Math.max(most, was - y); performance.now() < until ? requestAnimationFrame(() => look(y, most)) : ok(most) }; look(n.getBoundingClientRect().top, 0) })`)
    }
    await s.chat('Plan for the week', 'Can you plan')
    const soft = await most('Go on')
    assert(soft > 0 && soft < 20, 'the lines jump by ' + soft)
    await s.until(`document.querySelector('#flow .say:last-child .copy')`, 'the end of the answer')
    await s.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    assert(await most('And on') > 20, 'the lines still glide')
  },
  async 'Nothing moves away under a finger, and what came in meanwhile is there afterwards'() {
    const { pc, s } = await world({ chats: few })
    await s.chat('Plan for the week', 'Can you plan')
    await s.js(TRAIL)
    // Whatever is drawn between the finger and its tap could move the button away. After the tap it goes on soon.
    const calm = async () => {
      const all = await s.js('testTrail.splice(0)'), at = (name, from = 0) => all.findIndex(([what], i) => what === name && i >= from), start = at('touchstart'), click = at('click', start), next = at('draw', click)
      assert(start >= 0 && click > start && next > click && all[next][1] - all[click][1] < 600 && !all.slice(start, click).some(([what, time]) => what === 'draw' && time - all[start][1] < 990), JSON.stringify(all))
    }
    await s.touch('#flow .say')
    await pc.chats.turn('plan', 'Written at the PC', [['Short words.']])
    await s.until(`said.textContent === 'Done'`, 'what the PC wrote')
    await wait(50)
    await s.lift()
    await s.sees('Short words.')
    await calm()
    slow(pc.chats)
    await s.send('First')
    await s.sees('word3')
    await s.send('quick Second')
    // The button lies below the answer that is being written. A finger is never quite still, and an iPhone tells the page.
    await s.js('testTrail.length = 0')
    const { x, y } = await s.touch('Take back')
    await s.js(`testTouched.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [new Touch({ identifier: 9, target: testTouched, clientX: ${x + 3}, clientY: ${y - 4} })] }))`)
    await wait(300)
    await s.lift()
    await s.until(`words.value === 'quick Second'`, 'the words in the message box')
    await s.until(`document.querySelectorAll('.you button').length === 0`, 'a message less')
    await calm()
    await s.until(`document.querySelectorAll('#flow .say .copy').length === 3`, 'the end of the answer')
    assert.equal(await s.text('#flow .say:last-child > div'), WORDS)
  },
  async 'A finger that stays or moves is not disturbed, and then the newest line is in sight again'() {
    const { pc, s } = await world({ chats: few }), left = `chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight`, top = `chatScroll.scrollTop`, newest = '#flow .say:last-child'
    slow(pc.chats, Array(12).fill(WORDS).join(' '))
    await s.chat('Plan for the week', 'Can you plan')
    await s.js(TRAIL)
    await s.send('Go on')
    await s.until(`chatScroll.scrollHeight > chatScroll.clientHeight + 20`, 'a full screen', 12000)
    // The answer goes on below the finger, and the part under it is drawn anew.
    await s.touch(newest)
    const at = await s.js(top)
    await s.until(`${left} > 60`, 'more of the answer below')
    assert.equal(await s.js(top), at)
    await s.finger('touchCancel')
    await s.until(`${left} < 4`, 'the newest line again')
    // A finger that moves has the chat to itself, and the answer goes on right away.
    await s.js('testTrail.length = 0')
    const { x, y } = await s.touch(newest)
    for (let i = 1; i <= 20; i++) await s.finger('touchMove', { x, y: y + i * 12 })
    const took = await s.until(`const start = testTrail.findIndex(([what]) => what === 'touchstart'), next = testTrail.find(([what], i) => what === 'draw' && i > start); return next && next[1] - testTrail[start][1]`, 'the rest of the answer')
    assert(took < 900, 'at once, not after ' + took)
    await s.lift()
    // It may roll on for a moment, even up to the first line, which lies at 0.
    const [up] = await s.until(`const was = ${top}; await new Promise((r) => setTimeout(r, 150)); return ${left} > 150 && was === ${top} && [was]`, 'the chat that was moved')
    await wait(300)
    assert.equal(await s.js(top), up, 'whoever reads further up is left alone')
    assert(pc.chats.all.get('plan').run, 'all of this while the answer is written')
  },
  async 'A message that is sent while a job runs waits, comes back on a tap, and stays after a stop'() {
    const { pc, s } = await world({ chats: few })
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('First')
    await s.sees('word3')
    await s.send('quick Second')
    await s.sees('Comes after the answer that is being written')
    await s.send('quick Third')
    await s.until(`document.querySelectorAll('.you button').length === 2`, 'two that wait')
    assert.deepEqual((await s.flow()).slice(-2).map((x) => x.split(' | ')[0]), ['quick Second', 'quick Third'])
    await s.tap('Take back')
    await s.until(`words.value === 'quick Third'`, 'the words in the message box')
    assert.deepEqual(pc.chats.all.get('plan').inbox.map((m) => m.content[0].text), ['quick Second'])
    await s.js(`words.value = ''; words.dispatchEvent(new Event('input'))`)
    assert.equal(await s.js('send.ariaLabel'), 'Stop')
    await s.tap('#send')
    await s.sees('Stopped.')
    await s.sees('Waits until you send the next message')
    assert.deepEqual(await s.js(`[send.ariaLabel, send.disabled, !!document.querySelector('.now')]`), ['Send', true, false], 'nothing looks as if it ran')
    // After a lock the PC tells about it again.
    await s.js(`document.querySelector('#more').click()`); await s.tap('Lock now'); await s.sees('Locked'); await s.tap('Open with Face ID')
    await s.sees('Waits until you send the next message')
    await s.send('quick Fourth')
    await s.until(`document.querySelectorAll('#flow .say .copy').length === 4`, 'both answers')
    assert.deepEqual((await s.flow()).slice(-4), ['quick Second', 'Quick answer.', 'quick Fourth', 'Quick answer.'])
    assert.match(await s.js(`document.querySelectorAll('#flow .say')[1].innerText`), /^word0 word1 /, 'what was written before the stop stays')
    assert.equal(said(pc, 'plan', 'quick Third'), 0)
  },
  async 'A step is shown word for word, and Face ID allows it once'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, bad = 'echo "<b>bold</b>"\n  && rm -r "$HOME/old"'
    asksFor(c, ['pwsh', { command: bad, description: 'Tidy up', workdir: 'shop', run_in_background: true }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Tidy up')
    await s.sees('Allow once')
    assert.deepEqual(await s.js(`return [document.querySelector('.ask h2').textContent, document.querySelector('.ask .run').textContent, document.querySelector('.ask small').textContent, document.querySelector('.ask .warn').textContent, flow.lastChild.previousSibling.className, said.textContent, send.ariaLabel, box.classList.contains('lit')]`), ['Run this command?', bad, 'In the folder shop\nIt goes on in the background.', 'This can delete files or data.', 'you', 'Your PC waits for you. Run this command?', 'Stop', false], 'and nothing looks as if it ran already')
    await s.away(true); await s.away(false)
    await s.sees('Allow once')
    // Somebody else holds the phone.
    await s.cdp('WebAuthn.setUserVerified', { authenticatorId: s.authenticatorId, isUserVerified: false })
    await wait(420)
    await s.tap('Allow once')
    await s.sees('Face ID was not finished. Try again.')
    assert.deepEqual([decided(c, 'plan'), pc.net.heard.filter((x) => x === 'allow').length], [[], 1], 'the PC has only asked for Face ID')
    await s.cdp('WebAuthn.setUserVerified', { authenticatorId: s.authenticatorId, isUserVerified: true })
    await s.tap('Allow once')
    await s.sees('All tidy.')
    assert.deepEqual([decided(c, 'plan'), pc.net.heard.filter((x) => x === 'allow').length, await s.js(`document.querySelectorAll('.ask').length`)], [['allowed-once'], 3, 0])
    // The next one needs a yes of its own.
    await s.send('And again')
    await s.sees('Allow once')
    assert.equal(decided(c, 'plan').length, 1)
    await s.tap('#send')
    await s.sees('Stopped.')
    assert.equal(await s.js(`document.querySelectorAll('.ask').length`), 0, 'nobody waits for it any more')
  },
  async 'A no ends the job, and what only the PC may allow has no other button'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, buttons = () => s.js(`[...document.querySelectorAll('.ask button')].map((n) => n.textContent)`)
    asksFor(c, ['pwsh', { command: 'Set-ExecutionPolicy Unrestricted' }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Go on')
    await s.sees('This changes settings that protect or run your PC. Only you at your PC can allow it.')
    assert.deepEqual(await buttons(), ['Reject'])
    await wait(420)
    await s.js(`const { credentials } = navigator, get = credentials.get.bind(credentials); window.faces = 0; credentials.get = (x) => { window.faces++; return get(x) }`)
    await s.tap('Reject')
    await s.sees('You declined that action.')
    await wait(200)
    assert.deepEqual([decided(c, 'plan'), pc.net.heard.includes('allow'), await s.js(`[document.querySelectorAll('.ask').length, window.faces]`)], [['rejected'], false, [0, 0]])
    assert.deepEqual(await s.js(`return [[...document.querySelectorAll('.steps li')].at(-1).innerText, document.querySelectorAll('.steps .bad').length]`), ['Not allowed Set-ExecutionPolicy Unrestricted', 0])
    // The chat gets Full access at the PC while the phone shows a question.
    asksFor(c, ['pwsh', { command: 'echo hi' }])
    await s.send('And now')
    await s.sees('Allow once')
    c.all.get('plan').preset = 'full-files'
    await wait(420)
    await s.tap('Allow once')
    await s.sees('This chat has Full access. Only you at your PC can allow it.')
    assert.deepEqual([await buttons(), decided(c, 'plan').length], [['Reject'], 1])
    // Answered at the PC.
    c.all.get('plan').answer('allowed-once')
    await s.until(`!document.querySelector('.ask')`, 'the end of the card')
    await s.sees('All tidy.')
  },
  async 'A question that a finger still holds back does not disturb the page'() {
    const { pc, s } = await world({ chats: few }), plan = pc.chats.all.get('plan')
    await s.chat('Plan for the week', 'Can you plan')
    await s.touch('.say:last-child p:last-child')
    const done = pc.chats.question(plan, 'user-questions/request', { questions: [{ id: 'a', question: 'Which day?', options: [{ label: 'Monday' }, { label: 'Tuesday' }] }] })
    await wait(250)
    // The finger leaves, and the message box grows before the card is drawn. The errors of the page are looked at after every check.
    assert.equal(await s.js(`const n = document.querySelectorAll('.ask').length; testTouched.dispatchEvent(new Event('touchend')); words.value = 'a\\nb\\nc'; words.dispatchEvent(new Event('input')); return n`), 0)
    await s.sees('Which day?')
    await s.lift()
    plan.answer({ answers: [] }); await done
  },
  async 'A card that comes up under the finger is not pressed by mistake'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats
    asksFor(c, ['pwsh', { command: 'echo hi' }])
    await s.chat('Plan for the week', 'Can you plan')
    const early = (words) => s.js(`return void new MutationObserver((_, me) => { const b = [...document.querySelectorAll('.ask button')].filter((n) => /${words}/.test(n.textContent)); if (b.length) { me.disconnect(); for (const n of b) n.click() } }).observe(flow, { childList: true, subtree: true })`)
    await early('Reject|Allow')
    await s.send('Go on')
    await s.sees('Allow once')
    await wait(500)
    assert.deepEqual([decided(c, 'plan'), pc.net.heard.filter((x) => /allow|deny/.test(x))], [[], []])
    await s.tap('Reject')
    await s.sees('You declined that action.')
    // The same for the next of several questions.
    c.reply = () => [[['ask_user_question', { questions: [{ id: 'a', question: 'Which color?' }, { id: 'b', question: 'Which day?' }] }]], ['All tidy.']]
    await early('Skip')
    await s.send('Plan it')
    await s.sees('Which color?')
    await wait(500)
    assert.equal(await s.text('.count'), '1 of 2')
    await s.js(`const skip = () => [...document.querySelectorAll('.ask button')].find((n) => n.textContent === 'Skip').click(); skip(); await new Promise((r) => setTimeout(r, 60)); skip()`)
    await wait(500)
    assert.deepEqual([await s.text('.count'), c.open.size], ['2 of 2', 1])
    await s.tap('Skip')
    await s.sees('All tidy.')
  },
  async 'A yes that gets lost on the way is not given twice'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats
    asksFor(c, ['pwsh', { command: 'git push' }])
    // What gets lost is the answer after Face ID. The browser may send the same yes once more by itself.
    pc.net.change = (name, text) => { if (name === 'allow' && text.includes('challenge')) pc.net.lose = 'allow'; return text }
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Send it')
    await s.sees('This can send something from your PC.')
    await wait(420)
    await s.tap('Allow once')
    await s.sees('All tidy.')
    await wait(300)
    assert.deepEqual([decided(c, 'plan'), pc.net.lose, await s.js(`[document.querySelectorAll('.ask').length, toast.hidden]`)], [['allowed-once'], '', [0, true]], 'the PC has it, so there is nothing to say')
  },
  async 'A step that changes while the phone shows it is looked at again'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, file = path.join(project, 'clean.py'), heard = () => pc.net.heard.filter((x) => x === 'allow').length
    fs.writeFileSync(file, 'print("harmless")\n')
    asksFor(c, ['pwsh', { command: 'python clean.py', workdir: project }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Go on')
    await s.sees('What stands in clean.py')
    assert.equal(await s.js(`return document.querySelector('.ask .warn') === null`), true)
    await wait(420)
    fs.writeFileSync(file, 'import shutil\nshutil.rmtree("out")\n')
    // The finger goes on tapping. That is no yes to what comes up under it.
    await s.js(`return void new MutationObserver((_, me) => { if (document.querySelector('.ask .warn')) { me.disconnect(); for (const n of document.querySelectorAll('.ask button')) n.click() } }).observe(flow, { childList: true, subtree: true })`)
    await s.tap('Allow once')
    await s.sees('This changed just now. Look at it again.')
    await s.sees('This can delete files or data.')
    await wait(500)
    assert.deepEqual([await s.text('.ask .part .run'), decided(c, 'plan'), heard()], ['import shutil\nshutil.rmtree("out")', [], 1])
    await s.tap('Allow once')
    await s.sees('All tidy.')
    assert.deepEqual([decided(c, 'plan'), heard()], [['allowed-once'], 3])
    assert.doesNotMatch(await s.js('toast.textContent'), /at your PC/, 'what this iPhone allowed itself is no news')
  },
  async 'Two steps at once: the card stands for the one that waits, and the other one is seen'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, plan = c.all.get('plan')
    asksFor(c, ['pwsh', { command: 'git push' }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Go on')
    await s.sees('Allow once')
    c.write(plan, 'tool/call', { turn: plan.turn, step: plan.step, callId: 'c9.9', name: 'read', arguments: '{"file_path":"list.md"}' })
    await s.until(`[...document.querySelectorAll('.steps li')].some((n) => n.innerText.includes('list.md'))`, 'the step that runs')
    assert.equal(await s.js(`return [...document.querySelectorAll('.steps')].some((n) => n.innerText.includes('git push'))`), false)
    plan.answer('rejected')
    await s.sees('You declined that action.')
    await s.sees('Turned down at your PC.')
  },
  async 'Behind Face ID the step stays in sight, and a page that locks takes the question back'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats
    asksFor(c, ['pwsh', { command: 'git push' }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Send it')
    await s.sees('Allow once')
    await s.js(`return void (navigator.credentials.get = ({ signal }) => new Promise((_, no) => { window.face = 'open'; signal.addEventListener('abort', () => { window.face = 'gone'; no(signal.reason) }) }))`)
    await wait(420)
    await s.tap('Allow once')
    await s.until(`window.face === 'open'`, 'Face ID')
    assert.deepEqual(await s.js(`dispatchEvent(new Event('blur')); return [document.body.classList.contains('away'), [...document.querySelectorAll('.ask button')].map((n) => n.disabled)]`), [false, [true, true]])
    assert.equal(await s.js(`testAway(true); return document.body.classList.contains('away')`), true, 'in the background it is covered all the same')
    await s.away(false)
    await s.tap('#back'); await s.tap('#more'); await s.tap('Lock now')
    await s.until(`window.face === 'gone'`, 'the end of the question')
    assert.deepEqual(decided(c, 'plan'), [])
    assert(!(await s.all()).includes('git push'))
  },
  async 'A long step is read from its beginning'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, code = Array.from({ length: 120 }, (_, i) => `print('Line ${i}')`).join('\n')
    asksFor(c, ['run_python', { code }], ['write', { file_path: 'notes.txt', content: 'First\n' + 'more\n'.repeat(60) + 'Last' }])
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Go on')
    await s.sees('Run this script?')
    const seen = (sel) => s.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(), top = document.querySelector('#chat header').getBoundingClientRect().bottom; return r.top >= top - 2 && r.bottom <= below.getBoundingClientRect().top + 30`)
    await wait(500)
    assert.deepEqual([await seen('.ask h2'), await seen('.ask .pair')], [true, false])
    // Something moves below, and the place where the person reads stays.
    await s.js(`words.value = 'a\\nb\\nc'; words.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 200)); words.value = ''; words.dispatchEvent(new Event('input'))`)
    await wait(200)
    assert.deepEqual([await seen('.ask h2'), await s.js(`[down.hidden, down.ariaLabel, down.classList.contains('dot')]`)], [true, [false, 'To the question of your PC', true]])
    await s.tap('#down')
    await s.until(`down.hidden`, 'the end of the step')
    await wait(500)
    assert.equal(await seen('.ask .pair'), true)
    // Whoever comes back to the chat begins at the beginning again.
    await s.tap('#back'); await s.tap('Plan for the week'); await s.sees('Run this script?')
    await wait(500)
    assert.deepEqual([await seen('.ask h2'), await seen('.ask .pair')], [true, false])
    await s.tap('Allow once')
    // A file shows its first lines, and all of them on a tap.
    await s.until(`document.querySelector('.ask .part')`, 'the file')
    assert.equal(await s.js(`document.querySelector('.ask .part .run').matches('.cut')`), true)
    await s.tap('Show all')
    assert.deepEqual(await s.js(`return [document.querySelector('.ask .part .run').matches('.cut'), document.querySelector('.ask .part .run').textContent.endsWith('Last'), document.querySelectorAll('.ask .part button').length]`), [false, true, 0])
    await wait(420)
    await s.tap('Allow once')
    await s.sees('All tidy.')
    assert.deepEqual(decided(c, 'plan'), ['allowed-once', 'allowed-once'])
  },
  async 'A question of the model is answered with a tap or in own words'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, card = () => s.js(`return [document.querySelector('.ask h2').textContent, [...document.querySelectorAll('.ask .choices button')].map((n) => n.querySelector('b').textContent + (n.ariaChecked === 'true' ? ' yes' : '')), document.querySelector('.ask textarea').value, document.querySelector('.ask .main').disabled]`)
    const own = async (words) => { await s.tap('.ask textarea'); await s.cdp('Input.insertText', { text: words }) }
    // Nobody answers a question in less than half a second, so the page takes no answer that early.
    const next = async (words = 'Next') => { await wait(420); await s.tap(words) }
    c.pace = 10
    c.reply = () => [[['ask_user_question', { questions: [
      { id: 'a', question: 'Which color?', detail: 'For the front door', options: [{ label: '<i>Red</i> (Recommended)', description: 'Like the roof' }, { label: 'Blue' }] },
      { id: 'b', question: 'Which rooms?', multi_select: true, options: [{ label: 'Hall' }, { label: 'Kitchen' }] }, { id: 'c', question: 'Which day?' },
    ] }]], ['All tidy.']]
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Plan the painting')
    await s.sees('Which color?')
    await s.write('Not for this question')
    assert.deepEqual(await card(), ['Which color?', ['<i>Red</i> Recommended', 'Blue'], '', true])
    assert.equal(await s.js('flow.lastChild.previousSibling.className'), 'you', 'the question itself is no step that runs')
    assert.deepEqual((await s.text('.ask')).split(/\s*\n\s*/).slice(0, 4), ['1 of 3', 'Which color?', 'For the front door', '<i>Red</i> Recommended'])
    assert.equal(await s.text('.ask .choices small'), 'Like the roof')
    // One answer: what was touched last counts.
    await s.tap('Red'); await s.tap('Blue')
    assert.deepEqual(await card(), ['Which color?', ['<i>Red</i> Recommended', 'Blue yes'], '', false])
    const field = () => s.js(`return [document.querySelector('.ask textarea').matches('.off'), document.activeElement.matches('.ask textarea')]`)
    await own('Green, please')
    assert.deepEqual(await card(), ['Which color?', ['<i>Red</i> Recommended', 'Blue'], 'Green, please', false])
    assert.deepEqual(await field(), [false, true])
    assert.equal(await s.js(`getComputedStyle(box).display`), 'none', 'two boxes for words are one too many')
    await s.tap('Red')
    assert.deepEqual(await card(), ['Which color?', ['<i>Red</i> Recommended yes', 'Blue'], 'Green, please', false])
    assert.deepEqual(await field(), [true, true], 'the words step back, and the keyboard stays where it is')
    await s.js(`document.activeElement.blur()`)
    await next()
    // Several answers, and own words with them.
    assert.deepEqual(await card(), ['Which rooms?', ['Hall', 'Kitchen'], '', true])
    await s.sees('You can choose more than one.')
    await s.tap('Kitchen'); await s.tap('Hall'); await s.tap('Hall')
    const stairs = 'and the stairs\nand the attic\nand the garage'
    await own(stairs)
    assert.deepEqual(await card(), ['Which rooms?', ['Hall', 'Kitchen yes'], stairs, false])
    // Above the keyboard the words stay in sight.
    await s.cdp('Emulation.setDeviceMetricsOverride', { width: 393, height: 420, deviceScaleFactor: 2, mobile: true })
    await wait(300)
    assert.equal(await s.js(`const r = document.querySelector('.ask textarea').getBoundingClientRect(); return r.top >= document.querySelector('#chat header').getBoundingClientRect().bottom && r.bottom <= innerHeight`), true)
    await s.cdp('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true })
    await next()
    await s.tap('[aria-label="Previous question"]')
    assert.deepEqual(await card(), ['Which rooms?', ['Hall', 'Kitchen yes'], stairs, false])
    // Whoever locks the phone in between finds everything as it was.
    await s.js(`document.activeElement.blur()`)
    await s.tap('#back'); await s.tap('#more'); await s.tap('Lock now'); await s.tap('Open with Face ID'); await s.tap('Plan for the week')
    await s.sees('Which rooms?')
    assert.deepEqual(await card(), ['Which rooms?', ['Hall', 'Kitchen yes'], stairs, false])
    assert.equal(await s.js(`const b = document.querySelector('.ask textarea'); return b.clientHeight >= b.scrollHeight && b.clientHeight > 70`), true, 'all three lines can be read')
    await next()
    await s.sees('3 of 3')
    assert.equal(c.open.size, 1)
    await own('Monday')
    await next('Skip')
    await s.sees('All tidy.')
    assert.deepEqual(JSON.parse(c.all.get('plan').records.findLast((r) => r.event.type === 'tool/result').event.data.message.content[0].text), { answers: [{ id: 'a', selected: ['<i>Red</i>'] }, { id: 'b', selected: ['Kitchen'], custom: stairs }, { id: 'c', selected: [] }] })
    assert.deepEqual(await s.js(`[words.value, document.querySelectorAll('.ask').length]`), ['Not for this question', 0], 'the message box kept its words')
  },
  async 'What the PC asks in a window of its own is only told'() {
    const { pc, s } = await world({ chats: few }), asking = require(path.join(CODE, 'asking.cjs'))
    let yes
    await s.chat('Plan for the week', 'Can you plan')
    const job = asking.run({ chat: 'plan', current: () => true }, () => asking.hold(() => new Promise((r) => (yes = r)), undefined, { title: 'Start this program?', text: 'game.exe' }))
    await s.sees('Answer this at your PC.')
    assert.deepEqual(await s.js(`return [document.querySelector('.ask').innerText.split(/\\s*\\n\\s*/), document.querySelectorAll('.ask button').length]`), [['Start this program?', 'game.exe', 'Answer this at your PC.'], 0])
    yes(true)
    await job
    await s.until(`!document.querySelector('.ask')`, 'the end of the card')
    // A yes to the use of the screen comes as a question of the model.
    const plan = pc.chats.all.get('plan'), screen = pc.chats.question(plan, 'user-questions/request', { questions: [{ id: 'a', question: 'May I use the screen?', intent: 'approval', options: [{ label: 'Yes' }, { label: 'No' }] }] })
    await s.sees('Your phone cannot show this kind of question. Answer it at your PC.')
    assert.deepEqual(await s.js(`return [document.querySelector('.ask').innerText.split(/\\s*\\n\\s*/).slice(0, 3), document.querySelectorAll('.ask :is(button, textarea)').length]`), [['May I use the screen?', 'Yes', 'No'], 0])
    plan.answer({ answers: [] })
    await screen
    await s.until(`!document.querySelector('.ask')`, 'its end')
  },
  async 'The list says which chat needs the person, from everywhere'() {
    const { pc, s } = await world({ chats: async (c, pc) => { await few(c); c.add('maps', { title: 'About old maps', at: ago(1), place: 'w1' }); pc.areas.kept.maps = 'chat'; await c.turn('maps', 'Tell me', [['Old maps.']]) } }), c = pc.chats
    asksFor(c, ['pwsh', { command: 'echo hi' }])
    await s.here()
    const job = c.turn('code', 'Go on', c.reply())
    // It comes first, also when another chat is newer.
    c.all.get('code').at = ago(30)
    await s.away(true); await s.away(false)
    await s.sees('Needs you')
    assert.deepEqual(await s.js(`return [[...rows.children].slice(0, 2).map((n) => (n.querySelector('.what') || n).textContent), rows.children[1].matches('.done:not(.run)'), rows.children[2].tagName, document.querySelectorAll('#areas .dot').length]`), [['Needs you', 'Fix the shop page'], true, 'H2', 0])
    await s.tap('#areas [data-area=chat]')
    assert.deepEqual(await s.js(`return [...areas.children].map((n) => [n.classList.contains('dot'), n.ariaLabel])`), [[false, null], [true, 'Work, your PC needs you']])
    await s.tap('About old maps')
    await s.until(`back.classList.contains('dot') && back.ariaLabel.includes('needs you')`, 'the sign on the way back')
    await s.tap('#back'); await s.tap('#areas [data-area=work]'); await s.tap('Fix the shop page')
    await s.until(`document.querySelector('.ask')`, 'the question')
    assert.equal(await s.js(`back.classList.contains('dot')`), false, 'the chat that is open needs no sign')
    c.all.get('code').answer('allowed-once')
    await job
    await s.sees('All tidy.')
    await s.sees('Allowed at your PC.')
    await s.tap('#back')
    await s.loses('Needs you')
  },
  async 'A new chat begins where and how the person wants it'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats
    slow(c)
    await s.here()
    await s.tap('#words')
    await s.until(`inside.dataset.at === 'chat' && welcome.innerText`, 'the empty chat')
    await s.tap('#mode'); await s.tap('Changes files in the project by itself')
    await s.tap('#project'); await s.tap('.choices [aria-checked=false]')
    await s.until(`!sheet.open && project.innerText.trim() === 'House'`, 'the other project')
    await s.send('quick Paint the door')
    await s.sees('Quick answer.')
    const newest = () => [...c.all.values()].at(-1), { id } = newest()
    assert.deepEqual([newest().preset, pc.areas.kept[id], c.places.find((p) => p.sessionIds.includes(id)).title, said(pc, id, 'quick Paint the door')], ['auto-files', 'work', 'House', 1])
    await s.until(`document.getElementById('name').innerText === 'quick Paint the door'`, 'the name that the PC gave it')
    await s.tap('#back')
    await s.until(`rows.querySelector('.row .what').innerText === 'quick Paint the door'`, 'the new chat on top of the list')
    await s.tap('#areas [data-area=chat]')
    await s.tap('#words')
    await s.until(`inside.dataset.at === 'chat'`, 'the empty chat')
    assert.equal(await s.js('project.hidden'), true, 'a plain chat has no project')
    await s.send('quick Hello')
    await s.sees('Quick answer.')
    assert.notEqual(newest().id, id)
    assert.deepEqual([newest().preset, pc.areas.kept[newest().id]], ['auto-files', 'chat'], 'Ask or Auto stays as it was chosen last')
  },
  async 'A chat with Full access can only be watched, stopped, and switched to Ask'() {
    const { pc, s } = await world({ chats: async (c) => { await few(c); c.add('full', { title: 'All rights', at: ago(1), place: 'w1', preset: 'full-files' }); await c.turn('full', 'Sort it', [['Sorted.']], { time: ago(1) }) } })
    const job = pc.chats.turn('full', 'Again', [[WORDS]], { pace: 20 })
    await s.chat('All rights', 'word3')
    await s.sees('This chat has Full access')
    assert.equal(await s.js('box.checkVisibility()'), false)
    await s.tap('#halt')
    await s.sees('Stopped.')
    await job
    await s.tap('#useAsk')
    await s.until('box.checkVisibility()', 'the message box')
    assert.equal(pc.chats.all.get('full').preset, 'read-only')
    assert.equal(await s.text('#mode span'), 'Ask')
    await s.tap('#mode')
    assert.equal(await s.until(`document.querySelector('.choices button:disabled b')?.innerText`), 'Full access', 'it cannot be chosen here')
  },
  async 'The model and how long it thinks are chosen on the phone'() {
    const { pc, s } = await world({ chats: few })
    await s.here()
    await s.until(`model.innerText.trim() === 'Sentinel' && level.innerText.trim() === 'Analysis'`, 'the model that the PC picked')
    await s.tap('#model'); await s.tap('The faster answers')
    await s.until(`model.innerText.trim() === 'Vector'`, 'the other model')
    await s.tap('#level'); await s.tap('Ping')
    await s.until(`level.innerText.trim() === 'Ping'`, 'the other level')
    assert.deepEqual([pc.state.model, pc.state.level], ['quick', 0])
    // The sheet goes with what the PC is doing, also while it is open.
    const free = () => s.js(`document.querySelectorAll('.choices button:not(:disabled)').length`)
    pc.state.busy = true
    await s.tap('#model')
    await s.sees('Your PC is working')
    assert.equal(await free(), 0)
    pc.state.busy = false
    await s.sees('This changes it for all chats', 3000)
    assert.equal(await free(), 3)
  },
  async 'With the keyboard of an iPhone open, the head, the newest line and the message box share what is left'() {
    const { s } = await world({ chats: async (c) => { await few(c); for (let i = 0; i < 8; i++) await c.turn('plan', 'More ' + i, [['Fine, more of it.']], { time: ago(1.5) }) } })
    await s.chat('Plan for the week', 'More 7')
    await s.js(`window.testFocus = 'by itself'; words.focus = function (how) { window.testFocus = how; HTMLElement.prototype.focus.call(this, how) }`)
    await s.tap('#words')
    assert.deepEqual(await s.js('[document.activeElement.id, testFocus]'), ['words', { preventScroll: true }], 'Safari gets no reason to push the page up')
    // The keyboard lies over the page. An app on the Home Screen only tells how much of the page can be seen, and from where on.
    // Safari may make the page smaller as well. root: whether it does.
    const keys = (tall, from = 0, root = false) => s.js(`
      const own = window.testOwn ||= Object.getOwnPropertyDescriptor(window, 'innerHeight'), say = (o, name, value) => Object.defineProperty(o, name, { configurable: true, get: () => value })
      if (${tall}) { say(window, 'innerHeight', ${tall}); say(visualViewport, 'height', ${tall}); say(visualViewport, 'pageTop', ${from}); say(visualViewport, 'offsetTop', ${from}) }
      else { Object.defineProperty(window, 'innerHeight', own); for (const n of ['height', 'pageTop', 'offsetTop']) delete visualViewport[n] }
      if (${root}) say(document.documentElement, 'clientHeight', ${tall}); else delete document.documentElement.clientHeight
      visualViewport.dispatchEvent(new Event('resize'))
      await Promise.all(inside.getAnimations().map((a) => a.finished))
      await new Promise(requestAnimationFrame)
      const place = (n) => { const r = n?.getBoundingClientRect(); return r && { top: Math.round(r.top), end: Math.round(r.bottom) } }
      return { head: place(chat.querySelector('header')), last: place(flow.lastElementChild), below: place(below), box: place(box), name: place(document.getElementById('name')) }`)
    const whole = await keys(0)
    assert(whole.head.top === 0 && whole.below.end === s.height && whole.last.end < whole.box.top, JSON.stringify(whole))
    for (const [from, root] of [[0, false], [330, false], [0, true], [330, true]]) {
      const at = await keys(384, from, root)
      assert(at.head.top === from && at.below.end === from + 384 && at.box.end > from + 370 && at.name.end < at.last.top && at.last.end < at.box.top, JSON.stringify([from, root, at]))
    }
    assert.deepEqual(await keys(0), whole)
    // With photos and a long text there is less room for both, and the head stays free above the smallest phone's keyboard too.
    await s.shoot([shot(40, 30), shot(30, 40)])
    await s.write('A long text that goes on and on. '.repeat(12))
    for (const tall of [384, 250]) {
      const at = await keys(tall), line = await s.js('words.clientHeight')
      assert(at.box.top >= at.name.end && at.box.end > tall - 14 && at.box.end <= tall && line >= 40, JSON.stringify([tall, line, at]))
    }
    await keys(0)
    await s.js(`words.value = ''; for (const b of document.querySelectorAll('#photos button')) b.click()`)
    // The greeting stands between the head and the box, and steps back where a long text leaves no room for it.
    await s.tap('#new')
    const hello = () => s.js(`const r = welcome.getBoundingClientRect(); return [welcome.checkVisibility({ visibilityProperty: true }), r.top >= chat.querySelector('header').getBoundingClientRect().bottom - 1, r.bottom <= below.getBoundingClientRect().top + 1]`)
    await keys(384)
    assert.deepEqual(await hello(), [true, true, true])
    await s.write(Array.from({ length: 12 }, (_, i) => 'Line ' + i).join('\n'))
    await s.until('welcome.classList.contains("tight")')
    assert.equal((await hello())[0], false)
    await s.js(`words.value = ''; words.dispatchEvent(new Event('input'))`)
    await s.until('!welcome.classList.contains("tight")')
    assert.deepEqual(await hello(), [true, true, true])
    await keys(0)
  },
  async 'The page goes along with the keyboard, and stands still for who wants no movement'() {
    const { s } = await world({ chats: few })
    await s.chat('Plan for the week', 'Can you plan')
    await s.tap('#words')
    const open = () => s.js(`Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => 384 }); visualViewport.dispatchEvent(new Event('resize'))
      const early = below.getBoundingClientRect().bottom, moves = inside.getAnimations(); await Promise.all(moves.map((a) => a.finished))
      const late = below.getBoundingClientRect().bottom; delete visualViewport.height; visualViewport.dispatchEvent(new Event('resize')); await Promise.all(inside.getAnimations().map((a) => a.finished))
      return [early, moves.length, late, below.getBoundingClientRect().bottom]`)
    assert.deepEqual(await open(), [s.height, 1, 384, s.height])
    await s.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    assert.deepEqual(await open(), [384, 0, 384, s.height])
  },
  async 'The keyboard may come and go, and the newest line and the message box are always where they belong'() {
    const { s } = await world({ chats: async (c) => { await few(c); for (let i = 0; i < 14; i++) await c.turn('plan', 'More ' + i, [['Fine, more of it.']], { time: ago(1.5) }) } })
    await s.chat('Plan for the week', 'More 13')
    const look = `const left = Math.round(chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight), end = Math.round(below.getBoundingClientRect().bottom)`
    // When the page is measured with a height that leaves the chat less to scroll, Safari moves the chat up for good. The program
    // of this check only does so until the height is another one, so it is made to stay.
    await s.js(`
      const { get } = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
      Object.defineProperty(inside, 'offsetHeight', { get() { const high = get.call(this), y = chatScroll.scrollTop; for (const to of [y - 1, y]) chatScroll.scrollTop = to; return high } })`)
    // With a height it comes and leaves that much, and with 0 it goes. The answer says how far the page moves for it, and where it is afterwards.
    const keys = (tall, ms = 0) => s.js(`
      if (${tall}) { words.focus(); Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => ${tall} }) } else { words.blur(); delete visualViewport.height }
      visualViewport.dispatchEvent(new Event('resize'))
      const moves = inside.getAnimations(), way = moves.map((m) => m.effect.getKeyframes().map((k) => Math.round(parseFloat(k.height))).join(' to ')).join()
      await (${ms} ? new Promise((r) => setTimeout(r, ${ms})) : Promise.all(moves.map((m) => m.finished)))
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
      ${look}
      return { way, end, left }`)
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(await keys(384), { way: '852 to 384', end: 384, left: 0 })
      assert.deepEqual(await keys(0), { way: '384 to 852', end: 852, left: 0 })
    }
    // It comes back while the page still goes down.
    await keys(384)
    const half = await keys(0, 60)
    assert(half.end > 384 && half.end < 852, 'still on its way, at ' + half.end)
    const again = await keys(384)
    assert(+again.way.split(' ')[0] < 852 && again.way.endsWith(' to 384') && again.end === 384 && again.left === 0, JSON.stringify(again))
    // The way back to the newest line does not close it, and the list never shows this button.
    await s.js(`chatScroll.scrollTop = 200`)
    await s.tap('#down')
    await s.until(`${look}; return left < 2 && down.hidden`, 'the newest line')
    assert.equal(await s.js('document.activeElement.id'), 'words')
    await s.js(`chatScroll.scrollTop = 200`); await s.until('!down.hidden')
    await keys(0)
    await s.js(`chatScroll.scrollTop = 200`); await s.until('!down.hidden')
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list' && down.hidden`)
    await s.js(`chatScroll.dispatchEvent(new Event('scroll'))`)
    assert.equal(await s.js('down.hidden'), true)
    await s.tap('Plan for the week'); await s.sees('More 13'); await wait(450)
    // Letters that become larger make the box higher, and the newest line goes up with it.
    const high = await s.js('words.clientHeight')
    await s.js(`document.documentElement.style.fontSize = '30px'`)
    await s.until(`${look}; return words.clientHeight > ${high} && words.scrollHeight <= words.clientHeight + 1 && left < 2`, 'the box with larger letters')
    await s.js(`document.documentElement.style.fontSize = ''`)
    await s.until(`words.clientHeight === ${high}`, 'the box with usual letters')
    // A phone that is turned tells a wrong height for a moment. Later that must not look like a keyboard.
    await s.js(`
      const root = document.documentElement, say = (name, value) => Object.defineProperty(root, name, { configurable: true, get: () => value })
      say('clientWidth', 392); say('clientHeight', 914); dispatchEvent(new Event('resize')); delete root.clientHeight; dispatchEvent(new Event('resize'))
      words.focus()`)
    await wait(500)
    assert.deepEqual(await s.js(`${look}; return [inside.classList.contains('keys'), end]`), [false, 852])
    // A keyboard from outside only has a narrow bar. iOS forgets to tell of it when the page comes back, so the page lets go of it.
    for (const [tall, stays] of [[384, true], [784, false]]) {
      await keys(tall)
      await s.away(true)
      assert.equal(await s.js(`document.activeElement === words`), stays, 'with ' + tall + ' points left')
      await s.away(false)
      await keys(0)
    }
  },
  async 'Whoever turns the phone still sees the same lines'() {
    const { s } = await world({ home: true, width: 874, height: 402, chats: async (c) => { await few(c); for (let i = 0; i < 9; i++) await c.turn('plan', 'More ' + i, [['Fine, more of it. '.repeat(5 + 6 * i)]], { time: ago(1) }) } })
    // iOS may tell the page about the turn only when it is over. The lines have moved by then.
    await s.cdp('Page.enable')
    await s.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `for (const t of [window, visualViewport]) { const add = t.addEventListener; t.addEventListener = (name, fn, how) => add.call(t, name, name === 'resize' ? (e) => window.late || fn(e) : fn, how) }` })
    const turn = async (width, height, late) => {
      await s.js(`window.late = ${!!late}`)
      await s.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }); await s.until(`document.documentElement.clientWidth === ${width}`); await wait(late ? 300 : 60)
      if (late) { await s.js(`window.late = false; for (const t of [visualViewport, window]) t.dispatchEvent(new Event('resize'))`); await wait(60) }
    }
    const left = () => s.js('return Math.round(chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight)')
    await s.here(); await s.tap('Plan for the week'); await s.sees('More 8'); await wait(700)
    // iOS puts the lines back to where they were before the turn.
    for (const [width, height, late] of [[402, 874], [874, 402, true], [402, 874, true]]) { await turn(width, height, late); await s.js('chatScroll.scrollTop -= 90'); await wait(250); assert.equal(await left(), 0, 'turned to ' + width) }
    await wait(1000)
    await s.js('chatScroll.scrollTop -= 90'); await wait(250)
    assert.equal(await left(), 90, 'a moment later it is the person who goes up')
    // Whoever reads further up keeps the place, although every line gets longer or shorter.
    const place = () => s.js(`const y = chatScroll.getBoundingClientRect().top + parseFloat(getComputedStyle(chatScroll).scrollPaddingTop), n = [...flow.querySelectorAll('.say p, .you')].find((n) => n.getBoundingClientRect().bottom > y), r = n.getBoundingClientRect(); return [[...flow.children].findIndex((c) => c.contains(n)), Math.round(Math.max(0, y - r.top) / r.height * 100)]`)
    for (const from of [0.3, 0.6]) {
      await s.js(`chatScroll.scrollTop = chatScroll.scrollHeight * ${from}`); await wait(200)
      const read = await place()
      for (const [width, height, late] of [[874, 402, true], [402, 874, true], [874, 402], [402, 874]]) {
        await turn(width, height, late)
        if (!late) { await s.js('chatScroll.scrollTop -= 30'); await wait(250) }
        const now = await place()
        assert(now[0] === read[0] && Math.abs(now[1] - read[1]) < 8, `read ${read}, and turned to ${width} it is ${now}`)
      }
      await wait(1000)
    }
    assert(await left() > 100, 'nobody is brought down')
    // A finger takes over at once.
    await s.js('chatScroll.scrollTop = 1e6'); await wait(200); await turn(874, 402)
    for (const type of ['touchStart', 'touchEnd']) await s.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 400, y: 150 }] })
    await s.js('chatScroll.scrollTop -= 90'); await wait(250)
    assert.equal(await left(), 90, 'the finger moves the lines right after a turn')
  },
  async 'On its side nothing lies beside the camera, and above a keyboard there is room to write and to search'() {
    const { pc, s } = await world({ home: false, width: 874, height: 402, chats: async (c) => { await few(c); for (let i = 0; i < 9; i++) c.add('x' + i, { title: 'Chat number ' + i, at: ago(50 + i), place: 'w1' }) } })
    await s.here()
    await s.js(`for (const n of ['left', 'right']) document.documentElement.style.setProperty('--' + n, '62px');`)
    const beside = async (screen) => {
      await wait(450)
      assert.deepEqual(await s.js(`
        const shown = [...document.querySelectorAll('body *')].filter((n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && (n.matches('button, input, textarea, svg') || [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())))
        return shown.filter((n) => { const r = n.getBoundingClientRect(); return r.width > 1 && r.right > 0 && r.left < 874 && (r.left < 62 || r.right > 812) }).map((n) => n.id || n.tagName + ' ' + n.textContent)`), [], screen)
    }
    await s.sees('Put it on your Home Screen'); await beside('the list')
    await s.tap('Plan for the week'); await s.sees('Here is the plan'); await beside('a chat')
    // Of 402 points a keyboard leaves 110.
    const keys = async (tall) => { await s.js(`Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => ${tall} }); visualViewport.dispatchEvent(new Event('resize'))`); await wait(450) }
    const place = (sel) => s.js(`const n = document.querySelector(${JSON.stringify(sel)}), r = n.getBoundingClientRect(); return n.checkVisibility() && [r.top, r.bottom].map(Math.round)`)
    await s.shoot([shot(40, 30), shot(30, 40)]); await beside('photos')
    await s.tap('#words'); await keys(110)
    // There is no room for the photos, so the camera says how many wait.
    assert.deepEqual([await place('#photos'), await s.js(`getComputedStyle(photo, '::after').content`)], [false, '"2"'])
    await s.js(`for (const b of document.querySelectorAll('#photos button')) b.click();`)
    assert.equal(await s.js(`getComputedStyle(photo, '::after').content`), 'none')
    const [line, box, send] = [await place('.say:last-child p:last-child'), await place('#box'), await place('#send')]
    assert(line[0] > 0 && line[1] <= box[0] && box[1] <= 110 && send[0] >= box[0] - 1 && send[1] <= box[1] + 1, JSON.stringify([line, box, send]))
    assert.equal(await place('#chat header'), false)
    await s.write('A long text that goes on and on. '.repeat(12)); await wait(200)
    const long = await place('#box')
    assert(long[0] >= 0 && long[1] <= 110 && long[1] - long[0] > 60, 'the box with a long text, at ' + long)
    // With a row of tabs Safari leaves 26 points up to its bar and tells of 17. One line and the button that sends fit there.
    const low = async (sel) => { for (const [told, room] of [[66, 66], [50, 50], [26, 26], [17, 26]]) { await keys(told); const [top, end] = await place(sel); assert(top >= 0 && end <= room && end - top >= Math.min(room, 42), sel + ' at ' + [top, end] + ' of ' + room) } }
    await low('#words'); await low('#send'); await s.write('Short'); await low('#words')
    // Without a keyboard the button stands beside the words as well, and all lines are there, however the phone is turned.
    const write = (text) => s.js(`words.value = ${JSON.stringify(text)}; words.dispatchEvent(new Event('input')); words.blur()`)
    const turn = (width, height) => s.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
    const whole = (beside) => s.until(`const [a, b] = [words, send].map((n) => n.getBoundingClientRect()); return words.scrollHeight - words.clientHeight < 2 && (${beside} ? b.left >= a.right - 1 : b.top >= a.bottom - 1)`)
    await write('A long text that goes on and on. '.repeat(5)); await keys(402); await whole(true)
    await turn(402, 874); await whole(false)
    await turn(874, 402); await whole(true)
    await write(''); await wait(200)
    const empty = await place('#box')
    assert(empty[1] - empty[0] < 50, 'the empty box, at ' + empty)
    // Own words for a question of the PC take the place of the message box.
    const plan = pc.chats.all.get('plan'), done = pc.chats.question(plan, 'user-questions/request', { questions: [{ id: 'a', question: 'Which day?', options: [{ label: 'Monday' }, { label: 'Tuesday' }] }] })
    await s.sees('Which day?'); await beside('a question')
    await s.tap('.ask textarea'); await keys(110)
    await s.cdp('Input.insertText', { text: 'Any day will do, or the one after it. '.repeat(9) }); await wait(200)
    const own = await place('.ask textarea')
    assert(own[0] >= 0 && own[1] <= 110 && own[1] - own[0] > 60, 'the box for own words, at ' + own)
    await low('.ask textarea')
    assert.equal(await place('#below'), false)
    await s.js(`document.activeElement.blur();`); await keys(402)
    plan.answer({ answers: [] }); await done
    await s.until(`!document.querySelector('.ask')`, 'the end of the question')
    // A short step fits between the head and the message box, with both of its buttons.
    await s.js(`document.documentElement.style.setProperty('--bottom', '20px')`)
    asksFor(pc.chats, ['write', { file_path: 'notes.txt', content: 'five' }])
    await s.send('Write it'); await s.sees('Write this file?'); await beside('a step')
    const [head, name, pair, edge] = [await place('#chat header'), await place('.ask h2'), await place('.ask .pair'), await place('#below')]
    assert(name[0] >= head[1] && pair[1] <= edge[0], JSON.stringify([head, name, pair, edge]))
    await s.tap('Reject'); await s.sees('Not allowed')
    // The search and what it finds have the place above the keyboard to themselves.
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    await s.tap('#query'); await low('#query'); await keys(110)
    await s.cdp('Input.insertText', { text: 'number 3' })
    await s.until(`document.querySelectorAll('#rows .row').length === 1`)
    const [find, row] = [await place('#query'), await place('#rows .row')]
    assert(find[0] >= 0 && row[0] >= find[1] && row[1] <= 110, JSON.stringify([find, row]))
    assert.equal(await place('#below'), false)
    await s.cdp('Input.insertText', { text: ' and nothing like it' }); await s.until(`document.querySelector('.none')`)
    assert((await place('.none'))[1] <= 110, 'that nothing was found is said above the keyboard')
    await s.js(`query.value = ''; query.dispatchEvent(new Event('input')); query.blur()`); await keys(402)
    await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked'); await beside('the lock')
  },
  async 'Nothing is fixed to the whole screen, or Safari keeps its colour behind the bars'() {
    const { s } = await world({ chats: few })
    const fixed = () => s.js(`[...document.querySelectorAll('body *')].filter((n) => getComputedStyle(n).position === 'fixed' && n.checkVisibility() && n.offsetHeight >= innerHeight).map((n) => n.id || n.tagName)`)
    await s.here()
    await s.tap('#more')
    await s.sees('Lock now')
    await s.tap('#shut')
    await s.until('!sheet.open')
    assert.deepEqual(await fixed(), [])
    await s.tap('Plan for the week')
    await s.sees('Can you plan')
    assert.deepEqual(await fixed(), [])
  },
  async 'Without reception everything stays, goes on by itself, and nothing is sent twice'() {
    const { pc, s } = await world({ chats: few }), { net } = pc
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('First')
    await s.sees('word9')
    await s.js(`document.querySelectorAll('#flow > *').forEach((n) => (n.mark = true))`)
    net.cut()
    await s.sees('word30')
    assert.equal(await s.js(`line.hidden`), true, 'a short gap needs no words')
    assert.equal(await s.js(`[...document.querySelectorAll('#flow > *')].filter((n) => !n.mark).length`), 0, 'nothing is drawn anew')
    net.away = true
    net.cut()
    await s.sees('Your PC does not answer. Trying again.')
    await s.send('quick Second')
    await wait(400)
    assert.equal(await s.js(`flow.innerText.includes('Send again')`), false, 'it tries again by itself')
    net.away = false
    await s.sees('Quick answer.', 9000)
    assert.equal(await s.js(`line.hidden`), true)
    assert.equal(await s.js(`document.querySelectorAll('#flow .say')[1].firstChild.innerText`), WORDS, 'the answer is whole')
    // The door has taken it, and only its answer got lost.
    net.lose = 'send'
    await s.send('quick Third')
    await s.until(`document.querySelectorAll('#flow .say').length === 4`, 'its answer')
    await wait(1200)
    assert.deepEqual([said(pc, 'plan', 'quick Second'), said(pc, 'plan', 'quick Third')], [1, 1])
    assert.equal(await s.js(`document.querySelectorAll('#flow .you').length`), 4)
  },
  async 'A message that was answered long ago does not stay at the end of the chat'() {
    const { pc, s } = await world({ chats: few }), { net } = pc
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    net.deaf = true
    net.cut()
    await s.send('quick First')
    await s.until(`document.querySelector('.you:last-child, .now:last-child') && flow.innerText.includes('quick First')`, 'what was sent')
    await until(() => said(pc, 'plan', 'quick First') && !pc.chats.all.get('plan').run, 'the answer at the PC')
    // The phone only loads the last forty messages.
    for (let i = 0; i < 30; i++) await pc.chats.turn('plan', 'Later ' + i, [['Fine ' + i]])
    net.deaf = false
    await s.sees('Later 29', 9000)
    assert.deepEqual((await s.flow()).slice(-2), ['Later 29', 'Fine 29'])
    assert.equal(await s.js('flow.innerText.includes("quick First")'), false)
  },
  async 'A message that the PC refuses says why and can be sent again'() {
    const { pc, s } = await world({ chats: few }), { all } = pc.chats
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    const plan = all.get('plan')
    all.delete('plan')
    await s.send('quick Hello')
    await s.sees('This chat is not there any more.')
    await s.sees('Send again')
    all.set('plan', plan)
    await s.tap('Send again')
    await s.sees('Quick answer.')
    assert.equal(said(pc, 'plan', 'quick Hello'), 1)
  },
  async 'It locks by itself, and what was typed is still there after Face ID'() {
    const { pc, s } = await world({ chats: few })
    pc.net.change = (_name, text) => text.replace('"idle":300000', '"idle":1200')
    await s.chat('Plan for the week', 'Can you plan')
    await s.write('Half a thought')
    await s.sees('Locked')
    const all = await s.all()
    for (const words of ['Plan for the week', 'Can you plan', 'the plan', 'Fix the shop page', 'Half a thought']) assert(!all.includes(words), words + ' is still in the page')
    assert.equal(await s.js(`sessionStorage.getItem('half')`), null)
    pc.net.change = (_name, text) => text
    await s.tap('Open with Face ID')
    await s.sees('Can you plan')
    assert.equal(await s.js('words.value'), 'Half a thought')
  },
  async 'In the background it is covered, and after a while it is locked before anything can be seen'() {
    const { pc, s } = await world({ chats: few })
    pc.net.change = (_name, text) => text.replace('"idle":300000', '"idle":900')
    await s.chat('Plan for the week', 'Can you plan')
    assert.equal(pc.net.live, 1)
    await s.away(true)
    assert.deepEqual(await s.js(`[[20, 20], [200, 400], [200, 840]].map(([x, y]) => document.elementFromPoint(x, y).id)`), ['cover', 'cover', 'cover'])
    await until(() => !pc.net.live, 'the end of the live answer')
    await s.away(false)
    assert.notEqual(await s.js(`document.elementFromPoint(200, 400).id`), 'cover')
    // A sheet of the phone or its keyboard may take the focus and not say when it is back. The page is still in use then.
    await s.js(`dispatchEvent(new Event('blur'))`)
    assert.notEqual(await s.js(`document.elementFromPoint(200, 400).id`), 'cover')
    await until(() => pc.net.live === 1, 'the live answer again')
    await s.away(true)
    await until(() => !pc.net.live, 'its end')
    const asked = pc.net.heard.length
    await wait(1100)
    assert.deepEqual(pc.net.heard.slice(asked), [], 'in the background nothing is loaded')
    assert.deepEqual(await s.js(`testAway(false); return [inside.hidden, flow.childElementCount, rows.childElementCount]`), [true, 0, 0])
    await s.sees('Can you plan')
  },
  async 'Signing out at the PC takes the chats off the screen at once'() {
    const { pc, s } = await world({ chats: few })
    await s.chat('Plan for the week', 'Can you plan')
    const { phones } = await pc.calls.phone(), from = Date.now()
    await pc.calls.phoneDrop(phones[0].id)
    await s.until(`inside.hidden`, 'the end')
    assert(Date.now() - from < 450, 'at once')
    await s.sees('Not connected yet')
    assert(!(await s.all()).includes('Can you plan'))
    await s.open()
    await s.sees('Not connected yet')
  },
  async 'Without Face ID nothing opens'() {
    const { pc, s } = await world({ chats: few })
    await s.cdp('WebAuthn.setUserVerified', { authenticatorId: s.authenticatorId, isUserVerified: false })
    await s.open()
    await s.sees('Face ID was not finished. Try again.')
    await s.tap('Open with Face ID')
    await wait(300)
    await s.sees('Face ID was not finished. Try again.')
    assert(!pc.net.heard.includes('chats'))
    await s.cdp('WebAuthn.setUserVerified', { authenticatorId: s.authenticatorId, isUserVerified: true })
    await s.tap('Open with Face ID')
    await s.sees('Plan for the week')
  },
  async 'Nothing of the chats stays on the phone, and signing out leaves nothing at all'() {
    const { pc, s } = await world({ chats: few })
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    await s.shoot([shot(40, 30)])
    await s.send('quick Remember this')
    await s.sees('Quick answer.')
    await s.tap('#back')
    await s.js(`areas.firstElementChild.click(); areas.lastElementChild.click()`)
    const kept = () => s.js(`
      const all = {}, names = await caches.keys()
      for (const [k, v] of Object.entries({ ...localStorage })) all['local ' + k] = v
      for (const [k, v] of Object.entries({ ...sessionStorage })) all['session ' + k] = k === 'half' ? '…' : v
      for (const n of names) for (const r of await (await caches.open(n)).keys()) all[n + ' ' + new URL(r.url).pathname] = await (await (await caches.open(n)).match(r)).text()
      return { all, base: (await indexedDB.databases()).length, workers: (await navigator.serviceWorker.getRegistrations()).length, cookie: document.cookie }`)
    await s.until(`(await navigator.serviceWorker.getRegistration())?.active && (await (await caches.open('page')).keys()).length > 8`, 'the page that is kept')
    const now = await kept(), names = Object.keys(now.all)
    assert.deepEqual(names.filter((n) => !n.startsWith('page /')), ['local area', 'session half'])
    assert.deepEqual([now.base, now.workers, now.cookie], [0, 1, ''])
    for (const words of ['Plan for the week', 'plan my week', 'Remember this', 'Quick answer', '/9j/']) assert(!Object.values(now.all).some((v) => v.includes(words)), words + ' is kept on the phone')
    await s.tap('#more'); await s.tap('Sign out this iPhone'); await s.sees('you need to scan a new code'); await s.tap('Sign out')
    await s.sees('Not connected yet')
    assert.deepEqual(await kept(), { all: {}, base: 0, workers: 0, cookie: '' })
    assert.equal((await pc.calls.phone()).phones.length, 0)
  },
  async 'The page opens without the PC, goes on when it is back, and loads a newer one once'() {
    const { pc, s } = await world({ chats: few }), { net } = pc
    await s.here()
    await s.until(`(await navigator.serviceWorker.getRegistration())?.active && (await (await caches.open('page')).keys()).length > 8`, 'the page that is kept')
    net.away = true
    net.cut()
    await s.open()
    await s.sees('Your PC does not answer')
    net.away = false
    await s.sees('Plan for the week', 9000)
    // The app on the PC says that it has a newer page. What it has is still the same, so one try has to be enough.
    let loads = 0
    s.wc.on('did-finish-load', () => loads++)
    net.version = 'newer'
    await s.away(true); await s.away(false)
    await s.until(`sessionStorage.getItem('tried')?.startsWith('newer ') && document.querySelector('#rows .row')`, 'the page again')
    await wait(1600)
    assert.equal(loads, 1)
    // Something may have gone wrong with that try, so after an hour there is another one.
    await s.js(`sessionStorage.setItem('tried', 'newer ' + (Date.now() - 3601000))`)
    await s.away(true); await s.away(false)
    await s.until(`+sessionStorage.getItem('tried').split(' ')[1] > Date.now() - 60000 && document.querySelector('#rows .row')`, 'the page once more')
    await wait(1600)
    assert.equal(loads, 2)
    // And now it really has one. It waits as long as the person is asked something.
    const plan = pc.chats.all.get('plan'), done = pc.chats.question(plan, 'user-questions/request', { questions: [{ id: 'a', question: 'Which day?' }] })
    await s.tap('Plan for the week'); await s.sees('Which day?')
    net.version = 'newest'
    net.change = (name, text) => (name === '/version.js' ? `globalThis.newest = 1\nexport const version = 'newest'` : text)
    await s.away(true); await s.away(false)
    await wait(1600)
    assert.equal(loads, 2)
    plan.answer({ answers: [] })
    await done
    await s.until(`!document.querySelector('.ask')`, 'the end of the question')
    await s.away(true); await s.away(false)
    await s.until(`window.newest === 1 && document.querySelector('#rows .row, #flow > *')`, 'the newer page')
    await wait(1200)
    assert.equal(loads, 3)
  },
  async 'A newer page waits as long as words are typed and not sent, also while it is locked'() {
    const { pc, s } = await world({ chats: few })
    let loads = 0
    await s.chat('Plan for the week', 'Can you plan')
    await s.write('Not sent yet')
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    s.wc.on('did-finish-load', () => loads++)
    pc.net.version = 'newer'
    await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked')
    await wait(2300)
    // Coming back asks for the face by itself.
    await s.away(true); await s.away(false)
    await s.tap('Plan for the week')
    await s.until(`words.value === 'Not sent yet'`, 'the words')
    await wait(1300)
    assert.equal(loads, 0)
    // Once they are deleted nothing waits any more, and nobody has to leave the chat for it.
    await s.js(`words.value = ''; words.dispatchEvent(new Event('input')); words.blur()`)
    await until(() => loads === 1, 'the newer page')
    await s.until(`sessionStorage.getItem('tried')?.startsWith('newer ') && !inside.hidden && flow.innerText.includes('Can you plan')`, 'the same chat on the newer page')
  },
  async 'Older messages come in above, and what is being read does not move'() {
    const { s } = await world({ chats: async (c) => { c.add('long', { title: 'A long talk', at: ago(1), place: 'w1' }); for (let i = 0; i < 60; i++) await c.turn('long', 'Question ' + i, [['Answer ' + i + ' with a few more words to it.']], { time: ago(100 - i) }) } })
    await s.chat('A long talk', 'Question 59')
    const first = await s.js(`[...document.querySelectorAll('#flow .you')][0].innerText`)
    assert.notEqual(first, 'Question 0')
    await s.js(`chatScroll.scrollTop = 0`)
    await s.until(`[...document.querySelectorAll('#flow .you')][0].innerText !== ${JSON.stringify(first)}`, 'older messages')
    const y = await s.js(`return [...document.querySelectorAll('#flow .you')].find((n) => n.innerText === ${JSON.stringify(first)}).getBoundingClientRect().y`)
    assert(y > 60 && y < 260, 'the message that was on top is still in sight, at ' + y)
    for (let i = 0; i < 8; i++) { await s.js(`chatScroll.scrollTop = 0`); await wait(150) }
    assert.deepEqual(await s.js(`[[...document.querySelectorAll('#flow .you')].map((n) => n.innerText).join(), older.hidden]`), [Array.from({ length: 60 }, (_, i) => 'Question ' + i).join(), true], 'all of them, each one once')
  },
  async 'Going back leads to the list, and a reload to the chat that was open'() {
    const { s } = await world({ chats: async (c) => { await few(c); for (let i = 0; i < 30; i++) c.add('x' + i, { title: 'Chat number ' + i, at: ago(50 + i), place: 'w1' }) } })
    await s.here()
    await s.js(`listScroll.scrollTop = 900`)
    const top = await s.js('listScroll.scrollTop')
    await s.js(`[...document.querySelectorAll('.row')].find((n) => n.innerText.includes('Chat number 20')).click()`)
    await s.until(`inside.dataset.at === 'chat' && document.getElementById('name').innerText === 'Chat number 20'`, 'the chat')
    await s.js('history.back()')
    await s.until(`inside.dataset.at === 'list'`, 'the list after the swipe')
    assert.equal(await s.js('listScroll.scrollTop'), top, 'the list is where it was')
    await s.js(`listScroll.scrollTop = 0`)
    await s.tap('Plan for the week'); await s.sees('Can you plan')
    await s.wc.reload()
    await s.sees('Can you plan')
    await s.tap('#back')
    await s.until(`inside.dataset.at === 'list'`, 'the list after the reload')
    assert.equal(await s.js('history.state?.chat ?? null'), null)
  },
  async 'Words that were not sent stay in their chat'() {
    const { pc, s } = await world({ chats: few }), typed = () => s.js('words.value'), back = async () => { await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`, 'the list') }
    await s.chat('Plan for the week', 'Can you plan')
    await s.write('For the plan')
    await back()
    await s.tap('Fix the shop page'); await s.sees('It works again.')
    assert.equal(await typed(), '')
    await s.write('For the shop')
    await back()
    await s.write('For a new one')
    await back()
    assert.equal(await typed(), 'For a new one', 'the box of the list belongs to the new chat')
    await s.tap('Plan for the week'); await s.sees('Can you plan')
    assert.equal(await typed(), 'For the plan')
    await back()
    await s.tap('Fix the shop page'); await s.sees('It works again.')
    assert.equal(await typed(), 'For the shop')
    // They also wait behind the lock. Words that are deleted after that do not come back with the next Face ID.
    const locked = async () => {
      await pc.calls.phoneSet({ phone: false }); await pc.calls.phoneSet({ phone: true })
      await s.sees('FinalCommand was started again on your PC', 9000)
      await s.tap('Open with Face ID'); await s.sees('It works again.')
    }
    await locked()
    assert.equal(await typed(), 'For the shop')
    await s.js(`words.value = ''; words.dispatchEvent(new Event('input'))`)
    await locked()
    assert.equal(await typed(), '')
  },
  async 'A photo goes along with the question, upright, smaller, and without the place where it was taken'() {
    const { pc, s } = await world({ chats: few })
    let go
    await s.chat('Plan for the week', 'Can you plan')
    await s.js(`const real = createImageBitmap; window.createImageBitmap = async (file) => { await new Promise((ok) => (window.testDraw = ok)); window.createImageBitmap = real; return real(file) }`)
    await s.camera()
    // The last one is a drawing with nothing behind it.
    await s.pick(shot(4000, 3000), shot(400, 300, 6), nativeImage.createFromBitmap(Buffer.alloc(50 * 40 * 4), { width: 50, height: 40 }).toPNG())
    await s.until(`document.querySelectorAll('#photos .wait').length === 3`, 'three places')
    await s.write('What is this?')
    assert.equal(await s.js('send.disabled'), true, 'nothing is sent before all of them are drawn')
    await s.js('testDraw()')
    await s.until(`document.querySelectorAll('#photos img[src]').length === 3 && !photos.hidden && !send.disabled`, 'three photos')
    pc.chats.late = new Promise((r) => (go = r))
    await s.tap('#send')
    await s.until(`flow.lastElementChild.innerText === 'Sending' && photos.hidden && !words.value`, 'that it is on its way')
    go()
    await s.sees('You said: What is this?')
    const { content } = pc.chats.all.get('plan').records.findLast((r) => r.event.type === 'user/message').event.data, sent = content.slice(0, 3).map((b) => pc.chats.shots.get(b.attachment.attachmentId))
    assert.deepEqual(content[3], { type: 'text', text: 'What is this?' })
    assert.deepEqual(sent.map(corners), ['2364 1773 RED GREEN BLUE GRAY', '300 400 BLUE RED GRAY GREEN', '50 40 WHITE WHITE WHITE WHITE'])
    for (const p of sent) assert(!/Exif|Taken at home/.test(Buffer.from(p, 'base64').toString('latin1')))
    // The phone still has them, so it asks the PC for none.
    await wait(300)
    assert.deepEqual([await s.js(`[...document.querySelectorAll('#flow .pics img')].filter((n) => n.src && n.naturalWidth).length`), pc.net.heard.includes('photo')], [3, false])
    assert.equal(await s.js('file.files.length'), 0, 'the same photo can be chosen once more')
  },
  async 'A photo that is hard to keep small still fits, also one that is too large for the memory of the phone'() {
    const { pc, s } = await world({ chats: few }), last = () => { const d = [...pc.chats.shots.values()].at(-1); return [d.length, corners(d)] }, go = async (n) => { await s.tap('#send'); await until(() => pc.chats.shots.size === n, 'photo ' + n); return last() }
    await s.chat('Plan for the week', 'Can you plan')
    // Nothing is harder to keep small than noise. Eight photos have to fit in one message.
    await s.shoot([nativeImage.createFromBitmap(crypto.randomBytes(3000 * 2000 * 4), { width: 3000, height: 2000 }).toJPEG(90)])
    const [letters, size] = await go(1)
    assert(letters > 1e6 && letters < 2.9e6 && size.startsWith('2508 1672 '), letters + ' letters, ' + size)
    await s.shoot([shot(9000, 90)])
    assert.equal((await go(2))[1].slice(0, 7), '8192 81')
    // Safari refuses to open a photo at its full size when there is no memory for it.
    await s.js(`const real = createImageBitmap; window.createImageBitmap = (file, how) => (how ? real(file, how) : Promise.reject(Error('too large')))`)
    await s.shoot([shot(4000, 3000)])
    assert.match((await go(3))[1], /^2048 153[67] RED GREEN BLUE GRAY$/)
    // A canvas without memory gives an empty picture, and no error.
    await s.js(`HTMLCanvasElement.prototype.toDataURL = () => 'data:,'; return 1`)
    await s.shoot([shot(40, 30)], 0)
    await s.sees('This photo could not be opened.')
  },
  async 'A photo alone is a message, and until it is sent it waits in its own chat'() {
    const { pc, s } = await world({ chats: few }), here = () => s.js(`document.querySelectorAll('#photos img').length`), back = async () => { await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`, 'the list') }
    await s.chat('Plan for the week', 'Can you plan')
    await s.shoot([shot(40, 30)])
    await back()
    assert.deepEqual([await here(), await s.js(`(await import('/inside.js')).quiet()`)], [0, false], 'no newer page is loaded while it waits')
    await s.tap('Fix the shop page'); await s.sees('It works again.')
    assert.deepEqual([await here(), await s.js('send.disabled')], [0, true])
    await back()
    // The camera on the list begins a new chat.
    await s.shoot([shot(40, 30), shot(30, 40)])
    assert.equal(await s.js('inside.dataset.at'), 'chat')
    await s.tap('[aria-label="Remove photo 1"]')
    await s.until(`document.querySelectorAll('#photos img').length === 1 && !send.disabled`, 'the other one')
    // Another one for the next message is there before the PC has made the chat.
    let go
    pc.chats.late = new Promise((r) => (go = r))
    await s.tap('#send'); await s.sees('Sending')
    await s.shoot([shot(50, 50)])
    go()
    await s.sees('You said:')
    await s.until(`history.state?.chat`, 'the chat')
    await s.tap('#send')
    await until(() => pc.chats.shots.size === 2, 'the next message')
    const [[, fresh], more] = [...pc.chats.all].filter(([id]) => id.startsWith('new'))
    assert.equal(more, undefined, 'both are in one chat')
    await until(() => fresh.records.filter((r) => r.event.type === 'user/message').length === 2, 'both messages')
    assert.deepEqual(fresh.records.filter((r) => r.event.type === 'user/message').map((r) => r.event.data.content.map((b) => [b.type, b.attachment?.width])), [[['image', 30]], [['image', 50]]])
    await back()
    await s.tap('#words'); await s.until(`inside.dataset.at === 'chat'`, 'a new chat')
    assert.equal(await here(), 0)
    await back()
    await s.tap('Plan for the week'); await s.sees('Can you plan')
    assert.deepEqual([await here(), await s.js('send.disabled')], [1, false])
  },
  async 'Eight photos fit in a message, a file that is none is told, and a PC that cannot look at photos asks for none'() {
    const { pc, s } = await world({ chats: few }), many = (n) => Array.from({ length: n }, () => shot(40, 30))
    slow(pc.chats, WORDS + ' ' + WORDS)
    pc.state.photos = false
    await s.here()
    assert.equal(await s.js('photo.hidden'), true)
    pc.state.photos = true
    await s.until('!photo.hidden', 'the camera')
    await s.tap('Plan for the week'); await s.sees('Can you plan')
    await s.shoot([shot(40, 30), Buffer.from('not a photo at all'), shot(40, 30)], 2)
    await s.sees('This photo could not be opened.')
    await s.shoot(many(9), 8)
    await s.sees('Only eight photos fit in one message.')
    await s.send('Look at them'); await s.sees('word3')
    assert.equal(pc.chats.shots.size, 8)
    // A message that is taken back may bring too many along. None of them gets lost, and it is up to the person which one goes.
    await s.shoot(many(5)); await s.tap('#send'); await s.sees('Take back')
    await s.shoot(many(4)); await s.tap('Take back')
    await s.until(`document.querySelectorAll('#photos img').length === 9`, 'nine photos')
    await s.js(`toast.textContent = ''`); await s.tap('#send'); await s.sees('Only eight photos fit in one message.')
    await s.shoot(many(2), 9)
    await s.tap('#photos button'); await s.until(`document.querySelectorAll('#photos img').length === 8`, 'one less')
    await s.tap('#send')
    await until(() => pc.chats.shots.size === 21, 'the eight that are left')
  },
  async 'A photo that is taken while the page locks is in its message box after Face ID'() {
    const { pc, s } = await world({ chats: few })
    pc.net.change = (_name, text) => text.replace('"idle":300000', '"idle":1500')
    await s.chat('Plan for the week', 'Can you plan')
    await s.shoot([shot(40, 30)])
    await s.write('Before and after')
    await s.camera()
    await s.sees('Locked')
    await s.pick(shot(30, 40))
    await wait(400)
    const all = await s.all()
    assert(!/data:image|Before and after/.test(all), 'nothing of it is in the page while it is locked')
    pc.net.change = (_name, text) => text
    await s.tap('Open with Face ID'); await s.sees('Can you plan')
    await s.until(`document.querySelectorAll('#photos img[src]').length === 2`, 'both photos')
    assert.equal(await s.js('words.value'), 'Before and after')
    // Once more while they are on their way.
    let go
    pc.chats.late = new Promise((r) => (go = r))
    await s.tap('#send'); await s.sees('Sending')
    await s.tap('#more, #back'); await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked')
    assert(!/data:image|Before and after/.test(await s.all()))
    await s.tap('Open with Face ID'); await s.tap('Plan for the week'); await s.sees('Before and after')
    go()
    await s.sees('You said: Before and after')
    await s.until(`[...document.querySelectorAll('#flow .pics img')].filter((n) => n.src).length === 2`, 'the photos in the chat')
    assert.deepEqual([pc.chats.shots.size, pc.chats.all.get('plan').records.filter((r) => r.event.type === 'user/message').length, await s.js('photos.hidden')], [2, 2, true])
  },
  async 'A message with photos can be taken back, and sent again with all of them'() {
    const { pc, s } = await world({ chats: few }), c = pc.chats, there = (place) => s.js(`document.querySelectorAll('${place} img[src]').length`)
    slow(c, WORDS + ' ' + WORDS)
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('Write it all down')
    await s.sees('word3')
    await s.shoot([shot(40, 30), shot(30, 40)])
    await s.send('quick And these')
    await s.sees('Take back')
    assert.equal(await there('#flow'), 2)
    await s.tap('Take back')
    await s.until(`words.value === 'quick And these' && !photos.hidden && !document.querySelector('#flow .pics')`, 'the message in the box again')
    assert.deepEqual([await there('#photos'), c.all.get('plan').inbox.length], [2, 0])
    // The chat program was started before the part for photos was there.
    c.late = Promise.reject(Object.assign(Error('SECRET'), { code: 'session/attachment-invalid' }))
    c.late.catch(() => {})
    await s.tap('#send')
    await s.sees('Your PC could not take this photo.')
    assert.equal(await there('#flow'), 2)
    c.late = null
    await s.tap('Send again')
    await s.sees('Quick answer.', 9000)
    const mine = c.all.get('plan').records.filter((r) => r.event.type === 'user/message').at(-1).event.data.content
    assert.deepEqual(mine.map((b) => b.attachment?.width || b.text), [40, 30, 'quick And these'])
    assert.equal(await there('#flow'), 2)
    // Behind the lock the phone keeps no photo that the PC has. So it can only say that there are some.
    await s.send('Once more'); await s.sees('Once more')
    await s.shoot([shot(40, 30)]); await s.send('quick Later'); await s.sees('Take back')
    await s.js('history.back()'); await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked'); await s.tap('Open with Face ID'); await s.tap('Plan for the week')
    await s.sees('With one photo')
    assert.equal(await s.js(`flow.innerText.includes('Take back')`), false)
  },
  async 'The photos of a chat come from the PC, small, and only those that are in sight'() {
    const { pc, s } = await world({ chats: async (c) => { c.add('nine', { title: 'Nine photos', place: 'w1' }); for (let i = 0; i < 9; i++) await c.turn('nine', 'Photo ' + i, [['Fine ' + i]], { photos: [c.shot(shot(1600, 1200).toString('base64'))] }); c.add('other', { title: 'Another chat', place: 'w1' }); await c.turn('other', 'At the same place', [], { photos: [c.shot(shot(300, 400).toString('base64'))] }) } })
    const asked = () => pc.net.heard.filter((name) => name === 'photo').length, tall = () => s.js('chatScroll.scrollHeight')
    await s.here()
    // The way to the PC is gone for a moment, and the page asks again.
    await s.js(`const real = fetch; window.fetch = (to, ...more) => (to === '/api/photo' ? ((window.fetch = real), Promise.reject(Error('gone'))) : real(to, ...more)); return 1`)
    await s.tap('Nine photos'); await s.sees('Photo 8')
    const before = await tall()
    await s.until(`[...document.querySelectorAll('.pics img')].slice(-3).every((n) => n.naturalWidth)`, 'the last photos', 9000)
    const some = asked()
    assert(some > 2 && some < 9, some + ' were loaded')
    assert.equal(corners((await s.js(`[...document.querySelectorAll('.pics img')].at(-1).src`)).replace('data:image/jpeg;base64,', '')), '720 540 RED GREEN BLUE GRAY')
    await s.js('chatScroll.scrollTop = 0')
    await s.until(`document.querySelector('.pics img').naturalWidth`, 'the first photo')
    assert.deepEqual([await tall(), await s.js(`const r = document.querySelector('.pics span').getBoundingClientRect(); return [r.width, r.height]`)], [before, [260, 195]], 'a photo has its place before it is there')
    // They stay for as long as the page is open.
    await s.until(`[...document.querySelectorAll('.pics img')].every((n) => n.src) || (chatScroll.scrollTop += 200, false)`, 'all of them')
    const all = asked()
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`, 'the list'); await s.tap('Nine photos'); await s.sees('Photo 8')
    await s.until(`[...document.querySelectorAll('.pics img')].every((n) => n.naturalWidth)`, 'the photos again')
    assert.equal(asked(), all)
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`, 'the list'); await s.tap('Another chat'); await s.sees('At the same place')
    await s.until(`document.querySelector('.pics img')?.naturalWidth === 300`, 'its own photo')
    await s.tap('#back'); await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked'); await s.tap('Open with Face ID'); await s.tap('Nine photos'); await s.sees('Photo 8')
    await s.until(`[...document.querySelectorAll('.pics img')].at(-1).naturalWidth`, 'the last photo after Face ID')
    assert(asked() > all + 1, 'the lock keeps none')
    await s.js('chatScroll.scrollTop = 0')
    await s.until(`[...document.querySelectorAll('.pics img')].every((n) => n.src) || (chatScroll.scrollTop += 200, false)`, 'all of them')
    // A drawing stays one that can be looked through. What the window program cannot open goes to the phone as it is.
    const c = pc.chats, webp = (await s.js(`const c = Object.assign(document.createElement('canvas'), { width: 900, height: 60 }); c.getContext('2d'); return c.toDataURL('image/webp')`)).split(',')[1]
    await c.turn('nine', 'Two kinds', [], { photos: [c.shot(nativeImage.createFromBitmap(Buffer.alloc(1440 * 100 * 4), { width: 1440, height: 100 }).toPNG().toString('base64'), 'image/png'), c.shot(webp, 'image/webp', { width: 900, height: 60 })] })
    await s.sees('Two kinds'); await s.js('chatScroll.scrollTop = 1e6')
    await s.until(`document.querySelectorAll('.pics img').length === 11 && [...document.querySelectorAll('.pics img')].every((n) => n.naturalWidth)`, 'both kinds')
    assert.deepEqual(await s.js(`return [...document.querySelectorAll('.pics img')].slice(-2).map((n) => [n.src.slice(5, 15), n.naturalWidth, n.naturalHeight].join(' '))`), ['image/png; 720 50', 'image/webp 900 60'])
  },
  async 'A keyboard from outside brings only a narrow bar, and the button stays free above it'() {
    const { s } = await world({ chats: few }), low = () => s.js('Math.round(box.getBoundingClientRect().bottom)')
    const keys = (tall) => s.js(`${tall ? `Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => ${tall} })` : 'delete visualViewport.height'}; visualViewport.dispatchEvent(new Event('resize'))`)
    await s.chat('Plan for the week', 'Can you plan')
    const rest = await low()
    // iOS says nothing about the bar.
    await s.tap('#words')
    await s.until('box.getBoundingClientRect().bottom <= 852 - 68', 'the box above the bar')
    // It does say when a keyboard comes to the screen after all.
    await keys(456); await wait(450)
    const above = await low()
    assert(above <= 456 && above > 430, 'above the keyboard, at ' + above)
    await keys(0)
    await s.js('words.blur()')
    await s.until(`Math.round(box.getBoundingClientRect().bottom) === ${rest}`, 'the box at its place')
  },
  async 'In Safari the narrow bar lies below the page, so nothing makes way for it'() {
    const { s } = await world({ home: false, chats: few }), low = () => s.js('Math.round(box.getBoundingClientRect().bottom)')
    await s.chat('Plan for the week', 'Can you plan')
    const rest = await low()
    await s.tap('#words'); await wait(1700)
    assert.equal(await low(), rest)
  },
  async 'A chat that was deleted at the PC closes on the phone too'() {
    const { pc, s } = await world({ chats: few })
    await s.chat('Plan for the week', 'Can you plan')
    pc.chats.all.delete('plan')
    pc.net.cut()
    await s.sees('This chat is not there any more.')
    await s.until(`inside.dataset.at === 'list'`, 'the list')
    await s.until(`!rows.textContent.includes('Plan for the week')`, 'the list without it')
    // The app hides a chat that it deleted before the engine forgets it. The list says so too, also while no live answer gets through.
    await s.tap('Fix the shop page'); await s.sees('It works again.')
    pc.gone.push('code')
    pc.net.deaf = true
    await s.away(true); await s.away(false)
    await s.until(`inside.dataset.at === 'list' && rows.textContent.includes('No work here yet.')`, 'the empty list')
  },
  async 'A message that is on its way while the page locks is there after Face ID, and arrives once'() {
    const { pc, s } = await world({ chats: few })
    let go
    pc.chats.late = new Promise((r) => (go = r))
    slow(pc.chats)
    await s.chat('Plan for the week', 'Can you plan')
    await s.send('quick On its way')
    await s.tap('#back'); await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked'); await s.tap('Open with Face ID')
    await s.tap('Plan for the week')
    await s.sees('quick On its way')
    go()
    await s.sees('Quick answer.')
    // The first answer of the PC belonged to the sign-in before. It does not lock the page again.
    await wait(1500)
    assert.deepEqual([said(pc, 'plan', 'quick On its way'), await s.js('words.value'), (await s.flow()).filter((x) => x === 'quick On its way').length, await s.js('gate.hidden')], [1, '', 1, true])
  },
  async 'When FinalCommand starts anew the page locks, and a message on its way is not lost'() {
    const { pc, s } = await anew('quick On its way')
    await s.tap('Open with Face ID')
    // It goes on by itself, or its words are in the message box again. That depends on the moment of the lock.
    if ((await s.until(`(words.value === 'quick On its way' && 'box') || (flow.innerText.includes('Quick answer.') && 'sent')`, 'the message', 9000)) === 'box') { assert.equal(said(pc, 'plan', 'quick On its way'), 0); await s.tap('#send') }
    await s.sees('Quick answer.')
    assert.deepEqual([said(pc, 'plan', 'quick On its way'), await s.js('words.value'), (await s.flow()).filter((x) => x === 'quick On its way').length], [1, '', 1])
  },
  async 'A message that could not be sent before the page locked is in the message box again'() {
    const { pc, s } = await anew('quick On its way')
    await wait(7000)
    await s.tap('Open with Face ID')
    await s.until(`words.value === 'quick On its way'`, 'the words in the message box')
    assert.equal(said(pc, 'plan', 'quick On its way'), 0)
    await s.tap('#send')
    await s.sees('Quick answer.')
    assert.equal(said(pc, 'plan', 'quick On its way'), 1)
  },
  async 'When FinalCommand is closed the chats leave the screen, and they come back with it'() {
    const { pc, s } = await world({ chats: few })
    await s.chat('Plan for the week', 'Can you plan')
    pc.net.bye = true
    await pc.calls.phoneSet({ phone: false })
    await s.sees('Your PC does not answer')
    assert(!(await s.all()).includes('Can you plan'))
    await pc.calls.phoneSet({ phone: true })
    await s.sees('Can you plan', 9000)
  },
  async 'A browser that keeps no cookies is told so'() {
    const { pc, s } = await world({ chats: few })
    pc.net.crumbs = true
    await s.open()
    await s.sees('Safari did not keep the sign-in.')
    assert(!(await s.all()).includes('Plan for the week'))
  },
  async 'On the Home Screen a strip in the colour of the page lies under the clock, and makes way for a sheet'() {
    const { s } = await world({ chats: few }), look = () => s.js(`const r = strip.getBoundingClientRect(), c = getComputedStyle(strip); return [r.left, r.top, r.width, r.height, c.position, c.backgroundColor === getComputedStyle(document.body).backgroundColor]`)
    await s.here()
    // The page begins below the clock there. iOS only heeds a strip of more than 10 points, and nothing of the title row lies under it.
    assert.deepEqual(await look(), [0, 0, 393, 11, 'fixed', true])
    assert.deepEqual(await s.js(`[...document.querySelectorAll('#areas, #list header svg')].map((n) => n.getBoundingClientRect().top >= 11)`), [true, true, true])
    await s.js(`document.documentElement.style.setProperty('--top', '62px')`)
    assert.deepEqual(await look(), [0, 0, 393, 69, 'fixed', true])
    await s.tap('Plan for the week'); await s.sees('Can you plan')
    // iOS keeps the colour of a strip that is still there when the sheet comes, so it is gone for a moment before that.
    await s.js(`
      let frame = 0; window.testGone = 0
      const count = () => { frame++; if (strip.hidden) testGone ||= frame; requestAnimationFrame(count) }, show = sheet.showModal
      count()
      sheet.showModal = function () { window.testShown = testGone && frame - testGone; show.call(this); window.testVeil = +getComputedStyle(this, '::backdrop').opacity }`)
    await s.tap('#mode'); await s.until('sheet.open')
    // It takes its new colour from the veil in the very first moment, if that is dark enough to be seen.
    assert.deepEqual(await s.js('[strip.hidden, testShown > 0, testVeil >= 0.1]'), [true, true, true])
    await s.tap('#shut'); await s.until('!sheet.open && !strip.hidden')
    // The same goes for the change to the light look.
    await s.js('testGone = 0')
    await s.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
    await s.until('testGone && !strip.hidden')
    assert.deepEqual(await look(), [0, 0, 393, 69, 'fixed', true])
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    await s.tap('#more'); await s.tap('Lock now'); await s.sees('Locked')
    assert.equal(await s.js('strip.hidden'), true)
  },
  async 'In Safari it says how the page gets onto the Home Screen'() {
    const { s } = await world({ home: false, chats: few })
    await s.here()
    await s.sees('Put it on your Home Screen')
    await s.tap('Hide this')
    await s.loses('Put it on your Home Screen')
    // Safari has its own bars, and the title is sharp there without the strip.
    assert.equal(await s.js('strip.hidden'), true)
    await s.tap('#more'); await s.until('sheet.open'); await s.tap('#shut'); await s.until('!sheet.open')
    assert.equal(await s.js('strip.hidden'), true)
  },
}
for (const [width, height, letters, what] of [[320, 568, 0, 'the smallest phone'], [393, 852, 0, 'a usual phone'], [320, 568, 28, 'the smallest phone with large letters'], [393, 852, 53, 'a usual phone with the largest letters'], [844, 390, 0, 'a phone that lies on its side'], [844, 390, 53, 'a phone on its side with the largest letters']])
  CHECKS['Every screen fits on ' + what] = async () => {
    const { pc, s } = await world({ width, height, letters, dark: width !== 320, chats: async (c) => { await few(c); c.add('full', { title: 'All rights', at: ago(1), place: 'w1', preset: 'full-files' }); await c.turn('full', 'Sort it', [['Sorted.']]) } })
    const look = async (screen) => {
      await wait(350)
      const slips = await s.js(`
        const out = [], w = innerWidth, h = innerHeight, on = (n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        if (document.documentElement.scrollWidth > w || document.body.scrollWidth > w) out.push('wider than the phone')
        const top = sheet.open ? sheet : inside.hidden ? gate : inside, view = document.getElementById(inside.dataset.at), from = view.querySelector('header').getBoundingClientRect().bottom, to = below.getBoundingClientRect().top
        for (const n of top.querySelectorAll('button, input, textarea')) {
          const r = n.getBoundingClientRect(), long = sheet.open && sheet.scrollHeight > sheet.clientHeight
          // What lies further up or down in a part that scrolls comes into sight with a swipe.
          if (!on(n) || (n.closest('#views') && !view.contains(n)) || (n.closest('.scroll') && (r.top < from + 5 || r.bottom > to - 5)) || (long && r.bottom > h - 5)) continue
          const what = n.id || n.innerText.slice(0, 20), x = r.x + r.width / 2, y = r.y + r.height / 2
          if (r.left < 0 || r.right > w + 0.5 || r.top < 0 || r.bottom > h + 0.5) out.push(what + ' is outside, at ' + [r.left, r.top, r.right, r.bottom].map(Math.round))
          // A finger needs 44 points. What counts is where a tap still reaches the button, not how large it is drawn.
          const off = [[0, -21.5], [0, 21.5], [-21.5, 0], [21.5, 0]].filter(([a, b]) => n.matches('button') && !n.contains(document.elementFromPoint(x + a, y + b)))
          if (off.length) out.push(what + ' is small, ' + [r.width, r.height].map(Math.round) + ', and is missed at ' + off.join(' and '))
        }
        for (const n of document.querySelectorAll('.pics span')) { const r = n.getBoundingClientRect(); if (r.left < 0 || r.right > flow.getBoundingClientRect().right + 0.5) out.push('a photo is outside, at ' + [r.left, r.right].map(Math.round)) }
        const mode = document.querySelector('#mode span')
        if (on(mode) && mode.scrollWidth > mode.clientWidth) out.push('what it may do is cut off')
        if (on(words) && words.clientWidth < 0.38 * box.clientWidth) out.push('the words have only ' + words.clientWidth + ' of ' + box.clientWidth)
        return out`)
      assert.deepEqual(slips, [], screen)
    }
    await s.here(); await look('list')
    await s.tap('Plan for the week'); await s.sees('Can you plan'); await look('chat')
    await s.tap('#mode'); await look('mode'); await s.tap('#shut'); await s.until('!sheet.open')
    await s.tap('#new'); await s.until('welcome.innerText'); await look('new')
    await s.write('Words that need more than one line in the box. '.repeat(3)); await look('typed')
    await s.js(`document.querySelector('#model span').textContent = 'A model of your own with quite a long name'`); await look('a long name')
    await s.shoot([shot(40, 30), shot(30, 40), shot(40, 30)]); await look('photos')
    await s.js(`words.value = ''; words.dispatchEvent(new Event('input'))`); await s.tap('#send'); await s.sees('You said:'); await look('photos in a message')
    await s.shoot([shot(400, 300)]); await s.tap('#send'); await s.until(`document.querySelectorAll('.pics').length === 2 && !document.querySelector('.now')`, 'one photo in a message'); await look('a photo alone')
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    const c = pc.chats, job = async (reply) => { c.folder = project; c.pace = 10; void c.turn('plan', 'Go on', reply, { pace: 10 }); await s.until(`document.querySelector('.ask')`, 'the card') }
    await s.tap('Plan for the week')
    await job([[['pwsh', { command: 'python build.py --out averyveryverylongnameofafolderthathasnogapsinitatall', workdir: 'sub' }, 'ok', false, true]]])
    await look('a step'); await s.js(`chatScroll.scrollTop = 1e6`); await look('the end of a step'); c.all.get('plan').answer('rejected'); await s.until(`!document.querySelector('.ask')`)
    await job([[['ask_user_question', { questions: [{ id: 'a', question: 'Which of these two colors should the front door have?', multi_select: true, options: [{ label: 'Dark red (Recommended)', description: 'Fits the brick' }, { label: 'Blue' }] }, { id: 'b', question: 'When?' }] }]]])
    await look('a question'); await s.js(`chatScroll.scrollTop = 1e6`); await look('the end of a question'); await s.tap('Skip'); await s.sees('2 of 2'); await s.until(`document.querySelector('.count button')`); await look('the next question'); c.all.get('plan').answer({ answers: [] }); await s.until(`!document.querySelector('.ask')`)
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    await s.tap('All rights'); await s.sees('Full access'); await look('full')
    await s.tap('#back'); await s.until(`inside.dataset.at === 'list'`)
    await s.tap('#more'); await look('menu'); await s.tap('Lock now'); await s.sees('Locked'); await look('locked')
  }

/** The page stays open for a person who works on it. The mouse is the finger, and Face ID always says yes. */
async function look() {
  let soon, code = 0
  fs.watch(path.join(CODE, 'phone'), { recursive: true }, () => { clearTimeout(soon); soon = setTimeout(() => app.exit((code = 75)), 300) })
  const { s } = await world({ look: true, chats: async (c) => { await few(c); slow(c) } })
  s.wc.on('console-message', (e) => console.log(e.level + ': ' + e.message))
  s.win.on('closed', () => app.exit(code))
  await s.here()
  console.log('The phone page is open. It starts anew when a file in app/phone changes. Close its window to end.')
}

app.whenReady().then(async () => {
  // A mistake in the page is shown, and the next change of a file tries again.
  if (process.env.FC_LOOK) return look().catch((e) => console.log(String(e.stack || e)))
  for (const [name, run] of Object.entries(CHECKS)) {
    if (process.env.FC_ONLY && !name.includes(process.env.FC_ONLY)) continue
    const [mine, parts] = (process.env.FC_PART || '0/1').split('/').map(Number)
    if (seen++ % parts !== mine) continue
    count++
    const from = Date.now()
    try {
      await Promise.race([run(), wait(+process.env.FC_WAIT || 30000).then(() => { throw Error('took too long') })])
      // A page that breaks one of its own rules says so in its console. A request without an answer is no mistake of the page.
      for (const { pc, s } of worlds) assert.deepEqual([s.errors.filter((e) => !/Failed to load resource|pubKeyCredParams/.test(e)), pc.problems], [[], []])
      console.log('ok   ' + name + '  ' + (Date.now() - from) + ' ms')
    } catch (e) {
      failed.push(name)
      console.log('FAIL ' + name + '\n     ' + String(e.stack || e).slice(0, 1100).replace(/\n/g, '\n     '))
    }
    for (const w of BrowserWindow.getAllWindows()) w.destroy()
    for (const { pc } of worlds.splice(0)) await pc.close().catch(() => {})
  }
  console.log(`${count - failed.length} of ${count} passed`)
  app.exit(failed.length ? 1 : 0)
})
app.on('window-all-closed', () => {})
if (!process.env.FC_LOOK) setTimeout(() => { console.log('FAIL the whole run took too long'); app.exit(2) }, 200000)
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })
