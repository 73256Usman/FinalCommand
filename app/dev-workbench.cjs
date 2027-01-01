'use strict'
// First-class portable Git + GitHub CLI (git_ops) and Desktop IDE/Terminal launcher (desktop_ide).
// Uses bundled runtime/git and runtime/github on Windows and native git/gh on macOS/Linux.
const fs = require('node:fs'),
  path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const localTools = require('./local-tools.cjs')
const gitRuntime = require('./git-runtime.cjs')
const plat = require('./platform-env.cjs')

const root = path.resolve(__dirname, '..')
const gitBin = plat.isWin
  ? (fs.existsSync(path.join(root, 'runtime', 'git', 'cmd', 'git.exe'))
      ? path.join(root, 'runtime', 'git', 'cmd', 'git.exe')
      : 'git.exe')
  : 'git'
const ghBin = plat.isWin
  ? (fs.existsSync(path.join(root, 'runtime', 'github', 'bin', 'gh.exe'))
      ? path.join(root, 'runtime', 'github', 'bin', 'gh.exe')
      : 'gh.exe')
  : 'gh'

// A folder with videos takes minutes, and a Git that is ended halfway leaves its lock behind.
const LONG = 600000
async function runCmd(bin, args, cwd, timeoutMs = 45000, signal) {
  const started = Date.now()
  // As in the GitHub panel: nothing that the folder itself brings along is started, by Git or by gh, which starts Git.
  const env = { ...(plat.isWin ? gitRuntime.environment(false) : { ...process.env, GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' }), ...gitRuntime.calmEnv }
  if (bin === gitBin) {
    const what = args.find((a, i) => a !== '-c' && args[i - 1] !== '-c')
    // With it Git leaves new files in the folder when it sets them aside. Names of files say there themselves that they are literal.
    if (what === 'stash') delete env.GIT_LITERAL_PATHSPECS
    args = ['-c', 'core.quotepath=false', ...args]
  }
  const at = cwd && fs.existsSync(cwd) ? cwd : process.cwd()
  const no = await gitRuntime.refused(at, gitBin)
  if (no) return { exitCode: 1, durationMs: Date.now() - started, stdout: '', stderr: no }
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        cwd: at,
        env,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        const out = localTools.boundStream('git_ops', String(stdout || ''), 12000)
        const late = err && (err.name === 'AbortError' || (err.killed && err.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'))
        const errOut = localTools.boundStream('git_ops_err', (late ? `The app stopped waiting after ${Math.round((Date.now() - started) / 1000)} seconds. ${bin === gitBin ? 'Git may still be working. Wait some minutes, then look with action status before you try again, and do not delete its lock file. ' : ''}` : '') + String(stderr || ''), 4000)
        const result = {
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          durationMs: Date.now() - started,
          stdout: out.text,
          stderr: errOut.text,
          ...(out.spillPath ? { spillPath: out.spillPath } : {}),
        }
        // The whole text, for counting and reading. It is not listed, so it never goes to the model.
        resolve(Object.defineProperty(result, 'raw', { value: { out: String(stdout || ''), err: String(stderr || '') } }))
      },
    )
  })
}

function gitWithCreds(args) {
  if (!plat.isWin || !fs.existsSync(ghBin)) return args
  const helper = "!'" + ghBin.replaceAll('\\', '/').replaceAll("'", "'\\''") + "' auth git-credential"
  return [
    '-c', 'credential.helper=',
    '-c', 'credential.https://github.com.helper=' + helper,
    '-c', 'credential.interactive=false',
    ...args,
  ]
}
// Every changed file with its two letters. Only -z gives a name with a space or an umlaut as it is, but counted from the top.
async function changes(dir, signal, names = []) {
  const up = '/' + (await runCmd(gitBin, ['rev-parse', '--show-prefix'], dir, 10000, signal)).raw.out.trim(), here = (f) => path.posix.relative(up, '/' + f)
  const r = await runCmd(gitBin, ['status', '--porcelain=v1', '-z', '-uall', ...(names.length ? ['--', ...names] : [])], dir, 60000, signal)
  const rows = r.raw.out.split('\0').filter(Boolean), files = []
  for (let i = 0; i < rows.length; i++) files.push({ code: rows[i].slice(0, 2), file: here(rows[i].slice(3)), ...(/[RC]/.test(rows[i].slice(0, 2)) && { from: here(rows[++i]) }) })
  return { r, files, staged: files.filter((x) => /^[^ ?]/.test(x.code)), fresh: files.filter((x) => x.code === '??'), open: files.filter((x) => /U|AA|DD/.test(x.code)) }
}
const some = (files) => files.slice(0, 8).map((x) => x.file).join(', ') + (files.length > 8 ? ' and others' : '')
// Everything that goes into a commit passes here. What is wrong shows only now, so it has to be told now.
async function add(dir, names, signal) {
  const { open } = await changes(dir, signal, names)
  if (open.length) {
    // Marking a file takes it for solved, so afterwards Git no longer refuses.
    const clash = open.filter((x) => { try { return /^<{7}(?: |\r?$)/m.test(fs.readFileSync(path.resolve(dir, x.file), 'utf8')) } catch { return false } })
    if (clash.length) return { exitCode: 1, error: `Nothing was committed. Two versions stand in ${some(clash)}, between lines with <<<<<<< and >>>>>>>. Ask which one is right, keep those lines, take the marks out and commit again.` }
  }
  // Excel and Word lock a small file of their own beside each open document, and one locked file stops all others.
  try {
    const file = path.resolve(dir, (await runCmd(gitBin, ['rev-parse', '--git-path', 'info/exclude'], dir, 10000, signal)).raw.out.trim()), has = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    if (!has.includes('~$*')) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, (has && !has.endsWith('\n') ? '\n' : '') + '~$*\n') }
  } catch {}
  const r = await runCmd(gitBin, ['add', ...(names.length ? ['--', ...names] : ['-A'])], dir, LONG, signal)
  if (r.exitCode) return { exitCode: r.exitCode, error: 'Nothing was committed. ' + (/permission denied/i.test(r.raw.err) ? 'Close the file in the other program and try again. ' : /index\.lock/.test(r.raw.err) ? 'Git is still busy in this folder. Wait a minute and try again, and do not delete its lock file. ' : '') + r.stderr.trim() }
  const own = [...r.raw.err.matchAll(/adding embedded git repository: (.+)/g)].map((m) => ({ file: m[1].trim() }))
  return own.length ? { ...r, note: `${some(own)}: a repository of its own inside this one, so its files are not in this commit and would be missing after a push. Tell the person.` } : r
}
// Git on this PC may know no name yet. The Windows name is no invention, and it is only set for this repository.
async function identity(dir, signal) {
  const known = await runCmd(gitBin, ['var', 'GIT_AUTHOR_IDENT'], dir, 8000, signal)
  if (!known.exitCode || !/identity unknown|unable to auto-detect email address|empty ident name/i.test(known.stderr)) return ''
  let user = 'user'
  try { user = require('node:os').userInfo().username || user } catch {}
  const mail = (user.replace(/[^\w.-]+/g, '.').replace(/^\.+|\.+$/g, '') || 'user') + '@localhost'
  await runCmd(gitBin, ['config', 'user.name', user], dir, 8000, signal)
  await runCmd(gitBin, ['config', 'user.email', mail], dir, 8000, signal)
  return `Git had no name for commits on this PC, so this repository now uses ${user} <${mail}>. Tell the person, so that they can change it.`
}
// The app itself keeps ssh off: the keys of the person are not within its reach.
async function far(r, dir, signal) {
  // Git would work in such a folder on this PC, with the settings and the programs that lie there.
  if (/transport 'file' not allowed/.test(r.stderr)) return { ...r, note: 'The server of this repository is a folder, on this PC, on a stick or in the network. FinalCommand reaches a server only by https. Tell the person that this step has to be done with Git itself, outside of FinalCommand.' }
  if (!/transport 'ssh' not allowed/.test(r.stderr)) return r
  const at = /github\.com[:/]+(.+?)(?:\.git)?\/?$/.exec((await runCmd(gitBin, ['remote', 'get-url', 'origin'], dir, 5000, signal)).raw.out.trim())
  return { ...r, note: `FinalCommand reaches a server only by https, and this repository has an SSH address. With the consent of the person change it: git remote set-url origin https://github.com/${at?.[1] || 'owner/name'}.git` }
}

const NEEDS = new Set(['status', 'diff', 'log', 'branch', 'checkout', 'stage', 'commit', 'merge', 'revert', 'fetch', 'pull', 'push', 'stash', 'pr_create', 'pr_list', 'pr_view', 'issue_list', 'issue_create'])
// These can also be asked about a repository on GitHub that is not in the project.
const HUB = new Set(['pr_list', 'pr_view', 'issue_list', 'issue_create'])
// owner/name out of a name or an address, also of one pull request in it.
const slug = (s) => /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:)?([\w-]+\/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(s)?.[1] || ''
// Repositories below a folder, not deeper than a project goes.
function repositories(top) {
  const out = []
  const walk = (dir, deep) => {
    let all = []
    try { all = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    if (deep && all.some((e) => e.name === '.git')) return void out.push(dir)
    if (deep < 4 && out.length < 20) for (const e of all) if (e.isDirectory() && !/^(?:node_modules|\.git|\.venv|venv|__pycache__)$/i.test(e.name)) walk(path.join(dir, e.name), deep + 1)
  }
  walk(top, 0)
  return out
}
const isApp = (dir) => path.relative(root, dir) === ''
// The repository that a folder without one lies in, as Git and gh find it.
const above = (dir) => { for (let d = path.dirname(dir); ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git'))) return d
    if (d === path.dirname(d)) return '' } }

async function gitOps(args = {}, cwd, signal, sid = 'default') {
  let action = String(args.action || 'status').trim().toLowerCase()
  if (['account', 'auth', 'user', 'profile', 'login_status', 'me'].includes(action)) action = 'auth_status'
  else if (['repos', 'list_repos', 'repositories', 'my_repos'].includes(action)) action = 'repo_list'
  else if (['commits', 'history'].includes(action)) action = 'log'
  else if (['branches', 'create_branch'].includes(action)) action = 'branch'
  else if (['prs', 'pull_requests', 'list_prs'].includes(action)) action = 'pr_list'
  else if (['issues', 'list_issues'].includes(action)) action = 'issue_list'
  else if (['add'].includes(action)) action = 'stage'
  else if (['restore', 'switch'].includes(action)) action = 'checkout'
  else if (['stash_pop', 'unstash', 'stash_list'].includes(action)) (args = { ...args, op: action === 'stash_list' ? 'list' : 'pop' }), (action = 'stash')
  else if (['merge_abort', 'abort_merge'].includes(action)) (args = { ...args, op: 'abort' }), (action = 'merge')
  const norm = {
    ...args,
    owner: args.owner || args.username || args.user || (action === 'repo_list' ? args.repo || args.url : ''),
    repo: args.repo || args.repository || args.url || '',
    name: args.name || args.branch || '',
    file: args.file || args.file_path || args.path || '',
  }
  args = norm
  const place = args.folder || args.cwd || args.dir || (action === 'init' ? args.dest || args.file : '')
  let dir = place ? path.resolve(cwd || process.cwd(), String(place)) : (cwd || process.cwd())
  if (place && !fs.existsSync(dir)) {
    if (action !== 'init') return { error: `The folder ${place} does not exist.` }
    fs.mkdirSync(dir, { recursive: true })
  }
  let target = ''
  if (HUB.has(action)) {
    const said = String(args.repo).trim()
    target = slug(said) || slug(`${args.owner}/${said}`) || (action === 'pr_view' && /^https?:/i.test(args.ref) ? slug(String(args.ref)) : '')
    if (said && !target) return { error: `repo has to be owner/name of a repository on GitHub, not ${said}. Leave it out for the repository of this project. Nothing was done.` }
    if (action === 'pr_view' && !args.ref) args.ref = /\/pull\/(\d+)/.exec(said)?.[1]
  }
  // Without a folder, Git would stop here, or worse, use a repository somewhere above the project. The one of this app
  // is above every project, so a folder that was named must not lead there either, unless the person works on the app itself.
  let used = ''
  const base = path.resolve(cwd || process.cwd())
  if (NEEDS.has(action) && !target && !fs.existsSync(path.join(dir, '.git'))) {
    const up = above(dir), astray = !up || isApp(up)
    if (!place || (up && astray && !isApp(base))) {
      const below = repositories(dir), name = (f) => path.relative(base, f).replaceAll('\\', '/')
      if (below.length === 1) (used = name(below[0])), (dir = below[0])
      else if (below.length) return { error: `Which repository? This project holds ${below.length}: ${below.slice(0, 8).map(name).join(', ')}. Call git_ops again with the same action and folder set to one of them. Nothing was done.` }
      else if (astray) return { error: `There is no Git repository in ${place ? `the folder ${place}` : 'this project yet'}, so ${action} did nothing. ${HUB.has(action) ? 'This action works on GitHub only. For a repository there set repo to its owner/name.' : 'Start one with action init and folder set to the folder that shall become the repository.'}` }
    }
  }
  if (used) { const { error, ...rest } = await gitOps({ ...args, action, folder: used }, cwd, signal, sid); return { ...(error ? { error } : {}), repositoryFolder: used, ...rest } }
  // Models also name a file as seen from the project, or give the folder of the repository as the file.
  const near = (f) => { const seen = path.resolve(cwd || process.cwd(), f), way = path.relative(dir, seen); return !fs.existsSync(path.resolve(dir, f)) && fs.existsSync(seen) && !way.startsWith('..') && !path.isAbsolute(way) ? way : f }
  args.file = args.file && ![path.resolve(dir, String(args.file)), path.resolve(cwd || process.cwd(), String(args.file))].includes(dir) ? near(String(args.file)) : ''
  const files = args.files?.length ? [args.files].flat().map((f) => near(String(f))) : args.file ? [args.file] : []
  if (files.length === 1) args.file = files[0]
  // A commit is taken back by a new commit, a file by its older version.
  if (action === 'revert' && files.length) action = 'checkout'

  // Said once and in words, instead of an empty result from each call below.
  const no = await gitRuntime.refused(dir, gitBin)
  if (no) return { action, error: no }

  if (action === 'auth_status' || action === 'whoami') {
    const r = await runCmd(ghBin, ['auth', 'status'], dir, 15000, signal)
    const signedIn = r.exitCode === 0
    let profile = null
    if (signedIn) {
      const u = await runCmd(ghBin, ['api', 'user'], dir, 15000, signal)
      if (u.exitCode === 0) {
        try {
          const d = JSON.parse(u.stdout)
          profile = {
            username: d.login,
            name: d.name || '',
            url: d.html_url || '',
            publicRepos: d.public_repos ?? 0,
            privateRepos: d.total_private_repos ?? 0,
          }
        } catch {}
      }
    }
    return {
      action,
      signedIn,
      ...(profile ? { profile } : {}),
      canReadWriteRepos: signedIn,
      hint: signedIn ? 'Use git_ops(action="repo_list") to list your public and private repositories.' : 'Sign in via Settings -> Connectors -> GitHub.',
      output: (r.stdout + '\n' + r.stderr).trim(),
    }
  }
  if (action === 'repo_list') {
    const owner = String(args.owner || args.user || '').trim().replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/\/.*$/, '')
    const limit = String(Math.max(1, Math.min(50, Number(args.limit) || 25)))
    const cmd = [
      'repo', 'list',
      ...(owner ? [owner] : []),
      '--limit', limit,
      '--json', 'nameWithOwner,description,isPrivate,updatedAt,url,primaryLanguage',
    ]
    const r = await runCmd(ghBin, cmd, dir, 25000, signal)
    if (r.exitCode === 0) {
      try {
        const repos = JSON.parse(r.raw.out).map((x) => ({
          repo: x.nameWithOwner,
          private: !!x.isPrivate,
          language: x.primaryLanguage?.name || '',
          description: (x.description || '').slice(0, 120),
          updatedAt: x.updatedAt || '',
          url: x.url || '',
        }))
        return { action, owner: owner || 'authenticated_user', count: repos.length, repos }
      } catch {}
    }
    return { action, ...r }
  }
  if (action === 'repo_view') {
    const repo = String(args.repo || args.url || '').trim().replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '')
    if (!repo) return { error: 'repo (owner/name) is required for repo_view.' }
    const r = await runCmd(ghBin, ['repo', 'view', repo, '--json', 'nameWithOwner,description,url,isPrivate,stargazerCount,defaultBranchRef,updatedAt'], dir, 20000, signal)
    if (r.exitCode === 0) {
      try { return { action, ...JSON.parse(r.raw.out) } } catch {}
    }
    return { action, ...r }
  }
  if (action === 'repo_create') {
    const name = String(args.name || '').trim()
    if (!name) return { error: 'name is required for repo_create.' }
    const vis = args.public ? '--public' : '--private'
    const cmd = ['repo', 'create', name, vis]
    if (args.description) cmd.push('--description', String(args.description))
    return { action, ...(await runCmd(ghBin, cmd, dir, 30000, signal)) }
  }
  if (action === 'status') {
    const branch = (await runCmd(gitBin, ['symbolic-ref', '--short', '-q', 'HEAD'], dir, 10000, signal)).stdout.trim()
    const { r: st, files, open } = await changes(dir, signal)
    if (st.exitCode !== 0) return { action, isRepo: false, error: st.stderr || 'Not a git repository.' }
    const remote = await runCmd(gitBin, ['remote', 'get-url', 'origin'], dir, 5000, signal)
    const merging = !(await runCmd(gitBin, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], dir, 8000, signal)).exitCode
    return {
      action,
      isRepo: true,
      ...(merging && { merging, next: (open.length ? `A merge is open, and two versions met in ${some(open)}. Take out the marks there, keep the right lines, then finish` : 'A merge is open and every file is solved. Finish it') + ' with action commit. To give it up use action merge with op "abort".' }),
      branch: branch || 'no branch',
      ...(!branch && { note: 'An older version is open and no branch, so a commit made now is easily lost. Go back with checkout and the name of the branch, or make a new one with action branch.' }),
      remote: remote.exitCode === 0 ? remote.stdout.trim() : '',
      changedCount: files.length,
      ...(files.length > 120 && { listed: 120 }),
      files: files.slice(0, 120).map((x) => ({ ...x, code: x.code.trim() })),
    }
  }
  if (action === 'diff') {
    const extra = []
    if (args.staged) extra.push('--cached')
    if (args.ref) extra.push(String(args.ref))
    if (args.file) extra.push('--', String(args.file))
    const stat = await runCmd(gitBin, ['diff', '--stat', ...extra], dir, 15000, signal)
    const patch = await runCmd(gitBin, ['diff', '--no-color', ...extra], dir, 20000, signal)
    if (patch.exitCode && patch.stderr) return { action, error: patch.stderr.trim() }
    let note = ''
    if (!patch.raw.out) {
      const { files, staged, fresh } = await changes(dir, signal, args.file ? [args.file] : []), later = files.filter((x) => /^[^?][^ ]/.test(x.code)), said = []
      if (staged.length && !args.staged && !args.ref) said.push(`${staged.length} staged (see them with staged true)`)
      if (later.length && args.staged) said.push(`${later.length} changed but not staged (see them without staged)`)
      if (fresh.length) said.push(`${fresh.length} new, which Git compares only once they are staged: ${some(fresh)}`)
      if (said.length) note = `No difference here, but there are changes: ${said.join('; ')}.`
      else if (args.file && !fs.existsSync(path.resolve(dir, args.file))) note = `There is no file ${args.file} here. Action status shows the names of the changed ones.`
    }
    return {
      action,
      ...(note && { note }),
      stat: stat.stdout.trim(),
      diff: patch.stdout,
      ...(patch.spillPath ? { spillPath: patch.spillPath } : {}),
    }
  }
  if (action === 'log') {
    const n = Math.max(1, Math.min(40, Number(args.limit) || 12))
    const r = await runCmd(gitBin, ['log', `-n`, String(n), '--oneline', '--decorate'], dir, 15000, signal)
    return { action, commits: r.stdout.trim().split(/\r?\n/).filter(Boolean), exitCode: r.exitCode, stderr: r.stderr }
  }
  if (action === 'branch') {
    if (args.name) {
      const r = await runCmd(gitBin, ['checkout', '-b', String(args.name)], dir, LONG, signal)
      return { action, created: r.exitCode === 0, branch: args.name, ...r }
    }
    const r = await runCmd(gitBin, ['branch', '-a'], dir, 10000, signal)
    return { action, branches: r.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean) }
  }
  if (action === 'checkout') {
    // An option such as -f is no version and would drop changes.
    const to = String(args.ref || args.name || '').replace(/^-.+/, ''), full = args.file && path.resolve(dir, args.file)
    if (files.length > 1) return { error: 'checkout takes one file at a time, so nothing was changed. Call it once for each file.' }
    if (!to && !full) return { error: 'ref/name or file is required for checkout. Nothing was changed. To set all changes aside use action stash, which keeps them.' }
    if (full && fs.statSync(full, { throwIfNoEntry: false })?.isDirectory()) return { error: `${args.file} is a folder, so nothing was changed. Name one file. To open another version of the whole repository leave file out.` }
    // Git keeps nothing of what was not committed, so the app does.
    const was = full && localTools.captureOriginal('git_ops', full)
    if (full && !was && (await changes(dir, signal, [args.file])).files.length) return { error: `${args.file} holds changes that are in no commit and is too large to keep a copy, so nothing was done. Commit it first, or set it aside with action stash.` }
    // Without the two dashes Git takes a name that is no version for a file and drops its changes. The older file is not staged, or the next commit would hold only that.
    const r = await runCmd(gitBin, full ? ['restore', '--overlay', '--source', to || 'HEAD', '--', args.file] : ['checkout', to, '--'], dir, LONG, signal)
    if (full && !r.exitCode) await runCmd(gitBin, ['reset', '-q', '--', args.file], dir, 60000, signal)
    if (full && !r.exitCode && localTools.saveUndo(sid, was)) r.note = 'The file as it was before is kept. workspace_undo with undo_file brings it back.'
    // Not made on its own: the name may as well be mistyped.
    if (!full && fs.statSync(path.resolve(dir, to), { throwIfNoEntry: false })?.isFile() && r.exitCode) r.note = `${to} is a file, so nothing was changed. Give it as file, and the version as ref.`
    else if (!full && /invalid reference/.test(r.stderr)) {
      const there = (await runCmd(gitBin, ['branch', '--format=%(refname:short)'], dir, 10000, signal)).stdout.trim().split(/\r?\n/).filter(Boolean)
      r.note = `There is no branch ${to}. Branches here: ${there.slice(0, 20).join(', ') || 'none'}. To make it and switch to it in one step use action "branch" with name "${to}".`
    }
    return { action, ...r }
  }
  if (action === 'clone') {
    const repo = String(args.repo || args.url || '').trim()
    if (!repo) return { error: 'repo (owner/name or https://github.com/...) is required for clone.' }
    const url = /^https?:\/\//i.test(repo) ? repo : `https://github.com/${repo.replace(/\.git$/i, '')}.git`
    const destName = String(args.dest || path.basename(url, '.git')).replace(/[^\w.-]/g, '_')
    const destPath = path.isAbsolute(destName) ? destName : path.resolve(dir, destName)
    const r = await runCmd(gitBin, gitWithCreds(['clone', '--depth', String(args.depth || 50), url, destPath]), dir, LONG, signal)
    return { action, url, destination: destPath, ...r }
  }
  if (action === 'stage') {
    return { action, ...(await add(dir, files.length ? files : ['.'], signal)) }
  }
  if (action === 'commit') {
    const msg = String(args.message || '').trim(), notes = []
    if (!msg) return { error: 'message is required for commit.' }
    const { staged, open } = files.length ? {} : await changes(dir, signal), part = files.length || staged.length
    // What was staged before was chosen. Of a merge only the solved files are still missing.
    if (files.length || open.length || !staged.length) {
      const r = await add(dir, files.length ? files : open.map((x) => x.file), signal)
      if (r.error) return { action, ...r }
      // Of a workbook or a picture Git leaves only the own version, and no marks show that there is a second one.
      notes.push(r.note, open?.length && `Two versions met in ${some(open)}. The one that is in the folder now was taken.`)
    }
    notes.push(await identity(dir, signal))
    const done = await runCmd(gitBin, ['commit', '-m', msg, ...(files.length ? ['--', ...files] : [])], dir, LONG, signal)
    const left = part && !done.exitCode ? (await changes(dir, signal)).files : []
    if (left.length) notes.push(`${files.length ? '' : 'Only what was staged before was taken. '}Not in this commit: ${some(left)}.`)
    const note = notes.filter(Boolean).join(' ')
    return { action, ...done, ...(note && { note }) }
  }
  if (action === 'revert') {
    const ref = String(args.ref || args.name || ''), half = () => runCmd(gitBin, ['rev-parse', '-q', '--verify', 'REVERT_HEAD'], dir, 8000, signal)
    if (!ref) return { error: 'ref is required for revert: the commit to take back, as action log shows it.' }
    const note = await identity(dir, signal), before = await half(), r = await runCmd(gitBin, ['revert', '--no-edit', ref], dir, LONG, signal)
    if (r.exitCode && before.exitCode && !(await half()).exitCode) {
      await runCmd(gitBin, ['revert', '--abort'], dir, LONG, signal)
      return { action, ...r, note: 'Nothing was changed. This commit cannot be taken back by itself, because later commits changed the same lines or it is taken back already. Change the files by hand and commit them.' }
    }
    return { action, ...r, ...(note && { note }) }
  }
  if (action === 'merge') {
    const into = (await runCmd(gitBin, ['symbolic-ref', '--short', '-q', 'HEAD'], dir, 10000, signal)).stdout.trim(), busy = !(await runCmd(gitBin, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], dir, 8000, signal)).exitCode
    if (/^abort$/i.test(args.op || '')) return busy ? { action, op: 'abort', into, ...(await runCmd(gitBin, ['merge', '--abort'], dir, LONG, signal)) } : { error: 'No merge is open, so there is nothing to give up.' }
    const ref = String(args.ref || args.name || '').replace(/^-.*/, '')
    if (busy) return { error: 'A merge is open already. Solve the files that action status shows with UU or AA, then use action commit. To give it up use action merge with op "abort".' }
    if (!ref) return { error: 'ref is required for merge: the branch to bring into the one that is open.' }
    if (!into) return { error: 'No branch is open, so nothing was merged. Open the branch that shall get the changes with action checkout first.' }
    if (ref === into) return { error: `${into} is the branch that is open, so nothing was merged. ref is the other branch, the one whose changes come into ${into}.` }
    const note = await identity(dir, signal), r = await runCmd(gitBin, ['merge', '--no-edit', ref], dir, LONG, signal), { open } = r.exitCode ? await changes(dir, signal) : { open: [] }
    if (open.length) return { action, into, exitCode: r.exitCode, error: `The merge is not finished: two versions met in ${some(open)}.`, conflicts: open.slice(0, 60).map((x) => x.file), note: `Read each of these files. Between <<<<<<< and ======= stands the version of ${into}, down to >>>>>>> the one of ${ref}. Keep the lines that the person wants with edit and take the three marks out, then finish with action commit. To give up use action merge with op "abort".` }
    return { action, into, merged: ref, ...r, ...(note && { note }) }
  }
  if (action === 'fetch') return { action, ...(await far(await runCmd(gitBin, gitWithCreds(['fetch', '--no-recurse-submodules']), dir, LONG, signal), dir, signal)) }
  if (action === 'pull') {
    const r = await runCmd(gitBin, gitWithCreds(['pull', '--ff-only']), dir, LONG, signal)
    return { action, ...(await far(r, dir, signal)) }
  }
  if (action === 'push') {
    if (/^\s*-/.test(String(args.branch || ''))) return { error: 'branch has to be the name of a branch. Nothing was sent.' }
    const extra = args.setUpstream ? ['-u', 'origin', String(args.branch || 'HEAD')] : []
    const r = await runCmd(gitBin, gitWithCreds(['push', ...extra]), dir, LONG, signal)
    return { action, ...(await far(r, dir, signal)) }
  }
  const at = target ? ['-R', target] : [], most = String(Math.max(1, Math.min(50, Math.trunc(Number(args.limit)) || 15)))
  if (action === 'pr_list') {
    const r = await runCmd(ghBin, ['pr', 'list', '--limit', most, ...at], dir, 25000, signal)
    return { action, ...r }
  }
  if (action === 'pr_create') {
    const title = String(args.title || '').trim()
    if (!title) return { error: 'title is required for pr_create.' }
    const cmd = ['pr', 'create', '--title', title, '--body', String(args.body || '')]
    if (args.base) cmd.push('--base', String(args.base))
    if (args.draft) cmd.push('--draft')
    return { action, ...(await runCmd(ghBin, cmd, dir, 35000, signal)) }
  }
  if (action === 'issue_list') {
    const r = await runCmd(ghBin, ['issue', 'list', '--limit', most, ...at], dir, 25000, signal)
    return { action, ...r }
  }
  if (action === 'init') {
    const r = await runCmd(gitBin, ['init', '-b', String(args.name || 'main')], dir, 15000, signal)
    // The model has to see at once when this is not the folder it was asked for.
    return { action, repositoryFolder: dir, holds: fs.readdirSync(dir).filter((f) => f !== '.git').slice(0, 12), ...r }
  }
  if (action === 'stash') {
    const said = String(args.op || (/^(?:pop|list)$/i.test(args.name) ? args.name : 'push')).toLowerCase(), op = { save: 'push', apply: 'pop' }[said] || said
    if (!['push', 'pop', 'list'].includes(op)) return { error: `op has to be push, pop or list for stash, not ${said}. Nothing was changed.` }
    return { action, op, ...(await runCmd(gitBin, ['stash', op, ...(op === 'push' ? ['-u', ...(files.length ? ['--', ...files.map((f) => ':(literal)' + f.replaceAll('\\', '/'))] : [])] : [])], dir, LONG, signal)) }
  }
  if (action === 'pr_view') {
    const cmd = ['pr', 'view', ...(args.ref ? [String(args.ref)] : []), '--json', 'number,title,state,url,body,author,headRefName,baseRefName', ...at]
    const r = await runCmd(ghBin, cmd, dir, 25000, signal)
    if (r.exitCode === 0) { try { return { action, ...JSON.parse(r.stdout) } } catch {} }
    return { action, ...r }
  }
  if (action === 'issue_create') {
    const title = String(args.title || '').trim()
    if (!title) return { error: 'title is required for issue_create.' }
    const r = await runCmd(ghBin, ['issue', 'create', '--title', title, '--body', String(args.body || ''), ...at], dir, 30000, signal)
    return { action, ...r }
  }
  return {
    error: 'Unknown git_ops action. Use: auth_status, repo_list, repo_view, repo_create, init, status, diff, log, branch, checkout, stash, clone, stage, commit, merge, revert, fetch, pull, push, pr_list, pr_view, pr_create, issue_list, or issue_create.',
  }
}

// Live diff summary for the minimal dark Changes/Diff UI panel
function detectDesktopIdes() {
  const found = {}
  // The chat program has private folders of its own. The programs of the person lie in theirs.
  const localApp = process.env.FC_USER_HOME ? path.join(process.env.FC_USER_HOME, 'AppData', 'Local') : process.env.LOCALAPPDATA || ''
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files'
  const candidates = plat.isWin
    ? {
        vscode: [
          path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
          path.join(progFiles, 'Microsoft VS Code', 'Code.exe'),
          path.join(localApp, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'),
        ],
        cursor: [
          path.join(localApp, 'Programs', 'cursor', 'Cursor.exe'),
          path.join(localApp, 'Programs', 'Cursor', 'Cursor.exe'),
        ],
        terminal: [
          path.join(localApp, 'Microsoft', 'WindowsApps', 'wt.exe'),
          path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ],
      }
    : plat.isMac
      ? {
          vscode: ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code', '/usr/local/bin/code'],
          cursor: ['/Applications/Cursor.app/Contents/Resources/app/bin/cursor', '/usr/local/bin/cursor'],
          terminal: ['/System/Applications/Utilities/Terminal.app'],
        }
      : {
          vscode: ['/usr/bin/code', '/usr/local/bin/code', '/snap/bin/code'],
          cursor: ['/usr/bin/cursor', '/usr/local/bin/cursor'],
          terminal: ['/usr/bin/x-terminal-emulator', '/usr/bin/gnome-terminal'],
        }
  for (const [k, list] of Object.entries(candidates)) {
    // Windows Terminal is a link that existsSync cannot follow.
    const hit = list.find((p) => { try { return p && fs.lstatSync(p, { throwIfNoEntry: false }) } catch { return false } })
    if (hit) found[k] = hit
  }
  return found
}

function launchDetached(exe, args, cwd, given = process.env, verbatim = false) {
  // A test run answers as always and opens no window on the screen of the person who works at this computer.
  if (process.env.FC_NO_WINDOWS) return
  let bin = exe
  let argv = args
  if (plat.isWin && /\.(?:cmd|bat)$/i.test(exe)) {
    bin = process.env.ComSpec || 'cmd.exe'
    argv = ['/d', '/c', exe, ...args]
  }
  const home = plat.isWin && process.env.FC_USER_HOME
  const env = home ? { ...given, USERPROFILE: home, HOME: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') } : given
  const child = spawn(bin, argv, { cwd, env, detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: verbatim })
  child.on('error', () => {}) // a program that does not start must not end the app
  child.unref()
}

// The permission question (file-access.cjs) is decided with this same answer, so a call never runs as something else than it was judged.
function ideAction(args) {
  let action = String(args?.action || '').trim().toLowerCase() || (args?.name ? 'open' : 'detect_ides')
  if (['vscode', 'code', 'vs_code'].includes(action)) action = 'open_vscode'
  else if (['cursor'].includes(action)) action = 'open_cursor'
  else if (['terminal', 'shell', 'pwsh', 'cmd'].includes(action)) action = 'open_terminal'
  else if (['folder', 'explorer', 'finder', 'open_dir'].includes(action)) action = 'open_folder'
  else if (['detect', 'list', 'check'].includes(action)) action = 'detect_ides'
  else if (/^(?:open|launch|start|run)(?:_(?:app|application|program|file|url|website|site|page|browser|it))?$/.test(action)) action = 'open'
  return action
}
async function desktopIde(args = {}, cwd, signal) {
  const action = ideAction(args)
  const ides = detectDesktopIdes()
  const base = cwd && fs.existsSync(cwd) ? cwd : process.cwd()
  const fileArg = args.file || args.file_path || args.path || ''
  const target = fileArg
    ? path.isAbsolute(fileArg)
      ? fileArg
      : path.resolve(base, fileArg)
    : base

  if (action === 'open') {
    const name = args.name || args.app || args.program || args.url || fileArg
    if (!name) return { error: 'Say in "name" what to open: a program, a file, a folder or a web address.' }
    return require('./open-thing.cjs').open(name, { cwd: base, signal, start: (exe, argv, verbatim) => launchDetached(exe, argv, base, process.env, verbatim) })
  }
  if (action === 'detect_ides') {
    return { installed: Object.keys(ides), paths: ides }
  }
  if (action === 'open_vscode' || action === 'open_cursor') {
    const key = action === 'open_cursor' ? 'cursor' : 'vscode'
    const exe = ides[key]
    if (!exe) return { error: `${key === 'cursor' ? 'Cursor' : 'VS Code'} was not found on this computer.` }
    const cliArgs = args.line && args.file ? ['-g', `${target}:${Number(args.line)}`] : [base, ...(args.file ? [target] : [])]
    launchDetached(exe, cliArgs, base)
    return { launched: key, target, workspace: base }
  }
  if (action === 'open_terminal') {
    if (plat.isWin) {
      // The folder is handed over as a place and never as words of a command: Windows Terminal splits its words at ";",
      // and PowerShell takes four more signs for a quote, so a part of a folder name could run as a command.
      if (ides.terminal && ides.terminal.toLowerCase().endsWith('wt.exe')) {
        launchDetached(ides.terminal, ['-d', '.'], base)
      } else {
        launchDetached('cmd.exe', ['/c', 'start', 'powershell.exe', '-NoExit', '-Command', 'Set-Location -LiteralPath $env:FC_HERE'], base, { ...process.env, FC_HERE: base })
      }
      return { launched: 'terminal', cwd: base }
    }
    if (plat.isMac) {
      launchDetached('open', ['-a', 'Terminal', base], base)
      return { launched: 'terminal', cwd: base }
    }
    if (ides.terminal) {
      launchDetached(ides.terminal, [], base)
      return { launched: 'terminal', cwd: base }
    }
    return { error: 'No terminal emulator detected.' }
  }
  if (action === 'open_folder') {
    // Explorer starts a file that it is handed, a program too. This step shows a folder: the one that holds a named file.
    const folder = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ? target : path.dirname(target)
    if (plat.isWin) launchDetached('explorer.exe', [folder], base)
    else if (plat.isMac) launchDetached('open', [folder], base)
    else launchDetached('xdg-open', [folder], base)
    return { opened: folder, ...(folder !== target && { note: `Only the folder was opened, in Explorer. ${path.basename(target)} itself is not open.${/\.(?:html?|svg|pdf|png|jpe?g|gif|webp)$/i.test(target) || require('./doc-page.cjs').shows(target) ? ' To show it to the person, use web_browser with action "open" and this file.' : ''}` }), ...(folder === target && { note: 'This is only the folder in Explorer, and no file or page is open. To show a page or a document to the person, use web_browser with action "open" and that file.' }) }
  }
  return { error: 'Unknown desktop_ide action. Use: open, detect_ides, open_vscode, open_cursor, open_terminal, or open_folder.' }
}

module.exports = { gitOps, repositories, desktopIde, ideAction, detectDesktopIdes }
