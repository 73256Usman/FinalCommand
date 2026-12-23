'use strict'
// The page view tries once more if its browser never asked for the page, and only then.
const assert = require('node:assert/strict'), path = require('node:path')
const bridge = require('../app/pro-bridge.cjs'), http = require('node:http')
let calls = 0, asks
const get = (proxy, url) => new Promise((done) => http.get({ host: '127.0.0.1', port: new URL(proxy).port, path: url }, (r) => { r.resume(); r.on('end', () => done(r.statusCode)) }))
bridge.mcp = async (dir, kind, { proxy }, work) => {
  calls++
  return work({ call: async (name, a) => {
    if (name === 'browser_navigate' && asks[calls - 1]) await get(proxy, a.url)
    if (name === 'browser_snapshot') return { content: asks.fails ? '### Error broken' : '### Snapshot\n- button "Go"' }
    return { content: 'ok' }
  } })
}
const view = require('../app/pro-browser.cjs')
const go = (list, signal) => { calls = 0; asks = list; return view(path.join(__dirname, 'x'), '<p>hi</p>', { kind: 'playwright', signal }) }
;(async () => {
  assert.match(await go([true]), /button "Go"/); assert.equal(calls, 1)
  assert.match(await go([false, true]), /button "Go"/); assert.equal(calls, 2)
  await assert.rejects(go([false, false]), /could not load/); assert.equal(calls, 2)
  await assert.rejects(go(Object.assign([true, true], { fails: true })), /did not complete/); assert.equal(calls, 1)
  await assert.rejects(go([false, true], AbortSignal.abort()), /could not load/); assert.equal(calls, 1)
  console.log('Page view checks passed: 5')
})().catch((e) => { console.error(e); process.exitCode = 1 })
