'use strict'
// Chat and Work are two areas of one window. Every chat belongs to one of them, and this is still known after a restart.
const fs = require('node:fs'),
  path = require('node:path')

class Areas {
  constructor(file) {
    this.file = file
    this.area = 'work'
    this.chats = new Map()
    try {
      const kept = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (['chat', 'work'].includes(kept.area)) this.area = kept.area
      for (const [sid, mode] of Object.entries(kept.chats || {})) if (['chat', 'work'].includes(mode)) this.chats.set(sid, mode)
    } catch {}
  }
  /** A helper of a chat has no area of its own. It gets no tools here, as before. */
  of(sid) {
    return this.chats.get(sid) || 'chat'
  }
  work() {
    return [...this.chats].filter(([, mode]) => mode === 'work').map(([sid]) => sid)
  }
  set(sid, mode) {
    // The chats used last stay at the end, so the oldest ones are forgotten first.
    this.chats.delete(sid)
    this.chats.set(sid, mode)
    this.save()
  }
  /** A chat came into view. A new one joins the area that is open, a known one brings its own area along. */
  shown(sid, blank) {
    const known = this.chats.get(sid)
    if (blank || !known) this.set(sid, this.area)
    else if (known !== this.area) this.go(known)
    else if ([...this.chats.keys()].pop() !== sid) this.set(sid, known)
  }
  forget(sid) {
    if (this.chats.delete(sid)) this.save()
  }
  go(area) {
    this.area = area
    this.save()
  }
  save() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 400)
    this.timer.unref?.()
  }
  flush() {
    clearTimeout(this.timer)
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file + '.new', JSON.stringify({ area: this.area, chats: Object.fromEntries([...this.chats].slice(-4000)) }))
      fs.renameSync(this.file + '.new', this.file)
    } catch {}
  }
}
module.exports = { Areas }
