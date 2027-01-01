'use strict'
// Frontier harness intelligence primitives for FinalCommand:
// 1. Fast AST/symbol repo_map (Aider/Codex-style compact repo overview)
// 2. Automatic FTS5 memory recall + AGENTS.md / ENGAGEMENT.md / scope.json context reminder
// 3. Code-block execution guard ("no unexecuted Python scripts" on computation turns)
// 4. End-of-turn deliverable & test-freshness truth verifier
const fs = require('node:fs'),
  path = require('node:path'),
  { spawnSync } = require('node:child_process')
const memoryDb = require('./memory-db.cjs')
const scopeGuard = require('./scope-guard.cjs')

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build',
  'target', 'coverage', '.pytest_cache', '.ruff_cache', 'backups', 'models', 'runtime',
])
const CODE_EXT = /\.(?:py|pyi|js|cjs|mjs|ts|tsx|jsx|go|rs|c|h|cpp|hpp|cs|java|ps1|sh|sql|json|ya?ml|toml|md)$/i

const KEYWORDS = /^(?:if|for|while|switch|catch|return|function|else|do|with|new|throw|await|typeof|super|using|lock|foreach|match|sizeof|defined|assert)$/
const JS = /^\.(?:[cm]?js|tsx?|jsx)$/
// What a line begins: its name, and whether other names stand inside it.
function begins(ext, line, inside) {
  let m
  if (ext === '.py' || ext === '.pyi') return (m = /^\s*(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/.exec(line)) && { name: m[2], holds: m[1] === 'class' }
  if (JS.test(ext)) {
    if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(class|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/.exec(line))) return { name: m[2], holds: m[1] === 'class' }
    if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(line) || /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\b\s*)?(?:function\b|(?:<[^>]*>\s*)?\(.*(?:=>|[({,]\s*$)|[A-Za-z_$][\w$]*\s*=>)/.exec(line) || /^\s*export\s+type\s+([A-Za-z_$][\w$]*)/.exec(line))) return { name: m[1] }
    if (inside && (m = /^\s+(?:(?:public|private|protected|static|readonly|override|async|get|set|abstract)\s+)*\*?\s*(#?[A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?(?:\([^;]*$|\([^)]*\)\s*(?::[^{;]+)?\{|\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.exec(line)) && !KEYWORDS.test(m[1])) return { name: m[1] }
    return
  }
  if (ext === '.go') return (m = /^func\s+(?:\(\s*(?:\w+\s+)?\*?([A-Za-z_]\w*)[^)]*\)\s+)?([A-Za-z_]\w*)|^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/.exec(line)) && { name: m[3] || (m[1] ? m[1] + '.' : '') + m[2] }
  if (ext === '.rs') {
    if ((m = /^\s*(?:unsafe\s+)?impl\b(?:\s*<[^>]*>)?\s+(?:[\w:<>', ]+?\s+for\s+)?([A-Za-z_]\w*)/.exec(line))) return { name: m[1], holds: true, silent: true }
    return (m = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:(?:async|const|unsafe|extern(?:\s+"[^"]*")?)\s+)*(fn|struct|enum|trait|mod)\s+([A-Za-z_]\w*)/.exec(line)) && { name: m[2], holds: m[1] === 'trait' || m[1] === 'mod' }
  }
  if (ext === '.cs' || ext === '.java') {
    const own = '(?:(?:public|private|protected|internal|static|final|virtual|override|async|abstract|sealed|partial|readonly|synchronized|native|default|unsafe)\\s+)'
    if ((m = new RegExp('^\\s*(?:@\\w+\\s+)*' + own + '*(?:class|interface|struct|record|enum)\\s+([A-Za-z_]\\w*)').exec(line))) return { name: m[1], holds: true }
    return inside && (m = new RegExp('^\\s+(?:@\\w+\\s+)*(?:' + own + '+(?:<[^>]*>\\s*)?(?:[\\w.<>\\[\\],?]+(?:, ?[\\w.<>\\[\\]?]+)*\\s+)?|[\\w.<>\\[\\],?]+\\s+)([A-Za-z_]\\w*)\\s*(?:<[^>]*>)?\\([^=]*$').exec(line)) && !KEYWORDS.test(m[1]) && !/^\s*(?:return|new|throw|await|else|yield)\b/.test(line) ? { name: m[1] } : undefined
  }
  if (ext === '.ps1') return (m = /^\s*(function|class)\s+([A-Za-z_][\w-]*)/i.exec(line)) && { name: m[2] }
  if (/^\.(?:c|h|cpp|hpp)$/.test(ext)) {
    if ((m = /^(?:static\s+|inline\s+|typedef\s+)?(?:struct|class|enum(?:\s+class)?)\s+([A-Za-z_]\w*)(?!.*;)/.exec(line))) return { name: m[1] }
    return (m = /^(?!return\b|else\b|typedef\b|using\b)[A-Za-z_][\w\s*&:<>,]*?[\s*&]((?:[A-Za-z_]\w*::)?~?[A-Za-z_]\w*)\s*\([^;]*$/.exec(line)) && !KEYWORDS.test(m[1]) ? { name: m[1] } : undefined
  }
}
// The functions, classes and methods of a file with their lines. A method carries the name of its class.
function extractSymbols(ext, text, most = 60) {
  const syms = [], open = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length && syms.length < most; i++) {
    const line = lines[i]
    if (!line.trim() || /^\s*(?:\{|\/\/|\/?\*|#(?!\w))/.test(line)) continue
    const deep = /^\s*/.exec(line)[0].replace(/\t/g, '    ').length
    while (open.length && open.at(-1).deep >= deep) open.pop()
    const within = open.at(-1)
    // Only what stands directly in the class is a part of it. What lies deeper belongs to one of its methods.
    if (within && within.inner === undefined && !/^\s*(?:\}|@|["'])/.test(line)) within.inner = deep
    if (within ? deep !== within.inner : deep && !/^\.(?:cs|java|rs)$/.test(ext)) continue
    const found = begins(ext, line, !!within)
    if (!found) continue
    const name = (within ? within.name + '.' : '') + found.name
    if (!found.silent) syms.push(`${name}:${i + 1}`)
    if (found.holds && !/\}\s*$/.test(line)) open.push({ deep, name })
  }
  return syms
}

function buildRepoMap(targetDir, { maxFiles = 60, maxDepth = 4 } = {}) {
  const base = path.resolve(targetDir || process.cwd())
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) {
    return { error: `Directory not found: ${base}` }
  }
  const files = []
  function walk(dir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    for (const e of entries) {
      if (files.length >= maxFiles) break
      if (e.name.startsWith('.') && e.name !== '.env.example') continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!IGNORE_DIRS.has(e.name)) walk(full, depth + 1)
      } else if (e.isFile()) {
        const rel = path.relative(base, full).replaceAll('\\', '/')
        const st = fs.statSync(full)
        const ext = path.extname(e.name).toLowerCase()
        let symbols = []
        let lineCount = 0
        if (CODE_EXT.test(ext) && st.size <= 256 * 1024) {
          try {
            const text = fs.readFileSync(full, 'utf8')
            lineCount = text.split(/\r?\n/).length
            symbols = extractSymbols(ext, text)
          } catch {}
        }
        files.push({ file: rel, bytes: st.size, lines: lineCount, symbols })
      }
    }
  }
  walk(base, 0)
  // A small project is shown completely, a large one stays short.
  const each = Math.max(12, Math.min(60, Math.floor(480 / (files.filter((f) => f.symbols.length).length || 1))))
  const summaryLines = files.map((f) => {
    const more = f.symbols.length - each
    const symPart = f.symbols.length ? ' -> ' + f.symbols.slice(0, each).join(', ') + (more > 0 ? `, and ${more} more` : '') : ''
    return `${f.file} (${f.lines ? f.lines + 'L, ' : ''}${f.bytes}B)${symPart}`
  })
  return {
    root: base,
    count: files.length,
    truncated: files.length >= maxFiles,
    map: summaryLines.join('\n'),
  }
}

// Words that stand in every second request say nothing about which memory it is about.
const COMMON = new Set(`a about above add after again all also always an and another any app are around as ask at back be because been before best better between big both bring browser but by call can change chat check code come computer could create day details did do does doing done down each else email even every example excel explain fast file files final finalcommand find first fix folder for from full get give go going good got great had has have he hello help her here hey hi him his how i idea if image in info information into is isnt it item its job just keep know last latest left let like line link list little live local long look lot made main make many may me mean message might mine more most much must my name need never new next nice no not note notes now of off ok old on one online only open or other our out over page paper part pdf people person picture place plan please pls problem project put question quick read really remember report result right run said same save saw say screen search second see send set she should show simple sheet small so some something soon spreadsheet start stop such sure system table take task tell test text than thank thanks that the their them then there these they thing things think this those time to today tomorrow too try turn two under until up update us use used user using very want was way we web website well were what whats when where which while who whole why will window with without word words work working would write yes yesterday yet you your`.split(' '))
const bare = (w) => w.toLowerCase().replace(/['’]s$/, '').replace(/(?<=\w{3})(?:ies|es|s|ing|ed)$/, '')
const telling = (s) => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) || []).filter((w) => (w.length > 2 || /\d/.test(w)) && !COMMON.has(w.toLowerCase().replace(/['’]/g, '')))
// Only memories that share a telling word with the request. "Can you open it" is about this chat and about no memory.
function fitting(question, folder, session) {
  const words = [...new Set(telling(question).map(bare))].filter((w) => w.length > 2 || /\d/.test(w))
  if (!words.length) return []
  return memoryDb.searchMemories(telling(question).slice(0, 8).join(' '), { projectId: folder || '', sessionId: session, limit: 12 })
    .map((h) => { const has = new Set(telling(`${h.key} ${h.content} ${h.tags}`).map(bare)); return { h, n: words.filter((w) => has.has(w)).length } })
    .filter((x) => x.n > 0 && (x.n > 1 || words.length < 8)).sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.h)
}
// The saved line that holds everything a question is about: "What is our saved per-diem cap?"
function noted(question, notes) {
  if (!notes || question.length > 200 || !/\b(?:whats?|which|whos?|when|wheres?|how (?:much|many|long|often|far|old|big)|remind me|remember)\b/i.test(question)) return ''
  const words = [...new Set(telling(question).map(bare))].filter((w) => !/^(?:sav|remember|remind|memor(?:y|i)?|not|stor|told|said|recall|current)e?d?$/.test(w))
  return words.length < 2 ? '' : notes.split('\n').find((l) => { const has = new Set(telling(l).map(bare)); return words.every((w) => has.has(w)) }) || ''
}
// Build a trailing Step-1 context reminder (auto-memory + project AGENTS.md/ENGAGEMENT.md/scope.json).
// Appended AFTER the user message so system prompt & KV cache from token 1 stay untouched.
function buildTurnContextReminder(folder, question, session) {
  const parts = []
  if (folder && fs.existsSync(folder)) {
    for (const guide of ['ENGAGEMENT.md', 'AGENTS.md', 'PROJECT.md']) {
      const p = path.join(folder, guide)
      try {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          const text = fs.readFileSync(p, 'utf8').trim().slice(0, 2400)
          if (text) parts.push(`[${guide}]\n${text}`)
        }
      } catch {}
    }
    const sc = scopeGuard.loadScope(folder)
    if (sc.files.length) {
      parts.push(
        `[Authorized scope.json active (${sc.engagement})]: domains=[${[...sc.domains].join(', ')}], hosts=[${[...sc.hosts].join(', ')}], cidrs=[${sc.cidrs.join(', ')}]`,
      )
    }
  }
  if (question && question.length >= 12) {
    try {
      const hits = fitting(question, folder, session)
      if (hits.length) {
        const lines = hits.map((h) => `- [${h.scope}${h.key ? ':' + h.key : ''}] ${String(h.content).slice(0, 240)}`)
        parts.push('[Saved memories that share words with this request. Use one only if it really is about the same thing. "It" and "this" mean the last thing in this chat, never a memory.]\n' + lines.join('\n'))
      }
    } catch {}
  }
  if (!parts.length) return ''
  return '<system-reminder>\n' + parts.join('\n\n') + '\n</system-reminder>'
}

// Quotes, spaces and line ends as they are, or as JSON writes them.
const flat = (s) => s.replace(/\\r?\\?n|\\"|["'`\s\\]+/g, ' ')
// A script that stands in a file or in the message of the person is only quoted in the answer. It may be malicious, so the app never starts it,
// and neither one from a request about malware or one that the answer warns about. "Suspicious transactions" are only rows to count.
const EVIL = /\b(?:suspicious|malicious|malware|obfuscat\w*)\b(?!\s+(?:transactions?|payments?|bookings?|orders?|invoices?|alerts?|detections?|events?|entries|rows?|records?|values?|(?:log|sign)-?ins?|requests?|connections?|traffic|domains?|addresses|accounts?|users?|cases?)\b)/i
function quoted(question, assistantText, messages = []) {
  if (EVIL.test(question) || /\b(?:do not|don['’]t|never) (?:run|execute)\b(?! into)/i.test(assistantText)) return true
  // Comments that the answer adds make no other script, and numbers of the person that stand in a script make no quotation.
  let known
  return [...assistantText.matchAll(/```(?:python|py)\s*\r?\n([\s\S]*?)```/gi)].some((m) => {
    const rows = m[1].split('\n').map((r) => flat(r.replace(/(?:^|\s)#.*$/, '')).trim()).filter((r) => r.length >= 6 && /[=(]|:$|^(?:import|from|del|raise|return)\b/.test(r))
    known ??= flat(messages.filter((x) => x.role === 'tool' || x.role === 'user').map(said).join('\n'))
    return rows.length > 0 && rows.filter((r) => known.includes(r)).length >= rows.length / 2
  })
}
// The app starts a shown script by itself only in a chat that holds nothing from outside: no step has run, no picture came, and the person
// wrote nothing but short requests in plain words that ask for a calculation. A file that was read or a text that was pasted can hold a
// script in any form, packed or in another language, and nobody can tell that from a table. Then the model is asked and may leave it.
const PACKED = /\w\(|[A-Za-z0-9+\/=]{24,}|(?:\b(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9+\/=]{4,}[\s,]+){3}/
const PLAIN = (s) => s.length <= 400 && s.split('\n').length <= 3 && /^[\p{L}\p{N}\s.,:?!%+\-*\/=^()[\]'"’“”€$£°_]*$/u.test(s) && !PACKED.test(s)
const WORKED = /\b(?:calculate|compute|solve|derive|simulate|sum|add up|count|average|mean|npv|irr|integral|ode|differential|frequency|entropy)\b/i
function ownScript(question, answer, messages = []) {
  // A calculation works with the numbers of the request. A script that holds none of them was made from something else.
  const script = shownScript(answer), numbers = (String(question).match(/\d[\d.,]*\d/g) || []).map((n) => n.replace(/[.,](?=\d{3}(?!\d))/g, '').replace(',', '.'))
  if (!WORKED.test(String(question)) || messages.some((m) => m.role === 'tool' || (Array.isArray(m.content) && m.content.some((p) => p?.type && p.type !== 'text')))) return false
  // A short note of the app in one piece is no text from outside. A longer one can carry the words of a picture or of a file.
  const plain = (t) => { const note = /^\s*<system-reminder>([\s\S]*)<\/system-reminder>\s*$/i.exec(t); return note ? note[1].length <= 600 && note[1].trim().split('\n').length <= 2 && !PACKED.test(note[1]) : PLAIN(t) }
  return messages.filter((m) => m.role === 'user').map(said).every(plain) && numbers.every((n) => script.includes(n))
}
// After one small look at a table ("which columns are there") the next script is often only shown. The app still never starts it, see ownScript,
// but the model has to run it. Only where nothing in the chat can hold a script of somebody else: one request in plain words, no picture,
// attached tables with plain cells only, and no step but scripts that printed such lines. A file that was read, a page or a mail ends it.
// The script itself works with a table of the request, and by its own text it does no more than calculate and write
// tables, texts and pictures into the project, see stays().
const TABLES = /[^\s\\/:*?"'`<>|,;()[\]{}]+\.(?:csv|tsv|xlsx)\b/gi, CODED = /```|<\/?[a-z]|\\x|\b(?:import|exec|eval|def|lambda|subprocess|powershell|pwsh|cmd|bash|curl|wget|base64)\b|\w\.\w+\(/i, PASTED = /\b(?:scripts?|code|snippets?|macros?|payload|commands?|program)\b/i
const packed = (s) => PACKED.test(s.replace(/\w\(/g, ' '))
// How pandas itself writes what kind of columns a table has.
const PANDAS = /<class '[\w.]+'>|\b(?:Range)?Index\(|\bdtype='?\w+'?|\b(?:object|bool|category|str(?:ing)?|u?int\d*|float\d*|datetime64\[[\w, ]+\])\(\d+\)|\(exit code 0\)/g
const plainRows = (t) => String(t).replace(PANDAS, ' ').split(/\r?\n/).every((r) => r.length <= 400 && /^[\p{L}\p{N}\s.,:;|%+\-\/()[\]{}'"€$£°_#&@?!*~=]*$/u.test(r) && r.split(/[,;|\t]|\s{2,}/).every((c) => c.length <= 60) && !PACKED.test(r) && !CODED.test(r) && !PASTED.test(r))
function plainFiles(quote) {
  if (!quote) return true
  if (!/^(?:Newly|Previously) attached files\./.test(quote)) return false
  const rest = quote.replace(/<attached_file id="\d+">\n([^]*?)\n<\/attached_file>/g, (all, t) => (plainRows(t.replace(/^#\d+ /gm, '')) ? '' : '{'))
  return rest.split('\n').filter((l) => /^\s*[[{]/.test(l)).every((l) => {
    // What the app itself says about a file is left out. Everything else comes from the file or from its name.
    try { return [JSON.parse(l)].flat().every(({ readOnlyCopy, shown, lines, ...f }) => /\.(?:csv|tsv|xlsx)$/i.test(f.name) && Object.values(f).every((v) => plainRows(typeof v === 'string' ? v : JSON.stringify(v)))) } catch { return false }
  })
}
function afterLook(messages, script, folder) {
  const list = Array.isArray(messages) ? messages : [], steps = stepsNow(list), places = require('./places.cjs'), names = [], NOTE = /<system-reminder>([^]*?)<\/system-reminder>/g
  if (!script || !steps.length || steps.length > 3 || list.filter((m) => m.role === 'tool').length !== steps.length || !steps.every((s) => s.ok && s.name === 'run_python' && s.value.length <= 4000 && plainRows(require('./plain-results.cjs').plain(s.value)))) return false
  if (list.some((m) => (Array.isArray(m.content) && m.content.some((p) => p?.type && p.type !== 'text')) || (m.role === 'system' && /restored after compaction/.test(said(m))))) return false
  let asked = 0
  for (const m of list.filter((m) => m.role === 'user')) {
    const own = said(m).replace(NOTE, '').trim(), notes = [...said(m).matchAll(NOTE)].map((n) => n[1].replace(/\bopen\("[^"\n]*"(?:, encoding="[\w-]+")?/g, ' '))
    if (notes.some((n) => CODED.test(n) || n.split('\n').some(packed))) return false
    if (!own) continue
    const ask = places.typed(own), words = ask.replace(TABLES, ' ')
    if (++asked > 1 || !plainFiles(places.quoted(own)) || CODED.test(ask) || PASTED.test(ask) || packed(words)) return false
    names.push(...([ask, ...(places.quoted(own).match(/"name":"[^"\n]*"/g) || [])].join('\n').match(TABLES) || []))
  }
  return asked === 1 && names.some((n) => script.includes(n)) && steps.every((s) => calculates(s.args.code, folder)) && stays(script, folder, list)
}
const calculates = (code, folder) => typeof code === 'string' && /^(?:harmless|writes)$/.test(require('./harmless.cjs').kind({ code }, folder))
// With full access no guard watches where a script writes. So its text has to show that every file it makes is a table, a text or a picture in the
// project, and that it goes nowhere else. Only the copies of the attached files lie outside, and it may read them where the app says they are.
function stays(code, folder, messages) {
  if (!folder || !calculates(code, folder)) return false
  const { real } = require('./harmless.cjs'), places = require('./places.cjs'), python = path.join(__dirname, '..', 'runtime', 'python'), given = []
  for (const m of messages.filter((m) => m.role === 'user')) {
    const quote = places.quoted(said(m).replace(/<system-reminder>[^]*?<\/system-reminder>/g, '').trim()).replace(/<attached_file id="\d+">\n[^]*?\n<\/attached_file>/g, '')
    for (const l of quote.split('\n')) if (/^\s*[[{]/.test(l)) try { given.push(...[JSON.parse(l)].flat().map((f) => f.readOnlyCopy).filter(Boolean)) } catch {}
  }
  const r = spawnSync(path.join(python, 'python.exe'), ['-I', '-S', '-B', path.join(python, 'fc_stays.py')], { input: JSON.stringify({ code, given }), encoding: 'utf8', windowsHide: true, timeout: 5000 })
  let made
  try { made = JSON.parse(r.stdout) } catch {}
  // A folder in the project can be a link to somewhere else.
  const top = real(folder), away = (f) => { const to = path.relative(top, real(path.resolve(folder, f))); return !to || /^\.\.(?:[\\/]|$)/.test(to) || path.isAbsolute(to) }
  return Array.isArray(made) && !made.some(away)
}
// The call that came back is the very script of the answer, and not another one that only had to come because some call was due.
function sameScript(reply, script, folder, messages) {
  const call = reply?.choices?.[0]?.message?.tool_calls?.[0]?.function, rows = (s) => String(s).split('\n').map((r) => flat(r.replace(/(?:^|\s)#.*$/, '')).trim()).filter(Boolean)
  let code, more
  try { ({ code, timeoutMs: more, ...more } = call?.name === 'run_python' ? JSON.parse(call.arguments) : {}) } catch {}
  // Another folder to work in, or another file to run, would make it another call.
  if (typeof code !== 'string' || Object.values(more).some((v) => v && v.length !== 0)) return false
  const a = rows(code), b = rows(script), both = (x, y) => x.filter((r) => y.includes(r)).length >= x.length * 0.8
  return both(a, b) && both(b, a) && stays(code, folder, messages)
}
// Detect when a model emits an unexecuted runnable Python code block instead of calling run_python
// on a prompt that explicitly asks for computation, solving, analysis, or verification.
function needsCodeExecution(question, assistantText, tools, messages) {
  if (!question || !assistantText || !Array.isArray(tools)) return false
  if (!tools.some((t) => t.function?.name === 'run_python')) return false
  if (/\b(?:example only|just show|show me the code|do not run|don['’]t run|without running|explain how)\b/i.test(question))
    return false
  const wantsCompute =
    /\b(?:run_python|calculate|compute|solve|derive|verify|analyze|parse|simulate|evaluate|check|reconcile|count|sum|npv|irr|integral|ode|differential|frequency|entropy|pcap|scan|pytest)\b/i.test(
      question,
    )
  // Sorting, decoding or matching is work on data where a file or a packed text is named. "How do I sort a list?" is about code.
  const wantsData =
    /\b(?:correlat|decod|encod|convert|normali[sz]|extract|merg|sort|filter|aggregat|group|hunt|triag|investigat|compar|reconstruct|dedup)\w*|\btimeline\b/i.test(question) &&
    /\w\.(?:csv|tsv|jsonl?|ndjson|log|txt|xml|ya?ml|md|xlsx?|parquet|sqlite|db|eml|html?)\b|[A-Za-z0-9+/]{20,}={0,2}/i.test(question) &&
    !/\.py\b|\b(?:script|code|program|function|snippet|how (?:do|can|to|would|should))\b/i.test(question)
  if (!wantsCompute && !wantsData) return false
  const hasPythonBlock = /```(?:python|py)\s*\r?\n[\s\S]{40,}?```/i.test(assistantText)
  return hasPythonBlock && !quoted(question, assistantText, messages)
}

// End-of-turn deterministic truth check: verify edited code was tested if tests ran earlier,
// and check that any explicitly written workspace deliverables exist on disk.
// "Deliver the repaired source, a `repo/report.json` for every case, and `repo/NOTES.md`": a list of results, often over several lines.
// "Deliver a summary of a.csv and b.csv" names what is read. Of each part only the first name counts, and none that is a source.
const DELIVER = /(?:^|[.!?;:]\s+|\n|,\s*|\b(?:and|then|please|also|you (?:must|should|need to|have to))\s+)[\s>#*\d.)-]*deliver\b:?\s*((?:[^.!?\n]|[.!?](?=[^\s])|\n(?!\s*\n)){1,1500})/gi
function delivered(question) {
  const found = []
  for (const [, list] of question.matchAll(DELIVER)) {
    let chain = true
    for (const part of list.split(/[,;]|\band\b|\bplus\b|\n\s*(?:[-*]|\d+[.)])\s/i)) {
      const names = [...part.matchAll(/(?<![\w\\/:.])((?:[\w-]+[\\/])*[\w-]+\.(?:ps1|bat|sh|ics|json|csv|tsv|txt|md|html|css|js|cjs|mjs|ts|tsx|py|sql|xml|ya?ml|ini|toml|docx|xlsx|pptx|pdf|png|svg))\b/gi)]
      if (!names.length) continue
      const before = part.slice(0, names[0].index), bare = !/\w/.test(before.replace(/\b(?:an?|the|also|then)\b/gi, ''))
      const good = (chain || !bare) && !/\b(?:from|of|using|with|like|per|see|against|based on|about|not|never|without|unchanged|instead)\b/i.test(before)
      if (good) found.push(names[0][1])
      chain = good && names.length === 1
    }
  }
  return found
}
// Files the user asked to have created: "write result.json", "save it as clean.csv".
function requestedFiles(question) {
  const found = new Set()
  const pattern = /\b(?:write|create|save|export|generate|produce|make)\b(?:[^.\n?!]|\.(?=\w)){0,60}?(?<![\w\\/:.])((?:[\w-]+[\\/])*[\w-]+\.(?:ps1|bat|sh|ics|json|csv|tsv|txt|md|html|css|js|cjs|mjs|ts|tsx|py|sql|xml|ya?ml|ini|toml|docx|xlsx|pptx|pdf|png|svg))\b/gi
  // "Turn the report into out/report.pdf", "run it so that it writes out/list.csv".
  const goal = /\b(?:turn|convert|copy|draw|store|put|writes?|creates?|makes?|saves?|exports?|packs?|zips?|compress|merge|combine)\b(?:[^.\n?!]|\.(?=\w)){0,200}?\b(?:to|into|as|in|writes|creates|makes|script|file)\s+(?<![\w\\/:.])((?:[\w-]+[\\/])*[\w-]+\.(?:ps1|bat|sh|ics|json|csv|tsv|txt|md|html|css|js|cjs|mjs|ts|tsx|py|sql|xml|ya?ml|ini|toml|docx|xlsx|pptx|pdf|png|svg))\b/gi
  for (const m of [...question.matchAll(pattern), ...question.matchAll(goal)].sort((a, b) => a.index - b.index)) {
    // "Do not write x.json" is a different matter from "do not stop to ask me" three lines above.
    const before = question.slice(Math.max(0, m.index - 200), m.index).split(/[.!?;:]\s|\n/).at(-1)
    if (/\b(?:do not|don['’]?t|dont|never|without|how (?:do|can|would|should|to))\b/i.test(before)) continue
    // "A chart from the table saved in a.csv": below it is decided whether such a file is one to make.
    if (/\b(?:saved|stored|exported|written)\s+(?:as|at|to|in|into|under)\s+$/i.test(m[0].slice(0, -m[1].length))) continue
    found.add(m[1])
    // "Write a.csv, b.json (the totals) and c.md": one verb, several files.
    const next = /(?:\s*\([^()\n]{0,160}\))?\s*(?:,|;|&|\band\b|\bplus\b)\s*(?:(?:and|also|a|an|the|then|as well as)\s+){0,3}[`"']?((?:[\w-]+[\\/])*[\w-]+\.(?!\d)[a-z]\w{1,4})\b[`"']?/iy
    next.lastIndex = m.index + m[0].length + (/^[`"']/.test(question.slice(m.index + m[0].length)) ? 1 : 0)
    for (let more; (more = next.exec(question)); ) found.add(more[1])
  }
  // "Build a deck saved at biz/deck.pptx": the name stands behind what is made. "The report saved at old/b.docx" is there already.
  const laid = /\b(?:saved|stored|exported|written)\s+(as|at|to|in|into|under)\s+[`"']?((?:[\w-]+[\\/])*[\w-]+\.(?!\d)[a-z]\w{1,4})\b|\b(?:build|draw|plot|prepare|render)\s+(?:me\s+)?(?:an?\s+|the\s+)?[`"']?((?:[\w-]+[\\/])*[\w-]+\.(?:docx|xlsx|pptx|pdf|png|svg|html|csv|json|md))\b/gi
  for (const m of question.matchAll(laid)) {
    const line = question.slice(Math.max(0, m.index - 600), m.index).split('\n').at(-1), clause = line.split(/[.!?;:]\s/).at(-1)
    if (/\b(?:do not|don['’]?t|dont|never|without|how (?:do|can|would|should|to))\b/i.test(clause)) continue
    if (m[3]) { found.add(m[3]); continue }
    if (!/\b(?:build|draw|plot|design|prepare|write|creat|generat|produc|mak|export|render|draft|turn|convert|copy|copie|store|put|pack|zip|compress|merg|combin)\w*\b/i.test(line)) continue
    if (!/^as$/i.test(m[1]) && /\b(?:(?:the|this|that|my|our|your|existing)\s+(?:[\w-]+\s+){0,2}|(?:from|using|on|with)\s+(?:(?:an?|some|all|these|those)\s+)?(?:(?!\S*\.\w)[\w-]+\s+){1,3}|(?:was|were|is|are|already|had|have|has|been)\s+)$/i.test(clause)) continue
    found.add(m[2])
  }
  for (const f of delivered(question)) found.add(f)
  return [...found].slice(0, 60)
}
// Folders that the request wants as a result: "copy every photo to ready/photos", "create a folder named archive".
// They have no ending, so a path only counts when its first part is a folder for other results too.
function requestedFolders(question) {
  const found = new Set(), roots = new Set(requestedFiles(question).filter((f) => /[\\/]/.test(f)).map((f) => f.split(/[\\/]/)[0].toLowerCase()))
  const does = /\b(?:cop(?:y|ies)|move|put|save|store|create|make|unpack|extract|unzip|write|repair|fix|sort|collect|place|export|build|set up|initiali[sz]e)\b/i
  for (const line of String(question).split(/[!?;]\s|\.\s|\n/)) {
    if (!does.test(line)) continue
    const deny = (at) => /\b(?:do not|don['’]?t|dont|never|without)\b/i.test(line.slice(0, at))
    for (const m of line.matchAll(/\b(?:to|into|in|inside|under|as)\s+(?:(?:the|a|new|folder)\s+){0,3}[`"']?((?:[\w-]+[\\/])+[\w-]+)(?=[\\/]?(?:[`"',.:)]|\s|$))(?!\.\w)/gi))
      if (roots.has(m[1].split(/[\\/]/)[0].toLowerCase()) && !deny(m.index)) found.add(m[1].replaceAll('\\', '/'))
    for (const m of line.matchAll(/\b(?:create|make)\s+(?:(?:a|the|new|empty)\s+){0,3}(?:sub)?folder\s+(?:(?:called|named)\s+)?(?:[`"']([^`"'\n]{1,80})[`"']|((?:[\w-]+[\\/])*[\w-]+))/gi)) {
      // "A folder called old stuff": without quotes nobody can say where such a name ends, so it is not checked.
      const more = m[1] ? '' : /^\s+([\p{L}\d_-]+)/u.exec(line.slice(m.index + m[0].length))?.[1]
      m[1] ??= m[2]
      if (more && !/^(?:and|then|for|with|that|which|in|on|inside|under|to|from|where|next|if|when|or|as|by|at|again|first|now|so|please|there|here|beside|of|holding|containing|using|but)$/i.test(more)) continue
      if (!/^(?:for|with|that|in|on|and|to|per|where|of|inside|under|from|structure|which|there|called|named|next|if|when|or|as|by|at|only|again|first|now|then|using)$/i.test(m[1]) && !deny(m.index)) found.add(m[1].replaceAll('\\', '/'))
    }
  }
  return [...found].slice(0, 20)
}
const CALCULATES = /\b(?:(?:the|a|and) mean\b(?! (?:of|for) (?:this|that|it|me)\b)|mean (?:value|time|of)|averages?|sums?|totals?|median|percent(?:age)?s?|(?:what(?:['’]?s| is| are| was| were)?(?: the)?|which|how (?:big|high|large|low) (?:is|was|are|were)(?: the)?|(?:show|give|tell|find|report|calculate|compute|list|need|want)(?: me)?(?: the)?) (?:exact |total |overall )?(?:share|proportion|fraction|ratio) of|standard deviation|variance|count|how many|statistics|forecast|growth|correlation|per (?:group|month|region|category)|sort(?:ed|s)?|duplicates?|twice|dedup\w*|reconcile|compare|match(?:es|ing)?|missing (?:in|from)|join|weights?|calculate|convert|npv|irr|net present value|internal rate of return|(?:it|ledger|journal|books?|accounts?|entries|debits?|credits?|csv) balances?|(?:un)?balanced|imbalances?)\b/i
// Asked about many pasted lines, in the languages people use most here.
const SEEKS = /(?<!\p{L})(?:how (?:often|much|long)|(?<!\bat )most(?! (?:of|important|natural|likely)\b)|(?<!\bat )least|highest|lowest|largest|biggest|smallest|earliest|latest|unique|distinct|top \d+|wie (?:viele?|oft|lange)|anzahl|summe|durchschnitt|meisten|häufigsten?|cu[aá]nt[oa]s?|suma|promedio|combien|somme|moyenne|quant[ie]|somma)(?!\p{L})/iu
// "What does the latest line mean?", "Is this the latest version?", "What is the highest risk here?": pasted lines that are to be explained or
// judged. "Latest" and "highest" ask for a row there, not for a calculation. A word that asks to count keeps the script in every case.
const JUDGES = /\bwhat (?:does|do|did)\b[^?\n]*\b(?:mean|say|tell|show|stand for)\b|\bwhat (?:the|this|that)\b[^?\n]*\bmeans\b|\bwhat caused\b|\bhow (?:do|can) i (?:fix|solve)\b|\bwhat(?:['’]s| is) [^?\n]*\babout\b|\bwas bedeute[nt]\b|\bwas (?:heißt|sagt|sagen)\b|\bwhat(?:['’]s| is| are| was) (?:this|that|these|those|it|going on|happening|wrong)\b|\b(?:meaning|understand|make sense|worr(?:y|ied)|risks?|causes?|reasons?|normal|dangerous|harmless|serious)\b|^\W*(?:is|are|was|were|does|do|did|should|could|must) (?:this|that|these|those|it|i|we|someone|somebody|anyone)\b|^\W*why\b|\bwarum\b|\bwieso\b|\bschlimm|\bsorgen\b|\bgefährlich/i
const COUNTS = /\b(?:(?:highest|lowest|largest|biggest|smallest) (?:amount|price|cost|value|number|payment|bill)|how (?:many|often|much)|counts?|(?:number|amount|sum|total) of|averages?|top \d+|unique|distinct|which|wie viele?|wie oft|anzahl|summe|durchschnitt|meisten|welche[rsmn]?)\b|\bhäufigsten?(?!\p{L})|(?<!\bat )\b(?:most|least)\b(?! (?:of|important|natural|likely)\b)/iu
// Only all lines of a table or a log can answer this: a number, an order, a pattern. A part of them cannot.
const needsAll = (ask) => /\b(?:hunt|beacon\w*|periodic\w*|patterns?|trends?|anomal\w*|outliers?|frequen(?:t|cy|cies)|correlat\w*|timeline)\b|\b(?:list|find|show|give me|extract|are there|is there)\b[^.?!\n]{0,30}\b(?:all|every|each|any)\b/i.test(ask) ||
  ((CALCULATES.test(ask) || SEEKS.test(ask)) && !(JUDGES.test(ask) && !COUNTS.test(ask) && !CALCULATES.test(ask)))
// "Decode the encoded command" of a log: small models repeat the packed text or make up what it says. "Do not decode it", "how do I decode
// this" and "write a decoder" ask for something else. The app only says how. What the text says comes from the script, never from the app.
const UNPACK = /\b(?:decod(?:e|es|ing)|deobfuscat(?:e|es|ing)|de-?cipher|unmask)\b|(?<!\p{L})(?:de[ck]odier|entschlüssel|entschlüssl)\p{L}*/iu
const NO_UNPACK = /\b(?:not|never|without|don['’]?t|no need to)\b[^.,;!?\n]{0,40}\b(?:decod|deobfusc|unmask)|\bhow (?:do|can|to|would|should|does)\b|\b(?:write|create|make|build|give me|need)\b[^.;!?\n]{0,40}\b(?:script|function|program|tool|decoder)\b|(?:nicht|ohne|wie)(?!\p{L})[^.;!?\n]{0,40}(?:de[ck]odier|entschlüss)/iu
const PACKED_TEXT = /\s-e(?:c|nc|nco\w*)?\s+["']?[A-Za-z0-9+\/]{24,}|(?<![A-Za-z0-9+\/_.-])(?=[A-Za-z0-9+\/]*[a-z])(?=[A-Za-z0-9+\/]*[A-Z])(?=[A-Za-z0-9+\/]*\d)[A-Za-z0-9+\/]{32,}={0,2}(?![A-Za-z0-9+\/=_.-])/
function unpackHint(question, calls, results) {
  if (!UNPACK.test(question || '') || NO_UNPACK.test(question) || calls.some((c) => /b64|base64|crypto_codec/i.test(c.function?.arguments || ''))) return ''
  if (!calls.some((c) => /^(?:read|grep)$/.test(c.function?.name) && results.has(c.id) && PACKED_TEXT.test(said(results.get(c.id) || {})))) return ''
  return 'A file you read holds packed text, and the request asks to decode it. Do that with run_python before you answer: read the file, take the text out with a regular expression, use base64.b64decode, then decode the bytes as utf-16-le if it stood behind -EncodedCommand or -enc, otherwise as utf-8. Only print what it says and never run it. Do not decode it yourself, not even in your thoughts.'
}
// Arithmetic in everyday words: "run the numbers", "defined as the difference between", "revenue minus cost", "what is the change in sales from
// 2018 to 2019". "What is the difference between the two columns?" asks what they mean, so a difference needs a figure or two years beside it.
const DERIVES = [
  /(?<!\b(?:not|never|without|don['’]?t) )\b(?:run|crunch|running|crunching) (?:the|these|those|all the|my|our) (?:numbers|figures)\b/i,
  /\b(?:defined|calculated|computed|measured|worked out) as (?:the )?(?:difference|ratio|product|quotient)\b/i,
  /\bsubtract(?:s|ed|ing)?\b|\bminus\b(?! (?:signs?|symbols?|to|\d))|\bmultipl(?:y|ied|ying)\b|(?<!\bhow (?:is|are|was|were)\b[^.?!\n]{0,60})\bdivid(?:e|ed|ing)\b[^.?!\n]{0,60}\bby\b|\bby how much\b/i,
  /\b(?:what(?:['’]?s| is| was| are| were)|give me|tell me|show me|find|work out) the (?:[\w-]+ ){0,2}(?:difference|gap|change|increase|decrease) (?:in|of|from|between)\b(?![^.?!\n]*\b(?:columns?|fields?|headers?|terms?|words?|names?|sheets?|files?|tables?|methods?)\b)[^.?!\n]*(?:\b(?:19|20)\d\d\b[^.?!\n]*\b(?:19|20)\d\d\b|\b(?:numbers?|amounts?|values?|prices?|costs?|revenues?|sales|profits?|income|expenses?|scores?|points|salar(?:y|ies)|budgets?|balances?)\b)/i,
]
// "Run the numbers and tell me what this means" wants both. The other words give way to a question about the meaning.
const derives = (ask) => DERIVES.slice(0, 2).some((r) => r.test(ask)) || (DERIVES.some((r) => r.test(ask)) && !JUDGES.test(ask))
// The question wants something counted, added up, compared or picked from rows.
const reckons = (ask) => CALCULATES.test(ask) || derives(ask) || (SEEKS.test(ask) && (!JUDGES.test(ask) || COUNTS.test(ask)))
// The same about a picture. Most of what is asked there is only read off or counted by eye ("how many people are in it?", "what is the total on this receipt?"), so here
// it takes a word that wants figures worked out: 2 of 3 runs added up the lines of a screenshot in the head, and wrongly (issue 406).
const FIGURES = [
  /\b(?:sub-?totals?|(?:add|added|adding|sum|summed|tally|total) (?:(?:it|them|this|these|those|all|everything|the \w+(?: \w+)?) (?:all |both )?)?(?:up|together)|sums?|averages?|median|standard deviation|variance|(?:the|a|and) mean\b(?! (?:of|for) (?:this|that|it|me)\b)|mean (?:value|of)|calculate|compute|subtract|multiply|multiplied|divided? (?:\w+ ){0,3}?by|split (?:\w+ ){0,3}?(?:bill|cost|check|total|tab|amount|receipt|evenly|equally|between|among|by)|(?:total|combined) (?:cost|price|amount|weight|hours|sales|spending|revenue|income|expenses?) (?:of|for)|totals? (?:of|for) (?:all|these|those|each|every|both|the)|totals\b|(?:in|as a|grand|final|new) total|altogether|all together|(?:per|each) (?:person|unit|item) (?:cost|price)|percent(?:age)? (?:change|increase|decrease|growth|difference|of)|how much (?:did|do|have|will|would|should|does|is) (?:\w+ ){0,3}?(?:spen[dt]|owe|left|save|altogether|each|per person)|how much (?:more|less)|differences? between (?:the )?(?:\w+ ){0,2}?(?:prices?|totals?|amounts?|values?|numbers?|figures|sales|costs?))\b/i,
  // "the 8.5% tax", "with a 20% tip", "15% off"
  /\d\s?(?:%|percent\b)\s*(?:\w+\s+){0,2}?(?:tax(?:es)?|vat|gst|tips?|discount|off|interest|fee|commission|mark-?up|surcharge|service|more|less|higher|lower)\b|\b(?:tax|vat|gst|tip|discount|interest|fee|commission|mark-?up|surcharge|gratuity) (?:of|at|rate of) \d/i,
  /(?<!\p{L})(?:zwischensumme|gesamtsumme|summe|durchschnitt(?:lich)?|insgesamt|zusammen(?:rechnen|zählen)|addier\p{L}*|berechne\p{L}*|rechne|suma|promedio|calcula\p{L}*|somme|moyenne|sous-total|calcule\p{L}*|somma|media aritm\p{L}*)(?!\p{L})/iu,
]
// A guess about a photo, a picture that is to be made and words about the sum itself hold no figures to work with.
const NO_FIGURES = /\b(?:estimate[ds]?|guess|roughly|approximately|calories|what does (?:the )?(?:\w+ )?(?:sub-?total|sum|average|mean|median) mean)\b/i
const figures = (ask) => FIGURES.some((r) => r.test(ask || '')) && !NO_FIGURES.test(ask || '')
// Small models add up long columns in their head and state the result as fact. Say so before they start.
function calculationHint(question, calls, results, messages = []) {
  const packed = unpackHint(question, calls, results)
  if (packed) return packed
  const large = require('./long-request.cjs'), rows = large.pasted(question), own = rows?.data || rows?.numbers || rows?.listed ? rows : null, ask = own ? own.rest : question || ''
  // Code is full of such words ("divide a by b"), so they only count beside rows: pasted ones or a table that was read.
  const rowsRead = calls.some((c) => c.function?.name === 'read' && /\.[ct]sv"/i.test(c.function.arguments || '') && results.has(c.id))
  // The sum that stands behind such a table already, see asked-sum.cjs. '' stands for a part that the app does not understand ("before December 10"), and only a script gets that right.
  const sum = rowsRead ? require('./project-evidence.cjs').summed(ask, calls, results, messages) : undefined
  if (sum !== '' && !CALCULATES.test(ask) && !(own && SEEKS.test(ask)) && !((own || rowsRead) && derives(ask))) return ''
  // Numbered sentences are to be read, and what is to be explained or translated is no sum.
  if (own?.listed || (own && /^\W*(?:(?:please|can you|could you|bitte)\s+)*(?:translate|explain|rewrite|rephrase|proofread|übersetz\w*|erklär\w*)\b/i.test(ask) && !/\b(?:how many|count|sum of|total of|average)\b/i.test(ask))) return ''
  if (own && JUDGES.test(ask) && !COUNTS.test(ask) && !CALCULATES.test(ask)) return ''
  if (calls.some((c) => ['run_python', 'pwsh', 'doc_analytics'].includes(c.function?.name))) return ''
  if (own) return `The ${own.count} pasted lines are in ${large.keepRows(own.rows)} without the question. Count, add up, sort and compare with a run_python script that reads this file, and let it print what the answer needs. Do not count anything yourself, not even in your thoughts: with so many lines that takes minutes and goes wrong.`
  // Sorting, matching and removing duplicates by hand goes wrong even in short tables.
  const table = calls.some((c) => c.function?.name === 'read' && /\.(?:csv|tsv|jsonl?)"/i.test(c.function.arguments || '') && results.has(c.id))
  // With a script the first word of the answer came eight seconds later, and a guess was said before it.
  if (sum) return ''
  if (table) return 'Do the calculation, sorting or matching with run_python. It reads the file exactly. If a result file is requested, let the same script write it and print what it wrote. Do not work the values out yourself.' +
    (/\b(?:mm|cm|km|kg|grams?|lit(?:er|re)s?|ml|cubic|square|met(?:er|re)s?|inch(?:es)?|feet|miles?|pounds?|minutes|hours|celsius|fahrenheit)\b/i.test(question) ? ' Convert each value to the base unit of the answer before you multiply, and check that the size of the result is plausible.' : '')
  const long = calls.some((c) => {
    if (c.function?.name !== 'read') return false
    const said = results.get(c.id)?.content
    const text = typeof said === 'string' ? said : (said || []).map((p) => p.text || '').join('\n')
    return Number(/(?:total |of |has )(\d+)(?: lines?|\. Use)/.exec(text.slice(-400))?.[1]) > 15 && /\d/.test(text)
  })
  return long ? 'This file has many rows. Calculate from it with run_python, which reads the whole file exactly. Do not work the numbers out yourself.' : ''
}
// The request wants a data file or a result, and the reply holds a Python script instead of running it.
function unrunScript(question, assistantText, tools, messages) {
  if (!question || !assistantText || !tools?.some((t) => t.function?.name === 'run_python')) return false
  if (/\.py\b|\b(?:script|code|program|function|example|show me|how (?:do|can|to))\b/i.test(question)) return false
  // The repaired functions themselves belong into their file. Running them defines something and saves nothing.
  if (ordersRepair(question) && !forData(question, assistantText) && onlyDefines(assistantText)) return false
  return /```(?:python|py)\s*\r?\n[\s\S]{40,}?```/i.test(assistantText) && fileDue(question) && !quoted(question, assistantText, messages)
}
// A file that the request names, or one of a kind such as a workbook.
const fileDue = (question) => requestedFiles(question).length > 0 || require('./wanted-kind.cjs').wanted(question).length > 0
// An answer that is a script and nothing else, one time or four times over. The person asked for a result and gets something to run.
function onlyScript(question, assistantText, messages) {
  const all = String(assistantText || ''), rest = all.replace(/```[\s\S]*?(?:```|$)/g, ' ')
  if (!/```(?:python|py)\s*\r?\n/i.test(all) || (rest.match(/\p{L}/gu) || []).length > 25) return false
  return !/\.py\b|\b(?:python|scripts?|code|program\w*|functions?|snippets?|examples?|show me|how (?:do|can|would|should|to))\b/i.test(String(question || '')) && !quoted(question, all, messages)
}
// The steps of the running request with what came back.
function stepsNow(messages) {
  const list = Array.isArray(messages) ? messages : [], now = list.slice(list.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(said(m))) + 1)
  const back = new Map(now.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, said(m)]))
  return now.flatMap((m) => m.tool_calls || []).filter((c) => back.has(c.id)).map((c) => {
    let args = {}
    try { args = JSON.parse(c.function.arguments) } catch {}
    const value = back.get(c.id)
    return { name: c.function.name, args, value, ok: !/"exitCode":\s*-?[1-9]|"timedOut":\s*true|\bexit(?:ed with)? code:? -?[1-9]|^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(value) }
  })
}
// An answer may show the script that it really ran, or the file that it wrote and then ran. Only a script that never ran is a guess.
function ranAlready(assistantText, messages) {
  const rows = (s) => String(s || '').split('\n').map((r) => flat(r.replace(/(?:^|\s)#.*$/, '')).trim()).filter((r) => r.length >= 6)
  const steps = stepsNow(messages), last = steps.findLastIndex((s) => s.ok && /^(?:run_python|pwsh|bash)$/.test(s.name))
  const ran = new Set(steps.filter((s, i) => s.ok && (s.name === 'run_python' || (i < last && /^(?:write|edit)$/.test(s.name)))).flatMap((s) => rows(s.args.code ?? s.args.content ?? s.args.new_string)))
  const blocks = [...String(assistantText || '').matchAll(/```(?:python|py)\s*\r?\n([\s\S]*?)```/gi)].map((m) => rows(m[1])).filter((r) => r.length)
  return blocks.length > 0 && blocks.every((b) => b.filter((r) => ran.has(r)).length >= b.length * 0.8)
}
// The model is asked to run what it only showed. Once in a turn, and again after a file was changed or a script failed since: what ran before
// says nothing about the new one. Three times at most.
function mayAskToRun(turn, messages) {
  if (!turn) return true
  const steps = stepsNow(messages), before = turn.askedToRun
  if (before && (before.times >= 3 || !steps.slice(before.steps).some((s) => (s.ok ? /^(?:write|edit)$/ : /^(?:run_python|pwsh|bash)$/).test(s.name)))) return false
  turn.askedToRun = { times: (before?.times || 0) + 1, steps: steps.length }
  return true
}
// "run_python code='…'" in a code block is a step that was only written down. Nothing ran, and the person gets a line they cannot use.
// It is never started from here: the model is asked to make the call. Gives the name of the tool, or nothing.
function writtenCall(question, assistantText, tools) {
  for (const [, block] of String(assistantText || '').matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)(?:```|$)/g)) {
    const m = /^\s*(?:[>$]\s*)?([a-z]\w*)(?:\s*\(\s*|\s+(?:--?)?|\s*(?=\{))(?:\{\s*)?["']?(\w+)["']?\s*[=:]/i.exec(block)
    const tool = m && (tools || []).find((t) => t.function?.name === m[1])
    if (tool && m[2] in (tool.function.parameters?.properties || {}) && !String(question || '').includes(m[1])) return m[1]
  }
  return ''
}
// The only Python script in a reply, ready to run as it stands. Asking a small model to repeat it costs time and can loop.
function shownScript(assistantText) {
  const blocks = [...String(assistantText || '').matchAll(/```(?:python|py)\s*\r?\n([\s\S]*?)```/gi)].map((m) => m[1].trim())
  if (blocks.length !== 1 || blocks[0].length < 40) return ''
  if (/^\s*\.\.\.\s*$|\binput\s*\(|\byour[_ -](?:file|path|code|key)/im.test(blocks[0])) return ''
  return blocks[0]
}
const said = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
// "All 2 tests pass" as a fact. "Once this is saved, all tests should pass" and "the tests do not pass yet" claim nothing.
const PASSES = /\btests?\s+(?:(?:now|all|have|are|still|also|suite)\s+)*pass(?:e[sd]|ing)?\b|\ball\s+\d+\s+pass(?:ed|ing)?\b|\b\d+(?:\s*(?:\/|of|out of)\s*\d+)?\s+(?:tests?\s+)?passed\b/i
function claimsTests(assistantText) {
  const plain = String(assistantText).replace(/```[\s\S]*?(?:```|$)/g, '\n').replace(/[*_`]/g, '')
  return plain.split(/(?<=[.!?])\s+|\n+/).some((s) => {
    const at = PASSES.exec(s)
    if (!at || /\?\s*$/.test(s) || /\b(?:if|once|unless|until|when(?:ever)?|as soon as|after (?:you|that|this|saving|applying))\b/i.test(s)) return false
    const clause = s.slice(0, at.index + at[0].length).split(/[,;:]|\bbut\b/).at(-1), before = s.slice(0, at.index)
    return !/\b(?:not|never|no|cannot|none)\b|n['’]t\b/i.test(clause) && !/\b(?:will|would|should|could|may|might|must|expect\w*|ensure|make sure|makes?|lets?|whether|confirm that|check that|verify that)\b/i.test(before)
  })
}
// The request wants the tests run, and says so as an order: "Run `python -m unittest` from repo/".
const RUN_TESTS = /(?:^|[.!?;:,]\s+|\n|\b(?:and|then|please|also)\s+)[\s>#*\d.)-]*(?:re-?run|run|execute)\b[^.!?\n]{0,80}?\b(?:tests?|unittest|pytest)\b/i
const PROGRAM = /\.(?:py|[cm]?js|jsx|tsx?|go|rs|c|h|cpp|cs|java|ps1|sh|sql|php|rb)$/i
// Did anything run that can have been a test? In doubt yes: a script of its own with checks in it, or any result that speaks of passed tests.
const tested = (steps) => steps.some((s) => {
  if (/\bRan \d+ tests?\b|\b\d+ (?:tests? )?pass(?:ed|ing)\b/i.test(s.value)) return true
  if (/^(?:read|glob|grep|write|edit)$/.test(s.name) || /^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(s.value)) return false
  return /test|spec|assert|check|verif/i.test(JSON.stringify(s.args).replace(/\bTest-(?:Path|Connection|NetConnection)\b/gi, '')) || /\bpass(?:ed|es)?\b|\bok\b/i.test(s.value)
})
// "told" is what the end check has said about missing files already. Nobody has to read it twice.
function verifyTurnClaims(turn, messages, assistantText, folder, told) {
  if (!turn || !assistantText || !Array.isArray(messages)) return ''
  const lastUserIdx = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(said(m)))
  if (lastUserIdx < 0) return ''
  const slice = messages.slice(lastUserIdx + 1)
  let lastEditIdx = -1
  let lastTestIdx = -1
  const writtenFiles = new Set(), at = new Map()
  // A change that was refused made no file, and the answer does not have to explain that.
  const refused = new Set(slice.filter((m) => m.role === 'tool' && /^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(said(m))).map((m) => m.tool_call_id))
  for (let i = 0; i < slice.length; i++) {
    const m = slice[i]
    if (m.role !== 'assistant') continue
    for (const tc of m.tool_calls || []) {
      const n = tc.function?.name
      let args = {}
      try { args = JSON.parse(tc.function.arguments || '{}') } catch {}
      if ((n === 'write' || n === 'edit') && !refused.has(tc.id)) {
        lastEditIdx = i
        if (args.file_path) (writtenFiles.add(args.file_path), at.set(args.file_path, i))
      }
      if ((n === 'run_python' || n === 'pwsh') && !refused.has(tc.id) && /pytest|unittest|test_/i.test(JSON.stringify(args))) {
        lastTestIdx = i
      }
    }
  }
  const warnings = []
  if (lastEditIdx >= 0 && lastTestIdx >= 0 && lastEditIdx > lastTestIdx && /\b(?:tests?\s+(?:now\s+)?pass|all\s+\d+\s+tests?\s+pass)/i.test(assistantText)) {
    warnings.push('Code was edited after the last test run; test-pass claim was not re-verified after the final edit.')
  }
  if (lastTestIdx < 0 && claimsTests(assistantText)) {
    // Tests of an earlier message still count as long as nothing was changed since.
    const ask = require('./places.cjs').typed(said(messages[lastUserIdx]))
    const due = [...writtenFiles].some((f) => PROGRAM.test(f)) || RUN_TESTS.test(ask) || ordersRepair(ask) || delivered(ask).length > 0
    if (due && !tested(stepsNow(lastEditIdx >= 0 ? messages : messages.map((m) => (m.role === 'user' ? { ...m, content: '<earlier>' } : m))))) warnings.push('The answer says that tests pass, but no test was run.')
  }
  if (folder) {
    for (const f of writtenFiles) {
      const full = path.isAbsolute(f) ? f : path.resolve(folder, f)
      // A later command that names it has deleted or moved it on purpose.
      const later = slice.slice(at.get(f) + 1).some((m) => m.tool_calls?.some((c) => /^(?:pwsh|bash|run_python|git_ops|workspace_undo)$/.test(c.function?.name) && String(c.function.arguments).includes(path.basename(f))))
      if (!later && !told?.includes(path.basename(f)) && !fs.existsSync(full)) warnings.push(`Deliverable "${f}" does not exist on disk.`)
    }
  }
  if (folder && told === undefined) {
    const asked = require('./places.cjs').typed(said(messages[lastUserIdx]))
    for (const f of requestedFiles(asked)) {
      const known = [...writtenFiles].some((w) => path.basename(w).toLowerCase() === path.basename(f).toLowerCase())
      if (!known && !turn?.attached?.includes(path.basename(f).toLowerCase()) && !fs.existsSync(path.resolve(folder, f))) warnings.push(`You asked for "${f}", but it was not created.`)
    }
  }
  return warnings.length ? '\n\n> **[Harness verification notice]** ' + warnings.join(' ') : ''
}

// "Repair the reconciler", "please fix app.py": an order to change what is there. "How do I fix app.py?" and "Fix: see app.py" are none.
const REPAIRS = /(?:^|[.!?;]\s+|\n|\b(?:and|then)\s+)[\s>#*\d.)-]*(?:(?:please|now|then|also|can you|could you|would you)\s+)*(?:repair|fix|patch|update)\s+(?!me\b)(?=[\w`'"])/i
const ordersRepair = (question) => REPAIRS.test(question) && !/\b(?:how (?:do|can|could|would|should|to)|explain how|(?:only|just) (?:explain|tell|show)|show me|in (?:the|this|our) chat|(?:do not|don['’]?t|without|never) (?:chang|edit|modif|touch|writ|sav)\w* (?:it\b|any(?:thing| files?)|(?:the|this|that|my) (?:file|code))|(?:change|edit|save|write) nothing)\b/i.test(question)
// The request orders a repair, and this turn has saved nothing. An answer that shows a part of what was saved already is in order, and so is
// one about code that stands in the message itself. "Fix the headings in bank.csv" with a script: that one is to be run, not saved.
const onlyDefines = (assistantText) => {
  const blocks = [...String(assistantText).matchAll(/```(?:python|py)\s*\r?\n([\s\S]*?)```/gi)].map((m) => m[1])
  return blocks.length > 0 && blocks.every((b) => /^(?:async\s+)?(?:def|class)\s/m.test(b) && !/^(?!(?:async\s+)?(?:def|class|import|from|if __name__)\b|[@#)\]}"'\s]|[A-Za-z_]\w*\s*(?::[^=]+)?=(?!=))\S/m.test(b))
}
const SAVES = /\b(?:Set-Content|Add-Content|Out-File|Copy-Item|Move-Item|WriteAll\w+|git (?:apply|checkout|restore)|sed -i)\b|(?<![-=\d])>/i
const forData = (question, assistantText) => /```(?:python|py)\b/i.test(assistantText) && !/\.py\b/i.test(question) && /\.(?:csv|tsv|xls[xm]?|jsonl|log|docx|pptx|pdf)\b/i.test(question)
const unsavedRepair = (question, assistantText, messages) => ((ordersRepair(question) && !forData(question, assistantText)) || delivered(question).length > 0) && !/```/.test(question) &&
  !stepsNow(messages).some((s) => (s.ok && (/^(?:write|edit)$/.test(s.name) || (/^(?:pwsh|bash)$/.test(s.name) && SAVES.test(String(s.args.command ?? ''))))) || /"fileChanges":\s*\[\s*[^\]\s]/.test(s.value))

// Detect when a model emits a raw code block in prose instead of calling write
// on a prompt that explicitly asks to write/create/save a named file.
function needsFileWrite(question, assistantText, tools, messages = []) {
  if (!question || !assistantText || !Array.isArray(tools)) return false
  if (!tools.some((t) => t.function?.name === 'write')) return false
  if (/\b(?:example only|just show|do not (?:write|save|create) (?:any )?(?:files?|to disk)|don['’]t (?:write|save|create) (?:any )?(?:files?|to disk)|without (?:writing|saving) (?:any )?files?)\b/i.test(question))
    return false
  const wantsFile =
    (/\b(?:write|create|save|implement|generate)\b/i.test(question) || unsavedRepair(question, assistantText, messages)) &&
    /(?:["'`]?[\w./-]+\.(?:py|js|cjs|mjs|ts|tsx|go|rs|c|cpp|h|java|sh|ps1|svg|html|css|json|ya?ml|sql|md|csv|tsv|txt|ini|toml|xml)["'`]?)/i.test(question)
  if (!wantsFile && !toFinish(question)) return false
  return /```[a-z0-9_-]*\s*\r?\n[\s\S]{12,}?```/i.test(assistantText)
}

// "Finish bowling.py so that it does what INSTRUCTIONS.md describes" orders a file as much as "write" does. These words also stand in requests that change
// no file, such as "finish the review of app.py" or "is app.py complete?", so they count only as an order, and only with the code file itself behind them.
const FINISH = /(?:^|[.!?;:,\n]\s*|\b(?:please|now|then|and|just|(?:can|could|would|will) you|(?:need|want) you to|help me(?: to)?)\s+)(?:finish|complete|fill in)\s+(?:(?:off|up|the|this|that|my|our|a|all|empty|missing|open|rest|remaining|body|bodies|of|in|inside|file|code|script|module|program|stubs?|todos?|functions?|methods?|tests?|class(?:es)?|`?[\w.]+\([^)\n]*\)`?|`[^`\n]+`)\s+){0,8}[`'"]?(?:[\w-]+[\\/])*[\w-]+\.(?:py|js|cjs|mjs|ts|tsx|go|rs|c|cpp|h|java|sh|ps1|html|css|sql)\b/i
function toFinish(question) {
  return FINISH.test(question) && !CHAT.test(question)
}

// The new code of the one Python file that the request names stands in the chat, and the file is there. Asked to send all of it once more, a small
// model sends what it wrote before. That was dropped as a repetition, and the person got a wall of code instead of a file that works.
// Gives the step that saves it, 'same' where the file holds this code already, or null. Nothing that stood in the file before this request gets lost that
// way: each of its lines has to be in the new code, except "pass" and other marks of an empty function. What the model itself has made of the file in this
// turn is only replaced after a test of it failed.
const DO = 'implement|write|complete|finish|fix|fill in|create|make|build|code|correct|repair|update|change|refactor|extend|improve'
const ORDER = new RegExp(`^\\W*(?:(?:please|now|ok(?:ay)?|then|and|hey|hi|can you|could you|would you)\\b\\W*)*(?:add|${DO})\\b`, 'i')
const FRONT = new RegExp(`\\b(?:${DO}|in|into|inside)\\s+(?:the\\s+)?(?:file\\s+)?[\`'"]?$`, 'i')
const CHAT = /\b(?:without (?:saving|writing|changing|touching|editing|overwriting|storing)|not (?:in|into|to) (?:the|a|that|this|any) (?:file|disk)|(?:don['’]?t|do not|never) (?:solve|change|touch|edit|write|save|store|modify|overwrite|fill|update|put|do)|(?:save|write|change) nothing|no changes?|here(?!\s+(?:is|are)\b|['’]s\b)|before (?:you|i|we|sav|writ|chang)\w*|let me|show me|ask|wait|paste|in(?:to)? (?:the|this|our) chat|(?:only|just) (?:explain|print|show)|an? (?:similar )?example|draft|hints?|alone|myself|(?:word|excel|pdf|powerpoint|text|markdown) (?:file|doc\w*))\b/i
// Another file in the request may be the one that the answer belongs into: "write the solution of a.py to answers.md". One that only says what the code
// has to do is none: "does what INSTRUCTIONS.md describes", "to match requirements.txt".
const OTHER = String.raw`(?<![\w./\\-])[\w-]+\.(?!py\b)[a-z]{2,4}\b`, ELSEWHERE = new RegExp(OTHER, 'i')
const TOLD = new RegExp(`\\b(?:match(?:es|ing)?|follow(?:s|ing)?|satisf(?:y|ies)|meets?|read|see|per|as in|according to|based on|(?:described|specified|explained|defined|listed|given|stated) in|(?:spec|specification|requirements) in|(?:rules|details|spec|specification|requirements|instructions) (?:is|are) in)\\s+(?:the\\s+)?(?:file\\s+)?[\`'"]?${OTHER}|${OTHER}[\`'"]?\\s+(?:describes?|says?|specif(?:y|ies)|explains?|defines?|lists?|requires?|asks?|states?|wants?|tells?|has|holds|contains)\\b`, 'gi')
const FILL = /^\s*(?:pass|\.\.\.|raise\s+NotImplementedError(?:\(.*\))?|#\s*(?:TODO|FIXME|your code here|write your code here)\W*(?:implement(?: this| me)?)?\W*)$/i
const rows = (t) => t.split(/\r?\n/).map((r) => r.trimEnd().replace(/:\s*(?:pass|\.\.\.)$/, ':')).filter((r) => r && !FILL.test(r))
const holds = (now, old) => { const left = rows(now); return rows(old).every((r) => left.includes(r) && left.splice(left.indexOf(r), 1)) }
// "def get(self, key): return None" in a file to be filled in is an empty function too. Only a value without any content counts: 250, 0.19 and True may be
// settings of the person. And only a function that the request orders, or one of a class that it names and in which nothing works yet.
const NONE = String.raw`(?:None|0(?:\.0+)?|""|''|\[\s*\]|\(\s*\)|\{\s*\}|(?:dict|list|set|tuple|str)\(\))`, KEY = String.raw`\s*(?:"[\w -]+"|'[\w -]+')\s*:\s*`
const BLANK = new RegExp(`^(?:${NONE}|\\{${KEY}${NONE}(?:\\s*,${KEY}${NONE})*\\s*,?\\s*\\})?$`)
const KEEP = /\b(?:stays?|keep|leave|unchanged|untouched|as (?:it|they) (?:is|are)|(?:not|don['’]?t|never|without) (?:chang|touch|alter|edit|modif)\w*)\b/i
// "return True  # BUG: stub". Only a comment that says nothing else than that the line is a stand-in is left out. Any other one may be a note of the person.
const STUB = /(?:^|\s)#\s*(?=\w)(?:(?:bug|todo|fixme)\b[\s:,-]*)?(?:(?:(?:this is |just |only )?(?:an? )?(?:stub|placeholder|dummy)(?: (?:value|only|for now))?|not (?:yet )?implemented(?: yet)?|implement(?: (?:this|me|it))?)\b)?[\s.!]*$/i
// Which lines begin inside of a text that goes over several lines. What looks like a function there is none.
function inside(all) {
  const out = []
  let open = ''
  for (const row of all) {
    out.push(!!open)
    for (const m of row.matchAll(/\\.|"""|'''|#|(["'])(?:\\.|(?!\1)[^\\])*\1/g)) {
      if (open) { if (m[0] === open) open = '' } else if (m[0] === '#') break
      else if (m[0] === '"""' || m[0] === "'''") open = m[0]
    }
  }
  return out
}
// "def satisfies(version, constraint): return version == constraint" and "return False" stand in for the real thing where the request says to implement
// that very function. There has to be nothing in it but its own arguments, so a limit or a rate of the person is never one.
function guessed(value, args) {
  if (/^(?:True|False)$/.test(value)) return true
  const own = new Set(args.split(',').map((x) => /^\s*\*{0,2}(\w+)/.exec(x)?.[1]).filter((x) => x && x !== 'self'))
  const m = /^(\w+)\s*(?:==|!=|<=?|>=?|\bis\b|\bin\b)\s*(\w+)$/.exec(value)
  return !!m && own.has(m[1]) && own.has(m[2])
}
function opened(text, question) {
  const all = text.split(/\r?\n/)
  if (KEEP.test(question) || all.some((r) => r.length > 500)) return text
  const within = inside(all), deep = (r) => /^\s*/.exec(r)[0].length, list = [], classes = []
  for (let i = 0; i < all.length; i++) {
    if (within[i] || !all[i].trim()) continue
    while (classes.length && deep(all[i]) <= classes.at(-1).depth && !/^\s*[#)]/.test(all[i])) classes.pop()
    const c = /^(\s*)class\s+(\w+)/.exec(all[i])
    if (c) { classes.push({ depth: c[1].length, name: c[2] }); continue }
    if (!/^\s*(?:async\s+)?def\s/.test(all[i])) continue
    const own = classes.at(-1), m = /^(\s*)(?:async\s+)?def\s+(\w+)\s*\(([^()]*)\)\s*(?:->\s*[^:()]+)?:(.*)$/.exec(all[i]), name = /def\s+(\w+)/.exec(all[i])?.[1]
    if (!m) { list.push({ name, own, works: true }); continue }
    const first = m[4].trim(), body = first && !first.startsWith('#') ? [[i, first]] : []
    if (!body.length) for (let j = i + 1; j < all.length && (within[j] || !all[j].trim() || deep(all[j]) > m[1].length); j++) if (!within[j] && all[j].trim()) body.push([j, all[j].trim()])
    // The description of the function stays, and it has to be in the new code as well.
    const does = body.filter(([, r], n) => !(n === 0 && /^[rbuf]*["']/i.test(r)) && !FILL.test(r)), value = does.length === 1 && /^return\b(.*)$/.exec(does[0][1]), result = value && value[1].replace(STUB, '').trim(), empty = !!value && BLANK.test(result)
    const guess = !!value && !empty && guessed(result, m[3])
    list.push({ name, own, works: does.length > 0 && !empty, at: empty || guess ? does[0][0] : -1, line: i, guess })
  }
  // "Implement `total(x)` with `tax()`" is about total. The other one is only used, and its value stays.
  const item = '`?[\\w.]+(?:\\([^)]*\\))?`?', count = new Map()
  for (const x of list) count.set(x.name, (count.get(x.name) || 0) + 1)
  const code = (name, order = 'implement|complete|fill in|finish|write') => new RegExp(`\\b(?:${order})\\s+(?:the\\s+)?(?:(?:function|method|class)(?:e?s)?\\s+)?(?:${item}\\s*(?:,\\s*(?:and\\s+)?|and\\s+|&\\s*)){0,8}\`?${name}\\b(?!\\.\\w)`, 'i').test(question)
  // A class that only sets itself up does nothing yet. "Implement `Bucket(size)` in `b.py` with `allow(n)`" orders allow as well, but a guess in a method
  // that is not named there may be a setting.
  const along = (f) => f.guess && code(f.name, 'with|having|including')
  const bare = (f, order) => f.own && code(f.own.name, order) && !list.some((x) => x.own === f.own && x.works && x.name !== '__init__' && !(f.guess ? x.guess : along(x)))
  const strict = 'implement|complete|fill in|finish'
  for (const f of list) {
    if (!(f.at >= 0)) continue
    const named = (order) => code(f.name, order) && count.get(f.name) === 1
    if (f.guess ? named(strict) || (along(f) && bare(f, strict)) : named() || bare(f)) all[f.at] = f.at === f.line ? all[f.at].replace(/:\s*return\b.*$/, ':') : ''
  }
  return all.join('\n')
}
// The file as it was before this request, or null where this turn does not show that.
function start(messages, file, folder, now) {
  const at = (f) => path.resolve(folder, String(f || '')).toLowerCase(), base = file.split('/').at(-1).replace(/\.py$/i, ''), run = (s) => /^(?:run_python|pwsh|bash)$/.test(s.name), change = (s) => /^(?:write|edit)$/.test(s.name)
  const steps = stepsNow(messages).filter((s) => !/^(?:read|write|edit)$/.test(s.name) || (s.ok && at(s.args.file_path) === at(file))), first = steps.findIndex(change)
  if (first < 0) return now
  // Only a script or a command that runs this file is a test of it, and one that the person refused has shown nothing.
  const runs = new RegExp(`(?:^|[\\n;"'])\\s*(?:from|import)\\s+(?:\\w+\\.)*${base}\\b|^\\s*(?:\\S*[\\\\/])?python[\\w.]*"?\\s+(?:-\\w+\\s+)*"?(?:[^\\s"]*[\\\\/])?${base}(?:\\.py)?\\b[^;&|\\n]*$`, 'i')
  const test = steps.slice(steps.findLastIndex(change) + 1).findLast((s) => { const t = Object.values(s.args).join('\n'); return run(s) && (runs.test(t) || (/\b(?:pytest|unittest)\b/.test(t) && new RegExp(`(?<!\\w)${base}\\.py\\b`).test(s.value))) })
  if (!test || test.ok || /^\s*(?:<[a-z_]+>)?\s*Error\b/i.test(test.value)) return null
  const read = steps.slice(0, first).findLast((s) => s.name === 'read')?.value
  if (read) return /^1: /m.test(read) && /\(End of file\b/.test(read) ? [...read.matchAll(/^\d+: ?(.*)$/gm)].map((m) => m[1]).join('\n') : null
  return /\bCreated file\b/.test(steps[first].value) && !steps.slice(0, first).some(run) ? '' : null
}
function shownCode(question, assistantText, read, messages = [], folder = '.') {
  const names = new Set([...String(question).matchAll(/(?<![\w./\\-])((?:[\w-]+\/)*[\w-]+\.py)\b/gi)].map((m) => m[1])), [file] = names
  if (names.size !== 1 || /\b(?:new|other|another|separate|different|second) (?:file|name|script|module)\b|\bcop(?:y|ies)\b|\brename/i.test(question)) return null
  if (!ORDER.test(question) || !FRONT.test(question.slice(0, question.indexOf(file))) || CHAT.test(question) || ELSEWHERE.test(question.replace(TOLD, ' '))) return null
  const blocks = [...String(assistantText).matchAll(/```(?:python3?|py)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/gi)].map((m) => m[1])
  const old = blocks.length === 1 && blocks[0].length >= 40 ? String(read(file) || '') : ''
  if (!old.trim()) return null
  const now = blocks[0], code = (t) => t.split('\n').map((r) => r.trimEnd()).filter(Boolean).join('\n')
  if (code(old) === code(now)) return 'same'
  const first = start(messages, file, folder, old), empty = (t) => (t.match(/^\s*(?:pass|\.\.\.)\s*(?:#.*)?$/gm) || []).length, made = (t) => [...t.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+(\w+)/gm)].map((m) => m[1])
  if (first === null || !holds(now, opened(first, question)) || /^\s/.test(now) || empty(now) > empty(old)) return null
  // Of its own version the model may change lines, but no function, decorator or line at the left edge may be missing.
  const left = made(now), edge = (t) => rows(t).filter((r) => !/^(?:\s+[^\s@]|[)\]}]|(?:async|def|class)\s)/.test(r)), whole = made(old).every((n) => left.includes(n) && left.splice(left.indexOf(n), 1)) && edge(old).every((r) => rows(now).includes(r))
  if (!made(old).length || !whole || now.length < old.length * 0.6 || /^\s*(?:#\s*)?\.\.\.|\b(?:rest of|existing code|as before|unchanged|same as (?:above|before))\b/im.test(now)) return null
  return { file_path: file, content: now + '\n' }
}

// "Make me a to do list" was answered with a complete page in the chat. The person cannot open that, so it becomes a file.
function shownPage(question, assistantText, tools, exists = () => false) {
  if (!question || question.length > 4000 || !tools?.some((t) => t.function?.name === 'write')) return null
  if (!/\b(?:make|build|create|write|design|generate|code|develop|program|need|want|give me|get me)\b/i.test(question)) return null
  if (/\b(?:example|just show|only show|show me (?:the|how)|snippet|explain|how (?:do|can|could|would|to)|in (?:the|this) chat|(?:do not|don['’]?t|without) (?:write|writing|save|saving|create|creating))\b/i.test(question)) return null
  const blocks = [...String(assistantText || '').matchAll(/```(?:html?)?[ \t]*\r?\n([\s\S]*?)\r?\n```/gi)].filter((m) => /<html[\s>]/i.test(m[1]) && /<\/html>\s*$/i.test(m[1]))
  if (blocks.length !== 1) return null
  const page = blocks[0][1].trim(), around = assistantText.replace(blocks[0][0], ' ')
  const title = /<title[^>]*>([^<]{1,80})/i.exec(page)?.[1] || ''
  const name = /(?<![\w./\\-])([\w-]{1,60}\.html?)\b/i.exec(question + ' ' + around)?.[1] || (title.normalize('NFKD').toLowerCase().replace(/&\w+;/g, ' ').replace(/[^a-z\d]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'page') + '.html'
  // A file with that name is there already. Whether it may be replaced is not decided here.
  return exists(name) ? null : { file_path: name, content: page + '\n' }
}

module.exports = { delivered, fileDue, flat, fitting, noted, shownPage, shownCode, buildRepoMap, buildTurnContextReminder, needsCodeExecution, needsFileWrite, verifyTurnClaims, requestedFiles, requestedFolders, calculationHint, reckons, figures, needsAll, unrunScript, onlyScript, shownScript, ownScript, afterLook, sameScript, writtenCall, ranAlready, mayAskToRun }
