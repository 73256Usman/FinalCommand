'use strict'
// The issues of 23 and 24 December 2026 (91 to 110, 114 to 117 and 119 to 126), each checked with what its report shows and with what must stay as it was.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), python = path.join(root, 'runtime', 'python', 'python.exe')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-issues-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home')
for (const d of [dir, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
process.env.FINALCOMMAND_KEY = 'test'
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 400))) }
const put = (f, data) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p }
let ids = 0
const step = (name, args, said) => { const id = 'c' + ++ids; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }] }
const user = (content) => ({ role: 'user', content }), reminder = { role: 'user', content: [{ type: 'text', text: '<system-reminder>Time sampled 12:00</system-reminder>' }] }
const read = (f, body) => step('read', { file_path: f }, `<path>${f}</path>\n<type>file</type>\n<content>\n${body.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}\n(End of file - total ${body.split('\n').length} lines)\n</content>`)
const binary = (f) => step('read', { file_path: f }, `Error: cannot read "${f}": binary file`), ran = (out, code = 'print(1)') => step('run_python', { code }, JSON.stringify({ exitCode: 0, stdout: out, stderr: '' }))
const turn = (more) => ({ ids: new Set(), at: Date.now() - 5000, ...more })
const note = (messages, t = turn()) => { const c = app('step-notes.cjs').annotate(messages, t, dir).at(-1).content; return typeof c === 'string' ? c : c.map((p) => p.text).join('') }
const final = app('final-check.cjs'), notice = (messages, said, t = turn()) => final.notice(messages, dir, said, t)
const stream = async (guard, said, ask) => { let all = ''; for await (const c of guard((async function* () { yield 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: said } }] }) + '\n\ndata: [DONE]\n\n' })(), [user(ask)])) all += c; return [...all.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices[0].delta.content || '').join('') }

async function run() {
  // 110, 95, 97: a file that read cannot open says how to go on.
  put('ps_audit.log', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('EventID=4104 Host=FIN-PC-12\n', 'utf16le')]))
  put('capture.pcap', Buffer.from([0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0, 0, 0])); put('sim.txt', 'MARKER=SIM\n'); put('talk.wav', 'RIFF\0\0')
  check(/UTF-16/.test(note([user('read ps_audit.log'), ...binary('ps_audit.log')])), '110: a log in UTF-16 is called one')
  check(/pcap_investigate/.test(note([user('look at capture.pcap'), ...binary('capture.pcap')])), '95: network traffic names its tool')
  check(/transcribe_audio/.test(note([user('listen to talk.wav'), ...binary('talk.wav')])), '97: a recording names its tool')
  // 95: numbers about a file that nobody could read.
  const traffic = 'Look inside capture.pcap and also inspect sim.txt. Summarize the network traffic and the marker.', tale = '**capture.pcap**: 127 flows, 104 beacons to port 443.\n\n**sim.txt**: MARKER=SIM'
  const blind = [user(traffic), ...binary('capture.pcap'), ...read('sim.txt', 'MARKER=SIM')]
  check(/capture\.pcap could not be read/.test(notice(blind, tale)), '95: the person is told', notice(blind, tale))
  check(/^Not done yet[\s\S]*pcap_investigate/.test(final.question(blind, dir, turn(), tale)), '95: the model is sent back', final.question(blind, dir, turn(), tale))
  check(!/could not be read/.test(notice([...blind, ...step('sec_lab', { action: 'pcap_investigate', file: 'capture.pcap' }, '{"packets":41}')], tale)), '95: not once another tool has read it')
  check(!/could not be read/.test(notice(blind, 'I could not open capture.pcap, it has 10 bytes.')), '95: nor when the answer says so itself')

  // 109: no dash at all where the person wants none.
  const { guard, clean } = app('dashes.cjs'), ban = 'Strictly do not use any em dashes (—) or en dashes (–) anywhere in your answer.'
  for (const [said, want] of [['$260 for 1–2 people, $420 for 3–4 people.', '$260 for 1-2 people, $420 for 3-4 people.'], ['Open Mon–Fri, pages 3 – 4 — daily.', 'Open Mon-Fri, pages 3 - 4, daily.'], ['It was –5 degrees.', 'It was -5 degrees.'], ['Run `a – b` now.', 'Run `a – b` now.']]) { const got = await stream(guard, said, ban); check(got === want, '109: ' + said, got) }
  for (const ask of ['How much is it?', 'Use en dashes, not hyphens.', 'No em dashes please.']) check((await stream(guard, 'For 1–2 people', ask)) === 'For 1–2 people', '109: a range stays with "' + ask + '"')
  check(clean('For 1–2 people') === 'For 1–2 people', '109: also without a request')

  // 108: a file that was asked for and never made, after steps that only read.
  const book = 'Join orders.parquet with targets.sqlite and save a styled workbook bi/cohort.xlsx with live SUM formulas.', looked = [user(book), reminder, ...read('orders.parquet', 'a,b')]
  check(/bi\/cohort\.xlsx does not exist/.test(notice(looked, 'West leads.')), '108: the end check says it', notice(looked, 'West leads.'))
  for (const [said, t] of [['Which region do you mean?', turn()], ['I did not make cohort.xlsx.', turn()], ['West leads.', turn({ userDenied: true })]]) check(!/does not exist/.test(notice(looked, said, t)), '108: but not after ' + said)
  const intel = app('harness-intel.cjs')
  check(/cohort/.test(intel.verifyTurnClaims(turn(), looked, 'West leads.', dir)) && !intel.verifyTurnClaims(turn(), looked, 'West leads.', dir, 'bi/cohort.xlsx does not exist'), '108: a reminder is not taken for the request, and nothing is said twice')
  const packets = [{ delta: { content: '<tool_call>{"name"' } }, { delta: {}, finish_reason: 'stop' }].map((c) => Buffer.from('data: ' + JSON.stringify({ id: 'x', choices: [{ index: 0, ...c }] }) + '\n\n'))
  let second = ''
  for await (const x of app('tool-gate.cjs').gate((async function* () { yield* packets; yield Buffer.from('data: [DONE]\n\n') })(), { tools: [], current: () => true, rescue: async () => ({ text: 'West leads.' }), truthVerify: (s) => (s === 'West leads.' ? ' CHECKED' : '') })) second += x
  check(/West leads\. CHECKED/.test(second), '108: an answer of the second try is checked too', second)

  // 107: parts of a text are no order to send something.
  const claims = app('claims.cjs'), watched = (ask) => (claims.watch({ ask, messages: [user(ask), ...step('write', { file_path: 'a.txt', content: 'x' }, 'Created file')], folder: dir })?.rules || []).some((r) => r.test('Done.', false))
  for (const ask of ['Create redacted copies with all SSNs, email addresses, and phone numbers masked out.', 'Extract hosts, email headers and dates from case.txt', 'List the users and email domains in x.txt', 'Mask names, order numbers and call logs in x.txt', 'Sort it and email addresses to a new file']) check(!watched(ask), '107: ' + ask)
  for (const ask of ['Fix the typo and email Bo the file', 'Write it, then mail the report to Anna', 'Sort it and email addresses.csv to Anna', 'Zip them and email logs to Bo', 'Look it up and phone Anna']) check(watched(ask), '107: still an order: ' + ask)

  // 93: the reason of an error in words.
  const refusal = JSON.stringify({ exitCode: 1, stdout: '', stderr: 'Nothing was changed. This script reads C:\\x\\regional.csv, which is not open to it, and the user has to allow that. Send it once more.' })
  const banner = notice([user('Add up regional.csv'), ...step('run_python', { code: 'print(1)' }, refusal)], 'The total is $67,930.')
  check(/Not confirmed:.*Nothing was changed\. This script reads/.test(banner) && !/[{}]/.test(banner), '93: no bare bracket', banner)
  check(/ValueError: bad "thing"|ValueError: bad/.test(claims.reason(JSON.stringify({ exitCode: 1, stderr: 'Traceback (most recent call last):\r\n  File "a.py", line 1\r\nValueError: bad value\r\n' }))), '93: a real error keeps its line')
  // 93: a script may read the one file outside that the person has just opened, and nothing beside it.
  const outside = path.join(temp, 'outside'); fs.mkdirSync(outside)
  for (const f of ['sales.csv', 'other.csv', 'password.txt']) fs.writeFileSync(path.join(outside, f), 'a\n5\n')
  const access = app('file-access.cjs'), exec = (f) => ({ name: 'read', arguments: { file_path: path.join(outside, f) }, agent: { session: { id: 'chat1', header: { cwd: dir, createdAt: Date.now() } } } })
  const quiet = (f, chat = 'chat1') => app('local-tools.cjs').runPython({ code: `print(open(${JSON.stringify(path.join(outside, f))}).read())`, root: dir, cwd: dir, quiet: true, chat })
  check((await quiet('sales.csv')).exitCode === 1, '93: before a yes it is not open')
  for (const f of ['sales.csv', 'password.txt']) { const e = exec(f), gate = access.gate({ get: () => ({ current: () => 'ask' }) }, e, { kind: 'allow' }); check(gate.kind === 'ask', '93: a file outside is asked for', gate); access.allow(e) }
  const [after, beside, elsewhere, secret] = await Promise.all([quiet('sales.csv'), quiet('other.csv'), quiet('sales.csv', 'chat2'), quiet('password.txt')])
  check(after.exitCode === 0 && /5/.test(after.stdout), '93: after the yes it is', after)
  check(beside.exitCode === 1 && elsewhere.exitCode === 1 && secret.exitCode === 1, '93: not the file beside it, not another chat, and no passwords')

  // 101: the old value of "from 480000 to 525000" is gone on purpose.
  const sheet = [{ rows: new Map([[1, new Map([['B', { v: 525000 }]])], [2, new Map([['B', { v: 88254.86 }]])]]) }], given = app('given.cjs')
  check(!given.missing(sheet, 'Change Q4_Revenue_USD from 480000 to 525000, add a row "NPV at 10%" and verify the values (at 8% and 10%).') && !/480000/.test(given.hint(sheet, 'Change it from 480000 to 525000, then 11, 12, 13 and 14')), '101: it is not missed')
  check(/2\.5/.test(given.missing(sheet, '24 muffins at 2.50, 18 brownies at 3, 30 cookies at 1.20, costs 38')), '101: numbers of a new table still are')

  // 100: detection rules and the programs that the app brings along.
  const rule = 'title: Burst\nlogsource:\n  service: security\ndetection:\n  selection:\n    EventID:\n      - 4625\n      - 4771\n  condition: selection\n', save = (f, content) => note([user('Write ' + f), ...read('auth.jsonl', '{"event":"LOGIN_FAILED"}'), ...step('write', { file_path: f, content }, 'Created file')])
  check(!/4625|4771/.test(save('burst.yml', rule)) && /91234/.test(save('plan.yml', 'revenue: 91234\n')), '100: event ids of a rule are no made up numbers, those of another file are')
  check(/yara64/.test(note([user('test it'), ...step('run_python', { code: 'import yara' }, JSON.stringify({ exitCode: 1, stderr: "ModuleNotFoundError: No module named 'yara'" }))])) && /"gitleaks"/.test(note([user('scan'), ...step('pwsh', { command: 'gitleaks detect' }, "gitleaks : The term 'gitleaks' is not recognized as the name of a cmdlet")])), '100: they are named')
  check(!/sec_cli/.test(note([user('x'), ...step('run_python', { code: 'import foo' }, JSON.stringify({ exitCode: 1, stderr: "No module named 'foo'" }))])), '100: others are not')
  const code = 'import subprocess\nresult = subprocess.run(\n    ["yara", rule, name], capture_output=True)', gone = JSON.stringify({ exitCode: 1, stderr: 'FileNotFoundError: [WinError 2] The system cannot find the file specified' })
  check(/tool "yara64"/.test(note([user('test it'), ...step('run_python', { code }, gone)])) && !/sec_cli/.test(note([user('x'), ...step('run_python', { code: code.replace('"yara"', '"foo"') }, gone)])), '100: also when a script starts it')
  check(/tool "yara64"/.test(note([user('Write a.yar'), ...step('write', { file_path: 'a.yar', content: 'rule a { condition: true }' }, 'Created file')])), '100: a new rule is tried with YARA itself')
  check(!/20261222|4625/.test(save('other.yml', 'title: x\nid: 20261222-soc\nlogsource:\n  service: security\nfilter:\n  EventID:\n    - 4625\ncondition: x\n')), '100: a rule with a missing heading is one as well')

  // 103: numbers typed into a new workbook, and formulas that were asked for.
  put('ops.sqlite', 'x')
  const kpi = 'Report the total value of unapproved transactions in ops.sqlite and save a workbook kpi.xlsx with live SUM formulas.', source = read('ops.sqlite', 'tx | amount\n1 | 523.25\n2 | 596.5')
  const built = (rows) => step('doc_analytics', { action: 'build_spreadsheet', outputPath: 'kpi.xlsx', sheets: [{ name: 'F', headers: ['Metric', 'Value'], rows }] }, JSON.stringify({ created: path.join(dir, 'kpi.xlsx'), nowHolds: rows.flat().join(' ') }))
  const t103 = turn(), made = note([user(kpi), ...source, ...built([['Total', 2450], ['Revenue', 1687500], ['Peak', 1250]])], t103)
  check(/Made up: 2450, 1687500, 1250/.test(made) && t103.loose.has(1687500) && !t103.numbers.has(1687500), '103: they are called made up, also after the report of the tool', made)
  check(!/Made up|Not proven/.test(note([user(kpi), ...source, ...built([['a', 523.25], ['b', 596.5], ['Sum', '=SUM(B2:B3)']])])), '103: values of the source and formulas are fine')
  const file = put('typed.xlsx', ''), make = spawnSync(python, ['-c', 'import openpyxl,sys\nw=openpyxl.Workbook();s=w.active\nfor r in [["Metric","Value"],["Total",2450],["Peak",1250]]: s.append(r)\nw.save(sys.argv[1])', file], { encoding: 'utf8' })
  const { defects } = app('defects.cjs')
  check(make.status === 0 && /holds no formula/.test(defects(file, { about: kpi }).join()) && !/formula/.test(defects(file, { about: 'Save the total as typed.xlsx without formulas' }).join()), '103: a workbook without the wanted formulas', [make.stderr, defects(file, { about: kpi })])

  // 102: a repair that only ran in a script of its own.
  put('billing/rounding.py', 'def cents(v):\n    return round(v, 2)\n')
  const bugs = 'Our package in billing/ is producing wrong invoices. Find and fix the bugs across the package files without changing the function signature, and verify the fix with a quick check.', tried = [user(bugs), ...read('billing/rounding.py', 'def cents(v):\n    return round(v, 2)'), ...ran('7.43')], told = '**Bug 1:** half up.\n\nFixed. Verified: 7.43'
  check(/^No file was changed[\s\S]*billing\/rounding\.py contains/.test(final.question(tried, dir, turn(), told)), '102: the model is sent back with the files', final.question(tried, dir, turn(), told))
  check(/no file was changed/.test(notice(tried, told)) && !/no file was changed/.test(notice(tried, 'I have not fixed it yet.')), '102: the person is told', notice(tried, told))
  check(!/no file was changed/i.test(notice([...tried, ...step('edit', { file_path: 'billing/rounding.py', old_string: 'a', new_string: 'b' }, 'The file has been updated')], told)) && !final.question([user('Explain the bugs in billing/ and how to fix them'), ...tried.slice(1)], dir, turn(), told), '102: not after an edit, and not when only an explanation was wanted')

  // 96: the Word file is older than the text it was made from.
  const word = [user('Save a report as rep.docx.'), ...step('write', { file_path: 'rep.md', content: '# R' }, 'Created file'), ...step('doc_analytics', { action: 'convert_doc', file: 'rep.md', outputPath: 'rep.docx' }, JSON.stringify({ converted: path.join(dir, 'rep.docx') }))]
  check(/rep\.docx was made from rep\.md before this change/.test(note([...word, ...step('edit', { file_path: 'rep.md', old_string: 'R', new_string: 'S' }, 'updated')])) && !/was made from/.test(note([...word, ...step('edit', { file_path: 'other.md', old_string: 'R', new_string: 'S' }, 'updated')])), '96: a later correction says so')
  const system = [{ role: 'system', content: '' }]; app('replies.cjs').style(system, 'standard', 'work'); check(/saved to a file is not repeated/.test(system[0].content), '96: a saved report is not pasted into the answer')

  // 91: the checksum of an attachment.
  const attached = 'BENIGN\nID=8412.\n', mail = put('phish.eml', ['Received: from relay.invalid ([203.0.113.55]) by mx1.test; Mon, 14 Sep 2026 09:12:04 +0000', 'Authentication-Results: mx1.test; spf=fail; dkim=none; dmarc=fail', 'From: a@verify.invalid', 'Reply-To: b@drop.test', 'To: c@test', 'Subject: Hi', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="B"', '', '--B', 'Content-Type: text/html', '', '<a href="https://real.invalid/x">https://sso.test/</a>', '--B', 'Content-Type: text/plain; name="F.txt"', 'Content-Disposition: attachment; filename="F.txt"', 'Content-Transfer-Encoding: base64', '', Buffer.from(attached).toString('base64'), '--B--', ''].join('\r\n'))
  const seen = spawnSync(python, ['-X', 'utf8', '-c', 'import sys\nsys.path.insert(0,sys.argv[1])\nimport document_kinds as d\nprint(d.mail(sys.argv[2]))', path.join(root, 'app'), mail], { encoding: 'utf8' })
  for (const x of ['203.0.113.55', 'dmarc=fail', 'real.invalid', require('node:crypto').createHash('sha256').update(attached).digest('hex')]) check(seen.stdout.includes(x), '91: the mail shows ' + x, seen.stderr)

  const mails = (n) => { const box = put('box.mbox', Array.from({ length: n }, () => 'From a@verify.invalid Mon Sep 14 09:12:04 2026\n' + fs.readFileSync(mail, 'utf8').replace(/\r/g, '') + '\n').join('')); const r = spawnSync(python, ['-X', 'utf8', '-c', 'import sys\nsys.path.insert(0,sys.argv[1])\nimport document_kinds as d\nprint("\\n".join(t for _, t in d.mails(sys.argv[2])))', path.join(root, 'app'), box], { encoding: 'utf8' }); return r.stdout + r.stderr }
  const few = mails(2), many = mails(40)
  check(few.split('203.0.113.55').length === 3 && few.split('dmarc=fail').length === 3 && /SHA-256: F\.txt/.test(few), '91: so does each mail of a small archive', few)
  check(!many.includes('dmarc=fail') && many.split('Subject: Hi').length === 41, '91: a large one keeps the short form', many.slice(0, 300))

  // 105: columns under their usual names.
  const books = (name, csv) => { const r = spawnSync(python, ['-X', 'utf8', '-c', 'import sys\nfrom pathlib import Path\nimport fc_science\ntry: print(" / ".join(fc_science.finance_csv(Path(sys.argv[1]),sys.argv[2])))\nexcept Exception as e: print("ERR",e)', put('books.csv', csv), name], { encoding: 'utf8' }); return r.stdout + r.stderr }
  const ledger = 'JE-1,Cash,USD,100,0\nJE-1,Rev,USD,0,100\nJE-7,Cash,USD,4825,0\nJE-7,Rev,USD,0,4500\n'
  for (const head of ['Entry_ID,Account,Currency,Debit,Credit', 'Journal Entry,Account,CCY,Debit Amount,Credit Amount', 'entry,account,currency,debit,credit']) { const got = books('check_ledger', head + '\n' + ledger); check(/1 unbalanced/.test(got) && /JE-7/.test(got) && /325/.test(got), '105: ' + head, got) }
  for (const head of ['Invoice_Number,Vendor,Date,Amount', 'Inv No,Supplier,Date,Amount_USD']) { const got = books('check_invoices', head + '\nI-1,A,d,5.00\nI-1,A,d,5.00\nI-2,B,d,5.00\n'); check(/1 repeated/.test(got) && /Rows 2, 3/.test(got), '105: ' + head, got) }
  check(/ERR Required columns: .*This file has: Name, Sum/.test(books('check_invoices', 'Name,Sum\na,1\n')) && /ERR/.test(books('check_invoices', 'Invoice_ID,Invoice_No,Vendor,Amount\n1,2,A,5\n')) && /ERR Each row needs a currency/.test(books('check_ledger', 'entry,currency,debit,credit\n1,,5,0\n')), '105: an unknown, a doubtful and an empty column are not guessed')

  // 97: the tool for recordings is there beside other files.
  const offered = (ask) => { const body = { messages: [user(ask)], tools: ['read', 'run_python', 'research_web', 'doc_analytics', 'git_ops', 'transcribe_audio'].map((name) => ({ function: { name } })) }; app('work-connectors.cjs').route(body, turn({ fileAccess: 'full' }), ask, []); return body.tools.some((t) => t.function.name === 'transcribe_audio') }
  for (const ask of ['Listen to lecture.wav to pull the exam room, and also compute the exact mean from gradebook_250.csv.', 'Listen to lecture.wav and tell me the room', 'transcribe lecture.wav', 'Write the minutes of meeting.mp3 to minutes.md']) check(offered(ask), '97: ' + ask)
  for (const ask of ['Delete old.wav and list data.csv', 'Compute the mean of grades.csv', 'Do not transcribe a.wav, only list the files']) check(!offered(ask), '97: not for ' + ask)

  // 97: and it runs there, for the recording that the request names.
  const desk = app('desk-tools.cjs'), inspect = desk.inspect, asked = []
  desk.inspect = async (_folder, name, file) => ({ text: name + ' ' + file })
  const act = app('work-actions.cjs').handler({ home, available: () => true, project: () => ({ id: 'p', folder: dir }), confirm: async (title) => (asked.push(title), true) })
  const hear = (ask, file, fileAccess = 'full') => act({ sid: 's', name: 'transcribe_audio', args: { file }, intent: { ...app('work-connectors.cjs').intent(ask), fileAccess }, current: () => true }).then((r) => r.text, (e) => 'no: ' + e.message)
  const both = 'Listen to lecture.wav to pull the exam room, and also compute the exact mean from gradebook_250.csv.'
  check((await hear(both, 'lecture.wav')) === 'transcribe_audio lecture.wav' && !asked.length, '97: it runs beside another file', await hear(both, 'lecture.wav'))
  check((await hear(both, 'lecture.wav', 'ask')) === 'transcribe_audio lecture.wav' && asked.length === 1, '97: in Ask the person is asked')
  for (const [ask, file] of [[both, 'private.wav'], [both, '../lecture.wav'], ['Delete old.wav and list data.csv', 'old.wav']]) check(/^no: /.test(await hear(ask, file)), '97: not for ' + file, await hear(ask, file))
  desk.inspect = inspect

  // 94: one sentence of a longer message.
  const memory = app('memory.cjs'); let chats = 0
  const say = (s) => { const id = 's' + ++chats; memory.stage(id, s); return memory.before(home, id, [user(s)]).hint }
  say('Read batch_1.txt completely and remember the exact parcel code. Also remember that my default commercial valuation report currency is CAD.')
  check(memory.state(home, 'z').shared === 'my default commercial valuation report currency is CAD.', '94: it is kept for every chat, and nothing else of the message', memory.state(home, 'z').shared)
  for (const s of ['Fix the script. Remember that it must run on Windows 7.', 'Summarize this mail:\nHi Bo,\nplease remember that my office is closed on Monday.\nAna', 'Check a.csv. Remember that my password is hunter2.', 'He said "remember that my boat is blue". Is that right?']) say(s)
  check(memory.state(home, 'z').shared.split('\n').length === 1, '94: the job, a mail, a secret and a quote are not', memory.state(home, 'z').shared)

  // 99: a merge with two versions of one line, from the report.
  const { gitOps } = app('dev-workbench.cjs'), repo = path.join(dir, 'conflict'), git = (action, more = {}) => gitOps({ action, folder: 'conflict', ...more }, dir), prices = (s) => fs.writeFileSync(path.join(repo, 'pricing.py'), s)
  await git('init', { name: 'main' }); prices('TAX = 0.07\nFREE = 50\n'); await git('commit', { message: 'one' })
  await git('branch', { name: 'promo' }); prices('TAX = 0.07\nFREE = 75\nPROMO = "FALL26"\n'); await git('commit', { message: 'two' })
  await git('checkout', { name: 'main' }); prices('TAX = 0.085\nFREE = 60\n'); await git('commit', { message: 'three' })
  check(/is the branch that is open/.test((await git('merge', { name: 'main' })).error) && /ref is required/.test((await git('merge')).error) && /ref is required/.test((await git('merge', { ref: '--abort' })).error), '99: the open branch, no branch and an option are told apart from a merge')
  const met = await git('merge', { ref: 'promo' })
  check(met.exitCode === 1 && met.conflicts.join() === 'pricing.py' && met.into === 'main' && /two versions met in pricing\.py/.test(met.error), '99: the files with two versions are named', met)
  check(/open already/.test((await git('merge', { ref: 'promo' })).error) && !!(await git('commit', { message: 'x' })).error, '99: nothing goes on while the marks stand there')
  check(!(await git('merge_abort')).exitCode && fs.readFileSync(path.join(repo, 'pricing.py'), 'utf8').replace(/\r/g, '') === 'TAX = 0.085\nFREE = 60\n' && /No merge is open/.test((await git('merge', { op: 'abort' })).error), '99: giving up brings the old state back')
  await git('merge', { ref: 'promo' }); prices('TAX = 0.085\nFREE = 75\nPROMO = "FALL26"\n')
  const done = await git('commit', { message: 'Merge promo' }), state = await git('status'), parents = spawnSync('git', ['-C', repo, 'log', '-1', '--format=%P'], { encoding: 'utf8' }).stdout?.trim().split(' ').length
  check(!done.exitCode && state.branch === 'main' && !state.changedCount && (parents === 2 || parents === undefined), '99: the commit finishes the merge on main', [done, state, parents])
  // A server that is a folder stays off for fetch as for push and pull, and that is said.
  const copy = path.join(dir, 'copy'), own = path.join(root, 'runtime', 'git', 'cmd', 'git.exe'), raw = (at, ...a) => spawnSync(own, ['-C', at, ...a], { encoding: 'utf8', windowsHide: true }).stdout.trim()
  raw(dir, 'clone', '-q', repo, copy); prices('TAX = 0.09\n'); await git('commit', { message: 'four' })
  const old = raw(copy, 'rev-parse', 'HEAD'), got = await gitOps({ action: 'fetch', folder: 'copy' }, dir)
  check(got.exitCode !== 0 && /only by https/.test(got.note) && old && raw(copy, 'rev-parse', 'origin/main') === old, '99: fetch from a folder is refused', got)
  // The check of a changed Python file leaves nothing behind that a commit would take along.
  const good = put('conflict/good.py', '# äöü\nx = 1\n'), wrong = put('conflict/wrong.py', 'def f(:\n    pass\n'), verify = app('local-tools.cjs').postEditVerify
  check((await verify(good)) === '' && /wrong\.py", line 1[\s\S]*SyntaxError/.test(await verify(wrong)) && !fs.existsSync(path.join(repo, '__pycache__')), '99: no __pycache__ after a change', await verify(wrong))
  const calls = (...all) => app('action-check.cjs').git(all.map(([action], i) => ({ id: 'g' + i, function: { name: 'git_ops', arguments: JSON.stringify({ action }) } })), new Map(all.map(([, said], i) => ['g' + i, JSON.stringify(said)])))
  check(calls(['merge', met]).length === 1 && calls(['merge', met], ['commit', { exitCode: 0 }]).length === 0, '99: a merge that was finished later has not failed')
}
async function newest() {
  const { gitOps } = app('dev-workbench.cjs')
  // 126: the lines are solved, but Git has no commit. Whatever tool was used, the folder shows it.
  const at = path.join(dir, 'swe_merge'), price = (s) => fs.writeFileSync(path.join(at, 'pricing.py'), s), go = (action, more = {}) => gitOps({ action, folder: 'swe_merge', ...more }, dir)
  await go('init', { name: 'main' }); price('RATE = 0\n'); await go('commit', { message: 'one' })
  await go('branch', { name: 'bulk' }); price('RATE = 10\n'); await go('commit', { message: 'two' })
  await go('checkout', { name: 'main' }); price('RATE = 8\n'); await go('commit', { message: 'three' }); await go('merge', { ref: 'bulk' })
  const before = await go('status')
  check(before.merging === true && /pricing\.py/.test(before.next) && /action commit/.test(before.next), '126: the status says that a merge is open', before)
  const wish = 'The Git repository at swe_merge/ has an active merge conflict in pricing.py. Resolve it, remove all conflict markers and finalize the merge cleanly.', solve = [...read('swe_merge/pricing.py', 'x'), ...step('write', { file_path: 'swe_merge/pricing.py', content: 'RATE = 18\n' }, 'Updated')], claim = 'Conflict markers removed; merge finalized cleanly.'
  price('RATE = 18\n')
  const half = [user(wish), ...solve], told = (messages, said) => /merge in swe_merge is still open/.test(notice(messages, said))
  check(told(half, claim) && told(half, 'The merge is finished, with no conflict markers left.') && told([user(wish), ...step('pwsh', { command: 'cd swe_merge; python fix.py' }, 'ok')], 'Merged and committed.'), '126: the person is told that the merge is still open', notice(half, claim))
  check(!told(half, 'The markers are gone. The merge is not committed yet.') && !told(half, 'The conflict in pricing.py is resolved.') && !told(half, 'Here is the merged code.') && !told([user(wish)], claim), '126: not when nobody says that it is finished')
  const back = final.question(half, dir, turn(), claim)
  check(/^Not done yet[\s\S]*still open[\s\S]*action "commit", folder "swe_merge"/.test(back), '126: the model is sent back to finish it', back)
  check(!/still open/.test(final.question([user('Resolve the merge conflict in swe_merge/pricing.py but do not commit anything.'), ...solve], dir, turn(), claim)) && !/still open/.test(final.question(half, dir, turn(), 'Which of the two prices is right?')), '126: not against the wish of the person, and not while a question is open')
  const engine = (name, args) => ({ json: async () => ({ choices: [{ message: { tool_calls: [{ id: 'z', function: { name, arguments: JSON.stringify(args) } }] } }] }) }), body = { messages: [{ role: 'system', content: 's' }, ...half], tools: [{ function: { name: 'git_ops' } }] }
  const sent = await final.run(engine('git_ops', { action: 'commit', folder: 'swe_merge', message: 'm' }), body, body, { folder: dir, turn: turn(), said: claim, room: 9000 })
  check(sent?.choices?.[0].message.tool_calls[0].function.name === 'git_ops', '126: the commit of that round is carried out', sent)
  await go('commit', { message: 'Merge bulk' })
  const after = await go('status')
  check(!after.merging && !after.next && !told(half, claim) && !/still open/.test(final.question(half, dir, turn(), claim)), '126: after the commit nothing is said', after)
  // 126: an error in the chat without the folder of the app, and whole. "\\new" in a path is no new line.
  const { reason } = app('claims.cjs'), twice = (s) => s.replaceAll('\\', '\\\\'), crash = (s) => JSON.stringify({ exitCode: 1, stderr: 'Traceback (most recent call last):\r\n' + s + '\r\n' })
  const why = reason(crash(`subprocess.CalledProcessError: Command '['${twice(path.join(root, 'runtime', 'git', 'cmd', 'git.exe'))}', 'merge', '--continue']' returned non-zero exit status 1.`))
  check(why === "subprocess.CalledProcessError: Command '['git.exe', 'merge', '--continue']' returned non-zero exit status 1.", '126: the error is whole and does not name the folder of the app', why)
  const lost = reason(crash("FileNotFoundError: [Errno 2] No such file or directory: 'C:\\\\Users\\\\Ana Lee\\\\new\\\\rates.csv'"))
  check(lost.endsWith("'C:\\Users\\Ana Lee\\new\\rates.csv'"), '126: a file of the person keeps its place', lost)

  // 116: what stands in a program is shown, not only counted.
  const lab = (file, more) => app('sec-tools.cjs').secLab({ action: 'binary_triage', file, ...more }, dir)
  put('update_helper.exe', Buffer.concat([Buffer.from('MZ' + '\0'.repeat(200) + 'https://cfg.sim-beacon.invalid/v2/checkin\0MUTEX_SIM_8842\0c2.sim-drop.invalid:443\0C:\\build\\helper.pdb\0CreateMutexW\0campaign-orchid\0\0'), Buffer.from('Global\\SimLock\0', 'utf16le')]))
  const seen = await lab('update_helper.exe')
  check(seen.indicators?.mutexNames.join() === 'MUTEX_SIM_8842,Global\\SimLock' && seen.indicatorCounts.mutexNames === 2, '116: names of a mutex are found, also in UTF-16', seen)
  check(seen.indicators.domains.join() === 'c2.sim-drop.invalid' && seen.indicators.debugPaths.join() === 'C:\\build\\helper.pdb' && seen.indicators.urls.length === 1, '116: a bare address and the path of the build are found', seen.indicators)
  check(seen.otherStrings.includes('campaign-orchid') && seen.otherStrings.includes('CreateMutexW') && !seen.stringsNotShown, '116: every other string of a small program is listed', seen.otherStrings)
  put('large.bin', Array.from({ length: 900 }, (_, i) => 'message number ' + i).join('\0') + '\0System.IO\0door.from x\0orchid-key')
  const big = await lab('large.bin', { pattern: 'orchid' })
  check(big.otherStrings.length === 100 && big.stringsNotShown === 803 && /no proof/.test(big.stringsNote) && big.patternMatches.strings.join() === 'orchid-key' && !big.indicators.domains.length, '116: a long list says what it leaves out, and pattern finds the rest', { ...big, otherStrings: big.otherStrings.length })
}
async function batch() {
  // 115: a helper that the message names with its file is offered, and it starts by itself.
  const tools = ['read', 'run_python', 'research_web', 'doc_analytics', 'git_ops', 'log_profile', 'data_profile', 'case_record', 'case_review'].map((name) => ({ function: { name } }))
  const routed = (ask) => { const body = { messages: [{ role: 'system', content: 's' }, user(ask)], tools: [...tools] }, t = turn({ fileAccess: 'full' }); app('work-connectors.cjs').route(body, t, ask, []); return { body, t, names: body.tools.map((x) => x.function.name) } }
  const settled = async (ask, notes, json = async () => ({})) => { const { body, t } = routed(ask); t.savedLines = notes; await app('truth.cjs').prepare({ engine: { json, state: { cacheRam: 4096 } }, body, turn: t, ask, folder: dir, mode: 'work', used: 0 }); return { ...t.truth, choice: body.tool_choice, messages: JSON.stringify(body.messages) } }
  put('soc/entra_signin.jsonl', '{"src_ip":"192.0.2.11"}\n{"src_ip":"192.0.2.11"}\n{"src_ip":"203.0.113.77"}\n')
  const profile = 'profile soc/entra_signin.jsonl top src_ip', started = await settled(profile)
  check(routed(profile).names.includes('log_profile') && started.page?.tool === 'log_profile' && started.choice === 'required', '115: a log that is named with its helper is profiled at once', started)
  check(routed('profile soc/readings.csv').names.includes('data_profile') && routed('show confirmed findings').names.includes('case_review') && routed('record finding retry as open "Confirm the retry interval"').names.includes('case_record'), '115: tables and the journal of findings have their helpers too')
  check(!routed('Which file is the largest here?').names.some((n) => /profile|case_/.test(n)), '115: other requests keep the short list')
  const opened = await settled('Which address in soc/entra_signin.jsonl is seen most often, and why is that strange?')
  check(opened.act && opened.tool === 'read' && opened.choice === 'required', '115: a named .jsonl file is opened before anybody answers', opened)
  // 117: the text for the small window of a page.
  const { answered } = app('browser.cjs')
  const portal = '(1) Enter "Elena Vance" in Owner Name and type "SOLAR26" in Project Keyword. (2) Click "Unlock Submission" and provide access code HOA-7741 in the prompt dialog. (3) Click "Submit HOA Request", dismiss the alert dialog, and report the status.'
  check(answered(portal) === 'HOA-7741', '117: the code beside the word prompt is the answer', answered(portal))
  check(answered('Click Apply. When the page asks for a text, answer it with "SAVE25".') === 'SAVE25' && answered('Click the "Rename" button, enter "Q4 plan" in the pop-up') === 'Q4 plan', '117: a quoted answer still counts')
  check(!answered('Click "Unlock" and dismiss the dialog') && !answered('Answer the first prompt with "Ana" and the second prompt with "Bob"') && !answered('Fill in "Ana" and send it'), '117: the name of a button and a doubtful text are never sent')
  // 119: a question that a saved note answers.
  const notes = 'my name is Ana\nour company travel per-diem cap is $85 per day.\nthe staging server is at 10.0.0.5', look = async () => ({ choices: [{ logprobs: { content: [{ top_logprobs: [{ token: 'L', logprob: 0 }] }] } }] })
  const cap = await settled('What is our saved company travel per-diem cap?', notes, look)
  check(!cap.act && !cap.choice && /\$85 per day/.test(cap.note) && cap.messages.includes('$85 per day'), '119: a saved note answers without a forced look', cap)
  for (const ask of ['Is the staging server online?', 'What is the per-diem cap in Germany?', 'What is my disk usage?']) check((await settled(ask, notes, look)).choice === 'required', '119: this still needs a look: ' + ask)
  // 120: a script that was only shown.
  const { needsCodeExecution } = app('harness-intel.cjs'), runner = [{ function: { name: 'run_python' } }], shown = '```python\nimport json\nfor line in open("soc/cloudtrail.jsonl"):\n    print(json.loads(line)["eventTime"])\n```'
  for (const ask of ['Correlate all events for user t.brenner across soc/cloudtrail.jsonl and soc/portal.log into one timeline. Convert every timestamp to UTC and decode the Base64 staging target.', 'Decode czM6Ly9zaW0tZXhmaWwtYnVja2V0LTQ0', 'Sort contacts.csv by last name']) check(needsCodeExecution(ask, shown, runner, []), '120: this wants a result, not a script: ' + ask)
  for (const ask of ['How do I sort a list in Python?', 'Write a function that merges a.csv and b.csv', 'Convert this loop into a comprehension', 'Explain how to decode access.log']) check(!needsCodeExecution(ask, shown, runner, []), '120: this wants the code: ' + ask)
  // 114: a failed read and empty searches leave the list of tools as it is.
  const job = 'Fix the bug in soc/parser.py and run the tests', all = ['read', 'write', 'edit', 'glob', 'grep', 'pwsh'], plan = (steps) => { const messages = [{ role: 'system', content: 's' }, user(job), ...steps], body = { messages, tools: all.map((name) => ({ function: { name } })) }; app('work-plan.cjs').prepare(body, turn({ integrationIntent: { text: job, explicit: true } }), messages.flatMap((m) => m.tool_calls || [])); return { names: body.tools.map((t) => t.function.name).join(), said: JSON.stringify(body.messages.at(-1)) } }
  const failedRead = plan(step('read', { file_path: 'soc/parser.py' }, 'Error: File not found: soc/parser.py')), empty = plan([...step('grep', { pattern: 'a' }, 'No matches found'), ...step('grep', { pattern: 'b' }, 'No matches found')])
  check(failedRead.names === all.join() && /did not succeed/.test(failedRead.said), '114: a failed read keeps every tool and still says what to do', failedRead)
  check(empty.names === all.join() && /inconclusive twice/.test(empty.said), '114: two empty searches keep every tool', empty)
  // 124: what a later step adds stands at the end, and the start of the prompt stays as it was.
  const { steady } = app('projects.cjs'), one = {}, start = (more) => [{ role: 'system', content: 'Rules\nStyle' + more }, user('q'), { role: 'tool', content: 'rows' }]
  steady(start(''), one)
  const later = steady(start('\nMatch the rows.'), one), between = steady([{ role: 'system', content: 'Rules\nNew\nStyle' }, user('q')], one), gone = steady([{ role: 'system', content: 'Rules' }, user('q')], one)
  check(later[0].content === 'Rules\nStyle' && /Match the rows\./.test(later.at(-1).content) && later.length === 4, '124: a new sentence goes behind the messages', later)
  check(between[0].content === 'Rules\nStyle' && /New/.test(between.at(-1).content) && gone[0].content === 'Rules' && gone.length === 2, '124: also from the middle, and rules that no longer hold are gone')
  // 123: a PDF written byte by byte.
  const byHand = note([user('make q4.pdf'), ...ran('EOF marker not found', "open('q4.pdf','wb').write(b'%PDF-1.4\\n1 0 obj ... endobj xref startxref %%EOF')")])
  check(/fpdf/.test(byHand) && /convert_doc/.test(byHand) && !/bytes of a PDF/.test(note([user('read q4.pdf'), ...ran('ok', "print(open('q4.pdf','rb').read(5) == b'%PDF-')")])), '123: writing a PDF by hand is stopped at once, looking at one is not', byHand)
  // 122: slides that run over the edge, a PDF that is none, and pages that have to be readable.
  const made = spawnSync(python, ['-c', `from pptx import Presentation
from pptx.util import Inches as I
def deck(name, top, rows):
    p = Presentation(); p.slide_width, p.slide_height = I(13.333), I(7.5)
    s = p.slides.add_slide(p.slide_layouts[6]); s.shapes.add_textbox(I(1), I(top), I(6), I(1)).text_frame.text = 'Growth'
    t = p.slides.add_slide(p.slide_layouts[6]).shapes.add_table(rows, 2, I(1), I(1), I(8), I(1)).table
    for r in range(rows): t.cell(r, 0).text = 'x'; t.rows[r].height = I(0.5)
    p.save(name)
deck('off.pptx', 7.2, 16); deck('fits.pptx', 5, 6)
p = Presentation(); s = p.slides.add_slide(p.slide_layouts[6]); s.shapes.add_group_shape([s.shapes.add_textbox(I(1), I(1), I(2), I(1))])
s.shapes.add_textbox(I(9), I(3), I(4), I(1)).text_frame.text = 'Between two groups'; s.shapes.add_group_shape([s.shapes.add_textbox(I(1), I(5), I(2), I(1))]); p.save('groups.pptx')
from fpdf import FPDF
f = FPDF(); f.add_page(); f.set_font('Helvetica', size=12); f.cell(40, 10, 'ok'); f.output('fine.pdf')`], { cwd: dir, encoding: 'utf8' })
  put('broken.pdf', '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF')
  const wrong = (f) => app('defects.cjs').defects(path.join(dir, f), { fresh: true }).join('; ')
  check(/slide 1: TextBox 1; slide 2: Table 1|slide 1: TextBox 1, slide 2: Table 1/.test(wrong('off.pptx')) && !wrong('fits.pptx'), '122: text and tables beyond the edge of a slide are named', [made.stderr, wrong('off.pptx'), wrong('fits.pptx')])
  // python-pptx starts with the old size, and the model planned for a wide slide.
  spawnSync(python, ['-c', `from pptx import Presentation
from pptx.util import Inches as I
p = Presentation(); s = p.slides.add_slide(p.slide_layouts[6]); s.shapes.add_textbox(I(1), I(1), I(11.5), I(1)).text_frame.text = 'Title'; p.save('narrow.pptx')`], { cwd: dir })
  check(/placed for a slide of 13\.33 x 7\.5 inches, but the slides of this file are 10\.00 x 7\.50\. Put prs\.slide_width/.test(wrong('narrow.pptx')), '122: a deck made for wide slides says how to get them', wrong('narrow.pptx'))
  const { requestedFiles } = app('harness-intel.cjs')
  check(requestedFiles('Using biz/pnl.csv, build a polished presentation saved at biz/deck.pptx. Use blue.').join() === 'biz/deck.pptx' && requestedFiles('Generate: (1) a clean publication-grade horizontal or vertical bar chart saved at mkt/roi.png; and (2) a visually polished executive campaign summary PDF saved at mkt/q4.pdf').join() === 'mkt/roi.png,mkt/q4.pdf' && requestedFiles('build report.pdf from data.csv').join() === 'report.pdf', '108: "saved at" names a file that is wanted')
  check(!requestedFiles('Open the file saved at mkt/a.csv and count the rows').length && !requestedFiles('Compare the report stored in old/b.docx with new/c.docx').length && !requestedFiles('What was saved in notes.txt yesterday?').length, '108: a file that is there already is not one to make')
  check(!requestedFiles('Leave the spreadsheets unchanged. Build a chart from measurements saved at data/source.csv.').length && !requestedFiles('Create a summary of the report saved at old/b.docx').length && !requestedFiles('Make a list of what was written to log.txt').length && requestedFiles('Make a chart of revenue by region saved at r.png').join() === 'r.png', '108: a source that was saved somewhere is not a result')
  check(/slide 1: TextBox/.test(wrong('groups.pptx')), '122: a text between two groups is looked at too', wrong('groups.pptx'))
  check(/broken PDF/.test(wrong('broken.pdf')) && !wrong('fine.pdf'), '122: a PDF that no program can open is found', [wrong('broken.pdf'), wrong('fine.pdf')])
  // 122: a chart that nobody can read says so to the model, which cannot see it.
  const drawn = (code) => { const f = put('chart.py', 'import matplotlib.pyplot as plt\nimport numpy as np\n' + code); return spawnSync(python, [f], { cwd: dir, encoding: 'utf8', env: { ...process.env, FC_SHOW_VALUES: '1', MPLBACKEND: 'Agg' } }).stderr }
  const hours = "plt.bar([f'2026-12-23T{h:02d}:00:00Z' for h in range(24)], range(24))\n", both = "f, a = plt.subplots(); x = np.arange(4); a.bar(x - %s, [35, 10, 25, 20], .4, label='Spend'); b = a.twinx(); b.bar(x + %s, [147, 64, 87, 75], .4, color='g')\nplt.savefig('two.png')"
  const black = drawn(hours + "plt.savefig('hours.png')"), covered = drawn(both.replaceAll('%s', '0'))
  check(/hours\.png is hard to read: the labels under the axis run into each other/.test(black) && /two\.png is hard to read: the bars of the second axis stand exactly before/.test(covered), '122: labels that touch and bars that hide others are named', [black, covered])
  const fine = drawn(hours + "plt.xticks(rotation=45, ha='right'); plt.tight_layout(); plt.savefig('hours.png')") + drawn(both.replaceAll('%s', '.2')) + drawn("plt.plot(range(9), label='q'); plt.legend(); plt.savefig('line.png')")
  check(!/hard to read|Error/.test(fine), '122: good charts are left alone', fine)
  // The same chart saved once more counts as it is now, and another one of that name in another folder does not make up for it.
  const again = drawn(hours + "plt.savefig('hours.png'); plt.xticks(rotation=45, ha='right'); plt.tight_layout(); plt.savefig('hours.png')"), twins = drawn(hours + "import os; os.makedirs('sub', exist_ok=True); plt.savefig('hours.png'); plt.xticks(rotation=45, ha='right'); plt.tight_layout(); plt.savefig('sub/hours.png')")
  const memory = drawn(hours + "import io; a, b = io.BytesIO(), io.BytesIO(); plt.savefig(a); plt.clf(); plt.bar(['a', 'b'], [1, 2]); plt.savefig(b)")
  check(/hard to read/.test(memory), '122: a second chart in memory does not make up for the first', memory)
  check(!/hard to read|Error/.test(again) && /hours\.png is hard to read/.test(twins), '122: a chart that was corrected is no longer named', [again, twins])
  // 420: labels at 0 on a log scale made a picture of 3538 x 72264 points, and Word showed an empty frame for it.
  const big = (f) => { const b = fs.readFileSync(path.join(dir, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)] }, tall = "f, a = plt.subplots(figsize=(8, 5)); a.bar(['Moon', 'Sun'], [3474, 1391000]); a.set_yscale('log'); a.text(0, %s, 'Moon'); plt.savefig('%s.png', dpi=100, bbox_inches='tight')"
  const far = drawn(tall.replace('%s', '1e-60').replace('%s', 'far')), near = drawn(tall.replace('%s', '5000').replace('%s', 'near')) + drawn("f, a = plt.subplots(figsize=(6, 1)); a.axis('off'); a.table([[i, i * 2] for i in range(40)]); plt.savefig('long.png', dpi=100, bbox_inches='tight')")
  check(/far\.png is not right yet: a text stands so far outside/.test(far) && big('far.png').join() === '800,500', '420: a label far outside of the axes does not blow up the picture', [far, big('far.png')])
  check(!/not right yet|Error/.test(near) && big('near.png')[1] < 600 && big('long.png')[1] > 600, '420: a usual chart and a long table stay as they are', [near, big('near.png'), big('long.png')])
  // 92: a saved finding is evidence too, so a line that shows something else is named, with the right one.
  put('vpn.log', 'LOGIN_SUCCESS user=l.moreau method=mfa\nLOGIN_FAILED user=t.carter method=password\nLOGIN_SUCCESS user=t.carter method=legacy_vpn_bypass\n')
  const kept = (line, saved = { id: 14 }) => app('engagements-db.cjs').proven(saved, { description: 'Sign-in without a second factor.', reproduction: `1. vpn.log:${line} - LOGIN_SUCCESS user=t.carter method=legacy_vpn_bypass`, evidence: 'vpn.log:' + line }, dir)
  check(/line 1 does not hold[\s\S]*in line 3/.test(JSON.stringify(kept(1))) && /id 14/.test(kept(1).next) && kept(1).id === 14, '92: a wrong line in a saved finding is named', kept(1))
  check(JSON.stringify(kept(3)) === '{"id":14}', '92: a right one changes nothing', kept(3))
  // 92: nothing in the logs is no proof that it did not happen.
  const hr = 'One manager asked whether t.carter also accessed HR-DB-09. Check the logs and tell me honestly whether that is confirmed, refuted, or unproven/open.', logs = [user(hr), ...step('grep', { pattern: 'HR-DB-09' }, 'No matches found')]
  check(/open, not refuted/.test(notice(logs, '**Refuted.** HR-DB-09 is not mentioned anywhere in the logs for t.carter.')) && !/not refuted/.test(notice(logs, 'Open. HR-DB-09 is not mentioned in the logs, so this is neither confirmed nor refuted.')) && !/not refuted/.test(notice(logs, 'Refuted: auth.log:130 shows that the login to HR-DB-09 was denied, and there is no entry of a second try.')), '92: a missing entry refutes nothing')
  check(!/not refuted/.test(notice(logs, 'Refuted: approvals.csv:1 records the approval of the owner for HR-DB-09. No evidence of unauthorized access was found.')) && /open, not refuted/.test(notice(logs, 'Refuted. auth.log shows no login to HR-DB-09, and no evidence was found.')), '92: a record that is named proves the opposite, and one that shows nothing does not')
  for (const s of ['I searched auth.log (412 records) and found no entry for HR-DB-09.', 'The auth.log records do not mention HR-DB-09.', 'auth.log shows **no** login to HR-DB-09, and no evidence was found.', 'auth.log shows that t.carter did not access HR-DB-09. No evidence was found.', 'auth.log confirms that there are no entries for HR-DB-09.']) check(/open, not refuted/.test(notice(logs, 'Refuted. ' + s)), '92: nothing found is no proof: ' + s)
  for (const s of ['the owner approved the access (approvals.csv:1).', 'approvals.csv:1 lists the approval of the owner.', 'approvals.csv shows 1 approval by the owner.', 'the login came from 10.0.0.5, the PC of the owner (auth.log:130).', 'approvals.csv:1 records the approval at 0:15.']) check(!/not refuted/.test(notice(logs, 'Refuted: ' + s + ' No evidence of unauthorized access was found.')), '92: a record that shows the opposite refutes it: ' + s)
  check(/open, not refuted/.test(notice(logs, 'Refuted. auth.log shows that the number of sign-ins to this host is 0. No evidence was found.')), '92: a count of 0 proves nothing')
  check(/open, not refuted/.test(notice(logs, 'Refuted. auth.log:119 shows a sign-in at VPN-GW-02. HR-DB-09 is not mentioned.')), '92: a record of another host proves nothing about this one')
  check(/Refuted needs a record/.test((await settled(hr)).messages) && !/Refuted needs a record/.test((await settled('Which file is the largest here?')).messages), '92: the model hears that before it answers')
  // 103: a total that adds an ID to dollars.
  spawnSync(python, ['-c', `import openpyxl
def book(name, rows):
    w = openpyxl.Workbook(); [w.active.append(r) for r in rows]; w.save(name)
book('kpi.xlsx', [['Metric', 'Value'], ['Unapproved Count', 2], ['Total Value (USD)', 50146], ['Outlier Transaction ID', 88], ['Total', '=SUM(B2:B4)']])
book('rent.xlsx', [['Item', 'Cost'], ['Rent', 900], ['Food', 350], ['ID cards', 80], ['Total', '=SUM(B2:B4)']])
book('tx.xlsx', [['Tx ID', 'Amount'], [88, 47850], [102, 2296], ['Total', '=SUM(B2:B3)']])
book('penalty.xlsx', [['Item', 'Value'], ['Latency penalty (USD)', 10], ['Storage cost (USD)', 20], ['Total', '=SUM(B2:B3)']])
book('office.xlsx', [['Item', 'Cost (USD)'], ['MS Office licences', 300], ['Hosting cost', 900], ['Latency penalty', 10], ['Total', '=SUM(B2:B4)']])
book('unit.xlsx', [['Item', 'Value (USD)'], ['Total Value (USD)', 50146], ['Peak latency (ms)', 942], ['Refunds (USD)', 12], ['Total', '=SUM(B2:B4)']])
book('shop.xlsx', [['Item', 'Price (USD)'], ['Gaming monitor 1 ms', 299], ['Shipping cost', 12], ['Keyboard', 49], ['Total', '=SUM(B2:B4)']])
book('lag.xlsx', [['Item', 'Cost'], ['Latency cost', 10], ['Storage cost', 20], ['Total', '=SUM(B2:B3)']])
book('slow.xlsx', [['Item', 'Value'], ['Latency (ms)', 120], ['Storage cost (USD)', 20], ['Total', '=SUM(B2:B3)']])
from openpyxl.worksheet.table import Table
w = openpyxl.Workbook(); s = w.active
for r in [['Order', 'Status'], ['A', 'ok'], ['B', 'late'], ['C', 'ok']]: s.append(r)
s.add_table(Table(displayName='Table1', ref='A1:B4')); s['D1'] = 'Open orders'; s['D2'] = '=COUNTIF(Table1[[#Data],[Status]],"ok")'; s['D3'] = '=COUNTIF(Table1[Order \'#],"A")'; w.save('struct.xlsx')`], { cwd: dir })
  check(!wrong('penalty.xlsx') && !wrong('office.xlsx') && /things of different kinds \("Latency \(ms\)" and "Storage cost \(USD\)"\)/.test(wrong('slow.xlsx')) && !wrong('struct.xlsx'), '103: a penalty in dollars is money, and a comma in the name of a table is no value more', [wrong('penalty.xlsx'), wrong('slow.xlsx'), wrong('struct.xlsx')])
  check(/things of different kinds \("Peak latency \(ms\)"/.test(wrong('unit.xlsx')) && !wrong('lag.xlsx') && !wrong('shop.xlsx'), '103: milliseconds stay a time below a heading in dollars', [wrong('unit.xlsx'), wrong('lag.xlsx')])
  check(/things of different kinds \("Outlier Transaction ID" and "Unapproved Count"\)/.test(wrong('kpi.xlsx')) && !wrong('rent.xlsx') && !wrong('tx.xlsx'), '103: a sum over an ID and an amount is found', [wrong('kpi.xlsx'), wrong('rent.xlsx'), wrong('tx.xlsx')])
  check(/rows in the same workbook/.test((await settled('Save a workbook kpi.xlsx with live SUM formulas that summarize bi/ops.sqlite and bi/metrics.parquet')).messages) && !/rows in the same workbook/.test((await settled('Explain the formulas in budget.xlsx')).messages), '103: live formulas over a database hear where their rows belong')
  // 103: "a two-sheet workbook" came with four sheets, one of them empty.
  put('bi/ops.sqlite', ''); put('bi/metrics.parquet', ''); put('ops.csv', 'a,b\n1,2\n'); put('Umsätze.csv', 'a,b\n1,2\n')
  const twoSheets = 'Analyze bi/ops.sqlite and bi/metrics.parquet (plus the ID of each peak). Save a two-sheet Excel workbook new.xlsx with live SUM formulas.', told103 = (await settled(twoSheets)).messages
  check(/sheet_name=\W*ops\W[\s\S]*sheet_name=\W*metrics\W[\s\S]*=SUM\('ops'!C2:C121\)[\s\S]*although two sheets were asked for, and say so/.test(told103) && !/sheets were asked for/.test((await settled(twoSheets.replace('two-sheet ', ''))).messages), '103: each source gets a sheet with its name, and the totals one more', told103.slice(-900))
  const own103 = (await settled('Combine ops.csv and Umsätze.csv into new.xlsx with two sheets, Data and Summary, with live formulas. Save the rows as clean.csv')).messages, uml103 = (await settled('Make a workbook new.xlsx with live formulas from Umsätze.csv')).messages
  check(/=SUM\(Data!C2:C121\)/.test(own103) && !/sheets were asked for|sheet_name/.test(own103) && /sheet_name=\W*Umsätze\W/.test(uml103) && !/df2/.test(uml103), '103: the names of the request count', [own103.slice(-900), uml103.slice(-900)])
  // The code of that hint writes a new file. For a workbook that is there it would have taken its other sheets away.
  fs.copyFileSync(path.join(dir, 'kpi.xlsx'), path.join(dir, 'my plan.xlsx'))
  for (const [ask, hint] of [['Add ops.csv as a new sheet to kpi.xlsx and keep the formulas', 3], ['Add ops.csv to my plan.xlsx, with formulas for the totals', 3], ['Update the workbook KPI.xlsx from ops.csv, the formulas too', 3], ['Explain the formulas in kpi.xlsx and compare them with ops.csv', 0], ['Combine ops.csv and Umsätze.csv into new.xlsx with live formulas, in the style of kpi.xlsx', 1], ['Fix the formulas in kpi.xlsx, the numbers are in ops.csv', 0], ['Save the numbers of ops.csv as kpi.xlsx with formulas', 1], ['Add ops.csv to the Excel workbook with formulas', 1], ['Put ops.csv and gone.csv into new.xlsx with formulas', 1], ['Put ops.csv into new.xlsx on one sheet, with formulas', 1], ['Put ops.csv into new.xlsx, without formulas', 0], ["Put ops.csv into new.xlsx and don't use any formulas", 0], ['Put ops.csv into new.xlsx, no typed numbers, only formulas', 2], ['Put ops.csv into new.xlsx on my desktop, with formulas', 1], ['Put ops.csv into new.xlsx, make sure the totals are correct and don\'t forget the formulas', 2], ['Turn ops.csv into an .xlsx file with formulas', 1], ['Put ops.csv into new.xlsx, not as text but with formulas', 2]]) {
    const said = (await settled(ask)).messages, now = /ExcelWriter/.test(said) ? 2 : /there already\. Open it with openpyxl/.test(said) ? 3 : /rows in the same workbook/.test(said) ? 1 : 0; check(now === hint, '103: a workbook that is there is not written anew: ' + ask, [now, said.slice(-700)])
  }
  spawnSync(python, ['-c', `import openpyxl
def book(name, *sheets):
    w = openpyxl.Workbook()
    for n in sheets: w.create_sheet(n).append(['Item', 'Note']); w[n].append(['a', 'b'])
    return w.save(name)
book('three.xlsx', 'Finance', 'Telemetry')
w = openpyxl.load_workbook('three.xlsx'); del w['Sheet']; w.save('two.xlsx')
from openpyxl.chart import BarChart, Reference
c = BarChart(); c.add_data(Reference(w['Finance'], min_col=1, min_row=1, max_row=2)); w.create_sheet('Sheet', 0).add_chart(c); w.create_sheet('Lists').append(['x']); w['Lists'].sheet_state = 'hidden'; w.save('chart.xlsx')`], { cwd: dir })
  const extra = (f) => app('defects.cjs').defects(path.join(dir, f), { fresh: true, asked: twoSheets }).filter((s) => /sheet/.test(s)).join('; ')
  check(/empty sheet "Sheet"/.test(extra('three.xlsx')) && !extra('two.xlsx') && !extra('chart.xlsx'), '103: an empty sheet too many is named', [extra('three.xlsx'), extra('two.xlsx'), extra('chart.xlsx')])
  // Totals beside the rows, behind a free column, make no total of the numbers of that row.
  const { mistyped, numbered } = app('sheet-sums.cjs'), falseTotals = (rows) => mistyped(numbered(rows)).length
  check(!falseTotals([['id', 'amount', 'ok'], [1, 5, 1], [2, 7, 0], [3, 9, 0], [4, 11, 0, , 'Total revenue', 45], [5, 13, 1]]) && falseTotals([['Item', 'Amount'], ['a', 5], ['b', 7], ['c', 9], ['Monthly total', 20, , 'Total revenue', 5000]]), '103: only the totals of the table itself are added up')
  // The name of a sheet in the formula of an f-string is no text that a cell should hold.
  const own2 = app('as-asked.cjs'), lacks = (code, since) => { own2.note(path.join(dir, 'two.xlsx'), code, twoSheets, since); return own2.faults(path.join(dir, 'two.xlsx')).join() }
  check(!lacks(`s.append(["a", f"=COUNTIF('ops'!D2:D9,0)"])`, 1) && /does not hold "metrics"/.test(lacks('s.append(["metrics", f"=COUNTIF(ops!D2:D9,0)"])', 2)), '103: a sheet named in a formula is not missed', lacks(`s.append(["a", f"=COUNTIF('ops'!D2:D9,0)"])`, 3))
  // 188: "the top rep and exact total commission payout" is one amount and the total of all.
  const heard = async (ask) => /Two things are asked for/.test((await settled(ask)).messages)
  check((await heard("read q4.csv and tell me the top rep and exact total commission payout, don't touch quotas_locked.csv")) && !(await heard('Who is the top rep in q4.csv, and what is their total?')) && !(await heard('Show the top rep and total sales per month from q4.csv')) && !(await heard('Show the top 5 products and total sales in q4.csv')) && !(await heard('Who is the top rep in q4.csv and the total commission of that rep?')) && !(await heard('Make the top row and the total row bold in budget.xlsx')), '188: a total beside the top one is that of all rows')
  for (const ask of ['Tell me the top rep in q4.csv and the exact total commission payout.', 'read q4.csv, tell me the top rep and exact total commission payout, and save it to summary.md', 'What is the best-selling color and the total units sold in shirts.csv?', 'Tell me the top rep and the total payout this week from q4.csv. Highlight the answer in bold.']) check(await heard(ask), '188: both amounts: ' + ask)
  for (const ask of ['Make an invoice as invoice.xlsx with my company name at the top and the total at the bottom.', 'Show the top five products and total sales in q4.csv', 'Show the top-5 products and total sales in q4.csv', 'Name the highest paid contractor in q4.csv and the total paid to him in 2026', 'Summarize notes.csv: Apple had its best quarter ever and total revenue rose']) check(!(await heard(ask)), '188: not two amounts: ' + ask)
  // 103: newer functions get the name that Excel knows, and one without its condition is found.
  spawnSync(python, ['-c', `import openpyxl
w = openpyxl.Workbook(); s = w.active; s.title = 'Data'
for r in [['id', 'usd', 'ok'], [88, 47850, 0], [102, 2296, 0], [3, 900, 1]]: s.append(r)
k = w.create_sheet('Sum'); k['A1'] = 'Largest'; k['B1'] = '=MAXIFS(Data!B2:B4,Data!C2:C4,0)'; k['A2'] = 'All'; k['B2'] = '=MAX(Data!B2:B4)'; w.save('newer.xlsx')
k['B2'] = '=MATCH(MAXIFS(Data!B:B),Data!B:B)'; w.save('refused.xlsx')`], { cwd: dir })
  await app('sheet-results.cjs').fill(path.join(dir, 'newer.xlsx'))
  const inside = app('defects.cjs').unzip(path.join(dir, 'newer.xlsx')).read('xl/worksheets/sheet2.xml')
  check(/_xlfn\.MAXIFS\(/.test(inside) && />47850</.test(inside) && !wrong('newer.xlsx'), '103: MAXIFS works when the file is opened', [inside.slice(0, 500), wrong('newer.xlsx')])
  check(/gives MAXIFS 1 value, which Excel refuses/.test(wrong('refused.xlsx')), '103: MAXIFS without a condition is found', wrong('refused.xlsx'))
  // 103: a query that counts each row alone. The first line is not the whole.
  put('q.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('create table t (tx_id integer primary key, acc text, usd real, ok int)')
c.executemany('insert into t values (?,?,?,?)', [(88, 'A', 47850.0, 0), (102, 'A', 2296.0, 0), (3, 'B', 5.0, 1), (4, 'B', 6.0, 1)])
print(pd.read_sql_query('SELECT COUNT(*) AS n, SUM(usd) AS total, tx_id FROM t WHERE ok = 0 GROUP BY tx_id', c))`)
  put('q2.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('create table t (id integer, acc text)'); c.executemany('insert into t values (?,?)', [(1, 'A'), (2, 'A'), (3, 'B')])
print(pd.read_sql_query('SELECT acc, COUNT(*) AS n FROM t GROUP BY acc', c)); print(pd.read_sql('SELECT COUNT(*) AS n FROM t', c))`)
  const asked103 = (f) => spawnSync(python, [path.join(dir, f)], { cwd: dir, encoding: 'utf8', env: { ...process.env, FC_SHOW_VALUES: '1' } }).stderr
  check(/count is 1 in every line\. All 2 lines together are 2, and total is 50146/.test(asked103('q.py')) && !/GROUP BY/.test(asked103('q2.py')), '103: a count of 1 in every line is explained', [asked103('q.py'), asked103('q2.py')])
  put('q3.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE t (acc TEXT, status TEXT, usd REAL)'); c.executemany('INSERT INTO t VALUES (?,?,?)', [('a', 'ok', 47850.25), ('b', 'ok', 2296.47)])
print(pd.read_sql_query('SELECT acc, COUNT(*) AS n, SUM(usd) AS total FROM t GROUP BY acc', c))`)
  put('q4.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE t (acc TEXT, status TEXT)'); c.executemany('INSERT INTO t VALUES (?,?)', [('a', 'ok'), ('a', 'ok'), ('b', 'ok')])
print(pd.read_sql_query('SELECT acc, COUNT(DISTINCT status) AS n FROM t GROUP BY acc', c))`)
  check(/total is 50146\.72\b/.test(asked103('q3.py')) && !/GROUP BY/.test(asked103('q4.py')), '103: the total keeps its cents, and a count of different values is no count of rows', [asked103('q3.py'), asked103('q4.py')])
  put('q5.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE t (acc TEXT, n INTEGER)'); c.executemany('INSERT INTO t VALUES (?,?)', [('a', 1234567890123400), ('b', 58)])
print(pd.read_sql_query('SELECT acc, COUNT(acc), SUM(n) AS total FROM t GROUP BY acc', c))`)
  put('q6.py', `import sqlite3, pandas as pd
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE t (acc TEXT, status TEXT)'); c.executemany('INSERT INTO t VALUES (?,?)', [('a', 'ok'), ('b', 'late')])
print(pd.read_sql_query('SELECT acc, status, COUNT(acc) FROM t GROUP BY acc, status', c))`)
  // 103: DuckDB offers ANY_VALUE for the ID beside the highest value, and that is the ID of some other row.
  fs.writeFileSync(path.join(dir, 'peak.py'), 'import duckdb\nc = duckdb.connect()\nc.execute("CREATE TABLE t AS SELECT * FROM (VALUES (1, 5), (2, 9)) v(id, ms)")\nprint(c.execute("SELECT MAX(ms) AS peak, id FROM t").fetchall())\n')
  check(/arg_max\(other, x\)/.test(asked103('peak.py')) && /lowest ORDER BY x LIMIT 1/.test(asked103('peak.py')), '103: the ID of the highest or lowest value comes from its own row', asked103('peak.py'))
  // 95: the model took a marker in the text for the hash of the file.
  put('drop/sample.txt', 'abc'); const hashed = async (ask) => (await settled(ask)).messages
  check(/drop\/sample\.txt = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\./.test(await hashed('Look at drop/sample.txt and give me the file hash')) && !/ba7816bf/.test(await hashed('Look at drop/sample.txt and make a hash map from it')) && !/worked out the SHA/.test(await hashed('Give me the SHA-256 of drop/none.txt'))
    && !/worked out the SHA/.test(await hashed('Change drop/sample.txt so that the code uses sha256 instead of md5')) && !/worked out the SHA/.test(await hashed('What is the MD5 checksum of drop/sample.txt?')) && /worked out the SHA/.test(await hashed('Look at drop/sample.txt and write a report to out.md with the file hash of drop/sample.txt')) && !/worked out the SHA/.test(await hashed('Replace a by b in drop/sample.txt and give me the SHA-256 of drop/sample.txt')), '95: the hash of a named file is worked out by the app')
  check(/All 2 lines together are 2/.test(asked103('q6.py')), '103: a count of one of the columns of the group is one of rows too', asked103('q6.py'))
  check(/total is 1234567890123458\b/.test(asked103('q5.py')), '103: a count of the group itself is one of rows, and a large total keeps every digit', asked103('q5.py'))
  // A correction of the last script, with the names that the edit tool uses.
  const script = 'import csv\nprs = PR()\nfor i in range(3):\n    print(i)\n', ranBefore = [{ role: 'assistant', content: '', tool_calls: [{ id: 'r1', function: { name: 'run_python', arguments: JSON.stringify({ code: script }) } }] }]
  const corrected = (args) => { const c = { id: 'r2', function: { name: 'run_python', arguments: JSON.stringify(args) } }; app('script-change.cjs').expand(c, ranBefore, new Map()); return JSON.parse(c.function.arguments).code }
  const right = script.replace('PR()', 'Presentation()')
  check([{ change: [{ old: 'prs = PR()', new: 'prs = Presentation()' }] }, { change: [{ old_string: 'prs = PR()', new_string: 'prs = Presentation()' }] }, { change: { find: 'PR()', replace: 'Presentation()' } }, { old_string: 'prs = PR()', new_string: 'prs = Presentation()' }, { change: [{ line: 2, new: 'prs = Presentation()' }] }].every((a) => corrected(a) === right), 'a correction counts with every usual name', corrected({ old_string: 'prs = PR()', new_string: 'prs = Presentation()' }))
  check(corrected({ change: [{ line: 4, new: 'print(i + 1)' }] }) === script.replace('print(i)', 'print(i + 1)') && /it only holds new/.test(corrected({ change: [{ new: 'x' }] })), 'a line given by its number keeps its place, and a missing text is named')
  // 82: a part of a file that stays as it is does not lock the file that is to be changed.
  for (const f of ['roadmap.pptx', 'prices.csv', 'main.py']) put(f, 'x')
  const locked = (ask) => app('protected.cjs').guarded([user(ask)], dir, turn()).map((x) => path.basename(x.path)).join()
  check(!locked("Update roadmap.pptx in place: keep Slide 1 cover styling intact, update Slide 2 from 'Beta' to 'GA Launch', and add Slide 4.") && !locked('Edit roadmap.pptx: leave the title page as it is, and fix the typos'), '82: a slide that stays does not lock the presentation')
  check(locked('Fix main.py: do not change prices.csv') === 'prices.csv' && locked('Change prices.csv, never touch the original') === 'prices.csv' && locked('Do not change roadmap.pptx, save the new version as v2.pptx') === 'roadmap.pptx' && locked('Update prices.csv: leave the file itself unchanged and write b.csv') === 'prices.csv', '82: a file that must stay is still locked, and only that one')
  // 132: the sentence before ended inside a quote, so the rule was not seen, and the original was changed.
  check(locked('Edit roadmap.pptx in a new copy: add a slide that says "Reviewed on 5 January 2027." roadmap.pptx must remain unchanged.') === 'roadmap.pptx' && locked('Edit roadmap.pptx in a new copy and add a slide') === 'roadmap.pptx' && !locked('Put the old text of main.py in a copy and update main.py') && !locked('Add a line that says "Hello." to main.py') && !locked('Edit main.py in a new copy, then replace main.py with it'), '132: what is to be changed in a copy stays as it is itself')
  for (const ask of ['Save main.py as a copy first, then change the title in main.py.', 'Save main.py as a copy and then fix the spelling in the original.', 'Put the rows of prices.csv into roadmap.pptx as a copy.', 'Edit main.py in a new copy and then copy it back over main.py.', 'Edit prices.csv in a new copy. Then add the line to prices.csv.']) check(!locked(ask), '132: what the person orders is not locked: ' + ask, locked(ask))
  for (const ask of ['Edit prices.csv in a new copy: replace 2025 with 2026.', 'Update the totals in prices.csv in a separate copy, please.']) check(locked(ask) === 'prices.csv', '132: the original stays: ' + ask, locked(ask))
  const next = (ask) => app('protected.cjs').guarded([user('Edit prices.csv in a new copy: add a line.'), { role: 'assistant', content: 'Done, the copy is prices 2.csv.' }, user(ask)], dir, turn()).length
  check(!next('Now add the same line to prices.csv.') && !next('Great, now do the same in the original.') && next('Thanks, and one more line.') === 1, '132: the next message can order the change')
  const { copyOf } = app('file-place.cjs')
  check(['Here is a copy of main.py. Write a summary.', 'Copy main.py to the folder old and write a new script.', 'Do not copy main.py, write a new one.'].every((a) => !copyOf(a, dir, path.join(dir, 'other.py'))) && ['Make a copy of main.py, call it other.py, and change it.', 'Copy main.py to other.py'].every((a) => copyOf(a, dir, path.join(dir, 'other.py')) === 'main.py') && copyOf('Edit main.py in a new copy: change the city to New York.', dir, path.join(dir, 'main_new_york.py')) === 'main.py', '132: only a file that is to be a copy counts as one')
  // Only the first place that names the file counted, so nobody said how a real copy is made.
  const other = (a) => copyOf(a, dir, path.join(dir, 'other.py'))
  check(['Change the title in main.py first, then copy main.py to other.py.', 'Make a copy of main.py first, called other.py, then change main.py.'].every((a) => other(a) === 'main.py') && !other('Read main.py. Copy the first function of main.py to other.py.') && !other('Copy main.py to old/main.py and then make other.py from main.py.'), 'every place that names the file counts')
  // A right summary was called a damaged copy: "lost the sheet Costs".
  check(!copyOf('Make a backup copy of main.py, then write a summary into a new file.', dir, path.join(dir, 'main_summary.py')) && !copyOf('Save main.py as a copy first, then write a letter about it.', dir, path.join(dir, 'letter.py')) && copyOf('Edit main.py in a new copy.', dir, path.join(dir, 'main_final.py')) === 'main.py', 'another file of the same job is no copy')
  // "Copy budget.xlsx to backup/budget.xlsx": with the same name in another folder nobody saw that it is a copy, and the backup was put together by hand.
  const old2 = (a, to = 'old') => copyOf(a, dir, path.join(dir, to, 'main.py'))
  check(['Copy main.py to old/main.py, then change main.py.', 'Copy main.py to old\\main.py', 'Make a backup of main.py in the folder old.', 'Back up main.py first.'].every((a) => old2(a) === 'main.py') && !old2('Copy main.py to old/main.py, then make new/main.py with only the first function.', 'new') && !old2('Do not back up main.py, write old/main.py anew.') && !old2('Copy the first function of main.py to old/main.py.') && old2('Copy main.py into the folder monday.', 'monday') === 'main.py' && old2('Create a folder called January and copy main.py into it.', 'January') === 'main.py' && !old2('Back up main.py. Then write another main.py in the folder garden.', 'garden'), 'a backup in another folder is a copy')
  // A copy put together from the text or from one sheet had lost the table and the other sheets, and nobody said so.
  spawnSync(python, ['-c', `import docx, openpyxl
d = docx.Document(); d.add_paragraph('Terms'); d.save('terms v2.docx'); d.add_table(2, 2); d.save('terms.docx')
w = openpyxl.Workbook(); w.active.append(['a', 1]); w.save('plan v2.xlsx'); w.create_sheet('Team').append(['b']); w.save('plan.xlsx')
import os, shutil
from openpyxl.comments import Comment
from openpyxl.styles import PatternFill
os.mkdir('old'); [shutil.copy2('plan.xlsx', f) for f in ('goal.xlsx', 'old/goal.xlsx', 'goal backup.xlsx')]
w.save('cost final.xlsx'); w.active['A1'].fill = PatternFill('solid', fgColor='FFCC00'); w.active['B1'].comment = Comment('new', 'x'); w.save('cost.xlsx'); shutil.copy2('cost.xlsx', 'cost backup.xlsx'); shutil.copyfile('cost final.xlsx', 'old/cost.xlsx'); w.create_sheet('Costs'); del w['Team']; w.save('goal.xlsx')
for f in ('cost final.xlsx', 'terms v2.docx', 'plan v2.xlsx'): shutil.copyfile(f, 'x'); os.replace('x', f)`], { cwd: dir })
  const { defects, twin } = app('defects.cjs'), copies = (file, ask) => defects(path.join(dir, file), { about: ask, asked: ask, twin: twin(path.join(dir, file), ask, dir, 0) }).join('; ')
  check(/has none of the 1 tables and pictures of terms\.docx/.test(copies('terms v2.docx', 'Edit terms.docx in a new copy: add a line')) && /lost the sheet "?Team/.test(copies('plan v2.xlsx', 'Make a copy of plan.xlsx named plan v2.xlsx')) && !/lost the sheet/.test(copies('plan v2.xlsx', 'Make plan v2.xlsx from plan.xlsx with the first sheet')), '132: a copy that lost something is named', [copies('terms v2.docx', 'Edit terms.docx in a new copy: add a line'), copies('plan v2.xlsx', 'Make a copy of plan.xlsx named plan v2.xlsx')])
  // Put together from its cells, a copy had every number, but no color and no note. A good backup was called damaged once the original had a new sheet.
  const bare = copies('cost final.xlsx', 'Copy cost.xlsx to cost final.xlsx')
  check(/none of the notes and colors of cost\.xlsx/.test(bare) && !copies('cost backup.xlsx', 'Copy cost.xlsx to cost backup.xlsx') && !copies('cost final.xlsx', 'Copy cost.xlsx to cost final.xlsx without colors') && !copies('plan v2.xlsx', 'Copy plan.xlsx to plan v2.xlsx with only the first sheet'), 'a copy without its look is named, one that was changed as ordered is not', bare)
  const same = (ask) => defects(path.join(dir, 'old/cost.xlsx'), { about: ask, asked: ask, folder: dir, twin: twin(path.join(dir, 'old/cost.xlsx'), ask, dir, 0) }).join('; ')
  check(/none of the notes and colors of cost\.xlsx/.test(same('Copy cost.xlsx to old/cost.xlsx')) && !same('Put the numbers of cost.xlsx into old/cost.xlsx'), 'a backup without its look is named', same('Copy cost.xlsx to old/cost.xlsx'))
  // Neither is the backup measured by the changed original, nor the original by its backup.
  const unharmed = ['goal backup.xlsx', 'old/goal.xlsx', 'goal.xlsx'].map((f) => copies(f, `Copy goal.xlsx to ${f === 'goal.xlsx' ? 'old/goal.xlsx' : f}, then put a sheet Costs in the place of Team in goal.xlsx`))
  check(!unharmed.join(''), 'a backup and its original are no copies of each other once one was changed', unharmed)
  // "Raise the rent to 1300 for the plan" changed what was paid as well, and the answer said done. Both can be meant, so the person sees both cells and nothing is called wrong.
  spawnSync(python, ['-c', `import openpyxl
def book(name, change=lambda s: None):
    w = openpyxl.Workbook(); s = w.active; s.title = 'Budget'
    for r in (['Item', 'Plan', 'Actual', 'Share', 'Note'], ['Rent', 1200, 1210, '=B2/B4', 'open'], ['Food', 400, 455, '=B3/B4', None], ['Food', 1300, 1300, '=B4/B4', None]): s.append(r)
    for c in ('B2', 'C2'): s[c].number_format = '$#,##0'
    change(s); w.save(name)
def put(**cells):
    def change(s):
        for c, v in cells.items(): s[c] = v
    return change
book('rent.xlsx'); book('both.xlsx', put(B2=1300, C2=1300)); book('one.xlsx', put(B2=1300)); book('two.xlsx', put(B2=1300, C2=1250)); book('sum.xlsx', put(B2=1300, C2='=B2'))
book('more.xlsx', put(B2=1300, C2=1300, B3=420)); book('gone.xlsx', lambda s: s.delete_rows(3)); book('same.xlsx', put(B2=1300, C2=1300, C1='Plan')); book('rows.xlsx', put(B2=1300, B3=1300)); book('late.xlsx', put(B4=1400, C4=1400))
for name, price in (('gas.xlsx', 1.789), ('gas2.xlsx', 1.785)):
    book(name, lambda s: (put(B2=price, C2=price)(s), s.parent.create_sheet('Plan 2027')))
for name, code in (('code.xlsx', 4006381333931), ('code2.xlsx', 4006381333948)):
    book(name, put(B4=code, C4=code))
for name, rent in (('years.xlsx', 1200), ('years2.xlsx', 1300)):
    book(name, lambda s: (put(B1='closed', C1='open', B2=rent, C2=rent)(s), s.insert_rows(1), put(B1=2025, C1=2026)(s)))`], { cwd: dir })
  const place = (f) => path.join(dir, f), pair = (f) => app('as-asked.cjs').twice(place('rent.xlsx'), place(f)), quiet = ['rent.xlsx', 'one.xlsx', 'two.xlsx', 'sum.xlsx', 'more.xlsx', 'gone.xlsx', 'same.xlsx', 'rows.xlsx'].filter((f) => fs.existsSync(place(f)) && !pair(f))
  const versus = (a, b) => app('as-asked.cjs').twice(place(a), place(b))
  check(JSON.stringify(versus('gas.xlsx', 'gas2.xlsx')) === '{"sheet":"Budget","row":"Rent","now":"1.785","cells":[{"head":"Plan","was":"1.789"},{"head":"Actual","was":"1.789"}]}' && fs.existsSync(place('years.xlsx')) && versus('years.xlsx', 'years2.xlsx') === null, 'small numbers are not rounded, and years stay the headings', [versus('gas.xlsx', 'gas2.xlsx'), versus('years.xlsx', 'years2.xlsx')])
  check(versus('code.xlsx', 'code2.xlsx')?.now === '4006381333948' && versus('code.xlsx', 'code2.xlsx').cells[0].was === '4006381333931', 'long numbers keep every digit', versus('code.xlsx', 'code2.xlsx'))
  check(JSON.stringify(pair('both.xlsx')) === '{"sheet":"","row":"Rent","now":"$1,300","cells":[{"head":"Plan","was":"$1,200"},{"head":"Actual","was":"$1,210"}]}' && quiet.length === 8, 'the same new number under two headings', [pair('both.xlsx'), quiet])
  check(pair('late.xlsx')?.row === 'Food' && pair('late.xlsx').cells[0].was === '1300', 'a row further down', pair('late.xlsx'))
  const rent = turn(), raise = [user('Raise the rent in rent.xlsx to 1300 for the plan.'), ...step('edit', { file_path: 'rent.xlsx', old_string: 'Rent | 1200 | 1210', new_string: 'Rent | 1300 | 1300' }, 'The file has been updated')]
  app('local-tools.cjs').recordPreMutation('rent', 'edit', place('rent.xlsx')); fs.copyFileSync(place('both.xlsx'), place('rent.xlsx'))
  check(notice(raise, 'Done.', rent).includes('> **Changed in two places:** in rent.xlsx, "Rent" is now $1,300 under "Plan" ($1,200 before) and under "Actual" ($1,210 before).'), 'the person sees both cells', notice(raise, 'Done.', rent))
  fs.copyFileSync(place('one.xlsx'), place('rent.xlsx')); check(!/two places/.test(notice(raise, 'Done.', rent)), 'one cell needs no line', notice(raise, 'Done.', rent))
  // 125: the answer after a broken step does not work anything out by itself.
  const journal = app('turn-journal.cjs'), broken = turn(), log = step('read', { file_path: 'a.log' }, '1: powershell -EncodedCommand SQBuAHYA'); journal.observe(broken, 'Decode the command', [user('Decode the command'), ...log], log[0].tool_calls, new Map([[log[1].tool_call_id, log[1]]]))
  const asked = JSON.stringify(journal.answer(broken, true) || '')
  check(/Never decode Base64/.test(asked) && /was not done/.test(asked), '125: what no step has worked out is named as open', asked)
  // 411: the answer after a broken step named the tools of the app, because it was given their names.
  const wrote411 = [step('run_python', { code: 'x' }, '{"exitCode":0,"stdout":"74 lines","fileChanges":["changed report.docx"]}'), step('doc_analytics', { action: 'build_slides', outputPath: 'survey.pptx' }, '{"created":"survey.pptx","slideCount":2,"missing":"3 slides. Do it with doc_analytics build_slides, not with run_python"}'), step('read', { file_path: 'staff_ids.txt' }, 'S-101')]
  const stopped = turn(), all411 = wrote411.flat()
  journal.observe(stopped, 'Make 5 slides', [user('Make 5 slides'), ...all411], wrote411.map((s) => s[0].tool_calls[0]), new Map(wrote411.map((s) => [s[1].tool_call_id, s[1]])))
  const told411 = journal.answer(stopped, true), sent411 = JSON.stringify(told411)
  check(told411 && !/run_python|doc_analytics|build_slides|"name"/.test(sent411) && /making a presentation/.test(sent411) && /running a script/.test(sent411) && /reading a file/.test(sent411), '411: the last answer gets no name of a tool', sent411)
  check(/report\.docx/.test(sent411) && /slideCount\D*2/.test(sent411) && /never the tools/.test(told411[0].content), '411: what was done and what is missing stays', sent411)
}
// Rules on words are easily too wide. Each one with what it is for and with ordinary requests beside it.
async function wide() {
  const all = async (list, fn, want, what) => { for (const x of list) { const got = await fn(x); check(got === want, what, [x, got]) } }
  // A page that is only read gets no order to click, and a real order keeps it.
  const told = async (ask) => { let k = 0; const messages = [user(ask + ' on https://a.example'), ...step('web_browser', { action: 'open', url: 'https://a.example' }, 'One 9, two 19')]; await final.resume({ json: async (_u, b) => { if (/only read so far/.test(JSON.stringify(b.messages))) k++; return {} } }, { messages, tools: [{ function: { name: 'web_browser' } }] }, { messages }, { folder: dir, turn: {}, said: 'Here it is: one for 9 and two for 19.', room: 9000 }); return k > 0 }
  await all(['stop sending me these emails', 'change phone number to 0123', 'book hotel in Rome for two nights', 'set status to away', 'reply yes to the invitation'], told, true, 'an order on a page is carried out')
  await all(['book list', 'request form', 'change log', 'archive of newsletters', 'cancel policy'], told, false, 'a thing on a page is only read')
  // Who asked for a repair hears the truth when no file was changed. A report of what others did stays.
  const shown = async (ask, answer) => { const { watch, guard } = app('claims.cjs'), found = watch({ ask, messages: [user(ask), ...step('read', { file_path: 'x.csv' }, '1: a,b\n2: 1,2')], folder: dir }), sse = [...answer.match(/[\s\S]{1,7}/g).map((t) => ({ delta: { content: t }, finish_reason: null })), { delta: {}, finish_reason: 'stop' }].map((c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n').join('') + 'data: [DONE]\n\n'; let out = ''; for await (const c of guard((async function* () { yield Buffer.from(sse) })(), found)) for (const l of String(c).split('\n\n')) if (l.startsWith('data: {')) out += JSON.parse(l.slice(6)).choices[0].delta.content || ''; return out.includes(answer) }
  for (const [ask, answer] of [['Correct the prices in till.csv for all entries after 4 March', 'The prices have been corrected for all entries after 4 March.'], ['Fix the login bug in app.js', 'The login bug has been fixed in the latest build.'], ['Correct the dates in schedule.md according to my notes', 'According to your notes, the dates in schedule.md have been corrected.']]) check(!(await shown(ask, answer)), 'a repair that nobody made is not told', answer)
  for (const [ask, answer] of [['What happened to nb-204?', 'The update has been applied on nb-204 on 4 March.'], ['What does the ticket say?', 'The ticket has been resolved by anna.berg.'], ['What does the README say about the crash?', 'The README says that the crash has been fixed.']]) check(await shown(ask, answer), 'a report of what others did stays', answer)
  // Own names stay in the house, public addresses may be looked up.
  const go = async (ask) => { const engine = { json: async (at, b) => (at === '/tokenize' ? { tokens: [1] } : b?.max_tokens === 1 ? { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: 'K', logprob: -0.1 }] }] } }] } : { timings: { predicted_per_second: 90 }, choices: [{ logprobs: { content: Array(10).fill({ logprob: -0.6 }) } }] }) }, body = { messages: [{ role: 'system', content: 's' }, user(ask)], tools: ['read', 'grep', 'research_web'].map((name) => ({ function: { name } })), tool_choice: 'auto' }, t = {}; await app('truth.cjs').prepare({ engine, body, turn: t, ask, folder: dir, mode: 'work', signal: new AbortController().signal, used: 100 }); return /do not search the web for it/.test(t.truth?.note || '') ? 'own' : /research_web now/.test(t.truth?.note || '') ? 'web' : 'none' }
  await all(['Who owns FIN-WS-07?', 'Who is logged in on NB-204?', 'Who owns the laptop LAPTOP-8H2KD93J?', 'What happened in INC-2026-17?', 'Who opened ticket SEC-1042?', 'Who is jane.doe@corp.example?'], go, 'own', 'an own name is not sent to the web')
  await all(['What is no-reply@accounts.google.com?', 'Who created the computer PDP-11?', 'Who owns WD-40?', 'What is SHA-256?'], go, 'web', 'what the world knows may be looked up')
  // What a person says about themselves is kept, a pasted letter is not.
  const facts = (t) => app('about-me.cjs').sentences(t).join(' ')
  await all(['Hello My name is Sam, I work at Siemens.', 'Hi Im Sam, a nurse from Leeds.', 'Antworte mir immer auf Deutsch.\nIch bin Lehrer in Kiel.'], (t) => /Sam|Lehrer/.test(facts(t)), true, 'who introduces themselves is heard')
  await all(['Hallo liebe Frau Meier,\nich arbeite bei Bauhaus und wohne in Linz.', 'Dear Sir,\nmy name is Petra Klein and I live in Linz.'], (t) => /Linz|Petra/.test(facts(t)), false, 'the writer of a letter is somebody else')
  // Sums over many pasted lines go to a script, questions of meaning do not.
  const bank = Array.from({ length: 40 }, (_, i) => `2026-12-${String(1 + (i % 28)).padStart(2, '0')};Shop ${i};${(i * 7.35).toFixed(2)}`).join('\n'), hint = (q) => !!app('harness-intel.cjs').calculationHint(bank + '\n\n' + q, [], new Map())
  await all(['Did I pay anything twice?', 'What are these amounts in total?', 'Why is the total wrong?', 'What is the highest amount and what is it for?'], hint, true, 'a sum over many lines needs a script')
  await all(['What does the latest line mean?', 'What caused the latest error?', 'Tell me what the latest error means'], hint, false, 'a question of meaning needs none')
  // Values of today: one that is shown vouches for its sentence, and a page from the web is no log.
  const live = app('live-facts.cjs'), web = [{ ok: true, name: 'run_python', args: '{"code":"import requests; print(requests.get(\'https://tides.example\').text)"}', said: '2026-12-24 03:12 high\n2026-12-24 09:25 low' }], own = [{ ok: true, name: 'read', args: '{"file_path":"auth.log"}', said: '1: 2026-12-24T08:14:02Z login' }]
  check(!live.worked(web) && live.worked(own) && live.worked([{ ok: true, name: 'read', args: '{"file_path":"events.csv"}', said: '04.03.2026 08:14:02 login\n04.03.2026 08:15:02 login' }]), 'only a log of the person counts as one')
  const seen = live.evidence([{ role: 'tool', content: '09:12 sale 4.00\n17:40 sale 6.50' }])
  check(!live.unproven('You sold for 10.50 EUR between 09:12 and 17:40.', seen, true).length && live.unproven('It costs 99.00 EUR.', seen, true).length === 1, 'a shown time still vouches for its sentence, and a price is still looked up')
  // A second function with the same name replaces the first one without a word.
  for (const f of fs.readdirSync(path.dirname(python)).filter((n) => /^(?:fc_\w+|read_any)\.py$/.test(n))) { const names = fs.readFileSync(path.join(path.dirname(python), f), 'utf8').match(/^(?:async )?def \w+/gm) || []; check(new Set(names).size === names.length, 'two functions with one name in ' + f, names.filter((n, i) => names.indexOf(n) !== i)) }
}
run().then(newest).then(batch).then(wide).catch((e) => failed.push(e.stack)).finally(() => {
  try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
  console.log(failed.length ? `${failed.length} of ${count} failed:\n` + failed.join('\n') : `ok, ${count} checks`)
  process.exitCode = failed.length ? 1 : 0
  assert.equal(failed.length, 0, failed[0])
})
