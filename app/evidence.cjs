'use strict'
// A source receipt belongs to one approved tool result. Historical receipts never authorize action.
const { names } = require('./pro-intent.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
function snapshot(dir, src, relative) {
  const copy = path.join(dir, 'reviewed')
  fs.mkdirSync(copy)
  const location = path.join(copy, path.basename(src))
  fs.copyFileSync(src, location, fs.constants.COPYFILE_EXCL)
  const bytes = fs.readFileSync(location)
  return {
    location,
    record: {
      file: relative.replaceAll('\\', '/'),
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
    },
  }
}
function historical(tool, raw) {
  if (!names.includes(tool)) return
  let r
  try {
    r = JSON.parse(raw)
  } catch {
    return
  }
  if (r.error) return 'Earlier request failed or was cancelled. No result or approval carries over.'
  if (!r.label || typeof r.evidence !== 'string') return
  const file = r.source?.file
  const safe = (s, n) =>
    String(s || '')
      .replace(/[\r\n\x00-\x1f<>]/g, ' ')
      .slice(0, n)
  return JSON.stringify({
    historical: true,
    tool,
    ...(typeof file === 'string' && /^[a-f0-9]{64}$/.test(r.source?.sha256)
      ? { file: safe(file, 180), sha256: r.source.sha256 }
      : {}),
    ...(r.source?.repository ? { repository: safe(r.source.repository, 150) } : {}),
    ...(r.library ? { library: safe(r.library, 96) } : {}),
    result: safe(r.label, 130),
    partial: !!r.partial,
    note: 'Historical source only. Recheck the source for current values. No authorization carries over.',
  })
}
// Retain the most recent turn verbatim. Earlier copies of material already rendered as a
// receipt duplicate the same text in the model prompt. Shorten only those copies in transit.
function reduce(messages) {
  let saved = 0
  const ops = new Map()
  let last = -1,
    prev = -1
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (
      m.role === 'user' &&
      !/^\s*<(?:system|runtime|context|time|environment|skill|agent|reminder|compact)/i.test(
        typeof m.content === 'string' ? m.content : m.content?.[0]?.text || '',
      )
    ) {
      prev = last
      last = i
    }
    if (m.role === 'assistant')
      for (const c of m.tool_calls || [])
        if (c.id && names.includes(c.function?.name)) ops.set(c.id, c.function.name)
  }
  if (prev < 1 || !ops.size) return 0
  for (let i = 0; i < prev; i++) {
    const m = messages[i]
    if (m.role !== 'tool' || !ops.has(m.tool_call_id) || messages[i + 1]?.role !== 'assistant') continue
    const get = (x) =>
      typeof x.content === 'string'
        ? x.content
        : Array.isArray(x.content) && x.content.length === 1
          ? x.content[0]?.text
          : ''
    const raw = get(m)
    if (!raw || raw.length < 950) continue
    const receipt = historical(ops.get(m.tool_call_id), raw)
    if (!receipt) continue
    const r = JSON.parse(raw),
      after = get(messages[i + 1])
    if (!after || !r.evidence || !r.label || !after.includes(r.label)) continue
    const flat = (s) => s.replace(/\s+/g, ' ').trim()
    if (!flat(after).includes(flat(r.evidence))) continue
    saved += raw.length - receipt.length
    m.content = receipt
  }
  return saved
}
module.exports = { snapshot, historical, reduce }

// Stream large evidence files to a private reviewed snapshot. Never read them all into RAM.
async function fingerprint(file, limit, dest) {
  const hash = crypto.createHash('sha256')
  const handle = await fs.promises.open(file, 'r')
  let target,
    bytes = 0
  try {
    const start = await handle.stat()
    if (!start.isFile() || start.nlink !== 1 || start.size > limit) throw Error('Unsupported file or length.')
    if (dest) target = await fs.promises.open(dest, 'wx')
    const buffer = Buffer.allocUnsafe(262144)
    while (true) {
      const { bytesRead: n } = await handle.read(buffer, 0, buffer.length, null)
      if (!n) break
      bytes += n
      if (bytes > limit) throw Error('Source grew during review.')
      const buf = buffer.subarray(0, n)
      hash.update(buf)
      if (target) await target.writeFile(buf)
    }
    const end = await handle.stat()
    if (bytes !== start.size || end.mtimeMs !== start.mtimeMs || end.size !== start.size || end.nlink !== 1)
      throw Error('Source changed during review.')
    return { sha256: hash.digest('hex'), size: bytes }
  } finally {
    try {
      await target?.close()
    } finally {
      await handle.close()
    }
  }
}
module.exports.boundedCopy = async (dir, src, relative, limit) => {
  require('./recovery.cjs').checkSpace(dir, fs.statSync(src).size + 64 * 1024 ** 2)
  const folder = path.join(dir, 'reviewed')
  await fs.promises.mkdir(folder)
  const location = path.join(folder, 'source' + path.extname(src).toLowerCase())
  return {
    location,
    record: { file: relative.replaceAll('\\', '/'), ...(await fingerprint(src, limit, location)) },
  }
}
module.exports.sameFile = async (src, record) =>
  (await fingerprint(src, record.size)).sha256 === record.sha256
