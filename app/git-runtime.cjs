'use strict'
const path = require('node:path')
const { spawn, execFile } = require('node:child_process')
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
async function execute(exe, args, cwd, { timeout = 25000, allow = [], maxBuffer = 4 * 1024 * 1024 } = {}) {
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
  'core.fsmonitor=false',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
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
module.exports = { runGit, runHub, account, Login, environment, explain }
