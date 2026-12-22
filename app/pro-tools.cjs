'use strict'
const fs = require('node:fs'),
  path = require('node:path')
const bridge = require('./pro-bridge.cjs')
const only = (s, n = 260) =>
  String(s ?? '')
    .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .slice(0, n)
const report = (label, text, extra = {}) => ({
  label,
  evidence: String(text)
    .replace(/[\0\u202a-\u202e\u2066-\u2069]/g, '')
    .slice(0, 7200),
  ...extra,
})
// Do not render markup, images, links, or commands from a source as a trusted receipt.
function receipt(r) {
  if (r.error) return 'That did not work. ' + only(r.error)
  if (!r.label || typeof r.evidence !== 'string') return
  const body = r.evidence.replace(/\r/g, '').replace(/<\/?(?:think|tool_call|function)[^>]*>/gi, '[tag]')
  const short = body.slice(0, 7200)
  return (
    r.label +
    '\n\n' +
    short
      .split('\n')
      .map((x) => '    ' + x)
      .join('\n') +
    (body.length > short.length || r.partial
      ? '\n\nExcerpt only. ' + (r.next || 'See the source for the remaining content.')
      : '')
  )
}
async function github(dir, x, { ask, check, signal }) {
  const [owner, repo] = x.repository.split('/')
  const mode = {
    issues: ['list_issues', { state: 'OPEN' }, 'Open issues'],
    pulls: ['list_pull_requests', { state: 'open' }, 'Open pull requests'],
    runs: ['actions_list', { method: 'list_workflow_runs' }, 'Recent CI runs'],
  }[x.action]
  await ask(
    'Read GitHub activity?',
    x.repository + '\n' + mode[2] + ' · Uses the GitHub account on this PC. No repository changes.',
    'Read',
  )
  const items = await bridge.mcp(dir, 'github', { signal }, async ({ call }) => {
    await check()
    const r = await call(mode[0], { owner, repo, perPage: 3, ...mode[1] })
    let parsed
    try {
      parsed = JSON.parse(r.content)
    } catch {
      throw Error('GitHub returned an incomplete response. Open the repository to check activity.')
    }
    const items = parsed.issues || parsed.workflow_runs || parsed.pull_requests || parsed
    if (!Array.isArray(items)) throw Error('Could not verify this GitHub response.')
    return items
      .slice(0, 3)
      .map((v) =>
        x.action === 'runs'
          ? 'Run ' + Number(v.id) + ' · ' + only(v.name, 100) + ' · ' + only(v.conclusion || v.status, 30)
          : '#' + Number(v.number) + ' · ' + only(v.title),
      )
  })
  return report('GitHub · ' + mode[2], x.repository + '\n' + (items.join('\n') || 'No results.'), {
    count: items.length,
  })
}
async function docs(dir, x, { ask, check, signal }) {
  await ask(
    'Search library documentation?',
    x.query +
      '\n\nContext7 receives these terms and the selected public library ID. Leave out private information.',
    'Search',
  )
  return bridge.mcp(dir, 'context7', { signal }, async ({ call }) => {
    const resolved = (await call('resolve-library-id', { libraryName: x.library, query: x.query })).content
    const ids = [...resolved.matchAll(/library ID:\s*(\/[\w.@-]+\/[\w.@-]+)\s*$/gim)].map((m) => m[1])
    if (!ids.length)
      throw Error('No library was resolved. Use “Context7 React useState” or a similar public topic.')
    const key = x.library.toLowerCase().replace(/^@/, '')
    const chosen =
      ids.find((id) => id.slice(1).toLowerCase() === key) ||
      ids.find((id) =>
        id
          .toLowerCase()
          .split('/')
          .some((p) => p === key || p.startsWith(key + '.')),
      ) ||
      ids[0]
    if (!chosen.toLowerCase().includes(key))
      await ask(
        'Use this documentation source?',
        chosen + '\n\nCheck the library name before continuing.',
        'Use source',
      )
    await check()
    const out = (await call('query-docs', { libraryId: chosen, query: x.query })).content
    if (!out || /^(?:error|failed|invalid|rate limit|unauthorized)/i.test(out.trim()))
      throw Error('Documentation is unavailable. Check the library name or try again later.')
    return report('Context7 · Documentation', chosen + '\n' + out.slice(0, 4600), {
      library: chosen,
      partial: out.length > 4600,
    })
  })
}
function pins(file, content) {
  const list = []
  if (file === 'requirements.txt') {
    for (const raw of content.split(/\r?\n/)) {
      const row = raw.trim()
      if (!row || row.startsWith('#')) continue
      if (!/^[a-zA-Z0-9][\w.-]{0,80}==\d[\w.+!-]{0,51}$/.test(row))
        throw Error(
          'Use plain name==version entries. URLs, includes, options and unpinned packages are excluded.',
        )
      list.push(row)
    }
  } else {
    const data = JSON.parse(content)
    if (![2, 3].includes(data.lockfileVersion) || !data.packages)
      throw Error('Use npm lockfile version 2 or 3.')
    for (const [where, pkg] of Object.entries(data.packages)) {
      if (!where) continue
      const m = where.match(/(?:^|\/)node_modules\/([a-zA-Z0-9][\w.-]{0,88})$/)
      if (
        !m ||
        pkg.link ||
        (pkg.name && pkg.name !== m[1]) ||
        !/^https:\/\/registry\.npmjs\.org\//.test(pkg.resolved) ||
        !/^\d[\w.+-]{0,51}$/.test(pkg.version)
      )
        throw Error(
          'Only public, unscoped npm registry entries are supported. Private sources, aliases and links are excluded.',
        )
      list.push(m[1] + '@' + pkg.version)
    }
  }
  const all = [...new Set(list)]
  if (!all.length || all.length > 200 || all.join(', ').length > 3490)
    throw Error('Select a smaller pinned manifest for review. Check up to 200 distinct entries at once.')
  return all
}
async function osv(dir, x, src, { ask, check, signal }) {
  const file = path.basename(src).toLowerCase(),
    list = pins(file, fs.readFileSync(src, 'utf8'))
  await ask(
    'Check dependencies with OSV?',
    'OSV receives these names and versions to check public advisories. Review the list for private packages.\n\n' +
      list.join(', '),
    'Check',
  )
  await check()
  // Regenerate the input from the reviewed inventory. No user config, scripts, paths, comments, or URLs.
  const py = file === 'requirements.txt'
  const dest = path.join(dir, file)
  if (py) fs.writeFileSync(dest, list.join('\n') + '\n')
  else {
    const packages = {}
    for (const [n, s] of list.entries()) {
      const [name, version] = s.split('@')
      packages['node_modules/group' + n + '/node_modules/' + name] = { version }
    }
    fs.writeFileSync(dest, JSON.stringify({ lockfileVersion: 3, packages }))
  }
  const r = await bridge.local(
    dir,
    bridge.bin('bin/osv-scanner.exe'),
    ['scan', 'source', '--format', 'json', '--all-packages', '--lockfile', dest],
    { signal, accept: [0, 1] },
  )
  const rows = r.results?.flatMap((v) => v.packages || []) || []
  // OSV also reports the packages that the listed ones pull in, and writes 2.10 as 2.10.0.
  const plain = (name, version) => name.toLowerCase().replace(/[-_.]+/g, '-') + '@' + String(version).replace(/(?:\.0)+$/, '')
  const seen = new Set(rows.filter((row) => row.package?.name && row.package.version).map((row) => plain(row.package.name, row.package.version)))
  const absent = list.filter((s) => { const [name, version] = s.split(/==|@/); return !seen.has(plain(name, version)) })
  if (absent.length || rows.some((row) => !row.package?.name || !row.package.version))
    throw Error('OSV did not answer for ' + (absent.slice(0, 5).join(', ') || 'every package') + '. No clean result was recorded.')
  const entries = rows.map(
    (row) =>
      only(row.package.name, 92) +
      ' ' +
      only(row.package.version, 60) +
      ' · ' +
      (row.vulnerabilities?.length
        ? row.vulnerabilities
            .map((v) => only(v.id, 48))
            .slice(0, 5)
            .join(', ')
        : 'No advisories returned'),
  )
  const hits = rows.filter((row) => row.vulnerabilities?.length).length
  entries.sort((a, b) => Number(a.includes('No advisories')) - Number(b.includes('No advisories')))
  return report(
    'OSV · ' + list.length + ' listed' + (rows.length > list.length ? ' and ' + (rows.length - list.length) + ' that they bring along' : '') + ' · ' + hits + ' with advisories',
    entries.slice(0, 35).join('\n'),
    { partial: entries.length > 35, count: rows.length },
  )
}
async function symbols(dir, src, { signal }) {
  const project = path.join(dir, 'project'),
    name = path.basename(src)
  fs.mkdirSync(path.join(project, '.serena'), { recursive: true })
  fs.writeFileSync(
    path.join(project, '.serena', 'project.yml'),
    'project_name: review\nlanguages:\n  - python_jedi\nread_only: true\n',
  )
  fs.copyFileSync(src, path.join(project, name))
  return bridge.mcp(dir, 'serena', { project, signal }, async ({ call }) => {
    const z = await call('get_symbols_overview', { relative_path: name, depth: 1, max_answer_chars: 6000 })
    let items
    try {
      items = JSON.parse(z.content)
    } catch {
      throw Error('No symbol outline was available. Check the file size and Python syntax.')
    }
    if (items.error || items.result || typeof items !== 'object')
      throw Error('The symbol outline was unavailable or too large. Select a smaller file.')
    return report(
      'Serena · Python symbols',
      Object.keys(items).length ? JSON.stringify(items, null, 2) : 'No named symbols found.',
    )
  })
}

async function browser(dir, x, src, { ask, check, signal }) {
  const kind = x.name === 'browser_check' ? 'playwright' : 'devtools'
  const title = kind === 'playwright' ? 'Playwright' : 'Chrome DevTools'
  if (x.invalidClick)
    throw Error('Use Playwright and put one button label in quotes, for example click “Show total”.')
  const note =
    '\n\nRuns inline scripts in a fresh Chromium preview. External resources, downloads and form submissions are restricted. Only preview trusted pages.' +
    (x.button ? '\nClick “' + x.button + '” on this copy.' : '')
  let html
  if (x.url) {
    const page = await require('./sources.cjs').readPublic(
      require('./reader.cjs').cleanURL(x.url),
      0,
      async (url, depth) => {
        require('./reader.cjs').cleanURL(url)
        await ask(depth ? 'Follow this redirect?' : 'Preview with ' + title + '?', url + note, 'Preview')
      },
    )
    if (page.type !== 'text/html') throw Error('Use an HTML page for a browser preview.')
    html = page.raw
  } else {
    html = fs.readFileSync(src)
    await ask('Preview with ' + title + '?', x.file + note, 'Preview')
  }
  await check()
  const out = await require('./pro-browser.cjs')(dir, html, { kind, button: x.button, signal })
  return report(title + ' · Isolated preview' + (x.button ? ' after click' : ''), out)
}
async function execute(x, options) {
  const { folder, signal, check } = options
  await check()
  if (Object.hasOwn(require('./quantitative.cjs').descriptions, x.name))
    return require('./quantitative.cjs').evaluate(x, options)
  if (require('./research.cjs').names.includes(x.name))
    return require('./research.cjs').examine(x, folder, options)
  return bridge.scratch(async (dir) => {
    const before = x.file ? require('./desk-tools.cjs').localPath(folder, x.file, x.name) : null
    const { location: src, record } = before ? require('./evidence.cjs').snapshot(dir, before, x.file) : {}
    const perform = async () => {
      if (x.name === 'compare_sources') return require('./passages.cjs').compare(x, src, options)
      if (x.name === 'github_activity') return github(dir, x, options)
      if (x.name === 'library_docs') return docs(dir, x, options)
      if (x.name === 'dependency_review') return osv(dir, x, src, options)
      if (x.name === 'code_symbols') return symbols(dir, src, options)
      if (['browser_check', 'devtools_check'].includes(x.name)) return browser(dir, x, src, options)
      const action = { bandit_review: 'audit', ocr_page: 'ocr', convert_document: 'convert' }[x.name]
      if (!action || !src || !Number.isSafeInteger(x.page) || x.page < 1 || x.page > 5000)
        throw Error('Choose a supported action and a valid page or section number.')
      const dest = src
      const r = await bridge.local(dir, bridge.py, ['-B', bridge.driver, 'file'], {
        signal,
        input: JSON.stringify({ path: dest, action, page: x.page }),
      })
      if (r.error) throw Error('Unable to read this file or page. Check the format, page number and size.')
      if (action === 'audit') {
        const result = r.findings
          .map((x) => x.rule + ' · Line ' + x.line + ' · ' + x.severity + '\n' + x.description)
          .join('\n')
        return report(
          'Bandit · ' + r.total + (r.total === 1 ? ' finding' : ' findings'),
          result || 'No findings returned. Static analysis does not establish that the code is safe.',
          { partial: r.partial },
        )
      }
      if (action === 'ocr')
        return report(
          'Tesseract · Page ' + r.page + ' of ' + r.pages + ' · Confidence ' + r.confidence + '%',
          r.text || 'No legible English text found.',
          { partial: r.partial },
        )
      return report(
        'MarkItDown · Section ' + r.section + ' of ' + r.sections,
        r.text || 'No selectable text. For a scanned PDF, ask for OCR.',
        { partial: r.section < r.sections, next: 'Ask for section ' + (r.section + 1) + ' to continue.' },
      )
    }
    const result = await perform()
    const source =
      record ||
      (x.repository ? { repository: x.repository } : x.url ? { origin: new URL(x.url).origin } : undefined)
    return { ...result, ...(source ? { source } : {}), observed: new Date().toISOString() }
  })
}
module.exports = { execute, receipt, pins }
