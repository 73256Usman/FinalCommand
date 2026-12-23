'use strict'
// A step that needs a tool. The engine may not end such an answer without a call, so a model that starts
// with an answer from its head can never stop. Here the call is written in a form with no room for text.
const crypto = require('node:crypto')
const PATIENCE = 240 // A short "Let me look" is fine. More than this is an answer without the tool.

// Only what the engine can turn into a rule. Anything else is checked when the call is validated.
function simple(schema, depth = 0, name = '') {
  if (!schema || typeof schema !== 'object' || depth > 6) return {}
  const out = {}
  for (const k of ['type', 'enum', 'const', 'required', 'maxLength']) if (schema[k] !== undefined) out[k] = schema[k]
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, simple(v, depth + 1, k)]))
  if (schema.items) out.items = simple(schema.items, depth + 1)
  for (const k of ['anyOf', 'oneOf']) if (Array.isArray(schema[k])) out.anyOf = schema[k].map((v) => simple(v, depth + 1))
  if (out.properties) out.additionalProperties = false
  // Short fields cannot run on without end. Code and file content may be long.
  if (out.type === 'string' && !out.enum && !out.maxLength && !/^(?:code|content|script|text|new_string|old_string)$/.test(name)) out.maxLength = 400
  return out
}
const only = (name) => (name ? ` Use the tool ${name} for it.` : '')
const REMIND = 'This step needs a tool before any answer. You have not seen the needed facts yet, so do not answer and do not guess. Make the tool call now that finds out or does what the user asked for.'
// Asks once more in the model's own form and stops reading as soon as it writes an answer instead of a call.
async function again(engine, request, signal, max, prefer) {
  const stop = new AbortController()
  const res = await fetch(engine.url + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + engine.key },
    body: JSON.stringify({
      ...request, stream: true, stream_options: { include_usage: true }, temperature: 0, max_tokens: max, tool_choice: 'required', parallel_tool_calls: false,
      messages: [...request.messages, { role: 'user', content: '<system-reminder>' + REMIND + only(prefer) + '</system-reminder>' }],
      chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
    }),
    signal: AbortSignal.any([signal, stop.signal]),
  })
  if (!res.ok) return
  const call = { id: '', type: 'function', function: { name: '', arguments: '' } }
  let said = 0, rest = '', usage, end
  const dec = new TextDecoder()
  try {
    for await (const chunk of res.body) {
      rest += dec.decode(chunk, { stream: true })
      const lines = rest.split('\n')
      rest = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data: {')) continue
        const p = JSON.parse(line.slice(6)), c = p.choices?.[0]
        if (p.usage) usage = p.usage
        if (c?.finish_reason) end = c.finish_reason
        said += c?.delta?.content?.length || 0
        const piece = c?.delta?.tool_calls?.[0]
        if (piece && !(piece.index > 0)) {
          call.id ||= piece.id || ''
          call.function.name ||= piece.function?.name || ''
          call.function.arguments += piece.function?.arguments || ''
        }
      }
      if (!call.function.name && said > PATIENCE) {
        stop.abort()
        return
      }
    }
  } catch (e) {
    signal.throwIfAborted()
    return
  }
  try { JSON.parse(call.function.arguments) } catch { return }
  if (!call.function.name || end === 'length') return
  call.id ||= 'call_' + crypto.randomUUID().replaceAll('-', '')
  return { choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [call] } }], usage }
}
// Returns a chat reply with one call, or undefined. "prefer" names the tool that the step is about.
async function insist(engine, request, signal, { prefer, max = 1200 } = {}) {
  const all = (request.tools || []).filter((t) => t.function?.name)
  // The list stays whole, also when one tool is meant: with another list the engine reads the whole chat once more.
  const tools = all, wish = all.some((t) => t.function.name === prefer) ? prefer : ''
  if (!tools.length) return
  const own = await again(engine, request, signal, max, wish)
  if (own && (!wish || own.choices[0].message.tool_calls[0].function.name === wish)) return own
  const { prompt } = await engine.json('/apply-template', {
    messages: [...request.messages, { role: 'user', content: '<system-reminder>This step needs a tool before any answer. Do not answer yet. Write the one tool call that finds out or does what the user asked for, as JSON: {"tool": name, "arguments": {...}}' + only(wish) + '</system-reminder>' }],
    tools, chat_template_kwargs: { enable_thinking: false },
  }, signal)
  const ask = (text, schema, n) => engine.json('/completion', { prompt: text, json_schema: schema, n_predict: n, temperature: 0, cache_prompt: true, stream: false }, signal)
  let name = wish || (tools.length === 1 ? tools[0].function.name : '')
  let start = prompt + '{"tool": '
  let spent = 0
  if (!name) {
    const r = await ask(start, { enum: tools.map((t) => t.function.name) }, 40)
    spent += r?.tokens_predicted || 0
    try { name = JSON.parse(r.content) } catch { return }
  }
  const tool = tools.find((t) => t.function.name === name)
  if (!tool) return
  start += JSON.stringify(name) + ', "arguments": '
  const schema = simple(tool.function.parameters)
  const r = await ask(start, schema.properties ? schema : { type: 'object' }, max)
  spent += r?.tokens_predicted || 0
  let args
  try { args = JSON.parse(r.content) } catch { return }
  const read = r?.tokens_evaluated || 0
  return {
    choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_' + crypto.randomUUID().replaceAll('-', ''), type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }],
    usage: { prompt_tokens: read, completion_tokens: spent, total_tokens: read + spent },
  }
}
module.exports = { insist, again, simple, PATIENCE }
