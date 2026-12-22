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
const { Login, environment } = require('../app/git-runtime.cjs')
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
  console.log(n + ' Git and device checks passed.')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    if (path.dirname(root) === dir && path.basename(root).startsWith('git-test-'))
      fs.rmSync(root, { recursive: true, force: true })
  })
