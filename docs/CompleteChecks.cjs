'use strict'
// Results that look complete and are not: lost rows, folders and commits that never happened, and script output
// that a model can really read.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-complete-')))
process.env.DSH_HOME = path.join(home, 'home')
process.env.FC_KEEP = path.join(home, 'keep')
const work = path.join(home, 'work')
for (const d of ['in/logs', 'out']) fs.mkdirSync(path.join(work, d), { recursive: true })
fs.mkdirSync(path.join(process.env.DSH_HOME, 'temp'), { recursive: true })
const { plain, view } = require('../app/plain-results.cjs')
const { lost, says } = require('../app/coverage.cjs')
const { defects } = require('../app/defects.cjs')
const { annotate } = require('../app/step-notes.cjs')
const { forModel, stuck } = require('../app/file-feedback.cjs')
const { requestedFolders } = require('../app/harness-intel.cjs')
const { runPython } = require('../app/local-tools.cjs')
const { gitOps } = require('../app/dev-workbench.cjs')
const { docAnalytics } = require('../app/pro-workbench.cjs')
const actions = require('../app/action-check.cjs'), final = require('../app/final-check.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const put = (name, value) => { const f = path.join(work, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, value); return f }
const py = (code, more = {}) => runPython({ code, cwd: work, timeoutMs: 60000, ...more })
const call = (id, name, input) => ({ role: 'assistant', content: '', tool_calls: [{ id, function: { name, arguments: JSON.stringify(input) } }] })
const told = (id, content) => ({ role: 'tool', tool_call_id: id, content: typeof content === 'string' ? content : JSON.stringify(content) })

async function views() {
  put('in/harbour.txt', 'Berth: 12\nOwner: Ada "Red" Lund\nPath: C:\\boats\\ada\n\nBerth: 14\nOwner: Bo Falk\n')
  const got = await py("print(open('in/harbour.txt').read())")
  const said = plain(JSON.stringify(got) + '\n\nA remark of the app with out\\x.csv.')
  assert.match(said, /^It ran to the end \(exit code 0\)\.\nOutput:\nBerth: 12\nOwner: Ada "Red" Lund\nPath: C:\\boats\\ada\n\nBerth: 14\nOwner: Bo Falk/)
  assert.match(said, /A remark of the app with out\\x\.csv\.$/)
  assert.doesNotMatch(said, /\\r|\\n|\\"|\\\\|durationMs/)
  // A long output that had to be shortened on the way is no valid JSON any more.
  const cut = JSON.stringify({ exitCode: 1, stdout: 'a "b"\r\nc\r\n', stderr: 'E: C:\\x\r\n', timedOut: false, durationMs: 4 }).replace('\\nc', '\\n\n[900 characters are left out here to save space. The complete output is in C:\\temp\\new.txt.]\nc')
  assert.equal(plain(cut + '\nremark'), 'It failed (exit code 1).\nOutput:\na "b"\n\n[900 characters are left out here to save space. The complete output is in C:\\temp\\new.txt.]\nc\n\nMessages:\nE: C:\\x\n\nremark')
  assert.equal(plain('{"a":1,"b":"two"}'), '{"a":1,"b":"two"}')
  assert.equal(plain('<path>x.json</path>'), '<path>x.json</path>')
  // A long file whose middle the chat program cut out: the model hears which lines are missing and how to read them.
  const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${from + i}: ${'word '.repeat(50)}`).join('\n'), CUT = '\n\n[... tool result middle pruned ...]\n\n'
  const half = `<path>C:\\x\\a.txt</path>\n<content>\n${rows(1, 16)}${CUT}word word\n${rows(89, 92)}\n(End of file - total 92 lines)`, long = plain(half)
  assert.match(long, /\[Lines 16 to 88 are left out here [^\]]*offset 16 and limit 19, /)
  // The person hears it as well, until a later step looks into the file again.
  const safety = require('../app/tool-safety.cjs'), { notice } = require('../app/final-check.cjs'), turn = safety.turn(), chat = [{ role: 'user', content: 'Summarize a.txt' }, call('r1', 'read', { file_path: 'a.txt' }), { role: 'tool', tool_call_id: 'r1', content: half }]
  const under = () => { safety.track(turn, chat); return notice(chat, work, 'It is about words.', turn) }
  assert.match(under(), /lines 16 to 88 of C:\/x\/a\.txt did not fit into this chat/)
  const next = (id, name, input, content) => { chat.push(call(id, name, input), { role: 'tool', tool_call_id: id, content }); return under() }
  // Neither a list of names nor another file or a failed step shows the missing lines. Reading on makes the gap smaller.
  assert.match(next('g1', 'glob', { pattern: 'a.txt' }, 'a.txt'), /lines 16 to 88/)
  assert.match(next('g2', 'grep', { pattern: 'x', path: 'data.txt' }, 'Found 1 match'), /lines 16 to 88/)
  assert.match(next('g3', 'grep', { pattern: 'x', path: 'a.txt' }, 'Error: no such file'), /lines 16 to 88/)
  assert.match(next('r2', 'read', { file_path: 'a.txt', offset: 16, limit: 19 }, `<path>C:\\x\\a.txt</path>\n<content>\n${rows(16, 34)}\n(Showing lines 16-34 of 92. Use offset=35 to continue.)`), /lines 35 to 88/)
  // Two gaps are two gaps, whatever is read first.
  const part = (from, to, gap) => `<path>C:\\x\\a.txt</path>\n<content>\n${rows(from, gap ? gap[0] : to)}${gap ? `${CUT}word\n${rows(gap[1] + 1, to)}` : ''}\n(Showing lines ${from}-${to} of 300. Use offset=${to + 1} to continue.)`
  assert.match(next('r3', 'read', { file_path: 'a.txt', offset: 101 }, part(101, 200, [120, 180])), /lines 35 to 88, 120 to 180 of/)
  assert.match(next('r4', 'read', { file_path: 'a.txt', offset: 130, limit: 11 }, part(130, 140)), /lines 35 to 88, 120 to 129, 141 to 180 of/)
  assert.doesNotMatch(next('g4', 'pwsh', { command: 'Get-Content A.txt' }, 'line 1'), /did not fit/)
  assert.match(plain(`<path>a.txt</path>\n${rows(501, 505)}${CUT}16: 30 word\n(Showing lines 501-540 of 900. Use offset=541 to continue.)`), /\[Lines 505 to 540 are left out [^\]]*offset 505 and limit 19, /)
  assert.equal(plain(`Output of a program${CUT}the end`), `Output of a program${CUT}the end`)
  assert.match(plain(JSON.stringify({ exitCode: 0, stdout: '', stderr: '' })), /It printed nothing/)
  assert.equal(plain(JSON.stringify({ rowCount: 1, rows: [{ time: '10:00', path: 'C:\\a.exe' }] })), 'rowCount: 1\nrows:\nresult row 1:\ntime: 10:00\npath: C:\\a.exe')
  const failed = await py('import helper\nhelper.go()').then(async () => { put('helper.py', 'def go():\n    raise ValueError("no berth")\n'); return py('import helper\nhelper.go()') })
  const ms = [{ role: 'user', content: 'x' }, call('a', 'run_python', { code: 'x' }), told('a', failed)]
  const shown = view(ms, work)[2].content
  assert.match(shown, /File "your script", line 2/)
  assert.match(shown, /File "helper\.py", line 2/)
  assert.equal(ms[2].content, JSON.stringify(failed), 'the original stays for the checks of the app')
  pass('script results reach the model as text, with single backslashes, line ends and short paths')
}

async function patterns() {
  const wrong = await py("import re\nt = open('in/harbour.txt').read()\nprint(re.findall(r'Berth: (\\d+)\\r\\nOwner: (.+)', t))")
  assert.match(wrong.stderr, /holds no \\r\. Its lines end with \\n alone/)
  assert.match(wrong.stderr, /The pattern 'Berth: \(\\d\+\)\\r\\nOwner: \(\.\+\)' matched nothing/)
  for (const [i, s] of ['Watering takes 5 minutes.', 'Watering takes 9 minutes.', 'Please give it 12 minutes of water.', 'Watering takes 7 minutes.', 'Please give it 20 minutes of water.'].entries()) put(`in/plants/p${i}.txt`, `Plant ${i}\n${s}\n`)
  const loop = (skip) => `import re, glob\nrows = []\nfor f in sorted(glob.glob('in/plants/*.txt')):\n    t = open(f).read()\n    m = re.search(r'takes (\\d+) minutes', t)\n    rows.append((f, int(m.group(1)) if m else ${skip}))\nprint(rows)`
  assert.match((await py(loop(0))).stderr, /Some values stayed empty or 0\..*Please give it/)
  assert.match((await py(loop('None'))).stderr, /Some values stayed empty or 0\..*Please give it/)
  assert.doesNotMatch((await py(loop(0).replace('takes (', '(').replace('minutes', 'minutes(?: of water)?'))).stderr, /Some values/)
  pass('a pattern with a line end that no text has, and a 0 that only means "not found", are named')
  put('locks.py', 'def code(n):\n    return "L" + str(n - 1)\n')
  const why = await py('from locks import code\nassert code(3) == "L3"')
  assert.match(why.stderr, /Really: code\(3\) gives 'L2'\. The test wants: code\(3\) == 'L3'/)
  assert.doesNotMatch((await py('import os\nassert os.path.exists("nope.txt")')).stderr, /Really:/)
  pass('a failed test says what the function really gave')
  // Only looking at a function again must not do its work a second time.
  const twice = await py('n = 0\ndef book():\n    global n\n    n += 1\n    open("journal.txt", "a").write("x\\n")\n    return n\nseen = []\ndef keep(x):\n    seen.append(x)\n    return len(seen)\ntry:\n    assert keep(1) == 5\nexcept AssertionError: print(len(seen))\nassert book() == 5')
  assert.equal(fs.readFileSync(path.join(work, 'journal.txt'), 'utf8').trim(), 'x'); assert.doesNotMatch(twice.stderr, /Really:/)
  assert.doesNotMatch((await py('seen = []\ndef keep(x):\n    seen.append(x)\n    return len(seen)\nassert keep(1) == 5')).stderr, /Really:/)
  assert.match((await py('RATE = {"a": 2}\ndef half(x):\n    return round(x / 2, 1)\ndef fee(k, n):\n    words = [w.strip() for w in k.split(",")]\n    return sum(RATE.get(w, 0) for w in words) * half(n)\nassert fee("a, b", 3) == 5')).stderr, /Really: fee\('a, b', 3\) gives 3\.0/)
  assert.match((await py('import math, re\ndef fact(n):\n    return 1 if n < 2 else n * fact(n - 1)\ndef slug(s):\n    return re.sub(r"\\W+", "-", s.lower())[:math.floor(9.5)]\nassert (fact(5), slug("A b")) == (1, "a")')).stderr, /Really: \(fact\(5\), slug\('A b'\)\) gives \(120, 'a-b'\)/)
  pass('a function that changes something is not called a second time')
  const saved = await py('import openpyxl\nw = openpyxl.Workbook(); s = w.active\nfor r in (["Item", "Price"], ["Hose", "$475.00"], ["Saw", "$1,200.50"]): s.append(r)\nw.save("quote.xlsx")\nprint(sum(float(c.value.strip("$").replace(",", "")) for c in s["B"][1:]), openpyxl.load_workbook("quote.xlsx").active["B2"].value)')
  assert.equal(saved.stdout.trim(), '1675.5 475', saved.stderr)
  pass('saving a workbook leaves the cells in the running script as they are')
  const chart = await py("import matplotlib\nmatplotlib.use('Agg')\nimport matplotlib.pyplot as plt\nplt.plot([1,2])\nplt.savefig('out/lines.png')")
  assert.deepEqual((chart.fileChanges || []).filter((x) => /cache/i.test(x)), [])
  assert.ok((chart.fileChanges || []).some((x) => /lines\.png/.test(x)))
  pass('files that a library keeps for itself are not reported as results')
}

function tables() {
  const boats = Array.from({ length: 40 }, (_, i) => `B-${100 + i},Boat ${String.fromCharCode(65 + (i % 26))}${i},${i % 3 ? 'paid' : 'open'}`)
  put('in/boats.csv', 'number,name,state\n' + boats.join('\n'))
  put('out/fees.csv', 'number,fee\n' + boats.map((b) => b.split(',')[0] + ',20').join('\n'))
  assert.equal(lost(path.join(work, 'out/fees.csv'), work), null)
  put('out/fees.csv', 'number,fee\n' + boats.filter((_, i) => i !== 7 && i !== 22).map((b) => b.split(',')[0] + ',20').join('\n'))
  const gone = lost(path.join(work, 'out/fees.csv'), work)
  assert.deepEqual([gone.has, gone.of, gone.gone], [38, 40, ['B-107', 'B-122']])
  assert.match(says(gone), /38 of the 40 values under "number" in in\/boats\.csv\. Not in it: B-107, B-122/)
  // The ones that are still open: a third of the list, left out on purpose by a script.
  put('out/open.csv', 'number\n' + boats.filter((b) => b.endsWith('paid')).map((b) => b.split(',')[0]).join('\n'))
  assert.equal(lost(path.join(work, 'out/open.csv'), work), null)
  assert.equal(lost(path.join(work, 'out/open.csv'), work, { least: 0.6 }).has, 26)
  // One file for each thing is a list, too.
  for (let i = 1; i <= 9; i++) put(`in/logs/W0${i}.txt`, 'x')
  put('out/wells.json', JSON.stringify(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 9].map((i) => ['W0' + i, i]))))
  assert.match(says(lost(path.join(work, 'out/wells.json'), work)), /8 of the 9 things that have a file in in\/logs\. Not in it: W08/)
  assert.match(says(lost(path.join(work, 'out/x.docx'), work, { text: [1, 2, 3, 5, 6, 7, 8, 9].map((i) => `Well W0${i} is dry.`).join(' ') })), /Not in it: W04/)
  assert.equal(lost(path.join(work, 'out/x.docx'), work, { text: 'Only W01 and W02 matter.' }), null)
  put('out/size.csv', 'size,count\n' + [1, 2, 3, 4, 5, 6].map((x) => `${x},${x}`).join('\n'))
  assert.equal(lost(path.join(work, 'out/size.csv'), work), null)
  pass('rows that were lost on the way are named, and a wanted choice or plain numbers are left alone')

  const list = 'number,name\n' + boats.slice(0, 30).map((b) => b.split(',').slice(0, 2).join(',')).join('\n')
  put('out/list.csv', list)
  const start = [{ role: 'user', content: 'Write out/list.csv with the number and name of every boat in in/boats.csv.' }, call('a', 'run_python', { code: "print(open('in/boats.csv').read())" }), told('a', { exitCode: 0, stdout: boats.join('\r\n'), stderr: '', timedOut: false, durationMs: 5 })]
  const turn = { at: Date.now() - 60000 }, end = (more) => annotate([...start, ...more], turn, work).at(-1).content
  const typed = end([call('w', 'write', { file_path: 'out/list.csv', content: list }), told('w', '<path>out\\list.csv</path>\nCreated file')])
  assert.match(typed, /Typed by hand: you copied 30 rows into list\.csv/)
  assert.match(typed, /Not all of it\? list\.csv holds 30 of the 40/)
  put('out/words.csv', 'word,use\n' + Array.from({ length: 30 }, (_, i) => `idea ${i},x`).join('\n'))
  assert.doesNotMatch(end([call('v', 'write', { file_path: 'out/words.csv', content: fs.readFileSync(path.join(work, 'out/words.csv'), 'utf8') }), told('v', 'Created file')]), /Typed by hand|Not all of it/)
  pass('a long table copied by hand is sent back to a script')

  const marks = 'plant,name\n1,# Rose\n2,Fern\n3,# Ivy\n4,Moss\n5,# Lily'
  assert.match(defects(put('out/marks.csv', marks)).join(), /heading mark "# " before 3 of 5 values of name/)
  assert.deepEqual(defects(put('out/marks.csv', marks.replaceAll('# ', '#'))), [])
  const ask = 'Write out/dues.json with one entry for each boat class with "boats" and "dues".'
  assert.match(defects(put('out/dues.json', '{"boats":{"sail":3,"motor":4},"dues":{"sail":30,"motor":80}}'), { asked: ask }).join(), /one entry for each boat class: turn it around, with sail, motor at the top/)
  assert.deepEqual(defects(put('out/dues.json', '{"sail":{"boats":3,"dues":30},"motor":{"boats":4,"dues":80}}'), { asked: ask }), [])
  pass('heading marks in a part of the values and a table that is the wrong way round')
}

function retries() {
  const fail = { exitCode: 1, stdout: '', stderr: 'AssertionError\r\n', timedOut: false, durationMs: 5 }, test = { code: 'import test_locks' }
  const ms = [{ role: 'user', content: 'Repair locks.py' }, call('a', 'run_python', test), told('a', fail)]
  const last = (more) => forModel([...ms, ...more, call('z', 'run_python', test), told('z', fail)], work, { at: 1 }).at(-1).content
  assert.match(last([]), /No file was changed in between/)
  assert.doesNotMatch(last([call('b', 'edit', { file_path: 'locks.py', old_string: 'a', new_string: 'b' }), told('b', 'The file locks.py has been updated')]), /letter for letter|same error/)
  assert.doesNotMatch(last([call('b', 'run_python', { code: 'fix()' }), told('b', { exitCode: 0, stdout: '', stderr: '', fileChanges: ['changed locks.py'], timedOut: false, durationMs: 5 })]), /letter for letter|same error/)
  const same = { exitCode: 0, stdout: '3', stderr: '', fileChanges: ['changed out/x.txt'], timedOut: false, durationMs: 5 }
  assert.match(forModel([...ms, call('b', 'run_python', { code: 'k' }), told('b', same), call('c', 'run_python', { code: 'k' }), told('c', same)], work, { at: 1 }).at(-1).content, /same step as before/)
  pass('a test that runs again after a change is a new test')
}

async function folders() {
  assert.deepEqual(requestedFolders('Copy the best photos to out/photos and write out/list.csv. Do not put anything into out/old.'), ['out/photos'])
  assert.deepEqual(requestedFolders('Repair the script in "out/tool", keep the tests, and save out/a.json. The speed is 5 km/h and/or more.'), ['out/tool'])
  assert.deepEqual(requestedFolders('Create a folder called archive. Make a folder for each month.'), ['archive'])
  assert.deepEqual(requestedFolders('Read everything in src/lib and explain it.'), [])
  const ask = 'Copy the best photos to out/photos and write out/fees.csv.', turn = { at: Date.now() - 60000 }
  const ms = [{ role: 'user', content: ask }, call('a', 'run_python', { code: 'x' }), told('a', { exitCode: 0, stdout: 'ok', stderr: '', timedOut: false, durationMs: 5 })]
  assert.match(final.notice(ms, work, 'All photos are copied to out/photos.', turn), /still open:\*\* .*out\/photos does not exist/)
  assert.doesNotMatch(final.notice(ms, work, 'The folder out/photos was not made.', turn), /photos does not exist/)
  fs.mkdirSync(path.join(work, 'out/photos'))
  assert.doesNotMatch(final.notice(ms, work, 'All photos are copied to out/photos.', turn), /photos does not exist/)
  pass('a folder that was asked for and never made is noticed')

  const repo = path.join(home, 'repo')
  fs.mkdirSync(path.join(repo, 'made/tool'), { recursive: true }); fs.writeFileSync(path.join(repo, 'made/tool/a.txt'), 'a')
  assert.match((await gitOps({ action: 'commit', message: 'first' }, repo)).error, /no Git repository in this project yet/)
  await gitOps({ action: 'init', folder: 'made/tool' }, repo)
  const done = await gitOps({ action: 'commit', message: 'first' }, repo)
  assert.equal(done.repositoryFolder, 'made/tool')
  assert.equal(done.exitCode, 0, done.stderr)
  assert.match((await gitOps({ action: 'log' }, repo)).stdout || JSON.stringify(await gitOps({ action: 'log' }, repo)), /first/)
  fs.mkdirSync(path.join(repo, 'made/two')); await gitOps({ action: 'init', folder: 'made/two' }, repo)
  assert.match((await gitOps({ action: 'commit', message: 'x' }, repo)).error, /Which repository\? This project holds 2: made\/tool, made\/two/)
  const bad = [call('a', 'git_ops', { action: 'commit', message: 'x' }), told('a', { action: 'commit', exitCode: 128, stdout: '', stderr: 'fatal: not a git repository\n' })]
  const read = (ms) => actions.git(ms.flatMap((m) => m.tool_calls || []), new Map(ms.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, m.content])))
  assert.match(actions.uncommitted('The tool is repaired and committed to Git.', read(bad)), /did not happen:\*\* every try of Git commit failed \(fatal: not a git repository/)
  assert.equal(actions.uncommitted('The tool is repaired, but the commit did not work.', read(bad)), '')
  assert.equal(actions.uncommitted('It is committed.', read([...bad, call('b', 'git_ops', { action: 'commit' }), told('b', { action: 'commit', exitCode: 0, stdout: '1 file', stderr: '' })])), '')
  pass('Git finds the repository of the project and a failed commit is never called done')
}

async function pages() {
  put('in/cards.md', ['Ada', 'Bo', 'Cy', 'Di', 'Ed'].map((x) => `# ${x}\n\nLocker ${x.length}\n`).join('\n'))
  const make = (more) => docAnalytics({ action: 'convert_doc', file: 'in/cards.md', outputPath: 'out/cards.pdf', ...more }, work)
  const one = await make({})
  assert.match(one.note, /5 headings of level 1 share \d pages\. .*newPageAt: 1/)
  const five = await make({ newPageAt: 1 })
  assert.equal(five.pages, 5)
  assert.equal(five.note, undefined)
  // "A clean 1-page review PDF": a text that is a little too long is printed smaller, a text that is far too long is told how much.
  const { single } = require('../app/wish.cjs'), ask = 'check these specs and put together a clean 1-page review PDF for the project lead'
  const review = (n) => '# Review\n\n' + Array.from({ length: n }, (_, i) => `## Part ${i + 1}\n\n${'The ramp of this hall rises faster than the code allows, so it has to be built longer before the opening. '.repeat(3)}\n\n| Hall | Slope |\n|---|---|\n| North | 1:12 |\n| South | 1:10 |\n\n- Check the rail\n- Check the landing\n`).join('\n') + '\nLast line of the review.\n'
  put('in/review.md', review(4)); put('in/far.md', review(9))
  const print = (name, wish, to = name) => docAnalytics({ action: 'convert_doc', file: `in/${name}.md`, outputPath: `out/${to}.pdf` }, work, undefined, { ask: wish })
  const [usual, fits, far] = await Promise.all([print('review', 'make a PDF of it', 'usual'), print('review', ask), print('far', ask)])
  assert.equal(usual.pages, 2); assert.doesNotMatch(usual.note || '', /Printed at/)
  assert.equal(fits.pages, 1, JSON.stringify(fits)); assert.match(fits.note, /^Printed at \d\d% of the usual size/)
  const all = await py("from pypdf import PdfReader\nt = ' '.join(p.extract_text() for p in PdfReader('out/review.pdf').pages)\nprint(t.count('Part '), 'Last line of the review.' in ' '.join(t.split()))")
  assert.match(all.stdout, /^4 True/, 'nothing is left out for it')
  // The text goes from edge to edge and not only over two thirds of the page.
  const wide = await py("import pypdfium2\np = pypdfium2.PdfDocument('out/usual.pdf')[0]\nt = p.get_textpage()\nprint(max(t.get_charbox(i)[2] for i in range(t.count_chars())) / p.get_width() > 0.85)")
  assert.match(wide.stdout, /^True/, wide.stdout + wide.stderr)
  assert.ok(far.pages > 2); assert.match(far.note, /wants one page.*Shorten it to about \d\d% of its length/); assert.doesNotMatch(far.note, /newPageAt/)
  // The same wish for a Word file: the office engine of the app counts its pages.
  const word = (name, wish, to) => docAnalytics({ action: 'convert_doc', file: `in/${name}.md`, outputPath: `out/${to}.docx` }, work, undefined, { ask: wish })
  const [asIs, tight, over] = await Promise.all([word('review', 'make a Word file of it', 'usual'), word('review', 'turn this into a 1-page Word report', 'tight'), word('far', 'turn this into a 1-page Word report', 'over')])
  assert.equal(asIs.note, undefined); assert.match(tight.note || '', /^Set in [\d.]+ pt with narrower edges/, JSON.stringify(tight)); assert.match(over.note || '', /wants one page, but this text needs \d pages.*Shorten it/, JSON.stringify(over))
  const said = await py("import docx\na, b, c = (docx.Document(f'out/{n}.docx') for n in ('usual', 'tight', 'over'))\nt = lambda d: [p.text for p in d.paragraphs]\nprint(t(a) == t(b), b.sections[0].left_margin.cm < 2.1, c.sections[0].left_margin is None or c.sections[0].left_margin.cm > 2.4)")
  assert.match(said.stdout, /^True True True/, 'the words stay, and a file that does not fit keeps its look: ' + said.stdout + said.stderr)
  // A PDF that a script made is looked at as well.
  const { defects } = require('../app/defects.cjs'), more = (f, asked) => defects(path.join(work, f), { asked, part: asked }).join('; ')
  assert.match(more('out/usual.pdf', ask), /has 2 pages, but the request wants one page/)
  for (const [f, a] of [['out/usual.pdf', 'make a PDF of it'], ['out/review.pdf', ask], ['out/cards.pdf', ask], ['out/usual.pdf', 'one page for each guest as a PDF']]) assert.doesNotMatch(more(f, a), /wants one page\./, f + ' ' + a)
  for (const a of [ask, 'make a one page pdf flyer', 'keep it to one page', 'a one-pager about our plan', 'mach ein PDF auf einer Seite', '4. Create a 1-page executive PDF named out.pdf.\n5. Create a memo.']) assert.ok(single(a, 'C:/x/out.pdf'), a)
  for (const a of ['make a page per speaker as pdf', 'one page for each guest', 'put every badge on one page', 'make a PDF report with a one-page summary at the start', 'add one page about costs', 'split it into one page files', 'convert notes.md to pdf', '4. Create a 1-page executive PDF named brief.pdf.\n5. Create the long report out.pdf with all rows.']) assert.ok(!single(a, 'C:/x/out.pdf'), a)
  // One page is wanted for the file itself. A part of it, a page that is there already, or a limit that is none, is something else.
  for (const a of ['my cv as pdf, no longer than one page', 'fit everything on a single page', 'make it one page', 'a resume that fits on one page', 'one page max', 'it should not be more than one page', 'summarize the 12-page contract into a one-page PDF', 'ein einseitiges PDF über das Projekt', 'höchstens eine Seite', 'alles auf einer Seite bitte']) assert.ok(single(a, 'C:/x/out.pdf'), a)
  for (const a of ['convert it to pdf. It can be more than one page', 'it does not have to fit on one page', 'make a proper report, not a one-pager', 'turn this one-page memo into a full PDF report', 'the old one-page version was too dense, make a PDF report', 'document my single page app as PDF', 'make a pdf of the notes and keep the table on one page', 'the cover should fit on one page', 'make a pdf handout, 2 slides on one page', 'print the plan on one page and the budget on another', 'a pdf guide, the introduction in one page, then the chapters', 'Die Tabelle soll auf einer Seite stehen', 'PDF mit Text auf einer Seite und Bildern auf der anderen', 'mach ein PDF für einseitigen Druck']) assert.ok(!single(a, 'C:/x/out.pdf'), a)
  // A text file is told about its page as well.
  put('in/plain.txt', Array.from({ length: 75 }, (_, i) => 'line ' + i).join('\n'))
  const lines = await docAnalytics({ action: 'convert_doc', file: 'in/plain.txt', outputPath: 'out/plain.pdf' }, work, undefined, { ask })
  assert.match(lines.note, /wants one page|Printed at/); assert.match(lines.note, /plain text without headings/)
  // Python on Windows ends its lines with two signs, and a page break counts there, too.
  put('in/dos.md', '# One\r\n\r\ntext\r\n\r\n\\newpage\r\n\r\n# Two\r\n\r\ntext\r\n')
  assert.equal((await docAnalytics({ action: 'convert_doc', file: 'in/dos.md', outputPath: 'out/dos.pdf' }, work, undefined, { ask })).pages, 2)
  put('in/two.md', '# One\n\ntext\n\n\\newpage\n\n# Two\n\ntext\n')
  assert.equal((await docAnalytics({ action: 'convert_doc', file: 'in/two.md', outputPath: 'out/two.pdf' }, work)).pages, 2)
  await docAnalytics({ action: 'convert_doc', file: 'in/two.md', outputPath: 'out/two.docx' }, work)
  const inside = await py("import docx\nd = docx.Document('out/two.docx')\nprint('w:br w:type=\"page\"' in d.element.xml, 'FCPAGE' in d.element.xml)")
  assert.match(inside.stdout, /True False/)
  assert.deepEqual(fs.readdirSync(path.join(work, 'in')).filter((f) => f.startsWith('~')), [])
  pass('each heading or marked place can start a new page in PDF and Word')
}

async function looks() {
  const boats = 'number,fee\nB-1,\nB-2,\nB-3,4\nB-4,5\nB-5,6', ask = 'Do all of this.\n' + ['fees', 'open', 'wells', 'size', 'list'].map((x) => `- Write out/${x}.${x === 'wells' ? 'json' : 'csv'} with the number and fee.`).join('\n')
  put('out/fees.csv', boats)
  const body = { tools: [{}], messages: [{ role: 'system', content: 's' }, { role: 'user', content: ask }, call('a', 'write', { file_path: 'out/fees.csv', content: boats }), told('a', 'Created file'), call('b', 'grep', { pattern: 'x' }), told('b', 'nothing')] }
  const go = (fix) => { const engine = { json: async () => ({ usage: {}, choices: [{ message: { tool_calls: [{ id: 'f', function: { name: fix.name, arguments: JSON.stringify(fix.input) } }] } }] }) }; return final.early(engine, body, body, { folder: work, turn: { at: Date.now() - 60000 }, capacity: 32000 }) }
  assert.equal(await go({ name: 'read', input: { file_path: 'out/fees.csv' } }), null)
  assert.equal(await go({ name: 'run_python', input: { code: "print(open('out/fees.csv').read())" } }), null)
  assert.equal(await go({ name: 'edit', input: { file_path: 'out/card.pdf', old_string: 'a', new_string: 'b' } }), null)
  assert.equal((await go({ name: 'run_python', input: { code: "open('out/fees.csv', 'w').write('x')" } })).call.id, 'f')
  pass('while a job runs, only a real correction counts, not another look')
}

function loops() {
  const run = (id, code, out) => [call(id, 'run_python', { code }), told(id, { exitCode: 0, stdout: out, stderr: '' })]
  const next = (code) => call('z', 'run_python', { code }).tool_calls[0]
  const three = [{ role: 'user', content: 'Count the plants.' }, ...run('a', 'print(count())', '7'), ...run('b', 'print(count())', '7'), ...run('c', 'print(count())', '7')]
  assert.equal(stuck(three, next('print(count())')), true)
  assert.equal(stuck(three, next('print(count() + 1)')), false)
  assert.equal(stuck(three.slice(0, 5), next('print(count())')), true)
  assert.equal(stuck(three.slice(0, 3), next('print(count())')), false)
  assert.equal(stuck([...three, call('d', 'edit', { file_path: 'x.py', old_string: 'a', new_string: 'b' }), told('d', 'The file x.py has been updated successfully.')], next('print(count())')), false)
  const wait = [{ role: 'user', content: 'Tell me when it is ready.' }, ...['a', 'b', 'c'].flatMap((i) => run(i, 'time.sleep(5); print(ready())', 'no'))]
  assert.equal(stuck(wait, next('time.sleep(5); print(ready())')), false)
  const bad = (id) => [call(id, 'run_python', { code: 'go()' }), told(id, { exitCode: 1, stdout: '', stderr: 'NameError: go' })]
  assert.equal(stuck([three[0], ...bad('a'), ...bad('b')], next('go()')), true)
  const edit = (id, a, b) => [call(id, 'edit', { file_path: 'x.py', old_string: a, new_string: b }), told(id, 'The file x.py has been updated successfully.')]
  const back = forModel([three[0], ...edit('a', '1', '2'), ...edit('b', '2', '1'), ...edit('c', '1', '2')], work, {})
  assert.deepEqual(back.map((m) => /taken back since/.test(m.content)), [false, false, false, false, false, false, true])
  pass('a step that can bring nothing new is refused, and going back and forth is named')
}
function twice() {
  const rows = Array.from({ length: 20 }, (_, i) => `L${100 + (i % 17)}${i > 16 ? ' ' : ''},${i}`)
  const f = put('out/lockers.csv', ['Locker no,fee', ...rows].join('\n'))
  assert.match(defects(f, { about: 'one row per locker' }).join(), /has 3 values of "Locker no" in more than one row \(l100, l101, l102\)/)
  assert.doesNotMatch(defects(f, { about: 'all payments for the lockers' }).join(), /more than one row/)
  put('out/lockers.csv', ['Locker no,fee', ...rows.slice(0, 17)].join('\n'))
  assert.doesNotMatch(defects(f, { about: 'one row per locker' }).join(), /more than one row/)
  pass('the same thing twice is named where each may stand there once')
}
function wrongKeys() {
  const { miskeyed } = require('../app/coverage.cjs')
  put('keys/boats.csv', 'number,boat,owner\nB-1,Swift,Ada\nB-2,Heron,Bo\nB-3,Gull,Cy\nB-4,Tern,Di\nB-5,Wren,Ed\n')
  const f = put('keys/fees.json', JSON.stringify({ Swift: 4, Heron: 5, Gull: 6, Tern: 7, Wren: 1 })), at = path.join(work, 'keys')
  assert.match(miskeyed(f, at, 'fees.json with the fee for each boat number'), /uses the "boat" .*\(Swift\).* wants the "number": take it from boats\.csv, there it is B-1/)
  assert.equal(miskeyed(f, at, 'fees.json with the fee for each boat'), '')
  put('keys/fees.json', JSON.stringify({ 'B-1': 4, 'B-2': 5, 'B-3': 6, 'B-4': 7 }))
  assert.equal(miskeyed(f, at, 'fees.json with the fee for each boat number'), '')
  const rows = Array.from({ length: 12 }, (_, i) => `p${i % 10}@x.org,${i}`).join('\n')
  const made = put('out/members.csv', 'email,fee\n' + rows)
  const said = annotate([{ role: 'user', content: 'Write out/members.csv with email and fee, one row per member.' }, call('a', 'write', { file_path: made, content: 'email,fee\n' + rows }), told('a', 'Created file')], { at: Date.now() - 60000 }, work).at(-1).content
  assert.match(said, /2 values of "email" in more than one row/)
  pass('entries under the wrong name and doubled rows are named right after the step')
}
async function memory() {
  const { Keep } = require('../app/chat-keep.cjs')
  const engine = { state: { ctx: 65536, tokenBytes: 20000, cacheRam: 4096 }, savedState: 50 }, keep = new Keep(engine)
  const chat = { stream: true, stream_options: {}, tool_choice: 'required', tools: [{}], messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'Plan the harbour.' }] }
  const ask = (i, n = 30000) => ({ messages: [{ role: 'system', content: 'Check ' + i }, { role: 'user', content: 'x'.repeat(n) }], max_tokens: 500 })
  assert.equal(keep.before(ask(0)), null)
  keep.hold(chat, 60000, 's')
  const used = []
  for (let i = 0; i < 12; i++) used.push(keep.before(ask(i)))
  assert.ok(used.filter(Boolean).length >= 2 && !used[0] && !used[1])
  assert.equal(keep.lost('s'), false)
  const back = used.find(Boolean)
  assert.deepEqual([back.max_tokens, back.stream, back.tool_choice, back.stream_options, back.messages, back.tools], [1, false, undefined, undefined, chat.messages, chat.tools])
  // A question that goes on in the same chat keeps it in use by itself.
  assert.equal(keep.before({ messages: [...chat.messages, { role: 'user', content: 'more' }] }), null)
  // On a small PC the long chat has no room beside anything else.
  engine.state.cacheRam = 512
  keep.hold(chat, 60000, 's')
  assert.equal(keep.fits(), false)
  assert.equal(keep.before(ask(1)), null)
  assert.equal(keep.lost('s'), true)
  assert.equal(keep.lost('other'), false)
  // A short chat is read again in no time.
  keep.hold(chat, 3000, 's')
  assert.equal(keep.fits(), true)
  assert.equal(keep.before(ask(1)), null)
  pass('small questions of the app never push the long chat out of memory')
  // Many small steps leave many saved states. Then the engine drops a chat that would fit by its length, and says so.
  engine.state.cacheRam = 4096
  keep.hold(chat, 16000, 's')
  assert.deepEqual([keep.lost('s'), keep.dropped], [false, false])
  keep.drop()
  assert.deepEqual([keep.lost('s'), keep.dropped], [true, true])
  keep.hold(chat, 16000, 's')
  assert.deepEqual([keep.lost('s'), keep.dropped], [false, false], 'the next step has read it again')
  keep.hold({ ...chat, tools: undefined }, 16000, 's')
  keep.drop()
  assert.deepEqual([keep.lost('s'), keep.dropped], [true, false], 'a chat without tools leaves nothing to read again')
  pass('a chat that the engine dropped is known as lost')
}

async function main() {
  await views()
  await patterns()
  tables()
  retries()
  await folders()
  await pages()
  await looks()
  loops()
  twice()
  wrongKeys()
  await memory()
  console.log(n + ' checks passed')
}
main().then(() => fs.rmSync(home, { recursive: true, force: true }), (e) => { console.error(e); process.exitCode = 1 })
