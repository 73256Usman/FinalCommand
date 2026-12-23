'use strict'
// "Never change anything in there" holds until the person says otherwise, whichever tool tries it.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-protect-')))
process.env.DSH_HOME = path.join(home, 'state')
process.env.FC_KEEP = path.join(home, 'keep')
const guard = require('../app/protected.cjs'), { runPython } = require('../app/local-tools.cjs')
const work = path.join(home, 'work'), pass = (s) => console.log('PASS ' + s), user = (content) => ({ role: 'user', content })
for (const f of ['input/a.csv', 'papers/x.pdf', 'src/main.py', 'src/tests/test_a.py', 'raw data/m.txt', 'out/k.txt', 'docs/r.md', 'notes.txt', 'test_stats.py', 'stats.py', 'photos/1.png']) {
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
  pass('a rule about one thing, or with an exception, does not lock a whole file')
  const rule = 'The papers are in the folder papers. Never change anything in there.'
  assert.equal(names(rule, 'ok now you can edit the files in there'), ''); assert.equal(names(rule, 'Fix the typo in papers/x.pdf'), ''); assert.equal(names(rule, 'thanks, now sum it up'), 'papers')
  const now = (...asks) => guard.guarded(asks.map(user), work, {})
  const kept = () => guard.load('s1').map((r) => path.basename(r.path)).join()
  guard.save(process.env.DSH_HOME, 's1', now(rule)); assert.equal(kept(), 'papers')
  // The first message was left out of a long chat.
  guard.save(process.env.DSH_HOME, 's1', now('thanks, now sum it up')); assert.equal(kept(), 'papers')
  guard.save(process.env.DSH_HOME, 's1', now('you may change them now')); assert.equal(kept(), '')
  pass('the rule stays in a long chat and ends when the person lifts it')
  const list = now(rule)
  for (const [name, input, no] of [
    ['write', { file_path: 'papers/n.txt' }, 1], ['edit', { file_path: path.join(work, 'papers', 'x.pdf') }, 1], ['write', { file_path: 'papers2/n.txt' }, 0], ['pwsh', { command: 'Copy-Item papers\\x.pdf out\\' }, 0],
    ['pwsh', { command: 'Remove-Item "papers\\*" -Recurse' }, 1], ['pwsh', { command: 'Get-Content papers\\x.pdf > out\\t.txt' }, 0], ['pwsh', { command: 'echo a > papers/t.txt' }, 1], ['pwsh', { command: 'Get-Content papers\\x.pdf 2>&1 | Set-Content out\\z.txt' }, 0],
    ['pwsh', { command: 'Copy-Item out\\k.txt papers\\' }, 1], ['pwsh', { command: 'Copy-Item papers\\x.pdf -Destination out' }, 0], ['pwsh', { command: 'Copy-Item -Recurse papers out\\papers' }, 0], ['git_ops', { action: 'commit', folder: 'papers' }, 1],
    ['git_ops', { action: 'log', folder: 'papers' }, 0], ['doc_analytics', { output: 'papers/a.docx' }, 1], ['read', { file_path: 'papers/x.pdf' }, 0],
  ]) assert.equal(!!guard.refuse(name, input, list, work), !!no, name + ' ' + JSON.stringify(input))
  pass('changes in there are refused and reading or copying out of it is not')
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
  const names = (ask) => guard.guarded([user(ask)], work, {}).map((r) => r.names?.join()).join()
  assert.equal(names('Fix src/tests/test_a.py and leave the other tests as they are.'), 'test_stats.py')
  assert.equal(names('Fix stats.py so that test_a.py passes. Leave the tests as they are.'), 'test_stats.py,test_a.py')
  assert.equal(kindsOf('Write good tests for stats.py. Do not forget edge cases.'), '')
  assert.equal(kindsOf('Do not change the names of the tests.'), '')
  assert.equal(kindsOf('Never write test results into notes.txt.'), 'notes.txt')
  pass('"leave the tests as they are" covers every test, its copies too, and nothing else')
}
main().then(kinds).catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }))
