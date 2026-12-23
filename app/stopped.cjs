'use strict'
// The page that appears when the app cannot open at all. It looks like the app and says what to do next.
const { app, BrowserWindow, shell } = require('electron')
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
// A short reason in plain words. The exact error goes into the report.
function why(e) {
  const text = String(e?.message || e), said = require('./plain.cjs').plain(e)
  if (e?.code === 'ENOENT') return 'A part of FinalCommand is missing. Run the setup again to bring it back. Your chats, projects and models stay as they are.'
  if (said !== text.replace(/^(?:\w*Error: )+/, '')) return said
  return 'Something unexpected happened at the start. Try again, and report it if it comes back.'
}
const page = (text) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>FinalCommand</title>
<style>*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:flex;flex-direction:column;padding:26px 28px 22px;background:#161617;color:#f1f1f3;font:14px/1.6 "Segoe UI Variable Text","Segoe UI",sans-serif;-webkit-app-region:drag;user-select:none;animation:in .28s cubic-bezier(.2,.8,.2,1)}
h1{margin:0;font-size:18px;font-weight:600;letter-spacing:-.3px}p{flex:1;margin:10px 0 0;color:#bbb}nav{display:flex;gap:8px;justify-content:flex-end}a{padding:9px 16px;border-radius:11px;background:#303031;color:#f1f1f3;font-size:13px;text-decoration:none;-webkit-app-region:no-drag;-webkit-user-drag:none;transition:background .16s}a:hover{background:#3a3a3c}a:focus-visible{outline:1px solid #ffffff80}a.main{background:#f1f1f3;color:#161617}a.main:hover{background:#fff;box-shadow:0 0 18px #ffffff40}a.quiet{margin-right:auto;background:none;color:#a9a9ae;padding-left:0}a.quiet:hover{color:#fff}@keyframes in{from{opacity:0;transform:translateY(6px)}}</style>
<h1>FinalCommand could not open</h1><p>${esc(text)}</p><nav><a class="quiet" href="https://x.invalid/report">Report this problem</a><a href="https://x.invalid/close">Close</a><a class="main" href="https://x.invalid/again">Try again</a></nav>`

let shown = false
async function show(e, problems) {
  if (shown) return
  shown = true
  const leave = () => {
    problems?.end()
    app.exit(1)
  }
  try {
    await app.whenReady()
    const before = BrowserWindow.getAllWindows()
    const win = new BrowserWindow({
      width: 480, height: 232, resizable: false, maximizable: false, frame: false, center: true, show: false,
      title: 'FinalCommand', backgroundColor: '#161617', icon: require('node:path').join(__dirname, 'mark.ico'),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    })
    for (const w of before) w.hide()
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => {
      event.preventDefault()
      const to = new URL(event.url).pathname
      if (to === '/report') return void shell.openExternal(problems.link('FinalCommand could not open', problems.text()))
      if (to === '/again') app.relaunch()
      leave()
    })
    win.on('closed', leave)
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page(why(e))))
    win.show()
  } catch {
    require('electron').dialog.showErrorBox('FinalCommand could not open', why(e))
    leave()
  }
}
module.exports = { show, why, page }
