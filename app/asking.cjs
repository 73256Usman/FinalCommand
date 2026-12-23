'use strict'
// A question belongs to the job that asks it. The job waits as long as it is open, and it goes away when the job ends.
const { AsyncLocalStorage } = require('node:async_hooks')
const jobs = new AsyncLocalStorage()
const LOOK = 400, // how often the job is checked
  BEAT = 20000, // how often the waiting program hears that it goes on
  SILENCE = 240000
// job: { current(), beat() }. Everything that is asked inside fn belongs to it.
const run = (job, fn) => jobs.run(job, fn)
async function hold(open, signal) {
  const job = jobs.getStore()
  if (!job) return open(signal)
  const over = new AbortController()
  let last = Date.now()
  const look = () => {
    if (!job.current()) return over.abort()
    if (Date.now() - last < (job.every || BEAT)) return
    last = Date.now()
    job.beat()
  }
  const timer = setInterval(look, LOOK)
  try {
    if (!job.current()) return false
    return await open(signal ? AbortSignal.any([signal, over.signal]) : over.signal)
  } finally {
    clearInterval(timer)
  }
}
// The other side: a call ends after a long silence, not after a long wait for a person.
async function call(url, options, signal, silence = SILENCE) {
  const quiet = new AbortController()
  let timer
  const heard = () => {
    clearTimeout(timer)
    timer = setTimeout(() => quiet.abort(new Error('The app did not answer in time.')), silence)
  }
  heard()
  try {
    const res = await fetch(url, { ...options, signal: signal ? AbortSignal.any([signal, quiet.signal]) : quiet.signal })
    const parts = []
    for await (const part of res.body || []) {
      heard()
      parts.push(part)
    }
    return { ok: res.ok, status: res.status, value: res.ok ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null }
  } finally {
    clearTimeout(timer)
  }
}
module.exports = { run, hold, call }
