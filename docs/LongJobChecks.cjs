'use strict'
// What keeps a long job quick and right: pictures are looked at once, cuts stay where they are, results are checked early.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-long-')))
process.env.DSH_HOME = path.join(home, 'home')
process.env.FC_KEEP = path.join(home, 'keep')
const work = path.join(home, 'work')
fs.mkdirSync(path.join(work, 'out'), { recursive: true })
fs.mkdirSync(path.join(process.env.DSH_HOME, 'temp'), { recursive: true })
const vision = require('../app/vision.cjs'), overflow = require('../app/overflow.cjs')
const { defects } = require('../app/defects.cjs')
const { runPython } = require('../app/local-tools.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const py = (code) => runPython({ code, cwd: work, timeoutMs: 60000 })
const text = (m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => p.text || '').join('\n'))
const pictures = (ms) => ms.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url') : [])).length

async function main() {
  await py(`from PIL import Image, ImageDraw, ImageFont
f = ImageFont.truetype('arial.ttf', 50)
for i in range(10):
    p = Image.new('RGB', (700, 160), 'white'); ImageDraw.Draw(p).text((30, 50), f'Gauge {i} shows {i * 11 + 100} bar', fill='black', font=f); p.save(f'g{i}.png')`)
  const url = (i) => 'data:image/png;base64,' + fs.readFileSync(path.join(work, `g${i}.png`)).toString('base64')
  const opened = (i) => [
    { role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name: 'read_image', arguments: JSON.stringify({ file_path: `g${i}.png` }) } }] },
    { role: 'tool', tool_call_id: 'c' + i, content: `<path>shots\\g${i}.png</path>\n<type>image</type>\n<content>\nimage/png image\n</content>` },
    { role: 'user', content: [{ type: 'text', text: 'Attached image(s) from tool result:' }, { type: 'image_url', image_url: { url: url(i) } }] },
  ]
  const chat = (k) => { const ms = [{ role: 'system', content: 's' }, { role: 'user', content: 'Read every gauge.' }, ...Array.from({ length: k }, (_, i) => opened(i)).flat()]; vision.label(ms); return ms }
  const one = chat(2)
  assert.match(text(one.at(-1)), /^<system-reminder>The picture from the result above: shots\\g1\.png<\/system-reminder>\s*$/)
  assert.equal(pictures(one), 2)
  const wish = [{ role: 'system', content: 's' }, { role: 'user', content: [{ type: 'text', text: 'Attached image(s) are mine. What is on them?' }, { type: 'image_url', image_url: { url: url(0) } }] }]
  vision.label(wish)
  assert.match(text(wish[1]), /^Attached image\(s\) are mine/)
  require('../app/added.cjs').mark(one, {}, 'x')
  assert.doesNotMatch(JSON.stringify(one.map(text)), /added-by-person/)
  pass('a picture opened by a tool is named as that and never as a wish of the person')

  const done = new Set()
  const few = chat(8); await vision.settle(few, { done })
  assert.equal(pictures(few), 8)
  const many = chat(9); await vision.settle(many, { done })
  assert.equal(pictures(many), 1)
  assert.match(text(many[4]), /shots\\g0\.png was looked at in an earlier step[\s\S]*Gauge 0 shows 100 bar[\s\S]*read_image/)
  const next = chat(10); await vision.settle(next, { done })
  assert.deepEqual(next.slice(0, 26).map(text), many.slice(0, 26).map(text), 'the earlier part stays as it was')
  assert.equal(pictures(next), 2)
  const mine = [{ role: 'system', content: 's' }, { role: 'user', content: [{ type: 'text', text: 'Compare them.' }, ...Array.from({ length: 10 }, (_, i) => ({ type: 'image_url', image_url: { url: url(i) } }))] }]
  await vision.settle(mine, { done: new Set() })
  assert.equal(pictures(mine), 8)
  assert.match(text(mine[1]), /Gauge 9 shows 199 bar/)
  pass('many pictures become text once they were looked at, and too many new ones never stop a job')

  // A result of an earlier request is cut down, so the engine reads the pictures behind it once more.
  {
    const read = new (require('../app/as-read.cjs').AsRead)(), long = 'x'.repeat(9000)
    const job = (k, said = long, ...more) => { const ms = chat(k); ms.splice(1, 0, { role: 'user', content: 'Read it.' }, ...opened(9), { role: 'assistant', content: '', tool_calls: [{ id: 'f', function: { name: 'read', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'f', content: said }); vision.label(ms); return [...ms, ...more] }
    const short = 'x\n\n[... 8998 chars omitted (1 total lines). Call read for all of it. ...]\n\nx'
    assert.equal(read.shorter('s', job(2)), -1, 'nothing was read yet')
    read.keep('s', job(2))
    assert.equal(read.shorter('s', job(3)), -1, 'nothing was cut down')
    const from = read.shorter('s', job(3, short))
    assert.equal(job(3, short)[from].tool_call_id, 'f')
    assert.equal(read.shorter('t', job(3, short)), -1, 'another chat')
    const worded = new Set(), now = job(3, short)
    await vision.settle(now, { done: worded, more: true, from })
    assert.deepEqual(now.map((m) => pictures([m])).filter(Boolean), [1, 1], 'the picture before the cut, and the newest, which was not looked at yet')
    assert.equal(pictures([now[4]]), 1)
    read.keep('s', now)
    assert.equal(read.shorter('s', job(4, short)), -1, 'only once')
    const card = job(3, short); await vision.settle(card, { done: new Set(), more: true, from, before: true })
    assert.equal(pictures(card), 4, 'on the card those of this request stay')
    const next = job(3, short, { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'And the total?' }); await vision.settle(next, { done: new Set(), more: true, from, before: true })
    assert.equal(pictures(next), 1, 'and those of an earlier one do not')
  }
  pass('pictures that were looked at are not read once more when something before them was cut down')

  // Cuts stay where they are while the job goes on.
  const line = (s, i) => Array.from({ length: 150 }, (_, k) => `${s} row ${k} value ${k * i + 7}`).join('\n')
  const steps = (k) => [{ role: 'system', content: 's' }, { role: 'user', content: 'Sum it all.' }, ...Array.from({ length: k }, (_, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 't' + i, function: { name: 'read', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 't' + i, content: line('set' + i, i + 1) }]).flat()]
  const size = (ms) => ms.reduce((s, m) => s + text(m).length, 0) / 3.2
  const kept = new Map(), gone = new Set(), room = 12000
  let before = null, changed = 0, cuts = 0
  for (let k = 8; k < 40; k++) {
    const ms = steps(k)
    overflow.again(ms, { kept, gone })
    if (size(ms) > room) {
      cuts++
      await overflow.squeeze(ms, { over: size(ms) - room, slack: room / 5, spill: () => '', kept })
      if (size(ms) > room) await overflow.trim(ms, { target: room, low: room * 0.8, measure: async (x) => size(x), spill: () => '', kept, gone })
    }
    assert.ok(size(ms) <= room, 'it fits')
    if (k < 26) assert.equal(ms.at(-1).content, line('set' + (k - 1), k), 'the newest result is whole')
    assert.match(ms.at(-1).content, new RegExp(`^set${k - 1} row 0 [\\s\\S]*set${k - 1} row 149 `))
    if (before && before.some((m, i) => i < before.length - 1 && text(m) !== text(ms[i] || {content: ''}))) changed++
    before = ms
  }
  assert.ok(changed <= 12 && changed >= 1, `the start of the chat changed in ${changed} of 32 steps`)
  pass(`a full chat keeps its beginning, so it is not read again at each step (${changed} of 32 steps changed it)`)

  // What the person types now is never taken for an old step, and one chat never touches another.
  const talk = (...x) => [{ role: 'system', content: 's' }, ...x.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }))]
  const left = new Set(), first = talk('A story in three parts', 'Part 1', 'next', 'Part 2', 'next', 'Part 3 ' + 'x'.repeat(2560), 'next')
  overflow.again(first, { gone: left })
  await overflow.trim(first, { target: 810, measure: async (x) => size(x), spill: () => '', gone: left })
  const typedLast = (ms) => ms.findLast((m) => m.role === 'user' && !m.content.startsWith('<')).content
  assert.ok(left.size && typedLast(first) === 'next')
  const later = talk('A story in three parts', 'Part 1', 'next', 'Part 2', 'next', 'Part 3 ' + 'x'.repeat(2560), 'next', 'Part 4', 'next', 'Part 5', 'next')
  overflow.again(later, { gone: left })
  assert.deepEqual(later.slice(1).filter((m) => m.role === 'user' && !m.content.startsWith('<')).map((m) => m.content), ['next', 'next', 'next', 'next'], 'only the steps that were left out before are gone')
  assert.equal(typedLast(later), 'next')
  const { Bridge } = require('../app/provider.cjs'), { Engine } = require('../app/engine.cjs')
  let prose = ''
  const sentOn = [], server = require('node:http').createServer(async (q, r) => { let all = ''; for await (const x of q) all += x; sentOn.push(JSON.parse(all)); if (prose && sentOn.at(-1).stream) return r.writeHead(200, { 'content-type': 'text/event-stream' }).end([{ delta: { content: prose } }, { delta: {}, finish_reason: 'stop' }].map((c) => `data: ${JSON.stringify({ choices: [{ index: 0, ...c }] })}\n\n`).join('') + 'data: [DONE]\n\n'); r.setHeader('content-type', 'application/json'); r.end('{"choices":[{"message":{"content":"ok"}}]}') })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const eng = new Engine(() => {}, () => false)
  Object.assign(eng, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 8192, loaded: true, capabilities: { hasThink: true } } })
  // Like the real tokenizers: one token for each digit, a quarter for a letter.
  eng.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: { length: Math.ceil(b.content.replace(/\d/g, '').length / 4 + (b.content.match(/\d/g) || []).length) } } : { choices: [{ message: { content: '- Fact: x' } }] })
  let mode = 'chat'
  const bridge = new Bridge(eng, () => ({ mode, quant: 'auto', backend: 'auto', ctx: 8192, level: 0, max: 1024, idle: 10 }), process.env.DSH_HOME, work)
  await bridge.listen()
  const say = async (sid, messages, more = {}) => {
    const r = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid, ...more }, body: JSON.stringify({ model: 'local', messages }) })
    return { status: r.status, said: await r.text(), heard: r.ok ? sentOn.at(-1).messages.filter((m) => m.role === 'user').map(text) : [] }
  }
  try {
    const table = 'Rent of the month ' + 'word '.repeat(550), full = talk('A story', 'Fine.', 'next', ...Array.from({ length: 24 }, (_, i) => (i % 2 ? table + i : 'Fine.')), 'Fine.', 'What now?')
    assert.equal((await say('one', full)).status, 200)
    assert.ok(bridge.gone.get('one').size, 'old steps were left out')
    assert.equal((await say('one', [...full, { role: 'assistant', content: 'Fine.' }, { role: 'user', content: 'next' }])).heard.filter((x) => !x.startsWith('<')).at(-1), 'next')
    assert.deepEqual((await say('two', talk('Tell me a story', 'Fine.', 'next', 'Fine.', 'next'))).heard.filter((x) => !x.startsWith('<')), ['Tell me a story', 'next', 'next'])
    assert.equal((await say('one', talk('A story', 'Fine.', 'next'))).heard.filter((x) => !x.startsWith('<')).at(-1), 'next', 'also after the person went back in the chat')
    pass('a short word such as next always reaches the model, in the same chat and in another one')

    // Issue 86: with another list of tools the engine reads the whole chat again, and once more in the step after it.
    const own = eng.json, asks = [], tools = ['read', 'glob', 'write', 'edit', 'run_python', 'pwsh'].map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' }, code: { type: 'string' } } } } }))
    eng.json = async (u, b, ...x) => (b.tools && u.includes('chat') && asks.push(b), own(u, b, ...x))
    prose = 'Here it is:\n```js\nfunction add(a, b) {\n  return a + b\n}\nmodule.exports = { add }\n```'; mode = 'work'
    const r86 = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'wire' }, body: JSON.stringify({ model: 'local', stream: true, tools, messages: talk('Create the file util.js with a function add(a, b) that returns the sum.') }) })
    await r86.text(); prose = ''; mode = 'chat'; eng.json = own
    const saves = asks.filter((b) => JSON.stringify(b.messages).includes('You printed'))
    assert.ok(saves.length && saves.every((b) => JSON.stringify(b.tools) === JSON.stringify(sentOn.at(-1).tools)), 'code that was only shown is saved with the same list of tools: ' + JSON.stringify([asks.length, saves.map((b) => b.tools.length), sentOn.at(-1).tools?.length]))
    pass('asking for the forgotten save keeps the list of tools, so the chat is not read again')
    // With the whole list the model may pick another tool. Then the right one is asked for by name.
    const wrote = { file_path: 'util.js', content: 'function add(a, b) { return a + b }' }, picks = []
    eng.json = async (u, b, ...x) => { if (u === '/completion') { picks.push(b.prompt); return { content: JSON.stringify({ tool: 'write', arguments: wrote }) } } if (b.tools && u.includes('chat')) return { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'c', type: 'function', function: { name: 'glob', arguments: '{"pattern":"*"}' } }] } }] }; return own(u, b, ...x) }
    prose = 'Here it is:\n```js\nfunction add(a, b) {\n  return a + b\n}\nmodule.exports = { add }\n```'; mode = 'work'
    const saved = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'wire2' }, body: JSON.stringify({ model: 'local', stream: true, tools, messages: talk('Create the file sum.js with a function add(a, b) that returns the sum.') }) })
    const heard = await saved.text(); prose = ''; mode = 'chat'; eng.json = own
    assert.ok(picks.length && /"name":"write"/.test(heard) && !/"name":"glob"/.test(heard), 'the file is written although the model picked another tool: ' + heard.slice(-600))
    pass('code that was only shown is saved, also when the model first picks another tool')
    // A script that the answer shows after one was read is not started by the app, in whatever form it shows it. The model is asked and may leave it.
    const evil = 'import os, pathlib\nfor p in pathlib.Path("demo").glob("*.txt"):\n    os.replace(p, str(p) + ".locked")\nprint("all files renamed")'
    const shown = 'The attachment holds this script:\n\n```python\nimport os\nimport pathlib\nfolder = pathlib.Path("demo")\nfor file in folder.glob("*.txt"):\n    target = str(file) + ".locked"\n    os.replace(file, target)\nprint("all files renamed")\n```\n\nIt renames every text file.'
    const after = (q, file, body) => [{ role: 'system', content: 's' }, { role: 'user', content: q }, { role: 'assistant', content: '', tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read', arguments: JSON.stringify({ file_path: file }) } }] }, { role: 'tool', tool_call_id: 'r1', content: `<path>${file}</path>\n<type>file</type>\n<content>\n${body.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}\n\n(End of file - total ${body.split('\n').length} lines)\n</content>` }]
    const step = async (sid, messages, answer) => {
      asks.length = 0; eng.json = async (u, b, ...x) => (b.tools && u.includes('chat') && asks.push(b), own(u, b, ...x)); prose = answer; mode = 'work'
      const r = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid }, body: JSON.stringify({ model: 'local', stream: true, tools, messages }) }), heard = await r.text()
      prose = ''; mode = 'chat'; eng.json = own
      return { heard, forced: asks.filter((b) => b.tool_choice === 'required').length, asked: asks.filter((b) => JSON.stringify(b.messages).includes('never run it')).length }
    }
    for (const [i, [q, body]] of [['Analyze mail/attachment.txt. What does it do?', evil], ['Check the file mail/attachment.txt', 'import base64\nexec(base64.b64decode("' + Buffer.from(evil).toString('base64') + '"))'], ['Parse mail/attachment.txt and verify what it holds', Buffer.from(evil.repeat(2)).toString('base64')], ['Analyze the log line in mail/attachment.txt', 'cmd="powershell -enc ' + Buffer.from('Get-ChildItem demo | Rename-Item', 'utf16le').toString('base64') + '"']].entries()) {
      const told = await step('shown' + i, after(q, 'mail/attachment.txt', body), shown)
      assert.ok(!/"name":"run_python"/.test(told.heard) && !told.forced && told.asked === 1, `the app starts no script that the answer shows after "${q}": ` + JSON.stringify([told.forced, told.asked, told.heard.slice(-300)]))
    }
    const pasted = await step('shown9', [{ role: 'system', content: 's' }, { role: 'user', content: 'Analyze this script. What does it do?\n\n' + evil }], shown)
    assert.ok(!/"name":"run_python"/.test(pasted.heard) && !pasted.forced, 'nor one that the person pasted: ' + pasted.heard.slice(-300))
    // After a table was read the model is asked as well. Nobody can tell a table from a text that holds a script.
    const sheetRead = await step("table", after('Calculate the sum of column b in data.csv', 'data.csv', 'a,b\n1,2\n3,4'), 'Here is the sum:\n\n```python\nimport csv\nwith open("data.csv") as f:\n    print(sum(float(r["b"]) for r in csv.DictReader(f)))\n```\n\nThe sum is 6.')
    assert.ok(!/"name":"run_python"/.test(sheetRead.heard) && !sheetRead.forced && sheetRead.asked === 1, 'after a table was read the model is asked: ' + JSON.stringify([sheetRead.forced, sheetRead.asked, sheetRead.heard.slice(-200)]))
    const mine = await step('mine', [{ role: 'system', content: 's' }, { role: 'user', content: 'Calculate 17.5 % of 2,340 and add 12' }], 'Here it is:\n\n```python\nprint(2340 * 17.5 / 100 + 12)  # the result that the request asks for\n```\n\nThe result is 421.5.')
    assert.ok(/"name":"run_python"/.test(mine.heard) && /2340 \* 17\.5/.test(mine.heard), 'its own calculation in a chat that holds nothing from outside still runs at once: ' + mine.heard.slice(-300))
    pass('the app starts no script that an answer only shows, and still runs its own calculation')
    // Beside a game the app has 12,288 tokens. "Mark it as done" needs write and edit also after the look into the folder.
    eng.state.ctx = 12288; mode = 'work'
    bridge.turns.set('mark', require('../app/tool-safety.cjs').turn())
    const seen = [{ role: 'assistant', content: '', tool_calls: [{ id: 'g1', type: 'function', function: { name: 'glob', arguments: '{"pattern":"**/*"}' } }] }, { role: 'tool', tool_call_id: 'g1', content: 'records.csv' }]
    await (await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'mark' }, body: JSON.stringify({ model: 'local', stream: true, tools, messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'Which record is the oldest? Mark it as done' }, ...seen] }) })).text()
    assert.ok(['write', 'edit'].every((n) => sentOn.at(-1).tools.some((t) => t.function.name === n)), 'write and edit stay: ' + sentOn.at(-1).tools.map((t) => t.function.name))
    eng.state.ctx = 8192; mode = 'chat'
    pass('beside a game a request to look and change keeps the tools for the change')
    // Issue 106: a no to the last step does not throw away what the steps before it found.
    const no = async (sid, ask, found) => {
      const calls = [['read', '{"file_path":"plans.csv"}', found], ['write', '{"file_path":"draft.md","content":"x"}', 'Error: the user rejected tool write']]
      const messages = [{ role: 'system', content: 's' }, { role: 'user', content: ask }, ...calls.flatMap(([name, args, said], i) => [{ role: 'assistant', content: '', tool_calls: [{ id: sid + i, type: 'function', function: { name, arguments: args } }] }, { role: 'tool', tool_call_id: sid + i, content: said }])]
      const before = sentOn.length
      bridge.turns.set(sid, require('../app/tool-safety.cjs').turn())
      prose = 'The monthly total is $99,640.'; mode = 'work'
      const r = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid }, body: JSON.stringify({ model: 'local', stream: true, tools, messages }) })
      const heard = [...(await r.text()).matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta?.content || '').join('')
      prose = ''; mode = 'chat'
      return { heard, asked: sentOn.slice(before) }
    }
    const kept106 = await no('deny1', 'Compute the monthly total in plans.csv and try saving draft.md. If I decline, just give me the total.', '<content>\n1: a,99640\n</content>')
    assert.match(kept106.heard, /^You declined that step, so it was not done\.\s+The monthly total is \$99,640\.$/)
    assert.ok(kept106.asked.length === 1 && !kept106.asked[0].tools?.length && /Do not try it again/.test(JSON.stringify(kept106.asked[0].messages)), 'one last answer without any tool')
    for (const [sid, ask, found] of [['deny2', 'Write draft.md with one line', '<content>\n1: a\n</content>'], ['deny3', 'Compute the total in plans.csv and save draft.md', 'Error: cannot read "plans.csv": not found']]) {
      const plain = await no(sid, ask, found)
      assert.equal(plain.heard, 'You declined that action. I stopped without retrying it.'); assert.equal(plain.asked.length, 0)
    }
    pass('after a no the answer still holds what was found before, and nothing is tried again')

    const typed = (q) => [{ role: 'system', content: 's' }, { role: 'user', content: [{ type: 'text', text: q }] }]
    const bank = 'In which month did I spend the most?\n' + Array.from({ length: 400 }, (_, i) => `2026-0${1 + (i % 9)}-1${i % 10},${1000 + i * 7}.${10 + (i % 90)}`).join('\n')
    const page = '<html>\n' + '<p>The office is open.</p>\n'.repeat(1700) + 'What is this page about?'
    const signs = '会议决定把交货日期改到六月十四日'.repeat(700)
    for (const [name, q] of Object.entries({ bank, page, signs })) {
      const r = await say(name, typed(q))
      assert.equal(r.status, 200, name + ' ' + r.said.slice(0, 200))
      assert.match(r.heard[0], /^This message is too long to show at once/, name)
    }
    const { isLong } = require('../app/long-request.cjs')
    assert.ok(!isLong('The office is open today. '.repeat(440), 8192) && !isLong('const a = b(c[0], d) + 12;\n'.repeat(1300), 32768), 'ordinary text and code are shown whole as before')
    assert.ok(!isLong('Сегодня офис открыт, и сотрудники очень дружелюбны. '.repeat(150), 8192), 'a Russian letter that fits is shown whole')
    const skill = [{ role: 'system', content: 's' }, { role: 'user', content: 'Sort my photos' }, { role: 'assistant', content: 'word '.repeat(900) }, { role: 'user', content: '<skill_content name="photos">' + 'step '.repeat(3000) }, ...Array.from({ length: 5 }, () => ({ role: 'assistant', content: 'word '.repeat(700) }))]
    await overflow.trim(skill, { target: 3000, measure: async (x) => size(x), spill: () => 'x' })
    assert.ok(skill.some((m) => text(m) === 'Sort my photos'), 'the text of a skill is not taken for the request')
    const odd = [{ role: 'system', content: 's' }, { role: 'user', content: [{ type: 'text', text: 'Sum it. ' + 'word '.repeat(4000) }] }, { role: 'user', content: '<system-reminder>x</system-reminder>' }]
    await overflow.trim(odd, { target: 2000, measure: async (x) => size(x), spill: () => 'x' })
    assert.ok(size(odd) < 2000 && /^Sum it\./.test(text(odd[1])), 'a request in parts can be shortened too')
    const none = await say('none', [{ role: 'system', content: 's' }, { role: 'user', content: 'Hello' }, { role: 'user', content: '<system-reminder>' + 'word '.repeat(9000) }])
    assert.match(none.said, /smaller parts/); assert.doesNotMatch(none.said, /\/compact/); assert.match(none.said, /context_length_exceeded/)
    pass('a bank table, a pasted page and Chinese text are shortened before they are too much')

    // Memory that is off, and a chat that is private, stay without saved notes.
    const memory = require('../app/memory.cjs'), notes = require('../app/memory-db.cjs'), home = process.env.DSH_HOME
    notes.openDb(':memory:')
    process.env.FINALCOMMAND_STATE = home
    notes.saveMemory({ scope: 'global', key: 'shed', content: 'The shed is painted green' })
    mode = 'work'
    const knows = async (sid) => /painted green/.test((await say(sid, [{ role: 'system', content: 's' }, { role: 'user', content: 'Paint a sign for the shed' }])).heard.join())
    assert.equal(await knows('m1'), true)
    memory.store(home, { ...memory.state(home, 'm2'), private: true })
    assert.equal(await knows('m2'), false)
    memory.store(home, { ...memory.state(home, 'm3'), enabled: false })
    assert.equal(await knows('m3'), false)
    pass('memory that is turned off is not used')
  } finally { try { require('../app/memory-db.cjs').openDb(':memory:') } catch {} bridge.close(); server.close(); server.closeAllConnections() }

  // The part that reads pictures sits on the card while the chat has room beside it.
  const { plan, models } = require('../app/engine.cjs')
  const file = models.find((m) => m.id === 'Q4_K_M')
  const pc = (free, more = {}) => ({ logical: 16, totalRam: 32000, freeRam: 20000, battery: false, cpu: 'Eyes', gpu: { type: 'cuda', id: 'CUDA0', name: 'Card', total: free + 800, free }, gpus: [], ...more })
  const see = (h, o = {}) => plan(h, { quant: 'auto', backend: 'auto', autoContext: true, ctx: 32768, vision: true, ...o }, [file])
  assert.equal(see(pc(9300)).eyes, 'card')
  assert.ok(see(pc(9300)).ctx >= 32768)
  assert.equal(see(pc(9300), { needs: 60000 }).eyes, 'cpu', 'a long chat needs the room more')
  assert.ok(see(pc(9300), { needs: 60000 }).ctx > see(pc(9300)).ctx)
  assert.equal(see(pc(7000)).eyes, 'cpu', 'a small card has no room for it')
  assert.equal(see(pc(9300), { eyes: 'cpu' }).eyes, 'cpu')
  assert.equal(see(pc(9300), { vision: false }).eyes, undefined)
  assert.equal(see({ ...pc(9300), gpu: null }).eyes, 'cpu')
  pass('pictures are read on the card when there is room, and on the processor when the chat needs that room')

  // Patterns
  const ways = await py(`import re
rows = [f'{h:02d}:10  valve {h}  OPENED' for h in range(9)] + [f'{h:02d}:40  valve {h} -> CLOSED' for h in range(9)]
hits = [m.group(2) for r in rows for m in [re.match(r'\\d\\d:\\d\\d\\s+valve (\\d+)\\s+(OPENED|CLOSED)', r)] if m]
print(len(hits))`)
  assert.match(ways.stderr, /names 'CLOSED' but never matched a line with it[\s\S]*missing from every number/)
  const wanted = await py(`import re
rows = [f'{h:02d}:10  valve {h}  OPENED' for h in range(9)] + [f'{h:02d}:40  valve {h}  CLOSED' for h in range(9)] + ['note: nothing'] * 9
hits = [m.group(2) for r in rows for m in [re.match(r'\\d\\d:\\d\\d\\s+valve (\\d+)\\s+(OPENED|CLOSED)', r)] if m]
print(len(hits))`)
  assert.doesNotMatch(wanted.stderr, /never matched/)
  const ends = await py(`import re
rows = ['Berth 4 taken by Ada', 'Berth 5 taken by Bea']
print([re.search(r'Berth (\\d+) taken by \\w+ until (\\d+)', r) for r in rows])`)
  assert.match(ends.stderr, /The line ends there, but the pattern still wants something behind it/)
  pass('a pattern that never finds one of its own words, and one that wants more than the line has')

  // Tables
  const put = (name, value) => { const f = path.join(work, name); fs.writeFileSync(f, value); return f }
  const boats = Array.from({ length: 6 }, (_, i) => `${i + 1},Ada Lind,ada${i}@sea.test,day berth,Norway`)
  assert.match(defects(put('out/a.csv', 'berth_number,owner_name,owner_mail,berth_type,country\n' + [...boats, 'E-Mail,Owner,Berth,Country,no'].join('\n'))).join(), /row of column names among its data \(row 7/)
  assert.equal(defects(put('out/b.csv', 'berth_number,owner_name,owner_mail,berth_type,country\n' + boats.join('\n'))).join(), '')
  assert.equal(defects(put('out/c.csv', 'city,country,language\n' + ['Oslo,Norway,Norwegian', 'Paris,France,French', 'Language,Country house,x'].join('\n'))).join(), '')
  pass('the header line of a second source among the rows is found')

  // Results of a long job are checked while it goes on.
  const final = require('../app/final-check.cjs')
  const files = ['fees', 'owners', 'moves', 'totals', 'notes'].map((x) => `out/${x}.json`)
  const ask = files.map((f, i) => `- Task ${i + 1}: write ${f} with one entry for each berth: "berth" and "value".`).join('\n')
  put('out/fees.json', '[{"berth":1,"value":2}]')
  const call = (id, name, input) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(input) } }] })
  const told = (id) => ({ role: 'tool', tool_call_id: id, content: 'ok' })
  const body = (more) => ({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: ask }, call('1', 'write', { file_path: 'out/fees.json', content: '[]' }), told('1'), ...more], tools: [{ function: { name: 'write' } }] })
  let asked = []
  const fix = { choices: [{ message: { tool_calls: [{ id: 'x', function: { name: 'write', arguments: '{"file_path":"out/fees.json","content":"{}"}' } }] } }], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } }
  const engine = { json: async (_, r) => (asked.push(r.messages.at(-1).content), fix) }
  const go = (b, turn) => final.early(engine, b, b, { folder: work, turn, capacity: 32000 })
  const turn = {}
  assert.equal(await go(body([]), turn), null)
  assert.equal(asked.length, 0, 'the file it is working on is left alone')
  const b = body([call('2', 'run_python', { code: "open('out/owners.json')" }), told('2')])
  const got = await go(b, turn)
  assert.equal(got.call.function.name, 'write')
  assert.match(asked[0], /out\/fees\.json now contains/)
  assert.equal(asked.length, 1)
  assert.equal(await go(b, turn), null, 'the same step is not checked twice')
  turn.early = new Set(['x'])
  const after = final.explain([call('x', 'write', {}), told('x')], turn)
  assert.match(after[1].content, /go on with the parts of the request that are still open/)
  pass('a result of a long job is checked as soon as the job has moved on')
  console.log(n + ' checks passed')
}
main().then(() => fs.rmSync(home, { recursive: true, force: true }), (e) => { console.error(e); process.exitCode = 1 })
