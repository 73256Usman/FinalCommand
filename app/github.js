'use strict'
function githubPanel(dest = 'home') {
  modal(
    'GitHub',
    '<div id="gitPanel"><div id="ghUser" class="ghLine" aria-live="polite">Checking this PC…</div><div id="ghBody"></div><div id="ghInfo" role="status"></div></div>',
  )
  const holder = $('gitPanel'),
    who = $('ghUser'),
    body = $('ghBody'),
    info = $('ghInfo'),
    actions = $('actions')
  const alive = () => $('dialog').open && holder.isConnected
  let project = null,
    account = {},
    state = 'home',
    page = 1,
    waiting = false,
    locked = false,
    task = 0
  const call = (op, x = {}) =>
    api.github({
      op,
      login: account.login,
      sid: project?.sid,
      folder: project?.folder,
      revision: project?.revision,
      ...x,
    })
  const command = (text, action, primary = false, sym = null) =>
    btn(text, sym, () => perform(action), primary ? 'primary' : '')
  const hint = (text) => {
    if (alive()) info.textContent = text
  }
  const lock = (v) => {
    locked = v
    if (!alive()) return
    holder.setAttribute('aria-busy', String(v))
    $('close').disabled = v
    for (const b of holder.querySelectorAll('button,input,select,textarea')) b.inert = v
    actions.inert = v
  }
  const perform = async (fn) => {
    if (locked || !alive()) return
    const old = task
    hint('')
    try {
      await fn()
    } catch (e) {
      if (!alive()) return
      lock(false)
      hint(err(e))
      if (waiting || (old !== task && !body.childElementCount))
        actions.replaceChildren(command('Refresh', load))
    }
  }
  const action = async (title, op, x = {}) => {
    lock(true)
    hint(title + '…')
    try {
      return await call(op, x)
    } finally {
      if (alive()) {
        lock(false)
        hint('')
      }
    }
  }
  const put = (name, html = '', buttons = []) => {
    if (!alive()) return
    ++task
    state = name
    body.innerHTML = html
    actions.replaceChildren(...buttons)
    $('panel').scrollTop = 0
    hint('')
  }
  const back = () => command('Back', home)
  const line = (...buttons) => {
    const n = el('div', 'ghLine', '')
    n.append(...buttons)
    body.append(n)
    return n
  }
  const sub = (text) => body.append(el('small', 'ghHelp', esc(text)))
  function identity() {
    if (!alive()) return
    const ok = account.state === 'in',
      unknown = account.state === 'unknown'
    who.innerHTML =
      '<span class="ghIdentity">' +
      ghSymbol() +
      '<span><strong>' +
      esc(ok ? '@' + account.login : unknown ? 'Couldn’t verify account' : 'Not signed in on this PC') +
      '</strong><small>' +
      esc(
        ok
          ? account.stored
            ? 'Connected · Windows Credential Manager'
            : 'Connected · Check GitHub CLI credential storage'
          : unknown
            ? 'Check your internet connection and account access.'
            : 'GitHub.com · Sign in with your browser',
      ) +
      '</small></span></span>'
    if (!ok) who.append(command('Sign in', login, true))
    who.append(command('Refresh', () => load(state === 'repos' ? 'repos' : 'home')))
  }
  async function load(where = 'home') {
    waiting = false
    put('loading', '<p>Reading GitHub and the current project…</p>')
    const version = task
    const [a, p] = await Promise.all([call('account'), call('status').catch((e) => ({ failed: err(e) }))])
    if (!alive() || task !== version) return
    account = a
    project = p
    identity()
    if (where === 'login' && a.state === 'out') return login(true)
    if (where === 'repos') return repositories()
    home()
    if (where === 'push' && p?.remote && p?.head && p?.valid && a.state === 'in') return review()
    if (where === 'changes' && project?.repo)
      hint('Review the changed files here. Pushing requires a separate confirmation.')
  }
  // GitHub opens in the panel beside the chat, so this window steps aside.
  async function inside() {
    if ((await call('authBrowser')) === 'inside') $('dialog').close()
  }
  async function login(launch = false) {
    const q = await action('Starting browser sign-in', 'authStart')
    if (!alive()) return
    waiting = true
    who.innerHTML = ghSymbol() + '<strong>Sign in on this PC</strong>'
    put(
      'login',
      '<p>Enter this one-time code only at <b>github.com/login/device</b> and approve the account in your browser.</p><div id="ghCode" aria-live="polite">Waiting for GitHub…</div><small class="ghHelp">GitHub CLI normally uses the Windows credential store. If it is unavailable, CLI can save credentials in your Windows profile. Sign in only on a trusted PC.</small>',
      [
        command('Cancel', async () => {
          await call('authCancel')
          return load()
        }),
        command('Open GitHub', inside, true),
      ],
    )
    const version = task
    let s = q
    while (waiting && version === task && alive()) {
      if (!s.waiting) {
        await load()
        if (s.error) hint(s.error)
        return
      }
      if (s.code) {
        $('ghCode').textContent = s.code
        if (launch) {
          launch = false
          await inside().catch(() => hint('Select Open GitHub to continue.'))
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
      if (!waiting || version !== task || !alive()) return
      s = await call('authPoll')
    }
  }
  function home() {
    const p = project
    put('home', '<div id="ghSub" class="ghLine"><strong>Current project</strong></div>')
    $('ghSub').append(command('Repositories', repositories, false, 'GitBranch'))
    if (!p || p.failed) {
      body.append(
        el('div', 'ghEmpty', esc(p?.failed || 'Choose a project chat to see changes, branches and commits.')),
      )
      sub('Clone a repository to start a project on this SSD. Local chat works without GitHub.')
    } else if (!p.repo) {
      body.append(
        el('div', 'ghRepo', '<strong>' + esc(p.title) + '</strong><small>' + esc(p.folder) + '</small>'),
      )
      if (p.title === 'General' || /[/\\]General$/i.test(p.folder))
        sub('Start a dedicated project for version control, or clone a repository.')
      else {
        sub(
          'This project has no Git repository. Initializing creates a local main branch. No files are uploaded.',
        )
        actions.append(
          command(
            'Initialize Git',
            async () => {
              await action('Initializing', 'init')
              await load()
            },
            true,
          ),
        )
      }
    } else {
      const signed = account.state === 'in'
      const title = p.remote || p.title
      const section = el(
        'section',
        'ghRepo',
        '<strong>' + esc(title) + '</strong><small>' + esc(p.folder) + '</small>',
      )
      const branches = el('div', 'ghLine', '')
      branches.append(command(p.branch || 'Detached HEAD', branchPicker, false, 'GitBranch'))
      if (p.head) branches.append(el('code', '', esc(p.head.substring(0, 8))))
      if (p.remote) {
        branches.append(command('On GitHub', () => call('browse', { name: p.remote })))
        if (signed && p.head && p.valid && !p.unfinished) {
          const pull = command('Pull', async () => {
            await action('Pulling fast-forward changes', 'pull')
            await load()
            hint('Up to date with ' + p.remote + ' · ' + p.branch)
          })
          pull.disabled = !!p.total
          if (p.total) pull.title = 'Commit or set aside your changes first.'
          branches.append(pull)
        }
      } else if (!p.other && !p.unfinished) branches.append(command('Link repository', () => form('', true)))
      section.append(branches)
      body.append(section)
      if (p.other) sub('Origin is not a single GitHub.com HTTPS address. Review your remote in Git.')
      if (p.unfinished) sub('Finish the pending Git operation before changing this repository.')
      if (!p.valid) sub('Select a named local branch to commit or push.')
      const selected = new Map()
      const changes = el(
        'div',
        'ghLine ghSummary',
        '<strong>' +
          esc(p.total ? p.total + ' changed file' + (p.total === 1 ? '' : 's') : 'No uncommitted changes') +
          '</strong>',
      )
      body.append(changes)
      if (p.files.length) {
        const list = el('div', 'ghList changes', '')
        let viewId = 0
        const preview = el('pre', 'ghDiff', '')
        preview.hidden = true
        const commit = command(
          'Commit selected',
          async () => {
            const message = $('ghMessage').value.trim()
            if (!message) {
              $('ghMessage').focus()
              return hint('Enter a short commit message.')
            }
            const res = await action('Reviewing selected files', 'commit', {
              files: [...selected.keys()],
              stamps: Object.fromEntries(selected),
              message,
            })
            if (!res.cancelled) {
              await load()
              hint('Committed locally. Review the push when you’re ready.')
            }
          },
          true,
          'Check',
        )
        commit.disabled = true
        for (const row of p.files) {
          const entry = el('div', 'ghFile', '')
          const box = document.createElement('input')
          box.type = 'checkbox'
          box.disabled = !!row.blocked || !p.valid || p.unfinished
          box.setAttribute('aria-label', 'Include ' + row.file)
          const file = btn(row.file, null, () => perform(() => show(false)))
          file.title = row.file
          file.disabled = !!row.blocked
          const show = async (select) => {
            const id = ++viewId
            const v = await call('diff', { file: row.file })
            if (!preview.isConnected) return
            if (select && box.checked) selected.set(row.file, v.stamp)
            if (id !== viewId) return
            preview.textContent =
              (v.text || 'No text changes.') +
              (v.long ? '\n\nPreview shortened. Review the full file before committing.' : '')
            preview.hidden = false
          }
          box.onchange = () =>
            perform(async () => {
              box.disabled = true
              commit.disabled = true
              try {
                if (box.checked) await show(true)
                else selected.delete(row.file)
              } catch (e) {
                box.checked = false
                throw e
              } finally {
                box.disabled = false
                commit.disabled = !selected.size || !!list.querySelector('input:checked:disabled')
                commit.textContent = 'Commit selected' + (selected.size ? ' (' + selected.size + ')' : '')
              }
            })
          entry.append(box, el('code', '', esc(row.code === '??' ? 'New' : row.code.trim())), file)
          if (row.blocked) entry.append(el('small', '', esc(row.blocked)))
          list.append(entry)
        }
        body.append(list, preview)
        if (p.total > p.files.length)
          sub('Showing the first ' + p.files.length + ' paths. Use Git to review additional files.')
        if (p.files.some((f) => f.blocked))
          sub('Review disabled paths separately in Git. Check every file for private data.')
        if (p.valid && !p.unfinished) {
          body.append(
            el(
              'label',
              'ghMsg',
              'Commit message<input id="ghMessage" type="text" placeholder="Summarize the selected changes" maxlength="240">',
            ),
          )
          actions.append(commit)
        }
      }
      if (p.remote && p.valid && p.head && signed && !p.unfinished) {
        actions.prepend(command('Open PR page', () => call('pr')))
        actions.append(command('Review push', review, !p.total, 'GitBranch'))
      } else if (p.remote && !signed) sub('Sign in on this PC to pull or push.')
    }
    if (!actions.childElementCount) actions.append(command('Done', hide, true))
    sub('Type /github to open this panel. Sign-in details stay out of chat.')
  }
  function branchPicker() {
    put(
      'branches',
      '<strong>Local branches</strong><div class="ghList" id="ghBranches"></div><label>New branch<input id="ghBranchName" placeholder="feature/docs" maxlength="230"></label>',
      [
        back(),
        command(
          'Create branch',
          async () => {
            await action('Creating branch', 'branch', { branch: $('ghBranchName').value.trim() })
            await load()
          },
          true,
        ),
      ],
    )
    for (const branch of project.branches) {
      const b = command(
        branch,
        async () => {
          await action('Switching branch', 'switch', { branch })
          await load()
        },
        false,
        branch === project.branch ? 'Check' : 'GitBranch',
      )
      b.disabled = branch === project.branch || !!project.total || project.unfinished
      $('ghBranches').append(b)
    }
    if (project.total)
      sub('Commit or set aside changes before switching. Creating a new branch keeps uncommitted edits.')
    if (!project.head || project.unfinished) {
      actions.lastChild.disabled = true
      sub('Finish the current operation and make a first commit before creating another branch.')
    }
  }
  async function repositories() {
    const ok = account.state === 'in'
    put('repos', '<div class="ghLine"><strong>Repositories</strong></div>', [
      back(),
      command('Clone by URL', () => form('', false), true),
    ])
    if (!ok) {
      sub('Sign in for your repositories or paste a public GitHub.com URL.')
      return
    }
    body.append(
      el(
        'label',
        'ghFilter',
        '<input id="ghFilter" type="search" placeholder="Filter this page by owner or repository" aria-label="Filter repositories">',
      ),
    )
    const list = el('div', 'ghList repos', '')
    body.append(list)
    info.textContent = 'Reading repositories…'
    const version = task
    const rows = await call('repos', { page })
    if (!alive() || version !== task) return
    hint('')
    const populate = () => {
      list.replaceChildren()
      const q = $('ghFilter').value.trim().toLowerCase()
      for (const item of rows.filter((x) => x.name.toLowerCase().includes(q))) {
        const b = command(item.name, () => form(item.name, false), false, 'GitBranch')
        b.append(el('small', '', item.archived ? 'Archived' : item.private ? 'Private' : 'Public'))
        list.append(b)
      }
      if (!list.childElementCount) list.append(el('small', 'ghHelp', 'No matches on this page.'))
    }
    $('ghFilter').oninput = populate
    populate()
    const prev = command('Previous', () => {
      --page
      return repositories()
    })
    const next = command('Next', () => {
      ++page
      return repositories()
    })
    prev.disabled = page === 1
    next.disabled = rows.length < 30
    line(prev, el('small', '', 'Page ' + page), next).classList.add('ghPager')
  }
  function form(name, link) {
    put(
      'clone',
      '<strong>' +
        (link ? 'Link this project to an existing repository' : 'Clone to this SSD') +
        '</strong><label>GitHub repository<input id="ghRepo" maxlength="200" placeholder="owner/repository or HTTPS URL" value="' +
        esc(name) +
        '"></label>' +
        (link
          ? ''
          : '<label>Folder name<input id="ghFolder" maxlength="100" placeholder="Use repository name"></label>'),
      [
        command('Back', link || !name ? home : repositories),
        command(
          link ? 'Link origin' : 'Clone and open',
          async () => {
            const name = $('ghRepo').value.trim()
            if (link) {
              await action('Linking repository', 'link', { name })
              await load()
              hint('Repository linked. No files were uploaded.')
            } else {
              await action('Cloning to the SSD', 'clone', { name, folderName: $('ghFolder').value.trim() })
              hide()
              toast('Cloned to Projects. Open the project to start working.')
            }
          },
          true,
        ),
      ],
    )
    if (link) sub('Adds an origin to this project. No files are sent or downloaded.')
    else sub('Only open repositories you trust. Submodules require separate setup.')
    if (name) {
      line(command('Open on GitHub', () => call('browse', { name })))
      if (project?.repo && !project.remote && !project.other && !project.unfinished)
        line(command('Link to ' + project.title, () => form(name, true)))
    }
    $('ghRepo').focus()
  }
  async function review() {
    const v = await action('Checking the remote branch', 'review')
    if (!v.count) {
      hint('Already up to date. There are no outgoing commits.')
      return
    }
    put(
      'review',
      '<div class="ghRepo"><strong>' +
        esc(v.remote) +
        '</strong><small>' +
        esc(v.branch) +
        ' · ' +
        (v.base ? 'Existing branch' : 'New branch') +
        ' · ' +
        esc(v.count) +
        ' commit' +
        (v.count === 1 ? '' : 's') +
        '</small></div><pre class="ghDiff">' +
        esc(v.log) +
        '</pre>',
      [
        back(),
        command(
          'Push to GitHub',
          async () => {
            const r = await action('Verifying destination', 'push', { base: v.base, count: v.count })
            if (!r.cancelled) {
              await load()
              hint('Pushed ' + v.head.slice(0, 8) + ' to ' + v.remote + ' · ' + v.branch)
            }
          },
          true,
        ),
      ],
    )
    sub(
      (v.count > 25 ? 'Showing the latest 25 commits. ' : '') +
        (v.base ? '' : 'A new branch publishes its reachable history. ') +
        'Check for private data. Uncommitted files stay on this PC. A confirmation follows.',
    )
  }
  const cancel = (e) => {
    if (locked) e.preventDefault()
  }
  $('dialog').addEventListener('cancel', cancel)
  $('dialog').addEventListener(
    'close',
    () => {
      waiting = false
      $('dialog').removeEventListener('cancel', cancel)
      $('close').disabled = false
      actions.inert = false
      if (holder.isConnected) holder.replaceChildren()
    },
    { once: true },
  )
  perform(() => load(dest))
}

function ghSymbol(size = 23) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" width="' +
    size +
    '" height="' +
    size +
    '"><path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656"/></svg>'
  )
}
