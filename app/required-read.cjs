'use strict'
// A single required, already-routed lookup has no choice of function name.
// Fully specified arguments use zero inference. Otherwise a dedicated JSON
// generation may fill the schema. Both paths must pass the same stream gate
// and the owning dispatcher's normal access checks. Never interpret prose.
const wire = require('./structured-write.cjs')
const allowed = new Set(['read_document','inspect_table','transcribe_audio','check_python','project_lookup','review_skill','search_sources'])
const empty = { prompt_tokens:0, completion_tokens:0, total_tokens:0 }
function prepare(body, turn) {
  const i = turn?.integrationIntent
  if (!i || !i.text || !body.stream || body.tool_choice !== 'required' || body.tools?.length !== 1 ||
      turn.userDenied || turn.skippedQuestion || turn.journal?.halt || i.webCancelled || i.extension ||
      i.suggested || body.response_format || body.messages.some(m => Array.isArray(m.content))) return
  const slot = structuredClone(body.tools[0])
  const fn = slot.function, name = fn?.name, schema = fn?.parameters
  if (!schema?.properties || schema.type !== 'object') return
  let args
  if (name === 'github_account' || name === 'integration_status') {
    if (!i.statusOnly?.includes(name) || !schema.properties.action) return
    args = { action:'status' }
  } else if (name === 'github_repository') {
    if (!i.slug || !/^[\w-]+\/[\w.-]+$/.test(i.slug) || i.select !== name ||
        !i.text.toLowerCase().includes(i.slug.toLowerCase()) || !schema.properties.repository ||
        !schema.properties.action || (i.text.match(/github\.com\//gi) || []).length > 1 ||
        !turn.journal?.pending?.includes(name)) return
    args = { repository:i.slug, action:'overview' }
  } else {
    if (name !== i.select || !allowed.has(name) || i.market || i.multiple || !schema.required?.length ||
        !Object.values(schema.properties).every(x => x.type === 'string') ||
        body.messages.some(m => m.role === 'tool' || m.tool_calls?.length)) return
    if (schema.properties.file) {
      const files=require('./file-scope.cjs').inputs(i.text)
      if (files.length!==1 || /[\\/]/.test(i.text)) return
      schema.properties.file.enum=[files[0]]
    }
  }
  schema.additionalProperties = false
  if (args) {
    for (const [key,val] of Object.entries(args)) {
      const entry = schema.properties[key]
      if (entry.type !== 'string' || (entry.enum && !entry.enum.includes(val))) return
      entry.enum = [val]
    }
    schema.required = [...new Set([...(schema.required || []), ...Object.keys(args)])]
    return {slot, name, args}
  }
  body.response_format = {type:'json_schema',json_schema:{name:'lookup_arguments',strict:true,schema}}
  body.messages[0] = {...body.messages[0],content:body.messages[0].content +
    '\nReturn only a JSON object with arguments for ' + name + '. ' + fn.description +
    ' Use only details from the request. Do not include credentials or private data in public queries. ' + JSON.stringify(schema)}
  delete body.tools
  delete body.tool_choice
  delete body.parallel_tool_calls
  delete body.stream_options
  body.stream = false
  return {slot,name}
}
function encode(plan, result) {
  const usage = result?.usage || empty
  if (plan.args) return wire.lookup(plan.name, plan.args, empty)
  const c = result?.choices?.[0]
  if (result?.choices?.length === 1 && c?.finish_reason === 'stop' && typeof c.message?.content === 'string' &&
      !c.message.tool_calls?.length && !c.message.function_call && !c.message.refusal) {
    try {
      const args = JSON.parse(c.message.content)
      const schema=plan.slot.function.parameters
      if (args && typeof args === 'object' && !Array.isArray(args) &&
          Object.keys(args).every(k=>Object.hasOwn(schema.properties,k) &&
            (!schema.properties[k].enum || schema.properties[k].enum.includes(args[k]))) &&
          Object.values(args).every(x => typeof x === 'string' && x.trim() && !/[\x00-\x1f<>]/.test(x)) &&
          plan.slot.function.parameters.required.every(k => Object.hasOwn(args,k)))
        return wire.lookup(plan.name, args, usage)
    } catch {}
  }
  return wire.text('I couldn’t prepare a valid lookup. This step did not run.', usage)
}
module.exports = { prepare, encode }
