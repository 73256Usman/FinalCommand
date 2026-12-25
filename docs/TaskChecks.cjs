'use strict'
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const t = require('../app/task-guard.cjs'),
  s = require('../app/structured-write.cjs'),
  bridge = require('../app/pro-bridge.cjs')
let count = 0
function check(x, label) {
  assert.ok(x, label)
  console.log('PASS  ' + label)
  count++
}
async function run(folder) {
  const prompt = 'can u save a summary of what we found in here and check it'
  const target = path.join(folder, 'Summary.md')
  fs.writeFileSync(target, 'Original')
  const body = () => ({
    stream: true,
    tools: ['glob', 'read', 'write', 'grep', 'edit', 'pwsh'].map((name) => ({ function: { name } })),
    messages: [
      { role: 'system', content: 'Test' },
      { role: 'assistant', content: 'The two work items were submitted for review.' },
      { role: 'user', content: prompt },
    ],
  })
  const turn = () => ({ integrationIntent: { text: prompt, select: '' } })
  for (const q of [
    'do not save my summary',
    'how can I write a brief',
    'save the note to C:\\private',
    'save a summary as my-custom.md',
    'save the note if the checks pass',
    'save a summary and send it',
    'save a note with my token',
    'save a note and update the old file',
    'make a quick report in Word',
    'can u save two notes',
    'save a note in the other folder',
    'save the report',
    'please save this summary',
    'save that as a note',
    'write a report about solar energy and save it',
  ])
    check(!t.newNote(q), 'No implicit creation · ' + q)
  check(t.ambiguity('there are two versions can u update the right one'), 'Ask about a vague destination')
  check(!t.ambiguity('there are two versions please update the latest one'), 'Allow an explicit choice rule')
  check(t.ambiguity('several notes are here, put the total in the right one'), 'Ask where to add')
  for (const q of ['i have two files here, delete one of them', 'there are two versions please overwrite one of them', 'update one of the two drafts', 'some files here are old, replace the right ones', 'there are two notes, add this to the one that is right', 'I have two notes. Send the right one to Bob'])
    check(t.ambiguity(q), 'Ask before the wrong file is changed · ' + q)
  for (const q of [
    'Read both files and write down which clients appear in both',
    'Merge both documents into one and fix the spelling so everything is correct',
    'I have two versions of my letter here, which one is better? add a short reason',
    'which of the two drafts is the right one to send?',
    'Check multiple files for wrong VAT numbers and write the correct ones in a table',
    'Look at some files here and add the correct year to the title of each',
    'Both copies of the key are lost, which locksmith should i send a mail to?',
    'Can you put both reports together and check that the sums are right?',
    'Rename several files here so they have the correct date in front',
    'Move all pictures from both folders into the right year folder',
    'Read both reports and write one of the clients a letter',
  ])
    check(!t.ambiguity(q), 'Work with several files just runs · ' + q)
  // An order that names all of them, or a folder or a version that is none of them, leaves no file open.
  for (const q of [
    'send both files to the right folder',
    'fix both reports so they use the correct version',
    'I have 3 drafts, put them in the right folder',
    'update the two reports to the correct version',
    'replace the logo in both documents with the right version',
    'I have two reports. Add the correct version number to each',
    'there are two spreadsheets, update all of them to the right version',
    'I have two reports, add the right file name to the header of each',
    'Copy these three files and put each copy in the right folder',
    'i got 2 notes here pls move them both to the correct project',
    'Update all three documents so they point to the correct report',
    'two drafts are here. fix every one so it has the proper version in the footer',
    'write the correct version into both files',
    'I have two drafts, update both to the correct version',
    'I have two folders, move both folders into the right project',
    'I have two drafts, add the correct version to both',
    'I have two reports, add the correct report header to each',
  ])
    check(!t.ambiguity(q), 'An order about all of several files just runs · ' + q)
  for (const q of [
    'there are two versions of the letter, send the right version to Bo',
    'I have two reports here, delete the correct report',
    'there are two files, overwrite the correct file with this text',
    'I have two notes, put all of this in the right note',
    'there are 2 copies, replace both lines in the right copy',
    'I have three versions, delete the right file',
    'there are two folders, save the note in the right folder',
    'two folders are here. move both files into the right folder',
    'both drafts are here, send the right draft to Bob',
    'I have two reports, send both files and put the right file on top',
    'fix both reports so they use the correct version, then send the right report to Bob',
    'I have two folders here; move both files into the right one',
    // The right version, copy or draft of several files is one of them, and so is the right report that other things go into.
    'I have two reports. Update the correct version.',
    'there are two files, delete the right copy',
    'I have two reports here, send the right draft to Bob',
    'There are two reports. Add those notes to the right report.',
    'there are two spreadsheets, put all the notes in the correct spreadsheet',
    'there are two reports, append both files to the right report',
  ])
    check(t.ambiguity(q), 'Ask when one of several is still open · ' + q)
  const phrase = 'i put two reports here. please update the correct one'
  const q = 'the northern one please'
  const files = ['report-northern.md', 'report-southern.md']
  for (const name of [...files, 'secret-report.md']) fs.writeFileSync(path.join(folder, name), 'Unreviewed')
  const sample = body()
  sample.messages[2].content = phrase
  const ask = t.narrow(sample, { integrationIntent: { text: phrase, select: '' } }, folder)
  check(
    !sample.tools && files.every((s) => ask.notice.includes(s)) && !ask.notice.includes('secret-report'),
    'Offer safe candidates before a change',
  )
  const list = [...sample.messages, { role: 'assistant', content: ask.notice }, { role: 'user', content: q }]
  const resolveLabel = (txt) => t.targetFromReply(list, list.length - 1, folder, txt)
  check(resolveLabel(q) === files[0], 'Match a unique follow-up to its recent project filename')
  check(
    !resolveLabel('no not the northern one') &&
      !resolveLabel('both of them please') &&
      !resolveLabel('report please'),
    'Never infer a selection from a denial or nonunique term',
  )
  const chosen = {
    folder,
    selected: files[0],
    contents: 'Header\r\nText\n1: a legitimate label',
    additive: true,
  }
  const authorize = (file_path, old_string, new_string) =>
    t.permits(chosen, {
      function: { name: 'edit', arguments: JSON.stringify({ file_path, old_string, new_string }) },
    })
  check(
    authorize(files[0], 'Text', 'Text\nOnly this was added'),
    'Allow exact changes to the confirmed document',
  )
  check(!authorize(files[1], 'Text', 'Text\nOther'), 'A generated sibling path cannot redirect an edit')
  check(!authorize(files[0], '2: Text', '2: Text\nOther'), 'Reject line numbers taken from the viewer')
  check(
    authorize(files[0], '1: a legitimate label', '1: a legitimate label\nNext'),
    'Keep a real numbered label',
  )
  check(!authorize(files[0], 'Text', 'Replacement'), 'An addition keeps the original text')
  check(!authorize(files[0], 'Text', 'Text\n(End of file - total 2 lines)'), 'Block copied viewer footer')
  const operation = (id, name, parameters) => ({
    id,
    function: { name, arguments: JSON.stringify(parameters) },
  })
  const result = (id, content) => ({ role: 'tool', tool_call_id: id, content })
  const file = files[0],
    pathTo = path.join(folder, file)
  const listOps = [
    operation(1, 'read', { file_path: file }),
    operation(2, 'edit', {
      file_path: file,
      old_string: 'First line',
      new_string: 'First line\nfs.unlinkSync(path.join(folder,files[0])) more',
    }),
    operation(3, 'read', { file_path: file }),
  ]
  const returned = (rows) =>
    '<path>' +
    pathTo +
    '</path><type>file</type><content>\n' +
    rows.map((r, i) => i + 1 + ': ' + r).join('\n') +
    '\n\n(End of file - total ' +
    rows.length +
    ' lines)\n</content>'
  const log = [
    result(1, returned(['First line'])),
    result(2, 'The file ' + pathTo + ' has been updated successfully.'),
    result(3, returned(['First line', 'fs.unlinkSync(path.join(folder,files[0])) more'])),
  ]
  const conclude = (msgs, ops = listOps) => t.conclude(msgs, ops, folder, file, true)
  check(
    conclude(log.slice(0, 2), listOps.slice(0, 2)).verifyEdit === file,
    'One successful edit requests a read-back only',
  )
  check(
    conclude(log).notice.startsWith('Updated '),
    'Confirm literal replacement text against the returned file',
  )
  check(
    !conclude([log[0], log[1], result(3, returned(['Changed externally']))]).notice.startsWith('Updated '),
    'A competing edit cannot yield a success receipt',
  )
  check(
    !conclude([log[0], result(2, 'Denied')], listOps.slice(0, 2)).verifyEdit,
    'No automatic follow-up to a denied change',
  )
  check(
    !conclude(log, [...listOps, listOps[1]]).notice.startsWith('Updated '),
    'Prevent a second change after verification',
  )
  const cli = require('../app/work-connectors.cjs')
  const askFiles = 'check main.py n notes.md'
  check(
    cli.intent(askFiles).crossFiles && !cli.intent(askFiles).fileTool,
    'Joint analysis is not reduced to a single-file lint',
  )
  check(
    !require('../app/semantic.cjs').request([{ role: 'user', content: 'compare loader.py to older.py' }]),
    'Two paths cannot be silently rerouted by similarity',
  )
  check(
    cli.intent('lint main.py').select === 'check_python',
    'An explicit single-file lint still uses the checker',
  )
  check(
    cli.intent('look at one.pdf and two.pdf').crossFiles,
    'Multiple documents are not mistaken for a single PDF',
  )
  for (const f of ['main.py', 'notes.md']) fs.writeFileSync(path.join(folder, f), 'test')
  const scoped = (q) => {
    const b = body()
    b.messages[2].content = q
    const fileScope = require('../app/file-scope.cjs')
    fileScope.scope(b, { integrationIntent: cli.intent(q) }, folder, [{}])
    return b.tools.map((t) => t.function.name)
  }
  check(scoped(askFiles).join() === 'read', 'Read-only comparison leaves out edits and commands')
  check(
    scoped('fix main.py to match notes.md').join() === 'read,edit',
    'A requested change keeps editing available',
  )
  check(
    scoped('test main.py n notes.md').includes('pwsh'),
    'A request for tests leaves the normal tool flow intact',
  )
  const batch = require('../app/file-scope.cjs'),
    requestPair = { integrationIntent: cli.intent(askFiles) }
  const firstStep = body()
  const step = (b, turn, calls) => batch.scope(b, turn, folder, calls)
  check(
    step(firstStep, requestPair, []).namedRead === 'main.py',
    'Start with the first explicitly named project source',
  )
  check(step(body(), requestPair, []).notice, 'A missing result cannot trigger re-dispatch')
  const reads = [
    operation('rA', 'read', { file_path: 'main.py' }),
    operation('rB', 'read', { file_path: 'notes.md' }),
  ]
  const pairBody = body()
  pairBody.messages.push(result('rA', returned(['first']).replace(pathTo, path.join(folder, 'main.py'))))
  check(
    step(pairBody, requestPair, reads.slice(0, 1)).namedRead === 'notes.md',
    'The second input is requested before concluding',
  )
  pairBody.messages.push(result('rB', returned(['second']).replace(pathTo, path.join(folder, 'notes.md'))))
  const after = step(pairBody, requestPair, reads)
  check(after.batchPaths.length === 2 && !pairBody.tools, 'A completed inspection has no more actions')
  check(
    !batch.permits(after, operation('bad', 'edit', { file_path: 'other.md' })),
    'A third file outside the named set cannot become a target',
  )
  const intent = 'can u fix the number in main.py to match notes.md n make sure its right'
  const update = { integrationIntent: cli.intent(intent) }
  const viewEdit = () => {
    const b = body()
    b.messages[2].content = intent
    b.messages.push(...pairBody.messages.slice(3))
    return b
  }
  check(step(viewEdit(), update, []).namedRead === 'main.py', 'Make sure means verify, not a build command')
  const limited = step(viewEdit(), update, reads)
  const writeOp = (name, extra = {}) =>
    operation('change', 'edit', { file_path: name, old_string: 'first', new_string: 'second', ...extra })
  check(
    limited.target === 'main.py' && batch.permits(limited, writeOp('main.py')),
    'Matching edit binds to the explicitly requested destination',
  )
  check(
    !batch.permits(limited, writeOp('notes.md')) && !batch.permits(after, writeOp('main.py')),
    'Protect the reference and prevent editing in comparison mode',
  )
  check(
    !batch.permits(limited, writeOp('main.py', { old_string: 'stale' })) &&
      !batch.permits(limited, writeOp('main.py', { replace_all: true })),
    'Reject a stale or global replacement',
  )
  const edited = viewEdit()
  edited.messages.push(
    result('change', 'The file ' + path.join(folder, 'main.py') + ' has been updated successfully.'),
  )
  const changes = reads.concat(writeOp('main.py'))
  check(
    step(edited, update, changes).verifyEdit === 'main.py',
    'An edit followed by a reference read still verifies the target after writing',
  )
  edited.messages.push(result('readback', returned(['second']).replace(pathTo, path.join(folder, 'main.py'))))
  const done = changes.concat(operation('readback', 'read', { file_path: 'main.py' }))
  check(
    step(edited, update, done).edit === false && !edited.tools,
    'Exact read-back closes the write path before reporting',
  )
  const drift = viewEdit()
  drift.messages.push(...edited.messages.slice(-2))
  drift.messages[drift.messages.length - 1] = result(
    'readback',
    returned(['drift']).replace(pathTo, path.join(folder, 'main.py')),
  )
  check(/couldn.t verify/i.test(step(drift, update, done).notice), 'Reject unexpected read-back content')
  check(step(viewEdit(), update, changes).notice, 'A missing edit result cannot trigger another edit')
  check(
    step(viewEdit(), update, reads.concat(operation('q', 'read', { file_path: 'other.py' }))).notice,
    'A missing or unrelated read response cannot replace a project input',
  )
  check(step(viewEdit(), update, []).notice, 'Never silently return a live batch to general commands')
  check(
    scoped('make main.py n notes.md').includes('pwsh'),
    'Literal build requests retain the standard tool choice',
  )

  {
    const phrase = 'compare open.log work.log and results.txt by team. lmk the task ids and which match'
    const groupList = ['open.log', 'work.log', 'results.txt']
    const readOps = groupList.map((name, i) => operation('item' + i, 'read', { file_path: name }))
    const items = (values) =>
      groupList.map((name, i) =>
        result('item' + i, returned([values[i]]).replace(pathTo, path.join(folder, name))),
      )
    const rows1 = ['event=I-4 team=North', 'task=T-9 team=West', 'job_id=J-5 team=North']
    const group = (p = phrase, rows = items(rows1), calls = readOps) => batch.grouped(rows, calls, folder, p)
    check(
      /North.+I-4.+J-5/.test(group()) && /West.+No matching.+T-9/.test(group()),
      'Exact cross-file grouping by explicit field using varied identifier labels',
    )
    check(
      !group(phrase, items(rows1).slice(1)) && !group(phrase, items(rows1).concat(items(rows1)[0])),
      'Missing or duplicate read results do not qualify',
    )
    check(
      !group(phrase, items(rows1), readOps.slice(1)) &&
        !group(
          phrase,
          items(rows1).reverse(),
          readOps.map((op) => operation(op.id, 'read', { file_path: 'other.log' })),
        ),
      'No inference from a missing file or a mismatched request path',
    )
    check(
      !group(phrase, items(['event=X team=East team=West', ...rows1.slice(1)])) &&
        !group(phrase, items(['id=X job=Q team=East', ...rows1.slice(1)])),
      'Ambiguous headers or multiple keys require review',
    )
    check(
      !group(phrase + ' then save it') &&
        !group(phrase + ' and explain why') &&
        !group(phrase + ' first by site'),
      'Do not truncate multi-part or explanatory requests to a grouping',
    )
    check(
      !group(phrase, items(['event=X team=East password=private', ...rows1.slice(1)])) &&
        !group(phrase, items(['event=X team=<tag>', ...rows1.slice(1)])),
      'Sensitive or malformed values never enter the grouped receipt',
    )
    check(
      !group(phrase, items(['missing', ...rows1.slice(1)])),
      'A missing grouping key is not an empty group',
    )
    const unusual = group(phrase, items(['event=X team=north', ...rows1.slice(1)]))
    check(
      unusual && !unusual.includes('Matching records'),
      'Distinct values keep their case and do not merge',
    )
  }

  {
    const q = 'hey which setting is wrong in main.py n notes.md n what value should it use?'
    const staticBody = () => {
      const b = viewEdit()
      b.messages[2].content = q
      return b
    }
    const present = staticBody()
    const review = step(present, { integrationIntent: cli.intent(q) }, reads)
    check(
      review.edit === false && !present.tools && present.messages[0].content.includes('static comparison'),
      'A completed static mismatch review distinguishes the actual value from the recommended one',
    )
    const noResult = staticBody()
    noResult.messages.pop()
    step(noResult, { integrationIntent: cli.intent(q) }, reads)
    check(
      !noResult.messages[0].content.includes('static comparison'),
      'A partial comparison cannot claim both files were read',
    )
    const longform = staticBody()
    const requested = q + ' explain why'
    step(longform, { integrationIntent: cli.intent(requested) }, reads)
    check(
      !longform.messages[0].content.includes('static comparison'),
      'A request for explanation stays open for analysis',
    )
  }
  const denied = body()
  denied.messages.push(result('rA', 'Access declined'))
  check(step(denied, requestPair, reads.slice(0, 1)).notice, 'Declined first read stops the batch')
  const sampleFile = 'brief.md',
    notePath = path.join(folder, sampleFile)
  fs.writeFileSync(notePath, '- First: 15\n- Next: 29\n')
  const directRequest = 'hey can u read brief.md again from disk and recap both dates'
  check(
    t.directRead(directRequest, folder) === sampleFile,
    'Resolve an explicit root file after unrelated conversation',
  )
  for (const q of [
    'do not read brief.md',
    'read brief.md and save an edited copy',
    'read brief.md and compare with work.md',
    'read brief.md if authorized',
    'read C:\\brief.md',
    'read brief.md then download more',
    'read brief.md without using tools',
    'read brief.md and check online',
    'read brief.md or X.md',
    'check ../brief.md',
  ])
    check(!t.directRead(q, folder), 'No automatic single-file shortcut · ' + q)
  const matchNote = (rows) => result('note', returned(rows).replace(pathTo, notePath))
  const both = matchNote(['- First: 15', '- Next: 29'])
  const quote = t.quoteRecord(directRequest, folder, sampleFile, both)
  check(quote.includes('15') && quote.includes('29'), 'Keep all labels and values in a short read-back')
  check(
    !t.quoteRecord(directRequest + ' but omit names', folder, sampleFile, both),
    'Filtered answers do not expose the full text',
  )
  check(
    !t.quoteRecord(directRequest, folder, sampleFile, matchNote(['- password: 123', '- Next: 29'])),
    'Sensitive text stays out of automatic quotations',
  )
  check(
    !t.quoteRecord(directRequest, folder, 'other.md', both),
    'A different read path cannot be used for verification',
  )
  check(
    !t.quoteRecord(directRequest, folder, sampleFile, matchNote(['- First: 15', '- Next: <script>'])),
    'No active markup in a literal read-back',
  )
  const empty = [result(4, 'No matches found')],
    queries = [operation(4, 'grep', {})]
  check(
    t.noEvidence(empty, queries, 'any evidence that this shipped?')?.includes('unknown'),
    'Empty searches cannot prove an event never happened',
  )
  check(
    !t.noEvidence([result(4, 'Found in report')], queries, 'is there evidence?'),
    'Positive evidence stays available to the model',
  )
  check(!t.noEvidence(empty, queries, 'find evidence then check online'), 'Multi-source follow-ups stay open')
  fs.unlinkSync(path.join(folder, files[0]))
  check(!resolveLabel(q), 'Renamed or missing candidates require fresh review')
  const many = body(),
    registry = many.tools
  check(
    t.prepareLocal(many, { read: 'X' }) &&
      many.tools.length === 1 &&
      many.tools[0].function.name === 'read' &&
      registry.length === 6,
    'Only the reader is offered for verification without mutating the catalog',
  )
  check(
    t.prepareLocal(many, { notice: 'Saved' }) && !many.tools && !many.tool_choice,
    'Local receipts omit all tool schemas',
  )
  assert.throws(() => t.prepareLocal(many, { read: 'X' }))
  check(
    !t.prepareLocal(body(), {}),
    'Ordinary tool use stays available, missing verification tools fail closed',
  )
  const request = turn(),
    payload = body()
  payload.messages.splice(1, 0, { role: 'user', content: 'The boiler of flat 9 is broken, Mr Reis pays 340 euro.' }, { role: 'user', content: '<p>Flat 7 pays 512 euro.</p>' })
  const long = body()
  long.messages[1].content = 'Finding of the inspection. '.repeat(320)
  check(!t.narrow(long, turn(), folder).note && long.tools && JSON.stringify(long.messages).includes(long.messages[1].content), 'A long talk is never cut for a note, the model saves it with all it knows')
  const n = t.narrow(payload, request, folder).note
  check(/340 euro.*512 euro/.test(JSON.stringify(payload.messages)), 'A note knows what the person said, a pasted page included')
  check(n.file === 'Summary-2.md', 'Generated name never overwrites an existing note')
  check(!s.prepare(body(), 'chat', n), 'No writes in Chat')
  check(
    s.prepare(payload, 'work', n) &&
      !payload.tools &&
      payload.response_format.json_schema.schema.properties.file_path.enum.includes(n.file),
    'Single structured proposal restricts new note path',
  )
  const respond = (file, content) =>
    s.result(
      {
        choices: [
          {
            finish_reason: 'stop',
            message: { content: JSON.stringify({ action: 'write', content, file_path: file }) },
          },
        ],
      },
      n,
    )
  assert.throws(() => respond('../out.md', 'answer'))
  check(!fs.existsSync(path.join(folder, n.file)), 'Reject a different destination before dispatch')
  const proposed = respond(n.file, 'Verified text\n')
  check(
    proposed.includes('"name":"write"') && !fs.existsSync(path.join(folder, n.file)),
    'Proposal does not itself change any files',
  )
  const frame = (name, content) => {
    const b = body()
    b.messages.push(
      {
        role: 'assistant',
        tool_calls: [{ id: 'x', function: { name, arguments: JSON.stringify({ file_path: n.file }) } }],
      },
      { role: 'tool', tool_call_id: 'x', content },
    )
    return b
  }
  const wrapped = (text) =>
    '<path>' + path.join(folder, n.file) + '</path><type>file</type><content>' + text + '</content>'
  check(
    t.narrow(frame('write', 'Denied'), request, folder).notice.includes('No verified result'),
    'Denial does not trigger read or retry',
  )
  check(
    t.narrow(frame('write', wrapped('Created file')), request, folder).read === n.file,
    'Successful create proposes one read of the same file',
  )
  n.readRequested = true
  const copied = path.join(folder, n.file)
  fs.writeFileSync(copied, 'Verified text\r\n')
  const read = () => t.narrow(frame('read', wrapped('1: Verified text')), request, folder)
  check(read().notice.startsWith('Saved and verified'), 'Text verification across Windows line endings')
  fs.writeFileSync(copied, 'Changed')
  check(!read().notice.startsWith('Saved and verified'), 'Content mutation prevents a success receipt')
  check(fs.readFileSync(target, 'utf8') === 'Original', 'Existing note remains unchanged')
  check(
    t
      .narrow(frame('read', wrapped('1: Verified text')), request, folder + '-other')
      .notice.includes('project changed'),
    'Changed workspace cancels verification',
  )
  console.log(count + ' workflow checks passed.')
}
bridge.scratch(run).catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
