'use strict'
// A few words that ask for a whole program: the list of what it has to do, the start at the end, and the comparison.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-project-'))
process.env.DSH_HOME = path.join(home, 'state')
const whole = require('../app/whole-project.cjs'), { typed } = require('../app/places.cjs'), { Apps } = require('../app/live-app.cjs')
const pass = (s) => console.log('PASS ' + s)
let id = 0
const step = (name, input, said = 'ok') => { const c = 'c' + ++id; return [{ role: 'assistant', content: '', tool_calls: [{ id: c, function: { name, arguments: JSON.stringify(input) } }] }, { role: 'tool', tool_call_id: c, content: said }] }
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true }); fs.writeFileSync(path.join(home, f), s) }
async function main() {
  for (const s of ['build me a web app for shopping', 'i need a small game with ships for my kid', 'Make an app where my team plans its week', 'create a dashboard for these sensor files', 'can you write a program that sorts my photos', 'website for my bakery please, make it nice']) assert.ok(whole.maybe(s), s)
  for (const s of ['how do i build a web app?', 'what is the best app for notes', 'sum up this report', 'explain how a server works', 'fix the bug in line 3', 'write a poem about the sea']) assert.ok(!whole.maybe(s), s)
  pass('a request for a whole program is told from a question about one')

  const ask = 'build me a web app for shopping', points = ['A visitor sees products with pictures and prices.', 'A visitor puts products into a cart.', 'The cart shows the right total.', 'An order is placed and confirmed with a number.', 'An empty name is refused with a message.']
  let calls = 0
  const engine = { json: async () => { calls++; return { choices: [{ message: { content: JSON.stringify({ new_software: true, name: 'Shop App', points }) } }] } } }, signal = new AbortController().signal
  await whole.plan({ engine, ask, folder: home, signal }); await whole.plan({ engine, ask, folder: home, signal }); assert.equal(calls, 1)
  const say = [{ role: 'system', content: 's' }, { role: 'user', content: ask }], one = whole.mark(say, true), two = whole.mark(say, true)
  assert.deepEqual(one, two); assert.match(one[1].content, /4\. An order is placed[^]*folder shop-app[^]*run_app/); assert.equal(typed(one[1].content), ask); assert.equal(say[1].content, ask)
  await whole.plan({ engine: { json: async () => ({ choices: [{ message: { content: JSON.stringify({ new_software: false, name: 'x', points }) } }] }) }, ask: 'create a report on tools', folder: home, signal })
  assert.equal(whole.mark([{ role: 'user', content: 'create a report on tools' }], true)[0].content, 'create a report on tools')
  pass('the list is made once, stays the same, and is never mistaken for words of the person')

  put('shop-app/server.js', "require('node:http').createServer((q,r)=>r.end('x')).listen(process.env.PORT)"); put('shop-app/public/index.html', '<h1>Shop</h1>'); put('sum.py', 'print(1)')
  const tools = [{ function: { name: 'run_app' } }], user = { role: 'user', content: ask }, turn = {}
  const wrote = [user, ...step('write', { file_path: 'shop-app/public/index.html', content: '' }), ...step('write', { file_path: 'shop-app/server.js', content: '' })]
  const forced = (m, t = {}) => whole.start({ messages: m, folder: home, turn: t, tools })?.choices[0].message.tool_calls[0].function
  assert.equal(forced(wrote, turn).arguments, '{"folder":"shop-app"}')
  const ran = [...wrote, ...step('run_app', { folder: 'shop-app' }, 'Running at http://localhost:4310/')]
  assert.equal(forced(ran), undefined)
  const changed = [...ran, ...step('edit', { file_path: 'shop-app/server.js', old_string: 'a', new_string: 'b' })]
  assert.equal(forced(changed).name, 'run_app'); assert.equal(forced([...changed, ...step('web_browser', { action: 'read' }, 'http://localhost:4310/ Shop')]), undefined)
  assert.equal(forced([user, ...step('run_app', { folder: 'shop-app' }, 'Error: ended at once'), ...step('write', { file_path: 'shop-app/server.js', content: '' })]).name, 'run_app')
  assert.equal(forced([user, ...step('write', { file_path: 'sum.py', content: '' })]), undefined, 'a script that only calculates')
  const tired = {}; for (let i = 0; i < 3; i++) forced(wrote, tired); assert.equal(forced(wrote, tired), undefined)
  pass('what was built and never looked at is started, also after a change, and a plain script is not')
  put('todo/list.html', '<h1>List</h1>'); put('todo/other.html', '<h1>Other</h1>')
  const both = [...tools, { function: { name: 'web_browser' } }], page = (m) => whole.start({ messages: m, folder: home, turn: {}, tools: both })?.choices[0].message.tool_calls[0].function
  const one1 = [user, ...step('write', { file_path: 'todo/list.html', content: '' })], tried = [...one1, ...step('web_browser', { action: 'check', url: 'todo/list.html' }, 'List\nhttp://localhost:4310/list.html')]
  assert.deepEqual([page(one1).name, JSON.parse(page(one1).arguments)], ['web_browser', { action: 'check', url: 'todo/list.html' }])
  assert.equal(page(tried), undefined); assert.equal(page([...tried, ...step('edit', { file_path: 'todo/list.html', old_string: 'a', new_string: 'b' })]).name, 'web_browser')
  pass('one page is tried out itself, once, and again only after a change')

  let shown = ''
  const judge = (states) => ({ json: async (_, r) => { shown = r.messages[1].content; return { choices: [{ message: { content: JSON.stringify(Object.fromEntries(states.map((s, i) => [i + 1, { where: 'server.js', state: s }]))) } }] } } })
  const look = (states, t) => whole.review({ engine: judge(states), messages: ran, folder: home, turn: t, signal, capacity: 16000 })
  const t = {}, open = await look(['there', 'there', 'partly', 'missing', 'there'], t)
  assert.match(open, /3\. The cart shows[^]*partly[^]*4\. An order is placed/); assert.doesNotMatch(open, /1\. A visitor/); assert.match(shown, /--- public\/index\.html[^]*--- server\.js/)
  assert.equal(await look(['there', 'there', 'partly', 'missing', 'there'], t), '', 'the same list again brings nothing'); assert.equal(await look(points.map(() => 'there'), {}), '')
  assert.match(await whole.review({ engine: judge([]), messages: [user], folder: path.join(home, 'empty'), turn: {}, signal, capacity: 16000 }), /Nothing that can be started/)
  pass('open points are named once, and a finished project is left alone')

  const added = require('../app/added.cjs'), u = (content) => ({ role: 'user', content }), turn1 = {}, base = [u('make pay.csv, highest first')]
  added.mark(base, turn1, 's1')
  const later = () => [u('make pay.csv, highest first'), ...step('read', { file_path: 'a.csv' }), u('sort it by name instead')], now = later()
  added.mark(now, turn1, 's1'); assert.match(now[3].content, /^<added-by-person>[^]*sort it by name[^]*request before it still counts/); assert.match(added.request(now, 0), /highest first[^]*Added later[^]*sort it by name instead$/)
  const next = [...later(), { role: 'assistant', content: 'Done.' }, u('thanks, now print it')]; added.mark(next, {}, 's1')
  assert.equal(next[3].content, now[3].content, 'the history stays the same'); assert.equal(next.at(-1).content, 'thanks, now print it')
  const short = [u('a summary of the work so far'), ...step('read', { file_path: 'b.csv' })]; added.mark(short, turn1, 's1'); assert.equal(short[0].content, 'a summary of the work so far')
  pass('what is added while a job runs changes the job and does not replace it')

  const apps = new Apps(), a = { log: [], rest: '' }
  apps.hear(a, 'Listening on 4310\n'); assert.match(apps.heard(a, true), /Listening/); assert.equal(apps.heard(a), '')
  apps.hear(a, 'GET /\nTypeError: x is not a function\n    at server.js:3\n'); assert.match(apps.heard(a), /TypeError[^]*server\.js:3/); assert.equal(apps.heard(a), '')
  a.problem = 'ended with exit code 1'; assert.match(apps.heard(a), /does not run any more/)
  pass('a fault inside the server is told once, with its line')

  const source = (f) => fs.readFileSync(path.join(__dirname, '../app', f), 'utf8')
  const made = path.join(home, 'made'); fs.mkdirSync(path.join(made, 'General'), { recursive: true })
  const create = new Function('path', 'fs', 'work', 'online', 'view', 'bridge', 'return ' + /\n {8}create: (\(name\) => \{[\s\S]*?\n {8}\}),/.exec(source('host.cjs'))[1])(path, fs, path.join(made, 'General'), true, { webContents: { send() {} } }, {})
  for (const name of ['Taxes (2024)', "O'Brien house", 'Müller & Söhne', 'Budget, spring', 'Year+1', '2024', 'Log review', 'a.b']) assert.equal(create(name), path.join(made, name))
  assert.deepEqual(fs.readdirSync(made).length, 9)
  for (const name of ['a/b', 'a\\b', '..\\out', 'C:x', 'what?', 'a*', 'a|b', '"a"', 'a\nb', 'Taxes [2024]']) assert.throws(() => create(name), /cannot contain/, name)
  for (const name of ['', '.', '..', '.git', ' a', 'x.', 'x ', 'con', 'NUL.txt', 'com1', 'x'.repeat(72)]) assert.throws(() => create(name), /does not work for a folder/, name)
  pass('a project may have every name that Windows and PowerShell accept, and a refusal names the reason')

  // The dialog of the top bar with a text inside: what closes it, and what does not.
  const bar = source('bar.js'), box = { open: true, getBoundingClientRect: () => ({ left: 100, right: 500, top: 100, bottom: 400 }) }, panel = {}, text = { matches: (s) => s === 'textarea' }, told = []
  const reset = new Function('$', 'hide', 'toast', 'let unsaved = false, pressedBeside = false\n' + /\n(?:const beside|\$\('dialog'\)\.onclick)[\s\S]*?(?=\n\nfunction field)/.exec(bar)[0] + '\nreturn () => (unsaved = false)')((id) => (id === 'dialog' ? box : panel), () => (box.open = false), (t) => told.push(t))
  const drag = (from, to, x) => { assert.notEqual(box.onpointerdown?.({ target: from, clientX: 300, clientY: 200, ...(from === box && { clientX: 20 }) }), false, 'false would cancel the press, and no field could be clicked'); box.onclick({ target: to, clientX: x, clientY: 200 }) }
  const escape = (target = box) => { let kept = false; box.oncancel?.({ target, preventDefault: () => (kept = true) }); return kept }
  drag(text, box, 20); assert.equal(box.open, true, 'marking text past the edge closes nothing')
  drag(box, box, 20); assert.equal(box.open, false, 'a click beside it does'); assert.equal(escape(), false)
  box.open = true; panel.oninput?.({ target: text }); drag(box, box, 20); assert.equal(box.open, true, 'typed text is kept once'); assert.match(told[0], /still here/); drag(box, box, 20); assert.equal(box.open, false)
  panel.oninput?.({ target: text }); assert.deepEqual([escape({}), escape(), escape()], [false, true, false], 'the same for Escape, and a file dialog inside is no Escape')
  panel.oninput?.({ target: text }); reset(); assert.equal(escape(), false); panel.oninput?.({ target: { matches: () => false } }); assert.equal(escape(), false, 'a search field is no text to keep')
  assert.match(bar, /function modal\([^)]*\) \{\n  unsaved = false/); assert.match(bar, /const change = \(\) => \{\n    unsaved = true/)
  // These two stay open after they saved. The text is in a file then, so closing asks nothing.
  for (const [f, open, button] of [['export.js', 'exportPanel', 'Save Word'], ['desk-panel.js', 'filePanel', 'Save as…']]) for (const canceled of [false, true]) {
    const parts = {}, $ = (id) => (parts[id] ||= { value: 'x', open: true, isConnected: true, add() {}, focus() {} }), buttons = {}
    const run = new Function('$', 'modal', 'btn', 'api', 'err', 'field', 'toolbox', 'exportPanel', 'Option', 'let unsaved = true\n' + source(f) + `\nreturn { open: ${open}, unsaved: () => unsaved }`)($, () => {}, (label, _s, go) => (buttons[label] = { go }), { report: async (x) => (x.type === 'load' ? { sid: 'a', answer: '', project: 'General' } : { canceled, name: 'a', size: 1 }) }, String, () => '', null, null, class {})
    await run.open(); await buttons[button].go(); assert.equal(run.unsaved(), canceled, f)
  }
  pass('typed text is not lost by a slip of the mouse')
  console.log('ProjectChecks passed')
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true }))
