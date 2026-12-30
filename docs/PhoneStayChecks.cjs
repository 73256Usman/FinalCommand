'use strict'
// Staying within reach. The PC does not fall asleep during a job, the app goes on when its window is closed while a phone is
// connected, and it can start together with Windows. Windows itself and the clock are made up here.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
// A run that stops halfway has not passed.
process.exitCode = 1
const root = path.join(__dirname, '..'), read = (...f) => fs.readFileSync(path.join(root, ...f), 'utf8')
const { stay, CHOICES, QUIET, MOMENT, READING } = require('../app/stay.cjs')
const place = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-stay-')), launcher = path.join(place, 'FinalCommand.exe')
fs.writeFileSync(launcher, '')
process.on('exit', () => fs.rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

/** A PC with the app on it. What happens there is written down in "did", and the check says how things stand. */
function pc(more = {}) {
  let clock = 1e12, asked = 0
  const did = [], awake = new Set(), own = JSON.stringify([launcher, [QUIET]])
  const it = {
    did, awake, own, busy: false, phone: true, used: false, battery: false, waits: false, chats: 'open', tray: true, visible: true, sign: null,
    // What Windows has written down to start after the sign-in, and whether the person has switched that off in Windows.
    entry: null, off: false, deaf: false, looks: 0,
    options: { stayOpen: true, stayAwake: false, stayTold: false }, ...more,
    /** Time goes by, and the app looks every five seconds. */
    pass(ms) { for (const end = clock + ms; clock < end;) { clock += 5000; it.now.look() } },
    did_() { return did.splice(0) },
    close() { if (it.now.aside()) return 'aside'; it.visible = false; return 'closed' },
  }
  class Tray {
    constructor(icon) { if (!it.tray) throw Error('Windows has no place for it'); assert.equal(icon, 'mark.ico'); this.on = (what, f) => (this[what] = f); it.sign = this }
    setToolTip(words) { this.words = words }
    setContextMenu(menu) { this.menu = menu }
    destroy() { it.sign = null }
  }
  const says = (what) => () => void did.push(what)
  it.now = stay({
    Tray, Menu: { buildFromTemplate: (list) => Object.fromEntries(list.filter((x) => x.label).map((x) => [x.label, x.click])) }, icon: 'mark.ico', launcher, options: it.options, now: () => clock,
    app: {
      // The second answer is about any entry for this program, whatever words it starts it with.
      getLoginItemSettings: ({ path, args }) => { it.looks++; return { openAtLogin: it.entry === JSON.stringify([path, args]), executableWillLaunchAtLogin: !!it.entry && JSON.parse(it.entry)[0] === path && !it.off } },
      setLoginItemSettings: ({ path, args, openAtLogin }) => { if (!it.deaf) it.entry = openAtLogin ? JSON.stringify([path, args]) : null },
    },
    blocker: { start: (what) => { assert.equal(what, 'prevent-app-suspension', 'The screen may go dark'); awake.add(++asked); return asked }, stop: (n) => assert(awake.delete(n), 'It was over already') },
    win: { hide: () => { it.visible = false } }, save: says('saved'), tell: says('told'), gone: says('gone'), here: says('here'), again: says('again'), front: says('front'), quit: says('quit'),
    busy: () => it.busy, reach: () => it.phone, used: () => it.used, battery: () => it.battery, waits: () => it.waits, lost: () => ({ open: false, stopped: true })[it.chats] ?? null,
  })
  return it
}
const minutes = (n) => n * 60000

// ---- The PC stays awake during a job, for everybody
assert.deepEqual([MOMENT, READING], [minutes(1), minutes(30)], 'The settings page says half an hour')
{
  const p = pc({ phone: false })
  p.pass(minutes(5))
  assert.equal(p.awake.size, 0, 'Nothing happens, so the PC may sleep')
  p.busy = true
  p.pass(minutes(200))
  assert.equal(p.awake.size, 1, 'One request, however long it takes')
  p.busy = false
  p.pass(MOMENT - 10000)
  assert.equal(p.awake.size, 1, 'A moment to finish')
  p.pass(20000)
  assert.equal(p.awake.size, 0)
  // Without a phone the switch for always means nothing, and there is no half hour either.
  p.options.stayAwake = true
  p.pass(minutes(1))
  assert.equal(p.awake.size, 0)
}
{
  // Somebody with a phone reads the answer and writes again.
  const p = pc()
  p.pass(minutes(5))
  assert.equal(p.awake.size, 0)
  p.busy = true; p.pass(5000); p.busy = false
  p.pass(READING - 10000)
  assert.equal(p.awake.size, 1, 'Half an hour after a job')
  p.pass(20000)
  assert.equal(p.awake.size, 0)
  p.used = true
  p.pass(minutes(90))
  assert.equal(p.awake.size, 1, 'As long as the page is open')
  p.used = false
  p.pass(READING - 10000)
  assert.equal(p.awake.size, 1, 'and half an hour after that')
  p.pass(20000)
  assert.equal(p.awake.size, 0)
  // Always, but not on battery.
  p.now.set({ stayAwake: true })
  assert.equal(p.awake.size, 1, 'at once')
  p.pass(minutes(600))
  assert.equal(p.awake.size, 1)
  p.battery = true
  p.pass(5000)
  assert.equal(p.awake.size, 0)
  p.busy = true
  p.pass(5000)
  assert.equal(p.awake.size, 1, 'A job counts on battery too')
  p.busy = p.battery = false
  // Somebody sent the PC to sleep. Windows has forgotten the request then, so there is a new one.
  const [before] = p.awake
  p.now.woke()
  assert.equal(p.awake.size, 1)
  assert(!p.awake.has(before), 'A new request')
  p.now.set({ stayAwake: false })
  p.pass(READING + 10000)
  assert.equal(p.awake.size, 0)
  p.now.woke()
  assert.equal(p.awake.size, 0, 'Waking up alone is no reason to stay awake')
}
console.log('PASS the PC stays awake during a job, while the page is open and for a while after that')

// ---- Closing the window
{
  const p = pc({ phone: false })
  assert.equal(p.close(), 'closed', 'Without a phone, closing ends the app as before')
  assert.deepEqual([p.sign, p.did_()], [null, []])
}
{
  const p = pc({ options: { stayOpen: false, stayAwake: false, stayTold: false } })
  assert.equal(p.close(), 'closed', 'The person switched it off')
  assert.equal(p.sign, null)
}
{
  const p = pc({ tray: false })
  assert.equal(p.close(), 'closed', 'Nobody could find the app again without its sign')
  assert.equal(p.did_().length, 0)
}
{
  const p = pc()
  assert.equal(p.close(), 'aside')
  assert.deepEqual([p.visible, p.sign.words, Object.keys(p.sign.menu), p.did_()], [false, 'FinalCommand', ['Open FinalCommand', 'Quit FinalCommand'], ['gone', 'saved', 'told']])
  p.sign.click(); p.sign.menu['Open FinalCommand'](); p.sign.menu['Quit FinalCommand']()
  assert.deepEqual(p.did_(), ['front', 'front', 'quit'])
  // The window is hidden, and somebody closes it all the same: another program wants the app to end.
  assert.equal(p.close(), 'closed')
  p.now.opened()
  assert.deepEqual([p.sign, p.did_()], [null, ['here']])
  p.now.opened()
  assert.deepEqual(p.did_(), [], 'The window was there already')
  assert.equal(p.close(), 'aside')
  assert.deepEqual(p.did_(), ['gone'], 'It is told once and never again')
  p.pass(minutes(600))
  assert.deepEqual(p.did_(), [], 'It goes on and on')
}
console.log('PASS closing the window ends the app only when no phone could reach it any more')

// ---- When it ends by itself all the same
{
  const p = pc()
  p.pass(5000)
  p.waits = true; p.phone = false
  p.pass(minutes(5))
  assert.deepEqual(p.did_(), [], 'Never while the window is open')
}
for (const [why, change] of Object.entries({ 'the last phone was signed out': { phone: false }, 'a setup waits': { waits: true } })) {
  const p = pc({ options: { stayOpen: true, stayAwake: false, stayTold: true } })
  p.close()
  p.did_()
  Object.assign(p, change, { busy: true })
  p.pass(minutes(3))
  assert.deepEqual(p.did_(), [], why + ', but a job is finished first')
  p.busy = false
  p.pass(5000)
  assert.deepEqual(p.did_(), ['quit'], why)
}
// The chats stopped, and nobody is there to press "Try again".
{
  const p = pc({ options: { stayOpen: true, stayAwake: false, stayTold: true } }), tries = (n) => { const at = []; for (let i = 0; i < n * 12; i++) { p.pass(5000); if (p.did_().includes('again')) at.push(Math.round((i * 5) / 60)) } return at }
  p.chats = 'stopped'
  assert.deepEqual(tries(60), [], 'Somebody sits there')
  p.used = true
  assert.deepEqual(tries(1), [0], 'The window is open, but the person is at the phone')
  p.used = false
  p.chats = 'open'
  p.pass(minutes(3))
  p.close()
  p.did_()
  p.chats = 'stopped'
  assert.deepEqual(tries(130), [0, 1, 3, 7, 15, 31, 61, 91, 121], 'At once, and then with longer and longer pauses')
  p.chats = 'open'
  p.pass(minutes(1))
  p.chats = 'stopped'
  assert.deepEqual(tries(2), [], 'Open for a moment only, so the pause goes on')
  p.chats = 'open'
  p.pass(minutes(40))
  p.chats = 'stopped'
  assert.deepEqual(tries(2), [0, 1], 'They were open for a while, so it starts anew')
  p.chats = 'on their way'
  assert.deepEqual(tries(60), [], 'They are opening already')
  // It takes longer than the pause and fails all the same. That was no success either.
  p.chats = 'stopped'
  assert.deepEqual([tries(3), tries(1)], [[0], []])
}
console.log('PASS the closed app ends for a setup and without a phone, and opens lost chats again')

// ---- Together with Windows
{
  const p = pc()
  assert.deepEqual(p.now.state(), { open: true, awake: false, start: false })
  p.now.set({ stayStart: true })
  assert.deepEqual([p.entry, p.now.state().start], [p.own, true])
  p.pass(minutes(5))
  assert.equal(p.entry, p.own)
  // Switched off in the Task Manager. Windows does not let the app take that back.
  p.off = true
  assert.equal(p.now.state().start, false)
  assert.throws(() => p.now.set({ stayStart: true }), /Apps, Startup/)
  p.off = false
  p.now.set({ stayStart: false })
  assert.deepEqual([p.entry, p.now.state().start], [null, false])
  p.deaf = true
  assert.throws(() => p.now.set({ stayStart: true }), /Windows did not take this/)
  p.deaf = false
  for (const odd of [{}, { stayStart: 'yes' }, { stayStart: 1 }, { stayOpen: 'no', stayAwake: null }, { stayTold: true }]) p.now.set(odd)
  assert.deepEqual([p.entry, p.options], [null, { stayOpen: true, stayAwake: false, stayTold: false }], 'Only a clear yes or no counts')
  p.now.set({ stayStart: true, stayOpen: false })
  assert.deepEqual(p.now.state(), { open: false, awake: false, start: true })
  // The last phone is gone, or the phone page is off. Then there is nothing to start for.
  p.phone = false
  p.pass(5000)
  assert.equal(p.entry, null)
}
{
  // Windows started the app, and meanwhile no phone is connected any more: it takes its entry away and ends.
  const p = pc({ phone: false })
  p.entry = p.own
  assert.equal(p.now.mark(), true)
  p.pass(5000)
  assert.deepEqual([p.entry, p.did_()], [null, ['quit']])
}
{
  // The entry belongs to another copy of the app.
  const p = pc({ phone: false }), theirs = JSON.stringify(['D:\\FinalCommand\\FinalCommand.exe', [QUIET]])
  p.entry = theirs
  assert.equal(p.now.state().start, false)
  p.pass(5000)
  assert.equal(p.entry, theirs)
  // Windows is not asked again every five seconds.
  const before = p.looks
  p.pass(minutes(60))
  assert.equal(p.looks, before)
  // An entry that somebody made by hand opens the window. That is something else than this switch.
  p.entry = JSON.stringify([launcher, []])
  assert.equal(p.now.state().start, false)
}
{
  // A copy for developers has no FinalCommand.exe, so Windows could start nothing.
  fs.rmSync(launcher)
  assert.equal(pc().now.state().start, null)
}
// The start program hands the word on, the uninstaller knows the entry, and a new installation starts with this.
assert(read('app', 'Launcher.cs').includes(`if(Array.IndexOf(args,"${QUIET}")>=0) p.Arguments+=" ${QUIET}";`))
const entry = require('../app/notices.cjs').ID, out = read('setup', 'uninstall.ps1')
assert(out.includes(`'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion'; $n = '${entry}'`) && read('app', 'host.cjs').includes("setAppUserModelId(require('./notices.cjs').ID)"))
const first = require('../app/start-options.cjs')()
assert.deepEqual(CHOICES.map((k) => [k, first[k]]), [['stayOpen', true], ['stayAwake', false], ['stayTold', false]])
// What the settings page can switch.
for (const k of ['stayOpen', 'stayAwake', 'stayStart']) assert(read('app', 'phone.js').includes(`'${k}'`), k)
console.log('PASS it starts with Windows only while the person wants that and a phone is connected')
process.exitCode = 0
