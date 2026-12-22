'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  cp = require('node:child_process')
const guide = require('../app/work-plan.cjs'),
  { scratch } = require('../app/pro-bridge.cjs')
const { route } = require('../app/routing.cjs')
const connector = require('../app/work-connectors.cjs')
let n = 0
function check(ok, name) {
  assert.ok(ok, name)
  n++
  console.log('PASS  ' + name)
}
const tools = [
  'read',
  'write',
  'edit',
  'pwsh',
  'glob',
  'grep',
  'ask_user_question',
  'apply_patch',
  'browse_page',
]
const call = (name, args, id = 'a') => ({ id, function: { name, arguments: JSON.stringify(args) } })
const make = (pairs = [], names = tools) => ({
  messages: [
    { role: 'system', content: 'base' },
    ...pairs.map(([c, content]) => ({ role: 'tool', tool_call_id: c.id, content })),
  ],
  tools: names.map((name) => ({ function: { name } })),
})
const offered = (b, name) => b.tools?.some((t) => t.function.name === name)
const text = 'hey which commit broke this? fix the source and run the tests here'
const intent = (q) => ({ integrationIntent: { text: q } })
async function run(dir) {
  const q = call('ask_user_question', {})
  for (const answers of [
    [{ selected: [] }],
    [],
    [{ selected: ['ok'] }, { selected: [] }],
    [{ custom: ' ' }],
    null,
    'skipped',
  ]) {
    const body = make([[q, JSON.stringify({ answers })]]),
      turn = {}
    body.messages.splice(1, 0, { role: 'user', content: text }, { role: 'assistant', tool_calls: [q] })
    body.tool_choice = 'required'
    body.parallel_tool_calls = true
    route(body, 'work', '', turn)
    check(
      turn.skippedQuestion && !body.tools && !body.tool_choice && !body.parallel_tool_calls,
      'Incomplete reply ends pending tool access ' + JSON.stringify(answers),
    )
    const b = make()
    check(connector.stopped(b, turn, []) && !b.tools, 'Skip survives a compacted request')
  }
  for (const answers of [[{ selected: ['red'] }], [{ custom: 'blue' }]]) {
    const b = make([[q, JSON.stringify({ answers })]])
    check(!connector.stopped(b, {}, [q]) && offered(b, 'pwsh'), 'A real answer is handled normally')
  }
  check(!connector.stopped(make(), {}, []), 'A new turn has its own permission state')
  for (const ask of [
    'how can i fix this and run the tests',
    'fix and run the tests later',
    'do not fix it or run tests',
    'fix it and run tests on github',
    'fix and run tests, read-only',
    'explain a log',
    'open the browser',
    'just explain how to investigate logs',
  ]) {
    check(!guide.classify(ask), 'No local compound plan for ' + ask)
  }
  const a = intent(text),
    b = make()
  check(
    guide.prepare(b, a, []) === a.localJob && a.localJob.needHistory,
    'Local request starts one scoped evidence record',
  )
  const e = guide.bind(b, a, dir).projectJob
  check(
    !offered(b, 'browse_page') && !offered(b, 'edit') && offered(b, 'pwsh'),
    'History stage limits offered tools',
  )
  check(
    !guide.allows(e, call('write', { file_path: 'new.txt' })),
    'A structured write cannot skip the history stage',
  )
  const runStep = (pairs = []) => {
    const x = make(pairs)
    guide.prepare(
      x,
      a,
      pairs.map((p) => p[0]),
    )
    guide.bind(x, a, dir)
    return x
  }
  const log = call('pwsh', { command: 'git log --oneline' }, 'log')
  const logBody = runStep([[log, 'a12abcd fix\n8234acd initial']])
  check(
    e.history.includes('a12abcd') && !offered(logBody, 'edit'),
    'Commit titles alone cannot support blame',
  )
  const d = call('pwsh', { command: 'git log -p -- shared.py' }, 'diff')
  const diff = runStep([[d, 'commit a12abcd\ndiff --git a/shared.py b/shared.py\n@@ -1 +1 @@\n-abc\n+def']])
  check(e.diff && offered(diff, 'edit'), 'Patch evidence restores editing')
  check(runStep().messages[0].content.includes('a12abcd'), 'Evidence retained without full turn text')
  const source = path.join(dir, 'shared.py')
  fs.writeFileSync(source, 'def\n')
  check(!guide.allows(e, call('edit', { file_path: source })), 'Unread original is protected')
  const read = call('read', { file_path: source }, 'file')
  runStep([
    [
      read,
      '<path>' +
        source +
        '</path><type>file</type><content>\n1: def\n(End of file - total 1 line)\n</content>',
    ],
  ])
  check(
    guide.allows(e, call('edit', { file_path: 'shared.py' })),
    'Read-before-edit resolves relative and absolute paths',
  )
  check(!guide.allows(e, call('read', { file_path: '../a.txt' })), 'Parent directory outside project blocked')
  check(!guide.allows(e, call('pwsh', { workdir: path.dirname(dir) })), 'External working directory rejected')
  check(!guide.allows(e, call('read', { file_path: 'a.txt:stream' })), 'Alternate stream rejected')
  check(
    !guide.allows(e, call('read', null)) && !guide.allows(e, call('read', [])),
    'Malformed arguments rejected',
  )
  check(guide.bind(make(), a, path.dirname(dir)).notice, 'Changed project stops work')
  const pass = call('pwsh', { command: 'python test_pages.py' }, 'pass')
  runStep([[pass, 'PASS 20/20 runs']])
  check(e.test && e.attempts === 1, 'A passing marker is tracked once')
  runStep([[pass, 'PASS 20/20 runs']])
  check(e.attempts === 1, 'Repeated evidence does not count twice')
  check(
    runStep().messages[0].content.includes('PASS 20/20 runs'),
    'Preserve exact observed check counts through context reduction',
  )
  runStep([[call('pwsh', { command: 'test suite' }, 'mixed'), '51 passed, 1 failed']])
  check(!e.test && !e.testLines.length, 'Mixed outcomes invalidate the previous result')
  runStep([[call('pwsh', { command: 'test suite' }, 'repeat'), 'PASS rerun']])
  runStep([[call('edit', { file_path: 'shared.py' }, 'change'), 'Updated']])
  check(!e.test, 'Editing invalidates a previous test marker')
  const huge = runStep([[call('read', { file_path: source }, 'more'), 'A'.repeat(20000) + 'END']])
  check(
    huge.messages.at(-1).content.length < 5000 &&
      huge.messages.at(-1).content.endsWith('END') &&
      huge.messages.at(-1).content.includes('partial evidence'),
    'Large results preserve both ends and disclose omission',
  )
  const miss = runStep([
    [call('grep', {}, 'm1'), 'No matches found'],
    [call('grep', {}, 'm2'), 'No matches found'],
  ])
  check(
    !offered(miss, 'grep') && offered(miss, 'read'),
    'Repeated empty searches trigger a change of strategy',
  )
  const failedRead = runStep([
    [call('read', { file_path: 'unknown.txt' }, 'unknown'), 'Error: cannot read this file'],
  ])
  check(
    !offered(failedRead, 'edit') && offered(failedRead, 'read'),
    'No blind edits following an unsuccessful read',
  )
  const partial = intent(text)
  guide.prepare(make([], ['read']), partial, [])
  check(!partial.localJob, 'Partial capability sets do not enter the terminal plan')
  const logTurn = intent('hey pls investigate a big jsonl log in here and give me the timeline')
  const first = make()
  guide.prepare(first, logTurn, [])
  guide.bind(first, logTurn, dir)
  check(offered(first, 'glob') && !offered(first, 'pwsh'), 'Discover actual log filename before terminal use')
  const c = call('glob', { pattern: '*.jsonl' }, 'ls')
  const named = make([[c, 'alpha.jsonl']])
  guide.prepare(named, logTurn, [c])
  check(
    offered(named, 'pwsh') && named.messages[0].content.includes("'alpha.jsonl'"),
    'Scope the next suggestion to the returned name',
  )
  const protectedTurn = intent('investigate a big jsonl log in here and give me the timeline')
  const setup = make()
  guide.prepare(setup, protectedTurn, [])
  guide.bind(setup, protectedTurn, dir)
  const avoid = make([[c, "bad'; now.jsonl\nsecrets.jsonl"]])
  guide.prepare(avoid, protectedTurn, [c])
  check(!protectedTurn.localJob.listedLogs.size, 'Untrusted filenames cannot become command suggestions')
  const py = path.resolve(__dirname, '../runtime/python/python.exe')
  const sample = path.join(dir, 'events.jsonl')
  const results = Array.from({ length: 1000 }, (_, i) =>
    JSON.stringify({
      elapsed: i,
      kind: i === 600 ? 'rare' : 'normal',
      cookie: 'HIDDEN',
      agent: 'HIDDEN',
      id: 'r' + i,
    }),
  )
  fs.writeFileSync(sample, results.join('\n') + '\nmalformed\n{"x":3,"x":4}\n')
  const go = (...args) =>
    cp.spawnSync(py, ['-I', '-B', '-m', 'fc_records', ...args], {
      cwd: dir,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 20000,
    })
  let out = go('events.jsonl', '--limit', '2')
  check(out.status === 0 && !out.stdout.includes('HIDDEN'), 'No raw cookie or agent values returned')
  const data = JSON.parse(out.stdout)
  check(
    data.valid === 1000 && data.invalid === 2 && data.matched === 1000,
    'Reject malformed and duplicate-key records',
  )
  check(
    data.rareExamples[0]?.line === 601 && data.rareExamples[0]?.data.kind === 'rare',
    'A rare record is visible outside the initial sample',
  )
  check(
    data.sample.length === 2 && data.fields.id.partial && data.fields.id.values === 'many',
    'Output stays bounded on high cardinality',
  )
  check(
    JSON.parse(go('events.jsonl', '--top', 'elapsed').stdout).sample[0].line === 1000,
    'Numeric extremes include source lines',
  )
  check(
    JSON.parse(go('events.jsonl', '--where', 'kind=rare').stdout).matched === 1,
    'Follow-up filters scan the full file',
  )
  check(go('events.jsonl', '--where', 'cookie=HIDDEN').status !== 0, 'Private filters rejected')
  check(go('events.jsonl', '--limit', '1000000').status !== 0, 'Oversized sample rejected')
  check(go('..\\events.jsonl').status !== 0, 'Outside path rejected')
  check(go(sample).status !== 0, 'Absolute path rejected')
}
scratch(run)
  .then(() => console.log(n + ' work plan checks passed.'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
