'use strict'
// Memory for long jobs: nothing is skipped, finished steps are never forgotten, the size stays bounded.
const assert = require('node:assert/strict')
const { compact, collect, parts, grounded } = require('../app/job-notes.cjs')
let count = 0
const check = (ok, text) => (assert.ok(ok, text), count++)
const user = (t) => ({ role: 'user', content: [{ type: 'text', text: t }] })
let id = 0
const did = (name, args, result, bad = false) => {
  const call = 'c' + ++id
  return [
    { role: 'assistant', content: [{ type: 'tool-call', id: call, name, arguments: JSON.stringify(args) }] },
    { role: 'tool', toolCallId: call, isError: bad, content: [{ type: 'text', text: result }] },
  ]
}
const wrap = (t) => user('This is an automatically generated checkpoint.\n\n<compacted-summary>\n' + t + '\n</compacted-summary>')
const filler = (n, k) => Array.from({ length: n }, (_, i) => `Area ${i} was checked at ${k}:${10 + (i % 49)} and the ${['lights', 'doors', 'signs', 'stairs', 'roof'][(i * k) % 5]} needed no action from anyone.`).join('\n')

async function run() {
  const request = 'Read all 40 reports and list the owner of each problem.'
  // A model that copies the lines with facts, like good notes do.
  let calls = 0, longest = 0
  const ask = async ({ system, user: u, max }) => {
    calls++
    longest = Math.max(longest, (system.length + u.length) / 3.2 + max)
    if (u.includes('\nNotes:\n')) return u.split('\nNotes:\n')[1].split('\n\nWrite these')[0]
    return u.split('<material>')[1].split('\n').filter((l) => /FACT/.test(l)).join('\n')
  }
  let memory = ''
  for (let round = 0; round < 8; round++) {
    const work = Array.from({ length: 5 }, (_, i) => did('read', { file_path: `reports/${round * 5 + i}.md` }, `${filler(14, i + 1)}\nFACT ${round * 5 + i} owner P${round * 5 + i}\n${filler(14, i + 2)}`)).flat()
    memory = await compact([...(memory ? [wrap(memory)] : []), user(request), ...work], { request, capacity: 8192, ask })
  }
  check(Array.from({ length: 40 }, (_, i) => memory.includes(`FACT ${i} owner P${i}`)).every(Boolean), 'Every fact from the middle of 40 files survives 8 summaries')
  check(Array.from({ length: 40 }, (_, i) => new RegExp(`(?:Read: |\\| )reports/${i}\\.md`).test(memory)).every(Boolean), 'Every file read is on record')
  check(longest < 8192, 'Each part fits into the small context, with its reply')
  check(memory.length < 8192 * 0.3 * 3.6 && memory.split(request).length <= 2, 'The memory stays small and does not repeat the request')
  check((memory.match(/Notes from earlier steps:/g) || []).length === 1, 'Older notes are merged, not nested')

  const mixed = [
    user('Remember the case tag is CEDAR-620'),
    user(request),
    ...did('write', { file_path: 'a.json', content: '{}' }, 'Error: folder missing', true),
    ...did('write', { file_path: 'a.json', content: '{}' }, 'Created file'),
    ...did('pwsh', { command: 'pytest', description: 'Run the tests' }, 'boom\n[exit code: 1]'),
    ...did('todo_write', { todos: [{ content: 'Check totals', status: 'in_progress' }, { content: 'Send', status: 'pending' }] }, 'ok'),
    ...did('read', { file_path: 'x.csv' }, 'old value 1'),
    ...did('edit', { file_path: 'x.csv', old_string: '1', new_string: '2' }, 'The file x.csv has been updated.'),
  ]
  const s = collect(mixed, request)
  check(s.record.get('Wrote').join() === 'a.json' && !s.record.get('Could not write').length, 'A later success settles an earlier failure')
  check(s.record.get('Failed')[0] === 'pwsh: Run the tests', 'Failed commands are recorded as failed')
  check(!s.items.some((i) => i.text.includes('old value 1')), 'Outdated file contents are left out')
  const dumb = await compact(mixed, { request, capacity: 8192, ask: async () => '' })
  check(dumb.includes('Wrote: a.json') && dumb.includes('Failed: pwsh') && dumb.includes('[now] Check totals') && dumb.includes('CEDAR-620'), 'The record does not depend on the model')
  const later = await compact([wrap(dumb), user('Next question')], { request: 'Next question', capacity: 8192, ask: async () => '' })
  check(later.includes('Wrote: a.json') && later.includes('CEDAR-620') && later.includes('[now] Check totals'), 'The record is carried forward')
  check((await compact([wrap('Old style summary of an earlier chat.'), user('Go on')], { request: 'Go on', capacity: 8192, ask: async () => '' })).includes('Old style summary'), 'Summaries from older chats are kept')

  // Dense text that needs more tokens than expected is divided instead of dropped.
  const dense = did('read', { file_path: 'codes.txt' }, Array.from({ length: 300 }, (_, i) => `${i % 7 ? 'x' : 'y'}${(i * 7919) % 99991} item ${'abcdefg'[i % 7].repeat(1 + (i % 9))} FACT ${i}`).join('\n'))
  const small = async (q) => {
    if (q.user.length > 7000) throw Error('Context length exceeded')
    return ask(q)
  }
  const codes = await compact([user(request), ...dense], { request, capacity: 65536, ask: small })
  check(codes.includes('FACT 0') && codes.includes('FACT 299') && codes.includes('FACT 150'), 'A part that does not fit is halved, not lost')
  let kept = ''
  const many = await compact([user(request), ...did('read', { file_path: 'big.txt' }, filler(900, 3).replace(/^/gm, 'FACT '))], { request, capacity: 8192, ask, keep: (t) => ((kept = t), 'D:/notes.txt') })
  check(kept.includes('FACT Area 0 ') && kept.includes('FACT Area 899 ') && many.includes('Complete notes on disk: D:/notes.txt') && many.length < 9000, 'Shortened notes keep a complete copy on disk')
  // A model that makes things up cannot put them into the memory.
  const source = 'Tool glob {"pattern":"visits/*"}\nResult: visits/01-harbour.md\nvisits/02-millfield.md'
  check(grounded(['- visits/01-harbour.md: roof leak, owner John Mercer, 14 days', '- visits/02-millfield.md: water damage in the basement'], source).length === 0, 'Invented names, numbers and findings are thrown out')
  check(grounded(['- Harbour (visits/01-harbour.md): blocked fire exit, owner Priya, 5 days'], source + '\nThe serious problem was a blocked fire exit. Priya agreed to repair it within 5 days.').length === 1, 'True notes stay')
  const lies = await compact([user(request), ...did('glob', { pattern: 'reports/*' }, 'reports/1.md\nreports/2.md\nreports/3.md'), ...did('read', { file_path: 'reports/1.md' }, 'FACT 1 owner Ana')], { request, capacity: 8192, ask: async () => '- reports/1.md: owner Ana\n- reports/2.md: owner Bill Stone\n- reports/3.md: owner Carla, 12 days' })
  check(lies.includes('owner Ana') && !/Bill|Carla/.test(lies), 'Only what was really read is remembered')
  check(/Listed but not read yet: reports\/2\.md \| reports\/3\.md/.test(lies), 'Files that still have to be read are named')
  // The model has to know that the notes belong to the request it is working on.
  const { route, focus } = require('../app/routing.cjs')
  const view = (memory, ask) => {
    const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'This is an automatically generated checkpoint.\n\n<compacted-summary>\n' + memory + '\n</compacted-summary>' }, { role: 'user', content: ask }], tools: [] }
    route(body, 'work', '')
    focus(body.messages)
    return body.messages.map((m) => m.content).join('\n')
  }
  check(/in the middle of this request/.test(view(lies, request)) && /reports\/2\.md, reports\/3\.md\. If the request needs/.test(view(lies, request)) && !/prior turns/.test(view(lies, request)), 'A request in progress goes on with the next open step')
  check(!/in the middle of this request/.test(view(lies, 'What is the weather like?')) && /prior turns/.test(view(lies, 'What is the weather like?')), 'A new request is not mixed up with the old one')
  const fs = require('node:fs'), folder = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fc-notes-'))
  const { resume } = require('../app/final-check.cjs')
  const engine = { json: async (_, r) => ({ choices: [{ message: { tool_calls: [{ id: 'x', function: { name: 'read', arguments: '{}' } }] } }], request: r }) }
  const chat = { messages: [{ role: 'user', content: 'Read all files and write result.json with the totals.' }] }
  const state = { resumed: true, ids: new Set([1]) }
  const options = { folder, turn: state, said: 'Reading reports/2.md.', room: 4000 }
  check((await resume(engine, chat, chat, options))?.request.messages.at(-1).content.includes('result.json does not exist yet'), 'A job that stops halfway goes on')
  check((await resume(engine, chat, chat, options)) === null, 'It does not go on when nothing new happened')
  state.ids.add(2)
  fs.writeFileSync(folder + '/result.json', '{}')
  check((await resume(engine, chat, chat, options)) === null, 'It does not go on when the result is there')
  fs.rmSync(folder, { recursive: true })
  // Too little room: only the missing space goes, and findings of unseen text stay.
  const { squeeze, important } = require('../app/overflow.cjs')
  let titled = ''
  const file = '<path>visits/3.md</path>\n<content>\n' + Array.from({ length: 60 }, (_, i) => `${i + 1}: ${i === 30 ? 'FACT owner Aisha' : 'Nothing special was seen in this part of the building today.'}`).join('\n') + '\n</content>'
  const tight = [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }, { role: 'assistant', content: '' }, { role: 'tool', content: file }]
  const cuts = new Map()
  await squeeze(tight, { over: 500, spill: () => 'x', kept: cuts, digest: async (l, title) => { titled = title; return important(l, { about: 'q', title, ask: async ({ user: u }) => (/^(\d+): FACT/m.exec(u) || [0, 'none'])[1] + ', 99999, 1-9000' }) } })
  check(titled === 'the file visits/3.md', 'The right file is named')
  check(tight[3].content.length > file.length - 3300 && file.length - tight[3].content.length >= 1600, 'Only the missing space is freed')
  check(tight[3].content.includes('FACT owner Aisha') && /read the same file with offset \d+ and limit \d+/.test(tight[3].content) && !/spill/.test(tight[3].content), 'The finding in the middle stays, with the lines to open')
  const twice = [...tight.slice(0, 3), { role: 'tool', content: file }]
  await squeeze(twice, { over: 900, spill: () => 'x', kept: cuts })
  check(twice[3].content === tight[3].content, 'The next step sees the same text, so it is not read again')
  const { trim } = require('../app/overflow.cjs')
  const old = Array.from({ length: 6 }, (_, i) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'o' + i, function: { name: 'read', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'o' + i, content: file }]).flat()
  const full = [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }, ...old, { role: 'user', content: '<system-reminder>x</system-reminder>' }]
  const newest = full.at(-2).content
  await trim(full, { target: 3300, measure: async (l) => Math.ceil(l.reduce((n, m) => n + m.content.length, 0) / 3.2), spill: () => 'x' })
  check(full.some((m) => m.content === newest && /FACT/.test(m.content)), 'Older steps make room first, the newest result stays whole')
  // The notes of earlier steps are the last thing to go.
  const memo = { role: 'assistant', content: '<compacted-summary>\nNOTE owner Priya\n</compacted-summary>' }
  const packed = [{ role: 'system', content: 's' }, memo, { role: 'user', content: 'q' }, { role: 'assistant', content: '' }, { role: 'tool', content: file }, { role: 'tool', content: file }]
  await trim(packed, { target: 2200, measure: async (l) => Math.ceil(l.reduce((n, m) => n + m.content.length, 0) / 3.2), spill: () => 'x' })
  check(packed.some((m) => m.content === memo.content), 'Job notes survive when space runs out')
  const roomy = [{ role: 'user', content: 'q' }, { role: 'assistant', content: '' }, { role: 'tool', content: file }]
  await squeeze(roomy, { over: 300, tokens: async (t) => t.length / 5, spill: () => 'x' })
  check(file.length - roomy[2].content.length >= 1500, 'Space is measured on the text itself')
  const { neverOpened } = require('../app/job-notes.cjs')
  const noted = 'Listed but not read yet: visits/9.md | visits/10.md\nThese steps belong to the request that begins with: "q"'
  check(neverOpened([{ role: 'assistant', content: noted }, { role: 'assistant', tool_calls: [{ function: { name: 'read', arguments: JSON.stringify({ file_path: 'C:\\w\\visits\\9.md' }) } }] }]).join() === 'visits/10.md', 'A listed file that was never opened is known at the end')
  const paths = collect([user('q'), ...did('read', { file_path: 'C:\\w\\visits\\1.md' }, 'a'), ...did('read', { file_path: 'visits/1.md' }, 'a'), ...did('read', { file_path: 'G:\\x\\temp\\spill\\o.txt' }, 'a')], 'q')
  check(paths.record.get('Read').join() === 'visits/1.md', 'A file is on record once, without temporary files')

  // A message that is longer than the context.
  process.env.DSH_HOME = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fc-long-'))
  const { shorten, cached } = require('../app/long-request.cjs')
  const book = 'Do all tasks.\n' + filler(1500, 2) + '\nTask FACT 7: write seven.json with the code KX-44.\n' + filler(1500, 4) + '\nThat is all. Begin.'
  let asked = 0
  const reader = async ({ user: u }) => (asked++, u.split('<part>')[1].split('\n').filter((l) => /FACT/.test(l)).map((l) => '- Task: ' + l).join('\n') || 'nothing')
  const small8 = await shorten(book, { capacity: 8192, ask: reader })
  check(small8.length < 8192 * 0.4 * 3.6 && small8.includes('seven.json with the code KX-44') && small8.includes('Do all tasks.') && small8.includes('That is all. Begin.'), 'A task in the middle of a very long message is found')
  const where = /The complete text is in (.+?\.txt) \(/.exec(small8)[1]
  const [, x, y] = /Lines (\d+)-(\d+):\n- Task/.exec(small8)
  check(fs.readFileSync(where, 'utf8').split('\n').slice(x - 1, y).some((l) => l.includes('KX-44')) && fs.readFileSync(where, 'utf8') === book, 'The complete text and the right lines are on disk')
  const before = asked
  check((await shorten(book, { capacity: 8192, ask: reader })) === small8 && asked === before && cached(book, 8192) === small8, 'It is read only once')
  check((await shorten('Short', { capacity: 8192, ask: reader })) === 'Short', 'Ordinary messages stay as they are')
  fs.rmSync(process.env.DSH_HOME, { recursive: true })
  delete process.env.DSH_HOME
  const stop = Object.assign(Error('stop'), { name: 'AbortError' })
  await assert.rejects(compact(mixed, { request, capacity: 8192, ask: async () => { throw stop } }), /stop/); count++
  check(grounded(['- Total 1240 for unit x77 (1,240)'], 'The total was 1,240 for unit x77.').length === 1, 'Numbers match in either notation')
  check(parts([{ text: 'a\n'.repeat(500) }], 20).join('').replace(/[^a]/g, '').length >= 500, 'Short lines are divided without losing text')
  check(parts([{ text: 'a'.repeat(50) }], 20).join('').replace(/[^a]/g, '').length >= 50, 'Long lines are divided without losing text')
  console.log(count + ' job memory checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
