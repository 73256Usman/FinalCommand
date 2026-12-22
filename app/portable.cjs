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
module.exports = { prepare, rebase }
