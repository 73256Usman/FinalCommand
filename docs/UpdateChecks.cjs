'use strict'
// Finding a newer version and starting the setup for it. The change itself is checked in InstallerChecks.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { EventEmitter } = require('events')
const { Updates, newer } = require('../app/updates.cjs')
let count = 0
const pass = () => count++
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-update-'))
const copy = (name, { version = '1.0', made = true, git = false } = {}) => {
  const root = path.join(base, name)
  for (const d of ['app', 'setup', git ? '.git' : '']) fs.mkdirSync(path.join(root, d), { recursive: true })
  fs.writeFileSync(path.join(root, 'app/version.json'), JSON.stringify({ version }))
  if (made) fs.writeFileSync(path.join(root, 'setup/installed.json'), '{}')
  return root
}
const answer = (x, ok = true) => async () => ({ ok, text: async () => (typeof x === 'string' ? x : JSON.stringify(x)) })
;(async () => {
  for (const [a, b, want] of [['1.2', '1.0', 1], ['1.10', '1.9', 1], ['1.2.0', '1.2', 0], ['1.2', '1.2.1', 0], ['0.9.0', '1.0', 0], ['2', '1.99.99', 1], ['1.2-evil', '1.0', 0], ['', '1.0', 0], [undefined, '1.0', 0], [['9'], '1.0', 0]]) assert.equal(newer(a, b), !!want, a + ' ' + b)
  pass()
  let asked = 0
  const seen = []
  const u = new Updates({ root: copy('one'), get: async (url) => (asked++, seen.push(url), answer({ version: '1.2', notes: ['Faster\u202e start', '', 7, 'x'.repeat(900), ...Array(9).fill('more')] })()) })
  const s = await u.look()
  assert.equal(s.next.version, '1.2'); assert.equal(s.next.notes[0], 'Faster start'); assert.ok(s.next.notes.length === 6 && s.next.notes.every((n) => n.length <= 160)); assert.match(seen[0], /^https:\/\/raw\.githubusercontent\.com\/[\w/]+\/release\/app\/version\.json$/); pass()
  // Nobody is bothered when there is nothing to say.
  for (const get of [answer('', false), answer('<html>'), answer({ version: '1.0' }), answer({ version: '0.8' }), answer({}), answer('null'), async () => { throw Error('offline') }]) assert.equal((await new Updates({ root: copy('two'), get }).look()).next, null)
  pass()
  // A known update stays known when the network is gone later.
  u.get = async () => { throw Error('offline') }
  const later = await u.look(true); assert.equal(later.next.version, '1.2'); assert.equal(later.reached, false); pass()
  // A copy that someone develops in, or that the setup did not make, never asks and never installs.
  asked = 0
  for (const root of [copy('git', { git: true }), copy('own', { made: false })]) { const x = new Updates({ root, get: async () => { asked++ } }); assert.equal((await x.look(true)).able, false); x.next = { version: '9', notes: [] }; assert.throws(() => x.install(() => {})) }
  const off = new Updates({ root: copy('off'), on: () => false, get: async () => { asked++; return answer({ version: '3' })() } }); await off.look(); assert.equal(asked, 0); assert.equal((await off.look(true)).next.version, '3'); assert.equal(asked, 1); pass()
  assert.equal(new Updates({ root: copy('m'), mirror: 'http://evil.example:80' }).mirror, ''); assert.equal(new Updates({ root: copy('m'), mirror: 'http://127.0.0.1:7391' }).mirror, 'http://127.0.0.1:7391'); pass()
  // The setup gets this folder, works on its own and is started once.
  const calls = [], child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), unref() {} })
  let closes = 0, told = 0
  const v = new Updates({ root: copy('ü place'), get: answer({ version: '2.0', notes: [] }), tell: () => told++, start: (...x) => (calls.push(x), child) })
  assert.throws(() => v.install(() => {}), /no newer version/); await v.look(); v.install(() => closes++); v.install(() => closes++)
  assert.equal(calls.length, 1); assert.match(calls[0][1].at(-1), /FC_FOLDER \+ '\\setup\\install\.ps1/); child.stdout.emit('data', Buffer.from(process.pid + '\r\n')); assert.equal(calls[0][2].env.FC_FOLDER, v.root); assert.equal(calls[0][2].env.FC_UPDATE, '1'); assert.equal(fs.readFileSync(path.join(v.root, '.setup/beside'), 'utf8'), String(process.pid)); assert.equal(v.state().running, true); pass()
  // The app closes only when the setup asks for it, and a leftover note does not count.
  assert.equal(v.waits(), false); fs.writeFileSync(path.join(v.root, '.setup/ready'), '999999'); assert.equal(v.waits(), false); fs.writeFileSync(path.join(v.root, '.setup/ready'), ''); assert.equal(v.waits(), false)
  await new Promise((r) => setTimeout(r, 1200)); assert.equal(closes, 0)
  fs.writeFileSync(path.join(v.root, '.setup/ready'), String(process.pid)); await new Promise((r) => setTimeout(r, 1300)); assert.ok(closes >= 1); pass()
  child.emit('exit', 0); assert.equal(v.state().running, false); assert.ok(told >= 3); pass()
  console.log(`Updates: ${count} checks passed`)
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(base, { recursive: true, force: true }))
