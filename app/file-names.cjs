'use strict'
// Finds the files that an answer names, so that a click can open them beside the chat.
const fs = require('node:fs'),
  path = require('node:path')
const skipped = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist-info', 'site-packages'])
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}
// Another computer's address is never touched: only looking at it would already send it a sign-in.
const elsewhere = (p) => /^[\\/]{2}/.test(p)

/** Full path of each name that is a real file now. A bare name is looked for inside the folder; the newest one wins. */
function find(folder, names, { most = 6000, deep = 7, ms = 250 } = {}) {
  const found = {},
    wanted = new Map()
  if (!Array.isArray(names) || typeof folder !== 'string' || elsewhere(folder)) return found
  for (const name of new Set(names.slice(0, 200))) {
    if (typeof name !== 'string' || !name || name.length > 400 || elsewhere(name) || /[\0<>|?*"]/.test(name)) continue
    const at = name.replace(/^~(?=[\\/])/, () => require('node:os').homedir())
    const whole = path.isAbsolute(at) ? path.normalize(at) : folder && path.isAbsolute(folder) ? path.resolve(folder, name) : ''
    if (!whole || elsewhere(whole)) continue
    if (isFile(whole)) found[name] = whole
    else if (!path.isAbsolute(name)) {
      const tail = path.normalize(name).toLowerCase()
      const base = path.basename(tail)
      wanted.set(base, [...(wanted.get(base) || []), { name, tail }])
    }
  }
  if (!wanted.size || !path.isAbsolute(folder)) return found
  const best = new Map(),
    end = Date.now() + ms
  let seen = 0,
    level = [folder]
  for (let depth = 0; depth < deep && level.length; depth++) {
    const next = []
    for (const dir of level) {
      if (seen > most || Date.now() > end) return Object.assign(found, Object.fromEntries([...best].map(([n, b]) => [n, b.file])))
      let entries = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {}
      for (const e of entries) {
        seen++
        if (e.isDirectory()) {
          if (!skipped.has(e.name)) next.push(path.join(dir, e.name))
          continue
        }
        for (const { name, tail } of (e.isFile() && wanted.get(e.name.toLowerCase())) || []) {
          const file = path.join(dir, e.name)
          if (!file.toLowerCase().endsWith(path.sep + tail)) continue
          let when = 0
          try {
            when = fs.statSync(file).mtimeMs
          } catch {}
          if (!best.has(name) || best.get(name).when < when) best.set(name, { file, when })
        }
      }
    }
    level = next
  }
  return Object.assign(found, Object.fromEntries([...best].map(([n, b]) => [n, b.file])))
}

/** The same, and a name that means a file attached in this chat leads to its stored copy. Of a copy in the folder and an upload the newer one wins. */
async function named(folder, names, home, sid) {
  const found = find(folder, names), bare = (Array.isArray(names) ? names : []).filter((n) => typeof n === 'string' && !/[\\/]/.test(n))
  if (!bare.length || typeof sid !== 'string') return found
  const files = await require('./chat-log.cjs').attached(home, sid).catch(() => new Map())
  for (const name of bare) {
    const file = files.get(name.toLowerCase())
    if (file && isFile(file) && !(found[name] && fs.statSync(found[name]).mtimeMs >= fs.statSync(file).mtimeMs)) found[name] = file
  }
  return found
}

/** Files whose name or folder holds every word, the best and newest first. */
function like(folder, words, { most = 12000, deep = 8, ms = 220, count = 8 } = {}) {
  const parts = String(words || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)
  if (!parts.length || typeof folder !== 'string' || !path.isAbsolute(folder) || elsewhere(folder)) return []
  const hits = [],
    end = Date.now() + ms
  let seen = 0,
    level = [folder]
  for (let depth = 0; depth < deep && level.length; depth++) {
    const next = []
    for (const dir of level) {
      if (seen > most || Date.now() > end) break
      let entries = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {}
      for (const e of entries) {
        seen++
        const whole = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (!skipped.has(e.name)) next.push(whole)
          continue
        }
        const name = e.name.toLowerCase(),
          place = path.relative(folder, whole).toLowerCase()
        if (!e.isFile() || !parts.every((p) => place.includes(p))) continue
        hits.push({ path: whole, name: e.name, place: path.relative(folder, dir), rank: (name.startsWith(parts[0]) ? 0 : parts.every((p) => name.includes(p)) ? 1 : 2) + depth / 10 })
      }
    }
    level = next
  }
  return hits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length).slice(0, count).map(({ rank, ...hit }) => hit)
}
module.exports = { find, named, like }
