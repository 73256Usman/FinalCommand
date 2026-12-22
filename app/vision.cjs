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
module.exports = { projector, location, exists, inspect }
