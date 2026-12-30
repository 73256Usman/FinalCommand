'use strict'
// The setup against a small server that behaves like the real internet: cut lines, silence, damaged files.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), zlib = require('node:zlib'), http = require('node:http'), crypto = require('node:crypto')
const { Setup, plain, OWN_FILES } = require('../setup/install.cjs'), { unzip, untar, clean } = require('../setup/unpack.cjs')
let done = 0
const pass = () => done++, sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-setup-'))
process.on('exit', () => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
function zip(files) {
  const rows = [], list = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), body = data.length > 20 ? zlib.deflateRawSync(data) : data, n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(body === data ? 0 : 8, 8); h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50, 0); h.copy(c, 10, 8, 28); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    rows.push(h, n, body); list.push(c, n); at += 30 + n.length + body.length
  }
  const dir = Buffer.concat(list), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16)
  return Buffer.concat([...rows, dir, e])
}
function tgz(files) {
  const out = []
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), h = Buffer.alloc(512), long = name.length > 99
    if (long) { const row = ` path=${name}\n`, n = String(row.length + 3), x = Buffer.from((n.length === 3 ? n : String(row.length + 2)) + row), k = Buffer.alloc(512); k.write('pax'); k.write(x.length.toString(8).padStart(11, '0'), 124); k.write('x', 156); out.push(k, x, Buffer.alloc((512 - (x.length % 512)) % 512)) }
    h.write(long ? 'short' : name); h.write(data.length.toString(8).padStart(11, '0'), 124); h.write('0', 156); h.write('ustar', 257)
    out.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return zlib.gzipSync(Buffer.concat([...out, Buffer.alloc(1024)]))
}
const blobs = new Map(), asked = []
let trouble = []
const server = http.createServer((q, r) => {
  const url = decodeURIComponent(q.url.slice(1)), b = blobs.get(url), from = Number(/bytes=(\d+)/.exec(q.headers.range || '')?.[1] || 0)
  asked.push([url, from])
  const plan = trouble.shift()
  if (!b || typeof plan === 'number') return r.writeHead(plan || 404).end()
  const part = plan === 'fresh' ? b : b.subarray(from)
  if (plan === 'silent') return void r.writeHead(200).write(b.subarray(0, 10))
  r.writeHead(from && plan !== 'fresh' ? 206 : 200)
  if (plan === 'cut') return r.write(part.subarray(0, Math.ceil(part.length / 2)), () => setTimeout(() => r.destroy(), 20))
  if (plan === 'damaged') return r.end(Buffer.concat([part.subarray(0, part.length - 3), Buffer.from('xyz')]))
  if (plan === 'more') return r.end(Buffer.concat([part, part]))
  r.end(part)
})
const file = (url, b, more = {}) => { blobs.set(url, b); return { url, size: b.length, sha256: sha(b), ...more } }
const npm = (url, b, more) => { const f = file(url, b, { unpack: 'tgz', ...more }); delete f.sha256; return { ...f, sri: 'sha512-' + crypto.createHash('sha512').update(b).digest('base64') } }
const big = crypto.randomBytes(400000).toString('hex')
const long = 'package/' + 'deep/'.repeat(24) + 'end.js'
const list = () => ({ parts: [
  { id: 'python', name: 'Python', to: 'runtime/python', check: 'python.exe', room: 1e6, write: { 'python._pth': 'import site\n' }, files: [
    file('https://a.example/python.zip', zip({ 'python.exe': 'exe', 'sub/x.txt': big }), { unpack: 'zip' }),
    file('https://a.example/one-1.whl', zip({ 'one/__init__.py': 'one = 1', 'one-1.data/platlib/two.pyd': 'two', 'one-1.data/data/share/man.1': 'man', 'one-1.data/scripts/run.exe': 'no' }), { unpack: 'wheel', to: 'Lib/site-packages', base: '.' }),
    file('https://a.example/ruff-1.whl', zip({ 'ruff-1.data/scripts/ruff.exe': 'ruff', 'ruff-1.data/scripts/ruff.sh': 'no' }), { unpack: 'wheel', to: 'Lib/site-packages', base: '.', exe: true })] },
  { id: 'web', name: 'Workspace', to: 'runtime/harness', check: 'node_modules/a/index.js', room: 1e6, files: [
    npm('https://b.example/a.tgz', tgz({ 'package/index.js': 'maker', 'package/lib/b.js': 'maker b' }), { to: 'node_modules/a' }),
    npm('https://b.example/long.tgz', tgz({ [long]: 'far away' }), { to: 'node_modules/@s/long' })] },
  { id: 'cuda', name: 'NVIDIA', only: 'nvidia', to: 'runtime/cuda', check: 'e.exe', room: 1e6, files: [file('https://a.example/cuda.zip', zip({ 'e.exe': 'cuda' }), { unpack: 'zip' })] },
  { id: 'tools', name: 'Tools', to: 'runtime/tools', check: 'pandoc.exe', beside: true, room: 1e6, files: [
    file('https://a.example/pandoc.zip', zip({ 'pandoc-3/pandoc.exe': 'pandoc', 'pandoc-3/manual.html': 'no' }), { unpack: 'pick', pick: ['pandoc.exe'] }),
    file('https://a.example/plain.bin', Buffer.from('plain'), { as: 'data/plain.bin' })] },
  { id: 'security', name: 'Security tools', need: false, to: 'runtime/sec', check: 'hog.exe', room: 1e6, files: [
    file('https://a.example/hog.tar.gz', tgz({ 'hog.exe': 'hog', 'LICENSE': 'no' }), { unpack: 'pick', pick: ['hog.exe'] }),
    file('https://a.example/deep.zip', zip({ 'deep_1/bin/deep.exe': 'deep', 'deep_1/note.md': 'no' }), { unpack: 'pick', pick: ['deep.exe'] })] },
  { id: 'film', name: 'Browser', to: 'runtime/b/one', check: 'c.exe', done: 'READY', room: 1e6, files: [{ ...file('https://a.example/film.zip', zip({ 'c.exe': 'film' }), { unpack: 'zip', inside: { 'c.exe': sha('film') } }), sha256: undefined }] },
] })
let nr = 0
function place() {
  const at = path.join(base, 'pc ü ' + ++nr), root = path.join(at, 'My App'), source = path.join(at, 'source')
  const put = (n, t, dir = source) => { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), t) }
  put('app/host.cjs', 'v1'); put('app/old.cjs', 'old'); put('docs/a.txt', 'a'); put('runtime/harness/node_modules/a/lib/b.js', 'ours'); put('runtime/python/fc.py', 'ours')
  fs.mkdirSync(root, { recursive: true })
  return { root, source, put, mine: (n, t) => put(n, t, root), text: (n) => fs.readFileSync(path.join(root, n), 'utf8'), has: (n) => fs.existsSync(path.join(root, n)) }
}
function setup(p, more = {}) {
  const said = [], s = new Setup({ root: p.root, source: p.source, node: process.execPath, list: list(), cards: 'none', pause: 2, silence: 250, tests: [], mirror: 'http://127.0.0.1:' + server.address().port, say: (x) => said.push(x), ...more })
  s.program = s.allowed = async () => {}
  return Object.assign(s, { said })
}
async function fails(s) { try { await s.run() } catch (e) { return plain(e).join(' ') } throw Error('It should have failed.') }

;(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  // A fresh PC.
  let p = place(), s = setup(p)
  p.mine('workspace/letter.txt', 'mine'); p.mine('models/m.gguf', 'model')
  await s.run()
  assert.equal(p.text('runtime/python/python.exe'), 'exe'); assert.equal(p.text('runtime/python/sub/x.txt'), big); pass()
  assert.equal(p.text('runtime/python/Lib/site-packages/one/__init__.py'), 'one = 1'); assert.equal(p.text('runtime/python/Lib/site-packages/two.pyd'), 'two'); assert.equal(p.text('runtime/python/share/man.1'), 'man'); assert.ok(!p.has('runtime/python/Lib/site-packages/one-1.data')); pass()
  assert.equal(p.text('runtime/python/python._pth'), 'import site\n'); assert.equal(p.text('runtime/python/fc.py'), 'ours'); pass()
  assert.equal(p.text('runtime/harness/node_modules/a/index.js'), 'maker'); assert.equal(p.text('runtime/harness/node_modules/a/lib/b.js'), 'ours'); pass()
  assert.equal(p.text('runtime/harness/node_modules/@s/long/' + long.slice(8)), 'far away'); pass()
  assert.equal(p.text('runtime/python/ruff.exe'), 'ruff'); assert.ok(!p.has('runtime/python/ruff.sh') && !p.has('runtime/python/run.exe')); pass()
  assert.deepEqual(fs.readdirSync(path.join(p.root, 'runtime/sec')).sort(), ['deep.exe', 'hog.exe']); assert.equal(p.text('runtime/sec/hog.exe'), 'hog'); assert.deepEqual(s.said.at(-1).missed, []); pass()
  assert.equal(p.text('runtime/tools/pandoc.exe'), 'pandoc'); assert.ok(!p.has('runtime/tools/manual.html')); assert.equal(p.text('runtime/tools/data/plain.bin'), 'plain'); pass()
  assert.ok(p.has('runtime/b/one/READY') && !p.has('runtime/cuda')); assert.equal(fs.statSync(path.join(p.root, 'runtime/harness/node.exe')).size, fs.statSync(process.execPath).size); pass()
  assert.equal(p.text('workspace/letter.txt'), 'mine'); assert.equal(p.text('models/m.gguf'), 'model'); pass()
  assert.deepEqual(fs.readdirSync(path.join(p.root, '.setup')), []); pass()
  const last = s.said.filter((x) => x.e === 'tick').pop(), plan = s.said.find((x) => x.e === 'plan')
  assert.equal(last.share, 1); assert.equal(last.got, plan.total); assert.ok(Object.values(last.parts).every((x) => x[0] === 'done' && x[1] === 1)); pass()
  assert.ok(s.said.filter((x) => x.e === 'tick').every((x, i, a) => !i || x.share >= a[i - 1].share), 'The bar never runs backwards'); pass()
  assert.equal(s.said.filter((x) => x.e === 'file' && x.note === 'checked').length, 10); assert.equal(s.said.pop().e, 'done'); pass()
  assert.ok(s.said.some((x) => /^(?:Downloading FinalCommand|Setting it up)$/.test(x.text))); pass()
  // The same line again changes nothing and downloads nothing.
  asked.length = 0; p.mine('runtime/tools/own.exe', 'my tool')
  s = setup(p); await s.run(); assert.equal(asked.length, 0); assert.equal(s.said.pop().fresh, 0); pass()
  // An antivirus program took one file, another one was cut short: only those parts come again.
  fs.rmSync(path.join(p.root, 'runtime/python/two.pyd'), { force: true }); fs.rmSync(path.join(p.root, 'runtime/python/Lib/site-packages/two.pyd')); p.mine('runtime/tools/pandoc.exe', 'pan')
  s = setup(p); await s.run(); assert.deepEqual([...new Set(asked.map((x) => x[0].split('/').pop()))].sort(), ['one-1.whl', 'pandoc.zip', 'plain.bin', 'python.zip', 'ruff-1.whl']); pass()
  assert.equal(p.text('runtime/tools/pandoc.exe'), 'pandoc'); assert.equal(p.text('runtime/tools/own.exe'), 'my tool'); assert.equal(p.text('runtime/python/Lib/site-packages/two.pyd'), 'two'); pass()
  // A bad drive spoiled the content and kept the length. Whoever repairs by hand gets the file again. An update does not read everything.
  { const spoil = (n) => p.mine(n, '\0'.repeat(fs.statSync(path.join(p.root, n)).size)), names = () => [...new Set(asked.map((x) => x[0].split('/').pop()))].sort()
    spoil('runtime/tools/pandoc.exe'); spoil('runtime/tools/data/plain.bin'); spoil('runtime/harness/node_modules/a/index.js')
    asked.length = 0; s = setup(p, { update: true }); await s.run(); assert.equal(asked.length, 0); pass()
    s = setup(p); await s.run(); assert.deepEqual(names(), ['a.tgz', 'long.tgz', 'pandoc.zip', 'plain.bin']); assert.equal(p.text('runtime/tools/pandoc.exe'), 'pandoc'); assert.equal(p.text('runtime/tools/data/plain.bin'), 'plain'); assert.equal(p.text('runtime/harness/node_modules/a/index.js'), 'maker'); pass()
    asked.length = 0; s = setup(p); await s.run(); assert.equal(asked.length, 0, 'every kind of file has the right sum: ' + names()); pass()
    // Notes of an older version hold only the length, and that still counts as whole.
    const note = path.join(p.root, 'setup/installed.json'), old = JSON.parse(fs.readFileSync(note, 'utf8')); for (const x of Object.values(old.parts)) for (const n in x.files) x.files[n] = [].concat(x.files[n])[0]
    fs.writeFileSync(note, JSON.stringify(old)); s = setup(p); await s.run(); assert.equal(asked.length, 0); pass() }
  // Two packages of a part bring the same file: what lies there in the end counts.
  { const q = place(), l = { parts: [{ id: 'two', name: 'Two', to: 'runtime/two', check: 'x.txt', room: 1e6, files: [1, 2, 3].map((n) => file(`https://a.example/two-${n}.zip`, zip({ 'x.txt': 'text ' + n, ['big' + n]: big.slice(n * 1000) }), { unpack: 'zip' })) }] }
    await setup(q, { list: l }).run(); asked.length = 0; await setup(q, { list: l }).run(); assert.equal(asked.length, 0); pass() }
  // An update: new files come, removed ones go, our change inside a part does not make it look broken.
  p.put('app/host.cjs', 'version_two'); fs.rmSync(path.join(p.source, 'app/old.cjs')); p.put('runtime/harness/node_modules/a/lib/b.js', 'ours, but longer now'); p.mine('app/mine.txt', 'my own file')
  asked.length = 0; s = setup(p); await s.run(); assert.equal(asked.length, 0); assert.equal(p.text('app/host.cjs'), 'version_two'); assert.ok(!p.has('app/old.cjs')); assert.equal(p.text('app/mine.txt'), 'my own file'); pass()
  s = setup(p); await s.run(); assert.equal(asked.length, 0); assert.equal(p.text('runtime/harness/node_modules/a/lib/b.js'), 'ours, but longer now'); pass()
  fs.rmSync(path.join(p.source, 'runtime/harness/node_modules/a/lib/b.js')); s = setup(p); await s.run(); assert.equal(p.text('runtime/harness/node_modules/a/lib/b.js'), 'maker b'); pass()
  // An NVIDIA card was added later.
  asked.length = 0; s = setup(p, { cards: 'nvidia' }); await s.run(); assert.deepEqual(asked.map((x) => x[0]), ['https://a.example/cuda.zip']); assert.equal(p.text('runtime/cuda/e.exe'), 'cuda'); pass()

  // Everything that goes wrong on the way.
  for (const [name, plan] of Object.entries({ cut: ['cut', 'cut', 'cut', 'cut'], silent: ['silent', 'silent'], damaged: ['damaged'], more: ['more'], busy: [503, 429, 500], again: ['cut', 'fresh'] })) {
    p = place(); s = setup(p, { wide: 4 }); trouble = [...plan]; await s.run()
    assert.equal(p.text('runtime/python/sub/x.txt'), big, name); assert.equal(s.said.filter((x) => x.e === 'tick').pop().share, 1, name); pass()
  }
  const one = () => ({ parts: list().parts.slice(0, 1) })
  p = place(); s = setup(p, { list: one(), wide: 4 }); trouble = Array(12).fill('damaged'); assert.match(await fails(s), /arrived damaged three times\. .*antivirus/); assert.ok(!p.has('runtime/python')); trouble = []; pass()
  p = place(); s = setup(p, { list: one() }); trouble = Array(20).fill(404); assert.match(await fails(s), /no longer hands out .*Try another network/); trouble = []; pass()
  p = place(); s = setup(p, { list: one(), proxy: true }); trouble = Array(40).fill(407); assert.match(await fails(s), /wants a sign-in/); trouble = []; pass()
  for (const [code, want] of [['CERT_NOT_YET_VALID', /date or time of this PC/], ['SELF_SIGNED_CERT_IN_CHAIN', /being changed on the way.*antivirus/]]) {
    const real = globalThis.fetch
    globalThis.fetch = async () => { throw Object.assign(TypeError('fetch failed'), { cause: { code } }) }
    p = place(); s = setup(p, { list: one() }); const said = await fails(s); globalThis.fetch = real; assert.match(said, want); pass()
  }
  // The line stays away: it says so while it waits, keeps what it has, and goes on there.
  p = place(); s = setup(p, { list: one(), tries: 3 }); trouble = ['cut', 'cut', 'cut', ...Array(12).fill(503)]
  assert.match(await fails(s), /(?:does not answer|no internet connection).*are kept\. Try again/); assert.ok(s.said.some((x) => x.offline)); trouble = []; pass()
  asked.length = 0; s = setup(p, { list: one() }); await s.run(); assert.ok(asked.some((x) => x[1] > 100000), 'It goes on where it stopped'); assert.equal(p.text('runtime/python/sub/x.txt'), big); pass()
  // A network or a protection program refuses the security tools: everything else arrives, and it says so. Later they can still come.
  p = place(); s = setup(p); { const real = globalThis.fetch; globalThis.fetch = (u, o) => (/hog/.test(decodeURIComponent(u)) ? Promise.resolve(new Response('', { status: 403 })) : real(u, o)); await s.run(); globalThis.fetch = real }
  assert.deepEqual(s.said.at(-1).missed, ['Security tools']); assert.ok(!p.has('runtime/sec/deep.exe') && p.has('runtime/b/one/c.exe') && p.has('runtime/tools/pandoc.exe')); assert.equal(s.said.filter((x) => x.e === 'tick').pop().share, 1); assert.ok(s.said.some((x) => /^left out: .*no longer hands out/.test(x.note))); pass()
  asked.length = 0; s = setup(p); await s.run(); assert.equal(p.text('runtime/sec/hog.exe'), 'hog'); assert.deepEqual(s.said.at(-1).missed, []); assert.ok(asked.every((x) => /hog|deep/.test(x[0]))); pass()
  // Four parts with the same package: it comes once and is right in all of them.
  { const f = file('https://a.example/same.zip', zip({ 'x.exe': big }), { unpack: 'zip' }), parts = [1, 2, 3, 4].map((n) => ({ id: 'n' + n, name: 'N' + n, to: 'runtime/n' + n, check: 'x.exe', room: 1e6, files: [{ ...f }] })); p = place(); s = setup(p, { list: { parts } }) }
  asked.length = 0; await s.run(); assert.equal(asked.length, 1); assert.ok([1, 2, 3, 4].every((n) => p.text(`runtime/n${n}/x.exe`) === big)); pass()
  // Too little room, before anything is downloaded.
  p = place(); s = setup(p); s.free = async () => 5e8; asked.length = 0; assert.match(await fails(s), /has 500 MB free, and FinalCommand needs 1\.4 GB\. Please free up about \d+ MB or choose another drive/); assert.equal(asked.length, 0); pass()
  // Other content than expected in a package without a checksum of its own.
  p = place(); { const l = list(); l.parts = l.parts.slice(5); l.parts[0].files[0].inside['c.exe'] = sha('other'); s = setup(p, { list: l }) } assert.match(await fails(s), /not the version that belongs/); assert.ok(!p.has('runtime/b/one')); pass()
  // A package that would write into the person's folders is refused.
  p = place(); p.put('data/x', 'x'); s = setup(p, { list: { parts: [] } }); assert.match(await fails(s), /folders that belong to you/); pass()
  assert.equal(clean('package/./dist/index.js'), 'package/dist/index.js'); assert.equal(clean('./a//b/././c'), 'a/b/c'); pass()
  for (const bad of ['../x', 'a/./../../x', '/x', 'C:/x', 'a/../../x', 'a/b:c', 'a/.. /x']) { assert.throws(() => clean(bad), /unusable name/); pass() }
  fs.writeFileSync(path.join(base, 'bad.zip'), zip({ '../../evil.txt': 'x' })); await assert.rejects(unzip(path.join(base, 'bad.zip'), (n) => path.join(base, 'q', n)), /unusable name/); pass()
  fs.writeFileSync(path.join(base, 'bad.tgz'), tgz({ 'package/../../../evil.txt': 'x' })); await assert.rejects(untar(path.join(base, 'bad.tgz'), (n) => path.join(base, 'q', n)), /unusable name/); pass()
  { const b = zip({ 'a.txt': big }); b[2000] ^= 255; fs.writeFileSync(path.join(base, 'broken.zip'), b); await assert.rejects(unzip(path.join(base, 'broken.zip'), (n) => path.join(base, 'q', n))); pass() }
  // A program that does not start is named, and the setup does not claim to be ready.
  p = place(); s = setup(p, { list: { parts: [] }, tests: [['Python', process.execPath, ['-e', 'console.log("no such module");process.exit(1)']], ['Git', process.execPath, ['-e', '0']]] })
  assert.match(await fails(s), /^Python did not start on this PC\./); assert.ok(s.said.some((x) => /no such module/.test(x.note || ''))); assert.ok(!s.said.some((x) => x.e === 'done')); pass()
  // A model that was deleted by hand, or whose list is damaged, does not stop an update. The person's models are not part of it.
  {
    p = place(); fs.cpSync(path.join(__dirname, '..', 'app'), path.join(p.root, 'app'), { recursive: true, filter: (f) => !path.extname(f) || f.endsWith('.cjs') })
    const look = () => { const r = require('node:child_process').spawnSync(process.execPath, ['-e', OWN_FILES], { cwd: p.root, encoding: 'utf8' }); return r.stdout + r.stderr }
    const none = look(); assert.match(none, /Local inference/, 'A missing program is still named')
    for (const text of [JSON.stringify([{ id: 'gone', name: 'gone.gguf', size: 5, sha256: 'a'.repeat(64) }]), '{']) { p.mine('models/manifest.json', text); assert.equal(look(), none) }
    pass()
  }
  // An update changes everything together or nothing at all.
  const state = (q) => { const out = {}; const walk = (d) => { for (const e of fs.readdirSync(path.join(q.root, d), { withFileTypes: true })) { const n = d ? d + '/' + e.name : e.name; if (n === '.setup') continue; if (e.isDirectory()) walk(n); else out[n] = crypto.createHash('sha256').update(fs.readFileSync(path.join(q.root, n))).digest('hex') } }; walk(''); return out }
  const newer = (q) => {
    q.put('app/version.json', '{"version":"1.2"}'); q.put('app/host.cjs', 'version_two'); q.put('app/new.cjs', 'fresh'); fs.rmSync(path.join(q.source, 'app/old.cjs'), { force: true }); q.put('runtime/python/fc.py', 'ours, newer')
    // Three parts have a new version: one folder, one with our file inside, one that lies beside other files.
    const l = list(); for (const x of l.parts) if (/python|harness|tools/.test(x.to)) x.brandless = 1, x.write = { ...x.write, 'made-new.txt': 'new part' }
    return l
  }
  p = place(); p.put('app/version.json', '{"version":"1.0"}'); s = setup(p); await s.run(); p.mine('data/chat.db', 'my chats'); p.mine('models/m.gguf', 'model'); p.mine('workspace/w.txt', 'work'); p.mine('FinalCommand.exe', 'old start')
  const before = state(p), l2 = newer(p)
  const bad = setup(p, { list: l2, tests: [['The AI engine', process.execPath, ['-e', 'process.exit(1)']]] })
  let said2; try { await bad.run() } catch (e) { said2 = e }
  assert.match(plain(said2).join(' '), /new version did not start properly.*carry on as usual/); assert.match(said2.cause.message, /^The AI engine did not start/); assert.equal(said2.back, true); assert.deepEqual(state(p), before, 'A version that does not start leaves no trace'); assert.ok(!fs.existsSync(path.join(p.root, '.setup/swap.json'))); pass()
  // A mistake in a released program file is noticed before anyone sees it.
  for (const [n, text] of [['app/new.cjs', 'const a = ;'], ['app/view.js', 'function ('], ['app/set.json', '{"a":']]) { const kept = fs.existsSync(path.join(p.source, n)) ? fs.readFileSync(path.join(p.source, n)) : null; p.put(n, text); assert.match(await fails(setup(p, { list: l2 })), /has a mistake/); assert.deepEqual(state(p), before, n); kept ? fs.writeFileSync(path.join(p.source, n), kept) : fs.rmSync(path.join(p.source, n)); pass() }
  // The power goes after every single step. The next start finds the old version, complete.
  let cuts = 0
  for (let stop = 1; stop < 60; stop++) {
    const q = setup(p, { list: l2 }); let n = 0
    const cut = () => { if (++n === stop) throw Object.assign(new Error('power'), { code: 'POWER' }) }
    const move = q.move.bind(q); q.move = async (...x) => { cut(); await move(...x); cut() }
    q.program = async () => cut(); q.check = async () => cut()
    const undo = q.undo.bind(q); let first = true; q.undo = async () => { if (first) { first = false; return undo() } throw Error('no power') }
    let done = true; try { await q.run() } catch { done = false }
    if (done) break
    cuts++
    // Every second time the way back is cut off as well.
    const r = setup(p, { list: l2 })
    if (stop % 2) { const m = r.move.bind(r); let k = 0; r.move = async (...x) => { if (++k === 2) throw Error('power again'); return m(...x) }; await r.undo().catch(() => {}); r.move = m }
    assert.equal(await r.undo() || !fs.existsSync(r.journal), true)
    assert.deepEqual(state(p), before, 'cut after step ' + stop)
  }
  assert.ok(cuts > 8, 'cuts: ' + cuts); pass()
  assert.equal(p.text('app/host.cjs'), 'version_two'); assert.equal(p.text('runtime/python/fc.py'), 'ours, newer'); assert.equal(p.text('runtime/tools/made-new.txt'), 'new part'); assert.ok(!p.has('app/old.cjs') && p.has('app/new.cjs')); pass()
  assert.deepEqual(['data/chat.db', 'models/m.gguf', 'workspace/w.txt'].map(p.text), ['my chats', 'model', 'work']); assert.equal(JSON.parse(p.text('setup/installed.json')).app, '1.2'); assert.deepEqual(fs.readdirSync(path.join(p.root, '.setup')), []); pass()
  asked.length = 0; s = setup(p, { list: l2 }); await s.run(); assert.equal(asked.length, 0); pass()
  // Where a version came from is written down with it, and goes back with it when it does not start. Without that knowledge nothing old stays.
  { const from = () => (p.has('setup/build.json') ? JSON.parse(p.text('setup/build.json')) : null), fresh = (more) => { fs.rmSync(path.join(p.source, 'setup/build.json'), { force: true }); return setup(p, { list: l2, ...more }) }, c = 'a'.repeat(40)
    await fresh({ branch: 'testing', commit: c }).run(); assert.deepEqual(from(), { branch: 'testing', commit: c }); assert.deepEqual(['data/chat.db', 'models/m.gguf', 'workspace/w.txt'].map(p.text), ['my chats', 'model', 'work'])
    await fails(fresh({ branch: 'release', commit: 'b'.repeat(40), tests: [['The AI engine', process.execPath, ['-e', 'process.exit(1)']]] })); assert.deepEqual(from(), { branch: 'testing', commit: c })
    await fresh({ branch: 'release', commit: 'no number' }).run(); assert.deepEqual(from(), { branch: 'release', commit: '' }); await fresh({ branch: 'main', commit: c }).run(); assert.deepEqual(from(), { branch: 'testing', commit: c }); await fresh().run(); assert.equal(from(), null); pass() }
  // The start program asks for the way back in a process of its own, and so does the setup window.
  { const { spawnSync } = require('node:child_process'), was = state(p), q = setup(p, { list: l2 }), app = path.join(p.root, 'app/host.cjs'), old = path.join(p.root, '.setup/old'); fs.mkdirSync(old, { recursive: true }); fs.renameSync(app, path.join(old, '0')); fs.writeFileSync(app, 'half new'); p.mine('app/extra.cjs', 'half new')
    fs.writeFileSync(q.journal, JSON.stringify({ pid: process.pid, time: Date.now(), have: q.read(), units: [{ to: 'app/host.cjs', was: true }, { to: 'app/extra.cjs', was: false }] }))
    const r = spawnSync(process.execPath, [path.join(__dirname, '../setup/install.cjs')], { env: { ...process.env, FC_SETUP: JSON.stringify({ undo: true, root: p.root.replaceAll('\\', '/') }) }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.deepEqual(state(p), was); assert.ok(!fs.existsSync(q.journal)); pass() }
  // Notes for the way back that belong to another setup are never written over.
  { const q = setup(p, { list: l2 }), log = path.join(p.root, '.setup/swap.json'); q.have = q.read(); q.prepared = []; fs.writeFileSync(log, 'theirs'); assert.match(await q.swap().then(() => '', (e) => e.message), /Another setup/); assert.equal(fs.readFileSync(log, 'utf8'), 'theirs'); fs.rmSync(log); pass() }
  // Two setups never work in one folder. The lock outlives a window that was killed, as long as its program still moves files.
  // The report of a failed setup names what went wrong, and no folder and no person.
  { const code = fs.readFileSync(path.join(__dirname, '../setup/install.ps1'), 'utf8').replace(/\r/g, ''), part = /function Get-Report[\s\S]*?\n\}/.exec(code)[0]
    const said = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', part + "; Get-Report $env:FC_T"], { env: { ...process.env, USERNAME: 'Anna.Smith', COMPUTERNAME: 'SMITH-PC', FC_T: "The disk is full.\nENOSPC, write 'C:\\Users\\Anna Smith\\My App\\x.bin'\n  at run (file:///D:/Anna Smith/setup/install.cjs:12:4)\nanna.smith on SMITH-PC, https://github.com/a/b.zip?key=abc 403" }, encoding: 'utf8' }).stdout.replace(/\r/g, '')
    assert.ok(!/anna|smith|key=|My App/i.test(said), said); for (const s of ['The disk is full.', "write '<path>'", '(<path>:12:4)', 'github.com/a/b.zip 403', 'Windows: 10', 'Mode: setup']) assert.ok(said.includes(s), s + '\n' + said); pass() }
  // A name with an apostrophe in it, in quotes and in the middle of a line.
  { const code = fs.readFileSync(path.join(__dirname, '../setup/install.ps1'), 'utf8').replace(/\r/g, ''), part = /function Get-Report[\s\S]*?\n\}/.exec(code)[0]
    const said = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', part + "; Get-Report $env:FC_T"], { env: { ...process.env, FC_T: "EPERM, rename 'C:\\Users\\Sean O'Brien\\a.cjs' -> 'D:\\James' files\\b.cjs'\n  at run (file:///C:/Users/Sean O'Brien/setup/install.cjs:12:4)\nC:\\x\\ 'reading' stays" }, encoding: 'utf8' }).stdout.replace(/\r/g, '')
    assert.ok(!/brien|james|b\.cjs/i.test(said), said); for (const s of ["rename '<path>' -> '<path>'", '(<path>:12:4)', "<path>'reading' stays"]) assert.ok(said.includes(s), s + '\n' + said); pass() }
  // Removing the app, and where a new one goes afterwards. The parts of the real scripts work on folders of this check.
  { const text = (n) => fs.readFileSync(path.join(__dirname, '../setup', n), 'utf8').replace(/\r/g, ''), out = text('uninstall.ps1'), into = text('install.ps1')
    const part = /\$gone = @\([\s\S]*?\n\}\n/.exec(out)[0], find = (/function Test-Begun[\s\S]*?\n\}\n/.exec(into)?.[0] || '') + /function Find-Place[\s\S]*?\n\}\n/.exec(into)[0]
    const ps = (code, env) => { const r = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new(); $root=$env:FC_T; $all=$env:FC_A; " + code], { env: { ...process.env, ...env }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() }
    const make = (n) => { const root = path.join(base, 'gone ü', n, 'FinalCommand'); for (const f of ['app/host.cjs', 'setup/uninstall.ps1', 'setup/installed.json', 'runtime/cpu/a.dll', 'FinalCommand.exe', 'data/harness/storages/workspace.json', 'backups/chats-1/a.jsonl', 'models/m.gguf', 'workspace/Projects/General/letter.docx']) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), 'x') } return root }
    const there = (root) => fs.readdirSync(root).sort().join(), next = (root) => ps(find + '; Find-Place $root', { FC_T: root })
    // What the person kept is found again, also when only the projects are left.
    let root = make('kept'); assert.equal(ps(part + '; "left: $left"', { FC_T: root, FC_A: 'No' }), 'left:'); assert.equal(there(root), 'backups,data,models,workspace'); assert.equal(next(root), root); pass()
    // An app that went into the next folder since then is still the one that is repaired.
    fs.mkdirSync(root + ' 2/setup', { recursive: true }); fs.writeFileSync(root + ' 2/setup/installed.json', '{}'); assert.equal(next(root), root + ' 2'); pass()
    // "data old" is what START HERE.txt tells people to make when they bring a backup back.
    root = make('all'); for (const n of ['data old', 'data old 2']) fs.cpSync(path.join(root, 'data'), path.join(root, n), { recursive: true })
    ps(part, { FC_T: root, FC_A: 'Yes' }); assert.equal(there(root), 'workspace'); assert.equal(next(root), root); assert.match(out, /Also remove your chats, backups, settings and models\?/); pass()
    // One file is in use: the script and the note stay, so Windows can start it once more.
    root = make('busy'); assert.equal(ps('$h=[IO.File]::Open("$root\\runtime\\cpu\\a.dll","Open","Read","Read"); ' + part + '; $h.Close(); "left: $left"', { FC_T: root, FC_A: 'No' }), 'left: runtime'); assert.ok(fs.existsSync(path.join(root, 'setup/uninstall.ps1')) && fs.existsSync(path.join(root, 'setup/installed.json'))); assert.equal(next(root), root); pass()
    ps(part, { FC_T: root, FC_A: 'No' }); assert.equal(there(root), 'backups,data,models,workspace'); pass()
    // Windows starts the app after the sign-in when the person wants that. The entry goes with the app, but never the one of another copy. It lies in a key of this check.
    { const real = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion', mine = 'HKCU:\\Software\\FinalCommand check ' + process.pid, name = 'FinalCommand.Portable.Desktop', at = out.indexOf("  $k = '" + real + "';"), lines = out.slice(at, out.indexOf('\n  }\n', at) + 5).replace(real, mine)
      const keys = `'${mine}\\Run', '${mine}\\Explorer\\StartupApproved\\Run'`, stay = (entry) => ps(`try { foreach ($x in ${keys}) { [void](New-Item $x -Force); Set-ItemProperty $x -Name '${name}' -Value $env:FC_E }\n${lines}\n@(${keys} | Where-Object { (Get-ItemProperty $_).'${name}' }).Count } finally { Remove-Item '${mine}' -Recurse -Force }`, { FC_T: 'C:\\My [Apps]\\FinalCommand', FC_E: entry })
      assert.ok(at > 0); assert.equal(stay('c:\\my [apps]\\FinalCommand\\FinalCommand.exe --with-windows'), '0'); assert.equal(stay('"D:\\FinalCommand\\FinalCommand.exe" --with-windows'), '2'); pass() }
    // Folders of somebody else are left alone.
    for (const f of ['data/foreign.txt', 'workspace/Projects/x.txt', '.git/x']) { root = path.join(base, 'foreign', String(++nr), 'FinalCommand'); for (const x of [f, 'own.txt']) { fs.mkdirSync(path.dirname(path.join(root, x)), { recursive: true }); fs.writeFileSync(path.join(root, x), 'x') } assert.equal(next(root), root + ' 2', f) } pass() }
  { const { spawn, spawnSync } = require('node:child_process'), code = fs.readFileSync(path.join(__dirname, '../setup/install.ps1'), 'utf8'), line = /\$lock = \[IO\.FileStream\]::new\(.*'DeleteOnClose'\)/.exec(code)[0], dir = path.join(base, 'lock ü'), ps = (x) => ['-NoProfile', '-Command', "$ErrorActionPreference='Stop'; $tmp=$env:FC_T; " + x], env = { ...process.env, FC_T: dir, FC_N: process.execPath }
    fs.mkdirSync(dir)
    const take = () => /taken (-?\d+)/.exec(spawnSync('powershell.exe', ps(`try { ${line}; 'taken 0' } catch { $x=$_.Exception; while($x.InnerException){$x=$x.InnerException}; "taken $($x.HResult)" }`), { env, encoding: 'utf8' }).stdout)[1]
    assert.equal(take(), '0')
    const window = spawn('powershell.exe', ps(line + "; $i=[Diagnostics.ProcessStartInfo]::new($env:FC_N,'-e \"setTimeout(()=>{},60000)\"'); $i.UseShellExecute=$false; $i.CreateNoWindow=$true; $i.RedirectStandardInput=$true; $p=[Diagnostics.Process]::Start($i); \"pid $($p.Id)\"; Start-Sleep 60"), { env })
    const pid = await new Promise((r) => { let s = ''; window.stdout.on('data', (d) => { s += d; const m = /pid (\d+)\s/.exec(s); if (m) r(+m[1]) }) })
    assert.equal(take(), '-2147024864'); assert.ok(code.includes('-ne -2147024864'))
    const gone = new Promise((r) => window.on('exit', r)); window.kill(); await gone
    assert.equal(take(), '-2147024864', 'the program still works'); process.kill(pid); await new Promise((r) => setTimeout(r, 300)); assert.equal(take(), '0'); pass() }
  // Python libraries are prepared once, each by its own Python. A missing folder or a file that cannot be read stops nothing.
  p = place(); p.mine('runtime/python/Lib/good.py', 'a = 1'); p.mine('runtime/python/Lib/bad.py', 'print "old"'); p.mine('runtime/science/deep/x.py', 'b = 2'); p.mine('runtime/integrations/py/Lib/none.py', ''); p.mine('runtime/python/python.exe', '')
  { const run = [], q = setup(p), python = path.join(__dirname, '../runtime/python/python.exe')
    assert.equal((await q.exec(path.join(p.root, 'runtime/python/python.exe'), [])).code, -1); pass(); q.exec = async (exe, args) => { run.push([path.relative(p.root, exe), ...args]); return { code: 1 } }
    await q.quick(); assert.equal(run.length, 1); assert.deepEqual(run[0].slice(-2).map((x) => path.basename(x)), ['Lib', 'science']); pass()
    if (fs.existsSync(python)) { require('node:child_process').spawnSync(python, run[0].slice(1)); assert.deepEqual(['python/Lib/__pycache__', 'science/deep/__pycache__'].map((d) => fs.readdirSync(path.join(p.root, 'runtime', d)).length), [1, 1]); pass() } }
  // The real list: every file has a checksum and a size, comes from a known maker, and no two parts share a folder.
  const real = require('../setup/parts.json'), all = real.parts.flatMap((x) => x.files), hosts = new Set(all.map((f) => new URL(f.url).hostname))
  assert.ok(all.every((f) => f.size > 0 && (/^[a-f0-9]{64}$/.test(f.sha256 || '') || /^sha512-/.test(f.sri || '') || Object.keys(f.inside || {}).length))); pass()
  assert.ok(all.every((f) => f.url.startsWith('https://') && !/\/(?:latest|main|master)\//.test(f.url))); assert.deepEqual([...hosts].sort(), ['cdn.playwright.dev', 'files.pythonhosted.org', 'github.com', 'huggingface.co', 'raw.githubusercontent.com', 'registry.npmjs.org', 'www.python.org']); pass()
  assert.equal(new Set(real.parts.map((x) => x.to)).size, real.parts.length); assert.ok(real.parts.every((a) => !real.parts.some((b) => a !== b && a.to.startsWith(b.to + '/')))); assert.ok(real.parts.every((x) => x.room > 1e5)); pass()
  // A PC that only lets known programs run is told so before anything big is downloaded.
  const tried = async (answers, more) => { const p = place(), s = setup(p, more), seen = []; delete s.allowed; if (answers) s.exec = async (exe, args) => { const n = path.basename(exe); seen.push(n); if (n === 'csc.exe' && !answers.csc?.code) fs.writeFileSync(path.join(p.root, '.setup/try.exe'), 'x'); return answers[n.split('.')[0]] || { code: 0, out: '' } }; return { p, s, seen } }
  { const { p, s } = await tried({ try: { code: -1, out: 'spawn UNKNOWN' }, powershell: { code: 0, out: 'On\r\n' } }); const said = await fails(s); assert.match(said, /Smart App Control is on.*Nothing was downloaded/s); assert.ok(!s.got && !p.has('.setup/try.exe') && !p.has('.setup/try.cs')); pass() }
  { const { s } = await tried({ try: { code: -1, out: 'EACCES' }, powershell: { code: 1, out: '' } }); assert.match(await fails(s), /does not let new programs run/); pass() }
  { const { s } = await tried({ csc: { code: 1, out: 'blocked' } }); assert.match(await fails(s), /does not let new programs run/); pass() }
  { const { s, seen } = await tried({ try: { code: 7, out: '' } }); await s.run(); assert.ok(!seen.includes('powershell.exe')); pass() }
  // The real thing: a tiny program is made, started and gone again.
  { const { p, s } = await tried(null); fs.mkdirSync(path.join(p.root, '.setup'), { recursive: true }); const t = Date.now(); await s.allowed(); assert.ok(!p.has('.setup/try.exe')); console.log('  trying a new program took ' + (Date.now() - t) + ' ms'); pass() }
  server.closeAllConnections(); server.close()
  console.log(`Installer: ${done} checks passed`)
})().catch((e) => { console.error(e); process.exit(1) })
