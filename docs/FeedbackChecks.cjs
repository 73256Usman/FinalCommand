'use strict'
// What the model reads back after reading, editing and replacing files.
const assert = require('node:assert/strict')
const f = require('../app/file-feedback.cjs')
let n = 0
const check = (ok, label) => {
  assert.ok(ok, label)
  n++
}
const view = (rows, foot, from = 1) =>
  `<path>G:/p/a.csv</path>\n<type>file</type>\n<content>\n${rows.map((r, i) => `${i + from}: ${r}`).join('\n')}\n\n(${foot})\n</content>`

const shown = f.plain(view(['item,price', 'A,5', '', '  B,7'], 'End of file - total 4 lines'))
check(shown.includes('<content>\nitem,price\nA,5\n\n  B,7\n</content>'), 'File text is shown exactly as stored')
check(!/End of file/.test(shown) && shown.endsWith('Lines 1 to 4 of 4.'), 'The end marker is outside the file text')
const part = f.plain(view(['x', 'y'], 'Showing lines 50-51 of 90. Use offset=52 to continue.', 50))
check(part.endsWith('Lines 50 to 51 of 90. Use offset=52 to continue.'), 'A partial read keeps its place')
const list = f.plain(view(['1: first', '2: second'], 'End of file - total 2 lines'))
check(list.includes('<content>\n1: first\n2: second\n</content>'), 'Numbers that belong to the file stay')
const receipt = '<path>G:/p/a.csv</path>\n<type>file</type>\n<content>\nUpdated file\n</content>'
check(f.plain(receipt) === receipt, 'Write receipts are unchanged')
check(f.plain('1: grep hit\n2: grep hit') === '1: grep hit\n2: grep hit', 'Other results are unchanged')

const original = view(['A,5'], 'End of file - total 1 lines')
const chat = (q, content = original) => [{ role: 'user', content: q }, { role: 'tool', tool_call_id: 'r', content }]
const messages = chat('Add a row')
check(!f.forModel(messages)[1].content.includes('1: A,5') && messages[1].content === original, 'Only the outgoing copy changes')
check(f.forModel(chat('What is on line 1?'))[1].content === original, 'Line numbers stay when the user asks about lines')
const block = [{ type: 'text', text: original }]
check(f.forModel(chat('Add a row', block))[1].content[0].text.includes('\nA,5\n'), 'Text blocks are handled too')
check(f.forModel([...messages, { role: 'user', content: '<system-reminder>line numbers</system-reminder>' }])[1].content !== original, 'App reminders do not count as the request')

check(f.edited([{ newText: 'a\nB\nc\n' }]) === '\nThe changed part of the file now reads:\na\nB\nc', 'An edit shows the new text')
check(f.edited([]) === '', 'No change, no extra text')
check(f.edited(Array(9).fill({ newText: 'z' })).endsWith('[3 more changed places]'), 'Many changes are summarised')
check(f.edited([{ newText: 'q'.repeat(90000) }]).length < 1800, 'A large change stays short')
check(f.replaced('a\nb\nc', 'a\nB\nc').endsWith('1 earlier line is no longer in the file:\nb'), 'Lost lines are named')
check(f.replaced('a\nb', 'a\nb\nc') === '' && f.replaced(null, 'a') === '', 'Added lines need no warning')

const code = 'def total(items):\n    result = 0\n    for item in items:\n        result += item.price\n    return result\n'
check(f.closest(code, 'result += item.cost').includes('        result += item.price\n'), 'A missed edit shows the closest text')
check(f.closest(code, '  for item in items:\n    result += item.price').includes('    for item in items:\n        result += item.price\n'), 'Several lines are shown with real spacing')
check(f.closest(code, 'SELECT zebra').includes('Nothing in the file looks similar'), 'Unrelated text is not guessed')
const big = Array.from({ length: 20000 }, (_, i) => `row ${i} value ${i * 7}`).join('\n')
const start = Date.now()
f.closest(big, 'row 19000 value 1')
check(Date.now() - start < 1500, 'Long files are searched quickly')

// Names, paths and leaked calls
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const args = require('../app/tool-args.cjs'), gate = require('../app/tool-gate.cjs'), safety = require('../app/tool-safety.cjs')
const write = { type: 'object', required: ['file_path', 'content'], properties: { file_path: { type: 'string' }, content: { type: 'string' }, mode: { type: 'string', enum: ['a', 'b'] } } }
const tools = [{ type: 'function', function: { name: 'write', parameters: write } }, { type: 'function', function: { name: 'read', parameters: { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string' } } } } }]
const call = (name, a) => ({ id: 'c' + Math.random(), type: 'function', function: { name, arguments: typeof a === 'string' ? a : JSON.stringify(a) } })
const other = call('write', { path: 'a.txt', text: 'hi' })
check(gate.validate(other, tools) === '' && JSON.parse(other.function.arguments).file_path === 'a.txt', 'Common names for a field are accepted')
check(gate.validate(call('write', { path: 'a', file: 'b', content: 'x' }), tools) !== '', 'Two possible files are never guessed between')
const why = args.explain(call('write', { mode: 'z', content: 5 }), tools)
check(why.includes('"file_path" is missing') && why.includes('"content" must be string, not number') && why.includes('must be one of: a, b'), 'Each problem is named')
check(why.includes('file_path (string, required)'), 'The expected fields are listed')
check(args.explain(call('write', '{"file_path":"a'), tools).includes('not complete JSON'), 'Broken JSON is explained')

const seam = '\n</content>\n</function>\n</tool_call>\n<tool_call>\n<function=read>\n<parameter=file_path>\n'
const two = call('write', { file_path: 'a.csv', content: 'x,y\n1,2\n' + seam + 'a.csv' })
const leaked = []
check(gate.validate(two, tools, leaked) === '' && JSON.parse(two.function.arguments).content === 'x,y\n1,2\n' && leaked[0] === 'read', 'A leaked second call is cut off and reported')
check(!safety.unleak({ content: 'Example:\n<tool_call>\n<function=read>\n</function>\n</tool_call>\n<tool_call>\n<function=read>\n</function>\n</tool_call>\n' }), 'Complete examples in a document stay whole')
check(!safety.unleak({ content: 'plain text' }), 'Ordinary text is untouched')

const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-locate-'))
const project = path.join(root, 'workspace', 'Projects', 'General')
fs.mkdirSync(project, { recursive: true })
fs.writeFileSync(path.join(project, 'core.py'), 'x = 1\n')
const at = (name, file) => f.locate(call(name, { file_path: file }), project)
check(at('edit', 'Projects\\General\\core.py') === 'core.py', 'A repeated project folder is dropped')
check(at('read', path.join(root, 'Projects', 'General', 'core.py')) === 'core.py', 'A long path with a missing part finds the project file')
check(at('write', 'Projects/General/new.txt') === 'new.txt', 'New files land in the project, not in a copy of its folders')
check(at('read', 'Projects/General/absent.py') === undefined && at('read', 'C:/Other/General/core.py') === undefined, 'Nothing is guessed without a match')
check(at('read', 'core.py') === undefined && at('read', '../General/core.py') === undefined, 'Correct and parent paths are left alone')
check(at('read', path.join(root, 'workspace', 'core.py')) === 'core.py', 'A long path that leaves out a folder finds the project file')
check(at('write', path.join(root, 'workspace', 'core.py')) === undefined, 'A new file is written exactly where it was asked for')
check(at('read', path.join(path.parse(root).root, 'elsewhere', 'core.py')) === undefined, 'A path to another place is not redirected')
fs.rmSync(root, { recursive: true, force: true })
const page = '<h1>Welcome to Old Name</h1>\n<p>Old Name helps.</p>\n<title>Northwind | Home</title>'
const left = f.remaining(page, '<title>Old Name | Home</title>', '<title>Northwind | Home</title>')
check(left.includes('"Old Name" still appears on 2 other lines') && left.includes('<h1>Welcome to Old Name</h1>'), 'Leftover old words are pointed out')
check(f.remaining('Fees: 30 days.\nNotice: 60 days.', 'Notice: 30 days.', 'Notice: 60 days.').includes('"30 days"'), 'A number is matched with its unit')
check(f.remaining('calc_totals(x)\n', 'calc_total(x)', 'order_total(x)') === '', 'Part of a longer name is not a leftover')
check(f.remaining('a = 2', 'a = 1', 'a = 2') === '' && f.remaining(page, 'x', '') === '', 'Small changes stay quiet')
check(f.remaining('timeout = 30\n'.repeat(90), 'timeout = 30', 'timeout = 95') === '', 'Text that is everywhere is not reported')
const short = f.forModel([{ role: 'user', content: 'Edit it' }, { role: 'tool', tool_call_id: 'e', content: [{ type: 'text', text: 'The file G:\\p\\src\\a.js has been updated successfully.' }, { type: 'text', text: 'note' }] }], 'G:\\p')
check(short[1].content[0].text === 'The file src\\a.js has been updated successfully.' && short[1].content[1].text === 'note', 'Project files are shown by their short name')

const again = (content) => {
  const state = safety.turn()
  const c = { id: 'e1', type: 'function', function: { name: 'edit', arguments: '{"file_path":"a","old_string":"x","new_string":"y"}' } }
  safety.track(state, [{ role: 'user', content: 'Edit' }, { role: 'assistant', tool_calls: [c] }, { role: 'tool', tool_call_id: 'e1', content }])
  return safety.replay(state, { ...c, id: 'e2' })
}
check(again('The file a has been updated successfully.'), 'A change that was made is never made twice')
check(!again('Error: old_string was not found in "a"'), 'A change that did not happen may be tried again')
{
  const { forModel } = require('../app/file-feedback.cjs'), err = (line) => JSON.stringify({ exitCode: 1, stdout: '', stderr: `Traceback (most recent call last):\r\n  File "C:\\w\\run.py", line 2, in <module>\r\n    parse(s)\r\n  File "C:\\w\\size.py", line 9, in parse\r\n    ${line}\r\nValueError: bad size 3XL\r\nValues on the line that failed:\r\n  s (str) = '3XL'\r\n` })
  const chat = (line, n) => [{ role: 'user', content: 'write size.py' }, ...Array.from({ length: n }, (_, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'z' + i, function: { name: 'run_python', arguments: JSON.stringify({ code: 'from size import parse\nparse("3XL")  #' + i }) } }] }, { role: 'tool', tool_call_id: 'z' + i, content: err(line) }]).flat()]
  const said = (line, n) => String(forModel(chat(line, n), os.tmpdir(), {}).at(-1).content)
  check(/refuses this value itself with: raise ValueError[^]*s \(str\) = '3XL'[^]*add one of its own/.test(said('raise ValueError(f"bad size {s}")', 2)), 'A value that the code refuses by itself needs a case of its own')
  check(!/refuses this value/.test(said('raise ValueError(f"bad size {s}")', 1)), 'Not at the first time')
  check(/this line is still the same/.test(said('return int(s)', 2)), 'Any other line is named as before')
}
check(again('Error: cannot write "a": disk full') && again('Request timed out'), 'An unclear outcome is never repeated')
const { needsFileWrite } = require('../app/harness-intel.cjs')
check(needsFileWrite('Write weights.json with the totals', '```json\n{"plate": 18.84, "bar": 15.7}\n```', tools), 'A short result shown in chat still belongs in its file')
check(!needsFileWrite('What does weights.json hold?', '```json\n{"plate": 18.84}\n```', tools), 'A question about a file writes nothing')

const intel = require('../app/harness-intel.cjs')
// A finished page belongs in a file, a piece of code that was asked about stays in the chat.
const doc = '<!DOCTYPE html>\n<html><head><title>Lena — Shopping & Plan</title></head><body>x</body></html>', asPage = (q, a, has) => intel.shownPage(q, a, [...tools, { function: { name: 'write' } }], has)
check(asPage('can you make me a shopping list page in green', '```html\n' + doc + '\n```\nSave as `shop.html`.')?.file_path === 'shop.html' && asPage('build me a timer', 'Here:\n```html\n' + doc + '\n```')?.file_path === 'lena-shopping-plan.html', 'A complete page shown in chat becomes a file')
check(!asPage('show me how to make a page', '```html\n' + doc + '\n```') && !asPage('why does this fail?', '```html\n' + doc + '\n```') && !asPage('make me a button', '```html\n<button>x</button>\n```') && !asPage('make me a page', '```html\n' + doc + '\n```', () => true), 'Explanations, pieces of code and files that exist stay as they are')
{
  const { notThere } = require('../app/step-notes.cjs'), here = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-there-'))
  fs.writeFileSync(path.join(here, 'a b.html'), 'x')
  fs.writeFileSync(path.join(here, 'Budget plan 2025.xlsx'), 'x')
  const file = 'file:///' + here.replaceAll('\\', '/')
  check(/none\.html does not exist/.test(notThere(`Start-Process "chrome.exe" -ArgumentList "${file}/none.html"`, here)) && /none\.pdf does not exist/.test(notThere('start none.pdf', here)), 'Opening a file that is not there is no success')
  check(!notThere(`Start-Process "${here}\\a b.html"`, here) && !notThere('Start-Process https://example.com/none.html', here) && !notThere('Get-Content none.html', here) && !notThere('Start-Process $file.html', here), 'Files that exist, web pages and other commands get no such remark')
  const { absent } = require('../app/step-notes.cjs'), gone = (q, name) => absent(`Error: cannot read "${path.join(here, name)}": not found`, q, here)
  check([['open final.html in the browser', 'final.html'], ['fix app.js please', 'app.js'], ['read notes.txt and write the total to sum.txt', 'notes.txt']].every((x) => /Do not write a file with this name[^]*could not find/.test(gone(...x))), 'A file that is only asked for is reported as missing, not made up')
  check(/similar name: Budget plan 2025\.xlsx\./.test(gone('open budget-2026.xlsx', 'budget-2026.xlsx')) && /No file has a similar name either/.test(gone('open final.html', 'final.html')), 'Files with a similar name are named right away')
  check([['read notes.txt and write the total to sum.txt', 'sum.txt'], ['create todo.html', 'todo.html'], ['add milk to list.txt', 'list.txt'], ['open list.txt, if it does not exist create it', 'list.txt'], ['open the menu', 'menu.html']].every((x) => !gone(...x)), 'A file that the request wants made gets no such remark')
  fs.rmSync(here, { recursive: true, force: true })
  // Four different steps in turn, each with its known result: one warning, then the end.
  const guard = require('../app/tool-safety.cjs'), circle = (size, n) => {
    const list = [{ role: 'user', content: 'x'.repeat(size) }], state = guard.turn()
    for (let i = 0; i < 60; i++) {
      list.push({ role: 'assistant', tool_calls: [{ id: 'k' + i, function: { name: 'desktop_ide', arguments: `{"action":"${i % n}"}` } }] }, { role: 'tool', tool_call_id: 'k' + i, content: i % 2 ? '{"error":"was not found"}' : '{"opened":"x"}' })
      if (guard.track(state, list) && !guard.aside(state, list, list.flatMap((m) => m.tool_calls || []), guard.outcomes(list), size)) return i + 1
    }
    return 99
  }
  check(circle(30, 4) <= 16 && circle(30, 60) === 99 && circle(5000, 4) > circle(30, 4), 'A short job that goes in circles ends soon, new steps and long jobs go on')
}
const files = (q) => intel.requestedFiles(q).join()
check(files('Write result.json with the totals') === 'result.json' && files('Clean staff.csv and save it as staff_clean.csv.') === 'staff_clean.csv', 'Requested files are recognised')
check(files('Read notes.txt and explain it') === '' && files('How do I create a config.json?') === '' && files('Do not write out.txt') === '', 'Reading, advice and refusals request nothing')
const nowhere = path.join(os.tmpdir(), 'fc-nowhere-' + process.pid)
const claim = (q) => intel.verifyTurnClaims({}, [{ role: 'user', content: [{ type: 'text', text: q }] }], 'Done.', nowhere)
check(claim('Write result.json with the totals').includes('"result.json", but it was not created') && claim('Explain totals') === '', 'A missing deliverable is reported')
const reading = [{ id: 'r', function: { name: 'read', arguments: '{}' } }]
const rows = new Map([['r', { content: view(Array.from({ length: 60 }, (_, i) => i + ',5'), 'End of file - total 60 lines') }]])
check(intel.calculationHint('What is the average value?', reading, rows).includes('run_python'), 'Long columns are calculated with code')
check(!intel.calculationHint('Summarise this', reading, rows) && !intel.calculationHint('What is the average?', [...reading, { id: 'p', function: { name: 'run_python' } }], rows), 'No hint when it is not needed')
const projects = require('../app/projects.cjs')
const ask = (title, content) => {
  const m = [{ role: 'system', content: 'Rules' }, { role: 'user', content }]
  projects.inject(m, { title, folder: 'C:/' + title, note: 'keep <b>' }, true)
  m[0].content += '\nMore rules'
  return m
}
const [here, there] = [projects.settle(ask('One', 'Hi')), projects.settle(ask('Two', [{ type: 'text', text: 'Hi' }]))]
check(here[0].content === there[0].content && here[0].content.endsWith('Rules\nMore rules'), 'The start of the prompt is the same in every project')
check(here[1].content.includes('"One"') && here[1].content.includes('keep <b>') && here[1].content.endsWith('Hi') && there[1].content[0].text.includes('"Two"') && there[1].content[1].text === 'Hi', 'Project details reach the model with the first request')
// The check at the end of a job.
const final = require('../app/final-check.cjs')
const desk = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-final-'))
fs.writeFileSync(path.join(desk, 'page.html'), '<h1>Northwind</h1>\n<p>Old Name plans</p>\n')
fs.writeFileSync(path.join(desk, 'out.csv'), 'a,b\n1,2\n')
const turnOf = (request, ...calls) => [
  { role: 'user', content: request },
  ...calls.flatMap(([name, input, said], i) => [
    { role: 'assistant', tool_calls: [{ id: 'c' + i, function: { name, arguments: JSON.stringify(input) } }] },
    { role: 'tool', tool_call_id: 'c' + i, content: said },
  ]),
]
const change = ['edit', { file_path: 'page.html', old_string: '<h1>Old Name</h1>', new_string: '<h1>Northwind</h1>' }, 'The file page.html has been updated successfully.']
const asked = (m, t = {}) => final.question(m, desk, t)
const leftover = asked(turnOf('In page.html the company is now Northwind.', change))
check(leftover.includes('"Old Name" in page.html') && leftover.includes('<p>Old Name plans</p>'), 'The check names the lines that kept the old text')
check(final.notice(turnOf('Rename it in page.html', change), desk).includes('Left unchanged') && final.notice(turnOf('Hello'), desk) === '', 'The person sees leftover lines too')
check(asked(turnOf('Change the title in page.html to Hi')).startsWith('No file was changed'), 'An edit that was only described is noticed')
check(!asked(turnOf('How do I change the title in page.html?')) && !asked(turnOf('What is the title in page.html?')) && !asked(turnOf('Suggest a change to page.html')), 'Questions and advice are not turned into edits')
check(asked(turnOf('Sort data and save it as out.csv', ['run_python', { code: 'x' }, '{"exitCode":0}'])).includes('1,2'), 'Files made by a script are checked')
check(!asked(turnOf('Fix the typo in page.html', ['edit', { file_path: 'page.html', old_string: 'plabs', new_string: 'plans' }, 'The file has been updated.'])), 'One plain edit needs no second look')
check(!asked(turnOf('In page.html the company is now Northwind.', change), { finalChecks: 2 }), 'The check runs at most twice')
check(asked(turnOf('Fix page.html so the tests pass. Do not change the tests.')).startsWith('No file was changed'), 'A limit in the request is not mistaken for advice')
const sums = ['write', { file_path: 'sum.json', content: '{}' }, 'Created file']
fs.writeFileSync(path.join(desk, 'sum.json'), '{"total": 5155.84, "year": 2026}')
check(asked(turnOf('Write sum.json with the total for 2026', sums)).includes('5155.84') && !asked(turnOf('Write sum.json with the total for 2026', sums)).includes('numbers 2026'), 'Numbers that nothing calculated are questioned')
check(!asked(turnOf('Write sum.json with the total for 2026', ['run_python', { code: 'x' }, '{"exitCode":0}'], sums)).includes('5155.84, '), 'Calculated numbers are accepted')
;(async () => {
const half = path.join(desk, 'half.csv')
fs.writeFileSync(half, 'item,price\nA,5\n')
const { runPython } = require('../app/local-tools.cjs')
const broke = await runPython({ code: 'f = open("half.csv", "w")\nf.write("item")\nf.flush()\nraise ValueError("x")', cwd: desk })
check(fs.readFileSync(half, 'utf8') === 'item,price\nA,5\n' && broke.stderr.includes('changes to half.csv were taken back'), 'A script that crashes leaves its files as they were')
const fine = await runPython({ code: 'open("half.csv", "a").write("B,7\\n")', cwd: desk })
check(fine.exitCode === 0 && fs.readFileSync(half, 'utf8').trim().endsWith('B,7'), 'A script that finishes keeps its changes')
const crash = await require('../app/local-tools.cjs').runPython({ code: 'api_token = "abc123"\nrows = {"invoice": "amount"}\nprint(rows["x"], api_token)' })
check(crash.exitCode === 1 && crash.stderr.includes("KeyError: 'x'") && crash.stderr.includes("rows (dict, 1 items) = {'invoice': 'amount'}") && !crash.stderr.includes('= \'abc123'), 'A crashed script shows what its variables held, without secrets')
let sentBody
const engine = { json: async (_, b) => ((sentBody = b), { choices: [{ message: { tool_calls: [{ function: { name: 'read' } }] } }], usage: {} }) }
const talk = [{ role: 'system', content: 'Rules' }, { role: 'user', content: 'Our brand is Northwind now.' }, { role: 'assistant', content: 'Noted.' }, ...turnOf('Apply that in page.html, everywhere', change)]
const reply = await final.run(engine, { messages: talk, tools: [] }, { messages: talk }, { folder: desk, turn: {}, room: 9000 })
check(!reply.choices && sentBody.messages.length === 2 && sentBody.messages[1].content.includes('Our brand is Northwind now.') && sentBody.messages[1].content.includes('Apply that in page.html'), 'The check sees the requests, not the work history, and only corrections count')
// On a small context the chat may be full while this short view still fits.
const tight = { folder: desk, turn: {}, room: -500, capacity: 8192 }
await final.run(engine, { messages: talk, tools: [], max_tokens: 2048 }, { messages: talk }, { ...tight, measure: async () => 6000 })
check(tight.turn.finalChecks === 1 && sentBody.max_tokens === 2048 && sentBody.reasoning_budget_tokens === 500, 'The check runs when only the chat itself is full')
await final.run(engine, { messages: talk, tools: [], max_tokens: 2048 }, { messages: talk }, { ...tight, turn: {}, measure: async () => 7000 })
check(sentBody.max_tokens === 1064 && sentBody.reasoning_budget_tokens === 354, 'It uses only the room that is left')
const none = {}
check((await final.run(engine, { messages: talk, tools: [] }, { messages: talk }, { ...tight, turn: none, measure: async () => 7600 })) === null && !none.finalChecks, 'Without any room it is skipped')
const typed = ['write', { file_path: 'out.csv', content: 'a,b' }, 'Created file']
check(asked(turnOf('Sort in.csv by date and save it as out.csv', typed)).startsWith('The result was written by hand'), 'A table typed by hand is redone by a script')
const fixedTurn = { corrections: new Map([['c0', change[1]]]) }
check(final.explain(turnOf('x', change), fixedTurn)[2].content.includes('Keep it.') && final.explain(turnOf('x', change), {})[2].content === change[2], 'The model learns where a correction came from')
const back = { function: { name: 'edit', arguments: JSON.stringify({ file_path: 'page.html', old_string: change[1].new_string, new_string: change[1].old_string }) } }
check(final.undoes(fixedTurn, back) && !final.undoes({}, back) && final.explain(turnOf('x', change), fixedTurn)[1].content === '', 'A correction is not undone')
check(asked(turnOf('Write sum.json with the total for 2026', sums, ['read', { file_path: 'sum.json' }, '5155.84'])).includes('5155.84'), 'Reading back its own file proves nothing')
check(asked(turnOf('Write totals.json with the total', ['run_python', { code: 'print(12.5)' }, '{"stdout":"12.5"}'])).match(/totals\.json, but that file does not exist[\s\S]*12\.5/), 'A requested file that was never made is noticed')
const crashed = ['run_python', { code: 'row["id"]' }, '{"exitCode":1,"stderr":"KeyError: id"}']
const retry = asked(turnOf('Write sum.json with the key "ledger_total"', crashed, sums), { finalChecks: 2 })
check(retry.includes('5155.84') && retry.includes('KeyError: id') && retry.includes('row["id"]'), 'A script that crashed proves nothing, and its error is shown')
check(asked(turnOf('Add a row to out.csv', ['run_python', { code: 'print(1)' }, '{"exitCode":0,"stdout":"a,b"}']), { at: Date.now() + 60000 }).startsWith('No file was changed'), 'A result that was only printed is noticed')
const shownFix = final.question(turnOf('Fix page.html so the tests pass.'), desk, {}, '<h1>Fixed</h1>')
check(shownFix.includes('Old Name plans') && shownFix.includes('<h1>Fixed</h1>'), 'A fix that was only shown is saved with the real file in sight')
const script = '```python\nimport json\nprint(json.dumps({"total": 1 + 2}))\n# more\n```\n{"total": 4}'
const python = [{ function: { name: 'run_python' } }]
check(intel.unrunScript('Write sum.json with the total', script, python) && !intel.unrunScript('Write a script total.py', script, python), 'A script that was only shown is run')
check(intel.shownScript(script).startsWith('import json') && !intel.shownScript(script + '\n' + script) && !intel.shownScript(script.replace('# more', '...')), 'Only one complete script is run as it stands')
const find = { function: { name: 'grep', arguments: JSON.stringify({ pattern: 'x', path: path.join(path.basename(path.dirname(desk)), path.basename(desk)) }) } }
f.locate(find, desk)
check(JSON.parse(find.function.arguments).path === '.', 'A search in a repeated project path is repaired')
fs.rmSync(desk, { recursive: true })
console.log(`PASS ${n} file feedback checks.`)
})().catch((e) => { console.error(e); process.exit(1) })
