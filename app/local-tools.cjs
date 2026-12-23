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
  for (const m of String(source || '').matchAll(/(['"])([^'"\r\n]{1,260})\1/g)) {
    if (kept.size >= 20) break
    try {
      const file = path.resolve(workdir, m[2].replaceAll('\\\\', '\\'))
      const stat = fs.statSync(file)
      if (kept.has(file) || !stat.isFile() || stat.size > 5 * 1024 * 1024 || stat.size > room) continue
      room -= stat.size
      kept.set(file, fs.readFileSync(file))
    } catch {}
  }
  return kept
}
function takeBack(kept, workdir) {
  const done = []
  for (const [file, before] of kept) {
    try {
      const now = fs.existsSync(file) ? fs.readFileSync(file) : null
      if (now && now.equals(before)) continue
      if (now?.length) {
        // Nothing is thrown away: the unfinished version stays in the temporary folder.
        const dir = path.join(homeDir(), 'temp', 'unfinished')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, Date.now() + '-' + path.basename(file)), now)
      }
      fs.writeFileSync(file, before)
      done.push(path.relative(workdir, file) || file)
    } catch {}
  }
  return done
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

function runPython({ code, file, args = [], cwd, root, protect = [], quiet = false, timeoutMs = 30000 } = {}, signal) {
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
  const report = path.join(homeDir(), 'temp', 'py', 'changes-' + crypto.randomUUID() + '.json')
  fs.mkdirSync(path.dirname(report), { recursive: true })
  const started = Date.now()
  const env = { ...pyEnv(), FC_SHOW_VALUES: '1', FC_CHANGES: report, FC_ROOT: root || workdir, FC_PROTECT: protect.length ? JSON.stringify(protect) : '',
    ...(quiet && { FC_QUIET: '1', FC_KEEP: '', FC_CHANGES: '', PYTHONSAFEPATH: '1', PYTHONPATH: pyEnv().PYTHONPATH || '', FC_ATTACHED: path.join(homeDir(), 'attachments') }) }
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
        timeout: limitMs,
        maxBuffer: 4 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        if (tempScript) {
          try { fs.unlinkSync(tempScript) } catch {}
        }
        // Its text looked harmless, but it was about to do more. It was stopped before that.
        const more = quiet && err?.code === 87 && /FC_QUIET (\w+): (.*)/.exec(String(stderr))
        if (more) {
          require('./harmless.cjs').refuse(source, args)
          return resolve({ exitCode: 1, stdout: '', stderr: `Nothing was changed. This script ${more[1] === 'reads' ? 'reads ' + more[2] + ', which is not open to it' : more[1] === 'changes' ? 'changes ' + more[2] : 'does more than calculate'}, and the user has to allow that. Send exactly the same script once more, then the user is asked.`, timedOut: false, durationMs: Date.now() - started })
        }
        const durationMs = Date.now() - started
        const timedOut = !!(err && (err.killed || err.code === 'ETIMEDOUT'))
        const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0
        const out = boundStream('run_python_stdout', String(stdout || ''))
        const restored = exitCode ? takeBack(kept, workdir) : []
        const errOut = boundStream('run_python_stderr', String(stderr || ''), 6000)
        if (restored.length)
          errOut.text += `\nThe script did not finish, so its changes to ${restored.join(', ')} were taken back. The file is as it was before the script. Correct the script and run all of it again.`
        // The facts about files, whatever the script itself printed.
        let fileChanges = []
        try {
          fileChanges = JSON.parse(fs.readFileSync(report, 'utf8'))
          fs.unlinkSync(report)
        } catch {}
        resolve({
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
      },
    )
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

async function postEditVerify(filePath) {
  if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) return ''
  const ext = path.extname(filePath).toLowerCase()
  const cwd = path.dirname(filePath)
  if (ext === '.py' || ext === '.pyi') {
    const comp = await execQuick(pyExe, ['-B', '-m', 'py_compile', filePath], cwd)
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
  const seen = new Set(), from = stack.length - 100
  const keep = stack.filter((e, i) => { const k = String(e.file).toLowerCase(), first = !seen.has(k); seen.add(k); return first || i >= from })
  fs.writeFileSync(file, JSON.stringify(keep, null, 2), 'utf8')
}

// Read the file as it is now. Nothing is stored until the change is known to have happened.
function captureOriginal(toolName, filePath) {
  try {
    if (!filePath || typeof filePath !== 'string') return null
    const file = path.resolve(filePath)
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.size > 20 * 1024 * 1024)) return null
    return { tool: toolName, file, data: stat ? fs.readFileSync(file) : null }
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
    const { tool: toolName, file: resolved, data } = original
    const existed = data !== null
    let backupFile = ''
    if (existed) {
      const hash = crypto.createHash('sha256').update(data).digest('hex').slice(0, 16)
      backupFile = path.join(undoDir(sid), `${Date.now()}-${hash}.bak`)
      fs.writeFileSync(backupFile, data)
    }
    const entry = {
      id: crypto.randomUUID().slice(0, 12),
      ts: new Date().toISOString(),
      tool: toolName,
      file: resolved,
      existed,
      backupFile,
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
// The oldest copy of a file since a moment: how it was before this job touched it.
function keptBefore(file, since) {
  const own = path.resolve(file).toLowerCase()
  return keptByCommands().find((e) => path.resolve(e.file).toLowerCase() === own && Date.parse(e.ts) >= since - 1000)?.backupFile || ''
}
function tidyKept(days = 7, most = 4 * 1024 ** 3) {
  const dir = keptDir()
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

function workspaceUndo(sid, { action = 'list', file = '', steps = 1, cwd = '' } = {}) {
  const own = loadUndoStack(sid)
  const kept = keptByCommands().filter((e) => action !== 'undo_last' || (cwd && String(e.cwd).toLowerCase() === path.resolve(cwd).toLowerCase()))
  const stack = [...own, ...kept].sort((a, b) => String(a.ts).localeCompare(String(b.ts)))
  const drop = (sidNow, rest) => {
    saveUndoStack(sidNow, rest.filter((e) => own.includes(e)))
    // A copy that was put back is used up.
    for (const e of kept) if (!rest.includes(e)) try { fs.unlinkSync(e.backupFile) } catch {}
  }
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
  if (action === 'undo_file' && file) {
    const target = path.resolve(file).toLowerCase()
    const idx = stack.findLastIndex((e) => e.file.toLowerCase() === target || path.basename(e.file).toLowerCase() === file.toLowerCase())
    if (idx < 0) return { error: `No saved undo snapshot found for "${file}".` }
    const entry = stack.splice(idx, 1)[0]
    restoreEntry(entry)
    drop(sid, stack)
    return { restored: [entry.file], action: entry.existed ? 'reverted_content' : 'removed_created_file', remaining: stack.length }
  }
  if (action === 'undo_last') {
    const n = Math.max(1, Math.min(20, Number(steps) || 1))
    if (!stack.length) return { error: 'Undo stack is empty; no recorded file edits to revert.' }
    const restored = []
    for (let i = 0; i < n && stack.length > 0; i++) {
      const entry = stack.pop()
      restoreEntry(entry)
      restored.push({ file: entry.file, action: entry.existed ? 'reverted_content' : 'removed_created_file' })
    }
    drop(sid, stack)
    return { restored, remaining: stack.length }
  }
  return { error: 'Unknown action. Use "list", "undo_last", or "undo_file".' }
}

function restoreEntry(entry) {
  if (entry.existed) {
    if (!entry.backupFile || !fs.existsSync(entry.backupFile))
      throw new Error(`Backup blob missing for ${entry.file}`)
    fs.mkdirSync(path.dirname(entry.file), { recursive: true })
    fs.copyFileSync(entry.backupFile, entry.file)
  } else {
    try { fs.unlinkSync(entry.file) } catch {}
  }
}

module.exports = {
  plainEnv, workplace, keptBefore, tidyKept, runPython, postEditVerify, recordPreMutation, captureOriginal, storeOriginal, undoDir, loadUndoStack, keptByCommands, saveUndo, workspaceUndo, spillOutput, boundStream }
