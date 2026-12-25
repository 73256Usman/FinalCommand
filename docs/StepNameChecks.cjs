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
const { fcStep, FC_ICONS, FC_STEPS, FC_ACTIONS } = new Function(
  'react_jsx_runtime',
  page.slice(from, to) + 'return{fcStep,FC_ICONS,FC_STEPS,FC_ACTIONS}',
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
const css = fs.readFileSync(path.join(app, 'steps.css'), 'utf8')
assert(css.includes('drop-shadow(0 0 3px color-mix(in srgb, var(--fc-accent)'))
const colors = Object.fromEntries([...fs.readFileSync(path.join(app, 'colors.css'), 'utf8').matchAll(/(--c-[\w-]+): (.+);/g)].map((m) => [m[1], m[2]]))
for (const m of css.replace(/var\((--c-[\w-]+)\)/g, (_, name) => colors[name]).matchAll(/#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/g)) {
  const [r, , b] = m.slice(1).map((x) => parseInt(x, 16))
  assert(b - r < 14, m[0] + ' is blue, the glow of the app is white')
}
console.log('PASS the light of the steps is the white of the message box')
