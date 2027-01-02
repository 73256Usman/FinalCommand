'use strict'
// Portable local execution, post-edit verification, and workspace undo primitives.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { execFile } = require('node:child_process')

const plat = require('./platform-env.cjs')
const root = path.resolve(__dirname, '..')
const pyExe = plat.pythonBin(root)
const ruffExe = plat.ruffBin(root)
const nodeExe = plat.nodeBin(root)

function homeDir() {
  return process.env.DSH_HOME || path.join(root, 'data', 'harness')
}

function spillOutput(label, text) {
  try {
    const dir = path.join(homeDir(), 'temp', 'spill')
    fs.mkdirSync(dir, { recursive: true })
    const hash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 12)
    const file = path.join(dir, `${label}-${hash}.txt`)
    fs.writeFileSync(file, text, 'utf8')
    return file
  } catch {
    return ''
  }
}

function boundStream(label, text, limit = 12000) {
  if (!text || text.length <= limit) return { text: text || '', spillPath: '' }
  const spillPath = spillOutput(label, text)
  const lines = text.split(/\r?\n/).length
  const head = text.slice(0, Math.floor(limit * 0.6))
  const tail = text.slice(-Math.floor(limit * 0.3))
  const note = spillPath
    ? `\n\n[... ${text.length - head.length - tail.length} chars omitted (${lines} total lines). Full output saved at: ${spillPath} ...]\n\n`
    : `\n\n[... ${text.length - head.length - tail.length} chars omitted (${lines} total lines) ...]\n\n`
  return { text: head + note + tail, spillPath }
}

// What a program gets that the model or the project starts. The app's own names stay here: with its key a program
// could speak to the app as if it were the app.
const plainEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^FINALCOMMAND_/i.test(k)))

function pyEnv() {
  const home = homeDir()
  const extraPaths = [
    path.join(root, 'runtime', 'research'),
    path.join(root, 'runtime', 'science'),
  ].filter((d) => fs.existsSync(d))
  const existingPyPath = process.env.PYTHONPATH ? [process.env.PYTHONPATH] : []
  return {
    ...plainEnv(),
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    FC_PROJECT_PYTHON: '1',
    // Scripts that open "~/Downloads" must reach the person's own folder. Git keeps its private HOME.
    ...(process.env.FC_USER_HOME && { USERPROFILE: process.env.FC_USER_HOME }),
    PYTHONDONTWRITEBYTECODE: '1',
    ...(extraPaths.length ? { PYTHONPATH: [...extraPaths, ...existingPyPath].join(path.delimiter) } : {}),
    PYTEST_ADDOPTS: '-o cache_dir=' + path.join(home, 'cache', 'pytest').replaceAll('\\', '/'),
    RUFF_CACHE_DIR: path.join(home, 'cache', 'ruff'),
    MPLCONFIGDIR: path.join(home, 'cache', 'charts'),
    TEMP: path.join(home, 'temp'),
    TMP: path.join(home, 'temp'),
  }
}

// The files that a script names. If it crashes halfway, they go back to what they were,
// so a second attempt never starts from an emptied or half written file.
function keepFiles(source, workdir) {
  const kept = new Map()
  let room = 20 * 1024 * 1024
  const text = String(source || ''), names = [...text.matchAll(/(['"])([^'"\r\n]{1,260})\1/g)].map((m) => m[2])
  // In "del old.csv" the name is only one word of the text.
  for (const name of new Set([...names, ...(text.match(/[\p{L}\p{N}_.:\\/-]+\.[a-z]\w{1,4}\b/giu) || []).slice(0, 2000)])) {
    if (kept.size >= 20) break
    try {
      const file = path.resolve(workdir, name.replaceAll('\\\\', '\\'))
      // A name on another computer that a text only mentions is no reason to ask that computer.
      if (/^[\\/]{2}/.test(file) && !/^[\\/]{2}/.test(workdir)) continue
      const stat = fs.statSync(file)
      if (kept.has(file) || !stat.isFile() || stat.size > 5 * 1024 * 1024 || stat.size > room) continue
      room -= stat.size
      kept.set(file, fs.readFileSync(file))
    } catch {}
  }
  return kept
}
const low = (file) => path.resolve(file).toLowerCase()
// One more copy in the list of what commands and scripts replaced.
function addKept(dir, row) {
  fs.appendFileSync(path.join(dir, 'list.jsonl'), JSON.stringify({ id: crypto.randomUUID().slice(0, 8), existed: true, ...row }) + '\n')
}
// Files that a command names, copied before it runs. Only the text tells of "> a.txt", of .NET calls and of other programs.
function keepNamed(command, folder) {
  const dir = process.env.FC_KEEP, out = new Map(), text = String(command || '').replace(/\$\{?pwd\}?(?:\.path)?[\\/]/gi, ''), bare = (x) => x.replace(/^["']|["']$/g, '')
  if (!dir || !text) return out
  // Another computer could make the app wait for it.
  const away = (x) => /^[\\/]{2}/.test(x), places = [folder, ...[...text.matchAll(/\b(?:cd|chdir|sl|pushd|(?:Set|Push)-Location)\s+(?:-\w+\s+)?("[^"\r\n]+"|'[^'\r\n]+'|[^\s;|&]+)/gi), ...text.matchAll(/\b[Gg][Ii][Tt](?:\.exe)?["']?(?:\s+-c\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+-C\s+("[^"\r\n]+"|'[^'\r\n]+'|[^\s;|&]+)/g)].map((m) => path.resolve(folder, bare(m[1]))).filter((p) => !away(p))]
  let room = 100 * 1024 * 1024
  const words = text.match(/[^\s;|,(){}<>"'`&=]+/g) || [], quoted = (text.match(/"[^"\r\n]+"|'[^'\r\n]+'/g) || []).map(bare)
  // Git names no files, and still puts back or removes work that is not committed yet. Git itself tells which files hold such work.
  // It is asked only where looking starts no program that the repository brings along, see repository() in harmless.cjs.
  // Only a command that is Git itself counts, not the words "git reset" in a text that is written somewhere.
  const loose = [], git = new RegExp(String.raw`(?:^|[;&|({\r\n]|\b(?:cmd(?:\.exe)?\s+\/c|(?:ba)?sh\s+-l?c|iex|Invoke-Expression)\s)\s*["']?(?:[^"'\r\n;|&]*[\\/])?git(?:\.exe)?["']?\s[^\r\n;|&]*?(?<![\w-])(stash|checkout|restore|reset|clean|switch|pull|merge|rebase|revert|cherry-pick|apply|am|rm)(?![\w-])([^\r\n;|&]*)`, 'gi')
  const acts = [...text.matchAll(git)]
  // "git clean -fdx" and "git stash --all" also take the files that .gitignore names, which Git never had.
  const all = acts.some((m) => (/^clean$/i.test(m[1]) && /\s-\w*x/i.test(m[2])) || (/^stash$/i.test(m[1]) && /\s(?:--all|-\w*a)\b/.test(m[2])))
  if (acts.length) for (const place of places) try {
    // The command may run in a folder below the repository.
    let top = place
    while (!fs.existsSync(path.join(top, '.git')) && path.dirname(top) !== top) top = path.dirname(top)
    // A repository that keeps its settings in another place is not looked at: the rule in harmless.cjs reads only .git/config.
    if (!fs.statSync(path.join(top, '.git'), { throwIfNoEntry: false })?.isDirectory() || fs.existsSync(path.join(top, '.git', 'commondir')) || require('./harmless.cjs').repository({}, top) !== top) continue
    // Git fetches nothing and looks into no repository inside this one while it answers.
    const said = require('node:child_process').spawnSync(path.join(root, 'runtime', 'git', 'cmd', 'git.exe'), ['--no-optional-locks', '-C', top, '-c', 'core.fsmonitor=false', 'status', '--porcelain', '-z', '--no-renames', '-uall', '--ignore-submodules=all', ...(all ? ['--ignored=matching'] : [])], { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 2 ** 22, env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' } }).stdout || ''
    for (const row of said.split('\0').slice(0, 500)) {
      if (row.length <= 3) continue
      const at = path.resolve(top, row.slice(3))
      // A whole folder that is ignored: its files, without those of installed packages.
      if (/[\\/]$/.test(row)) { if (!/(?:^|[\\/])(?:node_modules|\.venv|venv|__pycache__|site-packages|\.git)[\\/]?$/i.test(row.slice(3))) for (const f of fs.readdirSync(at, { recursive: true, withFileTypes: true }).slice(0, 2000)) if (f.isFile() && loose.length < 1500 && !/[\\/](?:node_modules|\.venv|venv|__pycache__|site-packages)(?:[\\/]|$)/i.test(f.parentPath)) loose.push(path.join(f.parentPath, f.name)) }
      else loose.push(at)
    }
  } catch {}
  for (const word of new Set([...quoted, ...words].slice(0, 500).concat(loose)))
    if (!away(word) && !/^-|[*?]|\.(?:exe|dll|msi)$/i.test(word)) for (const place of places) try {
      const file = path.resolve(place, word), stat = fs.statSync(file, { throwIfNoEntry: false })
      if (!stat?.isFile() || stat.size >= 50 * 1024 * 1024 || stat.size > room || out.has(low(file)) || low(file).startsWith(low(dir))) continue
      const copy = path.join(dir, crypto.randomUUID() + '.bak')
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync(file, copy)
      room -= stat.size
      out.set(low(file), { file, copy })
    } catch {}
  return out
}
// Afterwards only the copies stay whose file is another one now, and that keep.ps1 or a script did not copy as well.
// A file that only has another name now is one of the fresh files, so it needs no copy.
function settleNamed(named, since, more, fresh) {
  if (!named.size) return
  const known = new Set(keptByCommands().filter((e) => Date.parse(e.ts) >= since).map((e) => low(e.file)))
  for (const [key, { file, copy }] of named) try {
    // Only the content tells. Windows can copy a file over another one and leave its times as they were.
    if (known.has(key) || (fs.existsSync(file) ? [file] : fresh).some((f) => same(f, copy))) fs.unlinkSync(copy)
    else addKept(path.dirname(copy), { ts: new Date(since).toISOString(), tool: 'command', file, backupFile: copy, ...more })
  } catch {}
}
const near = (file, workdir) => { const r = path.relative(workdir, file); return !r || r.startsWith('..') ? file : r }
const named = (files) => files.slice(0, 10).join(', ') + (files.length > 10 ? ` and ${files.length - 10} more` : '')
// What a script and the programs it started did to files, in the order in which it happened (sitecustomize.py).
function noted(file) {
  const run = { first: new Map(), copies: new Map(), marks: new Map(), moves: [], crashed: false }
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch {}
  for (const line of text.split('\n')) {
    let row
    try { row = JSON.parse(line) } catch { continue }
    const [name, was, copy, mark] = row
    if (!name) run.crashed = true
    else if (typeof was === 'string') run.moves.push([name, was])
    else {
      if (!run.first.has(name)) run.first.set(name, was)
      // A file that the script or one of its programs made has no version from before.
      if (copy && run.first.get(name) !== false && !run.copies.has(name)) { run.copies.set(name, copy); run.marks.set(name, mark) }
    }
  }
  return run
}
const bytes = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? -1
// A database whose last rows still stand in the file beside it cannot be compared or put back alone.
const loose = (file) => bytes(file + '-wal') > 0
const marked = (file) => { try { return crypto.createHash('sha1').update(fs.readFileSync(file + '-wal')).digest('hex') } catch { return '?' } }
const isDb = (data) => data.toString('latin1', 0, 15) === 'SQLite format 3'
// before is the old content, or the path of a copy of it.
const same = (file, before) => {
  try {
    const size = Buffer.isBuffer(before) ? before.length : fs.statSync(before).size
    return fs.statSync(file).size === size && size < 50 * 1024 * 1024 && fs.readFileSync(file).equals(Buffer.isBuffer(before) ? before : fs.readFileSync(before))
  } catch { return false }
}
// Nothing is thrown away: the unfinished version stays in the temporary folder.
function aside(file) {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.size) return
  const dir = path.join(homeDir(), 'temp', 'unfinished')
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(file, path.join(dir, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${path.basename(file)}`))
}
// Moved away, alone or with its folder.
const movedOff = (run, file) => run.moves.some(([old]) => (low(file) + path.sep).startsWith(low(old) + path.sep))
const parses = (data) => { try { JSON.parse(data); return true } catch { return false } }
// After a crash everything goes back. A script that was only stopped keeps its work, except for a file that was cut in the middle.
function takeBack(run, kept, stopped) {
  const back = new Map(), all = new Map()
  if (!stopped) {
    const came = new Set(run.moves.map((m) => m[1]))
    for (const [old, to] of run.moves.toReversed()) {
      // A file that the script made under another name first is no file of the person.
      if (!(run.first.get(old) || came.has(old)) || fs.existsSync(old) || !fs.existsSync(to)) continue
      try { fs.renameSync(to, old); back.set(low(to), old) } catch {}
    }
  }
  for (const [file, copy] of run.copies) all.set(low(file), [file, copy])
  // The first copy of a database also holds the rows of the file beside it.
  for (const [file, data] of kept) if (!isDb(data)) all.set(low(file), [file, data])
  for (const [key, [file, before]] of all) {
    try {
      const size = bytes(file)
      if (loose(file) || same(file, before) || (!Buffer.isBuffer(before) && !fs.existsSync(before))) continue
      if (stopped && !(size < 0 ? kept.has(file) && !movedOff(run, file) : !size || (/\.json$/i.test(file) && size < 5 * 1024 * 1024 && !parses(fs.readFileSync(file)) && parses(Buffer.isBuffer(before) ? before : fs.readFileSync(before))))) continue
      aside(file)
      if (Buffer.isBuffer(before)) fs.writeFileSync(file, before)
      else fs.copyFileSync(before, file)
      back.set(key, file)
    } catch {}
  }
  return back
}
// The same list that a script writes at its end, for one that never got there.
function whatHappened(run, workdir) {
  const rows = run.moves.filter(([old, to]) => old !== to && fs.existsSync(to) && !fs.existsSync(old)).map(([old, to]) => [to, `moved ${near(old, workdir)} to ${near(to, workdir)}`])
  const moved = new Set(rows.length ? run.moves.flat() : [])
  for (const [file, was] of run.first) {
    const now = fs.statSync(file, { throwIfNoEntry: false })
    if (moved.has(file) || (!was && !now) || (was && now?.isDirectory()) || (run.copies.has(file) && (loose(file) ? marked(file) === run.marks.get(file) : same(file, run.copies.get(file))))) continue
    rows.push([file, `${!now ? 'deleted' : was ? 'changed' : now.isDirectory() ? 'created folder' : 'created'} ${near(file, workdir)}`])
  }
  return rows
}
// Compiled code and other programs change a file past Python. The old content is still here, so there is a way back.
function unseen(run, kept, back, protect, workdir, started, chat) {
  const known = new Set([...run.first.keys(), ...run.moves.map((m) => m[1])].map(low)), dir = process.env.FC_KEEP, rows = [], said = []
  if (dir) for (const [file, before] of kept) {
    if (known.has(low(file)) || back.has(low(file)) || movedOff(run, file) || loose(file) || same(file, before)) continue
    // The app itself goes on writing in its own folder while a script runs, so nothing is put back there.
    const no = require('./protected.cjs').refuse('write', { file_path: file }, protect.filter((r) => !r.but).map((r) => ({ ...r, fresh: false })), workdir)
    try {
      // Another program may have written into a database at the same time, and its rows must stay.
      if (no && !isDb(before)) {
        aside(file)
        fs.writeFileSync(file, before)
        said.push(no)
        continue
      }
      const backupFile = path.join(dir, crypto.randomUUID() + '.bak')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(backupFile, before)
      addKept(dir, { ts: new Date(started).toISOString(), tool: 'script', file, backupFile, cwd: workdir, chat })
      rows.push([file, `${fs.existsSync(file) ? 'changed' : 'deleted'} ${near(file, workdir)}`])
    } catch {}
  }
  return { rows, said }
}

// The folder a script runs in. A model that knows "hours/week1.csv" likes to give "hours" as the folder as well,
// and then nothing in the script fits. Where its own paths only fit the project folder, it runs there.
function workplace(cwd, root, code) {
  root = root && fs.existsSync(root) ? root : process.cwd()
  if (!cwd) return { dir: root }
  const dir = path.resolve(root, cwd)
  if (!fs.existsSync(dir)) return { dir: root, why: `the project folder, because there is no folder ${cwd}` }
  if (path.relative(root, dir) === '' || typeof code !== 'string') return { dir }
  let there = '', here = false
  for (const m of code.matchAll(/(["'])((?:\\.|(?!\1)[^\\\n])+)\1/g)) {
    const s = m[2].replace(/\\+/g, '/')
    if (/^(?:\/|\.|[a-z][\w+.-]*:)/i.test(s)) continue
    const first = /^([^/{}*?<>|":]+)(?:\/|$)/.exec(s)?.[1]
    if (!first || (!s.includes('/') && !/\.\w{1,5}$/.test(s))) continue
    if (fs.existsSync(path.join(dir, first))) here = true
    else if (fs.existsSync(path.join(root, first))) there ||= first
  }
  return there && !here ? { dir: root, why: `the project folder, because ${there} is there and not in ${path.basename(dir)}. Leave out cwd` } : { dir }
}

// Workbooks from before the request that a script wrote over, and that were put back, with the name of the new one. For one request.
const spares = new Map()
const sparedIn = (chat) => { const s = spares.get(chat); return s && s.since === require('./wish.cjs').since(chat, homeDir()) ? [...s.files] : [] }
// A file that the request names may still be changed in its place.
const spared = (chat, file) => String(require('./wish.cjs').load(chat, homeDir()).ask || '').toLowerCase().includes(path.basename(file).toLowerCase()) ? '' : sparedIn(chat).find(([f]) => f === low(path.resolve(file)))?.[1] || ''
function runPython({ code, file, args = [], cwd, root, protect = [], given = [], quiet = false, chat = '', timeoutMs = 30000 } = {}, signal) {
  const place = workplace(cwd, root, code), workdir = place.dir
  const limitMs = Math.max(1000, Math.min(120000, Number(timeoutMs) || 30000))
  const extraArgs = Array.isArray(args) ? args.map(String) : []
  let tempScript = ''
  let argv = []
  if (typeof code === 'string' && code.trim()) {
    const dir = path.join(homeDir(), 'temp', 'py')
    fs.mkdirSync(dir, { recursive: true })
    tempScript = path.join(dir, 'run-' + crypto.randomUUID() + '.py')
    fs.writeFileSync(tempScript, code, 'utf8')
    argv = ['-B', tempScript, ...extraArgs]
  } else if (typeof file === 'string' && file.trim()) {
    const target = path.isAbsolute(file) ? file : path.resolve(workdir, file)
    if (!fs.existsSync(target)) {
      return Promise.resolve({
        exitCode: 2,
        stdout: '',
        stderr: `Python file not found: ${target}`,
        timedOut: false,
        durationMs: 0,
      })
    }
    argv = ['-B', target, ...extraArgs]
  } else {
    return Promise.resolve({
      exitCode: 2,
      stdout: '',
      stderr: 'Provide either "code" (Python source string) or "file" (path to a .py script).',
      timedOut: false,
      durationMs: 0,
    })
  }
  let source = code
  if (!tempScript) try { source = fs.readFileSync(argv[1], 'utf8') } catch {}
  const kept = keepFiles(source, workdir)
  // Attached files that this script calls by the name that the person sees. fc_files.py finds them, unless the
  // project has a file of that name in another folder: then the error names both places. What opens files past Python needs the path.
  const flat = (s) => String(s).replace(/[\\/]+/g, '/').toLowerCase(), said = flat(source)
  const away = tempScript ? given.filter((f) => said.split(flat(path.basename(f))).slice(0, -1).some((x) => !/[\w-]$/.test(x)) && !said.includes(flat(f)) && !fs.existsSync(path.resolve(workdir, path.basename(f)))) : []
  // Only what a script in Auto writes for itself lies here, away from what the app keeps in its temporary folder.
  const scratch = quiet === 'write' ? path.join(homeDir(), 'temp', 'py', 'auto-' + crypto.randomUUID()) : ''
  const report = path.join(homeDir(), 'temp', 'py', 'changes-' + crypto.randomUUID() + '.json')
  fs.mkdirSync(scratch || path.dirname(report), { recursive: true })
  if (scratch) fs.mkdirSync(pyEnv().MPLCONFIGDIR, { recursive: true })
  const started = Date.now()
  const env = { ...pyEnv(), FC_SHOW_VALUES: '1', FC_CHANGES: report, FC_CHILD: '', FC_UNTIL: String((started + limitMs) / 1000), FC_CHAT: chat, FC_SINCE: String(require('./wish.cjs').since(chat, homeDir()) / 1000), FC_BEGAN: String(require('./wish.cjs').since(chat, homeDir(), 'birthtimeMs') / 1000), FC_SPARED: sparedIn(chat).map((x) => x.join('>')).join('|'), FC_ASK: String(require('./wish.cjs').load(chat, homeDir()).ask || '').replace(/\0/g, ''), FC_ROOT: root || workdir, FC_PROTECT: protect.length ? JSON.stringify(protect) : '', FC_GIVEN: away.filter((f) => !require('./file-place.cjs').all(root || workdir, path.basename(f)).length).join('|'),
    ...(quiet && { ...(scratch ? { FC_QUIET: 'write', TEMP: scratch, TMP: scratch } : { FC_QUIET: '1', FC_KEEP: '', FC_CHANGES: '' }), PYTHONSAFEPATH: '1', PYTHONPATH: pyEnv().PYTHONPATH || '', FC_ATTACHED: [...require('./harmless.cjs').GIVEN.map((d) => path.join(homeDir(), d)), ...(require('./harmless.cjs').shown.get(chat) || []), ...require('./harmless.cjs').keptIn(source)].join('|') }) }
  // Nobody is asked before such a script runs, so it gets no name that looks like a secret. The same rule as for commands.
  if (quiet) for (const k of Object.keys(env)) if (/KEY|PASSWORD|SECRET|TOKEN/i.test(k)) delete env[k]
  return new Promise((resolve) => {
    const child = execFile(
      pyExe,
      argv,
      {
        cwd: workdir,
        env,
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
      },
      (err, stdout, stderr) => finish(err, stdout, stderr),
    )
    let ended = false, quietly
    const finish = (err, stdout, stderr) => {
        if (ended) return
        ended = true
        clearTimeout(limit)
        clearTimeout(quietly)
        signal?.removeEventListener('abort', aborted)
        if (tempScript) {
          try { fs.unlinkSync(tempScript) } catch {}
        }
        // Its text looked harmless, but it was about to do more. It was stopped before that.
        let more = quiet && err?.code === 87 && /FC_QUIET (\w+): (.*)/.exec(String(stderr))
        // An emptied file is as good as deleted, and that shows only at the end. takeBack below brings it back.
        const emptied = scratch && !more ? [...noted(report + '.noted').copies].filter(([f, copy]) => bytes(f) === 0 && bytes(copy) > 0).map(([f]) => near(f, workdir)) : []
        if (emptied.length) more = ['', 'empties', named(emptied)]
        if (more) {
          require('./harmless.cjs').refuse(source, args)
          let left = 'Nothing was changed.'
          if (scratch) {
            require('./harmless.cjs').stopped.add(chat)
            const run = noted(report + '.noted'), back = takeBack(run, kept, '')
            const open = whatHappened(run, workdir).filter(([file]) => !back.has(low(file))).map((r) => r[1])
            if (open.length) left = `The script was stopped on its way. What it changed in older files was taken back. This is left of it: ${open.slice(0, 10).join(', ')}.`
            try { require('./spare-room.cjs').remove(scratch) } catch {}
            for (const f of [report, report + '.noted']) fs.rmSync(f, { force: true })
          }
          return resolve({ exitCode: 1, stdout: '', stderr: `${left} This script ${more[1] === 'reads' ? 'reads ' + more[2] + ', which is not open to it' : /^(?:changes|empties)$/.test(more[1]) ? more[1] + ' ' + more[2] : 'does more than calculate'}, and the user has to allow that. Send exactly the same script once more, then the user is asked.`, timedOut: false, durationMs: Date.now() - started })
        }
        const durationMs = Date.now() - started
        if (err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') stopped = 'output'
        if (!err) stopped = ''
        const timedOut = stopped === 'time'
        let exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0
        const went = exitCode === 1 && !stopped && require('./exit-noise.cjs').passed(stderr)
        if (went) exitCode = 0, stderr = went
        const out = boundStream('run_python_stdout', String(stdout || ''))
        let where = ''
        const heardOf = require('./exit-noise.cjs').quieted(stderr).replace(/\n?FC_TIME: ([^\r\n]*)\r?\n?/g, (_, s) => ((where = s), ''))
        const errOut = boundStream('run_python_stderr', heardOf, 6000)
        // The facts about files, whatever the script itself printed.
        const run = noted(report + '.noted')
        let rows
        try { rows = JSON.parse(fs.readFileSync(report, 'utf8')) } catch {}
        // sys.exit(1) or a failed test is an end that the script chose itself. Numbers from 0xC0000000 on come from Windows after a crash.
        const crashed = !stopped && (run.crashed || exitCode >>> 28 === 0xc)
        const back = stopped || crashed ? takeBack(run, kept, stopped) : new Map()
        rows = (rows || whatHappened(run, workdir)).filter(([file, what]) => !back.has(low(file)) && (!crashed || /^deleted/.test(what) || fs.existsSync(file)))
        const past = quiet && !scratch ? { rows: [], said: [] } : unseen(run, kept, back, protect, workdir, started, chat)
        rows.push(...past.rows)
        for (const f of [report, report + '.noted']) try { fs.unlinkSync(f) } catch {}
        if (scratch) try { require('./spare-room.cjs').remove(scratch) } catch {}
        const restored = [...new Set(back.values())].map((f) => near(f, workdir)), changed = rows.filter((r) => !/^created/.test(r[1])).map((r) => near(r[0], workdir))
        if (timedOut) errOut.text += `${errOut.text ? '\n' : ''}It was not done after ${Math.round(limitMs / 1000)} seconds and was stopped.${where ? ' ' + where : ''}`
        if (stopped === 'output') errOut.text += '\nIt was stopped because it printed more than 64 MB. Print only what is needed.'
        if (stopped && restored.length) errOut.text += `\n${named(restored)} ${restored.length > 1 ? 'were not finished, so they are again as they were' : 'was not finished, so it is again as it was'} before the script.`
        if (stopped && rows.length) errOut.text += `\nWhat it did until then stays: ${named(rows.map((r) => near(r[0], workdir)))}. The last file can be incomplete. Let the next script go on from there, and do not do the finished part a second time.`
        const shorter = stopped ? [...run.copies].filter(([f, copy]) => !/\.json$/i.test(f) && !back.has(low(f)) && bytes(f) >= 0 && bytes(f) < bytes(copy)).map(([f]) => near(f, workdir)) : []
        if (shorter.length) errOut.text += `\n${named(shorter)} ${shorter.length > 1 ? 'are' : 'is'} shorter than before. If it was cut off, bring it back with workspace_undo first.`
        if (crashed && restored.length)
          errOut.text += `\nThe script did not finish, so its changes to ${named(restored)} were taken back. ${restored.length > 1 ? 'These files are' : 'The file is'} as before the script. Correct the script and run all of it again.`
        if (crashed && changed.length) errOut.text += `\nThese files stay changed: ${named(changed)}. Do not change them a second time.`
        for (const no of past.said) errOut.text += '\n' + no
        const why = exitCode ? flat(errOut.text) : ''
        if (/no such|not f(?:ou|i)nd|filenotfound|not exist|no files|invalid argument/.test(why)) for (const f of away)
          if (why.includes(flat(path.basename(f))) || /no such table/.test(why)) errOut.text += `\n${path.basename(f)} is an attached file. It does not lie in the project folder but here: ${f.replaceAll('\\', '/')}`
        for (const [f, what] of rows) { const now = /^kept .+? as it was, because it was there before the request\. The new (?:workbook|file) is (.+?): go on/.exec(what)?.[1]; if (now) spares.set(chat, { since: require('./wish.cjs').since(chat, homeDir()), files: new Map([...sparedIn(chat), [low(f), now]]) }) }
        const fileChanges = rows.slice(0, 40).map((r) => r[1])
        if (rows.length > 40) fileChanges.push(`and ${rows.length - 40} more`)
        // A Word file whose notes say what to take by its looks gets the same words as behind an edit.
        const papers = exitCode || quiet ? [] : rows.slice(0, 40).map((r, i) => [i, r]).filter(([, r]) => r[2] && /\.docx$/i.test(r[0])).slice(0, 2)
        const looked = Promise.all(papers.map(async ([i, r]) => { fileChanges[i] += await require('./by-looks.cjs').scripted(r[0], r[2], signal) })).catch(() => {})
        const give = (r) => (papers.length ? looked.then(() => resolve(r)) : resolve(r))
        give({
          ...(place.why ? { ranIn: place.why } : {}),
          exitCode,
          stdout: out.text,
          stderr: errOut.text,
          ...(fileChanges.length ? { fileChanges } : {}),
          timedOut,
          durationMs,
          ...(out.spillPath ? { spillPath: out.spillPath } : {}),
          ...(errOut.spillPath ? { stderrSpillPath: errOut.spillPath } : {}),
        })
    }
    // Programs that a stopped script started would still change files later. Windows finds them only while the script itself lives.
    let stopped = ''
    const stop = (reason) => {
      if (stopped || !child.pid) return
      if (child.exitCode !== null) return letGo()
      stopped = reason
      if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, () => child.kill())
      else child.kill()
    }
    const limit = setTimeout(stop, limitMs, 'time'), aborted = () => stop('user')
    if (signal?.aborted) aborted()
    else signal?.addEventListener('abort', aborted, { once: true })
    // A program that goes on in the background holds the output open. The script itself is done when nothing more comes.
    // The output is still read after that, or the program would fail at its next line.
    const pipes = [child.stdout, child.stderr].filter(Boolean), heard = ['', '']
    pipes.forEach((s, i) => s.on('data', (d) => { heard[i] += d; if (!stopped) quietly?.refresh() }))
    const letGo = () => {
      if (ended) return
      for (const s of pipes) { s.removeAllListeners('data'); s.resume(); s.unref?.() }
      finish(child.exitCode === 0 ? null : { code: child.exitCode }, ...heard)
    }
    child.on('exit', () => { if (!ended) quietly = setTimeout(letGo, 1500) })
    // Nobody can type into a script. Without this, input() would wait until the time is up.
    child.stdin?.end()
    child.on('error', () => {
      if (tempScript) {
        try { fs.unlinkSync(tempScript) } catch {}
      }
    })
  })
}

function execQuick(exe, args, cwd, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      { cwd, env: pyEnv(), windowsHide: true, timeout, maxBuffer: 256 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          output: (String(stdout || '') + '\n' + String(stderr || '')).trim(),
        })
      },
    )
  })
}

// py_compile always leaves a __pycache__ beside the file, which then lands in a commit. This only reads the file.
const COMPILES = 'import sys, traceback\ntry:\n    compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")\nexcept (SyntaxError, ValueError) as e:\n    sys.exit("".join(traceback.format_exception_only(e)))'
async function postEditVerify(filePath) {
  if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) return ''
  const ext = path.extname(filePath).toLowerCase()
  const cwd = path.dirname(filePath)
  if (ext === '.py' || ext === '.pyi') {
    const comp = await execQuick(pyExe, ['-I', '-B', '-c', COMPILES, filePath], cwd)
    const findings = []
    if (!comp.ok && comp.output) findings.push('[py_compile error]\n' + comp.output.slice(0, 1200))
    if (fs.existsSync(ruffExe)) {
      const lint = await execQuick(
        ruffExe,
        ['check', '--no-cache', '--isolated', '--select', 'E9,F63,F7,F82', '--output-format=concise', '--', filePath],
        cwd,
      )
      if (!lint.ok && lint.output) findings.push('[ruff critical checks]\n' + lint.output.slice(0, 1200))
    }
    return findings.length ? '\n\n[Post-edit verification]\n' + findings.join('\n') : ''
  }
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
    const chk = await execQuick(nodeExe, ['--check', filePath], cwd)
    return !chk.ok && chk.output
      ? '\n\n[Post-edit verification]\n[node --check error]\n' + chk.output.slice(0, 1200)
      : ''
  }
  if (ext === '.json') {
    try {
      JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''))
      return ''
    } catch (e) {
      return '\n\n[Post-edit verification]\n[JSON syntax error] ' + String(e.message || e).slice(0, 600)
    }
  }
  return ''
}

// Per-session atomic pre-mutation file snapshot store for reliable workspace undo/rollback.
function undoDir(sid) {
  const safe = String(sid || 'default').replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 96)
  const dir = path.join(homeDir(), 'temp', 'undo', safe)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function undoManifestPath(sid) {
  return path.join(undoDir(sid), 'stack.json')
}

function loadUndoStack(sid) {
  try {
    return JSON.parse(fs.readFileSync(undoManifestPath(sid), 'utf8'))
  } catch {
    return []
  }
}

function saveUndoStack(sid, stack) {
  const file = undoManifestPath(sid)
  // The first copy of every file stays in the list, however long a chat gets. It shows what the chat changed.
  // So does the newest one: after an Undo it is the copy that Redo brings again.
  const seen = new Set(), from = stack.length - 100, last = new Map(stack.map((e, i) => [String(e.file).toLowerCase(), i]))
  const keep = stack.filter((e, i) => { const k = String(e.file).toLowerCase(), first = !seen.has(k); seen.add(k); return first || i >= from || last.get(k) === i })
  fs.writeFileSync(file, JSON.stringify(keep, null, 2), 'utf8')
}

// Read the file as it is now. Nothing is stored until the change is known to have happened.
function captureOriginal(toolName, filePath) {
  try {
    if (!filePath || typeof filePath !== 'string') return null
    const file = path.resolve(filePath)
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.size > 20 * 1024 * 1024)) return null
    return { tool: toolName, file, data: stat ? fs.readFileSync(file) : null, born: stat?.birthtimeMs }
  } catch {
    return null
  }
}

// Store an undo point only when the file on disk really differs from the original.
function saveUndo(sid, original) {
  if (!original) return null
  const now = captureOriginal(original.tool, original.file)
  if (now && (now.data === null ? original.data === null : original.data?.equals(now.data))) return null
  return storeOriginal(sid, original)
}

function recordPreMutation(sid, toolName, filePath) {
  return storeOriginal(sid, captureOriginal(toolName, filePath))
}

function storeOriginal(sid, original) {
  if (!original) return null
  try {
    const { tool: toolName, file: resolved, data, born } = original
    const existed = data !== null
    let backupFile = ''
    if (existed) {
      backupFile = path.join(undoDir(sid), `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.bak`)
      // Large files are given by their path and copied as they are.
      if (typeof data === 'string') {
        fs.copyFileSync(data, backupFile)
        // The last rows of a database, which restoreEntry takes away.
        if (loose(data)) fs.copyFileSync(data + '-wal', backupFile + '-wal')
      }
      else fs.writeFileSync(backupFile, data)
    }
    const entry = {
      id: crypto.randomUUID().slice(0, 12),
      ts: new Date().toISOString(),
      tool: toolName,
      file: resolved,
      existed,
      backupFile,
      ...(born && { born }),
    }
    const stack = loadUndoStack(sid)
    stack.push(entry)
    saveUndoStack(sid, stack)
    return entry
  } catch {
    return null
  }
}

// Copies that commands and scripts made of the files they deleted or replaced. They stay for a week.
const keptDir = () => path.join(homeDir(), 'temp', 'undo', 'commands')
function keptByCommands() {
  const dir = keptDir()
  let rows = []
  try {
    rows = fs.readFileSync(path.join(dir, 'list.jsonl'), 'utf8').split('\n').flatMap((x) => {
      try { return [JSON.parse(x)] } catch { return [] }
    })
  } catch {}
  return rows.filter((e) => typeof e.file === 'string' && typeof e.backupFile === 'string' && path.dirname(path.resolve(e.backupFile)) === path.resolve(dir) && fs.existsSync(e.backupFile))
}
// Every copy of one file, the oldest first: those of commands and scripts, and those that the edits of each chat left. An edit changes a file and
// never makes it anew, so it counts as one that read it.
function keptCopies(file, since = 0) {
  const own = low(file), root = path.join(homeDir(), 'temp', 'undo'), out = keptByCommands().filter((e) => low(e.file) === own)
  let chats = []
  try { chats = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'commands') } catch {}
  for (const { name } of chats) try {
    const list = path.join(root, name, 'stack.json')
    if (fs.statSync(list).mtimeMs < since - 1000) continue
    for (const e of JSON.parse(fs.readFileSync(list, 'utf8'))) if (e.existed && !/^(?:undo|redo|command)$/.test(e.tool) && low(e.file) === own && fs.existsSync(e.backupFile)) out.push({ ...e, read: e.tool === 'edit' })
  } catch {}
  return out.filter((e) => Date.parse(e.ts) >= since - 1000).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
}
// The oldest copy of a file since a moment: how it was before this job touched it.
const firstKept = (file, since) => keptCopies(file, since)[0]
const keptBefore = (file, since) => firstKept(file, since)?.backupFile || ''
// Every script since this copy read the workbook before it wrote it. So it was changed and not made anew, whatever is left of it.
function onlyChanged(file, kept) {
  const all = keptCopies(file), at = all.findIndex((e) => path.resolve(e.backupFile) === path.resolve(kept))
  return at >= 0 && all.slice(at).every((e) => e.read)
}
function each(dir, work) {
  let names = []
  try { names = fs.readdirSync(dir) } catch {}
  for (const n of names) try { work(path.join(dir, n), n) } catch {}
}
// Copies that no list names any more, and long texts that were only put aside for a chat.
function tidyRest() {
  const temp = path.join(homeDir(), 'temp'), old = (file, days) => Date.now() - fs.statSync(file).mtimeMs > days * 86400000
  each(path.join(temp, 'undo'), (dir) => {
    // Without a readable list nobody knows what is still needed. The drive letter can change, so only the names count.
    const named = new Set(JSON.parse(fs.readFileSync(path.join(dir, 'stack.json'), 'utf8')).map((e) => path.win32.basename(e.backupFile || '')))
    // A copy is written a moment before the list names it.
    each(dir, (file, n) => { if (/\.bak(?:-wal)?$/.test(n) && !named.has(n.replace(/-wal$/, '')) && old(file, 1)) fs.unlinkSync(file) })
  })
  for (const d of ['spill', 'requests', path.join('requests', 'parts')]) each(path.join(temp, d), (file, n) => { if (n.endsWith('.txt') && old(file, 30)) fs.unlinkSync(file) })
  // The clean copies of attached tables lie in folders of their own, see table-copy.cjs.
  each(path.join(temp, 'requests'), (dir, name) => { if (/^[\da-f]{16,}$/.test(name)) each(dir, (file, n) => { if (/-table\d?\.csv$/.test(n) && old(file, 30)) { fs.unlinkSync(file); fs.rmdirSync(dir) } }) })
  // The text of a document is read again when it is needed.
  each(path.join(homeDir(), 'cache', 'documents'), (file) => { if (old(file, 30)) fs.unlinkSync(file) })
}
// Together these files may take this much room. The oldest make way, and none of the last days.
function within(most, days, files) {
  const all = files.flatMap((file) => { try { const s = fs.statSync(file); return [{ file, size: s.size, at: Math.max(s.birthtimeMs, s.mtimeMs) }] } catch { return [] } })
  for (const { file, size, at } of all.sort((a, b) => b.at - a.at)) if ((most -= size) < 0 && Date.now() - at > days * 86400000) try { fs.unlinkSync(file) } catch {}
}
function tidyKept(days = 7, most = 4 * 1024 ** 3) {
  tidyRest()
  // The earlier versions of files stay as long as their chat. Ten chats about large workbooks and presentations can fill a small drive with them.
  const own = [], texts = []
  each(path.join(homeDir(), 'temp', 'undo'), (chat, n) => { if (n !== 'commands') each(chat, (file, x) => { if (/\.bak(?:-wal)?$/.test(x)) own.push(file) }) })
  each(path.join(homeDir(), 'temp', 'spill'), (file) => texts.push(file))
  within(most, days, own)
  within(most / 4, 1, texts)
  const dir = keptDir(), aside = path.join(homeDir(), 'temp', 'unfinished')
  // The name of an unfinished version begins with its time.
  try { for (const x of fs.readdirSync(aside)) if (Date.now() - parseInt(x, 10) > days * 86400000) fs.unlinkSync(path.join(aside, x)) } catch {}
  try {
    let room = most
    const files = fs.readdirSync(dir).filter((x) => x.endsWith('.bak')).map((x) => ({ file: path.join(dir, x), stat: fs.statSync(path.join(dir, x)) }))
    // The copy keeps the date of the original in some cases, so its own creation date counts.
    for (const { file, stat } of files.sort((a, b) => b.stat.birthtimeMs - a.stat.birthtimeMs)) {
      room -= stat.size
      if (room < 0 || Date.now() - stat.birthtimeMs > days * 86400000) fs.unlinkSync(file)
    }
    const rows = keptByCommands().map((e) => JSON.stringify(e) + '\n').join('')
    fs.writeFileSync(path.join(dir, 'list.jsonl'), rows)
  } catch {}
}

// The changes that can still be taken back, the oldest first, and those that this call means.
function undoPlan(sid, args = {}) {
  const file = String(args.file || args.file_path || args.path || ''), cwd = args.cwd || ''
  let action = String(args.action || 'list').trim().toLowerCase()
  if (['undo', 'rollback', 'revert'].includes(action)) action = file ? 'undo_file' : 'undo_last'
  // Every project has a README.md. The one of another project is only meant when its whole path is given.
  const here = (e) => action === 'undo_last' ? (e.chat ? e.chat === sid : cwd && low(String(e.cwd)) === low(cwd))
    : !cwd || path.isAbsolute(file) || e.chat === sid || [e.file, e.cwd || e.file].some((x) => (low(x) + path.sep).startsWith(low(cwd) + path.sep))
  // What an Undo kept is no change of the chat.
  const own = loadUndoStack(sid).filter((e) => !e.undone && e.tool !== 'undo' && e.tool !== 'redo')
  const stack = [...own, ...keptByCommands().filter(here)].sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
  if (action === 'undo_last') return { action, file, stack, picked: stack.slice(-Math.max(1, Math.min(20, Number(args.steps) || 1))).reverse() }
  const hit = action === 'undo_file' && file && (stack.findLast((e) => low(e.file) === low(path.resolve(cwd, file))) || stack.findLast((e) => path.basename(e.file).toLowerCase() === file.toLowerCase()))
  return { action, file, stack, picked: hit ? [hit] : [] }
}
function workspaceUndo(sid, args = {}) {
  const { action, file, stack, picked } = undoPlan(sid, args)
  if (action === 'list') {
    return {
      count: stack.length,
      entries: stack.slice(-20).reverse().map((e) => ({
        id: e.id,
        ts: e.ts,
        tool: e.tool,
        file: e.file,
        existedBefore: e.existed,
      })),
    }
  }
  if (action !== 'undo_last' && !(action === 'undo_file' && file)) return { error: 'Unknown action. Use "list", "undo_last", or "undo_file".' }
  if (!picked.length) return { error: action === 'undo_file' ? `No saved undo snapshot found for "${file}".` : 'Undo stack is empty; no recorded file edits to revert.' }
  const restored = []
  let failed
  for (const entry of picked) {
    let now
    try { now = putBack(sid, entry) } catch (e) {
      if (!restored.length) throw e
      failed = e.message
      break
    }
    // It stays in the list as the original of this file, so the view of changes knows that the file is back.
    const own = loadUndoStack(sid), mine = own.find((e) => e.id === entry.id)
    if (mine) mine.undone = true
    else {
      const backupFile = path.join(undoDir(sid), path.basename(entry.backupFile))
      fs.renameSync(entry.backupFile, backupFile)
      own.push({ ...entry, backupFile, undone: true })
      own.sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
    }
    saveUndoStack(sid, own)
    restored.push({ file: entry.file, action: entry.existed ? 'reverted_content' : 'removed_created_file', ...(now.backupFile && { replacedVersionKeptAt: now.backupFile }) })
  }
  const remaining = stack.length - restored.length
  if (action === 'undo_last') return { restored, remaining, ...(failed && { error: failed }) }
  const [{ file: back, ...how }] = restored
  return { ...how, restored: [back], remaining }
}

// Puts a file back to an earlier copy, for the window and for the chat. What it holds now is kept first,
// because the person may have gone on writing in it.
function putBack(sid, entry, tool = 'undo') {
  const name = path.basename(entry.file), stat = fs.statSync(entry.file, { throwIfNoEntry: false })
  if (entry.existed && !fs.existsSync(entry.backupFile || '')) throw Error('There is no earlier copy of this file.')
  if (stat && !stat.isFile()) throw Error(`${name} is a folder now, so it was left as it is.`)
  if (stat?.size > 500 * 1024 * 1024) throw Error(`${name} is larger than 500 MB, so no copy of it can be kept. It was left as it is.`)
  const before = loadUndoStack(sid), now = storeOriginal(sid, { tool, file: path.resolve(entry.file), data: stat ? entry.file : null })
  if (!now) throw Error(`${name} was left as it is, because no copy of it could be kept first. Close it in other programs, check the free space on the drive and try again.`)
  try {
    restoreEntry(entry)
  } catch (e) {
    // Nothing was put back, so the list is as it was before the try. The next try finds the same version again.
    saveUndoStack(sid, before)
    throw /^(?:EPERM|EBUSY|EACCES)$/.test(e.code) ? Error(`${name} is open in another program or write-protected. Close it there and try again.`) : e
  }
  return now
}

function restoreEntry(entry) {
  if (entry.existed) {
    fs.mkdirSync(path.dirname(entry.file), { recursive: true })
    // Newer rows of a database beside it would be mixed into the old one.
    for (const x of ['-wal', '-shm']) fs.rmSync(entry.file + x, { force: true })
    fs.copyFileSync(entry.backupFile, entry.file)
    if (loose(entry.backupFile)) fs.copyFileSync(entry.backupFile + '-wal', entry.file + '-wal')
  } else fs.rmSync(entry.file, { force: true })
}

module.exports = {
  plainEnv, workplace, spared, firstKept, keptBefore, onlyChanged, tidyKept, runPython, postEditVerify, recordPreMutation, captureOriginal, storeOriginal, undoDir, loadUndoStack, keptByCommands, saveUndo, undoPlan, workspaceUndo, putBack, keepNamed, settleNamed, spillOutput, boundStream }
