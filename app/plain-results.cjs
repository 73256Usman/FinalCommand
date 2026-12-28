'use strict'
const path = require('node:path')
// Results of scripts and tools arrive as JSON: "\r\n" for a line end, two backslashes for one. A model that reads
// this copies it into its patterns and then looks for characters that no text holds. So it gets the text itself.
// Only the copy that goes to the model is changed. Every check of the app still works with the original.
const HEAD = { stdout: 'Output', stderr: 'Messages', fileChanges: 'Files', text: 'Text', content: 'Content' }
const lines = (s) => s.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '')
const title = (key) => HEAD[key] || key

// Where the object at the start of the text ends, or -1 when it was cut on the way.
function end(value) {
  let depth = 0, inside = false
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (inside) {
      if (c === '\\') i++
      else if (c === '"') inside = false
      else if (c === '\n') return -1
    } else if (c === '"') inside = true
    else if (c === '{' || c === '[') depth++
    else if ((c === '}' || c === ']') && !--depth) return i + 1
  }
  return -1
}
const many = (x) => typeof x === 'string' ? /[\n\\"]/.test(x) : !!x && typeof x === 'object' && Object.values(x).some(many)
function show(key, value, deep = 0) {
  const name = title(key)
  if (typeof value === 'string') {
    const said = lines(value)
    return /\n/.test(said) ? `${name}:\n${said}` : `${name}: ${said}`
  }
  if (!many(value) || deep > 2) return `${name}: ${JSON.stringify(value)}`
  if (Array.isArray(value) && value.every((x) => typeof x === 'string')) return `${name}:\n${value.map((x) => '- ' + lines(x)).join('\n')}`
  return `${name}:\n` + Object.entries(value).map(([k, x]) => show(Array.isArray(value) ? `${x && typeof x === 'object' ? 'result row ' : ''}${Number(k) + 1}` : k, x, deep + 1)).join('\n')
}
function whole(o) {
  const out = []
  const script = 'exitCode' in o && ('stdout' in o || 'stderr' in o)
  if (script) {
    out.push(o.timedOut ? 'It ran out of time and was stopped.' : o.exitCode ? `It failed (exit code ${o.exitCode}).` : 'It ran to the end (exit code 0).')
    if (o.stdout && lines(String(o.stdout))) out.push(show('stdout', String(o.stdout)))
    else if (!o.exitCode && !o.timedOut) out.push('It printed nothing.')
    if (o.stderr && lines(String(o.stderr))) out.push(show('stderr', String(o.stderr)))
  }
  for (const [k, v] of Object.entries(o)) {
    if (script && /^(?:exitCode|stdout|stderr|timedOut|durationMs)$/.test(k)) continue
    if (v !== '' && v !== undefined) out.push(show(k, v))
  }
  return out.join('\n')
}
// A result that had to be shortened is no longer valid JSON. Its text is still the same.
const LEFT = /(\n\[\d+ characters are left out here to save space\.(?: These lines [^\n]*:\n[\s\S]*?\n| )(?:The complete output is in [^\n]*?\.\]|\]))/
const SIGN = { n: '\n', r: '', t: '\t', '"': '"', '\\': '\\', '/': '/', b: '', f: '' }
const open = (s) => s.replace(/\\(?:u([0-9a-f]{4})|([nrt"\\/bf]))/gi, (_, u, c) => u ? String.fromCharCode(parseInt(u, 16)) : SIGN[c] ?? c)
function broken(value) {
  const last = [...value.matchAll(/"(?:timedOut|durationMs)":[^{}\n]*\}/g)].at(-1)
  const stop = last ? last.index + last[0].length : value.length
  return value.slice(0, stop).split(LEFT).map((part, i) => i % 2 ? part : open(part
    .replace(/^\{"exitCode":(-?\d+),/, (_, n) => (n === '0' ? 'It ran to the end (exit code 0).' : `It failed (exit code ${n}).`) + '\n')
    .replace(/",?"stderr":""/g, '\n').replace(/(?:^|",?)"?stdout":"/g, 'Output:\n').replace(/",?"stderr":"/g, '\nMessages:\n')
    .replace(/"?,?"timedOut":[^{}\n]*\}$/, '').replace(/"?,?"fileChanges":\["/g, '\nFiles:\n- ').replace(/"\]?$/, ''))).join('') + value.slice(stop)
}
// When a chat gets full, the chat program cuts the middle out of a long file before the model has seen it, and does not say how much
// is missing. The model then summarized the beginning and the end as if that were all.
const CUT = '\n\n[... tool result middle pruned ...]\n\n'
function missing(value) {
  const at = value.startsWith('<path>') ? value.indexOf(CUT) : -1, a = value.slice(0, at), b = value.slice(at + CUT.length), seen = [...a.matchAll(/^(\d+): /gm)]
  const from = +seen.at(-1)?.[1], to = /\n(\d+): /.exec(b)?.[1] - 1 || +/(?:total |Showing lines \d+-)(\d+)/.exec(b)?.[1]
  return at > 0 && to >= from ? { a, b, seen, from, to } : null
}
function gap(value) {
  const { a, b, seen, from, to } = missing(value) || {}
  if (!to) return value
  // Not more lines at a time than stay whole. From 8,192 letters on, a result is cut again.
  const some = Math.min(to - from + 1, Math.floor((seen.length * 5000) / a.length) || 1)
  return `${a}\n\n[Lines ${from} to ${to} are left out here to save space. Before you say anything about the whole file, read them: the same file with offset ${from} and limit ${some}, then the lines after that. If you do not, tell the person which lines you have not seen.]\n\n${b}`
}
function plain(value) {
  if (value.startsWith('<path>')) return gap(value)
  if (!/^\{"\w+":/.test(value)) return value
  const at = end(value)
  if (at > 0) {
    let o
    try { o = JSON.parse(value.slice(0, at)) } catch { return value }
    return 'exitCode' in o || many(o) ? whole(o) + value.slice(at) : value
  }
  return /^\{"exitCode":/.test(value) ? broken(value) : value
}
const text = (m) => typeof m.content === 'string' ? m.content : m.content?.[0]?.type === 'text' ? m.content[0].text : ''
// In an error report long paths cost tokens and tell nothing.
const SCRIPT = /File "[^"\n]*[\\/]run-[0-9a-f-]{36}\.py"/gi
// A question that the request had answered already. As an error it is asked again and again, so it reads like any
// other answered question. The person sees the same in the chat: nobody was asked.
const SETTLED = /^(?:Error: )?The answer to this question is: "([\s\S]*?)"\. That stands in the request/
function answer(value, id, messages) {
  const said = SETTLED.exec(value)?.[1]
  if (!said) return ''
  let own = 'answer'
  try { const q = JSON.parse(messages.flatMap((m) => m.tool_calls || []).find((c) => c.id === id).function.arguments).questions; own = (typeof q === 'string' ? JSON.parse(q) : q)[0].id || own } catch {}
  return JSON.stringify({ answers: [{ id: own, selected: [said] }] })
}
const view = (messages, folder) => messages.map((m) => {
  if (m.role !== 'tool') return m
  const value = text(m), settled = answer(value, m.tool_call_id, messages)
  if (settled) return { ...m, content: settled }
  let shown = plain(value)
  if (shown !== value && shown.includes('File "')) {
    const root = folder ? path.resolve(folder).toLowerCase() + path.sep : ''
    shown = shown.replace(SCRIPT, 'File "your script"').replace(/File "([^"\n]+)"/g, (all, f) => root && path.normalize(f).toLowerCase().startsWith(root) ? `File "${path.normalize(f).slice(root.length)}"` : all)
  }
  return shown === value ? m : { ...m, content: typeof m.content === 'string' ? shown : [{ ...m.content[0], text: shown }, ...m.content.slice(1)] }
})
module.exports = { view, plain, missing, open }
