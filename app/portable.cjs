const path = require('node:path'),
  fs = require('node:fs')
function prepare(home, cwd) {
  const file = path.join(home, 'storages', 'workspace.json')
  const { read, atomic } = require('./projects.cjs')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const origins = path.join(home, 'storages', 'portable-roots.json')
  const meta = read(origins),
    db = read(file),
    table = db.tables?.workspaces || {}
  const prev = table[db.global?.defaultWorkspaceId]?.path
  const now = path.resolve(cwd, '../..')
  const roots = [
    ...new Set([
      now,
      ...(meta.roots || []),
      ...(prev?.toLowerCase().endsWith('\\workspace\\projects\\general')
        ? [path.resolve(prev, '../..')]
        : []),
    ]),
  ].filter(
    (x) => typeof x === 'string' && path.isAbsolute(x) && path.basename(x).toLowerCase() === 'workspace',
  )
  if (JSON.stringify(roots) !== JSON.stringify(meta.roots)) atomic(origins, { roots })
  let changed = 0
  for (const item of Object.values(table)) {
    if (!item.path) continue
    const next = rebase(item.path, roots)
    if (next !== item.path) {
      item.path = next
      changed++
    }
  }
  if (changed) {
    fs.copyFileSync(file, file + '.previous')
    atomic(file, db)
  }
  return changed
}
function rebase(location, roots) {
  if (!location || !path.isAbsolute(location)) return location
  if (!roots) {
    try {
      roots = JSON.parse(process.env.FINALCOMMAND_ROOTS || '[]')
    } catch {
      return location
    }
  }
  for (const root of roots) {
    const rel = path.relative(root, location)
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) continue
    return path.join(roots[0], rel)
  }
  return location
}
// What the next start can reuse: the address of the chat page and the size of the last context.
function lastStart(home, change) {
  const file = path.join(home, 'storages', 'last-start.json')
  let known = {}
  try {
    known = JSON.parse(fs.readFileSync(file, 'utf8')) || {}
  } catch {}
  const valid = (n, min, max) => (Number.isInteger(n) && n >= min && n <= max ? n : 0)
  known = { port: valid(known.port, 1024, 65535), ctx: valid(known.ctx, 2048, 1048576) }
  if (change && Object.keys(change).some((k) => change[k] !== known[k]))
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(Object.assign(known, change)))
    } catch {} // Only a slower next start.
  return known
}
// The chat page keeps the same address, so the window can reuse what it already loaded and
// compiled. A busy address falls back to any free one.
async function steadyPort(home) {
  const free = (n) =>
    new Promise((resolve) => {
      const s = require('node:net').createServer()
      s.once('error', () => resolve(0))
      s.listen(n, '127.0.0.1', () => {
        const got = s.address().port
        s.close(() => resolve(got))
      })
    })
  const { REFUSED, free: any } = require('./ports.cjs'), { port } = lastStart(home)
  // A remembered number that no window may open would keep the app from starting for good.
  return port && !REFUSED.has(port) ? free(port) : lastStart(home, { port: await any() }).port
}
module.exports = { prepare, rebase, steadyPort, lastStart }
