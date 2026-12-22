'use strict'
// A root .harnessignore can only remove sources. Search scope is independent of
// access permissions. No shell, project code, or path supplied by a rule is opened.
const fs = require('node:fs'),
  path = require('node:path')
const invalid = () => new Error('Check .harnessignore. Use plain UTF-8 exclusion patterns.')
function text(root) {
  const name = path.join(root, '.harnessignore')
  try {
    const s = fs.lstatSync(name, { throwIfNoEntry: false })
    if (!s) return ''
    if (
      !s.isFile() ||
      s.nlink !== 1 ||
      s.size > 16384 ||
      fs.realpathSync.native(name).toLowerCase() !== name.toLowerCase()
    )
      throw invalid()
    return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(name))
  } catch {
    throw invalid()
  }
}
function matchPart(part, s) {
  if (!/[*?]/.test(part)) return part === s
  let j = 0,
    i = 0,
    star = -1,
    mark = 0
  while (i < s.length) {
    if (part[j] === '*') {
      star = j++
      mark = i
    } else if (part[j] === '?' || part[j] === s[i]) {
      j++
      i++
    } else if (star !== -1) {
      j = star + 1
      i = ++mark
    } else return false
  }
  while (part[j] === '*') j++
  return j === part.length
}
function accepts(parts, segments) {
  let active = new Set([0])
  for (const item of segments) {
    const next = new Set()
    for (const i of active) {
      if (parts[i] === '**') {
        active.add(i + 1)
        next.add(i)
      } else if (parts[i] && matchPart(parts[i], item)) next.add(i + 1)
    }
    if (!next.size) return false
    active = next
  }
  for (const k of active) if (parts[k] === '**') active.add(k + 1)
  return active.has(parts.length)
}
function read(root) {
  const initial = text(root)
  const rules = []
  for (const entry of initial.split(/\r?\n/)) {
    const row = entry.trim()
    if (!row || row.startsWith('#')) continue
    const rule = row.replaceAll('\\', '/').toLowerCase()
    const name = rule.replace(/^\/|\/$/g, ''),
      parts = name.split('/')
    if (
      rules.length >= 96 ||
      rule.length > 220 ||
      /^[!]|[\x00-\x1f<>"|:\[\]{}]/.test(rule) ||
      parts.some((s) => !s || s === '.' || s === '..' || (s.includes('**') && s !== '**'))
    )
      throw invalid()
    rules.push({ parts, dir: rule.endsWith('/'), base: !rule.startsWith('/') && parts.length === 1 })
  }
  return {
    excludes: (rel, directory) => {
      if (!rules.length) return false
      const segments = rel.toLowerCase().split('/')
      return rules.some(
        (r) =>
          (!r.dir || directory) &&
          (r.base ? matchPart(r.parts[0], segments.at(-1)) : accepts(r.parts, segments)),
      )
    },
    validate() {
      if (text(root) !== initial) throw Error('.harnessignore changed. Refresh the project index.')
    },
  }
}
module.exports = { read }
