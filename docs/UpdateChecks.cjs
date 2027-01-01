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
  // Who installed from testing hears of every change that was pushed there, and the setup is told to stay on testing.
  const sha = (n) => String(n).repeat(40), commit = (n, message) => ({ sha: sha(n), commit: { message } }), from = (root, b) => (fs.writeFileSync(path.join(root, 'setup/build.json'), typeof b === 'string' ? b : JSON.stringify(b)), root)
  const pushed = [commit(4, 'Merge pull request #9 from a/b\n\nKeep the light\u202e behind the box'), commit(3, 'A single step'), commit(2, 'Release 0.9.14'), commit(1, 'Older')]
  const main = async (b, get, more) => { const x = new Updates({ root: from(copy('main'), b), get, ...more }); return [x, await x.look()] }
  let [t, m] = await main({ branch: 'testing', commit: sha(2) }, async (url) => (seen.push(url), answer(pushed)()))
  assert.match(seen.at(-1), /^https:\/\/api\.github\.com\/repos\/[\w/]+\/commits\?sha=testing&/); assert.deepEqual(m.next, { version: 'testing 4444444', notes: ['Keep the light behind the box'] }); assert.equal(m.version, '1.0 (testing 2222222)'); pass()
  t.spawn = (...x) => (calls.push(x), child); t.install(() => {}); assert.equal(calls.at(-1)[2].env.FC_BRANCH, 'testing'); child.emit('exit', 0); assert.equal(calls[0][2].env.FC_BRANCH, undefined); pass()
  assert.equal((await main({ branch: 'testing', commit: sha(4) }, answer(pushed)))[1].next, null, 'Already the newest')
  assert.deepEqual((await main({ branch: 'testing', commit: sha(3) }, answer([commit(5, 'Fix the sound\n\nLong text'), commit(3, 'x')])))[1].next.notes, ['Fix the sound'])
  assert.equal((await main({ branch: 'testing', commit: '' }, answer(pushed)))[1].next.version, 'testing 4444444', 'An unknown change counts as old'); pass()
  for (const get of [answer('', false), answer('{"message":"rate limit"}'), answer([]), answer([{ sha: 'x' }]), async () => { throw Error('offline') }]) { [, m] = await main({ branch: 'testing', commit: sha(2) }, get); assert.equal(m.next, null); assert.equal(m.reached, false) }
  // A copy from the time when the branch was called main goes on with testing.
  [t, m] = await main({ branch: 'main', commit: sha(2) }, async (url) => (seen.push(url), answer(pushed)())); assert.match(seen.at(-1), /commits\?sha=testing&/); assert.equal(m.next.version, 'testing 4444444'); t.spawn = (...x) => (calls.push(x), child); t.install(() => {}); assert.equal(calls.length, 3); assert.equal(calls.at(-1)[2].env.FC_BRANCH, 'testing'); child.emit('exit', 0); pass()
  // Everyone else stays on released versions, whatever the note holds.
  for (const b of [{ branch: 'release', commit: sha(2) }, { branch: 'evil', commit: '../x' }, '{']) { [, m] = await main(b, async (url) => (seen.push(url), answer({ version: '1.3' })())); assert.match(seen.at(-1), /\/release\/app\/version\.json$/); assert.equal(m.version, '1.0'); assert.equal(m.next.version, '1.3') } pass()

  // A pull in a folder of git is a new version too, wherever git keeps the number.
  { const root = copy('pulled', { git: true }), git = (n, x) => { fs.mkdirSync(path.dirname(path.join(root, '.git', n)), { recursive: true }); fs.writeFileSync(path.join(root, '.git', n), x) }, at = () => new Updates({ root }).commit
    assert.equal(at(), ''); git('HEAD', 'ref: refs/heads/main\n'); git('packed-refs', '# pack-refs\n' + sha(6) + ' refs/heads/main\n'); assert.equal(at(), sha(6)); git('refs/heads/main', sha(7) + '\n'); assert.equal(at(), sha(7)); git('HEAD', sha(8) + '\n'); assert.equal(at(), sha(8)); git('HEAD', 'ref: ../../x\n'); assert.equal(at(), ''); pass() }

  // The first start of another version copies the chats before anything opens them.
  const { keepChats, due } = require('../app/before-update.cjs'), { verifyLast, snapshot } = require('../app/recovery.cjs'), { DatabaseSync } = require('node:sqlite')
  const home = path.join(base, 'chats ü'), data = path.join(home, 'data'), put = (n, x) => { fs.mkdirSync(path.dirname(path.join(data, n)), { recursive: true }); fs.writeFileSync(path.join(data, n), x) }, saved = () => (fs.existsSync(path.join(home, 'backups')) ? fs.readdirSync(path.join(home, 'backups')).sort() : [])
  fs.mkdirSync(data, { recursive: true }); assert.equal(await keepChats(data, '1 a'), null); assert.ok(!due(data, '1 a') && !saved().length, 'Nothing to copy on a new installation'); pass()
  put('harness/storages/workspace.json', JSON.stringify({ tables: { workspaces: {} } })); put('harness/sessions/one/session.v1.jsonl', 'my chat'); put('device.json', '{"theme":"today"}')
  { const db = new DatabaseSync(path.join(data, 'memory.db')); db.exec("PRAGMA journal_mode=WAL; CREATE TABLE memories(value TEXT); INSERT INTO memories VALUES('likes short answers')")
    assert.equal(await keepChats(data, '1 a'), null); assert.equal(saved().length, 0, 'The same version again copies nothing')
    const name = await keepChats(data, '1 b'), at = path.join(home, 'backups', name); assert.equal((await verifyLast(data)).count, 4); assert.equal(fs.readFileSync(path.join(at, 'harness/sessions/one/session.v1.jsonl'), 'utf8'), 'my chat')
    const copied = new DatabaseSync(path.join(at, 'memory.db')); assert.equal(copied.prepare('SELECT value FROM memories').get().value, 'likes short answers'); assert.equal(copied.prepare('SELECT count(*) AS n FROM sqlite_master').get().n, 1, 'The memory is copied as the old version left it'); copied.close(); db.close(); pass() }
  // Three copies of its own are kept. The one that the person made stays.
  fs.rmSync(path.join(data, 'memory.db'), { force: true }); const own = (await snapshot(data)).name, first = saved().find((n) => n !== own)
  for (const v of ['c', 'd', 'e', 'f']) { await new Promise((r) => setTimeout(r, 5)); await keepChats(data, '1 ' + v) }
  assert.equal(saved().length, 4); assert.ok(saved().includes(own) && !saved().includes(first)); pass()
  // A backup that failed is tried again at the next start, and an old one is not given up for it.
  const had = saved(); await assert.rejects(keepChats(data, '2', { ...require('../app/recovery.cjs'), snapshot: async () => { throw Error('The drive is full.') } })); assert.ok(due(data, '2')); assert.deepEqual(saved(), had); assert.ok(await keepChats(data, '2')); pass()
  put('last-version.json', '{"version":"2","kept":["../../x","chats-1-abcdef",7]}'); fs.mkdirSync(path.join(base, 'x'), { recursive: true }); for (const v of ['3', '4', '5', '6']) await keepChats(data, v); assert.ok(fs.existsSync(path.join(base, 'x'))); pass()
  console.log(`Updates: ${count} checks passed`)
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(base, { recursive: true, force: true }))
