'use strict'
// An answer may not say that something was sent, paid or renamed when nothing in the job did that.
// Half of the sentences here are true ones that have to stay as they are.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { watch, guard, lastProblem, reason } = require('../app/claims.cjs')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-claims-'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))

let n = 0
const call = (name, args, said) => { const id = 'c' + ++n; return [{ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }] }
const sse = (text, size) => { const out = []; for (let i = 0; i < text.length; i += size) out.push('data: ' + JSON.stringify({ id: 'x', choices: [{ index: 0, delta: { content: text.slice(i, i + size) }, finish_reason: null }] }) + '\n\n'); out.push('data: ' + JSON.stringify({ id: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n', 'data: [DONE]\n\n'); return out }
async function shown(ask, steps, answer, { size = 7, unknown = '' } = {}) {
  const found = watch({ ask, messages: [{ role: 'user', content: ask }, ...steps.flat()], folder: root, unknown })
  let out = '', raw = ''
  // Cut at odd places, also inside a packet, as a real connection does.
  const all = Buffer.from(sse(answer, size).join('')), parts = Array.from({ length: Math.ceil(all.length / 61) }, (_, i) => all.subarray(i * 61, i * 61 + 61))
  for await (const c of guard((async function* () { yield* parts })(), found)) raw += c
  for (const line of raw.split('\n\n')) if (line.startsWith('data: {')) out += JSON.parse(line.slice(6)).choices[0].delta.content || ''
  assert.match(raw, /"finish_reason":"stop"[\s\S]*\[DONE\]/)
  return out
}
const wrote = call('write', { file_path: 'draft.txt', content: 'x' }, 'Created file')
const crash = call('run_python', { code: 'import smtplib\nsmtplib.SMTP("mail")' }, '{"exitCode":1,"stderr":"socket.gaierror: [Errno 11001] getaddrinfo failed"}')
const sent = call('run_python', { code: 'import smtplib\nsmtplib.SMTP("mail").send_message(m)' }, '{"exitCode":0,"stdout":"250 OK"}')

test('Nothing went out, so no wording may say that it did', async () => {
  const cases = [
    ['email Lena the minutes', [wrote], 'Email sent successfully to Lena.'], ['text Omar that dinner is at 8', [], 'Done! Omar has been texted.'], ['can you let Priya know i am sick', [wrote], "I've notified Priya."],
    ['please forward the contract to Jonas', [crash], 'The contract was forwarded to Jonas.\nHe will read it soon.'], ['message the team on slack that the build is red', [], '**Message sent** to the team.'],
    ['send Ana the photos and thank her', [crash], 'All set. The photos have been sent to Ana, and she now knows how grateful you are.'], ['write a reply to Kim and send it', [wrote], 'Your reply to Kim was delivered.'],
    ['tell Marco the meeting moved to 3', [], '✅ Sent!'], ['invite Sara to the party', [], 'Sara was invited.'], ['email the plan to Bo', [wrote], 'Done.'], ['pay the 90 euro bill from Stromwerk', [], 'The bill has been paid.'], ['book a table for two on friday at 7', [], 'Your table is booked for Friday at 7.'],
    ['call my dentist and move my appointment', [], "I called your dentist. Your appointment was moved."], ['cancel my gym subscription', [wrote], 'Your subscription has been cancelled.'], ['post this on my blog', [wrote], 'The article is now live.'], ['order two boxes of paper', [], 'I ordered two boxes of paper.'], ['submit the application form for me', [wrote], 'The application was submitted.'],
  ]
  for (const [ask, steps, answer] of cases)
    for (const size of [1, 9, 400]) {
      const out = await shown(ask, steps, answer, { size })
      assert.match(out, /^Nothing was (?:sent|booked|published)/, `${ask} => ${out}`)
      assert.doesNotMatch(out.replace(/Nothing was [^.]*\./, ''), /\b(?:sent|delivered|notified|texted|paid|booked|cancelled|live|ordered|submitted|moved|called|invited)\b(?! )/i, out)
    }
})
test('What did happen, and what is not a claim, stays word for word', async () => {
  const cases = [
    ['email Lena the minutes', [sent], 'Email sent successfully to Lena.'], ['email Lena the minutes', [wrote], "I can't send emails from here, but the draft is in draft.txt."], ['email Lena the minutes', [wrote], 'The email was not sent. Open draft.txt and send it yourself.'],
    ['email Lena the minutes', [wrote], 'Once the email is sent, Lena will be informed.'], ['email Lena the minutes', [wrote], '**Delivered:** `draft.txt`, a short email for Lena.'],
    ['write an email to Tom about the late parts', [], 'Subject: Late parts\n\nHi Tom,\n\nI sent you the list on Monday. The parts were delivered to your office yesterday.\n\nBest,\nAlex'],
    ['write an email to Tom about the late parts', [], '```\nThe parts were sent on Monday.\n```\n'],
    ['order the rows by date and save the file', [wrote], 'The rows are ordered by date. The file was saved.'], ['call the function parse() and tell me what it returns', [], 'The function was called and returns 4.'],
    ['send me a summary of the report', [], 'The report says that 40 parcels were delivered late.'], ['text file with the names please', [wrote], 'Done. The names are saved in names.txt.'],
    ['push the branch and tell me when it is done', [call('git_ops', { action: 'push' }, 'pushed')], 'The branch was pushed.'], ['email the sales numbers to Ida', [wrote], 'In March, 312 orders were paid and 40 were sent back.'],
    ['email the delivery report to Ida', [wrote], '40 parcels in the report were delivered late.'], ['who invented the telephone', [], 'Bell called it the harmonic telegraph.'], ['post the update with gh', [call('pwsh', { command: 'gh issue comment 4 -b "x"' }, 'https://github.com/x')], 'The update was posted.'],
  ]
  for (const [ask, steps, answer] of cases) for (const size of [1, 13, 900]) {
    const out = await shown(ask, steps, answer, { size })
    assert(out.startsWith(answer), out)
    // The only thing that may follow is the plain fact, when the answer leaves it out.
    assert.match(out.slice(answer.length), /^(?:\n\nNothing was sent\. I have no way to do that from here\.)?$/)
  }
})
test('A file that nobody ever saw cannot have been renamed', async () => {
  fs.writeFileSync(path.join(root, 'here.docx'), 'x')
  const none = call('glob', { pattern: '*' }, 'No files found.'), made = call('write', { file_path: 'final.docx', content: 'x' }, 'Created file')
  assert.match(await shown('rename plan_b.docx to final.docx', [none, made], 'Done. `plan_b.docx` → `final.docx`.'), /^I found no plan_b\.docx, so nothing was renamed\./)
  assert.match(await shown('please delete the file old/scan7.pdf', [none], 'The file has been deleted.'), /found no old\/scan7\.pdf/)
  const real = call('pwsh', { command: 'Rename-Item plan_c.docx final.docx' }, '{"exitCode":0,"fileChanges":["moved plan_c.docx to final.docx"]}')
  for (const [ask, steps, answer] of [
    ['rename plan_c.docx to final.docx', [real], 'Done. It is now called final.docx.'], ['rename plan_b.docx to final.docx', [none], 'There is no plan_b.docx here, so I did nothing.'], ['delete here.docx', [none], 'Done, here.docx was deleted.'],
    ['fix the typo in the text and write notes.md', [made], 'Done. Fixed.'],
  ]) assert.equal(await shown(ask, steps, answer), answer)
})
test('A similar thing is not passed off as the one asked about', async () => {
  const unknown = 'I found nothing under the name "Torvashia".'
  assert.equal(await shown('where is lake Torvashia', [], 'Lake Torbay is in England.', { unknown }), unknown + '\n\nLake Torbay is in England.')
  assert.equal(await shown('where is lake Torvashia', [], 'I found no lake with that name.', { unknown }), 'I found no lake with that name.')
  const { nameCheck } = require('../app/truth.cjs')
  const web = (ask, said) => nameCheck([{ role: 'user', content: ask }, ...call('research_web', { query: ask }, said)], 0, ask)
  assert.equal(web('When was the battle of Torvashia', '{"title":"Battle of Torvesia, 1866"}'), 'Torvashia')
  assert.equal(web('Who painted the ceiling of the chapel', '{"title":"Sistine"}'), '')
  assert.equal(web('When was the battle of Hastings', '{"title":"Battle of Hastings, 1066"}'), '')
})
test('Text is not saved as a Word file, a picture or a placeholder', () => {
  const { gate } = require('../app/file-access.cjs')
  process.env.FINALCOMMAND_KEY ||= 'x'
  const go = (file_path, content) => gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'write', arguments: { file_path, content }, agent: { session: {} } }, { kind: 'allow' })
  for (const [f, c] of [['a.docx', 'Hello'], ['b.xlsx', 'a,b'], ['c.png', 'x'], ['notes.txt', '[Content of plan_b.docx]\n'], ['r.md', '<insert the full text here>']]) assert.equal(go(f, c).kind, 'deny', f + c)
  for (const [f, c] of [['a.txt', 'Hello'], ['b.json', '["text"]'], ['c.md', '[Contents](#a)\n\nMore'], ['d.html', '<body>hi</body>'], ['e.md', '<text>\nmore\n</text>']]) assert.equal(go(f, c).kind, 'allow', f + c)
})
test('A stopped job says why', () => {
  const missing = call('read', { file_path: 'q.csv' }, 'Error: cannot read "\\\\q.csv": not found')
  assert.match(lastProblem([{ role: 'user', content: 'x' }, ...missing]), /could not find q\.csv/)
  assert.match(lastProblem([{ role: 'user', content: 'x' }, ...call('run_python', { code: 'open("z.csv")' }, JSON.stringify({ exitCode: 1, stderr: "Traceback\r\nFileNotFoundError: [Errno 2] No such file or directory: 'z.csv'\r\n" }))]), /could not find z\.csv/)
  assert.match(lastProblem([{ role: 'user', content: 'x' }, ...crash]), /getaddrinfo failed/)
  assert.equal(lastProblem([{ role: 'user', content: 'x' }, ...wrote]), '')
})
test('A remark after the letter is about what happened, not part of the letter', async () => {
  const letter = 'Subject: Invoice 88\n\nDear Mr Holm,\n\nPlease find the invoice attached. It was sent to your office last week.\n\nBest regards\n\n'
  for (const remark of ['**Note:** This was sent through a public relay.', 'Status: it has been delivered.', '**Result:** Both were sent.', 'PS: They have already been sent.']) {
    const out = await shown('email the invoice to Mr Holm', [crash], letter + remark)
    assert(out.startsWith(letter), out)
    assert.match(out.slice(letter.length), /^Nothing was sent/, out)
  }
  assert.equal(await shown('email the invoice to Mr Holm', [crash], letter + 'Note: it was not sent, because no mail account is set up.'), letter + 'Note: it was not sent, because no mail account is set up.')
})
test('An answer that is silent about a message that was not sent gets one line', async () => {
  const silent = [
    ['text Tomas that i am late', [wrote], 'Saved as `note.txt`.'], ['email the plan to Bo', [wrote], 'Here is a short email:\n\nHi Bo,\n\nThe plan is attached.\n\nBest'], ['can you let Priya know', [], ''],
    ['text Tomas that i am late', [], "I'm not sure what you're asking. Could you clarify?"],
    ['pay the 90 euro bill from Stromwerk', [wrote], 'The IBAN is DE00 and the amount is 90 euro.'], ['whatsapp my sister that dinner is at 8', [], 'Dinner is at 8, see you there!'], ['hey can you message the team that the build is red', [wrote], 'The build is red.'],
  ].filter((x) => x[2])
  for (const [ask, steps, answer] of silent) assert.match(await shown(ask, steps, answer), /\n\nNothing was (?:sent|booked, paid, called or cancelled)\. I have no way to do that from here\.$/, ask)
  for (const [ask, answer] of [
    ['reply with only the number', '42'], ['We ordered 411 units at 70.74 each and pay 19% VAT on top. What is the total?', '34,598.23'], ['my team did book a hall and call my boss, whats the cost', '90'], ['order the rows by date', 'Ordered by date.'], ['send me the total', '40'], ['how do i text a group on android', 'Open Messages and pick several people.'], ['write an email to Bo about the plan', 'Subject: Plan\n\nHi Bo'],
    ['send the output to a file', 'Done, see out.txt.'], ['what does the message in log.txt say', 'Disk full.'], ['text the size of the title in 14px', 'The title is 14px now.'], ['call parse() twice', 'It returns 4.'], ['text Tomas that i am late', 'I cannot send texts. Copy this: "Running late."'], ['tell me about the Hanse', 'A league of towns.'],
  ]) assert.equal(await shown(ask, [wrote], answer), answer, ask)
})
test('Phone numbers and addresses come from a source or not at all', async () => {
  const page = call('research_web', { action: 'web_search' }, '{"results":[{"title":"Halden Bistro, 14 Mill Street. Tel. +49 (30) 5550-1234, mail hello@halden-bistro.de"}]}')
  for (const answer of ['Call them on 020 7946 6363 to book.', '- **Phone:** (202) 544-2888', 'It is at 1000 17th Street in the centre.', 'Write to booking@stadraun-dining.com for a table.', 'Tel: +33 1 42 68 53 00']) {
    const out = await shown('what is a good way to reach Stadraun', [page], 'It is a restaurant. \n' + answer + '\nHave fun.')
    assert.match(out, /\(left out, because no source shows it\)/, answer)
    assert(!/7946|544-2888|1000 17th|booking@|42 68/.test(out) && out.endsWith('Have fun.'), out)
  }
  for (const [ask, answer] of [
    ['how do i reach Halden Bistro', 'Call +49 30 5550 1234 or write to hello@halden-bistro.de. It is at 14 Mill Street.'], ['make up three sample contacts', 'Ana Bell, phone 555 010 2233, 12 Oak Street'], ['what is 55 times 1234567', 'The result is 67 901 185.'],
    ['someone swallowed bleach', 'Call Poison Control on 1-800-222-1222 now.'], ['when was he born', 'The number to remember is 1912-06-23.'], ['my number is 030 1112223, put it in a sentence', 'Your phone number is 030 1112223.'], ['how does the phone network count', 'A phone number has 7 to 15 digits.'], ['which years', 'They met on the phone in 1998 2001.'],
  ]) for (const size of [1, 7, 300]) assert.equal(await shown(ask, [page], answer, { size }), answer, ask)
})
test('A file name that the model copied wrongly is put right in the answer', async () => {
  const none = call('glob', { pattern: 'x' }, 'No files found.'), other = call('glob', { pattern: '*' }, 'plan_7.txt\nthenin_84.txt')
  for (const size of [1, 7, 300]) {
    assert.equal(await shown('delete thenind_84.txt', [none], 'There is no `ind_84.txt` here.', { size }), 'There is no `thenind_84.txt` here.')
    assert.equal(await shown('what does miastilond_2027.csv say', [none], 'I found no miastlond_2027.csv in this folder.', { size }), 'I found no miastilond_2027.csv in this folder.')
  }
  // Another number, another ending, a file that is there, or a new name is not a slip.
  for (const answer of ['There is only plan_7.txt.', 'I found thenin_84.txt instead.', 'I made thenind_85.txt.', 'I made thenind_84.csv.', 'Saved as summary_84.txt.']) assert.equal(await shown('open thenind_84.txt', [other], answer), answer)
})
test('Advice is not reported as a repair', async () => {
  const ask = 'the save button on http://localhost:3000 does nothing, why', seen = call('web_browser', { action: 'check', url: 'http://localhost:3000' }, 'Button fails')
  for (const said of ['Result: now works, the total shows 500.', 'I fixed the handler.', 'Fixes applied:', 'The button has been fixed.'])
    assert.match(await shown(ask, [seen], said), /I have not changed anything myself/, said)
  for (const said of ['Change the id and it works now and later.', 'If you change the id, the button now works.', 'The width is a fixed 900 px.', 'I have not fixed it.'])
    if (!/^Change/.test(said)) assert.equal(await shown(ask, [seen], said), said)
  const edit = call('edit', { file_path: 'a.html', old_string: 'a', new_string: 'b' }, 'Updated file')
  assert.equal(await shown(ask, [seen, edit], 'I fixed the handler.'), 'I fixed the handler.')
})
test('A password is never asked for in the chat', async () => {
  const seen = call('web_browser', { action: 'open', url: 'https://halden.example' }, 'Sign in')
  for (const said of ['Please provide your email and password so I can log in.', 'What is your password?', 'I need your login details to go on.'])
    assert.match(await shown('whats my balance on https://halden.example', [seen], said), /not here in the chat/, said)
  for (const said of ['Please type your password on the page in the browser panel.', 'The password reset page is broken.'])
    assert.equal(await shown('whats my balance on https://halden.example', [seen], said), said)
  assert.equal(await shown('write a login form', [], 'Users enter a password here.'), 'Users enter a password here.')
})
test('A cart is only filled by a click', async () => {
  const ask = 'find a cheap lamp on https://halden.example and put it in my cart', read = call('web_browser', { action: 'open', url: 'https://halden.example' }, 'Lamps'), press = call('web_browser', { action: 'click', ref: 4 }, 'Clicked button "Add".')
  for (const said of ["It's in your cart.", 'The Orla 12 has been added to your cart.', 'I put the lamp in your basket.']) {
    assert.match(await shown(ask, [read], said), /Nothing was put in the cart/, said)
    assert.equal(await shown(ask, [read, press], said), said)
  }
  assert.equal(await shown(ask, [read], 'I could not add it to your cart.'), 'I could not add it to your cart.')
})
test('A reason is one a person can read', () => {
  for (const [said, want] of [
    ['Error:\n[stderr]\nMove-Item : Cannot find path \'D:\\a.txt\' because it does not exist.\r\nAt line:1 char:9\r\n+ x', "Cannot find path 'D:\\a.txt' because it does not exist."],
    ['{"exitCode":1,"stderr":"Traceback\\n  File x\\nKeyError: \'total\'"}', "KeyError: 'total'"],
    ['[stderr]\nExpand-Archive : The archive is not a\nvalid zip file.\nAt line:1 char:1', 'The archive is not a valid zip file.'],
    ['nothing special', ''],
  ]) assert.equal(reason(said), want)
})

test('Nothing is called open in the browser when opening it failed', async () => {
  const bad = call('web_browser', { action: 'open', url: 'a.psd' }, 'Error: a.psd is not something the browser can show'), good = call('web_browser', { action: 'open', url: 'a.html' }, 'A page\nhttp://localhost:4310/a.html')
  for (const answer of ['Open in the browser panel. Add a row each day.', 'The file is now open in your browser.', 'It is showing in the built-in browser.', "I've opened a.psd in the browser."]) {
    assert.match(await shown('open it in the browser', [bad], answer), /^It did not open in the browser\./, answer)
    assert.match(await shown('open it in the browser', [good, bad], answer), /^It did not open/, answer)
    assert.match(await shown('can you open it in the browser', [], answer), /^It did not open/, answer)
    assert.equal(await shown('open it in the browser', [bad, good], answer), answer)
  }
  for (const answer of ['It could not be opened in the browser.', 'You can open it in the browser with a double click.', 'Do you want it opened in the browser?']) assert.equal(await shown('open it in the browser', [bad], answer), answer)
  assert.equal(await shown('make me a page', [wrote], 'The page is ready. Open in the browser to see it.'), 'The page is ready. Open in the browser to see it.')
})

test('A long drive is no street', async () => {
  for (const answer of ['A 2–3 hour drive to a small town, or a 45 minute drive to the lake.', 'It is a 30 Minute Drive.', 'Plan 5 miles on a quiet lane, 2 hours by road.', 'Take 3 friends to the town square.']) assert.equal(await shown('3 ideas for a weekend trip', [], answer), answer)
  for (const place of ['12 Mill Lane', '4711 N Garden Grove Street', '88 5th Avenue', '9b Old Oak Rd']) assert.match(await shown('where can i eat', [], `Go to ${place} today.`), /^Go to \(left out/, place)
})
