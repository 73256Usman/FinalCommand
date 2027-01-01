const fs = require('node:fs'),
  p = fs.promises,
  path = require('node:path'),
  crypto = require('node:crypto')
const reserve = 256 * 1024 ** 2
function free(root) {
  const s = fs.statfsSync(root)
  return s.bavail * s.bsize
}
function checkSpace(root, needed = 0) {
  if (free(root) < reserve + needed)
    throw Object.assign(Error('The SSD needs more free space. Free at least 256 MiB in addition to the size of this operation.'), { code: 'ENOSPC' })
}
async function digest(file) {
  const hash = crypto.createHash('sha256')
  for await (const b of fs.createReadStream(file)) hash.update(b)
  return hash.digest('hex')
}
function folders(data) {
  return { data, home: path.join(data, 'harness'), backups: path.join(path.dirname(data), 'backups') }
}
async function realDir(dir, make = false) {
  if (make) await p.mkdir(dir, { recursive: true })
  const st = await p.lstat(dir)
  if (!st.isDirectory() || st.isSymbolicLink())
    throw Error('Use a local folder without shortcuts or junctions for backups.')
}
async function info(data) {
  const { backups } = folders(data)
  let last = null
  if (fs.existsSync(backups)) {
    await realDir(backups)
    last = (await p.readdir(backups))
      .filter((n) => /^chats-[0-9TZ-]+-[0-9a-f]{6}$/.test(n))
      .sort()
      .at(-1)
  }
  return { data, backups, last, free: free(data) }
}
// The memory as it lies there. The usual way opens it for writing, and a new version might change it on the way.
function copyMemory(memory, out) {
  const db = new (require('node:sqlite').DatabaseSync)(memory, { readOnly: true })
  try {
    db.prepare('VACUUM INTO ?').run(out)
  } finally {
    db.close()
  }
}
async function snapshot(data, { untouched = false } = {}) {
  const { home, backups } = folders(data)
  await realDir(data)
  await realDir(home)
  await realDir(backups, true)
  await realDir(path.join(home, 'storages'))
  const files = []
  async function add(file) {
    const st = await p.lstat(file)
    if (st.isSymbolicLink() || !st.isFile()) throw Error('Backups require regular local files.')
    files.push({ path: path.relative(data, file), size: st.size, mtimeMs: st.mtimeMs })
  }
  async function walk(dir, wanted) {
    await realDir(dir)
    for (const d of await p.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, d.name)
      if (d.isSymbolicLink()) throw Error('Remove links from session storage before exporting.')
      if (d.isDirectory()) await walk(file, wanted)
      else if (wanted.test(d.name)) await add(file)
    }
  }
  const db = path.join(home, 'storages', 'workspace.json')
  await add(db)
  const contents = JSON.parse(await p.readFile(db, 'utf8'))
  if (!contents.tables?.workspaces)
    throw Error('Project index is unreadable. Keep the current files and restore a known backup.')
  for (const f of [
    path.join(data, 'device.json'),
    path.join(data, 'model-names.json'),
    path.join(data, 'models-chosen.json'),
    path.join(home, 'storages', 'portable-roots.json'),
    path.join(home, 'storages', 'project-notes.json'),
    path.join(home, 'storages', 'project-settings.json'),
    path.join(home, 'storages', 'chat-areas.json'),
    path.join(home, 'storages', 'casebooks.json'),
    path.join(home, 'storages', 'references.sqlite'),
  ])
    if (fs.existsSync(f)) await add(f)
  const sessions = path.join(home, 'sessions')
  if (fs.existsSync(sessions)) await walk(sessions, /^session\.v\d+\.jsonl(?:\.zstd)?$/)
  // Pictures and files that were sent in chats. The folder "file-objects" holds the same files once more.
  for (const kind of ['objects', 'files']) {
    const sent = path.join(home, 'attachments', 'v1', kind)
    if (fs.existsSync(sent)) await walk(sent, /./)
  }
  const memory = path.join(data, 'memory.db'),
    known = fs.existsSync(memory)
  checkSpace(
    data,
    files.reduce((s, r) => s + r.size, 0) + (known ? ['', '-wal'].reduce((s, end) => s + (fs.statSync(memory + end, { throwIfNoEntry: false })?.size || 0), 0) : 0),
  )
  const now = new Date().toISOString(),
    name = 'chats-' + now.replace(/[.:]/g, '-') + '-' + crypto.randomBytes(3).toString('hex')
  const dest = path.join(backups, name),
    tmp = dest + '.partial'
  await p.mkdir(tmp)
  const settle = async (out) => {
    const fd = await p.open(out, 'r+')
    try {
      await fd.sync()
    } finally {
      await fd.close()
    }
  }
  try {
    for (const f of files) {
      const src = path.join(data, f.path),
        out = path.join(tmp, f.path)
      await p.mkdir(path.dirname(out), { recursive: true })
      await p.copyFile(src, out, fs.constants.COPYFILE_EXCL)
      // Files that were sent in chats are write protected, and so is their copy.
      await p.chmod(out, 0o600)
      await settle(out)
      const sha = await digest(out)
      if (sha !== (await digest(src))) throw Error('Verification failed. Keep the SSD connected and retry.')
      f.sha256 = sha
    }
    for (const f of files) {
      // This one changes whenever the person clicks another chat.
      if (path.basename(f.path) === 'chat-areas.json') continue
      const st = await p.lstat(path.join(data, f.path))
      if (st.size !== f.size || st.mtimeMs !== f.mtimeMs || !st.isFile())
        throw Error('Chat data changed during backup. Wait for tasks to finish and retry.')
    }
    if (known) {
      // The newest facts lie in a second file beside the memory, so SQLite writes one whole copy itself.
      const out = path.join(tmp, 'memory.db')
      const usual = () => require('./memory-db.cjs').openDb(memory).prepare('VACUUM INTO ?').run(out)
      if (!untouched) usual()
      else
        try {
          copyMemory(memory, out)
        } catch {
          // A damaged one cannot be copied as it is. The usual way saves what can still be read.
          fs.rmSync(out, { force: true })
          usual()
        }
      await settle(out)
      files.push({ path: 'memory.db', size: (await p.stat(out)).size, sha256: await digest(out) })
    }
    await p.writeFile(
      path.join(tmp, 'manifest.json'),
      JSON.stringify({ version: 1, created: now, files }, null, 2),
      { flush: true },
    )
    // On removable storage a scanner can briefly keep a new directory open.
    for (let attempt = 0; ; attempt++) {
      try {
        await p.rename(tmp, dest)
        break
      } catch (e) {
        if (attempt >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
        await new Promise((resolve) => setTimeout(resolve, 55 * 2 ** attempt))
      }
    }
    return { name, count: files.length }
  } catch (e) {
    if (path.dirname(tmp) === path.resolve(backups) && path.basename(tmp) === name + '.partial')
      await p.rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}
module.exports = { checkSpace, snapshot, info, realDir }

// Verify the most recent complete backup in place. The manifest is untrusted.
// This detects damaged or missing data and cannot authenticate a replacement manifest.
async function verifyLast(data) {
  const { backups, last } = await info(data)
  if (!last) throw Error('Create a backup first.')
  const base = path.join(backups, last)
  await realDir(base)
  async function regular(file) {
    const stat = await p.lstat(file)
    if (!stat.isFile() || stat.nlink !== 1 || stat.isSymbolicLink())
      throw Error('A backup entry is linked or invalid.')
    return stat
  }
  const index = path.join(base, 'manifest.json')
  if ((await regular(index)).size > 32 * 1024 ** 2) throw Error('Backup manifest exceeds the review limit.')
  let db
  try {
    db = JSON.parse(await p.readFile(index, 'utf8'))
  } catch {
    throw Error('Unreadable backup manifest. Keep the original files.')
  }
  if (db?.version !== 1 || !Array.isArray(db.files) || !db.files.length || db.files.length > 100000)
    throw Error('Invalid backup manifest.')
  const expected = new Map()
  for (const item of db.files) {
    const key = item?.path?.replace?.(/\\/g, '/')
    if (
      typeof key !== 'string' ||
      key.length > 850 ||
      key.split('/').some((s) => !s || /[. ]$|[:?*"<>|\x00-\x1f]/.test(s)) ||
      !/^(?:(?:device|model-names|models-chosen)\.json|memory\.db|harness\/storages\/(?:(?:workspace|project-notes|project-settings|chat-areas|casebooks|portable-roots)\.json|references\.sqlite)|harness\/attachments\/v1\/(?:objects|files)\/[^/]+\/.+|harness\/sessions\/(?:[^/]+\/)*session\.v\d+\.jsonl(?:\.zstd)?)$/.test(
        key,
      ) ||
      expected.has(key.toLowerCase()) ||
      !Number.isSafeInteger(item.size) ||
      item.size < 0 ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    )
      throw Error('Invalid file record in the backup manifest.')
    expected.set(key.toLowerCase(), item)
  }
  if (!expected.has('harness/storages/workspace.json')) throw Error('Missing project index in backup.')
  // Traverse actual entries, never open paths supplied by manifest.json.
  async function walk(dir, level) {
    if (level > 30) throw Error('The backup has an unexpected folder structure.')
    for (const d of await p.readdir(dir, { withFileTypes: true })) {
      const f = path.join(dir, d.name)
      if (f === index) continue
      if (d.isSymbolicLink()) throw Error('Linked files are excluded from verification.')
      if (d.isDirectory()) {
        await realDir(f)
        await walk(f, level + 1)
        continue
      }
      const key = path.relative(base, f).replaceAll('\\', '/').toLowerCase()
      const item = expected.get(key)
      if (!item) throw Error('Unexpected file in backup. Keep the backup separate from other files.')
      const stat = await regular(f)
      if (stat.size !== item.size || (await digest(f)) !== item.sha256)
        throw Error('A backup file has changed. Keep the originals and create a new backup.')
      expected.delete(key)
    }
  }
  await walk(base, 0)
  if (expected.size) throw Error('This backup is incomplete. Keep the originals and create a new backup.')
  return { count: db.files.length, name: last }
}
module.exports.verifyLast = verifyLast
