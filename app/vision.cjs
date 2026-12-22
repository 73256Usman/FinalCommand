const path = require('node:path'),
  fs = require('node:fs')
const projector = {
  name: 'mmproj-xtools-at_Qwensploit-V2-9B-CyberSecurity-Qwen3.5-f16.gguf',
  size: 918168160,
  sha256: 'd0df2dbaae1bb80c794fc0400fb830d7c0a95159e6883d95b2d169c0a67f3888',
}
const location = path.resolve(__dirname, '../models', projector.name)
function exists() {
  try {
    return fs.statSync(location).size === projector.size
  } catch {
    return false
  }
}
function inspect(messages) {
  let count = 0
  const prompt = messages.map((m) => {
    if (!Array.isArray(m.content)) return m
    return {
      ...m,
      content: m.content.map((part) => {
        if (part.type !== 'image_url') return part
        const url = part.image_url?.url
        if (
          typeof url !== 'string' ||
          !/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\r\n]+$/i.test(url)
        )
          throw Error('Only attached image files are supported. Use a local screenshot.')
        count++
        if (!exists()) throw Error('The local image component is missing. Verify model files in Settings.')
        return { type: 'text', text: '[Attached image]' }
      }),
    }
  })
  return { count, prompt }
}
const PICTURE = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i
// Why the pictures in this request cannot be looked at now, or an empty string.
function blind(messages, engine) {
  if (!messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url' && PICTURE.test(p.image_url?.url || '')))) return ''
  if (!exists()) return 'the part of the app that looks at pictures is not installed'
  if (!engine?.state?.vision && require('./engine.cjs').ram() < 2600) return 'the computer has too little free memory for it right now'
  return ''
}
const words = new Map()
async function readText(url, signal) {
  const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  const id = require('node:crypto').createHash('sha256').update(data).digest('hex').slice(0, 24)
  if (words.has(id)) return words.get(id)
  const folder = path.join(process.env.DSH_HOME || path.resolve(__dirname, '../data/harness'), 'temp')
  const file = path.join(folder, `seen-${id}.${PICTURE.exec(url)[1].replace('jpeg', 'jpg')}`)
  let said = ''
  try {
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(file, data)
    said = (await require('./document-search.cjs').parts(file, signal)).list.map((p) => p.text).join('\n').trim()
  } catch {
    signal?.throwIfAborted()
  } finally {
    fs.rmSync(file, { force: true })
  }
  if (words.size > 60) words.delete(words.keys().next().value)
  words.set(id, said)
  return said
}
// Replaces every picture by the text that stands in it, and says plainly that nobody looked at it.
async function inWords(messages, reason, signal) {
  for (const m of messages) {
    if (!Array.isArray(m.content)) continue
    const parts = []
    for (const p of m.content) {
      if (p.type !== 'image_url' || !PICTURE.test(p.image_url?.url || '')) { parts.push(p); continue }
      const said = await readText(p.image_url.url, signal)
      parts.push({ type: 'text', text: `[This picture could not be looked at: ${String(reason).replace(/\.\s*$/, '')}. ${said ? 'The text in it was read by text recognition:\n' + said.slice(0, 6000) + '\n' : 'Text recognition found no text in it. '}If more than its text matters, such as colours, people or a drawing, say that you could not see it.]` })
    }
    m.content = parts
  }
}
module.exports = { projector, location, exists, inspect, blind, inWords }
