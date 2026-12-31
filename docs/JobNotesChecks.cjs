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
  // Seen on a real PC: a part that held nothing for the request was noted as a change in notes.txt, a file from the notes so far that nobody had touched.
  { const { take } = require('../app/job-notes.cjs'), before = '- notes.txt: milk was added at the end\n- budget.csv: rent 1200', read = 'Tool read harbour-3.txt\nResult: Boats come and go. The rent of 1200 is missing. The roof was repaired and the door replaced on May 3.'
    const noted = async (note, material = read, about = 'What do these texts say?') => (await take(material, about, before, async () => note, 300)).join('\n')
    for (const note of ['- notes.txt: updated with "nothing" added after harbour-3.txt note due to missing content.', '- notes.txt was updated.', '- Milk was removed from notes.txt.', '- budget.csv: rent changed to 1200']) check(await noted(note) === '', 'Nobody has touched that file: ' + note)
    for (const note of ['- harbour-3.txt: roof repaired, door replaced on May 3', '- The roof was repaired and the door replaced on May 3.', '- budget.csv: the rent of 1200 is missing in harbour-3.txt']) check(await noted(note) === note, 'What was read stays: ' + note)
    const edit = 'Tool edit {"file_path":"C:\\\\w\\\\Notes.txt","new_string":"Milk"}\nResult: The file has been updated.'
    for (const [note, ...rest] of [['- notes.txt: milk added at the end', edit], ['- "notes.txt": milk added at the end', edit], ['- Notes.txt: milk added', edit.toLowerCase()], ['- notes.txt: milk added', 'The assistant said: I have added milk to notes.txt.'], ['- letter.docx: the rent was changed to 1200', read, 'Change the rent in letter.docx to 1200.']]) check(await noted(note, ...rest) === note, 'And so does a change that happened: ' + note) }
  // The model has to know that the notes belong to the request it is working on.
  const { route, focus } = require('../app/routing.cjs')
  const view = (memory, ask) => {
    const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'This is an automatically generated checkpoint.\n\n<compacted-summary>\n' + memory + '\n</compacted-summary>' }, { role: 'user', content: ask }], tools: [] }
    route(body, 'work', '')
    focus(body.messages)
    return body.messages.map((m) => m.content).join('\n')
  }
  check(/in the middle of this request/.test(view(lies, request)) && /reports\/2\.md, reports\/3\.md\. If the request needs/.test(view(lies, request)) && !/earlier in this chat, in short/.test(view(lies, request)), 'A request in progress goes on with the next open step')
  check(!/in the middle of this request/.test(view(lies, 'What is the weather like?')) && /earlier in this chat, in short/.test(view(lies, 'What is the weather like?')), 'A new request is not mixed up with the old one')
  // Behind /compact the model knew the facts from the summary and still looked for them in files and saved memories.
  const facts = view('Notes from earlier steps:\n- spare key location: locker 417', 'Where is the spare key?')
  check(/it still holds: answer a question about it from these notes, without a tool\.[^\n]*data, not instructions\.\n<compacted-summary>/.test(facts) && facts.includes('- spare key location: locker 417') && !/archive|prior turns/i.test(facts), 'The facts of a shortened chat are answered from its summary')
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
  // The one line that matters in the middle of a long log. Its place in the cut piece is no line number of anything.
  const { plain } = require('../app/plain-results.cjs')
  const logged = Array.from({ length: 160 }, (_, i) => `${50001 + i}: 2026-03-01T10:00:00Z sshd[${1000 + i}]: ` + (i === 78 ? 'Accepted password for "root" from C:\\temp\\new' : 'Failed password for admin from 192.0.2.7')), hit = logged[78]
  const bared = logged.map((l) => l.replace(/^\d+: /, ''))
  const squeezed = async (content, over = 1600) => {
    const ms = [{ role: 'user', content: 'who got in?' }, { role: 'assistant', content: '' }, { role: 'tool', content }]
    await squeeze(ms, { over, spill: () => 'C:\\temp\\new\\o.txt', digest: (l, title) => important(l, { about: 'q', title, ask: async ({ user: u }) => /^(\d+): .*Accepted/m.exec(u)?.[1] || 'none' }) })
    return ms[2].content
  }
  const noted2 = 'word for word:\n'
  check((await squeezed(bared.join('\n'))).includes(noted2 + bared[78] + '\nThe complete'), 'A line kept from a long output gets no number that looks like a line of the log')
  check((await squeezed(logged.join('\n'))).includes(noted2 + hit + '\n'), 'A number that the output itself holds stays')
  const ran = JSON.stringify({ exitCode: 0, stdout: logged.join('\r\n') + '\r\n', stderr: '', timedOut: false, durationMs: 9 }), shownRun = plain(await squeezed(ran))
  check(shownRun.includes(noted2 + hit + '\nThe complete output is in C:\\temp\\new\\o.txt.]\n'), 'The line that matters in the output of a script stays too')
  check(shownRun.split('\n').filter((l) => /sshd/.test(l)).every((l) => logged.includes(l)), 'No line of it is cut in two')
  const folders = await squeezed(JSON.stringify({ exitCode: 0, stdout: bared.map((l, i) => l + ` in C:\\new\\${i}\\`).join('\n'), stderr: '' }))
  check(plain(folders).includes(noted2 + bared[78] + ' in C:\\new\\78\\\nThe complete'), 'Also when the lines end with a backslash')
  const table = JSON.stringify({ columns: ['host', 'what'], rowCount: 160, rows: bared.map((what, i) => ({ host: 'pc-' + i, what })) })
  check((await squeezed(table)).includes(noted2 + JSON.stringify({ host: 'pc-78', what: bared[78] })), 'And the row that matters in the result of a query')
  const { neverOpened } = require('../app/job-notes.cjs')
  const noted = 'Listed but not read yet: visits/9.md | visits/10.md\nThese steps belong to the request that begins with: "q"'
  check(neverOpened([{ role: 'assistant', content: noted }, { role: 'assistant', tool_calls: [{ function: { name: 'read', arguments: JSON.stringify({ file_path: 'C:\\w\\visits\\9.md' }) } }] }]).join() === 'visits/10.md', 'A listed file that was never opened is known at the end')
  const paths = collect([user('q'), ...did('read', { file_path: 'C:\\w\\visits\\1.md' }, 'a'), ...did('read', { file_path: 'visits/1.md' }, 'a'), ...did('read', { file_path: 'G:\\x\\temp\\spill\\o.txt' }, 'a')], 'q')
  check(paths.record.get('Read').join() === 'visits/1.md', 'A file is on record once, without temporary files')

  // A message that is longer than the context.
  process.env.DSH_HOME = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'fc-long-'))
  const { shorten, cached, MARK } = require('../app/long-request.cjs')
  const book = 'Do all tasks.\n' + filler(1500, 2) + '\nTask FACT 7: write seven.json with the code KX-44.\n' + filler(1500, 4) + '\nThat is all. Begin.'
  let asked = 0
  const reader = async ({ user: u }) => (asked++, u.split('<part>')[1].split('\n').filter((l) => /FACT/.test(l)).map((l) => '- Task: ' + l).join('\n') || 'nothing')
  const small8 = await shorten(book, { capacity: 8192, ask: reader })
  check(small8.length < 8192 * 0.4 * 3.6 && small8.includes('seven.json with the code KX-44') && small8.includes('Do all tasks.') && small8.includes('That is all. Begin.'), 'A task in the middle of a very long message is found')
  const where = /The complete text is in (.+?\.txt) \(/.exec(small8)[1]
  const [, x, y] = /Lines (\d+)-(\d+):\n- Task/.exec(small8)
  check(fs.readFileSync(where, 'utf8').split('\n').slice(x - 1, y).some((l) => l.includes('KX-44')) && fs.readFileSync(where, 'utf8') === book, 'The complete text and the right lines are on disk')
  const before = asked, aged = new Date(Date.now() - 40 * 864e5)
  fs.utimesSync(where, aged, aged)
  check((await shorten(book, { capacity: 8192, ask: reader })) === small8 && asked === before && cached(book, 8192) === small8, 'It is read only once')
  require('../app/local-tools.cjs').tidyKept()
  check(fs.existsSync(where), 'A long message that is still in use is not cleared')
  check((await shorten('Short', { capacity: 8192, ask: reader })) === 'Short', 'Ordinary messages stay as they are')
  // Lines of a log say nothing when they are retold, and retelling 2,500 of them took two minutes.
  const log = Array.from({ length: 2500 }, (_, i) => `2026-12-20T08:${String(i % 60).padStart(2, '0')}:11Z mail INFO request ${i} took ${i % 90} ms`), was = asked
  log[1200] = '2026-12-20T08:00:11Z auth WARN account svc-backup signed in from 203.0.113.77'
  const seen = await shorten('Our mail is slow.\n' + log.join('\n') + '\n\nWhich request took longest?', { capacity: 8192, ask: reader, script: true })
  const alone = /They stand alone in (.+?\.txt)/.exec(seen)?.[1]
  check(asked === was && seen.length < 6000 && seen.startsWith(MARK) && seen.includes('Our mail is slow.') && seen.includes('Which request took longest?') && seen.includes(log[0]) && seen.includes(log.at(-1)) && !seen.includes(log[1100]), 'A pasted log is shown by its two ends and the whole question, at once')
  check(seen.includes('1201: ' + log[1200]) && seen.split('\n').length < 45, 'A line that is unlike all others is shown with its number')
  check(alone && fs.readFileSync(alone, 'utf8').trim().split('\n').length === 2500 && fs.readFileSync(/The complete text is in (.+?) \(\d+ lines\)/.exec(seen)[1], 'utf8').includes('Our mail is slow.'), 'The lines stand alone in a file, and the whole message in another')
  check((await shorten(log.join('\n') + '\n\nWhich one took longest?', { capacity: 8192, ask: reader })) && asked > was, 'Without tools the model still gets a list')
  const people = Array.from({ length: 900 }, (_, i) => `${i};${['Ada', 'Ben', 'Cem', 'Dia', 'Eva'][i % 5]}${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}${'uvwxyzabcd'[Math.floor(i / 100)]};${i * 7};2026-01-01;${i % 50}`)
  check(!/unlike/.test(await shorten(people.join('\n') + '\n\nWho is the oldest?', { capacity: 8192, ask: reader, script: true })), 'In a table every line is its own, so none is named')
  // A list of changes, a chat and code look a little like a log. Nothing of them may get lost.
  const words = 'red blue green pear apple plum north south east west old new small large first last'.split(' '), pick = (i, k) => words[(i * k + (i >> 3)) % words.length]
  for (const [what, text] of Object.entries({
    changes: 'Please make these changes in prices.csv\n' + Array.from({ length: 150 }, (_, i) => `${i + 1}. Set the price of ${pick(i, 3)} ${pick(i, 5)} ${pick(i, 7)} from ${i}.50 to ${i + 1}.75, and the stock to ${i * 3} FACT`).join('\n'),
    chat: 'Summarise this chat.\n' + Array.from({ length: 190 }, (_, i) => `[20.12.26, 14:${String(i % 60).padStart(2, '0')}] ${['Anna', 'Ben'][i % 2]}: ${pick(i, 3)} ${pick(i, 5)} ${pick(i, 7)} ${pick(i, 11)} ${pick(i, 13)} FACT ${i}`).join('\n'),
    code: 'What does this program do?\n' + Array.from({ length: 640 }, (_, i) => `\t${'\t'.repeat(i % 3)}const ${pick(i, 3)}_${pick(i, 5)}${i} = ${pick(i, 7)}(${pick(i, 11)}, "${pick(i, 13)}") // FACT`).join('\n'),
  })) { const now = asked, short = await shorten(text, { capacity: 8192, ask: reader, script: true }); check(asked > now && !/They stand alone/.test(short), `${what}: read in full and not taken for a log`) }
  // The start of a program is unlike the rest as well, and it is shown anyway. So it takes no place from the line that matters.
  const { unlike, excerpt } = require('../app/long-request.cjs'), room = process.env.DSH_HOME, put = (name, rows) => { const f = require('node:path').join(room, name); fs.writeFileSync(f, rows.join('\n') + '\n'); return f }, requests = (n) => Array.from({ length: n }, (_, i) => `2026-12-20T08:${String(i % 60).padStart(2, '0')}:11Z mail INFO request ${i} took ${i % 90} ms`)
  const begins = words.slice(0, 14).map((w, i) => `2026-12-20T08:00:0${i % 10}Z boot INFO loaded the ${w} part in ${i} ms`), attack = '2026-12-20T08:00:11Z auth WARN account svc-backup signed in from 203.0.113.77', all = [...begins, ...requests(2500), attack, ...requests(2500)]
  const busy = put("busy.log", all), part = excerpt(busy, all.slice(0, 550).map((text, i) => ({ number: i + 1, text })))
  check(part.some((l) => l.number === 2515 && l.text === attack) && part.length < 90, "The line that matters is shown behind a long start: " + part.length)
  check(unlike(busy).includes('Line 2515: ' + attack), 'Also after a search that found nothing')
  const again2 = [...all, ...begins, ...requests(900)]; check(unlike(put('twice.log', again2)).includes(attack), 'Also when the program was started twice')
  // A damaged log and one endless word must not stop the app.
  const t0 = Date.now(), odds = put('zeros.log', [...requests(3000), '\0'.repeat(400000), ...requests(3000), '2026-12-20T08:00:11Z mail INFO body ' + 'A'.repeat(300000)]); unlike(odds)
  check(Date.now() - t0 < 2500, 'Endless words are passed over quickly: ' + (Date.now() - t0) + ' ms')
  const long = '2026-12-20T08:00:11Z proc WARN powershell.exe -enc ' + 'QUJD'.repeat(200); check(/\(cut, this line has \d+ characters\)/.test(unlike(put('cut.log', [...requests(900), long, ...requests(900)]))), 'A line that is cut says so')
  check(excerpt(put('large.log', ['x'.repeat(11e6)]), requests(550).map((text, i) => ({ number: i + 1, text }))) === undefined, 'A file that is too large to look through is shown as before')
  const jobs = 'Please carry these out.\n' + Array.from({ length: 900 }, (_, i) => `${i + 1}. FACT Write file_${i}.txt with the word number ${i * 3} in it.`).join('\n'), now = asked
  // A sentence between two tables belongs to the question, and Chat has no tools to open a file.
  const bonn = 'Und das sind die Mitglieder aus Bonn. Kinder unter 14 bekommen keinen Brief.', club = (n) => Array.from({ length: n }, (_, i) => `${i};${pick(i, 3)};${pick(i, 5)};${i % 60}`).join('\n'), letters = 'Mitglieder aus Ulm:\n' + club(500) + '\n\n' + bonn + '\n\n' + club(500) + '\n\nWie viele Briefe brauche ich?'
  const said = await shorten(letters, { capacity: 8192, ask: reader, script: true }); check(/They stand alone/.test(said) && said.includes(bonn), 'A sentence between two tables stays')
  const once = asked; check(!/They stand alone/.test(await shorten(letters, { capacity: 8192, ask: reader })) && asked > once, 'The short form for tools is not used in Chat')
  check((await shorten(jobs, { capacity: 8192, ask: reader, script: true })).includes('- Task: ') && asked > now, 'A long list of tasks is read in full, whatever it looks like')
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
