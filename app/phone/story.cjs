'use strict'
// Turns what the engine reports about a chat into the few small messages a phone needs: who said what, which step runs
// and when it ends. The instructions of the model, whole files and raw results stay on this PC.
const fs = require('node:fs'), path = require('node:path')
const LONGEST = 60000, SUMS = /^compaction\/(?:start|end)$/
const MODES = { 'read-only': 'ask', 'auto-files': 'auto', 'full-files': 'full' }
const mode = (preset) => MODES[preset] || 'other'
const ENDS = {
  aborted: 'Stopped.', interrupted: 'Stopped before it was done.', blocked: 'This was not allowed.',
  'max-tokens': 'The answer reached its longest length.', error: 'This stopped with an error. Your PC shows what happened.',
  // Photos take a lot of room, and the person is often far from the PC.
  CONTEXT_WINDOW_EXCEEDED: 'This is too much for the model at once. Send fewer photos or less text, or begin a new chat.',
}
// What never ran did not fail either: the person said no, or the job was stopped before it came to that.
const UNDONE = new Map([['APPROVAL_REJECTED', 'no'], ['SANDBOX_ESCALATION_REJECTED', 'no'], ['ABORTED_BEFORE_DISPATCH', 'off'], ['ASK_ABORTED', 'off']])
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
  // What the model wanted to know. The window for the answer is a card of its own, see asks.cjs.
  let list = args.questions
  // Some models send the list as a text.
  if (typeof list === 'string') try { list = JSON.parse(list) } catch {}
  if (Array.isArray(list)) return short(list.map((q) => q?.question || '').join(' '))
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
  return { kind, title: state === 'run' ? doing : state === 'no' ? 'Not allowed' : state === 'off' ? doing + ' stopped' : broke ? (kind === 'ask' ? 'No question needed' : doing + ' failed') : done, detail: about(args), state: broke ? 'bad' : state === 'no' ? 'off' : state }
}
const parts = (content) => (Array.isArray(content) ? content : typeof content === 'string' ? [{ type: 'text', text: content }] : [])
const words = (content, gap) => {
  const text = parts(content).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join(gap)
  return text.length > LONGEST ? text.slice(0, LONGEST) + '\n\n… Your PC has the rest.' : text
}
/** The photos in a message, as the engine names them. They lie on this PC, and a phone asks for each one that it shows. */
const photos = (content) => parts(content).flatMap((c) => (c?.type === 'image' && c.attachment ? [c.attachment] : []))
// A message of the person: its words, how wide and high each photo is, how many other files hang on it, and the number under
// which the phone sent it.
const letter = ({ content, source } = {}) => {
  const sizes = photos(content).map((a) => [a.width, a.height]), files = parts(content).filter((c) => c?.type !== 'text').length - sizes.length
  return { text: words(content, '\n'), ...(sizes.length && { photos: sizes }), ...(files && { files }), ...(source?.rpcId && { req: String(source.rpcId) }) }
}
// The name of a step. A model may use the same number for a call again and again, so the place in the chat belongs to it.
const place = (at, call) => 't' + at.turn + '.' + at.step + '.' + call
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
    // What was written while a job runs lies in two lists of the engine. taken: what it has picked up, but not begun yet.
    this.lists = { 'next-step': [], 'next-turn': [] }
    this.taken = []
    this.runs = false
    // The steps that somebody was asked about, by the name of the question.
    this.asked = new Map()
  }
  /** The messages that wait. on: the PC has picked this one up, or does it in a moment. */
  waits() {
    return [...this.taken, ...this.lists['next-step'], ...this.lists['next-turn']].filter(({ m }) => m?.source?.kind === 'user').map(({ m, on }) => ({ id: String(m.id), ...letter(m), ...(on && { on: true }) }))
  }
  moved(change) {
    const before = JSON.stringify(this.waits())
    change()
    const items = this.waits()
    return JSON.stringify(items) === before ? [] : [{ t: 'waits', items }]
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
      return [{ t: 'add', item: { k: 'you', id: 'u' + seq, at: time, ...letter(data) } }, ...this.moved(() => (this.taken = this.taken.filter(({ m }) => m.id !== data.id)))]
    }
    if (type === 'agent/inbox/spliced') {
      const list = Object.hasOwn(this.lists, data.target) && this.lists[data.target]
      return !list ? [] : this.moved(() => {
        const came = (Array.isArray(data.inserted) ? data.inserted : []).map((m) => ({ m, on: data.target === 'next-step' || !this.runs })), ids = came.map(({ m }) => m?.id)
        const out = list.splice(data.start, data.removedCount || 0, ...came)
        this.taken = this.taken.filter(({ m }) => !ids.includes(m.id))
        if (data.outcome !== 'canceled') this.taken.push(...out.map(({ m }) => ({ m, on: true })))
      })
    }
    if (type === 'assistant/message') {
      const id = 'a' + data.turn + '.' + data.step, text = words(data.message?.content, '\n\n'), shown = this.live?.id === id && this.live.text
      if (this.live?.id === id) this.live.text = false
      return text.trim() ? [{ t: 'add', item: { k: 'say', id, at: time, text } }] : shown ? [{ t: 'drop', id }] : []
    }
    if (type === 'tool/call') return [this.begin(place(data, data.callId), time, data.name, data.arguments)]
    if (type === 'tool/result') {
      const id = place(data, data.message?.toolCallId), s = this.steps.get(id)
      if (!s) return []
      this.steps.delete(id)
      return [{ t: 'add', item: { k: 'step', id, at: s.at, ...step(s.name, s.args, UNDONE.get(data.error?.code) || (data.error || data.message?.isError ? 'bad' : 'ok'), words(data.message?.content, '\n')) } }]
    }
    if (type === 'approval/asked') {
      this.asked.set(data.id, [...this.steps.keys()].findLast((id) => id.endsWith('.' + data.callId)))
      return []
    }
    if (type === 'approval/decided') {
      const step = this.asked.get(data.id), yes = data.outcome === 'allowed-once'
      this.asked.delete(data.id)
      return step && (yes || data.outcome === 'rejected') ? [{ t: 'told', step, yes }] : []
    }
    if (type === 'turn/start') {
      this.runs = true
      return [{ t: 'run', on: true }]
    }
    if (type === 'turn/end') {
      const why = ENDS[data.reason?.error?.code] || ENDS[data.reason?.kind]
      this.runs = false
      // After a stop the engine keeps what waits until somebody writes again.
      const waits = this.moved(() => { this.taken = []; for (const list of Object.values(this.lists)) for (const x of list) x.on = false })
      return [...this.leave(), ...(why ? [{ t: 'add', item: { k: 'end', id: 'e' + seq, at: time, text: why } }] : []), ...waits, { t: 'run', on: false }]
    }
    // A long chat is summed up before the model goes on. That takes a while, so the phone says it.
    if (SUMS.test(type)) return [{ t: 'now', what: type === 'compaction/start' ? 'sum' : '' }]
    if (type === 'session/title') return typeof data.title === 'string' ? [{ t: 'title', title: data.title.slice(0, 200) }] : []
    if (type === 'permission/preset') return [{ t: 'mode', mode: mode(data.preset) }]
    return []
  }
  /** The answer while it is being written. It is a draft: the record that follows takes its place, or it goes away. */
  draft(frame) {
    if (frame?.type === 'start') {
      this.live = { attempt: frame.attemptId, id: 'a' + frame.turn + '.' + frame.step, at: { turn: frame.turn, step: frame.step }, text: false, steps: [], block: -1 }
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
    const id = place(live.at, c.id)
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
    let now = running && records.findLast((r) => r.event?.type === 'turn/start' || SUMS.test(r.event?.type))?.event.type === 'compaction/start' ? 'sum' : ''
    if (active) {
      const feed = (c) => { const list = this.chunk(c); for (const m of list) if (m.t === 'now') now = m.what; take(list) }
      now = this.draft({ type: 'start', ...active })[0].what
      for (const s of active.stream || []) {
        if (s?.type === 'chunk') feed(s.chunk)
        else if (s?.type === 'text-chunks') feed({ type: 'text-delta', index: s.index, text: (s.texts || []).join('') })
        else if (s?.type === 'tool-call-chunks') feed({ type: 'tool-call-delta', index: s.index, id: s.id, name: s.name, argumentsDelta: (s.args || []).join('') })
      }
    }
    const v = projections?.values || {}, ids = new Set()
    if (!running) take(this.leave())
    for (const k of Object.keys(this.lists)) this.lists[k] = (Array.isArray(v.inbox?.[k]) ? v.inbox[k] : []).map((m) => { ids.add(m?.id); return { m, on: running && k === 'next-step' } })
    this.taken = running ? this.taken.filter(({ m }) => !ids.has(m.id)) : []
    this.runs = running
    const waits = this.waits()
    return { t: 'open', title: typeof v.title === 'string' ? v.title.slice(0, 200) : '', mode: mode(v.permissions?.currentValue), run: running, now, ...(waits.length && { waits }), ...page(items, records, hasMore) }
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
module.exports = { Story, mode, step, names, place, photos, MODES }
