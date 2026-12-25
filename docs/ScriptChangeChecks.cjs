'use strict'
// Only the lines that change are sent again. The complete script still runs and is still checked.
const assert = require('node:assert/strict')
const change = require('../app/script-change.cjs'), { gate } = require('../app/tool-gate.cjs')
const { annotate } = require('../app/step-notes.cjs')
const pass = (name) => console.log('PASS ' + name)
const body = Array.from({ length: 30 }, (_, i) => `    total += part(${i})`).join('\n')
const code = `def run():\n    total = 0\n${body}\n    print("Guests: " + totl)\n    return total\nrun()`
const call = (id, args) => ({ id, type: 'function', function: { name: 'run_python', arguments: JSON.stringify(args) } })
const fail = (line) => JSON.stringify({ exitCode: 1, stdout: 'Guests: 0\r\nMissing: 0\r\n', stderr: `File "C:\\t\\run-01234567-0123-0123-0123-0123456789ab.py", line ${line}, in run\nNameError`, timedOut: false, durationMs: 5 })
const talk = [{ role: 'user', content: 'Count the guests' }, { role: 'assistant', content: '', tool_calls: [call('a', { code, cwd: 'x' })] }, { role: 'tool', tool_call_id: 'a', content: fail(33) }]

function changes() {
  // As copied from an error message, without the spaces before it.
  const r = change.apply(code, [{ old: 'print("Guests: " + totl)', new: 'if total:\n    print("Guests: " + str(total))' }])
  assert.match(r.code, /\n {4}if total:\n {8}print\("Guests: " \+ str\(total\)\)\n {4}return/)
  const two = change.apply('if a:\n        x = 1\n        y = 2\n', [{ old: 'x = 1\ny = 2', new: 'x = 3\nif x:\n    y = 4' }])
  assert.equal(two.code, 'if a:\n        x = 3\n        if x:\n            y = 4\n')
  assert.match(change.apply(code, [{ old: 'total', new: 'sum' }]).problem, /stands \d+ times/)
  assert.match(change.apply(code, [{ old: 'print("Guest: " + tot)', new: 'x' }]).problem, /does not stand[^]*The closest is line 33: print/)
  assert.match(change.apply(code, [{ old: 'run()', new: 'x' }, { old: '', new: 'y' }]).problem, /./)
  assert.match(change.apply(code, [{ old: 'return total', new: 'return total' }]).problem, /nothing would change/)
  assert.equal(change.apply('a = "$&"', [{ old: 'a = "$&"', new: 'a = "$1$&"' }]).code, 'a = "$1$&"')
  pass('changes are put in at their place or named as impossible')
}
async function through(args) {
  const small = new Map(), tools = [{ function: { name: 'run_python', parameters: { type: 'object', properties: { code: { type: 'string' }, file: { type: 'string' }, cwd: { type: 'string' }, change: { type: 'array', items: { type: 'object', properties: { old: { type: 'string' }, new: { type: 'string' } }, required: ['old', 'new'] } } } } } }]
  const seen = []
  async function* incoming() {
    const p = (delta, finish_reason = null) => Buffer.from('data: ' + JSON.stringify({ id: '1', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n')
    yield p({ tool_calls: [{ index: 0, ...call('b', args) }] }); yield p({}, 'tool_calls'); yield Buffer.from('data: [DONE]\n\n')
  }
  let out = ''
  for await (const x of gate(incoming(), { tools, current: () => true, permits: (c) => (seen.push(JSON.parse(c.function.arguments).code), true), expand: (c) => change.expand(c, talk, small) })) out += x
  const sent = JSON.parse([...out.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1])).flatMap((p) => p.choices?.[0]?.delta?.tool_calls || []).map((t) => t.function.arguments).join(''))
  return { sent, seen, small }
}
async function whole() {
  const { sent, seen, small } = await through({ change: [{ old: '+ totl', new: '+ str(total)' }] })
  assert.equal(sent.code, code.replace('+ totl', '+ str(total)')); assert.equal(sent.cwd, 'x'); assert.equal(sent.change, undefined)
  assert.ok(seen.length && seen.every((c) => c === sent.code), 'permissions look at the complete script')
  const next = [...talk, { role: 'assistant', content: '', tool_calls: [call('b', sent)] }]
  const shown = change.view(next, small).at(-1).tool_calls[0].function.arguments
  assert.ok(shown.length < 80 && /totl/.test(shown)); assert.match(next.at(-1).tool_calls[0].function.arguments, /part\(29\)/)
  pass('the complete script runs and is checked, the model keeps its short call')
  const bad = await through({ change: [{ old: 'never there', new: 'x' }] })
  assert.match(bad.sent.code, /sys\.exit\("The change: this text does not stand/)
  const later = [...talk, { role: 'assistant', content: '', tool_calls: [call('b', bad.sent)] }]
  assert.equal(change.last(later).code, code, 'a change that did not fit leaves the script as it was')
  assert.equal((await through({ code: 'print(1)' })).sent.code, 'print(1)')
  pass('a change that does not fit runs nothing and says why')
}
function notes() {
  const again = [...talk, { role: 'assistant', content: '', tool_calls: [call('b', { code: code + '\n' })] }, { role: 'tool', tool_call_id: 'b', content: fail(33) }]
  const said = annotate(again, {}, __dirname).filter((m) => m.role === 'tool').map((m) => m.content)
  assert.match(said[0], /Send only what changes[^]*"old":"print\(\\"Guests: \\" \+ totl\)"/); assert.doesNotMatch(said[0], /Still empty/)
  assert.match(said[1], /Still empty after 2 runs: Guests: 0\. /)
  const found = JSON.stringify({ exitCode: 0, stdout: '{}', stderr: "The pattern 'x (\\d)' matched nothing in 9 tries.", timedOut: false })
  assert.match(annotate([talk[0], talk[1], { role: 'tool', tool_call_id: 'a', content: found }], {}, __dirname).at(-1).content, /To correct this script, do not write it again/)
  // Nothing found can be the right result. The note then only says how a change would be sent, and a failed run keeps its plain order.
  for (const text of ["minors stayed empty: the condition in line 3 was never true in 5 rounds: if r['age'] < 18.", "minors stayed empty: none of the 5 entries of rows passed: if r['age'] < 18."]) {
    const none = annotate([talk[0], talk[1], { role: 'tool', tool_call_id: 'a', content: JSON.stringify({ exitCode: 0, stdout: 'minors: 0', stderr: text + ' If the data really has none, the result is right. Otherwise correct the condition.', timedOut: false }) }], {}, __dirname).at(-1).content
    assert.match(none, /\nIf the condition has to change, do not write this script again\. Send only what changes/, text); assert.doesNotMatch(none, /To correct this script/, text)
  }
  assert.match(annotate([talk[0], talk[1], { role: 'tool', tool_call_id: 'a', content: JSON.stringify({ exitCode: 1, stdout: '', stderr: 'minors stayed empty: the condition in line 3 was never true. KeyError', timedOut: false }) }], {}, __dirname).at(-1).content, /\nDo not write this script again\./)
  // A pattern that missed values it should have found is a fault, and keeps its order.
  assert.match(annotate([talk[0], talk[1], { role: 'tool', tool_call_id: 'a', content: JSON.stringify({ exitCode: 0, stdout: '{}', stderr: "Some values stayed empty or 0. The pattern 'x (\\d)' found nothing in 3 texts.", timedOut: false }) }], {}, __dirname).at(-1).content, /\nTo correct this script, do not write it again\./)
  const { stuck } = require('../app/file-feedback.cjs')
  assert.equal(stuck(talk, call('z', { code, cwd: 'x' })), true); assert.equal(stuck(talk, call('z', { code: code + ' ', cwd: 'x' })), false)
  const short = [talk[0], { role: 'assistant', content: '', tool_calls: [call('c', { code: 'print(x)' })] }, { role: 'tool', tool_call_id: 'c', content: fail(1) }]
  assert.doesNotMatch(annotate(short, {}, __dirname).at(-1).content, /Send only/)
  pass('the way to correct a long script and results that stay empty are named')
}
// Text cut at the wrong place: the pattern is right, and that has to be said.
async function cut() {
  const fs = require('node:fs'), path = require('node:path'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-cut-'))
  const run = async (name, code) => {
    const file = path.join(dir, 'temp', 'py', `run-01234567-0123-0123-0123-01234567${name}.py`)
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, code)
    return require('node:child_process').spawnSync(path.join(__dirname, '../runtime/python/python.exe'), ['-I', file], { cwd: dir, encoding: 'utf8', env: { ...process.env, FC_SHOW_VALUES: '1', FC_KEEP: path.join(dir, 'temp', 'keep'), TEMP: path.join(dir, 'temp') }, windowsHide: true }).stderr
  }
  try {
    fs.writeFileSync(path.join(dir, 'trips.txt'), Array.from({ length: 9 }, (_, i) => `TRIP ${i}\ndriver: Kim\n\nWe drove ${i + 3} km that day.\n\n`).join(''))
    const head = "import re\ndef run():\n    n = 0\n    text = open('trips.txt').read()\n", tail = "        x = re.search(r'drove (\\d+) km', t) if t.startswith('TRIP') else None\n        n += bool(x)\n    print(n)\nrun()\n"
    const wrong = await run('aaaa', head + "    for t in text.split('\\n\\n'):\n" + tail)
    assert.match(wrong, /'drove \(\\d\+\) km' is right: it fits 9 places in trips\.txt[^]*every entry begins with 'TRIP'/); assert.doesNotMatch(wrong, /Write the pattern to fit/)
    assert.doesNotMatch(await run('bbbb', head + "    for t in re.split(r'(?m)^(?=TRIP )', text)[1:]:\n" + tail), /is right|matched nothing/)
    assert.match(await run('cccc', head + "    for t in text.split('\\n\\n'):\n" + tail.replace('km', 'miles')), /matched nothing/)
    assert.match(await run('dddd', "from read_any import parts\nimport re\nw = parts('trips.txt')\nre.search('x', w)\n"), /w is no text but a list of 1 pairs \(place, text\)/)
    assert.match(await run('eeee', "from read_any import parts\nimport re\nre.search('x', parts('trips.txt'))\n"), /text\(path\)\. This goes for/)
    assert.match(await run('ffff', "w = ['a b']\nw.split()\n"), /w is no text but a list of 1 texts/)
    pass('a text that was cut in the wrong place is named, not the pattern')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
// "Write it into top.txt" after "in the folder hours are ...": the file in that folder is the one.
function places() {
  const fs = require('node:fs'), path = require('node:path'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-place-')), { still } = require('../app/final-check.cjs')
  try {
    fs.mkdirSync(path.join(dir, 'hours', 'old'), { recursive: true }); fs.mkdirSync(path.join(dir, 'node_modules'))
    const at = Date.now(), ask = 'now write just the name with the highest pay into top.txt'
    assert.match(still(ask, dir, { at }, 'Done.'), /top\.txt does not exist/)
    fs.writeFileSync(path.join(dir, 'hours', 'old', 'top.txt'), 'Bo'); fs.utimesSync(path.join(dir, 'hours', 'old', 'top.txt'), 1e9, 1e9)
    fs.writeFileSync(path.join(dir, 'node_modules', 'top.txt'), 'x')
    const { there } = require('../app/file-place.cjs')
    return new Promise((r) => setTimeout(r, 450)).then(() => {
      assert.equal(there(dir, 'top.txt', at), false, 'an older file is not the result')
      fs.writeFileSync(path.join(dir, 'hours', 'top.txt'), 'Ada')
      return new Promise((r) => setTimeout(r, 450))
    }).then(() => {
      assert.equal(still(ask, dir, { at }, 'Done.'), ''); assert.equal(there(dir, 'out/top.txt', at), false)
      pass('a result is found in the folder where it was made')
      const { annotate } = require('../app/step-notes.cjs')
      const chat = [{ role: 'user', content: 'read it' }, { role: 'assistant', tool_calls: [{ id: 'a', type: 'function', function: { name: 'read', arguments: JSON.stringify({ file_path: 'other/top.txt' }) } }] }, { role: 'tool', tool_call_id: 'a', content: `Error: cannot read "${path.join(dir, 'other', 'top.txt')}": not found` }]
      const out = annotate(chat, { ids: new Set(), at }, dir)
      assert.match(JSON.stringify(out || chat), /hours\/top\.txt/)
      pass('a file that lies in another folder is named with its place')
    }).finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e }
}
async function bundles() {
  const part = (n) => `rows = open('in/${n}.txt').read().split()\nfor r in rows:\n    print(r)\n${'x = 1\n'.repeat(20)}with open('out/${n}.json', 'w') as f:\n    f.write(str(rows))\n`
  const wide = ['stock', 'staff', 'rent', 'tax', 'fuel'].map(part).join(''), said = (exitCode) => JSON.stringify({ exitCode, stdout: '', stderr: exitCode ? 'KeyError: 1' : '', timedOut: false })
  const at = (exitCode) => [talk[0], { role: 'assistant', content: '', tool_calls: [call('w', { code: wide })] }, { role: 'tool', tool_call_id: 'w', content: said(exitCode) }]
  assert.match(annotate(at(1), {}, __dirname).at(-1).content, /makes 5 results at once \(stock\.json, staff\.json[^]*first only stock\.json/)
  assert.match(annotate([{ role: 'user', content: 'Make tax.json, then rent.json' }, ...at(1).slice(1)], {}, __dirname).at(-1).content, /first only tax\.json[^]*go on with rent\.json/)
  assert.doesNotMatch(annotate(at(0), {}, __dirname).at(-1).content, /results at once/)
  const next = (messages, args) => { const c = call('n', args), small = new Map(); change.expand(c, messages, small); return [JSON.parse(c.function.arguments).code, small] }
  const [no, small] = next(at(1), { code: wide + 'print(2)\n' })
  assert.match(no, /this change could not be made\nimport sys\nsys\.exit\("This script makes 5 results at once again/); assert.ok(small.get('n').length < 120)
  assert.equal(next(at(0), { code: wide + 'print(2)\n' })[0], wide + 'print(2)\n', 'one that works may be used again')
  assert.equal(next(at(1), { code: part('stock') })[0], part('stock'))
  assert.match(next(at(1), { change: [{ old: 'rows = open(\'in/tax.txt\')', new: 'rows = open(\'in/taxes.txt\')' }] })[0], /taxes/)
  pass('one script for many results that failed is taken apart instead of repaired')
}
;(async () => { changes(); await whole(); notes(); await bundles(); await cut(); await places() })().catch((e) => { console.error(e); process.exit(1) })
