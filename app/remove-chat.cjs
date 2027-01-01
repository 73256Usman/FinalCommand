'use strict'
// Deletes a chat for good. The chat program may still have it open, so what is left goes at the next start, before
// that program reads its list again. Files that the chat made in a project are the person's own and stay.
const fs = require('node:fs'),
  path = require('node:path')
const ID = /^session-[a-zA-Z0-9-]{8,80}$/
class RemovedChats {
  constructor(home) {
    this.home = home
    this.file = path.join(home, 'storages', 'deleted-chats.json')
    this.asked = new Set()
    try { this.ids = new Set(JSON.parse(fs.readFileSync(this.file, 'utf8')).filter((x) => ID.test(x))) } catch { this.ids = new Set() }
  }
  list() { return [...this.ids] }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file + '.new', JSON.stringify(this.list()))
    fs.renameSync(this.file + '.new', this.file)
  }
  /** Written down before anything is deleted, so a power cut in between leaves nothing half there. */
  add(ids) {
    for (const id of ids) if (ID.test(id)) this.ids.add(id)
    this.save()
    // The engine has its saved prompts open. It finds this before it opens them the next time.
    const prompts = path.join(path.dirname(this.home), 'cache', 'kv.old')
    fs.mkdirSync(path.dirname(prompts), { recursive: true })
    fs.writeFileSync(prompts, '')
    this.files()
  }
  /** True when nothing of these chats is left on the drive. */
  files() {
    let clean = true
    const gone = (at) => {
      // An earlier version of a file that was protected against writing is protected as well, and only the second way can delete that.
      try { fs.rmSync(at, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 }) } catch { try { require('./spare-room.cjs').remove(at) } catch { clean = false } }
    }
    const all = path.join(this.home, 'sessions')
    let folders = []
    try { folders = fs.readdirSync(all, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch {}
    for (const id of this.ids) {
      for (const f of folders) if (fs.existsSync(path.join(all, f, id))) gone(path.join(all, f, id))
      gone(path.join(this.home, 'storages', 'session_projcache', 'sessions', id + '.json'))
      // What the tools kept for this chat alone: its last request, what it was told to leave alone, earlier versions of its files.
      for (const kept of [['wish', id + '.json'], ['protect', id + '.json'], ['undo', id]]) gone(path.join(this.home, 'temp', ...kept))
    }
    // The note that was pinned to the chat, and the mark that it was private.
    try { require('./memory.cjs').forget(this.home, this.list()) } catch { clean = false }
    return clean
  }
  /** Before the chat program starts: the rest of the files and every mention in the lists. */
  start() {
    if (!this.ids.size) return
    const clean = this.files(), without = (l) => (Array.isArray(l) ? l.filter((x) => !this.ids.has(x)) : l)
    const { read, atomic } = require('./projects.cjs'), file = path.join(this.home, 'storages', 'workspace.json')
    if (fs.existsSync(file)) {
      const db = read(file)
      if (!db.global) return
      db.global.archivedSessionIds = without(db.global.archivedSessionIds)
      db.global.pinnedSessionIds = without(db.global.pinnedSessionIds)
      for (const w of Object.values(db.tables?.workspaces || {})) w.sessionIds = without(w.sessionIds)
      atomic(file, db)
    }
    if (!clean) return
    this.ids.clear()
    this.save()
  }
}
// What the question before deleting says. A backup is a copy of every chat of its day, so it still holds this one.
const words = (backup) => 'The chat cannot be brought back. Files it made stay in your project. The copies of files you added to it and of long texts go within 30 days, and what the model stored for speed when it next starts.' + (backup ? ' Backups that you made before still hold the chat. To remove them too, open Settings, Storage and backup, Open backups.' : '')
module.exports = { RemovedChats, ID, words }
