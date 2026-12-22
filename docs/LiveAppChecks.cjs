'use strict'
// Starting what was built: found by itself, up until it is stopped, new code runs without being asked, nothing leaves this PC.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http')
const { Apps, detect } = require('../app/live-app.cjs')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-live-')))
const put = (f, s) => { const p = path.join(home, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p }
const at = (f) => path.join(home, f), pass = (n) => console.log('PASS ' + n)
const get = (url, headers = {}) => new Promise((ok, no) => http.get(url, { headers }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => ok([r.statusCode, s, r.headers['content-type']])) }).on('error', no))
const loads = [], apps = new Apps({ changed: (a) => loads.push(a.name) })
async function main() {
  put('site/index.html', '<h1>One</h1>'); put('site/a b.css', 'x{}'); put('site/.env', 'secret'); put('outside.txt', 'no')
  const s = await apps.start({ folder: at('site') })
  assert.deepEqual((await get(s.url)).slice(0, 2), [200, '<h1>One</h1>']); assert.match((await get(s.url + 'a%20b.css'))[2], /text\/css/)
  for (const bad of ['.env', '%2e%2e/outside.txt', '..%5coutside.txt', 'none.js']) assert.equal((await get(s.url + bad))[0], 404, bad)
  assert.equal((await get(s.url, { host: 'evil.example' }))[0], 403)
  put('site/index.html', '<h1>Two</h1>'); await new Promise((r) => setTimeout(r, 200)); await apps.settled(s.url); assert.match((await get(s.url))[1], /Two/); assert.ok(loads.includes('site'))
  pass('a folder with a page is served to this PC only, and a change is loaded again')

  put('node/server.js', "const http=require('http');http.createServer((q,r)=>r.end('v1 '+(process.env.FINALCOMMAND_KEY||'none'))).listen(process.env.PORT||3000,()=>console.log('up'))")
  process.env.FINALCOMMAND_KEY = 'private'
  const [n, p] = await Promise.all([apps.start({ folder: at('node') }), (put('py/app.py', "import os\nfrom http.server import *\nclass H(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200);self.end_headers();self.wfile.write(b'python')\nHTTPServer(('127.0.0.1',int(os.environ['PORT'])),H).serve_forever()"), apps.start({ folder: at('py'), port: 4555 }))])
  assert.equal((await get(n.url))[1], 'v1 none'); assert.equal((await get(p.url))[1], 'python'); assert.equal(apps.at(n.url + 'x?y=1'), n)
  const port = n.port; put('node/data.json', '{}'); put('node/server.js', fs.readFileSync(at('node/server.js'), 'utf8').replace('v1', 'v2'))
  await new Promise((r) => setTimeout(r, 200)); await apps.settled(n.url); assert.equal((await get(n.url))[1], 'v2 none'); assert.equal(n.port, port)
  put('node/server.js', 'const x = ;'); await new Promise((r) => setTimeout(r, 200)); await apps.settled(n.url); assert.match(n.problem, /ended at once[^]*SyntaxError/)
  pass('Node and Python programs start by themselves, new code runs on the same port, and a broken change is reported')

  put('fixed/server.js', `require('http').createServer((q,r)=>r.end('mine')).listen(${port + 700},()=>console.log('Listening on port ${port + 700}'))`)
  assert.equal((await get((await apps.start({ folder: at('fixed') })).url))[1], 'mine')
  const other = http.createServer((q, r) => r.end('foreign')).listen(port + 701, '127.0.0.1'); await new Promise((r) => other.once('listening', r))
  put('clash/server.js', `const port = ${port + 701}; require('http').createServer((q,r)=>r.end('mine')).listen(port,'127.0.0.1')`)
  await assert.rejects(apps.start({ folder: at('clash') }), /used by another program[^]*EADDRINUSE/); other.close()
  put('done/app.js', "console.log('hello'); if (0) x.listen(1)"); await assert.rejects(apps.start({ folder: at('done') }), /has to keep running/)
  put('needs/package.json', '{"scripts":{"dev":"vite"},"dependencies":{"vite":"1"}}'); assert.throws(() => detect(at('needs')), /not installed: vite/)
  put('empty/x.txt', ''); assert.throws(() => detect(at('empty')), /nothing to start/); put('many/shop/index.html', ''); put('many/api/server.js', ''); assert.throws(() => detect(at('many')), /Give folder as one of: api, shop/)
  pass('a fixed port is found, a busy one, an early end and missing packages are explained')

  await apps.stop(at('py')); await assert.rejects(get(p.url)); const left = [...apps.all.values()].filter((a) => a.port).map((a) => a.url); apps.close()
  for (const u of left) await assert.rejects(get(u)); assert.equal(apps.all.size, 0)
  pass('everything is stopped again')
}
main().then(() => console.log('LiveAppChecks passed'), (e) => { console.error(e); process.exitCode = 1 }).finally(() => { apps.close(); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} })
