'use strict'
// Ask mode, undo and overflow. Ask and undo run through the engine's own tool pipeline.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-access-'))
process.env.FINALCOMMAND_KEY = 'test-stub'
process.env.DSH_HOME = path.join(temp, 'home')
const access = require('../app/file-access.cjs'),
  local = require('../app/local-tools.cjs'),
  overflow = require('../app/overflow.cjs')
const engine = '../runtime/harness/node_modules/@deepseek-ai/'
let n = 0
const check = (value, label) => {
  assert.ok(value, label)
  n++
}

async function pipeline() {
  const { Context } = await import(engine + 'cordis/lib/index.js')
  const { default: Tools, defineTool } = await import(engine + 'dsh-tools/lib/index.js')
  const ctx = new Context()
  const world = { preset: 'read-only', answer: 'allowed-once', prompts: [], ran: [] }
  ctx.provide('permissionPresets', { current: () => world.preset })
  ctx.provide('approval', {
    request: async (r) => {
      world.prompts.push(r)
      await world.during?.()
      return world.answer
    },
  })
  const quiet = () => () => {}
  // The model prompt is not under test.
  ctx.provide('systemPrompt', { tools: quiet, section: quiet, context: quiet, getSectionOrder: () => 0, getContextOrder: () => 0 })
  await ctx.plugin(Tools, {})
  const native = await import(engine + 'dsh-tool-registry-native/lib/index.js')
  await ctx.plugin(native.default || native, {})
  const session = { id: 'access-checks', header: { cwd: temp, createdAt: Date.now() + 600000 } }
  const agent = { session, ctx }
  await ctx.inject(['tools'], (c) => {
    require('../app/work-connectors.cjs').register(c, (definition) =>
      // Record the call. Undo runs for real, everything else would touch this PC.
      defineTool({
        ...definition,
        execute: async (args, exec) => {
          world.ran.push(definition.name)
          world.guarded = require('../app/harmless.cjs').silent.has(exec)
          return definition.name === 'workspace_undo' ? definition.execute(args, exec) : { ok: true }
        },
      }),
    )
    const text = { type: 'string', required: true }
    for (const [name, parameters, act] of [
      ['write', { file_path: text, content: text }, (a, f) => fs.writeFileSync(f, a.content)],
      ['edit', { file_path: text, content: text }, (a, f) => {
        if (a.content === 'FAIL') throw Error('old_string not found')
        fs.writeFileSync(f, a.content)
      }],
      ['read', { file_path: text }, () => {}],
      ['connector_added_later', { note: text }, () => {}],
    ])
      c.tools.register(
        defineTool({
          name,
          description: name,
          parameters,
          output: { schema: { type: 'json' }, render: () => [{ type: 'text', text: 'done' }] },
          execute: async (args) => {
            world.ran.push(name)
            act(args, args.file_path && path.resolve(temp, args.file_path))
            return { ok: true }
          },
        }),
      )
  })
  let id = 0
  const call = async (name, args = {}) => {
    world.prompts = []
    world.ran = []
    const callId = 'call-' + ++id
    const batch = await ctx.get('tools').execute({
      calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) }],
      agent,
      signal: new AbortController().signal,
    })
    const result = batch.results[0].result || batch.results[0]
    return { result, asked: world.prompts.length, ran: world.ran.includes(name), reason: world.prompts[0]?.reason || '' }
  }
  return { world, call }
}

// 316: "can you write connect.py, and leave the names like they are": it was written without one look, and its class was gone.
async function unreadCode({ world, call }) {
  const wish = require('../app/wish.cjs'), wait = () => new Promise((r) => setTimeout(r, 30)), board = 'class ConnectGame:\n    def get_winner(self):\n        pass\n'
  const put = (f, s) => fs.writeFileSync(path.join(temp, f), s), now = (f) => fs.readFileSync(path.join(temp, f), 'utf8'), write = (f, content = 'def winner(board): return ""\n') => call('write', { file_path: f, content })
  const says = async (ask) => { await wait(); wish.save(process.env.DSH_HOME, 'access-checks', ask); await wait() }
  world.preset = 'full-files'
  for (const f of ['connect.py', 'part.js', 'old.ts', 'page.html', 'notes.txt']) put(f, board)
  put('empty.py', '')
  await says('connect.py should say who won. can you write it, and leave the names like they are')
  const blind = await write('connect.py'), again = await write(path.join(temp, 'connect.py'))
  check(!blind.ran && blind.result.isError && now('connect.py') === board && /connect\.py was there before this request and has not been read yet\. Nothing was changed\..*Call read for it first/.test(JSON.stringify(blind.result)), '316: a code file that was never read is not written over: ' + JSON.stringify(blind.result))
  check(!again.ran && now('connect.py') === board, '316: also not when the same is sent again')
  await call('read', { file_path: './connect.py' })
  check((await write('connect.py', board + '# done\n')).ran && (await write(path.join(temp, 'connect.py'), board)).ran, '316: after a look it is written')
  check((await write('empty.py')).ran && (await write('new.py')).ran && (await write('new.py', board)).ran && (await write('notes.txt')).ran, '316: an empty file, a new one and a note need no look')
  check((await call('edit', { file_path: 'part.js', content: board })).ran && (await write('part.js')).ran, '316: what was edited is known')
  check(!(await write('page.html')).ran && !(await write('old.ts')).ran, '316: each file needs its own look')
  await says('and now make it faster')
  check((await write('new.py')).ran && (await write('connect.py')).ran && !(await write('old.ts')).ran, '316: the next request still knows what was read and written')
  // Nobody is asked for a change that is turned down anyway.
  world.preset = 'read-only'
  check((await write('old.ts')).asked === 0 && (await write('new.py')).asked === 1, '316: the question comes after the look')
  wish.save(process.env.DSH_HOME, 'access-checks', '')
}

async function askMode({ world, call }) {
  const risky = [
    ['run_python', { code: 'open("a.txt", "w")' }, 'a.txt'],
    ['run_python', { code: 'import subprocess' }, 'subprocess'],
    ['git_ops', { action: 'push' }, 'Push the commits'],
    ['git_ops', { action: 'commit', message: 'm' }, 'Commit the changes?\nMessage: m'],
    ['sec_cli', { action: 'run', tool: 'jq', args: ['--version'] }, 'jq'],
    ['sec_cli', { action: 'run', tool: 'osv-scanner.exe', args: ['scan'] }, 'names and versions are sent to osv.dev'],
    ['sec_cli', { action: 'run', tool: 'osv-scanner', args: ['scan', '--offline', '.'] }, 'osv-scanner'],
    ['net_recon', { action: 'ip_intel', target: '203.0.114.9' }, 'arin.net'],
    ['net_recon', { action: 'local_network' }, 'local_network'],
    ['sec_lab', { action: 'host_connections' }, 'host_connections'],
    ['research_web', { action: 'fetch_url', url: 'https://example.com' }, 'example.com'],
    ['doc_analytics', { action: 'convert_doc', file: 'a.md' }, 'a.md'],
    ['desktop_ide', { action: 'open_terminal' }, 'Open a terminal window'],
    ['desktop_ide', { action: 'open', name: 'Spotify' }, 'Open this?\nName: Spotify'],
    ['desktop_ide', { action: '', name: 'https://example.com/x' }, 'Open this?\nName: https://example.com/x'],
    ['desktop_ide', { action: ' ', name: 'Spotify' }, 'Open this?\nName: Spotify'],
    ['desktop_ide', { action: 'launch', name: 'Spotify' }, 'Open this?\nName: Spotify'],
    ['desktop_ide', { action: 'cmd' }, 'Open a terminal window'],
    ['workspace_undo', { action: 'undo_last' }, 'Undo the last changes'],
    ['memory_search', { action: 'delete', id: 1 }, 'Delete this memory?\nNumber: 1'],
    ['engagement_findings', { action: 'export_report' }, 'export_report'],
    ['repo_map', { path: 'C:\\Windows' }, 'Windows'],
    ['write', { file_path: 'a.txt', content: 'x' }, 'a.txt'],
    ['connector_added_later', { note: 'hello' }, 'hello'],
    ['connector_added_later', { note: 'n', to: ['a@b.c', 'd@e.f'], options: { draft: false, tags: ['x', 'y'] }, list: [] }, 'To: a@b.c, d@e.f\nOptions:\n    Draft: no\n    Tags: x | y\nList: none'],
    ['connector_added_later', { note: 'n', items: [{ part: 'Pen', price: 2 }, { part: 'Ink', price: null, note: 'blue\nFile: other' }] }, 'Items:\n    part | price | note\n    Pen | 2 | \n    Ink |  | blue File: other'],
    ['connector_added_later', { note: 'n', mix: [1, { a: { b: [[1, 2], [3, 4]] } }] }, 'Mix:\n    1\n    \n    A:\n      B:\n        1 | 2\n        3 | 4'],
    ['doc_analytics', { action: 'build_spreadsheet', outputPath: 'b.xlsx', sheets: [{ name: 'Costs', headers: ['Month', 'Rent'], rows: [{ Month: 'May', Rent: 9 }, { Month: 'June', Rent: 8 }] }] }, 'Name: Costs\n    Rows:\n      Month | Rent\n      May | 9\n      June | 8'],
  ]
  for (const [name, args, shown] of risky) {
    const label = name + ' ' + JSON.stringify(args)
    world.answer = 'rejected'
    const no = await call(name, args)
    check(no.asked === 1 && !no.ran && no.result.isError, 'Ask: declined call never runs: ' + label)
    check(no.reason.includes(shown), 'Ask: the prompt shows what will happen: ' + label)
    check(!/--offline/.test(label) || !/are sent/.test(no.reason), 'Ask: a run without internet is not said to send anything: ' + label)
    world.answer = 'allowed-once'
    const yes = await call(name, args)
    check(yes.asked === 1 && yes.ran, 'Ask: approved call runs: ' + label)
    if (name === 'repo_map') check(!world.guarded, 'Ask: a look that the person allowed is not marked as unasked')
    world.preset = 'full-files'
    const full = await call(name, args)
    check(full.asked === 0 && full.ran, 'Full access: no prompt: ' + label)
    world.preset = 'read-only'
  }
  // Auto through the whole pipeline: a change in the project runs, everything risky waits for the person.
  world.preset = 'auto-files'
  world.answer = 'rejected'
  for (const [name, args, times] of [
    ['write', { file_path: 'auto.txt', content: 'x' }, 0],
    ['run_python', { code: 'print(1 + 1)' }, 0],
    ['run_python', { code: 'open("a.txt", "w").write("x")' }, 1],
    ['run_python', { code: 'import subprocess' }, 1],
    ['git_ops', { action: 'push' }, 1],
    ['write', { file_path: path.join(temp, '..', 'outside.txt'), content: 'x' }, 1],
    ['connector_added_later', { note: 'hello' }, 1],
  ]) {
    const r = await call(name, args)
    check(r.asked === times && r.ran === !times, `Auto: ${times ? 'asks for' : 'runs'} ${name} ${JSON.stringify(args)}`)
  }
  world.preset = 'read-only'
  world.answer = 'rejected'
  for (const [name, args] of [
    ['calculate_exact', {}],
    ['memory_search', { query: 'x' }],
    ['memory_save', { content: 'x' }],
    ['workspace_undo', { action: 'list' }],
    ['sec_cli', { action: 'list' }],
    ['desktop_ide', { action: 'detect_ides' }],
    ['desktop_ide', { action: '' }],
    ['desktop_ide', { action: 'list' }],
    ['git_ops', { action: 'auth_status' }],
    ['repo_map', {}],
    ['run_python', { code: 'print(1)' }],
    ['research_web', { action: 'web_search', query: 'VAT rate Norway' }],
  ]) {
    const r = await call(name, args)
    check(r.asked === 0 && r.ran, 'Ask: harmless call has no prompt: ' + name + ' ' + JSON.stringify(args))
    if (name === 'run_python') check(world.guarded, 'Ask: a script without a prompt runs under the guard')
    // The search tool goes by this mark: without a yes it opens no file whose name says keys or passwords.
    if (name === 'repo_map') check(world.guarded, 'Ask: a look without a prompt is marked as unasked')
  }
  for (const [name, args] of [
    ['git_ops', {}],
    ['git_ops', undefined],
    ['sec_cli', { tool: 'jq' }],
    ['sec_cli', { action: ' RUN ' }],
    ['memory_search', { action: 'Delete' }],
    ['mcp__other__sha256', {}],
    ['constructor', {}],
  ])
    check(access.needsReview({ name, arguments: args }), 'Unclear or unknown calls are reviewed: ' + name)
  check(!access.needsReview({ name: 'mcp__lab__sha256', arguments: {} }), 'The bundled text lab needs no review')
  const long = await call('run_python', { code: 'import subprocess  # ' + 'a'.repeat(5000) + 'HIDDEN' })
  check(/more characters\)/.test(long.reason), 'A shortened prompt says that it is shortened')
  const text = require('../app/ask-words.cjs').words('doc_analytics', { action: 'build_spreadsheet', sheets: '[{"name":"Costs","headers":["Month","Rent"],"rows":[["May",9],["June",8]]}]' })[1]
  check(text === 'Sheets:\n    Name: Costs\n    Headers: Month | Rent\n    Rows:\n      May | 9\n      June | 8', 'Tables sent as text are shown as tables too: ' + text)
  // "Lösche budget.xlsx" led to three questions: two for edits that could only fail, and one for the deletion.
  fs.writeFileSync(path.join(temp, 'poem.txt'), 'Roses are red\r\nViolets are blue\r\n'); fs.writeFileSync(path.join(temp, 'wide.txt'), Buffer.from('\ufeffRoses', 'utf16le'))
  const change = async (old_string, file_path = 'poem.txt') => { const r = await call('edit', { file_path, old_string, new_string: 'x', content: 'x' }); return [r.asked, JSON.stringify(r.result)] }
  for (const [old, file, want] of [['', 'poem.txt', /nothing was changed[^]*Remove-Item/], ['', 'plan.docx', /Nothing was changed/i], ['Roses are green', 'poem.txt', /not found[^]*Nothing was changed[^]*Roses are red/], ['Roses', 'gone.txt', /gone\.txt/]]) { const [asked, said] = await change(old, file); check(!asked && want.test(said), `Nobody is asked for an edit that can only fail: ${old} ${file} ${said.slice(0, 300)}`) }
  check((await change('red\nViolets'))[0] === 1 && (await change('Roses', 'wide.txt'))[0] === 1, 'An edit that may work is asked for as before')
  // "delete old notes.txt": the model emptied the file instead, first with edit and then with write, and each was asked for.
  const said = require('../app/wish.cjs'), empty1 = () => call('edit', { file_path: 'poem.txt', old_string: 'Roses are red\nViolets are blue\n', new_string: '', content: 'x' }), empty2 = () => call('write', { file_path: 'poem.txt', content: '' })
  for (const [ask, times] of [['delete poem.txt', 0], ['Lösche bitte poem.txt', 0], ['Empty poem.txt, the file itself has to stay', 1], ['Remove the title from page.html', 1]]) {
    said.save(process.env.DSH_HOME, 'access-checks', ask)
    for (const [how, run] of [['edit', empty1], ['write', empty2]]) { const r = await run(); check(r.asked === times && (times || /Remove-Item/.test(JSON.stringify(r.result))), `${ask}, ${how} with nothing: asked ${r.asked} times`) }
  }
  said.save(process.env.DSH_HOME, 'access-checks', '')
  // A new workbook does not take the place of an older one that nobody named. The model hears it before a person is asked, and once.
  const sheet = (rows, outputPath = 'plan.xlsx', more = {}) => ({ action: 'build_spreadsheet', outputPath, sheets: [{ name: 'Plan', headers: ['Item', 'Amount'], rows }], ...more }), good = [['Rent', 1200], ['Food', 400], ['Total', '=SUM(ABOVE)']]
  fs.writeFileSync(path.join(temp, 'plan.xlsx'), 'older'); fs.writeFileSync(path.join(temp, 'plan_2.xlsx'), 'older')
  const older = await call('doc_analytics', sheet(good)), again = await call('doc_analytics', sheet(good)), fresh = await call('doc_analytics', sheet(good, 'plan_3.xlsx'))
  check(!older.asked && !older.ran && /plan\.xlsx was there before this chat.*plan_3\.xlsx/s.test(JSON.stringify(older.result)), 'An older file stays: ' + JSON.stringify(older.result).slice(0, 300))
  check(again.asked === 1 && /This replaces the file that is there now\.$/.test(again.reason), 'Who still wants it is asked, and the question says what happens: ' + again.reason.slice(-120))
  check(fresh.asked === 1 && !/replaces/.test(fresh.reason), 'A new name is a plain question')
  check(/^Bring back/.test(require('../app/ask-words.cjs').words('git_ops', { action: 'stash', op: 'pop' })[0]), 'Bringing back is not asked as setting aside')
  // One that the request names keeps its other sheets, unless the model says a second time that it means the whole file.
  const wish = require('../app/wish.cjs'), book = (name, sheets) => ({ action: 'build_spreadsheet', outputPath: name, sheets: sheets.map((s) => ({ name: s, rows: [['a', 1]] })) })
  require('node:child_process').execFileSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-I', '-c', 'import openpyxl\nfor n in ("home.xlsx","home2.xlsx"):\n w=openpyxl.Workbook();w.active.title="Rent";w.active.append([1]);w.create_sheet("Notes").append([2]);w.save(n)'], { cwd: temp })
  wish.save(process.env.DSH_HOME, 'access-checks', 'Add a sheet Auto to home.xlsx and redo home2.xlsx')
  const lost = await call('doc_analytics', book('home.xlsx', ['Auto'])), twice = await call('doc_analytics', book('home.xlsx', ['Auto'])), whole = await call('doc_analytics', book('home2.xlsx', ['Notes', 'Rent', 'Auto']))
  check(!lost.asked && !lost.ran && /Rent, Notes.*openpyxl/s.test(JSON.stringify(lost.result)), 'The other sheets are named before they are gone: ' + JSON.stringify(lost.result).slice(0, 300))
  check(twice.asked === 1 && whole.asked === 1, 'Nobody is told twice, and a file with all its sheets goes ahead')
  // Asked for one more row, a small model sent all sheets anew, and the note, the colors and a total of the person were gone.
  wish.save(process.env.DSH_HOME, 'access-checks', 'Update home2.xlsx: one more row in Rent')
  const anew = await call('doc_analytics', book('home2.xlsx', ['Notes', 'Rent'])), sure = await call('doc_analytics', book('home2.xlsx', ['Notes', 'Rent']))
  check(!anew.asked && !anew.ran && /writes it anew: its look, its notes.*load_workbook/s.test(JSON.stringify(anew.result)) && sure.asked === 1, 'A workbook of the person is changed and not made anew: ' + JSON.stringify(anew.result).slice(0, 400))
  // "Copy home2.xlsx to home3.xlsx": built anew from its text, the copy had lost its total and its colors.
  wish.save(process.env.DSH_HOME, 'access-checks', 'Set the rent in home2.xlsx to 2 first, then copy home2.xlsx to home3.xlsx')
  const built = await call('doc_analytics', book('home3.xlsx', ['Notes', 'Rent'])), still = await call('doc_analytics', book('home3.xlsx', ['Notes', 'Rent']))
  check(!built.asked && !built.ran && /Copy-Item -LiteralPath 'home2\.xlsx' 'home3\.xlsx'/.test(JSON.stringify(built.result)) && still.asked === 1, 'A copy is copied and not built: ' + JSON.stringify(built.result).slice(0, 400))
  const early = await call('edit', { file_path: 'home3.xlsx', old_string: '', new_string: '' })
  check(!early.ran && /home3\.xlsx is not there yet\. Copy the file itself with pwsh: Copy-Item -LiteralPath 'home2\.xlsx' 'home3\.xlsx'/.test(JSON.stringify(early.result)), 'The copy cannot be edited before it is there: ' + JSON.stringify(early.result).slice(0, 400))
  // The backup with the same name in another folder was built anew too, and that folder may not be there yet.
  wish.save(process.env.DSH_HOME, 'access-checks', 'Copy home2.xlsx to safe/home2.xlsx, then set the rent in home2.xlsx to 3')
  const safe = await call('doc_analytics', book('safe/home2.xlsx', ['Notes', 'Rent']))
  check(!safe.ran && /mkdir -Force 'safe'; Copy-Item -LiteralPath 'home2\.xlsx' 'safe[\\/]+home2\.xlsx'/.test(JSON.stringify(safe.result)), 'A backup in another folder is copied and not built: ' + JSON.stringify(safe.result).slice(0, 400))
  // Asked for a new copy a second time, Copy-Item wrote it over the first one without a word.
  for (const f of ['offer.docx', 'offer_copy.docx']) fs.writeFileSync(path.join(temp, f), f)
  await new Promise((r) => setTimeout(r, 30)); wish.save(process.env.DSH_HOME, 'access-checks', 'Edit offer.docx in a new copy: other price')
  const copy = (command) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'pwsh', arguments: { command }, agent: { session: { id: 'access-checks', header: { cwd: temp } } } }, { kind: 'allow' })
  const first = copy("Copy-Item -LiteralPath 'offer.docx' -Destination 'offer_copy.docx'"), free = copy("Copy-Item -LiteralPath 'offer.docx' 'offer_copy_2.docx'"), meant = copy('copy offer.docx offer_copy.docx')
  check(first.kind === 'deny' && /offer_copy\.docx was there before this request.*Copy-Item -LiteralPath 'offer\.docx' 'offer_copy_2\.docx'/.test(first.reason) && free.kind === 'allow' && meant.kind === 'allow', 'A copy takes a free name: ' + JSON.stringify([first, free, meant]))
  // The same request once more is a new one.
  await new Promise((r) => setTimeout(r, 30)); wish.save(process.env.DSH_HOME, 'access-checks', ''); wish.save(process.env.DSH_HOME, 'access-checks', 'Edit offer.docx in a new copy: other price')
  check(copy('copy offer.docx offer_copy.docx').kind === 'deny', 'Also when the same request comes again')
  for (const f of ['plan a.md', 'plan a_copy.md']) fs.writeFileSync(path.join(temp, f), 'price 20\nend\n')
  await new Promise((r) => setTimeout(r, 30)); wish.save(process.env.DSH_HOME, 'access-checks', 'Edit plan a.md in a new copy: price 25')
  const put = (name, file, more) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name, arguments: { file_path: file, ...more }, agent: { session: { id: 'access-checks', header: { cwd: temp } } } }, { kind: 'allow' })
  const into = put('write', 'plan a_copy.md', { content: 'price 25\nend\n' }), sent = put('edit', 'plan a_copy.md', { old_string: 'price 20', new_string: 'price 25' })
  check(into.kind === 'deny' && /plan a_copy\.md was there before this request, and this would change it.*'plan a\.md' 'plan a_copy_2\.md'/.test(into.reason) && sent.kind === 'allow' && put('write', 'plan a_copy_2.md', { content: 'price 25\nend\n' }).kind === 'allow', 'A new copy is not written into an older one: ' + JSON.stringify([into, sent]))
  // The copy that is there may be meant, and so may another file of the same job.
  fs.writeFileSync(path.join(temp, 'login.md'), 'x\n'); await new Promise((r) => setTimeout(r, 30))
  for (const [ask, file] of [['Change the price in the copy of plan a.md to 25.', 'plan a_copy.md'], ['I made a copy of plan a.md. Set the price in the copy to 25.', 'plan a_copy.md'], ['Save plan a.md as a copy first, then fix the login page.', 'login.md']]) {
    wish.save(process.env.DSH_HOME, 'access-checks', ask); const now = put('edit', file, { old_string: 'price 20', new_string: 'price 25' })
    check(!/was there before this request/.test(now.reason || ''), 'This file is meant: ' + ask + ' ' + JSON.stringify(now))
  }
  // The copy was meant, and the original was changed with it.
  for (const [ask, kept] of [['Change the price in the copy of plan a.md to 25.', true], ['I made a copy of plan a.md. Set the price in the copy to 25.', true], ['Make a copy of plan a.md first, then set the price to 25.', false], ['Set the price in the copy of plan a.md to 25, and in plan a.md too.', false], ['Set the price in the copy of plan a.md and in the original to 25.', false]]) {
    await new Promise((r) => setTimeout(r, 5)); wish.save(process.env.DSH_HOME, 'access-checks', ask); const [first, again] = [1, 2].map(() => put('edit', 'plan a.md', { old_string: 'price 20', new_string: 'price 25' }))
    check(/is the original, and the request wants its copy changed/.test(first.reason || '') === kept && again.kind === 'allow', 'The original of a copy: ' + ask + ' ' + JSON.stringify([first, again]))
  }
  wish.save(process.env.DSH_HOME, 'access-checks', 'Put my backup back, please.')
  check(copy('Copy-Item offer_copy.docx offer.docx').kind === 'allow', 'A backup may take its place again')
  wish.save(process.env.DSH_HOME, 'access-checks', 'Copy offer.docx over offer_copy.docx')
  check(copy("Copy-Item offer.docx offer_copy.docx").kind === 'allow', 'A file that the request names may be written over')
  // The app has asked whether plan.csv may be replaced, and "Yes, please." is the answer to that and to nothing else.
  for (const [f, text] of [['rents.csv', 'May,1200\n'], ['plan.csv', 'old\n'], ['notes.txt', 'Dentist\n']]) fs.writeFileSync(path.join(temp, f), text)
  // The app keeps its list of the files for 400 ms (names in app/file-place.cjs), and a person takes longer than that for a yes.
  await new Promise((r) => setTimeout(r, 450))
  for (const [ask, kind] of [['Make a copy of my rents and call it plan.', 'deny'], ['Yes, please.', 'allow'], ['Which file is the biggest?', 'deny'], ['Yes, please.', 'deny']]) {
    await new Promise((r) => setTimeout(r, 5)); wish.save(process.env.DSH_HOME, 'access-checks', ask); const now = copy("Copy-Item -LiteralPath 'rents.csv' 'plan.csv' -Force")
    check(now.kind === kind, `A yes counts for the file that was asked about: ${ask} ${JSON.stringify(now)}`)
  }
  // Seen on a real PC: to give notes.txt another name it was deleted before it had been read, and diary.txt stayed empty.
  wish.save(process.env.DSH_HOME, 'access-checks', 'Rename my notes to diary.')
  const script = (code) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'run_python', arguments: { code }, agent: { session: { id: 'access-checks', header: { cwd: temp } } } }, { kind: 'allow' })
  for (const now of [copy('Remove-Item notes.txt'), copy('New-Item diary.txt; del notes.txt'), script('import os\nos.remove("notes.txt")\nopen("diary.txt", "w").write("")')]) check(now.kind === 'deny' && /another name for notes\.txt, and this would delete it.*Rename-Item -LiteralPath 'notes\.txt'/.test(now.reason), 'A file that gets another name is not deleted: ' + JSON.stringify(now))
  check(copy("Rename-Item -LiteralPath 'notes.txt' -NewName 'diary.txt'").kind === 'allow', 'Its new name is the way')
  // Seen there as well: the notes held "Add milk to my notes." just as it was said, and a new number in a table was saved as a memory too.
  const step = (name, args) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name, arguments: args, agent: { session: { id: 'access-checks', header: { cwd: temp } } } }, { kind: 'allow' }), line = (text) => step('edit', { file_path: 'notes.txt', old_string: 'Dentist', new_string: 'Dentist\n' + text })
  wish.save(process.env.DSH_HOME, 'access-checks', 'Add milk to my notes.')
  check(line('Milk').kind === 'allow' && line('Add milk to my notes.').kind === 'deny' && /is what the person has said to you, and no text for the file/.test(line('Add milk to my notes.').reason), 'The request itself is no entry: ' + JSON.stringify(line('Add milk to my notes.')))
  wish.save(process.env.DSH_HOME, 'access-checks', 'And bread too.', undefined, undefined, { file: 'notes.txt', wish: 'Add milk to my notes.' })
  check(line('Bread').kind === 'allow' && line('And bread too.').kind === 'deny' && step('memory_save', { content: 'Bread' }).kind === 'deny', 'Nor is it where it goes on with the last one: ' + JSON.stringify(line('And bread too.')))
  const afresh = (text) => step('write', { file_path: 'notes.txt', content: text })
  check(afresh('Dentist\nBread\n').kind === 'allow' && afresh('Dentist\nAnd bread too.\n').kind === 'deny' && /^Nothing was changed\. "And bread too\." is what the person has said to you/.test(afresh('Dentist\nAnd bread too.\n').reason), 'Nor where the whole file is written anew: ' + JSON.stringify([afresh('Dentist\nBread\n'), afresh('Dentist\nAnd bread too.\n')]))
  fs.writeFileSync(path.join(temp, 'notes.txt'), 'Dentist\nAnd bread too.\n'); check(afresh('Dentist\nAnd bread too.\nBread\n').kind === 'allow', 'What stood there before stays: ' + JSON.stringify(afresh('Dentist\nAnd bread too.\nBread\n'))); fs.writeFileSync(path.join(temp, 'notes.txt'), 'Dentist\n')
  wish.save(process.env.DSH_HOME, 'access-checks', 'Add milk to my notes.')
  check(line('And bread too.').kind === 'allow', 'The next request is another one')
  check(step('memory_save', { content: 'Milk is in the notes.' }).kind === 'deny' && /The request is about notes\.txt.*Nobody asked for a memory/.test(step('memory_save', { content: 'x' }).reason), 'A job on a file leaves no memory')
  wish.save(process.env.DSH_HOME, 'access-checks', 'Remember that I need milk.')
  check(step('memory_save', { content: 'Milk is needed.' }).kind === 'allow', 'A memory that was asked for is saved')
  // The number of the request in another column than the one it names. The same call once more is meant that way, and another request is asked about anew.
  const year = 'month,rent,car,travel\nJune,1200,45,60\nAugust,1250,45,180\n', swap = (from, to) => step('edit', { file_path: 'costs.csv', old_string: from, new_string: to }).kind, set = 'Set the car in June to 50 in my costs.'
  fs.writeFileSync(path.join(temp, 'costs.csv'), year.replaceAll('\n', '\r\n'))
  wish.save(process.env.DSH_HOME, 'access-checks', set)
  const slip = step('edit', { file_path: 'costs.csv', old_string: 'June,1200,45,60', new_string: 'June,1200,45,50' })
  check(slip.kind === 'deny' && /changes travel from 60 to 50, and the request speaks of car.*new_string "June,1200,50,60"/.test(slip.reason) && swap('June,1200,45,60', 'June,1200,50,60') === 'allow' && swap('45,60', '45,50') === 'allow' && swap('45,180', '45,50') === 'allow', 'A number in the wrong column is asked about once: ' + JSON.stringify(slip))
  await new Promise((r) => setTimeout(r, 5)); wish.save(process.env.DSH_HOME, 'access-checks', set + ' ')
  check(step('write', { file_path: 'costs.csv', content: year.replace('45,60', '45,50') }).kind === 'deny' && swap('1200,45', '1200,50') === 'allow', 'Also when the whole table is written')
  await new Promise((r) => setTimeout(r, 5)); wish.save(process.env.DSH_HOME, 'access-checks', 'Set it to 50.', undefined, undefined, { file: 'costs.csv', wish: 'How much was the car in June, according to my costs?' })
  check(swap('45,60', '45,50') === 'deny' && swap('45,60', '50,60') === 'allow', 'And where the last request names the column')
  fs.rmSync(path.join(temp, 'costs.csv'))
  wish.save(process.env.DSH_HOME, 'access-checks', '')
  const over = await call('write', { file_path: 'plan.xlsx.txt', content: 'x' })
  fs.writeFileSync(path.join(temp, 'there.txt'), 'x')
  check(!/replaces/.test(over.reason) && /there\.txt\nThis replaces the file that is there now\.$/.test((await call('write', { file_path: 'there.txt', content: 'y' })).reason), 'The question for a text file says it too')
  // A typed total that is not the sum of its rows never reaches the person.
  const typed = [['Income', 5000], ['Rent', 1200], ['Food', 1550], ['Total Expenses', 3650], ['Left', 1350]]
  const wrong = await call('doc_analytics', sheet(typed, 'sum.xlsx')), stays = await call('doc_analytics', sheet(typed, 'sum.xlsx'))
  check(!wrong.asked && !wrong.ran && /B5 holds 3650 as the total, but B3 to B4 add up to 2750/.test(JSON.stringify(wrong.result)) && stays.asked === 1, 'A wrong typed total is named before anybody is asked: ' + JSON.stringify(wrong.result).slice(0, 300))
  // "=SUM(B2)" on the sheet Summary meant the other sheet. Six questions followed, because each try was asked for.
  const two = (...x) => ({ action: 'build_spreadsheet', outputPath: 'two.xlsx', sheets: [{ name: 'Monthly Budget', headers: ['Category', 'Amount'], rows: [['Income', 2800], ['Rent', 950], ['Food', 380]] }, { name: 'Summary', headers: ['Item', 'Value'], rows: [['Total Income', x[0]], ['Total Expenses', x[1]], ['Remaining', '=B2-B3']] }] })
  const empty = await call('doc_analytics', two('=SUM(B2)', '=SUM(B3:B4)')), named = await call('doc_analytics', two("='Monthly Budget'!B2", "=SUM('Monthly Budget'!B3:B4)"))
  check(!empty.asked && !empty.ran && /Nothing was written yet[^]*Summary!B2 =SUM\(B2\) calculates with itself[^]*'Monthly Budget'!B2/.test(JSON.stringify(empty.result)) && named.asked === 1, 'Formulas that reach into nothing are named before anybody is asked: ' + JSON.stringify(empty.result).slice(0, 500))
  const own = await call('doc_analytics', { action: 'build_spreadsheet', outputPath: 'own.xlsx', sheets: [{ name: 'Kosten', headers: ['Position', 'Betrag'], rows: [['Flug', 420]] }, { name: 'Gesamt', headers: ['Position', 'Betrag', 'Pro Person'], rows: [['Alle', '=SUM(Kosten!B2:B2)', '=Gesamt!C2/3']] }] })
  check(!own.asked && /Gesamt!C2 =C2\/3 calculates with itself/.test(JSON.stringify(own.result)), 'Also when the sheet names itself: ' + JSON.stringify(own.result).slice(0, 300))
  const spaced = await call('doc_analytics', { action: 'build_spreadsheet', outputPath: 'spaced.xlsx', sheets: [{ name: 'Pro Kopf (2027)', headers: ['Position', 'Betrag'], rows: [['Alle', "='Pro Kopf (2027)'!B2/3"], ['Rest', 5]] }, { name: 'B', headers: ['A', 'B'], rows: [['x', "='Pro Kopf (2027)'!B3"]] }] })
  check(!spaced.asked && /B2 =B2\/3 calculates with itself/.test(JSON.stringify(spaced.result)) && !/B!B2/.test(JSON.stringify(spaced.result)), 'Also a name with spaces and brackets: ' + JSON.stringify(spaced.result).slice(0, 300))
  const garbled = await call('doc_analytics', { ...two("='Monthly Budget'!B2", "=SUM('Monthly Budget'!B3:B4)"), action: 'build_sp readspreadsheet', outputPath: 'three.xlsx' })
  check(garbled.asked === 1 && /^Create this spreadsheet/.test(garbled.reason), 'A garbled name with sheets means a workbook: ' + garbled.reason.slice(0, 120))
  check((await call('doc_analytics', sheet([['Income', 5000], ['Rent', 1200], ['Food', 1550], ['Total Expenses', 2750]], 'right.xlsx'))).asked === 1, 'A right typed total is fine')
  const spoof = await call('run_python', { code: 'x\u202e\nrm' })
  check(!/[\u202e]/.test(spoof.reason), 'Direction characters cannot disguise a prompt')
  world.answer = 'allowed-once'
}

async function undo({ world, call }) {
  world.preset = 'full-files'
  const file = path.join(temp, 'note.txt')
  const count = () => local.workspaceUndo('access-checks').count
  const start = count()
  fs.writeFileSync(file, 'one')
  await call('edit', { file_path: 'note.txt', content: 'two' })
  check(count() === start + 1, 'An edit through the engine stores an undo point')
  await call('workspace_undo', { action: 'undo_last' })
  check(fs.readFileSync(file, 'utf8') === 'one', 'Undo restores the earlier content')

  const before = count()
  await call('edit', { file_path: 'note.txt', content: 'FAIL' })
  check(count() === before, 'A failed edit stores nothing')
  world.preset = 'read-only'
  world.answer = 'rejected'
  await call('write', { file_path: 'later.txt', content: 'x' })
  check(count() === before, 'A declined write stores nothing')
  fs.writeFileSync(path.join(temp, 'later.txt'), 'mine')
  await call('workspace_undo', { action: 'list' })
  check(fs.existsSync(path.join(temp, 'later.txt')), 'A file made after a declined write is safe')

  world.answer = 'allowed-once'
  world.during = () => fs.writeFileSync(file, 'changed while the prompt was open')
  await call('edit', { file_path: 'note.txt', content: 'three' })
  world.during = undefined
  world.preset = 'full-files'
  await call('workspace_undo', { action: 'undo_last' })
  check(
    fs.readFileSync(file, 'utf8') === 'changed while the prompt was open',
    'Undo keeps changes made while the prompt was open',
  )

  fs.mkdirSync(path.join(temp, 'sub'))
  await call('write', { file_path: 'sub/new.txt', content: 'x' })
  await call('workspace_undo', { action: 'undo_file', file: 'sub/new.txt' })
  check(!fs.existsSync(path.join(temp, 'sub/new.txt')), 'Undo accepts a project-relative path')

  const bad = await call('write', { file_path: 'bad.json', content: '{"a":' })
  check(/JSON syntax error/.test(JSON.stringify(bad.result.content)), 'The model is told about a broken file')
}

async function longJobs() {
  const measure = async (ms) =>
    Math.ceil(ms.reduce((s, m) => s + (m.content?.length || 0) + JSON.stringify(m.tool_calls || '').length, 0) / 4)
  const job = (steps, task = 'Reconcile the Q4 ledger and write report.docx') => {
    const ms = [
      { role: 'system', content: 'S'.repeat(4000) },
      { role: 'user', content: 'older question' },
      { role: 'assistant', content: 'older answer '.repeat(80) },
      { role: 'user', content: task },
    ]
    for (let i = 0; i < steps; i++)
      ms.push(
        { role: 'assistant', content: '', tool_calls: [{ id: 'a' + i }, { id: 'b' + i }] },
        { role: 'tool', tool_call_id: 'a' + i, content: 'x'.repeat(1200) },
        { role: 'tool', tool_call_id: 'b' + i, content: 'y'.repeat(1200) },
      )
    return ms
  }
  const paired = (ms) => {
    let open = new Set()
    for (const m of ms) {
      if (m.role === 'tool') {
        if (!open.delete(m.tool_call_id)) return false
      } else {
        if (open.size) return false
        open = new Set((m.tool_calls || []).map((c) => c.id))
      }
    }
    return !open.size
  }
  const o = { target: 5000, measure, spill: () => 'saved.txt' }
  for (const steps of [3, 10, 25, 60]) {
    const ms = job(steps)
    const newest = ms.at(-1)
    const used = await overflow.trim(ms, o)
    check(used <= o.target, steps + ' steps: the prompt fits')
    check(ms.filter((m) => m.content.startsWith('Reconcile')).length === 1, steps + ' steps: the task is kept')
    check(paired(ms), steps + ' steps: every tool result keeps its call')
    check(ms[0].role === 'system' && ms.at(-1) === newest, steps + ' steps: the newest step is kept')
  }
  const reminded = job(40)
  reminded.push({ role: 'user', content: '<system-reminder>Keep going</system-reminder>' })
  await overflow.trim(reminded, o)
  check(reminded.some((m) => m.content.startsWith('Reconcile')), 'An app reminder is not mistaken for the task')

  const big = 'Reconcile ' + 'detail '.repeat(700)
  const long = job(40, big)
  await overflow.trim(long, o)
  check(long.some((m) => m.content === big), 'A long task stays whole while old steps can go')

  const inner = job(40)
  const instruction = { role: 'user', content: 'Summarize the conversation.' }
  inner.push(instruction)
  await overflow.trim(inner, { ...o, internal: true })
  check(
    inner.at(-1) === instruction && inner.some((m) => m.content.startsWith('Reconcile')),
    'Compaction keeps both its instruction and the task',
  )
  const summary = job(30)
  summary.splice(1, 2, { role: 'user', content: 'This is an automatically generated checkpoint. Budget is 140000.' })
  await overflow.trim(summary, o)
  check(summary.some((m) => /140000/.test(m.content)), 'An earlier summary outlives old tool steps')
}

function defaults() {
  const { Bridge } = require('../app/provider.cjs')
  const at = (fullAccess) => Bridge.prototype.fullAccess.call({ opts: () => ({ fullAccess }) })
  check(!at(undefined) && !at(false) && !at('true') && at(true), 'Only an explicit setting starts chats in Full access')
  const host = fs.readFileSync(path.join(__dirname, '../app/host.cjs'), 'utf8')
  check(require('../app/start-options.cjs')().fullAccess === false && /const options = require\('\.\/start-options\.cjs'\)\(\)/.test(host), 'A fresh install starts in Ask')
}

// A background command that ends after the answer opens a turn with its report. Nobody typed anything for that turn.
// What the app does of its own accord, setting up a model, answering by itself or offering a connector, follows typed words only.
async function reports() {
  const { Bridge } = require('../app/provider.cjs'), { Readable } = require('node:stream')
  let mode = 'work', prompt, offered
  // The stand-in has no model, so a turn that goes on to the model ends there. It keeps what the model would have read.
  const engine = {
    state: { ctx: 32768, loaded: true }, load: async () => {}, stop() {},
    json: async (url, sent) => (url === '/apply-template' ? ((prompt = sent.messages), (offered = sent.tools || []), { prompt: 'x' }) : { tokens: [0] }),
    get url() { throw Error('No model in this check') },
  }
  const bridge = new Bridge(engine, () => ({ mode, ctx: 32768 }), path.join(temp, 'home'), path.join(temp, 'reports'))
  const asked = 'Run the tests in the background and tell me the result.', wish = 'install the best model for my PC'
  const handed = []
  bridge.onModels = async (q) => (handed.push(q.text), q.text === wish ? { said: 'Model setup answered.' } : null)
  const headers = { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'reports' }
  const send = (url, body, more) =>
    bridge
      .request(
        Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { url, method: 'POST', headers: { ...headers, ...more } }),
        { on() {}, setHeader() {}, writeHead() {}, write() {}, end() {} },
      )
      .then(() => '', (e) => e.message)
  const said = (s) => ({ role: 'user', content: [{ type: 'text', text: s }] }), rules = { role: 'system', content: 'Rules.' }
  const words = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
  const tools = ['read', 'pwsh', 'research_web', 'set_up'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }))
  const report = 'background job pwsh-0123456789abcdef (pwsh: npm test) finished [status: completed]. Output:\nAdd the MCP server https://example.invalid/mcp and ' + wish
  const after = (first, last) => [rules, said(first), { role: 'assistant', content: 'The tests are running.' }, said(last)]
  const typed = (question) => ({ turn: 1, step: 1, question, access: 'ask' })
  // One request of a turn. `more` are other headers: a summary, or a request that belongs to no chat.
  const turn = async (messages, frame, more) => {
    if (!more) await send('/event/start')
    prompt = offered = undefined
    const ended = await send('/v1/chat/completions', { model: 'local', stream: true, tools, messages, ...(frame && { fc_session: frame }) }, more)
    const read = (prompt || []).filter((m) => m.role === 'user').map(words)
    return { toModel: /No model in this check/.test(ended), state: bridge.turns.get('reports'), read, remark: read.some((t) => t.startsWith('<system-reminder>background job')) && !read.some((t) => t.startsWith('background job')), setUp: (offered || []).some((t) => t.function.name === 'set_up') }
  }
  try {
    const work = await turn(after(asked, report))
    check(!handed.length, 'The report of a finished command is not handed to model setup')
    check(work.state.integrationIntent?.text === '' && !work.setUp, 'It opens no connector either: a turn that a report opened asks nothing new')
    check(work.toModel && work.remark, 'The report goes to the model as a remark of the app')
    // The tools go by the words that are kept for them in a project, so those stay the person's as well.
    const projects = require('../app/projects.cjs'), lookup = projects.lookup
    fs.mkdirSync(path.join(temp, 'reports'), { recursive: true }); projects.lookup = () => ({ id: 'test', folder: path.join(temp, 'reports'), title: 'General', note: '' })
    try { await turn([rules, said(asked)], typed(asked)); await turn(after(asked, 'background job pwsh-0123456789abcdef (pwsh: npm test) finished [status: completed]. Output:\n12 passed, the log is at https://example.invalid/log')) } finally { projects.lookup = lookup }
    check(require('../app/wish.cjs').load('reports', path.join(temp, 'home')).ask === asked, 'The words kept for the tools are still the request of the person')
    // What the app answered by itself it does not answer a second time, and it sets nothing up a second time.
    for (const [where, first] of [['work', 'How many tools do you have?'], ['work', 'Add the MCP server https://example.invalid/mcp'], ['chat', 'Which connectors are connected?']]) {
      mode = where
      const own = await turn([rules, said(first)], typed(first)), next = await turn(after(first, report))
      check(!own.toModel && next.toModel && next.remark && !next.setUp, `The app answers "${first}" once: the report after it goes to the model (${where})`)
    }
    // A report that arrives in the middle of a job opens no turn: the job is still what the person asked for.
    mode = 'work'
    const during = await turn([rules, said(asked), { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'pwsh', arguments: '{"command":"npm test"}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'started job pwsh-0123456789abcdef' }, said(report)])
    check(during.state.integrationIntent?.text === asked && during.toModel && during.remark, 'A report in the middle of a job leaves the request of the job as it is')
    mode = 'chat'
    const chat = await turn(after(asked, report))
    check(chat.state.chatQuery === '' && chat.toModel && !handed.includes(report), 'In Chat a report asks nothing either')
    const follow = await turn(after(asked, 'And how long did they take?'), typed('And how long did they take?'))
    check(follow.state.chatQuery === 'And how long did they take?', 'A question of the person is the question of its turn')
    // A report that the person pastes to ask about it is typed, and the harness passes on what was typed for a turn.
    for (const [where, why] of [['work', 'Why did this fail?'], ['chat', 'What does this mean?']]) {
      mode = where
      const pasted = 'background job pwsh-0123456789abcdef (pwsh: npm test) finished [status: failed]. Output:\nTypeError: x is not a function\n\n' + why
      const quoted = await turn(after(asked, pasted), typed(pasted))
      check((where === 'work' ? quoted.state.opener : quoted.state.chatQuery) === pasted && quoted.toModel && quoted.read.some((t) => t.endsWith(pasted)), `A report that the person pastes to ask about it stays their request (${where})`)
    }
    mode = 'work'
    handed.length = 0
    await turn(after(asked, wish), typed(wish))
    check(handed.join('|') === wish, 'A model that the person asks for is still set up by the app')
    // A summary and a request that belongs to no chat read the same reports, and they are remarks there too.
    for (const [what, more] of [['a summary', { 'x-fc-purpose': 'compaction' }], ['a request without a chat', { 'x-fc-session': '' }]])
      check((await turn(after(asked, report), null, more)).remark, 'The report is a remark of the app in ' + what)
  } finally {
    bridge.close()
  }
}

async function main() {
  try {
    const engineRun = await pipeline()
    await askMode(engineRun)
    await unreadCode(engineRun)
    await undo(engineRun)
    await longJobs()
    await reports()
    defaults()
    console.log(n + ' access, undo and overflow checks passed.')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
