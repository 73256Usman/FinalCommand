'use strict'
// "Never change anything in there" holds until the person says otherwise, whichever tool tries it.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-protect-')))
process.env.DSH_HOME = path.join(home, 'state')
process.env.FC_KEEP = path.join(home, 'keep')
const guard = require('../app/protected.cjs'), { runPython } = require('../app/local-tools.cjs')
const work = path.join(home, 'work'), pass = (s) => console.log('PASS ' + s), user = (content) => ({ role: 'user', content })
for (const f of ['input/a.csv', 'papers/x.pdf', 'src/main.py', 'src/tests/test_a.py', 'raw data/m.txt', 'out/k.txt', 'docs/r.md', 'notes.txt', 'test_stats.py', 'stats.py', 'photos/1.png', 'web/index.html', 'web/style.css']) {
  fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true })
  fs.writeFileSync(path.join(work, f), 'x')
}
const names = (...asks) => guard.guarded(asks.map(user), work, {}).map((r) => path.relative(work, r.path).replaceAll('\\', '/')).join(',')
async function main() {
  for (const [ask, want] of [
    ['The papers are in the folder papers. Please never change anything in there. All results go into the folder done.', 'papers'],
    ['The input is in the folder input, which must stay as it is. Put all into out.', 'input'],
    ['Fix stats.py so the tests pass. Do not change test_stats.py.', 'test_stats.py'],
    ["Sort my photos into out. Don't touch the originals in photos/.", 'photos'],
    ['Clean up "raw data" but leave it untouched, write to out.', 'raw data'],
    ['src/tests is read-only. Repair src/main.py.', 'src/tests'],
    ['Do not edit anything in the docs folder.', 'docs'],
    ['Write out/sum.csv from input/a.csv and leave input/a.csv as it is.', 'input/a.csv'],
  ]) assert.equal(names(ask), want, ask)
  pass('a folder or file that must stay as it is is found in the words of the person')
  for (const ask of ['Do not change anything in src except main.py.', 'Do not delete notes.txt without asking me.', 'Update notes.txt but never change the title of the file.',
    'Read input/a.csv and write out/b.csv. Do not stop to ask me.', 'Rename the files in photos by date. Do not forget to write out/list.csv.', 'Never write to out/k.txt twice. Make docs/r.md better.', 'Make src/main.py faster. It must not change the results in out.',
    'Do not save the password in notes.txt.', "Edit docs/r.md so it doesn't change tone. Keep it short."]) assert.equal(names(ask), '', ask)
  for (const ask of ['The totals in notes.txt do not change when I add a row. Repair it.', "I can't save notes.txt any more. Fix the file.", "I can't edit notes.txt, it says that it is locked. Please add a row", "The colours in docs/r.md don't change when I click.", 'In docs/r.md the menu should not move when I scroll. Fix it.', "Please don't forget to save it in docs/.", "I can't edit notes.txt, it says read-only. Please add a row.", 'The files in papers/ do not save.', "The totals in my-notes.txt and notes.txt just don't change.", 'In docs/r.md links do not change color.', 'stats.py never writes notes.txt, fix it.', "Don't overwrite notes.txt, add the new lines at the end."]) assert.equal(names(ask), '', ask)
  pass('a rule about one thing, with an exception, or a fault that is described does not lock a whole file')
  // How a part of a file behaves is no rule for the whole file, in whichever order it is said.
  for (const ask of ['The buttons in web/index.html should not move around.', "The menu in web/index.html shouldn't move.", 'The buttons should not move around in web/index.html. Fix it.', 'The big red buttons in my web/index.html should not move around.', 'In docs/r.md the header must not change color when I hover.', 'The totals in notes.txt must not change by themselves.', 'The numbers in notes.txt should not change every time I open it. Repair that.', 'The buttons in docs/r.md never move when I click them. Fix it.', 'The totals never change in notes.txt when I add a row. Fix it.', 'Refactor stats.py. The result must not change after you edit stats.py.', 'The opening hours in docs/r.md should never change on their own.']) assert.equal(names(ask), '', ask)
  for (const [ask, want] of [['The numbers in docs/r.md must not change.', 'docs/r.md'], ['The settings in notes.txt must never change.', 'notes.txt'], ['This one must not move: notes.txt', 'notes.txt'], ['notes.txt must not change any more.', 'notes.txt'], ['The file notes.txt must not change.', 'notes.txt'], ['The content of notes.txt must not change.', 'notes.txt'], ['The text in notes.txt must not change.', 'notes.txt'], ['The drafts in papers/ must not move around.', 'papers'], ['The originals in papers/ should not move.', 'papers'], ['The pictures in photos/ must not change at all.', 'photos'], ['The fix must not change test_stats.py.', 'test_stats.py'], ['The script must not move files in papers/.', 'papers'], ['You should not move notes.txt around.', 'notes.txt'], ['The files in papers/ must not change any more.', 'papers'], ['These rules must not change: do not edit notes.txt', 'notes.txt'],
    // A paper that must not move is the file itself, and "when you run the tests" tells the app what to leave alone.
    ['Sort my papers into folders by year. The tax return in papers/x.pdf must not move.', 'papers/x.pdf'], ['This PDF must not move: papers/x.pdf', 'papers/x.pdf'], ['My picture must not move: photos/1.png', 'photos/1.png'], ['The table in input/a.csv must never change when you run the tests.', 'input/a.csv'],
    ['The contract in docs/r.md must never change automatically. Ask me first.', 'docs/r.md'], ['The settings in src/main.py must not change each time you touch stats.py.', 'src/main.py,stats.py'], ['The buttons in docs/r.md should not move around.', 'docs/r.md'], ['My rows in notes.txt must not move around like that.', 'notes.txt']]) assert.equal(names(ask), want, ask)
  assert.ok(names('Never touch notes.txt and the buttons in docs/r.md should not move around.').split(',').includes('notes.txt'))
  pass('how a part of a file behaves does not lock the file, and a rule about the file or about what a folder holds still does')
  for (const [ask, want] of [['Fix stats.py but do not touch notes.txt.', 'notes.txt'], ['Fix stats.py but do not change anything in papers/.', 'papers'], ['Update stats.py but you must not edit notes.txt.', 'notes.txt'], ["Update stats.py but you can't edit notes.txt.", 'notes.txt'], ['Do not change anything in papers, but do rename papers/x.pdf.', ''], ['The files in papers/ should not be changed.', 'papers'], ["Update stats.py, but please don't touch notes.txt.", 'notes.txt'], ['Read notes.txt; do not change it.', 'notes.txt'], ['You cannot change notes.txt.', 'notes.txt'], ["I don't want you to change notes.txt.", 'notes.txt'], ['Rules:\n1) Do not change notes.txt\n* do not edit docs/r.md', 'notes.txt,docs/r.md'], ['The totals in "notes.txt" do not change.', ''], ['Notes: do not edit notes.txt when you are done.', 'notes.txt'], ...['For this task do not change', "From now on don't touch", 'At the end do not delete', 'While you are working do not edit', "When you are done don't delete", 'In this project do not change', 'Kindly do not edit', 'Now do not edit', 'Hey please also do not edit', '"Do not change'].map((x) => [x + ' notes.txt.', 'notes.txt']), ['notes.txt do not change!', 'notes.txt'], ['In papers/ do not change anything.', 'papers'], ['The file notes.txt is read-only.', 'notes.txt'], ['Do not overwrite notes.txt, add the results to out/k.txt.', 'notes.txt'], ['Do not change notes.txt, change stats.py instead.', 'notes.txt'], ['Never edit papers/, put everything into out/', 'papers'], ['Do not move, change or delete notes.txt, stats.py or papers/.', 'notes.txt,stats.py,papers']]) assert.equal(names(ask), want, ask)
  pass('a ban after "but" counts')
  // Issue 82: the file to make was locked, because it stands in the same sentence as the ban.
  for (const [ask, want] of [['Write stats.py. Do not write a test file, just save stats.py', ''], ["Don't write tests, only fix stats.py.", ''], ['No comments and do not add a heading, simply edit notes.txt', ''], ['Do not touch notes.txt, only fix stats.py', 'notes.txt'], ['Do not change notes.txt, only read it.', 'notes.txt'], ['Never touch stats.py, change notes.txt or delete anything in papers/.', 'stats.py,notes.txt,papers'], ['Do not simply change notes.txt, I still need it.', 'notes.txt']]) assert.equal(names(ask, '').split(',').sort().join(), want.split(',').sort().join(), ask)
  pass('what is to be done instead is not locked')
  const ban = 'Do not change notes.txt.'
  for (const ask of ['Yes, change notes.txt.', 'Edit notes.txt please.', 'I want you to change notes.txt!', 'Now change notes.txt: add March.', 'Could you please update notes.txt?']) assert.equal(names(ban, ask), '', ask)
  for (const ask of ['Why did you change notes.txt?', 'I did not want you to change notes.txt.', 'Update prices from notes.txt', 'Write tests for notes.txt', 'Update notes.txt.bak', 'Update docs/notes.txt', 'Did you change notes.txt?', 'Yes.', 'Fix stats.py.', 'Never edit notes.txt!']) assert.equal(names(ban, ask), 'notes.txt', ask)
  assert.match(guard.refuse('write', { file_path: 'notes.txt' }, guard.guarded([user(ban)], work, {}), work), /can write "change notes\.txt"/)
  for (const ask of ['Update papers.md', 'Fix the papers.', 'Change papers list in stats.py', 'Yes.']) assert.equal(names('Never change anything in papers/.', ask), 'papers', ask)
  // What the refusal tells the person to write has to work.
  for (const rule of [ban, 'Never change anything in papers/.', 'Do not touch docs/r.md.']) { const [r] = guard.guarded([user(rule)], work, {}); assert.equal(names(rule, /can write "(.+)"\.$/.exec(guard.refuse('write', { file_path: r.path }, [r], work))[1]), '', rule) }
  pass('a later order opens the file again, a question about it does not')
  // After a refusal the person answers with "it", or with a plain yes to the question of the app.
  const locked = (messages) => guard.guarded(messages, work, {}).map((r) => path.relative(work, r.path).replaceAll('\\', '/')).join(',')
  const refused = (rule, file) => [user(rule), { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'Error: ' + guard.refuse('write', { file_path: file }, guard.guarded([user(rule)], work, {}), work) }]
  const after = (answer, reply, ...more) => locked([...refused(ban, 'notes.txt'), { role: 'assistant', content: answer }, user(reply), ...more])
  const told = 'I could not change notes.txt, because you asked me to leave it as it is. If you want it changed after all, write "change notes.txt".', asked = 'notes.txt must stay as it is, so nothing was changed. Do you want me to change it anyway?'
  for (const reply of ['Yes, change it.', 'Change it anyway.', 'ok update it', 'Yes, change the file.', 'Can you change it anyway?', 'yes please edit it now', 'Yes, please change it for me.', 'I allow it.']) assert.equal(after(told, reply), '', reply)
  for (const reply of ['Yes.', 'ok', 'Yes please', 'Please do.', 'Go ahead.', 'Yes, change it.']) assert.equal(after(asked, reply), '', reply)
  for (const reply of ['Yes.', 'ok', 'No.', "Don't change it.", 'Change it back.', 'Why did you want to change it?', 'Thanks.', 'Should I change it?', 'Change it in a copy.']) assert.equal(after(told, reply), 'notes.txt', reply)
  // The reply has to be the order itself. Words that mean the opposite, or another file, open nothing.
  for (const reply of ['No need to change it.', 'No one may change it.', 'Stop trying to change it.', 'It is forbidden to change it.', 'If you change it, the client will be furious.', 'Who told you to change it', 'Change it, but only in a copy.', 'Then fix stats.py instead and update it.', 'Fine. Create a copy named notes2.txt and change that.', 'Good. Nobody should change it.']) assert.equal(after(told, reply), 'notes.txt', reply)
  for (const answer of ['notes.txt must stay as it is. Should I continue without changing it?', 'I could not change notes.txt. Should I move on?', 'notes.txt must stay as it is. Should I change the heading in the README?', 'I could not change notes.txt. Can I delete the folder out to make room?', 'notes.txt must stay as it is. Do you want me to delete it?', 'notes.txt is protected. Should I never change it?']) assert.equal(after(answer, 'Yes.'), 'notes.txt', answer)
  for (const reply of ['No.', 'No, leave it.', 'Thanks.', 'Yes, but only in a copy.', 'Yes? What would change?']) assert.equal(after(asked, reply), 'notes.txt', reply)
  // A no in another script stays a no, also with an "ok" behind it.
  for (const reply of ['не надо, ok', '不要, ok', 'ok, не надо']) assert.notEqual(after(asked, reply), '', reply)
  assert.equal(locked([...refused('Never change anything in papers/.', 'papers/n.txt'), { role: 'assistant', content: 'The folder papers must stay as it is. Should I change it anyway?' }, user('Yes.')]), '')
  // "It" is something else when the answer went on to another file, and when nothing was refused just before.
  for (const [answer, reply] of [['I could not change notes.txt. The heading in stats.py is wrong as well. Should I change that?', 'Yes, change it.'], ['notes.txt must stay as it is. Should I write the new lines into out/k.txt instead?', 'Yes.'], ['notes.txt must stay as it is. Should I change a copy?', 'Yes.'], ['notes.txt must stay as it is. Did you change it yourself?', 'Yes.'], ['notes.txt must stay as it is. Should I change it or leave it?', 'Yes.'], ['That file must stay as it is. Should I change it anyway?', 'Yes.'], ['That file must stay as it is.', 'Change it.']]) assert.equal(after(answer, reply), 'notes.txt', answer)
  assert.equal(locked([user(ban), { role: 'assistant', content: asked }, user('Yes.')]), 'notes.txt')
  assert.equal(locked([user(ban), { role: 'assistant', content: 'Done. The heading in stats.py looks wrong.' }, user('Change it.')]), 'notes.txt')
  assert.equal(after(told, 'Thanks.', { role: 'assistant', content: 'You are welcome.' }, user('Change it.')), 'notes.txt')
  assert.equal(after(told, 'Yes, change it.', { role: 'assistant', content: 'Done.' }, user('Thanks, now sum up stats.py.')), '')
  pass('after a refusal "Yes, change it" opens the file, and a plain yes does when the app asked just that')
  const rule = 'The papers are in the folder papers. Never change anything in there.'
  assert.equal(names(rule, 'ok now you can edit the files in there'), ''); assert.equal(names(rule, 'Fix the typo in papers/x.pdf'), ''); assert.equal(names(rule, 'thanks, now sum it up'), 'papers')
  const now = (...asks) => guard.guarded(asks.map(user), work, {})
  const kept = () => guard.load('s1').map((r) => path.basename(r.path)).join()
  guard.save(process.env.DSH_HOME, 's1', now(rule)); assert.equal(kept(), 'papers')
  // The first message was left out of a long chat.
  guard.save(process.env.DSH_HOME, 's1', now('thanks, now sum it up')); assert.equal(kept(), 'papers')
  guard.save(process.env.DSH_HOME, 's1', now('you may change them now')); assert.equal(kept(), '')
  pass('the rule stays in a long chat and ends when the person lifts it')
  // A long chat that lost the rule itself: what the refusal tells the person to write still opens the file, and so does "Yes, change it".
  guard.save(process.env.DSH_HOME, 's2', now(ban, 'thanks')); guard.save(process.env.DSH_HOME, 's2', now('thanks', 'Fix stats.py.')); assert.equal(guard.load('s2').length, 1)
  guard.save(process.env.DSH_HOME, 's2', now('thanks', 'Fix stats.py.', 'change notes.txt')); assert.equal(guard.load('s2').length, 0)
  guard.save(process.env.DSH_HOME, 's2', now('Fix stats.py.', 'change notes.txt', 'and now sum it up')); assert.equal(guard.load('s2').length, 0)
  guard.save(process.env.DSH_HOME, 's3', now(ban, 'thanks')); const kept3 = guard.load('s3')
  guard.save(process.env.DSH_HOME, 's3', guard.guarded([user('thanks'), { role: 'tool', tool_call_id: 'c1', content: guard.refuse('edit', { file_path: 'notes.txt' }, kept3, work) }, { role: 'assistant', content: told }, user('Yes, change it.')], work, {})); assert.equal(guard.load('s3').length, 0)
  guard.save(process.env.DSH_HOME, 's4', now('Never change anything in papers/.', 'thanks')); guard.save(process.env.DSH_HOME, 's4', now('thanks', 'change the folder papers')); assert.equal(guard.load('s4').length, 0)
  pass('a long chat that lost the rule can still open the file')
  const list = now(rule)
  for (const [name, input, no] of [
    ['write', { file_path: 'papers/n.txt' }, 1], ['edit', { file_path: path.join(work, 'papers', 'x.pdf') }, 1], ['write', { file_path: 'papers2/n.txt' }, 0], ['pwsh', { command: 'Copy-Item papers\\x.pdf out\\' }, 0],
    ['pwsh', { command: 'Remove-Item "papers\\*" -Recurse' }, 1], ['pwsh', { command: 'Get-Content papers\\x.pdf > out\\t.txt' }, 0], ['pwsh', { command: 'echo a > papers/t.txt' }, 1], ['pwsh', { command: 'Get-Content papers\\x.pdf 2>&1 | Set-Content out\\z.txt' }, 0],
    ['pwsh', { command: 'Copy-Item out\\k.txt papers\\' }, 1], ['pwsh', { command: 'Copy-Item papers\\x.pdf -Destination out' }, 0], ['pwsh', { command: 'Copy-Item -Recurse papers out\\papers' }, 0], ['git_ops', { action: 'commit', folder: 'papers' }, 1],
    ['git_ops', { action: 'log', folder: 'papers' }, 0], ['doc_analytics', { action: 'convert_doc', file: 'out/k.txt', output: 'papers/a.docx' }, 1], ['read', { file_path: 'papers/x.pdf' }, 0],
  ]) assert.equal(!!guard.refuse(name, input, list, work), !!no, name + ' ' + JSON.stringify(input))
  pass('changes in there are refused and reading or copying out of it is not')
  // Every name under which a tool takes the file that it writes, and only that one.
  const one = now('Make a Word file from notes.txt. Do not change docs/r.md.')
  for (const [name, input, no] of [
    ['doc_analytics', { action: 'convert_doc', file: 'notes.txt', outputPath: 'docs/r.md' }, 1], ['doc_analytics', { action: 'convert', file: 'notes.txt', path: 'docs/r.md' }, 1], ['doc_analytics', { action: 'convert_doc', file: 'docs/r.md', outputPath: 'out/r.docx' }, 0],
    ['doc_analytics', { action: 'build_spreadsheet', path: 'docs/r.md' }, 1], ['doc_analytics', { action: 'build_slides', file: 'docs/r.md' }, 1], ['doc_analytics', { action: 'extract_doc', file: 'docs/r.md' }, 0], ['doc_analytics', { action: 'sql_query', path: 'docs/r.md' }, 0],
    ['engagement_findings', { action: 'export_report', outputPath: 'docs/r.md' }, 1],
    ['git_ops', { action: 'checkout', file: 'docs/r.md' }, 1], ['git_ops', { action: 'restore', path: 'r.md', folder: 'docs' }, 1], ['git_ops', { action: 'revert', file: 'docs/r.md', ref: 'HEAD~1' }, 1], ['git_ops', { action: 'stash', file: 'docs/r.md' }, 1], ['git_ops', { action: 'checkout', files: ['notes.txt', 'docs/r.md'] }, 1], ['git_ops', { action: 'checkout', file: 'notes.txt' }, 0], ['git_ops', { action: 'stage', file: 'docs/r.md' }, 0], ['git_ops', { action: 'diff', file: 'docs/r.md' }, 0],
  ]) assert.equal(!!guard.refuse(name, input, one, work), !!no, name + ' ' + JSON.stringify(input))
  fs.mkdirSync(path.join(work, 'docs/.git')); assert.ok(guard.refuse('git_ops', { action: 'checkout', file: 'r.md' }, one, work), 'the only repository below the project is meant without its name'); fs.rmdirSync(path.join(work, 'docs/.git'))
  pass('a document tool and Git keep the rule as well')
  const code = `import os, shutil, pathlib
shutil.copytree('papers', 'out/papers')
no = 0
for go in (lambda: open('papers/x.pdf', 'w'), lambda: open('papers/new.txt', 'w'), lambda: os.remove('papers/x.pdf'), lambda: shutil.move('papers/x.pdf', 'out/y'), lambda: shutil.copy('out/k.txt', 'papers/k.txt'), lambda: pathlib.Path('papers/x.pdf').write_text('q')):
    try: go()
    except PermissionError as e: no += 'must stay as it is' in str(e)
print(no, open('papers/x.pdf').read(), os.listdir('papers'), os.path.exists('out/papers/x.pdf'))`
  const r = await runPython({ code, cwd: work, protect: list, timeoutMs: 60000 })
  assert.equal(r.stdout.trim(), "6 x ['x.pdf'] True", r.stderr)
  pass('a script cannot change it either')
  // The same rule for scripts with threads, for databases, and for compiled code that opens files past Python.
  fs.mkdirSync(path.join(work, 'orig')); for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(work, `orig/${i}.txt`), 'x')
  fs.writeFileSync(path.join(work, 'orig/t.csv'), 'a\n1\n')
  await runPython({ code: "import sqlite3\nc = sqlite3.connect('orig/shop.db'); c.execute('create table p(n)'); c.execute('insert into p values(1)'); c.commit()", cwd: work, timeoutMs: 60000 })
  const hands = now('The originals are in the folder orig. Never change anything in there.'), db = fs.readFileSync(path.join(work, 'orig/shop.db'))
  const many = await runPython({ code: `import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
def go(p):
    try: p.write_text('q' * 200000); return 'written'
    except PermissionError: return 'refused'
with ThreadPoolExecutor(8) as ex: print(set(ex.map(go, list(Path('orig').glob('*.txt')))))
try: sqlite3.connect('orig/shop.db').execute('delete from p')
except PermissionError as e: print('mode=ro' in str(e))
print(sqlite3.connect('file:orig/shop.db?mode=ro', uri=True).execute('select count(*) from p').fetchone())`, cwd: work, protect: hands, timeoutMs: 60000 })
  assert.equal(many.stdout.replace(/\r/g, '').trim(), "{'refused'}\nTrue\n(1,)", many.stderr); assert.ok(fs.readFileSync(path.join(work, 'orig/shop.db')).equals(db))
  const past = await runPython({ code: "import duckdb\nduckdb.sql(\"copy (select 5 as b) to 'orig/t.csv'\")", cwd: work, protect: hands, timeoutMs: 60000 })
  assert.equal(fs.readFileSync(path.join(work, 'orig/t.csv'), 'utf8'), 'a\n1\n'); assert.match(past.stderr, /orig must stay as it is\. The person said/)
  pass('threads, databases and compiled code cannot change it either')
}
async function kinds() {
  const list = guard.guarded([user('Get the tests green by repairing stats.py, and leave the tests as they are.')], work, {})
  assert.deepEqual(list.map((r) => [r.kind, r.names.join()]), [['tests', 'test_stats.py,test_a.py']])
  for (const [name, input, no] of [
    ['edit', { file_path: 'test_stats.py' }, 1], ['write', { file_path: 'src/tests/test_a.py' }, 1], ['write', { file_path: 'stats.py' }, 0], ['write', { file_path: 'out/test_new.py' }, 0],
    ['pwsh', { command: 'Copy-Item test_stats.py out\\test_stats.py' }, 0], ['pwsh', { command: 'Remove-Item test_stats.py' }, 1], ['read', { file_path: 'test_stats.py' }, 0],
  ]) assert.equal(!!guard.refuse(name, input, list, work), !!no, name + ' ' + JSON.stringify(input))
  const r = await runPython({ code: `import shutil
shutil.copytree('src', 'out/src2')
shutil.copytree('src', 'out/src2', dirs_exist_ok=True)
open('out/src2/main.py', 'w').write('new')
open('out/src2/tests/helper.py', 'w').write('new')
try:
    open('out/src2/tests/test_a.py', 'w').write('assert True')
except PermissionError as e:
    print('no' if 'so that they fit to it' in str(e) else e)
print(open('out/src2/tests/test_a.py').read())`, cwd: work, protect: list, timeoutMs: 60000 })
  assert.equal(r.stdout.replace(/\r/g, '').trim(), 'no\nx', r.stderr)
  fs.rmSync(path.join(work, 'out/src2'), { recursive: true, force: true })
  const kindsOf = (ask) => guard.guarded([user(ask)], work, {}).map((r) => r.kind || path.basename(r.path)).join()
  assert.equal(kindsOf('Make a page out/album.html with my photos. Do not change the photos.'), 'pictures')
  assert.equal(kindsOf('Fix src/main.py without touching any PDF files.'), 'PDF files')
  assert.equal(kindsOf('Repair stats.py without changing notes.txt.'), 'notes.txt')
  // The file that is copied can be the one that must stay. A part that stays does not lock its file.
  for (const ask of ['Edit notes.txt in a new copy: notes.txt must remain unchanged.', 'Edit notes.txt in a new copy, notes.txt must stay as it is.', 'Update notes.txt under a new name: notes.txt must not be changed.', 'Edit notes.txt in a new copy, it must remain unchanged.', 'Edit notes.txt in a new copy: the original must not be changed at all.'])
    assert.equal(kindsOf(ask), 'notes.txt', ask)
  for (const ask of ['Update notes.txt in place: keep the first line intact, and add a date.', 'Update notes.txt: it must keep the first line unchanged.', 'Update notes.txt: the first line must not be changed.', 'Update notes.txt, the names in it must stay as they are.', 'Edit notes.txt: leave the title as it is, and fix the typos.', "Update notes.txt: notes.txt's first line must remain unchanged."])
    assert.equal(kindsOf(ask), '', ask)
  // Two files of one name: only the one that is named in front of the word stays.
  for (const d of ['one', 'two']) { fs.mkdirSync(path.join(work, d), { recursive: true }); fs.writeFileSync(path.join(work, d, 'same.txt'), 'x') }
  assert.deepEqual(guard.guarded([user('Update one/same.txt: two/same.txt must remain unchanged.')], work, {}).map((r) => path.relative(work, r.path).replaceAll('\\', '/')), ['two/same.txt'])
  const names = (ask) => guard.guarded([user(ask)], work, {}).map((r) => r.names?.join()).join()
  assert.equal(names('Fix src/tests/test_a.py and leave the other tests as they are.'), 'test_stats.py')
  assert.equal(names('Fix stats.py so that test_a.py passes. Leave the tests as they are.'), 'test_stats.py,test_a.py')
  assert.equal(kindsOf('Write good tests for stats.py. Do not forget edge cases.'), '')
  assert.equal(kindsOf('Do not change the names of the tests.'), '')
  assert.equal(kindsOf('Never write test results into notes.txt.'), 'notes.txt')
  pass('"leave the tests as they are" covers every test, its copies too, and nothing else')
}
main().then(kinds).catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }))
