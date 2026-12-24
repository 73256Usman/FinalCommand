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
      try { fs.rmSync(at, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 }) } catch { clean = false }
    }
    const all = path.join(this.home, 'sessions')
    let folders = []
    try { folders = fs.readdirSync(all, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch {}
    for (const id of this.ids) {
      for (const f of folders) if (fs.existsSync(path.join(all, f, id))) gone(path.join(all, f, id))
      gone(path.join(this.home, 'storages', 'session_projcache', 'sessions', id + '.json'))
      for (const at of [['undo', id], ['wish', id + '.json'], ['protect', id + '.json']]) gone(path.join(this.home, 'temp', ...at))
    }
    // What was pinned to the chat. No window shows it any more.
    try {
      const { read, atomic } = require('./projects.cjs'), file = path.join(this.home, 'storages', 'project-notes.json'), notes = read(file), before = Object.keys(notes).length
      for (const id of this.ids) for (const k of ['chat-', 'private-']) delete notes[k + id]
      if (Object.keys(notes).length < before) atomic(file, notes)
      const memory = path.join(path.dirname(this.home), 'memory.db')
      if (this.ids.size && fs.existsSync(memory)) require('./memory-db.cjs').forgetChats(this.list(), memory)
    } catch { clean = false }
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
module.exports = { RemovedChats, ID }
