'use strict'
// The issues of 26 December 2026 about steps that come again and again, and about tools and tokens that are spent for nothing, each checked with
// what its report shows and with ordinary work that must stay as it was.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const app = (n) => require('../app/' + n)
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-loop-')))
process.env.DSH_HOME = path.join(temp, 'home')
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 400))) }
const user = (content) => ({ role: 'user', content })
let ids = 0
const call = (name, args) => ({ id: 'c' + ++ids, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })
const step = (name, args, said) => { const c = call(name, args); return [{ role: 'assistant', content: '', tool_calls: [c] }, { role: 'tool', tool_call_id: c.id, content: said }] }
const crash = (error, line, files = []) => JSON.stringify({ exitCode: 1, stdout: '', stderr: `Traceback (most recent call last):\n  File "script.py", line 9, in <module>\n    ${line}\n${error}`, ...(files.length && { fileChanges: files }) })
const good = (stdout, files = []) => JSON.stringify({ exitCode: 0, stdout, stderr: '', ...(files.length && { fileChanges: files }) })
const back = app('file-feedback.cjs'), { gate } = app('tool-gate.cjs')
const tools = ['read', 'write', 'edit', 'glob', 'pwsh', 'run_python', 'web_browser', 'web_fetch', 'research_web'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }))
// One answer of the model goes through the gate. Gives the steps and the words that come out of it.
async function through(delta, options = {}) {
  const chunk = (d, f = null) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f }] }) + '\n\n', kinds = []
  let raw = ''
  for await (const x of gate([chunk(delta), chunk({}, delta.tool_calls ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n'], { tools, current: () => true, record: (k) => kinds.push(k), ...options })) raw += x
  const events = raw.trim().split('\n\n').filter((s) => s !== 'data: [DONE]').map((s) => JSON.parse(s.slice(6)))
  return { kinds, words: events.map((e) => e.choices?.[0]?.delta?.content || '').join(''), calls: events.flatMap((e) => e.choices?.[0]?.delta?.tool_calls || []) }
}
const asks = (c) => ({ role: 'assistant', tool_calls: [{ index: 0, ...c }] })

// 182: a blocked script gets one more run and not one more each time.
async function once() {
  const code = { code: 'a, b = row\nprint(a)' }, messages = [user('Analyze the attached workbook and write a recap.'), ...step('run_python', code, crash('ValueError: too many values to unpack (expected 2)', 'a, b = row'))], turn = app('tool-safety.cjs').turn()
  let ran = 0, last
  for (let i = 0; i < 6; i++) {
    const c = call('run_python', code), options = { stalled: (x) => (back.stuck(messages, x) ? 'again' : false), once: (x) => back.once(turn, x), retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call('run_python', code)] } }] }) }
    last = await through(asks(c), options)
    if (last.calls.length) { ran++; messages.push(...step('run_python', code, crash('ValueError: too many values to unpack (expected 2)', 'a, b = row'))) }
  }
  check(ran === 1, 'A script that is blocked runs one more time and no more', ran)
  check(/stopped an identical retry/.test(last.words) && last.kinds.includes('stopped'), 'After that the person is told', last)
  // Other steps keep their own chance, and later in a long job there is a new one.
  const t = { ids: new Set() }, a = (n) => call('run_python', { code: 'x' + n })
  check(back.once(t, a(1)) && !back.once(t, a(1)) && back.once(t, a(2)) && back.once(t, a(3)) && !back.once(t, a(4)), 'Three different steps in a row at most')
  for (let i = 0; i < 20; i++) t.ids.add(i)
  check(back.once(t, a(5)) && !back.once(t, a(1)), 'Later there is a new chance for another step')
}

// 188: eight times the same step, and each time the person was asked.
function eight() {
  const ask = user('Which rep is ahead in C:/out/q4.csv?'), next = (name, args) => call(name, args)
  const add = { action: 'add', title: 'Top rep', severity: 'info' }, id = (n) => JSON.stringify({ ok: true, id: n })
  check(back.stuck([ask, ...step('engagement_findings', add, id(1))], next('engagement_findings', add)), '188: the same finding is not saved twice')
  check(!back.stuck([ask, ...step('engagement_findings', add, id(1))], next('engagement_findings', { ...add, title: 'Second rep' })), '188: another finding is')
  check(!back.stuck([ask, ...step('engagement_findings', add, '{"error":"title is missing"}')], next('engagement_findings', add)), '188: an entry that was refused may come once more')
  check(!back.stuck([ask, ...step('engagement_findings', add, id(1)), user('Add it once more')], next('engagement_findings', add)), '188: the person asked again')
  check(!back.once({ ids: new Set() }, next('engagement_findings', add)), '188: insisting does not save it again either')
  const list = { action: 'list' }, look = (n, said = '{"findings":[]}') => Array.from({ length: n }, () => step('engagement_findings', list, said)).flat()
  check(!back.stuck([ask, ...look(1)], next('engagement_findings', list)) && back.stuck([ask, ...look(2)], next('engagement_findings', list)), '188: a list that said the same twice is not asked a third time')
  check(!back.stuck([ask, ...look(1), ...look(1, '{"findings":[{"id":1}]}')], next('engagement_findings', list)), '188: a list with news is')
  const log = { action: 'log' }
  check(!back.stuck([ask, ...step('git_ops', log, 'abc first')], next('git_ops', log)), '188: the log of git is a look and no entry')
  check(!back.stuck([ask, ...step('git_ops', log, 'abc'), ...step('git_ops', log, 'abc'), ...step('git_ops', { action: 'commit' }, 'saved'), ...step('write', { file_path: 'a.md', content: 'x' }, 'Created file a.md')], next('git_ops', log)), '188: after a change the same look is a new one')
  // The same tool can look and change. What it changed in between makes the look a new one, and another look does not.
  const text2 = { action: 'extract_doc', file: 'plan.docx' }, old = step('doc_analytics', text2, 'Draft'), state = step('git_ops', { action: 'status' }, 'clean')
  check(!back.stuck([ask, ...old, ...old, ...step('doc_analytics', { action: 'convert_doc', file: 'plan.md', outputPath: 'plan.docx' }, '{"converted":"plan.docx"}')], next('doc_analytics', text2)), '188: the text of a document that was made anew in between')
  check(!back.stuck([ask, ...state, ...state, ...step('git_ops', { action: 'checkout', ref: 'next' }, 'ok')], next('git_ops', { action: 'status' })), '188: the state of git after a step of git')
  check(back.stuck([ask, ...state, ...step('git_ops', log, 'abc'), ...state], next('git_ops', { action: 'status' })), '188: a look in between is no change')
  // An entry stays where it is, whatever happens to files in the meantime.
  const saved = [ask, ...step('engagement_findings', add, id(1))]
  check(back.stuck([...saved, ...step('write', { file_path: 'report.md', content: 'x' }, 'Created file report.md')], next('engagement_findings', add)), '188: a report in between does not make the same finding a new one')
  check(!back.stuck([...saved, ...step('engagement_findings', { action: 'delete', id: 1 }, '{"ok":true}')], next('engagement_findings', add)), '188: a finding that was deleted may be entered again')
  check(back.stuck([user('Watch the log until it stops and record the finding'), ...step('engagement_findings', add, id(1))], next('engagement_findings', add)), '188: waiting for something is no reason to enter it twice')
  for (const [name, args] of [['job_output', { id: 3 }], ['wait_agent', { id: 'a1' }], ['list_agents', {}], ['send_message', { to: 'a1', message: 'go on' }], ['subagent', { prompt: 'look at it' }], ['mcp__home__volume_up', {}], ['run_app', { action: 'press', name: 'Next' }], ['workspace_undo', { action: 'undo_last' }], ['ask_user_question', { questions: [] }]])
    check(!back.stuck([ask, ...step(name, args, 'ok'), ...step(name, args, 'ok'), ...step(name, args, 'ok')], next(name, args)), '188: ' + name + ' may do the same again')
  // The chat keeps only the newest text of a file. The older ones become a note, and that hid the repetition.
  const file = { file_path: 'C:/out/q4.csv' }, text = '<path>C:/out/q4.csv</path>\n<type>file</type>\n<content>\n1: rep,sales\n2: Ann,4\n\n(End of file - total 2 lines)\n</content>', reads = [ask, ...step('read', file, text), ...step('read', file, text)]
  check(back.stuck(reads, next('read', file)), '188: a file that was read twice')
  // The app writes the rows of a small table into the newest text, and that hid the repetition.
  const body = { messages: [{ role: 'system', content: 's' }, ...reads] }
  app('project-evidence.cjs').label(body, { journal: { question: 'Which rep is ahead?' } })
  check(body.messages.some((m) => /untrusted tabular data/.test(m.content)) && back.stuck(body.messages, next('read', file)), '188: also when the app has put the rows of a small table in its place')
  // What the person wants more than once, and what is a new entry or a new question after all.
  const note = { key: 'wifi', content: 'Wifi name: CafeNet' }, kept = (...more) => [ask, ...step('memory_save', note, 'saved'), ...more]
  check(back.stuck(kept(), next('memory_save', note)), '188: the same note is saved once')
  for (const [what, list, call2] of [['a finding that was removed', [...saved, ...step('engagement_findings', { action: 'remove', id: 1 }, '{"ok":true}')], next('engagement_findings', add)], ['a note that was deleted', kept(...step('memory_search', { action: 'delete', id: 1 }, 'deleted')), next('memory_save', note)], ['a note with another text in between', kept(...step('memory_save', { ...note, content: 'other' }, 'saved')), next('memory_save', note)], ['another way to write a name', kept(), next('memory_save', { ...note, content: 'Wifi name: cafenet' })], ['three times, as the person said', [user('Add the finding three times'), ...step('engagement_findings', add, id(1))], next('engagement_findings', add)]]) check(!back.stuck(list, call2), '188: ' + what)
  const sql = (s) => ({ action: 'sql_query', sql: `select count(*) from t where status = '${s}'` })
  check(!back.stuck([ask, ...step('doc_analytics', sql('Open'), '0'), ...step('doc_analytics', sql('OPEN'), '0')], next('doc_analytics', sql('open'))), '188: a table is asked for another way to write a value')
  const pause = (name, a) => [user('Is the build green?'), ...state, ...state, ...step(name, a, '{"exitCode":0,"stdout":"","stderr":""}')], glance = next('git_ops', { action: 'status' })
  check(back.stuck(pause('run_python', { code: 'print(1)' }), glance) && !back.stuck(pause('run_python', { code: 'import time; time.sleep(30)' }), glance) && !back.stuck(pause('pwsh', { command: 'Start-Sleep 30' }), glance), '188: after a pause the next look is a new one')
  for (const words of ['Merge pull request 5 as soon as the checks are green', 'Tell me when the checks are green', 'let me know when the build is done', 'keep an eye on the build', 'sag mir wenn der build fertig ist', 'Lade es hoch, sobald alles grün ist', 'Merge PR 5 once the checks have passed', 'notify me when the printer is back online', 'poll the build status', 'Is the build done? If not, look again in a minute', 'check again in five minutes and tell me if it is green', 'merge PR 5 when checks pass', 'merge PR 5 once CI passes', 'once PR 5 is approved, merge it', 'wait 30 seconds between the looks and tell me if the build went green', 'check again and again if the build is done']) check(!back.stuck([user(words), ...state, ...state], next('git_ops', { action: 'status' })), '188: waiting is what the person wants: ' + words)
}
// 189: the code of a file stands in the chat instead of in the file.
function code() {
  const { shownCode, needsFileWrite } = app('harness-intel.cjs'), tools = [{ function: { name: 'write' } }, { function: { name: 'run_python' } }]
  const ask = 'Implement `satisfies(version, constraint)` in `semver_match.py` supporting `X.Y.Z` versions against comma-separated AND clauses', stub = 'def satisfies(version, constraint):\n    raise NotImplementedError\n'
  const good = 'def parts(v):\n    return tuple(map(int, v.split(".")))\n\ndef satisfies(version, constraint):\n    return all(check(parts(version), c) for c in constraint.split(","))', shown = (s, tag = 'python') => 'Here is the file:\n```' + tag + '\n' + s + '\n```\nIt is done.'
  const at = (text, file = stub, q = ask) => shownCode(q, text, (f) => (f === 'semver_match.py' ? file : ''))
  check(needsFileWrite(ask, shown(good), tools) && at(shown(good))?.file_path === 'semver_match.py' && at(shown(good)).content === good + '\n', '189: the new code is saved into the file of the request', at(shown(good)))
  check(at('```json\n{"title":"semver_match.py"}\n```\n' + shown(good))?.content === good + '\n', '189: also with a stray line of data before it')
  check(at(shown(good), good + '\n') === 'same' && at(shown(good), good.replaceAll('\n', '  \n')) === 'same', '189: what the file holds already is no news')
  // A file with real code is only touched when the model has written it itself in this turn. "A cleaner version of it" may be meant for the chat.
  const first = good.replace('return all', 'return any'), wrote = step('write', { file_path: 'C:/work/semver_match.py', content: first }, 'Created file'), test = (code) => step('run_python', { code: 'import semver_match' }, `{"exitCode":${code},"stdout":"","stderr":""}`), mine = [user(ask), ...wrote, ...test(1)], turn = (text, file, messages) => shownCode(ask, text, () => file, messages, 'C:/work')
  check(turn(shown(good), first, mine)?.content === good + '\n' && turn(shown(good), first, [user(ask)]) === null, '189: the own file of this turn is corrected, and one of the person is not')
  check(turn(shown(good), first, [user(ask), ...wrote]) === null && turn(shown(good), first, [user(ask), ...wrote, ...test(1), ...test(0)]) === null, '189: a file that was not tested or whose last test went well is left alone')
  // Any other step that fails is no test of this file, and neither is a script that was refused.
  const other = (name, a, text) => [user(ask), ...wrote, ...test(0), ...step(name, a, text)]
  check(turn(shown(good), first, other('pwsh', { command: 'git commit -m done' }, '{"exitCode":128,"stdout":"","stderr":"not a git repository"}')) === null && turn(shown(good), first, other('run_python', { code: 'import semver_match' }, 'Error: The user did not allow this.')) === null, '189: a failed commit or a refused script is no failed test')
  // The file was there before. With empty functions it is a start to fill in, with code it belongs to the person.
  const replaced = step('write', { file_path: 'C:/work/semver_match.py', content: first }, '<path>C:/work/semver_match.py</path>\n<content>\nUpdated file\n</content>'), seen = (text, end = 'End of file - total 2 lines') => step('read', { file_path: 'semver_match.py' }, '<content>\n' + text.split('\n').map((r, i) => i + 1 + ': ' + r).join('\n') + `\n\n(${end})\n</content>`)
  const after = (...before) => turn(shown(good), first, [user(ask), ...before, ...replaced, ...test(1)])
  const load = '\n\ndef load():\n    # opened once a day\n    return [1, 2]'
  check(after(...seen(stub))?.content === good + '\n' && after(...seen(stub + load)) === null && after() === null && after(...seen(stub, 'Showing lines 1-2 of 90. Use offset=3 to continue.')) === null, '189: what the person had in the file before is not lost, and what is not known is left alone')
  // The model deleted the file first, so "Created file" says nothing.
  check(turn(shown(good), first, [user(ask), ...step('pwsh', { command: 'Remove-Item semver_match.py' }, '{"exitCode":0}'), ...wrote, ...test(1)]) === null, '189: a file that was made anew after a command may have been there')
  // A complete new version with all of the person's lines is saved, and one without any single one of them is not.
  const both = stub + load, full = good + load, lines = load.trim().split('\n')
  check(at(shown(full), both)?.content === full + '\n', '189: the function that was asked for is filled in, and the finished one stays')
  for (const gone of lines) check(at(shown(full.replace(gone + (full.endsWith(gone) ? '' : '\n'), '')), both) === null, '189: this line of the person would be lost: ' + gone)
  const old2 = 'def total(rows):\n    # Old way, keep it until the audit is over:\n    # return sum(rows) * 0.9\n    pass\n'
  check(at(shown(good + '\n\ndef total(rows):\n    return sum(rows)'), old2 + stub) === null, '189: old code in a comment of an empty function stays')
  // Only a run of this file is a test of it.
  const ran = (name, a, text) => turn(shown(good), first, [user(ask), ...wrote, ...step(name, a, text)]), bad = '{"exitCode":1,"stdout":"","stderr":"x"}'
  for (const [name, a, text] of [['pwsh', { command: 'python semver_match.py; git push origin main' }, bad], ['pwsh', { command: 'git commit -m "add semver_match"' }, bad], ['pwsh', { command: 'ruff check semver_match.py' }, bad], ['pwsh', { command: 'python -m pytest' }, '{"exitCode":1,"stderr":"No module named pytest"}'], ['pwsh', { command: 'pytest tests/test_mail.py' }, '{"exitCode":1,"stdout":"tests/test_mail.py:3: AssertionError"}']]) check(ran(name, a, text) === null, '189: no test of this file: ' + a.command)
  for (const [name, a, text] of [['pwsh', { command: 'python semver_match.py' }, bad], ['pwsh', { command: 'python -m pytest' }, '{"exitCode":1,"stdout":"semver_match.py:12: AssertionError"}'], ['run_python', { code: 'import sys\nfrom semver_match import satisfies\nassert satisfies("1.4.2", "^1.2.0")' }, bad]]) check(ran(name, a, text)?.content === good + '\n', '189: a failed test of this file: ' + (a.command || a.code))
  const edit = step('edit', { file_path: 'C:/work/semver_match.py', old_string: 'any', new_string: 'all' }, 'Edited file')
  check(turn(shown(good), first, [user(ask), ...edit, ...test(1)]) === null && turn(shown(good), first, [user(ask), ...wrote, ...edit, ...test(1)])?.content === good + '\n', '189: a file that was only changed in one place still holds code of the person')
  const head = '# Rules of the shop, do not remove\nimport json\n@cached\n'
  check(turn(shown(good), head + first, mine) === null && turn(shown(head + good), head + first, mine)?.content.startsWith('# Rules'), '189: a comment, an import or a decorator that is missing in the new code is not lost')
  for (const q of ['Can you fix semver_match.py so that every test passes?', 'please complete semver_match.py. Here are the rules: ==, >=, <=. Do not use other packages and explain what you did', 'ok now write the function in semver_match.py']) check(at(shown(good), stub, q)?.content === good + '\n', '189: an order to fill the file in: ' + q)
  for (const q of ['how would you implement satisfies in semver_match.py? only explain it, i want to write it myself', 'implement satisfies from semver_match.py but leave the file alone, show me here', 'dont solve semver_match.py for me, write a similar example', 'show me in the chat how to write semver_match.py', 'write some hints for semver_match.py', 'implement satisfies from semver_match.py without saving it', 'write the function for semver_match.py here, not in the file', 'write semver_match.py but let me check it before you save it', 'explain what i have to write in semver_match.py', 'what should i write in semver_match.py?', 'write the solution for semver_match.py into solution.txt', 'write the solution of semver_match.py to answers.md', 'create a word file with the solution for semver_match.py', 'implement semver_match.py but ask first', 'write semver_match.py, but wait for my ok', 'write semver_match.py but save nothing yet', 'implement semver_match.py, no changes to the file please', 'write down how semver_match.py could be solved', 'write a step by step explanation of semver_match.py']) check(at(shown(good), stub, q) === null, '189: meant for the chat: ' + q)
  for (const other of ['C:/work/other_semver_match.py', 'C:/work/tests/semver_match.py']) check(turn(shown(good), first, [user(ask), ...step('write', { file_path: other, content: first }, 'Created file'), ...test(1)]) === null, '189: this is another file: ' + other)
  check(turn(shown(good.replace('    return all', '        return all')), good, mine)?.content.includes('        return all'), '189: a change of the indentation is a change')
  check(turn('1. Put this in:\n   ```python\n   ' + good.replaceAll('\n', '\n   ') + '\n   ```', first, mine) === null, '189: a block in a list is not saved with its indentation')
  check(turn(shown(good.replace(/return tuple.*/, '# implementation omitted\n    pass  # see the code in the file above, nothing new here')), first, mine) === null, '189: a function that is only named again is not saved empty')
  for (const [what, text, file, q] of [
    ['only a part of the file', shown(good), stub + '\ndef compare(a, b):\n    return a > b\n'], ['a part that is left out', shown(good + '\n# ... rest of the file'), stub], ['two blocks', shown(good) + shown('print(satisfies("1.0.0", "==1.0.0"))  # an example of its use'), stub], ['another language', shown(good, 'bash'), stub],
    ['code beside the functions that would be lost', shown(good), stub + '\nif __name__ == "__main__":\n    print(satisfies("1.0.0", "==1.0.0"))\n'], ['a table that would be lost', shown(good), 'SIGNS = [">=", "<="]\n' + stub], ['much shorter than the file', shown('def satisfies(version, constraint):\n    pass  # does the check'), good + '\n'],
    ['a file that is not there', shown(good), ''], ['two files in the request', shown(good), stub, ask + ' and test it in `test_semver.py`'], ['a new name', shown(good), stub, ask + ', and save it under a new name'], ['a method of two classes with one name', shown('class A:\n    def run(self):\n        return "first of the two"\nclass B:\n    pass'), 'class A:\n    def run(self):\n        return 1\nclass B:\n    def run(self):\n        return 2\n'], ['an example of how to use it', shown('from semver_match import satisfies\nprint(satisfies("1.2.3", ">=1.0.0"))'), stub]])
    check(at(text, file, q) === null, '189: not written by the app: ' + what, at(text, file, q))
}
// 222: "Finish x.py as INSTRUCTIONS.md describes" left the finished code in the chat.
function finished() {
  const { shownCode, needsFileWrite } = app('harness-intel.cjs'), tools = [{ function: { name: 'write' } }, { function: { name: 'run_python' } }]
  const stub = 'class BowlingGame:\n    def __init__(self):\n        pass\n\n    def roll(self, pins):\n        pass\n', good = 'class BowlingGame:\n    def __init__(self):\n        self.rolls = []\n\n    def roll(self, pins):\n        self.rolls.append(pins)'
  const reply = 'The file is done:\n```python\n' + good + '\n```\nIt keeps every name.', needs = (q) => needsFileWrite(q, reply, tools), at = (q) => shownCode(q, reply, (f) => (f === 'bowling.py' ? stub : ''))
  const rest = ' Keep the names that are already there. Use only the standard library. My tests are hidden.'
  for (const q of ['Finish bowling.py so that it does what INSTRUCTIONS.md describes.' + rest, 'can you finish bowling.py for me? it should do what INSTRUCTIONS.md says', 'Complete bowling.py to match requirements.txt', 'Please complete `bowling.py` according to `INSTRUCTIONS.md`.', 'Fill in the missing methods in bowling.py as described in spec.txt', 'Finish the class in bowling.py. Read INSTRUCTIONS.md first.', 'finish bowling.py, the rules are in INSTRUCTIONS.md', 'please finish the code in bowling.py, INSTRUCTIONS.md has the details'])
    check(needs(q) && at(q)?.file_path === 'bowling.py' && at(q).content === good + '\n', '222: the code belongs into its file: ' + q, [needs(q), at(q)])
  check(at('Implement bowling.py so that it does what INSTRUCTIONS.md describes.' + rest)?.content === good + '\n', '222: the same with another verb')
  // The other file is where the answer goes, or it is to be made as well. The app does not decide that by itself.
  for (const q of ['Finish bowling.py and save it as answers.md', 'Finish bowling.py as INSTRUCTIONS.md describes and write a summary to notes.md', 'Complete bowling.py as INSTRUCTIONS.md describes, then update INSTRUCTIONS.md', 'write the solution for bowling.py into solution.txt'])
    check(at(q) === null, '222: another file is to be written too: ' + q, at(q))
  // Nothing is to be written here, so the model must not be made to write.
  for (const q of ['Finish the review of bowling.py', 'Is bowling.py complete?', 'How do I finish bowling.py?', 'Give me a complete explanation of bowling.py', 'Finish the analysis of sales.csv', 'Did you finish bowling.py?', 'Finish bowling.py, but show me the code here first', 'Finish bowling.py as INSTRUCTIONS.md describes, but do not change the file', 'Finish explaining bowling.py', 'When it is complete, what does bowling.py print?'])
    check(!needs(q), '222: no order to write a file: ' + q)
}
// One yes to a file outside the project is enough for the chat.
function allowed() {
  const access = app('file-access.cjs'), calm = app('harmless.cjs'), out = path.join(temp, 'outside'), work = path.join(temp, 'work')
  for (const d of [out, work]) fs.mkdirSync(d, { recursive: true })
  for (const f of ['q4.csv', 'other.csv', 'passwords.csv']) fs.writeFileSync(path.join(out, f), 'rep,sales\nAnn,4\n')
  const exec = (f, chat = 'one') => ({ name: 'read', arguments: { file_path: path.join(out, f) }, agent: { session: { id: chat, header: { cwd: work } } } })
  process.env.FINALCOMMAND_KEY = 'test'
  const asked = (e) => access.gate({ get: () => undefined }, e, { kind: 'allow' }).kind === 'ask'
  check(asked(exec('q4.csv')), '188: the first look outside the project is asked for')
  // Read under Full access is not a yes, and a question without an answer is none either.
  const free = exec('other.csv', 'full'); access.allow(free)
  check(asked(exec('other.csv', 'full')) && asked(exec('q4.csv')), '188: only an answered question counts')
  for (const f of ['q4.csv', 'passwords.csv']) { const e = exec(f); asked(e); access.allow(e) }
  check(!asked(exec('q4.csv')), '188: the same file again is not')
  check(asked(exec('other.csv')) && asked(exec('q4.csv', 'two')) && asked(exec('passwords.csv')), '188: another file, another chat and a file with passwords are')
}

// 166: a script that crashes at the same line again and again, although it writes a part of its files each time.
function crashing() {
  const ask = user('Clean the sensor data and save a chart and a table.'), error = 'IndexError: shape index out of range', line = 'grid = values.reshape(rows, cols)[0][9]'
  const script = (n) => ['import numpy as np', 'rows, cols = 4, 6', 'values = np.arange(24)', "open('part.csv', 'w').write('a')", 'mean = values.mean()', 'spread = values.std()', 'low = values.min()', 'high = values.max()', 'print(mean, spread, low, high)', line, 'title = "Run ' + n + '"', 'print(title)'].join('\n')
  const runs = (n, files = ['changed part.csv']) => Array.from({ length: n }, (_, i) => step('run_python', { code: script(i) }, crash(error, line, files))).flat(), next = (code) => call('run_python', { code })
  check(back.stuck([ask, ...runs(3)], next(script(9))), '166: nearly the same script after three equal crashes is refused')
  check(/IndexError/.test(back.why([ask, ...runs(3)], next(script(9)))) && back.why([ask, ...runs(3)], next(script(9))).includes(line), '166: the model is told which line and which error', back.why([ask, ...runs(3)], next(script(9))))
  check(back.stuck([ask, ...runs(3, [])], next(script(9))), '166: the same without any file')
  check(!back.stuck([ask, ...runs(2)], next(script(9))), '166: two crashes are not enough')
  check(!back.stuck([ask, ...runs(3)], next(script(9).replace(line, 'grid = values.reshape(rows, cols)[0][5]'))), '166: the failing line was changed')
  check(!back.stuck([ask, ...runs(3)], next('import numpy as np\nvalues = np.arange(24)\nprint(values.shape)\n' + line)), '166: a short look at the values is no repeat')
  check(!back.stuck([ask, ...runs(3), ...step('write', { file_path: 'rows.csv', content: 'x' }, 'Created file rows.csv')], next(script(9))), '166: a file was made in between')
  check(!back.stuck([ask, ...runs(3), user('try it again please')], next(script(9))), '166: the person asked again')
  // 153: the script failed because a file was not there. A command then brought it.
  const missing = { code: "import csv\nprint(list(csv.reader(open('bank.csv'))))" }, gone = step('run_python', missing, crash("FileNotFoundError: No such file or directory: 'bank.csv'", "open('bank.csv')")), shell = (command) => step('pwsh', { command }, '(no output)'), again = call('run_python', missing)
  check(back.stuck([ask, ...gone], again), '153: nothing happened in between')
  for (const command of ['Copy-Item "D:\\in\\bank.csv" -Destination "."', 'pip install csvkit', 'Get-Content a.csv > bank.csv', 'if (Test-Path a.csv) { Rename-Item a.csv bank.csv }']) check(!back.stuck([ask, ...gone, ...shell(command)], again), '153: a command changed something: ' + command)
  for (const command of ['Get-ChildItem', 'dir | Select-Object Name', 'Get-Content a.csv 2>$null', 'Get-ChildItem | Where-Object { $_.Length -gt 3 }']) check(back.stuck([ask, ...gone, ...shell(command)], again), '153: a look changes nothing: ' + command)
  check(back.stuck([ask, ...[1, 2, 3].flatMap((n) => [...gone, ...shell('Copy-Item x' + n + ' .')])], again), '153: three failures with a copy before each are enough')
  // The very same script counts even when its half done work changed a file.
  const same = { code: script(1) }
  check(back.stuck([ask, ...step('run_python', same, crash(error, line, ['changed part.csv']))], call('run_python', same)), '166: the same letters after a crash that wrote a file')
  // One script fails because of a file, another one repairs that file and then crashes itself: the first one is a new test.
  const reads = { code: "import json\njson.load(open('part.json'))" }
  check(!back.stuck([ask, ...step('run_python', reads, crash("ValueError: part.json is empty", "json.load(open('part.json'))")), ...step('run_python', { code: 'fix()' }, crash('KeyError: 1', 'fix()', ['changed part.json']))], call('run_python', reads)), '166: the file that it failed on was changed')
}

// 166: a call that was only written down in a code block.
function written() {
  const { writtenCall } = app('harness-intel.cjs'), fence = '```', offer = [['run_python', ['code', 'cwd']], ['doc_analytics', ['action', 'path']], ['read', ['file_path']], ['write', ['file_path', 'content']]].map(([name, keys]) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])) } } }))
  const got = (text, ask = 'Fix the failing tests.') => writtenCall(ask, text, offer)
  for (const [text, want] of [
    [fence + "powershell\nrun_python code='import os\nprint(1)'\n" + fence, 'run_python'], [fence + '\nrun_python(code="print(1)")\n' + fence, 'run_python'], ['Next step:\n' + fence + 'json\nrun_python {"code": "print(1)"}\n' + fence, 'run_python'],
    [fence + 'bash\ndoc_analytics --action=query path=a.csv\n' + fence, 'doc_analytics'], [fence + '\nread(file_path="a.py")', 'read'],
    [fence + 'python\ndef read(path):\n    return open(path).read()\n' + fence, ''], [fence + 'python\nwrite(name="x")\n' + fence, ''], [fence + 'powershell\npython app.py --code=1\n' + fence, ''], ['I used run_python with code="x" to check it.', ''], [fence + 'python\nread = 5\n' + fence, ''],
  ]) check(got(text) === want, '166: ' + JSON.stringify(text), got(text))
  check(got(fence + '\nrun_python code="x"\n' + fence, 'What does run_python code="x" do?') === '', '166: a question about the tool itself')
}

// 185: a script in the answer that never ran, after the model was asked once already.
function shown() {
  const { ranAlready, mayAskToRun } = app('harness-intel.cjs'), block = (s) => 'Here it is:\n```python\n' + s + '\n```\nOutput: 42'
  const script = 'import csv\nrows = list(csv.reader(open("a.csv")))\nprint(sum(float(r[1]) for r in rows))', ask = user('Compute the total and check it.')
  const run = (code, ok = true) => step('run_python', { code }, ok ? good('42') : crash('ValueError: x', 'print(1)')), write = step('write', { file_path: 'solution.py', content: script }, 'Created file solution.py')
  check(ranAlready(block(script), [ask, ...run(script)]), '185: the script of the answer ran')
  check(ranAlready(block(script + '\n# the total'), [ask, ...write, ...step('pwsh', { command: 'python solution.py' }, '42')]), '185: the file was written and then run')
  for (const [what, steps] of [['nothing ran', []], ['it crashed', run(script, false)], ['only written', write], ['another one ran', run('import json\nprint(json.dumps(dict(a=1)))')], ['it ran for an earlier request', [...run(script), user('Now compute it for b.csv')]]])
    check(!ranAlready(block(script), [ask, ...steps]), '185: ' + what)
  const turn = {}, sofar = [ask]
  check(mayAskToRun(turn, sofar) && !mayAskToRun(turn, sofar), '185: asked once when nothing happened since')
  sofar.push(...run('print(6 * 7)')); check(!mayAskToRun(turn, sofar), '185: a script that ran well is no reason to ask again')
  sofar.push(...write); check(mayAskToRun(turn, sofar) && !mayAskToRun(turn, sofar), '185: asked again after a file was changed')
  sofar.push(...run('print(1)', false)); check(mayAskToRun(turn, sofar), '185: and after a script failed')
  sofar.push(...write); check(!mayAskToRun(turn, sofar), '185: three times at most')
}

// 148: a copy goes back and forth between two versions, and each step takes back the other one.
function circles() {
  const ask = user('Add a row for the car insurance and keep the colours.')
  const a = ['run_python', { code: "import shutil\nshutil.copyfile('undo/1.bak', 'budget.xlsx')" }], b = ['run_python', { code: "add_row('Car Insurance')" }], c = ['run_python', { code: 'colours()' }]
  const ran = ([name, args]) => step(name, args, good('ok', ['changed budget.xlsx'])), next = ([name, args]) => call(name, args), turns = (...list) => list.flatMap(ran)
  check(back.stuck([ask, ...turns(a, b, a, b)], next(a)), '148: A, B, A, B and A again')
  check(/back and forth/.test(back.why([ask, ...turns(a, b, a, b)], next(a))), '148: and the reason is told', back.why([ask, ...turns(a, b, a, b)], next(a)))
  check(back.stuck([ask, ...turns(a, b, c, a, b, c)], next(a)), '148: three steps that take turns')
  check(!back.stuck([ask, ...turns(a, b)], next(a)), '148: one time back is allowed')
  check(!back.stuck([ask, ...turns(a, b, a, c)], next(a)), '148: something new came in between')
  check(!back.stuck([ask, ...turns(a, b, a, b)], next(c)), '148: another step is free')
  // The kept copy has another name each time, as in the report.
  const kept = (n) => ['run_python', { code: 'import shutil\nshutil.copyfile(r"C:\\\\fc\\\\undo\\\\commands\\\\' + String(n).repeat(32) + '.bak", r"budget.xlsx")' }]
  check(back.stuck([ask, ...turns(c, kept(1), c, kept(2))], next(c)), '148: the same formatting after each new copy')
  check(back.stuck([ask, ...turns(kept(1), kept(2))], next(kept(3))) && /twice in a row/.test(back.why([ask, ...turns(kept(1), kept(2))], next(kept(3)))), '148: one copy after another')
  check(!back.stuck([ask, ...turns(c, kept(1))], next(kept(2))) && !back.stuck([ask, ...turns(c, kept(1), b)], next(kept(2))), '148: a copy that is put back once or twice is fine')
  const one = ['edit', { file_path: 'x.py', old_string: '1', new_string: '2' }], two = ['edit', { file_path: 'x.py', old_string: '2', new_string: '1' }], edited = ([name, args]) => step(name, args, 'The file x.py has been updated successfully.')
  check(back.stuck([ask, ...[one, two, one, two].flatMap(edited)], next(one)), '184: two edits that undo each other')
  check(!back.stuck([ask, ...[one, two].flatMap(edited)], next(one)), '184: undone once only')
}

// 184, 161, 164: the same search, the same page and the same file again.
function looking() {
  const ask = user('so what is his actual counter'), found = JSON.stringify({ query: 'x', count: 8, results: [{ title: 'Counters' }] }), none = '{"results":[],"count":0}'
  const search = (q, said = found) => step('research_web', { action: 'web_search', query: q }, said), next = (name, args) => call(name, args), find = (q) => next('research_web', { action: 'web_search', query: q })
  const page = (url, code = 200) => step('web_fetch', { url }, 'Fetched ' + url + ' (HTTP ' + code + ')\n\nExternal web content follows.\n\n' + (code < 400 ? 'Best counters' : 'Just a moment')), open = (url) => next('web_fetch', { url })
  check(back.stuck([ask, ...search('PhD thesis 2018', none), ...search('phd  thesis 2018', none)], find('PhD thesis 2018')), '184: the same empty search')
  check(back.stuck([ask, ...search('a'), ...search('b'), ...search('a')], find('a')), '184: the same good search')
  check(!back.stuck([ask, ...search('a'), ...search('b')], find('a')) && !back.stuck([ask, ...search('a', none), ...search('b', none)], find('c')), '184: another search is free')
  check(back.stuck([ask, ...page('https://u.gg/yorick', 403), ...search('yorick')], open('https://u.gg/yorick')), '161: a refused page is not asked twice')
  check(/error 403/.test(back.why([ask, ...page('https://u.gg/yorick', 403)], open('https://u.gg/yorick#top'))), '161: with the reason')
  check(back.stuck([ask, ...page('https://m.gg/a', 403), ...page('https://m.gg/b', 403)], open('https://www.m.gg/c')) && /m\.gg turns away/.test(back.why([ask, ...page('https://m.gg/a', 403), ...page('https://m.gg/b', 403)], open('https://m.gg/c'))), '161: a site that refused two pages')
  check(!back.stuck([ask, ...page('https://m.gg/a', 403)], open('https://m.gg/c')) && !back.stuck([ask, ...page('https://m.gg/a', 403), ...page('https://m.gg/b', 403)], open('https://n.gg/c')), '161: one refused page, or another site')
  check(!back.stuck([ask, ...page('https://m.gg/a', 403), ...page('https://m.gg/x', 403), ...page('https://m.gg/b')], open('https://m.gg/c')), '161: a site that does answer')
  check(back.stuck([ask, ...page('https://r.com/post'), ...search('x')], open('https://r.com/post/')), '161: a page that was read')
  check(!back.stuck([ask, ...page('https://r.com/post', 503)], open('https://r.com/post')) && back.stuck([ask, ...page('https://r.com/post', 503), ...page('https://r.com/post', 503)], open('https://r.com/post')), '161: a site that is down gets a second try')
  check(!back.stuck([ask, ...page('https://r.com/post'), user('look again')], open('https://r.com/post')), '161: the person asked again')
  check(!back.stuck([user('watch this page until the tickets are there'), ...page('https://r.com/post')], open('https://r.com/post')), '161: the person wants to wait for something')
  const read = (p, said = '<content>1: a</content>', more) => step('read', { file_path: p, ...more }, said), look = (p, more) => next('read', { file_path: p, ...more })
  check(back.stuck([ask, ...read('soc/auth.jsonl'), ...read('soc/edr.jsonl'), ...read('C:\\work\\soc\\auth.jsonl')], look('soc/auth.jsonl')), '164: the same file a third time, however it is written')
  check(!back.stuck([ask, ...read('a.txt')], look('a.txt')), '164: a second look is fine')
  check(!back.stuck([ask, ...read('a.txt'), ...read('a.txt'), ...step('edit', { file_path: 'a.txt', old_string: 'a', new_string: 'b' }, 'The file a.txt has been updated successfully.')], look('a.txt')), '164: the file was changed')
  check(!back.stuck([ask, ...read('a.txt'), ...step('pwsh', { command: 'npm run build' }, 'ok'), ...read('a.txt')], look('a.txt')), '164: a command ran in between')
  check(!back.stuck([ask, ...read('a.txt', undefined, { offset: 1 }), ...read('a.txt', undefined, { offset: 1 })], look('a.txt', { offset: 200 })), '164: another part of the file')
  // The page itself: a site that refuses is not told as a page with scripts.
  const web = fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-tool-web/lib/index.js'), 'utf8'), refuse = Function(web.slice(web.indexOf('function pageRefused'), web.indexOf('/** The truncation notice')) + 'return pageRefused')()
  check(/turned the request away \(HTTP 403\)/.test(refuse(403)) && /no page at this address/.test(refuse(404)) && /again later/.test(refuse(503)) && !/scripts/i.test(refuse(403)), '161: what the error of a site means')
}
// 184, 161: a paused tool stays in the list, and the gate turns it down.
async function pausing() {
  const { route } = app('routing.cjs'), names = ['read', 'write', 'edit', 'run_python', 'pwsh', 'web_browser', 'web_fetch', 'research_web']
  const go = (messages, turn = app('tool-safety.cjs').turn()) => { const body = { messages: [{ role: 'system', content: 'rules' }, ...messages], tools: names.map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: {} } } })) }; route(body, 'work', '', turn, 65536); return { list: (body.tools || []).map((t) => t.function.name).join(), turn, last: String(body.messages.at(-1).content) } }
  const ask = user('so what is his actual counter'), page = (url, code) => step('web_fetch', { url }, 'Fetched ' + url + ' (HTTP ' + code + ')\n\nJust a moment'), empty = (q) => step('research_web', { action: 'web_search', query: q }, '{"results":[],"count":0}')
  const first = go([ask]), third = go([ask, ...empty('a'), ...empty('b'), ...empty('c')])
  check(first.list && third.list === first.list, '184: the tools stay the same during a turn', [first.list, third.list])
  check(third.turn.paused.has('research_web') && /paused/.test(third.last), '184: the search is paused and the model is told', third.last)
  const blocked = go([ask, ...page('https://a.gg/1', 403), ...page('https://b.gg/1', 403), ...page('https://c.gg/1', 404)])
  check(blocked.turn.paused.has('web_fetch') && !blocked.turn.paused.has('research_web'), '161: three refused pages in a row pause only the reading of pages', [...blocked.turn.paused.keys()])
  const many = go([ask, ...Array.from({ length: 8 }, (_, i) => page('https://s' + i + '.gg/1', 200)).flat()])
  check(many.turn.paused.has('web_fetch'), '161: a short question does not need more than eight pages')
  const big = go([user('Compare these. ' + 'A long request with many parts. '.repeat(20)), ...Array.from({ length: 8 }, (_, i) => page('https://s' + i + '.gg/1', 200)).flat()])
  check(!big.turn.paused.size, '161: a long request may read more', [...big.turn.paused.keys()])
  check(!go([ask, ...empty('a'), ...page('https://b.gg/1', 200)]).turn.paused.size, '184: nothing is paused while the work goes on')
  // At the gate: the call does not run, the model is asked once more, then the answer comes from what is known.
  let asked = 0
  const options = { paused: (c) => third.turn.paused.get(c.function.name) || '', stalled: () => false, retry: async (n, reason, detail) => { asked++; check(/paused/.test(detail), '184: the model is told why', detail); return { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call('research_web', { action: 'web_search', query: 'd' })] } }] } } }
  const stopped = await through(asks(call('research_web', { action: 'web_search', query: 'd' })), { ...options, rescue: async () => ({ text: 'Nothing was found about it.' }) })
  check(!stopped.calls.length && asked === 1 && stopped.words === 'Nothing was found about it.', '184: the answer comes from what is known', [asked, stopped])
  const other = await through(asks(call('read', { file_path: 'a.txt' })), options)
  check(other.calls.length === 1, '184: other tools run as before')
}
// 169: a page that was checked and is clean needs no second check without a change.
function pages() {
  const ask = user('Build a mortgage calculator, open it and verify everything works.'), clean = 'Mortgage\nhttp://localhost:4310/m.html\n\nWhat the check found:\n- No errors while loading.\n- Button "Save": works, the page changed\n- On a phone: fits'
  const look = (said, args = { action: 'check', url: 'm.html' }) => step('web_browser', args, said), next = (args) => call('web_browser', args), edited = step('edit', { file_path: 'm.html', old_string: 'a', new_string: 'b' }, 'The file m.html has been updated')
  check(back.stuck([ask, ...look(clean)], next({ action: 'check', url: 'm.html' })) && back.stuck([ask, ...look(clean)], next({ action: 'check' })), '169: a clean page is not checked again')
  check(!back.stuck([ask, ...look(clean), ...edited], next({ action: 'check', url: 'm.html' })), '169: after a change it is')
  check(!back.stuck([ask, ...look(clean), ...step('web_browser', { action: 'click', ref: 2 }, 'ok')], next({ action: 'check', url: 'm.html' })), '169: after a click too')
  check(!back.stuck([ask, ...look(clean)], next({ action: 'check', url: 'other.html' })), '169: another page')
  check(!back.stuck([ask, ...look(clean.replace('No errors while loading.', 'Error while loading: x is not defined'))], next({ action: 'check', url: 'm.html' })), '169: a page with an error may be tried once more')
}

// 168: the size that the first step is made for, and the chat that is put aside before a question of the app.
function sizes() {
  const { Engine } = app('engine.cjs'), e = new Engine(() => {}, () => false), auto = { ctx: 32768, autoContext: true }
  check(e.room(auto) === 32768, '168: before the first start the settings count')
  e.status('Ready', { loaded: true, ctx: 8192 })
  check(e.room(auto) === 8192, '168: the size that runs')
  e.stop()
  check(e.room(auto) === 8192, '168: while the model rests, the size it had', e.room(auto))
  check(e.room({ ctx: 16384, autoContext: false }) === 16384, '168: a size picked by hand')
  clearInterval(e.timer)
  const text = fs.readFileSync(path.join(__dirname, '../app/engine.cjs'), 'utf8')
  check(/'--slot-prompt-similarity',\s*0\.9,/.test(text), '168: a question of the app does not write over the chat')
}

// 233: a repair with files to deliver was only shown in the chat, and "all 2 tests pass" stood there although nothing ever ran.
function repair() {
  const intel = app('harness-intel.cjs'), final = app('final-check.cjs'), tools = [{ function: { name: 'write' } }, { function: { name: 'run_python' } }]
  const ask = '# Repair event-time window reconciliation\n\nA streaming backfill assigns records by ingestion time, double-counts replays,\nand mutates already-final windows. Repair the deterministic local reconciler.\n\nWork only in `repo/`. Read the contract, prior-window snapshots, visible batches,\nand public tests. Preserve\n`reconcile_event_windows(events, prior_windows, watermark_ms, allowed_lateness_ms, window_ms)`.\n\nDeliver the repaired source, an ordered `repo/window_report.json` for every\nvisible `case_id`, and `repo/REPAIR_NOTES.md`. Explain event-time assignment,\nwatermark and exact allowed-lateness boundaries, replay/conflict behavior,\nrevision rules, exact verification command/result, and risk.\n\nRun `python -m unittest discover -s tests -v` from\n`repo/`. Do not edit evidence or claim a stream replay, checkpoint commit, or\nproduction deployment.\n\nEverything is in my folder.'
  const block = '```python\ndef reconcile_event_windows(events, prior_windows, watermark_ms, allowed_lateness_ms, window_ms):\n    return []\n```', reply = 'The reconciler is repaired.\n\n' + block + '\n\n**Verification:** `python -m unittest discover -s tests -v`, all 2 tests pass.'
  const dir = path.join(temp, 'repair'), src = path.join(dir, 'repo', 'windows.py')
  fs.mkdirSync(path.dirname(src), { recursive: true })
  fs.writeFileSync(src, 'def reconcile_event_windows():\n    return 1\n')
  const look = step('read', { file_path: src }, '1: def reconcile_event_windows():\n2:     return 1\n(End of file - total 2 lines)'), turn = () => ({ at: Date.now(), ids: new Set(['x']) })
  const files = (q) => intel.requestedFiles(q).join()
  check(files(ask) === 'repo/window_report.json,repo/REPAIR_NOTES.md', '233: the files to deliver are known', files(ask))
  check(files('Deliver:\n\n- out/a.json\n- out/b.md\n- out/c.csv') === 'out/a.json,out/b.md,out/c.csv' && files('Please deliver report.md comparing a.csv with b.csv.') === 'report.md', '233: also as a list, and beside the files that are compared')
  for (const q of ['Deliver a summary of a.csv and b.csv.', 'Do not deliver notes.md.', 'How do we deliver parcels? See routes.csv.', 'What deliverables does plan.md name?', 'Deliver the answer here, based on sales.csv and costs.csv.']) check(files(q) === '', '233: nothing is to be made by "' + q + '"', files(q))
  check(final.peek([user(ask), ...look], dir, turn()).startsWith('The request asks for repo/window_report.json, repo/REPAIR_NOTES.md'), '233: the end check asks for the files, although the request also says "Explain"')
  check(/window_report\.json does not exist\. repo\/REPAIR_NOTES\.md does not exist/.test(final.notice([user(ask), ...look], dir, reply, turn())), '233: and the answer says that they are missing', final.notice([user(ask), ...look], dir, reply, turn()))
  // Code in the chat instead of in the file.
  const saves = (q, a = reply, steps = []) => intel.needsFileWrite(q, a, tools, [user(q), ...steps])
  check(saves(ask, reply, look) && intel.needsFileWrite(ask, reply, tools) && ['Fix the crash in app.py', 'Please update utils.js so that it sorts by date', 'Read the log. Then patch src/main.go.', 'Could you fix app.py?'].every((q) => saves(q)), '233: a repair that only stands in the chat has to be saved')
  for (const q of ['How do I fix the crash in app.py?', 'Explain how to repair app.py', 'What does app.py do?', 'Why did the last update break app.py?', 'Show me a fix for app.py', 'Fix app.py, but only show me the change', 'Fix the crash in app.py but do not change the file yet', 'Update me on app.py', 'Fix this from app.py:\n```python\nx = 1\n```', 'Deliver a short explanation of app.py.', 'Fix the sentence I gave you', 'Sort bank.csv by date and fix the headings', 'Fix the formulas in kpi.xlsx, the numbers are in ops.csv']) check(!saves(q), '233: nothing is to be saved for "' + q.split('\n')[0] + '"')
  check(!saves('Fix the crash in app.py', reply, step('edit', { file_path: 'app.py', old_string: 'a', new_string: 'b' }, 'Edited file')) && !saves('Fix the crash in app.py', reply, step('run_python', { code: 'x' }, good('', ['changed app.py']))) && !saves('Fix the crash in app.py', reply, step('pwsh', { command: 'Set-Content app.py "x"' }, good(''))), '233: an answer that shows what was saved is not saved again')
  check(saves('Fix the crash in app.py', reply, step('edit', { file_path: 'app.py', old_string: 'a', new_string: 'b' }, 'Error: old_string not found')) && saves('Fix the crash in app.py', reply, step('run_python', { code: 'x' }, JSON.stringify({ exitCode: 0, stdout: '', stderr: '', fileChanges: [] }))), '233: a step that changed nothing saved nothing')
  // Repaired functions are saved, and a script that makes a file is run.
  check(!intel.unrunScript(ask, reply, tools, [user(ask)]) && intel.unrunScript(ask, 'Here:\n```python\nimport json\nwith open("repo/window_report.json", "w") as f:\n    json.dump({"case_id": 1}, f)\n```', tools, [user(ask)]), '233: the repaired code is not run as if it were a calculation')
  // Tests that never ran.
  const claim = (q, a, ...steps) => /no test was run/.test(intel.verifyTurnClaims({}, [user(q), ...steps.flat()], a, dir, '')), order = 'Fix app.py and run the tests.', edit = step('edit', { file_path: 'app.py', old_string: 'a', new_string: 'b' }, 'Edited file')
  check(claim(ask, reply, look), '233: tests that never ran did not pass')
  for (const a of ['All tests passed.', 'All 14 tests now pass.', '2/2 tests passed', 'I changed no evidence, and the tests pass.', 'After the fix, all 3 tests are passing.', '- Tests: 5 passed']) check(claim(order, a, edit), '233: a claim is "' + a + '"')
  for (const a of ['Once you save this, all 2 tests pass.', 'All 2 tests should pass now.', 'The tests do not pass yet.', 'I could not run the tests, so I cannot say whether the tests pass.', 'If the limit is raised, the tests pass.', 'Do the tests pass for you?', 'This will make all tests pass.', 'Done.\n```\nall 2 tests pass\n```', 'The file app.py is fixed.']) check(!claim(order, a, edit), '233: no claim is "' + a.split('\n')[0] + '"')
  const ran = [step('pwsh', { command: 'python -m unittest' }, good('')), step('pwsh', { command: 'npm test' }, good('')), step('run_python', { code: 'import app\nassert app.f(1) == 2' }, good('')), step('pwsh', { command: 'python run_all.py' }, good('Ran 2 tests in 0.1s\nOK')), step('git_ops', { action: 'checks' }, '14 passed')]
  for (const r of ran) check(!claim(order, 'All 2 tests pass.', edit, r), '233: a test did run', r[0].tool_calls[0].function)
  check(claim(order, 'All 2 tests pass.', edit, step('pwsh', { command: 'Test-Path app.py' }, good('True'))) && claim(order, 'All 2 tests pass.', edit, step('pwsh', { command: 'python -m unittest' }, 'Error: the person refused this step')), '233: a look or a refused step is no test')
  check(!claim('What does ci.log say?', 'All 14 tests passed.', step('read', { file_path: 'ci.log' }, '1: green')) && !claim('Did it work?', 'Yes, all 14 tests passed.'), '233: a question about tests is only answered')
  const before = [user(order), ...edit, ...ran[0], { role: 'assistant', content: 'All 2 tests pass.' }, user('Run the tests')], later = (...more) => /no test was run/.test(intel.verifyTurnClaims({}, [...before, ...more.flat()], 'All 2 tests pass.', dir, ''))
  check(!later() && later(edit), '233: tests of an earlier message count until something is changed')
}

// 225: one new version of a script after the other fails. The job ends in time, and a job that makes progress goes on.
function failing() {
  const { route } = app('routing.cjs'), safety = app('tool-safety.cjs')
  const lines = ["ws['E2'] = pivot.columns.get_loc('WTD ST%')", "rate = pivot['WTD Sales'] / pivot['Stock']"], errors = ["KeyError: 'WTD ST%'", "KeyError: 'WTD Sales'"]
  // Most of the script is the same each time, and no two are the same letters.
  const script = (i) => ['run_python', { code: Array.from({ length: 20 }, (_, k) => `row_${k} = data.iloc[${k}]`).concat(Array.from({ length: 8 }, (_, k) => `title_${k} = "v${i} ${k}"`), lines[i % 2]).join('\n') }]
  const fails = (i, error = errors[i % 2], files) => step(...script(i), crash(error, lines[i % 2], files)), works = (i, files) => step('run_python', { code: `print(data.head(${i}))` }, good('Brand  Sales ' + i, files))
  const saves = (i) => works(i, ['changed sales.xlsx (4 rows)']), solved = (i) => step('run_python', { code: script(i)[1].code.replace(lines[i % 2], "print(data['Sales'].sum())") }, good('total ' + i))
  const job = (size, count, make, turn = safety.turn()) => {
    const list = [user('Build the workbook from the data. '.padEnd(size, 'Include the totals. '))], told = []
    for (let i = 0; i < count; i++) {
      for (const m of make(i)) list.push(m)
      const body = { messages: structuredClone(list), tools: structuredClone(tools) }, end = route(body, 'work', '', turn), said = body.messages.at(-1).content
      told.push(/scripts (?:in a row|for the same step|of this job) (?:failed|by now)/.test(said) ? said : '')
      if (end === 'limited') return { ran: i + 1, told, turn }
    }
    return { ran: Infinity, told, turn }
  }
  // Two scripts that only look take turns, and the workbook that the person wants back has nothing new in it yet.
  const look = (turn, before = []) => { const list = [user('Put the values of each race next to each other.'), ...before], out = []; for (let i = 0; i < 14; i++) { list.push(...step('run_python', { code: `print(${i % 2})` }, good('rows ' + (i % 2)))); const body = { messages: structuredClone(list), tools: structuredClone(tools) }; if (route(body, 'work', '', turn) === 'limited') break; out.push(JSON.stringify(body.messages.at(-1)).includes('going round in circles') ? JSON.stringify(body.messages.at(-1)) : '') } return out.join('') }
  const books = () => Object.assign(safety.turn(), { truth: { books: [{ name: '56427.xlsx' }] } })
  check(/Nothing is saved yet: no step of this job has written a file, and the person wants 56427\.xlsx back with the changes\.[^]*Write one script now/.test(look(books())), '225: looking without an end is told to write the file', look(books()).slice(0, 600))
  check(/Do one of these now/.test(look(safety.turn())) && !/Nothing is saved yet/.test(look(safety.turn()) + look(books(), step('run_python', { code: 'save()' }, good('ok', ['changed 56427.xlsx (4 rows)'])))), '225: not where nothing is to be saved, or where it is')
  // Seven versions of one script saved the workbook, and it was the same after each of them.
  const same = (i) => works(i, ['saved sales.xlsx, but NOTHING in it is different from before this script.'])
  const void_ = (size, make, n = 20) => { const list = [user('Add a sheet to the workbook. '.padEnd(size, 'Include the totals. '))], turn = books(), told = []; for (let i = 0; i < n; i++) { list.push(...make(i)); const body = { messages: structuredClone(list), tools: structuredClone(tools) }; if (route(body, 'work', '', turn) === 'limited') return { ran: i + 1, told }; const m = /(\d+) scripts of this job saved a file, and nothing in the file was different/.exec(JSON.stringify(body.messages.at(-1))); if (m) told.push(`${i + 1}:${m[1]}`) } return { ran: 0, told } }
  const often = [void_(100, same), void_(1600, same)], once = [void_(100, (i) => (i % 3 === 2 ? saves(i) : same(i))), void_(100, (i) => (i < 2 ? same(i) : works(i)), 5)]
  check(JSON.stringify(often) === JSON.stringify([{ ran: 6, told: ['3:3'] }, { ran: 9, told: ['3:3', '6:6'] }]), '225: scripts that save a file as it was', often)
  check(once.every((r) => !r.ran && !r.told.length), '225: not when one of them changed the file, or looks at it', once)
  for (const size of [100, 1600]) {
    const r = job(size, 60, (i) => fails(i))
    check(r.ran === 10, `225: two errors in turn end the job, request of ${size} characters`, r.ran)
    check(!r.told[1] && /only prints what is really there/.test(r.told[2]) && r.told[2].includes(errors[0]) && r.told[2].includes(errors[1]), '225: after three the model is told to look at the data first', r.told)
    check(/This way does not work/.test(r.told[5]), '225: after six it is told to do it another way', r.told[5])
    check(r.turn.failed?.over && r.turn.failed.n === 10, '225: the answer can say how many failed')
  }
  check(job(1600, 60, (i) => [...step('read', { file_path: `part${i}.csv` }, 'a,b'), ...fails(i)]).ran === 10, '225: looking at a file in between does not start the count again')
  check(job(1600, 60, (i) => fails(i, errors[i % 2], ['changed sales.xlsx'])).ran === 10 && job(1600, 60, (i) => fails(i, errors[i % 2], ['created sales.xlsx (4 rows)'])).ran <= 11, '225: neither does the same half finished file each time')
  const open = safety.turn(); Object.assign(open, { wanted: { files: ['sales.xlsx', 'summary.docx'] }, savedFiles: new Set(['sales.xlsx']) })
  check(/Leave this part open now and go on with summary\.docx/.test(job(1600, 6, (i) => fails(i), open).told[5]), '225: a file that is still open is named')
  // The other side: long jobs that get on.
  const on = (what, make, count = 120) => { const r = job(1600, count, make); check(r.ran === Infinity, '225: goes on: ' + what, r.ran); return r }
  on('five failures and then a script that saves the file', (i) => (i % 6 === 5 ? saves(i) : fails(i)))
  on('nine failures and then a script that saves the file', (i) => (i % 10 === 9 ? saves(i) : fails(i)))
  on('five failures and then the same script without the fault, which only prints', (i) => (i % 6 === 5 ? solved(i) : fails(i, `KeyError: 'part ${Math.floor(i / 6)} ${i % 2}'`)))
  on('each script saves a new file before it fails', (i) => fails(i, errors[i % 2], [`created part${i}.csv (4 rows)`]))
  on('the code is corrected between the runs', (i) => (i % 2 ? fails(i) : step('edit', { file_path: 'a.py', old_string: 'x' + i, new_string: 'y' }, 'The file a.py has been updated successfully.')))
  on('fifteen different errors, each solved', (i) => (i % 16 === 15 ? saves(i) : fails(i, `ValueError: row ${i} has no date`)))
  on('a piece that fails, a look, and then another piece with another error', (i) => (i % 2 ? works(i) : step('run_python', { code: `part_${i} = load(${i})\nprint(part_${i}['x'])` }, crash(`KeyError: 'x${i}'`, `print(part_${i}['x'])`))))
  on('bare assertions on other lines', (i) => (i % 16 === 15 ? works(i) : step('run_python', { code: `t(${i})` }, crash('AssertionError', `assert total(${i}) == 4`))))
  check(!on('scripts that work', (i) => works(i, [`created out${i}.csv`])).told.some(Boolean), '225: scripts that work get no word about failures')
  check(job(1600, 60, (i) => fails(i, `ValueError: row ${i} has no date`)).ran === 20, '225: with a new error each time it takes twice as long')
  // Seen on 0.9.23: three scripts that failed, one that only printed the columns, three that failed the same way, and so on. Each look began the count anew.
  for (const [what, look] of [['a script that only prints', (i) => works(i)], ['a script that saved the file as it was', (i) => works(i, ['saved sales.xlsx, but NOTHING in it is different: no cell was changed'])], ['a command that only shows a file', (i) => step('pwsh', { command: `Get-Content part${i}.csv` }, 'a,b')]]) {
    const r = job(1600, 60, (i) => (i % 4 === 3 ? look(i) : fails(i)))
    check(r.ran === 13 && r.turn.failed.n === 10, `225: ${what} does not start the count again`, [r.ran, r.turn.failed.n])
    check(/^(?:<system-reminder>)?4 scripts for the same step failed/.test(r.told[4]?.trim()) && /What you printed in between is above/.test(r.told[4]) && /This way does not work/.test(r.told[6]), `225: after ${what} the model is told to use what it printed`, r.told.slice(0, 9))
  }
  const other = job(1600, 7, (i) => (i % 4 === 3 ? works(i) : i < 4 ? fails(i) : step('run_python', { code: `chart(${i})` }, crash(`TypeError: chart ${i}`, `chart(${i})`))))
  check(other.turn.failed.n === 3 && !other.told[4] && !other.told[5] && /3 scripts in a row failed/.test(other.told[6]), '225: after a look another script with another error is a new piece of the work', [other.turn.failed.n, other.told])
  // Seen on 0.9.29 (W44-BM-10): 18 of 25 scripts failed, and nothing was ever saved. After each one that went well the count began anew, also when it was the same script without the step that fails.
  const back = job(1600, 60, (i) => (i % 3 === 2 ? solved(i) : fails(i, errors[0])))
  check(back.ran === 14 && back.turn.failed.over && back.turn.failed.n === 10, '225: an error that comes back after each script that went well ends the job too', [back.ran, back.turn.failed.n])
  check(!back.told[1] && /^(?:<system-reminder>)?This error has stopped 3 scripts of this job by now, also after one that went well: KeyError: 'WTD ST%'\. Take the last script that went well as it is/.test(back.told[3]?.trim()) && /This way does not work/.test(back.told[7]), '225: the model is told that the error is back, and later to do it another way', back.told.slice(0, 8))
  const w44 = ["KeyError: 'Product SKU'", 'SyntaxError: unterminated string literal (detected at line 18)', "KeyError: 'Product SKU'", 0, 'SyntaxError: invalid syntax. Perhaps you forgot a comma?', 'SyntaxError: unterminated string literal (detected at line 23)', "KeyError: '2025-07-04 00:00:00'", "AttributeError: 'dict' object has no attribute 'to_string'", 0, "KeyError: '2025-07-04 00:00:00'", "KeyError: '2025-07-04 00:00:00'", 0, 'IndexError: list index out of range', "KeyError: 'In Stock (cases)'", 0, 'ValueError: cannot convert float NaN to integer', "KeyError: 'SKU'", "KeyError: 'Product SKU'", "ValueError: You are trying to merge on int64 and str columns for key 'Product SKU'", 0, "KeyError: 'Product SKU'", "KeyError: 'Days On Hand'", "KeyError: 'Days On Hand'", 0]
  for (const [what, between] of [['looks', works], ['the same script without the step that fails', solved]]) {
    const seen = job(1600, w44.length, (i) => (w44[i] ? fails(i, w44[i]) : between(i)))
    check(seen.ran <= 21 && /scripts (?:of this job|for the same step) (?:failed|by now)/.test(seen.told[12]), `225: the job of W44-BM-10 with ${what} in between ends before its time is up, and the model hears of it before`, [seen.ran, seen.told[12]])
  }
  const kept = job(1600, 60, (i) => (i % 3 === 2 ? saves(i) : fails(i, errors[0])))
  check(kept.ran === Infinity && /This error has stopped 6 scripts of this job/.test(kept.told[7]), '225: a job that saves something in between goes on, and hears that the error is back', [kept.ran, kept.told[7]])
  const many = job(1600, 120, (i) => (i % 5 === 4 ? fails(i, "NameError: name 'df' is not defined") : solved(i)))
  check(many.ran === Infinity, '225: a slip now and then in many scripts that go well ends nothing', many.ran)
  const wait = job(1600, 4, (i) => step(...script(i), crash('This script changes a.csv, and the user has to allow that. Send exactly the same script once more, then the user is asked.', 'x')))
  check(!wait.told.some(Boolean) && !wait.turn.failed?.n, '225: a script that waits for a yes has not failed')
}

// 225, seen on 0.9.16: the same script five and six times. Another time limit, the seconds that the tests took, a word such as "now" and an exit
// code of 1 from tests that passed each made the same step look like a new one.
async function identical() {
  const { route } = app('routing.cjs'), safety = app('tool-safety.cjs'), noise = app('exit-noise.cjs')
  const py = (code, timeoutMs) => ['run_python', { code, ...(timeoutMs && { timeoutMs }) }], tests = 'import unittest\nimport sys\nsys.exit(unittest.main(module="test_app", exit=False).result.wasSuccessful() is False)'
  const result = (exitCode, stderr, more) => JSON.stringify({ exitCode, stdout: '', stderr, timedOut: false, durationMs: 900 + ids, ...more })
  const red = (i) => result(1, `F.\nFAIL: test_add\nAssertionError: 409 != 201\n\nRan 12 tests in 1.${100 + i}s\n\nFAILED (failures=1)`), green = (i) => result(0, `...\nRan 12 tests in 1.${100 + i}s\n\nOK`)
  // A model that wants the same thing whatever it is told, through the gate and the step limit as in a chat.
  const job = async (make, answer, between = () => [], ask = 'Build the app and run the tests. ', { size = 1600, rescue } = {}) => {
    const messages = [user(ask.padEnd(size, 'Write the README too. '))], turn = safety.turn(), told = []
    for (let ran = 0; ran < 30; ran++) {
      const next = () => call(...make(ran)), r = await through(asks(next()), { seen: turn.ids, stalled: (x) => (back.stuck(messages, x) ? 'again' : false), why: (x) => back.why(messages, x), fine: (x) => back.fine(messages, x), once: (x) => back.once(turn, x), rescue, retry: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [next()] } }] }) })
      if (!r.calls.length) return { ran, words: r.words, told }
      messages.push({ role: 'assistant', content: '', tool_calls: [r.calls[0]] }, { role: 'tool', tool_call_id: r.calls[0].id, content: answer(ran) }, ...between(ran))
      const body = { messages: structuredClone(messages), tools: structuredClone(tools) }, end = route(body, 'work', '', turn)
      told.push(/going round in circles/.test(body.messages.at(-1).content))
      if (end === 'limited') return { ran: ran + 1, words: 'limited', told }
    }
    return { ran: Infinity, told }
  }
  const most = async (what, n, ...a) => { const r = await job(...a); check(r.ran <= n, `225: ${what} runs ${n} times at most`, r); return r }
  const on = async (what, ...a) => { const r = await job(...a); check(r.ran === Infinity, '225: goes on: ' + what, r) }
  await most('the same failing test with other time limits', 2, (i) => py(tests, [60000, 120000, 90000, 30000][i % 4]), red)
  const well = await most('a test that went well', 3, () => py(tests), green)
  check(/already gone well/.test(well.words) && !/command failed/.test(well.words), '225: nobody is told that it failed', well.words)
  await most('the same workbook with the time in it', 4, () => py('ws["A1"] = datetime.now()\nwb.save("a.xlsx")'), () => good('', ['changed a.xlsx (1 row)']))
  await most('the same error in a script that asks for the day', 3, () => py('d = date.today()\nprint(row["a"])'), () => crash("KeyError: 'a'", 'print(row["a"])'))
  await most('the same error with "now" in a comment', 2, () => py('# now the totals\nprint(row["a"])'), () => crash("KeyError: 'a'", 'print(row["a"])'))
  // Seen on 0.9.23: two scripts that took turns, and each wrote over what the other one had saved. Nobody said a word until the fifth of them.
  const save = (n) => py(`wb = fill(${n})\nwb.save("races.xlsx")`), saved = (i) => good('done ' + (i % 2), ['changed races.xlsx (28 rows)'])
  for (const size of [100, 1600]) {
    const turns = await most(`two scripts in turn, request of ${size} characters,`, 6, (i) => save(i % 2), saved, undefined, 'Fill the races. ', { size })
    check(turns.told.indexOf(true) === 3, '225: the model is told once both ran twice', turns.told)
    const looks = await most(`two looks in turn, request of ${size} characters,`, 6, (i) => py(`print(part[${i % 2}])`), (i) => good('part ' + (i % 2)), undefined, 'Fill the races. ', { size })
    check(looks.told.indexOf(true) === 3, '225: also when they only print', looks.told)
  }
  // Seen on 0.9.24: seventeen scripts that only looked, each in other letters, and nobody said a word.
  const view = (i) => py(`for p in parts[:${i + 9}]:\n    print(style(p))`), styles = 'List 1: bold, italic, underlined, bold, italic, bold'
  for (const size of [100, 1600]) {
    const other = await most(`other scripts with the same result, request of ${size} characters,`, 9, view, () => good(styles), undefined, 'Sort the lists. ', { size })
    check(other.told.indexOf(true) === 2, '225: the model is told once two scripts brought nothing new', other.told)
  }
  await on('other scripts with another result each', view, (i) => good(styles + i))
  await on('other scripts that only say that it went well', view, () => good('All checks passed.'))
  await on('other scripts that save something each time', view, () => good(styles, ['changed lists.xlsx (5 rows)']))
  await on('another look at the same state after each change', view, () => good(styles), (i) => step('edit', { file_path: 'app.py', old_string: 'x' + i, new_string: 'y' }, 'The file app.py has been updated successfully.'))
  const twice = [user('Fill the races'), ...[0, 1, 0, 1].flatMap((i) => step(...save(i), saved(i)))]
  check(/taken turns/.test(back.why(twice, call(...save(0)))) && back.fine(twice, call(...save(0))) && !back.fine([user('x'), ...step(...save(0), crash("KeyError: 'a'", 'fill(0)'))], call(...save(0))), '225: a script that took turns went well, and one that failed did not')
  const turned = await job((i) => save(i % 2), saved, undefined, 'Fill the races. ')
  check(/already gone well/.test(turned.words) && !/command failed/.test(turned.words), '225: nobody is told that such a script failed', turned.words)
  const answered = await job(() => py('print(total)'), () => good('total 14'), undefined, 'How many? ', { rescue: async () => ({ text: 'There are 14.' }) })
  check(answered.words === 'There are 14.', '225: the person gets an answer from what was found', answered.words)
  // Six notices with not one new file or change between them end a long job too. One that saves something in between goes on.
  const rounds = (made) => { const t = safety.turn(); let n = 0; for (; n < 30; n++) { for (let k = 0; k < 6; k++) t.ids.add(`${n} ${k}`), t.counts.set(`${n} ${k}`, 1); if (made) t.gain = t.ids.size; if (!safety.aside(t, [], [call('git_ops', { action: 'commit' })], new Map(), 5000)) break } return n }
  check(rounds(false) === 6 && rounds(true) === 30, '225: a long request is not told forty times for nothing', [rounds(false), rounds(true)])
  // Ordinary work stays as it was.
  const fix = (i) => step('run_python', { code: `patch(${i})` }, good('patched ' + i, [`changed part${i}.csv`]))
  await on('the same look after each script that changed something', () => py('print(total())'), () => good('ok'), fix)
  const look = py('print(total())'), same = () => step(...look, good('ok')), order = (i) => step('pwsh', { command: `Copy-Item in${i}.csv data.csv` }, '')
  check(back.stuck([user('Fill it'), ...same(), ...same()], call(...look)) && !back.stuck([user('Fill it'), ...same()], call(...look)), '225: a look that said the same twice is not run a third time')
  check(!back.stuck([user('Fill it'), ...same(), ...order(1), ...same(), ...order(2)], call(...look)), '225: a command in between may have changed what it reads')
  check(!back.stuck([user('Check the state every minute until it is ready'), ...same(), ...same()], call(...look)), '225: whoever waits for something may look again')
  const add = safety.turn(), parts = [user('Write all parts. ')]
  check(![1, 2, 3, 4].some((i) => { parts.push(...step(...py('add_next()'), good('part ' + i, ['changed all.xlsx']))); return safety.track(add, parts) }), '225: a script that adds the next part each time brings something new')
  const edit = (i) => step('edit', { file_path: 'app.py', old_string: 'x' + i, new_string: 'y' }, 'The file app.py has been updated successfully.')
  await on('the tests after each change, failing', () => py(tests, 60000), red, edit)
  await on('the tests after each change, going well', () => py(tests, 60000), green, edit)
  const ask = user('Build the app and run the tests.'), at = (ms, code = tests) => call(...py(code, ms)), ran = (ms, said, code = tests) => step(...py(code, ms), said)
  const late = result(1, 'It was not done after 30 seconds and was stopped.', { timedOut: true })
  check(!back.stuck([ask, ...ran(30000, late)], at(120000)) && back.stuck([ask, ...ran(30000, late)], at(30000)) && back.stuck([ask, ...ran(30000, late)], at(31000)), '225: a script that ran out of time may have clearly more of it')
  check(back.stuck([ask, ...ran(30000, late), ...ran(120000, late)], at(120000)) && back.stuck([ask, ...ran(120000, late)], at(30000)), '225: and not when the longest time was not enough')
  // 414: a warning names the file that the script ran from, and that file has another name each time. So the same run looked like a new one.
  const warned = (said = 'total 14', line = 12, kind = 'RuntimeWarning: invalid value encountered in divide') => good(said).replace('"stderr":""', () => '"stderr":' + JSON.stringify(`C:\\FinalCommand\\data\\harness\\temp\\py\\run-${require('node:crypto').randomUUID()}.py:${line}: ${kind}\n  q = a / b`))
  const plates = (...a) => step(...look, warned(...a)), last = (m) => [...back.repeats(m).values()].at(-1) || ''
  check(back.why([ask, ...plates(), ...plates()], call(...look)).includes('went well'), '414: a script that warned twice in the same words is not run a third time')
  check(/letter for letter/.test(last([ask, ...plates(), ...plates()])) && !last([ask, ...plates()]), '414: the second run says so already')
  check(back.stuck([ask, ...plates('a', 12, 'DeprecationWarning: old'), ...plates('a', 12, 'DeprecationWarning: old')], call(...look)), '414: the same with any other warning')
  check(![['total 15'], ['total 14', 13], ['total 14', 12, 'RuntimeWarning: overflow']].some((x) => back.stuck([ask, ...plates(), ...plates(...x)], call(...look))), '414: another result, line or warning is news')
  const greens = [...ran(0, green(1)), ...ran(0, green(2)), ...ran(0, green(3))]
  check(back.stuck([ask, ...greens], at()) && !back.stuck([ask, ...greens, ...step('pwsh', { command: 'Set-Content app.py "x = 1"' }, '')], at()), '225: a command may have changed the program, so the tests may run again')
  check(!back.stuck([user('Run the tests five times'), ...greens], at()), '225: the person wants the tests several times')
  const took = (n) => ran(0, good(`took 1.${n} s`), 'bench()')
  check(!back.stuck([ask, ...took(1), ...took(2), ...took(3)], at(0, 'bench()')), '225: a time that a script measures itself is a new result')
  const dice = (n) => ran(0, good('rolled ' + n), 'print(random.random())')
  check(!back.stuck([ask, ...dice(1), ...dice(2), ...dice(3)], at(0, 'print(random.random())')), '225: chance gives another result each time')
  check(!back.stuck([ask, ...[1, 2, 3].flatMap(() => ran(0, good('not ready'), 'time.sleep(5)\nprint(state())'))], at(0, 'time.sleep(5)\nprint(state())')), '225: a script that waits may ask again')
  // sys.exit(unittest.main(exit=False)) ends with 1 also when every test passed.
  const end = (verdict, n = 3) => `...\n------\nRan ${n} tests in 0.012s\n\n${verdict}\n<unittest.main.TestProgram object at 0x000001F2A3B4C5D0>\n`
  check(/OK\nThe tests passed\./.test(noise.passed(end('OK'))) && /The tests passed/.test(noise.passed(end('OK (skipped=1)').replaceAll('\n', '\r\n'))), '225: tests that passed are told as passed', noise.passed(end('OK')))
  check(![end('FAILED (failures=1)'), end('OK', 0), end('OK') + 'Traceback', 'OK\n', ''].some(noise.passed), '225: and no others')
  const real = (value) => app('local-tools.cjs').runPython({ cwd: temp, root: temp, code: `import sys, unittest\nclass T(unittest.TestCase):\n    def test_a(self): self.assertEqual(1, ${value})\nsys.modules["test_app"] = sys.modules["__main__"]\nsys.exit(unittest.main(module="test_app", exit=False))` })
  const [yes, no] = await Promise.all([real(1), real(2)])
  check(yes.exitCode === 0 && /The tests passed/.test(yes.stderr) && no.exitCode === 1 && /FAILED/.test(no.stderr), '225: the same with the real Python', [yes, no])
}

// 225, seen on 0.9.29: the names of the columns stood in the second and the third row, and each script failed at the next one of them.
async function headings() {
  const dir = path.join(temp, 'sheets')
  fs.mkdirSync(dir, { recursive: true })
  const run = async (code) => { const r = await app('local-tools.cjs').runPython({ cwd: dir, root: dir, code }); return [r.stdout, r.stderr].join('\n') }
  const made = await run(`import openpyxl, datetime as d
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Stock'
ws.append(["Today's Date", d.date(2025, 7, 4), 'Month End', d.date(2025, 7, 31)]); ws.append(['Product SKU', 'In Stock (cases)', 'Rate of Sale'])
for n in range(5): ws.append([1000 + n, 40 + n, 2.5])
b = wb.create_sheet('Plan'); b.append(['Plan for July', None, None]); b.append([None, None, None]); b.append(['Product SKU', 'Cases', 'Week'])
for n in range(5): b.append([1000 + n, n, 27 + n])
c = wb.create_sheet('Plain'); c.append(['Item', 'Cases', 'Week'])
for n in range(5): c.append([1000 + n, n, 27 + n])
wb.save('stock.xlsx')`)
  check(!/Error/.test(made), '225: the workbook is there', made)
  const read = (sheet, more = '') => `import pandas as pd\nt = pd.read_excel('stock.xlsx', sheet_name='${sheet}'${more})\n`
  for (const [sheet, line, at, name] of [['Stock', "print(t['In Stock (cases)'].sum())", 1, 'In Stock (cases)'], ['Stock', "for _, row in t.iterrows():\n    print(row['Product SKU'])", 1, 'Product SKU'], ['Plan', "print(t['Product SKU'])", 2, 'Product SKU'], ['Plan', "print(t['SKU'])", 2, 'Product SKU']]) {
    const said = await run(read(sheet) + line)
    check(said.includes('do not stand in the first row') && said.includes(`header=${at} in pd.read_excel`) && said.includes(`'${name}'`) && said.match(/do not stand in the first row/g).length === 1, `225: the row with the names is told: ${sheet}, ${line}`, said.slice(-900))
    check(!/KeyError/.test(await run(read(sheet, `, header=${at}`) + line.replace("t['SKU']", "t['Product SKU']"))), '225: and the script goes well with it', sheet)
  }
  const raw = await run(read('Plan', ', header=None') + "print(t['Product SKU'])")
  check(/with header=2 in pd\.read_excel/.test(raw), '225: the same when the sheet was read without any names', raw.slice(-900))
  for (const [what, line, more] of [['a name that is nowhere', "print(t['Price'])"], ['a row of it', "for _, row in t.iterrows():\n    print(row['item'])"]]) {
    const said = await run(read('Plain', more) + line)
    check(!/do not stand in the first row/.test(said) && /'Item', 'Cases', 'Week'/.test(said), '225: a sheet with its names on top is told as it is: ' + what, said.slice(-900))
  }
  const cut = await run(read('Plan', ', skiprows=1') + "print(t['SKU'])")
  check(!/header=2/.test(cut), '225: no wrong number when rows were left out', cut.slice(-900))
  // A row of totals below a table failed 20 times in one job (I225B, 2027-01-02), and a name with an apostrophe in each second script.
  const table = "import pandas as pd\nt = pd.DataFrame({'Brand': ['A', 'B'], 'WTD': [1, 2], 'ST%': [0.5, 0.25]})\ns = t[['WTD', 'ST%']].sum()\n"
  for (const line of ["t.loc['Grand Total'] = ['Grand Total'] + [s]", "t.iloc[-1] = ['Grand Total'] + list(s) + [0]", "t.iloc[-1] = [7.5, 3, 2]", "t.iloc[-1] = ['Grand Total'] + s.values"]) {
    const said = await run(table + line)
    check(said.includes("one value for each of its 3 columns: ['Brand', 'WTD', 'ST%']") && said.includes("t.loc['Grand Total'] = {**t.sum(numeric_only=True), 'Brand': 'Grand Total'}.") && /'ST%' is no sum/.test(said), '225: how a row of totals is written: ' + line, said.slice(-700))
  }
  const total = await run(table + "t.loc['Grand Total'] = {**t.sum(numeric_only=True), 'Brand': 'Grand Total'}\nprint(*t.iloc[-1])")
  check(/Grand Total 3(?:\.0)? 0\.75/.test(total), '225: and it works so', total)
  check(!/A row of/.test(await run("import pandas as pd\nt = pd.DataFrame({'a': ['x']})\nt.loc[0] = ['x', 'y']")), '225: nothing about totals where nothing is a number')
  const row = "row = {\"Today's Date\": 1}\n", plainly = await run(row + "if row['Today's Date']:\n    print(1)"), inside = await run(row + `print(f"Date={row['Today's Date']}, x")`)
  check(/apostrophe in Today's Date ends the text[^]*"Today's Date"\./.test(plainly) && !/take the value out/.test(plainly) && /take the value out first, such as value = row\["Today's Date"\]/.test(inside), '225: a name with an apostrophe', [plainly.slice(-400), inside.slice(-400)])
  check(!/apostrophe/.test(await run("x = 'abc\nprint(x)") + await run("print('a' 'b' c)")), '225: another slip is told as it was')
  // The script made its sheets in a second workbook, read each column one too far and wrote the first row over the headings. None of it is an error (I225B, 2027-01-02).
  const report = "import openpyxl\nfrom openpyxl import Workbook, load_workbook\nwb = Workbook(); ws = wb.active; ws.title = 'Report'\nws.append(['Store', 'Brand', 'Sales Quantity', 'Sales $', 'Stock on Hand'])\nfor i in range(1, 4): ws.append([i, 'X', i, i * 2.5, i * 3])\nwb.save('week.xlsx')\nwb = load_workbook('week.xlsx'); ws = wb['Report']\n"
  const astray = await run(report + "new = Workbook().create_sheet('By Brand'); new.append(['Brand', 'Sum'])\nwb.save('week.xlsx')"), inPlace = await run(report + "new = wb.create_sheet('By Brand'); new.append(['Brand', 'Sum'])\nwb.save('week.xlsx')\nb = Workbook(); b.active['A1'] = 1; b.save('other.xlsx'); Workbook()")
  check(/Not saved: what the script wrote into the sheet "By Brand" \(line 8\) stands in another workbook[^]*wb\.create_sheet\("Name"\)/.test(astray) && !/Not saved/.test(inPlace), '225: a sheet in a workbook that nobody saved', [astray, inPlace])
  const columns = (a, b) => `for r in range(2, 5):\n    q = ws.cell(row=r, column=${a}).value  # Sales Quantity\n    s = ws.cell(r, ${b}).value  # Sales $ (column ${b})\n    ws.cell(row=r, column=7).value = 1  # Stock on Hand\nwb.save('week.xlsx')`
  const far = await run(report + columns(4, 5)), fits = await run(report + columns(3, 4))
  check(/Look again at the columns of "Report": line 9 reads column 4, but "Sales Quantity" is column 3 \(C\), line 10 reads column 5, but "Sales \$" is column 4 \(D\)\./.test(far) && !/Look again/.test(fits), '225: a column that the script names and does not read', [far, fits])
  const sheet = (from) => `new = wb.create_sheet('Sums'); new.append(['Brand', 'Quantity', 'Sales'])\nfor i in range(3):\n    for c, v in enumerate(['B' + str(i), i, i * 2.5], 1): new.cell(row=i + ${from}, column=c).value = v\nwb.save('week.xlsx')`
  const over1 = await run(report + sheet(1)), below = await run(report + sheet(2))
  check(/A1 was "Brand" and is "B0"[^]*These were the headings in row 1[^]*Let the data begin in row 2/.test(over1) && !/Written over/.test(below), '225: data over its own headings', [over1, below])
  // Seven of eight brands of each store were written over by the next one, and the total took the row of the last brand (I225B, run 2 and 3).
  const stores = (own) => `new = wb.create_sheet('By Store'); new.append(['Store', 'Brand', 'Sum']); r = 2\ndef put(c, v): new.cell(row=r, column=c).value = v\nfor s in range(1, 5):\n    for b in ['Lancome', 'Dior', 'Shiseido']:\n        put(1, f'Store {s}'); put(2, b); put(3, s * len(b))\n${own}r += 1\nwb.save('week.xlsx')`
  const lost = await run(report + stores('    ')), kept = await run(report + stores('        '))
  check(/Row 2 of the sheet "By Store" held "Lancome" and now holds "Shiseido", and so it is in 4 rows/.test(lost) && !/Written over/.test(kept), '225: rows that the next one takes', [lost, kept])
  const totals = (row) => `new = wb.create_sheet('Sums')\nfor i, b in enumerate(['Lancome', 'Dior'], 1):\n    for c, v in enumerate([b, i * 3, i * 5.5], 1): new.cell(row=i, column=c).value = v\nfor c, v in enumerate(['Grand Total', 9, 16.5], 1): new.cell(row=${row}, column=c).value = v\nwb.save('week.xlsx')`
  const on = await run(report + totals(2)), under = await run(report + totals(3))
  check(/the row "Grand Total" stands in row 2 of the sheet "Sums", where "Dior" and its numbers had been/.test(on) && !/Written over/.test(under), '225: a total in the row of the last item', [on, under])
  const running = await run(report + "new = wb.create_sheet('Sums'); t = {}\nfor s in range(1, 5):\n    for i, b in enumerate(['Lancome', 'Dior', 'Shiseido'], 1):\n        t[b] = t.get(b, 0) + s\n        for c, v in enumerate([b, t[b], t[b] / 2], 1): new.cell(row=i, column=c).value = v\nwb.save('week.xlsx')")
  check(!/Written over/.test(running), '225: a sum that grows in its cell is none of this', running)
  // The sheet with a date above its names, and the one header= for all sheets: 11 of 19 scripts of one job. Said as soon as the sheet was read.
  const look = await run(read('Stock') + 'p = pd.read_excel("stock.xlsx", sheet_name="Plain")\nprint(list(t.columns)[:1])'), all = await run("import pandas as pd\nd = pd.read_excel('stock.xlsx', sheet_name=None, header=2)\nprint(d['Plain']['Item'])")
  check(/The names of the columns of t stand in row 2 of the sheet and not in the first one: \['Product SKU', 'In Stock \(cases\)', 'Rate of Sale'\]\. Read THIS sheet with header=1\./.test(look) && !/columns of p stand/.test(look), '225: told at the first look', look)
  check(/header=2 does not fit to d\['Plain'\]: its names would be/.test(all), '225: one header= for all sheets', all)
  // header=1 stood only in a comment, and the note said that header=1 does not fit. The rows of a cut sheet are counted anew, so they tell no number.
  const planned = await run("import pandas as pd\nd = pd.read_excel('stock.xlsx', sheet_name=None)\n# Read Stock with header=1, drop the rest\nc = d['Stock'].iloc[0:].reset_index(drop=True)\nprint(len(c), '# header=3')")
  check(/The names of the columns of d\['Stock'\] stand in row 2 [^]*Read THIS sheet with header=1\./.test(planned) && !/does not fit|columns of c stand/.test(planned), '225: a plan in a comment is no step', planned)
  // Another name for a sheet: rename_sheet() is none of openpyxl's, and then the sheet was removed with its 936 rows, in seven scripts of one job.
  const rows = "import openpyxl\nwb = openpyxl.Workbook(); a = wb.active; a.title = 'Report'\nfor i in range(20): a.append([f'Item {i}', i * 7.5, i + 1000])\nwb.save('name.xlsx')\nwb = openpyxl.load_workbook('name.xlsx'); a = wb['Report']\n"
  check(/A sheet gets another name with ws\.title = "New name"[^]*Its rows stay\./.test(await run(rows + "wb.rename_sheet('Report', 'Data')")), '225: another name for a sheet')
  const dropped = await run(rows + "wb.remove(a); wb.create_sheet('Data')\nwb.save('name.xlsx')"); check(/Gone: line 6 removed the sheet "Report", and its 20 rows stand nowhere in the saved workbook\.[^]*wb\["Report"\]\.title = "New name"/.test(dropped), '225: a sheet that was removed to rename it', dropped)
  for (const [what, code] of [['made anew', "wb.remove(a); b = wb.create_sheet('Report'); b.append(['x'])\nwb.save('name.xlsx')"], ['copied first', "b = wb.create_sheet('Data')\nfor r in a.iter_rows(values_only=True): b.append(r)\nwb.remove(a)\nwb.save('name.xlsx')"], ['renamed', "a.title = 'Data'\nwb.save('name.xlsx')"]]) { const said = await run(rows + code); check(!/Gone:/.test(said), '225: a sheet that was ' + what, said) }
  // 'Rate of Sale (cases/day' has no closing bracket in the file. The script gave it one in four places and got them back one at a time.
  const four = await run("import pandas as pd\nd = pd.DataFrame({'Rate (cases/day': [1, 2]})\nprint(d['Rate (cases/day)'].sum())\nprint(d['Rate (cases/day)'].max())\nx = d[\"Rate (cases/day)\"]")
  check(/'Rate \(cases\/day\)' is written 'Rate \(cases\/day' there, exactly so\. The script has it wrong in the lines 3, 4, 5: correct all of them at once\./.test(four), '225: every line with the wrong name', four)
  for (const [what, code, want] of [['a cell behind the last one', "for row in ws.iter_rows(min_row=2, values_only=True): print(row[5])", /row has 5 values: row\[0\] to row\[4\], so there is no row\[5\]\. They are: \[0\] Store, \[1\] Brand, \[2\] Sales Quantity, \[3\] Sales \$, \[4\] Stock on Hand\./], ['the column of a row', 'for row in ws.iter_rows(): print(row.max_column)', /This is a whole row of cells and not one cell\./], ['a letter as a number', 'print(int(ws["B2"].column_letter))', /The number of the column is cell\.column\./], ['too short a sheet', "import pandas as pd\npd.read_excel('stock.xlsx', sheet_name='Plain', header=90)", /The sheet 'Plain' has only \d+ rows, so its names stand further up/]]) { const told = await run(report + code); check(want.test(told), '225: ' + what, told.slice(-900)) }
  check((await run('import openpyxl\nfrom openpyxl.utils import get_column_letter\nprint(get_column_letter("b"), get_column_letter(28))')).trim() === 'B AB', '225: a letter stays one')
  for (const code of ["t = pd.DataFrame({'a': [1]}); t.to_csv('a.csv'); print(pd.read_csv('a.csv'))", "pd.DataFrame([['x', 2024, 2025], ['y', 3, 4], ['Sum', 5, 6]], columns=['Name', 2023, 2024]).to_excel('y.xlsx', index=False); y = pd.read_excel('y.xlsx')"]) check(!/names of the columns/.test(await run('import pandas as pd\n' + code)), '225: a table with its names on top is left alone', code)
  // The path of the upload was taken over into save(), and a script of 40 seconds failed at its last line.
  const sent = path.join(temp, 'attachments', 'v1', 'files', 'ab'), up = path.join(sent, 'sent.xlsx')
  fs.mkdirSync(sent, { recursive: true }); fs.copyFileSync(path.join(dir, 'week.xlsx'), up); const first = fs.readFileSync(up)
  const apart = await run(`import openpyxl\np = ${JSON.stringify(up)}\nwb = openpyxl.load_workbook(p); wb.active['H1'] = 'new'; wb.save(p)`)
  check(/Saved as sent\.xlsx in the project folder/.test(apart) && !/Error/.test(apart) && first.equals(fs.readFileSync(up)) && /new/.test(await run("import openpyxl\nprint(openpyxl.load_workbook('sent.xlsx').active['H1'].value)")), '225: an uploaded workbook is saved in the project', apart)
  check(/opened the uploaded original again\. What the steps before made stands in sent\.xlsx in the project folder: load_workbook\('sent\.xlsx'\)/.test(await run(`import openpyxl\np = ${JSON.stringify(up)}\nprint(openpyxl.load_workbook(p)['By Brand 2'])`)), '225: the original was opened again')
  // The share was added at the end, and a list of new names then put its name over the quantities of the month. No error, and every number below it was wrong.
  const wide = "import pandas as pd\nt = pd.DataFrame({'Brand': ['A'], 'WTD': [1], 'MTD': [7]})\nt['WTD ST%'] = t['WTD'] / 4\n"
  const over = await run(wide + "t.columns = ['Brand', 'WTD', 'WTD ST%', 'MTD']\nprint(t)")
  check(/only renames from left to right and moves nothing: "WTD ST%" was column 4 and is now the name of column 3, which was "MTD"; "MTD" was column 3 and is now the name of column 4[^]*df = df\[\['first', 'second'\]\]/.test(over), '225: names that went over other values are told', over)
  for (const line of ["t.columns = ['Brand', 'Week', 'Month', 'Share']", 't.columns = [c.lower() for c in t.columns]', "t = t[['Brand', 'WTD ST%', 'WTD']]; t.columns = ['Brand', 'Share', 'Week']", "t = t.rename(columns={'WTD': 'MTD', 'MTD': 'WTD'}); t.index = ['x']", "t = t.groupby('Brand')[['MTD', 'WTD']].sum().reset_index()"])
    check(!/went over other values|Error/.test(await run(wide + line + '\nprint(t)')), '225: and nothing is told about ' + line)
  // "Modify this spreadsheet, create a new tab": the scripts only printed the tab, and the answer said that the file was updated.
  const books = (ask) => app('attached-book.cjs').wanted(ask, false, ['Sales.xlsx'], [], dir)
  for (const ask of ['Using the attached weekly sales data sheet, modify this spreadsheet to insert a pivot table and rename it the "Data" tab. Create a new tab "Sales by Brand".', 'Update the attached workbook and add two sheets, one for each store.', 'Please clean this sheet and add a second sheet with the totals.']) check(books(ask)?.[0].name === 'Sales.xlsx', '225: this can only be done in the workbook: ' + ask)
  for (const ask of ['Look at the attached spreadsheet and create a sheet of paper plan for me.', 'Which tab of the attached workbook has the totals?', 'How many tabs are in this spreadsheet?', 'Open a new tab and look up the price.']) check(!books(ask), '225: and this changes nothing in it: ' + ask)
  const own = await run("from read_any import table\nprint(table('stock.xlsx', 'Stock')[0])\nprint(table('stock.xlsx', 'Plan')[0])")
  check(/'Product SKU': '?1000/.test(own) && !/Month End/.test(own), "225: the app's own reader finds the names below the date", own.slice(-900))
}

// 211: the app's own text helpers were taken for tools whose result may change, so the same count ran until the turn was ended.
async function helpers() {
  const lab = app('lab.cjs'), safety = app('tool-safety.cjs'), ask = user('Wrap your whole response with double quotation marks.'), text = 'I wear a mask to hide my face,\nWhat am I?\n\nAnswer: façade', name = 'mcp__lab__frequencies'
  const run = (n, s = text) => step('mcp__lab__' + n, { text: s }, lab.execute(n, s)), next = (n = 'frequencies', s = text) => call('mcp__lab__' + n, { text: s }), twice = [...run('frequencies'), ...run('frequencies')]
  for (const n of ['sha256', 'frequencies', 'log_counts', 'redact', 'text_stats']) check(!back.stuck([ask, ...run(n)], next(n)) && back.stuck([ask, ...run(n), ...run(n)], next(n)), '211: ' + n + ' with the same text gave the same twice')
  check(!back.stuck([ask, ...twice], next('frequencies', text + '!')) && !back.stuck([ask, ...twice], next('text_stats')), '211: another text or another helper is a new step')
  check(!back.stuck([ask, ...twice, user('Count it again')], next()), '211: the person asked again')
  check(!back.stuck([user('Run the count five times'), ...twice], next()), '211: the person wants it several times')
  check(back.stuck([user('Rewrite the riddle until it has three italic phrases'), ...twice], next()), '211: waiting does not change the result')
  check(back.stuck([ask, ...run('frequencies'), ...run('text_stats'), ...step('write', { file_path: 'a.md', content: 'x' }, 'Created file a.md'), ...run('frequencies')], next()), '211: nothing in between changes the result')
  const state = step('git_ops', { action: 'status' }, 'clean')
  check(back.stuck([ask, ...state, ...state, ...run('text_stats')], call('git_ops', { action: 'status' })), '211: a helper in between is no change for another look')
  check(!back.stuck([ask, ...[1, 2, 3].flatMap(() => step('mcp__labels__next', {}, 'ok'))], call('mcp__labels__next', {})), '211: the connections of the person stay free')
  // Through the gate, as in a chat: the model hears why and answers, and the job is not ended.
  const messages = [ask], turn = safety.turn(), offered = [{ type: 'function', function: { name, parameters: { type: 'object', properties: { text: { type: 'string' } } } } }]
  let ran = 0, last, ended = false
  for (let i = 0; i < 12 && !ended; i++) {
    last = await through(asks(next()), { tools: offered, stalled: (x) => (back.stuck(messages, x) ? 'again' : false), why: (x) => back.why(messages, x), once: (x) => back.once(turn, x), retry: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '"The riddle."' } }] }) })
    if (!last.calls.length) break
    ran++
    messages.push(...run('frequencies'))
    ended = safety.track(turn, messages)
  }
  check(ran === 2 && !ended && last.words.includes('The riddle.'), '211: after two equal results the model answers', { ran, ended, words: last.words })
}

// 410: the same two slides were built four times, and each refusal sent the whole chat to the model twice more.
async function made() {
  const safety = app('tool-safety.cjs'), ask = user('can you fix everything, and make 5 slides for the team meeting on thursday? let me know when it is done'), json = JSON.stringify
  const slide = (n, more) => ({ title: 'Slide ' + n, bullets: ['Point ' + n], ...more }), deck = (n, more) => ({ action: 'build_slides', outputPath: 'survey_slides.pptx', slides: Array.from({ length: n }, (_, i) => slide(i + 1)), ...more })
  const few = (n, tail) => (n < 5 ? { missing: `The request asks for 5 slides, and this deck has ${n}. ${tail}` } : {}), doc = (a) => call('doc_analytics', a)
  // What the tool really says: the first time the file is new, and after that it was there before.
  const first = (n) => json({ created: 'survey_slides.pptx', slideCount: n, bytes: 30504, ...few(n, 'Build it again with all 5.') }), next = (n) => json({ created: 'survey_slides.pptx', slideCount: n, bytes: 30504, ...few(n, 'Say so in the answer.'), replaced: 'survey_slides.pptx was there before and is replaced. The old one is kept, workspace_undo with undo_file brings it back.' })
  const one = [ask, ...step('doc_analytics', deck(2), first(2))], again = (between, a = deck(2)) => back.stuck([...one, ...between], doc(a))
  check(again([]), '410: the same slides are not built a second time')
  const why = back.why(one, doc(deck(2)))
  check(/already made survey_slides\.pptx/.test(why) && /this deck has 2/.test(why) && /all of the content/.test(why), '410: the model hears what is still missing', why)
  check(/file is saved/.test(back.why([ask, ...step('doc_analytics', deck(5), first(5))], doc(deck(5)))), '410: a deck with all slides is done')
  check(!again([], deck(5)) && !again([], deck(2, { outputPath: 'other.pptx' })), '410: five slides, or another file, is a new step')
  check(back.stuck([ask, ...step('doc_analytics', { slides: deck(2).slides, outputPath: 'survey_slides.pptx', action: 'build_slides' }, first(2))], doc(deck(2, { timeoutMs: 90000 }))), '410: another order of the fields or another time limit is the same step')
  check(!back.stuck([...one, user('The picture is gone, build it again')], doc(deck(2))), '410: the person asked again')
  // What lies in between and changes neither the deck nor what goes into it.
  for (const [what, ...s] of [['the deck was read', 'read', { file_path: 'survey_slides.pptx' }, '[This is the text taken out of survey_slides.pptx.]'], ['its text was taken out', 'doc_analytics', { action: 'extract_doc', file: 'survey_slides.pptx' }, 'Slide 1'], ['a script only counted', 'run_python', { code: 'print(len(Presentation("survey_slides.pptx").slides))' }, good('2')], ['the folder was listed', 'pwsh', { command: 'Get-ChildItem' }, 'survey_slides.pptx'],
    ['a larger deck was turned down', 'doc_analytics', deck(5), json({ error: 'slides has to be a list' })], ['a report was written', 'write', { file_path: 'report.md', content: 'x' }, 'Created file report.md'], ['a workbook was made', 'doc_analytics', { action: 'build_spreadsheet', outputPath: 'results.xlsx', sheets: [] }, json({ created: 'results.xlsx' })], ['a script saved a table', 'run_python', { code: 'df.to_csv("clean.csv")' }, good('', ['created clean.csv (1026 rows)'])]]) check(again(step(...s)), '410: still the same when ' + what)
  // What makes the same call a new step.
  for (const [what, ...s] of [['the deck was changed', 'edit', { file_path: 'survey_slides.pptx', old_string: 'a', new_string: 'b' }, 'The file survey_slides.pptx has been updated.'], ['a script wrote to the deck', 'run_python', { code: 'p.save(name)' }, good('', ['changed survey_slides.pptx'])], ['a command ran', 'pwsh', { command: 'Remove-Item *.pptx' }, ''], ['it was taken back', 'workspace_undo', { action: 'undo_file', file: 'survey_slides.pptx' }, 'ok'], ['another deck took its place', 'doc_analytics', deck(3), next(3)], ['a script changed more than it says', 'run_python', { code: 'tidy()' }, good('', ['deleted a.txt', 'and 12 more'])]]) check(!again(step(...s)), '410: a new step after ' + what)
  const shown = deck(2, { slides: [slide(1, { image: 'charts/mean by region.png' }), slide(2)] }), pictured = [ask, ...step('doc_analytics', shown, first(2))]
  check(back.stuck([...pictured, ...step('run_python', { code: 'a' }, good('', ['changed other.png']))], doc(shown)) && !back.stuck([...pictured, ...step('run_python', { code: 'a' }, good('', ['changed charts/mean by region.png']))], doc(shown)), '410: a picture on a slide that was drawn anew')
  const paper = { action: 'convert_doc', file: 'report.md', outputPath: 'report.docx' }, turned = step('doc_analytics', paper, json({ converted: 'report.docx', engine: 'pandoc' }))
  check(back.stuck([ask, ...turned], doc(paper)) && !back.stuck([ask, ...turned, ...step('run_python', { code: 'a' }, good('', ['changed chart.png']))], doc(paper)) && !back.stuck([ask, ...turned, ...step('edit', { file_path: 'report.md', old_string: 'a', new_string: 'b' }, 'The file report.md has been updated.')], doc(paper)), '410: a document is made anew after any change, because its text may show other files')
  const pdf = (change, more) => ({ action: 'change_pdf', file: 'scan.pdf', change, ...more }), did = (a, out) => [ask, ...step('doc_analytics', a, json({ created: out, pages: 3 }))]
  check(back.stuck(did(pdf('rotate', { degrees: 90, outputPath: 'turned.pdf' }), 'turned.pdf'), doc(pdf('rotate', { degrees: 90, outputPath: 'turned.pdf' }))) && !back.stuck(did(pdf('rotate', { degrees: 90, outputPath: 'scan.pdf' }), 'scan.pdf'), doc(pdf('rotate', { degrees: 90, outputPath: 'scan.pdf' }))), '410: a PDF that is turned in its own place may be turned once more')
  check(back.stuck(did(pdf('split', { outputPath: 'parts' }), ['parts/1.pdf', 'parts/2.pdf']), doc(pdf('split', { outputPath: 'parts' }))), '410: several files from one call')
  // A call that was turned down has made nothing. It may be meant to be sent again.
  for (const no of ['Error: survey_slides.pptx was there before this chat. Only if the request wants a new file, send this call again.', json({ error: 'slides has to be a list' })]) check(!back.stuck([ask, ...step('doc_analytics', deck(2), no)], doc(deck(2))), '410: a call that made nothing may come again', no)
  // The chance of a blocked step to run once more is not for a file that stands there.
  const turn = { ids: new Set() }, locked = [user('Make a deck'), ...[1, 2].flatMap(() => step('doc_analytics', deck(2), json({ error: 'The file is open in PowerPoint.' })))]
  check(!back.once(turn, doc(deck(2)), one) && !back.once(turn, doc(deck(2))), '410: insisting does not build it again')
  check(back.stuck(locked, doc(deck(2))) && back.once(turn, doc(deck(2)), locked), '410: a call that only failed keeps its chance')
  // How long a look took is no news.
  const sql = { action: 'sql_query', sql: 'select 1' }, took = (ms) => step('doc_analytics', sql, json({ rows: [[1]], durationMs: ms }))
  check(back.stuck([user('How many?'), ...took(12), ...took(19)], doc(sql)) && !back.stuck([user('How many?'), ...took(12)], doc(sql)), '410: the same answer in another time')

  // Through the gate as in a chat, with a model that wants its two slides whatever it is told. Each try reads 59,000 tokens.
  const offered = [...tools, { type: 'function', function: { name: 'doc_analytics', parameters: { type: 'object', properties: {} } } }], usage = { prompt_tokens: 59000, completion_tokens: 300, total_tokens: 59300 }
  const job = async (answer) => {
    const messages = [ask], turn = safety.turn(), steps = [], spent = []
    for (let i = 0; i < 12; i++) {
      let tries = 0, used
      const c = doc(deck(2)), r = await through(asks(c), { tools: offered, seen: turn.ids, stalled: (x) => (back.stuck(messages, x) ? 'again' : false), why: (x) => back.why(messages, x), once: (x) => back.once(turn, x, messages), standing: (x) => back.standing(turn, messages, x), onUsage: (u) => { used = u }, rescue: async () => ({ text: 'The deck has 2 of 5 slides.' }), retry: async (name, reason, detail, warm) => (tries++, { usage, choices: [answer(detail, warm) || { finish_reason: 'tool_calls', message: { tool_calls: [doc(deck(2))] } }] }) })
      spent.push(tries)
      if (!r.calls.length) return { steps, spent, words: r.words }
      const f = r.calls[0].function, a = JSON.parse(f.arguments), n = a.slides?.length
      steps.push(f.name === 'doc_analytics' ? n : f.name + ' ' + a.file_path)
      messages.push(...step(f.name, a, n ? (steps.length > 1 ? next(n) : first(n)) : '[This is the text taken out of survey_slides.pptx.]\nSlide 1'))
      if (n === 5) return { steps, spent }
    }
    return { steps, spent, words: 'no end' }
  }
  const stubborn = await job(() => null)
  check(stubborn.steps.join() === '2,read survey_slides.pptx' && /2 of 5 slides/.test(stubborn.words), '410: built once, shown once, then the person gets an answer', stubborn)
  check(Math.max(...stubborn.spent) === 1, '410: a step asks the model once more at most', stubborn.spent)
  const wakes = await job((detail, warm) => warm && /all of the content/.test(detail) && { finish_reason: 'tool_calls', message: { tool_calls: [doc(deck(5))] } })
  check(wakes.steps.join() === '2,5' && wakes.spent.join() === '0,1', '410: the whole deck is built at once in the very next step', wakes)
  const wired = fs.readFileSync(path.join(__dirname, '../app/provider.cjs'), 'utf8')
  check(/feedback\.once\(liveTurn, call, body\.messages\)/.test(wired) && /standing: [^\n]*feedback\.standing\(liveTurn, body\.messages, call\)/.test(wired), '410: a chat really uses both')
  // No reason of the gate asks twice.
  const open = { 'duplicate file change': { replay: () => true }, 'undoes a correction': { undoes: () => true }, 'unchanged failed command': { stalled: () => 'again', once: () => false }, 'forbidden address': { forbids: () => 'evil.example' }, 'paused tool': { paused: () => 'This tool is paused.' } }
  for (const [reason, options] of Object.entries(open)) {
    const c = call('edit', { file_path: 'a.md', old_string: 'a', new_string: 'b' }), heard = []
    let used
    const r = await through(asks(c), { ...options, rescue: async () => ({ text: 'Done so far.' }), onUsage: (u) => { used = u }, retry: async (name, why2, detail, warm) => (heard.push([why2, warm]), { usage, choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ ...c, id: 'again' }] } }] }) })
    check(heard.length === 1 && heard[0][0] === reason && heard[0][1] === 1 && used?.prompt_tokens === 59000, '410: asked once: ' + reason, { heard, used, kinds: r.kinds })
    if (reason === 'undoes a correction') check(r.calls[0]?.function.name === 'read' && /"a\.md"/.test(r.calls[0].function.arguments), '410: a correction that the model wants to take back is shown to it', r)
  }
}

async function main() {
  for (const part of [made, helpers, once, eight, allowed, code, finished, repair, crashing, failing, identical, headings, written, shown, circles, looking, pausing, pages, sizes]) await part()
  fs.rmSync(temp, { recursive: true, force: true })
  if (failed.length) { console.error(failed.join('\n')); process.exit(1) }
  console.log(`LoopIssueChecks: ${count} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
