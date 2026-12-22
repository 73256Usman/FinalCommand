'use strict'
// A long result is stored in a file that is read by line numbers and searched line by line.
// Many tools, and most outside servers, answer with one endless line. Then neither works.
const LONG = 1500
const crowded = (text) => text.length > LONG && text.split('\n', 400).some((l) => l.length > LONG)

function readable(text) {
  if (typeof text !== 'string' || !crowded(text)) return text
  const start = text.trimStart()
  if (/^[[{]/.test(start)) {
    try {
      return layout(JSON.parse(start)).trim() + '\n'
    } catch {}
  }
  return text.split('\n').map(wrap).join('\n')
}
// Values keep their names. Text keeps its own line breaks. A row of a table stays on one line.
function layout(value, name = '', depth = 0) {
  const pad = '  '.repeat(Math.min(depth, 6)), head = name ? name + ':' : ''
  if (typeof value === 'string') {
    if (!value.includes('\n') && value.length <= LONG) return `${pad}${head}${head && value ? ' ' : ''}${value}\n`
    return `${pad}${head}\n${value.split('\n').map(wrap).join('\n')}\n\n`
  }
  if (value === null || typeof value !== 'object') return `${pad}${head}${head ? ' ' : ''}${value}\n`
  const flat = JSON.stringify(value)
  if (flat.length <= 300 && !flat.includes('\\n')) return `${pad}${head}${head ? ' ' : ''}${flat}\n`
  const rows = Array.isArray(value) ? value.map((v, i) => [`[${i + 1}]`, v]) : Object.entries(value)
  // A list of small rows needs no numbers in front.
  return (head ? `${pad}${head}\n` : '') + rows.map(([k, v]) => {
    const small = Array.isArray(value) && (JSON.stringify(v) ?? '')
    return small && small.length <= 600 && !small.includes('\\n') ? `${pad}  ${small}\n` : layout(v, k, depth + 1)
  }).join('')
}
function wrap(line) {
  if (line.length <= LONG) return line
  const out = []
  let rest = line
  while (rest.length > 400) {
    let cut = -1
    for (const m of ['. ', '; ', ', ', '},', '>', ' ', ';', ',']) {
      const at = rest.lastIndexOf(m, 400)
      if (at > 200) { cut = at + m.length; break }
    }
    if (cut < 0) cut = /[\uD800-\uDBFF]/.test(rest[399]) ? 399 : 400
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  return [...out, rest].join('\n')
}
module.exports = { readable, crowded }
