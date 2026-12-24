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

async function runCmd(bin, args, cwd, timeoutMs = 45000, signal) {
  const started = Date.now()
  // As in the GitHub panel: nothing that the folder itself brings along is started, by Git or by gh, which starts Git.
  const env = { ...(plat.isWin ? gitRuntime.environment(false) : { ...process.env, GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' }), ...gitRuntime.calmEnv }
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
        maxBuffer: 6 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        const out = localTools.boundStream('git_ops', String(stdout || ''), 12000)
        const errOut = localTools.boundStream('git_ops_err', String(stderr || ''), 4000)
        resolve({
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          durationMs: Date.now() - started,
          stdout: out.text,
          stderr: errOut.text,
          ...(out.spillPath ? { spillPath: out.spillPath } : {}),
        })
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
    '-c', 'core.quotepath=false',
    ...args,
  ]
}

const NEEDS = new Set(['status', 'diff', 'log', 'branch', 'checkout', 'stage', 'commit', 'pull', 'push', 'stash', 'pr_create'])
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
const within = (dir) => { for (let d = path.dirname(dir); ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git'))) return d !== root // never the repository of this app
    if (d === path.dirname(d)) return false } }

async function gitOps(args = {}, cwd, signal) {
  let action = String(args.action || 'status').trim().toLowerCase()
  if (['account', 'auth', 'user', 'profile', 'login_status', 'me'].includes(action)) action = 'auth_status'
  else if (['repos', 'list_repos', 'repositories', 'my_repos'].includes(action)) action = 'repo_list'
  else if (['commits', 'history'].includes(action)) action = 'log'
  else if (['branches', 'create_branch'].includes(action)) action = 'branch'
  else if (['prs', 'pull_requests', 'list_prs'].includes(action)) action = 'pr_list'
  else if (['issues', 'list_issues'].includes(action)) action = 'issue_list'
  else if (['add'].includes(action)) action = 'stage'
  else if (['revert', 'restore', 'switch'].includes(action)) action = 'checkout'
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
  // Without a folder, Git would stop here, or worse, use a repository somewhere above the project.
  let used = ''
  if (NEEDS.has(action) && !place && !fs.existsSync(path.join(dir, '.git'))) {
    const below = repositories(dir), name = (f) => path.relative(dir, f).replaceAll('\\', '/')
    if (below.length === 1) (used = name(below[0])), (dir = below[0])
    else if (below.length) return { error: `Which repository? This project holds ${below.length}: ${below.slice(0, 8).map(name).join(', ')}. Call git_ops again with the same action and folder set to one of them. Nothing was done.` }
    else if (!within(dir)) return { error: `There is no Git repository in this project yet, so ${action} did nothing. Start one with action init and folder set to the folder that shall become the repository.` }
  }
  if (used) { const { error, ...rest } = await gitOps({ ...args, action, folder: used }, cwd, signal); return { ...(error ? { error } : {}), repositoryFolder: used, ...rest } }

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
        const repos = JSON.parse(r.stdout).map((x) => ({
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
      try { return { action, ...JSON.parse(r.stdout) } } catch {}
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
    const branch = await runCmd(gitBin, ['rev-parse', '--abbrev-ref', 'HEAD'], dir, 10000, signal)
    const st = await runCmd(gitBin, ['status', '--porcelain=v1', '-uall'], dir, 15000, signal)
    if (st.exitCode !== 0) return { action, isRepo: false, error: st.stderr || 'Not a git repository.' }
    const files = st.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => ({ code: line.slice(0, 2).trim() || 'M', file: line.slice(3).trim() }))
    const remote = await runCmd(gitBin, ['remote', 'get-url', 'origin'], dir, 5000, signal)
    return {
      action,
      isRepo: true,
      branch: branch.exitCode === 0 ? branch.stdout.trim() : 'HEAD',
      remote: remote.exitCode === 0 ? remote.stdout.trim() : '',
      changedCount: files.length,
      files: files.slice(0, 120),
    }
  }
  if (action === 'diff') {
    const extra = []
    if (args.staged) extra.push('--cached')
    if (args.ref) extra.push(String(args.ref))
    if (args.file) extra.push('--', String(args.file))
    const stat = await runCmd(gitBin, ['diff', '--stat', ...extra], dir, 15000, signal)
    const patch = await runCmd(gitBin, ['diff', '--no-color', ...extra], dir, 20000, signal)
    return {
      action,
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
      const r = await runCmd(gitBin, ['checkout', '-b', String(args.name)], dir, 15000, signal)
      return { action, created: r.exitCode === 0, branch: args.name, ...r }
    }
    const r = await runCmd(gitBin, ['branch', '-a'], dir, 10000, signal)
    return { action, branches: r.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean) }
  }
  if (action === 'checkout') {
    if (!args.ref && !args.name && !args.file) return { error: 'ref/name or file is required for checkout.' }
    const cmd = args.file ? ['checkout', '--', String(args.file)] : ['checkout', String(args.ref || args.name)]
    const r = await runCmd(gitBin, cmd, dir, 15000, signal), to = String(args.ref || args.name || '')
    // Not made on its own: the name may as well be mistyped.
    if (!args.file && /did not match any file/.test(r.stderr)) {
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
    const r = await runCmd(gitBin, gitWithCreds(['clone', '--depth', String(args.depth || 50), url, destPath]), dir, 90000, signal)
    return { action, url, destination: destPath, ...r }
  }
  if (action === 'stage') {
    const targets = Array.isArray(args.files) && args.files.length ? args.files.map(String) : ['.']
    return { action, ...(await runCmd(gitBin, ['add', '--', ...targets], dir, 15000, signal)) }
  }
  if (action === 'commit') {
    const msg = String(args.message || '').trim()
    if (!msg) return { error: 'message is required for commit.' }
    if (args.stageAll !== false) {
      await runCmd(gitBin, ['add', '-A'], dir, 15000, signal)
    }
    const done = await runCmd(gitBin, ['commit', '-m', msg], dir, 20000, signal)
    if (!done.exitCode || !/Author identity unknown|unable to auto-detect email address|empty ident name/i.test(done.stderr)) return { action, ...done }
    // Git on this PC knows no name yet. The Windows name is no invention, and it is only set for this repository.
    let user = 'user'
    try { user = require('node:os').userInfo().username || user } catch {}
    const mail = (user.replace(/[^\w.-]+/g, '.').replace(/^\.+|\.+$/g, '') || 'user') + '@localhost'
    await runCmd(gitBin, ['config', 'user.name', user], dir, 8000, signal)
    await runCmd(gitBin, ['config', 'user.email', mail], dir, 8000, signal)
    return { action, ...(await runCmd(gitBin, ['commit', '-m', msg], dir, 20000, signal)), note: `Git had no name for commits on this PC, so this repository now uses ${user} <${mail}>. Tell the person, so that they can change it.` }
  }
  if (action === 'pull') {
    const r = await runCmd(gitBin, gitWithCreds(['pull', '--ff-only']), dir, 60000, signal)
    return { action, ...r }
  }
  if (action === 'push') {
    const extra = args.setUpstream ? ['-u', 'origin', String(args.branch || 'HEAD')] : []
    const r = await runCmd(gitBin, gitWithCreds(['push', ...extra]), dir, 60000, signal)
    return { action, ...r }
  }
  if (action === 'pr_list') {
    const r = await runCmd(ghBin, ['pr', 'list', '--limit', '15'], dir, 25000, signal)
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
    const r = await runCmd(ghBin, ['issue', 'list', '--limit', '15'], dir, 25000, signal)
    return { action, ...r }
  }
  if (action === 'init') {
    const r = await runCmd(gitBin, ['init', '-b', String(args.name || 'main')], dir, 15000, signal)
    // The model has to see at once when this is not the folder it was asked for.
    return { action, repositoryFolder: dir, holds: fs.readdirSync(dir).filter((f) => f !== '.git').slice(0, 12), ...r }
  }
  if (action === 'stash') {
    const sub = String(args.op || 'push').toLowerCase()
    const cmd = sub === 'pop' ? ['stash', 'pop'] : sub === 'list' ? ['stash', 'list'] : ['stash', 'push', '-u']
    return { action, op: sub, ...(await runCmd(gitBin, cmd, dir, 15000, signal)) }
  }
  if (action === 'pr_view') {
    const cmd = ['pr', 'view', ...(args.ref ? [String(args.ref)] : []), '--json', 'number,title,state,url,body,author,headRefName,baseRefName']
    const r = await runCmd(ghBin, cmd, dir, 25000, signal)
    if (r.exitCode === 0) { try { return { action, ...JSON.parse(r.stdout) } } catch {} }
    return { action, ...r }
  }
  if (action === 'issue_create') {
    const title = String(args.title || '').trim()
    if (!title) return { error: 'title is required for issue_create.' }
    const r = await runCmd(ghBin, ['issue', 'create', '--title', title, '--body', String(args.body || '')], dir, 30000, signal)
    return { action, ...r }
  }
  return {
    error: 'Unknown git_ops action. Use: auth_status, repo_list, repo_view, repo_create, init, status, diff, log, branch, checkout, stash, clone, stage, commit, pull, push, pr_list, pr_view, pr_create, issue_list, or issue_create.',
  }
}

// Live diff summary for the minimal dark Changes/Diff UI panel
function detectDesktopIdes() {
  const found = {}
  const localApp = process.env.LOCALAPPDATA || ''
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
    const hit = list.find((p) => p && fs.existsSync(p))
    if (hit) found[k] = hit
  }
  return found
}

function launchDetached(exe, args, cwd, env) {
  let bin = exe
  let argv = args
  if (plat.isWin && /\.(?:cmd|bat)$/i.test(exe)) {
    bin = process.env.ComSpec || 'cmd.exe'
    argv = ['/d', '/c', exe, ...args]
  }
  const child = spawn(bin, argv, { cwd, env, detached: true, stdio: 'ignore', windowsHide: false })
  child.unref()
}

async function desktopIde(args = {}, cwd) {
  let action = String(args.action || 'detect_ides').trim().toLowerCase()
  if (['vscode', 'code', 'vs_code'].includes(action)) action = 'open_vscode'
  else if (['cursor'].includes(action)) action = 'open_cursor'
  else if (['terminal', 'shell', 'pwsh', 'cmd'].includes(action)) action = 'open_terminal'
  else if (['folder', 'explorer', 'finder', 'open_dir'].includes(action)) action = 'open_folder'
  else if (['detect', 'list', 'check'].includes(action)) action = 'detect_ides'
  const ides = detectDesktopIdes()
  const base = cwd && fs.existsSync(cwd) ? cwd : process.cwd()
  const fileArg = args.file || args.file_path || args.path || ''
  const target = fileArg
    ? path.isAbsolute(fileArg)
      ? fileArg
      : path.resolve(base, fileArg)
    : base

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
    return { opened: folder }
  }
  return { error: 'Unknown desktop_ide action. Use: detect_ides, open_vscode, open_cursor, open_terminal, or open_folder.' }
}

module.exports = { gitOps, desktopIde, detectDesktopIdes }
