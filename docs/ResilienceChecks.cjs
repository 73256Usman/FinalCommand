'use strict'
// Reproducible fault injection on disposable data. No user projects, accounts or requests.
const assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs')
const r = require('../app/recovery.cjs'),
  h = require('../app/history.cjs'),
  cp = require('../app/checkpoint.cjs')
const b = require('../app/pro-bridge.cjs'),
  ev = require('../app/evidence.cjs'),
  projects = require('../app/projects.cjs')
const engine = require('../app/engine.cjs'),
  index = require('../app/project-index.cjs'),
  memory = require('../app/memory.cjs')
const { track, turn } = require('../app/tool-safety.cjs'),
  portable = require('../app/portable.cjs')
let n = 0
const start = Date.now()
function pass(condition, desc) {
  assert.ok(condition, desc)
  console.log('PASS  ' + desc)
  n++
}
async function throws(f, desc) {
  await assert.rejects(f)
  pass(true, desc)
}
async function main(root) {
  const file = (...args) => path.join(root, ...args),
    data = file('data'),
    home = file('data', 'harness'),
    db = file('data', 'harness', 'storages', 'workspace.json')
  fs.mkdirSync(path.dirname(db), { recursive: true })
  const workspaces = Object.fromEntries(
    Array.from({ length: 1000 }, (_, i) => [
      'p' + i,
      { path: file('workspace', 'projects', 'p' + i), title: 'Project ' + i, sessionIds: ['a' + i, 'b' + i] },
    ]),
  )
  projects.atomic(db, { tables: { workspaces } })
  let ok = true
  for (let i = 0; i < 5000; i++) {
    const j = (i * 37) % 1000
    ok &&= projects.lookup(home, (i % 2 ? 'a' : 'b') + j).id === 'p' + j
  }
  pass(ok, '5,000 lookups across 1,000 projects and 2,000 session IDs')
  const save = (sid, txt) => {
    memory.stage(sid, txt)
    return memory.before(home, sid, [{ role: 'user', content: txt }])
  }
  save('a1', 'remember for this project amber-562')
  save('a1', 'remember for this chat north-01')
  save('a1', 'remember across chats I prefer timestamps in UTC')
  pass(
    memory.state(home, 'b1').local === 'amber-562' && !memory.state(home, 'b1').pinned,
    'Project memory reaches a new chat without the pinned note',
  )
  const external = memory.state(home, 'a2')
  pass(
    !external.pinned && !external.local && external.shared === 'I prefer timestamps in UTC',
    'Cross-project scope holds',
  )
  pass(
    /not saved/i.test(save('a1', 'remember that my password is placeholder').hint),
    'No automatic credential persistence',
  )
  save('a1', 'remember my name is Alex')
  save('a1', 'remember my name is Sam')
  pass(
    !memory.state(home, 'b1').shared.includes('Alex') && memory.state(home, 'b1').shared.includes('Sam'),
    'Name correction supersedes an older name',
  )
  // What stands in the Memory window is all there is. A second copy could be neither seen nor removed there.
  const notes = require('../app/memory-db.cjs'), kept = file('memory.db')
  pass(!notes.listMemories({ projectId: 'p1' }).some((m) => /amber-562|north-01|timestamps in UTC|name is/.test(m.content)), 'A note is stored in one place only')
  save('a1', 'remember that story about the dragon? Continue it, but make the ending sad.')
  pass(!memory.state(home, 'a1').shared.includes('dragon'), 'A question that begins with remember is no note')
  const early = notes.openDb(kept)
  notes.saveMemory({ scope: 'global', projectId: 'p1', content: 'my name is Alex' }, kept)
  notes.saveMemory({ scope: 'project', projectId: 'C:\\work', content: 'The port is 8123' }, kept)
  notes.saveMemory({ scope: 'global', key: 'about:name', content: 'Sam', tags: 'about the user' }, kept)
  early.exec('PRAGMA user_version = 0')
  notes.openDb(':memory:')
  const left = () => notes.listMemories({ projectId: 'C:\\work' }, kept).map((m) => m.content).sort().join()
  pass(left() === 'Sam,The port is 8123', 'Second copies from an earlier version go once, what the model and the app saved stays')
  notes.saveMemory({ scope: 'chat', projectId: 'C:\\work', sessionId: 'a', key: 'party', content: 'Surprise party for Lena' }, kept)
  notes.saveMemory({ scope: 'chat', projectId: 'C:\\work', sessionId: 'b', key: 'party', content: 'Office party in June' }, kept)
  const found = (sessionId, q) => notes.searchMemories(q, { projectId: 'C:\\work', sessionId }, kept).map((m) => m.content).filter((x) => /party/i.test(x)).join()
  pass(['party', ''].every((q) => found('a', q) === 'Surprise party for Lena' && found('b', q) === 'Office party in June' && !found('c', q)), 'A note for one chat stays in that chat')
  const own = {}, was = [process.env.DSH_HOME, process.env.FINALCOMMAND_STATE], { defineTool } = await import('../runtime/harness/node_modules/@deepseek-ai/dsh-tools/lib/index.js')
  Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_STATE: file('tools') })
  require('../app/work-connectors.cjs').register({ tools: { register: (t) => (own[t.name] = t) } }, defineTool)
  const use = (name, id, args) => own[name].execute(args, { agent: { session: { id, header: { cwd: 'C:\\work' } } } })
  const gate = await use('memory_save', 'a3', { content: 'The gate hint is an oak' })
  memory.store(home, { ...memory.state(home, 'b3'), private: true })
  pass((await use('memory_search', 'b3', { query: 'gate' })).error && (await use('memory_save', 'b3', { content: 'The gate moves in May' })).error, 'The model cannot read or keep notes in a private chat')
  pass((await use('memory_search', 'a3', { query: 'gate' })).results.map((m) => m.content).join() === 'The gate hint is an oak', 'Other chats keep their notes')
  pass(!(await use('memory_search', 'b3', { action: 'delete', id: gate.id })).error, 'A note can always be deleted')
  for (const [i, k] of ['DSH_HOME', 'FINALCOMMAND_STATE'].entries()) if (was[i] === undefined) delete process.env[k]; else process.env[k] = was[i]
  notes.openDb(':memory:')
  const keep = fs.readFileSync(db, 'utf8'),
    rename = fs.renameSync
  try {
    fs.renameSync = () => {
      throw Object.assign(Error('test interruption'), { code: 'EBUSY' })
    }
    assert.throws(() => projects.atomic(db, {}))
  } finally {
    fs.renameSync = rename
  }
  pass(
    fs.readFileSync(db, 'utf8') === keep &&
      !fs.readdirSync(path.dirname(db)).some((n) => n.includes('pending-')),
    'Interrupted index replacement preserves original and removes staging file',
  )
  const old = 'Z:\\Portable\\workspace',
    now = file('workspace')
  pass(
    portable.rebase(old + '\\projects\\p1', [now, old]) === workspaces.p1.path &&
      portable.rebase('Z:\\outside\\x', [now, old]) === 'Z:\\outside\\x',
    'Only owned workspace paths move with drive letter',
  )
  for (let i = 0; i < 140; i++) {
    const loc = path.join(home, 'sessions', 'case-' + i)
    fs.mkdirSync(loc, { recursive: true })
    fs.writeFileSync(
      path.join(loc, 'session.v1.jsonl'),
      JSON.stringify({ text: 'Entry ' + i + ' 🔎' }) + '\n',
    )
  }
  // A damaged small file must not keep the app from opening or stop every message.
  {
    const own = file('other', 'data', 'harness'), store = (n) => path.join(own, 'storages', n), cwd = file('other', 'workspace', 'Projects', 'General')
    fs.mkdirSync(path.join(own, 'storages'), { recursive: true })
    projects.atomic(store('workspace.json'), { global: { defaultWorkspaceId: 'g' }, tables: { workspaces: { g: { path: cwd, title: 'General', sessionIds: ['s'] } } } })
    portable.prepare(own, cwd)
    const roots = fs.readFileSync(store('portable-roots.json'), 'utf8')
    for (const bad of ['', '\0'.repeat(40), roots.slice(0, 20)]) {
      fs.writeFileSync(store('portable-roots.json'), bad)
      portable.prepare(own, cwd)
      assert.equal(fs.readFileSync(store('portable-roots.json'), 'utf8'), roots)
    }
    pass(!projects.lost.length, 'Damaged folder list is worked out again without a word')
    for (const n of ['project-notes.json', 'project-settings.json']) fs.writeFileSync(store(n), '{"g":{"text":"half')
    const settings = require('../app/project-settings.cjs')
    const said = memory.before(own, 's', [{ role: 'user', content: 'hi' }]), ctx = await settings.context(own, { id: 'g' })
    pass(said.enabled && !ctx.head && projects.lost.length === 2 && projects.lost.every((t) => /\.damaged\.$/.test(t)) && fs.readFileSync(store('project-notes.json.damaged'), 'utf8') === '{"g":{"text":"half', 'Damaged notes and instructions are set aside, and the person hears it')
    projects.lost.length = 0
    fs.mkdirSync(store('project-notes.json'))
    assert.throws(() => memory.state(own, 's'))
    pass(fs.existsSync(store('project-notes.json')), 'A file that only cannot be read stays where it is')
    fs.writeFileSync(store('workspace.json'), '')
    assert.throws(() => portable.prepare(own, cwd), /workspace\.json.*still there.*START HERE\.txt/)
    pass(fs.existsSync(store('workspace.json')), 'A damaged list of chats stops the start and names the way out')
    const facts = require('../app/memory-db.cjs')
    for (const [i, spoil] of [(b) => Buffer.concat([Buffer.alloc(4096, 7), b.subarray(4096)]), (b) => b.fill(0, 4096, b.length - 4096), (b) => b.subarray(0, b.length >> 1)].entries()) {
      const db = file('facts' + i, 'memory.db')
      for (let k = 0; k < 60; k++) facts.saveMemory({ scope: 'global', key: 'k' + k, content: 'fact ' + k + ' tea '.repeat(200) }, db)
      facts.openDb(':memory:').exec('SELECT 1')
      const spoiled = spoil(fs.readFileSync(db))
      fs.writeFileSync(db, spoiled)
      assert.deepEqual(facts.listMemories({ scope: 'global' }, db), [])
      facts.saveMemory({ scope: 'global', content: 'new fact' }, db)
      assert.equal(facts.listMemories({ scope: 'global' }, db).length, 1)
      assert.ok(fs.readFileSync(db + '.damaged').equals(spoiled))
      assert.match(projects.lost.splice(0).join(), /memory\.db\.damaged/)
    }
    const locked = file('facts-locked', 'memory.db'), { DatabaseSync } = require('node:sqlite')
    // Often only the search index is damaged. The facts are read, saving works again, and so does the backup.
    const place = file('facts-index', 'data'), part = path.join(place, 'memory.db')
    fs.mkdirSync(path.join(place, 'harness', 'storages'), { recursive: true })
    projects.atomic(path.join(place, 'harness', 'storages', 'workspace.json'), { tables: { workspaces: {} } })
    for (const v of ['old', 'new']) facts.saveMemory({ scope: 'global', key: 'k', content: v + ' job' }, part)
    facts.saveMemory({ scope: 'global', key: 'tea', content: 'likes tea' }, part)
    facts.openDb(':memory:')
    const look = new DatabaseSync(part), at = look.prepare("SELECT rootpage n FROM sqlite_master WHERE name = 'memories_fts_data'").get().n, page = look.prepare('PRAGMA page_size').get().page_size
    look.close()
    fs.writeFileSync(part, fs.readFileSync(part).fill(0, (at - 1) * page, at * page))
    assert.deepEqual(facts.listMemories({ scope: 'global' }, part).map((x) => x.content).sort(), ['likes tea', 'new job'])
    facts.saveMemory({ scope: 'global', content: 'likes coffee' }, part)
    assert.equal(facts.searchMemories('job', {}, part)[0].no_longer_true[0].content, 'old job')
    pass((await r.snapshot(place)).count === 2 && (await r.verifyLast(place)).count === 2 && !projects.lost.length, 'A damaged search index costs no fact and stops no backup')
    facts.saveMemory({ scope: 'global', content: 'kept' }, locked)
    facts.openDb(':memory:')
    const holder = new DatabaseSync(locked)
    holder.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; DELETE FROM memory_heard')
    assert.throws(() => facts.openDb(locked), /locked/)
    holder.exec('ROLLBACK')
    holder.close()
    pass(!fs.existsSync(locked + '.damaged') && facts.listMemories({ scope: 'global' }, locked).length === 1, 'Damaged memory starts new and is kept aside, a locked one is left alone')
    facts.openDb(':memory:')
  }
  const actual = await r.snapshot(data)
  pass(
    actual.count === 142 && (await r.verifyLast(data)).count === 142,
    'Reopen and compare checksums for 142 backup files',
  )
  const backup = file('backups', actual.name),
    manifest = path.join(backup, 'manifest.json')
  const contents = fs.readFileSync(manifest, 'utf8'),
    m = JSON.parse(contents)
  const first = path.join(backup, m.files[0].path),
    bytes = fs.readFileSync(first)
  const altered = Buffer.from(bytes)
  altered[0] ^= 1
  fs.writeFileSync(first, altered)
  await throws(() => r.verifyLast(data), 'One-byte change detected even at the original file size')
  fs.unlinkSync(first)
  await throws(() => r.verifyLast(data), 'Missing file detected')
  fs.writeFileSync(first, bytes)
  m.files[0].path = '..\\outside.txt'
  fs.writeFileSync(manifest, JSON.stringify(m))
  await throws(() => r.verifyLast(data), 'Invalid manifest path rejected')
  fs.writeFileSync(manifest, '{')
  await throws(() => r.verifyLast(data), 'Truncated backup manifest rejected')
  fs.writeFileSync(manifest, contents)
  pass((await r.verifyLast(data)).count === 142, 'Backup remains independently verifiable')
  assert.throws(() => r.checkSpace(data, Number.MAX_SAFE_INTEGER))
  pass(true, 'Reject a backup that cannot fit')
  const files = engine.models
  let accepted = 0,
    rejected = 0
  for (const battery of [true, false])
    for (const freeRam of [1200, 3000, 5200, 8100, 14500, 23200])
      for (const type of ['cpu', 'cuda', 'vulkan', 'shared'])
        for (const free of [0, 1200, 3200, 6400, 8250, 10000, 16000])
          for (const quant of ['auto', 'Q6_K', 'Q4_K_M']) {
            const hardware = {
              totalRam: 32768,
              logical: 12,
              battery,
              freeRam,
              gpu:
                type === 'cpu'
                  ? null
                  : {
                      type: type === 'shared' ? 'vulkan' : type,
                      free,
                      shared: type === 'shared',
                      id: 'Test',
                    },
            }
            const ctx = engine.contextFor(hardware)
            let plan
            try {
              plan = engine.plan(hardware, { ctx, backend: 'auto', quant }, files)
            } catch (e) {
              assert.match(e.message, /Low free memory/)
              rejected++
              continue
            }
            assert.ok(
              freeRam >= 1200 &&
                plan.ctx >= 4096 &&
                plan.ctx <= 262144 &&
                plan.ctx % 256 === 0 &&
                plan.model &&
                plan.threads > 0 &&
                plan.threads <= 12,
            )
            if (quant === 'auto' && plan.quant === 'Q6_K')
              assert.ok(!battery && type !== 'shared' && free >= 8900)
            if (free < 1800) assert.equal(plan.backend, 'cpu')
            if (quant !== 'auto') assert.equal(plan.quant, quant)
            accepted++
          }
  pass(
    accepted + rejected === 1008 && accepted && rejected,
    '1,008 simulated hardware and model plans · ' +
      accepted +
      ' accepted · ' +
      rejected +
      ' low-memory refusals',
  )
  const mk = (id, name = 'read') => ({
    role: 'assistant',
    tool_calls: [{ id: String(id), function: { name, arguments: JSON.stringify({ file: 'f' + id }) } }],
  })
  const z = []
  for (let i = 1; i <= 5000; i++) {
    z.push({ role: 'user', content: 'task ' + i }, mk(i))
    if (i % 5) z.push({ role: 'tool', tool_call_id: String(i), content: 'done' })
  }
  z.push({ role: 'user', content: 'current' }, mk(5001))
  pass(
    h.repair(z) === 1000 && h.repair(z) === 0 && z.at(-1).role === 'assistant',
    '5,000 historical calls · 1,000 unknown outcomes · no replay or double repair',
  )
  const q = turn()
  for (let i = 1; i < 500; i++) assert.equal(!!track(q, [mk(i)]), false)
  // The same 3 reads again and again, each time in a new and shorter transcript.
  const again = (i) => ({ role: 'assistant', tool_calls: [{ id: 'again' + i, function: { name: 'read', arguments: JSON.stringify({ file: 'f' + (1 + (i % 3)) }) } }] })
  const rounds = (q, content) => { let n = 0; while (n < 100 && !track(q, [{ role: 'user', content }, again(n)])) n++; return n }
  const small = turn(); for (let i = 1; i < 9; i++) track(small, [{ role: 'user', content: 'Open the page' }, mk(i)])
  pass(rounds(q, 'A long job. '.repeat(200)) === 23 && q.stalled && rounds(small, 'Open the page') === 5 && small.stalled, 'Going in circles stops, a short request sooner, also when the transcript is shortened')
  const suite = turn()
  const run = (i, name, args) => ({ role: 'assistant', tool_calls: [{ id: name + i, function: { name, arguments: JSON.stringify(args) } }] })
  let stopped = false
  for (let i = 0; i < 12; i++) stopped ||= !!track(suite, [run(i, 'edit', { file_path: 'a.py', old_string: 'v' + i, new_string: 'w' + i })]) || !!track(suite, [run(i, 'pwsh', { command: 'pytest' })])
  pass(!stopped, 'Running the tests after every change is not a loop')
  for (let i = 20; i < 24; i++) stopped ||= !!track(suite, [run(i, 'pwsh', { command: 'pytest' })])
  pass(stopped, 'Running the same command again without a change is a loop')
  const saved = {
    label: 'Test evidence',
    evidence: 'Z'.repeat(3700),
    source: { file: 'x.pdf', sha256: 'a'.repeat(64) },
  }
  const doc = []
  for (let i = 0; i < 550; i++)
    doc.push(
      { role: 'user', content: 'OCR x.pdf' },
      mk(i, 'ocr_page'),
      { role: 'tool', tool_call_id: String(i), content: JSON.stringify(saved) },
      { role: 'assistant', content: saved.label + '\n\n    ' + saved.evidence },
    )
  doc.push({ role: 'user', content: 'What was the code on the last scan?' })
  const copy = structuredClone(doc)
  const delta = ev.reduce(copy)
  pass(
    delta > 1800000 &&
      JSON.parse(copy[2].content).historical &&
      doc[2].content !== copy[2].content &&
      doc.at(-3).content === copy.at(-3).content,
    '550 duplicate receipts · ' +
      delta +
      ' characters removed from outgoing history only · latest result intact',
  )
  pass(ev.reduce(copy) === 0, 'History reduction is idempotent')
  const unverified = structuredClone(doc.slice(0, 9))
  unverified[3].content = 'Summary only'
  pass(ev.reduce(unverified) === 0, 'Keep full evidence when the answer is only a summary')
  let prior = '',
    fine = true
  for (let i = 0; i < 80; i++) {
    const messages = [
      {
        role: 'user',
        content: i
          ? 'This is an automatically generated checkpoint\n<compacted-summary>' +
            prior +
            '</compacted-summary>'
          : 'Remember the case tag is CEDAR-620',
      },
      {
        role: 'user',
        content:
          Array.from(
            { length: 350 },
            (_, j) => 'Batch ' + i + ' | event ' + j + ' | host AAA | time 12:00 | routine',
          ).join('\n') +
          '\nRare observation 🔍 ' +
          i,
      },
      { role: 'user', content: 'Current task ' + i },
    ]
    const plan = cp.plan(messages)
    prior = plan.summary('')[0].text
    fine &&=
      prior.length < 7000 &&
      prior.includes('CEDAR-620') &&
      prior.includes('Current task ' + i) &&
      prior.isWellFormed() &&
      plan.prompt.length < 18000
  }
  pass(fine, '80 synthetic checkpoint cycles · 28,000 log rows · bounded summary and Unicode preserved')
  const dir = file('case-files'),
    sql = file('search.sqlite')
  fs.mkdirSync(dir)
  for (let i = 0; i < 650; i++)
    fs.writeFileSync(
      path.join(dir, 'report-' + i + '.txt'),
      'Case ' + i + ' status ' + (i === 613 ? 'uniqueamber' : 'routine') + '\n',
    )
  fs.writeFileSync(path.join(dir, 'credentials.txt'), 'neverindexed')
  fs.writeFileSync(path.join(dir, 'team-passwords.txt'), 'neverindexed')
  fs.writeFileSync(path.join(dir, 'report.txt'), 'password=neverindexed')
  const search = (query) => index.search({ dir, file: sql, query })
  const match = await search('uniqueamber')
  pass(
    match.items.length === 1 && match.items[0].cite.includes('report-613.txt'),
    'Find one record across 650 reports',
  )
  pass(!(await search('neverindexed')).items.length, 'Exclude sensitive names and labelled credential lines')
  const source = path.join(dir, 'report-613.txt'),
    stamp = fs.statSync(source)
  fs.writeFileSync(source, 'Case 613 status uniqueblack\n')
  fs.utimesSync(source, stamp.atime, stamp.mtime)
  pass(
    !(await search('uniqueamber')).items.length && (await search('uniqueblack')).items.length === 1,
    'Edited content replaces old search hit with restored mtime',
  )
  fs.unlinkSync(source)
  pass(!(await search('uniqueblack')).items.length, 'Deleted source removed from search')
  const ctl = new AbortController()
  const job = b.local(root, process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { signal: ctl.signal })
  setTimeout(() => ctl.abort(), 200)
  await throws(() => job, 'Abort running helper')
  await throws(
    () => b.local(root, process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { timeout: 250 }),
    'Bound a stalled process',
  )
  await throws(
    () => b.local(root, process.execPath, ['-e', 'console.log("bad response")']),
    'Malformed worker result rejected',
  )
  // Retry is offered when the chat page is gone. An answer that nobody sees any more does not hold it up.
  const retry = /\n {8}retry: (\(\) => \{[\s\S]*?\n {8}\}),/.exec(fs.readFileSync(path.join(__dirname, '../app/host.cjs'), 'utf8'))[1]
  const press = (active, online) => { let started = 0; new Function('bridge', 'online', 'start', 'return ' + retry)({ active }, online, () => started++)(); return started }
  pass(press(1, false) === 1 && press(0, false) === 1 && press(0, true) === 1 && press(1, true) === 0, 'Retry works while an answer still runs for a page that is gone')
  console.log(n + ' resilience checks passed. ' + (Date.now() - start) + ' ms')
}
b.scratch(main).catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(1, 4).join('\n'))
  process.exitCode = 1
})
