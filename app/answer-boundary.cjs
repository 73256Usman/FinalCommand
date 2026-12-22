'use strict'
// Provider protocol belongs only in a structured tool_calls delta. Never translate
// model text into an operation. Preserve examples quoted as Markdown, including fences.
const tags = ['<tool_call', '</tool_call', '<tool_calls', '<function=', '<parameter=', '<|tool_call', '<|python_tag|>', '<function_call', '<invoke ', '<antml:invoke', '<|im_start|>', '<|im_end|>']
const jsonCall = /^(?:\[\s*)?\{\s*"(?:tool_calls?|function_call)"\s*:\s*[\[{]|^(?:\[\s*)?\{\s*"name"\s*:\s*"[\w.:-]+"\s*,\s*"arguments"\s*:\s*\{/i
function inspector() {
  let line = '', fence = '', inline = false, sample = '', initial = true
  function push(piece) {
    for (const ch of piece) {
      if (ch === '\n') {
        if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
          const mark = line.trimStart()[0]
          if (fence === mark) fence = ''
          else if (!fence) fence = mark
        }
        inline = false
        line = ''
      } else {
        if (ch === '`') inline = !inline
        line = (line + ch).slice(-256)
      }
      if (fence || inline || /^\s*(?:~{3}|`{3}|>)/.test(line)) {
        initial = false
        sample = ''
        continue
      }
      if (initial) {
        sample += ch
        if (sample.length > 384 || !/^\s*(?:\[|\{|$)/.test(sample)) initial = false
        else if (jsonCall.test(sample.trimStart())) return 'block'
      }
      if (line.includes('<')) {
        const t = line.slice(line.lastIndexOf('<')).toLowerCase()
        if (tags.includes(t)) return 'block'
      }
    }
    if (initial && sample.trim() && !/"(?:content|result|message)"\s*:/.test(sample)) return 'hold'
    if (!fence && !inline && line.includes('<') && !/^\s*>/.test(line)) {
      const t = line.slice(line.lastIndexOf('<')).toLowerCase()
      if (tags.some((tag) => tag.startsWith(t))) return 'hold'
    }
    return 'pass'
  }
  return { push }
}
const invalid = (s) => typeof s !== 'string' || !s.trim() || inspector().push(s) === 'block'
function totals(a, b) {
  if (!a || !b) return a || b
  const amount = {}
  for (const k of ['prompt_tokens', 'completion_tokens', 'total_tokens'])
    amount[k] = (Number(a[k]) || 0) + (Number(b[k]) || 0)
  for (const group of ['prompt_tokens_details', 'completion_tokens_details']) {
    if (!a[group] && !b[group]) continue
    amount[group] = {}
    for (const k of Object.keys({ ...a[group], ...b[group] }))
      amount[group][k] = (Number(a[group]?.[k]) || 0) + (Number(b[group]?.[k]) || 0)
  }
  // The first reply is the chat itself. Checks beside it cost tokens, but they do not fill the chat.
  amount.chat_tokens = a.chat_tokens ?? (Number(a.prompt_tokens) || 0)
  return amount
}
// What the harness is told: how full the chat is. With the checks counted in, it clears a chat that is half empty.
function inChat(u) {
  if (u?.chat_tokens === undefined) return u
  const { chat_tokens, ...rest } = u, cached = rest.prompt_tokens_details?.cached_tokens
  return { ...rest, prompt_tokens: chat_tokens, total_tokens: chat_tokens + (Number(rest.completion_tokens) || 0), ...(cached && { prompt_tokens_details: { ...rest.prompt_tokens_details, cached_tokens: Math.min(cached, chat_tokens) } }) }
}
function rescue(engine, body, turn, signal, current, room) {
  // Only one answer attempt per top-level turn. No tools, no credentials,
  // no stale proposals, no follow-up on cancellation, no hidden retries.
  return async () => {
    if (!turn || turn.recovered || !current() || signal.aborted || room < 256 ||
        turn.skippedQuestion || turn.userDenied || turn.integrationIntent?.webCancelled ||
        turn.journal?.halt || body.messages.some(m => Array.isArray(m.content) &&
          m.content.some(p => p.type === 'image_url'))) return
    turn.recovered = true
    const messages = require('./turn-journal.cjs').answer(turn, true)
    if (!messages) return
    const reply = await engine.json('/v1/chat/completions', {
      model: body.model, messages, stream: false, temperature: 0,
      max_tokens: Math.min(640, room), cache_prompt: true,
      reasoning_budget_tokens: 0, chat_template_kwargs: { enable_thinking: false }
    }, signal)
    const part = reply?.choices?.[0], m = part?.message
    const ok = current() && !signal.aborted && part?.finish_reason === 'stop' &&
      !m?.tool_calls?.length && !m?.function_call && !invalid(m?.content) &&
      !/<\/?think>/i.test(m.content)
    return { usage: reply?.usage, text: ok ? m.content.trim() : '' }
  }
}
module.exports = { inspector, invalid, totals, inChat, rescue }
