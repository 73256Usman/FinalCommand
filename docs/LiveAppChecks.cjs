'use strict'
// Starting what was built: found by itself, up until it is stopped, new code runs without being asked, nothing leaves this PC.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http')
const { Apps, detect } = require('../app/live-app.cjs')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-live-')))
const put = (f, s) => { const p = path.join(home, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p }
const at = (f) => path.join(home, f), pass = (n) => console.log('PASS ' + n)
const get = (url, headers = {}) => new Promise((ok, no) => http.get(url, { headers }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => ok([r.statusCode, s, r.headers['content-type']])) }).on('error', no))
const loads = [], first = 14000 + ((process.pid >> 2) % 60) * 200, apps = new Apps({ first, changed: (a) => loads.push(a.name) }) // Other checks run beside this one.
async function main() {
  put('site/index.html', '<h1>One</h1>'); put('site/a b.css', 'x{}'); put('site/.env', 'secret'); put('outside.txt', 'no')
  const s = await apps.start({ folder: at('site') })
  assert.deepEqual((await get(s.url)).slice(0, 2), [200, '<h1>One</h1>']); assert.match((await get(s.url + 'a%20b.css'))[2], /text\/css/)
  for (const bad of ['.env', '%2e%2e/outside.txt', '..%5coutside.txt', 'none.js']) assert.equal((await get(s.url + bad))[0], 404, bad)
  assert.equal((await get(s.url, { host: 'evil.example' }))[0], 403)
  // Windows opens a file under two more names: a short one of six letters, and a hidden second part that says where
  // a download came from. A page gets a file by its real name only.
  put('site/passwords and logins.txt', 'x'); put('site/really~1.txt', 'own name')
  try { fs.writeFileSync(at('site/index.html') + ':Zone.Identifier', 'ReferrerUrl=https://mail.example/inbox') } catch {}
  for (const bad of ['PASSWO~1.TXT', 'passwo~1.txt', 'index.html:Zone.Identifier', 'index.html::$DATA']) assert.equal((await get(s.url + bad))[0], 404, bad)
  assert.deepEqual((await get(s.url + 'really~1.txt')).slice(0, 2), [200, 'own name']); assert.equal((await get(s.url + 'Passwords%20and%20LOGINS.txt'))[0], 200)
  // A player asks for parts of a file. A part that is not there, and an address that cannot be read, get a plain answer.
  put('site/ten.txt', '0123456789')
  for (const [part, gives] of [['bytes=2-5', '2345'], ['bytes=-3', '789'], ['bytes=7-', '789'], ['bytes=7-99', '789'], ['bytes=-99', '0123456789']]) assert.deepEqual((await get(s.url + 'ten.txt', { range: part })).slice(0, 2), [206, gives], part)
  for (const beyond of ['bytes=10-', 'bytes=100-200', 'bytes=5-2', 'bytes=-0', 'bytes=99999999999999999999-']) assert.equal((await get(s.url + 'ten.txt', { range: beyond }))[0], 416, beyond)
  assert.deepEqual((await get(s.url + 'none.js?x=%E0%A4%A')).slice(0, 2), [404, 'Not found: /none.js'])
  put('site/index.html', '<h1>Two</h1>'); await new Promise((r) => setTimeout(r, 200)); await apps.settled(s.url); assert.match((await get(s.url))[1], /Two/); assert.ok(loads.includes('site'))
  pass('a folder with a page is served to this PC only, and a change is loaded again')

  put('node/server.js', "const http=require('http');http.createServer((q,r)=>r.end('v1 '+(process.env.FINALCOMMAND_KEY||'none'))).listen(process.env.PORT||3000,()=>console.log('up'))")
  process.env.FINALCOMMAND_KEY = 'private'
  const [n, p] = await Promise.all([apps.start({ folder: at('node') }), (put('py/app.py', "import os\nfrom http.server import *\nclass H(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200);self.end_headers();self.wfile.write(b'python')\nHTTPServer(('127.0.0.1',int(os.environ['PORT'])),H).serve_forever()"), apps.start({ folder: at('py'), port: first + 60 }))])
  assert.equal((await get(n.url))[1], 'v1 none'); assert.equal((await get(p.url))[1], 'python'); assert.equal(apps.at(n.url + 'x?y=1'), n)
  const port = n.port; put('node/data.json', '{}'); put('node/server.js', fs.readFileSync(at('node/server.js'), 'utf8').replace('v1', 'v2'))
  await new Promise((r) => setTimeout(r, 200)); await apps.settled(n.url); assert.equal((await get(n.url))[1], 'v2 none'); assert.equal(n.port, port)
  put('node/server.js', 'const x = ;'); await new Promise((r) => setTimeout(r, 200)); await apps.settled(n.url); assert.match(n.problem, /ended at once[^]*SyntaxError/)
  pass('Node and Python programs start by themselves, new code runs on the same port, and a broken change is reported')

  put('fixed/server.js', `require('http').createServer((q,r)=>r.end('mine')).listen(${port + 30},()=>console.log('Listening on port ${port + 30}'))`)
  assert.equal((await get((await apps.start({ folder: at('fixed') })).url))[1], 'mine')
  const other = http.createServer((q, r) => r.end('foreign')).listen(port + 31, '127.0.0.1'); await new Promise((r) => other.once('listening', r))
  put('clash/server.js', `const port = ${port + 31}; require('http').createServer((q,r)=>r.end('mine')).listen(port,'127.0.0.1')`)
  await assert.rejects(apps.start({ folder: at('clash') }), /used by another program[^]*EADDRINUSE/); other.close()
  put('done/app.js', "console.log('hello'); if (0) x.listen(1)"); await assert.rejects(apps.start({ folder: at('done') }), /has to keep running/)
  put('needs/package.json', '{"scripts":{"dev":"vite"},"dependencies":{"vite":"1"}}'); assert.throws(() => detect(at('needs')), /not installed: vite/)
  put('empty/x.txt', ''); assert.throws(() => detect(at('empty')), /nothing to start/); put('many/shop/index.html', ''); put('many/api/server.js', ''); assert.throws(() => detect(at('many')), /Give folder as one of: api, shop/)
  pass('a fixed port is found, a busy one, an early end and missing packages are explained')

  // That program listens on every address of this PC, so 127.0.0.1 alone still looks free.
  const side = new Apps({ first: port + 30 }), beside = await side.page(put('beside/a.html', 'page'), at('beside')); assert.notEqual(new URL(beside).port, String(port + 30)); side.close()
  // An address that a program only mentions is not its own.
  const helper = http.createServer((q, r) => r.end('helper')).listen(port + 32, '127.0.0.1'); await new Promise((r) => helper.once('listening', r))
  put('uses/server.js', `console.log('Using the model at http://localhost:${port + 32}'); setTimeout(() => require('http').createServer((q,r)=>r.end('mine')).listen(process.env.PORT), 1200)`)
  assert.equal((await get((await apps.start({ folder: at('uses') })).url))[1], 'mine'); await apps.stop(at('uses'))
  const t0 = Date.now(); put('plain/a.txt', ''); await assert.rejects(apps.start({ folder: at('plain'), command: `python -m http.server ${port + 32}` }), new RegExp(`Port ${port + 32} is used by another program`)); assert.ok(Date.now() - t0 < 10000); helper.close()
  pass('another program is never taken for the own one')

  // The cause of a crash stands in the last line, whatever the length of the path.
  const deep0 = 'a folder with a long name/and another one below it/and one more of these folders/to make the path long'
  put(deep0 + '/app.py', 'def start(settings):\n    return settings["name_of_the_shop"]  # serve(\n\nstart({})\n')
  const { Bridge } = require('../app/provider.cjs'), turn = { integrationIntent: { text: '' } }, req = Object.assign([Buffer.from(JSON.stringify({ name: 'run_app', args: {} }))], { headers: { authorization: 'Bearer t', 'x-fc-session': 's' }, url: '/work-tool', method: 'POST' })
  let said = ''; const res = { destroyed: false, headersSent: false, writeHead() {}, setHeader() {}, write() {}, end: (x) => (said += x || '') }
  await Bridge.prototype.request.call({ token: 't', turns: new Map([['s', turn]]), opts: () => ({ mode: 'work' }), onWorkTool: () => apps.start({ folder: at(deep0) }) }, req, res)
  assert.match(said, /ended at once[^]*KeyError: 'name_of_the_shop'/); assert.ok(said.length < 2200)
  pass('the reason of a crash reaches the model')

  put('blog/index.html', '<a href="about">'); put('blog/about/index.html', 'About'); const blog = await apps.start({ folder: at('blog') }), moved = (p) => fetch(blog.url + p, { redirect: 'manual' }).then((r) => [r.status, r.headers.get('location')])
  assert.deepEqual(await moved('about?x=1'), [301, '/about/?x=1']); assert.equal((await get(blog.url + 'about/'))[1], 'About')
  put('init/index.html', ''); put('init/package.json', '{"main":"index.js","scripts":{"test":"x"},"devDependencies":{"prettier":"3"}}'); assert.equal(detect(at('init')).site, at('init'))
  // npm init also writes down a script of the page as "main". A server is told by what it does, also when its name has no ending.
  put('init/index.js', "document.title = 'Hi'"); assert.equal(detect(at('init')).site, at('init'))
  put('init/index.js', "require('./lib/server')"); put('init/node_modules/prettier/x', ''); assert.equal(detect(at('init')).command, 'node "index.js"')
  put('short/start.js', 'x'); put('short/package.json', '{"main":"start"}'); assert.equal(detect(at('short')).command, 'node "start"')
  pass('a folder address keeps its design, and a plain page with a package.json starts')
  // Pages change by what the program sends, also when it reads them only once.
  put('views/server.js', "const t=require('fs').readFileSync('templates/a.html','utf8');require('http').createServer((q,r)=>r.end(t)).listen(process.env.PORT)"); put('views/templates/a.html', 'old')
  const v = await apps.start({ folder: at('views') }); assert.equal((await get(v.url))[1], 'old'); put('views/templates/a.html', 'new'); await new Promise((r) => setTimeout(r, 250)); await apps.settled(v.url); assert.equal((await get(v.url))[1], 'new'); await apps.stop(at('views'))
  // Files that are only looked at never push out a program that runs.
  put('stay/server.js', "require('http').createServer((q,r)=>r.end('up')).listen(process.env.PORT)")
  const few = new Apps({ first: first + 130 }), runs = await few.start({ folder: at('stay') })
  for (let i = 0; i < 7; i++) await few.page(put('look' + i + '/a.html', 'a'), at('look' + i))
  assert.equal((await get(runs.url))[1], 'up'); assert.ok(few.all.size <= 7); few.close()
  pass('looking at files stops no program')

  // A page that came from the internet cannot read the files beside it. A page of the project can.
  const letter = put('down/bill.html', 'x'), store = new Apps({ first: first + 160 }), rule = async (file, folder) => (await fetch(await store.page(file, folder))).headers.get('content-security-policy')
  assert.equal(await rule(letter, ''), null); fs.writeFileSync(letter + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n')
  assert.match(await rule(letter, ''), /^sandbox (?!.*same-origin)/); assert.equal(await rule(letter, at('down')), null); store.close()
  pass('a page from the internet is kept apart from the files beside it')

  // The person's own files open like a page of the web, whatever way the path is written.
  const own = require('../app/own-file.cjs'), desk = at('desk')
  put('desk/todo.html', '<h1>List</h1>'); put('desk/my page.html', '<h1>Space</h1>'); put('desk/sub/deep.html', '<link href="../look.css">'); put('desk/look.css', 'x{}'); put('desk/server.js', "require('http').createServer(()=>{}).listen(process.env.PORT)"); put('desk/book.psd', ''); put('desk/book.docx', 'x')
  const todo = path.join(desk, 'todo.html'), way = (s) => own.open(s, desk)?.file
  for (const s of ['todo.html', './todo.html', 'desk/../todo.html', todo, todo.replaceAll('\\', '/'), 'file:///' + todo.replaceAll('\\', '/'), 'file://' + todo.replaceAll('\\', '/'), 'file:///todo.html', '"' + todo + '"']) assert.equal(way(s), todo, s)
  assert.equal(way('file:///' + desk.replaceAll('\\', '/') + '/my%20page.html'), path.join(desk, 'my page.html')); assert.equal(own.open('todo.html?x=1#a', desk).rest, '?x=1#a')
  for (const s of ['https://example.com/todo.html', 'example.com/todo.html', 'example.com', 'localhost:3000/todo.html', '127.0.0.1:80/a.html', 'best pizza dough', 'about:blank']) assert.equal(own.open(s, desk), null, s)
  assert.throws(() => own.open('none.html', desk), /does not exist, so nothing was opened. Pages in that folder: my page.html, todo.html/); assert.throws(() => own.open('book.psd', desk), /cannot show|not something the browser can show, so nothing was opened/)
  for (const s of ['\\\\server\\share\\a.html', 'file:////server/share/a.html', 'file:///%5C%5Cserver/share/a.html']) assert.throws(() => own.open(s, desk), Error, s)
  assert.equal(own.open(at('outside.txt'), desk).own, false); assert.equal(own.open('todo.html', desk).own, true)
  const one = await apps.page(todo, desk), two = await apps.page(path.join(desk, 'my page.html'), desk), deep = await apps.page(path.join(desk, 'sub', 'deep.html'), desk)
  assert.equal((await get(one))[1], '<h1>List</h1>'); assert.equal((await get(two))[1], '<h1>Space</h1>'); assert.equal(new URL(one).port, new URL(two).port); assert.equal((await get(new URL('../look.css', deep).href))[1], 'x{}')
  assert.equal([...apps.all.values()].some((a) => a.child && a.folder === desk), false)
  // Excel, Word and CSV files open as well. What stands in them never becomes a part of the page that runs.
  require('node:child_process').execFileSync(path.join(__dirname, '..', 'runtime', 'python', 'python.exe'), ['-c', "import openpyxl,docx,datetime,sys\nw=openpyxl.Workbook();s=w.active;s.append(['Date','Sum']);s.append([datetime.date(2026,1,2),1234.5]);s['B2'].number_format='$#,##0.00';s.append(['<script>x()</script>','=B2*2']);t=w.create_sheet('Second');t['A1']='Hidden first';w.save('book.xlsx')\nd=docx.Document();d.add_heading('Letter',1);d.add_paragraph('Dear Bo');d.save('letter.docx');[d.add_paragraph('And one more thing. '*50) for _ in range(300)];d.save('long.docx')"], { cwd: desk })
  put('desk/list.csv', 'Name;Sum\nBo;12,5\n')
  const shownAs = async (f) => (await get(await apps.page(own.open(f, desk).file, desk)))[1]
  const book = await shownAs('book.xlsx'); assert.match(book, />2026-01-02<[^]*>\$1,234\.50<[^]*&lt;script&gt;[^]*=B2\*2[^]*Hidden first/); assert.match(book, /<nav><button[^>]*>Sheet<[^]*>Second</); assert.doesNotMatch(book, /<script>x/)
  assert.match(await shownAs('letter.docx'), /<h1>Letter<\/h1><p>Dear Bo<\/p>[^]*<img src='data:image\//); assert.match(await shownAs('long.docx'), /<h1[^>]*>Letter<\/h1>[^]*Dear Bo/); assert.match(await shownAs('list.csv'), />Bo<[^]*>12,5</)
  // An e-book can name pictures on the web. Nothing of a document is fetched there, and only the button for the next sheet runs.
  const policy = (await fetch(await apps.page(own.open('book.xlsx', desk).file, desk))).headers.get('content-security-policy'); assert.match(policy, /default-src 'none'/); assert.doesNotMatch(policy, /https?:|\*/); assert.equal((await fetch(one)).headers.get('content-security-policy'), null)
  assert.match((await fetch(new URL('book.xlsx', one))).headers.get('content-type'), /octet-stream/)
  put('desk/broken.xlsx', 'nothing'); await assert.rejects(shownAs('broken.xlsx'), /broken\.xlsx could not be shown/)
  pass('Excel, Word and CSV files open as a page, and a damaged one is said')
  // Many started in one moment all get an address of their own, and one that is taken on the other side of "localhost" is left alone.
  const six = http.createServer((q, r) => r.end('foreign')), taken = await new Promise((r) => six.once('error', () => r(0)).listen(4310, '::1', () => r(4310)))
  // Programs that start in the same moment never share one, also when the one that comes too late takes its time to say so.
  put('twin/server.js', "require('http').createServer((q,r)=>r.end('v1')).listen(process.env.PORT).on('error',(e)=>{console.log(e.message);setTimeout(()=>process.exit(1),1500)})")
  const twins = Array.from({ length: 4 }, () => new Apps({ first: first + 100 })), both = await Promise.all(twins.map((x) => x.start({ folder: at('twin') })))
  assert.equal(new Set(both.map((a) => a.port)).size, 4); for (const a of both) assert.match((await get(a.url))[1], /^v\d/); twins.forEach((x) => x.close())
  pass('programs that start at the same moment each get a port of their own')
  const crowd = Array.from({ length: 12 }, () => new Apps()), urls = await Promise.all(crowd.map((x) => x.page(todo, desk)))
  assert.equal(new Set(urls).size, 12); assert.ok(!taken || !urls.some((u) => new URL(u).port === '4310')); crowd.forEach((x) => x.close()); six.close()
  pass('a file of this PC opens in the browser, a missing one is named, and no program of its folder is started')

  // What a page keeps in the browser belongs to its address. So each folder keeps the address it had, also after a restart
  // and in another order, and no other folder is given it.
  const list = at('ports.json'), gone = [], again = () => new Apps({ first: first + 150, kept: () => list, handed: async (port) => { gone.push(port) } })
  put('keep/a/index.html', 'a'); put('keep/b/index.html', 'b')
  let k = again(); const a1 = await k.start({ folder: at('keep/a') }); await k.stop(a1); const b1 = await k.start({ folder: at('keep/b') }); k.close()
  assert.notEqual(b1.port, a1.port); assert.deepEqual(gone, [a1.port, b1.port])
  k = again(); gone.length = 0; const b2 = await k.start({ folder: at('keep/b') }), a2 = await k.start({ folder: at('keep/a') }); k.close()
  assert.deepEqual([a2.port, b2.port, gone], [a1.port, b1.port, []])
  // A port that does go to another folder is told first: here the person asks for it by number.
  k = again(); const b3 = await k.start({ folder: at('keep/b'), port: a1.port }); k.close(); assert.deepEqual([b3.port, gone], [a1.port, [a1.port]])
  // Without a file the list still holds while the app runs, so that a start after a change clears nothing.
  gone.length = 0; k = new Apps({ first: first + 170, handed: async (port) => { gone.push(port) } }); const m1 = await k.start({ folder: at('keep/a') }); await k.stop(m1)
  assert.deepEqual([(await k.start({ folder: at('keep/a') })).port, gone], [m1.port, [m1.port]]); k.close()
  assert.equal((await get(s.url + 'a%20b.css', { 'service-worker': 'script' }))[0], 403)
  pass('each folder keeps its own address, a port that changes hands is cleared first, and a plain site gets no service worker')

  // FinalCommand itself can crash or be ended in the Task Manager. What it started for the person does not stay behind then.
  put('gone/server.js', "require('http').createServer((q,r)=>{r.end('still here');if(q.url==='/quit')process.exit()}).listen(process.env.PORT)")
  const owner = require('node:child_process').spawn(process.execPath, ['-e', `new (require(${JSON.stringify(require.resolve('../app/live-app.cjs'))}).Apps)({ first: ${first + 180} }).start({ folder: ${JSON.stringify(at('gone'))} }).then((a) => console.log(a.url))`], { stdio: ['ignore', 'pipe', 'inherit'] })
  const orphan = (await new Promise((r) => owner.stdout.once('data', (d) => r(String(d))))).trim()
  try {
    assert.equal((await get(orphan))[1], 'still here'); owner.kill()
    let up = true; for (let i = 0; up && i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); up = await get(orphan).then(() => true, () => false) }
    assert.ok(!up, 'the program outlived the app that started it')
  } finally { owner.kill(); await get(orphan + 'quit').catch(() => {}) }
  pass('a program does not outlive the app that started it')

  await apps.stop(at('py')); await assert.rejects(get(p.url)); const left = [...apps.all.values()].filter((a) => a.port).map((a) => a.url); apps.close()
  for (const u of left) await assert.rejects(get(u)); assert.equal(apps.all.size, 0)
  pass('everything is stopped again')
}
main().then(() => console.log('LiveAppChecks passed'), (e) => { console.error(e); process.exitCode = 1 }).finally(() => { apps.close(); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} })
