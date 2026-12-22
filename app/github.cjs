'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const runtime = require('./git-runtime.cjs')
const safeName =
  /^(?!\.{1,2}$)(?!.*[. ]$)(?!con(?:\.|$)|prn(?:\.|$)|aux(?:\.|$)|nul(?:\.|$)|(?:com|lpt)[0-9](?:\.|$))[a-z0-9_.-]{1,100}$/i
function slug(input) {
  if (typeof input !== 'string') throw Error('Use owner/repository.')
  const s = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '')
  if (
    !/^[a-z0-9][a-z0-9_-]{0,63}\/[a-zA-Z0-9_.-]{1,100}$/.test(s.toLowerCase()) ||
    !safeName.test(s.split('/')[1])
  )
    throw Error('Enter owner/repository or a GitHub.com HTTPS repository URL without credentials.')
  return s
}
const urlFor = (s) => 'https://github.com/' + slug(s) + '.git'
const testRef = (s) =>
  typeof s === 'string' &&
  s.length <= 230 &&
  /^[a-z0-9_\p{L}][\p{L}0-9._/-]*$/iu.test(s) &&
  !/(?:^|\/)\.|\.lock(?:\/|$)|\.\.|\/\/|[./]$|^HEAD$/i.test(s)
const sensitive = (file) =>
  /(^|\/)(?:\.env(?:\.|$)|\.npmrc$|\.pypirc$|\.git-credentials$|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.|$)|credentials(?:\.|$)|secrets?(?:\.|$)|\.ssh\/)|\.(?:pem|key|pfx|p12|kdbx)$/i.test(
    file,
  )
function parseStatus(raw) {
  const list = raw.split('\0'),
    files = []
  for (let i = 0; i < list.length; i++) {
    const row = list[i]
    if (!row) continue
    const code = row.slice(0, 2),
      file = row.slice(3)
    const renamed = /[RC]/.test(code)
    if (renamed) i++
    const blocked = renamed
      ? 'Rename or copy'
      : /U|DD|AA/.test(code)
        ? 'Conflict'
        : sensitive(file)
          ? 'Sensitive name'
          : /[\x00-\x1f\u202a-\u202e\u2066-\u2069\ufffd]/.test(file) ||
              file.includes('\\') ||
              path.isAbsolute(file) ||
              file.split('/').includes('..')
            ? 'Unusual path'
            : code[0] !== ' ' && code[1] !== ' ' && code !== '??'
              ? 'Partially staged'
              : ''
    files.push({ file, code, blocked })
  }
  return files
}
const check = (value, message) => {
  if (!value) throw Error(message)
}
const changed = 'The project changed. Refresh and review it again.'
const network = { timeout: 240000 }
const hkey = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex')
const isSha = (x) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x)
const isPathEqual = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === ''
class GitHub {
  constructor({
    active,
    projects,
    openProject,
    openURL,
    confirm,
    busy,
    git = runtime.runGit,
    gh = runtime.runHub,
    account = runtime.account,
    login = new runtime.Login(),
  }) {
    Object.assign(this, { active, projects, openProject, openURL, confirm, busy, git, gh, account, login })
    this.writing = false
  }
  async identity() {
    try {
      const a = await this.account()
      if (!a.login) return { state: 'out' }
      if (!a.ok) return { state: 'unknown' }
      return { state: 'in', login: a.login, stored: a.stored }
    } catch {
      return { state: 'unknown' }
    }
  }
  async authenticated(name) {
    const a = await this.identity()
    check(
      a.state === 'in',
      a.state === 'out'
        ? 'Not signed in on this PC. Open GitHub to sign in.'
        : 'Could not verify GitHub. Check the connection and refresh.',
    )
    check(a.login === name, 'GitHub account changed. Refresh before continuing.')
    return a
  }
  async project(sid) {
    const p = await this.active()
    if (!p && !sid) return null
    check(p?.sid && p.folder && (!sid || p.sid === sid), changed)
    check(
      path.isAbsolute(p.folder) && fs.statSync(p.folder, { throwIfNoEntry: false })?.isDirectory(),
      'Reconnect this project folder on this PC.',
    )
    return { folder: p.folder, sid: p.sid, title: p.title || path.basename(p.folder) }
  }
  async status(sid) {
    const p = await this.project(sid)
    if (!p) return null
    const { folder } = p
    if (!fs.existsSync(path.join(folder, '.git'))) return { ...p, repo: false }
    const git = (...args) => this.git(folder, args)
    const top = (await git('rev-parse', '--show-toplevel')).trim()
    check(
      top && isPathEqual(fs.realpathSync(top), fs.realpathSync(folder)),
      'Open the repository root as a project first.',
    )
    const [branch, head, raw, origin, refs, directory] = await Promise.all([
      this.git(folder, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allow: [1] }),
      this.git(folder, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allow: [1] }),
      git(
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--no-renames',
        '--ignore-submodules=none',
      ),
      this.git(folder, ['config', '--get-all', 'remote.origin.url'], { allow: [1] }),
      git('for-each-ref', '--count=120', '--format=%(refname:short)', 'refs/heads'),
      git('rev-parse', '--absolute-git-dir'),
    ])
    const files = parseStatus(raw)
    let remote = ''
    if (/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/?$/i.test(origin.trim())) {
      try {
        const name = slug(origin)
        const [to, from] = await Promise.all([
          git('remote', 'get-url', '--all', '--push', 'origin'),
          git('remote', 'get-url', '--all', 'origin'),
        ])
        if (
          to.trim() === origin.trim() &&
          from.trim() === origin.trim() &&
          origin.trim() === urlFor(name).replace(/\.git$/, origin.trim().endsWith('.git') ? '.git' : '')
        )
          remote = name
      } catch {}
    }
    const unfinished =
      [
        'MERGE_HEAD',
        'REBASE_HEAD',
        'CHERRY_PICK_HEAD',
        'REVERT_HEAD',
        'rebase-merge',
        'rebase-apply',
        'sequencer',
        'BISECT_LOG',
        'index.lock',
      ].some((x) => fs.existsSync(path.join(directory.trim(), x))) ||
      files.some((x) => x.blocked === 'Conflict')
    const other = !!origin.trim() && !remote
    const revision = hkey([p.sid, folder, head, branch, origin, remote, directory])
    return {
      ...p,
      repo: true,
      revision,
      head: head.trim(),
      remote,
      other,
      branch: branch.trim(),
      branches: refs.trim().split('\n').filter(testRef),
      valid: testRef(branch.trim()),
      files: files.slice(0, 400),
      total: files.length,
      unfinished,
    }
  }
  async remoteRef(p, fetch = false) {
    const ref = 'refs/heads/' + p.branch,
      url = urlFor(p.remote)
    const address = (await this.git(p.folder, ['ls-remote', '--get-url', url])).trim()
    check(address === url, 'Git has a URL rewrite for this repository. Review your Git configuration first.')
    const raw = await this.git(p.folder, ['ls-remote', '--heads', url, ref], network)
    if (!raw.trim()) return ''
    const [id, name] = raw.trim().split(/\s+/)
    check(isSha(id) && name === ref, 'Unexpected remote reference.')
    if (fetch) {
      await this.git(
        p.folder,
        ['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', url, ref],
        network,
      )
      check((await this.git(p.folder, ['rev-parse', '--verify', id + '^{commit}'])).trim() === id, changed)
    }
    return id
  }
  async outgoing(p) {
    const base = await this.remoteRef(p, true)
    if (base) {
      const common = (await this.git(p.folder, ['merge-base', p.head, base], { allow: [1] })).trim()
      check(
        common === base,
        'The destination branch has other commits. Pull or reconcile the branches before pushing.',
      )
    }
    const range = base ? base + '..' + p.head : p.head
    const count = Number((await this.git(p.folder, ['rev-list', '--count', range])).trim())
    const log = (await this.git(p.folder, ['log', '--format=%h %s', '-n', '25', range])).trim().slice(0, 6000)
    return { base, count, log, head: p.head, branch: p.branch, remote: p.remote }
  }
  async preview(p, file) {
    const row = p.files.find((x) => x.file === file)
    check(row && !row.blocked, 'This path requires manual review in Git.')
    const full = path.resolve(p.folder, file)
    if (fs.existsSync(full)) {
      const st = fs.lstatSync(full)
      check(st.isFile() && st.size <= 2 * 1024 * 1024, 'Use Git to review large files, submodules or links.')
      const rel = path.relative(fs.realpathSync(p.folder), fs.realpathSync(full))
      check(
        !path.isAbsolute(rel) && !rel.startsWith('..' + path.sep),
        'This file resolves outside the project.',
      )
    }
    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames']
    if (row.code === '??') args.push('--no-index', '--', '/dev/null', file)
    else if (p.head) args.push(p.head, '--', file)
    else args.push('--cached', '--', file)
    const text = await this.git(p.folder, args, { allow: [1], maxBuffer: 6 * 1024 * 1024 })
    const content = fs.existsSync(full)
      ? crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')
      : null
    return {
      text: text.slice(0, 72000),
      long: text.length > 72000,
      stamp: hkey([p.revision, row, text, content]),
    }
  }
  async author(p, login) {
    const info = await this.git(p.folder, ['var', 'GIT_AUTHOR_IDENT'], { allow: [128] })
    const name = info.match(/^(.*? <[^>]+>)/)?.[1]
    if (name) return { name, flags: [] }
    await this.authenticated(login)
    const u = JSON.parse(await this.gh(['api', 'user', '--jq', '{id,login}']))
    check(u.login === login && Number.isSafeInteger(u.id), 'Check the active GitHub account.')
    const email = u.id + '+' + login + '@users.noreply.github.com'
    return {
      name: login + ' <' + email + '>',
      flags: ['-c', 'user.name=' + login, '-c', 'user.email=' + email],
    }
  }
  async handle(o = {}) {
    const op = o.op
    if (op === 'account') return this.identity()
    if (op === 'authStart') {
      check(!this.writing, 'Finish the Git operation first.')
      return this.login.begin()
    }
    if (op === 'authPoll') return this.login.status()
    if (op === 'authCancel') {
      this.login.cancel()
      return true
    }
    if (op === 'authBrowser') {
      check(this.login.status().waiting, 'Start sign-in first.')
      if (!this.signIn) return this.openURL('https://github.com/login/device')
      void this.signIn().catch(() => {})
      return 'inside'
    }
    if (op === 'profile') return this.openURL('https://github.com/settings/applications')
    if (op === 'repos') {
      await this.authenticated(o.login)
      check(Number.isInteger(o.page) && o.page >= 1 && o.page <= 1000, 'Invalid page.')
      const rows = JSON.parse(
        await this.gh(
          [
            'api',
            'user/repos?sort=updated&per_page=30&page=' + o.page,
            '--jq',
            '[.[]|{name:.full_name,private,archived}]',
          ],
          network,
        ),
      )
      return rows.filter((x) => typeof x.name === 'string' && x.name.length < 170)
    }
    if (op === 'browse') return this.openURL('https://github.com/' + slug(o.name))
    if (op === 'status') return this.status()
    check(!this.writing && !this.busy(), 'Finish the current task first.')
    this.writing = true
    try {
      return await this.action(o)
    } finally {
      this.writing = false
    }
  }
  async action(o) {
    const { op } = o
    if (op === 'clone') {
      const name = slug(o.name),
        url = urlFor(name)
      if (o.login) await this.authenticated(o.login)
      const target = o.folderName?.trim() || name.split('/')[1]
      check(
        safeName.test(target) && !/^\.|^General$/i.test(target),
        'Use letters, numbers, dots, underscores or hyphens in the folder name.',
      )
      const dest = path.join(this.projects, target)
      check(
        !fs.lstatSync(dest, { throwIfNoEntry: false }),
        'That folder already exists. Use Open existing or choose another name.',
      )
      check(
        (await this.git(this.projects, ['ls-remote', '--get-url', url])).trim() === url,
        'This Git configuration rewrites the GitHub URL.',
      )
      // Reserve the name and refuse to reuse an existing project, including an empty one.
      fs.mkdirSync(dest)
      try {
        await this.git(this.projects, ['clone', '--no-recurse-submodules', '--', url, dest], {
          timeout: 900000,
        })
      } catch (e) {
        try {
          fs.rmdirSync(dest)
        } catch {}
        throw e
      }
      await this.openProject(dest)
      return { folder: dest }
    }
    check(typeof o.sid === 'string' && o.sid, 'Select a project chat first.')
    const p = await this.status(o.sid)
    check(p && p.folder === o.folder, changed)
    const git = (...args) => this.git(p.folder, args)
    if (op === 'init') {
      check(!p.repo && !fs.existsSync(path.join(p.folder, '.git')), changed)
      check(
        !isPathEqual(p.folder, path.join(this.projects, 'General')),
        'Create a dedicated project for your repository.',
      )
      check(
        !(await this.git(p.folder, ['rev-parse', '--show-toplevel'], { allow: [128] })).trim(),
        'This folder is inside a repository. Open its root instead.',
      )
      return git('init', '-b', 'main')
    }
    check(p.repo && p.revision === o.revision, changed)
    if (op === 'diff') return this.preview(p, o.file)
    check(!p.unfinished, 'Finish the pending merge, rebase or other Git operation first.')
    if (op === 'link') {
      check(!p.remote && !p.other, 'The project already has an origin. Review it in Git.')
      const url = urlFor(o.name)
      check(
        (await git('ls-remote', '--get-url', url)).trim() === url,
        'Git rewrites this address. Check your Git settings.',
      )
      return git('remote', 'add', 'origin', url)
    }
    if (op === 'branch' || op === 'switch') {
      check(p.head && testRef(o.branch), 'Use a valid branch name after the first commit.')
      if (op === 'switch')
        check(!p.total && p.branches.includes(o.branch), 'Commit or set aside your changes before switching.')
      return op === 'branch' ? git('switch', '-c', o.branch) : git('switch', '--no-guess', o.branch)
    }
    check(p.valid, 'Choose a named local branch first.')
    if (op === 'commit') {
      const message = String(o.message || '').trim()
      check(
        message && message.length <= 240 && !/[\x00-\x1f]/.test(message),
        'Enter a one-line commit message.',
      )
      const files = o.files
      check(
        Array.isArray(files) &&
          files.length &&
          files.length <= 100 &&
          new Set(files).size === files.length &&
          files.join('').length < 20000,
        'Select between 1 and 100 files.',
      )
      const author = await this.author(p, o.login)
      const verify = async () => {
        for (const file of files) {
          const v = await this.preview(p, file)
          check(v.stamp === o.stamps?.[file], 'File changed. Review it again before committing.')
        }
      }
      await verify()
      const ok = await this.confirm(
        'Commit to ' + p.branch + '?',
        p.title +
          '\n' +
          author.name +
          '\n\n' +
          message +
          '\n\n' +
          files.slice(0, 12).join('\n') +
          (files.length > 12 ? '\n… and ' + (files.length - 12) + ' more' : '') +
          '\n\nThis creates a local commit only.',
        'Commit',
      )
      if (!ok) return { cancelled: true }
      check((await this.status(o.sid)).revision === p.revision, changed)
      await verify()
      const fresh = files.filter((f) => p.files.find((x) => x.file === f)?.code === '??')
      if (fresh.length) await git('add', '--intent-to-add', '--', ...fresh)
      try {
        await this.git(
          p.folder,
          [...author.flags, 'commit', '--only', '-m', message, '--', ...files],
          network,
        )
      } catch (e) {
        if (fresh.length) await git('rm', '--cached', '--ignore-unmatch', '--', ...fresh).catch(() => {})
        throw e
      }
      return { done: true }
    }
    check(p.remote && p.head, 'Link a GitHub HTTPS remote and make a commit first.')
    if (op === 'pr') {
      await this.authenticated(o.login)
      check((await this.remoteRef(p)) === p.head, 'Push this branch before opening a pull request.')
      return this.openURL('https://github.com/' + p.remote + '/compare/' + p.branch + '?expand=1')
    }
    await this.authenticated(o.login)
    if (op === 'pull') {
      check(!p.total, 'Commit or set aside local changes before pulling.')
      const id = await this.remoteRef(p, true)
      check(id, 'This branch has not been pushed to GitHub yet.')
      check((await this.status(o.sid)).revision === p.revision, changed)
      return this.git(p.folder, ['merge', '--ff-only', id], network)
    }
    if (op === 'review') return this.outgoing(p)
    if (op === 'push') {
      const plan = await this.outgoing(p)
      check(plan.count > 0 && plan.base === o.base && plan.count === o.count, changed)
      const ok = await this.confirm(
        'Push ' + plan.count + ' commit' + (plan.count === 1 ? '' : 's') + ' to GitHub?',
        '@' +
          o.login +
          '  →  ' +
          p.remote +
          '\nBranch  ' +
          p.branch +
          (plan.base ? '' : '  (new)') +
          '\nLatest commit  ' +
          p.head.slice(0, 12) +
          '\n\nOnly committed content will be sent. Check the entire history for private data.',
        'Push to GitHub',
      )
      if (!ok) return { cancelled: true }
      await this.authenticated(o.login)
      check(
        (await this.status(o.sid)).revision === p.revision && (await this.remoteRef(p)) === plan.base,
        changed,
      )
      await this.git(
        p.folder,
        [
          'push',
          '--no-follow-tags',
          '--recurse-submodules=no',
          urlFor(p.remote),
          p.head + ':refs/heads/' + p.branch,
        ],
        network,
      )
      return { done: true }
    }
    throw Error('Unknown GitHub action.')
  }
}
module.exports = { GitHub, slug, testRef, parseStatus }
