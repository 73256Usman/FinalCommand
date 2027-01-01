'use strict'
// What people ask on their first day: files of a kind without a name, one PDF, a delete in Ask mode, totals, folders with spaces.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { spawnSync } = require('node:child_process')
const root = path.join(__dirname, '..'), read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8')
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-first-'))
process.on('exit', () => { try { require('../app/memory-db.cjs').openDb(':memory:') } catch {} fs.rmSync(base, { recursive: true, force: true }) })
let done = 0
const check = (ok, what) => { assert.ok(ok, what); done++ }
// The kind of file that a request wants.
const kinds = require('../app/wanted-kind.cjs')
const ASK = {
  '.xlsx': ['make me a budget spreadsheet for january to march with rent 900', 'can you put my expenses in excel', 'create an excel file with all the invoices', 'i need a simple workbook for tracking hours', 'turn the csv into a spreadsheet', 'Please prepare a new customer price list workbook', 'export this to excel please'],
  '.docx': ['write a short letter to my landlord. save it as a word file', 'make a word document about our holiday rules', 'turn these notes into a Word document', 'create a docx with the minutes'],
  '.pdf': ['make a pdf of my cv', 'convert the report to pdf', 'save the letter as a pdf file', 'create a one page pdf flyer for the bake sale'],
  '.pptx': ['make a presentation about bees for school', 'create a 10 slide powerpoint on our sales', 'turn the report into slides', 'i need a slide deck for monday'],
  '.csv': ['give me a csv with all countries and capitals'],
  '.html': ['make me a simple to do list web page i can use and open it', 'build a landing page for my bakery', 'create a small website for my dog walking business'],
  '': ['how do i make a pivot table in excel', 'what is a pdf', 'summarize the presentation', 'make a summary of the spreadsheet', 'write an excel formula that adds two cells', 'write a python script that makes a spreadsheet', 'open the pdf and tell me the total', 'explain how to create a word document', 'make a list of the pdf files in this folder', 'in other words, make it shorter', 'give me a word for happy', 'make the web page faster', 'create a chart from the excel file', 'do not make a spreadsheet, just tell me', 'i want to know what is in the pdf', 'write me a word of encouragement', 'create a word search for kids', 'add a row to my spreadsheet', 'change the title in the presentation'],
}
for (const [ext, list] of Object.entries(ASK)) for (const a of list) check(kinds.wanted(a).map((k) => k.ext[0]).join() === ext, `${a} wants ${ext || 'no file'}`)
const since = Date.now(), sheet = 'make a budget spreadsheet'
check(kinds.missing(sheet, base, since).length === 1, 'A table in the chat is no spreadsheet')
fs.writeFileSync(path.join(base, 'old.xlsx'), 'x'); fs.utimesSync(path.join(base, 'old.xlsx'), 1e9, 1e9)
fs.mkdirSync(path.join(base, 'sub')); fs.writeFileSync(path.join(base, 'sub', 'budget.xlsx'), 'x')
check(!kinds.missing(sheet, base, since).length, 'A new file in a subfolder counts')
// In Ask mode a command that was shown and allowed runs as shown. Nothing else does.
process.env.FINALCOMMAND_KEY = 'x'
const access = require('../app/file-access.cjs')
const exec = (command) => ({ name: 'pwsh', arguments: { command }, agent: { session: { id: 's', header: { cwd: base } } } })
const ctx = { get: () => undefined }, standing = { mode: 'read-only' }
const gone = exec('Remove-Item "Rental contract.docx"'), asked = access.gate(ctx, gone, { kind: 'allow' })
check(asked.kind === 'ask' && access.filePolicy(gone, standing) === undefined, 'A delete is asked for, and before the answer nothing is allowed')
access.allow(gone)
check(access.filePolicy(gone, standing)?.mode === 'danger-full-access', 'After a yes the shown command can do its work')
const long = exec('Remove-Item a; ' + '#'.repeat(5000)); access.gate(ctx, long, { kind: 'allow' }); access.allow(long)
check(access.filePolicy(long, standing) === undefined, 'A command that was too long to be shown whole stays held back')
const look = exec('Get-ChildItem'); access.gate(ctx, look, { kind: 'allow' }); access.allow(look)
check(access.filePolicy(look, standing) === undefined, 'A command that only looks gets no wider rights')
// Totals that were asked for.
const defects = require('../app/defects.cjs').defects, py = path.join(root, 'runtime', 'python', 'python.exe')
const book = (name, rows) => { const f = path.join(base, name), r = spawnSync(py, ['-I', '-c', 'import sys,json,openpyxl\nw=openpyxl.Workbook()\nfor r in json.loads(sys.argv[2]): w.active.append(r)\nw.save(sys.argv[1])', f, JSON.stringify(rows)], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return f }
const rows = [['What', 'Jan', 'Feb'], ['Rent', 900, 900], ['Food', 350, 350]], about = 'make a budget spreadsheet with rent, food and totals'
check(/no totals/.test(defects(book('a.xlsx', rows), { about }).join()), 'Missing totals are noticed')
check(!defects(book('b.xlsx', [...rows, ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)']]), { about }).length, 'Formulas are totals')
check(!defects(book('c.xlsx', [...rows, ['Total', 1250, 1250]]), { about }).length && !defects(path.join(base, 'a.xlsx'), { about: 'make a budget spreadsheet' }).length, 'A total row is fine, and nobody needs one without asking')
// The app does the sums itself. Every line: a table, and what is wrong with it.
const T = [
  ['Club', [['Item', 'Cost'], ['Balls', 120], ['Nets', 80], ['Total', 200]], ''],
  ['Club', [['Item', 'Cost'], ['Balls', 150], ['Nets', 80], ['Total', 200]], 'B4'],
  ['Trip', [['Day', 'Km', 'Fuel'], ['Mon', 210, 31.5], ['Tue', 95, 14.25], ['Total km and fuel', 305, 44.75]], 'C4'],
  ['Shop', [['Fruit', 'Kg', 'Unit price'], ['Apple', 4, 2.5], ['Pear', 3, 3.1], ['Total', 7, 5]], ''],
  ['Shop', [['Fruit', 'Kg'], ['Apple', 4], ['Pear', 3], ['Subtotal', 7], ['Rice', 2], ['Oats', 1], ['Total', 10]], ''],
  ['Team', [['Name', 'Hours'], ['Ana', 38], ['Bo', 41], ['Total', '=SUM(B2:B3)']], ''],
  ['Team', [['Name', 'Hours'], ['Ana', 38, null, 79], ['Bo', 41], ['Total', 79]], 'D2'],
  ['Notes', [['Name', 'Hours'], ['Ana', 38, null, 'late'], ['Bo', 41]], ''],
  ['Rounded', [['Part', 'Tons'], ['A', 1.33], ['B', 1.33], ['C', 1.33], ['Total', 4]], ''],
]
T.forEach(([name, table, wrong], i) => {
  const said = defects(book(name + i + '.xlsx', table), { about: 'please update the file' }).join('\n')
  check(wrong ? said.includes(wrong) : !/total|beside/.test(said), `${name} ${i}: ${said || 'nothing found'}`)
})
// 363: a number beside the table that the request places there itself, or that stood there before, is in the right place.
const people = [['No', 'Name'], [4, 'Gary Stoddard'], [4, 'Ann, Gary Stoddard', null, null, null, 2], [5, 'Gary Stoddard']], counted = book('people.xlsx', people)
const stray = (asked, more) => defects(counted, { asked, ...more }).some((s) => /has 2 in F3, beside the table/.test(s))
const count = `How can I modify my Excel formula in cell F3 so it counts all occurrences of the name 'Gary Stoddard' in column B, as long as column A contains the number '4'? COUNTIFS(B:B,"Gary Stoddard",A:A,"4")\n\nThe workbook is attached. Put the result in F3 and save the finished workbook as an .xlsx file. Write the results as values.`
for (const q of [count, 'put it in f3', 'put it in $F$3', 'make F2:F10 blue', 'then make E2 to S28 light green', 'the count goes into column F', 'use columns D and F', 'fill columns D to H', 'next to each other in that row, starting in F', 'das Ergebnis in Spalte F']) check(!stray(q), '363: placed there by: ' + q.slice(-60))
for (const q of ['', 'count how often the name is there', 'put it in F4', 'put it in B2:E3', 'fix column B', 'fill columns A, B and D', 'write the table starting in A1', 'the part CF3x', 'see section 3']) check(stray(q), '363: not placed there by: ' + q)
fs.copyFileSync(counted, path.join(base, 'before.bak'))
check(!stray('sort the names', { twin: path.join(base, 'before.bak') }), '363: a number that stood there before is none of this job')
fs.copyFileSync(book('bare.xlsx', people.map((r) => r.slice(0, 2))), path.join(base, 'bare.bak'))
check(stray('sort the names', { twin: path.join(base, 'bare.bak') }), '363: one that came with this job is')
fs.writeFileSync(path.join(base, 't.csv'), 'item,cost\nball,5\nnet,7\ntotal,13\n')
check(/B4.*add up to 12/.test(defects(path.join(base, 't.csv'), {}).join()), 'Also in a text table')
// "From" a time or a place means all that follows.
const onward = require('../app/truth.cjs').onward
for (const a of ['the gym fee goes up to 35 from april, update it', 'from 2027 the rate is 4 percent, change that in the table', 'set the price to 12 starting in june', 'from page 5 on, make the headings blue', 'as of next month my salary is 3100, adjust the plan', 'change the shift to nights from monday']) check(/everything after it/.test(onward(a)), a)
for (const a of ['change the numbers from january to march', 'what did we spend from april?', 'update only the row from june', 'change the letter from my bank', 'set it to 5 from may until july', 'remove the photos from 2019 - 2021']) check(!onward(a), a)
// Text tools are not tried on packed files, and nobody is asked for it.
for (const [name, file] of [['edit', 'plan.xlsx'], ['write', 'C:\\x\\Letter.DOCX'], ['edit', 'deck.pptx']]) { const r = access.gate(ctx, { name, arguments: { file_path: file, content: 'some text', old_string: 'a', new_string: 'b' }, agent: exec('').agent }, { kind: 'allow' }); check(r.kind === 'deny' && /python/.test(r.reason), name + ' ' + file) }
// One step, one question.
const q = (question, ...labels) => [{ question, options: labels.map((label) => ({ label, description: '' })) }]
for (const x of [q('Delete plan.docx?', 'Yes, delete it', 'Cancel'), q('Should I overwrite the old list?', 'Overwrite', 'Keep the old one'), q('Send this mail to Ana now?', 'Yes', 'No')]) check(access.confirms(x) && access.gate(ctx, { name: 'ask_user_question', arguments: { questions: x }, agent: exec('').agent }, { kind: 'allow' }).kind === 'deny', x[0].question)
for (const x of [q('Which file do you mean?', 'plan.docx', 'plan-old.docx'), q('Do you like tea?', 'Yes', 'No'), q('How should it be saved?', 'Save as PDF', 'Save as Word'), q('Delete which copy?', 'Delete the first', 'Delete the second', 'Cancel'), []]) check(!access.confirms(x), JSON.stringify(x).slice(0, 80))
check(!require('../app/work-connectors.cjs').stopped || !require('../app/work-connectors.cjs').stopped({ messages: [{ role: 'tool', tool_call_id: 'a', content: 'Error: ' + access.OWN_QUESTION + ' before' }] }, {}, [{ id: 'a', function: { name: 'ask_user_question' } }]), 'The step goes on after it')
check(!require('../app/work-connectors.cjs').stopped({ messages: [{ role: 'tool', tool_call_id: 'a', content: 'Error: ' + access.NEEDLESS + '. There is only one choice, "Yes", so it is taken. Go on now without asking again.' }] }, {}, [{ id: 'a', function: { name: 'ask_user_question' } }]), 'A question with one choice does not end the job')
// A script changed the wrong cell of a file that the request does not name.
const final = require('../app/final-check.cjs'), fact = 'changed budget.xlsx (sheet "Budget", 4 rows: What | Jan | Feb / Rent | 950 | 900)'
const job = (ask) => [{ role: 'user', content: ask }, { role: 'assistant', tool_calls: [{ id: '1', function: { name: 'run_python', arguments: '{"code":"x"}' } }] }, { role: 'tool', tool_call_id: '1', content: JSON.stringify({ exitCode: 0, stdout: '', fileChanges: [fact] }) }]
book('stock.xlsx', [['Good', 'Crates', null], ['Tea', 12, null, 40], ['Rice', 20], ['Total', 32]])
const wrongCell = final.question([{ role: 'user', content: 'we have 20 crates of tea now' }, ...job('x').slice(1, 2), { role: 'tool', tool_call_id: '1', content: JSON.stringify({ exitCode: 0, stdout: 'done', fileChanges: ['changed stock.xlsx (sheet "Sheet", 4 rows: Good | Crates / Tea | 12 |  | 40)'] }) }], base, { at: since })
check(/has 40 in D2/.test(wrongCell), 'A script that wrote beside the table is told so')
const turn = { at: since }, ask = 'rent goes up to 950 from february, please change it'
check(final.question(job(ask), base, turn).includes('Rent | 950 | 900'), 'The changed rows are compared with the request')
check(!/hold now/.test(final.question(job(ask), base, turn)), 'And only once')
// Folder names.
const folders = require('../app/harness-intel.cjs').requestedFolders
check(folders('make a folder called old stuff and put the notes file in there').length === 0, 'Half a name is not looked for')
check(folders('make a folder called "old stuff" and put it there').join() === 'old stuff' && folders('create a folder named archive and move them').join() === 'archive', 'Clear names are')
// The job of this moment is no lasting fact.
const me = require('../app/about-me.cjs')
;(async () => {
  const learn = (text, reply) => me.learn(text, { file: path.join(base, 'm' + done + '.db'), session: 's', ask: async (q) => (/numbers only/.test(q.system) ? '1' : reply) })
  check(!(await learn('delete the rental contract file, i dont need it anymore', 'preference | The user wants to delete the rental contract file')).length, 'Deleting a file is not remembered')
  check(!(await learn('I keep mixing up my files. I want to rename the holiday photos', 'preference | The user wants to rename the holiday photos')).length, 'Nor is another job')
  check((await learn('My goal is to open my own bakery, I want to open it with my sister', 'goal | The user wants to open their own bakery with their sister')).length === 1, 'A goal in life is')
  // Messages belong to the app and look like it.
  const own = fs.readdirSync(path.join(root, 'app')).filter((f) => /\.(?:cjs|js|cs)$/.test(f)).map((f) => [f, read('app', f)])
  const native = own.flatMap(([f, s]) => [...s.matchAll(f.endsWith('.js') ? /\b(?:alert|confirm|prompt)\(['"`]/g : /showMessageBox|showErrorBox|MessageBox\.Show/g)].map(() => f))
  check(native.sort().join() === 'Launcher.cs,host.cjs,stopped.cjs', 'Only the last way out is a Windows message: ' + native)
  check(!/MessageBox/.test(read('setup', 'uninstall.ps1')), 'Removing the app asks in its own style')
  check(!/fc-pdf/.test(read('app', 'workspace-preload.cjs') + read('app', 'host.cjs')), 'One PDF is attached like every other file')
  const Module = require('node:module'), load = Module._load
  Module._load = function (n, ...a) { return n === 'electron' ? { app: {}, BrowserWindow: {}, shell: {} } : load.call(this, n, ...a) }
  const stopped = require('../app/stopped.cjs')
  check(/full/.test(stopped.why({ code: 'ENOSPC' })) && /missing/.test(stopped.why(new Error("Cannot find module './x'"))) && !/x\.cjs|Error/.test(stopped.why(new Error('Error in x.cjs'))), 'Why it did not open, in plain words')
  const { plain } = require('../app/plain.cjs'), fault = (code, p) => Object.assign(Error(code + ': something, write'), { code, path: p })
  check(plain(fault('ENOSPC', 'E:\\x\\a.json')) === 'Drive E: is full, so nothing can be saved. Delete or move some files to free up space, then try again.' && /^Drive .: is full/.test(plain(Error('ENOSPC: no space left on device, write'))), 'A full drive has a name')
  { const lost = (text, code) => plain(Object.assign(Error(text), { code }))
    check(lost('getaddrinfo ENOTFOUND en.wikipedia.org', 'ENOTFOUND') === 'en.wikipedia.org could not be reached. Check the internet connection and the address, then try again.' && /^api\.crossref\.org could/.test(lost('getaddrinfo EAI_AGAIN api.crossref.org')) && /^The website could/.test(lost('connect ENETUNREACH 203.0.113.9:443 - Local (0.0.0.0:0)', 'ENETUNREACH')) && lost('fetch failed') === 'fetch failed', 'A page that cannot be reached is said in plain words') }
  check(/not allow access to letter\.docx/.test(plain(fault('EPERM', 'Z:\\d\\letter.docx'))) && /antivirus/.test(plain(fault('EPERM', path.join(root, 'state', 'a')))) && plain(Error('This name is taken.')) === 'This name is taken.' && plain(Error('Error: Pick a folder.')) === 'Pick a folder.', 'Other faults in plain words')
  check(!/<script/i.test(stopped.page('<script>')), 'Its page runs nothing')
  // Windows shows the registered name of the app and never that of the program file.
  const { register, ID } = require('../app/notices.cjs'), calls = []
  register('C:\\x\\mark.png', (...a) => calls.push(a[1].join(' ')))
  check(calls.length === 2 && calls.every((c) => c.includes(ID)) && /DisplayName .*FinalCommand/.test(calls[0]) && /IconUri .*mark\.png/.test(calls[1]), 'Name and icon of messages')
  check(fs.existsSync(path.join(root, 'app', 'mark.png')) && read('app', 'host.cjs').includes("setAppUserModelId(require('./notices.cjs').ID)") && read('app', 'Launcher.cs').includes(ID) && read('setup', 'uninstall.ps1').includes(ID), 'The same name everywhere')
  const M = ['runtime', 'harness', 'node_modules', '@deepseek-ai']
  check((read(...M, 'dsh-tool-fs-search', 'lib', 'index.js').match(/"--glob-case-insensitive"/g) || []).length >= 2 && read(...M, 'dsh-tool-pwsh', 'lib', 'index.js').includes('fcFileAccess.filePolicy(exec, standingPolicy)'), 'The changed tools are in place')
  const { script } = require('../app/wanted-kind.cjs')
  check(/python script.*run that file/.test(script('write a python script that lists the 5 biggest files in this folder and run it')) && /powershell/.test(script('I need a PowerShell script to rename my photos')), 'A script is kept')
  check(!script('how do I write a python script?') && !script('write a script for my wedding video') && !script('explain what this python script does'), 'No script wanted')
  // A question stays open as long as its job runs and the job waits for it, but never longer.
  const asking = require('../app/asking.cjs'), http = require('node:http'), later = (ms) => new Promise((r) => setTimeout(r, ms))
  let click, shut = 0
  const window_ = (signal) => new Promise((done) => { click = done; signal?.addEventListener('abort', () => { shut++; done(false) }) })
  const server = http.createServer(async (q, r) => {
    const beat = () => { if (!r.headersSent) r.writeHead(200, { 'content-type': 'application/json' }); r.write(' ') }
    const yes = await asking.run({ every: 100, beat, current: () => !r.destroyed }, async () => { await later(5); return asking.hold(window_) })
    r.end(JSON.stringify({ yes }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = 'http://127.0.0.1:' + server.address().port
  const slow = asking.call(url, { method: 'POST' }, null, 900); await later(2300); click(true)
  check((await slow).value.yes === true && !shut, 'A slow answer of the person still counts')
  const leave = new AbortController(), gone = asking.call(url, { method: 'POST' }, leave.signal).catch(() => 'over'); await later(200); leave.abort()
  check((await gone) === 'over', 'Stopped'); await later(900); check(shut === 1, 'The question went away with its job')
  check((await asking.hold(async (s) => s === undefined)) === true, 'A question without a job')
  server.closeAllConnections(); server.close()
  // "You declined that" is only said when somebody did.
  const { falseNo } = require('../app/final-check.cjs'), U = (t) => ({ role: 'user', content: t }), T = (t) => ({ role: 'tool', tool_call_id: 'a', content: t })
  const no = 'You declined that action. I stopped without retrying it.'
  check(falseNo(no, [U('move the notes'), T('Error: ' + access.OWN_QUESTION + ' first.')], {}, 'move the notes'), 'Nobody was asked')
  check(falseNo("Since you've rejected the change, I left it.", [U('add a row')], {}, 'add a row'), 'Nobody was asked, other words')
  check(!falseNo(no, [U('delete it'), T('the user rejected tool pwsh')], {}, 'delete it'), 'Really declined')
  check(!falseNo(no, [U('delete it')], { userDenied: true }, 'delete it'), 'Declined before')
  check(!falseNo('You declined the deletion earlier.', [U('why is the file still there?')], {}, 'why is the file still there?'), 'A question about an earlier no')
  check(!falseNo('The landlord declined your offer.', [U('summarize the letter')], {}, 'summarize the letter'), 'Somebody else declined')
  // Greetings are recognised without a model. Anything with a task in it is not one.
  const { greeting } = require('../app/need.cjs')
  for (const t of ['hi', 'Hey there!', 'good morning', 'thanks a lot', "what's up", 'hola', '你好', 'how are you?']) check(greeting(t), t)
  for (const t of ['hi, delete the old logs', 'good morning routine for kids', 'test the login page', 'ok', 'thank you letter to my boss', 'hey what is 2+2', 'yo mama joke', '']) check(!greeting(t), t || 'nothing')
  // The start of every chat is read while nobody waits, and a message from the person comes first.
  const { Ahead, keep, pick, first, slow: slowPc } = require('../app/read-ahead.cjs'), home = path.join(base, 'home'); fs.mkdirSync(home)
  const head = (n, ctx) => ({ ctx, system: { role: 'system', content: 'rules ' + n }, tools: [{ type: 'function', function: { name: 't' + n } }], think: { enable_thinking: true } })
  check(keep(home, head(1, 8192)) && !keep(home, head(1, 8192)) && keep(home, head(2, 50000)), 'Only something new is written')
  check(pick(home, 9000).system.content === 'rules 1' && pick(home, 40000).system.content === 'rules 2', 'The size that fits')
  keep(home, head(3, 8200)); check(pick(home, 8192).system.content === 'rules 3', 'The newest text of a size')
  const asked = [], engine = { readyAt: 1, state: { loaded: true, ctx: 8192 }, json: (_r, body, signal) => new Promise((yes, no) => { asked.push(body); signal.addEventListener('abort', () => no(Error('stopped'))); if (!engine.waits) setTimeout(yes, 5) }) }
  const b = { engine, home, active: 0, abort: new AbortController() }, ahead = new Ahead(b)
  check((await ahead.look()) && asked[0].messages[0].content === 'rules 3' && asked[0].tools.length === 1 && asked[0].max_tokens === 1, 'Read ahead')
  check(!(await ahead.look()) && asked.length === 1, 'Only once'); ahead.again(); b.active = 1; check(!(await ahead.look()), 'Not during a job'); b.active = 0
  // Issue 168: while a tool runs the model looks idle, but the job goes on a moment later.
  b.turns = new Map([['s', {}]]); engine.last = Date.now(); check(!(await ahead.look()) && asked.length === 1, 'Not while a tool of a job runs'); engine.last = Date.now() - 7e5; check(!ahead.working(), 'A job that was given up long ago does not count'); b.turns.clear(); engine.last = Date.now()
  engine.waits = true; const half = ahead.look(); await later(5); ahead.pause(); check(!(await half), 'Interrupted'); engine.waits = false
  // Somebody who talks is asked about in the pause behind the words, a moment before the request comes.
  ahead.pause(3000); check(!(await ahead.look()) && asked.length === 2, 'It rests while a request may follow'); ahead.pause()
  check((await ahead.look()) && asked.length === 3, 'It goes on afterwards'); engine.readyAt = 2; check(await ahead.look(), 'After a new start of the engine')
  engine.keep = { dropped: true }; const were = asked.length; check((await ahead.look()) && !(await ahead.look()) && asked.length === were + 1, 'Once more after a long chat that the engine had to drop')
  // What is the same in every chat is read on its own first. Then a chat with other rights starts from there.
  const rules = (access) => ({ ...head(4, 8192), system: { role: 'system', content: 'You help.\nFinalCommand file access: ' + access } }), said = () => asked.splice(0).map((b) => b.messages[0].content)
  keep(home, rules('Ask.')); engine.keep.dropped = true; said(); await ahead.look()
  check(said().join('|') === 'You help.', 'A fast PC reads the common part ahead')
  engine.keep.dropped = true; engine.state.backend = 'cpu'; await ahead.look(); delete engine.state.backend
  check(said().join('|') === 'You help.|You help.\nFinalCommand file access: Ask.', 'A slow one the common part first, then all of it')
  const now4 = async (x) => { await ahead.common(x, b.abort.signal); return said().join() }
  check(!(await now4(rules('Full access.'))) && !(await now4(head(5, 8192))), 'Other rights need nothing more, and without that line there is nothing to divide')
  check((await now4({ ...rules('Ask.'), tools: [] })) === 'You help.' && !(await now4({ ...rules('Auto.'), tools: [] })), 'Other tools need it once')
  ahead.last = ''; check((await now4({ ...rules('Auto.'), tools: [] })) === 'You help.', 'Also after a chat that was read from its first word')
  engine.state.ctx = 900000; engine.readyAt = 3; check(!(await ahead.look()), 'Nothing that fits')
  // The note about the session stands behind the rules and is the same in the next chat. Who talks to the app gets it read ahead too.
  const info = { role: 'user', content: '<system-reminder>\nThe following information describes your current session:\nx' }, whole = { ...rules('Ask.'), first: first([rules('Ask.').system, info, { role: 'user', content: 'Hi' }]) }
  check(whole.first.content === info.content && !first([info, { role: 'user', content: 'Hi' }]) && !first([info]), 'Only that note is taken for it')
  // The harness sends it as a list of parts.
  { const parts = [{ type: 'text', text: info.content }]; check(first([rules('Ask.').system, { role: 'user', content: parts }]).content === parts, 'Also as a list of parts') }
  engine.state.ctx = 8192; engine.readyAt = 4; check(keep(home, whole) && !keep(home, whole) && !keep(home, rules('Ask.')) && (await ahead.look()) && said().length === 1, 'A fast PC reads only the common part')
  b.listens = () => true; engine.readyAt = 5; await ahead.look()
  check(asked.length === 2 && asked[0].messages.length === 2 && asked[1].messages[1].content === info.content && asked[1].messages.length === 3, 'With the voice on, everything up to the first request'); said()
  check(slowPc({ state: { backend: 'cpu' } }) && slowPc({ sortsSlowly: true }) && !slowPc({ state: { backend: 'cuda' } }), 'What a slow PC is')
  for (const x of JSON.parse(read('app', 'opening.json'))) check(x.tools.length > 3 && !/[A-Z]:\\+Users|\/home\/|@[a-z]+\.com/i.test(JSON.stringify(x)), 'The shipped start holds nothing of a person')
  // It only saves time while it is word for word what the app sends. After a change of a tool, a new one has to be shipped.
  const now = {}, ctx = new Proxy({ tools: { register: (t) => (now[t.name] = t) } }, { get: (o, k) => o[k] ?? (() => {}) }); require('../app/work-connectors.cjs').register(ctx, (t) => t)
  let same = 0
  for (const { function: f } of JSON.parse(read('app', 'opening.json')).flatMap((x) => x.tools)) {
    const own = now[f.name]; if (!own || f.name === 'more_tools') continue
    same++; check(own.description === f.description && Object.entries(f.parameters.properties || {}).every(([k, v]) => (own.parameters[k]?.description || '') === (v.description || '')), 'The shipped start still fits the tool ' + f.name)
  }
  check(same > 10, 'The shipped start was compared')
  // The same tools as in a real new chat, and nothing that differs from chat to chat.
  const { route } = require('../app/routing.cjs'), { settle } = require('../app/projects.cjs')
  for (const x of JSON.parse(read('app', 'opening.json'))) {
    const names = (l) => l.map((t) => t.function.name).sort().join(), own = Object.values(now).filter((t) => !x.tools.some((s) => s.function.name === t.name)), first = { messages: [{ ...x.system }, U('hello there')], tools: [...x.tools, ...own.map((t) => ({ type: 'function', function: { name: t.name, parameters: {} } }))] }
    route(first, 'work', '', { ids: new Set(), counts: new Map(), at: Date.now(), canBrowse: true }, x.ctx)
    check(names(first.tools) === names(x.tools), 'The shipped start has the tools of a new chat')
    check(settle([x.system, U('Hi')])[0].content === x.system.content, 'Nothing in it belongs to one chat')
  }
  // Both starts leave half of the smallest window that gets them for the job. Beside a game, at 14,592 tokens, the full list took 13,900, and every step was refused as too long.
  const { SMALL } = require('../app/tool-groups.cjs'), { minFloor } = require('../app/context-budget.cjs'), starts = JSON.parse(read('app', 'opening.json'))
  for (const x of starts) {
    const least = x.ctx > SMALL ? SMALL + 1 : minFloor, size = Math.round((JSON.stringify(x.tools).length + x.system.content.length) / 3.1)
    check(size < least / 2, `Rules and tools take about ${size} of ${least} tokens`)
  }
  const at = (ctx) => { const b = { messages: [{ role: 'system', content: '' }, U('hello there')], tools: starts.find((x) => x.ctx > SMALL).tools.map((t) => t) }; b.tools.push({ type: 'function', function: { name: 'more_tools', parameters: {} } }); route(b, 'work', '', { ids: new Set(), counts: new Map(), at: Date.now(), canBrowse: true }, ctx); return b.tools.length }
  check([14592, 16384, 24576].every((c) => at(c) === at(8192)) && at(SMALL + 1) > 2 * at(8192), 'A window that is too small for the full list gets the short one')
  // The web tools that the app itself brought back stay where they are after the search. In another place the engine would read everything again.
  const late = { ids: new Set(), counts: new Map(), at: Date.now(), canBrowse: true, late: true }, call = { id: 'w', type: 'function', function: { name: 'research_web', arguments: '{}' } }
  route({ messages: [{ role: 'system', content: '' }, U('hello there'), { role: 'assistant', content: '', tool_calls: [call] }, { role: 'tool', tool_call_id: 'w', content: 'Found' }], tools: [...starts.find((x) => x.ctx > SMALL).tools, { type: 'function', function: { name: 'more_tools', parameters: {} } }] }, 'work', '', late, 12288)
  check(late.hiddenTools.some((t) => t.function.name === 'research_web'), 'A search that the app asked for leaves the list as it is')
  // Without internet one look settles it, and the model hears it once.
  const { tell, NOTE } = require('../app/offline.cjs'), web = (...said) => [U('what is the weather in Oslo'), ...said.flatMap((t, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'w' + i, function: { name: 'web_fetch' } }] }, { role: 'tool', tool_call_id: 'w' + i, content: t }])]
  const dead = async () => false, alive = async (h) => h === 'github.com', lost = 'Error: web fetch failed: getaddrinfo ENOTFOUND www.bbc.com'
  const m1 = web(lost, lost), t1 = {}
  check((await tell(m1, t1, dead)) && m1[2].content.endsWith(NOTE) && m1[4].content === lost, 'Told once')
  let looked = 0; const again1 = web(lost, lost, lost); check((await tell(again1, t1, async () => { looked++; return true })) && !looked && again1[2].content.endsWith(NOTE), 'The same text in the same place in every step')
  const m2 = web(lost), t2 = {}; check(!(await tell(m2, t2, alive)) && m2[2].content === lost, 'Only this site is down')
  const m3 = web('Oslo: 4 degrees'); check(!(await tell(m3, {}, dead)) && m3[2].content === 'Oslo: 4 degrees', 'A page that came is left alone')
  // An app of this PC needs no internet. That it stopped has another cause.
  const m4 = web('The page did not load: connection refused\nhttp://localhost:4310/', lost), m5 = web('Error: connection refused'); m5[1].tool_calls[0].function.arguments = '{"url":"http://192.168.1.20/"}'
  const m6 = web('The page did not load: connection refused\nhttp://nas:5000/')
  check((await tell(m4, {}, dead)) && !m4[2].content.includes(NOTE) && m4[4].content.endsWith(NOTE) && !(await tell(m5, {}, dead)) && !(await tell(m6, {}, dead)), 'A stopped app of the own PC is no missing internet')
  // A deleted chat leaves nothing behind, and everything else stays.
  const { RemovedChats } = require('../app/remove-chat.cjs'), hd = path.join(base, 'del'), put = (p, t) => { fs.mkdirSync(path.dirname(path.join(hd, p)), { recursive: true }); fs.writeFileSync(path.join(hd, p), t) }
  const [A, B2, C] = ['session-aaaaaaaa-1', 'session-bbbbbbbb-2', 'session-cccccccc-3']
  for (const x of [A, B2, C]) { put('sessions/one/' + x + '/session.v4.jsonl.zstd', 'x'); put('storages/session_projcache/sessions/' + x + '.json', '{}') }
  put('storages/workspace.json', JSON.stringify({ global: { archivedSessionIds: [A], pinnedSessionIds: [B2, C] }, tables: { workspaces: { w: { path: 'p', sessionIds: [A, B2, C] } } } }))
  // What the tools and the memory keep for one chat alone goes with it: its last request, what it was told to leave alone,
  // earlier versions of its files, the note pinned to it. The app's own modules write them here, as they do in use.
  const state = process.env.FINALCOMMAND_STATE, mem = require('../app/memory.cjs'), memDb = require('../app/memory-db.cjs'), pin = (x, t) => { const said = 'remember for this chat: ' + t; mem.stage(x, said); mem.before(hd, x, [{ role: 'user', content: said }]) }
  process.env.FINALCOMMAND_STATE = path.join(base, 'del-state')
  for (const x of [A, C]) {
    require('../app/wish.cjs').save(hd, x, 'my request ' + x); put('temp/protect/' + x + '.json', '[]'); put('temp/undo/' + x + '/1.bak', 'the first version')
    pin(x, 'PINNED-' + x + ' the spare key is next door'); mem.store(hd, { sid: x, id: mem.state(hd, x).id, shared: 'for all chats', local: '', enabled: true, private: true })
    memDb.heard('style:short', x); memDb.saveMemory({ scope: 'chat', sessionId: x, content: 'PINNED-' + x + ' in the memory' })
  }
  memDb.saveMemory({ scope: 'global', sessionId: A, key: 'about:name', content: 'Dana' })
  const left = (x) => [fs.existsSync(path.join(hd, 'temp', 'wish', x + '.json')), fs.existsSync(path.join(hd, 'temp', 'protect', x + '.json')), fs.existsSync(path.join(hd, 'temp', 'undo', x)), mem.state(hd, x).pinned !== '', mem.state(hd, x).private, memDb.openDb().prepare('SELECT count(*) n FROM memories WHERE session_id = ? AND scope = ?').get(x, 'chat').n > 0, memDb.openDb().prepare('SELECT count(*) n FROM memory_heard WHERE session_id = ?').get(x).n > 0].join()
  check(left(A) === left(C) && !left(A).includes('false'), 'The chats have their own things: ' + left(A))
  const rm = new RemovedChats(hd); rm.add([A, B2, '../../storages', 'session-..'])
  check(!left(A).includes('true') && !left(C).includes('false'), 'What was kept for the deleted chat alone is gone, and for no other chat: ' + left(A) + ' | ' + left(C))
  check(mem.state(hd, C).shared === 'for all chats' && memDb.listMemories({ scope: 'global' }).some((m) => m.content === 'Dana'), 'Notes for all chats and what the person told about themselves stay')
  memDb.openDb().exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const raw = (f) => { try { return fs.readFileSync(path.join(base, 'del-state', f), 'latin1') } catch { return '' } }
  check(!/PINNED-session-aaaaaaaa/.test(raw('memory.db') + raw('memory.db-wal') + fs.readFileSync(path.join(hd, 'storages', 'project-notes.json'), 'utf8')) && /PINNED-session-cccccccc/.test(raw('memory.db')), 'The words of the pinned note are in no file any more')
  if (state === undefined) delete process.env.FINALCOMMAND_STATE; else process.env.FINALCOMMAND_STATE = state
  check(fs.readdirSync(path.join(hd, 'sessions', 'one')).join() === C && fs.readdirSync(path.join(hd, 'storages', 'session_projcache', 'sessions')).join() === C + '.json' && fs.existsSync(path.join(hd, 'storages', 'workspace.json')), 'Only the files of this chat')
  put('sessions/one/' + A + '/late', 'x') // The chat program wrote once more.
  const next = new RemovedChats(hd); check(next.list().join() === [A, B2].join(), 'Remembered for the next start'); next.start()
  const db = JSON.parse(fs.readFileSync(path.join(hd, 'storages', 'workspace.json'), 'utf8'))
  check(fs.readdirSync(path.join(hd, 'sessions', 'one')).join() === C && db.tables.workspaces.w.sessionIds.join() === C && !db.global.archivedSessionIds.length && db.global.pinnedSessionIds.join() === C && !new RemovedChats(hd).list().length, 'Gone everywhere after the start')
  // Neither does what was pinned to it or put aside for it. The chat beside it keeps everything.
  { const mem = require('../app/memory-db.cjs'), home = path.join(base, 'data2', 'harness'), memory = path.join(base, 'data2', 'memory.db'), secret = 'pinnedsecret', files = (id) => ['temp/undo/' + id + '/1-a.bak', 'temp/wish/' + id + '.json', 'temp/protect/' + id + '.json']
    const puts = (p, t) => { fs.mkdirSync(path.dirname(path.join(home, p)), { recursive: true }); fs.writeFileSync(path.join(home, p), t) }
    for (const x of [A, C]) { for (const f of files(x)) puts(f, secret); mem.saveMemory({ scope: 'chat', sessionId: x, content: secret + ' of ' + x + (x === A ? ' zebra' : '') }, memory); mem.heard('about:style:short-' + x, x, memory) }
    mem.saveMemory({ scope: 'global', sessionId: A, content: 'The user likes tea' }, memory)
    puts('storages/project-notes.json', JSON.stringify({ shared: { text: 'tea' }, ['chat-' + A]: { text: secret }, ['private-' + A]: true, ['chat-' + C]: { text: 'stays' } }))
    new RemovedChats(home).add([A])
    const notes = JSON.parse(fs.readFileSync(path.join(home, 'storages', 'project-notes.json'), 'utf8'))
    check(!files(A).some((f) => fs.existsSync(path.join(home, f))) && files(C).every((f) => fs.existsSync(path.join(home, f))), 'Copies and wishes of the chat are gone')
    check(Object.keys(notes).join() === 'shared,chat-' + C, 'Its pinned note is gone: ' + Object.keys(notes))
    check(mem.openDb(memory).prepare('SELECT content FROM memories ORDER BY id').all().map((x) => x.content).join() === secret + ' of ' + C + ',The user likes tea' && mem.openDb(memory).prepare('SELECT session_id FROM memory_heard').all().map((x) => x.session_id).join() === C, 'And in the memory')
    check(!['', '-wal'].some((end) => fs.existsSync(memory + end) && ['of ' + A, 'short-' + A, 'zebra'].some((t) => fs.readFileSync(memory + end).includes(t))), 'Nothing of it stays in unused places of the file')
  }
  // The question before deleting says what is kept. A backup is a copy of every chat of its day, and it is named where there is one.
  { const { words } = require('../app/remove-chat.cjs')
    check(!/gone for good/.test(words()) && /copies of files you added to it[^.]* go within 30 days/.test(words()) && /the model stored for speed when it next starts/.test(words()) && !/backup/i.test(words()) && /backups?[^]*still hold[^]*Storage and backup/i.test(words('chats-2026-12-01')), 'The question says what is kept, and names the backups that still hold the chat')
    check(/hub\.confirm\('Delete “' \+ title \+ '”\?', words\(/.test(read('app', 'host.cjs')), 'And the window asks with these words') }
  // "Save" in Model and device stores what the lists show, so every value of the app has to be in them.
  { const bar = read('app', 'bar.js'), host = read('app', 'host.cjs'), start = require('../app/start-options.cjs')(), numbers = (s) => (s.match(/\d+/g) || []).map(Number)
    const shown = numbers(/field\('max', [^\[]*\[([^\]]*)\]/.exec(bar)[1]), allowed = numbers(/\n +max: \[([^\]]*)\]/.exec(host)[1])
    check(shown.join() === allowed.join() && shown.includes(start.max), 'Longest reply offers ' + shown)
    // Who clicked Save before has 512 without having chosen it. A later choice of 512 stays.
    const load = (saved) => { const got = {}; new Function('JSON', 'fs', 'settings', 'applyPrefs', /\n  try \{\n( +(?:const saved|applyPrefs)[\s\S]*?)\n  \} catch/.exec(host)[1])(JSON, { readFileSync: () => JSON.stringify(saved) }, '', (p) => Object.assign(got, p)); return got }
    check(!('max' in load({ max: 512, temp: 1 })) && load({ max: 512, temp: 1 }).temp === 1 && load({ max: 1024 }).max === 1024 && load({ max: 512, maxChosen: true }).max === 512 && /maxChosen: true/.test(/function save\(\) \{[\s\S]*?finally/.exec(host)[0]), 'The unwanted 512 is lifted once') }
  // Without a model the card of the top bar leads to one instead of promising that it loads.
  { const bar = read('app', 'bar.js'), done = [], card = (state) => { const node = { classList: { contains: () => true }, title: '', getBoundingClientRect: () => ({ right: 0 }) }; let got
      const load = new Function('$', 'state', 'api', 'window', 'working', 'innerWidth', 'panelPrefs', 'direct', 'toast', 'err', /\n\$\('status'\)\.onclick = [\s\S]*?(?=\n\/\/ Everything that is not needed)/.exec(bar)[0] + '\nreturn switchModel')(() => node, state, { card: (c) => (got = c), load: () => done.push('load') }, {}, false, 0, null, { models: () => done.push('models') }, () => {}, String)
      node.onclick(); return { note: got.note, ids: got.actions.map((x) => x.id).join(), load } }
    const none = card({ phase: 'Unloaded', models: 0 }), one = card({ phase: 'Unloaded', models: 1 })
    check(/no model yet/.test(none.note) && none.ids === 'models,device' && /loads when you write/.test(one.note) && one.ids === 'load,device' && card({ loaded: true, models: 1 }).ids === 'unload,device' && !card({ loaded: true, models: 0 }).note, 'The card without a model: ' + none.note + ' ' + none.ids)
    await none.load('load'); await one.load('load'); check(done.join() === 'models,load' && /models: s\.catalog\?\.length/.test(bar), 'Load the model without one leads to the models: ' + done) }
  // The app checks a job more than once, and every time the model says what it did. Only what is new stays readable.
  { const page = read('app', 'workspace-preload.cjs'), rows = [], document = { querySelector: () => null, querySelectorAll: () => rows }
    const row = (kind, textContent = '', more = null) => { const has = new Set(); rows.push({ kind, textContent, has, dataset: { chatFlowKind: kind }, closest: () => null, querySelector: (q) => (kind === 'assistant-step' && !/^pre/.test(q) ? { textContent, querySelector: () => more } : null), toggleAttribute: (k, on) => (on ? has.add(k) : has.delete(k)), hasAttribute: (k) => has.has(k) }) }
    row('assistant-step', 'Done. The page is open.'); row('user', 'build a simple to do list web page and open it')
    row('assistant-step', "Created todo.html with add, mark complete, and delete functionality. It's now open at http://localhost:4310/")
    row('assistant-step', "Updated todo.html with inline editing and default sample tasks. It's running live at http://localhost:4310/")
    row('assistant-step', 'Done. Created todo.html with add, inline edit, mark complete, and delete features, now open at http://localhost:4310/todo.html')
    row('assistant-step', 'Created todo.html with 12 sample tasks, now open'); row('tool-call')
    row('assistant-step', 'Done. Created todo.html with add, inline edit, mark complete, delete, and drag-to-reorder features, now open at http://localhost:4310/todo.html')
    new Function('document', page.slice(page.indexOf('const repeated = '), page.indexOf('async function fileLinks')) + 'onceOnly()')(document)
    check(rows.map((r) => (r.has.has('data-fc-said') ? 'x' : '-')).join('') === '--x-x---', 'Answers that say the same again are hidden, news stays: ' + rows.map((r) => [...r.has].length)) }
  // The chat page has no codes for programmers either.
  const cards = fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js'), 'utf8')
  const pagePlain = new Function(cards.slice(cards.indexOf('const fcPlain='), cards.indexOf('const FC_SEEN=')) + 'return fcPlain')()
  check(/^The drive is full/.test(pagePlain('session/workspace-attach-failed: session "x": Error: ENOSPC: no space left on device, write')) && pagePlain('The model stopped. Send it again.') === 'The model stopped. Send it again.', 'A full drive is said in plain words on the page')
  // Finished work stays as it is.
  const { enough } = require('../app/enough.cjs'), page = (more = '') => [U('make a page'), { role: 'assistant', content: '', tool_calls: [] }, T('Running at http://localhost:4310/.\n\nWhat the check found:\n- No errors while loading.\n- Button "Add": works, the page changed' + more + '\n- On a phone: Nothing is wider than the screen.')]
  const edit = [{ function: { name: 'edit', arguments: '{}' } }]
  check(enough(page(), edit, 'Done! todo.html is running in the browser panel.'), 'Done and checked')
  check(!enough(page(), edit, 'The page is running. Now I will add dark mode.') && !enough(page(), edit, 'Created the page, but the title is missing.') && !enough(page(), edit, ''), 'More to do')
  check(!enough(page('\n- Button "Clear": fails with x is not defined'), edit, 'Done!') && !enough(page('\n- Button "Clear": pressed, nothing visible happened'), edit, 'Done!'), 'The check found something')
  check(!enough(page(), [{ function: { name: 'run_app' } }], 'Done!') && !enough([U('x'), T('Created file')], edit, 'Done!'), 'Other steps')
  // "How many bones does an adult human have?" was answered, and then the model saved the number, which nobody had asked for.
  const keeps = [{ function: { name: 'memory_save', arguments: '{"content":"An adult human has 206 bones."}' } }], bones = 'How many bones does an adult human have?', number = 'An adult human has 206 bones, sir.'
  check(enough([U(bones)], keeps, number) && enough([U(bones + '\n\n<system-reminder>The person said this aloud. Write what they want to hear.</system-reminder>'), U('<system-reminder>Look first.</system-reminder>')], keeps, number) && enough([U('What is the tallest building in the US?')], keeps, 'It is One World Trade Center.'), 'What the model knew by itself is no note')
  check(![['Remember that bones are fun.', number], ['Can you save this as a note?', 'Done.'], ['Where did I put my keys?', 'On the shelf.'], ['What did we decide about the logo?', 'It stays blue.'], ['The build runs with npm run build.', 'Good to know.'], [bones, 'I will note this:'], [bones, '']].some(([q, said]) => enough([U(q)], keeps, said)), 'What the person says is kept')
  check(!enough([U(bones), T('206')], keeps, number) && !enough([U(bones)], [...keeps, { function: { name: 'read' } }], number), 'What was found is kept as well')
  // "delete old notes.txt": the model looks for notes.txt, and names with spaces are everyday.
  const { nearNames, applyGrepTool, applyGlobTool } = await import(require('node:url').pathToFileURL(path.join(root, 'runtime/harness/node_modules/@deepseek-ai/dsh-tool-fs-search/lib/index.js')).href), drawer = path.join(base, 'near')
  fs.mkdirSync(path.join(drawer, 'Letters'), { recursive: true }); for (const f of ['old notes.txt', 'Letters/Müller answer.docx', 'photo.png']) fs.writeFileSync(path.join(drawer, f), 'x')
  check(nearNames('notes.txt', drawer).includes('"old notes.txt"') && nearNames('**/old_notes.txt', drawer).includes('"old notes.txt"') && nearNames('müller*.docx', drawer).includes('"Letters/Müller answer.docx"'), 'An empty search names what is there under a similar name')
  check(['*.pdf', '**/*', 'invoice.txt', 'a.txt', undefined].every((p) => nearNames(p, drawer) === ''), 'and nothing else')
  // A search in logs finds every line, or says what it did not look into.
  { const lab = path.join(base, 'lab'), put = (f, b) => { fs.mkdirSync(path.dirname(path.join(lab, f)), { recursive: true }); fs.writeFileSync(path.join(lab, f), b) }, tools = {}
    let slow = false
    const start = ({ argv, cwd, signal }) => { if (slow && argv.includes('--no-ignore')) return { collected: { stdout: { readFrom: () => ({ text: '', lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } }, done: new Promise((r) => signal.addEventListener('abort', () => r({ exitCode: null, signal: 'SIGTERM' }))) }
      const p = require('node:child_process').spawn(argv[0], argv.slice(1), { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), got = [[], []]; p.stdout.on('data', (x) => got[0].push(x)); p.stderr.on('data', (x) => got[1].push(x)); const all = (i) => ({ readFrom: () => ({ text: Buffer.concat(got[i]).toString(), lossy: false }) }); return { collected: { stdout: all(0), stderr: all(1) }, done: new Promise((r) => p.on('close', (exitCode, signal) => r({ exitCode, signal }))) } }
    const offer = (timeoutMs) => applyGrepTool({ inject() {}, on() {}, tools: { register: (t) => (tools[t.name] = t) }, systemPrompt: { section() {} }, workingDirectory: { ensure: async () => lab }, subprocess: { spawn: start } }, { maxMatches: 250, maxLineBytes: 2000, maxMetaBytes: 65536, rawOutputMaxBytes: 2e7, graceMs: 1000, stderrMaxBytes: 65536, timeoutMs }); offer(60000)
    const grep = async (pattern, more) => { const a = { pattern, ...more }; return tools.grep.output.render(a, await tools.grep.execute(a, { signal: new AbortController().signal, agent: {} }))[0].text.replaceAll('\\', '/') }
    // The program itself runs in another folder than the project. The hint looked in the wrong one, and "delete old notes.txt" ended with "no such file".
    applyGlobTool({ inject() {}, on() {}, tools: { register: (t) => (tools[t.name] = t) }, systemPrompt: { section() {} }, workingDirectory: { ensure: async () => lab }, subprocess: { spawn: start } }, { maxResults: 100, sampleOverCapGlobResults: false, maxMetaBytes: 65536, rawOutputMaxBytes: 2e7, graceMs: 1000, stderrMaxBytes: 65536, timeoutMs: 60000 })
    const glob = async (a) => tools.glob.output.render(a, await tools.glob.execute(a, { signal: new AbortController().signal, agent: {} }))[0].text; put('letters/old notes.txt', 'x')
    check(/No files found[^]*"letters\/old notes\.txt"/.test(await glob({ pattern: 'notes.txt', path: '.' })) && /"old notes\.txt"/.test(await glob({ pattern: '*/notes.txt', path: 'letters' })) && !/similar/.test(await glob({ pattern: 'old notes.txt', path: 'letters' })), 'A search without a hit names similar files of the project')
    const row = (ip) => `2026-03-02T10:00:00Z srv sshd[1]: Failed password for Root from ${ip} port 22\n`
    put('.git/HEAD', 'x'); put('.git/x.log', row('192.0.2.10')); put('.gitignore', '*.log\nnode_modules\n'); put('node_modules/a/x.log', row('192.0.2.10')); put('node_modules/a/x.log.gz', 'x')
    put('logs/auth.log', row('192.0.2.10') + row('192.0.2.11')); put('logs/b.csv', 'n,ip\n1,192.0.2.10\n'); put('logs/auth.log.1.gz', 'x')
    put('logs/zero.txt', Buffer.concat([Buffer.from(row('192.0.2.77')), Buffer.alloc(64), Buffer.from('\n' + row('198.51.100.7'))]))
    put('logs/late.csv', Buffer.concat([Buffer.from(row('192.0.2.1').repeat(3000) + row('198.51.100.9') + row('192.0.2.1').repeat(3000)), Buffer.alloc(100), Buffer.from('\n' + row('198.51.100.9').repeat(2))]))
    put('logs/program.exe', Buffer.concat([Buffer.alloc(9), Buffer.from('198.51.100.7')])); put('logs/old.txt', Buffer.from('10:00 Anmeldung für Müller von 198.51.100.8\r\n', 'latin1'))
    put('logs/one.json', JSON.stringify({ Records: Array.from({ length: 900 }, (_, i) => ({ name: i === 700 ? 'DeleteTrail' : 'ListItems', who: i === 700 ? 'mällory' : 'sväc' })) }))
    const part = await grep('192\\.0\\.2\\.10')
    check(/^Found 1 match\n\nlogs\/b\.csv\nLine 2: /.test(part) && /In files that \.gitignore leaves out, 1 more line:\n\nlogs\/auth\.log\nLine 1: 2026/.test(part) && !/node_modules|\.git\/x/.test(part), 'A log that .gitignore leaves out is searched too: ' + part)
    check(/^Found 1 match\n\nlogs\/auth\.log\nLine 2: .*\n\n\(These files are left out by \.gitignore\.\)/.test(await grep('192\\.0\\.2\\.11')), 'Also when nothing else has it')
    check(/logs\/auth\.log\nLine 2: /.test(await grep('ROOT from 192\\.0\\.2\\.11')), 'Also in other capital letters')
    check(/Not searched, because packed: logs\/auth\.log\.1\.gz\. In run_python/.test(part) && /because packed: logs\/auth/.test(await grep('nothing at all', { path: 'logs/auth.log.1.gz' })) && !/packed/.test(await grep('Records', { include: '*.json' })), 'Packed logs are named and not taken for searched')
    check(/logs\/zero\.txt\nLine 1: /.test(await grep('192\\.0\\.2\\.77', { path: 'logs' })), 'A log with zero bytes in it, before them')
    const zero = await grep('198\\.51\\.100\\.7'); check(/logs\/zero\.txt\nLine 3: /.test(zero) && !/program/.test(zero), 'And after them, without the lines of programs: ' + zero)
    check(/^Found 3 matches\n\nlogs\/late\.csv\nLine 3001: .*\nLine 6003: .*\nLine 6004: /.test(await grep('198\\.51\\.100\\.9')), 'The count does not stop at the zero bytes')
    // Linux gives its logs no ending, and the one of yesterday ends in a number. A program without an ending is still no log.
    for (const name of ['syslog', 'messages.1', 'host.example.com/var/messages-20260301', 'auth.log-20260301', '.cache/syslog']) put('logs/' + name, Buffer.concat([Buffer.from(row('192.0.2.88')), Buffer.alloc(64), Buffer.from('\n' + row('198.51.100.88'))]))
    put('logs/secure', Buffer.concat([Buffer.alloc(5000), Buffer.from(row('198.51.100.88'))])); put('logs/whole', row('198.51.100.88'))
    put('logs/tool', Buffer.concat([Buffer.from('\x7fELF\x02\x01\x01'), Buffer.alloc(9), Buffer.from('\x03\x00>\x00\x01\x00\x10\x11\x12\nusage 198.51.100.88\n\x00\x05\x11'), Buffer.alloc(300, 7)])); put('logs/lib.so.1', Buffer.concat([Buffer.alloc(20), Buffer.from('\nusage 198.51.100.88\n')]))
    put('logs/wtmp', Buffer.from(('\x07\0\0\0pts/0\0\0\0root\0\0\0\0' + '198.51.100.88'.padEnd(250, '\0')).repeat(3))); put('logs/mixed', Buffer.concat([Buffer.from(row('192.0.2.89').repeat(20)), Buffer.alloc(64), Buffer.from('\n\x02\x01usage 198.51.100.88\x03\n')]))
    // A file of two megabytes of zero bytes with one entry, like lastlog of Linux, is left out and named, and the logs beside it are still found.
    put('logs/lastlog', Buffer.concat([Buffer.alloc(1536 * 1024), Buffer.from('pts/0 198.51.100.88'), Buffer.alloc(512 * 1024)]))
    const bare = await grep('198\\.51\\.100\\.88'), third = ['syslog', 'messages\\.1', 'host\\.example\\.com/var/messages-20260301', 'auth\\.log-20260301'].every((n) => new RegExp(`logs/${n}\\nLine 3: 2026`).test(bare))
    check(/^Found 6 matches\n/.test(bare) && third && /logs\/secure\nLine 1: /.test(bare) && /logs\/whole\nLine 1: 2026/.test(bare) && !/logs\/(?:tool|lib\.so\.1|wtmp|mixed|lastlog)\nLine|\.cache/.test(bare) && /logs\/mixed\nLine 1: /.test(await grep('192\\.0\\.2\\.89')), 'A damaged log without an ending is searched, a program and a line of one are not: ' + bare)
    check(/were not all searched: logs\/lastlog with very long rows of zero bytes, and 1 line with unreadable signs in logs\/mixed\./.test(bare), 'What was left out is named: ' + bare.slice(-300))
    const head = await grep('192\\.0\\.2\\.88', { path: 'logs' }); check(/^Found 4 matches\n/.test(head) && /logs\/syslog\nLine 1: /.test(head) && /logs\/messages\.1\nLine 1: /.test(head), 'Also before the zero bytes: ' + head)
    check(/logs\/syslog\nLine 3: /.test(await grep('198\\.51\\.100\\.88', { include: 'sys*' })) && /logs\/messages\.1\nLine 3: /.test(await grep('198\\.51\\.100\\.88', { include: '*.1' })), 'And when only such files are asked for')
    check(/Line 1: 10:00 Anmeldung für Müller von/.test(await grep('198\\.51\\.100\\.8')) && /Line 1: 10:00 Anmeldung für Müller von/.test(await grep('Müller')) && /für Müller/.test(await grep('müller', { path: 'logs/old.txt' })), 'Text of older Windows programs is found and shown')
    put('logs/new.txt', 'Kosten – 7 Euro 😀\nfür 8 €\n'); put('logs/quotes.txt', Buffer.from('\x84Spa\xdf\x93 f\xfcr M\xfcller, pay\xe9\xa0! 198.51.100.6\n', 'latin1')); put('logs/hurt.txt', Buffer.from('Gr\xc3\xb6\xc3\x9fe \xe4 198.51.100.5\n', 'latin1')); put('venv/Lib/x.log', row('192.0.2.10'))
    const euro = await grep('€'); check(/^Found 1 match\n\nlogs\/new\.txt\nLine 2: für 8 €/.test(euro), 'A dash or an emoji is not taken for the letters of older Windows text: ' + euro)
    check((await grep('198\\.51\\.100\\.6')).includes('„Spaß“ für Müller, payé\xa0!') && (await grep('198\\.51\\.100\\.5')).includes('Größe \ufffd 198'), 'Quotes behind a letter, and one damaged letter')
    check(!/venv/.test(await grep('192\\.0\\.2\\.10')), 'Installed packages stay out')
    // "sign-in" does not find "signed in", and the answer was that nobody signed in.
    const odd = Array.from({ length: 900 }, (_, i) => `2026-12-20T08:00:11Z mail INFO request ${i} took ${i % 90} ms`); odd[432] = '2026-12-20T08:00:11Z auth WARN account svc-backup signed in from 203.0.113.77'
    put('odd/server.log', odd.join('\n') + '\n'); put('odd/notes.md', 'Sign-in is on Monday.\n')
    const none = await grep('sign.?in|login', { path: 'odd/server.log' })
    check(/^No matches found\n\n[^]*server\.log[^]*\nLine 433: .*signed in from 203\.0\.113\.77/.test(none), 'An empty search in a log names the lines that are unlike the others: ' + none)
    check(/Line 433: /.test(await grep('logon|session', { path: 'odd' })) && !/433/.test(await grep('request 5 ', { path: 'odd/server.log' })) && (await grep('nothing here', { path: 'odd/notes.md' })) === 'No matches found', 'Also for a folder of logs, and never beside a match or for other files')
    const long = await grep('mällory'), at = Number(/\[from character (\d+)\]/.exec(long)?.[1]), text = fs.readFileSync(path.join(lab, 'logs/one.json'), 'utf8')
    check(/Line 1: \(long line, 1 match in it\)/.test(long) && long.includes('"DeleteTrail","who":"mällory"') && text.slice(at - 1).startsWith(/\[from character \d+\] (.{40})/.exec(long)[1]), 'A long line is shown around what was found: ' + long.slice(0, 200))
    const often = await grep('ListItems'); check(/899 matches in it, the first 5 shown/.test(often) && often.length < 2600, 'And says how often it holds it')
    await assert.rejects(grep('x', { include: '*.nope' }), /No files were searched/); await assert.rejects(grep('x('), /rejected/); done += 2
    // Nobody is asked for a search in the project. A file whose name says keys or passwords stays shut in it, and the result names it. Named by itself, such a file is asked for and then shown.
    const docx = (f, said) => require('node:child_process').execFileSync(path.join(root, 'runtime/python/python.exe'), ['-c', 'import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], "w") as z: z.writestr("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>" + sys.argv[2] + "</w:t></w:r></w:p></w:body></w:document>")', path.join(lab, f), said])
    put('safe/notes.txt', 'the door code is 4411\n'); put('safe/server.pem', 'door code 4411\n'); put('safe/.env', 'DOOR=4411\n'); put('safe/sub/My Passwords.txt', 'door 4411\n'); for (const f of ['passwords', 'server']) put(`safe/logs/${f}.log`, odd.join('\n') + '\n')
    docx('safe/letter.docx', 'The door code is 4411'); docx('safe/bank password.docx', 'Door code 4411')
    const unasked = { signal: new AbortController().signal, agent: {} }; require('../app/harmless.cjs').silent.add(unasked)
    const calmly = async (pattern, more) => { const a = { pattern, ...more }; return tools.grep.output.render(a, await tools.grep.execute(a, unasked))[0].text.replaceAll('\\', '/') }
    const shut = await calmly('4411', { path: 'safe' })
    check(/^Found 1 match\n\nsafe\/notes\.txt\nLine 1: /.test(shut) && /Inside documents:\n\nsafe\/letter\.docx\n/.test(shut) && !/(?:pem|Passwords\.txt|password\.docx)\n(?:Line|text)/.test(shut), 'A search that nobody was asked for opens no file whose name says keys or passwords: ' + shut)
    check(/Not searched, because the name says keys or passwords: [^\n]*\. If the request needs one of them, search that one file by its name\. The person is asked first\.$/.test(shut) && ['safe/server.pem', 'safe/sub/My Passwords.txt', 'safe/bank password.docx', 'safe/logs/passwords.log'].every((f) => shut.includes(f)), 'And names each of them: ' + shut.slice(-400))
    const dot = await calmly('4411', { path: 'safe', include: '*.env' }); check(/^No matches found\n\nNot searched, because the name says keys or passwords: safe\/\.env\. /.test(dot), 'Also when only such files are asked for: ' + dot)
    const rest = await calmly('logon|session', { path: 'safe/logs' }); check(/server\.log\nLine 433: /.test(rest) && !/passwords\.log\nLine/.test(rest), 'The lines that are unlike the rest come from no such file: ' + rest)
    check(!/because the name says/.test(await calmly('4411', { path: 'safe/notes.txt' })) && !/because the name says/.test(await calmly('192\\.0\\.2\\.11', { path: 'logs' })), 'Nothing is said where no such file lies')
    const open = await grep('4411', { path: 'safe' }); check(/safe\/server\.pem\nLine 1: /.test(open) && /safe\/sub\/My Passwords\.txt\nLine 1: /.test(open) && /safe\/bank password\.docx\ntext: /.test(open) && !/because the name says/.test(open), 'A search that the person allowed shows them: ' + open)
    slow = true; offer(1200); const late = await Promise.race([grep('192\\.0\\.2\\.10'), new Promise((r) => setTimeout(r, 15000, 'still waiting'))]); check(/^Found 1 match\n\nlogs\/b\.csv/.test(late) && /were not all searched: it took too long/.test(late), 'In a very large folder the plain result still comes in time: ' + late) }
  console.log(`First day checks: ${done} passed`)
})().catch((e) => { console.error(e.message); process.exit(1) })
