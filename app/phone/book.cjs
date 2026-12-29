'use strict'
// The phones that belong to this PC, and what was done from them.
// Windows seals the list for the person who is signed in, like the accounts. A file that somebody writes by hand adds no phone.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const MOST = 5
async function write(file, bytes) {
  const next = file + '.' + crypto.randomBytes(4).toString('hex')
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  await fs.promises.writeFile(next, bytes)
  await fs.promises.rename(next, file)
}
class Book {
  constructor({ home, accounts = require('../device-accounts.cjs'), log = require('../logger.cjs') }) {
    Object.assign(this, { home, accounts, log, phones: [], lost: false, writing: Promise.resolve(), told: new Map() })
  }
  async open() {
    const device = await this.accounts.device(this.home)
    if (device.temporary) throw Error('Windows cannot protect the list of your phones right now, so the phone page stays closed. Restart the PC and try again.')
    this.file = path.join(this.home, 'accounts', 'phones-' + device.id + '.vault')
    this.store = this.accounts.storage((file) => fs.promises.readFile(file), write)
    this.lost = false
    try {
      const kept = JSON.parse(await this.store.readFile(this.file, 'utf8'))
      this.phones = kept.phones.filter((p) => p?.id && p.key?.id && Array.isArray(p.addresses))
    } catch (e) {
      // A list that cannot be opened lets nobody in. Every phone is paired again then.
      this.phones = []
      this.lost = e.code !== 'ENOENT'
    }
    return this
  }
  /** What the settings page shows. The passkeys stay in here. */
  list() {
    return this.phones.map(({ id, name, added, seen, home }) => ({ id, name, added, seen, home: !!home }))
  }
  at(address) {
    return this.phones.find((p) => p.addresses.includes(address))
  }
  save() {
    const text = JSON.stringify({ v: 1, phones: this.phones })
    return (this.writing = this.writing.catch(() => {}).then(() => this.store.writeFileAtomic(this.file, text)))
  }
  /** One phone has one place in the list. The same phone paired again takes the place of the old entry. */
  async add({ name, node, addresses, key }) {
    const others = this.phones.filter((p) => p.node !== node && !p.addresses.some((a) => addresses.includes(a)))
    if (others.length >= MOST) throw Error('Five phones are connected already. Remove one of them first.')
    const phone = { id: crypto.randomBytes(9).toString('base64url'), name: String(name || 'Phone').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Phone', node, addresses: [...addresses], key, added: Date.now(), seen: Date.now() }
    const before = this.phones
    this.phones = [...others, phone]
    try { await this.save() } catch (e) { this.phones = before; throw e }
    this.lost = false
    return phone
  }
  /** The phone is out at once, even when the drive cannot be written to right now. */
  async drop(id) {
    const phone = this.phones.find((p) => p.id === id)
    if (!phone) return false
    this.phones = this.phones.filter((p) => p !== phone)
    await this.save()
    return true
  }
  async used(phone, counter) {
    phone.seen = Date.now()
    phone.key.counter = counter
    await this.save()
  }
  /** The page was opened from its icon on the Home Screen, so that step of the setup is done. */
  async placed(phone) {
    if (phone.home) return
    phone.home = true
    await this.save()
  }
  /** Who did what, without a word of what was written. */
  note(what, phone, more) {
    this.log.logPhone({ what, ...(phone && { phone: phone.name }), ...more })
  }
  // A visitor who knocks again and again gets one line a minute, not a full drive.
  refused(why, from) {
    const key = why + ' ' + from, now = Date.now()
    if (now - (this.told.get(key) || 0) < 60000) return
    if (this.told.size > 200) this.told.clear()
    this.told.set(key, now)
    this.note('refused', null, { why, from: String(from || '').slice(0, 60) })
  }
}
module.exports = { Book }
