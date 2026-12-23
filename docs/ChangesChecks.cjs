'use strict'
// What a chat changed in its files: found for every kind of tool, counted right, and safe to take back.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-changes-'))
process.env.DSH_HOME = path.join(base, 'home')
process.env.FC_KEEP = path.join(process.env.DSH_HOME, 'temp', 'undo', 'commands')
process.env.FC_KEEP_SCRIPT = path.join(__dirname, '../app/keep.ps1')
const c = require('../app/changes.cjs'), tools = require('../app/local-tools.cjs')
let count = 0
const pass = () => count++, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const folder = path.join(base, 'Projekt ü'), at = (n) => path.join(folder, n)
const put = (n, t) => { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), t) }
const get = (n) => (fs.existsSync(at(n)) ? fs.readFileSync(at(n), 'utf8') : null)
const names = (x) => Object.fromEntries(x.files.map((f) => [(f.place ? f.place + '/' : '') + f.name, f.kind + ' +' + f.added + ' -' + f.removed]))
// One tool call, the way the app runs it.
async function tool(sid, fn, file) {
  await wait(120)
  const from = Date.now(), before = file && tools.captureOriginal('edit', at(file))
  await fn()
  c.record(sid, from)
  if (before) tools.saveUndo(sid, before)
  await wait(120)
}
;(async () => {
  put('report.md', 'one\ntwo\nthree\nfour\n'); put('old/data.csv', 'a,b\r\n1,2\r\n'); put('mine.txt', 'not touched'); put('photo.png', Buffer.from([137, 80, 0, 1, 2]))
  assert.deepEqual(c.list('s1', folder), { files: [], added: 0, removed: 0, more: 0 }); assert.deepEqual(c.list('', folder).files, []); pass()
  // An edit counts from the first original, however often the file changes after that.
  await tool('s1', () => put('report.md', 'one\n2\nthree\nfour\n'), 'report.md')
  await tool('s1', () => put('report.md', 'one\n2\nthree\nfour\nfive\nsix\n'), 'report.md')
  assert.deepEqual(names(c.list('s1', folder)), { 'report.md': 'changed +3 -1' }); pass()
  // Files that a command makes have no copy of their own. A file the person saves between two tools is not counted.
  await wait(1600); put('mine.txt', 'my own work'); await wait(100)
  await tool('s1', () => { put('src/new.py', 'a = 1\nb = 2'); put('node_modules/x/i.js', 'x'); put('chart.png', Buffer.from([1, 0, 2])) })
  let x = c.list('s1', folder); assert.deepEqual(names(x), { 'report.md': 'changed +3 -1', 'src/new.py': 'new +2 -0', 'chart.png': 'new +0 -0' }); assert.deepEqual([x.added, x.removed], [5, 1]); pass()
  assert.deepEqual(c.list('other', folder).files, []); pass()
  // Real programs: a script and a command that change, make and delete files.
  const python = path.join(__dirname, '../runtime/python/python.exe')
  if (fs.existsSync(python)) {
    const from = Date.now(); await tools.runPython({ code: "import os\nopen('old/data.csv','a').write('3,4\\n')\nopen('made.txt','w').write('x\\ny\\nz\\n')\nos.remove('photo.png')", cwd: folder }); c.record('s1', from); await wait(120)
    x = names(c.list('s1', folder)); assert.equal(x['old/data.csv'], 'changed +1 -0'); assert.equal(x['made.txt'], 'new +3 -0'); assert.equal(x['photo.png'], 'deleted +0 -0'); pass()
    c.undo('s1', folder, at('photo.png')); assert.deepEqual([...fs.readFileSync(at('photo.png'))], [137, 80, 0, 1, 2]); pass()
  }
  // The lines, with a little around them.
  let d = c.detail('s1', folder, at('report.md')); assert.deepEqual(d.rows.map((r) => r[0] + r[3]), [' one', '-two', '+2', ' three', ' four', '+five', '+six']); assert.deepEqual(d.rows[2].slice(1, 3), [0, 2]); pass()
  put('long.txt', Array.from({ length: 500 }, (_, i) => 'row ' + i).join('\n')); await wait(1600)
  await tool('s1', () => put('long.txt', get('long.txt').replace('row 250', 'row X')), 'long.txt'); d = c.detail('s1', folder, at('long.txt')); assert.deepEqual([d.rows.length, d.rows[0], d.rows.at(-1)], [10, ['…', 0, 0, 247], ['…', 0, 0, 246]]); assert.deepEqual([d.added, d.removed], [1, 1]); pass()
  assert.equal(c.detail('s1', folder, at('chart.png')).plain, false); assert.throws(() => c.detail('s1', folder, at('mine.txt')), /not changed in this chat/); pass()
  // Undo and Redo, for a changed file and for a new one. Nothing is lost on the way.
  const now = get('report.md'); let u = c.undo('s1', folder, at('report.md')); assert.equal(get('report.md'), 'one\ntwo\nthree\nfour\n'); assert.ok(!names(c.list('s1', folder))['report.md']); c.redo('s1', folder, u.id); assert.equal(get('report.md'), now); assert.equal(names(c.list('s1', folder))['report.md'], 'changed +3 -1'); pass()
  u = c.undo('s1', folder, at('src/new.py')); assert.equal(get('src/new.py'), null); assert.ok(!names(c.list('s1', folder))['src/new.py']); c.redo('s1', folder, u.id); assert.equal(get('src/new.py'), 'a = 1\nb = 2'); assert.equal(names(c.list('s1', folder))['src/new.py'], 'new +2 -0'); assert.throws(() => c.redo('s1', folder, 'nope'), /no longer here/); pass()
  assert.throws(() => c.undo('s1', folder, at('mine.txt')), /not changed/); assert.equal(get('mine.txt'), 'my own work'); pass()
  // The first original survives a very long chat.
  put('big.txt', 'start\n'); await wait(1600)
  for (let i = 0; i < 130; i++) { const o = tools.captureOriginal('edit', at('big.txt')); put('big.txt', 'start\n' + i + '\n'); tools.saveUndo('s1', o) }
  c.undo('s1', folder, at('big.txt')); assert.equal(get('big.txt'), 'start\n'); pass()
  // Only other line ends are no change. A huge rewrite still gets an answer in time.
  put('ends.txt', 'a\nb\n'); await wait(1600); await tool('s1', () => put('ends.txt', 'a\r\nb\r\n'), 'ends.txt'); assert.ok(!names(c.list('s1', folder))['ends.txt']); pass()
  put('huge.txt', Array.from({ length: 30000 }, (_, i) => 'a' + i).join('\n')); await wait(1600); await tool('s1', () => put('huge.txt', Array.from({ length: 30000 }, (_, i) => 'b' + i * 7).join('\n')), 'huge.txt')
  let t = Date.now(); assert.equal(names(c.list('s1', folder))['huge.txt'], 'changed +30000 -30000'); assert.ok(Date.now() - t < 4000); t = Date.now(); c.list('s1', folder); assert.ok(Date.now() - t < 400, 'the second look is quick'); pass()
  // The same through the helper beside the app, with its errors in plain words.
  assert.deepEqual(names(await c.ask('list', 's1', folder)), names(c.list('s1', folder))); await assert.rejects(c.ask('undo', 's1', folder, at('mine.txt')), /not changed in this chat/); pass()
  console.log(`Changes: ${count} checks passed`)
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); process.exit() })
