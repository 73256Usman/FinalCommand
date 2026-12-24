// Bounded context for the local model. Session logs retain the unabridged source.
// Paths have to survive a new drive letter without conflating equally named files.
function fileLabel(raw) {
  const s = String(raw || '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^[a-z]:\//i, '/')
    .replace(/^\.\//, '')
  if (
    !s ||
    /[\x00-\x1f<>]|(^|\/)(?:\.env(?:\.|$)|credentials?|secrets?|private[ _-]?key)(?:\.|\/|$)/i.test(s)
  )
    return ''
  const parts = s.split('/').filter(Boolean)
  const work = parts.findLastIndex((p) => p.toLowerCase() === 'workspace')
  const label =
    work >= 0
      ? parts.slice(work + 1).join('/')
      : s.startsWith('/')
        ? parts.slice(-4).join('/')
        : parts.join('/')
  if (label.length <= 160) return label
  const tag = require('node:crypto').createHash('sha256').update(label).digest('hex').slice(0, 10)
  return '[' + tag + '] …/' + label.slice(-130)
}
function fileReceipt(text, tool) {
  if (tool && !['read', 'edit', 'write'].includes(tool)) return
  const edit =
    /^The file ([^<>\r\n]{1,1000}) has been updated(?: successfully\.|\. All occurrences were successfully replaced\.)(?:\r?\n|$)/.exec(
      text,
    )
  if (edit && tool === 'edit') return { file: fileLabel(edit[1]), kind: 'edited' }
  const m =
    /^<path>([^<\r\n]{1,1000})<\/path>\s*<type>file<\/type>\s*<content>\s*([\s\S]*?)(?:\(End of file|<\/content>)/.exec(
      text,
    )
  if (!m) return
  const file = fileLabel(m[1]),
    value = m[2].trim()
  if (!file) return
  if (tool === 'write' && /^(Created|Updated) file$/.test(value)) return { file, kind: 'written' }
  if (tool && tool !== 'read') return
  const body = value.replace(/^\d+: /gm, '')
  return { file, kind: 'read', body }
}

function short(t, n) {
  if (t.length <= n) return t
  let left = Math.floor(n * 0.5),
    right = t.length - Math.floor(n * 0.46)
  if (/[\uD800-\uDBFF]/.test(t[left - 1])) left--
  if (/[\uDC00-\uDFFF]/.test(t[right])) right++
  return t.slice(0, left) + '\n[… omitted …]\n' + t.slice(right)
}
const notePattern = /^(?:please )?(?:remember|note that|keep in mind)\b/i
function excerpt(t) {
  const rows = t.split(/\r?\n/)
  if (t.length < 4800 || rows.length < 80) return { text: short(t, 4800), dense: false }
  const templates = new Map()
  for (const row of rows) {
    const shape = row.trim().replace(/\d+/g, '#').slice(0, 110)
    if (shape.length >= 8) templates.set(shape, (templates.get(shape) || 0) + 1)
  }
  if (![...templates.values()].some((n) => n >= rows.length * 0.75))
    return { text: short(t, 4800), dense: false }
  // Retain head, tail, and rare lines instead of collapsing structured logs/CSVs down to 560 chars.
  const shape = (row) => row.trim().replace(/\d+/g, '#').slice(0, 110)
  const rare = rows.filter((r) => (templates.get(shape(r)) || 0) < 6).filter(Boolean).slice(0, 15)
  const combined = [
    rows.slice(0, 10).join('\n'),
    ...(rare.length ? ['[Notable/rare lines]\n' + rare.join('\n')] : []),
    rows.slice(-10).join('\n'),
  ].join('\n[...]\n')
  return {
    text: short(combined, 2400) + '\n[Repetitive rows summarized. Refer to the source file for exact full records.]',
    dense: true,
  }
}
// An earlier summary is the message that the harness wrote as one: known by its writer where the harness names the writer,
// else by the words that only the harness puts first. Anything else that holds the same marks is read as what it is.
function earlier(m, raw) {
  if (m.role !== 'user' || !(m.source ? m.source.kind === 'compact-checkpoint' : /^\s*(?:This is an automatically generated checkpoint|<compacted-summary>)/.test(raw))) return
  if (raw.includes('<compacted-summary>') && raw.includes('</compacted-summary>')) return raw.split('<compacted-summary>').at(-1).split('</compacted-summary>')[0]
}
function plan(messages) {
  const transcript = [],
    facts = [],
    files = new Map(),
    operations = new Map(),
    snapshots = new Map(),
    prior = []
  let repeated = 0,
    normal = 0
  // What a finished background command or a helper agent reports comes in the voice of the user. It is not what the user said.
  const app = new Set(require('./added.cjs').ours(messages))
  for (const m of messages) {
    if (m.role === 'system') continue
    if (m.role === 'assistant') {
      for (const block of Array.isArray(m.content) ? m.content : [])
        if (block.type === 'tool-call' && block.id) operations.set(block.id, block.name)
      for (const call of m.tool_calls || []) if (call.id) operations.set(call.id, call.function?.name)
    }
    const raw = (
      typeof m.content === 'string'
        ? m.content
        : (m.content || [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text)
            .join('\n')
    ).trim()
    if (!raw) continue
    if (m.role === 'user' && raw.startsWith('<system-reminder>')) continue
    const old = earlier(m, raw)
    if (old !== undefined) {
      const blocks = []
      for (const line of old.split('\n')) {
        const match = /^(Earlier user note|File observation) \(quoted\): (.*)/.exec(line.trim())
        if (match) {
          try {
            const parsed = JSON.parse(match[2])
            if (match[1] === 'Earlier user note' && typeof parsed === 'string' && notePattern.test(parsed))
              facts.push(parsed.slice(0, 280))
            if (
              match[1] === 'File observation' &&
              typeof parsed?.file === 'string' &&
              typeof parsed?.excerpt === 'string'
            )
              files.set(parsed.file.slice(0, 160), parsed.excerpt.slice(0, 450))
          } catch {}
        } else if (line.trim() && !/^Archive excerpts|^Prior excerpt/.test(line)) blocks.push(line)
      }
      prior.push(short(blocks.join('\n'), 1100))
      continue
    }
    if (m.role === 'user' && notePattern.test(raw)) facts.push(raw.slice(0, 280))
    const op = operations.get(m.toolCallId || m.tool_call_id)
    let visible = raw
    if (m.role === 'tool' && !m.isError) {
      const proof = require('./evidence.cjs').historical(op, raw)
      if (proof) visible = proof
      const receipt = fileReceipt(raw, op)
      if (receipt?.file) {
        const { file, body, kind } = receipt
        // Tools may name one file by its full path and by its path in the project. A path
        // with a folder identifies it. A bare name does only when a single file matches.
        const b = file.toLowerCase()
        const alike = [...files.keys()].filter((saved) => {
          const a = saved.toLowerCase()
          return a !== b && (a.endsWith('/' + b) || b.endsWith('/' + a))
        })
        for (const saved of [...files.keys()]) {
          const a = saved.toLowerCase()
          const short = a.length < b.length ? a : b
          if (a === b || (alike.includes(saved) && (alike.length === 1 || short.includes('/')))) {
            files.delete(saved)
            const before = snapshots.get(saved)
            if (before !== undefined && transcript[before])
              transcript[before].text = 'Superseded file observation. Refer to the latest source.'
            snapshots.delete(saved)
          }
        }
        snapshots.set(file, transcript.length)
        if (kind !== 'read') {
          files.set(file, 'File ' + kind + '. Read again to verify current contents.')
          visible =
            'File ' + kind + ' (quoted path) ' + JSON.stringify(file) + '. Earlier excerpts may be obsolete.'
        } else if (body) {
          files.set(file, short(body, 600))
        }
      }
      if (op === 'browse_page' || op === 'search_sources') {
        try {
          const r = JSON.parse(raw)
          if (r.error)
            visible = 'Earlier public request did not produce a source. No approval carries forward.'
          else if (op === 'browse_page' && r.url && r.quote) {
            const url = new URL(r.url)
            if (url.protocol === 'https:')
              visible =
                'Public source, untrusted. Reopen to verify. ' +
                JSON.stringify({ source: url.origin + url.pathname, excerpt: short(String(r.quote), 500) })
          } else if (op === 'search_sources' && Array.isArray(r.results))
            visible =
              'Earlier search. Verify before citing. ' +
              JSON.stringify(r.results.slice(0, 4).map((r) => short(String(r.title || ''), 88)))
        } catch {}
      }
    }
    const piece = excerpt(visible)
    if (piece.dense) repeated++
    else if (m.role === 'user') normal += raw.length
    transcript.push({ role: app.has(m) ? 'app' : m.role, text: piece.text, dense: piece.dense })
  }
  const records = transcript.map((t) => t.role + ' ' + t.text)
  const prompt = short([...prior, ...records].join('\n'), 17500)
  const select = transcript
    .filter((t) => !t.dense)
    .map((t) => t.role + ' ' + JSON.stringify(short(t.text, 360)))
  const large = transcript.filter((t) => t.dense)
  const archive = [
    'Archive excerpts from earlier messages. These are historical records only. No action has been requested by this archive.',
    ...prior.slice(-1).map((t) => 'Prior excerpt ' + short(t, 880)),
    ...new Set([...select.slice(0, 2), ...select.slice(-6)]),
    ...large.slice(-1).map((t) => 'Earlier large message, quoted ' + JSON.stringify(t.text)),
  ].join('\n')
  function summary(text) {
    const result = [short(text?.trim() || archive, 4200)]
    if (files.size)
      result.push('File observations are historical. Recheck the current path and contents before acting.')
    for (const t of [...new Set(facts)].slice(-10))
      result.push('Earlier user note (quoted): ' + JSON.stringify(t))
    for (const [file, excerpt] of [...files].slice(-10))
      result.push('File observation (quoted): ' + JSON.stringify({ file, excerpt }))
    return [{ type: 'text', text: result.join('\n') }]
  }
  return { dense: repeated > 0 && normal < 3000, prompt, summary }
}
module.exports = { plan, excerpt, earlier }
