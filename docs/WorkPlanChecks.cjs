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
    'fix and run tests, read-only',
    'explain a log',
    'open the browser',
    'just explain how to investigate logs',
    'Find the latest revision of the contract and update the date to 2025',
    'Look at my essay, my teacher wants a revision: fix the introduction',
    'Find who introduced the new vacation rule in the minutes and update the handbook',
    'Fix the invoice, show me what you changed, and commit to the new due date of 1 March',
    'check the letter for who is to blame and correct the tone',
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
    offered(b, 'pwsh') && !guide.allows(e, call('edit', { file_path: 'shared.py' })),
    'No edit before the requested history was checked',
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
    e.history.includes('a12abcd') && !e.diff && !guide.allows(e, call('write', { file_path: 'new.txt' })),
    'Commit titles alone cannot support blame',
  )
  const d = call('pwsh', { command: 'git log -p -- shared.py' }, 'diff')
  const diff = runStep([[d, 'commit a12abcd\ndiff --git a/shared.py b/shared.py\n@@ -1 +1 @@\n-abc\n+def']])
  check(e.diff && offered(diff, 'edit'), 'Patch evidence restores editing')
  check(JSON.stringify(runStep().messages).includes('a12abcd'), 'Evidence retained without full turn text')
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
  // Access outside the project belongs to Ask and Full access. See AccessChecks.cjs.
  check(!guide.allows(e, call('edit', { file_path: '../unread.txt' })), 'An unread file elsewhere is protected too')
  check(
    !guide.allows(e, call('edit', null)) && !guide.allows(e, call('edit', [])),
    'Malformed arguments rejected',
  )
  check(guide.bind(make(), a, path.dirname(dir)).notice, 'Changed project stops work')
  for (const q of ['find when the bug was introduced and fix it', 'which revision broke the build? fix it', 'find the last commit to main that broke login and fix it', 'which commit is to blame for the crash? repair it'])
    check(guide.classify(q)?.history, 'The history of a fault is looked up · ' + q)
  // An order to commit is no question about the history, whatever else the request says to check. Issue 113 has the first one.
  const orders = [
    'In the Git repository at git_w14_workflow/, read AGENTS.md first to follow its commit rules, create and switch to a new branch named fix/timeout-clamp, update TIMEOUT_SEC in config.py from 120 to 45, check the git diff, and stage and commit the change cleanly.',
    'Fix the typo in app.py, check that it runs and commit it',
    'Find the bug in cart.py, fix it and commit the fix',
    'Update app.py and show me what you commit',
    'Fix the bug and show me the commit message',
    'Refactor utils.py, check the tests pass, and make separate commits',
  ]
  for (const q of orders) {
    const t = intent(q), body = make()
    guide.prepare(body, t, [])
    check(!t.localJob?.needHistory && (!t.localJob || guide.allows({ ...t.localJob, folder: dir }, call('write', { file_path: 'fresh.txt' }))), 'An order to commit asks for no history · ' + q.slice(0, 60))
  }
  for (const q of ['Find the commit that introduced the crash, fix it and commit the fix', 'Check the last commit, it broke the login. Fix it', 'Look at commit a1b2c3d and fix what it did wrong', 'Show me the commits that touched auth.py and fix the bug', 'Use git blame to see who changed tax.py, then correct it'])
    check(guide.classify(q)?.history, 'A question about a commit that is there still looks it up · ' + q)
  // The rules of the app send the model to git_ops, so what it shows counts as well.
  const looked = (...steps) => {
    const t = intent('Which commit broke the login? Fix it.'), pairs = steps.map(([args, out], i) => [call('git_ops', args, 'g' + i), typeof out === 'string' ? out : JSON.stringify(out)])
    guide.prepare(make(pairs), t, pairs.map((p) => p[0]))
    guide.bind(make(), t, dir)
    return guide.allows(t.localJob, call('write', { file_path: 'other.txt' }))
  }
  const titles = [{ action: 'log' }, { action: 'log', commits: ['a12abcd (HEAD -> main) second', '8234acd first'], exitCode: 0, stderr: '' }]
  const change = { action: 'diff', stat: ' login.py | 2 +-', diff: 'diff --git a/login.py b/login.py\n@@ -1 +1 @@\n-abc\n+def' }
  check(!looked(titles), 'Titles from git_ops alone do not support blame either')
  check(looked(titles, [{ action: 'diff', ref: 'HEAD~1' }, change]), 'A log and the diff of a commit from git_ops are enough')
  check(!looked(titles, [{ action: 'diff' }, change]), 'Unsaved work is not the history')
  const long = JSON.stringify({ ...change, diff: change.diff + 'x\n'.repeat(9000) }).slice(0, 9000) + '\n[output shortened, all of it is in a file]'
  check(looked(titles, [{ action: 'diff', ref: 'a12abcd~1' }, long]), 'A long diff that was shortened counts too')
  check(looked([{ action: 'history' }, titles[1]], [{ action: 'diff', ref: 'HEAD~1' }, change]), 'Other names of the same action count')
  const bare = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-bare-'))
  check(looked([{ action: 'log' }, await require('../app/dev-workbench.cjs').gitOps({ action: 'log' }, bare)]), 'A folder without a repository has no history to check')
  const pass = call('pwsh', { command: 'python test_pages.py' }, 'pass')
  runStep([[pass, 'PASS 20/20 runs']])
  check(e.test && e.attempts === 1, 'A passing marker is tracked once')
  runStep([[pass, 'PASS 20/20 runs']])
  check(e.attempts === 1, 'Repeated evidence does not count twice')
  check(
    JSON.stringify(runStep().messages).includes('PASS 20/20 runs'),
    'Preserve exact observed check counts through context reduction',
  )
  runStep([[call('pwsh', { command: 'test suite' }, 'mixed'), '51 passed, 1 failed']])
  check(!e.test && !e.testLines.length, 'Mixed outcomes invalidate the previous result')
  runStep([[call('pwsh', { command: 'test suite' }, 'repeat'), 'PASS rerun']])
  runStep([[call('edit', { file_path: 'shared.py' }, 'change'), 'Updated']])
  check(!e.test, 'Editing invalidates a previous test marker')
  const huge = runStep([[call('read', { file_path: source }, 'more'), 'A'.repeat(20000) + 'END']])
  check(
    huge.messages.some((m) => m.role === 'tool' && m.content.length === 20003),
    'Results of the current turn reach the model whole',
  )
  const miss = runStep([
    [call('grep', {}, 'm1'), 'No matches found'],
    [call('grep', {}, 'm2'), 'No matches found'],
  ])
  check(
    offered(miss, 'grep') && offered(miss, 'read') && /inconclusive twice\. Do not use glob or grep/.test(JSON.stringify(miss.messages)),
    'Repeated empty searches ask for a change of strategy, and the list of tools stays whole',
  )
  runStep([[call('read', { file_path: source }, 'between'), 'text']])
  const packed = 'No matches found\n\nNot searched, because packed: a.log.gz. In run_python'
  check(/inconclusive twice/.test(JSON.stringify(runStep([[call('grep', {}, 'm3'), packed], [call('grep', {}, 'm4'), packed]]).messages)), 'Also when packed files are named')
  const failedRead = runStep([
    [call('read', { file_path: 'unknown.txt' }, 'unknown'), 'Error: cannot read this file'],
  ])
  check(
    offered(failedRead, 'edit') && offered(failedRead, 'read') && !guide.allows(e, call('edit', { file_path: 'unknown.txt', old_string: 'a', new_string: 'b' })),
    'No blind edits following an unsuccessful read, although the list of tools stays whole',
  )
  const partial = intent(text)
  guide.prepare(make([], ['read']), partial, [])
  check(!partial.localJob, 'Partial capability sets do not enter the terminal plan')
  const logTurn = intent('hey pls investigate a big jsonl log in here and give me the timeline')
  const first = make()
  guide.prepare(first, logTurn, [])
  guide.bind(first, logTurn, dir)
  check(JSON.stringify(first.messages).includes('Do not guess file names'), 'Discover actual log filename before terminal use')
  const c = call('glob', { pattern: '*.jsonl' }, 'ls')
  const named = make([[c, 'alpha.jsonl']])
  guide.prepare(named, logTurn, [c])
  check(
    offered(named, 'pwsh') && JSON.stringify(named.messages).includes("'alpha.jsonl'"),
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
  check(out.status === 0 && out.stdout.includes('HIDDEN'), 'Every field stays visible for log analysis')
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
  check(JSON.parse(go('events.jsonl', '--where', 'cookie=HIDDEN').stdout).matched === 1000, 'Any field can be filtered')
  const nested = Array.from({ length: 200 }, (_, i) => ({ '@timestamp': '2026-03-01T10:00:00Z', event: { code: i % 4 ? 4624 : 4625, tags: ['x'] }, source: { ip: '192.0.2.' + (i % 5) }, blocked: i === 7, big: Object.fromEntries(Array.from({ length: 170 }, (_, k) => ['f' + k, k])) }))
  fs.writeFileSync(path.join(dir, 'nested.ndjson'), nested.map((x) => JSON.stringify(x)).join('\n'))
  const deep = JSON.parse(go('nested.ndjson', '--limit', '2').stdout), where = (s) => JSON.parse(go('nested.ndjson', '--where', s).stdout)
  check(deep.valid === 200 && deep.fields['event.code'].values['4625'] === 50 && deep.fields['source.ip'] && deep.utcTextRanges['@timestamp'] && deep.sample[0].data['event.code'] === 4625, 'Nested events are counted under dotted names')
  check(deep.fieldsNotShown.includes('event.tags') && /^and \d+ more$/.test(deep.fieldsNotShown.at(-1)), 'Fields that were left out are named')
  fs.writeFileSync(path.join(dir, 'long.ndjson'), JSON.stringify({ message: 'x'.repeat(300) }) + '\n' + JSON.stringify({ message: 'short' }))
  check(!JSON.parse(go('long.ndjson').stdout).fieldsNotShown, 'A field that is shown is not named as left out')
  check(where('event.code=4625').matched === 50 && where('blocked=true').matched === 1 && where('event.tags=x').matched === 200 && where('@timestamp=2026-03-01T10:00:00Z').matched === 200, 'A filter reaches nested values')
  check(where('event.cod=4625').noSuchField?.[0] === 'event.cod' && !where('event.code=1').noSuchField, 'A misspelled field is no finding of zero')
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
