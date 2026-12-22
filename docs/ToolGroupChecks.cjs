'use strict'
// Which tools the model is shown, on small and roomy devices.
const assert = require('node:assert/strict')
const { select, GROUPS, COMFORT } = require('../app/tool-groups.cjs')
let n = 0
const check = (ok, label) => {
  assert.ok(ok, label)
  n++
}
const tool = (name, properties = {}) => ({ type: 'function', function: { name, description: name + ' does a job', parameters: { type: 'object', properties } } })
const grouped = Object.values({ ...GROUPS, ...COMFORT }).flatMap((g) => g.tools.filter((t) => typeof t === 'string'))
const everyday = ['read', 'write', 'edit', 'glob', 'grep', 'pwsh', 'run_python']
const catalog = () => [...everyday, ...grouped, 'mcp__lab__utc', 'mcp__notion__search', 'more_tools'].map((x) => tool(x, x === 'edit' ? { file_path: {}, sandbox_permissions: {}, justification: {} } : {}))
const run = (asked, { ctx = 32768, full = true, history = [], tools = catalog() } = {}) => {
  const body = { tools, messages: [{ role: 'system', content: 's' }, ...history, { role: 'user', content: asked }] }
  const picked = select(body, ctx, full)
  return { names: body.tools.map((t) => t.function.name), body, ...picked }
}

const plain = run('Add a row to prices.csv')
check(everyday.every((x) => plain.names.includes(x)), 'Everyday tools are always shown')
check(plain.names.includes('memory_save') && !plain.names.includes('sec_lab'), 'Special tools wait on a roomy device')
check(plain.names.includes('mcp__notion__search'), 'Connected apps are never hidden')
const listed = new Set([...plain.names, ...plain.hidden.map((t) => t.function.name)])
check(catalog().every((t) => listed.has(t.function.name)), 'Every tool is either shown or can be opened')
const small = run('Add a row to prices.csv', { ctx: 8192 })
check(small.names.length < plain.names.length && everyday.every((x) => small.names.includes(x)), 'A small device starts with the basics')

for (const [asked, name] of [
  ['Summarise report.pdf', 'doc_analytics'], ['What is the latest version of Node?', 'research_web'], ['Commit my changes', 'git_ops'],
  ['Scan open ports on my network', 'net_recon'], ['Use subagents for this', 'subagent'], ['Open the project in VS Code', 'desktop_ide'], ['How much free space is on my drive', 'this_pc'], ['Is Chrome installed', 'this_pc'],
]) for (const ctx of [8192, 32768]) check(run(asked, { ctx }).names.includes(name), `"${asked}" shows ${name} at ${ctx}`)
check(run('Remember that I like short answers', { ctx: 8192 }).names.includes('memory_save'), 'Memory opens on a small device when asked')

const opened = [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'more_tools', arguments: '{"group":"git"}' } }] }, { role: 'tool', tool_call_id: '1', content: 'open' }]
check(run('Now go on', { history: opened }).names.includes('git_ops'), 'An opened group stays open in the chat')
check(run('Thanks', { history: [{ role: 'user', content: 'Summarise report.pdf' }] }).names.includes('doc_analytics'), 'The list never shrinks during a chat')
const used = [{ role: 'assistant', content: '', tool_calls: [{ id: '2', function: { name: 'sec_lab', arguments: '{}' } }] }]
check(run('Go on', { history: used }).names.includes('sec_lab'), 'A tool already in use stays')
check(run('Go on', { history: [{ role: 'user', content: '<system-reminder>git pdf scan</system-reminder>' }] }).names.join() === plain.names.join(), 'App reminders do not open tools')

const menu = plain.body.tools.at(-1).function
check(menu.name === 'more_tools' && menu.parameters.properties.group.enum.includes('security'), 'The menu lists what is closed')
check(!run('Scan ports', {}).body.tools.at(-1).function.parameters.properties.group.enum.includes('security'), 'The menu leaves out what is open')
check(run('Hello', { tools: catalog().filter((t) => t.function.name !== 'more_tools') }).names.includes('sec_lab'), 'Without the menu nothing is hidden')
const field = (r) => Object.keys(r.body.tools.find((t) => t.function.name === 'edit').function.parameters.properties)
check(field(plain).join() === 'file_path', 'Full access leaves out sandbox fields')
check(field(run('Edit it', { full: false })).includes('sandbox_permissions'), 'Ask mode keeps them')
check(plain.guides.every((g) => !g.includes('net_recon')) && run('Scan ports').guides.some((g) => g.includes('net_recon')), 'Only shown tools are explained')
check(select({ messages: [] }, 8192, true).hidden.length === 0, 'No tools, nothing to do')
check(!require('../app/file-access.cjs').needsReview({ name: 'more_tools', arguments: { group: 'web' } }), 'Opening a group needs no approval')
console.log(`PASS ${n} tool group checks.`)
