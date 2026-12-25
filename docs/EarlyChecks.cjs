'use strict'
// The files that are read ahead at the start have to be the ones the chat part really opens.
// node docs/EarlyChecks.cjs write   makes the list again, for example after a new version of the chat part.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
if (process.env.FC_EARLY_TRACE) {
  // Loaded into the chat part itself: writes down every file it opens.
  const seen = new Set(), note = (f) => { try { seen.add(String(f?.href || f).replace(/^file:\/\/\//, '')) } catch {} }
  require('node:module').registerHooks({ load: (u, c, next) => (u.startsWith('file:') && note(decodeURIComponent(u)), next(u, c)) })
  for (const k of ['readFileSync', 'existsSync', 'openSync', 'statSync', 'realpathSync']) { const old = fs[k]; fs[k] = Object.assign(function (f, ...a) { note(f); return old.call(this, f, ...a) }, old) }
  for (const k of ['readFile', 'open', 'stat']) { const old = fs.promises[k]; fs.promises[k] = function (f, ...a) { note(f); return old.call(this, f, ...a) } }
  // Every time the program could not answer for a while.
  const stops = []; let last = Date.now()
  setInterval(() => { const now = Date.now(); if (now - last > 200) stops.push([now, now - last]); last = now }, 20).unref()
  setInterval(() => { for (const [kind, x] of [['.json', [...seen]], ['.stops', stops]]) fs.writeFileSync(path.join(process.env.FC_EARLY_TRACE, process.pid + kind), JSON.stringify(x)) }, 400).unref()
} else (async () => {
  const early = require('../app/early.cjs'), { Engine, at } = require('../app/engine.cjs'), { Bridge } = require('../app/provider.cjs')
  const place = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-early-'))), home = path.join(place, 'data', 'harness'), cwd = path.join(place, 'workspace', 'Projects', 'General')
  for (const d of [home, cwd]) fs.mkdirSync(d, { recursive: true })
  let bridge, proc
  try {
    const engine = new Engine(() => {}, () => false)
    Object.assign(engine, { json: async (u) => (u === '/apply-template' ? { prompt: 'x' } : { tokens: [0] }), load: async () => {}, state: { ctx: 32768, loaded: true }, url: 'http://127.0.0.1:9' })
    bridge = new Bridge(engine, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 2, max: 4096, idle: 10 }), home, cwd)
    await bridge.listen()
    bridge.places = { Home: place }
    Object.assign(bridge.env, { FC_EARLY_TRACE: place, NODE_OPTIONS: `--require "${__filename.replaceAll('\\', '/')}"` })
    proc = bridge.spawn('web', ['--host', '127.0.0.1', '--port', '0', '--no-open'])
    const listed = new Promise((r) => { proc.on('message', (m) => m?.type === 'fc-plugins' && r(true)); setTimeout(() => r(false), 60000).unref() })
    let said = ''
    const ready = await new Promise((r) => {
      const hear = (d) => /http:\/\/127\.0\.0\.1:\d+\//.test((said += d)) && r(true)
      proc.stdout.on('data', hear); proc.stderr.on('data', hear); proc.once('exit', () => r(false)); setTimeout(() => r(false), 90000).unref()
    })
    assert(ready, 'The chat part starts: ' + said.slice(-400))
    await new Promise((r) => setTimeout(r, 1500))
    const open = Date.now()
    const base = fs.realpathSync.native(at('runtime', 'harness', 'node_modules')), opened = new Set()
    for (const f of fs.readdirSync(place).filter((x) => /^\d+\.json$/.test(x))) for (const x of JSON.parse(fs.readFileSync(path.join(place, f), 'utf8'))) {
      let full; try { full = fs.realpathSync.native(x); if (!fs.statSync(full).isFile()) continue } catch { continue }
      const at = path.relative(base, full)
      if (!at.startsWith('..') && !path.isAbsolute(at)) opened.add(at)
    }
    assert(opened.size > 500, 'The files of the start are seen: ' + opened.size)
    if (process.argv[2] === 'write') {
      const folders = {}
      for (const f of [...opened].sort()) (folders[path.dirname(f).replaceAll('\\', '/')] ??= []).push(path.basename(f))
      fs.writeFileSync(path.join(__dirname, '..', 'app', 'early.json'), JSON.stringify(Object.fromEntries(Object.entries(folders).map(([d, n]) => [d, n.join('|')])), null, 0).replaceAll('","', '",\n"') + '\n')
      return console.log('Written: ' + opened.size + ' files')
    }
    const link = at('runtime', 'harness', 'node_modules'), known = new Set(early.files().map((f) => path.relative(link, f)))
    const missed = [...opened].filter((f) => !known.has(f))
    assert(missed.length < opened.size * 0.03, `${missed.length} of ${opened.size} files are not read ahead. Run: node docs/EarlyChecks.cjs write. For example ${missed.slice(0, 5).join(', ')}`)
    const gone = [...known].filter((f) => !fs.existsSync(path.join(base, f)))
    assert(gone.length < known.size * 0.03, `${gone.length} files of the list are gone, for example ${gone.slice(0, 5).join(', ')}`)
    assert.equal(await early.read([path.join(base, 'missing.js'), early.list]), 1, 'A missing file is passed over')
    const helper = early.start(process.execPath)
    assert.equal(await new Promise((r) => helper.once('exit', r)), 0, 'The helper ends by itself')
    await new Promise((r) => early.start(path.join(place, 'none.exe')).once('error', r))
    // The list of plugins is read a few seconds later. A message sent at that moment has to be taken all the same.
    assert(await listed, 'The list of plugins arrives'); await new Promise((r) => setTimeout(r, 500))
    const stops = fs.readFileSync(path.join(place, proc.pid + '.stops'), 'utf8'), long = JSON.parse(stops).filter(([at, ms]) => at > open && ms > 700)
    assert.deepEqual(long, [], 'The chat part answers while it reads the plugins')
    console.log(`PASS  ${opened.size} files at the start, ${opened.size - missed.length} of them read ahead`)
  } finally {
    proc?.kill()
    bridge?.close()
    await new Promise((r) => setTimeout(r, 300))
    fs.rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  process.exit()
})().catch((e) => { console.error(e); process.exit(1) })
