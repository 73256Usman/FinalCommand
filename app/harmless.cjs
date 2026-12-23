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
  return inside(place, top) || (process.env.DSH_HOME ? inside(place, real(path.join(process.env.DSH_HOME, 'attachments'))) : false)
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
function looks(name, a, folder) {
  if (name !== 'git_ops' || !/^(?:status|diff|log)$/.test(String(a?.action).trim().toLowerCase())) return false
  for (const k of ['folder', 'cwd', 'dir', 'file', 'file_path', 'path']) if (a[k] && !mine(a[k], folder)) return false
  if (/^-/.test(String(a.ref || '').trim()) || a.dest || !project(folder)) return false
  const at = path.resolve(folder, String(a.folder || a.cwd || a.dir || '.'))
  try {
    const text = fs.readFileSync(path.join(at, '.git', 'config'), 'utf8')
    return !/fsmonitor|\[\s*(?:filter|diff|gpg|include|alias)|textconv|external|program|hookspath|showsignature|pager|worktree/i.test(text)
  } catch {
    // No repository here or above: Git only says so.
    for (let dir = at; ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, '.git')) || (fs.existsSync(path.join(dir, 'HEAD')) && fs.existsSync(path.join(dir, 'objects')))) return false
      if (path.dirname(dir) === dir) return true
    }
  }
}

// ---- Commands ----
const LOOK = new Set('get-childitem gci ls dir get-content gc cat type select-string sls get-item gi test-path resolve-path measure-object measure select-object select sort-object sort group-object group format-table ft format-list fl format-wide fw get-date get-location gl pwd write-output echo get-filehash out-string import-csv convertfrom-csv convertto-csv convertfrom-json convertto-json compare-object compare diff get-unique'.split(' '))
// These open or list what they are given. Only a name that stands in the command itself is known to lie inside the project.
const OPENS = new Set('get-childitem gci ls dir get-content gc cat type get-item gi test-path resolve-path get-filehash import-csv select-string sls'.split(' '))
// These hand on files of the project themselves, and these hand on unchanged what they were given.
const LISTS = new Set('get-childitem gci ls dir get-item gi resolve-path get-location gl pwd'.split(' ')), KEEPS = new Set('sort-object sort get-unique'.split(' '))
// Parameters that reach beyond the files named in the command. PowerShell takes every shorter form of a name, too.
const BEYOND = 'computername credential stream asjob outvariable pipelinevariable'.split(' ')
function looksOnly(command, folder) {
  let rest = String(command || '').trim()
  if (!rest || rest.length > 1500 || !project(folder)) return false
  // Values in quotes are looked at as one word. Everything that could start something else is not taken.
  // A line is a list of commands, each a chain of steps joined by "|". Brackets hold a line of their own.
  const read = (inner) => {
    const line = [[[]]]
    for (;;) {
      let m
      if (!rest || rest[0] === ')') return !rest === !!inner ? null : line
      if (rest[0] === '(') {
        rest = rest.slice(1)
        const group = read(true)
        // What stands right behind the bracket is taken out of its result: .Count, .Name. A call there is no look.
        m = group && /^\)((?:\.[A-Za-z_]\w*)*)/.exec(rest)
        if (!m || rest[m[0].length] === '(') return null
        line.at(-1).at(-1).push({ group, part: m[1] })
      }
      else if ((m = /^\s*(?:;|\r?\n)\s*/.exec(rest))) line.push([[]])
      else if ((m = /^\s*\|\s*/.exec(rest))) line.at(-1).push([])
      else if ((m = /^'((?:[^'\r\n]|'')*)'/.exec(rest) || /^"([^"$`\r\n]*)"/.exec(rest))) line.at(-1).at(-1).push({ text: m[1], quoted: true })
      // PowerShell reads the long dashes of a text program as the start of a parameter, too.
      else if ((m = /^[^\s|;(),'"`$&<>{}@[\]%#]+/.exec(rest))) line.at(-1).at(-1).push({ text: m[0].replace(/^[\u2013-\u2015]/, '-') })
      else if (!(m = /^[ \t,]+/.exec(rest))) return null
      rest = rest.slice(m[0].length)
    }
  }
  const line = read(false)
  // What a chain hands on at its end: 'files' are files of the project themselves, 'made' is anything that came out of
  // what stands in files. A step that opens what it is given takes only the first.
  const chain = (steps) => steps.reduce((fed, w) => fed && step(w, fed), 'none')
  const inner = (x) => { const got = x.group.length === 1 && chain(x.group[0]); return got && (x.part ? 'made' : got) }
  function step(w, fed) {
    if (!w.length) return fed
    const first = w[0], name = low(first.text || '')
    if (first.group) return w.length === 1 && fed === 'none' && inner(first)
    if (first.quoted) return false
    if (!LOOK.has(name)) return /^-[a-z]+$/i.test(first.text) && w.every((x, i) => !x.group && fine(x, i, w)) && 'made'
    const opens = OPENS.has(name), pattern = name === 'select-string' || name === 'sls'
    // Lines of text that are searched are no places. Everything else that is piped into such a step would be opened.
    if (opens && !pattern && fed !== 'none' && fed !== 'files') return false
    const said = w.slice(1)
    if (!said.every((x, i) => (x.group ? (opens ? inner(x) === 'files' : inner(x)) : fine(x, i, said, pattern)))) return false
    if (LISTS.has(name)) return 'files'
    const same = KEEPS.has(name) || (/^select(?:-object)?$/.test(name) && said.every((x) => !x.group && !x.quoted && /^(?:-(?:first|last|skip|skiplast|unique|index)|\d+)$/i.test(x.text)))
    return same && fed !== 'none' ? fed : 'made'
  }
  return !!line && line.every((steps) => chain(steps))
  function fine(x, i, all, pattern) {
    if (!x.quoted && /^-[a-z]/i.test(x.text)) {
      const name = low(x.text.slice(1))
      // "-Path:..\x" would hide a place from the look at the words.
      return /^[a-z]+$/.test(name) && !/^(?:ov|pv)/.test(name) && !BEYOND.some((b) => b.startsWith(name) || name.startsWith(b))
    }
    if (pattern && (i === 0 || /^-pattern$/i.test(all[i - 1]?.text || ''))) return !SECRET.test(x.text)
    // A star in the place of a folder also takes the folders that are links to somewhere else.
    const star = /^((?:.*[\\/])?)[^\\/]*[*?][^\\/]*[\\/]/.exec(x.text)
    try { if (star && fs.readdirSync(path.resolve(folder, star[1] || '.'), { withFileTypes: true }).some((d) => d.isSymbolicLink())) return false } catch { return false }
    return mine(x.text, folder)
  }
}

// ---- Scripts ----
// Python itself reads the script first: only calculating and reading, nothing that writes, sends or starts something.
// While it runs, fc_quiet.py stops whatever was not visible in the text. Such a script is asked for the next time.
const refused = new Set()
const mark = (code, args) => crypto.createHash('sha256').update(String(code) + '\0' + JSON.stringify(args || [])).digest('hex')
function script(args, folder) {
  if (!project(folder)) return false
  let code = args.code || args.script || args.source
  const file = args.file || args.file_path || args.path
  if (args.cwd && !mine(args.cwd, folder)) return false
  if (!code && file) {
    if (!mine(file, folder)) return false
    try { code = fs.readFileSync(path.resolve(folder, file), 'utf8') } catch { return false }
  }
  if (typeof code !== 'string' || !code.trim() || code.length > 200000 || refused.has(mark(code, args.args))) return false
  const r = spawnSync(path.join(python, 'python.exe'), ['-I', '-S', '-B', path.join(python, 'fc_quiet.py')], { input: code, encoding: 'utf8', windowsHide: true, timeout: 5000 })
  return String(r.stdout || '').trim() === 'harmless'
}
const refuse = (code, args) => { if (refused.size > 500) refused.clear(); refused.add(mark(code, args)) }

// Which calls run without a question. The tool itself has to know it, so that the guard is on.
const silent = new WeakSet()
const quiet = (name, args, folder) => reads(name, args, folder) || searches(name, args) || looks(name, args, folder) || ((name === 'pwsh' || name === 'bash') && looksOnly(args?.command, folder))
module.exports = { quiet, silent, script, refuse, mine, looksOnly, project, SECRET }
