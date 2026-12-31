'use strict'
// Where the browser stands in the window, and what the panel around it shows.
const fs = require('node:fs'), path = require('node:path')
const { Browser } = require('./browser.cjs')
const TOP = 46, HEAD = 80, CODE = 44, FILE = 36, IN = 420, OUT = 240, EDGE = 6
// The curves --fc-in and --fc-out of motion.css, so the chat gives way exactly as the panel comes and goes.
const curve = (x1, y1, x2, y2) => (x) => { const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3; let lo = 0, hi = 1; for (let i = 0; i < 20; i++) { const t = (lo + hi) / 2; if (at(x1, x2, t) < x) lo = t; else hi = t } return at(y1, y2, lo) }
const COMES = curve(0.2, 0.8, 0.2, 1), GOES = curve(0.4, 0, 1, 1)
class Side {
  // paper(address): the document of this PC that stands there, or ''. start(file): opens it in its own program and says what went wrong.
  constructor({ win, View, partition, own, downloads, askDownload, options, save, relayout, outside, serve, paper = () => '', start, ads }) {
    Object.assign(this, { win, options, save, relayout, outside, paper, start })
    this.copies = []
    this.open = false
    this.ready = false
    this.part = 1
    this.code = null
    this.browser = new Browser({ View, partition, own, downloads, askDownload, serve, ads, changed: () => this.tell() })
    this.browser.gone = (view) => { try { win.contentView.removeChildView(view) } catch {} }
    this.browser.keys = (wc) => win.isFocused() && wc.focus()
  }
  // How much of the window the panel takes. A small window shows either the chat or the browser.
  room(width) {
    if (!this.open) return 0
    if (width < 1000) return width
    return Math.round(Math.min(Math.max(this.options.sideWidth || width * 0.46, 400), width - 520))
  }
  fresh() {
    const now = Date.now()
    return [...this.browser.files, ...this.copies].filter((f) => f.state === 'running' || now - (f.ended ||= now) < 6000).slice(-3)
  }
  layout(width, height, hidden) {
    const room = this.room(width), now = this.browser.current
    for (const t of this.browser.tabs) {
      if (!t.placed) { this.win.contentView.addChildView(t.view); t.placed = true; t.view.setVisible(false) }
      const show = this.open && this.ready && !hidden && !this.dragging && t === now && !!t.url && !t.error
      if (show) {
        const top = TOP + HEAD + (this.code ? CODE : 0), left = width - room + (room === width ? 0 : EDGE)
        t.view.setBounds({ x: left, y: top, width: Math.max(1, width - left), height: Math.max(1, height - top - this.fresh().length * FILE) })
      }
      if (t.shown !== show) t.view.setVisible((t.shown = show))
    }
    return room === width ? room : Math.round(room * this.part)
  }
  // Without this the chat jumps to its new width, and then the panel moves over an empty place.
  async slide(to, ms) {
    const { motion } = this.options, turn = (this.turn = {}), from = this.part, began = Date.now(), long = motion === 'off' ? 0 : ms * (motion === 'calm' ? 1.4 : 1)
    for (;;) {
      const t = long ? Math.min(1, (Date.now() - began) / long) : 1
      this.part = from + (to - from) * (to ? COMES : GOES)(t)
      if (t === 1) this.part = to
      this.relayout()
      if (t === 1) return true
      await new Promise((r) => setTimeout(r, 12))
      if (turn !== this.turn || this.win.isDestroyed()) return false
    }
  }
  state() {
    const [width] = this.win.getContentSize(), s = this.browser.state(), room = this.open ? this.room(width) : this.last || Math.round(width * 0.46)
    this.last = room
    const fresh = this.fresh(), file = this.open && this.paper(this.browser.current?.url)
    return { ...s, paper: file ? { app: require('./doc-page.cjs').program(file) } : null, open: this.open && !this.leaving, width: room, alone: room >= width, code: this.code, working: !!this.browser.working, files: fresh.map(({ name, state, part }) => ({ name, state, part, fresh: true })) }
  }
  // Many small changes in a row become one message.
  tell() {
    if (this.told) return
    this.told = setTimeout(() => {
      this.told = null
      if (this.win.isDestroyed()) return
      this.win.webContents.send('fc-browser', this.state())
      this.relayout()
      clearTimeout(this.later)
      if (this.fresh().some((f) => f.state !== 'running')) this.later = setTimeout(() => this.tell(), 6100)
    }, 16)
  }
  async show() {
    if (this.open && !this.leaving) return
    // Whoever changes their mind while it goes gets it back from where it is.
    if (!this.leaving) this.part = 0
    this.leaving = false
    this.open = true
    this.tell()
    if (!(await this.slide(1, IN))) return
    this.ready = true
    // A first tab takes a moment to start, and the panel would stand still for it.
    if (!this.browser.tabs.length) { this.browser.open(); this.tell() }
    this.relayout()
  }
  async hide() {
    if (!this.open || this.leaving) return
    this.leaving = true
    const [width] = this.win.getContentSize()
    this.last = this.room(width)
    this.ready = false
    this.relayout()
    this.win.webContents.send('fc-browser', { ...this.state(), open: false })
    if (!(await this.slide(0, OUT))) return
    this.open = this.leaving = false
    this.part = 1
    this.tell()
    this.relayout()
  }
  async do(op, value) {
    const b = this.browser
    if (op === 'show') await this.show()
    else if (op === 'hide') await this.hide()
    else if (op === 'new') b.open()
    else if (op === 'select') b.select(value)
    else if (op === 'close') { b.close(value); if (!b.tabs.length) await this.hide() }
    else if (op === 'go') { await this.show(); await b.go(String(value).slice(0, 4000)) }
    else if (op === 'press' && (value === 'outside' || value === 'save')) {
      const u = b.current?.url || '', file = this.paper(u)
      if (value === 'save') { if (file) await this.copy(file) }
      else if (file) { const no = await this.start(file); if (no) throw Error(`${path.basename(file)} did not open: ${no}`) }
      else if (/^https?:/i.test(u)) await this.outside(u)
    }
    else if (op === 'press') b.press(value)
    // Adverts on or off for the site that is open. The page is loaded again, because what was turned away is missing on it.
    else if (op === 'ads') {
      const site = b.ads.site(b.current?.url), off = this.options.adsOff
      if (site) { this.options.adsOff = off.includes(site) ? off.filter((s) => s !== site) : [...off, site]; this.save(); b.press('reload') }
    }
    else if (op === 'drag') { this.dragging = !!value; if (!value) this.save() }
    else if (op === 'width') this.options.sideWidth = Math.min(Math.max(Math.round(+value) || 0, 400), 3000)
    else if (op !== 'state') throw Error('Unknown browser action.')
    this.tell()
    this.relayout()
    return true
  }
  // A click on the name of a mail. The viewer beside the chat knows no mails: it showed the raw source of one kind and nothing of the
  // other. false: this is no mail that can be shown, so the click goes on to that viewer.
  async mail(file) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file) || !/\.(?:eml|msg)$/i.test(file)) return false
    // Made ready first. A damaged file opens no empty panel, and a page that the person has open keeps its tab.
    let url
    try { if (!require('./doc-page.cjs').shows(file)) return false; url = await this.browser.serve(file, '', '') } catch { return false }
    if (this.browser.current?.url) this.browser.open()
    return this.do('go', url)
  }
  // The document that is shown, once more in Downloads. Windows copies its own note about where a file came from along with it.
  async copy(file) {
    const to = this.browser.spot(path.basename(file)), name = path.basename(to)
    await fs.promises.copyFile(file, to, fs.constants.COPYFILE_EXCL).catch((e) => { throw Error(`${name} was not saved in Downloads: ${e.code}`) })
    this.copies.push({ name, state: 'done', part: 1 })
  }
  // A sign-in with a short code. The code is FinalCommand's own, so it can be filled in for the person.
  // The password and the last "Authorize" stay with them.
  async signIn({ url, text, code, done, fill }) {
    const t = this.browser.open()
    this.code = { text, value: code }
    await this.show()
    t.view.webContents.loadURL(url).catch(() => {})
    this.tell()
    let filled = false
    while (!done()) {
      await new Promise((r) => setTimeout(r, 700))
      if (!this.browser.tab(t.id)) break
      const wc = t.view.webContents
      if (fill && !filled && !wc.isLoadingMainFrame() && fill.on.test(wc.getURL())) filled = await this.browser.run(t, `(${fill.how})(${JSON.stringify(code)})`).catch(() => false)
    }
    this.code = null
    this.tell()
    return !!this.browser.tab(t.id)
  }
}
// github.com/login/device has one box for each character, or one box for all of them.
const GITHUB = {
  on: /^https:\/\/github\.com\/login\/device(?:[/?#]|$)/,
  how: `(code) => {
    const put = (e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })) }
    const c = code.replace('-', ''), boxes = [...document.querySelectorAll('input[id^="user-code"],input[name^="user-code"]')].filter((e) => e.type !== 'hidden')
    if (boxes.length >= 8) boxes.filter((e) => e.maxLength === 1).slice(0, 8).forEach((e, i) => put(e, c[i]))
    else if (boxes.length === 1) put(boxes[0], code)
    else return false
    return true
  }`,
}
module.exports = { Side, GITHUB }
