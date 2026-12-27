'use strict'
// The issues of 26 December 2026 about steps that come again and again, and about tools and tokens that are spent for nothing, each checked with
// what its report shows and with ordinary work that must stay as it was.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const app = (n) => require('../app/' + n)
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-loop-')))
process.env.DSH_HOME = path.join(temp, 'home')
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 400))) }
const user = (content) => ({ role: 'user', content })
let ids = 0
const call = (name, args) => ({ id: 'c' + ++ids, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })
const step = (name, args, said) => { const c = call(name, args); return [{ role: 'assistant', content: '', tool_calls: [c] }, { role: 'tool', tool_call_id: c.id, content: said }] }
const crash = (error, line, files = []) => JSON.stringify({ exitCode: 1, stdout: '', stderr: `Traceback (most recent call last):\n  File "script.py", line 9, in <module>\n    ${line}\n${error}`, ...(files.length && { fileChanges: files }) })
const good = (stdout, files = []) => JSON.stringify({ exitCode: 0, stdout, stderr: '', ...(files.length && { fileChanges: files }) })
const back = app('file-feedback.cjs'), { gate } = app('tool-gate.cjs')
const tools = ['read', 'write', 'edit', 'glob', 'pwsh', 'run_python', 'web_browser', 'web_fetch', 'research_web'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }))
// One answer of the model goes through the gate. Gives the steps and the words that come out of it.
async function through(delta, options = {}) {
  const chunk = (d, f = null) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f }] }) + '\n\n', kinds = []
  let raw = ''
  for await (const x of gate([chunk(delta), chunk({}, delta.tool_calls ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n'], { tools, current: () => true, record: (k) => kinds.push(k), ...options })) raw += x
  const events = raw.trim().split('\n\n').filter((s) => s !== 'data: [DONE]').map((s) => JSON.parse(s.slice(6)))
  return { kinds, words: events.map((e) => e.choices?.[0]?.delta?.content || '').join(''), calls: events.flatMap((e) => e.choices?.[0]?.delta?.tool_calls || []) }
}
const asks = (c) => ({ role: 'assistant', tool_calls: [{ index: 0, ...c }] })

// 182: a blocked script gets one more run and not one more each time.
async function once() {
  const code = { code: 'a, b = row\nprint(a)' }, messages = [user('Analyze the attached workbook and write a recap.'), ...step('run_python', code, crash('ValueError: too many values to unpack (expected 2)', 'a, b = row'))], turn = app('tool-safety.cjs').turn()
  let ran = 0, last
  for (let i = 0; i < 6; i++) {
    const c = call('run_python', code), options = { stalled: (x) => (back.stuck(messages, x) ? 'again' : false), once: (x) => back.once(turn, x), retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call('run_python', code)] } }] }) }
    last = await through(asks(c), options)
    if (last.calls.length) { ran++; messages.push(...step('run_python', code, crash('ValueError: too many values to unpack (expected 2)', 'a, b = row'))) }
  }
  check(ran === 1, 'A script that is blocked runs one more time and no more', ran)
  check(/stopped an identical retry/.test(last.words) && last.kinds.includes('stopped'), 'After that the person is told', last)
  // Other steps keep their own chance, and later in a long job there is a new one.
  const t = { ids: new Set() }, a = (n) => call('run_python', { code: 'x' + n })
  check(back.once(t, a(1)) && !back.once(t, a(1)) && back.once(t, a(2)) && back.once(t, a(3)) && !back.once(t, a(4)), 'Three different steps in a row at most')
  for (let i = 0; i < 20; i++) t.ids.add(i)
  check(back.once(t, a(5)) && !back.once(t, a(1)), 'Later there is a new chance for another step')
}

async function main() {
  for (const part of [once]) await part()
  fs.rmSync(temp, { recursive: true, force: true })
  if (failed.length) { console.error(failed.join('\n')); process.exit(1) }
  console.log(`LoopIssueChecks: ${count} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
