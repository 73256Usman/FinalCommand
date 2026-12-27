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

// 166: a script that crashes at the same line again and again, although it writes a part of its files each time.
function crashing() {
  const ask = user('Clean the sensor data and save a chart and a table.'), error = 'IndexError: shape index out of range', line = 'grid = values.reshape(rows, cols)[0][9]'
  const script = (n) => ['import numpy as np', 'rows, cols = 4, 6', 'values = np.arange(24)', "open('part.csv', 'w').write('a')", 'mean = values.mean()', 'spread = values.std()', 'low = values.min()', 'high = values.max()', 'print(mean, spread, low, high)', line, 'title = "Run ' + n + '"', 'print(title)'].join('\n')
  const runs = (n, files = ['changed part.csv']) => Array.from({ length: n }, (_, i) => step('run_python', { code: script(i) }, crash(error, line, files))).flat(), next = (code) => call('run_python', { code })
  check(back.stuck([ask, ...runs(3)], next(script(9))), '166: nearly the same script after three equal crashes is refused')
  check(/IndexError/.test(back.why([ask, ...runs(3)], next(script(9)))) && back.why([ask, ...runs(3)], next(script(9))).includes(line), '166: the model is told which line and which error', back.why([ask, ...runs(3)], next(script(9))))
  check(back.stuck([ask, ...runs(3, [])], next(script(9))), '166: the same without any file')
  check(!back.stuck([ask, ...runs(2)], next(script(9))), '166: two crashes are not enough')
  check(!back.stuck([ask, ...runs(3)], next(script(9).replace(line, 'grid = values.reshape(rows, cols)[0][5]'))), '166: the failing line was changed')
  check(!back.stuck([ask, ...runs(3)], next('import numpy as np\nvalues = np.arange(24)\nprint(values.shape)\n' + line)), '166: a short look at the values is no repeat')
  check(!back.stuck([ask, ...runs(3), ...step('write', { file_path: 'rows.csv', content: 'x' }, 'Created file rows.csv')], next(script(9))), '166: a file was made in between')
  check(!back.stuck([ask, ...runs(3), user('try it again please')], next(script(9))), '166: the person asked again')
  // The very same script counts even when its half done work changed a file.
  const same = { code: script(1) }
  check(back.stuck([ask, ...step('run_python', same, crash(error, line, ['changed part.csv']))], call('run_python', same)), '166: the same letters after a crash that wrote a file')
  // One script fails because of a file, another one repairs that file and then crashes itself: the first one is a new test.
  const reads = { code: "import json\njson.load(open('part.json'))" }
  check(!back.stuck([ask, ...step('run_python', reads, crash("ValueError: part.json is empty", "json.load(open('part.json'))")), ...step('run_python', { code: 'fix()' }, crash('KeyError: 1', 'fix()', ['changed part.json']))], call('run_python', reads)), '166: the file that it failed on was changed')
}

// 166: a call that was only written down in a code block.
function written() {
  const { writtenCall } = app('harness-intel.cjs'), fence = '```', offer = [['run_python', ['code', 'cwd']], ['doc_analytics', ['action', 'path']], ['read', ['file_path']], ['write', ['file_path', 'content']]].map(([name, keys]) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])) } } }))
  const got = (text, ask = 'Fix the failing tests.') => writtenCall(ask, text, offer)
  for (const [text, want] of [
    [fence + "powershell\nrun_python code='import os\nprint(1)'\n" + fence, 'run_python'], [fence + '\nrun_python(code="print(1)")\n' + fence, 'run_python'], ['Next step:\n' + fence + 'json\nrun_python {"code": "print(1)"}\n' + fence, 'run_python'],
    [fence + 'bash\ndoc_analytics --action=query path=a.csv\n' + fence, 'doc_analytics'], [fence + '\nread(file_path="a.py")', 'read'],
    [fence + 'python\ndef read(path):\n    return open(path).read()\n' + fence, ''], [fence + 'python\nwrite(name="x")\n' + fence, ''], [fence + 'powershell\npython app.py --code=1\n' + fence, ''], ['I used run_python with code="x" to check it.', ''], [fence + 'python\nread = 5\n' + fence, ''],
  ]) check(got(text) === want, '166: ' + JSON.stringify(text), got(text))
  check(got(fence + '\nrun_python code="x"\n' + fence, 'What does run_python code="x" do?') === '', '166: a question about the tool itself')
}

// 185: a script in the answer that never ran, after the model was asked once already.
function shown() {
  const { ranAlready, mayAskToRun } = app('harness-intel.cjs'), block = (s) => 'Here it is:\n```python\n' + s + '\n```\nOutput: 42'
  const script = 'import csv\nrows = list(csv.reader(open("a.csv")))\nprint(sum(float(r[1]) for r in rows))', ask = user('Compute the total and check it.')
  const run = (code, ok = true) => step('run_python', { code }, ok ? good('42') : crash('ValueError: x', 'print(1)')), write = step('write', { file_path: 'solution.py', content: script }, 'Created file solution.py')
  check(ranAlready(block(script), [ask, ...run(script)]), '185: the script of the answer ran')
  check(ranAlready(block(script + '\n# the total'), [ask, ...write, ...step('pwsh', { command: 'python solution.py' }, '42')]), '185: the file was written and then run')
  for (const [what, steps] of [['nothing ran', []], ['it crashed', run(script, false)], ['only written', write], ['another one ran', run('import json\nprint(json.dumps(dict(a=1)))')], ['it ran for an earlier request', [...run(script), user('Now compute it for b.csv')]]])
    check(!ranAlready(block(script), [ask, ...steps]), '185: ' + what)
  const turn = {}, sofar = [ask]
  check(mayAskToRun(turn, sofar) && !mayAskToRun(turn, sofar), '185: asked once when nothing happened since')
  sofar.push(...run('print(6 * 7)')); check(!mayAskToRun(turn, sofar), '185: a script that ran well is no reason to ask again')
  sofar.push(...write); check(mayAskToRun(turn, sofar) && !mayAskToRun(turn, sofar), '185: asked again after a file was changed')
  sofar.push(...run('print(1)', false)); check(mayAskToRun(turn, sofar), '185: and after a script failed')
  sofar.push(...write); check(!mayAskToRun(turn, sofar), '185: three times at most')
}

// 148: a copy goes back and forth between two versions, and each step takes back the other one.
function circles() {
  const ask = user('Add a row for the car insurance and keep the colours.')
  const a = ['run_python', { code: "import shutil\nshutil.copyfile('undo/1.bak', 'budget.xlsx')" }], b = ['run_python', { code: "add_row('Car Insurance')" }], c = ['run_python', { code: 'colours()' }]
  const ran = ([name, args]) => step(name, args, good('ok', ['changed budget.xlsx'])), next = ([name, args]) => call(name, args), turns = (...list) => list.flatMap(ran)
  check(back.stuck([ask, ...turns(a, b, a, b)], next(a)), '148: A, B, A, B and A again')
  check(/back and forth/.test(back.why([ask, ...turns(a, b, a, b)], next(a))), '148: and the reason is told', back.why([ask, ...turns(a, b, a, b)], next(a)))
  check(back.stuck([ask, ...turns(a, b, c, a, b, c)], next(a)), '148: three steps that take turns')
  check(!back.stuck([ask, ...turns(a, b)], next(a)), '148: one time back is allowed')
  check(!back.stuck([ask, ...turns(a, b, a, c)], next(a)), '148: something new came in between')
  check(!back.stuck([ask, ...turns(a, b, a, b)], next(c)), '148: another step is free')
  // The kept copy has another name each time, as in the report.
  const kept = (n) => ['run_python', { code: 'import shutil\nshutil.copyfile(r"C:\\\\fc\\\\undo\\\\commands\\\\' + String(n).repeat(32) + '.bak", r"budget.xlsx")' }]
  check(back.stuck([ask, ...turns(c, kept(1), c, kept(2))], next(c)), '148: the same formatting after each new copy')
  check(back.stuck([ask, ...turns(kept(1), kept(2))], next(kept(3))) && /twice in a row/.test(back.why([ask, ...turns(kept(1), kept(2))], next(kept(3)))), '148: one copy after another')
  check(!back.stuck([ask, ...turns(c, kept(1))], next(kept(2))) && !back.stuck([ask, ...turns(c, kept(1), b)], next(kept(2))), '148: a copy that is put back once or twice is fine')
  const one = ['edit', { file_path: 'x.py', old_string: '1', new_string: '2' }], two = ['edit', { file_path: 'x.py', old_string: '2', new_string: '1' }], edited = ([name, args]) => step(name, args, 'The file x.py has been updated successfully.')
  check(back.stuck([ask, ...[one, two, one, two].flatMap(edited)], next(one)), '184: two edits that undo each other')
  check(!back.stuck([ask, ...[one, two].flatMap(edited)], next(one)), '184: undone once only')
}

async function main() {
  for (const part of [once, crashing, written, shown, circles]) await part()
  fs.rmSync(temp, { recursive: true, force: true })
  if (failed.length) { console.error(failed.join('\n')); process.exit(1) }
  console.log(`LoopIssueChecks: ${count} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
