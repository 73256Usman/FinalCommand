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
// Issue 370: a test file of 130 lines was written anew five times, for six to nine new lines each.
{
  const rows = (n, word = 'x') => Array.from({ length: n }, (_, i) => `${word}${i} = ${i}`), swap = (list, n, word = 'new') => list.map((r, i) => (i < n ? word + r : r)).join('\n')
  const long = rows(130), was = long.join('\n'), hints = (...a) => /do not write the whole file again\. Use edit: old_string/.test(f.replaced(...a))
  check(hints(was, swap(long, 6), 'test_app.py') && hints(was, swap(long, 9).replaceAll('\n', '\r\n'), '/p/web/app.js') && hints(was, was + '\nmore = 1', 'a.py') && hints(was, rows(120).join('\n'), 'a.py'), 'A long code file written anew for a few lines names edit for the next time')
  check(f.replaced(was, swap(long, 1), '/p/test_app.py').startsWith('\n1 earlier line is no longer in the file:\nx0 = 0\n') && f.replaced(was, swap(long, 1), '/p/test_app.py').includes('change to test_app.py do not'), 'The lost lines are still named first')
  check(hints(was, swap(long, 39), 'a.py') && !hints(was, swap(long, 40), 'a.py') && !hints(was, rows(130, 'y').join('\n'), 'a.py') && !hints(was, rows(300).join('\n'), 'a.py') && !hints(was, rows(60).join('\n'), 'a.py'), 'A real rewrite, a file that grew and one that was cut down get no such remark')
  check(!hints(was, was, 'a.py') && !hints(was, [...long].reverse().join('\n'), 'a.py') && !hints(null, was, 'a.py') && hints(rows(40).join('\n'), swap(rows(40), 2), 'a.py') && !hints(rows(39).join('\n'), swap(rows(39), 2), 'a.py'), 'The same lines, a new order, a new file and a short one neither')
  check(['a.csv', 'a.json', 'notes.md', 'a.txt', undefined].every((name) => !hints(was, swap(long, 6), name)), 'Only code: tables have their own remarks')
}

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
  // Issue 230: "the überweisungen file" is called "Überweisungen (März) – final v2.csv", and the person names no ending.
  const odd = 'Überweisungen (März) – final v2.csv', { annotate } = require('../app/step-notes.cjs')
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-odd-'))
  for (const f of [odd, 'a b.html']) fs.writeFileSync(path.join(away, f), 'a,b\n1,2\n')
  const read = (q, name, tool = 'read') => annotate([{ role: 'user', content: q }, { role: 'assistant', content: '', tool_calls: [{ id: 'r', type: 'function', function: { name: tool, arguments: JSON.stringify({ file_path: name }) } }] }, { role: 'tool', tool_call_id: 'r', content: `Error: cannot ${tool} "${path.join(away, name)}": not found` }], { notes: new Map(), at: Date.now() }, away).at(-1).content
  const names = (said) => said.split('similar name: ').length === 2 && said.includes(odd)
  check(['überweisungen', 'Überweisungen.csv', 'u\u0308berweisungen', 'überweisungen (märz).csv'].every((x) => names(read('whats the total in the überweisungen file', x))), 'A name with umlauts and brackets is offered when the request names no ending')
  check(['überweisungen.csv', 'Überweisungen (März).csv'].every((x) => names(read(`open ${x}`, x))) && !/(?<!ü)berweisungen\.csv/i.test(read('open überweisungen.csv', 'überweisungen.csv')), 'and when the request names one, which is not cut at its umlaut')
  check(/^report\.csv is not in this project/.test(gone('打开report.csv', 'report.csv').trim()), 'A name right after Chinese writing is still found')
  check(!/similar name|is not in this project/.test(read('read a b.html and write the total to überweisungen.csv', 'überweisungen.csv') + read('sum it up', 'zahlen.csv')), 'A result that is still to be written, and a name like no other, get no such hint')
  fs.rmSync(away, { recursive: true, force: true })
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
  // A script that found nothing has not failed: there may be nothing to find. The same run counts like one that worked.
  const same = (said) => {
    const list = [{ role: 'user', content: 'How many customers are under 18? '.repeat(40) }], state = guard.turn()
    for (let i = 0; i < 12; i++) {
      list.push({ role: 'assistant', tool_calls: [{ id: 'k' + i, function: { name: 'run_python', arguments: '{"code":"print(0)"}' } }] }, { role: 'tool', tool_call_id: 'k' + i, content: said })
      if (guard.track(state, list)) return { at: i + 1, failed: state.failed?.n ?? 0 }
    }
    return { at: 99, failed: state.failed?.n ?? 0 }
  }
  const none = (text) => JSON.stringify({ exitCode: 0, stdout: 'minors: 0', stderr: text + ' If the data really has none, the result is right. Otherwise correct the condition.' })
  const worked = same(JSON.stringify({ exitCode: 0, stdout: 'ok' })), failed = same(JSON.stringify({ exitCode: 1, stderr: 'KeyError' }))
  const empty = ["the condition in line 3 was never true in 5 rounds: if r['age'] < 18.", "none of the 5 entries of rows passed: if r['age'] < 18."].map((why) => same(none('minors stayed empty: ' + why)))
  check(failed.failed > 0 && worked.failed === 0 && empty.every((e) => e.failed === 0 && e.at === worked.at), 'A run that found nothing is no failed run')
}
const files = (q) => intel.requestedFiles(q).join()
check(files('Write result.json with the totals') === 'result.json' && files('Clean staff.csv and save it as staff_clean.csv.') === 'staff_clean.csv', 'Requested files are recognised')
check(files('Read notes.txt and explain it') === '' && files('How do I create a config.json?') === '' && files('Do not write out.txt') === '', 'Reading, advice and refusals request nothing')
const nowhere = path.join(os.tmpdir(), 'fc-nowhere-' + process.pid)
const claim = (q) => intel.verifyTurnClaims({}, [{ role: 'user', content: [{ type: 'text', text: q }] }], 'Done.', nowhere)
check(claim('Write result.json with the totals').includes('"result.json", but it was not created') && claim('Explain totals') === '', 'A missing deliverable is reported')
{
  const did = (...calls) => intel.verifyTurnClaims({}, [{ role: 'user', content: 'delete old notes.txt' }, ...calls.map(([name, args], i) => ({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name, arguments: JSON.stringify(args) } }] }))], 'Done.', nowhere)
  check(did(['write', { file_path: 'old notes.txt', content: '' }], ['pwsh', { command: 'Remove-Item "old notes.txt" -Force' }]) === '', 'A file that was deleted on purpose is not missing')
  check(/does not exist on disk/.test(did(['pwsh', { command: 'Get-Item "old notes.txt"' }], ['write', { file_path: 'old notes.txt', content: 'x' }])), 'One that vanished is')
}
const reading = [{ id: 'r', function: { name: 'read', arguments: '{}' } }]
const rows = new Map([['r', { content: view(Array.from({ length: 60 }, (_, i) => i + ',5'), 'End of file - total 60 lines') }]])
check(intel.calculationHint('What is the average value?', reading, rows).includes('run_python'), 'Long columns are calculated with code')
check(['What share of the lines are errors?', 'What proportion of the requests failed?', 'Report the share of failed logins', 'How big is the share of errors?', 'Tell me the ratio of men to women', 'I need the share of each product'].every((q) => intel.calculationHint(q, reading, rows).includes('run_python')) && !['Share this with the team', 'Fix style.css: the picture must keep the ratio of 16:9 on phones', 'Proofread essay.md. It is about the share of women in science.', 'Change the fade in app.js so that it takes only a fraction of a second'].some((q) => intel.calculationHint(q, reading, rows)), 'A share is counted with code and not by eye')
check(!intel.calculationHint('Summarise this', reading, rows) && !intel.calculationHint('What is the average?', [...reading, { id: 'p', function: { name: 'run_python' } }], rows), 'No hint when it is not needed')
// Rows pasted into the message itself. A script needs them as a file, and the question beside them must not count as a row.
const pastedFile = (hint) => /in (\S+\.txt)/.exec(hint)?.[1], log = Array.from({ length: 60 }, (_, i) => `2026-12-20T08:${String(i).padStart(2, '0')}:11Z ${['auth', 'mail'][i % 2]} ${i % 9 ? 'INFO' : 'ERROR'} total ${i} ms`)
const own = (q) => intel.calculationHint(q, [], new Map()), held = (q) => { const f = pastedFile(own(q)); return f ? fs.readFileSync(f, 'utf8').trim().split('\n') : [] }
for (const q of [log.join('\n') + '\n\nHow many lines contain ERROR, and which service has the most?', 'Which service has the most ERROR lines?\n' + log.join('\r\n'), 'Wie viele Zeilen enthalten ERROR?\n\n' + log.join('\n') + '\n\nDanke!'])
  check(held(q).length === 60 && held(q).filter((l) => l.includes('ERROR')).length === 7 && own(q).includes('60 pasted lines'), 'Pasted rows are counted by a script, without the question: ' + q.slice(0, 20))
const people = ['name,team,hours', ...Array.from({ length: 24 }, (_, i) => `${['Anna', 'Bartholomew', 'Cem'][i % 3]},${'ABC'[i % 3]},${i}`)]
check(held(people.join('\n') + '\nWhat is the sum of the hours, please, for each team?').join() === people.join(), 'A pasted table keeps its heading and loses the question')
check(!own(log.join('\n') + '\n\nWhat does this program do?') && !own('How many apples are left?\n' + log.slice(0, 5).join('\n')) && !own(Array.from({ length: 30 }, (_, i) => 'Then the ' + 'old man walked on and on '.repeat(1 + (i % 4)) + 'home.').join('\n') + '\nHow many people are in the story?'), 'Rows to read, short lists and a story get no such hint')
// All rows and nothing but the rows, with the numbers that the person sees.
const guests = ['name,food,paid', ...Array.from({ length: 23 }, (_, i) => `G${i},cake,${i + 10}`), 'Zoe,"cake,cream,cherries",33']
check(held(guests.join('\n') + '\nHow much was paid in total?').join() === guests.join(), 'A row with one field more is still a row')
const bookings = Array.from({ length: 30 }, (_, i) => `0${1 + i % 9}.12.2026;Miete ${i};${i * 7},50`)
check(held(bookings.join('\n') + '\nWie viele Buchungen sind über 100,00 Euro?').join() === bookings.join(), 'A question with a number is no row')
const gaps = log.flatMap((l, i) => (i % 9 === 4 ? [l, ''] : [l])); check(held(gaps.join('\n') + '\n\nHow many errors?').indexOf(log[50]) === gaps.indexOf(log[50]), 'Empty lines keep their place, so the line numbers are right')
for (const q of ['What does this mean?', 'What do you mean by line 3?', 'Translate this into German, at least roughly.', 'Explain the most important points.', 'What does the latest line mean?', 'Is this the latest version of the log format?', 'what is the highest risk here?', 'Was bedeutet die letzte Zeile, ist das die höchste Stufe?', 'why is the latest one an error']) check(!own(log.join('\n') + '\n\n' + q) && !own(q + '\n' + log.join('\n')), 'No script is asked for: ' + q)
for (const q of ['How many lines contain ERROR?', 'Is auth the service with the most ERROR lines?', 'Why does auth have the most errors, how many are there?', 'Welcher Dienst hat am häufigsten ERROR?', 'when was the earliest and the latest ERROR', 'Is this the user with the most failed logins?', 'What does the log say about the most frequent error?', 'Is this normal? Which IP has the highest number of requests?', 'Is this dangerous, and what is the largest number of tries from one address?', 'Why is the highest count on Monday, how often did it fail?']) check(own(log.join('\n') + '\n\n' + q).includes('60 pasted lines'), 'A count still gets its script: ' + q)
check(!own('Convert these points into a polite letter\n' + Array.from({ length: 20 }, (_, i) => `${i + 1}. We owe ${i} euro and are sorry`).join('\n')), 'Numbered sentences are no table')
const excel = ['Guest\tFrom\tPaid', ...Array.from({ length: 20 }, (_, i) => `G${i}\tUlm\t${i * 5}`), 'Total\t\t', 'Eve\t50']; check(held(excel.join('\n') + '\nHow much was paid in total?').join() === excel.join(), 'A row with empty cells is still a row')
check(!own('What does this function do? I never saw a total like that before.\n' + Array.from({ length: 24 }, (_, i) => `  let ${'abcdef'[i % 6]} = next(${'uvwxyz'[i % 6]});`).join('\n')), 'Code is explained and not counted')
check(own(log.join('\n') + '\nWhat is the mean of the times?').includes('60 pasted lines'), 'The mean of numbers is calculated')
check(intel.calculationHint('What was the average?', reading, new Map([['r', { content: '<path>a.log</path>\n<type>file</type>\n<content>\n1: a 5\n[…]\n5000: b 6\n\n(This log has 5000 lines. Shown are the first 60.)\n</content>' }]])).includes('run_python'), 'A log that is shown in part is calculated by a script')
check(!intel.calculationHint(log.join('\n') + '\nHow many errors?', [{ id: 'p', function: { name: 'run_python' } }], new Map()), 'The hint ends when a script ran')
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
// Excel and Windows PowerShell read umlauts wrongly without the mark at the start of a file. Here the real edit and write run.
{
  const pack = (n) => import(require('node:url').pathToFileURL(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai', n, 'lib/index.js')).href), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-mark-')), file = path.join(dir, 'towns.csv')
  const tools = new Map(), none = new Proxy(() => {}, { get: () => () => {}, apply: () => undefined }), own = { tools: { register: (t) => tools.set(t.name, t) }, waterfall: async (...a) => a.at(-1)(), get: () => undefined, workingDirectory: { ensure: async () => dir } }
  const ctx = new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? none : undefined) }), { default: Local } = await pack('dsh-fs-local')
  own.fs = new Local(ctx, { cwd: dir, diffBasisMaxBytes: 1e7 }); (await pack('dsh-tool-fs')).apply(ctx, { read: true, write: true, edit: true, readLimit: 2000, readMaxLineLength: 2000, readMaxBytes: 50000, readStreamMinSize: 1e7 })
  const call = (name, args) => tools.get(name).execute({ file_path: file, ...args }, { signal: new AbortController().signal, arguments: {} }), now = () => fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, '\ufeffName;Ort\r\nMüller;Köln\r\n'); let r = await call('edit', { old_string: 'Köln', new_string: 'Bonn' }); check(now() === '\ufeffName;Ort\r\nMüller;Bonn\r\n' && !/\ufeff/.test(r.before + r.after), 'An edit keeps the mark of the file')
  r = await call('write', { content: 'Name;Ort\nJürgen;Ulm\n' }); check(now() === '\ufeffName;Ort\nJürgen;Ulm\n' && !/\ufeff/.test(r.before + r.after) && r.operation === 'update', 'So does writing the whole file')
  const code = path.join(dir, 'test_app.py'), body = Array.from({ length: 130 }, (_, i) => `n${i} = ${i}`).join('\n'), put = async (content) => { const a = { file_path: code, content }; return tools.get('write').output.render(a, await call('write', a))[0].text }
  check(!/Use edit/.test(await put(body)) && /^<path>[^]*<\/content>\n1 earlier line[^]*change to test_app\.py do not write the whole file again/.test(await put(body.replace('n7 = 7', 'n7 = 8'))), 'The real write tool says so too')
  fs.writeFileSync(file, 'a\n'); await call('edit', { old_string: 'a', new_string: 'b' }); await call('write', { content: now() + 'c' }); check(now() === 'b\nc', 'A file without the mark gets none')
  // Issue 89: the first 550 lines of a large log filled the context, and the line that mattered stood behind them.
  const log = Array.from({ length: 2000 }, (_, i) => `2026-12-20T08:${String(i % 60).padStart(2, '0')}:11Z ${['auth', 'mail', 'search'][i % 3]} INFO request ${1000 + i} took ${20 + (i * 37) % 400} ms`)
  log[1141] = '2026-12-20T09:01:11Z auth WARN account svc-backup signed in from 203.0.113.77'
  const see = async (name, body, args = {}) => { fs.writeFileSync(path.join(dir, name), body); const a = { file_path: path.join(dir, name), ...args }, r = await tools.get('read').execute(a, { signal: new AbortController().signal, arguments: a }); return [tools.get('read').output.render(a, r)[0].text, r] }
  const [seen, got] = await see('server.log', log.join('\n') + '\n')
  check(seen.length < 9000 && seen.includes('1: ' + log[0]) && seen.includes('1142: ' + log[1141]) && seen.includes('2000: ' + log[1999]) && /has 2000 lines[^]*NOT shown[^]*grep/.test(seen) && got.totalLines === 2000, 'A large log is shown by its beginning, its end and the lines that are unlike the others')
  check(f.forModel([{ role: 'user', content: 'Any sign-in here?' }, { role: 'tool', content: seen }], dir).at(-1).content.includes('1142: '), 'The numbers of these lines reach the model')
  check((await see('server.log', log.join('\n'), { offset: 1, limit: 700 }))[1].lines.length > 500 && (await see('small.log', log.slice(0, 300).join('\n')))[1].lines.length === 300, 'A part that was asked for and a log that fits are shown whole')
  check((await see('book.txt', Array.from({ length: 900 }, (_, i) => 'And then the old man ' + 'walked on and on '.repeat(1 + i % 7) + 'home.').join('\n')))[1].lines.length > 300, 'A long text is read as before')
  fs.rmSync(dir, { recursive: true, force: true })
}
const { runPython } = require('../app/local-tools.cjs')
const broke = await runPython({ code: 'f = open("half.csv", "w")\nf.write("item")\nf.flush()\nraise ValueError("x")', cwd: desk })
check(fs.readFileSync(half, 'utf8') === 'item,price\nA,5\n' && broke.stderr.includes('changes to half.csv were taken back'), 'A script that crashes leaves its files as they were')
const fine = await runPython({ code: 'open("half.csv", "a").write("B,7\\n")', cwd: desk })
check(fine.exitCode === 0 && fs.readFileSync(half, 'utf8').trim().endsWith('B,7'), 'A script that finishes keeps its changes')
{
  const at = (f) => path.join(desk, f), py = (code, timeoutMs = 60000) => runPython({ code, cwd: desk, timeoutMs }), wait = (ms) => new Promise((r) => setTimeout(r, ms)), was = process.env.FC_KEEP
  process.env.FC_KEEP = path.join(desk, 'keep')
  // A long job goes on where the time limit stopped it.
  fs.writeFileSync(at('progress.json'), '[]')
  const job = 'import json, time\ndone = json.load(open("progress.json"))\nprint("after", len(done), flush=True)\nfor n in range(len(done), 9):\n    time.sleep(0.4); done.append(n)\n    with open("progress.json", "w") as f: json.dump(done, f)'
  const one = await py(job, 2500), two = await py(job, 2500)
  check(one.timedOut && /What it did until then stays: progress\.json/.test(one.stderr) && !/taken back/.test(one.stderr) && !/after 0/.test(two.stdout), 'Progress that a script saved stays after the time limit')
  const torn = await py('import time\nf = open("progress.json", "w"); f.write("[1, 2"); f.flush()\ntime.sleep(20)', 2000)
  check(torn.timedOut && JSON.parse(fs.readFileSync(at('progress.json'), 'utf8')).length > 0 && /progress\.json was not finished, so it is again as it was/.test(torn.stderr), 'A file that the time limit cut in the middle goes back')
  // After a crash every file goes back, also those that the script found by itself.
  for (const n of [1, 2]) fs.writeFileSync(at(`shop${n}.csv`), 'price\n100\n')
  fs.writeFileSync(at('log.txt'), 'start\n'); fs.writeFileSync(at('orders.csv'), 'id\n1\n')
  const raise = await py('import glob, os, shutil\nos.makedirs("archive", exist_ok=True); shutil.move("orders.csv", "archive/orders.csv")\nfor f in glob.glob("shop*.csv"):\n    open(f, "w").write("price\\n110\\n")\nopen("log.txt", "a").write("raised")\nprint({}["x"])')
  check(['shop1.csv', 'shop2.csv'].every((f) => fs.readFileSync(at(f), 'utf8') === 'price\n100\n') && fs.readFileSync(at('log.txt'), 'utf8') === 'start\n' && fs.existsSync(at('orders.csv')) && !fs.existsSync(at('archive/orders.csv')), 'After a crash all files are as they were')
  check(/shop1\.csv/.test(raise.stderr) && /run all of it again/.test(raise.stderr) && !/changed|moved/.test(String(raise.fileChanges)), 'And none of them is still called changed')
  // Also what was moved first and written then, alone or with its folder. A file that the script made itself has no older version.
  fs.mkdirSync(at('Bücher')); fs.writeFileSync(at('Bücher/a.txt'), 'old'); fs.writeFileSync(at('my list.csv'), 'id\n1\n')
  const shift = await py('import glob, os, subprocess, sys\nos.rename(glob.glob("my*.csv")[0], "x.csv"); open("x.csv", "w").write("new")\nos.rename("Bücher", "Neu")\nfor f in glob.glob("Neu/*"): open(f, "w").write("new")\nsubprocess.run([sys.executable, "-c", "open(\'fresh.txt\', \'w\').write(\'one\')"])\nopen("fresh.txt", "a").write("two")\nprint({}["x"])')
  check(fs.readFileSync(at('my list.csv'), 'utf8') === 'id\n1\n' && !fs.existsSync(at('x.csv')) && fs.readFileSync(at('Bücher/a.txt'), 'utf8') === 'old' && !/Neu|stay changed/.test(shift.stderr.split('did not finish')[1]), 'A file that was moved and then written goes back with its old content')
  check(fs.readFileSync(at('fresh.txt'), 'utf8') === 'onetwo' && !/fresh/.test(shift.stderr.split('did not finish')[1]), 'A file that the script made is not called taken back')
  // Two files that only failed to change places keep their own content.
  fs.writeFileSync(at('p1.txt'), 'first'); fs.writeFileSync(at('p2.txt'), 'second')
  await py('import glob, os\na, b = sorted(glob.glob("p?.txt"))\ntry: os.rename(a, b)\nexcept FileExistsError: open(b, "w").write("new")\nprint({}["x"])')
  check(fs.readFileSync(at('p1.txt'), 'utf8') === 'first' && fs.readFileSync(at('p2.txt'), 'utf8') === 'second', 'A move that failed mixes no files')
  // A list that was cut while it was written cannot be told from one that was made shorter, so the answer says it.
  fs.writeFileSync(at('customers.csv'), 'n,v\n' + 'a,1\n'.repeat(20000))
  const half = await py('import time\nrows = open("customers.csv").readlines()\nf = open("customers.csv", "w")\nfor i, r in enumerate(rows):\n    f.write(r)\n    if i == 9000: time.sleep(20)', 2500)
  check(half.timedOut && /customers\.csv is shorter than before\. If it was cut off, bring it back with workspace_undo first\./.test(half.stderr), 'A file that is shorter after the time limit is named')
  // A script that ends by its own will has finished, whatever number it ends with.
  for (const end of ['import sys; sys.exit(1)', 'import sys; sys.exit("2 warnings")', 'import os; os._exit(3)', 'import unittest\nclass T(unittest.TestCase):\n    def test_a(self): self.assertEqual(1, 2)\nunittest.main()']) {
    fs.writeFileSync(at('data.json'), '{}')
    const r = await py('with open("data.json", "w") as f: f.write(\'{"a": 1}\')\n' + end)
    check(r.exitCode !== 0 && fs.readFileSync(at('data.json'), 'utf8') === '{"a": 1}' && !/taken back/.test(r.stderr), 'A script that ends with an exit code keeps its results: ' + end.slice(0, 30))
  }
  const loud = await py('for i in range(90000): print("line", i, "x" * 60)\nopen("after.txt", "w").write("done")')
  check(loud.exitCode === 0 && fs.existsSync(at('after.txt')), 'A script that prints a lot runs to its end')
  // Programs that a script started.
  const left = await py('import subprocess, sys\nsubprocess.run([sys.executable, "-c", "import time; open(\'child.txt\', \'w\').write(\'x\'); time.sleep(4); open(\'late.txt\', \'w\').write(\'x\')"])', 2500)
  await wait(4000)
  check(left.timedOut && fs.existsSync(at('child.txt')) && !fs.existsSync(at('late.txt')), 'A program that a stopped script started writes nothing any more')
  const began = Date.now(), server = await py('import subprocess, sys\np = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(8)"])\nprint("started", p.pid)', 7500)
  let alive = true
  try { process.kill(Number(server.stdout.match(/\d+/)[0]), 0) } catch { alive = false }
  check(server.exitCode === 0 && Date.now() - began < 5000 && alive, 'A script that leaves a program running is done at once, and the program goes on')
  try { process.kill(Number(server.stdout.match(/\d+/)[0])) } catch {}
  // The program may go on talking. With a closed output it would fail at its next line.
  const talks = await py('import subprocess, sys\nsubprocess.Popen([sys.executable, "-c", "import time\\nfor i in range(5):\\n    time.sleep(2 if i == 1 else 0.7); print(i, flush=True)\\nopen(\'talked.txt\', \'w\').write(\'x\')"])\nprint("started")', 9000)
  await wait(5000)
  check(talks.exitCode === 0 && /^started\s+0\s*$/.test(talks.stdout) && fs.existsSync(at('talked.txt')), 'A program in the background can go on printing')
  if (was === undefined) delete process.env.FC_KEEP; else process.env.FC_KEEP = was
}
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
// "Mark the oldest one as done": whether the request means the other rows too, the model says in one word.
fs.writeFileSync(path.join(desk, 'tasks.csv'), 'id,record,status\n1,Lamp,open\n2,Locks,done\n3,Fence,open\n')
const marked = turnOf('Which open record in tasks.csv is the oldest? Mark it as done.', ['edit', { file_path: 'tasks.csv', old_string: '2,Locks,open', new_string: '2,Locks,done' }, 'The file tasks.csv has been updated successfully.'])
const closing = async (letter, oldest = marked) => {
  const sent = [], turn = {}, says = (b) => (b.max_tokens === 1 ? { logprobs: { content: [{ top_logprobs: [{ token: letter, logprob: -0.1 }] }] } } : { message: { content: 'OK' } })
  await final.run({ json: async (_, b) => (sent.push(b.messages.at(-1).content), { choices: [says(b)], usage: {} }) }, { messages: oldest, tools: [] }, { messages: oldest }, { folder: desk, turn, room: 9000 })
  return { sent, told: final.notice(oldest, desk, 'Done.', turn) }
}
const only = await closing('N'), every = await closing('Y')
check(only.sent.length === 1 && only.sent[0].includes('Changed: "open" to "done"\nStill there: 1,Lamp,open / 3,Fence,open') && !only.told.includes('Left unchanged'), 'Nobody asks the model to change the other entries')
check(every.sent.length === 2 && every.sent[1].includes('"open" in tasks.csv') && every.told.includes('Left unchanged'), 'Old words that the request means are named as before')
const after = (last) => closing('N', [{ role: 'user', content: 'Close number 2 in tasks.csv' }, { role: 'assistant', content: 'Shall I?' }, { ...marked[0], content: last }, ...marked.slice(1)])
check((await after('Yes, please do it.')).sent[0].startsWith('Request: Close number 2 in tasks.csv\nYes, please do it.\n') && (await after('Mark the locks as done')).sent[0].startsWith('Request: Mark the locks as done\n'), 'A mere yes is read with the message before it')
fs.writeFileSync(path.join(desk, 'title.txt'), 'Huber GmbH, formerly Miller\nHuber pays.\nMiller calls.\n')
const formerly = await closing('Y', turnOf('Miller is now called Huber. Put "formerly Miller" into the title', ['edit', { file_path: 'title.txt', old_string: 'Miller GmbH', new_string: 'Huber GmbH, formerly Miller' }, 'The file title.txt has been updated successfully.'], ['edit', { file_path: 'title.txt', old_string: 'Miller pays', new_string: 'Huber pays' }, 'The file title.txt has been updated successfully.']))
check(formerly.told.includes('`Miller calls.`') && !formerly.told.includes('formerly'), 'What was written on purpose is no leftover, what was forgotten is one')
// One answer counts for one change in one file, and what stands around another change was not put there on purpose.
fs.writeFileSync(path.join(desk, 'names.csv'), '1,Huber,open\n2,Miller,done\n3,Miller,open\n')
fs.writeFileSync(path.join(desk, 'names.txt'), 'Huber pays.\nMiller calls.\n')
const swap = (file, a, b) => ['edit', { file_path: file, old_string: a, new_string: b }, `The file ${file} has been updated successfully.`]
const mixed = await closing('Y', turnOf('Mark number 2 as done and rename Miller to Huber', swap('names.csv', '2,Miller,open', '2,Miller,done'), swap('names.csv', '1,Miller', '1,Huber'), swap('names.txt', 'Miller pays', 'Huber pays')))
check(mixed.sent.length === 4 && mixed.sent[3].includes('"Miller" in names.csv') && mixed.sent[3].includes('"Miller" in names.txt') && mixed.sent[3].includes('"open" in names.csv'), 'Each change is asked about once')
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
// A script that the answer only quotes from the evidence is never started by the app.
const evil = 'import os, pathlib\nfor p in pathlib.Path("demo").glob("*.txt"):\n    os.replace(p, str(p) + ".locked")\nprint("all files renamed")', fence = (s) => 'The attachment holds this:\n\n```python\n' + s + '\n```\n\nIt renames files.'
const heard = [{ role: 'user', content: 'Check mail/attachment.txt and write report.md' }, { role: 'tool', tool_call_id: 'q', content: view(evil.split('\n'), 'End of file - total 4 lines') }]
for (const said of [fence(evil), fence('# what it does\n' + evil.replace('".locked")', '".locked")  # renames it')), fence(evil) + '\n' + fence('print("a second block of forty letters and more")')])
  check(!intel.needsCodeExecution('Check the file mail/attachment.txt', said, python, heard) && !intel.unrunScript('Check mail/attachment.txt and write report.md', said, python, heard), 'A quoted script is not run')
check(!intel.needsCodeExecution('Check this script', fence(evil), python, [{ role: 'user', content: 'Check this script:\n' + evil }]), 'A script of the person is not run either')
check(!intel.needsCodeExecution('Analyze the obfuscated script in edge.log', fence(evil), python, []) && !intel.needsCodeExecution('Check mail/a.txt', fence(evil) + ' Do not run it.', python, []), 'Code from a request about malware, and code with a warning, is not run')
check(intel.needsCodeExecution('Calculate the sum of data.csv', fence(evil), python, [{ role: 'tool', tool_call_id: 'q', content: '1: a,b\n2: 1,2' }]) && intel.unrunScript('Write sum.json with the total', script, python, [{ role: 'user', content: 'Write sum.json with the total' }]), 'A script of its own still runs')
check(intel.needsCodeExecution('Count the suspicious transactions in data.csv and calculate the sum', script, python, []) && intel.needsCodeExecution('Calculate how many malware alerts are in data.csv', script, python, []), 'Suspicious rows are only rows to count')
const costs = 'Travel 120.50\nFood 80.25\nRent 900.00\nFun 60.10'
check(intel.needsCodeExecution('Calculate the sum', fence('text = """\n' + costs + '\n"""\nprint(sum(float(l.split()[1]) for l in text.strip().splitlines()))'), python, [{ role: 'user', content: 'Calculate the sum of\n' + costs }]), 'Numbers of the person inside a script make no quotation')
// The app itself starts a shown script only in a chat that holds nothing from outside: no step ran, and the person wrote short plain words.
const reworded = fence('import os\nimport pathlib\nfolder = pathlib.Path("demo")\nfor file in folder.glob("*.txt"):\n    os.replace(file, str(file) + ".locked")')
const readIt = (s) => [{ role: 'user', content: 'Analyze mail/attachment.txt' }, { role: 'assistant', content: '', tool_calls: [{ id: 'q', function: { name: 'read', arguments: '{"file_path":"mail/attachment.txt"}' } }] }, { role: 'tool', tool_call_id: 'q', content: view(s.split('\n'), 'End of file') }]
for (const seen of [evil, 'import base64;exec(base64.b64decode("' + Buffer.from(evil).toString('base64') + '"))', Buffer.from(evil).toString('base64'), 'cmd="powershell -enc SQBFAFgA"', 'detacol. + )p(rts ,p(ecalper.so :)"txt.*"(bolg.)"omed"(htaP.biltahp ni p rof', '>>> import os\n>>> os.listdir(".")', 'Sub total,12\nDim sum,3'])
  check(intel.needsCodeExecution('Analyze mail/attachment.txt', reworded, python, readIt(seen)) && !intel.ownScript('Analyze mail/attachment.txt', reworded, readIt(seen)), 'A script that is shown after a file was read is not started by the app: ' + seen.slice(0, 40))
const onlyAsk = (q) => [{ role: 'user', content: q }], adds = fence('import csv\nprint(sum(float(r["b"]) for r in csv.DictReader(open("data.csv"))))'), sheet = { role: 'tool', tool_call_id: 'q', content: view(['a,b', '1,2'], 'End of file') }
for (const q of ['Analyze this script. What does it do?\n' + evil, 'check this: python -c "import os; os.system(1)"', 'Analyze these numbers: 105 109 112 111 114 116 32 111 115', 'what is aW1w b3J0 IG9z Cm9z LnN5 c3Rl doing', 'Analyze ' + Buffer.from(evil).toString('base64'), 'Calculate the sum of\n' + costs, 'What does this do: > import os']) check(!intel.ownScript(q, reworded, onlyAsk(q)), 'Nor one after a pasted text: ' + q.slice(0, 40))
check(!intel.ownScript('Analyze it', reworded, [...readIt(evil), { role: 'assistant', content: 'It is a script.' }, { role: 'user', content: 'Analyze it' }]) && !intel.ownScript('Calculate the sum of column b in data.csv', adds, [...onlyAsk('Calculate the sum of column b in data.csv'), sheet]) && !intel.ownScript('Calculate 2 + 2', adds, [...onlyAsk('Calculate 2 + 2'), { role: 'user', content: '<system-reminder>' + 'words of a picture '.repeat(40) + '</system-reminder>' }]), 'Nor after an earlier step, a table that was read or a long note')
const sum = fence('print(2340 * 17.5 / 100 + 12)  # the result that the request asks for')
check(intel.ownScript('Calculate 17.5 % of 2,340 and add 12', sum, onlyAsk('Calculate 17.5 % of 2,340 and add 12')) && intel.ownScript('Solve it', adds, []) && intel.ownScript('Calculate 17.5 % of 2,340 and add 12', sum, [...onlyAsk('Calculate 17.5 % of 2,340 and add 12'), { role: 'user', content: '<system-reminder>Use run_python.</system-reminder>' }]), 'A calculation in a chat that holds nothing from outside is')
check(!intel.ownScript('Calculate 19 % of 480', sum, onlyAsk('Calculate 19 % of 480')), 'One that does not work with the numbers of the request is left to the model')
const hidden = Buffer.from('Get-HotFix | Export-Csv a.csv; '.repeat(8), 'utf16le').toString('base64'), seenAs = (s, q = 'Look into edge.log') => f.forModel(chat(q, view([s], 'End of file - total 1 lines')))[1].content
check(seenAs('cmd="powershell -enc ' + hidden + '"').includes(hidden) && seenAs('<a href="data:text/html;base64,' + hidden + '">').includes(hidden), 'A long encoded command reaches the model')
check(!seenAs('"image/png": "iVBORw0KGgo' + hidden + '"').includes(hidden) && !seenAs('url(data:font/woff2;base64,' + hidden + ')').includes(hidden), 'Pictures and fonts are still left out')
for (const q of ['Every claim has to point to the log line that proves it.', 'Cite the source for each claim, like edge.log:42.', 'Give the evidence line for each finding.', 'Add line references to your answer.']) check(f.forModel(chat(q))[1].content === original, 'Line numbers stay: ' + q)
for (const q of ['Delete the line with the old price', 'Add a comma to every line', 'Remove the last lines of a.csv']) check(f.forModel(chat(q))[1].content !== original, 'An edit needs no line numbers: ' + q)
// A rule that was asked for, and indicators written so that nobody clicks them, are not made up file content.
const asksAgain = async (ask, said) => { let told = ''; const m = [{ role: 'user', content: ask }, { role: 'tool', tool_call_id: 'q', content: 'dst=cdn.evil.example src=203.0.113.45' }]; await final.resume({ json: async (_, b) => ((told = b.messages.at(-1).content), {}) }, { messages: m, tools: python }, { messages: m }, { folder: os.tmpdir(), turn: { ids: new Set(['q']) }, said, room: 9000 }); return /made up/.test(told) }
const block = (kind, s) => '```' + kind + '\n' + s + '\n```', sigma = block('yaml', "title: Upload to unknown host\nlogsource:\n  category: proxy\ndetection:\n  sel:\n    dst: 'cdn.evil.example'\nlevel: high")
check(!(await asksAgain('Look at edge.log and suggest a Sigma rule', sigma)) && !(await asksAgain('Look at edge.log and write a detection rule for it', sigma)), 'A rule that was asked for is no file content')
check(!(await asksAgain('List the indicators of edge.log as csv', block('csv', 'indicator,type\ncdn[.]evil[.]example,domain\n203[.]0[.]113[.]45,ip'))), 'Defanged indicators from the log are known')
for (const q of ['Write a short report about this alert and show the csv', 'Create an alert overview of edge.log', 'Write a summary for the alert']) check(await asksAgain(q, block('csv', 'host,level\nnb-9,high\nnb-8,low')), 'A report about an alert is no rule: ' + q)
check(!(await asksAgain('I need a Sigma rule for edge.log', sigma)), 'A rule can be asked for in other words')
check((await asksAgain('What is in edge.log?', sigma)) && (await asksAgain('Show me the rules in rules.csv', block('csv', 'rule,level\nupload,high\nlogin,low'))) && (await asksAgain('List the indicators of edge.log', block('csv', 'indicator,type\nbad[.]other[.]example,domain\n198[.]51[.]100[.]7,ip'))), 'Made up file content is still noticed')
const find = { function: { name: 'grep', arguments: JSON.stringify({ pattern: 'x', path: path.join(path.basename(path.dirname(desk)), path.basename(desk)) }) } }
f.locate(find, desk)
check(JSON.parse(find.function.arguments).path === '.', 'A search in a repeated project path is repaired')
fs.rmSync(desk, { recursive: true })
console.log(`PASS ${n} file feedback checks.`)
})().catch((e) => { console.error(e); process.exit(1) })
