'use strict'
// Keeps the drive from filling up. What the app can make or fetch again goes when nobody has needed it for a while, and sooner on a drive
// that gets full. Chats, memories, settings, projects, installed models and the backups that a person made are never touched here.
const fs = require('node:fs'), p = fs.promises, path = require('node:path')
const DAY = 864e5, GB = 1e9, FULL = 10 * GB, MOST = 2 * GB
const names = (dir) => p.readdir(dir).catch(() => [])
const free = async (at) => { const s = await p.statfs(at); return s.bavail * s.bsize }

// Deletes a file or a folder and returns how much room that made. A link goes itself, and never what it leads to. What another program
// holds stays, and everything beside it goes all the same. The short way, fs.rmSync, ends with an error in Electron at the first file that
// is protected against writing, as Git does with its own: 2,950 folders of ten days were still there.
async function gone(at) {
  const s = await p.lstat(at).catch(() => null)
  if (!s) return 0
  if (s.isDirectory()) {
    let room = 0
    for (const n of await names(at)) room += await gone(path.join(at, n))
    await p.rmdir(at).catch(() => {})
    return room
  }
  const off = () => p.unlink(at).then(() => (s.nlink > 1 || s.isSymbolicLink() ? 0 : s.size))
  return off().catch(() => (s.isSymbolicLink() ? 0 : p.chmod(at, 0o600).then(off))).catch(() => 0)
}
// The same at once, for the places that cannot wait. What stays is an error.
function remove(at) {
  const s = fs.lstatSync(at, { throwIfNoEntry: false })
  if (!s) return
  if (s.isDirectory()) {
    for (const n of fs.readdirSync(at)) remove(path.join(at, n))
    return fs.rmdirSync(at)
  }
  try { fs.unlinkSync(at) } catch (e) {
    if (s.isSymbolicLink()) throw e
    fs.chmodSync(at, 0o600)
    fs.unlinkSync(at)
  }
}
// Was anything in there written or put there after this moment? A copy keeps the date of its original, so the day it came counts too.
// With `read` a file that was only read counts as well, where Windows notes that.
async function since(at, then, read = false) {
  const s = await p.lstat(at).catch(() => null)
  if (!s) return false
  if (Math.max(s.mtimeMs, s.birthtimeMs, read && !s.isDirectory() ? s.atimeMs : 0) > then) return true
  if (!s.isDirectory()) return false
  for (const n of await names(at)) if (await since(path.join(at, n), then, read)) return true
  return false
}
// The room that something takes, without what is in `skip`. A file with several names counts once.
async function size(at, seen = new Set(), skip = []) {
  const s = skip.includes(at) ? null : await p.lstat(at).catch(() => null)
  if (!s || s.isSymbolicLink()) return 0
  if (s.isDirectory()) {
    let n = 0
    for (const x of await names(at)) n += await size(path.join(at, x), seen, skip)
    return n
  }
  if (s.nlink > 1) {
    const id = s.dev + ':' + s.ino
    if (seen.has(id)) return 0
    seen.add(id)
  }
  return s.size
}

// What an earlier run of the chat program left behind, because the app or the PC ended before it could clean up. The names are read at
// once, before the next one starts and makes its own, and they go beside it.
async function leftovers(dirs, now = Date.now()) {
  const old = dirs.flatMap((dir) => {
    try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^dsh-/.test(e.name)).map((e) => path.join(dir, e.name)) } catch { return [] }
  })
  let room = 0
  for (const at of old) if (now - ((await p.lstat(at).catch(() => null))?.mtimeMs ?? now) > 36e5) room += await gone(at)
  return room
}

// What a file of a chat names with 64 signs. Chats are saved as many small packed parts in a row, and some versions of Node unpack only the
// first of them at a time.
async function named(file, into) {
  const all = await p.readFile(file), zlib = require('node:zlib'), unpack = require('node:util').promisify(zlib.zstdDecompress)
  const look = (b) => { for (const [x] of b.toString('latin1').matchAll(/[0-9a-f]{64}/g)) into.add(x) }
  if (!file.endsWith('.zstd')) return look(all)
  for (let i = 0; i < all.length;) {
    const { buffer, engine } = await unpack(all.subarray(i), { info: true })
    if (!engine.bytesWritten) throw Error('This chat cannot be read: ' + file)
    look(buffer)
    i += engine.bytesWritten
  }
}
// Pictures and files that were sent in chats stayed for ever, also when their chat was deleted. Now they go once no chat names them and they
// have been here for `days`. When a single chat cannot be read, everything stays until the next time.
async function unsent(home, days, now = Date.now()) {
  const sent = path.join(home, 'attachments', 'v1'), old = new Map(), fresh = new Set()
  for (const kind of ['objects', 'file-objects', 'files']) for (const two of await names(path.join(sent, kind))) for (const sha of await names(path.join(sent, kind, two))) {
    const at = path.join(sent, kind, two, sha)
    if (!/^[0-9a-f]{64}$/.test(sha) || (await since(at, now - days * DAY))) fresh.add(sha)
    else old.set(sha, [...(old.get(sha) || []), at])
  }
  for (const sha of fresh) old.delete(sha)
  if (!old.size) return 0
  const kept = new Set()
  const read = async (dir, deep) => {
    for (const e of await p.readdir(dir, { withFileTypes: true }).catch((e) => { if (e.code === 'ENOENT') return []; throw e })) {
      const at = path.join(dir, e.name)
      if (e.isDirectory()) { if (deep) await read(at, true) } else if (deep || e.name.endsWith('.json')) await named(at, kept)
    }
  }
  try { await read(path.join(home, 'sessions'), true); await read(path.join(home, 'storages')) } catch (e) { require('./logger.cjs').logEvent('storage_unread', { why: String(e.message).slice(0, 200) }); return 0 }
  let room = 0
  for (const [sha, files] of old) if (!kept.has(sha)) for (const at of files) room += await gone(at)
  return room
}

// These lie in the temporary folder and have rules of their own, see tidyKept in local-tools.cjs, or belong to a chat.
const OWN = /^(?:undo|wish|protect|py|spill|requests|unfinished|read-any|node-compile-cache|voice-name\.txt.*|dsh-.*|\..*)$/
// Programs that commands start keep a second copy of what they downloaded in these.
const STORES = /^(?:npm-cache|pip|uv|pnpm-cache|node-gyp|go-build|deno|nuget|electron|electron-builder)$/i
// Browsers and models are used right out of these, and not every drive notes that. So they go only when the drive gets full.
const TOOLS = /^(?:ms-playwright|hf|huggingface|torch|whisper)$/i
const PAGES = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache']

// root: the folder of the app. loading: files of a download that goes on. voice: false while a part of the voice arrives. mine: the
// browser stores that are open right now.
async function tidy({ root, now = Date.now(), loading = [], voice = true, mine = [], left }) {
  const at = (...x) => path.join(root, ...x), home = at('data', 'harness'), what = {}
  left ??= await free(root)
  const tight = left < FULL, old = (days) => now - days * DAY
  const drop = async (name, file) => { const n = await gone(file); if (n) what[name] = (what[name] || 0) + n }
  const stale = async (name, dir, days, pick = () => true, read = false) => { for (const n of await names(dir)) if (pick(n) && !(await since(path.join(dir, n), old(days), read))) await drop(name, path.join(dir, n)) }
  // Programs that were stopped leave their temporary files behind.
  for (const dir of [path.join(home, 'temp'), at('data', 'temp')]) await stale('temporary', dir, tight ? 2 : 7, (n) => !OWN.test(n))
  await stale('temporary', path.join(home, 'temp', 'py'), 1)
  await stale('temporary', path.join(home, 'temp', 'read-any'), 30)
  // The list of known weaknesses that a scan brings takes over 4 GB. Grype does not even use one that is older than five days and fetches it anew.
  await stale('scanners', at('data', 'cache', 'tools'), tight ? 1 : 7, (n) => n !== 'config')
  // Downloads of programs, and pictures in the size in which the model got them.
  for (const dir of [path.join(home, 'local'), path.join(home, 'cache')]) {
    await stale('downloads', dir, tight ? 7 : 30, (n) => STORES.test(n))
    if (tight) await stale('downloads', dir, 30, (n) => TOOLS.test(n), true)
    for (const n of await names(dir)) if (STORES.test(n) && (await size(path.join(dir, n))) > (tight ? MOST / 4 : MOST) && !(await since(path.join(dir, n), now - 36e5))) await drop('downloads', path.join(dir, n))
  }
  const sent = await unsent(home, tight ? 2 : 30, now)
  if (sent) what['files of deleted chats'] = sent
  const seen = path.join(home, 'cache', 'attachments', 'request-images')
  for (const n of await names(seen)) await stale('pictures', path.join(seen, n), 30)
  // Pages that the browser kept under another name of this PC or this drive. The sign-ins there stay.
  const pages = at('data', 'cache', 'Partitions')
  for (const n of await names(pages)) if (!mine.includes(n)) await stale('pages', path.join(pages, n), 30, (x) => PAGES.includes(x))
  // A download that somebody gave up goes on from here for a week. After that nobody asks for it any more.
  for (const dir of [at('models'), ...(voice ? [at('models', 'voice')] : [])]) await stale('half downloads', dir, tight ? 2 : 7, (n) => n.endsWith('.part') && !loading.includes(n))
  // An update that never ended. While its notes for the way back are there, the next setup needs it.
  const setup = at('.setup')
  if (!fs.existsSync(path.join(setup, 'swap.json')) && !(await since(setup, old(3)))) await drop('half updates', setup)
  await stale('half backups', at('backups'), 1, (n) => /^chats-.+\.partial$/.test(n))
  const room = Object.values(what).reduce((n, x) => n + x, 0)
  if (room) require('./logger.cjs').logEvent('storage_tidied', { ...what, left: await free(root) })
  return { room, what, tight, left: left + room }
}

// What takes the room, for Settings. The program itself is left out: it has tens of thousands of files, and nobody can make it smaller.
async function use(root) {
  const at = (...x) => path.join(root, ...x), home = at('data', 'harness'), seen = new Set()
  const talk = at('models', 'voice'), spare = [at('data', 'cache'), at('data', 'temp'), ...['temp', 'cache', 'local'].map((n) => path.join(home, n)), at('.setup'), at('logs')]
  const sum = async (files, skip) => { let n = 0; for (const f of files) n += await size(f, seen, skip); return n }
  return { models: await sum([at('models')], [talk]), voice: await sum([talk]), chats: await sum([at('data')], spare), backups: await sum([at('backups')]), temporary: await sum(spare) }
}
module.exports = { tidy, leftovers, unsent, gone, remove, since, size, free, use, FULL }
