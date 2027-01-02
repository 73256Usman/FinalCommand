'use strict'
// Validate before releasing the first tool byte. A broken generation has no effects.
// The normal dispatcher remains responsible for every permission and action.
const { StringDecoder } = require('node:string_decoder')
const { malformed, unleak } = require('./tool-safety.cjs')
const args = require('./tool-args.cjs')
function fits(v, s, depth = 0) {
  if (!s || depth > 12) return true
  if (Array.isArray(s.enum) && !s.enum.includes(v)) return false
  if (s.type) {
    const t = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v
    const allowed = [s.type].flat()
    if (!allowed.includes(t) && !(allowed.includes('integer') && Number.isSafeInteger(v))) return false
  }
  if (Array.isArray(v)) return v.every((item) => fits(item, s.items, depth + 1))
  if (v && typeof v === 'object') {
    if (Array.isArray(s.required) && s.required.some((k) => !Object.hasOwn(v, k))) return false
    for (const key of Object.keys(v)) {
      if (key === '__proto__') return false
      if (s.properties && Object.hasOwn(s.properties, key)) {
        if (!fits(v[key], s.properties[key], depth + 1)) return false
      } else if (s.additionalProperties === false) return false
    }
  }
  return typeof v !== 'number' || Number.isFinite(v)
}
// Options, numbers and files, and at the end one word that belongs to an option.
const LISTED = /^(?:(?:-[\w.=-]+|\d+(?:\.\d+)?|[\p{L}\d_][\p{L}\d_-]*\.[a-z]\w{0,5})(?:\s+|$))+(?:(?<=(?:^|\s)-[\w-]+\s+)[\p{L}\d_]+)?$/iu
// Safe scalar/array coercion for minor local-model type slips (e.g. "443" -> 443, "true" -> true, "-v" -> ["-v"]).
// Applies across ALL native tools, MCP servers, and plugins before schema validation and dispatch.
function coerceToSchema(v, s, depth = 0) {
  if (!s || depth > 8 || v === null || v === undefined) return v
  const allowed = s.type ? [s.type].flat() : []
  if ((allowed.includes('number') || allowed.includes('integer')) && typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
    const n = Number(v.trim())
    if (Number.isFinite(n) && (!allowed.includes('integer') || allowed.includes('number') || Number.isSafeInteger(n))) return n
  }
  if (allowed.includes('boolean') && typeof v === 'string') {
    if (v.trim().toLowerCase() === 'true') return true
    if (v.trim().toLowerCase() === 'false') return false
  }
  if (allowed.includes('array') && typeof v === 'string') {
    const t = v.trim()
    if (t.startsWith('[') && t.endsWith(']')) {
      try {
        const parsed = JSON.parse(t)
        if (Array.isArray(parsed)) return parsed
      } catch {}
    }
    // "-v in.csv out.csv" is a list. "My Files/in put.csv" may be one name, so the model is asked for a list.
    if (s.items?.type === 'string' && t && (!/[\s"']/.test(t) || LISTED.test(t))) return t.split(/\s+/)
  }
  // A table of names and values that came as text, such as the fields of a form.
  if (allowed.includes('object') && !allowed.includes('string') && typeof v === 'string' && /^\s*\{[\s\S]*\}\s*$/.test(v)) try { v = JSON.parse(v) } catch {}
  if (Array.isArray(v) && s.items) return v.map((item) => coerceToSchema(item, s.items, depth + 1))
  if (v && typeof v === 'object' && !Array.isArray(v) && s.properties) {
    const out = { ...v }
    for (const key of Object.keys(out)) {
      const types = [s.properties[key]?.type].flat()
      if (out[key] === null && types[0] && !types.includes('null') && !(s.required || []).includes(key)) delete out[key]
      // 1.50 was already read as 1.5, so only whole numbers are taken as text.
      else if (Number.isSafeInteger(out[key]) && types.join() === 'string') out[key] = String(out[key])
      else if (Object.hasOwn(s.properties, key)) out[key] = coerceToSchema(out[key], s.properties[key], depth + 1)
    }
    return out
  }
  return v
}
function validate(call, tools, leaked = []) {
  if (
    !call?.id ||
    typeof call.id !== 'string' ||
    call.id.length > 256 ||
    (call.type && call.type !== 'function')
  )
    return 'invalid identity'
  const fn = call.function
  const tool = tools.find((t) => t.function?.name === fn?.name)
  if (!tool || typeof fn.name !== 'string' || !fn.name) return 'unavailable tool'
  if (typeof fn.arguments !== 'string' || fn.arguments.length > 524288) return 'invalid arguments'
  let value
  try {
    value = JSON.parse(fn.arguments)
  } catch {
    return 'invalid JSON'
  }
  if (!value || Array.isArray(value) || typeof value !== 'object') return 'expected an object'
  // A second call that leaked into the text ends the first one there. The leaked call does not run.
  const clean = unleak(value)
  if (clean) {
    leaked.push(clean.leaked)
    value = clean.value
    fn.arguments = JSON.stringify(value)
  }
  const textWrite = ['write', 'edit', 'run_python', 'pwsh', 'bash'].includes(fn.name)
  if (
    malformed(value) ||
    (!textWrite && Object.values(value).some((x) => typeof x === 'string' && /<\/?tool_call>\s*<function=/.test(x)))
  )
    return 'multiple actions'
  if (!fits(value, tool.function.parameters)) {
    const coerced = coerceToSchema(args.rename(value, tool.function.parameters), tool.function.parameters)
    if (fits(coerced, tool.function.parameters)) {
      fn.arguments = JSON.stringify(coerced)
      return ''
    }
    return 'invalid parameters'
  }
  return ''
}
const UNRUN = 'This is not finished. The model only wrote a script here, and it did not run in this step. Check which files are there already, then send "continue" to go on.'
const parallelSafe = new Set([
  'read', 'glob', 'grep', 'read_image', 'search_sources', 'github_repository',
  'code_symbols', 'find_reference', 'file_identity', 'log_profile', 'data_profile',
  'inspect_table', 'read_document', 'memory_search', 'list_agents',
  'repo_map', 'this_pc', 'sec_lab', 'net_recon', 'research_web', 'git_ops',
])
const fileChange = new Set(['write', 'edit'])
// The engine runs a batch in the order given and never overlaps changes. Lookups and
// file changes can therefore run together. A command, script or other action ends the
// batch, because the model must see its result before it decides on the next one.
const gitLookups = new Set(['auth_status', 'status', 'diff', 'log', 'repo_list', 'repo_view', 'pr_list', 'pr_view', 'issue_list'])
function lookupOnly(call) {
  const name = call.function?.name
  if (name !== 'git_ops') return parallelSafe.has(name)
  try {
    return gitLookups.has(String(JSON.parse(call.function.arguments).action).trim().toLowerCase())
  } catch {
    return false
  }
}
function batchOf(calls) {
  const batch = []
  for (const call of calls.slice(0, 8)) {
    batch.push(call)
    if (!lookupOnly(call) && !fileChange.has(call.function?.name)) break
  }
  return batch
}
function encode(p) {
  return 'data: ' + JSON.stringify(p) + '\n\n'
}
const done = 'data: [DONE]\n\n'
// Nothing of such a reply can be trusted, so the model starts this step again with any tool.
// The way out of these is mostly another tool, so the next request may use any of them.
const OPEN = new Set(['duplicate file change', 'undoes a correction', 'unchanged failed command', 'forbidden address', 'paused tool'])
const FRESH = new Set(['conflicting calls', 'missing tool request', 'legacy tool call', 'oversize tool request', 'endless tool request', 'unavailable tool', 'invalid identity'])
// What the end check asked for may be several steps, such as seven pictures to look at. All that may run together are taken.
function several(calls, fit) {
  const batch = batchOf(calls || []), bad = batch.findIndex((c, i) => !fit(c) || batch.slice(0, i).some((x) => x.id === c.id))
  return bad < 0 ? batch : batch.slice(0, bad)
}
// A second reply comes behind words that stand on the screen already. Seen with the model of the setup: it had told what the notes say, wanted to read them once more, was
// turned down and told the same again, so one line held it twice, and the voice read it aloud three times. What stands there is left out, and what is new begins a paragraph.
// Only behind "Let me look once more." it goes on in the same one, because that is the paragraph that the voice tells.
const SOON = /^(?:(?:ok(?:ay)?|sure|certainly|of course|right|now|first|next|wait)\b[\s,.!]*)*(?:let me|let['\u2019]s|i(?:['\u2019]ll| will| need to| should| have to| am going to|['\u2019]m going to))\b[^.!?\n]*[.!\u2026]*$/i, ITEMS = /^\s*(?:[-*+\u2022#|>]|\d+[.)]|```)/
function sentencesOf(text) {
  const ends = [...text.matchAll(/[.!?\u2026]+["'*_)\u201d]*(?=\s|$)|\n/g)].map((m) => m.index + m[0].length)
  return [...ends, text.length].map((to, i) => ({ to, said: text.slice(ends[i - 1] || 0, to).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() })).filter((x) => x.said)
}
function behind(shown, more) {
  const had = sentencesOf(shown), next = sentencesOf(more)
  if (!had.length || !next.length) return more
  let from = 0
  for (let i = 0; i < had.length; i++) { let n = 0; while (n < next.length && had[i + n]?.said === next[n].said) n++; if (n) from = Math.max(from, next[n - 1].to) }
  const rest = more.slice(from).trimStart()
  return rest && (SOON.test(shown.trim()) && !ITEMS.test(rest) ? ' ' : '\n\n') + rest
}
async function* gate(
  incoming,
  { tools = [], enough, again, insist, current, retry, seen, record, reuse, rescue, codeExecGuard, truthVerify, verified = '', onlyCode = () => false, required = false, replay = () => false, stalled = () => false, expand, undoes = () => false, instead, tagged, cut, before, permits: inScope = () => true, forbids = () => '', once = () => true, fine = () => false, why = () => '', paused = () => '', unchanged = () => '', unread, standing = () => '', locate, onUsage, onSkipped, stuck, inWords },
) {
  const output = require('./answer-boundary.cjs')
  const permits = (call) => !forbids(call) && !paused(call) && inScope(call)
  // A call that only names changes to the last script becomes the complete script, before anything looks at it.
  const check = (call, list, leaked) => validate(call, list, leaked) || (expand?.(call), '')
  const inspect = output.inspector()
  let early = 0
  let held = [], prose = false, proseText = '', blocked = false, deferredTerminal = null, deferredUsage = null
  const dec = new StringDecoder('utf8')
  let pending = '',
    observed = false,
    terminal = '',
    closed = false,
    first,
    reason = '',
    count = 0,
    grown = 0,
    endless,
    plain = '',
    callMap = new Map(),
    more = [],
    usage
  // Keep words and reasoning responsive. Once a tool begins, hold the rest
  // until the complete request has a valid end, JSON arguments and known schema.
  async function* lines() {
    for await (const chunk of incoming) {
      pending += dec.write(Buffer.from(chunk))
      if (pending.length > 4000000) throw Error('Unexpectedly large server event.')
      let at
      while ((at = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, at).replace(/\r$/, '')
        pending = pending.slice(at + 1)
        yield line
      }
    }
    pending += dec.end()
    if (pending.trim()) yield pending
  }
  for await (const line of lines()) {
    if (!line.trim() || line.startsWith(':')) continue
    if (!line.startsWith('data:')) {
      reason = 'invalid server event'
      continue
    }
    const data = line.slice(5).trim()
    if (data === '[DONE]') {
      closed = true
      break
    }
    let packet
    try {
      packet = JSON.parse(data)
    } catch {
      reason = 'invalid server event'
      continue
    }
    if (!packet || typeof packet !== 'object' || packet.error)
      throw Error('Model stream failed. No pending tool was dispatched.')
    if (!first)
      first = { id: packet.id, created: packet.created, object: 'chat.completion.chunk', model: packet.model }
    if (packet.usage) usage = packet.usage
    const list = packet.choices || []
    if (list.length > 1 || (list.length && list[0].index !== undefined && list[0].index !== 0))
      reason = 'unexpected choices'
    const c = list[0],
      delta = c?.delta
    const fragments = delta?.tool_calls
    let wait = false
    if (delta?.content != null && !reason) {
      const verdict = typeof delta.content === 'string' ? inspect.push(delta.content) : 'block'
      wait = verdict === 'hold'
      if (verdict === 'block') {
        reason = 'text protocol'
        blocked = true
        held = []
      }
    }
    if (delta?.function_call) {
      observed = true
      reason = 'legacy tool call'
    }
    if (fragments && (!Array.isArray(fragments) || fragments.length)) {
      observed = true
      if (terminal || !Array.isArray(fragments)) reason = 'conflicting calls'
      else {
        for (const piece of fragments) {
          const fn = piece?.function
          const idx = piece?.index ?? 0
          if (!piece || !Number.isInteger(idx) || idx < 0 || idx > 255 || (piece.type && piece.type !== 'function') || !fn) {
            reason = 'conflicting calls'
            break
          }
          // Twenty lookups in one reply are fine. The first ones run, the others are asked for again.
          if (idx > 15) {
            if (fn.name && more.length < 240) more.push(fn.name)
            continue
          }
          let entry = callMap.get(idx)
          if (!entry) {
            entry = { id: '', type: 'function', function: { name: '', arguments: '' } }
            callMap.set(idx, entry)
          }
          if (piece.id && entry.id && piece.id !== entry.id) reason = 'conflicting calls'
          if (piece.id) entry.id = piece.id
          if (fn.name) {
            if (entry.function.name && fn.name !== entry.function.name) reason = 'conflicting calls'
            entry.function.name = fn.name
          }
          if (fn.arguments != null) {
            if (typeof fn.arguments !== 'string') reason = 'invalid arguments'
            else {
              entry.function.arguments += fn.arguments
              // Looked at now and then, or a long file would take its time.
              if (stuck && (grown += fn.arguments.length) >= 256 && ((grown = 0), stuck(entry.function.arguments, entry.function.name))) {
                endless = idx
                break
              }
            }
          }
        }
      }
    }
    // Nobody waits for the limit of a reply. Calls that were written whole before this one can still run.
    if (endless !== undefined) {
      closed = true
      if (!reason && callMap.size > 1) {
        more.push(callMap.get(endless).function.name)
        callMap.delete(endless)
        terminal = 'tool_calls'
      } else reason ||= 'endless tool request'
      break
    }
    // A page typed by hand where one call makes it whole. It is stopped at its first words, and the call is asked for.
    if (instead && insist && !reason && callMap.size === 1 && instead(callMap.values().next().value.function)) {
      reason = 'required tool missing'
      blocked = true
      closed = true
      break
    }
    // A Word file typed as tags is stopped at its first words, too, and its text is asked for.
    if (tagged && retry && observed && !reason && !terminal && callMap.size === 1 && (plain = tagged(callMap.values().next().value.function))) {
      reason = 'tags for a document'
      closed = true
      break
    }
    if (c?.finish_reason) terminal = c.finish_reason
    if (required && !observed && !reason && terminal) {
      reason = 'required tool missing'
      blocked = true
    }
    if (required && !observed && !reason && delta?.content) {
      // An answer without the needed look. It could never end, so it is stopped here and the call is asked for again.
      early += delta.content.length
      if (insist && early > require('./required-call.cjs').PATIENCE) {
        reason = 'required tool missing'
        blocked = true
        closed = true
        break
      }
      continue
    }
    if (!observed && !reason && terminal &&
        (terminal === 'tool_calls' || terminal === 'function_call' ||
         (!prose && !delta?.content?.trim() && !held.some(x => x.choices?.[0]?.delta?.content?.trim())))) {
      reason = terminal === 'length' ? 'token limit reached' : 'missing answer'
      blocked = true
    }
    if (!observed && !reason) {
      if (delta?.reasoning_content && !delta?.content && !terminal) {
        yield encode(packet)
        continue
      }
      if (wait || (held.length && !delta?.content && !terminal)) {
        held.push(packet)
        if (held.length > 8192) reason = 'invalid server event'
        continue
      }
      if (verified && !tools.length && !prose) {
        const firstText = [...held,packet].find(h => h.choices?.[0]?.delta?.content?.trim())
        if (firstText) firstText.choices[0].delta.content = verified + '\n\n' + firstText.choices[0].delta.content
      }
      for (const h of held) {
        const hc = h.choices?.[0]?.delta?.content
        if (typeof hc === 'string') proseText += hc
        if (hc?.trim()) prose = true
        yield encode(h)
      }
      held = []
      if (typeof delta?.content === 'string') proseText += delta.content
      if (delta?.content?.trim()) prose = true
      if (c?.finish_reason && (codeExecGuard || truthVerify)) {
        if (delta?.content || delta?.reasoning_content) {
          yield encode({ ...packet, choices: [{ ...c, finish_reason: null }] })
        }
        deferredTerminal = packet
        continue
      }
      if (deferredTerminal && !c && packet.usage) {
        deferredUsage = packet
        continue
      }
      yield encode(packet)
      continue
    }
    count += (delta?.content?.length || 0) + (Array.isArray(fragments) ? fragments.reduce((n, f) => n + (f?.function?.arguments?.length || 0), 0) : 0)
    if (count > 4000000) {
      reason = 'oversize tool request'
      break
    }
  }
  const reply = (delta, finish_reason = null) =>
    encode({ ...first, choices: [{ index: 0, delta, finish_reason }] })
  const emit = async function* (delta, finish, u) {
    if (u) onUsage?.(u)
    // Every call leaves through here. For somebody who listens, a question of the model becomes the end of the reply.
    const other = delta.tool_calls && inWords?.(delta.tool_calls, proseText)
    if (typeof delta.content === 'string') delta = { ...delta, content: behind(proseText, delta.content) }
    if (typeof other === 'string') [delta, finish] = [{ content: other }, 'stop']
    else if (other) delta = { tool_calls: other }
    if (delta.tool_calls) await before?.(delta.tool_calls)
    yield reply(delta)
    yield reply({}, finish)
    if (u) yield encode({ ...first, choices: [], usage: output.inChat(u) })
    yield done
  }
  if (!observed && !reason && (!closed || !terminal)) {
    if (rescue) throw Error('The local model stream ended early. Check the partial response before continuing.')
    for (const h of held) yield encode(h)
  }
  if (!observed && !reason) {
    if (closed && proseText && codeExecGuard && current()) {
      let guarded
      try { guarded = await codeExecGuard(proseText) } catch {}
      const gCalls = ['tool_calls', 'stop'].includes(guarded?.choices?.[0]?.finish_reason)
        ? several(guarded.choices[0].message?.tool_calls, (c) => !seen?.has(c.id) && !check(c, tools) && !replay(c) && permits(c)) : []
      if (current() && gCalls.length) {
        gCalls.forEach((c) => locate?.(c))
        record?.('code_exec_guarded')
        yield* emit({ tool_calls: gCalls.map((c, index) => ({ ...c, index })) }, 'tool_calls', output.totals(usage, guarded.usage))
        return
      }
      if (guarded?.usage) usage = output.totals(usage, guarded.usage)
    }
    if (closed && proseText && truthVerify) {
      let warn = ''
      try { warn = truthVerify(proseText) || '' } catch {}
      if (warn) yield reply({ content: warn })
    }
    if (deferredTerminal) {
      yield encode({ ...deferredTerminal, choices: [{ ...deferredTerminal.choices[0], delta: {} }] })
    }
    if (deferredUsage) yield encode(deferredUsage)
    if (usage) onUsage?.(usage)
    if (closed) yield done
    return
  }
  if (!current()) throw Error('Tool request ended before dispatch.')
  if (blocked && closed) {
    record?.('blocked', reason)
    let replacement
    const fit = (call) => call && current() && !seen?.has(call.id) && !check(call, tools) && !replay(call) && permits(call) && !stalled(call) && !undoes(call)
    if (insist && reason === 'required tool missing' && current()) {
      let made
      try { made = await insist() } catch {}
      const call = made?.choices?.[0]?.message?.tool_calls?.[0]
      if (call && current() && !seen?.has(call.id) && !check(call, tools) && !replay(call) && permits(call) && !stalled(call)) {
        locate?.(call)
        record?.('insisted')
        yield* emit({ tool_calls: [{ ...call, index: 0 }] }, 'tool_calls', output.totals(usage, made.usage))
        return
      }
      if (made?.usage) usage = output.totals(usage, made.usage)
    }
    if (again && (/^(?:missing answer|text protocol)$/.test(reason) || (reason === 'token limit reached' && tools.length))) {
      let made
      try { made = await again() } catch {}
      const said = made?.choices?.[0]?.finish_reason === 'stop' ? String(made.choices[0].message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim() : ''
      if (made?.usage) usage = output.totals(usage, made.usage)
      if (!current()) throw Error('The request ended before recovery.')
      const next = several(made?.choices?.[0]?.message?.tool_calls, fit)
      if (next.length) {
        next.forEach((c) => locate?.(c))
        record?.('resumed')
        yield* emit({ tool_calls: next.map((c, index) => ({ ...c, index })) }, 'tool_calls', usage)
        return
      }
      if (said && !prose && !output.invalid(said)) replacement = { text: said }
    }
    if (!replacement?.text && rescue && !prose && !observed && reason !== 'token limit reached') {
      try { replacement = await rescue() } catch {}
      if (!current()) throw Error('The request ended before recovery.')
    }
    // An answer that was only asked for because a reply broke off still has to pass the check at the end of a job.
    if (replacement?.text && codeExecGuard && current()) {
      let guarded
      try { guarded = await codeExecGuard(replacement.text) } catch {}
      const next = several(guarded?.choices?.[0]?.message?.tool_calls, fit)
      if (guarded?.usage) usage = output.totals(usage, guarded.usage)
      if (next.length) {
        next.forEach((c) => locate?.(c))
        record?.('code_exec_guarded')
        yield* emit({ tool_calls: next.map((c, index) => ({ ...c, index })) }, 'tool_calls', output.totals(usage, replacement.usage))
        return
      }
    }
    const bare = replacement?.text && onlyCode(replacement.text)
    if (bare) replacement = { usage: replacement.usage }
    record?.(replacement?.text ? 'recovered' : 'stopped')
    const notice = bare ? UNRUN : reason === 'required tool missing'
      ? 'The model did not request the required tool. This step was not completed.'
      : reason === 'token limit reached'
        ? 'Reached the output token limit during reasoning. Increase Max tokens or lower Reasoning level and send "continue" to resume.'
        : 'The model returned an invalid response. No action ran from that response. Check the earlier tool results before continuing.'
    // An answer that came on the second try is compared with the files like any other.
    let warn = ''
    if (replacement?.text) try { warn = truthVerify?.(replacement.text) || '' } catch {}
    yield* emit({ content: replacement?.text ? replacement.text + warn : (prose ? '\n\n' : '') + notice + unchanged() },
      'stop', output.totals(usage, replacement?.usage))
    return
  }
  const calls = [...callMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
  // The limit of a reply cut a long text off. What came of it is saved, and the model hears that the rest is missing.
  const part = !reason && closed && terminal === 'length' && calls.length === 1 && !more.length && cut?.(calls[0])
  if (part) (calls[0] = part), (terminal = 'tool_calls')
  const call = calls[0] || null
  let batch = batchOf(calls)
  if (!reason && closed && ['tool_calls', 'stop'].includes(terminal) && enough?.(batch, proseText)) {
    record?.('enough')
    let guarded
    if (codeExecGuard) try { guarded = await codeExecGuard(proseText) } catch {}
    if (!current()) throw Error('The request ended before its last step.')
    const next = several(guarded?.choices?.[0]?.message?.tool_calls, (c) => !seen?.has(c.id) && !check(c, tools) && !replay(c) && permits(c))
    if (guarded?.usage) usage = output.totals(usage, guarded.usage)
    if (next.length) {
      next.forEach((c) => locate?.(c))
      yield* emit({ tool_calls: next.map((c, index) => ({ ...c, index })) }, 'tool_calls', usage)
    } else yield* emit({}, 'stop', usage)
    return
  }
  const leaked = []
  // Conflicting or malformed data is never repaired, even when the reply also ended early.
  if (reason) batch = []
  else if (!closed || !terminal || !['tool_calls', 'stop'].includes(terminal)) reason = 'interrupted tool request'
  else if (!batch.length) reason = 'missing tool request'
  else {
    const ids = new Set(), asked = new Set()
    for (const [at, item] of batch.entries()) {
      const invalid = check(item, tools, leaked)
      if (!invalid) locate?.(item)
      const same = item.function.name + '\n' + item.function.arguments
      const problem =
        seen?.has(item.id) ? 'replayed tool request'
        : ids.has(item.id) ? 'conflicting calls'
        : invalid ||
          (forbids(item) ? 'forbidden address'
          : paused(item) ? 'paused tool'
          : replay(item) || (asked.has(same) && fileChange.has(item.function.name)) ? 'duplicate file change'
          : undoes(item) ? 'undoes a correction'
          : !permits(item) ? 'unverified scope'
          : stalled(item) ? 'unchanged failed command' : '')
      if (problem) {
        // Keep the valid calls before this one. The model is told which ones did not run.
        if (at) batch = batch.slice(0, at)
        else reason = problem
        break
      }
      ids.add(item.id)
      asked.add(same)
    }
  }
  if (!reason && reuse && batch.length === 1) {
    const prior = await reuse(batch[0])
    if (prior) {
      if (!current()) throw Error('Request ended before the earlier result could be used.')
      record?.('reused')
      const totals = output.totals(usage, prior.usage)
      yield* emit({ content: prior.text }, 'stop', totals)
      return
    }
  }
  if (!reason) {
    record?.('verified')
    const waiting = [...leaked, ...calls.slice(batch.length).map((c) => c.function?.name || 'unknown'), ...more]
    if (waiting.length) onSkipped?.(waiting)
    yield* emit({ tool_calls: batch.map((item, idx) => ({ ...item, index: idx })) }, 'tool_calls', usage)
    return
  }
  record?.('blocked', `${call?.function?.name || 'no tool'}: ${reason}`)
  if (
    retry &&
    [
      'invalid arguments',
      'invalid JSON',
      'expected an object',
      'multiple actions',
      'invalid parameters',
      'interrupted tool request',
      'duplicate file change',
      'undoes a correction',
      'unchanged failed command',
      'forbidden address',
      'paused tool',
      'conflicting calls',
      'replayed tool request',
      'missing tool request',
      'legacy tool call',
      'oversize tool request',
      'endless tool request',
      'unavailable tool',
      'invalid identity',
      'tags for a document',
    ].includes(reason) &&
    (tools.some((t) => t.function?.name === call?.function?.name) || (tools.length && !['invalid parameters', 'expected an object', 'invalid JSON', 'invalid arguments'].includes(reason)))
  ) {
    const free = FRESH.has(reason) || OPEN.has(reason)
    // Asked once and no more: each time the engine gets the whole chat again, and with two of them one step cost three times its chat (issue 410).
    // The model has just written this very call, and at the same temperature it does so again. In each recorded case only the higher one helped.
    const warm = OPEN.has(reason) || reason === 'endless tool request'
    let result
    try {
      const detail = reason === 'duplicate file change'
        ? 'That exact change was already made earlier in this turn. Do not repeat it. Make the next change that is still needed, or finish with the answer.'
        : reason === 'unchanged failed command'
        ? why(call) || 'That exact step already ran, and nothing has changed since, so it would bring the same result. Read that result above, then write the step in a different way, use another tool, or go on with the next part of the request.'
        : reason === 'forbidden address'
        ? `The person said that ${forbids(call)} must not be opened, so it was not opened. Its owner would see the visit. Judge the address by its text and by what the person wrote, say that you did not open it, and answer now.`
        : reason === 'paused tool'
        ? paused(call)
        : reason === 'undoes a correction'
        ? 'That would undo a change that the request needs. Keep the file as it is now and finish with a short answer in text.'
        : reason === 'unavailable tool'
        ? `There is no tool named ${String(call?.function?.name).slice(0, 60)} here. Your tools are: ${tools.map((t) => t.function?.name).join(', ')}.`
        : reason === 'replayed tool request'
        ? 'That request already ran. Use its result above and go on with the next step.'
        : reason === 'endless tool request'
        ? 'The same text came again and again without an end, so it was stopped and nothing was saved. If the request wants that many equal rows or lines, make them with a loop in run_python. If not, write each of them once.'
        : plain
        ? plain
        : terminal === 'length'
        ? (/^(?:write|edit)$/.test(call?.function?.name) ? 'The text was too long for one reply. Write only the first part of the file now, at most half as long, and add the rest with edit in the next steps.'
          : 'It was too long for one reply. Make it at most half as long: do the first part now and the rest in the next steps.')
        : FRESH.has(reason)
        ? 'Ask for one tool at a time, with complete arguments.'
        : args.explain(call, tools)
      const known = tools.some((t) => t.function?.name === call?.function?.name)
      result = await retry(known && !free ? call.function.name : '', reason, detail, warm ? 1 : 0)
    } catch {}
    const retryMsg = result?.choices?.[0]?.message
    const retryCall = retryMsg?.tool_calls
    const less = result?.choices?.[0]?.finish_reason === 'length' && retryCall?.length === 1 && cut?.(retryCall[0])
    if (less) (retryCall[0] = less), (result.choices[0].finish_reason = 'tool_calls')
    if (
      current() &&
      result?.choices?.[0]?.finish_reason === 'tool_calls' &&
      retryCall?.length >= 1 &&
      // Now that the model sees all tools, it often looks at the file before it sends a failed edit again. Any other change of the tool is no correction.
      // What was too long is often done with another tool, in parts, and nothing of it has run so far.
      (retryCall[0]?.function?.name === call?.function?.name || free || plain || terminal === 'length' || (call?.function?.name === 'edit' && retryCall[0]?.function?.name === 'read')) &&
      !seen?.has(retryCall[0].id) &&
      !check(retryCall[0], tools) &&
      !replay(retryCall[0]) &&
      !stalled(retryCall[0]) &&
      !undoes(retryCall[0]) &&
      permits(retryCall[0])
    ) {
      locate?.(retryCall[0])
      record?.('corrected')
      const tokens = output.totals(usage, result.usage)
      yield* emit({ tool_calls: [{ ...retryCall[0], index: 0 }] }, 'tool_calls', tokens)
      return
    }
    if (
      current() &&
      result?.choices?.[0]?.finish_reason === 'stop' &&
      typeof retryMsg?.content === 'string' &&
      retryMsg.content.trim() &&
      !output.invalid(retryMsg.content)
    ) {
      // An answer instead of a blocked step passes the same checks as any other answer.
      const words = retryMsg.content.trim()
      let guarded, warn = ''
      try { guarded = codeExecGuard && (await codeExecGuard(words)) } catch {}
      if (!current()) throw Error('The request ended before recovery.')
      const next = several(guarded?.choices?.[0]?.message?.tool_calls, (c) => !seen?.has(c.id) && !check(c, tools) && !replay(c) && !stalled(c) && permits(c))
      const spent = output.totals(usage, guarded?.usage ? output.totals(result.usage, guarded.usage) : result.usage)
      if (next.length) {
        next.forEach((c) => locate?.(c))
        record?.('code_exec_guarded')
        yield* emit({ tool_calls: next.map((c, index) => ({ ...c, index })) }, 'tool_calls', spent)
        return
      }
      // Only a script again, and it may not run: the person gets what was done so far in words, never a wall of code.
      if (onlyCode(words)) {
        let made
        try { made = await rescue?.() } catch {}
        if (!current()) throw Error('The request ended before recovery.')
        const said = made?.text && !onlyCode(made.text) ? made.text : ''
        if (said) try { warn = truthVerify?.(said) || '' } catch {}
        record?.(said ? 'recovered' : 'stopped')
        yield* emit({ content: said ? said + warn : UNRUN }, 'stop', output.totals(spent, made?.usage))
        return
      }
      try { warn = truthVerify?.(words) || '' } catch {}
      record?.('recovered')
      yield* emit({ content: words + warn }, 'stop', spent)
      return
    }
    usage = output.totals(usage, result?.usage)
  }
  // The model insists on a change that is already saved, wants to take back a correction, makes a file that is already there, or changes one that this
  // job has not read. Show it the file, so that the job goes on from there.
  const blind = reason === 'unverified scope' && current() && unread?.(call)
  const target = blind || (/^(?:duplicate file change|undoes a correction)$/.test(reason) && current() && (() => { try { return JSON.parse(call.function.arguments).file_path } catch {} })()) ||
    (reason === 'unchanged failed command' && call && current() && !check(call, tools) && standing(call))
  if (target) {
    const look = { id: 'call_' + require('node:crypto').randomUUID().replaceAll('-', ''), type: 'function', function: { name: 'read', arguments: JSON.stringify({ file_path: target, ...(!blind && { limit: 40 }) }) } }
    if (!check(look, tools) && permits(look) && (reason === 'duplicate file change' || !stalled(look))) {
      record?.('looked')
      yield* emit({ tool_calls: [{ ...look, index: 0 }] }, 'tool_calls', usage)
      return
    }
  }
  record?.('stopped')
  // Asked for another way and none came. A long job does not end over this: the step runs once more, and only once.
  if (reason === 'unchanged failed command' && call && current() && stalled(call) === 'again' && !check(call, tools) && once(call)) {
    yield* emit({ tool_calls: [{ ...call, index: 0 }] }, 'tool_calls', usage)
    return
  }
  // Another look, the same entry or a script that had gone well was turned down, and the model wants nothing else. What was found and done so far is still worth an answer.
  const well = reason === 'unchanged failed command' && call && /^(?:run_python|pwsh|bash)$/.test(call.function.name) && fine(call)
  if (reason === 'paused tool' || well || (reason === 'unchanged failed command' && !/^(?:run_python|pwsh|bash|write|edit)$/.test(call?.function?.name))) {
    let made
    try { made = await rescue?.() } catch {}
    if (!current()) throw Error('The request ended before recovery.')
    let warn = ''
    if (made?.text && onlyCode(made.text)) made = { usage: made.usage }
    if (made?.text) try { warn = truthVerify?.(made.text) || '' } catch {}
    yield* emit({ content: made?.text ? made.text + warn : (well ? 'I stopped here, because the same step came again although it had already gone well. Its result stands above. If something is still missing, tell me what, or send "continue".' : 'I stopped here, because the same step came again and again without anything new. What I found and did so far stands above. Tell me what to do next, or send "continue".') + unchanged() }, 'stop', output.totals(usage, made?.usage))
    return
  }
  if (reason === 'unchanged failed command') {
    yield* emit({content:'The previous command failed. I stopped an identical retry before it ran. The task is incomplete. Review the command error above before continuing.' + unchanged()},'stop',usage)
    return
  }
  if (reason === 'forbidden address') {
    yield* emit({ content: 'I did not open that address, because you asked me not to.' }, 'stop', usage)
    return
  }
  if (reason === 'duplicate file change') {
    yield* emit(
      {
        content:
          'I stopped a duplicate file change. Check the last tool result and the saved file before retrying.',
      },
      'stop',
      usage,
    )
    return
  }
  if (reason === 'unverified scope') {
    yield* emit(
      {
        content:
          '\n\nI couldn’t confirm this change against the selected file. This request was stopped before dispatch. Review the current text and destination.',
      },
      'stop',
      usage,
    )
    return
  }
  yield* emit(
    {
      content: reason === 'endless tool request'
        ? '\n\nThe model wrote the same lines again and again, so this step was stopped before it ran, and nothing was saved from it. Ask for one part at a time.'
        : terminal === 'length'
        ? '\n\nThe text was too long for one reply, so nothing was saved from it. Ask for a shorter version or for one part at a time, or raise Max tokens in the settings.'
        : '\n\nFinalCommand stopped an incomplete or conflicting tool request before it ran. Check earlier results before continuing.',
    },
    'stop',
    usage,
  )
}
function correction(engine, body, turn, signal, current, room) {
  return async (name, reason, detail = '', go = 0) => {
    if (
      !turn ||
      (turn.correctedCount || 0) >= 3 ||
      (turn.correctedInAll || 0) >= 40 ||
      room < 140 ||
      !current() ||
      turn.userDenied ||
      turn.skippedQuestion ||
      turn.integrationIntent?.webCancelled ||
      signal.aborted
    )
      return
    const tool = body.tools.find((t) => t.function?.name === name)
    if (!tool && name) return
    turn.correctedCount = (turn.correctedCount || 0) + 1
    turn.correctedInAll = (turn.correctedInAll || 0) + 1
    const messages = [
      ...body.messages,
      {
        role: 'user',
        content:
          '<system-reminder>Your previous tool call (' +
          name +
          ') failed validation (' +
          reason +
          ') and did not run. ' +
          (detail ? detail + ' ' : '') +
          'Emit one valid function call matching its schema, or answer clearly in text if no tool is needed.</system-reminder>',
      },
    ]
    // All tools stay, although one is meant. With that one alone the engine read the chat from its first word, and again for the next step (issue 380).
    const request = {
      ...body,
      messages,
      tool_choice: 'auto',
      parallel_tool_calls: false,
      stream: false,
      // The same words at the same temperature give the same call again.
      temperature: go ? 0.8 : 0,
      chat_template_kwargs: { enable_thinking: false },
      reasoning_budget_tokens: 0,
    }
    delete request.stream_options
    return engine.json('/v1/chat/completions', request, signal)
  }
}
module.exports = { gate, validate, correction, lookupOnly }
