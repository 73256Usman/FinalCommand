'use strict'
// Short facts next to a result, at the moment when they still help:
// a number that stands in no source and was never calculated, and files of a list that were left out.
const path = require('node:path')
const { typed } = require('./places.cjs')
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const parse = (v) => { try { return JSON.parse(v || '{}') } catch { return {} } }
const person = (m) => m.role === 'user' && !/^\s*</.test(text(m))
const DATA = /\.(?:json|csv|tsv|md|txt|xml|ya?ml|html?)$/i
const FAILED = /^\s*(?:<[a-z_]+>)?\s*Error\b/i
// "4,096,502.27", "4.096.502,27" and "4096502.27" are one number.
function plain(s) {
  return s.replace(/(?<=\d)[,\u00a0\u202f'](?=\d{3}(?!\d))/g, '').replace(/(?<![\d.])(\d{1,3}(?:\.\d{3})+),(\d{1,2})(?!\d)/g, (_, a, b) => a.replaceAll('.', '') + '.' + b).replace(/(?<![\d.,])(\d+),(\d{1,2})(?![\d,])/g, '$1.$2')
}
// What the app itself reports beside a result: how long it took, ids, the folder of the person. No fact stands there.
const bare = (s) => s.replace(/\\?"(?:durationMs|exitCode|elapsed\w*)\\?":\s*[\d.]+/g, ' ').replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b|[a-z]:[\\/]+users[\\/]+[^\\/\s"']+/gi, ' ')
// Reminders of the harness repeat the words of the model, scripts included, so they are no source.
const REPEATS = /^\s*(?:<system-reminder>\s*)?(?:You are repeating the exact same tool call|Repeated tool call detected:)/
function collect(into, value) {
  for (const n of value.match(/\d[\d.,\u00a0\u202f']*/g) || []) {
    for (const x of plain(n).match(/\d+(?:\.\d+)?/g) || []) into.add(Number(x))
    // A date such as 14.11.2026 or a version is made of its parts.
    if (/[.,]/.test(n)) for (const x of n.match(/\d+/g)) into.add(Number(x))
  }
}
// Known as it stands or rounded. Percent and "4.1 million" are only compared where they are written.
function known(n, digits, seen, unit = '') {
  if (seen.has(n)) return true
  const step = 10 ** -digits / 2 + 1e-9
  const scales = [1]
  if (unit === '%') scales.push(100)
  else if (/^k|^th/i.test(unit)) scales.push(0.001)
  else if (/^m/i.test(unit)) scales.push(0.000001)
  else if (n < 1) scales.push(0.01)
  for (const x of seen) for (const f of scales) if (Math.abs(x * f - n) <= step && (digits || Math.abs(n) >= 10)) return true
  return false
}
// Event 4624, port 4444 and status 403 are names that everybody knows. Nothing was calculated there. "Total events: 4820" and "4705 mails" are counts.
const NAME = String.raw`(?![.,]?\d|\s+(?!(?:is|are|was|were|means|shows?|marks?|records?|stands?|and|or|for|would|in|on|at|from|came|to)\b)[a-z])`
const LABEL = new RegExp(String.raw`\b(?:event[ _]?(?:ids?|codes?)\W{0,3}\d{1,5}|event \d{4}|events \d{4}(?=,| and | or |\/)|(?:ports?|pids?|process ids?|(?:error|exit|status) codes?)\W{0,3}\d{1,5}|(?:status|http)\W{0,3}[1-5]\d\d)(?![.,]?\d)(?:(?:,? (?:or|and) |, |\/)\d{4}\b` + NAME + ')*', 'gi')
// A report that names one event by its number may name the well-known others without the word.
const EVENT = /\bevent(?:[ _]?(?:ids?|codes?)\W{0,3}| )\d{4}\b/i, KNOWN = new RegExp(String.raw`(?<![$€£]\s?)\b(?:4[67]\d\d|1102|7045|410[34]|51(?:40|45|56))\b` + NAME, 'g')
// Numbers that say something: with decimals, or with three digits and more. Years and round sizes do not count.
function claims(value) {
  // A Sigma rule is made of event ids and thresholds. Nothing in it was calculated.
  if (/^logsource:/m.test(value) && /^\s*(?:detection|condition):/m.test(value)) return []
  const shown = plain(value.replace(/<(style|script)\b[\s\S]*?<\/\1>|<[^>]+>|https?:\/\/\S+|#[0-9a-f]{3,8}\b/gi, ' '))
  const out = []
  for (const m of (EVENT.test(shown) ? shown.replace(KNOWN, ' ') : shown).replace(LABEL, ' ').matchAll(/(?<![\w.:/#-])\d+(?:\.\d+)?(?:\s?(%|k\b|thousand|m\b|million|mn\b))?(?![\w:/]|\.\d|-\d)/gi)) {
    const word = m[0].match(/^[\d.]+/)[0], n = Number(word), digits = word.split('.')[1]?.length || 0
    if ((!digits && n < 100) || (!digits && n >= 1900 && n <= 2100) || digits > 6) continue
    out.push([word, n, digits, m[1]])
  }
  return out
}
// Lists of files that a tool has shown, each with the files that were opened since.
function listing(said) {
  const rows = said.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[^<>|"*?]{1,240}\.\w{1,5}$/.test(s) && !/\s{2,}|^\w+:\s/.test(s))
  return rows.length >= 6 && rows.length <= 400 ? [...new Set(rows)] : null
}
const me = () => { try { return require('node:os').userInfo().username } catch { return 'user' } }
// Older Windows programs and "> file" in PowerShell do not write UTF-8. A log is still a text when a crash left zero bytes in it.
function lettering(file, old) {
  const fs = require('node:fs'), b = Buffer.alloc(4096)
  let n = 0
  try { const fd = fs.openSync(file, 'r'); try { n = fs.readSync(fd, b, 0, 4096, 0) } finally { fs.closeSync(fd) } } catch { return }
  if (/^(?:fffe|feff)/.test(b.toString('hex', 0, 2))) return { said: 'in UTF-16', code: 'utf-16' }
  if (old) return b.subarray(0, n).includes(0) ? undefined : { said: 'in an older Windows encoding', code: 'cp1252' }
  if (/\.log(?:\.\d+)?$/i.test(file)) return { said: 'with zero bytes in it, as a crash can leave them', code: 'utf-8' }
}
const base = (s) => s.replace(/\\+/g, '/').split('/').at(-1).toLowerCase()
// Speech that a script looks for, and any recording that it opens.
const SPEECH = /\b(?:speech_recognition|\w*whisper|vosk|pocketsphinx|recognize_\w+|\w*transcri\w*)\b/i, SOUND = /\b(?:pydub|librosa|soundfile|torchaudio|wave)\b|\.(?:wav|m4a|mp3|flac|ogg|webm|mp4)\b/i

// Result files that the request names, and which of them a step has worked on.
const wanted = (messages, turn) => {
  const ask = messages.findLast(person)
  if (!ask) return []
  const said = typed(text(ask))
  if (turn?.wanted?.said === said) return turn.wanted.files
  const files = require('./harness-intel.cjs').requestedFiles(require('./long-check.cjs').original(said))
  if (turn) turn.wanted = { said, files }
  return files
}
// Whether a file is a result that the request wants made. An older pattern reads größe.txt as e.txt, so a name counts as well when it was cut at an umlaut.
const isResult = (name, results) => { const low = name.toLowerCase(); return results.some((r) => { const b = base(r); return low === b || (low.endsWith(b) && /[^\x00-\x7f]$/.test(low.slice(0, -b.length))) }) }
function elsewhere(said, folder, results = []) {
  const lost = /(?:cannot (?:read|open|find)|no such file[^"'\n]*?|not found:?|does not exist:?)\s*\\*["']([^"'\n]+?)\\*["']/i.exec(said)?.[1]
  if (!lost || !/not found|no such file|does not exist|cannot find/i.test(said)) return ''
  const name = path.basename(lost.replace(/\\+/g, '/')), at = require('./file-place.cjs').all(folder, name)
  // "The überweisungen file" is called "Überweisungen (März) – final v2.csv". Without a hint, the model gives up and asks for the path.
  if (!at.length) {
    const near = isResult(name, results) ? [] : require('./file-place.cjs').alike(folder, name)
    return near.length ? `\nNo file here has exactly this name. Files with a similar name: ${near.map((f) => `"${f}"`).join(', ')}. If the request clearly means one of them, use it with its name exactly as it stands here, and say which one it was. If not, name these to the person.` : ''
  }
  return `\nIt is not in that folder. ${at.length > 1 ? 'Files with this name' : 'The file with this name'} in the project: ${at.slice(0, 4).map((x) => path.relative(folder, x).replaceAll('\\', '/')).join(', ')}. Use ${at.length > 1 ? 'the right one' : 'this path'}.`
}
// Asked to open or read a file that is not there, a model likes to write one and then shows its own invention.
const MAKES = /\b(?:create|creating|new|start|set up|add|append|log|otherwise|if (?:it|there|you|none))\b/i
function absent(said, asked, folder) {
  if (!asked || !/not found|no such file|does not exist|cannot find/i.test(said)) return ''
  const results = require('./harness-intel.cjs').requestedFiles(asked)
  // Letters such as ü belong to a name. Chinese and other writing without capitals often stands right before one, with no space.
  const gone = [...asked.matchAll(/(?<![\p{Ll}\p{Lu}\p{M}\w@/\\-])(?:[\p{Ll}\p{Lu}\p{M}\w-]+[\\/])*[\p{Ll}\p{Lu}\p{M}\w-][\p{Ll}\p{Lu}\p{M}\w.-]*\.(?!com\b|org\b|net\b|io\b)[a-z]\w{1,4}\b/giu)].map((m) => path.basename(m[0].replaceAll('\\', '/')))
    .find((n) => said.toLowerCase().includes(n.toLowerCase()) && !MAKES.test(asked.replaceAll(n, ' ')) && !isResult(n, results) && !require('./file-place.cjs').all(folder, n).length)
  if (!gone) return ''
  const near = require('./file-place.cjs').alike(folder, gone)
  return `\n${gone} is not in this project, and the request only asks for the one that exists. Do not write a file with this name, and do not make up what it says. ` +
    (near.length ? `Files with a similar name: ${near.join(', ')}. If one of them is clearly meant, use it and say which one it was. If not, tell the person that ${gone} was not found and name these.` : `No file has a similar name either. So the true answer is: I could not find ${gone} in this project. Where is it saved?`)
}
const few = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '')

// How many rows of a typed table repeat what a result has shown. 0 for short ones and for the model's own ideas.
function copied(file, value, messages, until) {
  let first = []
  try {
    const all = require('./coverage.cjs').cells(file, value)
    if (all.length < 25) return 0
    first = all.map((r) => r.map((v) => String(v ?? '').trim()).find((v) => v.length > 2)).filter(Boolean)
  } catch { return 0 }
  const shown = messages.slice(0, messages.indexOf(until)).filter((m) => m.role === 'tool').map(text).join('\n').toLowerCase()
  return first.length >= 25 && first.filter((v) => shown.includes(v.toLowerCase())).length >= first.length * 0.6 ? first.length : 0
}
// Names in a typed table that no message, file or result has ever shown. A small model that saw five
// of fifteen suppliers writes the other ten by feeling, and every one of them looks right.
const WORD = /\p{Lu}[\p{L}'’-]{3,}/gu
const FREE = /\b(?:samples?|examples?|demo|fake|dummy|fictional|fictitious|made[- ]up|invent|mock|placeholder|test data|random|imagin\w*|brainstorm\w*|ideas?|suggest\w*|translat\w*|names? for|come up with)\b/i
const learn = (into, value) => { for (const w of value.match(/[\p{L}][\p{L}'’-]{3,}/gu) || []) into.add(w.toLowerCase()) }
// A field or column called "type" holds a word of a format or of a list, such as Domain-Name in STIX or Polygon in GeoJSON, and no name.
const KIND = /(?:^|[^A-Za-z])(?:[Tt]yp(?:es?)?|TYPES?)$|[a-z]Types?$/
function columns(file, value) {
  const out = new Map(), add = (k, v, name = k) => KIND.test(name) || out.set(k, [...(out.get(k) || []), v])
  if (/\.(?:csv|tsv)$/i.test(file)) {
    const cut = /\.tsv$/i.test(file) ? /\t/ : /,(?=(?:[^"]*"[^"]*")*[^"]*$)/
    const [head, ...rows] = value.trim().split(/\r?\n/).slice(0, 2000).map((row) => row.split(cut).map((c) => c.replace(/^\s*"|"\s*$/g, '').trim()))
    for (const row of rows) row.forEach((c, i) => add(i, c, head[i]))
  } else if (/\.json$/i.test(file)) {
    // An indicator of STIX has a title and a description that its writer gives. What lies in it may repeat the title. Another name in there is a name.
    const walk = (x, k, title) => { if (Array.isArray(x)) x.forEach((y) => walk(y, k, title)); else if (x && typeof x === 'object') for (const [n, y] of Object.entries(x)) walk(y, n, x.type === 'indicator' ? String(x.name) : title); else if (typeof x === 'string' && !(title && (k === 'description' || (k === 'name' && x.startsWith(title))))) add(k, x) }
    try { walk(JSON.parse(value), '') } catch {}
  } else if (/\.md$/i.test(file)) {
    let head
    for (const line of value.split(/\r?\n/)) {
      if (!/^\s*\|.*\|\s*$/.test(line)) { head = null; continue }
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.replace(/[*_`]/g, '').trim())
      if (head && !/^[\s|:-]+$/.test(line)) cells.forEach((c, i) => add(i, c, head[i]))
      head ||= cells
    }
  }
  return out
}
function strangers(file, value, words) {
  const out = []
  for (const cells of columns(file, value).values()) {
    const short = cells.filter((c) => c && c.length <= 60 && WORD.test(c) | (WORD.lastIndex = 0))
    // A label such as "High" stands in many rows. A name stands for one thing.
    const once = short.filter((c) => short.indexOf(c) === short.lastIndexOf(c))
    const odd = once.filter((c) => (c.match(WORD) || []).some((w) => !words.has(w.toLowerCase())))
    // A table in a text is often the writer's own wording. There, real names have to stand next to the strange ones.
    if (odd.length >= 3 && (odd.length < once.length || !/\.md$/i.test(file))) out.push(...odd)
  }
  return [...new Set(out)]
}
// What a file says, as far as that can be read without a program.
function content(file, kind = file) {
  const fs = require('node:fs')
  try {
    if (fs.statSync(file).size > 3e6) return ''
    if (/\.(?:docx|xlsx|xlsm|pptx)$/i.test(kind)) {
      const z = require('./defects.cjs').unzip(file)
      if (!z) return ''
      const parts = z.names.filter((n) => /^(?:word\/document|xl\/sharedStrings|xl\/worksheets\/[^/]+|ppt\/slides\/slide\d+)\.xml$/.test(n)).slice(0, 60)
      // Only what stands between the tags. Sizes and row numbers are no statements.
      return parts.map((n) => [...z.read(n).matchAll(/<(?:w:t|a:t|t|v)(?:\s[^>]*)?>([^<]*)</g)].map((m) => require('./defects.cjs').plain(m[1])).join(' ')).join('\n')
    }
    const value = fs.readFileSync(file, 'utf8')
    return value.includes('\0') ? '' : value
  } catch { return '' }
}
// Numbers in a file that the model typed and that nothing has shown or calculated.
function typedNumbers(file, turn, code = null) {
  if (!turn) return []
  const loose = code || turn.loose
  if (!loose?.size) return []
  const seen = turn.numbers || new Set()
  // "101,120.5" in a .csv file is two cells and not 101120.5. In quotes it is one, and beside semicolons the comma stands in the number.
  const whole = content(file), value = /\.csv$/i.test(file) && !/^[^\n]*;/.test(whole) ? whole.replace(/"[^"\n]*"|,/g, (s) => (s === ',' ? ' , ' : s)) : whole
  const odd = claims(value).filter(([, n, d, u]) => loose.has(n) && !known(n, d, seen, u))
  if (!odd.length) return []
  // "Three months' rent" beside the rent: a small multiple of a proven number in the same row is right as it stands.
  const lines = value.split('\n').map((l) => claims(l).map(([, n]) => n))
  const multiple = (n) => lines.filter((l) => l.includes(n)).every((l) => l.some((x) => x !== n && x > 0 && seen.has(x) && Number.isInteger(Number((n / x).toFixed(9))) && n / x <= 12))
  return [...new Set(odd.filter(([, n]) => !(n >= 1 && multiple(n))).map(([s]) => s))]
}
// The text of every value in a script. Calls and names of variables are no statements.
const literals = (code) => [...code.matchAll(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g)].map((m) => m[0]).join('\n')
// What the model typed into the cells of a new workbook or onto its slides. A formula is worked out by the workbook.
function typedInto(f, input) {
  if (f?.name !== 'doc_analytics' || !/^build_/.test(require('./pro-workbench.cjs').meant(input))) return
  const out = [], walk = (v) => { if (typeof v === 'string' && /^\s*[[{]/.test(v)) { try { return walk(JSON.parse(v)) } catch {} } if (v && typeof v === 'object') Object.values(v).forEach(walk); else if (v !== undefined && !/^\s*=/.test(String(v))) out.push(String(v)) }
  walk([input.sheets, input.slides, input.headers, input.rows])
  return out.join('\n')
}
// The files that a step made or changed, from its own report.
// A page is source code and also the result that the person opens.
const PAGE = /\.html?$/i
const SOURCE = /\.(?:py|js|cjs|mjs|ts|tsx|jsx|html?|css|bat|ps1|sh)$/i
function results(name, input, said, folder) {
  const out = new Set(), cwd = path.resolve(folder, /^\s*\{\s*"ranIn":/.test(said) ? '.' : String(input.cwd || '.'))
  const add = (s, from = cwd) => { const f = path.resolve(from, s); try { if (require('node:fs').statSync(f).isFile()) return out.add(f) } catch {} }
  if (name === 'write' || name === 'edit') add(String(input.file_path || ''), folder)
  const report = /"fileChanges":\s*(\[(?:"(?:[^"\\]|\\.)*",?\s*)*\])/.exec(said)
  if (report) for (const line of parse(report[1])) {
    // "saved plan.xlsx, but NOTHING in it is different": what was wrong with it still is.
    const m = /^(?:created|changed|moved .+? to) (.+)$/.exec(line) || /^saved (.+), but NOTHING in it is different/.exec(line)
    if (m) add(m[1]) || add(m[1].split(' (')[0]) || line.split(' to ').some((_, i, all) => line.startsWith('moved ') && i && add(all.slice(i).join(' to ')))
  }
  for (const m of said.matchAll(/"(?:converted|created)":\s*("(?:[^"\\]|\\.)*")/g)) add(String(parse(m[1])), folder)
  // The parts of a PDF that was split.
  const parts = /"created":\s*(\[(?:\s*"(?:[^"\\]|\\.)*",?)+\s*\])/.exec(said)
  if (parts) for (const f of [parse(parts[1])].flat()) if (typeof f === 'string') add(f, folder)
  return [...out]
}
// What still stands in the files at the end of a job.
function invented(turn, folder) {
  const out = []
  for (const [file, own] of turn?.scripted || []) {
    const names = strangers(file, content(file), turn.words).filter((c) => (c.match(WORD) || []).some((w) => own.has(w.toLowerCase()) && !turn.words.has(w.toLowerCase())))
    if (names.length >= 3) out.push({ file, name: base(file), names })
  }
  for (const file of turn?.typed || []) {
    try {
      const full = path.resolve(folder, file), names = strangers(full, require('node:fs').readFileSync(full, 'utf8'), turn.words)
      if (names.length) out.push({ file: full, name: base(file), names })
    } catch {}
  }
  return out
}
// Does this script read the file, or does it only write it? A made up value that is read back is still made up.
function readsBack(code, name) {
  const low = String(code || '').toLowerCase(), esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (let at = low.indexOf(name); at >= 0; at = low.indexOf(name, at + 1)) {
    if (/[\w.-]/.test(low[at - 1] || '')) continue
    const before = low.slice(Math.max(0, at - 160), at).split('\n').at(-1), after = low.slice(at + name.length, at + name.length + 60)
    if (/^["'][)\s]*,\s*(?:mode\s*=\s*)?["'][rb+]*[wax]/.test(after) || /^["']\s*\)+\s*\.(?:write|open\(\s*["'][wax])/.test(after)) continue
    if (/(?:\bto_\w+|\bsave\w*|\bwrite\w*|\bprint)\([^()]*$/.test(before)) continue
    const held = /^\s*(\w+)\s*=[^=]/.exec(before)?.[1]
    if (held) {
      const v = esc(held), writes = new RegExp(`open\\(\\s*${v}\\s*,\\s*(?:mode\\s*=\\s*)?["'][rb+]*[wax]|\\b${v}\\.write|(?:to_\\w+|save\\w*)\\(\\s*${v}\\b`), reads = new RegExp(`open\\(\\s*${v}\\s*(?:\\)|,\\s*(?:mode\\s*=\\s*)?["']r|,\\s*(?:encoding|newline))|read\\w*\\(\\s*${v}\\b|\\b${v}\\.read`)
      if (writes.test(low) && !reads.test(low)) continue
    }
    return true
  }
  return false
}
// The code of a step together with the script files that it starts.
function withFiles(code, input, folder) {
  const names = new Set([input.file, input.path, ...[...String(code).matchAll(/[\w./\\:-]+\.py\b/g)].map((m) => m[0])].filter((x) => /\.py$/i.test(String(x || ''))))
  return [code, ...[...names].slice(0, 4).map((x) => { try { return require('node:fs').readFileSync(path.resolve(folder || '.', String(input.cwd || '.'), x), 'utf8').slice(0, 200000) } catch { return '' } })].join('\n')
}
// The line at which the last script stopped, with the reason.
function stopped(said) {
  const err = String(parse(said)?.stderr || '')
  const all = [...err.matchAll(/^[ \t]+(\S[^\n]*)\r?\n[ \t]*[~^]+[ \t]*\r?$/gm)], why = /^(\w+(?:Error|Exception)\b[^\r\n]*)/m.exec(err)?.[1]
  return all.length && why ? { line: all.at(-1)[1].trim().slice(0, 200), why: why.slice(0, 160) } : null
}
const LOOK = 'Names are never filled in from the pattern of the others.'

// Windows opens a browser with a missing page without any error. Then the answer says that the page is open.
function notThere(command, folder) {
  if (!/(?:^|[;&|\n{(])\s*(?:cmd(?:\.exe)?\s+\/c\s+)?(?:Start-Process|saps|start|Invoke-Item|ii|explorer(?:\.exe)?)\s/i.test(command)) return ''
  const fs = require('node:fs'), gone = []
  for (const m of command.matchAll(/(["'])((?:(?!\1)[^\r\n])+)\1|[^\s"',;|]+/g)) {
    let s = (m[2] ?? m[0]).replace(/^file:\/*/i, '')
    if (/[$*?<>|%]/.test(s) || !/\.(?:html?|pdf|docx?|xlsx?|pptx?|csv|txt|md|png|jpe?g|gif|svg|mp[34])$/i.test(s) || /^[a-z][a-z\d+.-]+:/i.test(s) || /^\\\\/.test(s)) continue
    if (!/^[a-z]:[\\/]/i.test(s) && !folder) continue
    if (!fs.existsSync(path.resolve(folder || '.', s))) gone.push(path.basename(s))
  }
  return gone.length ? `\n${few([...new Set(gone)], 4)} does not exist, so nothing useful was opened. Do not say that it is open. Create the file first, then open it.` : ''
}
// An attached file lies outside the project. Without its path the model calculates from whatever lies nearby.
function attached(messages) {
  const found = new Set()
  // The app puts its record of the attached files into the message of the person, so only that is read here.
  for (const m of messages) if (person(m)) for (const x of text(m).matchAll(/\\?"readOnlyCopy\\?":\s*\\?"((?:[^"\\]|\\.)+?)\\?"/g)) found.add(x[1].replace(/\\+/g, '/'))
  return found.size ? `the attached file (${[...found].slice(-4).join(', ')})` : 'the source the request is about (never on another file that only lies nearby)'
}
// "Permission denied" has several reasons, and the person can only do something about the right one.
function closed(file) {
  const fs = require('node:fs')
  try {
    const info = fs.statSync(file), name = base(file)
    if (info.isDirectory()) return `\n${name} is a folder and no file, so nothing can be written under this name.`
    return info.mode & 0o200 ? `\n${name} is there already and is not write-protected. Another program such as Excel or Word may have it open, or this Windows account may not change it. Say that in one sentence and offer a new name.` : `\n${name} is there already and is marked as read-only (write-protected), and that is the reason. Say that in one sentence and offer to save under another name. Do not take the mark away without being asked: right click, Properties, Read-only.`
  } catch { return fs.existsSync(path.dirname(file)) ? `\nThere is no ${base(file)} yet, so it is the folder that this Windows account may not write to. Say that and offer another folder.` : '' }
}
function annotate(messages, turn, folder) {
  const gaps = require('./open-gaps.cjs')
  const notes = turn ? (turn.notes ??= new Map()) : new Map()
  const seen = new Set(turn?.numbers || [])
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function]))
  // An attached table is a source like one that a step has read, also for the very first script.
  let lists = [], data = messages.some((m) => person(m) && /\\?"readOnlyCopy\\?":\s*\\?"[^"]+?\.(?:csv|tsv|xls[xm]?|json|pdf|docx|txt)\\?"/i.test(text(m))), changed = false
  const before = []
  const goals = wanted(messages, turn), saved = turn ? (turn.savedFiles ??= new Set()) : new Set(), pieces = new Map()
  let since = 0, runs = []
  const words = turn ? (turn.words ??= new Set()) : new Set(), learned = turn ? (turn.learned ??= new WeakSet()) : new WeakSet()
  const ask = typed(text(messages.findLast(person) || {}))
  const lost = turn ? (turn.lost ??= new Set()) : new Set(), told = turn ? (turn.toldLost ??= new Set()) : new Set()
  const looseAt = turn ? (turn.looseAt ??= new Map()) : new Map()
  const doubt = (file, list) => { const key = base(String(file)), had = looseAt.get(key) || new Set(); looseAt.set(key, had); for (const x of list) loose.add(Number(x)), had.add(Number(x)) }
  let material = false, lastCode = ''
  // Files whose numbers were named as not proven, and those that a script has looked at since.
  const named = new Set(), looked = new Set()
  const turned = new Map()
  if (turn) require('./as-asked.cjs').begin(turn.at)
  const loose = turn ? (turn.loose ??= new Set()) : new Set(), scripted = turn ? (turn.scripted ??= new Map()) : new Map()
  const whole = () => require('./long-check.cjs').original(ask)
  // In a long request the word "empty" stands somewhere without meaning this file.
  const partOf = (file) => { const large = require('./long-check.cjs'); return large.isLong(whole()) ? large.about(whole(), file, 6000).join('\n') : whole() }
  // A file that the model filled itself says nothing new when it is read back. With a real source beside it, it does.
  const ownOnly = (args) => {
    const low = args.replace(/\\+/g, '/').toLowerCase(), names = [...low.matchAll(/[\w.()-]+\.(?:json|csv|tsv|md|txt|xlsx|docx|pptx|html?|xml)\b/g)].map((m) => m[0])
    const mine = new Set([...(turn?.typed || []), ...scripted.keys()].map((x) => base(String(x))))
    return names.length > 0 && names.every((x) => mine.has(x))
  }
  // In a long request, only what it says about this file counts.
  const free = (file) => FREE.test(ask.length < 1500 ? ask : require('./long-check.cjs').about(require('./long-check.cjs').original(ask), file).join('\n'))
  const asking = messages.findLastIndex(person)
  const out = messages.map((m, at) => {
    if (person(m)) (lists = []), (since = 0), (runs = []), pieces.clear()
    if (m.role === 'assistant') {
      // What a script holds was typed by the model, so it proves nothing. Its output does.
      // An answer the person has got before is what the next request speaks of: "save the approved total".
      if (at < asking && !m.tool_calls?.length) collect(seen, bare(text(m)))
      return m
    }
    const said = text(m)
    if (m.role !== 'tool') {
      if (REPEATS.test(said)) return m
      collect(seen, bare(said))
      if (!learned.has(m)) learned.add(m), learn(words, said)
      return m
    }
    const f = calls.get(m.tool_call_id)
    const input = f ? parse(f.arguments) : {}
    const bad = FAILED.test(said)
    let note = ''
    const cells = typedInto(f, input)
    if (f?.name === 'write' || f?.name === 'edit' || cells !== undefined) {
      const file = cells === undefined ? String(input.file_path || '') : require('./pro-workbench.cjs').output(input) || 'the new file'
      if (!bad && data && (DATA.test(file) || cells !== undefined)) {
        // In an edit only what is new counts. The rest stood there before.
        const stood = new Set(claims(String(input.old_string ?? '')).map(([s]) => s))
        const guess = claims(String(cells ?? input.content ?? input.new_string ?? '')).filter(([s, n, d, u]) => !stood.has(s) && !known(n, d, seen, u)).map(([s]) => s)
        const odd = [...new Set(guess)]
        doubt(file, odd)
        // Real sources were read, and still the values of an asked file come from nowhere: that is no example.
        if (odd.length >= 3 && material && (cells !== undefined || /\.(?:json|csv|tsv)$/i.test(file)) && goals.some((g) => base(g) === base(file)) && !free(file))
          note += `\nMade up: ${few(odd, 8)} in ${base(file)} stand in nothing that was read, and no script has calculated them. A file with made up numbers is worse than an open one. Write it again now with run_python: read the source, calculate every value there and print how many entries each one rests on. If the last script found too little, repair its search. Do this before any other task, and use this file for nothing until then.`
        // Without a source there is nothing to compare an invented measurement with. Said after each small correction, it cost three rounds of script and edit (issue 420).
        else if (odd.length && !(f.name === 'edit' && !material && looked.has(base(file)))) {
          named.add(base(file))
          note += `\nNot proven: ${odd.slice(0, 8).join(', ')}${odd.length > 8 ? ` and ${odd.length - 8} more` : ''} in ${base(file)} stand in no file, message or result so far. If ${odd.length > 1 ? 'they come' : 'it comes'} from your own calculation, do that calculation now with run_python on ${attached(messages)} and correct the file. If ${odd.length > 1 ? 'they are' : 'it is'} only an example or a setting, go on.`
        }
        // A search came back empty, and still the field has a value.
        const value = String(input.content ?? input.new_string ?? '')
        const blind = [...lost].filter((t) => {
          if (told.has(t) || !/[a-z]{3}/i.test(t)) return false
          const m = new RegExp('(?:^|[\\s"{,|*])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ _-]') + '["*]*\\s*[:=|]\\s*(\\{[^{}]*\\}|"[^"\\n]*"|[^,\\n|]+)', 'i').exec(value)
          return m && !/^["\s{]*(?:null|none|n\/?a|unknown|not found|missing|-|—|")?["\s}]*$|\b(?:not found|unknown|null|not stated)\b/i.test(m[1])
        })
        if (blind.length) {
          blind.forEach((t) => told.add(t))
          note += `\nWithout a source? The last search for ${few(blind.map((t) => '"' + t + '"'), 6)} found nothing, but ${base(file)} has a value for ${blind.length > 1 ? 'them' : 'it'}. Look again with other words or read the pages. If it really stands nowhere, write that it was not found instead of a value.`
        }
        // A long table that repeats what results have shown was copied line by line, and copies lose lines.
        const list = f.name === 'write' && /\.(?:csv|tsv|json)$/i.test(file) ? copied(file, value, messages, m) : 0
        if (list) note += `\nTyped by hand: you copied ${list} rows into ${base(file)}. Lines get lost and changed that way, and nobody sees it. Write this file again with run_python: read the source in the script, or take the script that already had these rows, save them from there and print how many rows were written.`
        if (!free(file)) {
          // The file as it is now: an edit shows only a part of a table.
          const names = strangers(file, String(input.content ?? input.new_string ?? ''), words)
          if (turn) (turn.typed ??= new Set()).add(file)
          if (names.length)
            note += `\nInvented? ${few(names, 10)} in ${base(file)} stand in no message, file or result so far. ${LOOK} Get them from the source now, best with run_python over all of it so that nothing is cut, and write the file again. Only if they are your own wording and not facts, go on.`
        }
      }
      // The report of a new workbook repeats what was typed into it. Only what its formulas give is new.
      if (cells !== undefined && !bad) {
        const got = new Set(), own = new Set()
        collect(got, bare(said)), collect(own, cells)
        for (const n of got) if (!own.has(n)) seen.add(n)
      }
    } else if (!bad) {
      // What a script prints only because it was typed into the script is not a result.
      const code = /^(?:run_python|pwsh|bash)$/.test(f?.name) ? String(input.code ?? input.command ?? '') : ''
      // A script that is only corrected runs again as a whole.
      if (f?.name === 'run_python') {
        if (Array.isArray(input.change)) for (const c of input.change) lastCode = lastCode.replace(String(c?.old ?? ''), () => String(c?.new ?? ''))
        else lastCode = withFiles(code, input, folder)
      }
      const ran = f?.name === 'run_python' ? lastCode : code ? withFiles(code, input, folder) : ''
      const got = new Set(), inCode = new Set(), codeWords = new Set()
      // '"125000": not found' only repeats what was searched for.
      for (const x of said.matchAll(/^"([^"\n]{2,80})": (?:not found|no place has)/gm)) lost.add(x[1].toLowerCase().replaceAll('_', ' ').trim())
      const news = bare(said).replace(/^"[^"\n]*": (?:not found|no place has|the same \d+ places|\d+ places?\b)[^\n]*$/gm, '')
      collect(got, news)
      if (ran) collect(inCode, ran), learn(codeWords, literals(ran))
      const own = ownOnly(String(f?.arguments || ''))
      // A made up number stays made up when a script reads it back, also when a real source is read beside it.
      const back = new Set(ran ? [...looseAt].filter(([name]) => readsBack(ran, name)).flatMap(([, list]) => [...list]) : own ? loose : [])
      for (const n of got) if (!(inCode.has(n) && !seen.has(n)) && !back.has(n)) seen.add(n)
      if (!own && /^(?:read|read_document|read_image|grep|doc_analytics|inspect_table)$/.test(f?.name) && /\.(?!py|c?js|mjs|ts|html?|css)\w{2,7}\b/i.test(String(input.file_path || input.path || ''))) material = true
      if (!learned.has(m)) {
        learned.add(m)
        const names = new Set()
        // Reading back a table that it typed itself proves nothing about the names in it.
        if (!(own && f?.name === 'read')) learn(names, news)
        for (const w of names) if (!codeWords.has(w)) words.add(w)
      }
      // Twenty rows copied by hand from a document: one slip, and the total is wrong without any sign of it.
      if (code && data) {
        const rows = code.split('\n').filter((l) => /^\s*[[({]\s*["'].{1,160}\d.*[\])}],?\s*(?:#.*)?$/.test(l) || /^\s*["'][^"']{1,60}["']\s*:\s*[-\d."'[({].*,?\s*$/.test(l)).length
        if (rows >= 8 && !(ask.length < 1500 && FREE.test(ask)) && (!turn || (turn.typedRows = (turn.typedRows || 0) + (notes.has(m.tool_call_id) ? 0 : 1)) <= 3)) note += `\nTyped by hand: this script holds ${rows} rows of data that you copied. One slip changes the result and nobody sees it. If they come from a file, let the script read them from it: from read_any import text, parts; parts(path) gives [(place, text)] for a PDF, Word or Excel file. Compare with your typed rows and correct the result if they differ.`
      }
      if (ran && data && folder && turn && !notes.has(m.tool_call_id)) {
        for (const file of results(f.name, input, said, folder).slice(0, 8)) {
          const about = free(file) ? null : file
          if (!about || !/\.(?:json|csv|tsv|md|txt|html?|xml|docx|xlsx|pptx)$/i.test(file)) continue
          scripted.set(file, new Set([...(scripted.get(file) || []), ...codeWords]))
          // Written anew by a script that does not lean on the made up values: these are calculated now, printed or not.
          const was = looseAt.get(base(file))
          if (was?.size) {
            const holds = new Set(claims(content(file)).map(([, n]) => n))
            for (const n of was) if (holds.has(n) && !inCode.has(n) && !back.has(n)) seen.add(n), loose.delete(n), was.delete(n)
          }
          const odd = typedNumbers(file, { numbers: seen }, new Set([...inCode].filter((n) => !seen.has(n))))
          doubt(file, odd)
          if (odd.length)
            note += `\nNot proven: ${few(odd, 8)} in ${base(file)} ${odd.length > 1 ? 'were typed into the script, not calculated by it, and stand' : 'was typed into the script, not calculated by it, and stands'} in no file, message or result so far. Printing a typed number proves nothing. Let the script read the source, calculate ${odd.length > 1 ? 'them' : 'it'} from there and write the file again. If ${odd.length > 1 ? 'they are' : 'it is'} only a setting, go on.`
          const names = invented({ scripted: new Map([[file, codeWords]]), words }, folder)[0]?.names
          if (names)
            note += `\nInvented? ${few(names, 10)} in ${base(file)} were typed into the script and stand in no message, file or result so far. ${LOOK} Read them from the source in the script and write the file again. Only if they are your own wording and not facts, go on.`
        }
      }
      data = true
    }
    // The Word file was made from a text that is corrected afterwards. Nobody sees that it still holds the old one.
    if (!bad && f?.name === 'doc_analytics' && /"converted":/.test(said) && input.file) turned.set(base(String(input.file)), base(String(parse(said)?.converted || input.outputPath || '')))
    const older = !bad && /^(?:write|edit)$/.test(f?.name) && turned.get(base(String(input.file_path || '')))
    if (older)
      note += `\n${older} was made from ${base(String(input.file_path))} before this change, so it still holds the old text. Once the text is right, convert it again with doc_analytics convert_doc.`
    if (!bad && f?.name === 'write' && folder && !notes.has(m.tool_call_id)) note += require('./text-kept.cjs').note(turn, path.resolve(folder, String(input.file_path || '')))
    // Said before the script is repaired, not only once its result is saved.
    if (f?.name === 'run_python') {
      if (!bad) for (const x of named) looked.add(x)
      runs.push(said)
      const change = require('./script-change.cjs')
      if (!notes.has(m.tool_call_id)) note += change.stillEmpty(runs) + change.hint(String(input.code || ''), said, whole())
      if (!notes.has(m.tool_call_id) && !bad) try { note += require('./asked-range.cjs').missed(ask, messages, said, folder) } catch {}
    }
    // "claim;status;amount_eur" with 12.500,50 in it: how such a file is read, before the first script goes wrong.
    if (f?.name === 'read' && !bad && folder && !notes.has(m.tool_call_id) && /\.(?:csv|tsv)$/i.test(input.file_path || '')) try {
      const written = require('./table-shape.cjs').shape(content(path.resolve(folder, String(input.file_path))).slice(0, 40000))
      if (written) note += `\nIn ${base(String(input.file_path))} ${written}.`
      const ready = !turn?.truth?.script && require('./payment-list.cjs').offer(path.resolve(folder, String(input.file_path)), whole(), String(input.file_path))
      if (ready) note += '\n' + ready
    } catch {}
    if (f?.name === 'run_python' && !notes.has(m.tool_call_id)) note += require('./expected.cjs').note(lastCode, (() => { try { return JSON.parse(said).stdout } catch { return '' } })()) + gaps.credited(turn, input, before, folder)
    if (f && !bad) {
      gaps.answers(turn, f.name, said)
      if (/^(?:write|run_python)$/.test(f.name)) note += gaps.unopened(lists, input, f.name, before)
      before.push({ function: f })
      const args = String(f.arguments || '').replace(/\\+/g, '/').toLowerCase()
      const single = /^(?:read|read_document|read_image|doc_analytics|inspect_table)$/.test(f.name)
      for (const l of lists) {
        if (single) for (const x of l.files) if (args.includes(base(x))) l.opened.add(x)
        const left = l.files.filter((x) => !l.opened.has(x))
        // Most of a list was read one by one, and now something else begins.
        if (!single && !l.told && !/^(?:todo_write|glob|grep|more_tools)$/.test(f.name) && l.opened.size >= 5 && left.length && l.opened.size >= l.files.length * 0.5) {
          l.told = true
          note += `\nLeft out: ${l.opened.size} of the ${l.files.length} listed files were read. Not read yet: ${left.slice(0, 25).join(', ')}${left.length > 25 ? ` and ${left.length - 25} more` : ''}. If the request is about all of them, read these now and then correct the result.`
        }
      }
      if (f.name === 'glob') {
        const files = listing(said)
        if (files) lists.push({ files, opened: new Set() })
      }
    }
    if (f?.name === 'edit' && bad && folder && turn && input.file_path) (turn.vain ??= new Map()).set(path.resolve(folder, String(input.file_path)), whole())
    if (f && !bad && folder && turn && !notes.has(m.tool_call_id)) {
      const wrong = require('./defects.cjs'), cover = require('./coverage.cjs')
      const older = String((f.name === 'read' ? input.file_path : f.name === 'doc_analytics' && input.file) || ''), newer = turn.spared?.get(base(older))
      if (newer) note += `\n${base(older)} is the ${/\.xls[xm]$/i.test(newer) ? 'workbook' : 'file'} from before the request, and it stays as it is. Your own one is ${newer}: read and change that one.`
      for (const m of said.matchAll(/kept ([^"]+?) as it was, because it was there before the request\. The new (?:workbook|file) is ([^"]+?): go on/g)) (turn.spared ??= new Map()).set(base(m[1]), base(m[2]))
      for (const file of results(f.name, input, said, folder).filter((x) => !/^\.\.|:/.test(path.relative(folder, x))).slice(0, 8)) {
        if (/^(?:run_python|pwsh|bash)$/.test(f.name)) require('./as-asked.cjs').note(file, f.name === 'run_python' ? lastCode : String(input.command ?? ''), whole(), turn.at)
        const given = { about: /\bempty\b|\bblank\b|\btemplate\b/i.test(partOf(file)) ? partOf(file) : '', twin: wrong.twin(file, whole(), folder, turn.at), asked: whole(), part: partOf(file) }
        if (/\.bak$/i.test(given.twin)) (turn.redone ??= new Map()).set(file, { twin: given.twin, asked: given.asked })
        // Most people never name the file they want. What this job made is checked at the end all the same.
        if (PAGE.test(file)) (turn.pageFiles ??= new Set()).add(file)
        try { if ((!SOURCE.test(file) || PAGE.test(file)) && require('node:fs').statSync(file).birthtimeMs >= (turn.at || Infinity) - 1000) (given.fresh = true), (given.folder = folder), (given.sources = [...new Set([...(turn.tables || []), ...[...whole().matchAll(/[\w][\w.-]*\.(?:csv|tsv)\b/gi)].map((x) => path.resolve(folder, x[0]))])]), (turn.made ??= new Map()).set(file, given) } catch {}
        const mended = turn.mended?.get(path.resolve(file).toLowerCase())
        if (mended) turn.mended.delete(path.resolve(file).toLowerCase())
        if (mended?.tied) note += `\nThe app ${mended.tied}. That stands in ${base(file)} already and works, so leave it there.`
        if (mended?.length) note += `\nThe app corrected the brackets of the script in ${base(file)} before it was saved: ${mended.map((p) => (p.out ? `one "${p.ch}" too many taken out of line ${p.line}` : `a missing "${p.ch}" put into line ${p.line}`)).join(', ')}. That is done.`
        const words = turn.numbered?.get(path.resolve(file).toLowerCase())
        if (words) turn.numbered.delete(path.resolve(file).toLowerCase()), (note += `\nThe app made plain numbers of ${words.length} cells in ${base(file)} that held them as text: ${words.slice(0, 6).join(', ')}${words.length > 6 ? ' and more' : ''}. That is done in the file. A later script has to write them with float(...).`)
        const put = turn.corrected?.get(path.resolve(file).toLowerCase())
        if (put) turn.corrected.delete(path.resolve(file).toLowerCase()), (note += `\nThe app put ${put.length > 1 ? put.length + ' wrong formulas' : 'a wrong formula'} right in ${base(file)}: ${put.slice(0, 8).map((o) => `${o.here} =${o.now} (it was =${o.was})`).join('; ')}${put.length > 8 ? ` and ${put.length - 8} more` : ''}. The reason: the formula ${put[0].what}. That is done in the file, so do not write it again with the old formulas.`)
        const found = wrong.defects(file, given)
        if (f.name === 'run_python' && /\.xlsx$/i.test(file)) { const seen = require('./sheet-results.cjs'), now = seen.worked(file), rows = !now && given.fresh ? seen.unsaid(file, said) : ''; if (now) note += `\nThe formulas in ${base(file)} give: ${now}. If one is not what it should be, put the cells right. Only these results are true for your answer.`; else if (rows) note += `\n${base(file)} holds now:\n${rows}\nIf a row is missing or in the wrong place, put it right. For your answer take the numbers from here.` }
        const other = cover.miskeyed(file, folder, partOf(file))
        if (other) found.push(other)
        if (goals.some((g) => base(g) === base(file))) gaps.remember(turn, file, found, given)
        if (found.length) note += `\nLook at ${base(file)}: it ${found.join('; it ')}.${gaps.unused(turn, found)} ${PAGE.test(file) && require('./page-script.cjs').faults(content(file), path.dirname(file)).length ? 'The person sees a page that does not work, so correct this now with edit, before the page is opened or described.' : `If the source has ${/ has no value in /.test(found.join()) ? 'these values, put them in. If it really has none, leave them empty and say so in your answer' : 'more or something else, correct the file now'}.`}`
        // What was typed by hand can lose a third. A script that leaves out a third does so on purpose.
        const less = /\.(?:csv|tsv|json)$/i.test(file) ? cover.lost(file, folder, { least: /^(?:write|edit)$/.test(f.name) ? 0.6 : 0.85 }) : null
        if (less) note += `\nNot all of it? ${base(file)} ${cover.says(less)}. If the request leaves these out on purpose, go on. If not, they were lost on the way${/Typed by hand/.test(note) ? '.' : ': write the file again with run_python from the source, so that no row is copied by hand.'}`
      }
    }
    // "Not found" where the same file lies one folder further: say where, or the model asks again and again.
    const missing = f && bad && folder && !notes.has(m.tool_call_id) ? absent(said, whole(), folder) : ''
    if (f && bad && folder && !missing && !notes.has(m.tool_call_id) && /^(?:read|edit|read_document|read_image|inspect_table|doc_analytics|convert_document|inspect_local)$/.test(f.name)) note += elsewhere(said, folder, goals)
    note += missing
    const shut = f && folder && !notes.has(m.tool_call_id) && (bad && /^(?:write|edit)$/.test(f.name) && /: permission denied/i.test(said) ? String(input.file_path || '') : /PermissionError: \[Errno 13\] Permission denied: '([^'\n]+)'/.exec(said)?.[1])
    if (shut) note += closed(path.resolve(folder, shut.replaceAll('\\\\', '\\')))
    if (/^(?:pwsh|bash)$/.test(f?.name) && !bad && turn && !notes.has(m.tool_call_id)) note += notThere(String(input.command || ''), folder)
    if (f && turn && !notes.has(m.tool_call_id)) note += gaps.absent(turn, f.name, said) + gaps.circles(turn, f.name, input, said, goals, goals.filter((g) => !saved.has(g))) + (bad ? '' : gaps.later(turn, messages, f.name, said) + gaps.silent(f.name, input, said, folder, turn.lookedAt) + gaps.pending(turn, f.name, input, folder) + gaps.planned(f.name, messages, asking, at, ask))
    if (f && !bad) {
      const args = String(f.arguments || '').replace(/\\+/g, '/').toLowerCase()
      const looks = /^(?:read|read_document|read_image|glob|grep|inspect_table|more_tools|todo_write)$/.test(f.name)
      const made = looks ? [] : goals.filter((g) => !saved.has(g) && args.includes(base(g)))
      if (made.length) (since = 0), made.forEach((g) => saved.add(g))
      else since++
      // Reading everything first loses it again: old results are shortened in a long job.
      const open = goals.filter((g) => !saved.has(g))
      if (goals.length >= 3 && open.length && since > 0 && since % 15 === 0)
        note += `\nStill not saved: ${since} steps have passed without ${saved.size ? 'another' : 'the first'} of the ${goals.length} result files. Open are: ${few(open, 12)}. Older results get shortened in a long job, so finish and save one of them now from what you have, then go on with the next.`
      if (f.name === 'read' && input.file_path && Number(input.offset) > 1) {
        const key = base(String(input.file_path)), n = (pieces.get(key) || 0) + 1
        pieces.set(key, n)
        if (n === 3 || n === 8)
          note += `\nThis file was read in ${n} pieces now. To find a place in it use grep with a word on this file${require('./document-search.cjs').OPENS.test(key) ? ', or doc_analytics extract_doc with find or pages' : ''}. To take the same facts from all of it use run_python.`
      }
    }
    const letters = bad && /^(?:read|edit|write)$/.test(f?.name) && /: (?:binary file|invalid UTF-8 text)/.test(said) && lettering(path.resolve(folder || '.', String(input.file_path || '')), /invalid UTF-8/.test(said))
    const kindOf = bad && f?.name === 'read' && /: binary file/.test(said) && path.extname(String(input.file_path || '')).toLowerCase()
    if (/^\.(?:pcap|pcapng|cap)$/.test(kindOf)) note += `\n${base(input.file_path)} is saved network traffic. Nothing of it is known yet. Look into it with sec_lab, action "pcap_investigate" and this file, before you say anything about it.`
    else if (/^\.(?:wav|mp3|m4a|flac|ogg|webm|mp4)$/.test(kindOf)) note += `\n${base(input.file_path)} is a recording. transcribe_audio writes down what is said in it. A script that reads its bytes finds no words.`
    // A script that is to hear a recording finds only bytes, and the next library does not either.
    const sound = /^(?:run_python|pwsh|bash)$/.test(f?.name) && turn?.integrationIntent?.recording && String(input.code || input.command || '')
    if (sound && ((SPEECH.test(sound) && !/\b(?:script|program|code)\b/i.test(ask)) || (turn.integrationIntent.listen && SOUND.test(sound))) && !messages.slice(asking).some((x) => x.tool_calls?.some((c) => c.function?.name === 'transcribe_audio')))
      note += '\nNo script finds the words in a recording here. Call transcribe_audio with that file now, it writes down what is said.'
    // The app brings these programs along, only not under a name that a script or PowerShell knows.
    const started = /FileNotFoundError: \[WinError 2\]/.test(said) && /\b(?:run|Popen|call|check_call|check_output)\(\s*\[?\s*[rf]?["']([\w-]+)(?:\.exe)?["' ]/.exec(String(input.code || ''))?.[1]
    const lacks = (started || /No module named '(yara)'|(?:The term |^)'?([\w-]+?)(?:\.exe)?'? (?:: The term .{1,60} )?is not recognized as/im.exec(said)?.slice(1).find(Boolean))?.toLowerCase().replace(/^yara$/, 'yara64')
    if (/^(?:run_python|pwsh|bash)$/.test(f?.name) && lacks && Object.hasOwn(require('./sec-tools.cjs').TOOL_MANIFEST, lacks))
      note += `\nThis app brings ${lacks} along. Run it with sec_cli: action "run", tool "${lacks}", args such as ${JSON.stringify(require('./sec-tools.cjs').TOOL_MANIFEST[lacks].example)}. So do not say that it is not installed.`
    if (!bad && f?.name === 'write' && /\.yara?$/i.test(String(input.file_path || ''))) note += `\nOnly YARA itself shows whether this rule works. Try it with sec_cli: action "run", tool "yara64", args ${JSON.stringify([String(input.file_path), 'the file to look at'])}, once for each file. A search in a script of your own proves nothing about the rule.`
    if (f?.name === 'run_python' && /%PDF-1\.\d/.test(String(input.code || '')) && /\b(?:startxref|endobj|xref)\b/.test(String(input.code)))
      note += '\nThis script writes the bytes of a PDF by hand. That goes wrong again and again, so stop it. Write the text to a .md file and turn it into a PDF with doc_analytics, action "convert_doc", or use the library that is here: from fpdf import FPDF.'
    if (letters) note += `\n${base(input.file_path)} is text ${letters.said}, which this tool does not read. Use run_python: from read_any import text; text(path). grep finds its lines too.${f.name === 'read' ? '' : ` Write it back with encoding="${letters.code}".`}`
    else if (bad && /^(?:read|edit|write)$/.test(f?.name) && /: binary file/.test(said)) {
      const kind = path.extname(String(input.file_path || '')).toLowerCase()
      const way = { '.xlsx': 'openpyxl: wb = openpyxl.load_workbook(path), set the cells, wb.save(path)', '.docx': 'python-docx: d = Document(path), change d.paragraphs and d.tables, d.save(path)', '.pptx': 'python-pptx: p = Presentation(path), change the shapes, p.save(path)', '.pdf': 'the script that made it: correct its input and make the PDF anew' }[kind]
      note += way ? `\nThis tool only changes plain text. Change ${base(input.file_path)} with run_python and ${way}.` : !/^\.(?:html?|csv|tsv|json|md|txt|xml|svg|css|js|py|ics)$/.test(kind) ? '' : `\n${base(input.file_path)} holds bytes that are no text. If a script of this job wrote it, correct that script: text goes in as text, and a picture is only named by its path.`
    }
    if (bad && f?.name === 'edit' && /old_string and new_string must differ/.test(said))
      note += (turn && !notes.has(m.tool_call_id) && (turn.sameTexts ??= new Map()).set(base(String(input.file_path)), (turn.sameTexts.get(base(String(input.file_path))) || 0) + 1), (turn?.sameTexts?.get(base(String(input.file_path))) || 0) > 1 && !/\.(?:docx|xlsx|pptx)$/i.test(String(input.file_path))) ? `\nNothing was changed. You sent the same text as old and new again, because the old lines were copied. Do not use edit on ${base(String(input.file_path))} now. Use write with the whole new content, thought out anew from what the request says and not from the old lines.` : `\nNothing was changed, and this says nothing about the file being right. Both texts you sent are the same. Read ${base(String(input.file_path || 'the file'))}, copy the part that is wrong exactly as it stands there into old_string, and put the corrected text into new_string.` + (() => { const x = stopped(runs.at(-1)); return x && String(input.old_string || '').includes(x.line) || x && content(path.resolve(folder || '.', String(input.file_path || ''))).includes(x.line) ? `\nThe last script stopped at this line: ${x.line}\nThe reason: ${x.why}. So this line, or what fills its values, has to read differently. Send only the lines that change.` : '' })()
    if (f?.name === 'git_ops' && /nothing to commit \(create\/copy files/.test(said))
      note += `\nThis repository holds no files yet, so staging again changes nothing. Copy or write the files into ${input.folder ? `the folder ${input.folder}` : 'its folder'} first, then stage and commit.`
    if (/Author identity unknown|unable to auto-detect email address/i.test(said))
      note += `\nNo name for commits is set on this PC. Do not make one up. Use the Windows name, for this repository only: git config user.name "${me()}" and git config user.email "${me().replace(/[^\w.-]+/g, '.')}@localhost". Mention it in your reply, so that it can be changed.`
    if (turn) {
      // A note stays as it was when the model first saw it. That also keeps the prompt cache.
      if (notes.has(m.tool_call_id)) note = notes.get(m.tool_call_id)
      else notes.set(m.tool_call_id, note)
    }
    if (!note) return m
    changed = true
    return { ...m, content: typeof m.content === 'string' ? m.content + note : [...(m.content || []), { type: 'text', text: note }] }
  })
  // Notes of a long job replace old results. The numbers in them stay known.
  if (turn) (turn.numbers = seen), (turn.lookedAt = Date.now())
  return changed ? out : messages
}
module.exports = { attached, absent, notThere, readsBack, stopped, typedNumbers, results, content, annotate, strangers, invented, learn, LOOK, claims, known, collect, plain }
