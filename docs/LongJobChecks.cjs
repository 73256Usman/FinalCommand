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
