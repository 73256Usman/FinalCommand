'use strict'
// What a chat changed in its files: found for every kind of tool, counted right, and safe to take back.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const base = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-changes-'))
process.env.DSH_HOME = path.join(base, 'home')
process.env.FC_KEEP = path.join(process.env.DSH_HOME, 'temp', 'undo', 'commands')
process.env.FC_KEEP_SCRIPT = path.join(__dirname, '../app/keep.ps1')
const c = require('../app/changes.cjs'), tools = require('../app/local-tools.cjs')
let count = 0
const pass = () => count++, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const folder = path.join(base, 'Projekt ü'), at = (n) => path.join(folder, n)
const put = (n, t) => { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), t) }
const get = (n) => (fs.existsSync(at(n)) ? fs.readFileSync(at(n), 'utf8') : null)
const names = (x) => Object.fromEntries(x.files.map((f) => [(f.place ? f.place + '/' : '') + f.name, f.kind + ' +' + f.added + ' -' + f.removed]))
// One tool call with the real steps before and after it.
const access = require('../app/file-access.cjs'), tool_ = new Map(), agents = new Map()
let after
require('../app/work-connectors.cjs').register(new Proxy({}, { get: (_, k) => (k === 'tools' ? { register: (t) => tool_.set(t.name, t) } : k === 'on' ? (n, f) => { if (n === 'tools/post-execute') after = f } : k === 'get' ? (n) => (n === 'agents' ? agents : undefined) : () => {}) }), (x) => x)
async function call(sid, name, args, fn, cwd = folder, header = {}) {
  const exec = { name, arguments: args, agent: { session: { id: sid, header: { cwd, ...header } } } }
  await wait(60); access.allow(exec)
  const value = await (fn || (() => tool_.get(name).execute(args, exec)))(exec)
  await after(exec, { content: [] }, async () => ({ kind: 'accept' })); await wait(60)
  return value
}
const tool = (sid, fn, file) => (file ? call(sid, 'edit', { file_path: at(file) }, fn) : call(sid, 'pwsh', { command: 'node make.js' }, fn))
// A folder of its own for every case below, and a command in the PowerShell of Windows as the app starts it.
const { spawnSync } = require('node:child_process'), shell = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
let cases = 0
async function room(files) {
  const dir = path.join(base, 'case ' + ++cases), sid = 'case' + cases, file = (n) => path.join(dir, n)
  for (const [n, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(file(n)), { recursive: true }); fs.writeFileSync(file(n), t); fs.utimesSync(file(n), new Date(2026, 1, 1), new Date(2026, 1, 1)) }
  await wait(120)
  const all = (d = dir) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : [[path.relative(dir, path.join(d, e.name)).replaceAll('\\', '/'), fs.readFileSync(path.join(d, e.name), 'latin1')]]))
  const ps = (command, who = sid) => call(who, 'pwsh', { command }, () => { const r = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `. '${process.env.FC_KEEP_SCRIPT}'; ${command}`], { cwd: dir, encoding: 'utf8', windowsHide: true, env: { ...process.env, FC_CHAT: who, TEMP: path.join(process.env.DSH_HOME, 'temp') } }); return r.stdout + r.stderr }, dir)
  const rows = (who = sid) => Object.fromEntries(c.list(who, dir).files.map((f) => [path.relative(dir, f.file).replaceAll('\\', '/'), f.kind + (f.back ? '' : ' no way back')]))
  const undoAll = (who = sid) => { for (const f of c.list(who, dir).files) if (f.back) c.undo(who, dir, f.file) }
  return { dir, sid, file, ps, rows, undoAll, all: () => Object.fromEntries(all()), list: () => c.list(sid, dir) }
}
const later = (n, t) => fs.appendFileSync(n, t)
// What a person must be able to rely on: a file of theirs is never taken for a new one, every loss is named, and Undo loses nothing.
async function promises() {
  let r, x
  // A program that saves through a second file and a rename gives an old file a new birthday.
  r = await room({ 'settings.json': 'mine', 'keep.txt': 'x' })
  await call(r.sid, 'pwsh', { command: 'node build.js' }, () => { fs.writeFileSync(r.file('s.tmp'), 'theirs'); fs.renameSync(r.file('s.tmp'), r.file('settings.json')); fs.writeFileSync(r.file('new.txt'), 'n') }, r.dir)
  assert.deepEqual(r.rows(), { 'settings.json': 'changed no way back', 'new.txt': 'new' }); r.undoAll(); assert.deepEqual(r.all(), { 'settings.json': 'theirs', 'keep.txt': 'x' }); pass()
  // Nor does a new name make an old file a new one. A file of the chat stays one.
  r = await room({ 'mine.docx': 'mine' }); await r.ps('Rename-Item mine.docx final.docx')
  await call(r.sid, 'pwsh', { command: 'node build.js' }, () => { fs.writeFileSync(r.file('s.tmp'), 'mine and more'); fs.renameSync(r.file('s.tmp'), r.file('final.docx')) }, r.dir); assert.deepEqual(r.rows(), { 'mine.docx': 'gone no way back', 'final.docx': 'changed no way back' })
  await call(r.sid, 'write', { file_path: r.file('draft.md') }, () => fs.writeFileSync(r.file('draft.md'), 'd'), r.dir); await r.ps('Rename-Item draft.md plan.md'); assert.equal(r.rows()['plan.md'], 'new'); assert.ok(!('draft.md' in r.rows())); pass()
  // What went away without a copy is named, also after a rename.
  r = await room({ 'a.docx': 'a', 'b.docx': 'b', 'sub/c.txt': 'c', 'old/d.txt': 'd', '~$a.docx': 'lock' })
  await r.ps("cmd /c del /q b.docx '~$a.docx'; cmd /c rmdir /s /q old; Rename-Item a.docx z.docx; [IO.File]::Delete([IO.Path]::GetFullPath('sub/c.txt'))")
  x = r.rows(); assert.equal(x['a.docx'], 'gone no way back'); assert.equal(x['old/d.txt'], 'gone no way back'); assert.equal(x['b.docx'], 'deleted'); assert.equal(x['sub/c.txt'], 'deleted'); assert.ok(!Object.keys(x).some((n) => /z\.docx/.test(n))); pass()
  // Remove-Item with a filter reaches into every folder.
  for (const command of ['Remove-Item sub -Recurse -Include *.log', 'Remove-Item * -Recurse -Include *.log -Force', 'del .\\* -Include *.log -Recurse']) {
    r = await room({ 'sub/c.log': 'c', 'sub/deep/d.log': 'd', 'sub/e.txt': 'e' }); const was = r.all()
    await r.ps(command); assert.deepEqual(Object.keys(r.all()), ['sub/e.txt'], command); assert.deepEqual(r.rows(), { 'sub/c.log': 'deleted', 'sub/deep/d.log': 'deleted' }, command); r.undoAll(); assert.deepEqual(r.all(), was, command)
  }
  pass()
  // Every usual way to write over a file leaves the old content behind.
  for (const command of ["(Get-Content a.txt) -replace 'one', 'two' | Set-Content a.txt", "'x' | Out-File a.txt", "'x' > a.txt", 'Clear-Content a.txt', "Add-Content -Path a.txt -Value 'x'", 'New-Item a.txt -ItemType File -Force', "[IO.File]::WriteAllText([IO.Path]::GetFullPath('a.txt'), 'x')", 'cmd /c "copy /y b.txt a.txt"', "Get-ChildItem a*.txt | ForEach-Object { Set-Content $_.FullName 'x' }", "Get-ChildItem a*.txt | Set-Content -Value 'x'", "Get-ChildItem a*.txt | ForEach-Object { [pscustomobject]@{ n = 1 } | Export-Csv $_.FullName -NoTypeInformation }", "cd sub; 'x' > ../a.txt; 'x' > c.txt"]) {
    r = await room({ 'a.txt': 'one\r\n', 'b.txt': 'other', 'sub/c.txt': 'c' }); const was = r.all(), said = await r.ps(command)
    assert.notDeepEqual(r.all(), was, command + said); assert.equal(r.rows()['a.txt'], 'changed', command + said); r.undoAll(); assert.deepEqual(r.all(), was, command)
  }
  pass()
  // The commands themselves do what they did before, and a file that the command makes needs no copy.
  r = await room({ 'a.txt': 'one' })
  assert.match(await r.ps("1..3 | Set-Content n.txt -Encoding UTF8; 4 | Add-Content n.txt; (Get-Content n.txt) -join ','; Set-Content n.txt -Value 'a','b' -PassThru | Measure-Object | ForEach-Object Count; try { Set-Content no/such/x.txt 1 -ErrorAction Stop } catch { 'caught' }; Set-Content a.txt 'w' -WhatIf; Get-Content a.txt; 'q' | Out-File n2.txt -Encoding ascii -NoNewline; (Get-Item n2.txt).Length"), /1,2,3,4\s+1\s+caught\s+[^]*one\s+1\s*$/)
  assert.deepEqual(r.rows(), { 'n.txt': 'new', 'n2.txt': 'new' }); pass()
  // One file that cannot be written does not end the rest of the command.
  r = await room({ 'a.txt': 'one', 'b.txt': 'b' }); fs.chmodSync(r.file('a.txt'), 0o444)
  assert.match(await r.ps("Set-Content a.txt 'x'; Set-Content b.txt 'x'; Get-Content b.txt | Set-Content b.txt; 'end'"), /end[^]*denied[^]*being\s+used/); fs.chmodSync(r.file('a.txt'), 0o666); assert.equal(r.all()['b.txt'], 'x\r\n'); pass()
  // A move onto a file loses neither of the two. Any other move copies nothing.
  r = await room({ 'final.txt': 'old', 'draft.txt': 'new', 'pic.jpg': 'p' }); x = r.all()
  const copies = tools.keptByCommands().length; await r.ps('Move-Item draft.txt final.txt -Force; New-Item -ItemType Directory pics | Out-Null; Get-ChildItem *.jpg | Move-Item -Destination pics -Force'); assert.equal(tools.keptByCommands().length, copies + 2)
  assert.deepEqual(r.rows(), { 'final.txt': 'changed', 'draft.txt': 'deleted', 'pic.jpg': 'gone no way back' }); r.undoAll(); assert.equal(r.all()['final.txt'] + r.all()['draft.txt'], 'oldnew'); pass()
  // The person works in the project while a question waits for an answer.
  r = await room({ 'budget.csv': '1' })
  for (const name of ['ask_user_question', 'exit_plan_mode']) await call(r.sid, name, {}, async () => { await wait(100); fs.writeFileSync(r.file('thesis.docx'), 'mine'); fs.writeFileSync(r.file('budget.csv'), '2') }, r.dir)
  assert.deepEqual(r.rows(), {}); pass()
  // Undo in the chat keeps what the person wrote since, and names the files before.
  r = await room({ 'letter.md': 'Dear Ann\n' })
  const undo = (args) => call(r.sid, 'workspace_undo', args, undefined, r.dir)
  await call(r.sid, 'edit', { file_path: r.file('letter.md') }, () => fs.writeFileSync(r.file('letter.md'), 'Dear Bob\n'), r.dir); later(r.file('letter.md'), 'my own page\n')
  await call(r.sid, 'write', { file_path: r.file('diary.md') }, () => fs.writeFileSync(r.file('diary.md'), 'day 1\n'), r.dir); later(r.file('diary.md'), 'three weeks\n')
  { let asked; const env = process.env.FINALCOMMAND_KEY; process.env.FINALCOMMAND_KEY = 'k'; const exec = { name: 'workspace_undo', arguments: { action: 'undo_last', steps: 2 }, agent: { session: { id: r.sid, header: { cwd: r.dir } } } }
    asked = access.gate({ get: () => undefined }, exec, { kind: 'allow' }).reason; if (env === undefined) delete process.env.FINALCOMMAND_KEY; else process.env.FINALCOMMAND_KEY = env; assert.match(asked, /^Undo the last changes\?[^]*diary\.md \(it was new, so it is removed\), letter\.md/) }
  x = await undo({ action: 'undo_last' }); assert.equal(fs.readFileSync(x.restored[0].replacedVersionKeptAt, 'utf8'), 'day 1\nthree weeks\n'); assert.ok(!fs.existsSync(r.file('diary.md')))
  x = await undo({ action: 'undo_last' }); assert.equal(x.restored[0].file, r.file('letter.md')); assert.equal(fs.readFileSync(r.file('letter.md'), 'utf8'), 'Dear Ann\n'); assert.match((await undo({ action: 'undo_last' })).error, /empty/)
  // The view knows that both are back, and offers to bring the newer text again. That stays so when it is opened anew.
  assert.deepEqual(r.rows(), {}); x = r.list().undone; assert.deepEqual(x.map((f) => [f.name, f.kind]), [['diary.md', 'new'], ['letter.md', 'changed']]); later(r.file('letter.md'), 'PS\n'); c.redo(r.sid, r.dir, x[1].id); assert.equal(fs.readFileSync(r.file('letter.md'), 'utf8'), 'Dear Bob\nmy own page\n')
  assert.ok(fs.readdirSync(tools.undoDir(r.sid)).some((n) => n.endsWith('.bak') && fs.readFileSync(path.join(tools.undoDir(r.sid), n), 'utf8') === 'Dear Ann\nPS\n'), 'Redo keeps what it replaces'); assert.deepEqual(r.rows(), { 'letter.md': 'changed' }); assert.equal(r.list().undone.length, 1); pass()
  // A bare name means the file of the open project.
  r = await room({ 'README.md': 'A0' }); const other = await room({ 'README.md': 'B0' })
  await r.ps("Set-Content README.md 'A1' -NoNewline"); await other.ps("Set-Content README.md 'B1' -NoNewline")
  x = await call(r.sid, 'workspace_undo', { action: 'list' }, undefined, r.dir); assert.deepEqual(x.entries.map((e) => e.file), [r.file('README.md')])
  await call(r.sid, 'workspace_undo', { action: 'undo_file', file: 'README.md' }, undefined, r.dir); assert.deepEqual([r.all(), other.all()], [{ 'README.md': 'A0' }, { 'README.md': 'B1' }])
  await call(r.sid, 'workspace_undo', { action: 'undo_file', file: other.file('README.md') }, undefined, r.dir); assert.deepEqual(other.all(), { 'README.md': 'B0' }); pass()
  // Two chats that work at the same time do not see the changes of each other, a command outside the project stays in the list.
  r = await room({ 'a.txt': 'a' }); const two = await room({ 'letter.docx': 'v1', 'n.csv': '1' })
  await call(r.sid, 'pwsh', { command: 'node long.js' }, async () => { await two.ps('Remove-Item letter.docx'); if (fs.existsSync(python)) await call(two.sid, 'run_python', { code: "open('n.csv','w').write('2')", change: true }, undefined, two.dir) }, r.dir)
  assert.deepEqual(r.list().files, []); assert.equal(two.rows()['letter.docx'], 'deleted'); if (fs.existsSync(python)) assert.equal(two.rows()['n.csv'], 'changed')
  await r.ps(`Remove-Item '${two.file('n.csv')}'`); assert.deepEqual(r.list().files.map((f) => f.name), ['n.csv']); pass()
  // A helper works for the chat that sent it. A copy of a chat is a chat of its own.
  r = await room({ 'plan.md': 'p' }); agents.set('helper', { session: { header: { origin: 'subagent', parentSession: r.sid } } })
  await call('helper2', 'edit', { file_path: r.file('plan.md') }, () => fs.writeFileSync(r.file('plan.md'), 'q'), r.dir, { origin: 'subagent', parentSession: 'helper' }); assert.deepEqual(r.rows(), { 'plan.md': 'changed' })
  await call('fork', 'edit', { file_path: r.file('plan.md') }, () => fs.writeFileSync(r.file('plan.md'), 'r'), r.dir, { parentSession: r.sid }); assert.deepEqual(r.rows('fork'), { 'plan.md': 'changed' }); pass()
  // A file that Git puts back for a helper is kept for that chat as well, so the helper can undo it.
  if (fs.existsSync(path.join(__dirname, '../runtime/git/cmd/git.exe'))) {
    const dev = require('../app/dev-workbench.cjs'), helper = (name, args) => call('helper2', name, args, undefined, r.dir, { origin: 'subagent', parentSession: 'helper' })
    r = await room({ 'plan.md': 'p' }); agents.get('helper').session.header.parentSession = r.sid
    await dev.gitOps({ action: 'init' }, r.dir); await dev.gitOps({ action: 'commit', message: 'one' }, r.dir); fs.writeFileSync(r.file('plan.md'), 'today')
    x = await helper('git_ops', { action: 'checkout', ref: 'HEAD', file: 'plan.md' }); assert.equal(fs.readFileSync(r.file('plan.md'), 'utf8'), 'p', JSON.stringify(x))
    x = await helper('workspace_undo', { action: 'undo_file', file: 'plan.md' }); assert.equal(fs.readFileSync(r.file('plan.md'), 'utf8'), 'today', JSON.stringify(x)); pass()
  }
  // Git in a command names no files, and still puts back or removes work that is not committed yet. That work comes back with Undo.
  if (fs.existsSync(path.join(__dirname, '../runtime/git/cmd/git.exe'))) {
    const bin = path.join(__dirname, '../runtime/git/cmd'), git = (...a) => assert.equal(spawnSync(path.join(bin, 'git.exe'), a, { cwd: r.dir, windowsHide: true }).status, 0, a.join(' '))
    const mine = () => Object.fromEntries(Object.entries(r.all()).filter(([n]) => !n.startsWith('.git/')))
    r = await room({ 'a.txt': 'a0\n', 'b.txt': 'b0\n', 'sub/c.txt': 'c0\n' })
    for (const a of [['init', '-q'], ['config', 'user.name', 't'], ['config', 'user.email', 't@example.invalid'], ['config', 'core.autocrlf', 'false'], ['add', '-A'], ['commit', '-q', '-m', 'one']]) git(...a)
    fs.writeFileSync(r.file('a.txt'), 'my work\n'); fs.writeFileSync(r.file('sub/c.txt'), 'my work too\n'); fs.writeFileSync(r.file('sub/fresh.txt'), 'not in git yet\n'); await wait(120)
    const was = mine()
    for (const command of ['git stash -u', 'git reset --hard', 'cd sub; git clean -fd', 'git -C sub restore c.txt']) {
      x = await r.ps(`$env:Path = '${bin};' + $env:Path; ${command}`)
      assert.notDeepEqual(mine(), was, command + ' ' + x); assert.ok(!Object.values(r.rows()).some((v) => /no way back/.test(v)), command + ' ' + JSON.stringify(r.rows()))
      r.undoAll(); assert.deepEqual(mine(), was, command); git('reset', '-q')
    }
    // The same when the command runs in a folder below the repository, as the tools ask the model to do it.
    const below = (command) => call(r.sid, 'pwsh', { command, workdir: 'sub' }, () => spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$env:Path = '${bin};' + $env:Path; . '${process.env.FC_KEEP_SCRIPT}'; ${command}`], { cwd: r.file('sub'), encoding: 'utf8', windowsHide: true, env: { ...process.env, FC_CHAT: r.sid, TEMP: path.join(process.env.DSH_HOME, 'temp') } }).stdout, r.dir)
    for (const command of ['git reset --hard', 'git checkout .']) { await below(command); assert.notDeepEqual(mine(), was, 'below: ' + command); r.undoAll(); assert.deepEqual(mine(), was, 'below: ' + command); git('reset', '-q') }
    // The words "git reset" in a text are no Git command, and Git is not asked for them.
    assert.equal(tools.keepNamed("Set-Content notes.txt 'remember: git reset is dangerous'", r.dir).size, 0)
    // Files that .gitignore names go with "git clean -fdx" too, and come back.
    fs.writeFileSync(r.file('.gitignore'), 'local.env\ncache/\n'); fs.writeFileSync(r.file('local.env'), 'KEY=1\n'); fs.mkdirSync(r.file('cache')); fs.writeFileSync(r.file('cache/k.db'), 'rows\n'); await wait(120)
    const full = mine(); await r.ps(`$env:Path = '${bin};' + $env:Path; git clean -fdx`); assert.ok(!('local.env' in mine()) && !('cache/k.db' in mine()), 'git clean -fdx'); r.undoAll(); assert.deepEqual(mine(), full, 'git clean -fdx')
    pass()
  }
  // The app does not look for files on another computer, which could be switched off.
  { const asked = [], stat = fs.statSync; fs.statSync = (f, ...more) => { asked.push(String(f)); return /^[\\/]{2}/.test(f) ? undefined : stat(f, ...more) }
    try { tools.keepNamed("cd '\\\\nas\\photos'; Set-Content a.txt x", r.dir) } finally { fs.statSync = stat } assert.ok(asked.some((f) => f === r.file('a.txt'))); assert.deepEqual(asked.filter((f) => /^[\\/]{2}/.test(f)), []); pass() }
  // Large files come back as well, and the list knows it.
  const big = Buffer.alloc(21 << 20, 1); r = await room({ 'talk.pptx': big, 'film.mov': big })
  await r.ps('[IO.File]::WriteAllBytes([IO.Path]::GetFullPath("talk.pptx"), [byte[]]::new(21MB)); Remove-Item film.mov'); assert.deepEqual(r.rows(), { 'talk.pptx': 'changed', 'film.mov': 'deleted' })
  r.undoAll(); assert.ok(fs.readFileSync(r.file('talk.pptx')).equals(big)); assert.deepEqual(r.rows(), {}); pass()
  // Without a copy there is a word about it, and copies that take room are named.
  r = await room({ 's1.avi': '', 's2.avi': '', 'huge.avi': '' }); for (const [n, size] of [['s1.avi', 60], ['s2.avi', 60], ['huge.avi', 501]]) fs.truncateSync(r.file(n), size * 1048576)
  x = await r.ps('$a = Remove-Item huge.avi; Remove-Item s*.avi; "out:$a"'); assert.match(x, /No copy was kept of huge\.avi[^]*larger than 500 MB/); assert.equal(x.match(/kept for 7 days/g)?.length, 1); assert.match(x, /out:\s*$/); assert.deepEqual(r.rows(), { 's1.avi': 'deleted', 's2.avi': 'deleted', 'huge.avi': 'gone no way back' }); pass()
  if (fs.existsSync(python)) {
    fs.writeFileSync(r.file('huge.avi'), ''); fs.truncateSync(r.file('huge.avi'), 501 << 20); x = await tools.runPython({ code: "import os\nos.remove('huge.avi')", cwd: r.dir, chat: r.sid }); assert.equal(x.exitCode, 0); assert.match(x.stderr, /No copy was kept of huge\.avi/); pass()
  }
  for (const e of tools.keptByCommands()) if (fs.statSync(e.backupFile).size > 1 << 20) fs.unlinkSync(e.backupFile)
  // One file that cannot be written is named in plain words, the others go back, and nothing looks undone that is not.
  r = await room({ 'a.txt': 'a', 'b.txt': 'b' }); await r.ps("Set-Content a.txt x; Set-Content b.txt x"); fs.chmodSync(r.file('a.txt'), 0o444)
  assert.throws(() => c.undo(r.sid, r.dir, r.file('a.txt')), /^Error: a\.txt is open in another program or write-protected\. Close it there and try again\.$/); assert.deepEqual(r.list().undone, []); assert.equal(r.rows()['a.txt'], 'changed'); fs.chmodSync(r.file('a.txt'), 0o666); pass()
  await view()
}
// The view behind the button, with as much of a window as it needs.
async function view() {
  const node = () => ({ dataset: {}, children: [], textContent: '', innerHTML: '', onclick: null, classList: { toggle() {}, contains: () => true }, setAttribute() {}, isConnected: true, querySelector() { return (this.part ||= node()) }, append(...n) { this.children.push(...n) }, replaceChildren(...n) { this.children = n } })
  const parts = {}, $ = (id) => (parts[id] ||= node()), said = [], did = [], window = {}
  const f = (name, kind, back = true, more = {}) => ({ file: name, name, place: '', kind, back, added: 0, removed: 0, ...more })
  let list = { files: [f('a.txt', 'changed'), f('n.txt', 'new'), f('b.txt', 'changed'), f('g.txt', 'gone', false)], undone: [], more: 0, added: 0, removed: 0 }
  const api = { changes: async (op, x) => { if (op === 'list') return list; if (op === 'undo') { if (x === 'a.txt') throw Error('a.txt is open in another program or write-protected. Close it there and try again.'); did.push(x); return { id: 'u' + x } } if (op === 'redo') did.push('redo ' + x); return { rows: [] } } }
  const btn = (title, _, fn) => Object.assign(node(), { textContent: title, onclick: fn }), press = async (t) => { const b = [...$('actions').children, ...$('chHead').children].find((n) => n.textContent === t); assert.ok(b, t); await b.onclick(); await wait(5) }
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../app/changes.js'), 'utf8'), { window, document: { hidden: false }, api, $, btn, el: node, esc: String, err: (e) => e.message, modal() {}, hide() {}, toast: (t) => said.push(t), setInterval, clearInterval, Map, Promise })
  await window.openChanges(); await press('Undo all'); assert.deepEqual(did, []); assert.match($('actions').children[0].textContent, /also removes 1 file that came during this chat: n\.txt\./); await press('Cancel')
  await press('Undo all'); await press('Keep these files'); assert.deepEqual(did, ['b.txt']); assert.match(said.pop(), /1 file put back as before\. a\.txt: is open in another program/)
  await press('Undo'); assert.equal(did.length, 1); assert.match(said.pop(), /^a\.txt: is open/); pass()
  // Opened anew, what was undone is still there with its Redo. Only the rows that are shown can be spoken for.
  list = { files: [], undone: [f('b.txt', 'changed', true, { id: 'ub' })], more: 0, added: 0, removed: 0 }; await window.openChanges(); assert.match($('chSum').innerHTML, /Everything is as it was before/); await press('Redo'); assert.equal(did.pop(), 'redo ub')
  list = { files: [], undone: [f('b.txt', 'changed', true, { id: 'ub' })], more: 200, added: 0, removed: 0 }; await window.openChanges(); assert.doesNotMatch($('chSum').innerHTML, /Everything/); assert.match($('chSum').innerHTML, /200 more files are changed/); pass()
}
const python = path.join(__dirname, '../runtime/python/python.exe')
;(async () => {
  put('report.md', 'one\ntwo\nthree\nfour\n'); put('old/data.csv', 'a,b\r\n1,2\r\n'); put('mine.txt', 'not touched'); put('photo.png', Buffer.from([137, 80, 0, 1, 2]))
  assert.deepEqual(c.list('s1', folder), { files: [], undone: [], added: 0, removed: 0, more: 0 }); assert.deepEqual(c.list('', folder).files, []); pass()
  // An edit counts from the first original, however often the file changes after that.
  await tool('s1', () => put('report.md', 'one\n2\nthree\nfour\n'), 'report.md')
  await tool('s1', () => put('report.md', 'one\n2\nthree\nfour\nfive\nsix\n'), 'report.md')
  assert.deepEqual(names(c.list('s1', folder)), { 'report.md': 'changed +3 -1' }); pass()
  // Files that a command makes have no copy of their own. A file the person saves between two tools is not counted.
  await wait(1600); put('mine.txt', 'my own work'); await wait(100)
  await tool('s1', () => { put('src/new.py', 'a = 1\nb = 2'); put('node_modules/x/i.js', 'x'); put('chart.png', Buffer.from([1, 0, 2])) })
  let x = c.list('s1', folder); assert.deepEqual(names(x), { 'report.md': 'changed +3 -1', 'src/new.py': 'new +2 -0', 'chart.png': 'new +0 -0' }); assert.deepEqual([x.added, x.removed], [5, 1]); pass()
  assert.deepEqual(c.list('other', folder).files, []); pass()
  // Real programs: a script and a command that change, make and delete files.
  if (fs.existsSync(python)) {
    await call('s1', 'run_python', { code: "import os\nopen('old/data.csv','a').write('3,4\\n')\nopen('made.txt','w').write('x\\ny\\nz\\n')\nos.remove('photo.png')", change: true }); await wait(120)
    x = names(c.list('s1', folder)); assert.equal(x['old/data.csv'], 'changed +1 -0'); assert.equal(x['made.txt'], 'new +3 -0'); assert.equal(x['photo.png'], 'deleted +0 -0'); pass()
    c.undo('s1', folder, at('photo.png')); assert.deepEqual([...fs.readFileSync(at('photo.png'))], [137, 80, 0, 1, 2]); pass()
  }
  // Files that several threads, several processes or compiled code change, and databases. Each one is named and can be brought back.
  if (fs.existsSync(python)) {
    const many = path.join(base, 'many'), run = (code, more = {}) => tools.runPython({ code, cwd: many, timeoutMs: 60000, ...more }), lie = (n) => path.join(many, n)
    const fill = (n, count) => { fs.mkdirSync(many, { recursive: true }); for (let i = 0; i < count; i++) fs.writeFileSync(lie(n + i + '.txt'), 'original ' + i) }
    const ways = (part) => new Set(tools.keptByCommands().filter((e) => e.file.startsWith(lie(part))).map((e) => e.file)).size, said = (r) => (r.fileChanges || []).join('\n')
    fill('t', 30); let r = await run("from concurrent.futures import ThreadPoolExecutor\nfrom pathlib import Path\nwith ThreadPoolExecutor(8) as ex: list(ex.map(lambda p: p.write_text('new'), list(Path('.').glob('t*.txt'))))")
    assert.equal(r.exitCode, 0, r.stderr); assert.equal(ways('t'), 30, 'copies of threads'); assert.equal(r.fileChanges.length, 30, 'report of threads'); pass()
    fill('p', 100); r = await run("from multiprocessing import Pool\nfrom pathlib import Path\ndef go(p):\n    p.write_text('new')\n    Path('made_' + p.name).write_text('x')\nif __name__ == '__main__':\n    with Pool(4) as pool: pool.map(go, sorted(Path('.').glob('p*.txt')), 1)")
    assert.equal(r.exitCode, 0, r.stderr); assert.equal(ways('p'), 100, 'copies of processes'); assert.match(said(r), /changed p0\.txt[^]*and 160 more/); assert.match(said(await run("import subprocess, sys\nopen('make.py', 'w').write(\"open('by_other.txt', 'w').write('x')\")\nsubprocess.run([sys.executable, 'make.py'])")), /created by_other\.txt/); pass()
    r = await run("import time, os\nopen('early.txt', 'w').write('x'); open('t1.txt', 'w').write('y'); os.remove('t2.txt')\ntime.sleep(30)", { timeoutMs: 3000 })
    assert.equal(r.timedOut, true); assert.match(said(r), /created early\.txt/); assert.match(said(r), /changed t1\.txt/); assert.equal(fs.readFileSync(lie('t2.txt'), 'utf8'), 'new'); pass()
    // SQLite opens its file by itself. Only reading in it is no change, and leaves no copy behind.
    r = await run("import sqlite3\nc = sqlite3.connect('shop.db'); c.execute('create table p(n, price)'); c.executemany('insert into p values(?, ?)', [('a', 1), ('b', 2)]); c.commit()"); assert.match(said(r), /created shop\.db/)
    r = await run("import sqlite3\nprint(sqlite3.connect('shop.db').execute('select count(*) from p').fetchone())"); assert.equal(said(r), ''); assert.equal(ways('shop.db'), 0)
    r = await run("import sqlite3\nfrom pathlib import Path\nc = sqlite3.connect(Path('shop.db').resolve().as_uri() + '?mode=rwc', uri=True); c.execute('delete from p'); c.commit(); sqlite3.connect(':memory:')"); assert.equal(r.exitCode, 0, r.stderr); assert.match(said(r), /^changed shop\.db$/)
    tools.workspaceUndo('s2', { action: 'undo_file', file: lie('shop.db') }); assert.match((await run("import sqlite3\nprint(sqlite3.connect('file:shop.db?mode=ro', uri=True).execute('select count(*) from p').fetchone())")).stdout, /\(2,\)/); pass()
    // Rows that another program committed can still stand in the -wal file. They belong to the copy, and undo must not mix old and new.
    const wal = "import sqlite3, os\nc = sqlite3.connect('wal.db'); c.execute('pragma journal_mode=wal'); c.execute('create table p(n)'); c.commit(); c.execute('pragma wal_checkpoint(truncate)'); c.execute('insert into p values(1)'); c.commit(); os._exit(0)"
    const rows = async () => (await run("import sqlite3\nprint(sqlite3.connect('file:wal.db?mode=ro', uri=True).execute('select count(*) from p').fetchone())")).stdout.trim()
    await run(wal); r = await run("import sqlite3, os\nc = sqlite3.connect('wal.db'); c.execute('delete from p'); c.commit(); os._exit(0)")
    assert.match(said(r), /changed wal\.db/); assert.equal(await rows(), '(0,)'); tools.workspaceUndo('s2', { action: 'undo_file', file: lie('wal.db') }); assert.equal(await rows(), '(1,)')
    // Undo keeps the rows that it takes out of the -wal file, so they can be brought again.
    await run("import sqlite3, os\nc = sqlite3.connect('wal.db'); c.execute('pragma journal_mode=wal'); c.execute('insert into p values(2)'); c.commit(); os._exit(0)"); assert.equal(await rows(), '(2,)')
    x = tools.putBack('s3', { file: lie('wal.db'), existed: true, backupFile: tools.loadUndoStack('s2').find((e) => e.file === lie('wal.db') && e.undone).backupFile }); assert.equal(await rows(), '(1,)'); tools.putBack('s3', x); assert.equal(await rows(), '(2,)'); fs.copyFileSync(x.backupFile, lie('wal.db')); for (const n of ['-wal', '-shm']) fs.rmSync(lie('wal.db' + n), { force: true }); await run("import sqlite3\nc = sqlite3.connect('wal.db'); c.execute('delete from p'); c.execute('insert into p values(1)'); c.commit()")
    r = await run("import sqlite3, glob\nc = sqlite3.connect(glob.glob('wa*.db')[0]); print(c.execute('select count(*) from p').fetchone()); c.close()\nprint({}['x'])"); assert.equal(r.exitCode, 1); assert.equal(await rows(), '(1,)'); pass()
    // Only reading beside another program that has the database open is no change.
    await run(wal.replace(/wal\.db/g, 'open.db')); r = await run("import sqlite3\na = sqlite3.connect('file:open.db?mode=ro', uri=True); a.execute('select * from p').fetchone()\nc = sqlite3.connect('open.db'); print(c.execute('select count(*) from p').fetchone()); c.close()"); assert.equal(r.stdout.trim(), '(1,)'); assert.equal(said(r), '')
    // Nor does the copy wait for a program that keeps its database for itself.
    const holder = require('node:child_process').spawn(python, ['-c', "import sqlite3, time\nc = sqlite3.connect('held.db'); c.execute('pragma locking_mode=exclusive'); c.execute('pragma journal_mode=wal'); c.execute('create table p(n)'); c.commit(); print('ready', flush=True); time.sleep(30)"], { cwd: many, windowsHide: true })
    await new Promise((go) => holder.stdout.once('data', go)); r = await run("import sqlite3\nsqlite3.connect('held.db', timeout=1)", { timeoutMs: 10000 }); holder.kill(); assert.equal(r.timedOut, false, 'waits for a held database'); pass()
    // A file that was moved and then written still has its old content somewhere.
    fs.writeFileSync(lie('from.csv'), 'a\n7\n'); await run("import glob, os\nos.rename(glob.glob('from*')[0], 'to.csv')\nopen('to.csv', 'w').write('new')")
    tools.workspaceUndo('s2', { action: 'undo_file', file: lie('to.csv') }); assert.equal(fs.readFileSync(lie('to.csv'), 'utf8'), 'a\n7\n'); pass()
    const spare = path.join(process.env.DSH_HOME, 'temp', 'unfinished'), long = path.join(spare, Date.now() - 9 * 86400000 + '-a.txt'), late = path.join(spare, Date.now() + '-b.txt')
    fs.mkdirSync(spare, { recursive: true }); for (const f of [long, late]) fs.writeFileSync(f, 'x')
    tools.tidyKept(); assert.deepEqual([fs.existsSync(long), fs.existsSync(late)], [false, true]); pass()
    // Compiled code and other programs open files past Python.
    fs.writeFileSync(lie('own.csv'), 'a\n1\n'); fs.writeFileSync(lie('gone.csv'), 'a\n2\n'); fs.writeFileSync(lie('Schläuche.csv'), 'a\n3\n')
    r = await run("import duckdb, subprocess\nduckdb.sql(\"copy (select 5 as b) to 'own.csv'\")\nsubprocess.run('del gone.csv Schläuche.csv', shell=True)"); assert.match(said(r), /deleted Schläuche\.csv/); assert.equal(r.exitCode, 0, r.stderr); assert.match(said(r), /changed own\.csv/); assert.match(said(r), /deleted gone\.csv/)
    for (const f of ['own.csv', 'gone.csv']) tools.workspaceUndo('s2', { action: 'undo_file', file: lie(f) }); assert.equal(fs.readFileSync(lie('own.csv'), 'utf8') + fs.readFileSync(lie('gone.csv'), 'utf8'), 'a\n1\na\n2\n'); pass()
    // A file that the script never closed is complete before anyone looks at it.
    r = await run("import json\nf = open('open.csv', 'w'); f.write('n,v\\n')\nfor i in range(2000): f.write(f'{i},{i}\\n')\ng = open('open.json', 'w'); json.dump([1, 2, 3], g)"); assert.match(said(r), /open\.csv \(2000 rows/); assert.match(said(r), /open\.json \(3 entries/); pass()
    // A large workbook is not loaded a second time only to describe it.
    r = await run("import openpyxl, os\nw = openpyxl.Workbook(); w.active.title = 'Big'\nfor i in range(1000): w.active.append([i, os.urandom(1500).hex()])\nw.save('big.xlsx')"); assert.match(said(r), /big\.xlsx \(large, with the sheets: Big\)/); pass()
  }
  // The lines, with a little around them.
  let d = c.detail('s1', folder, at('report.md')); assert.deepEqual(d.rows.map((r) => r[0] + r[3]), [' one', '-two', '+2', ' three', ' four', '+five', '+six']); assert.deepEqual(d.rows[2].slice(1, 3), [0, 2]); pass()
  put('long.txt', Array.from({ length: 500 }, (_, i) => 'row ' + i).join('\n')); await wait(1600)
  await tool('s1', () => put('long.txt', get('long.txt').replace('row 250', 'row X')), 'long.txt'); d = c.detail('s1', folder, at('long.txt')); assert.deepEqual([d.rows.length, d.rows[0], d.rows.at(-1)], [10, ['…', 0, 0, 247], ['…', 0, 0, 246]]); assert.deepEqual([d.added, d.removed], [1, 1]); pass()
  assert.equal(c.detail('s1', folder, at('chart.png')).plain, false); assert.throws(() => c.detail('s1', folder, at('mine.txt')), /not changed in this chat/); pass()
  // Undo and Redo, for a changed file and for a new one. Nothing is lost on the way.
  const now = get('report.md'); let u = c.undo('s1', folder, at('report.md')); assert.equal(get('report.md'), 'one\ntwo\nthree\nfour\n'); assert.ok(!names(c.list('s1', folder))['report.md']); c.redo('s1', folder, u.id); assert.equal(get('report.md'), now); assert.equal(names(c.list('s1', folder))['report.md'], 'changed +3 -1'); pass()
  u = c.undo('s1', folder, at('src/new.py')); assert.equal(get('src/new.py'), null); assert.ok(!names(c.list('s1', folder))['src/new.py']); c.redo('s1', folder, u.id); assert.equal(get('src/new.py'), 'a = 1\nb = 2'); assert.equal(names(c.list('s1', folder))['src/new.py'], 'new +2 -0'); assert.throws(() => c.redo('s1', folder, 'nope'), /no longer here/); pass()
  assert.throws(() => c.undo('s1', folder, at('mine.txt')), /not changed/); assert.equal(get('mine.txt'), 'my own work'); pass()
  // The first original survives a very long chat.
  put('big.txt', 'start\n'); await wait(1600)
  for (let i = 0; i < 130; i++) { const o = tools.captureOriginal('edit', at('big.txt')); put('big.txt', 'start\n' + i + '\n'); tools.saveUndo('s1', o) }
  c.undo('s1', folder, at('big.txt')); assert.equal(get('big.txt'), 'start\n'); pass()
  // After a large Undo every file can be brought again, not only the last hundred.
  { const dir = path.join(base, 'again'), made = Array.from({ length: 110 }, (_, i) => path.join(dir, `f${i}.txt`)); fs.mkdirSync(dir)
    for (const f of made) { tools.storeOriginal('again', { tool: 'write', file: f, data: null }); fs.writeFileSync(f, 'x') }
    const ids = made.map((f) => c.undo('again', dir, f).id); assert.equal(fs.readdirSync(dir).length, 0); assert.equal(c.list('again', dir).undone.length, 110)
    assert.equal(ids.filter((id) => { try { c.redo('again', dir, id) } catch { return true } }).length, 0, 'files that Redo could not bring again'); assert.equal(fs.readdirSync(dir).length, 110); pass() }
  // A Redo that fails once, because the file is open elsewhere, works at the next try, also after a large Undo.
  { const dir = path.join(base, 'twice'), made = Array.from({ length: 110 }, (_, i) => path.join(dir, `g${i}.txt`)); fs.mkdirSync(dir)
    for (const f of made) { fs.writeFileSync(f, 'old'); tools.storeOriginal('twice', { tool: 'write', file: f, data: f }); fs.writeFileSync(f, 'new') }
    const ids = made.map((f) => c.undo('twice', dir, f).id); fs.chmodSync(made[0], 0o444)
    assert.throws(() => c.redo('twice', dir, ids[0]), /write-protected/); fs.chmodSync(made[0], 0o666)
    c.redo('twice', dir, ids[0]); assert.equal(fs.readFileSync(made[0], 'utf8'), 'new'); pass() }
  // Copies that nothing names any more go. Everything that undo and the list of changes need stays.
  { const dir = tools.undoDir('s1'), stack = tools.loadUndoStack('s1'), named = new Set(stack.map((e) => path.basename(e.backupFile))), baks = (d = dir) => fs.readdirSync(d).filter((n) => n.endsWith('.bak')), age = (f, days) => fs.utimesSync(f, new Date(), new Date(Date.now() - days * 864e5)), temp = path.join(process.env.DSH_HOME, 'temp')
    const loose = baks().filter((n) => !named.has(n)); assert.ok(loose.length > 20, String(loose.length)); for (const n of baks()) age(path.join(dir, n), 60); age(path.join(dir, loose[0]), 0)
    // On another PC the drive has another letter.
    fs.writeFileSync(path.join(dir, 'stack.json'), JSON.stringify(stack.map((e) => ({ ...e, backupFile: e.backupFile && 'Q' + e.backupFile.slice(1) }))))
    const lost = tools.undoDir('no-list'); fs.writeFileSync(path.join(lost, '1.bak'), 'x'); fs.writeFileSync(path.join(lost, 'stack.json'), '{'); age(path.join(lost, '1.bak'), 60)
    const aside = ['spill/a.txt', 'spill/b.txt', 'requests/a.txt', 'requests/parts/a.txt'].map((n) => path.join(temp, n)); for (const f of aside) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); age(f, f.endsWith('b.txt') ? 20 : 40) }
    tools.tidyKept(); assert.deepEqual(baks().sort(), [...named, loose[0]].filter(Boolean).sort()); assert.deepEqual(baks(lost), ['1.bak']); assert.deepEqual(aside.map((f) => fs.existsSync(f)), [false, true, false, false])
    fs.writeFileSync(path.join(dir, 'stack.json'), JSON.stringify(stack)); pass() }
  // The text of a document that was read goes after the 30 days that the question before deleting a chat names.
  { const kept = path.join(process.env.DSH_HOME, 'cache', 'documents'), files = ['old.json', 'old.eml.txt', 'new.json'].map((n) => path.join(kept, n)); fs.mkdirSync(kept, { recursive: true })
    for (const f of files) { fs.writeFileSync(f, 'x'); const at = new Date(Date.now() - (f.includes('old') ? 31 : 29) * 864e5); fs.utimesSync(f, at, at) }
    tools.tidyKept(); assert.deepEqual(files.map((f) => fs.existsSync(f)), [false, false, true]); pass() }
  // Only other line ends are no change. A huge rewrite still gets an answer in time.
  put('ends.txt', 'a\nb\n'); await wait(1600); await tool('s1', () => put('ends.txt', 'a\r\nb\r\n'), 'ends.txt'); assert.ok(!names(c.list('s1', folder))['ends.txt']); pass()
  put('huge.txt', Array.from({ length: 30000 }, (_, i) => 'a' + i).join('\n')); await wait(1600); await tool('s1', () => put('huge.txt', Array.from({ length: 30000 }, (_, i) => 'b' + i * 7).join('\n')), 'huge.txt')
  let t = Date.now(); assert.equal(names(c.list('s1', folder))['huge.txt'], 'changed +30000 -30000'); assert.ok(Date.now() - t < 4000); t = Date.now(); c.list('s1', folder); assert.ok(Date.now() - t < 400, 'the second look is quick'); pass()
  // The same through the helper beside the app, with its errors in plain words.
  assert.deepEqual(names(await c.ask('list', 's1', folder)), names(c.list('s1', folder))); await assert.rejects(c.ask('undo', 's1', folder, at('mine.txt')), /not changed in this chat/); pass()
  // The window after Undo and Redo: the list of the chat no longer names the file, the window still does.
  { const parts = new Map(), make = () => { const n = { dataset: {}, children: [], classList: { toggle() {} }, isConnected: true, setAttribute() {}, append: (...x) => n.children.push(...x), replaceChildren: (...x) => (n.children = x), querySelector: (q) => (n[q] ||= make()) }; return n }
    const $ = (id) => { if (!parts.has(id)) parts.set(id, make()); return parts.get(id) }, win = {}, file = { file: 'C:\\a.txt', name: 'a.txt', place: '', kind: 'new', added: 2, removed: 0, back: true }; let there = true
    $('splash').classList.contains = () => true
    const api = { changes: async (op) => { if (op === 'undo') { there = false; return { id: 'u1' } } if (op === 'redo') there = true; return op === 'list' ? { files: there ? [file] : [], added: there ? 2 : 0, removed: 0 } : { plain: true, rows: [['+', 0, 1, 'first line']] } } }
    new Function('window', '$', 'api', 'esc', 'err', 'modal', 'btn', 'hide', 'toast', 'el', fs.readFileSync(path.join(__dirname, '../app/changes.js'), 'utf8'))(win, $, api, String, String, () => {}, (label, _s, run) => ({ label, run }), () => {}, assert.fail, make)
    const press = async (label) => { const b = $('chHead').children.findLast((x) => x.label === label); assert.ok(b, label + ' is offered'); $('chHead').children = []; await b.run(); await wait(20) }
    await win.openChanges(); await wait(20); assert.match($('chBody').innerHTML, /first line/); await press('Undo'); assert.match($('chBody').innerHTML, /gone again/); await press('Redo'); assert.match($('chBody').innerHTML, /first line/); await press('Undo'); pass() }
  await promises()
  console.log(`Changes: ${count} checks passed`)
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); process.exit() })
