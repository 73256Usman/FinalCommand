'use strict'
// The program this app is built on adds notes for its own developers and for tools that are not offered
// here. They cost room in every step, and a small model takes them for facts about the person's project.
// Asked for an absolute path, a model wrote </workspace/Projects/...> or file:///, and nobody could open the link.
const FILES = 'Show the main results in your answer. Link every existing file you mention as [name](<path>), and show a picture as ![what it shows](<path>). The path of a file in the project is its name, with its folders before it if it lies in one, such as [plan.xlsx](<plan.xlsx>). It never begins with / or file://.'
// How a paragraph starts, and the tool without which it means nothing. No tool: it never belongs here.
const PARTS = [
  [/^You are a coding agent powered by the local model\./],
  [/^You are interacting with the user through the DeepSeek Harness Web GUI/],
  [/^The (?:runtime context names the )?DeepSeek Harness implementation checkout/],
  [/^Only create or modify scheduled tasks/, /^schedule_/],
  [/^## MCP resource servers$/, /^read_mcp_resource$/],
  [/^Use list_mcp_resources/, /^read_mcp_resource$/],
  [/^Track every background job id/, /^job_output$/],
  [/^Start independent delegations with/, /^subagent/],
  [/^Bash, formatters, code generators/, /^subagent/],
  [/^web_fetch returns external/, /^web_fetch$/],
  [/^Use the glob tool/, /^glob$/],
  [/^Use the grep tool/, /^grep$/],
]
const LINES = [
  [/^Approval prompts are disabled in this session/],
  [/^You are the root agent\. Your name is/, /^list_agents$/],
  [/^Use list_agents\(\{\}\)/, /^list_agents$/],
]
const plain = (m) => (typeof m?.content === 'string' ? m.content : m?.content?.length === 1 ? m.content[0].text || '' : '')
function keep(list, has) {
  return (part) => {
    const rule = list.find(([start]) => start.test(part.trimStart()))
    return !rule || (rule[1] && has(rule[1]))
  }
}
function tidy(body) {
  const names = (body.tools || []).map((t) => t.function?.name || '')
  const has = (re) => names.some((n) => re.test(n))
  const system = body.messages[0]
  if (system?.role === 'system' && typeof system.content === 'string')
    system.content = system.content
      .split(/\n{2,}/)
      .flatMap((p) => {
        // The last note of the program and the first line of this app can share a paragraph.
        const [first, ...rest] = p.split('\n')
        return keep(PARTS, has)(first) ? [/^Prefer showing the primary results within your final response/.test(first) ? [FILES, ...rest].join('\n') : p] : rest.length ? [rest.join('\n')] : []
      })
      .join('\n\n')
  for (const m of body.messages) {
    const t = m.role === 'user' ? plain(m) : ''
    if (!/^\s*<system-reminder>\s*The following information describes your current session/.test(t)) continue
    const said = t.split(/\n{2,}/).filter(keep(LINES, has)).join('\n\n')
    m.content = typeof m.content === 'string' ? said : [{ ...m.content[0], text: said }]
  }
}
module.exports = { tidy }
