'use strict'
// Before a new version opens the chats for the first time, they are copied as the old version left them.
// It happens at the start and not in the setup, so it also covers a repair, a way back to an older version and files that were copied by hand.
const fs = require('node:fs'), path = require('node:path')
const KEPT = 3, NAME = /^chats-[0-9TZ-]+-[0-9a-f]{6}$/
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
  const { name } = await recovery.snapshot(data, { untouched: true })
  const kept = [...old.kept, name]
  note(data, { version, kept: kept.slice(-KEPT) })
  // Only copies that were made here make room again. What the person saved stays.
  const { backups } = await recovery.info(data)
  for (const n of kept.slice(0, -KEPT)) await fs.promises.rm(path.join(backups, n), { recursive: true, force: true }).catch(() => {})
  return name
}
module.exports = { keepChats, due, any }
