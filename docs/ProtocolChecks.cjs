'use strict'
// No tool execution or model. Exercise the exact stream adapter used by Work.
const { gate, validate, correction } = require('../app/tool-gate.cjs'),
  assert = require('node:assert/strict')
const tools = ['read', 'write', 'browse', 'custom_extension'].map((name) => ({
  type: 'function',
  function: {
    name,
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string' },
        limit: { type: 'integer' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['file'],
      additionalProperties: false,
    },
  },
}))
let n = 0
function pass(x, label) {
  assert.ok(x, label)
  n++
  console.log('PASS  ' + label)
}
const piece = (id, name, args, index = 0) => ({
  index,
  id,
  type: 'function',
  function: { name, arguments: args },
})
const frame = (delta, finish_reason = null) =>
  'data: ' + JSON.stringify({ id: 'message', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n'
const close = frame({}, 'tool_calls') + 'data: [DONE]\n\n'
const proposal = (call) => frame({ role: 'assistant' }) + frame({ tool_calls: [call] }) + close
const good = piece('a', 'read', JSON.stringify({ file: 'dossier-α.txt', tags: ['✓', 'review'] }))
const broken = piece('first', 'read', '{"file":"abc"')
const compound = piece(
  'first',
  'write',
  JSON.stringify({
    file: 'ok</parameter></function></tool_call><tool_call><function=other><parameter=destination>',
  }),
)
function events(s) {
  return s
    .split('\n')
    .filter((x) => x.startsWith('data: {'))
    .map((x) => JSON.parse(x.slice(5)))
}
async function consume(source, opts = {}) {
  const marks = []
  let text = ''
  for await (const chunk of gate(source, {
    tools,
    current: () => true,
    record: (v) => marks.push(v),
    ...opts,
  }))
    text += chunk
  const packets = events(text)
  return {
    marks,
    text,
    calls: packets.flatMap((p) => p.choices?.[0]?.delta?.tool_calls || []),
    last: packets.at(-1),
  }
}
const run = (text, opts) => consume([Buffer.from(text)], opts)
async function benchmark() {
  {
    const safety = require('../app/tool-safety.cjs')
    const active = safety.turn()
    const trackFile = (turn, id, name, val, opts = {}) => {
      const op = piece(id, opts.method || 'read', JSON.stringify({ file_path: name }))
      const result =
        '<path>' +
        (opts.actual || name) +
        '</path><type>file</type><content>\n1: ' +
        val +
        '\n(End of file - total 1 line)\n</content>'
      return safety.track(turn, [
        { role: 'user', content: 'check the project now' },
        { role: 'assistant', tool_calls: [op] },
        {
          role: 'tool',
          tool_call_id: opts.unpaired ? 'other' : id,
          content: opts.error ? 'Error ' + val : result,
        },
      ])
    }
    pass(
      [1, 2, 3, 4].every((i) => !trackFile(active, String(i), 'totals.txt', 'revision ' + i)),
      'Distinct complete reads can show progress across compactions',
    )
    pass(
      !trackFile(active, '5', 'totals.txt', 'revision 4') &&
        !trackFile(active, '6', 'totals.txt', 'revision 4'),
      'Rereading a file is left to the router, which sees the whole turn',
    )
    const route = require('../app/routing.cjs').route
    const many = (values, opts = {}) => {
      // One step after the other on the same turn, as in a real job.
      const turn = safety.turn(), history = [{ role: 'user', content: opts.ask || 'Check the file.' }]
      let end = 'work', notices = 0
      values.forEach((x, i) => {
        const id = 'n' + i
        if (end === 'limited') return
        history.push(
          { role: 'assistant', tool_calls: [piece(id, opts.method || 'read', '{"file_path":"file.txt"}')] },
          {
            role: 'tool',
            tool_call_id: opts.unpaired ? 'other' + i : id,
            content:
              (opts.error ? 'Error ' : '') + '<path>' + (opts.actual || 'file.txt') + '</path><type>file</type><content>\n1: ' +
              x +
              '\n(End of file - total 1 line)\n</content>',
          },
        )
        const sample = { messages: structuredClone(history), tools: structuredClone(tools) }
        end = route(sample, 'work', '', turn)
        if (end === 'work' && /round in circles/.test(JSON.stringify(sample.messages))) notices++
      })
      return end === 'work' && notices ? 'notice' : end
    }
    const same = (n) => Array(n).fill(1)
    pass(
      many([1, 2, 3, 4]) === 'work' && many([1, 2, 1, 2, 1, 2, 1]) === 'notice',
      'Router distinguishes changing data from alternating reread loops',
    )
    for (const [label, options] of [
      ['unpaired', { unpaired: true }],
      ['mismatched path', { actual: 'elsewhere.txt' }],
      ['error', { error: true }],
      ['mutating', { method: 'edit' }],
    ]) {
      pass(
        many([1, 2, 3], options) === 'work' && many([1, 2, 3, 4], options) === 'notice',
        'Varying ' + label + ' results cannot reset the repeat guard',
      )
    }
    pass(many(same(40)) === 'limited' && many(same(40), { ask: 'Do all of this. ' + 'One more part of a long request. '.repeat(60) }) === 'limited', 'A step repeated for ever ends the job')
    pass(
      many([...same(4), ...Array.from({ length: 30 }, (_, i) => 10 + i), ...Array(4).fill(99), ...Array.from({ length: 30 }, (_, i) => 200 + i)]) === 'notice',
      'A job that goes on differently after the notice is not stopped',
    )
    pass(
      many(Array.from({ length: 400 }, (_, i) => i)) === 'work',
      'A long job with new results goes on for hundreds of calls',
    )
    const oldWrite = piece('write1', 'write', '{"file":"notes","limit":7}')
    const changedId = piece('write2', 'write', '{"limit":7, "file":"notes"}')
    const state = safety.turn()
    safety.track(state, [
      { role: 'user', content: 'write notes' },
      { role: 'assistant', tool_calls: [oldWrite] },
      { role: 'tool', tool_call_id: 'write1', content: 'ok' },
    ])
    const replay = (c) => safety.replay(state, c)
    const dup = await run(proposal(changedId), { replay })
    pass(
      dup.calls.length === 0 && dup.text.includes('duplicate file change'),
      'Block an identical write with a new ID before dispatch',
    )
    pass(
      (await run(proposal(piece('write3', 'write', '{"file":"new"}')), { replay })).calls.length === 1,
      'A different valid write can still run',
    )
    pass(
      (await run(proposal(good), { replay })).calls.length === 1 && !safety.replay(safety.turn(), changedId),
      'A read and a future user turn remain independent',
    )
    const refused = safety.turn(), pdf = piece('w1', 'write', '{"file":"a.pdf"}')
    safety.track(refused, [{ role: 'user', content: 'x' }, { role: 'assistant', tool_calls: [pdf] }, { role: 'tool', tool_call_id: 'w1', content: 'Error: write only saves plain text, and a .pdf file made that way cannot be opened. Nothing was created. Make it with run_python.' }])
    pass(!safety.replay(refused, { ...pdf, id: 'w2' }), 'A refused write is not taken for a change that was made')
    // What counts as a look at what was asked for: a result that shows something of it.
    const looks = (name, content) => { const state = safety.turn(); safety.track(state, [{ role: 'user', content: 'x' }, { role: 'assistant', tool_calls: [piece('l1', name, '{}')] }, ...(content ? [{ role: 'tool', tool_call_id: 'l1', content }] : [])]); return !!state.looked }
    pass(looks('read', '1: Fee: 10') && looks('research_web', 'Found 3 pages') && !looks('read') && !looks('read', 'Error: cannot read "a.txt": not found') && looks('read', '1: {"exitCode": 1}') && looks('run_python', '{"exitCode":1,"stdout":"a,b","stderr":"KeyError"}') && !looks('run_python', '{"exitCode":1,"stdout":"","stderr":"KeyError"}') && !looks('glob', 'a.txt') && !looks('more_tools', 'web is open now'), 'Only a result that shows something counts as a look')
    const asked = []
    const other = await run(proposal(changedId), { replay, retry: async (name, why, detail, go) => (asked.push([name, go]), { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [go ? good : changedId] } }] }) })
    pass(other.calls.length === 1 && other.calls[0].function.name === 'read' && asked.join('|') === ',1', 'After a repeated change any tool may follow, and it is asked for once, at a higher temperature')
    const retryDup = await run(proposal(piece('badjson', 'write', '{"file"')), {
      replay,
      retry: async () => ({
        choices: [{ message: { tool_calls: [changedId] }, finish_reason: 'tool_calls' }],
      }),
    })
    pass(!retryDup.calls.length, 'Correction cannot replay a prior change')
    const key = (obj) => safety.identity(piece('id', 'read', JSON.stringify(obj)))
    pass(
      key({ options: { a: 4, b: 6 } }) === key({ options: { b: 6, a: 4 } }) && key([1, 2]) !== key([2, 1]),
      'Canonical argument keys retain meaningful array order',
    )
  }
  let attempts = 0
  const retry = async () => {
    attempts++
    return { choices: [{ message: { tool_calls: [good] }, finish_reason: 'tool_calls' }] }
  }
  for (const [label, value] of [
    ['incomplete syntax', broken],
    ['compound markup', compound],
    ['array', piece('id', 'write', '[]')],
    ['missing required field', piece('id', 'read', '{}')],
    ['extra field', piece('id', 'read', '{"file":"a","fake":true}')],
    ['wrong value type', piece('id', 'read', '{"file":"a","limit":"five"}')],
    ['wrong nested type', piece('id', 'read', '{"file":"a","tags":[4]}')],
    ['unknown plugin', piece('id', 'uninstalled', '{}')],
    ['missing call id', piece('', 'read', '{"file":"a"}')],
  ]) {
    const out = await run(proposal(value))
    pass(!out.calls.length && out.marks.includes('blocked'), label + ' stopped before dispatch')
  }
  const parts = Buffer.from(
    frame({ role: 'assistant' }) +
      frame({ tool_calls: [piece(good.id, good.function.name, good.function.arguments.slice(0, 8))] }) +
      frame({ tool_calls: [{ index: 0, function: { arguments: good.function.arguments.slice(8) } }] }) +
      close,
  )
  for (let pos = 0; pos <= parts.length; pos++) {
    const r = await consume([parts.subarray(0, pos), parts.subarray(pos)])
    assert.deepEqual(r.calls, [good])
  }
  pass(
    true,
    'Reassemble every byte split in a Unicode tool stream · ' + (parts.length + 1) + ' split positions',
  )
  const words =
    frame({ role: 'assistant' }) +
    frame({ content: 'A short text. 😁' }) +
    frame({}, 'stop') +
    'data: [DONE]\n\n'
  pass(
    (await consume(Array.from(Buffer.from(words), (v) => Buffer.from([v])))).text === words,
    'Pass through normal text one byte at a time',
  )
  {
    // A reply without words gets one more try. One with words, or with a call, does not.
    let asked = 0
    const again = async () => (asked++, { choices: [{ finish_reason: 'stop', message: { content: 'Nothing was found.' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
    const none = await run(frame({ role: 'assistant' }) + frame({ content: '\n' }) + frame({}, 'stop') + 'data: [DONE]\n\n', { again })
    pass(asked === 1 && none.text.includes('Nothing was found.') && none.marks.join() === 'blocked,recovered' && none.text.trim().endsWith('[DONE]'), 'An empty reply is asked for once more')
    const broken = await run(frame({}, 'stop') + 'data: [DONE]\n\n', { again: async () => { throw Error('gone') } })
    pass(/invalid response/.test(broken.text), 'The person never sees an empty reply')
    await run(words, { again })
    await run(proposal(good), { again })
    pass(asked === 1, 'A reply with words or a call is left alone')
  }
  {
    // The model has answered, wants the same look once more and is turned down. Its second reply comes behind words that stand on the screen already.
    const told = 'Your notes list three items: the dentist at 3 p.m., a filter, and Priya by Friday.', warn = '\n\n> **Not confirmed:** the last command stopped with an error.', stopped = 'I stopped here, because the same step came again and again without anything new.'
    const both = async (first, second, opts) => events((await run(frame({ role: 'assistant' }) + (first ? frame({ content: first }) : '') + frame({ tool_calls: [good] }) + close, { stalled: () => true, retry: async () => second && { choices: [{ finish_reason: 'stop', message: { content: second } }] }, ...opts })).text).map((x) => x.choices?.[0]?.delta?.content || '').join('')
    for (const [why, first, second, want, opts] of [
      ['the same answer', told, told, told], ['the same in other type', told, `**${told}**\n`, told], ['the same and more', told, told + '\n\nShall I add one?', told + '\n\nShall I add one?'], ['one more sentence behind it', told, told + ' All of them are open.', told + '\n\nAll of them are open.'],
      ['only the end of it', 'The first line is short. The second one is long.', 'The second one is long. There is no third.', 'The first line is short. The second one is long.\n\nThere is no third.'], ['other words', told, 'Three things stand in your notes.', told + '\n\nThree things stand in your notes.'],
      ['a sentence that stands there twice', 'Milk is on it. Bread is on it. Milk is on it.', 'Milk is on it. Bread is on it. Eggs are not.', 'Milk is on it. Bread is on it. Milk is on it.\n\nEggs are not.'],
      ['a number with a point', 'It is 3.5 percent.', 'It is 3.7 percent.', 'It is 3.5 percent.\n\nIt is 3.7 percent.'], ['a word of it', 'Yes, all of them.', 'All of them.', 'Yes, all of them.\n\nAll of them.'],
      ['only announced', 'Let me read them once more.', told, 'Let me read them once more. ' + told], ['announced with a list behind it', "I'll read them again:", '- Dentist\n- Priya', "I'll read them again:\n\n- Dentist\n- Priya"], ['an announcement and an answer', 'Let me look. ' + told, 'All of them are open.', 'Let me look. ' + told + '\n\nAll of them are open.'],
      ['nothing before it', '', told, told], ['what the app adds', told, told, told + warn, { truthVerify: () => warn }], ['no second answer', told, '', told + '\n\n' + stopped, { rescue: async () => ({ text: stopped }) }],
    ]) { const got = await both(first, second, opts); pass(got === want, 'A second reply behind the first: ' + why + (got === want ? '' : ' | ' + JSON.stringify(got))) }
  }
  let finished = false
  async function* held() {
    yield frame({ tool_calls: [good] })
    finished = true
    yield close
  }
  for await (const data of gate(held(), { tools, current: () => true }))
    if (data.includes('tool_calls')) assert.ok(finished)
  pass(true, 'No partial proposal reached the dispatcher')
  const fixed = await run(proposal(broken), { retry })
  pass(
    attempts === 1 &&
      fixed.marks.join() === 'blocked,corrected' &&
      fixed.calls.length === 1 &&
      fixed.calls[0].id === 'a',
    'One validated replacement after malformed JSON',
  )
  {
    const moved = []
    const placed = await run(proposal(broken), { retry, locate: (c) => { moved.push(c.id); c.function.arguments = c.function.arguments.replace('dossier', 'D:/dossier') } })
    pass(moved.join() === 'a' && /D:\/dossier/.test(placed.calls[0].function.arguments), 'A corrected call is put in its right place like every other one')
    // The reply limit cut a long file. The model is told so, and so is the person.
    let told = ''
    const long = piece('w', 'write', '{"file":"index.html","tags":["<html>'), cut = frame({ tool_calls: [long] }, 'length') + 'data: [DONE]\n\n'
    const end = await run(cut, { retry: async (_n, _r, detail) => { told = detail } })
    pass(/too long for one reply/.test(told) && /first part/.test(told) && !/backslash/.test(told), 'A cut file is asked for in parts')
    pass(!end.calls.length && /too long for one reply/.test(end.text) && /nothing was saved/.test(end.text), 'The person reads why it stopped')
    // The size of a call is its own text, not the packets around it.
    const word = frame({ tool_calls: [{ index: 0, function: { arguments: ' word' } }] }).replace('"message"', JSON.stringify('m'.repeat(200)))
    const parts = (s) => Array.from({ length: Math.ceil(s.length / 1e6) }, (_, i) => Buffer.from(s.slice(i * 1e6, i * 1e6 + 1e6)))
    const big = await consume(parts(frame({ tool_calls: [piece('big', 'write', '{"file":"')] }) + word.repeat(16000) + frame({ tool_calls: [{ index: 0, function: { arguments: '"}' } }] }) + close))
    pass(big.calls.length === 1 && big.calls[0].function.arguments.length > 80000, 'A long file in small packets is accepted')
    const huge = await consume(parts(frame({ tool_calls: [piece('huge', 'write', '{"file":"')] }) + frame({ tool_calls: [{ index: 0, function: { arguments: 'x'.repeat(300000) } }] }).repeat(14) + close))
    pass(!huge.calls.length && huge.marks[0] === 'blocked', 'An endless one is not')
    const change = (args) => { const c = { id: 'c', type: 'function', function: { name: 'any', arguments: JSON.stringify(args) } }, S = { type: 'string' }
      return validate(c, [{ function: { name: 'any', parameters: { type: 'object', required: ['file'], additionalProperties: false, properties: { file: S, old: S, offset: { type: 'integer' }, none: { type: ['string', 'null'] }, args: { type: 'array', items: S } } } } }]) || JSON.parse(c.function.arguments) }
    assert.deepEqual(change({ file: 'a', offset: null, old: null, none: null }), { file: 'a', none: null })
    assert.deepEqual(change({ file: 2024, old: 41 }), { file: '2024', old: '41' })
    assert.equal(change({ file: null }), 'invalid parameters')
    assert.equal(change({ file: 'a', old: 1.5 }), 'invalid parameters', 'It may have been 1.50')
    const began = Date.now()
    assert.equal(change({ file: 'a', args: '-a.b '.repeat(40) + '!' }), 'invalid parameters')
    assert(Date.now() - began < 1000, 'A long argument text does not stop the app')
    for (const [text, list] of [['--version', ['--version']], ['-q --limit 5 in.csv out.csv', ['-q', '--limit', '5', 'in.csv', 'out.csv']], ['-v tests', ['-v', 'tests']], ['3 4', ['3', '4']], ['report.csv', ['report.csv']], ['Prüfung.csv über.csv', ['Prüfung.csv', 'über.csv']], ['C:/data/in.csv', ['C:/data/in.csv']]]) assert.deepEqual(change({ file: 'a', args: text }).args, list, text)
    for (const text of ['C:/My Files/in put.csv', 'report 2026.csv', '--name "Ann Lee"', '--name Ann Lee', '--out my file.csv']) assert.equal(change({ file: 'a', args: text }), 'invalid parameters', text)
    pass(true, 'Harmless slips are accepted, and an argument with spaces is never torn apart')
  }
  const invalid = await run(proposal(compound), { retry })
  pass(!invalid.calls.length, 'Correction cannot change tool identity')
  const twice = await run(proposal(broken), {
    retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [broken] } }] }),
  })
  pass(!twice.calls.length && twice.marks.includes('stopped'), 'A second malformed proposal is terminal')
  const failCases = [
    [
      'conflicting IDs',
      frame({ tool_calls: [good] }) + frame({ tool_calls: [{ ...good, id: 'other' }] }) + close,
    ],
    ['malformed transport', 'data: {"broken"\n\n' + proposal(good)],
    ['unexpected tool', proposal(piece('x', 'new_tool', '{}'))],
  ]
  attempts = 0
  for (const [label, text] of failCases) pass(!(await run(text)).calls.length, 'Reject ' + label)
  const once = []
  for (const [, text] of failCases) once.push((await run(text, { retry })).calls.map((c) => c.function.name).join())
  pass(attempts === 2 && once.join('|') === 'read||read', 'A conflict or an unknown tool is asked for once more, a broken transport is not')
  for (const [label, text] of [
    ['truncated stream', frame({ tool_calls: [good] })],
    ['missing final reason', frame({ tool_calls: [good] }) + 'data: [DONE]\n\n'],
    ['length stop', frame({ tool_calls: [good] }, 'length') + 'data: [DONE]\n\n'],
  ]) {
    pass(!(await run(text)).calls.length, 'Nothing runs from a ' + label)
    const before = attempts
    const again = await run(text, { retry })
    pass(attempts === before + 1 && again.calls.length === 1, 'One complete replacement after a ' + label)
  }
  {
    // Several calls in one reply. The engine runs them in order.
    const [a, b, c, d] = [
      piece('b1', 'read', '{"file_path":"a.txt"}'),
      piece('b2', 'write', '{"file_path":"b.txt","content":"1"}'),
      piece('b3', 'write', '{"file_path":"c.txt","content":"2"}'),
      piece('b4', 'pwsh', '{"command":"test"}'),
    ]
    const any = { type: 'object', properties: {} }
    const git = (id, action) => piece(id, 'git_ops', JSON.stringify({ action }))
    const kit = ['read', 'write', 'pwsh', 'git_ops'].map((name) => ({ type: 'function', function: { name, parameters: any } }))
    const batch = async (calls, options = {}) => {
      let missed = []
      const r = await run(frame({ tool_calls: calls.map((x, index) => ({ ...x, index })) }) + close, {
        tools: kit,
        onSkipped: (names) => (missed = names),
        ...options,
      })
      return r.calls.map((x) => x.id).join() + '|' + missed.join()
    }
    pass((await batch([a, b, c])) === 'b1,b2,b3|', 'A read and two writes in one reply all run')
    pass((await batch([b, c, d])) === 'b2,b3,b4|', 'A command may follow the file changes')
    pass((await batch([d, b, c])) === 'b4|write,write', 'Calls after a command wait, and the model is told')
    pass(
      (await batch([git('g1', 'status'), git('g2', 'commit'), git('g3', 'push')])) === 'g1,g2|git_ops',
      'A push waits for the result of the commit before it',
    )
    pass((await batch([b, { ...b, id: 'b9' }])) === 'b2|write', 'The same file change never runs twice')
    pass((await batch([a, { ...b, id: 'b1' }])) === 'b1|write', 'A reused call ID never runs')
    pass(
      (await batch([a, b, c], { permits: (x) => x.id !== 'b2' })) === 'b1|write,write',
      'A refused call stops the calls after it',
    )
    const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'do it' }], tools: kit }
    const live = { ...require('../app/tool-safety.cjs').turn(), skippedCalls: ['write'] }
    require('../app/routing.cjs').route(body, 'work', '', live)
    pass(
      JSON.stringify(body.messages).includes('did NOT run: write') && !live.skippedCalls,
      'The next request names the calls that did not run, once',
    )
  }
  pass(
    !(await run(proposal(good), { seen: new Set(['a']), retry })).calls.length,
    'Reject an ID already used in this turn',
  )
  await assert.rejects(() => run(proposal(good), { current: () => false }))
  pass(true, 'Chat or access change before dispatch stops proposal')
  let count = 0
  const engine = {
    json: async (route, payload) => {
      assert.equal(payload.tools, tools)
      assert.equal(payload.stream, false)
      count++
      return retry()
    },
  }
  const state = {},
    msg = {
      tools,
      messages: [
        { role: 'system', content: 'test' },
        { role: 'user', content: 'read the file' },
      ],
    }
  const correct = (state, body = msg, room = 600) =>
    correction(engine, body, state, new AbortController().signal, () => true, room)
  for (let i = 0; i < 6; i++) await correct(state)('read', 'invalid JSON')
  pass(count === 3, 'At most three local regenerations across the turn')
  await correct({ userDenied: true })('read', 'invalid JSON')
  await correct({ skippedQuestion: true })('read', 'invalid JSON')
  await correct({}, msg, 50)('read', 'invalid JSON')
  {
    let sent
    await correction({ json: async (route, payload) => ((sent = payload), retry()) }, msg, {}, new AbortController().signal, () => true, 600)('', 'duplicate file change', '', 1)
    pass(sent.tools.length === msg.tools.length && sent.temperature > 0, 'Without a name every tool stays available')
  }
  pass(count === 3, 'Denied, skipped and low-context requests never trigger repair')
  {
    // A reply with 24 lookups once ended a whole job, because the gate knew only sixteen.
    const lots = Array.from({ length: 24 }, (_, i) => piece('m' + i, 'read', JSON.stringify({ file: `mail ${i}.eml` }), i))
    const skipped = []
    const r = await run(frame({ role: 'assistant' }) + lots.map((c) => frame({ tool_calls: [c] })).join('') + close, { onSkipped: (x) => skipped.push(...x) })
    pass(r.calls.length === 8 && r.calls.at(-1).function.arguments.includes('mail 7') && skipped.length === 16, 'Twenty four lookups in one reply: eight run and sixteen are asked for again')
    const mixed = frame({ role: 'assistant' }) + frame({ tool_calls: [piece('a', 'read', '{"fi')] }) + frame({ tool_calls: [piece('b', 'write', 'le":"x"}')] }) + close
    const again = await run(mixed, { retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [good] } }] }) })
    pass(again.calls.length === 1 && again.marks.includes('corrected'), 'Two mixed up requests are asked for once more instead of ending the job')
  }
  {
    // 380: the retry sees every tool, and a failed edit may become a look at the file first. Nothing else becomes another tool.
    const all = [...tools, { ...tools[1], function: { ...tools[1].function, name: 'edit' } }], failed = (name) => proposal(piece('w', name, '{"file":"abc"')), retried = (name) => ({ tools: all, retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [piece('n', name, '{"file":"abc"}')] } }] }) })
    const looks = await run(failed('edit'), retried('read')), others = [await run(failed('edit'), retried('write')), await run(failed('read'), retried('edit')), await run(failed('write'), retried('read'))]
    pass(looks.calls.length === 1 && looks.calls[0].function.name === 'read' && looks.marks.includes('corrected') && others.every((r) => !r.calls.length), 'A failed edit may look at the file first, and nothing else becomes another tool')
  }
  for (let i = 0; i < 10000; i++) {
    const x = piece('n' + i, tools[i % 4].function.name, JSON.stringify({ file: 'input-' + i, limit: i }))
    assert.equal(validate(x, tools), '')
    x.function.arguments = x.function.arguments.slice(0, -1)
    assert.ok(validate(x, tools))
  }
  pass(true, '10,000 valid and 10,000 truncated proposals across four schemas')
  console.log(n + ' protocol checks passed.')
}
benchmark().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 235))
  process.exitCode = 1
})
