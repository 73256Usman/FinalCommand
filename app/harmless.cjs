'use strict'
// Ask mode asks before something is changed, sent or read outside the open project.
// Looking at the project's own files and calculating is no such thing, so nobody is asked for it.
// Everything here says "harmless" only for what it knows. Whatever it does not know is asked for, as before.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const python = path.join(__dirname, '..', 'runtime', 'python')

// Keys and passwords are shown to nobody without asking, wherever they lie.
const SECRET = /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)[^\\/]*|[^\\/]*\.(?:pem|key|pfx|p12|kdbx|ppk|jks|keystore)|[^\\/]*(?:password|passwd|credential|secret)[^\\/]*|\.(?:ssh|aws|gnupg|azure|kube)(?:[\\/][^\\/]*)*)$/i
const low = (p) => p.toLowerCase()
const inside = (file, top) => low(file) === low(top) || low(file).startsWith(low(top).replace(/\\$/, '') + '\\')
// The real place of a file, also when a link in the project leads somewhere else.
function real(file) {
  let rest = [], p = path.resolve(file)
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(p), ...rest)
    } catch {
      const up = path.dirname(p)
      if (up === p) return path.join(p, ...rest)
      rest.unshift(path.basename(p))
      p = up
    }
  }
}
// What the person attached, and what they pasted when it was long, see long-request.cjs.
const GIVEN = ['attachments', path.join('temp', 'requests')]
// A whole drive or the folder of a person is no project. There every read is asked for.
function project(folder) {
  if (!folder || !path.isAbsolute(folder)) return ''
  const top = real(folder), home = real(os.homedir())
  return path.dirname(top) === top || inside(home, top) || inside(home, path.dirname(top)) && low(home) === low(path.dirname(top)) && /^(?:appdata|\.\w+)$/i.test(path.basename(top)) ? '' : top
}
function mine(file, folder) {
  const top = project(folder), text = String(file ?? '').trim().replace(/^["']|["']$/g, '')
  if (!top || /^[\\/]{2}|[\x00-\x1f]|^~|^file:/i.test(text)) return false
  // Places inside a file, and a second colon would name a hidden stream of it.
  if (/:/.test(text.replace(/^[a-z]:(?=[\\/])/i, ''))) return false
  const fixed = text.split(/[*?[{]/)[0], whole = fixed === text ? text : fixed.slice(0, Math.max(fixed.lastIndexOf('/'), fixed.lastIndexOf('\\')) + 1)
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(text.slice(whole.length))) return false
  const place = real(path.resolve(folder, whole || '.'))
  if (SECRET.test(place) || SECRET.test(text)) return false
  return inside(place, top) || (process.env.DSH_HOME ? GIVEN.some((d) => inside(place, real(path.join(process.env.DSH_HOME, d)))) : false)
}

// ---- Tools that only read ----
const READS = new Set('read read_image grep glob present inspect_table read_document project_lookup capture_summary code_symbols compare_sources data_profile dependency_review file_identity inventory_summary log_profile ocr_page repo_map review_skill bandit_review'.split(' '))
const PLACE = /path|file|folder|dir|root|source|^(?:left|right|before|after|a|b|cwd|name)s?$/i
function reads(name, args, folder) {
  if (!project(folder)) return false
  if (name === 'doc_analytics' && String(args?.action).trim() === 'extract_doc') return !args.outputPath && !!args.file && String(args.file).split('|').every((f) => mine(f, folder))
  if (!READS.has(name)) return false
  const fine = (v, key) =>
    Array.isArray(v) ? v.every((x) => fine(x, key))
    : v && typeof v === 'object' ? Object.entries(v).every(([k, x]) => fine(x, k))
    : typeof v !== 'string' || !v ? true
    : PLACE.test(key) ? mine(v, folder)
    : name === 'glob' && key === 'pattern' ? mine(v, folder)
    : !/^(?:[a-z]:[\\/]|[\\/]{2}|~[\\/])/i.test(v.trim())
  return Object.entries(args || {}).every(([k, v]) => fine(v, k))
}
// A search in the web sends only the words of the search. Pages that are opened by address stay a question.
const searches = (name, a) => name === 'research_web' && /^(?:web_search|arxiv_search|wiki_summary)$/.test(String(a?.action).trim()) && !a.url && !a.path && String(a.query || '').length <= 200
// Git may only look, and only where the repository itself does not bring programs along.
const looks = (name, a, folder) => name === 'git_ops' && /^(?:status|diff|log)$/.test(String(a?.action).trim().toLowerCase()) && !!repository(a, folder)
// The folder in which Git works, or nothing when a repository there or above could start a program.
function repository(a, folder) {
  for (const k of ['folder', 'cwd', 'dir', 'file', 'file_path', 'path']) if (a[k] && !mine(a[k], folder)) return ''
  if (/^-/.test(String(a.ref || '').trim()) || a.dest || !project(folder)) return ''
  const given = a.folder || a.cwd || a.dir
  // Without a folder the tool takes the only repository below the project.
  const below = given || fs.existsSync(path.join(folder, '.git')) ? [] : require('./dev-workbench.cjs').repositories(folder)
  const at = path.resolve(folder, String(given || (below.length === 1 ? below[0] : '.')))
  try {
    const text = fs.readFileSync(path.join(at, '.git', 'config'), 'utf8')
    return /fsmonitor|\[\s*(?:filter|diff|gpg|include|alias)|textconv|external|program|hookspath|showsignature|pager|worktree/i.test(text) ? '' : at
  } catch {
    // No repository here or above: Git only says so.
    for (let dir = at; ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, '.git')) || (fs.existsSync(path.join(dir, 'HEAD')) && fs.existsSync(path.join(dir, 'objects')))) return ''
      if (path.dirname(dir) === dir) return at
    }
  }
}

// ---- Commands ----
const LOOK = new Set('get-childitem gci ls dir get-content gc cat type select-string sls get-item gi test-path resolve-path measure-object measure select-object select sort-object sort group-object group format-table ft format-list fl format-wide fw get-date get-location gl pwd write-output echo get-filehash out-string import-csv convertfrom-csv convertto-csv convertfrom-json convertto-json compare-object compare diff get-unique'.split(' '))
// more judges a command that does something else than look, for Auto.
function looksOnly(command, folder, more) {
  const text = String(command || '').trim()
  if (!text || text.length > 1500 || !project(folder)) return false
  // PowerShell takes typographic quotes and dashes for plain ones, so they could end a quoted word and start another command.
  if (/[\x7f-\x9f\u2010-\u201f\ufeff]/.test(text)) return false
  // Values in quotes are looked at as one word. Everything that could start something else is not taken.
  const words = [[]]
  let rest = text.replace(/\)\.(?:Count|Length)\b/gi, ')')
  while (rest) {
    let m
    if ((m = /^\s*(?:[|;]|\r?\n)\s*/.exec(rest))) words.push([])
    else if ((m = /^[ \t(),]+/.exec(rest))) { if (m[0].includes('(')) words.push([]) }
    else if ((m = /^'((?:[^'\r\n]|'')*)'/.exec(rest) || /^"([^"$`\r\n]*)"/.exec(rest))) words.at(-1).push({ text: m[1], quoted: true })
    else if ((m = /^[^\s|;(),'"`$&<>{}@[\]%#]+/.exec(rest))) words.at(-1).push({ text: m[0] })
    else return false
    rest = rest.slice(m[0].length)
  }
  let pattern = false
  return words.every((w) => {
    if (!w.length) return true
    const first = w[0]
    // After a closed bracket the words belong to the command before it.
    if (first.quoted) return false
    if (more?.(w)) return true
    if (!LOOK.has(low(first.text))) return /^-[a-z]+$/i.test(first.text) ? w.every(fine) : false
    pattern = /^(?:select-string|sls)$/i.test(first.text)
    return w.slice(1).every(fine)
  })
  function fine(x, i, all) {
    if (!x.quoted && /^-(?:computername|credential|stream|asjob|encoding:|outvariable|pipelinevariable|ov|pv)/i.test(x.text)) return false
    if (/^-[a-z]+$/i.test(x.text) && !x.quoted) return true
    const before = all[i - 1]
    if (pattern && (i === 0 || /^-pattern$/i.test(before?.text || ''))) return !SECRET.test(x.text)
    return mine(x.text, folder)
  }
}

// ---- Scripts ----
// Python itself reads the script first: only calculating and reading, nothing that writes, sends or starts something.
// While it runs, fc_quiet.py stops whatever was not visible in the text. Such a script is asked for the next time.
const refused = new Set()
const mark = (code, args) => crypto.createHash('sha256').update(String(code) + '\0' + JSON.stringify(args || [])).digest('hex')
// "harmless" runs in Ask as well, "writes" makes or changes files of the project and runs only in Auto. Everything else is asked for.
function kind(args, folder) {
  if (!project(folder)) return 'ask'
  let code = args.code || args.script || args.source
  const file = args.file || args.file_path || args.path
  if (args.cwd && !mine(args.cwd, folder)) return 'ask'
  if (!code && file) {
    if (!mine(file, folder)) return 'ask'
    try { code = fs.readFileSync(path.resolve(folder, file), 'utf8') } catch { return 'ask' }
  }
  if (typeof code !== 'string' || !code.trim() || code.length > 200000 || refused.has(mark(code, args.args))) return 'ask'
  const r = spawnSync(path.join(python, 'python.exe'), ['-I', '-S', '-B', path.join(python, 'fc_quiet.py')], { input: code, encoding: 'utf8', windowsHide: true, timeout: 5000 })
  return String(r.stdout || '').trim() || 'ask'
}
const script = (args, folder) => kind(args, folder) === 'harmless'
const refuse = (code, args) => { if (refused.size > 500) refused.clear(); refused.add(mark(code, args)) }

// Which calls run without a question. The tool itself has to know it, so that the guard is on.
const silent = new WeakSet(), writing = new WeakSet()
// Chats in which the guard has just stopped a script. A small model changes it and tries again, so the next one is shown to the person.
const stopped = new Set()
// A command counts names from its own folder, and that has to be the project.
const atHome = (args, folder) => !args?.workdir || low(path.resolve(folder, String(args.workdir))) === low(path.resolve(folder))
const quiet = (name, args, folder) => reads(name, args, folder) || searches(name, args) || looks(name, args, folder) || ((name === 'pwsh' || name === 'bash') && atHome(args, folder) && looksOnly(args?.command, folder))
module.exports = { quiet, silent, writing, stopped, script, kind, repository, atHome, real, refuse, mine, looksOnly, project, SECRET, GIVEN }
