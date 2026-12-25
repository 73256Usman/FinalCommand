'use strict'
// "Build me a web app for shopping" is one short sentence for a large job. A small model builds the first page and calls
// it done. So the app first writes down what a finished product of that kind does, keeps that list in sight, and at the
// end starts the result itself, tries it out and compares it with the list.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const VERB = /\b(?:build|make|create|code|write|develop|program|design|set up|generate|need|want|give me)\b/i
const THING = /\b(?:web ?apps?|apps?|applications?|web ?sites?|sites?|web ?pages?|landing pages?|games?|shops?|stores?|dashboards?|trackers?|portals?|platforms?|planners?|boards?|calculators?|simulators?|editors?|clones?|marketplaces?|blogs?|quiz(?:zes)?|players?|programs?|softwares?|tools?|systems?|servers?|bots?|extensions?|wikis?|timers?|generators?|viewers?)\b/i
const QUESTION = /^\s*(?:how|what|why|which|who|when|where|is|are|does|do i|should|explain|tell me)\b/i
const WEB = /\.(?:html?|css|jsx?|mjs|tsx?|vue|svelte|py)$/i, SKIP = /(?:^|[\\/])(?:node_modules|\.git|\.venv|__pycache__|dist|build|coverage)(?:[\\/]|$)/i
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const parse = (s) => { try { return JSON.parse(s) } catch { return {} } }
const maybe = (ask) => ask.length < 1500 && VERB.test(ask) && THING.test(ask) && !QUESTION.test(ask)

const home = () => path.join(process.env.DSH_HOME || path.join(__dirname, '..', 'data', 'harness'), 'cache', 'projects')
const place = (ask) => path.join(home(), crypto.createHash('sha256').update(ask).digest('hex').slice(0, 24) + '.json')
const kept = new Map()
// The list stays the same for the same request, so what the model has read so far stays valid.
function known(ask) {
  const file = place(ask)
  if (!kept.has(file)) {
    let value = null
    try { value = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
    if (kept.size > 200) kept.clear()
    kept.set(file, value)
  }
  return kept.get(file)
}
const has = (folder) => { try { return fs.readdirSync(folder).some((f) => /^(?:package\.json|index\.html|manage\.py|app\.py|server\.(?:js|py)|src|public)$/i.test(f)) } catch { return false } }

const POINTS = { type: 'object', required: ['new_software', 'name', 'points'], additionalProperties: false, properties: {
  new_software: { type: 'boolean' }, name: { type: 'string', maxLength: 40 },
  points: { type: 'array', minItems: 0, maxItems: 14, items: { type: 'string', maxLength: 220 } },
} }
async function plan({ engine, ask, folder, signal }) {
  if (!folder || !maybe(ask) || known(ask)) return
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0, max_tokens: 1100, cache_prompt: true,
    messages: [
      { role: 'system', content: 'A person asks for software in a few words. You write down what the finished product does, so that the person has to ask for nothing afterwards.\nnew_software: true only when the person wants a new program, app, site or game made. false for a document, a change to something that exists, an answer or a small script; then leave points empty.\nname: a short folder name in lower case with hyphens.\npoints: 10 to 14 sentences. Each names one thing that a person can do or see in the finished product, so exactly described that it can be tried out. No techniques, no words such as "user friendly" or "modern". Begin with everything the person said themselves. Then the main path from its first to its last step, including the step that finishes it and what the person sees afterwards. Then what happens with empty or wrong input. Then what is still there after loading the page again. Then how things are changed and removed. Then who manages the content, if somebody has to. Then realistic sample content at the first start. Then use on a phone. Leave out what does not fit this kind of product, and add what every good product of this kind has.' },
      { role: 'user', content: ask },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'project', strict: true, schema: POINTS } },
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(60000)]))
  const got = JSON.parse(reply?.choices?.[0]?.message?.content || '{}')
  const points = [...new Set((got.points || []).map((p) => p.trim()).filter((p) => p.length > 12))]
  const value = got.new_software && points.length >= 5 ? { name: String(got.name || '').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'app', points, own: has(folder) } : { points: [] }
  kept.set(place(ask), value)
  fs.mkdirSync(home(), { recursive: true })
  fs.writeFileSync(place(ask), JSON.stringify(value))
}
const node = () => { try { return process.env.PATH.split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, 'npm.cmd'))) } catch { return false } }
function note(value, live) {
  return `\n\n<system-reminder>This is a whole project. Finish it in this job, without asking back. The finished product does all of this:\n${value.points.map((p, i) => `${i + 1}. ${p}`).join('\n')}\nHow to work:\n` +
    `- Put it into ${value.own ? `its own folder ${value.name}, because this folder already holds something` : `a folder ${value.name}`}. Several files of up to 300 lines each, not one huge file.\n` +
    `- What has to stay or is shared by several people belongs on a small server with a database. Node.js (node:http, node:sqlite) and Python (http.server, sqlite3) work here without installing anything. The server takes its port from the variable PORT. ${node() ? 'npm is on this PC, but packages are only worth it when they save much work.' : 'There is no npm on this PC, so use no packages.'} What only one person needs can stay in localStorage.\n` +
    (live ? '- Start it with run_app as soon as the first page works. It stays live in the browser, and changed code is loaded by itself. Then use it with web_browser as the person would, from the first to the last step, and correct what does not work before the next part.\n' : '- Start and test it before you go on to the next part.\n') +
    '- If it has pages, they look finished at 600 px (the browser panel), on a phone and on a wide screen. A wide table scrolls inside its own box. Links, headings and labels get a colour that stands out clearly from the background, also in a dark design, and no light text or gradient text on a light page. No text under 12 px.\n' +
    '- No placeholders, no "coming soon", no link or button that leads nowhere. Prices, sums and dates are calculated by the code.</system-reminder>'
}
// The list stands directly under the request.
function mark(messages, live) {
  return messages.map((m) => {
    if (m.role !== 'user' || typeof m.content === 'object' || /^\s*</.test(m.content)) return m
    const ask = require('./places.cjs').typed(m.content), value = maybe(ask) && known(ask)
    return value?.points?.length ? { ...m, content: m.content + note(value, live) } : m
  })
}

// Is this file a part of what would be started there? A script that only calculates lies in many projects next to a page,
// and showing that page after a change to the script would show something that nobody asked about.
const PAGE = /\.html?$/i, SERVED = /(?:^|[\\/])(?:public|static|templates|views|assets|client|www|frontend|pages|src)[\\/]/i
function parts(d) {
  const all = []
  const walk = (at, deep) => {
    let list = []
    try { list = fs.readdirSync(at, { withFileTypes: true }) } catch {}
    for (const e of list) {
      if (all.length >= 300) return
      const f = path.join(at, e.name)
      if (e.name.startsWith('.') || SKIP.test(path.relative(d, f) + path.sep)) continue
      if (e.isDirectory()) deep < 5 && walk(f, deep + 1)
      else if (WEB.test(e.name)) all.push(f)
    }
  }
  walk(d, 0)
  return all
}
function speaksOf(code, file) {
  const name = path.basename(file), bare = name.replace(/\.\w+$/, ''), esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (/\.py$/i.test(name)) {
    const own = bare === '__init__' ? path.basename(path.dirname(file)) : bare
    return new RegExp(`^\\s*(?:from|import)\\b[^\\n]*\\b${esc(own)}\\b|["'/\\\\]${esc(name)}\\b`, 'm').test(code)
  }
  return new RegExp(`["'\`(/\\\\]${esc(bare)}(?:\\.\\w+)?(?:[?#][^"'\`)]*)?["'\`)]`).test(code)
}
function belongs(file, d, how) {
  const inside = (at) => { const r = path.relative(at, file); return !r.startsWith('..') && !path.isAbsolute(r) }
  if (/(?:^|[\\/])tests?[\\/]|\.(?:test|spec|config)\.\w+$|(?:^|[\\/])(?:test_[^\\/]*|[^\\/]*_test|conftest)\.py$/i.test(path.relative(d, file))) return false
  if (how.site && (!inside(how.site) || /\.py$/i.test(file))) return false
  if (how.site && PAGE.test(file)) return true
  const main = /["']?([\w./\\-]+\.(?:[mc]?js|ts|py))["']?/.exec(how.command || '')?.[1]
  // Built by a tool of its own, or a framework that finds its parts by their place.
  if (how.command && !main) return !/\.py$/i.test(file)
  if (main && /manage\.py$/i.test(main)) return true
  if (main && !/\.py$/i.test(file) && SERVED.test(path.relative(d, file))) return true
  const all = parts(d), reached = main ? [path.resolve(d, main), ...all.filter((f) => PAGE.test(f))] : all.filter((f) => PAGE.test(f))
  for (let i = 0; i < reached.length && i < 200; i++) {
    let code = ''
    try { if (fs.statSync(reached[i]).size < 1e6) code = fs.readFileSync(reached[i], 'utf8') } catch {}
    if (reached[i] === file && (!main || !i)) return true
    // A server that gives out whole folders names no single page.
    if (!i && main && PAGE.test(file) && path.dirname(file) === d && (/^index\./i.test(path.basename(file)) || /static|send_?file|createReadStream|readFile|SimpleHTTPRequestHandler/i.test(code))) return true
    if (speaksOf(code, file)) return true
    for (const f of all) if (!reached.includes(f) && speaksOf(code, f)) reached.push(f)
  }
  return false
}
// Where the files that this job wrote can be started, seen from the files upwards.
function made(messages, folder) {
  const { detect } = require('./live-app.cjs')
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  const calls = messages.slice(start + 1).flatMap((m) => m.tool_calls || []), said = new Map(messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]))
  const files = new Map()
  let ran = -1, looked = -1, tried = -1, app = ''
  calls.forEach((c, i) => {
    const name = c.function?.name, input = parse(c.function?.arguments), out = said.get(c.id)
    if (out === undefined || /^\s*Error\b/i.test(out)) return
    if (name === 'run_app' && !input.stop) { ran = looked = i; app = path.resolve(folder, String(input.folder || '.')) }
    if (name === 'web_browser' && /localhost|127\.0\.0\.1/.test(out)) { looked = i; if (input.action === 'check') tried = i }
    const wrote = name === 'write' || name === 'edit' ? [String(input.file_path || '')] : name === 'run_python' ? [...out.matchAll(/"(?:created|changed) ([^"(]+?)(?: \(|")/g)].map((m) => m[1]) : []
    for (const f of wrote) if (WEB.test(f) && !SKIP.test(f)) files.set(path.resolve(folder, f), i)
  })
  const inside = (d) => { const r = path.relative(folder, d); return !r.startsWith('..') && !path.isAbsolute(r) }
  let best = null
  for (const f of [...files.keys()]) {
    if (!inside(f) || !fs.existsSync(f)) continue
    let shown = false
    for (let d = path.dirname(f); inside(d); d = path.dirname(d)) {
      let how
      try { how = detect(d) } catch { continue }
      if ((how.site && shown) || !belongs(f, d, how)) continue
      shown = true
      // A program that serves the pages comes before the bare pages.
      if (!best || (how.command && !best.how.command) || (!!how.command === !!best.how.command && d.length < best.folder.length)) best = { folder: d, how }
    }
    if (!shown) files.delete(f)
  }
  // A script that only calculates is nothing to look at.
  return { app: best, files, ran, looked, tried, last: Math.max(-1, ...files.values()), shown: app }
}
// The app starts what was built itself. A result that nobody has started is not finished.
function start({ messages, folder, turn, tools }) {
  if (!tools?.some((t) => t.function?.name === 'run_app') || (turn.startedApp || 0) >= 3) return null
  const m = made(messages, folder)
  if (!m.app || (m.ran >= 0 && m.last <= m.looked)) return null
  // One plain page among others: that very page is shown, not the first one of the folder.
  const pages = [...m.files.keys()].filter((f) => /\.html?$/i.test(f) && fs.existsSync(f))
  const plain = !m.app.how.command && pages.length === 1 && tools.some((t) => t.function?.name === 'web_browser')
  // Tried out since the last change. Once is enough.
  if (plain && m.last <= m.tried) return null
  turn.startedApp = (turn.startedApp || 0) + 1
  if (plain)
    return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_' + crypto.randomUUID().replaceAll('-', ''), type: 'function', function: { name: 'web_browser', arguments: JSON.stringify({ action: 'check', url: path.relative(folder, pages[0]).replaceAll('\\', '/') }) } }] } }] }
  return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_' + crypto.randomUUID().replaceAll('-', ''), type: 'function', function: { name: 'run_app', arguments: JSON.stringify({ folder: path.relative(folder, m.app.folder).replaceAll('\\', '/') || '.' }) } }] } }] }
}
// All code of the project, the pages and programs first.
function code(folder, room) {
  const list = []
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (SKIP.test(path.relative(folder, f)) || e.name.startsWith('.')) continue; if (e.isDirectory()) walk(f); else if (/\.(?:html?|[mc]?js|jsx|tsx?|py|sql|vue|svelte|css|json)$/i.test(e.name) && !/package-lock/.test(e.name)) list.push(f) } }
  try { walk(folder) } catch {}
  const rank = (f) => (/\.css$/i.test(f) ? 2 : /\.json$/i.test(f) ? 1 : 0)
  const out = []
  for (const f of list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    let s = ''
    try { s = fs.readFileSync(f, 'utf8') } catch { continue }
    const name = path.relative(folder, f).replaceAll('\\', '/')
    if (room < 300) { out.push(`${name}: ${s.length} characters, not shown`); continue }
    if (s.length > room) s = s.slice(0, room * 0.7) + '\n[… part left out …]\n' + s.slice(-room * 0.25)
    room -= s.length + name.length
    out.push(`--- ${name}\n${s}`)
  }
  return out.join('\n')
}
// A fresh look at the code with the list beside it. With its own history in sight, a small model defends what it did.
async function review({ engine, messages, folder, turn, signal, measure, capacity }) {
  const at = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  const ask = at < 0 ? '' : require('./places.cjs').typed(text(messages[at])), value = maybe(ask) && known(ask)
  if (!value || !value.points.length || (turn.reviews || 0) >= 3) return ''
  const m = made(messages, folder), root = m.app?.folder || (fs.existsSync(path.join(folder, value.name)) ? path.join(folder, value.name) : '')
  if (!root) return (turn.reviews = (turn.reviews || 0) + 1) > 1 ? '' : `Nothing that can be started has been built yet. Go on with the project now: write the files of ${value.name}.`
  turn.reviews = (turn.reviews || 0) + 1
  const n = value.points.map((_, i) => String(i + 1))
  const schema = { type: 'object', required: n, additionalProperties: false, properties: Object.fromEntries(n.map((k) => [k, { type: 'object', required: ['where', 'state'], additionalProperties: false, properties: { where: { type: 'string', maxLength: 160 }, state: { type: 'string', enum: ['there', 'partly', 'missing'] } } }])) }
  let room = Math.min(60000, Math.max(4000, (capacity - 3200) * 3)), request
  for (;;) {
    request = {
      model: 'FinalCommand', stream: false, temperature: 0, max_tokens: 300 + value.points.length * 75, cache_prompt: true,
      messages: [
        { role: 'system', content: 'You check whether a program does what it should. For each point find the code that really does it. where: the file and function, or what is lacking. state: "there" only when the code does all of the point, including the last step and what it shows or stores. "partly" when a part is lacking, a button has no effect, or it is only text on the page. "missing" when nothing does it.' },
        { role: 'user', content: `The program:\n${code(root, room)}\n\nThe points:\n${value.points.map((p, i) => `${i + 1}. ${p}`).join('\n')}` },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'review', strict: true, schema } },
      chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
    }
    if (!measure || room <= 4000 || (await measure(request.messages)) + request.max_tokens + 200 < capacity) break
    room = Math.max(4000, Math.floor(room * 0.75))
  }
  const reply = await engine.json('/v1/chat/completions', request, signal), got = parse(reply?.choices?.[0]?.message?.content || '{}')
  const open = value.points.map((p, i) => ({ n: i + 1, p, ...got[i + 1] })).filter((x) => x.state && x.state !== 'there')
  const key = open.map((x) => x.n).join()
  if (!open.length || key === turn.reviewed) return ''
  turn.reviewed = key
  return `The project is not finished. The code was compared with the list of what it has to do, and these points are still open:\n${open.map((x) => `${x.n}. ${x.p}\n   ${x.state}: ${x.where}`).join('\n')}\nLook at each in the code. Build what is really lacking now, one after the other, and try it out in the browser. If a point is there already, go on to the next.`
}
module.exports = { maybe, plan, known, mark, note, made, start, review, code }
