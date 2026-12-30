'use strict'
// What a step looks like on the phone, and whether a yes from there counts. The PC decides this, never the page.
// The phone may allow every step that can be shown whole, for this one time and with Face ID. A step that deletes, installs
// or sends something says so. What stays at the PC: its safety settings, sign-ins and stored passwords, connected services,
// the folder of FinalCommand itself, and every step that cannot be read whole. A no is possible from everywhere.
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path')
const access = require('../file-access.cjs'), calm = require('../harmless.cjs'), signs = require('./signs.cjs')
const { words, plain } = require('../ask-words.cjs')
const MOST = 40000, // letters of a step. Nobody reads more than that on a phone.
  SHOWN = 20000, READ = 200000, // of a file that the step runs: what is shown, and what is looked through
  TOP = path.join(__dirname, '..', '..')
// The first one that fits is said.
const WHY = {
  unsure: 'Your PC could not check this step.',
  service: 'This uses a service that you connected to FinalCommand.',
  unknown: 'Your phone cannot show this kind of step.',
  long: 'This is too long to check on a phone.',
  hidden: 'Part of this step cannot be seen, or is only made while it runs.',
  own: 'This reaches into the folder of FinalCommand itself.',
  sign: 'This is about a sign-in or a stored password.',
  system: 'This changes settings that protect or run your PC.',
  away: 'This opens a place on another computer, and your PC would sign in there.',
  screen: 'This uses the screen, the mouse or the keyboard of your PC.',
}
const CAN = {
  delete: 'delete files or data', install: 'install programs', send: 'send something from your PC', net: 'use the internet', open: 'open something on the screen of your PC',
  secret: 'use a file with keys or passwords', outside: 'reach outside this project', later: 'start something by itself later on',
}
const COMMANDS = new Set(['pwsh', 'bash']), PLACES = ['file_path', 'path', 'file', 'folder', 'dir', 'cwd', 'dest', 'outputPath', 'output', 'picture', 'other']
const KNOWN = new Set([...access.files, 'repo_map', 'git_ops', 'doc_analytics', 'research_web', 'web_fetch', 'workspace_undo', 'sec_cli', 'sec_lab', 'net_recon', 'engagement_findings'])
// Fields in which the person wrote or gets a text. There a hidden sign is no danger. In a name or an address it is one.
const TEXTS = new Set(['title', 'body', 'message', 'content', 'text', 'texts', 'find', 'description', 'reproduction', 'evidence', 'remediation', 'goal', 'step', 'notes'])

const within = (file, top) => { const r = path.relative(top, file); return r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r) }
// A place on another computer. It is never opened before the yes, because Windows would sign in there at once.
const remote = (s) => /^[\\/]{2}/.test(s)
const shown = (text, most = MOST) => plain(String(text).replace(signs.UNSEEN, '\ufffd'), most, true)
// The names that stand for folders, as PowerShell, cmd and bash write them.
const unfold = (s) => s.replace(/\$\{?env:(\w{1,60})\}?|%(\w{1,60})%/gi, (all, a, b) => process.env[a || b] ?? all).replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|[\\/])/i, () => os.homedir())
  .replace(process.platform === 'win32' ? /^\/(?:mnt\/)?([a-z])(?=\/)/i : /$^/, '$1:')
/** The program, the chats with their settings, and the models. The projects in there belong to the person, and so does what they attached. */
function own(file, { folder, home }) {
  const tops = [TOP, home].filter(Boolean)
  if (!tops.some((t) => within(file, t))) return false
  const free = [path.join(TOP, 'workspace'), ...(home ? calm.GIVEN.map((d) => path.join(home, d)) : []), ...(folder && !tops.some((t) => within(t, folder)) ? [folder] : [])]
  return !free.some((t) => within(file, t))
}
// Every piece of a text that could be a place, also inside a longer quote.
const pieces = (text) => [...text.matchAll(/"([^"\n]{1,600})"|'([^'\n]{1,600})'|[^\s"'`;|&(){}<>,=]{1,600}/g)].flatMap((m) => (m[1] ?? m[2]) === undefined ? [m[0]] : [m[1] ?? m[2], ...(m[1] ?? m[2]).split(/[\s"'`;|&(){}<>,=]+/)])
function reaches(text, at, ctx) {
  const low = process.platform === 'win32' ? (s) => s.toLowerCase() : (s) => s
  if (pieces(text).some((p) => { const s = unfold(p).replace(/\\\\/g, '\\'); return (/[\\/]/.test(s) || s === '..') && !remote(s) && !/^\w{2,9}:/.test(s) && own(path.resolve(at, s), ctx) })) return true
  // A path with gaps in a text without quotes is cut above. Here it is looked for as it is.
  const flat = low(unfold(text).replace(/[\\/]+/g, path.sep))
  return [TOP, ctx.home].filter(Boolean).some((top) => {
    for (let i = flat.indexOf(low(top)); i >= 0; i = flat.indexOf(low(top), i + 1)) if (own(/^[^"'`\n;|<>*?]{0,600}/.exec(flat.slice(i, i + 600))[0].trim(), ctx)) return true
    return false
  })
}
const secret = (text) => pieces(text).some((p) => /[.\\/]/.test(p) && calm.SECRET.test(p))

// ---- Files that a command starts ----
const KIND = 'ps1|psm1|bat|cmd|vbs|py|pyw|js|cjs|mjs|ts|mts|sh|rb|pl|php', DEVICE = /(?:^|[\\/])(?:con|prn|aux|nul|com\d|lpt\d)(?:\.[^\\/]*)?$/i
const RUNNER = String.raw`(?:(?:python[\d.]{0,6}|pyw?|node|deno|bun|tsx|ts-node|npx|uv|poetry|pipenv|pwsh|powershell|bash|sh|zsh|cmd|ruby|perl|php)(?:\.exe)? (?:(?:--?[\w-]{1,60}(?:[=:]\S{1,200})?|\/[a-z]|run|bypass|remotesigned|unrestricted) ){0,12}?){0,3}`
const quoted = (inner) => `(?:"([^"\\n]{1,400}${inner})"|'([^'\\n]{1,400}${inner})'|([^\\s"'\`;|&(){}<>,]{1,400}${inner}))(?=$|[\\s"'\`;|&(){}<>,])`
const GOES = new RegExp(signs.BEGIN + '(?:cd|chdir|set-location|sl|pushd)(?: \\/d| -(?:literal)?path)? ' + quoted(''), 'gi')
const FILES = new RegExp(signs.BEGIN + '(?:\\. )?["\']?' + RUNNER + quoted(`\\.(?:${KIND})`), 'gi')
const SCRIPTS = new RegExp(signs.BEGIN + '(?:npm|pnpm|yarn|bun)(?:\\.cmd)? (?:-\\S{1,60} ){0,4}(?:run(?:-script)? (?:-\\S{1,60} ){0,4})?([\\w:.-]{1,60})(?=$|[\\s"\';|&)}])', 'gi')
/** The text of a file, or nothing when it is not there. `long` when it is too big to look through. */
async function read(file) {
  if (remote(file) || DEVICE.test(file)) return null
  const stat = await fs.stat(file).catch(() => null)
  if (!stat?.isFile()) return null
  if (stat.size > READ) return { long: true }
  const b = await fs.readFile(file).catch(() => null)
  return b && { text: (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')).replace(/^\ufeff/, '') }
}
// What a command starts from the drive: script files, and the lines behind "npm test". The PC shows only the command.
async function starts(text, folder, ctx, found) {
  const s = signs.bare(text), parts = [], hits = []
  for (const [kind, list] of [['cd', GOES], ['file', FILES], ['npm', SCRIPTS]]) for (const m of s.matchAll(list)) hits.push([m.index, kind, m[1] ?? m[2] ?? m[3]])
  let at = folder, room = 3
  for (const [, kind, what] of hits.sort((a, b) => a[0] - b[0])) {
    const place = unfold(what)
    if (kind === 'cd') { if (!remote(place)) at = path.resolve(at, place); continue }
    if (!room) break
    if (kind === 'file') {
      const file = path.resolve(at, place), got = remote(place) || own(file, ctx) ? null : await read(file)
      if (!got || parts.some((p) => p.file === file)) continue
      room--
      if (got.long) { found.only.add('long'); continue }
      look(got.text, path.extname(file).slice(1).toLowerCase(), found)
      parts.push({ file, name: 'What stands in ' + path.basename(file), text: shown(got.text, SHOWN) })
    } else {
      let list
      try { list = JSON.parse((await read(path.join(at, 'package.json')))?.text).scripts } catch {}
      const lines = [], open = ['pre' + what, what, 'post' + what]
      // A line may call the next one. A few of them are followed.
      while (open.length && lines.length < 8) {
        const name = open.shift(), line = list && Object.hasOwn(list, name) && list[name]
        if (typeof line !== 'string' || lines.some((l) => l[0] === name)) continue
        lines.push([name, line])
        look(line, 'cmd', found)
        for (const m of signs.bare(line).matchAll(SCRIPTS)) open.push(m[1])
      }
      if (!lines.length) continue
      room--
      parts.push({ name: 'What this starts', text: shown(lines.map(([name, line]) => name + ': ' + line).join('\n'), SHOWN) })
    }
  }
  return parts.map(({ name, text }) => ({ name, text }))
}
// What the text of a command or a script tells is added to what is known already.
function look(text, kind, found) {
  const { can, only } = /^(?:pyw?|[cm]?js|m?ts|rb|pl|php)$/.test(kind) ? signs.script(text, /js|ts/.test(kind)) : signs.command(text)
  for (const k of can) found.can.add(k)
  for (const k of only) found.only.add(k)
  if (signs.unseen(text)) found.only.add('hidden')
}

/** Is this really the question about this call, word for word? { title, replaces } or nothing. */
function fits(name, args, reason) {
  // Which files go back to how they were, only the engine itself knows.
  if (name === 'workspace_undo') return { title: reason.split('\n')[0] }
  const [title, text] = access.describe({ name, arguments: args }), whole = text ? title + '\n' + text : title
  return reason === whole ? { title } : reason === title + '\n' + text + '\n' + access.REPLACES ? { title, replaces: true } : null
}
const list = (all) => (all.length > 1 ? all.slice(0, -1).join(', ') + ' and ' + all.at(-1) : all[0])
/**
 * name, args: the call as the engine recorded it. reason: the question as the PC shows it. folder: the project of the chat.
 * home: where the app keeps its chats. Gives { title, text, code, place, parts, note, why }. With `why` only the PC may say yes.
 */
async function step({ name, args, reason, folder, home }) {
  const asked = String(reason || ''), first = asked.split('\n')[0]
  const card = { title: plain(first, 300) || 'May this step run?', text: plain(asked.slice(first.length + 1), MOST, true) }
  let fit
  try { fit = args && typeof args === 'object' && !Array.isArray(args) && args.change === undefined && folder && fits(name, args, asked) } catch {}
  if (!fit) return { ...card, why: WHY.unsure }
  if (/^mcp__/.test(name)) return { ...card, why: WHY.service }
  if (!COMMANDS.has(name) && !/^(?:write|edit|run_python)$/.test(name) && !KNOWN.has(name)) return { ...card, why: name === 'desktop_ide' ? WHY.screen : WHY.unknown }
  const found = { can: new Set(), only: new Set() }, ctx = { folder, home }, extra = [], places = []
  let parts = []
  const at = (dir) => (typeof dir === 'string' && dir.trim() ? path.resolve(folder, unfold(dir)) : folder)
  const near = (dir) => { if (path.relative(folder, dir)) places.push('In the folder ' + (within(dir, folder) ? path.relative(folder, dir) : dir)) }
  // The whole place of one file, and what is special about it.
  const file = (value, writes) => {
    const text = String(value)
    if (signs.unseen(text)) found.only.add('hidden')
    if (remote(text)) return void found.only.add('away')
    const full = calm.real(path.resolve(folder, unfold(text)))
    if (own(full, ctx) || own(path.resolve(folder, unfold(text)), ctx)) found.only.add('own')
    if (writes && [text, full].some((f) => signs.SETS.test(f))) found.only.add('system')
    if (writes && signs.LATER.test(text)) found.can.add('later')
    if (calm.SECRET.test(full) || calm.SECRET.test(text)) found.can.add('secret')
    if (!within(full, calm.real(folder)) && !(home && calm.GIVEN.some((d) => within(full, path.join(home, d))))) found.can.add('outside')
  }
  if (COMMANDS.has(name)) {
    const text = String(args.command ?? ''), dir = at(args.workdir)
    Object.assign(card, { text: shown(text, Infinity), code: true })
    near(dir)
    if (args.run_in_background === true) places.push('It goes on in the background.')
    look(text, 'ps1', found)
    if (reaches(text, dir, ctx)) found.only.add('own')
    if (secret(text)) found.can.add('secret')
    parts = await starts(text, dir, ctx, found)
  } else if (name === 'run_python') {
    const code = args.code || args.script || args.source, dir = at(args.cwd), script = args.file || args.file_path || args.path
    let text = String(code || '')
    if (text.trim()) Object.assign(card, { text: shown(text, Infinity), code: true })
    else {
      const full = path.resolve(dir, String(script || '')), got = remote(String(script)) ? null : await read(full)
      if (!got || got.long) return { ...card, why: got ? WHY.long : WHY.unsure }
      text = got.text
      card.text = shown(script, Infinity)
      parts = [{ name: 'What stands in ' + path.basename(full), text: shown(text, SHOWN) }]
    }
    near(dir)
    if (Array.isArray(args.args) && args.args.length) places.push('With ' + shown(args.args.map(String).join(' '), Infinity))
    look(text, 'py', found)
    if (reaches(text, dir, ctx) || reaches((args.args || []).join(' '), dir, ctx)) found.only.add('own')
    if (secret(text)) found.can.add('secret')
  } else if (name === 'write' || name === 'edit') {
    const place = args.file_path || args.path, all = name === 'write' ? [['in', args.content, 'New text']] : [['out', args.old_string, 'Removed'], ['in', args.new_string, 'Added']]
    if (typeof place !== 'string' || all.some(([, t]) => typeof t !== 'string')) return { ...card, why: WHY.unsure }
    card.text = shown(place, Infinity)
    file(place, true)
    if (args.replace_all === true) places.push('Everywhere in this file')
    parts = all.filter(([, t]) => t).map(([how, t, name]) => ({ how, name, text: shown(t, Infinity) }))
    if (name === 'write' && !args.content && !remote(place) && (await fs.stat(path.resolve(folder, place)).catch(() => null))?.size) extra.push('This empties the file.')
  } else {
    const undo = name === 'workspace_undo', action = String(args.action ?? '').trim().toLowerCase()
    if (!undo) card.text = access.files.has(name) && !/^(?:grep|glob)$/.test(name) ? shown(access.describe({ name, arguments: args })[1], Infinity) : words(name, args, { one: Infinity, all: Infinity })[1]
    for (const [key, value] of Object.entries(args)) {
      const text = [value].flat().filter((v) => typeof v === 'string').join(' ')
      if (!text.trim() || TEXTS.has(key)) continue
      if (signs.unseen(text)) found.only.add('hidden')
      // A place can also stand among the words for a program. What is only searched for is none.
      const looked = key === 'query' || (key === 'pattern' && name !== 'glob')
      if (!looked && signs.away(text)) found.only.add('away')
      if (!looked && reaches(text, folder, ctx)) found.only.add('own')
      if (/^(?:args|sql|target)$/.test(key) && secret(text)) found.can.add('secret')
      // In doc_analytics one field may hold several files.
      if (PLACES.includes(key) && !/^https?:/i.test(text)) for (const one of text.split('|')) file(one.trim(), false)
    }
    if (undo && /so it is removed\)/.test(asked)) found.can.add('delete')
    if (name === 'net_recon' || (name === 'sec_cli' && !local(args)) || (name === 'doc_analytics' && /https?:\/\//i.test(String(args.sql ?? '')))) found.can.add('net')
    if (name === 'git_ops') { if (/^(?:push|pr_create|issue_create|repo_create)$/.test(action)) found.can.add('send'); else if (/^(?:clone|fetch|pull)$/.test(action)) found.can.add('net') }
  }
  if (card.text.length + parts.reduce((n, p) => n + (p.how ? p.text.length : 0), 0) > MOST) found.only.add('long')
  if (found.can.has('send')) found.can.delete('net')
  const why = Object.keys(WHY).find((k) => found.only.has(k)), can = Object.keys(CAN).filter((k) => found.can.has(k)).map((k) => CAN[k])
  if (fit.replaces) extra.push(access.REPLACES)
  if (can.length) extra.push('This can ' + list(can) + '.')
  // What is too long is not sent at all. The phone shows its beginning.
  const cut = (t) => (t.length > MOST ? t.slice(0, 2000) + ' …' : t)
  return { ...card, text: cut(card.text), ...(places.length && { place: places.join('\n') }), ...(parts.length && { parts: parts.map((p) => ({ ...p, text: cut(p.text) })) }), ...(extra.length && !why && { note: extra.join(' ') }), ...(why && { why: WHY[why] }) }
}
// The bundled tools that work on files of this PC only.
const local = (args) => { const t = String(args.tool || args.name || args.binary || '').trim().toLowerCase().replace(/\.exe$/, ''); return t !== 'subfinder' && t !== 'osv-scanner' && require('../sec-tools.cjs').TOOL_MANIFEST[t]?.networkScoped === false }
module.exports = { step, own, WHY, CAN, MOST }
