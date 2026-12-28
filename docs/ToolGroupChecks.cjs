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
// The app itself showed the web tools at the end of the list. In the next step the list has to be the same, or everything is read again.
const late = (history) => { const body = { tools: catalog(), messages: [{ role: 'user', content: 'Who founded Bexio' }, ...history] }; const { hidden } = select(body, 12288, true, history.length > 0); return [...body.tools, ...hidden.filter((t) => /^web_fetch|^research_web/.test(t.function.name))].map((t) => t.function.name).join() }
check(late([]) === late([{ role: 'assistant', content: '', tool_calls: [{ id: '3', function: { name: 'research_web', arguments: '{}' } }] }]), 'The list stays the same after a search that the app asked for')
check(menu.name === 'more_tools' && menu.parameters.properties.group.enum.includes('security'), 'The menu lists what is closed')
check(!run('Scan ports', {}).body.tools.at(-1).function.parameters.properties.group.enum.includes('security'), 'The menu leaves out what is open')
check(run('Hello', { tools: catalog().filter((t) => t.function.name !== 'more_tools') }).names.includes('sec_lab'), 'Without the menu nothing is hidden')
const field = (r) => Object.keys(r.body.tools.find((t) => t.function.name === 'edit').function.parameters.properties)
check(field(plain).join() === 'file_path', 'Full access leaves out sandbox fields')
check(field(run('Edit it', { full: false })).includes('sandbox_permissions'), 'Ask mode keeps them')
check(plain.guides.every((g) => !g.includes('net_recon')) && run('Scan ports').guides.some((g) => g.includes('net_recon')), 'Only shown tools are explained')
check(select({ messages: [] }, 8192, true).hidden.length === 0, 'No tools, nothing to do')
check(!require('../app/file-access.cjs').needsReview({ name: 'more_tools', arguments: { group: 'web' } }), 'Opening a group needs no approval')
// A small device leaves tools out for file work, but never the ones that can finish the job.
const step = (id, name, input, content) => [{ role: 'assistant', content: '', tool_calls: [{ id, function: { name, arguments: JSON.stringify(input) } }] }, { role: 'tool', tool_call_id: id, content }]
const after = (asked, more = []) => {
  const body = { tools: catalog(), messages: [{ role: 'system', content: 's' }, { role: 'user', content: asked }, ...more] }
  require('../app/file-access.cjs').focus(body, {}, { question: asked })
  return (body.tools || []).map((t) => t.function.name)
}
const can = (names, ...some) => some.every((x) => names.includes(x))
check(can(after('Put the totals per month from C:\\Data\\till.csv into an Excel file'), 'run_python', 'pwsh', 'doc_analytics', 'more_tools', 'write'), 'An Excel file can be made from a table with a full path')
check(can(after('What is in C:\\Data\\till.csv and what is the average?'), 'run_python', 'more_tools'), 'An average can be calculated')
check(after('What is in C:\\Data\\till.csv').length < 6 && !after('What is in C:\\Data\\till.csv').includes('write'), 'A question about one file still gets a short list')
const opened1 = step('1', 'read', { file_path: 'config.json' }, 'dark: false')
check(can(after('open config.json and turn on dark mode', opened1), 'edit', 'run_python'), 'The second half of a request keeps its tools')
check(!after('show me config.json', opened1).length, 'A file that was only to be shown needs no more tools')
const part = '<path>C:\\Data\\log.md</path>\n1: a\n2: b\n\n[... tool result middle pruned ...]\n\nx\n90: y\n(End of file - total 90 lines)'
check(can(after('show me C:\\Data\\log.md', step('1', 'read', { file_path: 'C:\\Data\\log.md' }, part)), 'read', 'grep'), 'A file of which only a part fits keeps the way to the rest')
// The same with the full address of the file, after it was read.
const opened2 = (f) => step('1', 'read', { file_path: f }, 'a,b\n1,2')
for (const q of ['what is the average of the prices in C:\\Data\\till.csv', 'add up the prices in C:\\Data\\till.csv', 'read C:\\Users\\Jörg Müller\\My Files\\till.csv and work out the average']) check(can(after(q, opened2(/C:\S.*?csv/.exec(q)[0])), 'run_python'), 'What has to be worked out keeps Python after the file was read: ' + q)
for (const q of ['turn on dark mode in C:\\Data\\config.json', 'open C:\\Data\\config.json and turn on dark mode']) check(can(after(q, opened2('C:\\Data\\config.json')), 'edit', 'run_python'), 'A change keeps its tools after the file was read: ' + q)
check(!after('show me C:\\Data\\config.json', opened2('C:\\Data\\config.json')).length && !after('What is in C:\\Data\\till.csv', opened2('C:\\Data\\till.csv')).length, 'A file with a full address that was only to be shown needs no more tools')
check(!after('show me C:\\Data\\Sales and Marketing\\till.csv', opened2('C:\\Data\\Sales and Marketing\\till.csv')).length, 'An "and" inside the address is no second part of the request')
const listing = (asked, more = []) => {
  const turn = { integrationIntent: { text: asked, select: '' }, discovered: true }
  const body = { tools: catalog(), messages: [{ role: 'system', content: 's' }, { role: 'user', content: asked }, ...step('1', 'glob', { pattern: '*' }, 'a.txt\nb.txt'), ...more] }
  require('../app/task-guard.cjs').narrow(body, turn, undefined)
  return body.tools.map((t) => t.function.name)
}
check(can(listing('which files are the biggest here?'), 'pwsh', 'run_python', 'more_tools') && !listing('which files are the biggest here?').includes('write'), 'Sizes can be compared after the listing')
const menuUsed = step('2', 'more_tools', { group: 'web' }, 'open')
check(listing('which files are the biggest here?', menuUsed).includes('research_web') && after('Put the totals per month from C:\\Data\\till.csv into an Excel file', menuUsed).includes('research_web'), 'A group that was opened is really there')
check(!listing('check which files are the biggest here, no terminal').includes('pwsh'), 'No terminal means no terminal')
console.log(`PASS ${n} tool group checks.`)
