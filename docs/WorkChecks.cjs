'use strict'
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const tools = require('../app/work-connectors.cjs'),
  { handler } = require('../app/work-actions.cjs')
const pro = require('../app/professional.cjs'),
  { route } = require('../app/routing.cjs'),
  { turn } = require('../app/tool-safety.cjs')
let n = 0
function ok(result, label) {
  assert.ok(result, label)
  console.log('PASS  ' + label)
  n++
}
async function stop(fn, re, label) {
  await assert.rejects(fn, re)
  ok(true, label)
}
async function run() {
  const { defineTool } = await import('../runtime/harness/node_modules/@deepseek-ai/dsh-tools/lib/index.js')
  const list = []
  const said = new Map()
  tools.register({ tools: { register: (t) => { list.push(t.name); said.set(t.name, JSON.stringify(t)) } } }, defineTool)
  ok(['web_search', 'research_web'].every((n) => !said.has(n) || /Never include private information/.test(said.get(n))), 'Every web search says that nothing private belongs into it')
  ok(
    list.length === tools.names.length &&
      new Set(list).size === list.length &&
      tools.names.every((k) => list.includes(k)) &&
      [
        'read_document',
        'project_lookup',
        'github_account',
        'code_symbols',
        'log_profile',
        'case_review',
      ].every((k) => list.includes(k)),
    list.length + ' distinct native Work definitions match the declared tool list',
  )
  ok(!list.includes('web_search'), 'Native search name remains unique')
  // The unified tools replace the older routes tested below whenever both are present.
  const unified = ['research_web', 'doc_analytics', 'git_ops']
  {
    const offered = (text) => {
      const body = {
        messages: [
          { role: 'system', content: 'Test' },
          { role: 'user', content: text },
        ],
        tools: [...list, 'read', 'write', 'pwsh'].map((name) => ({ function: { name } })),
      }
      const state = turn()
      route(body, 'work', '', state)
      return { names: body.tools?.map((t) => t.function.name) || [], intent: state.integrationIntent, body }
    }
    const usual = offered('Fix the failing test in parser.js')
    ok(
      ['read', 'write', 'pwsh', 'run_python', ...unified].every((n) => usual.names.includes(n)) &&
        !usual.names.includes('search_sources') &&
        !usual.names.includes('read_document'),
      'Normal work gets the unified tools without the older duplicates',
    )
    for (const [text, name] of [
      ['Transcribe demo.wav', 'transcribe_audio'],
      ['OCR scan.png', 'ocr_page'],
      ['calculate (0.1 + 0.2) * 10', 'calculate_exact'],
      ['check ledger books.csv', 'check_ledger'],
      ['Please open https://example.org in the browser', 'open_browser'],
    ]) {
      const r = offered(text)
      ok(
        r.names.includes(name) && r.intent.select === name && r.names.length === usual.names.length + 1,
        name + ' is offered next to every usual tool',
      )
    }
    for (const text of ['Schreib eine Mail an bob@example.com, dass ich zu spät komme', 'Escribe un correo a bob@example.com', '给 bob@example.com 写一封邮件']) {
      const r = offered(text)
      ok(r.names.includes('compose_email') && r.names.length === usual.names.length + 1 && !r.body.tool_choice, 'A draft can be made in every language · ' + text)
    }
    ok(!offered('convert 25 kWh to BTU').names.includes('convert_units') && !offered('convert 25 kWh to BTU').body.messages.some((m) => /convert_units/.test(m.content)), '186: what the app converts by itself needs no tool')
    ok(offered('convert 5 tons to kg').names.includes('convert_units'), '186: a unit with several sizes stays with the tool')
    ok(!offered('do not write to bob@example.com').names.includes('compose_email'), 'Not when the person says no')
    ok(!offered('how do i transcribe demo.wav').names.includes('transcribe_audio'), 'A question about a helper does not offer it')
    ok(offered('how do i sign in to github').names.includes('read'), 'Questions keep the usual tools')
    ok(!offered('review app.py with bandit').names.includes('bandit_review'), 'Security helpers stay with their own tools')
  }
  const test = (text, mode = 'work') => {
    const a = {
      messages: [
        { role: 'system', content: 'Test' },
        { role: 'user', content: text },
      ],
      tools: [...list.filter((n) => !unified.includes(n)), 'read', 'pwsh', 'web_fetch'].map((name) => ({ function: { name } })),
    }
    route(a, mode, '', turn())
    return a
  }
  const count = (query, registered = ['mcp__lab__sha256', 'read', 'read']) =>
    tools.inventoryReply(tools.intent(query), registered)
  ok(
    count('How many tools are available?').startsWith('2 Work tools'),
    'Registered inventory is counted once per name',
  )
  ok(
    count('How many Work tools do you have?').includes('1 local text utility'),
    'Lab tools are only one part of the live inventory',
  )
  ok(
    !count('How many tools are available on the web for this project?'),
    'Specific third-party inventory questions go to the model',
  )
  ok(!count('How many tools are available?', []), 'A missing registry is never replaced by a fixed count')
  ok(
    !count('How many tools are available? Then review these files.'),
    'Keep multiple tasks separate from inventory shortcuts',
  )
  const cases = [
    ['Read report.pdf page 1', 'read_document'],
    ['Inspect events.xlsx', 'inspect_table'],
    ['Check file.py with Ruff', 'check_python'],
    ['Review skill SKILL.md', 'review_skill'],
    ['Transcribe demo.wav', 'transcribe_audio'],
    ['Search this project by meaning for access', 'project_lookup'],
    ['Connect my GitHub account', 'github_account'],
    ['Check if I am signed into GitHub on this PC', 'github_account'],
    ['Which connectors are active?', 'integration_status'],
    ['Switch the model to Sentinel', 'control_app'],
    ['Turn off notification sounds', 'control_app'],
    ['Please open https://example.org in the browser', 'open_browser'],
    ['can u browse https://example.org and tell me about it', 'browse_page'],
    ['Read https://github.com/octocat/Hello-World', 'github_repository'],
    ['Download Chrome', 'download_app'],
    ['can u look up the latest python release', 'search_sources'],
    ['can you read this link and summarize it https://www.iana.org/help/example-domains', 'browse_page'],
    ['Search the web for public documentation', 'search_sources'],
    ['Compose an email to example@example.invalid', 'compose_email'],
  ]
  for (const [text, tool] of cases) {
    const r = test(text)
    ok(
      r.tools.length === 1 && r.tools[0].function.name === tool && r.tool_choice === 'required',
      tool + ' available for a direct request',
    )
  }
  const multi =
    'Read https://github.com/octocat/Hello-World then use the write tool to save its README in source-check.txt.'
  ok(
    test(multi).tools[0].function.name === 'github_repository',
    'Repository retrieval precedes local file requests',
  )
  const mixed = {
    messages: [
      { role: 'system', content: 'Test' },
      { role: 'user', content: multi },
      {
        role: 'assistant',
        tool_calls: [{ id: 'one', function: { name: 'github_repository', arguments: '{}' } }],
      },
      { role: 'tool', content: 'Hello World!' },
    ],
    tools: [...list, 'read', 'write', 'pwsh'].map((name) => ({ function: { name } })),
  }
  route(mixed, 'work', '', turn())
  ok(
    mixed.tools.some((t) => t.function.name === 'write') &&
      mixed.tools.some((t) => t.function.name === 'read'),
    'File tools remain available after retrieval',
  )
  ok(!test('Connect my GitHub', 'chat').tools, 'Chat excludes all executable tools')
  ok(
    test('Explain what GitHub is used for.').tool_choice !== 'required',
    'An explanation does not initiate account access',
  )
  ok(!tools.intent('Do not connect to GitHub.').connect, 'Negative sign-in instruction respected')
  ok(
    test('Please search the project logs.').tool_choice !== 'required',
    'Local search does not imply web search',
  )
  const options = { level: 2, alerts: true }
  let allow = false,
    visible = '',
    opened = '',
    prepared,
    accountState = 'in',
    started = false
  const handle = handler({
    available: () => true,
    account: async () => ({ state: accountState }),
    confirm: async () => allow,
    show: (x) => (visible = x),
    open: async (x) => (opened = x),
    options,
    details: () => ({ mode: 'Work' }),
    save: () => {},
    report: () => {},
    notify: () => {},
    links: () => [],
    prepare: (sid, x) => (prepared = x),
    hub: {
      // The host opens the sign-in page in the browser panel.
      async signIn() {
        started = true
        return { state: 'out', closed: true }
      },
      login: {
        status() {
          return { waiting: false }
        },
      },
    },
  })
  const act = (text, name, args = {}, live = true) =>
    handle({ sid: 'a', current: () => live, name, args, intent: tools.intent(text) })
  const gh = 'github_account'
  ok(
    (await act('Check GitHub', gh, { action: 'status' })).status.includes('verified'),
    'Verified account result returned to Work',
  )
  accountState = 'out'
  ok(
    (await act('Check GitHub', gh, { action: 'connect' })).status.includes('Not signed') && !started,
    'Status check cannot start browser sign-in',
  )
  await act('Connect my GitHub account', gh, { action: 'connect' })
  ok(started, 'Explicit sign-in opens the sign-in page in the browser panel')
  accountState = 'unknown'
  started = false
  ok(
    (await act('Connect my GitHub', gh, { action: 'connect' })).status.includes('could not') && !started,
    'Offline status remains unverified',
  )
  accountState = 'in'
  await act('Show my GitHub repositories', gh, { action: 'repositories' })
  ok(visible === 'githubRepos', 'Repository picker opens without returning private repository names')
  await act('Push my changes to GitHub', gh, { action: 'push_review' })
  ok(prepared.kind === 'panel' && prepared.value === 'githubReview', 'Push request routes to review only')
  const mail = 'Draft an email to qa@example.invalid in Gmail',
    args = {
      to: 'qa@example.invalid',
      subject: 'Review + QA',
      body: 'Hello\n&bcc=unexpected@example.invalid',
    }
  await stop(() => act(mail, 'compose_email', args), /Cancelled/, 'Decline email handoff')
  ok(!opened, 'No browser on rejected action')
  allow = true
  await act(mail, 'compose_email', args)
  const url = new URL(opened)
  ok(
    url.hostname === 'mail.google.com' &&
      url.searchParams.get('body') === args.body &&
      !url.searchParams.has('bcc'),
    'Gmail draft encoding and recipient containment',
  )
  ok(
    pro.compose({ ...args, client: 'outlook' }).startsWith('https://outlook.office.com/') &&
      pro.compose({ ...args, client: 'default' }).startsWith('mailto:'),
    'Outlook and default mail drafts',
  )
  await stop(
    () => act(mail, 'compose_email', { ...args, to: 'wrong@example.invalid' }),
    /recipient/,
    'Substituted recipient refused',
  )
  await act('Schreib eine Mail an qa@example.invalid', 'compose_email', args)
  ok(opened.includes('qa%40example.invalid') || opened.includes('qa@example.invalid'), 'The draft opens for a request in another language')
  await stop(() => act('Schreib eine Mail', 'compose_email', { ...args, to: '' }), /recipient/, 'No recipient, no draft')
  await stop(
    () => act('Open https://localhost/ in browser', 'open_browser', { url: 'https://localhost/' }),
    /public HTTPS/,
    'Browser refuses localhost',
  )
  await stop(
    () => act('Open https://example.org/ in the browser', 'open_browser', { url: 'https://example.net/' }),
    /exact/,
    'Browser must match requested URL',
  )
  await act('Open https://example.org/ in the browser', 'open_browser', { url: 'https://example.org/' })
  ok(opened === 'https://example.org/', 'Approved browser handoff to a test double')
  await stop(
    () => act('Download Chrome', 'download_app', { app: 'Firefox' }),
    /supported/,
    'Package substitution rejected',
  )
  allow = false
  await stop(
    () => act('Download Chrome', 'download_app', { app: 'Chrome' }),
    /Cancelled/,
    'No download without approval',
  )
  await stop(
    () => act('Search web', 'search_sources', { query: 'Public test' }),
    /Cancelled/,
    'Declined web request sends no query',
  )
  await stop(
    () => act('Read GitHub example/sample', 'github_repository', { repository: 'other/example' }),
    /Name the owner/,
    'Cross-repository reads require an explicit name',
  )
  await stop(
    () =>
      act('Read GitHub example/sample', 'github_repository', {
        repository: 'example/sample',
        action: 'file',
        path: '../.env',
      }),
    /source path/,
    'Repository reader rejects traversal',
  )
  await act('Switch to Vector', 'control_app', { action: 'model', value: 'Vector' })
  ok(prepared.kind === 'model' && prepared.value === 'Q4_K_M', 'Model change deferred until reply ends')
  await act('Set reasoning to Deep', 'control_app', { action: 'reasoning', value: 'Deep' })
  ok(options.level === 3, 'Explicit reasoning preference updated')
  await stop(
    () => act('Set reasoning to Brief', 'control_app', { action: 'reasoning', value: 'Deep' }),
    /explicitly/,
    'Substituted setting refused',
  )
  await stop(
    () => act('Show my model settings', 'control_app', { action: 'admin' }),
    /Unsupported/,
    'No permission elevation through controls',
  )
  await stop(
    () => act('Show my GitHub repositories', gh, { action: 'repositories' }, false),
    /request ended/,
    'An ended request cannot act anymore',
  )
  ok(await act('Check GitHub', gh, { action: 'status' }), 'A job goes on while another chat is on screen')
  const reader = require('../app/reader.cjs'),
    sources = require('../app/sources.cjs')
  const start = 'https://reference.example.org/topic',
    next = 'https://reference.example.org/end'
  const sample = sources.page({
    url: start,
    type: 'text/html',
    raw: '<article><script>hide()</script>Docs <a href="/end#main">More <b>data</b></a> <a href="file:///private">x</a><a href="https://127.0.0.1/">x</a><a href="https://example.org/?token=bad">x</a><a href="/end">Duplicate</a><form>Hidden</form></article>',
  })
  ok(
    sample.links.length === 1 && sample.links[0].url === next && sample.links[0].title === 'More data',
    'Unique public links only, resolved against the current page',
  )
  ok(!sample.text.includes('hide()') && !sample.text.includes('Hidden'), 'Skip script and form contents')
  const approved = [],
    ask = async (_, detail) => approved.push(detail.split('\n')[0]),
    noOp = async () => {}
  const mockRead = async (mode, url, review) => {
    await review(url, 0)
    return url === start
      ? sample
      : { url: next, text: 'Sample '.repeat(630) + 'Here it is', links: [], partial: false }
  }
  const browse = (i, args, consent = ask, fn = mockRead) => reader.browse(i, args, consent, noOp, fn)
  const info = tools.intent('can u browse ' + start + ' then follow the More data link')
  const followed = await browse(info, { url: start })
  ok(
    followed.url === next &&
      followed.followedFrom === start &&
      followed.partial &&
      approved.join() === [start, next].join(),
    'A named link is resolved and approved separately',
  )
  const simple = tools.intent('please read ' + start)
  const ref = (await browse(simple, { url: start })).links[0].ref
  const section = await browse(simple, { url: ref, section: '2' })
  ok(
    section.quote.includes('Here it is') && section.section === 2,
    'An observed link and a later page section',
  )
  const hits = approved.length
  const found = await browse(simple, { url: ref, find: 'here it is' })
  ok(
    found.found && found.quote.includes('Here it is') && hits === approved.length,
    'Find on a cached page without a second network request',
  )
  await stop(() => browse(simple, { url: ref, section: 0.5 }), /valid section/, 'Invalid page section')
  await stop(
    () => browse(simple, { url: 'https://reference.example.org/other' }),
    /supplied URL/,
    'Guessed paths are refused',
  )
  await stop(
    () => browse(tools.intent('read ' + start), { url: ref }),
    /supplied URL/,
    'Links expire with the turn',
  )
  await stop(
    () => browse(tools.intent('dont browse ' + start), { url: start }),
    /Ask to browse/,
    'Negative request',
  )
  const deny = tools.intent('please visit ' + start)
  await stop(
    () =>
      browse(deny, { url: start }, async () => {
        throw Error('Cancelled')
      }),
    /Cancelled/,
    'Declined read',
  )
  await stop(() => browse(deny, { url: start }), /Browsing stopped/, 'No retry after cancellation')
  const ambiguous = tools.intent('browse ' + start + ' then follow the Unavailable link')
  const missing = await browse(ambiguous, { url: start })
  ok(missing.error && !missing.followedFrom, 'Unavailable link label reported')
  const redirect = tools.intent('browse ' + start),
    redirectQueue = []
  await stop(
    () =>
      browse(
        redirect,
        { url: start },
        async (_, detail) => {
          redirectQueue.push(detail.split('\n')[0])
          if (redirectQueue.length > 1) throw Error('Cancelled')
        },
        async (_, u, review) => {
          await review(u, 0)
          await review(next, 1)
          return sample
        },
      ),
    /Cancelled/,
    'Declined redirect',
  )
  ok(redirectQueue.length === 2 && redirect.webCancelled, 'Redirect review stops the turn')
  const resultsIntent = tools.intent('search the web for documents')
  const resultRef = reader.remember(resultsIntent, [{ title: 'Source', url: start }])[0].ref
  ok((await browse(resultsIntent, { url: resultRef })).url === start, 'Open an observed search result')
  const alt = test('please open https://example.org/ in my browser')
  ok(alt.tools[0].function.name === 'open_browser', 'External browser stays available')
  const nr = require('../app/request.cjs'),
    short = require('../app/short-answer.cjs')
  const typed = 'hey can u raed this n lmk wats it abt https://reference.example.org/raed'
  const seed = tools.intent(typed)
  ok(
    seed.select === 'browse_page' &&
      seed.text === typed &&
      reader.direct(seed) === 'https://reference.example.org/raed',
    'Spelling corrections leave the requested URL and original message intact',
  )
  ok(
    tools.intent('searhc the web for browser docs').select === 'search_sources',
    'Search with transposed letters',
  )
  ok(
    !test('how do i sign in to github dont actually do it just tell me how').tools,
    'A request for guidance runs no tools',
  )
  ok(
    !test('what happens if i click connect my GitHub?').tools,
    'A hypothetical account question is informational',
  )
  ok(!test('just explain how to run a command').tools, 'No execution for explanation only')
  ok(
    !nr.advice('Can u check my project and tell me how it works?'),
    'Keep tools for actionable project questions',
  )
  ok(
    !reader.direct(tools.intent('please read ' + start + ' and compare to ' + next)),
    'Never guess the target for a comparison',
  )
  const followUp = (s, history, name = 'browse_page') => {
    const body = {
      messages: [
        { role: 'system', content: 'Test' },
        { role: 'user', content: 'Previous question' },
        { role: 'assistant', tool_calls: [{ id: 't0', function: { name } }] },
        { role: 'tool', tool_call_id: 't0', content: JSON.stringify(history) },
        { role: 'assistant', content: 'Reply https://not-a-source.example.org/' },
        { role: 'user', content: s },
      ],
      tools: [{ function: { name: 'browse_page' } }],
    }
    const turn = {}
    tools.route(body, turn, s, [])
    return turn.integrationIntent
  }
  const prior = { url: start, quote: 'a', links: [{ url: next, title: 'More data' }] }
  const follow = followUp('now follow the More data link n lmk what it says', prior)
  ok(
    follow.relatedURL === next && reader.direct(follow) === next,
    'Follow-up uses a verified link from the preceding tool',
  )
  ok(
    !followUp('now follow the More data link', prior, 'write').relatedURL,
    'Unrelated tools cannot supply web links',
  )
  ok(!followUp('do not follow the More data link', prior).relatedURL, 'Declined follow-up stays local')
  ok(
    !followUp('open the More data link', { ...prior, links: [...prior.links, ...prior.links] }).relatedURL,
    'Duplicate labels require clarification',
  )
  ok(
    followUp('read the second result', { results: [{ url: start }, { url: next }] }, 'search_sources')
      .relatedURL === next,
    'Second result resolves in the current chat',
  )
  const summary = {
    integrationIntent: seed,
    webProposed: true,
    webEvidence: { url: start, quote: 'test text' },
  }
  const limits = ['concise', 'standard', 'detailed'].map((k) => short.plan(summary, k))
  ok(
    limits[0].words < limits[1].words && limits[1].words < limits[2].words,
    'Summary length follows the chosen style',
  )
  ok(
    short.plan({ ...summary, webEvidence: null }).notice.includes('could not verify'),
    'No evidence means no generated summary',
  )
  ok(
    short.plan({ ...summary, webEvidence: { error: 'Cancelled' } }).notice.includes('cancelled'),
    'Canceled read has a clear status',
  )
  const para = 'The example domains are reserved for documentation purposes.'
  const filtered = short.finish(para + '\n\n' + para + '\nhttps://unrelated.example.org/', limits[1])
  ok(
    filtered === para + '\n\nSource · ' + start,
    'Deduplicate a web answer and append the verified citation once',
  )
  ok(!short.finish('text</think>again', limits[1]).includes('think'), 'Hide malformed template output')
  const directEvent = require('../app/structured-write.cjs').browse(start)
  ok(
    directEvent.includes('browse_page') && directEvent.includes(start) && !directEvent.includes('write'),
    'A direct URL produces a reader call only',
  )
  ok(
    short.unsupportedCount('They handle five categories.', 'The article lists many services.'),
    'Detect unsupported totals in a short summary',
  )
  ok(
    !short.unsupportedCount('They handle five categories.', 'There are 5 categories.'),
    'Accept number words supported by the source',
  )
  const e = {
    ...limits[1],
    source:
      'This public page covers several distinct kinds of information.\nThe team supports the main division and the testing division.',
    question: 'What divisions do they support?',
  }
  const fallback = short.finish('They support seven divisions.', e)
  ok(
    !fallback.includes('seven') && fallback.includes('testing division'),
    'Use matching evidence instead of a questionable total',
  )
  ok(
    !short.plan({ ...summary, integrationIntent: { ...seed, text: 'give me the full report on ' + start } }),
    'Do not cap requested reports as page summaries',
  )
  const makeStream = async function* (s) {
    const out = (d, reason = null) =>
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: reason }] }) + '\r\n\r\n'
    const raw = Buffer.from(
      out({ role: 'assistant' }) +
        out({ reasoning_content: 'unpublished' }) +
        out({ content: s }) +
        out({}, 'stop') +
        'data: [DONE]\n\n',
    )
    for (let i = 0; i < raw.length; i += 9) yield raw.subarray(i, i + 9)
  }
  const render = async (s) => {
    let out = ''
    for await (const row of short.collect(makeStream(s), limits[1])) out += row
    return out
      .split('\n')
      .filter((l) => l.startsWith('data: {'))
      .map((l) => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content || '')
      .join('')
  }
  const multilingual = await render('Café. 研究 notes ✅')
  ok(
    multilingual.includes('Café. 研究 notes ✅') && !multilingual.includes('unpublished'),
    'Stream boundaries preserve UTF-8 and isolate reasoning',
  )
  const sourceOnce = await render((para + '\n').repeat(12))
  ok(
    sourceOnce.split(para).length === 2 && sourceOnce.split(start).length === 2,
    'One paragraph and one source after a repeated stream',
  )
  const bounded = await render(Array.from({ length: 180 }, (_, i) => 'term' + i).join(' '))
  ok(
    bounded.split('\n')[0].split(/\s+/).length <= 84,
    'A routine Standard page answer respects its display limit',
  )
  ok(
    !(await render('draft</think> more text')).includes('draft'),
    'Malformed boundaries are suppressed in summary streams',
  )
  ok(!tools.intent('how do i connect to GitHub').connect, 'Advice cannot start authentication')
  for (const old of ['Cancelled. No action was taken.', 'The request ended', 'Browsing stopped.']) {
    const b = {
      messages: [
        { role: 'system', content: 'Test' },
        { role: 'user', content: 'Earlier' },
        { role: 'tool', tool_call_id: 'old', content: JSON.stringify({ error: old }) },
        { role: 'user', content: typed },
      ],
      tools: [{ function: { name: 'browse_page' } }],
    }
    const fresh = {}
    tools.route(b, fresh, typed, [])
    ok(
      b.tool_choice === 'required' &&
        b.tools?.[0].function.name === 'browse_page' &&
        b.messages.at(-1).content === typed,
      'New request ignores earlier ' + old,
    )
  }
  console.log(n + ' Work tool checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
