// A fixed set of messages keeps the contents of projects out of Windows notifications.
const messages = {
  complete: 'Your reply is ready.',
  approval: 'Review a permission request in Work.',
  error: 'A task needs attention. Open FinalCommand for details.',
  test: 'Notifications are working.',
}
function createNotices(win, prefs, Notification, icon) {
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
      const test = kind === 'test'
      if (!Object.hasOwn(messages, kind) || win.isDestroyed()) return 'ignored'
      if (!test) {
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
      if (!test) {
        win.flashFrame(true)
        active = true
      }
      if (!Notification.isSupported()) return 'taskbar'
      try {
        const item = (current = new Notification({
          title: 'FinalCommand',
          body: messages[kind],
          icon,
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
module.exports = { createNotices }
