'use strict'
// Checks the passkey of the phone. The phone keeps the secret half behind Face ID, and here is only the half that checks.
// A copied answer opens nothing, because every answer belongs to one question that was made up a moment before.
const crypto = require('node:crypto')
const b64 = (bytes) => Buffer.from(bytes).toString('base64url')
const hash = (x) => crypto.createHash('sha256').update(x).digest()
const same = (a, b) => { const x = hash(String(a)), y = hash(String(b)); return crypto.timingSafeEqual(x, y) }
const bad = (why) => Error('The passkey did not fit. ' + why)
// What comes from the phone is text. Anything that is not exactly this alphabet is no passkey.
function bytes(text, max = 4096) {
  if (typeof text !== 'string' || !text || text.length > max || !/^[A-Za-z0-9_-]+$/.test(text)) throw bad('It could not be read.')
  return Buffer.from(text, 'base64url')
}
// Passkeys are written in CBOR. This reads the small part of it that they use, and nothing with an open end.
function cbor(buffer, start = 0) {
  let at = start
  const take = (n) => { if (at + n > buffer.length) throw bad('It is cut off.'); at += n; return buffer.subarray(at - n, at) }
  const read = (deep) => {
    if (deep > 6) throw bad('It could not be read.')
    const first = take(1)[0], kind = first >> 5, short = first & 31
    if (kind === 7) { if (short === 20 || short === 21) return short === 21; if (short === 22) return null; throw bad('It could not be read.') }
    if (short > 26) throw bad('It could not be read.')
    const n = short < 24 ? short : short === 24 ? take(1)[0] : short === 25 ? take(2).readUInt16BE() : take(4).readUInt32BE()
    if (kind === 0) return n
    if (kind === 1) return -1 - n
    if (kind === 2) return take(n)
    if (kind === 3) return take(n).toString('utf8')
    if (kind === 6 || n > 64) throw bad('It could not be read.')
    if (kind === 4) return Array.from({ length: n }, () => read(deep + 1))
    const map = new Map()
    for (let i = 0; i < n; i++) { const key = read(deep + 1); if (map.has(key)) throw bad('It could not be read.'); map.set(key, read(deep + 1)) }
    return map
  }
  const value = read(0)
  return { value, end: at }
}
// The first part of every answer: whom it is for, whether a face or finger was checked, and how often it was used.
function facts(data, site) {
  if (data.length < 37) throw bad('It is cut off.')
  if (!data.subarray(0, 32).equals(hash(site))) throw bad('It belongs to another page.')
  const flags = data[32]
  if (!(flags & 1) || !(flags & 4)) throw bad('Face ID was not used.')
  return { flags, counter: data.readUInt32BE(33) }
}
// The second part says which question is answered and on which page.
function asked(response, kind, { challenge, origin }) {
  const raw = bytes(response?.clientDataJSON)
  let said
  try { said = JSON.parse(raw.toString('utf8')) } catch { throw bad('It could not be read.') }
  if (said?.type !== kind) throw bad('It answers something else.')
  if (typeof said.challenge !== 'string' || !challenge || !same(said.challenge, challenge)) throw bad('It answers an older question.')
  if (said.origin !== origin || said.crossOrigin === true || (said.topOrigin !== undefined && said.topOrigin !== origin)) throw bad('It belongs to another page.')
  return raw
}
/** A new passkey of a phone: what has to be kept of it. `site` is the name of this PC in the private network. */
function create(credential, { challenge, origin, site }) {
  asked(credential?.response, 'webauthn.create', { challenge, origin })
  const whole = bytes(credential.response.attestationObject, 16384), { value, end } = cbor(whole)
  const data = value instanceof Map ? value.get('authData') : null
  if (!Buffer.isBuffer(data) || end !== whole.length) throw bad('It could not be read.')
  const { flags, counter } = facts(data, site)
  if (!(flags & 64) || data.length < 55) throw bad('It is cut off.')
  const length = data.readUInt16BE(53), id = data.subarray(55, 55 + length)
  if (!length || length > 1023 || id.length !== length || credential.id !== b64(id)) throw bad('It could not be read.')
  const { value: key, end: last } = cbor(data, 55 + length)
  if (!(key instanceof Map) || (last !== data.length && !(flags & 128))) throw bad('It could not be read.')
  // ES256, the kind that every iPhone makes.
  const x = key.get(-2), y = key.get(-3)
  if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) throw bad('This kind is not supported.')
  const kept = { id: b64(id), x: b64(x), y: b64(y), counter }
  try { open(kept) } catch { throw bad('This kind is not supported.') }
  return kept
}
const open = (kept) => crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: kept.x, y: kept.y }, format: 'jwk' })
/** Checks an answer of a phone that is known. Gives back the new count of its use, or throws. */
function check(credential, kept, { challenge, origin, site }) {
  if (typeof credential?.id !== 'string' || !kept?.id || !same(credential.id, kept.id)) throw bad('It belongs to another phone.')
  const raw = asked(credential.response, 'webauthn.get', { challenge, origin })
  const data = bytes(credential.response.authenticatorData), { counter } = facts(data, site)
  if (!crypto.verify('sha256', Buffer.concat([data, hash(raw)]), { key: open(kept), dsaEncoding: 'der' }, bytes(credential.response.signature))) throw bad('The signature is wrong.')
  // An iPhone always says 0 here. Where a passkey counts, the count can only grow, or somebody has a copy.
  if ((counter || kept.counter) && counter <= kept.counter) throw bad('It was used before.')
  return counter
}
const question = () => b64(crypto.randomBytes(32))
module.exports = { create, check, question, cbor, hash, same, b64 }
