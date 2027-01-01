'use strict'
// Reads what the chat program saved of one chat.
const fs = require('node:fs'), path = require('node:path')
// What was said and done in a chat, one line of JSON for each event.
async function events(home, sid) {
  if (!/^session-[a-f0-9-]{18,66}$/i.test(sid)) return []
  const sessions = path.join(home, 'sessions')
  for (const group of await fs.promises.readdir(sessions, { withFileTypes: true })) {
    if (!group.isDirectory() || group.isSymbolicLink()) continue
    const dir = path.join(sessions, group.name, sid)
    const entries = await fs.promises.readdir(dir).catch(() => [])
    const name = entries
      .filter((n) => /^session\.v\d+\.jsonl\.zstd$/i.test(n))
      .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]))[0]
    if (!name) continue
    const f = path.join(dir, name)
    const stat = await fs.promises.lstat(f).catch(() => null)
    if (!stat?.isFile() || stat.size > 12 * 1024 ** 2) continue
    if ((await fs.promises.realpath(f)) !== f) continue
    const zlib = require('node:zlib')
    const text = await require('node:util').promisify(zlib.zstdDecompress)(await fs.promises.readFile(f), {
      maxOutputLength: 36 * 1024 ** 2,
    })
    return text.toString('utf8').trim().split('\n')
  }
  return []
}
// The stored copies of the files that the person attached in a chat, by name. The newest of one name counts.
async function attached(home, sid) {
  const files = new Map(), { address } = require('./attachment-context.cjs')
  for (const line of await events(home, sid)) {
    if (!line.includes('"attachmentId"')) continue
    const { type, data } = JSON.parse(line)
    if (type !== 'user/message' || !Array.isArray(data?.content)) continue
    for (const p of data.content) {
      const file = p.type === 'file' && address(home, p.attachment)
      if (file) files.set(p.attachment.name.toLowerCase(), file)
    }
  }
  return files
}
module.exports = { events, attached }
