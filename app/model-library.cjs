'use strict'
// Identity is independent of the device, drive letter, file name, and visible label.
const path = require('node:path'),
  fs = require('node:fs'),
  crypto = require('node:crypto')
const { parts, PART, inspect, unfit } = require('./model-weights.cjs')
const profiles = new Map([
  [
    'a289c02933eed000fbb233abefb22345c89a6b9d4888f054b16997553c33de4c',
    { label: 'Vector', hint: 'Less memory', symbol: 'bolt', size: 5977979776 },
  ],
  [
    '33f60b03529e2f58238bb90b288b5ff74432d9e87bee17035bdc9cbc7c68faf2',
    { label: 'Sentinel', hint: 'Higher precision', symbol: 'shield', size: 7930641280 },
  ],
])
const profile = (m) => (m && profiles.get(m.sha256)?.size === m?.size ? profiles.get(m.sha256) : undefined)
const ggufCache = new Map()
function inspectGguf(file) {
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size < 64) return null
    const key = file + ':' + st.size + ':' + st.mtimeMs
    if (ggufCache.has(key)) return ggufCache.get(key)
    const maxBytes = Math.min(st.size, 24 * 1024 * 1024)
    const buf = Buffer.allocUnsafe(maxBytes)
    const fd = fs.openSync(file, 'r')
    let n = 0
    try {
      n = fs.readSync(fd, buf, 0, maxBytes, 0)
    } finally {
      fs.closeSync(fd)
    }
    if (n < 24 || buf.toString('ascii', 0, 4) !== 'GGUF') return null
    const ver = buf.readUInt32LE(4)
    if (ver !== 2 && ver !== 3) return null
    const nkv = Number(buf.readBigUInt64LE(16))
    let off = 24
    const sizes = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }
    const readStr = () => {
      if (off + 8 > n) return null
      const len = Number(buf.readBigUInt64LE(off))
      off += 8
      if (len < 0 || off + len > n) return null
      const s = buf.toString('utf8', off, off + len)
      off += len
      return s
    }
    const readScalar = (t) => {
      const sz = sizes[t]
      if (!sz || off + sz > n) return null
      let val = 0
      if (t === 0) val = buf.readUInt8(off)
      else if (t === 1) val = buf.readInt8(off)
      else if (t === 2) val = buf.readUInt16LE(off)
      else if (t === 3) val = buf.readInt16LE(off)
      else if (t === 4) val = buf.readUInt32LE(off)
      else if (t === 5) val = buf.readInt32LE(off)
      else if (t === 6) val = buf.readFloatLE(off)
      else if (t === 7) val = buf.readUInt8(off) !== 0
      else if (t === 10) val = Number(buf.readBigUInt64LE(off))
      else if (t === 11) val = Number(buf.readBigInt64LE(off))
      else if (t === 12) val = buf.readDoubleLE(off)
      off += sz
      return val
    }
    const skipVal = (t) => {
      if (t === 8) return readStr() !== null
      if (t === 9) {
        if (off + 12 > n) return false
        const et = buf.readUInt32LE(off)
        const cnt = Number(buf.readBigUInt64LE(off + 4))
        off += 12
        if (sizes[et]) {
          const jump = sizes[et] * cnt
          if (jump < 0 || off + jump > n) return false
          off += jump
          return true
        }
        for (let j = 0; j < cnt; j++) if (!skipVal(et)) return false
        return true
      }
      return readScalar(t) !== null
    }
    let arch = '', ctxTrain = 0, mtpLayers = 0, template = ''
    for (let i = 0; i < nkv && off + 12 <= n; i++) {
      const k = readStr()
      if (k === null || off + 4 > n) break
      const t = buf.readUInt32LE(off)
      off += 4
      if (k === 'general.architecture' && t === 8) arch = readStr() || ''
      else if (k === 'tokenizer.chat_template' && t === 8) template = readStr() || ''
      else if (/\.context_length$/.test(k) && t !== 8 && t !== 9) ctxTrain = Number(readScalar(t)) || 0
      else if (/\.nextn_predict_layers$/.test(k) && t !== 8 && t !== 9) mtpLayers = Number(readScalar(t)) || 0
      else if (!skipVal(t)) break
    }
    const result = {
      arch,
      ctxTrain,
      hasMtp: mtpLayers > 0,
      hasThink: /<\/?think>|enable_thinking|\[THINK\]|<\|channel\|>analysis/i.test(template),
      hasQwythosTemplate: /qwythos_identity|Empero AI/i.test(template),
      isQwen35: arch === 'qwen35' || (/<function=/.test(template) && /<think>/.test(template)),
    }
    ggufCache.set(key, result)
    return result
  } catch {
    return null
  }
}
function capabilities(m, rootDir = path.resolve(__dirname, '..')) {
  if (!m || !m.name) return null
  // A model that is only being considered has no file yet. What its header said comes along.
  const info = m.header || inspectGguf(path.join(rootDir, 'models', m.name))
  if (!info && !profile(m)) return null
  return {
    verified: !!profile(m),
    arch: info?.arch || (profile(m) ? 'qwen35' : ''),
    ctxTrain: info?.ctxTrain || (profile(m) ? 262144 : 0),
    hasMtp: !!info?.hasMtp,
    hasThink: info ? info.hasThink : !!profile(m),
    hasQwythosTemplate: !!info?.hasQwythosTemplate,
    isQwen35: info ? info.isQwen35 : !!profile(m),
  }
}
const equal = (x, y) => x.normalize('NFKC').toLowerCase() === y.normalize('NFKC').toLowerCase()
// A model in several files is known by its first one and lists them all.
function wholeSet(m) {
  if (!PART.test(m.name)) return m.parts === undefined
  const names = parts(m.name)
  return (
    /-00001-of-/.test(m.name) &&
    Array.isArray(m.parts) &&
    m.parts.length === names.length &&
    m.parts.every((p, i) => p?.name === names[i] && Number.isSafeInteger(p.size) && p.size > 0 && /^[a-f0-9]{64}$/.test(p.sha256)) &&
    m.parts.reduce((n, p) => n + p.size, 0) === m.size
  )
}
const filesOf = (m) => m.parts || [m]
function valid(m) {
  return (
    !!m &&
    typeof m.id === 'string' &&
    /^[a-z0-9_-]{1,64}$/i.test(m.id) &&
    !equal(m.id, 'auto') &&
    typeof m.name === 'string' &&
    /^[\p{L}\p{N}_][\p{L}\p{N}()_+ .-]{0,190}\.gguf$/iu.test(m.name) &&
    !/^mmproj/i.test(m.name) &&
    wholeSet(m) &&
    Number.isSafeInteger(m.size) &&
    m.size > 0 &&
    /^[a-f0-9]{64}$/.test(m.sha256)
  )
}
function read(file, def, aside) {
  try {
    const info = fs.lstatSync(file)
    if (!info.isFile() || info.size > 131072 || info.nlink !== 1) throw Error()
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (e) {
    if (e.code === 'ENOENT') return def
    // A list that is no list any more would block every model for good. One that is only locked stays.
    if (aside && e instanceof SyntaxError)
      try {
        fs.renameSync(file, file + '.damaged')
        return def
      } catch {}
    throw Error('Check ' + path.basename(file) + ' before saving changes.')
  }
}
function persist(file, value) {
  const stage = file + '.' + crypto.randomUUID() + '.tmp'
  try {
    fs.writeFileSync(stage, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', flush: true })
    fs.renameSync(stage, file)
  } finally {
    try {
      fs.unlinkSync(stage)
    } catch {}
  }
}
function clean(label) {
  if (typeof label !== 'string') throw Error('Enter a display name.')
  const s = label.normalize('NFKC').trim().replace(/ +/g, ' ')
  if (
    s &&
    (!/^[\p{L}\p{N}][\p{L}\p{N}_. +()-]{0,29}$/u.test(s) ||
      /^(?:auto|automatic|ready|error|chat|work|read|write|none|default|off|on|unloaded|loading)$/i.test(s))
  )
    throw Error('Use a distinct name of up to 30 characters. Start with a letter or number.')
  return s
}
// The end of a file name says how far the model is compressed, such as Q4_K_M. That is no part of its name.
const PACKED = /[-_. ]+(?:UD[-_ ])?((?:I?Q\d+|TQ\d+|BF16|F16|F32|FP16|MXFP4)(?:[_-](?:[A-Z]{1,3}|\d))*)$/i
const stem = (m) => m.name.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, '')
function fallback(m, all = [m]) {
  const known = profile(m)
  if (known) return known.label
  const plain = (x) => stem(x).replace(PACKED, '').replace(/[-_ ]+/g, ' ').trim(), mine = plain(m)
  // Two versions of one model are told apart by it.
  const level = all.some((x) => x !== m && equal(plain(x), mine)) ? (PACKED.exec(stem(m))?.[1] || '').toUpperCase().replace(/[-]/g, '_') : ''
  const file = (level ? mine.slice(0, 29 - level.length).trim() + ' ' + level : mine.slice(0, 30).trim())
  try {
    return clean(file) || 'Model ' + m.sha256.slice(0, 8)
  } catch {
    return 'Model ' + m.sha256.slice(0, 8)
  }
}
function names(models, stored = {}, strict = false) {
  const used = [],
    names = []
  for (const m of models) {
    const base = fallback(m, models)
    let label = base
    try {
      if (Object.hasOwn(stored, m.sha256)) label = clean(stored[m.sha256]) || base
    } catch (e) {
      if (strict) throw e
    }
    if (used.some((n) => equal(n, label))) {
      if (strict && stored[m.sha256]) throw Error('Each model needs a different name.')
      label = base.slice(0, 20) + ' ' + m.sha256.slice(0, 8)
      let i = 2
      while (used.some((n) => equal(n, label))) label = base.slice(0, 20) + ' ' + i++
    }
    used.push(label)
    names.push({
      id: m.id,
      label,
      base,
      size: m.size,
      short: m.sha256.slice(0, 12),
      hint: profile(m)?.hint || 'Local GGUF · Chat & Work',
      symbol: profile(m)?.symbol || 'shield',
      custom: !profile(m),
    })
  }
  return names
}
function library(root) {
  const dir = path.join(root, 'models'),
    manifest = path.join(dir, 'manifest.json'),
    alias = path.join(root, 'data', 'model-names.json')
  const models = []
  let stored = {},
    error = '',
    importing = false
  try {
    const list = read(manifest, [], true)
    if (!Array.isArray(list) || list.length > 64) throw Error('Invalid model list.')
    for (const m of list) {
      if (
        !valid(m) ||
        models.some((n) => equal(n.id, m.id) || equal(n.name, m.name) || n.sha256 === m.sha256)
      )
        throw Error('Check the model manifest for invalid or duplicate entries.')
      models.push(m)
    }
  } catch (e) {
    error = e.message
    models.length = 0
  }
  let aliasError = ''
  try {
    stored = read(alias, {})
    if (!stored || typeof stored !== 'object' || Array.isArray(stored))
      throw Error('Invalid model names file.')
  } catch (e) {
    stored = {}
    aliasError = e.message
  }
  const present = (m) => {
    try {
      return filesOf(m).every((p) => {
        const info = fs.lstatSync(path.join(dir, p.name))
        return info.isFile() && info.size === p.size && info.nlink === 1
      })
    } catch {
      return false
    }
  }
  let view = names(models, stored)
  const entries = () => view
  const label = (id) => view.find((n) => n.id === id)?.label || (id === 'auto' ? 'Auto' : 'Local model')
  const list = () => view.map((row, i) => ({ ...row, installed: present(models[i]) }))
  function setNames(values) {
    if (aliasError || error || importing) throw Error(aliasError || error || 'Wait for the import to finish.')
    if (!Array.isArray(values) || values.length !== models.length) throw Error('Reopen the model list first.')
    const next = { ...stored }
    for (let i = 0; i < models.length; i++) {
      const m = models[i],
        v = values[i]
      if (!v || v.id !== m.id) throw Error('The model list changed. Reopen it first.')
      const cleanValue = clean(v.label)
      if (cleanValue && cleanValue !== fallback(m, models)) next[m.sha256] = cleanValue
      else delete next[m.sha256]
    }
    const rows = names(models, next, true)
    if (rows.some((r, i) => clean(values[i].label) && r.label !== clean(values[i].label)))
      throw Error('Each model needs a different name.')
    persist(alias, next)
    stored = next
    view = rows
    return view
  }
  // Why no model can be added now, or an empty string. Asked before gigabytes are loaded.
  function blocked() {
    if (error || aliasError)
      return `The file ${error ? 'models\\manifest.json' : 'data\\model-names.json'} is damaged, so no model can be added. Close the app, rename this file and start the app again.${error ? ' Then add your models with "Choose a file on this PC". They are still in the models folder.' : ''}`
    try {
      if (!equal(fs.realpathSync.native(dir), dir)) return 'The models folder is only a link to another place, and no model can be added there. Put a normal folder in its place, or move the whole app to the other drive.'
    } catch {} // A new installation has no models folder yet.
    return ''
  }
  // A download was already hashed while it arrived, so its files are not read a second time.
  async function register(file, known) {
    if (importing || error || aliasError) throw Error(error || aliasError || 'Another import is running.')
    importing = true
    try {
      if (
        !file ||
        !path.isAbsolute(file) ||
        !equal(path.dirname(file), dir) ||
        !equal(fs.realpathSync.native(dir), dir) ||
        !equal(fs.realpathSync.native(file), file)
      )
        throw Error('Place the file directly in the models folder on this drive.')
      if (/^mmproj/i.test(path.basename(file)))
        throw Error('This file only reads pictures for another model. Choose the model itself.')
      // Any part may be chosen. The first one stands for the model.
      const paths = parts(file), name = path.basename(paths[0])
      const missing = paths.filter((p) => !fs.existsSync(p))
      if (missing.length)
        throw Error(
          `This model comes in ${paths.length} files. Put all of them in the models folder. Missing: ${missing.map((p) => path.basename(p)).slice(0, 3).join(', ')}.`,
        )
      const stats = paths.map((p) => fs.lstatSync(p)),
        size = stats.reduce((n, s) => n + s.size, 0)
      const pieces = (hash) => (paths.length > 1 ? { parts: paths.map((p, i) => ({ name: path.basename(p), size: stats[i].size, sha256: hash(i) })) } : {})
      if (
        stats.some((s) => !s.isFile() || s.nlink !== 1) ||
        size < 1024 * 1024 ||
        !valid({ id: 'check', name, size, sha256: '0'.repeat(64), ...pieces(() => '0'.repeat(64)) })
      )
        throw Error('Choose a complete GGUF model with a simple filename.')
      // An entry whose file was deleted or replaced by hand makes room for the new one.
      let rest = models.filter((m) => present(m) || !equal(m.name, name))
      if (rest.length >= 64 || rest.some((m) => equal(m.name, name)))
        throw Error('Already registered or the model list is full.')
      for (const p of paths) {
        const header = Buffer.alloc(24)
        const fd = fs.openSync(p, 'r')
        try {
          fs.readSync(fd, header)
        } finally {
          fs.closeSync(fd)
        }
        if (
          header.toString('ascii', 0, 4) !== 'GGUF' ||
          ![2, 3].includes(header.readUInt32LE(4)) ||
          (paths.length === 1 && header.readBigUInt64LE(8) < 1n) ||
          header.readBigUInt64LE(16) < 1n
        )
          throw Error('The file does not have a supported GGUF header.')
      }
      const found = inspect(paths[0])
      if (found && unfit(found.arch, root)) throw Error(unfit(found.arch, root))
      const hashes = []
      for (const [i, p] of paths.entries()) {
        if (known?.length === paths.length && /^[a-f0-9]{64}$/.test(known[i])) {
          hashes.push(known[i])
          continue
        }
        const h = crypto.createHash('sha256')
        for await (const chunk of fs.createReadStream(p, { highWaterMark: 1048576 })) h.update(chunk)
        hashes.push(h.digest('hex'))
      }
      const sha256 = hashes.length === 1 ? hashes[0] : crypto.createHash('sha256').update(hashes.join('\n')).digest('hex')
      rest = rest.filter((m) => present(m) || m.sha256 !== sha256)
      if (rest.some((m) => m.sha256 === sha256))
        throw Error('This model is already registered under another filename.')
      if (
        paths.some((p, i) => {
          const after = fs.lstatSync(p), stat = stats[i]
          return !after.isFile() || stat.size !== after.size || stat.ino !== after.ino || stat.mtimeMs !== after.mtimeMs
        }) ||
        JSON.stringify(read(manifest, [])) !== JSON.stringify(models)
      )
        throw Error('The file or model list changed. Try again.')
      const m = { id: 'local_' + sha256.slice(0, 24), name, size, sha256, ...pieces((i) => hashes[i]) }
      if (rest.some((n) => equal(n.id, m.id))) throw Error('This identifier is already in use.')
      persist(manifest, [...rest, m])
      models.splice(0, models.length, ...rest, m)
      view = names(models, stored)
      return label(m.id)
    } finally {
      importing = false
    }
  }
  const filesFor = (id) => {
    const m = models.find((x) => x.id === id)
    return m ? (m.parts ? m.parts.map((p) => p.name) : [m.name]).map((n) => path.join(dir, path.basename(n))) : []
  }
  // The list goes first. A file that is left over does no harm, an entry without its file would.
  function remove(id) {
    if (importing || error) throw Error(error || 'Another import is running.')
    const at = models.findIndex((m) => m.id === id)
    if (at < 0) throw Error('This model is not in the list.')
    const [m] = models.splice(at, 1)
    persist(manifest, models)
    view = names(models, stored)
    for (const name of m.parts ? m.parts.map((p) => p.name) : [m.name]) fs.rmSync(path.join(dir, path.basename(name)), { force: true })
  }
  const lost = () =>
    !models.length && fs.existsSync(manifest + '.damaged')
      ? 'The list of your models was damaged and starts new. The model files are still in the models folder. Add each one again from there, nothing is copied or downloaded.'
      : ''
  return { models, lost, present, entries, label, list, setNames, blocked, register, remove, filesFor, error, aliasError, dir }
}
const active = library(path.resolve(__dirname, '..'))
module.exports = { active, filesOf, profile, capabilities, inspectGguf, library, clean, valid, names }

// Compare a requested label as plain data. Never turn a model name into a regular expression.
function requested(text, rows = active.entries()) {
  if (typeof text !== 'string' || text.length > 140 || /[\r\n]/.test(text)) return
  const match = text
    .trim()
    .normalize('NFKC')
    .match(
      /^(?:(?:hey|ok|okay|can|could|would|you|u|please|pls|plz|now)[, ]+)*(?:switch(?: me)?(?: (?:the |my )?model)? to|change (?:the |my )?model to|set (?:the |my )?model to|use (?:the )?model|use)\s+(?:the )?(.+?)\s*(?: (?:model|please|pls|now))?[.!?]*$/i,
    )
  if (!match) return
  const values = [{ id: 'auto', label: 'Auto' }, ...rows.filter((r) => r.installed !== false)]
  return values.find((r) => equal(match[1].trim(), r.label))
}
module.exports.requested = requested
