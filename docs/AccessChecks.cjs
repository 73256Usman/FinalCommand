'use strict'
// Ask mode, undo and overflow. Ask and undo run through the engine's own tool pipeline.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-access-'))
process.env.FINALCOMMAND_KEY = 'test-stub'
process.env.DSH_HOME = path.join(temp, 'home')
const access = require('../app/file-access.cjs'),
  local = require('../app/local-tools.cjs'),
  overflow = require('../app/overflow.cjs')
const engine = '../runtime/harness/node_modules/@deepseek-ai/'
let n = 0
const check = (value, label) => {
  assert.ok(value, label)
  n++
}

async function pipeline() {
  const { Context } = await import(engine + 'cordis/lib/index.js')
  const { default: Tools, defineTool } = await import(engine + 'dsh-tools/lib/index.js')
  const ctx = new Context()
  const world = { preset: 'read-only', answer: 'allowed-once', prompts: [], ran: [] }
  ctx.provide('permissionPresets', { current: () => world.preset })
  ctx.provide('approval', {
    request: async (r) => {
      world.prompts.push(r)
      await world.during?.()
      return world.answer
    },
  })
  const quiet = () => () => {}
  // The model prompt is not under test.
  ctx.provide('systemPrompt', { tools: quiet, section: quiet, context: quiet, getSectionOrder: () => 0, getContextOrder: () => 0 })
  await ctx.plugin(Tools, {})
  const native = await import(engine + 'dsh-tool-registry-native/lib/index.js')
  await ctx.plugin(native.default || native, {})
  const session = { id: 'access-checks', header: { cwd: temp } }
  const agent = { session, ctx }
  await ctx.inject(['tools'], (c) => {
    require('../app/work-connectors.cjs').register(c, (definition) =>
      // Record the call. Undo runs for real, everything else would touch this PC.
      defineTool({
        ...definition,
        execute: async (args, exec) => {
          world.ran.push(definition.name)
          world.guarded = require('../app/harmless.cjs').silent.has(exec)
          return definition.name === 'workspace_undo' ? definition.execute(args, exec) : { ok: true }
        },
      }),
    )
    const text = { type: 'string', required: true }
    for (const [name, parameters, act] of [
      ['write', { file_path: text, content: text }, (a, f) => fs.writeFileSync(f, a.content)],
      ['edit', { file_path: text, content: text }, (a, f) => {
        if (a.content === 'FAIL') throw Error('old_string not found')
        fs.writeFileSync(f, a.content)
      }],
      ['connector_added_later', { note: text }, () => {}],
    ])
      c.tools.register(
        defineTool({
          name,
          description: name,
          parameters,
          output: { schema: { type: 'json' }, render: () => [{ type: 'text', text: 'done' }] },
          execute: async (args) => {
            world.ran.push(name)
            act(args, args.file_path && path.resolve(temp, args.file_path))
            return { ok: true }
          },
        }),
      )
  })
  let id = 0
  const call = async (name, args = {}) => {
    world.prompts = []
    world.ran = []
    const callId = 'call-' + ++id
    const batch = await ctx.get('tools').execute({
      calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) }],
      agent,
      signal: new AbortController().signal,
    })
    const result = batch.results[0].result || batch.results[0]
    return { result, asked: world.prompts.length, ran: world.ran.includes(name), reason: world.prompts[0]?.reason || '' }
  }
  return { world, call }
}

async function askMode({ world, call }) {
  const risky = [
    ['run_python', { code: 'open("a.txt", "w")' }, 'a.txt'],
    ['run_python', { code: 'import subprocess' }, 'subprocess'],
    ['git_ops', { action: 'push' }, 'Push the commits'],
    ['git_ops', { action: 'commit', message: 'm' }, 'Commit the changes?\nMessage: m'],
    ['sec_cli', { action: 'run', tool: 'jq', args: ['--version'] }, 'jq'],
    ['net_recon', { action: 'local_network' }, 'local_network'],
    ['sec_lab', { action: 'host_connections' }, 'host_connections'],
    ['research_web', { action: 'fetch_url', url: 'https://example.com' }, 'example.com'],
    ['doc_analytics', { action: 'convert_doc', file: 'a.md' }, 'a.md'],
    ['desktop_ide', { action: 'open_terminal' }, 'Open a terminal window'],
    ['workspace_undo', { action: 'undo_last' }, 'Undo the last changes'],
    ['memory_search', { action: 'delete', id: 1 }, 'Delete this memory?\nNumber: 1'],
    ['engagement_findings', { action: 'export_report' }, 'export_report'],
    ['repo_map', { path: 'C:\\Windows' }, 'Windows'],
    ['write', { file_path: 'a.txt', content: 'x' }, 'a.txt'],
    ['connector_added_later', { note: 'hello' }, 'hello'],
    ['connector_added_later', { note: 'n', to: ['a@b.c', 'd@e.f'], options: { draft: false, tags: ['x', 'y'] }, list: [] }, 'To: a@b.c, d@e.f\nOptions:\n    Draft: no\n    Tags: x | y\nList: none'],
    ['connector_added_later', { note: 'n', items: [{ part: 'Pen', price: 2 }, { part: 'Ink', price: null, note: 'blue\nFile: other' }] }, 'Items:\n    part | price | note\n    Pen | 2 | \n    Ink |  | blue File: other'],
    ['connector_added_later', { note: 'n', mix: [1, { a: { b: [[1, 2], [3, 4]] } }] }, 'Mix:\n    1\n    \n    A:\n      B:\n        1 | 2\n        3 | 4'],
    ['doc_analytics', { action: 'build_spreadsheet', outputPath: 'b.xlsx', sheets: [{ name: 'Costs', headers: ['Month', 'Rent'], rows: [{ Month: 'May', Rent: 9 }, { Month: 'June', Rent: 8 }] }] }, 'Name: Costs\n    Rows:\n      Month | Rent\n      May | 9\n      June | 8'],
  ]
  for (const [name, args, shown] of risky) {
    const label = name + ' ' + JSON.stringify(args)
    world.answer = 'rejected'
    const no = await call(name, args)
    check(no.asked === 1 && !no.ran && no.result.isError, 'Ask: declined call never runs: ' + label)
    check(no.reason.includes(shown), 'Ask: the prompt shows what will happen: ' + label)
    world.answer = 'allowed-once'
    const yes = await call(name, args)
    check(yes.asked === 1 && yes.ran, 'Ask: approved call runs: ' + label)
    world.preset = 'full-files'
    const full = await call(name, args)
    check(full.asked === 0 && full.ran, 'Full access: no prompt: ' + label)
    world.preset = 'read-only'
  }
  world.answer = 'rejected'
  for (const [name, args] of [
    ['calculate_exact', {}],
    ['memory_search', { query: 'x' }],
    ['memory_save', { content: 'x' }],
    ['workspace_undo', { action: 'list' }],
    ['sec_cli', { action: 'list' }],
    ['desktop_ide', { action: 'detect_ides' }],
    ['git_ops', { action: 'auth_status' }],
    ['repo_map', {}],
    ['run_python', { code: 'print(1)' }],
    ['research_web', { action: 'web_search', query: 'VAT rate Norway' }],
  ]) {
    const r = await call(name, args)
    check(r.asked === 0 && r.ran, 'Ask: harmless call has no prompt: ' + name + ' ' + JSON.stringify(args))
    if (name === 'run_python') check(world.guarded, 'Ask: a script without a prompt runs under the guard')
  }
  for (const [name, args] of [
    ['git_ops', {}],
    ['git_ops', undefined],
    ['sec_cli', { tool: 'jq' }],
    ['sec_cli', { action: ' RUN ' }],
    ['memory_search', { action: 'Delete' }],
    ['mcp__other__sha256', {}],
    ['constructor', {}],
  ])
    check(access.needsReview({ name, arguments: args }), 'Unclear or unknown calls are reviewed: ' + name)
  check(!access.needsReview({ name: 'mcp__lab__sha256', arguments: {} }), 'The bundled text lab needs no review')
  const long = await call('run_python', { code: 'import subprocess  # ' + 'a'.repeat(5000) + 'HIDDEN' })
  check(/more characters\)/.test(long.reason), 'A shortened prompt says that it is shortened')
  const text = require('../app/ask-words.cjs').words('doc_analytics', { action: 'build_spreadsheet', sheets: '[{"name":"Costs","headers":["Month","Rent"],"rows":[["May",9],["June",8]]}]' })[1]
  check(text === 'Sheets:\n    Name: Costs\n    Headers: Month | Rent\n    Rows:\n      May | 9\n      June | 8', 'Tables sent as text are shown as tables too: ' + text)
  const spoof = await call('run_python', { code: 'x\u202e\nrm' })
  check(!/[\u202e]/.test(spoof.reason), 'Direction characters cannot disguise a prompt')
  world.answer = 'allowed-once'
}

async function undo({ world, call }) {
  world.preset = 'full-files'
  const file = path.join(temp, 'note.txt')
  const count = () => local.workspaceUndo('access-checks').count
  const start = count()
  fs.writeFileSync(file, 'one')
  await call('edit', { file_path: 'note.txt', content: 'two' })
  check(count() === start + 1, 'An edit through the engine stores an undo point')
  await call('workspace_undo', { action: 'undo_last' })
  check(fs.readFileSync(file, 'utf8') === 'one', 'Undo restores the earlier content')

  const before = count()
  await call('edit', { file_path: 'note.txt', content: 'FAIL' })
  check(count() === before, 'A failed edit stores nothing')
  world.preset = 'read-only'
  world.answer = 'rejected'
  await call('write', { file_path: 'later.txt', content: 'x' })
  check(count() === before, 'A declined write stores nothing')
  fs.writeFileSync(path.join(temp, 'later.txt'), 'mine')
  await call('workspace_undo', { action: 'list' })
  check(fs.existsSync(path.join(temp, 'later.txt')), 'A file made after a declined write is safe')

  world.answer = 'allowed-once'
  world.during = () => fs.writeFileSync(file, 'changed while the prompt was open')
  await call('edit', { file_path: 'note.txt', content: 'three' })
  world.during = undefined
  world.preset = 'full-files'
  await call('workspace_undo', { action: 'undo_last' })
  check(
    fs.readFileSync(file, 'utf8') === 'changed while the prompt was open',
    'Undo keeps changes made while the prompt was open',
  )

  fs.mkdirSync(path.join(temp, 'sub'))
  await call('write', { file_path: 'sub/new.txt', content: 'x' })
  await call('workspace_undo', { action: 'undo_file', file: 'sub/new.txt' })
  check(!fs.existsSync(path.join(temp, 'sub/new.txt')), 'Undo accepts a project-relative path')

  const bad = await call('write', { file_path: 'bad.json', content: '{"a":' })
  check(/JSON syntax error/.test(JSON.stringify(bad.result.content)), 'The model is told about a broken file')
}

async function longJobs() {
  const measure = async (ms) =>
    Math.ceil(ms.reduce((s, m) => s + (m.content?.length || 0) + JSON.stringify(m.tool_calls || '').length, 0) / 4)
  const job = (steps, task = 'Reconcile the Q4 ledger and write report.docx') => {
    const ms = [
      { role: 'system', content: 'S'.repeat(4000) },
      { role: 'user', content: 'older question' },
      { role: 'assistant', content: 'older answer '.repeat(80) },
      { role: 'user', content: task },
    ]
    for (let i = 0; i < steps; i++)
      ms.push(
        { role: 'assistant', content: '', tool_calls: [{ id: 'a' + i }, { id: 'b' + i }] },
        { role: 'tool', tool_call_id: 'a' + i, content: 'x'.repeat(1200) },
        { role: 'tool', tool_call_id: 'b' + i, content: 'y'.repeat(1200) },
      )
    return ms
  }
  const paired = (ms) => {
    let open = new Set()
    for (const m of ms) {
      if (m.role === 'tool') {
        if (!open.delete(m.tool_call_id)) return false
      } else {
        if (open.size) return false
        open = new Set((m.tool_calls || []).map((c) => c.id))
      }
    }
    return !open.size
  }
  const o = { target: 5000, measure, spill: () => 'saved.txt' }
  for (const steps of [3, 10, 25, 60]) {
    const ms = job(steps)
    const newest = ms.at(-1)
    const used = await overflow.trim(ms, o)
    check(used <= o.target, steps + ' steps: the prompt fits')
    check(ms.filter((m) => m.content.startsWith('Reconcile')).length === 1, steps + ' steps: the task is kept')
    check(paired(ms), steps + ' steps: every tool result keeps its call')
    check(ms[0].role === 'system' && ms.at(-1) === newest, steps + ' steps: the newest step is kept')
  }
  const reminded = job(40)
  reminded.push({ role: 'user', content: '<system-reminder>Keep going</system-reminder>' })
  await overflow.trim(reminded, o)
  check(reminded.some((m) => m.content.startsWith('Reconcile')), 'An app reminder is not mistaken for the task')

  const big = 'Reconcile ' + 'detail '.repeat(700)
  const long = job(40, big)
  await overflow.trim(long, o)
  check(long.some((m) => m.content === big), 'A long task stays whole while old steps can go')

  const inner = job(40)
  const instruction = { role: 'user', content: 'Summarize the conversation.' }
  inner.push(instruction)
  await overflow.trim(inner, { ...o, internal: true })
  check(
    inner.at(-1) === instruction && inner.some((m) => m.content.startsWith('Reconcile')),
    'Compaction keeps both its instruction and the task',
  )
  const summary = job(30)
  summary.splice(1, 2, { role: 'user', content: 'This is an automatically generated checkpoint. Budget is 140000.' })
  await overflow.trim(summary, o)
  check(summary.some((m) => /140000/.test(m.content)), 'An earlier summary outlives old tool steps')
}

function defaults() {
  const { Bridge } = require('../app/provider.cjs')
  const at = (fullAccess) => Bridge.prototype.fullAccess.call({ opts: () => ({ fullAccess }) })
  check(!at(undefined) && !at(false) && !at('true') && at(true), 'Only an explicit setting starts chats in Full access')
  const host = fs.readFileSync(path.join(__dirname, '../app/host.cjs'), 'utf8')
  check(require('../app/start-options.cjs')().fullAccess === false && /const options = require\('\.\/start-options\.cjs'\)\(\)/.test(host), 'A fresh install starts in Ask')
}

async function main() {
  try {
    const engineRun = await pipeline()
    await askMode(engineRun)
    await undo(engineRun)
    await longJobs()
    defaults()
    console.log(n + ' access, undo and overflow checks passed.')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
