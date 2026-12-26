'use strict'
// Runs what was built: a web page, a site or a service of the project, on this PC only. It stays up after the job, starts
// again by itself when its code changes, and is closed with FinalCommand.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), net = require('node:net')
const { spawn, spawnSync, execFile } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const TYPES = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', xml: 'text/xml', pdf: 'application/pdf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm' }
const QUIET = /(?:^|[\\/])(?:node_modules|\.git|\.venv|venv|__pycache__|\.next|dist|build|coverage|logs?|uploads)(?:[\\/]|$)|\.(?:db|sqlite3?|db-\w+|log|tmp|bak)$|~$/i
const CODE = /\.(?:js|mjs|cjs|ts|mts|py|env|sql)$/i, SHOWN = /\.(?:html?|css|js|mjs|jsx|tsx?|svg|vue|svelte|json|md|jinja2?|ejs|hbs)$/i
const FRONT = /(?:^|[\\/])(?:public|static|assets|client|www|frontend|css|images?|tests?)[\\/]|\.test\.\w+$|(?:^|[\\/])test_/i
// Pages that many servers read only once, at their start.
const KEPT = /(?:^|[\\/])(?:templates|views)[\\/].*\.(?:html?|jinja2?|ejs|hbs)$/i
// What is no page of a site: documents and pictures, which a tab shows on their own.
const paper = (f) => /\.(?:pdf|png|jpe?g|gif|webp|svg|txt|md)$/i.test(f) || require('./doc-page.cjs').shows(f)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const clean = (s) => String(s).replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').replace(/\r/g, '')

// Which app a port was given to. It is only taken a moment later, and another start must not get the same one meanwhile.
const given = new Map()
// Free on both addresses of this PC. "localhost" may mean either, and another program on one of them would answer instead.
// Windows gives out a port on one address although a program holds it on all of them, so it is asked first whether anyone answers.
async function free(from, a, kept = new Set()) {
  const can = (port, host) => new Promise((done) => {
    const s = net.createServer()
    s.once('error', (e) => done(host === '::1' && e.code !== 'EADDRINUSE' && e.code !== 'EACCES'))
    s.listen(port, host, () => s.close(() => done(true)))
  })
  for (; from < 65000; from++) {
    if (require('./ports.cjs').REFUSED.has(from) || kept.has(from) || (given.get(from) ?? a) !== a) continue
    given.set(from, a)
    if (!(await open(from)) && (await can(from, '127.0.0.1')) && (await can(from, '::1'))) return from
    given.delete(from)
  }
  return 0
}
function open(port) {
  const one = (host) => new Promise((done) => {
    const s = net.connect({ port, host })
    const end = (v) => { s.destroy(); done(v) }
    s.once('connect', () => end(true)); s.once('error', () => end(false)); s.setTimeout(700, () => end(false))
  })
  return Promise.all([one('127.0.0.1'), one('::1')]).then((x) => x.some(Boolean))
}
// The ports of this PC that some program holds already.
const held = () => new Promise((done) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'netstat.exe'), ['-an'], { windowsHide: true, timeout: 15000, maxBuffer: 2 ** 24 }, (_e, out) => done(new Set([...String(out || '').matchAll(/^\s*TCP\s+\S+:(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s/gm)].map((m) => +m[1])))))
function environment(port, folder) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:FINALCOMMAND|FC_|DSH_|LLAMA|ELECTRON|PYTHONPATH|PYTHONHOME|NODE_OPTIONS)/i.test(k)))
  const key = Object.keys(env).find((k) => /^path$/i.test(k)) || 'Path'
  // An installed Node or Python of the person comes first, the ones on this drive make sure there always is one.
  env[key] = [path.join(folder, 'node_modules', '.bin'), env[key], path.join(root, 'runtime', 'harness'), path.join(root, 'runtime', 'python')].filter(Boolean).join(path.delimiter)
  if (process.env.FC_USER_HOME) env.USERPROFILE = process.env.FC_USER_HOME
  return { ...env, PORT: String(port), HOST: '127.0.0.1', BROWSER: 'none', PYTHONUNBUFFERED: '1', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', FORCE_COLOR: '0', NO_COLOR: '1' }
}
const has = (folder, f) => fs.existsSync(path.join(folder, f))
const SERVES = /\blisten\s*\(|createServer|\bserve\s*\(/
// How a project wants to be started, read from its own files.
function detect(folder) {
  if (has(folder, 'package.json')) {
    let p
    try { p = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8').replace(/^\uFEFF/, '')) } catch (e) { throw Error('package.json is not valid JSON: ' + e.message) }
    const script = p.scripts?.dev || p.scripts?.start || p.scripts?.serve
    const needs = Object.keys({ ...p.dependencies, ...p.devDependencies }).filter((d) => !has(folder, 'node_modules/' + d))
    // npm init writes down index.js as "main", also when it is missing or a script of the page.
    const main = p.main && [p.main, p.main + '.js'].find((f) => has(folder, f) && fs.statSync(path.join(folder, f)).isFile()), code = main && fs.readFileSync(path.join(folder, main), 'utf8')
    if (script || (main && (!has(folder, 'index.html') || SERVES.test(code) || /\brequire\s*\(|\bprocess\./.test(code)))) {
      if (needs.length) throw Error(`These packages of package.json are not installed: ${needs.slice(0, 8).join(', ')}. Run "npm install" in that folder with pwsh first. If there is no npm on this PC or no internet, write it without packages: Node has http, crypto and node:sqlite built in.`)
      return { command: script || `node "${p.main}"` }
    }
  }
  for (const f of ['server.js', 'server.mjs', 'server.cjs', 'app.js', 'index.js', 'main.js', 'server/index.js', 'src/server.js', 'backend/server.js'])
    if (has(folder, f) && SERVES.test(fs.readFileSync(path.join(folder, f), 'utf8'))) return { command: `node "${f}"` }
  if (has(folder, 'manage.py')) return { command: 'python manage.py runserver 127.0.0.1:%PORT% --noreload' }
  for (const f of ['app.py', 'server.py', 'main.py', 'run.py', 'backend/app.py', 'src/app.py'])
    if (has(folder, f) && /serve_forever|\.run\s*\(|HTTPServer|uvicorn|serve\s*\(/.test(fs.readFileSync(path.join(folder, f), 'utf8'))) return { command: `python "${f}"` }
  for (const d of ['', 'public', 'dist', 'build', 'www', 'site', 'docs', 'src']) if (has(folder, path.join(d, 'index.html'))) return { site: path.join(folder, d) }
  const pages = fs.readdirSync(folder).filter((f) => /\.html?$/i.test(f))
  if (pages.length) return { site: folder, page: pages[0] }
  const below = fs.readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory() && !QUIET.test(d.name) && ['package.json', 'index.html', 'server.js', 'app.py', 'server.py'].some((f) => has(folder, path.join(d.name, f)))).map((d) => d.name)
  throw Error(below.length ? `Nothing to start directly in this folder. Give folder as one of: ${below.join(', ')}.` : 'There is nothing to start here: no index.html, package.json, server.js, app.py or similar. Give the folder of the project, or the command that starts it.')
}
// A page that came from the internet: Windows notes that beside the file, but not every program that unpacks files does.
const stranger = (file) => require('./own-file.cjs').marked(file) ?? /[\\/]downloads[\\/]/i.test(file)
// Files of a site, for this PC only. A strange page runs, but it cannot read the files beside it, as in any browser.
function site(folder, page, strange) {
  const base = fs.realpathSync.native(folder)
  return http.createServer((q, r) => {
    // Only the page of a document is HTML here, and nothing that stands in a document is fetched from the web.
    const say = (code, text, type = 'text/plain') => { r.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', ...(type === 'text/html' && { 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" }) }); r.end(q.method === 'HEAD' ? undefined : text) }
    // Another web page that points a name of its own at this PC gets nothing.
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(q.headers.host || '')) return say(403, 'Only for this PC.')
    if (!['GET', 'HEAD'].includes(q.method)) return say(405, 'This is a plain site without a server program, so nothing can be sent to it.')
    // A service worker stays when its page is long closed, and answers for every page that is shown here later.
    if (q.headers['service-worker']) return say(403, 'A plain site gets no service worker.')
    let file, at, asked
    try { at = new URL(q.url, 'http://x'); asked = decodeURIComponent(at.pathname); file = path.join(base, asked) } catch { return say(400, 'Wrong address.') }
    // Windows opens a file by a hidden second part of its name as well ("name:Zone.Identifier" says where a download came from).
    if (asked.includes(':')) return say(404, 'Not found')
    if (file === base + path.sep && page) file = path.join(base, page)
    try {
      const dir = fs.statSync(file).isDirectory()
      if (dir) file = path.join(file, 'index.html')
      const real = fs.realpathSync.native(file)
      // ... and by a short name that it keeps for it ("PASSWO~1.TXT"), so six letters would be enough to guess a file.
      if (/~\d/.test(asked) && path.relative(base, real).toLowerCase() !== path.relative(base, file).toLowerCase()) return say(404, 'Not found')
      if ((real !== base && !real.startsWith(base + path.sep)) || real.slice(base.length).split(path.sep).some((p) => p.startsWith('.'))) return say(404, 'Not found')
      // Without the slash the page would look for its design one folder too high.
      if (dir && !at.pathname.endsWith('/')) { r.writeHead(301, { location: at.pathname.replace(/^\/+/, '/') + '/' + at.search, 'cache-control': 'no-store' }); return r.end() }
      const docs = require('./doc-page.cjs')
      if (docs.shows(real) && at.searchParams.has(docs.MARK)) return void docs.html(real).then((page) => say(200, page, 'text/html'), (e) => say(500, e.message))
      const type = TYPES[path.extname(real).slice(1).toLowerCase()] || 'application/octet-stream', size = fs.statSync(real).size
      const range = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range || ''), start = range ? (range[1] ? +range[1] : Math.max(0, size - +range[2])) : 0, end = range && range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1
      // A part that the file does not have: the answer says how long the file is.
      if (range && start > end) { r.writeHead(416, { 'content-range': `bytes */${size}`, 'cache-control': 'no-store' }); return r.end() }
      r.writeHead(range ? 206 : 200, { 'content-type': type + (/^text|json|svg/.test(type) ? '; charset=utf-8' : ''), 'cache-control': 'no-store', 'x-plain-site': '1', ...(strange && /html|svg/.test(type) && { 'content-security-policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads' }), 'accept-ranges': 'bytes', 'content-length': Math.max(0, end - start + 1), ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }) })
      if (q.method === 'HEAD' || !size) return r.end()
      fs.createReadStream(real, { start, end }).on('error', () => r.destroy()).pipe(r)
    } catch { r.headersSent ? r.destroy() : say(404, 'Not found: ' + asked.slice(0, 200)) } // An answer that has begun cannot begin again.
  })
}
// Stands between FinalCommand and a program it started, and ends that program when FinalCommand is gone. After a crash
// Windows only ends the shell, and the program itself would run on with nobody left to stop it.
const KEEPER = String.raw`const { spawn, spawnSync } = require('node:child_process'), c = spawn(process.argv[1], { shell: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] })
c.on('exit', (code) => process.exit(code ?? 1))
process.stdin.on('error', () => {}).on('close', () => { spawnSync((process.env.SystemRoot || 'C:\\Windows') + '\\System32\\taskkill.exe', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }); process.exit(1) }).resume()`
class Apps {
  // changed(app, shows): the pages for which shows(address) is true have to be loaded again. taken(): addresses that belong to FinalCommand.
  // kept(): the file that knows which folder had which port. handed(port): the browser forgets what it holds for that port.
  constructor({ changed = () => {}, taken = () => [], first = 4310, kept = () => '', handed = async () => {} } = {}) {
    Object.assign(this, { changed, taken, first, kept, handed })
    this.all = new Map()
  }
  // Read once. Where no file can be kept, the list still holds for as long as the app runs.
  ports() {
    try { this.list ||= JSON.parse(fs.readFileSync(this.kept(), 'utf8')).filter((x) => Number.isInteger(x[0]) && typeof x[1] === 'string') } catch {}
    return (this.list ||= [])
  }
  // What a page keeps in the browser belongs to its address. So a folder gets the port it had before, no other folder
  // is given that one, and where a port does go to another folder, what was kept under it is gone before.
  async own(a, port) {
    // An address from before there was a list may hold what the person's own pages stored, such as a list or a draft. That stays,
    // and only a worker that would answer for other pages goes. A page from the internet still finds nothing.
    const who = this.ports().find(([p]) => p === port)?.[1]
    if (who !== a.key) await this.handed(port, who === undefined && !a.how?.strange)
    this.list = [...this.ports().filter(([p, who]) => p !== port && who !== a.key), [port, a.key]].slice(-200)
    try { fs.writeFileSync(this.kept(), JSON.stringify(this.list)) } catch {}
  }
  of(folder) { return this.all.get(path.resolve(folder).toLowerCase()) }
  // One file as a page, without starting any program of its folder. Gives the address. folder: the project, when the file belongs to it.
  async page(file, folder, rest = '') {
    const dir = require('./own-file.cjs').base(file, folder), strange = !folder && stranger(file), key = dir.toLowerCase() + (strange ? '|strange' : '') + '|page'
    let a = [!strange && this.of(dir), this.all.get(key)].find((x) => x?.server && x.how.site === dir)
    if (!a) {
      await this.room()
      a = { key, folder: dir, name: path.basename(dir), how: { site: dir, strange }, log: [], rest: '', since: Date.now(), port: 0 }
      this.all.set(key, a)
      try { await this.run(a) } catch (e) { await this.stop(a); throw e }
      this.watch(a)
    }
    const docs = require('./doc-page.cjs')
    // Worked out before the page opens, so that a damaged file is said here and is no empty page.
    if (docs.shows(file)) { await docs.html(file); rest = '?' + docs.MARK }
    return a.url + path.relative(dir, file).split(path.sep).map(encodeURIComponent).join('/') + rest
  }
  // Files that were only looked at go before a program that runs.
  async room() { const plain = (a) => a.key.endsWith('|page'); if (this.all.size >= 6) await this.stop([...this.all.values()].sort((a, b) => plain(b) - plain(a) || a.since - b.since)[0]) }
  // The app whose page this address belongs to.
  at(url) { try { const u = new URL(url); return [...this.all.values()].find((a) => a.port === Number(u.port) && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) } catch {} }
  // The document that stands at this address. '' for a page of a site and for everything else.
  paper(url) {
    const a = this.at(url)
    if (!a?.server) return ''
    try { const f = path.join(a.how.site, decodeURIComponent(new URL(url).pathname)); return f.startsWith(path.join(a.how.site, path.sep)) && paper(f) && fs.existsSync(f) ? f : '' } catch { return '' }
  }
  tail(a, n = 25) { return a.log.slice(-n).join('\n') }
  // What the program itself said since the last look: all of it, or only what sounds like a fault.
  heard(a, all) {
    const fresh = a.log.slice(Math.max(0, a.log.length - (a.said - (a.shown || 0))))
    a.shown = a.said
    const from = fresh.findIndex((l) => /\b(?:\w*error|exception|traceback|unhandled|cannot|failed)\b/i.test(l))
    const lines = all ? fresh.slice(-12) : from < 0 ? [] : fresh.slice(from, from + 14)
    return (a.problem ? `\nThe last change broke the program, so it does not run any more: ${a.problem}\n` : '') + (lines.length ? `${all ? '' : '\n'}The program itself says:\n${lines.join('\n')}\n` : '')
  }
  hear(a, chunk) {
    const parts = (a.rest + clean(chunk)).split('\n')
    a.rest = parts.pop().slice(-2000)
    const lines = parts.filter((l) => l.trim()).map((l) => l.slice(0, 400))
    a.said = (a.said || 0) + lines.length
    a.log.push(...lines)
    if (a.log.length > 400) a.log.splice(0, a.log.length - 400)
  }
  async start({ folder, command, port }) {
    folder = path.resolve(folder)
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw Error('There is no folder ' + folder + '.')
    const old = this.of(folder), how = command ? { command } : old?.given ? { command: old.given } : detect(folder)
    if (old) await this.stop(folder)
    await this.room()
    const a = { key: folder.toLowerCase(), folder, name: path.basename(folder), given: command || old?.given, how, log: [], rest: '', since: Date.now(), wanted: port || old?.port, port: 0 }
    this.all.set(a.key, a)
    try { await this.run(a) } catch (e) { await this.stop(a); throw e }
    this.watch(a)
    return a
  }
  async run(a, next = 0, tries = 0) {
    // A port that the person asks for is theirs to give.
    const theirs = new Set(this.ports().filter(([p, who]) => who !== a.key && p !== a.wanted).map(([p]) => p))
    let mine = await free(next || a.wanted || this.ports().find(([, who]) => who === a.key)?.[0] || this.first, a, theirs)
    a.ended = undefined
    if (a.how.site) {
      // Another program may take the same port in this very moment. Then the next one is used.
      for (let i = 0; ; i++) {
        await this.own(a, mine)
        a.server = site(a.how.site, a.how.page, a.how.strange)
        const why = await new Promise((done) => a.server.once('error', done).listen(mine, '127.0.0.1', () => done(null)))
        if (!why) break
        if (why.code !== 'EADDRINUSE' || i > 20) throw why
        mine = await free(mine + 1, a, theirs)
      }
      a.port = mine; a.url = `http://localhost:${mine}/`
      return
    }
    // A port that the program names itself. One that is busy already belongs to something else.
    const named = new Set([...a.how.command.matchAll(/(?:--port[= ]|-p |:|http\.server )(\d{4,5})\b/g)].map((m) => +m[1]))
    const main = /["']?([\w./\\-]+\.(?:[mc]?js|ts|py))["']?/.exec(a.how.command)
    if (main) try { for (const m of fs.readFileSync(path.join(a.folder, main[1]), 'utf8').matchAll(/(?:port\w*\s*[:=][^\n;]{0,60}?|listen\s*\(\s*|["'](?:localhost|127\.0\.0\.1|0\.0\.0\.0)?["']\s*,\s*)(\d{4,5})\b/gi)) named.add(+m[1]) } catch {}
    const busy = new Set(); for (const p of named) if (p !== mine && (await open(p))) busy.add(p)
    // Python starts beside the other program without a word, and then nobody reaches it.
    const plain = +/http\.server (\d+)/.exec(a.how.command)?.[1]
    if (busy.has(plain)) throw Error(`Port ${plain} is used by another program, so nothing was started. Use another number.`)
    // A program often names the address of something that it uses, such as a database. What answered before the start is not it.
    const before = await held()
    // What another app of this window answers says nothing about this one.
    const others = new Set([...this.all.values()].filter((x) => x !== a && x.port !== mine).map((x) => x.port))
    await this.own(a, mine)
    const how = { cwd: a.folder, windowsHide: true, env: environment(mine, a.folder) }
    // The keeper is no part of FinalCommand's own group of programs, so it is still there to clean up when FinalCommand is not.
    const child = a.child = process.platform === 'win32' ? spawn(path.join(root, 'runtime', 'harness', 'node.exe'), ['-e', KEEPER, a.how.command], { ...how, detached: true, stdio: 'pipe' }) : spawn(a.how.command, { ...how, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdin?.on('error', () => {})
    child.stdout.on('data', (d) => this.hear(a, d)); child.stderr.on('data', (d) => this.hear(a, d))
    child.on('error', (e) => { this.hear(a, e.message + '\n'); if (a.child === child) a.ended = -1 })
    child.on('exit', (code) => { if (a.child === child) a.ended = code ?? -1 })
    const from = a.log.length
    for (const end = Date.now() + 45000; Date.now() < end; await wait(120)) {
      const said = a.log.slice(from).concat(a.rest).join('\n')
      const ports = new Set([mine, ...[...said.matchAll(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})|\bport:? (\d{4,5})\b/gi)].map((m) => +(m[1] || m[2])), ...named])
      if (a.ended !== undefined) break
      for (const p of ports) if (!busy.has(p) && !others.has(p) && (p === mine || !before.has(p)) && !this.taken().includes(p) && (await open(p))) {
        await wait(150)
        if (a.ended !== undefined) break
        if (p !== mine) await this.own(a, p)
        a.port = p; a.url = `http://localhost:${p}/`
        return
      }
    }
    const taken = [...busy][0]
    // The port was free a moment ago and went to another program that started at the same time.
    if (a.ended !== undefined && !taken && !named.has(mine) && tries < 8 && /EADDRINUSE|address already in use|WinError 10048|only one usage of each socket/i.test(a.log.slice(from).concat(a.rest).join('\n')) && this.all.get(a.key) === a) return this.run(a, mine + 1, tries + 1)
    throw Error((a.ended !== undefined ? `"${a.how.command}" ended at once${a.ended ? ' with exit code ' + a.ended : ''}, so nothing is running.` : `"${a.how.command}" answers on no port after 45 seconds and was stopped.`) +
      (taken ? ` Port ${taken} is used by another program. Let the program take its port from the variable PORT.` : a.ended === 0 ? ' A server has to keep running and listen on the port in the variable PORT.' : '') + '\nIt said:\n' + (this.tail(a) || a.rest || '(nothing)'))
  }
  // Code that changed is no longer what runs. Loading it again here means nobody tests an old version.
  watch(a) {
    try {
      a.eye = fs.watch(a.folder, { recursive: true }, (_, f) => {
        if (!f || QUIET.test(f) || !((!a.child && !/(?:^|[\\/])~\$/.test(f) && paper(f)) || CODE.test(f) || SHOWN.test(f))) return
        // A program writes its own data as JSON. Only a page needs that.
        const again = !!a.child && ((CODE.test(f) && !FRONT.test(f)) || KEPT.test(f))
        if (a.child && /\.json$/i.test(f)) return
        ;(a.touched ||= new Set()).add(path.join(a.folder, f).toLowerCase())
        a.again ||= again
        clearTimeout(a.timer)
        a.busy ||= new Promise((r) => (a.free = r))
        a.timer = setTimeout(() => this.fresh(a), 500)
      })
      a.eye.on('error', () => {})
    } catch {}
  }
  async fresh(a) {
    const again = a.again, touched = a.touched
    a.again = false; a.touched = null
    try {
      if (again && this.all.get(a.key) === a) { this.kill(a); a.wanted = a.port; a.problem = ''; await wait(150); await this.run(a) }
    } catch (e) { a.problem = e.message } finally { a.busy = null; a.free?.() }
    // An open document stays as it is while the files beside it change.
    if (this.all.get(a.key) === a) this.changed(a, (url) => this.at(url) === a && (!this.paper(url) || touched.has(this.paper(url).toLowerCase())))
  }
  // Wait until a change of a moment ago is running.
  async settled(url) {
    const a = url ? this.at(url) : null
    for (const x of a ? [a] : this.all.values()) for (let i = 0; x.busy && i < 3; i++) await x.busy
    return a
  }
  kill(a) {
    const pid = a.child?.pid
    a.child?.removeAllListeners('exit'); a.child = null
    if (pid) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 })
      else try { process.kill(pid) } catch {}
    }
    if (a.server) { a.server.close(); a.server.closeAllConnections?.(); a.server = null }
  }
  async stop(folder) {
    const a = typeof folder === 'string' ? this.of(folder) : folder
    if (!a) return false
    this.all.delete(a.key)
    for (const [port, x] of given) if (x === a) given.delete(port)
    clearTimeout(a.timer); a.eye?.close(); a.busy = null; a.free?.()
    this.kill(a)
    return true
  }
  // Stops what the person means: the app of this folder, one inside it, or the only one there is. Plain files that are
  // shown in the browser are served by a small server as well, and that one has to go too. Gives what was stopped and what still runs.
  async halt(folder) {
    const at = path.resolve(folder).toLowerCase() + path.sep, own = (a) => a.folder.toLowerCase() + path.sep, plain = (a) => a.key.endsWith('|page')
    const all = [...this.all.values()], real = all.filter((a) => !plain(a))
    let hit = all.filter((a) => own(a) === at || (plain(a) && (own(a).startsWith(at) || at.startsWith(own(a)))))
    if (!hit.some((a) => !plain(a))) {
      const inside = real.filter((a) => own(a).startsWith(at))
      if (inside.length === 1) hit.push(inside[0])
      else if (!hit.length && !inside.length && real.length === 1 && at.startsWith(own(real[0]))) hit = real
    }
    for (const a of hit) await this.stop(a)
    return { stopped: hit.map((a) => a.url), left: [...this.all.values()].filter((a) => !plain(a)) }
  }
  close() { for (const a of [...this.all.values()]) void this.stop(a) }
}
// The person named a folder, and the model started the project folder above it: then the named one is meant.
function meant(base, folder, said) {
  if (path.resolve(base) !== path.resolve(folder)) return folder
  const found = new Set()
  for (const m of String(said || '').matchAll(/[\p{L}\d_.-]+(?:[\\/][\p{L}\d_.-]+)*/gu)) {
    const name = m[0].replace(/[.\\/]+$/, ''), full = path.resolve(base, name)
    if (!/^\.*$/.test(name) && full.toLowerCase().startsWith(path.resolve(base).toLowerCase() + path.sep) && fs.statSync(full, { throwIfNoEntry: false })?.isDirectory()) try { detect(full); found.add(full) } catch {}
  }
  return found.size === 1 ? [...found][0] : folder
}
module.exports = { TYPES, Apps, detect, site, meant }
