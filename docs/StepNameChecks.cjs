'use strict'
// Every tool has a name a person understands and an icon, and the steps glow like the message box.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert')
const root = path.resolve(__dirname, '..'),
  app = path.join(root, 'app')
const page = fs.readFileSync(
  path.join(root, 'runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js'),
  'utf8',
)
const from = page.indexOf('const FC_ICONS='),
  to = page.indexOf('exports.fcIcon=', from)
assert(from > 0 && to > from, 'The step icons are missing from the page')
const draw = (type, props) => ({ type, props })
const { fcStep, fcSaid, fcStage, fcRow, FC_ICONS, FC_STEPS, FC_ACTIONS } = new Function(
  'react_jsx_runtime',
  page.slice(from, to) + 'return{fcStep,fcSaid,fcStage,fcRow,FC_ICONS,FC_STEPS,FC_ACTIONS}',
)({ jsx: draw, jsxs: draw })
const known = new Set([...FC_STEPS.flatMap((s) => s[0].split(' ')), ...Object.keys(FC_ACTIONS)])
const offered = new Set()
for (const file of fs.readdirSync(app).filter((f) => f.endsWith('.cjs'))) {
  const text = fs.readFileSync(path.join(app, file), 'utf8')
  for (const m of text.matchAll(/(?:defineTool\(\{|registerTool\(\{|\btool\(\{?)\s*(?:name:\s*)?['"`]([a-z][a-z_]+)['"`]/g))
    offered.add(m[1])
}
for (const g of Object.values(require(path.join(app, 'tool-groups.cjs')).GROUPS ?? {}))
  for (const name of g.tools) if (typeof name === 'string') offered.add(name)
assert(offered.size > 15, 'Too few tools were found: ' + offered.size)
const nameless = [...offered].filter((name) => !known.has(name))
assert.deepEqual(nameless, [], 'These tools have no name and icon of their own')
console.log('PASS all ' + offered.size + ' tools have a plain name and an icon')
for (const [names, kind, doing, done] of FC_STEPS) {
  assert(FC_ICONS[kind], names + ' has no icon')
  assert(!/_|tool call/i.test(doing + done), names)
}
assert.equal(fcStep('read', '{"file_path":"C:\\\\a\\\\b\\\\plan.md"}', 'running').title, 'Reading file')
assert.equal(fcStep('read', '{"file_path":"C:\\\\a\\\\b\\\\plan.md"}', 'ok').summary, 'plan.md')
assert.equal(fcStep('run_python', '{"code":"# Add up the hours\\nprint(1)"}', 'ok').summary, 'Add up the hours')
assert.equal(fcStep('run_python', '{"code":"x"}', 'ok', '', false, '{"exitCode": 1}').title, 'Running code failed')
assert.equal(fcStep('mcp__shop__list_orders', '{}', 'running').title, 'Using shop list orders')
for (const raw of ['', '{', 'null', '[]', '"a"', undefined]) fcStep('run_python', raw, 'running')
console.log('PASS a step says what it does, names the file without its folders and admits a failure')
// While the model works: a short message in plain words, and one line that counts the steps.
assert.deepEqual(fcSaid("Okay, the user wants a report. I'll read the plan first, so I know what it has to say. Then what?"), ["I'll read the plan first, so I know what it has to say."])
assert.deepEqual(fcSaid('The tests timed out after 60 seconds. The database stays open. Let me give each request its own connection.'), [
  'The tests timed out after 60 seconds.',
  'Let me give each request its own connection.',
])
for (const inner of ['Let me call run_python with the code.', 'The user said no.', '{"code": "x"}', '1. read\n2. write', 'Hmm, wait.', 'Should I ask?', '```\nThis is code here.\n```', '', undefined])
  assert.deepEqual(fcSaid(inner), [], 'Not for the person: ' + inner)
assert.deepEqual(fcSaid('The plan is ready. Now I write the first pa', false), ['The plan is ready.'], 'half a sentence was shown')
const did = (name, args, content = '', more = {}) => ({ kind: 'tool-result', call: { name, argsRaw: JSON.stringify(args) }, content: [{ type: 'text', text: content }], ...more })
const does = (name, args) => ({ name, phase: 'running', args: { has: (k) => k in args, complete: () => true, textPrefix: (k) => args[k] } })
// While it thinks, the line follows the newest whole sentence, also in a thought that is long or has code in it.
assert.deepEqual(fcSaid('The plan is ready. The test comes next. Now I write the first pa', false, true), ['The test comes next.'])
assert.deepEqual(fcSaid('The plan is ready. '.repeat(400) + 'The test comes next. And th', false, true), ['The test comes next.'])
assert.deepEqual(fcSaid('The plan is ready.\n```\n' + 'The code runs here.\n'.repeat(90), false, true), [], 'code was shown as a thought')
const row = (tools, said = [], more = {}) => fcRow({ tools, said, thinks: [], closed: false, lead: false, ...more })
const work = [did('read', { file_path: 'C:\\a\\plan.md' }), did('write', { file_path: 'a/x.py' }), did('write', { file_path: 'a/y.py' }), did('edit', { file_path: 'a/x.py' }), did('run_python', { code: '1' }, '{"exitCode": 1}'), did('pwsh', { command: 'dir' })]
let shown = row(work, ['The plan is clear.'])
assert.deepEqual([shown.note, shown.title, shown.detail], [['The plan is clear.'], 'Read plan.md, wrote x.py and y.py, ran 2 commands', '1 failed'])
shown = row([...work, does('read', { file_path: 'a/z.md' })], ['The plan is clear.'])
assert.deepEqual([shown.title, shown.detail, shown.kind], ['Reading file', 'z.md', 'read'])
shown = row(work)
assert.deepEqual([shown.note, shown.title], [['Read plan.md, wrote x.py and y.py, and ran 2 commands.'], '6 steps'], 'a model that says nothing still gets a message')
assert.deepEqual(row(work, ['It is clear.'], { lead: true }).note, [], 'the model has just written a message itself')
shown = row([], [], { thinks: ['It is Paris.'] })
assert.deepEqual([shown.note, shown.title, shown.detail], [[], 'Reasoning', 'It is Paris.'], 'a thought alone is not a message')
shown = row(work, ['The plan is clear.'], { thinks: ['Everything is done.'] })
assert.deepEqual([shown.note, shown.title, shown.detail], [['The plan is clear.'], 'Reasoning', 'Everything is done.'], 'a thought that no step followed must not stay in the chat')
shown = row(work, ['The plan is clear.'], { thinks: ['Everything is done.'], closed: true })
assert.deepEqual([shown.note, shown.title], [['The plan is clear.'], 'Read plan.md, wrote x.py and y.py, ran 2 commands'])
assert.equal(row([did('edit', { file_path: 'a/x.py' }, 'no', { isError: true, error: { code: 'APPROVAL_REJECTED' } })], ['x'], { closed: true }).detail, '', 'what the person refused did not fail')
assert.equal(row([did('pwsh', { command: 'dir' }, 'aborted', { isError: true, error: { code: 'ABORTED' } })], ['x'], { closed: true }).detail, '', 'what the person stopped did not fail')
assert.equal(row([does('ask_user_question', {})]).title, 'Waiting for your answer', 'the test workflow looks for these words')
for (let step = 0, last = 0; step < 300; last = fcStage(step++)) assert(fcStage(step) - last < 2 && fcStage(step) >= last)
assert(fcStage(300) < 30, 'a long job has too many messages')
console.log('PASS a message in plain words stands above one line that counts the steps')
// Both stay in the chat above the answer. The page and the settings file have to know the same choices.
const chat = (name) => fs.readFileSync(path.join(root, 'runtime', 'harness', 'node_modules', '@deepseek-ai', 'dsh-client-ui-chat', 'lib', name), 'utf8')
const choices = ['client.js', 'index.js'].map((name) => chat(name).match(/COLLAPSE_TIMINGS ?= ?\[(.+?)\]/)[1].match(/[\w-]+/g))
assert.deepEqual(choices[0], choices[1])
const timing = new Function(chat('client.js').match(/const defaultCollapseTiming=[^;]+;/)[0] + 'return defaultCollapseTiming')()
assert.deepEqual(['compact', 'standard', 'detailed'].map(timing), ['never', 'never', 'completion'])
assert(chat('client.js').match(/"settings\.collapse\.never":/g).length === chat('client.js').match(/"settings\.collapse\.completion":/g).length, 'a language has no name for the new choice')
console.log('PASS the message and its line stay in the chat above the answer')
const css = fs.readFileSync(path.join(app, 'steps.css'), 'utf8')
assert(css.includes('drop-shadow(0 0 3px color-mix(in srgb, var(--fc-accent)'))
const colors = Object.fromEntries([...fs.readFileSync(path.join(app, 'colors.css'), 'utf8').matchAll(/(--c-[\w-]+): (.+);/g)].map((m) => [m[1], m[2]]))
for (const m of css.replace(/var\((--c-[\w-]+)\)/g, (_, name) => colors[name]).matchAll(/#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/g)) {
  const [r, , b] = m.slice(1).map((x) => parseInt(x, 16))
  assert(b - r < 14, m[0] + ' is blue, the glow of the app is white')
}
console.log('PASS the light of the steps is the white of the message box')
