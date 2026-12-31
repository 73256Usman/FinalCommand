// Local provider adapter for an explicit, single write. The normal harness
// still owns validation, approval, dispatch and recording. No filesystem access.
const { randomUUID } = require('node:crypto')
function prepare(body, mode, note) {
  if (mode !== 'work' || !body.stream || !body.tools?.some((t) => t.function?.name === 'write')) return false
  const raw = (m) =>
    typeof m.content === 'string' ? m.content : (m.content || []).map((x) => x.text || '').join('\n')
  const last = body.messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(raw(m)))
  if (last < 0 || body.messages.slice(last + 1).some((m) => m.role === 'assistant' || m.role === 'tool'))
    return false
  const query = raw(body.messages[last])
  if (
    !note &&
    (!/^\s*(?:please )?use (?:the )?write (?:tool )?to (?:create|write|save|draft|generate|make)\b/i.test(
      query,
    ) ||
      /\b(?:sandbox_permissions|first read|re-read|fetch|open|run|execute|before writing|several files|multiple files)\b/i.test(
        query,
      ))
  )
    return false
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: { type: 'string', enum: ['write', 'answer'] },
      file_path: note ? { type: 'string', enum: [note.file, ''] } : { type: 'string' },
      content: { type: 'string' },
    },
    required: ['action', 'file_path', 'content'],
  }
  body.messages[0].content +=
    '\nFor this single step use a JSON object only. If the request is clear and permitted, propose exactly one write with action "write", file_path the requested file in the current project, and content the complete file text. Use only known information. No XML markup for tools, patches or commands. The workspace checks the proposal. Do not claim success. If more information or another action is needed choose action "answer", leave file_path empty, and put your response in content.'
  body.response_format = { type: 'json_schema', json_schema: { name: 'file_proposal', strict: true, schema } }
  delete body.tools
  delete body.tool_choice
  delete body.parallel_tool_calls
  body.stream = false
  delete body.stream_options
  return true
}
function result(raw, note) {
  const choice = raw.choices?.[0]
  if (choice?.finish_reason !== 'stop')
    throw Error('The file proposal was incomplete. Nothing was written. Request a shorter file.')
  let v
  try {
    v = JSON.parse(choice.message.content)
  } catch {}
  if (
    !v ||
    typeof v.content !== 'string' ||
    typeof v.file_path !== 'string' ||
    !['answer', 'write'].includes(v.action) ||
    require('./tool-safety.cjs').malformed(v) ||
    !v.content.trim()
  )
    throw Error('Invalid file proposal. Nothing was written. Retry one file at a time.')
  if (note) require('./task-guard.cjs').proposed(note, v)
  const call = v.action === 'write'
  if (call && (!v.file_path.trim() || /[\x00-\x1f]/.test(v.file_path)))
    throw Error('Invalid file name in the proposal.')
  const delta = call ? tool('write', { file_path: v.file_path, content: v.content }) : { content: v.content }
  return stream(delta, raw.usage, call)
}
function tool(name, data) {
  return {
    tool_calls: [
      {
        index: 0,
        id: 'call_' + randomUUID().replaceAll('-', ''),
        type: 'function',
        function: { name, arguments: JSON.stringify(data) },
      },
    ],
  }
}
function browse(url, usage) {
  const page = require('./sources.cjs').permitted(url)
  return stream(tool('browse_page', { url: page.href }), usage, true)
}
// "Said": what the app tells beside this step.
function stream(delta, usage, call = false, said = '') {
  const base = {
    id: 'chatcmpl-' + randomUUID(),
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'FinalCommand',
  }
  const event = (payload) => 'data: ' + JSON.stringify({ ...base, ...payload }) + '\n\n'
  const step = (d, finish_reason = null) => event({ choices: [{ index: 0, delta: d, finish_reason }] })
  return (
    step({ role: 'assistant' }) +
    (said ? step({ content: said }) : '') +
    step(delta) +
    step({}, call ? 'tool_calls' : 'stop') +
    (usage ? event({ choices: [], usage }) : '') +
    'data: [DONE]\n\n'
  )
}
function extension(name, usage) {
  if (!require('./pro-intent.cjs').names.includes(name)) throw Error('Unknown tool.')
  return stream(tool(name, {}), usage, true)
}
module.exports = {
  lookup: (name, args, usage) => stream(tool(name, args), usage, true),
  discover: (usage) => stream(tool('glob', { pattern: '*' }), usage, true),
  prepare,
  result,
  browse,
  extension,
  call: (name, args, usage) => stream(tool(name, args), usage, true),
  readBack: (file, usage, said) => stream(tool('read', { file_path: file }), usage, true, said),
  text: (content, usage) => stream({ content }, usage),
}
