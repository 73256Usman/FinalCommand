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
  check(/not allow access to letter\.docx/.test(plain(fault('EPERM', 'Z:\\d\\letter.docx'))) && /antivirus/.test(plain(fault('EPERM', path.join(root, 'state', 'a')))) && plain(Error('This name is taken.')) === 'This name is taken.' && plain(Error('Error: Pick a folder.')) === 'Pick a folder.', 'Other faults in plain words')
  check(!/<script/i.test(stopped.page('<script>')), 'Its page runs nothing')
  // Windows shows the registered name of the app and never that of the program file.
  const { register, ID } = require('../app/notices.cjs'), calls = []
  register('C:\\x\\mark.png', (...a) => calls.push(a[1].join(' ')))
  check(calls.length === 2 && calls.every((c) => c.includes(ID)) && /DisplayName .*FinalCommand/.test(calls[0]) && /IconUri .*mark\.png/.test(calls[1]), 'Name and icon of messages')
  check(fs.existsSync(path.join(root, 'app', 'mark.png')) && read('app', 'host.cjs').includes("setAppUserModelId(require('./notices.cjs').ID)") && read('app', 'Launcher.cs').includes(ID) && read('setup', 'uninstall.ps1').includes(ID), 'The same name everywhere')
  const M = ['runtime', 'harness', 'node_modules', '@deepseek-ai']
  check((read(...M, 'dsh-tool-fs-search', 'lib', 'index.js').match(/"--glob-case-insensitive"/g) || []).length === 2 && read(...M, 'dsh-tool-pwsh', 'lib', 'index.js').includes('fcFileAccess.filePolicy(exec, standingPolicy)'), 'The changed tools are in place')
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
  const { Ahead, keep, pick, slow: slowPc } = require('../app/read-ahead.cjs'), home = path.join(base, 'home'); fs.mkdirSync(home)
  const head = (n, ctx) => ({ ctx, system: { role: 'system', content: 'rules ' + n }, tools: [{ type: 'function', function: { name: 't' + n } }], think: { enable_thinking: true } })
  check(keep(home, head(1, 8192)) && !keep(home, head(1, 8192)) && keep(home, head(2, 50000)), 'Only something new is written')
  check(pick(home, 9000).system.content === 'rules 1' && pick(home, 40000).system.content === 'rules 2', 'The size that fits')
  keep(home, head(3, 8200)); check(pick(home, 8192).system.content === 'rules 3', 'The newest text of a size')
  const asked = [], engine = { readyAt: 1, state: { loaded: true, ctx: 8192 }, json: (_r, body, signal) => new Promise((yes, no) => { asked.push(body); signal.addEventListener('abort', () => no(Error('stopped'))); if (!engine.waits) setTimeout(yes, 5) }) }
  const b = { engine, home, active: 0, abort: new AbortController() }, ahead = new Ahead(b)
  check((await ahead.look()) && asked[0].messages[0].content === 'rules 3' && asked[0].tools.length === 1 && asked[0].max_tokens === 1, 'Read ahead')
  check(!(await ahead.look()) && asked.length === 1, 'Only once'); ahead.again(); b.active = 1; check(!(await ahead.look()), 'Not during a job'); b.active = 0
  engine.waits = true; const half = ahead.look(); await later(5); ahead.pause(); check(!(await half), 'Interrupted'); engine.waits = false
  check((await ahead.look()) && asked.length === 3, 'It goes on afterwards'); engine.readyAt = 2; check(await ahead.look(), 'After a new start of the engine')
  engine.state.ctx = 900000; engine.readyAt = 3; check(!(await ahead.look()), 'Nothing that fits')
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
  // Without internet one look settles it, and the model hears it once.
  const { tell, NOTE } = require('../app/offline.cjs'), web = (...said) => [U('what is the weather in Oslo'), ...said.flatMap((t, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'w' + i, function: { name: 'web_fetch' } }] }, { role: 'tool', tool_call_id: 'w' + i, content: t }])]
  const dead = async () => false, alive = async (h) => h === 'github.com', lost = 'Error: web fetch failed: getaddrinfo ENOTFOUND www.bbc.com'
  const m1 = web(lost, lost), t1 = {}
  check((await tell(m1, t1, dead)) && m1[2].content.endsWith(NOTE) && m1[4].content === lost, 'Told once')
  let looked = 0; const again1 = web(lost, lost, lost); check((await tell(again1, t1, async () => { looked++; return true })) && !looked && again1[2].content.endsWith(NOTE), 'The same text in the same place in every step')
  const m2 = web(lost), t2 = {}; check(!(await tell(m2, t2, alive)) && m2[2].content === lost, 'Only this site is down')
  const m3 = web('Oslo: 4 degrees'); check(!(await tell(m3, {}, dead)) && m3[2].content === 'Oslo: 4 degrees', 'A page that came is left alone')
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
    memDb.heard('style:short', x)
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
  // A backup is a copy of every chat of its day. The question before deleting says so, where there is one.
  const { words } = require('../app/remove-chat.cjs')
  check(/gone for good/.test(words()) && !/backup/i.test(words()) && /gone for good[^]*backup[^]*still hold[^]*Storage and backup/i.test(words('chats-2026-12-01')), 'The question before deleting names the backups that still hold the chat')
  check(/hub\.confirm\('Delete “' \+ title \+ '”\?', words\(/.test(read('app', 'host.cjs')), 'And the window asks with these words')
  // The chat page has no codes for programmers either.
  const cards = fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js'), 'utf8')
  const pagePlain = new Function(cards.slice(cards.indexOf('const fcPlain='), cards.indexOf('exports.fcIcon=')) + 'return fcPlain')()
  check(/^The drive is full/.test(pagePlain('session/workspace-attach-failed: session "x": Error: ENOSPC: no space left on device, write')) && pagePlain('The model stopped. Send it again.') === 'The model stopped. Send it again.', 'A full drive is said in plain words on the page')
  // Finished work stays as it is.
  const { enough } = require('../app/enough.cjs'), page = (more = '') => [U('make a page'), { role: 'assistant', content: '', tool_calls: [] }, T('Running at http://localhost:4310/.\n\nWhat the check found:\n- No errors while loading.\n- Button "Add": works, the page changed' + more + '\n- On a phone: Nothing is wider than the screen.')]
  const edit = [{ function: { name: 'edit', arguments: '{}' } }]
  check(enough(page(), edit, 'Done! todo.html is running in the browser panel.'), 'Done and checked')
  check(!enough(page(), edit, 'The page is running. Now I will add dark mode.') && !enough(page(), edit, 'Created the page, but the title is missing.') && !enough(page(), edit, ''), 'More to do')
  check(!enough(page('\n- Button "Clear": fails with x is not defined'), edit, 'Done!') && !enough(page('\n- Button "Clear": pressed, nothing visible happened'), edit, 'Done!'), 'The check found something')
  check(!enough(page(), [{ function: { name: 'run_app' } }], 'Done!') && !enough([U('x'), T('Created file')], edit, 'Done!'), 'Other steps')
  console.log(`First day checks: ${done} passed`)
})().catch((e) => { console.error(e.message); process.exit(1) })
