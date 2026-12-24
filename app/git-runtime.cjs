'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFile, spawnSync } = require('node:child_process')
const { promisify } = require('node:util')
const exec = promisify(execFile)
const root = path.resolve(__dirname, '..')
const gh = path.join(root, 'runtime/github/bin/gh.exe'),
  git = path.join(root, 'runtime/git/cmd/git.exe')
function environment(interactive = false) {
  // The workspace uses a portable profile. GitHub sign-in deliberately uses the Windows profile.
  const env = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (
      /^(SystemRoot|ComSpec|PATHEXT|WinDir|ProgramFiles.*|ProgramData|CommonProgramFiles.*|SystemDrive|USERNAME|COMPUTERNAME|OS|APPDATA|LOCALAPPDATA|USERPROFILE|TEMP|TMP|HOMEDRIVE|HOMEPATH|NUMBER_OF_PROCESSORS|GH_CONFIG_DIR)$/i.test(
        k,
      )
    )
      env[k] = v
  }
  return {
    ...env,
    Path: [path.dirname(git), path.dirname(gh), process.env.Path || process.env.PATH].join(';'),
    HOME: process.env.USERPROFILE,
    GH_HOST: 'github.com',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
    ...(interactive ? {} : { GH_PROMPT_DISABLED: '1' }),
    NO_COLOR: '1',
    GH_TELEMETRY: 'off',
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'Never',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
  }
}
function explain(e) {
  const s = String(e.stderr || '')
  if (e.killed || e.code === 'ETIMEDOUT')
    return 'Request timed out. Refresh the project and check GitHub before retrying.'
  if (e.code === 'ENOENT') return 'Missing Git tools or project folder. Check that the SSD is connected.'
  if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
    return 'This result is too large for the panel. Use Git in the project folder.'
  if (/non-fast-forward|fetch first|diverging|would be overwritten/i.test(s))
    return 'The remote has different changes. Pull first or reconcile the branches in Git.'
  if (/protected branch|repository rule|GH006|GH013/i.test(s))
    return 'Branch protection blocked this push. Use a new branch and a pull request.'
  if (/authentication failed|403|401|permission denied|not logged|write access/i.test(s))
    return 'Check your GitHub sign-in, organization authorization and repository permissions.'
  if (/repository .*not found|404/i.test(s)) return 'Repository unavailable. Check its name and your access.'
  if (/dubious ownership/.test(s))
    return 'Git could not verify this folder’s owner. Review its ownership on this PC first.'
  if (/identity unknown|unable to auto-detect email/.test(s))
    return 'Set a Git author name and email on this PC or connect your GitHub account.'
  if (/could not resolve|connect to|failed to connect|tls|certificate|ssl|network|dial tcp/i.test(s))
    return 'Cannot reach GitHub. Check your network and try again.'
  if (/disk space|space left|write error|access denied/i.test(s))
    return 'Check free space and write permissions on the SSD.'
  if (/already exists/.test(s)) return 'That name is already in use. Choose another.'
  if (/index.lock|another git process/i.test(s)) return 'Git is busy. Finish the other operation and refresh.'
  return 'Git could not complete the request. Check the repository, hooks and access, then refresh.'
}
// Git starts what the settings of a repository name: filters, helpers, a proxy for its requests. A project folder can
// come from anywhere, so Git is only started where those settings hold nothing but plain entries: in the folder itself
// and in every repository inside it that Git would walk into. Hooks, the file watcher and work in the repositories that
// lie inside the .git folder are switched off for every call as well (calm), whatever the folder says.
const PLAIN = RegExp('^(?:' + [
  'core\\.(?:repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|precomposeunicode|autocrlf|eol|safecrlf|longpaths|quotepath|hookspath|untrackedcache|preloadindex|fscache|splitindex|sparsecheckout|sparsecheckoutcone|abbrev|compression|commentchar|whitespace|trustctime|checkstat)',
  'remote\\.pushdefault', 'remote\\..+\\.(?:url|fetch|pushurl|push|tagopt|prune|prunetags|skipdefaultupdate|skipfetchall|gh-resolved)',
  'branch\\.(?:autosetupmerge|autosetuprebase|sort)', 'branch\\..+\\.(?:remote|merge|rebase|pushremote|description|vscode-merge-base|gh-merge-base|github-pr-owner-number|github-pr-base-branch)',
  'user\\.(?:name|email)', 'init\\.defaultbranch', 'pull\\.(?:rebase|ff)', 'push\\.(?:default|autosetupremote|followtags|recursesubmodules)',
  'fetch\\.(?:prune|prunetags|recursesubmodules)', 'rebase\\.(?:autostash|autosquash)', 'merge\\.(?:ff|conflictstyle)', 'rerere\\.(?:enabled|autoupdate)', 'diff\\.(?:renames|algorithm|ignoresubmodules|submodule)',
  'status\\.(?:submodulesummary|showuntrackedfiles)', 'submodule\\.(?:recurse|active)', 'submodule\\..+\\.(?:url|active|branch|ignore)', 'color\\..+', 'advice\\..+', 'gui\\..+', 'gitflow\\..+',
  'gc\\.(?:auto|autodetach|autopacklimit)', 'extensions\\.(?:refstorage|objectformat)', 'lfs\\.repositoryformatversion', 'lfs\\..+\\.(?:access|locksverify)',
].join('|') + ')$')
const noHooks = path.join(root, 'app', 'no-hooks')
const calm = ['-c', 'core.hooksPath=' + noHooks, '-c', 'core.fsmonitor=false', '-c', 'diff.submodule=short', '-c', 'status.submoduleSummary=false', '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false', '-c', 'push.recurseSubmodules=no']
// The same for a program that starts Git itself.
const calmEnv = Object.fromEntries([['GIT_CONFIG_COUNT', String(calm.length / 2)], ...calm.filter((v) => v !== '-c').flatMap((v, i) => [['GIT_CONFIG_KEY_' + i, v.slice(0, v.indexOf('='))], ['GIT_CONFIG_VALUE_' + i, v.slice(v.indexOf('=') + 1)]])])
const stamp = (file) => { try { const s = fs.statSync(file); return [s.size, s.mtimeMs, s.ctimeMs].join() } catch { return '' } }
const alike = (a, b) => { try { return path.relative(fs.realpathSync.native(a), fs.realpathSync.native(b)) === '' } catch { return false } }
// Whether the .git of this folder leads to that repository: as a folder, or as the file that names it.
const own = (dir, gitDir) => { try { const at = path.join(dir, '.git'); return alike(fs.statSync(at).isDirectory() ? at : path.resolve(dir, fs.readFileSync(at, 'utf8').replace(/^gitdir:/, '').trim()), gitDir) } catch { return false } }
// Asks for one Git call at a time and takes what came back, so that the same walk serves the caller that can wait and
// the one that must answer at once. Asking where a repository lies, for the names of its settings and for its list of
// files starts nothing. Gives the sentence for the person ('' when Git may run) and the files the answer was read from.
function* walk(cwd) {
  const files = [], todo = [cwd]
  const no = (dir, what) => [`Git was not started in this folder. ${dir === cwd ? 'Its own Git settings (.git/config)' : `The Git settings of the repository inside it at "${path.relative(cwd, dir)}"`} hold ${what}. Such entries can start programs or send requests somewhere else, and a folder can come with them. If you put them there yourself, use your own Git program for this folder.`, files]
  for (let count = 0; todo.length; count++) {
    const dir = todo.pop()
    if (count > 50) return ['Git was not started in this folder. It holds more repositories inside it than can be checked.']
    let r = yield [dir, 'rev-parse', '--absolute-git-dir', '--git-path', 'config', '--git-path', 'index', '--show-toplevel']
    const [gitDir, config, index, top] = r.stdout.split('\n').map((p) => p && path.resolve(dir, p))
    if (!gitDir) {
      // No Git, no folder or no repository here: then Git starts nothing either, and says so itself.
      if (r.code !== 'ENOENT' && !/not a git repository/i.test(r.stderr)) return [explain(r)]
      if (dir === cwd) return ['']
      continue
    }
    // Git goes into a folder of its list only when that folder is a repository itself.
    if (dir !== cwd && !own(dir, gitDir)) continue
    files.push(config, index)
    const list = yield [dir, 'config', '--local', '--name-only', '--list', '-z']
    if (list.failed) return [explain(list)]
    const names = list.stdout.split('\0').filter(Boolean)
    const odd = [...new Set(names.filter((k) => !PLAIN.test(k) && k !== 'core.worktree'))]
    if (odd.length) return no(dir, odd.slice(0, 6).join(', ') + (odd.length > 6 ? ' and more' : ''))
    // A repository without files of its own has nothing that Git could walk into.
    if (!top && /work tree/i.test(r.stderr)) continue
    if (!top) return [explain(r)]
    // The files of a repository lie where its .git lies. Settings that name another place would hand the files there to Git.
    if (names.includes('core.worktree') && !own(top, gitDir)) return no(dir, 'core.worktree')
    r = yield [top, 'ls-files', '-s', '-z']
    if (r.failed) return [explain(r)]
    for (const line of r.stdout.split('\0')) {
      if (!line.startsWith('160000 ')) continue
      const inner = path.join(top, line.slice(line.indexOf('\t') + 1))
      files.push(path.join(inner, '.git'))
      if (fs.existsSync(path.join(inner, '.git'))) todo.push(inner)
    }
  }
  return ['', files]
}
// folder -> the answer and the files it was read from. As long as these are the same, so is the answer.
const judged = new Map()
const known = (cwd) => { const old = judged.get(cwd); return old?.stamps.every(([f, s]) => stamp(f) === s) ? old : undefined }
const keep = (cwd, [answer, files]) => { if (files?.length) judged.set(cwd, { answer, stamps: files.map((f) => [f, stamp(f)]) }); return answer }
const call = (exe, [dir, ...args]) => [exe, ['--no-pager', ...calm, ...args], { cwd: dir, env: environment(), windowsHide: true, timeout: 10000, encoding: 'utf8', maxBuffer: 1 << 28 }]
// '' when Git may run in this folder, else the sentence for the person.
async function refused(cwd, exe = git) {
  const old = known(cwd)
  if (old) return old.answer
  const it = walk(cwd)
  let step = it.next()
  while (!step.done) step = it.next(await new Promise((done) => execFile(...call(exe, step.value), (e, stdout, stderr) => done({ failed: !!e, code: e?.code, killed: e?.killed, stdout: String(stdout), stderr: String(stderr) }))))
  return keep(cwd, step.value)
}
// The same answer at once, for the check that decides whether a step needs a question.
function plain(cwd, exe = git) {
  const old = known(cwd)
  if (old) return !old.answer
  const it = walk(cwd)
  let step = it.next()
  while (!step.done) {
    const r = spawnSync(...call(exe, step.value))
    step = it.next({ failed: !!r.error || r.status !== 0, code: r.error?.code, killed: r.error?.code === 'ETIMEDOUT', stdout: String(r.stdout || ''), stderr: String(r.stderr || '') })
  }
  return !keep(cwd, step.value)
}
async function execute(exe, args, cwd, { timeout = 25000, allow = [], maxBuffer = 4 * 1024 * 1024 } = {}) {
  if (exe === git) {
    const no = await refused(cwd)
    if (no) throw Error(no)
  }
  try {
    return (
      await exec(exe, args, {
        cwd,
        env: environment(),
        windowsHide: true,
        timeout,
        maxBuffer,
        encoding: 'utf8',
      })
    ).stdout
  } catch (e) {
    if (allow.includes(e.code)) return e.stdout || ''
    throw Error(explain(e))
  }
}
const helper = "!'" + gh.replaceAll('\\', '/').replaceAll("'", "'\\''") + "' auth git-credential"
const flags = [
  '-c',
  'credential.helper=',
  '-c',
  'credential.https://github.com.helper=' + helper,
  '-c',
  'credential.interactive=false',
  '-c',
  'http.followRedirects=false',
  '-c',
  'core.quotepath=false',
  '-c',
  'color.ui=false',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
  ...calm,
]
const runGit = (cwd, args, opts) => execute(git, [...flags, ...args], cwd, opts)
const runHub = (args, opts) => execute(gh, args, path.dirname(gh), opts)
const account = async () => {
  const s = await runHub(
    [
      'auth',
      'status',
      '--active',
      '-h',
      'github.com',
      '--json',
      'hosts',
      '--jq',
      '.hosts["github.com"] | map(select(.active) | {login,ok:(.state=="success"),stored:(.tokenSource=="keyring")}) | .[0] // {}',
    ],
    { timeout: 180000 },
  )
  if (!s.trim()) return { login: '', ok: false }
  let a
  try {
    a = JSON.parse(s)
  } catch {
    throw Error('Could not read the GitHub account on this PC.')
  }
  return {
    login: /^[a-zA-Z0-9_-]{1,64}$/.test(a.login || '') ? a.login : '',
    ok: !!a.ok && !!a.login,
    stored: !!a.stored,
  }
}
class Login {
  constructor(start = spawn) {
    this.start = start
  }
  status() {
    return this.child ? { waiting: true, code: this.code || '' } : { waiting: false, error: this.error || '' }
  }
  cancel() {
    const old = this.child
    this.child = null
    this.error = this.code = ''
    clearTimeout(this.timer)
    if (old) old.kill()
  }
  begin() {
    if (this.child) return this.status()
    this.cancel()
    // Never forward login output, a token or a process error to either renderer.
    const c = (this.child = this.start(
      gh,
      ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https', '--skip-ssh-key'],
      {
        cwd: path.dirname(gh),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: environment(true),
      },
    ))
    const finish = (ok) => {
      if (this.child !== c) return
      this.cancel()
      if (!ok) this.error = 'Sign-in was not completed. Check your connection and try again.'
    }
    let tail = ''
    const read = (data) => {
      if (this.child !== c || this.code) return
      tail = (tail + String(data)).slice(-1024)
      const match = tail.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)
      if (match) {
        this.code = match[0]
        tail = ''
      }
    }
    c.stdout.on('data', read)
    c.stderr.on('data', read)
    c.once('error', () => finish(false))
    c.once('close', (code) => finish(code === 0))
    this.timer = setTimeout(() => finish(false), 15 * 60 * 1000)
    return this.status()
  }
}
module.exports = { runGit, runHub, account, Login, environment, explain, calm, calmEnv, noHooks, refused, plain }
