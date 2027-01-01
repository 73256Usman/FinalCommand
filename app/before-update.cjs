'use strict'
// Before a new version opens the chats for the first time, they are copied as the old version left them.
// It happens at the start and not in the setup, so it also covers a repair, a way back to an older version and files that were copied by hand.
const fs = require('node:fs'), path = require('node:path')
const KEPT = 3, MOST = 1e9, NAME = /^chats-[0-9TZ-]+-[0-9a-f]{6}$/
const place = (data) => path.join(data, 'last-version.json')
function known(data) {
  try {
    const x = JSON.parse(fs.readFileSync(place(data), 'utf8'))
    return { version: String(x.version || ''), kept: (Array.isArray(x.kept) ? x.kept : []).filter((n) => typeof n === 'string' && NAME.test(n)) }
  } catch { return { version: '', kept: [] } }
}
function note(data, x) {
  fs.writeFileSync(place(data) + '.new', JSON.stringify(x), { flush: true })
  fs.renameSync(place(data) + '.new', place(data))
}
// A new installation has no chats yet.
const any = (data) => fs.existsSync(path.join(data, 'harness', 'storages', 'workspace.json'))
const due = (data, version) => known(data).version !== version
// Returns the name of the new backup, or null where there is nothing to copy. An error leaves the note as it was, so the next start tries again.
async function keepChats(data, version, recovery = require('./recovery.cjs')) {
  const old = known(data)
  if (old.version === version) return null
  if (!any(data)) return note(data, { version, kept: old.kept }), null
  const { backups } = await recovery.info(data), { gone, size } = require('./spare-room.cjs'), here = old.kept.filter((n) => fs.existsSync(path.join(backups, n)))
  let name
  for (;;) {
    try { name = (await recovery.snapshot(data, { untouched: true })).name; break } catch (e) {
      // On a full drive the older copies make room for the new one. The newest of them stays until the new one is there.
      if (e.code !== 'ENOSPC' || here.length < 2) throw e
      await gone(path.join(backups, here.shift()))
    }
  }
  // Only copies that were made here make room again. What the person saved stays. Each one holds every file that was sent in a chat, so
  // with many of those the older copies would take several times the room of the chats.
  const kept = [name]
  let room = 0
  for (const n of here.toReversed()) {
    if (kept.length < KEPT && (room += await size(path.join(backups, n))) <= MOST) kept.unshift(n)
    else { room = Infinity; await gone(path.join(backups, n)) }
  }
  note(data, { version, kept })
  return name
}
module.exports = { keepChats, due, any }
