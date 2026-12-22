'use strict'
// Say exactly what is wrong with a tool call, and accept the names other tools use for the same field.
const NAMES = [
  ['file_path', 'path', 'filepath', 'filename', 'file_name', 'file', 'target_file'],
  ['old_string', 'old_str', 'old_text', 'oldstring', 'old'],
  ['new_string', 'new_str', 'new_text', 'newstring', 'new', 'replacement'],
  ['content', 'contents', 'file_text', 'file_content', 'text'],
  ['command', 'cmd'],
  ['code', 'script', 'source_code'],
  ['pattern', 'regex', 'search_pattern'],
  ['query', 'q', 'search_query', 'question'],
  ['url', 'uri', 'link'],
  ['offset', 'start_line', 'line_start'],
  ['limit', 'num_lines', 'max_lines'],
]
const plain = (k) => k.replace(/[-\s]/g, '_').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
// Only moves a value to a field that is empty and in the schema, from a name that is not in it.
// Two candidates for one field are ambiguous, so nothing moves.
function rename(value, schema) {
  const known = schema?.properties
  if (!known) return value
  const strays = Object.keys(value).filter((k) => !Object.hasOwn(known, k))
  if (!strays.length) return value
  const out = { ...value }
  for (const field of Object.keys(known)) {
    if (Object.hasOwn(value, field)) continue
    const group = NAMES.find((g) => g.includes(field)) || [field]
    const from = strays.filter((k) => Object.hasOwn(out, k) && (plain(k) === field || group.includes(plain(k))))
    if (from.length !== 1) continue
    out[field] = out[from[0]]
    delete out[from[0]]
  }
  return out
}
const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)
function problems(value, schema, at = '', depth = 0) {
  if (!schema || depth > 6) return []
  const name = at ? `"${at}"` : 'the arguments'
  if (Array.isArray(schema.enum) && !schema.enum.includes(value))
    return [`${name} must be one of: ${schema.enum.slice(0, 30).join(', ')}`]
  if (schema.type) {
    const allowed = [schema.type].flat()
    const is = kind(value)
    if (!allowed.includes(is) && !(allowed.includes('integer') && Number.isSafeInteger(value)))
      return [`${name} must be ${allowed.join(' or ')}, not ${is}`]
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => problems(v, schema.items, `${at}[${i}]`, depth + 1)).slice(0, 5)
  if (!value || typeof value !== 'object') return []
  const out = []
  for (const k of schema.required || []) if (!Object.hasOwn(value, k)) out.push(`"${at ? at + '.' : ''}${k}" is missing`)
  for (const k of Object.keys(value)) {
    if (schema.properties && Object.hasOwn(schema.properties, k)) out.push(...problems(value[k], schema.properties[k], at ? at + '.' + k : k, depth + 1))
    else if (schema.additionalProperties === false) out.push(`"${at ? at + '.' : ''}${k}" is not a field of this tool`)
  }
  return out.slice(0, 5)
}
function fields(schema) {
  const required = new Set(schema?.required || [])
  const all = Object.entries(schema?.properties || {})
  if (!all.length) return 'This tool takes no arguments.'
  const show = ([k, s]) => `${k} (${[s.type || 'value'].flat().join(' or ')}${required.has(k) ? ', required' : ''})`
  return 'It accepts: ' + all.sort((a, b) => required.has(b[0]) - required.has(a[0])).slice(0, 16).map(show).join(', ') + '.'
}
// One or two plain sentences for the model. Never repeats the values it sent.
function explain(call, tools) {
  const tool = tools.find((t) => t.function?.name === call?.function?.name)
  if (!tool) return ''
  const schema = tool.function.parameters
  let value
  try {
    value = JSON.parse(call.function.arguments)
  } catch {
    return 'The arguments were not complete JSON. Quotes, backslashes and line breaks inside text must be escaped. ' + fields(schema)
  }
  const found = problems(value, schema)
  return (found.length ? 'Problem: ' + found.join('; ') + '. ' : '') + fields(schema)
}
module.exports = { rename, explain, problems }
