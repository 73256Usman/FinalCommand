'use strict'
// Connects a new phone. The PC shows a code that works for one phone and for two minutes. The phone makes its passkey
// with Face ID, both show the same number, and nothing counts before the person says yes at the PC.
const crypto = require('node:crypto')
const passkey = require('./passkey.cjs')
const { wrong } = require('./acts.cjs')
const LAST = 2 * 60000, TRIES = 5, GOING = ['code', 'face', 'ask']
const old = () => wrong('This code does not work any more. Show a new one on your PC and scan it.', { status: 403 })
class Pairing {
  // book: the list of phones. device(address): what the private network says about that device.
  // question(name, number, signal): asks at the PC. changed(): something else is to be shown there.
  constructor({ book, device, question, changed = () => {}, now = Date.now }) {
    Object.assign(this, { book, device, question, changed, now, one: null })
  }
  /** A new code. The one before it is worth nothing from then on. */
  start() {
    this.stop()
    this.one = { code: passkey.question().slice(0, 22), until: this.now() + LAST, tries: 0, step: 'code', end: new AbortController() }
    return this.one.code
  }
  stop() {
    this.one?.end.abort()
    this.one = null
    this.changed()
  }
  /** What the settings page shows. The code itself is only given out once, by start(). */
  state() {
    const p = this.live()
    return p ? { step: p.step, until: p.until, name: p.who?.name || '', number: p.number || 0, why: p.why || '' } : null
  }
  /** What came of the last code is old news when the settings page is opened again. */
  tidy() {
    const p = this.live()
    if (p && !GOING.includes(p.step)) this.one = null
  }
  live() {
    const p = this.one
    if (p && GOING.includes(p.step) && this.now() > p.until) this.finish(p, 'late')
    return p
  }
  finish(p, step, why) {
    Object.assign(p, { step, why, code: '', challenge: '' })
    p.end.abort()
    this.changed()
  }
  /** The phone has scanned the code. It gets the number to compare, and the question for its new passkey. */
  async begin({ code }, { address, owner }) {
    const p = this.live()
    if (!p || !['code', 'face'].includes(p.step)) throw old()
    if (typeof code !== 'string' || !passkey.same(code, p.code)) {
      this.book.refused('a wrong code', address)
      if (++p.tries >= TRIES) this.finish(p, 'late')
      throw old()
    }
    // The first device that knows the code is the only one. It may load the page a second time.
    if (p.address && p.address !== address) throw old()
    p.address = address
    // Of two pages that are loading at once, the later one counts. That is the one in front.
    const turn = (p.turn = (p.turn || 0) + 1)
    let who
    try {
      who = await this.device(address)
      if (who.login !== owner.login || who.tagged) throw wrong('This device belongs to another account in Tailscale.', { status: 403 })
      if (owner.addresses?.includes(address)) throw wrong('Open this page on your iPhone, not on the PC itself.', { status: 403 })
    } catch (e) {
      if (!p.who) p.address = ''
      throw e.said ? e : wrong('Your PC could not check this device. Try again.')
    }
    if (this.one !== p || !p.code || p.turn !== turn) throw old()
    Object.assign(p, { who, step: 'face', until: this.now() + LAST, ticket: passkey.question(), number: p.number || crypto.randomInt(10, 100), challenge: passkey.question() })
    this.changed()
    // The same phone always gets the same name for its key, so a new key takes the place of the old one in its list.
    return { ticket: p.ticket, number: p.number, challenge: p.challenge, user: passkey.b64(passkey.hash('finalcommand/phone-v1/' + owner.name + '/' + who.node)), pc: owner.name.split('.')[0] }
  }
  mine(ticket, address) {
    const p = this.live()
    if (!p?.ticket || typeof ticket !== 'string' || !passkey.same(ticket, p.ticket) || !p.who.addresses.includes(address)) throw old()
    return p
  }
  /** The new passkey is there. From here on it waits for the yes at the PC. */
  done({ ticket, passkey: credential }, { address, origin, site }) {
    const p = this.mine(ticket, address), challenge = p.challenge
    if (p.step !== 'face' || !challenge) throw old()
    // One question, one answer. After a slip the phone asks for a new one.
    p.challenge = ''
    let key
    try { key = passkey.create(credential, { challenge, origin, site }) } catch (e) {
      this.book.refused(e.message, p.who.name)
      throw wrong('Face ID did not work. Try again.', { status: 403 })
    }
    Object.assign(p, { step: 'ask', until: this.now() + LAST })
    this.changed()
    void this.answer(p, key)
  }
  async answer(p, key) {
    try {
      const yes = await this.question(p.who.name, p.number, AbortSignal.any([p.end.signal, AbortSignal.timeout(LAST)]))
      if (this.one !== p || p.step !== 'ask') return
      if (!yes) return this.finish(p, 'no')
      p.phone = await this.book.add({ ...p.who, key })
      this.book.note('paired', p.phone)
      this.finish(p, 'done')
    } catch (e) {
      if (this.one === p && p.step === 'ask') this.finish(p, 'no', e.message)
    }
  }
  /** The phone asks how it went. A yes is handed out once, and it opens the page at the same time. */
  wait({ ticket }, { address }) {
    const p = this.mine(ticket, address)
    if (p.step === 'done' && !p.given) { p.given = true; return { phone: p.phone } }
    if (p.step === 'no') return { no: true, why: p.why || '' }
    if (p.step === 'ask') return { wait: true }
    throw old()
  }
}
module.exports = { Pairing, LAST, TRIES }
