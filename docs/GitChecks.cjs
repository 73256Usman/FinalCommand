'use strict'
// All writes use a new disposable repository. Transport is substituted only here.
// No account, token, remote host or user checkout is used.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { promisify } = require('node:util'),
  exec = promisify(require('node:child_process').execFile)
const { EventEmitter } = require('node:events')
const { GitHub, slug, parseStatus, testRef } = require('../app/github.cjs')
const { Login, environment, runGit } = require('../app/git-runtime.cjs')
const { accept } = require('../app/connections.cjs')
const devices = require('../app/device-accounts.cjs')
const dir = path.resolve(__dirname, '../data/temp')
fs.mkdirSync(dir, { recursive: true })
const root = fs.mkdtempSync(path.join(dir, 'git-test-'))
const repo = path.join(root, 'case with spaces'),
  bare = path.join(root, 'central.git'),
  gitExe = path.resolve(__dirname, '../runtime/git/cmd/git.exe')
const remote = 'https://github.com/sample/not-real.git'
const env = {
  ...environment(),
  GIT_CONFIG_GLOBAL: path.join(root, 'test-global'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: 'file',
  GIT_AUTHOR_NAME: 'QA Fixture',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'QA Fixture',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
}
let n = 0
function ok(value, label) {
  assert.ok(value, label)
  console.log('PASS  ' + label)
  n++
}
async function denied(fn, match, label) {
  await assert.rejects(fn, match)
  ok(true, label)
}
async function git(cwd, args, opts = {}) {
  const a = args.map((v) => (v === remote && args[0] !== 'remote' && !args.includes('--get-url') ? bare : v))
  if (args[0] === 'push') {
    assert.ok(!a.some((v) => /force|mirror|^(\+|-f$)/.test(v)))
    assert.ok(a.includes(bare) && a.at(-1).match(/^[0-9a-f]+:refs\/heads\//))
  }
  try {
    return (await exec(gitExe, a, { cwd, env, windowsHide: true, timeout: 10000 })).stdout
  } catch (e) {
    if (opts.allow?.includes(e.code)) return e.stdout
    throw Error(e.stderr)
  }
}
// A project folder can come from anywhere, with a .git folder of its own. What its settings name must not start.
async function brought() {
  const mark = path.join(root, 'ran.txt'), ran = () => fs.existsSync(mark) && (fs.rmSync(mark), true)
  const raw = (cwd, ...a) => exec(gitExe, ['-c', 'user.name=QA', '-c', 'user.email=qa@example.invalid', '-c', 'advice.addEmbeddedRepo=false', ...a], { cwd, env: environment(), windowsHide: true })
  const fresh = async (...at) => {
    const d = path.join(root, ...at)
    fs.mkdirSync(d)
    await raw(d, 'init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(d, 'notes.txt'), 'hello\n')
    fs.writeFileSync(path.join(d, '.gitattributes'), '*.txt filter=x\n')
    await raw(d, 'add', '.')
    await raw(d, 'commit', '-q', '-m', 'first')
    return d
  }
  const program = (d) => fs.appendFileSync(path.join(d, '.git', 'config'), `[filter "x"]\n\tclean = "echo ran > '${mark.replaceAll('\\', '/')}'; cat"\n`)
  // The same content with a new time, as after unpacking: Git reads such a file again.
  const touched = (d) => fs.utimesSync(path.join(d, 'notes.txt'), new Date(Date.now() + 9000), new Date(Date.now() + 9000))
  const look = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']

  const usual = await fresh('usual')
  await raw(usual, 'config', 'user.name', 'QA')
  await raw(usual, 'remote', 'add', 'origin', remote)
  await raw(usual, 'config', 'core.worktree', usual)
  touched(usual)
  ok((await runGit(usual, look)) === '', 'A folder with the usual Git settings works as before')

  const own = await fresh('own')
  program(own)
  touched(own)
  await denied(() => runGit(own, look), /Git was not started[^]*filter\.x\.clean/, 'Git is not started where the settings of a folder name a program')
  ok(!ran(), 'That program did not run')

  const hooks = await fresh('hooks')
  fs.writeFileSync(path.join(hooks, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\necho ran > '${mark.replaceAll('\\', '/')}'\n`)
  fs.writeFileSync(path.join(hooks, 'notes.txt'), 'changed\n')
  await runGit(hooks, ['-c', 'user.name=QA', '-c', 'user.email=qa@example.invalid', 'commit', '-q', '-a', '-m', 'second'])
  ok(!ran() && (await raw(hooks, 'log', '--oneline')).stdout.trim().split('\n').length === 2, 'A commit does not start the hooks that a folder brings')

  const outer = await fresh('outer'), lib = await fresh('outer', 'lib')
  await raw(outer, 'add', '.')
  await raw(outer, 'commit', '-q', '-m', 'with lib')
  touched(lib)
  ok((await runGit(outer, look)) === '', 'A repository inside with the usual settings is no obstacle')
  program(lib)
  touched(lib)
  for (const args of [look, ['add', '-A'], ['diff', '--stat']])
    await denied(() => runGit(outer, args), /repository inside it at "lib"[^]*filter\.x\.clean/, `Nor where a repository inside the folder names one (${args[0]})`)
  ok(!ran(), 'That program did not run either')

  // Git keeps a submodule under .git/modules and names the place of its files in the settings there.
  const kept = (d, to, tree) => { fs.renameSync(path.join(d, '.git'), to); fs.writeFileSync(path.join(d, '.git'), 'gitdir: ' + path.relative(d, to).replaceAll('\\', '/') + '\n'); return raw(d, 'config', 'core.worktree', tree) }
  const real = await fresh('real'), part = await fresh('real', 'part')
  await raw(real, 'add', '.')
  await raw(real, 'commit', '-q', '-m', 'with part')
  fs.mkdirSync(path.join(real, '.git', 'modules'))
  await kept(part, path.join(real, '.git', 'modules', 'part'), '../../../part')
  fs.mkdirSync(path.join(part, 'src'))
  touched(part)
  ok((await runGit(real, look)) === '' && (await runGit(path.join(part, 'src'), look)) === '', 'Nor is a submodule as Git itself lays it out, opened at any depth')
  // The same layout, used to lead Git past the first repository inside to a second one that names a program.
  const chain = await fresh('chain')
  fs.mkdirSync(path.join(chain, 'lib'))
  const w = await fresh('chain', 'lib', 'w'), deep = await fresh('chain', 'lib', 'w', 'deep')
  await raw(w, 'add', '.')
  await raw(w, 'commit', '-q', '-m', 'with deep')
  await kept(w, path.join(chain, 'lib', '.git'), '../w')
  await raw(chain, 'add', '.')
  await raw(chain, 'commit', '-q', '-m', 'with lib')
  program(deep)
  touched(deep)
  await denied(() => runGit(chain, look), /repository inside it at "lib.w.deep"[^]*filter\.x\.clean/, 'Nor where the way to such a repository leads through the settings of another')
  ok(!ran(), 'That program did not run either')

  // The Git tool of the model goes the same way.
  const { gitOps } = require('../app/dev-workbench.cjs')
  const tool = await fresh('tool')
  fs.copyFileSync(path.join(hooks, '.git', 'hooks', 'pre-commit'), path.join(tool, '.git', 'hooks', 'pre-commit'))
  fs.writeFileSync(path.join(tool, 'notes.txt'), 'changed\n')
  const done = await gitOps({ action: 'commit', message: 'second' }, tool)
  ok(done.exitCode === 0 && !ran(), 'The Git tool of the model starts no hooks either: ' + done.stderr)
  const said = await gitOps({ action: 'diff' }, outer)
  ok(/Git was not started/.test(said.error) && !ran(), 'And it says why it did not start Git: ' + JSON.stringify(said).slice(0, 120))

  const sends = await fresh('sends')
  await raw(sends, 'config', 'http.proxy', 'http://127.0.0.1:9')
  await denied(() => runGit(sends, look), /http\.proxy/, 'Nor where the settings send the requests of Git somewhere else')
  const moved = await fresh('moved')
  await raw(moved, 'config', 'core.worktree', root)
  await denied(() => runGit(moved, look), /core\.worktree/, 'Nor where they name another folder as the place of the files')
  ok(
    /fcGit\.refused\(options\.cwd, this\.executable\)/.test(fs.readFileSync(path.resolve(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-workspace-changes/lib/index.js'), 'utf8')),
    'The chat part asks the same check before its own Git calls',
  )

  // Opening a terminal for the person: the folder is handed over as a place and never as words of a command.
  // What the app would start is written down here and not started; the words for PowerShell are then run without a window.
  const cp = require('node:child_process'), spawn = cp.spawn, started = [], appData = process.env.LOCALAPPDATA
  cp.spawn = (...a) => (started.push(a), { unref() {}, on() {} })
  delete require.cache[require.resolve('../app/dev-workbench.cjs')]
  const { desktopIde } = require('../app/dev-workbench.cjs')
  cp.spawn = spawn
  try {
    for (const name of ['it\u2019s;New-Item made-by-name.txt;\u2019', 'a\u2018;New-Item made-by-name.txt;\u2018', 'one;two three', "it's & 100% $(mine)"]) {
      const odd = path.join(root, name)
      fs.mkdirSync(odd)
      process.env.LOCALAPPDATA = path.join(root, 'no-terminal-app')
      await desktopIde({ action: 'open_terminal' }, odd)
      const [, argv, opt] = started.pop(), words = argv[argv.indexOf('-Command') + 1]
      const went = cp.spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', words + '; [Console]::Out.Write((Get-Location).Path -eq $env:FC_TEST_WANT)'], { cwd: opt.cwd, env: { ...(opt.env || process.env), FC_TEST_WANT: odd }, encoding: 'utf8', windowsHide: true })
      ok(went.stdout.trim() === 'True' && !went.stderr && fs.readdirSync(odd).length === 0, 'A terminal opens in the folder and no part of its name runs as a command: ' + JSON.stringify(name) + ' ' + went.stdout.trim() + ' ' + went.stderr.slice(0, 160))
      fs.mkdirSync(path.join(root, 'wt', 'Microsoft', 'WindowsApps'), { recursive: true })
      fs.writeFileSync(path.join(root, 'wt', 'Microsoft', 'WindowsApps', 'wt.exe'), '')
      process.env.LOCALAPPDATA = path.join(root, 'wt')
      await desktopIde({ action: 'open_terminal' }, odd)
      const wt = started.pop()
      ok(wt[2].cwd === odd && !wt[1].some((x) => x.includes(name)), 'Windows Terminal gets the folder as its place too: ' + JSON.stringify(wt[1]))
    }
    // A test run with a real model answers the same way and opens no window.
    const before = started.length
    process.env.FC_NO_WINDOWS = '1'
    const quiet = await desktopIde({ action: 'open_folder' }, root), handed = require('../app/provider.cjs').environment(path.join(root, 'engine home'), 'x').FC_NO_WINDOWS
    delete process.env.FC_NO_WINDOWS
    ok(/no file or page is open/.test(quiet.note) && /web_browser/.test(quiet.note), 'Opening a folder says that no page is open, and what shows one: ' + quiet.note)
    ok(handed === '1' && !require('../app/provider.cjs').environment(path.join(root, 'engine home'), 'x').FC_NO_WINDOWS, 'The chat engine, which opens the folder, is told so in a test run and never otherwise: ' + handed)
    ok(quiet.opened === root && started.length === before, 'In a test run no window opens: ' + JSON.stringify(quiet))
    // "Open the folder" shows a folder. A file that is named is not started: the folder that holds it is shown.
    fs.writeFileSync(path.join(root, 'start.cmd'), '')
    for (const [named, shown] of [['start.cmd', root], ['wt', path.join(root, 'wt')], ['wt/Microsoft/none.exe', path.join(root, 'wt', 'Microsoft')], ['', root]]) {
      const said = await desktopIde({ action: 'open_folder', file: named }, root)
      ok(started.pop()[1].join() === shown && said.opened === shown, 'Asked to open the folder with ' + JSON.stringify(named) + ', the app shows ' + said.opened)
    }
  } finally {
    process.env.LOCALAPPDATA = appData
  }
}
async function run() {
  const write = (name, v) => fs.writeFileSync(path.join(repo, name), v)
  fs.mkdirSync(repo)
  const active = { folder: repo, title: 'Sample', sid: 'session' }
  let approve = true,
    account = 'demo',
    current = active,
    busy = false,
    checks = 0,
    external = ''
  const hub = new GitHub({
    projects: root,
    active: async () => current,
    openProject: () => {},
    busy: () => busy,
    confirm: async () => {
      checks++
      return approve
    },
    git,
    account: async () => ({ ok: true, login: account, stored: true }),
    openURL: async (url) => {
      external = url
    },
  })
  const g = (...args) => git(repo, args)
  const call = (p, op, opts = {}) => hub.handle({ ...p, login: 'demo', op, ...opts })
  const status = () => hub.handle({ op: 'status' })
  const select = async (p, files) => ({
    message: 'Report update',
    files,
    stamps: Object.fromEntries(
      await Promise.all(files.map(async (file) => [file, (await call(p, 'diff', { file })).stamp])),
    ),
  })
  ok(slug('https://github.com/sample/not-real.git') === 'sample/not-real', 'Plain GitHub.com HTTPS input')
  for (const v of [
    'https://secret@github.com/a/b',
    'a/../x',
    'a/..',
    'a/CON',
    'ssh://a/b',
    'a/-x?',
    'https://github.com.example/a/b',
    'a/b#extra',
  ])
    assert.throws(() => slug(v))
  ok(true, 'No credential URLs, traversal, devices or extra hosts')
  ok(
    testRef('fix/readme') &&
      !testRef('-v') &&
      !testRef('bad..branch') &&
      !testRef('a.lock') &&
      !testRef('a^') &&
      !testRef('foo/../bar'),
    'Branch input validation',
  )
  ok(
    parseStatus('?? .env.local\0?? id_ed25519\0MM sample.md\0R  b\0a\0UU conflict\0').every((f) => f.blocked),
    'Sensitive, partially staged, conflicted and renamed paths are disabled',
  )
  ok(
    !('GH_TOKEN' in environment()) &&
      !('GITHUB_TOKEN' in environment()) &&
      !('FINALCOMMAND_KEY' in environment()),
    'Host credentials excluded from child environment overrides',
  )
  await brought()
  let q = await status()
  ok(!q.repo, 'Project without Git')
  await call(q, 'init')
  q = await status()
  ok(q.branch === 'main' && !q.head && q.total === 0, 'Empty main branch')
  await denied(
    () => call({ ...q, sid: 'other' }, 'branch', { branch: 'demo' }),
    /changed/,
    'Stale chat refused',
  )
  busy = true
  await denied(() => call(q, 'link', { name: 'sample/not-real' }), /finish/i, 'Busy session refuses changes')
  busy = false
  write('report [1].md', 'synthetic report\n')
  write('other.md', 'unrelated\n')
  write('.env', 'synthetic\n')
  await g('add', '--', 'other.md')
  q = await status()
  ok(
    q.files.length === 3 && q.files.find((x) => x.file === '.env').blocked,
    'Local status and file screening',
  )
  await denied(() => call(q, 'diff', { file: '.env' }), /manual/, 'Disabled file cannot be selected')
  const first = 'report [1].md'
  ok(
    (await call(q, 'diff', { file: first })).text.includes('synthetic report'),
    'Read untracked text diff with literal brackets',
  )
  const change = await select(q, [first])
  write(first, 'changed after review\n')
  await denied(() => call(q, 'commit', change), /changed/, 'Draft changed after review')
  write(first, 'synthetic report\n')
  approve = false
  ok(
    (await call(q, 'commit', change)).cancelled && !(await status()).head,
    'Cancelled commit leaves HEAD untouched',
  )
  approve = true
  await call(q, 'commit', change)
  q = await status()
  ok((await g('ls-tree', '--name-only', 'HEAD')).trim() === first, 'Only selected file committed')
  ok((await g('diff', '--cached', '--name-only')).trim() === 'other.md', 'Unrelated staged changes preserved')
  fs.unlinkSync(path.join(repo, '.env'))
  await call(q, 'commit', await select(q, ['other.md']))
  q = await status()
  await call(q, 'branch', { branch: 'review/docs' })
  q = await status()
  ok(q.branch === 'review/docs' && q.branches.includes('main'), 'Create separate review branch')
  write(first, 'revised\n')
  q = await status()
  await denied(() => call(q, 'switch', { branch: 'main' }), /changes/, 'Dirty branch switch blocked')
  await call(q, 'commit', await select(q, [first]))
  q = await status()
  await call(q, 'switch', { branch: 'main' })
  q = await status()
  ok(
    q.branch === 'main' && fs.readFileSync(path.join(repo, first), 'utf8').includes('synthetic'),
    'Branch switch restores correct working copy',
  )
  await git(root, ['init', '--bare', bare])
  await call(q, 'link', { name: 'sample/not-real' })
  q = await status()
  ok(q.remote === 'sample/not-real', 'Single HTTPS origin linked')
  await denied(() => call(q, 'link', { name: 'other/new' }), /already/, 'Existing origin preserved')
  await g('remote', 'set-url', '--push', 'origin', 'https://example.invalid/a.git')
  ok((await status()).other, 'Separate push URL refused')
  await g('config', '--unset-all', 'remote.origin.pushurl')
  q = await status()
  const plan = await call(q, 'review')
  ok(
    plan.count === 2 && !plan.base && plan.log.includes('Report update'),
    'New branch review covers full history',
  )
  approve = false
  ok(
    (await call(q, 'push', plan)).cancelled && !(await git(bare, ['branch', '--list'])).trim(),
    'Cancelled push creates no branch',
  )
  approve = true
  account = 'second'
  await denied(() => call(q, 'push', plan), /account changed/, 'Account change blocks push')
  account = 'demo'
  await call(q, 'push', plan)
  ok(
    (await git(bare, ['rev-parse', 'refs/heads/main'])).trim() === q.head,
    'Confirmed push matches exact reviewed commit on isolated bare remote',
  )
  ok((await call(q, 'review')).count === 0, 'Up-to-date push is empty')
  await call(q, 'pr')
  ok(
    external === 'https://github.com/sample/not-real/compare/main?expand=1',
    'PR action opens review URL only',
  )
  const second = path.join(root, 'from elsewhere')
  await git(root, ['clone', '--branch', 'main', bare, second])
  fs.writeFileSync(path.join(second, 'peer.txt'), 'peer')
  await git(second, ['add', 'peer.txt'])
  await git(second, ['commit', '-m', 'Peer edit'])
  await git(second, ['push', bare, (await git(second, ['rev-parse', 'HEAD'])).trim() + ':refs/heads/main'])
  await denied(() => call(q, 'review'), /other commits/, 'Newer remote branch is protected')
  await call(q, 'pull')
  q = await status()
  ok(fs.readFileSync(path.join(repo, 'peer.txt'), 'utf8') === 'peer', 'Fast-forward pull of independent edit')
  fs.unlinkSync(path.join(repo, 'peer.txt'))
  await call(q, 'commit', await select(q, ['peer.txt']))
  q = await status()
  const deletion = await call(q, 'review')
  ok(deletion.count === 1, 'Existing branch shows just one unpublished commit')
  await denied(
    () => call(q, 'push', { ...deletion, base: 'stale' }),
    /changed/,
    'Stale remote preview cannot publish',
  )
  await call(q, 'push', deletion)
  ok(
    (await git(bare, ['rev-parse', 'refs/heads/main'])).trim() === q.head && checks >= 6,
    'Repeated reviewed push and file deletion verified',
  )
  await denied(
    () => call(q, 'clone', { name: 'sample/not-real', folderName: '../outside' }),
    /folder/,
    'Clone destination must stay under Projects',
  )
  fs.mkdirSync(path.join(root, 'occupied'))
  await denied(
    () => call(q, 'clone', { name: 'sample/not-real', folderName: 'occupied' }),
    /exists/,
    'Clone cannot overwrite an existing folder',
  )
  const out = new GitHub({ account: async () => ({ ok: false, login: '' }) })
  const offline = new GitHub({
    account: async () => {
      throw Error('offline')
    },
  })
  ok(
    (await out.identity()).state === 'out' && (await offline.identity()).state === 'unknown',
    'Signed out is distinct from verification failure',
  )
  const mock = new EventEmitter()
  mock.stdout = new EventEmitter()
  mock.stderr = new EventEmitter()
  mock.kill = () => {}
  const login = new Login(() => mock)
  login.begin()
  mock.stderr.emit('data', 'one-time code: ABCD-')
  mock.stderr.emit('data', '1234\nprivate text')
  ok(
    login.status().code === 'ABCD-1234' && !JSON.stringify(login.status()).includes('private'),
    'Only the expected browser code is displayed',
  )
  login.cancel()
  ok(!login.status().code && !login.status().waiting, 'Cancelling clears temporary sign-in state')
  const map = new Map()
  accept(map, { type: 'fc-mcp', name: 'sample', status: 'connected', count: 5, token: 'hidden' })
  accept(map, { type: 'fc-plugins', list: [{ name: 'example', status: 'running' }] })
  ok(
    map.size === 2 && !JSON.stringify([...map.values()]).includes('hidden'),
    'Live plugin and tool badges contain no credential data',
  )
  accept(map, { type: 'fc-plugins', list: [] })
  accept(map, { type: 'fc-mcp', name: 'sample', status: 'closed' })
  ok(!map.size, 'Disabled integrations disappear')
  const d1 = await devices.device(root, 'S-1-9-7\n00000000-1111-2222-3333-444444444444')
  const db = devices.storage(fs.promises.readFile, fs.promises.writeFile)
  fs.mkdirSync(path.dirname(d1.filename), { recursive: true })
  await db.writeFileAtomic(d1.filename, 'synthetic test record')
  const d2 = await devices.device(root, 'S-1-9-7\n00000000-1111-2222-3333-555555555555')
  const d3 = await devices.device(root, 'S-1-9-8\n00000000-1111-2222-3333-444444444444')
  ok(
    d2.first && d3.first && new Set([d1.id, d2.id, d3.id]).size === 3,
    'Changed Windows device and different user start separate profiles',
  )
  ok(
    d1.temporary
      ? !fs.existsSync(d1.filename)
      : !fs.readFileSync(d1.filename).includes('synthetic test record'),
    'Managed records protected on disk or session only',
  )
  ok(
    (await db.readFile(d1.filename, 'utf8')) === 'synthetic test record',
    'Same profile can restore its managed record',
  )
}
// Git in the words of a person: one file means one file, nothing unsaved gets lost, and what Git refuses is said.
async function tool() {
  const at = (...p) => path.join(root, 'words', ...p), put = (f, s) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), s) }, app = (f) => require('../app/' + f)
  const { execFileSync } = require('node:child_process')
  fs.mkdirSync(at()); process.env.DSH_HOME = at('home')
  const dev = app('dev-workbench.cjs'), local = app('local-tools.cjs'), read = (f) => fs.readFileSync(at('git', f), 'utf8').replace(/\r/g, '')
  const go = (a, sub = '') => dev.gitOps(a, at('git', sub), undefined, 'g1')
  const git = (...a) => execFileSync(gitExe, a, { cwd: at('git'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const save = async (files, message) => { for (const [f, t] of Object.entries(files)) put('git/' + f, t); const r = await go({ action: 'commit', message }); ok(!r.exitCode && !r.error, JSON.stringify(r)) }
  fs.mkdirSync(at('git')); await go({ action: 'init' }); ok((await go({ action: 'status' })).branch === 'main', 'a new repository names its branch')
  await save({ 'report.md': 'one\n' }, 'one'); await save({ 'report.md': 'two\n' }, 'two')

  // An older version of a file, with the work of today kept.
  put('git/report.md', 'today\n')
  const old = await go({ action: 'checkout', ref: 'HEAD~1', file: 'report.md' }); ok(read('report.md') === 'one\n' && /workspace_undo/.test(old.note), JSON.stringify(old))
  ok(local.workspaceUndo('g1', { action: 'undo_file', file: at('git/report.md') }).restored && read('report.md') === 'today\n', 'the work of today comes back')
  ok(app('changes.cjs').list('g1', at('git')).files.every((x) => x.back), 'the panel can do it too')
  ok(git('status', '--porcelain') === 'M report.md' && !git('diff', '--cached', '--name-only'), 'the older one is not staged, or the next commit would hold it')
  git('add', 'report.md'); await go({ action: 'restore', file: 'report.md' }); ok(read('report.md') === 'two\n' && !git('status', '--porcelain'), 'without a version it is the last commit, staged or not')
  put('git/report.md', 'today\n'); for (const a of [{ action: 'restore', name: 'report.md' }, { action: 'checkout', ref: '.' }, { action: 'checkout', ref: '-f' }]) { const r = await go(a); ok((r.exitCode || r.error) && read('report.md') === 'today\n', 'a file or an option in the place of the version drops nothing: ' + JSON.stringify(r)) }
  ok(/Give it as file/.test((await go({ action: 'restore', name: 'report.md' })).note), 'and the way is named'); git('checkout', 'HEAD', '--', 'report.md')
  await go({ action: 'branch', name: 'idea' }); await go({ action: 'checkout', name: 'main' }); put('git/report.md', 'today\n')
  await go({ action: 'checkout', name: 'idea', path: '.' }); ok(git('branch', '--show-current') === 'idea' && read('report.md') === 'today\n', 'the folder itself is no file')
  const all = await go({ action: 'checkout', path: '.' }); ok(/stash/.test(all.error) && read('report.md') === 'today\n', JSON.stringify(all))
  put('git/docs/a.md', 'a'); const folder = await go({ action: 'checkout', ref: 'main', file: 'docs' }); ok(/is a folder/.test(folder.error), JSON.stringify(folder)); fs.rmSync(at('git/docs'), { recursive: true })
  await go({ action: 'checkout', name: 'main' }); await save({}, 'today')
  put('git/big.bin', Buffer.alloc(21 << 20)); await save({}, 'big'); put('git/big.bin', Buffer.alloc(21 << 20, 1))
  const big = await go({ action: 'checkout', file: 'big.bin' }); ok(/too large/.test(big.error) && fs.readFileSync(at('git/big.bin'))[0] === 1, JSON.stringify(big)); await save({}, 'big again')

  // One file is one file.
  put('git/a.txt', 'a'); put('git/secret.env', 's')
  await go({ action: 'stage', file: 'a.txt' }); ok(git('diff', '--cached', '--name-only') === 'a.txt', 'stage takes the file')
  const part = await go({ action: 'commit', message: 'a' }); ok(git('show', '--name-only', '--format=') === 'a.txt' && /secret\.env/.test(part.note), JSON.stringify(part))
  put('git/b.txt', 'b'); await go({ action: 'stage', file: 'secret.env' }); await go({ action: 'commit', message: 'b', file: 'b.txt' }); ok(git('show', '--name-only', '--format=') === 'b.txt', 'commit takes the file')
  put('git/b.txt', 'b2'); for (const files of [['b.txt'], ['b.txt', 'a.txt']]) { put('git/b.txt', files.length > 1 ? 'b3' : 'b2'); const r = await go({ action: 'checkout', ref: 'HEAD', files }); ok(read('b.txt') === (files.length > 1 ? 'b3' : 'b') && !!r.error === files.length > 1 && git('branch', '--show-current') === 'main', JSON.stringify(r)) }
  await go({ action: 'commit', message: 'b2', files: 'b.txt' }); ok(git('show', '--name-only', '--format=') === 'b.txt', 'a name in the place of a list too')
  git('rm', '--cached', '-q', 'secret.env'); fs.rmSync(at('git/secret.env'))
  await save({ 'c.txt': 'c', 'd.txt': 'd' }, 'all'); ok(git('show', '--name-only', '--format=') === 'c.txt\nd.txt', 'without a file it is everything')

  // A commit is taken back by a new one, and a failed try leaves nothing half done.
  const back = await go({ action: 'revert', ref: 'HEAD' }); ok(!back.exitCode && !fs.existsSync(at('git/c.txt')) && git('branch', '--show-current') === 'main', JSON.stringify(back)); await go({ action: 'revert', ref: 'HEAD', path: '.' }); ok(fs.existsSync(at('git/c.txt')) && git('branch', '--show-current') === 'main', 'the folder beside it changes nothing'); await go({ action: 'revert', ref: 'HEAD' })
  await save({ 'report.md': 'x\n' }, 'x'); await save({ 'report.md': 'y\n' }, 'y')
  const clash = await go({ action: 'revert', ref: 'HEAD~1' }); ok(clash.exitCode && /Nothing was changed/.test(clash.note) && read('report.md') === 'y\n' && !git('status', '--porcelain'), JSON.stringify(clash))
  await go({ action: 'checkout', ref: 'HEAD~1' }); const loose = await go({ action: 'status' }); ok(/no branch/.test(loose.branch) && /lost/.test(loose.note), JSON.stringify(loose)); await go({ action: 'checkout', name: 'main' })

  // Set aside and brought back, new files too.
  put('git/new.txt', 'n'); put('git/report.md', 'z\n'); await go({ action: 'stash' }); ok(!fs.existsSync(at('git/new.txt')) && read('report.md') === 'y\n', 'both are set aside')
  const pop = await go({ action: 'stash_pop' }); ok(!pop.exitCode && read('new.txt') === 'n' && read('report.md') === 'z\n', JSON.stringify(pop))
  ok(/push, pop or list/.test((await go({ action: 'stash', op: 'drop' })).error) && read('new.txt') === 'n', 'an unknown word sets nothing aside')
  put('git/new [1].txt', 'n'); await go({ action: 'stash', file: 'new [1].txt' }); ok(!fs.existsSync(at('git/new [1].txt')) && read('new.txt') === 'n' && read('report.md') === 'z\n', 'one file is one file here too'); await go({ action: 'stash', op: 'pop' }); ok(read('new [1].txt') === 'n', 'and comes back'); await save({}, 'z')

  // What Git says arrives, and every name fits.
  ok(/mainn/.test((await go({ action: 'diff', ref: 'mainn' })).error), 'a wrong branch is an error')
  await save({ 'My plan.txt': '1\n', 'Übersicht März.txt': '1\n' }, 'names'); put('git/My plan.txt', '2\n'); put('git/Übersicht März.txt', '2\n')
  const names = (await go({ action: 'status' })).files.map((x) => x.file).sort(); assert.deepEqual(names, ['My plan.txt', 'Übersicht März.txt']); n++
  for (const f of names) { const d = await go({ action: 'diff', file: f }); ok(/\+2/.test(d.diff) && d.diff.includes(f), JSON.stringify(d)) }
  git('mv', 'a.txt', 'moved.txt'); ok((await go({ action: 'status' })).files.some((x) => x.file === 'moved.txt' && x.from === 'a.txt'), 'a new name with the old one')
  await go({ action: 'stage' }); put('git/fresh.txt', 'f'); const none = await go({ action: 'diff' }); ok(/3 staged.*1 new/.test(none.note), JSON.stringify(none))
  ok(!(await go({ action: 'diff', staged: true })).note, 'no note beside a difference'); ok(/no file gone\.txt/.test((await go({ action: 'diff', file: 'gone.txt' })).note), 'a name that is not there'); await save({}, 'staged'); await save({}, 'rest')
  for (let i = 0; i < 400; i++) put('git/many/a file with a long name ' + i + '.txt', 'x'); const many = await go({ action: 'status' }); ok(many.changedCount === 400 && many.listed === 120, JSON.stringify(many).slice(0, 200)); await save({}, 'many')

  // A repository in the repository, an open workbook, a conflict that nobody has solved.
  put('git/site/index.html', 'x'); await go({ action: 'init', folder: 'site' }); await go({ action: 'commit', message: 'site', folder: 'site' })
  const nested = await go({ action: 'commit', message: 'nested' }); ok(!nested.exitCode && /site.*not in this commit/.test(nested.note), JSON.stringify(nested)); git('rm', '--cached', '-q', 'site'); fs.rmSync(at('git/site'), { recursive: true }); await go({ action: 'commit', message: 'out' })
  const hold = (f) => new Promise((done) => { const p = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-Command', "$f=[IO.File]::Open('" + at('git', f) + "','Open','ReadWrite','None'); 'held'; [Console]::In.ReadLine(); $f.Close()"], { windowsHide: true }); p.stdout.once('data', () => done(() => new Promise((end) => { p.once('exit', end); p.stdin.end('\n') }))) })
  put('git/~$budget.xlsx', 'lock'); put('git/budget.xlsx', '1'); let free = await hold('~$budget.xlsx'); const open = await go({ action: 'commit', message: 'open' }); await free(); ok(!open.exitCode && git('show', '--name-only', '--format=') === 'budget.xlsx', JSON.stringify(open)); fs.rmSync(at('git/~$budget.xlsx'))
  put('git/budget.xlsx', '2'); free = await hold('budget.xlsx'); const shut = await go({ action: 'commit', message: 'shut' }); await free(); ok(shut.exitCode && /Nothing was committed.*Close.*budget\.xlsx/s.test(shut.error), JSON.stringify(shut)); await save({}, 'closed')
  await go({ action: 'branch', name: 'other' }); await save({ 'report.md': 'other\n' }, 'other'); await go({ action: 'checkout', name: 'main' }); await save({ 'report.md': 'main\n' }, 'main'); try { git('merge', 'other') } catch {}
  for (const a of [{ action: 'commit', message: 'm' }, { action: 'stage' }, { action: 'stage', file: 'report.md' }]) { const r = await go(a); ok(/report\.md/.test(r.error) && /^UU/m.test(git('status', '--porcelain')), JSON.stringify(r)) }
  put('git/private.txt', 'p'); await save({ 'report.md': 'both\n' }, 'merged'); ok(git('log', '-1', '--format=%P').split(' ').length === 2 && git('status', '--porcelain') === '?? private.txt', 'a solved one goes through, and nothing else with it')
  fs.rmSync(at('git/private.txt')); await go({ action: 'branch', name: 'third' }); await save({ 'budget.xlsx': '\0three' }, 'third'); await go({ action: 'checkout', name: 'main' }); await save({ 'budget.xlsx': '\0four' }, 'four'); try { git('merge', 'third') } catch {}
  const both = await go({ action: 'commit', message: 'both' }); ok(!both.exitCode && /Two versions met in budget\.xlsx/.test(both.note), JSON.stringify(both))
  put('git/deep/a.txt', '1'); await save({}, 'deep'); put('git/deep/a.txt', '2'); const low = (await go({ action: 'status' }, 'deep')).files; assert.deepEqual(low, [{ code: 'M', file: 'a.txt' }]); n++; ok(/\+2/.test((await go({ action: 'diff', file: low[0].file }, 'deep')).diff), 'in a folder of the repository the names of status fit as well'); await save({}, 'deeper')

  // A folder as the server would bring its own settings and programs along. It stays off like SSH, and that is said.
  git('remote', 'add', 'origin', 'https://example.invalid/a.git'); git('init', '-q', '--bare', at('server.git')); fs.writeFileSync(at('server.git/hooks/pre-receive'), '#!/bin/sh\necho ran > "' + at('marker.txt').replaceAll('\\', '/') + '"\n')
  for (const where of [at('server.git'), './../server.git', 'file:///' + at('server.git').replaceAll('\\', '/')]) {
    git('remote', 'remove', 'origin'); git('remote', 'add', 'origin', where)
    for (const action of ['push', 'pull']) { const r = await go({ action, setUpstream: true, branch: 'main' }); ok(r.exitCode && (action === 'pull' || /only by https/.test(r.note)), where + ' ' + JSON.stringify(r)) }
  }
  ok(!fs.existsSync(at('marker.txt')) && /name of a branch/.test((await go({ action: 'push', setUpstream: true, branch: '--force' })).error), 'nothing of that folder ran, and a branch is no option')
  git('remote', 'set-url', 'origin', 'git@github.com:a/b.git'); const ssh = await go({ action: 'pull' }); ok(ssh.exitCode && /https:\/\/github\.com\/a\/b\.git/.test(ssh.note), JSON.stringify(ssh))

  // A repository below the project: the file may be named from the project as well.
  put('up/tool/x.txt', 'x'); put('up/tool/y.txt', 'y'); await dev.gitOps({ action: 'init', folder: 'tool' }, at('up')); await dev.gitOps({ action: 'stage', file: 'tool/x.txt' }, at('up'))
  const up = await dev.gitOps({ action: 'status' }, at('up')); assert.deepEqual(up.files, [{ code: 'A', file: 'x.txt' }, { code: '??', file: 'y.txt' }]); n++

  // Nobody waits for a Git that was stopped without a word, and large files get their time. An editor gets the folders of the person.
  const stop = await dev.gitOps({ action: 'log' }, at('git'), AbortSignal.abort()); ok(/stopped waiting/.test(stop.stderr), JSON.stringify(stop))
  // The sign-in that another program made on this PC is left alone until the person uses GitHub here.
  const host = fs.readFileSync(path.join(__dirname, '../app/host.cjs'), 'utf8').replaceAll('\r', ''), code = /\n  (async function keepAccount[\s\S]*?\n  \})/.exec(host)?.[1] || ''
  const keep = (options, cookies) => new Function('options', 'session', 'bridge', `let hubState = 'checking', hubTime = 0, asked = 0, told = 0; const publish = () => told++, checkAccount = () => asked++; ${code}; return keepAccount(true).then(() => keepAccount()).then(() => [asked, hubState, options.github, told, hubTime > 0])`)(options, { fromPartition: (p) => ({ cookies: { get: async (q) => (p === 'persist:browser-pc' && q.name === 'dotcom_user' && q.domain === 'github.com' ? cookies : []) } }) }, { device: { id: 'pc' } })
  ok((await keep({ github: false }, [])).join() === '0,out,false,1,true', 'never used here, said once and not looked at again every five seconds'); ok((await keep({ github: true }, [])).join() === '2,checking,true,0,false', 'used here'); ok((await keep({ github: false }, [{ value: 'me' }])).join() === '2,checking,true,0,false', 'signed in here before the update')
  ok(!/void checkAccount\(\)|await checkAccount\(\)/.test(host) && (host.match(/void keepAccount\(/g) || []).length === 4 && require('../app/start-options.cjs')().github === false && /persistent = \[[^\]]*'github'/.test(host), 'every check that runs by itself asks first')
  const cp = require('node:child_process'), file = path.resolve(__dirname, '../app/dev-workbench.cjs'), real = { ...cp }, seen = [], was = { ...process.env }
  put('person/AppData/Local/Programs/cursor/Cursor.exe', 'x'); delete require.cache[require.resolve(file)]
  try {
    cp.execFile = (bin, args, options, done) => { seen.push([args, options.timeout]); return real.execFile(bin, args, options, done) }; cp.spawn = (bin, args, options) => (seen.push([bin, options.env]), { on() {}, unref() {} })
    Object.assign(process.env, { FC_USER_HOME: at('person'), LOCALAPPDATA: at('private'), APPDATA: at('private'), USERPROFILE: was.USERPROFILE })
    const fresh = require(file); await fresh.gitOps({ action: 'stage' }, at('git')); ok(seen.find(([a]) => a.includes('add'))[1] >= 600000, JSON.stringify(seen))
    const ide = await fresh.desktopIde({ action: 'open_cursor' }, at('git')), env = seen.at(-1)[1]; ok(ide.launched === 'cursor' && env.USERPROFILE === at('person') && env.APPDATA === at('person', 'AppData', 'Roaming') && env.LOCALAPPDATA === at('person', 'AppData', 'Local'), JSON.stringify(ide))
  } finally { Object.assign(cp, real); for (const k of ['FC_USER_HOME', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE']) was[k] === undefined ? delete process.env[k] : (process.env[k] = was[k]); delete require.cache[require.resolve(file)] }
}
// The app is a repository itself and every project lies below it. No request about a project may end there.
// The app is a copy with an empty .git folder, and a stand-in takes every call that would go to GitHub.
async function apart() {
  const home = path.join(root, 'the app'), general = path.join(home, 'workspace', 'Projects', 'General'), linked = path.join(home, 'workspace', 'Projects', 'Linked'), two = path.join(home, 'workspace', 'Projects', 'Two')
  for (const d of [path.join(home, '.git'), path.join(general, 'notes'), path.join(linked, 'src'), path.join(linked, '.git'), path.join(two, 'one', '.git'), path.join(two, 'more')]) fs.mkdirSync(d, { recursive: true })
  fs.cpSync(path.resolve(__dirname, '../app'), path.join(home, 'app'), { recursive: true })
  const cp = require('node:child_process'), real = cp.execFile, seen = []
  cp.execFile = (bin, args, options, done) => {
    const hub = /^gh(?:\.exe)?$/i.test(path.basename(bin))
    if (hub) seen.push({ args: args.join(' '), cwd: options.cwd })
    // Git finds nothing in an empty .git folder.
    setImmediate(() => hub ? done(null, '{}', '') : done(Object.assign(Error('git'), { code: 128 }), '', 'fatal: not a git repository'))
  }
  try {
    const { gitOps } = require(path.join(home, 'app', 'dev-workbench.cjs'))
    const go = async (a, cwd) => { seen.length = 0; const r = await gitOps(a, cwd); return { said: r.error || '', calls: seen.map((x) => x.args), at: seen[0]?.cwd, r } }
    const hub = [{ action: 'issue_list', limit: 50 }, { action: 'issues' }, { action: 'pr_list' }, { action: 'pr_view' }, { action: 'pr_view', ref: '7' }, { action: 'issue_create', title: 'x' }, { action: 'pr_create', title: 'x' }]
    for (const a of hub) {
      const r = await go(a, general)
      ok(!r.calls.length && /no Git repository in this project yet/.test(r.said), `${JSON.stringify(a)} in a project without Git does not reach the repository of the app: ${JSON.stringify(r)}`)
      for (const folder of ['.', 'notes', general]) {
        const r = await go({ ...a, folder }, general)
        ok(!r.calls.length && /no Git repository in the folder/.test(r.said), `Nor with a folder that was named: ${JSON.stringify({ ...a, folder })} ${JSON.stringify(r)}`)
      }
    }
    for (const action of ['status', 'commit', 'push']) ok(/no Git repository in the folder notes/.test((await go({ action, message: 'x', folder: 'notes' }, general)).said), `Nor does ${action} with a folder`)
    let r = await go({ action: 'issue_list' }, general)
    ok(/owner\/name/.test(r.said) && !/action init/.test(r.said), 'Who asks for issues is not told to start a repository')
    // Each project with a repository still gets its own.
    for (const [a, cwd, at] of [[{}, linked, linked], [{ folder: 'src' }, linked, path.join(linked, 'src')], [{}, path.join(linked, 'src'), path.join(linked, 'src')], [{}, two, path.join(two, 'one')], [{ folder: '.' }, two, path.join(two, 'one')], [{}, home, home], [{ folder: 'app' }, home, path.join(home, 'app')]]) {
      r = await go({ action: 'issue_list', ...a }, cwd)
      ok(r.calls.join() === 'issue list --limit 15' && r.at === at, `The repository of the project is used: ${JSON.stringify([a, cwd, r])}`)
    }
    // A repository that is named is the one that is asked, wherever the project lies.
    for (const cwd of [general, linked]) for (const [a, want] of [
      [{ action: 'issue_list', repo: 'octo/demo', limit: 50 }, 'issue list --limit 50 -R octo/demo'],
      [{ action: 'pr_list', url: 'https://github.com/octo/demo.git', limit: 900 }, 'pr list --limit 50 -R octo/demo'],
      [{ action: 'issue_list', owner: 'octo', repo: 'demo' }, 'issue list --limit 15 -R octo/demo'],
      [{ action: 'issue_create', repo: 'octo/demo', title: 'x', body: 'y' }, 'issue create --title x --body y -R octo/demo'],
      [{ action: 'pr_view', ref: 'https://github.com/octo/demo/pull/7' }, 'pr view https://github.com/octo/demo/pull/7 --json number,title,state,url,body,author,headRefName,baseRefName -R octo/demo'],
      [{ action: 'pr_view', url: 'https://github.com/octo/demo/pull/7' }, 'pr view 7 --json number,title,state,url,body,author,headRefName,baseRefName -R octo/demo'],
    ]) {
      r = await go(a, cwd)
      ok(r.calls.join() === want, `${JSON.stringify(a)}: ${JSON.stringify(r)}`)
    }
    for (const repo of ['demo', 'https://example.invalid/octo/demo', '--web']) { r = await go({ action: 'issue_create', title: 'x', repo }, linked); ok(!r.calls.length && /owner\/name/.test(r.said), `${repo} names no repository, so no other one is taken`) }
  } finally { cp.execFile = real }
}
apart()
  .then(run)
  .then(tool)
  .then(() => console.log(n + ' Git and device checks passed.'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    if (path.dirname(root) === dir && path.basename(root).startsWith('git-test-'))
      fs.rmSync(root, { recursive: true, force: true })
  })
