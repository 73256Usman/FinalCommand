// A fixed set of messages keeps the contents of projects out of Windows notifications.
const messages = {
  complete: ['Your reply is ready', 'Click to read it.'],
  approval: ['Waiting for your OK', 'The next step needs your permission.'],
  error: ['A task needs attention', 'Click to see what happened.'],
  test: ['Notifications are on', 'You will see messages like this one.'],
  aside: ['FinalCommand goes on running', 'Your phone still reaches it. To quit, right-click its sign near the clock. It may be behind the small arrow.'],
}
// Windows shows the name and icon that are registered for an app. Without that it shows the name of the program file.
const ID = 'FinalCommand.Portable.Desktop'
function register(icon, run = require('node:child_process').execFile) {
  const key = 'HKCU\\Software\\Classes\\AppUserModelId\\' + ID
  for (const [name, value] of [['DisplayName', 'FinalCommand'], ['IconUri', icon]])
    run('reg.exe', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true, timeout: 10000 }, () => {})
}
function createNotices(win, prefs, Notification) {
  let current,
    last = 0,
    previous = '',
    timer,
    active = false
  function clear() {
    clearTimeout(timer)
    if (!win.isDestroyed() && active) win.flashFrame(false)
    active = false
    try {
      current?.close()
    } catch {}
    current = null
  }
  win.on('focus', clear)
  win.on('closed', clear)
  return {
    clear,
    async show(kind) {
      const test = kind === 'test', aside = kind === 'aside'
      if (!Object.hasOwn(messages, kind) || win.isDestroyed()) return 'ignored'
      if (aside && !prefs.alerts) return 'disabled'
      if (!test && !aside) {
        if (
          !prefs.alerts ||
          (!prefs.answers && kind === 'complete') ||
          (!prefs.approvals && kind === 'approval') ||
          (!prefs.errors && kind === 'error')
        )
          return 'disabled'
        if (Date.now() - last < 3000 && previous === kind) return 'duplicate'
        previous = kind
        last = Date.now()
        const focused = win.isVisible() && win.isFocused() && !win.isMinimized()
        if (prefs.alertSound && (kind === 'approval' || !focused)) win.webContents.send('fc-alert', kind)
        if (focused) return 'focused'
      }
      clear()
      if (test && prefs.alertSound) win.webContents.send('fc-alert', 'approval')
      if (!test && !aside) {
        win.flashFrame(true)
        active = true
      }
      if (!Notification.isSupported()) return 'taskbar'
      try {
        const item = (current = new Notification({
          title: messages[kind][0],
          body: messages[kind][1],
          silent: true,
          timeoutType: 'default',
        }))
        item.once('click', () => {
          if (!win.isDestroyed()) {
            if (win.isMinimized()) win.restore()
            win.show()
            win.focus()
          }
        })
        timer = setTimeout(() => {
          if (item === current) {
            item.close()
            current = null
          }
        }, 15000)
        timer.unref()
        return await new Promise((resolve) => {
          const deadline = setTimeout(() => resolve('submitted'), 2000)
          const result = (s) => {
            clearTimeout(deadline)
            resolve(s)
          }
          item.once('failed', () => result('taskbar'))
          item.once('show', () => result('shown'))
          item.show()
        })
      } catch {
        return 'taskbar'
      }
    },
  }
}
module.exports = { createNotices, register, ID }
