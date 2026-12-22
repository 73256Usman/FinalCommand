'use strict'
const assert = require('node:assert/strict')
const gate = require('../app/tool-gate.cjs')
const tools = require('../app/tool-safety.cjs')
const budget = require('../app/context-budget.cjs')
const { Engine } = require('../app/engine.cjs')
const access = require('../app/file-access.cjs')
const market = require('../app/public-search.cjs')
const { intent } = require('../app/work-connectors.cjs')
let count = 0
const check = (ok, msg) => {
  assert.ok(ok, msg)
  count++
  console.log('PASS  ' + msg)
}
const call = (id, name, args) => ({
  type: 'function',
  id,
  function: { name, arguments: JSON.stringify(args) },
})
const reply = (id, content) => ({ role: 'tool', tool_call_id: id, content })
const transcript = (t, c, r) => {
  tools.track(t, [
    { role: 'user', content: 'check these records' },
    { role: 'assistant', tool_calls: [c] },
    reply(c.id, r),
  ])
}
const read = (id, file_path, offset) => call(id, 'read', { file_path, offset })
async function main() {
  for (const question of [
    'how much are they on amazon',
    'can you send me a link on amazon for a fully assembled kit',
    'on ebay instead?',
    'check the recent prices for a wired keyboard',
    'how much is a Logitech m185 these days',
    'what about ebay',
    'can you search the web for a price',
    'what does this cost on ebay',
    'current pricing for a M185 mouse',
    'lmk the cheapest price for a mouse online',
  ]) {
    const i = intent(question)
    check(i.select === 'search_sources' && i.market && i.explicit, 'Search selected · ' + question)
  }
  for (const question of [
    'how much memory am i using',
    'why is the app slow',
    'dont search for a price',
    'do not use amazon',
    'check the price column in budget.csv',
    'read this local log',
    'show me my orders on amazon',
    'how can i buy a mouse on amazon',
    'how much context is left',
    'explain how to find the price',
    'write python code for a pricing model',
    'download my invoice from Amazon',
    'list my recent orders on eBay',
  ]) {
    check(!intent(question).market, 'No shopping action · ' + question)
  }
  const i = intent('how much are they on amazon')
  check(
    market.query(i, 'M185 mouse').startsWith('site:amazon.com '),
    'Scope the approved search to the named store',
  )
  assert.throws(() => market.query(i, 'A:\\private.txt'))
  assert.throws(() => market.query(i, 'they'))
  check(!market.quote({ text: 'Robot Check\n$39.99' }), 'Never quote challenge pages')
  check(
    market.quote({ text: 'Free shipping over $50.00\n$12.99$12.99' }) === '$12.99',
    'One visible amount with duplicate markup',
  )
  const events = []
  const lookup = () => [
    { url: 'https://amazon.com.invalid/something', title: 'Wrong store M185' },
    { url: 'https://www.amazon.com/dp/TEST01', title: 'M185 mouse' },
  ]
  const fake = await market.lookup(
    i,
    'M185 mouse',
    async (title) => events.push(title),
    () => {},
    lookup,
    async (_, url, review) => {
      await review(url, 0)
      return { text: 'M185\n$19.19', url }
    },
  )
  check(
    fake.results.length === 1 && events.length === 2,
    'Search reviewed once and one in-domain page checked',
  )
  check(market.receipt(i, fake).includes('$19.19'), 'Price grounded in returned page')
  const empty = await market.lookup(
    i,
    'M185',
    () => {},
    () => {},
    () => [],
  )
  check(
    !/\$/.test(market.receipt(i, empty)) && market.receipt(i, empty).includes('Open the search'),
    'Missing prices yield a labelled search link',
  )
  let sent = 0
  await assert.rejects(
    market.lookup(
      i,
      'M185',
      () => {
        throw Error('Cancelled')
      },
      () => {},
      () => {
        sent++
      },
    ),
    /Cancelled/,
  )
  check(sent === 0, 'Cancelled search sends nothing')
  const ask = { get: () => ({ current: () => 'read-only' }) },
    full = { get: () => ({ current: () => 'full-files' }) }
  const old = process.env.FINALCOMMAND_KEY
  try {
    process.env.FINALCOMMAND_KEY = 'test-stub'
    for (const name of [
      'read',
      'write',
      'edit',
      'apply_patch',
      'glob',
      'grep',
      'read_document',
      'inspect_table',
      'read_image',
    ]) {
      const exec = { agent: { session: {} }, name, arguments: { file_path: 'Z:\\test.txt' } }
      check(access.gate(ask, exec, { kind: 'allow' }).kind === 'ask', 'Ask · ' + name)
      check(!access.filePolicy(exec, { mode: 'read-only' }), 'No grant before approval · ' + name)
      check(access.gate(full, exec, { kind: 'allow' }).kind === 'allow', 'Full access · ' + name)
      check(
        access.gate(full, exec, { kind: 'deny' }).kind === 'deny',
        'Preserve existing restrictions · ' + name,
      )
    }
    const a = { agent: { session: {} }, name: 'write', arguments: { file_path: 'C:\\test.txt' } }
    access.gate(ask, a, { kind: 'allow' })
    access.allow(a)
    check(
      !!access.filePolicy(a, { mode: 'read-only' }) && !access.filePolicy({ ...a }, { mode: 'read-only' }),
      'A file approval cannot grant another invocation',
    )
    const remote = { ...a, host: 'remote' }
    access.gate(full, remote, { kind: 'allow' })
    access.allow(remote)
    check(!access.filePolicy(remote, { mode: 'workspace-write' }), 'No local file grant for remote execution')
    check(!access.filePolicy({ ...a, name: 'pwsh' }, { mode: 'read-only' }), 'No shell escalation')
  } finally {
    if (old === undefined) delete process.env.FINALCOMMAND_KEY
    else process.env.FINALCOMMAND_KEY = old
  }
  const t = tools.turn()
  const first = read('a', 'records.txt')
  transcript(t, first, 'Verified data')
  check(
    tools.previous(t, read('b', '.\\records.txt', 1))?.text === 'Verified data',
    'Read normalized within one user turn',
  )
  check(!tools.previous(t, read('c', 'records.txt', 101)), 'Another page is a distinct operation')
  check(!tools.previous(tools.turn(), first), 'No result cache across chats or turns')
  transcript(t, call('d', 'write', { file_path: 'records.txt', content: 'new' }), 'ok')
  check(!tools.previous(t, first), 'Read after a write must reach disk')
  const other = tools.turn()
  transcript(other, call('e', 'search_sources', { query: ' Mouse  M185 ' }), 'source A')
  check(
    tools.previous(other, call('f', 'search_sources', { query: 'mouse m185', source: 'web' }))?.text ===
      'source A',
    'Collapse duplicate web searches across tool IDs',
  )
  check(
    !tools.previous(other, call('g', 'search_sources', { query: 'mouse m185', source: 'papers' })),
    'Different search provider allowed',
  )
  const t2 = tools.turn()
  transcript(t2, first, 'verified content')
  const proposal = { ...first, id: 'new-id', index: 0 }
  const packet = (delta, finish_reason) =>
    Buffer.from('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n')
  const blocks = [
    packet({ tool_calls: [proposal] }, null),
    packet({}, 'tool_calls'),
    Buffer.from('data: [DONE]\n\n'),
  ]
  let seen = '',
    wire = ''
  const reuse = tools.reuse(
    {
      json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'verified content' } }] }),
    },
    t2,
    new AbortController().signal,
    () => true,
  )
  for await (const chunk of gate.gate(blocks, {
    tools: [
      {
        type: 'function',
        function: {
          name: 'read',
          parameters: { type: 'object', properties: { file_path: { type: 'string' } } },
        },
      },
    ],
    current: () => true,
    reuse,
    record: (v) => (seen = v),
  }))
    wire += chunk
  check(
    seen === 'reused' && !wire.includes('tool_calls') && wire.includes('verified content'),
    'The same successful read is not dispatched twice',
  )

  const sweep = new Set()
  for (let free = 256; free <= 26000; free += 7) {
    const value = budget.initial(free, 5701, 768)
    assert.ok(value >= (free >= 8000 ? budget.floor : budget.minFloor) && value <= budget.ceiling && value % budget.page === 0)
    sweep.add(value)
  }
  check(sweep.size > 300, 'Dynamic VRAM sweep uses more than 300 different page-aligned allocations')
  const state = { ctx: 80000, margin: 768 }
  let trend = {}
  for (let n = 0; n < 10000; n++) {
    trend = budget.next(state, n % 2 === 0 ? 1550 : 530, 100000, trend)
    assert.ok(!trend.capacity)
  }
  check(true, '10,000 oscillating memory samples do not trigger repeated reloads')
  for (let n = 0; n < 4; n++) trend = budget.next(state, 2160, 120000, trend)
  check(trend.capacity > state.ctx, 'Reclaim sustained spare memory')
  for (let n = 0; n < 2; n++) trend = budget.next(state, 350, 120000, trend)
  check(trend.capacity < state.ctx, 'Reduce context under sustained pressure')
  check(
    budget.next(state, 120, 500).capacity < state.ctx,
    'Severe memory pressure bypasses the normal cooldown',
  )
  check(!budget.next(state, NaN, 500).capacity, 'Invalid telemetry ignored')
  let launches = 0
  const e = new Engine(
    () => {},
    () => false,
  )
  e.scan = async () => ({
    battery: false,
    totalRam: 32000,
    freeRam: 16000,
    logical: 16,
    gpu: { type: 'cuda', id: 'CUDA0', name: 'Virtual', free: 8600 },
  })
  e.sampleMemory = async () => undefined
  e.boot = async () => {
    launches++
    e.proc = { kill() {} }
  }
  const opts = { autoContext: true, backend: 'auto', quant: 'Q4_K_M', ctx: 32768 }
  await e.load(opts)
  const initial = e.state.ctx
  e.readyAt = Date.now() - 100000
  e.sampleMemory = async () => 350
  await e.pulse()
  await e.pulse()
  check(!!e.state.resize, 'Worker notes pending change')
  await e.load({ ...opts, allowResize: false })
  check(launches === 1 && e.state.ctx === initial, 'A tool step cannot restart a running worker')
  await e.load({ ...opts, allowResize: true })
  check(launches === 2 && e.state.ctx < initial, 'Resize is applied at the next turn')
  e.stop()

  const fit = require('../app/prompt-budget.cjs').fit
  const choose = (q, names = []) => {
    const body = {
      messages: [
        { role: 'system', content: 'policy' },
        { role: 'user', content: q },
      ],
      tools: [
        ...new Set([
          'read',
          'glob',
          'grep',
          'edit',
          'write',
          'pwsh',
          'workflow',
          'create_goal',
          'schedule_create',
          'cua_run_code',
          'list_mcp_resources',
          'list_agents',
          'read_image',
          'job_list',
          'subagent',
          'web_fetch',
          'plugin_manager',
          ...names,
        ]),
      ].map((name) => ({ function: { name } })),
    }
    const initial = body.tools.slice()
    const size = fit(
      body,
      {},
      {
        question: q.length > 4096 ? q.slice(0, 2200) + ' […] ' + q.slice(-1400) : q,
        longQuestion: q.length > 4096,
      },
      'work',
    )
    assert.equal(body.messages.at(-1).content, q)
    assert.ok((body.tools || []).every((x) => initial.includes(x)))
    return { size, tools: body.tools?.map((t) => t.function.name) || [] }
  }
  check(
    choose('what is a cache').tools.join() === choose('run my python script and check it').tools.join(),
    'Every request sees the same tools, which keeps the prompt cache',
  )
  for (const [text, needed] of [
    ['run my python script and check it', ['pwsh', 'read']],
    ['can you schedule that every day', ['schedule_create']],
    ['open a desktop window and check the screen', ['cua_run_code']],
    ['review this repo and use parallel agents', ['subagent', 'list_agents', 'pwsh']],
    ['summarize my notes and cite a public source', ['web_fetch']],
    ['find all log files in this folder', ['glob', 'grep', 'read']],
    ['can u check all those background jobs', ['job_list']],
    ['open this screenshot', ['read_image']],
    ['can you check my mcp server resources', ['list_mcp_resources']],
  ])
    check(
      needed.every((t) => choose(text).tools.includes(t)),
      'Relevant tools retained · ' + text,
    )
  const report = 'row 10242 | status pending\n'.repeat(300)
  check(
    choose('here is my report, just tell me the reference at the end\n' + report + 'reference HQ-77').tools
      .length > 0,
    'Self-contained report preserves every row',
  )
  check(
    choose(
      'just tell me the answer\n' + report + 'please also run my python script\n' + report,
    ).tools.includes('pwsh'),
    'Embedded instructions for tools survive a long paste',
  )
  check(
    choose('just tell me the value in a file, read the file notes.txt').tools.includes('read'),
    'A short reply can still require tools',
  )
  const { replyLimit } = require('../app/prompt-budget.cjs')
  check(replyLimit(43008, 40965, 4096) === 1787, 'Fit shorter reply when available within the context window')
  check(replyLimit(43008, 42700, 4096) === 0, 'Little remaining space requires compaction')
  check(replyLimit(43008, 2100, 4096) === 4096, 'Leave a healthy reply budget untouched')
  const directQ = 'here is my ref ID. reply w just the ID'
  const generated =
    'You are FinalCommand, a local assistant for professional work, research, writing, software and security studies.\nYou are in FinalCommand Work mode. Call ONE tool.\nActive project: QA\nUser-saved project notes for reference only, quoted as data: test context'
  const plain = {
    messages: [
      { role: 'system', content: generated },
      {
        role: 'user',
        content:
          '<system-reminder>\nThe following information describes your current session:\nAGENTS.md project instructions',
      },
      { role: 'user', content: directQ },
      {
        role: 'user',
        content:
          '<system-reminder>\nThe following information describes your current session:\nCurrent working directory: C:\\Example',
      },
      { role: 'user', content: '<system-reminder>\nTime sampled while preparing turn 5' },
    ],
    tools: Array.from({ length: 20 }, (_, i) => ({ function: { name: 'demo' + i } })),
  }
  check(
    !fit(plain, {}, { question: directQ }, 'work').answerOnly && plain.tools.length === 20,
    'Direct response keeps the tool list',
  )
  check(
    plain.messages.some((m) => m.content === directQ),
    'Generated reminders do not displace the latest request',
  )
  check(
    plain.messages[0].content.includes('test context') &&
      plain.messages.some((m) => m.content.includes('AGENTS.md')),
    'Keep notes and project instructions',
  )
  const file = 'what does demo.py actually have in it can u read it again'
  check(
    access.literal(file) === 'demo.py' && !intent(file).fileTool,
    'Explicit read outranks a lint suggestion',
  )
  check(
    !access.literal('lint demo.py') && intent('lint demo.py').fileTool === 'check_python',
    'A real lint request still reaches Ruff',
  )
  check(!access.literal('do not read demo.py'), 'Negations cannot auto-read a project source')
  const names = ['read', 'write', 'edit', 'grep', 'glob']
  function absolute(q) {
    return access.focus(
      {
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: q },
        ],
        tools: names.map((name) => ({ function: { name } })),
      },
      {},
      { question: q },
    )
  }
  check(
    absolute('hey read D:\\Demo data\\sample.log for me') === 'D:\\Demo data\\sample.log',
    'Copy an exact drive path, including spaces',
  )
  check(!absolute('do not read C:\\private.log'), 'Declined path is never dispatched automatically')
  check(!absolute('how do i read C:\\notes.txt'), 'Question about instructions is not authority')
  check(
    !absolute('compare C:\\one.log and C:\\two.log'),
    'Compound requests are not reduced to the first file',
  )

  check(
    absolute('hey can u read sample.log n lmk the test run name and result') === 'sample.log',
    'A completed run is a subject, not a command',
  )
  check(!absolute('read sample.log and run tests'), 'Command still needs full tools')
  check(!absolute('read sample.log and summary.txt'), 'Mixed formats need both sources')
  check(!absolute('should i read sample.log'), 'Advice never dispatches a read')
  const dir = process.cwd()
  const dest = require('node:path').join(dir, 'notes.md')
  const verifyQ = 'save the values from those logs into notes.md then check it saved right'
  function verify(q, turn = {}, file = dest, result = 'Created file', action = 'write') {
    const body = {
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: q },
        {
          role: 'assistant',
          tool_calls: [
            { id: 'one', function: { name: action, arguments: JSON.stringify({ file_path: file }) } },
          ],
        },
        {
          role: 'tool',
          tool_call_id: 'one',
          content: '<path>' + file + '</path>\n<type>file</type>\n<content>\n' + result + '\n</content>',
        },
      ],
      tools: ['read', 'write', 'edit', 'pwsh'].map((name) => ({ function: { name } })),
    }
    return access.verifyExport(body, turn, { question: q }, dir)
  }
  const track = {}
  check(verify(verifyQ, track) === 'notes.md', 'A successful save can be verified by an ordinary read')
  check(!verify(verifyQ, track), 'No repeated verification')
  check(!verify(verifyQ, { userDenied: true }), 'Never override a denied request')
  check(!verify(verifyQ, {}, dest, 'Cancelled'), 'Cancelled save has no successful receipt')
  check(!verify(verifyQ, {}, dest + '.bak'), 'No verification of a different target')
  check(!verify(verifyQ, {}, dest, 'Created file', 'read'), 'Read text cannot pose as a write receipt')
  check(!verify('do not ' + verifyQ), 'A negative request cannot trigger a read')
  check(!verify('if you ' + verifyQ), 'A conditional request cannot trigger a read')
  const reply = require('../app/replies.cjs')
  async function streamAnswer(parts, thinking = true) {
    const delta = (d, r = null) =>
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: r }] }) + '\n\n'
    const s =
      (thinking ? delta({ reasoning_content: 'separate channel' }) : '') +
      parts.map((content) => delta({ content })).join('') +
      delta({}, 'stop') +
      'data: [DONE]\n\n'
    const bytes = Buffer.from(s)
    let text = ''
    for await (const row of reply.protect([
      bytes.subarray(0, 31),
      bytes.subarray(31, bytes.indexOf(0xe2) + 1 > 32 ? bytes.indexOf(0xe2) + 1 : 42),
      bytes.subarray(bytes.indexOf(0xe2) + 1 > 32 ? bytes.indexOf(0xe2) + 1 : 42),
    ]))
      text += row
    const packets = text
      .split('\n')
      .filter((s) => s.startsWith('data: {'))
      .map((s) => JSON.parse(s.slice(6)).choices[0])
    assert.equal(packets.at(-1).finish_reason, 'stop')
    if (thinking) assert.equal(packets[0].delta.reasoning_content, 'separate channel')
    return packets.map((c) => c.delta.content || '').join('')
  }
  const echoed = 'Lime-541 ✓\n</think>\n\nLime-541 ✓'
  for (let k = 1; k < echoed.length; k++) {
    assert.equal((await streamAnswer([echoed.slice(0, k), echoed.slice(k)])).trim(), 'Lime-541 ✓')
  }
  check(
    (await streamAnswer([...echoed])).trim() === 'Lime-541 ✓',
    'Split marker and replay suppressed across byte and token boundaries',
  )
  check((await streamAnswer(['a\n</think>\n\nb'])) === 'a\nb', 'New content after a stray delimiter survives')
  check((await streamAnswer(['a\n</thi'])) === 'a\n</thi', 'Incomplete literal survives stream close')
  check((await streamAnswer([echoed], false)) === echoed, 'Plain content does not use the reasoning protocol')
  const literal = '\x60\x60\x60xml\n' + echoed + '\n\x60\x60\x60'
  check((await streamAnswer([...literal])) === literal, 'Fenced examples stay intact')
  check(!reply.enabled([{ role: 'user', content: 'explain </think>' }]), 'Explicit markup request preserved')
  console.log(count + ' routing and adaptation checks passed.')
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
