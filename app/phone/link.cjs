'use strict'
// Signs in to the engine on this PC as a second program beside the window, the way the engine offers it to programs.
// Its key stays in here. It never goes to a phone, into a log or onto the drive.
const { randomUUID } = require('node:crypto')
const gone = (why = 'Your PC is still opening the chats. Try again in a moment.') => Object.assign(Error(why), { gone: true })
class Link {
  constructor({ interactions = 'none', patience = 20000 } = {}) {
    Object.assign(this, { url: '', interactions, patience, streams: new Map(), socket: null, joining: null, cookie: '' })
  }
  /** The engine has a new address after every start, and none while it is closed. */
  at(url) {
    if (url === this.url) return
    this.close()
    this.url = url || ''
  }
  get open() {
    return this.socket?.readyState === 1
  }
  /** Signs in when that is needed. Everybody who comes in the meantime waits for the same sign-in. */
  ready() {
    if (this.open) return Promise.resolve()
    if (!this.url) return Promise.reject(gone())
    const mine = (this.joining ??= this.join().finally(() => { if (this.joining === mine) this.joining = null }))
    return mine
  }
  async join() {
    const { origin, searchParams } = new URL(this.url), url = this.url
    const r = await fetch(`${origin}/connect?token=${encodeURIComponent(searchParams.get('token') || '')}&interactions=${this.interactions}`, { redirect: 'manual', signal: AbortSignal.timeout(this.patience) }).catch(() => { throw gone() })
    await r.body?.cancel().catch(() => {})
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    if (r.status !== 302 || !cookie) throw gone()
    const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/api/remote.mux', { headers: { cookie } })
    await new Promise((ok, no) => {
      const late = setTimeout(() => { socket.close(); no(gone()) }, this.patience)
      socket.onopen = () => { clearTimeout(late); ok() }
      socket.onerror = socket.onclose = () => { clearTimeout(late); no(gone()) }
    })
    if (url !== this.url) { socket.close(); throw gone() }
    Object.assign(this, { socket, cookie, origin })
    socket.onmessage = (m) => { if (typeof m.data === 'string') this.hear(m.data) }
    socket.onerror = () => {}
    socket.onclose = () => { if (this.socket === socket) this.drop() }
  }
  hear(text) {
    let f
    try { f = JSON.parse(text) } catch { return }
    const s = this.streams.get(f.streamId)
    if (!s) return
    if (f.type === 'item') return s.on(f.value)
    this.streams.delete(f.streamId)
    s.over(f.type === 'error' ? Object.assign(Error(f.error?.message || 'The engine stopped answering.'), { code: f.error?.code }) : null)
  }
  drop() {
    this.socket = null
    this.cookie = ''
    const all = [...this.streams.values()]
    this.streams.clear()
    for (const s of all) s.over(gone('The connection to your chats was lost for a moment.'))
  }
  close() {
    const socket = this.socket
    this.joining = null
    this.drop()
    if (socket) { socket.onclose = null; socket.close() }
  }
  /** One question, one answer. */
  async call(endpoint, args, ms = this.patience) {
    await this.ready()
    const rpcId = randomUUID()
    const r = await fetch(`${this.origin}/api/${endpoint}`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: this.cookie }, signal: AbortSignal.timeout(ms),
      body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload: { args } }),
    }).catch(() => { throw gone('Your PC did not answer in time.') })
    if (!r.ok) { await r.body?.cancel().catch(() => {}); throw gone('Your PC did not answer in time.') }
    const { result } = await r.json()
    if (result?.ok) return result.value
    throw Object.assign(Error(result?.error?.message || 'That did not work.'), { code: result?.error?.code || 'unknown' })
  }
  /** Everything that happens from now on. Gives back what ends it. `over` hears once that nothing more comes. */
  async follow(endpoint, args, on, over = () => {}) {
    await this.ready()
    const streamId = randomUUID(), socket = this.socket
    this.streams.set(streamId, { on, over })
    socket.send(JSON.stringify({ type: 'open', streamId, endpoint, payload: { args } }))
    return () => { if (this.streams.delete(streamId) && socket.readyState === 1) socket.send(JSON.stringify({ type: 'cancel', streamId })) }
  }
  /** Only the state at this moment. */
  async first(endpoint, args) {
    let stop, late
    try {
      return await new Promise((ok, no) => {
        late = setTimeout(() => no(gone('Your PC did not answer in time.')), this.patience)
        this.follow(endpoint, args, ok, (e) => no(e || gone())).then((end) => (stop = end), no)
      })
    } finally {
      clearTimeout(late)
      stop?.()
    }
  }
}
module.exports = { Link, gone }
