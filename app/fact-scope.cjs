'use strict'
// Carry technical terms from separately sourced turns into a report as
// per-record constraints. No tool execution, content rewriting, or file access.
function text(m) {
  return typeof m?.content === 'string'
    ? m.content
    : (m?.content || [])
        .filter((p) => p.type === 'text')
        .map((p) => p.text || '')
        .join('\n')
}
const clean = (s) => s.replace(/https?:\/\/\S+|[\w.-]+\.(?:csv|tsv|md|txt|json)\b/gi, ' ')
const ids = (s) => [
  ...new Set((clean(s).match(/\b(?:[a-z]{1,12}[-_])?\d{2,8}\b/gi) || []).map((k) => k.toLowerCase())),
]
function collect(messages) {
  const user = (m) => m.role === 'user' && !/^\s*</.test(text(m))
  const last = messages.findLastIndex(user)
  if (last < 0) return
  const query = text(messages[last])
  if (
    !/\b(?:write|create|save|make|draft|generate)\b/i.test(query) ||
    /\b(?:verbatim|exact text|example|fiction|hypothetical|sample|translate)\b/i.test(query)
  )
    return
  const keys = ids(query)
  if (keys.length < 2 || keys.length > 12) return
  const found = new Map()
  let p = last
  for (let n = 0; n < 10 && p > 0; n++) {
    let b = p - 1
    while (b >= 0 && !user(messages[b])) b--
    if (b < 0) break
    const list = messages.slice(b + 1, p)
    p = b
    const named = ids(text(messages[b])).filter((k) => keys.includes(k))
    if (named.length !== 1 || found.has(named[0])) continue
    const calls = list.filter((m) => m.role === 'assistant').flatMap((m) => m.tool_calls || [])
    const results = list.filter(
      (m) =>
        m.role === 'tool' &&
        !m.isError &&
        m.tool_call_id &&
        calls.some(
          (c) =>
            c.id === m.tool_call_id &&
            ['compare_sources', 'browse_page', 'read', 'read_document', 'inspect_table'].includes(
              c.function?.name,
            ),
        ),
    )
    const response = list.findLast((m) => m.role === 'assistant' && !m.tool_calls?.length)
    if (!response || !results.length) continue
    const confirmed = results.map(text).join('\n').toLowerCase()
    const answer = clean(text(response))
    if (!ids(answer).includes(named[0]) || ids(answer).some((k) => keys.includes(k) && k !== named[0]))
      continue
    const terms = new Set()
    for (const value of answer.match(/\b[A-Z][a-zA-Z0-9]{1,30}(?:[-_][A-Z][A-Za-z0-9]{1,30}){1,3}\b/g) ||
      []) {
      if (confirmed.includes(value.toLowerCase()) && !/^(?:UTF|ASCII|ISO|SHA)-/i.test(value)) terms.add(value)
    }
    found.set(named[0], terms)
  }
  if (found.size < 2) return
  const terms = [...new Set([...found.values()].flatMap((a) => [...a]))]
  const links = terms
    .map((term) => ({ term, ids: [...found].filter(([, set]) => set.has(term)).map(([key]) => key) }))
    .filter((x) => x.ids.length === 1)
    .slice(0, 12)
  if (links.length) return { keys: [...found.keys()], links }
}
function instruction(bindings) {
  return (
    '\nWrite each item separately. Keep each statement, unit, condition and exception with the source that supports it. Do not infer it also applies to another record. Preserve exact identifiers and omit unsupported extras.' +
    (bindings
      ? '\nTechnical terms previously observed with a specific record, quoted as data. Place each term on the same line as its own identifier only. Never attribute it to a group. ' +
        JSON.stringify(bindings.links)
      : '')
  )
}
function conflicts(answer, binding) {
  if (!binding || typeof answer !== 'string') return false
  let heading = ''
  for (const part of clean(answer).split(/\r?\n|(?<=[.!?])\s+/)) {
    const line = part.toLowerCase()
    if (/^#{1,6}\s/.test(line)) heading = line
    const identifiers = ids(line).filter((key) => binding.keys.includes(key))
    for (const pair of binding.links) {
      if (
        !line.includes(pair.term.toLowerCase()) &&
        !(heading.includes(pair.term.toLowerCase()) && identifiers.length)
      )
        continue
      if (
        identifiers.some((key) => !pair.ids.includes(key)) ||
        /\b(?:both|all of them|for all|each of these)\b/.test(line)
      )
        return true
    }
  }
  return false
}
async function review(raw, binding, regenerate) {
  if (!binding) return raw
  const read = (r) => {
    try {
      const c = r.choices[0]
      if (c.finish_reason === 'stop') return JSON.parse(c.message.content)
    } catch {}
  }
  const first = read(raw)
  if (first?.action !== 'write' || !conflicts(first.content, binding)) return raw
  const next = await regenerate()
  const proposed = read(next)
  if (proposed?.action === 'answer') return next
  if (
    proposed?.action !== 'write' ||
    proposed.file_path !== first.file_path ||
    conflicts(proposed.content, binding)
  )
    throw Error(
      'The draft combined facts from separate sources. No file was written. Review the findings before trying again.',
    )
  if (next.usage && raw.usage)
    for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens'])
      next.usage[key] = (next.usage[key] || 0) + (raw.usage[key] || 0)
  return next
}
module.exports = { collect, instruction, conflicts, review }
