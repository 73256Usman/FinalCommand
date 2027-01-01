'use strict'
// "Open Spotify", "open my downloads", "open youtube": starts what is installed, or shows a file, a folder or a page the way
// a double click would. What was said never becomes part of a command. It only picks from what is really there.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFile } = require('node:child_process')
const system = process.env.SystemRoot || 'C:\\Windows'
const flat = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').replace(/\+/g, 'plus').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const joined = (s) => flat(s).replace(/ /g, '')
// Pages that people call by name. A program with the same name is opened first.
const SITES = {
  youtube: 'https://www.youtube.com/', 'youtube music': 'https://music.youtube.com/', google: 'https://www.google.com/', gmail: 'https://mail.google.com/', 'google maps': 'https://www.google.com/maps', 'google drive': 'https://drive.google.com/', 'google docs': 'https://docs.google.com/', 'google calendar': 'https://calendar.google.com/',
  github: 'https://github.com/', reddit: 'https://www.reddit.com/', netflix: 'https://www.netflix.com/', twitch: 'https://www.twitch.tv/', twitter: 'https://x.com/', x: 'https://x.com/', instagram: 'https://www.instagram.com/', facebook: 'https://www.facebook.com/', tiktok: 'https://www.tiktok.com/', whatsapp: 'https://web.whatsapp.com/', linkedin: 'https://www.linkedin.com/', pinterest: 'https://www.pinterest.com/',
  amazon: 'https://www.amazon.com/', ebay: 'https://www.ebay.com/', wikipedia: 'https://www.wikipedia.org/', 'hugging face': 'https://huggingface.co/', 'stack overflow': 'https://stackoverflow.com/', chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/', 'prime video': 'https://www.primevideo.com/', 'disney plus': 'https://www.disneyplus.com/', spotify: 'https://open.spotify.com/', discord: 'https://discord.com/app', outlook: 'https://outlook.live.com/',
}
// Other names for the same program, as Windows lists it in English.
const ALSO = {
  chrome: 'google chrome', edge: 'microsoft edge', 'vs code': 'visual studio code', 'v s code': 'visual studio code', vscode: 'visual studio code', 'file explorer': 'file explorer', explorer: 'file explorer', 'task manager': 'task manager', obs: 'obs studio', 'epic games': 'epic games launcher', epic: 'epic games launcher', 'command prompt': 'command prompt', cmd: 'command prompt', powershell: 'windows powershell',
  terminal: 'windows terminal', 'control panel': 'control panel', calc: 'calculator', photoshop: 'adobe photoshop', premiere: 'adobe premiere pro', vlc: 'vlc media player', 'microsoft word': 'word', 'microsoft excel': 'excel', 'microsoft powerpoint': 'powerpoint', steam: 'steam',
}
// Always there, also when the list of Windows speaks another language.
const OWN = { settings: 'ms-settings:', 'windows settings': 'ms-settings:', 'pc settings': 'ms-settings:', 'bluetooth settings': 'ms-settings:bluetooth', 'display settings': 'ms-settings:display', 'sound settings': 'ms-settings:sound', 'wifi settings': 'ms-settings:network-wifi', 'windows update': 'ms-settings:windowsupdate', 'recycle bin': 'shell:RecycleBinFolder', 'file explorer': 'shell:MyComputerFolder', explorer: 'shell:MyComputerFolder', 'this pc': 'shell:MyComputerFolder', 'my computer': 'shell:MyComputerFolder' }
const EXE = { notepad: 'notepad.exe', calculator: 'calc.exe', calc: 'calc.exe', paint: 'mspaint.exe', 'task manager': 'Taskmgr.exe', 'control panel': 'control.exe' }
// What a double click only shows. A program or a script is never started as a file.
const SHOWN = /\.(?:txt|md|log|csv|tsv|json|xml|ya?ml|pdf|docx?|odt|rtf|xlsx?|ods|pptx?|odp|epub|html?|svg|png|jpe?g|gif|webp|bmp|tiff?|heic|ico|mp[34]|m4[av]|wav|flac|ogg|opus|aac|mkv|avi|mov|webm|wmv|zip|7z|rar|srt|psd|blend|stl|obj|ics)$/i
const NOISE = /\b(?:uninstall\w*|remove|readme|read me|release notes|license|documentation|manuals?|help|website|web site|faqs?|report a problem|safe mode|debuggable)\b/i

// "Hey, can you open up Chrome for me please" names Chrome. Anything with more to do is not only this and is left to the model.
const ASK = /^\W*(?:(?:hey|hi|ok(?:ay)?|alright|now|and|so|please|pls|alfred|sir)\W+)*(?:(?:can|could|will|would) you (?:please |just |quickly )*|(?:i(?:'d| would) like you to|i want you to|go ahead and|let's|just|quickly|please) )*(open(?: up)?|launch|start(?: up)?|run|fire up|bring up|pull up|go to)\s+(.+?)[\s.!?]*$/i
const TAIL = /[\s,]+(?:for me|please|pls|now|right now|again|real quick|quickly|thanks|thank you|sir|will you|would you|(?:on|in) (?:my|this|the) (?:pc|computer|laptop|machine|(?:default |web )?browser))$/i
const VAGUE = /^(?:it|this|that|them|these|those|one|something|anything|everything|a|an|the|new|up|over|again|file|files|folder|program|app|application|website|site|page|project|link|(?:a|an|another|some|every|each|which|what|how|your)\b.*)$/i
function wants(text) {
  const s = String(text || '').trim().replace(/[\u2018\u2019]/g, "'")
  if (!s || s.length > 160 || /[\n?](?=.*\S)|["`]/.test(s)) return null
  const m = ASK.exec(s)
  if (!m) return null
  let name = m[2].trim()
  for (let was = ''; was !== name;) { was = name; name = name.replace(TAIL, '').trim() }
  if (name.length > 100 || VAGUE.test(name)) return null
  return { name, verb: m[1].toLowerCase().split(' ')[0] }
}
const bare = (name) => String(name).trim().replace(/^["'\u201c]|["'\u201d]$/g, '').replace(/^(?:the|my|a|an)\s+/i, '').replace(/\s+(?:app|application|program|website|site|web page|page)$/i, '').trim()

// ---- what is there
const HEAD = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"
let known, at = 0
function programs(signal) {
  if (process.env.FC_START_LIST) return Promise.resolve(JSON.parse(fs.readFileSync(process.env.FC_START_LIST, 'utf8')))
  if (process.platform !== 'win32') return Promise.resolve([])
  if (known && Date.now() - at < 600000) return known
  at = Date.now()
  const mine = (known = new Promise((done) => execFile(path.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', HEAD + '@(Get-StartApps|%{@{n=$_.Name;id=$_.AppID}})|ConvertTo-Json -Compress'],
    { windowsHide: true, timeout: 20000, maxBuffer: 8e6, encoding: 'utf8', signal }, (_, out) => {
      try { const v = JSON.parse(String(out).replace(/^\uFEFF/, '').trim()); done((Array.isArray(v) ? v : [v]).filter((x) => x?.n && x?.id)) } catch { if (known === mine) known = undefined; done([]) }
    })))
  return known
}
// One letter apart, for a name that was heard and not typed.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false
  let i = 0, j = 0
  while (i < a.length && a[i] === b[i]) i++
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++
  return Math.max(a.length, b.length) - i - j <= 1
}
function score(want, name) {
  const w = flat(want), n = flat(name)
  if (!w || !n) return 0
  if (n === w || joined(n) === joined(w)) return 100
  if (joined(w).length < 3) return 0
  if (n.startsWith(w + ' ')) return 80
  if (w.split(' ').every((x) => n.split(' ').includes(x))) return 70
  if (joined(w).length > 4 && joined(n).startsWith(joined(w))) return 60
  return near(joined(w), joined(n)) ? 50 : 0
}
function pick(want, list) {
  const names = [...new Set([want, ALSO[flat(want)]].filter(Boolean))]
  const all = list.filter((x) => !NOISE.test(x.n) || NOISE.test(want)).map((x) => ({ ...x, s: Math.max(...names.map((n) => score(n, x.n))) })).filter((x) => x.s > 0)
  const top = Math.max(0, ...all.map((x) => x.s)), seen = new Set()
  return all.filter((x) => x.s === top && !seen.has(flat(x.n)) && seen.add(flat(x.n)))
}
const folders = () => {
  let p = {}
  try { p = JSON.parse(process.env.FC_PLACES || '{}') } catch {}
  const home = p.Home || process.env.FC_USER_HOME || os.homedir()
  return { Home: home, ...Object.fromEntries(['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos'].map((k) => [k, path.join(home, k)])), ...p }
}
const WORDS = { download: 'Downloads', document: 'Documents', picture: 'Pictures', photos: 'Pictures', video: 'Videos', 'home folder': 'Home', 'user folder': 'Home' }
const stat = (f) => { try { return fs.statSync(f) } catch { return null } }
// Another computer on the network is not asked, because only looking there already sends it the sign-in.
const remote = (f) => /^[\\/]{2}/.test(f)
function place(name, cwd, places) {
  const n = flat(name).replace(/ (?:folder|directory)$/, ''), drive = /^(?:drive ([a-z])|([a-z])(?: drive)?)$/.exec(n), raw = String(name).trim()
  if (/^(?:project|workspace|current|this)$/.test(n) && cwd) return { kind: 'folder', at: cwd, name: 'the project folder' }
  if (drive && (n.includes('drive') || /^[a-z]:/i.test(raw)) && raw.length < 9) { const at = (drive[1] || drive[2]).toUpperCase() + ':\\'; if (stat(at)) return { kind: 'folder', at, name: 'drive ' + at[0] } }
  const key = WORDS[n] || Object.keys(places).find((k) => k !== 'drives' && k.toLowerCase() === n)
  if (key && typeof places[key] === 'string' && stat(places[key])) return { kind: 'folder', at: places[key], name: key === 'Home' ? 'your own folder' : key }
  if (remote(raw) || /[\x00-\x1f"<>|*?]/.test(raw)) return null
  const tries = path.isAbsolute(raw) ? [raw] : [cwd, places.Desktop, places.Documents, places.Downloads].filter(Boolean).flatMap((d) => [raw, raw.replace(/ (?:folder|directory|file)$/i, '')].map((x) => path.resolve(d, x)))
  for (const f of tries) { const s = !remote(f) && stat(f); if (s) return { kind: s.isDirectory() ? 'folder' : 'file', at: f, name: path.basename(f) || f } }
  return null
}
function address(name) {
  const s = String(name).trim().replace(/ dot (?=\w)/gi, '.')
  if (/^http:\/\//i.test(s) || /^https:\/\//i.test(s)) { try { const u = new URL(s); return u.username || u.password ? null : u.href } catch { return null } }
  // "report.md" is a file, although such an ending exists on the web as well.
  return /^(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|gov|edu|ai|app|info|tv|gg|me|eu|co|uk|de|ca|us|fr|es|it|nl)(?:\/[^\s]*)?$/i.test(s) ? 'https://' + s : null
}
// One thing that fits the name, or a few to choose from.
async function find(name, { cwd, places = folders(), signal } = {}) {
  const said = String(name || '').trim(), want = bare(said), n = flat(want)
  if (!n || said.length > 1000) return { none: true }
  const url = address(said) || address(want)
  if (url) return { kind: 'page', at: url, name: new URL(url).hostname.replace(/^www\./, '') }
  if (/\b(?:folder|directory)$/i.test(want) || /[\\/]|\.\w{1,5}$/.test(want) || /^(?:drive [a-z]|[a-z] drive|downloads?|documents?|pictures|desktop|music|videos|project)$/.test(n)) { const p = place(want, cwd, places); if (p) return p }
  const page = /\b(?:website|site|web page)$/i.test(said) && SITES[n]
  if (page) return { kind: 'page', at: page, name: want }
  const hits = pick(want, await programs(signal)), exact = hits[0]?.s === 100
  if (hits.length === 1 && (exact || !(OWN[n] || EXE[n] || SITES[n]))) return { kind: 'program', at: hits[0].id, name: hits[0].n }
  if (OWN[n]) return { kind: 'shell', at: OWN[n], name: want }
  if (EXE[n]) return { kind: 'exe', at: EXE[n], name: want }
  if (SITES[n]) return { kind: 'page', at: SITES[n], name: want }
  if (hits.length > 1) return { several: hits.slice(0, 6).map((x) => x.n) }
  return place(want, cwd, places) || { none: true }
}

// ---- starting it
function launch(thing, start) {
  const explorer = path.join(system, 'explorer.exe'), web = (u) => start(path.join(system, 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', u])
  if (process.platform === 'darwin') return start('open', [thing.at])
  if (process.platform !== 'win32') return start('xdg-open', [thing.at])
  if (thing.kind === 'page') return web(thing.at)
  if (thing.kind === 'exe') return start(path.join(system, 'System32', thing.at), [])
  if (thing.kind === 'program') {
    // A game from a store stands in the start menu as a link.
    if (/^https?:\/\//i.test(thing.at)) return web(thing.at)
    if (/^(?:steam|com\.epicgames\.launcher|uplay|origin2?|battlenet|goggalaxy|link2ea):/i.test(thing.at)) return web(thing.at)
    return start(explorer, [`"shell:AppsFolder\\${thing.at.replace(/"/g, '')}"`], true)
  }
  // Explorer splits what it is handed at a comma, so the whole stands in quotes.
  return start(explorer, [`"${thing.at}"`], true)
}
async function open(name, { cwd, start, signal } = {}) {
  let list = [String(name || '').trim()], found = [await find(list[0], { cwd, signal })]
  // "Chrome and Spotify" are two, "Command and Conquer" is one.
  if (found[0].none && / and |, /i.test(list[0])) {
    list = list[0].split(/,\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean).slice(0, 5)
    found = []
    for (const x of list) found.push(await find(x, { cwd, signal }))
  }
  const done = [], not = []
  for (const [i, x] of found.entries()) {
    if (x.none) not.push(`Nothing called "${list[i]}" was found on this computer.`)
    else if (x.several) not.push(`More than one thing fits "${list[i]}": ${x.several.join(', ')}.`)
    else if (x.kind === 'file' && !SHOWN.test(x.at)) not.push(`${x.name} is a program or a kind of file that is not opened this way.`)
    else { launch(x, start); done.push(x) }
  }
  const names = done.map((x) => x.name), all = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]
  const text = [all && `Opened ${all}.`, ...not, not.some((x) => x.startsWith('More')) && 'Which one should it be?'].filter(Boolean).join(' ')
  return { ...(done.length ? { opened: names } : { error: text }), text }
}
// Whether a request names only things that are there, so that no model has to work out the step.
async function sure(text, { cwd, places, signal } = {}) {
  const w = wants(text)
  if (!w) return null
  const one = async (n) => { const x = await find(n, { cwd, places, signal }); return !x.none && !x.several && !(x.kind === 'file' && !SHOWN.test(x.at)) && (!/^(?:run|start)$/.test(w.verb) || x.kind === 'program' || x.kind === 'exe' || x.kind === 'shell') }
  if (await one(w.name)) return w.name
  const list = w.name.split(/,\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean)
  if (list.length < 2 || list.length > 5) return null
  for (const x of list) if (!(await one(x))) return null
  return w.name
}
// The answer after such a step, or nothing when it did not work and the model has to look for another way.
function said(result) {
  try { const v = JSON.parse(typeof result === 'string' ? result : (result || []).map((p) => p.text || '').join('')); return v.opened?.length ? v.text : '' } catch { return '' }
}
module.exports = { said, wants, find, pick, open, sure, address, launch, place, folders }
