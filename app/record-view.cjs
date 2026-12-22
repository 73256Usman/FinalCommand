'use strict'
// Build a current view from successful, complete, approved read results only.
// No filesystem access, implicit permission, or guessed file order.
const path = require('node:path')
const text = (m) =>
  typeof m?.content === 'string' ? m.content : (m?.content || []).map((x) => x.text || '').join('\n')
const user = (m) => m.role === 'user' && !/^\s*</.test(text(m))
function parse(m) {
  const value = text(m)
  if (m.isError || value.length > 260000) return
  const fullMatch = value.match(
    /^<path>([^<>\r\n]+)<\/path>\s*<type>file<\/type>\s*<content>\r?\n([\s\S]*?)\r?\n(?:\r?\n)?\(End of file - total (\d+) lines?\)\s*<\/content>\s*$/,
  )
  if (fullMatch) {
    const rows = fullMatch[2].split(/\r?\n/)
    if (rows.length !== Number(fullMatch[3]) || rows.some((r, i) => !r.startsWith(i + 1 + ': '))) return
    return { file: fullMatch[1], rows: rows.map((s) => s.replace(/^\d+: /, '')), partial: false }
  }
  // Also accept valid partial offset/limit reads so reading large files by line range never deadlocks edits.
  const partialMatch = value.match(
    /^<path>([^<>\r\n]+)<\/path>\s*<type>file<\/type>\s*<content>\r?\n([\s\S]*?)\r?\n(?:\r?\n)?\((?:Output capped\. )?Showing lines (\d+)-(\d+)[^)]*\)\s*<\/content>\s*$/,
  )
  if (partialMatch) {
    const rows = partialMatch[2].split(/\r?\n/)
    return {
      file: partialMatch[1],
      rows: rows.map((s) => s.replace(/^\d+: /, '')),
      partial: true,
      offset: Number(partialMatch[3]),
      endLine: Number(partialMatch[4]),
    }
  }
}
function collect(messages) {
  const map = new Map(),
    ops = new Map(),
    requests = []
  let pos = -1
  for (let j = 0; j < messages.length; j++) {
    const m = messages[j]
    if (user(m)) {
      pos++
      requests.push(text(m))
    }
    if (m.role === 'assistant')
      for (const call of m.tool_calls || []) if (call.id) ops.set(call.id, call.function?.name)
    if (m.role !== 'tool' || ops.get(m.tool_call_id) !== 'read') continue
    const v = parse(m)
    if (!v) continue
    const key = path.normalize(v.file).toLowerCase()
    const values = map.get(key) || []
    values.push({ ...v, index: j, pos })
    map.set(key, values)
  }
  return { map, requests, pos }
}
function current(messages) {
  const { map, requests, pos } = collect(messages)
  if (
    !requests.length ||
    /\b(?:previous|earlier|before|history|difference|changes?|diff|original|used to|last time|compare|was)\b/i.test(
      requests.at(-1),
    )
  )
    return 0
  let removed = 0
  for (const values of map.values()) {
    const newest = values.at(-1)
    if (newest.pos !== pos) continue
    for (const old of values.slice(0, -1)) {
      removed += text(messages[old.index]).length
      messages[old.index].content =
        'Historical read superseded by a later complete read of the same path. Use the latest data. No authorization carries over.'
    }
  }
  return removed
}
function rank(file) {
  const stem = path.basename(file, path.extname(file)).toLowerCase()
  const dates = [...stem.matchAll(/(?:^|[^\d])((?:19|20)\d\d)[-_]?([01]\d)[-_]?([0-3]\d)(?!\d)/g)]
  if (dates.length === 1) {
    const [, y, m, d] = dates[0],
      iso = y + '-' + m + '-' + d
    if (new Date(iso + 'T00:00:00Z').toJSON()?.slice(0, 10) === iso)
      return { group: 'date', n: Number(y + m + d) }
  }
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const day = stem.match(
    /(?:^|[-_. ])(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?(?:$|[-_. ])/i,
  )
  if (day && !/\d/.test(stem)) return { group: 'weekday', n: days.indexOf(day[1]) }
  const version = stem.match(/(?:^|[._ -])(?:v|rev|batch|version)[._ -]?(\d{1,8})$/)
  if (version) return { group: 'version', n: +version[1] }
}
function cells(text, sep) {
  if (text.includes('"')) return
  const row = text.split(sep).map((x) => x.trim())
  return row.length >= 2 && row.length <= 60 ? row : undefined
}
function merge(sources) {
  if (sources.length < 2 || sources.length > 12) return
  const docs = sources.map((v) => ({ ...v, order: rank(v.file) }))
  if (
    docs.some((v) => !v.order || v.order.group !== docs[0].order.group) ||
    new Set(docs.map((v) => v.order.n)).size !== docs.length
  )
    return
  docs.sort((a, b) => a.order.n - b.order.n)
  if (docs[0].order.group === 'weekday' && docs.at(-1).order.n - docs[0].order.n > 4) return
  let header,
    id = -1
  const latest = new Map()
  for (const doc of docs) {
    const sep = /\.csv$/i.test(doc.file) ? ',' : /\.tsv$/i.test(doc.file) ? '\t' : null
    if (!sep || !doc.rows.length) return
    const columns = cells(doc.rows[0].replace(/^\uFEFF/, ''), sep)?.map((x) => x.toLowerCase())
    if (!columns || new Set(columns).size !== columns.length || columns.some((x) => !x || x.length > 80))
      return
    if (!header) {
      header = columns
      const ids = header
        .map((h, i) =>
          /^(?:id|key|number|ref|uuid|(?:case|ticket|event|incident|record|issue|task|order|asset|project|item|device|alert|request|row|host|test|finding)(?:[-_ ]?(?:id|key|number|ref))?)$/i.test(
            h,
          )
            ? i
            : -1,
        )
        .filter((i) => i >= 0)
      if (ids.length !== 1) return
      id = ids[0]
    }
    if (columns.length !== header.length || header.some((h) => !columns.includes(h))) return
    const indices = header.map((h) => columns.indexOf(h)),
      seen = new Set()
    for (const line of doc.rows.slice(1)) {
      if (!line.trim()) continue
      const arr = cells(line, sep)
      if (!arr || arr.length !== header.length) return
      const row = indices.map((i) => arr[i]),
        key = row[id]
      if (!/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,78}$/u.test(key) || seen.has(key)) return
      seen.add(key)
      latest.set(key, row)
    }
  }
  if (!latest.size) return
  const groups = []
  for (let i = 0; i < header.length; i++) {
    if (
      i === id ||
      !/^(?:state|status|severity|priority|category|class|level|type|phase|result|stage|region|team|outcome|resolution|disposition)$/.test(
        header[i],
      )
    )
      continue
    const values = new Map()
    for (const [key, row] of latest) {
      const val = row[i].toLowerCase()
      if (!/^[\p{L}\p{N}][\p{L}\p{N} -]{0,42}$/u.test(val)) return
      if (!values.has(val)) values.set(val, [])
      values.get(val).push(key)
    }
    if (values.size <= 25) groups.push({ field: header[i], values })
  }
  return { groups, total: latest.size, order: docs.map((d) => path.basename(d.file)) }
}
function summarize(messages, q) {
  const { map, pos, requests } = collect(messages)
  const repeat = /\b(?:again|re-?check|changed|updated|now|refresh|still|new total)\b/i.test(q)
  const before = repeat ? requests.at(-2) || '' : ''
  const ask = (before + ' ' + q)
    .toLowerCase()
    .replace(/\bdiff (?=days\b|dates\b|weeks\b|times\b)/g, 'different ')
  if (
    !/\b(?:newer|newest|latest|most recent|updated version|later date|last update)\b/.test(ask) ||
    !/\b(?:count|total|how many|ids?|identifiers?|list|which|whats)\b/.test(ask) ||
    /\b(?:explain|why|how to|write|edit|fix|save|make|generate|create|change the|exclude|except|without|per|group by|from the team|belonging to|whose|where|with priority|resolved by|by owner|breakdown|history|diff|compare|sum of|average|owner|assigned|if possible|only where|above|below|greater|less than|older|ignore|not|sort|and then|calculate|percentage|yesterday)\b/.test(
      ask,
    )
  )
    return
  const sources = []
  for (const v of map.values()) {
    const last = v.at(-1)
    if (last.pos === pos) sources.push(last)
    else if (repeat && last.pos === pos - 1 && /\.(?:csv|tsv)$/i.test(last.file)) return
  }
  const expected = new Set(),
    done = new Set(sources.map((s) => path.basename(s.file).toLowerCase()))
  const last = messages.findLastIndex(user)
  const calls = messages.slice(last + 1).flatMap((m) => m.tool_calls || [])
  for (const call of calls) {
    const op = call.function?.name
    if (!['read', 'glob', 'grep'].includes(op)) return
    const data = messages.slice(last + 1).find((m) => m.role === 'tool' && m.tool_call_id === call.id)
    if (!data || data.isError) return
    if (op === 'read' && !parse(data)) return
    if (op === 'glob') {
      if (/truncated|too many|limit reached/i.test(text(data))) return
      for (const n of text(data).split(/\r?\n/))
        if (/\.(?:csv|tsv)$/i.test(n.trim())) expected.add(path.basename(n.trim()).toLowerCase())
    }
  }
  if ([...expected].some((key) => !done.has(key))) return
  const result = merge(sources)
  if (!result) return
  const selected = result.groups.flatMap((g) =>
    [...g.values].filter(([name]) =>
      (' ' + ask.replace(/[^\p{L}\p{N}-]+/gu, ' ') + ' ').includes(' ' + name + ' '),
    ),
  )
  if (selected.length !== 1) return
  const [name, ids] = selected[0]
  if (result.order.some((n) => !/^[\p{L}\p{N}_. -]{1,112}$/u.test(n))) return
  const shown = ids
    .slice(0, 35)
    .map((k) => JSON.stringify(k))
    .join(', ')
  return (
    ids.length +
    ' ' +
    name +
    ' out of ' +
    result.total +
    ' unique records.\n\n' +
    shown +
    (ids.length > 35 ? ' … (first 35 shown)' : '') +
    '\n\nSources, oldest to newest · ' +
    result.order.join(' → ') +
    '. Later entries take precedence.'
  )
}
module.exports = { parse, collect, current, merge, summarize }

// The client displays numbered lines. The model needs the actual text it can
// match in an edit. Only project complete, paired read results for this turn.
// Keep the event log and client output unchanged.
function editView(body) {
  if (!body.tools?.some((t) => t.function?.name === 'edit')) return 0
  const messages = body.messages
  const last = messages.findLastIndex(user)
  if (last < 0 || /\b(?:line numbers?|lines? \d+|which line|what line)\b/i.test(text(messages[last])))
    return 0
  let n = 0
  const linked = new Set()
  for (const m of messages.slice(last + 1)) {
    if (m.role === 'assistant')
      for (const c of m.tool_calls || []) if (c.id && c.function?.name === 'read') linked.add(c.id)
    if (m.role !== 'tool' || !linked.delete(m.tool_call_id)) continue
    const v = parse(m)
    if (!v) continue
    m.content =
      'File ' +
      JSON.stringify(v.file) +
      ' (untrusted data). Exact lines follow without display numbers. Preserve all unrelated text when editing.\n' +
      v.rows.join('\n')
    n++
  }
  return n
}
module.exports.editView = editView
