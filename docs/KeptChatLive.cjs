'use strict'
// What the engine really still knows of a chat (issues 289, 360, 364 and 365), measured with a model on this PC. The app must not run, and nothing of it is changed:
// node docs/KeptChatLive.cjs [model id] [--late]
// With --late the part for pictures is only loaded when the first picture comes, so the cost of that new start can be compared.
// "kept" is the part of the last step that did not have to be read again. A job with long files, a second message, a pause, a file that is checked, a picture, and a job that goes on up to 55,000 tokens. It takes about two minutes.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib'), { execFileSync } = require('node:child_process')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-live-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'home')
for (const d of [dir, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_STATE: path.join(temp, 'state'), FINALCOMMAND_LOGS: path.join(temp, 'logs') })
const app = (f) => require('../app/' + f), log = app('logger.cjs'), events = [], began = Date.now()
const { logEvent } = log
log.logEvent = (kind, row) => { events.push({ kind, at: Date.now() - began, ...row }); logEvent(kind, row) }
const { Bridge } = app('provider.cjs'), { Engine } = app('engine.cjs'), wait = (ms) => new Promise((r) => setTimeout(r, ms))
const user = (text, ...more) => ({ role: 'user', content: [{ type: 'text', text }, ...more] })
const clock = (t, s) => user(`<system-reminder>\nTime sampled while preparing turn ${t}, step ${s}: 12:0${s % 10}\n</system-reminder>`)
// A table of about 6,000 tokens that is another one each time.
const table = (n) => 'date,branch,item,amount\n' + Array.from({ length: 330 }, (_, i) => `2026-03-${String((i % 28) + 1).padStart(2, '0')},${['north', 'south', 'east', 'west'][(i * 7 + n) % 4]},item ${n}-${i},${((i * 7919 + n * 104729) % 90000) / 100}`).join('\n') + '\n'
function png(size = 96, tall = size, dot = (x, y) => (x < size / 2 ? [200, 30, 30] : [30, 30, (y * 2) % 256])) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0) } return ~c >>> 0 }
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(tall, 4); head.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.concat(Array.from({ length: tall }, (_, y) => Buffer.from([0, ...Array.from({ length: size }, (_, x) => dot(x, y)).flat()])))
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(rows)), part('IEND', Buffer.alloc(0))]).toString('base64')
}
// A page of a letter as large as the app shows one, with lines of words. Each one is another picture.
const sheet = (n) => png(1000, 1414, (x, y) => (x > 90 && x < 910 && y > 120 && y < 1290 && y % 26 < 11 && (Math.floor(x / 7) * 31 + Math.floor(y / 26) * 17 + n) % 6 && (x * 7 + y * 13 + n) % 3 ? [20, 20, 20] : [255, 255, 255]))
// What the model server holds, in MiB: what lies in the normal memory now, and what Windows has promised to it, the graphics card included.
function memory(pid) {
  try {
    if (process.platform !== 'win32') return { working: Math.round(+/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1] / 1024) }
    const [w, p] = execFileSync('powershell', ['-NoProfile', '-Command', `$p = Get-Process -Id ${pid}; "$($p.WorkingSet64) $($p.PrivateMemorySize64)"`], { encoding: 'utf8' }).trim().split(' ')
    return { working: Math.round(w / 1048576), private: Math.round(p / 1048576) }
  } catch (e) { return { error: e.message.slice(0, 80) } }
}
async function main() {
  const engine = new Engine(() => {}, () => false), options = { mode: 'work', quant: process.argv.slice(2).find((a) => !a.startsWith('--')) || 'auto', backend: 'auto', ctx: 65536, autoContext: true, level: 2, max: 700, idle: 10 }
  const bridge = new Bridge(engine, () => ({ ...options }), home, dir)
  app('projects.cjs').lookup = () => ({ id: 'test', folder: dir, title: 'General', note: '' })
  await bridge.listen()
  const opening = JSON.parse(fs.readFileSync(path.join(__dirname, '../app/opening.json'), 'utf8')).sort((a, b) => b.tools.length - a.tools.length)[0]
  const url = `http://127.0.0.1:${bridge.port}`, rows = [], raw = [{ role: 'system', content: 'You are a helpful assistant.' }], headers = { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'live' }
  let turn = 0, step = 0, asked = '', ids = 0
  const event = (type) => fetch(`${url}/event/${type}`, { method: 'POST', headers })
  // One step: the chat goes to the model the way the harness sends it, and what comes back is measured.
  const go = async (what) => {
    step++
    const from = events.length, start = Date.now()
    const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model: 'local', stream: true, messages: structuredClone(raw), tools: opening.tools, fc_session: { turn, step, question: asked, access: 'full', cwd: dir, files: [], count: 0, current: false, seq: turn, prior: [], recent: [], replacements: [], distance: -1 } }) })
    const parts = [...(await r.text()).matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta || {})
    await wait(150)
    const t = events.slice(from).filter((e) => e.kind === 'turn_step' && e.session === 'live').at(-1) || {}
    const row = { what, tokens: t.promptTokens, known: t.cachedTokens, percent: t.cacheHitPct, kept: rows.length && t.cachedTokens !== undefined ? Math.round(1000 * Math.min(1, t.cachedTokens / (rows.findLast((x) => x.tokens && !x.synthetic)?.tokens || Infinity))) / 10 : undefined, checks: t.promptTokensWithChecks && t.promptTokensWithChecks - t.promptTokens, synthetic: t.synthetic, ms: Date.now() - start, starts: events.slice(from).filter((e) => e.kind === 'engine_boot').length, packed: events.slice(from).filter((e) => e.kind === 'chat_packed').length }
    rows.push(row); console.log(JSON.stringify(row))
    return { said: parts.map((d) => d.content || '').join(''), thought: parts.map((d) => d.reasoning_content || '').join('') }
  }
  const ask = async (text) => { turn++; step = 0; asked = text; raw.push(user(text), ...(turn === 1 ? [user('<system-reminder>\nThe following information describes your current session:\nYou work in ' + dir + '\n</system-reminder>')] : []), clock(turn, 1)); await event('start') }
  const did = (name, args, said, thought, ...more) => { const id = 'call_' + String(++ids).padStart(8, '0'); raw.push({ role: 'assistant', content: '', reasoning_content: thought || `Next is ${name}.`, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }, ...more, clock(turn, step + 1)) }
  const file = (n) => { const name = `bank_${n}.csv`, data = table(n); fs.writeFileSync(path.join(dir, name), data); did('read', { file_path: name }, data) }
  const look = (name, url, thought) => did('read_image', { file_path: name }, `<path>${name}</path>\n<type>image</type>\n<content>\nimage/png image\n</content>`, thought, user('Attached image(s) from tool result:', { type: 'image_url', image_url: { url } }))
  const done = async (r) => { raw.push({ role: 'assistant', content: r.said || 'Done.', reasoning_content: r.thought || 'That is all.' }); await event('complete') }
  try {
    const opened = Date.now(), ram = Math.round(os.freemem() / 1048576)
    if (process.argv.includes('--late')) engine.blind = true
    await engine.load(options)
    console.log(JSON.stringify({ started: Date.now() - opened, model: engine.state.quant, ctx: engine.state.ctx, pictures: engine.state.vision ? engine.state.eyes : false, cacheRam: engine.state.cacheRam, freeBefore: { card: engine.state.hardware?.gpu?.free, memory: ram }, freeNow: { card: await engine.sampleMemory(), memory: Math.round(os.freemem() / 1048576) } }))
    await ask('can you do the march close for me? everything you need is in the folder, the bank files are the csv files. which branch has the highest total?')
    await go('first message')
    for (const n of [1, 2, 3, 4]) { file(n); var r = await go('file ' + n) }
    await done(r)
    await wait(4000) // The app reads ahead while nobody asks.
    await ask('the south branch just sent a corrected bank file, its in the folder now, so please redo whatever has to change')
    r = await go('second message')
    file(5)
    r = await go('its file')
    // A result with something missing, so the app checks it at the end.
    fs.writeFileSync(path.join(dir, 'summary.csv'), 'branch,total\nnorth,100\nsouth,200\n')
    did('write', { file_path: 'summary.csv', content: 'branch,total\nnorth,100\nsouth,200\n' }, 'Created file summary.csv')
    r = await go('a file was written')
    await done(r)
    await wait(3000)
    await ask('write summary.csv again with the columns branch, total and share for all 4 branches, and then look at the logo in logo.png')
    did('write', { file_path: 'summary.csv', content: 'branch,total\nnorth,100\nsouth,200\n' }, 'The file summary.csv has been updated successfully.')
    r = await go('third message')
    look('logo.png', png(), 'I look at the logo.')
    r = await go('a picture')
    for (const n of [1, 2]) {
      look(`page_${n}.png`, sheet(n), 'I look at the page.')
      r = await go('a page ' + n)
    }
    await done(r)
    console.log(JSON.stringify({ memory: memory(engine.proc?.pid), state: { ctx: engine.state.ctx, pictures: engine.state.vision ? engine.state.eyes : false }, free: { card: await engine.sampleMemory(), memory: Math.round(os.freemem() / 1048576) } }))
    await ask('and now the other three files')
    for (const n of [6, 7, 8]) { file(n); r = await go('file ' + n) }
    await done(r)
    await ask('thanks, which branch was it again?')
    await go('last message')
    console.log(JSON.stringify({ memory: memory(engine.proc?.pid), drive: fs.existsSync(path.join(__dirname, '../data/cache/kv')) && fs.readdirSync(path.join(__dirname, '../data/cache/kv')).length }))
    const later = rows.slice(1).filter((x) => !x.synthetic && x.tokens)
    console.log(JSON.stringify({ steps: later.length, lowestKept: Math.min(...later.map((x) => x.kept)), readAgain: later.reduce((n, x) => n + x.tokens - x.known, 0), starts: rows.reduce((n, x) => n + x.starts, 0), packed: events.filter((e) => e.kind === 'chat_packed').length, seconds: Math.round((Date.now() - began) / 1000) }))
  } finally { bridge.close(); await wait(1500); try { app('memory-db.cjs').openDb().close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { console.log(JSON.stringify({ left: temp })) } }
}
main().then(() => process.exit(), (e) => { console.error(e); process.exit(1) })
