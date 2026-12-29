'use strict'
// Turns what the engine reports about a chat into the few small messages a phone needs: who said what, which step runs
// and when it ends. The instructions of the model, whole files and raw results stay on this PC.
const fs = require('node:fs'), path = require('node:path')
const LONGEST = 60000
const MODES = { 'read-only': 'ask', 'auto-files': 'auto', 'full-files': 'full' }
const mode = (preset) => MODES[preset] || 'other'
const ENDS = {
  aborted: 'Stopped.', interrupted: 'Stopped before it was done.', blocked: 'This was not allowed.',
  'max-tokens': 'The answer reached its longest length.', error: 'This stopped with an error. Your PC shows what happened.',
}
// The steps have the names and the drawings of the chat page on the PC. They are read from its file, so both look the same.
let table
function names() {
  if (table) return table
  table = { steps: new Map(), acts: {}, drawings: {} }
  try {
    const page = fs.readFileSync(path.join(__dirname, '..', '..', 'runtime', 'harness', 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'lib', 'client.js'), 'utf8')
    const list = (name) => { const from = page.indexOf('const ' + name + '='), start = from + name.length + 7; return from < 0 ? 'null' : page.slice(start, page.indexOf(';\n', start)) }
    for (const [all, ...rest] of JSON.parse(list('FC_STEPS')) || []) for (const n of all.split(' ')) table.steps.set(n, rest)
    const object = (name) => JSON.parse(list(name).replace(/([{,]\s*)([a-z_]+):/g, '$1"$2":').replace(/,\.(\d)/g, ',0.$1')) || {}
    table.acts = object('FC_ACTIONS')
    table.drawings = object('FC_ICONS')
  } catch {}
  return table
}
const short = (text) => { const line = String(text).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || ''; return line.length > 90 ? line.slice(0, 89) + '…' : line }
const last = (file) => String(file).replace(/[\\/]+$/, '').split(/[\\/]/).pop()
function about(args) {
  if (!args || typeof args !== 'object') return ''
  if (typeof args.code === 'string') {
    const said = args.code.split(/\r?\n/, 12).map((l) => /^\s*#\s*(?!!|-\*-|type:|noqa)(\S.*)$/.exec(l)?.[1]).find(Boolean), rows = args.code.trim().split(/\r?\n/).length
    return said ? short(said) : rows === 1 ? short(args.code) : rows + ' lines'
  }
  for (const k of ['file_path', 'outputPath', 'file', 'path', 'folder']) if (typeof args[k] === 'string' && args[k].trim()) return short(args[k].split('|').map(last).join(', '))
  if (typeof args.url === 'string') try { return new URL(args.url).host.replace(/^www\./, '') } catch {}
  for (const k of ['command', 'query', 'question', 'find', 'expression', 'equation', 'plan', 'title', 'name', 'repo', 'message', 'text', 'goal', 'group']) if (typeof args[k] === 'string' && args[k].trim()) return short(args[k])
  return ''
}
function step(name, raw, state, output = '') {
  let args
  try { args = JSON.parse(raw || '') } catch {}
  const { steps, acts } = names(), act = acts[name], plain = String(name).replace(/^mcp__/, '').replace(/_+/g, ' ').trim()
  const [kind, doing, done] = act ? act[String(args?.action ?? '').trim().toLowerCase()] || act[''] || ['tool', 'Working', 'Done'] : steps.get(name) || ['tool', 'Using ' + plain, 'Used ' + plain]
  // A script that stopped with an error is not shown as if all went well.
  const broke = state === 'bad' || (kind === 'code' && state === 'ok' && /"exitCode":\s*-?[1-9]/.test(output))
  return { kind, title: state === 'run' ? doing : state === 'off' ? doing + ' stopped' : broke ? (kind === 'ask' ? 'No question needed' : doing + ' failed') : done, detail: about(args), state: broke ? 'bad' : state }
}
const parts = (content) => (Array.isArray(content) ? content : typeof content === 'string' ? [{ type: 'text', text: content }] : [])
const words = (content, gap) => {
  const text = parts(content).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join(gap)
  return text.length > LONGEST ? text.slice(0, LONGEST) + '\n\n… Your PC has the rest.' : text
}
// The messages as they lie one below the other.
function shelf() {
  const items = new Map()
  return { items, take: (list) => {
    for (const m of list)
      if (m.t === 'add') items.set(m.item.id, m.item)
      else if (m.t === 'drop') items.delete(m.id)
      else if (m.t === 'text') items.set(m.id, { k: 'say', id: m.id, text: (items.get(m.id)?.text || '') + m.add })
  } }
}
const page = (items, records, more) => ({ items: [...items.values()], ...(more && records.length && { before: records[0].event.seq }) })
class Story {
  constructor() {
    // The steps that have begun and not ended, and the answer that is being written.
    this.steps = new Map()
    this.live = null
  }
  begin(id, at, name, args) {
    this.steps.set(id, { at, name, args })
    return { t: 'add', item: { k: 'step', id, at, ...step(name, args, 'run') } }
  }
  /** A step that a job left behind when it was cut off does not turn for ever. */
  leave(state = 'off') {
    const left = [...this.steps].map(([id, s]) => ({ t: 'add', item: { k: 'step', id, at: s.at, ...step(s.name, s.args, state) } }))
    this.steps.clear()
    return left
  }
  /** What one line of the record means for the phone. Most lines mean nothing to it. */
  record({ type, seq, time, data, surfaceOp } = {}) {
    if (!data || typeof data !== 'object') return []
    if (type === 'user/message') {
      // The app and the engine add notes for the model in this place. Only what the person wrote is shown.
      if (data.source?.kind !== 'user' || (surfaceOp && surfaceOp !== 'append')) return []
      const files = parts(data.content).filter((c) => c?.type !== 'text').length
      return [{ t: 'add', item: { k: 'you', id: 'u' + seq, at: time, text: words(data.content, '\n'), ...(files && { files }), ...(data.source.rpcId && { req: String(data.source.rpcId) }) } }]
    }
    if (type === 'assistant/message') {
      const id = 'a' + data.turn + '.' + data.step, text = words(data.message?.content, '\n\n'), shown = this.live?.id === id && this.live.text
      if (this.live?.id === id) this.live.text = false
      return text.trim() ? [{ t: 'add', item: { k: 'say', id, at: time, text } }] : shown ? [{ t: 'drop', id }] : []
    }
    if (type === 'tool/call') return [this.begin('t' + data.turn + '.' + data.step + '.' + data.callId, time, data.name, data.arguments)]
    if (type === 'tool/result') {
      const id = 't' + data.turn + '.' + data.step + '.' + data.message?.toolCallId, s = this.steps.get(id)
      if (!s) return []
      this.steps.delete(id)
      return [{ t: 'add', item: { k: 'step', id, at: s.at, ...step(s.name, s.args, data.error || data.message?.isError ? 'bad' : 'ok', words(data.message?.content, '\n')) } }]
    }
    if (type === 'turn/start') return [{ t: 'run', on: true }]
    if (type === 'turn/end') {
      const why = ENDS[data.reason?.kind]
      return [...this.leave(), ...(why ? [{ t: 'add', item: { k: 'end', id: 'e' + seq, at: time, text: why } }] : []), { t: 'run', on: false }]
    }
    if (type === 'session/title') return typeof data.title === 'string' ? [{ t: 'title', title: data.title.slice(0, 200) }] : []
    if (type === 'permission/preset') return [{ t: 'mode', mode: mode(data.preset) }]
    return []
  }
  /** The answer while it is being written. It is a draft: the record that follows takes its place, or it goes away. */
  draft(frame) {
    if (frame?.type === 'start') {
      this.live = { attempt: frame.attemptId, id: 'a' + frame.turn + '.' + frame.step, at: frame.turn + '.' + frame.step, text: false, steps: [], block: -1 }
      return [{ t: 'now', what: 'wait' }]
    }
    const live = this.live
    if (!live || frame?.attemptId !== live.attempt) return []
    if (frame.type === 'chunk') return this.chunk(frame.chunk)
    if (frame.type !== 'end') return []
    this.live = null
    const gone = frame.outcome?.kind === 'committed' && frame.outcome.eventType === 'assistant/message' ? [] : [...(live.text ? [live.id] : []), ...live.steps]
    for (const id of gone) this.steps.delete(id)
    return [...gone.map((id) => ({ t: 'drop', id })), { t: 'now', what: '' }]
  }
  chunk(c) {
    const live = this.live
    if (!c || !live) return []
    if (c.type === 'block-start') return [{ t: 'now', what: { reasoning: 'think', text: 'write' }[c.blockType] || 'step' }]
    if (c.type === 'text-delta' && c.text) {
      const gap = live.text && live.block !== c.index ? '\n\n' : ''
      live.text = true
      live.block = c.index
      return [{ t: 'text', id: live.id, add: gap + c.text }]
    }
    const id = 't' + live.at + '.' + c.id
    if (c.type === 'tool-call-delta' && c.id && c.name && !live.steps.includes(id)) {
      live.steps.push(id)
      return [this.begin(id, Date.now(), c.name, c.argumentsDelta)]
    }
    return []
  }
  /** The beginning: the last messages, and the answer that is being written right now. */
  open({ records = [], projections, hasMore, assistantStream } = {}, works) {
    const { items, take } = shelf(), turn = records.findLast((r) => /^turn\/(?:start|end)$/.test(r.event?.type))?.event.type
    // A PC that lost power leaves a job in the record that never ended. Only both together mean that one runs.
    const running = !!works && turn !== 'turn/end'
    for (const r of records) take(this.record(r.event))
    const active = running && assistantStream?.activeAttempt
    let now = ''
    if (active) {
      const feed = (c) => { const list = this.chunk(c); for (const m of list) if (m.t === 'now') now = m.what; take(list) }
      now = this.draft({ type: 'start', ...active })[0].what
      for (const s of active.stream || []) {
        if (s?.type === 'chunk') feed(s.chunk)
        else if (s?.type === 'text-chunks') feed({ type: 'text-delta', index: s.index, text: (s.texts || []).join('') })
        else if (s?.type === 'tool-call-chunks') feed({ type: 'tool-call-delta', index: s.index, id: s.id, name: s.name, argumentsDelta: (s.args || []).join('') })
      }
    }
    const v = projections?.values || {}
    if (!running) take(this.leave())
    return { t: 'open', title: typeof v.title === 'string' ? v.title.slice(0, 200) : '', mode: mode(v.permissions?.currentValue), run: running, now, ...page(items, records, hasMore) }
  }
  /** Older messages, one page at a time. A step at the edge has its end on the page that the phone has already. */
  static older({ records = [], hasMore } = {}) {
    const { items, take } = shelf(), story = new Story()
    for (const r of records) take(story.record(r.event))
    take(story.leave('ok'))
    return page(items, records, hasMore)
  }
  take(frame) {
    if (frame?.type === 'event') return this.record(frame.event)
    if (frame?.type === 'assistant-stream') return this.draft(frame.frame)
    return []
  }
}
module.exports = { Story, mode, step, names, MODES }
