'use strict'
// A problem report has to help and must never carry anything personal.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { Problems, clean } = require('../app/problems.cjs')
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-problems-')), root = path.join(base, 'Final Command')
let count = 0
const pass = () => count++
try {
  // Nothing that points to a person survives, whatever way the error writes it.
  const secret = ['Divorce', 'Taxes 2025', 'Mueller', 'anna', 'hunter2', 'Smith']
  const user = os.userInfo().username, host = os.hostname()
  for (const t of [
    `ENOENT: no such file or directory, open 'C:\\Users\\Anna Smith\\Documents\\Divorce papers.docx'`,
    `EACCES: permission denied, scandir "D:/Taxes 2025/Mueller GmbH"`,
    `Error: cannot read C:\\Users\\Anna Smith\\Taxes 2025\\a.pdf because it is open`,
    `at load (file:///C:/Users/Anna%20Smith/Divorce/x.js:12:4)`,
    `\\\\nas\\Smith\\Divorce\\x.xlsx is locked`,
    `Unexpected token 'D', "Divorce is"... is not valid JSON`,
    `fetch https://intranet.mueller.de/anna?key=hunter2 failed`,
    `mail anna.smith@mueller.de bounced`,
    `connect ECONNREFUSED 192.168.4.27:8080`,
    `token ghp_${'a1B2'.repeat(9)} refused`, `key ${'9f'.repeat(20)} refused`,
    `open /home/anna/Divorce/x failed`, 'the file `Divorce.txt` is missing',
    // A name can hold an apostrophe.
    `EPERM: operation not permitted, open 'C:\\Users\\Sean O'Smith\\AppData\\x.yml'`, `ENOENT: rename 'C:\\Users\\Sean O'Smith\\a' -> 'D:\\Anna's Divorce\\Mueller.docx'`,
    `ENOENT, open "D:\\James' Divorce\\a.txt"`, `ENOENT, open 'D:\\James' Divorce\\a.txt'`, `at x (C:\\Users\\Sean O'Smith\\Divorce\\a.js:3:1)`,
    `Cannot find path 'C:\\Users\\Sean O'Smith\\x.txt' because it does not exist.`, `open 'D:\\Anna's Divorce\\Mueller.docx' failed (code 5)`,
    `C:\\Users\\${user}\\x and ${user} on ${host} and ${user.toUpperCase()}`,
  ]) {
    const c = clean(t, root)
    for (const s of [...secret, '192.168', 'a1B2', '9f9f']) assert.ok(!c.toLowerCase().includes(s.toLowerCase()), `${s} in: ${c}`)
    for (const s of [user, host]) assert.ok(s.length < 3 || !c.toLowerCase().includes(s.toLowerCase()), c)
  }
  pass()
  // What helps to fix it stays: the kind of error, the name in the code and the place in our own files.
  const own = `TypeError: Cannot read properties of undefined (reading 'folder')\n    at list (${root}\\app\\changes.cjs:41:12)\n    at C:\\Users\\Anna Smith\\x.js:3:1`
  assert.equal(clean(own, root), `TypeError: Cannot read properties of undefined (reading 'folder')\n    at list (app/changes.cjs:41:12)\n    at <path>:3:1`); pass()
  assert.equal(clean(`copy C:\\x\\ 'reading' failed, reading 'folder'`, root), `copy <path>'…' failed, reading 'folder'`); { const was = os.userInfo; os.userInfo = () => ({ username: "Siobhan O'Malley" }); assert.equal(clean('Malley is busy', root), '<name> is busy'); os.userInfo = was } pass()
  assert.equal(clean('Not enough memory (4.2 GB free, 6 GB needed). Close some apps.', root), 'Not enough memory (4.2 GB free, 6 GB needed). Close some apps.'); assert.equal(clean('Engine exited (3221225477).', root), 'Engine exited (3221225477).'); pass()

  const folder = path.join(base, 'data'), t0 = Date.now(), make = (more = {}) => new Problems({ root, folder, version: '1.0', boot: () => t0 - 36e5, ...more })
  // Closed properly, killed, and a PC that was restarted in between.
  let p = make(); p.begin(); assert.deepEqual([p.recent().length, p.fresh], [0, null]); p.end(); p = make(); p.begin(); assert.equal(p.fresh, null); pass()
  p = make(); p.begin(); assert.equal(p.fresh, 'closed'); assert.equal(p.recent()[0].kind, 'closed'); p.seen(); assert.equal(p.fresh, null); pass()
  p = make({ boot: () => Date.now() + 5000 }); p.begin(); assert.equal(p.recent().length, 1); assert.equal(p.fresh, null); p.end(); pass()
  fs.writeFileSync(path.join(folder, 'running.json'), 'broken'); fs.writeFileSync(path.join(folder, 'problems.json'), '{'); p = make(); p.begin(); assert.deepEqual(p.recent(), []); p.end(); pass()
  // The same trouble again is one entry. The list stays short, and it is there after a restart.
  for (let i = 0; i < 5; i++) p.note('engine', 'Engine exited (1).')
  assert.equal(p.recent().length, 1); assert.equal(p.recent()[0].times, 5); for (let i = 0; i < 40; i++) p.note('app', 'Error ' + i); assert.equal(p.recent().length, 12); assert.equal(make().recent().length, 12); p.note('unknown', 'x'); p.note('app', ''); assert.equal(p.recent().length, 12); pass()
  assert.deepEqual([TypeError('x is not a function'), Error('Please wait.'), SyntaxError('Unexpected token in JSON'), null].map((e) => p.slip(e)), [true, false, false, false]); pass()
  // The text for GitHub.
  fs.mkdirSync(path.join(root, 'logs'), { recursive: true }); fs.writeFileSync(path.join(root, 'logs/engine.log'), `0.01 I fine\n0.02 E ggml: failed to allocate buffer at C:\\Users\\Anna Smith\\m.gguf\n0.03 I fine\n`)
  p.note('engine', 'Engine exited (1).')
  const text = p.text({ hardware: { gpus: [{ name: 'Card 5', total: 8192 }], totalRam: 16000 }, model: 'Small 4B', ctx: 8192, loaded: true, options: { backend: 'auto', fullAccess: false } })
  for (const s of ['App: 1.0', 'Card 5, 8 GB', 'Small 4B, 8192 context', 'auto, Ask', 'The model stopped', 'failed to allocate buffer']) assert.ok(text.includes(s), s + '\n' + text)
  assert.ok(!/Anna|fine/.test(text)); assert.ok(p.text().includes('not checked yet')); pass()
  let u = new URL(p.link('It froze. I had a long chat open.', text)); assert.equal(u.origin + u.pathname, 'https://github.com/73256Usman/FinalCommand/issues/new'); assert.equal(u.searchParams.get('title'), 'It froze.'); assert.ok(u.searchParams.get('body').startsWith('It froze. I had a long chat open.')); assert.ok(u.href.length <= 6800); pass()
  u = p.link('ü😀 '.repeat(3000), text); assert.ok(u.length <= 6800, String(u.length)); assert.ok(new URL(u).searchParams.get('body').length > 200); assert.equal(new URL(p.link('', text)).searchParams.get('title'), 'The model stopped or did not start'); pass()
  console.log(`Problem reports: ${count} checks passed`)
} finally { fs.rmSync(base, { recursive: true, force: true }) }
