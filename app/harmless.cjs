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
// Long results that the app itself has put aside, see spillText in turn-journal.cjs and the package dsh-spill-local. The chat names such a file where it leaves something out, and a
// part of that name is a number that nobody can guess. So who names one was given it, and reads there only what was meant for this chat. The folders stay closed: other chats have theirs in them.
const KEPT = String.raw`(?:spill[\\/]+[\w-]+-[\da-f]{12}\.txt|dsh-spill-[a-z\d]{6}[\\/]+session-[\da-f]{12}[\\/]+[\da-f]{12}-[\w.~-]+)`, WHOLE = new RegExp(`^${KEPT}$`, 'i')
const aside = () => process.env.DSH_HOME && real(path.join(process.env.DSH_HOME, 'temp'))
const kept = (place) => { const top = aside(); return !!top && WHOLE.test(path.relative(top, place)) }
// The same files in the text of a script. Its guard takes no other place there.
const keptIn = (code) => (process.env.DSH_HOME ? [...new Set(String(code).match(new RegExp(KEPT, 'gi')) || [])].map((f) => real(path.join(process.env.DSH_HOME, 'temp', ...f.split(/[\\/]+/)))).filter(kept) : [])
// Files outside the project that the person let this chat read. A script that only calculates may read the same ones.
const shown = new Map()
const show = (chat, file) => { const all = shown.get(chat) || new Set(); shown.set(chat, all.add(real(file))) }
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
  // Windows drops dots and spaces at the end of a name, so ".env." is the same file there.
  if (SECRET.test(place) || SECRET.test(text) || SECRET.test(text.replace(/[. ]+(?=[\\/]|$)/g, ''))) return false
  return inside(place, top) || (process.env.DSH_HOME ? GIVEN.some((d) => inside(place, real(path.join(process.env.DSH_HOME, d)))) || (fixed === text && kept(place)) : false)
}

// ---- Tools that only read ----
const READS = new Set('read read_image grep glob present inspect_table read_document project_lookup capture_summary code_symbols compare_sources data_profile dependency_review file_identity inventory_summary log_profile ocr_page repo_map review_skill bandit_review'.split(' '))
const PLACE = /path|file|folder|dir|root|source|^(?:left|right|before|after|a|b|cwd|name)s?$/i
const compares = (a, folder, ...more) => [a.file, a.other].every((f) => typeof f === 'string' && f.trim() && !f.includes('|') && mine(f, folder)) && Object.keys(a).every((k) => ['action', 'file', 'other', ...more].includes(k) || a[k] === undefined || a[k] === null || a[k] === '')
function reads(name, args, folder, known = READS) {
  if (!project(folder)) return false
  if (name === 'doc_analytics' && String(args?.action).trim() === 'extract_doc') return !args.outputPath && !!args.file && String(args.file).split('|').every((f) => mine(f, folder))
  // Which fields a PDF form has. Without a result and without values nothing is written.
  if (name === 'doc_analytics' && String(args?.action).trim() === 'change_pdf') return String(args.change).trim() === 'fill_form' && !!args.file && mine(args.file, folder) && Object.keys(args).every((k) => ['action', 'change', 'file'].includes(k) || args[k] === undefined || args[k] === null || args[k] === '')
  // What differs between two files of the project. Without a page nothing is written.
  if (name === 'doc_analytics' && String(args?.action).trim() === 'compare_files') return compares(args, folder)
  if (!known.has(name)) return false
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
    fs.readFileSync(path.join(at, '.git', 'config'))
    return require('./git-runtime.cjs').plain(at) ? at : ''
  } catch {
    // No repository here or above: Git only says so.
    for (let dir = at; ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, '.git')) || (fs.existsSync(path.join(dir, 'HEAD')) && fs.existsSync(path.join(dir, 'objects')))) return ''
      if (path.dirname(dir) === dir) return at
    }
  }
}

// ---- Files that a command names without writing them out ----
// A star stands for files, and a listing hands files on. When the next step shows what is in them, none of them may be a key.
// shortcut: every file that a star could mean counts, not only those that PowerShell would take, so a question too many comes. Read the star as PowerShell does when that gets in the way.
const STAR = /[*?[{]/, ending = (leaf) => /^\*\.(\w+)$/.exec(leaf)?.[1].toLowerCase()
// Is a key among what lies in this folder, or a link that leads elsewhere? ends takes only names with such an ending, levels says how many folders deep.
// shortcut: more than 20000 files are not looked at and the question comes, raise it when large projects are asked too often.
function keyed(top, ends, levels, left = { n: 20000 }) {
  let all
  try { all = fs.readdirSync(top, { withFileTypes: true }) } catch { return true }
  return all.some((e) => {
    const at = path.join(top, e.name), dot = e.name.lastIndexOf('.')
    // Windows takes "a.csvx" for "*.csv" as well. A folder with such a name is listed whole, and a listing that goes deep follows a link.
    const fits = !ends || (dot >= 0 && ends.some((end) => low(e.name.slice(dot + 1)).startsWith(end)))
    if (--left.n < 0 || (e.isSymbolicLink() && (fits || levels > 1)) || (fits && (SECRET.test(at) || (!!ends && e.isDirectory())))) return true
    return levels > 1 && e.isDirectory() && keyed(at, ends, levels - 1, left)
  })
}
// A word with a star: the folder up to the star, the ending that its last part asks for, and how many folders the rest spans.
function starred(text, folder) {
  const fixed = text.split(STAR)[0], cut = Math.max(fixed.lastIndexOf('/'), fixed.lastIndexOf('\\')) + 1, rest = text.slice(cut).split(/[\\/]+/), end = ending(rest.at(-1))
  return [real(path.resolve(folder, text.slice(0, cut) || '.')), end && [end], rest.length]
}
// Can this word stand for a key?
const covers = (text, folder) => STAR.test(text) && keyed(...starred(text, folder))
// What the parameters of a listing take: a place, a pattern for names, another value, or nothing. A short form counts when everything it can mean takes the same.
const TAKES = { place: 'path literalpath lp pspath', like: 'filter include', value: 'exclude depth attributes erroraction ea warningaction wa informationaction infa', none: 'recurse s force name file af directory ad d hidden ah h readonly ar system as followsymlink relative verbose debug' }
const takes = (name) => { const kinds = Object.keys(TAKES).filter((k) => TAKES[k].split(' ').some((n) => n.startsWith(name))); return kinds.length === 1 ? kinds[0] : '' }
// Can a listing hand on a key? said are its words, and fed says whether something is piped into it. only is the one ending that the next step lets through.
function lists(name, said, fed, folder, only) {
  // Only these list what lies in a folder. The others hand on what they are given.
  const inside = /^(?:get-childitem|gci|ls|dir)$/.test(name), places = [], likes = []
  let kind = 'none', first = true, named = false, deep = false, wide = inside && fed !== 'none'
  for (const x of said) {
    if (x.group) wide = true
    else if (!x.quoted && /^-[a-z]/i.test(x.text)) {
      const short = low(x.text.slice(1))
      kind = takes(short)
      first = true
      deep = deep || (inside && /^[rsd]/.test(short))
      wide = wide || !kind
    } else {
      // Behind the value of a parameter a second value can follow, or a place. Such a word is taken for both.
      if (kind === 'like') likes.push(ending(x.text))
      if (kind === 'none' || kind === 'place' || !first) places.push(x.text)
      named = named || kind === 'none' || kind === 'place'
      first = false
    }
  }
  // A listing of what was piped in, or one that is not understood, can reach everything below the project.
  if (wide) return keyed(real(folder), undefined, Infinity)
  const like = only || (likes.length && likes.every(Boolean) ? likes : undefined)
  if (inside && !named) places.push('.')
  return places.some((text) => {
    const [at, ends, levels] = STAR.test(text) ? starred(text, folder) : [real(path.resolve(folder, text)), undefined, 0]
    // A folder that a star finds is listed as well, so that reaches one folder deeper.
    if (levels) return keyed(at, only || ends || like, deep ? Infinity : levels + (inside && !ends ? 1 : 0))
    return inside && !!fs.statSync(at, { throwIfNoEntry: false })?.isDirectory() && keyed(at, like, deep ? Infinity : 1)
  })
}

// ---- Commands ----
const LOOK = new Set('get-childitem gci ls dir get-content gc cat type select-string sls get-item gi test-path resolve-path measure-object measure select-object select sort-object sort group-object group format-table ft format-list fl format-wide fw get-date get-location gl pwd write-output echo get-filehash out-string import-csv convertfrom-csv convertto-csv convertfrom-json convertto-json compare-object compare diff get-unique'.split(' '))
// These open or list what they are given. Only a name that stands in the command itself is known to lie inside the project.
const OPENS = new Set('get-childitem gci ls dir get-content gc cat type get-item gi test-path resolve-path get-filehash import-csv select-string sls'.split(' '))
// These show what is in the files. A listing may be handed to the others, also when a key is in it: they show its name at most.
const SHOWS = new Set('get-content gc cat type select-string sls import-csv'.split(' '))
// These hand on files of the project themselves, and these hand on unchanged what they were given.
const LISTS = new Set('get-childitem gci ls dir get-item gi resolve-path get-location gl pwd'.split(' ')), KEEPS = new Set('sort-object sort get-unique'.split(' '))
// Does every part of this command only show something? Rough on purpose: only to tell whether the state of the files may be another one now.
const glances = (command) => !/(?:^|[^-=\d])>{1,2}(?!\s*(?:\$null|&\d))/.test(String(command || '')) && String(command || '').split(/[;|&(){}\r\n]+/).map((x) => /^\s*([\w.-]+)/.exec(x)?.[1].toLowerCase()).filter(Boolean).every((x) => LOOK.has(x) || /^(?:cd|set-location|start-sleep|sleep|where-object|where|foreach-object|foreach|if|else|echo|findstr|grep|head|tail)$/.test(x))
// Parameters that reach beyond the files named in the command. PowerShell takes every shorter form of a name, too.
const BEYOND = 'computername credential stream asjob outvariable pipelinevariable'.split(' ')
// more judges a command that does something else than look, for Auto. With it, a few more ways of looking are understood as well:
// "&&" between two commands, errors that are thrown away, and a comparison in curly brackets that only names a property.
const VALUE = String.raw`(?:'(?:[^'\r\n]|'')*'|"[^"$\`\r\n]*"|-?\d+(?:\.\d+)?(?:[KMGT]B)?|\$(?:true|false|null))`, PROPERTY = String.raw`\$(?:_|PSItem)(?:\.[A-Za-z]\w*)*(?![\w.(\[:])`
const TEST = String.raw`(?:(?:!|-not\s)\s*)?${PROPERTY}(?:\s+-[ci]?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains)\s+${VALUE})?`
const BLOCK = RegExp(String.raw`^\{\s*(${TEST}(?:\s+-(?:and|or)\s+${TEST})*)\s*\}(?=\s|[|;)]|$)`, 'i')
const WHERE = /^(?:where-object|where|\?)$/, EACH = /^(?:foreach-object|foreach|%)$/
// "Where-Object { $_.Name -like '*.csv' -and -not $_.PSIsContainer }" and "where Extension -eq .csv": the one ending that comes through, or undefined.
// Each test is read as a whole, so that what stands in quotes cannot pass for one. With "-or" anything may come through.
const ONE = RegExp(String.raw`^\s*(${TEST})(?:\s+-and\s+(?=\S)|\s*$)`, 'i')
function narrowed(w) {
  const tests = []
  if (w[1].block) for (let rest = w[1].block, m; rest; rest = rest.slice(m[0].length)) { if (!(m = ONE.exec(rest))) return; tests.push(/^\$(?:_|PSItem)\.(\w+)\s+(-\w+)\s+(.*)$/is.exec(m[1])?.slice(1)) }
  else if (w.length === 4) tests.push([w[1].text, w[2].text, w[3].text])
  for (const [what, how, value] of tests.filter(Boolean)) {
    const by = low(how).replace(/^-[ci](?=like|eq|match)/, '-'), said = value.replace(/^(['"])(.*)\1$/s, '$2')
    const end = low(what) === 'name' ? (by === '-like' ? /^\*\.(\w+)$/ : by === '-match' ? /^\\\.(\w+)\$$/ : null) : low(what) === 'extension' && /^-(?:eq|like)$/.test(by) ? /^\.(\w+)$/ : null
    const found = end?.exec(said)?.[1]
    if (found) return [low(found)]
  }
}
function looksOnly(command, folder, more) {
  let rest = String(command || '').trim()
  if (!rest || rest.length > 1500 || !project(folder)) return false
  // PowerShell takes typographic quotes and dashes for plain ones, so they could end a quoted word and start another command.
  if (/[\x7f-\x9f\u2010-\u201f\ufeff]/.test(rest)) return false
  // Values in quotes are looked at as one word. Everything that could start something else is not taken.
  // A line is a list of commands, each a chain of steps joined by "|". Brackets hold a line of their own.
  const read = (inner) => {
    const line = [[[]]]
    // How much was left behind the last word. PowerShell joins a word with a quoted piece that touches it: .e''nv is .env.
    let end = -1
    for (;;) {
      let m, word = false
      if (!rest || rest[0] === ')') return !rest === !!inner ? null : line
      if (rest[0] === '(') {
        rest = rest.slice(1)
        const group = read(true)
        // What stands right behind the bracket is taken out of its result: .Count, .Name. A call there is no look.
        m = group && /^\)((?:\.[A-Za-z_]\w*)*)/.exec(rest)
        if (!m || rest[m[0].length] === '(') return null
        line.at(-1).at(-1).push({ group, part: m[1] })
      }
      else if ((m = /^\s*(?:;|\r?\n)\s*/.exec(rest) || (more && /^\s*&&\s*/.exec(rest)))) line.push([[]])
      else if (more && (m = /^\s+2>(?:&1|\s*\$null)(?=\s|[|;)]|$)/i.exec(rest))) {}
      else if (more && (m = BLOCK.exec(rest))) line.at(-1).at(-1).push({ block: m[1] })
      // "%" is a name only where a command begins.
      else if (more && !line.at(-1).at(-1).length && (m = /^%(?=\s*\{)/.exec(rest))) line.at(-1).at(-1).push({ text: '%' })
      else if ((m = /^\s*\|\s*/.exec(rest))) line.at(-1).push([])
      else if ((m = /^'((?:[^'\r\n]|'')*)'/.exec(rest) || /^"([^"$`\r\n]*)"/.exec(rest))) word = !!line.at(-1).at(-1).push({ text: m[1], quoted: true })
      // PowerShell reads the long dashes of a text program as the start of a parameter, too.
      else if ((m = /^[^\s|;(),'"`$&<>{}@[\]%#]+/.exec(rest))) word = !!line.at(-1).at(-1).push({ text: m[0].replace(/^[\u2013-\u2015]/, '-') })
      else if (!(m = /^[ \t,]+/.exec(rest))) return null
      if (word && rest.length === end) return null
      rest = rest.slice(m[0].length)
      end = word ? rest.length : -1
    }
  }
  const line = read(false)
  // What a chain hands on at its end: 'files' are files of the project themselves, 'keys' are such files when a key can be among
  // them, 'made' is anything that came out of what stands in files. A step that opens what it is given takes only the first two,
  // and one that shows what is in them only the first.
  const content = (l) => l.some((steps) => steps.some((w) => w.some((x, i) => (x.group ? content(x.group) : !i && SHOWS.has(low(x.text || ''))))))
  // Only a command that shows what is in files has to know which files a listing finds.
  const shown = !!line && content(line)
  const chain = (steps) => {
    // The listing that the files come from, as long as the steps behind it hand them on unchanged.
    let from = null
    return steps.reduce((fed, w) => {
      const got = fed && step(w, fed), name = low(w[0]?.text || '')
      if (!w.length) return got
      if (got !== 'keys' || LISTS.has(name)) from = got === 'keys' && fed === 'none' ? [name, w.slice(1)] : null
      // Only files with one ending go on from here. When none of those is a key, the next step may show what is in them.
      const only = from && fed === 'keys' && WHERE.test(name) && narrowed(w)
      return only && !lists(...from, 'none', folder, only) ? 'files' : got
    }, 'none')
  }
  const inner = (x) => { const got = x.group.length === 1 && chain(x.group[0]); return got && (x.part ? 'made' : got) }
  function step(w, fed) {
    if (!w.length) return fed
    const first = w[0], name = low(first.text || '')
    if (first.group) return w.length === 1 && fed === 'none' && inner(first)
    if (first.quoted) return false
    // For Auto: a command of its own that makes something. Nothing is piped into it, and every word stands there as it is.
    if (more && fed === 'none' && w.every((x) => !x.group && !x.block) && more(w)) return 'made'
    // What is compared or shown here is a property of what came in. "Where-Object" hands the same files on.
    if (more && fed !== 'none' && (WHERE.test(name) || EACH.test(name)) && w.length === 2 && w[1].block) return WHERE.test(name) ? fed : /^\$(?:_|PSItem)[\w.]*$/i.test(w[1].block) && 'made'
    if (more && fed !== 'none' && WHERE.test(name) && /^[A-Za-z]\w*$/.test(w[1]?.text || '') && !w[1].quoted && (w.length === 2 || (w.length === 4 && /^-[ci]?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch)$/i.test(w[2].text || '') && w[3].text !== undefined && (w[3].quoted || !/^-[a-z]/i.test(w[3].text))))) return fed
    if (w.some((x) => x.block)) return false
    if (!LOOK.has(name)) return /^-[a-z]+$/i.test(first.text) && w.every((x, i) => !x.group && fine(x, i, w)) && 'made'
    const opens = OPENS.has(name), pattern = name === 'select-string' || name === 'sls', shows = SHOWS.has(name)
    // Lines of text that are searched are no places. Everything else that is piped into such a step would be opened.
    if (opens && !pattern && !['none', 'files', 'keys'].includes(fed)) return false
    if (shows && fed === 'keys') return false
    const said = w.slice(1), taken = (got) => got === 'files' || (got === 'keys' && !shows)
    if (!said.every((x, i) => (x.group ? (opens ? taken(inner(x)) : inner(x)) : fine(x, i, said, pattern, shows)))) return false
    if (LISTS.has(name)) return shown && (fed === 'keys' || lists(name, said, fed, folder)) ? 'keys' : 'files'
    const same = KEEPS.has(name) || (/^select(?:-object)?$/.test(name) && said.every((x) => !x.group && !x.quoted && /^(?:-(?:first|last|skip|skiplast|unique|index)|\d+)$/i.test(x.text)))
    return same && fed !== 'none' ? fed : 'made'
  }
  return !!line && line.every((steps) => chain(steps))
  function fine(x, i, all, pattern, shows) {
    if (!x.quoted && /^-[a-z]/i.test(x.text)) {
      const name = low(x.text.slice(1))
      // "-Path:..\x" would hide a place from the look at the words.
      return /^[a-z]+$/.test(name) && !/^(?:ov|pv)/.test(name) && !BEYOND.some((b) => b.startsWith(name) || name.startsWith(b))
    }
    if (pattern && (i === 0 || /^-pattern$/i.test(all[i - 1]?.text || ''))) return !SECRET.test(x.text)
    // A star in the place of a folder also takes the folders that are links to somewhere else.
    const star = /^((?:.*[\\/])?)[^\\/]*[*?][^\\/]*[\\/]/.exec(x.text)
    try { if (star && fs.readdirSync(path.resolve(folder, star[1] || '.'), { withFileTypes: true }).some((d) => d.isSymbolicLink())) return false } catch { return false }
    return mine(x.text, folder) && !(shows && covers(x.text, folder))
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
    // The very file that runs: a name counts from the folder in which the script works.
    const at = path.resolve(folder, String(args.cwd || '.'), file)
    if (!mine(at, folder)) return 'ask'
    try { code = fs.readFileSync(at, 'utf8') } catch { return 'ask' }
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
// The files that a query in Auto may read, see query() in auto-mode.cjs. Its engine opens no other.
const only = new WeakMap(), again = (code, args) => refused.has(mark(code, args))
module.exports = { reads, only, again, shown, show, quiet, silent, writing, stopped, script, kind, repository, atHome, real, refuse, mine, covers, compares, looksOnly, glances, project, keptIn, KEPT, SECRET, GIVEN }
