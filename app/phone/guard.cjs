'use strict'
// Looks at every request before anything else does. What does not come from the person's own account, over the private
// network and to this PC's own name ends here. Nothing is opened, read or written, so every rule can be tried alone.
// The network program on this PC (Tailscale) adds the name of the account and the address of the device. It takes away
// whatever a visitor wrote there. A program on this PC can still make them up, so they only decide who may knock.
// What opens the door is the passkey.
const ONCE = ['host', 'origin', 'cookie', 'content-type', 'content-length', 'x-finalcommand', 'x-finalcommand-key', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'tailscale-user-login', 'sec-fetch-site']
// The two ranges that belong to devices of a private network of Tailscale.
const inside = (address) => {
  if (typeof address !== 'string') return false
  const four = /^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address)
  if (four) return +four[1] >= 64 && +four[1] <= 127 && +four[2] < 256 && +four[3] < 256
  return /^fd7a:115c:a1e0:[0-9a-f:]{1,29}$/.test(address) && require('node:net').isIPv6(address)
}
const here = (socket) => ['127.0.0.1', '::ffff:127.0.0.1'].includes(socket?.remoteAddress)
/** Why this request may not even knock, or nothing. `owner` is { name, port, login }: this PC in the private network. */
function stranger(req, owner) {
  if (!owner?.name || !owner.login) return 'closed'
  if (!here(req.socket)) return 'not from this PC'
  const seen = new Set()
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const key = req.rawHeaders[i].toLowerCase().replace(/_/g, '-')
    // A page that was opened to the whole internet by mistake is marked by Tailscale. It stays shut.
    if (/^tailscale-(?:funnel|ingress)/.test(key)) return 'public'
    // Two of the same could mean one thing to the network program and another one here.
    if (ONCE.includes(key) && seen.has(key)) return 'unclear'
    seen.add(key)
  }
  const h = req.headers, host = place(owner)
  if (h.host !== host || h['x-forwarded-host'] !== host) return 'another name'
  if (h['x-forwarded-proto'] !== 'https') return 'not sealed'
  if (h['tailscale-user-login'] !== owner.login) return 'another account'
  if (!inside(h['x-forwarded-for'])) return 'outside the network'
  return ''
}
/** Why this may not ask for anything, or nothing. Only the page itself may, never another page on the phone. */
function foreign(req, owner) {
  const h = req.headers
  if (req.method !== 'POST') return 'not a question'
  if (h.origin !== 'https://' + place(owner)) return 'another page'
  if (h['sec-fetch-site'] !== undefined && h['sec-fetch-site'] !== 'same-origin') return 'another page'
  // A page elsewhere can only send these two after asking for leave, and nobody here gives it.
  if (!/^application\/json(?:; ?charset=utf-8)?$/i.test(h['content-type'] || '') || h['x-finalcommand'] !== '1') return 'another page'
  return ''
}
const place = (owner) => owner.name + (owner.port === 443 ? '' : ':' + owner.port)
module.exports = { stranger, foreign, inside, place, origin: (owner) => 'https://' + place(owner) }
