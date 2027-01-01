// Extract body paragraphs only. Do not open links, macros, embedded objects or templates. Pictures are counted, the read tool reads them.
const zip = require('../runtime/harness/node_modules/yauzl')
const { SaxesParser } = require('../runtime/harness/node_modules/saxes')
function paragraphs(text) {
  let inside = false,
    para = '',
    deleted = 0,
    pictures = 0,
    parts = []
  const parser = new SaxesParser({ xmlns: true })
  parser.on('doctype', () => {
    throw Error('Unsupported XML declarations.')
  })
  parser.on('opentag', (tag) => {
    if (tag.local === 'del' || tag.local === 'moveFrom') deleted++
    if (deleted) return
    if (tag.local === 't') inside = true
    else if (tag.local === 'blip') pictures++
    else if (tag.local === 'tab' || tag.local === 'br') para += ' '
  })
  parser.on('text', (t) => {
    if (inside && !deleted) para += t
  })
  parser.on('closetag', (tag) => {
    if (tag.local === 'del' || tag.local === 'moveFrom') {
      deleted--
      return
    }
    if (tag.local === 't') inside = false
    if (tag.local === 'p' && !deleted) {
      if (para.trim()) parts.push(para.trim())
      para = ''
    }
  })
  parser.write(text).close()
  if (pictures) parts.push(`[${pictures} picture${pictures > 1 ? 's' : ''} in this file. What ${pictures > 1 ? 'they show' : 'it shows'} is not in this text, the read tool gives it.]`)
  return parts.join('\n')
}
function read(buf) {
  return new Promise((resolve, reject) => {
    zip.fromBuffer(buf, { lazyEntries: true, validateEntrySizes: true }, (error, file) => {
      if (error) return reject(error)
      let entries = 0
      const stop = (err) => {
        file.close()
        reject(err)
      }
      file.on('error', stop)
      file.on('end', () => reject(Error('Missing document text.')))
      file.on('entry', (entry) => {
        if (++entries > 2500) return stop(Error('Too many entries.'))
        if (entry.fileName !== 'word/document.xml') return file.readEntry()
        if (entry.isEncrypted() || entry.uncompressedSize > 12 * 1024 ** 2)
          return stop(Error('Large or protected Word file.'))
        file.openReadStream(entry, (e, stream) => {
          if (e) return stop(e)
          const data = []
          stream.on('data', (p) => data.push(p))
          stream.on('error', stop)
          stream.on('end', () => {
            try {
              resolve(paragraphs(Buffer.concat(data).toString('utf8')))
            } catch (e) {
              reject(e)
            }
            file.close()
          })
        })
      })
      file.readEntry()
    })
  })
}
module.exports = { read, paragraphs }
