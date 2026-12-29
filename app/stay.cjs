'use strict'
// Keeps FinalCommand there while nobody sits at the PC. The PC does not fall asleep during a job. With a connected phone, the
// app goes on when its window is closed, and it can start together with Windows.
const fs = require('node:fs')
const CHOICES = ['stayOpen', 'stayAwake', 'stayTold']
/** With this word Windows starts the app after the sign-in. FinalCommand.exe hands it on. */
const QUIET = '--with-windows'
// A PC that nobody has touched for a while falls asleep at once when a program stops asking it to stay awake. So some time is
// left after a job: a moment to finish, and half an hour when somebody may read the answer on the phone.
const MOMENT = 60000, READING = 30 * 60000
// host: app, Tray, Menu, blocker, win, icon, launcher, options, save(). busy(): something runs that must not be cut off.
// reach(): a phone may open the page. used(): one has it open. battery(): the PC runs on it. waits(): a setup waits until the
// app is closed. lost(): true when the chats have stopped, false when they are open, else they are on their way.
// again() opens them, front() shows the window, quit() ends the app, tell() says that it goes on. gone() and here(): the window
// was closed, and it is back.
function stay(host) {
  // The path stands here without quotes. Electron writes them itself, and since version 45 it also finds a path with a space again.
  const { app, options, win, now = Date.now } = host, entry = { path: host.launcher, args: [QUIET] }
  let request = null, until = 0, sign = null, had = true, tries = 0, next = 0
  // ---- The PC stays awake. The screen may go dark all the same.
  function awake(on) {
    if (on === (request !== null)) return
    if (on) request = host.blocker.start('prevent-app-suspension')
    else {
      host.blocker.stop(request)
      request = null
    }
  }
  function look() {
    const phone = host.reach(), busy = host.busy(), at = now()
    // The last phone was signed out, or the phone page is off. Then there is nothing to start for.
    if (!phone && had) start(false)
    had = phone
    if (busy || host.used()) until = at + (phone ? READING : MOMENT)
    awake(at < until || (phone && options.stayAwake && !host.battery()))
    if (sign && !busy && (!phone || host.waits())) return host.quit()
    // Nobody sits here to press "Try again". It is tried at once, and then with longer and longer pauses.
    if (at < next) return
    const lost = host.lost()
    if (lost === false) tries = 0
    if (lost !== true || (!sign && !host.used())) return
    next = at + MOMENT * Math.min(30, 2 ** tries++)
    host.again()
  }
  // ---- The window is closed, and the app goes on
  /** The sign near the clock of Windows. Without it nobody could find the app again. */
  function mark() {
    try {
      const made = new host.Tray(host.icon)
      made.setToolTip('FinalCommand')
      made.setContextMenu(host.Menu.buildFromTemplate([{ label: 'Open FinalCommand', click: host.front }, { type: 'separator' }, { label: 'Quit FinalCommand', click: host.quit }]))
      made.on('click', host.front)
      sign = made
    } catch {}
    return !!sign
  }
  /** False when closing the window ends the app, as it always did. A window that is gone already can only be closed once more
   * by a program that wants the app to end. */
  function aside() {
    if (sign || !options.stayOpen || !host.reach() || !mark()) return false
    win.hide()
    host.gone()
    if (options.stayTold) return true
    options.stayTold = true
    host.save()
    host.tell()
    return true
  }
  function opened() {
    if (!sign) return
    sign.destroy()
    sign = null
    host.here()
  }
  // ---- Together with Windows. Windows keeps this choice, and the person can take it back there too.
  const starts = () => {
    const s = app.getLoginItemSettings(entry)
    return s.openAtLogin && s.executableWillLaunchAtLogin
  }
  // Another copy of the app may stand there. That one is left alone.
  function start(on) {
    if (on || app.getLoginItemSettings(entry).openAtLogin) app.setLoginItemSettings({ ...entry, openAtLogin: on })
  }
  return {
    look, mark, aside, opened,
    /** Windows forgets the request when somebody sends the PC to sleep. */
    woke() {
      awake(false)
      look()
    },
    state: () => ({ open: options.stayOpen, awake: options.stayAwake, start: fs.existsSync(host.launcher) ? starts() : null }),
    set(p) {
      for (const k of ['stayOpen', 'stayAwake']) if (typeof p[k] === 'boolean') options[k] = p[k]
      if (typeof p.stayStart === 'boolean') {
        start(p.stayStart)
        if (starts() !== p.stayStart) throw Error('Windows did not take this. Look in the settings of Windows under Apps, Startup.')
      }
      look()
    },
  }
}
module.exports = { stay, CHOICES, QUIET, MOMENT, READING }
