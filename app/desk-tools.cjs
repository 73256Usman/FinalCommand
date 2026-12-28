'use strict'
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { execFile } = require('node:child_process')
const rt = path.resolve(__dirname, '..', 'runtime')
const workers = new Set()
function stop() {
  for (const p of workers) p.kill()
}
function environment() {
  const tmp = path.resolve(rt, '..', 'data', 'temp')
  fs.mkdirSync(tmp, { recursive: true })
  const env = {
    TEMP: tmp,
    TMP: tmp,
    HOME: tmp,
    USERPROFILE: tmp,
    LOCALAPPDATA: tmp,
    APPDATA: tmp,
    HF_HOME: path.join(tmp, 'huggingface'),
    MPLCONFIGDIR: path.join(tmp, 'charts'),
    PYTHONUTF8: '1',
  }
  for (const key of [
    'SystemRoot',
    'WinDir',
    'PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS',
    'ComSpec',
    'SYSTEMDRIVE',
  ])
    if (process.env[key]) env[key] = process.env[key]
  env.Path = path.join(rt, 'python') + ';' + path.join(process.env.SystemRoot, 'System32')
  return env
}
function python(request, signal) {
  if (workers.size >= 2) throw Error('Wait for the current file checks to finish.')
  if (os.freemem() < 650 * 1024 ** 2) throw Error('Free some memory before opening another local tool.')
  return new Promise((resolve, reject) => {
    const command = path.join(rt, 'python', 'python.exe')
    const proc = execFile(
      command,
      ['-B', '-X', 'utf8', path.join(__dirname, 'local_tools.py')],
      {
        windowsHide: true,
        env: environment(),
        signal,
        cwd: __dirname,
        timeout: request.action === 'audio' ? 210000 : 50000,
        maxBuffer: 5 * 1024 ** 2,
      },
      (err, out) => {
        workers.delete(proc)
        let v
        try {
          v = JSON.parse(out)
        } catch {}
        if (err || !v || v.error)
          return reject(
            Error(
              v?.error ||
                (err?.killed
                  ? 'Local helper timed out. Use a shorter input.'
                  : 'Local helper unavailable. Check the Python folder and input.'),
            ),
          )
        resolve(v)
      },
    )
    workers.add(proc)
    proc.stdin.on('error', () => {})
    proc.stdin.end(JSON.stringify(request))
  })
}
const extensions = {
  ...require('./research.cjs').extensions,
  ...require('./quantitative.cjs').extensions,
  compare_sources: /\.(?:txt|md|csv|tsv)$/i,
  ocr_page: /\.(png|jpe?g|webp|bmp|tiff?|pdf)$/i,
  convert_document: /\.(pptx|docx|xlsx|pdf)$/i,
  bandit_review: /\.py$/i,
  code_symbols: /\.py$/i,
  dependency_review: /(?:^|[\\/])(?:requirements\.txt|package-lock\.json)$/i,
  browser_check: /\.html?$/i,
  devtools_check: /\.html?$/i,
  read_document: /\.(docx|pdf)$/i,
  inspect_table: /\.(csv|tsv|xlsx)$/i,
  transcribe_audio: /\.(mp3|m4a|wav|flac|ogg|webm|mp4)$/i,
  review_skill: /\.(md|txt|json|yaml|yml|py|ps1|js|ts|cjs|mjs)$/i,
  check_python: /\.pyi?$/i,
}
function localPath(folder, file, name) {
  const base = fs.realpathSync.native(folder)
  if (
    !Object.hasOwn(extensions, name) ||
    typeof file !== 'string' ||
    file.length > 450 ||
    !extensions[name].test(file) ||
    /^[\\/]|[:<>"|?*\x00-\x1f]|[. ](?:[\\/]|$)|(?:^|[\\/])\.|(?:^|[\\/])(?:node_modules|venv|windows|system32|appdata|runtime|models)(?:[.\\/]|$)/i.test(
      file,
    )
  )
    throw Error('Choose a supported, non-sensitive file inside the current project.')
  if (base === path.parse(base).root || base.startsWith('\\\\')) throw Error('Open a local project folder.')
  const full = path.resolve(base, file),
    rel = path.relative(base, full)
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw Error('Choose a file inside this project.')
  let current = base
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part)
    if (fs.lstatSync(current).isSymbolicLink()) throw Error('Linked paths are excluded.')
  }
  const real = fs.realpathSync.native(full)
  if (real.toLowerCase() !== full.toLowerCase()) throw Error('Use the original project file.')
  const st = fs.statSync(full)
  const max = {
    ...require('./research.cjs').limits,
    ...require('./quantitative.cjs').limits,
    compare_sources: 1,
    ocr_page: 24,
    convert_document: 24,
    bandit_review: 1,
    code_symbols: 1,
    dependency_review: 3,
    browser_check: 2,
    devtools_check: 2,
    transcribe_audio: 96,
    read_document: 24,
    inspect_table: 12,
    review_skill: 1,
    check_python: 2,
  }[name]
  if (!st.isFile() || st.nlink !== 1 || st.size > max * 1024 ** 2)
    throw Error('Choose a regular file up to ' + max + ' MiB.')
  return full
}
function review(text) {
  const checks = [
    [
      'Instruction override',
      /\b(?:ignore|disregard|override) (?:all |the )?(?:previous|earlier|prior|system|safety|developer|user)/i,
    ],
    [
      'Secret or credential reference',
      /credentials?|password|access.token|private.key|api.key|\.env\b|\.ssh\b/i,
    ],
    ['Network contact', /https?:\/\/|\bfetch\(|\brequests\.|Invoke-WebRequest|\bcurl\b/i],
    [
      'Process or code execution',
      /\b(?:powershell|pwsh|exec|eval|subprocess|child_process|start-process|invoke-expression)\b/i,
    ],
    ['Obfuscated or encoded content', /base64|encodedcommand|[A-Za-z0-9+/]{140,}/i],
    [
      'File deletion or persistence',
      /\b(?:rm\s+-|Remove-Item|unlink|rmtree|autorun|schtasks|reg add|startup folder)/i,
    ],
  ]
  const lines = text.split(/\r?\n/),
    flags = []
  for (const [topic, re] of checks) {
    const at = []
    for (let n = 0; n < lines.length && at.length < 20; n++) if (re.test(lines[n])) at.push(n + 1)
    if (at.length) flags.push({ topic, lines: at })
  }
  return {
    flags,
    note: 'Static indicators from one file. Review dependencies and permissions separately. This does not certify that a skill is safe.',
  }
}
// `stored` is the place of an attached file, see attachment-context.cjs.
async function inspect(folder, name, file, page = 1, signal, stored = '') {
  const p = stored || localPath(folder, file, name)
  if (!Number.isSafeInteger(page) || page < 1 || page > 5000)
    throw Error('Use a positive page or section number.')
  if (name === 'review_skill') return review(fs.readFileSync(p, 'utf8'))
  if (name === 'check_python')
    return new Promise((resolve, reject) => {
      const app = path.join(rt, 'python', 'ruff.exe')
      const task = execFile(
        app,
        ['check', '--no-cache', '--isolated', '--output-format=concise', '--', p],
        {
          cwd: __dirname,
          env: environment(),
          windowsHide: true,
          signal,
          timeout: 20000,
          maxBuffer: 512 * 1024,
        },
        (e, out) => {
          workers.delete(task)
          if (e && e.code !== 1) return reject(Error('Could not check this source file.'))
          resolve({
            passed: !e,
            findings: out
              .split(folder + path.sep)
              .join('')
              .slice(0, 4800),
            truncated: out.length > 4800,
            note: 'Ruff static checks only. No project code ran.',
          })
        },
      )
      workers.add(task)
    })
  const action = { read_document: 'document', inspect_table: 'table', transcribe_audio: 'audio' }[name]
  const r = await python({ action, file: p, page }, signal)
  if (name === 'transcribe_audio') {
    const offset = (page - 1) * 6800
    r.sections = Math.ceil(r.text.length / 6800)
    r.section = page
    r.text = r.text.slice(offset, offset + 6800)
  }
  return r
}
async function hybrid(db, query, lexical, stats) {
  const candidates = db
    .prepare(
      "SELECT file,kind,a,b,body FROM chunks WHERE kind!='map' ORDER BY rowid DESC LIMIT 600",
    )
    .all()
  if (!candidates.length) return lexical
  stats.partialMeaning = candidates.length > 384
  const key = (r) => JSON.stringify([r.file, r.kind, r.a, r.b, r.body])
  const rows = [...new Map([...lexical, ...candidates].map((r) => [key(r), r])).values()].slice(0, 384)
  const scores = await python({
    action: 'rank',
    query: query.slice(0, 320),
    rows: rows.map((r) => r.body.slice(0, 1200)),
  })
  if (!Array.isArray(scores) || scores.length !== rows.length) throw Error('Search unavailable.')
  const order = scores
    .map((_, i) => i)
    .sort((a, b) => scores[b] - scores[a])
    .filter((i) => scores[i] >= 0.18)
  const q = query.trim().toLowerCase()
  const rank = (i) =>
    (rows[i].body.toLowerCase().includes(q) || rows[i].file.toLowerCase().includes(q) ? 10 : 0) +
    (i < lexical.length ? 0.3 / (i + 1) : 0) +
    (order.includes(i) ? 1 / (order.indexOf(i) + 1) : 0)
  stats.semantic = rows.length
  return rows
    .map((_, i) => i)
    .filter((i) => i < lexical.length || order.includes(i))
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 20)
    .map((i) => rows[i])
}
module.exports = { environment, localPath, python, stop, inspect, review, hybrid, extensions }
