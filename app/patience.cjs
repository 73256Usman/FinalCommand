'use strict'
// A slow PC may read a long chat for more than five minutes before the first word comes. The usual limits of a web
// request would break the job then. The engine runs on the same PC, so the app waits for it as long as it lives, and
// the chat gets a sign of life while it waits.
let agent
function unlimited() {
  if (agent === undefined) {
    const known = globalThis[Symbol.for('undici.globalDispatcher.1')] || globalThis[Symbol.for('undici.globalDispatcher.2')]
    if (!known) return {}
    try { agent = new known.constructor({ headersTimeout: 0, bodyTimeout: 0 }) } catch { agent = null }
  }
  return agent ? { dispatcher: agent } : {}
}
const HEAD = { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }
// Keeps a streamed answer open. Comment lines are part of the format and every reader skips them.
function alive(res, { first = 45000, every = 25000 } = {}) {
  const head = res.writeHead.bind(res), write = res.write.bind(res), end = res.end.bind(res)
  let early = false, real = false, whole = true, last = Date.now()
  const note = (chunk) => {
    if (chunk === undefined || chunk === null || typeof chunk === 'function') return
    real = true
    last = Date.now()
    const tail = typeof chunk === 'string' ? chunk.slice(-2) : Buffer.from(chunk).subarray(-2).toString('latin1')
    whole = tail === '\n\n' || (tail === '\r\n' && String(chunk).endsWith('\r\n\r\n'))
  }
  res.writeHead = (status, ...more) => (early ? res : head(status, ...more))
  res.write = (chunk, ...more) => { note(chunk); return write(chunk, ...more) }
  res.end = (chunk, ...more) => { stop(); note(chunk); return end(chunk, ...more) }
  const beat = setInterval(() => {
    if (res.destroyed || res.writableEnded) return stop()
    if (Date.now() - last < (real || early ? every : first) || !whole) return
    if (!res.headersSent) { early = true; head(200, HEAD) }
    last = Date.now()
    write(': still working\n\n')
  }, Math.max(20, Math.min(first, every) / 5))
  beat.unref?.()
  const stop = () => clearInterval(beat)
  res.on('close', stop)
  // The headers are out, so an error goes into the stream, where the chat reads it as one.
  res.failLate = (error) => {
    if (!early || real) return false
    res.end('data: ' + JSON.stringify({ error }) + '\n\n')
    return true
  }
  return res
}
module.exports = { unlimited, alive }
