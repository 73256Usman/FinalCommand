'use strict'
// Auto stands between Ask and Full access. It runs what can be taken back and stays in the project, and asks for the rest.
// It never looks for danger, because such a list always has gaps. It knows a few safe steps, and whatever it does not know is
// asked for. It sees only the call itself, never the reasons of the model, so no web page or file can talk it into a yes.
const fs = require('node:fs'), path = require('node:path')
const calm = require('./harmless.cjs')

// Folders with a dot in front steer Git, editors and other programs, so a file in there can start something later.
function inProject(file, folder) {
  if (typeof file !== 'string' || !file.trim() || !calm.mine(file, folder)) return false
  const way = path.relative(calm.project(folder), calm.real(path.resolve(folder, file.trim())))
  return !!way && !path.isAbsolute(way) && !way.split(path.sep).some((s) => /^\.|^node_modules$/i.test(s))
}
const size = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0
// Undo keeps no copy of a larger file, see captureOriginal in local-tools.cjs.
const KEPT = 20 * 1024 * 1024
// A file that is emptied is as good as deleted. Small models do that when they cannot delete it.
function empties(name, a, folder) {
  const file = path.resolve(folder, String(a.file_path)), bare = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim()
  if (!size(file) || (name === 'write' ? bare(a.content) : bare(a.new_string))) return false
  if (name === 'write') return true
  try { return bare(fs.readFileSync(file, 'utf8')) === bare(a.old_string) } catch { return true }
}
const written = (file, folder) => inProject(file, folder) && size(path.resolve(folder, file.trim())) <= KEPT

// ---- Commands: make, copy, move and rename. Without -Force none of them replaces a file, except a copy. ----
const MAKES = { 'new-item': 'new', ni: 'new', mkdir: 'dir', md: 'dir', 'copy-item': 'copy', copy: 'copy', cp: 'copy', cpi: 'copy', 'move-item': 'move', move: 'move', mv: 'move', mi: 'move', 'rename-item': 'name', ren: 'name', rni: 'name' }
const TAKES = { new: ['path', 'name', 'itemtype'], dir: ['path'], copy: ['path', 'literalpath', 'destination'], move: ['path', 'literalpath', 'destination'], name: ['path', 'literalpath', 'newname'] }
function makes(words, folder) {
  const kind = Object.hasOwn(MAKES, words[0].text.toLowerCase()) && MAKES[words[0].text.toLowerCase()], given = {}, loose = []
  if (!kind) return false
  for (let i = 1; i < words.length; i++) {
    const w = words[i], flag = !w.quoted && /^-(.*)$/.exec(w.text)?.[1].toLowerCase()
    if (flag === undefined || flag === false || flag === null) { loose.push(w.text); continue }
    if (flag === 'recurse' && kind === 'copy') continue
    if (flag === 'force' && kind === 'dir') continue
    if (!TAKES[kind].includes(flag) || given[flag] !== undefined || !words[++i]) return false
    given[flag] = words[i].text
  }
  const from = given.literalpath ?? given.path ?? loose.shift()
  if (kind === 'new' || kind === 'dir') return !loose.length && (kind === 'dir' || /^(?:file|directory)$/i.test(given.itemtype || '')) && inProject(given.name === undefined ? from : path.join(from ?? '.', given.name), folder)
  const to = (kind === 'name' ? given.newname : given.destination) ?? loose.shift()
  // A key that a star takes along would carry a harmless name afterwards, and be read like any file.
  if (loose.length || !inProject(from, folder) || calm.covers(from, folder)) return false
  if (kind === 'name') return !/[\\/]/.test(to ?? '/') && inProject(path.join(path.dirname(from), to), folder)
  if (!inProject(to, folder) && path.resolve(folder, to ?? '..') !== path.resolve(folder)) return false
  if (kind === 'move') return true
  if (/[*?[]/.test(from + to)) return false
  const goal = path.resolve(folder, to)
  return !fs.existsSync(fs.statSync(goal, { throwIfNoEntry: false })?.isDirectory() ? path.join(goal, path.basename(from)) : goal)
}

// ---- Commands that only look, as people and models write them ----
// "cd" to the folder where the command starts anyway, the version of a program, and what Git can tell without starting anything.
const VERSIONS = /^(?:python3?|node|pip3?|git|java|pwsh)$/
const GIT = {
  status: /^(?:-s|-b|-sb|--short|--branch|--porcelain|--long)$/,
  log: /^(?:-\d{1,4}|-n|--oneline|--stat|--shortstat|--name-only|--name-status|--graph|--decorate|--all|--reverse|--no-merges|--merges|--)$/,
  diff: /^(?:--cached|--staged|--stat|--shortstat|--name-only|--name-status|--word-diff|-w|--)$/,
  branch: /^(?:-a|-r|-v|-vv|--all|--list|--show-current)$/,
  'rev-parse': /^(?:--short|--abbrev-ref|--show-toplevel|--is-inside-work-tree)$/,
}
function looks(words, folder) {
  const name = words[0].text.toLowerCase(), rest = words.slice(1).filter((w) => !/^-(?:literal)?path$/i.test(w.text) || w.quoted)
  if (/^(?:cd|chdir|sl|set-location)$/.test(name)) return rest.length === 1 && !!calm.project(folder) && path.resolve(folder, rest[0].text).toLowerCase() === path.resolve(folder).toLowerCase()
  if (VERSIONS.test(name) && words.length === 2 && /^(?:--version|-V)$/i.test(words[1].text)) return true
  if (name !== 'git') return false
  const said = words.slice(1).map((w) => w.text)
  if (said[0] === '--no-pager') said.shift()
  const verb = said.shift(), flags = Object.hasOwn(GIT, verb ?? '') && GIT[verb]
  if (!flags || !said.every((s) => (/^-/.test(s) ? flags.test(s) : verb !== 'branch' && /^[\w./\\~^@ -]+$/.test(s) && calm.mine(s, folder)))) return false
  // Git also starts what lies in its folder for hooks, even to show the state. The tool git_ops switches that off, a command does not.
  const at = path.join(folder, '.git')
  try {
    return !/hookspath/i.test(fs.readFileSync(path.join(at, 'config'), 'utf8')) && !hooks(at) && calm.repository({ folder: '.' }, folder) === path.resolve(folder)
  } catch { return false }
}
function hooks(at) {
  try { return fs.readdirSync(path.join(at, 'hooks')).some((f) => !f.endsWith('.sample')) } catch (e) { return e.code !== 'ENOENT' }
}

// ---- Questions to tables, in SQL ----
// The engine opens only the files of this list (see _run_sql in fc_pro.py), whatever the query says. So the look at its text only has to find them.
const DATA = /\.(?:csv|tsv|jsonl?|ndjson|parquet|xls[xm])(?:\.gz)?$/i
function query(a, folder) {
  const pro = require('./pro-workbench.cjs'), sql = String(a.sql || a.query || '').trim()
  if (pro.meant(a) !== 'sql_query' || sql.length > 20000 || !/^(?:\s|\(|--[^\n]*\n)*(?:select|with|from|describe|summarize|show|values)\b/i.test(sql) || calm.again(sql, 'sql')) return
  const files = new Set(), folders = new Set(), add = (f) => { files.add(f); files.add(path.resolve(folder, f)); files.add(calm.real(path.resolve(folder, f))) }
  for (const [k, v] of Object.entries(a)) {
    if (k === 'sql' || k === 'query' || k === 'action') continue
    for (const f of Array.isArray(v) ? v : [v]) {
      if (f === undefined || f === null || f === '' || typeof f === 'number' || typeof f === 'boolean') continue
      if (typeof f !== 'string' || !calm.mine(f, folder)) return
      add(f)
    }
  }
  for (const m of sql.matchAll(/'((?:[^']|'')*)'|"((?:[^"]|"")*)"/g)) {
    const f = (m[1] ?? m[2]).replace(/''/g, "'").replace(/""/g, '"')
    // A place elsewhere is asked for. Everything else is a word, unless it is a file of the project.
    if (/^(?:[a-z][\w+.-]*:\/\/|[a-z]:[\\/]|[\\/]{2}|~[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(f) && !calm.mine(f, folder)) return
    if (calm.SECRET.test(f) && /[\\/.]/.test(f)) return
    if (!DATA.test(f) && !/^[^\n*?%]{1,300}\.\w{1,8}$/.test(f)) continue
    if (!calm.mine(f, folder)) { if (DATA.test(f)) return; continue }
    if (!/[*?[{]/.test(f)) { add(f); continue }
    // "data/*.csv": the engine needs the whole folder for it, so nothing in there may be private or lead elsewhere.
    const top = path.resolve(folder, /^(?:[^*?[{]*[\\/])?/.exec(f)[0] || '.')
    let left = 2000
    const plain = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).every((e) => { const at = path.join(dir, e.name); return --left > 0 && !e.isSymbolicLink() && !calm.SECRET.test(at) && (!e.isDirectory() || plain(at)) }) } catch { return false } }
    if (!plain(top)) return
    folders.add(top); folders.add(calm.real(top))
  }
  // A table that is named like a file of this folder is that file.
  try { for (const e of fs.readdirSync(folder, { withFileTypes: true })) if (e.isFile() && DATA.test(e.name) && files.size < 600 && calm.mine(e.name, folder)) add(e.name) } catch { return }
  return { files: [...files], folders: [...folders] }
}

// ---- Documents ----
// A page that is turned into a document can load pictures and run scripts. Then something leaves this PC at once.
function plainText(file, folder) {
  if (!/\.(?:md|markdown|txt)$/i.test(file) || !calm.mine(file, folder)) return false
  let text
  try { const full = path.resolve(folder, file); if (size(full) > 5e6) return false; text = fs.readFileSync(full, 'utf8') } catch { return false }
  if (/\.txt$/i.test(file)) return true
  if (/^\uFEFF?---\r?\n/.test(text) || /<(?!\/?(?:br|hr|u|b|i|em|strong|sub|sup)\b|https?:|mailto:)[a-z!?/]/i.test(text)) return false
  // Every picture has to name a file of the project right there.
  const pictures = text.match(/!\[/g)?.length || 0, named = [...text.matchAll(/!\[[^\]\n]*\]\(\s*<?([^)>\s]+)[^)\n]*\)/g)]
  return pictures === named.length && named.every((m) => calm.mine(path.join(path.dirname(file), decode(m[1])), folder) && !/^[a-z]+:|^[\\/]/i.test(m[1]))
}
const decode = (s) => { try { return decodeURIComponent(s) } catch { return ':' } }
function pictures(slides, folder) {
  if (typeof slides === 'string') try { slides = JSON.parse(slides) } catch { return false }
  return Array.isArray(slides) && slides.every((s) => !s || typeof s !== 'object' || Object.entries(s).every(([k, v]) => !/image|picture|photo|path|file|src|logo|background|video|audio/i.test(k) || !v || (typeof v === 'string' && calm.mine(v, folder))))
}
function documents(a, folder) {
  const { meant, output, pdfChange } = require('./pro-workbench.cjs'), action = meant(a)
  if (action === 'compare_files') return calm.compares(a, folder, 'outputPath') && (!a.outputPath || (/\.html?$/i.test(String(a.outputPath).trim()) && written(output(a), folder)))
  if (action === 'change_pdf') return pdf(a, pdfChange(a), output(a), folder)
  if (!/^(?:build_spreadsheet|build_slides|convert_doc)$/.test(action) || !written(output(a), folder)) return false
  if (action === 'build_spreadsheet') return true
  if (action === 'build_slides') return pictures(a.slides, folder) && Object.entries(a).every(([k, v]) => k === 'slides' || !/image|picture|logo|template|theme|background/i.test(k) || !v)
  const known = new Set(['action', 'file', 'outputPath', 'newPageAt'])
  return Object.keys(a).every((k) => known.has(k) || a[k] === undefined || a[k] === null || a[k] === '') && typeof a.file === 'string' && a.file.split('|').every((f) => plainText(f.trim(), folder))
}

// The PDF and the picture lie in the project, and so does the result. A file that is replaced can be brought back, and splitting replaces none.
const PDFKEYS = new Set(['action', 'change', 'file', 'outputPath', 'pages', 'degrees', 'values', 'picture', 'near', 'widthCm', 'maxMB', 'texts'])
function pdf(a, change, to, folder) {
  if (typeof a.file !== 'string' || !/\.pdf$/i.test(a.file.trim()) || !calm.mine(a.file, folder) || Object.keys(a).some((k) => !PDFKEYS.has(k) && a[k] !== undefined && a[k] !== null && a[k] !== '')) return false
  if (a.picture && (typeof a.picture !== 'string' || !calm.mine(a.picture, folder))) return false
  if (change === 'split') return inProject(to, folder) || (!!to.trim() && !!calm.project(folder) && path.resolve(folder, to.trim()) === path.resolve(folder))
  return /\.pdf$/i.test(to.trim()) && written(to, folder)
}

// ---- Web pages: only addresses that the person wrote or that a search has found. ----
// An address that the model puts together itself can carry the content of a file to a stranger.
const found = new Map()
function address(text) {
  try { return require('./sources.cjs').permitted(/^https?:/i.test(text) ? text : 'https://' + text).href } catch { return '' }
}
function remember(session, result) {
  if (!session || !Array.isArray(result?.results)) return
  const known = found.get(session) || new Set()
  for (const r of result.results) { const u = typeof r?.url === 'string' && address(r.url); if (u) known.add(u) }
  found.delete(session)
  found.set(session, new Set([...known].slice(-300)))
  if (found.size > 50) found.delete(found.keys().next().value)
}
function page(a, session) {
  const url = String(a.action).trim() === 'fetch_url' && typeof a.url === 'string' && address(a.url.trim())
  if (!url) return false
  const wish = require('./wish.cjs').load(session), ask = String(wish.ask || '') + (wish.end ? '\n' + wish.end : ''), named = ask.split(/[\s"'<>()[\]]+/).filter((w) => w.includes('.')).map((w) => address(w.replace(/[.,;:!?]+$/, ''))).filter(Boolean)
  // A request that calls an address into question opens no page of that site without a yes, see doubt() in web-way.cjs. The address can be
  // written with http, without it, or made harmless as analysts do: hxxps://halden[.]example.
  const here = new URL(url).hostname.replace(/^www\./, ''), sites = (ask.replace(/hxxp/gi, 'http').replace(/\[\.\]|\(\.\)|\[dot\]/gi, '.').match(/(?<![\p{L}\p{N}-])(?:(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}|(?:\d{1,3}\.){3}\d{1,3}|localhost)(?![\p{L}\p{N}-])/giu) || []).map((h) => h.toLowerCase().replace(/^www\./, ''))
  if (sites.some((h) => h === here || h.endsWith('.' + here) || here.endsWith('.' + h)) && require('./web-way.cjs').doubt(ask + ' ' + url)) return false
  return !!found.get(session)?.has(url) || named.includes(url)
}

// ---- Git: only what stays on this PC and adds something. ----
function commits(a, folder) {
  const action = String(a.action || '').trim().toLowerCase()
  if (!/^(?:stage|add|commit|branch|init)$/.test(action) || /^\s*-/.test(String(a.name || a.branch || ''))) return false
  const at = calm.repository(a, folder)
  if (!at) return false
  if (action === 'init') return !fs.existsSync(path.join(at, '.git')) && (at === path.resolve(folder) || inProject(at, folder))
  // Git starts these programs by itself.
  try { return fs.existsSync(path.join(at, '.git', 'config')) && !fs.readdirSync(path.join(at, '.git', 'hooks')).some((f) => !f.endsWith('.sample')) } catch (e) { return e.code === 'ENOENT' }
}

// These read one file that they are given, and nothing else. They change nothing.
const READS = new Set(['check_python', 'convert_document', 'test_coverage'])
// Whether this call may run in Auto without a question. Scripts are judged by fc_quiet.py, see harmless.cjs.
function fine(name, a, folder, session) {
  if (!calm.project(folder) || !a) return false
  if (name === 'write' || name === 'edit') return written(a.file_path, folder) && !empties(name, a, folder)
  if (name === 'pwsh') return calm.looksOnly(a.command, folder, (words) => makes(words, folder) || looks(words, folder)) && calm.atHome(a, folder)
  if (name === 'doc_analytics') return documents(a, folder) || !!query(a, folder)
  if (READS.has(name)) return calm.reads(name, a, folder, READS)
  if (name === 'research_web') return page(a, session)
  if (name === 'git_ops') return commits(a, folder)
  return false
}
// A script that changes files is asked for in Auto as in Ask. fc_quiet.py watches a script from inside the same process, so it
// knows many ways out and not all of them.
// shortcut: off until such a script runs behind a wall of Windows itself. Then this can be turned on.
const scripts = { on: false }
module.exports = { fine, query, remember, scripts }
